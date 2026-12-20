import type { Goal, GoalCategory, GoalStatus } from "../services/savingGoalsServices";

export const CATEGORIES: { value: GoalCategory; label: string; icon: string; color: string }[] = [
  { value: "education", label: "Education", icon: "school", color: "#6d7fd1" },
  { value: "travel", label: "Travel", icon: "plane", color: "#3f9fb5" },
  { value: "technology", label: "Technology", icon: "laptop", color: "#8a6fd0" },
  { value: "personal", label: "Personal", icon: "sprout", color: "#3f8f78" },
  { value: "other", label: "Other", icon: "target", color: "#c18a4a" },
];

export const ICON_CHOICES: { key: string; label: string }[] = [
  { key: "target", label: "Target" },
  { key: "home", label: "Home" },
  { key: "car", label: "Car" },
  { key: "plane", label: "Travel" },
  { key: "school", label: "Education" },
  { key: "laptop", label: "Laptop" },
  { key: "phone", label: "Phone" },
  { key: "beach", label: "Holiday" },
  { key: "ring", label: "Wedding" },
  { key: "baby", label: "Family" },
  { key: "shield", label: "Emergency" },
  { key: "gift", label: "Gift" },
  { key: "book", label: "Books" },
  { key: "health", label: "Health" },
  { key: "music", label: "Music" },
  { key: "sprout", label: "Growth" },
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

export const categoryMeta = (value: string) => CATEGORIES.find((c) => c.value === value) ?? CATEGORIES[4];

export const resolveGoalIcon = (icon: string, category: string): string =>
  ICON_CHOICES.some((choice) => choice.key === icon) ? icon : categoryMeta(category).icon;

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