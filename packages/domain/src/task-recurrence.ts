import { z } from "zod";

import {
  addLocalDays,
  dateIn,
  type LocalDate,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
  localMinuteChoices,
  parseLocalDate,
} from "./time.js";

const localDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = parseLocalDate(value);
    return localDateToIso(addLocalDays(date, 0)) === value;
  }, "Use a real calendar date.");

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * How a task repeats. `calendar` follows the calendar whether or not the last one was done
 * ("every Monday"); `completion` counts from the day the last one was completed ("2 weeks
 * after I last did it"). Dates are local to `timeZone`, so travel never moves a repeat to
 * another day. The series identity is the task; each occurrence is identified by the local
 * date it was planned for, which stays stable when one occurrence is moved or skipped.
 */
export const taskRecurrenceRuleSchema = z
  .object({
    basis: z.enum(["calendar", "completion"]),
    endsOn: localDateSchema.nullable().default(null),
    frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(366),
    /** Local wall-clock minute (0-1439) for a timed repeat, or null for a date-only one. */
    minuteOfDay: z.number().int().min(0).max(1439).nullable().default(null),
    skippedDates: z.array(localDateSchema).max(366).default([]),
    startsOn: localDateSchema,
    timeZone: z.string().min(1).refine(isTimeZone, "Use an IANA time zone."),
    /** Weekly calendar repeats only. 0 is Sunday. Defaults to the weekday of `startsOn`. */
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).nullable().default(null),
  })
  .strict()
  .superRefine((rule, context) => {
    if (rule.weekdays && (rule.frequency !== "weekly" || rule.basis !== "calendar")) {
      context.addIssue({
        code: "custom",
        message: "Weekdays apply only to weekly calendar repeats.",
        path: ["weekdays"],
      });
    }
    if (rule.endsOn && rule.endsOn < rule.startsOn) {
      context.addIssue({
        code: "custom",
        message: "A repeat cannot end before it starts.",
        path: ["endsOn"],
      });
    }
  });

export type TaskRecurrenceRule = z.infer<typeof taskRecurrenceRuleSchema>;
export type TaskRecurrenceRuleInput = z.input<typeof taskRecurrenceRuleSchema>;

export type TaskOccurrence = {
  /** Stable occurrence identity within the series: the local date it was planned for. */
  occurrenceKey: string;
  /** Local calendar date. */
  date: string;
  /** The instant for a timed repeat, or null for a date-only one. */
  startsAt: string | null;
};

/** Upper bound on candidate days scanned, so a rule whose dates are all skipped still ends. */
const SCAN_LIMIT = 4000;

