import type {
  FinanceGlance,
  FinanceIncomeStream,
  FinanceRecurringObligation,
  FinanceRecurringOccurrence,
} from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  buildRunway,
  incomeBeforePayday,
  overviewWords,
  type RunwayBill,
  runwayBills,
  runwayShape,
  runwayWords,
} from "./runway";

const range = { today: "2026-12-22", until: "2026-12-31" };
const bill = (name: string, date: string, cents: number): RunwayBill => ({ name, date, cents });
const three = [
  bill("Electric", "2026-12-24", 8_400),
  bill("Phone", "2026-12-26", 6_500),
  bill("Insurance", "2026-12-28", 17_400),
];
const run = (leftCents: number, bills: readonly RunwayBill[] = three) => {
  const value = buildRunway({ leftCents, currency: "USD", bills, ...range });
  if (!value) throw new Error("No runway");
  return value;
};
const occurrence = (values: Partial<FinanceRecurringOccurrence>) =>
  ({
    source: { kind: "obligation", id: "electric" },
    displayName: "Electric",
    localDate: "2026-12-24",
    inCurrentSchedule: true,
    remainingExpectedCents: 8_400,
    ...values,
  }) as FinanceRecurringOccurrence;

it("takes only unpaid bills due by payday, and repeats the ones without a saved schedule", () => {
  const obligation = {
    id: "gym",
    status: "active",
    displayName: "Gym",
    cadence: "weekly",
    nextExpectedDate: "2026-12-24",
    expectedAmount: 12.5,
  } as FinanceRecurringObligation;
  const bills = runwayBills(
    {
      occurrences: [
        occurrence({ displayName: "Water", localDate: "2026-12-31" }),
        occurrence({}),
        occurrence({ localDate: "2027-01-01" }),
        occurrence({ localDate: "2026-12-21" }),
        occurrence({ remainingExpectedCents: 0 }),
        occurrence({ inCurrentSchedule: false }),
        occurrence({ source: { kind: "income", id: "pay" } }),
      ],
      unavailableSources: [
        { source: { kind: "obligation", id: "gym" }, reason: "unconfirmed_schedule" },
        { source: { kind: "obligation", id: "odd" }, reason: "irregular_cadence" },
        { source: { kind: "income", id: "pay" }, reason: "unconfirmed_schedule" },
      ],
    },
    [
      obligation,
      { ...obligation, id: "odd", displayName: "Odd" },
      { ...obligation, status: "paused" },
    ],
    range,
  );
  expect(bills).toEqual([
    bill("Electric", "2026-12-24", 8_400),
    bill("Gym", "2026-12-24", 1_250),
    bill("Gym", "2026-12-31", 1_250),
    bill("Water", "2026-12-31", 8_400),
  ]);
  expect(runwayBills({ occurrences: [], unavailableSources: [] }, undefined, range)).toEqual([]);
});

it("ends at the server's left-to-spend and steps down by each day's bills", () => {
  const runway = run(162_500, [...three, bill("A very long insurance name", "2026-12-28", 100)]);
  expect(runway).toMatchObject({ days: 9, startCents: 194_900, endCents: 162_500 });
  expect(runway.stops).toEqual([
    { day: 2, cents: 186_500, billCents: 8_400, label: "Electric $84" },
    { day: 4, cents: 180_000, billCents: 6_500, label: "Phone $65" },
    { day: 6, cents: 162_500, billCents: 17_500, label: "2 bills $175" },
  ]);
  expect(run(0, [bill("A very long insurance name", "2026-12-28", 100)]).stops[0]?.label).toBe(
    "A very long insur… $1",
  );
  expect(
    buildRunway({
      leftCents: 1,
      currency: "USD",
      bills: [],
      today: range.until,
      until: range.until,
    }),
  ).toBeNull();
});

