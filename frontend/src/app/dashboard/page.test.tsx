import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Account, AccountTransaction } from "../services/accountServices";
import {
  createAccount,
  deleteAccount,
  listAccountTransactions,
  listAccounts,
  startBanklinkConnection,
  updateAccount,
  uploadStatement,
} from "../services/accountServices";
import { formatCurrency } from "../utils/dashboardUtils";
import DashboardPage from "./page";

jest.mock("../services/accountServices", () => ({
  listAccounts: jest.fn(),
  listAccountTransactions: jest.fn(),
  createAccount: jest.fn(),
  updateAccount: jest.fn(),
  deleteAccount: jest.fn(),
  uploadStatement: jest.fn(),
  startBanklinkConnection: jest.fn(),
}));

jest.mock("../components/DashboardNavbar", () => ({ __esModule: true, default: () => null }));

jest.mock("next/link", () => {
  //const React = require("react") as typeof import("react");
  return {
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => React.createElement("a", { href, ...rest }, children),
  };
});


const STORAGE_KEY = "finats:selected-account-id";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1", name: "Main", bank: "FNB", number: "1234", source: "statement", status: "statement_ready", color: "#0b5cff", currency: "ZAR",
    balance: 291.87, balanceSource: "statement", balanceAsOf: "2026-03-05", statementName: "march.pdf", statementPeriodStart: "2026-01-01",
    statementPeriodEnd: "2026-03-05", lastSyncedAt: null,
    ...overrides,
  };
}

type TestTransaction = AccountTransaction & { status?: "classified" | "needs_review" };

let txCounter = 0;
function makeTx(overrides: Partial<TestTransaction> = {}): AccountTransaction {
  txCounter += 1;
  return { id: `tx-${txCounter}`, accountId: "acc-1", name: `Row ${txCounter}`, currency: "ZAR", date: "2026-03-02", amount: 100, type: "expense", category: "Food", ...overrides };
}

function standardTransactions(): AccountTransaction[] {
  return [
    makeTx({ id: "old", date: "2026-01-15", amount: 500, category: "Housing", name: "Rent January" }),
    makeTx({ id: "salary", date: "2026-03-01", type: "income", amount: 1000, category: "Income", name: "Salary Acme" }),
    makeTx({ id: "food", date: "2026-03-02", amount: 250.5, category: "Food", name: "POS Purchase Checkers" }),
    makeTx({ id: "uber", date: "2026-03-03", amount: 49.5, category: "Transport", name: "Uber trip", status: "needs_review" }),
    makeTx({ id: "move", date: "2026-03-04", type: "expense", amount: 300, category: "Transfer", name: "FNB App Transfer To Savings" }),
    makeTx({ id: "mystery", date: "2026-03-05", amount: 75, category: "Other", name: "Mystery debit" }),
  ];
}

const importResult = (overrides: Partial<{ transactionCount: number; parsedCount: number; overlapCount: number; periodStart: string | null; periodEnd: string | null }> = {}) => ({
  id: "imp-1", status: "completed", transactionCount: 10, parsedCount: 10, overlapCount: 0, periodStart: "2026-03-27", periodEnd: "2026-06-27", ...overrides,
});

const norm = (value: string) => value.replace(/\s+/g, " ");
const money = (value: number) => norm(formatCurrency(value));

function mockServer(accounts: Account[], transactionsByAccount: Record<string, AccountTransaction[]> = {}) {
  jest.mocked(listAccounts).mockResolvedValue({ accounts });
  jest.mocked(listAccountTransactions).mockImplementation(async (id: string) => ({ transactions: transactionsByAccount[id] ?? [] }));
}

async function renderDashboard(accounts: Account[], transactionsByAccount: Record<string, AccountTransaction[]> = {}) {
  mockServer(accounts, transactionsByAccount);
  const user = userEvent.setup();
  render(<DashboardPage />);
  if (accounts.length > 0) {
    await screen.findByRole("heading", { level: 2, name: accounts[0].name });
    // Let the first transactions request finish, so no state update lands after the test has ended.
    await waitFor(() => expect(screen.queryByText("Loading transactions…")).not.toBeInTheDocument());
  } else {
    // No account to wait for: just let the accounts request settle inside act().
    await act(async () => { await Promise.resolve(); });
  }
  return user;
}

