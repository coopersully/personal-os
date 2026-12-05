import {
  type CalendarDestination,
  type CalendarView,
  calendarDestinationHref,
} from "@personal-os/client-features/navigation";
import { type LocalDate, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { expoCalendarDestination } from "./web-route";

/**
 * Browser Calendar URL state shared by the Expo day/agenda screen and the DOM week grid. Every
 * change keeps the keys it does not touch (`weekends`, `follow`), so moving between the native
 * agenda and the desktop grid returns to the same date, view and event.
 */
export type BrowserCalendarChange = {
  view?: CalendarView;
  /** `null` returns to today: the date is dropped and the grid reapplies the follow preference. */
  day?: LocalDate | null;
  event?: string | null;
};

/** The written location as a destination; anything Expo does not render reads as bare Calendar. */
export function browserCalendarDestination(search: string): CalendarDestination {
  return expoCalendarDestination("/calendar", search) ?? { family: "calendar" };
}

/** The local date in the URL. It names a calendar day, so a timezone change never moves it. */
export function browserCalendarDay(destination: CalendarDestination): LocalDate | null {
  return destination.date ? parseLocalDate(destination.date) : null;
}

export function browserCalendarView(destination: CalendarDestination): "Day" | "Agenda" {
  return destination.view === "agenda" ? "Agenda" : "Day";
}

export function browserCalendarHref(
  current: CalendarDestination,
  change: BrowserCalendarChange,
): string {
  const next: CalendarDestination = { ...current };
  if (change.view !== undefined) next.view = change.view;
  if (change.day === null) {
    delete next.date;
    delete next.follow;
  } else if (change.day !== undefined) next.date = localDateToIso(change.day);
  if (change.event === null) delete next.event;
  else if (change.event !== undefined) next.event = change.event;
  return calendarDestinationHref(next);
}

/**
 * Where a selected event opens. Expo shows a single event; a recurring occurrence opens in the
 * week grid, which owns occurrence selection until occurrence edits move (NOH-150).
 */
export function browserCalendarEventHref(
  current: CalendarDestination,
  event: { id: string; recurrence: readonly unknown[] },
): string {
  return browserCalendarHref(current, {
    event: event.id,
    ...(event.recurrence.length ? { view: "week" as const } : {}),
  });
}
