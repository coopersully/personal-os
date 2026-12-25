import type { CalendarEvent, CalendarToday } from "@personal-os/domain";
import { afterEach, expect, it, vi } from "vitest";
import {
  awayTimeZone,
  deviceTimeZone,
  homeEvents,
  homeName,
  homeRule,
  nextFlight,
  shortZoneName,
  shownIn,
} from "./away";
import { awayQuestion } from "./questions";

const h = vi.hoisted(() => ({ os: "ios" }));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return h.os;
    },
  },
}));
const home = "America/New_York";
const now = new Date("2026-12-24T17:00:00.000Z");
const event = (id: string, title: string, startsAt: string, extra = {}) =>
  ({
    id,
    title,
    startsAt,
    endsAt: startsAt,
    allDay: false,
    status: "confirmed",
    timezone: home,
    location: "Brooklyn",
    conferenceUrl: null,
    ...extra,
  }) as unknown as CalendarEvent;
const party = event("party", "Listening party", "2026-12-27T01:00:00.000Z");
const service = event("service", "Sunday service", "2026-12-27T15:00:00.000Z");
const flight = event("flight", "Flight home", "2026-12-28T15:00:00.000Z");

afterEach(() => {
  h.os = "ios";
  vi.restoreAllMocks();
});
const device = (timeZone: string) =>
  vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions);

it("reads the phone's zone, but not the browser's or an unset one", () => {
  device("America/Chicago");
  expect(deviceTimeZone()).toBe("America/Chicago");
  h.os = "web";
  expect(deviceTimeZone()).toBeNull();
  h.os = "ios";
  vi.restoreAllMocks();
  device("UTC");
  expect(deviceTimeZone()).toBeNull();
});

it("is away only when the clocks differ", () => {
  expect(awayTimeZone(home, "America/Chicago", now)).toBe("America/Chicago");
  expect(awayTimeZone(home, "America/Toronto", now)).toBeNull();
  expect(awayTimeZone(home, null, now)).toBeNull();
  expect(awayTimeZone(undefined, "America/Chicago", now)).toBeNull();
});

it("names the zone and home in plain words", () => {
  expect(shortZoneName("America/Chicago", now)).toBe("Central");
  expect(homeName("Brooklyn, New York", home)).toBe("Brooklyn");
  expect(homeName(null, home)).toBe("New York");
});

it("finds what is at home until the next flight", () => {
  const after = event("after", "Choir", "2026-12-29T15:00:00.000Z");
  const call = event("call", "Call", "2026-12-26T15:00:00.000Z", {
    conferenceUrl: "https://meet.example.test/call",
  });
  const there = event("there", "Museum", "2026-12-26T15:00:00.000Z", {
    timezone: "America/Chicago",
  });
  const events = [party, service, flight, after, call, there];
  expect(nextFlight(events, now)).toBe(flight);
  const rule = homeRule(events, home, now);
  expect(rule).toEqual({ home, since: now.toISOString(), until: flight.startsAt });
  expect(homeEvents(events, rule, now)).toEqual([party, service]);
  expect(homeEvents([party, after], homeRule([], home, now), now)).toEqual([party, after]);
  // Days later the rule still covers what it hid, what was added since, and nothing past the flight.
  const later = new Date("2026-12-27T18:00:00.000Z");
  const added = event("added", "Supper", "2026-12-28T00:00:00.000Z");
  expect(homeEvents([party, added, after], rule, later)).toEqual([party, added]);
});

it("reads today on the phone's clock", () => {
  const today = { timeZone: home, date: "2026-12-25" } as CalendarToday;
  expect(shownIn(today, home, now)).toBe(today);
  expect(shownIn(today, "America/Chicago", new Date("2026-12-25T05:30:00.000Z"))).toEqual({
    timeZone: "America/Chicago",
    date: "2026-12-24",
  });
});

it("asks once per trip whether to hide what is at home", () => {
  const away = { timeZone: "America/Chicago", home };
  expect(awayQuestion([party, service, flight], away, null, now)).toMatchObject({
    title: "You’re on Central time until Monday",
    detail: "Times now show in Central. 2 New York events are still on your calendar.",
    question: "Hide New York events while you’re away?",
    yes: "Hide 2",
  });
  expect(awayQuestion([party], away, "Brooklyn, NY", now)).toMatchObject({
    title: "You’re on Central time",
    detail: "Times now show in Central. 1 Brooklyn event is still on your calendar.",
  });
  expect(awayQuestion([flight], away, null, now)).toBeNull();
});
