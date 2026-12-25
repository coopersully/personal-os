import { expect, it } from "vitest";
import { dayAndTime, dayAndTimeInSentence, relativeTime, shortDate } from "./when";

const now = Date.parse("2026-12-08T18:00:00Z");

it("says how long ago or until, in the shortest form a person reads", () => {
  expect(relativeTime("2026-12-08T17:55:00Z", now)).toBe("5 min ago");
  expect(relativeTime("2026-12-08T17:00:10Z", now)).toBe("1h ago");
  expect(relativeTime("2026-12-08T21:00:00Z", now)).toBe("in 3h");
  expect(relativeTime("2026-12-09T18:00:00Z", now)).toBe("in 1d");
  expect(relativeTime("2026-12-08T17:59:40Z", now)).toBe("just now");
  expect(relativeTime("2026-10-25T12:00:00Z", now)).toBe("Oct 25");
  expect(relativeTime("not a date", now)).toBe("Unknown");
});

it("shows the year only outside the current one", () => {
  expect(shortDate("2026-10-25T12:00:00Z", now)).toBe("Oct 25");
  expect(shortDate("2025-10-25T12:00:00Z", now)).toBe("Oct 25, 2025");
  expect(shortDate("", now)).toBe("Unknown");
});

it("names yesterday, today and tomorrow in the person's timezone", () => {
  const zone = "America/New_York";
  expect(dayAndTime("2026-12-08T13:00:00Z", now, zone)).toBe("Today at 8:00 AM");
  expect(dayAndTime("2026-12-07T13:00:00Z", now, zone)).toBe("Yesterday at 8:00 AM");
  expect(dayAndTime("2026-12-10T01:00:00Z", now, zone)).toBe("Tomorrow at 8:00 PM");
  expect(dayAndTime("2026-11-02T13:00:00Z", now, zone)).toBe("Nov 2 at 8:00 AM");
  expect(dayAndTime("", now)).toBe("Unknown");
});

it("writes a day in lowercase inside a sentence and leaves a month alone", () => {
  const zone = "America/New_York";
  expect(dayAndTimeInSentence("2026-12-08T13:00:00Z", now, zone)).toBe("today at 8:00 AM");
  expect(dayAndTimeInSentence("2026-12-10T01:00:00Z", now, zone)).toBe("tomorrow at 8:00 PM");
  expect(dayAndTimeInSentence("2026-11-02T13:00:00Z", now, zone)).toBe("Nov 2 at 8:00 AM");
});
