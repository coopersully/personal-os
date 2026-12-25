import type { CalendarEvent } from "@personal-os/domain";

type Opened = Pick<CalendarEvent, "id" | "startsAt" | "endsAt" | "updatedAt">;
let waiting: Opened | null = null;

/** Hands the page about to open the time that was pressed: every occurrence has one address. */
export function rememberOccurrence(event: CalendarEvent) {
  const { id, startsAt, endsAt, updatedAt } = event;
  waiting = event.recurrence?.length ? { id, startsAt, endsAt, updatedAt } : null;
}

/** The time handed to the page being opened. */
export const openedOccurrence = () => waiting;

/** Called once that page has it, so opening the event later by its address alone finds nothing. */
export function forgetOccurrence() {
  waiting = null;
}

/**
 * A repeating event at the time that was opened. Its record keeps only the first date. Once the
 * record has changed, the opened time may be gone, so the record speaks for itself.
 */
export function asOpened<T extends CalendarEvent | undefined>(event: T, opened: Opened | null): T {
  return event?.recurrence?.length &&
    opened?.id === event.id &&
    opened.updatedAt === event.updatedAt
    ? { ...event, startsAt: opened.startsAt, endsAt: opened.endsAt }
    : event;
}
