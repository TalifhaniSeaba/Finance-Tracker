"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addContribution,
  createGoal,
  deleteContribution,
  deleteGoal,
  getGoal,
  listGoalAccounts,
  listGoals,
  listLinkCandidates,
  setGoalStatus,
  syncAutoContributions,
  updateContribution,
  updateGoal,
  type Contribution,
  type ContributionInput,
  type Goal,
  type GoalAccount,
  type GoalCategory,
  type GoalDetail,
  type GoalFrequency,
  type GoalInput,
  type GoalPriority,
  type GoalStatus,
  type LinkCandidate,
  type MutationResult,
} from "../services/savingGoalsServices";
import {
  CATEGORIES,
  STATUS_LABEL,
  STATUS_TABS,
  categoryMeta,
  errorMessage,
  estimateMonthly,
  formatCurrency,
  formatDate,
  frequencyLabel,
  maxGoalDate,
  reminderText,
  targetDateHint,
  todayISO,
  validateGoalForm,
  type GoalFormErrors,
  type GoalFormValues,
} from "../utils/savinggoalsutils";

type DrawerTab = "contributions" | "milestones" | "plan";
type SortKey = "priority" | "progress" | "date" | "newest";
type Toast = { text: string; tone: "success" | "error" } | null;

const SELECTED_ACCOUNT_KEY = "finats:selected-account-id";
const PRIORITY_RANK: Record<GoalPriority, number> = { high: 0, medium: 1, low: 2 };