const many = Array.from({ length: 28 }, (_, index) =>
  bill(`Bill ${index}`, `2026-12-${22 + (index % 10)}`, 1_000 * (index + 1)),
);
it.each([
  ["three bills", 162_500, three],
  ["no bills", 5_000, []],
  ["nothing at all", 0, []],
  ["one large bill", 4_000, [bill("Rent", "2026-12-23", 280_000)]],
  ["a bill today and on payday", 100, [bill("A", range.today, 500), bill("B", range.until, 500)]],
  ["a full calendar", 30_000, many],
  ["a very large amount", 98_765_432_100, three],
  ["short by payday", -12_100, three],
  ["below the line all along", -900_000, three],
])("keeps every shape and label inside the drawing with %s", (_name, left, bills) => {
  const shape = runwayShape(run(left, bills));
  expect(shape.line).not.toMatch(/NaN|Infinity/);
  expect(!!shape.keep).toBe(left < 0);
  let x = shape.start.x;
  let y = shape.start.y;
  for (const dot of shape.dots) {
    expect(dot.x).toBeGreaterThan(x);
    expect(dot.y).toBeGreaterThanOrEqual(y);
    ({ x, y } = dot);
  }
  expect(x).toBeLessThan(shape.sun.x);
  // Above the ground means money is left; the page covers the bottom 26 points.
  if (shape.keep) expect(y).toBeGreaterThan(shape.keep.line);
  // The hill never reaches under the ground, where the sun is.
  expect(y).toBeLessThanOrEqual(shape.sun.y);
  expect(y).toBeLessThan(184);
  expect(shape.labels.length).toBeLessThanOrEqual(3);
  const boxes = [
    ...shape.labels,
    ...(shape.keep ? [{ ...shape.keep, x: 372 - shape.keep.text.length * 6.5 }] : []),
    { ...shape.payday, x: 372 - shape.payday.text.length * 6.5 },
  ].map((label) => ({ left: label.x, right: label.x + label.text.length * 6.5, y: label.y }));
  for (const [index, box] of boxes.entries()) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(12);
    for (const other of boxes.slice(index + 1))
      expect(
        box.right <= other.left || other.right <= box.left || Math.abs(box.y - other.y) >= 13,
      ).toBe(true);
  }
});

it("names all three bills when there is room", () => {
  expect(runwayShape(run(162_500)).labels.map((label) => label.text)).toEqual([
    "Electric $84",
    "Phone $65",
    "Insurance $174",
  ]);
});

it("says the drawing in words", () => {
  const words = { ...range, currency: "USD" };
  expect(runwayWords({ endCents: 162_599 }, three.slice(0, 1), words)).toBe(
    "Your money from today to payday, Dec 31. Bills on the way: Electric $84 Thursday. You have $1,625 left to spend.",
  );
  expect(runwayWords({ endCents: -5 }, many, words)).toMatch(
    /, and 22 more\. It goes below what must stay in your accounts before payday\.$/,
  );
  expect(runwayWords({ endCents: 0 }, [], words)).toContain("No bills on the way.");
});

const okay: Pick<FinanceGlance, "state" | "headline" | "reason" | "leftToSpend" | "currencyCode"> =
  {
    state: "okay",
    headline: "You’re okay",
    reason: "$1,625 left until Dec 31",
    currencyCode: "USD",
    leftToSpend: { amountCents: 162_550, untilDate: range.until },
  };
const placed = three.slice(0, 1);
const context = { today: range.today, cash: null, payday: undefined, placed };

it("leads with the server's verdict and shares what is left over the days", () => {
  expect(overviewWords(okay, context)).toEqual({
    tone: "okay",
    title: "You’re okay",
    figure: "$1,625",
    detail: "to spend by payday. That’s $180 a day.",
  });
  // Until the drawing is there to write the day, the words do.
  expect(overviewWords(okay, { ...context, placed: null }).detail).toMatch(/^to spend by payday, /);
  // Under a dollar a day, or a single day, has nothing useful to share out.
  for (const leftToSpend of [
    { amountCents: 200, untilDate: range.until },
    { amountCents: 9_000, untilDate: "2026-12-23" },
  ])
    expect(overviewWords({ ...okay, leftToSpend }, context).detail).not.toContain("a day");
});

it("says it is waiting for the paycheck once payday comes", () => {
  const leftToSpend = { amountCents: 9_000, untilDate: range.today };
  expect(overviewWords({ ...okay, leftToSpend }, context).detail).toBe(
    "to spend until your paycheck arrives.",
  );
  expect(
    overviewWords(
      { ...okay, state: "heads_up", leftToSpend: { ...leftToSpend, amountCents: -9_000 } },
      context,
    ).title,
  ).toBe("It’s tight until your paycheck arrives");
});

