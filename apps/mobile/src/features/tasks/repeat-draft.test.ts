import { describe, expect, it } from "vitest";
import {
  checkRepeat,
  repeatDetails,
  repeatDraftFrom,
  repeatSummary,
  sameRepeat,
} from "./repeat-draft";

const repeatRuleFrom = (...args: Parameters<typeof checkRepeat>) => checkRepeat(...args).rule;
const NY = "America/New_York";
const now = new Date("2026-12-22T03:30:00Z"); // still the 21st in New York
const base = { dueAt: null, existing: null, now, timeZone: NY, workDay: null };

describe("repeat drafts", () => {
  it("starts a new repeat on the work day, the deadline's day or today", () => {
    const draft = { interval: "1", preset: "weekly" as const };
    expect(repeatRuleFrom(draft, { ...base, workDay: "2027-01-04" })?.startsOn).toBe("2027-01-04");
    expect(repeatRuleFrom(draft, { ...base, dueAt: "2027-01-08T03:00:00Z" })?.startsOn).toBe(
      "2027-01-07",
    );
    expect(repeatRuleFrom(draft, base)).toMatchObject({
      basis: "calendar",
      frequency: "weekly",
      startsOn: "2026-12-21",
      timeZone: NY,
    });
    expect(repeatRuleFrom({ interval: "1", preset: "never" }, base)).toBeNull();
    expect(repeatRuleFrom({ interval: "0", preset: "daily" }, base)).toBeNull();
  });

  it("keeps an existing repeat's start, zone, end and skips when the preset changes", () => {
    const existing = repeatRuleFrom(
      { interval: "1", preset: "daily" },
      { ...base, workDay: "2026-12-01" },
    );
    const changed = repeatRuleFrom(
      { interval: "2", preset: "after-weeks" },
      {
        ...base,
        existing: existing && { ...existing, endsOn: "2027-06-01", skippedDates: ["2026-12-25"] },
        timeZone: "Asia/Tokyo",
      },
    );
    expect(changed).toMatchObject({
      basis: "completion",
      endsOn: "2027-06-01",
      frequency: "weekly",
      interval: 2,
      skippedDates: ["2026-12-25"],
      startsOn: "2026-12-01",
      timeZone: NY,
    });
  });

  it("shows a rule an agent set as Custom and keeps it, changing only the interval", () => {
    const custom = repeatRuleFrom({ interval: "1", preset: "weekly" }, base);
    const withDays = custom && { ...custom, weekdays: [1, 4] };
    expect(repeatDraftFrom(withDays)).toEqual({ interval: "1", preset: "custom" });
    expect(repeatDraftFrom(null)).toEqual({ interval: "1", preset: "never" });
    expect(
      repeatRuleFrom({ interval: "3", preset: "custom" }, { ...base, existing: withDays }),
    ).toMatchObject({ interval: 3, weekdays: [1, 4] });
    expect(
      repeatRuleFrom({ interval: "x", preset: "custom" }, { ...base, existing: withDays }),
    ).toBeNull();
  });

  it.each(["", "0", "1", "366", "367", "1.5", "1e2"])(
    "checks %s identically for presets and custom schedules",
    (interval) => {
      const weekly = repeatRuleFrom({ interval: "1", preset: "weekly" }, base);
      const existing = weekly && { ...weekly, weekdays: [1, 3, 5] };
      const valid = interval === "1" || interval === "366";
      for (const preset of ["custom", "daily"] as const) {
        const result = checkRepeat({ interval, preset }, { ...base, existing });
        expect(result.state).toBe(valid ? "valid" : "invalid");
        if (preset === "custom" && valid) expect(result.rule?.weekdays).toEqual([1, 3, 5]);
      }
    },
  );
  it("checks the interval and compares rules whatever their key order", () => {
    expect(checkRepeat({ interval: "", preset: "never" }, base).state).toBe("disabled");
    const rule = repeatRuleFrom({ interval: "1", preset: "daily" }, base);
    const reordered = rule && Object.fromEntries(Object.entries(rule).reverse());
    expect(sameRepeat(rule, reordered as typeof rule)).toBe(true);
    expect(sameRepeat(rule, null)).toBe(false);
    expect(sameRepeat(null, undefined)).toBe(true);
  });

  it("says what each repeat means for the day it starts", () => {
    expect(repeatDetails("2027-01-31")).toEqual({
      weekly: "Sundays",
      monthly: "Day 31",
      yearly: "January 31",
    });
  });

  it("summarizes the next dates, or says there are none", () => {
    const rule = repeatRuleFrom({ interval: "2", preset: "weekly" }, base);
    expect(rule && repeatSummary(rule, now)).toBe(
      "Every 2 weeks. Next: Mon, Dec 21; Mon, Jan 4; Mon, Jan 18.",
    );
    expect(
      rule && repeatSummary({ ...rule, endsOn: "2026-12-20", startsOn: "2026-12-01" }, now),
    ).toBe("Every 2 weeks. No more dates.");
  });
});
