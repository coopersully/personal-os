import {
  attentionItems,
  auditEvents,
  domainProfileApprovals,
  domainProfiles,
  financeAccounts,
  financeProviderItems,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
} from "@personal-os/database";
import { type CreateFinanceAccountInput, toCents } from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { requireDatabaseRecord } from "../../database.js";
import { AppError } from "../../errors.js";
import { auditAttentionItemMetadata } from "../../serialization.js";
import { requireWorkspaceExecution } from "../../workspace-execution.js";
import { pruneFinanceConnectionMembership } from "../account-service.js";
import { assertCashflowAccountMayBeDeleted } from "../balance-basis-service.js";
import type { FinanceTransaction as SourceAdmissionTransaction } from "../context.js";
import { retireSettlementLinks } from "../provider-removal.js";
import { lockReimbursementTopology } from "../reimbursement-locks.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceRecords } from "./records.js";
import {
  account,
  accountAuditSnapshot,
  approvedProfileFrom,
  type FinanceActionWriteExecutor,
  type MutationContext,
  type Options,
} from "./support.js";

/** Creates and deletes accounts. */
export function createFinanceAccounts(
  options: Options,
  { records, categories }: { records: FinanceRecords; categories: FinanceCategories },
) {
  const { db, now } = options;
  const { checkCreationOwner, createOnce, ownedAccount } = records;
  const { ensureCategories } = categories;
  async function assertAccountMayBeDeleted(
    tx: FinanceActionWriteExecutor,
    userId: string,
    accountId: string,
  ) {
    const transactions = await tx
      .select({ id: financeTransactions.id })
      .from(financeTransactions)
      .where(
        and(eq(financeTransactions.userId, userId), eq(financeTransactions.accountId, accountId)),
      )
      .orderBy(financeTransactions.id)
      .for("update");
    const transactionIds = transactions.map((item) => item.id);
    if (!transactionIds.length) return;
    const allocations = await tx
      .select({ id: financeTransactionAllocations.id })
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.userId, userId),
          inArray(financeTransactionAllocations.transactionId, transactionIds),
        ),
      )
      .orderBy(financeTransactionAllocations.id);
    const cases = allocations.length
      ? await tx
          .select({ id: financeReimbursements.id })
          .from(financeReimbursements)
          .where(
            and(
              eq(financeReimbursements.userId, userId),
              inArray(
                financeReimbursements.allocationId,
                allocations.map((item) => item.id),
              ),
            ),
          )
          .orderBy(financeReimbursements.id)
          .for("update")
      : [];
    const matches = await tx
      .select({ id: financeReimbursementMatches.id })
      .from(financeReimbursementMatches)
      .where(
        and(
          eq(financeReimbursementMatches.userId, userId),
          inArray(financeReimbursementMatches.creditTransactionId, transactionIds),
        ),
      )
      .orderBy(financeReimbursementMatches.id)
      .for("update");
    if (cases.length || matches.length) {
      throw new AppError(
        "conflict",
        "This account has reimbursement cases or matched credits. Cancel or adjust the reimbursement before deleting the account.",
      );
    }
  }
  return {
    async createAccount(input: CreateFinanceAccountInput, context: MutationContext) {
      checkCreationOwner(input, context);
      const write = async (tx: SourceAdmissionTransaction) => {
        await ensureCategories(context.principal.userId, tx);
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const created = requireDatabaseRecord(
          (
            await tx
              .insert(financeAccounts)
              .values({
                balance: input.balance === null ? null : toCents(input.balance),
                currencyCode: input.currencyCode ?? null,
                institution: input.institution,
                kind: input.kind ?? "cash",
                kindSource: "user",
                name: input.name,
                ownershipShareBps: 10_000,
                ownershipType: "individual",
                provider: input.provider,
                status: input.provider === "plaid" ? "needs_reauth" : "manual",
                syncState: input.provider === "manual" ? "current" : "stale",
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The financial account could not be created.",
        );
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.account_created",
            after: accountAuditSnapshot(account(created)),
            before: null,
            entityId: created.id,
            entityType: "finance_account",
            ...context,
          }),
        );
        return account(created);
      };
      if (input.idempotencyKey)
        return createOnce(
          { kind: "account", idempotencyKey: input.idempotencyKey },
          input,
          context,
          write,
          async (id) => account(await ownedAccount(context.principal.userId, id)),
        );
      return db.transaction(write);
    },
    async deleteAccount(id: string, context: MutationContext) {
      await db.transaction(async (tx) => {
        await lockReimbursementTopology(tx, context.principal.userId);
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`finance-provider-topology:${context.principal.userId}`}, 0))`,
        );
        const [candidate] = await tx
          .select()
          .from(financeAccounts)
          .where(
            and(eq(financeAccounts.id, id), eq(financeAccounts.userId, context.principal.userId)),
          )
          .limit(1);
        if (!candidate) throw new AppError("not_found", "The financial account was not found.");
        let providerItem: typeof financeProviderItems.$inferSelect | undefined;
        let linkedAccounts: Array<typeof financeAccounts.$inferSelect> = [];
        let before: typeof financeAccounts.$inferSelect | undefined;
        if (candidate.providerItemRecordId) {
          [providerItem] = await tx
            .select()
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, candidate.providerItemRecordId),
                eq(financeProviderItems.userId, context.principal.userId),
                eq(financeProviderItems.provider, "plaid"),
              ),
            )
            .for("update")
            .limit(1);
          if (!providerItem) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
          const [activeClaim] = await tx
            .select({ id: financeProviderItems.id })
            .from(financeProviderItems)
            .where(
              and(
                eq(financeProviderItems.id, providerItem.id),
                sql`${financeProviderItems.syncClaimId} IS NOT NULL`,
                sql`${financeProviderItems.syncClaimExpiresAt} > NOW()`,
              ),
            )
            .limit(1);
          if (activeClaim) {
            throw new AppError(
              "conflict",
              "The Plaid connection is synchronizing. Retry account deletion after it finishes.",
            );
          }
          linkedAccounts = await tx
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.providerItemRecordId, providerItem.id))
            .orderBy(financeAccounts.id)
            .for("update");
          if (
            linkedAccounts.some(
              (account) =>
                account.userId !== context.principal.userId || account.provider !== "plaid",
            )
          ) {
            throw new AppError("conflict", "The Plaid connection topology is inconsistent.");
          }
          before = linkedAccounts.find((account) => account.id === id);
          if (!before || before.providerItemRecordId !== candidate.providerItemRecordId) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
        } else {
          [before] = await tx
            .select()
            .from(financeAccounts)
            .where(
              and(eq(financeAccounts.id, id), eq(financeAccounts.userId, context.principal.userId)),
            )
            .for("update")
            .limit(1);
          if (before?.providerItemRecordId) {
            throw new AppError("conflict", "The Plaid connection topology changed. Try again.");
          }
        }
        if (!before) throw new AppError("not_found", "The financial account was not found.");
        const [profile] = await tx
          .select()
          .from(domainProfiles)
          .where(
            and(
              eq(domainProfiles.userId, context.principal.userId),
              eq(domainProfiles.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        const [approval] = await tx
          .select()
          .from(domainProfileApprovals)
          .where(
            and(
              eq(domainProfileApprovals.userId, context.principal.userId),
              eq(domainProfileApprovals.domain, "finances"),
            ),
          )
          .for("update")
          .limit(1);
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        const approvedProfile = approvedProfileFrom(approval);
        if (approval && !approvedProfile) {
          throw new AppError(
            "conflict",
            "Finance guidance approval integrity must be restored before deleting this account.",
          );
        }
        if (
          approvedProfile?.sourceContexts.some((source) => source.sourceId === before.id) ||
          (!approval &&
            profile?.status === "active" &&
            profile.sourceContexts.some((source) => source.sourceId === before.id))
        ) {
          throw new AppError(
            "conflict",
            "Remove this account from active approved Finance guidance before deleting it.",
          );
        }
        if (
          profile?.status === "draft" &&
          profile.sourceContexts.some((source) => source.sourceId === before.id)
        ) {
          const nextSources = profile.sourceContexts.filter(
            (source) => source.sourceId !== before.id,
          );
          await tx
            .update(domainProfiles)
            .set({
              sourceContexts: nextSources,
              updatedAt: now(),
              version: profile.version + 1,
            })
            .where(eq(domainProfiles.id, profile.id));
          await tx.insert(auditEvents).values(
            auditValues({
              action: "assistant.profile.updated",
              after: {
                changedFields: ["sourceContexts"],
                domain: "finances",
                status: "draft",
                version: profile.version + 1,
              },
              before: {
                changedFields: ["sourceContexts"],
                domain: "finances",
                status: "draft",
                version: profile.version,
              },
              entityId: profile.id,
              entityType: "domain_profile",
              ...context,
            }),
          );
        }
        const ownedTransactions = await tx
          .select({ id: financeTransactions.id, group: financeTransactions.transferGroupId })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.accountId, before.id),
              eq(financeTransactions.userId, context.principal.userId),
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        await assertCashflowAccountMayBeDeleted(tx, context.principal.userId, before.id);
        await assertAccountMayBeDeleted(tx, context.principal.userId, before.id);
        const deleting = new Set(ownedTransactions.map((row) => row.id));
        const deletedAt = now();
        for (let offset = 0; offset < ownedTransactions.length; offset += 1_000) {
          const chunk = ownedTransactions.slice(offset, offset + 1_000);
          const transactionIds = chunk.map((item) => item.id);
          // A cascading account delete cannot follow JSON relationship legs.
          // Retire the full event and release survivors before removing the rows.
          await retireSettlementLinks(tx, context.principal.userId, chunk, deletedAt, {
            deleting,
            actorId: context.principal.actorId,
            actorType: context.principal.actorType,
            requestId: context.requestId,
          });
          const linkedAttention = await tx
            .select()
            .from(attentionItems)
            .where(
              and(
                eq(attentionItems.userId, context.principal.userId),
                eq(attentionItems.domain, "finances"),
                eq(attentionItems.relatedEntityType, "finance_transaction"),
                inArray(attentionItems.relatedEntityId, transactionIds),
              ),
            )
            .orderBy(attentionItems.id)
            .for("update");
          for (const linked of linkedAttention) {
            const [resolved] = await tx
              .update(attentionItems)
              .set({
                relatedEntityId: null,
                relatedEntityType: null,
                source: null,
                status: "resolved",
                updatedAt: now(),
                version: linked.version + 1,
              })
              .where(
                and(eq(attentionItems.id, linked.id), eq(attentionItems.version, linked.version)),
              )
              .returning();
            if (!resolved) {
              throw new AppError(
                "conflict",
                "Finance attention changed while its account was being deleted.",
              );
            }
            await tx.insert(auditEvents).values(
              auditValues({
                action: "assistant.attention.resolved",
                after: {
                  ...auditAttentionItemMetadata(resolved),
                  policy: "approve_each",
                  source: null,
                },
                before: {
                  ...auditAttentionItemMetadata(linked),
                  source: linked.source,
                },
                entityId: resolved.id,
                entityType: "attention_item",
                ...context,
              }),
            );
          }
        }
        await tx.delete(financeAccounts).where(eq(financeAccounts.id, before.id));
        await pruneFinanceConnectionMembership(tx, before, now());
        if (providerItem && linkedAccounts.length === 1) {
          await tx.delete(financeProviderItems).where(eq(financeProviderItems.id, providerItem.id));
        }
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.account_deleted",
            after: null,
            before: accountAuditSnapshot(account(before)),
            entityId: before.id,
            entityType: "finance_account",
            ...context,
          }),
        );
      });
    },
  };
}

export type FinanceAccounts = ReturnType<typeof createFinanceAccounts>;
