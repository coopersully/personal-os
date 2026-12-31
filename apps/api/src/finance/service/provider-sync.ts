import { randomUUID } from "node:crypto";
import type { PlaidTransactionSnapshot } from "@personal-os/connectors";
import { auditEvents, financeAccounts, financeProviderItems } from "@personal-os/database";
import type {
  ExchangePlaidTokenInput,
  FinanceAccount,
  MaintenanceScope,
} from "@personal-os/domain";
import { financeCategoryForProvider } from "@personal-os/domain";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { AppError } from "../../errors.js";
import { decryptJson } from "../../security.js";
import type { Principal } from "../../types.js";
import { createFinanceAccountRepairService } from "../account-repair-service.js";
import { createFinanceConnectionHandoffService } from "../connection-handoff-service.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  loadFinanceAuthorization,
  requireFinanceExecution,
} from "../context.js";
import {
  claimDirectLink,
  DirectLinkDuplicateError,
  failDirectLink,
  issueDirectLinkIntent,
  requireLinkSession,
} from "../plaid-link-intent.js";
import { missingAccountCode, rememberLegacyGaps } from "../provider-history-gaps.js";
import {
  createFinanceProviderItemSyncService,
  type FinanceSyncBatchResult,
  type PreparedFinanceProviderTransaction,
} from "../provider-item-sync-service.js";
import type { FinanceCashflowIntelligence } from "./cashflow-intelligence.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceLedgerReconciliation } from "./ledger-reconciliation.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  categorization,
  type FinanceSyncHealthInitializationResult,
  type FinanceSyncProgress,
  financeSyncBatchLimit,
  isProviderTransfer,
  isSoFiVaultTransfer,
  legacyMutationContext,
  type MutationContext,
  maintenanceAuditAttribution,
  type Options,
  providerConfidence,
  providerNeedsReview,
  transferCategory,
} from "./support.js";

