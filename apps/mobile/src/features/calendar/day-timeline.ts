import type { DayEventLayout } from "./logic";

/** The gap between two events worth showing as free, in minutes. */
const gapWorthShowing = 60;

/**
 * The hours the iPhone's day draws, always down to midnight. Today opens at now: finished hours are
 * left out until asked for, unless something from them is still on. Another day opens at 8 AM or its
 * first event, with the hours before that one tap away.
 */
export function phoneHours(
  layouts: readonly DayEventLayout[],
  minuteNow: number | null,
  earlier: boolean,
) {
  const first = Math.min(8, ...layouts.map((layout) => Math.floor(layout.startMinute / 60)));
  if (minuteNow === null)
    return { startHour: earlier ? 0 : first, endHour: 24, folded: !earlier && first > 0 };
  const running = layouts.filter(
    (layout) => layout.startMinute <= minuteNow && layout.endMinute > minuteNow,
  );
  const now = Math.min(
    Math.floor(minuteNow / 60),
    ...running.map((layout) => Math.floor(layout.startMinute / 60)),
  );
  return { startHour: earlier ? 0 : now, endHour: 24, folded: !earlier && now > 0 };
}

/** How tall an hour is, and the least time an event is drawn for so that its name fits. */
const hourHeight = 66;
export const leastEventMinutes = 30;
const largestText = 1.4;

/**
 * Where each event goes on the iPhone's day, in points from its first hour, growing with the text.
 * What started before a folded day's first hour has ended, so it waits under "Earlier today"
 * instead of reaching up over it.
 */
export function placeEvents(
  layouts: readonly DayEventLayout[],
  startHour: number,
  fontScale: number,
) {
  const perHour = hourHeight * Math.min(Math.max(fontScale, 1), largestText);
  const top = (minute: number) => (minute / 60 - startHour) * perHour;
  const shown = layouts.filter((layout) => layout.startMinute >= startHour * 60);
  return {
    perHour,
    top,
    earlier: layouts.length - shown.length,
    placed: shown.map((layout) => ({
      ...layout,
      top: top(layout.startMinute) + 2,
      height: Math.max(28, top(layout.endMinute) - top(layout.startMinute) - 4),
    })),
  };
}

/** Free time between one event and the next, from now on: at least an hour of it. */
export function freeGaps(layouts: readonly DayEventLayout[], minuteNow: number | null) {
  const busy = layouts
    .filter(({ event }) => event.status !== "cancelled" && event.transparency !== "free")
    .sort((one, other) => one.startMinute - other.startMinute);
  const gaps: { start: number; end: number }[] = [];
  let end: number | null = null;
  for (const layout of busy) {
    const start = end === null ? null : Math.max(end, minuteNow ?? 0);
    if (start !== null && layout.startMinute - start >= gapWorthShowing)
      gaps.push({ start, end: layout.startMinute });
    end = Math.max(end ?? 0, layout.endMinute);
  }
  return gaps;
}

/** "9", "Noon", "1": the hour beside a line of the day. */
export const hourWord = (hour: number) =>
  hour === 12 ? "Noon" : hour % 24 === 0 ? "12" : `${hour % 12}`;

/** "3:00" for a minute of the day. */
export const minuteWord = (minute: number) =>
  `${Math.floor(minute / 60) % 12 || 12}:${String(minute % 60).padStart(2, "0")}`;
