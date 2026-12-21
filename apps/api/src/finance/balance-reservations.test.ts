import { balanceReservation, protectedCashFloor } from "./balance-reservations.js";

const at = new Date("2026-12-10T12:00:00Z");
const account = {
  id: "cash",
  userId: "owner",
  balance: 50_000,
  currencyCode: "USD",
  contextualRevision: 1n,
  ownershipType: "individual" as const,
  ownershipShareBps: 10_000,
};
const basis = {
  id: "basis",
  userId: "owner",
  accountId: "cash",
  currencyCode: "USD",
  amountCents: 50_000,
  accountContextualRevision: 1n,
  asOf: at,
  recordedAt: at,
  validUntil: at,
  protectedFloorCents: 10_000,
};
const ref = {
  userId: "owner",
  basisId: "basis",
  recordedAt: at,
  transactionId: "hold",
  transactionContextualRevision: 1n,
  reimbursementRelationshipRevision: 1n,
  reflection: "included",
};
const hold = {
  id: "hold",
  accountId: "cash",
  userId: "owner",
  currencyCode: "USD",
  contextualRevision: 1n,
  reimbursementRelationshipRevision: 1n,
  amount: 10_000,
  pending: true,
  direction: "expense" as const,
  providerDirection: null,
};

it.each([
  ["expense", "included", 0],
  ["expense", "not_included", 10_000],
  ["income", "included", 10_000],
  ["income", "not_included", 0],
] as const)("reserves unsettled %s when %s", (direction, reflection, cents) => {
  expect(
    balanceReservation(account, { ...hold, direction }, basis, { ...ref, reflection }, at),
  ).toMatchObject({ reservation: { cents } });
});

it("uses the owner's share and rejects changed or inaccessible evidence", () => {
  const reserve = balanceReservation(
    { ...account, ownershipShareBps: 5_000 },
    { ...hold, direction: "income" },
    basis,
    ref,
    at,
  );
  expect(reserve).toMatchObject({ reservation: { cents: 5_000 } });
  for (const stale of [
    undefined,
    { ...basis, amountCents: 10_000 },
    { ...basis, accountContextualRevision: 2n },
    { ...basis, validUntil: new Date(at.getTime() - 1) },
    { ...basis, userId: "other" },
  ])
    expect(balanceReservation(account, hold, stale, ref, at)).toEqual({ reason: "balance_review" });
  for (const unknown of [
    undefined,
    { ...ref, transactionContextualRevision: 2n },
    { ...ref, reimbursementRelationshipRevision: 2n },
    { ...ref, reflection: "unknown" },
    { ...ref, basisId: "old" },
    { ...ref, userId: "other" },
  ])
    expect(balanceReservation(account, hold, basis, unknown, at)).toEqual({
      reason: "balance_review",
    });
  expect(balanceReservation(account, { ...hold, currencyCode: "CAD" }, basis, ref, at)).toEqual({
    reason: "missing_source",
  });
  expect(
    balanceReservation(
      account,
      { ...hold, pending: false },
      basis,
      { ...ref, reflection: "not_included" },
      at,
    ),
  ).toEqual({ reason: "balance_review" });
});

it("distinguishes an absent floor from a confirmed amount or a stale floor", () => {
  expect(protectedCashFloor([account], new Map(), at)).toBeUndefined();
  const sources = new Map([[account.id, basis]]);
  expect(protectedCashFloor([account], sources, at)).toBe(10_000);
  expect(protectedCashFloor([account], sources, new Date(at.getTime() + 1))).toBeNull();
  expect(protectedCashFloor([account, { ...account, id: "other" }], sources, at)).toBeNull();
});
