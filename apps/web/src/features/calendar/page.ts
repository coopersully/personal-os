import { calendarGridDays } from "@personal-os/client-features/calendar";
import type { LocalDate } from "@personal-os/domain";

/** Calendar-owned route state and query keys. The shell supplies the route outlet. */
export type CalendarView = "day" | "week" | "month";

export const calendarQueryKeys = {
  calendars: ["calendars"] as const,
  events: (view: CalendarView, from: string, to: string) => ["events", view, from, to] as const,
  status: ["calendar-status"] as const,
};

export function calendarViewFromSearch(value: string | null, fallback: CalendarView): CalendarView {
  return value === "day" || value === "week" || value === "month" ? value : fallback;
}

/** The grid's days; the math is shared with the Expo browser grid (inventory I-4). */
export const calendarPeriodDays: (
  view: CalendarView,
  anchor: LocalDate,
  includeWeekends: boolean,
  weekStartsOn?: "sunday" | "monday",
) => LocalDate[] = calendarGridDays;
