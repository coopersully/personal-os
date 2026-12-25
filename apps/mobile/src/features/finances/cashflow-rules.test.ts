import { expect, it } from "vitest";
import { monthCount } from "./cashflow-rules";

it("says one month in the singular, and any other count in the plural", () => {
  expect([0, 0.8, 1, 1.5, 14].map(monthCount)).toEqual([
    "0 months",
    "0.8 months",
    "1 month",
    "1.5 months",
    "14 months",
  ]);
});
