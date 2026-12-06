import type { Calendar, CalendarEvent, LocalDate } from "@personal-os/domain";
import { canChangeEvent } from "./event-draft";
import { dayEvents } from "./logic";

/*
 * Pure pieces of the browser week and month grids (inventory I-4, step 3). The period math is
 * the shared `@personal-os/client-features/calendar` grid contract; this file only shapes what
 * the DOM grid draws.
 */

const monthName = (day: LocalDate, style: "long" | "short" = "long") =>
  new Intl.DateTimeFormat("en-US", { month: style, timeZone: "UTC" }).format(
    new Date(Date.UTC(day.year, day.month - 1, day.day)),
  );

/** The grid heading: "November 2026", or the week's span such as "November 29 – December 5, 2026". */
export function gridTitle(view: "Week" | "Month", days: LocalDate[], anchor: LocalDate) {
  if (view === "Month") return `${monthName(anchor)} ${anchor.year}`;
  const first = days[0] ?? anchor;
  const last = days[days.length - 1] ?? anchor;
  if (first.year !== last.year)
    return `${monthName(first)} ${first.day}, ${first.year} – ${monthName(last)} ${last.day}, ${last.year}`;
  if (first.month !== last.month)
    return `${monthName(first)} ${first.day} – ${monthName(last)} ${last.day}, ${last.year}`;
  return `${monthName(first)} ${first.day} – ${last.day}, ${last.year}`;
}

/** A day's label for a screen reader, with the year: "Tuesday, November 17, 2026". */
export function gridDayLabel(day: LocalDate) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    weekday: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

/**
 * Whether the grid may move an event by dragging or with the keyboard: a timed event on a
 * calendar the person can write to. A repeating event moves its whole series, so it is changed
 * in the editor, which says so, never by a drag.
 */
export function canMoveOnGrid(event: CalendarEvent, calendar: Calendar | undefined) {
  return !event.allDay && !event.recurrence.length && canChangeEvent(event, calendar);
}

/** A move sent from the grid, drawn at its new time until the calendar is read again. */
export type PendingMove = {
  id: string;
  startsAt: string;
  endsAt: string;
  /** When the write settled; the next read of the calendar after it is authoritative. */
  settledAt?: number;
};

/** The events as the grid draws them: a pending move shows at its new time until re-read. */
export function withPendingMove(
  events: CalendarEvent[],
  pending: PendingMove | null,
  readAt: number,
): CalendarEvent[] {
  if (!pending || (pending.settledAt !== undefined && readAt > pending.settledAt)) return events;
  return events.map((event) =>
    event.id === pending.id
      ? { ...event, startsAt: pending.startsAt, endsAt: pending.endsAt }
      : event,
  );
}

/** Events a month cell lists before "N more": all-day first, then by start time. */
export const monthCellLimit = 3;

export function monthCellEvents(events: CalendarEvent[], day: LocalDate, timeZone: string) {
  const { allDay, timed } = dayEvents(events, day, timeZone);
  const all = [...allDay, ...timed.map((layout) => layout.event)];
  return { shown: all.slice(0, monthCellLimit), more: Math.max(0, all.length - monthCellLimit) };
}

/** "HH:MM" for a minute of the day, the editor's start-time parameter. */
export function clockParam(minute: number) {
  const hour = Math.floor(minute / 60);
  return `${String(hour).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
