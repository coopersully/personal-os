import {
  auditEvents,
  type Database,
  financeAccountConnections,
  financeAccounts,
  financeCategories,
  financeProviderItems,
} from "@personal-os/database";
import type {
  FinanceAccount,
  FinanceAccountConnection,
  FinanceAccountDuplicatePreview,
  FinanceAccountList,
  FinanceAccountQuery,
  FinanceAccountRole,
  FinanceToolResult,
  ResolveFinanceAccountDuplicateInput,
} from "@personal-os/domain";
import {
  financeAccountBalances,
  financeAccountRoleKind,
  projectFinanceInstitutionBranding,
  suggestFinanceAccountStructure,
} from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import {
  financeProviderDuplicateGroups,
  inspectFinanceAccountDuplicate,
} from "./account-duplicate-service.js";
import { accountMatchesQuery, summarizeFinanceAccounts } from "./account-semantics.js";
import { reconcileCardPurposeReviews } from "./card-purpose-review.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  requireFinanceExecution,
} from "./context.js";

type AccountChange = {
  expectedUpdatedAt?: string | undefined;
  balance?: number | null | undefined;
  includeInPlanning?: boolean | undefined;
  institution?: string | undefined;
  kind?: "cash" | "investment" | "debt" | "other" | undefined;
  name?: string | undefined;
  ownershipShare?: number | null | undefined;
  ownershipType?: "individual" | "joint" | "unknown" | undefined;
  role?: FinanceAccountRole | null | undefined;
  parentAccountId?: string | null | undefined;
  purposeCategoryId?: string | null | undefined;
  notes?: string | null | undefined;
};

function result<T>(
  data: T,
  headline: string,
  changes: FinanceToolResult<T>["changes"] = [],
): FinanceToolResult<T> {
  return {
    changes,
    communication: { headline, optionalDetails: [], requiredDisclosures: [] },
    data,
    outcome: "completed",
    remainingWork: { categories: [], count: 0 },
    schemaVersion: 1,
  };
}

/** The account's or its connection's sync record, whichever owns the current failure. */
function accountSynchronization(
  row: typeof financeAccounts.$inferSelect,
  item?: typeof financeProviderItems.$inferSelect,
) {
  // A healthy Item cannot certify an account absent from its latest snapshot.
  // Item-wide failures still take precedence so repair targets the connection.
  return item?.syncState === "current" && row.syncState === "blocked" ? row : (item ?? row);
}

/**
 * Whether the person must sign in to the bank again: the account says so, or the connection it
 * arrived through failed in a way only reconnecting repairs.
 */
export function financeAccountConnectionStatus(
  row: typeof financeAccounts.$inferSelect,
  item?: typeof financeProviderItems.$inferSelect,
): FinanceAccount["status"] {
  const synchronization = accountSynchronization(row, item);
  return synchronization === row
    ? row.status
    : item?.syncRecovery === "reconnect"
      ? "needs_reauth"
      : "connected";
}

