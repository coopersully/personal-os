import type {
  Calendar,
  CalendarEvent,
  CalendarEventCopies,
  CalendarOccurrence,
  CalendarToday,
} from "@personal-os/domain";
import { isNotionCalendarCopy } from "@personal-os/domain";
import { eventPlace, occurrenceKey } from "./logic";
import { occurrenceEvent } from "./today";

/*
 * One real event can sit on several calendars. The API folds the copies it is sure about
 * (`listEventCopies`). This module finds the ones it isn't sure about, so the person can be asked
 * once, and applies their answers to what Calendar shows. It never changes a calendar.
 */

export type PairAnswer = "same" | "different";
/** Answers by pair key. A pair keeps its answer the next time the two events meet. */
export type PairAnswers = Readonly<Record<string, PairAnswer>>;

const normal = (title: string) => title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

/** A short stable name for a text, so no title is written to storage. */
export function shortHash(text: string) {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  return ((high >>> 0).toString(36) + (low >>> 0).toString(36)).slice(0, 14);
}

/** The same key whichever event comes first, and for every repeat of the two events. */
export function pairKey(one: CalendarEvent, other: CalendarEvent) {
  return shortHash(
    [one, other]
      .map((event) => `${event.calendarId}|${normal(event.title)}`)
      .sort()
      .join("\n"),
  );
}

/** What two events can be called together, as in "Same dinner?". */
const kinds = [
  "dinner",
  "lunch",
  "brunch",
  "breakfast",
  "coffee",
  "party",
  "flight",
  "meeting",
  "call",
  "class",
  "concert",
  "show",
  "game",
  "service",
  "appointment",
  "interview",
  "workout",
  "wedding",
  "birthday",
];
/** Words that don't tell two events apart. */
const weakWords = new Set(["the", "and", "with", "for", "your", "our", "from", "busy", "hold"]);
const hiddenTitles = new Set(["", "busy", "blocked", "untitled event"]);

const words = (title: string) =>
  new Set(
    (normal(title).match(/[\p{L}\p{N}]+/gu) ?? []).filter(
      (word) => word.length > 2 && !weakWords.has(word),
    ),
  );
const start = (event: CalendarEvent) => Date.parse(event.startsAt);
const end = (event: CalendarEvent) => Date.parse(event.endsAt);
const minutesApart = (one: CalendarEvent, other: CalendarEvent) =>
  Math.round(Math.abs(start(one) - start(other)) / 60_000);
const samePlace = (one: CalendarEvent, other: CalendarEvent) => {
  const place = eventPlace(one);
  return place && normal(place) === normal(eventPlace(other) ?? "") ? place : null;
};

/** A name both events share, or null when they aren't alike enough to ask about. */
function likeness(one: CalendarEvent, other: CalendarEvent): string | null {
  const apart = minutesApart(one, other);
  const exact = apart === 0 && end(one) === end(other);
  // Another app's "Busy" says nothing but its time, so only the very same time counts.
  if (hiddenTitles.has(normal(one.title)) || hiddenTitles.has(normal(other.title)))
    return exact ? "event" : null;
  const theirs = words(other.title);
  const shared = [...words(one.title)].filter((word) => theirs.has(word));
  if (!shared.length || apart > 60) return null;
  if (shared.length === 1 && !exact && !samePlace(one, other)) return null;
  return kinds.find((kind) => shared.includes(kind)) ?? "event";
}

export type MaybeSame = {
  key: string;
  /** "dinner", or "event" when they share no such word. */
  kind: string;
  /** Why it is worth asking. */
  reason: string;
  events: [CalendarEvent, CalendarEvent];
};

/**
 * Pairs that may be one event: on different calendars, overlapping, and alike in name. An event is
 * asked about once at a time, and an answered pair never again.
 */
export function maybeSame(
  events: readonly CalendarEvent[],
  answers: PairAnswers,
  now: Date,
): MaybeSame[] {
  const candidates = events
    .filter(
      (event) =>
        !event.allDay &&
        event.status !== "cancelled" &&
        !event.blockSourceEventId &&
        end(event) > now.getTime(),
    )
    .sort((one, other) => start(one) - start(other) || one.id.localeCompare(other.id));
  const found = new Map<string, MaybeSame>();
  const asked = new Set<string>();
  candidates.forEach((one, index) => {
    for (const other of candidates.slice(index + 1)) {
      if (start(other) >= end(one)) break;
      if (one.calendarId === other.calendarId || asked.has(one.id) || asked.has(other.id)) continue;
      const kind = likeness(one, other);
      const key = pairKey(one, other);
      if (!kind || answers[key] || found.has(key)) continue;
      asked.add(one.id).add(other.id);
      const place = samePlace(one, other);
      const apart = minutesApart(one, other);
      found.set(key, {
        key,
        kind,
        reason: place
          ? `They overlap, and both are at ${place}.`
          : apart
            ? `They overlap, and start ${apart} minute${apart === 1 ? "" : "s"} apart.`
            : "They start at the same time.",
        events: [one, other],
      });
    }
  });
  return [...found.values()];
}

/** The event with the most to say stays; its other record folds into it. */
function keeper(one: CalendarEvent, other: CalendarEvent) {
  const detail = (event: CalendarEvent) =>
    (hiddenTitles.has(normal(event.title)) ? -4 : 0) +
    (eventPlace(event) ? 1 : 0) +
    (event.conferenceUrl ? 1 : 0) +
    (event.attendees?.length ? 1 : 0);
  return detail(other) > detail(one) ? other : one;
}

