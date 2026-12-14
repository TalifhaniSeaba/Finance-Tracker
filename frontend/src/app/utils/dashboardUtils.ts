import type { Account, AccountTransaction } from "../services/accountServices";


export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const formatCurrency = (value: number, currency = "ZAR") => {
  try {
    return new Intl.NumberFormat("en-ZA", { style: "currency", currency: currency || "ZAR", maximumFractionDigits: 2 }).format(value);
  } catch {
    return new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR", maximumFractionDigits: 2 }).format(value);
  }
};

export const displayDate = (value: string | null | undefined) => {
  if (!value) return "—";
  const date = new Date(value.includes("T") ? value : `${value}T12:00:00`);
  return isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(date);
};

export function formatAxisValue(value: number): string {
  const trim = (n: number) => Number(n.toFixed(1)).toString();
  if (value >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (value >= 1_000) return `${trim(value / 1_000)}k`;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}


const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

export function parseIsoDate(value: string | null | undefined): { y: number; m: number; d: number } | null {
  const match = ISO_DATE.exec(value ?? "");
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

const pad = (value: number) => String(value).padStart(2, "0");
const toIso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

export function addDays(iso: string, delta: number): string {
  const parts = parseIsoDate(iso);
  if (!parts) return iso;
  const date = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + delta));
  return toIso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function daysBetween(fromIso: string, toIsoValue: string): number {
  const a = parseIsoDate(fromIso);
  const b = parseIsoDate(toIsoValue);
  if (!a || !b) return 0;
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

function lastDayOfMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function localTodayIso(now: Date = new Date()): string {
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export type DateRange = "all" | "past-7" | "past-30" | "past-90" | "this-month";
export function isInDateRange(dateValue: string, range: string, anchorDate?: string, now: Date = new Date()): boolean {
  if (range === "all") return true;
  if (!parseIsoDate(dateValue)) return true;

  const iso = dateValue.slice(0, 10);
  const today = localTodayIso(now);
  const anchorIso = anchorDate && parseIsoDate(anchorDate) ? anchorDate.slice(0, 10) : null;
  const anchor = anchorIso && anchorIso < today ? anchorIso : today;
  const anchorParts = parseIsoDate(anchor)!;

  switch (range) {
    case "past-7":
      return iso >= addDays(anchor, -6) && iso <= anchor;
    case "past-30":
      return iso >= addDays(anchor, -29) && iso <= anchor;
    case "past-90":
      return iso >= addDays(anchor, -89) && iso <= anchor;
    case "this-month":
      return iso >= toIso(anchorParts.y, anchorParts.m, 1) && iso <= toIso(anchorParts.y, anchorParts.m, lastDayOfMonth(anchorParts.y, anchorParts.m));
    default:
      return true;
  }
}

export function latestDate(transactions: AccountTransaction[]): string {
  return transactions.reduce((latest, transaction) => (transaction.date > latest ? transaction.date : latest), "");
}

export function textField(transaction: AccountTransaction, key: string): string | null {
  const value = (transaction as unknown as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export type TransactionKind = "income" | "expense" | "transfer" | "unknown";

export const TRANSFER_CATEGORY = "transfer";

export function transactionKind(transaction: AccountTransaction): TransactionKind {
  if (transaction.category?.trim().toLowerCase() === TRANSFER_CATEGORY) return "transfer";
  const type = transaction.type as string;
  return type === "income" || type === "expense" || type === "transfer" ? type : "unknown";
}

export function transactionLabel(transaction: AccountTransaction): string {
  return textField(transaction, "name") ?? textField(transaction, "counterparty") ?? (transaction.category?.trim() || "Transaction");
}

const isUncategorised = (transaction: AccountTransaction) => !transaction.category?.trim() || transaction.category.trim().toLowerCase() === "other";

export function needsReview(transaction: AccountTransaction): boolean {
  const kind = transactionKind(transaction);
  return kind === "unknown" || textField(transaction, "status") === "needs_review" || (kind === "expense" && isUncategorised(transaction));
}

const cents = (value: number) => Math.round(Math.abs(value) * 100);

export type Summary = {
  income: number;
  expenses: number;
  net: number;
  incomeCount: number;
  expenseCount: number;
  transferTotal: number;
  transferCount: number;
  unclassifiedTotal: number;
  unclassifiedCount: number;
  reviewCount: number;
  count: number;
  firstDate: string | null;
  lastDate: string | null;
};
export function summarise(transactions: AccountTransaction[]): Summary {
  let income = 0;
  let expenses = 0;
  let transfers = 0;
  let unclassified = 0;
  const summary: Summary = {
    income: 0, expenses: 0, net: 0, incomeCount: 0, expenseCount: 0, transferTotal: 0, transferCount: 0,
    unclassifiedTotal: 0, unclassifiedCount: 0, reviewCount: 0, count: transactions.length, firstDate: null, lastDate: null,
  };

  for (const transaction of transactions) {
    const value = cents(transaction.amount);
    const kind = transactionKind(transaction);
    if (kind === "income") {
      income += value;
      summary.incomeCount += 1;
    } else if (kind === "expense") {
      expenses += value;
      summary.expenseCount += 1;
    } else if (kind === "transfer") {
      transfers += value;
      summary.transferCount += 1;
    } else {
      unclassified += value;
      summary.unclassifiedCount += 1;
    }
    if (needsReview(transaction)) summary.reviewCount += 1;

    if (parseIsoDate(transaction.date)) {
      if (!summary.firstDate || transaction.date < summary.firstDate) summary.firstDate = transaction.date;
      if (!summary.lastDate || transaction.date > summary.lastDate) summary.lastDate = transaction.date;
    }
  }

  summary.income = income / 100;
  summary.expenses = expenses / 100;
  summary.net = (income - expenses) / 100;
  summary.transferTotal = transfers / 100;
  summary.unclassifiedTotal = unclassified / 100;
  return summary;
}
export function recentTransactions(transactions: AccountTransaction[], limit: number): AccountTransaction[] {
  return transactions
    .map((transaction, index) => ({ transaction, index }))
    .sort((a, b) => (a.transaction.date === b.transaction.date ? b.index - a.index : a.transaction.date < b.transaction.date ? 1 : -1))
    .slice(0, limit)
    .map((entry) => entry.transaction);
}
export function allocatePercents(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);
  const raw = values.map((value) => (value / total) * 100);
  const floors = raw.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - floors[index] })).sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; remainder > 0 && i < order.length; i += 1, remainder -= 1) floors[order[i].index] += 1;
  return floors;
}

