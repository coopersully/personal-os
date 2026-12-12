import type { CalendarEvent, UpdateEventInput } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import type { CalendarDestination, CalendarView } from "../navigation/calendar.js";

/*
 * Calendar occurrence targeting shared by the web and Expo clients (NOH-150).
 *
 * Renderer-neutral: no React, DOM or React Native import. Both editors open an occurrence,
 * keep the revision they opened with, send only what the person changed, and return to the
 * date and occurrence they were editing.
 *
 * Server behavior this contract relies on (apps/api/src/calendar-service.ts):
 * - `expectedUpdatedAt` is a compare-and-set on the event record; a mismatch is 409 `conflict`
 *   with `details.currentUpdatedAt`. `expectedBlockUpdatedAtById` does the same for every busy
 *   block the save would rewrite.
 * - A repeating event is one record: a change applies to every occurrence. There is no
 *   per-instance exception API yet, so the target says so instead of pretending otherwise.
 * - A provider failure after part of the change reached the provider carries
 *   `completedEffects`, `indeterminateEffects` or `partialEffect` (see `mutation.ts`).
 */

/** The revision a save is conditioned on: the event and each busy block it would rewrite. */
export type CalendarEventRevision = {
  expectedUpdatedAt: string;
  expectedBlockUpdatedAtById: Record<string, string>;
};

/** The revision of the event exactly as it was read. */
export function calendarEventRevision(
  event: Pick<CalendarEvent, "updatedAt" | "blocks">,
): CalendarEventRevision {
  return {
    expectedUpdatedAt: event.updatedAt,
    expectedBlockUpdatedAtById: Object.fromEntries(
      (event.blocks ?? []).map((block) => [block.eventId, block.updatedAt]),
    ),
  };
}

/**
 * One occurrence opened for editing: the record it belongs to, the span the person saw, and
 * the revision the edit is based on. Kept for the life of the form, so a change made in another
 * session surfaces as a conflict instead of being silently overwritten.
 */
export type CalendarOccurrenceTarget = {
  eventId: string;
  calendarId: string;
  provider: CalendarEvent["provider"];
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  /** A change to a repeating event applies to every occurrence. */
  scope: "single" | "series";
  revision: CalendarEventRevision;
};

export function calendarOccurrenceTarget(event: CalendarEvent): CalendarOccurrenceTarget {
  return {
    eventId: event.id,
    calendarId: event.calendarId,
    provider: event.provider,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    allDay: event.allDay,
    scope: event.recurrence.length ? "series" : "single",
    revision: calendarEventRevision(event),
  };
}

/** Whether a record is still the revision the target was opened from. */
export function isSameOccurrenceRevision(target: CalendarOccurrenceTarget, event: CalendarEvent) {
  const current = calendarEventRevision(event);
  const before = target.revision.expectedBlockUpdatedAtById;
  const after = current.expectedBlockUpdatedAtById;
  return (
    event.id === target.eventId &&
    current.expectedUpdatedAt === target.revision.expectedUpdatedAt &&
    Object.keys(before).length === Object.keys(after).length &&
    Object.entries(before).every(([id, updatedAt]) => after[id] === updatedAt)
  );
}

/** The occurrence's timing in API terms; it always travels together. */
export type CalendarOccurrenceTiming = {
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  timezone: string;
};

/**
 * The editable fields both renderers offer, in API terms. A renderer that can tell the person
 * left the time alone omits `timing`: a provider all-day date read back as a calendar date need
 * not equal the instant the form would send for it.
 */
export type CalendarOccurrenceFields = {
  title: string;
  location: string | null;
  notes: string | null;
  timing?: CalendarOccurrenceTiming;
};

const blank = (value: string | null | undefined) => value?.trim() || null;

/**
 * The update for an edited occurrence: only what changed, so untouched provider fields are
 * never rewritten, plus the revision the edit was based on. The title is always sent so the
 * request is never empty.
 */
export function calendarOccurrenceUpdate(
  target: CalendarOccurrenceTarget,
  before: Pick<CalendarEvent, "location" | "notes">,
  next: CalendarOccurrenceFields,
): UpdateEventInput {
  const timing = next.timing;
  const moved =
    !!timing &&
    (timing.allDay !== target.allDay ||
      Date.parse(timing.startsAt) !== Date.parse(target.startsAt) ||
      Date.parse(timing.endsAt) !== Date.parse(target.endsAt));
  return {
    title: next.title.trim(),
    ...(blank(next.location) !== blank(before.location) && { location: blank(next.location) }),
    ...(blank(next.notes) !== blank(before.notes) && { notes: blank(next.notes) }),
    ...(moved && timing),
    ...target.revision,
  };
}

/**
 * The local date an occurrence starts on. A connected calendar's all-day event is stored as a
 * calendar date, so its date is read as written rather than shifted into the account timezone.
 */
export function calendarOccurrenceDate(
  occurrence: Pick<CalendarEvent, "startsAt" | "allDay" | "provider">,
  timeZone: string,
) {
  if (occurrence.allDay && occurrence.provider !== "local") return occurrence.startsAt.slice(0, 10);
  return localDateToIso(localDateAt(new Date(occurrence.startsAt), timeZone));
}

/**
 * Where an edit returns: the Calendar the person came from, moved to the date the occurrence
 * now starts on, with that occurrence selected. View, follow and weekend choices are kept.
 */
export function calendarOccurrenceReturn(
  occurrence: Pick<CalendarEvent, "id" | "startsAt" | "allDay" | "provider">,
  timeZone: string,
  origin: Partial<Omit<CalendarDestination, "family" | "date" | "event" | "review">> & {
    view?: CalendarView;
  } = {},
): CalendarDestination {
  const destination: CalendarDestination = { family: "calendar" };
  if (origin.view !== undefined) destination.view = origin.view;
  destination.date = calendarOccurrenceDate(occurrence, timeZone);
  destination.event = occurrence.id;
  if (origin.follow !== undefined) destination.follow = origin.follow;
  if (origin.weekends !== undefined) destination.weekends = origin.weekends;
  return destination;
}
