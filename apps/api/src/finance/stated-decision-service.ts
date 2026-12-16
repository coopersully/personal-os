import {
  auditEvents,
  type Database,
  financeCategories,
  financeClassificationDecisions,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
} from "@personal-os/database";
import {
  type FinanceStatedDecisionRecord,
  type FinanceStatedDecisionsResult,
  type FinanceStatedDecisionUndo,
  financeStatedDecisionRecordSchema,
  financeStatedDecisionsResultSchema,
  financeStatedDecisionUndoSchema,
  type RecordFinanceStatedDecisionsInput,
  type UndoFinanceStatedDecisionInput,
} from "@personal-os/domain";
import { and, eq, inArray, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { lockReimbursementTopology } from "../finance-reimbursement-locks.js";
import type { Principal } from "../types.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";
import { assertSimpleClassification } from "./ledger-allocations.js";
import {
  findUnverifiedLegacyFinanceEffects,
  isStatedOwnerDecision,
} from "./legacy-maintenance-evidence.js";
import { nextFinanceTransactionRevision } from "./transaction-revision-lock.js";

type Context = { principal: Principal; requestId: string };
type Executor = Parameters<Parameters<Database["transaction"]>[0]>[0];
type TransactionRow = typeof financeTransactions.$inferSelect;

const REVIEW_IN_APP =
  "Ask the person to confirm it in Finances Review (/finances/transactions) instead.";

/** Every field a stated decision may change, so undo can restore it exactly. */
type StatedDecisionRestore = {
  category: string | null;
  categoryConfidence: number | null;
  categoryDecidedAt: string | null;
  categoryId: string | null;
  categoryRationale: string | null;
  categorySource: TransactionRow["categorySource"];
  needsReview: boolean;
  /** The single personal allocation replaced on a correction; null when none existed. */
  allocation: { categoryId: string; rationale: string | null } | null;
  allocationReplaced: boolean;
};

type StatedDecisionProvenance = {
  appliedCategoryId: string;
  classificationDecisionId: string | null;
  restore: StatedDecisionRestore;
};

async function lockTransaction(tx: Executor, userId: string, transactionId: string) {
  const [row] = await tx
    .select()
    .from(financeTransactions)
    .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.id, transactionId)))
    .for("update")
    .limit(1);
  if (!row) throw new AppError("not_found", "The Finance transaction was not found.");
  return row;
}

async function openReviewReasons(tx: Executor, userId: string, transactionId: string) {
  const rows = await tx
    .select({ id: financeReviewCases.id, reason: financeReviewCases.reason })
    .from(financeReviewCases)
    .where(
      and(
        eq(financeReviewCases.userId, userId),
        eq(financeReviewCases.transactionId, transactionId),
        inArray(financeReviewCases.status, ["deferred", "open"]),
      ),
    )
    .orderBy(financeReviewCases.id)
    .for("update");
  return rows.map((row) => row.reason);
}

/**
 * The same ledger guards an agent categorization must pass: no ambiguous
 * transfer, no split (current or legacy) and no reimbursement evidence. Those
 * need the person's interactive review, not a relayed statement.
 */
async function assertSimpleLedgerShape(
  tx: Executor,
  current: TransactionRow,
  reviewReasons: string[],
  now: () => Date,
) {
  if (current.reconciliationStatus === "candidate" || reviewReasons.includes("possible_transfer"))
    throw new AppError(
      "forbidden",
      `This transaction may be a transfer, which needs an interactive decision. ${REVIEW_IN_APP}`,
      { transactionId: current.id },
    );
  const [legacySplit] = await tx
    .select({ id: financeTransactionRelationships.id })
    .from(financeTransactionRelationships)
    .where(
      and(
        eq(financeTransactionRelationships.userId, current.userId),
        eq(financeTransactionRelationships.relationship, "split"),
        sql`${financeTransactionRelationships.transactionIds} ? ${current.id}`,
      ),
    )
    .limit(1);
  if (legacySplit)
    throw new AppError("conflict", `This transaction is part of a split. ${REVIEW_IN_APP}`, {
      transactionId: current.id,
    });
  if (current.pending) return undefined;
  try {
    return await assertSimpleClassification(tx, current, now);
  } catch (error) {
    if (error instanceof AppError && error.code === "conflict")
      throw new AppError(
        "conflict",
        `This transaction has a split or reimbursement. ${REVIEW_IN_APP}`,
        { transactionId: current.id },
      );
    throw error;
  }
}

