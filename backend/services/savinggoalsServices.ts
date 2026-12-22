import { supabase } from "../src/config/supabase";


export class ServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const CATEGORIES = [
  "emergency",
  "education",
  "travel",
  "technology",
  "home",
  "vehicle",
  "wedding",
  "family",
  "health",
  "retirement",
  "investment",
  "gifts",
  "personal",
  "other",
] as const;
export const PRIORITIES = ["low", "medium", "high"] as const;
export const FREQUENCIES = ["weekly", "monthly", "custom"] as const;
export const STATUSES = ["active", "completed", "paused", "archived"] as const;
const KINDS = ["deposit", "withdrawal", "adjustment"] as const;
const MILESTONE_PERCENTS = [25, 50, 75, 100];
const DAY_MS = 86_400_000;
const DAYS_PER_MONTH = 30.4375;
const MAX_AMOUNT = 100_000_000;
const MAX_GOAL_YEARS = 50;

type GoalRow = Record<string, any>;
type ContributionRow = Record<string, any>;
type MilestoneRow = Record<string, any>;

export type ReminderState = "none" | "scheduled" | "soon" | "due" | "overdue";

export interface GoalDTO {
  id: string;
  name: string;
  category: string;
  icon: string;
  priority: string;
  status: string;
  targetAmount: number;
  currentAmount: number;
  initialAmount: number;
  remainingAmount: number;
  progressPercent: number;
  targetDate: string | null;
  frequency: string;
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

export interface ContributionDTO {
  id: string;
  kind: string;
  source: string;
  amount: number;
  date: string;
  note: string | null;
  transactionId: string | null;
  createdAt: string;
}

export interface MilestoneDTO {
  id: string;
  percent: number;
  amount: number;
  reachedAt: string | null;
}

export interface GoalDetail {
  goal: GoalDTO;
  contributions: ContributionDTO[];
  milestones: MilestoneDTO[];
}

export interface MutationResult {
  detail: GoalDetail;
  achievements: number[];
  completed: boolean;
}


const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number): number => Math.round(n * 100) / 100;

export const todayISO = (): string => new Date().toISOString().slice(0, 10);
const toDate = (iso: string): Date => new Date(`${iso.slice(0, 10)}T00:00:00Z`);
export const diffDays = (a: string, b: string): number =>
  Math.round((toDate(a).getTime() - toDate(b).getTime()) / DAY_MS);
export const addDays = (iso: string, days: number): string =>
  new Date(toDate(iso).getTime() + days * DAY_MS).toISOString().slice(0, 10);
export const addMonths = (iso: string, months: number): string => {
  const d = toDate(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
};

export function monthlyEquivalent(
  frequency: string,
  amount: number | null,
  intervalDays: number | null,
): number {
  if (!amount || amount <= 0) return 0;
  if (frequency === "weekly") return round2((amount * 52) / 12);
  if (frequency === "custom") {
    return intervalDays && intervalDays > 0 ? round2((amount * DAYS_PER_MONTH) / intervalDays) : 0;
  }
  return round2(amount);
}

export function suggestedMonthly(
  remaining: number,
  targetDate: string | null,
  today: string = todayISO(),
): number {
  if (remaining <= 0 || !targetDate) return 0;
  const months = diffDays(targetDate, today) / DAYS_PER_MONTH;
  return round2(months <= 1 ? remaining : remaining / months);
}

export function computeReminder(args: {
  enabled: boolean;
  status: string;
  frequency: string;
  intervalDays: number | null;
  amount: number | null;
  remaining: number;
  lastDepositDate: string | null;
  createdDate: string;
  today?: string;
}): { state: ReminderState; dueDate: string | null } {
  const today = args.today ?? todayISO();
  if (!args.enabled || args.status !== "active" || !args.amount || args.remaining <= 0) {
    return { state: "none", dueDate: null };
  }
  const base = args.lastDepositDate ?? args.createdDate;
  let due: string;
  if (args.frequency === "weekly") due = addDays(base, 7);
  else if (args.frequency === "custom") due = addDays(base, args.intervalDays && args.intervalDays > 0 ? args.intervalDays : 30);
  else due = addMonths(base, 1);

  const diff = diffDays(due, today);
  if (diff < 0) return { state: "overdue", dueDate: due };
  if (diff === 0) return { state: "due", dueDate: due };
  if (diff <= 3) return { state: "soon", dueDate: due };
  return { state: "scheduled", dueDate: due };
}


function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new ServiceError(500, res.error.message);
  return res.data as T;
}

