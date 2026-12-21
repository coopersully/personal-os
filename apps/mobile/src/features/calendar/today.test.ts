import type { CalendarToday } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  dayNotes,
  durationLabel,
  freeTimeCaveats,
  hasCompleteAvailability,
  mustDoSummary,
  startsInLabel,
} from "./today";

const freeTime = (values: Partial<CalendarToday["freeTime"]>) =>
  ({
    freeTime: {
      coverage: { complete: true, reasons: [] },
      blocks: [],
      othersCalendars: [],
      unexpandedRepeatingEvents: 0,
      ...values,
    },
  }) as unknown as CalendarToday;

describe("today labels", () => {
  it("reads lengths in hours and minutes", () => {
    expect(durationLabel(45)).toBe("45 min");
    expect(durationLabel(120)).toBe("2 hr");
    expect(durationLabel(95)).toBe("1 hr 35 min");
  });

  it("counts down to a start and never goes negative", () => {
    const now = new Date("2026-12-09T15:00:00.000Z");
    expect(startsInLabel("2026-12-09T15:00:20.000Z", now)).toBe("In 1 min");
    expect(startsInLabel("2026-12-09T17:05:00.000Z", now)).toBe("In 2 hr 5 min");
    expect(startsInLabel("2026-12-09T14:59:00.000Z", now)).toBe("Starting now");
  });

  it("says what free time leaves out, and nothing when it sees everything", () => {
    expect(freeTimeCaveats(freeTime({}))).toEqual([]);
    expect(
      freeTimeCaveats(
        freeTime({
          othersCalendars: [{ id: "a", name: "Sam" }],
          unexpandedRepeatingEvents: 1,
        }),
      ),
    ).toEqual(["Sam belongs to someone else and doesn’t reduce free time."]);
    expect(
      freeTimeCaveats(
        freeTime({
          othersCalendars: [
            { id: "a", name: "Sam" },
            { id: "b", name: "Holidays" },
          ],
        }),
      ),
    ).toEqual(["2 calendars belong to other people and don’t reduce free time."]);
  });
});

describe("day checks", () => {
  const mustDos = (values: Partial<CalendarToday["checks"]["mustDos"]>) => ({
    included: true,
    tasks: [],
    estimatedMinutes: 0,
    unestimated: 0,
    freeMinutes: 0,
    ...values,
  });
  const task = { id: "t", title: "T", dueAt: "2026-12-09T20:00:00.000Z", estimateMinutes: null };

  it("sums must-dos against free time, or counts them when none has an estimate", () => {
    expect(mustDoSummary(mustDos({}))).toBeNull();
    expect(mustDoSummary(mustDos({ tasks: [task], estimatedMinutes: 90, freeMinutes: 60 }))).toBe(
      "1 hr 30 min of must-dos · 1 hr free",
    );
    expect(mustDoSummary(mustDos({ tasks: [task, task] }))).toBe("2 must-dos · No free time left");
    expect(mustDoSummary(mustDos({ tasks: [task], freeMinutes: 30 }))).toBe(
      "1 must-do · 30 min free",
    );
  });

  it("leaves out an overload that has already ended", () => {
    const now = new Date("2026-12-09T22:00:00.000Z");
    expect(
      dayNotes(
        {
          meals: [],
          overload: {
            startsAt: "2026-12-09T14:00:00.000Z",
            endsAt: "2026-12-09T18:00:00.000Z",
            minutes: 240,
          },
          mustDos: mustDos({}),
        },
        "America/New_York",
        now,
      ),
    ).toEqual([]);
  });
});

it("withholds capacity conclusions for stale, incomplete and legacy coverage", () => {
  for (const coverage of [
    undefined,
    { complete: false, reasons: ["stale"] as const },
    { complete: false, reasons: ["disconnected"] as const },
  ]) {
    const today = freeTime({ coverage: coverage as CalendarToday["freeTime"]["coverage"] });
    expect(hasCompleteAvailability(today)).toBe(false);
    expect(freeTimeCaveats(today)).toHaveLength(1);
  }
  expect(hasCompleteAvailability(freeTime({}))).toBe(true);
  expect(hasCompleteAvailability(freeTime({ unexpandedRepeatingEvents: 1 }))).toBe(true);
});
