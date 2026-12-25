"use client";

import { ChangeEvent, FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import DashboardNavbar from "../components/DashboardNavbar";
import { Account, AccountSource, AccountTransaction, createAccount, deleteAccount, listAccountTransactions, listAccounts, startBanklinkConnection, updateAccount, uploadStatement } from "../services/accountServices";
import {
  accountBalanceKnown,
  accountStatusLabel,
  axisScale,
  bankCardTheme,
  buildActivityBuckets,
  CategoryTotal,
  displayDate,
  formatAxisValue,
  formatCurrency,
  getCategoryTheme,
  groupExpensesByCategory,
  isInDateRange,
  latestDate,
  needsReview,
  recentTransactions,
  summarise,
  Summary,
  transactionKind,
  transactionLabel,
} from "../utils/dashboardUtils";

type IconName = "chart" | "wallet" | "target" | "file" | "bell" | "search" | "plus" | "chevron-down" | "more" | "arrow-down-left" | "arrow-up-right-small" | "close" | "upload" | "link" | "check" | "trash" | "warning";

type SuccessInfo = { accountName: string; bank: string; transactionCount: number; parsedCount: number | null; skippedCount: number; periodStart: string | null; periodEnd: string | null; statementName: string } | null;
type Notice = { kind: "success" | "error" | "info"; text: string } | null;
type TransactionState = { accountId: string | null; items: AccountTransaction[]; failed: boolean };

const SELECTED_ACCOUNT_STORAGE_KEY = "finats:selected-account-id";
const POLL_INTERVAL_MS = 5000;
const RECENT_TRANSACTION_LIMIT = 8;

function readStoredAccountId(): string | null {
  try {
    return localStorage.getItem(SELECTED_ACCOUNT_STORAGE_KEY);
  } catch {
    return null; 
  }
}

function writeStoredAccountId(accountId: string | undefined) {
  try {
    if (accountId) localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, accountId);
    else localStorage.removeItem(SELECTED_ACCOUNT_STORAGE_KEY);
  } catch {
    
  }
}

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  const paths: Record<IconName, ReactNode> = {
    chart: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 15 3-4 3 2 5-7" /></>,
    wallet: <><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H19v14H6.5A2.5 2.5 0 0 1 4 16.5z" /><path d="M4 8h15" /><path d="M16 12h4" /></>,
    target: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="4" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>,
    file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h6" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    "chevron-down": <path d="m7 10 5 5 5-5" />,
    more: <><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></>,
    "arrow-down-left": <><path d="M17 7 7 17" /><path d="M7 8v9h9" /></>,
    "arrow-up-right-small": <><path d="m7 17 10-10M9 7h8v8" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    upload: <><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></>,
    link: <><path d="m10 13 4-4" /><path d="M7.5 17.5 5 15a3.5 3.5 0 0 1 5-5l1 1M16.5 6.5 19 9a3.5 3.5 0 0 1-5 5l-1-1" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></>,
    warning: <><path d="M12 9v4M12 17h.01" /><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}

const today = () => new Intl.DateTimeFormat("en-CA").format(new Date());
const banks = ["FNB", "Absa", "Capitec", "Nedbank", "Standard Bank", "Discovery"];

const plural = (count: number, singular: string, pluralForm = `${singular}s`) => `${count} ${count === 1 ? singular : pluralForm}`;

