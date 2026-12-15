import type { CalendarEvent } from "./calendar.js";
import {
  addLocalDays,
  type LocalDate,
  localDateAt,
  localDateRange,
  localDateToIso,
} from "./time.js";

/** Calendar clients read provider DATE values from the ISO prefix, independent of device zone. */
export function normalizeProviderAllDayRange(start: string, end: string) {
  function midnight(value: string) {
    const instant = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(instant.getTime()) || instant.toISOString().slice(0, 10) !== value)
      throw new Error("Invalid all-day calendar date.");
    return instant;
  }
  const startsAt = midnight(start);
  const endsAt = midnight(end);
  if (endsAt <= startsAt) throw new Error("All-day end date must follow its start.");
  return { startsAt, endsAt };
}

/**
 * A provider DATE comes back as UTC midnight. Restores and mirrored blocks replay
 * that representation. Editor values can instead be midnight in the selected zone.
 */
export function providerAllDayDate(value: string, timezone: string) {
  const instant = new Date(value);
  const iso = instant.toISOString();
  if (iso.endsWith("T00:00:00.000Z")) return iso.slice(0, 10);
  return localDateToIso(localDateAt(instant, timezone));
}

/**
 * The exclusive provider DATE end for an all-day range. A provider end is already exclusive at
 * midnight; a local all-day event can instead end inside its last day (for example 23:59), so
 * that end moves to the following date and the range keeps its last day.
 */
export function providerAllDayEndDate(value: string, timezone: string) {
  const instant = new Date(value);
  const iso = instant.toISOString();
  if (iso.endsWith("T00:00:00.000Z")) return iso.slice(0, 10);
  const day = localDateAt(instant, timezone);
  // The first valid instant of a local day (midnight, or later where a transition skips it)
  // is already an exclusive end. Anything later keeps its last day.
  const startsDay =
    localDateToIso(localDateAt(new Date(instant.getTime() - 1), timezone)) !== localDateToIso(day);
  return localDateToIso(startsDay ? day : addLocalDays(day, 1));
}

export function calendarDayFilter(day: LocalDate, planningTimezone: string) {
  const date = localDateToIso(day);
  const range = localDateRange(day, addLocalDays(day, 1), planningTimezone);
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  return (event: Pick<CalendarEvent, "allDay" | "startsAt" | "endsAt" | "provider">) => {
    if (event.allDay && event.provider !== "local") {
      return event.startsAt.slice(0, 10) <= date && date < event.endsAt.slice(0, 10);
    }
    return Date.parse(event.startsAt) < to && Date.parse(event.endsAt) > from;
  };
}
