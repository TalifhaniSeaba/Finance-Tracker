'use client';
import { useState } from 'react';
import { useBudget } from '../hooks/budgetHooks';
import {
  BudgetHero, AllocationPlanner, ForecastChart, Simulator, Suggestions,
} from '../components/budgetComp';

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const shift = (m: string, delta: number) => {
  const [y, mo] = m.split('-').map(Number);
  return key(new Date(y, mo - 1 + delta, 1));
};
const label = (m: string) =>
  new Date(`${m}-01T00:00:00`).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' });

export default function BudgetPage() {
  const [month, setMonth] = useState(key(new Date()));
  const { budget, forecast, suggestions, loading, error, reload } = useBudget(month);

  return (
    <main className="bgt">
      <header className="bgt-top">
        <div>
          <p className="dashboard-kicker">Plan &amp; pace</p>
          <h1>Budget</h1>
        </div>
        <div className="bgt-stepper" role="group" aria-label="Select month">
          <button aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}>‹</button>
          <span>{label(month)}</span>
          <button aria-label="Next month" onClick={() => setMonth(shift(month, 1))}>›</button>
        </div>
      </header>

      {error && <p className="auth-error" role="alert">{error}</p>}

      {loading || !budget ? (
        <div className="bgt-skeleton" style={{ height: '18rem', marginTop: '2rem' }} />
      ) : (
        <>
          <BudgetHero budget={budget} />
          <div className="bgt-layout">
            <div>
              {forecast && <ForecastChart forecast={forecast} budget={budget} />}
              <AllocationPlanner month={month} budget={budget} onSaved={reload} />
            </div>
            <aside className="bgt-rail">
              <Simulator month={month} budget={budget} />
              <Suggestions month={month} items={suggestions} onApplied={reload} />
            </aside>
          </div>
        </>
      )}
    </main>
  );
}