const summaryCards = () => within(screen.getByLabelText("Financial summary"));

/** The "Spending categories" card; category names also appear in the recent-transactions list. */
async function categoriesPanel(): Promise<HTMLElement> {
  const heading = await screen.findByRole("heading", { name: "Spending categories" });
  return heading.closest("article") as HTMLElement;
}

beforeEach(() => {
  txCounter = 0;
  localStorage.clear();
  window.history.pushState({}, "", "/dashboard");
  jest.resetAllMocks();
  // Jest fakes everything by default. Only Date is faked here, so timers stay real and Testing Library can wait.
  jest.useFakeTimers({
    now: new Date("2026-07-01T10:00:00"),
    doNotFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate", "nextTick", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback", "hrtime", "performance"],
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});


describe("loading", () => {
  it("invites the user to connect an account when there are none", async () => {
    await renderDashboard([]);
    expect(await screen.findByRole("heading", { name: "Connect your first account." })).toBeInTheDocument();
    expect(screen.getByText("Bring in your real bank data")).toBeInTheDocument();
    expect(screen.getByText("No connected accounts")).toBeInTheDocument();
    expect(listAccountTransactions).not.toHaveBeenCalled();
  });

  it("shows an error when the accounts cannot be loaded", async () => {
    jest.mocked(listAccounts).mockRejectedValue(new Error("Network down"));
    render(<DashboardPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
  });

  it("explains when an account's transactions fail to load", async () => {
    jest.mocked(listAccounts).mockResolvedValue({ accounts: [makeAccount()] });
    jest.mocked(listAccountTransactions).mockRejectedValue(new Error("boom"));
    render(<DashboardPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t load the transactions/i);
    expect(summaryCards().getAllByText("—").length).toBeGreaterThan(0);
  });

  it("shows placeholders and empty states for an account with no transactions", async () => {
    await renderDashboard([makeAccount({ balance: 0, balanceSource: null })]);
    await screen.findByText(/income and expense activity will appear/i);
    expect(summaryCards().getAllByText("—")).toHaveLength(4);
    expect(screen.getByText(/classified expense categories will appear/i)).toBeInTheDocument();
    expect(screen.getByText(/recent transactions will appear/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Import summary")).not.toBeInTheDocument();
  });

  it("shows a loading message until the transactions arrive", async () => {
    let resolve!: (value: { transactions: AccountTransaction[] }) => void;
    jest.mocked(listAccounts).mockResolvedValue({ accounts: [makeAccount()] });
    jest.mocked(listAccountTransactions).mockReturnValue(new Promise((done) => { resolve = done; }));
    render(<DashboardPage />);
    expect(await screen.findByText("Loading transactions…")).toBeInTheDocument();
    await act(async () => resolve({ transactions: [makeTx({ type: "income", amount: 10, category: "Income" })] }));
    await waitFor(() => expect(screen.queryByText("Loading transactions…")).not.toBeInTheDocument());
  });
});


describe("summary metrics", () => {
  it("totals income, expenses and net savings from the parsed transactions", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    await waitFor(() => expect(summaryCards().getByText(money(1000))).toBeInTheDocument());
    expect(summaryCards().getByText(money(875))).toBeInTheDocument(); // 500 + 250.50 + 49.50 + 75, without the 300 transfer
    expect(summaryCards().getByText(money(125))).toBeInTheDocument(); // net
    expect(summaryCards().getByText("1 credit")).toBeInTheDocument();
    expect(summaryCards().getByText("4 debits")).toBeInTheDocument();
  });

  it("shows the statement balance", async () => {
    await renderDashboard([makeAccount({ balance: 291.87 })], { "acc-1": standardTransactions() });
    expect(await summaryCards().findByText(money(291.87))).toBeInTheDocument();
    expect(summaryCards().getByText("Closing balance")).toBeInTheDocument();
  });

  it("flags an overdrawn balance instead of hiding it", async () => {
    await renderDashboard([makeAccount({ balance: -336 })], { "acc-1": standardTransactions() });
    expect(await summaryCards().findByText("Overdrawn")).toBeInTheDocument();
    expect(summaryCards().getByText(/336/)).toBeInTheDocument();
  });

  it("shows a verified balance of zero as R0, not as 'no data'", async () => {
    await renderDashboard([makeAccount({ balance: 0, balanceSource: "statement" })], { "acc-1": standardTransactions() });
    expect(await summaryCards().findByText(money(0))).toBeInTheDocument();
    expect(screen.queryByText("Awaiting sync")).not.toBeInTheDocument();
  });

  it("treats a zero balance with no trustworthy source as unknown", async () => {
    await renderDashboard([makeAccount({ balance: 0, balanceSource: null })], { "acc-1": standardTransactions() });
    await summaryCards().findByText("Awaiting imported data");
    expect(screen.getByText("Awaiting sync")).toBeInTheDocument();
  });

  it("formats everything in the account's own currency", async () => {
    await renderDashboard([makeAccount({ currency: "USD", balance: 2500 })], {
      "acc-1": [makeTx({ type: "income", category: "Income", amount: 1200, currency: "USD", name: "Contract payment" })],
    });
    const usd = (value: number) => norm(formatCurrency(value, "USD"));
    expect(await summaryCards().findByText(usd(2500))).toBeInTheDocument(); // balance
    expect(summaryCards().getAllByText(usd(1200)).length).toBeGreaterThan(0); // income
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    expect(list).toHaveTextContent(`+${usd(1200)}`);
    expect(screen.queryByText(money(1200))).not.toBeInTheDocument();
  });

  it("shows R0 for income when there are only expenses, rather than a dash", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx({ amount: 80 })] });
    await waitFor(() => expect(summaryCards().getByText(money(80))).toBeInTheDocument());
    expect(summaryCards().getAllByText(money(0))).toHaveLength(1); // income
    expect(summaryCards().getByText("Spending exceeds income")).toBeInTheDocument();
  });
});

