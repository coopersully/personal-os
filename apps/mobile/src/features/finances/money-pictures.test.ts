import type { FinanceBudgetAllocation } from "@personal-os/domain";
import { expect, it } from "vitest";
import {
  bucketState,
  cashBlockHeights,
  monthProgress,
  netWorthLayers,
  planBands,
  shareWords,
  shopTotals,
  smoothPath,
  spendingClimb,
  spendingLevel,
  streamBands,
  wholeMoney,
} from "./money-pictures";

it("writes whole amounts without a negative zero", () => {
  expect(wholeMoney(1842.4)).toBe("$1,842");
  expect(wholeMoney(-0.2)).toBe("$0");
  expect(wholeMoney(-1278)).toBe("−$1,278");
  expect(wholeMoney(12, "EUR")).toMatch(/EUR/);
  // What is owed reads the same with and without its sign.
  expect([wholeMoney(1247.5), wholeMoney(-1247.5)]).toEqual(["$1,248", "−$1,248"]);
});

it("says a share in words", () => {
  expect([0.005, 0.12, 0.25, 0.34, 0.48, 0.66, 0.76, 0.97, 1].map(shareWords)).toEqual([
    "less than 1%",
    "about 12%",
    "about a quarter",
    "about a third",
    "about half",
    "about two thirds",
    "about three quarters",
    "almost all",
    "all",
  ]);
  expect([shareWords(0), shareWords(1.2)]).toEqual([null, null]);
});

it("fills the page as far as the budget is used and never past its edges", () => {
  const half = spendingLevel(220, 1600, 3200, 2400);
  expect(half?.water).toBe((30 + 194) / 2);
  // More than has been spent is higher on the page, so its label sits above the water.
  expect(half?.line).toBeLessThan(half?.water ?? 0);
  expect(half?.lineLabel?.under).toBe(false);
  expect(spendingLevel(220, 9000, 3200, null)).toMatchObject({ water: 30, line: null });
  expect(spendingLevel(220, 9000, 3200, 1000)?.lineLabel).toMatchObject({ under: true });
  // A line at the very bottom keeps its label above the edge of the sheet.
  expect(spendingLevel(220, 3000, 3200, 0)?.lineLabel).toEqual({ y: 187, under: true });
});

it("compares two amounts without a budget, and draws nothing from one amount alone", () => {
  expect(spendingLevel(220, 750, null, 1000)?.line).toBeCloseTo(194 - 0.75 * 164);
  expect(spendingLevel(220, 750, null, null)).toBeNull();
  expect(spendingLevel(220, 0, null, 0)).toBeNull();
});

it("keeps the amount readable when there is little water to write on", () => {
  const low = spendingLevel(220, 100, 3200, null);
  expect(low?.spentLabel).toEqual({ y: (low?.water ?? 0) - 16, under: false });
  const crossed = spendingLevel(220, 100, 3200, 400);
  expect(crossed?.spentLabel.y).toBe((crossed?.line ?? 0) - 9);
});

it("adds spending up day by day and stops at today", () => {
  const days = [100, 0, 300].map((netCents) => ({ netCents, future: false }));
  const points = spendingClimb([...days, { netCents: 0, future: true }], 220);
  expect(points.map((point) => point.x)).toEqual([0, 130, 260]);
  expect(points[2].y).toBe(24);
  expect(points[1].y).toBe(points[0].y);
  expect(spendingClimb([{ netCents: 500, future: false }], 220)).toEqual([
    { x: 0, y: 24 },
    { x: 390, y: 24 },
  ]);
  expect(spendingClimb([{ netCents: -500, future: false }], 220)).toEqual([]);
  expect(
    smoothPath([
      { x: 0, y: 1 },
      { x: 10, y: 5 },
    ]),
  ).toBe("M0.0 1.0 C5.0 1.0 5.0 5.0 10.0 5.0");
});

it("turns amber only for a bucket that is nearly empty", () => {
  expect(bucketState(386, 600)).toMatchObject({ tight: false, note: null, label: "$214 left" });
  expect(bucketState(412, 450)).toMatchObject({ tight: true, note: "Almost gone" });
  expect(bucketState(50, 50)).toMatchObject({ note: "All used", label: "$0 left" });
  expect(bucketState(300, 250)).toMatchObject({ fill: 1, note: "Over", label: "$50 over" });
  expect(bucketState(336, null)).toMatchObject({ fill: null, label: "$336 spent" });
  expect(bucketState(336, null, 0.21)).toMatchObject({ fill: 0.21, label: "$336 · 21%" });
  expect(bucketState(1, null, 0.001).label).toBe("$1 · under 1%");
  expect(bucketState(-20, null, -0.1)).toMatchObject({ fill: null, label: "−$20 spent" });
});

it("sorts a plan's lines into what the money is for", () => {
  const line = (value: Record<string, unknown>) =>
    ({ key: "line", amount: 100, ...value }) as FinanceBudgetAllocation;
  expect(
    planBands([
      line({ kind: "spending" }),
      line({ kind: "spending", group: "flexible" }),
      line({ kind: "spending", group: "fixed" }),
      line({ kind: "spending", setAside: true }),
      line({ kind: "spending", group: "saving" }),
      line({ kind: "goal", goalId: "g" }),
      line({ kind: "savings" }),
      line({ kind: "debt", accountId: "a" }),
      line({ kind: "buffer" }),
    ]).map((band) => [band.label, band.amount]),
  ).toEqual([
    ["Bills", 200],
    ["Everyday", 200],
    ["Debt", 100],
    ["Goals", 300],
    ["Extra", 100],
  ]);
});

