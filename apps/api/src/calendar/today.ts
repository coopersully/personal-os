import type {
  Calendar,
  CalendarAheadItem,
  CalendarDayChecks,
  CalendarEvent,
  CalendarFreeBlock,
  CalendarOccurrence,
  CalendarToday,
  CalendarTodayPrivacy,
  LocalDate,
  Task,
} from "@personal-os/domain";
import {
  addLocalDays,
  type CalendarMeal,
  calendarBreakMinimumMinutes,
  calendarBusyTitle,
  calendarCommitment,
  calendarFreeBlockMinimumMinutes,
  calendarLongEventMinutes,
  calendarMealMinimumMinutes,
  calendarMealsNamed,
  calendarMealWindows,
  calendarOverloadMinutes,
  dateIn,
  localDateAt,
  localDateRange,
  localDateTimeToUtc,
  localDateToIso,
  marksWorkHours,
  sameLocalDate,
  secureLink,
} from "@personal-os/domain";
import ICAL from "ical.js";
import type { CalendarAvailability } from "./availability.js";
import { type IcloudOccurrence, icloudSeriesOccurrences } from "./icloud-series.js";

/*
 * Calendar's today answer (NOH-187) and free time (NOH-188), computed from records the API
 * already holds. Pure: the service reads the records, this decides what they mean.
 */

type Range = { from: number; to: number };
type Series = Pick<
  CalendarEvent,
  "allDay" | "provider" | "startsAt" | "endsAt" | "recurrence" | "timezone"
>;
type Occurrence<T extends Series> = Omit<CalendarOccurrence, "event"> & { event: T };

/** Most occurrences one repeating event may yield while expanding; a guard against runaway rules. */
const maximumIterations = 20_000;

/**
 * How far past midnight the next commitment may start. Late in the evening an event soon after
 * midnight is still what comes next, though it belongs to tomorrow.
 */
const nextPastMidnightMs = 3 * 60 * 60_000;

/** The end of the events the today answer needs: the week's end, or later when midnight is near. */
export function calendarTodayEnd(now: Date, weekEndsAt: string) {
  return new Date(Math.max(Date.parse(weekEndsAt), now.getTime() + nextPastMidnightMs));
}

/**
 * Whether a shown calendar is the person's own. Calendars nohmi can write to, and the primary
 * calendar, are theirs; read-only calendars are someone else's (a colleague's or a family
 * member's calendar shared with them, a subscription or a holiday feed). The providers' access
 * role is the only ownership signal stored today; a writable calendar shared by someone else
 * is counted as the person's.
 */
export function isOwnCalendar(calendar: Pick<Calendar, "isPrimary" | "isWritable">) {
  return calendar.isPrimary || calendar.isWritable;
}

function wallClock(instant: Date, timeZone: string) {
  const values = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      hourCycle: "h23",
      minute: "numeric",
      timeZone,
    })
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: localDateAt(instant, timeZone),
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

/** The local day an all-day event's start names. Provider all-day events are date-only. */
function allDayStart(event: Series, timeZone: string): LocalDate {
  if (event.provider !== "local") {
    const [year, month, day] = event.startsAt.slice(0, 10).split("-").map(Number);
    return { year: year as number, month: month as number, day: day as number };
  }
  return localDateAt(new Date(event.startsAt), timeZone);
}

/** The first and last local days (ISO) an all-day occurrence covers; its end is exclusive. */
function allDayDays(occurrence: CalendarOccurrence, timeZone: string) {
  const at = { ...occurrence.event, startsAt: occurrence.startsAt, endsAt: occurrence.endsAt };
  const first = allDayStart(at, timeZone);
  const end =
    occurrence.event.provider === "local"
      ? localDateAt(new Date(Date.parse(occurrence.endsAt) - 1), timeZone)
      : addLocalDays(allDayStart({ ...at, startsAt: occurrence.endsAt }, timeZone), -1);
  const last = localDateToIso(end);
  const firstIso = localDateToIso(first);
  return { first: firstIso, last: last < firstIso ? firstIso : last };
}

