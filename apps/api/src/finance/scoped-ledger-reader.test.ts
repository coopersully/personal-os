import {
  type Database,
  financeAccounts,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  users,
} from "@personal-os/database";
import {
  financeScopedLedgerReadLimit as limit,
  readScopedFinanceLedger,
} from "./scoped-ledger-reader.js";

const owner = crypto.randomUUID(),
  accountId = crypto.randomUUID(),
  id = crypto.randomUUID();
const scope = { accountIds: [accountId], from: "2026-11-01", through: "2026-11-30" };
const seed = { id, accountId, amount: 500, direction: "expense" };
const payment = { ...seed, providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" };
const unavailable = { state: "unavailable", reason: "ledger_bound_exceeded" };
const many = (size = limit + 1) =>
  Array.from({ length: size }, () => ({ id: crypto.randomUUID() }));

// Exercise dependency expansion independently of PostgreSQL fixtures. Cap every
// supplied result at the requested page size, including one-row over-read probes.
function read(tables: Map<unknown, object[]>, initial: object[] = [seed]) {
  let initialPage = true;
  const db = {
    select() {
      return {
        from(table: unknown) {
          const query = {
            where: () => query,
            orderBy: () => query,
            groupBy: () => query,
            limit: (requested: number) => {
              if (table === financeTransactions && initialPage) {
                initialPage = false;
                return initial.slice(0, requested);
              }
              const defaults =
                table === users
                  ? [{ planningTimezone: "UTC" }]
                  : table === financeTransactions
                    ? initial
                    : table === financeAccounts
                      ? [{ id: accountId }]
                      : [];
              return (tables.get(table) ?? defaults).slice(0, requested);
            },
          };
          return query;
        },
      };
    },
  } as unknown as Pick<Database, "select">;
  return readScopedFinanceLedger(db, owner, scope);
}

describe("bounded scoped ledger dependency expansion", () => {
  it("requires the owner and every declared account before returning even an empty period", async () => {
    const missing = { state: "unavailable", reason: "ledger_evidence_incomplete" };
    await expect(read(new Map([[users, []]]), [])).resolves.toEqual(missing);
    await expect(read(new Map([[financeAccounts, []]]), [])).resolves.toEqual(missing);
    await expect(read(new Map(), [])).resolves.toMatchObject({
      state: "complete",
      ledger: { transactions: [] },
    });
  });
  it("does not certify a partial set of possible card payment counterparts", async () => {
    const candidates = many();
    await expect(read(new Map([[financeTransactions, candidates]]), [payment])).resolves.toEqual(
      unavailable,
    );
    // The originating debit and the other rows together exceed the limit.
    await expect(
      read(new Map([[financeTransactions, [payment, ...candidates.slice(2)]]]), [
        payment,
        { ...seed, id: crypto.randomUUID() },
      ]),
    ).resolves.toEqual(unavailable);
  });
  it.each([
    ["pending replacements", financeTransactions],
    ["allocation history", financeTransactionAllocations],
    ["claim history", financeReimbursements],
    ["receipt history", financeReimbursementMatches],
    ["linked events", financeTransactionRelationships],
  ] as const)("fails closed on an oversized collection of %s", async (_, table) => {
    const tables = new Map<unknown, object[]>();
    if (table === financeReimbursements)
      tables.set(financeTransactionAllocations, [{ id: crypto.randomUUID(), transactionId: id }]);
    tables.set(table, many());
    await expect(read(tables)).resolves.toEqual(unavailable);
  });
  it("bounds cross-account claim dependencies even when the receipt list itself fits", async () => {
    const matches = many(limit).map((row) => ({
      ...row,
      creditTransactionId: crypto.randomUUID(),
      reimbursementId: crypto.randomUUID(),
    }));
    await expect(read(new Map([[financeReimbursementMatches, matches]]))).resolves.toEqual(
      unavailable,
    );
  });
  it("bounds account expansion before accepting a completed dependency closure", async () => {
    const rows = many();
    await expect(read(new Map([[financeAccounts, rows]]), [])).resolves.toEqual(unavailable);
  });
});
