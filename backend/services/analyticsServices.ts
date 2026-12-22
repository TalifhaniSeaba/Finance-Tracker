import { Response } from 'express';
import PDFDocument from 'pdfkit';
import { supabase } from '../src/config/supabase';

const loadGenAiModule = () => import('@google/genai');
let genAiModulePromise: ReturnType<typeof loadGenAiModule> | null = null;
const getGenAiModule = () => {
  if (!genAiModulePromise) {
    genAiModulePromise = loadGenAiModule();
  }
  return genAiModulePromise;
};

const getHttpErrorStatus = (err: unknown): number | undefined => {
  if (typeof err !== 'object' || err === null) return undefined;
  const status = 'status' in err ? err.status : undefined;
  if (typeof status === 'number' && Number.isInteger(status)) return status;
  const statusCode = 'statusCode' in err ? err.statusCode : undefined;
  return typeof statusCode === 'number' && Number.isInteger(statusCode) ? statusCode : undefined;
};

const PREFERRED_GEMINI_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
] as const;

let geminiModelCandidatesCache: { models: string[]; expiresAt: number } | null = null;
let geminiModelDiscoveryPromise: Promise<string[]> | null = null;
const unavailableGeminiModels = new Set<string>();

const normalizeGeminiModelName = (name: string): string =>
  name.replace(/^models\//, '').replace(/^tunedModels\/[^/]+\//, '');

const getGeminiVersionScore = (name: string): number => {
  const match = /gemini-(\d+)(?:\.(\d+))?-flash/.exec(name);
  if (!match) return 0;
  return Number(match[1]) * 100 + Number(match[2] || 0);
};

export const selectGeminiModelCandidates = (availableModels: string[]): string[] => {
  const configured = process.env.GEMINI_MODEL_CANDIDATES
    ?.split(',')
    .map((model) => normalizeGeminiModelName(model.trim()))
    .filter(Boolean);
  if (configured?.length) return configured;

  const configuredModel = process.env.GEMINI_MODEL;
  if (configuredModel) return [normalizeGeminiModelName(configuredModel)];

  const available = new Set(availableModels.map(normalizeGeminiModelName));
  const preferred = available.size
    ? PREFERRED_GEMINI_MODELS.filter((model) => available.has(model))
    : [...PREFERRED_GEMINI_MODELS];
  const dynamic = [...available]
    .filter((model) => /gemini-.*flash/.test(model))
    .sort((a, b) => getGeminiVersionScore(b) - getGeminiVersionScore(a) || b.localeCompare(a));

  const candidates = [...new Set([...preferred, ...dynamic])];
  return candidates.length ? candidates : [...PREFERRED_GEMINI_MODELS];
};

const discoverGeminiModelCandidates = async (
  ai: InstanceType<Awaited<ReturnType<typeof getGenAiModule>>['GoogleGenAI']>
): Promise<string[]> => {
  try {
    const pager = await ai.models.list({ config: { pageSize: 100, queryBase: true } });
    const availableModels: string[] = [];
    for await (const model of pager) {
      if (!model.name) continue;
      if (
        model.supportedActions &&
        !model.supportedActions.some((action) => action.toLowerCase() === 'generatecontent')
      ) {
        continue;
      }
      availableModels.push(normalizeGeminiModelName(model.name));
    }
    const candidates = selectGeminiModelCandidates(availableModels);
    if (candidates.length) return candidates;
  } catch (err) {
    console.warn(
      'Unable to discover Gemini models; using configured or known fallback candidates.',
      err instanceof Error ? err.message : err
    );
  }

  return selectGeminiModelCandidates([]);
};

const getGeminiModelCandidates = async (
  ai: InstanceType<Awaited<ReturnType<typeof getGenAiModule>>['GoogleGenAI']>
): Promise<string[]> => {
  if (
    geminiModelCandidatesCache &&
    geminiModelCandidatesCache.expiresAt > Date.now()
  ) {
    return geminiModelCandidatesCache.models.filter((model) => !unavailableGeminiModels.has(model));
  }

  if (!geminiModelDiscoveryPromise) {
    geminiModelDiscoveryPromise = discoverGeminiModelCandidates(ai).finally(() => {
      geminiModelDiscoveryPromise = null;
    });
  }

  const models = await geminiModelDiscoveryPromise;
  geminiModelCandidatesCache = { models, expiresAt: Date.now() + 6 * 60 * 60 * 1000 };
  return models.filter((model) => !unavailableGeminiModels.has(model));
};

export const prewarmGeminiModel = async (): Promise<string | null> => {
  if (!process.env.GEMINI_API_KEY) return null;

  try {
    const { GoogleGenAI } = await getGenAiModule();
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const candidates = await getGeminiModelCandidates(ai);
    const model = candidates[0] ?? null;
    if (model) console.info(`Gemini model selected: ${model}`);
    return model;
  } catch (err) {
    console.warn(
      'Gemini model prewarming failed; model selection will retry when analytics is requested.',
      err instanceof Error ? err.message : err
    );
    return null;
  }
};

const formatUtcDate = (d: Date): string => d.toISOString().split('T')[0];

const parseUtcDate = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
};


export type AnalyticsRange = '7d' | '30d' | '1m' | '3m';

