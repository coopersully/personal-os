import { expect, it } from "vitest";
import { payDatesThrough, pendingBillCouldBeDue } from "./payday-read.js";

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

it("waits only for unconfirmed bills that could still leave checking", () => {
  const kinds = new Map([
    ["checking", "cash"],
    ["card", "debt"],
  ]);
  const due = (nextExpectedDate: string | null, cadence = "monthly", accountId = "checking") =>
    pendingBillCouldBeDue({ accountId, cadence, nextExpectedDate }, kinds, "2026-12-23");
  expect(due("2026-12-24")).toBe(true);
  expect(due("2026-12-02")).toBe(true);
  expect(due(null)).toBe(true);
  expect(due("2020-01-01", "irregular")).toBe(true);
  // A second missed date means the pattern ended.
  expect(due("2026-11-17")).toBe(true);
  expect(due("2026-11-16")).toBe(false);
  expect(due("2026-11-12", "biweekly")).toBe(false);
  // The card statement pays for it, not checking.
  expect(due("2026-12-24", "monthly", "card")).toBe(false);
});
