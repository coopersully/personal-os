import {
  auditEvents,
  type Database,
  financeCategories,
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
} from "@personal-os/domain";
import { and, desc, eq, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import {
  findUnverifiedLegacyFinanceEffects,
  isStatedOwnerDecision,
} from "./legacy-maintenance-evidence.js";

type Context = { principal: Principal; requestId: string };
type Executor = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function nextRevisionVersion(tx: Executor, transactionId: string) {
  const [latest] = await tx
    .select({ version: financeTransactionRevisions.version })
    .from(financeTransactionRevisions)
    .where(eq(financeTransactionRevisions.transactionId, transactionId))
    .orderBy(desc(financeTransactionRevisions.version))
    .limit(1);
  return (latest?.version ?? 0) + 1;
}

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

/**
 * Records categorization decisions the person stated to an agent. The agent stays
 * the actor and the person the decider; the person's words and time are kept in
 * the immutable revision and audit event. Scope is limited to unverified
 * historical categorization effects, the review confirmations that block upkeep.
 */
export function createFinanceStatedDecisionService({ db, now }: { db: Database; now: () => Date }) {
  function requireAgent(context: Context) {
    if (context.principal.actorType !== "agent")
      throw new AppError(
        "forbidden",
        "Stated decisions are recorded by an agent on the person's behalf. In nohmi, confirm the category in Finances Review.",
      );
  }

  return {
    async recordStatedDecisions(
      context: Context,
      input: RecordFinanceStatedDecisionsInput,
    ): Promise<FinanceStatedDecisionsResult> {
      requireAgent(context);
      const { userId, actorId } = context.principal;
      return db.transaction(async (tx) => {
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
          const [category] = await tx
            .select()
            .from(financeCategories)
            .where(
              and(
                eq(financeCategories.userId, userId),
                eq(financeCategories.id, decision.categoryId),
              ),
            )
            .limit(1);
          if (!category) throw new AppError("not_found", "The Finance category was not found.");
          const recordedAt = now();
          const corrected = before.categoryId !== category.id;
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
              categoryRationale: `Stated by the owner and recorded by an agent: ${decision.statement}`,
              needsReview: false,
              updatedAt: recordedAt,
            })
            .where(eq(financeTransactions.id, before.id))
            .returning();
          if (!after) throw new AppError("internal_error", "The transaction could not be updated.");
          const provenance = {
            actorId,
            actorType: "agent" as const,
            decidedBy: "owner" as const,
            maintenanceRunId: null,
            observedAt: recordedAt.toISOString(),
            recordedAt: recordedAt.toISOString(),
            requestId: context.requestId,
            statedAt: new Date(decision.statedAt).toISOString(),
            statement: decision.statement,
            verifiesEffectId: effect.effectId,
          };
          const [revision] = await tx
            .insert(financeTransactionRevisions)
            .values({
              userId,
              transactionId: before.id,
              version: await nextRevisionVersion(tx, before.id),
              changes: { category: { before: before.category, after: category.name } },
              provenance,
              createdAt: recordedAt,
            })
            .returning();
          if (!revision)
            throw new AppError("internal_error", "The stated decision could not be recorded.");
          const outcome = corrected ? ("corrected" as const) : ("confirmed" as const);
          await tx.insert(auditEvents).values(
            auditValues({
              action: "finance.stated_decision_recorded",
              before: {
                category: before.category,
                categoryId: before.categoryId,
                updatedAt: before.updatedAt.toISOString(),
              },
              after: {
                category: category.name,
                categoryId: category.id,
                decidedBy: "owner",
                decisionId: revision.id,
                effectId: effect.effectId,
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

    /** Retract a stated decision; the original effect becomes unverified again. */
    async undoStatedDecision(
      context: Context,
      decisionId: string,
    ): Promise<FinanceStatedDecisionUndo> {
      requireAgent(context);
      const { userId } = context.principal;
      return db.transaction(async (tx) => {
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
        const transaction = await lockTransaction(tx, userId, decision.transactionId);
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
        if (later)
          throw new AppError(
            "conflict",
            "The category changed again after this decision; review the transaction instead.",
          );
        const change = decision.changes.category as { before: string | null; after: string };
        const undoneAt = now();
        const restoredCategory =
          change.before === null
            ? null
            : ((
                await tx
                  .select()
                  .from(financeCategories)
                  .where(
                    and(
                      eq(financeCategories.userId, userId),
                      eq(financeCategories.name, change.before),
                    ),
                  )
                  .limit(1)
              )[0] ?? null);
        const corrected = change.before !== change.after;
        const [after] = await tx
          .update(financeTransactions)
          .set({
            ...(corrected
              ? {
                  category: change.before,
                  categoryId: restoredCategory?.id ?? null,
                }
              : {}),
            categoryRationale: "An agent undid a stated decision.",
            updatedAt: undoneAt,
          })
          .where(eq(financeTransactions.id, transaction.id))
          .returning();
        if (!after) throw new AppError("internal_error", "The transaction could not be updated.");
        await tx.insert(financeTransactionRevisions).values({
          userId,
          transactionId: transaction.id,
          version: await nextRevisionVersion(tx, transaction.id),
          changes: { category: { before: change.after, after: change.before } },
          provenance: {
            actorId: context.principal.actorId,
            actorType: "agent",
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
            before: { category: change.after, decisionId: decision.id },
            after: { category: change.before, updatedAt: after.updatedAt.toISOString() },
            entityId: transaction.id,
            entityType: "finance_transaction",
            principal: context.principal,
            requestId: context.requestId,
          }),
        );
        return financeStatedDecisionUndoSchema.parse({
          category: { before: change.after, after: change.before },
          decisionId: decision.id,
          transactionId: transaction.id,
          transactionUpdatedAt: after.updatedAt.toISOString(),
          undoneAt: undoneAt.toISOString(),
        });
      });
    },
  };
}
