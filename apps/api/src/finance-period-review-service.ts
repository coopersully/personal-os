import {
  type Database,
  financeAgentActionReviews,
  financeBudgetAllocations,
  financeLedgerChallengeFindings,
  financeLedgerChallenges,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financePeriodReviews,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type FinancePeriodReview,
  type FinancePositionEvidenceCheckpoint,
  type FinanceStatus,
  finalDayOfMonth,
  financeCandidateLedgerProjectionSchema,
  financeLedgerChallengeChecks,
  financePeriodReviewSchema,
  financePositionEvidenceCheckpointSchema,
  type MaintenanceScope,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { AppError } from "./errors.js";
import { selectApplicableBudgetVersion } from "./finance/applicable-budget.js";
import { budgetPlanningDate } from "./finance/budget-plan-projection.js";
import {
  assertFinanceDerivedCompletionClaim,
  type FinanceDerivedCompletionClaim,
} from "./finance/execution-claim-fence.js";
import { guardFinanceExecutionTransaction } from "./finance/execution-owner-guard.js";
import { createFinancePositionService } from "./finance/position-service.js";
import {
  inRecognitionPeriod,
  netPostedSpendCents,
  type RecognitionInput,
} from "./finance/recognition.js";
import type { createFinanceService } from "./finance-service.js";

type StatusReader = {
  getFinanceStatus: (
    userId: string,
    scope: MaintenanceScope,
    executor?: Parameters<Parameters<Database["transaction"]>[0]>[0],
  ) => Promise<FinanceStatus>;
};
type Options = {
  db: Database;
  finances: Pick<ReturnType<typeof createFinanceService>, "maintenanceCandidateSnapshot">;
  status: StatusReader;
};

function isSerializationFailure(error: unknown): boolean {
  let current = error;
  while (typeof current === "object" && current !== null) {
    if ("code" in current && (current as { code?: unknown }).code === "40001") return true;
    current = "cause" in current ? (current as { cause?: unknown }).cause : undefined;
  }
  return false;
}

async function retrySerializationFailure<Result>(
  db: Database,
  operation: (executor: Parameters<Parameters<Database["transaction"]>[0]>[0]) => Promise<Result>,
  maxAttempts: number,
): Promise<Result> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      return await db.transaction(operation, { isolationLevel: "repeatable read" });
    } catch (error) {
      if (!isSerializationFailure(error) || attempt === maxAttempts - 1) throw error;
    }
  }
  throw new Error("Unreachable serialization retry state.");
}

function periodFor(scope: MaintenanceScope, positionEvidence: FinancePositionEvidenceCheckpoint) {
  const period = {
    end: positionEvidence.scope.through,
    start: positionEvidence.scope.from,
  };
  if (scope.type === "window") {
    if (period.start !== scope.start || period.end !== scope.end)
      throw new AppError(
        "conflict",
        "Canonical Finance position evidence does not match the maintenance period.",
      );
    return period;
  }
  if (scope.type === "target") return period;
  const month = period.start.slice(0, 7);
  const start = `${month}-01`;
  if (period.start !== start || period.end !== finalDayOfMonth(month))
    throw new AppError(
      "conflict",
      "Canonical Finance position evidence does not identify one complete month.",
    );
  return period;
}

function serialize(row: typeof financePeriodReviews.$inferSelect): FinancePeriodReview {
  return financePeriodReviewSchema.parse({
    ...(row.report as Record<string, unknown>),
    createdAt: row.createdAt.toISOString(),
    cutoff: row.cutoff.toISOString(),
    id: row.id,
    period: { end: row.periodEnd, start: row.periodStart },
    runId: row.runId,
    sourceIds: row.sourceIds,
    status: row.status,
    userId: row.userId,
  });
}

