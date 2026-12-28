import type { ActorType } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { accessTokens, users } from "../accounts.js";
import { automationHostSchedules, workspaceMaintenanceRuns } from "../agents.js";
import { timestamps } from "../columns.js";
import {
  financeCategories,
  financeEconomicEvents,
  financeMerchants,
  financeTransactions,
} from "./ledger.js";

/**
 * The private candidate ledger for a single Finance maintenance run.  A
 * superseded revision is retained for audit/recovery, while the partial index
 * permits only one current candidate for that run.
 */
export const financeMaintenanceCandidates = pgTable(
  "finance_maintenance_candidates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id").notNull(),
    state: text("state")
      .$type<
        | "preparing"
        | "ready_for_challenge"
        | "challenged"
        | "awaiting_approval"
        | "committing"
        | "committed"
        | "superseded"
      >()
      .notNull()
      .default("preparing"),
    revision: text("revision").notNull(),
    projection: jsonb("projection").$type<Record<string, unknown>>().notNull().default({
      budgetActual: null,
      budgetTotal: null,
      budgetVariance: null,
      grossCashSpending: 0,
      matchedReimbursementIncome: 0,
      monthlyCapacity: null,
      personalSpending: 0,
      plannedIncome: 0,
      profileExpectedNetIncome: null,
      questions: 0,
      recurringCommittedOutflow: 0,
      reimbursementsOutstanding: 0,
      workItems: 0,
    }),
    /** The next stable proposal cursor, visible only to the preparer. */
    preparationCursor: text("preparation_cursor"),
    nextOrdinal: integer("next_ordinal").notNull().default(0),
    discoveryRevision: text("discovery_revision"),
    preparationCheckpoint: jsonb("preparation_checkpoint")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_maintenance_candidates_state_check",
      sql`${table.state} IN ('preparing', 'ready_for_challenge', 'challenged', 'awaiting_approval', 'committing', 'committed', 'superseded')`,
    ),
    uniqueIndex("finance_candidate_owner_run_revision_idx").on(
      table.userId,
      table.id,
      table.runId,
      table.revision,
    ),
    check("finance_maintenance_candidates_next_ordinal_check", sql`${table.nextOrdinal} >= 0`),
    uniqueIndex("finance_maintenance_candidates_active_run_idx")
      .on(table.runId)
      .where(sql`${table.state} <> 'superseded'`),
    index("finance_maintenance_candidates_user_state_idx").on(
      table.userId,
      table.state,
      table.updatedAt,
    ),
    foreignKey({
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
      name: "finance_maintenance_candidates_run_user_fk",
    }).onDelete("cascade"),
  ],
);

/** Private prepared actions/questions; public views project only safeChanges. */
export const financeMaintenanceCandidateItems = pgTable(
  "finance_maintenance_candidate_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => financeMaintenanceCandidates.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    actionKind: text("action_kind").notNull(),
    privatePayload: jsonb("private_payload").$type<Record<string, unknown>>().notNull(),
    safeChanges: jsonb("safe_changes")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    sourceRefs: jsonb("source_refs").$type<Array<Record<string, unknown>>>().notNull().default([]),
    expectedRevision: text("expected_revision"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    fingerprint: text("fingerprint").notNull(),
    disposition: text("disposition")
      .$type<"prepared" | "question" | "removed" | "committed">()
      .notNull()
      .default("prepared"),
    ...timestamps,
  },
  (table) => [
    check("finance_maintenance_candidate_items_ordinal_check", sql`${table.ordinal} >= 0`),
    check(
      "finance_maintenance_candidate_items_disposition_check",
      sql`${table.disposition} IN ('prepared', 'question', 'removed', 'committed')`,
    ),
    uniqueIndex("finance_maintenance_candidate_items_candidate_ordinal_idx").on(
      table.candidateId,
      table.ordinal,
    ),
    uniqueIndex("finance_maintenance_candidate_items_candidate_fingerprint_idx").on(
      table.candidateId,
      table.fingerprint,
    ),
    index("finance_maintenance_candidate_items_candidate_disposition_idx").on(
      table.candidateId,
      table.disposition,
      table.ordinal,
    ),
  ],
);

