import {
  auditEvents,
  type Database,
  financeAccountConnections,
  financeAccounts,
  financeCategories,
  financeProviderItems,
  financeTransactions,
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
  isFinanceExportProvider,
  suggestFinanceAccountStructure,
} from "@personal-os/domain";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import {
  financeProviderDuplicateGroups,
  inspectFinanceAccountDuplicate,
} from "./account-duplicate-service.js";
import { accountMatchesQuery, summarizeFinanceAccounts } from "./account-semantics.js";
import {
  isFinanceAccountSourceIdentified,
  serializeFinanceAccount,
} from "./account-source-current.js";
import { reconcileCardPurposeReviews } from "./card-purpose-review.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  requireFinanceExecution,
} from "./context.js";

import { providerHistoryGaps } from "./provider-history-gaps.js";

type AccountChange = {
  expectedUpdatedAt?: string | undefined;
  balance?: number | null | undefined;
  currencyCode?: string | undefined;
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

function editsAccountStructure(change: AccountChange) {
  return (
    change.role !== undefined || change.kind !== undefined || change.parentAccountId !== undefined
  );
}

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

function accountAudit(row: typeof financeAccounts.$inferSelect) {
  return {
    id: row.id,
    kind: row.kind,
    currencyCode: row.currencyCode,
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

async function serializeAccountPairs(
  executor: Pick<Database, "select">,
  pairs: AccountWithProviderItem[],
  at: Date,
  includeArtwork = false,
): Promise<FinanceAccount[]> {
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
  const blocked = await providerHistoryGaps(
    executor,
    pairs.flatMap(({ account }) =>
      account.providerItemRecordId && account.syncState === "current" ? [account.id] : [],
    ),
    at,
  );
  return pairs.map(({ account: row, item }) => {
    const gap = blocked.get(row.id);
    return serializeFinanceAccount(
      gap ? { ...row, ...gap } : row,
      item ?? undefined,
      at,
      includeArtwork,
    );
  });
}

export async function serializeFinanceAccountRows(
  executor: Pick<Database, "select">,
  rows: Array<typeof financeAccounts.$inferSelect>,
  at: Date,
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
    executor,
    rows.flatMap((row) => {
      const pair = pairById.get(row.id);
      return pair ? [pair] : [];
    }),
    at,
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

/** Called under the owner topology lock, for both stop-sync and deletion. */
export async function pruneFinanceConnectionMembership(
  tx: Pick<Database, "select" | "update">,
  account: Pick<typeof financeAccounts.$inferSelect, "userId" | "id" | "provider">,
  at: Date,
) {
  const connections = await tx
    .select()
    .from(financeAccountConnections)
    .where(
      and(
        eq(financeAccountConnections.userId, account.userId),
        eq(financeAccountConnections.provider, account.provider),
        sql`${financeAccountConnections.accountIds} @> ${JSON.stringify([account.id])}::jsonb`,
      ),
    )
    .orderBy(financeAccountConnections.id)
    .for("update");
  for (const connection of connections) {
    const accountIds = connection.accountIds.filter((id) => id !== account.id);
    await tx
      .update(financeAccountConnections)
      .set({
        accountIds,
        status: accountIds.length ? connection.status : "disconnected",
        updatedAt: at,
        version: connection.version + 1,
      })
      .where(
        and(
          eq(financeAccountConnections.userId, account.userId),
          eq(financeAccountConnections.id, connection.id),
        ),
      );
  }
}

export function createFinanceAccountService(input: { db: Database; now: () => Date }) {
  const { db, now } = input;

  /**
   * Validates a role, parent, purpose or notes change. A confirmed role sets the account's kind
   * to match. A vault requires another cash account as its parent, which cannot itself be a
   * vault. Clearing the role (null) returns the account to nohmi's guess.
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
    const editingStructure = editsAccountStructure(change);
    if (editingStructure && role === "vault" && !parentAccountId)
      throw new AppError("invalid_request", "Choose the cash account that holds this vault.");
    if (editingStructure && parentAccountId) {
      if (parentAccountId === before.id)
        throw new AppError("invalid_request", "An account can’t sit inside itself.");
      // A vault the person confirmed, or one nohmi guesses (as the setup screen shows it), can't
      // hold another vault.
      const owned = await executor
        .select({
          id: financeAccounts.id,
          kind: financeAccounts.kind,
          providerType: financeAccounts.providerType,
          providerSubtype: financeAccounts.providerSubtype,
          providerItemRecordId: financeAccounts.providerItemRecordId,
          providerItemId: financeAccounts.providerItemId,
          confirmedRole: financeAccounts.confirmedRole,
          parentAccountId: financeAccounts.parentAccountId,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, userId));
      const parent = owned.find((account) => account.id === parentAccountId);
      if (!parent) throw new AppError("not_found", "That account was not found.");
      if (parent.kind !== "cash")
        throw new AppError("invalid_request", "A vault must be inside a cash account.");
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
    const kind = role ? financeAccountRoleKind(role) : (change.kind ?? before.kind);
    if (editingStructure && (role === "vault" || kind !== "cash")) {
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
          "Move the vaults inside this account before changing its type.",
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
        const ids = duplicate ? [id, duplicate.keepAccountId] : [id];
        const candidates = await tx
          .select()
          .from(financeAccounts)
          .where(and(inArray(financeAccounts.id, ids), eq(financeAccounts.userId, context.userId)));
        const candidate = candidates.find((row) => row.id === id);
        if (!candidate || candidates.length !== new Set(ids).size)
          throw new AppError("not_found", "The financial account was not found.");
        const itemId = candidate.providerItemRecordId;
        const itemIds = [
          ...new Set(
            candidates.flatMap((row) =>
              row.providerItemRecordId ? [row.providerItemRecordId] : [],
            ),
          ),
        ];
        const items = await tx
          .select()
          .from(financeProviderItems)
          .where(
            and(
              inArray(financeProviderItems.id, itemIds),
              eq(financeProviderItems.userId, context.userId),
            ),
          )
          .orderBy(financeProviderItems.id)
          .for("update");
        if (items.length !== itemIds.length)
          throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
        const linked = await tx
          .select()
          .from(financeAccounts)
          .where(
            or(
              inArray(financeAccounts.providerItemRecordId, itemIds),
              inArray(financeAccounts.id, ids),
            ),
          )
          .orderBy(financeAccounts.id)
          .for("update");
        if (
          linked.some(
            (row) =>
              row.userId !== context.userId ||
              (row.providerItemRecordId && row.provider !== "plaid"),
          ) ||
          candidates.some(
            (row) =>
              linked.find((locked) => locked.id === row.id)?.providerItemRecordId !==
              row.providerItemRecordId,
          )
        )
          throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
        const lastLinkedAccount =
          linked.filter((row) => row.providerItemRecordId === itemId).length === 1;
        const before = linked.find((row) => row.id === id);
        if (!before) throw new AppError("not_found", "The financial account was not found.");
        const [activeItemClaim] = await tx
          .select({ id: financeProviderItems.id })
          .from(financeProviderItems)
          .where(
            and(
              inArray(financeProviderItems.id, itemIds),
              sql`${financeProviderItems.syncClaimId} IS NOT NULL AND ${financeProviderItems.syncClaimExpiresAt} > clock_timestamp()`,
            ),
          );
        if (activeItemClaim)
          throw new AppError(
            "conflict",
            "The Plaid connection is synchronizing. Retry disconnection after it finishes.",
          );
        const [activeAccountClaim] = await tx
          .select({ id: financeAccounts.id })
          .from(financeAccounts)
          .where(
            and(
              inArray(financeAccounts.id, ids),
              sql`${financeAccounts.syncClaimId} IS NOT NULL AND ${financeAccounts.syncClaimExpiresAt} > clock_timestamp()`,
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
            now,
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
            status: before.provider === "plaid" ? "needs_reauth" : "manual",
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
        await pruneFinanceConnectionMembership(tx, before, now());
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
        return result(
          serializeFinanceAccount(updated, undefined, now()),
          "Account disconnected; ledger history was preserved.",
          [
            {
              affectedEntityId: id,
              description:
                "Stopped local synchronization while preserving the account and its transactions. Provider consent is managed at the institution.",
              reversible: true,
              type: "account_disconnected",
            },
          ],
        );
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
      const siblings = await serializeAccountPairs(db, pairs, now(), includeArtwork);
      const matching = siblings.filter((item) => accountMatchesQuery(item, query));
      const { accountSemantics, totals } = summarizeFinanceAccounts(
        matching,
        financeProviderDuplicateGroups(pairs.map((pair) => pair.account)),
      );
      return {
        accounts: query.includeExcluded
          ? matching
          : matching.filter((item) => item.includeInPlanning),
        accountSemantics,
        balances: financeAccountBalances(matching, accountSemantics, siblings),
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
          // Validate both sides of a vault relationship under the same lock as relinks.
          lockIdentities: editsAccountStructure(change)
            ? [`finance-provider-topology:${context.userId}`]
            : [],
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
          if (change.currencyCode !== undefined) {
            if (context.actorType !== "user" || context.actorId !== context.userId)
              throw new AppError(
                "forbidden",
                "Only the account owner can confirm an export currency.",
              );
            if (
              !change.expectedUpdatedAt ||
              before.currencyCode !== null ||
              !isFinanceExportProvider(before.provider) ||
              !isFinanceAccountSourceIdentified(before, undefined)
            )
              throw new AppError(
                "conflict",
                "Only an export account without a currency can be identified. Reload the account.",
              );
            // Imports take the same account lock. Unknown currency was common on
            // older files. Never reinterpret evidence with an explicit unit.
            const [conflict] = await tx
              .select({ id: financeTransactions.id })
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.userId, context.userId),
                  eq(financeTransactions.accountId, id),
                  sql`${financeTransactions.currencyCode} <> ${change.currencyCode}`,
                ),
              )
              .limit(1);
            if (conflict)
              throw new AppError(
                "conflict",
                "The currency conflicts with imported transactions. Check the original export.",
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
              currencyCode: change.currencyCode,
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
              userAlias:
                before.provider === "plaid" && change.name !== before.name
                  ? change.name
                  : undefined,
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
            now(),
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
          false,
          now,
        );
        const serialized = await serializeFinanceAccountRows(
          tx,
          [evidence.redundant, evidence.kept],
          now(),
        );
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
