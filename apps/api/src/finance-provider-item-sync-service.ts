import { randomUUID } from "node:crypto";
import {
  ConnectorError,
  PLAID_PAGINATION_MUTATED_CODE,
  type PlaidAccountSnapshot,
  type PlaidConnector,
  type PlaidTransactionSnapshot,
} from "@personal-os/connectors";
import {
  auditEvents,
  type Database,
  type EncryptedCredentials,
  financeAccountGaps,
  financeAccounts,
  financeProviderItems,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import type { FinanceSyncRequestResult, MaintenanceScope } from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { auditValues } from "./audit.js";
import {
  classifyConnectorSyncFailure,
  connectorRetryAt,
  connectorSyncAppError,
} from "./connector-sync-health.js";
import { AppError } from "./errors.js";
import { financeAccountKindFromProviderType } from "./finance/account-semantics.js";
import { recordFinanceBalanceSnapshots } from "./finance/balance-evidence.js";
import { reconcileCardPurposeReviews } from "./finance/card-purpose-review.js";
import {
  type FinanceRefreshDispatch,
  pendingFinanceRefreshSql,
  readFinanceRefreshDispatch,
} from "./finance/evidence-refresh-dispatch.js";
import { guardFinanceExecutionTransaction } from "./finance/execution-owner-guard.js";
import { refreshInstitutionBranding } from "./finance/institution-branding.js";
import {
  missingAccountCode,
  providerHistoryGaps,
  rememberGaps,
  rememberLegacyGaps,
} from "./finance/provider-history-gaps.js";
import {
  invalidateBankSettlements,
  retireBankTransactions,
  UnrepairedBankSplitError,
} from "./finance/provider-removal.js";
import { lockReimbursementTopology } from "./finance-reimbursement-locks.js";
import { decryptJson } from "./security.js";
import type { Principal, RequestLog } from "./types.js";
import { requireWorkspaceExecution } from "./workspace-execution.js";

export type FinanceProviderItemSyncContext = {
  /** Ordinary scheduler selections may go stale while another claim settles. */
  requireDue?: boolean;
  evidenceRefreshRequestId?: string;
  maintenance?: {
    idempotencyKey: string;
    policy: "approved_rule";
    rulebookVersion: string;
    runId: string;
  };
  maintenanceClaim?: { claimId: string; runId: string };
  principal: Principal;
  requestId: string;
};

export type FinanceSyncBatchResult = {
  attempted: number;
  failed: number;
  recovered: number;
  skipped: number;
  succeeded: number;
};

type FinanceSyncProgress = () => Promise<void>;
type FinanceWriteExecutor = Pick<Database, "delete" | "execute" | "insert" | "select" | "update">;
type PlaidCredentials = { accessToken: string };

export type PreparedFinanceProviderTransaction = {
  category: string | null;
  categoryConfidence: number | null;
  categorySource: "provider" | "rule" | null;
  isTransfer: boolean;
  merchant: string;
  needsReview: boolean;
  remote: PlaidTransactionSnapshot;
};

type ProjectionLookups = { categoryId: string | null; merchantId: string | null };

type Options = {
  assertMaintenanceClaim?: (
    executor: FinanceWriteExecutor,
    context?: FinanceProviderItemSyncContext,
  ) => Promise<void>;
  db: Database;
  encryptionKey?: string;
  log?: (entry: RequestLog) => void;
  now: () => Date;
  plaid?: PlaidConnector;
  prepareTransaction: (
    remote: PlaidTransactionSnapshot,
    userId: string,
  ) => Promise<PreparedFinanceProviderTransaction>;
  resolveProjectionLookups: (
    executor: FinanceWriteExecutor,
    userId: string,
    prepared: PreparedFinanceProviderTransaction,
  ) => Promise<ProjectionLookups>;
  resolveScopeAccountId: (userId: string, scope: MaintenanceScope) => Promise<string | undefined>;
  /** Public Plaid webhook destination each Item converges to during an ordinary sync. */
  webhookUrl?: string;
};

export type FinanceSyncRequestSource = "app_open" | "webhook";

const claimLeaseMs = 5 * 60_000;
/** The safety-net poll interval; webhooks and app opens make Items due sooner. */
const syncIntervalMs = 6 * 60 * 60_000;
/** An app open asks for a sync only when the last success is older than this. */
export const financeAppOpenSyncFreshMs = 15 * 60_000;
const batchLimit = 25;
const concurrency = 3;
const invalidCursorCodes = new Set(["plaid_invalid_cursor", "plaid_transactions_cursor_invalid"]);
const invalidCursorReplayCode = "plaid_invalid_cursor_replay_in_progress";
const invalidCursorReplayFailedCode = "plaid_invalid_cursor_replay_failed";

const missingAccountMessage = "Plaid no longer reports this account for the connection.";
const maxSyncPages = 500;

type ActiveClaim = {
  attached: ReadonlyMap<string, string | null>;
  generation: number;
  id: string;
  owner: string;
};

class MaintenanceClaimLostError extends Error {
  public constructor() {
    super("The Finance maintenance claim expired during synchronization.");
    this.name = "MaintenanceClaimLostError";
  }
}

function isClaimConflict(error: unknown): boolean {
  return (
    error instanceof MaintenanceClaimLostError ||
    (error instanceof AppError && error.code === "conflict")
  );
}

function providerDirection(remote: PlaidTransactionSnapshot): "expense" | "income" {
  return remote.amount < 0 ? "income" : "expense";
}

function normalizedCurrencyCode(value: string | null): string | null {
  return value !== null && /^[A-Z]{3}$/u.test(value) ? value : null;
}

function failureIsInvalidCursor(error: unknown): boolean {
  return error instanceof ConnectorError && invalidCursorCodes.has(error.code);
}

function databaseErrorCode(error: unknown): string | null {
  let current = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== "object" || current === null) return null;
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : null;
  }
  return null;
}

