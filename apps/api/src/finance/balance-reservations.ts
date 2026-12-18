import {
  type Database,
  financeAccounts,
  financeBalanceInclusions,
  financeCashBalanceBases,
  financeTransactions,
  users,
} from "@personal-os/database";
import { financeOwnedBalanceCents, pendingCashReserve } from "@personal-os/domain";
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { ownerPostingDay } from "./posting-day.js";
import { movementDirection, replacedPendingTransactionIds } from "./recognition.js";

type Account = Pick<
  typeof financeAccounts.$inferSelect,
  | "id"
  | "userId"
  | "balance"
  | "contextualRevision"
  | "currencyCode"
  | "ownershipType"
  | "ownershipShareBps"
>;
type Basis = Pick<
  typeof financeCashBalanceBases.$inferSelect,
  | "id"
  | "userId"
  | "accountId"
  | "currencyCode"
  | "accountContextualRevision"
  | "amountCents"
  | "asOf"
  | "validUntil"
  | "recordedAt"
  | "protectedFloorCents"
>;
type Inclusion = Omit<typeof financeBalanceInclusions.$inferSelect, "id">;
type Transaction = Pick<
  typeof financeTransactions.$inferSelect,
  | "id"
  | "accountId"
  | "userId"
  | "currencyCode"
  | "contextualRevision"
  | "reimbursementRelationshipRevision"
  | "amount"
  | "pending"
  | "direction"
  | "providerDirection"
>;

type PendingReservation = {
  cents: number;
  basisId: string;
  reflection: "included" | "not_included";
};
export type PendingReservations = ReadonlyMap<string, PendingReservation>;

function currentBasis(account: Account, basis: Basis | undefined, at: Date) {
  return basis &&
    basis.userId === account.userId &&
    basis.accountId === account.id &&
    basis.currencyCode === "USD" &&
    basis.accountContextualRevision === account.contextualRevision &&
    basis.amountCents === account.balance &&
    basis.asOf <= at &&
    basis.validUntil >= at &&
    basis.recordedAt <= at
    ? basis
    : null;
}

/** A reflected pending credit is not settled cash. An unreflected debit still needs a reserve. */
export function balanceReservation(
  account: Account | undefined,
  row: Transaction,
  basis: Basis | undefined,
  ref: Inclusion | undefined,
  at: Date,
) {
  if (
    !account ||
    row.userId !== account.userId ||
    row.accountId !== account.id ||
    account.currencyCode !== "USD" ||
    (row.currencyCode ?? account.currencyCode) !== "USD"
  )
    return { reason: "missing_source" } as const;
  const active = currentBasis(account, basis, at);
  const direction = movementDirection(row);
  if (
    !active ||
    !ref ||
    ref.userId !== row.userId ||
    ref.basisId !== active.id ||
    ref.transactionId !== row.id ||
    ref.transactionContextualRevision !== row.contextualRevision ||
    ref.reimbursementRelationshipRevision !== row.reimbursementRelationshipRevision ||
    ref.recordedAt > at ||
    !direction ||
    (ref.reflection !== "included" && ref.reflection !== "not_included") ||
    (!row.pending && ref.reflection !== "included")
  )
    return { reason: "balance_review" } as const;
  const owned = financeOwnedBalanceCents(
    row.amount,
    account.ownershipType === "unknown" ? null : account.ownershipShareBps,
  );
  if (owned === null) return { reason: "missing_source" } as const;
  return {
    direction,
    reservation: {
      cents: row.pending
        ? pendingCashReserve(
            owned,
            direction === "expense" ? "outgoing" : "incoming",
            ref.reflection,
          )
        : 0,
      basisId: active.id,
      reflection: ref.reflection,
    },
  } as const;
}

/** Read the current balance and its inclusions in the caller's snapshot. Pending holds can
 * predate the activity window. Only bank replacements on this account retire a hold. */
