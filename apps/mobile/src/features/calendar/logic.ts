import type { Calendar, CalendarEvent, LocalDate } from "@personal-os/domain";
import {
  addLocalDays,
  localDateAt,
  localDateRange,
  localDateToIso,
  localMinuteChoices,
  parseLocalDate,
  sameLocalDate,
  startOfLocalWeek,
} from "@personal-os/domain";

/** Days loaded by the agenda from its anchor; the day view loads its own week. */
export const agendaDayCount = 14;
export const fallbackEventColor = "#777ce3";

export type DayEventLayout = {
  column: number;
  columns: number;
  endMinute: number;
  event: CalendarEvent;
  startMinute: number;
};
export type DayEvents = { allDay: CalendarEvent[]; timed: DayEventLayout[] };

// One owner timezone formats every timestamp on a screen; reuse its ICU formatters.
let formatters:
  | { timeZone: string; clock: Intl.DateTimeFormat; parts: Intl.DateTimeFormat }
  | undefined;
function formattersFor(timeZone: string) {
  if (formatters?.timeZone !== timeZone) {
    formatters = {
      timeZone,
      clock: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }),
      parts: new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        hourCycle: "h23",
        minute: "numeric",
        timeZone,
      }),
    };
  }
  return formatters;
}
export function localMinuteAt(instant: Date, timeZone: string) {
  const values = Object.fromEntries(
    formattersFor(timeZone)
      .parts.formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return Number(values.hour) * 60 + Number(values.minute);
}

export type WeekStart = "sunday" | "monday";

/** The seven local days of the week containing `day`, starting on the account's chosen weekday. */
export function weekDays(day: LocalDate, weekStartsOn: WeekStart = "sunday"): LocalDate[] {
  const start =
    weekStartsOn === "monday"
      ? addLocalDays(startOfLocalWeek(addLocalDays(day, -1)), 1)
      : startOfLocalWeek(day);
  return Array.from({ length: 7 }, (_, index) => addLocalDays(start, index));
}

/** The whole weeks that hold a month, so a grid can start on the account's first weekday. */
export function monthDays(month: LocalDate, weekStartsOn: WeekStart = "sunday"): LocalDate[] {
  const first = { ...month, day: 1 };
  const days: LocalDate[] = [];
  let week = weekDays(first, weekStartsOn);
  while (week.some((date) => date.month === month.month)) {
    days.push(...week);
    week = weekDays(addLocalDays(week[6] as LocalDate, 1), weekStartsOn);
  }
  return days;
}

export function monthTitle({ year, month }: LocalDate) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** "Today", "Tomorrow", "Yesterday", or the weekday; the date itself goes beneath. */
export function dayTitle(day: LocalDate, today: LocalDate) {
  if (sameLocalDate(day, today)) return "Today";
  if (sameLocalDate(day, addLocalDays(today, 1))) return "Tomorrow";
  if (sameLocalDate(day, addLocalDays(today, -1))) return "Yesterday";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(
    new Date(Date.UTC(day.year, day.month - 1, day.day)),
  );
}

/** The same where only a few letters fit: "Today", or "Wed". */
export function shortDayTitle(day: LocalDate, today: LocalDate) {
  return sameLocalDate(day, today) ? "Today" : formatDay(day, "weekday");
}

/** Bounded instant range for `count` local days starting at `from`. */
export function calendarRange(from: LocalDate, count: number, timeZone: string) {
  return localDateRange(from, addLocalDays(from, count), timeZone);
}

/** Provider all-day events are date-only; local ones are instants in the account timezone. */
export function allDaySpan(
  event: Pick<CalendarEvent, "provider" | "startsAt" | "endsAt">,
  timeZone: string,
): { first: LocalDate; last: LocalDate } {
  if (event.provider !== "local") {
    return {
      first: parseLocalDate(event.startsAt.slice(0, 10)),
      last: addLocalDays(parseLocalDate(event.endsAt.slice(0, 10)), -1),
    };
  }
  return {
    first: localDateAt(new Date(event.startsAt), timeZone),
    last: localDateAt(new Date(new Date(event.endsAt).getTime() - 1), timeZone),
  };
}

export function eventOccursOnDay(event: CalendarEvent, day: LocalDate, timeZone: string) {
  if (event.allDay && event.provider !== "local") {
    const date = localDateToIso(day);
    return date >= event.startsAt.slice(0, 10) && date < event.endsAt.slice(0, 10);
  }
  const range = calendarRange(day, 1, timeZone);
  const start = new Date(event.startsAt).getTime();
  return (
    start < new Date(range.to).getTime() &&
    // An event with no length still has its first moment, so one at midnight belongs to that day.
    Math.max(start + 1, new Date(event.endsAt).getTime()) > new Date(range.from).getTime()
  );
}

/**
 * One time an event happens. A repeating event is listed once for each, always under one id. An
 * event that happens once keeps its key when it moves, so a moved one keeps the keyboard focus.
 */
export const occurrenceKey = (event: Pick<CalendarEvent, "id" | "startsAt" | "recurrence">) =>
  event.recurrence?.length ? `${event.id}-${event.startsAt}` : event.id;

const byStart = (left: CalendarEvent, right: CalendarEvent) =>
  new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime() ||
  left.title.localeCompare(right.title) ||
  left.id.localeCompare(right.id);

/** Places a day's timed events in side-by-side columns wherever they overlap. */
export function layoutDayEvents(
  events: CalendarEvent[],
  day: LocalDate,
  timeZone: string,
  /** The least time an event is given, so a short one has room for its name. */
  leastMinutes = 15,
): DayEventLayout[] {
  const intervals = events
    .filter((event) => !event.allDay)
    .map((event) => {
      const startsAt = new Date(event.startsAt);
      const endsAt = new Date(event.endsAt);
      const startsToday = sameLocalDate(localDateAt(startsAt, timeZone), day);
      const endsToday = sameLocalDate(localDateAt(endsAt, timeZone), day);
      const startMinute = startsToday ? localMinuteAt(startsAt, timeZone) : 0;
      const endMinute = endsToday ? localMinuteAt(endsAt, timeZone) : 1440;
      // A repeated daylight-saving hour can end at an earlier wall-clock minute; use elapsed time.
      const minimum =
        startsToday && endsToday && endMinute <= startMinute
          ? Math.max(leastMinutes, (endsAt.getTime() - startsAt.getTime()) / 60_000)
          : leastMinutes;
      return {
        endMinute: Math.min(1440, Math.max(endMinute, startMinute + minimum)),
        event,
        startMinute,
      };
    })
    .sort(
      (left, right) =>
        left.startMinute - right.startMinute ||
        left.endMinute - right.endMinute ||
        left.event.id.localeCompare(right.event.id),
    );
  const result: DayEventLayout[] = [];
  let cluster: DayEventLayout[] = [];
  let clusterEnd = -1;
  let laneEnds: number[] = [];
  const flush = () => {
    for (const layout of cluster) result.push({ ...layout, columns: laneEnds.length });
    cluster = [];
    laneEnds = [];
  };
  for (const interval of intervals) {
    if (interval.startMinute >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    let column = laneEnds.findIndex((end) => end <= interval.startMinute);
    if (column < 0) column = laneEnds.length;
    laneEnds[column] = interval.endMinute;
    cluster.push({ ...interval, column, columns: 0 });
    clusterEnd = Math.max(clusterEnd, interval.endMinute);
  }
  flush();
  return result;
}

export function dayEvents(
  events: CalendarEvent[],
  day: LocalDate,
  timeZone: string,
  leastMinutes?: number,
): DayEvents {
  const today = events.filter((event) => eventOccursOnDay(event, day, timeZone));
  return {
    allDay: today.filter((event) => event.allDay).sort(byStart),
    timed: layoutDayEvents(today, day, timeZone, leastMinutes),
  };
}

/** Whether an event shares time with another: short ones drawn side by side may only be close. */
export function overlapsAnother(event: CalendarEvent, layouts: readonly DayEventLayout[]) {
  return layouts.some(
    ({ event: other }) =>
      other !== event &&
      Date.parse(other.startsAt) < Date.parse(event.endsAt) &&
      Date.parse(other.endsAt) > Date.parse(event.startsAt),
  );
}

/** Hours the day timeline draws: the working day, widened to contain every event. */
export function timelineHours(layouts: DayEventLayout[]) {
  return {
    startHour: Math.min(8, ...layouts.map((layout) => Math.floor(layout.startMinute / 60))),
    endHour: Math.max(18, ...layouts.map((layout) => Math.ceil(layout.endMinute / 60))),
  };
}

/**
 * Lines a narrow timeline title may use. It wraps only between words: when the longest word is
 * wider than the block, it keeps one ellipsized line rather than breaking inside the word. The
 * width estimate is deliberately generous for 12pt semibold text; unknown widths stay on one line.
 */
export function timelineTitleLines(
  title: string,
  textWidth: number,
  blockHeight: number,
  { lineHeight = 16, charWidth = 7.2, verticalPadding = 8 } = {},
) {
  const available = Math.max(1, Math.floor((blockHeight - verticalPadding) / lineHeight));
  if (available === 1 || textWidth <= 0) return 1;
  const longest = Math.max(0, ...title.split(/\s+/).map((word) => word.length));
  return longest * charWidth <= textWidth ? available : 1;
}

export function formatHour(hour: number) {
  if (hour % 24 === 0) return "12 AM";
  if (hour === 12) return "12 PM";
  return hour < 12 ? `${hour} AM` : `${hour - 12} PM`;
}

export function formatClock(value: string, timeZone: string) {
  // Newer ICU separates the day period with a narrow no-break space; keep labels plain.
  return formattersFor(timeZone)
    .clock.format(new Date(value))
    .replace(/\u202f/g, " ");
}

/** Given `today`, a day in another year says which. */
export function formatDay(
  day: LocalDate,
  style: "long" | "short" | "weekday" = "long",
  today?: LocalDate,
) {
  return new Intl.DateTimeFormat(
    "en-US",
    style === "weekday"
      ? { timeZone: "UTC", weekday: "short" }
      : {
          day: "numeric",
          month: style === "long" ? "long" : "short",
          timeZone: "UTC",
          weekday: style === "long" ? "long" : "short",
          ...(today && today.year !== day.year && { year: "numeric" }),
        },
  ).format(new Date(Date.UTC(day.year, day.month - 1, day.day)));
}

function intervalClocks(event: Pick<CalendarEvent, "startsAt" | "endsAt">, timeZone: string) {
  // Both endpoints can lie in the *same* pass through a repeated hour. Compare the
  // possible instants as well as the offsets across the interval.
  const reading = (value: string) => {
    const at = new Date(value);
    const day = localDateAt(at, timeZone);
    const minute = localMinuteAt(at, timeZone);
    return {
      repeated: localMinuteChoices(day, minute, timeZone).length > 1,
      offset:
        Date.UTC(day.year, day.month - 1, day.day) / 60_000 +
        minute -
        Math.floor(at.getTime() / 60_000),
    };
  };
  const from = reading(event.startsAt);
  const to = reading(event.endsAt);
  if (!from.repeated && !to.repeated && from.offset === to.offset) {
    return {
      start: formatClock(event.startsAt, timeZone),
      end: formatClock(event.endsAt, timeZone),
    };
  }
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  return {
    start: clock.format(new Date(event.startsAt)),
    end: clock.format(new Date(event.endsAt)),
  };
}

/** A row's time on one day, honest about events that continue from or into other days. */
export function eventTimeLabel(event: CalendarEvent, day: LocalDate, timeZone: string) {
  if (event.allDay) return "All day";
  const startsToday = sameLocalDate(localDateAt(new Date(event.startsAt), timeZone), day);
  // An end is exclusive: an event ending exactly at midnight ends on the day before.
  const lastInstant = new Date(
    Math.max(new Date(event.startsAt).getTime(), new Date(event.endsAt).getTime() - 1),
  );
  const endsToday = sameLocalDate(localDateAt(lastInstant, timeZone), day);
  const { start, end } = intervalClocks(event, timeZone);
  if (startsToday && endsToday) return `${start} – ${end}`;
  if (startsToday) return `From ${start}`;
  // Ending at the midnight that closes this day fills it; "Until 12:00 AM" would read as its start.
  if (endsToday && sameLocalDate(localDateAt(new Date(event.endsAt), timeZone), day))
    return `Until ${end}`;
  return "Continues all day";
}

/** The complete date and time of an event for its detail view. */
export function eventWhenLabel(
  event: Pick<CalendarEvent, "allDay" | "provider" | "startsAt" | "endsAt">,
  timeZone: string,
  /** Given, a day in another year says which. */
  today?: LocalDate,
) {
  if (event.allDay) {
    const { first, last } = allDaySpan(event, timeZone);
    return sameLocalDate(first, last)
      ? `${formatDay(first, "long", today)} · All day`
      : `${formatDay(first, "short", today)} – ${formatDay(last, "short", today)} · All day`;
  }
  const first = localDateAt(new Date(event.startsAt), timeZone);
  const last = localDateAt(new Date(event.endsAt), timeZone);
  const { start, end } = intervalClocks(event, timeZone);
  return sameLocalDate(first, last)
    ? `${formatDay(first, "long", today)} · ${start} – ${end}`
    : `${formatDay(first, "short", today)}, ${start} – ${formatDay(last, "short", today)}, ${end}`;
}

const reminderUnits = [
  ["week", 10_080],
  ["day", 1440],
  ["hour", 60],
  ["minute", 1],
] as const;
/** "90" becomes "1 hour 30 minutes before"; zero is the start itself. */
export function reminderLabel(minutes: number) {
  if (minutes <= 0) return "At start";
  let rest = minutes;
  const parts: string[] = [];
  for (const [unit, size] of reminderUnits) {
    const count = Math.floor(rest / size);
    rest -= count * size;
    if (count) parts.push(`${count} ${unit}${count === 1 ? "" : "s"}`);
  }
  return `${parts.join(" ")} before`;
}

/** A zone's spoken name at the event's time, such as "Eastern Standard Time". */
export function timeZoneName(timeZone: string, at: string) {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "long" })
      .formatToParts(new Date(at))
      .find((part) => part.type === "timeZoneName")?.value;
    if (name) return name;
  } catch {
    // An identifier this runtime does not know still reads better without underscores.
  }
  return timeZone.replace(/_/g, " ");
}

