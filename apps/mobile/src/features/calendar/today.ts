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

export type TodayRow =
  | { kind: "event"; key: string; occurrence: CalendarOccurrence; now: boolean }
  | { kind: "free"; key: string; block: CalendarFreeBlock };

/**
 * The rest of today in time order: events in progress, the events after the next commitment,
 * and each free block placed where it falls between them.
 */
export function restOfToday(today: CalendarToday): TodayRow[] {
  const rows: (TodayRow & { at: number })[] = [
    ...today.happeningNow.map((occurrence) => ({
      kind: "event" as const,
      key: `now-${occurrence.event.id}-${occurrence.startsAt}`,
      occurrence,
      now: true,
      at: new Date(occurrence.startsAt).getTime(),
    })),
    ...today.later.map((occurrence) => ({
      kind: "event" as const,
      key: `later-${occurrence.event.id}-${occurrence.startsAt}`,
      occurrence,
      now: false,
      at: new Date(occurrence.startsAt).getTime(),
    })),
    ...today.freeTime.blocks.map((block) => ({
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

/** What Calendar says about free time it cannot fully see; null when nothing is missing. */
export function freeTimeCaveats(today: CalendarToday): string[] {
  const { othersCalendars, unexpandedRepeatingEvents } = today.freeTime;
  const notes: string[] = [];
  if (othersCalendars.length === 1)
    notes.push(`${othersCalendars[0]?.name} belongs to someone else and doesn’t reduce free time.`);
  else if (othersCalendars.length > 1)
    notes.push(
      `${othersCalendars.length} calendars belong to other people and don’t reduce free time.`,
    );
  if (unexpandedRepeatingEvents === 1)
    notes.push("One repeating event couldn’t be read, so free time may be shorter.");
  else if (unexpandedRepeatingEvents > 1)
    notes.push(
      `${unexpandedRepeatingEvents} repeating events couldn’t be read, so free time may be shorter.`,
    );
  return notes;
}

/**
 * What today's checks point out that is still ahead: meal windows with no room and a stretch
 * with no break. Past windows are left out; they can no longer be acted on.
 */
export function dayNotes(checks: CalendarDayChecks, timeZone: string, now: Date) {
  const current = now.getTime();
  const notes: { key: string; kind: "meal" | "overload"; text: string }[] = [];
  for (const meal of checks.meals) {
    if (meal.hasRoom || Date.parse(meal.window.endsAt) <= current) continue;
    notes.push({
      key: `meal-${meal.meal}`,
      kind: "meal",
      text: `No room for ${meal.meal}, ${freeBlockLabel(meal.window, timeZone)}.`,
    });
  }
  const { overload } = checks;
  if (overload && Date.parse(overload.endsAt) > current)
    notes.push({
      key: "overload",
      kind: "overload",
      text: `${durationLabel(overload.minutes)} with no break, ${freeBlockLabel(overload, timeZone)}.`,
    });
  return notes;
}

/** "45 min of must-dos · 6 hr free", or null when nothing is due today. */
export function mustDoSummary(mustDos: CalendarDayChecks["mustDos"]) {
  if (!mustDos.tasks.length) return null;
  const free = mustDos.freeMinutes
    ? `${durationLabel(mustDos.freeMinutes)} free`
    : "No free time left";
  const work = mustDos.estimatedMinutes
    ? `${durationLabel(mustDos.estimatedMinutes)} of must-dos`
    : `${mustDos.tasks.length} must-do${mustDos.tasks.length === 1 ? "" : "s"}`;
  return `${work} · ${free}`;
}