export async function readBalanceReservations(
  tx: Pick<Database, "select">,
  userId: string,
  at: Date,
  accounts: readonly Account[],
  spendingIds: readonly string[],
  today: string,
  through = today,
  matchedIds: readonly string[] = [],
) {
  const pending = await tx
    .select()
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.accountId, [...spendingIds]),
        eq(financeTransactions.pending, true),
        or(
          ne(
            sql<string>`coalesce(${financeTransactions.providerDirection}, ${financeTransactions.direction})`,
            "expense",
          ),
          lte(sql<string>`coalesce(${ownerPostingDay(userId)},'')`, through),
        ),
      ),
    )
    .limit(1001);
  if (pending.length > 1000 || pending.length + matchedIds.length > 5000)
    return { reason: "balance_review" } as const;
  const heldByAccount = new Map<string, string[]>();
  for (const row of pending) {
    if (!row.providerTransactionId) continue;
    const ids = heldByAccount.get(row.accountId) ?? [];
    ids.push(row.providerTransactionId);
    heldByAccount.set(row.accountId, ids);
  }
  const active = await tx
    .select()
    .from(financeCashBalanceBases)
    .where(
      and(
        eq(financeCashBalanceBases.userId, userId),
        inArray(
          financeCashBalanceBases.accountId,
          accounts.map((row) => row.id),
        ),
        eq(
          financeCashBalanceBases.basisRevision,
          sql`(select max(b.basis_revision) from finance_cash_balance_bases b where b.user_id=${financeCashBalanceBases.userId} and b.account_id=${financeCashBalanceBases.accountId})`,
        ),
      ),
    );
  // A bank can post an old hold in place with a backdated posting day. A row
  // referenced by the active statement must be rechecked even if it predates sync.
  const statementRows = tx
    .select({ id: financeBalanceInclusions.transactionId })
    .from(financeBalanceInclusions)
    .where(
      and(
        eq(financeBalanceInclusions.userId, userId),
        inArray(
          financeBalanceInclusions.basisId,
          active.map((basis) => basis.id),
        ),
      ),
    );
  // Check recent postings even if the hold row
  // disappeared. An edit to the category of an older posting is not a new debit.
  const lastSyncDay = sql<string>`to_char(${financeAccounts.lastSyncedAt} at time zone (select ${users.planningTimezone} from ${users} where ${users.id}=${userId}), 'YYYY-MM-DD')`;
  const replacements = await tx
    .select({ row: financeTransactions })
    .from(financeTransactions)
    .innerJoin(
      financeAccounts,
      and(
        eq(financeAccounts.userId, userId),
        eq(financeAccounts.id, financeTransactions.accountId),
      ),
    )
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.accountId, [...spendingIds]),
        eq(financeTransactions.pending, false),
        isNotNull(financeTransactions.pendingTransactionId),
        lte(ownerPostingDay(userId), today),
        or(
          ...[...heldByAccount].map(([accountId, holdIds]) =>
            and(
              eq(financeTransactions.accountId, accountId),
              inArray(financeTransactions.pendingTransactionId, holdIds),
            ),
          ),
          inArray(financeTransactions.id, statementRows),
          isNull(financeAccounts.lastSyncedAt),
          gte(financeTransactions.createdAt, financeAccounts.lastSyncedAt),
          and(
            gte(financeTransactions.updatedAt, financeAccounts.lastSyncedAt),
            gte(ownerPostingDay(userId), lastSyncDay),
          ),
        ),
      ),
    )
    .limit(1001);
  if (replacements.length > 1000) return { reason: "balance_review" } as const;
  const posted = replacements.map(({ row }) => row);
  const replaced = replacedPendingTransactionIds(pending, posted);
  const holds = pending.filter((row) => !replaced.has(row.id));
  const needed = [
    ...new Set([...holds.map((row) => row.id), ...matchedIds, ...posted.map((row) => row.id)]),
  ];
  if (needed.length > 5000) return { reason: "balance_review" } as const;
  const refs =
    active.length && needed.length
      ? await tx
          .select()
          .from(financeBalanceInclusions)
          .where(
            and(
              eq(financeBalanceInclusions.userId, userId),
              inArray(
                financeBalanceInclusions.basisId,
                active.map((b) => b.id),
              ),
              inArray(financeBalanceInclusions.transactionId, needed),
            ),
          )
      : [];
  const actuals = matchedIds.length
    ? await tx
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, userId),
            inArray(financeTransactions.id, [...matchedIds]),
          ),
        )
    : [];
  const byId = new Map([...holds, ...actuals, ...posted].map((row) => [row.id, row]));
  const accountById = new Map(accounts.map((row) => [row.id, row]));
  const basisByAccount = new Map(active.map((row) => [row.accountId, row]));
  const refById = new Map(refs.map((row) => [row.transactionId, row]));
  const pendingReservations = new Map<string, PendingReservation>();
  const reflectedDebits = new Set<string>();
  for (const id of needed) {
    const row = byId.get(id);
    if (!row) return { reason: "missing_source" } as const;
    const result = balanceReservation(
      accountById.get(row.accountId),
      row,
      basisByAccount.get(row.accountId),
      refById.get(id),
      at,
    );
    if (result.reason) return { reason: result.reason } as const;
    if (row.pending) pendingReservations.set(id, result.reservation);
    else if (result.direction === "expense") reflectedDebits.add(id);
  }
  return { pendingReservations, reflectedDebits, basisByAccount } as const;
}

/** A previously stated floor on a changed basis needs review, not a silent reset to zero. */
export function protectedCashFloor(
  accounts: readonly Account[],
  bases: ReadonlyMap<string, Basis>,
  at: Date,
) {
  if (!accounts.some((row) => bases.get(row.id)?.protectedFloorCents != null)) return undefined;
  let sum = 0;
  for (const account of accounts) {
    const basis = currentBasis(account, bases.get(account.id), at);
    if (basis?.protectedFloorCents == null || account.ownershipShareBps !== 10_000) return null;
    sum += basis.protectedFloorCents;
  }
  return Number.isSafeInteger(sum) ? sum : null;
}
