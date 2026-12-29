import { isLocalDate } from "@personal-os/domain";
import {
  type FamilyParse,
  href,
  invalid,
  isId,
  isToken,
  parseLegacyReview,
  readKeys,
  unmodeled,
  valid,
} from "./url.js";

/**
 * Calendar destination. Canonical: `/calendar` with `view`, `date` (real `YYYY-MM-DD`), `event`
 * (nohmi id), `follow` and `weekends` (`0` or `1`) and `review`, serialized in that order.
 * Legacy: `/calendar/review?question|item|case|approval|contextualQuestion=` becomes `review`, and
 * any key order other than the canonical one (for example the search link
 * `/calendar?follow=0&date=<d>&event=<id>`).
 */
/** `next` is the today answer (NOH-187): what's next, the rest of today, and this week's deadlines. */
export const calendarViews = ["day", "week", "month", "agenda", "next"] as const;
export type CalendarView = (typeof calendarViews)[number];

export type CalendarDestination = {
  family: "calendar";
  view?: CalendarView;
  date?: string;
  event?: string;
  /** `false` keeps the grid from scrolling to the current time (`follow=0`). */
  follow?: boolean;
  weekends?: boolean;
  review?: string;
};

const keys = ["view", "date", "event", "follow", "weekends", "review"] as const;

function flag(value: string | undefined): boolean | undefined | null {
  if (value === undefined) return undefined;
  return value === "1" ? true : value === "0" ? false : null;
}

export function parseCalendarDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<CalendarDestination> | undefined {
  if (path === "/calendar/review")
    return parseLegacyReview(params, "calendar", (review) => ({ family: "calendar", review }));
  if (path !== "/calendar") return undefined;
  const read = readKeys(params, keys);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  const { view, date, event, review } = read.one;
  const follow = flag(read.one.follow);
  const weekends = flag(read.one.weekends);
  if (view !== undefined && !calendarViews.some((candidate) => candidate === view))
    return invalid("malformed-value");
  if (date !== undefined && !isLocalDate(date)) return invalid("malformed-value");
  if (follow === null || weekends === null) return invalid("malformed-value");
  if (review !== undefined && !isToken(review)) return invalid("malformed-value");
  if (event !== undefined && !isId(event)) return invalid("malformed-id");
  const destination: CalendarDestination = { family: "calendar" };
  if (view !== undefined) destination.view = view as CalendarView;
  if (date !== undefined) destination.date = date;
  if (event !== undefined) destination.event = event;
  if (follow !== undefined) destination.follow = follow;
  if (weekends !== undefined) destination.weekends = weekends;
  if (review !== undefined) destination.review = review;
  return valid(destination);
}

const flagValue = (value: boolean | undefined) =>
  value === undefined ? undefined : value ? "1" : "0";

export function calendarDestinationHref(destination: CalendarDestination): string {
  return href("/calendar", [
    ["view", destination.view],
    ["date", destination.date],
    ["event", destination.event],
    ["follow", flagValue(destination.follow)],
    ["weekends", flagValue(destination.weekends)],
    ["review", destination.review],
  ]);
}
