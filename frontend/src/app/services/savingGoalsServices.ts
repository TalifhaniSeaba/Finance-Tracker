import { supabase } from "../../../lib/supabase";


const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000";

export type GoalStatus = "active" | "completed" | "paused" | "archived";
export type GoalCategory =
  | "emergency"
  | "education"
  | "travel"
  | "technology"
  | "home"
  | "vehicle"
  | "wedding"
  | "family"
  | "health"
  | "retirement"
  | "investment"
  | "gifts"
  | "personal"
  | "other";
export type GoalPriority = "low" | "medium" | "high";
export type GoalFrequency = "weekly" | "monthly" | "custom";
export type ContributionKind = "initial" | "deposit" | "withdrawal" | "adjustment";
export type ContributionSource = "manual" | "bank" | "auto";
export type ReminderState = "none" | "scheduled" | "soon" | "due" | "overdue";

export interface Goal {
  id: string;
  name: string;
  category: GoalCategory;
  icon: string;
  priority: GoalPriority;
  status: GoalStatus;
  targetAmount: number;
  currentAmount: number;
  initialAmount: number;
  remainingAmount: number;
  progressPercent: number;
  targetDate: string | null;
  frequency: GoalFrequency;
  customIntervalDays: number | null;
  contributionAmount: number | null;
  monthlyContribution: number;
  suggestedMonthly: number;
  accountId: string | null;
  accountName: string | null;
  reminderEnabled: boolean;
  autoEnabled: boolean;
  autoAmount: number | null;
  autoSupported: boolean;
  reminder: { state: ReminderState; dueDate: string | null };
  verifiedAmount: number;
  manualAmount: number;
  milestonesReached: number;
  milestonesTotal: number;
  nextMilestone: { percent: number; amount: number } | null;
  completedAt: string | null;
  createdAt: string;
}

export interface Contribution {
  id: string;
  kind: ContributionKind;
  source: ContributionSource;
  amount: number;
  date: string;
  note: string | null;
  transactionId: string | null;
  createdAt: string;
}

export interface Milestone {
  id: string;
  percent: number;
  amount: number;
  reachedAt: string | null;
}

export interface GoalDetail {
  goal: Goal;
  contributions: Contribution[];
  milestones: Milestone[];
}

export interface MutationResult {
  detail: GoalDetail;
  achievements: number[];
  completed: boolean;
}

export interface GoalAccount {
  id: string;
  name: string;
  last4: string | null;
  currency: string;
}

export interface LinkCandidate {
  id: string;
  date: string;
  description: string;
  counterparty: string | null;
  amount: number;
}

export interface GoalInput {
  name?: string;
  category?: GoalCategory;
  targetAmount?: number;
  initialAmount?: number;
  targetDate?: string | null;
  frequency?: GoalFrequency;
  customIntervalDays?: number | null;
  contributionAmount?: number | null;
  priority?: GoalPriority;
  accountId?: string | null;
  reminderEnabled?: boolean;
  autoEnabled?: boolean;
  autoAmount?: number | null;
}

export interface ContributionInput {
  kind: Exclude<ContributionKind, "initial">;
  amount: number;
  date: string;
  note?: string;
  transactionId?: string;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token =
    sessionData.session?.access_token ??
    (typeof window !== "undefined" ? window.localStorage.getItem("access_token") : null);

  const response = await fetch(`${API_URL}/api/savings-goals${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });

  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error ?? "Request failed. Please try again.");
  return json.data as T;
}

const body = (value: unknown) => JSON.stringify(value);

export const listGoals = () => request<Goal[]>("");
export const listGoalAccounts = () => request<GoalAccount[]>("/accounts");
export const syncAutoContributions = () => request<{ allocated: number }>("/sync", { method: "POST" });
export const getGoal = (id: string) => request<GoalDetail>(`/${id}`);
export const createGoal = (input: GoalInput) => request<MutationResult>("", { method: "POST", body: body(input) });
export const updateGoal = (id: string, input: GoalInput) =>
  request<MutationResult>(`/${id}`, { method: "PATCH", body: body(input) });
export const setGoalStatus = (id: string, status: GoalStatus) =>
  request<MutationResult>(`/${id}/status`, { method: "POST", body: body({ status }) });
export const deleteGoal = (id: string) => request<{ deleted: boolean }>(`/${id}`, { method: "DELETE" });
export const listLinkCandidates = (id: string) => request<LinkCandidate[]>(`/${id}/link-candidates`);
export const addContribution = (id: string, input: ContributionInput) =>
  request<MutationResult>(`/${id}/contributions`, { method: "POST", body: body(input) });
export const updateContribution = (
  id: string,
  contributionId: string,
  input: { note?: string | null; transactionId?: string | null },
) => request<MutationResult>(`/${id}/contributions/${contributionId}`, { method: "PATCH", body: body(input) });
export const deleteContribution = (id: string, contributionId: string) =>
  request<MutationResult>(`/${id}/contributions/${contributionId}`, { method: "DELETE" });