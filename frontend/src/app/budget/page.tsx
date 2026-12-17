'use client';
import { useState } from 'react';
import { useBudget } from '../hooks/budgetHooks';
import {
  BudgetHero, AllocationPlanner, ForecastChart, Simulator, Suggestions, MonthPicker,
} from '../components/budgetComp';
import  DashboardNavbar from '../components/DashboardNavbar'; 
const currentKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export default function BudgetPage() {
  const [month, setMonth] = useState(currentKey());
  const { budget, forecast, suggestions, loading, error, reload } = useBudget(month);

  return (
    <div className="dashboard-shell">
      <DashboardNavbar />

      <main className="dashboard-main">
        <section className="bgt">
          <header className="bgt-top">
            <div>
              <p className="dashboard-kicker">Plan &amp; pace</p>
              <h1>Budget</h1>
            </div>
            <MonthPicker value={month} onChange={setMonth} />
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
        </section>
      </main>
    </div>
  );
}