export type CategoryTotal = { category: string; amount: number; count: number; share: number; percent: number };

export function groupExpensesByCategory(transactions: AccountTransaction[]): CategoryTotal[] {
  const grouped = new Map<string, { cents: number; count: number }>();
  for (const transaction of transactions) {
    if (transactionKind(transaction) !== "expense") continue;
    const category = transaction.category?.trim() || "Other";
    const entry = grouped.get(category) ?? { cents: 0, count: 0 };
    entry.cents += cents(transaction.amount);
    entry.count += 1;
    grouped.set(category, entry);
  }

  const sorted = [...grouped.entries()].sort(([nameA, a], [nameB, b]) => b.cents - a.cents || nameA.localeCompare(nameB));
  const total = sorted.reduce((sum, [, entry]) => sum + entry.cents, 0);
  const percents = allocatePercents(sorted.map(([, entry]) => entry.cents));
  return sorted.map(([category, entry], index) => ({
    category,
    amount: entry.cents / 100,
    count: entry.count,
    share: total ? entry.cents / total : 0,
    percent: percents[index],
  }));
}


export type Granularity = "day" | "week" | "month";
export type Bucket = { key: string; label: string; title: string; start: string; income: number; expense: number };

function mondayOf(iso: string): string {
  const parts = parseIsoDate(iso)!;
  const weekday = new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay(); // 0 = Sunday
  return addDays(iso, -((weekday + 6) % 7));
}

function nextMonth(iso: string): string {
  const parts = parseIsoDate(iso)!;
  return parts.m === 12 ? toIso(parts.y + 1, 1, 1) : toIso(parts.y, parts.m + 1, 1);
}

const dayLabel = (iso: string) => {
  const parts = parseIsoDate(iso)!;
  return `${parts.d} ${MONTH_SHORT[parts.m - 1]}`;
};

const MAX_MONTH_BUCKETS = 18;

export function buildActivityBuckets(transactions: AccountTransaction[]): { granularity: Granularity; buckets: Bucket[] } {
  const relevant = transactions.filter((transaction) => {
    const kind = transactionKind(transaction);
    return (kind === "income" || kind === "expense") && parseIsoDate(transaction.date);
  });
  if (relevant.length === 0) return { granularity: "day", buckets: [] };

  const dates = relevant.map((transaction) => transaction.date.slice(0, 10)).sort();
  const first = dates[0];
  const last = dates[dates.length - 1];
  const span = daysBetween(first, last);
  const granularity: Granularity = span <= 13 ? "day" : span <= 99 ? "week" : "month";

  const keyFor = (iso: string) => (granularity === "day" ? iso : granularity === "week" ? mondayOf(iso) : `${iso.slice(0, 7)}-01`);
  const stepFrom = (iso: string) => (granularity === "day" ? addDays(iso, 1) : granularity === "week" ? addDays(iso, 7) : nextMonth(iso));

  const incomeByKey = new Map<string, number>();
  const expenseByKey = new Map<string, number>();
  for (const transaction of relevant) {
    const key = keyFor(transaction.date.slice(0, 10));
    const target = transactionKind(transaction) === "income" ? incomeByKey : expenseByKey;
    target.set(key, (target.get(key) ?? 0) + cents(transaction.amount));
  }

  const keys: string[] = [];
  for (let key = keyFor(first); key <= keyFor(last); key = stepFrom(key)) keys.push(key);
  const visible = granularity === "month" ? keys.slice(-MAX_MONTH_BUCKETS) : keys;

  const multiYear = parseIsoDate(first)!.y !== parseIsoDate(last)!.y;
  const buckets = visible.map((key): Bucket => {
    const parts = parseIsoDate(key)!;
    let label = dayLabel(key);
    let title = label;
    if (granularity === "week") title = `${dayLabel(key)} – ${dayLabel(addDays(key, 6))}`;
    if (granularity === "month") {
      label = multiYear ? `${MONTH_SHORT[parts.m - 1]} ${String(parts.y).slice(2)}` : MONTH_SHORT[parts.m - 1];
      title = `${MONTH_SHORT[parts.m - 1]} ${parts.y}`;
    }
    return { key, label, title, start: key, income: (incomeByKey.get(key) ?? 0) / 100, expense: (expenseByKey.get(key) ?? 0) / 100 };
  });
  return { granularity, buckets };
}

