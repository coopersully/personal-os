import { isDeepStrictEqual } from "node:util";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  type Database,
  financeAccounts,
  financeAnswerContinuations,
  financeContextualAnswers,
  financeContextualQuestions,
  financeLedgerChallenges,
  financeMaintenanceCandidates,
  financeMaintenanceRuns,
  financePeriodReviews,
  financeReviewAnswers,
  financeReviewCases,
  financeSetupSessions,
  financeTransactions,
  users,
  workspaceMaintenanceRuns,
  workspaceMaintenanceSteps,
} from "@personal-os/database";
import {
  classifyFinancePositionGaps,
  dateIn,
  type FinanceMaintenanceHistoryQuery,
  type FinanceMaintenanceInput,
  type FinanceMaintenancePayload,
  type FinanceMaintenanceRecovery,
  type FinancePersonFactId,
  type FinanceToolResult,
  financeMaintenanceInputSchema,
  financePersonFactIdSchema,
  financePositionEvidenceCheckpointSchema,
  idSchema,
  isExpiredFinanceChallenge,
  type MaintenanceRun,
  maintenanceRunSchema,
} from "@personal-os/domain";
import {
  and,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { activeHostConnectionGrant, financeHostSchedule } from "../agents/automation-host-grant.js";
import {
  createBlockedRunSweep,
  createWorkspaceMaintenanceService,
} from "../agents/workspace-maintenance-service.js";
import { type AuditMutation, auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { reconcileFinanceContinuations } from "./continuation-reconciliation.js";
import {
  captureFinanceConversationBatch,
  hasUsableFinanceConversationConsumer,
  postgresConversationBatchStore,
} from "./conversation-service.js";
import { guardFinanceExecutionTransaction } from "./execution-owner-guard.js";
import { requireHostRunAuthority } from "./host-run-authority.js";
import {
  createLegacyFinanceMaintenanceService,
  legacyMaintenanceScope,
} from "./legacy-maintenance-service.js";
import {
  type FinanceMaintenanceService,
  financeNeedsConfirmationCode,
  financeRulebookChangedCode,
} from "./maintenance-service.js";
import { readFinanceMonthlyWork } from "./monthly-work.js";
import { activeMissingFinancePersonFacts } from "./person-fact-recovery.js";
import { canRecoverFinancePreflight } from "./preflight-recovery.js";
import type { FinanceStatusService } from "./status-service.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Options = {
  db: Database;
  maintenance: FinanceMaintenanceService;
  status: FinanceStatusService;
  recoverHandoff: (userId: string, runId: string) => Promise<unknown>;
  now: () => Date;
};
const activeStatuses = [
  "queued",
  "running",
  "awaiting_agent_challenge",
  "awaiting_approval",
  "blocked",
  "failed_recoverable",
] as const;

/**
 * How long one call keeps preparing evidence. Preparation saves a page at a time, and a host asked
 * to come back for every page can end its session before the check opens. No page starts after this,
 * so the reply stays well inside what an agent's client waits for.
 */
const preparationBudgetMs = 25_000;

/** After this long without a change, whoever started a run without a schedule is not working on it. */
const unhostedIdleMinutes = 15;

/** Blocks whose saved evidence is stale: resuming would only compare it again and re-block. */
const staleEvidenceCodes = new Set([
  "finance_position_evidence_unavailable",
  "finance_position_evidence_missing",
  "finance_position_evidence_changed",
  "finance_budget_evaluation_unavailable",
  "finance_budget_evaluation_missing",
  "finance_budget_evaluation_changed",
  "finance_canonical_evidence_changed",
]);

/** Blocks on evidence that was missing, not changed: the same evidence fails a restart too. */
const missingEvidenceCodes = new Set([
  "finance_position_evidence_unavailable",
  "finance_budget_evaluation_unavailable",
]);

/** What the next canonical run needs, per reason a parked run was closed. */
const supersessionRecovery = {
  confirmation_missing: financeNeedsConfirmationCode,
  evidence_missing: "restore_missing_evidence",
  person_facts_missing: "needs_person_facts",
  evidence_changed: "restart_with_current_evidence",
  host_authority_lapsed: "reauthorize_host_schedule",
  rulebook_changed: "restart_under_current_rulebook",
} as const;

/** Why a parked run's saved evidence no longer applies, and the detail that recovery names. */
function staleEvidenceReason(settledResult: unknown): {
  because: keyof typeof supersessionRecovery;
  detail?: Record<string, readonly string[]>;
} | null {
  const settled = settledResult as { code?: unknown; position?: unknown } | null;
  if (typeof settled?.code !== "string" || !staleEvidenceCodes.has(settled.code)) return null;
  if (!missingEvidenceCodes.has(settled.code)) return { because: "evidence_changed" };
  const position = financePositionEvidenceCheckpointSchema.safeParse(settled.position);
  if (settled.code !== "finance_position_evidence_unavailable" || !position.success)
    return { because: "evidence_missing" };
  const gaps = classifyFinancePositionGaps(position.data.facts);
  if (gaps.unavailableEvidence.length)
    return { because: "evidence_missing", detail: { unavailableFacts: gaps.unavailableEvidence } };
  // Runs parked before these gaps became questions.
  if (gaps.missingPersonFacts.length)
    return { because: "person_facts_missing", detail: { missingFacts: gaps.missingPersonFacts } };
  return gaps.confirmations.length
    ? { because: "confirmation_missing", detail: { confirmations: gaps.confirmations } }
    : { because: "evidence_missing" };
}

/** Owner-only facts a settled run is waiting on, named by its recovery. */
function missingPersonFactsOf(run: Pick<MaintenanceRun, "settledResult">): FinancePersonFactId[] {
  const settled = run.settledResult as { recovery?: unknown; missingFacts?: unknown } | null;
  if (settled?.recovery !== "needs_person_facts") return [];
  const parsed = financePersonFactIdSchema.array().safeParse(settled.missingFacts);
  return parsed.success ? parsed.data : [];
}

/** The run finished everything except a figure the person has to confirm something for. */
function needsFinanceConfirmation(run: Pick<MaintenanceRun, "settledResult" | "status">): boolean {
  return (
    run.status === "completed_with_questions" &&
    (run.settledResult as { recovery?: unknown } | null)?.recovery === financeNeedsConfirmationCode
  );
}

function blockedSweepPrincipal(userId: string): AuditMutation["principal"] {
  return { actorId: "finance-maintenance-scheduler", actorType: "system", userId };
}

function runValue(row: typeof workspaceMaintenanceRuns.$inferSelect): MaintenanceRun {
  return maintenanceRunSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    leaseExpiresAt: row.leaseExpiresAt?.toISOString() ?? null,
    retryAt: row.retryAt?.toISOString() ?? null,
  });
}

