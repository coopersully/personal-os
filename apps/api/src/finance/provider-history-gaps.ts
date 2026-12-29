import {
  financeAccounts as account,
  type Database,
  financeAccountGaps as gap,
  financeTransactionCoverage as statement,
  users,
} from "@personal-os/database";
import { financeAccountDroppedCode } from "@personal-os/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

/** Before sibling projection, an advanced Item cursor could hide lost postings.
 * Neither a later balance nor a healthy Item proves the missing interval. Read
 * even previously restored gaps so a revoked or invalidated statement removes
 * that assurance immediately. Keep detached histories out of new connections. */
export async function providerHistoryGaps(
  tx: Pick<Database, "select">,
  accountIds: string[],
  at: Date,
) {
  const blocked = new Map<string, ReturnType<typeof historyBlock>>();
  for (const row of await providerGapRanges(tx, accountIds, at))
    if (!blocked.has(row.id)) blocked.set(row.id, historyBlock(row));
  return blocked;
}

/** The days no bank record or checked statement covers, oldest first, per account. */
export async function providerGapRanges(
  tx: Pick<Database, "select">,
  accountIds: string[],
  at: Date,
) {
  if (!accountIds.length) return [];
  const from = sql`least(coalesce(${gap.lastObservedAt}, ${account.createdAt}), ${gap.missingAt}) at time zone ${users.planningTimezone}`;
  const through = sql`${gap.missingAt} at time zone ${users.planningTimezone}`;
  return tx
    .select({
      id: account.id,
      currency: account.currencyCode,
      from: sql<string>`to_char(${from}, 'YYYY-MM-DD')`,
      through: sql<string>`to_char(${through}, 'YYYY-MM-DD')`,
    })
    .from(gap)
    .innerJoin(
      account,
      and(
        eq(gap.accountId, account.id),
        eq(gap.userId, account.userId),
        eq(gap.itemRecordId, account.providerItemRecordId),
      ),
    )
    .innerJoin(users, eq(users.id, gap.userId))
    .where(
      and(
        inArray(gap.accountId, accountIds),
        isNull(gap.previousCursor),
        // Adjacent statements may jointly cover the interval. An uncovered day
        // is never bridged by comparing just the earliest and latest dates.
        sql`not coalesce((
        select range_agg(daterange(${statement.fromDate},${statement.throughDate},'[]'))
          from ${statement}
         where ${statement.accountId}=${gap.accountId}
           and ${statement.userId}=${gap.userId}
           and ${statement.timezone}=${users.planningTimezone}
           and ${statement.currencyCode}=${account.currencyCode}
           and ${statement.currencyCode}='USD'
           and ${statement.recordedAt}<=${at.toISOString()}::timestamptz
      ) @> daterange((${from})::date,(${through})::date,'[]'), false)`,
      ),
    )
    .orderBy(gap.missingAt);
}

/** Apply the same account-level evidence even when the parent connection is current. */
export async function accountsWithHistoryBlocks(
  tx: Pick<Database, "select">,
  accounts: Array<typeof account.$inferSelect>,
  at: Date,
) {
  const gaps = await providerHistoryGaps(
    tx,
    accounts
      .filter((row) => row.providerItemRecordId && row.status === "connected")
      .map((row) => row.id),
    at,
  );
  return accounts.map((row) => {
    const block = gaps.get(row.id);
    return block ? { ...row, ...block } : row;
  });
}

function historyBlock(row: { currency: string | null; from: string; through: string }) {
  const dates = row.from === row.through ? row.from : `${row.from} through ${row.through}`;
  return {
    nextSyncAt: null,
    syncError:
      row.currency === "USD"
        ? `Some bank transactions may be missing. Check statements for ${dates} in Spending, then sync this account.`
        : `Some bank transactions may be missing for ${dates}. Contact support to check this account’s history.`,
    syncErrorCategory: "not_found",
    syncErrorCode: "plaid_account_history_gap",
    syncFailureCount: 1,
    syncRecovery: "operator",
    syncState: "blocked",
  } as const;
}

export const missingAccountCode = financeAccountDroppedCode;

export function rememberLegacyGaps(
  tx: Pick<Database, "insert">,
  itemId: string,
  rows: Array<typeof account.$inferSelect>,
  at: Date,
) {
  return rememberGaps(
    tx,
    itemId,
    rows.filter((row) => row.syncErrorCode === missingAccountCode),
    null,
    at,
  );
}

// Preserve the earliest safe checkpoint through repeated omissions and
// interrupted attempts. Null means no known safe checkpoint. An initial sync
// and an empty cursor are both known starts, never replay tokens.
export async function rememberGaps(
  tx: Pick<Database, "insert">,
  itemId: string,
  rows: Array<typeof account.$inferSelect>,
  previousCursor: string | null,
  at: Date,
) {
  if (!rows.length) return;
  await tx
    .insert(gap)
    .values(
      rows.map((row) => ({
        userId: row.userId,
        accountId: row.id,
        itemRecordId: itemId,
        previousCursor,
        lastObservedAt: row.lastSyncedAt,
        missingAt: at,
      })),
    )
    .onConflictDoNothing();
}