const band = (key: "bills" | "everyday" | "debt" | "goals" | "extra", amount: number) => ({
  key,
  label: key,
  amount,
});
it.each([
  [[band("bills", 1725), band("everyday", 1600), band("goals", 500), band("extra", 300)]],
  [[band("everyday", 1600)]],
  [
    [
      band("bills", 1_234_567),
      band("everyday", 1),
      band("debt", 1),
      band("goals", 1),
      band("extra", 1),
    ],
  ],
])("keeps every band and its words clear of each other and of the sheet", (bands) => {
  const drawn = streamBands(bands, 262);
  for (const [index, item] of drawn.entries()) {
    expect(item.text.y).toBeLessThanOrEqual(236);
    const next = drawn[index + 1];
    if (next) expect(next.to).toBeGreaterThanOrEqual(Math.max(item.to + item.height, item.text.y));
  }
  // A thicker band is more money, on one scale.
  if (bands.length === 4) expect(drawn[0].height / drawn[1].height).toBeCloseTo(1725 / 1600);
});
it("draws no stream without money", () => expect(streamBands([], 262)).toEqual([]));

const layer = (key: "cash" | "investing" | "retirement" | "other", amount: number) => ({
  key,
  label: key,
  amount,
});
/** The y of each point on a drawn edge. */
const points = (path = "") =>
  [...path.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(([, , y]) => Number(y));

it("stacks what is owned on the ground and puts what is owed below, on one scale", () => {
  const drawn = netWorthLayers(
    [layer("cash", 100), layer("investing", 300), layer("other", 0)],
    { amount: 200 },
    236,
  );
  expect(drawn?.layers.map((item) => item.key)).toEqual(["cash", "investing"]);
  const [cash = 0, investing = 0] = (drawn?.layers ?? []).map((item) => points(item.edge)[0]);
  const ground = drawn?.ground ?? 0;
  expect(cash).toBeCloseTo(8, 0);
  expect(ground - investing).toBeCloseTo((ground - cash) * 0.75, 0);
  // What is owed is half as deep as what is owned is tall.
  expect(Math.max(...points(drawn?.owed?.path)) - ground).toBeCloseTo((ground - cash) / 2, 0);
  expect(drawn?.owed?.inside).toBe(true);
});
it("draws a layer over time only from the values it was given", () => {
  const drawn = netWorthLayers(
    [{ ...layer("cash", 200), values: [100, 150, 200] }, layer("other", 100)],
    { amount: 0 },
    236,
    [0, 0.5, 1],
  );
  const [cash, other] = (drawn?.layers ?? []).map((item) => points(item.edge));
  expect(cash?.[0]).toBeGreaterThan(cash?.[1] ?? 0);
  expect(cash?.[1]).toBeGreaterThan(cash?.[2] ?? 0);
  // Without a history of its own the layer below stays level.
  expect(new Set(other).size).toBe(1);
});
it("leaves words off a sliver, and handles only debt, no debt and nothing", () => {
  const sliver = netWorthLayers([layer("cash", 1), layer("other", 9999)], { amount: 10 }, 236);
  expect(sliver?.layers.map((item) => item.written)).toEqual([false, true]);
  expect(sliver?.owed?.inside).toBe(false);
  expect(netWorthLayers([], { amount: 500 }, 236)).toMatchObject({ ground: 8, layers: [] });
  expect(netWorthLayers([layer("cash", 5)], { amount: 0 }, 236)?.owed).toBeNull();
  expect(netWorthLayers([], { amount: 0 }, 236)).toBeNull();
});

it("sizes cash blocks by share, with room for words in the smallest", () => {
  expect(cashBlockHeights([300, 100])).toEqual([303, 101]);
  expect(cashBlockHeights([12_000])).toEqual([404]);
  expect(cashBlockHeights([1_000, 1])).toEqual([340, 64]);
  expect(cashBlockHeights([0, -5])).toEqual([64, 64]);
  // More blocks than fit make the drawing taller instead of the blocks unreadable.
  for (const height of cashBlockHeights(Array.from({ length: 10 }, () => 10)))
    expect(height).toBeGreaterThanOrEqual(64);
});

it("groups charges under one shop name", () => {
  const charge = (transactionId: string, netCents: number) => ({ transactionId, netCents });
  const shops = shopTotals(
    [charge("a", 500), charge("b", 700), charge("b", 100), charge("c", 9000), charge("gone", 1)],
    [
      { id: "a", merchant: "Corner Coffee" },
      { id: "b", merchant: "corner coffee " },
      { id: "c", merchant: "Olmsted" },
    ],
  );
  expect(shops.map(({ name, cents, visits }) => ({ name, cents, visits }))).toEqual([
    { name: "Olmsted", cents: 9000, visits: 1 },
    { name: "Corner Coffee", cents: 1300, visits: 2 },
  ]);
  expect(shops[1]?.charges.map((item) => item.netCents)).toEqual([500, 700, 100]);
});

it("places today in the current budget month only", () => {
  expect(monthProgress("2026-12", "2026-12-22")).toEqual({ part: 22 / 31, daysLeft: 10 });
  expect(monthProgress("2026-11", "2026-12-22")).toBeNull();
});
