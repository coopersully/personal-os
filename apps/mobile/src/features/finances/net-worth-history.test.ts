import type { FinanceBalanceHistory } from "@personal-os/domain";
import { expect, it } from "vitest";
import { netWorthChange, netWorthHistory } from "./net-worth-history";

const point = (accountId: string, date: string, dollars: number) => ({
  accountId,
  date,
  balanceCents: dollars * 100,
});
const history = (points: ReturnType<typeof point>[], asOf = "2026-12-22") =>
  ({ asOf, points }) as unknown as FinanceBalanceHistory;
const account = (id: string, key: "cash" | "debt", today: number | null, share = 1) => ({
  id,
  key,
  share,
  today,
});

it("adds up what the bank reported, from the first day every account had a balance", () => {
  const past = netWorthHistory(
    history([
      point("a", "2026-10-01", 50),
      point("a", "2026-11-22", 100),
      point("b", "2026-11-12", 40),
      point("card", "2026-11-12", 30),
      point("other", "2026-01-01", 999),
    ]),
    [account("a", "cash", 120), account("b", "cash", 40, 0.5), account("card", "debt", 20)],
  );
  expect(past?.dates).toEqual(["2026-11-12", "2026-11-22", "2026-12-22"]);
  expect(past?.at).toEqual([0, 0.25, 1]);
  // The last day is today's own balance.
  expect(past?.values.get("cash")).toEqual([70, 120, 160]);
  expect(past?.values.get("debt")).toEqual([30, 30, 20]);
});

it("has no history to draw for an account kept by hand, a new one, or nothing", () => {
  const known = history([point("a", "2026-12-22", 50)]);
  expect(netWorthHistory(undefined, [account("a", "cash", 1)])).toBeNull();
  expect(netWorthHistory(known, [])).toBeNull();
  expect(netWorthHistory(known, [account("a", "cash", 50)])).toBeNull();
  const older = history([point("a", "2026-12-01", 50)]);
  expect(netWorthHistory(older, [account("a", "cash", 1), account("b", "cash", 1)])).toBeNull();
  // An account whose balance is gone today keeps the last one the bank gave.
  expect(netWorthHistory(older, [account("a", "cash", null)])?.values.get("cash")).toEqual([
    50, 50,
  ]);
});

it("draws at most about sixty of a long run of days, today always among them", () => {
  const days = Array.from({ length: 300 }, (_, index) =>
    point("a", new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10), index),
  );
  const past = netWorthHistory(history(days), [account("a", "cash", 7)]);
  expect(past?.dates.length).toBeLessThanOrEqual(62);
  expect(past?.dates.at(-1)).toBe("2026-12-22");
});

it.each([
  [
    ["2025-12-30", "2026-11-30", "2026-12-22"],
    [100, 200, 260],
    "Up $60 this month and $160 this year",
  ],
  [
    ["2025-12-30", "2026-11-30", "2026-12-22"],
    [300, 200, 260],
    "Up $60 this month and down $40 this year",
  ],
  [["2026-11-30", "2026-12-22"], [260, 200], "Down $60 this month"],
  [["2026-11-30", "2026-12-22"], [200, 200], "The same as at the start of December"],
  [["2026-12-05", "2026-12-22"], [200, 260], "Up $60 since Dec 5"],
  [["2026-12-05", "2026-12-22"], [200, 200], "The same as on Dec 5"],
  // In January both periods start on the same day.
  [["2025-12-30", "2026-01-09"], [200, 260], "Up $60 this month"],
])("says how %j moved through %j", (dates, totals, words) =>
  expect(netWorthChange(dates, totals, "USD")).toBe(words),
);
it("claims no change from one day", () =>
  expect(netWorthChange(["2026-12-22"], [1], "USD")).toBeNull());

it("leaves out a balance it can't share out, and has no change to tell from one day", () => {
  const past = history([point("a", "2026-12-01", 50)]);
  expect(netWorthHistory(past, [{ ...account("a", "cash", 1), share: null }])).toBeNull();
  expect(netWorthChange([], [], "USD")).toBeNull();
  expect(netWorthChange(["2026-12-22"], [10], "USD")).toBeNull();
  expect(netWorthChange(["2026-12-01", "2026-12-22"], [], "USD")).toBeNull();
});
