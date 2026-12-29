import type { FinanceMonths } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { categoryId, monthsFixture } from "./months-fixture";
import {
  againstUsual,
  betterLimit,
  categoryStory,
  chosenMonth,
  monthBars,
  monthColumns,
  paycheckBlocks,
  treemap,
  valueBars,
  worthSteps,
} from "./months-shapes";

const { months } = monthsFixture;
const without = (month: string): FinanceMonths => ({
  ...monthsFixture,
  months: months.map((item) =>
    item.month === month ? { ...item, state: "unreadable", totals: null, netWorth: null } : item,
  ),
});

describe("the monthly bars", () => {
  it("fills the width with seven months and keeps a few together in the middle", () => {
    const seven = monthColumns(months);
    expect(seven[0]?.x).toBe(18);
    expect((seven.at(-1)?.x ?? 0) + (seven.at(-1)?.width ?? 0)).toBeCloseTo(372);
    const [one] = monthColumns([{ month: "2026-12" }]);
    expect(one).toMatchObject({ width: 64, x: 163, label: "Dec" });
  });
  it("draws Out inside In, marks an overspent month, and dots what is expected", () => {
    const bars = monthBars(months, 240);
    const [june, july, august] = bars;
    expect(july?.inTop).toBeCloseTo(26);
    expect(june?.outTop).toBeGreaterThan(june?.inTop ?? 0);
    expect(june?.expectedTop).toBeNull();
    expect(august).toMatchObject({ over: true });
    expect(august?.outTop).toBeLessThan(august?.inTop ?? 0);
    expect(bars.at(-1)?.expectedTop).toBeLessThan(bars.at(-1)?.inTop ?? 0);
  });
  it("leaves a month it can't read out of the scale", () => {
    const bars = monthBars(without("2026-07").months, 240);
    expect(bars[1]?.unknown).toBe(true);
    expect(Math.min(...bars.map((bar) => bar.inTop))).toBeGreaterThanOrEqual(26);
    expect(valueBars(months, [null, 5, 10, 0, -4, 1, 2], 240).map((bar) => bar.top)).toEqual([
      180, 103, 26, 180, 180, 164.6, 149.2,
    ]);
  });
  it("stacks each paycheck as its own block, with the one still to come last", () => {
    const stacks = paycheckBlocks(months, 220);
    expect(stacks[1]?.blocks).toHaveLength(3);
    expect(stacks.at(-1)?.blocks.map((block) => block.expected)).toEqual([false, false, true]);
    const [low, high] = stacks[0]?.blocks ?? [];
    expect((high?.y ?? 0) + (high?.height ?? 0)).toBeCloseTo((low?.y ?? 0) - 3);
  });
});

describe("the net worth steps", () => {
  it("starts each step where the last one ended, and leaves out months without balances", () => {
    const steps = worthSteps(months, 260);
    const [june, july, august] = steps;
    expect(steps).toHaveLength(7);
    // June's markets fell, so its step holds only what was kept.
    expect(june?.markets).toBeCloseTo(0);
    expect(june?.kept).toBeGreaterThan(0);
    expect(august?.start).toBeLessThan(july?.start ?? 0);
    expect(worthSteps(without("2026-07").months, 260)).toHaveLength(6);
    expect(worthSteps([], 260)).toEqual([]);
  });
});

it("fills the box with tiles as large as their share", () => {
  const box = { x: 0, y: 0, width: 354, height: 310 };
  const values = [2800, 1108, 620, 597, 590, 492, 440, 389];
  const total = values.reduce((sum, value) => sum + value, 0);
  const tiles = treemap(values, box);
  for (const [index, tile] of tiles.entries()) {
    expect(tile.width * tile.height).toBeCloseTo(((values[index] ?? 0) / total) * 354 * 310);
    expect(tile.x + tile.width).toBeLessThanOrEqual(354.001);
    expect(tile.y + tile.height).toBeLessThanOrEqual(310.001);
  }
  expect(treemap([], box)).toEqual([]);
});

it("says how far a month is from usual", () => {
  expect(againstUsual(61_000, 59_700)).toBe("Same as usual");
  expect(againstUsual(301_100, 110_800)).toBe("$1,903 more");
  expect(againstUsual(30_000, 110_800)).toBe("$808 less");
});

