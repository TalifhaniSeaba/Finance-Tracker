import type { Account, AccountTransaction } from "../services/accountServices";
import {
  accountBalanceKnown,
  accountStatusLabel,
  addDays,
  allocatePercents,
  axisScale,
  buildActivityBuckets,
  displayDate,
  formatAxisValue,
  formatCurrency,
  getCategoryTheme,
  groupExpensesByCategory,
  isInDateRange,
  latestDate,
  needsReview,
  parseIsoDate,
  recentTransactions,
  summarise,
  transactionKind,
  transactionLabel,
} from "./dashboardUtils";

/** The API does not send a status today, but the dashboard reads one if it ever does. */
type TestTransaction = AccountTransaction & { status?: "classified" | "needs_review" };

let counter = 0;
function tx(overrides: Partial<TestTransaction> = {}): AccountTransaction {
  counter += 1;
  return { id: `t${counter}`, accountId: "acc-1", name: `Row ${counter}`, currency: "ZAR", date: "2026-03-10", amount: 100, type: "expense", category: "Food", ...overrides };
}

/** The classifier marks own-account moves with the category "Transfer"; the API type is still income or expense. */
const transfer = (overrides: Partial<TestTransaction> = {}) => tx({ category: "Transfer", ...overrides });

/** A type the API does not send today. The dashboard must still not crash or silently drop such a row. */
const unknownType = (overrides: Partial<TestTransaction> = {}) => tx({ type: "mystery" as unknown as "income", category: "Other", ...overrides });

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1", name: "Main", bank: "FNB", number: "1234", source: "statement", status: "statement_ready", color: "#000000", currency: "ZAR",
    balance: 500, balanceSource: null, balanceAsOf: null, statementPeriodStart: null, statementPeriodEnd: null, lastSyncedAt: null,
    ...overrides,
  };
}

const digits = (text: string) => text.replace(/[^\d]/g, "");

describe("formatting", () => {
  it("formats rand amounts and keeps the digits", () => {
    expect(digits(formatCurrency(1234.5))).toBe("123450");
    expect(formatCurrency(1234.5)).toContain("R");
  });

  it("formats negative amounts with a minus sign", () => {
    const text = formatCurrency(-336);
    expect(digits(text)).toBe("33600");
    expect(text).toMatch(/[-\u2212]/);
  });

  it("formats other currencies and falls back to rand for an unknown code", () => {
    expect(formatCurrency(10, "USD")).toContain("US$");
    expect(formatCurrency(10, "NOT-A-CURRENCY")).toBe(formatCurrency(10));
    expect(formatCurrency(10, "")).toBe(formatCurrency(10));
  });

  it("shows a dash for a missing date and falls back to the raw text for an invalid one", () => {
    expect(displayDate(null)).toBe("—");
    expect(displayDate("")).toBe("—");
    expect(displayDate("not a date")).toBe("not a date");
  });

  it("formats a valid date without shifting the day (no time-zone drift)", () => {
    const text = displayDate("2026-03-31");
    expect(text).toContain("31");
    expect(text).toContain("2026");
  });

  it.each([
    [0, "0"],
    [250, "250"],
    [1000, "1k"],
    [2500, "2.5k"],
    [1_500_000, "1.5M"],
    [0.5, "0.5"],
  ])("formats axis value %s as %s", (value, expected) => {
    expect(formatAxisValue(value)).toBe(expected);
  });
});

describe("ISO date helpers", () => {
  it("parses valid dates and rejects impossible ones", () => {
    expect(parseIsoDate("2026-02-28")).toEqual({ y: 2026, m: 2, d: 28 });
    expect(parseIsoDate("2026-02-30")).toBeNull();
    expect(parseIsoDate("garbage")).toBeNull();
    expect(parseIsoDate(undefined)).toBeNull();
  });

  it("accepts a timestamp and reads its date part", () => {
    expect(parseIsoDate("2026-03-05T10:00:00Z")).toEqual({ y: 2026, m: 3, d: 5 });
  });

  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });

  it("finds the latest transaction date", () => {
    expect(latestDate([tx({ date: "2026-03-01" }), tx({ date: "2026-05-09" }), tx({ date: "2026-04-01" })])).toBe("2026-05-09");
    expect(latestDate([])).toBe("");
  });
});

