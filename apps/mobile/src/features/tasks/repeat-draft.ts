import {
  dateIn,
  describeTaskRecurrence,
  formatDateOnly,
  previewTaskRecurrence,
  type TaskRecurrenceRule,
  taskRecurrenceRuleSchema,
} from "@personal-os/domain";

/** One choice per common repeat. Anything else set by an agent shows as "Custom". */
export type RepeatPreset =
  "never" | "daily" | "weekly" | "monthly" | "yearly" | "after-days" | "after-weeks" | "custom";

export const repeatPresetOptions: { value: RepeatPreset; label: string }[] = [
  { value: "never", label: "Never" },
  { value: "daily", label: "Every day" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" },
  { value: "after-days", label: "Days after done" },
  { value: "after-weeks", label: "Weeks after done" },
];

const PRESETS: Record<
  Exclude<RepeatPreset, "never" | "custom">,
  Pick<TaskRecurrenceRule, "basis" | "frequency">
> = {
  "after-days": { basis: "completion", frequency: "daily" },
  "after-weeks": { basis: "completion", frequency: "weekly" },
  daily: { basis: "calendar", frequency: "daily" },
  monthly: { basis: "calendar", frequency: "monthly" },
  weekly: { basis: "calendar", frequency: "weekly" },
  yearly: { basis: "calendar", frequency: "yearly" },
};

export type RepeatDraft = { preset: RepeatPreset; interval: string };

export function repeatDraftFrom(rule: TaskRecurrenceRule | null | undefined): RepeatDraft {
  if (!rule) return { interval: "1", preset: "never" };
  const preset =
    (Object.entries(PRESETS).find(
      ([, shape]) => shape.basis === rule.basis && shape.frequency === rule.frequency,
    )?.[0] as RepeatPreset | undefined) ?? "custom";
  const custom =
    preset === "custom" ||
    rule.weekdays !== null ||
    rule.endsOn !== null ||
    rule.minuteOfDay !== null;
  return { interval: String(rule.interval), preset: custom ? "custom" : preset };
}

type RepeatContext = {
  existing: TaskRecurrenceRule | null | undefined;
  workDay: string | null;
  dueAt: string | null;
  timeZone: string;
  now: Date;
};

/**
 * A first repeat starts on the work day, else the deadline's day, else today, in the planning time
 * zone.
 */
export function repeatStart({ existing, workDay, dueAt, timeZone, now }: RepeatContext): string {
  return existing?.startsOn ?? workDay ?? dateIn(timeZone, dueAt ? new Date(dueAt) : now);
}

/** What each repeat means for a task that starts on `date`: "Every week" is "Fridays". */
export function repeatDetails(date: string): Partial<Record<RepeatPreset, string>> {
  return {
    weekly: `${formatDateOnly(date, { weekday: "long" })}s`,
    monthly: `Day ${Number(date.slice(8))}`,
    yearly: formatDateOnly(date, { month: "long", day: "numeric" }),
  };
}

export type RepeatCheck =
  | { state: "disabled"; rule: null }
  | { state: "invalid"; rule: null; problem: string }
  | { state: "valid"; rule: TaskRecurrenceRule };

/** The preview and the save must agree, including while an interval is being typed. */
export function checkRepeat(draft: RepeatDraft, context: RepeatContext): RepeatCheck {
  if (draft.preset === "never") return { state: "disabled", rule: null };
  const existing = context.existing;
  const interval = /^\d+$/.test(draft.interval.trim()) ? Number(draft.interval) : Number.NaN;
  const parsed = taskRecurrenceRuleSchema.safeParse(
    draft.preset === "custom"
      ? { ...existing, interval }
      : {
          ...PRESETS[draft.preset],
          endsOn: existing?.endsOn ?? null,
          interval,
          skippedDates: existing?.skippedDates ?? [],
          startsOn: repeatStart(context),
          timeZone: existing?.timeZone ?? context.timeZone,
        },
  );
  if (parsed.success) return { state: "valid", rule: parsed.data };
  return {
    state: "invalid",
    problem: parsed.error.issues.some((issue) => issue.path[0] === "interval")
      ? "Repeat every needs a whole number from 1 to 366."
      : "Choose a valid repeat schedule.",
    rule: null,
  };
}

/** "Every 2 weeks. Next: Mon, Dec 28; Mon, Jan 11; Mon, Jan 25." */
export function repeatSummary(rule: TaskRecurrenceRule, now: Date): string {
  const next = previewTaskRecurrence(rule, now).map((occurrence) =>
    formatDateOnly(occurrence.date, { day: "numeric", month: "short", weekday: "short" }),
  );
  const label = describeTaskRecurrence(rule);
  return next.length ? `${label}. Next: ${next.join("; ")}.` : `${label}. No more dates.`;
}

export function sameRepeat(
  left: TaskRecurrenceRule | null | undefined,
  right: TaskRecurrenceRule | null | undefined,
): boolean {
  // Stored rules come back from JSONB with their keys reordered; parsing restores one order.
  const canonical = (rule: TaskRecurrenceRule | null | undefined) =>
    JSON.stringify(rule ? taskRecurrenceRuleSchema.parse(rule) : null);
  return canonical(left) === canonical(right);
}