async function loadGoal(userId: string, goalId: string): Promise<GoalRow> {
  const res = await supabase
    .from("savings_goals")
    .select("*")
    .eq("id", goalId)
    .eq("user_id", userId)
    .maybeSingle();
  const goal = must<GoalRow | null>(res as any);
  if (!goal) throw new ServiceError(404, "Goal not found.");
  return goal;
}

async function latestTransactionDate(accountId: string | null): Promise<string> {
  if (!accountId) return todayISO();
  const res = await supabase
    .from("transactions")
    .select("transaction_date")
    .eq("account_id", accountId)
    .order("transaction_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  const row = must<{ transaction_date: string } | null>(res as any);
  return row?.transaction_date ?? todayISO();
}

function toGoalDTO(
  goal: GoalRow,
  contributions: ContributionRow[],
  milestones: MilestoneRow[],
  accountName: string | null,
): GoalDTO {
  const target = num(goal.target_amount);
  const current = num(goal.current_amount);
  const remaining = round2(Math.max(0, target - current));
  const deposits = contributions
    .filter((c) => c.kind === "deposit")
    .map((c) => String(c.contribution_date))
    .sort();
  const lastDeposit = deposits.length ? deposits[deposits.length - 1] : null;

  const verified = contributions.filter((c) => c.transaction_id).reduce((s, c) => s + num(c.amount), 0);
  const manual = contributions.filter((c) => !c.transaction_id).reduce((s, c) => s + num(c.amount), 0);

  const sorted = [...milestones].sort((a, b) => a.percent - b.percent);
  const next = sorted.find((m) => !m.reached_at) ?? null;

  const contributionAmount = goal.contribution_amount == null ? null : num(goal.contribution_amount);

  return {
    id: goal.id,
    name: goal.name,
    category: goal.category,
    icon: goal.icon,
    priority: goal.priority,
    status: goal.status,
    targetAmount: target,
    currentAmount: current,
    initialAmount: num(goal.initial_amount),
    remainingAmount: remaining,
    progressPercent: target > 0 ? Math.min(100, round2((current / target) * 100)) : 0,
    targetDate: goal.target_date ?? null,
    frequency: goal.contribution_frequency,
    customIntervalDays: goal.custom_interval_days ?? null,
    contributionAmount,
    monthlyContribution: monthlyEquivalent(goal.contribution_frequency, contributionAmount, goal.custom_interval_days),
    suggestedMonthly: suggestedMonthly(remaining, goal.target_date ?? null),
    accountId: goal.account_id ?? null,
    accountName,
    reminderEnabled: !!goal.reminder_enabled,
    autoEnabled: !!goal.auto_enabled,
    autoAmount: goal.auto_amount == null ? null : num(goal.auto_amount),
    autoSupported: !!goal.account_id,
    reminder: computeReminder({
      enabled: !!goal.reminder_enabled,
      status: goal.status,
      frequency: goal.contribution_frequency,
      intervalDays: goal.custom_interval_days ?? null,
      amount: contributionAmount,
      remaining,
      lastDepositDate: lastDeposit,
      createdDate: String(goal.created_at).slice(0, 10),
    }),
    verifiedAmount: round2(Math.max(0, verified)),
    manualAmount: round2(Math.max(0, manual)),
    milestonesReached: sorted.filter((m) => m.reached_at).length,
    milestonesTotal: sorted.length,
    nextMilestone: next ? { percent: next.percent, amount: num(next.amount) } : null,
    completedAt: goal.completed_at ?? null,
    createdAt: goal.created_at,
  };
}

const toContributionDTO = (c: ContributionRow): ContributionDTO => ({
  id: c.id,
  kind: c.kind,
  source: c.source,
  amount: num(c.amount),
  date: String(c.contribution_date).slice(0, 10),
  note: c.note ?? null,
  transactionId: c.transaction_id ?? null,
  createdAt: c.created_at,
});

const toMilestoneDTO = (m: MilestoneRow): MilestoneDTO => ({
  id: m.id,
  percent: m.percent,
  amount: num(m.amount),
  reachedAt: m.reached_at ?? null,
});

async function accountNameFor(userId: string, accountId: string | null): Promise<string | null> {
  if (!accountId) return null;
  const res = await supabase
    .from("bank_accounts")
    .select("name")
    .eq("id", accountId)
    .eq("user_id", userId)
    .maybeSingle();
  return must<{ name: string } | null>(res as any)?.name ?? null;
}


export async function listAccounts(userId: string) {
  const res = await supabase
    .from("bank_accounts")
    .select("id, name, account_last4, currency, status")
    .eq("user_id", userId)
    .neq("status", "disconnected")
    .order("created_at", { ascending: true });
  return must<any[]>(res as any).map((a) => ({
    id: a.id,
    name: a.name,
    last4: a.account_last4 ?? null,
    currency: a.currency,
  }));
}

export async function listGoals(userId: string): Promise<GoalDTO[]> {
  const goals = must<GoalRow[]>(
    (await supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })) as any,
  );
  if (!goals.length) return [];

  const [contribs, milestones, accounts] = await Promise.all([
    supabase
      .from("goal_contributions")
      .select("goal_id, kind, amount, contribution_date, transaction_id")
      .eq("user_id", userId),
    supabase.from("goal_milestones").select("*").eq("user_id", userId),
    supabase.from("bank_accounts").select("id, name").eq("user_id", userId),
  ]);

  const contribRows = must<ContributionRow[]>(contribs as any);
  const milestoneRows = must<MilestoneRow[]>(milestones as any);
  const accountMap = new Map(must<any[]>(accounts as any).map((a) => [a.id, a.name as string]));

  return goals.map((g) =>
    toGoalDTO(
      g,
      contribRows.filter((c) => c.goal_id === g.id),
      milestoneRows.filter((m) => m.goal_id === g.id),
      g.account_id ? accountMap.get(g.account_id) ?? null : null,
    ),
  );
}

