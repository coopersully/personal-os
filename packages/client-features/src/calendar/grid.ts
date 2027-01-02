import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { addLocalDays, localMinuteChoices, startOfLocalWeek } from "@personal-os/domain";

/*
 * Week and month grid math shared by the web compatibility grid and the Expo browser grid
 * (inventory I-4, step 2). Renderer-neutral: dates are local calendar days, minutes are minutes
 * of that local day, and nothing here reads a clock or the DOM.
 */

/** A grid layout. The agenda is a list, not a grid, so it has no period of days. */
export type CalendarGridView = "day" | "week" | "month";
/** The account's stored layout choice; `auto` follows the viewport. */
export type CalendarViewPreference = "auto" | CalendarGridView;
export type CalendarWeekStart = "sunday" | "monday";

/** Narrow viewports (at most this many CSS pixels wide) open on the day layout by default. */
export const compactCalendarWidth = 560;

/** The layout bare `/calendar` opens: a stored choice wins, `auto` follows the viewport. */
export function calendarDefaultView(
  stored: CalendarViewPreference | undefined,
  compact: boolean,
): CalendarGridView {
  if (stored && stored !== "auto") return stored;
  return compact ? "day" : "week";
}

function weekStartOf(date: LocalDate, weekStartsOn: CalendarWeekStart) {
  return weekStartsOn === "monday"
    ? addLocalDays(startOfLocalWeek(addLocalDays(date, -1)), 1)
    : startOfLocalWeek(date);
}

/**
 * The days a grid shows around `anchor`: the day itself, the week (Monday to Friday without
 * weekends), or six whole weeks covering the anchor's month.
 */
export function calendarGridDays(
  view: CalendarGridView,
  anchor: LocalDate,
  includeWeekends: boolean,
  weekStartsOn: CalendarWeekStart = "sunday",
): LocalDate[] {
  if (view === "day") return [anchor];
  const weekStart = weekStartOf(anchor, weekStartsOn);
  if (view === "week") {
    return Array.from({ length: includeWeekends ? 7 : 5 }, (_, index) =>
      addLocalDays(weekStart, includeWeekends || weekStartsOn === "monday" ? index : index + 1),
    );
  }
  const gridStart = weekStartOf({ day: 1, month: anchor.month, year: anchor.year }, weekStartsOn);
  return Array.from({ length: 42 }, (_, index) => addLocalDays(gridStart, index));
}

/**
 * The anchor one period before (`-1`) or after (`1`). A month step lands on the first of the
 * month, so January 31 never skips February.
 */
export function calendarGridStep(
  view: CalendarGridView,
  anchor: LocalDate,
  direction: -1 | 1,
): LocalDate {
  if (view === "day") return addLocalDays(anchor, direction);
  if (view === "week") return addLocalDays(anchor, 7 * direction);
  const index = anchor.year * 12 + (anchor.month - 1) + direction;
  return { year: Math.floor(index / 12), month: (index % 12) + 1, day: 1 };
}

/** Minutes a dragged event snaps to. */
export const calendarSnapMinutes = 15;

/**
 * The start minute for a drop `offset` pixels below midnight on a timeline whose hours are
 * `hourHeight` pixels tall: snapped, and kept inside the day so a moved event starts on it.
 */
export function calendarDropMinute(offset: number, hourHeight: number, snap = calendarSnapMinutes) {
  const minute = Math.round(((offset / hourHeight) * 60) / snap) * snap;
  return Math.min(1440 - snap, Math.max(0, minute));
}

type Times = Pick<CalendarEvent, "startsAt" | "endsAt">;
type MoveReview = {
  review: "skipped" | "repeated" | "changed";
  choices: Times[];
};

/** Preserve elapsed duration. A non-unique wall time or an unexpected step needs explicit review. */
export function calendarMovedTimes(
  event: Times,
  day: LocalDate,
  minute: number,
  timeZone: string,
  shiftMinutes?: number,
): Times | MoveReview {
  const from = Date.parse(event.startsAt);
  const duration = Date.parse(event.endsAt) - from;
  const times = (startsAt: string) => ({
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + duration).toISOString(),
  });
  // A move by minutes keeps the start's seconds: clock times have none, so leaving them out would
  // look like a clock change.
  const seconds = shiftMinutes === undefined ? 0 : from % 60_000;
  const targets = localMinuteChoices(day, minute, timeZone).map((at) =>
    seconds ? new Date(Date.parse(at) + seconds).toISOString() : at,
  );
  const expected = shiftMinutes === undefined ? undefined : from + shiftMinutes * 60_000;
  if (!targets[0]) {
    // Offer the requested elapsed move across a gap. It has a different clock label.
    return {
      review: "skipped",
      choices: expected === undefined ? [] : [times(new Date(expected).toISOString())],
    };
  }
  if (targets.length > 1) return { review: "repeated", choices: targets.map(times) };
  const target = times(targets[0]);
  if (expected !== undefined && Date.parse(target.startsAt) !== expected)
    return { review: "changed", choices: [target] };
  return target;
}