/** Bank connections and sync. */
export function createFinanceProviderSync(
  options: Options,
  {
    subservices,
    records,
    categories,
    cashflowIntelligence,
    ledgerReconciliation,
  }: {
    subservices: FinanceSubservices;
    records: FinanceRecords;
    categories: FinanceCategories;
    cashflowIntelligence: FinanceCashflowIntelligence;
    ledgerReconciliation: FinanceLedgerReconciliation;
  },
) {
  const {
    db,
    encryptionKey,
    log,
    now,
    plaid,
    plaidEnvironment,
    plaidIosRedirectUri,
    plaidWebhookUrl,
  } = options;
  const { canonicalAccounts, providerItems, canonicalLedger } = subservices;
  const {
    assertMaintenanceClaim,
    maintenanceScopeAccountId,
    serializeAccounts,
    assertMaintenanceScopeOwned,
    financeAccountSourceValue,
  } = records;
  const { ensureCategories, learnedCategory, merchantFor, categoryForName } = categories;
  const { refreshCashflowIntelligence } = cashflowIntelligence;
  const { reconcileBudgetTransfers } = ledgerReconciliation;
  const accountHandoff = createFinanceConnectionHandoffService({
    db,
    ...(log ? { log } : {}),
    now,
    accounts: canonicalAccounts,
    findDuplicateAccounts: (userId, metadata) =>
      providerItems.findDuplicateAccounts(userId, metadata),
    ...(encryptionKey ? { encryptionKey } : {}),
    ...(plaid ? { plaid } : {}),
    ...(plaidWebhookUrl ? { webhookUrl: plaidWebhookUrl } : {}),
    preparePersistence: async (item, context) => {
      const accounts = await getPlaid().getAccounts(item.accessToken);
      await requireFinanceExecution(db, context, now());
      return (executor) =>
        providerItems.upsertConnection(
          {
            ...item,
            accounts,
            context: {
              ...legacyMutationContext(context),
              ...(context.executionPrincipal ? { principal: context.executionPrincipal } : {}),
            },
            institution: item.institution ?? "Plaid",
            prepareTransaction: async (transaction) => {
              await ensureCategories(context.userId, transaction);
              await requireFinanceExecution(transaction, context, now());
            },
          },
          executor,
        );
    },
  });
  function getPlaid() {
    if (!plaid) {
      throw new AppError("invalid_request", "Plaid is not configured for this nohmi instance.");
    }
    return plaid;
  }
  async function prepareProviderTransaction(
    remote: PlaidTransactionSnapshot,
    userId: string,
  ): Promise<PreparedFinanceProviderTransaction> {
    const merchant = remote.merchantName ?? remote.name;
    const learned = await learnedCategory(userId, merchant);
    const automatic = learned ? categorization(merchant, learned) : null;
    const providerCategory = remote.personalFinanceCategory;
    const inferred =
      automatic ??
      (providerCategory?.primary
        ? {
            category: financeCategoryForProvider(
              providerCategory.primary,
              providerCategory.detailed,
            ),
            confidence: (() => {
              const confidence = providerConfidence(providerCategory.confidenceLevel);
              return confidence === null ? null : Math.round(confidence * 10_000);
            })(),
            needsReview:
              providerCategory.primary === "OTHER" ||
              providerNeedsReview(providerCategory.confidenceLevel),
          }
        : categorization(merchant));
    const isTransfer =
      isSoFiVaultTransfer(merchant) ||
      (!automatic && isProviderTransfer(providerCategory?.primary ?? null));
    return {
      category: isTransfer ? transferCategory : inferred.category,
      categoryConfidence: inferred.confidence,
      categorySource: automatic ? "rule" : providerCategory?.primary ? "provider" : null,
      isTransfer,
      merchant,
      needsReview: inferred.needsReview,
      remote,
    };
  }
  async function resolveProviderProjectionLookups(
    executor: Parameters<typeof merchantFor>[3],
    userId: string,
    prepared: PreparedFinanceProviderTransaction,
  ) {
    const merchant = await merchantFor(userId, prepared.merchant, "provider", executor);
    const category = prepared.category
      ? await categoryForName(userId, prepared.category, executor)
      : null;
    return { categoryId: category?.id ?? null, merchantId: merchant.id };
  }
  const providerItemSync = createFinanceProviderItemSyncService({
    assertMaintenanceClaim,
    db,
    ...(encryptionKey ? { encryptionKey } : {}),
    ...(log ? { log } : {}),
    now,
    ...(plaid ? { plaid } : {}),
    ...(plaidWebhookUrl ? { webhookUrl: plaidWebhookUrl } : {}),
    prepareTransaction: prepareProviderTransaction,
    resolveProjectionLookups: resolveProviderProjectionLookups,
    resolveScopeAccountId: maintenanceScopeAccountId,
  });
  const accountRepairs = createFinanceAccountRepairService({
    db,
    now,
    readWindow: (input) => providerItems.readTransactionWindow(input, plaid),
    prepareTransaction: prepareProviderTransaction,
    resolveProjectionLookups: resolveProviderProjectionLookups,
    admitSourceFacts: (facts, sourceHash, context, tx) =>
      canonicalLedger.admitProviderSourceFacts(facts, sourceHash, context, tx),
  });
  return {
    accountRepairs,
    getFinanceAccountConnection: canonicalAccounts.getConnection,
    listRecoverableFinanceConnections: accountHandoff.listRecoverable,
    plaidEnvironment() {
      return plaidEnvironment ?? null;
    },
    plaidAvailable() {
      return Boolean(plaid);
    },
    async createPlaidLinkToken(principal: Principal, accountId?: string, client?: "ios") {
      requireLinkSession(principal);
      const { userId } = principal;
      let accessToken: string | undefined;
      let accountSelection = false;
      if (accountId) {
        const item = await providerItems.resolveItemForAccount(userId, accountId);
        if (!encryptionKey || !item.providerItemId)
          throw new AppError(
            "conflict",
            "This bank connection needs recovery before reconnecting.",
          );
        const credentials = decryptJson(item.encryptedCredentials, encryptionKey);
        if (
          typeof credentials !== "object" ||
          credentials === null ||
          !("accessToken" in credentials) ||
          typeof credentials.accessToken !== "string" ||
          !credentials.accessToken
        )
          throw new AppError(
            "conflict",
            "This bank connection needs recovery before reconnecting.",
          );
        accessToken = credentials.accessToken;
        // Signing in again cannot bring back an account the bank stopped sharing; the person has
        // to be able to choose it again.
        const [target] = await db
          .select({ code: financeAccounts.syncErrorCode })
          .from(financeAccounts)
          .where(and(eq(financeAccounts.id, accountId), eq(financeAccounts.userId, userId)));
        accountSelection = target?.code === missingAccountCode;
      }
      const provider = getPlaid();
      if (!encryptionKey)
        throw new AppError("service_unavailable", "Bank credential storage is unavailable.");
      const linkToken = await provider.createLinkToken({
        ...(accessToken ? { accessToken } : {}),
        ...(accountSelection ? { accountSelection } : {}),
        clientName: "nohmi",
        countryCodes: ["US"],
        language: "en",
        linkCustomizationName: "default",
        products: ["transactions"],
        // Plaid requires a return address for bank OAuth in a native iOS app, in update mode too.
        ...(client === "ios" && plaidIosRedirectUri ? { redirectUri: plaidIosRedirectUri } : {}),
        ...(plaidWebhookUrl ? { webhook: plaidWebhookUrl } : {}),
        transactions: { daysRequested: 730 },
        userId,
      });
      return {
        linkToken,
        intentId: accountId
          ? null
          : await issueDirectLinkIntent(db, principal, now(), linkToken, encryptionKey),
      };
    },
    async completePlaidReconnect(
      accountId: string,
      input: { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      await requireFinanceExecution(db, context, now());
      return executeFinanceIdempotently(
        db,
        context,
        {
          operation: "finance.account.reconnect",
          requireUserAdmission: true,
          idempotencyKey: input.idempotencyKey,
          payload: { accountId },
        },
        async (tx) => {
          await requireFinanceExecution(tx, context, now());
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${context.userId}`}, 0))`,
          );
          const item = await providerItems.resolveItemForAccount(context.userId, accountId);
          const [lockedItem] = await tx
            .select()
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, item.id),
                eq(financeProviderItems.userId, context.userId),
              ),
            )
            .for("update");
          const accounts = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(
                eq(financeAccounts.providerItemRecordId, item.id),
                eq(financeAccounts.userId, context.userId),
              ),
            )
            .orderBy(financeAccounts.id)
            .for("update");
          const account = accounts.find((candidate) => candidate.id === accountId);
          if (
            !lockedItem ||
            !account?.providerAccountId ||
            !lockedItem.providerItemId ||
            !encryptionKey
          )
            throw new AppError(
              "conflict",
              "This bank connection needs recovery before reconnecting.",
            );
          if (
            (lockedItem.syncClaimId &&
              lockedItem.syncClaimExpiresAt &&
              lockedItem.syncClaimExpiresAt > now()) ||
            accounts.some(
              (candidate) =>
                candidate.syncClaimId &&
                candidate.syncClaimExpiresAt &&
                candidate.syncClaimExpiresAt > now(),
            )
          )
            throw new AppError(
              "conflict",
              "This bank connection is synchronizing. Retry reconnect completion shortly.",
            );
          const credentials = decryptJson(lockedItem.encryptedCredentials, encryptionKey);
          if (
            typeof credentials !== "object" ||
            credentials === null ||
            !("accessToken" in credentials) ||
            typeof credentials.accessToken !== "string" ||
            !credentials.accessToken
          )
            throw new AppError(
              "conflict",
              "This bank connection needs recovery before reconnecting.",
            );
          const provider = getPlaid();
          const verifiedItem = await provider.getItem(credentials.accessToken);
          if (verifiedItem.itemId !== lockedItem.providerItemId)
            throw new AppError(
              "conflict",
              "The bank authorization does not match the existing connection.",
            );
          const snapshots = await provider.getAccounts(credentials.accessToken);
          const snapshot = snapshots.find(
            (remote) => remote.accountId === account.providerAccountId,
          );
          if (!snapshot)
            throw new AppError(
              "conflict",
              "The bank didn’t share this account. Reconnect and select it in the bank’s list, or mark it closed.",
            );
          await requireFinanceExecution(tx, context, now());
          // Reconnect clears errors on all attached siblings before their next sync.
          await rememberLegacyGaps(tx, lockedItem.id, accounts, now());
          const reset = {
            nextSyncAt: now(),
            syncState: "stale" as const,
            syncError: null,
            syncErrorCategory: null,
            syncErrorCode: null,
            syncFailureCount: 0,
            syncRecovery: null,
            syncClaimId: null,
            syncClaimExpiresAt: null,
            updatedAt: now(),
          };
          await tx
            .update(financeProviderItems)
            .set({
              ...reset,
              syncClaimOwner: null,
              syncClaimGeneration: null,
              syncClaimStartedAt: null,
            })
            .where(eq(financeProviderItems.id, lockedItem.id));
          await tx
            .update(financeAccounts)
            .set(reset)
            .where(
              inArray(
                financeAccounts.id,
                accounts.map((candidate) => candidate.id),
              ),
            );
          await tx
            .update(financeAccounts)
            .set({
              status: "connected",
              providerInstitutionId: snapshot.institutionId ?? null,
              providerAccountMask: snapshot.mask ?? null,
              providerPersistentAccountId: snapshot.persistentAccountId ?? null,
              providerAccountName: snapshot.name,
            })
            .where(eq(financeAccounts.id, accountId));
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.plaid_reconnected",
              before: null,
              after: { id: accountId, synchronizationScheduled: true },
              entityId: accountId,
              entityType: "finance_account",
              ...legacyMutationContext(context),
            }),
          );
          return {
            accountId,
            authorizationVerified: true as const,
            synchronizationScheduled: true as const,
          };
        },
      );
    },
    startFinanceAccountConnection: accountHandoff.start,
    completeFinanceAccountConnection: accountHandoff.complete,
    async exchangePlaidToken(
      input: ExchangePlaidTokenInput,
      context: MutationContext,
    ): Promise<FinanceAccount[]> {
      const plaid = getPlaid();
      const authorization = await loadFinanceAuthorization({ db, ...context });
      await requireFinanceExecution(db, authorization, now());
      if (!encryptionKey)
        throw new AppError("service_unavailable", "Bank credential storage is unavailable.");
      const connectionId = input.intentId;
      const claim = await claimDirectLink(db, context.principal, input, now, plaid, encryptionKey);
      if (claim === "claimed") {
        try {
          if (input.metadata) {
            const duplicateIds = await providerItems.findDuplicateAccounts(
              context.principal.userId,
              input.metadata.accounts.map((account) => ({
                ...account,
                institutionId: input.metadata?.institutionId,
              })),
            );
            if (duplicateIds.length > 0) throw new DirectLinkDuplicateError(duplicateIds);
          }
          const { accessToken, itemId } = await plaid.exchangePublicToken(input.publicToken);
          await accountHandoff.retainExchange(
            connectionId,
            { accessToken, itemId, institution: input.institution ?? "Plaid" },
            authorization,
          );
        } catch (error) {
          await failDirectLink(db, connectionId, context.principal.userId, now(), error);
          if (error instanceof AppError) throw error;
          throw new AppError(
            "service_unavailable",
            "Could not confirm bank authorization. Check Accounts before starting a new connection.",
            { recovery: "restart_connection" },
          );
        }
      }
      try {
        const completed = await accountHandoff.complete(connectionId, authorization);
        const rows = await db
          .select()
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, context.principal.userId),
              inArray(financeAccounts.id, completed.data.accountIds),
            ),
          );
        return serializeAccounts(rows);
      } catch (error) {
        throw await accountHandoff.directRecoveryError(
          connectionId,
          context.principal.userId,
          error,
        );
      }
    },
    async syncPlaidAccount(
      id: string,
      context: MutationContext,
      onProgress?: FinanceSyncProgress,
      scope: MaintenanceScope = { type: "all_outstanding" },
    ) {
      const synchronized = await providerItemSync.syncAccount(id, context, onProgress, scope);
      if (!context.maintenance) {
        await reconcileBudgetTransfers(context.principal.userId, scope, context, onProgress);
        await refreshCashflowIntelligence(context.principal.userId);
      }
      return synchronized;
    },
    async initializeSyncHealth(
      limit = financeSyncBatchLimit,
    ): Promise<FinanceSyncHealthInitializationResult> {
      const startedAt = Date.now();
      const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : financeSyncBatchLimit;
      const scanLimit = Math.max(1, Math.min(financeSyncBatchLimit, requestedLimit));
      const uninitializedSyncHealth = and(
        eq(financeAccounts.provider, "manual"),
        eq(financeAccounts.syncState, "stale"),
        isNull(financeAccounts.nextSyncAt),
      );
      const initialized = await db.transaction(async (tx) => {
        const rows = await tx
          .select({
            id: financeAccounts.id,
            provider: financeAccounts.provider,
          })
          .from(financeAccounts)
          .where(uninitializedSyncHealth)
          .orderBy(financeAccounts.id)
          .limit(scanLimit)
          .for("update", { skipLocked: true });
        const result = { manual: 0, plaidCurrent: 0, plaidDue: 0 };
        for (const row of rows) {
          await tx
            .update(financeAccounts)
            .set({ syncState: "current", updatedAt: sql`NOW()` })
            .where(eq(financeAccounts.id, row.id));
          result.manual += 1;
        }
        return { ...result, initialized: rows.length };
      });
      const [remaining] = await db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(uninitializedSyncHealth)
        .limit(1);
      const result = {
        complete: remaining === undefined,
        ...initialized,
      };
      log?.({
        durationMs: Date.now() - startedAt,
        event: "finance_sync_health_initialized",
        initializationComplete: result.complete,
        initializedAccountCount: result.initialized,
        initializedManualAccountCount: result.manual,
        initializedPlaidCurrentAccountCount: result.plaidCurrent,
        initializedPlaidDueAccountCount: result.plaidDue,
        method: "SCHEDULER",
        path: "/internal/finances/sync-health/initialize",
        requestId: randomUUID(),
        status: 200,
      });
      return result;
    },
    async syncDueAccountsForUser(
      userId: string,
      scope: MaintenanceScope,
      context?: MutationContext,
      onProgress?: FinanceSyncProgress,
    ): Promise<FinanceSyncBatchResult> {
      await onProgress?.();
      await assertMaintenanceScopeOwned(userId, scope);
      const targetAccountId = await maintenanceScopeAccountId(userId, scope);
      if (scope.type !== "window") {
        const initializationAt = now();
        await db.transaction(async (tx) => {
          await assertMaintenanceClaim(tx, context);
          const rows = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(
                eq(financeAccounts.userId, userId),
                targetAccountId ? eq(financeAccounts.id, targetAccountId) : undefined,
                eq(financeAccounts.provider, "manual"),
                eq(financeAccounts.syncState, "stale"),
                isNull(financeAccounts.nextSyncAt),
              ),
            )
            .orderBy(financeAccounts.id)
            .limit(financeSyncBatchLimit)
            .for("update", { skipLocked: true });
          for (const row of rows) {
            if (!context?.maintenance) {
              throw new AppError(
                "invalid_request",
                "Finance maintenance attribution is required to initialize synchronization health.",
              );
            }
            const [updated] = await tx
              .update(financeAccounts)
              .set({ syncState: "current", updatedAt: initializationAt })
              .where(eq(financeAccounts.id, row.id))
              .returning();
            if (!updated) continue;
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.sync_health_initialized",
                after: {
                  nextSyncAt: null,
                  syncState: updated.syncState,
                  ...maintenanceAuditAttribution(context, financeAccountSourceValue(row)),
                },
                before: {
                  nextSyncAt: null,
                  syncState: row.syncState,
                  updatedAt: row.updatedAt.toISOString(),
                },
                entityId: row.id,
                entityType: "finance_account",
                ...context,
              }),
            );
          }
        });
      }
      await onProgress?.();
      return providerItemSync.syncDueItemsForUser(userId, scope, context, onProgress);
    },
    /** Verified Plaid webhook: mark the Item due. The webhook itself never syncs or writes. */
    requestPlaidWebhookSync(providerItemId: string) {
      return providerItemSync.requestSyncForProviderItem(providerItemId);
    },
    /** Finances opened: ask the scheduler for a sync of stale Items, never the paid refresh. */
    requestFinanceSyncOnOpen(userId: string) {
      return providerItemSync.requestSyncForUser(userId);
    },
    async syncDuePlaidAccounts(): Promise<FinanceSyncBatchResult> {
      await accountHandoff.expireAbandoned();
      await this.initializeSyncHealth();
      return providerItemSync.syncDueItems();
    },
  };
}

export type FinanceProviderSync = ReturnType<typeof createFinanceProviderSync>;
