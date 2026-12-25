import type { Calendar, CalendarToday } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { useEffect, useMemo } from "react";
import { shownIn } from "../calendar/away";
import { useAnsweredEvents, useCalendarScope, useCalendarToday, useNow } from "../calendar/data";
import { withoutEvents } from "../calendar/same-event";
import { nextOnYourDay, onYourDay, todayAt } from "../calendar/today";
import { currentAnswer } from "../calendar/today-view";
import { type CalendarsById, eventColor } from "../calendar/ui";
import { readSavedToday, saveToday } from "./saved-today";
import type { ArcEvent } from "./today-arc";

export type TodaySchedule = {
  today: CalendarToday | null;
  calendars: CalendarsById;
  /** The timed events left today, for the drawing over the page. */
  arc: ArcEvent[];
  now: Date;
  /** Nothing is known about today's events yet. */
  pending: boolean;
  refetch: () => Promise<unknown>;
};

/**
 * Today's events exactly as Calendar's own first page has them, with the person's answers applied.
 * The last answer stands in while a new one is read.
 */
export function useTodaySchedule(enabled: boolean): TodaySchedule {
  const { owner, away } = useCalendarScope();
  const read = useCalendarToday(enabled, true);
  const now = useNow(60_000, true);
  const { data, calendars: sources } = read;
  useEffect(() => {
    if (owner && data && sources)
      saveToday(owner, { calendar: { today: data, calendars: sources } });
  }, [owner, data, sources]);
  const known = useMemo((): { today: CalendarToday; calendars: Calendar[] } | undefined => {
    if (!enabled) return undefined;
    return data && sources ? { today: data, calendars: sources } : readSavedToday(owner)?.calendar;
  }, [enabled, data, sources, owner]);
  const listed = useMemo(
    () =>
      known &&
      [
        ...known.today.happeningNow,
        ...(known.today.next ? [known.today.next.occurrence] : []),
        ...known.today.later,
        ...known.today.allDay,
      ].map((item) => item.event),
    [known],
  );
  const { gone } = useAnsweredEvents(listed, undefined);
  const calendars: CalendarsById = useMemo(
    () => new Map((known?.calendars ?? []).map((calendar) => [calendar.id, calendar])),
    [known],
  );
  const current =
    known && known.today.date === localDateToIso(localDateAt(now, known.today.timeZone));
  const today = current
    ? nextOnYourDay(
        withoutEvents(
          shownIn(
            todayAt(currentAnswer(known.today, read), now),
            away?.timeZone ?? known.today.timeZone,
            now,
          ),
          gone,
        ),
        now,
      )
    : null;
  const timed = today
    ? [...today.happeningNow, ...(today.next ? [today.next.occurrence] : []), ...today.later]
    : [];
  return {
    today,
    calendars,
    arc: timed.filter(onYourDay).map((item) => ({
      key: `${item.event.id}-${item.startsAt}`,
      startsAt: item.startsAt,
      endsAt: item.endsAt,
      color: eventColor(item.event, calendars),
    })),
    now,
    pending: enabled && !today && !read.isError && (read.isPending || read.fetchStatus !== "idle"),
    refetch: () => (enabled ? read.refetch() : Promise.resolve()),
  };
}