export async function getGoalDetail(userId: string, goalId: string): Promise<GoalDetail> {
  const goal = await loadGoal(userId, goalId);
  const [contribs, milestones, accountName] = await Promise.all([
    supabase
      .from("goal_contributions")
      .select("*")
      .eq("goal_id", goalId)
      .order("contribution_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("goal_milestones").select("*").eq("goal_id", goalId).order("percent", { ascending: true }),
    accountNameFor(userId, goal.account_id),
  ]);
  const contribRows = must<ContributionRow[]>(contribs as any);
  const milestoneRows = must<MilestoneRow[]>(milestones as any);
  return {
    goal: toGoalDTO(goal, contribRows, milestoneRows, accountName),
    contributions: contribRows.map(toContributionDTO),
    milestones: milestoneRows.map(toMilestoneDTO),
  };
}

export async function listLinkCandidates(userId: string, goalId: string) {
  const goal = await loadGoal(userId, goalId);
  if (!goal.account_id) return [];

  const latest = await latestTransactionDate(goal.account_id);
  const since = addDays(latest, -90);

  const [txRes, linkedRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, transaction_date, description, counterparty, amount, transaction_type")
      .eq("user_id", userId)
      .eq("account_id", goal.account_id)
      .in("transaction_type", ["expense", "transfer"])
      .gte("transaction_date", since)
      .order("transaction_date", { ascending: false })
      .limit(60),
    supabase.from("goal_contributions").select("transaction_id").eq("user_id", userId).not("transaction_id", "is", null),
  ]);

  const linked = new Set(must<any[]>(linkedRes as any).map((r) => r.transaction_id));
  return must<any[]>(txRes as any)
    .filter((t) => !linked.has(t.id))
    .slice(0, 40)
    .map((t) => ({
      id: t.id,
      date: String(t.transaction_date).slice(0, 10),
      description: t.description,
      counterparty: t.counterparty ?? null,
      amount: round2(Math.abs(num(t.amount))),
    }));
}


const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Parses a money value: finite, at most 2 decimals, within [min, MAX_AMOUNT]. */
function parseMoney(value: unknown, label: string, min = 0.01): number {
  const n = typeof value === "string" ? Number(value.trim()) : Number(value);
  if (value === null || value === undefined || value === "" || !Number.isFinite(n)) {
    throw new ServiceError(400, `${label} must be a number.`);
  }
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) {
    throw new ServiceError(400, `${label} can have at most 2 decimal places.`);
  }
  if (n < min) {
    throw new ServiceError(400, min === 0 ? `${label} can't be negative.` : `${label} must be greater than zero.`);
  }
  if (n > MAX_AMOUNT) throw new ServiceError(400, `${label} can't be more than R100 000 000.`);
  return round2(n);
}

