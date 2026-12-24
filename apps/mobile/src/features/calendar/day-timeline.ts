import type { DayEventLayout } from "./logic";

/** The gap between two events worth showing as free, in minutes. */
const gapWorthShowing = 60;

/**
 * The hours the iPhone's day draws. Today opens at now: finished hours are left out until asked
 * for, unless something from them is still on.
 */
export function phoneHours(
  layouts: readonly DayEventLayout[],
  minuteNow: number | null,
  earlier: boolean,
) {
  const first = Math.min(8, ...layouts.map((layout) => Math.floor(layout.startMinute / 60)));
  const last = Math.max(
    20,
    ...layouts.map((layout) => Math.ceil(layout.endMinute / 60)),
    minuteNow === null ? 0 : Math.ceil(minuteNow / 60),
  );
  if (minuteNow === null) return { startHour: first, endHour: last, folded: false };
  const running = layouts.filter(
    (layout) => layout.startMinute <= minuteNow && layout.endMinute > minuteNow,
  );
  const now = Math.min(
    Math.floor(minuteNow / 60),
    ...running.map((layout) => Math.floor(layout.startMinute / 60)),
  );
  const folded = !earlier && now > first;
  return {
    startHour: folded ? now : Math.min(first, now),
    // Late in the evening there is still an hour of day to see.
    endHour: Math.min(24, Math.max(last, now + 2)),
    folded,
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
