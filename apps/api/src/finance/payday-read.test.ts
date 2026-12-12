import { expect, it } from "vitest";
import { payDatesThrough } from "./payday-read.js";

it("counts each earlier payday up to and including a later selected paycheck", () => {
  expect(payDatesThrough("2027-01-03", "weekly", null, "2027-01-24")).toEqual([
    "2027-01-03",
    "2027-01-10",
    "2027-01-17",
    "2027-01-24",
  ]);
  expect(payDatesThrough("2027-01-31", "monthly", null, "2027-03-31")).toEqual([
    "2027-01-31",
    "2027-02-28",
    "2027-03-31",
  ]);
  expect(payDatesThrough("2027-02-16", "semimonthly", [16, 31], "2027-03-17")).toEqual([
    "2027-02-16",
    "2027-02-28",
    "2027-03-16",
  ]);
  expect(payDatesThrough("2027-01-03", "semimonthly", null, "2027-01-24")).toBeNull();
});
