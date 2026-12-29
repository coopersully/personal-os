import { expect, it } from "vitest";
import { laneLabel } from "./lane-label.web";

it("uses measured width and complete lines, retaining a whole start when a range won't fit", () => {
  const range = "10:30 AM – 12:00 PM",
    start = "10:30 AM";
  const budget = (height: number, width: number) =>
    laneLabel(height, width, range, start, (label) => (label === range ? 115 : 56));
  expect(budget(46, 115)).toEqual({ time: range, titleLines: 1 });
  expect(budget(46, 114)).toEqual({ time: start, titleLines: 1 });
  expect(budget(46, 55)).toEqual({ time: null, titleLines: 2 });
  expect(budget(22, 115)).toEqual({ time: null, titleLines: 1 });
});