async function assertOwnAccount(userId: string, accountId: string) {
  const res = await supabase
    .from("bank_accounts")
    .select("id")
    .eq("id", accountId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!must<any>(res as any)) throw new ServiceError(400, "Linked account not found.");
}

async function parseGoalInput(
  userId: string,
  body: Record<string, any>,
  isCreate: boolean,
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const has = (k: string) => body[k] !== undefined;

  if (isCreate || has("name")) {
    const name = String(body.name ?? "").trim();
    if (name.length < 2) throw new ServiceError(400, "Goal name must be at least 2 characters.");
    if (name.length > 80) throw new ServiceError(400, "Goal name must be 80 characters or fewer.");
    out.name = name;
  }
  if (isCreate || has("category")) {
    const category = body.category ?? "other";
    if (!(CATEGORIES as readonly string[]).includes(category)) throw new ServiceError(400, "Invalid category.");
    out.category = category;
  }
  if (has("icon")) out.icon = String(body.icon || "target").slice(0, 8);
  if (isCreate || has("targetAmount")) out.target_amount = parseMoney(body.targetAmount, "Target amount");

  if (has("targetDate")) {
    if (body.targetDate === null || body.targetDate === "") out.target_date = null;
    else {
      const date = String(body.targetDate);
      if (!ISO_DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
        throw new ServiceError(400, "Invalid target date.");
      }
      if (isCreate && date <= todayISO()) throw new ServiceError(400, "Target date must be in the future.");
      if (date > addMonths(todayISO(), MAX_GOAL_YEARS * 12)) {
        throw new ServiceError(400, `Target date must be within ${MAX_GOAL_YEARS} years.`);
      }
      out.target_date = date;
    }
  }
  if (isCreate || has("frequency")) {
    const frequency = body.frequency ?? "monthly";
    if (!(FREQUENCIES as readonly string[]).includes(frequency)) throw new ServiceError(400, "Invalid contribution frequency.");
    out.contribution_frequency = frequency;
    if (frequency === "custom") {
      const days = Number(body.customIntervalDays);
      if (!Number.isInteger(days) || days < 1 || days > 365) {
        throw new ServiceError(400, "Custom interval must be a whole number of days between 1 and 365.");
      }
      out.custom_interval_days = days;
    } else {
      out.custom_interval_days = null;
    }
  }
  if (has("contributionAmount")) {
    out.contribution_amount =
      body.contributionAmount === null || body.contributionAmount === ""
        ? null
        : parseMoney(body.contributionAmount, "Contribution amount");
  }
  if (isCreate || has("priority")) {
    const priority = body.priority ?? "medium";
    if (!(PRIORITIES as readonly string[]).includes(priority)) throw new ServiceError(400, "Invalid priority.");
    out.priority = priority;
  }
  if (has("accountId")) {
    if (!body.accountId) out.account_id = null;
    else {
      await assertOwnAccount(userId, String(body.accountId));
      out.account_id = body.accountId;
    }
  }
  if (has("reminderEnabled")) out.reminder_enabled = !!body.reminderEnabled;
  if (has("autoEnabled")) out.auto_enabled = !!body.autoEnabled;
  if (has("autoAmount")) {
    out.auto_amount =
      body.autoAmount === null || body.autoAmount === "" ? null : parseMoney(body.autoAmount, "Automatic amount");
  }
  return out;
}

function assertPlanRules(merged: Record<string, any>) {
  const target = num(merged.target_amount);
  if (merged.contribution_amount != null && num(merged.contribution_amount) > target) {
    throw new ServiceError(400, "A single contribution can't be more than the target amount.");
  }
  if (merged.auto_enabled) {
    if (!merged.account_id || !(num(merged.auto_amount) > 0)) {
      throw new ServiceError(400, "Automatic contributions need a linked account and an amount.");
    }
    if (num(merged.auto_amount) > target) {
      throw new ServiceError(400, "The automatic amount can't be more than the target amount.");
    }
  }
}

