import type { CalendarEvent } from "@personal-os/domain";

let opened: Pick<CalendarEvent, "id" | "startsAt" | "endsAt" | "updatedAt"> | null = null;

/** Keeps which time of a repeating event was opened: every one of them has the same address. */
export function rememberOccurrence(event: CalendarEvent) {
  const { id, startsAt, endsAt, updatedAt } = event;
  opened = event.recurrence?.length ? { id, startsAt, endsAt, updatedAt } : null;
}

/**
 * A repeating event at the time that was opened. Its record keeps only the first date. Once the
 * record has changed, the remembered time may be gone, so the record speaks for itself.
 */
export function asOpened<T extends CalendarEvent | undefined>(event: T): T {
  return event?.recurrence?.length &&
    opened?.id === event.id &&
    opened.updatedAt === event.updatedAt
    ? { ...event, startsAt: opened.startsAt, endsAt: opened.endsAt }
    : event;
}
