export type EnvelopeStatus = 'on_track' | 'watch' | 'at_risk' | 'over';
export type EnvelopeKind = 'fixed' | 'flexible';

export interface Envelope {
  id: string;
  category: string;
  kind: EnvelopeKind;
  limit: number;
  spent: number;
  remaining: number;
  expectedByNow: number;
  projected: number;
  dailySafe: number;
  status: EnvelopeStatus;
}

export interface BudgetView {
  month: string;
  income: number;
  assigned: number;
  unassigned: number;
  totalSpent: number;
  safeToSpendToday: number;
  day: number;             
  daysInMonth: number;
  startDay: number;        
  envelopes: Envelope[];
  txCount: number;
  unclassifiedCount: number;
  dataFrom: string | null; 
  dataAsOf: string | null; 
  isStale: boolean;        
}

export interface BudgetAccount {
  id: string;
  name: string;
  bank: string;
  number: string;   
  currency: string;
  months: string[]; 
}

export interface Outlook {
  month: string;
  daysInMonth: number;
  series:{day:number; projected: number; low: number; high: number}[];
  projectedTotal:number;
  totalLimit:number;
  overBy:number;
  basedOn:{ from: string | null; 
    to: string | null;
  }

}  

export interface EnvelopeInput { category: string; kind: EnvelopeKind; limit: number }

export interface ForecastPoint { day: number; actual?: number; projected?: number; low?: number; high?: number }
export interface Forecast { series: ForecastPoint[]; projectedTotal: number; totalLimit: number; overBy: number; outlook?: Outlook | null; }

export interface SimChange { category: string; cutPct: number }
export interface SimResult {
  mode: 'forward' | 'replay'; 
    projectedTotalBefore: number;
  projectedTotalAfter: number;
  saved: number;
  perCategory: { category: string; before: number; after: number; status: EnvelopeStatus }[];
}

export interface Suggestion {
  id: string;
  type: 'move_funds' | 'trim';
  message: string;
  from?: string;
  to?: string;
  amount?: number;
  category?: string;
}