async function loadLinkableTransaction(userId: string, goal: GoalRow, transactionId: string) {
  const res = await supabase
    .from("transactions")
    .select("id, account_id")
    .eq("id", transactionId)
    .eq("user_id", userId)
    .maybeSingle();
  const tx = must<any>(res as any);
  if (!tx) throw new ServiceError(404, "Bank transaction not found.");
  if (!goal.account_id || tx.account_id !== goal.account_id) {
    throw new ServiceError(400, "The transaction must be on this goal's linked account.");
  }
  const used = must<any[]>(
    (await supabase.from("goal_contributions").select("id").eq("transaction_id", transactionId).limit(1)) as any,
  );
  if (used.length) throw new ServiceError(409, "That bank transaction is already linked to a contribution.");
  return tx;
}


async function recalculate(userId: string, goalId: string, reopen: boolean) {
  const goal = await loadGoal(userId, goalId);
  const rows = must<any[]>((await supabase.from("goal_contributions").select("amount").eq("goal_id", goalId)) as any);
  const current = round2(rows.reduce((sum, r) => sum + num(r.amount), 0));
  const target = num(goal.target_amount);
  const nowIso = new Date().toISOString();

  const milestones = must<MilestoneRow[]>(
    (await supabase.from("goal_milestones").select("*").eq("goal_id", goalId)) as any,
  );
  const achievements: number[] = [];
  for (const m of milestones) {
    if (!m.reached_at && current >= num(m.amount)) {
      must(
        (await supabase.from("goal_milestones").update({ reached_at: nowIso }).eq("id", m.id)) as any,
      );
      achievements.push(m.percent);
    }
  }

  const patch: Record<string, unknown> = { current_amount: current, updated_at: nowIso };
  let completed = false;
  if (goal.status === "active" && current >= target) {
    patch.status = "completed";
    patch.completed_at = nowIso;
    completed = true;
  } else if (goal.status === "completed" && reopen && current < target) {
    patch.status = "active";
    patch.completed_at = null;
  }
  must((await supabase.from("savings_goals").update(patch).eq("id", goalId)) as any);
  return { achievements, completed };
}

async function finish(userId: string, goalId: string, reopen: boolean): Promise<MutationResult> {
  const { achievements, completed } = await recalculate(userId, goalId, reopen);
  return { detail: await getGoalDetail(userId, goalId), achievements, completed };
}

async function syncMilestoneAmounts(goalId: string, target: number) {
  const milestones = must<MilestoneRow[]>(
    (await supabase.from("goal_milestones").select("id, percent").eq("goal_id", goalId)) as any,
  );
  for (const m of milestones) {
    must(
      (await supabase
        .from("goal_milestones")
        .update({ amount: round2((target * m.percent) / 100) })
        .eq("id", m.id)) as any,
    );
  }
}


export async function createGoal(userId: string, body: Record<string, any>): Promise<MutationResult> {
  const fields = await parseGoalInput(userId, body, true);

  const initial =
    body.initialAmount === undefined || body.initialAmount === "" || body.initialAmount === null
      ? 0
      : parseMoney(body.initialAmount, "Amount already saved", 0);
  if (initial >= num(fields.target_amount)) {
    throw new ServiceError(400, "Amount already saved must be less than the target amount.");
  }

  const merged = { auto_enabled: false, ...fields } as Record<string, any>;
  assertPlanRules(merged);

  const existing = must<any[]>(
    (await supabase.from("savings_goals").select("name").eq("user_id", userId).neq("status", "archived")) as any,
  );
  const wanted = String(fields.name).toLowerCase();
  if (existing.some((g) => String(g.name).trim().toLowerCase() === wanted)) {
    throw new ServiceError(409, "You already have a goal with that name.");
  }

  const insert: Record<string, unknown> = {
    user_id: userId,
    status: "active",
    current_amount: 0,
    initial_amount: initial,
    ...fields,
  };
  if (merged.auto_enabled) insert.auto_synced_through = await latestTransactionDate(merged.account_id ?? null);

  const goal = must<GoalRow>((await supabase.from("savings_goals").insert(insert).select("*").single()) as any);
  const target = num(goal.target_amount);

  must(
    (await supabase.from("goal_milestones").insert(
      MILESTONE_PERCENTS.map((percent) => ({
        goal_id: goal.id,
        user_id: userId,
        percent,
        amount: round2((target * percent) / 100),
      })),
    )) as any,
  );

  if (initial > 0) {
    must(
      (await supabase.from("goal_contributions").insert({
        goal_id: goal.id,
        user_id: userId,
        kind: "initial",
        source: "manual",
        amount: initial,
        contribution_date: todayISO(),
        note: "Opening balance",
      })) as any,
    );
  }
  return finish(userId, goal.id, false);
}