function allDayInstant(event: Series, date: LocalDate, timeZone: string) {
  return event.provider === "local"
    ? localDateTimeToUtc(date, 0, timeZone)
    : new Date(`${localDateToIso(date)}T00:00:00.000Z`);
}

function parseIcalDateTime(value: string) {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, , utc] = match;
  return {
    date: { year: Number(year), month: Number(month), day: Number(day) },
    minute: hour === undefined ? null : Number(hour) * 60 + Number(minute),
    utc: !!utc,
  };
}

/** EXDATE lines as excluded local dates (date-only values) and excluded instants. */
function exclusions(lines: readonly string[], eventTimeZone: string) {
  const dates = new Set<string>();
  const instants = new Set<number>();
  for (const line of lines) {
    if (!/^EXDATE[;:]/i.test(line)) continue;
    const separator = line.indexOf(":");
    const parameters = line.slice(0, separator);
    const zone = /TZID=([^;:]+)/i.exec(parameters)?.[1] ?? eventTimeZone;
    for (const raw of line.slice(separator + 1).split(",")) {
      const parsed = parseIcalDateTime(raw);
      if (!parsed) continue;
      if (parsed.minute === null) dates.add(localDateToIso(parsed.date));
      else if (parsed.utc)
        instants.add(
          Date.UTC(
            parsed.date.year,
            parsed.date.month - 1,
            parsed.date.day,
            Math.floor(parsed.minute / 60),
            parsed.minute % 60,
          ),
        );
      else instants.add(localDateTimeToUtc(parsed.date, parsed.minute, zone).getTime());
    }
  }
  return { dates, instants };
}

/**
 * The occurrences of one event that overlap `range`. A repeating event's rule is expanded in
 * the event's own timezone, so an occurrence keeps its wall-clock time across daylight saving.
 * Returns null when the rule cannot be expanded.
 */
export function eventOccurrences<T extends Series>(
  event: T,
  range: Range,
  timeZone: string,
): Occurrence<T>[] | null {
  const overlaps = (start: number, end: number) => start < range.to && end > range.from;
  const rules = event.recurrence.filter((line) => /^RRULE:/i.test(line));
  if (!event.recurrence.length) {
    const start = new Date(event.startsAt).getTime();
    const end = new Date(event.endsAt).getTime();
    return overlaps(start, end)
      ? [{ event, startsAt: event.startsAt, endsAt: event.endsAt, repeating: false }]
      : [];
  }
  // A series this rule set cannot fully describe is reported rather than half counted.
  if (rules.length !== 1 || event.recurrence.some((line) => /^RDATE/i.test(line))) return null;
  const duration = new Date(event.endsAt).getTime() - new Date(event.startsAt).getTime();
  const eventZone = event.allDay && event.provider === "local" ? timeZone : event.timezone;
  const first = event.allDay
    ? { date: allDayStart(event, timeZone), minute: 0 }
    : wallClock(new Date(event.startsAt), eventZone);
  const excluded = exclusions(event.recurrence, eventZone);
  let iterator: ReturnType<ICAL.Recur["iterator"]>;
  try {
    const rule = ICAL.Recur.fromString((rules[0] as string).replace(/^RRULE:/i, ""));
    iterator = rule.iterator(
      ICAL.Time.fromData({
        year: first.date.year,
        month: first.date.month,
        day: first.date.day,
        hour: Math.floor(first.minute / 60),
        minute: first.minute % 60,
        second: 0,
        isDate: event.allDay,
      }),
    );
  } catch {
    return null;
  }
  const result: Occurrence<T>[] = [];
  try {
    for (let index = 0; index < maximumIterations; index += 1) {
      const next = iterator.next();
      if (!next) return result;
      const date = { year: next.year, month: next.month, day: next.day };
      const start = event.allDay
        ? allDayInstant(event, date, timeZone)
        : localDateTimeToUtc(date, next.hour * 60 + next.minute, eventZone);
      if (start.getTime() >= range.to) return result;
      // An all-day event covers whole days, and the day the clocks change is not 24 hours long.
      const end = event.allDay
        ? allDayInstant(
            event,
            addLocalDays(date, Math.round(duration / 86_400_000)),
            timeZone,
          ).getTime()
        : start.getTime() + duration;
      if (excluded.dates.has(localDateToIso(date)) || excluded.instants.has(start.getTime()))
        continue;
      if (overlaps(start.getTime(), end))
        result.push({
          event,
          startsAt: start.toISOString(),
          endsAt: new Date(end).toISOString(),
          repeating: true,
        });
    }
  } catch {
    return null;
  }
  return null;
}

