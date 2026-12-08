import { describe, expect, it } from "vitest";
import { clock, day, moment, relative, zoneName } from "./when";

const now = Date.parse("2026-12-08T18:00:00Z");

describe("when", () => {
  it("says how long ago or until, in the shortest form a person reads", () => {
    expect(relative("2026-12-08T17:55:00Z", now)).toBe("5 min ago");
    expect(relative("2026-12-08T21:00:00Z", now)).toBe("in 3h");
    expect(relative("2026-12-09T18:00:00Z", now)).toBe("in 1d");
    expect(relative("2026-12-08T17:59:40Z", now)).toBe("just now");
    expect(relative("2026-10-25T12:00:00Z", now)).toBe("Oct 25");
    expect(relative("not a date", now)).toBe("Unknown");
  });

  it("shows the year only outside the current one", () => {
    expect(day("2026-10-25T12:00:00Z", now)).toBe("Oct 25");
    expect(day("2025-10-25T12:00:00Z", now)).toBe("Oct 25, 2025");
  });

  it("names today, yesterday and tomorrow", () => {
    const zone = "America/New_York";
    expect(moment("2026-12-08T13:00:00Z", now, zone)).toBe("Today at 8:00 AM");
    expect(moment("2026-12-07T13:00:00Z", now, zone)).toBe("Yesterday at 8:00 AM");
    expect(moment("2026-12-10T01:00:00Z", now, zone)).toBe("Tomorrow at 8:00 PM");
    expect(moment("2026-11-02T13:00:00Z", now, zone)).toBe("Nov 2 at 8:00 AM");
  });

  it("writes wall-clock times and zones plainly", () => {
    expect(clock("08:00")).toBe("8 AM");
    expect(clock("20:30")).toBe("8:30 PM");
    expect(clock("00:00")).toBe("12 AM");
    expect(zoneName("America/New_York")).toBe("ET");
    expect(zoneName("UTC")).toBe("UTC");
  });
});
