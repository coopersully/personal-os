import {
  type Database,
  type financeAccounts,
  financeBalanceSnapshots,
  financeTransactions,
} from "@personal-os/database";
import {
  type FinanceAccountReconciliation,
  financeBalanceMovementEffect,
  financeBalanceReconciliationStart,
  financePeriodBalanceWindow,
  reconcileFinanceAccountBalance,
  reconcileFinanceBalancePeriod,
} from "@personal-os/domain";
import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { ownerPostingDay, readFinancePlanningDate } from "./posting-day.js";
import type { SpendingCoverageInterval } from "./spending-coverage.js";

type Reader = Pick<Database, "select">;
type Writer = Pick<Database, "insert" | "select">;

/**
 * Keeps each projected bank balance as evidence the ledger can be checked against. Callers run
 * this inside the transaction that writes the balance onto the account, so the two never differ.
 */
export async function recordFinanceBalanceSnapshots(
  tx: Writer,
  userId: string,
  observedAt: Date,
  rows: readonly { accountId: string; balanceCents: number | null; currencyCode: string | null }[],
) {
  if (!rows.length) return;
  const observedOn = await readFinancePlanningDate(tx, userId, observedAt);
  await tx
    .insert(financeBalanceSnapshots)
    .values(rows.map((row) => ({ ...row, userId, observedAt, observedOn })))
    .onConflictDoNothing();
}

type ReconcilableAccount = Pick<
  typeof financeAccounts.$inferSelect,
  "id" | "kind" | "currencyCode" | "provider"
>;

function byAccount<T extends { accountId: string }>(rows: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.accountId);
    if (group) group.push(row);
    else groups.set(row.accountId, [row]);
  }
  return groups;
}

/** Reported balances and posted movements per account, since a day and optionally up to one. */
async function readBalanceEvidence(
  tx: Reader,
  userId: string,
  accounts: readonly ReconcilableAccount[],
  since: string,
  through?: string,
) {
  const ids = accounts.map((account) => account.id);
  // A transaction holds one connection: read one after another, never concurrently.
  const snapshotRows = await tx
    .select({
      id: financeBalanceSnapshots.id,
      accountId: financeBalanceSnapshots.accountId,
      balanceCents: financeBalanceSnapshots.balanceCents,
      currencyCode: financeBalanceSnapshots.currencyCode,
      observedAt: financeBalanceSnapshots.observedAt,
      observedOn: financeBalanceSnapshots.observedOn,
    })
    .from(financeBalanceSnapshots)
    .where(
      and(
        eq(financeBalanceSnapshots.userId, userId),
        inArray(financeBalanceSnapshots.accountId, ids),
        gte(financeBalanceSnapshots.observedOn, since),
        through ? lte(financeBalanceSnapshots.observedOn, through) : undefined,
      ),
    );
  const postingDay = ownerPostingDay(userId);
  const movementRows = await tx
    .select({
      accountId: financeTransactions.accountId,
      amount: financeTransactions.amount,
      date: postingDay,
      direction: financeTransactions.direction,
      pending: financeTransactions.pending,
      providerDirection: financeTransactions.providerDirection,
    })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        inArray(financeTransactions.accountId, ids),
        eq(financeTransactions.pending, false),
        // Included even on the first day: a balance read then can predate that day's postings.
        gte(postingDay, since),
        through ? lte(postingDay, through) : undefined,
      ),
    );
  const kinds = new Map(accounts.map((account) => [account.id, account.kind]));
  return {
    snapshots: byAccount(
      snapshotRows.map((row) => ({ ...row, observedAt: row.observedAt.toISOString() })),
    ),
    movements: byAccount(
      movementRows.map((row) => ({
        accountId: row.accountId,
        date: row.date,
        pending: row.pending,
        effectCents: financeBalanceMovementEffect(kinds.get(row.accountId) ?? "", {
          amountCents: row.amount,
          direction: row.direction,
          providerDirection: row.providerDirection,
        }),
      })),
    ),
  };
}

/**
 * Finished periods whose bank balances prove that every posted transaction arrived, in the shape
 * of a checked statement. Nothing is stored: a later posting that breaks the balance removes the
 * proof on the next read. Accounts without a bank feed still need a checked statement.
 */
export async function readBalanceProvenPeriods(
  tx: Reader,
  owner: { userId: string; timezone: string; today: string },
  accounts: readonly ReconcilableAccount[],
  periods: readonly { from: string; through: string }[],
): Promise<SpendingCoverageInterval[]> {
  const checked = accounts.filter((account) => account.provider === "plaid");
  const windows = periods.map(financePeriodBalanceWindow);
  const since = windows.map((row) => row.from).sort()[0];
  const until = windows
    .map((row) => row.through)
    .sort()
    .at(-1);
  if (!checked.length || !since || !until) return [];
  const { snapshots, movements } = await readBalanceEvidence(
    tx,
    owner.userId,
    checked,
    since,
    until,
  );
  return checked.flatMap((account) =>
    periods.flatMap((period) => {
      const check = reconcileFinanceBalancePeriod({
        ...period,
        accountKind: account.kind,
        currencyCode: account.currencyCode,
        today: owner.today,
        snapshots: snapshots.get(account.id) ?? [],
        movements: movements.get(account.id) ?? [],
      });
      if (check.state !== "reconciled") return [];
      return [
        {
          id: check.closing.id,
          userId: owner.userId,
          accountId: account.id,
          fromDate: period.from,
          throughDate: period.through,
          timezone: owner.timezone,
          currencyCode: account.currencyCode ?? "",
          evidenceRef: `bank_balance:${check.opening.id}:${check.closing.id}`,
          recordedAt: new Date(check.closing.observedAt),
        },
      ];
    }),
  );
}

/**
 * Whether each bank account's posted transactions explain the bank's own balance change over
 * the last 35 days. Accounts without a bank feed are not checked. Runs in the caller's snapshot.
 */
export async function readFinanceBalanceReconciliation(
  tx: Reader,
  userId: string,
  today: string,
  accounts: readonly ReconcilableAccount[],
): Promise<FinanceAccountReconciliation[]> {
  const checked = accounts.filter((account) => account.provider === "plaid");
  if (!checked.length) return [];
  const { snapshots, movements } = await readBalanceEvidence(
    tx,
    userId,
    checked,
    financeBalanceReconciliationStart(today),
  );
  return checked.map((account) =>
    reconcileFinanceAccountBalance({
      accountId: account.id,
      accountKind: account.kind,
      currencyCode: account.currencyCode,
      today,
      snapshots: snapshots.get(account.id) ?? [],
      movements: movements.get(account.id) ?? [],
    }),
  );
}