const providerLabels = { google: "Google", icloud: "iCloud", local: "nohmi" } as const;
export function calendarSourceLabel(calendar: Pick<Calendar, "provider" | "source">) {
  return calendar.source?.accountLabel ?? providerLabels[calendar.provider];
}

/** What is known about how current a calendar's events are; never implies a sync that didn't run. */
export function calendarFreshness(
  calendar: Calendar,
  timeZone: string,
): { label: string; attention: boolean } {
  if (calendar.provider === "local") return { label: "Stored in nohmi", attention: false };
  const health = calendar.source?.health;
  if (health?.state === "reconnect")
    return { label: health.message ?? "Reconnect this account to update", attention: true };
  if (calendar.source?.syncStatus === "error" || health?.state === "service_attention")
    return {
      label: calendar.source?.syncError ?? health?.message ?? "Couldn’t update from the provider",
      attention: true,
    };
  if (!calendar.lastSyncedAt) return { label: "Not updated yet", attention: true };
  const day = localDateAt(new Date(calendar.lastSyncedAt), timeZone);
  return {
    label: `Updated ${formatDay(day, "short")}, ${formatClock(calendar.lastSyncedAt, timeZone)}`,
    attention: false,
  };
}

/** The event's place, or null when the location only holds the call's web address. */
export function eventPlace(event: Pick<CalendarEvent, "location">): string | null {
  const location = event.location?.trim();
  return location && !/^https?:\/\/\S+$/i.test(location) ? location : null;
}

const responseLabels = {
  accepted: "Accepted",
  declined: "Declined",
  needs_action: "No response",
  tentative: "Maybe",
} as const;
export function attendeeLabel(attendee: NonNullable<CalendarEvent["attendees"]>[number]): {
  title: string;
  subtitle: string;
} {
  return {
    title: attendee.name ?? attendee.email,
    subtitle: [attendee.isOrganizer ? "Organizer" : null, responseLabels[attendee.response]]
      .filter(Boolean)
      .join(" · "),
  };
}

/** Dated tasks and reminders due on one local day, earliest first. */
export function itemsDueOnDay<T extends { record: { dueAt: string | null; title: string } }>(
  items: readonly T[],
  day: LocalDate,
  timeZone: string,
): T[] {
  return items
    .filter(
      (item) =>
        item.record.dueAt !== null &&
        sameLocalDate(localDateAt(new Date(item.record.dueAt), timeZone), day),
    )
    .sort(
      (left, right) =>
        new Date(left.record.dueAt as string).getTime() -
          new Date(right.record.dueAt as string).getTime() ||
        left.record.title.localeCompare(right.record.title),
    );
}
