import { supabase } from '../src/config/supabase';


export type EnvelopeStatus = 'on_track' | 'watch' | 'at_risk' | 'over';
export type EnvelopeKind = 'fixed' | 'flexible';
export interface MonthInfo { daysInMonth: number; day: number; daysLeft: number; startDay: number }
export interface EnvelopeInput { category: string; kind: EnvelopeKind; limit: number; spent: number }
export interface SimChange { category: string; cutPct: number }

export interface Outlook {
  month: string;        
  daysInMonth: number;
  series: { day: number; projected: number; low: number; high: number }[];
  projectedTotal: number;
  totalLimit: number;
  overBy: number;
  basedOn: { from: string | null; to: string | null }; 
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const offsetMonth = (month: string, delta: number) =>
  keyOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + delta, 1));

export function monthInfo(month: string, today = new Date(), startDay = 1): MonthInfo {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const cur = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const target = new Date(y, m - 1, 1).getTime();
  const day = target < cur ? daysInMonth : target === cur ? today.getDate() : 0;
  return {
    daysInMonth,
    day,
    daysLeft: daysInMonth - day,
    startDay: Math.min(Math.max(1, startDay), Math.max(1, day)),
  };
}

const coveredDays = (i: MonthInfo) => (i.day > 0 ? i.day - i.startDay + 1 : 0);

function statusFor(projected: number, limit: number, spent: number, kind: EnvelopeKind): EnvelopeStatus {
  if (spent > limit) return 'over';
  if (kind === 'fixed') return 'on_track';
  if (projected > limit * 1.05) return 'at_risk';
  if (projected > limit * 0.9) return 'watch';
  return 'on_track';
}

export function computePacing(env: EnvelopeInput, info: MonthInfo) {
  const { limit, spent, kind } = env;
  const { daysInMonth, daysLeft } = info;
  const covered = coveredDays(info);
  const expectedByNow = kind === 'fixed' ? limit : (limit * covered) / daysInMonth;
  const projected = kind === 'fixed' ? Math.max(spent, limit) : covered > 0 ? (spent / covered) * daysInMonth : 0;
  const remaining = limit - spent;
  const dailySafe = daysLeft > 0 ? Math.max(0, remaining) / daysLeft : 0;
  return {
    ...env,
    remaining: r2(remaining),
    expectedByNow: r2(expectedByNow),
    projected: r2(projected),
    dailySafe: r2(dailySafe),
    status: statusFor(projected, limit, spent, kind),
  };
}

export function buildForecast(args: {
  dailyActual: number[]; trailingDailyAvg: number; fixedRemaining: number; totalLimit: number; info: MonthInfo;
}) {
  const { dailyActual, trailingDailyAvg, fixedRemaining, totalLimit, info } = args;
  const { day, daysInMonth, daysLeft, startDay } = info;

  const covered = dailyActual.slice(startDay - 1, day);
  const n = covered.length;
  const mtdTotal = covered.reduce((a, b) => a + b, 0);
  const mtdRate = n > 0 ? mtdTotal / n : trailingDailyAvg;
  const w = n / daysInMonth;
  const rate = mtdRate * (0.4 + 0.6 * w) + trailingDailyAvg * (0.6 - 0.6 * w);

  const mean = n ? mtdTotal / n : 0;
  const sd = n > 1 ? Math.sqrt(covered.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) : 0;

  const series: { day: number; actual?: number; projected?: number; low?: number; high?: number }[] = [];
  let cum = 0;
  for (let d = startDay; d <= day; d++) {
    cum += dailyActual[d - 1] ?? 0;
    series.push({ day: d, actual: r2(cum) });
  }
  let proj = cum;
  for (let k = 1; k <= daysLeft; k++) {
    proj += rate + (k === daysLeft ? fixedRemaining : 0);
    const spread = sd * Math.sqrt(k);
    series.push({ day: day + k, projected: r2(proj), low: r2(Math.max(cum, proj - spread)), high: r2(proj + spread) });
  }
  const projectedTotal = r2(daysLeft === 0 ? cum : proj);
  return { series, projectedTotal, totalLimit: r2(totalLimit), overBy: r2(projectedTotal - totalLimit) };
}
export function buildOutlook(args: {
  dailyRate: number; dailySd: number; fixedTotal: number; totalLimit: number; daysInMonth: number;
}) {
  const { dailyRate, dailySd, fixedTotal, totalLimit, daysInMonth } = args;
  const series: { day: number; projected: number; low: number; high: number }[] = [];
  let cum = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    cum += dailyRate + (d === daysInMonth ? fixedTotal : 0);
    const spread = dailySd * Math.sqrt(d);
    series.push({ day: d, projected: r2(cum), low: r2(Math.max(0, cum - spread)), high: r2(cum + spread) });
  }
  const projectedTotal = r2(cum);
  return { series, projectedTotal, totalLimit: r2(totalLimit), overBy: r2(projectedTotal - totalLimit) };
}