export interface AnalyticsQuery {
  range?: AnalyticsRange;
  accountId?: string;
  months?: number;
}

export interface CategoryBreakdownItem {
  category: string;
  amount: number;
  sharePct: number;
  momChangePct: number | null;
}

export interface BucketItem {
  name: 'Needs' | 'Wants' | 'Savings';
  value: number;
  targetPct: number;
}

export interface MonthlyTrendItem {
  month: string;
  income: number;
  spending: number;
  netSavings: number;
}

export interface AnomalyItem {
  id: string;
  anomaly_type: 'large_expense' | 'new_subscription' | 'subscription_increase' | 'unusual_frequency';
  severity: number;
  score: number | null;
  explanation: string | null;
  detected_at: string;
  transactions: {
    id: string;
    account_id?: string;
    transaction_date: string;
    description: string;
    counterparty: string | null;
    amount: number;
    category: string | null;
  } | null;
}

export interface AccountProfileSummary {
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

export interface AccountSummaryRow extends AccountProfileSummary {
  balanceSharePct: number;
  periodIncome: number;
  periodSpending: number;
  periodNet: number;
  transactionCount: number;
  topCategory: string | null;
  latestTransactionDate: string | null;
}

export interface AllAccountsSummary {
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

export interface AiReportData {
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
  cached?: boolean;
  generatedAt?: string;
}

export interface FullAnalyticsPayload {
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
    largestInflows: Array<Record<string, unknown>>;
    largestOutflows: Array<Record<string, unknown>>;
    accounts: AccountProfileSummary[];
  };
  anomalies: AnomalyItem[];
  allAccountsSummary: AllAccountsSummary;
}


const NEEDS_CATEGORIES = new Set([
  'housing', 'rent', 'mortgage', 'groceries', 'utilities', 'electricity',
  'water', 'healthcare', 'medical', 'insurance', 'transport', 'fuel', 'debt',
]);

const classifyBucket = (category: string | null, txType: string): 'Needs' | 'Wants' | 'Savings' => {
  const norm = (category || '').toLowerCase();
  if (txType === 'transfer' || norm === 'savings' || norm === 'investments') return 'Savings';
  if (NEEDS_CATEGORIES.has(norm)) return 'Needs';
  return 'Wants';
};

const normalizeMerchant = (tx: { counterparty?: string | null; description?: string | null }): string => {
  const raw = (tx.counterparty || tx.description || '').toLowerCase();
  return raw.replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
};

const median = (arr: number[]): number => {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

interface RawTxRow {
  id: string;
  account_id: string;
  transaction_date: string;
  description: string;
  counterparty: string | null;
  amount: number | string;
  balance_after: number | string | null;
  transaction_type: string;
  category: string | null;
  currency: string | null;
}

function computeDateWindow(range: AnalyticsRange, latestTxDateStr: string | null) {
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayStr = formatUtcDate(todayUtc);

  const latestParsed = latestTxDateStr ? parseUtcDate(latestTxDateStr) : null;
  const anchoredToLatestTx = Boolean(latestParsed && latestTxDateStr && latestTxDateStr < todayStr);
  const anchor = anchoredToLatestTx && latestParsed ? latestParsed : todayUtc;

  const y = anchor.getUTCFullYear();
  const m = anchor.getUTCMonth();

  let start: Date;
  let end: Date;
  let prevStart: Date;
  let prevEnd: Date;
  let bucketBy: 'day' | 'month' = 'day';

  if (range === '7d') {
    end = anchor;
    start = new Date(anchor);
    start.setUTCDate(start.getUTCDate() - 6);
    prevEnd = new Date(start);
    prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
    prevStart = new Date(prevEnd);
    prevStart.setUTCDate(prevStart.getUTCDate() - 6);
  } else if (range === '30d') {
    end = anchor;
    start = new Date(anchor);
    start.setUTCDate(start.getUTCDate() - 29);
    prevEnd = new Date(start);
    prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
    prevStart = new Date(prevEnd);
    prevStart.setUTCDate(prevStart.getUTCDate() - 29);
  } else if (range === '1m') {
    start = new Date(Date.UTC(y, m, 1));
    end = new Date(Date.UTC(y, m + 1, 0));
    prevStart = new Date(Date.UTC(y, m - 1, 1));
    prevEnd = new Date(Date.UTC(y, m, 0));
  } else {
    // 3m
    start = new Date(Date.UTC(y, m - 2, 1));
    end = new Date(Date.UTC(y, m + 1, 0));
    prevStart = new Date(Date.UTC(y, m - 5, 1));
    prevEnd = new Date(Date.UTC(y, m - 2, 0));
    bucketBy = 'month';
  }

  return {
    startStr: formatUtcDate(start),
    endStr: formatUtcDate(end),
    prevStartStr: formatUtcDate(prevStart),
    prevEndStr: formatUtcDate(prevEnd),
    bucketBy,
    anchoredToLatestTx,
    anchorDate: anchor,
  };
}

// --- 1. Anomaly Detection & Sync ---
export const detectAndSyncAnomalies = async (
  userId: string,
  accountId?: string,
  anchorDate?: Date
): Promise<{ selectedAnomalies: AnomalyItem[]; allAnomaliesCount: number }> => {
  const refDate = anchorDate ? new Date(anchorDate) : new Date();
  const since = new Date(refDate);
  since.setUTCDate(since.getUTCDate() - 180);

  const [{ data: txs, error: txError }, { data: dismissed }, { data: existing, error: existingErr }] = await Promise.all([
    supabase
      .from('transactions')
      .select('id, account_id, transaction_date, description, counterparty, amount, category, transaction_type')
      .eq('user_id', userId)
      .eq('transaction_type', 'expense')
      .gte('transaction_date', formatUtcDate(since))
      .lte('transaction_date', formatUtcDate(refDate))
      .order('transaction_date', { ascending: false }),
    supabase.from('dismissed_anomalies').select('transaction_id').eq('user_id', userId),
    supabase.from('anomalies').select('transaction_id, anomaly_type').eq('user_id', userId),
  ]);

  if (txError || !txs?.length) {
    return { selectedAnomalies: [], allAnomaliesCount: 0 };
  }

  const dismissedSet = new Set((dismissed || []).map((d) => d.transaction_id));
  const existingKeys = new Set((existing || []).map((e) => `${e.transaction_id}:${e.anomaly_type}`));

  const byCategory: Record<string, number[]> = {};
  const byMerchant: Record<string, Array<(typeof txs)[number] & { absAmt: number }>> = {};

  for (const tx of txs) {
    const absAmt = Math.abs(Number(tx.amount));
    const cat = tx.category || 'Uncategorized';
    byCategory[cat] = byCategory[cat] || [];
    byCategory[cat].push(absAmt);

    const merch = normalizeMerchant(tx);
    if (merch) {
      byMerchant[merch] = byMerchant[merch] || [];
      byMerchant[merch].push({ ...tx, absAmt });
    }
  }

  const thirtyDaysAgo = new Date(refDate);
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);
  const newAnomalies: Array<Record<string, unknown>> = [];
  const fallbackAnomalies: AnomalyItem[] = [];

  for (const tx of txs) {
    if (dismissedSet.has(tx.id)) continue;
    const txDate = parseUtcDate(tx.transaction_date) ?? new Date(tx.transaction_date);
    if (txDate < thirtyDaysAgo) continue;

    const absAmt = Math.abs(Number(tx.amount));
    const cat = tx.category || 'Uncategorized';
    const catAmounts = byCategory[cat] || [];

    
    if (catAmounts.length >= 5 && absAmt >= 500) {
      const med = median(catAmounts);
      const mad = median(catAmounts.map((v) => Math.abs(v - med))) || med * 0.25;
      const modZ = (0.6745 * (absAmt - med)) / mad;

      if (modZ > 3.5) {
        const severity = Math.min(1, Number((modZ / 6).toFixed(2)));
        const score = Number(modZ.toFixed(2));
        const explanation = `R${absAmt.toFixed(2)} in ${cat} is ${(absAmt / (med || 1)).toFixed(1)}x your typical spend (R${med.toFixed(0)}).`;
        fallbackAnomalies.push({
          id: `${tx.id}:large_expense`,
          anomaly_type: 'large_expense',
          severity,
          score,
          explanation,
          detected_at: new Date().toISOString(),
          transactions: {
            id: tx.id,
            account_id: tx.account_id,
            transaction_date: tx.transaction_date,
            description: tx.description,
            counterparty: tx.counterparty,
            amount: Number(tx.amount),
            category: tx.category,
          },
        });
        if (!existingKeys.has(`${tx.id}:large_expense`)) {
          newAnomalies.push({
            user_id: userId,
            transaction_id: tx.id,
            anomaly_type: 'large_expense',
            severity,
            score,
            explanation,
          });
        }
      }
    }

    
    const merch = normalizeMerchant(tx);
    const history = byMerchant[merch] || [];
    if (history.length >= 2) {
      const priorAmounts = history.filter((h) => h.id !== tx.id).map((h) => h.absAmt);
      const priorMed = median(priorAmounts);
      if (priorMed > 0 && absAmt > priorMed * 1.12 && absAmt - priorMed >= 30) {
        const score = Number(((absAmt - priorMed) / priorMed).toFixed(2));
        const explanation = `${tx.counterparty || tx.description} jumped from R${priorMed.toFixed(2)} to R${absAmt.toFixed(2)}.`;
        fallbackAnomalies.push({
          id: `${tx.id}:subscription_increase`,
          anomaly_type: 'subscription_increase',
          severity: 0.72,
          score,
          explanation,
          detected_at: new Date().toISOString(),
          transactions: {
            id: tx.id,
            account_id: tx.account_id,
            transaction_date: tx.transaction_date,
            description: tx.description,
            counterparty: tx.counterparty,
            amount: Number(tx.amount),
            category: tx.category,
          },
        });
        if (!existingKeys.has(`${tx.id}:subscription_increase`)) {
          newAnomalies.push({
            user_id: userId,
            transaction_id: tx.id,
            anomaly_type: 'subscription_increase',
            severity: 0.72,
            score,
            explanation,
          });
        }
      }
    } else if (
      history.length === 1 &&
      ['subscriptions', 'software', 'entertainment', 'utilities'].includes(cat.toLowerCase())
    ) {
      const explanation = `First-time recurring charge detected from ${tx.counterparty || tx.description} (R${absAmt.toFixed(2)}).`;
      fallbackAnomalies.push({
        id: `${tx.id}:new_subscription`,
        anomaly_type: 'new_subscription',
        severity: 0.55,
        score: 0.55,
        explanation,
        detected_at: new Date().toISOString(),
        transactions: {
          id: tx.id,
          account_id: tx.account_id,
          transaction_date: tx.transaction_date,
          description: tx.description,
          counterparty: tx.counterparty,
          amount: Number(tx.amount),
          category: tx.category,
        },
      });
      if (!existingKeys.has(`${tx.id}:new_subscription`)) {
        newAnomalies.push({
          user_id: userId,
          transaction_id: tx.id,
          anomaly_type: 'new_subscription',
          severity: 0.55,
          score: 0.55,
          explanation,
        });
      }
    }
  }

  let allActive: AnomalyItem[] = fallbackAnomalies.sort((a, b) => b.severity - a.severity);

  if (!existingErr) {
    if (newAnomalies.length > 0) {
      await supabase.from('anomalies').insert(newAnomalies);
    }

    const { data: active, error: activeErr } = await supabase
      .from('anomalies')
      .select(`
        id, anomaly_type, severity, score, explanation, detected_at,
        transactions (id, account_id, transaction_date, description, counterparty, amount, category)
      `)
      .eq('user_id', userId)
      .order('severity', { ascending: false })
      .limit(30);

    if (!activeErr && active) {
      allActive = (active as unknown as AnomalyItem[]).filter(
        (a) => a.transactions && !dismissedSet.has(a.transactions.id)
      );
    }
  }

  const selectedAnomalies = (
    accountId ? allActive.filter((a) => a.transactions?.account_id === accountId) : allActive
  ).slice(0, 10);

  return { selectedAnomalies, allAnomaliesCount: allActive.length };
};

// --- 2. Core Analytics Aggregator ---
export const getAnalyticsPayload = async (
  userId: string,
  { range = '30d', accountId }: AnalyticsQuery
): Promise<FullAnalyticsPayload> => {
  const [{ data: rawAccounts, error: accErr }, { data: connections }] = await Promise.all([
    supabase
      .from('bank_accounts')
      .select('id, connection_id, name, account_type, account_last4, currency, balance, status, last_synced_at, metadata')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('bank_connections')
      .select('id, bank_name, connection_method, status, last_synced_at')
      .eq('user_id', userId),
  ]);

  if (accErr) throw new Error(accErr.message);

  const connMap = Object.fromEntries((connections || []).map((c) => [c.id, c]));
  const accountProfiles: AccountProfileSummary[] = (rawAccounts || []).map((acc) => {
    const metadata = (acc.metadata ?? {}) as Record<string, unknown>;
    const conn = acc.connection_id ? connMap[acc.connection_id] : undefined;
    const source = metadata.source === 'statement' ? 'statement' : 'banklink';
    return {
      id: acc.id,
      name: acc.name,
      bank_name: conn?.bank_name || String(metadata.bank || 'Manual / Statement'),
      account_type: acc.account_type || 'bank_account',
      account_last4: acc.account_last4 ?? null,
      currency: acc.currency || 'ZAR',
      balance: Number(acc.balance || 0),
      status: acc.status === 'connected' ? 'connected' : source === 'statement' ? 'statement_ready' : acc.status,
      connection_method: conn?.connection_method || source,
      last_synced_at: acc.last_synced_at ?? null,
      balance_as_of: typeof metadata.balance_as_of === 'string' ? metadata.balance_as_of : null,
    };
  });

  const selectedAccount =
    (accountId ? accountProfiles.find((a) => a.id === accountId) : undefined) ??
    accountProfiles[0] ??
    null;

const { data: allTxRows, error: txErr } = await supabase
    .from('transactions')
    .select('id, account_id, transaction_date, description, counterparty, amount, balance_after, transaction_type, category, currency')
    .eq('user_id', userId)
    .order('transaction_date', { ascending: true });

  if (txErr) throw new Error(txErr.message);

  const txs = (allTxRows || []) as RawTxRow[];
  const selectedTxs = selectedAccount ? txs.filter((t) => t.account_id === selectedAccount.id) : txs;

  const latestSelectedTxDate = selectedTxs.length ? selectedTxs[selectedTxs.length - 1].transaction_date : null;
  const latestAllTxDate = txs.length ? txs[txs.length - 1].transaction_date : null;

  const selectedWin = computeDateWindow(range, latestSelectedTxDate);
  const allWin = computeDateWindow(range, latestAllTxDate);

  
  const selectedInRange = selectedTxs.filter(
    (tx) => tx.transaction_date >= selectedWin.startStr && tx.transaction_date <= selectedWin.endStr
  );
  const distinctMonths = new Set(selectedInRange.map((t) => t.transaction_date.slice(0, 7)));
  const effectiveBucketBy = selectedWin.bucketBy === 'month' && distinctMonths.size <= 1 ? 'day' : selectedWin.bucketBy;

  const trendMap: Record<string, MonthlyTrendItem> = {};
  const currentCatTotals: Record<string, number> = {};
  const prevCatTotals: Record<string, number> = {};
  const bucketTotals = { Needs: 0, Wants: 0, Savings: 0 };
  const selectedBalanceSeries: Record<string, number> = {};
  const inflows: Array<Record<string, unknown> & { absAmt: number }> = [];
  const outflows: Array<Record<string, unknown> & { absAmt: number }> = [];

  let selectedIncome = 0;
  let selectedSpending = 0;
  let lastKnownSelectedBalance: number | null = null;

  for (const tx of selectedTxs) {
    const absAmt = Math.abs(Number(tx.amount));
    if (tx.transaction_date < selectedWin.startStr && tx.balance_after !== null) {
      lastKnownSelectedBalance = Number(tx.balance_after);
    }

    const inRange = tx.transaction_date >= selectedWin.startStr && tx.transaction_date <= selectedWin.endStr;
    const inPrevRange = tx.transaction_date >= selectedWin.prevStartStr && tx.transaction_date <= selectedWin.prevEndStr;

    if (inRange) {
      const bucketKey = effectiveBucketBy === 'day' ? tx.transaction_date : tx.transaction_date.slice(0, 7);
      trendMap[bucketKey] = trendMap[bucketKey] || { month: bucketKey, income: 0, spending: 0, netSavings: 0 };

      if (tx.balance_after !== null) {
        selectedBalanceSeries[bucketKey] = Number(tx.balance_after);
      }

      if (tx.transaction_type === 'income') {
        selectedIncome += absAmt;
        trendMap[bucketKey].income += absAmt;
        inflows.push({ ...tx, absAmt });
      } else if (tx.transaction_type === 'expense') {
        selectedSpending += absAmt;
        trendMap[bucketKey].spending += absAmt;
        outflows.push({ ...tx, absAmt });

        const cat = tx.category || 'Uncategorized';
        currentCatTotals[cat] = (currentCatTotals[cat] || 0) + absAmt;
        const bucket = classifyBucket(cat, tx.transaction_type);
        bucketTotals[bucket] += absAmt;
      } else if (classifyBucket(tx.category, tx.transaction_type) === 'Savings') {
        bucketTotals.Savings += absAmt;
      }
      trendMap[bucketKey].netSavings = trendMap[bucketKey].income - trendMap[bucketKey].spending;
    } else if (inPrevRange && tx.transaction_type === 'expense') {
      const cat = tx.category || 'Uncategorized';
      prevCatTotals[cat] = (prevCatTotals[cat] || 0) + absAmt;
    }
  }

  const totalCurrentSpend = Object.values(currentCatTotals).reduce((a, b) => a + b, 0);
  const categoryBreakdown: CategoryBreakdownItem[] = Object.entries(currentCatTotals)
    .map(([category, amount]) => {
      const prev = prevCatTotals[category] || 0;
      const momChangePct = prev > 0 ? Number((((amount - prev) / prev) * 100).toFixed(1)) : null;
      return {
        category,
        amount: Number(amount.toFixed(2)),
        sharePct: totalCurrentSpend > 0 ? Number(((amount / totalCurrentSpend) * 100).toFixed(1)) : 0,
        momChangePct,
      };
    })
    .sort((a, b) => b.amount - a.amount);

  const sortedTrendKeys = Object.keys(trendMap).sort();
  let runningSelectedBal = lastKnownSelectedBalance ?? selectedAccount?.balance ?? 0;
  const selectedBalanceTrends = sortedTrendKeys.map((key) => {
    if (selectedBalanceSeries[key] !== undefined) {
      runningSelectedBal = selectedBalanceSeries[key];
    }
    const row: Record<string, string | number> = { month: key };
    if (selectedAccount) {
      row[selectedAccount.id] = Number(runningSelectedBal.toFixed(2));
    }
    return row;
  });

  //All Bank Accounts Summary
  const totalBalance = accountProfiles.reduce((sum, a) => sum + a.balance, 0);
  let allIncome = 0;
  let allSpending = 0;
  const perAccountMetrics: Record<
    string,
    {
      income: number;
      spending: number;
      txCount: number;
      cats: Record<string, number>;
      latestTxDate: string | null;
    }
  > = {};

  for (const acc of accountProfiles) {
    perAccountMetrics[acc.id] = {
      income: 0,
      spending: 0,
      txCount: 0,
      cats: {},
      latestTxDate: null,
    };
  }

  const portfolioBalanceByMonth: Record<string, Record<string, string | number>> = {};
  for (const tx of txs) {
    const m = perAccountMetrics[tx.account_id];
    if (!m) continue;
    if (!m.latestTxDate || tx.transaction_date > m.latestTxDate) {
      m.latestTxDate = tx.transaction_date;
    }
    if (tx.balance_after !== null) {
      const month = tx.transaction_date.slice(0, 7);
      portfolioBalanceByMonth[month] = portfolioBalanceByMonth[month] || { month };
      portfolioBalanceByMonth[month][tx.account_id] = Number(tx.balance_after);
    }

    if (tx.transaction_date >= allWin.startStr && tx.transaction_date <= allWin.endStr) {
      const absAmt = Math.abs(Number(tx.amount));
      m.txCount += 1;

      if (tx.transaction_type === 'income') {
        m.income += absAmt;
        allIncome += absAmt;
      } else if (tx.transaction_type === 'expense') {
        m.spending += absAmt;
        allSpending += absAmt;
        const cat = tx.category || 'Uncategorized';
        m.cats[cat] = (m.cats[cat] || 0) + absAmt;
      }
    }
  }

  const observedMonths = Object.keys(portfolioBalanceByMonth).sort();
  const allBalanceTrends: Array<Record<string, string | number>> = [];
  if (observedMonths.length > 0) {
    const firstObservedMonth = parseUtcDate(`${observedMonths[0]}-01`);
    const lastObservedMonth = parseUtcDate(`${observedMonths[observedMonths.length - 1]}-01`);
    if (!firstObservedMonth || !lastObservedMonth) {
      throw new Error('Unable to build portfolio balance history from invalid transaction dates.');
    }

    const monthCursor = new Date(firstObservedMonth);
    while (monthCursor <= lastObservedMonth) {
      const month = formatUtcDate(monthCursor).slice(0, 7);
      allBalanceTrends.push(portfolioBalanceByMonth[month] || { month });
      monthCursor.setUTCMonth(monthCursor.getUTCMonth() + 1);
    }
  }

  const { selectedAnomalies, allAnomaliesCount } = await detectAndSyncAnomalies(
    userId,
    selectedAccount?.id,
    selectedWin.anchorDate
  );

  const allAccountRows: AccountSummaryRow[] = accountProfiles.map((acc) => {
    const m = perAccountMetrics[acc.id];
    const topCatEntry = Object.entries(m.cats).sort((a, b) => b[1] - a[1])[0];
    return {
      ...acc,
      balanceSharePct: totalBalance > 0 ? Number(((acc.balance / totalBalance) * 100).toFixed(1)) : 0,
      periodIncome: Number(m.income.toFixed(2)),
      periodSpending: Number(m.spending.toFixed(2)),
      periodNet: Number((m.income - m.spending).toFixed(2)),
      transactionCount: m.txCount,
      topCategory: topCatEntry ? topCatEntry[0] : null,
      latestTransactionDate: m.latestTxDate,
    };
  });

  const selectedNet = selectedIncome - selectedSpending;
  const allNet = allIncome - allSpending;

  return {
    period: {
      start: selectedWin.startStr,
      end: selectedWin.endStr,
      range,
      months: range === '3m' ? 3 : 1,
      anchoredToLatestTx: selectedWin.anchoredToLatestTx,
    },
    selectedAccount,
    selectedSummary: {
      totalIncome: Number(selectedIncome.toFixed(2)),
      totalSpending: Number(selectedSpending.toFixed(2)),
      netCashFlow: Number(selectedNet.toFixed(2)),
      savingsRatePct: selectedIncome > 0 ? Number(((selectedNet / selectedIncome) * 100).toFixed(1)) : 0,
      transactionCount: selectedInRange.length,
    },
    spendingOverview: {
      totalSpend: Number(totalCurrentSpend.toFixed(2)),
      categoryBreakdown,
      needsWantsSavings: [
        { name: 'Needs', value: Number(bucketTotals.Needs.toFixed(2)), targetPct: 50 },
        { name: 'Wants', value: Number(bucketTotals.Wants.toFixed(2)), targetPct: 30 },
        { name: 'Savings', value: Number(bucketTotals.Savings.toFixed(2)), targetPct: 20 },
      ],
    },
    incomeSpendingTrend: sortedTrendKeys.map((k) => ({
      ...trendMap[k],
      income: Number(trendMap[k].income.toFixed(2)),
      spending: Number(trendMap[k].spending.toFixed(2)),
      netSavings: Number(trendMap[k].netSavings.toFixed(2)),
    })),
    accountInsights: {
      balanceTrends: selectedBalanceTrends,
      accountNames: selectedAccount
        ? [{ id: selectedAccount.id, name: selectedAccount.name }]
        : [],
      largestInflows: inflows.sort((a, b) => b.absAmt - a.absAmt).slice(0, 5),
      largestOutflows: outflows.sort((a, b) => b.absAmt - a.absAmt).slice(0, 5),
      accounts: accountProfiles,
    },
    anomalies: selectedAnomalies,
    allAccountsSummary: {
      period: { start: allWin.startStr, end: allWin.endStr, range },
      totalBalance: Number(totalBalance.toFixed(2)),
      totalIncome: Number(allIncome.toFixed(2)),
      totalSpending: Number(allSpending.toFixed(2)),
      netCashFlow: Number(allNet.toFixed(2)),
      savingsRatePct: allIncome > 0 ? Number(((allNet / allIncome) * 100).toFixed(1)) : 0,
      accountCount: accountProfiles.length,
      totalAnomalies: allAnomaliesCount,
      balanceTrends: allBalanceTrends,
      accountNames: accountProfiles.map((a) => ({
        id: a.id,
        name: `${a.bank_name} · ${a.name}${a.account_last4 ? ` (•••• ${a.account_last4})` : ''}`,
      })),
      accounts: allAccountRows,
    },
  };
};

// 3. AI Financial Advisor Agent 
export const generateFinancialInsights = async (
  userId: string,
  analyticsData: FullAnalyticsPayload,
  forceRefresh = false
): Promise<AiReportData> => {
  const accountKey = analyticsData.selectedAccount?.id ?? 'all';
  const periodKey = `${accountKey}_${analyticsData.period.range}_${analyticsData.period.start}_${analyticsData.period.end}`;

  if (!forceRefresh) {
    const { data: cached, error: cacheErr } = await supabase
      .from('ai_analytics_reports')
      .select('report_data, created_at')
      .eq('user_id', userId)
      .eq('period_key', periodKey)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!cacheErr && cached && Date.now() - new Date(cached.created_at).getTime() < 12 * 3600 * 1000) {
      return { ...(cached.report_data as AiReportData), cached: true, generatedAt: cached.created_at };
    }
  }

  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const { GoogleGenAI, Type } = await getGenAiModule();
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const prompt = `
You are an expert personal finance analyst for a South African user (currency: ZAR).
Analyze the SELECTED BANK ACCOUNT in depth while also considering the user's ALL-ACCOUNTS PORTFOLIO context.
Use the selected account period as the primary window. The portfolio summary includes its own period; if it differs, state that distinction and do not compare period totals as if they cover the same dates.
Treat the health score as a qualitative estimate grounded only in the supplied figures. Do not invent transaction history, and only estimate savings when supported by the supplied data.
In your executive summary, insights, and recommendations, explicitly reference:
- The selected bank account name, bank, current balance (ZAR), connection method, and balance runway/liquidity relative to spending.
- Specific ZAR figures, category percentages, Needs/Wants/Savings ratios, largest inflows/outflows, merchant names, and anomalies.
- How this account compares to or interacts with the user's other bank accounts (e.g., idle liquidity, fee optimization, savings allocation across accounts).

DATA SNAPSHOT:
${JSON.stringify(
  {
    period: analyticsData.period,
    selectedBankAccount: analyticsData.selectedAccount,
    selectedAccountSummary: analyticsData.selectedSummary,
    spendingOverview: analyticsData.spendingOverview,
    incomeSpendingTrend: analyticsData.incomeSpendingTrend,
    largestInflows: analyticsData.accountInsights.largestInflows.map((tx) => ({
      date: tx.transaction_date,
      merchant: tx.counterparty || tx.description,
      amountZar: tx.absAmt,
    })),
    largestOutflows: analyticsData.accountInsights.largestOutflows.map((tx) => ({
      date: tx.transaction_date,
      merchant: tx.counterparty || tx.description,
      amountZar: tx.absAmt,
      category: tx.category,
    })),
    anomalies: analyticsData.anomalies
      .filter(
        (a) =>
          a.transactions &&
          a.transactions.transaction_date >= analyticsData.period.start &&
          a.transactions.transaction_date <= analyticsData.period.end
      )
      .map((a) => ({
        type: a.anomaly_type,
        explanation: a.explanation,
        merchant: a.transactions?.counterparty || a.transactions?.description,
      })),
    allBankAccountsSummary: {
      period: analyticsData.allAccountsSummary.period,
      totalBalanceZar: analyticsData.allAccountsSummary.totalBalance,
      totalIncomeZar: analyticsData.allAccountsSummary.totalIncome,
      totalSpendingZar: analyticsData.allAccountsSummary.totalSpending,
      netCashFlowZar: analyticsData.allAccountsSummary.netCashFlow,
      savingsRatePct: analyticsData.allAccountsSummary.savingsRatePct,
      accounts: analyticsData.allAccountsSummary.accounts.map((a) => ({
        name: a.name,
        bank: a.bank_name,
        balanceZar: a.balance,
        balanceSharePct: a.balanceSharePct,
        periodIncomeZar: a.periodIncome,
        periodSpendingZar: a.periodSpending,
        topCategory: a.topCategory,
        status: a.status,
      })),
    },
  },
  null,
  2
)}
`;

