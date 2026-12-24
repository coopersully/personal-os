import type {
  CalendarDayChecks,
  CalendarEvent,
  CalendarFreeBlock,
  CalendarOccurrence,
  CalendarToday,
} from "@personal-os/domain";
import { formatClock } from "./logic";

/** "45 min", "2 hr", "1 hr 30 min". */
export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

/** How long until a start, counted from `now`; never negative. */
export function startsInLabel(startsAt: string, now: Date) {
  const minutes = Math.ceil((new Date(startsAt).getTime() - now.getTime()) / 60_000);
  if (minutes <= 0) return "Starting now";
  return `In ${durationLabel(minutes)}`;
}

/** "Until 11:30 AM · 20 min left", for an event in progress. */
export function untilLabel(endsAt: string, timeZone: string, now: Date) {
  const minutes = Math.max(1, Math.ceil((new Date(endsAt).getTime() - now.getTime()) / 60_000));
  return `Until ${formatClock(endsAt, timeZone)} · ${durationLabel(minutes)} left`;
}

/** An occurrence as an event record with the occurrence's own span, for rows and labels. */
export function occurrenceEvent(occurrence: CalendarOccurrence): CalendarEvent {
  return { ...occurrence.event, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt };
}

export function freeBlockLabel(
  block: Pick<CalendarFreeBlock, "startsAt" | "endsAt">,
  timeZone: string,
) {
  return `${formatClock(block.startsAt, timeZone)} – ${formatClock(block.endsAt, timeZone)}`;
}

/** Whether an occurrence can be the person's next commitment; answers before the flag count as true. */
export const holdsTime = (occurrence: CalendarOccurrence) => occurrence.countsAsNext !== false;

/**
 * Whether an occurrence is part of the day on the iPhone's Next: also what is on a calendar the
 * person shows but can't change, such as a family's. Free time stays the server's own rule.
 */
export const onYourDay = (occurrence: CalendarOccurrence) =>
  holdsTime(occurrence) ||
  (occurrence.event.status !== "cancelled" && occurrence.event.transparency !== "free");

/** The answer with the first thing still ahead on the person's day as next, whoever's it is. */
export function nextOnYourDay(today: CalendarToday, now: Date): CalendarToday {
  const upcoming = [...(today.next ? [today.next.occurrence] : []), ...today.later].sort(
    (one, other) => Date.parse(one.startsAt) - Date.parse(other.startsAt),
  );
  const next = upcoming.find(onYourDay);
  if (!next || next === today.next?.occurrence) return today;
  return {
    ...today,
    next: {
      occurrence: next,
      startsInMinutes: Math.ceil((Date.parse(next.startsAt) - now.getTime()) / 60_000),
      joinUrl: null,
    },
    later: upcoming.filter((occurrence) => occurrence !== next),
  };
}

type Stretch = { start: number; end: number };
/** What is left of some free stretches once what is shown over them is taken out. */
export const carve = (free: readonly Stretch[], taken: readonly Stretch[]) =>
  taken.reduce<Stretch[]>(
    (left, { start, end }) =>
      left.flatMap((stretch) =>
        start >= stretch.end || end <= stretch.start
          ? [stretch]
          : [
              { start: stretch.start, end: start },
              { start: end, end: stretch.end },
            ].filter((piece) => piece.end > piece.start),
      ),
    [...free],
  );

/**
 * The answer moved on to `now`, between two reads of it: ended events drop out, started ones are
 * happening, and the first commitment still ahead is next.
 */
export function todayAt(today: CalendarToday, now: Date): CalendarToday {
  const current = now.getTime();
  const left = [
    ...today.happeningNow,
    ...(today.next ? [today.next.occurrence] : []),
    ...today.later,
  ]
    .filter(({ endsAt }) => Date.parse(endsAt) > current)
    .sort((one, other) => Date.parse(one.startsAt) - Date.parse(other.startsAt));
  const upcoming = left.filter(({ startsAt }) => Date.parse(startsAt) > current);
  const next = upcoming.find(holdsTime);
  return {
    ...today,
    happeningNow: left.filter(({ startsAt }) => Date.parse(startsAt) <= current),
    next: next
      ? {
          occurrence: next,
          startsInMinutes: Math.ceil((Date.parse(next.startsAt) - current) / 60_000),
          joinUrl: next === today.next?.occurrence ? today.next.joinUrl : null,
        }
      : null,
    later: upcoming.filter((occurrence) => occurrence !== next),
    nothingLeft: !left.length,
  };
}