function weekday(date: LocalDate): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function dayNumber(date: LocalDate): number {
  return Math.round(Date.UTC(date.year, date.month - 1, date.day) / 86_400_000);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The `index`th month after `start`, keeping its day of month or the month's last day. */
function monthStep(start: LocalDate, months: number): LocalDate {
  const total = start.year * 12 + (start.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return { day: Math.min(start.day, daysInMonth(year, month)), month, year };
}

/**
 * The instant for a timed occurrence. A wall time that does not exist (inside a spring-forward
 * gap) resolves to the same offset after the gap, so the instant stays on the planned local day.
 */
function occurrenceInstant(rule: TaskRecurrenceRule, date: LocalDate, minute: number): string {
  const [first] = localMinuteChoices(date, minute, rule.timeZone);
  if (first) return first;
  // Use the pre-transition offset only when the selected minute is missing. Applying the
  // previous day's offset also handles gaps east of UTC and changes shorter than an hour.
  const previous = localDateTimeToUtc(addLocalDays(date, -1), minute, rule.timeZone);
  return new Date(previous.getTime() + 86_400_000).toISOString();
}

function occurrence(rule: TaskRecurrenceRule, date: LocalDate): TaskOccurrence {
  const iso = localDateToIso(date);
  return {
    date: iso,
    occurrenceKey: iso,
    startsAt: rule.minuteOfDay === null ? null : occurrenceInstant(rule, date, rule.minuteOfDay),
  };
}

/** The nth step of a series from `start`, for every frequency except weekly-with-weekdays. */
function step(rule: TaskRecurrenceRule, start: LocalDate, index: number): LocalDate {
  const count = index * rule.interval;
  switch (rule.frequency) {
    case "daily":
      return addLocalDays(start, count);
    case "weekly":
      return addLocalDays(start, count * 7);
    case "monthly":
      return monthStep(start, count);
    case "yearly":
      return monthStep(start, count * 12);
  }
}

/**
 * Calendar-basis candidates from the first one that could fall on or after `onOrAfter`, in
 * order, before skips and the end date. It jumps straight to that point, so a repeat that began
 * years ago is as cheap as a new one, and it bounds the number of candidates rather than days.
 */
function* calendarDates(rule: TaskRecurrenceRule, onOrAfter: string): Generator<LocalDate> {
  const start = parseLocalDate(rule.startsOn);
  const from = parseLocalDate(onOrAfter > rule.startsOn ? onOrAfter : rule.startsOn);
  if (rule.frequency === "weekly") {
    const days = [...new Set(rule.weekdays ?? [weekday(start)])].sort((a, b) => a - b);
    const firstSunday = addLocalDays(start, -weekday(start));
    const fromWeek = Math.floor((dayNumber(from) - dayNumber(firstSunday)) / 7);
    const firstWeek = Math.floor(fromWeek / rule.interval) * rule.interval;
    for (let index = 0; index < SCAN_LIMIT; index += 1) {
      const sunday = addLocalDays(firstSunday, (firstWeek + index * rule.interval) * 7);
      for (const day of days) {
        const date = addLocalDays(sunday, day);
        if (dayNumber(date) >= dayNumber(start)) yield date;
      }
    }
    return;
  }
  const elapsed =
    rule.frequency === "daily"
      ? dayNumber(from) - dayNumber(start)
      : (from.year - start.year) * 12 +
        (from.month - start.month) -
        1; /* a clamped month-end can fall before `from` in its month */
  const perStep = rule.frequency === "yearly" ? 12 * rule.interval : rule.interval;
  const firstIndex = Math.max(0, Math.floor(elapsed / perStep));
  for (let index = firstIndex; index < firstIndex + SCAN_LIMIT; index += 1) {
    yield step(rule, start, index);
  }
}

function collect(
  rule: TaskRecurrenceRule,
  dates: Iterable<LocalDate>,
  onOrAfter: string,
  count: number,
): TaskOccurrence[] {
  const skipped = new Set(rule.skippedDates);
  const result: TaskOccurrence[] = [];
  for (const date of dates) {
    if (result.length >= count) break;
    const iso = localDateToIso(date);
    if (rule.endsOn && iso > rule.endsOn) break;
    if (iso < onOrAfter || skipped.has(iso)) continue;
    result.push(occurrence(rule, date));
  }
  return result;
}

/**
 * The next `count` calendar-basis occurrences on or after `onOrAfter` (a local date).
 * Skipped dates and dates after `endsOn` are left out. A monthly repeat on the 31st falls on
 * each month's last day; a yearly repeat on February 29th falls on the 28th in other years.
 */
export function calendarTaskOccurrences(
  input: TaskRecurrenceRuleInput,
  onOrAfter: string,
  count: number,
): TaskOccurrence[] {
  const rule = taskRecurrenceRuleSchema.parse(input);
  if (rule.basis !== "calendar") throw new Error("This repeat counts from completion.");
  return collect(rule, calendarDates(rule, onOrAfter), onOrAfter, count);
}

/**
 * For a completion-basis repeat, the occurrences that would follow if the current one is
 * completed on `completedOn` and each later one is completed on its own date. Dates in `taken`
 * are left out.
 */
export function completionTaskOccurrences(
  input: TaskRecurrenceRuleInput,
  completedOn: string,
  count: number,
  taken: readonly string[] = [],
): TaskOccurrence[] {
  const rule = taskRecurrenceRuleSchema.parse(input);
  if (rule.basis !== "completion") throw new Error("This repeat follows the calendar.");
  const skipped = new Set([...rule.skippedDates, ...taken]);
  const result: TaskOccurrence[] = [];
  let from = parseLocalDate(completedOn);
  for (let index = 0; index < SCAN_LIMIT && result.length < count; index += 1) {
    const date = step(rule, from, 1);
    const iso = localDateToIso(date);
    if (rule.endsOn && iso > rule.endsOn) break;
    from = date;
    if (iso < rule.startsOn || skipped.has(iso)) continue;
    result.push(occurrence(rule, date));
  }
  return result;
}

/**
 * The occurrences to show before saving a repeat: the next three from today in the rule's
 * time zone. A completion-basis preview assumes the current one is done today.
 */
export function previewTaskRecurrence(
  input: TaskRecurrenceRuleInput,
  now: Date,
  count = 3,
): TaskOccurrence[] {
  const rule = taskRecurrenceRuleSchema.parse(input);
  const today = dateIn(rule.timeZone, now);
  if (rule.basis === "completion") return completionTaskOccurrences(rule, today, count);
  return calendarTaskOccurrences(rule, today, count);
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const UNIT = { daily: "day", monthly: "month", weekly: "week", yearly: "year" } as const;

/** A short label, such as "Every 2 weeks on Mon, Thu" or "3 days after done". */
export function describeTaskRecurrence(input: TaskRecurrenceRuleInput): string {
  const rule = taskRecurrenceRuleSchema.parse(input);
  const unit = UNIT[rule.frequency];
  const span = rule.interval === 1 ? unit : `${rule.interval} ${unit}s`;
  if (rule.basis === "completion") return `${rule.interval === 1 ? `1 ${unit}` : span} after done`;
  const base = `Every ${span}`;
  if (rule.frequency === "weekly" && rule.weekdays) {
    const names = [...new Set(rule.weekdays)].sort().map((day) => WEEKDAY_NAMES[day]);
    return `${base} on ${names.join(", ")}`;
  }
  return base;
}

/**
 * The occurrence that follows one planned for `currentDate` and completed at `completedAt`.
 * A calendar repeat moves to its next date after both that date and yesterday, so finishing
 * late never leaves a pile of overdue copies. A completion repeat counts from the local day it
 * was done. Done early, it could land on `currentDate` or on a date in `taken` that is finished
 * too, so it moves past those. Null once the repeat has ended.
 */
export function nextTaskOccurrence(
  input: TaskRecurrenceRuleInput,
  currentDate: string | null,
  completedAt: Date,
  taken: readonly string[] = [],
): TaskOccurrence | null {
  const rule = taskRecurrenceRuleSchema.parse(input);
  const today = dateIn(rule.timeZone, completedAt);
  if (rule.basis === "completion") {
    const finished = currentDate ? [...taken, currentDate] : taken;
    return completionTaskOccurrences(rule, today, 1, finished)[0] ?? null;
  }
  const dayAfter = localDateToIso(addLocalDays(parseLocalDate(currentDate ?? rule.startsOn), 1));
  return calendarTaskOccurrences(rule, dayAfter > today ? dayAfter : today, 1)[0] ?? null;
}

const SKIPPED_DATES_LIMIT = 366;

/** The rule with one planned date left out, keeping the most recent skips. */
export function skipTaskDate(rule: TaskRecurrenceRule, date: string): TaskRecurrenceRule {
  const skippedDates = [...new Set([...rule.skippedDates, date])].sort();
  return { ...rule, skippedDates: skippedDates.slice(-SKIPPED_DATES_LIMIT) };
}

/** The rule with a skipped date back in it. */
export function unskipTaskDate(rule: TaskRecurrenceRule, date: string): TaskRecurrenceRule {
  return { ...rule, skippedDates: rule.skippedDates.filter((skipped) => skipped !== date) };
}

function localMinuteAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    hour12: false,
    minute: "2-digit",
    timeZone,
  }).formatToParts(instant);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return (Number(value.hour) % 24) * 60 + Number(value.minute);
}

