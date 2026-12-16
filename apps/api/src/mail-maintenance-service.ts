import type {
  MailMaintenanceDispatchResult,
  MailMaintenanceRequest,
  MailReview,
  MaintenanceRun,
  MaintenanceScope,
  MaintenanceVerification,
} from "@personal-os/domain";
import { AppError } from "./errors.js";
import { assessMail, type MailAssessment, type MailAssessmentSnapshot } from "./mail-assessment.js";
import type { createManagedMailHostService } from "./mail-host-service.js";
import { MAIL_PLAYBOOK } from "./mail-playbook.js";
import type { MailStewardshipService } from "./mail-stewardship-service.js";
import type { Principal } from "./types.js";
import type {
  WorkspaceMaintenanceService,
  WorkspaceMaintenanceStepRecord,
} from "./workspace-maintenance-service.js";

export const MAIL_MAINTENANCE_STEPS = [
  ["refresh_sources", "mail:refresh-sources:v1"],
  ["snapshot", "mail:snapshot:v1"],
  ["assess", "mail:assess:v1"],
  ["reconcile_ledger", "mail:reconcile-ledger:v1"],
  ["dispatch_approved_rules", "mail:dispatch-approved-rules:v1"],
  ["publish_review", "mail:publish-review:v1"],
  ["verify", "mail:verify:v1"],
] as const;

type RefreshSourcesResult = {
  enqueued: number;
  readiness: "current" | "pending" | "unavailable";
};
type DispatchRulesResult = {
  dispatched: number;
  failed?: number;
  pending?: number;
  reconcile?: number;
};
type Options = {
  beginHostRun?: ReturnType<typeof createManagedMailHostService>["beginRun"];
  refreshManagedMail?: (userId: string) => Promise<unknown>;
  dispatchApprovedRules: (userId: string, threadIds: string[]) => Promise<DispatchRulesResult>;
  now: () => Date;
  refreshSources: (userId: string, scope: MaintenanceScope) => Promise<RefreshSourcesResult>;
  stewardship: MailStewardshipService;
  workspace: WorkspaceMaintenanceService;
};
type SnapshotStepResult = { snapshot: MailAssessmentSnapshot };
type AssessmentStepResult = { assessment: MailAssessment };
type ReviewStepResult = {
  assessment: MailAssessment;
  review: MailReview;
};
type VerificationStepResult = {
  /** The pass read only the first 500 outstanding threads; later passes continue. */
  evidenceLimited?: boolean;
  ledgerFingerprint: string;
  reviewId: string;
  verification: MaintenanceVerification;
};

const maintenanceRulebookVersion = `mail-maintenance-v1:${MAIL_PLAYBOOK.version}`;
/** A run must sit unchanged this long before a sweep re-checks it, so re-blocking cannot thrash. */
const blockedRunIdleMilliseconds = 15 * 60_000;
/** A Mail snapshot is costly; parked runs are re-checked at most this often per process. */
const blockedSweepSpacingMilliseconds = 5 * 60_000;

function completedResult<T>(
  records: Map<string, WorkspaceMaintenanceStepRecord>,
  step: string,
): T | null {
  const record = records.get(step);
  return record?.status === "completed" ? (record.result as T) : null;
}

function safeError(error: unknown) {
  if (error instanceof AppError) {
    return {
      code: error.code,
      recoverable: error.code !== "invalid_request" && error.code !== "internal_error",
      safeMessage: error.message,
    };
  }
  return {
    code: "mail_maintenance_temporary_failure",
    recoverable: true,
    safeMessage: "Mail maintenance encountered a temporary internal failure.",
  };
}

function resultForRun(run: MaintenanceRun, fallbackSummary: string): MailMaintenanceDispatchResult {
  const settled = run.settledResult as {
    summary?: string;
    verification?: MaintenanceVerification | null;
  } | null;
  return {
    run,
    summary: settled?.summary ?? fallbackSummary,
    verification: settled?.verification ?? null,
  };
}

