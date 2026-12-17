import { supabase } from '../src/config/supabase';


export type EnvelopeStatus = 'on_track' | 'watch' | 'at_risk' | 'over';
export type EnvelopeKind = 'fixed' | 'flexible';
export interface MonthInfo { daysInMonth: number; day: number; daysLeft: number }
export interface EnvelopeInput { category: string; kind: EnvelopeKind; limit: number; spent: number }
export interface SimChange { category: string; cutPct: number }

const r2 = (n: number) => Math.round(n * 100) / 100;
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const offsetMonth = (month: string, delta: number) =>
  keyOf(new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + delta, 1));

export function monthInfo(month: string, today = new Date()): MonthInfo {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const cur = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const target = new Date(y, m - 1, 1).getTime();
  const day = target < cur ? daysInMonth : target === cur ? today.getDate() : 0;
  return { daysInMonth, day, daysLeft: daysInMonth - day };
}

function statusFor(projected: number, limit: number, spent: number, kind: EnvelopeKind): EnvelopeStatus {
  if (spent > limit) return 'over';
  if (kind === 'fixed') return 'on_track';
  if (projected > limit * 1.05) return 'at_risk';
  if (projected > limit * 0.9) return 'watch';
  return 'on_track';
}

export function computePacing(env: EnvelopeInput, info: MonthInfo) {
  const { limit, spent, kind } = env;
  const { day, daysInMonth, daysLeft } = info;
  const expectedByNow = kind === 'fixed' ? limit : (limit * day) / daysInMonth;
  const projected = kind === 'fixed' ? Math.max(spent, limit) : day > 0 ? (spent / day) * daysInMonth : 0;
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
  const { day, daysInMonth, daysLeft } = info;

  const mtdTotal = dailyActual.reduce((a, b) => a + b, 0);
  const mtdRate = day > 0 ? mtdTotal / day : trailingDailyAvg;
  const w = day / daysInMonth; // trust the current month more as it progresses
  const rate = mtdRate * (0.4 + 0.6 * w) + trailingDailyAvg * (0.6 - 0.6 * w);

  const mean = day ? mtdTotal / day : 0;
  const sd = day > 1 ? Math.sqrt(dailyActual.reduce((s, v) => s + (v - mean) ** 2, 0) / (day - 1)) : 0;

  const series: { day: number; actual?: number; projected?: number; low?: number; high?: number }[] = [];
  let cum = 0;
  for (let d = 1; d <= day; d++) {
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

export function simulate(envs: EnvelopeInput[], changes: SimChange[], info: MonthInfo) {
  const cutBy = new Map(changes.map(c => [c.category, c.cutPct / 100]));
  let before = 0, after = 0;
  const perCategory = envs.map(e => {
    const b = computePacing(e, info).projected;
    const cut = e.kind === 'flexible' ? cutBy.get(e.category) ?? 0 : 0;
    const rate = info.day > 0 ? e.spent / info.day : 0;
    const a = e.kind === 'fixed' ? b : e.spent + rate * (1 - cut) * info.daysLeft;
    before += b;
    after += a;
    return { category: e.category, before: r2(b), after: r2(a), status: statusFor(a, e.limit, e.spent, e.kind) };
  });
  return { projectedTotalBefore: r2(before), projectedTotalAfter: r2(after), saved: r2(before - after), perCategory };
}

export function autoAllocate(
  history: { category: string; kind: EnvelopeKind; avg: number }[], income: number,
) {
  const fixedTotal = history.filter(h => h.kind === 'fixed').reduce((s, h) => s + h.avg, 0);
  const flexTotal = history.filter(h => h.kind === 'flexible').reduce((s, h) => s + h.avg, 0);
  const flexBudget = Math.max(0, income - fixedTotal - income * 0.1); // keep 10% for savings
  const scale = flexTotal > 0 ? Math.min(1, flexBudget / flexTotal) : 0; // only shrink, never inflate
  return history.map(h => ({
    category: h.category,
    kind: h.kind,
    limit: Math.round(h.kind === 'fixed' ? h.avg : h.avg * scale),
  }));
}

export function buildSuggestions(
  rows: { category: string; kind: EnvelopeKind; limit: number; projected: number; status: EnvelopeStatus }[],
) {
  const out: { id: string; type: 'move_funds' | 'trim'; message: string; from?: string; to?: string; amount?: number }[] = [];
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
        message: `${needy.category} is heading for R${gap} over and no envelope has spare room. Consider cutting daily spend there.`,
      });
    }
  }
  return out;
}

async function getBudgetRow(userId: string, month: string) {
  const { data, error } = await supabase
    .from('budgets')
    .select('id, income, budget_envelopes(id, category, kind, limit_amount)')
    .eq('user_id', userId).eq('month', month).maybeSingle();
  if (error) throw error;
  return data;
}