/** Immutable review of committed work or a fully challenged turn awaiting user answers. */
export function createFinancePeriodReviewService({ db, finances, status }: Options) {
  return {
    async createForRun(
      userId: string,
      runId: string,
      positionEvidence: FinancePositionEvidenceCheckpoint,
      completionClaim?: FinanceDerivedCompletionClaim,
    ): Promise<FinancePeriodReview> {
      const canonicalPosition = financePositionEvidenceCheckpointSchema.parse(positionEvidence);
      return retrySerializationFailure(
        db,
        async (tx) => {
          if (completionClaim) {
            await guardFinanceExecutionTransaction(tx, userId, { runIds: [runId] });
            await assertFinanceDerivedCompletionClaim(tx, userId, runId, completionClaim);
          }
          const [run] = await tx
            .select()
            .from(workspaceMaintenanceRuns)
            .where(
              and(
                eq(workspaceMaintenanceRuns.id, runId),
                eq(workspaceMaintenanceRuns.userId, userId),
              ),
            )
            .for("update")
            .limit(1);
          if (!run) throw new AppError("not_found", "The Finance maintenance run was not found.");
          const [existing] = await tx
            .select()
            .from(financePeriodReviews)
            .where(
              and(eq(financePeriodReviews.runId, runId), eq(financePeriodReviews.userId, userId)),
            )
            .limit(1);
          if (existing) return serialize(existing);
          const period = periodFor(run.scope, canonicalPosition);
          const observed = await status.getFinanceStatus(
            userId,
            { type: "window", start: period.start, end: period.end },
            tx,
          );
          if (
            observed.freshness.state !== "current" ||
            observed.freshness.blockers.length > 0 ||
            observed.details.rulebookVersion !== run.rulebookVersion
          )
            throw new AppError(
              "conflict",
              "Finance verification is not current enough to publish.",
            );
          if (
            run.scope.type === "all_outstanding" &&
            observed.details.budget.month !== period.start.slice(0, 7)
          )
            throw new AppError(
              "invalid_request",
              "Canonical Finance position evidence no longer matches the current review period.",
            );
          const [candidate] = await tx
            .select()
            .from(financeMaintenanceCandidates)
            .where(
              and(
                eq(financeMaintenanceCandidates.runId, runId),
                eq(financeMaintenanceCandidates.userId, userId),
                inArray(financeMaintenanceCandidates.state, ["committed", "challenged"]),
              ),
            )
            .limit(1);
          if (!candidate)
            throw new AppError(
              "conflict",
              "A committed or fully challenged Finance candidate is required.",
            );
          const [challenge] = await tx
            .select()
            .from(financeLedgerChallenges)
            .where(
              and(
                eq(financeLedgerChallenges.runId, runId),
                eq(financeLedgerChallenges.userId, userId),
                eq(financeLedgerChallenges.candidateId, candidate.id),
                eq(financeLedgerChallenges.state, "resolved"),
              ),
            )
            .limit(1);
          if (!challenge || challenge.candidateRevision !== candidate.revision)
            throw new AppError("conflict", "A resolved ledger challenge is required.");
          const items = await tx
            .select()
            .from(financeMaintenanceCandidateItems)
            .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id))
            .orderBy(asc(financeMaintenanceCandidateItems.ordinal));
          const questionReview = candidate.state !== "committed";
          const coverage = challenge.coverage as {
            checked?: string[];
            reviewedItemIds?: string[];
          };
          if (
            questionReview &&
            (!items.some((item) => item.disposition === "question") ||
              !challenge.submittedAt ||
              !challenge.submittingAgentId ||
              !financeLedgerChallengeChecks.every((check) => coverage.checked?.includes(check)) ||
              !items.every((item) => coverage.reviewedItemIds?.includes(item.id)))
          )
            throw new AppError(
              "conflict",
              "Complete question candidate challenge coverage is required.",
            );
          const findings = await tx
            .select()
            .from(financeLedgerChallengeFindings)
            .where(eq(financeLedgerChallengeFindings.challengeId, challenge.id));
          // Revalidate after commitment, in the same repeatable read used for
          // publication. The maintenance worker's preflight happened outside it.
          const cutoff = new Date(observed.asOf);
          const [owner] = await tx
            .select({ timezone: users.planningTimezone })
            .from(users)
            .where(eq(users.id, userId));
          if (!owner) throw new AppError("not_found", "The Finance owner was not found.");
          const today = budgetPlanningDate(cutoff, owner.timezone);
          const through = today < period.end ? today : period.end;
          if (through < period.start)
            throw new AppError("conflict", "This review period has not started.");
          const captured: { input?: RecognitionInput } = {};
          const { position, activity } = await createFinancePositionService({
            db,
            now: () => cutoff,
          }).readSnapshot(userId, canonicalPosition.scope, tx, undefined, (input) => {
            captured.input = input;
          });
          if (position.revision !== canonicalPosition.revision || !captured.input)
            throw new AppError(
              "conflict",
              "The Finance position changed before publication. Verify this period again.",
            );
          const verifiedInput = captured.input;
          const transactions = verifiedInput.transactions.filter((row) =>
            inRecognitionPeriod(row, verifiedInput.period),
          );
          const transactionIds = new Set(transactions.map((row) => row.id));
          const allocations = captured.input.allocations.filter((row) =>
            transactionIds.has(row.transactionId),
          );
          const activeByTransaction = new Map<string, number>();
          for (const allocation of allocations) {
            if (allocation.state !== "active") continue;
            activeByTransaction.set(
              allocation.transactionId,
              (activeByTransaction.get(allocation.transactionId) ?? 0) + allocation.amount,
            );
          }
          for (const transaction of transactions) {
            const total = activeByTransaction.get(transaction.id);
            if (total !== undefined && total !== transaction.amount)
              throw new AppError("conflict", "A Finance allocation total is inconsistent.");
          }
          const allocationIds = new Set(allocations.map((row) => row.id));
          const reimbursements = captured.input.reimbursements.filter((row) =>
            allocationIds.has(row.allocationId),
          );
          if (reimbursements.some((row) => row.receivedAmount > row.expectedAmount))
            throw new AppError("conflict", "A reimbursement exceeds its expected amount.");
          const reviews = await tx
            .select()
            .from(financeAgentActionReviews)
            .where(eq(financeAgentActionReviews.maintenanceRunId, runId));
          const actualSnapshot = questionReview
            ? await finances.maintenanceCandidateSnapshot(
                userId,
                run.scope,
                items,
                candidate.discoveryRevision,
                tx,
                captured.input,
              )
            : null;
          if (
            actualSnapshot &&
            (actualSnapshot.revision !== candidate.revision ||
              actualSnapshot.revision !== challenge.candidateRevision)
          )
            throw new AppError(
              "conflict",
              "The challenged Finance candidate no longer matches current ledger evidence.",
            );
          financeCandidateLedgerProjectionSchema.parse(
            actualSnapshot?.projection ?? candidate.projection,
          );
          const hasActivitySource = captured.input.accounts.some(
            (account) =>
              canonicalPosition.scope.accountIds.includes(account.id) &&
              account.currencyCode === "USD",
          );
          const qualified =
            !hasActivitySource ||
            position.postedSpend.quality !== "verified" ||
            activity.qualifications.length > 0;
          const proposal = hasActivitySource ? actualSnapshot?.proposedPeriod : undefined;
          const income = hasActivitySource ? activity.observedIncomeCents / 100 : null;
          const personalCents = netPostedSpendCents(activity);
          const personal = hasActivitySource ? personalCents / 100 : null;
          const month = period.start.slice(0, 7);
          const approved =
            period.start === `${month}-01` && period.end === finalDayOfMonth(month)
              ? await selectApplicableBudgetVersion(tx, userId, month)
              : undefined;
          const limits = approved
            ? await tx
                .select({ amount: financeBudgetAllocations.amount })
                .from(financeBudgetAllocations)
                .where(
                  and(
                    eq(financeBudgetAllocations.userId, userId),
                    eq(financeBudgetAllocations.budgetVersionId, approved.id),
                    eq(financeBudgetAllocations.kind, "spending"),
                  ),
                )
            : [];
          const [previous] = await tx
            .select({ id: financePeriodReviews.id })
            .from(financePeriodReviews)
            .where(
              and(
                eq(financePeriodReviews.userId, userId),
                eq(financePeriodReviews.periodStart, period.start),
                eq(financePeriodReviews.periodEnd, period.end),
                sql`${financePeriodReviews.report} #> '{position,evidence,scope,accountIds}' = ${JSON.stringify(canonicalPosition.scope.accountIds)}::jsonb`,
              ),
            )
            .orderBy(desc(financePeriodReviews.createdAt), desc(financePeriodReviews.id))
            .limit(1);
          const questions =
            items.filter((item) => item.disposition === "question").length +
            observed.details.questions.length;
          const report = {
            basis: {
              through,
              currency: "USD",
              timezone: owner.timezone,
              sourceCutoff: observed.details.evidence.cutoff,
              qualified,
              supersedesReviewId: previous?.id ?? null,
            },
            ...(proposal
              ? {
                  proposed: {
                    personal: proposal.personalCents / 100,
                    personalDelta: (proposal.personalCents - personalCents) / 100,
                    gross: proposal.grossCents / 100,
                    income: proposal.incomeCents / 100,
                  },
                }
              : {}),
            challenge: {
              checked: (challenge.coverage as { checked?: string[] }).checked ?? [],
              findings: findings.length,
              observations: findings.filter((finding) => finding.kind === "observation").length,
            },
            closeReadiness:
              questionReview || qualified
                ? { ...observed.details.closeReadiness, ready: false }
                : observed.details.closeReadiness,
            goalsAndDebt: {
              activeGoals: today === through ? observed.details.activeGoals.length : null,
              debt: null,
              netWorth: null,
            },
            income,
            monitoring: {
              href: "/finances/reviews",
              responsibility:
                "nohmi will monitor new ledger activity and surface evidence gaps instead of guessing.",
            },
            position: {
              // A checkpoint carries revisions and quality, not boundary balances.
              cashLowPoint: null,
              closing: null,
              evidence: canonicalPosition,
              opening: null,
            },
            recommendations: [
              {
                assumptions: [
                  `Posted USD activity through ${through} in ${owner.timezone}. Opening, closing and low balances require dated balance evidence.`,
                  ...(qualified
                    ? [
                        "Some activity or coverage is unverified. These are provisional observed totals.",
                      ]
                    : []),
                  ...(questionReview
                    ? [
                        "The candidate has not committed. Totals reflect the current ledger; prepared changes remain unapplied.",
                      ]
                    : []),
                ],
                disposition: questionReview
                  ? "needs_input"
                  : observed.details.closeReadiness.ready && !qualified
                    ? "ready"
                    : "monitor",
                evidence: [
                  `${observed.details.closeReadiness.uncategorized} uncategorized transactions`,
                  `${observed.details.reimbursements.outstanding} outstanding reimbursements`,
                  ...(questionReview
                    ? [
                        `Candidate revision: ${candidate.revision}`,
                        `Challenge candidate revision: ${challenge.candidateRevision}`,
                        `Source revision: ${actualSnapshot?.sourceRevision}`,
                        `Discovery revision: ${candidate.discoveryRevision ?? "unavailable"}`,
                        `${items.filter((item) => item.disposition === "prepared").length} prepared actions remain unapplied`,
                      ]
                    : []),
                ],
                recommendation: questionReview
                  ? "Answer the remaining Finance questions before the candidate can commit or the period can be considered maintained."
                  : observed.details.closeReadiness.ready && !qualified
                    ? "Keep the current plan and review new exceptions as they arrive."
                    : "Resolve the remaining ledger exceptions before treating the period as closed.",
                tradeoffs: ["Waiting for evidence preserves ledger accuracy."],
              },
            ],
            reimbursements: observed.details.reimbursements,
            spending: {
              budgetVariance:
                approved && !qualified
                  ? (personalCents - limits.reduce((sum, row) => sum + row.amount, 0)) / 100
                  : null,
              gross: hasActivitySource ? activity.grossPostedExpenseCents / 100 : null,
              personal,
              savings: qualified ? null : (activity.observedIncomeCents - personalCents) / 100,
            },
            work: {
              approvals: reviews.filter((review) => review.status === "applied").length,
              exceptions: observed.details.closeReadiness.unansweredExceptions,
              questions,
              rulesAndActions: items.filter((item) => item.disposition === "committed").length,
            },
          };
          const sourceIds = [
            candidate.id,
            challenge.id,
            ...items.map((item) => item.id),
            ...findings.map((finding) => finding.id),
          ];
          const reviewStatus = questions > 0 ? "completed_with_questions" : "completed";
          if (completionClaim)
            await assertFinanceDerivedCompletionClaim(tx, userId, runId, completionClaim);
          const [created] = await tx
            .insert(financePeriodReviews)
            .values({
              cutoff,
              periodEnd: period.end,
              periodStart: period.start,
              report,
              runId,
              sourceIds,
              status: reviewStatus,
              userId,
            })
            .onConflictDoNothing()
            .returning();
          if (created) return serialize(created);
          const [replayed] = await tx
            .select()
            .from(financePeriodReviews)
            .where(
              and(eq(financePeriodReviews.runId, runId), eq(financePeriodReviews.userId, userId)),
            )
            .limit(1);
          if (!replayed) throw new Error("The Finance period review could not be published.");
          return serialize(replayed);
        },
        3,
      );
    },

    async getOwned(userId: string, reviewId: string) {
      const [row] = await db
        .select()
        .from(financePeriodReviews)
        .where(and(eq(financePeriodReviews.id, reviewId), eq(financePeriodReviews.userId, userId)))
        .limit(1);
      if (!row) throw new AppError("not_found", "The Finance period review was not found.");
      return serialize(row);
    },

    async getLatest(userId: string) {
      const [row] = await db
        .select()
        .from(financePeriodReviews)
        .where(eq(financePeriodReviews.userId, userId))
        .orderBy(desc(financePeriodReviews.createdAt), desc(financePeriodReviews.id))
        .limit(1);
      return row ? serialize(row) : null;
    },
  };
}

export type FinancePeriodReviewService = ReturnType<typeof createFinancePeriodReviewService>;
