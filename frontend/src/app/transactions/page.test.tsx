import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom";

import TransactionsPage from "./page";
import {
  listAccounts,
  listAccountTransactions,
} from "../services/accountServices";

jest.mock("../components/DashboardNavbar", () => ({
  __esModule: true,
  default: () => <nav data-testid="navbar" />,
}));

jest.mock("../services/accountServices", () => ({
  listAccounts: jest.fn(),
  listAccountTransactions: jest.fn(),
}));

const mockListAccounts = listAccounts as jest.Mock;
const mockListTransactions = listAccountTransactions as jest.Mock;

const STORAGE_KEY = "finats:selected-account-id";


const account1 = { id: "acc-1", name: "Cheque", bank: "Standard Bank", number: "1234" };
const account2 = { id: "acc-2", name: "Savings", bank: "FNB", number: "9876" };

const baseTransactions = [
  {
    id: "t1",
    date: "2026-12-13",
    name: "Woolworths",
    counterparty: "Woolworths Food",
    reference: "REF-WOOL-001",
    category: "Food",
    type: "expense",
    amount: 250.5,
    currency: "ZAR",
    balanceAfter: 9749.5,
  },
  {
    id: "t2",
    date: "2026-12-01",
    name: "Salary",
    counterparty: "Acme Corp",
    reference: "",
    category: "Income",
    type: "income",
    amount: 20000,
    currency: "ZAR",
    balanceAfter: 30000,
  },
  {
    id: "t3",
    date: "2026-11-20",
    name: "Netflix",
    counterparty: "",
    reference: "SUB-NFLX",
    category: "Subscriptions",
    type: "expense",
    amount: 199,
    currency: "ZAR",
    balanceAfter: 10000,
  },
  {
    id: "t4",
    date: "2026-12-10",
    name: "Uber Trip",
    counterparty: "Uber Trips",
    reference: "",
    category: "Transport",
    type: "expense",
    amount: 85,
    currency: "ZAR",
    balanceAfter: null,
  },
];

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const fmt = (value: number, currency = "ZAR") =>
  norm(
    new Intl.NumberFormat("en-ZA", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value)
  );

const statValue = (label: string) =>
  norm(screen.getByText(label).nextElementSibling?.textContent);

const getRow = (name: string) =>
  screen.getByRole("row", { name: `View details for ${name}` });

const queryRow = (name: string) =>
  screen.queryByRole("row", { name: `View details for ${name}` });

type TestAccount = typeof account1;
type TestTransaction = (typeof baseTransactions)[number];

async function renderPage({
  accounts = [account1],
  transactions = baseTransactions,
}: { accounts?: TestAccount[]; transactions?: TestTransaction[] } = {}) {
  mockListAccounts.mockResolvedValue({ accounts });
  mockListTransactions.mockResolvedValue({ transactions });
  const user = userEvent.setup();
  render(<TransactionsPage />);
  if (accounts.length) {
    await screen.findByText(/\d+ of \d+ shown/);
    await waitFor(() => expect(mockListTransactions).toHaveBeenCalled());
  }
  return user;
}


beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  // Only fake Date so waitFor / userEvent keep working with real timers.
  jest.useFakeTimers({
    now: new Date("2026-12-14T10:00:00"),
    doNotFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "setImmediate",
      "clearImmediate",
      "nextTick",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "performance",
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
});


