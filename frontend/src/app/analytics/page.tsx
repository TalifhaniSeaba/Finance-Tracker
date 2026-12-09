'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
} from 'recharts';
import {
  Sparkles,
  Download,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  CheckCircle2,
  ShieldAlert,
  ArrowUpRight,
  ArrowDownRight,
  Landmark,
  X,
  Layers,
} from 'lucide-react';
import DashboardNavbar from '../components/DashboardNavbar';

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, '');
const SELECTED_ACCOUNT_STORAGE_KEY = 'finats:selected-account-id';

type AnalyticsRange = '7d' | '30d' | '1m' | '3m';

const RANGE_OPTIONS: Array<{ label: string; val: AnalyticsRange }> = [
  { label: '7 Days', val: '7d' },
  { label: '30 Days', val: '30d' },
  { label: '1 Month', val: '1m' },
  { label: '3 Months', val: '3m' },
];

const CHART_PALETTE = [
  'var(--primary)',
  'var(--accent)',
  'var(--accent-strong)',
  '#4e8098',
  '#76a5af',
  '#c18a4a',
  '#8c9ba5',
];

const BUCKET_COLORS: Record<'Needs' | 'Wants' | 'Savings', string> = {
  Needs: 'var(--primary)',
  Wants: 'var(--accent)',
  Savings: 'var(--accent-strong)',
};

interface CategoryBreakdownItem {
  category: string;
  amount: number;
  sharePct: number;
  momChangePct: number | null;
}

interface BucketItem {
  name: 'Needs' | 'Wants' | 'Savings';
  value: number;
  targetPct: number;
}

interface MonthlyTrendItem {
  month: string;
  income: number;
  spending: number;
  netSavings: number;
}

interface AnomalyItem {
  id: string;
  anomaly_type: 'large_expense' | 'new_subscription' | 'subscription_increase' | 'unusual_frequency';
  severity: number;
  explanation: string | null;
  transactions: {
    id: string;
    transaction_date: string;
    description: string;
    counterparty: string | null;
    amount: number;
    category: string | null;
  } | null;
}

interface AiReportData {
  healthScore: number;
  executiveSummary: string;
  insights: Array<{
    title: string;
    detail: string;
    sentiment: 'positive' | 'warning' | 'critical';
  }>;
  recommendations: Array<{
    action: string;
    estimatedMonthlySavingsZar: number;
    priority: 'high' | 'medium' | 'low';
  }>;
}

interface CashFlowItem {
  id: string;
  transaction_date: string;
  description: string;
  counterparty?: string | null;
  absAmt: number;
}

interface AccountProfileSummary {
  id: string;
  name: string;
  bank_name: string;
  account_type: string;
  account_last4: string | null;
  currency: string;
  balance: number;
  status: string;
  connection_method: string;
  last_synced_at: string | null;
  balance_as_of: string | null;
}

interface AccountSummaryRow extends AccountProfileSummary {
  balanceSharePct: number;
  periodIncome: number;
  periodSpending: number;
  periodNet: number;
  transactionCount: number;
  topCategory: string | null;
  latestTransactionDate: string | null;
}

interface AllAccountsSummary {
  period: { start: string; end: string; range: AnalyticsRange };
  totalBalance: number;
  totalIncome: number;
  totalSpending: number;
  netCashFlow: number;
  savingsRatePct: number;
  accountCount: number;
  totalAnomalies: number;
  balanceTrends: Array<Record<string, string | number>>;
  accountNames: Array<{ id: string; name: string }>;
  accounts: AccountSummaryRow[];
}

interface AnalyticsResponse {
  period: {
    start: string;
    end: string;
    range: AnalyticsRange;
    months: number;
    anchoredToLatestTx: boolean;
  };
  selectedAccount: AccountProfileSummary | null;
  selectedSummary: {
    totalIncome: number;
    totalSpending: number;
    netCashFlow: number;
    savingsRatePct: number;
    transactionCount: number;
  };
  spendingOverview: {
    totalSpend: number;
    categoryBreakdown: CategoryBreakdownItem[];
    needsWantsSavings: BucketItem[];
  };
  incomeSpendingTrend: MonthlyTrendItem[];
  accountInsights: {
    balanceTrends: Array<Record<string, string | number>>;
    accountNames: Array<{ id: string; name: string }>;
    largestInflows: CashFlowItem[];
    largestOutflows: CashFlowItem[];
    accounts: AccountProfileSummary[];
  };
  anomalies: AnomalyItem[];
  allAccountsSummary: AllAccountsSummary;
}

const formatZAR = (val: unknown): string => {
  const numeric = typeof val === 'number' ? val : Number(Array.isArray(val) ? val[0] : val ?? 0);
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(numeric) ? numeric : 0);
};