describe("import summary", () => {
  it("lists what is excluded from the totals so they can be checked against the statement", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const summary = await screen.findByLabelText("Import summary");
    expect(summary).toHaveTextContent("6 transactions");
    expect(summary).toHaveTextContent(new RegExp(`1 transfer \\(${money(300).replace(/[()]/g, "\\$&")}\\) not counted as income or expenses`));
    expect(within(summary).getByRole("link", { name: "2 need review" })).toHaveAttribute("href", "/transactions"); // uber (status) + uncategorised
  });

  it("stays quiet when everything is classified", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx(), makeTx({ type: "income", category: "Income" })] });
    const summary = await screen.findByLabelText("Import summary");
    expect(summary).not.toHaveTextContent(/transfer/);
    expect(summary).not.toHaveTextContent(/unclassified/);
    expect(within(summary).queryByRole("link")).not.toBeInTheDocument();
  });

  it("warns about rows whose type the dashboard does not recognise", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx({ type: "mystery" as unknown as "income", amount: 20, category: "Other" })] });
    const summary = await screen.findByLabelText("Import summary");
    expect(summary).toHaveTextContent("1 unclassified transaction");
  });
});


describe("income vs expenses chart", () => {
  it("draws one pair of bars per calendar week, including quiet weeks", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const chart = await screen.findByRole("img", { name: /by week/i });
    expect(within(chart).getAllByTestId("income-bar")).toHaveLength(8); // 12 Jan to 2 Mar
    expect(within(chart).getAllByTestId("expense-bar")).toHaveLength(8);
  });

  it("describes the chart for screen readers", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const chart = await screen.findByRole("img", { name: /by week/i });
    const label = norm(chart.getAttribute("aria-label") ?? "");
    expect(label).toContain(money(1000));
    expect(label).toContain(money(875));
  });

  it("does not count transfers or unclassified rows in the totals", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    await screen.findByRole("img", { name: /by week/i });
    expect(screen.getByText(`Outflow: ${money(875)}`)).toBeInTheDocument();
    expect(screen.getByText(`Inflow: ${money(1000)}`)).toBeInTheDocument();
  });
});

