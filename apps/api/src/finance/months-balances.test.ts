import { describe, expect, it } from "vitest";
import {
  accountBalanceAt,
  type MonthAccount,
  type MonthMovement,
  netWorthAt,
} from "./months-balances.js";

const checking: MonthAccount = {
  id: "checking",
  kind: "cash",
  provider: "plaid",
  balance: 90_000,
  ownershipType: "individual",
  ownershipShareBps: 10_000,
};
const card: MonthAccount = { ...checking, id: "card", kind: "debt", balance: 20_000 };
const move = (
  accountId: string,
  date: string,
  direction: MonthMovement["direction"],
  cents: number,
): MonthMovement => ({ accountId, date, direction, cents });
const seen = (accountId: string, date: string, balanceCents: number) => ({
  accountId,
  date,
  balanceCents,
});

describe("an account's balance on a past day", () => {
  const moves = [
    move("checking", "2026-09-02", "in", 100_000),
    move("checking", "2026-10-15", "out", 30_000),
    move("checking", "2026-11-20", "in", 10_000),
    move("checking", "2026-12-20", "out", 5_000),
  ];

  it("works back from the first reported balance, and prefers a reported one", () => {
    const at = accountBalanceAt(
      checking,
      [seen("checking", "2026-12-10", 95_000), seen("checking", "2026-12-22", 90_000)],
      moves,
      [],
    );
    expect(at("2026-12-22")).toEqual({ cents: 90_000, workedOut: false });
    expect(at("2026-12-15")).toEqual({ cents: 95_000, workedOut: false });
    expect(at("2026-11-30")).toEqual({ cents: 95_000, workedOut: true });
    expect(at("2026-10-31")).toEqual({ cents: 85_000, workedOut: true });
    // Older than anything the bank sent, and it held money then.
    expect(at("2026-08-31")).toBeNull();
  });

  it("knows a new account held nothing", () => {
    const at = accountBalanceAt(
      checking,
      [seen("checking", "2026-12-10", 10_000)],
      [move("checking", "2026-12-02", "in", 10_000)],
      [],
    );
    expect(at("2026-11-30")).toEqual({ cents: 0, workedOut: true });
  });

  it("raises what a card owes with a purchase and lowers it with a payment", () => {
    const at = accountBalanceAt(
      card,
      [seen("card", "2026-12-10", 20_000)],
      [
        move("card", "2026-10-01", "out", 1),
        move("card", "2026-12-02", "out", 15_000),
        move("card", "2026-12-05", "in", 40_000),
      ],
      [],
    );
    expect(at("2026-11-30")).toEqual({ cents: 45_000, workedOut: true });
  });

  it("refuses when transactions don't explain the balances, days are missing, or markets moved it", () => {
    const later = [seen("checking", "2026-12-10", 95_000), seen("checking", "2026-12-22", 70_000)];
    expect(accountBalanceAt(checking, later, moves, [])("2026-11-30")).toBeNull();
    const one = later.slice(0, 1);
    const gap = [{ from: "2026-11-10", through: "2026-11-12" }];
    expect(accountBalanceAt(checking, one, moves, gap)("2026-10-31")).toBeNull();
    expect(accountBalanceAt(checking, one, moves, gap)("2026-11-30")).toMatchObject({
      cents: 95_000,
    });
    const fund = { ...checking, kind: "investment" as const };
    expect(accountBalanceAt(fund, one, moves, [])("2026-11-30")).toBeNull();
    // Posted two days after the balance moved.
    const slow = [...moves.slice(0, 3), move("checking", "2026-12-24", "out", 5_000)];
    const read = [seen("checking", "2026-12-10", 95_000), seen("checking", "2026-12-22", 90_000)];
    expect(accountBalanceAt(checking, read, slow, [])("2026-11-30")).toMatchObject({
      workedOut: true,
    });
  });

  it("holds an account kept by hand at its value", () => {
    const at = accountBalanceAt({ ...checking, provider: "manual" }, [], [], []);
    expect(at("2020-01-31")).toEqual({ cents: 90_000, workedOut: false });
    expect(accountBalanceAt({ ...checking, balance: null }, [], [], [])("2020-01-31")).toBeNull();
  });
});

it("adds what is owned, takes off what is owed, and says nothing when a part is unknown", () => {
  const input = {
    accounts: [
      checking,
      { ...card, ownershipShareBps: 5_000 },
      { ...checking, id: "empty", balance: null },
      { ...checking, id: "unknown", ownershipType: "unknown" as const },
    ],
    snapshots: [
      seen("checking", "2026-11-30", 80_000),
      seen("checking", "2026-12-20", 90_000),
      seen("card", "2026-12-01", 20_000),
    ],
    movements: [move("card", "2026-10-02", "out", 20_000)],
    gaps: [],
    dates: ["2026-10-31", "2026-11-30", "2026-12-22"],
  };
  expect(netWorthAt(input)).toEqual([
    null,
    { cents: 70_000, workedOut: true },
    { cents: 80_000, workedOut: false },
  ]);
  expect(netWorthAt({ ...input, accounts: [] })).toEqual([null, null, null]);
});
