// @vitest-environment jsdom
import type { FinanceProviderTransactionEvidence } from "@personal-os/domain";
import { matchedSource, recordedDirection } from "./transfer-facts";

const tx = {
  id: "tx",
  accountId: "account",
  amount: 24.5,
  currencyCode: null,
  updatedAt: "v1",
  date: "2026-12-01",
  direction: "transfer" as const,
};
const current = { ...tx, version: 3 };
const evidence: FinanceProviderTransactionEvidence = {
  coverage: "complete",
  reason: "exhausted",
  snapshotConsistency: "not_atomic",
  observedAt: "2026-12-02T00:00:00Z",
  providerUpdatedAt: null,
  entries: [
    {
      status: "found",
      transactionId: tx.id,
      accountId: tx.accountId,
      accountRevision: "1",
      transactionRevision: "3",
      currencyCode: "CAD",
      date: tx.date,
      sourceAmount: 24.5,
      normalizedAmount: 24.5,
      economicDirection: "outflow",
    },
  ],
};
const entry = evidence.entries[0];
if (!entry) throw Error("Missing fixture");
it("uses signed bank direction first, never the magnitude of a transfer", () => {
  expect(recordedDirection(tx)).toBeUndefined();
  expect(recordedDirection({ ...tx, direction: "income" })).toBe("income");
  expect(recordedDirection({ ...tx, direction: "income", providerDirection: "expense" })).toBe(
    "expense",
  );
  expect(matchedSource(tx, current, evidence)).toEqual({
    direction: "expense",
    currencyCode: "CAD",
  });
  expect(
    matchedSource(tx, current, {
      ...evidence,
      entries: [{ ...entry, sourceAmount: -24.5, economicDirection: "inflow" }],
    }),
  ).toEqual({ direction: "income", currencyCode: "CAD" });
});
it("rejects non-atomic changes, conflicting evidence and incomplete reads", () => {
  for (const changes of [
    { id: "stale" },
    { accountId: "another" },
    { version: 4 },
    { updatedAt: "v2" },
    { date: "2026-11-30" },
    { amount: 3 },
    { currencyCode: "USD" },
    { providerDirection: "income" as const },
  ])
    expect(matchedSource(tx, { ...current, ...changes }, evidence)).toBeNull();
  for (const changes of [
    { transactionId: "other" },
    { accountId: "wrong" },
    { date: null },
    { sourceAmount: 0 },
    { sourceAmount: -24.5 },
    { normalizedAmount: 4900 },
    { currencyCode: null },
    { status: "conflict" as const },
    { economicDirection: "unknown" as const },
  ])
    expect(
      matchedSource(tx, current, { ...evidence, entries: [{ ...entry, ...changes }] }),
    ).toBeNull();
  for (const changes of [
    { coverage: "partial" as const },
    { reason: "deadline" as const },
    { entries: [] },
    { entries: [entry, entry] },
  ])
    expect(matchedSource(tx, current, { ...evidence, ...changes })).toBeNull();
});
