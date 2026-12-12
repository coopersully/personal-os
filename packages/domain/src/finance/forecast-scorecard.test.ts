import { describe, expect, it } from "vitest";
import { financeForecastScorecard, scoreFinanceVerdict } from "./forecast-scorecard.js";

const snap = (accountId: string, observedOn: string, balanceCents: number | null) => ({
  accountId,
  observedOn,
  balanceCents,
});

describe("scoreFinanceVerdict", () => {
  const base = { recordedOn: "2026-12-01", untilDate: "2026-12-03", accountIds: ["a", "b"] };
  it("scores okay against the lowest combined daily balance", () => {
    const snapshots = [
      snap("a", "2026-12-01", 10_000),
      snap("b", "2026-12-02", 500),
      snap("b", "2026-12-03", 500),
      snap("b", "2026-12-01", 500),
      snap("a", "2026-12-02", -200),
      snap("a", "2026-12-03", 3_000),
    ];
    expect(scoreFinanceVerdict({ ...base, state: "okay", snapshots })).toEqual({
      outcome: "hit",
      actualLowestCents: 300,
    });
  });
  it("misses when an okay verdict went negative and hits a correct heads up", () => {
    const snapshots = ["2026-12-01", "2026-12-02", "2026-12-03"].flatMap((day) => [
      snap("a", day, 100),
      snap("b", day, -500),
    ]);
    expect(scoreFinanceVerdict({ ...base, state: "okay", snapshots }).outcome).toBe("miss");
    expect(scoreFinanceVerdict({ ...base, state: "heads_up", snapshots }).outcome).toBe("hit");
  });
  it("never carries old evidence into an empty period or across a gap", () => {
    for (const days of [["2026-01-01"], ["2026-12-01", "2026-12-03"]]) {
      expect(
        scoreFinanceVerdict({
          ...base,
          accountIds: ["a"],
          state: "okay",
          snapshots: days.map((day) => snap("a", day, 100)),
        }).outcome,
      ).toBe("unmeasured");
    }
  });
  it("is unmeasured without a balance for every account and day", () => {
    expect(
      scoreFinanceVerdict({ ...base, state: "okay", snapshots: [snap("a", "2026-12-01", 1)] }),
    ).toEqual({ outcome: "unmeasured", actualLowestCents: null });
    expect(
      scoreFinanceVerdict({
        ...base,
        state: "okay",
        snapshots: [snap("a", "2026-12-01", 1), snap("b", "2026-12-01", null)],
      }).outcome,
    ).toBe("unmeasured");
    expect(
      scoreFinanceVerdict({ ...base, untilDate: "2026-11-01", state: "okay", snapshots: [] }),
    ).toEqual({ outcome: "unmeasured", actualLowestCents: null });
  });
});

describe("financeForecastScorecard", () => {
  it("reports a hit rate only from measured verdicts", () => {
    expect(financeForecastScorecard(["hit", "miss", "hit", "unmeasured"])).toEqual({
      scored: 3,
      verdictHitRate: 2 / 3,
      unmeasured: 1,
    });
    expect(financeForecastScorecard(["unmeasured"])).toEqual({
      scored: 0,
      verdictHitRate: null,
      unmeasured: 1,
    });
  });
});