/** One iCloud occurrence as an event of its own, with any details that occurrence changed. */
function icloudOccurrence(event: CalendarEvent, found: IcloudOccurrence): CalendarOccurrence {
  const { startsAt, endsAt, declinedBy: _declinedBy, ...details } = found;
  return { event: { ...event, ...details }, startsAt, endsAt, repeating: true };
}

/**
 * One listed event as the times it happens in `range`: itself, or a repeating event once for each
 * occurrence. A series that cannot be read in full stays the one record it is stored as, when that
 * record's own time is in the range, so nothing listed before goes missing.
 */
export function eventsDuring(
  event: CalendarEvent,
  icloudData: unknown,
  range: Range,
  timeZone: string,
): CalendarEvent[] {
  const stored = Date.parse(event.endsAt) > range.from ? [event] : [];
  // Google is synced as one record for each occurrence already.
  if (!event.recurrence.length || event.provider === "google") return stored;
  const series =
    event.provider === "icloud"
      ? icloudSeriesOccurrences(icloudData, range, timeZone)?.map((found) =>
          icloudOccurrence(event, found),
        )
      : eventOccurrences(event, range, timeZone);
  return (
    series
      ?.filter(
        ({ startsAt, endsAt }) =>
          Date.parse(startsAt) < range.to && Date.parse(endsAt) > range.from,
      )
      .map(({ event: found, startsAt, endsAt }) => ({ ...found, startsAt, endsAt })) ?? stored
  );
}

/**
 * Every occurrence on shown calendars that overlaps `range`, earliest first. A Google series is
 * already synced as one record per occurrence, so a Google record that still carries a rule is
 * the series itself and is left out rather than counted twice. An iCloud record holds only the
 * rule; its moved, edited and deleted occurrences come from `icloudSeries`, read from the stored
 * document. A series that cannot be read in full is reported as not counted.
 */
export function expandOccurrences(
  events: readonly CalendarEvent[],
  range: Range,
  timeZone: string,
  icloudSeries?: ReadonlyMap<string, readonly IcloudOccurrence[] | null>,
) {
  const occurrences: CalendarOccurrence[] = [];
  let unexpanded = 0;
  for (const event of events) {
    if (event.recurrence.length && event.provider === "google") continue;
    if (event.recurrence.length && event.provider === "icloud") {
      const found = icloudSeries?.get(event.id);
      if (found) occurrences.push(...found.map((each) => icloudOccurrence(event, each)));
      else if (eventOccurrences(event, range, timeZone)?.length !== 0) unexpanded += 1;
      continue;
    }
    const found = eventOccurrences(event, range, timeZone);
    if (found === null) unexpanded += 1;
    else occurrences.push(...found);
  }
  occurrences.sort(
    (left, right) =>
      new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime() ||
      left.event.title.localeCompare(right.event.title) ||
      left.event.id.localeCompare(right.event.id),
  );
  return { occurrences, unexpanded };
}

/** Whether an occurrence holds the person's time: busy, not cancelled and not a declared free slot. */
export function occupiesTime(occurrence: CalendarOccurrence) {
  const { event } = occurrence;
  if (event.status === "cancelled" || (event.transparency ?? "busy") === "free") return false;
  // An all-day event (a birthday, a trip reminder) leaves the day open unless it is time off.
  return !event.allDay || event.eventType === "out_of_office";
}

