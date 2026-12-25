'use client';
import { ReactNode, useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { budgetApi } from '../services/budgetServices';
import type { BudgetAccount, BudgetView, Envelope, Forecast, ForecastPoint, SimResult, Suggestion } from '../types/budget';


const zar = (n: number) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(n);

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });

const monthLabel = (k: string) =>
  new Date(`${k}-01T00:00:00`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' });

const PALETTE = ['var(--primary)', 'var(--accent)', 'var(--accent-strong)', 'var(--success)', 'var(--warning)'];
const STATUS_TEXT = { on_track: 'On track', watch: 'Watch', at_risk: 'At risk', over: 'Over budget' } as const;
const CATEGORY_ICONS: Record<string, string> = {
  Housing: '⌂', Rent: '⌂', Groceries: 'G', Food: 'G', Transport: 'T',
  Subscriptions: 'S', Insurance: 'I', Savings: 'S', Entertainment: 'E', Utilities: 'U',
};
const categoryIcon = (category: string) => CATEGORY_ICONS[category] ?? category.slice(0, 1).toUpperCase();

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_NAMES.map(m => m.slice(0, 3));
const monthKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;

export const shiftMonth = (k: string, delta: number) => {
  const [y, m] = k.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d.getFullYear(), d.getMonth() + 1);
};

export function BudgetHero({ budget }: { budget: BudgetView }) {
  const monthPct = (budget.day / budget.daysInMonth) * 100;
  const spentPct = budget.assigned ? Math.min(100, (budget.totalSpent / budget.assigned) * 100) : 0;
  const counts = budget.envelopes.reduce<Record<string, number>>(
    (a, e) => ({ ...a, [e.status]: (a[e.status] ?? 0) + 1 }), {});
  const daysLeft = budget.daysInMonth - budget.day;
  const closed = daysLeft === 0;
  const left = budget.assigned - budget.totalSpent;
  const coverage = budget.dataFrom && budget.dataAsOf ? `${shortDate(budget.dataFrom)} - ${shortDate(budget.dataAsOf)}` : null;

  return (
    <section className="bgt-hero" aria-label="Budget summary">
      <div>
        <p className="bgt-hero__label">
          {closed ? (left >= 0 ? 'Left over this month' : 'Over budget by') : 'Safe to spend today'}
        </p>
        <p className="bgt-hero__figure tnum">
          {closed ? zar(Math.abs(left)) : zar(budget.safeToSpendToday)}
          {!closed && <small> /day</small>}
        </p>
        <p className="bgt-hero__sub">
          {closed
            ? `You spent ${zar(budget.totalSpent)} of ${zar(budget.assigned)} planned${coverage ? ` (statement ${coverage})` : ''}.`
            : `${zar(left)} left to spend with ${daysLeft} days to go${budget.dataAsOf ? `, based on statements up to ${shortDate(budget.dataAsOf)}` : ''}.`}
        </p>
      </div>
      <div>
        <div className="bgt-track" role="img"
          aria-label={`${Math.round(spentPct)}% of budget spent, ${Math.round(monthPct)}% of month elapsed`}>
          <div className="bgt-track__fill" style={{ width: `${spentPct}%` }} />
          <div className="bgt-track__tick" data-label={budget.dataAsOf ? shortDate(budget.dataAsOf) : 'Today'}
            style={{ left: `${monthPct}%` }} />
        </div>
        <div className="bgt-health">
          <span><b className="tnum">{counts.on_track ?? 0}</b>on track</span>
          <span><b className="tnum">{counts.watch ?? 0}</b>watch</span>
          <span><b className="tnum">{(counts.at_risk ?? 0) + (counts.over ?? 0)}</b>need action</span>
        </div>
      </div>
    </section>
  );
}

