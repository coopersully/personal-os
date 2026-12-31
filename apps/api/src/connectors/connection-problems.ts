import {
  calendarAccounts,
  type Database,
  financeAccounts,
  financeProviderItems,
  nativePushDevices,
  sessions,
  users,
} from "@personal-os/database";
import type { ConnectionProblem, ConnectionProblemWorkspace } from "@personal-os/domain";
import { and, asc, eq, exists, gt, inArray, or, sql } from "drizzle-orm";

type Store = Pick<Database, "select">;

/**
 * A provider that fails for a moment recovers by itself and is nobody's business. After this long
 * without a success, and this many failures in a row, something is likely missing.
 */
export const CONNECTION_STUCK_AFTER_MS = 30 * 60_000;
export const CONNECTION_STUCK_FAILURES = 3;

/** `workedAt` is when the last of its broken parts still worked, which tells incidents apart. */
export type FoundConnectionProblem = ConnectionProblem & { workedAt: Date | null };

/** Accounts the person stopped tracking, or that the bank dropped, are not a broken connection. */
const settledAccountCodes = new Set([
  "finance_account_disconnected",
  "finance_account_legacy_disconnected",
  "plaid_account_missing_from_item",
]);

type Part = {
  workspace: ConnectionProblemWorkspace;
  recovery: string | null;
  failures: number;
  workedAt: Date | null;
};

function fixFor(part: Omit<Part, "workspace">, connectedAt: Date, at: Date) {
  if (part.recovery === "reconnect") return "reconnect";
  const quiet = at.getTime() - (part.workedAt ?? connectedAt).getTime();
  return part.failures >= CONNECTION_STUCK_FAILURES && quiet >= CONNECTION_STUCK_AFTER_MS
    ? "wait"
    : null;
}

function accountProblem(
  account: typeof calendarAccounts.$inferSelect,
  granted: readonly string[],
  at: Date,
): FoundConnectionProblem | null {
  if (account.provider === "local") return null;
  const enabled = [
    ...(account.mailEnabled ? (["mail"] as const) : []),
    ...(account.calendarEnabled ? (["calendar"] as const) : []),
  ].filter((workspace) => granted.includes(workspace));
  const broken = enabled.flatMap((workspace) => {
    // Google and iCloud can lose Mail and keep Calendar. An account no attempt has described yet
    // has only its own state.
    const part = account.syncCapabilities?.[workspace];
    const workedAt = part?.lastSyncedAt ? new Date(part.lastSyncedAt) : account.lastSyncedAt;
    const fix = fixFor(
      {
        recovery: part ? part.health.recovery : account.syncRecovery,
        // An attempt in progress keeps the count, so the problem doesn't blink while nohmi retries.
        failures: part?.failureCount ?? account.syncFailureCount,
        workedAt,
      },
      account.createdAt,
      at,
    );
    return fix ? [{ workspace, fix, workedAt } as const] : [];
  });
  // The person's own fix comes first; it usually brings the rest back too.
  const reconnect = broken.filter((part) => part.fix === "reconnect");
  const parts = reconnect.length ? reconnect : broken;
  const [first] = parts;
  if (!first) return null;
  return {
    id: account.id,
    provider: account.provider,
    name: account.email || account.label,
    workspaces: parts.map((part) => part.workspace),
    fix: first.fix,
    ...workedTimes(parts.map((part) => part.workedAt)),
    financeAccountId: null,
  };
}

function workedTimes(times: readonly (Date | null)[]) {
  const known = times.flatMap((time) => (time ? [time.getTime()] : []));
  const all = known.length === times.length;
  return {
    lastWorkedAt: all && known.length ? new Date(Math.min(...known)).toISOString() : null,
    workedAt: known.length ? new Date(Math.max(...known)) : null,
  };
}

/** Every connection of one person that is broken now, in the workspaces the account can open. */
export async function findConnectionProblems(
  db: Store,
  userId: string,
  at: Date,
): Promise<FoundConnectionProblem[]> {
  const [owner] = await db
    .select({ granted: users.workspaceGrants })
    .from(users)
    .where(eq(users.id, userId));
  if (!owner) return [];
  const accounts = await db
    .select()
    .from(calendarAccounts)
    .where(eq(calendarAccounts.userId, userId))
    .orderBy(asc(calendarAccounts.createdAt), asc(calendarAccounts.id));
  const problems = accounts.flatMap((account) => accountProblem(account, owner.granted, at) ?? []);
  if (!owner.granted.includes("finances")) return problems;
  const rows = await db
    .select({ item: financeProviderItems, account: financeAccounts })
    .from(financeProviderItems)
    .innerJoin(
      financeAccounts,
      and(
        eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
        eq(financeAccounts.userId, userId),
      ),
    )
    .where(eq(financeProviderItems.userId, userId))
    .orderBy(asc(financeProviderItems.createdAt), asc(financeAccounts.createdAt));
  const seen = new Set<string>();
  for (const { item, account } of rows) {
    if (seen.has(item.id) || settledAccountCodes.has(account.syncErrorCode ?? "")) continue;
    seen.add(item.id);
    // A bank connection that is blocked is never tried again by itself.
    const blocked = item.syncState === "blocked";
    const fix =
      fixFor(
        {
          recovery: item.syncRecovery,
          failures: item.syncFailureCount,
          workedAt: item.lastSyncedAt,
        },
        item.createdAt,
        at,
      ) ?? (blocked ? "wait" : null);
    if (!fix) continue;
    problems.push({
      id: item.id,
      provider: "plaid",
      name: account.institution,
      workspaces: ["finances"],
      fix,
      ...workedTimes([item.lastSyncedAt]),
      financeAccountId: account.id,
    });
  }
  return problems;
}

/** People with an iPhone to tell and a failing connection. `findConnectionProblems` decides. */
export async function connectionAlertCandidates(
  db: Database,
  at: Date,
  cursor: string | null,
  limit: number,
): Promise<string[]> {
  const failing = or(
    exists(
      db
        .select({ one: sql`1` })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.userId, users.id),
            inArray(calendarAccounts.provider, ["google", "icloud", "imap"]),
            or(
              gt(calendarAccounts.syncFailureCount, 0),
              sql`jsonb_path_exists(${calendarAccounts.syncCapabilities}, '$.*.failureCount ? (@ > 0)')`,
            ),
          ),
        ),
    ),
    exists(
      db
        .select({ one: sql`1` })
        .from(financeProviderItems)
        .where(
          and(
            eq(financeProviderItems.userId, users.id),
            or(
              gt(financeProviderItems.syncFailureCount, 0),
              eq(financeProviderItems.syncState, "blocked"),
            ),
          ),
        ),
    ),
  );
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        cursor ? sql`${users.id}::text > ${cursor}` : undefined,
        failing,
        exists(
          db
            .select({ one: sql`1` })
            .from(nativePushDevices)
            .innerJoin(sessions, eq(sessions.id, nativePushDevices.sessionId))
            .where(
              and(
                eq(nativePushDevices.userId, users.id),
                gt(sessions.expiresAt, at),
                or(
                  eq(nativePushDevices.financeEnabled, true),
                  eq(nativePushDevices.mailEnabled, true),
                  // Calendar's own app tells of nothing else, so it has no switch.
                  eq(nativePushDevices.app, "calendar"),
                ),
              ),
            ),
        ),
      ),
    )
    .orderBy(sql`${users.id}::text`)
    .limit(limit);
  return rows.map((row) => row.id);
}