export function simulate(envs: EnvelopeInput[], changes: SimChange[], info: MonthInfo) {
  const cutBy = new Map(changes.map(c => [c.category, c.cutPct / 100]));
  const replay = info.daysLeft === 0;
  const covered = coveredDays(info);
  let before = 0;
  let after = 0;

  const perCategory = envs.map(e => {
    const b = replay ? e.spent : computePacing(e, info).projected;
    const cut = e.kind === 'flexible' ? cutBy.get(e.category) ?? 0 : 0;
    const rate = covered > 0 ? e.spent / covered : 0;
    const a = e.kind === 'fixed' ? b : replay ? e.spent * (1 - cut) : e.spent + rate * (1 - cut) * info.daysLeft;
    before += b;
    after += a;
    return {
      category: e.category,
      before: r2(b),
      after: r2(a),
      status: statusFor(a, e.limit, replay ? a : e.spent, e.kind),
    };
  });

  return {
    mode: (replay ? 'replay' : 'forward') as 'forward' | 'replay',
    projectedTotalBefore: r2(before),
    projectedTotalAfter: r2(after),
    saved: r2(before - after),
    perCategory,
  };
}

export function autoAllocate(
  history: { category: string; kind: EnvelopeKind; avg: number }[], income: number,
) {
  const fixedTotal = history.filter(h => h.kind === 'fixed').reduce((s, h) => s + h.avg, 0);
  const flexTotal = history.filter(h => h.kind === 'flexible').reduce((s, h) => s + h.avg, 0);
  const flexBudget = Math.max(0, income - fixedTotal - income * 0.1); 
  const scale = flexTotal > 0 ? Math.min(1, flexBudget / flexTotal) : 0; 
  return history.map(h => ({
    category: h.category,
    kind: h.kind,
    limit: Math.round(h.kind === 'fixed' ? h.avg : h.avg * scale),
  }));
}

export function buildSuggestions(
  rows: { category: string; kind: EnvelopeKind; limit: number; projected: number; status: EnvelopeStatus }[],
) {
  const out: { id: string; type: 'move_funds' | 'trim'; message: string; from?: string; to?: string; amount?: number; category?: string }[] = [];
  const donors = rows
    .filter(r => r.kind === 'flexible' && r.status === 'on_track' && r.limit - r.projected > 50)
    .sort((a, b) => (b.limit - b.projected) - (a.limit - a.projected));

  for (const needy of rows.filter(r => r.status === 'at_risk' || r.status === 'over')) {
    const gap = Math.ceil(needy.projected - needy.limit);
    if (gap <= 0) continue;
    const donor = donors.find(d => d.limit - d.projected >= gap) ?? donors[0];
    if (donor) {
      const amount = Math.min(gap, Math.floor(donor.limit - donor.projected));
      out.push({
        id: `mv-${donor.category}-${needy.category}`, type: 'move_funds',
        from: donor.category, to: needy.category, amount,
        message: `${needy.category} is heading for R${gap} over. Move R${amount} from ${donor.category}, which is under-pacing.`,
      });
    } else {
      out.push({
        id: `trim-${needy.category}`, type: 'trim',
        to: needy.category,
        category: needy.category,
        amount: gap,
        message: `${needy.category} is heading for R${gap} over and no envelope has spare room. Consider cutting daily spend there.`,
      });
    }
  }
  return out;
}