/** The free stretches of `window` that no busy interval covers, longest kept as they fall. */
export function freeBlocks(
  window: Range,
  busy: readonly Range[],
  minimumMinutes = calendarFreeBlockMinimumMinutes,
): CalendarFreeBlock[] {
  const sorted = busy
    .map((interval) => ({
      from: Math.max(window.from, interval.from),
      to: Math.min(window.to, interval.to),
    }))
    .filter((interval) => interval.to > interval.from)
    .sort((left, right) => left.from - right.from);
  const blocks: CalendarFreeBlock[] = [];
  let cursor = window.from;
  const push = (from: number, to: number) => {
    const minutes = Math.floor((to - from) / 60_000);
    if (minutes >= minimumMinutes)
      blocks.push({
        startsAt: new Date(from).toISOString(),
        endsAt: new Date(to).toISOString(),
        minutes,
      });
  };
  for (const interval of sorted) {
    if (interval.from > cursor) push(cursor, interval.from);
    cursor = Math.max(cursor, interval.to);
  }
  if (window.to > cursor) push(cursor, window.to);
  return blocks;
}

type Named = Range & { title: string };
/** A day's timed events as its checks see them. Only times and meals leave here, never a name. */
export type CalendarDayTimes = {
  /** Everything but work hours, which free time and the checks are measured inside. */
  busy: Range[];
  /** What can crowd out a meal or a break: no meals, and no single event that fills half a day. */
  commitments: Range[];
  meals: (Range & { meal: CalendarMeal })[];
};

export function dayTimes(events: readonly Named[]): CalendarDayTimes {
  const times: CalendarDayTimes = { busy: [], commitments: [], meals: [] };
  for (const { title, from, to } of events) {
    if (marksWorkHours(title)) continue;
    times.busy.push({ from, to });
    const meals = calendarMealsNamed(title);
    for (const meal of meals) times.meals.push({ meal, from, to });
    if (!meals.length && to - from < calendarLongEventMinutes * 60_000)
      times.commitments.push({ from, to });
  }
  return times;
}

/** `ranges` without the time `taken` covers. */
function without(ranges: readonly Range[], taken: readonly Range[]) {
  return taken.reduce<Range[]>(
    (left, { from, to }) =>
      left.flatMap((range) =>
        from >= range.to || to <= range.from
          ? [range]
          : [
              { from: range.from, to: from },
              { from: to, to: range.to },
            ].filter((piece) => piece.to > piece.from),
      ),
    [...ranges],
  );
}

/**
 * The longest stretch of back-to-back `commitments` with no break; null when there is none. A gap
 * shorter than `calendarBreakMinimumMinutes` is no break, but a planned `meal` always is, however
 * short. One event alone is a choice, so it is not a stretch.
 */
export function longestStretch(
  commitments: readonly Range[],
  meals: readonly Range[] = [],
): Range | null {
  const stretches: Range[] = [];
  for (const { from, to } of without(commitments, meals).sort(
    (left, right) => left.from - right.from,
  )) {
    const last = stretches.at(-1);
    if (
      last &&
      from - last.to < calendarBreakMinimumMinutes * 60_000 &&
      !meals.some((meal) => meal.from < from && meal.to > last.to)
    )
      last.to = Math.max(last.to, to);
    else stretches.push({ from, to });
  }
  return stretches
    .filter(
      (stretch) => !commitments.some(({ from, to }) => from <= stretch.from && to >= stretch.to),
    )
    .reduce<Range | null>(
      (longest, stretch) =>
        longest && longest.to - longest.from >= stretch.to - stretch.from ? longest : stretch,
      null,
    );
}

export type WeekStart = "sunday" | "monday";

/** The first day after the week containing `day` ends. */
export function nextWeekStart(day: LocalDate, weekStartsOn: WeekStart): LocalDate {
  const weekday = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
  const offset = weekStartsOn === "monday" ? (weekday + 6) % 7 : weekday;
  return addLocalDays(day, 7 - offset);
}

