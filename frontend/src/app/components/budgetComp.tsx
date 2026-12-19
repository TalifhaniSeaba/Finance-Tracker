'use client';
import { useEffect, ReactNode, useState, useRef } from 'react';
import { budgetApi } from '../services/budgetServices';
import type { BudgetView, BudgetAccount, Envelope, Forecast, SimResult, Suggestion } from '../types/budget';


const zar = (n: number) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(n);

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });

const monthLabel = (k: string) =>
  new Date(`${k}-01T00:00:00`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' });

const PALETTE = ['var(--primary)', 'var(--accent)', 'var(--accent-strong)', 'var(--success)', 'var(--warning)'];
const STATUS_TEXT = { on_track: 'On track', watch: 'Watch', at_risk: 'At risk', over: 'Over budget' } as const;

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
  const coverage = budget.dataFrom && budget.dataAsOf ? `${shortDate(budget.dataFrom)} – ${shortDate(budget.dataAsOf)}` : null;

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

function EnvelopeRow({ env, limit, editing, onLimit }:
  { env: Envelope; limit: number; editing: boolean; onLimit: (v: number) => void }) {
  const base = limit || 1;
  const spentPct = Math.min(100, (env.spent / base) * 100);
  const tickPct = Math.min(100, (env.expectedByNow / base) * 100);

  return (
    <div className="bgt-env" data-status={env.status}>
      <div className="bgt-env__name">
        <b>{env.category}</b>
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
  const fromBudget = (): Draft =>
    Object.fromEntries(budget.envelopes.map(e => [e.category, { kind: e.kind, limit: e.limit }]));

  const [editing, setEditing] = useState(false);
  const [income, setIncome] = useState(budget.income);
  const [draft, setDraft] = useState<Draft>(fromBudget);
  const [newCat, setNewCat] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setIncome(budget.income);
    setDraft(fromBudget());
    setEditing(false);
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

  if (cats.length === 0 && !editing) {
    return (
      <section className="bgt-section" aria-labelledby="alloc-h">
        <div className="bgt-empty">
          <h3 id="alloc-h">No budget for {monthLabel(month)} yet</h3>
          <p>Build a starting plan from this account's earlier statements, then adjust any number.</p>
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
              <button className="bgt-btn" onClick={() => { setEditing(false); setDraft(fromBudget()); setIncome(budget.income); }}>Cancel</button>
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
            onLimit={v => setDraft(d => ({ ...d, [e.category]: { ...d[e.category], limit: v } }))} />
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

export function ForecastChart({ forecast, budget }: { forecast: Forecast; budget: BudgetView }) {
  const W = 600, H = 200, P = 8;
  const max = Math.max(forecast.totalLimit,
    ...forecast.series.map(p => p.high ?? p.projected ?? p.actual ?? 0)) * 1.05 || 1;
  const x = (d: number) => P + ((d - 1) / Math.max(1, budget.daysInMonth - 1)) * (W - 2 * P);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);

  const lastActual = [...forecast.series].reverse().find(p => p.actual !== undefined);
  const line = (key: 'actual' | 'projected') => {
    const pts = forecast.series.filter(p => p[key] !== undefined).map(p => ({ day: p.day, v: p[key]! }));
    if (key === 'projected' && lastActual) pts.unshift({ day: lastActual.day, v: lastActual.actual! });
    return pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.day)},${y(p.v)}`).join(' ');
  };

  const band = forecast.series.filter(p => p.high !== undefined);
  const bandPath = band.length
    ? `M${band.map(p => `${x(p.day)},${y(p.high!)}`).join(' L')} L${[...band].reverse().map(p => `${x(p.day)},${y(p.low!)}`).join(' L')} Z`
    : '';

  const over = forecast.overBy > 0;
  const closed = budget.day >= budget.daysInMonth;
  const asOfLabel = budget.dataAsOf ? shortDate(budget.dataAsOf) : 'Today';

  return (
    <section className="bgt-section bgt-forecast" aria-labelledby="fc-h">
      <div className="bgt-section__head">
        <div>
          <h2 id="fc-h">Spending forecast</h2>
          <p>
            {closed
              ? 'How the month played out.'
              : budget.dataAsOf
                ? `Projected from ${shortDate(budget.dataAsOf)} using your recent pace.`
                : 'Month-end projection based on your recent pace.'}
          </p>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Projected month-end spend ${zar(forecast.projectedTotal)} against budget ${zar(forecast.totalLimit)}`}>
        <line className="limit" x1={P} x2={W - P} y1={y(forecast.totalLimit)} y2={y(forecast.totalLimit)} />
        <line className="today" x1={x(budget.day || 1)} x2={x(budget.day || 1)} y1={P + 12} y2={H - P} />
        <text x={x(budget.day || 1)} y={P + 8} textAnchor="middle" fontSize="9" fill="var(--foreground-muted)">{asOfLabel}</text>
        {bandPath && <path className="band" d={bandPath} />}
        <path className="actual" d={line('actual')} />
        <path className="projected" d={line('projected')} />
      </svg>
      <p className="bgt-forecast__verdict tnum">
        {closed ? 'You spent' : "You're on course to spend"} <b>{zar(forecast.projectedTotal)}</b>
        {closed ? '' : ' this month'},{' '}
        <b style={{ color: over ? 'var(--danger)' : 'var(--success)' }}>
          {zar(Math.abs(forecast.overBy))} {over ? 'over' : 'under'}
        </b>{' '}
        your {zar(forecast.totalLimit)} budget.
      </p>
    </section>
  );
}

export function Simulator({ accountId, month, budget }:
  { accountId: string; month: string; budget: BudgetView }) {
  const flexible = budget.envelopes.filter(e => e.kind === 'flexible');
  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [result, setResult] = useState<SimResult | null>(null);

  const daysLeft = budget.daysInMonth - budget.day;
  const replay = daysLeft === 0; // the statement covers the whole month: show what you would have saved

  useEffect(() => {
    const changes = Object.entries(cuts).filter(([, v]) => v > 0).map(([category, cutPct]) => ({ category, cutPct }));
    if (!changes.length) { setResult(null); return; }
    const t = setTimeout(() => {
      budgetApi.simulate(accountId, month, changes).then(setResult).catch(() => setResult(null));
    }, 250);
    return () => clearTimeout(t);
  }, [cuts, accountId, month]);

  const sliders = [...flexible].sort((a, b) => b.spent - a.spent).slice(0, 6);

  return (
    <section className="bgt-panel" aria-labelledby="sim-h">
      <h3 id="sim-h">What if…</h3>
      <p>
        {replay
          ? 'This statement covers the whole month. Slide to see what you would have saved by spending less. Nothing is saved.'
          : `Cut spending for the remaining ${daysLeft} days${budget.dataAsOf ? ` after ${shortDate(budget.dataAsOf)}` : ''} and see the impact. Nothing is saved.`}
      </p>

      {sliders.length === 0 && <p>There are no flexible envelopes to try. Add one to your plan first.</p>}

      {sliders.map(e => (
        <div className="bgt-sim-row" key={e.id}>
          <header>
            <label htmlFor={`sim-${e.id}`}>{e.category}</label>
            <span className="tnum">−{cuts[e.category] ?? 0}%</span>
          </header>
          <input id={`sim-${e.id}`} type="range" min={0} max={50} step={5} value={cuts[e.category] ?? 0}
            onChange={ev => setCuts(c => ({ ...c, [e.category]: Number(ev.target.value) }))} />
        </div>
      ))}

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

  const apply = async (s: Suggestion) => {
    if (s.type !== 'move_funds' || !s.from || !s.to || !s.amount) return;
    setBusy(s.id);
    try {
      await budgetApi.moveFunds(accountId, month, { from: s.from, to: s.to, amount: s.amount, reason: 'Accepted suggestion' });
      onApplied();
    } finally { setBusy(null); }
  };

  return (
    <section className="bgt-panel" aria-labelledby="sg-h">
      <h3 id="sg-h">Adjustments</h3>
      <p>Small moves to keep the month on track.</p>
      {items.length === 0 ? <p>You're all on track. Nothing to adjust.</p> : (
        <ul className="bgt-suggest">
          {items.map(s => (
            <li key={s.id}>
              <span>{s.message}</span>
              {s.type === 'move_funds' && (
                <button className="bgt-link-btn" disabled={busy === s.id} onClick={() => apply(s)}>
                  {busy === s.id ? 'Moving…' : 'Apply this move'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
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

  useEffect(() => { if (open) setYear(vy); }, [open, vy]);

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
        onClick={() => setOpen(o => !o)}>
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