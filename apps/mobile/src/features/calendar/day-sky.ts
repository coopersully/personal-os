import type {
  CalendarEvent,
  CalendarOccurrence,
  CalendarToday,
  LocalDate,
} from "@personal-os/domain";
import { localDateAt, parseLocalDate } from "@personal-os/domain";
import {
  eventOccursOnDay,
  eventPlace,
  fallbackEventColor,
  formatClock,
  layoutDayEvents,
  localMinuteAt,
} from "./logic";
import { carve, hasCompleteAvailability, holdsTime, occurrenceEvent, onYourDay } from "./today";
import type { CalendarsById } from "./ui";

/** Everything the sky draws, in minutes after local midnight. */
export type DaySky = {
  from: number;
  to: number;
  now: number;
  blocks: SkyBlock[];
  free: { start: number; end: number }[];
  /** The words on the free time, when the page offers one gap: "4 to 6". */
  offer?: string;
};
export type SkyBlock = {
  start: number;
  end: number;
  color: string;
  lane: number;
  lanes: number;
  finished: boolean;
  /** On a calendar the person shows but can't change, so it is drawn as an outline. */
  theirs?: boolean;
};

const hour = 60;
/** The day the sky shows, 7 AM to 11 PM, unless an event or the time falls outside it. */
const usualDay = { from: 7 * hour, to: 23 * hour };
/** Room kept beside the sun or moon when the range has to widen for it. */
const nowMargin = 30;

/** The sky's color through the day: night, dawn, day, sunset, dusk and night again. */
const skyColors = [
  [0, "#15234a"],
  [4.5 * hour, "#15234a"],
  [5.25 * hour, "#7f66a0"],
  [7 * hour, "#f3b99a"],
  [9.25 * hour, "#a9cfe8"],
  [15 * hour, "#cbe5f4"],
  [18 * hour, "#f6c48d"],
  [19.75 * hour, "#7f66a0"],
  [22.5 * hour, "#15234a"],
  [24 * hour, "#15234a"],
] as const;

const channels = (color: string) =>
  [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16));

export function skyColor(minute: number): string {
  const after = skyColors.findIndex(([at]) => at >= minute);
  const [toAt, to] = skyColors[Math.max(after, 0)] as (typeof skyColors)[number];
  const [fromAt, from] = skyColors[Math.max(after - 1, 0)] as (typeof skyColors)[number];
  const share = toAt === fromAt ? 0 : (minute - fromAt) / (toAt - fromAt);
  const start = channels(from);
  return `#${channels(to)
    .map((value, index) => {
      const first = start[index] as number;
      return Math.round(first + (value - first) * share)
        .toString(16)
        .padStart(2, "0");
    })
    .join("")}`;
}

/** Gradient stops from the left edge of the sky to its right edge. */
export function skyStops(from: number, to: number) {
  const inner = skyColors.map(([at]) => at).filter((at) => at > from && at < to);
  return [from, ...inner, to].map((at) => ({
    offset: (at - from) / (to - from),
    color: skyColor(at),
  }));
}