export function DataNotice({ budget, account, month, onJump }:
  { budget: BudgetView; account: BudgetAccount; month: string; onJump: (m: string) => void }) {
  const latest = account.months[account.months.length - 1];
  const notes: ReactNode[] = [];

  if (budget.txCount === 0) {
    notes.push(
      <div key="none">
        <p>No expenses found for {account.name} in {monthLabel(month)}.</p>
        {latest && latest !== month && (
          <button className="bgt-link-btn" onClick={() => onJump(latest)}>
            Jump to {monthLabel(latest)}, the latest month with data
          </button>
        )}
      </div>,
    );
  }
  if (budget.isStale && budget.dataAsOf) {
    notes.push(<p key="stale">Your latest statement transaction is from {shortDate(budget.dataAsOf)}. Pacing is calculated up to that date.</p>);
  }
  if (budget.unclassifiedCount > 0) {
    const one = budget.unclassifiedCount === 1;
    notes.push(
      <p key="unc">
        {budget.unclassifiedCount} {one ? 'transaction' : 'transactions'} this month {one ? "isn't" : "aren't"} classified yet,
        so {one ? "it isn't" : "they aren't"} counted in any envelope.
      </p>,
    );
  }
  if (!notes.length) return null;

  return (
    <div className="bgt-notice" role="status">
      <span aria-hidden>ⓘ</span>
      <div>{notes}</div>
    </div>
  );
}

function EnvelopeRow({ env, limit, kind, editing, onLimit, onKind, onRemove }:
  { env: Envelope; limit: number; kind: 'fixed' | 'flexible'; editing: boolean;
    onLimit: (v: number) => void; onKind: (v: 'fixed' | 'flexible') => void; onRemove: () => void }) {
  const base = limit || 1;
  const spentPct = Math.min(100, (env.spent / base) * 100);
  const tickPct = Math.min(100, (env.expectedByNow / base) * 100);

  return (
    <div className="bgt-env" data-status={env.status}>
      <div className="bgt-env__name">
        <b><span className="bgt-category-icon" aria-hidden="true">{categoryIcon(env.category)}</span>{env.category}</b>
        {editing && (
          <div className="bgt-env__edit-actions">
            <select className="bgt-kind-select" value={kind} onChange={e => onKind(e.target.value as 'fixed' | 'flexible')}
              aria-label={`${env.category} envelope type`}>
              <option value="flexible">Flexible</option>
              <option value="fixed">Fixed</option>
            </select>
            <button className="bgt-remove-btn" type="button" onClick={onRemove}
              aria-label={`Remove ${env.category} envelope`}>Remove</button>
          </div>
        )}
        <span className="bgt-badge" data-status={env.status}>{STATUS_TEXT[env.status]}</span>
      </div>

      <div className="bgt-env__bar-wrap">
        <div className="bgt-env__bar" role="progressbar" aria-valuemin={0} aria-valuemax={limit}
          aria-valuenow={env.spent} aria-label={`${env.category} spent`}>
          <div className="bgt-env__spent" style={{ width: `${spentPct}%` }} />
          {env.kind === 'flexible' && <div className="bgt-env__tick" style={{ left: `${tickPct}%` }} />}
        </div>
        <div className="bgt-env__caption tnum">
          <span>{zar(env.spent)} spent</span>
          <span>
            {env.status === 'over' ? `${zar(env.spent - limit)} over`
              : env.kind === 'flexible' ? `${zar(env.dailySafe)}/day safe` : 'fixed'}
          </span>
        </div>
      </div>

      <div className="bgt-env__amount tnum">
        {editing
          ? <input className="bgt-env__limit" type="number" min={0} value={limit}
              onChange={e => onLimit(Math.max(0, Number(e.target.value)))} aria-label={`${env.category} limit`} />
          : <b>{zar(limit)}</b>}
        <small>{zar(Math.max(0, limit - env.spent))} left</small>
      </div>
    </div>
  );
}

type Draft = Record<string, { kind: 'fixed' | 'flexible'; limit: number }>;