describe("isInDateRange", () => {
  const now = new Date(2026, 11, 13, 10, 0, 0); // 13 Dec 2026, local time

  it("'all' accepts everything, including unparseable dates", () => {
    expect(isInDateRange("2001-01-01", "all", undefined, now)).toBe(true);
    expect(isInDateRange("junk", "past-7", undefined, now)).toBe(true);
  });

  it("anchors on the newest transaction when it is in the past", () => {
    const anchor = "2026-06-27"; // an old statement
    expect(isInDateRange("2026-06-27", "past-7", anchor, now)).toBe(true);
    expect(isInDateRange("2026-06-21", "past-7", anchor, now)).toBe(true);
    expect(isInDateRange("2026-06-20", "past-7", anchor, now)).toBe(false);
    expect(isInDateRange("2026-05-29", "past-30", anchor, now)).toBe(true);
    expect(isInDateRange("2026-05-28", "past-30", anchor, now)).toBe(false);
    expect(isInDateRange("2026-03-30", "past-90", anchor, now)).toBe(true);
    expect(isInDateRange("2026-03-29", "past-90", anchor, now)).toBe(false);
  });

  it("anchors on today when the newest transaction is today or in the future", () => {
    expect(isInDateRange("2026-12-07", "past-7", "2026-12-13", now)).toBe(true);
    expect(isInDateRange("2026-12-06", "past-7", "2026-12-13", now)).toBe(false);
    expect(isInDateRange("2026-12-07", "past-7", "2027-01-20", now)).toBe(true); // future anchor ignored
    expect(isInDateRange("2026-12-06", "past-7", undefined, now)).toBe(false);
  });

  it("'this-month' covers the whole calendar month of the anchor", () => {
    const anchor = "2026-06-27";
    expect(isInDateRange("2026-06-01", "this-month", anchor, now)).toBe(true);
    expect(isInDateRange("2026-06-30", "this-month", anchor, now)).toBe(true);
    expect(isInDateRange("2026-05-31", "this-month", anchor, now)).toBe(false);
    expect(isInDateRange("2026-07-01", "this-month", anchor, now)).toBe(false);
  });

  it("an unknown range keeps everything", () => {
    expect(isInDateRange("2026-01-01", "whenever", undefined, now)).toBe(true);
  });
});

describe("summarise", () => {
  it("sums income, expenses and net", () => {
    const result = summarise([
      tx({ type: "income", amount: 1000, category: "Income" }),
      tx({ type: "expense", amount: 250.5 }),
      tx({ type: "expense", amount: 49.5 }),
    ]);
    expect(result.income).toBe(1000);
    expect(result.expenses).toBe(300);
    expect(result.net).toBe(700);
    expect(result.incomeCount).toBe(1);
    expect(result.expenseCount).toBe(2);
    expect(result.count).toBe(3);
  });

  it("adds in whole cents, so floating point never leaks into the totals", () => {
    const result = summarise([tx({ amount: 0.1 }), tx({ amount: 0.2 })]);
    expect(result.expenses).toBe(0.3);
    expect(summarise(Array.from({ length: 10 }, () => tx({ amount: 0.1 }))).expenses).toBe(1);
  });

  it("keeps transfers out of income and expenses but reports them", () => {
    const result = summarise([
      tx({ type: "income", amount: 500, category: "Income" }),
      transfer({ type: "expense", amount: 300 }),
      transfer({ type: "income", amount: 200.25 }),
    ]);
    expect(result.income).toBe(500);
    expect(result.expenses).toBe(0);
    expect(result.transferCount).toBe(2);
    expect(result.transferTotal).toBe(500.25);
  });

  it("reports rows with an unrecognised type separately instead of silently dropping them", () => {
    const result = summarise([unknownType({ amount: 75 }), tx({ type: "expense", amount: 25 })]);
    expect(result.expenses).toBe(25);
    expect(result.unclassifiedCount).toBe(1);
    expect(result.unclassifiedTotal).toBe(75);
    expect(result.reviewCount).toBe(1);
  });

  it("counts transfers by category even when the API calls them income or expense", () => {
    const result = summarise([tx({ type: "income", category: "Transfer", amount: 40 }), tx({ type: "expense", category: "transfer", amount: 60 }), tx({ amount: 10 })]);
    expect(result.income).toBe(0);
    expect(result.expenses).toBe(10);
    expect(result.transferCount).toBe(2);
    expect(result.transferTotal).toBe(100);
  });

  it("counts classified rows that were flagged for review", () => {
    const flagged = tx({ type: "expense", amount: 10, status: "needs_review" });
    expect(summarise([flagged, tx()]).reviewCount).toBe(1);
  });

  it("treats a negative amount from the API as its absolute value", () => {
    expect(summarise([tx({ amount: -40 })]).expenses).toBe(40);
  });

  it("reports the first and last date, ignoring invalid ones", () => {
    const result = summarise([tx({ date: "2026-03-10" }), tx({ date: "2026-01-02" }), tx({ date: "oops" }), tx({ date: "2026-05-01" })]);
    expect(result.firstDate).toBe("2026-01-02");
    expect(result.lastDate).toBe("2026-05-01");
  });

  it("handles an empty list", () => {
    const result = summarise([]);
    expect(result).toMatchObject({ income: 0, expenses: 0, net: 0, count: 0, firstDate: null, lastDate: null });
  });
});

