import type { Calendar, CalendarToday } from "@personal-os/domain";
import { dateIn } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { shownIn } from "../calendar/away";
import { useAnsweredEvents, useCalendarScope, useCalendarToday, useNow } from "../calendar/data";
import { withoutEvents } from "../calendar/same-event";
import {
  currentAnswer,
  nextOnYourDay,
  occurrenceEvent,
  onYourDay,
  todayAt,
} from "../calendar/today";
import { type CalendarsById, eventColor } from "../calendar/ui";
import { denied, glanceKey } from "./live-data";
import { forgetToday, readSavedToday, saveToday } from "./saved-today";
import type { ArcEvent } from "./today-arc";

export type TodaySchedule = {
  today: CalendarToday | null;
  calendars: CalendarsById;
  /** The timed events left today, for the drawing over the page. */
  arc: ArcEvent[];
  now: Date;
  /** Nothing is known about today's events yet. */
  pending: boolean;
  accessDenied: boolean;
  refetch: () => Promise<unknown>;
};

/**
 * Today's events exactly as Calendar's own first page has them, with the person's answers applied.
 * The last answer stands in while a new one is read.
 */
export function useTodaySchedule(enabled: boolean): TodaySchedule {
  const { owner, epoch, away } = useCalendarScope();
  const client = useQueryClient();
  const read = useCalendarToday(enabled, true);
  const now = useNow(60_000, true);
  const { data, calendars: sources } = read;
  const allowed = enabled && !read.accessDenied;
  // Calendar and the glance can name the same events. Cancel an older glance at the
  // denial itself, before its response can win a race with the next React render.
  useEffect(() => {
    if (!enabled || !owner) return;
    const cache = client.getQueryCache();
    return cache.subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      const [area, account, session, resource] = event.query.queryKey;
      if (owner !== account || epoch !== session) return;
      const schedule = area === "calendar" && resource === "today";
      const sources = area === "settings" && resource === "calendar-sources";
      const { error } = event.action;
      if ((!schedule && !sources) || !denied(error)) return;
      forgetToday();
      const match = { queryKey: glanceKey(owner), exact: true };
      void client.cancelQueries(match, { silent: true, revert: false });
      cache.find(match)?.setState({ data: undefined, status: "error", error, fetchStatus: "idle" });
    });
  }, [client, enabled, owner, epoch]);
  useEffect(() => {
    if (!owner) return;
    if (!allowed) saveToday(owner, { calendar: undefined });
    else if (data && sources) saveToday(owner, { calendar: { today: data, calendars: sources } });
  }, [allowed, owner, data, sources]);
  const known = useMemo((): { today: CalendarToday; calendars: Calendar[] } | undefined => {
    if (!allowed) return undefined;
    return data && sources ? { today: data, calendars: sources } : readSavedToday(owner)?.calendar;
  }, [allowed, data, sources, owner]);
  const listed = useMemo(
    () =>
      known &&
      [
        ...known.today.happeningNow,
        ...(known.today.next ? [known.today.next.occurrence] : []),
        ...known.today.later,
        ...known.today.allDay,
      ].map(occurrenceEvent),
    [known],
  );
  const { gone } = useAnsweredEvents(listed, undefined);
  const calendars: CalendarsById = useMemo(
    () => new Map((known?.calendars ?? []).map((calendar) => [calendar.id, calendar])),
    [known],
  );
  const current = known && known.today.date === dateIn(known.today.timeZone, now);
  const today = current
    ? nextOnYourDay(
        withoutEvents(
          shownIn(
            todayAt(currentAnswer(known.today, data && sources ? read : undefined), now),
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
    accessDenied: read.accessDenied,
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