export function AllocationPlanner({ accountId, month, budget, onSaved }:
  { accountId: string; month: string; budget: BudgetView; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [income, setIncome] = useState(budget.income);
  const [draft, setDraft] = useState<Draft>(() => Object.fromEntries(budget.envelopes.map(e => [e.category, { kind: e.kind, limit: e.limit }])));
  const [newCat, setNewCat] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setIncome(budget.income);
      setDraft(Object.fromEntries(budget.envelopes.map(e => [e.category, { kind: e.kind, limit: e.limit }])));
      setEditing(false);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [budget]);

  const cats = Object.keys(draft);
  const assigned = cats.reduce((s, c) => s + draft[c].limit, 0);
  const unassigned = income - assigned;

  const rows: Envelope[] = cats.map(c =>
    budget.envelopes.find(e => e.category === c) ?? {
      id: `new-${c}`, category: c, kind: draft[c].kind, limit: 0, spent: 0,
      remaining: 0, expectedByNow: 0, projected: 0, dailySafe: 0, status: 'on_track',
    });

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong');

  const autoFill = async () => {
    setError(null);
    try {
      const r = await budgetApi.autoAllocate(accountId, month, income || undefined);
      if (!r.envelopes.length) { setError('No earlier statement data to build a plan from for this account.'); return; }
      setDraft(Object.fromEntries(r.envelopes.map(e => [e.category, { kind: e.kind, limit: e.limit }])));
      if (!income && r.income) setIncome(r.income);
      setEditing(true);
    } catch (e) { fail(e); }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await budgetApi.save(accountId, month, income,
        cats.map(c => ({ category: c, kind: draft[c].kind, limit: draft[c].limit })));
      onSaved();
    } catch (e) { fail(e); } finally { setSaving(false); }
  };

  const addCategory = () => {
    const name = newCat.trim();
    if (!name || name in draft) return;
    setDraft(d => ({ ...d, [name]: { kind: 'flexible', limit: 0 } }));
    setNewCat('');
  };

  const removeCategory = (name: string) => {
    setDraft(d => {
      const next = { ...d };
      delete next[name];
      return next;
    });
  };

  if (cats.length === 0 && !editing) {
    return (
      <section className="bgt-section" aria-labelledby="alloc-h">
        <div className="bgt-empty">
          <h3 id="alloc-h">No budget for {monthLabel(month)} yet</h3>
          <p>Build a starting plan from this account&apos;s earlier statements, then adjust any number.</p>
          <button className="bgt-btn bgt-btn--primary" onClick={autoFill}>Build from statements</button>
          <button className="bgt-btn" style={{ marginLeft: '.5rem' }} onClick={() => setEditing(true)}>Start from scratch</button>
          {error && <p className="auth-error" role="alert" style={{ marginTop: '.75rem' }}>{error}</p>}
        </div>
      </section>
    );
  }

  return (
    <section className="bgt-section" aria-labelledby="alloc-h">
      <div className="bgt-section__head">
        <div>
          <h2 id="alloc-h">Envelopes</h2>
          <p>Every rand gets a job. The tick shows where you should be by now.</p>
        </div>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
          {editing ? (
            <>
              <button className="bgt-btn" onClick={autoFill}>Auto-fill from history</button>
              <button className="bgt-btn" onClick={() => { setEditing(false); setDraft(Object.fromEntries(budget.envelopes.map(e => [e.category, { kind: e.kind, limit: e.limit }]))); setIncome(budget.income); }}>Cancel</button>
              <button className="bgt-btn bgt-btn--primary" disabled={saving || unassigned < 0} onClick={save}>
                {saving ? 'Saving…' : 'Save plan'}
              </button>
            </>
          ) : <button className="bgt-btn" onClick={() => setEditing(true)}>Edit plan</button>}
        </div>
      </div>

      <div className="bgt-alloc" role="img" aria-label="Income allocation">
        {cats.map((c, i) => (
          <span key={c} className="bgt-alloc__seg" title={c}
            style={{ width: `${income ? (draft[c].limit / income) * 100 : 0}%`, background: PALETTE[i % PALETTE.length] }} />
        ))}
        {unassigned > 0 && <span className="bgt-alloc__seg bgt-alloc__seg--free" style={{ flex: 1 }} />}
      </div>

      <div className="bgt-alloc-meta">
        <span>
          Income{' '}
          {editing
            ? <input type="number" className="bgt-env__limit tnum" style={{ width: '8rem' }} value={income}
                onChange={e => setIncome(Number(e.target.value))} aria-label="Planned income" />
            : <b className="tnum">{zar(income)}</b>}
        </span>
        <span>
          Left to assign{' '}
          <b className={`tnum ${unassigned < 0 ? 'is-over' : unassigned === 0 ? 'is-ok' : ''}`}>{zar(unassigned)}</b>
        </span>
      </div>
      {error && <p className="auth-error" role="alert" style={{ marginTop: '.75rem' }}>{error}</p>}

      <div style={{ marginTop: '1.25rem' }}>
        {rows.map(e => (
          <EnvelopeRow key={e.id} env={e} editing={editing} limit={draft[e.category]?.limit ?? 0}
            kind={draft[e.category]?.kind ?? e.kind}
            onLimit={v => setDraft(d => ({ ...d, [e.category]: { ...d[e.category], limit: v } }))}
            onKind={kind => setDraft(d => ({ ...d, [e.category]: { ...d[e.category], kind } }))}
            onRemove={() => removeCategory(e.category)} />
        ))}
      </div>

      {editing && (
        <div style={{ display: 'flex', gap: '.5rem', marginTop: '1rem' }}>
          <input className="bgt-env__limit" style={{ textAlign: 'left', maxWidth: '16rem' }}
            placeholder="New envelope, e.g. Groceries" value={newCat}
            onChange={e => setNewCat(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCategory()}
            aria-label="New envelope name" />
          <button className="bgt-btn" onClick={addCategory}>Add envelope</button>
        </div>
      )}
    </section>
  );
}

