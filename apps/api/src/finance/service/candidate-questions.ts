import {
  financeEconomicEvents,
  financeEventTransactions,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { AppError } from "../../errors.js";
import { mirrorNewMaintenanceReviewQuestion } from "../conversation-review-mirror.js";
import { assertFinanceDerivedCompletionClaim } from "../execution-claim-fence.js";
import { guardFinanceExecutionTransaction } from "../execution-owner-guard.js";
import { supersedeFinanceMaintenanceLineage } from "../maintenance-rebuild.js";
import { issueMaintenanceReviewQuestion } from "../review-action-service.js";
import type { FinanceRecords } from "./records.js";
import type { FinanceSubservices } from "./subservices.js";
import {
  candidateReviewReason,
  type MutationContext,
  newlyAskedQuestions,
  type Options,
  upkeepQuestionsToAsk,
} from "./support.js";

/** Questions raised by a prepared upkeep run. */
export function createFinanceCandidateQuestions(
  options: Options,
  { subservices, records }: { subservices: FinanceSubservices; records: FinanceRecords },
) {
  const { db, now } = options;
  const { inbox } = subservices;
  const { assertMaintenanceClaim } = records;

  return {
    async getMaintenanceCandidateQuestionContexts(userId: string, transactionIds: string[]) {
      if (!transactionIds.length) return {};
      const rows = await db
        .select({
          id: financeReviewCases.id,
          evidence: financeReviewCases.evidence,
          rationale: financeReviewCases.rationale,
          resolution: financeReviewCases.resolution,
          reason: financeReviewCases.reason,
          reasonCode: financeReviewCases.reasonCode,
          transactionId: financeReviewCases.transactionId,
        })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, userId),
            inArray(financeReviewCases.transactionId, transactionIds),
            inArray(financeReviewCases.status, ["deferred", "open"]),
            or(
              inArray(financeReviewCases.reason, ["possible_reimbursement", "possible_transfer"]),
              inArray(financeReviewCases.reasonCode, ["reimbursement", "possible_transfer"]),
              sql`${financeReviewCases.resolution}->>'type' = 'clarify'`,
              sql`jsonb_typeof(${financeReviewCases.evidence}->'clarification') = 'string'`,
            ),
          ),
        )
        .orderBy(desc(financeReviewCases.updatedAt));
      const contexts: Record<
        string,
        {
          reviewCaseId: string;
          reviewReason: string;
          underlyingAction: "reimbursement" | "transaction";
          why: string;
        }
      > = {};
      for (const row of rows) {
        if (contexts[row.transactionId]) continue;
        const reviewReason =
          row.reason === "possible_reimbursement"
            ? "reimbursement"
            : row.reason === "possible_transfer"
              ? "possible_transfer"
              : row.reasonCode;
        contexts[row.transactionId] = {
          reviewCaseId: row.id,
          reviewReason,
          underlyingAction: reviewReason === "reimbursement" ? "reimbursement" : "transaction",
          why:
            row.resolution?.type === "clarify"
              ? `Resolve the saved clarification through the Finance Inbox before changing this transaction: ${String(row.resolution.answer ?? row.resolution.clarification ?? "User context is awaiting an explicit decision.")}`.slice(
                  0,
                  1000,
                )
              : typeof row.evidence.clarification === "string"
                ? `Resolve the saved clarification through the Finance Inbox before changing this transaction: ${row.evidence.clarification}`.slice(
                    0,
                    1000,
                  )
                : (row.rationale ??
                  (reviewReason === "reimbursement"
                    ? "This transaction may be reimbursable and needs a bounded reimbursement decision."
                    : "This transaction may be a transfer and needs a bounded transfer decision.")),
        };
      }
      return contexts;
    },
    async projectMaintenanceCandidateQuestionsForUser(input: {
      candidateId: string;
      candidateRevision: string;
      context: MutationContext;
      runId: string;
      userId: string;
    }) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, input.userId, { runIds: [input.runId] });
        await assertMaintenanceClaim(tx, input.context);
        if (input.context.financeExecution && input.context.maintenanceClaim)
          await assertFinanceDerivedCompletionClaim(tx, input.userId, input.runId, {
            claimId: input.context.maintenanceClaim.claimId,
            financeExecution: input.context.financeExecution,
          });
        const [candidate] = await tx
          .select({ id: financeMaintenanceCandidates.id })
          .from(financeMaintenanceCandidates)
          .where(
            and(
              eq(financeMaintenanceCandidates.id, input.candidateId),
              eq(financeMaintenanceCandidates.runId, input.runId),
              eq(financeMaintenanceCandidates.userId, input.userId),
              eq(financeMaintenanceCandidates.revision, input.candidateRevision),
              eq(financeMaintenanceCandidates.state, "challenged"),
            ),
          )
          .limit(1);
        if (!candidate)
          throw new AppError(
            "conflict",
            "The challenged Finance candidate changed before its questions reached Review.",
          );
        const supersedeAndRebuild = async () => {
          const rebuilt = await supersedeFinanceMaintenanceLineage(
            tx,
            input.userId,
            {
              candidateId: candidate.id,
              candidateRevision: input.candidateRevision,
              runId: input.runId,
            },
            now(),
          );
          if (!rebuilt.rebuilt)
            throw new AppError("conflict", "The Finance maintenance run changed during rebuild.");
          return {
            created: 0,
            rebuild: true as const,
            successorRunId: rebuilt.successorRunId,
            total: 0,
          };
        };
        const items = await tx
          .select()
          .from(financeMaintenanceCandidateItems)
          .where(
            and(
              eq(financeMaintenanceCandidateItems.candidateId, candidate.id),
              eq(financeMaintenanceCandidateItems.disposition, "question"),
            ),
          )
          .orderBy(financeMaintenanceCandidateItems.ordinal);
        const activeReviewIds = new Set<string>();
        const askable = await upkeepQuestionsToAsk(tx, input.userId, candidate.id, items, now());
        let deferred = 0;
        for (const item of items) {
          const payload = item.privatePayload as {
            choices?: unknown;
            prompt?: unknown;
            reviewCaseId?: unknown;
            reviewReason?: unknown;
            transactionId?: unknown;
            underlyingAction?: unknown;
            why?: unknown;
          };
          const sourceRefs = item.sourceRefs as Array<Record<string, unknown>>;
          const transactionId =
            typeof payload.transactionId === "string" ? payload.transactionId : null;
          if (!transactionId)
            throw new AppError(
              "conflict",
              "A challenged Finance question is missing its transaction lineage.",
            );
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`finance-question:${input.userId}:${transactionId}`}, 0))`,
          );
          const [projected] = await tx
            .select({ id: financeReviewCases.id, status: financeReviewCases.status })
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, input.userId),
                sql`${financeReviewCases.evidence}->>'candidateItemId' = ${item.id}`,
                sql`${financeReviewCases.evidence}->>'candidateRevision' = ${input.candidateRevision}`,
              ),
            )
            .limit(1);
          if (projected?.status === "resolved") return supersedeAndRebuild();
          const [transaction] = await tx
            .select()
            .from(financeTransactions)
            .where(
              and(
                eq(financeTransactions.id, transactionId),
                eq(financeTransactions.userId, input.userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!transaction) return supersedeAndRebuild();
          const exactProjected = projected
            ? (
                await tx
                  .select({ status: financeReviewCases.status })
                  .from(financeReviewCases)
                  .where(
                    and(
                      eq(financeReviewCases.id, projected.id),
                      eq(financeReviewCases.userId, input.userId),
                    ),
                  )
                  .for("update")
                  .limit(1)
              )[0]
            : null;
          if (exactProjected?.status === "resolved") return supersedeAndRebuild();
          const legacy =
            typeof payload.reviewCaseId === "string"
              ? (
                  await tx
                    .select()
                    .from(financeReviewCases)
                    .where(
                      and(
                        eq(financeReviewCases.id, payload.reviewCaseId),
                        eq(financeReviewCases.userId, input.userId),
                        eq(financeReviewCases.transactionId, transactionId),
                      ),
                    )
                    .for("update")
                    .limit(1)
                )[0]
              : null;
          if (typeof payload.reviewCaseId === "string" && !legacy) return supersedeAndRebuild();
          if (legacy?.status === "resolved") {
            return supersedeAndRebuild();
          }
          if (
            !transaction.needsReview ||
            (item.expectedRevision !== null &&
              item.expectedRevision !== transaction.updatedAt.toISOString())
          )
            return supersedeAndRebuild();
          // Over the limit: the transaction keeps its review flag and a later run asks about it.
          if (!askable.has(item.id)) {
            deferred += 1;
            continue;
          }
          const reason = candidateReviewReason(payload);
          const clarification =
            typeof legacy?.evidence.clarification === "string"
              ? legacy.evidence.clarification
              : legacy?.resolution?.type === "clarify"
                ? String(legacy.resolution.clarification ?? legacy.resolution.answer ?? "").slice(
                    0,
                    1_000,
                  )
                : null;
          // One waiting question per transaction. When the reason for asking has changed since, keep
          // the question the person already has, as asked, and only tie it to this run.
          const [asked] = clarification
            ? []
            : await tx
                .select()
                .from(financeReviewCases)
                .where(
                  and(
                    eq(financeReviewCases.userId, input.userId),
                    eq(financeReviewCases.transactionId, transactionId),
                    inArray(financeReviewCases.status, ["open", "deferred"]),
                    // One this run already kept stays the question even after a note answers it.
                    or(
                      sql`${financeReviewCases.humanAction}->>'state' = 'open'`,
                      sql`${financeReviewCases.evidence}->>'candidateItemId' = ${item.id}`,
                    ),
                  ),
                )
                .orderBy(
                  sql`(${financeReviewCases.reasonCode} = ${reason}) desc`,
                  financeReviewCases.firstSeenAt,
                  financeReviewCases.id,
                )
                .for("update")
                .limit(1);
          if (asked && asked.reasonCode !== reason) {
            await tx
              .update(financeReviewCases)
              .set({
                evidence: {
                  ...asked.evidence,
                  candidateId: candidate.id,
                  candidateItemId: item.id,
                  candidateRevision: input.candidateRevision,
                  maintenanceRunId: input.runId,
                  sourceRefs,
                },
                lastSeenAt: now(),
                updatedAt: now(),
              })
              .where(eq(financeReviewCases.id, asked.id));
            activeReviewIds.add(asked.id);
            continue;
          }
          let [eventLink] = await tx
            .select({ economicEventId: financeEventTransactions.economicEventId })
            .from(financeEventTransactions)
            .innerJoin(
              financeEconomicEvents,
              and(
                eq(financeEconomicEvents.id, financeEventTransactions.economicEventId),
                eq(financeEconomicEvents.userId, financeEventTransactions.userId),
              ),
            )
            .where(
              and(
                eq(financeEventTransactions.userId, input.userId),
                eq(financeEconomicEvents.userId, input.userId),
                eq(financeEventTransactions.transactionId, transaction.id),
              ),
            )
            .limit(1);
          if (!eventLink) {
            const [event] = await tx
              .insert(financeEconomicEvents)
              .values({
                kind:
                  transaction.direction === "income"
                    ? "income"
                    : transaction.direction === "transfer"
                      ? "transfer"
                      : "purchase",
                stableKey: `transaction:${transaction.id}`,
                userId: input.userId,
              })
              .onConflictDoUpdate({
                set: { updatedAt: now() },
                target: [financeEconomicEvents.userId, financeEconomicEvents.stableKey],
              })
              .returning({ id: financeEconomicEvents.id });
            if (!event)
              throw new AppError("internal_error", "The Finance event could not be prepared.");
            await tx
              .insert(financeEventTransactions)
              .values({
                economicEventId: event.id,
                transactionId: transaction.id,
                userId: input.userId,
              })
              .onConflictDoNothing();
            [eventLink] = await tx
              .select({ economicEventId: financeEventTransactions.economicEventId })
              .from(financeEventTransactions)
              .innerJoin(
                financeEconomicEvents,
                and(
                  eq(financeEconomicEvents.id, financeEventTransactions.economicEventId),
                  eq(financeEconomicEvents.userId, financeEventTransactions.userId),
                ),
              )
              .where(
                and(
                  eq(financeEventTransactions.userId, input.userId),
                  eq(financeEconomicEvents.userId, input.userId),
                  eq(financeEventTransactions.transactionId, transaction.id),
                ),
              )
              .limit(1);
          }
          if (!eventLink)
            throw new AppError("internal_error", "The Finance event link could not be prepared.");
          const why =
            typeof payload.why === "string"
              ? payload.why.slice(0, 1_000)
              : "This transaction needs user evidence before Finance maintenance can continue.";
          const prompt =
            typeof payload.prompt === "string"
              ? payload.prompt.slice(0, 1_000)
              : "How should this transaction be handled?";
          const stableKey = `${eventLink.economicEventId}:${reason}`;
          const [canonical] = await tx
            .select()
            .from(financeReviewCases)
            .where(
              and(
                eq(financeReviewCases.userId, input.userId),
                eq(financeReviewCases.stableKey, stableKey),
                inArray(financeReviewCases.status, ["open", "deferred"]),
              ),
            )
            .for("update")
            .limit(1);
          const evidence = {
            candidateId: candidate.id,
            candidateItemId: item.id,
            candidateRevision: input.candidateRevision,
            choices: Array.isArray(payload.choices) ? payload.choices : [],
            ...(clarification ? { clarification } : {}),
            maintenanceRunId: input.runId,
            merchant: transaction.merchant,
            prompt,
            sourceRefs,
            why,
          };
          const mergedEvidence = {
            ...(legacy?.evidence ?? {}),
            ...(canonical?.evidence ?? {}),
            ...evidence,
            ...(clarification ? { clarification } : {}),
          };
          if (legacy && legacy.id !== canonical?.id) {
            if (canonical) {
              await tx
                .update(financeReviewCases)
                .set({
                  resolution: {
                    rationale: "Consolidated into the canonical Finance Inbox case.",
                    type: "dismiss",
                  },
                  resolvedAt: now(),
                  status: "resolved",
                  updatedAt: now(),
                })
                .where(eq(financeReviewCases.id, legacy.id));
            } else {
              await tx
                .update(financeReviewCases)
                .set({
                  economicEventId: eventLink.economicEventId,
                  evidence: mergedEvidence,
                  impactAmount: Math.abs(transaction.amount),
                  lastSeenAt: now(),
                  reasonCode: reason,
                  stableKey,
                  updatedAt: now(),
                })
                .where(eq(financeReviewCases.id, legacy.id));
            }
          }
          const projectedReview = await inbox.upsertFinanceReview(
            {
              economicEventId: eventLink.economicEventId,
              evidence: mergedEvidence,
              impactAmount: Math.abs(transaction.amount) / 100,
              reason,
              transactionId: transaction.id,
              userId: input.userId,
            },
            tx,
          );
          const newlyIssued = await issueMaintenanceReviewQuestion(
            tx,
            input.userId,
            projectedReview.id,
          );
          if (newlyIssued)
            await mirrorNewMaintenanceReviewQuestion(tx, {
              userId: input.userId,
              runId: input.runId,
              candidateId: candidate.id,
              candidateItemId: item.id,
              candidateRevision: input.candidateRevision,
              review: newlyIssued.review,
              request: newlyIssued.request,
              requestId: input.context.requestId,
            });
          activeReviewIds.add(projectedReview.id);
        }
        if (input.context.financeExecution && input.context.maintenanceClaim)
          await assertFinanceDerivedCompletionClaim(tx, input.userId, input.runId, {
            claimId: input.context.maintenanceClaim.claimId,
            financeExecution: input.context.financeExecution,
          });
        const created = await newlyAskedQuestions(tx, input.userId, input.runId, [
          ...activeReviewIds,
        ]);
        const reused = activeReviewIds.size - created;
        return {
          created,
          ...(deferred ? { deferred } : {}),
          ...(reused ? { reused } : {}),
          total: activeReviewIds.size,
        };
      });
    },
  };
}

export type FinanceCandidateQuestions = ReturnType<typeof createFinanceCandidateQuestions>;
