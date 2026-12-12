import { describe, expect, it } from "vitest";
import { balanceMovementEffect, reconcileAccountBalance } from "./balance-reconciliation.js";

const snap = (observedOn: string, balanceCents: number | null) => ({ observedOn, balanceCents });
const move = (date: string, effectCents: number, pending = false) => ({
  date,
  effectCents,
  pending,
});

/** A small deterministic generator, so the property runs are repeatable. */
function rng(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

describe("reconcileAccountBalance", () => {
  it("reconciles when posted movement explains every change", () => {
    expect(
      reconcileAccountBalance({
        accountId: "a",
        snapshots: [
          snap("2026-12-01", 10_000),
          snap("2026-12-03", 7_500),
          snap("2026-12-05", 9_500),
        ],
        movements: [
          move("2026-12-02", -2_500),
          move("2026-12-04", 2_000),
          move("2026-12-05", -10, true),
        ],
      }),
    ).toEqual({ state: "reconciled", accountId: "a", from: "2026-12-01", through: "2026-12-05" });
  });

  it("names the window and size of a gap", () => {
    expect(
      reconcileAccountBalance({
        accountId: "a",
        snapshots: [
          snap("2026-12-01", 10_000),
          snap("2026-12-03", 10_000),
          snap("2026-12-05", 4_000),
        ],
        movements: [move("2026-12-04", -1_000)],
      }),
    ).toEqual({
      state: "broken",
      accountId: "a",
      from: "2026-12-03",
      through: "2026-12-05",
      gapCents: -5_000,
    });
  });

  it("uses each day's last snapshot and says when it cannot tell", () => {
    expect(
      reconcileAccountBalance({
        accountId: "a",
        snapshots: [snap("2026-12-01", 1), snap("2026-12-01", 2)],
        movements: [],
      }),
    ).toEqual({ state: "unverifiable", accountId: "a", reason: "too_few_snapshots" });
    expect(
      reconcileAccountBalance({
        accountId: "a",
        snapshots: [snap("2026-12-01", null), snap("2026-12-02", 2)],
        movements: [],
      }),
    ).toEqual({ state: "unverifiable", accountId: "a", reason: "balance_unknown" });
    expect(
      reconcileAccountBalance({
        accountId: "a",
        snapshots: [snap("2026-12-01", 100), snap("2026-12-02", 150)],
        movements: [],
        toleranceCents: 50,
      }).state,
    ).toBe("reconciled");
  });

  it("tolerates one cent but refuses a larger gap", () => {
    for (const gap of [1, 2, 99, 101])
      expect(
        reconcileAccountBalance({
          accountId: "a",
          snapshots: [snap("2026-12-01", 0), snap("2026-12-02", gap)],
          movements: [],
        }).state,
      ).toBe(gap === 1 ? "reconciled" : "broken");
  });
  it("finds an injected gap window in synthetic ledgers", () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const random = rng(seed);
      let balance = 100_000;
      const snapshots = [snap("2026-01-01", balance)];
      const movements = [];
      const gapDay = 2 + Math.floor(random() * 25);
      for (let day = 2; day <= 28; day += 1) {
        const date = `2026-01-${String(day).padStart(2, "0")}`;
        const effect = Math.round((random() - 0.6) * 20_000);
        movements.push(move(date, effect));
        balance += effect;
        // A transaction the bank applied but the ledger never received.
        if (day === gapDay) balance -= 7_777;
        snapshots.push(snap(date, balance));
      }
      const result = reconcileAccountBalance({ accountId: "a", snapshots, movements });
      const gapDate = `2026-01-${String(gapDay).padStart(2, "0")}`;
      expect(result).toMatchObject({ state: "broken", through: gapDate, gapCents: -7_777 });
    }
  });
});

describe("balanceMovementEffect", () => {
  const item = (direction: string, providerDirection: "expense" | "income" | null = null) => ({
    amountCents: -1_250,
    direction,
    providerDirection,
  });
  it("lowers a cash balance for spending and raises it for income", () => {
    expect(balanceMovementEffect("cash", item("expense"))).toBe(-1_250);
    expect(balanceMovementEffect("cash", item("income"))).toBe(1_250);
    expect(balanceMovementEffect("cash", item("transfer", "income"))).toBe(1_250);
  });
  it("raises what is owed on a card for spending", () => {
    expect(balanceMovementEffect("debt", item("expense"))).toBe(1_250);
    expect(balanceMovementEffect("debt", item("transfer", "income"))).toBe(-1_250);
  });
});