const CHART = { W: 640, H: 280, L: 52, R: 16, T: 30, B: 34 } as const;

function niceScale(max: number, wanted = 4) {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const rough = max / wanted;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= rough) ?? 10 * mag;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);
  return { max: top, ticks };
}

const axisZar = (n: number) => (n === 0 ? 'R0' : n >= 1000 ? `R${+(n / 1000).toFixed(1)}k` : `R${Math.round(n)}`);

export function ForecastChart({ forecast, budget }: { forecast: Forecast; budget: BudgetView }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);

  const outlook = forecast.outlook ?? null;
  const series: ForecastPoint[] = outlook ? outlook.series : forecast.series;
  const month = outlook ? outlook.month : budget.month;
  const dim = outlook ? outlook.daysInMonth : budget.daysInMonth;
  const projectedTotal = outlook ? outlook.projectedTotal : forecast.projectedTotal;
  const totalLimit = outlook ? outlook.totalLimit : forecast.totalLimit;
  const overBy = outlook ? outlook.overBy : forecast.overBy;
  const markerDay = outlook ? null : budget.day || 1;
  const closed = !outlook && budget.day >= budget.daysInMonth;
  const over = overBy > 0;

  const { W, H, L, R, T, B } = CHART;
  const PW = W - L - R;
  const PH = H - T - B;
  const [yy, mm] = month.split('-').map(Number);
  const dayLabel = (d: number) => new Date(yy, mm - 1, d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
  const dayLong = (d: number) => new Date(yy, mm - 1, d).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
  const monthName = new Date(yy, mm - 1, 1).toLocaleDateString('en-ZA', { month: 'long' });

  const peak = Math.max(totalLimit, ...series.map(p => p.high ?? p.projected ?? p.actual ?? 0));
  const scale = niceScale(peak * 1.05);
  const x = (d: number) => L + ((d - 1) / Math.max(1, dim - 1)) * PW;
  const y = (v: number) => T + PH - (v / scale.max) * PH;
  const baseY = T + PH;

  const xTicks = (() => {
    const t = [1];
    for (let d = 8; d <= dim; d += 7) t.push(d);
    if (dim - t[t.length - 1] >= 3) t.push(dim);
    return t;
  })();

  const actualPts = series.filter(p => p.actual !== undefined);
  const projPts = series.filter(p => p.projected !== undefined);
  const lastActual = actualPts[actualPts.length - 1];
  const toPath = (pts: { x: number; y: number }[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');

  const actualXY = actualPts.map(p => ({ x: x(p.day), y: y(p.actual!) }));
  const projXY = [
    ...(lastActual ? [{ x: x(lastActual.day), y: y(lastActual.actual!) }] : [{ x: x(1), y: y(0) }]),
    ...projPts.map(p => ({ x: x(p.day), y: y(p.projected!) })),
  ];
  const actualPath = actualXY.length ? toPath(actualXY) : '';
  const areaPath = actualXY.length > 1
    ? `${actualPath} L${actualXY[actualXY.length - 1].x},${baseY} L${actualXY[0].x},${baseY} Z` : '';
  const projPath = projPts.length ? toPath(projXY) : '';

  const band = series.filter(p => p.high !== undefined && p.low !== undefined);
  const bandPath = band.length
    ? `M${band.map(p => `${x(p.day)},${y(p.high!)}`).join(' L')} L${[...band].reverse().map(p => `${x(p.day)},${y(p.low!)}`).join(' L')} Z`
    : '';

  const endPoint = projPts.length ? projPts[projPts.length - 1] : lastActual;
  const endX = endPoint ? x(endPoint.day) : null;
  const endY = endPoint ? y((endPoint.projected ?? endPoint.actual)!) : null;

  const asOfLabel = budget.dataAsOf ? shortDate(budget.dataAsOf) : 'Today';
  const markerX = markerDay !== null ? x(markerDay) : null;
  const markerAnchor = markerX === null ? 'middle' : markerX < L + 24 ? 'start' : markerX > W - R - 24 ? 'end' : 'middle';

  const byDay = new Map(series.map(p => [p.day, p]));
  const hp = hover !== null ? byDay.get(hover) : undefined;
  const hv = hp ? (hp.actual ?? hp.projected) : undefined;
  const hoverPct = hover !== null ? (x(hover) / W) * 100 : 0;

  const pick = (clientX: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const xv = ((clientX - rect.left) / rect.width) * W;
    const d = Math.min(dim, Math.max(1, Math.round(1 + ((xv - L) / PW) * (dim - 1))));
    setHover(byDay.has(d) ? d : null);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { setHover(null); return; }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    let d = (hover ?? markerDay ?? 1) + dir;
    while (d >= 1 && d <= dim && !byDay.has(d)) d += dir;
    if (byDay.has(d)) setHover(d);
  };

  const spentSoFar = lastActual?.actual ?? 0;
  const diff = { label: over ? 'Over by' : 'Under by', value: zar(Math.abs(overBy)), tone: over ? 'bad' : 'good' };
  const chips = outlook
    ? [
        { label: `${monthName} outlook`, value: zar(projectedTotal) },
        { label: 'Current plan', value: zar(totalLimit) },
        diff,
      ]
    : closed
      ? [{ label: 'Final spend', value: zar(projectedTotal) }, { label: 'Budget', value: zar(totalLimit) }, diff]
      : [
          { label: 'Spent so far', value: zar(spentSoFar) },
          { label: 'Forecast month-end', value: zar(projectedTotal) },
          { label: 'Budget', value: zar(totalLimit) },
          diff,
        ];

  const coverage = outlook?.basedOn.from && outlook.basedOn.to
    ? `${shortDate(outlook.basedOn.from)} – ${shortDate(outlook.basedOn.to)}` : null;

  return (
    <section className="bgt-section bgt-forecast" aria-labelledby="fc-h">
      <div className="bgt-section__head">
        <div>
          <h2 id="fc-h">Spending forecast</h2>
          <p>
            {outlook
              ? `${monthLabel(outlook.month)} outlook, if you keep spending at your ${coverage ?? 'recent'} pace.`
              : closed
                ? 'How the month played out.'
                : budget.dataAsOf
                  ? `Projected from ${shortDate(budget.dataAsOf)} using your recent pace.`
                  : 'Month-end projection based on your recent pace.'}
          </p>
        </div>
      </div>

      <div className="bgt-chart" role="group" tabIndex={0} onKeyDown={onKeyDown}
        aria-label="Forecast chart. Use the left and right arrow keys to inspect each day.">
        <div className="bgt-chart__inner">
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img"
            aria-label={`Projected month-end spend ${zar(projectedTotal)} against budget ${zar(totalLimit)}`}>
            <defs>
              <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" style={{ stopColor: 'var(--chart-actual)', stopOpacity: 0.28 }} />
                <stop offset="100%" style={{ stopColor: 'var(--chart-actual)', stopOpacity: 0 }} />
              </linearGradient>
            </defs>

            {markerX !== null && (
              <text className="bgt-chart__marker" x={markerX} y={T - 12} textAnchor={markerAnchor}>{asOfLabel}</text>
            )}

            {scale.ticks.map(t => (
              <g key={`y${t}`}>
                <line className="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
                <text className="bgt-chart__ytick" x={L - 8} y={y(t) + 3.5} textAnchor="end">{axisZar(t)}</text>
              </g>
            ))}
            {xTicks.map(d => (
              <g key={`x${d}`}>
                <line className="tick" x1={x(d)} x2={x(d)} y1={baseY} y2={baseY + 4} />
                <text className="bgt-chart__xtick" x={x(d)} y={H - 12} textAnchor="middle">{dayLabel(d)}</text>
              </g>
            ))}

            <line className="limit" x1={L} x2={W - R} y1={y(totalLimit)} y2={y(totalLimit)} />
            <text className="bgt-chart__limit-label" x={L + 6} y={y(totalLimit) - 6}>
              {outlook ? 'Plan' : 'Budget'} {zar(totalLimit)}
            </text>

            {markerX !== null && <line className="today" x1={markerX} x2={markerX} y1={T - 4} y2={baseY} />}

            {bandPath && <path className="band" d={bandPath} />}
            {areaPath && <path className="area" d={areaPath} style={{ fill: `url(#${uid}-area)` }} />}
            {actualPath && <path className="actual" d={actualPath} />}
            {projPath && <path className="projected" d={projPath} />}

            {lastActual && !outlook && (
              <circle className="dot-actual" cx={x(lastActual.day)} cy={y(lastActual.actual!)} r="4.5" />
            )}
            {endX !== null && endY !== null && (projPts.length > 0 || closed) && (
              <>
                <circle className="dot-end" cx={endX} cy={endY} r="5" />
                <text className="bgt-chart__end" x={endX - 9} y={Math.max(T + 10, endY - 10)} textAnchor="end">
                  {zar(projectedTotal)}
                </text>
              </>
            )}

            {hover !== null && hv !== undefined && (
              <>
                <line className="hover-line" x1={x(hover)} x2={x(hover)} y1={T} y2={baseY} />
                <circle className="dot-hover" cx={x(hover)} cy={y(hv)} r="4.5" />
              </>
            )}

            <rect x={L} y={T} width={PW} height={PH} fill="transparent"
              onMouseMove={e => pick(e.clientX)} onMouseLeave={() => setHover(null)}
              onTouchStart={e => pick(e.touches[0].clientX)} onTouchMove={e => pick(e.touches[0].clientX)} />
          </svg>

          {hover !== null && hp && hv !== undefined && (
            <div className={`bgt-tip${hoverPct < 22 ? ' is-left' : hoverPct > 78 ? ' is-right' : ''}`}
              style={{ left: `${hoverPct}%` }} aria-live="polite">
              <b>{dayLong(hover)}</b>
              {hp.actual !== undefined ? (
                <div className="bgt-tip__row"><i className="sw sw--actual" aria-hidden /> Spent so far <b>{zar(hp.actual)}</b></div>
              ) : (
                <>
                  <div className="bgt-tip__row"><i className="sw sw--fc" aria-hidden /> Forecast <b>{zar(hp.projected!)}</b></div>
                  {hp.low !== undefined && hp.high !== undefined && (
                    <div className="bgt-tip__row bgt-tip__row--muted">Likely range <b>{zar(hp.low)} – {zar(hp.high)}</b></div>
                  )}
                </>
              )}
              <div className="bgt-tip__row bgt-tip__row--muted">
                {zar(Math.abs(hv - totalLimit))} {hv > totalLimit ? 'over' : 'under'} {outlook ? 'plan' : 'budget'}
              </div>
            </div>
          )}
        </div>
      </div>

      <ul className="bgt-legend" aria-label="Chart legend">
        {!outlook && <li><i className="sw sw--actual" aria-hidden /> Spent</li>}
        {!closed && <li><i className="sw sw--fc" aria-hidden /> Forecast</li>}
        {!closed && bandPath && <li><i className="sw sw--band" aria-hidden /> Likely range</li>}
        <li><i className="sw sw--limit" aria-hidden /> {outlook ? 'Plan' : 'Budget'}</li>
        {!outlook && <li><i className="sw sw--marker" aria-hidden /> {budget.dataAsOf ? 'Statement end' : 'Today'}</li>}
      </ul>

      <div className="bgt-stats">
        {chips.map(c => (
          <div className={`bgt-stat${'tone' in c ? ` bgt-stat--${c.tone}` : ''}`} key={c.label}>
            <span>{c.label}</span>
            <b className="tnum">{c.value}</b>
          </div>
        ))}
      </div>

      <p className="bgt-forecast__verdict tnum">
        {outlook ? (
          <>
            At this pace you&apos;d spend <b>{zar(projectedTotal)}</b> in {monthName},{' '}
            <b style={{ color: over ? 'var(--danger)' : 'var(--success)' }}>
              {zar(Math.abs(overBy))} {over ? 'over' : 'under'}
            </b>{' '}
            your current {zar(totalLimit)} plan.
          </>
        ) : (
          <>
            {closed ? 'You spent' : "You’re on course to spend"} <b>{zar(projectedTotal)}</b>
            {closed ? '' : ' this month'},{' '}
            <b style={{ color: over ? 'var(--danger)' : 'var(--success)' }}>
              {zar(Math.abs(overBy))} {over ? 'over' : 'under'}
            </b>{' '}
            your {zar(totalLimit)} budget.
          </>
        )}
      </p>
      <details className="bgt-method">
        <summary>How this forecast is calculated</summary>
        <p>
          We combine this month’s actual average daily spend with the previous month’s daily average.
          Earlier in the month, the previous month has more weight; as more of the current month is covered,
          current spending receives more weight. Fixed envelope amounts remaining are added to the end-of-month projection.
        </p>
      </details>
    </section>
  );
}

export function Simulator({ accountId, month, budget }:
  { accountId: string; month: string; budget: BudgetView }) {
  const flexible = budget.envelopes.filter(e => e.kind === 'flexible');
  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [result, setResult] = useState<SimResult | null>(null);

  const daysLeft = budget.daysInMonth - budget.day;
  const replay = daysLeft === 0; 
  useEffect(() => {
    const changes = Object.entries(cuts).filter(([, v]) => v > 0).map(([category, cutPct]) => ({ category, cutPct }));
    if (!changes.length) return;
    const t = setTimeout(() => {
      budgetApi.simulate(accountId, month, changes).then(setResult).catch(() => setResult(null));
    }, 250);
    return () => clearTimeout(t);
  }, [cuts, accountId, month]);

  const sliders = [...flexible].sort((a, b) => b.spent - a.spent).slice(0, 6);

  return (
    <section className="bgt-panel" id="budget-simulator" aria-labelledby="sim-h">
      <h3 id="sim-h">What if…</h3>
      <p>
        {replay
          ? 'This statement covers the whole month. Slide to see what you would have saved by spending less. Nothing is saved.'
          : `Cut spending for the remaining ${daysLeft} days${budget.dataAsOf ? ` after ${shortDate(budget.dataAsOf)}` : ''} and see the impact. Nothing is saved.`}
      </p>

      {sliders.length === 0 && <p>There are no flexible envelopes to try. Add one to your plan first.</p>}

      {sliders.map(e => {
        const per = result?.perCategory.find(c => c.category === e.category);
        const delta = per ? per.before - per.after : 0;
        return (
          <div className="bgt-sim-row" key={e.id}>
            <header>
              <label htmlFor={`sim-${e.id}`}>{e.category}</label>
              <span className="tnum bgt-sim-val">
                - {cuts[e.category] ?? 0}%
                {delta > 0 && <em>saves {zar(delta)}</em>}
              </span>
            </header>
            <input id={`sim-${e.id}`} type="range" min={0} max={50} step={5} value={cuts[e.category] ?? 0}
              onChange={ev => {
                setResult(null);
                setCuts(c => ({ ...c, [e.category]: Number(ev.target.value) }));
              }} />
          </div>
        );
      })}

      {result && (
        <div className="bgt-sim-result tnum">
          <div><span>{replay ? 'Actually spent' : 'Projected now'}</span><b>{zar(result.projectedTotalBefore)}</b></div>
          <div><span>{replay ? 'With cuts' : 'With changes'}</span><b>{zar(result.projectedTotalAfter)}</b></div>
          <div><span>{replay ? "You'd have saved" : "You'd save"}</span><b className="delta">{zar(result.saved)}</b></div>
        </div>
      )}
    </section>
  );
}

export function Suggestions({ accountId, month, items, onApplied }:
  { accountId: string; month: string; items: Suggestion[]; onApplied: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = async (s: Suggestion) => {
    setError(null);
    if (s.type !== 'move_funds' || !s.from || !s.to || !s.amount) return;
    setBusy(s.id);
    try {
      await budgetApi.moveFunds(accountId, month, { from: s.from, to: s.to, amount: s.amount, reason: 'Accepted suggestion' });
      onApplied();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to apply this adjustment.');
    } finally { setBusy(null); }
  };

  const reviewTrim = () => {
    const simulator = document.getElementById('budget-simulator');
    simulator?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  return (
    <section className="bgt-panel" aria-labelledby="sg-h">
      <h3 id="sg-h">Adjustments</h3>
      <p>Small moves to keep the month on track.</p>
      {items.length === 0 ? <p>You&apos;re all on track. Nothing to adjust.</p> : (
        <ul className="bgt-suggest">
          {items.map(s => (
            <li key={s.id}>
              <span>{s.message}</span>
              {s.type === 'move_funds' && (
                <button className="bgt-link-btn" disabled={busy === s.id} onClick={() => apply(s)}>
                  {busy === s.id ? 'Moving…' : 'Apply this move'}
                </button>
              )}
              {s.type === 'trim' && (
                <button className="bgt-link-btn" onClick={reviewTrim}>Review in what-if</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="auth-error" role="alert" style={{ marginTop: '.75rem' }}>{error}</p>}
    </section>
  );
}

export function AccountSelect({ accounts, value, onChange }:
  { accounts: BudgetAccount[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <label className="bgt-account">
      <span>Account</span>
      <select value={value ?? ''} onChange={e => onChange(e.target.value)}>
        {accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.bank} ••{a.number}</option>)}
      </select>
    </label>
  );
}

const Chevron = ({ dir }: { dir: 'left' | 'right' | 'down' }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden className={dir === 'down' ? 'bgt-picker__chev' : undefined}>
    <path d={dir === 'left' ? 'M15 18l-6-6 6-6' : dir === 'right' ? 'M9 18l6-6-6-6' : 'M6 9l6 6 6-6'} />
  </svg>
);

export function MonthPicker({ value, onChange, minKey, maxKey, dataMonths = [] }:
  { value: string; onChange: (key: string) => void; minKey: string; maxKey: string; dataMonths?: string[] }) {
  const [open, setOpen] = useState(false);
  const [vy, vm] = value.split('-').map(Number);
  const [year, setYear] = useState(vy);
  const rootRef = useRef<HTMLDivElement>(null);

  const now = new Date();
  const currentKey = monthKey(now.getFullYear(), now.getMonth() + 1);
  const minYear = Number(minKey.slice(0, 4));
  const maxYear = Number(maxKey.slice(0, 4));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = (k: string) => { onChange(k); setOpen(false); };
  const latestData = dataMonths[dataMonths.length - 1];

  return (
    <div className="bgt-picker" ref={rootRef}>
      <button className="bgt-picker__arrow" aria-label="Previous month"
        disabled={value <= minKey} onClick={() => onChange(shiftMonth(value, -1))}>
        <Chevron dir="left" />
      </button>

      <button className="bgt-picker__trigger" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setYear(vy); setOpen(o => !o); }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <rect x="3" y="4" width="18" height="18" rx="3" /><path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
        <span>{MONTH_NAMES[vm - 1]} {vy}</span>
        <Chevron dir="down" />
      </button>

      <button className="bgt-picker__arrow" aria-label="Next month"
        disabled={value >= maxKey} onClick={() => onChange(shiftMonth(value, 1))}>
        <Chevron dir="right" />
      </button>

      {open && (
        <div className="bgt-picker__pop" role="dialog" aria-label="Choose month and year">
          <div className="bgt-picker__year">
            <button aria-label="Previous year" disabled={year <= minYear} onClick={() => setYear(y => y - 1)}><Chevron dir="left" /></button>
            <b className="tnum">{year}</b>
            <button aria-label="Next year" disabled={year >= maxYear} onClick={() => setYear(y => y + 1)}><Chevron dir="right" /></button>
          </div>

          <div className="bgt-picker__grid">
            {MONTH_SHORT.map((label, i) => {
              const k = monthKey(year, i + 1);
              return (
                <button key={k} disabled={k < minKey || k > maxKey}
                  className={`bgt-picker__month${k === value ? ' is-selected' : ''}${k === currentKey ? ' is-current' : ''}${dataMonths.includes(k) ? ' has-data' : ''}`}
                  aria-label={`${MONTH_NAMES[i]} ${year}`} aria-pressed={k === value} onClick={() => pick(k)}>
                  {label}
                </button>
              );
            })}
          </div>

          <div className="bgt-picker__foot">
            <span className="bgt-picker__legend"><i /> Has statement data</span>
            <div style={{ display: 'flex', gap: '1rem' }}>
              <button className="bgt-link-btn" disabled={value === currentKey} onClick={() => pick(currentKey)}>This month</button>
              {latestData && (
                <button className="bgt-link-btn" disabled={value === latestData} onClick={() => pick(latestData)}>Latest statement</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