export const financeLedgerChallenges = pgTable(
  "finance_ledger_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => workspaceMaintenanceRuns.id, { onDelete: "cascade" }),
    candidateId: uuid("candidate_id")
      .notNull()
      .references(() => financeMaintenanceCandidates.id, { onDelete: "cascade" }),
    candidateRevision: text("candidate_revision").notNull(),
    rubricVersion: text("rubric_version").notNull(),
    cutoff: timestamp("cutoff", { withTimezone: true }).notNull(),
    state: text("state")
      .$type<"prepared" | "submitted" | "resolved">()
      .notNull()
      .default("prepared"),
    coverage: jsonb("coverage").$type<Record<string, unknown>>().notNull().default({}),
    submittingAgentId: text("submitting_agent_id"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_ledger_challenges_state_check",
      sql`${table.state} IN ('prepared', 'submitted', 'resolved')`,
    ),
    uniqueIndex("finance_ledger_challenges_run_candidate_idx").on(table.runId, table.candidateId),
    index("finance_ledger_challenges_user_state_idx").on(
      table.userId,
      table.state,
      table.updatedAt,
    ),
  ],
);

export const financeLedgerChallengeFindings = pgTable(
  "finance_ledger_challenge_findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => financeLedgerChallenges.id, { onDelete: "cascade" }),
    candidateItemId: uuid("candidate_item_id").references(
      () => financeMaintenanceCandidateItems.id,
      { onDelete: "set null" },
    ),
    kind: text("kind").notNull(),
    severity: text("severity").notNull(),
    sourceRefs: jsonb("source_refs").$type<Array<Record<string, unknown>>>().notNull().default([]),
    evidence: text("evidence").notNull(),
    rationale: text("rationale").notNull(),
    resolution: jsonb("resolution").$type<Record<string, unknown>>().notNull(),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_ledger_challenge_findings_kind_check",
      sql`${table.kind} IN ('correction', 'question', 'blocker', 'observation')`,
    ),
    check(
      "finance_ledger_challenge_findings_severity_check",
      sql`${table.severity} IN ('info', 'warning', 'blocker')`,
    ),
    index("finance_ledger_challenge_findings_challenge_idx").on(table.challengeId, table.createdAt),
  ],
);