function account(
  row: typeof financeAccounts.$inferSelect,
  item?: typeof financeProviderItems.$inferSelect,
  includeArtwork = false,
): FinanceAccount {
  const synchronization = accountSynchronization(row, item);
  return {
    balance: row.balance === null ? null : row.balance / 100,
    createdAt: row.createdAt.toISOString(),
    currencyCode: row.currencyCode,
    id: row.id,
    includeInPlanning: row.includeInPlanning,
    institution: row.institution,
    accountMask: row.providerAccountMask,
    institutionBranding: projectFinanceInstitutionBranding(
      item?.institutionBranding,
      includeArtwork,
    ),
    kind: row.kind,
    kindSource: row.kindSource,
    lastSyncedAt: synchronization.lastSyncedAt?.toISOString() ?? null,
    name: row.name,
    ownershipShare: row.ownershipShareBps === null ? null : row.ownershipShareBps / 10_000,
    ownershipType: row.ownershipType,
    confirmedRole: row.confirmedRole,
    parentAccountId: row.parentAccountId,
    purposeCategoryId: row.purposeCategoryId,
    notes: row.notes,
    provider: row.provider,
    providerSubtype: row.providerSubtype,
    providerType: row.providerType,
    providerConnectionId: row.providerItemRecordId ?? row.providerItemId ?? null,
    status: financeAccountConnectionStatus(row, item),
    synchronization: {
      failureCode: synchronization.syncErrorCode,
      failureCount: synchronization.syncFailureCount,
      lastAttemptAt: synchronization.lastSyncAttemptAt?.toISOString() ?? null,
      lastSuccessAt: synchronization.lastSyncedAt?.toISOString() ?? null,
      message: synchronization.syncError,
      nextRetryAt:
        synchronization.syncFailureCount > 0
          ? (synchronization.nextSyncAt?.toISOString() ?? null)
          : null,
      recovery: synchronization.syncRecovery,
      state: synchronization.syncState,
    },
    updatedAt: row.updatedAt.toISOString(),
  };
}

