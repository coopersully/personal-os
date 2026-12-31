import {
  type ApplyFinanceCategorizationsInput,
  classifyFinancePositionGaps,
  type FinanceAccount,
  type FinanceBudgetEvaluationCheckpoint,
  type FinanceCategorizationApplyResult,
  type FinanceCategorizationProposalPage,
  type FinanceMaintenanceCandidateItemDraft,
  type FinanceMaintenanceRun,
  type FinancePersonFactId,
  type FinancePositionEvidence,
  type FinancePositionEvidenceCheckpoint,
  type FinancePositionReadScope,
  type FinanceStatus,
  finalDayOfMonth,
  financeAccountDropped,
  financeBudgetEvaluationCheckpointSchema,
  financeCategoryLabel,
  financePositionEvidenceCheckpointSchema,
  financePositionFactNames,
  type MaintenanceScope,
} from "@personal-os/domain";
import type { WorkspaceMaintenanceService } from "../agents/workspace-maintenance-service.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { financeCandidateActionFingerprint } from "./action-identity.js";
import type { FinanceExecutionFence } from "./execution-binding.js";
import type { FinanceDerivedCompletionClaim } from "./execution-claim-fence.js";
import type { FinanceSyncBatchResult } from "./provider-item-sync-service.js";

export const financeMaintenanceSteps = [
  "preflight",
  "synchronize",
  "reconcile",
  "prepare",
  "questions",
  "budget_and_health_projection",
  "challenge_prepare",
  "challenge_resolve",
  "commit_or_queue_review",
  "health_refresh",
  "verify",
  "period_review",
] as const;

/** The candidate-first turn graph used by durable Finance maintenance. */
export const financeCandidateMaintenanceSteps = financeMaintenanceSteps;

type FinanceCandidateMaintenanceStep = (typeof financeCandidateMaintenanceSteps)[number];

type MutationContext = {
  financeExecution?: FinanceExecutionFence;
  maintenance: {
    idempotencyKey: string;
    policy: "approved_rule";
    rulebookVersion: string;
    runId: string;
  };
  maintenanceClaim: { claimId: string; runId: string };
  principal: Principal;
  requestId: string;
};