export type CalendarTodayInput = {
  now: Date;
  timeZone: string;
  weekStartsOn: WeekStart;
  /** The person's planning window, in minutes after local midnight. */
  workday: { start: number; end: number };
  /** Server-owned busy spans. Hidden event details never enter the display projection. */
  occupancy?: Pick<CalendarAvailability, "allDayConflicts" | "coverage" | "dayTimes">;
  /** Shown (selected) calendars. */
  calendars: readonly Calendar[];
  /** Events on shown calendars from today to the end of the week, including repeating series. */
  events: readonly CalendarEvent[];
  /** Open tasks, or null when the caller cannot read Tasks. */
  tasks: readonly Task[] | null;
  /** The connected account's address for each calendar id, to spot invitations it declined. */
  calendarEmails?: ReadonlyMap<string, string>;
  /** Occurrences of each repeating iCloud event by event id; null when its document is unreadable. */
  icloudSeries?: ReadonlyMap<string, readonly IcloudOccurrence[] | null>;
};

/**
 * Where to join an event: its conference link, else its location when the location is itself a
 * web address (iCloud and many invitations put the video link there).
 */
export function joinUrl(event: Pick<CalendarEvent, "conferenceUrl" | "location">): string | null {
  return secureLink(event.conferenceUrl) ?? secureLink(event.location);
}

function isPrivate(occurrence: CalendarOccurrence) {
  return occurrence.event.visibility === "private";
}

/** A private occurrence reduced to busy time: its span and status stay, its details go. */
function busyOnly(occurrence: CalendarOccurrence): CalendarOccurrence {
  if (!isPrivate(occurrence)) return occurrence;
  const { attendees: _attendees, ...event } = occurrence.event;
  return {
    ...occurrence,
    event: {
      ...event,
      title: calendarBusyTitle,
      notes: null,
      location: null,
      conferenceUrl: null,
      url: null,
      ...(occurrence.event.attendees ? { attendees: [] } : {}),
    },
  };
}

/**
 * The today answer as `privacy` allows. A redacted answer keeps every private event's time, so
 * free time, the next commitment and the day checks are unchanged, but shows it only as busy:
 * no title, notes, place, links or attendees.
 */
export function applyCalendarTodayPrivacy(
  today: CalendarToday,
  privacy: CalendarTodayPrivacy,
): CalendarToday {
  if (privacy === "full") return today;
  return {
    ...today,
    next: today.next
      ? {
          ...today.next,
          occurrence: busyOnly(today.next.occurrence),
          joinUrl: isPrivate(today.next.occurrence) ? null : today.next.joinUrl,
        }
      : null,
    happeningNow: today.happeningNow.map(busyOnly),
    later: today.later.map(busyOnly),
    allDay: today.allDay.map(busyOnly),
    ahead: {
      ...today.ahead,
      items: today.ahead.items.map((item) =>
        item.kind === "all_day_event" ? { ...item, occurrence: busyOnly(item.occurrence) } : item,
      ),
    },
  };
}

/** What `span` holds on the shown calendars, with each linked block told once by its source. */
function shownOccurrences(
  input: Pick<
    CalendarTodayInput,
    "calendars" | "events" | "calendarEmails" | "icloudSeries" | "timeZone"
  >,
  span: Range,
) {
  const own = new Set(input.calendars.filter(isOwnCalendar).map((calendar) => calendar.id));
  const shown = new Set(input.calendars.map((calendar) => calendar.id));
  // An event also found on one of the person's own calendars is theirs, whichever copy is shown.
  const isOwn = (event: CalendarEvent) =>
    own.has(event.calendarId) || !!event.sourceCalendarIds?.some((id) => own.has(id));
  const { occurrences, unexpanded } = expandOccurrences(
    input.events
      .filter(
        (event) =>
          shown.has(event.calendarId) && !declinedByCalendarAccount(event, input.calendarEmails),
      )
      .map(({ sourceCalendarIds, blocks, ...event }) => {
        // Calendar editing keeps source and mirror links across hidden calendars.
        // Today only needs references that are part of its display selection.
        const visibleSources = sourceCalendarIds?.filter((id) => shown.has(id));
        return {
          ...event,
          blocks: blocks
            .filter((block) => shown.has(block.calendarId))
            .map(({ sourceEventId: _sourceEventId, ...block }) => block),
          ...(visibleSources?.length ? { sourceCalendarIds: visibleSources } : {}),
        };
      }),
    span,
    input.timeZone,
    input.icloudSeries,
  );
  // A linked block mirrors its source event on another calendar; the source speaks for both.
  const sources = new Set(occurrences.map(({ event }) => event.id));
  const listed = occurrences.flatMap((occurrence) => {
    const { event } = occurrence;
    if (event.blockSourceEventId && sources.has(event.blockSourceEventId)) return [];
    if (event.blockSourceEventId || event.blockMode)
      return [{ ...occurrence, event: mirrorTime(event) }];
    return [occurrence];
  });
  return { occurrences, unexpanded, listed, own, isOwn };
}