function accountAudit(row: typeof financeAccounts.$inferSelect) {
  return {
    id: row.id,
    kind: row.kind,
    includeInPlanning: row.includeInPlanning,
    kindSource: row.kindSource,
    confirmedRole: row.confirmedRole,
    parentAccountId: row.parentAccountId,
    purposeCategoryId: row.purposeCategoryId,
    hasNotes: row.notes !== null,
    ownershipShareBps: row.ownershipShareBps,
    ownershipType: row.ownershipType,
    provider: row.provider,
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

type AccountWithProviderItem = {
  account: typeof financeAccounts.$inferSelect;
  item: typeof financeProviderItems.$inferSelect | null;
};

function serializeAccountPairs(
  pairs: AccountWithProviderItem[],
  includeArtwork = false,
): FinanceAccount[] {
  if (
    pairs.some(
      ({ account: row, item }) =>
        row.providerItemRecordId !== null &&
        (!item ||
          row.provider !== "plaid" ||
          item.provider !== "plaid" ||
          item.userId !== row.userId),
    )
  ) {
    throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
  }
  return pairs.map(({ account: row, item }) => account(row, item ?? undefined, includeArtwork));
}

export async function serializeFinanceAccountRows(
  executor: Pick<Database, "select">,
  rows: Array<typeof financeAccounts.$inferSelect>,
  includeArtwork = false,
): Promise<FinanceAccount[]> {
  if (rows.length === 0) return [];
  const pairs = await executor
    .select({ account: financeAccounts, item: financeProviderItems })
    .from(financeAccounts)
    .leftJoin(
      financeProviderItems,
      eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
    )
    .where(
      inArray(
        financeAccounts.id,
        rows.map((row) => row.id),
      ),
    );
  const pairById = new Map(pairs.map((pair) => [pair.account.id, pair]));
  return serializeAccountPairs(
    rows.flatMap((row) => {
      const pair = pairById.get(row.id);
      return pair ? [pair] : [];
    }),
    includeArtwork,
  );
}

function connection(
  row: typeof financeAccountConnections.$inferSelect,
  includeHandoff: boolean,
  at: Date,
): FinanceAccountConnection {
  const lastError = row.lastError;
  return {
    accountIds: row.accountIds,
    externalHandoff:
      includeHandoff &&
      row.status === "pending" &&
      !row.lastError &&
      row.encryptedHandoffState &&
      row.externalHandoffUrl &&
      row.externalHandoffExpiresAt &&
      row.externalHandoffExpiresAt > at
        ? {
            artifact: row.externalHandoffUrl,
            expiresAt: row.externalHandoffExpiresAt?.toISOString() ?? null,
            provider: row.provider,
          }
        : null,
    id: row.id,
    lastError:
      lastError &&
      typeof lastError.code === "string" &&
      typeof lastError.message === "string" &&
      typeof lastError.retryable === "boolean"
        ? { code: lastError.code, message: lastError.message, retryable: lastError.retryable }
        : null,
    provider: row.provider,
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function createFinanceAccountService(input: { db: Database; now: () => Date }) {
  const { db, now } = input;

  /**
   * Validates a role, parent, purpose or notes change. A confirmed role sets the account's kind
   * to match; a parent is only for a vault, must be another of the person's accounts and can't be
   * a vault itself. Clearing the role (null) returns the account to nohmi's guess.
   */
  async function accountStructure(
    executor: Pick<Database, "select">,
    userId: string,
    before: typeof financeAccounts.$inferSelect,
    change: AccountChange,
  ) {
    const role = change.role === undefined ? before.confirmedRole : change.role;
    if (role && change.kind !== undefined && change.kind !== financeAccountRoleKind(role))
      throw new AppError("invalid_request", "The account kind doesn’t match what it is.");
    let parentAccountId =
      change.parentAccountId === undefined ? before.parentAccountId : change.parentAccountId;
    if (role !== "vault") {
      if (change.parentAccountId)
        throw new AppError("invalid_request", "Only a vault can sit inside another account.");
      parentAccountId = null;
    }
    if (parentAccountId && parentAccountId !== before.parentAccountId) {
      if (parentAccountId === before.id)
        throw new AppError("invalid_request", "An account can’t sit inside itself.");
      // A vault the person confirmed, or one nohmi guesses (as the setup screen shows it), can't
      // hold another vault.
      const owned = await executor
        .select({
          id: financeAccounts.id,
          providerType: financeAccounts.providerType,
          providerSubtype: financeAccounts.providerSubtype,
          providerItemRecordId: financeAccounts.providerItemRecordId,
          providerItemId: financeAccounts.providerItemId,
          confirmedRole: financeAccounts.confirmedRole,
          parentAccountId: financeAccounts.parentAccountId,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId));
      if (!owned.some((account) => account.id === parentAccountId))
        throw new AppError("not_found", "That account was not found.");
      const structure = suggestFinanceAccountStructure(
        owned.map((account) => ({
          id: account.id,
          providerType: account.providerType ?? null,
          providerSubtype: account.providerSubtype ?? null,
          connectionId: account.providerItemRecordId ?? account.providerItemId ?? null,
          confirmedRole: account.confirmedRole,
          parentAccountId: account.parentAccountId,
        })),
      );
      if (structure.get(parentAccountId)?.role === "vault")
        throw new AppError("invalid_request", "A vault can’t sit inside another vault.");
    }
    if (role === "vault" && before.confirmedRole !== "vault") {
      const [child] = await executor
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(
          and(eq(financeAccounts.userId, userId), eq(financeAccounts.parentAccountId, before.id)),
        )
        .limit(1);
      if (child)
        throw new AppError(
          "invalid_request",
          "Other vaults sit inside this account, so it can’t be a vault.",
        );
    }
    if (change.purposeCategoryId) {
      const [category] = await executor
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(
          and(
            eq(financeCategories.id, change.purposeCategoryId),
            eq(financeCategories.userId, userId),
          ),
        )
        .limit(1);
      if (!category) throw new AppError("not_found", "That category was not found.");
    }
    return {
      confirmedRole: change.role,
      kind: change.role ? financeAccountRoleKind(change.role) : undefined,
      parentAccountId: parentAccountId === before.parentAccountId ? undefined : parentAccountId,
      purposeCategoryId: change.purposeCategoryId,
      notes: change.notes === undefined ? undefined : change.notes?.trim() || null,
    };
  }

  async function owned(executor: Pick<Database, "select">, userId: string, id: string) {
    const [row] = await executor
      .select()
      .from(financeAccounts)
      .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, userId)))
      .for("update")
      .limit(1);
    if (!row) throw new AppError("not_found", "The financial account was not found.");
    return row;
  }

  async function disconnect(
    id: string,
    idempotencyKey: string,
    context: FinanceMutationContext,
    duplicate?: Pick<ResolveFinanceAccountDuplicateInput, "keepAccountId" | "revision">,
  ) {
    return executeFinanceIdempotently(
      db,
      context,
      {
        idempotencyKey,
        lockIdentities: [`finance-provider-topology:${context.userId}`],
        operation: duplicate ? "finance.account.resolve_duplicate" : "finance.account.disconnect",
        payload: { id, ...(duplicate ? { duplicate } : {}) },
      },
      async (tx) => {
        // Match connection/relink lock order: topology, Item, then accounts.
        const [candidate] = await tx
          .select()
          .from(financeAccounts)
          .where(and(eq(financeAccounts.id, id), eq(financeAccounts.userId, context.userId)))
          .limit(1);
        if (!candidate) throw new AppError("not_found", "The financial account was not found.");
        const itemId = candidate.providerItemRecordId;
        let lastLinkedAccount = false;
        if (itemId) {
          const [item] = await tx
            .select({
              userId: financeProviderItems.userId,
              activeClaim: sql<boolean>`${financeProviderItems.syncClaimId} IS NOT NULL AND ${financeProviderItems.syncClaimExpiresAt} > CURRENT_TIMESTAMP`,
            })
            .from(financeProviderItems)
            .where(eq(financeProviderItems.id, itemId))
            .for("update");
          if (!item || item.userId !== context.userId || candidate.provider !== "plaid") {
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          }
          if (item.activeClaim) {
            throw new AppError(
              "conflict",
              "The Plaid connection is synchronizing. Retry disconnection after it finishes.",
            );
          }
          const siblings = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.providerItemRecordId, itemId))
            .orderBy(financeAccounts.id)
            .for("update");
          if (siblings.some((row) => row.userId !== context.userId || row.provider !== "plaid")) {
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          }
          lastLinkedAccount = siblings.length === 1;
        }
        const before = await owned(tx, context.userId, id);
        if (before.providerItemRecordId !== itemId) {
          throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
        }
        const [activeAccountClaim] = await tx
          .select({ id: financeAccounts.id })
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.id, id),
              sql`${financeAccounts.syncClaimId} IS NOT NULL AND ${financeAccounts.syncClaimExpiresAt} > CURRENT_TIMESTAMP`,
            ),
          );
        if (activeAccountClaim) {
          throw new AppError(
            "conflict",
            "The account is synchronizing. Retry disconnection after it finishes.",
          );
        }
        await requireFinanceExecution(tx, context, now());
        if (duplicate) {
          const evidence = await inspectFinanceAccountDuplicate(
            tx,
            context.userId,
            id,
            duplicate.keepAccountId,
            true,
          );
          if (evidence.revision !== duplicate.revision)
            throw new AppError(
              "conflict",
              "The duplicate comparison changed. Reload it before resolving these accounts.",
            );
        }
        const [updated] = await tx
          .update(financeAccounts)
          .set({
            ...(duplicate ? { includeInPlanning: false } : {}),
            encryptedCredentials: null,
            // Keep remote identity so a later consented reconnect reuses ledger history.
            providerItemId: null,
            providerItemRecordId: null,
            status: before.provider === "manual" ? "manual" : "needs_reauth",
            syncCursor: null,
            syncClaimId: null,
            syncClaimExpiresAt: null,
            nextSyncAt: null,
            ...(before.provider === "plaid"
              ? {
                  syncState: "blocked" as const,
                  syncError:
                    "This account is disconnected. Connect it again to resume synchronization.",
                  syncErrorCode: "finance_account_disconnected",
                  syncErrorCategory: "authorization" as const,
                  syncRecovery: "reconnect" as const,
                  syncFailureCount: 1,
                }
              : {}),
            updatedAt: new Date(Math.max(now().getTime(), before.updatedAt.getTime() + 1)),
          })
          .where(eq(financeAccounts.id, before.id))
          .returning();
        if (!updated)
          throw new AppError("internal_error", "The financial account could not be disconnected.");
        if (itemId && lastLinkedAccount) {
          await tx.delete(financeProviderItems).where(eq(financeProviderItems.id, itemId));
        }
        const connections = await tx
          .select()
          .from(financeAccountConnections)
          .where(
            and(
              eq(financeAccountConnections.userId, context.userId),
              eq(financeAccountConnections.provider, before.provider),
            ),
          );
        for (const connection of connections.filter((connection) =>
          connection.accountIds.includes(id),
        )) {
          const remainingIds = connection.accountIds.filter((accountId) => accountId !== id);
          await tx
            .update(financeAccountConnections)
            .set({
              accountIds: remainingIds,
              status: remainingIds.length === 0 ? "disconnected" : connection.status,
              updatedAt: now(),
            })
            .where(eq(financeAccountConnections.id, connection.id));
        }
        await tx.insert(auditEvents).values({
          action: duplicate ? "finance.account_duplicate_resolved" : "finance.account_disconnected",
          actorId: context.actorId,
          actorType: context.actorType,
          after: {
            ...accountAudit(updated),
            ...(duplicate ? { keptAccountId: duplicate.keepAccountId } : {}),
          },
          before: accountAudit(before),
          entityId: id,
          entityType: "finance_account",
          requestId: context.requestId,
          userId: context.userId,
        });
        return result(account(updated), "Account disconnected; ledger history was preserved.", [
          {
            affectedEntityId: id,
            description:
              "Stopped local synchronization while preserving the account and its transactions. Provider consent is managed at the institution.",
            reversible: true,
            type: "account_disconnected",
          },
        ]);
      },
    );
  }

  return {
    async list(
      userId: string,
      query: FinanceAccountQuery,
      includeArtwork = false,
    ): Promise<FinanceAccountList> {
      const pairs = await db
        .select({ account: financeAccounts, item: financeProviderItems })
        .from(financeAccounts)
        .leftJoin(
          financeProviderItems,
          eq(financeAccounts.providerItemRecordId, financeProviderItems.id),
        )
        .where(eq(financeAccounts.userId, userId));
      const matching = serializeAccountPairs(pairs, includeArtwork).filter((item) =>
        accountMatchesQuery(item, query),
      );
      const { accountSemantics, totals } = summarizeFinanceAccounts(
        matching,
        financeProviderDuplicateGroups(pairs.map((pair) => pair.account)),
      );
      return {
        accounts: query.includeExcluded
          ? matching
          : matching.filter((item) => item.includeInPlanning),
        accountSemantics,
        balances: financeAccountBalances(matching, accountSemantics),
        totals,
      };
    },

    async getConnection(
      userId: string,
      id: string,
      executor: Pick<Database, "select"> = db,
      includeHandoff = false,
    ) {
      const [row] = await executor
        .select()
        .from(financeAccountConnections)
        .where(
          and(eq(financeAccountConnections.id, id), eq(financeAccountConnections.userId, userId)),
        )
        .limit(1);
      if (!row) throw new AppError("not_found", "The account connection was not found.");
      return result(connection(row, includeHandoff, now()), "Account connection loaded.");
    },

    async update(
      id: string,
      change: AccountChange & { idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: change.idempotencyKey,
          operation: "finance.account.update",
          payload: { ...change, id },
        },
        async (tx) => {
          const before = await owned(tx, context.userId, id);
          if (
            change.expectedUpdatedAt &&
            before.updatedAt.toISOString() !== change.expectedUpdatedAt
          ) {
            throw new AppError(
              "conflict",
              "This account changed. Reload it before saving your changes.",
            );
          }
          const ownershipType = change.ownershipType ?? before.ownershipType;
          const ownershipShareBps =
            change.ownershipShare === undefined
              ? before.ownershipShareBps
              : change.ownershipShare === null
                ? null
                : Math.round(change.ownershipShare * 10_000);
          if (
            (ownershipType === "individual" && ownershipShareBps !== 10_000) ||
            (ownershipType === "joint" && (ownershipShareBps === null || ownershipShareBps <= 0)) ||
            (ownershipType === "unknown" && ownershipShareBps !== null)
          ) {
            throw new AppError("invalid_request", "The account ownership type and share conflict.");
          }
          const structure = await accountStructure(tx, context.userId, before, change);
          const [updated] = await tx
            .update(financeAccounts)
            .set({
              balance:
                change.balance === undefined
                  ? undefined
                  : change.balance === null
                    ? null
                    : Math.round(change.balance * 100),
              institution: change.institution,
              ...structure,
              kind: structure.kind ?? change.kind,
              kindSource: (structure.kind ?? change.kind) === undefined ? undefined : "user",
              includeInPlanning: change.includeInPlanning,
              name: change.name,
              ownershipShareBps,
              ownershipType,
              updatedAt: new Date(Math.max(now().getTime(), before.updatedAt.getTime() + 1)),
            })
            .where(eq(financeAccounts.id, before.id))
            .returning();
          if (!updated)
            throw new AppError(
              "conflict",
              "This account changed. Reload it before saving your changes.",
            );
          // A new, changed or cleared purpose (or role) reconciles the card's questions: charges
          // that don't fit are asked about, and questions that no longer apply are withdrawn.
          if (
            updated.purposeCategoryId !== before.purposeCategoryId ||
            updated.confirmedRole !== before.confirmedRole
          )
            await reconcileCardPurposeReviews(tx, {
              accountIds: [updated.id],
              now: now(),
              userId: context.userId,
            });
          const [serialized] = await serializeFinanceAccountRows(
            tx,
            [updated],
            context.actorType === "user",
          );
          if (!serialized) {
            throw new AppError("internal_error", "The financial account could not be loaded.");
          }
          await tx.insert(auditEvents).values({
            action: "finance.account_updated",
            actorId: context.actorId,
            actorType: context.actorType,
            after: accountAudit(updated),
            before: accountAudit(before),
            entityId: id,
            entityType: "finance_account",
            requestId: context.requestId,
            userId: context.userId,
          });
          return result(serialized, "Account updated.", [
            {
              affectedEntityId: id,
              description: "Updated the account details.",
              reversible: true,
              type: "account_updated",
            },
          ]);
        },
      );
    },

    async previewDuplicate(
      id: string,
      keepAccountId: string,
      context: FinanceMutationContext,
    ): Promise<FinanceToolResult<FinanceAccountDuplicatePreview>> {
      return db.transaction(async (tx) => {
        await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);
        const evidence = await inspectFinanceAccountDuplicate(
          tx,
          context.userId,
          id,
          keepAccountId,
        );
        const serialized = await serializeFinanceAccountRows(tx, [
          evidence.redundant,
          evidence.kept,
        ]);
        const redundantAccount = serialized.find((row) => row.id === id);
        const keptAccount = serialized.find((row) => row.id === keepAccountId);
        if (!redundantAccount || !keptAccount)
          throw new AppError("not_found", "The financial account was not found.");
        return result(
          {
            keptAccount,
            redundantAccount,
            keptTransactionCount: evidence.keptTransactionCount,
            redundantTransactionCount: evidence.redundantTransactionCount,
            overlappingTransactionCount: evidence.overlappingTransactionCount,
            uniqueRedundantTransactionCount: evidence.uniqueRedundantTransactionCount,
            match: evidence.match,
            revision: evidence.revision,
          },
          "Duplicate comparison ready.",
        );
      });
    },
    async resolveDuplicate(
      id: string,
      input: ResolveFinanceAccountDuplicateInput,
      context: FinanceMutationContext,
    ) {
      return disconnect(id, input.idempotencyKey, context, input);
    },
    disconnect,
  };
}
