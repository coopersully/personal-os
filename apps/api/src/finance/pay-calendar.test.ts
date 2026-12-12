import { nextPayCalendarDate } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { payCadenceFromDates } from "../finance-cashflow.js";
import { observedPayAdvance } from "./schedule-revision.js";

const source = {
  id: "source",
  accountId: "account",
  expectedAmount: 200000,
  sourceCurrencyCode: "USD",
  revision: 5,
  scheduleCarry: { from: 2, through: 5 },
  status: "active",
  lastObservedDate: "2026-01-02",
  nextExpectedDate: "2026-01-16",
  cadence: "biweekly",
};
const pay = (transactionDate: string) => ({ amount: 200000, currencyCode: "USD", transactionDate });
describe("reviewed payroll calendar", () => {
  it("separates calendar pay from a fourteen-day schedule", () => {
    expect(
      payCadenceFromDates(["2026-01-01", "2026-01-15", "2026-02-01", "2026-02-15"]),
    ).toMatchObject({ cadence: "semimonthly", days: [1, 15] });
    expect(
      payCadenceFromDates(["2026-01-15", "2026-01-31", "2026-02-15", "2026-02-28"]),
    ).toMatchObject({ cadence: "semimonthly", days: [15, 31] });
    expect(
      payCadenceFromDates(["2026-01-02", "2026-01-16", "2026-01-30", "2026-02-13"]),
    ).toMatchObject({ cadence: "biweekly" });
    expect(nextPayCalendarDate("2026-02-28", "monthly", [31])).toBe("2026-03-31");
    expect(nextPayCalendarDate("2026-02-15", "semimonthly", null)).toBeNull();
  });
  it("advances successive observations once, without treating an extra or later payment as a missing one", () => {
    const history = [pay("2026-01-16"), pay("2026-01-29"), pay("2026-02-27")];
    const result = observedPayAdvance(source, history);
    expect(result?.values).toMatchObject({
      nextExpectedDate: "2026-02-13",
      lastObservedDate: "2026-01-29",
      scheduleCarry: { from: 2, through: 6 },
    });
    expect(observedPayAdvance({ ...source, ...result?.values }, history)).toBeNull();
    expect(observedPayAdvance(source, [...history, pay("2026-01-16")])).toMatchObject({
      state: "ambiguous",
    });
    expect(observedPayAdvance({ ...source, sourceCurrencyCode: null }, history)).toBeNull();
    expect(observedPayAdvance(source, [{ ...pay("2026-01-16"), currencyCode: "EUR" }])).toBeNull();
    expect(observedPayAdvance(source, [{ ...pay("2026-01-16"), amount: 50000 }])).toBeNull();
  });
});