async function ownedCategory(tx: Executor, userId: string, categoryId: string) {
  const [category] = await tx
    .select()
    .from(financeCategories)
    .where(and(eq(financeCategories.userId, userId), eq(financeCategories.id, categoryId)))
    .for("share")
    .limit(1);
  return category ?? null;
}

async function replaceAllocation(
  tx: Executor,
  transaction: TransactionRow,
  allocation: { categoryId: string; rationale: string | null } | null,
) {
  await tx
    .delete(financeTransactionAllocations)
    .where(
      and(
        eq(financeTransactionAllocations.transactionId, transaction.id),
        eq(financeTransactionAllocations.userId, transaction.userId),
        eq(financeTransactionAllocations.state, "active"),
      ),
    );
  if (allocation)
    await tx.insert(financeTransactionAllocations).values({
      allocationOrder: 0,
      amount: transaction.amount,
      categoryId: allocation.categoryId,
      rationale: allocation.rationale,
      transactionId: transaction.id,
      treatment: "personal",
      userId: transaction.userId,
    });
}

function statedProvenance(provenance: Record<string, unknown>): StatedDecisionProvenance {
  const restore = provenance.restore as StatedDecisionRestore | undefined;
  if (!restore || typeof provenance.appliedCategoryId !== "string")
    throw new AppError(
      "conflict",
      "This stated decision predates exact undo. Review the transaction in nohmi instead.",
    );
  return {
    appliedCategoryId: provenance.appliedCategoryId,
    classificationDecisionId:
      typeof provenance.classificationDecisionId === "string"
        ? provenance.classificationDecisionId
        : null,
    restore,
  };
}

/**
 * Records categorization decisions the person stated to an agent. The agent stays
 * the actor and the person the decider; the person's words and time are kept in
 * the immutable revision and audit event. Scope is limited to unverified
 * historical categorization effects, the review confirmations that block upkeep,
 * on transactions without transfer, split or reimbursement ambiguity.
 */