describe("spending categories", () => {
  it("lists expense categories largest first with percentages that add up to 100", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const panel = within(await categoriesPanel());
    const names = panel.getAllByText(/^(Housing|Food|Other|Transport)$/, { selector: "b" }).map((node) => node.textContent);
    expect(names).toEqual(["Housing", "Food", "Other", "Transport"]); // the Transfer category is not spending
    expect(panel.queryByText("Transfer")).not.toBeInTheDocument();
    // 500/875 = 57.1%, 250.5/875 = 28.6%, 75/875 = 8.6%, 49.5/875 = 5.7% -> 57 + 29 + 8 + 6 = 100
    expect(panel.getByText("57% of expenses")).toBeInTheDocument();
    expect(panel.getByText("29% of expenses")).toBeInTheDocument();
    expect(panel.getByText("8% of expenses")).toBeInTheDocument();
    expect(panel.getByText("6% of expenses")).toBeInTheDocument();
    expect(panel.getAllByText("1 transaction")).toHaveLength(4);
  });

  it("shows a category the classifier added with its own colour", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx({ category: "Airtime & Data", amount: 50 })] });
    const panel = within(await categoriesPanel());
    expect(panel.getByText("Airtime & Data")).toBeInTheDocument();
    const dot = document.querySelector<HTMLElement>(".category-card .category-badge-dot");
    expect(dot?.style.backgroundColor).toBe("rgb(14, 165, 233)");
  });
});

describe("recent transactions", () => {
  it("shows the newest transactions first with signed amounts", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("div > div")?.textContent)).toEqual([
      "Mystery debit",
      "FNB App Transfer To Savings",
      "Uber trip",
      "POS Purchase Checkers",
      "Salary Acme",
      "Rent January",
    ]);
    expect(rows[4]).toHaveTextContent(`+${money(1000)}`);
    expect(rows[3]).toHaveTextContent(`-${money(250.5)}`);
    expect(rows[1]).not.toHaveTextContent(/[+-]R/); // transfers carry no sign
  });

  it("shows the running balance after each transaction when the API provides it", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx({ name: "With balance", balanceAfter: 291.87 }), makeTx({ name: "Without balance" })] });
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    const [without, withBalance] = within(list).getAllByRole("listitem");
    expect(withBalance).toHaveTextContent(`Balance ${money(291.87)}`);
    expect(without).not.toHaveTextContent("Balance");
  });

  it("labels rows with the transaction name, falling back to the counterparty", async () => {
    await renderDashboard([makeAccount()], { "acc-1": [makeTx({ name: "", counterparty: "Checkers", date: "2026-03-03" }), makeTx({ name: "FNB OB Pmt Acme", date: "2026-03-02" })] });
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    expect(within(list).getByText("Checkers")).toBeInTheDocument();
    expect(within(list).getByText("FNB OB Pmt Acme")).toBeInTheDocument();
  });

  it("marks rows that need review", async () => {
    await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    expect(within(list).getAllByText("Needs review")).toHaveLength(2);
  });

  it("shows at most eight rows", async () => {
    const many = Array.from({ length: 12 }, (_, index) => makeTx({ date: `2026-03-${String(index + 1).padStart(2, "0")}`, name: `Row ${index + 1}` }));
    await renderDashboard([makeAccount()], { "acc-1": many });
    const list = await screen.findByRole("list", { name: "Recent transactions" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    expect(within(list).getByText("Row 12")).toBeInTheDocument();
    expect(within(list).queryByText("Row 1")).not.toBeInTheDocument();
  });
});

describe("period filter", () => {
  it("anchors 'past 7 days' on the last day of the statement and updates every panel", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    await waitFor(() => expect(summaryCards().getByText(money(875))).toBeInTheDocument());

    await user.selectOptions(screen.getByRole("combobox", { name: /period/i }), "past-7");

    // The January rent falls outside 27 Feb to 5 Mar
    await waitFor(() => expect(summaryCards().getByText(money(375))).toBeInTheDocument()); // 250.50 + 49.50 + 75
    expect(summaryCards().getByText(money(1000))).toBeInTheDocument();
    expect(summaryCards().getByText(money(625))).toBeInTheDocument();
    expect(screen.queryByText("Housing")).not.toBeInTheDocument();
    expect(screen.queryByText("Rent January")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Import summary")).toHaveTextContent("5 transactions");
  });

  it("returns to the full statement when 'all' is chosen again", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    const select = screen.getByRole("combobox", { name: /period/i });
    await user.selectOptions(select, "this-month");
    await waitFor(() => expect(summaryCards().getByText(money(375))).toBeInTheDocument());
    await user.selectOptions(select, "all");
    await waitFor(() => expect(summaryCards().getByText(money(875))).toBeInTheDocument());
  });
});