async function assertAccount(userId: string, accountId: string) {
  const { data, error } = await supabase
    .from('bank_accounts').select('id').eq('id', accountId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw Object.assign(new Error('Account not found'), { status: 404 });
}

async function getBudgetRow(userId: string, accountId: string, month: string) {
  const { data, error } = await supabase
    .from('budgets')
    .select('id, income, budget_envelopes(id, category, kind, limit_amount)')
    .eq('user_id', userId).eq('account_id', accountId).eq('month', month)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function txForMonth(userId: string, accountId: string, month: string, kind: 'expense' | 'income') {
  const next = offsetMonth(month, 1);
  const PAGE = 1000; // Supabase returns at most 1000 rows per request
  const rows: { date: string; amount: number; category: string }[] = [];

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('transaction_date, amount, category')
      .eq('user_id', userId).eq('account_id', accountId)
      .eq('transaction_type', kind) // transfers and unclassified rows are never counted
      .gte('transaction_date', `${month}-01`).lt('transaction_date', `${next}-01`)
      .order('transaction_date', { ascending: true }).order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    for (const t of data ?? []) {
      rows.push({
        date: String(t.transaction_date).slice(0, 10),
        amount: Math.abs(Number(t.amount)), 
        category: (t.category as string)?.trim() || 'Other',
      });
    }
    if (!data || data.length < PAGE) break;
  }
  return rows;
}
const expensesForMonth = (u: string, a: string, m: string) => txForMonth(u, a, m, 'expense');

async function edgeDate(userId: string, accountId: string, ascending: boolean, month?: string) {
  let query = supabase
    .from('transactions')
    .select('transaction_date')
    .eq('user_id', userId)
    .eq('account_id', accountId);
  if (month) {
    query = query.gte('transaction_date', `${month}-01`).lt('transaction_date', `${offsetMonth(month, 1)}-01`);
  }
  const { data, error } = await query.order('transaction_date', { ascending }).limit(1);
  if (error) throw error;
  return data?.[0] ? String(data[0].transaction_date).slice(0, 10) : null;
}

async function resolveInfo(userId: string, accountId: string, month: string) {
  const today = new Date();
  const [first, last, earliest] = await Promise.all([
    edgeDate(userId, accountId, true, month),
    edgeDate(userId, accountId, false, month),
    edgeDate(userId, accountId, true),
  ]);
  const asOf = last ? new Date(`${last}T00:00:00`) : today;
  const startDay = first && first === earliest ? Number(first.slice(8, 10)) : 1;
  const isStale = last !== null && keyOf(today) === month && (today.getTime() - asOf.getTime()) / 86_400_000 > 3;
  return { info: monthInfo(month, asOf, startDay), first, last, isStale };
}

async function monthsByAccount(userId: string) {
  const { data, error } = await supabase.rpc('account_data_months', { p_user: userId });
  if (error) throw error;
  const map = new Map<string, string[]>();
  (data ?? []).forEach((r: { out_account: string; ym: string }) =>
    map.set(r.out_account, [...(map.get(r.out_account) ?? []), r.ym]));
  map.forEach((v, k) => map.set(k, v.sort()));
  return map;
}

async function buildView(userId: string, accountId: string, month: string) {
  const [row, txs, ctx] = await Promise.all([
    getBudgetRow(userId, accountId, month),
    expensesForMonth(userId, accountId, month),
    resolveInfo(userId, accountId, month),
  ]);
  const { info } = ctx;

  const next = offsetMonth(month, 1);
  const unclassified = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId).eq('account_id', accountId).eq('transaction_type', 'unknown')
    .gte('transaction_date', `${month}-01`).lt('transaction_date', `${next}-01`);
  if (unclassified.error) throw unclassified.error;

  const spent = new Map<string, number>();
  txs.forEach(t => spent.set(t.category, (spent.get(t.category) ?? 0) + t.amount));

  const envelopes = (row?.budget_envelopes ?? []).map(e => ({
    id: e.id as string,
    ...computePacing(
      { category: e.category, kind: e.kind, limit: Number(e.limit_amount), spent: spent.get(e.category) ?? 0 }, info),
  }));

  const income = Number(row?.income ?? 0);
  const assigned = envelopes.reduce((s, e) => s + e.limit, 0);
  const flexLeft = envelopes.filter(e => e.kind === 'flexible').reduce((s, e) => s + Math.max(0, e.remaining), 0);

  return {
    month, income, assigned, unassigned: income - assigned,
    totalSpent: r2(envelopes.reduce((s, e) => s + e.spent, 0)),
    safeToSpendToday: info.daysLeft > 0 ? r2(flexLeft / info.daysLeft) : 0,
    day: info.day, daysInMonth: info.daysInMonth, startDay: info.startDay, envelopes,
    txCount: txs.length, unclassifiedCount: unclassified.count ?? 0,
    dataFrom: ctx.first, dataAsOf: ctx.last, isStale: ctx.isStale,
  };
}

