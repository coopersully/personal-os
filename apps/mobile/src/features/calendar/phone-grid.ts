import type { CalendarEvent, LocalDate } from "@personal-os/domain";
import { addLocalDays } from "@personal-os/domain";
import { localDaysBetween } from "./grid-logic";
import { eventOccursOnDay, type WeekStart, weekDays } from "./logic";

/*
 * Pure pieces of the iPhone's Day, Week and Month: which page a day is on, which day a page opens
 * at, and what a finger on the hours means.
 */

/** The views a pinch moves between, from the closest to the widest. */
export const gridViews = ["Day", "Week", "Month"] as const;
export type GridView = (typeof gridViews)[number];
export const isGridView = (view: string): view is GridView =>
  (gridViews as readonly string[]).includes(view);

/** Fingers moving apart look closer, and fingers moving together step back. A small one is nothing. */
export function zoomedView(view: GridView, scale: number): GridView {
  const by = scale >= 1.2 ? -1 : scale <= 0.84 ? 1 : 0;
  return gridViews[gridViews.indexOf(view) + by] ?? view;
}

const epoch: LocalDate = { year: 1970, month: 1, day: 1 };

/** The whole number of the page that holds a day. */
export function pageOf(view: GridView, day: LocalDate, weekStart: WeekStart) {
  if (view === "Month") return day.year * 12 + day.month - 1;
  if (view === "Day") return localDaysBetween(epoch, day);
  const first = weekDays(epoch, weekStart)[0] as LocalDate;
  return Math.floor(localDaysBetween(first, day) / 7);
}

/** The first day of a page. */
export function firstOfPage(view: GridView, page: number, weekStart: WeekStart): LocalDate {
  if (view === "Month") return { year: Math.floor(page / 12), month: (page % 12) + 1, day: 1 };
  if (view === "Day") return addLocalDays(epoch, page);
  return addLocalDays(weekDays(epoch, weekStart)[0] as LocalDate, page * 7);
}

/** The day a turned page opens at: the same weekday in a week, and today or the first in a month. */
export function dayOnPage(
  view: GridView,
  page: number,
  from: LocalDate,
  today: LocalDate,
  weekStart: WeekStart,
): LocalDate {
  if (view === "Day") return firstOfPage(view, page, weekStart);
  if (view === "Week") return addLocalDays(from, 7 * (page - pageOf(view, from, weekStart)));
  const first = firstOfPage(view, page, weekStart);
  return first.year === today.year && first.month === today.month ? today : first;
}

const snap = 15;
const inDay = (minute: number, last: number) => Math.min(last, Math.max(0, minute));

/** The half hour that was tapped. */
export const tappedMinute = (offset: number, perHour: number) =>
  inDay(Math.floor((offset / perHour) * 2) * 30, 1410);

/** The time drawn from where a finger was held to where it is now, in quarter hours. */
export function drawnTime(from: number, to: number, perHour: number, usual: number) {
  const at = (offset: number) => inDay(Math.round(((offset / perHour) * 60) / snap) * snap, 1440);
  const start = inDay(Math.floor(((from / perHour) * 60) / snap) * snap, 1440 - snap);
  // A finger that has not moved yet holds an event of the usual length.
  if (Math.abs(to - from) < 8) return { start, end: Math.min(1440, start + usual) };
  const end = at(to);
  return end > start
    ? { start, end }
    : { start: Math.min(end, start), end: Math.max(start + snap, end) };
}

/** How far an event that is being dragged has moved, in quarter hours that keep its start in the day. */
export const draggedMinutes = (offset: number, start: number, perHour: number) =>
  inDay(start + Math.round(((offset / perHour) * 60) / snap) * snap, 1440 - snap) - start;

export type WeekSpan = { event: CalendarEvent; from: number; to: number; lane: number };

/** A week's all-day events as bars over the days they last, each in the first free lane. */
export function weekSpans(
  events: readonly CalendarEvent[],
  days: readonly LocalDate[],
  timeZone: string,
): WeekSpan[] {
  const spans = events
    .filter((event) => event.allDay)
    .flatMap((event) => {
      const on = days.flatMap((day, index) =>
        eventOccursOnDay(event, day, timeZone) ? [index] : [],
      );
      const [from, to] = [on[0], on.at(-1)];
      return from === undefined || to === undefined ? [] : [{ event, from, to }];
    })
    .sort(
      (one, other) =>
        one.from - other.from ||
        other.to - one.to ||
        one.event.title.localeCompare(other.event.title),
    );
  const ends: number[] = [];
  return spans.map((span) => {
    let lane = ends.findIndex((end) => end < span.from);
    if (lane < 0) lane = ends.length;
    ends[lane] = span.to;
    return { ...span, lane };
  });
}
