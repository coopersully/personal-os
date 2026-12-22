/**
 * How a day with a connected agent is ordered (docs/design/pages/decision-inbox.md, "Which item
 * comes first"). Facts decide the order: when a choice stops being useful, what is due, and what
 * can wait for a review. A rank never decides whether to interrupt anyone.
 *
 * Without an agent Today keeps `orderTodayGlanceItems`, its fixed overdue, timed, due order.
 */

import type { TodayGlanceItem } from "./today-glance.js";
import type { ScheduleProposal } from "./workspace-decision.js";

/** How far ahead a cutoff counts as closing when nothing on the calendar gets in the way. */
export const DAY_CLOSING_WINDOW_MS = 2 * 60 * 60_000;

/**
 * - `closing`: the option is lost before the person's next practical chance to act.
 * - `today`: overdue, due today, or a choice whose last useful moment is later today.
 * - `review`: nothing is lost by leaving it for a review.
 */
export type DayBand = "closing" | "today" | "review";

export type DayClock = {
  now: number;
  /** The next practical chance to act after now: the closing window, or past the next event. */
  nextChance: number;
  /** End of the local planning day. */
  dayEnd: number;
};

type Orderable = Pick<TodayGlanceItem, "at" | "urgency" | "actBy">;

export function dayClock(
  now: Date,
  dayEnd: string,
  nextEvent: { startsAt: string; endsAt: string } | null,
): DayClock {
  const window = now.getTime() + DAY_CLOSING_WINDOW_MS;
  const busy = nextEvent !== null && Date.parse(nextEvent.startsAt) <= window;
  return {
    now: now.getTime(),
    nextChance: busy ? Math.max(window, Date.parse(nextEvent.endsAt)) : window,
    dayEnd: Date.parse(dayEnd),
  };
}

/** The last useful moment still ahead, or null when it is unknown or already gone. */
function cutoff(item: Orderable, now: number): number | null {
  const value = item.actBy ?? (item.urgency === "timed_today" ? item.at : null);
  if (!value) return null;
  const at = Date.parse(value);
  return at > now ? at : null;
}

export function dayBand(item: Orderable, clock: DayClock): DayBand {
  const last = cutoff(item, clock.now);
  if (last !== null && last <= clock.nextChance) return "closing";
  if (item.urgency !== "decision") return "today";
  return last !== null && last < clock.dayEnd ? "today" : "review";
}

/** Band, then overdue before cutoffs before undated work, then the earliest moment. */
function position(item: Orderable, clock: DayClock): readonly [number, number, number] {
  const band = dayBand(item, clock);
  const last = cutoff(item, clock.now);
  const known = last ?? (item.urgency === "decision" || !item.at ? null : Date.parse(item.at));
  const time = known ?? Number.POSITIVE_INFINITY;
  if (band === "closing") return [0, 0, time];
  if (band === "review") return [2, 0, time];
  return [1, last !== null ? 1 : item.urgency === "overdue" ? 0 : 2, time];
}

/** Orders the whole eligible set, before any limit. Ties keep the source order. */
export function orderDay<T extends Orderable>(items: readonly T[], clock: DayClock): T[] {
  return items
    .map((item, index) => ({ item, index, at: position(item, clock) }))
    .sort((left, right) => {
      for (const part of [0, 1, 2] as const)
        if (left.at[part] !== right.at[part]) return left.at[part] < right.at[part] ? -1 : 1;
      return left.index - right.index;
    })
    .map(({ item }) => item);
}

/**
 * Whether a coordinator may swap two rows. Past due dates are no longer closing windows, so
 * overdue rows are interchangeable; otherwise only rows with the same evidence are.
 */
export function sameDayRank(left: Orderable, right: Orderable, clock: DayClock): boolean {
  if (left.urgency !== right.urgency) return false;
  const [a, b] = [position(left, clock), position(right, clock)];
  return a[0] === b[0] && a[1] === b[1] && (left.urgency === "overdue" || a[2] === b[2]);
}

/**
 * When a schedule choice stops being useful: once the proposed slot starts, or once the
 * reservation it would move starts, whichever comes first and is still ahead.
 */
export function scheduleActBy(
  proposal: Pick<ScheduleProposal, "scheduledAt" | "previousAt">,
  now: Date,
): string {
  const { previousAt, scheduledAt } = proposal;
  return previousAt &&
    Date.parse(previousAt) > now.getTime() &&
    Date.parse(previousAt) < Date.parse(scheduledAt)
    ? previousAt
    : scheduledAt;
}
