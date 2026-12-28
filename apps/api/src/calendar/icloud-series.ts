import { localDateTimeToUtc } from "@personal-os/domain";
import ICAL from "ical.js";

/*
 * A repeating iCloud event is stored as one row holding its whole iCalendar document. The row's
 * own columns describe only the first VEVENT, so moved, edited and deleted occurrences live in the
 * document alone. This reads them from there.
 */

type Range = { from: number; to: number };

export type IcloudOccurrence = {
  /** Date-only occurrences keep the provider's UTC-midnight dates, like every all-day mirror. */
  allDay: boolean;
  startsAt: string;
  endsAt: string;
  title: string;
  location: string | null;
  notes: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  transparency: "busy" | "free";
  /** Lowercase addresses that declined this occurrence. */
  declinedBy: string[];
};

/** Fifty years of a daily event; a guard against runaway rules. */
const maximumIterations = 20_000;

function isIanaZone(value: string | null): value is string {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function toInstant(time: ICAL.Time, tzid: string | null, planningZone: string): number {
  const date = { year: time.year, month: time.month, day: time.day };
  if (time.isDate) return Date.UTC(date.year, date.month - 1, date.day);
  if (time.zone?.tzid === "UTC") return time.toJSDate().getTime();
  if (isIanaZone(tzid))
    return (
      localDateTimeToUtc(date, time.hour * 60 + time.minute, tzid).getTime() + time.second * 1000
    );
  // A custom zone is described by the document itself; a floating time is read where the person is.
  if (time.zone && time.zone.tzid !== "floating") return time.toJSDate().getTime();
  return localDateTimeToUtc(date, time.hour * 60 + time.minute, planningZone).getTime();
}

function startZone(component: ICAL.Component) {
  const tzid = component.getFirstProperty("dtstart")?.getParameter("tzid");
  return typeof tzid === "string" ? tzid : null;
}

function describe(
  component: ICAL.Component,
): Omit<IcloudOccurrence, "allDay" | "startsAt" | "endsAt"> {
  const event = new ICAL.Event(component);
  const status = String(component.getFirstPropertyValue("status") ?? "").toLowerCase();
  return {
    title: event.summary || "Untitled event",
    location: event.location || null,
    notes: event.description || null,
    status: status === "cancelled" || status === "tentative" ? status : "confirmed",
    transparency:
      String(component.getFirstPropertyValue("transp") ?? "").toLowerCase() === "transparent"
        ? "free"
        : "busy",
    declinedBy: component
      .getAllProperties("attendee")
      .filter((property) => String(property.getParameter("partstat")).toLowerCase() === "declined")
      .map((property) =>
        String(property.getFirstValue())
          .replace(/^mailto:/i, "")
          .trim()
          .toLowerCase(),
      ),
  };
}

/**
 * Every occurrence of one iCloud event that overlaps `range`, with moved and edited occurrences at
 * their real times and deleted ones left out. Returns null when the document cannot be read in
 * full, so a caller can say so instead of counting half a series.
 */
export function icloudSeriesOccurrences(
  data: unknown,
  range: Range,
  planningZone: string,
): IcloudOccurrence[] | null {
  if (typeof data !== "string") return null;
  try {
    const events = new ICAL.Component(ICAL.parse(data)).getAllSubcomponents("vevent");
    const detached = events.filter((event) => event.hasProperty("recurrence-id"));
    const masters = events.filter((event) => !event.hasProperty("recurrence-id"));
    // "This and all later" edits change the rule itself; Apple writes those as a new series.
    if (
      !events.length ||
      masters.length > 1 ||
      detached.some((event) => event.getFirstProperty("recurrence-id")?.getParameter("range"))
    )
      return null;
    const result: IcloudOccurrence[] = [];
    const add = (component: ICAL.Component, start: number, end: number, allDay: boolean) => {
      // All-day dates are compared a day wider: their UTC dates are not yet in the person's zone.
      const margin = allDay ? 86_400_000 : 0;
      if (start >= range.to + margin || end <= range.from - margin) return;
      result.push({
        allDay,
        startsAt: new Date(start).toISOString(),
        endsAt: new Date(end).toISOString(),
        ...describe(component),
      });
    };
    const span = (component: ICAL.Component) => {
      const event = new ICAL.Event(component);
      const zone = startZone(component);
      const start = toInstant(event.startDate, zone, planningZone);
      const endZone = component.getFirstProperty("dtend")?.getParameter("tzid");
      return {
        start,
        end: Math.max(
          start,
          toInstant(event.endDate, typeof endZone === "string" ? endZone : zone, planningZone),
        ),
        allDay: event.startDate.isDate,
      };
    };
    const moved = new Set<number>();
    for (const component of detached) {
      const { start, end, allDay } = span(component);
      add(component, start, end, allDay);
      const property = component.getFirstProperty("recurrence-id");
      const original = property?.getFirstValue();
      if (!(original instanceof ICAL.Time)) return null;
      const tzid = property?.getParameter("tzid");
      moved.add(toInstant(original, typeof tzid === "string" ? tzid : null, planningZone));
    }
    const master = masters[0];
    if (!master) return result;
    const { start, end, allDay } = span(master);
    if (!master.hasProperty("rrule") && !master.hasProperty("rdate")) {
      if (!moved.has(start)) add(master, start, end, allDay);
      return result;
    }
    const zone = startZone(master);
    const excludedDates = new Set<string>();
    const excluded = new Set<number>();
    for (const property of master.getAllProperties("exdate")) {
      const tzid = property.getParameter("tzid");
      for (const value of property.getValues()) {
        if (!(value instanceof ICAL.Time)) return null;
        if (value.isDate) excludedDates.add(value.toString());
        else excluded.add(toInstant(value, typeof tzid === "string" ? tzid : zone, planningZone));
      }
    }
    const iterator = new ICAL.Event(master, { exceptions: [] }).iterator();
    for (let index = 0; index < maximumIterations; index += 1) {
      const next = iterator.next();
      if (!next) return result;
      // Most series began years ago. No zone is more than a day from UTC, so an occurrence that
      // ends days before the range is passed over without working out its zone.
      const about = Date.UTC(next.year, next.month - 1, next.day, next.hour, next.minute);
      if (about + (end - start) < range.from - 2 * 86_400_000) continue;
      const from = toInstant(next, zone, planningZone);
      if (from >= range.to + (allDay ? 86_400_000 : 0)) return result;
      if (
        moved.has(from) ||
        excluded.has(from) ||
        excludedDates.has(
          ICAL.Time.fromData({
            year: next.year,
            month: next.month,
            day: next.day,
            isDate: true,
          }).toString(),
        )
      )
        continue;
      add(master, from, from + (end - start), allDay);
    }
    return null;
  } catch {
    return null;
  }
}
