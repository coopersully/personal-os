import {
  type CalendarDestination,
  type CalendarView,
  calendarDestinationHref,
} from "@personal-os/client-features/navigation";
import { type LocalDate, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { expoCalendarDestination } from "./web-route";

/**
 * Browser Calendar URL state shared by the Expo day/agenda screen and the week and month grids.
 * Every change keeps the keys it does not touch (`weekends`, `follow`), so moving between the
 * agenda and the grids returns to the same date, view and event.
 */
export type BrowserCalendarChange = {
  view?: CalendarView;
  /** `null` returns to today: the date is dropped and the grid reapplies the follow preference. */
  day?: LocalDate | null;
  event?: string | null;
  weekends?: boolean;
};

/** The written location as a destination; anything Expo does not render reads as bare Calendar. */
export function browserCalendarDestination(search: string): CalendarDestination {
  return expoCalendarDestination("/calendar", search) ?? { family: "calendar" };
}

/** The local date in the URL. It names a calendar day, so a timezone change never moves it. */
export function browserCalendarDay(destination: CalendarDestination): LocalDate | null {
  return destination.date ? parseLocalDate(destination.date) : null;
}

export type BrowserCalendarLayout = "Day" | "Agenda" | "Next" | "Week" | "Month";

/** Calendar opens on the now screen; the day, week and month grids are one tap away (NOH-187). */
export const calendarOpeningView = "Next" satisfies BrowserCalendarLayout;

/**
 * The layout on screen: the written view, else `fallback`, the account's default layout
 * (`calendarDefaultView`) that bare `/calendar` opens.
 */
export function browserCalendarView(
  destination: CalendarDestination,
  fallback: "day" | "week" | "month" = "day",
): BrowserCalendarLayout {
  const view = destination.view ?? fallback;
  return view === "agenda"
    ? "Agenda"
    : view === "next"
      ? "Next"
      : view === "week"
        ? "Week"
        : view === "month"
          ? "Month"
          : "Day";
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
  if (change.weekends !== undefined) next.weekends = change.weekends;
  if (change.event === null) delete next.event;
  else if (change.event !== undefined) next.event = change.event;
  return calendarDestinationHref(next);
}

/**
 * Where a selected event opens: Expo shows it in place, keeping date, view and options. A
 * repeating event is one record, so it opens like any other; its editor says a change applies
 * to every occurrence (NOH-150).
 */
export function browserCalendarEventHref(
  current: CalendarDestination,
  event: { id: string },
): string {
  return browserCalendarHref(current, { event: event.id });
}
