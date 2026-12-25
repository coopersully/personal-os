import type {
  Calendar,
  CalendarEvent,
  CalendarOccurrence,
  CalendarToday,
} from "@personal-os/domain";
import { marksWorkHours } from "@personal-os/domain";
import { formatClock } from "./logic";
import { carve, hasCompleteAvailability, holdsTime, onYourDay } from "./today";

/*
 * What today's answer shows running into each other, with the one free time that would fix it.
 * Nothing is offered while free time is unconfirmed, or when no gap is long enough.
 */

const at = (instant: string) => Date.parse(instant);
const minute = 60_000;

/** "4 to 6", "3:30 to 4:15", in the page's time zone. */
export function spanWords(startsAt: string, endsAt: string, timeZone: string) {
  const short = (instant: string) =>
    formatClock(instant, timeZone)
      .replace(/ [AP]M$/, "")
      .replace(/:00$/, "");
  return `${short(startsAt)} to ${short(endsAt)}`;
}

export type Clash = {
  key: string;
  startsAt: string;
  endsAt: string;
  /** The event in the way. */
  other: CalendarEvent;
} & (
  | { kind: "hold"; task: { id: string; title: string; dueAt: string } }
  | { kind: "move"; event: CalendarEvent }
);

/** Free time from now on, latest first when `latest`. */
function gaps(today: CalendarToday, now: Date) {
  const from = Math.ceil(now.getTime() / (5 * minute)) * 5 * minute;
  const free = today.freeTime.blocks
    .map((block) => ({ start: Math.max(from, at(block.startsAt)), end: at(block.endsAt) }))
    .filter((block) => block.end > block.start);
  // Never offer time over something the page shows, even on a calendar that leaves it free.
  const shown = [
    ...today.happeningNow,
    ...(today.next ? [today.next.occurrence] : []),
    ...today.later,
  ]
    .filter((item) => onYourDay(item) && !marksWorkHours(item.event.title))
    .map((item) => ({ start: at(item.startsAt), end: at(item.endsAt) }));
  return carve(free, shown).map(({ start, end }) => ({ from: start, to: end }));
}

/** An event only the person is on, kept in nohmi, so moving it tells nobody. */
function canMove(event: CalendarEvent, calendar: Calendar | undefined) {
  return (
    !!calendar?.isWritable &&
    event.provider === "local" &&
    !event.attendees?.length &&
    !event.recurrence.length &&
    !event.blocks.length &&
    !event.blockSourceEventId
  );
}

const meets = (one: { startsAt: string; endsAt: string }, from: number, to: number) =>
  at(one.startsAt) < to && at(one.endsAt) > from;

export function findClashes(
  today: CalendarToday,
  now: Date,
  calendars: ReadonlyMap<string, Calendar>,
): Clash[] {
  if (!hasCompleteAvailability(today)) return [];
  const free = gaps(today, now);
  const events: CalendarOccurrence[] = [
    ...today.happeningNow,
    ...(today.next ? [today.next.occurrence] : []),
    ...today.later,
  ].filter(
    // Everything in a work day overlaps the hours it is in, so those are never in the way.
    (item) =>
      holdsTime(item) && at(item.endsAt) > now.getTime() && !marksWorkHours(item.event.title),
  );
  const clashes: Clash[] = [];

  // A task that needs the time right before it is due, which an event already has.
  for (const task of today.checks.mustDos.tasks) {
    if (!task.estimateMinutes || at(task.dueAt) <= now.getTime()) continue;
    // A hold with the task's own name is the answer to this question.
    if (events.some(({ event }) => event.title.trim() === task.title.trim())) continue;
    const length = task.estimateMinutes * minute;
    const other = events.find((item) => meets(item, at(task.dueAt) - length, at(task.dueAt)));
    const gap = free
      .map((block) => ({ ...block, to: Math.min(block.to, at(task.dueAt)) }))
      .filter((block) => block.to - block.from >= length)
      .at(-1);
    if (!other || !gap) continue;
    clashes.push({
      kind: "hold",
      key: `hold-${task.id}-${task.dueAt}`,
      task,
      other: other.event,
      startsAt: new Date(gap.to - length).toISOString(),
      endsAt: new Date(gap.to).toISOString(),
    });
  }

  // Two events at once, one of them the person's alone to move.
  events.forEach((one, index) => {
    for (const two of events.slice(index + 1)) {
      if (!meets(one, at(two.startsAt), at(two.endsAt))) continue;
      const moving = [two, one].find(
        (item) =>
          !item.repeating &&
          at(item.startsAt) > now.getTime() &&
          canMove(item.event, calendars.get(item.event.calendarId)),
      );
      const length = moving ? at(moving.endsAt) - at(moving.startsAt) : 0;
      const gap = free.find((block) => block.to - block.from >= length);
      if (!moving || !gap) continue;
      const other = moving === one ? two : one;
      clashes.push({
        kind: "move",
        key: `move-${moving.event.id}-${moving.startsAt}-${other.event.id}`,
        event: moving.event,
        other: other.event,
        startsAt: new Date(gap.from).toISOString(),
        endsAt: new Date(gap.from + length).toISOString(),
      });
      return;
    }
  });
  return clashes;
}
