import type { CalendarToday } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { durationLabel, freeTimeCaveats, startsInLabel } from "./today";

const freeTime = (values: Partial<CalendarToday["freeTime"]>) =>
  ({
    freeTime: {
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
    ).toEqual([
      "Sam belongs to someone else and doesn’t reduce free time.",
      "One repeating event couldn’t be read, so free time may be shorter.",
    ]);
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