export function axisScale(maxValue: number, targetTicks = 4): { max: number; step: number; ticks: number[] } {
  if (!(maxValue > 0)) return { max: 100, step: 25, ticks: [0, 25, 50, 75, 100] };
  const rough = maxValue / targetTicks;
  const exponent = Math.floor(Math.log10(rough));
  const fraction = rough / 10 ** exponent;
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  const step = niceFraction * 10 ** exponent;
  const count = Math.ceil(maxValue / step - 1e-9);
  const ticks = Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)));
  return { max: ticks[ticks.length - 1], step, ticks };
}


export const CATEGORY_THEMES: Record<string, { color: string; pillClass: string }> = {
  Food: { color: "#f97316", pillClass: "category-pill--food" },
  Housing: { color: "#3b82f6", pillClass: "category-pill--housing" },
  Transport: { color: "#8b5cf6", pillClass: "category-pill--transport" },
  Subscriptions: { color: "#ec4899", pillClass: "category-pill--subscriptions" },
  Healthcare: { color: "#ef4444", pillClass: "category-pill--healthcare" },
  Shopping: { color: "#14b8a6", pillClass: "category-pill--shopping" },
  Fees: { color: "#64748b", pillClass: "category-pill--fees" },
  Transfer: { color: "#06b6d4", pillClass: "category-pill--transfer" },
  Income: { color: "#10b981", pillClass: "category-pill--income" },
  Other: { color: "#94a3b8", pillClass: "category-pill--other" },
  
  "Airtime & Data": { color: "#0ea5e9", pillClass: "category-pill--other" },
  Insurance: { color: "#a855f7", pillClass: "category-pill--other" },
  Cash: { color: "#eab308", pillClass: "category-pill--other" },
  Education: { color: "#22c55e", pillClass: "category-pill--other" },
  "Debt Payments": { color: "#dc2626", pillClass: "category-pill--other" },
  Entertainment: { color: "#f472b6", pillClass: "category-pill--other" },
  Refund: { color: "#34d399", pillClass: "category-pill--income" },
};

const FALLBACK_COLORS = ["#6366f1", "#0891b2", "#d97706", "#7c3aed", "#059669", "#db2777", "#2563eb", "#ca8a04"];
export function getCategoryTheme(category: string): { color: string; pillClass: string } {
  const known = CATEGORY_THEMES[category];
  if (known) return known;
  let hash = 0;
  for (const character of category) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return { color: FALLBACK_COLORS[hash % FALLBACK_COLORS.length], pillClass: "category-pill--other" };
}


export function bankCardTheme(bank: string) {
  const clean = (bank || "").toLowerCase();
  if (clean.includes("fnb") || clean.includes("first national")) return "account-card--fnb";
  if (clean.includes("standard")) return "account-card--standard-bank";
  if (clean.includes("absa")) return "account-card--absa";
  if (clean.includes("capitec")) return "account-card--capitec";
  if (clean.includes("nedbank")) return "account-card--nedbank";
  if (clean.includes("discovery")) return "account-card--discovery";
  return "account-card--default";
}

export function accountBalanceKnown(account: Pick<Account, "balance" | "balanceSource" | "status">): boolean {
  if (typeof account.balance !== "number" || !Number.isFinite(account.balance)) return false;
  return account.balance !== 0 || account.balanceSource === "statement" || account.status === "connected";
}

export function accountStatusLabel(account: Account) {
  if (account.balanceSource === "statement" && account.balanceAsOf) return `Statement verified (${displayDate(account.balanceAsOf)})`;
  if (account.status === "connected") return "Connected";
  return account.status === "awaiting_banklink" ? "Awaiting secure sync" : "Statement ready";
}