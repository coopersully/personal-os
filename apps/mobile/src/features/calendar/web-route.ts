import type { CalendarDestination } from "@personal-os/client-features/navigation";
import { parseCalendarDestination } from "@personal-os/client-features/navigation";

/**
 * The Calendar destination Expo renders in the browser, or null when the compatibility renderer
 * keeps it. Built on the shared destination contract, so key order does not matter and `follow`
 * and `weekends` round-trip to the desktop grid unchanged. Expo renders the day and agenda views
 * and a linked event with no view; the week and month grids, the default layout (bare
 * `/calendar`, which follows the account's view preference) and the review overlay stay DOM.
 */
export function expoCalendarDestination(
  pathname: string,
  search: string | URLSearchParams = "",
): CalendarDestination | null {
  if (pathname !== "/calendar") return null;
  const parsed = parseCalendarDestination(pathname, new URLSearchParams(search));
  if (parsed?.status !== "valid") return null;
  const destination = parsed.destination;
  if (destination.review !== undefined) return null;
  const owned =
    destination.view === "day" ||
    destination.view === "agenda" ||
    (destination.view === undefined && destination.event !== undefined);
  return owned ? destination : null;
}

export function isExpoCalendarRoute(pathname: string, search: string | URLSearchParams = "") {
  return expoCalendarDestination(pathname, search) !== null;
}