describe("account selection", () => {
  const second = makeAccount({ id: "acc-2", name: "Savings", bank: "Capitec", number: "9876", balance: 5000 });

  it("loads the transactions of the account that is clicked", async () => {
    const user = await renderDashboard([makeAccount(), second], {
      "acc-1": standardTransactions(),
      "acc-2": [makeTx({ accountId: "acc-2", type: "income", amount: 42, category: "Income", name: "Interest" })],
    });
    await user.click(screen.getByRole("button", { name: "Select Savings" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Savings" })).toBeInTheDocument();
    expect(listAccountTransactions).toHaveBeenCalledWith("acc-2");
    expect(await within(screen.getByRole("list", { name: "Recent transactions" })).findByText("Interest")).toBeInTheDocument();
    expect(screen.queryByText("Mystery debit")).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-2");
  });

  it("never shows the previous account's rows while the new account loads", async () => {
    const user = await renderDashboard([makeAccount(), second], { "acc-1": standardTransactions() });
    await screen.findByText("Mystery debit");

    let resolveSecond!: (value: { transactions: AccountTransaction[] }) => void;
    jest.mocked(listAccountTransactions).mockImplementation((id: string) =>
      id === "acc-2" ? new Promise((done) => { resolveSecond = done; }) : Promise.resolve({ transactions: standardTransactions() }),
    );
    await user.click(screen.getByRole("button", { name: "Select Savings" }));

    expect(await screen.findByText("Loading transactions…")).toBeInTheDocument();
    expect(screen.queryByText("Mystery debit")).not.toBeInTheDocument();
    await act(async () => resolveSecond({ transactions: [] }));
    await waitFor(() => expect(screen.queryByText("Loading transactions…")).not.toBeInTheDocument());
  });

  it("ignores a slow response for an account that is no longer selected", async () => {
    let resolveFirst!: (value: { transactions: AccountTransaction[] }) => void;
    jest.mocked(listAccounts).mockResolvedValue({ accounts: [makeAccount(), second] });
    jest.mocked(listAccountTransactions).mockImplementation((id: string) =>
      id === "acc-1"
        ? new Promise((done) => { resolveFirst = done; })
        : Promise.resolve({ transactions: [makeTx({ accountId: "acc-2", name: "Savings row", type: "income", category: "Income" })] }),
    );
    const user = userEvent.setup();
    render(<DashboardPage />);
    await screen.findByRole("heading", { level: 2, name: "Main" });

    await user.click(screen.getByRole("button", { name: "Select Savings" }));
    await screen.findByText("Savings row");
    await act(async () => resolveFirst({ transactions: standardTransactions() }));

    expect(screen.getByText("Savings row")).toBeInTheDocument();
    expect(screen.queryByText("Mystery debit")).not.toBeInTheDocument();
  });

  it("restores the account selected last time", async () => {
    localStorage.setItem(STORAGE_KEY, "acc-2");
    mockServer([makeAccount(), second]);
    render(<DashboardPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Savings" })).toBeInTheDocument();
  });

  it("falls back to the first account when the remembered one no longer exists", async () => {
    localStorage.setItem(STORAGE_KEY, "deleted-account");
    mockServer([makeAccount(), second]);
    render(<DashboardPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Main" })).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-1");
  });

  it("still works when browser storage is blocked", async () => {
    jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    mockServer([makeAccount()], { "acc-1": standardTransactions() });
    render(<DashboardPage />);
    expect(await screen.findByRole("heading", { level: 2, name: "Main" })).toBeInTheDocument();
  });
});


describe("add account form", () => {
  it("asks for a label and the last four digits", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    await user.click(screen.getByRole("button", { name: "Continue to Banklink" }));
    expect(screen.getByText("Account label is required")).toBeInTheDocument();
    expect(screen.getByText("Last 4 digits are required")).toBeInTheDocument();
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("only accepts digits in the last-four field", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    const input = screen.getByLabelText("Last four digits");
    fireEvent.change(input, { target: { value: "ab12" } }); // e.g. pasted text
    expect(input).toHaveValue("12");
    expect(screen.getByText("Numbers only — letters are not allowed")).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "123456");
    expect(input).toHaveValue("1234");
  });

  it("clears the label error as soon as something is typed", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    await user.click(screen.getByRole("button", { name: "Continue to Banklink" }));
    await user.type(screen.getByLabelText(/^Account label/), "S");
    expect(screen.queryByText("Account label is required")).not.toBeInTheDocument();
  });

  it("switches to statement upload for banks without Banklink", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    await user.selectOptions(screen.getByLabelText("Bank"), "Capitec");
    expect(screen.getByRole("button", { name: /connect with banklink/i })).toBeDisabled();
    expect(screen.getByText("Not available for this bank yet")).toBeInTheDocument();
    expect(screen.getByText("Choose a CSV or PDF statement")).toBeInTheDocument();
  });

  it("requires a statement file for statement imports", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    await user.selectOptions(screen.getByLabelText("Bank"), "Absa");
    await user.type(screen.getByLabelText("Account label"), "Cheque");
    await user.type(screen.getByLabelText("Last four digits"), "4821");
    await user.click(screen.getByRole("button", { name: "Import statement" }));
    expect(screen.getByText("Please choose a statement file")).toBeInTheDocument();
    expect(createAccount).not.toHaveBeenCalled();
  });

  it("closes without saving", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Add another account" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("statement upload", () => {
  async function fillStatementForm(user: ReturnType<typeof userEvent.setup>, fileName = "june.pdf") {
    await user.selectOptions(screen.getByLabelText("Bank"), "Capitec");
    await user.type(screen.getByLabelText("Account label"), "Everyday");
    await user.type(screen.getByLabelText("Last four digits"), "4821");
    const file = new File(["%PDF-1.4"], fileName, { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Statement file"), file);
    return file;
  }

  const created = makeAccount({ id: "new-1", name: "Everyday", bank: "Capitec", number: "4821", balance: 0, balanceSource: null });
  const imported = makeAccount({ id: "new-1", name: "Everyday", bank: "Capitec", number: "4821", balance: 291.87, statementName: "june.pdf" });

  it("imports the statement, selects the new account and reports the result", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockResolvedValue({ account: created });
    jest.mocked(uploadStatement).mockResolvedValue({ account: imported, import: importResult({ transactionCount: 409, parsedCount: 412, overlapCount: 3 }) });
    jest.mocked(listAccountTransactions).mockResolvedValue({ transactions: [makeTx({ accountId: "new-1", name: "Imported row", type: "income", category: "Income" })] });

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    const file = await fillStatementForm(user);
    await user.click(screen.getByRole("button", { name: "Import statement" }));

    const dialog = await screen.findByRole("dialog", { name: "Account connected!" });
    expect(createAccount).toHaveBeenCalledWith({ name: "Everyday", bank: "Capitec", last4: "4821", source: "statement", statementName: "june.pdf" });
    expect(uploadStatement).toHaveBeenCalledWith("new-1", file);
    expect(dialog).toHaveTextContent("june.pdf");
    expect(dialog).toHaveTextContent("Rows read from statement412");
    expect(dialog).toHaveTextContent("Transactions imported409");
    expect(dialog).toHaveTextContent("Overlapping transactions skipped3");
    expect(dialog).toHaveTextContent(/Statement period.*2026.*2026/);
    expect(localStorage.getItem(STORAGE_KEY)).toBe("new-1");
    expect(deleteAccount).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "View dashboard" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 2, name: "Everyday" })).toBeInTheDocument();
  });

  it("does not mention skipped rows when nothing overlapped", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockResolvedValue({ account: created });
    jest.mocked(uploadStatement).mockResolvedValue({ account: imported, import: importResult({ transactionCount: 12, parsedCount: 12, overlapCount: 0 }) });
    jest.mocked(listAccountTransactions).mockResolvedValue({ transactions: [] });

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    await fillStatementForm(user);
    await user.click(screen.getByRole("button", { name: "Import statement" }));

    const dialog = await screen.findByRole("dialog", { name: "Account connected!" });
    expect(dialog).not.toHaveTextContent("Overlapping");
  });

  it("removes the account again when the import fails, so no empty account is left behind", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockResolvedValue({ account: created });
    jest.mocked(uploadStatement).mockRejectedValue(new Error("Unable to process this statement file. Please check the file and try again."));
    jest.mocked(deleteAccount).mockResolvedValue(undefined);

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    await fillStatementForm(user);
    await user.click(screen.getByRole("button", { name: "Import statement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Unable to process this statement file.");
    expect(deleteAccount).toHaveBeenCalledTimes(1);
    expect(deleteAccount).toHaveBeenCalledWith("new-1");
    expect(screen.queryByRole("dialog", { name: "Account connected!" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Select Everyday" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Import statement" })).toBeEnabled(); // can try again
  });

  it("still reports the original error if the clean-up itself fails", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockResolvedValue({ account: created });
    jest.mocked(uploadStatement).mockRejectedValue(new Error("Parser exploded"));
    jest.mocked(deleteAccount).mockRejectedValue(new Error("delete failed"));

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    await fillStatementForm(user);
    await user.click(screen.getByRole("button", { name: "Import statement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Parser exploded");
  });

  it("does not try to delete anything when the account was never created", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockRejectedValue(new Error("Could not create"));

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    await fillStatementForm(user);
    await user.click(screen.getByRole("button", { name: "Import statement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not create");
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(uploadStatement).not.toHaveBeenCalled();
  });

  it("removes the account when starting the Banklink connection fails", async () => {
    const user = await renderDashboard([]);
    jest.mocked(createAccount).mockResolvedValue({ account: makeAccount({ id: "new-2", source: "banklink", status: "awaiting_banklink" }) });
    jest.mocked(startBanklinkConnection).mockRejectedValue(new Error("Banklink unavailable"));
    jest.mocked(deleteAccount).mockResolvedValue(undefined);

    await user.click(screen.getAllByRole("button", { name: /add (bank )?account/i })[0]);
    await user.type(screen.getByLabelText("Account label"), "Live feed");
    await user.type(screen.getByLabelText("Last four digits"), "1111");
    await user.click(screen.getByRole("button", { name: "Continue to Banklink" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Banklink unavailable");
    expect(deleteAccount).toHaveBeenCalledWith("new-2");
  });
});

describe("editing an account", () => {
  it("prefills the form and saves the new details", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    jest.mocked(updateAccount).mockResolvedValue({ account: makeAccount({ name: "Renamed" }) });

    await user.click(screen.getByRole("button", { name: "Edit details" }));
    const label = screen.getByLabelText("Account label");
    expect(label).toHaveValue("Main");
    expect(screen.getByLabelText("Last four digits")).toHaveValue("1234");

    await user.clear(label);
    await user.type(label, "Renamed");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(updateAccount).toHaveBeenCalledWith("acc-1", { name: "Renamed", bank: "FNB", last4: "1234" });
    expect(await screen.findByRole("heading", { level: 2, name: "Renamed" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Account details updated.");
  });

  it("imports a newer statement and says how many rows were new and how many overlapped", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    jest.mocked(updateAccount).mockResolvedValue({ account: makeAccount() });
    jest.mocked(uploadStatement).mockResolvedValue({ account: makeAccount(), import: importResult({ transactionCount: 2, parsedCount: 3, overlapCount: 1 }) });

    await user.click(screen.getByRole("button", { name: "Upload newer statement" }));
    await user.upload(screen.getByLabelText("Statement file"), new File(["x"], "july.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Import newer statement" }));

    expect(await screen.findByRole("status")).toHaveTextContent("2 new transactions imported from july.pdf. 1 overlapping transaction was skipped.");
    expect(uploadStatement).toHaveBeenCalledWith("acc-1", expect.any(File));
    expect(deleteAccount).not.toHaveBeenCalled(); // an existing account is never removed on failure
  });

  it("keeps the account when a newer statement fails to import", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    jest.mocked(updateAccount).mockResolvedValue({ account: makeAccount() });
    jest.mocked(uploadStatement).mockRejectedValue(new Error("Bad statement"));

    await user.click(screen.getByRole("button", { name: "Upload newer statement" }));
    await user.upload(screen.getByLabelText("Statement file"), new File(["x"], "july.pdf", { type: "application/pdf" }));
    await user.click(screen.getByRole("button", { name: "Import newer statement" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Bad statement");
    expect(deleteAccount).not.toHaveBeenCalled();
  });
});

describe("deleting an account", () => {
  it("asks for confirmation, then removes the account and forgets the selection", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": standardTransactions() });
    jest.mocked(deleteAccount).mockResolvedValue(undefined);

    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete account?" });
    expect(dialog).toHaveTextContent("Main");
    expect(deleteAccount).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Delete account" }));
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledWith("acc-1"));
    expect(await screen.findByRole("status")).toHaveTextContent("Account deleted.");
    expect(screen.queryByRole("button", { name: "Select Main" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Connect your first account." })).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("selects the next account after deleting the selected one", async () => {
    const user = await renderDashboard([makeAccount(), makeAccount({ id: "acc-2", name: "Savings" })], { "acc-1": [] });
    jest.mocked(deleteAccount).mockResolvedValue(undefined);

    await user.click(screen.getAllByRole("button", { name: "Delete" })[0]);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete account" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Savings" })).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-2");
  });

  it("does nothing when cancelled", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reports a failed deletion and keeps the account", async () => {
    const user = await renderDashboard([makeAccount()], { "acc-1": [] });
    jest.mocked(deleteAccount).mockRejectedValue(new Error("Server said no"));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Server said no");
    expect(screen.getByRole("button", { name: "Select Main" })).toBeInTheDocument();
  });
});


describe("notices", () => {
  it("shows the Banklink result from the redirect URL", async () => {
    window.history.pushState({}, "", "/dashboard?banklink_status=success");
    mockServer([makeAccount()]);
    render(<DashboardPage />);
    expect(await screen.findByRole("status")).toHaveTextContent("Banklink consent completed.");
  });

  it("presents a failed Banklink redirect as an error", async () => {
    window.history.pushState({}, "", "/dashboard?banklink_status=denied");
    mockServer([makeAccount()]);
    render(<DashboardPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Banklink connection denied.");
  });

  it("can be dismissed", async () => {
    window.history.pushState({}, "", "/dashboard?banklink_status=success");
    mockServer([makeAccount()]);
    const user = userEvent.setup();
    render(<DashboardPage />);
    await user.click(await screen.findByRole("button", { name: "Dismiss notice" }));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("polling", () => {
  const pollCalls = (spy: jest.SpyInstance) => spy.mock.calls.filter((call: unknown[]) => call[1] === 5000);

  it("does not poll a finished statement import", async () => {
    const spy = jest.spyOn(window, "setInterval");
    await renderDashboard([makeAccount({ status: "statement_ready" })], { "acc-1": [] });
    expect(pollCalls(spy)).toHaveLength(0);
  });

  it("does not poll a connected Banklink account", async () => {
    const spy = jest.spyOn(window, "setInterval");
    await renderDashboard([makeAccount({ source: "banklink", status: "connected" })], { "acc-1": [] });
    expect(pollCalls(spy)).toHaveLength(0);
  });

  it("polls an account that is still waiting for its first Banklink sync, and picks up the new data", async () => {
    const spy = jest.spyOn(window, "setInterval");
    await renderDashboard([makeAccount({ source: "banklink", status: "awaiting_banklink", balance: 0, balanceSource: null })], { "acc-1": [] });
    const polls = pollCalls(spy);
    expect(polls).toHaveLength(1);

    jest.mocked(listAccounts).mockResolvedValue({ accounts: [makeAccount({ source: "banklink", status: "connected", balance: 1500, balanceSource: "banklink" })] });
    jest.mocked(listAccountTransactions).mockResolvedValue({ transactions: [makeTx({ type: "income", amount: 1500, category: "Income", name: "First synced row" })] });
    await act(async () => { (polls[0][0] as () => void)(); });

    expect(await screen.findByText("First synced row")).toBeInTheDocument();
    await waitFor(() => expect(summaryCards().getByText("Closing balance")).toBeInTheDocument()); // balance is now known
    expect(screen.getAllByText("Banklink live feed · Connected")).toHaveLength(1);
  });

  it("stops polling once the account is connected", async () => {
    const clear = jest.spyOn(window, "clearInterval");
    const spy = jest.spyOn(window, "setInterval");
    await renderDashboard([makeAccount({ source: "banklink", status: "awaiting_banklink" })], { "acc-1": [] });
    const polls = pollCalls(spy);

    jest.mocked(listAccounts).mockResolvedValue({ accounts: [makeAccount({ source: "banklink", status: "connected" })] });
    await act(async () => { (polls[0][0] as () => void)(); });

    await waitFor(() => expect(clear).toHaveBeenCalled());
  });
});