import {
  describeTaskRecurrence,
  formatDateOnly,
  localDateAt,
  localDateToIso,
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
    rule.minuteOfDay !== null ||
    rule.skippedDates.length > 0;
  return { interval: String(rule.interval), preset: custom ? "custom" : preset };
}

/**
 * The rule the editor would save, or null for "Never". A "Custom" rule an agent set is kept as
 * it is unless the person picks a preset. A first repeat starts on the work day, else the
 * deadline's day, else today, in the planning time zone.
 */
export function repeatRuleFrom(
  draft: RepeatDraft,
  context: {
    existing: TaskRecurrenceRule | null | undefined;
    workDay: string | null;
    dueAt: string | null;
    timeZone: string;
    now: Date;
  },
): TaskRecurrenceRule | null {
  if (draft.preset === "never") return null;
  const interval = Number(draft.interval);
  const existing = context.existing ?? null;
  if (draft.preset === "custom") {
    return existing && Number.isInteger(interval) && interval >= 1
      ? taskRecurrenceRuleSchema.parse({ ...existing, interval })
      : existing;
  }
  const startsOn =
    existing?.startsOn ??
    context.workDay ??
    localDateToIso(
      localDateAt(context.dueAt ? new Date(context.dueAt) : context.now, context.timeZone),
    );
  const parsed = taskRecurrenceRuleSchema.safeParse({
    ...PRESETS[draft.preset],
    endsOn: existing?.endsOn ?? null,
    interval,
    skippedDates: existing?.skippedDates ?? [],
    startsOn,
    timeZone: existing?.timeZone ?? context.timeZone,
  });
  return parsed.success ? parsed.data : null;
}

/** True when the interval is not a whole number the rule accepts. */
export function repeatIntervalInvalid(draft: RepeatDraft): boolean {
  if (draft.preset === "never") return false;
  const interval = Number(draft.interval);
  return !Number.isInteger(interval) || interval < 1 || interval > 366;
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