export function createMailMaintenanceService({
  beginHostRun,
  dispatchApprovedRules,
  refreshManagedMail,
  now,
  refreshSources,
  stewardship,
  workspace,
}: Options) {
  async function execute(
    runId: string,
    expectedUserId?: string,
  ): Promise<MailMaintenanceDispatchResult | null> {
    const claim = await workspace.claim(runId, "mail");
    if (!claim) {
      if (!expectedUserId) return null;
      const run = await workspace.getOwnedRun(expectedUserId, runId);
      return resultForRun(run, "Mail maintenance is already being handled.");
    }
    const { claimId } = claim;
    const userId = claim.run.userId;
    const scope = claim.run.scope;
    const records = new Map(
      (await workspace.listStepRecords(runId)).map((record) => [record.step, record]),
    );
    let currentStep: (typeof MAIL_MAINTENANCE_STEPS)[number][0] = MAIL_MAINTENANCE_STEPS[0][0];

    async function complete(step: string, idempotencyKey: string, result: unknown) {
      await workspace.completeStep({ claimId, idempotencyKey, result, runId, step });
      records.set(step, { idempotencyKey, result, status: "completed", step });
    }

    async function settleVerifiedRun(
      verificationResult: VerificationStepResult,
    ): Promise<MailMaintenanceDispatchResult> {
      const settlement =
        verificationResult.verification.status === "blocked"
          ? "blocked"
          : verificationResult.verification.status === "questions"
            ? "completed_with_questions"
            : "completed";
      const reviewResult = completedResult<ReviewStepResult>(records, "publish_review");
      if (!reviewResult) throw new AppError("internal_error", "Mail review evidence is missing.");
      const questionCount = reviewResult.assessment.openQuestionCount;
      // Status reads all outstanding Mail, so only that scope's flag shows there.
      const limitedNote = verificationResult.evidenceLimited
        ? scope.type === "all_outstanding"
          ? " This pass read the first 500 outstanding threads; get_mail_status reports evidenceLimited until the rest are maintained."
          : " This pass read the first 500 threads in its scope; the rest were not maintained."
        : "";
      const summary =
        (settlement === "completed"
          ? verificationResult.evidenceLimited
            ? "Mail maintenance completed for the threads it read, with no outstanding questions or effects among them."
            : "Mail maintenance completed with current evidence and no outstanding questions or effects."
          : settlement === "completed_with_questions"
            ? `Mail maintenance completed with ${questionCount} question${questionCount === 1 ? "" : "s"} for the user. Open questions are listed in get_mail_status details.openQuestions (the first 100, then list_mail_questions from openQuestionsNextCursor) and details.pendingQuestions.`
            : "Mail maintenance is blocked by source or provider-effect evidence.") + limitedNote;
      const run = await workspace.settle({
        claimId,
        result: {
          reviewId: verificationResult.reviewId,
          summary,
          verification: verificationResult.verification,
        },
        runId,
        status: settlement,
      });
      return { run, summary, verification: verificationResult.verification };
    }

    try {
      for (const [step, idempotencyKey] of MAIL_MAINTENANCE_STEPS) {
        currentStep = step;
        if (completedResult(records, step)) continue;
        await workspace.renewClaim({ claimId, runId });

        if (step === "refresh_sources") {
          const refreshed = await refreshSources(userId, scope);
          await complete(step, idempotencyKey, refreshed);
          continue;
        }
        if (step === "snapshot") {
          const snapshot = await stewardship.snapshot(userId, scope);
          await complete(step, idempotencyKey, { snapshot } satisfies SnapshotStepResult);
          continue;
        }
        const snapshotResult = completedResult<SnapshotStepResult>(records, "snapshot");
        if (!snapshotResult)
          throw new AppError("internal_error", "Mail snapshot evidence is missing.");

        if (step === "assess") {
          const assessment = assessMail(snapshotResult.snapshot, MAIL_PLAYBOOK);
          await complete(step, idempotencyKey, { assessment } satisfies AssessmentStepResult);
          continue;
        }
        const assessmentResult = completedResult<AssessmentStepResult>(records, "assess");
        if (!assessmentResult) {
          throw new AppError("internal_error", "Mail assessment evidence is missing.");
        }

        if (step === "reconcile_ledger") {
          const reconciled = await stewardship.reconcileAssessment(
            userId,
            snapshotResult.snapshot,
            assessmentResult.assessment,
          );
          await refreshManagedMail?.(userId);
          await complete(step, idempotencyKey, reconciled);
          continue;
        }
        if (step === "dispatch_approved_rules") {
          const dispatched = await dispatchApprovedRules(
            userId,
            snapshotResult.snapshot.threads.map((thread) => thread.id),
          );
          await complete(step, idempotencyKey, dispatched);
          continue;
        }
        if (step === "publish_review") {
          let publishSnapshot = await stewardship.snapshot(userId, scope);
          let publishAssessment = assessMail(publishSnapshot, MAIL_PLAYBOOK);
          await stewardship.reconcileAssessment(userId, publishSnapshot, publishAssessment);
          publishSnapshot = await stewardship.snapshot(userId, scope);
          publishAssessment = assessMail(publishSnapshot, MAIL_PLAYBOOK);
          const review = await stewardship.createReview(
            userId,
            publishSnapshot,
            publishAssessment,
            {
              runId,
              scope,
            },
          );
          await complete(step, idempotencyKey, {
            assessment: publishAssessment,
            review,
          } satisfies ReviewStepResult);
          continue;
        }
        const reviewResult = completedResult<ReviewStepResult>(records, "publish_review");
        if (!reviewResult) throw new AppError("internal_error", "Mail review evidence is missing.");

        let review = reviewResult.review;
        let verificationSnapshot = await stewardship.snapshot(userId, scope);
        let verificationAssessment = assessMail(verificationSnapshot, MAIL_PLAYBOOK);
        if (
          verificationAssessment.ledgerFingerprint !== review.ledgerFingerprint &&
          records.get("verify")?.status === "failed_recoverable"
        ) {
          await stewardship.reconcileAssessment(
            userId,
            verificationSnapshot,
            verificationAssessment,
          );
          const rebasedSnapshot = await stewardship.snapshot(userId, scope);
          const rebasedAssessment = assessMail(rebasedSnapshot, MAIL_PLAYBOOK);
          review = await stewardship.createReview(userId, rebasedSnapshot, rebasedAssessment, {
            runId,
            scope,
          });
          const rebasedReviewResult = {
            assessment: rebasedAssessment,
            review,
          } satisfies ReviewStepResult;
          await workspace.reviseCompletedStep({
            claimId,
            idempotencyKey: "mail:publish-review:v1",
            result: rebasedReviewResult,
            runId,
            step: "publish_review",
          });
          records.set("publish_review", {
            idempotencyKey: "mail:publish-review:v1",
            result: rebasedReviewResult,
            status: "completed",
            step: "publish_review",
          });
          verificationSnapshot = await stewardship.snapshot(userId, scope);
          verificationAssessment = assessMail(verificationSnapshot, MAIL_PLAYBOOK);
        }
        if (verificationAssessment.ledgerFingerprint !== review.ledgerFingerprint) {
          await workspace.failStep({
            claimId,
            code: "mail_snapshot_changed",
            recoverable: true,
            runId,
            safeMessage: "Mail evidence changed while the review was being verified.",
            step,
          });
          const run = await workspace.getOwnedRun(userId, runId);
          return resultForRun(run, "Mail changed during maintenance and will be reviewed again.");
        }
        const verification: MaintenanceVerification = {
          blockers: verificationAssessment.blockers.map((code) => ({
            code,
            message: "Mail evidence or provider effects prevent settlement.",
            recovery: "Refresh Mail sources or reconcile the reported effect.",
          })),
          checkedAt: now().toISOString(),
          status:
            verificationAssessment.blockers.length > 0
              ? "blocked"
              : verificationAssessment.openQuestionCount > 0
                ? "questions"
                : verificationSnapshot.effectCounts.pending > 0
                  ? "failed"
                  : "passed",
        };
        const pendingEffects = verificationSnapshot.effectCounts.pending;
        if (pendingEffects > 0) {
          await workspace.failStep({
            claimId,
            code: "mail_effects_pending",
            recoverable: true,
            runId,
            safeMessage: "Mail provider effects are still pending.",
            step,
          });
          const run = await workspace.getOwnedRun(userId, runId);
          return resultForRun(run, "Mail maintenance is waiting for provider effects to settle.");
        }
        const verificationResult: VerificationStepResult = {
          ...(verificationSnapshot.evidenceLimited ? { evidenceLimited: true } : {}),
          ledgerFingerprint: verificationAssessment.ledgerFingerprint,
          reviewId: review.id,
          verification,
        };
        await complete(step, idempotencyKey, verificationResult);
        return settleVerifiedRun(verificationResult);
      }
      const verificationResult = completedResult<VerificationStepResult>(records, "verify");
      if (verificationResult) return settleVerifiedRun(verificationResult);
      throw new AppError("internal_error", "Mail maintenance ended without verification.");
    } catch (error) {
      const failure = safeError(error);
      await workspace.failStep({
        claimId,
        code: failure.code,
        recoverable: failure.recoverable,
        runId,
        safeMessage: failure.safeMessage,
        step: currentStep,
      });
      const run = await workspace.getOwnedRun(userId, runId);
      return resultForRun(run, failure.safeMessage);
    }
  }

  async function executeDue(limit: number): Promise<MailMaintenanceDispatchResult[]> {
    const runIds = await workspace.listDueRunIds("mail", limit);
    const results: MailMaintenanceDispatchResult[] = [];
    for (const runId of runIds) {
      const result = await execute(runId);
      if (result) results.push(result);
    }
    return results;
  }

  let nextBlockedSweepAt = Number.NEGATIVE_INFINITY;

  /** Supersede a parked run once its source and provider-effect blockers have cleared. */
  async function reconcileBlockedRun(run: MaintenanceRun): Promise<"superseded" | "unchanged"> {
    const assessment = assessMail(await stewardship.snapshot(run.userId, run.scope), MAIL_PLAYBOOK);
    if (assessment.blockers.length > 0) return "unchanged";
    await workspace.restartBlocked({
      audit: {
        action: "mail.maintenance_superseded",
        principal: {
          actorId: "mail-maintenance-scheduler",
          actorType: "system",
          userId: run.userId,
        },
        requestId: `mail-blocked-sweep:${run.id}`,
      },
      expectedRulebookVersion: run.rulebookVersion,
      recovery: "superseded_blockers_cleared",
      runId: run.id,
      successorRulebookVersion: maintenanceRulebookVersion,
    });
    return "superseded";
  }

  return {
    /**
     * Scheduled re-check of parked runs. A blocked run is superseded by a queued successor once
     * its blockers clear; nothing else revisits it, so it would otherwise stay blocked.
     */
    async resumeClearedBlocked(limit: number) {
      const at = now().getTime();
      if (at < nextBlockedSweepAt) return { evaluated: 0, failed: 0, superseded: 0 };
      nextBlockedSweepAt = at + blockedSweepSpacingMilliseconds;
      const candidates = await workspace.listBlockedRuns("mail", {
        idleMilliseconds: blockedRunIdleMilliseconds,
        limit,
      });
      const tally = { evaluated: candidates.length, failed: 0, superseded: 0 };
      // One at a time: each re-check reads a full Mail snapshot.
      for (const candidate of candidates) {
        try {
          if ((await reconcileBlockedRun(candidate)) === "superseded") tally.superseded += 1;
        } catch {
          // A failing run must not hold back the rest; the scheduler reports the count.
          tally.failed += 1;
        }
      }
      return tally;
    },

    async maintain(
      userId: string,
      request: MailMaintenanceRequest,
      principal?: Principal,
    ): Promise<MailMaintenanceDispatchResult> {
      if (request.host && (!beginHostRun || !principal || principal.userId !== userId))
        throw new AppError("forbidden", "This Mail host requires its original connection.");
      let run =
        request.host && beginHostRun && principal
          ? await beginHostRun(principal, request.host, request.scope, maintenanceRulebookVersion)
          : await workspace.createOrResume(
              userId,
              "mail",
              request.scope,
              maintenanceRulebookVersion,
            );
      if (run.status === "blocked" && request.host && !request.host.runId)
        return resultForRun(run, "Review the saved blocker before retrying this exact Mail run.");
      if (run.status === "blocked") {
        run = await workspace.restartBlocked({
          expectedRulebookVersion: run.rulebookVersion,
          runId: run.id,
        });
      }
      const result = await execute(run.id, userId);
      if (!result) {
        throw new AppError("conflict", "Mail maintenance could not read its current run.");
      }
      return result;
    },

    async getRun(userId: string, runId: string): Promise<MaintenanceRun> {
      const run = await workspace.getOwnedRun(userId, runId);
      if (run.domain !== "mail") throw new AppError("not_found", "Mail maintenance run not found.");
      return run;
    },

    async runDue(limit: number): Promise<MailMaintenanceDispatchResult[]> {
      return executeDue(limit);
    },

    async dispatchDue(limit: number): Promise<MailMaintenanceDispatchResult[]> {
      return executeDue(limit);
    },
  };
}

export type MailMaintenanceService = ReturnType<typeof createMailMaintenanceService>;