/** Intent, legacy lineage and setup linkage; all economic execution belongs to the candidate engine. */
export function createFinanceMaintenanceIntentService({
  db,
  maintenance,
  status,
  recoverHandoff,
  now,
}: Options) {
  const legacyHistory = createLegacyFinanceMaintenanceService({ db });
  function historicalRecovery(
    row: typeof financeMaintenanceRuns.$inferSelect,
  ): FinanceMaintenanceRecovery {
    return (
      row.recovery ?? {
        legacyRunId: row.id,
        originalScope: row.scope,
        originalStage: row.stage,
        state: "historical",
        throughDate: null,
        reason:
          "This historical run is unverified evidence. Start a new canonical run to challenge current ledger evidence; its old terminal stage is not proof of completion.",
      }
    );
  }
  async function lock(tx: Transaction, userId: string) {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`finance-maintenance:${userId}`}, 0))`,
    );
  }
  async function ownedRun(tx: Transaction, userId: string, id: string) {
    const [run] = await tx
      .select()
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, userId),
          eq(workspaceMaintenanceRuns.domain, "finances"),
          eq(workspaceMaintenanceRuns.id, id),
        ),
      )
      .for("update");
    return run;
  }
  async function reconcileSetup(
    tx: Transaction,
    run: typeof workspaceMaintenanceRuns.$inferSelect,
    attach: boolean,
  ) {
    if (run.scope.type !== "all_outstanding") return;
    if (attach && activeStatuses.includes(run.status as (typeof activeStatuses)[number])) {
      await tx
        .update(financeSetupSessions)
        .set({
          canonicalMaintenanceRunId: run.id,
          updatedAt: now(),
          version: sql`${financeSetupSessions.version} + 1`,
        })
        .where(
          and(
            eq(financeSetupSessions.userId, run.userId),
            eq(financeSetupSessions.status, "initial_maintenance"),
            or(
              isNull(financeSetupSessions.canonicalMaintenanceRunId),
              inArray(
                financeSetupSessions.canonicalMaintenanceRunId,
                tx
                  .select({ id: workspaceMaintenanceRuns.id })
                  .from(workspaceMaintenanceRuns)
                  .where(
                    and(
                      eq(workspaceMaintenanceRuns.userId, run.userId),
                      eq(workspaceMaintenanceRuns.domain, "finances"),
                      inArray(workspaceMaintenanceRuns.status, [
                        "completed_with_questions",
                        "failed_terminal",
                      ]),
                    ),
                  ),
              ),
            ),
          ),
        );
    }
    if (run.status !== "completed") return;
    const steps = await tx
      .select()
      .from(workspaceMaintenanceSteps)
      .where(
        and(
          eq(workspaceMaintenanceSteps.runId, run.id),
          eq(workspaceMaintenanceSteps.status, "completed"),
          inArray(workspaceMaintenanceSteps.stepName, ["verify", "period_review"]),
        ),
      );
    const verification = steps.find((step) => step.stepName === "verify");
    const reviewStep = steps.find((step) => step.stepName === "period_review");
    if (!verification || !reviewStep) return;
    const reviewId = (reviewStep.safeResult as { id?: string } | null)?.id;
    if (!reviewId) return;
    const [review] = await tx
      .select({ id: financePeriodReviews.id })
      .from(financePeriodReviews)
      .where(
        and(
          eq(financePeriodReviews.userId, run.userId),
          eq(financePeriodReviews.runId, run.id),
          eq(financePeriodReviews.id, reviewId),
          eq(financePeriodReviews.status, "completed"),
        ),
      );
    if (!review) return;
    await tx
      .update(financeSetupSessions)
      .set({
        status: "settled",
        updatedAt: now(),
        version: sql`${financeSetupSessions.version} + 1`,
      })
      .where(
        and(
          eq(financeSetupSessions.userId, run.userId),
          eq(financeSetupSessions.status, "initial_maintenance"),
          eq(financeSetupSessions.canonicalMaintenanceRunId, run.id),
        ),
      );
  }
  async function payload(
    userId: string,
    run: MaintenanceRun | null,
    recovery: FinanceMaintenanceRecovery | null = null,
  ): Promise<FinanceMaintenancePayload> {
    const activePersonFacts = await activeMissingFinancePersonFacts(
      db,
      now,
      userId,
      run ? missingPersonFactsOf(run) : [],
    );
    let challengeId: string | null = null;
    let challengeNeedsReading = false;
    if (run?.status === "awaiting_agent_challenge") {
      const checkpoint = run.checkpoint as {
        candidateId?: string;
        revision?: string;
        phase?: string;
      } | null;
      if (checkpoint?.phase === "challenge" && checkpoint.candidateId && checkpoint.revision) {
        const [challenge] = await db
          .select({
            candidateState: financeMaintenanceCandidates.state,
            id: financeLedgerChallenges.id,
            state: financeLedgerChallenges.state,
          })
          .from(financeLedgerChallenges)
          .innerJoin(
            financeMaintenanceCandidates,
            and(
              eq(financeMaintenanceCandidates.id, financeLedgerChallenges.candidateId),
              eq(financeMaintenanceCandidates.userId, userId),
              eq(financeMaintenanceCandidates.runId, run.id),
              eq(financeMaintenanceCandidates.revision, checkpoint.revision),
              inArray(financeMaintenanceCandidates.state, ["ready_for_challenge", "challenged"]),
            ),
          )
          .where(
            and(
              eq(financeLedgerChallenges.userId, userId),
              eq(financeLedgerChallenges.runId, run.id),
              eq(financeLedgerChallenges.candidateId, checkpoint.candidateId),
              eq(financeLedgerChallenges.candidateRevision, checkpoint.revision),
              inArray(financeLedgerChallenges.state, ["prepared", "resolved"]),
            ),
          );
        if (challenge?.state === "prepared" && challenge.candidateState === "ready_for_challenge") {
          challengeId = challenge.id;
          challengeNeedsReading = true;
        } else if (challenge?.state === "resolved" && challenge.candidateState === "challenged") {
          const [resolution] = await db
            .select({ id: workspaceMaintenanceSteps.id })
            .from(workspaceMaintenanceSteps)
            .where(
              and(
                eq(workspaceMaintenanceSteps.runId, run.id),
                eq(workspaceMaintenanceSteps.stepName, "challenge_resolve"),
                eq(workspaceMaintenanceSteps.status, "completed"),
                sql`${workspaceMaintenanceSteps.safeResult}->>'candidateId' = ${checkpoint.candidateId}`,
                sql`${workspaceMaintenanceSteps.safeResult}->>'candidateRevision' = ${checkpoint.revision}`,
                sql`${workspaceMaintenanceSteps.safeResult}->>'questions' = '0'`,
              ),
            );
          challengeId = resolution ? challenge.id : null;
        }
      }
    }
    const nextAction: FinanceMaintenancePayload["nextAction"] =
      challengeId && run
        ? challengeNeedsReading
          ? {
              tool: "get_finance_ledger_challenge",
              arguments: { challengeId },
              reason:
                "Read every evidence page, then submit complete challenge coverage before settlement.",
            }
          : {
              tool: "maintain_finances",
              arguments: { operation: "resume", runId: run.id },
              reason: "Resume the accepted challenge handoff and settle its exact candidate.",
            }
        : run && ["queued", "running", "failed_recoverable"].includes(run.status)
          ? {
              tool: "maintain_finances",
              arguments: { operation: "resume", runId: run.id },
              reason: "Resume this durable run; committed steps are retained.",
            }
          : run && activePersonFacts.length > 0
            ? {
                tool: "explain_finance_upkeep_blocker",
                arguments: {},
                reason: `Explain this run, then read get_finance_person_facts. The last run recorded gaps (${activePersonFacts.join(", ")}). Read current facts and revisions first. Optionally record a supported qualified estimate with basis and expectedRevision via set_finance_person_facts. Only authenticated owner confirmation resolves a question. Do not prompt from historical gaps or replay a suppressed question.`,
              }
            : run && needsFinanceConfirmation(run)
              ? {
                  tool: "explain_finance_upkeep_blocker",
                  arguments: {},
                  reason:
                    "Read what the person confirms before nohmi can work out what is left to spend. Everything else in this run finished, so starting it again changes nothing until they confirm it or the payments settle.",
                }
              : run?.status === "blocked"
                ? {
                    tool: "get_finance_status",
                    arguments: { scope: run.scope },
                    reason:
                      "Inspect current source and financial blockers before resuming. Legacy action questions use answer_finance_question; contextual question IDs are a separate family.",
                  }
                : run && isExpiredFinanceChallenge(run)
                  ? {
                      tool: "get_finance_status",
                      arguments: { scope: run.scope },
                      reason:
                        "Read current status, then start a new run with maintain_finances. This one closed because its evidence was not checked in time; it changed nothing.",
                    }
                  : null;
    const conversationBatch = run
      ? await postgresConversationBatchStore.findBatch(db as unknown as Transaction, userId, run.id)
      : null;
    return {
      run,
      challengeId,
      nextAction,
      recovery,
      conversationBatch,
      monthlyWork: await readFinanceMonthlyWork(db, userId, now()),
    };
  }
  function result(data: FinanceMaintenancePayload): FinanceToolResult<FinanceMaintenancePayload> {
    const monthly = data.monthlyWork?.enabled ? data.monthlyWork : null;
    const completed =
      data.run?.status === "completed" && (!monthly || monthly.attention.budgetReady);
    const factGapRun =
      (data.run?.settledResult as { recovery?: unknown } | null)?.recovery === "needs_person_facts";
    const inputRequired = monthly
      ? monthly.attention.activeDecisionCount > 0
      : !data.run ||
        ["blocked", "awaiting_approval"].includes(data.run.status) ||
        (data.run.status === "completed_with_questions" &&
          !isExpiredFinanceChallenge(data.run) &&
          (!factGapRun || data.nextAction !== null));
    const failed = data.run?.status === "failed_terminal";
    return {
      schemaVersion: 1,
      data,
      changes: [],
      communication: {
        headline:
          data.recovery?.state === "blocked" || data.recovery?.state === "historical"
            ? data.recovery.reason
            : completed
              ? "Finance maintenance completed with a verified period review."
              : data.run && missingPersonFactsOf(data.run).length > 0
                ? `The last upkeep run recorded gaps (${missingPersonFactsOf(data.run).join(", ")}). Read current facts before deciding what is still needed.`
                : data.run && needsFinanceConfirmation(data.run)
                  ? "Upkeep finished, but what is left to spend waits on the person's confirmation."
                  : isExpiredFinanceChallenge(data.run)
                    ? "The last upkeep run closed because no agent finished checking its evidence in time. It changed nothing. Start a new run."
                    : data.run?.status === "completed_with_questions"
                      ? "Maintenance finished with unresolved questions; inspect the qualified period review."
                      : data.challengeId
                        ? "The Finance candidate is ready for a complete evidence challenge."
                        : "Finance maintenance is saved. Its current state and remaining work are available below.",
        optionalDetails: [],
        requiredDisclosures:
          monthly && !monthly.attention.budgetReady
            ? [
                {
                  importance: "important",
                  message:
                    "The current month is not budget-ready. The monthly assessment is independent of the retained maintenance run.",
                },
              ]
            : [],
      },
      outcome: completed
        ? "completed"
        : failed
          ? "failed"
          : inputRequired
            ? "user_input_required"
            : "work_remaining",
      remainingWork: {
        categories: completed
          ? []
          : [
              "finance_maintenance",
              ...(monthly && !monthly.attention.readiness.budgetApproved
                ? ["current_month_budget"]
                : []),
            ],
        count: completed ? 0 : 1 + (monthly && !monthly.attention.readiness.budgetApproved ? 1 : 0),
      },
      ...(data.nextAction ? { nextAction: data.nextAction } : {}),
    };
  }
  async function resumeBlocked(
    tx: Transaction,
    row: typeof workspaceMaintenanceRuns.$inferSelect,
    principal: AuditMutation["principal"],
    current?: Awaited<ReturnType<FinanceStatusService["getFinanceStatus"]>>,
  ) {
    if (row.status !== "blocked") return row;
    const observed = current ?? (await status.getFinanceStatus(row.userId, row.scope, tx));
    const remainsBlocked = observed.state === "blocked" || observed.freshness.blockers.length > 0;
    if (row.rulebookVersion !== observed.details.rulebookVersion) {
      if (!(await canRecoverFinancePreflight(tx, row))) return row;
      await tx.insert(auditEvents).values(
        auditValues({
          action: "finance.maintenance_preflight_recovered",
          entityId: row.id,
          entityType: "workspace_maintenance_run",
          principal,
          requestId: `finance-preflight-recovery:${row.id}`,
          before: { rulebookVersion: row.rulebookVersion, status: row.status },
          after: {
            rulebookVersion: observed.details.rulebookVersion,
            status: remainsBlocked ? "blocked" : "queued",
          },
        }),
      );
      const [updated] = await tx
        .update(workspaceMaintenanceRuns)
        .set({
          rulebookVersion: observed.details.rulebookVersion,
        })
        .where(eq(workspaceMaintenanceRuns.id, row.id))
        .returning();
      if (!updated) throw new AppError("conflict", "The Finance run changed during recovery.");
      row = updated;
    }
    if (remainsBlocked) return row;
    await createWorkspaceMaintenanceService({ db: tx as unknown as Database, now }).requeue({
      runId: row.id,
      expectedStatus: "blocked",
      expectedRulebookVersion: row.rulebookVersion,
    });
    const resumed = await ownedRun(tx, row.userId, row.id);
    if (!resumed) throw new AppError("conflict", "The Finance run changed during recovery.");
    return resumed;
  }
  /**
   * A run started without a schedule, by the app or an unscheduled agent, has no host coming back
   * for its check, and while it waits every scheduled start is refused. The next scheduled host
   * takes it over once it has sat idle. A submitted check keeps the authority it was given.
   */
  async function canAdoptUnhostedRun(
    tx: Transaction,
    run: typeof workspaceMaintenanceRuns.$inferSelect,
  ): Promise<boolean> {
    const [idle] = await tx
      .select({ id: workspaceMaintenanceRuns.id })
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.id, run.id),
          eq(workspaceMaintenanceRuns.userId, run.userId),
          eq(workspaceMaintenanceRuns.status, "awaiting_agent_challenge"),
          isNull(workspaceMaintenanceRuns.automationScheduleId),
          isNull(workspaceMaintenanceRuns.authorizationConnectionId),
          sql`${workspaceMaintenanceRuns.updatedAt} < NOW() - ${unhostedIdleMinutes} * INTERVAL '1 minute'`,
          sql`NOT EXISTS (SELECT 1 FROM ${financeLedgerChallenges} submitted
            WHERE submitted.run_id = ${run.id}::uuid AND submitted.user_id = ${run.userId}::uuid
            AND submitted.state IN ('submitted','resolved'))`,
        ),
      );
    return idle !== undefined;
  }
  /** The run that replaced one whose rules changed, when the same host still holds it. */
  async function rulebookSuccessor(userId: string, runId: string): Promise<string | null> {
    return db.transaction(async (tx) => {
      await lock(tx, userId);
      const row = await ownedRun(tx, userId, runId);
      if (
        row?.status !== "failed_terminal" ||
        (row.settledResult as { code?: unknown } | null)?.code !== financeRulebookChangedCode
      )
        return null;
      const [open] = await tx
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.userId, userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
            inArray(workspaceMaintenanceRuns.status, [...activeStatuses]),
          ),
        );
      return open &&
        isDeepStrictEqual(open.scope, row.scope) &&
        open.automationScheduleId === row.automationScheduleId &&
        open.authorizationConnectionId === row.authorizationConnectionId
        ? open.id
        : null;
    });
  }
  /**
   * Work on a run until it needs someone or this call's time is up, and return the run to report.
   * Every page is saved, so whatever is left resumes on the next call or the scheduled tick.
   */
  async function dispatchUntilPaused(userId: string, startingRunId: string): Promise<string> {
    const deadline = Date.now() + preparationBudgetMs;
    let runId = startingRunId;
    let cursor: unknown;
    let rebuilt = false;
    for (;;) {
      const run = await maintenance.dispatchRun(runId);
      const checkpoint = run?.checkpoint as
        | { phase?: unknown; cursor?: unknown }
        | null
        | undefined;
      const successor = await rulebookSuccessor(userId, runId);
      if (successor) {
        runId = successor;
        cursor = undefined;
      } else if (
        run?.status === "queued" &&
        checkpoint?.phase === "prepare" &&
        checkpoint.cursor &&
        !isDeepStrictEqual(checkpoint.cursor, cursor)
      ) {
        cursor = checkpoint.cursor;
      } else if (
        !rebuilt &&
        run?.status === "queued" &&
        checkpoint?.phase === "prepare" &&
        !checkpoint.cursor
      ) {
        // Evidence changed and preparation starts over. Follow it once, so a run that keeps
        // changing still returns to the agent.
        rebuilt = true;
        cursor = undefined;
      } else return runId;
      if (Date.now() >= deadline) return runId;
    }
  }
  async function resolveRun(input: FinanceMaintenanceInput, principal: Principal) {
    const userId = principal.userId;
    return db.transaction(async (tx) => {
      await guardFinanceExecutionTransaction(tx, userId, {
        actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
        hostSchedules: true,
      });
      await lock(tx, userId);
      async function bindConversation(
        run: MaintenanceRun | null,
        recovery: FinanceMaintenanceRecovery | null,
        captureNew = false,
      ) {
        if (run) {
          const row = await ownedRun(tx, userId, run.id);
          if (!row)
            throw new AppError("conflict", "The Finance run changed before message capture.");
          await requireHostRunAuthority(tx, row, principal, now());
          const existingBatch = await postgresConversationBatchStore.findBatch(tx, userId, row.id);
          if (
            existingBatch ||
            (captureNew && (await hasUsableFinanceConversationConsumer(tx, row, principal, now())))
          )
            await captureFinanceConversationBatch({
              tx,
              store: postgresConversationBatchStore,
              userId,
              runId: row.id,
              automationScheduleId: row.automationScheduleId,
              authorizationConnectionId: row.authorizationConnectionId,
              now: now(),
            });
          return { run: runValue(row), recovery };
        }
        return { run, recovery };
      }
      let scheduleId: string | null = null;
      if (
        (input.operation === "start" && input.automationScheduleId) ||
        input.operation === "continue"
      ) {
        scheduleId = input.automationScheduleId ?? null;
        if (!scheduleId) throw new AppError("invalid_request", "Choose a host schedule.");
        const [schedule] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              financeHostSchedule,
              eq(automationHostSchedules.userId, userId),
              eq(automationHostSchedules.id, scheduleId),
            ),
          )
          .for("share");
        const [token] = await tx
          .select()
          .from(accessTokens)
          .where(
            and(
              eq(accessTokens.id, principal.actorId),
              eq(accessTokens.userId, userId),
              isNull(accessTokens.revokedAt),
              or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, now())),
            ),
          )
          .for("share");
        if (
          principal.actorType !== "agent" ||
          !schedule ||
          !token ||
          !token.scopes.includes("finances:maintain") ||
          schedule.schedule.state !== "active" ||
          token.authorizationConnectionId !== schedule.authorizationConnectionId ||
          principal.authorizationConnectionId !== schedule.authorizationConnectionId
        )
          throw new AppError("forbidden", "Continue through the original active host connection.");
      }
      const [previousRun] = await tx
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.userId, userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
            inArray(workspaceMaintenanceRuns.status, [...activeStatuses]),
          ),
        )
        .for("update");
      if (input.operation === "continue") {
        const [continuation] = await tx
          .select()
          .from(financeAnswerContinuations)
          .where(
            and(
              eq(financeAnswerContinuations.userId, userId),
              eq(financeAnswerContinuations.id, input.continuationId),
            ),
          )
          .for("update");
        if (!continuation || continuation.automationScheduleId !== scheduleId)
          throw new AppError(
            "not_found",
            "This continuation does not belong to this host schedule.",
          );
        if (continuation.state === "unavailable")
          throw new AppError("conflict", "The answer's source is no longer current.");
        if (continuation.maintenanceRunId) {
          const existing = await ownedRun(tx, userId, continuation.maintenanceRunId);
          if (!existing)
            throw new AppError("conflict", "The saved continuation run is unavailable.");
          return bindConversation(runValue(existing), null);
        }
        const [transaction] = await tx
          .select()
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.userId, userId),
              eq(financeTransactions.id, continuation.transactionId),
            ),
          )
          .for("share");
        const [review] = await tx
          .select()
          .from(financeReviewCases)
          .where(
            and(
              eq(financeReviewCases.userId, userId),
              eq(financeReviewCases.id, continuation.reviewCaseId),
            ),
          )
          .for("share");
        if (!transaction || !review || review.transactionId !== transaction.id)
          throw new AppError(
            "conflict",
            "The answered source was removed. Review its retained history.",
          );
        if (continuation.sourceKind === "manual_question") {
          const [question] = continuation.contextualQuestionId
            ? await tx
                .select()
                .from(financeContextualQuestions)
                .where(
                  and(
                    eq(financeContextualQuestions.userId, userId),
                    eq(financeContextualQuestions.id, continuation.contextualQuestionId),
                  ),
                )
                .for("share")
            : [];
          const [answer] = await tx
            .select()
            .from(financeContextualAnswers)
            .where(
              and(
                eq(financeContextualAnswers.userId, userId),
                eq(financeContextualAnswers.operationId, continuation.operationId),
              ),
            )
            .for("share");
          if (
            !question ||
            !answer ||
            question.state !== "answered" ||
            question.workRevision !== continuation.resultingWorkRevision ||
            answer.resultingWorkRevision !== continuation.resultingWorkRevision ||
            answer.questionId !== question.id ||
            question.reviewCaseId !== review.id ||
            question.transactionId !== transaction.id
          )
            throw new AppError("conflict", "The accepted contextual answer is no longer current.");
        } else {
          const [answer] = await tx
            .select()
            .from(financeReviewAnswers)
            .where(
              and(
                eq(financeReviewAnswers.userId, userId),
                eq(financeReviewAnswers.operationId, continuation.operationId),
              ),
            )
            .for("share");
          if (
            !answer ||
            answer.reviewCaseId !== review.id ||
            answer.resultingWorkRevision !== continuation.resultingWorkRevision ||
            review.contextualRevision !== continuation.resultingWorkRevision ||
            review.humanAction.state !== "consumed" ||
            review.humanAction.terminal.operationId !== continuation.operationId
          )
            throw new AppError(
              "conflict",
              "The accepted answer is no longer current. Review its history.",
            );
        }
        const scope = { type: "target" as const, entityType: "finance_review_case", id: review.id };
        const observed = await status.getFinanceStatus(userId, scope, tx);
        const run = await createWorkspaceMaintenanceService({
          db: tx as unknown as Database,
          now,
        }).createOrResume(userId, "finances", scope, observed.details.rulebookVersion);
        if (previousRun) {
          await requireHostRunAuthority(tx, previousRun, principal, now());
          if (
            previousRun.authorizationConnectionId !== principal.authorizationConnectionId ||
            previousRun.automationScheduleId !== scheduleId
          )
            throw new AppError(
              "conflict",
              "Recover the existing run through its original host before continuing.",
            );
        } else {
          await tx
            .update(workspaceMaintenanceRuns)
            .set({
              authorizationConnectionId: principal.authorizationConnectionId,
              automationScheduleId: scheduleId,
              updatedAt: now(),
            })
            .where(eq(workspaceMaintenanceRuns.id, run.id));
        }
        await tx
          .update(financeAnswerContinuations)
          .set({ state: "accepted", maintenanceRunId: run.id, updatedAt: now() })
          .where(eq(financeAnswerContinuations.id, continuation.id));
        return bindConversation(run, null, !previousRun);
      }
      if (input.operation === "start") {
        let recoveredUnboundPreflight = false;
        const adopted =
          scheduleId !== null &&
          previousRun !== undefined &&
          isDeepStrictEqual(previousRun.scope, input.scope) &&
          (await canAdoptUnhostedRun(tx, previousRun));
        if (previousRun && isDeepStrictEqual(previousRun.scope, input.scope)) {
          await requireHostRunAuthority(tx, previousRun, principal, now());
          const unboundPreflight =
            !previousRun.automationScheduleId &&
            !previousRun.authorizationConnectionId &&
            (await canRecoverFinancePreflight(tx, previousRun));
          if (
            scheduleId &&
            previousRun.automationScheduleId &&
            previousRun.automationScheduleId !== scheduleId
          )
            throw new AppError("conflict", "The current run belongs to a different host schedule.");
          const recovered = await resumeBlocked(tx, previousRun, principal);
          if (recovered.status === "blocked") return bindConversation(runValue(recovered), null);
          recoveredUnboundPreflight = unboundPreflight && recovered.status === "queued";
        }
        const observed = await status.getFinanceStatus(userId, input.scope, tx);
        const run = await createWorkspaceMaintenanceService({
          db: tx as unknown as Database,
          now,
        }).createOrResume(userId, "finances", input.scope, observed.details.rulebookVersion);
        const row = await ownedRun(tx, userId, run.id);
        if (!row) throw new AppError("conflict", "The Finance run changed during start.");
        await requireHostRunAuthority(tx, row, principal, now());
        if (scheduleId) {
          if (
            previousRun &&
            !recoveredUnboundPreflight &&
            !adopted &&
            (row.automationScheduleId !== scheduleId ||
              row.authorizationConnectionId !== principal.authorizationConnectionId)
          )
            throw new AppError("conflict", "The current run belongs to a different host schedule.");
          await tx
            .update(workspaceMaintenanceRuns)
            .set({
              authorizationConnectionId: principal.authorizationConnectionId,
              automationScheduleId: scheduleId,
            })
            .where(eq(workspaceMaintenanceRuns.id, row.id));
          if (adopted)
            await tx.insert(auditEvents).values(
              auditValues({
                action: "finance.maintenance_host_adopted",
                entityId: row.id,
                entityType: "workspace_maintenance_run",
                principal,
                requestId: `finance-host-adoption:${row.id}`,
                before: { automationScheduleId: null, status: row.status },
                after: { automationScheduleId: scheduleId, status: row.status },
              }),
            );
        }
        const resumed = await resumeBlocked(tx, row, principal);
        await reconcileSetup(tx, resumed, true);
        return bindConversation(
          runValue(resumed),
          null,
          !previousRun || recoveredUnboundPreflight || adopted,
        );
      }
      const current = await ownedRun(tx, userId, input.runId);
      if (current) {
        await requireHostRunAuthority(tx, current, principal, now());
        const resumed = await resumeBlocked(tx, current, principal);
        await reconcileSetup(tx, resumed, true);
        return bindConversation(runValue(resumed), null);
      }
      const [legacy] = await tx
        .select()
        .from(financeMaintenanceRuns)
        .where(
          and(
            eq(financeMaintenanceRuns.userId, userId),
            eq(financeMaintenanceRuns.id, input.runId),
          ),
        )
        .for("update");
      if (!legacy) throw new AppError("not_found", "The Finance maintenance run was not found.");
      if (legacy.recovery) {
        let adopted = legacy.canonicalRunId
          ? await ownedRun(tx, userId, legacy.canonicalRunId)
          : null;
        if (legacy.canonicalRunId && !adopted)
          throw new AppError(
            "conflict",
            "The adopted Finance run is unavailable; inspect the saved lineage.",
          );
        if (adopted) {
          await requireHostRunAuthority(tx, adopted, principal, now());
          adopted = await resumeBlocked(tx, adopted, principal);
          await reconcileSetup(tx, adopted, true);
        }
        return bindConversation(
          adopted ? runValue(adopted) : null,
          legacy.recovery as FinanceMaintenanceRecovery,
        );
      }
      if (["settled", "failed"].includes(legacy.stage))
        return { run: null, recovery: historicalRecovery(legacy) };
      const [owner] = await tx
        .select({ planningTimezone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId));
      if (!owner) throw new AppError("not_found", "The Finance owner was not found.");
      const mapped = legacyMaintenanceScope(legacy.scope, dateIn(owner.planningTimezone, now()));
      // Check each saved account before exposing a repair set or adopting any target.
      if (legacy.scope.type === "accounts") {
        const ids = Array.isArray(legacy.scope.accountIds)
          ? legacy.scope.accountIds.filter((id): id is string => idSchema.safeParse(id).success)
          : [];
        const owned = ids.length
          ? await tx
              .select({ id: financeAccounts.id })
              .from(financeAccounts)
              .where(and(eq(financeAccounts.userId, userId), inArray(financeAccounts.id, ids)))
          : [];
        if (new Set(ids).size !== owned.length)
          throw new AppError("not_found", "A saved Finance account is unavailable.");
      }
      let run: MaintenanceRun | null = null;
      let reason = mapped.reason;
      if (mapped.scope) {
        const observed = await status.getFinanceStatus(userId, mapped.scope, tx);
        const open = await tx
          .select()
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
              inArray(workspaceMaintenanceRuns.status, activeStatuses),
            ),
          );
        if (open.length && !isDeepStrictEqual(open[0]?.scope, mapped.scope)) {
          reason =
            "A different Finance scope is already active. Finish that run, then start the exact saved scope shown in this lineage. No broader work was adopted.";
        } else {
          run = await createWorkspaceMaintenanceService({
            db: tx as unknown as Database,
            now,
          }).createOrResume(userId, "finances", mapped.scope, observed.details.rulebookVersion);
        }
      }
      const recovery = {
        legacyRunId: legacy.id,
        state: run ? ("adopted" as const) : ("blocked" as const),
        originalScope: legacy.scope,
        originalStage: legacy.stage,
        throughDate: mapped.throughDate,
        reason,
      };
      await tx
        .update(financeMaintenanceRuns)
        .set({
          canonicalRunId: run?.id ?? null,
          recovery,
          stage: "superseded",
          updatedAt: now(),
          version: legacy.version + 1,
        })
        .where(eq(financeMaintenanceRuns.id, legacy.id));
      if (run) {
        const row = await ownedRun(tx, userId, run.id);
        if (row) {
          const resumed = await resumeBlocked(tx, row, principal);
          run = runValue(resumed);
          await reconcileSetup(tx, resumed, true);
        }
      }
      return bindConversation(run, recovery, !previousRun);
    });
  }
  /**
   * A host-bound run resumes in place only while its schedule and connection grant are live;
   * scheduled dispatch would otherwise run it without the original host's authority.
   */
  async function hostAuthorityIsLive(
    tx: Transaction,
    row: typeof workspaceMaintenanceRuns.$inferSelect,
  ): Promise<boolean> {
    if (!row.automationScheduleId && !row.authorizationConnectionId) return true;
    if (!row.automationScheduleId || !row.authorizationConnectionId) return false;
    const [grant] = await tx
      .select({ id: accessTokens.id })
      .from(automationHostSchedules)
      .innerJoin(
        accessTokens,
        and(
          eq(accessTokens.userId, automationHostSchedules.userId),
          eq(
            accessTokens.authorizationConnectionId,
            automationHostSchedules.authorizationConnectionId,
          ),
        ),
      )
      .where(
        and(
          eq(automationHostSchedules.id, row.automationScheduleId),
          eq(automationHostSchedules.userId, row.userId),
          eq(automationHostSchedules.authorizationConnectionId, row.authorizationConnectionId),
          financeHostSchedule,
          sql`${automationHostSchedules.schedule}->>'state' = 'active'`,
          sql`${accessTokens.scopes} @> '["finances:maintain"]'::jsonb`,
          activeHostConnectionGrant(now()),
        ),
      )
      .limit(1);
    return grant !== undefined;
  }
  /**
   * Re-check one parked run under the owner's execution and maintenance locks. A run whose
   * blockers have cleared resumes in place when its evidence still applies; otherwise it closes
   * as superseded so the next canonical start opens a fresh run under the current rulebook.
   */
  async function reconcileBlockedRun(
    candidate: MaintenanceRun,
  ): Promise<"resumed" | "superseded" | "unchanged"> {
    return db.transaction(async (tx) => {
      await guardFinanceExecutionTransaction(tx, candidate.userId, { hostSchedules: true });
      await lock(tx, candidate.userId);
      const row = await ownedRun(tx, candidate.userId, candidate.id);
      if (row?.status !== "blocked") return "unchanged";
      const observed = await status.getFinanceStatus(row.userId, row.scope, tx);
      if (observed.state === "blocked" || observed.freshness.blockers.length > 0)
        return "unchanged";
      const principal = blockedSweepPrincipal(row.userId);
      const requestId = `finance-blocked-sweep:${row.id}`;
      const before = { rulebookVersion: row.rulebookVersion, status: row.status };
      const settledCode = (row.settledResult as { code?: unknown } | null)?.code;
      // Resuming re-blocks on the same unsupported scope; leave it for its owner.
      if (settledCode === "finance_position_scope_unsupported") return "unchanged";
      const staleEvidence = staleEvidenceReason(row.settledResult);
      const supersededBecause = staleEvidence
        ? staleEvidence.because
        : !(await hostAuthorityIsLive(tx, row))
          ? "host_authority_lapsed"
          : row.rulebookVersion !== observed.details.rulebookVersion &&
              !(await canRecoverFinancePreflight(tx, row))
            ? "rulebook_changed"
            : null;
      if (!supersededBecause) {
        const resumed = await resumeBlocked(tx, row, principal, observed);
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.maintenance_blockers_cleared",
            entityId: row.id,
            entityType: "workspace_maintenance_run",
            principal,
            requestId,
            before,
            after: { rulebookVersion: resumed.rulebookVersion, status: resumed.status },
          }),
        );
        return "resumed";
      }
      // The recovery names the next step, not merely that status-level blockers cleared.
      const recovery = supersessionRecovery[supersededBecause];
      const recoveryDetail = { recovery, ...staleEvidence?.detail };
      // The row lock above keeps it blocked until this transaction commits.
      await tx
        .update(workspaceMaintenanceRuns)
        .set({
          settledResult: sql`COALESCE(${workspaceMaintenanceRuns.settledResult}, '{}'::jsonb) || ${recoveryDetail}::jsonb`,
          status: "failed_terminal",
          updatedAt: sql`NOW()`,
        })
        .where(eq(workspaceMaintenanceRuns.id, row.id));
      await tx.insert(auditEvents).values(
        auditValues({
          action: "finance.maintenance_superseded",
          entityId: row.id,
          entityType: "workspace_maintenance_run",
          principal,
          requestId,
          before,
          after: {
            reason: supersededBecause,
            ...recoveryDetail,
            rulebookVersion: observed.details.rulebookVersion,
            status: "failed_terminal",
          },
        }),
      );
      return "superseded";
    });
  }
  return {
    /**
     * Requeue parked runs whose blockers have cleared, or supersede them when their evidence or
     * host authority no longer applies. Runs on the scheduled maintenance tick before dispatch.
     */
    resumeClearedBlockedRuns: createBlockedRunSweep({
      domain: "finances",
      now,
      outcomes: ["resumed", "superseded"],
      reconcile: reconcileBlockedRun,
      workspace: createWorkspaceMaintenanceService({ db, now }),
    }),
    async maintainFinances(input: FinanceMaintenanceInput, principal: Principal) {
      if (!principal.scopes.has("finances:maintain"))
        throw new AppError(
          "forbidden",
          "Reconnect and explicitly authorize finances:maintain to run Finance maintenance.",
        );
      const parsed = financeMaintenanceInputSchema.parse(input);
      const resolved = await resolveRun(parsed, principal).catch(async (error: unknown) => {
        if (
          parsed.operation === "continue" &&
          error instanceof AppError &&
          error.code === "conflict" &&
          [
            "The answered source was removed. Review its retained history.",
            "The accepted contextual answer is no longer current.",
            "The accepted answer is no longer current. Review its history.",
          ].includes(error.message)
        ) {
          await db
            .update(financeAnswerContinuations)
            .set({ state: "unavailable", updatedAt: now() })
            .where(
              and(
                eq(financeAnswerContinuations.userId, principal.userId),
                eq(financeAnswerContinuations.id, parsed.continuationId),
                eq(financeAnswerContinuations.automationScheduleId, parsed.automationScheduleId),
                eq(financeAnswerContinuations.state, "pending"),
                isNull(financeAnswerContinuations.maintenanceRunId),
              ),
            );
        }
        throw error;
      });
      if (!resolved.run) return result(await payload(principal.userId, null, resolved.recovery));
      await recoverHandoff(principal.userId, resolved.run.id);
      const runId = await dispatchUntilPaused(principal.userId, resolved.run.id);
      const run = await db.transaction(async (tx) => {
        await lock(tx, principal.userId);
        const row = await ownedRun(tx, principal.userId, runId);
        if (!row) throw new AppError("not_found", "The Finance maintenance run was not found.");
        await reconcileSetup(tx, row, false);
        return runValue(row);
      });
      await reconcileFinanceContinuations(db, now(), principal.userId);
      return result(await payload(principal.userId, run, resolved.recovery));
    },
    async getRun(userId: string, id: string) {
      const run = await db.transaction(async (tx) => {
        const row = await ownedRun(tx, userId, id);
        return row ? runValue(row) : null;
      });
      if (!run)
        return payload(userId, null, historicalRecovery(await legacyHistory.getRun(userId, id)));
      return payload(userId, run);
    },
    async history(userId: string, query: FinanceMaintenanceHistoryQuery) {
      const cursorId = query.cursor ? idSchema.parse(query.cursor) : null;
      const cursor = cursorId
        ? ((await db.query.workspaceMaintenanceRuns.findFirst({
            where: and(
              eq(workspaceMaintenanceRuns.id, cursorId),
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "finances"),
            ),
          })) ??
          (await db.query.financeMaintenanceRuns.findFirst({
            where: and(
              eq(financeMaintenanceRuns.id, cursorId),
              eq(financeMaintenanceRuns.userId, userId),
            ),
          })))
        : null;
      if (query.cursor && !cursor)
        throw new AppError("not_found", "The Finance history cursor was not found.");
      // Keep PostgreSQL microseconds through pagination; JS Date truncates them.
      const cursorTime = cursorId
        ? sql`(SELECT created_at FROM workspace_maintenance_runs WHERE id = ${cursorId} AND user_id = ${userId} AND domain = 'finances' UNION ALL SELECT created_at FROM finance_maintenance_runs WHERE id = ${cursorId} AND user_id = ${userId} LIMIT 1)`
        : null;
      const rows = await db
        .select({
          ...getTableColumns(workspaceMaintenanceRuns),
          sortTimestamp: sql<string>`to_char(${workspaceMaintenanceRuns.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')`,
        })
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.userId, userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
            query.status ? eq(workspaceMaintenanceRuns.status, query.status) : undefined,
            cursor && cursorTime
              ? or(
                  lt(workspaceMaintenanceRuns.createdAt, cursorTime),
                  and(
                    eq(workspaceMaintenanceRuns.createdAt, cursorTime),
                    lt(workspaceMaintenanceRuns.id, cursor.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(workspaceMaintenanceRuns.createdAt), desc(workspaceMaintenanceRuns.id))
        .limit(query.limit + 1);
      const legacy = query.status
        ? []
        : await db
            .select({
              ...getTableColumns(financeMaintenanceRuns),
              sortTimestamp: sql<string>`to_char(${financeMaintenanceRuns.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US')`,
            })
            .from(financeMaintenanceRuns)
            .where(
              and(
                eq(financeMaintenanceRuns.userId, userId),
                cursor && cursorTime
                  ? or(
                      lt(financeMaintenanceRuns.createdAt, cursorTime),
                      and(
                        eq(financeMaintenanceRuns.createdAt, cursorTime),
                        lt(financeMaintenanceRuns.id, cursor.id),
                      ),
                    )
                  : undefined,
              ),
            )
            .orderBy(desc(financeMaintenanceRuns.createdAt), desc(financeMaintenanceRuns.id))
            .limit(query.limit + 1);
      const all = [
        ...rows.map((row) => ({
          id: row.id,
          sortTimestamp: row.sortTimestamp,
          value: () => payload(userId, runValue(row)),
        })),
        ...legacy.map((row) => ({
          id: row.id,
          sortTimestamp: row.sortTimestamp,
          value: () => payload(userId, null, historicalRecovery(row)),
        })),
      ].sort(
        (a, b) =>
          (a.sortTimestamp < b.sortTimestamp ? 1 : a.sortTimestamp > b.sortTimestamp ? -1 : 0) ||
          (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      );
      const page = all.slice(0, query.limit);
      return {
        items: await Promise.all(page.map((row) => row.value())),
        nextCursor: all.length > query.limit ? (page.at(-1)?.id ?? null) : null,
      };
    },
    async recoverAcceptedWork(limit = 5) {
      const rows = await db
        .selectDistinct({
          userId: workspaceMaintenanceRuns.userId,
          id: workspaceMaintenanceRuns.id,
          updatedAt: workspaceMaintenanceRuns.updatedAt,
          attemptTimestamp: sql<string>`${workspaceMaintenanceRuns.updatedAt}::text`,
        })
        .from(workspaceMaintenanceRuns)
        .innerJoin(
          financeLedgerChallenges,
          and(
            eq(financeLedgerChallenges.runId, workspaceMaintenanceRuns.id),
            eq(financeLedgerChallenges.userId, workspaceMaintenanceRuns.userId),
            eq(financeLedgerChallenges.state, "resolved"),
            sql`${financeLedgerChallenges.candidateId}::text = ${workspaceMaintenanceRuns.checkpoint}->>'candidateId'`,
            sql`${financeLedgerChallenges.candidateRevision} = ${workspaceMaintenanceRuns.checkpoint}->>'revision'`,
          ),
        )
        .innerJoin(
          financeMaintenanceCandidates,
          and(
            eq(financeMaintenanceCandidates.id, financeLedgerChallenges.candidateId),
            eq(financeMaintenanceCandidates.userId, workspaceMaintenanceRuns.userId),
            eq(financeMaintenanceCandidates.runId, workspaceMaintenanceRuns.id),
            eq(financeMaintenanceCandidates.revision, financeLedgerChallenges.candidateRevision),
            eq(financeMaintenanceCandidates.state, "challenged"),
          ),
        )
        .innerJoin(
          workspaceMaintenanceSteps,
          and(
            eq(workspaceMaintenanceSteps.runId, workspaceMaintenanceRuns.id),
            eq(workspaceMaintenanceSteps.stepName, "challenge_resolve"),
            eq(workspaceMaintenanceSteps.status, "completed"),
            sql`${workspaceMaintenanceSteps.safeResult}->>'candidateId' = ${financeMaintenanceCandidates.id}::text`,
            sql`${workspaceMaintenanceSteps.safeResult}->>'candidateRevision' = ${financeMaintenanceCandidates.revision}`,
            sql`${workspaceMaintenanceSteps.safeResult}->>'questions' = '0'`,
          ),
        )
        .where(
          and(
            sql`${workspaceMaintenanceRuns.checkpoint}->>'phase' = 'challenge'`,
            eq(workspaceMaintenanceRuns.domain, "finances"),
            eq(workspaceMaintenanceRuns.status, "awaiting_agent_challenge"),
          ),
        )
        .orderBy(workspaceMaintenanceRuns.updatedAt)
        .limit(limit);
      const recovery = await Promise.allSettled(
        rows.map(async (row) => {
          try {
            return await recoverHandoff(row.userId, row.id);
          } catch (error) {
            // Rotate failing handoffs behind untouched work and retain a safe repair signal.
            await db.transaction(async (tx) => {
              await lock(tx, row.userId);
              await tx
                .update(workspaceMaintenanceRuns)
                .set({
                  updatedAt: sql`GREATEST(NOW(), ${workspaceMaintenanceRuns.updatedAt} + INTERVAL '1 microsecond')`,
                  lastSafeError: {
                    code: "finance_handoff_recovery_failed",
                    message:
                      "The accepted Finance handoff could not be recovered. Resume the run to retry; later runs can still progress.",
                  },
                })
                .where(
                  and(
                    eq(workspaceMaintenanceRuns.id, row.id),
                    eq(workspaceMaintenanceRuns.userId, row.userId),
                    eq(workspaceMaintenanceRuns.status, "awaiting_agent_challenge"),
                    sql`${workspaceMaintenanceRuns.updatedAt} = ${row.attemptTimestamp}::timestamptz`,
                  ),
                );
            });
            throw error;
          }
        }),
      );
      const sessions = await db
        .select({
          userId: financeSetupSessions.userId,
          runId: financeSetupSessions.canonicalMaintenanceRunId,
        })
        .from(financeSetupSessions)
        .innerJoin(
          workspaceMaintenanceRuns,
          eq(workspaceMaintenanceRuns.id, financeSetupSessions.canonicalMaintenanceRunId),
        )
        .where(
          and(
            eq(financeSetupSessions.status, "initial_maintenance"),
            isNotNull(financeSetupSessions.canonicalMaintenanceRunId),
            eq(workspaceMaintenanceRuns.status, "completed"),
          ),
        )
        .limit(100);
      for (const session of sessions)
        if (session.runId) {
          const runId = session.runId;
          await db.transaction(async (tx) => {
            await lock(tx, session.userId);
            const row = await ownedRun(tx, session.userId, runId);
            if (row) await reconcileSetup(tx, row, false);
          });
        }
      return { failedRecoveries: recovery.filter((item) => item.status === "rejected").length };
    },
  };
}