/** The person's own commitments that start after `after` and by `until`, as Calendar shows them. */
export function commitmentsStarting(
  input: Parameters<typeof shownOccurrences>[0],
  after: Date,
  until: Date,
) {
  const range = { from: after.getTime(), to: until.getTime() + 1 };
  const { listed, isOwn } = shownOccurrences(input, range);
  return listed.flatMap(({ event, startsAt }) => {
    const start = Date.parse(startsAt);
    return start > range.from &&
      start < range.to &&
      calendarCommitment(event, { own: isOwn(event) })
      ? [{ id: event.id, startsAt: new Date(start).toISOString() }]
      : [];
  });
}

/** Whether the calendar's own account declined this invitation; it then holds no time. */
export function declinedByCalendarAccount(
  event: CalendarEvent,
  calendarEmails: ReadonlyMap<string, string> | undefined,
) {
  const email = calendarEmails?.get(event.calendarId)?.trim().toLowerCase();
  if (!email) return false;
  return (event.attendees ?? []).some(
    (attendee) => attendee.response === "declined" && attendee.email.trim().toLowerCase() === email,
  );
}

// Details mirrors can carry a private booking's fields with default visibility.
// Without a shown source, expose only the mirror's own identity and busy span.
function mirrorTime(event: CalendarEvent): CalendarEvent {
  return {
    id: event.id,
    calendarId: event.calendarId,
    provider: event.provider,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timezone: event.timezone,
    allDay: event.allDay,
    status: event.status,
    eventType: event.eventType,
    transparency: event.transparency,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    visibility: "private",
    title: calendarBusyTitle,
    notes: null,
    location: null,
    conferenceUrl: null,
    url: null,
    remoteEventId: null,
    blockSourceEventId: null,
    blockMode: null,
    blocks: [],
    recurrence: [],
  };
}

