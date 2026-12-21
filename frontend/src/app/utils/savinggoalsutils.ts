import type { Goal, GoalCategory, GoalStatus, GoalFrequency } from "../services/savingGoalsServices";


export const CATEGORIES: { value: GoalCategory; label: string; icon: string; color: string }[] = [
  { value: "emergency", label: "Emergency fund", icon: "shield", color: "#c44d58" },
  { value: "education", label: "Education", icon: "school", color: "#6d7fd1" },
  { value: "travel", label: "Travel", icon: "plane", color: "#3f9fb5" },
  { value: "technology", label: "Technology", icon: "laptop", color: "#8a6fd0" },
  { value: "home", label: "Home", icon: "home", color: "#b07a4a" },
  { value: "vehicle", label: "Vehicle", icon: "car", color: "#5f7d95" },
  { value: "wedding", label: "Wedding", icon: "ring", color: "#c2679a" },
  { value: "family", label: "Family", icon: "baby", color: "#d08a4a" },
  { value: "health", label: "Health", icon: "health", color: "#d1566a" },
  { value: "retirement", label: "Retirement", icon: "beach", color: "#3f9f8a" },
  { value: "investment", label: "Investment", icon: "trend", color: "#4a8f5f" },
  { value: "gifts", label: "Gifts", icon: "gift", color: "#b569c4" },
  { value: "personal", label: "Personal", icon: "sprout", color: "#3f8f78" },
  { value: "other", label: "Other", icon: "target", color: "#c18a4a" },
];

export const STATUS_TABS: { value: GoalStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
  { value: "paused", label: "Paused" },
  { value: "archived", label: "Archived" },
];

export const STATUS_LABEL: Record<GoalStatus, string> = {
  active: "Active",
  completed: "Completed",
  paused: "Paused",
  archived: "Archived",
};

export const categoryMeta = (value: string) =>
  CATEGORIES.find((c) => c.value === value) ?? CATEGORIES[CATEGORIES.length - 1];

export const todayISO = (): string => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const formatCurrency = (value: number, currency = "ZAR"): string =>
  new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);

export const formatDate = (iso: string | null): string =>
  iso
    ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-ZA", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "No date";

export const daysUntil = (iso: string): number =>
  Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(`${todayISO()}T00:00:00`).getTime()) / 86_400_000);

export const targetDateHint = (iso: string | null): string => {
  if (!iso) return "No target date";
  const days = daysUntil(iso);
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} past target`;
  if (days === 0) return "Due today";
  if (days < 60) return `${days} day${days === 1 ? "" : "s"} left`;
  return `${Math.round(days / 30.4375)} months left`;
};

export const frequencyLabel = (goal: Pick<Goal, "frequency" | "customIntervalDays">): string =>
  goal.frequency === "custom" ? `Every ${goal.customIntervalDays ?? "?"} days` : goal.frequency === "weekly" ? "Weekly" : "Monthly";

export const reminderText = (goal: Goal): string => {
  const { state, dueDate } = goal.reminder;
  if (state === "overdue") return `Overdue since ${formatDate(dueDate)}`;
  if (state === "due") return "Due today";
  if (state === "soon") return `Due ${formatDate(dueDate)}`;
  return "";
};

export const estimateMonthly = (target: number, saved: number, date: string): number => {
  const remaining = target - saved;
  if (!(remaining > 0) || !date) return 0;
  const months = daysUntil(date) / 30.4375;
  return months <= 1 ? remaining : remaining / months;
};

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : "Something went wrong.");


export const MAX_AMOUNT = 100_000_000;
const MAX_GOAL_YEARS = 50;

export interface GoalFormValues {
  name: string;
  target: string;
  initial: string;
  targetDate: string;
  frequency: GoalFrequency;
  interval: string;
  contribution: string;
  accountId: string;
  auto: boolean;
  autoAmount: string;
}

export type GoalFormErrors = Partial<
  Record<"name" | "target" | "initial" | "targetDate" | "interval" | "contribution" | "accountId" | "autoAmount", string>
>;

export const maxGoalDate = (): string => {
  const d = new Date();
  d.setFullYear(d.getFullYear() + MAX_GOAL_YEARS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const moneyError = (raw: string, label: string, allowZero = false): string | null => {
  const text = raw.trim();
  if (text.startsWith("-")) return `${label} can't be negative.`;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return `${label} must be a number with up to 2 decimals.`;
  const n = Number(text);
  if (!allowZero && n <= 0) return `${label} must be greater than zero.`;
  if (n > MAX_AMOUNT) return `${label} can't be more than R100 000 000.`;
  return null;
};

export function validateGoalForm(
  v: GoalFormValues,
  opts: { editing: boolean; existingNames: string[] },
): GoalFormErrors {
  const errors: GoalFormErrors = {};

  const name = v.name.trim();
  if (!name) errors.name = "Give your goal a name.";
  else if (name.length < 2) errors.name = "Use at least 2 characters.";
  else if (name.length > 80) errors.name = "Keep the name to 80 characters or fewer.";
  else if (opts.existingNames.some((n) => n.trim().toLowerCase() === name.toLowerCase())) {
    errors.name = "You already have a goal with this name.";
  }

  const targetError = v.target.trim() === "" ? "Enter a target amount." : moneyError(v.target, "Target amount");
  if (targetError) errors.target = targetError;
  const target = targetError ? NaN : Number(v.target);

  if (!opts.editing && v.initial.trim() !== "") {
    const error = moneyError(v.initial, "Amount saved", true);
    if (error) errors.initial = error;
    else if (Number.isFinite(target) && Number(v.initial) >= target) {
      errors.initial = "Amount already saved must be less than the target.";
    }
  }

  if (v.targetDate) {
    if (!opts.editing && v.targetDate <= todayISO()) errors.targetDate = "Pick a date in the future.";
    else if (v.targetDate > maxGoalDate()) errors.targetDate = `Pick a date within the next ${MAX_GOAL_YEARS} years.`;
  }

  if (v.frequency === "custom") {
    const days = Number(v.interval);
    if (v.interval.trim() === "" || !Number.isInteger(days) || days < 1 || days > 365) {
      errors.interval = "Enter a whole number of days from 1 to 365.";
    }
  }

  if (v.contribution.trim() !== "") {
    const error = moneyError(v.contribution, "Contribution");
    if (error) errors.contribution = error;
    else if (Number.isFinite(target) && Number(v.contribution) > target) {
      errors.contribution = "A single contribution can't be more than the target.";
    }
  }

  if (v.auto) {
    if (!v.accountId) errors.accountId = "Link an account to use automatic saving.";
    if (v.autoAmount.trim() === "") errors.autoAmount = "Enter how much to set aside each time.";
    else {
      const error = moneyError(v.autoAmount, "Automatic amount");
      if (error) errors.autoAmount = error;
      else if (Number.isFinite(target) && Number(v.autoAmount) > target) {
        errors.autoAmount = "The automatic amount can't be more than the target.";
      }
    }
  }

  return errors;
}