describe("a category's story", () => {
  const story = (name: string, view = monthsFixture) => categoryStory(view, categoryId(name));
  it("says when it rose every month, and which shops explain it", () => {
    expect(story("Dining")).toMatchObject({
      title: "Dining has gone up every month",
      detail: "$440 on average, and $498 in November.",
      shops: {
        title: "Why it went up",
        rows: [
          { name: "Olmsted", detail: "New since September", cents: 7_400 },
          { name: "Corner Coffee", detail: "8 visits then, 13 now", cents: 4_100 },
          { name: "Everywhere else", detail: "About the same", cents: -300 },
        ],
      },
    });
  });
  it("gives the average when it goes up and down, and no reasons without shops", () => {
    expect(story("Transport")).toMatchObject({
      title: "About $390 a month on Transport",
      detail: "$283 in November.",
      shops: null,
    });
    expect(story("nothing")).toBeNull();
  });
  it("tells a fall, a shop that stopped, and one that is new", () => {
    const shops: Record<string, [string, number, number][]> = {
      "2026-09": [
        ["Olmsted", 30_000, 3],
        ["Corner Coffee", 10_000, 9],
      ],
      "2026-10": [
        ["Olmsted", 20_000, 2],
        ["Corner Coffee", 5_000, 5],
      ],
      "2026-11": [["Corner Coffee", 2_000, 1]],
    };
    const falling: FinanceMonths = {
      ...monthsFixture,
      average: monthsFixture.average && {
        ...monthsFixture.average,
        months: ["2026-09", "2026-10", "2026-11"],
      },
      months: months.map((item) => ({
        ...item,
        categories: item.categories.map((row) => {
          const places = shops[item.month] ?? [];
          return row.name === "Dining"
            ? {
                ...row,
                cents: places.reduce((sum, [, cents]) => sum + cents, 0),
                shops: places.map(([name, cents, count]) => ({ name, cents, count })),
              }
            : row;
        }),
      })),
    };
    expect(story("Dining", falling)).toMatchObject({
      title: "Dining has gone down every month",
      shops: {
        title: "Why it went down",
        rows: [
          { name: "Olmsted", detail: "Nothing in November", cents: -30_000 },
          { name: "Corner Coffee", detail: "9 visits then, 1 now", cents: -8_000 },
        ],
      },
    });
  });
  it("shows where it goes when it holds steady", () => {
    const steady: FinanceMonths = {
      ...monthsFixture,
      months: months.map((item) => ({
        ...item,
        categories: item.categories.map((row) =>
          row.name === "Rent"
            ? { ...row, shops: [{ name: "Maple Street", cents: 280_000, count: 1 }] }
            : row,
        ),
      })),
    };
    expect(story("Rent", steady)?.shops).toEqual({
      title: "Where it goes",
      change: false,
      rows: [{ name: "Maple Street", cents: 280_000, detail: "6 visits in 6 months" }],
    });
  });
  it("counts a month without the category as nothing spent, and one that can't be read as unknown", () => {
    const some: FinanceMonths = {
      ...without("2026-09"),
      average: monthsFixture.average && { ...monthsFixture.average, months: ["2026-11"] },
    };
    const values = categoryStory(
      {
        ...some,
        months: some.months.map((item) =>
          item.month === "2026-08"
            ? { ...item, categories: item.categories.filter((row) => row.name !== "Dining") }
            : item,
        ),
      },
      categoryId("Dining"),
    );
    expect(values?.values).toEqual([38_600, 40_200, 0, null, 47_600, 49_800, 41_200]);
    expect(values?.shops).toMatchObject({
      title: "Where it goes",
      rows: [{ detail: "13 visits in 1 month" }, { detail: "1 visit in 1 month" }],
    });
  });
  it("names a shop that first shows up in the last month", () => {
    const view: FinanceMonths = {
      ...monthsFixture,
      months: months.map((item) => ({
        ...item,
        categories: item.categories.map((row) =>
          row.name === "Dining"
            ? {
                ...row,
                shops:
                  item.month === "2026-11"
                    ? [{ name: "Harbor Grill", cents: 11_200, count: 1 }]
                    : [],
              }
            : row,
        ),
      })),
    };
    expect(story("Dining", view)?.shops?.rows).toEqual([
      { name: "Harbor Grill", detail: "New in November", cents: 11_200 },
    ]);
  });
  it("speaks of this month only until one has finished", () => {
    expect(story("Dining", { ...monthsFixture, average: null })).toMatchObject({
      title: "$412 on Dining so far",
      shops: null,
    });
  });
});

describe("a limit that fits", () => {
  it("proposes the size of the usual month over it, rounded up", () => {
    expect(betterLimit([38_600, 40_200, 43_000, 44_700, 47_600, 49_800], 45_000)).toEqual({
      cents: 50_000,
      passed: 2,
    });
    expect(betterLimit([9_000, 12_100, 13_000], 10_000)).toEqual({ cents: 13_000, passed: 2 });
    expect(betterLimit([90_000, 121_000, 130_000], 100_000)).toEqual({
      cents: 130_000,
      passed: 2,
    });
  });
  it.each([
    ["it was passed once", [40_000, 41_000, 49_000], 45_000],
    ["the last month was under it", [49_000, 50_000, 40_000], 45_000],
    ["there are too few months", [49_000, 50_000], 45_000],
    ["there is no limit", [49_000, 50_000, 51_000], 0],
  ])("proposes nothing when %s", (_, values, limit) => {
    expect(betterLimit(values, limit)).toBeNull();
  });
});

it("finds the month a link names", () => {
  expect(chosenMonth(monthsFixture, "2026-11")?.month).toBe("2026-11");
  expect(chosenMonth(monthsFixture, "2024-01")).toBeNull();
  expect(chosenMonth(undefined, "2026-11")).toBeNull();
});