export function buildCalendarToday(input: CalendarTodayInput): CalendarToday {
  const { now, timeZone } = input;
  const current = now.getTime();
  const today = localDateAt(now, timeZone);
  const tomorrow = addLocalDays(today, 1);
  const weekEnd = nextWeekStart(today, input.weekStartsOn);
  const todayRange = localDateRange(today, tomorrow, timeZone);
  const aheadRange = localDateRange(tomorrow, weekEnd, timeZone);
  const span = {
    from: Date.parse(todayRange.from),
    to: calendarTodayEnd(now, aheadRange.to).getTime(),
  };
  const { occurrences, unexpanded, listed, own, isOwn } = shownOccurrences(input, span);
  const todayIso = localDateToIso(today);
  const isToday = (occurrence: CalendarOccurrence) => {
    if (!occurrence.event.allDay)
      return (
        Date.parse(occurrence.startsAt) < Date.parse(todayRange.to) &&
        Date.parse(occurrence.endsAt) > Date.parse(todayRange.from)
      );
    const days = allDayDays(occurrence, timeZone);
    return days.first <= todayIso && todayIso <= days.last;
  };
  const todays = listed.filter(isToday);
  const timed = todays.filter((occurrence) => !occurrence.event.allDay);
  const notEnded = timed.filter((occurrence) => Date.parse(occurrence.endsAt) > current);
  const happeningNow = notEnded.filter((occurrence) => Date.parse(occurrence.startsAt) <= current);
  const countsAsNext = (occurrence: CalendarOccurrence) =>
    calendarCommitment(occurrence.event, { own: isOwn(occurrence.event) });
  for (const occurrence of listed) occurrence.countsAsNext = countsAsNext(occurrence);
  const upcoming = notEnded.filter((occurrence) => Date.parse(occurrence.startsAt) > current);
  const next =
    upcoming.find(countsAsNext) ??
    listed.find(
      (occurrence) =>
        !occurrence.event.allDay &&
        Date.parse(occurrence.startsAt) >= Date.parse(todayRange.to) &&
        Date.parse(occurrence.startsAt) <= current + nextPastMidnightMs &&
        countsAsNext(occurrence),
    ) ??
    null;
  const later = upcoming.filter((occurrence) => occurrence !== next);

  const workStart = localDateTimeToUtc(today, input.workday.start, timeZone).getTime();
  const workEnd = localDateTimeToUtc(today, input.workday.end, timeZone).getTime();
  const window = { from: Math.max(workStart, current), to: Math.max(workStart, current, workEnd) };
  // Every own calendar counts, including linked blocks and repeating events; others' never do.
  const held = occurrences.filter(
    (occurrence) => isOwn(occurrence.event) && occupiesTime(occurrence),
  );
  const range = (occurrence: CalendarOccurrence) => ({
    from: Date.parse(occurrence.startsAt),
    to: Date.parse(occurrence.endsAt),
    title: occurrence.event.title,
  });
  const times =
    input.occupancy?.dayTimes ??
    dayTimes(held.filter(({ event }) => !event.allDay).map((occurrence) => range(occurrence)));
  const daysOff =
    input.occupancy?.allDayConflicts.map(({ from, to }) => ({
      from: from.getTime(),
      to: to.getTime(),
    })) ?? held.filter(({ event }) => event.allDay).map((occurrence) => range(occurrence));
  const busy = [...times.busy, ...daysOff];
  const blocks = input.occupancy?.coverage.complete === false ? [] : freeBlocks(window, busy);

  const aheadFrom = Date.parse(aheadRange.from);
  const aheadTo = Date.parse(aheadRange.to);
  const tomorrowIso = localDateToIso(tomorrow);
  const weekEndIso = localDateToIso(weekEnd);
  const items: CalendarAheadItem[] = [];
  for (const task of input.tasks ?? []) {
    if (task.lifecycle !== "open" || task.deletedAt !== null || task.dueAt === null) continue;
    const due = Date.parse(task.dueAt);
    if (due < aheadFrom || due >= aheadTo) continue;
    items.push({
      kind: "task_due",
      date: dateIn(timeZone, new Date(due)),
      task: {
        id: task.id,
        title: task.title,
        dueAt: task.dueAt,
        estimateMinutes: task.estimateMinutes ?? null,
      },
    });
  }
  for (const occurrence of listed) {
    if (!occurrence.event.allDay || !isOwn(occurrence.event)) continue;
    if (occurrence.event.status === "cancelled") continue;
    const { first } = allDayDays(occurrence, timeZone);
    if (first < tomorrowIso || first >= weekEndIso) continue;
    items.push({ kind: "all_day_event", date: first, occurrence });
  }
  items.sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      aheadItemTitle(left).localeCompare(aheadItemTitle(right)),
  );
  const totalMinutes = blocks.reduce((total, block) => total + block.minutes, 0);
  const checks = dayChecks({
    today,
    timeZone,
    todayRange: { from: Date.parse(todayRange.from), to: Date.parse(todayRange.to) },
    // Timed events only: an all-day trip or day off is not a day without a meal or a break.
    times,
    tasks: input.tasks,
    freeMinutes: totalMinutes,
  });
  const lastAheadDay = addLocalDays(weekEnd, -1);
  return {
    generatedAt: now.toISOString(),
    timeZone,
    date: localDateToIso(today),
    next: next
      ? {
          occurrence: next,
          startsInMinutes: Math.max(0, Math.ceil((Date.parse(next.startsAt) - current) / 60_000)),
          joinUrl: joinUrl(next.event),
        }
      : null,
    happeningNow,
    later,
    allDay: todays.filter((occurrence) => occurrence.event.allDay),
    nothingLeft: !notEnded.length,
    ahead: {
      from: localDateToIso(tomorrow),
      // On the week's last day nothing remains of it; `through` is then today.
      through: localDateToIso(sameLocalDate(lastAheadDay, today) ? today : lastAheadDay),
      items,
      tasksIncluded: input.tasks !== null,
    },
    freeTime: {
      ...(input.occupancy ? { coverage: input.occupancy.coverage } : {}),
      window: {
        startsAt: new Date(window.from).toISOString(),
        endsAt: new Date(window.to).toISOString(),
      },
      blocks,
      totalMinutes,
      minimumBlockMinutes: calendarFreeBlockMinimumMinutes,
      countedCalendarIds: input.calendars
        .filter((calendar) => own.has(calendar.id))
        .map((calendar) => calendar.id),
      othersCalendars: input.calendars
        .filter((calendar) => !own.has(calendar.id))
        .map((calendar) => ({ id: calendar.id, name: calendar.name })),
      unexpandedRepeatingEvents: unexpanded,
    },
    checks,
  };
}