describe("transactionKind", () => {
  it("follows the API type, except that the Transfer category wins", () => {
    expect(transactionKind(tx({ type: "income", category: "Income" }))).toBe("income");
    expect(transactionKind(tx({ type: "expense" }))).toBe("expense");
    expect(transactionKind(tx({ type: "income", category: "Transfer" }))).toBe("transfer");
    expect(transactionKind(tx({ type: "expense", category: " transfer " }))).toBe("transfer");
  });

  it("reports anything else as unknown", () => {
    expect(transactionKind(unknownType())).toBe("unknown");
  });
});

describe("needsReview / transactionLabel", () => {
  it("flags uncategorised spending, rows with a needs_review status, and unknown types", () => {
    expect(needsReview(tx({ category: "Other" }))).toBe(true);
    expect(needsReview(tx({ category: "  " }))).toBe(true);
    expect(needsReview(tx({ status: "needs_review" }))).toBe(true);
    expect(needsReview(unknownType())).toBe(true);
  });

  it("leaves categorised spending, income and transfers alone", () => {
    expect(needsReview(tx())).toBe(false);
    expect(needsReview(tx({ status: "classified" }))).toBe(false);
    expect(needsReview(tx({ type: "income", category: "Income" }))).toBe(false);
    expect(needsReview(transfer())).toBe(false);
  });

  it("labels by name, then counterparty, then category", () => {
    expect(transactionLabel(tx({ name: "POS Purchase Checkers", counterparty: "Checkers" }))).toBe("POS Purchase Checkers");
    expect(transactionLabel(tx({ name: "  ", counterparty: "Checkers" }))).toBe("Checkers");
    expect(transactionLabel(tx({ name: "", counterparty: undefined, category: "Food" }))).toBe("Food");
  });
});

describe("recentTransactions", () => {
  it("returns the newest first and reverses statement order within a day", () => {
    const rows = [
      tx({ id: "a", date: "2026-03-01" }),
      tx({ id: "b", date: "2026-03-03" }),
      tx({ id: "c", date: "2026-03-03" }),
      tx({ id: "d", date: "2026-03-02" }),
    ];
    expect(recentTransactions(rows, 10).map((row) => row.id)).toEqual(["c", "b", "d", "a"]);
  });

  it("respects the limit and does not mutate its input", () => {
    const rows = [tx({ id: "a", date: "2026-03-01" }), tx({ id: "b", date: "2026-03-02" }), tx({ id: "c", date: "2026-03-03" })];
    const before = rows.map((row) => row.id);
    expect(recentTransactions(rows, 2).map((row) => row.id)).toEqual(["c", "b"]);
    expect(rows.map((row) => row.id)).toEqual(before);
  });
});

describe("allocatePercents", () => {
  it("always adds up to exactly 100", () => {
    for (const values of [[1, 1, 1], [1, 1, 1, 1, 1, 1, 1], [333, 333, 334], [10, 20, 30, 40], [0.1, 0.2, 0.7], [5]]) {
      expect(allocatePercents(values).reduce((sum, value) => sum + value, 0)).toBe(100);
    }
  });

  it("gives the leftover points to the largest remainders", () => {
    expect(allocatePercents([1, 1, 1])).toEqual([34, 33, 33]);
  });

  it("returns zeros when there is nothing to split", () => {
    expect(allocatePercents([0, 0])).toEqual([0, 0]);
    expect(allocatePercents([])).toEqual([]);
  });
});

