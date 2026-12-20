"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import DashboardNavbar from "../components/DashboardNavbar";
import { useBudget, useBudgetAccounts, useSelectedAccount } from "../hooks/budgetHooks";
import {
  AccountSelect, AllocationPlanner, BudgetHero, DataNotice, ForecastChart, MonthPicker, Simulator, Suggestions, shiftMonth,
} from "../components/budgetComp";

const currentKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const selectedMonthKey = (accountId: string) => `finats:selected-budget-month:${accountId}`;

export default function BudgetPage() {
  const { accounts, loading: accountsLoading, error: accountsError } = useBudgetAccounts();
  const [accountId, selectAccount] = useSelectedAccount(accounts);
  const account = accounts.find((a) => a.id === accountId) ?? null;

  const [month, setMonth] = useState<string | null>(null);
  const { budget, forecast, suggestions, loading, error, reload } = useBudget(accountId, month);

  useEffect(() => {
    if (!account) return;
    const timeout = window.setTimeout(() => {
      const cur = currentKey();
      let stored: string | null = null;
      try { stored = window.localStorage.getItem(selectedMonthKey(account.id)); } catch { /* storage blocked */ }
      const fallback = account.months.includes(cur) ? cur : account.months[account.months.length - 1] ?? cur;
      const isAvailable = stored && (account.months.includes(stored) || stored >= cur);
      setMonth(isAvailable && stored ? stored : fallback);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [account?.id]);

  const selectMonth = (next: string) => {
    setMonth(next);
    if (accountId) {
      try { window.localStorage.setItem(selectedMonthKey(accountId), next); } catch { /* not remembered */ }
    }
  };

  const cur = currentKey();
  const first = account?.months[0];
  const last = account?.months[account.months.length - 1];
  const minKey = first && first < cur ? first : cur;
  const aheadKey = shiftMonth(cur, 12);
  const maxKey = last && last > aheadKey ? last : aheadKey;

  const showSkeleton = accountsLoading || (accounts.length > 0 && !month) || (Boolean(accountId) && (loading || !budget));

  return (
    <div className="dashboard-shell">
      <DashboardNavbar />

      <main className="dashboard-main">
        <section className="bgt">
          <header className="bgt-top">
            <div>
              <p className="dashboard-kicker">Plan &amp; pace</p>
              <h1>Budget</h1>
              {account && <p className="bgt-account-line">{account.name} · {account.bank} •••• {account.number}</p>}
            </div>
            {account && month && (
              <div className="bgt-controls">
                {accounts.length > 1 && <AccountSelect accounts={accounts} value={accountId} onChange={selectAccount} />}
                <MonthPicker value={month} onChange={selectMonth} minKey={minKey} maxKey={maxKey} dataMonths={account.months} />
              </div>
            )}
          </header>

          {accountsError && <p className="auth-error" role="alert">{accountsError}</p>}
          {error && <p className="auth-error" role="alert">{error}</p>}

          {!accountsLoading && accounts.length === 0 ? (
            <div className="bgt-empty" style={{ marginTop: "2rem" }}>
              <h3>No accounts yet</h3>
              <p>Connect an account or upload a statement on the dashboard, then come back to plan your budget.</p>
              <Link className="button button--primary" href="/dashboard">Go to dashboard</Link>
            </div>
          ) : showSkeleton || !budget || !account || !accountId || !month ? (
            <div className="bgt-skeleton" style={{ height: "18rem", marginTop: "2rem" }} />
          ) : (
            <>
              <DataNotice budget={budget} account={account} month={month} onJump={selectMonth} />
              <BudgetHero budget={budget} />
              <div className="bgt-layout">
                <div>
                  {forecast && <ForecastChart forecast={forecast} budget={budget} />}
                  <AllocationPlanner accountId={accountId} month={month} budget={budget} onSaved={reload} />
                </div>
                <aside className="bgt-rail">
                  <Simulator accountId={accountId} month={month} budget={budget} />
                  <Suggestions accountId={accountId} month={month} items={suggestions} onApplied={reload} />
                </aside>
              </div>
            </>
          )}
        </section>
      </main>
    </div>
  );
}