  const config = {
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        healthScore: { type: Type.INTEGER },
        executiveSummary: { type: Type.STRING },
        insights: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
              sentiment: { type: Type.STRING, enum: ['positive', 'warning', 'critical'] },
            },
            required: ['title', 'detail', 'sentiment'],
          },
        },
        recommendations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              action: { type: Type.STRING },
              estimatedMonthlySavingsZar: { type: Type.NUMBER },
              priority: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            },
            required: ['action', 'estimatedMonthlySavingsZar', 'priority'],
          },
        },
      },
      required: ['healthScore', 'executiveSummary', 'insights', 'recommendations'],
    },
  };

  const modelCandidates = await getGeminiModelCandidates(ai);
  let response:
    | Awaited<ReturnType<typeof ai.models.generateContent>>
    | undefined;
  let lastError: unknown;

  for (const model of modelCandidates) {
    try {
      response = await ai.models.generateContent({ model, contents: prompt, config });
      console.info(`Gemini report generated with model: ${model}`);
      break;
    } catch (err) {
      lastError = err;
      const status = getHttpErrorStatus(err);
      if (![404, 429, 503].includes(status ?? 0)) throw err;
      unavailableGeminiModels.add(model);
      console.warn(`Gemini model ${model} is unavailable (${status ?? 'unknown'}); trying another model.`);
    }
  }

  if (!response) throw lastError ?? new Error('No available Gemini model could generate the report.');

  const reportData = JSON.parse(response.text || '{}') as AiReportData;

  const { error: insertWithAccountErr } = await supabase.from('ai_analytics_reports').insert({
    user_id: userId,
    account_id: analyticsData.selectedAccount?.id ?? null,
    period_key: periodKey,
    report_data: reportData,
  });

  if (insertWithAccountErr) {
    await supabase.from('ai_analytics_reports').insert({
      user_id: userId,
      period_key: periodKey,
      report_data: reportData,
    });
  }

  return { ...reportData, cached: false, generatedAt: new Date().toISOString() };
};

