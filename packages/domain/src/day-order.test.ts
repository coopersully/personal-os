import { describe, expect, it } from "vitest";
import { dayBand, dayClock, orderDay, sameDayRank, scheduleActBy } from "./day-order.js";
import type { TodayGlanceItem } from "./today-glance.js";

const now = new Date("2026-12-18T13:10:00Z"); // 8:10 in New York
const dayEnd = "2026-12-19T05:00:00Z";
type Row = Pick<TodayGlanceItem, "id" | "at" | "urgency" | "actBy">;
const row = (id: string, urgency: Row["urgency"], at: string | null, actBy?: string): Row => ({
  id,
  urgency,
  at,
  ...(actBy ? { actBy } : {}),
});
const clock = dayClock(now, dayEnd, null);
const ids = (rows: Row[]) => orderDay(rows, clock).map(({ id }) => id);

describe("the assisted day order", () => {
  it("ranks consequence across workspaces, whatever order the rows were fetched in", () => {
    const morning = [
      row("purchases", "decision", null),
      row("mail", "due_today", "2026-12-16T09:00:00Z"),
      row("pickup", "decision", "2026-12-18T22:00:00Z", "2026-12-18T22:00:00Z"),
      row("application", "timed_today", "2026-12-18T17:00:00Z"),
      row("rent", "overdue", "2026-12-17T17:00:00Z"),
      row("lease", "due_today", "2026-12-18T09:00:00Z", "2026-12-18T14:00:00Z"),
      row("clash", "decision", "2026-12-18T20:00:00Z", "2026-12-18T13:30:00Z"),
    ];
    const expected = ["clash", "lease", "rent", "application", "pickup", "mail", "purchases"];
    expect(ids(morning)).toEqual(expected);
    expect(ids([...morning].reverse())).toEqual(expected);
  });

  it("extends the closing window past an event that takes the next chance away", () => {
    const item = row("bill", "decision", null, "2026-12-18T17:00:00Z");
    expect(dayBand(item, clock)).toBe("today");
    const flight = { startsAt: "2026-12-18T15:00:00Z", endsAt: "2026-12-18T18:00:00Z" };
    expect(dayBand(item, dayClock(now, dayEnd, flight))).toBe("closing");
    const later = { startsAt: "2026-12-18T16:00:00Z", endsAt: "2026-12-18T18:00:00Z" };
    expect(dayBand(item, dayClock(now, dayEnd, later))).toBe("today");
  });

  it("treats a missed cutoff as gone and tomorrow's as a review", () => {
    expect(dayBand(row("gone", "decision", null, "2026-12-18T13:00:00Z"), clock)).toBe("review");
    expect(dayBand(row("next", "decision", null, "2026-12-19T05:00:00Z"), clock)).toBe("review");
    expect(dayBand(row("late", "due_today", null, "2026-12-18T13:00:00Z"), clock)).toBe("today");
    expect(ids([row("undated", "decision", null), row("next", "decision", null, dayEnd)])).toEqual([
      "next",
      "undated",
    ]);
  });

  it("lets a coordinator swap only rows with the same evidence", () => {
    const at = "2026-12-18T17:00:00Z";
    const noon = row("noon", "timed_today", at);
    expect(sameDayRank(noon, row("also", "timed_today", at), clock)).toBe(true);
    expect(sameDayRank(noon, row("one", "timed_today", "2026-12-18T18:00:00Z"), clock)).toBe(false);
    expect(sameDayRank(noon, row("choice", "decision", null, at), clock)).toBe(false);
    const overdue = (id: string, day: number) => row(id, "overdue", `2026-12-${day}T09:00:00Z`);
    expect(sameDayRank(overdue("a", 15), overdue("b", 16), clock)).toBe(true);
    expect(
      sameDayRank(
        row("closing", "decision", null, "2026-12-18T13:30:00Z"),
        row("review", "decision", null),
        clock,
      ),
    ).toBe(false);
  });
});

it("closes a schedule choice at the first moment that still matters", () => {
  const scheduledAt = "2026-12-18T20:00:00Z";
  const by = (previousAt: string | null) => scheduleActBy({ scheduledAt, previousAt }, now);
  expect(by(null)).toBe(scheduledAt);
  expect(by("2026-12-18T13:30:00Z")).toBe("2026-12-18T13:30:00Z");
  expect(by("2026-12-18T13:00:00Z")).toBe(scheduledAt);
  expect(by("2026-12-18T21:00:00Z")).toBe(scheduledAt);
});