export function createFinanceStatedDecisionService({ db, now }: { db: Database; now: () => Date }) {
  function requireExecutingAgent(context: Context) {
    if (context.principal.actorType !== "agent")
      throw new AppError(
        "forbidden",
        "Stated decisions are recorded by an agent on the person's behalf. In nohmi, confirm the category in Finances Review.",
      );
    requireExecuteScope(context);
  }
  function requireExecuteScope(context: Context) {
    if (context.principal.actorType === "user") return;
    if (!context.principal.scopes.has("finances:execute"))
      throw new AppError(
        "forbidden",
        "Recording or undoing a stated decision requires explicit finances:execute access.",
      );
  }

  return {
    async recordStatedDecisions(
      context: Context,
      input: RecordFinanceStatedDecisionsInput,
    ): Promise<FinanceStatedDecisionsResult> {
      requireExecutingAgent(context);
      const { userId, actorId } = context.principal;
      return db.transaction(async (tx) => {
        // The same standing owner consent an agent categorization needs: an active
        // grant with finances:execute and the owner's review bypass. Owners pass.
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        await lockReimbursementTopology(tx, userId);
        // Lock every target in a stable order first, so concurrent batches naming the
        // same transactions in different orders cannot deadlock.
        await tx
          .select({ id: financeTransactions.id })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              inArray(financeTransactions.id, [
                ...new Set(input.decisions.map((item) => item.transactionId)),
              ]),
            ),
          )
          .orderBy(financeTransactions.id)
          .for("update");
        const recorded: FinanceStatedDecisionRecord[] = [];
        for (const decision of input.decisions) {
          const before = await lockTransaction(tx, userId, decision.transactionId);
          if (
            before.updatedAt.toISOString() !==
            new Date(decision.expectedTransactionUpdatedAt).toISOString()
          )
            throw new AppError("conflict", "The transaction changed after it was read.", {
              currentUpdatedAt: before.updatedAt.toISOString(),
              transactionId: before.id,
            });
          const effects = await findUnverifiedLegacyFinanceEffects(tx, userId, {
            type: "target",
            entityType: "finance_transaction",
            id: decision.transactionId,
          });
          const effect = effects.find((candidate) => candidate.effectId === decision.effectId);
          if (!effect)
            throw new AppError(
              "conflict",
              "This Finance effect no longer needs a decision. Read get_finance_status again.",
              { effectId: decision.effectId },
            );
          if (effect.kind !== "classification")
            throw new AppError(
              "forbidden",
              "Only an unverified category change accepts a stated decision. Relationship and other changes still need review in nohmi.",
              { effectId: decision.effectId, kind: effect.kind },
            );
          const category = await ownedCategory(tx, userId, decision.categoryId);
          if (!category) throw new AppError("not_found", "The Finance category was not found.");
          const reviewReasons = await openReviewReasons(tx, userId, before.id);
          const priorAllocation = await assertSimpleLedgerShape(tx, before, reviewReasons, now);
          const recordedAt = now();
          const corrected = before.categoryId !== category.id;
          const rationale = `Stated by the owner and recorded by an agent: ${decision.statement}`;
          // A decision about one historical change must not clear other open reviews.
          const needsReview = reviewReasons.length > 0;
          const [after] = await tx
            .update(financeTransactions)
            .set({
              ...(corrected
                ? {
                    category: category.name,
                    categoryId: category.id,
                    categorySource: "agent" as const,
                    categoryConfidence: 10_000,
                    categoryDecidedAt: recordedAt,
                  }
                : {}),
              categoryRationale: rationale,
              needsReview,
              updatedAt: recordedAt,
            })
            .where(eq(financeTransactions.id, before.id))
            .returning();
          /* v8 ignore next -- the row is locked above; the update cannot miss it. */
          if (!after) throw new AppError("internal_error", "The transaction could not be updated.");
          // Spending reads allocations: keep the single personal allocation on the
          // decided category, including on a confirmation that finds it out of step.
          const allocationReplaced =
            !before.pending && (corrected || priorAllocation?.categoryId !== category.id);
          if (allocationReplaced)
            await replaceAllocation(tx, after, { categoryId: category.id, rationale });
          const [classification] = before.pending
            ? []
            : await tx
                .insert(financeClassificationDecisions)
                .values({
                  categoryId: category.id,
                  categoryName: category.name,
                  confidence: 10_000,
                  merchantId: before.merchantId,
                  outcome: "applied",
                  rationale,
                  source: "agent",
                  transactionId: before.id,
                  userId,
                })
                .returning({ id: financeClassificationDecisions.id });
          const restore: StatedDecisionRestore = {
            allocation: priorAllocation
              ? { categoryId: priorAllocation.categoryId, rationale: priorAllocation.rationale }
              : null,
            allocationReplaced,
            category: before.category,
            categoryConfidence: before.categoryConfidence,
            categoryDecidedAt: before.categoryDecidedAt?.toISOString() ?? null,
            categoryId: before.categoryId,
            categoryRationale: before.categoryRationale,
            categorySource: before.categorySource,
            needsReview: before.needsReview,
          };
          const provenance = {
            actorId,
            actorType: "agent" as const,
            appliedCategoryId: category.id,
            classificationDecisionId: classification?.id ?? null,
            decidedBy: "owner" as const,
            maintenanceRunId: null,
            observedAt: recordedAt.toISOString(),
            recordedAt: recordedAt.toISOString(),
            requestId: context.requestId,
            restore,
            statedAt: new Date(decision.statedAt).toISOString(),
            statement: decision.statement,
            verifiesEffectId: effect.effectId,
          };
          const [revision] = await tx
            .insert(financeTransactionRevisions)
            .values({
              userId,
              transactionId: before.id,
              version: await nextFinanceTransactionRevision(tx, before.id),
              changes: { category: { before: before.category, after: category.name } },
              provenance,
              createdAt: recordedAt,
            })
            .returning();
          /* v8 ignore next -- an insert returning no row is a driver failure. */
          if (!revision)
            throw new AppError("internal_error", "The stated decision could not be recorded.");
          const outcome = corrected ? ("corrected" as const) : ("confirmed" as const);
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.stated_decision_recorded",
              before: {
                category: before.category,
                categoryId: before.categoryId,
                needsReview: before.needsReview,
                updatedAt: before.updatedAt.toISOString(),
              },
              after: {
                category: category.name,
                categoryId: category.id,
                decidedBy: "owner",
                decisionId: revision.id,
                effectId: effect.effectId,
                needsReview,
                outcome,
                statedAt: provenance.statedAt,
                statement: decision.statement,
                updatedAt: after.updatedAt.toISOString(),
              },
              entityId: before.id,
              entityType: "finance_transaction",
              principal: context.principal,
              requestId: context.requestId,
            }),
          );
          recorded.push(
            financeStatedDecisionRecordSchema.parse({
              category: { before: before.category, after: category.name },
              decisionId: revision.id,
              effectId: effect.effectId,
              outcome,
              provenance: {
                actorId,
                actorType: "agent",
                decidedBy: "owner",
                recordedAt: provenance.recordedAt,
                statedAt: provenance.statedAt,
                statement: decision.statement,
              },
              transactionId: before.id,
              transactionUpdatedAt: after.updatedAt.toISOString(),
            }),
          );
        }
        const remaining = await findUnverifiedLegacyFinanceEffects(tx, userId, {
          type: "all_outstanding",
        });
        return financeStatedDecisionsResultSchema.parse({
          recorded,
          remainingUnverifiedEffects: remaining.length,
        });
      });
    },

    /**
     * Retract a stated decision and restore every field it changed; the original
     * effect becomes unverified again. The owner may retract from a signed-in
     * session; an agent needs finances:execute. Refused unless the transaction
     * is exactly as the decision left it, so a later owner choice is never lost.
     */
    async undoStatedDecision(
      context: Context,
      decisionId: string,
      input: UndoFinanceStatedDecisionInput,
    ): Promise<FinanceStatedDecisionUndo> {
      requireExecuteScope(context);
      const { userId } = context.principal;
      return db.transaction(async (tx) => {
        // The same standing owner consent an agent categorization needs: an active
        // grant with finances:execute and the owner's review bypass. Owners pass.
        await requireWorkspaceExecution(tx, context.principal, "finances", now());
        await lockReimbursementTopology(tx, userId);
        const [decision] = await tx
          .select()
          .from(financeTransactionRevisions)
          .where(
            and(
              eq(financeTransactionRevisions.userId, userId),
              eq(financeTransactionRevisions.id, decisionId),
            ),
          )
          .limit(1);
        if (!decision || !isStatedOwnerDecision(decision.provenance))
          throw new AppError("not_found", "The stated decision was not found.");
        const stated = statedProvenance(decision.provenance);
        const current = await lockTransaction(tx, userId, decision.transactionId);
        const [retraction] = await tx
          .select({ id: financeTransactionRevisions.id })
          .from(financeTransactionRevisions)
          .where(
            and(
              eq(financeTransactionRevisions.transactionId, decision.transactionId),
              sql`${financeTransactionRevisions.provenance} ->> 'retractsStatedDecision' = ${decision.id}`,
            ),
          )
          .limit(1);
        if (retraction) throw new AppError("conflict", "The stated decision was already undone.");
        if (
          current.updatedAt.toISOString() !==
          new Date(input.expectedTransactionUpdatedAt).toISOString()
        )
          throw new AppError("conflict", "The transaction changed after it was read.", {
            currentUpdatedAt: current.updatedAt.toISOString(),
            transactionId: current.id,
          });
        const [later] = await tx
          .select({ id: financeTransactionRevisions.id })
          .from(financeTransactionRevisions)
          .where(
            and(
              eq(financeTransactionRevisions.transactionId, decision.transactionId),
              sql`${financeTransactionRevisions.version} > ${decision.version}`,
              sql`${financeTransactionRevisions.changes} ? 'category'`,
            ),
          )
          .limit(1);
        if (later || current.categoryId !== stated.appliedCategoryId)
          throw new AppError(
            "conflict",
            "The category changed again after this decision; review the transaction instead.",
          );
        const { restore } = stated;
        if (restore.categoryId && !(await ownedCategory(tx, userId, restore.categoryId)))
          throw new AppError(
            "conflict",
            "The earlier category no longer exists; review the transaction instead.",
          );
        let restoredAllocation: { categoryId: string; rationale: string | null } | null = null;
        let syncAllocation = false;
        if (!current.pending) {
          const reviewReasons = await openReviewReasons(tx, userId, current.id);
          const active = await assertSimpleLedgerShape(tx, current, reviewReasons, now);
          if (active && active.categoryId !== stated.appliedCategoryId)
            throw new AppError(
              "conflict",
              "The breakdown changed after this decision; review the transaction instead.",
            );
          // Restore the replaced allocation, or move one created since (for example by a
          // backfill after a pending decision) back to the restored category.
          syncAllocation = restore.allocationReplaced || active !== undefined;
          restoredAllocation = restore.allocationReplaced
            ? restore.allocation
            : restore.categoryId
              ? { categoryId: restore.categoryId, rationale: active?.rationale ?? null }
              : null;
        }
        const undoneAt = now();
        const [after] = await tx
          .update(financeTransactions)
          .set({
            category: restore.category,
            categoryConfidence: restore.categoryConfidence,
            categoryDecidedAt: restore.categoryDecidedAt
              ? new Date(restore.categoryDecidedAt)
              : null,
            categoryId: restore.categoryId,
            categoryRationale: restore.categoryRationale,
            categorySource: restore.categorySource,
            needsReview: restore.needsReview,
            updatedAt: undoneAt,
          })
          .where(eq(financeTransactions.id, current.id))
          .returning();
        /* v8 ignore next -- the row is locked above; the update cannot miss it. */
        if (!after) throw new AppError("internal_error", "The transaction could not be updated.");
        if (syncAllocation) await replaceAllocation(tx, after, restoredAllocation);
        if (stated.classificationDecisionId)
          await tx
            .update(financeClassificationDecisions)
            .set({ retractedAt: undoneAt, updatedAt: undoneAt })
            .where(
              and(
                eq(financeClassificationDecisions.userId, userId),
                eq(financeClassificationDecisions.id, stated.classificationDecisionId),
              ),
            );
        const change = decision.changes.category as { before: string | null; after: string };
        await tx.insert(financeTransactionRevisions).values({
          userId,
          transactionId: current.id,
          version: await nextFinanceTransactionRevision(tx, current.id),
          changes: { category: { before: change.after, after: restore.category } },
          provenance: {
            actorId: context.principal.actorId,
            actorType: context.principal.actorType,
            maintenanceRunId: null,
            observedAt: undoneAt.toISOString(),
            requestId: context.requestId,
            retractsStatedDecision: decision.id,
          },
          createdAt: undoneAt,
        });
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.stated_decision_undone",
            before: {
              category: current.category,
              categoryId: current.categoryId,
              decisionId: decision.id,
              updatedAt: current.updatedAt.toISOString(),
            },
            after: {
              category: restore.category,
              categoryId: restore.categoryId,
              needsReview: restore.needsReview,
              updatedAt: after.updatedAt.toISOString(),
            },
            entityId: current.id,
            entityType: "finance_transaction",
            principal: context.principal,
            requestId: context.requestId,
          }),
        );
        return financeStatedDecisionUndoSchema.parse({
          category: { before: change.after, after: restore.category },
          decisionId: decision.id,
          transactionId: current.id,
          transactionUpdatedAt: after.updatedAt.toISOString(),
          undoneAt: undoneAt.toISOString(),
        });
      });
    },
  };
}
