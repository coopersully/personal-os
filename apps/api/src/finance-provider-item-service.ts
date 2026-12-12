import type {
  PlaidAccountSnapshot,
  PlaidConnector,
  PlaidTransactionHistoryInput,
} from "@personal-os/connectors";
import {
  auditEvents,
  type Database,
  type EncryptedCredentials,
  financeAccounts,
  financeProviderItems,
} from "@personal-os/database";
import type { FinanceAccount } from "@personal-os/domain";
import { and, asc, eq, inArray, isNotNull, isNull, notExists, or, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import {
  type FinanceAccountCopyResolution,
  mergeFinanceAccountCopies,
} from "./finance/account-copy-resolver.js";
import { financeAccountKindFromProviderType } from "./finance/account-semantics.js";
import { serializeFinanceAccountRows } from "./finance/account-service.js";
import type { FinanceTransaction } from "./finance/context.js";
import { decryptJson, encryptJson } from "./security.js";
import type { Principal } from "./types.js";

export type PlaidAccountIdentityMetadata = {
  institutionId?: string | null | undefined;
  mask?: string | null | undefined;
  persistentAccountId?: string | null | undefined;
  name: string;
};

/** Only provider identity evidence may block a changed account ID; names alone never match. */
export function plaidAccountsHaveSameIdentity(
  left: PlaidAccountIdentityMetadata,
  right: PlaidAccountIdentityMetadata,
): boolean {
  if (left.persistentAccountId && right.persistentAccountId)
    return left.persistentAccountId === right.persistentAccountId;
  const normalizeName = (name: string) =>
    name.trim().replace(/\s+/gu, " ").toLocaleLowerCase("en-US");
  return Boolean(
    left.institutionId &&
      left.institutionId === right.institutionId &&
      left.mask?.trim() &&
      left.mask.trim() === right.mask?.trim() &&
      normalizeName(left.name) &&
      normalizeName(left.name) === normalizeName(right.name),
  );
}

/**
 * Only a healthy live connection blocks a new link. Legacy, disconnected and reconnect-pending
 * rows never block: the new connection replaces them and, after its first sync, the copy
 * resolver folds their history into it.
 */
function blocksNewLink(account: typeof financeAccounts.$inferSelect): boolean {
  return (
    account.mergedIntoAccountId === null &&
    account.status === "connected" &&
    account.providerItemRecordId !== null &&
    account.syncErrorCode !== "finance_account_disconnected"
  );
}

type MutationContext = {
  principal: Principal;
  requestId: string;
};

type Options = {
  db: Database;
  encryptionKey?: string;
  now: () => Date;
  plaid?: PlaidConnector;
};

type UpsertConnectionInput = {
  accessToken: string;
  accounts: PlaidAccountSnapshot[];
  context: MutationContext;
  institution: string;
  itemId: string;
  prepareTransaction?: (executor: Pick<Database, "insert" | "select">) => Promise<void>;
};

export type FinanceProviderItemBackfillResult = {
  blocked: number;
  complete: boolean;
  created: number;
  linked: number;
  replayDue: number;
};

type LegacyGroupCandidate = {
  groupSize: number;
  legacyGroupingKey: string;
  provider: string;
  representativeId: string;
  userId: string;
};

const backfillRequestId = "finance-provider-item-backfill";
const backfillCandidatePageSize = 25;
const backfillCandidateScanLimit = 500;
const blockedReasons = {
  credentialInvalid: {
    code: "finance_provider_item_legacy_credential_invalid",
    message: "Legacy Plaid credentials could not be validated.",
  },
  credentialMismatch: {
    code: "finance_provider_item_legacy_credential_mismatch",
    message: "Legacy Plaid credentials conflict within this connection.",
  },
  ownershipMismatch: {
    code: "finance_provider_item_legacy_ownership_mismatch",
    message: "Legacy Plaid connection ownership is inconsistent.",
  },
  providerMismatch: {
    code: "finance_provider_item_legacy_provider_mismatch",
    message: "Legacy Plaid connection provider identity is inconsistent.",
  },
} as const;

function accountAuditSnapshot(row: typeof financeAccounts.$inferSelect) {
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function validatedAccessToken(value: unknown): string | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("accessToken" in value) ||
    typeof value.accessToken !== "string" ||
    value.accessToken.length === 0
  ) {
    return null;
  }
  return value.accessToken;
}