async function expensesForMonth(userId: string, month: string) {
  const next = offsetMonth(month, 1);
  const PAGE = 1000; 
  const rows: { date: string; amount: number; category: string }[] = [];

  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('transaction_date, amount, category')
      .eq('user_id', userId)
      .eq('transaction_type', 'expense')
      .gte('transaction_date', `${month}-01`)
      .lt('transaction_date', `${next}-01`)
      .order('transaction_date', { ascending: true })
      .order('id', { ascending: true }) 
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


export async function getBudgetView(userId: string, month: string) {
  const info = monthInfo(month);
  const [row, txs] = await Promise.all([getBudgetRow(userId, month), expensesForMonth(userId, month)]);

  const spent = new Map<string, number>();
  txs.forEach(t => spent.set(t.category, (spent.get(t.category) ?? 0) + Math.abs(Number(t.amount))));

  const envelopes = (row?.budget_envelopes ?? []).map(e => ({
    id: e.id as string,
    ...computePacing(
      { category: e.category, kind: e.kind, limit: Number(e.limit_amount), spent: spent.get(e.category) ?? 0 },
      info,
    ),
  }));

  const income = Number(row?.income ?? 0);
  const assigned = envelopes.reduce((s, e) => s + e.limit, 0);
  const flexLeft = envelopes.filter(e => e.kind === 'flexible').reduce((s, e) => s + Math.max(0, e.remaining), 0);

  return {
    month, income, assigned, unassigned: income - assigned,
    totalSpent: r2(envelopes.reduce((s, e) => s + e.spent, 0)),
    safeToSpendToday: info.daysLeft > 0 ? r2(flexLeft / info.daysLeft) : 0,
    day: info.day, daysInMonth: info.daysInMonth, envelopes,
  };
}

export async function saveBudget(
  userId: string, month: string, income: number,
  envelopes: { category: string; kind: EnvelopeKind; limit: number }[],
) {
  const { data: b, error } = await supabase
    .from('budgets')
    .upsert({ user_id: userId, month, income, updated_at: new Date().toISOString() }, { onConflict: 'user_id,month' })
    .select('id').single();
  if (error) throw error;

  const rows = envelopes.map(e => ({ budget_id: b.id, category: e.category, kind: e.kind, limit_amount: e.limit }));
  const { error: e2 } = await supabase.from('budget_envelopes').upsert(rows, { onConflict: 'budget_id,category' });
  if (e2) throw e2;
  return getBudgetView(userId, month);
}

export async function getForecast(userId: string, month: string) {
  const info = monthInfo(month);
  const prevKey = offsetMonth(month, -1);
  const [view, txs, prevTx] = await Promise.all([
    getBudgetView(userId, month), expensesForMonth(userId, month), expensesForMonth(userId, prevKey),
  ]);

  const dailyActual = Array.from({ length: info.day }, () => 0);
  txs.forEach(t => {
    const d = Number(String(t.date).slice(8, 10));
    if (d >= 1 && d <= info.day) dailyActual[d - 1] += Math.abs(Number(t.amount));
  });

  const trailingDailyAvg =
    prevTx.reduce((s, t) => s + Math.abs(Number(t.amount)), 0) / monthInfo(prevKey).daysInMonth;
  const fixedRemaining = view.envelopes
    .filter(e => e.kind === 'fixed').reduce((s, e) => s + Math.max(0, e.limit - e.spent), 0);

  return buildForecast({ dailyActual, trailingDailyAvg, fixedRemaining, totalLimit: view.assigned, info });
}

export async function runSimulation(userId: string, month: string, changes: SimChange[]) {
  const view = await getBudgetView(userId, month);
  return simulate(
    view.envelopes.map(e => ({ category: e.category, kind: e.kind, limit: e.limit, spent: e.spent })),
    changes, monthInfo(month),
  );
}

export async function getSuggestions(userId: string, month: string) {
  return buildSuggestions((await getBudgetView(userId, month)).envelopes);
}

export async function suggestAllocation(userId: string, month: string, income?: number) {
  const totals = new Map<string, number>();
  for (const delta of [-1, -2, -3]) {
    (await expensesForMonth(userId, offsetMonth(month, delta))).forEach(t =>
      totals.set(t.category, (totals.get(t.category) ?? 0) + Math.abs(Number(t.amount)) / 3));
  }
  const FIXED = new Set(['Housing', 'Subscriptions', 'Insurance']); // tune to your classifier's categories
  const history = [...totals].map(([category, avg]) => ({
    category, avg, kind: (FIXED.has(category) ? 'fixed' : 'flexible') as EnvelopeKind,
  }));
  const inc = income ?? Number((await getBudgetRow(userId, month))?.income ?? 0);
  return { envelopes: autoAllocate(history, inc) };
}

export async function moveFunds(
  userId: string, month: string, from: string, to: string, amount: number, reason?: string,
) {
  const row = await getBudgetRow(userId, month);
  if (!row) throw Object.assign(new Error('Budget not found'), { status: 404 });
  const { error } = await supabase.rpc('move_envelope_funds', {
    p_budget: row.id, p_from: from, p_to: to, p_amount: amount, p_reason: reason ?? null,
  });
  if (error) throw Object.assign(new Error(error.message), { status: 400 });
  return getBudgetView(userId, month);
}