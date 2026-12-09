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
  description = "Transfer",
): TransferLeg => ({
  id,
  accountId,
  amountCents,
  currencyCode: "USD",
  date,
  description,
  direction,
});

const accounts = [
  { id: "pay", name: "Paycheck", mask: "1111" },
  { id: "bills", name: "Bills", mask: "2222" },
  { id: "fun", name: "Fun money", mask: "3333" },
  { id: "card", name: "Rewards card", mask: "4444" },
];

describe("matchTransferLadder", () => {
  it("pairs a unique exact pair and a card payment", () => {
    expect(
      matchTransferLadder({
        accounts,
        legs: [
          leg("o1", "pay", "out", 5_000),
          leg("i1", "bills", "in", 5_000, "2026-12-02"),
          leg("o2", "bills", "out", 9_000, "2026-12-03", "CARD PAYMENT"),
          leg("i2", "card", "in", 9_000, "2026-12-03", "PAYMENT THANK YOU"),
        ],
      }),
    ).toEqual([
      { rung: "exact_pair", outIds: ["o1"], inIds: ["i1"] },
      { rung: "exact_pair", outIds: ["o2"], inIds: ["i2"] },
    ]);
  });

  it("settles ties between interchangeable legs by date", () => {
    expect(
      matchTransferLadder({
        accounts,
        legs: [
          leg("o2", "pay", "out", 1_000, "2026-12-02"),
          leg("o1", "pay", "out", 1_000, "2026-12-01"),
          leg("i1", "bills", "in", 1_000, "2026-12-01"),
          leg("i2", "bills", "in", 1_000, "2026-12-02"),
        ],
      }),
    ).toEqual([
      { rung: "exact_pair", outIds: ["o1"], inIds: ["i1"] },
      { rung: "exact_pair", outIds: ["o2"], inIds: ["i2"] },
    ]);
  });

  it("leaves a pair with rivals on different accounts unless a route or name proves it", () => {
    const legs = [
      leg("o1", "pay", "out", 2_500),
      leg("i1", "bills", "in", 2_500),
      leg("i2", "fun", "in", 2_500),
    ];
    expect(matchTransferLadder({ accounts, legs })).toEqual([]);
    expect(
      matchTransferLadder({
        accounts,
        legs,
        knownRoutes: [{ fromAccountId: "pay", toAccountId: "fun" }],
      }),
    ).toEqual([{ rung: "known_route", outIds: ["o1"], inIds: ["i2"] }]);
    expect(
      matchTransferLadder({
        accounts,
        legs: [
          leg("o1", "pay", "out", 2_500, "2026-12-01", "Transfer to Bills ...2222"),
          ...legs.slice(1),
        ],
      }),
    ).toEqual([{ rung: "counterparty_identity", outIds: ["o1"], inIds: ["i1"] }]);
    // A rival outflow on another account makes an inflow ambiguous as well.
    expect(
      matchTransferLadder({
        accounts,
        legs: [
          leg("o1", "pay", "out", 700),
          leg("o2", "fun", "out", 700),
          leg("i1", "bills", "in", 700),
        ],
      }),
    ).toEqual([]);
  });

  it("marks a repeated exact pair on a confirmed route as a known route", () => {
    expect(
      matchTransferLadder({
        accounts,
        legs: [leg("o1", "pay", "out", 100), leg("i1", "bills", "in", 100)],
        knownRoutes: [{ fromAccountId: "pay", toAccountId: "bills" }],
      }),
    ).toEqual([{ rung: "known_route", outIds: ["o1"], inIds: ["i1"] }]);
  });

  it("matches a payday fan-out and a gather by their sum", () => {
    expect(
      matchTransferLadder({
        accounts,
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
        accounts,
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
          { rung: "known_route", outIds: ["c"], inIds: ["matched-earlier"] },
        ],
      ),
    ).toEqual({ candidates: 4, resolvable: { exact_pair: 2, known_route: 1 }, remaining: 1 });
  });
});
