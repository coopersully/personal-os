import type { FinanceMonth } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import {
  averageFinanceMonths,
  averageNotes,
  comingNotes,
  monthCategoryRows,
  monthNotes,
  type ProjectedMonth,
} from "./months-projection.js";

type Options = {
  paydays?: number[];
  categories?: Record<string, number>;
  charges?: ProjectedMonth["charges"];
  inCents?: number;
  markets?: number;
};
/** One finished month. Out is what its categories add up to. */
function finished(name: string, options: Options = {}) {
  const { paydays = [2, 16], categories = { Rent: 200_000 }, charges = [], markets } = options;
  const paychecks = paydays.map((day) => ({
    name: "Studio North",
    date: `${name}-${String(day).padStart(2, "0")}`,
    cents: 200_000,
  }));
  const inCents = options.inCents ?? paychecks.length * 200_000;
  const outCents = Object.values(categories).reduce((sum, cents) => sum + cents, 0);
  const projected: ProjectedMonth = {
    totals: { inCents, outCents, keptCents: inCents - outCents, billsCents: 0 },
    pendingCents: 0,
    categories: Object.entries(categories).map(([id, cents]) => ({
      id,
      name: id,
      categoryIds: [null],
      cents,
      billCents: 0,
      shops: [],
    })),
    sources: [{ name: "Studio North", kind: "pay", cents: inCents, count: 1 }],
    paychecks,
    notIncome: { paidBackCents: 0, betweenAccountsCents: 0, unsortedCents: 0 },
    charges,
  };
  const month = {
    month: name,
    netWorth:
      markets === undefined
        ? null
        : { endCents: 0, changeCents: inCents - outCents + markets, marketsCents: markets },
  } as FinanceMonth;
  return { month, projected };
}
const words = (notes: { title: string; detail: string }[]) =>
  notes.map(({ title, detail }) => `${title} | ${detail}`);

describe("the average month", () => {
  it("is nothing without a finished month", () => {
    expect(averageFinanceMonths([])).toBeNull();
    expect(averageNotes([], null)).toEqual([]);
    expect(monthNotes(finished("2026-11"), null, [])).toEqual([]);
  });
  it("counts a category that is missing from a month as zero, and keeps In less Out equal to Kept", () => {
    const average = averageFinanceMonths([
      finished("2026-09", { categories: { Rent: 200_000 }, markets: 5_000 }),
      finished("2026-10", { categories: { Rent: 200_000, Travel: 90_001 } }),
      finished("2026-11", { paydays: [2, 16, 30] }),
    ]);
    expect(average).toMatchObject({
      months: ["2026-09", "2026-10", "2026-11"],
      paychecks: { count: 2, cents: 400_000 },
      // Only the month whose balances are known.
      netWorth: { months: ["2026-09"], changeCents: 205_000, marketsCents: 5_000 },
    });
    expect(average?.categories.map(({ id, cents }) => [id, cents])).toEqual([
      ["Rent", 200_000],
      ["Travel", 30_000],
    ]);
    expect((average?.inCents ?? 0) - (average?.outCents ?? 0)).toBe(average?.keptCents);
  });
  it("plans on the smaller number of paychecks when months are split evenly", () => {
    const average = averageFinanceMonths([
      finished("2026-10"),
      finished("2026-11", { paydays: [2, 16, 30] }),
    ]);
    expect(average?.paychecks).toEqual({ count: 2, cents: 400_000 });
    expect(averageFinanceMonths([finished("2026-10", { paydays: [] })])?.paychecks).toEqual({
      count: 0,
      cents: 0,
    });
  });
});

