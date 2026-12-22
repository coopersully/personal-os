import { describe, expect, it } from "vitest";
import {
  financeBalanceMovementEffect,
  financeBalanceReconciliationStart,
  financePeriodBalanceWindow,
  financePeriodProvableOn,
  reconcileFinanceAccountBalance,
  reconcileFinanceBalancePeriod,
} from "./balance-reconciliation.js";

const snap = (
  observedOn: string,
  balanceCents: number | null,
  hour = "12",
  currencyCode = "USD",
) => ({
  observedOn,
  observedAt: `${observedOn}T${hour}:00:00.000Z`,
  balanceCents,
  currencyCode,
});
const base = { accountId: "a", accountKind: "cash", currencyCode: "USD", today: "2026-12-17" };

describe("reconcileFinanceAccountBalance", () => {
  it("reconciles when posted movements explain the balance change", () => {
    expect(
      reconcileFinanceAccountBalance({
        ...base,
        snapshots: [snap("2026-12-01", 10_000), snap("2026-12-10", 7_500)],
        movements: [
          { date: "2026-12-01", effectCents: -999, pending: false },
          { date: "2026-12-05", effectCents: -3_000, pending: false },
          { date: "2026-12-08", effectCents: 500, pending: false },
          { date: "2026-12-09", effectCents: -100, pending: true },
        ],
      }),
    ).toEqual({ state: "reconciled", accountId: "a", from: "2026-12-01", through: "2026-12-10" });
  });

  it("names the unexplained gap and uses each day's last snapshot", () => {
    expect(
      reconcileFinanceAccountBalance({
        ...base,
        snapshots: [
          snap("2026-12-02", 10_000, "23"),
          snap("2026-12-02", 1, "01"),
          snap("2026-12-12", 4_000),
        ],
        movements: [{ date: "2026-12-05", effectCents: -1_000, pending: false }],
      }),
    ).toEqual({
      state: "broken",
      accountId: "a",
      from: "2026-12-02",
      through: "2026-12-12",
      gapCents: -5_000,
    });
  });

  it("tolerates a one-cent rounding difference", () => {
    expect(
      reconcileFinanceAccountBalance({
        ...base,
        snapshots: [snap("2026-12-01", 1_000), snap("2026-12-03", 1_001)],
        movements: [],
      }).state,
    ).toBe("reconciled");
  });

  it("leaves unsettled days and days outside the window out", () => {
    expect(
      reconcileFinanceAccountBalance({
        ...base,
        snapshots: [snap("2026-11-01", 0), snap("2026-12-14", 1_000), snap("2026-12-16", 5)],
        movements: [],
      }),
    ).toEqual({ state: "unverifiable", accountId: "a", reason: "too_few_snapshots" });
    expect(financeBalanceReconciliationStart("2026-12-17")).toBe("2026-11-12");
  });

  it("cannot verify unknown balances, kinds, currencies or directions", () => {
    const pair = [snap("2026-12-01", 1_000), snap("2026-12-05", 900)];
    const reason = (input: Partial<Parameters<typeof reconcileFinanceAccountBalance>[0]>) => {
      const result = reconcileFinanceAccountBalance({
        ...base,
        snapshots: pair,
        movements: [],
        ...input,
      });
      return result.state === "unverifiable" ? result.reason : result.state;
    };
    expect(reason({ accountKind: "investment" })).toBe("unsupported_kind");
    expect(reason({ snapshots: [snap("2026-12-01", null), snap("2026-12-05", 1)] })).toBe(
      "balance_unknown",
    );
    expect(reason({ currencyCode: "CAD" })).toBe("currency_changed");
    expect(reason({ currencyCode: null })).toBe("currency_changed");
    expect(reason({ movements: [{ date: "2026-12-03", effectCents: null, pending: false }] })).toBe(
      "direction_unknown",
    );
  });
});

describe("financeBalanceMovementEffect", () => {
  it("signs movements in the balance's own sense", () => {
    const item = (direction: string, providerDirection: "expense" | "income" | null = null) => ({
      amountCents: -2_500,
      direction,
      providerDirection,
    });
    expect(financeBalanceMovementEffect("cash", item("expense"))).toBe(-2_500);
    expect(financeBalanceMovementEffect("cash", item("income"))).toBe(2_500);
    expect(financeBalanceMovementEffect("debt", item("expense"))).toBe(2_500);
    expect(financeBalanceMovementEffect("debt", item("transfer", "income"))).toBe(-2_500);
    expect(financeBalanceMovementEffect("cash", item("transfer"))).toBeNull();
  });
});

describe("reconcileFinanceBalancePeriod", () => {
  const spend = { date: "2026-12-20", effectCents: -2_000, pending: false };
  const period = (input: Partial<Parameters<typeof reconcileFinanceBalancePeriod>[0]> = {}) =>
    reconcileFinanceBalancePeriod({
      accountKind: "cash",
      currencyCode: "USD",
      from: "2026-12-01",
      through: "2026-12-31",
      today: "2027-01-12",
      snapshots: [snap("2026-11-30", 10_000), snap("2027-01-03", 8_000)],
      movements: [spend],
      ...input,
    });

  it("names the days that can prove a month", () => {
    expect(financePeriodBalanceWindow({ from: "2026-12-01", through: "2026-12-31" })).toEqual({
      from: "2026-11-21",
      through: "2027-01-10",
    });
    expect(financePeriodProvableOn("2026-12-31")).toBe("2027-01-04");
  });

  it("proves a month when balances around it agree with every posted movement", () => {
    expect(period()).toMatchObject({
      state: "reconciled",
      opening: { observedOn: "2026-11-30" },
      closing: { observedOn: "2027-01-03" },
    });
    expect(period({ movements: [spend, { ...spend, pending: true }] }).state).toBe("reconciled");
    expect(period({ movements: [] })).toEqual({ state: "broken" });
  });

  it("tolerates one day's posting delay but not a transaction that never arrives", () => {
    const later = [snap("2027-01-04", 8_000), snap("2027-01-05", 7_000)];
    expect(period({ snapshots: [snap("2026-11-30", 10_000), ...later] })).toMatchObject({
      state: "reconciled",
      closing: { observedOn: "2027-01-04" },
    });
    expect(period({ snapshots: [snap("2026-11-30", 9_000), ...later.slice(0, 1)] }).state).toBe(
      "broken",
    );
  });

  it("waits for settled balances on both sides", () => {
    expect(period({ today: "2027-01-04" })).toEqual({
      state: "unverifiable",
      reason: "closing_balance_missing",
    });
    expect(period({ snapshots: [snap("2027-01-03", 8_000)] })).toEqual({
      state: "unverifiable",
      reason: "opening_balance_missing",
    });
    expect(
      period({ snapshots: [snap("2026-11-30", null), snap("2027-01-03", 8_000)] }),
    ).toMatchObject({ reason: "opening_balance_missing" });
    expect(period({ currencyCode: null })).toMatchObject({ reason: "opening_balance_missing" });
  });

  it("never proves accounts or movements it cannot measure", () => {
    expect(period({ accountKind: "investment" })).toEqual({
      state: "unverifiable",
      reason: "unsupported_kind",
    });
    expect(period({ movements: [{ ...spend, effectCents: null }] })).toEqual({
      state: "unverifiable",
      reason: "direction_unknown",
    });
  });
});
