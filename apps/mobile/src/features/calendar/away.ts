import type { CalendarEvent, CalendarToday } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { Platform } from "react-native";
import { eventPlace, timeZoneName } from "./logic";
import { isFlight } from "./same-event";

/*
 * Away means the phone keeps a different time from the person's saved home time zone. Calendar then
 * shows times where the phone is, and says so.
 */

/** The phone's time zone. The browser and the Mac stay on the saved one. */
export function deviceTimeZone(): string | null {
  if (Platform.OS === "web") return null;
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  // A device that reports UTC has no place to speak of.
  return !zone || /^(?:UTC|GMT|Etc\/)/.test(zone) ? null : zone;
}

function clockAt(now: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(now);
}

/** The phone's zone while its clock differs from home's; two names for one time aren't away. */
export function awayTimeZone(home: string | undefined, device: string | null, now: Date) {
  return home && device && clockAt(now, home) !== clockAt(now, device) ? device : null;
}

/** "Central" for America/Chicago, or the zone's full name when it has no such short form. */
export function shortZoneName(timeZone: string, now: Date) {
  return timeZoneName(timeZone, now.toISOString()).replace(
    / (?:Standard |Daylight |Summer )?Time$/,
    "",
  );
}

/** What to call home: the city the person saved, or the one their time zone is named for. */
export function homeName(label: string | null | undefined, home: string) {
  return label?.split(",")[0]?.trim() || (home.split("/").at(-1) as string).replace(/_/g, " ");
}

const day = 86_400_000;

/** The next flight on the calendar, which is when being here ends. */
export function nextFlight(events: readonly CalendarEvent[], now: Date) {
  return events
    .filter(
      (event) =>
        !event.allDay &&
        event.status !== "cancelled" &&
        Date.parse(event.startsAt) > now.getTime() &&
        isFlight(event.title),
    )
    .sort((one, other) => Date.parse(one.startsAt) - Date.parse(other.startsAt))[0];
}

/** Events with a place that were set in home's time zone, until the next flight or for a week. */
export function homeEvents(events: readonly CalendarEvent[], home: string, now: Date) {
  const until = Date.parse(nextFlight(events, now)?.startsAt ?? "") || now.getTime() + 7 * day;
  return events.filter(
    (event) =>
      !event.allDay &&
      event.status !== "cancelled" &&
      event.timezone === home &&
      !!eventPlace(event) &&
      !event.conferenceUrl &&
      !isFlight(event.title) &&
      Date.parse(event.startsAt) > now.getTime() &&
      Date.parse(event.startsAt) < until,
  );
}

/** Today's answer read on another clock. Its events and free time are instants, so they hold. */
export function shownIn(today: CalendarToday, timeZone: string, now: Date): CalendarToday {
  return timeZone === today.timeZone
    ? today
    : { ...today, timeZone, date: localDateToIso(localDateAt(now, timeZone)) };
}
