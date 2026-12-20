'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { budgetApi } from '../services/budgetServices';
import type { BudgetAccount, BudgetView, Forecast, Suggestion } from '../types/budget';
import { listAccounts } from '../services/accountServices';

const SELECTED_ACCOUNT_STORAGE_KEY = 'finats:selected-account-id';

export function useBudgetAccounts() {
  const [accounts, setAccounts] = useState<BudgetAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([listAccounts(), budgetApi.dataMonths()])
      .then(([{ accounts: list }, months]) => {
        if (!active) return;
        setAccounts(list.map(a => ({
          id: a.id,
          name: a.name,
          bank: a.bank,
          number: a.number,
          currency: a.currency || 'ZAR',
          months: months[a.id] ?? [],
        })));
      })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : 'Failed to load accounts'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return { accounts, loading, error };
}
export function useSelectedAccount(accounts: BudgetAccount[]) {
  const [id, setId] = useState<string | null>(null);

  useEffect(() => {
    if (!accounts.length) return;
    const timeout = window.setTimeout(() => {
      let stored: string | null = null;
      try { stored = window.localStorage.getItem(SELECTED_ACCOUNT_STORAGE_KEY); } catch { /* storage blocked */ }
      const fromUrl = new URLSearchParams(window.location.search).get('account');
      setId([fromUrl, stored].find(v => v && accounts.some(a => a.id === v)) ?? accounts[0].id);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [accounts]);

  const select = useCallback((next: string) => {
    setId(next);
    try { window.localStorage.setItem(SELECTED_ACCOUNT_STORAGE_KEY, next); } catch { /* not remembered */ }
  }, []);

  return [id, select] as const;
}

export function useBudget(accountId: string | null, month: string | null) {
  const [budget, setBudget] = useState<BudgetView | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0); 

  const load = useCallback(async () => {
    if (!accountId || !month) return;
    const run = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const [b, f, s] = await Promise.all([
        budgetApi.get(accountId, month),
        budgetApi.forecast(accountId, month),
        budgetApi.suggestions(accountId, month),
      ]);
      if (run !== latest.current) return;
      setBudget(b);
      setForecast(f);
      setSuggestions(s);
    } catch (e) {
      if (run === latest.current) setError(e instanceof Error ? e.message : 'Failed to load budget');
    } finally {
      if (run === latest.current) setLoading(false);
    }
  }, [accountId, month]);

  useEffect(() => {
    const timeout = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  return { budget, forecast, suggestions, loading, error, reload: load };
}