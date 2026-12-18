import type { FinanceLedgerHealth } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { financeLedgerEvidence } from "./ledger-checks.js";

const health: FinanceLedgerHealth = {
  asOf: "2026-12-18T12:00:00Z",
  balanceOnlyAccounts: 0,
  candidateTransfers: 0,
  missingProvenance: 0,
  pendingTransactions: 0,
  possibleDuplicates: 0,
  staleAccounts: 0,
  unresolvedReviews: 0,
  repairSuggestions: [],
};
const accounts = [{ id: "cash", name: "Checking", currencyCode: "USD" }];

describe("ledger evidence presentation", () => {
  it("does not call an older server's missing evidence a verified zero", () => {
    const result = financeLedgerEvidence(health, accounts);
    expect(result.coverage).toBe("incomplete");
    expect(result.balances.message).toContain("unavailable");
    expect(result.forecast.description).toContain("unavailable");
  });
  it("keeps the signed account gap, settled window and broken state", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        balanceReconciliation: [
          {
            state: "broken",
            accountId: "cash",
            gapCents: -1234,
            from: "2026-12-01",
            through: "2026-12-16",
          },
        ],
      },
      accounts,
    );
    expect(result.coverage).toBe("broken");
    expect(result.balances.rows[0]).toMatchObject({
      title: "Checking · Account cash",
      status: "Balance mismatch",
    });
    expect(result.balances.rows[0]?.description).toContain("2026-12-01 through 2026-12-16");
    expect(result.balances.rows[0]?.description).toContain("-12.34 USD");
  });
  it("distinguishes insufficient history, incomplete facts and unknown future reasons", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        balanceReconciliation: [
          { state: "unverifiable", accountId: "cash", reason: "too_few_snapshots" },
          { state: "unverifiable", accountId: "other", reason: "direction_unknown" },
          { state: "unverifiable", accountId: "new", reason: "future_reason" },
          { state: "unverifiable", accountId: "reserved", reason: "constructor" },
        ],
      },
      accounts,
    );
    expect(result.coverage).toBe("incomplete");
    expect(result.balances.rows.map((row) => row.status)).toEqual([
      "Insufficient settled history",
      "Evidence incomplete",
      "Evidence unavailable",
      "Evidence unavailable",
    ]);
    expect(result.balances.rows[2]?.title).toBe("Account new");
    expect(result.balances.rows[2]?.description).toContain("could not be verified");
  });
  it("never invents currency or hides a measured zero gap", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        balanceReconciliation: [
          {
            state: "broken",
            accountId: "missing",
            gapCents: 120,
            from: "2026-12-01",
            through: "2026-12-16",
          },
          { state: "reconciled", accountId: "cash", from: "2026-12-01", through: "2026-12-16" },
        ],
      },
      accounts,
    );
    expect(result.balances.rows[0]?.description).toContain("+1.20 (currency unknown)");
    expect(result.balances.rows[1]?.status).toBe("Reconciled");
    expect(result.balances.rows[1]?.description).toContain("within 0.01");
  });
  it("reports zero measured hits separately from missing measurements and pending periods", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        forecastAccuracy: {
          scored: 2,
          hits: 0,
          hitRate: 0,
          unmeasured: 3,
          pending: 4,
        },
      },
      accounts,
    );
    expect(result.forecast.counts).toEqual([
      { title: "Hits", value: "0" },
      { title: "Misses", value: "2" },
      { title: "Unmeasured periods", value: "3" },
      { title: "Pending periods", value: "4" },
    ]);
    expect(result.forecast.description).toContain("0%");
    expect(result.forecast.description).toContain("Pending periods are awaiting a score");
  });
  it("does not show an accuracy percentage without scored periods", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        balanceReconciliation: [],
        forecastAccuracy: {
          scored: 0,
          hits: 0,
          hitRate: null,
          unmeasured: 1,
          pending: 2,
        },
      },
      accounts,
    );
    expect(result.coverage).toBe("incomplete");
    expect(result.forecast.description).toContain("No measured periods yet");
    expect(result.forecast.description).not.toContain("0%");
    expect(result.forecast.description).toContain("independent bank balance evidence");
  });
  it("only calls balance evidence reconciled for a nonempty fully verified set", () => {
    const result = financeLedgerEvidence(
      {
        ...health,
        balanceReconciliation: [
          { state: "reconciled", accountId: "cash", from: "2026-12-01", through: "2026-12-16" },
        ],
      },
      accounts,
    );
    expect(result.coverage).toBe("reconciled");
  });
});

it("distinguishes same-name accounts by institution and masked suffix or identity", () => {
  const result = financeLedgerEvidence(
    {
      ...health,
      balanceReconciliation: [
        { state: "unverifiable", accountId: "a", reason: "too_few_snapshots" },
        { state: "unverifiable", accountId: "b", reason: "too_few_snapshots" },
        { state: "unverifiable", accountId: "c", reason: "too_few_snapshots" },
      ],
    },
    [
      {
        id: "a",
        name: "Checking",
        institution: "Bank One",
        accountMask: "1234",
        currencyCode: "USD",
      },
      {
        id: "b",
        name: "Checking",
        institution: "Bank Two",
        accountMask: "9876",
        currencyCode: "USD",
      },
      { id: "c", name: "Checking", institution: "Bank One", currencyCode: "USD" },
    ],
  );
  expect(result.balances.rows.map((row) => row.title)).toEqual([
    "Checking · Bank One · ••1234",
    "Checking · Bank Two · ••9876",
    "Checking · Bank One · Account c",
  ]);
});
