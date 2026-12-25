import type { CalendarEvent, CalendarFreeBlock, LocalDate } from "@personal-os/domain";
import {
  addLocalDays,
  calendarLongEventMinutes,
  localDateAt,
  marksWorkHours,
  sameLocalDate,
} from "@personal-os/domain";
import {
  allDaySpan,
  calendarRange,
  eventOccursOnDay,
  eventPlace,
  eventTimeLabel,
  formatClock,
  formatDay,
  occurrenceKey,
} from "./logic";
import { type dayNotes, durationLabel } from "./today";

export type DayNote = ReturnType<typeof dayNotes>[number];
export type AllDayItem = {
  key: string;
  event: CalendarEvent;
  /** "day 6 of 8", when it lasts longer than a day. */
  count: string | null;
};
export type AgendaRow = {
  key: string;
  /** The time beside the row; null when the row above already says it, or it has none. */
  time: string | null;
} & (
  | { kind: "event"; event: CalendarEvent; running: boolean; detail: string }
  | { kind: "free"; words: string }
  | { kind: "note"; note: DayNote }
  | { kind: "now"; clock: string }
);
export type AgendaDay = { allDay: AllDayItem[]; earlier: AgendaRow[]; rows: AgendaRow[] };

const dayNumber = ({ year, month, day }: LocalDate) => Date.UTC(year, month - 1, day) / 86_400_000;
const minutesBetween = (from: number, to: number) => Math.max(1, Math.ceil((to - from) / 60_000));

/** The words under an event's name: how long it lasts, how long is left, or when it ends. */
export function agendaDetail(event: CalendarEvent, day: LocalDate, timeZone: string, now: Date) {
  const start = Date.parse(event.startsAt);
  const end = Date.parse(event.endsAt);
  const minutes = (end - start) / 60_000;
  const label = eventTimeLabel(event, day, timeZone);
  const running = start <= now.getTime() && end > now.getTime();
  // What holds other events, such as a work day, is read by when it ends.
  const long = minutes >= calendarLongEventMinutes || marksWorkHours(event.title);
  const time = label.startsWith("From ")
    ? `Until ${sameLocalDate(localDateAt(new Date(end), timeZone), addLocalDays(day, 1)) ? `${formatClock(event.endsAt, timeZone)} the next day` : formatDay(localDateAt(new Date(end - 1), timeZone), "short")}`
    : label.startsWith("Until ")
      ? label
      : long
        ? `Until ${formatClock(event.endsAt, timeZone)}`
        : running
          ? `Now, ${durationLabel(minutesBetween(now.getTime(), end))} left`
          : minutes > 0
            ? durationLabel(Math.round(minutes))
            : null;
  return [
    event.status === "cancelled" ? "Cancelled" : event.status === "tentative" ? "Tentative" : null,
    time,
    eventPlace(event),
    event.conferenceUrl ? "Video call" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What lasts all day, first the ones that began first, each saying which of its days this is. */
export function allDayItems(
  events: readonly CalendarEvent[],
  day: LocalDate,
  timeZone: string,
): AllDayItem[] {
  return [...events]
    .sort(
      (one, other) =>
        Date.parse(one.startsAt) - Date.parse(other.startsAt) ||
        one.title.localeCompare(other.title),
    )
    .map((event) => {
      // Something with times that runs for days is counted by the days it touches.
      const { first, last } = allDaySpan(
        event.allDay ? event : { ...event, provider: "local" },
        timeZone,
      );
      const days = dayNumber(last) - dayNumber(first) + 1;
      return {
        key: occurrenceKey(event),
        event,
        count: days > 1 ? `day ${dayNumber(day) - dayNumber(first) + 1} of ${days}` : null,
      };
    });
}

/**
 * One day as a list read from top to bottom. What lasts all day stands apart from what has a time.
 * On today, what is over folds away and the present moment sits between what is on and what is next.
 */
export function agendaDay({
  events,
  day,
  timeZone,
  now,
  today = false,
  free = [],
  notes = [],
}: {
  events: readonly CalendarEvent[];
  day: LocalDate;
  timeZone: string;
  now: Date;
  /** Marks the present moment and folds what is over. */
  today?: boolean;
  free?: readonly CalendarFreeBlock[];
  notes?: readonly DayNote[];
}): AgendaDay {
  const range = calendarRange(day, 1, timeZone);
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  const current = now.getTime();
  const timed: { at: number; order: number; over: boolean; row: AgendaRow }[] = [];
  const spanning: CalendarEvent[] = [];
  for (const event of events) {
    if (!eventOccursOnDay(event, day, timeZone)) continue;
    const start = Date.parse(event.startsAt);
    const end = Date.parse(event.endsAt);
    // The middle of something that runs for days has no time of its own on this day.
    if (event.allDay || (start < from && end >= to)) {
      spanning.push(event);
      continue;
    }
    timed.push({
      at: start,
      order: 1,
      over: today && Math.max(end, start + 1) <= current,
      row: {
        kind: "event",
        key: occurrenceKey(event),
        time: start < from ? null : formatClock(event.startsAt, timeZone),
        event,
        running: today && start <= current && end > current,
        detail: agendaDetail(event, day, timeZone, now),
      },
    });
  }
  for (const block of free) {
    // Away from home, the account's day can reach into another day here.
    const at = Math.max(Date.parse(block.startsAt), today ? current : 0, from);
    const minutes = Math.floor((Math.min(Date.parse(block.endsAt), to) - at) / 60_000);
    if (minutes < 1) continue;
    timed.push({
      at,
      order: 2,
      over: false,
      row: {
        kind: "free",
        key: `free-${block.startsAt}`,
        time: formatClock(new Date(at).toISOString(), timeZone),
        words: `${durationLabel(minutes)} free`,
      },
    });
  }
  for (const note of notes)
    timed.push({
      at: Math.max(Date.parse(note.startsAt), today ? current : 0),
      order: 3,
      over: false,
      row: { kind: "note", key: note.key, time: null, note },
    });
  const clock = formatClock(now.toISOString(), timeZone);
  if (today && timed.some(({ over }) => !over))
    timed.push({
      at: current,
      order: 1.5,
      over: false,
      row: { kind: "now", key: "now", time: clock, clock },
    });
  timed.sort(
    (one, other) =>
      one.at - other.at || one.order - other.order || one.row.key.localeCompare(other.row.key),
  );
  const said = (items: typeof timed) => {
    let last: string | null = null;
    return items.map(({ row }) => {
      if (row.time === null) return row;
      const time = row.time === last ? null : row.time;
      last = row.time;
      return { ...row, time };
    });
  };
  return {
    allDay: allDayItems(spanning, day, timeZone),
    earlier: said(timed.filter(({ over }) => over)),
    rows: said(timed.filter(({ over }) => !over)),
  };
}