export default function DashboardPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactionState, setTransactionState] = useState<TransactionState>({ accountId: null, items: [], failed: false });
  const [selectedAccountId, setSelectedAccountId] = useState<string>();
  const [showConnect, setShowConnect] = useState(false);
  const [bank, setBank] = useState("FNB");
  const [method, setMethod] = useState<AccountSource>("banklink");
  const [accountName, setAccountName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [statementFile, setStatementFile] = useState<File | null>(null);
  const [dateRange, setDateRange] = useState("all");
  const [notice, setNotice] = useState<Notice>(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState<Account | null>(null);
  const [successInfo, setSuccessInfo] = useState<SuccessInfo>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [hideBalances] = useState(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem("finats:settings") ?? "{}") as { hideBalances?: boolean };
      return stored.hideBalances ?? false;
    } catch { return false; }
  });
  const selectedAccount = accounts.find((account) => account.id === selectedAccountId);

  const transactions = useMemo(
    () => transactionState.accountId === selectedAccountId ? transactionState.items : [],
    [transactionState.accountId, transactionState.items, selectedAccountId],
  );
  const transactionsLoading = Boolean(selectedAccountId) && transactionState.accountId !== selectedAccountId;
  const transactionsFailed = transactionState.accountId === selectedAccountId && transactionState.failed;

  const showNotice = (text: string, kind: "success" | "error" | "info" = "success") => setNotice({ kind, text });
  const storeTransactions = (accountId: string, items: AccountTransaction[]) => setTransactionState({ accountId, items, failed: false });


  useEffect(() => {
    let active = true;
    const banklinkStatus = new URLSearchParams(window.location.search).get("banklink_status");

    listAccounts()
      .then(({ accounts: savedAccounts }) => {
        if (!active) return;
        if (banklinkStatus === "success") showNotice("Banklink consent completed. Waiting for the signed sync webhook.", "info");
        else if (banklinkStatus) showNotice(`Banklink connection ${banklinkStatus}.`, "error");
        setAccounts(savedAccounts);
        const savedSelection = readStoredAccountId();
        const nextSelection = savedAccounts.some((account) => account.id === savedSelection) ? savedSelection ?? undefined : savedAccounts[0]?.id;
        if (nextSelection) {
          setSelectedAccountId(nextSelection);
          writeStoredAccountId(nextSelection);
        }
      })
      .catch((error: unknown) => {
        if (active) showNotice(error instanceof Error ? error.message : "Unable to load your accounts.", "error");
      });

    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedAccountId) return;
    let active = true;

    listAccountTransactions(selectedAccountId)
      .then(({ transactions: savedTransactions }) => {
        if (active) setTransactionState({ accountId: selectedAccountId, items: savedTransactions, failed: false });
      })
      .catch(() => {
        if (active) setTransactionState({ accountId: selectedAccountId, items: [], failed: true });
      });

    return () => { active = false; };
  }, [selectedAccountId]);

  const awaitingSync = selectedAccount?.status === "awaiting_banklink";
  useEffect(() => {
    if (!selectedAccountId || !awaitingSync) return;
    let active = true;
    const refresh = async () => {
      const [{ accounts: nextAccounts }, { transactions: nextTransactions }] = await Promise.all([
        listAccounts(),
        listAccountTransactions(selectedAccountId),
      ]);
      if (!active) return;
      setAccounts(nextAccounts);
      setTransactionState({ accountId: selectedAccountId, items: nextTransactions, failed: false });
    };
    const timer = window.setInterval(() => { void refresh().catch(() => undefined); }, POLL_INTERVAL_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [selectedAccountId, awaitingSync]);

  const accountTransactions = useMemo(
    () => transactions.filter((transaction) => transaction.accountId === selectedAccountId),
    [transactions, selectedAccountId],
  );
  const latestTransactionDate = useMemo(() => latestDate(accountTransactions), [accountTransactions]);
  const selectedTransactions = useMemo(
    () => accountTransactions.filter((transaction) => isInDateRange(transaction.date, dateRange, latestTransactionDate)),
    [accountTransactions, dateRange, latestTransactionDate],
  );

  const summary = useMemo(() => summarise(selectedTransactions), [selectedTransactions]);
  const categories = useMemo(() => groupExpensesByCategory(selectedTransactions), [selectedTransactions]);
  const recent = useMemo(() => recentTransactions(selectedTransactions, RECENT_TRANSACTION_LIMIT), [selectedTransactions]);
  const hasTransactions = selectedTransactions.length > 0;

  function chooseBank(event: ChangeEvent<HTMLSelectElement>) {
    const nextBank = event.target.value;
    setBank(nextBank);
    if (nextBank !== "FNB") setMethod("statement");
  }

  function validateForm(): boolean {
    const errors: Record<string, string> = {};
    if (!accountName.trim()) {
      errors.accountName = "Account label is required";
    }
    const trimmedNumber = accountNumber.trim();
    if (!trimmedNumber) {
      errors.accountNumber = "Last 4 digits are required";
    } else if (!/^\d{4}$/.test(trimmedNumber)) {
      errors.accountNumber = "Enter exactly 4 numeric digits (0-9)";
    }
    if (!editingAccount && method === "statement" && !statementFile) {
      errors.statementFile = "Please choose a statement file";
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  function clearFieldError(field: string) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  function handleNameChange(value: string) {
    setAccountName(value);
    if (value.trim()) clearFieldError("accountName");
  }

  function handleNumberChange(value: string) {
    const hasInvalidChars = /[^0-9]/.test(value);
    const digitsOnly = value.replace(/\D/g, "").slice(0, 4);
    setAccountNumber(digitsOnly);
    if (hasInvalidChars) {
      setFieldErrors((prev) => ({ ...prev, accountNumber: "Numbers only — letters are not allowed" }));
      return;
    }
    clearFieldError("accountNumber");
  }

  function handleFileChange(file: File | null) {
    setStatementFile(file);
    if (file) clearFieldError("statementFile");
  }

  async function connectAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validateForm()) return;

    let createdAccountId: string | null = null;

    try {
      setSavingAccount(true);
      setFieldErrors({});
      if (editingAccount) {
        const { account: updatedAccount } = await updateAccount(editingAccount.id, { name: accountName, bank, last4: accountNumber });
        let finalAccount = updatedAccount;
        let updateNotice = "Account details updated.";
        if (editingAccount.source === "statement" && statementFile) {
          const result = await uploadStatement(editingAccount.id, statementFile);
          finalAccount = result.account;
          const skipped = result.import.overlapCount;
          updateNotice = `${plural(result.import.transactionCount, "new transaction")} imported from ${statementFile.name}.${skipped > 0 ? ` ${skipped} overlapping transaction${skipped === 1 ? " was" : "s were"} skipped.` : ""}`;
          const { transactions: importedTransactions } = await listAccountTransactions(editingAccount.id);
          storeTransactions(editingAccount.id, importedTransactions);
        }
        setAccounts((current) => current.map((account) => account.id === finalAccount.id ? finalAccount : account));
        setEditingAccount(null);
        setShowConnect(false);
        setStatementFile(null);
        showNotice(updateNotice);
        return;
      }

      const { account: createdAccount } = await createAccount({ name: accountName, bank, last4: accountNumber, source: method, statementName: statementFile?.name });
      createdAccountId = createdAccount.id;

      if (method === "statement") {
        if (!statementFile) throw new Error("Choose a CSV or PDF statement before submitting.");
        const { account: importedAccount, import: statementImport } = await uploadStatement(createdAccount.id, statementFile);
        const { transactions: importedTransactions } = await listAccountTransactions(createdAccount.id);
        createdAccountId = null; // import succeeded: keep the account
        setAccounts((current) => [...current, importedAccount]);
        storeTransactions(importedAccount.id, importedTransactions);
        setSelectedAccountId(importedAccount.id);
        writeStoredAccountId(importedAccount.id);
        setAccountName(""); setAccountNumber(""); setStatementFile(null); setShowConnect(false);
        setSuccessInfo({
          accountName: importedAccount.name,
          bank: importedAccount.bank,
          transactionCount: statementImport.transactionCount,
          parsedCount: statementImport.parsedCount ?? null,
          skippedCount: statementImport.overlapCount ?? 0,
          periodStart: statementImport.periodStart ?? null,
          periodEnd: statementImport.periodEnd ?? null,
          statementName: statementFile.name,
        });
        return;
      }

      const connection = method === "banklink" ? await startBanklinkConnection(createdAccount.id) : null;
      createdAccountId = null; // connection started: keep the account
      const account = connection?.account ?? createdAccount;
      setAccounts((current) => [...current, account]);
      setSelectedAccountId(account.id);
      writeStoredAccountId(account.id);
      setAccountName(""); setAccountNumber(""); setStatementFile(null); setShowConnect(false);
      if (connection) {
        window.location.assign(connection.authorizationUrl);
        return;
      }
      showNotice(`Statement ${statementFile ? `“${statementFile.name}” ` : ""}is ready for processing.`);
    } catch (error: unknown) {
      if (createdAccountId) await deleteAccount(createdAccountId).catch(() => undefined);
      showNotice(error instanceof Error ? error.message : "Unable to create the account.", "error");
    } finally {
      setSavingAccount(false);
    }
  }

  function selectAccount(accountId: string) {
    setSelectedAccountId(accountId);
    writeStoredAccountId(accountId);
  }

  function editAccountDetails(account: Account) {
    selectAccount(account.id);
    setEditingAccount(account);
    setAccountName(account.name);
    setBank(account.bank);
    setAccountNumber(account.number === "0000" ? "" : account.number);
    setFieldErrors({});
    setShowConnect(true);
  }

  async function confirmDeleteAccount() {
    if (!deletingAccount) return;
    try {
      await deleteAccount(deletingAccount.id);
      const remaining = accounts.filter((current) => current.id !== deletingAccount.id);
      setAccounts(remaining);
      if (selectedAccountId === deletingAccount.id) {
        const next = remaining[0]?.id;
        setSelectedAccountId(next);
        writeStoredAccountId(next);
      }
      setDeletingAccount(null);
      showNotice("Account deleted.");
    } catch (error: unknown) {
      showNotice(error instanceof Error ? error.message : "Unable to delete the account.", "error");
      setDeletingAccount(null);
    }
  }

  function openConnectModal() {
    setEditingAccount(null);
    setFieldErrors({});
    setShowConnect(true);
  }

  const currency = selectedAccount?.currency || "ZAR";
  const money = (value: number) => formatCurrency(value, currency);
  const balanceMoney = (value: number) => hideBalances ? "••••••" : formatCurrency(value, currency);
  const balanceKnown = selectedAccount ? accountBalanceKnown(selectedAccount) : false;
  const overdrawn = balanceKnown && (selectedAccount?.balance ?? 0) < 0;

  return (
    <div className="dashboard-shell">
      <DashboardNavbar />
      <main className="dashboard-main">
        <header className="dashboard-header">
          <div className="dashboard-header__greeting">
            <p className="dashboard-kicker">{displayDate(today())}</p>
          </div>
          <div className="dashboard-header__actions">
            <button className="dashboard-icon-button" type="button" aria-label="Notifications">
              <Icon name="bell" />
            </button>
            <button className="dashboard-header-avatar" type="button">U</button>
          </div>
        </header>

        <div className="dashboard-content">
          <section className="dashboard-intro">
            <div>
              <p className="dashboard-kicker">Selected account overview</p>
              <h2>{selectedAccount ? selectedAccount.name : "Connect your first account."}</h2>
            </div>
            <label className="period-picker">
              <span>Period</span>
              <select aria-label="Period" value={dateRange} onChange={(event) => setDateRange(event.target.value)}>
                <option value="all">All statement dates</option>
                <option value="past-7">Past 7 days</option>
                <option value="past-30">Past 30 days</option>
                <option value="past-90">Past 90 days</option>
                <option value="this-month">This month</option>
              </select>
              <Icon name="chevron-down" size={15} />
            </label>
          </section>

          {notice && (
            <div
              className={`integration-notice${notice.kind === "error" ? " integration-notice--error" : ""}`}
              role={notice.kind === "error" ? "alert" : "status"}
              style={notice.kind === "error" ? { borderColor: "#ef4444", color: "#b91c1c" } : undefined}
            >
              <Icon name={notice.kind === "error" ? "warning" : "check"} size={16} />
              <span>{notice.text}</span>
              <button type="button" aria-label="Dismiss notice" onClick={() => setNotice(null)}>
                <Icon name="close" size={15} />
              </button>
            </div>
          )}

          {!selectedAccount && (
            <section className="data-source-panel">
              <div>
                <span className="data-source-panel__icon"><Icon name="link" size={18} /></span>
                <div>
                  <p className="panel-kicker">Secure data connection</p>
                  <h3>Bring in your real bank data</h3>
                  <p>Connect FNB through Banklink or upload a statement from any supported bank. Transactions will be classified and shown here after processing.</p>
                </div>
              </div>
              <button className="button button--primary" type="button" onClick={openConnectModal}>
                <Icon name="plus" size={15} /> Add bank account
              </button>
            </section>
          )}

          {selectedAccount && (
            <section className="selected-source-banner">
              <div style={{ minWidth: 0, maxWidth: "100%" }}>
  <span className="data-source-panel__icon" style={{ flexShrink: 0 }}>
    <Icon name={selectedAccount.source === "banklink" ? "link" : "file"} size={18} />
  </span>
  <div style={{ minWidth: 0, flex: 1 }}>
    <p className="panel-kicker">Showing active account</p>
    <h3 style={{ overflowWrap: "anywhere" }}>{selectedAccount.name} · {selectedAccount.bank}</h3>
    {selectedAccount.source === "statement" && selectedAccount.statementName && (
      <p
        title={selectedAccount.statementName}
        style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
      >
        {selectedAccount.statementName}
      </p>
    )}
    <p>
      {selectedAccount.source === "banklink" ? "Banklink live feed" : "Statement import"} · {accountStatusLabel(selectedAccount)}
    </p>
  </div>
</div>
              <div className="data-source-panel__actions">
                {selectedAccount.source === "statement" && (
                  <button className="button button--outline" type="button" onClick={() => { setEditingAccount(selectedAccount); setBank(selectedAccount.bank); setAccountName(selectedAccount.name); setAccountNumber(selectedAccount.number === "0000" ? "" : selectedAccount.number); setMethod("statement"); setFieldErrors({}); setShowConnect(true); }}>
                    <Icon name="upload" size={15} /> Upload newer statement
                  </button>
                )}
                <button className="button button--outline" type="button" onClick={openConnectModal}>
                  Add another account
                </button>
              </div>
            </section>
          )}

          {selectedAccount && (
            <>
              <section className="dashboard-metrics" aria-label="Financial summary">
                <MetricCard
                  title="Selected balance"
                  value={balanceKnown ? balanceMoney(selectedAccount.balance) : "—"}
                  hint={overdrawn ? "Overdrawn" : balanceKnown ? "Closing balance" : "Awaiting imported data"}
                  icon="wallet"
                  primary
                />
                <MetricCard
                  title="Income"
                  value={hasTransactions ? money(summary.income) : "—"}
                  hint={hasTransactions ? plural(summary.incomeCount, "credit") : "Awaiting imported data"}
                  icon="arrow-down-left"
                />
                <MetricCard
                  title="Expenses"
                  value={hasTransactions ? money(summary.expenses) : "—"}
                  hint={hasTransactions ? plural(summary.expenseCount, "debit") : "Awaiting imported data"}
                  icon="arrow-up-right-small"
                />
                <MetricCard
                  title="Net savings"
                  value={hasTransactions ? money(summary.net) : "—"}
                  hint={hasTransactions ? (summary.net < 0 ? "Spending exceeds income" : "Income minus expenses") : "Awaiting imported data"}
                  icon="target"
                />
              </section>

              {transactionsLoading && <p className="dashboard-loading" role="status">Loading transactions…</p>}
              {transactionsFailed && <p className="dashboard-loading" role="alert">We couldn&apos;t load the transactions for this account. Refresh the page to try again.</p>}
              {hasTransactions && <ImportSummary summary={summary} currency={currency} />}

              <section className="dashboard-grid dashboard-grid--main">
                <article className="dashboard-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="panel-kicker">Financial activity</p>
                      <h3>Income vs expenses</h3>
                    </div>
                  </div>
                  <FinancialActivityGraph transactions={selectedTransactions} summary={summary} currency={currency} />
                </article>

                <article className="dashboard-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="panel-kicker">Classification</p>
                      <h3>Spending categories</h3>
                    </div>
                    <Link
                      href="/transactions"
                      className="button button--outline"
                      style={{ padding: ".25rem .55rem", fontSize: ".65rem" }}
                    >
                      View all transactions
                    </Link>
                  </div>
                  <ClassificationBreakdown categories={categories} currency={currency} />
                </article>
              </section>

              <section className="dashboard-grid">
                <article className="dashboard-panel">
                  <div className="panel-heading">
                    <div>
                      <p className="panel-kicker">Latest activity</p>
                      <h3>Recent transactions</h3>
                    </div>
                  </div>
                  <RecentTransactions transactions={recent} currency={currency} hideBalances={hideBalances} />
                </article>
              </section>
            </>
          )}

          <section className="dashboard-section-heading">
            <div>
              <p className="panel-kicker">Your connected accounts</p>
              <h3>Cards & accounts</h3>
            </div>
            <button className="add-button" type="button" onClick={openConnectModal}>
              <Icon name="plus" size={16} /> Add account
            </button>
          </section>

          <section className="cards-layout">
            {accounts.length ? (
              <>
                <div className="card-rail">
                  {accounts.map((account) => (
                    <div className="account-card-wrap" key={account.id}>
                      <button
                        className={`account-card ${bankCardTheme(account.bank)} ${account.id === selectedAccountId ? "is-selected" : ""}`}
                        type="button"
                        onClick={() => selectAccount(account.id)}
                        aria-label={`Select ${account.name}`}
                      >
                        <div className="account-card__top">
                          <span className="card-brand-pill">{account.bank}</span>
                          <svg className="card-contactless" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            <path d="M8.5 16.5a5 5 0 0 1 0-7M12 19a8.5 8.5 0 0 0 0-14M15.5 21.5a12 12 0 0 0 0-20" />
                          </svg>
                        </div>
                        <div className="card-emv-chip" aria-hidden="true" />
                        <strong>{accountBalanceKnown(account) ? (hideBalances ? "••••••" : formatCurrency(account.balance, account.currency)) : "Awaiting sync"}</strong>
                        <div className="account-card__bottom">
                          <span className="card-number-display">•••• {account.number}</span>
                          <span>{account.name}</span>
                        </div>
                        {account.id === selectedAccountId && (
                          <span className="card-selected-tag">Active</span>
                        )}
                      </button>
                      <div className="account-card-actions">
                        <button type="button" className="account-card-action" onClick={() => editAccountDetails(account)}>
                          Edit details
                        </button>
                        <button type="button" className="account-card-action account-card-action--danger" onClick={() => setDeletingAccount(account)}>
                          <Icon name="close" size={12} /> Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <article className="dashboard-panel selected-card-detail" style={{ minWidth: 0 }}>
                  <div className="selected-card-detail__heading">
                    <div>
                      <p className="panel-kicker">Card details</p>
                      <h3>{selectedAccount?.name}</h3>
                    </div>
                    <span className="selected-badge">{selectedAccount ? accountStatusLabel(selectedAccount) : ""}</span>
                  </div>
                  {selectedAccount && (
                    <>
                      <div className="selected-card-detail__balance">
                        <span>Current ledger balance</span>
                        <strong>{balanceKnown ? balanceMoney(selectedAccount.balance) : "Awaiting data"}</strong>
                      </div>
                      <div className="selected-card-detail__stats">
                        <DetailRow label="Bank" value={selectedAccount.bank} />
                        <DetailRow label="Account number" value={`•••• •••• •••• ${selectedAccount.number}`} />
                        <DetailRow label="Data connection" value={selectedAccount.source === "banklink" ? "Automatic bank sync" : "Statement import"} />
                        {selectedAccount.statementName && <DetailRow label="Statement file" value={selectedAccount.statementName} breakAll />}
                        {selectedAccount.statementPeriodStart && (
                          <DetailRow label="Statement period" value={`${displayDate(selectedAccount.statementPeriodStart)} – ${displayDate(selectedAccount.statementPeriodEnd || selectedAccount.statementPeriodStart)}`} />
                        )}
                        <DetailRow label="Last updated" value={selectedAccount.lastSyncedAt ? new Date(selectedAccount.lastSyncedAt).toLocaleString("en-ZA") : "Not synced yet"} />
                      </div>
                    </>
                  )}
                </article>
              </>
            ) : (
              <div className="empty-accounts">
                <Icon name="wallet" size={25} />
                <h3>No connected accounts</h3>
                <p>Add an FNB Banklink connection or upload a statement from any supported bank.</p>
                <button className="add-button" type="button" onClick={openConnectModal}>
                  <Icon name="plus" size={16} /> Add account
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      {showConnect && (
        <ConnectionModal
          editing={Boolean(editingAccount)}
          bank={bank}
          method={method}
          accountName={accountName}
          accountNumber={accountNumber}
          statementFile={statementFile}
          savingAccount={savingAccount}
          fieldErrors={fieldErrors}
          onBankChange={chooseBank}
          onMethodChange={setMethod}
          onNameChange={handleNameChange}
          onNumberChange={handleNumberChange}
          onFileChange={handleFileChange}
          onSubmit={connectAccount}
          onClose={() => { setShowConnect(false); setEditingAccount(null); setFieldErrors({}); }}
        />
      )}

      {deletingAccount && (
        <DeleteModal
          account={deletingAccount}
          onConfirm={confirmDeleteAccount}
          onCancel={() => setDeletingAccount(null)}
        />
      )}

      {successInfo && (
        <SuccessModal
          info={successInfo}
          onClose={() => setSuccessInfo(null)}
        />
      )}
    </div>
  );
}

function DetailRow({ label, value, breakAll = false }: { label: string; value: string; breakAll?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem", minWidth: 0 }}>
      <span>{label}</span>
      <b style={breakAll ? { wordBreak: "break-all", overflowWrap: "anywhere" } : { wordBreak: "break-word" }}>{value}</b>
    </div>
  );
}

function ConnectionModal({ editing, bank, method, accountName, accountNumber, statementFile, savingAccount, fieldErrors, onBankChange, onMethodChange, onNameChange, onNumberChange, onFileChange, onSubmit, onClose }: { editing: boolean; bank: string; method: AccountSource; accountName: string; accountNumber: string; statementFile: File | null; savingAccount: boolean; fieldErrors: Record<string, string>; onBankChange: (event: ChangeEvent<HTMLSelectElement>) => void; onMethodChange: (method: AccountSource) => void; onNameChange: (value: string) => void; onNumberChange: (value: string) => void; onFileChange: (file: File | null) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onClose: () => void }) {
  const isFnb = bank === "FNB";

  return (
    <div className="dashboard-modal-backdrop">
      <section
        className="dashboard-modal dashboard-modal--connection"
        role="dialog"
        aria-modal="true"
        aria-labelledby="connection-title"
        style={{ maxHeight: "90vh", overflowY: "auto", marginTop: "2rem", marginBottom: "2rem" }}
      >
        <div className="dashboard-modal__heading">
          <div>
            <p className="panel-kicker">{editing ? "Edit account" : "Secure account setup"}</p>
            <h2 id="connection-title">{editing ? "Edit card details" : "Add bank account"}</h2>
          </div>
          <button className="dashboard-icon-button" type="button" aria-label="Close setup" onClick={onClose}>
            <Icon name="close" size={17} />
          </button>
        </div>
        <p className="dashboard-modal__copy">
          {editing ? "Update the account details or upload a newer statement. Existing transactions will be skipped automatically." : "Choose how FINATS should receive this account's data. Banklink credentials are never entered into FINATS."}
        </p>
        <form className="add-card-form" onSubmit={onSubmit} noValidate>
          <label>Bank
            <select value={bank} onChange={onBankChange}>
              {banks.map((item) => <option key={item}>{item}</option>)}
            </select>
          </label>

          <label className={fieldErrors.accountName ? "field-has-error" : ""} style={{ position: "relative", paddingBottom: fieldErrors.accountName ? "1.25rem" : undefined }}>
            Account label
            <input value={accountName} onChange={(event) => onNameChange(event.target.value)} placeholder="e.g. Main account" required />
            {fieldErrors.accountName && (
              <span className="field-error" style={{ position: "absolute", bottom: 0, left: 0, fontSize: "0.75rem", color: "#ef4444" }}>
                {fieldErrors.accountName}
              </span>
            )}
          </label>

          <label className={fieldErrors.accountNumber ? "field-has-error" : ""} style={{ position: "relative", paddingBottom: fieldErrors.accountNumber ? "1.25rem" : undefined }}>
            Last four digits
            <input
              value={accountNumber}
              onChange={(event) => onNumberChange(event.target.value)}
              inputMode="numeric"
              pattern="[0-9]{4}"
              maxLength={4}
              placeholder="4821"
              required
            />
            {fieldErrors.accountNumber && (
              <span className="field-error" style={{ position: "absolute", bottom: 0, left: 0, fontSize: "0.75rem", color: "#ef4444" }}>
                {fieldErrors.accountNumber}
              </span>
            )}
          </label>

          {!editing && (
            <>
              <div className="connection-methods">
                <button type="button" className={`connection-method ${method === "banklink" ? "is-selected" : ""} ${!isFnb ? "is-disabled" : ""}`} disabled={!isFnb} onClick={() => onMethodChange("banklink")}>
                  <Icon name="link" size={17} />
                  <span>
                    <b>Connect with Banklink</b>
                    <small>{isFnb ? "Hosted bank authorization" : "Not available for this bank yet"}</small>
                  </span>
                  {method === "banklink" && isFnb && <Icon name="check" size={15} />}
                </button>
                <button type="button" className={`connection-method ${method === "statement" ? "is-selected" : ""}`} onClick={() => onMethodChange("statement")}>
                  <Icon name="upload" size={17} />
                  <span>
                    <b>Upload bank statement</b>
                    <small>Import and classify transactions automatically</small>
                  </span>
                  {method === "statement" && <Icon name="check" size={15} />}
                </button>
              </div>
              {method === "statement" && (
                <label className={`statement-dropzone ${fieldErrors.statementFile ? "field-has-error" : ""}`}>
                  <Icon name="upload" size={22} />
                  <div style={{ wordBreak: "break-all", maxWidth: "100%", textAlign: "center", padding: "0 1rem" }}>
                    {statementFile ? statementFile.name : "Choose a CSV or PDF statement"}
                  </div>
                  <input type="file" accept=".csv,.pdf,text/csv,application/pdf" aria-label="Statement file" onChange={(event) => onFileChange(event.target.files?.[0] ?? null)} />
                  {fieldErrors.statementFile && (
                    <span className="field-error" style={{ marginTop: "0.5rem", fontSize: "0.75rem", color: "#ef4444" }}>
                      {fieldErrors.statementFile}
                    </span>
                  )}
                </label>
              )}
              {method === "banklink" && (
                <p className="connection-consent">You will be redirected to your bank&apos;s secure authorization page. Your banking credentials are never stored here.</p>
              )}
            </>
          )}
          {editing && method === "statement" && (
            <label className="statement-dropzone">
              <Icon name="upload" size={22} />
              <div style={{ wordBreak: "break-all", maxWidth: "100%", textAlign: "center", padding: "0 1rem" }}>
                {statementFile ? statementFile.name : "Choose a newer CSV or PDF statement"}
              </div>
              <input type="file" accept=".csv,.pdf,text/csv,application/pdf" aria-label="Statement file" onChange={(event) => onFileChange(event.target.files?.[0] ?? null)} />
            </label>
          )}
          <div className="dashboard-modal__actions">
            <button className="button button--outline" type="button" onClick={onClose}>Cancel</button>
            <button className="button button--primary" type="submit" disabled={savingAccount}>
              {savingAccount ? "Saving..." : editing && method === "statement" && statementFile ? "Import newer statement" : editing ? "Save changes" : method === "banklink" ? "Continue to Banklink" : "Import statement"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

function MetricCard({ title, value, hint, icon, primary = false }: { title: string; value: string; hint: string; icon: IconName; primary?: boolean }) {
  return (
    <article className={`metric-card ${primary ? "metric-card--balance" : ""}`}>
      <div className="metric-card__top">
        <span>{title}</span>
        <span className={`metric-icon ${primary ? "" : "metric-icon--soft"}`}><Icon name={icon} size={16} /></span>
      </div>
      <strong>{value}</strong>
      <p className={`metric-change ${primary ? "metric-change--light" : ""}`}>{hint}</p>
    </article>
  );
}

/**
 * Explains what is NOT in the income and expense totals, so the dashboard can be checked against the
 * statement: transfers and unclassified rows are real money movements that are deliberately excluded.
 */
function ImportSummary({ summary, currency }: { summary: Summary; currency: string }) {
  const range = summary.firstDate && summary.lastDate ? `${displayDate(summary.firstDate)} – ${displayDate(summary.lastDate)}` : null;
  return (
    <section
      className="import-summary"
      aria-label="Import summary"
      style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem 1.25rem", fontSize: "0.8rem", color: "var(--foreground-muted)", margin: "0.25rem 0 1rem" }}
    >
      <span>{plural(summary.count, "transaction")}{range ? ` · ${range}` : ""}</span>
      {summary.transferCount > 0 && (
        <span>{plural(summary.transferCount, "transfer")} ({formatCurrency(summary.transferTotal, currency)}) not counted as income or expenses</span>
      )}
      {summary.unclassifiedCount > 0 && (
        <span style={{ color: "#b45309" }}>{plural(summary.unclassifiedCount, "unclassified transaction")} ({formatCurrency(summary.unclassifiedTotal, currency)}) not included in the totals</span>
      )}
      {summary.reviewCount > 0 && (
        <Link href="/transactions" style={{ color: "#b45309", textDecoration: "underline" }}>{summary.reviewCount} need review</Link>
      )}
    </section>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="dashboard-empty-state">
      <span className="dashboard-empty-state__icon"><Icon name="chart" size={20} /></span>
      <p>{text}</p>
    </div>
  );
}

function RecentTransactions({ transactions, currency, hideBalances }: { transactions: AccountTransaction[]; currency: string; hideBalances: boolean }) {
  if (!transactions.length) return <EmptyState text="Recent transactions will appear after transactions are imported." />;

  return (
    <ul className="recent-transactions" aria-label="Recent transactions" style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.15rem" }}>
      {transactions.map((transaction, index) => {
        const kind = transactionKind(transaction);
        const theme = getCategoryTheme(transaction.category || "Other");
        const sign = kind === "income" ? "+" : kind === "expense" ? "-" : "";
        const color = kind === "income" ? "#10b981" : kind === "expense" ? "#f43f5e" : "var(--foreground-muted)";
        const rowCurrency = transaction.currency || currency;
        return (
          <li
            key={transaction.id ?? `${transaction.date}-${index}`}
            style={{ display: "flex", justifyContent: "space-between", gap: "1rem", alignItems: "center", padding: "0.5rem 0", borderBottom: "1px solid var(--border)" }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ overflowWrap: "anywhere", fontWeight: 600 }}>{transactionLabel(transaction)}</div>
              <small style={{ color: "var(--foreground-muted)", display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                <span>{displayDate(transaction.date)}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
                  <span className="category-badge-dot" style={{ backgroundColor: theme.color, width: 8, height: 8, borderRadius: "50%", display: "inline-block" }} />
                  {transaction.category || "Other"}
                </span>
                {needsReview(transaction) && <span style={{ color: "#b45309" }}>Needs review</span>}
              </small>
            </div>
            <div style={{ textAlign: "right" }}>
              <strong style={{ color, whiteSpace: "nowrap" }}>{sign}{formatCurrency(Math.abs(transaction.amount), rowCurrency)}</strong>
              {typeof transaction.balanceAfter === "number" && (
                <small style={{ display: "block", color: "var(--foreground-muted)", whiteSpace: "nowrap" }}>Balance {hideBalances ? "••••••" : formatCurrency(transaction.balanceAfter, rowCurrency)}</small>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function DeleteModal({ account, onConfirm, onCancel }: { account: Account; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="dashboard-modal-backdrop">
      <section className="dashboard-modal dashboard-modal--confirm" role="dialog" aria-modal="true" aria-labelledby="delete-title">
        <div className="confirm-icon-wrap confirm-icon-wrap--danger">
          <Icon name="trash" size={22} />
        </div>
        <h2 id="delete-title">Delete account?</h2>
        <p className="dashboard-modal__copy">
          Are you sure you want to delete <strong>{account.name}</strong> ({account.bank})? This will permanently remove the account and all its imported transactions.
        </p>
        <div className="dashboard-modal__actions">
          <button className="button button--outline" type="button" onClick={onCancel}>Cancel</button>
          <button className="button button--danger" type="button" onClick={onConfirm}>
            <Icon name="trash" size={14} /> Delete account
          </button>
        </div>
      </section>
    </div>
  );
}

function SuccessModal({ info, onClose }: { info: NonNullable<SuccessInfo>; onClose: () => void }) {
  return (
    <div className="dashboard-modal-backdrop">
      <section
        className="dashboard-modal dashboard-modal--confirm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="success-title"
        style={{ maxWidth: "500px", maxHeight: "90vh", overflowY: "auto", marginTop: "2rem", marginBottom: "2rem" }}
      >
        <div className="confirm-icon-wrap confirm-icon-wrap--success">
          <Icon name="check" size={24} />
        </div>
        <h2 id="success-title">Account connected!</h2>
        <p className="dashboard-modal__copy" style={{ marginBottom: "1.5rem" }}>
          <strong>{info.accountName}</strong> ({info.bank}) is now linked to FINATS.
        </p>
        <div className="success-summary" style={{ display: "flex", flexDirection: "column", gap: "0.75rem", background: "rgba(255,255,255,0.05)", padding: "1rem", borderRadius: "8px", marginBottom: "1.5rem" }}>
          <div className="success-summary__row" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
            <span style={{ flexShrink: 0 }}>Statement file</span>
            <b style={{ wordBreak: "break-all", overflowWrap: "anywhere", textAlign: "right", flex: 1 }}>{info.statementName}</b>
          </div>
          {info.periodStart && (
            <div className="success-summary__row" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span style={{ flexShrink: 0 }}>Statement period</span>
              <b style={{ textAlign: "right" }}>{displayDate(info.periodStart)} – {displayDate(info.periodEnd || info.periodStart)}</b>
            </div>
          )}
          {info.parsedCount !== null && (
            <div className="success-summary__row" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span style={{ flexShrink: 0 }}>Rows read from statement</span>
              <b>{info.parsedCount}</b>
            </div>
          )}
          <div className="success-summary__row" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
            <span style={{ flexShrink: 0 }}>Transactions imported</span>
            <b>{info.transactionCount}</b>
          </div>
          {info.skippedCount > 0 && (
            <div className="success-summary__row" style={{ display: "flex", gap: "1rem", flexWrap: "wrap", justifyContent: "space-between", alignItems: "flex-start" }}>
              <span style={{ flexShrink: 0 }}>Overlapping transactions skipped</span>
              <b>{info.skippedCount}</b>
            </div>
          )}
        </div>
        <div className="dashboard-modal__actions">
          <button className="button button--primary" type="button" onClick={onClose}>
            View dashboard
          </button>
        </div>
      </section>
    </div>
  );
}

function FinancialActivityGraph({ transactions, summary, currency }: { transactions: AccountTransaction[]; summary: Summary; currency: string }) {
  const { granularity, buckets } = useMemo(() => buildActivityBuckets(transactions), [transactions]);

  if (!buckets.length) {
    return <EmptyState text="Income and expense activity will appear after transactions are imported." />;
  }

  const net = summary.net;
  const tallest = Math.max(...buckets.flatMap((bucket) => [bucket.income, bucket.expense]));
  const scale = axisScale(tallest);

  const svgWidth = 540;
  const svgHeight = 170;
  const paddingLeft = 48;
  const paddingRight = 15;
  const paddingTop = 15;
  const paddingBottom = 28;
  const chartWidth = svgWidth - paddingLeft - paddingRight;
  const chartHeight = svgHeight - paddingTop - paddingBottom;
  const groupWidth = chartWidth / buckets.length;
  const barWidth = Math.min(Math.max(groupWidth * 0.32, 4), 24);
  const labelEvery = Math.ceil(buckets.length / 9); // keep the x-axis readable when there are many buckets
  const periodWord = granularity === "day" ? "day" : granularity === "week" ? "week" : "month";

  return (
    <div className="financial-graph">
      <div className="financial-graph__metrics">
        <span className="financial-graph__metric-pill financial-graph__metric-pill--income">
          <Icon name="arrow-down-left" size={13} />
          Inflow: {formatCurrency(summary.income, currency)}
        </span>
        <span className="financial-graph__metric-pill financial-graph__metric-pill--expense">
          <Icon name="arrow-up-right-small" size={13} />
          Outflow: {formatCurrency(summary.expenses, currency)}
        </span>
        <span className="financial-graph__metric-pill financial-graph__metric-pill--net">
          Net: {net >= 0 ? "+" : ""}{formatCurrency(net, currency)}
        </span>
      </div>

      <div className="financial-graph__svg-wrap">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="financial-graph__svg"
          role="img"
          aria-label={`Income and expenses by ${periodWord}: ${formatCurrency(summary.income, currency)} in, ${formatCurrency(summary.expenses, currency)} out`}
        >
          {scale.ticks.map((tick) => {
            const y = paddingTop + chartHeight * (1 - tick / scale.max);
            return (
              <g key={tick}>
                <line x1={paddingLeft} y1={y} x2={svgWidth - paddingRight} y2={y} stroke="var(--border)" strokeDasharray="3 3" opacity={0.65} />
                <text x={paddingLeft - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--foreground-muted)">
                  {formatAxisValue(tick)}
                </text>
              </g>
            );
          })}

          {buckets.map((bucket, index) => {
            const groupX = paddingLeft + index * groupWidth + (groupWidth - barWidth * 2 - 4) / 2;
            const incomeHeight = (bucket.income / scale.max) * chartHeight;
            const expenseHeight = (bucket.expense / scale.max) * chartHeight;
            const labelX = paddingLeft + index * groupWidth + groupWidth / 2;

            return (
              <g key={bucket.key}>
                <rect
                  data-testid="income-bar"
                  x={groupX}
                  y={paddingTop + chartHeight - incomeHeight}
                  width={barWidth}
                  height={Math.max(incomeHeight, bucket.income > 0 ? 3 : 0)}
                  rx="3"
                  fill="#10b981"
                >
                  <title>{`${bucket.title} income: ${formatCurrency(bucket.income, currency)}`}</title>
                </rect>
                <rect
                  data-testid="expense-bar"
                  x={groupX + barWidth + 4}
                  y={paddingTop + chartHeight - expenseHeight}
                  width={barWidth}
                  height={Math.max(expenseHeight, bucket.expense > 0 ? 3 : 0)}
                  rx="3"
                  fill="#f43f5e"
                >
                  <title>{`${bucket.title} expenses: ${formatCurrency(bucket.expense, currency)}`}</title>
                </rect>
                {index % labelEvery === 0 && (
                  <text x={labelX} y={svgHeight - 8} textAnchor="middle" fontSize="9" fill="var(--foreground-muted)">
                    {bucket.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="financial-graph__legend">
        <span><i className="financial-graph__dot financial-graph__dot--income" /> Income (Credits)</span>
        <span><i className="financial-graph__dot financial-graph__dot--expense" /> Expenses (Debits)</span>
        <span style={{ marginLeft: "auto" }}>Totals by {periodWord}</span>
      </div>
    </div>
  );
}

function ClassificationBreakdown({ categories, currency }: { categories: CategoryTotal[]; currency: string }) {
  if (!categories.length) {
    return <EmptyState text="Classified expense categories will appear after transactions are imported." />;
  }

  return (
    <div className="classification-wrap">
      <div className="category-progress-track" title="Spending distribution">
        {categories.map(({ category, amount, share, percent }) => (
          <div
            key={category}
            className="category-progress-segment"
            style={{ width: `${share * 100}%`, backgroundColor: getCategoryTheme(category).color }}
            title={`${category}: ${formatCurrency(amount, currency)} (${percent}%)`}
          />
        ))}
      </div>

      <div className="classification-cards">
        {categories.map(({ category, amount, count, percent }) => {
          const theme = getCategoryTheme(category);
          return (
            <div key={category} className="category-card">
              <div className="category-card__left">
                <span className="category-badge-dot" style={{ backgroundColor: theme.color }} />
                <div className="category-card__info">
                  <b>{category}</b>
                  <small>{percent}% of expenses</small>
                </div>
              </div>
              <div className="category-card__right">
                <strong>{formatCurrency(amount, currency)}</strong>
                <small>{plural(count, "transaction")}</small>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
