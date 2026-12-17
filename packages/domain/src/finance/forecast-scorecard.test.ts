import { describe, expect, it } from "vitest";
import { financeForecastScorecard, scoreFinanceForecast } from "./forecast-scorecard.js";

const snap = (
  accountId: string,
  observedOn: string,
  balanceCents: number | null,
  currencyCode = "USD",
) => ({
  accountId,
  observedOn,
  observedAt: `${observedOn}T12:00:00.000Z`,
  balanceCents,
  currencyCode,
});
const base = {
  recordedOn: "2026-12-01",
  untilDate: "2026-12-04",
  currencyCode: "USD",
  accounts: [
    { accountId: "a", shareBps: 10_000 },
    { accountId: "b", shareBps: 5_000 },
  ],
};

describe("scoreFinanceForecast", () => {
  it("scores a forecast of room as a hit when the owned balance stays at or above zero", () => {
    expect(
      scoreFinanceForecast({
        ...base,
        predictedLowestCents: 2_000,
        snapshots: [
          snap("a", "2026-12-01", 5_000),
          snap("b", "2026-12-01", 2_000),
          snap("a", "2026-12-03", 100),
        ],
      }),
    ).toEqual({ outcome: "hit", actualLowestCents: 1_100 });
  });

  it("scores a forecast of room as a miss when the balance went below zero", () => {
    expect(
      scoreFinanceForecast({
        ...base,
        predictedLowestCents: 0,
        snapshots: [
          snap("a", "2026-12-01", 100),
          snap("b", "2026-12-01", 0),
          snap("a", "2026-12-02", -1),
        ],
      }),
    ).toEqual({ outcome: "miss", actualLowestCents: -1 });
  });

  it("scores a shortfall forecast as a hit when the balance went below zero", () => {
    expect(
      scoreFinanceForecast({
        ...base,
        predictedLowestCents: -500,
        snapshots: [snap("a", "2026-12-01", -10), snap("b", "2026-12-01", 0)],
      }).outcome,
    ).toBe("hit");
  });

  it("is unmeasured without a recent balance for every account every day", () => {
    const outcome = (snapshots: ReturnType<typeof snap>[], input = {}) =>
      scoreFinanceForecast({ ...base, predictedLowestCents: 0, snapshots, ...input }).outcome;
    expect(outcome([snap("a", "2026-12-01", 1)])).toBe("unmeasured");
    expect(outcome([snap("a", "2026-12-01", 1), snap("b", "2026-12-01", null)])).toBe("unmeasured");
    expect(outcome([snap("a", "2026-12-01", 1), snap("b", "2026-12-01", 1, "CAD")])).toBe(
      "unmeasured",
    );
    expect(
      outcome([snap("a", "2026-12-01", 1), snap("b", "2026-12-01", 1)], {
        untilDate: "2026-12-08",
      }),
    ).toBe("unmeasured");
    expect(outcome([], { accounts: [] })).toBe("unmeasured");
    expect(outcome([], { untilDate: "2026-11-30" })).toBe("unmeasured");
  });
});

describe("financeForecastScorecard", () => {
  it("summarizes scored, unmeasured and pending forecasts", () => {
    expect(financeForecastScorecard(["hit", "miss", "hit", "unmeasured", null])).toEqual({
      scored: 3,
      hits: 2,
      hitRate: 2 / 3,
      unmeasured: 1,
      pending: 1,
    });
    expect(financeForecastScorecard([]).hitRate).toBeNull();
  });
});
