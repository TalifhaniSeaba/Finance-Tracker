import { apiFetch } from '../lib/api';
import type { BudgetView, Forecast, SimChange, SimResult, Suggestion, EnvelopeInput } from '../types/budget';

const base = (m: string) => `/api/budgets/${m}`;
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

export const budgetApi = {
  get: (m: string) => apiFetch<BudgetView>(base(m)),
  save: (m: string, income: number, envelopes: EnvelopeInput[]) =>
    apiFetch<BudgetView>(base(m), { method: 'PUT', body: JSON.stringify({ income, envelopes }) }),
  autoAllocate: (m: string, income?: number) =>
    apiFetch<{ envelopes: EnvelopeInput[] }>(`${base(m)}/auto-allocate`, post({ income })),
  forecast: (m: string) => apiFetch<Forecast>(`${base(m)}/forecast`),
  simulate: (m: string, changes: SimChange[]) => apiFetch<SimResult>(`${base(m)}/simulate`, post({ changes })),
  suggestions: (m: string) => apiFetch<Suggestion[]>(`${base(m)}/suggestions`),
  moveFunds: (m: string, body: { from: string; to: string; amount: number; reason?: string }) =>
    apiFetch<BudgetView>(`${base(m)}/adjustments`, post(body)),
};