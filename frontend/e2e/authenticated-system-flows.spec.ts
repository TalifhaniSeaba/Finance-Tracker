import { expect, test, type Page } from "@playwright/test";

test.slow();


function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function todayDateISO(): string {
  return new Date().toISOString().slice(0, 10);
}

async function setupStatefulApiMocks(page: Page) {
  const monthKey = currentMonthKey();
  const today = todayDateISO();

  const user = {
    id: "user-e2e-1",
    email: "tali@example.com",
    first_name: "Tali",
    last_name: "Seaba",
    role: "user",
  };

  const accounts: Array<{
    id: string;
    name: string;
    bank: string;
    number: string;
    source: string;
    status: string;
    color: string;
    balance: number;
    currency: string;
    lastSyncedAt: string | null;
    balanceAsOf?: string | null;
    balanceSource?: string | null;
    statementName?: string;
    statementPeriodStart?: string | null;
    statementPeriodEnd?: string | null;
  }> = [
    {
      id: "acc-1",
      name: "Main Cheque",
      bank: "FNB",
      number: "4821",
      source: "statement",
      status: "connected",
      color: "fnb",
      balance: 24500,
      currency: "ZAR",
      lastSyncedAt: `${today}T08:00:00.000Z`,
      balanceAsOf: today,
      balanceSource: "statement",
      statementName: "fnb-statement.csv",
      statementPeriodStart: `${monthKey}-01`,
      statementPeriodEnd: today,
    },
  ];

  const transactionsByAccount: Record<string, Array<Record<string, unknown>>> = {
    "acc-1": [
      {
        id: "tx-1",
        accountId: "acc-1",
        name: "Employer Salary",
        counterparty: "Acme Corp",
        reference: "PAYROLL",
        category: "Salary",
        amount: 32000,
        balanceAfter: 25750,
        currency: "ZAR",
        type: "income",
        date: `${monthKey}-01`,
      },
      {
        id: "tx-2",
        accountId: "acc-1",
        name: "Woolworths Food",
        counterparty: "Woolworths",
        reference: "POS 4821",
        category: "Groceries",
        amount: 1250,
        balanceAfter: 24500,
        currency: "ZAR",
        type: "expense",
        date: today,
      },
    ],
  };

  const goals: Array<Record<string, unknown>> = [
    {
      id: "goal-1",
      name: "Emergency Fund",
      category: "emergency",
      icon: "shield",
      priority: "high",
      status: "active",
      targetAmount: 20000,
      currentAmount: 5000,
      initialAmount: 5000,
      remainingAmount: 15000,
      progressPercent: 25,
      targetDate: null,
      frequency: "monthly",
      customIntervalDays: null,
      contributionAmount: 1500,
      monthlyContribution: 1500,
      suggestedMonthly: 1500,
      accountId: "acc-1",
      accountName: "Main Cheque",
      reminderEnabled: true,
      autoEnabled: false,
      autoAmount: null,
      autoSupported: false,
      reminder: { state: "scheduled", dueDate: null },
      verifiedAmount: 0,
      manualAmount: 5000,
      milestonesReached: 1,
      milestonesTotal: 4,
      nextMilestone: { percent: 50, amount: 10000 },
      completedAt: null,
      createdAt: `${monthKey}-01T00:00:00.000Z`,
    },
  ];

  const analyticsRequestedRanges: string[] = [];

  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) }),
  );

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/auth/login" && method === "POST") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          message: "Login successful",
          user: { id: user.id, email: user.email },
          session: { access_token: "e2e-access-token", refresh_token: "e2e-refresh-token" },
        }),
      });
    }

    if (path === "/api/auth/me" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user }),
      });
    }

    if (path === "/api/auth/profile" && (method === "PUT" || method === "PATCH")) {
      const body = JSON.parse(request.postData() || "{}") as { first_name?: string; last_name?: string };
      user.first_name = body.first_name ?? user.first_name;
      user.last_name = body.last_name ?? user.last_name;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user }),
      });
    }

    if (path === "/api/accounts" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accounts }),
      });
    }

    if (path === "/api/accounts" && method === "POST") {
      const body = JSON.parse(request.postData() || "{}") as {
        name: string;
        bank: string;
        last4?: string;
        source: "banklink" | "statement";
      };
      const created = {
        id: `acc-${accounts.length + 1}`,
        name: body.name,
        bank: body.bank,
        number: body.last4 || "0000",
        source: body.source,
        status: "connected",
        color: "capitec",
        balance: 0,
        currency: "ZAR",
        lastSyncedAt: null,
      };
      accounts.push(created);
      transactionsByAccount[created.id] = [];
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ account: created }),
      });
    }

    const txMatch = path.match(/^\/api\/accounts\/([^/]+)\/transactions$/);
    if (txMatch && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ transactions: transactionsByAccount[txMatch[1]] ?? [] }),
      });
    }

    const stmtMatch = path.match(/^\/api\/accounts\/([^/]+)\/statements$/);
    if (stmtMatch && method === "POST") {
      const target = accounts.find((a) => a.id === stmtMatch[1]);
      if (target) {
        target.balance = 4200;
        target.statementName = "capitec-statement.csv";
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          account: target,
          import: {
            id: "imp-1",
            status: "completed",
            transactionCount: 1,
            parsedCount: 1,
            overlapCount: 0,
            periodStart: `${monthKey}-01`,
            periodEnd: today,
          },
        }),
      });
    }

    if (path === "/api/analytics" && method === "GET") {
      const range = url.searchParams.get("range") || "30d";
      analyticsRequestedRanges.push(range);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          period: { start: `${monthKey}-01`, end: today, range, months: 3, anchoredToLatestTx: false },
          selectedAccount: {
            id: "acc-1",
            name: "Main Cheque",
            bank_name: "FNB",
            account_type: "bank_account",
            account_last4: "4821",
            currency: "ZAR",
            balance: 24500,
            status: "connected",
            connection_method: "statement",
            last_synced_at: `${today}T08:00:00.000Z`,
            balance_as_of: today,
          },
          selectedSummary: {
            totalIncome: 32000,
            totalSpending: 1250,
            netCashFlow: 30750,
            savingsRatePct: 96,
            transactionCount: 2,
          },
          spendingOverview: {
            totalSpend: 1250,
            categoryBreakdown: [
              { category: "Groceries", amount: 1250, sharePct: 100, momChangePct: -5 },
            ],
            needsWantsSavings: [
              { name: "Needs", value: 1250, targetPct: 50 },
              { name: "Wants", value: 0, targetPct: 30 },
              { name: "Savings", value: 30750, targetPct: 20 },
            ],
          },
          incomeSpendingTrend: [
            { month: monthKey, income: 32000, spending: 1250, netSavings: 30750 },
          ],
          accountInsights: {
            balanceTrends: [{ date: today, "Main Cheque": 24500 }],
            accountNames: [{ id: "acc-1", name: "Main Cheque" }],
            largestInflows: [{ id: "tx-1", transaction_date: `${monthKey}-01`, description: "Employer Salary", counterparty: "Acme Corp", absAmt: 32000 }],
            largestOutflows: [{ id: "tx-2", transaction_date: today, description: "Woolworths Food", counterparty: "Woolworths", absAmt: 1250 }],
            accounts: [
              {
                id: "acc-1",
                name: "Main Cheque",
                bank_name: "FNB",
                account_type: "bank_account",
                account_last4: "4821",
                currency: "ZAR",
                balance: 24500,
                status: "connected",
                connection_method: "statement",
                last_synced_at: `${today}T08:00:00.000Z`,
                balance_as_of: today,
              },
            ],
          },
          anomalies: [],
          allAccountsSummary: {
            period: { start: `${monthKey}-01`, end: today, range },
            totalBalance: 24500,
            totalIncome: 32000,
            totalSpending: 1250,
            netCashFlow: 30750,
            savingsRatePct: 96,
            accountCount: 1,
            totalAnomalies: 0,
            balanceTrends: [{ date: today, "Main Cheque": 24500 }],
            accountNames: [{ id: "acc-1", name: "Main Cheque" }],
            accounts: [],
          },
        }),
      });
    }

    if (path === "/api/budgets/months" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ "acc-1": [monthKey] }),
      });
    }

    if (path === `/api/budgets/acc-1/${monthKey}` && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          month: monthKey,
          income: 32000,
          assigned: 6000,
          unassigned: 26000,
          totalSpent: 1250,
          safeToSpendToday: 350,
          day: 15,
          daysInMonth: 30,
          startDay: 1,
          envelopes: [
            {
              id: "env-1",
              category: "Groceries",
              kind: "flexible",
              limit: 4000,
              spent: 1250,
              remaining: 2750,
              expectedByNow: 2000,
              projected: 2500,
              dailySafe: 183,
              status: "on_track",
            },
            {
              id: "env-2",
              category: "Transport",
              kind: "fixed",
              limit: 2000,
              spent: 0,
              remaining: 2000,
              expectedByNow: 1000,
              projected: 1500,
              dailySafe: 133,
              status: "on_track",
            },
          ],
          txCount: 2,
          unclassifiedCount: 0,
          dataFrom: `${monthKey}-01`,
          dataAsOf: today,
          isStale: false,
        }),
      });
    }

    if (path === `/api/budgets/acc-1/${monthKey}/forecast` && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          series: [
            { day: 1, actual: 200, projected: 200, low: 150, high: 250 },
            { day: 15, actual: 1250, projected: 1250, low: 1000, high: 1500 },
            { day: 30, projected: 4000, low: 3500, high: 4500 },
          ],
          projectedTotal: 4000,
          totalLimit: 6000,
          overBy: 0,
          outlook: null,
        }),
      });
    }

    if (path === `/api/budgets/acc-1/${monthKey}/suggestions` && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    }

    if (path === "/api/savings-goals/sync" && method === "POST") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: { allocated: 0 } }),
      });
    }

    if (path === "/api/savings-goals" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ data: goals }),
      });
    }

    if (path === "/api/savings-goals/accounts" && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: "acc-1", name: "Main Cheque", last4: "4821", currency: "ZAR" }],
        }),
      });
    }

    if (path === "/api/savings-goals" && method === "POST") {
      const body = JSON.parse(request.postData() || "{}") as {
        name: string;
        category: string;
        targetAmount: number;
        initialAmount?: number;
        priority?: string;
      };
      const initialAmount = Number(body.initialAmount ?? 0);
      const targetAmount = Number(body.targetAmount);
      const newGoal = {
        id: `goal-${goals.length + 1}`,
        name: body.name,
        category: body.category || "travel",
        icon: "plane",
        priority: body.priority || "medium",
        status: "active",
        targetAmount,
        currentAmount: initialAmount,
        initialAmount,
        remainingAmount: Math.max(0, targetAmount - initialAmount),
        progressPercent: targetAmount > 0 ? Math.round((initialAmount / targetAmount) * 100) : 0,
        targetDate: null,
        frequency: "monthly",
        customIntervalDays: null,
        contributionAmount: null,
        monthlyContribution: 0,
        suggestedMonthly: 0,
        accountId: null,
        accountName: null,
        reminderEnabled: false,
        autoEnabled: false,
        autoAmount: null,
        autoSupported: false,
        reminder: { state: "none", dueDate: null },
        verifiedAmount: 0,
        manualAmount: initialAmount,
        milestonesReached: 0,
        milestonesTotal: 4,
        nextMilestone: { percent: 25, amount: targetAmount * 0.25 },
        completedAt: null,
        createdAt: new Date().toISOString(),
      };
      goals.push(newGoal);
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            detail: { goal: newGoal, contributions: [], milestones: [] },
            achievements: [],
            completed: false,
          },
        }),
      });
    }

    return route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ error: `Unhandled mocked endpoint: ${method} ${path}` }),
    });
  });

  return { analyticsRequestedRanges };
}

