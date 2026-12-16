import { expect, it } from "vitest";
import { carrySchedule, scheduleTermsRevision } from "./schedule-revision.js";

const pay = {
  revision: 3,
  scheduleCarry: { from: 2, through: 3 },
  status: "active",
  accountId: "a",
  cadence: "biweekly",
  expectedAmount: 300000,
  lastObservedDate: "2026-05-01",
  nextExpectedDate: "2026-05-15",
};
it("keeps a matched observation on its existing schedule without permitting date edits or missed cycles", () => {
  const observed = { lastObservedDate: "2026-05-14", nextExpectedDate: "2026-05-29" };
  expect(carrySchedule(pay, observed, true)).toEqual({ from: 2, through: 4 });
  expect(carrySchedule(pay, observed)).toBeNull();
  for (const change of [
    { status: "paused" },
    { expectedAmount: 400000 },
    { accountId: "b" },
    { cadence: "weekly" },
    { lastObservedDate: "2026-05-20" },
    { nextExpectedDate: "2026-06-12" },
  ]) {
    expect(carrySchedule(pay, { ...observed, ...change }, true)).toBeNull();
  }
  expect(scheduleTermsRevision({ ...pay, revision: 4 })).toBe(4);
});
