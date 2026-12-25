import {
  calendarEventRevision,
  calendarOccurrenceTarget,
  calendarOccurrenceUpdate,
} from "@personal-os/client-features/calendar";
import type {
  Calendar,
  CalendarEvent,
  CreateEventInput,
  LocalDate,
  UpdateEventInput,
} from "@personal-os/domain";
import {
  addLocalDays,
  localDateAt,
  localDateTimeToUtc,
  localDateToIso,
  parseLocalDate,
} from "@personal-os/domain";
import { allDaySpan } from "./logic";

/**
 * What the event form edits: wall-clock dates ("2026-11-13") and times ("09:30") in the account
 * timezone for new events, or the source timezone for existing timed events. An all-day draft
 * ends on its last day, not on the exclusive day after it.
 */
export type EventDraft = {
  title: string;
  calendarId: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  notes: string;
  reminderMinutes?: number[];
  transparency?: "busy" | "free";
  visibility?: "default" | "private" | "public";
  eventType?: "default" | "focus" | "out_of_office";
  /** Existing timed events retain the source zone independently of the account display. */
  timeZone?: string;
  /** Chosen instant only when a wall minute repeats; stale choices never resolve another time. */
  startInstant?: string;
  endInstant?: string;
  /** Retained across unresolved start edits; an explicit end edit clears it. */
  automaticDurationMinutes?: number;
  /** The same for an all-day event, in whole days. */
  automaticDays?: number;
};

const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const instantOf = (date: string, time: string, timeZone: string) =>
  localDateTimeToUtc(parseLocalDate(date), minuteOf(time), timeZone);
const wallTimeCache = new Map<string, readonly string[]>();

/** Exact instants for a wall minute, ordered earliest first; a skipped minute has none. */
export function wallTimeChoices(date: string, time: string, timeZone: string): readonly string[] {
  const key = `${timeZone}/${date}/${time}`;
  const cached = wallTimeCache.get(key);
  if (cached) return cached;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
  const day = parseLocalDate(date);
  if (localDateToIso(addLocalDays(day, 0)) !== date) return [];
  const wanted = Date.UTC(day.year, day.month - 1, day.day) + minuteOf(time) * 60_000;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const wallMinute = (instant: number) => {
    const parts = Object.fromEntries(
      formatter.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    return Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
    );
  };
  const offsets = new Set<number>();
  // Sample both sides of a transition, including half-hour changes and a skipped date.
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = wanted + hours * 3_600_000;
    offsets.add(wallMinute(probe) - probe);
  }
  const choices = [...offsets]
    .map((offset) => new Date(wanted - offset).toISOString())
    .filter((instant) => {
      return wallMinute(Date.parse(instant)) === wanted;
    })
    .sort();
  if (wallTimeCache.size >= 128) wallTimeCache.clear();
  wallTimeCache.set(key, choices);
  return choices;
}

function draftInstant(draft: EventDraft, edge: "start" | "end", timeZone: string): Date {
  timeZone = draft.timeZone ?? timeZone;
  const choices = wallTimeChoices(draft[`${edge}Date`], draft[`${edge}Time`], timeZone);
  const selected = draft[`${edge}Instant`];
  if (choices.length === 1) return new Date(choices[0]);
  if (selected && choices.includes(selected)) return new Date(selected);
  throw new Error(
    choices.length
      ? `Choose which ${edge} time to use: this hour repeats in ${timeZone}.`
      : `The ${edge} time does not exist in ${timeZone}. Choose another time.`,
  );
}

function occurrenceChoice(instant: Date, timeZone: string): string | undefined {
  const wall = wallClock(instant, timeZone);
  return wallTimeChoices(wall.date, wall.time, timeZone).length > 1
    ? new Date(Math.floor(instant.getTime() / 60_000) * 60_000).toISOString()
    : undefined;
}