test.describe("Authenticated end-to-end user journeys", () => {
  test("logs in and walks through dashboard, transactions, analytics, budget, savings goals, settings, and logout", async ({
    page,
  }) => {
    const { analyticsRequestedRanges } = await setupStatefulApiMocks(page);

    // 1. Login -> Dashboard
    await page.goto("/login");
    await page.getByLabel("Email").fill("tali@example.com");
    await page.getByLabel("Password").fill("password123");
    await page.getByRole("button", { name: "Login" }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText("Main Cheque").first()).toBeVisible();
    await expect(page.getByText("Woolworths Food").first()).toBeVisible();
    await expect(page.getByText("Employer Salary").first()).toBeVisible();

    // Add a new account via statement upload modal
    await page.getByRole("button", { name: "Add account" }).first().click();
    const modal = page.getByRole("dialog", { name: "Add bank account" });
    await expect(modal).toBeVisible();
    await modal.locator("select").selectOption("Capitec");
    await modal.getByLabel("Account label").fill("Travel Savings");
    await modal.getByLabel("Last four digits").fill("9012");
    await modal.getByLabel("Statement file").setInputFiles({
      name: "capitec-statement.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Date,Description,Amount,Balance\n2026-12-01,Opening,4200,4200\n"),
    });
    await modal.getByRole("button", { name: "Import statement" }).click();
    const successDialog = page.getByRole("dialog", { name: "Account connected!" });
    await expect(successDialog).toBeVisible();
    await successDialog.getByRole("button", { name: "View dashboard" }).click();
    await expect(page.getByText("Travel Savings").first()).toBeVisible();
    await page.getByRole("button", { name: "Select Main Cheque" }).click();

    // 2. Transactions page & filtering
    await page.getByRole("link", { name: "Transactions" }).first().click();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.getByRole("heading", { name: "Transactions", level: 1 })).toBeVisible();
    await expect(page.getByText("2 of 2 shown")).toBeVisible();

    await page.getByPlaceholder(/Search/i).fill("Woolworths");
    await expect(page.getByText("1 of 2 shown")).toBeVisible();
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect(page.getByText("2 of 2 shown")).toBeVisible();

    // 3. Analytics page & timeframe switch
    await page.getByRole("link", { name: "Analytics" }).first().click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByText("Groceries").first()).toBeVisible();
    await page.getByRole("button", { name: "3 Months" }).click();
    await expect.poll(() => analyticsRequestedRanges.includes("3m")).toBeTruthy();

    // 4. Budget page
    await page.getByRole("link", { name: "Budgets" }).first().click();
    await expect(page).toHaveURL(/\/budget$/);
    await expect(page.getByRole("heading", { name: "Budget" })).toBeVisible();
    await expect(page.getByText(/Main Cheque · FNB/).first()).toBeVisible();
    await expect(page.getByText("Groceries").first()).toBeVisible();

    // 5. Savings goals page & goal creation
    await page.getByRole("link", { name: "Savings goals" }).first().click();
    await expect(page).toHaveURL(/\/savinggoals$/);
    await expect(page.getByRole("heading", { name: "Savings goals" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open Emergency Fund" })).toBeVisible();

    await page.getByRole("button", { name: "New goal" }).click();
    const goalDialog = page.getByRole("dialog", { name: "What are you saving for?" });
    await goalDialog.getByLabel("Goal name").fill("Holiday 2027");
    await goalDialog.getByLabel("Target amount (R)").fill("12000");
    await goalDialog.getByLabel("Already saved (R)").fill("2000");
    await goalDialog.getByRole("button", { name: "Create goal" }).click();
    await expect(page.getByRole("button", { name: "Open Holiday 2027" })).toBeVisible();

    // 6. Settings profile update & persistence, then logout
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByLabel("First name")).toHaveValue("Tali");
    await page.getByLabel("First name").fill("Talifhani");
    await page.getByLabel("Last name").fill("Seaba-Updated");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("status")).toContainText("Settings saved.");

    await page.reload();
    await expect(page.getByLabel("First name")).toHaveValue("Talifhani");
    await expect(page.getByLabel("Last name")).toHaveValue("Seaba-Updated");

    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    const tokenAfterLogout = await page.evaluate(() => localStorage.getItem("access_token"));
    expect(tokenAfterLogout).toBeNull();
  });
});
