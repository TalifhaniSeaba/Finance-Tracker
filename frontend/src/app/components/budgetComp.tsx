'use client';
import { useEffect, useMemo, useState, useRef } from 'react';
import { budgetApi } from '../services/budgetServices';
import type { BudgetView, Envelope, Forecast, SimResult, Suggestion } from '../types/budget';

const zar = (n: number) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 }).format(n);

const PALETTE = ['var(--primary)', 'var(--accent)', 'var(--accent-strong)', 'var(--success)', 'var(--warning)'];
const STATUS_TEXT = { on_track: 'On track', watch: 'Watch', at_risk: 'At risk', over: 'Over budget' } as const;

export function BudgetHero({ budget }: { budget: BudgetView }) {
  const monthPct = (budget.day / budget.daysInMonth) * 100;
  const spentPct = budget.assigned ? Math.min(100, (budget.totalSpent / budget.assigned) * 100) : 0;
  const counts = budget.envelopes.reduce<Record<string, number>>(
    (a, e) => ({ ...a, [e.status]: (a[e.status] ?? 0) + 1 }), {});

  return (
    <section className="bgt-hero" aria-label="Budget summary">
      <div>
        <p className="bgt-hero__label">Safe to spend today</p>
        <p className="bgt-hero__figure tnum">{zar(budget.safeToSpendToday)}<small> /day</small></p>
        <p className="bgt-hero__sub">
          {zar(budget.assigned - budget.totalSpent)} left to spend with {budget.daysInMonth - budget.day} days to go.
        </p>
      </div>
      <div>
        <div className="bgt-track" role="img"
          aria-label={`${Math.round(spentPct)}% of budget spent, ${Math.round(monthPct)}% of month elapsed`}>
          <div className="bgt-track__fill" style={{ width: `${spentPct}%` }} />
          <div className="bgt-track__tick" data-label="Today" style={{ left: `${monthPct}%` }} />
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

export function AllocationPlanner({ month, budget, onSaved }:
  { month: string; budget: BudgetView; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [income, setIncome] = useState(budget.income);
  const [limits, setLimits] = useState<Record<string, number>>(
    () => Object.fromEntries(budget.envelopes.map(e => [e.category, e.limit])));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setIncome(budget.income);
    setLimits(Object.fromEntries(budget.envelopes.map(e => [e.category, e.limit])));
  }, [budget]);

  const assigned = useMemo(() => Object.values(limits).reduce((a, b) => a + b, 0), [limits]);
  const unassigned = income - assigned;

  const save = async () => {
    setSaving(true);
    try {
      await budgetApi.save(month, income,
        budget.envelopes.map(e => ({ category: e.category, kind: e.kind, limit: limits[e.category] ?? 0 })));
      setEditing(false);
      onSaved();
    } finally { setSaving(false); }
  };

  const autoAllocate = async () => {
    const { envelopes } = await budgetApi.autoAllocate(month, income);
    setLimits(Object.fromEntries(envelopes.map(e => [e.category, e.limit])));
    setEditing(true);
  };

  return (
    <section className="bgt-section" aria-labelledby="alloc-h">
      <div className="bgt-section__head">
        <div>
          <h2 id="alloc-h">Envelopes</h2>
          <p>Every rand gets a job. The tick shows where you should be by today.</p>
        </div>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
          {editing ? (
            <>
              <button className="bgt-btn" onClick={autoAllocate}>Auto-fill from history</button>
              <button className="bgt-btn" onClick={() => setEditing(false)}>Cancel</button>
              <button className="bgt-btn bgt-btn--primary" disabled={saving || unassigned < 0} onClick={save}>
                {saving ? 'Saving…' : 'Save plan'}
              </button>
            </>
          ) : <button className="bgt-btn" onClick={() => setEditing(true)}>Edit plan</button>}
        </div>
      </div>

      <div className="bgt-alloc" role="img" aria-label="Income allocation">
        {budget.envelopes.map((e, i) => (
          <span key={e.id} className="bgt-alloc__seg" title={e.category}
            style={{ width: `${income ? ((limits[e.category] ?? 0) / income) * 100 : 0}%`, background: PALETTE[i % PALETTE.length] }} />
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

      <div style={{ marginTop: '1.25rem' }}>
        {budget.envelopes.map(e => (
          <EnvelopeRow key={e.id} env={e} editing={editing} limit={limits[e.category] ?? e.limit}
            onLimit={v => setLimits(l => ({ ...l, [e.category]: v }))} />
        ))}
      </div>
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

  return (
    <section className="bgt-section bgt-forecast" aria-labelledby="fc-h">
      <div className="bgt-section__head">
        <div><h2 id="fc-h">Spending forecast</h2><p>Month-end projection based on your recent pace.</p></div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`Projected month-end spend ${zar(forecast.projectedTotal)} against budget ${zar(forecast.totalLimit)}`}>
        <line className="limit" x1={P} x2={W - P} y1={y(forecast.totalLimit)} y2={y(forecast.totalLimit)} />
        <line className="today" x1={x(budget.day || 1)} x2={x(budget.day || 1)} y1={P} y2={H - P} />
        {bandPath && <path className="band" d={bandPath} />}
        <path className="actual" d={line('actual')} />
        <path className="projected" d={line('projected')} />
      </svg>
      <p className="bgt-forecast__verdict tnum">
        You're on course to spend <b>{zar(forecast.projectedTotal)}</b> this month,{' '}
        <b style={{ color: over ? 'var(--danger)' : 'var(--success)' }}>
          {zar(Math.abs(forecast.overBy))} {over ? 'over' : 'under'}
        </b>{' '}your {zar(forecast.totalLimit)} budget.
      </p>
    </section>
  );
}

export function Simulator({ month, budget }: { month: string; budget: BudgetView }) {
  const flexible = budget.envelopes.filter(e => e.kind === 'flexible');
  const [cuts, setCuts] = useState<Record<string, number>>({});
  const [result, setResult] = useState<SimResult | null>(null);

  useEffect(() => {
    const changes = Object.entries(cuts).filter(([, v]) => v > 0).map(([category, cutPct]) => ({ category, cutPct }));
    if (!changes.length) { setResult(null); return; }
    const t = setTimeout(() => {
      budgetApi.simulate(month, changes).then(setResult).catch(() => setResult(null));
    }, 250);
    return () => clearTimeout(t);
  }, [cuts, month]);

  return (
    <section className="bgt-panel" aria-labelledby="sim-h">
      <h3 id="sim-h">What if…</h3>
      <p>Cut spending for the rest of the month and see the impact. Nothing is saved.</p>
      {flexible.slice(0, 5).map(e => (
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
          <div><span>Projected now</span><b>{zar(result.projectedTotalBefore)}</b></div>
          <div><span>With changes</span><b>{zar(result.projectedTotalAfter)}</b></div>
          <div><span>You'd save</span><b className="delta">{zar(result.saved)}</b></div>
        </div>
      )}
    </section>
  );
}

export function Suggestions({ month, items, onApplied }:
  { month: string; items: Suggestion[]; onApplied: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);

  const apply = async (s: Suggestion) => {
    if (s.type !== 'move_funds' || !s.from || !s.to || !s.amount) return;
    setBusy(s.id);
    try {
      await budgetApi.moveFunds(month, { from: s.from, to: s.to, amount: s.amount, reason: 'Accepted suggestion' });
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

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_NAMES.map(m => m.slice(0, 3));

const monthKey = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
export const shiftMonth = (k: string, delta: number) => {
  const [y, m] = k.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d.getFullYear(), d.getMonth() + 1);
};

const Chevron = ({ dir }: { dir: 'left' | 'right' | 'down' }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden className={dir === 'down' ? 'bgt-picker__chev' : undefined}>
    <path d={dir === 'left' ? 'M15 18l-6-6 6-6' : dir === 'right' ? 'M9 18l6-6-6-6' : 'M6 9l6 6 6-6'} />
  </svg>
);

export function MonthPicker({ value, onChange, minKey = '2023-01', monthsAhead = 12 }:
  { value: string; onChange: (key: string) => void; minKey?: string; monthsAhead?: number }) {
  const [open, setOpen] = useState(false);
  const [vy, vm] = value.split('-').map(Number);
  const [year, setYear] = useState(vy);
  const rootRef = useRef<HTMLDivElement>(null);

  const now = new Date();
  const currentKey = monthKey(now.getFullYear(), now.getMonth() + 1);
  const maxKey = shiftMonth(currentKey, monthsAhead);   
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
                  className={`bgt-picker__month${k === value ? ' is-selected' : ''}${k === currentKey ? ' is-current' : ''}`}
                  aria-label={`${MONTH_NAMES[i]} ${year}`} aria-pressed={k === value} onClick={() => pick(k)}>
                  {label}
                </button>
              );
            })}
          </div>

          <div className="bgt-picker__foot">
            <button className="bgt-link-btn" disabled={value === currentKey} onClick={() => pick(currentKey)}>
              Jump to this month
            </button>
          </div>
        </div>
      )}
    </div>
  );
}