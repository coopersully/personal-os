import {
  type Database,
  financeAccounts,
  financeCategories,
  financeContextualAnswers,
  financeContextualQuestions,
  financeEventTransactions,
  financeReviewActionRequests,
  financeReviewAnswers,
  financeReviewArchives,
  financeReviewCases,
  financeTransactionRevisions,
  financeTransactions,
} from "@personal-os/database";
import {
  type AnswerFinanceReviewInput,
  type FinanceChange,
  type FinanceInboxCase,
  type FinanceReviewHistoryItem,
  type FinanceReviewHistorySummary,
  type FinanceReviewReason,
  type FinanceToolResult,
  financeReviewHistoryQuerySchema,
  financialProfileChangesSchema,
  type UndoFinanceReviewAnswerInput,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { decimalToCents } from "./amounts.js";
import { executeFinanceIdempotently, type FinanceMutationContext } from "./context.js";
import {
  answerUndo,
  captureCategoryRestore,
  newClassificationDecisions,
  undoableAnswer,
  undoFinanceReviewAnswer,
} from "./inbox-answer-undo.js";
import { classifyOwnedTransaction } from "./ledger-allocations.js";
import {
  linkLedgerTransactions,
  provenance,
  settleLinkedTransferReviews,
} from "./ledger-relationships.js";
import {
  financeMaintenanceLineage,
  lockFinanceMaintenanceLineage,
  supersedeFinanceMaintenanceLineage,
} from "./maintenance-rebuild.js";
import { normalizedMerchant } from "./merchant-identity.js";
import { financeQuestionLimit, merchantQuestions, pendingQuestions } from "./question-limit.js";
import {
  finishMaintenanceReviewFromApp,
  recordMaintenanceReviewAppAnswer,
} from "./review-action-service.js";
import { financeReviewPrompt } from "./review-prompt.js";

export { financeReviewPrompt } from "./review-prompt.js";

import { suggestReviewCategories } from "./category-suggestion.js";
import { withFinanceInboxPresentation } from "./presentation-service.js";
import { appendFinanceProfile } from "./profile-writer.js";
import {
  lockFinanceTransactionRevision,
  nextFinanceTransactionRevision,
} from "./transaction-revision-lock.js";

type Options = { db: Database; now: () => Date };
type FinanceExecutor = Pick<Database, "insert" | "query" | "select" | "update">;
type ReviewFinding = {
  economicEventId: string;
  evidence: Record<string, unknown>;
  impactAmount: number;
  proposedResolution?: Record<string, unknown> | null;
  reason: FinanceReviewReason;
  transactionId: string;
  userId: string;
};

function fromCents(amount: number): number {
  return amount / 100;
}

function caseValue(row: typeof financeReviewCases.$inferSelect): FinanceInboxCase {
  if (!row.economicEventId)
    throw new AppError("internal_error", "A Finance Inbox case lost its event.");
  return {
    revision: row.contextualRevision.toString(),
    transactionId: row.transactionId,
    prompt: prompt(row),
    economicEventId: row.economicEventId,
    evidence: row.evidence,
    firstSeenAt: row.firstSeenAt.toISOString(),
    id: row.id,
    impactAmount: fromCents(row.impactAmount),
    lastSeenAt: row.lastSeenAt.toISOString(),
    proposedResolution: row.proposedResolution,
    reason: row.reasonCode,
    reopenedFromId: row.reopenedFromId,
    resolution: row.resolution,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    stableKey: row.stableKey,
    status: row.status,
  };
}

function archivedReviewRow(
  snapshot: Record<string, unknown>,
): typeof financeReviewCases.$inferSelect {
  const row = Object.fromEntries(
    Object.entries(snapshot).map(([key, value]) => [
      key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      value,
    ]),
  );
  row.impactAmount = snapshot.impact_amount_cents;
  for (const key of ["firstSeenAt", "lastSeenAt", "resolvedAt", "createdAt", "updatedAt"])
    if (typeof row[key] === "string") row[key] = new Date(row[key] as string);
  row.contextualRevision = BigInt(String(snapshot.contextual_revision));
  return row as typeof financeReviewCases.$inferSelect;
}

function archivedReviewContext(
  context: Record<string, unknown>,
): NonNullable<FinanceInboxCase["context"]> {
  // The first published 0105 archive recorded transactionDate but did not
  // record institution. Keep that immutable evidence readable after 0109.
  const date = context.date ?? context.transactionDate;
  if (typeof date !== "string")
    throw new AppError("internal_error", "A retained Finance review lost its date.");
  const current = { ...context };
  delete current.transactionDate;
  return {
    ...current,
    date,
    institution: typeof context.institution === "string" ? context.institution : "",
  } as NonNullable<FinanceInboxCase["context"]>;
}

function historyValue(
  row: typeof financeReviewCases.$inferSelect,
  context?: NonNullable<FinanceInboxCase["context"]>,
): FinanceReviewHistoryItem {
  return {
    ...(context ? { context } : {}),
    revision: row.contextualRevision.toString(),
    economicEventId: row.economicEventId,
    evidence: row.evidence,
    firstSeenAt: row.firstSeenAt.toISOString(),
    id: row.id,
    impactAmount: fromCents(row.impactAmount),
    lastSeenAt: row.lastSeenAt.toISOString(),
    prompt: prompt(row),
    proposedResolution: row.proposedResolution,
    reason: row.reasonCode,
    reopenedFromId: row.reopenedFromId,
    resolution: row.resolution,
    resolutionProvenance: row.resolutionProvenance,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    stableKey: row.stableKey,
    status: row.status,
    transactionId: row.transactionId,
  };
}

function historySummary(
  row: Pick<
    typeof financeReviewCases.$inferSelect,
    "firstSeenAt" | "id" | "reasonCode" | "resolvedAt" | "status" | "transactionId"
  >,
  context?: NonNullable<FinanceInboxCase["context"]>,
): FinanceReviewHistorySummary {
  return {
    ...(context ? { context } : {}),
    firstSeenAt: row.firstSeenAt.toISOString(),
    id: row.id,
    reason: row.reasonCode,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    status: row.status,
    transactionId: row.transactionId,
  };
}

function prompt(row: typeof financeReviewCases.$inferSelect): string {
  return financeReviewPrompt(row.reasonCode, row.evidence);
}

function inboxResult(
  rows: Array<typeof financeReviewCases.$inferSelect>,
  headline: string,
  changes: FinanceChange[] = [],
  contexts: Map<string, NonNullable<FinanceInboxCase["context"]>> = new Map(),
  total = rows.length,
): FinanceToolResult<FinanceInboxCase[]> {
  const first = rows.find(
    (row) => row.resolution?.type !== "clarify" && typeof row.evidence.clarification !== "string",
  );
  return withFinanceInboxPresentation({
    changes,
    communication: {
      headline,
      ...(first
        ? { nextQuestion: { answerType: "text", id: first.id, prompt: prompt(first) } }
        : {}),
      optionalDetails: [],
      requiredDisclosures: [],
    },
    data: rows.map((row) => ({ ...caseValue(row), context: contexts.get(row.transactionId) })),
    outcome: first ? "user_input_required" : total ? "work_remaining" : "completed",
    remainingWork: { categories: total ? ["finance_inbox"] : [], count: total },
    schemaVersion: 1,
  });
}

export function createInboxService({ db, now }: Options) {
  async function activeRows(userId: string, executor: Pick<Database, "select"> = db) {
    const pending = await pendingQuestions(executor, userId);
    const rows = await executor
      .select({ review: financeReviewCases, merchant: financeTransactions.merchant })
      .from(financeReviewCases)
      .innerJoin(
        financeTransactions,
        and(
          eq(financeTransactions.id, financeReviewCases.transactionId),
          eq(financeTransactions.userId, userId),
        ),
      )
      .where(
        and(
          eq(financeReviewCases.userId, userId),
          inArray(financeReviewCases.status, ["open", "deferred"]),
          isNotNull(financeReviewCases.economicEventId),
        ),
      )
      .orderBy(
        desc(financeReviewCases.impactAmount),
        asc(financeReviewCases.firstSeenAt),
        asc(financeReviewCases.id),
      );
    const merchants = new Map(rows.map((row) => [row.review.id, row.merchant]));
    const active = rows.map((row) => row.review);
    const waiting = (row: typeof financeReviewCases.$inferSelect) =>
      row.resolution?.type === "clarify" || typeof row.evidence.clarification === "string";
    const asking = active.filter((row) => !waiting(row));
    const suggested = await suggestReviewCategories(executor, userId, asking);
    const merchant = (row: (typeof active)[number]) => merchants.get(row.id) ?? "";
    const answerable = (row: (typeof active)[number]) =>
      !!row.proposedResolution || suggested.has(row.id);
    // One yes or no comes before a question that still needs words.
    const slots = financeQuestionLimit - pending.length;
    const first = merchantQuestions(asking.filter(answerable), merchant, slots);
    const shops = new Set(first.map((row) => normalizedMerchant(merchant(row)) || row.id));
    const rest = merchantQuestions(
      asking.filter(
        (row) => !answerable(row) && !shops.has(normalizedMerchant(merchant(row)) || row.id),
      ),
      merchant,
      slots - first.length,
    );
    const visible = [...first, ...rest].map((row) => ({
      ...row,
      proposedResolution: row.proposedResolution ?? suggested.get(row.id) ?? null,
    }));
    return { visible: [...visible, ...active.filter(waiting)], total: active.length };
  }

  async function transactionContexts(
    userId: string,
    rows: Array<{ transactionId: string }>,
    executor: FinanceExecutor,
  ) {
    if (!rows.length) return new Map<string, NonNullable<FinanceInboxCase["context"]>>();
    const records = await executor
      .select({
        id: financeTransactions.id,
        revision: financeTransactions.contextualRevision,
        accountId: financeAccounts.id,
        accountName: financeAccounts.name,
        institution: financeAccounts.institution,
        merchant: financeTransactions.merchant,
        date: financeTransactions.transactionDate,
        amount: financeTransactions.amount,
        currencyCode: financeTransactions.currencyCode,
        direction: financeTransactions.direction,
        pending: financeTransactions.pending,
      })
      .from(financeTransactions)
      .innerJoin(
        financeAccounts,
        and(
          eq(financeAccounts.id, financeTransactions.accountId),
          eq(financeAccounts.userId, userId),
        ),
      )
      .where(
        and(
          eq(financeTransactions.userId, userId),
          inArray(
            financeTransactions.id,
            rows.map((row) => row.transactionId),
          ),
        ),
      );
    return new Map(
      records.map(({ id, ...record }) => [
        id,
        { ...record, revision: record.revision.toString(), amount: fromCents(record.amount) },
      ]),
    );
  }

  return {
    async upsertFinanceReview(input: ReviewFinding, executor: FinanceExecutor = db) {
      const stableKey = `${input.economicEventId}:${input.reason}`;
      const existing = await executor.query.financeReviewCases.findFirst({
        where: and(
          eq(financeReviewCases.userId, input.userId),
          eq(financeReviewCases.stableKey, stableKey),
          inArray(financeReviewCases.status, ["open", "deferred"]),
        ),
      });
      if (existing) {
        const [updated] = await executor
          .update(financeReviewCases)
          .set({
            evidence: {
              ...input.evidence,
              ...(typeof existing.evidence.clarification === "string"
                ? { clarification: existing.evidence.clarification }
                : {}),
            },
            impactAmount: decimalToCents(input.impactAmount),
            lastSeenAt: now(),
            proposedResolution: input.proposedResolution ?? null,
            updatedAt: now(),
          })
          .where(eq(financeReviewCases.id, existing.id))
          .returning();
        if (!updated) throw new AppError("internal_error", "The Finance review was not updated.");
        return caseValue(updated);
      }
      const create = async (tx: FinanceExecutor) => {
        const [row] = await tx
          .insert(financeReviewCases)
          .values({
            economicEventId: input.economicEventId,
            evidence: input.evidence,
            impactAmount: decimalToCents(input.impactAmount),
            proposedResolution: input.proposedResolution ?? null,
            reasonCode: input.reason,
            stableKey,
            transactionId: input.transactionId,
            userId: input.userId,
          })
          .onConflictDoNothing()
          .returning();
        if (row) {
          await tx
            .insert(financeEventTransactions)
            .values({
              economicEventId: input.economicEventId,
              transactionId: input.transactionId,
              userId: input.userId,
            })
            .onConflictDoNothing();
          return row;
        }
        const concurrent = await tx.query.financeReviewCases.findFirst({
          where: and(
            eq(financeReviewCases.userId, input.userId),
            eq(financeReviewCases.stableKey, stableKey),
            inArray(financeReviewCases.status, ["open", "deferred"]),
          ),
        });
        if (!concurrent)
          throw new AppError("internal_error", "The Finance review was not created.");
        return concurrent;
      };
      const created = executor === db ? await db.transaction(create) : await create(executor);
      return caseValue(created);
    },

    async getFinanceInbox(userId: string, executor: FinanceExecutor = db) {
      const { visible: rows, total } = await activeRows(userId, executor);
      return inboxResult(
        rows,
        total === 0
          ? "Your Finance Inbox is clear."
          : total === 1
            ? "1 transaction needs review."
            : `${total} transactions need review.`,
        [],
        await transactionContexts(userId, rows, executor),
        total,
      );
    },

    async listFinanceReviewHistory(userId: string, rawQuery: unknown) {
      const query = financeReviewHistoryQuerySchema.parse(rawQuery);
      return db.transaction(
        async (tx) => {
          // Resolve the owned anchor before scanning either history source. Text preserves
          // PostgreSQL microseconds that a JavaScript Date would truncate.
          const anchor = query.cursor
            ? await tx.execute<{ first_seen_at: string }>(sql`
            SELECT first_seen_at::text FROM finance_review_cases
            WHERE user_id=${userId}::uuid AND id=${query.cursor}::uuid
            UNION ALL
            SELECT first_seen_at::text FROM finance_review_archives
            WHERE user_id=${userId}::uuid AND id=${query.cursor}::uuid
            LIMIT 1
          `)
            : null;
          const anchorTimestamp = anchor?.rows[0]?.first_seen_at;
          if (query.cursor && !anchorTimestamp)
            throw new AppError("invalid_request", "Review history cursor is unavailable.");
          const cursorBound = query.cursor
            ? sql`(first_seen_at,id) < (${anchorTimestamp}::timestamptz,${query.cursor}::uuid)`
            : sql`true`;
          // Bound each indexed source before merging; neither branch needs to read
          // the owner's entire history to fill a page.
          const rows = await tx.execute<{
            id: string;
            snapshot: Record<string, unknown>;
            context: FinanceInboxCase["context"] | null;
            archived: boolean;
          }>(sql`
        SELECT id,snapshot,context,archived FROM (
          (SELECT id,first_seen_at,to_jsonb(r) AS snapshot,NULL::jsonb AS context,false AS archived
           FROM finance_review_cases r
           WHERE user_id=${userId}::uuid AND ${cursorBound}
           ORDER BY first_seen_at DESC,id DESC LIMIT ${query.limit + 1})
          UNION ALL
          (SELECT id,first_seen_at,snapshot,context,true AS archived
           FROM finance_review_archives
           WHERE user_id=${userId}::uuid AND ${cursorBound}
           ORDER BY first_seen_at DESC,id DESC LIMIT ${query.limit + 1})
        ) history
        ORDER BY first_seen_at DESC,id DESC LIMIT ${query.limit + 1}
      `);
          const page = rows.rows.slice(0, query.limit);
          const hydrated = page.map((entry) => ({
            ...entry,
            row: archivedReviewRow(entry.snapshot),
          }));
          const contexts = await transactionContexts(
            userId,
            hydrated.filter((e) => !e.archived).map((e) => e.row),
            tx,
          );
          return {
            items: hydrated.map((entry) => ({
              ...historySummary(
                entry.row,
                entry.archived && entry.context
                  ? archivedReviewContext(entry.context)
                  : (contexts.get(entry.row.transactionId) ?? undefined),
              ),
              archived: entry.archived,
            })),
            nextCursor: rows.rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
          };
        },
        { accessMode: "read only", isolationLevel: "repeatable read" },
      );
    },

    async getFinanceReviewHistoryItem(userId: string, id: string) {
      return db.transaction(
        async (tx) => {
          const [row] = await tx
            .select()
            .from(financeReviewCases)
            .where(and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.id, id)))
            .limit(1);
          const relatedAvailable = async (resolution: Record<string, unknown> | null) => {
            if (typeof resolution?.relatedTransactionId !== "string") return false;
            const [related] = await tx
              .select({ id: financeTransactions.id })
              .from(financeTransactions)
              .where(
                and(
                  eq(financeTransactions.userId, userId),
                  eq(financeTransactions.id, resolution.relatedTransactionId),
                ),
              )
              .limit(1);
            return Boolean(related);
          };
          if (row) {
            const contexts = await transactionContexts(userId, [row], tx);
            const questions = await tx
              .select({
                id: financeContextualQuestions.id,
                prompt: financeContextualQuestions.prompt,
                state: financeContextualQuestions.state,
              })
              .from(financeContextualQuestions)
              .where(
                and(
                  eq(financeContextualQuestions.userId, userId),
                  eq(financeContextualQuestions.reviewCaseId, id),
                ),
              )
              .orderBy(asc(financeContextualQuestions.id));
            const answers = questions.length
              ? await tx
                  .select({
                    id: financeContextualAnswers.id,
                    text: financeContextualAnswers.text,
                    sourceKind: financeContextualAnswers.sourceKind,
                    recordedAt: financeContextualAnswers.recordedAt,
                  })
                  .from(financeContextualAnswers)
                  .where(
                    and(
                      eq(financeContextualAnswers.userId, userId),
                      inArray(
                        financeContextualAnswers.questionId,
                        questions.map((question) => question.id),
                      ),
                    ),
                  )
                  .orderBy(
                    asc(financeContextualAnswers.recordedAt),
                    asc(financeContextualAnswers.id),
                  )
              : [];
            const requests = await tx
              .select()
              .from(financeReviewActionRequests)
              .where(
                and(
                  eq(financeReviewActionRequests.userId, userId),
                  eq(financeReviewActionRequests.reviewCaseId, id),
                ),
              )
              .orderBy(asc(financeReviewActionRequests.actionRevision));
            const canonicalAnswers = await tx
              .select({
                id: financeReviewAnswers.id,
                text: financeReviewAnswers.text,
                sourceKind: financeReviewAnswers.sourceKind,
                recordedAt: financeReviewAnswers.recordedAt,
              })
              .from(financeReviewAnswers)
              .where(
                and(
                  eq(financeReviewAnswers.userId, userId),
                  eq(financeReviewAnswers.reviewCaseId, id),
                ),
              )
              .orderBy(asc(financeReviewAnswers.recordedAt), asc(financeReviewAnswers.id));
            return {
              ...historyValue(row, contexts.get(row.transactionId)),
              archived: false,
              relatedTransactionAvailable: await relatedAvailable(row.resolution),
              retainedQuestions: [
                ...questions,
                ...requests.map((request) => ({
                  id: request.id,
                  prompt: request.prompt,
                  state: request.state,
                })),
              ],
              retainedAnswers: [...answers, ...canonicalAnswers]
                .sort(
                  (a, b) =>
                    a.recordedAt.getTime() - b.recordedAt.getTime() || a.id.localeCompare(b.id),
                )
                .map((answer) => ({
                  ...answer,
                  recordedAt: answer.recordedAt.toISOString(),
                })),
            };
          }
          const [archive] = await tx
            .select()
            .from(financeReviewArchives)
            .where(and(eq(financeReviewArchives.userId, userId), eq(financeReviewArchives.id, id)))
            .limit(1);
          if (!archive) throw new AppError("not_found", "Finance review not found.");
          const retained = archivedReviewRow(archive.snapshot);
          return {
            ...historyValue(retained, archivedReviewContext(archive.context)),
            archived: true,
            relatedTransactionAvailable: await relatedAvailable(retained.resolution),
            retainedQuestions: archive.questions.map((question) => ({
              id: String(question.id),
              prompt: String(question.prompt),
              state: String(question.state),
            })),
            retainedAnswers: archive.answers.map((answer) => ({
              id: String(answer.id),
              text: String(answer.text),
              sourceKind: String(answer.source_kind),
              recordedAt: new Date(String(answer.recorded_at)).toISOString(),
            })),
          };
        },
        { isolationLevel: "repeatable read" },
      );
    },

    async answerFinanceReview(
      caseId: string,
      input: AnswerFinanceReviewInput,
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          idempotencyKey: input.idempotencyKey,
          lockLedgerTopology: true,
          operation: "answer_finance_review",
          executionOwnerPlan: {
            hostSchedules: true,
            actorIds: context.actorType === "agent" ? [context.actorId] : [],
          },
          lockIdentities:
            input.resolution?.type === "update_profile"
              ? [`finance-profile:${context.userId}`]
              : [],
          payload: { caseId, ...input },
        },
        async (tx) => {
          const change = await (async () => {
            const [review] = await tx
              .select()
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.id, caseId),
                  eq(financeReviewCases.userId, context.userId),
                ),
              );
            if (!review) throw new AppError("not_found", "That Finance Inbox case was not found.");
            if (review.status === "resolved")
              throw new AppError("conflict", "That Finance Inbox case is already resolved.");
            if (
              input.expectedRevision &&
              input.expectedRevision !== review.contextualRevision.toString()
            )
              throw new AppError("conflict", "This proposal changed. Read the updated decision.");
            const maintenanceLineage = financeMaintenanceLineage(review.evidence);
            const maintenanceRun = maintenanceLineage
              ? await lockFinanceMaintenanceLineage(tx, context.userId, maintenanceLineage)
              : null;
            if (maintenanceLineage && maintenanceRun && input.resolution.type !== "clarify") {
              await supersedeFinanceMaintenanceLineage(
                tx,
                context.userId,
                maintenanceLineage,
                now(),
                review.id,
              );
            }
            if (input.expectedTransactionRevision) {
              await lockFinanceTransactionRevision(tx, review.transactionId);
              const [source] = await tx
                .select({ revision: financeTransactions.contextualRevision })
                .from(financeTransactions)
                .where(
                  and(
                    eq(financeTransactions.id, review.transactionId),
                    eq(financeTransactions.userId, context.userId),
                  ),
                )
                .for("update");
              if (source?.revision.toString() !== input.expectedTransactionRevision)
                throw new AppError(
                  "conflict",
                  "This transaction changed. Read the updated decision.",
                );
            }
            const [locked] = await tx
              .select({ revision: financeReviewCases.contextualRevision })
              .from(financeReviewCases)
              .where(
                and(
                  eq(financeReviewCases.id, review.id),
                  eq(financeReviewCases.userId, context.userId),
                ),
              )
              .for("update");
            if (!locked || locked.revision !== review.contextualRevision)
              throw new AppError("conflict", "This proposal changed. Read the updated decision.");
            const unchangedResolution = and(
              input.expectedRevision
                ? eq(financeReviewCases.contextualRevision, review.contextualRevision)
                : undefined,
              review.resolution === null
                ? isNull(financeReviewCases.resolution)
                : eq(financeReviewCases.resolution, review.resolution),
              review.resolutionProvenance === null
                ? isNull(financeReviewCases.resolutionProvenance)
                : eq(financeReviewCases.resolutionProvenance, review.resolutionProvenance),
            );
            if (input.resolution.type === "clarify") {
              const terminal = await finishMaintenanceReviewFromApp(tx, review, "consume");
              const [saved] = await tx
                .update(financeReviewCases)
                .set({
                  ...(terminal ? { humanAction: terminal } : {}),
                  resolution: { answer: input.answer, ...input.resolution },
                  resolutionProvenance: {
                    actorId: context.actorId,
                    actorType: context.actorType,
                    requestId: context.requestId,
                  },
                  lastSeenAt: now(),
                  updatedAt: now(),
                })
                .where(
                  and(
                    eq(financeReviewCases.id, review.id),
                    inArray(financeReviewCases.status, ["open", "deferred"]),
                    unchangedResolution,
                  ),
                )
                .returning({
                  id: financeReviewCases.id,
                  revision: financeReviewCases.contextualRevision,
                });
              if (!saved)
                throw new AppError("conflict", "That Finance Inbox case is already resolved.");
              if (terminal)
                await recordMaintenanceReviewAppAnswer(
                  tx,
                  review,
                  saved.revision,
                  terminal,
                  input.resolution.clarification,
                  context,
                  now(),
                );
              return null;
            }
            let ledgerUndo: Parameters<typeof answerUndo>[2] = null;
            if (
              input.resolution.type === "classify_transaction" ||
              input.resolution.type === "confirm_classification"
            ) {
              const category = await tx.query.financeCategories.findFirst({
                where: and(
                  eq(financeCategories.id, input.resolution.categoryId),
                  eq(financeCategories.userId, context.userId),
                ),
              });
              if (!category) throw new AppError("invalid_request", "That category was not found.");
              const targetTransaction = await tx.query.financeTransactions.findFirst({
                where: and(
                  eq(financeTransactions.id, review.transactionId),
                  eq(financeTransactions.userId, context.userId),
                ),
              });
              if (!targetTransaction)
                throw new AppError("not_found", "The reviewed transaction was not found.");
              const revisionVersion = await nextFinanceTransactionRevision(
                tx,
                targetTransaction.id,
              );
              const [transaction] = await tx
                .select()
                .from(financeTransactions)
                .where(
                  and(
                    eq(financeTransactions.id, targetTransaction.id),
                    eq(financeTransactions.userId, context.userId),
                  ),
                )
                .for("update");
              if (!transaction)
                throw new AppError("not_found", "The reviewed transaction was not found.");
              await tx.insert(financeTransactionRevisions).values({
                changes: { category: { after: category.name, before: transaction.category } },
                provenance: {
                  ...provenance(context, now()),
                  reviewId: review.id,
                  source: "inbox_answer",
                },
                transactionId: transaction.id,
                userId: context.userId,
                version: revisionVersion,
              });
              const { restore, knownDecisionIds } = await captureCategoryRestore(tx, transaction);
              await classifyOwnedTransaction(
                tx,
                transaction,
                category,
                context,
                { confidence: 1, rationale: input.answer },
                now,
              );
              ledgerUndo = {
                appliedCategory: category.name,
                appliedCategoryId: category.id,
                classificationDecisionIds: await newClassificationDecisions(
                  tx,
                  transaction,
                  knownDecisionIds,
                ),
                restore,
                revisionVersion,
              };
            } else if (input.resolution.type === "link_transactions") {
              if (!review.economicEventId)
                throw new AppError("invalid_request", "The review has no economic event.");
              await linkLedgerTransactions(
                tx,
                context,
                {
                  relationship: input.resolution.relationship,
                  rationale: input.answer,
                  transactionIds: [review.transactionId, input.resolution.relatedTransactionId],
                },
                now(),
                {
                  source: "reviewed",
                  eventId: review.economicEventId,
                  expectedEdits: input.expectedEdits,
                },
              );
            } else if (input.resolution.type === "update_profile") {
              await appendFinanceProfile(
                tx,
                { changes: financialProfileChangesSchema.parse(input.resolution.changes) },
                context,
                now(),
                {
                  evidence: { answer: input.answer, reviewId: review.id },
                },
              );
            }
            const terminal = await finishMaintenanceReviewFromApp(tx, review, "withdraw");
            // Maintenance-issued work and other ledger effects have no exact inverse.
            const undo =
              undoableAnswer(input.resolution) && !maintenanceLineage && !terminal
                ? answerUndo(review, now(), ledgerUndo)
                : null;
            const [resolved] = await tx
              .update(financeReviewCases)
              .set({
                resolution: { answer: input.answer, ...input.resolution },
                resolutionProvenance: {
                  actorId: context.actorId,
                  actorType: context.actorType,
                  requestId: context.requestId,
                  ...(undo ? { undo } : {}),
                },
                ...(terminal ? { humanAction: terminal } : {}),
                resolvedAt: now(),
                resolvedByActorId: context.actorId,
                resolvedByActorType: context.actorType,
                status: "resolved",
                updatedAt: now(),
              })
              .where(
                and(
                  eq(financeReviewCases.id, review.id),
                  inArray(financeReviewCases.status, ["open", "deferred"]),
                  unchangedResolution,
                ),
              )
              .returning({ id: financeReviewCases.id });
            if (!resolved)
              throw new AppError("conflict", "That Finance Inbox case is already resolved.");
            if (input.resolution.type === "link_transactions")
              await settleLinkedTransferReviews(
                tx,
                context.userId,
                [review.transactionId, input.resolution.relatedTransactionId],
                now(),
              );
            return {
              affectedEntityId: review.id,
              description: "Applied the answer and resolved the Finance Inbox case.",
              reversible: Boolean(undo),
              type: "finance_review_resolved",
            } satisfies FinanceChange;
          })();
          const { visible: rows, total } = await activeRows(context.userId, tx);
          return inboxResult(
            rows,
            change
              ? "I applied that answer."
              : "Your note is saved for the next maintenance pass. This item remains open.",
            change ? [change] : [],
            await transactionContexts(context.userId, rows, tx),
            total,
          );
        },
      );
    },

    /** Undoes one recent Finance Inbox answer; see undoFinanceReviewAnswer. */
    async undoFinanceReviewAnswer(
      caseId: string,
      input: UndoFinanceReviewAnswerInput,
      context: FinanceMutationContext,
    ) {
      return executeFinanceIdempotently(
        db,
        context,
        {
          // One undo per answered generation and actor: another actor's refusal never blocks it.
          idempotencyKey: `undo-inbox-answer:${caseId}:${input.expectedRevision}:${context.actorType}:${context.actorId}`,
          lockLedgerTopology: true,
          operation: "undo_finance_review_answer",
          executionOwnerPlan: {
            hostSchedules: true,
            actorIds: context.actorType === "agent" ? [context.actorId] : [],
          },
          payload: { caseId, ...input },
        },
        (tx) => undoFinanceReviewAnswer(tx, context, caseId, input.expectedRevision, now),
      );
    },
  };
}