const getAuthHeaders = (): Record<string, string> => {
  if (typeof window === 'undefined') return {};
  const token =
    localStorage.getItem('access_token') ||
    localStorage.getItem('token') ||
    sessionStorage.getItem('access_token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string; message?: string };
    return body?.error || body?.message || fallback;
  } catch {
    return fallback;
  }
}

export default function AnalyticsPage() {
  const [timeframe, setTimeframe] = useState<AnalyticsRange>('30d');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [accountInitialized, setAccountInitialized] = useState<boolean>(false);
  const [spendingView, setSpendingView] = useState<'category' | 'buckets'>('category');

  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [aiReport, setAiReport] = useState<AiReportData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [aiLoading, setAiLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isAuthError, setIsAuthError] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    Promise.resolve().then(() => {
      const saved =
        typeof window !== 'undefined' ? localStorage.getItem(SELECTED_ACCOUNT_STORAGE_KEY) ?? '' : '';
      if (saved) setSelectedAccountId(saved);
      setAccountInitialized(true);
    });
  }, []);

  const buildQuery = useCallback(() => {
    const params = new URLSearchParams({ range: timeframe });
    if (selectedAccountId) {
      params.set('accountId', selectedAccountId);
    }
    return params.toString();
  }, [timeframe, selectedAccountId]);

  const fetchAnalytics = useCallback(
    async (signal?: AbortSignal) => {
      setError(null);
      setIsAuthError(false);
      try {
        const res = await fetch(`${API_BASE_URL}/api/analytics?${buildQuery()}`, {
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          credentials: 'include',
          signal,
        });
        if (res.status === 401) {
          setIsAuthError(true);
          throw new Error(await readErrorMessage(res, 'Please sign in to view your analytics.'));
        }
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to load analytics (${res.status})`));
        }
        const json: AnalyticsResponse = await res.json();
        setData(json);
        if (json.selectedAccount?.id && typeof window !== 'undefined') {
          localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, json.selectedAccount.id);
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load analytics data.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [buildQuery]
  );

  const fetchAiInsights = useCallback(
    async (force = false, signal?: AbortSignal) => {
      setAiError(null);
      try {
        const res = await fetch(
          `${API_BASE_URL}/api/analytics/ai-insights?${buildQuery()}&refresh=${force}`,
          {
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeaders(),
            },
            credentials: 'include',
            signal,
          }
        );
        if (!res.ok) {
          throw new Error(await readErrorMessage(res, `Failed to load AI insights (${res.status})`));
        }
        const json: AiReportData = await res.json();
        setAiReport(json);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAiReport(null);
        setAiError(err instanceof Error ? err.message : 'Unable to load AI insights.');
      } finally {
        if (!signal?.aborted) setAiLoading(false);
      }
    },
    [buildQuery]
  );

  useEffect(() => {
    if (!accountInitialized) return;
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (controller.signal.aborted) return;
      setLoading(true);
      setAiLoading(true);
      void fetchAnalytics(controller.signal);
      void fetchAiInsights(false, controller.signal);
    });
    return () => controller.abort();
  }, [accountInitialized, fetchAnalytics, fetchAiInsights]);

  const handleSelectAccount = (nextId: string) => {
    setSelectedAccountId(nextId);
    if (typeof window !== 'undefined' && nextId) {
      localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, nextId);
    }
  };

  const handleDismissAnomaly = async (transactionId?: string) => {
    if (!transactionId) return;
    setActionError(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/analytics/anomalies/${encodeURIComponent(transactionId)}/dismiss`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getAuthHeaders(),
          },
          credentials: 'include',
        }
      );
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, 'Could not dismiss anomaly.'));
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              anomalies: prev.anomalies.filter((a) => a.transactions?.id !== transactionId),
            }
          : null
      );
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Could not dismiss anomaly.');
    }
  };

  const handleDownloadPdf = async () => {
    setExporting(true);
    setActionError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/analytics/export/pdf?${buildQuery()}`, {
        headers: getAuthHeaders(),
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(await readErrorMessage(res, 'PDF export failed.'));
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `financial-analytics-${new Date().toISOString().slice(0, 10)}.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to export PDF report.');
    } finally {
      setExporting(false);
    }
  };

  const handleRetry = () => {
    setLoading(true);
    setAiLoading(true);
    void fetchAnalytics();
    void fetchAiInsights(false);
  };

  if (loading) {
    return (
      <div className="dashboard-shell">
        <DashboardNavbar />
        <main className="dashboard-main">
          <div className="dashboard-content space-y-6 animate-pulse">
            <div className="h-12 w-72 rounded-xl bg-(--surface-muted)" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 h-96 rounded-2xl bg-(--surface-muted)" />
              <div className="lg:col-span-4 h-96 rounded-2xl bg-(--surface-muted)" />
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="dashboard-shell">
        <DashboardNavbar />
        <main className="dashboard-main">
          <div className="dashboard-content flex flex-col items-center justify-center py-20 text-center">
            <p className="text-base font-bold text-foreground">{error || 'No analytics data available.'}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-4">
              <button onClick={handleRetry} className="button button--primary">
                Retry
              </button>
              {isAuthError && (
                <Link href="/login" className="button button--outline">
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  }

  const {
    period,
    selectedAccount,
    selectedSummary,
    spendingOverview,
    incomeSpendingTrend,
    accountInsights,
    anomalies,
    allAccountsSummary,
  } = data;

  const activeAccountValue = selectedAccount?.id || selectedAccountId;

  return (
    <div className="dashboard-shell">
      <DashboardNavbar />
      <main className="dashboard-main min-h-screen text-foreground pb-16">
        
        <header
          className="sticky top-0 z-20 backdrop-blur-md border-b border-(--border) px-6 py-5"
          style={{ background: 'color-mix(in srgb, var(--background) 88%, transparent)' }}
        >
          <div className="max-w-368 mx-auto flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow mb-1.5!">
                <span className="eyebrow__dot" />
                Analytics Overview
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Cash Flow &{' '}
                <em
                  className="font-normal not-italic"
                  style={{ color: 'var(--accent)', fontFamily: 'Georgia, "Times New Roman", serif' }}
                >
                  Spending Trends
                </em>
              </h1>
              <p className="text-xs text-(--foreground-muted) mt-1">
                {selectedAccount
                  ? `${selectedAccount.bank_name} · ${selectedAccount.name}${
                      selectedAccount.account_last4 ? ` •••• ${selectedAccount.account_last4}` : ''
                    }`
                  : 'No bank accounts connected yet'}{' '}
                · Window: {period.start} to {period.end}
                {period.anchoredToLatestTx ? ' (anchored to latest statement activity)' : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              
              {accountInsights.accounts.length > 0 && (
                <div className="flex items-center gap-2 rounded-full border border-(--border) bg-(--surface) px-3.5 py-1.5 text-xs">
                  <Landmark className="w-3.5 h-3.5 text-(--accent) shrink-0" />
                  <select
                    aria-label="Selected bank account"
                    value={activeAccountValue}
                    onChange={(e) => handleSelectAccount(e.target.value)}
                    className="bg-transparent outline-none font-bold text-foreground cursor-pointer"
                  >
                    {accountInsights.accounts.map((acc) => (
                      <option key={acc.id} value={acc.id} className="bg-(--surface) text-foreground">
                        {acc.bank_name} · {acc.name}
                        {acc.account_last4 ? ` (••${acc.account_last4})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              
              <div
                className="inline-flex rounded-full p-1 border border-(--border) bg-(--surface-muted)"
                role="group"
                aria-label="Analytics timeframe"
              >
                {RANGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.val}
                    onClick={() => setTimeframe(opt.val)}
                    className={`px-3.5 py-1.5 text-xs font-bold rounded-full transition ${
                      timeframe === opt.val
                        ? 'bg-(--primary) text-(--on-primary) shadow-xs'
                        : 'text-(--foreground-muted) hover:text-foreground'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                onClick={handleDownloadPdf}
                disabled={exporting}
                className="button button--primary min-h-[2.45rem]! px-4! text-xs!"
              >
                <Download className="w-3.5 h-3.5" />
                {exporting ? 'Preparing PDF...' : 'Export Report'}
              </button>
            </div>
          </div>
          {actionError && (
            <div className="max-w-368 mx-auto mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#c44d58]/30 bg-[#c44d58]/10 px-3 py-2 text-xs text-[#c44d58]">
              <span>{actionError}</span>
              <button onClick={() => setActionError(null)} aria-label="Dismiss alert">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </header>

        <div className="max-w-368 mx-auto px-6 pt-7 space-y-6">
          
          {selectedAccount && (
            <section
              aria-label="Selected bank account overview"
              className="grid grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <div className="rounded-2xl border border-(--border) bg-(--surface) p-4">
                <span className="panel-kicker">Current Account Balance</span>
                <p className="text-xl font-extrabold text-foreground mt-1 tabular-nums">
                  {formatZAR(selectedAccount.balance)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  {selectedAccount.balance_as_of
                    ? `Balance as of ${selectedAccount.balance_as_of}`
                    : 'Latest reported balance'}{' '}
                  · {selectedAccount.bank_name} · {selectedAccount.connection_method}
                </p>
              </div>
              <div className="rounded-2xl border border-(--border) bg-(--surface) p-4">
                <span className="panel-kicker">Period Income</span>
                <p className="text-xl font-extrabold text-(--accent) mt-1 tabular-nums">
                  +{formatZAR(selectedSummary.totalIncome)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  {selectedSummary.transactionCount} transactions in range
                </p>
              </div>
              <div className="rounded-2xl border border-(--border) bg-(--surface) p-4">
                <span className="panel-kicker">Period Spending</span>
                <p className="text-xl font-extrabold text-[#c44d58] mt-1 tabular-nums">
                  -{formatZAR(selectedSummary.totalSpending)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  Across {spendingOverview.categoryBreakdown.length} categories
                </p>
              </div>
              <div className="rounded-2xl border border-(--border) bg-(--surface) p-4">
                <span className="panel-kicker">Net Cash Flow</span>
                <p
                  className={`text-xl font-extrabold mt-1 tabular-nums ${
                    selectedSummary.netCashFlow >= 0 ? 'text-(--primary)' : 'text-[#c44d58]'
                  }`}
                >
                  {selectedSummary.netCashFlow >= 0 ? '+' : ''}
                  {formatZAR(selectedSummary.netCashFlow)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  Savings rate: {selectedSummary.savingsRatePct}%
                </p>
              </div>
            </section>
          )}

          
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section
              className="lg:col-span-8 min-w-0 rounded-2xl border border-(--border) bg-(--surface) p-6 flex flex-col"
              style={{ boxShadow: 'var(--shadow)' }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
                <div>
                  <span className="panel-kicker">
                    {selectedAccount ? `${selectedAccount.name} · Cash Flow Velocity` : 'Cash Flow Velocity'}
                  </span>
                  <h2 className="text-lg font-bold text-foreground mt-1">
                    Income, Spending & Net Savings
                  </h2>
                </div>

                <div className="flex items-center gap-4 text-xs font-semibold text-(--foreground-muted)">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-(--accent)" /> Income
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#c44d58]" /> Spending
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-(--primary)" /> Net Savings
                  </span>
                </div>
              </div>

              <div className="flex-1 min-h-80 w-full min-w-0">
                {incomeSpendingTrend.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-(--border) bg-(--surface-muted)/50 p-6">
                    <p className="text-sm font-bold text-foreground">No cash flow data for this period</p>
                    <p className="text-xs text-(--foreground-muted) mt-1">
                      Upload a bank statement or connect an account on the Dashboard to see analytics here.
                    </p>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <ComposedChart data={incomeSpendingTrend}>
                      <defs>
                        <linearGradient id="incomeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                        </linearGradient>
                        <linearGradient id="spendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#c44d58" stopOpacity={0.18} />
                          <stop offset="95%" stopColor="#c44d58" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="month"
                        tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => `R${(Number(v) / 1000).toFixed(0)}k`}
                        tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(value) => formatZAR(value)}
                        contentStyle={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--border)',
                          borderRadius: '0.75rem',
                          color: 'var(--foreground)',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="income"
                        name="Income"
                        stroke="var(--accent)"
                        strokeWidth={2.5}
                        fill="url(#incomeAreaGrad)"
                      />
                      <Area
                        type="monotone"
                        dataKey="spending"
                        name="Spending"
                        stroke="#c44d58"
                        strokeWidth={2}
                        fill="url(#spendAreaGrad)"
                      />
                      <Line
                        type="monotone"
                        dataKey="netSavings"
                        name="Net Savings"
                        stroke="var(--primary)"
                        strokeWidth={3}
                        dot={{ r: 4, fill: 'var(--surface)', strokeWidth: 2.5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                )}
              </div>
            </section>

            {/* AI Financial Agent Card */}
            <aside
              className="lg:col-span-4 min-w-0 rounded-2xl p-6 flex flex-col justify-between border border-(--primary)"
              style={{
                background:
                  'radial-gradient(circle at 85% 15%, color-mix(in srgb, var(--accent-strong) 22%, transparent), transparent 18rem), var(--primary)',
                color: 'var(--on-primary)',
                boxShadow: 'var(--shadow)',
              }}
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="p-2 rounded-xl"
                      style={{ background: 'color-mix(in srgb, var(--on-primary) 14%, transparent)' }}
                    >
                      <Sparkles className="w-4 h-4 text-(--accent-strong)" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold tracking-tight">AI Financial Co-Pilot</h2>
                      <p
                        className="text-[11px]"
                        style={{ color: 'color-mix(in srgb, var(--on-primary) 72%, transparent)' }}
                      >
                        {selectedAccount
                          ? `${selectedAccount.bank_name} · ${selectedAccount.name}`
                          : 'Account audit & recommendations'}
                      </p>
                      <p
                        className="text-[10px]"
                        style={{ color: 'color-mix(in srgb, var(--on-primary) 62%, transparent)' }}
                      >
                        Selected window: {period.start} to {period.end}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setAiLoading(true);
                      void fetchAiInsights(true);
                    }}
                    disabled={aiLoading}
                    title="Regenerate AI Insights"
                    aria-label="Regenerate AI Insights"
                    className="p-2 rounded-lg transition hover:opacity-85"
                    style={{ background: 'color-mix(in srgb, var(--on-primary) 14%, transparent)' }}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {aiLoading ? (
                  <div className="space-y-3 py-6 animate-pulse">
                    <div className="h-16 rounded-xl bg-white/10" />
                    <div className="h-24 rounded-xl bg-white/10" />
                    <div className="h-24 rounded-xl bg-white/10" />
                  </div>
                ) : !aiReport ? (
                  <p className="text-xs opacity-80 py-6">
                    {aiError || 'Unable to generate AI report right now. Click refresh to try again.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    {/* Health Score Summary */}
                    <div
                      className="flex items-center justify-between gap-3 rounded-xl p-3.5 border"
                      style={{
                        background: 'color-mix(in srgb, var(--on-primary) 10%, transparent)',
                        borderColor: 'color-mix(in srgb, var(--on-primary) 18%, transparent)',
                      }}
                    >
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-widest text-(--accent-strong)">
                          AI-Estimated Health Score
                        </span>
                        <p
                          className="text-xs mt-1 leading-relaxed"
                          style={{ color: 'color-mix(in srgb, var(--on-primary) 88%, transparent)' }}
                        >
                          {aiReport.executiveSummary}
                        </p>
                      </div>
                      <div className="shrink-0 w-14 h-14 rounded-full border-2 border-(--accent-strong) flex flex-col items-center justify-center">
                        <span className="text-lg font-extrabold leading-none">{aiReport.healthScore}</span>
                        <span className="text-[9px] text-(--accent-strong) mt-0.5">/100</span>
                      </div>
                    </div>

                    {/* Insights */}
                    <div>
                      <h3 className="text-[10px] font-extrabold uppercase tracking-widest text-(--accent-strong) mb-2">
                        Key Insights
                      </h3>
                      <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                        {aiReport.insights.map((ins, i) => (
                          <div
                            key={i}
                            className="rounded-xl p-3 text-xs"
                            style={{ background: 'color-mix(in srgb, var(--on-primary) 9%, transparent)' }}
                          >
                            <div className="flex items-center gap-1.5 font-bold">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor:
                                    ins.sentiment === 'positive'
                                      ? 'var(--accent-strong)'
                                      : ins.sentiment === 'critical'
                                      ? '#f28b82'
                                      : '#fbbc04',
                                }}
                              />
                              {ins.title}
                            </div>
                            <p
                              className="mt-1 leading-relaxed"
                              style={{ color: 'color-mix(in srgb, var(--on-primary) 78%, transparent)' }}
                            >
                              {ins.detail}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Actionable Recommendations */}
                    <div>
                      <h3 className="text-[10px] font-extrabold uppercase tracking-widest text-(--accent-strong) mb-2">
                        Action Plan
                      </h3>
                      <div className="space-y-2">
                        {aiReport.recommendations.map((rec, i) => (
                          <div
                            key={i}
                            className="flex items-start justify-between gap-2 rounded-xl p-3 text-xs border"
                            style={{
                              background: 'color-mix(in srgb, var(--accent-strong) 14%, transparent)',
                              borderColor: 'color-mix(in srgb, var(--accent-strong) 28%, transparent)',
                            }}
                          >
                            <span className="leading-snug">{rec.action}</span>
                            {rec.estimatedMonthlySavingsZar > 0 && (
                              <span className="shrink-0 px-2 py-0.5 rounded-full bg-(--accent-strong) text-[#0d211d] font-extrabold text-[11px] tabular-nums">
                                +{formatZAR(rec.estimatedMonthlySavingsZar)}/mo
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </aside>
          </div>

          {/* ROW 2: Spending Overview (7 cols) & Anomaly Detection Radar (5 cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 min-w-0 rounded-2xl border border-(--border) bg-(--surface) p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <div>
                  <span className="panel-kicker">Outflow Anatomy</span>
                  <h2 className="text-lg font-bold text-foreground mt-1">Spending Overview</h2>
                </div>

                <div className="inline-flex rounded-full p-1 border border-(--border) bg-(--surface-muted) text-xs font-bold">
                  <button
                    onClick={() => setSpendingView('category')}
                    className={`px-3.5 py-1.5 rounded-full transition ${
                      spendingView === 'category'
                        ? 'bg-(--primary) text-(--on-primary)'
                        : 'text-(--foreground-muted)'
                    }`}
                  >
                    By Category
                  </button>
                  <button
                    onClick={() => setSpendingView('buckets')}
                    className={`px-3.5 py-1.5 rounded-full transition ${
                      spendingView === 'buckets'
                        ? 'bg-(--primary) text-(--on-primary)'
                        : 'text-(--foreground-muted)'
                    }`}
                  >
                    Needs / Wants / Savings
                  </button>
                </div>
              </div>

              {spendingView === 'category' ? (
                spendingOverview.categoryBreakdown.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-14 text-center rounded-xl border border-dashed border-(--border) bg-(--surface-muted)/50">
                    <p className="text-sm font-bold text-foreground">No categorized expenses yet</p>
                    <p className="text-xs text-(--foreground-muted) mt-1">
                      Expense categories will appear here once transactions exist in the selected timeframe.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                    <div className="md:col-span-5 h-60 min-w-0 relative">
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <PieChart>
                          <Pie
                            data={spendingOverview.categoryBreakdown}
                            dataKey="amount"
                            nameKey="category"
                            innerRadius={62}
                            outerRadius={88}
                            paddingAngle={3}
                            stroke="none"
                          >
                            {spendingOverview.categoryBreakdown.map((_, idx) => (
                              <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
                            ))}
                          </Pie>
                          <Tooltip formatter={(v) => formatZAR(v)} />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[11px] text-(--foreground-muted) font-semibold">
                          Total Outflow
                        </span>
                        <span className="text-base font-extrabold text-foreground tabular-nums">
                          {formatZAR(spendingOverview.totalSpend)}
                        </span>
                      </div>
                    </div>

                    <div className="md:col-span-7 min-w-0 space-y-2.5 max-h-64 overflow-y-auto pr-1">
                      {spendingOverview.categoryBreakdown.map((item, idx) => (
                        <div
                          key={item.category}
                          className="flex items-center justify-between p-3 rounded-xl bg-(--surface-muted) border border-(--border)"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-3 h-3 rounded-full shrink-0"
                              style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                            />
                            <div>
                              <p className="text-xs font-bold text-foreground">{item.category}</p>
                              <p className="text-[11px] text-(--foreground-muted)">
                                {item.sharePct}% of period spend
                              </p>
                            </div>
                          </div>

                          <div className="text-right">
                            <p className="text-xs font-extrabold text-foreground tabular-nums">
                              {formatZAR(item.amount)}
                            </p>
                            {item.momChangePct !== null && (
                              <span
                                className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                                  item.momChangePct > 0 ? 'text-[#c44d58]' : 'text-(--accent)'
                                }`}
                              >
                                {item.momChangePct > 0 ? (
                                  <TrendingUp className="w-3 h-3" />
                                ) : (
                                  <TrendingDown className="w-3 h-3" />
                                )}
                                {item.momChangePct > 0 ? `+${item.momChangePct}%` : `${item.momChangePct}%`} prev
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                <div className="space-y-4 py-2">
                  {spendingOverview.needsWantsSavings.map((bucket) => {
                    const totalAllocated =
                      spendingOverview.needsWantsSavings.reduce((s, b) => s + b.value, 0) || 1;
                    const actualPct = Math.round((bucket.value / totalAllocated) * 100);
                    return (
                      <div
                        key={bucket.name}
                        className="p-4 rounded-xl bg-(--surface-muted) border border-(--border)"
                      >
                        <div className="flex justify-between text-xs font-bold mb-2">
                          <span className="text-foreground">
                            {bucket.name}{' '}
                            <span className="text-(--foreground-muted) font-normal">
                              (Benchmark: {bucket.targetPct}%)
                            </span>
                          </span>
                          <span className="tabular-nums text-foreground">
                            {formatZAR(bucket.value)} ({actualPct}%)
                          </span>
                        </div>
                        <div className="w-full h-2.5 rounded-full overflow-hidden bg-(--border)">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, actualPct)}%`,
                              backgroundColor: BUCKET_COLORS[bucket.name],
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Anomaly Detection Radar */}
            <section className="lg:col-span-5 min-w-0 rounded-2xl border border-(--border) bg-(--surface) p-6">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-(--surface-muted) text-[#c18a4a]">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <span className="panel-kicker">Statistical Guardrail</span>
                    <h2 className="text-lg font-bold text-foreground">Anomaly Radar</h2>
                  </div>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-(--surface-muted) text-foreground border border-(--border)">
                  {anomalies.length} Flagged
                </span>
              </div>

              {anomalies.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <CheckCircle2 className="w-8 h-8 text-(--accent) mb-2" />
                  <p className="text-sm font-bold text-foreground">No spending anomalies detected</p>
                  <p className="text-xs text-(--foreground-muted) mt-1">
                    Recent transactions on this account align with your spending baseline.
                  </p>
                </div>
              ) : (
                <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                  {anomalies.map((anom) => (
                    <div
                      key={anom.id}
                      className="p-3.5 rounded-xl border border-(--border) bg-(--surface-muted) flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-(--primary) text-(--on-primary)">
                            {anom.anomaly_type.replace('_', ' ')}
                          </span>
                          <span className="text-[11px] text-(--foreground-muted)">
                            {anom.transactions?.transaction_date}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-foreground">
                          {anom.transactions?.counterparty || anom.transactions?.description}
                        </p>
                        <p className="text-xs text-(--foreground-muted) leading-relaxed">
                          {anom.explanation}
                        </p>
                      </div>

                      <button
                        onClick={() => handleDismissAnomaly(anom.transactions?.id)}
                        title="Dismiss anomaly"
                        aria-label="Dismiss anomaly"
                        className="p-1 text-(--foreground-muted) hover:text-foreground rounded-lg transition"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* ROW 3: Selected Account Insights */}
          <section className="rounded-2xl border border-(--border) bg-(--surface) p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-(--border) pb-4">
              <div>
                <span className="panel-kicker">Selected Account Liquidity</span>
                <h2 className="text-lg font-bold text-foreground mt-1">
                  {selectedAccount ? `${selectedAccount.name} Insights` : 'Account Insights'}
                </h2>
              </div>

              {selectedAccount && (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-(--surface-muted) border border-(--border) text-xs">
                  <Landmark className="w-3.5 h-3.5 text-(--accent)" />
                  <span className="font-bold text-foreground">
                    {selectedAccount.bank_name} · {selectedAccount.name}{' '}
                    {selectedAccount.account_last4 ? `•••• ${selectedAccount.account_last4}` : ''}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                      selectedAccount.status === 'connected'
                        ? 'bg-(--primary) text-(--on-primary)'
                        : selectedAccount.status === 'needs_review' || selectedAccount.status === 'failed'
                        ? 'bg-[#c44d58] text-white'
                        : 'bg-(--border) text-foreground'
                    }`}
                  >
                    {selectedAccount.status}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-6 min-w-0 flex flex-col h-72">
                <h3 className="panel-kicker mb-3 shrink-0">Selected Account Balance Trajectory</h3>
                <div className="flex-1 min-h-0 w-full">
                  {accountInsights.balanceTrends.length === 0 || accountInsights.accountNames.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center rounded-xl border border-dashed border-(--border) bg-(--surface-muted)/50 p-4">
                      <p className="text-xs text-(--foreground-muted)">
                        Balance trajectory will appear after statement or bank sync data is available.
                      </p>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={accountInsights.balanceTrends}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => `R${(Number(v) / 1000).toFixed(0)}k`}
                          tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(v) => formatZAR(v)}
                          contentStyle={{
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--border)',
                            borderRadius: '0.75rem',
                          }}
                        />
                        {accountInsights.accountNames.map((series, idx) => (
                          <Line
                            key={series.id}
                            type="monotone"
                            dataKey={series.id}
                            name={series.name}
                            stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
                            strokeWidth={2.5}
                            dot={{ r: 3 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="lg:col-span-6 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                  <h3 className="text-xs font-extrabold text-(--accent) flex items-center gap-1.5 mb-3">
                    <ArrowDownRight className="w-4 h-4" /> Largest Account Inflows
                  </h3>
                  {accountInsights.largestInflows.length === 0 ? (
                    <p className="text-xs text-(--foreground-muted)">No inflows in this period.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {accountInsights.largestInflows.map((tx) => (
                        <div key={tx.id} className="flex items-center justify-between text-xs">
                          <div className="truncate pr-2">
                            <p className="font-bold text-foreground truncate">
                              {tx.counterparty || tx.description}
                            </p>
                            <p className="text-[10px] text-(--foreground-muted)">{tx.transaction_date}</p>
                          </div>
                          <span className="font-extrabold text-(--accent) tabular-nums shrink-0">
                            +{formatZAR(tx.absAmt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                  <h3 className="text-xs font-extrabold text-[#c44d58] flex items-center gap-1.5 mb-3">
                    <ArrowUpRight className="w-4 h-4" /> Largest Account Outflows
                  </h3>
                  {accountInsights.largestOutflows.length === 0 ? (
                    <p className="text-xs text-(--foreground-muted)">No outflows in this period.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {accountInsights.largestOutflows.map((tx) => (
                        <div key={tx.id} className="flex items-center justify-between text-xs">
                          <div className="truncate pr-2">
                            <p className="font-bold text-foreground truncate">
                              {tx.counterparty || tx.description}
                            </p>
                            <p className="text-[10px] text-(--foreground-muted)">{tx.transaction_date}</p>
                          </div>
                          <span className="font-extrabold text-[#c44d58] tabular-nums shrink-0">
                            -{formatZAR(tx.absAmt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* ROW 4: All Bank Accounts Summary */}
          <section
            aria-label="All bank accounts summary"
            className="rounded-2xl border border-(--border) bg-(--surface) p-6 space-y-6"
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-(--border) pb-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-(--surface-muted) text-(--primary)">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <span className="panel-kicker">Portfolio Roll-Up</span>
                  <h2 className="text-lg font-bold text-foreground mt-0.5">
                    All Bank Accounts Summary
                  </h2>
                  <p className="text-xs text-(--foreground-muted)">
                    Combined view across {allAccountsSummary.accountCount} account
                    {allAccountsSummary.accountCount === 1 ? '' : 's'} ({allAccountsSummary.period.start} to{' '}
                    {allAccountsSummary.period.end})
                  </p>
                </div>
              </div>

              <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-(--surface-muted) text-foreground border border-(--border)">
                {allAccountsSummary.totalAnomalies} Portfolio Anomalies
              </span>
            </div>

            {/* Portfolio KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                <span className="panel-kicker">Combined Current Balance</span>
                <p className="text-lg font-extrabold text-foreground mt-1 tabular-nums">
                  {formatZAR(allAccountsSummary.totalBalance)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  Latest reported balances; statement dates may differ.
                </p>
              </div>
              <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                <span className="panel-kicker">Total Income</span>
                <p className="text-lg font-extrabold text-(--accent) mt-1 tabular-nums">
                  +{formatZAR(allAccountsSummary.totalIncome)}
                </p>
              </div>
              <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                <span className="panel-kicker">Total Spending</span>
                <p className="text-lg font-extrabold text-[#c44d58] mt-1 tabular-nums">
                  -{formatZAR(allAccountsSummary.totalSpending)}
                </p>
              </div>
              <div className="rounded-xl p-4 bg-(--surface-muted) border border-(--border)">
                <span className="panel-kicker">Combined Net</span>
                <p
                  className={`text-lg font-extrabold mt-1 tabular-nums ${
                    allAccountsSummary.netCashFlow >= 0 ? 'text-(--primary)' : 'text-[#c44d58]'
                  }`}
                >
                  {allAccountsSummary.netCashFlow >= 0 ? '+' : ''}
                  {formatZAR(allAccountsSummary.netCashFlow)}
                </p>
                <p className="text-[11px] text-(--foreground-muted) mt-0.5">
                  Savings rate: {allAccountsSummary.savingsRatePct}%
                </p>
              </div>
            </div>

            {/* Multi-Account Balance Comparison + Per-Account Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 min-w-0 flex flex-col h-72">
                <h3 className="panel-kicker mb-1 shrink-0">All Accounts Balance History</h3>
                <p className="text-[11px] text-(--foreground-muted) mb-3">
                  Monthly balance observations across all statement history; gaps mean no recorded balance.
                </p>
                <div className="flex-1 min-h-0 w-full">
                  {allAccountsSummary.balanceTrends.length === 0 ||
                  allAccountsSummary.accountNames.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center rounded-xl border border-dashed border-(--border) bg-(--surface-muted)/50 p-4">
                      <p className="text-xs text-(--foreground-muted)">
                        Connect or import statements across your accounts to compare balance trends.
                      </p>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={allAccountsSummary.balanceTrends}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                        <XAxis
                          dataKey="month"
                          tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
                          tickFormatter={(v) => `R${(Number(v) / 1000).toFixed(0)}k`}
                          tick={{ fontSize: 11, fill: 'var(--foreground-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          formatter={(v) => formatZAR(v)}
                          contentStyle={{
                            backgroundColor: 'var(--surface)',
                            borderColor: 'var(--border)',
                            borderRadius: '0.75rem',
                          }}
                        />
                        {allAccountsSummary.accountNames.map((series, idx) => (
                          <Line
                            key={series.id}
                            type="monotone"
                            dataKey={series.id}
                            name={series.name}
                            stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
                            strokeWidth={2.5}
                            connectNulls={false}
                            dot={{ r: 2.5 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="lg:col-span-7 min-w-0 space-y-3">
                <h3 className="panel-kicker">Per-Account Breakdown</h3>
                {allAccountsSummary.accounts.length === 0 ? (
                  <p className="text-xs text-(--foreground-muted)">No bank accounts found.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {allAccountsSummary.accounts.map((acc) => {
                      const isSelected = acc.id === selectedAccount?.id;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          onClick={() => handleSelectAccount(acc.id)}
                          className={`text-left p-4 rounded-xl border transition ${
                            isSelected
                              ? 'border-(--primary) bg-(--surface-muted) ring-1 ring-(--primary)'
                              : 'border-(--border) bg-(--surface-muted)/60 hover:border-(--accent)'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs font-extrabold text-foreground truncate">
                                {acc.bank_name} · {acc.name}
                              </p>
                              <p className="text-[11px] text-(--foreground-muted)">
                                {acc.account_last4 ? `•••• ${acc.account_last4} · ` : ''}
                                {acc.balanceSharePct}% of total balance
                              </p>
                            </div>
                            <span className="text-xs font-extrabold text-foreground tabular-nums shrink-0">
                              {formatZAR(acc.balance)}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 mt-3 pt-2.5 border-t border-(--border) text-[11px]">
                            <div>
                              <span className="text-(--foreground-muted) block">Inflow</span>
                              <span className="font-bold text-(--accent) tabular-nums">
                                +{formatZAR(acc.periodIncome)}
                              </span>
                            </div>
                            <div>
                              <span className="text-(--foreground-muted) block">Outflow</span>
                              <span className="font-bold text-[#c44d58] tabular-nums">
                                -{formatZAR(acc.periodSpending)}
                              </span>
                            </div>
                            <div>
                              <span className="text-(--foreground-muted) block">Top Spend</span>
                              <span className="font-bold text-foreground truncate block">
                                {acc.topCategory || '—'}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