const dayNumber = (date: string) => {
  const { year, month, day } = parseLocalDate(date);
  return Date.UTC(year, month - 1, day) / 86_400_000;
};
/** Whether a date is a complete calendar date; "2026-11-" and "2026-02-31" are not. */
const isRealDate = (date: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  localDateToIso(addLocalDays(parseLocalDate(date), 0)) === date;

function wallClock(instant: Date, timeZone: string) {
  return {
    date: localDateToIso(localDateAt(instant, timeZone)),
    time: new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(instant),
  };
}

/**
 * A new event starts at the next whole hour today, or at 9 AM on another chosen day. A slot
 * picked on the browser grid also names its start `time` ("HH:MM"), which then wins.
 */
export function newEventDraft(
  day: string | undefined,
  now: Date,
  timeZone: string,
  durationMinutes: number,
  time?: string,
): EventDraft {
  const current = wallClock(now, timeZone);
  // Only a real calendar date is taken from the link; "2026-02-31" is not one.
  const date = day && isRealDate(day) ? day : current.date;
  const nextHour = (Math.floor(minuteOf(current.time) / 60) + 1) * 60;
  const picked = !!time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  const start = picked
    ? new Date(
        wallTimeChoices(date, time, timeZone)[0] ?? instantOf(date, time, timeZone).toISOString(),
      )
    : date !== current.date
      ? instantOf(date, "09:00", timeZone)
      : localDateTimeToUtc(
          addLocalDays(parseLocalDate(date), nextHour >= 1440 ? 1 : 0),
          nextHour % 1440,
          timeZone,
        );
  const from = wallClock(start, timeZone);
  const to = wallClock(new Date(start.getTime() + durationMinutes * 60_000), timeZone);
  return {
    title: "",
    calendarId: "",
    allDay: false,
    startDate: picked ? date : from.date,
    startTime: picked ? time : from.time,
    endDate: to.date,
    endTime: to.time,
    location: "",
    notes: "",
    automaticDurationMinutes: durationMinutes,
    ...(occurrenceChoice(new Date(start.getTime() + durationMinutes * 60_000), timeZone) && {
      endInstant: occurrenceChoice(new Date(start.getTime() + durationMinutes * 60_000), timeZone),
    }),
  };
}

/** An event found elsewhere, such as in an email, for the person to check before it is saved. */
export type FoundEvent = {
  title: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  location: string | null;
};

/** A found event in the person's own timezone; one with no end gets the usual length. */
export function foundEventDraft(
  found: FoundEvent,
  timeZone: string,
  durationMinutes: number,
): EventDraft {
  if (found.allDay) {
    const start = found.startsAt.slice(0, 10);
    const { first, last } = allDaySpan(
      {
        provider: "google",
        startsAt: start,
        endsAt: found.endsAt ?? localDateToIso(addLocalDays(parseLocalDate(start), 1)),
      },
      timeZone,
    );
    return {
      ...newEventDraft(localDateToIso(first), new Date(), timeZone, durationMinutes),
      allDay: true,
      // Taken from the event: late in the evening a new draft for today starts tomorrow.
      startDate: localDateToIso(first),
      endDate: localDateToIso(last),
      location: found.location ?? "",
      title: found.title,
    };
  }
  const start = new Date(found.startsAt);
  const minutes = found.endsAt
    ? Math.max(1, Math.round((Date.parse(found.endsAt) - start.getTime()) / 60_000))
    : durationMinutes;
  const { date, time } = wallClock(start, timeZone);
  const startInstant = occurrenceChoice(start, timeZone);
  const end = new Date(start.getTime() + minutes * 60_000);
  const to = wallClock(end, timeZone);
  return {
    ...newEventDraft(date, new Date(), timeZone, minutes, time),
    ...(startInstant && { startInstant }),
    endDate: to.date,
    endInstant: occurrenceChoice(end, timeZone),
    endTime: to.time,
    location: found.location ?? "",
    title: found.title,
  };
}

export function draftFromEvent(event: CalendarEvent, timeZone: string): EventDraft {
  const shared = {
    title: event.title,
    calendarId: event.calendarId,
    allDay: event.allDay,
    location: event.location ?? "",
    notes: event.notes ?? "",
    transparency: event.transparency,
    visibility: event.visibility,
    eventType: event.eventType,
    ...(event.provider === "local" && {
      reminderMinutes: (event.reminders ?? []).map(({ minutes }) => minutes),
    }),
  };
  if (event.allDay) {
    const { first, last } = allDaySpan(event, timeZone);
    return {
      ...shared,
      startDate: localDateToIso(first),
      startTime: "09:00",
      endDate: localDateToIso(last),
      endTime: "10:00",
    };
  }
  timeZone = event.timezone;
  const from = wallClock(new Date(event.startsAt), timeZone);
  const to = wallClock(new Date(event.endsAt), timeZone);
  return {
    ...shared,
    // The editor exposes whole wall minutes; normalize both endpoints before measuring.
    timeZone,
    automaticDurationMinutes:
      Math.floor(Date.parse(event.endsAt) / 60_000) -
      Math.floor(Date.parse(event.startsAt) / 60_000),
    startDate: from.date,
    startTime: from.time,
    endDate: to.date,
    endTime: to.time,
    ...(occurrenceChoice(new Date(event.startsAt), timeZone) && {
      startInstant: occurrenceChoice(new Date(event.startsAt), timeZone),
    }),
    ...(occurrenceChoice(new Date(event.endsAt), timeZone) && {
      endInstant: occurrenceChoice(new Date(event.endsAt), timeZone),
    }),
  };
}

/** Moving the start keeps the event's length, so the end never falls behind it by accident. */
export function withStart(
  draft: EventDraft,
  change: { startDate?: string; startTime?: string; startInstant?: string },
  timeZone: string,
): EventDraft {
  timeZone = draft.timeZone ?? timeZone;
  const next = { ...draft, ...change };
  if (draft.allDay) {
    const days = draft.automaticDays ?? dayNumber(draft.endDate) - dayNumber(draft.startDate);
    if (!(days >= 0)) return next;
    const automatic = { ...next, automaticDays: days };
    // The browser's date field is typed a character at a time; the end waits for a whole date.
    if (!isRealDate(next.startDate)) return automatic;
    return {
      ...automatic,
      endDate: localDateToIso(addLocalDays(parseLocalDate(next.startDate), days)),
    };
  }
  let length = draft.automaticDurationMinutes;
  if (length === undefined) {
    try {
      length =
        (draftInstant(draft, "end", timeZone).getTime() -
          draftInstant(draft, "start", timeZone).getTime()) /
        60_000;
    } catch {
      return next;
    }
  }
  if (length <= 0) return next;
  const automatic = { ...next, automaticDurationMinutes: length };
  try {
    const instant = new Date(draftInstant(next, "start", timeZone).getTime() + length * 60_000);
    const end = wallClock(instant, timeZone);
    return {
      ...automatic,
      endDate: end.date,
      endTime: end.time,
      endInstant: occurrenceChoice(instant, timeZone),
    };
  } catch {
    // Incomplete typing, a gap or an overlap must not turn the old end into a new duration.
    return automatic;
  }
}

/** Choosing a repeated start keeps the duration, including a grid-created ambiguous draft. */
export function withOccurrence(
  draft: EventDraft,
  edge: "start" | "end",
  instant: string,
  timeZone: string,
): EventDraft {
  timeZone = draft.timeZone ?? timeZone;
  const choices = wallTimeChoices(draft[`${edge}Date`], draft[`${edge}Time`], timeZone);
  if (!choices.includes(instant)) return draft;
  if (edge === "end") return withEnd(draft, { endInstant: instant });
  if (draft.automaticDurationMinutes === undefined) return { ...draft, startInstant: instant };
  return withStart(draft, { startInstant: instant }, timeZone);
}

/** An explicit end takes precedence over the end that followed start edits. */
export function withEnd(
  draft: EventDraft,
  change: { endDate?: string; endTime?: string; endInstant?: string },
): EventDraft {
  return { ...draft, ...change, automaticDurationMinutes: undefined, automaticDays: undefined };
}

/** Turning All day on for an event shorter than a day makes it that one day, not two. */
export function withAllDay(draft: EventDraft, allDay: boolean, timeZone: string): EventDraft {
  const span = draftSpan(draft, "local", timeZone);
  const length = span ? Date.parse(span.endsAt) - Date.parse(span.startsAt) : 0;
  const short = allDay && !draft.allDay && length > 0 && length < 86_400_000;
  // Turned off again, an event that ran past midnight ends on the next day as it did before.
  const late =
    !allDay &&
    draft.allDay &&
    draft.endDate === draft.startDate &&
    draft.endTime <= draft.startTime &&
    isRealDate(draft.startDate);
  return {
    ...draft,
    allDay,
    endDate: short
      ? draft.startDate
      : late
        ? localDateToIso(addLocalDays(parseLocalDate(draft.startDate), 1))
        : draft.endDate,
    automaticDurationMinutes: undefined,
    automaticDays: undefined,
  };
}

/** Whether an event on the calendar is the one this draft describes: same calendar, title and span. */
export function matchesDraft(event: CalendarEvent, draft: EventDraft, timeZone: string) {
  const found = draftFromEvent(event, timeZone);
  return (
    found.calendarId === draft.calendarId &&
    found.title.trim() === draft.title.trim() &&
    found.allDay === draft.allDay &&
    (event.provider !== "local" ||
      ((event.visibility ?? "default") === (draft.visibility ?? "default") &&
        (event.transparency ?? "busy") === (draft.transparency ?? "busy") &&
        (event.eventType ?? "default") === (draft.eventType ?? "default") &&
        JSON.stringify(
          (event.reminders ?? []).map(({ minutes }) => minutes).sort((a, b) => a - b),
        ) === JSON.stringify([...(draft.reminderMinutes ?? [])].sort((a, b) => a - b)) &&
        (event.location ?? "").trim() === draft.location.trim() &&
        (event.notes ?? "").trim() === draft.notes.trim())) &&
    (draft.allDay
      ? found.startDate === draft.startDate && found.endDate === draft.endDate
      : draftSpan(draft, event.provider, timeZone)?.startsAt === event.startsAt &&
        draftSpan(draft, event.provider, timeZone)?.endsAt === event.endsAt)
  );
}

/** What stops this draft from being saved, in the words the person sees; null when it can be. */
export function draftProblem(draft: EventDraft, timeZone: string): string | null {
  if (!draft.title.trim()) return "Add a title before saving.";
  if (!draft.calendarId) return "Choose a calendar before saving.";
  if (!draft.allDay) {
    try {
      draftInstant(draft, "start", timeZone);
      draftInstant(draft, "end", timeZone);
    } catch (error) {
      return (error as Error).message;
    }
  } else if (!isRealDate(draft.startDate)) return "Choose a start date before saving.";
  else if (!isRealDate(draft.endDate)) return "Choose an end date before saving.";
  const ordered = draft.allDay
    ? dayNumber(draft.endDate) >= dayNumber(draft.startDate)
    : draftInstant(draft, "end", timeZone) > draftInstant(draft, "start", timeZone);
  return ordered ? null : "The event must end after it starts.";
}

/**
 * The instants the API stores for a draft. Existing timed events use their originating zone;
 * new timed drafts use the account zone. All-day events keep their calendar-date semantics:
 * nohmi and Google take
 * the calendar date (local all-day boundaries use the account zone), while iCloud takes UTC.
 */
export function eventTimes(draft: EventDraft, provider: Calendar["provider"], timeZone: string) {
  timeZone = draft.allDay && provider === "local" ? timeZone : (draft.timeZone ?? timeZone);
  if (!draft.allDay)
    return {
      allDay: false,
      startsAt: draftInstant(draft, "start", timeZone).toISOString(),
      endsAt: draftInstant(draft, "end", timeZone).toISOString(),
      timezone: timeZone,
    };
  const midnight = (day: LocalDate) =>
    provider === "icloud"
      ? new Date(Date.UTC(day.year, day.month - 1, day.day))
      : startOfLocalDay(day, timeZone);
  return {
    allDay: true,
    startsAt: midnight(parseLocalDate(draft.startDate)).toISOString(),
    // An all-day event ends at the start of the day after its last day.
    endsAt: midnight(addLocalDays(parseLocalDate(draft.endDate), 1)).toISOString(),
    timezone: timeZone,
  };
}

/** The draft's time as one span, or null while it is not a real, ordered pair of instants. */
export function draftSpan(draft: EventDraft, provider: Calendar["provider"], timeZone: string) {
  try {
    const { startsAt, endsAt } = eventTimes(draft, provider, timeZone);
    return endsAt > startsAt ? { startsAt, endsAt } : null;
  } catch {
    // A date or time field that does not hold a real value yet.
    return null;
  }
}

/**
 * The first instant of a local day. Where clocks skip midnight (Cairo, Beirut), the wall-clock
 * conversion lands on the evening before, so step forward until the day has begun.
 */
function startOfLocalDay(day: LocalDate, timeZone: string) {
  const date = localDateToIso(day);
  let instant = localDateTimeToUtc(day, 0, timeZone);
  for (let step = 0; step < 4 && localDateToIso(localDateAt(instant, timeZone)) < date; step += 1)
    instant = new Date(instant.getTime() + 30 * 60_000);
  return instant;
}

const optional = (value: string) => value.trim() || null;

export function createInput(
  draft: EventDraft,
  calendar: Pick<Calendar, "id" | "provider">,
  timeZone: string,
): CreateEventInput {
  return {
    calendarId: calendar.id,
    title: draft.title.trim(),
    location: optional(draft.location),
    notes: optional(draft.notes),
    ...(draft.reminderMinutes && {
      reminders: draft.reminderMinutes.map((minutes) => ({ minutes })),
    }),
    ...(calendar.provider === "local" && {
      ...(draft.transparency !== undefined && { transparency: draft.transparency }),
      ...(draft.visibility !== undefined && { visibility: draft.visibility }),
      ...(draft.eventType !== undefined && { eventType: draft.eventType }),
    }),
    ...eventTimes(draft, calendar.provider, timeZone),
  };
}

/**
 * Only what the person changed is sent, so untouched provider fields are never rewritten. The
 * revisions make the API refuse the save if the event or its busy blocks changed meanwhile. The
 * shared occurrence contract builds the request, so web and Expo send the same thing.
 */
export function updateInput(
  draft: EventDraft,
  event: CalendarEvent,
  timeZone: string,
): UpdateEventInput {
  const before = draftFromEvent(event, timeZone);
  // Compared on the wall clock the form shows: a provider all-day date read back as a calendar
  // date need not equal the instant the form would send for it.
  const timing = (["allDay", "startDate", "endDate"] as const).some(
    (key) => draft[key] !== before[key],
  );
  const clock =
    !draft.allDay &&
    (draft.startTime !== before.startTime ||
      draft.endTime !== before.endTime ||
      draft.startInstant !== before.startInstant ||
      draft.endInstant !== before.endInstant);
  return {
    ...calendarOccurrenceUpdate(calendarOccurrenceTarget(event), event, {
      title: draft.title,
      location: draft.location,
      notes: draft.notes,
      ...((timing || clock) && { timing: eventTimes(draft, event.provider, timeZone) }),
    }),
    ...(event.provider === "local" && {
      ...(draft.transparency !== undefined &&
        draft.transparency !== event.transparency && { transparency: draft.transparency }),
      ...(draft.visibility !== undefined &&
        draft.visibility !== event.visibility && { visibility: draft.visibility }),
      ...(draft.eventType !== undefined &&
        draft.eventType !== event.eventType && { eventType: draft.eventType }),
      ...(draft.reminderMinutes !== undefined &&
        JSON.stringify(draft.reminderMinutes) !==
          JSON.stringify((event.reminders ?? []).map(({ minutes }) => minutes)) && {
          reminders: draft.reminderMinutes.map((minutes) => ({ minutes })),
        }),
    }),
  };
}

/** The revision a write is conditioned on; the shared contract owns its shape. */
export const eventRevision = calendarEventRevision;

/** A person may change an event on a calendar they can write to, unless it mirrors another event. */
export function canChangeEvent(event: CalendarEvent, calendar: Calendar | undefined) {
  return !!calendar?.isWritable && !event.blockSourceEventId;
}

/**
 * Restoring re-creates a provider event from its title, time, location and notes only, so
 * guests, a repeat rule or a meeting link would not come back. A provider all-day event that
 * nohmi has changed since its last sync also keeps a timezone that restoring would read its
 * date in, moving it a day. Undo is offered only when restoring returns the same event.
 */
export function canRestoreFaithfully(event: CalendarEvent) {
  if (event.provider === "local") return true;
  return (
    !event.attendees?.length &&
    !event.recurrence.length &&
    !event.conferenceUrl &&
    !(event.allDay && event.timezone !== "UTC")
  );
}