/** The copies the person's answers leave folded and shown. */
export function applyAnswers(
  events: readonly CalendarEvent[],
  groups: readonly CalendarEventCopies[],
  answers: PairAnswers,
): { events: CalendarEvent[]; groups: CalendarEventCopies[] } {
  // A repeating event is listed once for each time it happens, always under one id.
  const shown = new Map(events.map((event) => [occurrenceKey(event), event]));
  const byId = new Map(events.map((event) => [event.id, event]));
  const folded = new Map<string, CalendarEvent[]>();
  for (const { eventId, copies } of groups) {
    const original = byId.get(eventId);
    if (!original) continue;
    for (const copy of copies) {
      if (answers[pairKey(original, copy)] === "different" && !byId.has(copy.id)) {
        byId.set(copy.id, copy);
        // A copy of a series comes once, at its first date; it happens whenever the original does.
        for (const { startsAt, endsAt } of copy.recurrence.length
          ? events.filter(({ id }) => id === eventId)
          : [copy]) {
          const occurrence = { ...copy, startsAt, endsAt };
          shown.set(occurrenceKey(occurrence), occurrence);
        }
      } else folded.set(eventId, [...(folded.get(eventId) ?? []), copy]);
    }
  }
  if (Object.values(answers).includes("same")) {
    const timed = [...shown.values()].filter((event) => !event.allDay);
    for (const [index, one] of timed.entries())
      for (const other of timed.slice(index + 1)) {
        if (
          !shown.has(occurrenceKey(one)) ||
          !shown.has(occurrenceKey(other)) ||
          one.calendarId === other.calendarId ||
          start(one) >= end(other) ||
          start(other) >= end(one) ||
          answers[pairKey(one, other)] !== "same"
        )
          continue;
        const kept = keeper(one, other);
        const dropped = kept === one ? other : one;
        shown.delete(occurrenceKey(dropped));
        folded.set(kept.id, [
          ...(folded.get(kept.id) ?? []),
          dropped,
          ...(folded.get(dropped.id) ?? []),
        ]);
        folded.delete(dropped.id);
      }
  }
  return {
    events: [...shown.values()],
    groups: [...folded].map(([eventId, copies]) => ({ eventId, copies })),
  };
}

/** Today's answer without the occurrences in `hidden`, by key, such as a copy or one hidden while away. */
export function withoutEvents(today: CalendarToday, hidden: ReadonlySet<string>): CalendarToday {
  if (!hidden.size) return today;
  const keep = (item: CalendarOccurrence) => !hidden.has(occurrenceKey(occurrenceEvent(item)));
  const later = today.later.filter(keep);
  const next =
    today.next && !keep(today.next.occurrence)
      ? later.find((item) => item.countsAsNext !== false)
      : undefined;
  return {
    ...today,
    happeningNow: today.happeningNow.filter(keep),
    next:
      today.next && keep(today.next.occurrence)
        ? today.next
        : next
          ? { occurrence: next, startsInMinutes: 0, joinUrl: null }
          : null,
    later: later.filter((item) => item !== next),
    allDay: today.allDay.filter(keep),
  };
}

/** The app or calendar a copy came from, and how it differs from the original. */
export function copySource(
  copy: CalendarEvent,
  original: CalendarEvent,
  calendar: Pick<Calendar, "name"> | undefined,
) {
  const apart = minutesApart(copy, original);
  return [
    calendar?.name ?? "Another calendar",
    copy.id === original.id
      ? "your original"
      : isNotionCalendarCopy(copy.notes)
        ? "copied by Notion Calendar"
        : apart
          ? `${apart} minute${apart === 1 ? "" : "s"} apart`
          : "same time",
  ].join(" · ");
}

export type MergedRow = { key: string; title: string; detail: string; eventIds: string[] };

/** What was folded, by the app or calendar the copies came from: "19 “Busy” copies". */
export function mergedRows(
  groups: readonly CalendarEventCopies[],
  calendars: ReadonlyMap<string, Pick<Calendar, "name">>,
): MergedRow[] {
  const rows = new Map<string, MergedRow & { count: number; busy: boolean }>();
  for (const { eventId, copies } of groups)
    for (const copy of copies) {
      const busy = hiddenTitles.has(normal(copy.title));
      const notion = isNotionCalendarCopy(copy.notes);
      const source = notion
        ? "Notion Calendar"
        : (calendars.get(copy.calendarId)?.name ?? "another calendar");
      const key = `${busy}-${source}`;
      const row = rows.get(key) ?? {
        key,
        busy,
        count: 0,
        title: "",
        detail: `From ${source}`,
        eventIds: [],
      };
      row.count += 1;
      if (!row.eventIds.includes(eventId)) row.eventIds.push(eventId);
      rows.set(key, row);
    }
  return [...rows.values()]
    .sort((one, other) => other.count - one.count)
    .map(({ count, busy, ...row }) => ({
      ...row,
      title: busy
        ? `${count} “Busy” cop${count === 1 ? "y" : "ies"}`
        : `${count} event${count === 1 ? "" : "s"} on two calendars`,
    }));
}

/** The flight a title names, as airport codes: "Flight 512 LGA to ORD" is LGA and ORD. */
export function flightRoute(title: string): { from: string; to: string } | null {
  const route = /\b([A-Z]{3})\s*(?:→|➔|➜|->|–|-|to)\s*([A-Z]{3})\b/u.exec(title);
  return route ? { from: route[1] as string, to: route[2] as string } : null;
}
export const isFlight = (title: string) => !!flightRoute(title) || /✈|\bflight\b/iu.test(title);
