'use client';
import { useCallback, useEffect, useState } from 'react';
import { budgetApi } from '../services/budgetServices';
import type { BudgetView, Forecast, Suggestion } from '../types/budget';

export function useBudget(month: string) {
  const [budget, setBudget] = useState<BudgetView | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, f, s] = await Promise.all([
        budgetApi.get(month), budgetApi.forecast(month), budgetApi.suggestions(month),
      ]);
      setBudget(b); setForecast(f); setSuggestions(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load budget');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => { void load(); }, [load]);

  return { budget, forecast, suggestions, loading, error, reload: load };
}