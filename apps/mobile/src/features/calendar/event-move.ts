import type { CalendarEvent } from "@personal-os/domain";
import { useRef, useState } from "react";
import { type EventWriteResult, useEventWrites } from "./data";
import { canMoveOnGrid, type PendingMove } from "./grid-logic";
import type { CalendarsById } from "./ui";

type Times = Pick<CalendarEvent, "startsAt" | "endsAt">;

/**
 * Moves an event that was dragged on any grid. `pending` draws it at its new time until the
 * calendar is read again.
 */
export function useEventMove(calendars: CalendarsById) {
  const writes = useEventWrites();
  const [pending, setPending] = useState<PendingMove | null>(null);
  const writeInFlight = useRef(false);
  const move = async (event: CalendarEvent, times: Times) => {
    if (
      writeInFlight.current ||
      writes.isBusy() ||
      !canMoveOnGrid(event, calendars.get(event.calendarId))
    )
      return;
    if (times.startsAt === event.startsAt && times.endsAt === event.endsAt) return;
    writeInFlight.current = true;
    setPending({ id: event.id, ...times });
    // A confirmed Undo draws the event back at its first time until the calendar is read
    // again, even when that read fails; an Undo that may or may not have landed draws what
    // the calendar has. A refused Undo changed nothing, so the move stays drawn.
    const undone = (result: EventWriteResult<CalendarEvent>) =>
      setPending((current) =>
        current?.id !== event.id
          ? current
          : result.ok
            ? {
                id: event.id,
                startsAt: event.startsAt,
                endsAt: event.endsAt,
                settledAt: Date.now(),
              }
            : result.reason === "rejected"
              ? current
              : null,
      );
    try {
      const result = await writes.move(event, times, undone);
      // A refused or unconfirmed move goes back to what the calendar has; a confirmed one stays
      // at its new time until the calendar is read again.
      setPending((current) =>
        current?.id !== event.id
          ? current
          : result.ok
            ? { ...current, settledAt: Date.now() }
            : null,
      );
    } finally {
      writeInFlight.current = false;
    }
  };
  return { pending, move };
}