/** Local to the series zone. A gap fallback applies to only one resolved occurrence. */
export type TaskDeadlineIntent = {
  dayOffset: number;
  minute: number;
  /** Taken from the last known deadline when no original intent was stored. */
  inferred?: true;
};

export function taskDeadlineIntent(
  dueAt: Date | null,
  occurrenceDate: string | null,
  timeZone: string,
): TaskDeadlineIntent | null {
  if (!dueAt) return null;
  const dueDate = localDateAt(dueAt, timeZone);
  return {
    dayOffset: occurrenceDate ? dayNumber(dueDate) - dayNumber(parseLocalDate(occurrenceDate)) : 0,
    minute: localMinuteAt(dueAt, timeZone),
  };
}

/** A timed reminder never becomes a deadline. Older rows keep the deadline they currently show. */
export function nextTaskDeadline(
  dueAt: Date | null,
  fromDate: string | null,
  toDate: string,
  input: TaskRecurrenceRuleInput,
  stored?: TaskDeadlineIntent | null,
): Date | null {
  if (!dueAt) return null;
  const rule = taskRecurrenceRuleSchema.parse(input);
  const intent = stored ?? taskDeadlineIntent(dueAt, fromDate, rule.timeZone);
  if (!intent) return null;
  const day = addLocalDays(parseLocalDate(toDate), intent.dayOffset);
  return new Date(occurrenceInstant(rule, day, intent.minute));
}