export async function listDataMonths(userId: string) {
  const map = await monthsByAccount(userId);
  return Object.fromEntries(map) as Record<string, string[]>; 
}

export async function getBudgetView(userId: string, accountId: string, month: string) {
  await assertAccount(userId, accountId);
  return buildView(userId, accountId, month);
}

export async function saveBudget(
  userId: string, accountId: string, month: string, income: number,
  envelopes: { category: string; kind: EnvelopeKind; limit: number }[],
) {
  await assertAccount(userId, accountId);
  const { data: b, error } = await supabase
    .from('budgets')
    .upsert(
      { user_id: userId, account_id: accountId, month, income, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,account_id,month' })
    .select('id').single();
  if (error) throw error;

  const keep = envelopes.map(e => e.category);
  const del = supabase.from('budget_envelopes').delete().eq('budget_id', b.id);
  const { error: eDel } = keep.length
    ? await del.not('category', 'in', `(${keep.map(c => `"${c.replace(/"/g, '')}"`).join(',')})`)
    : await del;
  if (eDel) throw eDel;

  if (envelopes.length) {
    const rows = envelopes.map(e => ({ budget_id: b.id, category: e.category, kind: e.kind, limit_amount: e.limit }));
    const { error: e2 } = await supabase.from('budget_envelopes').upsert(rows, { onConflict: 'budget_id,category' });
    if (e2) throw e2;
  }
  return buildView(userId, accountId, month);
}

export async function getForecast(userId: string, accountId: string, month: string) {
  await assertAccount(userId, accountId);
  const prevKey = offsetMonth(month, -1);
  const [view, txs, prevTx, ctx] = await Promise.all([
    buildView(userId, accountId, month),
    expensesForMonth(userId, accountId, month),
    expensesForMonth(userId, accountId, prevKey),
    resolveInfo(userId, accountId, month),
  ]);
  const { info } = ctx;

  const dailyActual = Array.from({ length: info.day }, () => 0);
  txs.forEach(t => {
    const d = Number(t.date.slice(8, 10));
    if (d >= 1 && d <= info.day) dailyActual[d - 1] += t.amount;
  });

  const covered = dailyActual.slice(info.startDay - 1);
  const ownRate = covered.length ? covered.reduce((a, b) => a + b, 0) / covered.length : 0;
  const trailingDailyAvg = prevTx.length
    ? prevTx.reduce((s, t) => s + t.amount, 0) / monthInfo(prevKey).daysInMonth
    : ownRate;

  const fixedRemaining = view.envelopes
    .filter(e => e.kind === 'fixed').reduce((s, e) => s + Math.max(0, e.limit - e.spent), 0);

  const base = buildForecast({ dailyActual, trailingDailyAvg, fixedRemaining, totalLimit: view.assigned, info });

  let outlook: Outlook | null = null;
  if (info.daysLeft === 0 && txs.length > 0) {
    const fixedCats = new Set(view.envelopes.filter(e => e.kind === 'fixed').map(e => e.category));
    const flexible = Array.from({ length: info.day }, () => 0);
    txs.forEach(t => {
      if (fixedCats.has(t.category)) return; 
      const d = Number(t.date.slice(8, 10));
      if (d >= 1 && d <= info.day) flexible[d - 1] += t.amount;
    });
    const days = flexible.slice(info.startDay - 1);
    const n = days.length;
    const rate = n ? days.reduce((a, b) => a + b, 0) / n : 0;
    const sd = n > 1 ? Math.sqrt(days.reduce((s, v) => s + (v - rate) ** 2, 0) / (n - 1)) : 0;

    const nextMonth = offsetMonth(month, 1);
    const nextDays = monthInfo(nextMonth).daysInMonth;
    const fixedTotal = view.envelopes.filter(e => e.kind === 'fixed').reduce((s, e) => s + e.limit, 0);

    outlook = {
      month: nextMonth,
      daysInMonth: nextDays,
      ...buildOutlook({ dailyRate: rate, dailySd: sd, fixedTotal, totalLimit: view.assigned, daysInMonth: nextDays }),
      basedOn: { from: ctx.first, to: ctx.last },
    };
  }

  return { ...base, outlook };
}

export async function runSimulation(userId: string, accountId: string, month: string, changes: SimChange[]) {
  await assertAccount(userId, accountId);
  const view = await buildView(userId, accountId, month);
  const info: MonthInfo = {
    daysInMonth: view.daysInMonth, day: view.day, daysLeft: view.daysInMonth - view.day, startDay: view.startDay,
  };
  return simulate(
    view.envelopes.map(e => ({ category: e.category, kind: e.kind, limit: e.limit, spent: e.spent })),
    changes, info,
  );
}

export async function getSuggestions(userId: string, accountId: string, month: string) {
  await assertAccount(userId, accountId);
  return buildSuggestions((await buildView(userId, accountId, month)).envelopes);
}

export async function suggestAllocation(userId: string, accountId: string, month: string, income?: number) {
  await assertAccount(userId, accountId);
  const all = (await monthsByAccount(userId)).get(accountId) ?? [];
  const before = all.filter(m => m < month).slice(-3);
  const sources = before.length ? before : all.filter(m => m === month);
  if (!sources.length) return { envelopes: [] as { category: string; kind: EnvelopeKind; limit: number }[], income: income ?? 0 };

  const totals = new Map<string, number>();
  let incomeAvg = 0;
  for (const m of sources) {
    (await expensesForMonth(userId, accountId, m)).forEach(t =>
      totals.set(t.category, (totals.get(t.category) ?? 0) + t.amount / sources.length));
    incomeAvg += (await txForMonth(userId, accountId, m, 'income')).reduce((s, t) => s + t.amount, 0) / sources.length;
  }

  const FIXED = new Set(['Housing', 'Rent', 'Subscriptions', 'Insurance']); 
  const history = [...totals].map(([category, avg]) => ({
    category, avg, kind: (FIXED.has(category) ? 'fixed' : 'flexible') as EnvelopeKind,
  }));
  const saved = Number((await getBudgetRow(userId, accountId, month))?.income ?? 0);
  const inc = income || saved || Math.round(incomeAvg);
  return { envelopes: autoAllocate(history, inc), income: inc };
}

export async function moveFunds(
  userId: string, accountId: string, month: string, from: string, to: string, amount: number, reason?: string,
) {
  await assertAccount(userId, accountId);
  const row = await getBudgetRow(userId, accountId, month);
  if (!row) throw Object.assign(new Error('Budget not found'), { status: 404 });
  const { error } = await supabase.rpc('move_envelope_funds', {
    p_budget: row.id, p_from: from, p_to: to, p_amount: amount, p_reason: reason ?? null,
  });
  if (error) throw Object.assign(new Error(error.message), { status: 400 });
  return buildView(userId, accountId, month);
}