// --- 4. Dismiss Anomaly ---
export const dismissUserAnomaly = async (userId: string, transactionId: string): Promise<void> => {
  const { error: upsertErr } = await supabase.from('dismissed_anomalies').upsert(
    { user_id: userId, transaction_id: transactionId },
    { onConflict: 'user_id,transaction_id' }
  );

 
  if (upsertErr) {
    const { data: existing } = await supabase
      .from('dismissed_anomalies')
      .select('id')
      .eq('user_id', userId)
      .eq('transaction_id', transactionId)
      .maybeSingle();

    if (!existing) {
      await supabase.from('dismissed_anomalies').insert({
        user_id: userId,
        transaction_id: transactionId,
      });
    }
  }
};

export const streamAnalyticsPdf = (
  res: Response,
  analytics: FullAnalyticsPayload,
  aiReport: AiReportData | null
): void => {
  const doc = new PDFDocument({ margin: 45, size: 'A4' });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="financial-analytics-${analytics.period.end}.pdf"`
  );
  doc.pipe(res);

  
  doc.rect(0, 0, 595, 92).fill('#385d76');
  doc.fillColor('#ffffff').fontSize(20).text('Financial Intelligence Report', 45, 24);
  const accountLabel = analytics.selectedAccount
    ? `${analytics.selectedAccount.bank_name} · ${analytics.selectedAccount.name}`
    : 'All Accounts';
  doc.fillColor('#92cff0').fontSize(10).text(
    `Account: ${accountLabel}  |  Period: ${analytics.period.start} to ${analytics.period.end} (${analytics.period.range})  |  Currency: ZAR`,
    45,
    54
  );

  doc.moveDown(3);
  doc.fillColor('#173042');

  if (aiReport) {
    doc.fontSize(13).font('Helvetica-Bold').text(`AI Financial Health Score: ${aiReport.healthScore}/100`);
    doc.moveDown(0.3);
    doc.fontSize(10).font('Helvetica').fillColor('#5f7180').text(aiReport.executiveSummary);
    doc.moveDown(1.2);
  }

  doc.fillColor('#173042').fontSize(13).font('Helvetica-Bold').text('Spending by Category (Selected Account)');
  doc.moveDown(0.5);
  analytics.spendingOverview.categoryBreakdown.forEach((cat) => {
    const mom = cat.momChangePct !== null ? ` (${cat.momChangePct > 0 ? '+' : ''}${cat.momChangePct}% prev)` : '';
    doc.fontSize(10).font('Helvetica').fillColor('#173042')
      .text(`${cat.category}: R ${cat.amount.toLocaleString()} — ${cat.sharePct}%${mom}`);
  });

  doc.moveDown(1.2);

  doc.fontSize(13).font('Helvetica-Bold').fillColor('#173042').text('Income vs. Spending Trajectory');
  doc.moveDown(0.5);
  analytics.incomeSpendingTrend.forEach((m) => {
    doc.fontSize(10).font('Helvetica').fillColor('#173042')
      .text(`${m.month}   |   Income: R ${m.income.toLocaleString()}   |   Spending: R ${m.spending.toLocaleString()}   |   Net: R ${m.netSavings.toLocaleString()}`);
  });

  doc.moveDown(1.2);
  doc.fontSize(13).font('Helvetica-Bold').fillColor('#173042').text('All Bank Accounts Summary');
  doc.moveDown(0.4);
  doc.fontSize(10).font('Helvetica').fillColor('#173042').text(
    `Combined Balance: R ${analytics.allAccountsSummary.totalBalance.toLocaleString()}   |   Income: R ${analytics.allAccountsSummary.totalIncome.toLocaleString()}   |   Spending: R ${analytics.allAccountsSummary.totalSpending.toLocaleString()}   |   Net: R ${analytics.allAccountsSummary.netCashFlow.toLocaleString()}`
  );
  analytics.allAccountsSummary.accounts.forEach((acc) => {
    doc.fontSize(9.5).font('Helvetica').fillColor('#5f7180')
      .text(`• ${acc.bank_name} - ${acc.name}: Balance R ${acc.balance.toLocaleString()} | In: R ${acc.periodIncome.toLocaleString()} | Out: R ${acc.periodSpending.toLocaleString()}`);
  });

  if (aiReport?.recommendations?.length) {
    doc.moveDown(1.2);
    doc.fontSize(13).font('Helvetica-Bold').fillColor('#173042').text('AI Action Plan');
    doc.moveDown(0.5);
    aiReport.recommendations.forEach((rec, idx) => {
      doc.fontSize(10).font('Helvetica').fillColor('#173042')
        .text(`${idx + 1}. [${rec.priority.toUpperCase()}] ${rec.action} (Est. impact: R ${rec.estimatedMonthlySavingsZar}/mo)`);
    });
  }

  doc.end();
};
