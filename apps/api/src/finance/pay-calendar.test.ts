import { nextPayCalendarDate } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { payCadenceFromDates } from "./cashflow.js";
import { resolvePayrollLinks } from "./payroll-links.js";
import { observedPayAdvance, relearnedPaySchedule } from "./schedule-revision.js";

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
  it("keeps paydays that a weekend or one holiday moved", () => {
    // The 15th and the last day, paid on the Friday before a weekend.
    const moved = ["2026-10-15", "2026-10-30", "2026-11-13", "2026-11-30", "2026-12-15"];
    expect(payCadenceFromDates(moved)).toMatchObject({
      cadence: "semimonthly",
      regular: true,
      days: [15, 31],
      next: "2026-12-31",
    });
    // The last deposit came early, so the next payday follows the 15th and not the 13th.
    expect(payCadenceFromDates(["2026-09-30", ...moved.slice(0, 3)])).toMatchObject({
      days: [15, 31],
      next: "2026-11-30",
    });
    // The 1st paid on the last weekday of the month before.
    expect(
      payCadenceFromDates(["2026-07-01", "2026-07-15", "2026-07-31", "2026-08-14", "2026-09-01"]),
    ).toMatchObject({ cadence: "semimonthly", days: [1, 15], next: "2026-09-15" });
    // Paid on the Monday after instead.
    expect(
      payCadenceFromDates(["2026-10-01", "2026-10-15", "2026-11-02", "2026-11-16", "2026-12-01"]),
    ).toMatchObject({ cadence: "semimonthly", days: [1, 15] });
  });
  it("keeps two-week and weekly pay on its weekday when a holiday moved the last deposit", () => {
    // Friday December 25 is a bank holiday, so that pay came on Thursday the 24th.
    expect(
      payCadenceFromDates(["2026-11-13", "2026-11-27", "2026-12-11", "2026-12-24"]),
    ).toMatchObject({ cadence: "biweekly", next: "2027-01-08" });
    expect(
      payCadenceFromDates(["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-24"]),
    ).toMatchObject({ cadence: "weekly", next: "2027-01-01" });
    // Two deposits on the new day are a change, not a holiday.
    expect(
      payCadenceFromDates(["2026-11-13", "2026-11-27", "2026-12-10", "2026-12-24"]),
    ).toMatchObject({ cadence: "biweekly", next: null });
  });
  it("keeps monthly pay on its day when a weekend moved the last deposit", () => {
    // November 15 is a Sunday, so that pay came on Friday the 13th.
    const learned = payCadenceFromDates(["2026-08-14", "2026-09-15", "2026-10-15", "2026-11-13"]);
    expect(learned).toMatchObject({ cadence: "monthly", days: [15], next: "2026-12-15" });
    // Once confirmed, December's deposit moves it on to January.
    expect(
      observedPayAdvance(
        {
          ...source,
          cadence: "monthly",
          lastObservedDate: "2026-11-13",
          nextExpectedDate: (learned as { next: string }).next,
          payCalendarDays: [15],
        },
        [pay("2026-12-15")],
      ),
    ).toMatchObject({ state: "advanced", values: { nextExpectedDate: "2027-01-15" } });
    // Due on the 1st: August 1 is a Saturday and November 1 a Sunday, so both came in early.
    expect(
      payCadenceFromDates(["2026-07-01", "2026-07-31", "2026-09-01", "2026-10-01", "2026-10-30"]),
    ).toMatchObject({ cadence: "monthly", days: [1], next: "2026-12-01" });
    // The last weekday of the month, ending on February 26.
    expect(
      payCadenceFromDates(["2026-11-30", "2026-12-31", "2027-01-29", "2027-02-26"]),
    ).toMatchObject({ cadence: "monthly", days: [31], next: "2027-03-31" });
    // A deposit on its own day still points at the same day next month.
    expect(payCadenceFromDates(["2026-08-25", "2026-09-25", "2026-10-25"])).toMatchObject({
      days: [25],
      next: "2026-11-25",
    });
  });
  it("keeps a two-week schedule when a holiday moves one deposit", () => {
    expect(
      payCadenceFromDates(["2026-10-09", "2026-10-23", "2026-11-06", "2026-11-19", "2026-12-04"]),
    ).toMatchObject({ cadence: "biweekly", days: null });
    // Weekdays that keep moving are not a calendar schedule.
    expect(
      payCadenceFromDates(["2026-09-02", "2026-09-17", "2026-10-07", "2026-10-20", "2026-11-04"]),
    ).toMatchObject({ cadence: "biweekly", regular: false });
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
    // A one-cent or tax-sized change is the same paycheck. A half-size deposit is not.
    for (const amount of [199999, 200001, 190000])
      expect(observedPayAdvance(source, [{ ...pay("2026-01-16"), amount }])).toMatchObject({
        state: "advanced",
        values: { nextExpectedDate: "2026-01-30" },
      });
    expect(observedPayAdvance({ ...source, sourceCurrencyCode: null }, history)).toBeNull();
    expect(observedPayAdvance(source, [{ ...pay("2026-01-16"), currencyCode: "EUR" }])).toBeNull();
    expect(observedPayAdvance(source, [{ ...pay("2026-01-16"), amount: 50000 }])).toBeNull();
    // Small pay gets the same 8%, not a fixed few dollars.
    const small = { ...source, expectedAmount: 1000 };
    expect(observedPayAdvance(small, [{ ...pay("2026-01-16"), amount: 500 }])).toBeNull();
    expect(observedPayAdvance(small, [{ ...pay("2026-01-16"), amount: 950 }])).toMatchObject({
      state: "advanced",
    });
  });
  it("takes a monthly paycheck up to a week off, and other pay only within three days", () => {
    const monthly = { ...source, cadence: "monthly", payCalendarDays: [16] };
    expect(observedPayAdvance(monthly, [pay("2026-01-22")])).toMatchObject({
      values: { nextExpectedDate: "2026-02-16", lastObservedDate: "2026-01-22" },
    });
    expect(observedPayAdvance(monthly, [pay("2026-01-24")])).toBeNull();
    expect(observedPayAdvance(source, [pay("2026-01-22")])).toBeNull();
  });
  // Paid two business days before the 15th and the last day, with weekends moving most of them.
  const early = [
    "2025-07-11",
    "2025-07-29",
    "2025-08-13",
    "2025-08-27",
    "2025-09-11",
    "2025-09-26",
  ];
  it("finds twice-a-month pay that comes a few business days early", () => {
    expect(payCadenceFromDates(early)).toMatchObject({
      cadence: "semimonthly",
      regular: true,
      days: [11, 27],
      next: "2025-10-11",
    });
    // February 28 is a Sunday, so that pay comes on Wednesday the 24th.
    const twice = {
      ...source,
      cadence: "semimonthly",
      payCalendarDays: [13, 28],
      lastObservedDate: "2027-02-10",
      nextExpectedDate: "2027-02-28",
    };
    expect(observedPayAdvance(twice, [pay("2027-02-24")])).toMatchObject({
      values: { nextExpectedDate: "2027-03-13" },
    });
  });
  it("corrects a confirmed schedule once steady pay shows it was wrong", () => {
    const confirmed = {
      ...source,
      lastObservedDate: "2025-09-11",
      nextExpectedDate: "2025-09-22",
    };
    const history = early.map(pay);
    expect(relearnedPaySchedule(confirmed, history, "2025-09-27")).toMatchObject({
      receipt: { transactionDate: "2025-09-26" },
      values: {
        cadence: "semimonthly",
        payCalendarDays: [11, 27],
        nextExpectedDate: "2025-10-11",
        lastObservedDate: "2025-09-26",
        scheduleCarry: null,
      },
    });
    // The deposit may still come, or the confirmed payday is still ahead.
    expect(relearnedPaySchedule(confirmed, history, "2025-09-25")).toBeNull();
    expect(
      relearnedPaySchedule({ ...confirmed, nextExpectedDate: "2025-10-06" }, history, "2025-09-27"),
    ).toBeNull();
    // Nothing new came in, a deposit is another size, or the pay is paused.
    expect(relearnedPaySchedule(confirmed, history.slice(0, 5), "2025-09-27")).toBeNull();
    expect(
      relearnedPaySchedule(
        confirmed,
        [...history.slice(0, 5), { ...pay("2025-09-26"), amount: 90000 }],
        "2025-09-27",
      ),
    ).toBeNull();
    expect(
      relearnedPaySchedule({ ...confirmed, status: "paused" }, history, "2025-09-27"),
    ).toBeNull();
    // Dates with no rhythm stay with the person, and so does pay that stopped long ago.
    expect(
      relearnedPaySchedule(
        confirmed,
        ["2025-07-02", "2025-07-17", "2025-08-07", "2025-08-20", "2025-09-20"].map(pay),
        "2025-09-27",
      ),
    ).toBeNull();
    expect(relearnedPaySchedule(confirmed, history, "2025-11-20")).toBeNull();
  });
  it("checks split pay against the corrected frequency", () => {
    const leg = (id: string, payrollTransition: object | null) => ({
      ...source,
      id,
      accountId: `account-${id}`,
      nextExpectedDate: "2026-12-15",
      payrollTransition,
    });
    const legs = [
      leg("main", null),
      leg("rest", { kind: "split_deposit", previousId: "main", currentId: "rest" }),
    ] as unknown as Parameters<typeof resolvePayrollLinks>[0];
    const correct = (...ids: string[]) =>
      resolvePayrollLinks(
        legs,
        { pay: ids.map((id) => ({ id, revision: 5, keep: true, semimonthlyDays: [15, 31] })) },
        "2026-12-06",
      );
    expect(() => correct("rest")).toThrow("same payday and frequency");
    expect(correct("main", "rest").get("rest")?.payrollJobId).toBe("main");
  });
});