describe("what made a month different", () => {
  const usual = [finished("2026-08"), finished("2026-09"), finished("2026-10")];
  const notesFor = (item: ReturnType<typeof finished>, others = usual) =>
    words(monthNotes(item, averageFinanceMonths([...others, item]), others));
  const laptop = {
    transactionId: "t1",
    name: "Northside Electronics",
    cents: 229_900,
    categoryId: "Shopping",
  };
  it("says nothing about an ordinary month", () => {
    expect(notesFor(finished("2026-11"))).toEqual([]);
  });
  it("points out more or fewer paychecks than usual", () => {
    expect(notesFor(finished("2026-07", { paydays: [2, 16, 30] }))).toEqual([
      "Three paychecks | July 2, 16 and 30. Most months have two.",
    ]);
    expect(notesFor(finished("2026-07", { paydays: [9] }))).toEqual([
      "One paycheck | July 9. Most months have two.",
    ]);
    expect(notesFor(finished("2026-07", { paydays: [], inCents: 0 }))).toEqual([
      "No paychecks | Most months have two.",
    ]);
  });
  it("names one large purchase, and what the month was without it", () => {
    expect(
      notesFor(
        finished("2026-11", {
          categories: { Rent: 200_000, Shopping: 229_900 },
          charges: [laptop],
        }),
      ),
    ).toEqual(["Northside Electronics, $2,299 | $2,000 kept without it."]);
    expect(
      notesFor(
        finished("2026-11", {
          categories: { Rent: 200_000, Shopping: 60_000 },
          charges: [{ ...laptop, cents: 60_000 }],
        }),
      ),
    ).toEqual(["Northside Electronics, $600 | One large purchase, not a usual one."]);
  });
  it("doesn't call a purchase made most months a one-off, and names the category instead", () => {
    const others = usual.map((item) => ({
      ...item,
      projected: { ...item.projected, charges: [{ ...laptop, cents: 150_000 }] },
    }));
    expect(
      notesFor(
        finished("2026-11", {
          categories: { Rent: 200_000, Dining: 60_000 },
          charges: [laptop],
        }),
        others,
      ),
    ).toEqual(["Dining, $600 | $450 more than usual."]);
  });
  it("doesn't call rent a one-off when the landlord changed", () => {
    const rent = { ...laptop, name: "New Landlord", categoryId: "Rent", cents: 200_000 };
    const others = usual.map((item) => ({
      ...item,
      projected: { ...item.projected, charges: [{ ...rent, name: "Old Landlord" }] },
    }));
    expect(notesFor(finished("2026-11", { charges: [rent] }), others)).toEqual([]);
    // The new landlord is a listed bill, the old one never was.
    const listed = others.map((item) => ({
      ...item,
      projected: { ...item.projected, charges: [{ ...rent, bill: true }] },
    }));
    expect(notesFor(finished("2026-11", { charges: [rent] }), listed)).toEqual([]);
    // A bill is expected, so it is never the surprise.
    expect(notesFor(finished("2026-11", { charges: [{ ...laptop, bill: true }] }))).toEqual([]);
  });
  it.each([
    [300_000, "Markets had a good month | $3,000 of the change wasn’t from saving."],
    [-300_000, "Markets had a hard month | $3,000 of the change wasn’t from saving."],
  ])("says when markets moved net worth more than saving did (%i)", (markets, sentence) => {
    expect(notesFor(finished("2026-11", { markets }))).toEqual([sentence]);
  });
  it("stops at two reasons", () => {
    expect(
      notesFor(
        finished("2026-11", {
          paydays: [2, 16, 30],
          categories: { Rent: 200_000, Shopping: 229_900, Dining: 90_000 },
          charges: [laptop],
        }),
      ),
    ).toHaveLength(2);
  });
});

describe("what the months show together", () => {
  it("plans on the usual paychecks and names a category that keeps rising", () => {
    const months = [
      finished("2026-08", { categories: { Dining: 38_600, Travel: 1_000 } }),
      finished("2026-09", { paydays: [2, 16, 30], categories: { Dining: 43_000, Travel: 2_000 } }),
      finished("2026-10", { categories: { Dining: 47_600, Travel: 3_000 } }),
      finished("2026-11", { categories: { Dining: 49_800, Travel: 4_000 } }),
    ];
    expect(words(averageNotes(months, averageFinanceMonths(months)))).toEqual([
      "Plan on $4,000 | September had three paychecks. Most months have two.",
      "Dining keeps climbing | $386 in August, $498 in November.",
    ]);
  });
});

describe("what is still to come", () => {
  const expected = { inCents: 0, outCents: 0, keptCents: 0 };
  const pay = { name: "Studio North", date: "2026-12-31", cents: 412_500 };
  const bill = (name: string, cents = 10_000) => ({ name, date: "2026-12-29", cents });
  it("names the paychecks and the bills left", () => {
    expect(
      words(
        comingNotes({ ...expected, paychecks: [pay], bills: [bill("Electric"), bill("Phone")] }),
      ),
    ).toEqual([
      "One more paycheck | $4,125 on December 31",
      "$200 of bills left | Electric and Phone",
    ]);
    expect(
      words(
        comingNotes({
          ...expected,
          paychecks: [{ ...pay, date: "2026-12-17" }, pay],
          bills: ["Electric", "Phone", "Water", "Insurance"].map((name) => bill(name)),
        }),
      ),
    ).toEqual([
      "Two paychecks to come | $8,250 from December 17",
      "$400 of bills left | Electric, Phone and 2 more",
    ]);
    expect(words(comingNotes({ ...expected, paychecks: [], bills: [bill("Electric")] }))).toEqual([
      "$100 of bills left | Electric",
    ]);
    expect(comingNotes({ ...expected, paychecks: [], bills: [] })).toEqual([]);
    expect(words(comingNotes({ ...expected, paychecks: [pay], bills: [] }, "2027-01-02"))).toEqual([
      "One more paycheck | $4,125 was due on December 31",
    ]);
    // A late bill says when it was due; one still ahead is only named.
    const bills = [
      { ...bill("Cleaner"), date: "2026-12-18" },
      { ...bill("Cleaner"), date: "2026-12-25" },
      { ...bill("Phone"), date: "2026-12-22" },
    ];
    expect(words(comingNotes({ ...expected, paychecks: [], bills }, "2026-12-22"))).toEqual([
      "$300 of bills left | Cleaner (due December 18) and Phone",
    ]);
  });
});

it("joins a bank's code to the person's own category of the same name", () => {
  const row = monthCategoryRows([
    { id: "raw", name: "FOOD_AND_DRINK" },
    { id: "own", name: "Food & Drink" },
  ]);
  expect(row("raw", null)).toEqual(row("own", null));
  expect(row("own", null).id).toBe("own");
  expect(row(null, null).name).toBe("Not sorted yet");
  expect(row(null, "Uncategorized").name).toBe("Not sorted yet");
  expect(row("gone", null).name).toBe("Archived category");
  expect(row(null, "TRAVEL").name).toBe("Travel");
});
