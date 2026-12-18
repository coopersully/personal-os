import type { CalendarDestination } from "@personal-os/client-features/navigation";
import { parseCalendarDestination } from "@personal-os/client-features/navigation";

/**
 * The Calendar destination Expo renders in the browser, or null when the compatibility renderer
 * keeps it. Built on the shared destination contract, so key order does not matter and `follow`
 * and `weekends` round-trip unchanged. Expo renders every view (day, agenda, the week and month
 * grids), the default layout of bare `/calendar` (the account's view preference, else the
 * viewport) and a linked event. A review link (`review`) is not read here: the central dispatch
 * aliases it to `/calendar/decisions` (package 19). Unmodeled or invalid keys stay with the
 * compatibility renderer.
 */
export function expoCalendarDestination(
  pathname: string,
  search: string | URLSearchParams = "",
): CalendarDestination | null {
  if (pathname !== "/calendar") return null;
  const parsed = parseCalendarDestination(pathname, new URLSearchParams(search));
  if (parsed?.status !== "valid") return null;
  return parsed.destination.review === undefined ? parsed.destination : null;
}

export function isExpoCalendarRoute(pathname: string, search: string | URLSearchParams = "") {
  return expoCalendarDestination(pathname, search) !== null;
}
