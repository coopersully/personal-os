import {
  addLocalDays,
  localClockAt,
  localDateTimeToUtc,
  localDateToIso,
  type TaskWorkspaceItem,
} from "@personal-os/domain";
import { formatEstimate } from "./presentation";

export type LocalDay = { from: string; to: string; date: string; timeZone: string };

/**
 * Which day an open item belongs to. The day the person chose wins, then reserved time, then the
 * deadline, so a late task planned again stops being an old one.
 */
export function itemDay(item: TaskWorkspaceItem, day: LocalDay): "older" | "today" | "later" {
  const { dueAt } = item.record;
  if (item.kind === "task") {
    const { workDay, scheduledAt } = item.record;
    if (workDay) return workDay < day.date ? "older" : workDay > day.date ? "later" : "today";
    if (scheduledAt && scheduledAt >= day.from) return scheduledAt < day.to ? "today" : "later";
  }
  if (!dueAt) return "today";
  const at = Date.parse(dueAt);
  return at < Date.parse(day.from) ? "older" : at < Date.parse(day.to) ? "today" : "later";
}

export function splitToday(items: readonly TaskWorkspaceItem[], day: LocalDay) {
  const of = (place: ReturnType<typeof itemDay>) =>
    items.filter((item) => itemDay(item, day) === place);
  return { today: of("today"), older: of("older") };
}

/** A deadline saved as a day ends that day, so its last minute is not a time anyone chose. */
export const endsItsDay = (at: string, timeZone: string) =>
  localClockAt(new Date(at), timeZone)?.minute === 23 * 60 + 59;

function clock(at: string | null | undefined, day: LocalDay) {
  if (!at || Date.parse(at) < Date.parse(day.from) || Date.parse(at) >= Date.parse(day.to))
    return undefined;
  if (endsItsDay(at, day.timeZone)) return undefined;
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: day.timeZone,
  }).format(new Date(at));
}

const shortDay = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }).format(
    new Date(at),
  );

/** The day a deadline falls on, in the words of a row: "due today", "due Jan 9".
 * As the `first` words of the row they start with a capital. */
export function dueWords(dueAt: string | null, day: LocalDay, first = false) {
  if (!dueAt) return undefined;
  const due = first ? "Due" : "due";
  const at = Date.parse(dueAt);
  return at >= Date.parse(day.from) && at < Date.parse(day.to)
    ? `${due} today`
    : `${due} ${shortDay(dueAt, day.timeZone)}`;
}

/** The line under a To-do item and the one value beside it: its time today, or how long it takes. */
export function todayRow(
  item: TaskWorkspaceItem,
  day: LocalDay,
  names: { list?: string | undefined; project?: string | undefined },
) {
  const task = item.kind === "task" ? item.record : null;
  const time = clock(task?.scheduledAt, day) ?? clock(item.record.dueAt, day);
  return {
    detail:
      [
        task ? names.list : "Reminder",
        names.project && `for ${names.project}`,
        // The time beside the row already says it is today.
        time
          ? undefined
          : dueWords(item.record.dueAt, day, !!task && !names.list && !names.project),
      ]
        .filter(Boolean)
        .join(" · ") || undefined,
    value: time ?? (task?.estimateMinutes ? formatEstimate(task.estimateMinutes) : undefined),
  };
}

/** The day `days` from today, at 9:00 for something that needs a time. */
export function dayAhead(day: LocalDay, days: number) {
  const [year, month, date] = day.date.split("-").map(Number) as [number, number, number];
  const target = addLocalDays({ year, month, day: date }, days);
  return {
    date: localDateToIso(target),
    at: localDateTimeToUtc(target, 9 * 60, day.timeZone).toISOString(),
  };
}