/**
 * Today's meal room, overload and must-dos (NOH-189). Each check only points something out; none
 * changes a calendar or a task.
 */
function dayChecks(input: {
  today: LocalDate;
  timeZone: string;
  todayRange: Range;
  times: CalendarDayTimes;
  tasks: readonly Task[] | null;
  freeMinutes: number;
}): CalendarDayChecks {
  const { today, timeZone, todayRange } = input;
  const clipped = <T extends Range>(ranges: readonly T[]) =>
    ranges
      .map((interval) => ({
        ...interval,
        from: Math.max(interval.from, todayRange.from),
        to: Math.min(interval.to, todayRange.to),
      }))
      .filter((interval) => interval.to > interval.from);
  const commitments = clipped(input.times.commitments);
  const planned = clipped(input.times.meals);
  const meals = calendarMealWindows.map(({ meal, start, end }) => {
    const window = {
      from: localDateTimeToUtc(today, start, timeZone).getTime(),
      to: localDateTimeToUtc(today, end, timeZone).getTime(),
    };
    return {
      meal,
      window: {
        startsAt: new Date(window.from).toISOString(),
        endsAt: new Date(window.to).toISOString(),
      },
      // A meal on the calendar has its time, whatever else runs over it.
      hasRoom:
        planned.some((one) => one.meal === meal) ||
        freeBlocks(window, commitments, calendarMealMinimumMinutes).length > 0,
    };
  });
  const stretch = longestStretch(commitments, planned);
  const stretchMinutes = stretch ? Math.floor((stretch.to - stretch.from) / 60_000) : 0;
  const tasks = (input.tasks ?? [])
    .filter(
      (task) =>
        task.lifecycle === "open" &&
        task.deletedAt === null &&
        task.dueAt !== null &&
        Date.parse(task.dueAt) >= todayRange.from &&
        Date.parse(task.dueAt) < todayRange.to,
    )
    .map((task) => ({
      id: task.id,
      title: task.title,
      dueAt: task.dueAt as string,
      estimateMinutes: task.estimateMinutes ?? null,
    }))
    .sort((left, right) => left.dueAt.localeCompare(right.dueAt));
  return {
    meals,
    overload:
      stretch && stretchMinutes >= calendarOverloadMinutes
        ? {
            startsAt: new Date(stretch.from).toISOString(),
            endsAt: new Date(stretch.to).toISOString(),
            minutes: stretchMinutes,
          }
        : null,
    mustDos: {
      included: input.tasks !== null,
      tasks,
      estimatedMinutes: tasks.reduce((total, task) => total + (task.estimateMinutes ?? 0), 0),
      unestimated: tasks.filter((task) => task.estimateMinutes === null).length,
      freeMinutes: input.freeMinutes,
    },
  };
}

function aheadItemTitle(item: CalendarAheadItem) {
  return item.kind === "task_due" ? item.task.title : item.occurrence.event.title;
}
