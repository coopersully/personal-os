import { describe, expect, it } from "vitest";
import {
  calendarDefaultView,
  calendarDropMinute,
  calendarGridDays,
  calendarGridStep,
  calendarMovedTimes,
} from "./index.js";

const d = (year: number, month: number, day: number) => ({ year, month, day });

describe("calendarDefaultView", () => {
  it("keeps a stored layout and follows the viewport for auto", () => {
    expect(calendarDefaultView("month", true)).toBe("month");
    expect(calendarDefaultView("day", false)).toBe("day");
    expect(calendarDefaultView("auto", false)).toBe("week");
    expect(calendarDefaultView("auto", true)).toBe("day");
    expect(calendarDefaultView(undefined, false)).toBe("week");
  });
});

describe("calendarGridDays", () => {
  it("lists the anchor's week, with and without weekends, from either week start", () => {
    const sunday = calendarGridDays("week", d(2026, 8, 26), true);
    expect(sunday[0]).toEqual(d(2026, 8, 23));
    expect(sunday).toHaveLength(7);
    expect(calendarGridDays("week", d(2026, 8, 26), false)[0]).toEqual(d(2026, 8, 24));
    const monday = calendarGridDays("week", d(2026, 8, 23), true, "monday");
    expect(monday[0]).toEqual(d(2026, 8, 17));
    expect(calendarGridDays("week", d(2026, 8, 23), false, "monday")).toEqual(monday.slice(0, 5));
  });

  it("covers the month in six whole weeks and a day in one", () => {
    const month = calendarGridDays("month", d(2026, 1, 10), true, "monday");
    expect(month).toHaveLength(42);
    expect(month[0]).toEqual(d(2025, 12, 29));
    expect(calendarGridDays("day", d(2026, 1, 10), false)).toEqual([d(2026, 1, 10)]);
  });
});

describe("calendarGridStep", () => {
  it("steps a day, a week or a month, landing a month step on the first", () => {
    expect(calendarGridStep("day", d(2026, 12, 31), 1)).toEqual(d(2027, 1, 1));
    expect(calendarGridStep("week", d(2026, 11, 3), -1)).toEqual(d(2026, 10, 27));
    expect(calendarGridStep("month", d(2026, 1, 31), 1)).toEqual(d(2026, 2, 1));
    expect(calendarGridStep("month", d(2026, 1, 15), -1)).toEqual(d(2025, 12, 1));
    expect(calendarGridStep("month", d(2026, 12, 2), 1)).toEqual(d(2027, 1, 1));
  });
});

describe("calendarDropMinute", () => {
  it("snaps to fifteen minutes and stays inside the day", () => {
    expect(calendarDropMinute(48 * 9 + 20, 48)).toBe(9 * 60 + 30);
    expect(calendarDropMinute(-30, 48)).toBe(0);
    expect(calendarDropMinute(48 * 25, 48)).toBe(1425);
  });
});

describe("calendarMovedTimes", () => {
  it("keeps the event's length across a daylight-saving change", () => {
    const moved = calendarMovedTimes(
      { startsAt: "2026-11-02T16:00:00.000Z", endsAt: "2026-11-02T17:30:00.000Z" },
      d(2026, 10, 30),
      9 * 60,
      "America/Chicago",
    );
    // October 30 is still daylight time in Chicago (UTC-5).
    expect(moved).toEqual({
      startsAt: "2026-10-30T14:00:00.000Z",
      endsAt: "2026-10-30T15:30:00.000Z",
    });
  });

  it("preserves a five-minute event instead of rounding it to one snap", () => {
    const moved = calendarMovedTimes(
      { startsAt: "2026-11-02T16:00:00.000Z", endsAt: "2026-11-02T16:05:00.000Z" },
      d(2026, 11, 3),
      0,
      "UTC",
    );
    expect(moved).toMatchObject({ endsAt: "2026-11-03T00:05:00.000Z" });
  });
});