it("uses the server's reason when money is tight, and says which bills aren’t drawn", () => {
  const tight = {
    ...okay,
    state: "heads_up" as const,
    headline: "Heads up" as const,
    reason: "Bills before Dec 31 leave you $121 short",
    leftToSpend: { amountCents: -12_100, untilDate: range.until },
  };
  expect(overviewWords(tight, context)).toEqual({
    tone: "tight",
    title: "It’s tight until the 31st",
    figure: "$121",
    detail: "short before payday, after bills.",
  });
  // The minimum someone keeps is not the same as running out.
  const reason = "Bills before Dec 31 leave you $121 below the minimum you keep";
  expect(overviewWords({ ...tight, reason }, context).detail).toBe(
    "below the minimum you keep, before payday.",
  );
  const payday = { nextPayday: range.until, billsBeforePaydayCents: 20_400 };
  const rest = "That already leaves out $120 in bills not drawn here.";
  expect(overviewWords(tight, { ...context, payday }).detail).toContain(rest);
  expect(overviewWords(okay, { ...context, payday }).detail).toContain(rest);
  for (const quiet of [
    { ...context, payday, placed: null },
    { ...context, payday: { ...payday, nextPayday: "2027-01-14" } },
    { ...context, payday: { ...payday, billsBeforePaydayCents: null } },
  ])
    expect(overviewWords(tight, quiet).detail).not.toContain("drawn");
});

it("says why it can’t tell and what it does know", () => {
  const fog = {
    ...okay,
    state: "cant_tell" as const,
    headline: "Can’t tell yet" as const,
    reason: "nohmi hasn’t found a regular payday yet",
    leftToSpend: null,
  };
  expect(overviewWords(fog, { ...context, cash: "$1,948 in cash now" })).toEqual({
    tone: "fog",
    title: "Can’t tell yet",
    detail: "nohmi hasn’t found a regular payday yet. You have $1,948 in cash now.",
  });
  expect(overviewWords({ ...fog, reason: null }, context).detail).toBe("");
});

it("doesn't draw money as gone when it only goes below the protected minimum", () => {
  // $450 in checking with a $500 minimum: the server sends -$50 and never says which it is.
  const shape = runwayShape(run(-5_000, []));
  expect(shape.keep?.text).toBe("What must stay");
  expect(shape.start.y).toBeGreaterThan(shape.keep?.line ?? 0);
  expect(shape.start.y).toBeLessThan(shape.sun.y - 20);
  expect(runwayWords({ endCents: -5_000 }, [], { ...range, currency: "USD" })).not.toMatch(
    /short|zero|run/,
  );
});

it("finds money that may arrive before payday", () => {
  const pay = (values: Partial<FinanceRecurringOccurrence>) => ({
    occurrences: [occurrence({ source: { kind: "income", id: "pay" }, ...values })],
    unavailableSources: [],
  });
  expect(incomeBeforePayday(pay({}), undefined, range)).toBe(true);
  expect(incomeBeforePayday(pay({ remainingExpectedCents: null }), undefined, range)).toBe(true);
  expect(incomeBeforePayday(pay({ localDate: range.until }), undefined, range)).toBe(false);
  expect(incomeBeforePayday(pay({ remainingExpectedCents: 0 }), undefined, range)).toBe(false);
  const undated = (reason: "unconfirmed_schedule" | "irregular_cadence") => ({
    occurrences: [],
    unavailableSources: [{ source: { kind: "income" as const, id: "pay" }, reason }],
  });
  const stream = (nextExpectedDate: string | null) =>
    [{ id: "pay", nextExpectedDate }] as FinanceIncomeStream[];
  const open = undated("unconfirmed_schedule");
  expect(incomeBeforePayday(open, undefined, range)).toBeNull();
  expect(incomeBeforePayday(open, stream("2026-12-24"), range)).toBe(true);
  expect(incomeBeforePayday(open, stream(null), range)).toBe(true);
  expect(incomeBeforePayday(open, stream(range.until), range)).toBe(false);
  expect(incomeBeforePayday(undated("irregular_cadence"), stream(range.until), range)).toBe(true);
});
