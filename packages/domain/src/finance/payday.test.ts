import {
  type FinancePaydayGoal,
  type FinancePaydayPay,
  financePaydaysInMonth,
  financePaydaysThrough,
  planFinancePayday,
} from "./payday.js";

const pay: FinancePaydayPay = {
  id: "job",
  amountCents: 200_000,
  cadence: "biweekly",
  payCalendarDays: null,
  nextDate: "2026-12-25",
};
const goal: FinancePaydayGoal = {
  id: "fund",
  name: "Emergency fund",
  targetCents: 1_000_000,
  currentCents: 100_000,
  deadline: null,
  priority: "medium",
  monthlyCents: 40_000,
  automatic: false,
  heldThisMonthCents: 0,
  openHeldCents: 0,
};
const plan = (
  goals: Partial<FinancePaydayGoal>[],
  rest: Partial<Parameters<typeof planFinancePayday>[0]> = {},
) =>
  planFinancePayday({
    receivedDate: "2026-12-11",
    payId: "job",
    pay: [pay],
    safeToSpendCents: 100_000,
    goals: goals.map((row) => ({ ...goal, ...row })),
    answered: new Set(),
    ...rest,
  });

describe("payday schedule", () => {
  it("counts each rhythm's paydays in a month, including three-paycheck months", () => {
    expect(financePaydaysInMonth(pay, "2026-12")).toBe(2);
    // January 8 and 22, then February 5.
    expect(financePaydaysInMonth(pay, "2027-01")).toBe(2);
    // July 9, 23 and then August 6; October has 1, 15 and 29.
    expect(financePaydaysInMonth(pay, "2027-10")).toBe(3);
    expect(financePaydaysInMonth({ ...pay, cadence: "weekly" }, "2026-12")).toBe(4);
    expect(financePaydaysInMonth({ ...pay, cadence: "monthly" }, "2026-12")).toBe(1);
    expect(financePaydaysInMonth({ ...pay, cadence: "semimonthly" }, "2026-12")).toBe(2);
    expect(financePaydaysInMonth({ ...pay, cadence: "irregular" }, "2026-12")).toBeNull();
  });

  it("counts paydays through a deadline without guessing an irregular rhythm", () => {
    expect(financePaydaysThrough(pay, "2027-01-22")).toBe(3);
    expect(financePaydaysThrough(pay, "2026-12-24")).toBe(0);
    expect(financePaydaysThrough({ ...pay, cadence: "irregular" }, "2027-01-22")).toBeNull();
    expect(financePaydaysThrough({ ...pay, cadence: "weekly" }, "2099-01-01")).toBeNull();
  });
});

describe("payday questions", () => {
  it("splits the budget's monthly amount across the month's paychecks", () => {
    expect(plan([{}])).toEqual([
      {
        goalId: "fund",
        goalName: "Emergency fund",
        amountCents: 20_000,
        plannedCents: 20_000,
        basis: "budget",
      },
    ]);
    // A second earner's two larger checks carry their own share.
    const partner = { ...pay, id: "partner", amountCents: 600_000 };
    expect(plan([{}], { pay: [pay, partner] })[0]?.amountCents).toBe(5_000);
  });

  it("never asks past the month's budget or the goal's target", () => {
    expect(plan([{ heldThisMonthCents: 25_000 }])[0]?.amountCents).toBe(15_000);
    expect(plan([{ heldThisMonthCents: 40_000 }])).toEqual([]);
    expect(plan([{ currentCents: 990_000, openHeldCents: 5_000 }])[0]?.amountCents).toBe(5_000);
    expect(plan([{ currentCents: 1_000_000 }])).toEqual([]);
  });

  it("uses the deadline only when the budget doesn't mention the goal", () => {
    const later = { monthlyCents: null, deadline: "2027-01-22" };
    // This paycheck and three more.
    expect(plan([later], { safeToSpendCents: 1_000_000 })[0]).toMatchObject({
      amountCents: 225_000,
      basis: "deadline",
    });
    expect(plan([{ monthlyCents: null }])).toEqual([]);
    expect(plan([{ monthlyCents: null, deadline: "2026-12-01" }])).toEqual([]);
    expect(plan([{ monthlyCents: 0, deadline: "2027-01-22" }])).toEqual([]);
  });

  it("gives important goals the room first and says when an amount was cut", () => {
    const rows = plan(
      [
        { id: "trip", name: "Trip", priority: "low" },
        { id: "car", name: "Car", priority: "high" },
        { id: "fund" },
        { id: "auto", automatic: true, priority: "high" },
      ],
      { safeToSpendCents: 30_050 },
    );
    expect(rows.map((row) => [row.goalId, row.amountCents, row.plannedCents])).toEqual([
      ["car", 20_000, 20_000],
      ["fund", 10_050, 20_000],
    ]);
    expect(plan([{}], { safeToSpendCents: -5 })).toEqual([]);
  });

  it("asks nothing it can't work out or that was already answered", () => {
    expect(plan([{}], { answered: new Set(["fund"]) })).toEqual([]);
    expect(plan([{}], { payId: "gone" })).toEqual([]);
    expect(plan([{}], { pay: [{ ...pay, cadence: "irregular" }] })).toEqual([]);
    expect(
      plan([{ monthlyCents: null, deadline: "2027-01-22" }], {
        pay: [pay, { ...pay, id: "gig", cadence: "irregular" }],
      }),
    ).toEqual([]);
  });
});