export function createFinanceProviderItemService({ db, encryptionKey, now, plaid }: Options) {
  // Scheduling hint only. Restarts safely rescan earlier owners.
  let afterOwner: string | undefined;

  function getEncryptionKey(): string {
    if (!encryptionKey) {
      throw new AppError("service_unavailable", "Finance credential encryption is not configured.");
    }
    return encryptionKey;
  }

  return {
    /** Internal port: snapshots originate in the native owner-checked reader, never public input. */
    async readTransactionHistory(
      input: {
        userId: string;
        itemRecordId: string;
        expectedUpdatedAt: string;
        targets: PlaidTransactionHistoryInput["targets"];
        startDate: string;
        endDate: string;
      },
      historyConnector: PlaidConnector | undefined = plaid,
    ) {
      if (!historyConnector?.readTransactionHistory)
        throw new AppError("service_unavailable", "Historical provider evidence is unavailable.");
      const [item] = await db
        .select()
        .from(financeProviderItems)
        .where(
          and(
            eq(financeProviderItems.id, input.itemRecordId),
            eq(financeProviderItems.userId, input.userId),
          ),
        )
        .limit(1);
      if (
        item?.provider !== "plaid" ||
        !item.providerItemId ||
        item.updatedAt.toISOString() !== input.expectedUpdatedAt
      )
        throw new AppError(
          "conflict",
          "The Finance source changed; read the native selection again.",
        );
      let accessToken: string | null = null;
      try {
        accessToken = validatedAccessToken(
          decryptJson<unknown>(item.encryptedCredentials, getEncryptionKey()),
        );
      } catch {
        throw new AppError("service_unavailable", "Historical provider evidence is unavailable.");
      }
      if (!accessToken)
        throw new AppError("service_unavailable", "Historical provider evidence is unavailable.");
      // Connector performs real /item/get + initialized transactions preflight before /transactions/get.
      // No synchronization, initialization, refresh or credential mutation is permitted here.
      try {
        return await historyConnector.readTransactionHistory({
          accessToken,
          itemId: item.providerItemId,
          targets: input.targets,
          startDate: input.startDate,
          endDate: input.endDate,
        });
      } catch {
        throw new AppError("service_unavailable", "Historical provider evidence is unavailable.");
      }
    },
    async findDuplicateAccounts(userId: string, metadata: PlaidAccountIdentityMetadata[]) {
      const accounts = await db
        .select()
        .from(financeAccounts)
        .where(and(eq(financeAccounts.userId, userId), eq(financeAccounts.provider, "plaid")));
      return accounts
        .filter(blocksNewLink)
        .filter((account) =>
          metadata.some((identity) =>
            plaidAccountsHaveSameIdentity(identity, {
              institutionId: account.providerInstitutionId,
              mask: account.providerAccountMask,
              persistentAccountId: account.providerPersistentAccountId,
              name: account.providerAccountName ?? "",
            }),
          ),
        )
        .map((account) => account.id);
    },
    async upsertConnection(
      input: UpsertConnectionInput,
      executor?: FinanceTransaction,
    ): Promise<FinanceAccount[]> {
      if (input.accounts.length === 0) {
        throw new AppError(
          "service_unavailable",
          "Plaid returned no accounts for this connection.",
        );
      }
      const connectedAt = now();
      const encryptedCredentials = encryptJson(
        { accessToken: input.accessToken },
        getEncryptionKey(),
      );
      const write = async (tx: FinanceTransaction) => {
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${input.context.principal.userId}`}, 0))`,
        );
        const ownedAccounts = await tx
          .select()
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, input.context.principal.userId),
              eq(financeAccounts.provider, "plaid"),
            ),
          );
        if (
          ownedAccounts.some(
            (account) =>
              account.mergedIntoAccountId &&
              input.accounts.some((remote) => remote.accountId === account.providerAccountId),
          )
        ) {
          throw new AppError(
            "conflict",
            "This link refers to a retired account. Review the current connection.",
          );
        }
        const knownAccountIds = new Set(
          ownedAccounts.filter(blocksNewLink).map((account) => account.providerAccountId),
        );
        const duplicates = ownedAccounts.filter(
          (account) =>
            blocksNewLink(account) &&
            input.accounts.some(
              (remote) =>
                !knownAccountIds.has(remote.accountId) &&
                remote.accountId !== account.providerAccountId &&
                plaidAccountsHaveSameIdentity(remote, {
                  institutionId: account.providerInstitutionId,
                  mask: account.providerAccountMask,
                  persistentAccountId: account.providerPersistentAccountId,
                  name: account.providerAccountName ?? "",
                }),
            ),
        );
        const incomingDuplicate = input.accounts.some((remote, index) =>
          input.accounts
            .slice(0, index)
            .some(
              (previous) =>
                (!knownAccountIds.has(previous.accountId) ||
                  !knownAccountIds.has(remote.accountId)) &&
                previous.accountId !== remote.accountId &&
                plaidAccountsHaveSameIdentity(previous, remote),
            ),
        );
        if (duplicates.length > 0 || incomingDuplicate) {
          throw new AppError(
            "conflict",
            "These bank accounts are already connected. Review existing accounts before reconnecting.",
            {
              reason: "duplicate_bank_accounts",
              accountIds: duplicates.map((account) => account.id),
            },
          );
        }
        const providerAccountIds = [...new Set(input.accounts.map((account) => account.accountId))];
        const discoveredAccounts =
          providerAccountIds.length === 0
            ? []
            : await tx
                .select({
                  id: financeAccounts.id,
                  providerItemRecordId: financeAccounts.providerItemRecordId,
                })
                .from(financeAccounts)
                .where(
                  and(
                    eq(financeAccounts.userId, input.context.principal.userId),
                    eq(financeAccounts.provider, "plaid"),
                    inArray(financeAccounts.providerAccountId, providerAccountIds),
                  ),
                );
        let [item] = await tx
          .select()
          .from(financeProviderItems)
          .where(
            and(
              eq(financeProviderItems.userId, input.context.principal.userId),
              eq(financeProviderItems.provider, "plaid"),
              eq(financeProviderItems.providerItemId, input.itemId),
            ),
          )
          .limit(1);
        if (!item) {
          [item] = await tx
            .insert(financeProviderItems)
            .values({
              encryptedCredentials,
              lastSyncedAt: null,
              nextSyncAt: connectedAt,
              provider: "plaid",
              providerItemId: input.itemId,
              syncCursor: null,
              syncState: "stale",
              userId: input.context.principal.userId,
            })
            .onConflictDoNothing()
            .returning();
          if (!item) {
            [item] = await tx
              .select()
              .from(financeProviderItems)
              .where(
                and(
                  eq(financeProviderItems.userId, input.context.principal.userId),
                  eq(financeProviderItems.provider, "plaid"),
                  eq(financeProviderItems.providerItemId, input.itemId),
                ),
              )
              .limit(1);
          }
        }
        if (!item) throw new AppError("internal_error", "The Plaid Item could not be saved.");

        const sourceItemIds = [
          ...new Set(
            discoveredAccounts.flatMap((account) =>
              account.providerItemRecordId && account.providerItemRecordId !== item.id
                ? [account.providerItemRecordId]
                : [],
            ),
          ),
        ];
        const itemIds = [...sourceItemIds, item.id].sort();
        const lockedItems = await tx
          .select()
          .from(financeProviderItems)
          .where(inArray(financeProviderItems.id, itemIds))
          .orderBy(financeProviderItems.id)
          .for("update");
        if (lockedItems.length !== itemIds.length) {
          throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
        }
        if (
          lockedItems.some(
            (lockedItem) =>
              lockedItem.userId !== input.context.principal.userId ||
              lockedItem.provider !== "plaid",
          )
        ) {
          throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
        }
        const activeDestinationClaims = await tx.execute<{ id: string }>(sql`
          SELECT id
          FROM finance_provider_items
          WHERE id = ${item.id}
            AND sync_claim_id IS NOT NULL
            AND sync_claim_expires_at > CURRENT_TIMESTAMP
        `);
        if (activeDestinationClaims.rows[0]) {
          throw new AppError("conflict", "The Plaid connection is synchronizing. Try again.");
        }

        const discoveredAccountIds = discoveredAccounts.map((account) => account.id);
        const lockedAccounts = await tx
          .select()
          .from(financeAccounts)
          .where(
            or(
              inArray(financeAccounts.providerItemRecordId, itemIds),
              discoveredAccountIds.length > 0
                ? inArray(financeAccounts.id, discoveredAccountIds)
                : undefined,
            ),
          )
          .orderBy(financeAccounts.id)
          .for("update");
        const discoveredById = new Map(
          discoveredAccounts.map((account) => [account.id, account.providerItemRecordId]),
        );
        const lockedAffectedAccounts = lockedAccounts.filter((account) =>
          discoveredById.has(account.id),
        );
        if (
          lockedAccounts.some(
            (account) =>
              account.userId !== input.context.principal.userId || account.provider !== "plaid",
          ) ||
          lockedAffectedAccounts.length !== discoveredAccounts.length ||
          lockedAffectedAccounts.some(
            (account) => discoveredById.get(account.id) !== account.providerItemRecordId,
          )
        ) {
          throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
        }
        const activeClaimedAccounts =
          lockedAccounts.length === 0
            ? []
            : await tx
                .select({
                  id: financeAccounts.id,
                  providerItemRecordId: financeAccounts.providerItemRecordId,
                  syncClaimId: financeAccounts.syncClaimId,
                })
                .from(financeAccounts)
                .where(
                  and(
                    inArray(
                      financeAccounts.id,
                      lockedAccounts.map((account) => account.id),
                    ),
                    isNotNull(financeAccounts.syncClaimId),
                    sql`${financeAccounts.syncClaimExpiresAt} > CURRENT_TIMESTAMP`,
                  ),
                );
        const lockedItemById = new Map(
          lockedItems.map((lockedItem) => [lockedItem.id, lockedItem]),
        );
        if (
          activeClaimedAccounts.some((account) => {
            const linkedItem = account.providerItemRecordId
              ? lockedItemById.get(account.providerItemRecordId)
              : undefined;
            return !linkedItem || linkedItem.syncClaimId !== account.syncClaimId;
          })
        ) {
          throw new AppError("conflict", "The Plaid connection is synchronizing. Try again.");
        }

        if (sourceItemIds.length > 0) {
          await tx
            .update(financeProviderItems)
            .set({
              nextSyncAt: connectedAt,
              syncClaimExpiresAt: null,
              syncClaimGeneration: null,
              syncClaimId: null,
              syncClaimOwner: null,
              syncClaimStartedAt: null,
              syncError: null,
              syncErrorCategory: null,
              syncErrorCode: null,
              syncFailureCount: 0,
              syncRecovery: null,
              syncState: "stale",
              updatedAt: connectedAt,
            })
            .where(inArray(financeProviderItems.id, sourceItemIds));
        }
        await tx
          .update(financeProviderItems)
          .set({
            encryptedCredentials,
            lastSyncAttemptAt: null,
            lastSyncedAt: null,
            nextSyncAt: connectedAt,
            syncClaimExpiresAt: null,
            syncClaimGeneration: null,
            syncClaimId: null,
            syncClaimOwner: null,
            syncClaimStartedAt: null,
            syncCursor: null,
            syncError: null,
            syncErrorCategory: null,
            syncErrorCode: null,
            syncFailureCount: 0,
            syncRecovery: null,
            syncState: "stale",
            updatedAt: connectedAt,
          })
          .where(eq(financeProviderItems.id, item.id));
        await tx
          .update(financeAccounts)
          .set({ syncClaimExpiresAt: null, syncClaimId: null, updatedAt: connectedAt })
          .where(inArray(financeAccounts.providerItemRecordId, itemIds));

        await input.prepareTransaction?.(tx);

        const saved: Array<typeof financeAccounts.$inferSelect> = [];
        for (const remote of input.accounts) {
          const [account] = await tx
            .insert(financeAccounts)
            .values({
              balance:
                remote.balanceCurrent === null ? null : Math.round(remote.balanceCurrent * 100),
              currencyCode: remote.currencyCode,
              encryptedCredentials,
              institution: input.institution,
              kind: financeAccountKindFromProviderType(remote.type),
              kindSource: "provider",
              lastSyncedAt: null,
              name: remote.officialName ?? remote.name,
              nextSyncAt: connectedAt,
              provider: "plaid",
              providerAccountId: remote.accountId,
              providerInstitutionId: remote.institutionId ?? null,
              providerAccountMask: remote.mask ?? null,
              providerPersistentAccountId: remote.persistentAccountId ?? null,
              providerAccountName: remote.name,
              providerSubtype: remote.subtype ?? null,
              providerType: remote.type ?? null,
              providerItemId: input.itemId,
              providerItemRecordId: item.id,
              status: "connected",
              syncCursor: null,
              syncState: "stale",
              userId: input.context.principal.userId,
            })
            .onConflictDoUpdate({
              set: {
                balance:
                  remote.balanceCurrent === null ? null : Math.round(remote.balanceCurrent * 100),
                currencyCode: remote.currencyCode,
                encryptedCredentials,
                institution: input.institution,
                kind: sql`CASE WHEN ${financeAccounts.kindSource} = 'user' THEN ${financeAccounts.kind} ELSE ${financeAccountKindFromProviderType(remote.type)} END`,
                kindSource: sql`CASE WHEN ${financeAccounts.kindSource} = 'user' THEN 'user' ELSE 'provider' END`,
                lastSyncAttemptAt: null,
                lastSyncedAt: null,
                name: remote.officialName ?? remote.name,
                nextSyncAt: connectedAt,
                providerInstitutionId: remote.institutionId ?? null,
                providerAccountMask: remote.mask ?? null,
                providerPersistentAccountId: remote.persistentAccountId ?? null,
                providerAccountName: remote.name,
                providerItemId: input.itemId,
                providerItemRecordId: item.id,
                providerSubtype: remote.subtype ?? null,
                providerType: remote.type ?? null,
                status: "connected",
                syncClaimExpiresAt: null,
                syncClaimId: null,
                syncCursor: null,
                syncError: null,
                syncErrorCategory: null,
                syncErrorCode: null,
                syncFailureCount: 0,
                syncRecovery: null,
                syncState: "stale",
                updatedAt: connectedAt,
              },
              target: [
                financeAccounts.userId,
                financeAccounts.provider,
                financeAccounts.providerAccountId,
              ],
            })
            .returning();
          if (!account)
            throw new AppError("internal_error", "The Plaid account could not be saved.");
          saved.push(account);
        }
        if (sourceItemIds.length > 0) {
          await tx
            .delete(financeProviderItems)
            .where(
              and(
                inArray(financeProviderItems.id, sourceItemIds),
                notExists(
                  tx
                    .select({ id: financeAccounts.id })
                    .from(financeAccounts)
                    .where(eq(financeAccounts.providerItemRecordId, financeProviderItems.id)),
                ),
              ),
            );
        }
        for (const account of saved) {
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.plaid_connected",
              after: accountAuditSnapshot(account),
              before: null,
              entityId: account.id,
              entityType: "finance_account",
              ...input.context,
            }),
          );
        }
        return saved;
      };
      const rows = await (executor ? write(executor) : db.transaction(write));
      return serializeFinanceAccountRows(
        executor ?? db,
        rows,
        input.context.principal.actorType === "user",
      );
    },

    /**
     * Folds stale copies of an account into its live connection. Runs after scheduled sync and
     * at startup, so existing duplicates resolve on deploy and new ones within a sync tick.
     * Owners whose topology is busy are skipped and retried on the next pass.
     */
    async resolveStaleAccountCopies(
      input: { limit?: number; userId?: string } = {},
    ): Promise<{ merged: number; owners: number; skipped: number }> {
      const limit = Math.min(Math.max(1, Math.trunc(input.limit ?? 50)), 200);
      const candidates = await db.execute<{ user_id: string }>(sql`
        SELECT copy.user_id
        FROM finance_accounts copy
        WHERE copy.provider = 'plaid'
          AND copy.merged_into_account_id IS NULL
          AND (copy.status <> 'connected' OR copy.provider_item_record_id IS NULL)
          ${input.userId ? sql`AND copy.user_id = ${input.userId}` : sql``}
          AND EXISTS (
            SELECT 1 FROM finance_accounts live
            WHERE live.user_id = copy.user_id
              AND live.provider = 'plaid'
              AND live.merged_into_account_id IS NULL
              AND live.status = 'connected'
              AND live.provider_item_record_id IS NOT NULL
              AND live.sync_state = 'current'
              AND live.last_synced_at IS NOT NULL
          )
        GROUP BY copy.user_id
        ORDER BY ${!input.userId && afterOwner ? sql`copy.user_id <= ${afterOwner},` : sql``} copy.user_id
        LIMIT ${limit}
      `);
      if (!input.userId) afterOwner = candidates.rows.at(-1)?.user_id;
      const failures: unknown[] = [];
      const totals = { merged: 0, owners: 0, skipped: 0 };
      for (const { user_id: userId } of candidates.rows) {
        try {
          const resolution = await db.transaction(
            async (tx): Promise<FinanceAccountCopyResolution | null> => {
              const lock = await tx.execute<{ acquired: boolean }>(
                sql`select pg_try_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${userId}`}, 0)) AS acquired`,
              );
              if (!lock.rows[0]?.acquired) return null;
              return mergeFinanceAccountCopies(tx, userId, {
                now: now(),
                requestId: "finance-account-copy-resolver",
              });
            },
          );
          if (!resolution) {
            totals.skipped += 1;
            continue;
          }
          totals.owners += 1;
          totals.merged += resolution.merged.length;
          totals.skipped += resolution.skipped;
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length)
        throw new AggregateError(
          failures,
          "Account copy resolution failed for one or more owners.",
        );
      return totals;
    },

    async backfillLegacyItems(limit = 100): Promise<FinanceProviderItemBackfillResult> {
      if (!Number.isInteger(limit) || limit < 1) {
        throw new AppError("invalid_request", "The Provider Item backfill limit must be positive.");
      }
      const boundedLimit = Math.min(limit, 100);
      const result = await db.transaction(async (tx) => {
        let blocked = 0;
        let created = 0;
        let linked = 0;
        let replayDue = 0;
        let processedGroups = 0;
        let scannedGroups = 0;
        let scanCursor: Pick<LegacyGroupCandidate, "legacyGroupingKey" | "userId"> | undefined;
        const candidates: LegacyGroupCandidate[] = [];

        while (scannedGroups < backfillCandidateScanLimit) {
          const pageLimit = Math.min(
            backfillCandidatePageSize,
            backfillCandidateScanLimit - scannedGroups,
          );
          const claimed = await tx.execute<LegacyGroupCandidate>(sql`
            WITH legacy_groups AS MATERIALIZED (
              SELECT
                account.user_id,
                account.provider,
                account.provider_item_id AS legacy_grouping_key,
                min(account.id::text)::uuid AS representative_id,
                count(*)::int AS group_size
              FROM finance_accounts account
              WHERE account.provider_item_record_id IS NULL
                AND account.provider = 'plaid'
                AND account.provider_item_id IS NOT NULL
                AND NOT EXISTS (
                  SELECT 1
                  FROM finance_provider_items terminal_item
                  WHERE terminal_item.user_id = account.user_id
                    AND terminal_item.provider = account.provider
                    AND terminal_item.legacy_grouping_key = account.provider_item_id
                    AND terminal_item.sync_state = 'blocked'
                )
              GROUP BY account.user_id, account.provider, account.provider_item_id
            )
            SELECT
              legacy_groups.user_id AS "userId",
              legacy_groups.provider,
              legacy_groups.legacy_grouping_key AS "legacyGroupingKey",
              legacy_groups.representative_id AS "representativeId",
              legacy_groups.group_size AS "groupSize"
            FROM legacy_groups
            ${
              scanCursor
                ? sql`WHERE legacy_groups.user_id > ${scanCursor.userId}
                    OR (
                      legacy_groups.user_id = ${scanCursor.userId}
                      AND legacy_groups.legacy_grouping_key > ${scanCursor.legacyGroupingKey}
                    )`
                : sql``
            }
            ORDER BY legacy_groups.user_id, legacy_groups.legacy_grouping_key,
              legacy_groups.representative_id
            LIMIT ${pageLimit}
          `);
          if (claimed.rows.length === 0) break;
          scannedGroups += claimed.rows.length;
          const lastCandidate = claimed.rows.at(-1);
          if (!lastCandidate) break;
          scanCursor = {
            legacyGroupingKey: lastCandidate.legacyGroupingKey,
            userId: lastCandidate.userId,
          };
          candidates.push(...claimed.rows);
        }

        for (const candidate of candidates) {
          if (processedGroups >= boundedLimit) break;
          const topologyLock = await tx.execute<{ acquired: boolean }>(
            sql`select pg_try_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${candidate.userId}`}, 0)) AS acquired`,
          );
          if (!topologyLock.rows[0]?.acquired) continue;
          const [existingItemSnapshot] = await tx
            .select()
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.userId, candidate.userId),
                eq(financeProviderItems.provider, "plaid"),
                eq(financeProviderItems.legacyGroupingKey, candidate.legacyGroupingKey),
              ),
            )
            .limit(1);
          const [existingItem] = existingItemSnapshot
            ? await tx
                .select()
                .from(financeProviderItems)
                .where(eq(financeProviderItems.id, existingItemSnapshot.id))
                .limit(1)
                .for("update", { skipLocked: true })
            : [];
          if (existingItemSnapshot && !existingItem) continue;
          const candidateAccountCondition = or(
            and(
              eq(financeAccounts.userId, candidate.userId),
              eq(financeAccounts.provider, "plaid"),
              eq(financeAccounts.providerItemId, candidate.legacyGroupingKey),
              isNull(financeAccounts.providerItemRecordId),
            ),
            existingItem ? eq(financeAccounts.providerItemRecordId, existingItem.id) : undefined,
          );
          const candidateAccountSnapshot = await tx
            .select()
            .from(financeAccounts)
            .where(candidateAccountCondition)
            .orderBy(asc(financeAccounts.id));
          const lockedCandidateAccounts =
            candidateAccountSnapshot.length === 0
              ? []
              : await tx
                  .select()
                  .from(financeAccounts)
                  .where(
                    inArray(
                      financeAccounts.id,
                      candidateAccountSnapshot.map((account) => account.id),
                    ),
                  )
                  .orderBy(asc(financeAccounts.id))
                  .for("update", { skipLocked: true });
          if (lockedCandidateAccounts.length !== candidateAccountSnapshot.length) continue;
          const [activeLegacyClaim] =
            lockedCandidateAccounts.length === 0
              ? []
              : await tx
                  .select({ id: financeAccounts.id })
                  .from(financeAccounts)
                  .where(
                    and(
                      inArray(
                        financeAccounts.id,
                        lockedCandidateAccounts.map((account) => account.id),
                      ),
                      isNotNull(financeAccounts.syncClaimId),
                      sql`${financeAccounts.syncClaimExpiresAt} > CURRENT_TIMESTAMP`,
                    ),
                  )
                  .limit(1);
          if (activeLegacyClaim) continue;
          const linkedTopologyRows = existingItem
            ? lockedCandidateAccounts.filter(
                (account) => account.providerItemRecordId === existingItem.id,
              )
            : [];
          if (
            linkedTopologyRows.some(
              (account) => account.userId !== candidate.userId || account.provider !== "plaid",
            )
          ) {
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          }
          const ownedRows = lockedCandidateAccounts.filter(
            (account) =>
              account.userId === candidate.userId &&
              account.provider === "plaid" &&
              account.providerItemId === candidate.legacyGroupingKey &&
              account.providerItemRecordId === null,
          );
          if (ownedRows.length !== candidate.groupSize) continue;

          const relatedRows = await tx
            .select({ provider: financeAccounts.provider, userId: financeAccounts.userId })
            .from(financeAccounts)
            .where(eq(financeAccounts.providerItemId, candidate.legacyGroupingKey));
          let blockedReason: (typeof blockedReasons)[keyof typeof blockedReasons] | undefined;
          if (relatedRows.some((row) => row.userId !== candidate.userId)) {
            blockedReason = blockedReasons.ownershipMismatch;
          } else if (relatedRows.some((row) => row.provider !== "plaid")) {
            blockedReason = blockedReasons.providerMismatch;
          }
          await tx
            .update(financeAccounts)
            .set({ syncClaimExpiresAt: null, syncClaimId: null, updatedAt: now() })
            .where(
              inArray(
                financeAccounts.id,
                lockedCandidateAccounts.map((account) => account.id),
              ),
            );

          let accessToken: string | null = null;
          if (!blockedReason) {
            const accessTokens: string[] = [];
            try {
              for (const row of ownedRows) {
                if (!row.encryptedCredentials) throw new Error("missing credentials");
                const decrypted = decryptJson<unknown>(
                  row.encryptedCredentials,
                  getEncryptionKey(),
                );
                const token = validatedAccessToken(decrypted);
                if (!token) throw new Error("invalid credentials");
                accessTokens.push(token);
              }
            } catch {
              blockedReason = blockedReasons.credentialInvalid;
            }
            if (!blockedReason) {
              accessToken = accessTokens[0] ?? null;
              if (!accessToken || accessTokens.some((token) => token !== accessToken)) {
                blockedReason = blockedReasons.credentialMismatch;
              }
            }
          }

          const cursors = ownedRows.map((row) => row.syncCursor);
          const preservedCursor =
            cursors.length > 0 &&
            cursors.every((cursor): cursor is string => cursor !== null) &&
            cursors.every((cursor) => cursor === cursors[0])
              ? (cursors[0] ?? null)
              : null;
          let needsReplay = !blockedReason && preservedCursor === null;
          const sourceCredential = ownedRows.find(
            (row) => row.encryptedCredentials !== null,
          )?.encryptedCredentials;
          const credentials: EncryptedCredentials =
            blockedReason === blockedReasons.credentialInvalid || !sourceCredential
              ? encryptJson({ accessToken: "" }, getEncryptionKey())
              : blockedReason || !accessToken
                ? sourceCredential
                : encryptJson({ accessToken }, getEncryptionKey());
          const [inserted] = existingItem
            ? []
            : await tx
                .insert(financeProviderItems)
                .values({
                  encryptedCredentials: credentials,
                  legacyGroupingKey: candidate.legacyGroupingKey,
                  nextSyncAt: blockedReason ? null : now(),
                  provider: "plaid",
                  providerItemId: null,
                  syncCursor: blockedReason ? null : preservedCursor,
                  syncError: blockedReason?.message ?? null,
                  syncErrorCategory: blockedReason ? "configuration" : null,
                  syncErrorCode: blockedReason?.code ?? null,
                  syncFailureCount: blockedReason ? 1 : 0,
                  syncRecovery: blockedReason ? "operator" : null,
                  syncState: blockedReason ? "blocked" : "stale",
                  userId: candidate.userId,
                })
                .onConflictDoNothing()
                .returning();
          const item = inserted ?? existingItem;
          if (!item) throw new AppError("conflict", "The legacy Plaid Item changed while linking.");

          let authoritativeItem = item;
          if (!inserted) {
            if (!blockedReason) {
              try {
                const itemCredentials = decryptJson<unknown>(
                  item.encryptedCredentials,
                  getEncryptionKey(),
                );
                const itemAccessToken = validatedAccessToken(itemCredentials);
                if (!itemAccessToken) {
                  blockedReason = blockedReasons.credentialInvalid;
                } else if (itemAccessToken !== accessToken) {
                  blockedReason = blockedReasons.credentialMismatch;
                }
              } catch {
                blockedReason = blockedReasons.credentialInvalid;
              }
            }

            if (blockedReason) {
              if (
                item.syncState === "blocked" &&
                item.syncErrorCode === blockedReason.code &&
                item.syncCursor === null &&
                item.nextSyncAt === null
              ) {
                continue;
              }
              const [blockedItem] = await tx
                .update(financeProviderItems)
                .set({
                  nextSyncAt: null,
                  syncClaimExpiresAt: null,
                  syncClaimGeneration: null,
                  syncClaimId: null,
                  syncClaimOwner: null,
                  syncClaimStartedAt: null,
                  syncCursor: null,
                  syncError: blockedReason.message,
                  syncErrorCategory: "configuration",
                  syncErrorCode: blockedReason.code,
                  syncFailureCount: Math.max(1, item.syncFailureCount + 1),
                  syncRecovery: "operator",
                  syncState: "blocked",
                  updatedAt: now(),
                })
                .where(eq(financeProviderItems.id, item.id))
                .returning();
              if (!blockedItem)
                throw new AppError("internal_error", "The legacy Plaid Item could not be blocked.");
              authoritativeItem = blockedItem;
              needsReplay = false;
            } else if (item.syncState === "blocked") {
              continue;
            } else {
              needsReplay =
                item.syncCursor === null ||
                ownedRows.some(
                  (row) => row.syncCursor === null || row.syncCursor !== item.syncCursor,
                );
              if (needsReplay) {
                const [replayItem] = await tx
                  .update(financeProviderItems)
                  .set({
                    nextSyncAt: now(),
                    syncClaimExpiresAt: null,
                    syncClaimGeneration: null,
                    syncClaimId: null,
                    syncClaimOwner: null,
                    syncClaimStartedAt: null,
                    syncCursor: null,
                    syncError: null,
                    syncErrorCategory: null,
                    syncErrorCode: null,
                    syncFailureCount: 0,
                    syncRecovery: null,
                    syncState: "stale",
                    updatedAt: now(),
                  })
                  .where(eq(financeProviderItems.id, item.id))
                  .returning();
                if (!replayItem)
                  throw new AppError(
                    "internal_error",
                    "The legacy Plaid Item replay could not be scheduled.",
                  );
                authoritativeItem = replayItem;
              } else if (ownedRows.length > 0) {
                const [staleItem] = await tx
                  .update(financeProviderItems)
                  .set({
                    nextSyncAt: now(),
                    syncClaimExpiresAt: null,
                    syncClaimGeneration: null,
                    syncClaimId: null,
                    syncClaimOwner: null,
                    syncClaimStartedAt: null,
                    syncError: null,
                    syncErrorCategory: null,
                    syncErrorCode: null,
                    syncFailureCount: 0,
                    syncRecovery: null,
                    syncState: "stale",
                    updatedAt: now(),
                  })
                  .where(eq(financeProviderItems.id, item.id))
                  .returning();
                if (!staleItem) {
                  throw new AppError(
                    "internal_error",
                    "The legacy Plaid Item could not be rescheduled.",
                  );
                }
                authoritativeItem = staleItem;
              }
            }
          }

          const shouldLink = Boolean(inserted) || !blockedReason;
          const linkedRows = shouldLink
            ? await tx
                .update(financeAccounts)
                .set({ providerItemRecordId: authoritativeItem.id, updatedAt: now() })
                .where(
                  and(
                    inArray(
                      financeAccounts.id,
                      ownedRows.map((row) => row.id),
                    ),
                    isNull(financeAccounts.providerItemRecordId),
                  ),
                )
                .returning({ id: financeAccounts.id })
            : [];
          if (shouldLink && linkedRows.length !== ownedRows.length) {
            throw new AppError("conflict", "The legacy Plaid account group changed while linking.");
          }
          if (inserted) created += 1;
          processedGroups += 1;
          linked += linkedRows.length;
          if (blockedReason) blocked += 1;
          if (needsReplay) replayDue += 1;
          await tx.insert(auditEvents).values({
            action: blockedReason
              ? "finance.provider_item_backfill_blocked"
              : "finance.provider_item_backfilled",
            actorId: candidate.userId,
            actorType: "system",
            after: {
              accountCount: linkedRows.length,
              provider: "plaid",
              ...(blockedReason ? { failureCode: blockedReason.code } : {}),
              replayDue: needsReplay,
            },
            before: null,
            entityId: authoritativeItem.id,
            entityType: "finance_provider_item",
            requestId: backfillRequestId,
            userId: candidate.userId,
          });
        }
        return { blocked, created, linked, replayDue };
      });
      const [outstanding] = await db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(
          and(
            eq(financeAccounts.provider, "plaid"),
            isNotNull(financeAccounts.providerItemId),
            isNull(financeAccounts.providerItemRecordId),
            notExists(
              db
                .select({ id: financeProviderItems.id })
                .from(financeProviderItems)
                .where(
                  and(
                    eq(financeProviderItems.userId, financeAccounts.userId),
                    eq(financeProviderItems.provider, financeAccounts.provider),
                    eq(financeProviderItems.legacyGroupingKey, financeAccounts.providerItemId),
                    eq(financeProviderItems.syncState, "blocked"),
                  ),
                ),
            ),
          ),
        )
        .limit(1);
      return { ...result, complete: !outstanding };
    },

    async resolveItemForAccount(userId: string, accountId: string) {
      const [item] = await db
        .select({ item: financeProviderItems })
        .from(financeAccounts)
        .innerJoin(
          financeProviderItems,
          eq(financeProviderItems.id, financeAccounts.providerItemRecordId),
        )
        .where(
          and(
            eq(financeAccounts.id, accountId),
            eq(financeAccounts.userId, userId),
            eq(financeProviderItems.userId, userId),
            eq(financeProviderItems.provider, "plaid"),
          ),
        )
        .limit(1);
      if (!item) {
        throw new AppError("not_found", "Finance account does not have an owned Provider Item.");
      }
      return item.item;
    },
  };
}