function luminance(color: string) {
  const [red, green, blue] = channels(color).map((value) => {
    const share = value / 255;
    return share <= 0.03928 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
export function contrast(left: string, right: string) {
  const [low, high] = [luminance(left), luminance(right)].sort((a, b) => a - b) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** Dark or white words, whichever reads better on the sky at this time. */
export function skyInk(minute: number) {
  const sky = skyColor(minute);
  return contrast("#202024", sky) >= contrast("#ffffff", sky) ? "#202024" : "#ffffff";
}

/** Whether an event is on a calendar the person can change, or is a copy of one that is. */
function isYours(event: CalendarEvent, calendars: CalendarsById) {
  return [event.calendarId, ...(event.sourceCalendarIds ?? [])].some((id) => {
    const calendar = calendars.get(id);
    return !!calendar && (calendar.isPrimary || calendar.isWritable);
  });
}

/**
 * Timed events that have already ended today. The today answer leaves them out, so they come from
 * the day's events. Copies of an event on the list, events that hold no time and invitations the
 * account declined are left out, as the answer does. A repeating event's record has only its first
 * date, so its time today can't be drawn.
 */
export function finishedEvents(
  events: readonly CalendarEvent[],
  calendars: CalendarsById,
  now: Date,
  timeZone: string,
): CalendarEvent[] {
  const today = localDateAt(now, timeZone);
  const listed = new Set(events.map((event) => event.id));
  return events.filter((event) => {
    const account = calendars.get(event.calendarId)?.source?.accountLabel?.toLowerCase();
    return (
      Date.parse(event.endsAt) <= now.getTime() &&
      !event.allDay &&
      eventOccursOnDay(event, today, timeZone) &&
      !event.recurrence.length &&
      event.status !== "cancelled" &&
      event.transparency !== "free" &&
      !(event.blockSourceEventId && listed.has(event.blockSourceEventId)) &&
      calendars.has(event.calendarId) &&
      !event.attendees?.some(
        ({ email, response }) => response === "declined" && email.toLowerCase() === account,
      )
    );
  });
}

export function daySky({
  today,
  finished,
  calendars,
  now,
  offer,
}: {
  today: CalendarToday;
  finished: readonly CalendarEvent[];
  calendars: CalendarsById;
  now: Date;
  /** The one gap a question is about; the rest of the free time is then left out. */
  offer?: { startsAt: string; endsAt: string; words: string } | undefined;
}): DaySky {
  const { timeZone } = today;
  const day = parseLocalDate(today.date);
  const minute = localMinuteAt(now, timeZone);
  const ahead = [
    ...today.happeningNow,
    ...(today.next ? [today.next.occurrence] : []),
    ...today.later,
  ]
    .filter(onYourDay)
    .map((item) => ({ event: occurrenceEvent(item), theirs: !holdsTime(item) }))
    // The next commitment may be just past midnight, off the right edge of this sky.
    .filter(({ event }) => eventOccursOnDay(event, day, timeZone));
  const theirs = new Set([
    ...finished.filter((event) => !isYours(event, calendars)),
    ...ahead.filter((item) => item.theirs).map(({ event }) => event),
  ]);
  const blocks = layoutDayEvents([...finished, ...ahead.map(({ event }) => event)], day, timeZone)
    .map(({ event, startMinute, endMinute, column, columns }) => ({
      start: startMinute,
      end: endMinute,
      color: calendars.get(event.calendarId)?.color ?? fallbackEventColor,
      lane: column,
      lanes: columns,
      finished: Date.parse(event.endsAt) <= now.getTime(),
      theirs: theirs.has(event),
    }))
    // Last night's event is over; it must not stretch today's sky back to midnight.
    .filter((block) => !(block.finished && block.start === 0));
  const gaps = (offer ? [offer] : hasCompleteAvailability(today) ? today.freeTime.blocks : [])
    .filter((block) => Date.parse(block.endsAt) > now.getTime())
    .map((block) => {
      const start = Math.max(minute, localMinuteAt(new Date(block.startsAt), timeZone));
      return { start, end: localMinuteAt(new Date(block.endsAt), timeZone) || 24 * hour };
    })
    .filter((block) => block.end > block.start);
  // The server leaves other people's events out of what is busy, but a gap never runs under one.
  const free = offer ? gaps : carve(gaps, blocks);
  const first = Math.min(minute - nowMargin, ...[...blocks, ...free].map(({ start }) => start));
  const last = Math.max(minute + nowMargin, ...[...blocks, ...free].map(({ end }) => end));
  return {
    from: Math.max(0, Math.min(usualDay.from, Math.floor(first / hour) * hour)),
    to: Math.min(24 * hour, Math.max(usualDay.to, Math.ceil(last / hour) * hour)),
    now: minute,
    blocks,
    free,
    ...(offer && { offer: offer.words }),
  };
}

export const missingRepeating =
  "Repeating events that finished earlier today may be missing from the drawing.";

const weekdays = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

/**
 * Whether a repeating event may have finished today without being drawn. Google keeps a record for
 * each occurrence; other series keep only their rule, so this rules out what can't have happened
 * and errs toward saying so.
 */
export function mayMissRepeating(
  events: readonly CalendarEvent[],
  today: CalendarToday,
  calendars: CalendarsById,
  now: Date,
) {
  const ahead = new Set(
    [...today.happeningNow, ...(today.next ? [today.next.occurrence] : []), ...today.later].map(
      ({ event }) => event.id,
    ),
  );
  return events.some((event) => {
    if (
      !event.recurrence.length ||
      event.provider === "google" ||
      event.allDay ||
      event.status === "cancelled" ||
      event.transparency === "free" ||
      !calendars.has(event.calendarId) ||
      ahead.has(event.id) ||
      Date.parse(event.endsAt) > now.getTime()
    )
      return false;
    const start = new Date(event.startsAt);
    const startMinute = localMinuteAt(start, event.timezone);
    const endMinute = localMinuteAt(new Date(event.endsAt), event.timezone);
    // Later today than now, so today's occurrence, if any, is not over.
    if (endMinute > startMinute && endMinute > localMinuteAt(now, event.timezone)) return false;
    const rule = event.recurrence.find((line) => /^RRULE:/i.test(line))?.toUpperCase() ?? "";
    const until = /UNTIL=(\d{8})/.exec(rule)?.[1];
    if (until && until < today.date.replaceAll("-", "")) return false;
    // A weekly event on other weekdays; only certain when it is kept in the planning time zone.
    if (!rule.includes("FREQ=WEEKLY") || event.timezone !== today.timeZone) return true;
    const weekday = (day: LocalDate) =>
      weekdays[new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay()] as string;
    const days = /BYDAY=([^;]+)/.exec(rule)?.[1]?.split(",") ?? [
      weekday(localDateAt(start, event.timezone)),
    ];
    return endMinute <= startMinute || days.includes(weekday(parseLocalDate(today.date)));
  });
}

/**
 * What the drawing shows, in words; the times and names are in the list below it. `earlier` says
 * whether the events that already ended today are all known.
 */
export function daySkyLabel(sky: DaySky, earlier: "complete" | "repeating" | "unread") {
  const finished = sky.blocks.filter((block) => block.finished).length;
  const current = sky.blocks.filter((block) => !block.finished && block.start <= sky.now).length;
  const ahead = sky.blocks.length - finished - current;
  const counts = [
    finished ? `${finished} finished` : null,
    current ? `${current} happening now` : null,
    ahead ? `${ahead} still to come` : null,
  ].filter(Boolean);
  return [
    "Your day as a sky.",
    counts.length
      ? `Events: ${counts.join(", ")}.`
      : earlier === "complete"
        ? "No events that hold your time."
        : null,
    earlier === "unread" ? "Events from earlier today aren’t shown." : null,
    earlier === "repeating" ? missingRepeating : null,
  ]
    .filter(Boolean)
    .join(" ");
}

/** "52 minutes", "1 hour 30 minutes", "about 5 hours". */
export function spokenDuration(minutes: number) {
  const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? "" : "s"}`;
  if (minutes >= 3 * hour) return `about ${Math.round(minutes / hour)} hours`;
  const hours = Math.floor(minutes / hour);
  const rest = minutes % hour;
  return [hours ? count(hours, "hour") : null, rest ? count(rest, "minute") : null]
    .filter(Boolean)
    .join(" ");
}

/** One line of at most `length` characters, cut between words. */
export function shorten(value: string, length: number) {
  const line = value.replace(/\s+/g, " ").trim();
  if (line.length <= length) return line;
  const cut = line.slice(0, length);
  const space = cut.lastIndexOf(" ");
  return `${(space > length / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

const minutesUntil = (instant: string, now: Date) =>
  Math.max(1, Math.ceil((Date.parse(instant) - now.getTime()) / 60_000));

/**
 * The page's sentence: the event in progress, else the next commitment, else that the day is
 * clear. Something that lasts for days, such as a trip, gives way to the next commitment. `lead` is
 * the event the sentence is about. Expects an answer already moved on to `now`.
 */
export function todayHeadline(
  today: CalendarToday,
  now: Date,
): { title: string; detail?: string; lead: CalendarOccurrence | null } {
  const next = today.next?.occurrence;
  const current = today.happeningNow.filter(onYourDay);
  const clash =
    next &&
    [...current, ...today.later.filter(onYourDay)].find(
      (other) =>
        Date.parse(other.startsAt) < Date.parse(next.endsAt) &&
        Date.parse(other.endsAt) > Date.parse(next.startsAt),
    );
  const overlaps = clash && `Overlaps ${shorten(clash.event.title, 40)}.`;
  const brief = current.find((item) => minutesUntil(item.endsAt, now) < 24 * hour);
  const lead = brief ?? (next ? undefined : current[0]);
  if (next && !lead) {
    const place = eventPlace(next.event);
    return {
      lead: next,
      title: `${shorten(next.event.title, 60)} in ${spokenDuration(minutesUntil(next.startsAt, now))}`,
      detail: [
        `${formatClock(next.startsAt, today.timeZone).replace(/ [AP]M$/, "")}${place ? ` at ${shorten(place, 60)}` : ""}.`,
        overlaps,
      ]
        .filter(Boolean)
        .join(" "),
    };
  }
  // All-day events and events marked free are still on the list below.
  const others =
    today.allDay.length > 0 ||
    [...today.happeningNow, ...today.later].some((item) => !onYourDay(item));
  if (!lead)
    return {
      lead: null,
      title: others ? "Nothing else holds your time today" : "Nothing else today",
    };
  const several = current.length > 1 && `${current.length} events are on now.`;
  const after = next
    ? `Next, ${shorten(next.event.title, 40)} at ${formatClock(next.startsAt, today.timeZone)}.`
    : !several && (others ? "Nothing else holds your time today." : "Nothing else today.");
  return {
    lead,
    title: `${shorten(lead.event.title, 60)} ${brief ? `until ${formatClock(lead.endsAt, today.timeZone)}` : "is on now"}`,
    detail: [several, after, overlaps].filter(Boolean).join(" "),
  };
}
