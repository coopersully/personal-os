import { describe, expect, it } from "vitest";
import { goalMeasureProgress, goalMeasureSchema } from "./goals.js";

const progress = (current: number, target: number, baseline = 0) =>
  goalMeasureProgress(goalMeasureSchema.parse({ baseline, current, target }));

describe("goal progress", () => {
  it("shows the exact whole percent, not one below it", () => {
    for (let current = 0; current <= 100; current += 1) {
      expect(progress(current, 100)).toBe(current);
      expect(progress(current / 100, 1)).toBe(current);
      expect(progress(100 - current, 0, 100)).toBe(current);
    }
    expect(progress(58, 200)).toBe(29);
    expect(progress(1, 3)).toBe(33);
  });

  it("stays between the start and the target, and only the target reads as done", () => {
    expect(progress(-5, 100)).toBe(0);
    expect(progress(150, 100)).toBe(100);
    expect(progress(999_999_999, 1_000_000_000)).toBe(99);
    expect(progress(0.3, 0.3, 0.1)).toBe(100);
  });
});
