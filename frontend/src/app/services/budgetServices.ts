import { apiFetch } from '../lib/api';
import type { BudgetView, Forecast, SimChange, SimResult, Suggestion, EnvelopeInput } from '../types/budget';


const base = (account: string, month: string) => `/api/budgets/${account}/${month}`;
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const budgetApi = {
  dataMonths: () => apiFetch<Record<string, string[]>>('/api/budgets/months'),

  get: (a: string, m: string) => apiFetch<BudgetView>(base(a, m)),

  save: (a: string, m: string, income: number, envelopes: EnvelopeInput[]) =>
    apiFetch<BudgetView>(base(a, m), { method: 'PUT', body: JSON.stringify({ income, envelopes }) }),

  autoAllocate: (a: string, m: string, income?: number) =>
    apiFetch<{ envelopes: EnvelopeInput[]; income: number }>(`${base(a, m)}/auto-allocate`, post({ income })),

  forecast: (a: string, m: string) => apiFetch<Forecast>(`${base(a, m)}/forecast`),

  simulate: (a: string, m: string, changes: SimChange[]) =>
    apiFetch<SimResult>(`${base(a, m)}/simulate`, post({ changes })),

  suggestions: (a: string, m: string) => apiFetch<Suggestion[]>(`${base(a, m)}/suggestions`),

  moveFunds: (a: string, m: string, body: { from: string; to: string; amount: number; reason?: string }) =>
    apiFetch<BudgetView>(`${base(a, m)}/adjustments`, post(body)),
};