describe("TransactionsPage", () => {
  describe("initial loading", () => {
    it("renders the navbar and page heading", async () => {
      await renderPage();
      expect(screen.getByTestId("navbar")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Transactions" })).toBeInTheDocument();
    });

    it("loads accounts, then loads transactions for the first account", async () => {
      await renderPage({ accounts: [account1, account2] });
      expect(mockListAccounts).toHaveBeenCalledTimes(1);
      expect(mockListTransactions).toHaveBeenCalledWith("acc-1");
    });

    it("shows the selected account in the panel heading", async () => {
      await renderPage();
      expect(
        screen.getByRole("heading", { level: 2 }).textContent?.replace(/\s+/g, " ")
      ).toBe("Transactions for Standard Bank · •••• 1234");
    });

    it("renders every transaction row and the shown count", async () => {
      await renderPage();
      expect(screen.getByRole("table", { name: "Imported transactions" })).toBeInTheDocument();
      baseTransactions.forEach((t) => expect(getRow(t.name)).toBeInTheDocument());
      expect(screen.getByText("4 of 4 shown")).toBeInTheDocument();
    });

    it("does not fetch transactions when there are no accounts", async () => {
      await renderPage({ accounts: [] });
      await waitFor(() => expect(mockListAccounts).toHaveBeenCalled());
      expect(mockListTransactions).not.toHaveBeenCalled();
      expect(screen.getByRole("heading", { level: 2, name: "Transactions" })).toBeInTheDocument();
    });

    it("handles a failing accounts request gracefully", async () => {
      mockListAccounts.mockRejectedValue(new Error("boom"));
      render(<TransactionsPage />);
      await waitFor(() => expect(mockListAccounts).toHaveBeenCalled());
      expect(screen.getByRole("heading", { level: 1, name: "Transactions" })).toBeInTheDocument();
      expect(mockListTransactions).not.toHaveBeenCalled();
    });

    it("shows the empty state when the transactions request fails", async () => {
      mockListAccounts.mockResolvedValue({ accounts: [account1] });
      mockListTransactions.mockRejectedValue(new Error("boom"));
      render(<TransactionsPage />);
      expect(
        await screen.findByText("No imported transactions match these filters.")
      ).toBeInTheDocument();
      expect(screen.getByText("0 of 0 shown")).toBeInTheDocument();
    });
  });

  describe("account selection & persistence", () => {
    it("hides the account selector when there is only one account", async () => {
      await renderPage();
      expect(screen.queryByRole("combobox", { name: "Account" })).not.toBeInTheDocument();
    });

    it("shows the account selector when there are multiple accounts", async () => {
      await renderPage({ accounts: [account1, account2] });
      const select = screen.getByRole("combobox", { name: "Account" });
      expect(within(select).getAllByRole("option")).toHaveLength(2);
      expect(screen.getByRole("option", { name: "Savings · FNB" })).toBeInTheDocument();
    });

    it("persists the selected account to localStorage", async () => {
      await renderPage({ accounts: [account1, account2] });
      expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-1");
    });

    it("restores a previously saved account id", async () => {
      localStorage.setItem(STORAGE_KEY, "acc-2");
      await renderPage({ accounts: [account1, account2] });
      expect(mockListTransactions).toHaveBeenCalledWith("acc-2");
      expect(screen.getByRole("combobox", { name: "Account" })).toHaveValue("acc-2");
    });

    it("falls back to the first account when the saved id is unknown", async () => {
      localStorage.setItem(STORAGE_KEY, "does-not-exist");
      await renderPage({ accounts: [account1, account2] });
      expect(mockListTransactions).toHaveBeenCalledWith("acc-1");
      expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-1");
    });

    it("reloads transactions and updates storage when switching accounts", async () => {
      const user = await renderPage({ accounts: [account1, account2] });
      mockListTransactions.mockResolvedValueOnce({
        transactions: [{ ...baseTransactions[0], id: "x1", name: "Savings Deposit" }],
      });

      await user.selectOptions(screen.getByRole("combobox", { name: "Account" }), "acc-2");

      expect(mockListTransactions).toHaveBeenLastCalledWith("acc-2");
      expect(await screen.findByRole("row", { name: "View details for Savings Deposit" })).toBeInTheDocument();
      expect(localStorage.getItem(STORAGE_KEY)).toBe("acc-2");
    });
  });

  describe("summary metrics", () => {
    it("computes inflow, outflow, net movement and count", async () => {
      await renderPage();
      expect(statValue("Total Inflow")).toBe(`+${fmt(20000)}`);
      expect(statValue("Total Outflow")).toBe(`-${fmt(250.5 + 199 + 85)}`);
      expect(statValue("Net Movement")).toBe(`+${fmt(20000 - 534.5)}`);
      expect(statValue("Transactions Shown")).toBe("4");
    });

    it("shows a negative net movement without a plus sign", async () => {
      await renderPage({ transactions: [baseTransactions[0]] });
      expect(statValue("Net Movement")).toBe(fmt(-250.5));
      expect(statValue("Net Movement").startsWith("+")).toBe(false);
    });

    it("recalculates metrics from the filtered transactions", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Transaction type"), "expense");
      expect(statValue("Total Inflow")).toBe(`+${fmt(0)}`);
      expect(statValue("Transactions Shown")).toBe("3");
    });
  });

  describe("table row content", () => {
    it("formats amounts with sign and currency", async () => {
      await renderPage();
      expect(norm(within(getRow("Woolworths")).getByText(/^-/).textContent)).toBe(`-${fmt(250.5)}`);
      expect(norm(within(getRow("Salary")).getByText(/^\+/).textContent)).toBe(`+${fmt(20000)}`);
    });

    it("shows counterparty, then reference, then a fallback as the sub-label", async () => {
      await renderPage({
        transactions: [
          ...baseTransactions,
          {
            id: "t5",
            date: "2026-12-12",
            name: "Mystery",
            counterparty: "",
            reference: "",
            category: "Other",
            type: "expense",
            amount: 10,
            currency: "ZAR",
            balanceAfter: 5,
          },
        ],
      });
      expect(within(getRow("Woolworths")).getByText("Woolworths Food")).toBeInTheDocument();
      expect(within(getRow("Netflix")).getByText("SUB-NFLX")).toBeInTheDocument();
      expect(within(getRow("Mystery")).getByText("Imported transaction")).toBeInTheDocument();
    });

    it("shows an em dash when the balance is not recorded", async () => {
      await renderPage();
      expect(within(getRow("Uber Trip")).getByText("—")).toBeInTheDocument();
    });

    it("shows the balance after the transaction when recorded", async () => {
      await renderPage();
      expect(within(getRow("Salary")).getByText(fmt(30000))).toBeInTheDocument();
    });

    it("renders the category and type badges", async () => {
      await renderPage();
      const row = getRow("Salary");
      const pill = within(row).getByText("Income", { selector: ".category-pill" });
      expect(pill).toHaveClass("category-pill--income");
      expect(within(row).getByText("income")).toHaveClass("type-badge--income");
    });

    it("falls back to the 'other' pill style for unknown categories", async () => {
      await renderPage({
        transactions: [{ ...baseTransactions[0], category: "Pets" }],
      });
      expect(
        within(getRow("Woolworths")).getByText("Pets", { selector: ".category-pill" })
      ).toHaveClass("category-pill--other");
    });
  });

  describe("search filter", () => {
    it("filters by name", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "woolworths");
      expect(getRow("Woolworths")).toBeInTheDocument();
      expect(queryRow("Salary")).not.toBeInTheDocument();
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });

    it("filters by counterparty", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "acme");
      expect(getRow("Salary")).toBeInTheDocument();
      expect(queryRow("Netflix")).not.toBeInTheDocument();
    });

    it("filters by reference", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "sub-nflx");
      expect(getRow("Netflix")).toBeInTheDocument();
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });

    it("filters by category", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "transport");
      expect(getRow("Uber Trip")).toBeInTheDocument();
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });

    it("ignores surrounding whitespace in the query", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "  salary  ");
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });
  });

  describe("type & category filters", () => {
    it("filters by income", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Transaction type"), "income");
      expect(getRow("Salary")).toBeInTheDocument();
      expect(queryRow("Woolworths")).not.toBeInTheDocument();
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });

    it("filters by expense", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Transaction type"), "expense");
      expect(queryRow("Salary")).not.toBeInTheDocument();
      expect(screen.getByText("3 of 4 shown")).toBeInTheDocument();
    });

    it("lists unique categories alphabetically", async () => {
      await renderPage();
      const options = within(screen.getByLabelText("Category")).getAllByRole("option");
      expect(options.map((o) => o.textContent)).toEqual([
        "All categories",
        "Food",
        "Income",
        "Subscriptions",
        "Transport",
      ]);
    });

    it("filters by category", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Category"), "Food");
      expect(getRow("Woolworths")).toBeInTheDocument();
      expect(screen.getByText("1 of 4 shown")).toBeInTheDocument();
    });

    it("combines multiple filters", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Transaction type"), "expense");
      await user.selectOptions(screen.getByLabelText("Category"), "Income");
      expect(
        screen.getByText("No imported transactions match these filters.")
      ).toBeInTheDocument();
    });
  });

  describe("date range filter", () => {
    it("shows everything for 'All dates'", async () => {
      await renderPage();
      expect(screen.getByLabelText("Date range")).toHaveValue("all");
      expect(screen.getByText("4 of 4 shown")).toBeInTheDocument();
    });

    it("'Past 7 days' keeps only transactions from the last 7 days", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Date range"), "past-7");
      expect(getRow("Woolworths")).toBeInTheDocument(); // 13 Dec
      expect(getRow("Uber Trip")).toBeInTheDocument(); // 10 Dec
      expect(queryRow("Salary")).not.toBeInTheDocument(); // 1 Dec
      expect(queryRow("Netflix")).not.toBeInTheDocument();
    });

    it("'Past 30 days' keeps transactions within 30 days", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Date range"), "past-30");
      expect(screen.getByText("4 of 4 shown")).toBeInTheDocument(); // 20 Nov is within window
    });

    it("'This month' keeps only December transactions", async () => {
      const user = await renderPage();
      await user.selectOptions(screen.getByLabelText("Date range"), "this-month");
      expect(getRow("Woolworths")).toBeInTheDocument();
      expect(getRow("Salary")).toBeInTheDocument();
      expect(getRow("Uber Trip")).toBeInTheDocument();
      expect(queryRow("Netflix")).not.toBeInTheDocument();
    });

    it("anchors relative ranges to the latest transaction when it is older than today", async () => {
      const olderData = [
        { ...baseTransactions[0], id: "o1", name: "Latest", date: "2026-06-30" },
        { ...baseTransactions[0], id: "o2", name: "Recent", date: "2026-06-25" },
        { ...baseTransactions[0], id: "o3", name: "Old", date: "2026-06-20" },
      ];
      const user = await renderPage({ transactions: olderData });

      await user.selectOptions(screen.getByLabelText("Date range"), "past-7");
      expect(getRow("Latest")).toBeInTheDocument();
      expect(getRow("Recent")).toBeInTheDocument();
      expect(queryRow("Old")).not.toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText("Date range"), "this-month");
      expect(screen.getByText("3 of 3 shown")).toBeInTheDocument();
    });

    it("includes rows with unparseable dates instead of hiding them", async () => {
      const user = await renderPage({
        transactions: [{ ...baseTransactions[0], id: "bad", name: "Bad Date", date: "not-a-date" }],
      });
      await user.selectOptions(screen.getByLabelText("Date range"), "past-7");
      expect(getRow("Bad Date")).toBeInTheDocument();
      expect(within(getRow("Bad Date")).getByText("not-a-date")).toBeInTheDocument();
    });
  });

  describe("reset / clear filters", () => {
    it("does not show 'Reset filters' when no filter is active", async () => {
      await renderPage();
      expect(screen.queryByRole("button", { name: "Reset filters" })).not.toBeInTheDocument();
    });

    it("shows 'Reset filters' and restores all filters when clicked", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "salary");
      await user.selectOptions(screen.getByLabelText("Transaction type"), "income");
      await user.selectOptions(screen.getByLabelText("Date range"), "this-month");
      await user.selectOptions(screen.getByLabelText("Category"), "Income");

      await user.click(screen.getByRole("button", { name: "Reset filters" }));

      expect(screen.getByLabelText("Search transactions")).toHaveValue("");
      expect(screen.getByLabelText("Transaction type")).toHaveValue("all");
      expect(screen.getByLabelText("Date range")).toHaveValue("all");
      expect(screen.getByLabelText("Category")).toHaveValue("all");
      expect(screen.getByText("4 of 4 shown")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reset filters" })).not.toBeInTheDocument();
    });
  });

  describe("empty state", () => {
    it("shows the empty state with a clear button when filters match nothing", async () => {
      const user = await renderPage();
      await user.type(screen.getByLabelText("Search transactions"), "zzzz-nothing");

      expect(
        screen.getByText("No imported transactions match these filters.")
      ).toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Clear active filters" }));
      expect(screen.getByRole("table", { name: "Imported transactions" })).toBeInTheDocument();
      expect(screen.getByText("4 of 4 shown")).toBeInTheDocument();
    });

    it("shows the empty state without a clear button when there is no data and no filters", async () => {
      await renderPage({ transactions: [] });
      expect(
        screen.getByText("No imported transactions match these filters.")
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Clear active filters" })).not.toBeInTheDocument();
    });
  });

  describe("transaction detail modal", () => {
    it("is not rendered initially", async () => {
      await renderPage();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("opens when a row is clicked and shows its details", async () => {
      const user = await renderPage();
      await user.click(getRow("Woolworths"));

      const dialog = screen.getByRole("dialog", { name: "Woolworths" });
      expect(dialog).toBeInTheDocument();
      expect(within(dialog).getByText("Transaction details")).toBeInTheDocument();
      expect(within(dialog).getByText("Woolworths Food")).toBeInTheDocument();
      expect(within(dialog).getByText("REF-WOOL-001")).toBeInTheDocument();
      expect(within(dialog).getByText("ZAR")).toBeInTheDocument();
      expect(within(dialog).getByText(fmt(9749.5))).toBeInTheDocument();
      expect(norm(within(dialog).getByText(/^-/).textContent)).toBe(`-${fmt(250.5)}`);
      expect(
        norm(within(dialog).getByText(/Standard Bank/).textContent)
      ).toBe("Cheque · Standard Bank (•••• 1234)");
    });

    it("opens with the keyboard (Enter and Space)", async () => {
      const user = await renderPage();

      getRow("Salary").focus();
      await user.keyboard("{Enter}");
      expect(screen.getByRole("dialog", { name: "Salary" })).toBeInTheDocument();
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

      getRow("Netflix").focus();
      await user.keyboard(" ");
      expect(screen.getByRole("dialog", { name: "Netflix" })).toBeInTheDocument();
    });

    it("shows fallback text for missing optional fields", async () => {
      const user = await renderPage();
      await user.click(getRow("Uber Trip"));
      const dialog = screen.getByRole("dialog");
      expect(within(dialog).getByText("Not recorded")).toBeInTheDocument();
      expect(within(dialog).getByText("None")).toBeInTheDocument(); // empty reference

      await user.click(screen.getByRole("button", { name: "Done" }));
      await user.click(getRow("Salary"));
      expect(within(screen.getByRole("dialog")).getByText("None")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Done" }));
      await user.click(getRow("Netflix"));
      expect(within(screen.getByRole("dialog")).getByText("Not specified")).toBeInTheDocument();
    });

    it("shows a plus sign for income transactions", async () => {
      const user = await renderPage();
      await user.click(getRow("Salary"));
      const dialog = screen.getByRole("dialog");
      expect(norm(within(dialog).getByText(/^\+/).textContent)).toBe(`+${fmt(20000)}`);
    });

    it("closes via the close icon button", async () => {
      const user = await renderPage();
      await user.click(getRow("Woolworths"));
      await user.click(screen.getByRole("button", { name: "Close transaction details" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("closes via the Done button", async () => {
      const user = await renderPage();
      await user.click(getRow("Woolworths"));
      await user.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("closes with the Escape key", async () => {
      const user = await renderPage();
      await user.click(getRow("Woolworths"));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("closes when the backdrop is clicked, but not when the dialog body is clicked", async () => {
      const user = await renderPage();
      await user.click(getRow("Woolworths"));

      const dialog = screen.getByRole("dialog");
      await user.click(dialog);
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      await user.click(dialog.parentElement as HTMLElement);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("removes the keydown listener after the modal closes", async () => {
      const addSpy = jest.spyOn(window, "addEventListener");
      const removeSpy = jest.spyOn(window, "removeEventListener");
      const user = await renderPage();

      await user.click(getRow("Woolworths"));
      expect(addSpy).toHaveBeenCalledWith("keydown", expect.any(Function));

      await user.keyboard("{Escape}");
      expect(removeSpy).toHaveBeenCalledWith("keydown", expect.any(Function));

      addSpy.mockRestore();
      removeSpy.mockRestore();
    });
  });
});