export function createFinanceProviderItemSyncService(options: Options) {
  const { db, log, now, prepareTransaction, resolveProjectionLookups, resolveScopeAccountId } =
    options;
  const claimOwner = randomUUID();

  function claimableFailureState() {
    return and(
      or(
        isNull(financeProviderItems.syncRecovery),
        eq(financeProviderItems.syncRecovery, "automatic"),
        and(
          eq(financeProviderItems.syncRecovery, "operator"),
          isNotNull(financeProviderItems.nextSyncAt),
        ),
      ),
      or(
        isNull(financeProviderItems.syncErrorCode),
        ne(financeProviderItems.syncErrorCode, invalidCursorReplayFailedCode),
      ),
    );
  }

  async function assertMaintenanceClaim(
    executor: FinanceWriteExecutor,
    context?: FinanceProviderItemSyncContext,
  ) {
    try {
      await options.assertMaintenanceClaim?.(executor, context);
    } catch (error) {
      if (isClaimConflict(error)) throw new MaintenanceClaimLostError();
      throw error;
    }
  }

  function getPlaid(): PlaidConnector {
    if (!options.plaid) {
      throw new ConnectorError({
        category: "configuration",
        code: "plaid_configuration_missing",
        disposition: "operator",
        message: "Plaid is not configured for this nohmi instance.",
        status: 503,
      });
    }
    return options.plaid;
  }

  function credentials(value: EncryptedCredentials): PlaidCredentials {
    if (!options.encryptionKey) {
      throw new ConnectorError({
        category: "configuration",
        code: "finance_encryption_configuration_missing",
        disposition: "operator",
        message: "Finance credential encryption is not configured.",
        status: 503,
      });
    }
    return decryptJson<PlaidCredentials>(value, options.encryptionKey);
  }

  async function preserveProgress(onProgress?: FinanceSyncProgress) {
    if (!onProgress) return;
    try {
      await onProgress();
    } catch (error) {
      if (isClaimConflict(error)) throw new MaintenanceClaimLostError();
      throw error;
    }
  }

  async function lockClaimAggregate(
    executor: FinanceWriteExecutor,
    itemId: string,
    claim: ActiveClaim,
    userId: string,
  ) {
    const [item] = await executor
      .select()
      .from(financeProviderItems)
      .where(
        and(
          eq(financeProviderItems.id, itemId),
          eq(financeProviderItems.userId, userId),
          eq(financeProviderItems.provider, "plaid"),
          eq(financeProviderItems.syncClaimId, claim.id),
          eq(financeProviderItems.syncClaimOwner, claim.owner),
          eq(financeProviderItems.syncClaimGeneration, claim.generation),
          sql`${financeProviderItems.syncClaimExpiresAt} > NOW()`,
        ),
      )
      .limit(1)
      .for("update");
    if (!item) {
      throw new AppError(
        "conflict",
        "The Finance Provider Item synchronization claim is no longer current.",
      );
    }
    const accounts = await lockLinkedAccounts(executor, itemId, userId);
    if (
      accounts.length !== claim.attached.size ||
      accounts.some((account) => claim.attached.get(account.id) !== account.providerAccountId)
    )
      throw new AppError("conflict", "The attached bank accounts changed during sync.");
    const activeBridges =
      accounts.length === 0
        ? []
        : await executor
            .select({ id: financeAccounts.id })
            .from(financeAccounts)
            .where(
              and(
                inArray(
                  financeAccounts.id,
                  accounts.map((account) => account.id),
                ),
                eq(financeAccounts.syncClaimId, claim.id),
                sql`${financeAccounts.syncClaimExpiresAt} > NOW()`,
              ),
            );
    if (activeBridges.length !== accounts.length) {
      throw new AppError(
        "conflict",
        "The Finance Provider Item synchronization claim is no longer current.",
      );
    }
    await executor
      .update(financeProviderItems)
      .set({
        syncClaimExpiresAt: sql`NOW() + ${claimLeaseMs} * INTERVAL '1 millisecond'`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(financeProviderItems.id, itemId),
          eq(financeProviderItems.syncClaimId, claim.id),
          eq(financeProviderItems.syncClaimOwner, claim.owner),
          eq(financeProviderItems.syncClaimGeneration, claim.generation),
        ),
      );
    await executor
      .update(financeAccounts)
      .set({
        syncClaimExpiresAt: sql`NOW() + ${claimLeaseMs} * INTERVAL '1 millisecond'`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(financeAccounts.providerItemRecordId, itemId),
          eq(financeAccounts.syncClaimId, claim.id),
        ),
      );
    return { accounts, item };
  }

  async function lockLinkedAccounts(
    executor: FinanceWriteExecutor,
    itemId: string,
    userId: string,
  ) {
    const accounts = await executor
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.providerItemRecordId, itemId))
      .orderBy(asc(financeAccounts.id))
      .for("update");
    if (accounts.some((account) => account.userId !== userId || account.provider !== "plaid")) {
      throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
    }
    return accounts;
  }

  type ScheduledItem = {
    accountId: string;
    item: typeof financeProviderItems.$inferSelect;
    refresh?: FinanceRefreshDispatch;
  };
  async function claimItem(
    itemId: string,
    context: FinanceProviderItemSyncContext,
    requireExecution: boolean,
  ): Promise<{
    accounts: Array<typeof financeAccounts.$inferSelect>;
    claim: ActiveClaim;
    item: typeof financeProviderItems.$inferSelect;
  }> {
    const claimId = randomUUID();
    return db.transaction(async (tx) => {
      await assertMaintenanceClaim(tx, context);
      let refreshDispatch: FinanceRefreshDispatch | undefined;
      let refreshAccounts: Array<typeof financeAccounts.$inferSelect> | undefined;
      if (context.evidenceRefreshRequestId) {
        await guardFinanceExecutionTransaction(tx, context.principal.userId, {
          actorIds: context.principal.actorType === "agent" ? [context.principal.actorId] : [],
          connectionIds: context.principal.authorizationConnectionId
            ? [context.principal.authorizationConnectionId]
            : [],
        });
        // Lock the actual source before re-reading eligibility: an ordinary sync may
        // have established backoff while this accelerated claim was waiting.
        await tx
          .select({ id: financeProviderItems.id })
          .from(financeProviderItems)
          .where(
            and(
              eq(financeProviderItems.id, itemId),
              eq(financeProviderItems.userId, context.principal.userId),
            ),
          )
          .for("update");
        refreshAccounts = await lockLinkedAccounts(tx, itemId, context.principal.userId);
        // Evaluate the request and token lifetime after all source-lock waits.
        const request = await readFinanceRefreshDispatch(
          tx,
          context.principal.userId,
          itemId,
          now(),
        );
        if (
          !request ||
          request.id !== context.evidenceRefreshRequestId ||
          request.actor_id !== context.principal.actorId ||
          request.actor_type !== context.principal.actorType ||
          (request.authorization_connection_id ?? null) !==
            (context.principal.authorizationConnectionId ?? null)
        )
          throw new AppError(
            "conflict",
            "The requested refresh is no longer authorized or eligible.",
          );
        refreshDispatch = request;
      }
      const [claimed] = await tx
        .update(financeProviderItems)
        .set({
          lastSyncAttemptAt: sql`NOW()`,
          syncClaimExpiresAt: sql`NOW() + ${claimLeaseMs} * INTERVAL '1 millisecond'`,
          syncClaimGeneration: sql`COALESCE(${financeProviderItems.syncClaimGeneration} + 1, 0)`,
          syncClaimId: claimId,
          syncClaimOwner: claimOwner,
          syncClaimStartedAt: sql`NOW()`,
          // Consume earlier requests under the claim lock. Later webhooks set a new marker.
          syncRequestedAt: null,
          updatedAt: sql`NOW()`,
        })
        .where(
          and(
            eq(financeProviderItems.id, itemId),
            eq(financeProviderItems.userId, context.principal.userId),
            eq(financeProviderItems.provider, "plaid"),
            claimableFailureState(),
            context.requireDue ? lte(financeProviderItems.nextSyncAt, now()) : undefined,
            or(
              isNull(financeProviderItems.syncClaimId),
              sql`${financeProviderItems.syncClaimExpiresAt} <= NOW()`,
            ),
          ),
        )
        .returning();
      if (!claimed || claimed.syncClaimGeneration === null) {
        const [unavailable] = await tx
          .select({
            activeClaim: sql<boolean>`${financeProviderItems.syncClaimId} IS NOT NULL
              AND ${financeProviderItems.syncClaimExpiresAt} > NOW()`,
            error: financeProviderItems.syncError,
            errorCode: financeProviderItems.syncErrorCode,
            nextSyncAt: financeProviderItems.nextSyncAt,
            recovery: financeProviderItems.syncRecovery,
          })
          .from(financeProviderItems)
          .where(
            and(
              eq(financeProviderItems.id, itemId),
              eq(financeProviderItems.userId, context.principal.userId),
              eq(financeProviderItems.provider, "plaid"),
            ),
          )
          .for("update")
          .limit(1);
        if (unavailable?.activeClaim) {
          throw new AppError("conflict", "This Finance Provider Item is already synchronizing.", {
            itemId,
          });
        }
        if (
          unavailable &&
          (unavailable.errorCode === invalidCursorReplayFailedCode ||
            unavailable.recovery === "reconnect" ||
            (unavailable.recovery === "operator" && unavailable.nextSyncAt === null))
        ) {
          throw new AppError(
            "service_unavailable",
            unavailable.error ??
              "This Finance Provider Item requires explicit repair before syncing.",
            { itemId },
          );
        }
        throw new AppError("conflict", "This Finance Provider Item is already synchronizing.", {
          itemId,
        });
      }
      const accounts =
        refreshAccounts ?? (await lockLinkedAccounts(tx, itemId, context.principal.userId));
      if (
        refreshDispatch &&
        !accounts.some(
          (account) =>
            account.id === refreshDispatch.account_id &&
            account.contextualRevision.toString() === refreshDispatch.account_revision &&
            account.providerAccountId === refreshDispatch.provider_account_id,
        )
      )
        throw new AppError("conflict", "The requested refresh source changed before dispatch.");
      if (accounts.length === 0) {
        throw new AppError(
          "conflict",
          "The Plaid connection changed while this sync was in progress. Retry against the current connection.",
        );
      }
      const [activeLegacyClaim] = await tx
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(
          and(
            inArray(
              financeAccounts.id,
              accounts.map((account) => account.id),
            ),
            isNotNull(financeAccounts.syncClaimId),
            ne(financeAccounts.syncClaimId, claimId),
            sql`${financeAccounts.syncClaimExpiresAt} > NOW()`,
          ),
        )
        .limit(1);
      if (activeLegacyClaim) {
        throw new AppError("conflict", "This Plaid connection is already synchronizing.");
      }
      await tx
        .update(financeAccounts)
        .set({
          syncClaimExpiresAt: sql`NOW() + ${claimLeaseMs} * INTERVAL '1 millisecond'`,
          syncClaimId: claimId,
          updatedAt: sql`NOW()`,
        })
        .where(eq(financeAccounts.providerItemRecordId, itemId));
      // Acquire all contested item/account locks before admitting this explicit
      // execution. Maintenance retains its separate lease and approved-rule authority.
      if (requireExecution)
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
      // A failure fetching the snapshot replaces account errors. Capture
      // legacy omissions before the first network wait can erase that signal.
      await rememberLegacyGaps(tx, itemId, accounts, now());
      return {
        accounts,
        claim: {
          attached: new Map(accounts.map((row) => [row.id, row.providerAccountId])),
          generation: claimed.syncClaimGeneration,
          id: claimId,
          owner: claimOwner,
        },
        item: claimed,
      };
    });
  }

  async function resolveLegacyIdentity(
    itemId: string,
    claim: ActiveClaim,
    context: FinanceProviderItemSyncContext,
    accessToken: string,
  ) {
    const snapshot = await getPlaid().getItem(accessToken);
    try {
      await db.transaction(async (tx) => {
        await assertMaintenanceClaim(tx, context);
        const { item } = await lockClaimAggregate(tx, itemId, claim, context.principal.userId);
        if (item.providerItemId !== null && item.providerItemId !== snapshot.itemId) {
          throw new ConnectorError({
            category: "configuration",
            code: "finance_provider_item_identity_mismatch",
            disposition: "operator",
            message: "The Plaid Item identity requires operator review.",
          });
        }
        await tx
          .update(financeProviderItems)
          .set({ providerItemId: snapshot.itemId, updatedAt: now() })
          .where(eq(financeProviderItems.id, itemId));
        await tx
          .update(financeAccounts)
          .set({ providerItemId: snapshot.itemId, updatedAt: now() })
          .where(eq(financeAccounts.providerItemRecordId, itemId));
      });
    } catch (error) {
      if (error instanceof ConnectorError) throw error;
      if (databaseErrorCode(error) === "23505") {
        throw new ConnectorError({
          category: "configuration",
          code: "finance_provider_item_identity_conflict",
          disposition: "operator",
          message: "The Plaid Item identity conflicts with an existing connection.",
        });
      }
      throw error;
    }
  }

  async function projectPage(input: {
    claim: ActiveClaim;
    context: FinanceProviderItemSyncContext;
    itemId: string;
    page: Awaited<ReturnType<PlaidConnector["syncTransactions"]>>;
    prepared: PreparedFinanceProviderTransaction[];
  }): Promise<number> {
    return db.transaction(async (tx) => {
      await lockReimbursementTopology(tx, input.context.principal.userId);
      await assertMaintenanceClaim(tx, input.context);
      const { accounts } = await lockClaimAggregate(
        tx,
        input.itemId,
        input.claim,
        input.context.principal.userId,
      );
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-lookups:${input.context.principal.userId}`}, 0))`,
      );
      const accountByProviderId = new Map(
        accounts.flatMap((account) =>
          account.providerAccountId ? [[account.providerAccountId, account]] : [],
        ),
      );
      const preparedForLinkedAccounts = input.prepared.filter((prepared) =>
        accountByProviderId.has(prepared.remote.accountId),
      );
      const lookupByTransactionId = new Map<string, ProjectionLookups>();
      const lookupOrder = [...preparedForLinkedAccounts].sort(
        (left, right) =>
          left.merchant.localeCompare(right.merchant) ||
          left.remote.transactionId.localeCompare(right.remote.transactionId),
      );
      for (const prepared of lookupOrder) {
        lookupByTransactionId.set(
          prepared.remote.transactionId,
          await resolveProjectionLookups(tx, input.context.principal.userId, prepared),
        );
      }

      let changed = 0;
      const removed = input.page.removed.map((entry) => entry.transactionId).sort();
      const replacements = new Set(
        preparedForLinkedAccounts.flatMap((prepared) =>
          prepared.remote.pendingTransactionId ? [prepared.remote.pendingTransactionId] : [],
        ),
      );
      const removedRows =
        removed.length === 0
          ? []
          : await tx
              .select()
              .from(financeTransactions)
              .where(
                and(
                  inArray(
                    financeTransactions.accountId,
                    accounts.map((account) => account.id),
                  ),
                  inArray(financeTransactions.providerTransactionId, removed),
                ),
              )
              .orderBy(financeTransactions.id)
              .for("update");
      const deletable = removedRows.flatMap((transaction) =>
        !transaction.pending &&
        transaction.providerTransactionId &&
        !replacements.has(transaction.providerTransactionId)
          ? [transaction.id]
          : [],
      );
      for (const transaction of removedRows) {
        if (!transaction.pending || !transaction.providerTransactionId) continue;
        await tx
          .update(financeTransactions)
          .set({
            pendingTransactionId: transaction.providerTransactionId,
            updatedAt: now(),
          })
          .where(eq(financeTransactions.id, transaction.id));
      }
      for (let offset = 0; offset < deletable.length; offset += 1_000) {
        changed += await retireBankTransactions(
          tx,
          input.context.principal.userId,
          deletable.slice(offset, offset + 1000),
          now(),
        );
      }

      for (const prepared of [...preparedForLinkedAccounts].sort((left, right) =>
        left.remote.transactionId.localeCompare(right.remote.transactionId),
      )) {
        const remote = prepared.remote;
        const localAccount = accountByProviderId.get(remote.accountId);
        if (!localAccount) continue;
        const lookups = lookupByTransactionId.get(remote.transactionId) ?? {
          categoryId: null,
          merchantId: null,
        };
        let [existing] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.accountId, localAccount.id),
              eq(financeTransactions.providerTransactionId, remote.transactionId),
            ),
          )
          .for("update")
          .limit(1);
        if (!existing && remote.pendingTransactionId) {
          [existing] = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.accountId, localAccount.id),
                eq(financeTransactions.providerTransactionId, remote.pendingTransactionId),
              ),
            )
            .for("update")
            .limit(1);
          if (existing) {
            await tx
              .update(financeTransactions)
              .set({ providerTransactionId: remote.transactionId })
              .where(eq(financeTransactions.id, existing.id));
          }
        }
        if (!existing && remote.pending) {
          // Account repair can save the posted row before this cursor reaches its pending
          // predecessor; that row names the pending id, so a second row would count it twice.
          const [successor] = await tx
            .select({ id: financeTransactions.id })
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.accountId, localAccount.id),
                eq(financeTransactions.pendingTransactionId, remote.transactionId),
              ),
            )
            .limit(1);
          if (successor) continue;
        }
        const projectedAmount = Math.round(Math.abs(remote.amount) * 100);
        const activeAllocations = existing
          ? await tx
              .select()
              .from(financeTransactionAllocations)
              .where(
                and(
                  eq(financeTransactionAllocations.transactionId, existing.id),
                  eq(financeTransactionAllocations.state, "active"),
                ),
              )
              .orderBy(financeTransactionAllocations.allocationOrder)
              .for("update")
          : [];
        const allocationAmountChanged =
          existing !== undefined && existing.amount !== projectedAmount;
        const direction = providerDirection(remote);
        const settlementChanged =
          existing &&
          (allocationAmountChanged ||
            existing.pending !== remote.pending ||
            existing.currencyCode !== normalizedCurrencyCode(remote.currencyCode) ||
            (existing.providerDirection ?? existing.direction) !== direction);
        const correction =
          existing && settlementChanged
            ? await invalidateBankSettlements(
                tx,
                existing,
                activeAllocations.map((row) => row.id),
                now(),
              )
            : null;
        const invalidateBreakdown =
          correction?.invalidateAllocation ||
          (allocationAmountChanged && activeAllocations.length > 1);
        const protectedTransaction =
          existing &&
          existing.categoryDecidedAt !== null &&
          (existing.categorySource === "user" || existing.categorySource === "agent")
            ? existing
            : null;
        const previousDirection =
          protectedTransaction?.providerDirection ??
          (protectedTransaction?.direction === "expense" ||
          protectedTransaction?.direction === "income"
            ? protectedTransaction.direction
            : null);
        const signChanged =
          protectedTransaction !== null &&
          previousDirection !== null &&
          previousDirection !== direction;
        // Replaying a high-confidence category must not silently hide
        // a correction (or another review) the owner hasn't resolved.
        const needsReview =
          !!correction ||
          invalidateBreakdown ||
          (protectedTransaction
            ? signChanged || protectedTransaction.needsReview
            : prepared.isTransfer || prepared.needsReview) ||
          (existing?.needsReview
            ? sql<boolean>`exists (select 1 from ${financeReviewCases}
                where ${financeReviewCases.userId} = ${existing.userId}
                and ${financeReviewCases.transactionId} = ${existing.id}
                and ${financeReviewCases.status} in ('open', 'deferred'))`
            : false);
        const [projected] = await tx
          .insert(financeTransactions)
          .values({
            accountId: localAccount.id,
            amount: projectedAmount,
            category: prepared.category,
            categoryConfidence: prepared.categoryConfidence,
            categoryId: lookups.categoryId,
            categorySource: prepared.categorySource,
            currencyCode: normalizedCurrencyCode(remote.currencyCode),
            direction,
            merchant: prepared.merchant,
            merchantId: lookups.merchantId,
            needsReview: prepared.isTransfer || prepared.needsReview,
            pending: remote.pending,
            pendingTransactionId: remote.pendingTransactionId,
            providerCategory: remote.personalFinanceCategory?.primary ?? null,
            providerCategoryConfidence: remote.personalFinanceCategory?.confidenceLevel ?? null,
            providerCategoryDetailed: remote.personalFinanceCategory?.detailed ?? null,
            providerDirection: direction,
            providerTransactionId: remote.transactionId,
            reconciliationStatus: prepared.isTransfer ? "candidate" : "not_applicable",
            transactionDate: remote.date,
            userId: input.context.principal.userId,
          })
          .onConflictDoUpdate({
            set: {
              amount: projectedAmount,
              category: protectedTransaction ? protectedTransaction.category : prepared.category,
              categoryConfidence: protectedTransaction
                ? protectedTransaction.categoryConfidence
                : prepared.categoryConfidence,
              categoryDecidedAt: protectedTransaction
                ? protectedTransaction.categoryDecidedAt
                : null,
              categoryId: protectedTransaction
                ? protectedTransaction.categoryId
                : lookups.categoryId,
              categoryRationale: protectedTransaction
                ? protectedTransaction.categoryRationale
                : null,
              categorySource: protectedTransaction
                ? protectedTransaction.categorySource
                : prepared.categorySource,
              currencyCode: normalizedCurrencyCode(remote.currencyCode),
              direction:
                protectedTransaction && !correction
                  ? signChanged && protectedTransaction.direction !== "transfer"
                    ? direction
                    : protectedTransaction.direction
                  : direction,
              merchant: prepared.merchant,
              merchantId: lookups.merchantId,
              needsReview,
              pending: remote.pending,
              pendingTransactionId: remote.pendingTransactionId,
              providerCategory: remote.personalFinanceCategory?.primary ?? null,
              providerCategoryConfidence: remote.personalFinanceCategory?.confidenceLevel ?? null,
              providerCategoryDetailed: remote.personalFinanceCategory?.detailed ?? null,
              providerDirection: direction,
              reconciliationStatus:
                protectedTransaction && !correction
                  ? protectedTransaction.reconciliationStatus
                  : prepared.isTransfer
                    ? "candidate"
                    : "not_applicable",
              transactionDate: remote.date,
              transferGroupId:
                protectedTransaction && !correction ? protectedTransaction.transferGroupId : null,
              updatedAt: now(),
            },
            target: [financeTransactions.accountId, financeTransactions.providerTransactionId],
          })
          .returning({ id: financeTransactions.id });
        if (!projected) throw new AppError("conflict", "The provider transaction was not saved.");
        if (!invalidateBreakdown && allocationAmountChanged && activeAllocations.length === 1) {
          await tx
            .update(financeTransactionAllocations)
            .set({
              amount: projectedAmount,
              revision: sql`${financeTransactionAllocations.revision} + 1`,
              updatedAt: now(),
            })
            .where(eq(financeTransactionAllocations.id, activeAllocations[0]?.id ?? ""));
        } else if (invalidateBreakdown) {
          await tx
            .update(financeTransactionAllocations)
            .set({ invalidatedAt: now(), state: "invalidated", updatedAt: now() })
            .where(
              and(
                eq(financeTransactionAllocations.transactionId, projected.id),
                eq(financeTransactionAllocations.state, "active"),
              ),
            );
        }
        if (invalidateBreakdown || correction) {
          const [openReview] = await tx
            .select({ id: financeReviewCases.id })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, projected.id),
                inArray(financeReviewCases.status, ["open", "deferred"]),
                eq(financeReviewCases.reason, "amount_changed"),
              ),
            )
            .for("update")
            .limit(1);
          if (!openReview) {
            await tx.insert(financeReviewCases).values({
              rationale: correction
                ? "The bank changed a transaction used in a payment or reimbursement. Check its amount, direction and linked records."
                : "The provider changed a split transaction amount. Review the archived allocation evidence and set a new exact breakdown.",
              reason: "amount_changed",
              status: "open",
              transactionId: projected.id,
              userId: input.context.principal.userId,
            });
          }
        }
        if (signChanged && existing && !correction) {
          const [review] = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.transactionId, existing.id),
                inArray(financeReviewCases.status, ["deferred", "open"]),
                eq(financeReviewCases.reason, "refund_or_reversal"),
              ),
            )
            .orderBy(desc(financeReviewCases.updatedAt))
            .for("update")
            .limit(1);
          if (review) {
            await tx
              .update(financeReviewCases)
              .set({
                rationale: "The provider changed the transaction direction after categorization.",
                reason: "refund_or_reversal",
                suggestedCategoryId: existing.categoryId,
                updatedAt: now(),
              })
              .where(eq(financeReviewCases.id, review.id));
          } else {
            await tx.insert(financeReviewCases).values({
              rationale: "The provider changed the transaction direction after categorization.",
              reason: "refund_or_reversal",
              status: "open",
              suggestedCategoryId: existing.categoryId,
              transactionId: existing.id,
              userId: input.context.principal.userId,
            });
          }
        }
        changed += 1;
      }

      if (!input.page.hasMore) {
        const deferred = await tx
          .select({ id: financeTransactions.id })
          .from(financeTransactions)
          .where(
            and(
              inArray(
                financeTransactions.accountId,
                accounts.map((account) => account.id),
              ),
              eq(financeTransactions.pending, true),
              sql`${financeTransactions.pendingTransactionId} = ${financeTransactions.providerTransactionId}`,
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        for (let offset = 0; offset < deferred.length; offset += 1000)
          changed += await retireBankTransactions(
            tx,
            input.context.principal.userId,
            deferred.slice(offset, offset + 1000).map((row) => row.id),
            now(),
          );
      }

      // Charges on a card with a purpose are asked about, never re-sorted.
      await reconcileCardPurposeReviews(tx, {
        accountIds: accounts.map((account) => account.id),
        now: now(),
        userId: input.context.principal.userId,
      });

      const updatedAt = now();
      await tx
        .update(financeProviderItems)
        .set({ syncCursor: input.page.nextCursor, updatedAt })
        .where(eq(financeProviderItems.id, input.itemId));
      await tx
        .update(financeAccounts)
        .set({ syncCursor: input.page.nextCursor, updatedAt })
        .where(eq(financeAccounts.providerItemRecordId, input.itemId));
      await tx.insert(auditEvents).values(
        auditValues({
          action: "finance.plaid_page_projected",
          after: {
            added: input.page.added.filter((remote) => accountByProviderId.has(remote.accountId))
              .length,
            changed,
            hasMore: input.page.hasMore,
            modified: input.page.modified.filter((remote) =>
              accountByProviderId.has(remote.accountId),
            ).length,
            removed: removedRows.length,
          },
          before: null,
          entityId: input.itemId,
          entityType: "finance_provider_item",
          ...input.context,
        }),
      );
      return changed;
    });
  }

  async function projectAccounts(input: {
    accounts: PlaidAccountSnapshot[];
    brandingUpdate: Awaited<ReturnType<typeof refreshInstitutionBranding>>;
    claim: ActiveClaim;
    context: FinanceProviderItemSyncContext;
    itemId: string;
  }): Promise<{ currentAccountIds: string[] }> {
    return db.transaction(async (tx) => {
      await assertMaintenanceClaim(tx, input.context);
      const { accounts: linkedAccounts, item } = await lockClaimAggregate(
        tx,
        input.itemId,
        input.claim,
        input.context.principal.userId,
      );
      if (input.brandingUpdate) {
        await tx
          .update(financeProviderItems)
          .set(input.brandingUpdate)
          .where(eq(financeProviderItems.id, input.itemId));
      }
      const snapshotByProviderId = new Map(
        input.accounts.map((account) => [account.accountId, account]),
      );
      let projected = 0;
      const currentAccountIds: string[] = [];
      const missingAccountIds: string[] = [];
      const balances: {
        accountId: string;
        balanceCents: number | null;
        currencyCode: string | null;
      }[] = [];
      for (const linkedAccount of linkedAccounts) {
        const snapshot = linkedAccount.providerAccountId
          ? snapshotByProviderId.get(linkedAccount.providerAccountId)
          : undefined;
        if (!snapshot) {
          missingAccountIds.push(linkedAccount.id);
          continue;
        }
        await tx
          .update(financeAccounts)
          .set({
            balance:
              snapshot.balanceCurrent === null ? null : Math.round(snapshot.balanceCurrent * 100),
            currencyCode: normalizedCurrencyCode(snapshot.currencyCode),
            kind: sql`CASE WHEN ${financeAccounts.kindSource} = 'user' THEN ${financeAccounts.kind} ELSE ${financeAccountKindFromProviderType(snapshot.type)} END`,
            kindSource: sql`CASE WHEN ${financeAccounts.kindSource} = 'user' THEN 'user' ELSE 'provider' END`,
            name: sql`coalesce(${financeAccounts.userAlias}, ${snapshot.officialName ?? snapshot.name})`,
            providerItemId: item.providerItemId,
            providerInstitutionId: snapshot.institutionId ?? null,
            providerAccountMask: snapshot.mask ?? null,
            providerPersistentAccountId: snapshot.persistentAccountId ?? null,
            providerAccountName: snapshot.name,
            providerSubtype: snapshot.subtype ?? null,
            providerType: snapshot.type ?? null,
            updatedAt: now(),
          })
          .where(eq(financeAccounts.id, linkedAccount.id));
        balances.push({
          accountId: linkedAccount.id,
          balanceCents:
            snapshot.balanceCurrent === null ? null : Math.round(snapshot.balanceCurrent * 100),
          currencyCode: normalizedCurrencyCode(snapshot.currencyCode),
        });
        projected += 1;
        currentAccountIds.push(linkedAccount.id);
      }
      // The bank's own balance, kept as evidence the ledger is checked against.
      await recordFinanceBalanceSnapshots(tx, input.context.principal.userId, now(), balances);
      await rememberGaps(
        tx,
        item.id,
        linkedAccounts.filter((row) => missingAccountIds.includes(row.id)),
        item.syncCursor ?? "",
        now(),
      );
      if (missingAccountIds.length > 0) {
        await tx
          .update(financeAccounts)
          .set({
            balance: null,
            nextSyncAt: null,
            status: "needs_reauth",
            providerItemId: item.providerItemId,
            syncError: missingAccountMessage,
            syncErrorCategory: "not_found",
            syncErrorCode: missingAccountCode,
            syncFailureCount: 1,
            syncRecovery: "operator",
            syncState: "blocked",
            updatedAt: now(),
          })
          .where(inArray(financeAccounts.id, missingAccountIds));
      }
      if (projected > 0 || missingAccountIds.length > 0) {
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.plaid_accounts_projected",
            after: { missing: missingAccountIds.length, projected },
            before: null,
            entityId: input.itemId,
            entityType: "finance_provider_item",
            ...input.context,
          }),
        );
      }
      return { currentAccountIds };
    });
  }

  async function settleSuccess(input: {
    accountId: string;
    changed: number;
    claim: ActiveClaim;
    context: FinanceProviderItemSyncContext;
    currentAccountIds: string[];
    itemId: string;
  }) {
    const completedAt = now();
    await db.transaction(async (tx) => {
      await assertMaintenanceClaim(tx, input.context);
      const { item } = await lockClaimAggregate(
        tx,
        input.itemId,
        input.claim,
        input.context.principal.userId,
      );
      // Request writers take the same Item lock. No clock comparison or precision loss.
      const requestedDuringClaim = item.syncRequestedAt !== null;
      const nextSyncAt = requestedDuringClaim
        ? completedAt
        : new Date(completedAt.getTime() + syncIntervalMs);
      await tx
        .update(financeProviderItems)
        .set({
          lastSyncedAt: completedAt,
          nextSyncAt,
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
          syncState: "current",
          updatedAt: completedAt,
        })
        .where(eq(financeProviderItems.id, input.itemId));
      const blocked = await providerHistoryGaps(tx, input.currentAccountIds, completedAt);
      for (const [id, failure] of blocked) {
        await tx
          .update(financeAccounts)
          .set({
            ...failure,
            status: "connected",
            updatedAt: completedAt,
          })
          .where(
            and(
              eq(financeAccounts.id, id),
              eq(financeAccounts.userId, input.context.principal.userId),
              eq(financeAccounts.providerItemRecordId, input.itemId),
            ),
          );
      }
      const currentAccountIds = input.currentAccountIds.filter((id) => !blocked.has(id));
      if (currentAccountIds.length > 0) {
        await tx
          .update(financeAccountGaps)
          .set({ restoredAt: completedAt })
          .where(
            and(
              eq(financeAccountGaps.userId, input.context.principal.userId),
              inArray(financeAccountGaps.accountId, currentAccountIds),
              isNull(financeAccountGaps.restoredAt),
            ),
          );
        await tx
          .update(financeAccounts)
          .set({
            lastSyncedAt: completedAt,
            nextSyncAt,
            syncClaimExpiresAt: null,
            syncClaimId: null,
            syncError: null,
            syncErrorCategory: null,
            syncErrorCode: null,
            syncFailureCount: 0,
            syncRecovery: null,
            syncState: "current",
            status: "connected",
            updatedAt: completedAt,
          })
          .where(inArray(financeAccounts.id, currentAccountIds));
      }
      await tx
        .update(financeAccounts)
        .set({ syncClaimExpiresAt: null, syncClaimId: null, updatedAt: completedAt })
        .where(eq(financeAccounts.providerItemRecordId, input.itemId));
      await tx.insert(auditEvents).values(
        auditValues({
          action: "finance.plaid_synced",
          after: { changed: input.changed },
          before: null,
          entityId: input.accountId,
          entityType: "finance_account",
          ...input.context,
        }),
      );
    });
  }

  async function settleFailure(input: {
    accountId: string;
    claim: ActiveClaim;
    context: FinanceProviderItemSyncContext;
    currentAccountIds?: string[];
    error: unknown;
    itemId: string;
    /** The Item cursor when this pass claimed it, before any page moved it. */
    startCursor: string | null;
  }): Promise<{
    failure: ReturnType<typeof classifyConnectorSyncFailure>;
    nextSyncAt: Date | null;
  }> {
    const failedAt = now();
    const invalidCursorReported = failureIsInvalidCursor(input.error);
    let failure = classifyConnectorSyncFailure(input.error, "plaid");
    // Preserve the cursor and use normal operator backoff. The next retry
    // applies this page after scripts/finance-ledger-repair.ts converts it.
    if (input.error instanceof UnrepairedBankSplitError)
      failure = {
        ...failure,
        category: "rejected",
        code: "finance_unrepaired_split",
        message:
          "A previous split needs review before bank updates can continue. Contact support to check the split.",
        recovery: "operator",
      };
    let nextSyncAt: Date | null = null;
    await db.transaction(async (tx) => {
      await assertMaintenanceClaim(tx, input.context);
      const { item } = await lockClaimAggregate(
        tx,
        input.itemId,
        input.claim,
        input.context.principal.userId,
      );
      const replayInProgress = item.syncErrorCode === invalidCursorReplayCode;
      const replayScheduled =
        invalidCursorReported && !replayInProgress && item.syncCursor !== null;
      const replayFailed = invalidCursorReported && (replayInProgress || item.syncCursor === null);
      if (replayFailed) {
        failure = {
          ...failure,
          code: invalidCursorReplayFailedCode,
          message: "Plaid could not restart transaction synchronization. nohmi is resolving this.",
          recovery: "operator",
        };
      }
      // Plaid refuses to continue a multi-page update after its data changed: only the cursor
      // before page one works again. When no page moved the cursor in this pass, the stored one is
      // itself a checkpoint inside an interrupted update, so only a full replay is safe.
      const restartedCursor =
        input.error instanceof ConnectorError && input.error.code === PLAID_PAGINATION_MUTATED_CODE
          ? { syncCursor: item.syncCursor === input.startCursor ? null : input.startCursor }
          : {};
      const failureCount = item.syncFailureCount + 1;
      nextSyncAt = replayFailed
        ? null
        : replayScheduled
          ? failedAt
          : failure.recovery === "reconnect"
            ? null
            : connectorRetryAt({
                accountId: item.id,
                failureCount,
                now: failedAt,
                retryAfterMs: failure.retryAfterMs,
              });
      const preserveReplayMarker =
        replayInProgress && !invalidCursorReported && failure.recovery === "automatic";
      const itemValues = replayScheduled
        ? {
            nextSyncAt: failedAt,
            syncCursor: null,
            syncError: "Plaid transaction history is being replayed from a safe checkpoint.",
            syncErrorCategory: "rejected" as const,
            syncErrorCode: invalidCursorReplayCode,
            syncFailureCount: failureCount,
            syncRecovery: "automatic" as const,
            syncState: "retrying" as const,
          }
        : preserveReplayMarker
          ? {
              nextSyncAt,
              syncError: item.syncError,
              syncErrorCategory: item.syncErrorCategory,
              syncErrorCode: invalidCursorReplayCode,
              syncFailureCount: failureCount,
              syncRecovery: "automatic" as const,
              syncState: "retrying" as const,
            }
          : {
              nextSyncAt,
              syncError: failure.message,
              syncErrorCategory: failure.category,
              syncErrorCode: failure.code,
              syncFailureCount: failureCount,
              syncRecovery: failure.recovery,
              syncState:
                failure.recovery === "automatic" ? ("retrying" as const) : ("blocked" as const),
            };
      await tx
        .update(financeProviderItems)
        .set({
          ...itemValues,
          ...restartedCursor,
          syncClaimExpiresAt: null,
          syncClaimGeneration: null,
          syncClaimId: null,
          syncClaimOwner: null,
          syncClaimStartedAt: null,
          updatedAt: failedAt,
        })
        .where(eq(financeProviderItems.id, input.itemId));
      if (input.currentAccountIds === undefined || input.currentAccountIds.length > 0) {
        await tx
          .update(financeAccounts)
          .set({
            ...(replayScheduled ? { syncCursor: null } : restartedCursor),
            ...(failure.recovery === "reconnect" && !replayScheduled
              ? { status: "needs_reauth" as const }
              : {}),
            nextSyncAt: itemValues.nextSyncAt,
            syncClaimExpiresAt: null,
            syncClaimId: null,
            syncError: itemValues.syncError,
            syncErrorCategory: itemValues.syncErrorCategory,
            syncErrorCode: itemValues.syncErrorCode,
            syncFailureCount: itemValues.syncFailureCount,
            syncRecovery: itemValues.syncRecovery,
            syncState: itemValues.syncState,
            updatedAt: failedAt,
          })
          .where(
            input.currentAccountIds === undefined
              ? eq(financeAccounts.providerItemRecordId, input.itemId)
              : inArray(financeAccounts.id, input.currentAccountIds),
          );
      }
      await tx
        .update(financeAccounts)
        .set({ syncClaimExpiresAt: null, syncClaimId: null, updatedAt: failedAt })
        .where(eq(financeAccounts.providerItemRecordId, input.itemId));
      await tx.insert(auditEvents).values(
        auditValues({
          action: replayScheduled
            ? "finance.plaid_cursor_replay_scheduled"
            : "finance.plaid_sync_failed",
          after: replayScheduled
            ? { replayScheduled: true }
            : { failureCode: failure.code, recovery: failure.recovery },
          before: null,
          entityId: input.itemId,
          entityType: "finance_provider_item",
          ...input.context,
        }),
      );
    });
    return { failure, nextSyncAt };
  }

  /**
   * Converges an Item's Plaid webhook to the configured URL under the sync claim. Failure never
   * fails the sync: the next ordinary sync tries again and polling continues meanwhile.
   */
  async function registerWebhook(
    itemId: string,
    claim: ActiveClaim,
    item: typeof financeProviderItems.$inferSelect,
    context: FinanceProviderItemSyncContext,
    accessToken: string,
  ) {
    const webhookUrl = options.webhookUrl;
    const provider = getPlaid();
    if (!webhookUrl || item.webhookUrl === webhookUrl || !provider.updateItemWebhook) return;
    try {
      await provider.updateItemWebhook(accessToken, webhookUrl);
    } catch (error) {
      log?.({
        code: error instanceof ConnectorError ? error.code : "plaid_webhook_update_failed",
        durationMs: 0,
        event: "plaid_webhook_registration_failed",
        method: "CONNECTOR",
        path: `/internal/finances/provider-items/${itemId}/webhook`,
        provider: "plaid",
        requestId: `sync:finance:${claim.id}`,
        status: error instanceof ConnectorError ? (error.status ?? 503) : 503,
      });
      return;
    }
    await db.transaction(async (tx) => {
      await assertMaintenanceClaim(tx, context);
      await lockClaimAggregate(tx, itemId, claim, context.principal.userId);
      await tx
        .update(financeProviderItems)
        .set({ updatedAt: now(), webhookUrl })
        .where(eq(financeProviderItems.id, itemId));
    });
  }

  async function synchronizeItem(
    itemId: string,
    accountId: string,
    context: FinanceProviderItemSyncContext,
    onProgress?: FinanceSyncProgress,
    requireExecution = false,
  ) {
    const startedAt = Date.now();
    const claimed = await claimItem(itemId, context, requireExecution);
    const previousFailureCount = claimed.item.syncFailureCount;
    const linkedProviderAccountIds = new Set(
      claimed.accounts.flatMap((account) =>
        account.providerAccountId ? [account.providerAccountId] : [],
      ),
    );
    let currentAccountIds: string[] | undefined;
    try {
      await preserveProgress(onProgress);
      const accessToken = credentials(claimed.item.encryptedCredentials).accessToken;
      if (!claimed.item.providerItemId) {
        await resolveLegacyIdentity(itemId, claimed.claim, context, accessToken);
      }
      await preserveProgress(onProgress);
      const accountSnapshots = await getPlaid().getAccounts(accessToken);
      await preserveProgress(onProgress);
      const institutionId = accountSnapshots[0]?.institutionId;
      const provider = getPlaid();
      const brandingUpdate =
        provider.getInstitutionBranding && institutionId !== undefined
          ? await refreshInstitutionBranding(
              claimed.item,
              institutionId,
              now(),
              provider.getInstitutionBranding.bind(provider),
            )
          : null;
      await preserveProgress(onProgress);
      await registerWebhook(itemId, claimed.claim, claimed.item, context, accessToken);
      await preserveProgress(onProgress);
      const accountProjection = await projectAccounts({
        accounts: accountSnapshots,
        brandingUpdate,
        claim: claimed.claim,
        context,
        itemId,
      });
      currentAccountIds = accountProjection.currentAccountIds;
      // The account snapshot governs balance freshness, not authorization. The
      // Item cursor covers every attached sibling, even those missing a balance.
      let cursor = claimed.item.syncCursor;
      let hasMore = true;
      let changed = 0;
      let pages = 0;
      while (hasMore) {
        pages += 1;
        if (pages > maxSyncPages) {
          throw new ConnectorError({
            category: "invalid_response",
            code: "plaid_sync_page_limit_exceeded",
            disposition: "operator",
            message: "Plaid did not finish transaction synchronization.",
          });
        }
        await preserveProgress(onProgress);
        const providerPage = await getPlaid().syncTransactions({ accessToken, cursor });
        await preserveProgress(onProgress);
        if (providerPage.hasMore && providerPage.nextCursor === cursor) {
          throw new ConnectorError({
            category: "invalid_response",
            code: "plaid_sync_cursor_not_advancing",
            disposition: "operator",
            message: "Plaid returned an invalid response.",
          });
        }
        if (
          [...providerPage.added, ...providerPage.modified].some(
            (remote) => remote.pendingTransactionId === remote.transactionId,
          )
        ) {
          throw new ConnectorError({
            category: "invalid_response",
            code: "plaid_invalid_response",
            disposition: "retry",
            message: "Plaid returned an invalid response.",
          });
        }
        const page = {
          ...providerPage,
          added: providerPage.added.filter((remote) =>
            linkedProviderAccountIds.has(remote.accountId),
          ),
          modified: providerPage.modified.filter((remote) =>
            linkedProviderAccountIds.has(remote.accountId),
          ),
        };
        const prepared = await Promise.all(
          [...page.added, ...page.modified].map((remote) =>
            prepareTransaction(remote, context.principal.userId),
          ),
        );
        changed += await projectPage({
          claim: claimed.claim,
          context,
          itemId,
          page,
          prepared,
        });
        cursor = page.nextCursor;
        hasMore = page.hasMore;
      }
      await preserveProgress(onProgress);
      await settleSuccess({
        accountId,
        changed,
        claim: claimed.claim,
        context,
        currentAccountIds,
        itemId,
      });
      log?.({
        accountId,
        durationMs: Date.now() - startedAt,
        event: "connector_sync_completed",
        method: "CONNECTOR",
        path: `/internal/finances/provider-items/${itemId}/sync`,
        provider: "plaid",
        requestId: `sync:finance:${claimed.claim.id}`,
        status: 200,
      });
      if (previousFailureCount > 0) {
        log?.({
          accountId,
          durationMs: Date.now() - startedAt,
          event: "connector_sync_recovered",
          failureCount: previousFailureCount,
          method: "CONNECTOR",
          path: `/internal/finances/provider-items/${itemId}/sync`,
          provider: "plaid",
          requestId: `sync:finance:${claimed.claim.id}`,
          status: 200,
        });
      }
      return { changed };
    } catch (error) {
      if (isClaimConflict(error)) {
        throw new AppError(
          "conflict",
          error instanceof Error ? error.message : "The synchronization claim was lost.",
        );
      }
      let settled: Awaited<ReturnType<typeof settleFailure>>;
      try {
        settled = await settleFailure({
          accountId,
          claim: claimed.claim,
          context,
          ...(currentAccountIds === undefined ? {} : { currentAccountIds }),
          error,
          itemId,
          startCursor: claimed.item.syncCursor,
        });
      } catch (settlementError) {
        if (isClaimConflict(settlementError)) {
          throw new AppError(
            "conflict",
            settlementError instanceof Error
              ? settlementError.message
              : "The synchronization claim was lost.",
          );
        }
        throw settlementError;
      }
      log?.({
        accountId,
        category: settled.failure.category,
        code: settled.failure.code,
        transportCode: settled.failure.transportCode,
        transportPhase: settled.failure.transportPhase,
        disposition: settled.failure.recovery,
        durationMs: Date.now() - startedAt,
        event: "connector_sync_failed",
        failureCount: claimed.item.syncFailureCount + 1,
        method: "CONNECTOR",
        nextSyncAt: settled.nextSyncAt?.toISOString() ?? null,
        path: `/internal/finances/provider-items/${itemId}/sync`,
        provider: "plaid",
        requestId: `sync:finance:${claimed.claim.id}`,
        status: settled.failure.status ?? 503,
      });
      throw connectorSyncAppError(settled.failure, accountId, "plaid", settled.nextSyncAt);
    }
  }

  async function selectedDueItems(
    userId?: string,
    targetAccountId?: string,
    includeRefresh = false,
  ): Promise<ScheduledItem[]> {
    const selectedAt = now();
    if (targetAccountId) {
      return db
        .select({
          accountId: financeAccounts.id,
          item: financeProviderItems,
        })
        .from(financeAccounts)
        .innerJoin(
          financeProviderItems,
          eq(financeProviderItems.id, financeAccounts.providerItemRecordId),
        )
        .where(
          and(
            eq(financeAccounts.id, targetAccountId),
            userId ? eq(financeAccounts.userId, userId) : undefined,
            eq(financeAccounts.provider, "plaid"),
            eq(financeProviderItems.userId, financeAccounts.userId),
            eq(financeProviderItems.provider, "plaid"),
            claimableFailureState(),
            lte(financeProviderItems.nextSyncAt, selectedAt),
          ),
        )
        .limit(1);
    }
    const items = await db
      .select()
      .from(financeProviderItems)
      .where(
        and(
          userId ? eq(financeProviderItems.userId, userId) : undefined,
          eq(financeProviderItems.provider, "plaid"),
          claimableFailureState(),
          includeRefresh
            ? or(
                lte(financeProviderItems.nextSyncAt, selectedAt),
                sql`EXISTS (${pendingFinanceRefreshSql(selectedAt)})`,
              )
            : lte(financeProviderItems.nextSyncAt, selectedAt),
          exists(
            db
              .select({ id: financeAccounts.id })
              .from(financeAccounts)
              .where(
                and(
                  eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
                  eq(financeAccounts.userId, financeProviderItems.userId),
                  eq(financeAccounts.provider, "plaid"),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(financeProviderItems.nextSyncAt), asc(financeProviderItems.updatedAt))
      .limit(batchLimit);
    if (items.length === 0) return [];
    const representatives = await db
      .select({ id: financeAccounts.id, itemId: financeAccounts.providerItemRecordId })
      .from(financeAccounts)
      .innerJoin(
        financeProviderItems,
        eq(financeProviderItems.id, financeAccounts.providerItemRecordId),
      )
      .where(
        and(
          inArray(
            financeAccounts.providerItemRecordId,
            items.map((item) => item.id),
          ),
          eq(financeAccounts.userId, financeProviderItems.userId),
          eq(financeAccounts.provider, "plaid"),
        ),
      )
      .orderBy(asc(financeAccounts.id));
    const accountByItem = new Map<string, string>();
    for (const row of representatives) {
      if (row.itemId && !accountByItem.has(row.itemId)) accountByItem.set(row.itemId, row.id);
    }
    const selected: ScheduledItem[] = [];
    for (const item of items) {
      const accountId = accountByItem.get(item.id);
      if (!accountId) continue;
      if (includeRefresh && (!item.nextSyncAt || item.nextSyncAt > selectedAt)) {
        const refresh = await readFinanceRefreshDispatch(db, item.userId, item.id, selectedAt);
        if (refresh) selected.push({ accountId: refresh.account_id, item, refresh });
      } else selected.push({ accountId, item });
    }
    return selected;
  }

  /**
   * Durably asks the scheduler to sync now. Only scheduling metadata changes:
   * no provider request runs here and no transaction is written. Backoff and repair states keep
   * their own schedule, and an Item whose claim is in flight is marked to run again after it.
   */
  async function requestSync(
    scope: { providerItemId: string } | { userId: string },
    source: FinanceSyncRequestSource,
  ): Promise<FinanceSyncRequestResult> {
    const startedAt = Date.now();
    // Serialize classification and scheduling with both claim acquisition and settlement.
    // Stable lock order also covers simultaneous owner-wide opens and webhook requests.
    const { result, matched } = await db.transaction(async (tx) => {
      const at = now();
      const staleBefore = new Date(at.getTime() - financeAppOpenSyncFreshMs);
      const items = await tx
        .select({
          activeClaim: sql<boolean>`(${financeProviderItems.syncClaimId} IS NOT NULL
          AND ${financeProviderItems.syncClaimExpiresAt} > NOW())`,
          id: financeProviderItems.id,
          lastSyncedAt: financeProviderItems.lastSyncedAt,
          nextSyncAt: financeProviderItems.nextSyncAt,
          recovery: financeProviderItems.syncRecovery,
        })
        .from(financeProviderItems)
        .where(
          and(
            "providerItemId" in scope
              ? eq(financeProviderItems.providerItemId, scope.providerItemId)
              : eq(financeProviderItems.userId, scope.userId),
            eq(financeProviderItems.provider, "plaid"),
            exists(
              db
                .select({ id: financeAccounts.id })
                .from(financeAccounts)
                .where(
                  and(
                    eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
                    eq(financeAccounts.userId, financeProviderItems.userId),
                    eq(financeAccounts.provider, "plaid"),
                  ),
                ),
            ),
          ),
        )
        .orderBy(asc(financeProviderItems.id))
        .for("update");
      const counts: FinanceSyncRequestResult = {
        alreadyDue: 0,
        fresh: 0,
        inFlight: 0,
        requested: 0,
        unavailable: 0,
      };
      const candidates: string[] = [];
      const marked: string[] = [];
      // Without a configured provider no scheduled sync can succeed. Making Items due would only
      // turn healthy connections into failed, retrying ones, so leave their schedule untouched.
      const providerConfigured = options.plaid !== undefined;
      for (const item of items) {
        if (!providerConfigured || item.recovery !== null) counts.unavailable += 1;
        else if (item.activeClaim) counts.inFlight += 1;
        else if (item.nextSyncAt !== null && item.nextSyncAt <= at) counts.alreadyDue += 1;
        else if (
          source === "app_open" &&
          item.lastSyncedAt !== null &&
          item.lastSyncedAt >= staleBefore
        )
          counts.fresh += 1;
        else {
          candidates.push(item.id);
          continue;
        }
        // Only a webhook carries news a running or retrying sync may have missed.
        if (source === "webhook" && providerConfigured) marked.push(item.id);
      }
      if (candidates.length > 0) {
        await tx
          .update(financeProviderItems)
          .set({ nextSyncAt: at, syncRequestedAt: sql`NOW()`, updatedAt: at })
          .where(inArray(financeProviderItems.id, candidates));
        counts.requested = candidates.length;
      }
      if (marked.length > 0)
        await tx
          .update(financeProviderItems)
          .set({
            syncRequestedAt: sql`NOW()`,
            // A live manual claim may have a future poll. Leave it recoverable if the worker exits.
            nextSyncAt: sql`CASE WHEN ${financeProviderItems.syncRecovery} IS NULL
            THEN LEAST(${financeProviderItems.nextSyncAt}, ${at.toISOString()}::timestamptz)
            ELSE ${financeProviderItems.nextSyncAt} END`,
          })
          .where(inArray(financeProviderItems.id, marked));
      return { result: counts, matched: items.length };
    });
    log?.({
      durationMs: Date.now() - startedAt,
      event: "finance_sync_requested",
      matchedItemCount: matched,
      method: source === "webhook" ? "WEBHOOK" : "POST",
      path: "/internal/finances/sync-requests",
      provider: "plaid",
      requestId: randomUUID(),
      requestedItemCount: result.requested,
      source,
      status: 200,
    });
    return result;
  }

  async function syncSelected(
    selected: Awaited<ReturnType<typeof selectedDueItems>>,
    contextFor: (entry: (typeof selected)[number]) => FinanceProviderItemSyncContext,
    onProgress?: FinanceSyncProgress,
  ): Promise<FinanceSyncBatchResult> {
    const result: FinanceSyncBatchResult = {
      attempted: selected.length,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 0,
    };
    let cursor = 0;
    const worker = async () => {
      while (cursor < selected.length) {
        const entry = selected[cursor];
        cursor += 1;
        if (!entry) continue;
        try {
          await synchronizeItem(
            entry.item.id,
            entry.accountId,
            {
              ...contextFor(entry),
              requireDue: !entry.refresh,
            },
            onProgress,
          );
          result.succeeded += 1;
          if (entry.item.syncFailureCount > 0) result.recovered += 1;
        } catch (error) {
          if (error instanceof AppError && error.code === "conflict") result.skipped += 1;
          else result.failed += 1;
        }
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(concurrency, selected.length) }, async () => worker()),
    );
    return result;
  }

  return {
    /** A verified Plaid webhook for this Item: make it due; never sync or write inline. */
    requestSyncForProviderItem(providerItemId: string) {
      return requestSync({ providerItemId }, "webhook");
    },
    /** Finances opened: make the user's stale, healthy, idle Items due for the scheduler. */
    requestSyncForUser(userId: string) {
      return requestSync({ userId }, "app_open");
    },

    async syncAccount(
      accountId: string,
      context: FinanceProviderItemSyncContext,
      onProgress?: FinanceSyncProgress,
      _scope: MaintenanceScope = { type: "all_outstanding" },
    ) {
      const [owned] = await db
        .select({
          itemId: financeAccounts.providerItemRecordId,
          provider: financeAccounts.provider,
        })
        .from(financeAccounts)
        .where(
          and(
            eq(financeAccounts.id, accountId),
            eq(financeAccounts.userId, context.principal.userId),
          ),
        )
        .limit(1);
      if (!owned) throw new AppError("not_found", "The financial account was not found.");
      if (owned.provider !== "plaid" || !owned.itemId) {
        throw new AppError("invalid_request", "This is not a connected Plaid account.");
      }
      const [ownedItem] = await db
        .select({ id: financeProviderItems.id })
        .from(financeProviderItems)
        .where(
          and(
            eq(financeProviderItems.id, owned.itemId),
            eq(financeProviderItems.userId, context.principal.userId),
            eq(financeProviderItems.provider, "plaid"),
          ),
        )
        .limit(1);
      if (!ownedItem) {
        throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
      }
      return synchronizeItem(owned.itemId, accountId, context, onProgress, !context.maintenance);
    },

    async syncDueItems(): Promise<FinanceSyncBatchResult> {
      const selected = await selectedDueItems(undefined, undefined, true);
      const selectedAt = now();
      const result = await syncSelected(selected, (entry) => ({
        ...(entry.refresh ? { evidenceRefreshRequestId: entry.refresh.id } : {}),
        principal: {
          actorId: entry.refresh?.actor_id ?? entry.item.userId,
          actorType: entry.refresh?.actor_type ?? "user",
          ...(entry.refresh?.authorization_connection_id
            ? { authorizationConnectionId: entry.refresh.authorization_connection_id }
            : {}),
          scopes: new Set(["finances:read", "finances:write", "finances:maintain"]),
          userId: entry.item.userId,
        },
        requestId: `scheduler:finance:${entry.item.id}:${selectedAt.toISOString()}`,
      }));
      const allItems = await db
        .select()
        .from(financeProviderItems)
        .where(
          exists(
            db
              .select({ id: financeAccounts.id })
              .from(financeAccounts)
              .where(
                and(
                  eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
                  eq(financeAccounts.userId, financeProviderItems.userId),
                  eq(financeAccounts.provider, "plaid"),
                ),
              ),
          ),
        );
      const freshnessAgeMs =
        allItems.length === 0
          ? undefined
          : allItems.reduce(
              (maximum, item) =>
                Math.max(
                  maximum,
                  Math.max(
                    0,
                    selectedAt.getTime() - (item.lastSyncedAt ?? item.createdAt).getTime(),
                  ),
                ),
              0,
            );
      log?.({
        durationMs: 0,
        eligibleAccountCount: allItems.length,
        event: "connector_sync_freshness_observed",
        ...(freshnessAgeMs === undefined ? {} : { freshnessAgeMs }),
        method: "SCHEDULER",
        path: "/internal/finances/freshness",
        provider: "plaid",
        requestId: randomUUID(),
        status: 200,
      });
      return result;
    },

    async syncDueItemsForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: FinanceProviderItemSyncContext,
      onProgress?: FinanceSyncProgress,
    ): Promise<FinanceSyncBatchResult> {
      await preserveProgress(onProgress);
      const targetAccountId = await resolveScopeAccountId(userId, scope);
      const selected = await selectedDueItems(userId, targetAccountId);
      const selectedAt = now();
      return syncSelected(
        selected,
        (entry) =>
          context ?? {
            principal: {
              actorId: userId,
              actorType: "agent",
              scopes: new Set(["finances:read", "finances:write"]),
              userId,
            },
            requestId: `maintenance:finance:sync:${entry.item.id}:${selectedAt.toISOString()}`,
          },
        onProgress,
      );
    },
  };
}

export type FinanceProviderItemSyncService = ReturnType<
  typeof createFinanceProviderItemSyncService
>;