describe("groupExpensesByCategory", () => {
  it("groups expenses only, sorted by amount", () => {
    const result = groupExpensesByCategory([
      tx({ category: "Food", amount: 100 }),
      tx({ category: "Transport", amount: 300 }),
      tx({ category: "Food", amount: 50 }),
      tx({ type: "income", category: "Income", amount: 5000 }),
      transfer({ amount: 800 }),
    ]);
    expect(result.map((entry) => [entry.category, entry.amount, entry.count])).toEqual([
      ["Transport", 300, 1],
      ["Food", 150, 2],
    ]);
  });

  it("calculates shares and percentages that add up to 100", () => {
    const result = groupExpensesByCategory([tx({ category: "A", amount: 1 }), tx({ category: "B", amount: 1 }), tx({ category: "C", amount: 1 })]);
    expect(result.reduce((sum, entry) => sum + entry.percent, 0)).toBe(100);
    expect(result.reduce((sum, entry) => sum + entry.share, 0)).toBeCloseTo(1, 10);
  });

  it("puts blank categories under Other", () => {
    expect(groupExpensesByCategory([tx({ category: "  ", amount: 10 })])[0].category).toBe("Other");
  });

  it("breaks ties by name so the order is stable", () => {
    const result = groupExpensesByCategory([tx({ category: "Zed", amount: 10 }), tx({ category: "Alpha", amount: 10 })]);
    expect(result.map((entry) => entry.category)).toEqual(["Alpha", "Zed"]);
  });

  it("returns nothing when there are no expenses", () => {
    expect(groupExpensesByCategory([tx({ type: "income", category: "Income" })])).toEqual([]);
  });
});

describe("buildActivityBuckets", () => {
  it("returns no buckets when there is no income or expense", () => {
    expect(buildActivityBuckets([]).buckets).toEqual([]);
    expect(buildActivityBuckets([transfer(), unknownType()]).buckets).toEqual([]);
  });

  it("uses daily buckets for short periods and fills quiet days with zero", () => {
    const { granularity, buckets } = buildActivityBuckets([
      tx({ date: "2026-03-01", type: "income", amount: 1000, category: "Income" }),
      tx({ date: "2026-03-04", type: "expense", amount: 200 }),
    ]);
    expect(granularity).toBe("day");
    expect(buckets.map((bucket) => bucket.key)).toEqual(["2026-03-01", "2026-03-02", "2026-03-03", "2026-03-04"]);
    expect(buckets.map((bucket) => [bucket.income, bucket.expense])).toEqual([[1000, 0], [0, 0], [0, 0], [0, 200]]);
    expect(buckets[0].label).toBe("1 Mar");
  });

  it("uses weekly buckets that start on Monday for periods up to about 14 weeks", () => {
    const { granularity, buckets } = buildActivityBuckets([
      tx({ date: "2026-03-04", amount: 100 }), // Wednesday
      tx({ date: "2026-03-08", amount: 50 }), // Sunday, same week
      tx({ date: "2026-03-09", amount: 25 }), // next Monday
      tx({ date: "2026-04-01", amount: 10 }),
    ]);
    expect(granularity).toBe("week");
    expect(buckets[0].key).toBe("2026-03-02");
    expect(buckets[0].expense).toBe(150);
    expect(buckets[1].key).toBe("2026-03-09");
    expect(buckets[1].expense).toBe(25);
    expect(buckets[buckets.length - 1].key).toBe("2026-03-30");
    expect(buckets[0].title).toBe("2 Mar – 8 Mar");
  });

  it("switches from weekly to monthly buckets after 99 days", () => {
    expect(buildActivityBuckets([tx({ date: "2026-01-01" }), tx({ date: "2026-04-10" })]).granularity).toBe("week"); // 99 days
    expect(buildActivityBuckets([tx({ date: "2026-01-01" }), tx({ date: "2026-04-11" })]).granularity).toBe("month"); // 100 days
    expect(buildActivityBuckets([tx({ date: "2026-03-01" }), tx({ date: "2026-03-14" })]).granularity).toBe("day"); // 13 days
    expect(buildActivityBuckets([tx({ date: "2026-03-01" }), tx({ date: "2026-03-15" })]).granularity).toBe("week"); // 14 days
  });

  it("is not skewed by how many transactions each period has", () => {
    // A busy day next to a quiet week: the old chart split by row count, this one splits by time.
    const busy = Array.from({ length: 20 }, () => tx({ date: "2026-03-02", amount: 1 }));
    const { buckets } = buildActivityBuckets([...busy, tx({ date: "2026-03-30", amount: 5 })]);
    expect(buckets[0].expense).toBe(20);
    expect(buckets.slice(1, -1).every((bucket) => bucket.expense === 0)).toBe(true);
  });

  it("uses monthly buckets for longer periods, including empty months", () => {
    const { granularity, buckets } = buildActivityBuckets([
      tx({ date: "2026-01-15", amount: 100 }),
      tx({ date: "2026-05-20", type: "income", amount: 900, category: "Income" }), // 125 days later
    ]);
    expect(granularity).toBe("month");
    expect(buckets.map((bucket) => bucket.label)).toEqual(["Jan", "Feb", "Mar", "Apr", "May"]);
    expect(buckets[1]).toMatchObject({ income: 0, expense: 0 });
    expect(buckets[4].income).toBe(900);
    expect(buckets[0].title).toBe("Jan 2026");
  });

  it("adds the year to month labels when the data spans a year boundary", () => {
    const { buckets } = buildActivityBuckets([tx({ date: "2025-10-10", amount: 1 }), tx({ date: "2026-02-10", amount: 1 })]);
    expect(buckets.map((bucket) => bucket.label)).toEqual(["Oct 25", "Nov 25", "Dec 25", "Jan 26", "Feb 26"]);
  });

  it("keeps only the latest 18 months", () => {
    const { buckets } = buildActivityBuckets([tx({ date: "2024-01-10", amount: 1 }), tx({ date: "2026-06-10", amount: 1 })]);
    expect(buckets).toHaveLength(18);
    expect(buckets[buckets.length - 1].key).toBe("2026-06-01");
  });

  it("ignores transfers and unclassified rows", () => {
    const { buckets } = buildActivityBuckets([transfer({ amount: 999 }), tx({ amount: 10, date: "2026-03-10" })]);
    expect(buckets).toHaveLength(1);
    expect(buckets[0].expense).toBe(10);
    expect(buckets[0].income).toBe(0);
  });
});