export type TodayRow =
  | { kind: "event"; key: string; occurrence: CalendarOccurrence }
  | { kind: "free"; key: string; block: CalendarFreeBlock };

/** Only current, complete occupancy can support a capacity conclusion. */
export function hasCompleteAvailability(today: CalendarToday) {
  return today.freeTime.coverage?.complete === true;
}

/**
 * The rest of today in time order: the events after the next commitment, and each free block
 * placed where it falls between them. Events in progress have their own section.
 */
export function restOfToday(today: CalendarToday): TodayRow[] {
  const rows: (TodayRow & { at: number })[] = [
    ...today.later.map((occurrence) => ({
      kind: "event" as const,
      key: `later-${occurrence.event.id}-${occurrence.startsAt}`,
      occurrence,
      at: new Date(occurrence.startsAt).getTime(),
    })),
    ...(hasCompleteAvailability(today) ? today.freeTime.blocks : []).map((block) => ({
      kind: "free" as const,
      key: `free-${block.startsAt}`,
      block,
      at: new Date(block.startsAt).getTime(),
    })),
  ];
  return rows
    .sort((left, right) => left.at - right.at || (left.kind === "free" ? 1 : -1))
    .map(({ at: _at, ...row }) => row as TodayRow);
}

/** What Calendar says about free time it cannot fully see; empty when nothing is missing. */
export function freeTimeCaveats(today: CalendarToday): string[] {
  const { othersCalendars } = today.freeTime;
  const notes: string[] = [];
  if (!today.freeTime.coverage) notes.push("Free time hasn’t been checked.");
  else if (!today.freeTime.coverage.complete) {
    notes.push(
      today.freeTime.coverage.reasons.includes("stale")
        ? "Calendar availability is out of date. Free time is unconfirmed."
        : "Calendar availability is incomplete. Free time is unconfirmed.",
    );
  }
  if (othersCalendars.length === 1)
    notes.push(`${othersCalendars[0]?.name} belongs to someone else and doesn’t reduce free time.`);
  else if (othersCalendars.length > 1)
    notes.push(
      `${othersCalendars.length} calendars belong to other people and don’t reduce free time.`,
    );
  return notes;
}

/**
 * What today's checks point out that is still ahead: meal windows with no room and a stretch
 * with no break. Past windows are left out; they can no longer be acted on.
 */
export function dayNotes(checks: CalendarDayChecks, timeZone: string, now: Date) {
  const current = now.getTime();
  const notes: { key: string; kind: "meal" | "overload"; title: string; when: string }[] = [];
  for (const meal of checks.meals) {
    if (meal.hasRoom || Date.parse(meal.window.endsAt) <= current) continue;
    notes.push({
      key: `meal-${meal.meal}`,
      kind: "meal",
      title: `No room for ${meal.meal}`,
      when: freeBlockLabel(meal.window, timeZone),
    });
  }
  const { overload } = checks;
  if (overload && Date.parse(overload.endsAt) > current)
    notes.push({
      key: "overload",
      kind: "overload",
      title: `${durationLabel(overload.minutes)} with no break`,
      when: freeBlockLabel(overload, timeZone),
    });
  return notes;
}

/** "45 min of must-dos · 6 hr free", or null when nothing is due today. */
export function mustDoSummary(mustDos: CalendarDayChecks["mustDos"], availabilityComplete = true) {
  if (!mustDos.tasks.length) return null;
  const free = mustDos.freeMinutes
    ? `${durationLabel(mustDos.freeMinutes)} free`
    : "No free time left";
  const work = mustDos.estimatedMinutes
    ? `${durationLabel(mustDos.estimatedMinutes)} of must-dos`
    : `${mustDos.tasks.length} must-do${mustDos.tasks.length === 1 ? "" : "s"}`;
  return availabilityComplete ? `${work} · ${free}` : work;
}
