import { describe, expect, it } from "vitest";
import { progressFixture } from "./progress-fixture";
import { mainMeasure, progressBars, recordPeriods, standing } from "./shapes";

const canvas = { width: 393, inset: 20, gap: 8, room: 140 };
const { tasks, mail, calendar, finances, notes } = progressFixture;

describe("what a Progress page draws", () => {
  it("draws finished tasks in front of added ones, without a usual line", () => {
    const { bars, line } = progressBars(tasks, canvas);
    expect(line).toBeNull();
    expect(bars).toHaveLength(8);
    expect(bars.at(-1)).toMatchObject({ period: "2026-12-21", slipping: true });
    expect(bars.at(-1)?.behind).toBeGreaterThan(bars.at(-1)?.height ?? 0);
    expect(bars[0]?.slipping).toBe(false);
  });
  it("draws the others against a line at their usual", () => {
    const { bars, line } = progressBars(mail, canvas);
    expect(line).toBeGreaterThan(0);
    expect(bars.every(({ behind }) => behind === null)).toBe(true);
  });
  it("leaves a gap for a week nothing is known about", () => {
    expect(progressBars(notes, canvas).bars.filter(({ height }) => height === null)).toHaveLength(
      3,
    );
  });
  it("hangs a month that lost money below the floor, and leaves the others on it", () => {
    const kept = finances.measures.map((measure) =>
      measure.key === "kept"
        ? { ...measure, usual: 50_000, values: [50_000, 0, null, -50_000] }
        : measure,
    );
    const { bars, line, floor } = progressBars({ ...finances, measures: kept }, canvas);
    expect(floor).toBe(70);
    expect(line).toBe(140);
    expect(bars.map(({ height, below }) => [height, below])).toEqual([
      [70, false],
      [5, false],
      [null, false],
      [70, true],
    ]);
    expect(progressBars(mail, canvas).floor).toBeCloseTo(0);
  });
  it("gives the drawing to a number that is behind", () => {
    const clashes = calendar.measures.map((measure) =>
      measure.key === "clashes" ? { ...measure, state: "behind" as const } : measure,
    );
    expect(mainMeasure(calendar)?.key).toBe("evenings_free");
    expect(mainMeasure({ ...calendar, measures: clashes })?.key).toBe("clashes");
    expect(mainMeasure({ ...calendar, measures: [] })).toBeNull();
    expect(progressBars({ ...calendar, measures: [] }, canvas).bars).toEqual([]);
  });
  it("stands each workspace on the side of the line its page says", () => {
    expect(standing(tasks)).toBeLessThan(0.94);
    expect(standing(mail)).toBeCloseTo(1, 1);
    expect(standing(finances)).toBeGreaterThan(1.1);
    expect(standing(notes)).toBeNull();
    expect(standing({ ...calendar, measures: [] })).toBe(1);
  });
  it("counts three weeks behind a number, and one for a running count", () => {
    const find = (key: string) => tasks.measures.find((measure) => measure.key === key);
    expect(recordPeriods(tasks, find("finished") as never)).toHaveLength(3);
    expect(recordPeriods(tasks, find("old_open") as never)).toEqual([
      { period: "2026-12-21", value: 24 },
    ]);
  });
});