const ICON_PATHS: Record<string, string[]> = {
  close: ["M18 6 6 18", "M6 6l12 12"],
  plus: ["M12 5v14", "M5 12h14"],
  check: ["M20 6 9 17l-5-5"],
  pause: ["M6 4h4v16H6z", "M14 4h4v16h-4z"],
  play: ["M6 4l14 8-14 8z"],
  reopen: ["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8", "M3 3v5h5"],
  edit: ["M12 20h9", "M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"],
  archive: ["M21 8v13H3V8", "M1 3h22v5H1z", "M10 12h4"],
  unarchive: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"],
  trash: ["M3 6h18", "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6", "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  zap: ["M13 2 3 14h9l-1 8 10-12h-9z"],
  flag: ["M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z", "M4 22v-7"],
  trophy: [
    "M6 9H4.5a2.5 2.5 0 0 1 0-5H6",
    "M18 9h1.5a2.5 2.5 0 0 0 0-5H18",
    "M4 22h16",
    "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22",
    "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22",
    "M18 2H6v7a6 6 0 0 0 12 0V2Z",
  ],
  lock: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z", "M7 11V7a5 5 0 0 1 10 0v4"],
  bulb: ["M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5", "M9 18h6", "M10 22h4"],
  target: [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
    "M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z",
    "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  ],
  home: ["M3 10.5 12 3l9 7.5", "M5 9.5V21h14V9.5", "M10 21v-6h4v6"],
  car: ["M5 17h14v-5l-2-5H7l-2 5v5z", "M7 17v2", "M17 17v2", "M5 12h14"],
  plane: [
    "M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z",
  ],
  school: ["M22 10 12 5 2 10l10 5 10-5z", "M6 12v5c3 3 9 3 12 0v-5"],
  laptop: ["M4 5h16v11H4z", "M2 20h20"],
  beach: ["M12 3a9 9 0 0 1 9 9H3a9 9 0 0 1 9-9z", "M12 12v8a2 2 0 0 0 4 0"],
  ring: ["M6 3h12l4 6-10 13L2 9z", "M2 9h20"],
  baby: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z", "M8 14s1.5 2 4 2 4-2 4-2", "M9 9h.01", "M15 9h.01"],
  shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"],
  gift: [
    "M20 12v10H4V12",
    "M2 7h20v5H2z",
    "M12 22V7",
    "M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z",
    "M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z",
  ],
  health: ["M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"],
  trend: ["M3 17l6-6 4 4 8-8", "M14 7h7v7"],
  sprout: [
    "M7 20h10",
    "M10 20c5.5-2.5.8-6.4 3-10",
    "M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z",
    "M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z",
  ],
};

function Icon({ name, size = 16, gap = false }: { name: string; size?: number; gap?: boolean }) {
  const paths = ICON_PATHS[name] ?? ICON_PATHS.target;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={{ flex: "none", verticalAlign: "-0.2em", marginRight: gap ? "0.4em" : 0 }}
    >
      {paths.map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}


function ProgressRing({ percent, color }: { percent: number; color: string }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <svg className="sg-ring" width="64" height="64" viewBox="0 0 64 64" role="img" aria-label={`${Math.round(clamped)}% saved`}>
      <circle className="sg-ring__track" cx="32" cy="32" r={radius} />
      <circle
        className="sg-ring__bar"
        cx="32"
        cy="32"
        r={radius}
        transform="rotate(-90 32 32)"
        style={{ stroke: color, strokeDasharray: circumference, strokeDashoffset: circumference * (1 - clamped / 100) }}
      />
      <text className="sg-ring__text" x="32" y="36" textAnchor="middle">
        {Math.round(clamped)}%
      </text>
    </svg>
  );
}

function StatusBadge({ status }: { status: GoalStatus }) {
  return (
    <span className="sg-badge" data-status={status}>
      {STATUS_LABEL[status]}
    </span>
  );
}

function ConfirmDialog(props: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="dashboard-modal-backdrop sg-overlay sg-overlay--top" role="presentation" onClick={props.onCancel}>
      <div className="dashboard-modal" role="alertdialog" aria-modal="true" aria-labelledby="sg-confirm-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="sg-confirm-title" style={{ margin: 0, fontSize: "1.3rem" }}>
          {props.title}
        </h2>
        <p className="dashboard-modal__copy">{props.body}</p>
        <div className="dashboard-modal__actions">
          <button type="button" className="button button--outline" onClick={props.onCancel} disabled={props.busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`button ${props.danger ? "sg-button--danger" : "button--primary"}`}
            onClick={props.onConfirm}
            disabled={props.busy}
          >
            {props.busy ? "Working…" : props.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}


function GoalCard({ goal, onOpen }: { goal: Goal; onOpen: (id: string, tab?: DrawerTab) => void }) {
  const meta = categoryMeta(goal.category);
  const saved = goal.verifiedAmount + goal.manualAmount;
  const verifiedShare = saved > 0 ? (goal.verifiedAmount / saved) * 100 : 0;
  const reminder = reminderText(goal);

  return (
    <article className="sg-card" data-status={goal.status}>
      <button type="button" className="sg-card__main" onClick={() => onOpen(goal.id)} aria-label={`Open ${goal.name}`}>
        <span className="sg-card__head">
          <span className="sg-icon-tile" style={{ ["--tint" as string]: meta.color, color: meta.color }} aria-hidden="true">
            <Icon name={meta.icon} size={24} />
          </span>
          <span className="sg-card__title">
            <b>{goal.name}</b>
            <small>
              {meta.label} · {goal.priority} priority
            </small>
            <StatusBadge status={goal.status} />
          </span>
          <ProgressRing percent={goal.progressPercent} color={meta.color} />
        </span>

        <span className="sg-card__stats">
          <span>
            <small>Saved</small>
            <b className="tnum">{formatCurrency(goal.currentAmount)}</b>
          </span>
          <span>
            <small>Target</small>
            <b className="tnum">{formatCurrency(goal.targetAmount)}</b>
          </span>
          <span>
            <small>Remaining</small>
            <b className="tnum">{formatCurrency(goal.remainingAmount)}</b>
          </span>
          <span>
            <small>{goal.monthlyContribution > 0 ? "Planned / month" : "Suggested / month"}</small>
            <b className="tnum">
              {goal.monthlyContribution > 0
                ? formatCurrency(goal.monthlyContribution)
                : goal.suggestedMonthly > 0
                  ? `~${formatCurrency(goal.suggestedMonthly)}`
                  : "—"}
            </b>
          </span>
          <span className="sg-card__stats-wide">
            <small>Target date</small>
            <b>
              {goal.targetDate ? formatDate(goal.targetDate) : "No date set"}
              {goal.targetDate && <em> · {targetDateHint(goal.targetDate)}</em>}
            </b>
          </span>
        </span>
      </button>

      <div className="sg-card__foot">
        <div
          className="sg-split"
          role="img"
          aria-label={`${formatCurrency(goal.verifiedAmount)} bank-verified, ${formatCurrency(goal.manualAmount)} manually recorded`}
        >
          <span className="sg-split__verified" style={{ width: `${verifiedShare}%` }} />
        </div>
        <div className="sg-card__meta">
          <small>
            <i className="sg-dot sg-dot--verified" /> {formatCurrency(goal.verifiedAmount)} verified
          </small>
          <small>
            <i className="sg-dot sg-dot--manual" /> {formatCurrency(goal.manualAmount)} manual
          </small>
        </div>
        <div className="sg-card__chips">
          {reminder && (
            <span className="sg-chip" data-tone={goal.reminder.state === "overdue" ? "danger" : "warning"}>
              <Icon name="bell" size={12} gap />
              {reminder}
            </span>
          )}
          {goal.autoEnabled && (
            <span className="sg-chip">
              <Icon name="zap" size={12} gap />
              Auto {formatCurrency(goal.autoAmount ?? 0)}
            </span>
          )}
          <span className="sg-chip">
            <Icon name="flag" size={12} gap />
            {goal.milestonesReached}/{goal.milestonesTotal} milestones
          </span>
          {goal.status === "active" && (
            <button type="button" className="sg-btn sg-btn--primary sg-card__add" onClick={() => onOpen(goal.id, "contributions")}>
              <Icon name="plus" size={14} gap />
              Add money
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function GoalForm(props: {
  goal: Goal | null;
  accounts: GoalAccount[];
  defaultAccountId: string;
  existingNames: string[];
  onClose: () => void;
  onSaved: (result: MutationResult, message: string) => void;
}) {
  const { goal } = props;
  const editing = !!goal;
  const [name, setName] = useState(goal?.name ?? "");
  const [category, setCategory] = useState<GoalCategory>(goal?.category ?? "personal");
  const [target, setTarget] = useState(goal ? String(goal.targetAmount) : "");
  const [initial, setInitial] = useState("");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [frequency, setFrequency] = useState<GoalFrequency>(goal?.frequency ?? "monthly");
  const [interval, setInterval] = useState(String(goal?.customIntervalDays ?? 14));
  const [contribution, setContribution] = useState(goal?.contributionAmount ? String(goal.contributionAmount) : "");
  const [priority, setPriority] = useState<GoalPriority>(goal?.priority ?? "medium");
  const [accountId, setAccountId] = useState(goal ? (goal.accountId ?? "") : props.defaultAccountId);
  const [reminder, setReminder] = useState(goal?.reminderEnabled ?? true);
  const [auto, setAuto] = useState(goal?.autoEnabled ?? false);
  const [autoAmount, setAutoAmount] = useState(goal?.autoAmount ? String(goal.autoAmount) : "");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props]);

  useEffect(() => {
    if (!accountId) {
      const timeout = window.setTimeout(() => setAuto(false), 0);
      return () => window.clearTimeout(timeout);
    }
  }, [accountId]);

  const values: GoalFormValues = { name, target, initial, targetDate, frequency, interval, contribution, accountId, auto, autoAmount };
  const errors: GoalFormErrors = validateGoalForm(values, { editing, existingNames: props.existingNames });

  const visibleError = (field: keyof GoalFormErrors) => (touched[field] || submitted ? errors[field] : undefined);
  const touch = (field: string) => setTouched((t) => ({ ...t, [field]: true }));

  const fieldAttrs = (field: keyof GoalFormErrors) => ({
    "aria-invalid": visibleError(field) ? true : undefined,
    "aria-describedby": visibleError(field) ? `sg-err-${field}` : undefined,
    onBlur: () => touch(field),
    style: visibleError(field) ? { borderColor: "var(--danger)" } : undefined,
  });

  const fieldError = (field: keyof GoalFormErrors) =>
    visibleError(field) ? (
      <p id={`sg-err-${field}`} className="auth-error" role="alert">
        {visibleError(field)}
      </p>
    ) : null;

  const planReady = contribution.trim() !== "" && !errors.contribution && !errors.interval;
  const reminderOn = reminder && planReady;

  const estimate = errors.target || errors.targetDate
    ? 0
    : estimateMonthly(Number(target) || 0, goal ? goal.currentAmount : Number(initial) || 0, targetDate);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setSubmitted(true);

    if (Object.keys(errors).length > 0) {
      window.setTimeout(() => document.querySelector<HTMLElement>('.sg-form [aria-invalid="true"]')?.focus(), 0);
      return;
    }

    const payload: GoalInput = {
      name: name.trim(),
      category,
      targetAmount: Number(target),
      targetDate: targetDate || null,
      frequency,
      customIntervalDays: frequency === "custom" ? Number(interval) : null,
      contributionAmount: contribution.trim() ? Number(contribution) : null,
      priority,
      accountId: accountId || null,
      reminderEnabled: reminderOn,
      autoEnabled: auto && !!accountId,
      autoAmount: auto && autoAmount ? Number(autoAmount) : null,
    };
    if (!editing) payload.initialAmount = initial.trim() ? Number(initial) : 0;

    setBusy(true);
    try {
      const result = editing && goal ? await updateGoal(goal.id, payload) : await createGoal(payload);
      props.onSaved(result, editing ? "Goal updated." : "Goal created. Let's get saving!");
    } catch (err) {
      setServerError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dashboard-modal-backdrop sg-overlay" role="presentation" onClick={props.onClose}>
      <div className="dashboard-modal sg-modal" role="dialog" aria-modal="true" aria-labelledby="sg-form-title" onClick={(e) => e.stopPropagation()}>
        <div className="dashboard-modal__heading">
          <div>
            <p className="panel-kicker">{editing ? "Edit goal" : "New goal"}</p>
            <h2 id="sg-form-title">{editing ? goal?.name : "What are you saving for?"}</h2>
          </div>
          <button type="button" className="sg-btn" onClick={props.onClose} aria-label="Close">
            <Icon name="close" size={14} />
          </button>
        </div>

        <form className="add-card-form sg-form" onSubmit={submit} noValidate>
          <label>
            Goal name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Emergency fund"
              maxLength={80}
              autoFocus
              {...fieldAttrs("name")}
            />
            {fieldError("name")}
          </label>

          <div className="sg-field">
            <span className="sg-field__label">Category</span>
            <div className="sg-chips" role="radiogroup" aria-label="Category">
              {CATEGORIES.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={category === c.value}
                  className={`sg-pill ${category === c.value ? "is-selected" : ""}`}
                  onClick={() => setCategory(c.value)}
                >
                  <Icon name={c.icon} size={14} gap />
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="sg-row">
            <label>
              Target amount (R)
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="10000"
                {...fieldAttrs("target")}
              />
              {fieldError("target")}
            </label>
            {!editing && (
              <label>
                Already saved (R)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={initial}
                  onChange={(e) => setInitial(e.target.value)}
                  placeholder="0"
                  {...fieldAttrs("initial")}
                />
                {fieldError("initial")}
              </label>
            )}
          </div>

          <label>
            Target date (optional)
            <input
              type="date"
              value={targetDate}
              min={editing ? undefined : todayISO()}
              max={maxGoalDate()}
              onChange={(e) => setTargetDate(e.target.value)}
              {...fieldAttrs("targetDate")}
            />
            {fieldError("targetDate")}
          </label>
          {estimate > 0 && (
            <p className="sg-hint">
              <Icon name="bulb" size={14} gap />
              Saving about <b>{formatCurrency(Math.ceil(estimate))}</b> a month gets you there by {formatDate(targetDate)}.
            </p>
          )}

          <div className="sg-row">
            <label>
              Contribution frequency
              <select value={frequency} onChange={(e) => setFrequency(e.target.value as GoalFrequency)}>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            {frequency === "custom" && (
              <label>
                Every (days)
                <input
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  value={interval}
                  onChange={(e) => setInterval(e.target.value)}
                  {...fieldAttrs("interval")}
                />
                {fieldError("interval")}
              </label>
            )}
            <label>
              Contribution (R)
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={contribution}
                onChange={(e) => setContribution(e.target.value)}
                placeholder="Optional"
                {...fieldAttrs("contribution")}
              />
              {fieldError("contribution")}
            </label>
          </div>

          <div className="sg-field">
            <span className="sg-field__label">Priority</span>
            <div className="sg-seg" role="radiogroup" aria-label="Priority">
              {(["low", "medium", "high"] as GoalPriority[]).map((p) => (
                <button key={p} type="button" role="radio" aria-checked={priority === p} className={priority === p ? "is-selected" : ""} onClick={() => setPriority(p)}>
                  {p[0].toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <label>
            Linked account (optional)
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} {...fieldAttrs("accountId")}>
              <option value="">None (manual tracking only)</option>
              {props.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.last4 ? ` ····${a.last4}` : ""}
                </option>
              ))}
            </select>
            {fieldError("accountId")}
          </label>

          <div className="sg-toggles">
            <label className={`sg-check ${!planReady ? "is-disabled" : ""}`}>
              <input type="checkbox" checked={reminderOn} disabled={!planReady} onChange={(e) => setReminder(e.target.checked)} />
              <span>
                <b>Remind me when a contribution is due</b>
                <small>{planReady ? "We'll flag it on this page when it's due." : "Enter a contribution amount to turn this on."}</small>
              </span>
            </label>
            <label className={`sg-check ${!accountId ? "is-disabled" : ""}`}>
              <input type="checkbox" checked={auto && !!accountId} disabled={!accountId} onChange={(e) => setAuto(e.target.checked)} />
              <span>
                <b>Automatically set money aside from income</b>
                <small>{accountId ? "Each new income on the linked account adds this amount to the goal." : "Link an account to turn this on."}</small>
              </span>
            </label>
            {auto && accountId && (
              <label>
                Amount per income (R)
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={autoAmount}
                  onChange={(e) => setAutoAmount(e.target.value)}
                  placeholder="500"
                  {...fieldAttrs("autoAmount")}
                />
                {fieldError("autoAmount")}
              </label>
            )}
          </div>

          {serverError && (
            <p className="auth-error" role="alert">
              {serverError}
            </p>
          )}

          <div className="dashboard-modal__actions">
            <button type="button" className="button button--outline" onClick={props.onClose}>
              Cancel
            </button>
            <button type="submit" className="button button--primary" disabled={busy}>
              {busy ? "Saving…" : editing ? "Save changes" : "Create goal"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


const KIND_LABEL: Record<string, string> = {
  initial: "Opening balance",
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  adjustment: "Adjustment",
};

function sourceLabel(c: Contribution): { label: string; tone: "verified" | "manual" | "auto" } {
  if (c.source === "auto") return { label: "Auto · bank-linked", tone: "auto" };
  if (c.source === "bank") return { label: "Bank-verified", tone: "verified" };
  return { label: c.kind === "initial" ? "Opening balance · manual" : "Manual · unverified", tone: "manual" };
}

function ContributionForm(props: {
  goal: Goal;
  candidates: LinkCandidate[];
  busy: boolean;
  onSubmit: (input: ContributionInput) => Promise<boolean>;
}) {
  const [kind, setKind] = useState<ContributionInput["kind"]>("deposit");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState("");
  const [txId, setTxId] = useState("");
  const blocked = props.goal.status === "archived" || (props.goal.status === "paused" && kind === "deposit");

  function pickTransaction(id: string) {
    setTxId(id);
    const tx = props.candidates.find((c) => c.id === id);
    if (tx) {
      setAmount(String(tx.amount));
      setDate(tx.date);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await props.onSubmit({
      kind,
      amount: Number(amount),
      date,
      note: note.trim() || undefined,
      transactionId: kind === "deposit" && txId ? txId : undefined,
    });
    if (ok) {
      setAmount("");
      setNote("");
      setTxId("");
      setDate(todayISO());
    }
  }

  return (
    <form className="sg-record add-card-form" onSubmit={submit}>
      <div className="sg-seg" role="radiogroup" aria-label="Type">
        {(["deposit", "withdrawal", "adjustment"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "is-selected" : ""} onClick={() => setKind(k)}>
            {k === "deposit" ? "Add money" : k === "withdrawal" ? "Withdraw" : "Adjust"}
          </button>
        ))}
      </div>

      <div className="sg-row">
        <label>
          Amount (R)
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min={kind === "adjustment" ? undefined : "0.01"}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={kind === "adjustment" ? "Use − to reduce" : "0.00"}
            required
          />
        </label>
        <label>
          Date
          <input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
        </label>
      </div>

      {kind === "deposit" && props.goal.accountId && (
        <label>
          Verify with a bank transaction (optional)
          <select value={txId} onChange={(e) => pickTransaction(e.target.value)}>
            <option value="">No – record as manual</option>
            {props.candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {formatDate(c.date)} · {c.description.slice(0, 32)} · {formatCurrency(c.amount)}
              </option>
            ))}
          </select>
        </label>
      )}

      <label>
        Note (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Birthday money" />
      </label>

      <p className="sg-hint sg-hint--muted">
        {txId
          ? "Linked to a bank transaction, so this counts as bank-verified."
          : "Manual entries are recorded by you. They're not confirmed by your bank."}{" "}
        Only money already saved can be added – planned contributions live in the plan.
      </p>

      <button type="submit" className="button button--primary" disabled={props.busy || blocked}>
        {blocked ? (props.goal.status === "paused" ? "Resume the goal to add money" : "Unarchive to add entries") : props.busy ? "Saving…" : "Record"}
      </button>
    </form>
  );
}

function ContributionRow(props: {
  c: Contribution;
  canVerify: boolean;
  candidates: LinkCandidate[];
  busy: boolean;
  onNote: (id: string, note: string) => Promise<boolean>;
  onLink: (id: string, txId: string | null) => Promise<boolean>;
  onDelete: (id: string) => void;
}) {
  const { c } = props;
  const [mode, setMode] = useState<null | "note" | "link">(null);
  const [note, setNote] = useState(c.note ?? "");
  const [txId, setTxId] = useState("");
  const source = sourceLabel(c);

  return (
    <li className="sg-contrib">
      <div className="sg-contrib__main">
        <span className="sg-contrib__kind">
          <b>{KIND_LABEL[c.kind]}</b>
          <small>{formatDate(c.date)}</small>
        </span>
        <span className={`sg-badge sg-badge--source`} data-source={source.tone}>
          {source.label}
        </span>
        <strong className={`tnum ${c.amount < 0 ? "is-negative" : "is-positive"}`}>
          {c.amount < 0 ? "−" : "+"}
          {formatCurrency(Math.abs(c.amount))}
        </strong>
      </div>

      {c.note && mode !== "note" && <p className="sg-contrib__note">“{c.note}”</p>}

      {mode === "note" && (
        <div className="sg-inline">
          <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          <button
            type="button"
            className="sg-btn sg-btn--primary"
            disabled={props.busy}
            onClick={async () => (await props.onNote(c.id, note)) && setMode(null)}
          >
            Save
          </button>
          <button type="button" className="sg-btn" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      )}

      {mode === "link" && (
        <div className="sg-inline">
          <select value={txId} onChange={(e) => setTxId(e.target.value)} aria-label="Bank transaction">
            <option value="">Choose a bank transaction…</option>
            {props.candidates.map((t) => (
              <option key={t.id} value={t.id}>
                {formatDate(t.date)} · {t.description.slice(0, 30)} · {formatCurrency(t.amount)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="sg-btn sg-btn--primary"
            disabled={props.busy || !txId}
            onClick={async () => (await props.onLink(c.id, txId)) && setMode(null)}
          >
            Verify
          </button>
          <button type="button" className="sg-btn" onClick={() => setMode(null)}>
            Cancel
          </button>
        </div>
      )}

      <div className="sg-contrib__actions">
        <button type="button" className="sg-link" onClick={() => setMode(mode === "note" ? null : "note")}>
          {c.note ? "Edit note" : "Add note"}
        </button>
        {props.canVerify && c.kind === "deposit" && c.source === "manual" && (
          <button type="button" className="sg-link" onClick={() => setMode(mode === "link" ? null : "link")}>
            Verify with bank
          </button>
        )}
        {c.source === "bank" && (
          <button type="button" className="sg-link" onClick={() => props.onLink(c.id, null)}>
            Unlink
          </button>
        )}
        {c.kind !== "initial" && (
          <button type="button" className="sg-link sg-link--danger" onClick={() => props.onDelete(c.id)}>
            Delete
          </button>
        )}
      </div>
    </li>
  );
}

function PlanTab(props: { goal: Goal; busy: boolean; onSave: (input: GoalInput) => Promise<boolean>; onEdit: () => void }) {
  const { goal } = props;
  const [target, setTarget] = useState(String(goal.targetAmount));
  const [date, setDate] = useState(goal.targetDate ?? "");
  const locked = goal.status === "archived";

  return (
    <div className="sg-plan">
      <form
        className="add-card-form sg-panel"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSave({ targetAmount: Number(target), targetDate: date || null });
        }}
      >
        <h3>Adjust target</h3>
        <div className="sg-row">
          <label>
            Target amount (R)
            <input type="number" min="1" step="0.01" value={target} onChange={(e) => setTarget(e.target.value)} disabled={locked} />
          </label>
          <label>
            Target date
            <input type="date" value={date} max={maxGoalDate()} onChange={(e) => setDate(e.target.value)} disabled={locked} />
          </label>
        </div>
        <button type="submit" className="button button--primary" disabled={props.busy || locked}>
          Save target
        </button>
      </form>

      <dl className="sg-dl">
        <div>
          <dt>Planned contribution</dt>
          <dd>
            {goal.contributionAmount ? `${formatCurrency(goal.contributionAmount)} · ${frequencyLabel(goal)}` : "Not set"}
          </dd>
        </div>
        <div>
          <dt>Per month (plan)</dt>
          <dd>{goal.monthlyContribution > 0 ? formatCurrency(goal.monthlyContribution) : "—"}</dd>
        </div>
        <div>
          <dt>Needed per month</dt>
          <dd>{goal.suggestedMonthly > 0 ? formatCurrency(goal.suggestedMonthly) : "—"}</dd>
        </div>
        <div>
          <dt>Priority</dt>
          <dd style={{ textTransform: "capitalize" }}>{goal.priority}</dd>
        </div>
        <div>
          <dt>Linked account</dt>
          <dd>{goal.accountName ?? "None"}</dd>
        </div>
        <div>
          <dt>Reminders</dt>
          <dd>{goal.reminderEnabled ? "On" : "Off"}</dd>
        </div>
        <div>
          <dt>Automatic saving</dt>
          <dd>{goal.autoEnabled ? `${formatCurrency(goal.autoAmount ?? 0)} per income` : "Off"}</dd>
        </div>
      </dl>
      <p className="sg-hint sg-hint--muted">The planned contribution is a plan, not money saved. Only recorded contributions count towards your total.</p>
      <button type="button" className="sg-btn" onClick={props.onEdit} disabled={locked}>
        <Icon name="edit" size={14} gap />
        Edit full plan
      </button>
    </div>
  );
}


function GoalDrawer(props: {
  goalId: string;
  initialTab: DrawerTab;
  onClose: () => void;
  onChanged: (result: MutationResult, message?: string) => void;
  onEdit: (goal: Goal) => void;
  onDeleted: (name: string) => void;
}) {
  const { goalId, onClose, onChanged } = props;
  const [detail, setDetail] = useState<GoalDetail | null>(null);
  const [tab, setTab] = useState<DrawerTab>(props.initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "delete" | "complete" | { contributionId: string }>(null);
  const [candidates, setCandidates] = useState<LinkCandidate[]>([]);

  useEffect(() => {
    let alive = true;
    getGoal(goalId)
      .then((d) => alive && setDetail(d))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [goalId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !confirm && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, confirm]);

  const accountId = detail?.goal.accountId;
  const contributionCount = detail?.contributions.length ?? 0;
  useEffect(() => {
    if (!accountId) {
      const timeout = window.setTimeout(() => setCandidates([]), 0);
      return () => window.clearTimeout(timeout);
    }
    listLinkCandidates(goalId)
      .then(setCandidates)
      .catch(() => setCandidates([]));
  }, [goalId, accountId, contributionCount]);

  async function run(action: () => Promise<MutationResult>, message?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      setDetail(result.detail);
      onChanged(result, message);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!detail) {
    return (
      <>
        <button type="button" className="sg-scrim" aria-label="Close details" onClick={onClose} />
        <aside className="sg-drawer" aria-busy={!error}>
          <div className="sg-drawer__body">
            {error ? (
              <>
                <p className="auth-error">{error}</p>
                <button type="button" className="sg-btn" onClick={onClose}>
                  Close
                </button>
              </>
            ) : (
              <div className="sg-skeleton" style={{ height: "12rem" }} />
            )}
          </div>
        </aside>
      </>
    );
  }

  const { goal, contributions, milestones } = detail;
  const meta = categoryMeta(goal.category);

  return (
    <>
      <button type="button" className="sg-scrim" aria-label="Close details" onClick={onClose} />
      <aside className="sg-drawer" role="dialog" aria-modal="true" aria-label={`${goal.name} details`}>
        <header className="sg-drawer__head">
          <span className="sg-icon-tile sg-icon-tile--lg" style={{ ["--tint" as string]: meta.color, color: meta.color }} aria-hidden="true">
            <Icon name={meta.icon} size={28} />
          </span>
          <div>
            <h2>{goal.name}</h2>
            <p>
              {meta.label} · {goal.priority} priority
            </p>
            <StatusBadge status={goal.status} />
          </div>
          <button type="button" className="sg-btn" onClick={onClose} aria-label="Close">
            <Icon name="close" size={14} />
          </button>
        </header>

        <div className="sg-drawer__body">
          <section className="sg-summary">
            <ProgressRing percent={goal.progressPercent} color={meta.color} />
            <div>
              <strong className="tnum">{formatCurrency(goal.currentAmount)}</strong>
              <small>
                of {formatCurrency(goal.targetAmount)} · {formatCurrency(goal.remainingAmount)} to go
              </small>
              <small>
                {goal.targetDate ? `${formatDate(goal.targetDate)} · ${targetDateHint(goal.targetDate)}` : "No target date"}
              </small>
            </div>
          </section>

          <div className="sg-trust" role="note">
            <span>
              <i className="sg-dot sg-dot--verified" /> Bank-verified <b className="tnum">{formatCurrency(goal.verifiedAmount)}</b>
            </span>
            <span>
              <i className="sg-dot sg-dot--manual" /> Manual <b className="tnum">{formatCurrency(goal.manualAmount)}</b>
            </span>
          </div>

          {goal.completedAt && goal.status === "completed" && (
            <p className="sg-celebrate">
              <Icon name="trophy" size={16} gap />
              Goal completed on {formatDate(goal.completedAt)}. Well done!
            </p>
          )}
          {goal.reminder.state !== "none" && goal.reminder.state !== "scheduled" && (
            <p className="sg-celebrate sg-celebrate--warn">
              <Icon name="bell" size={16} gap />
              Contribution {reminderText(goal).toLowerCase()}.
            </p>
          )}

          <div className="sg-actions">
            {goal.status === "active" && (
              <>
                <button type="button" className="sg-btn" disabled={busy} onClick={() => run(() => setGoalStatus(goal.id, "paused"), "Goal paused.")}>
                  <Icon name="pause" size={14} gap />
                  Pause
                </button>
                <button type="button" className="sg-btn" disabled={busy} onClick={() => setConfirm("complete")}>
                  <Icon name="check" size={14} gap />
                  Mark completed
                </button>
              </>
            )}
            {goal.status === "paused" && (
              <button type="button" className="sg-btn sg-btn--primary" disabled={busy} onClick={() => run(() => setGoalStatus(goal.id, "active"), "Goal resumed.")}>
                <Icon name="play" size={14} gap />
                Resume
              </button>
            )}
            {goal.status === "completed" && (
              <button type="button" className="sg-btn" disabled={busy} onClick={() => run(() => setGoalStatus(goal.id, "active"), "Goal reopened.")}>
                <Icon name="reopen" size={14} gap />
                Reopen
              </button>
            )}
            {goal.status === "archived" ? (
              <button type="button" className="sg-btn sg-btn--primary" disabled={busy} onClick={() => run(() => setGoalStatus(goal.id, "active"), "Goal restored.")}>
                <Icon name="unarchive" size={14} gap />
                Unarchive
              </button>
            ) : (
              <>
                <button type="button" className="sg-btn" disabled={busy} onClick={() => props.onEdit(goal)}>
                  <Icon name="edit" size={14} gap />
                  Edit
                </button>
                <button type="button" className="sg-btn" disabled={busy} onClick={() => run(() => setGoalStatus(goal.id, "archived"), "Goal archived.")}>
                  <Icon name="archive" size={14} gap />
                  Archive
                </button>
              </>
            )}
            <button type="button" className="sg-btn sg-btn--danger" disabled={busy} onClick={() => setConfirm("delete")}>
              <Icon name="trash" size={14} gap />
              Delete
            </button>
          </div>

          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}

          <div className="sg-tabs sg-tabs--inline" role="tablist">
            {(["contributions", "milestones", "plan"] as DrawerTab[]).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} className={`sg-tab ${tab === t ? "is-active" : ""}`} onClick={() => setTab(t)}>
                {t === "contributions" ? "Contributions" : t === "milestones" ? "Milestones" : "Plan"}
              </button>
            ))}
          </div>

          {tab === "contributions" && (
            <>
              <ContributionForm
                goal={goal}
                candidates={candidates}
                busy={busy}
                onSubmit={(input) => run(() => addContribution(goal.id, input), input.kind === "withdrawal" ? "Withdrawal recorded." : "Saved!")}
              />
              <h3 className="sg-subhead">History</h3>
              {contributions.length === 0 ? (
                <p className="sg-empty-inline">Nothing recorded yet. Your first deposit starts the journey.</p>
              ) : (
                <ul className="sg-contribs">
                  {contributions.map((c) => (
                    <ContributionRow
                      key={c.id}
                      c={c}
                      canVerify={!!goal.accountId}
                      candidates={candidates}
                      busy={busy}
                      onNote={(id, note) => run(() => updateContribution(goal.id, id, { note }), "Note saved.")}
                      onLink={(id, txId) => run(() => updateContribution(goal.id, id, { transactionId: txId }), txId ? "Verified with your bank." : "Unlinked.")}
                      onDelete={(id) => setConfirm({ contributionId: id })}
                    />
                  ))}
                </ul>
              )}
            </>
          )}

          {tab === "milestones" && (
            <ul className="sg-milestones">
              {milestones.map((m) => (
                <li key={m.id} className={m.reachedAt ? "is-reached" : ""}>
                  <span
                    className="sg-milestone__mark"
                    aria-hidden="true"
                    style={{ color: m.reachedAt ? "var(--success)" : "var(--foreground-muted)" }}
                  >
                    <Icon name={m.reachedAt ? "trophy" : "lock"} size={22} />
                  </span>
                  <span>
                    <b>{m.percent}% saved</b>
                    <small>
                      {m.reachedAt
                        ? `Reached ${formatDate(m.reachedAt)}`
                        : `${formatCurrency(Math.max(0, m.amount - goal.currentAmount))} to go`}
                    </small>
                  </span>
                  <strong className="tnum">{formatCurrency(m.amount)}</strong>
                </li>
              ))}
            </ul>
          )}

          {tab === "plan" && (
            <PlanTab
              goal={goal}
              busy={busy}
              onSave={(input) => run(() => updateGoal(goal.id, input), "Target updated.")}
              onEdit={() => props.onEdit(goal)}
            />
          )}
        </div>
      </aside>

      {confirm === "delete" && (
        <ConfirmDialog
          danger
          busy={busy}
          title={`Delete “${goal.name}”?`}
          body="This permanently removes the goal, its contribution history and milestones. Your bank transactions aren't affected."
          confirmLabel="Delete goal"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await deleteGoal(goal.id);
              props.onDeleted(goal.name);
            } catch (e) {
              setError(errorMessage(e));
              setConfirm(null);
              setBusy(false);
            }
          }}
        />
      )}
      {confirm === "complete" && (
        <ConfirmDialog
          busy={busy}
          title="Mark as completed?"
          body={
            goal.remainingAmount > 0
              ? `You still have ${formatCurrency(goal.remainingAmount)} left to reach the target. You can reopen the goal at any time.`
              : "Nice work! You can reopen the goal at any time."
          }
          confirmLabel="Mark completed"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await run(() => setGoalStatus(goal.id, "completed"), "Goal completed.");
            setConfirm(null);
          }}
        />
      )}
      {confirm && typeof confirm === "object" && (
        <ConfirmDialog
          danger
          busy={busy}
          title="Delete this entry?"
          body="The saved total will be recalculated without it."
          confirmLabel="Delete entry"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            await run(() => deleteContribution(goal.id, confirm.contributionId), "Entry deleted.");
            setConfirm(null);
          }}
        />
      )}
    </>
  );
}


export default function SavingsGoalsView() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [accounts, setAccounts] = useState<GoalAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<GoalStatus>("active");
  const [sort, setSort] = useState<SortKey>("priority");
  const [form, setForm] = useState<{ goal: Goal | null } | null>(null);
  const [drawer, setDrawer] = useState<{ id: string; tab: DrawerTab } | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [defaultAccountId, setDefaultAccountId] = useState("");

  const load = useCallback(async (runSync: boolean) => {
    try {
      if (runSync) await syncAutoContributions().catch(() => undefined);
      const [g, a] = await Promise.all([listGoals(), listGoalAccounts()]);
      setGoals(g);
      setAccounts(a);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void load(true);
      try {
        setDefaultAccountId(window.localStorage.getItem(SELECTED_ACCOUNT_KEY) ?? "");
      } catch {
        setDefaultAccountId("");
      }
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const counts = useMemo(() => {
    const result: Record<GoalStatus, number> = { active: 0, completed: 0, paused: 0, archived: 0 };
    goals.forEach((g) => (result[g.status] += 1));
    return result;
  }, [goals]);

  const visible = useMemo(() => {
    const list = goals.filter((g) => g.status === tab);
    const farFuture = "9999-12-31";
    return [...list].sort((a, b) => {
      if (sort === "progress") return b.progressPercent - a.progressPercent;
      if (sort === "date") return (a.targetDate ?? farFuture).localeCompare(b.targetDate ?? farFuture);
      if (sort === "newest") return b.createdAt.localeCompare(a.createdAt);
      return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.progressPercent - a.progressPercent;
    });
  }, [goals, tab, sort]);

  const totals = useMemo(() => {
    const live = goals.filter((g) => g.status !== "archived");
    const saved = live.reduce((s, g) => s + g.currentAmount, 0);
    const target = live.reduce((s, g) => s + g.targetAmount, 0);
    return { saved, target, percent: target > 0 ? Math.min(100, (saved / target) * 100) : 0 };
  }, [goals]);

  const reminders = useMemo(
    () => goals.filter((g) => g.status === "active" && ["overdue", "due", "soon"].includes(g.reminder.state)),
    [goals],
  );

  const existingNames = useMemo(
    () => goals.filter((g) => g.status !== "archived" && g.id !== form?.goal?.id).map((g) => g.name),
    [goals, form],
  );

  const handleChanged = useCallback(
    (result: MutationResult, message?: string) => {
      const name = result.detail.goal.name;
      if (result.completed) setToast({ text: `“${name}” is complete. You did it!`, tone: "success" });
      else if (result.achievements.length)
        setToast({ text: `“${name}” reached ${Math.max(...result.achievements)}%!`, tone: "success" });
      else if (message) setToast({ text: message, tone: "success" });
      load(false);
    },
    [load],
  );

  const openGoal = useCallback((id: string, drawerTab: DrawerTab = "contributions") => setDrawer({ id, tab: drawerTab }), []);

  return (
    <div className="sg">
      <header className="sg-top">
        <div>
          <p className="dashboard-kicker">Plan</p>
          <h1>Savings goals</h1>
          <p className="sg-sub">Set a goal, track what you&apos;ve really saved, and celebrate every milestone.</p>
        </div>
        <button type="button" className="button button--primary" onClick={() => setForm({ goal: null })}>
          <Icon name="plus" size={16} />
          New goal
        </button>
      </header>

      {error && (
        <div className="sg-banner sg-banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="sg-btn" onClick={() => load(true)}>
            Retry
          </button>
        </div>
      )}

      {!loading && goals.length > 0 && (
        <section className="sg-stats" aria-label="Summary">
          <div className="sg-stat sg-stat--lead">
            <span>Total saved</span>
            <strong className="tnum">{formatCurrency(totals.saved)}</strong>
            <div className="bgt-track" aria-hidden="true">
              <div className="bgt-track__fill" style={{ width: `${totals.percent}%` }} />
            </div>
          </div>
          <div className="sg-stat">
            <span>Combined target</span>
            <strong className="tnum">{formatCurrency(totals.target)}</strong>
          </div>
          <div className="sg-stat">
            <span>Overall progress</span>
            <strong className="tnum">{Math.round(totals.percent)}%</strong>
          </div>
          <div className="sg-stat">
            <span>Goals achieved</span>
            <strong className="tnum">{counts.completed}</strong>
          </div>
        </section>
      )}

      {reminders.length > 0 && (
        <section className="sg-reminders" aria-label="Contribution reminders">
          <h2>
            <Icon name="bell" size={18} gap />
            Contributions due
          </h2>
          <ul>
            {reminders.map((g) => (
              <li key={g.id}>
                <span>
                  <b>{g.name}</b> · {formatCurrency(g.contributionAmount ?? 0)} <small>{reminderText(g)}</small>
                </span>
                <button type="button" className="sg-btn sg-btn--primary" onClick={() => openGoal(g.id, "contributions")}>
                  Record it
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="sg-toolbar">
        <div className="sg-tabs" role="tablist" aria-label="Filter goals by status">
          {STATUS_TABS.map((t) => (
            <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} className={`sg-tab ${tab === t.value ? "is-active" : ""}`} onClick={() => setTab(t.value)}>
              {t.label} <span className="sg-tab__count">{counts[t.value]}</span>
            </button>
          ))}
        </div>
        <label className="sg-sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
            <option value="priority">Priority</option>
            <option value="progress">Progress</option>
            <option value="date">Target date</option>
            <option value="newest">Newest</option>
          </select>
        </label>
      </div>

      {loading ? (
        <div className="sg-grid" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="sg-skeleton" style={{ height: "19rem" }} />
          ))}
        </div>
      ) : goals.length === 0 ? (
        <div className="sg-empty">
          <span aria-hidden="true" style={{ color: "var(--accent)" }}>
            <Icon name="target" size={44} />
          </span>
          <h2>Start your first savings goal</h2>
          <p>Whether it&apos;s an emergency fund or a holiday, a clear target makes saving easier. We&apos;ll add milestones to keep you motivated.</p>
          <button type="button" className="button button--primary" onClick={() => setForm({ goal: null })}>
            Create a goal
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="sg-empty sg-empty--small">
          <h2>No {STATUS_LABEL[tab].toLowerCase()} goals</h2>
          <p>
            {tab === "active" ? "Create a new goal to get started." : `Goals you ${tab === "archived" ? "archive" : tab === "paused" ? "pause" : "complete"} will show up here.`}
          </p>
        </div>
      ) : (
        <div className="sg-grid">
          {visible.map((g) => (
            <GoalCard key={g.id} goal={g} onOpen={openGoal} />
          ))}
        </div>
      )}

      {form && (
        <GoalForm
          goal={form.goal}
          accounts={accounts}
          defaultAccountId={defaultAccountId}
          existingNames={existingNames}
          onClose={() => setForm(null)}
          onSaved={(result, message) => {
            setForm(null);
            handleChanged(result, message);
            if (!form.goal) {
              setTab(result.detail.goal.status);
              setDrawer({ id: result.detail.goal.id, tab: "contributions" });
            }
          }}
        />
      )}

      {drawer && (
        <GoalDrawer
          key={drawer.id}
          goalId={drawer.id}
          initialTab={drawer.tab}
          onClose={() => setDrawer(null)}
          onChanged={handleChanged}
          onEdit={(goal) => setForm({ goal })}
          onDeleted={(name) => {
            setDrawer(null);
            setToast({ text: `“${name}” was deleted.`, tone: "success" });
            load(false);
          }}
        />
      )}

      {toast && (
        <div className={`sg-toast sg-toast--${toast.tone}`} role="status" aria-live="polite">
          <span className="sg-toast__icon" aria-hidden="true">{toast.tone === "success" ? "✓" : "!"}</span>
          <span>{toast.text}</span>
          <button type="button" aria-label="Dismiss notification" onClick={() => setToast(null)}>×</button>
        </div>
      )}
    </div>
  );
}