describe("axisScale", () => {
  it("returns a sensible default for empty or zero data", () => {
    expect(axisScale(0)).toEqual({ max: 100, step: 25, ticks: [0, 25, 50, 75, 100] });
    expect(axisScale(-5).max).toBe(100);
  });

  it.each([
    [320, 100, [0, 100, 200, 300, 400]],
    [4800, 2000, [0, 2000, 4000, 6000]],
    [25000, 10000, [0, 10000, 20000, 30000]],
    [7.5, 2, [0, 2, 4, 6, 8]],
  ])("scales %s with a tidy step", (value, step, ticks) => {
    const scale = axisScale(value);
    expect(scale.step).toBe(step);
    expect(scale.ticks).toEqual(ticks);
    expect(scale.max).toBeGreaterThanOrEqual(value);
  });

  it("always reaches the tallest bar", () => {
    for (const value of [1, 3.3, 99, 101, 1234, 56789, 1_000_000]) {
      expect(axisScale(value).max).toBeGreaterThanOrEqual(value);
    }
  });
});

describe("getCategoryTheme", () => {
  it("returns the fixed colour for known categories, including those from the classifier", () => {
    expect(getCategoryTheme("Food").color).toBe("#f97316");
    expect(getCategoryTheme("Airtime & Data").color).toBe("#0ea5e9");
    expect(getCategoryTheme("Refund").color).toBe("#34d399");
  });

  it("gives unknown categories a stable colour", () => {
    expect(getCategoryTheme("Pets")).toEqual(getCategoryTheme("Pets"));
    expect(getCategoryTheme("Pets").color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("account helpers", () => {
  it("knows a balance of 0 only when the source is trustworthy", () => {
    expect(accountBalanceKnown(account({ balance: 0 }))).toBe(false);
    expect(accountBalanceKnown(account({ balance: 0, balanceSource: "statement" }))).toBe(true);
    expect(accountBalanceKnown(account({ balance: 0, status: "connected" }))).toBe(true);
  });

  it("treats negative and positive balances as known, and missing numbers as unknown", () => {
    expect(accountBalanceKnown(account({ balance: -336 }))).toBe(true);
    expect(accountBalanceKnown(account({ balance: 291.87 }))).toBe(true);
    expect(accountBalanceKnown(account({ balance: Number.NaN }))).toBe(false);
    expect(accountBalanceKnown(account({ balance: null as unknown as number }))).toBe(false); // a null from the API
  });

  it("describes the account status", () => {
    expect(accountStatusLabel(account({ balanceSource: "statement", balanceAsOf: "2026-06-27" }))).toMatch(/^Statement verified \(.*2026.*\)$/);
    expect(accountStatusLabel(account({ status: "connected" }))).toBe("Connected");
    expect(accountStatusLabel(account({ status: "awaiting_banklink" }))).toBe("Awaiting secure sync");
    expect(accountStatusLabel(account())).toBe("Statement ready");
  });
});