export type FinanceMaintenanceOperations = {
  backfillTransactionAllocations?: (limit?: number) => Promise<{
    claimed: boolean;
    complete: boolean;
    inserted: number;
    processed: number;
  }>;
  applyApprovedRules: (
    input: ApplyFinanceCategorizationsInput,
    context: MutationContext,
  ) => Promise<FinanceCategorizationApplyResult[]>;
  applyApprovedOneOffs: (
    input: ApplyFinanceCategorizationsInput,
    context: MutationContext,
  ) => Promise<FinanceCategorizationApplyResult[]>;
  proposeOutstandingCategorizations: (
    userId: string,
    scope: MaintenanceScope,
    cursor?: string,
    onProgress?: () => Promise<void>,
  ) => Promise<FinanceCategorizationProposalPage>;
  prepareMaintenanceCandidate?: (input: {
    items: FinanceMaintenanceCandidateItemDraft[];
    runId: string;
    userId: string;
  }) => Promise<{
    candidateId: string;
    fingerprints: string[];
    prepared: number;
    questions: number;
    revision: string;
  }>;
  beginMaintenanceCandidatePreparation: (input: { runId: string; userId: string }) => Promise<{
    candidateId: string;
    complete: boolean;
    cursor: string | null;
    nextOrdinal: number;
  }>;
  appendMaintenanceCandidatePage: (input: {
    cursor: string | null;
    discoveryRevision: string;
    items: FinanceMaintenanceCandidateItemDraft[];
    nextCursor: string | null;
    runId: string;
    userId: string;
  }) => Promise<{
    candidateId: string;
    nextOrdinal: number;
    status: "appended" | "replayed" | "superseded";
  }>;
  finalizeMaintenanceCandidatePreparation: (input: { runId: string; userId: string }) => Promise<{
    candidateId: string;
    fingerprints: string[];
    prepared: number;
    questions: number;
    revision: string;
  }>;
  getMaintenanceCandidateQuestionContexts: (
    userId: string,
    transactionIds: string[],
  ) => Promise<
    Record<
      string,
      {
        reviewCaseId: string;
        reviewReason: string;
        underlyingAction: "reimbursement" | "transaction";
        why: string;
      }
    >
  >;
  projectMaintenanceCandidateQuestionsForUser: (input: {
    candidateId: string;
    candidateRevision: string;
    context: MutationContext;
    runId: string;
    userId: string;
  }) => Promise<{
    created: number;
    /** Questions held back because enough are already waiting on the person. */
    deferred?: number;
    rebuild?: true;
    /** Questions already waiting on the person, kept instead of asked again. */
    reused?: number;
    successorRunId?: string | null;
    total: number;
  }>;
  repairHeuristicTransfersForUser: (
    userId: string,
    scope: MaintenanceScope,
    cursor: string | undefined,
    context: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<{
    complete: boolean;
    inspected: number;
    nextCursor: string | null;
    repaired: number;
  }>;
  reconcileTransfersForUser: (
    userId: string,
    scope: MaintenanceScope,
    context?: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<{ paired: number; transfers: number }>;
  reconcileExactTransfersForUser: (
    userId: string,
    scope: MaintenanceScope,
    context?: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<{ paired: number; transfers: number }>;
  refreshCashflowForUser: (
    userId: string,
    scope: MaintenanceScope,
    context?: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<{ refreshed: boolean }>;
  refreshMaintenanceQuestionsForUser: (
    userId: string,
    scope: MaintenanceScope,
    context?: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<{ created: number; total: number }>;
  syncDueAccountsForUser: (
    userId: string,
    scope: MaintenanceScope,
    context?: MutationContext,
    onProgress?: () => Promise<void>,
  ) => Promise<FinanceSyncBatchResult>;
  summarizeMaintenanceEffectsForRun: (
    userId: string,
    runId: string,
  ) => Promise<{
    categorizations: number;
    duplicateActions: number;
    heuristicTransfersRepaired?: number;
    questionStepCreations?: number;
    questions?: number;
    transfers: number;
  }>;
};

type FinanceStatusReader = {
  getFinanceStatus: (userId: string, scope: MaintenanceScope) => Promise<FinanceStatus>;
};

type Options = {
  actions: {
    resumeFinanceMaintenanceControl?: (
      input: import("@personal-os/domain").FinanceMaintenanceControlInput,
      claimId: string,
    ) => Promise<{ state: "continue" | "released" | "reconciliation_required"; reason?: string }>;
    getMaintenanceExecutionFence?: (
      userId: string,
      runId: string,
    ) => Promise<{
      currentActorId: string;
      bindingRevision: string;
      candidateId: string;
      candidateRevision: string;
    } | null>;
    settleFinanceMaintenanceCandidate: (
      candidateId: string,
      expectedRevision: string,
      context: {
        principal: Principal;
        requestId: string;
        financeExecution?: { currentActorId: string; bindingRevision: string };
      },
    ) => Promise<unknown>;
  };
  budget: {
    evaluateMaintenance: (
      userId: string,
      position: FinancePositionEvidence,
    ) => Promise<FinanceBudgetEvaluationCheckpoint>;
  };
  challenge: {
    prepare: (userId: string, runId: string, candidateId: string) => Promise<{ id: string }>;
    resolve: (
      userId: string,
      runId: string,
      controlClaim?: FinanceDerivedCompletionClaim,
    ) => Promise<{
      candidateId: string;
      candidateRevision: string | undefined;
      questions: number;
      submittingAgentId?: string | null;
    }>;
  };
  finances: FinanceMaintenanceOperations;
  maintenance: WorkspaceMaintenanceService;
  now: () => Date;
  periodReviews: {
    createForRun: (
      userId: string,
      runId: string,
      position: FinancePositionEvidenceCheckpoint,
      completionClaim?: FinanceDerivedCompletionClaim,
    ) => Promise<{ id: string; status: string }>;
  };
  position: {
    readPosition: (
      userId: string,
      scope: FinancePositionReadScope,
    ) => Promise<FinancePositionEvidence>;
    /** Cheap preflight check of owner-only facts; absent means "check at projection only". */
    readMissingPersonFacts?: (userId: string) => Promise<FinancePersonFactId[]>;
  };
  /** Keeps one open question per missing or inferred owner-only fact; reused across runs. */
  personFactQuestions?: {
    raise: (
      userId: string,
      missing: readonly FinancePersonFactId[],
    ) => Promise<{
      missing?: FinancePersonFactId[];
      questionIds: string[];
      questionIdsByFact?: Partial<Record<FinancePersonFactId, string>>;
      /** Facts only inferred when the questions reconciled, aligned with inferredQuestionIds. */
      inferred?: FinancePersonFactId[];
      inferredQuestionIds?: string[];
      created: number;
      reused: number;
      resolved: number;
    }>;
  };
  /**
   * Fills owner-only facts nobody has set with nohmi's estimate before preflight decides whether
   * the run must end with questions. Optional so older composition still asks.
   */
  personFacts?: {
    inferMissing: (
      userId: string,
    ) => Promise<{ missing: FinancePersonFactId[]; inferred: FinancePersonFactId[] }>;
  };
  status: FinanceStatusReader;
  /** Records today's forecast and scores ended ones; optional so older composition still runs. */
  forecasts?: {
    recordAndScoreFinanceForecasts: (userId: string, at: Date) => Promise<unknown>;
  };
};

export type FinanceMaintenanceDispatchBatchResult = {
  attempted: number;
  claimed: number;
  runs: FinanceMaintenanceRun[];
};

/** The rules a run started under changed; its replacement is already queued. */
export const financeRulebookChangedCode = "finance_rulebook_changed";

class FinanceRulebookChangedError extends Error {
  public constructor(public readonly currentRulebookVersion: string) {
    super("The Finance rulebook changed while maintenance was running.");
    this.name = "FinanceRulebookChangedError";
  }
}

function mutationContext(
  run: Pick<FinanceMaintenanceRun, "id" | "rulebookVersion" | "userId">,
  step: FinanceCandidateMaintenanceStep,
  claimId: string,
): MutationContext {
  return {
    maintenance: {
      idempotencyKey: `finances:${run.rulebookVersion}:${step}`,
      policy: "approved_rule",
      rulebookVersion: run.rulebookVersion,
      runId: run.id,
    },
    maintenanceClaim: { claimId, runId: run.id },
    principal: {
      actorId: run.userId,
      actorType: "agent",
      scopes: new Set(["finances:read", "finances:write"]),
      userId: run.userId,
    },
    requestId: `maintenance:${run.id}:${step}`,
  };
}

function isEligibleOneOff(
  proposal: FinanceCategorizationProposalPage["items"][number],
): proposal is FinanceCategorizationProposalPage["items"][number] & {
  suggestedCategory: NonNullable<
    FinanceCategorizationProposalPage["items"][number]["suggestedCategory"]
  >;
} {
  return (
    proposal.meetsPolicyThreshold &&
    proposal.suggestedCategory !== null &&
    !proposal.transaction.pending &&
    proposal.transaction.reconciliationStatus !== "candidate" &&
    proposal.transaction.direction !== "transfer"
  );
}

function candidateFingerprint(actionKind: string, input: Record<string, unknown>) {
  return financeCandidateActionFingerprint(actionKind, input);
}

function preparedCandidateItems(
  page: FinanceCategorizationProposalPage,
  questionContexts: Record<
    string,
    {
      reviewCaseId: string;
      reviewReason: string;
      underlyingAction: "reimbursement" | "transaction";
      why: string;
    }
  > = {},
) {
  return page.items.map((proposal) => {
    const sourceRefs = [proposal.source];
    if (!isEligibleOneOff(proposal)) {
      const context = questionContexts[proposal.transaction.id];
      return {
        actionKind: "question" as const,
        disposition: "question" as const,
        evidence: { confidence: proposal.confidence, rationale: proposal.rationale },
        expectedRevision: proposal.transaction.updatedAt,
        fingerprint: candidateFingerprint("question", {
          kind: "question",
          revision: proposal.transaction.updatedAt,
          transactionId: proposal.transaction.id,
        }),
        assumptions: [],
        privatePayload: {
          asOf: proposal.transaction.updatedAt,
          choices: [],
          expectedAnswer: [
            {
              name: "answer",
              nullable: false,
              required: true,
              type:
                context?.underlyingAction === "reimbursement"
                  ? ("object" as const)
                  : ("string" as const),
            },
          ],
          prompt:
            context?.underlyingAction === "reimbursement"
              ? `Is ${proposal.transaction.merchant} personal or reimbursable?`
              : `How should ${proposal.transaction.merchant} be recorded?`,
          transactionId: proposal.transaction.id,
          reviewCaseId: context?.reviewCaseId ?? null,
          reviewReason: context?.reviewReason ?? null,
          underlyingAction: context?.underlyingAction ?? ("categorization" as const),
          why: context?.why ?? proposal.rationale,
        },
        safeChanges: [
          {
            entityId: proposal.transaction.id,
            entityType: "finance_transaction",
            summary: `Answer the Finance question for ${proposal.transaction.merchant}.`,
          },
        ],
        sourceRefs,
      };
    }
    const input = {
      decisions: [
        {
          categoryId: proposal.suggestedCategory.id,
          confidence: proposal.confidence,
          expectedTransactionUpdatedAt: proposal.transaction.updatedAt,
          learnMerchant: "never" as const,
          rationale: proposal.rationale,
          transactionId: proposal.transaction.id,
        },
      ],
    };
    return {
      actionKind: "categorization" as const,
      disposition: "prepared" as const,
      evidence: { confidence: proposal.confidence, rationale: proposal.rationale },
      expectedRevision: proposal.transaction.updatedAt,
      fingerprint: candidateFingerprint("categorization", input),
      assumptions: [],
      privatePayload: { actionKind: "categorization" as const, input },
      safeChanges: [
        {
          entityId: proposal.transaction.id,
          entityType: "finance_transaction",
          summary: `Categorize ${proposal.transaction.merchant} as ${financeCategoryLabel(proposal.suggestedCategory.name)}.`,
        },
      ],
      sourceRefs,
    };
  });
}

function errorCode(error: unknown): string {
  return error instanceof AppError ? error.code : "finance_maintenance_failed";
}

function safeErrorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  return "Finance maintenance could not finish this step.";
}

function positionScopeFor(
  scope: MaintenanceScope,
  observed: FinanceStatus,
): FinancePositionReadScope | null {
  if (scope.type === "target") return null;
  if (scope.type === "window") {
    return { from: scope.start, through: scope.end };
  }
  const month = observed.details.budget.month;
  return {
    from: `${month}-01`,
    through: finalDayOfMonth(month),
  };
}

function checkpointForPosition(
  position: FinancePositionEvidence,
): FinancePositionEvidenceCheckpoint {
  return financePositionEvidenceCheckpointSchema.parse({
    revision: position.revision,
    scope: position.scope,
    facts: Object.fromEntries(
      financePositionFactNames.map((name) => [
        name,
        { quality: position[name].quality, reasons: position[name].reasons },
      ]),
    ),
  });
}

/**
 * Evidence that is unavailable for a reason other than a missing owner-only fact. Facts that
 * wait on an account the bank stopped sharing stay unavailable without stopping the run.
 */
function positionFactsUnavailable(
  position: FinancePositionEvidenceCheckpoint,
  waitingOnAccounts: readonly string[],
): boolean {
  return classifyFinancePositionGaps(position.facts).unavailableEvidence.some(
    (fact) => !waitingOnAccounts.includes(fact),
  );
}

const positionFactsByAccountKind: Record<FinanceAccount["kind"], readonly string[]> = {
  cash: ["cash", "pendingExposure", "spendable", "netWorth"],
  debt: ["debt", "netWorth"],
  investment: ["investments", "netWorth"],
  other: ["netWorth"],
};

/**
 * Position facts nobody can know until the person says "closed" or "reconnect". A fact another
 * account also leaves without a usable balance is not one of them: that evidence still blocks.
 */
function factsWaitingOnAccounts(observed: FinanceStatus): string[] {
  const planning = observed.details.accounts.items.filter((account) => account.includeInPlanning);
  const factsOf = (accounts: typeof planning) =>
    new Set(accounts.flatMap((account) => positionFactsByAccountKind[account.kind]));
  const waiting = factsOf(planning.filter(financeAccountDropped));
  const missing = factsOf(
    planning.filter(
      (account) =>
        !financeAccountDropped(account) &&
        (account.balance === null ||
          account.currencyCode !== "USD" ||
          account.ownershipType === "unknown" ||
          account.ownershipShare == null),
    ),
  );
  return [...waiting].filter((fact) => !missing.has(fact)).toSorted();
}

function missingPersonFactsOf(position: FinancePositionEvidenceCheckpoint): FinancePersonFactId[] {
  return classifyFinancePositionGaps(position.facts).missingPersonFacts;
}

/** Recovery naming the next step when only what is left to spend waits on the person. */
export const financeNeedsConfirmationCode = "needs_confirmation";

/** Recovery naming the next step when only owner-only facts are missing. */
export const financeNeedsPersonFactsCode = "needs_person_facts";

type PersonFactsRecord = {
  missing: FinancePersonFactId[];
  questionIds?: string[];
  /** Facts upkeep is using as nohmi's estimate, each with an open confirm-or-correct question. */
  inferred?: FinancePersonFactId[];
  inferredQuestionIds?: string[];
  questionIdsByFact?: Partial<Record<FinancePersonFactId, string>>;
};

export function personFactsFromRecords(
  records: Awaited<ReturnType<WorkspaceMaintenanceService["listStepRecords"]>>,
): PersonFactsRecord | null {
  for (const step of ["budget_and_health_projection", "preflight"] as const) {
    const record = records.find((record) => record.step === step && record.status === "completed");
    const result = record?.result as { personFacts?: PersonFactsRecord } | null | undefined;
    // A completed projection supersedes the preflight view, including cleared gaps.
    if (record && step === "budget_and_health_projection")
      return result?.personFacts?.missing.length ? result.personFacts : null;
    if (result?.personFacts?.missing.length) return result.personFacts;
  }
  return null;
}

const positionFactForPersonFact: Record<FinancePersonFactId, "committed" | "protected"> = {
  commitments: "committed",
  protection_policy: "protected",
};

/**
 * The inferred facts preflight recorded, kept only where the projection's position actually used
 * nohmi's estimate (`inferred_person_fact`). A fact set after preflight is not reported inferred.
 */
function inferredPersonFactsUsed(
  records: Awaited<ReturnType<WorkspaceMaintenanceService["listStepRecords"]>>,
): { facts: FinancePersonFactId[]; questionIds: string[] } | null {
  const recorded = (
    (
      records.find(
        (record) =>
          record.step === "budget_and_health_projection" &&
          record.status === "completed" &&
          (record.result as { inferredPersonFacts?: unknown })?.inferredPersonFacts,
      ) ?? records.find((record) => record.step === "preflight" && record.status === "completed")
    )?.result as
      | {
          inferredPersonFacts?: {
            facts?: FinancePersonFactId[];
            questionIds?: string[];
            questionIdsByFact?: Partial<Record<FinancePersonFactId, string>>;
          };
        }
      | null
      | undefined
  )?.inferredPersonFacts;
  if (!recorded?.facts?.length) return null;
  const projection = records.find(
    (record) => record.step === "budget_and_health_projection" && record.status === "completed",
  )?.result as { position?: unknown } | undefined;
  const parsed = financePositionEvidenceCheckpointSchema.safeParse(projection?.position);
  if (!parsed.success) return null;
  const facts: FinancePersonFactId[] = [];
  const questionIds: string[] = [];
  for (const fact of recorded.facts) {
    const used = parsed.data.facts[positionFactForPersonFact[fact]];
    if (!used?.reasons.includes("inferred_person_fact")) continue;
    facts.push(fact);
    const questionId = recorded.questionIdsByFact?.[fact];
    if (questionId) questionIds.push(questionId);
  }
  return facts.length ? { facts, questionIds } : null;
}

function samePositionIdentity(
  expected: FinancePositionEvidenceCheckpoint,
  observed: FinancePositionEvidenceCheckpoint,
): boolean {
  return (
    observed.revision === expected.revision &&
    observed.scope.from === expected.scope.from &&
    observed.scope.through === expected.scope.through &&
    observed.scope.accountIds.length === expected.scope.accountIds.length &&
    observed.scope.accountIds.every(
      (accountId, index) => accountId === expected.scope.accountIds[index],
    )
  );
}

function positionCheckpointFromRecords(
  records: Awaited<ReturnType<WorkspaceMaintenanceService["listStepRecords"]>>,
): FinancePositionEvidenceCheckpoint {
  const projection = records.find(
    (record) => record.step === "budget_and_health_projection" && record.status === "completed",
  )?.result as { position?: unknown } | undefined;
  const parsed = financePositionEvidenceCheckpointSchema.safeParse(projection?.position);
  if (!parsed.success)
    throw new AppError("conflict", "Canonical Finance position evidence is missing.");
  return parsed.data;
}

function budgetCheckpointFromRecords(
  records: Awaited<ReturnType<WorkspaceMaintenanceService["listStepRecords"]>>,
): FinanceBudgetEvaluationCheckpoint {
  const projection = records.find(
    (record) => record.step === "budget_and_health_projection" && record.status === "completed",
  )?.result as { budget?: unknown } | undefined;
  const parsed = financeBudgetEvaluationCheckpointSchema.safeParse(projection?.budget);
  if (!parsed.success)
    throw new AppError("conflict", "Canonical Finance budget evaluation is missing.");
  return parsed.data;
}

function positionReplayBlock(
  records: Awaited<ReturnType<WorkspaceMaintenanceService["listStepRecords"]>>,
): { code: string; position?: unknown } | null {
  const projectionRecord = records.find(
    (record) => record.step === "budget_and_health_projection" && record.status === "completed",
  );
  if (!projectionRecord) return null;
  const projection = projectionRecord.result as {
    budget?: unknown;
    personFacts?: unknown;
    position?: unknown;
    skipped?: unknown;
    waitingOnAccounts?: string[];
  } | null;
  if (projection?.skipped === financeNeedsPersonFactsCode) return null;
  const parsed = financePositionEvidenceCheckpointSchema.safeParse(projection?.position);
  if (parsed.success) {
    const budget = financeBudgetEvaluationCheckpointSchema.safeParse(projection?.budget);
    const evidenceUnavailable = positionFactsUnavailable(
      parsed.data,
      projection?.waitingOnAccounts ?? [],
    );
    // Missing owner-only facts skip budget evaluation; they are questions, not a block.
    if (!evidenceUnavailable && missingPersonFactsOf(parsed.data).length > 0) return null;
    if (!budget.success) return { code: "finance_budget_evaluation_missing" };
    if (budget.data.state === "unavailable")
      return { code: "finance_budget_evaluation_unavailable", position: parsed.data };
    return evidenceUnavailable
      ? { code: "finance_position_evidence_unavailable", position: parsed.data }
      : null;
  }
  const unavailable = projection?.position as
    | { quality?: unknown; reason?: unknown; scope?: unknown }
    | undefined;
  if (unavailable?.quality === "unavailable" && unavailable.reason === "unsupported_scope") {
    return { code: "finance_position_scope_unsupported", position: unavailable };
  }
  return { code: "finance_position_evidence_missing" };
}

export function createFinanceMaintenanceService({
  actions,
  budget,
  challenge,
  finances,
  maintenance,
  now,
  periodReviews,
  personFactQuestions,
  personFacts,
  position,
  status,
  forecasts,
}: Options) {
  async function settlePersonFactQuestions(
    userId: string,
    missing: FinancePersonFactId[],
    inferred: FinancePersonFactId[] = [],
  ): Promise<PersonFactsRecord> {
    const raised = await personFactQuestions?.raise(userId, missing);
    // The questions reconcile against current fact rows, so their inferred list is the one
    // aligned with inferredQuestionIds.
    const inferredFacts = raised?.inferred ?? inferred;
    return {
      missing: raised?.missing ?? missing,
      questionIds: raised?.questionIds ?? [],
      questionIdsByFact: raised?.questionIdsByFact ?? {},
      ...(inferredFacts.length
        ? { inferred: inferredFacts, inferredQuestionIds: raised?.inferredQuestionIds ?? [] }
        : {}),
    };
  }

  async function currentStatus(userId: string, scope: MaintenanceScope) {
    return status.getFinanceStatus(userId, scope);
  }

  async function assertCurrentRulebook(run: FinanceMaintenanceRun): Promise<FinanceStatus> {
    const observed = await currentStatus(run.userId, run.scope);
    if (observed.details.rulebookVersion !== run.rulebookVersion) {
      throw new FinanceRulebookChangedError(observed.details.rulebookVersion);
    }
    return observed;
  }

  /** `replayed` is this dispatch's own projection, newer than the count its first pass saved. */
  async function resultFor(
    run: FinanceMaintenanceRun,
    verificationStatus: FinanceStatus,
    replayed?: { created: number; deferred?: number; reused?: number },
  ) {
    const records = await maintenance.listStepRecords(run.id);
    const recorded = records.find((record) => record.step === "challenge_resolve")?.result as
      | {
          questionReviewsCreated?: number;
          questionReviewsDeferred?: number;
          questionReviewsReused?: number;
          questionReviewsTotal?: number;
          questions: number;
        }
      | undefined;
    const resolution = replayed
      ? {
          questionReviewsCreated: replayed.created,
          questionReviewsDeferred: replayed.deferred,
          questionReviewsReused: replayed.reused,
        }
      : recorded;
    const questions = records.find((record) => record.step === "questions")?.result as
      | { created?: number; total?: number }
      | undefined;
    const health = records.find((record) => record.step === "health_refresh")?.result as
      | {
          applicability?: "applied" | "not_run" | "skipped_scoped";
          confidence?: FinanceStatus["details"]["health"]["confidence"];
          refreshed?: boolean;
        }
      | undefined;
    const durableEffects = await finances.summarizeMaintenanceEffectsForRun(run.userId, run.id);
    const reportedHealth = health?.applicability
      ? {
          applicability: health.applicability,
          confidence: health.confidence ?? verificationStatus.details.health.confidence,
          refreshed: health.refreshed ?? false,
        }
      : {
          applicability: "not_run" as const,
          confidence: "insufficient" as const,
          refreshed: false,
        };
    return {
      applied: {
        categorizations: durableEffects.categorizations,
        transfers: durableEffects.transfers,
      },
      asOf: now().toISOString(),
      health: reportedHealth,
      questions: {
        created:
          resolution?.questionReviewsCreated ??
          (questions === undefined
            ? (durableEffects?.questionStepCreations ?? durableEffects?.questions ?? 0)
            : (questions.created ?? 0)),
        ...(resolution?.questionReviewsDeferred
          ? { deferred: resolution.questionReviewsDeferred }
          : {}),
        ...(resolution?.questionReviewsReused ? { reused: resolution.questionReviewsReused } : {}),
        total:
          verificationStatus.attention?.activeDecisionCount ??
          verificationStatus.details.review.total,
      },
      verification: {
        duplicateActions: durableEffects.duplicateActions,
        freshness: verificationStatus.freshness.state,
        state: verificationStatus.state,
      },
    };
  }

  async function dispatchRun(runId: string): Promise<FinanceMaintenanceRun | null> {
    const claim = await maintenance.claim(runId, "finances");
    if (!claim) return null;
    const { claimId, run } = claim;
    const executionFence =
      (await actions?.getMaintenanceExecutionFence?.(run.userId, runId)) ?? null;
    let controlOnly = false;
    let derivedCompletionOnly = false;
    if (executionFence && actions.resumeFinanceMaintenanceControl) {
      const control = await actions.resumeFinanceMaintenanceControl(
        {
          kind: "submitted_with_binding",
          runId,
          candidateId: executionFence.candidateId,
          candidateRevision: executionFence.candidateRevision,
          expectedBindingRevision: executionFence.bindingRevision,
        },
        claimId,
      );
      if (control.state === "released") return maintenance.getOwnedRun(run.userId, runId);
      if (control.state === "reconciliation_required")
        return maintenance.releaseForRetry({
          claimId,
          runId,
          code: control.reason ?? "economic_reconciliation_required",
          safeMessage:
            "The exact stored economic receipt requires owner reconciliation; no effects were replayed.",
        });
      controlOnly = control.reason === "control_only_challenge_resolve";
      derivedCompletionOnly = control.reason === "committed_derived_completion";
    }
    const records = await maintenance.listStepRecords(runId);
    const prepared = records.find((record) => record.step === "prepare")?.result as
      | { candidateId: string; questions: number; revision: string }
      | undefined;
    const checkpoint = run.checkpoint as Record<string, unknown> | null;
    const releaseAtChallenge = async (candidate: NonNullable<typeof prepared>) =>
      maintenance.checkpointAndRelease({
        checkpoint: {
          candidateId: candidate.candidateId,
          revision: candidate.revision,
          phase: "challenge",
        },
        claimId,
        runId,
        status: "awaiting_agent_challenge",
      });
    let currentStep: (typeof financeCandidateMaintenanceSteps)[number] = "prepare";
    try {
      const requiredCapabilities = [
        finances.beginMaintenanceCandidatePreparation,
        finances.appendMaintenanceCandidatePage,
        finances.finalizeMaintenanceCandidatePreparation,
        finances.getMaintenanceCandidateQuestionContexts,
        finances.projectMaintenanceCandidateQuestionsForUser,
        finances.reconcileExactTransfersForUser,
        finances.summarizeMaintenanceEffectsForRun,
        finances.refreshCashflowForUser,
        status.getFinanceStatus,
        challenge?.prepare,
        challenge?.resolve,
        actions?.settleFinanceMaintenanceCandidate,
        periodReviews?.createForRun,
        position?.readPosition,
        budget?.evaluateMaintenance,
      ];
      if (requiredCapabilities.some((capability) => typeof capability !== "function")) {
        throw new AppError(
          "invalid_request",
          "A required Finance maintenance capability is unavailable.",
        );
      }
      await assertCurrentRulebook(run);
      const completed = new Set(
        records.filter((record) => record.status === "completed").map((record) => record.step),
      );
      let runPersonFacts = personFactsFromRecords(records);
      const replayBlock = positionReplayBlock(records);
      if (replayBlock) {
        return maintenance.settle({
          claimId,
          result: replayBlock,
          runId,
          status: "blocked",
        });
      }
      if (!derivedCompletionOnly && checkpoint?.phase === "challenge" && prepared)
        return releaseAtChallenge(prepared);
      if (
        derivedCompletionOnly ||
        checkpoint?.phase === "health_refresh" ||
        completed.has("commit_or_queue_review") ||
        completed.has("health_refresh")
      ) {
        let replayedQuestions:
          | Awaited<ReturnType<typeof finances.projectMaintenanceCandidateQuestionsForUser>>
          | undefined;
        const questionResolution = records.find(
          (record) => record.step === "challenge_resolve" && record.status === "completed",
        )?.result as
          | { candidateId: string; candidateRevision?: string; questions: number }
          | undefined;
        if (!derivedCompletionOnly && questionResolution && questionResolution.questions > 0) {
          if (!questionResolution.candidateRevision)
            throw new AppError("conflict", "The challenged Finance candidate is unavailable.");
          replayedQuestions = await finances.projectMaintenanceCandidateQuestionsForUser({
            candidateId: questionResolution.candidateId,
            candidateRevision: questionResolution.candidateRevision,
            context: mutationContext(run, "challenge_resolve", claimId),
            runId,
            userId: run.userId,
          });
          if (replayedQuestions.rebuild)
            return maintenance.getOwnedRun(run.userId, replayedQuestions.successorRunId ?? runId);
        }
        if (!completed.has("health_refresh")) {
          currentStep = "health_refresh";
          await assertCurrentRulebook(run);
          const refreshed = await finances.refreshCashflowForUser(
            run.userId,
            run.scope,
            {
              ...mutationContext(run, "health_refresh", claimId),
              ...(executionFence
                ? {
                    financeExecution: executionFence,
                    principal: {
                      ...mutationContext(run, "health_refresh", claimId).principal,
                      actorId: executionFence.currentActorId,
                      scopes: new Set(),
                    },
                  }
                : {}),
            },
            async () => maintenance.renewClaim({ claimId, runId }).then(() => undefined),
          );
          await maintenance.completeStep({
            claimId,
            idempotencyKey: `finances:${run.rulebookVersion}:health_refresh`,
            result: {
              ...refreshed,
              applicability: run.scope.type === "all_outstanding" ? "applied" : "skipped_scoped",
              confidence: (await assertCurrentRulebook(run)).details.health.confidence,
            },
            runId,
            step: "health_refresh",
          });
          completed.add("health_refresh");
        }
        const observed = await assertCurrentRulebook(run);
        currentStep = "verify";
        if (observed.freshness.blockers.length || observed.state === "blocked")
          return maintenance.settle({
            claimId,
            result: await resultFor(run, observed, replayedQuestions),
            runId,
            status: "blocked",
          });
        if (observed.freshness.state !== "current") {
          if (completed.has("verify")) {
            return maintenance.releaseForRetry({
              claimId,
              code: "finance_source_not_current",
              runId,
              safeMessage: "Finance source freshness must recover before verification can settle.",
            });
          }
          throw new AppError("conflict", "Finance source freshness must recover before verify.");
        }
        if (!completed.has("verify") && runPersonFacts) {
          // Position-dependent verification needs the owner-only facts; everything else ran.
          await maintenance.completeStep({
            claimId,
            idempotencyKey: `finances:${run.rulebookVersion}:verify`,
            result: { personFacts: runPersonFacts, state: observed.state },
            runId,
            step: "verify",
          });
          completed.add("verify");
        }
        if (!completed.has("period_review") && runPersonFacts) {
          // A period review would claim the period maintained from a partial position.
          await maintenance.completeStep({
            claimId,
            idempotencyKey: `finances:${run.rulebookVersion}:period_review`,
            result: { missingFacts: runPersonFacts.missing, skipped: financeNeedsPersonFactsCode },
            runId,
            step: "period_review",
          });
          completed.add("period_review");
        }
        if (!completed.has("verify")) {
          const positionCheckpoint = positionCheckpointFromRecords(records);
          const budgetCheckpoint = budgetCheckpointFromRecords(records);
          const currentPositionEvidence = await position.readPosition(
            run.userId,
            positionCheckpoint.scope,
          );
          const currentPosition = checkpointForPosition(currentPositionEvidence);
          if (positionFactsUnavailable(currentPosition, factsWaitingOnAccounts(observed))) {
            return maintenance.settle({
              claimId,
              result: {
                code: "finance_position_evidence_unavailable",
                position: currentPosition,
              },
              runId,
              status: "blocked",
            });
          }
          if (!samePositionIdentity(positionCheckpoint, currentPosition)) {
            return maintenance.settle({
              claimId,
              result: {
                code: "finance_position_evidence_changed",
                position: currentPosition,
              },
              runId,
              status: "blocked",
            });
          }
          const currentBudget = await budget.evaluateMaintenance(
            run.userId,
            currentPositionEvidence,
          );
          if (currentBudget.state === "unavailable")
            return maintenance.settle({
              claimId,
              result: { code: "finance_budget_evaluation_unavailable", budget: currentBudget },
              runId,
              status: "blocked",
            });
          if (JSON.stringify(currentBudget) !== JSON.stringify(budgetCheckpoint))
            return maintenance.settle({
              claimId,
              result: { code: "finance_budget_evaluation_changed", budget: currentBudget },
              runId,
              status: "blocked",
            });
          await maintenance.completeStep({
            claimId,
            idempotencyKey: `finances:${run.rulebookVersion}:verify`,
            result: {
              budget: budgetCheckpoint,
              position: positionCheckpoint,
              state: observed.state,
            },
            runId,
            step: "verify",
          });
          completed.add("verify");
        }
        if (!completed.has("period_review")) {
          currentStep = "period_review";
          const positionCheckpoint = positionCheckpointFromRecords(records);
          const budgetCheckpoint = budgetCheckpointFromRecords(records);
          const currentPositionEvidence = await position.readPosition(
            run.userId,
            positionCheckpoint.scope,
          );
          const currentPosition = checkpointForPosition(currentPositionEvidence);
          const currentBudget = await budget.evaluateMaintenance(
            run.userId,
            currentPositionEvidence,
          );
          if (
            positionFactsUnavailable(currentPosition, factsWaitingOnAccounts(observed)) ||
            !samePositionIdentity(positionCheckpoint, currentPosition) ||
            currentBudget.state === "unavailable" ||
            JSON.stringify(currentBudget) !== JSON.stringify(budgetCheckpoint)
          )
            return maintenance.settle({
              claimId,
              result: {
                code: "finance_canonical_evidence_changed",
                budget: currentBudget,
                position: currentPosition,
              },
              runId,
              status: "blocked",
            });
          const periodReview = executionFence
            ? await periodReviews.createForRun(run.userId, runId, positionCheckpoint, {
                claimId,
                financeExecution: executionFence,
              })
            : await periodReviews.createForRun(run.userId, runId, positionCheckpoint);
          await maintenance.completeStep({
            claimId,
            idempotencyKey: `finances:${run.rulebookVersion}:period_review`,
            result: { id: periodReview.id, status: periodReview.status },
            runId,
            step: "period_review",
          });
        }
        const result = await resultFor(run, observed, replayedQuestions);
        try {
          await forecasts?.recordAndScoreFinanceForecasts(run.userId, now());
        } catch {
          // Forecast scoring is evidence, not upkeep: unscored rows stay durable and the next
          // completed pass retries them, so a failure here must not fail the person's upkeep.
        }
        if (runPersonFacts)
          return maintenance.settle({
            claimId,
            result: {
              ...result,
              code: financeNeedsPersonFactsCode,
              missingFacts: runPersonFacts.missing,
              personFacts: runPersonFacts,
              recovery: financeNeedsPersonFactsCode,
            },
            runId,
            status: "completed_with_questions",
          });
        // Upkeep completed on nohmi's estimate of these facts; their questions stay open.
        const inferredPersonFacts = inferredPersonFactsUsed(records);
        // A figure nohmi withholds until the person confirms something is a question, not a failure.
        const { confirmations } = classifyFinancePositionGaps(
          positionCheckpointFromRecords(records).facts,
        );
        return maintenance.settle({
          claimId,
          result: {
            ...result,
            ...(inferredPersonFacts ? { inferredPersonFacts } : {}),
            ...(confirmations.length
              ? {
                  code: financeNeedsConfirmationCode,
                  confirmations,
                  recovery: financeNeedsConfirmationCode,
                }
              : {}),
          },
          runId,
          status:
            confirmations.length || result.questions.total > 0
              ? "completed_with_questions"
              : "completed",
        });
      }
      for (const step of financeCandidateMaintenanceSteps) {
        if (completed.has(step) && step !== "challenge_resolve") continue;
        currentStep = step;
        if (controlOnly && !["questions", "challenge_prepare", "challenge_resolve"].includes(step))
          return maintenance.releaseForRetry({
            claimId,
            runId,
            code: "finance_authorization_control_pending",
            safeMessage:
              "Resume the saved candidate authorization before additional maintenance work.",
          });
        const idempotencyKey = `finances:${run.rulebookVersion}:${step}`;
        if (step === "preflight") {
          const allocationBackfill = finances.backfillTransactionAllocations
            ? await finances.backfillTransactionAllocations(100)
            : null;
          const observed = await assertCurrentRulebook(run);
          // Owner-only facts are known before any expensive work. Ask for them now so the
          // position step can be skipped instead of discovered missing at the end.
          // Facts nobody has set get nohmi's estimate first, so upkeep completes on it and only
          // keeps a confirm-or-correct question open instead of ending with questions.
          const inferredPersonFacts = personFacts
            ? (await personFacts.inferMissing(run.userId)).inferred
            : [];
          const missingPersonFacts = position.readMissingPersonFacts
            ? await position.readMissingPersonFacts(run.userId)
            : null;
          const preflightPersonFacts =
            missingPersonFacts === null
              ? null
              : await settlePersonFactQuestions(
                  run.userId,
                  missingPersonFacts,
                  inferredPersonFacts.filter((fact) => !missingPersonFacts.includes(fact)),
                );
          runPersonFacts = preflightPersonFacts?.missing.length ? preflightPersonFacts : null;
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: {
              allocationBackfill,
              asOf: observed.asOf,
              freshness: observed.freshness.state,
              ...(runPersonFacts ? { personFacts: runPersonFacts } : {}),
              ...(!runPersonFacts && preflightPersonFacts?.inferred?.length
                ? {
                    inferredPersonFacts: {
                      questionIdsByFact: preflightPersonFacts.questionIdsByFact,
                      facts: preflightPersonFacts.inferred,
                      questionIds: preflightPersonFacts.inferredQuestionIds ?? [],
                    },
                  }
                : {}),
            },
            runId,
            step,
          });
          continue;
        }
        if (step === "synchronize") {
          await assertCurrentRulebook(run);
          const synchronized = await finances.syncDueAccountsForUser(
            run.userId,
            run.scope,
            mutationContext(run, step, claimId),
            async () => maintenance.renewClaim({ claimId, runId }).then(() => undefined),
          );
          const observed = await currentStatus(run.userId, run.scope);
          if (observed.freshness.blockers.length || observed.state === "blocked") {
            return maintenance.settle({
              claimId,
              result: await resultFor(run, observed),
              runId,
              status: "blocked",
            });
          }
          if (
            synchronized.failed ||
            synchronized.skipped ||
            observed.freshness.state !== "current"
          ) {
            throw new AppError(
              "conflict",
              "Finance synchronization is incomplete and will be retried.",
            );
          }
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: synchronized,
            runId,
            step,
          });
          continue;
        }
        if (step === "reconcile") {
          await assertCurrentRulebook(run);
          const reconciled = await finances.reconcileExactTransfersForUser(
            run.userId,
            run.scope,
            mutationContext(run, step, claimId),
            async () => maintenance.renewClaim({ claimId, runId }).then(() => undefined),
          );
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: reconciled,
            runId,
            step,
          });
          continue;
        }
        if (step === "prepare") {
          await assertCurrentRulebook(run);
          const preparation = await finances.beginMaintenanceCandidatePreparation({
            runId,
            userId: run.userId,
          });
          if (preparation.complete) {
            const candidate = await finances.finalizeMaintenanceCandidatePreparation({
              runId,
              userId: run.userId,
            });
            await maintenance.completeStep({
              claimId,
              idempotencyKey,
              result: {
                candidateId: candidate.candidateId,
                prepared: candidate.prepared,
                questions: candidate.questions,
                revision: candidate.revision,
              },
              runId,
              step,
            });
            continue;
          }
          const page = await finances.proposeOutstandingCategorizations(
            run.userId,
            run.scope,
            preparation.cursor ?? undefined,
            async () => maintenance.renewClaim({ claimId, runId }).then(() => undefined),
          );
          const questionContexts = await finances.getMaintenanceCandidateQuestionContexts(
            run.userId,
            page.items.map((item) => item.transaction.id),
          );
          const items = preparedCandidateItems(page, questionContexts);
          const appended = await finances.appendMaintenanceCandidatePage({
            cursor: preparation.cursor,
            discoveryRevision: candidateFingerprint("candidate_page", {
              items: page.items.map((item) => [
                item.source,
                item.transaction.id,
                item.transaction.updatedAt,
              ]),
            }),
            items,
            nextCursor: page.nextCursor,
            runId,
            userId: run.userId,
          });
          if (appended.status === "superseded") {
            return maintenance.checkpointAndRelease({
              checkpoint: { phase: "prepare", restarted: true },
              claimId,
              runId,
            });
          }
          if (page.nextCursor) {
            return maintenance.checkpointAndRelease({
              checkpoint: {
                candidateId: appended.candidateId,
                cursor: page.nextCursor,
                nextOrdinal: appended.nextOrdinal,
                phase: "prepare",
              },
              claimId,
              runId,
            });
          }
          const candidate = await finances.finalizeMaintenanceCandidatePreparation({
            runId,
            userId: run.userId,
          });
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: {
              candidateId: candidate.candidateId,
              prepared: candidate.prepared,
              questions: candidate.questions,
              revision: candidate.revision,
            },
            runId,
            step,
          });
          continue;
        }
        if (step === "questions") {
          await assertCurrentRulebook(run);
          const candidate = (await maintenance.listStepRecords(runId)).find(
            (record) => record.step === "prepare",
          )?.result as { questions?: number } | undefined;
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: { created: 0, total: candidate?.questions ?? 0 },
            runId,
            step,
          });
          continue;
        }
        if (step === "budget_and_health_projection") {
          const observed = await assertCurrentRulebook(run);
          // Synchronization and resumed runs may have changed the evidence since preflight.
          const refreshed = await personFacts?.inferMissing(run.userId);
          const missing = position.readMissingPersonFacts
            ? await position.readMissingPersonFacts(run.userId)
            : refreshed?.missing;
          const refreshedQuestions = missing
            ? await settlePersonFactQuestions(run.userId, missing, refreshed?.inferred)
            : null;
          if (refreshedQuestions)
            runPersonFacts = refreshedQuestions.missing.length ? refreshedQuestions : null;
          const readScope = positionScopeFor(run.scope, observed);
          if (!readScope) {
            const unavailable = {
              quality: "unavailable" as const,
              reason: "unsupported_scope" as const,
              scope: run.scope,
            };
            await maintenance.completeStep({
              claimId,
              idempotencyKey,
              result: { position: unavailable },
              runId,
              step,
            });
            return maintenance.settle({
              claimId,
              result: { code: "finance_position_scope_unsupported", position: unavailable },
              runId,
              status: "blocked",
            });
          }
          if (runPersonFacts) {
            await maintenance.completeStep({
              claimId,
              idempotencyKey,
              result: { personFacts: runPersonFacts, skipped: financeNeedsPersonFactsCode },
              runId,
              step,
            });
            continue;
          }
          let evidence = await position.readPosition(run.userId, readScope);
          let positionCheckpoint = checkpointForPosition(evidence);
          const waitingOnAccounts = factsWaitingOnAccounts(observed);
          const projectedPersonFacts = positionFactsUnavailable(
            positionCheckpoint,
            waitingOnAccounts,
          )
            ? []
            : missingPersonFactsOf(positionCheckpoint);
          if (projectedPersonFacts.length > 0) {
            const reconciled = await settlePersonFactQuestions(run.userId, projectedPersonFacts);
            runPersonFacts = reconciled.missing.length ? reconciled : null;
            if (runPersonFacts) {
              await maintenance.completeStep({
                claimId,
                idempotencyKey,
                result: { personFacts: runPersonFacts, position: positionCheckpoint },
                runId,
                step,
              });
              continue;
            }
            // The owner answered while this position was being read. Refresh once so neither
            // stale missing facts nor unsupported budget figures survive the race.
            evidence = await position.readPosition(run.userId, readScope);
            positionCheckpoint = checkpointForPosition(evidence);
            if (missingPersonFactsOf(positionCheckpoint).length)
              throw new AppError(
                "conflict",
                "Finance facts changed again while refreshing the position. Retry with current evidence.",
              );
          }
          const budgetCheckpoint = await budget.evaluateMaintenance(run.userId, evidence);
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: {
              budget: budgetCheckpoint,
              position: positionCheckpoint,
              ...(waitingOnAccounts.length ? { waitingOnAccounts } : {}),
              ...(refreshedQuestions
                ? {
                    inferredPersonFacts: {
                      facts: refreshedQuestions.inferred ?? [],
                      questionIdsByFact: refreshedQuestions.questionIdsByFact ?? {},
                      questionIds: refreshedQuestions.inferredQuestionIds ?? [],
                    },
                  }
                : {}),
            },
            runId,
            step,
          });
          if (positionFactsUnavailable(positionCheckpoint, waitingOnAccounts)) {
            return maintenance.settle({
              claimId,
              result: {
                code: "finance_position_evidence_unavailable",
                position: positionCheckpoint,
              },
              runId,
              status: "blocked",
            });
          }
          if (budgetCheckpoint.state === "unavailable") {
            return maintenance.settle({
              claimId,
              result: {
                budget: budgetCheckpoint,
                code: "finance_budget_evaluation_unavailable",
              },
              runId,
              status: "blocked",
            });
          }
          continue;
        }
        if (step === "challenge_prepare") {
          await assertCurrentRulebook(run);
          const candidate = (await maintenance.listStepRecords(runId)).find(
            (record) => record.step === "prepare",
          )?.result as NonNullable<typeof prepared> | undefined;
          if (!candidate)
            throw new AppError("conflict", "Finance candidate preparation is missing.");
          const preparedChallenge = await challenge.prepare(
            run.userId,
            runId,
            candidate.candidateId,
          );
          await maintenance.completeStep({
            claimId,
            idempotencyKey,
            result: {
              candidateId: candidate.candidateId,
              challengeId: preparedChallenge.id,
              revision: candidate.revision,
            },
            runId,
            step,
          });
          return releaseAtChallenge(candidate);
        }
        if (step === "challenge_resolve") {
          await assertCurrentRulebook(run);
          const resolution = completed.has("challenge_resolve")
            ? (records.find((record) => record.step === "challenge_resolve")?.result as Awaited<
                ReturnType<Options["challenge"]["resolve"]>
              >)
            : executionFence
              ? await challenge.resolve(run.userId, runId, {
                  claimId,
                  financeExecution: executionFence,
                })
              : await challenge.resolve(run.userId, runId);
          if (!resolution.candidateRevision)
            throw new AppError("conflict", "The challenged Finance candidate is unavailable.");
          const projectedQuestions =
            resolution.questions > 0
              ? await finances.projectMaintenanceCandidateQuestionsForUser({
                  candidateId: resolution.candidateId,
                  candidateRevision: resolution.candidateRevision,
                  context: {
                    ...mutationContext(run, step, claimId),
                    ...(executionFence ? { financeExecution: executionFence } : {}),
                  },
                  runId,
                  userId: run.userId,
                })
              : { created: 0, total: 0 };
          if (projectedQuestions.rebuild)
            return maintenance.getOwnedRun(run.userId, projectedQuestions.successorRunId ?? runId);
          if (!completed.has("challenge_resolve")) {
            await maintenance.completeStep({
              claimId,
              idempotencyKey,
              result: {
                ...resolution,
                questionReviewsCreated: projectedQuestions.created,
                ...(projectedQuestions.deferred
                  ? { questionReviewsDeferred: projectedQuestions.deferred }
                  : {}),
                ...(projectedQuestions.reused
                  ? { questionReviewsReused: projectedQuestions.reused }
                  : {}),
                questionReviewsTotal: projectedQuestions.total,
              },
              runId,
              step,
            });
          }
          if (resolution.questions > 0) {
            await maintenance.completeStep({
              claimId,
              idempotencyKey: `finances:${run.rulebookVersion}:commit_or_queue_review`,
              result: { applied: false, questions: resolution.questions },
              runId,
              step: "commit_or_queue_review",
            });
            return maintenance.checkpointAndRelease({
              checkpoint: { candidateId: resolution.candidateId, phase: "health_refresh" },
              claimId,
              runId,
            });
          }
          await maintenance.checkpointAndRelease({
            checkpoint: {
              candidateId: resolution.candidateId,
              phase: "challenge",
              revision: resolution.candidateRevision,
            },
            claimId,
            runId,
            status: "awaiting_agent_challenge",
          });
          if (controlOnly) return maintenance.getOwnedRun(run.userId, runId);
          await actions.settleFinanceMaintenanceCandidate(
            resolution.candidateId,
            resolution.candidateRevision,
            {
              principal: {
                actorId:
                  executionFence?.currentActorId ??
                  resolution.submittingAgentId ??
                  "finance-maintenance-agent",
                actorType: "agent",
                scopes: new Set(["finances:maintain", "finances:write"]),
                userId: run.userId,
              },
              requestId: `finance-maintenance-settle:${runId}`,
              ...(executionFence ? { financeExecution: executionFence } : {}),
            },
          );
          return maintenance.getOwnedRun(run.userId, runId);
        }
        return maintenance.getOwnedRun(run.userId, runId);
      }
      if (prepared) return releaseAtChallenge(prepared);
      return maintenance.getOwnedRun(run.userId, runId);
    } catch (error) {
      if (error instanceof FinanceRulebookChangedError) {
        const settled = await maintenance.settle({
          claimId,
          result: { code: financeRulebookChangedCode, message: error.message },
          runId,
          status: "failed_terminal",
        });
        // The person approved a budget or changed a rule. Start over under the new one, unless
        // someone already has. The same host keeps it: a run with no host waits for a check that
        // no scheduled agent is allowed to make.
        await maintenance
          .createOrResume(
            run.userId,
            "finances",
            run.scope,
            error.currentRulebookVersion,
            await maintenance.getHostBinding(runId),
          )
          .catch((failure: unknown) => {
            if (!(failure instanceof AppError)) throw failure;
          });
        return settled;
      }
      try {
        await maintenance.failStep({
          claimId,
          code: errorCode(error),
          recoverable: !(
            error instanceof AppError &&
            ["forbidden", "invalid_request", "not_found"].includes(error.code)
          ),
          runId,
          safeMessage: safeErrorMessage(error),
          step: currentStep,
        });
      } catch {
        // A failed error-recording write must not abort the remaining maintenance batch.
      }
      return maintenance.getOwnedRun(run.userId, runId);
    }
  }

  return {
    async dispatchDue(limit: number): Promise<FinanceMaintenanceDispatchBatchResult> {
      const boundedLimit = Math.max(1, Math.min(5, Math.trunc(limit)));
      const due = await maintenance.listDueRunIds("finances", boundedLimit);
      const runs: FinanceMaintenanceRun[] = [];
      for (const runId of due) {
        const run = await dispatchRun(runId);
        if (run) runs.push(run);
      }
      return { attempted: due.length, claimed: runs.length, runs };
    },
    dispatchRun,
    async getRun(userId: string, runId: string) {
      const run = await maintenance.getOwnedRun(userId, runId);
      if (run.domain !== "finances")
        throw new AppError("not_found", "Finance maintenance run not found.");
      return run;
    },
    async startOrResume(userId: string, scope: MaintenanceScope): Promise<FinanceMaintenanceRun> {
      const observed = await currentStatus(userId, scope);
      const run = await maintenance.createOrResume(
        userId,
        "finances",
        scope,
        observed.details.rulebookVersion,
      );
      if (
        run.status === "blocked" &&
        observed.state !== "blocked" &&
        observed.freshness.blockers.length === 0
      ) {
        const settledCode = (run.settledResult as { code?: unknown } | null)?.code;
        if (
          settledCode === "finance_position_evidence_unavailable" ||
          settledCode === "finance_position_evidence_missing" ||
          settledCode === "finance_position_evidence_changed" ||
          settledCode === "finance_budget_evaluation_unavailable" ||
          settledCode === "finance_budget_evaluation_missing" ||
          settledCode === "finance_budget_evaluation_changed" ||
          settledCode === "finance_canonical_evidence_changed"
        ) {
          return maintenance.restartBlocked({
            expectedRulebookVersion: run.rulebookVersion,
            runId: run.id,
          });
        }
        if (settledCode === "finance_position_scope_unsupported") {
          return run;
        }
        return maintenance.requeue({
          expectedRulebookVersion: run.rulebookVersion,
          expectedStatus: "blocked",
          runId: run.id,
        });
      }
      return run;
    },
  };
}

export type FinanceMaintenanceService = ReturnType<typeof createFinanceMaintenanceService>;
