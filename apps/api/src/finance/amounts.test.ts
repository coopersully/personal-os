import { expect, it } from "vitest";
import { decimalToCents } from "./amounts.js";

it.each([
  [1.005, 101],
  [-1.005, -100],
  [0.004, 0],
  [-0.004, -0],
])("preserves Finance rounding for %s", (decimal, expected) => {
  expect(decimalToCents(decimal)).toBe(expected);
});