export async function updateGoal(userId: string, goalId: string, body: Record<string, any>): Promise<MutationResult> {
  const goal = await loadGoal(userId, goalId);
  if (goal.status === "archived") throw new ServiceError(409, "Unarchive this goal before editing it.");

  const fields = await parseGoalInput(userId, body, false);
  const merged = { ...goal, ...fields };
  assertPlanRules(merged);

  const autoChanged =
    merged.auto_enabled && (!goal.auto_enabled || merged.account_id !== goal.account_id);
  if (autoChanged) fields.auto_synced_through = await latestTransactionDate(merged.account_id);

  if (Object.keys(fields).length) {
    must((await supabase.from("savings_goals").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", goalId)) as any);
  }

  const newTarget = fields.target_amount !== undefined ? num(fields.target_amount) : null;
  const targetChanged = newTarget !== null && newTarget !== num(goal.target_amount);
  if (targetChanged && newTarget !== null) await syncMilestoneAmounts(goalId, newTarget);

  return finish(userId, goalId, targetChanged && (newTarget as number) > num(goal.target_amount));
}

export async function setGoalStatus(userId: string, goalId: string, status: string): Promise<MutationResult> {
  if (!(STATUSES as readonly string[]).includes(status)) throw new ServiceError(400, "Invalid status.");
  const goal = await loadGoal(userId, goalId);
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status, updated_at: now };

  if (status === "paused") {
    if (goal.status !== "active") throw new ServiceError(409, "Only active goals can be paused.");
    patch.paused_at = now;
  }
  if (status === "active") {
    patch.paused_at = null;
    patch.completed_at = null;
  }
  if (status === "completed") patch.completed_at = now;

  must((await supabase.from("savings_goals").update(patch).eq("id", goalId)) as any);
  return finish(userId, goalId, false);
}

export async function deleteGoal(userId: string, goalId: string) {
  await loadGoal(userId, goalId);
  must((await supabase.from("goal_contributions").delete().eq("goal_id", goalId)) as any);
  must((await supabase.from("goal_milestones").delete().eq("goal_id", goalId)) as any);
  must((await supabase.from("savings_goals").delete().eq("id", goalId).eq("user_id", userId)) as any);
  return { deleted: true };
}


export async function addContribution(
  userId: string,
  goalId: string,
  body: Record<string, any>,
): Promise<MutationResult> {
  const goal = await loadGoal(userId, goalId);
  const kind = body.kind;
  if (!(KINDS as readonly string[]).includes(kind)) throw new ServiceError(400, "Invalid contribution type.");
  if (goal.status === "archived") throw new ServiceError(409, "Unarchive this goal first.");
  if (goal.status === "paused" && kind === "deposit") throw new ServiceError(409, "Resume this goal before adding money.");

  const raw = Number(body.amount);
  if (!Number.isFinite(raw) || raw === 0) throw new ServiceError(400, "Enter an amount.");
  if (kind !== "adjustment" && raw < 0) throw new ServiceError(400, "Amount must be positive.");
  if (Math.abs(raw) > MAX_AMOUNT) throw new ServiceError(400, "Amount can't be more than R100 000 000.");

  const date = body.date ? String(body.date) : todayISO();
  if (!ISO_DATE.test(date)) throw new ServiceError(400, "Invalid date.");
  if (date > todayISO()) {
    throw new ServiceError(400, "You can only record money that's already saved. Planned contributions belong in the goal's plan.");
  }
  const note = body.note ? String(body.note).trim().slice(0, 500) : null;

  const signed = round2(kind === "withdrawal" ? -Math.abs(raw) : raw);
  if (num(goal.current_amount) + signed < 0) {
    throw new ServiceError(400, "That would take the saved amount below zero.");
  }

  let source = "manual";
  let transactionId: string | null = null;
  if (body.transactionId) {
    if (kind !== "deposit") throw new ServiceError(400, "Only deposits can be linked to a bank transaction.");
    await loadLinkableTransaction(userId, goal, String(body.transactionId));
    source = "bank";
    transactionId = String(body.transactionId);
  }

  must(
    (await supabase.from("goal_contributions").insert({
      goal_id: goalId,
      user_id: userId,
      kind,
      source,
      amount: signed,
      contribution_date: date,
      note,
      transaction_id: transactionId,
    })) as any,
  );
  return finish(userId, goalId, signed < 0);
}

export async function updateContribution(
  userId: string,
  goalId: string,
  contributionId: string,
  body: Record<string, any>,
): Promise<MutationResult> {
  const goal = await loadGoal(userId, goalId);
  const row = must<ContributionRow | null>(
    (await supabase
      .from("goal_contributions")
      .select("*")
      .eq("id", contributionId)
      .eq("goal_id", goalId)
      .maybeSingle()) as any,
  );
  if (!row) throw new ServiceError(404, "Contribution not found.");

  const patch: Record<string, unknown> = {};
  if (body.note !== undefined) patch.note = body.note ? String(body.note).trim().slice(0, 500) : null;

  if (body.transactionId !== undefined) {
    if (body.transactionId) {
      if (row.kind !== "deposit") throw new ServiceError(400, "Only deposits can be linked to a bank transaction.");
      if (row.source === "auto") throw new ServiceError(400, "Automatic contributions are already linked.");
      await loadLinkableTransaction(userId, goal, String(body.transactionId));
      patch.transaction_id = body.transactionId;
      patch.source = "bank";
    } else {
      if (row.source === "auto") throw new ServiceError(400, "Automatic contributions can't be unlinked.");
      patch.transaction_id = null;
      patch.source = "manual";
    }
  }

  if (Object.keys(patch).length) {
    must((await supabase.from("goal_contributions").update(patch).eq("id", contributionId)) as any);
  }
  return finish(userId, goalId, false);
}

export async function deleteContribution(
  userId: string,
  goalId: string,
  contributionId: string,
): Promise<MutationResult> {
  const goal = await loadGoal(userId, goalId);
  const row = must<ContributionRow | null>(
    (await supabase
      .from("goal_contributions")
      .select("*")
      .eq("id", contributionId)
      .eq("goal_id", goalId)
      .maybeSingle()) as any,
  );
  if (!row) throw new ServiceError(404, "Contribution not found.");
  if (row.kind === "initial") {
    throw new ServiceError(400, "The opening balance can't be deleted. Record an adjustment instead.");
  }
  if (num(goal.current_amount) - num(row.amount) < 0) {
    throw new ServiceError(400, "Deleting this would take the saved amount below zero.");
  }
  must((await supabase.from("goal_contributions").delete().eq("id", contributionId)) as any);
  return finish(userId, goalId, num(row.amount) > 0);
}


export async function syncAutoContributions(userId: string): Promise<{ allocated: number }> {
  const goals = must<GoalRow[]>(
    (await supabase
      .from("savings_goals")
      .select("*")
      .eq("user_id", userId)
      .eq("auto_enabled", true)
      .eq("status", "active")
      .not("account_id", "is", null)) as any,
  );

  let allocated = 0;
  for (const goal of goals) {
    const since = goal.auto_synced_through ?? (await latestTransactionDate(goal.account_id));
    const txs = must<any[]>(
      (await supabase
        .from("transactions")
        .select("id, transaction_date, description, amount")
        .eq("user_id", userId)
        .eq("account_id", goal.account_id)
        .eq("transaction_type", "income")
        .gt("transaction_date", since)
        .order("transaction_date", { ascending: true })
        .limit(200)) as any,
    );
    if (!txs.length) continue;

    let running = num(goal.current_amount);
    const target = num(goal.target_amount);
    let through = String(since).slice(0, 10);

    for (const tx of txs) {
      through = String(tx.transaction_date).slice(0, 10);
      const amount = round2(Math.min(num(goal.auto_amount), Math.abs(num(tx.amount)), Math.max(0, target - running)));
      if (amount <= 0) continue;
      const res = await supabase.from("goal_contributions").insert({
        goal_id: goal.id,
        user_id: userId,
        kind: "deposit",
        source: "auto",
        amount,
        contribution_date: through,
        note: `Auto-allocated from "${String(tx.description).slice(0, 80)}"`,
        transaction_id: tx.id,
      });
      if (res.error) {
        if ((res.error as any).code === "23505") continue; // already allocated
        throw new ServiceError(500, res.error.message);
      }
      running += amount;
      allocated += 1;
    }

    must((await supabase.from("savings_goals").update({ auto_synced_through: through }).eq("id", goal.id)) as any);
    await recalculate(userId, goal.id, false);
  }
  return { allocated };
}
