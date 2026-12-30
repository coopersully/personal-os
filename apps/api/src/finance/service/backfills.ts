import {
  auditEvents,
  domainProfileApprovals,
  domainProfiles,
  financeAccounts,
  financeCategories,
  financeSetupBackfillState,
  financeTransactionAllocations,
  financeTransactions,
  users,
} from "@personal-os/database";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { auditValues } from "../../audit.js";
import { AppError } from "../../errors.js";
import { activeAllocationEvidence } from "../allocation-evidence.js";
import { lockContextualTransaction } from "../contextual-question-store.js";
import { guardFinanceExecutionTransaction } from "../execution-owner-guard.js";
import type { FinanceCategories } from "./categories.js";
import type { FinanceLedgerReconciliation } from "./ledger-reconciliation.js";
import type { FinanceReviewQuestions } from "./review-questions.js";
import { categoryGroup, legacyCategorySlug, type Options } from "./support.js";

/** One-time upgrades of older ledger records. */
export function createFinanceBackfills(
  options: Options,
  {
    categories,
    reviewQuestions,
    ledgerReconciliation,
  }: {
    categories: FinanceCategories;
    reviewQuestions: FinanceReviewQuestions;
    ledgerReconciliation: FinanceLedgerReconciliation;
  },
) {
  const { db, now } = options;
  const { seedCategories, persistTransactionEnrichment } = categories;
  const { putInReview } = reviewQuestions;
  const { reconcileBudgetTransfers } = ledgerReconciliation;

  return {
    async backfillLedgerIntegrity() {
      const accounts = await db.select({ userId: financeAccounts.userId }).from(financeAccounts);
      const userIds = [...new Set(accounts.map((account) => account.userId))];
      let paired = 0;
      let confirmedMovements = 0;
      for (const userId of userIds) {
        const result = await reconcileBudgetTransfers(userId);
        paired += result.paired;
        confirmedMovements += result.transfers;
      }
      return { confirmedMovements, paired, processed: userIds.length };
    },
    async backfillTransactionAllocations(limit = 100) {
      const stateKey = "finance_transaction_allocation_backfill_v1";
      const scanLimit = Math.max(1, Math.min(500, Math.trunc(limit) || 100));
      await db
        .insert(financeSetupBackfillState)
        .values({ key: stateKey })
        .onConflictDoNothing({ target: financeSetupBackfillState.key });
      return db.transaction(async (tx) => {
        const [state] = await tx
          .select()
          .from(financeSetupBackfillState)
          .where(eq(financeSetupBackfillState.key, stateKey))
          .for("update")
          .limit(1);
        if (!state) return { complete: false, inserted: 0, processed: 0, claimed: false };
        if (state.allocationsComplete)
          return { complete: true, inserted: 0, processed: 0, claimed: true };
        const candidates = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.pending, false),
              state.allocationCursor
                ? gt(financeTransactions.id, state.allocationCursor)
                : undefined,
            ),
          )
          .orderBy(financeTransactions.id)
          .limit(scanLimit)
          .for("update");
        let inserted = 0;
        for (const transaction of candidates) {
          const [active] = await tx
            .select({ id: financeTransactionAllocations.id })
            .from(financeTransactionAllocations)
            .where(
              and(
                eq(financeTransactionAllocations.transactionId, transaction.id),
                eq(financeTransactionAllocations.state, "active"),
              ),
            )
            .limit(1);
          if (active || (!transaction.categoryId && !transaction.category)) continue;
          // Allocations are intentionally positive-only. A categorized zero-dollar
          // legacy row is processed by advancing the durable cursor without an
          // allocation, so it cannot block every subsequent bounded batch.
          if (transaction.amount <= 0) continue;
          let categoryId = transaction.categoryId;
          if (!categoryId && transaction.category) {
            let [category] = await tx
              .select({ id: financeCategories.id, name: financeCategories.name })
              .from(financeCategories)
              .where(
                and(
                  eq(financeCategories.userId, transaction.userId),
                  sql`lower(${financeCategories.name}) = lower(${transaction.category})`,
                ),
              )
              .limit(1);
            if (!category) {
              for (let retry = 0; retry < 8 && !category; retry += 1) {
                const slug = legacyCategorySlug(transaction.userId, transaction.category, retry);
                await tx
                  .insert(financeCategories)
                  .values({
                    group: categoryGroup(transaction.category),
                    name: transaction.category,
                    slug,
                    userId: transaction.userId,
                  })
                  .onConflictDoNothing({
                    target: [financeCategories.userId, financeCategories.slug],
                  });
                const [candidate] = await tx
                  .select({ id: financeCategories.id, name: financeCategories.name })
                  .from(financeCategories)
                  .where(
                    and(
                      eq(financeCategories.userId, transaction.userId),
                      eq(financeCategories.slug, slug),
                    ),
                  )
                  .limit(1);
                if (
                  candidate &&
                  candidate.name.localeCompare(transaction.category, undefined, {
                    sensitivity: "accent",
                    usage: "search",
                  }) === 0
                ) {
                  category = candidate;
                }
              }
            }
            categoryId = category?.id ?? null;
          }
          if (!categoryId) {
            throw new AppError(
              "conflict",
              "The legacy transaction category could not be materialized; retry the allocation backfill.",
            );
          }
          await tx
            .insert(financeTransactionAllocations)
            .values({
              allocationOrder: 0,
              amount: transaction.amount,
              categoryId,
              rationale: "Backfilled from legacy category.",
              transactionId: transaction.id,
              treatment: "personal",
              userId: transaction.userId,
            })
            .onConflictDoNothing();
          inserted += 1;
        }
        const cursor = candidates.at(-1)?.id ?? state.allocationCursor;
        const complete = candidates.length < scanLimit;
        await tx
          .update(financeSetupBackfillState)
          .set({ allocationCursor: cursor, allocationsComplete: complete, updatedAt: now() })
          .where(eq(financeSetupBackfillState.key, stateKey));
        return { complete, inserted, processed: candidates.length, claimed: true };
      });
    },
    async backfillSetupIntegrity(limit = 100) {
      const stateKey = "finance_setup_integrity_v1";
      const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 100;
      const scanLimit = Math.max(1, Math.min(100, requestedLimit));
      const [existingState] = await db
        .select({ key: financeSetupBackfillState.key })
        .from(financeSetupBackfillState)
        .where(eq(financeSetupBackfillState.key, stateKey))
        .limit(1);
      if (!existingState) {
        await db
          .insert(financeSetupBackfillState)
          .values({ key: stateKey })
          .onConflictDoNothing({ target: financeSetupBackfillState.key });
      }
      return db.transaction(async (tx) => {
        const [state] = await tx
          .select()
          .from(financeSetupBackfillState)
          .where(eq(financeSetupBackfillState.key, stateKey))
          .for("update", { skipLocked: true })
          .limit(1);
        if (!state) {
          return {
            categoriesComplete: false,
            categoriesInserted: 0,
            claimed: false,
            processed: 0,
            profileRowsScanned: 0,
            profilesComplete: false,
            profilesDemoted: 0,
            userRowsScanned: 0,
          };
        }
        if (state.profilesComplete && state.categoriesComplete) {
          return {
            categoriesComplete: true,
            categoriesInserted: 0,
            claimed: true,
            processed: 0,
            profileRowsScanned: 0,
            profilesComplete: true,
            profilesDemoted: 0,
            userRowsScanned: 0,
          };
        }
        const profileRows = state.profilesComplete
          ? []
          : await tx
              .select()
              .from(domainProfiles)
              .where(state.profileCursor ? gt(domainProfiles.id, state.profileCursor) : undefined)
              .orderBy(domainProfiles.id)
              .limit(scanLimit);
        // The claimed checkpoint serializes repair workers. Profile rows stay
        // unlocked so unrelated domains can save normally; the version guard
        // below prevents a concurrent profile save from being overwritten.
        let profilesDemoted = 0;
        for (const profile of profileRows) {
          if (profile.domain !== "finances" || profile.status !== "active") continue;
          const [approval] = await tx
            .select({ id: domainProfileApprovals.id })
            .from(domainProfileApprovals)
            .where(
              and(
                eq(domainProfileApprovals.profileId, profile.id),
                eq(domainProfileApprovals.userId, profile.userId),
                eq(domainProfileApprovals.domain, "finances"),
                eq(domainProfileApprovals.profileVersion, profile.version),
              ),
            )
            .limit(1);
          if (approval) continue;
          const [demoted] = await tx
            .update(domainProfiles)
            .set({ status: "draft", updatedAt: now(), version: profile.version + 1 })
            .where(
              and(eq(domainProfiles.id, profile.id), eq(domainProfiles.version, profile.version)),
            )
            .returning({ version: domainProfiles.version });
          if (!demoted) continue;
          await tx.insert(auditEvents).values(
            auditValues({
              action: "assistant.profile.demoted_unapproved",
              after: { domain: "finances", profileVersion: demoted.version },
              before: { domain: "finances", profileVersion: profile.version },
              entityId: profile.id,
              entityType: "domain_profile",
              principal: {
                actorId: profile.userId,
                actorType: "system",
                userId: profile.userId,
              },
              requestId: "finance-setup-integrity-backfill",
            }),
          );
          profilesDemoted += 1;
        }
        const userRows = state.categoriesComplete
          ? []
          : await tx
              .select({ id: users.id })
              .from(users)
              .where(state.userCursor ? gt(users.id, state.userCursor) : undefined)
              .orderBy(users.id)
              .limit(scanLimit);
        let categoriesInserted = 0;
        for (const user of userRows) {
          const [account] = await tx
            .select({ id: financeAccounts.id })
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, user.id))
            .limit(1);
          if (!account) continue;
          categoriesInserted += (await seedCategories(user.id, tx)).inserted;
        }
        const profilesComplete = state.profilesComplete || profileRows.length < scanLimit;
        const categoriesComplete = state.categoriesComplete || userRows.length < scanLimit;
        await tx
          .update(financeSetupBackfillState)
          .set({
            categoriesComplete,
            profileCursor: profileRows.at(-1)?.id ?? state.profileCursor,
            profilesComplete,
            updatedAt: now(),
            userCursor: userRows.at(-1)?.id ?? state.userCursor,
          })
          .where(eq(financeSetupBackfillState.key, stateKey));
        return {
          categoriesComplete,
          categoriesInserted,
          claimed: true,
          processed: profileRows.length + userRows.length,
          profileRowsScanned: profileRows.length,
          profilesComplete,
          profilesDemoted,
          userRowsScanned: userRows.length,
        };
      });
    },
    async backfillLearning(limit = 100) {
      const rows = await db
        .select()
        .from(financeTransactions)
        .where(or(isNull(financeTransactions.merchantId), isNull(financeTransactions.categoryId)))
        .orderBy(desc(financeTransactions.createdAt))
        .limit(limit);
      class BusyContextualParent extends Error {
        constructor(cause: unknown) {
          super("The Finance learning parent is busy.", { cause });
        }
      }
      function isKnownParentBusy(error: unknown): boolean {
        const seen = new Set<object>();
        let current: unknown = error;
        let busy = false;
        try {
          for (let depth = 0; depth < 16; depth += 1) {
            if (typeof current !== "object" || current === null || seen.has(current)) return false;
            seen.add(current);
            if ("code" in current) {
              const code: unknown = current.code;
              if (code !== "55P03") return false;
              busy = true;
            }
            const cause: unknown = "cause" in current ? current.cause : undefined;
            if (cause === undefined) return busy;
            current = cause;
          }
        } catch {
          return false;
        }
        return false;
      }
      const selected = rows.length;
      let completed = 0;
      let deferred = 0;
      for (const row of rows) {
        const enriched = await persistTransactionEnrichment(row);
        if (enriched.merchantId !== row.merchantId || enriched.categoryId !== row.categoryId) {
          await db.insert(auditEvents).values(
            auditValues({
              action: "finance.transaction_enriched",
              after: {
                categoryId: enriched.categoryId,
                merchantId: enriched.merchantId,
                updatedAt: enriched.updatedAt.toISOString(),
              },
              before: {
                categoryId: row.categoryId,
                merchantId: row.merchantId,
                updatedAt: row.updatedAt.toISOString(),
              },
              entityId: row.id,
              entityType: "finance_transaction",
              principal: { actorId: row.userId, actorType: "system", userId: row.userId },
              requestId: "finance-learning-backfill",
            }),
          );
        }
        if (enriched.categoryId === null) {
          try {
            await db.transaction(async (tx) => {
              await guardFinanceExecutionTransaction(tx, row.userId, { hostSchedules: true });
              const parent = await (async () => {
                try {
                  return await lockContextualTransaction(tx, row.userId, row.id, true);
                } catch (error) {
                  if (isKnownParentBusy(error)) throw new BusyContextualParent(error);
                  throw error;
                }
              })();
              if (!parent)
                throw new AppError("not_found", "The Finance transaction is unavailable.");
              // A split deliberately has no parent category. Its complete native allocations
              // already supply categorization evidence; do not overwrite an unrelated review.
              // One that was split and settled stays settled, even while its bank row still
              // reads as a possible transfer.
              if (parent.transaction.categoryId !== null) return;
              const split = await activeAllocationEvidence(tx, parent.transaction);
              const shared = split.allocations.reduce((sum, share) => sum + share.amount, 0);
              if (
                split.complete ||
                (!parent.transaction.needsReview &&
                  !parent.transaction.pending &&
                  parent.transaction.direction !== "transfer" &&
                  split.allocations.length > 0 &&
                  shared === parent.transaction.amount)
              )
                return;
              return putInReview(
                row.id,
                row.userId,
                "unknown_merchant",
                null,
                "Backfilled without a confident category.",
                tx,
                undefined,
                undefined,
                "preserve_open_context_rationale",
              );
            });
          } catch (error) {
            // A rejected native transaction has rolled back before this boundary.
            if (!(error instanceof BusyContextualParent)) throw error;
            deferred += 1;
            continue;
          }
        }
        completed += 1;
      }
      if (completed + deferred !== selected)
        throw new Error("Finance learning completion accounting is inconsistent.");
      return { processed: completed };
    },
  };
}

export type FinanceBackfills = ReturnType<typeof createFinanceBackfills>;
