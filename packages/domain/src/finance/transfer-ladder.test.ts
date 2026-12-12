import { describe, expect, it } from "vitest";
import {
  matchTransferLadder,
  summarizeTransferLadder,
  type TransferLeg,
} from "./transfer-ladder.js";

const leg = (
  id: string,
  accountId: string,
  direction: "in" | "out",
  amountCents: number,
  date = "2026-12-01",
): TransferLeg => ({
  id,
  accountId,
  amountCents,
  currencyCode: "USD",
  date,

  direction,
});

describe("matchTransferLadder", () => {
  it("requires a unique pair in both directions, including same-account ties", () => {
    const a = leg("a", "pay", "out", 100),
      b = leg("b", "bills", "in", 100);
    expect(matchTransferLadder({ legs: [a, b] })).toEqual([
      { rung: "exact_pair", outIds: ["a"], inIds: ["b"] },
    ]);
    for (const rival of [
      { ...a, id: "c" },
      { ...b, id: "c", accountId: "fun" },
    ])
      expect(matchTransferLadder({ legs: [rival, b, a] })).toEqual([]);
  });
  it("rejects competing wholes, overlapping pairs and splits during exact upkeep", () => {
    const legs = [
      leg("a", "pay", "out", 100),
      leg("b", "bills", "in", 40),
      leg("c", "fun", "in", 60),
    ];
    expect(matchTransferLadder({ legs, exactOnly: true })).toEqual([]);
    for (const rival of [leg("d", "other", "out", 100), leg("e", "other", "in", 100)])
      expect(matchTransferLadder({ legs: [...legs, rival] })).toEqual([]);
  });
  it("matches a payday fan-out and a gather by their sum", () => {
    expect(
      matchTransferLadder({
        legs: [
          leg("pay-out", "pay", "out", 10_000),
          leg("to-bills", "bills", "in", 6_000),
          leg("to-fun", "fun", "in", 4_000),
          leg("from-bills", "bills", "out", 300, "2026-12-05"),
          leg("from-fun", "fun", "out", 200, "2026-12-05"),
          leg("into-pay", "pay", "in", 500, "2026-12-05"),
        ],
      }),
    ).toEqual([
      { rung: "one_to_many", outIds: ["pay-out"], inIds: ["to-bills", "to-fun"] },
      { rung: "one_to_many", outIds: ["from-bills", "from-fun"], inIds: ["into-pay"] },
    ]);
  });

  it("leaves a fan-out with two possible splits, one-sided legs and legs without a currency", () => {
    expect(
      matchTransferLadder({
        legs: [
          leg("whole", "pay", "out", 1_000),
          leg("a", "bills", "in", 400),
          leg("b", "fun", "in", 600),
          leg("c", "card", "in", 600),
          leg("lonely", "pay", "out", 77, "2026-12-09"),
          { ...leg("nocur", "pay", "out", 5), currencyCode: null },
          { ...leg("nocur-in", "bills", "in", 5), currencyCode: null },
        ],
      }),
    ).toEqual([]);
  });
});

describe("summarizeTransferLadder", () => {
  it("counts candidate legs each rung would resolve and what is left", () => {
    expect(
      summarizeTransferLadder(
        ["a", "b", "c", "d"],
        [
          { rung: "exact_pair", outIds: ["a"], inIds: ["b"] },
          { rung: "one_to_many", outIds: ["c"], inIds: ["matched-earlier"] },
        ],
      ),
    ).toEqual({ candidates: 4, resolvable: { exact_pair: 2, one_to_many: 1 }, remaining: 1 });
  });
});