export const financePeriodReviews = pgTable(
  "finance_period_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => workspaceMaintenanceRuns.id, { onDelete: "cascade" }),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    cutoff: timestamp("cutoff", { withTimezone: true }).notNull(),
    status: text("status").notNull(),
    report: jsonb("report").$type<Record<string, unknown>>().notNull(),
    sourceIds: jsonb("source_ids").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("finance_period_reviews_period_check", sql`${table.periodStart} <= ${table.periodEnd}`),
    check(
      "finance_period_reviews_status_check",
      sql`${table.status} IN ('completed', 'completed_with_questions')`,
    ),
    uniqueIndex("finance_period_reviews_run_idx").on(table.runId),
    index("finance_period_reviews_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const financeClassificationDecisions = pgTable(
  "finance_classification_decisions",
  {
    retractedAt: timestamp("retracted_at", { withTimezone: true }),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id").references(() => financeMerchants.id, { onDelete: "set null" }),
    categoryId: uuid("category_id").references(() => financeCategories.id, {
      onDelete: "set null",
    }),
    categoryName: text("category_name").notNull(),
    source: text("source").$type<"agent" | "provider" | "rule" | "user">().notNull(),
    confidence: integer("confidence_basis_points").notNull(),
    rationale: text("rationale"),
    outcome: text("outcome").$type<"applied" | "confirmed" | "corrected" | "deferred">().notNull(),
    ...timestamps,
  },
  (table) => [
    index("finance_classification_decisions_transaction_idx").on(table.transactionId),
    index("finance_classification_decisions_merchant_idx").on(table.userId, table.merchantId),
  ],
);

export const financeReviewCases = pgTable(
  "finance_review_cases",
  {
    humanAction: jsonb("human_action")
      .$type<import("@personal-os/domain").FinanceReviewActionState>()
      .notNull()
      .default({ state: "absent" }),
    actionRevision: bigint("action_revision", { mode: "bigint" }).notNull().default(sql`0`),
    contextualRevision: bigint("contextual_revision", { mode: "bigint" }).notNull().default(sql`1`),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    economicEventId: uuid("economic_event_id").references(() => financeEconomicEvents.id, {
      onDelete: "set null",
    }),
    stableKey: text("stable_key").notNull().default(sql`'legacy:' || gen_random_uuid()::text`),
    status: text("status").$type<"deferred" | "open" | "resolved">().notNull().default("open"),
    reason: text("reason")
      .$type<
        | "ambiguous_merchant"
        | "amount_changed"
        | "card_purpose_mismatch"
        | "low_confidence"
        | "one_time"
        | "possible_duplicate"
        | "possible_reimbursement"
        | "possible_transfer"
        | "refund_or_reversal"
        | "unknown_merchant"
      >()
      .notNull()
      .default("low_confidence"),
    reasonCode: text("reason_code")
      .$type<
        | "budget_variance"
        | "card_purpose_mismatch"
        | "category_ambiguity"
        | "merchant_identity"
        | "missing_provenance"
        | "possible_duplicate"
        | "possible_transfer"
        | "profile_fact"
        | "recurring_status"
        | "refund_or_reversal"
        | "reimbursement"
        | "source_freshness"
        | "unusual_amount"
      >()
      .notNull()
      .default("missing_provenance"),
    suggestedCategoryId: uuid("suggested_category_id").references(() => financeCategories.id, {
      onDelete: "set null",
    }),
    rationale: text("rationale"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    proposedResolution: jsonb("proposed_resolution").$type<Record<string, unknown>>(),
    impactAmount: integer("impact_amount_cents").notNull().default(0),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    reopenedFromId: uuid("reopened_from_id").references((): AnyPgColumn => financeReviewCases.id, {
      onDelete: "set null",
    }),
    resolution: jsonb("resolution").$type<Record<string, unknown>>(),
    resolvedByActorType: text("resolved_by_actor_type").$type<ActorType>(),
    resolvedByActorId: text("resolved_by_actor_id"),
    resolutionProvenance: jsonb("resolution_provenance").$type<Record<string, unknown>>(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_review_cases_transaction_idx").on(table.transactionId),
    uniqueIndex("finance_review_cases_action_owner_unique").on(table.userId, table.id),
    uniqueIndex("finance_review_cases_contextual_parent_unique").on(
      table.userId,
      table.id,
      table.transactionId,
    ),
    check("finance_review_cases_contextual_revision_check", sql`${table.contextualRevision} > 0`),
    index("finance_review_cases_user_status_idx").on(table.userId, table.status),
    index("finance_review_cases_user_first_seen_id_idx").on(
      table.userId,
      table.firstSeenAt.desc(),
      table.id.desc(),
    ),
    uniqueIndex("finance_review_cases_active_stable_key_unique")
      .on(table.userId, table.stableKey)
      .where(sql`${table.status} in ('open', 'deferred')`),
    index("finance_review_cases_event_idx").on(table.economicEventId),
    index("finance_review_cases_reopened_idx").on(table.reopenedFromId),
  ],
);

/** Immutable maintenance question issuance history; request UUIDs are never reused. */
export const financeReviewActionRequests = pgTable(
  "finance_review_action_requests",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewCaseId: uuid("review_case_id").notNull(),
    authorityOperationId: uuid("authority_operation_id").notNull(),
    actionRevision: bigint("action_revision", { mode: "bigint" }).notNull(),
    state: text("state").$type<"open" | "consumed" | "withdrawn">().notNull().default("open"),
    terminalOperationId: uuid("terminal_operation_id"),
    request: jsonb("request")
      .$type<import("@personal-os/domain").FinanceReviewActionRequest>()
      .notNull(),
    prompt: text("prompt").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_review_action_requests_owner_unique").on(table.userId, table.id),
    uniqueIndex("finance_review_action_requests_terminal_unique").on(
      table.userId,
      table.terminalOperationId,
    ),
    uniqueIndex("finance_review_action_requests_authority_unique").on(
      table.userId,
      table.authorityOperationId,
    ),
    uniqueIndex("finance_review_action_requests_revision_unique").on(
      table.userId,
      table.reviewCaseId,
      table.actionRevision,
    ),
    foreignKey({
      columns: [table.userId, table.reviewCaseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("cascade"),
  ],
);

/** Answers are evidence, never financial approval. Continuation is persisted atomically here. */
export const financeReviewAnswers = pgTable(
  "finance_review_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewCaseId: uuid("review_case_id").notNull(),
    requestId: uuid("request_id").notNull(),
    operationId: uuid("operation_id").notNull(),
    answeredWorkRevision: bigint("answered_work_revision", { mode: "bigint" }).notNull(),
    answeredActionRevision: bigint("answered_action_revision", { mode: "bigint" }).notNull(),
    resultingWorkRevision: bigint("resulting_work_revision", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    sourceKind: text("source_kind").$type<"app" | "agent" | "sms">().notNull(),
    inboundMessageId: uuid("inbound_message_id"),
    replyBindingId: uuid("reply_binding_id"),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    actorId: text("actor_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_review_answers_operation_unique").on(table.userId, table.operationId),
    uniqueIndex("finance_review_answers_request_unique").on(table.userId, table.requestId),
    uniqueIndex("finance_review_answers_sms_binding_unique").on(table.userId, table.replyBindingId),
    foreignKey({
      columns: [table.userId, table.requestId],
      foreignColumns: [financeReviewActionRequests.userId, financeReviewActionRequests.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId, table.reviewCaseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("cascade"),
    check(
      "finance_review_answers_revision_check",
      sql`${table.answeredWorkRevision}>0 AND ${table.answeredActionRevision}>0 AND ${table.resultingWorkRevision}::numeric=${table.answeredWorkRevision}::numeric+1`,
    ),
  ],
);

export const financeAnswerContinuations = pgTable(
  "finance_answer_continuations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    operationId: uuid("operation_id").notNull(),
    sourceKind: text("source_kind")
      .$type<"maintenance_question" | "manual_question">()
      .notNull()
      .default("maintenance_question"),
    contextualQuestionId: uuid("contextual_question_id"),
    reviewCaseId: uuid("review_case_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    resultingWorkRevision: bigint("resulting_work_revision", { mode: "bigint" }).notNull(),
    state: text("state")
      .$type<"pending" | "accepted" | "completed" | "unavailable">()
      .notNull()
      .default("pending"),
    automationScheduleId: uuid("automation_schedule_id"),
    hostSessionId: text("host_session_id"),
    fireState: text("fire_state")
      .$type<"pending" | "submitting" | "accepted" | "uncertain" | "unavailable">()
      .notNull()
      .default("pending"),
    maintenanceRunId: uuid("maintenance_run_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_answer_continuations_operation_unique").on(
      table.userId,
      table.operationId,
    ),
    foreignKey({
      name: "finance_answer_continuations_host_owner_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check(
      "finance_answer_continuations_fire_state_check",
      sql`${table.fireState} IN ('pending','submitting','accepted','uncertain','unavailable')`,
    ),
  ],
);

/** Read-only evidence retained when a source transaction or account is removed. */
export const financeReviewArchives = pgTable(
  "finance_review_archives",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    context: jsonb("context").$type<Record<string, unknown>>().notNull(),
    questions: jsonb("questions").$type<Record<string, unknown>[]>().notNull(),
    answers: jsonb("answers").$type<Record<string, unknown>[]>().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("finance_review_archives_owner_cursor_idx").on(
      table.userId,
      table.firstSeenAt.desc(),
      table.id.desc(),
    ),
  ],
);

/** Retained historical protocol evidence; live execution uses workspaceMaintenanceRuns. */
export const financeMaintenanceRuns = pgTable(
  "finance_maintenance_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    stage: text("stage")
      .$type<
        | "agent_audit"
        | "agent_reasoning"
        | "deterministic_processing"
        | "failed"
        | "reconciliation"
        | "settled"
        | "superseded"
      >()
      .notNull()
      .default("deterministic_processing"),
    scope: jsonb("scope").$type<Record<string, unknown>>().notNull(),
    canonicalRunId: uuid("canonical_run_id"),
    recovery: jsonb("recovery").$type<{
      legacyRunId: string;
      state: "adopted" | "blocked";
      originalStage: string;
      originalScope: Record<string, unknown>;
      throughDate: string | null;
      reason: string;
    }>(),
    version: integer("version").notNull().default(1),
    error: jsonb("error").$type<Record<string, unknown>>(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_maintenance_runs_user_stage_idx").on(table.userId, table.stage),
    check(
      "finance_maintenance_runs_stage_check",
      sql`${table.stage} IN ('agent_audit', 'agent_reasoning', 'deterministic_processing', 'failed', 'reconciliation', 'settled', 'superseded')`,
    ),
    foreignKey({
      columns: [table.canonicalRunId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
      name: "finance_maintenance_runs_canonical_user_fk",
    }),
    check(
      "finance_maintenance_runs_recovery_check",
      sql`(
      (${table.recovery} IS NULL AND ${table.canonicalRunId} IS NULL AND ${table.stage} <> 'superseded')
      OR (${table.recovery} IS NOT NULL AND ${table.stage} = 'superseded'
        AND ${table.recovery}->>'legacyRunId' = ${table.id}::text
        AND ${table.recovery}->'originalScope' = ${table.scope}
        AND ${table.recovery}->>'originalStage' IN ('deterministic_processing', 'agent_reasoning', 'reconciliation', 'agent_audit')
        AND ((${table.recovery}->>'state' = 'adopted' AND ${table.canonicalRunId} IS NOT NULL)
          OR (${table.recovery}->>'state' = 'blocked' AND ${table.canonicalRunId} IS NULL)))
    ) IS TRUE`,
    ),
  ],
);

export const financeMaintenanceJudgments = pgTable(
  "finance_maintenance_judgments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => financeMaintenanceRuns.id, { onDelete: "cascade" }),
    judgmentKey: text("judgment_key").notNull(),
    type: text("type")
      .$type<"classify_transaction" | "link_transactions" | "needs_user_review">()
      .notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    provenance: jsonb("provenance").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_maintenance_judgments_run_key_idx").on(table.runId, table.judgmentKey),
  ],
);

export const financeAuditFindings = pgTable(
  "finance_audit_findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id")
      .notNull()
      .references(() => financeMaintenanceRuns.id, { onDelete: "cascade" }),
    economicEventId: uuid("economic_event_id")
      .notNull()
      .references(() => financeEconomicEvents.id, { onDelete: "cascade" }),
    stableKey: text("stable_key").notNull(),
    reasonCode: text("reason_code").notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull(),
    impactAmount: integer("impact_amount_cents").notNull(),
    rationale: text("rationale").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_audit_findings_run_stable_key_idx").on(table.runId, table.stableKey),
  ],
);

export const financeMutationRecords = pgTable(
  "finance_mutation_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    operation: text("operation").notNull(),
    requestHash: text("request_hash").notNull(),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    actorId: text("actor_id"),
    status: text("status").$type<"completed" | "failed" | "started">().notNull(),
    response: jsonb("response").$type<Record<string, unknown>>(),
    error: jsonb("error").$type<Record<string, unknown>>(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_mutation_records_user_key_idx").on(table.userId, table.idempotencyKey),
    index("finance_mutation_records_user_operation_idx").on(table.userId, table.operation),
    index("finance_mutation_records_started_lease_idx")
      .on(table.leaseExpiresAt)
      .where(sql`${table.status} = 'started'`),
  ],
);

/**
 * Durable, user-owned approval records for prepared Finance actions. The
 * private payload stays in this Finance-only record; review surfaces receive
 * only the bounded `safeChanges` projection.
 */
export const financeAgentActionReviews = pgTable(
  "finance_agent_action_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestingAgentId: text("requesting_agent_id").notNull(),
    sourceRefs: jsonb("source_refs").$type<Array<Record<string, unknown>>>().notNull().default([]),
    actionKind: text("action_kind").notNull(),
    privatePayload: jsonb("private_payload").$type<Record<string, unknown>>().notNull(),
    safeChanges: jsonb("safe_changes")
      .$type<Array<Record<string, unknown>>>()
      .notNull()
      .default([]),
    semanticTargetKeys: jsonb("semantic_target_keys").$type<string[]>().notNull().default([]),
    maintenanceRunId: uuid("maintenance_run_id").references(() => workspaceMaintenanceRuns.id, {
      onDelete: "set null",
    }),
    expectedRevision: text("expected_revision"),
    fingerprint: text("fingerprint").notNull(),
    status: text("status")
      .$type<"pending" | "applied" | "dismissed" | "superseded">()
      .notNull()
      .default("pending"),
    ...timestamps,
  },
  (table) => [
    index("finance_agent_action_reviews_user_status_idx").on(
      table.userId,
      table.status,
      table.createdAt,
    ),
    uniqueIndex("finance_agent_action_reviews_pending_fingerprint_idx")
      .on(table.userId, table.fingerprint)
      .where(sql`${table.status} = 'pending'`),
    index("finance_agent_action_reviews_target_keys_idx").using("gin", table.semanticTargetKeys),
  ],
);

// Endpoint foreign keys below are DEFERRABLE INITIALLY DEFERRED in migration 0123.
export const financeMaintenanceExecutionBindings = pgTable(
  "finance_maintenance_execution_bindings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id").notNull(),
    candidateId: uuid("candidate_id").notNull(),
    candidateRevision: text("candidate_revision").notNull(),
    submittedFromRevision: text("submitted_from_revision").notNull(),
    submissionFingerprint: text("submission_fingerprint").notNull(),
    originalActorId: uuid("original_actor_id").notNull(),
    currentActorId: uuid("current_actor_id").notNull(),
    bindingRevision: bigint("binding_revision", { mode: "bigint" }).notNull().default(sql`1`),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    automationScheduleId: uuid("automation_schedule_id").notNull(),
    protocolVersion: text("protocol_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_execution_binding_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("finance_execution_binding_candidate_idx").on(
      table.userId,
      table.candidateId,
      table.candidateRevision,
    ),
    foreignKey({
      name: "finance_execution_binding_candidate_fk",
      columns: [table.userId, table.candidateId, table.runId, table.candidateRevision],
      foreignColumns: [
        financeMaintenanceCandidates.userId,
        financeMaintenanceCandidates.id,
        financeMaintenanceCandidates.runId,
        financeMaintenanceCandidates.revision,
      ],
    }),
    foreignKey({
      name: "finance_execution_binding_original_actor_fk",
      columns: [table.userId, table.originalActorId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    foreignKey({
      name: "finance_execution_binding_current_actor_fk",
      columns: [table.userId, table.currentActorId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    foreignKey({
      name: "finance_execution_binding_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check("finance_execution_binding_revision_check", sql`${table.bindingRevision}>0`),
  ],
);

/** Only successful actor refreshes; pending commands use existing actor-bound Finance admission. */
export const financeMaintenanceExecutionReceipts = pgTable(
  "finance_maintenance_execution_receipts",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    bindingId: uuid("binding_id").notNull(),
    fromActorId: uuid("from_actor_id").notNull(),
    toActorId: uuid("to_actor_id").notNull(),
    fromRevision: bigint("from_revision", { mode: "bigint" }).notNull(),
    toRevision: bigint("to_revision", { mode: "bigint" }).notNull(),
    fingerprint: text("fingerprint").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_execution_receipt_binding_revision_idx").on(
      table.userId,
      table.bindingId,
      table.toRevision,
    ),
    foreignKey({
      name: "finance_execution_receipt_binding_fk",
      columns: [table.userId, table.bindingId],
      foreignColumns: [
        financeMaintenanceExecutionBindings.userId,
        financeMaintenanceExecutionBindings.id,
      ],
    }),
    foreignKey({
      name: "finance_execution_receipt_from_actor_fk",
      columns: [table.userId, table.fromActorId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    foreignKey({
      name: "finance_execution_receipt_to_actor_fk",
      columns: [table.userId, table.toActorId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    check(
      "finance_execution_receipt_revision_check",
      sql`${table.fromRevision}>0 AND ${table.toRevision}=${table.fromRevision}+1`,
    ),
  ],
);

/** Exact accepted manifests and atomic per-item receipts for bounded Finance review work. */
export const financeReviewBatchRuns = pgTable(
  "finance_review_batch_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    actorId: text("actor_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    manifest: jsonb("manifest").$type<unknown[]>().notNull(),
    outcomes: jsonb("outcomes").$type<unknown[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_review_batch_runs_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("finance_review_batch_runs_owner_key_unique").on(
      table.userId,
      table.idempotencyKey,
    ),
    index("finance_review_batch_runs_owner_created_idx").on(
      table.userId,
      table.createdAt,
      table.id,
    ),
    check("finance_review_batch_runs_actor_check", sql`${table.actorType} IN ('user', 'agent')`),
    check(
      "finance_review_batch_runs_manifest_check",
      sql`jsonb_typeof(${table.manifest}) = 'array' AND jsonb_array_length(${table.manifest}) BETWEEN 1 AND 100`,
    ),
    check(
      "finance_review_batch_runs_outcomes_check",
      sql`jsonb_typeof(${table.outcomes}) = 'array' AND jsonb_array_length(${table.outcomes}) <= jsonb_array_length(${table.manifest})`,
    ),
  ],
);

/** Durable source-refresh intent; the existing Item scheduler owns provider transport. */
export const financeEvidenceRefreshRequests = pgTable(
  "finance_evidence_refresh_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    period: text("period").notNull(),
    timezone: text("timezone").notNull(),
    sources: jsonb("sources")
      .$type<
        Array<{
          accountId: string;
          accountRevision: string;
          itemId: string | null;
          providerAccountId: string | null;
        }>
      >()
      .notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    nextObservationAt: timestamp("next_observation_at", { withTimezone: true }).notNull(),
    result: jsonb("result")
      .$type<import("@personal-os/domain").FinanceEvidenceRefresh>()
      .default(sql`NULL`),
  },
  (table) => [
    uniqueIndex("finance_evidence_refresh_owner_key").on(table.userId, table.idempotencyKey),
    index("finance_evidence_refresh_pending")
      .on(table.nextObservationAt)
      .where(sql`${table.result} IS NULL`),
  ],
);

/** Immutable before/after effect evidence; corrections append rather than erasing receipts. */
export const financeReviewBatchEffects = pgTable(
  "finance_review_batch_effects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => financeReviewBatchRuns.id, { onDelete: "cascade" }),
    outcomeIndex: integer("outcome_index").notNull(),
    before: jsonb("before").$type<unknown>().notNull(),
    after: jsonb("after").$type<unknown>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    // Whose authority applied this effect. Null predates the column and is never an agent's.
    appliedByActorType: text("applied_by_actor_type").$type<"user" | "agent">(),
    appliedByActorId: text("applied_by_actor_id"),
  },
  (table) => [
    uniqueIndex("finance_batch_effect_unique").on(table.batchId, table.outcomeIndex),
    check(
      "finance_review_batch_effects_applied_by_actor_type_check",
      sql`${table.appliedByActorType} IN ('user','agent')`,
    ),
  ],
);

export const financeReviewBatchCorrections = pgTable(
  "finance_review_batch_corrections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => financeReviewBatchRuns.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    authorizationConnectionId: uuid("authorization_connection_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    outcomeIndexes: jsonb("outcome_indexes").$type<number[]>().notNull(),
    outcomes: jsonb("outcomes").$type<unknown[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_batch_correction_owner_key").on(table.userId, table.idempotencyKey),
  ],
);

/** Exact owner approval is a bounded durable handoff, never a standing agent grant. */
export const financeReviewBatchApprovals = pgTable(
  "finance_review_batch_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    approvedBy: uuid("approved_by").notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    state: text("state")
      .$type<
        | "pending"
        | "running"
        | "completed"
        | "completed_with_exceptions"
        | "cancelled"
        | "expired"
        | "blocked"
      >()
      .notNull()
      .default("pending"),
    claimId: uuid("claim_id"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    failureCode: text("failure_code"),
    attempts: integer("attempts").notNull().default(0),
    failures: integer("failures").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_batch_approval_once_idx").on(table.userId, table.batchId),
    index("finance_batch_approval_due_idx").on(table.state, table.nextAttemptAt),
    foreignKey({
      name: "finance_batch_approval_batch_fk",
      columns: [table.userId, table.batchId],
      foreignColumns: [financeReviewBatchRuns.userId, financeReviewBatchRuns.id],
    }).onDelete("cascade"),
    check(
      "finance_review_batch_approvals_state_check",
      sql`${table.state} IN ('pending','running','completed','completed_with_exceptions','cancelled','expired','blocked')`,
    ),
    check("finance_review_batch_approvals_attempts_check", sql`${table.attempts} >= 0`),
    check("finance_review_batch_approvals_failures_check", sql`${table.failures} >= 0`),
    check("finance_batch_approval_owner", sql`${table.approvedBy} = ${table.userId}`),
    check("finance_batch_approval_expiry", sql`${table.expiresAt} > ${table.approvedAt}`),
  ],
);

/** The owner's durable "no" to a published card. The target row is never rewritten. */
export const financeDecisionDeclines = pgTable(
  "finance_decision_declines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetKind: text("target_kind")
      .$type<"review_batch" | "budget_start_preview" | "review_batch_undo">()
      .notNull(),
    targetId: uuid("target_id").notNull(),
    declinedBy: uuid("declined_by").notNull(),
    declinedAt: timestamp("declined_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_decision_decline_once_idx").on(
      table.userId,
      table.targetKind,
      table.targetId,
    ),
    check(
      "finance_decision_declines_target_kind_check",
      sql`${table.targetKind} IN ('review_batch','budget_start_preview','review_batch_undo')`,
    ),
    check("finance_decision_decline_owner", sql`${table.declinedBy} = ${table.userId}`),
  ],
);
