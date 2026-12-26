import type {
  AccessScope,
  AccountSetupStatus,
  AccountSetupStep,
  AccountSetupWorkspace,
  ActorType,
  AgentAccessDomain,
  AgentAccessWorkItem,
  AgentAccessWorkItemKind,
  AgentAccessWorkItemSummary,
  AgentMutationPolicy,
  AgentRunOutcome,
  AppearanceKind,
  AssistantDomain,
  AttentionItemImportance,
  AttentionItemKind,
  AttentionItemStatus,
  AutomationAccess,
  AutomationHostSchedule,
  AutomationHostSurface,
  AutomationHostTrigger,
  CalendarFinding,
  CalendarFindingEvidence,
  CalendarFindingKind,
  CalendarFindingSeverity,
  CalendarFindingStatus,
  CalendarHealthAssessment,
  CalendarMaintenanceScope,
  CalendarProvider,
  CalendarRecommendation,
  CalendarReviewState,
  CalendarSourceFreshness,
  CloudAgentAccess,
  CloudChangeStatus,
  CloudDetail,
  CloudPart,
  CloudProvider,
  CloudQuestionKind,
  CloudReach,
  ComputerAccessLevel,
  ComputerActionKind,
  ComputerActionStatus,
  ComputerCleanup,
  ComputerKind,
  ComputerPlatform,
  ComputerReading,
  ComputerStorage,
  ComputerWakeAddress,
  ConnectorAccountProvider,
  ConnectorCapabilities,
  ConnectorFailureCategory,
  ConnectorSubscriptionKind,
  ConnectorSubscriptionStatus,
  ConnectorSyncRecovery,
  ConnectorSyncStatus,
  ConnectorSyncTriggerReason,
  CustomAutomationIcon,
  CustomAutomationStep,
  DomainProfile,
  FinanceAccountRole,
  FinanceAttentionSnapshot,
  FinanceBudgetPolicyEvaluation,
  FinanceBudgetPolicyEvaluationInput,
  FinanceBudgetPolicyPlanSnapshot,
  FinanceBudgetPolicyTerms,
  FinanceConversationSendInput,
  FinanceHumanWorkRef,
  FinanceInstitutionBranding,
  FinanceProvider,
  GoogleConnectionService,
  HomeLocation,
  HostedAgentKey,
  LegacyMailRuleAction,
  MailAddress,
  MailAttachment,
  MailBriefEventInput,
  MailboxRole,
  MailDispositionKind,
  MailHealthDimension,
  MailMessageIngestedEvent,
  MailObligationKind,
  MailObligationState,
  MailProvider,
  MailRuleAction,
  MailRuleCondition,
  MailRuleProviderEffect,
  MailRuleWorkStatus,
  MailStewardshipFeedbackKind,
  MaintenanceRunStatus,
  MaintenanceScope,
  MaterialSourceReference,
  NoteBlock,
  NoteColor,
  NoteField,
  NoteKind,
  NoteProperties,
  NoteRecordKind,
  NoteView,
  NotificationDeliveryState,
  NotificationPreferences,
  SpecialistWorkspace,
  TaskContainerAvailability,
  TaskLifecycle,
  TaskListIcon,
  TaskListKind,
  TaskRecurrenceRule,
  TaskSeriesContent,
  TextContentKind,
  TextingConnectionState,
  TextingCountry,
  TextMessageDirection,
  TextMessageStatus,
  TextOccurredAtSource,
  Theme,
  TodayComposition,
  TodayOverrides,
  TransactionDirection,
  WeeklyReview,
  WorkspaceChatRecordRef,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    email: text("email").primaryKey(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    phone: text("phone").unique(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    intendedUse: text("intended_use").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("waitlist_phone_e164", sql`${table.phone} ~ '^[+][1-9][0-9]{1,14}$'`),
    check("waitlist_email_normalized", sql`${table.email} = lower(btrim(${table.email}))`),
  ],
);

export const waitlistEmailChallenges = pgTable(
  "waitlist_email_challenges",
  {
    tokenHash: text("token_hash").primaryKey(),
    email: text("email").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    intendedUse: text("intended_use").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("waitlist_email_challenges_expiry").on(table.expiresAt)],
);

// Existing accounts and outstanding invitations retain the four original workspaces.
// Visibility choices never define these grants.
const workspaceGrants = () =>
  jsonb("workspace_grants")
    .$type<AccountSetupWorkspace[]>()
    .notNull()
    .default(sql`'["calendar","tasks","mail","finances"]'::jsonb`);

export const users = pgTable("users", {
  workspaceGrants: workspaceGrants(),
  entitlementRevision: integer("entitlement_revision").notNull().default(1),
  accentColor: text("accent_color").notNull().default("#c7d23c"),
  theme: text("theme").$type<Theme>().notNull().default("system"),
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  // Transitional source for accounts created with migration 0222. Startup seals and clears it.
  verifiedPhone: text("verified_phone").unique(),
  encryptedVerifiedPhone: jsonb("encrypted_verified_phone").$type<EncryptedCredentials>(),
  verifiedPhoneFingerprint: text("verified_phone_fingerprint").unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  setupStatus: text("setup_status").$type<AccountSetupStatus>().notNull().default("dismissed"),
  setupCurrentStep: text("setup_current_step")
    .$type<AccountSetupStep>()
    .notNull()
    .default("welcome"),
  setupSelectedWorkspaces: jsonb("setup_selected_workspaces")
    .$type<AccountSetupWorkspace[]>()
    .notNull()
    .default(sql`'["calendar","tasks","mail","finances"]'::jsonb`),
  setupStartedAt: timestamp("setup_started_at", { withTimezone: true }),
  setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),
  setupDismissedAt: timestamp("setup_dismissed_at", { withTimezone: true }),
  planningTimezone: text("planning_timezone").notNull().default("UTC"),
  homeLocation: jsonb("home_location").$type<HomeLocation>(),
  workdayStartMinute: integer("workday_start_minute")
    .notNull()
    .default(9 * 60),
  workdayEndMinute: integer("workday_end_minute")
    .notNull()
    .default(17 * 60),
  ...timestamps,
});

export const todayDashboardSettings = pgTable(
  "today_dashboard_settings",
  {
    weeklyReviewEnabled: boolean("weekly_review_enabled").notNull().default(true),
    /** Whether a connected coordinator prepares the Sunday plan. Planning by hand always works. */
    weekPlanAutomatic: boolean("week_plan_automatic").notNull().default(true),
    morningHour: integer("morning_hour").notNull().default(8),
    /**
     * The morning briefing time, its only source of truth. Independent of `morning_hour`, which
     * times the published dashboard and the Mail digest; migration 0187 copied a non-default hour once.
     */
    morningMinute: integer("morning_minute").notNull().default(450),
    /** The daily morning notification. On by default; the person can switch it off. */
    morningBriefingEnabled: boolean("morning_briefing_enabled").notNull().default(true),
    /** One alert when a Today choice is about to close. Off until the person switches it on. */
    decisionAlertsEnabled: boolean("decision_alerts_enabled").notNull().default(false),
    /** First time the Today setup sequence opened for this account. It shows once per account. */
    setupSeenAt: timestamp("setup_seen_at", { withTimezone: true }),
    setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),
    /** When Today asked "Is this the right order for today?" after an agent was added. */
    agentOrderAskedAt: timestamp("agent_order_asked_at", { withTimezone: true }),
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull().default(0),
    preferences: jsonb("preferences").$type<TodayOverrides>().notNull().default({}),
  },
  (t) => [
    check("today_dashboard_settings_morning_hour_check", sql`${t.morningHour} between 0 and 23`),
    check(
      "today_dashboard_settings_morning_minute_check",
      sql`${t.morningMinute} between 0 and 1439`,
    ),
  ],
);
export const managerSpecialistRequests = pgTable(
  "manager_specialist_requests",
  {
    id: uuid("id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").$type<SpecialistWorkspace>().notNull(),
    prompt: text("prompt").notNull(),
    answer: text("answer"),
    lease: uuid("lease"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    index("manager_specialist_requests_thread").on(t.userId, t.workspace, t.createdAt, t.id),
  ],
);
export const todayWeeklyReviews = pgTable(
  "today_weekly_reviews",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodStart: text("period_start").notNull(),
    snapshot: jsonb("snapshot").$type<WeeklyReview>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.periodStart] })],
);

export const workspaceDecisionDeferrals = pgTable(
  "workspace_decision_deferrals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").$type<"finances" | "mail" | "calendar" | "tasks">().notNull(),
    id: uuid("decision_id").notNull(),
    revision: text("revision").notNull(),
    planningDate: date("planning_date").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.workspace, table.id] }),
    check(
      "workspace_decision_deferrals_workspace_check",
      sql`${table.workspace} IN ('finances','mail','tasks','calendar')`,
    ),
  ],
);

export const workspaceScheduleProposals = pgTable(
  "workspace_schedule_proposals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: uuid("id").notNull(),
    sourceId: uuid("source_id").notNull(),
    workspace: text("workspace").$type<"tasks" | "calendar">().notNull(),
    proposal: jsonb("proposal").$type<import("@personal-os/domain").ScheduleProposal>().notNull(),
    status: text("status")
      .$type<"pending" | "accepted" | "declined" | "stale">()
      .default("pending")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    check(
      "workspace_schedule_proposals_workspace_check",
      sql`${t.workspace} IN ('tasks','calendar')`,
    ),
    check(
      "workspace_schedule_proposals_status_check",
      sql`${t.status} IN ('pending','accepted','declined','stale')`,
    ),
    index("workspace_schedule_pending_idx")
      .on(t.userId, t.workspace, t.createdAt)
      .where(sql`${t.status}='pending'`),
  ],
);

/**
 * One row per person and planned week. The cards themselves are schedule proposals carrying the
 * same `weekOf`; this row remembers that the week was prepared or skipped.
 */
export const weekPlans = pgTable(
  "week_plans",
  {
    id: uuid("id").notNull().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The Monday of the week, as the person's local date. */
    weekOf: date("week_of", { mode: "string" }).notNull(),
    revision: integer("revision").notNull().default(1),
    preparedAt: timestamp("prepared_at", { withTimezone: true }),
    preparedBy: text("prepared_by").$type<"person" | "agent">(),
    skippedAt: timestamp("skipped_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.weekOf] }),
    check("week_plans_monday_check", sql`extract(isodow from ${t.weekOf}) = 1`),
    check("week_plans_revision_check", sql`${t.revision} >= 1`),
    check(
      "week_plans_prepared_check",
      sql`(${t.preparedAt} is null) = (${t.preparedBy} is null) and (${t.preparedBy} is null or ${t.preparedBy} in ('person','agent'))`,
    ),
  ],
);

export const todayDashboardDays = pgTable(
  "today_dashboard_days",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: text("planning_date").notNull(),
    composition: jsonb("composition").$type<TodayComposition>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.date] })],
);

type MaintenanceSafeError = { code: string; message: string };

export const workspaceMaintenanceRuns = pgTable(
  "workspace_maintenance_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationConnectionId: uuid("authorization_connection_id"),
    automationScheduleId: uuid("automation_schedule_id"),
    domain: text("domain").$type<AssistantDomain>().notNull(),
    scope: jsonb("scope").$type<MaintenanceScope>().notNull(),
    status: text("status").$type<MaintenanceRunStatus>().notNull().default("queued"),
    rulebookVersion: text("rulebook_version").notNull(),
    sourceSnapshot: jsonb("source_snapshot").$type<unknown>(),
    checkpoint: jsonb("checkpoint").$type<unknown>(),
    leaseClaimId: uuid("lease_claim_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    retryAt: timestamp("retry_at", { withTimezone: true }),
    lastSafeError: jsonb("last_safe_error").$type<MaintenanceSafeError>(),
    settledResult: jsonb("settled_result").$type<unknown>(),
    ...timestamps,
  },
  (table) => [
    check(
      "workspace_maintenance_runs_status_check",
      sql`${table.status} IN ('queued', 'running', 'completed', 'completed_with_questions', 'awaiting_agent_challenge', 'awaiting_approval', 'blocked', 'failed_recoverable', 'failed_terminal')`,
    ),
    check(
      "workspace_maintenance_runs_lease_check",
      sql`(
        (${table.status} = 'running' AND ${table.leaseClaimId} IS NOT NULL AND ${table.leaseExpiresAt} IS NOT NULL)
        OR
        (${table.status} <> 'running' AND ${table.leaseClaimId} IS NULL AND ${table.leaseExpiresAt} IS NULL)
      )`,
    ),
    check(
      "workspace_maintenance_runs_retry_check",
      sql`(
        (${table.status} = 'failed_recoverable' AND ${table.retryAt} IS NOT NULL)
        OR
        (${table.status} <> 'failed_recoverable' AND ${table.retryAt} IS NULL)
      )`,
    ),
    uniqueIndex("workspace_maintenance_runs_open_user_domain_idx")
      .on(table.userId, table.domain)
      .where(
        sql`${table.status} IN ('queued', 'running', 'awaiting_agent_challenge', 'awaiting_approval', 'blocked', 'failed_recoverable')`,
      ),
    uniqueIndex("workspace_maintenance_runs_id_user_id_unique").on(table.id, table.userId),
    foreignKey({
      name: "workspace_maintenance_runs_host_owner_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    index("workspace_maintenance_runs_claimable_idx")
      .on(table.status, table.retryAt, table.leaseExpiresAt, table.updatedAt)
      .where(sql`${table.status} IN ('queued', 'running', 'failed_recoverable')`),
    index("workspace_maintenance_runs_user_history_idx").on(
      table.userId,
      table.domain,
      table.createdAt,
    ),
  ],
);

export const workspaceMaintenanceSteps = pgTable(
  "workspace_maintenance_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => workspaceMaintenanceRuns.id, { onDelete: "cascade" }),
    stepName: text("step_name").notNull(),
    status: text("status")
      .$type<"completed" | "failed_recoverable" | "failed_terminal">()
      .notNull(),
    attemptCount: integer("attempt_count").notNull().default(1),
    idempotencyKey: text("idempotency_key").notNull(),
    attemptClaimId: uuid("attempt_claim_id").notNull(),
    safeResult: jsonb("safe_result").$type<unknown>(),
    safeError: jsonb("safe_error").$type<MaintenanceSafeError>(),
    ...timestamps,
  },
  (table) => [
    check(
      "workspace_maintenance_steps_status_check",
      sql`${table.status} IN ('completed', 'failed_recoverable', 'failed_terminal')`,
    ),
    check("workspace_maintenance_steps_attempt_check", sql`${table.attemptCount} > 0`),
    check(
      "workspace_maintenance_steps_result_check",
      sql`(
        (${table.status} = 'completed' AND ${table.safeError} IS NULL)
        OR
        (${table.status} IN ('failed_recoverable', 'failed_terminal') AND ${table.safeResult} IS NULL AND ${table.safeError} IS NOT NULL)
      )`,
    ),
    uniqueIndex("workspace_maintenance_steps_run_step_idx").on(table.runId, table.stepName),
    uniqueIndex("workspace_maintenance_steps_run_idempotency_idx").on(
      table.runId,
      table.idempotencyKey,
    ),
  ],
);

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

export const accountActionTokens = pgTable(
  "account_action_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<"email_verification" | "password_reset">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("account_action_tokens_token_hash_idx").on(table.tokenHash),
    index("account_action_tokens_user_purpose_idx").on(table.userId, table.purpose),
  ],
);

/** Account emails sent after the request that asked for them has been answered. */
export const accountEmails = pgTable(
  "account_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"password_reset" | "email_changed">().notNull(),
    address: text("address").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("account_emails_due_idx").on(table.nextAttemptAt),
    index("account_emails_user_idx").on(table.userId),
    check("account_emails_kind_check", sql`${table.kind} in ('password_reset', 'email_changed')`),
    check("account_emails_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull(),
    workspaceGrants: workspaceGrants(),
    email: text("email"),
    // Fixed at issuance: only an invitation emailed to an already-confirmed
    // waitlist address may verify that address at redemption.
    delivery: text("delivery").$type<"manual" | "waitlist_email">().notNull().default("manual"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    redeemedByUserId: uuid("redeemed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invitations_code_hash_idx").on(table.codeHash),
    index("invitations_created_by_user_idx").on(table.createdByUserId),
    index("invitations_redeemable_idx").on(table.redeemedAt, table.expiresAt),
    check("invitations_delivery_kind", sql`${table.delivery} in ('manual', 'waitlist_email')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_idx").on(table.tokenHash),
    index("sessions_user_idx").on(table.userId),
  ],
);

export const accessTokens = pgTable(
  "access_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationConnectionId: uuid("authorization_connection_id").notNull().defaultRandom(),
    name: text("name").notNull(),
    audience: text("audience"),
    clientId: text("client_id"),
    tokenHash: text("token_hash").notNull(),
    scopes: jsonb("scopes").$type<AccessScope[]>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("access_tokens_token_hash_idx").on(table.tokenHash),
    index("access_tokens_user_idx").on(table.userId),
    uniqueIndex("access_tokens_owner_id_unique").on(table.userId, table.id),
  ],
);

/** Immutable successful canonical OAuth rotations; contains identities, never credentials. */
export const oauthAccessTokenRotations = pgTable(
  "oauth_access_token_rotations",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromAccessTokenId: uuid("from_access_token_id").notNull(),
    toAccessTokenId: uuid("to_access_token_id").primaryKey(),
    clientId: text("client_id").notNull(),
    audience: text("audience").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    predecessorScopes: jsonb("predecessor_scopes").$type<AccessScope[]>().notNull(),
    successorScopes: jsonb("successor_scopes").$type<AccessScope[]>().notNull(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("oauth_rotation_predecessor_unique").on(table.fromAccessTokenId),
    index("oauth_rotation_owner_successor_idx").on(table.userId, table.toAccessTokenId),
    check(
      "oauth_rotation_distinct_actors",
      sql`${table.fromAccessTokenId} <> ${table.toAccessTokenId}`,
    ),
    // SQL migration makes both endpoint NO ACTION FKs DEFERRABLE INITIALLY DEFERRED
    // so owner cascade may remove tokens and evidence in either FK-trigger order.
    foreignKey({
      name: "oauth_rotation_predecessor_owner_fk",
      columns: [table.userId, table.fromAccessTokenId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    foreignKey({
      name: "oauth_rotation_successor_owner_fk",
      columns: [table.userId, table.toAccessTokenId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
  ],
);

export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthAuthorizationCodes = pgTable(
  "oauth_authorization_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The connection its tokens belong to. Null only on codes written before this column. */
    authorizationConnectionId: uuid("authorization_connection_id"),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    codeChallenge: text("code_challenge").notNull(),
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redirectUri: text("redirect_uri").notNull(),
    resource: text("resource").notNull(),
    scopes: jsonb("scopes").$type<AccessScope[]>().notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("oauth_authorization_codes_hash_idx").on(table.codeHash)],
);

export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accessTokenId: uuid("access_token_id")
      .notNull()
      .references(() => accessTokens.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    replacedAt: timestamp("replaced_at", { withTimezone: true }),
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_refresh_tokens_hash_idx").on(table.tokenHash),
    // Every agent request asks whether its access token can still be renewed.
    index("oauth_refresh_tokens_access_token_idx").on(table.accessTokenId),
  ],
);

export type StoredDailyBrief = {
  allDay: unknown[];
  anytime: unknown[];
  capacity: {
    availableMinutes: number;
    busyMinutes: number;
    flexibleTaskMinutes: number;
    overcommitted: boolean;
    scheduledTaskMinutes: number;
    workdayEndsAt: string;
    workdayStartsAt: string;
  };
  generatedAt: string;
  laterToday: unknown[];
  next: unknown | null;
  now: unknown[];
  overdue: unknown[];
  recommendedTasks: unknown[];
  timeZone: string;
  tasks: unknown[];
  completedTasks: unknown[];
  today: unknown[];
  tomorrow: unknown[];
};

export const automationRoutines = pgTable(
  "automation_routines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    template: text("template").$type<"morning_brief" | "nightly_review">().notNull(),
    title: text("title").notNull(),
    schedule: text("schedule").notNull(),
    timezone: text("timezone").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("automation_routines_user_idx").on(table.userId),
    uniqueIndex("automation_routines_user_template_idx").on(table.userId, table.template),
  ],
);

export const automationRuns = pgTable(
  "automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    routineId: uuid("routine_id")
      .notNull()
      .references(() => automationRoutines.id, { onDelete: "cascade" }),
    status: text("status").$type<"completed" | "dry_run" | "failed">().notNull(),
    summary: text("summary").notNull(),
    brief: jsonb("brief").$type<StoredDailyBrief>(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [
    index("automation_runs_routine_time_idx").on(table.routineId, table.startedAt),
    index("automation_runs_user_time_idx").on(table.userId, table.startedAt),
  ],
);

export const domainProfiles = pgTable(
  "domain_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    domain: text("domain").$type<AssistantDomain>().notNull(),
    objective: text("objective").notNull(),
    summary: text("summary").notNull(),
    instructions: jsonb("instructions").$type<string[]>().notNull().default([]),
    sourceContexts: jsonb("source_contexts")
      .$type<
        Array<{
          notes: string | null;
          purpose: string;
          sourceId: string;
          sourceLabel: string;
        }>
      >()
      .notNull()
      .default([]),
    categories: jsonb("categories")
      .$type<Array<{ description: string; examples: string[]; key: string; label: string }>>()
      .notNull()
      .default([]),
    preferences: jsonb("preferences")
      .$type<Record<string, boolean | null | number | string | string[]>>()
      .notNull()
      .default({}),
    status: text("status").$type<"active" | "draft">().notNull().default("draft"),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("domain_profiles_user_domain_idx").on(table.userId, table.domain),
    uniqueIndex("domain_profiles_id_user_domain_idx").on(table.id, table.userId, table.domain),
    index("domain_profiles_user_status_idx").on(table.userId, table.status),
  ],
);

export const domainProfileApprovals = pgTable(
  "domain_profile_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    domain: text("domain").$type<AssistantDomain>().notNull(),
    profileId: uuid("profile_id").notNull(),
    profileVersion: integer("profile_version").notNull(),
    profile: jsonb("profile").$type<DomainProfile>().notNull(),
    approvedByUserId: uuid("approved_by_user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    approvalSource: text("approval_source")
      .$type<"user_instruction" | "agent_self_approval">()
      .notNull()
      .default("user_instruction"),
    approvedByAgentId: text("approved_by_agent_id"),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("domain_profile_approvals_user_domain_idx").on(table.userId, table.domain),
    index("domain_profile_approvals_profile_idx").on(table.profileId),
    foreignKey({
      columns: [table.profileId, table.userId, table.domain],
      foreignColumns: [domainProfiles.id, domainProfiles.userId, domainProfiles.domain],
      name: "domain_profile_approvals_owned_profile_fk",
    }).onDelete("cascade"),
    check("domain_profile_approvals_owner_check", sql`${table.approvedByUserId} = ${table.userId}`),
    check(
      "domain_profile_approvals_provenance_check",
      sql`((${table.approvalSource} = 'user_instruction' AND ${table.approvedByUserId} = ${table.userId} AND ${table.approvedByAgentId} IS NULL) OR (${table.approvalSource} = 'agent_self_approval' AND ${table.approvedByUserId} IS NULL AND length(${table.approvedByAgentId}) > 0)) IS TRUE`,
    ),
    check(
      "domain_profile_approvals_snapshot_check",
      sql`(${table.profile}->>'id' = ${table.profileId}::text
        AND ${table.profile}->>'domain' = ${table.domain}
        AND (${table.profile}->>'version')::integer = ${table.profileVersion}
        AND ${table.profile}->>'status' = 'active') IS TRUE`,
    ),
  ],
);

export const financeSetupBackfillState = pgTable("finance_setup_backfill_state", {
  allocationCursor: uuid("allocation_cursor"),
  allocationsComplete: boolean("allocations_complete").notNull().default(false),
  key: text("key").primaryKey(),
  categoriesComplete: boolean("categories_complete").notNull().default(false),
  profileCursor: uuid("profile_cursor"),
  profilesComplete: boolean("profiles_complete").notNull().default(false),
  userCursor: uuid("user_cursor"),
  ...timestamps,
});

export const agentAccessWorkItemSnapshots = pgTable(
  "agent_access_work_item_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").$type<Extract<ActorType, "agent" | "user">>().notNull(),
    domain: text("domain").$type<AgentAccessDomain>(),
    kind: text("kind").$type<AgentAccessWorkItemKind>(),
    items: jsonb("items").$type<AgentAccessWorkItem[]>().notNull(),
    filteredTotal: integer("filtered_total"),
    summary: jsonb("summary").$type<AgentAccessWorkItemSummary>().notNull(),
    unavailableDomains: jsonb("unavailable_domains")
      .$type<AgentAccessDomain[]>()
      .notNull()
      .default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("agent_access_work_item_snapshots_user_expiry_idx").on(table.userId, table.expiresAt),
  ],
);

export const attentionItems = pgTable(
  "attention_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    domain: text("domain").$type<AssistantDomain>().notNull(),
    kind: text("kind").$type<AttentionItemKind>().notNull(),
    importance: text("importance").$type<AttentionItemImportance>().notNull(),
    status: text("status").$type<AttentionItemStatus>().notNull().default("open"),
    version: integer("version").notNull().default(1),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    occursAt: timestamp("occurs_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    source: jsonb("source").$type<MaterialSourceReference>(),
    relatedEntityType: text("related_entity_type"),
    relatedEntityId: uuid("related_entity_id"),
    ...timestamps,
  },
  (table) => [
    index("attention_items_user_domain_status_idx").on(
      table.userId,
      table.domain,
      table.status,
      table.createdAt,
    ),
    index("attention_items_user_occurs_idx").on(table.userId, table.occursAt),
    check("attention_items_version_check", sql`${table.version} > 0`),
  ],
);

type GoalMeasureRecord = {
  name: string | null;
  unit: string | null;
  baseline: number;
  current: number;
  target: number;
};

export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").$type<"active" | "paused" | "completed">().notNull().default("active"),
    progress: integer("progress").notNull().default(0),
    targetDate: text("target_date"),
    horizon: text("horizon").$type<"month" | "quarter" | "year" | "longer">(),
    priority: text("priority").$type<"low" | "medium" | "high">().notNull().default("medium"),
    reviewCadence: text("review_cadence").$type<"weekly" | "monthly" | "quarterly">(),
    measure: jsonb("measure").$type<GoalMeasureRecord>(),
    ...timestamps,
  },
  (table) => [
    index("goals_user_status_idx").on(table.userId, table.status, table.targetDate),
    unique("goals_user_id_unique").on(table.userId, table.id),
    check(
      "goals_horizon_check",
      sql`${table.horizon} is null or ${table.horizon} in ('month', 'quarter', 'year', 'longer')`,
    ),
    check("goals_priority_check", sql`${table.priority} in ('low', 'medium', 'high')`),
    check(
      "goals_review_cadence_check",
      sql`${table.reviewCadence} is null or ${table.reviewCadence} in ('weekly', 'monthly', 'quarterly')`,
    ),
    check(
      "goals_measure_check",
      sql`${table.measure} is null or jsonb_typeof(${table.measure}) = 'object'`,
    ),
  ],
);

export const motives = pgTable(
  "motives",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    detail: text("detail"),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps,
  },
  (table) => [
    index("motives_user_active_idx").on(table.userId, table.isActive),
    unique("motives_user_id_unique").on(table.userId, table.id),
  ],
);

/**
 * Notes pages (docs/specs/notes-workspace.md). A page is one row with its blocks in order, so a
 * save is one write with one revision. Records are pointed at from `note_links`, never copied.
 */
export const notePages = pgTable(
  "note_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    kind: text("kind").$type<NoteKind>().notNull().default("page"),
    title: text("title").notNull().default(""),
    icon: text("icon"),
    color: text("color").$type<NoteColor>(),
    /** Agents never see this page: it is hidden itself, or a page above it is. */
    private: boolean("private").notNull().default(false),
    /** The person hid this page itself. Showing the page above does not show this one. */
    hidden: boolean("hidden").notNull().default(false),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    blocks: jsonb("blocks").$type<NoteBlock[]>().notNull().default([]),
    fields: jsonb("fields").$type<NoteField[]>().notNull().default([]),
    view: jsonb("view").$type<NoteView>(),
    properties: jsonb("properties").$type<NoteProperties>().notNull().default({}),
    /** The blocks' words without their marks, for search and previews. */
    searchText: text("search_text").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    editedBy: text("edited_by").$type<"user" | "agent">().notNull().default("user"),
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("note_pages_user_updated_idx").on(table.userId, table.updatedAt),
    index("note_pages_user_parent_idx").on(table.userId, table.parentId),
    unique("note_pages_user_id_unique").on(table.userId, table.id),
    foreignKey({
      name: "note_pages_parent_fk",
      columns: [table.userId, table.parentId],
      foreignColumns: [table.userId, table.id],
    }).onDelete("cascade"),
    check("note_pages_kind_check", sql`${table.kind} in ('page', 'collection')`),
    check("note_pages_edited_by_check", sql`${table.editedBy} in ('user', 'agent')`),
    check("note_pages_hidden_check", sql`${table.private} or not ${table.hidden}`),
    check("note_pages_revision_check", sql`${table.revision} > 0`),
    check("note_pages_not_own_parent_check", sql`${table.parentId} <> ${table.id}`),
    check(
      "note_pages_json_check",
      sql`jsonb_typeof(${table.blocks}) = 'array' and jsonb_typeof(${table.fields}) = 'array' and jsonb_typeof(${table.properties}) = 'object'`,
    ),
  ],
);

/** What each page points at: ids only. A record may be gone; reading it says so. */
export const noteLinks = pgTable(
  "note_links",
  {
    userId: uuid("user_id").notNull(),
    pageId: uuid("page_id").notNull(),
    targetKind: text("target_kind").$type<NoteRecordKind>().notNull(),
    targetId: uuid("target_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.pageId, table.targetKind, table.targetId] }),
    index("note_links_user_target_idx").on(table.userId, table.targetKind, table.targetId),
    foreignKey({
      name: "note_links_page_fk",
      columns: [table.userId, table.pageId],
      foreignColumns: [notePages.userId, notePages.id],
    }).onDelete("cascade"),
    check(
      "note_links_target_kind_check",
      sql`${table.targetKind} in ('page', 'task', 'project', 'goal', 'event', 'mail', 'account')`,
    ),
  ],
);

/** A page as it was before a change, for history and Undo. */
export const noteVersions = pgTable(
  "note_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    pageId: uuid("page_id").notNull(),
    revision: integer("revision").notNull(),
    title: text("title").notNull(),
    blocks: jsonb("blocks").$type<NoteBlock[]>().notNull(),
    editedBy: text("edited_by").$type<"user" | "agent">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("note_versions_page_revision_unique").on(table.pageId, table.revision),
    foreignKey({
      name: "note_versions_page_fk",
      columns: [table.userId, table.pageId],
      foreignColumns: [notePages.userId, notePages.id],
    }).onDelete("cascade"),
    check("note_versions_edited_by_check", sql`${table.editedBy} in ('user', 'agent')`),
  ],
);

/** Owner-scoped Tasks tracker definitions. Kind, unit and privacy are authoritative for observations. */
export const trackerDefinitions = pgTable(
  "tracker_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind")
      .$type<"yes_no" | "count" | "duration" | "rating" | "quantity" | "text">()
      .notNull(),
    unit: text("unit"),
    sensitive: boolean("sensitive").notNull().default(false),
    /** Retained until historical privacy migration completes; never cleared by an edit. */
    historicalSensitive: boolean("historical_sensitive").notNull().default(false),
    revision: integer("revision").notNull().default(1),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("tracker_definitions_user_idx").on(table.userId, table.archivedAt),
    unique("tracker_definitions_user_id_unique").on(table.userId, table.id),
    check(
      "tracker_definitions_kind_check",
      sql`${table.kind} in ('yes_no','count','duration','rating','quantity','text')`,
    ),
    check(
      "tracker_definitions_unit_check",
      sql`case when ${table.kind} in ('quantity','duration') then nullif(btrim(${table.unit}), '') is not null when ${table.kind} in ('yes_no','text') then ${table.unit} is null else true end`,
    ),
    check("tracker_definitions_name_check", sql`length(btrim(${table.name})) between 1 and 200`),
    check("tracker_definitions_revision_check", sql`${table.revision} >= 1`),
  ],
);

/**
 * One revisioned observation per owner and stable adapter ID. The record payload is the
 * observation adapter's state; erased rows retain source identities only to suppress reimport.
 */
export const observationRecords = pgTable(
  "observation_records",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    trackerId: uuid("tracker_id").notNull(),
    revision: integer("revision").notNull(),
    erased: boolean("erased").notNull().default(false),
    record: jsonb("record").$type<Record<string, unknown>>().notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    // Same-owner tracker binding: an observation can never reference another person's tracker.
    foreignKey({
      name: "observation_records_owner_tracker_fk",
      columns: [table.userId, table.trackerId],
      foreignColumns: [trackerDefinitions.userId, trackerDefinitions.id],
    }).onDelete("cascade"),
    index("observation_records_user_tracker_idx").on(table.userId, table.trackerId),
    check("observation_records_revision_check", sql`${table.revision} >= 1`),
  ],
);

/**
 * A timed session for a duration tracker (C4 lifecycle for D5). The server clock records every
 * transition, so a session survives sleep, restart and a second device. Stopping never logs:
 * only a confirmation writes one observation through the store.
 */
export const trackerSessions = pgTable(
  "tracker_sessions",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Client-chosen so a retried start is idempotent. */
    id: uuid("id").notNull(),
    trackerId: uuid("tracker_id").notNull(),
    status: text("status").$type<"running" | "paused" | "stopped">().notNull(),
    outcome: text("outcome").$type<"confirmed" | "discarded">(),
    revision: integer("revision").notNull().default(1),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    pausedMs: bigint("paused_ms", { mode: "number" }).notNull().default(0),
    stoppedAt: timestamp("stopped_at", { withTimezone: true }),
    timeZone: text("time_zone").notNull(),
    confirmationRevision: integer("confirmation_revision").notNull().default(0),
    observationId: text("observation_id"),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    foreignKey({
      name: "tracker_sessions_owner_tracker_fk",
      columns: [table.userId, table.trackerId],
      foreignColumns: [trackerDefinitions.userId, trackerDefinitions.id],
    }).onDelete("cascade"),
    // At most one running or paused session per tracker, so two devices can't double count.
    uniqueIndex("tracker_sessions_one_open_idx")
      .on(table.userId, table.trackerId)
      .where(sql`${table.status} in ('running','paused')`),
    index("tracker_sessions_user_status_idx").on(table.userId, table.status),
    check("tracker_sessions_status_check", sql`${table.status} in ('running','paused','stopped')`),
    check(
      "tracker_sessions_outcome_check",
      sql`${table.outcome} is null or (${table.outcome} in ('confirmed','discarded') and ${table.status} = 'stopped')`,
    ),
    check(
      "tracker_sessions_pause_check",
      sql`(${table.status} = 'paused') = (${table.pausedAt} is not null) and ${table.pausedMs} >= 0`,
    ),
    check(
      "tracker_sessions_stop_check",
      sql`(${table.status} = 'stopped') = (${table.stoppedAt} is not null)`,
    ),
    check("tracker_sessions_revision_check", sql`${table.revision} >= 1`),
  ],
);

/** One change to a habit's weekly target or planning zone, in effect from a Monday onward. */
export type HabitScheduleEntry = {
  effectiveFromWeek: string;
  sessions: number;
  timeZone: string;
  revision: number;
};

/** A tracker the person wants to repeat, with a prospective weekly target. */
export const habits = pgTable(
  "habits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    trackerId: uuid("tracker_id").notNull(),
    name: text("name").notNull(),
    cue: text("cue"),
    /** Every past target stays here, so an earlier week keeps the target it had. */
    schedule: jsonb("schedule").$type<HabitScheduleEntry[]>().notNull(),
    sessionMinutes: integer("session_minutes").notNull().default(30),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    unique("habits_user_id_unique").on(table.userId, table.id),
    uniqueIndex("habits_user_tracker_unique").on(table.userId, table.trackerId),
    foreignKey({
      name: "habits_owner_tracker_fk",
      columns: [table.userId, table.trackerId],
      foreignColumns: [trackerDefinitions.userId, trackerDefinitions.id],
    }).onDelete("cascade"),
    check("habits_name_check", sql`length(btrim(${table.name})) between 1 and 200`),
    check(
      "habits_schedule_check",
      sql`jsonb_typeof(${table.schedule}) = 'array' and jsonb_array_length(${table.schedule}) > 0`,
    ),
    check("habits_session_minutes_check", sql`${table.sessionMinutes} between 5 and 480`),
    check("habits_revision_check", sql`${table.revision} >= 1`),
  ],
);

type TaskTemplateItemRecord = {
  title: string;
  notes: string | null;
  why: string | null;
  priority: "low" | "medium" | "high";
  estimateMinutes: number | null;
  tags: string[];
  dueInDays: number | null;
  dueMinute: number | null;
};

/** A reusable Project. Its tasks are plain content in order, with no link back to a source. */
export const taskTemplates = pgTable(
  "task_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    notes: text("notes"),
    why: text("why"),
    anchor: text("anchor").$type<"start" | "end">(),
    tasks: jsonb("tasks").$type<TaskTemplateItemRecord[]>().notNull(),
    revision: integer("revision").notNull().default(1),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    unique("task_templates_user_id_unique").on(table.userId, table.id),
    check(
      "task_templates_anchor_check",
      sql`${table.anchor} is null or ${table.anchor} in ('start', 'end')`,
    ),
    check("task_templates_tasks_check", sql`jsonb_typeof(${table.tasks}) = 'array'`),
    check("task_templates_revision_check", sql`${table.revision} >= 1`),
  ],
);

/** One use of a template. The id is the client's, so a retry finds the Project it made. */
export const taskTemplateCopies = pgTable(
  "task_template_copies",
  {
    id: uuid("id").notNull(),
    userId: uuid("user_id").notNull(),
    templateId: uuid("template_id").notNull(),
    projectId: uuid("project_id").notNull(),
    listId: uuid("list_id").notNull(),
    name: text("name").notNull(),
    date: date("date"),
    taskIds: jsonb("task_ids").$type<string[]>().notNull(),
    /** What Undo took back, kept so a repeated Undo reports the same thing. */
    undo: jsonb("undo").$type<{
      removedTasks: number;
      keptTasks: number;
      projectRemoved: boolean;
    }>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    foreignKey({
      name: "task_template_copies_template_fk",
      columns: [table.userId, table.templateId],
      foreignColumns: [taskTemplates.userId, taskTemplates.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "task_template_copies_project_fk",
      columns: [table.projectId, table.userId],
      foreignColumns: [taskProjects.id, taskProjects.userId],
    }).onDelete("cascade"),
  ],
);

/**
 * What a goal is connected to. Each row names exactly one record, by its own typed key, so a
 * link can never cross owners and goes away with the record it names.
 */
export const goalLinks = pgTable(
  "goal_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    goalId: uuid("goal_id").notNull(),
    parentGoalId: uuid("parent_goal_id"),
    projectId: uuid("project_id"),
    taskId: uuid("task_id"),
    habitId: uuid("habit_id"),
    motiveId: uuid("motive_id"),
    financeGoalId: uuid("finance_goal_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "goal_links_goal_fk",
      columns: [table.userId, table.goalId],
      foreignColumns: [goals.userId, goals.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_parent_fk",
      columns: [table.userId, table.parentGoalId],
      foreignColumns: [goals.userId, goals.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_project_fk",
      columns: [table.projectId, table.userId],
      foreignColumns: [taskProjects.id, taskProjects.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_task_fk",
      columns: [table.userId, table.taskId],
      foreignColumns: [reminders.userId, reminders.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_habit_fk",
      columns: [table.userId, table.habitId],
      foreignColumns: [habits.userId, habits.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_motive_fk",
      columns: [table.userId, table.motiveId],
      foreignColumns: [motives.userId, motives.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "goal_links_finance_goal_fk",
      columns: [table.userId, table.financeGoalId],
      foreignColumns: [financeGoals.userId, financeGoals.id],
    }).onDelete("cascade"),
    // One parent for each goal, and one link for each connected record.
    uniqueIndex("goal_links_parent_unique")
      .on(table.goalId)
      .where(sql`${table.parentGoalId} is not null`),
    unique("goal_links_project_unique").on(table.goalId, table.projectId),
    unique("goal_links_task_unique").on(table.goalId, table.taskId),
    unique("goal_links_habit_unique").on(table.goalId, table.habitId),
    unique("goal_links_motive_unique").on(table.goalId, table.motiveId),
    unique("goal_links_finance_goal_unique").on(table.goalId, table.financeGoalId),
    index("goal_links_user_goal_idx").on(table.userId, table.goalId),
    check(
      "goal_links_one_target_check",
      sql`num_nonnulls(${table.parentGoalId}, ${table.projectId}, ${table.taskId}, ${table.habitId}, ${table.motiveId}, ${table.financeGoalId}) = 1`,
    ),
    check(
      "goal_links_not_self_check",
      sql`${table.parentGoalId} is null or ${table.parentGoalId} <> ${table.goalId}`,
    ),
  ],
);

/** The person's one answer to a habit's suggestion; the key allows one per habit and week. */
export const habitAdjustments = pgTable(
  "habit_adjustments",
  {
    userId: uuid("user_id").notNull(),
    habitId: uuid("habit_id").notNull(),
    weekStart: date("week_start").notNull(),
    status: text("status").$type<"dismissed" | "accepted">().notNull(),
    /** A digest of the progress it was based on; never the entries themselves. */
    evidence: text("evidence").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    /** The planned Task an accepted suggestion made. Finishing it does not log the habit. */
    taskId: uuid("task_id"),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.habitId, table.weekStart] }),
    foreignKey({
      name: "habit_adjustments_owner_habit_fk",
      columns: [table.userId, table.habitId],
      foreignColumns: [habits.userId, habits.id],
    }).onDelete("cascade"),
    check("habit_adjustments_status_check", sql`${table.status} in ('dismissed','accepted')`),
  ],
);

export const oauthStates = pgTable(
  "oauth_states",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** `google_storage` returns to the Google callback, and links Cloud storage instead of Mail. */
    provider: text("provider")
      .$type<CalendarProvider | "x" | "dropbox" | "google_storage">()
      .notNull(),
    encryptedVerifier: jsonb("encrypted_verifier").$type<EncryptedCredentials>(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    status: text("status")
      .$type<
        | "pending"
        | "processing"
        | "connected"
        | "cancelled"
        | "expired"
        | "permission_incomplete"
        | "failed"
      >()
      .notNull()
      .default("pending"),
    outcomeCode: text("outcome_code"),
    connectedAccountId: uuid("connected_account_id"),
    redirectUri: text("redirect_uri"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    requestId: text("request_id"),
    targetAccountId: uuid("target_account_id"),
    /** A Cloud storage sign-in holds how far it should reach instead. */
    requestedServices:
      jsonb("requested_services").$type<(GoogleConnectionService | CloudReach)[]>(),
    returnPath: text("return_path"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_states_token_hash_idx").on(table.tokenHash),
    index("oauth_states_user_idx").on(table.userId),
    index("oauth_states_status_expiry_idx").on(table.status, table.expiresAt),
    index("oauth_states_expiry_idx").on(table.expiresAt),
    index("oauth_states_user_created_idx").on(table.userId, table.createdAt),
    check(
      "oauth_states_status_check",
      sql`${table.status} IN ('pending', 'processing', 'connected', 'cancelled', 'expired', 'permission_incomplete', 'failed')`,
    ),
    check(
      "oauth_states_lifecycle_check",
      sql`(
        (${table.status} = 'pending' AND ${table.consumedAt} IS NULL AND ${table.completedAt} IS NULL)
        OR (${table.status} = 'processing' AND ${table.consumedAt} IS NOT NULL AND ${table.completedAt} IS NULL)
        OR (${table.status} IN ('connected', 'cancelled', 'expired', 'permission_incomplete', 'failed') AND ${table.consumedAt} IS NOT NULL AND ${table.completedAt} IS NOT NULL)
      )`,
    ),
  ],
);

export type EncryptedCredentials = {
  ciphertext: string;
  iv: string;
  tag: string;
  version: 1;
};

/**
 * Provider access still to be withdrawn after its account was deleted. It holds no owner, so nothing
 * here leads back to a person, and each row is deleted once the provider confirms or gives up on it.
 */
export const credentialRevocations = pgTable(
  "credential_revocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").$type<"dropbox" | "google" | "plaid" | "x">().notNull(),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credential_revocations_due_idx").on(table.nextAttemptAt),
    check(
      "credential_revocations_provider_check",
      sql`${table.provider} in ('dropbox', 'google', 'plaid', 'x')`,
    ),
    check("credential_revocations_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const calendarAccounts = pgTable(
  "calendar_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<ConnectorAccountProvider>().notNull(),
    label: text("label").notNull(),
    providerAccountId: text("provider_account_id"),
    email: text("email"),
    avatarUrl: text("avatar_url"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>(),
    calendarEnabled: boolean("calendar_enabled").notNull().default(true),
    mailEnabled: boolean("mail_enabled").notNull().default(false),
    mailSyncToken: text("mail_sync_token"),
    syncCapabilities: jsonb("sync_capabilities").$type<ConnectorCapabilities>(),
    syncStatus: text("sync_status").$type<ConnectorSyncStatus>().notNull().default("idle"),
    syncGeneration: integer("sync_generation").notNull().default(0),
    syncClaimId: uuid("sync_claim_id"),
    syncError: text("sync_error"),
    syncErrorCode: text("sync_error_code"),
    syncErrorCategory: text("sync_error_category").$type<ConnectorFailureCategory>(),
    syncRecovery: text("sync_recovery").$type<ConnectorSyncRecovery>(),
    syncFailureCount: integer("sync_failure_count").notNull().default(0),
    lastSyncAttemptAt: timestamp("last_sync_attempt_at", { withTimezone: true }),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("calendar_accounts_user_idx").on(table.userId),
    index("calendar_accounts_sync_due_idx").on(table.syncStatus, table.nextSyncAt),
    uniqueIndex("calendar_accounts_remote_idx").on(
      table.userId,
      table.provider,
      table.providerAccountId,
    ),
    check("calendar_accounts_sync_generation_check", sql`${table.syncGeneration} >= 0`),
    check("calendar_accounts_sync_failure_count_check", sql`${table.syncFailureCount} >= 0`),
    check(
      "calendar_accounts_sync_claim_check",
      sql`(${table.syncStatus} = 'syncing') = (${table.syncClaimId} IS NOT NULL)`,
    ),
    check(
      "calendar_accounts_sync_recovery_check",
      sql`(
        ${table.provider} = 'local'
        OR
        (${table.syncFailureCount} = 0 AND ${table.syncError} IS NULL AND ${table.syncErrorCode} IS NULL AND ${table.syncErrorCategory} IS NULL AND ${table.syncRecovery} IS NULL)
        OR
        (${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} IN ('automatic', 'operator', 'reconnect'))
      )`,
    ),
  ],
);

/** Somewhere a person keeps files: how full it is now, and how nohmi reads it. */
export const cloudStorageAccounts = pgTable(
  "cloud_storage_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<CloudProvider>().notNull(),
    /** iCloud gives no identity, so each person has one, named `icloud`. */
    providerAccountId: text("provider_account_id").notNull(),
    label: text("label"),
    /** Null for iCloud, which a Mac reads with nothing to sign in to. */
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>(),
    detail: text("detail").$type<CloudDetail>().notNull().default("totals"),
    /** The furthest an agent's access can go before the person has to sign in again. */
    grantedAccess: text("granted_access").$type<CloudAgentAccess>().notNull().default("off"),
    agentAccess: text("agent_access").$type<CloudAgentAccess>().notNull().default("off"),
    totalBytes: bigint("total_bytes", { mode: "number" }),
    totalIsGuess: boolean("total_is_guess").notNull().default(false),
    usedBytes: bigint("used_bytes", { mode: "number" }),
    parts: jsonb("parts").$type<CloudPart[]>().notNull().default([]),
    readAt: timestamp("read_at", { withTimezone: true }),
    readBy: text("read_by"),
    problem: text("problem").$type<"reconnect" | "unreachable">(),
    failures: integer("failures").notNull().default(0),
    /** Also the claim on a reading in progress: whoever moves it forward does the work. */
    nextReadAt: timestamp("next_read_at", { withTimezone: true }).notNull().defaultNow(),
    /** Where the listing of file names got to. */
    filesCursor: text("files_cursor"),
    /** When the full listing in progress began. Files not seen since then are gone. */
    filesStartedAt: timestamp("files_started_at", { withTimezone: true }),
    filesReadAt: timestamp("files_read_at", { withTimezone: true }),
    /** iCloud only: the Mac whose file ids these are. Another one starts the names over. */
    filesComputerId: uuid("files_computer_id").references(() => computers.id, {
      onDelete: "set null",
    }),
    /** When that Mac last said it can still look after them. Another may once this is days ago. */
    filesHeldAt: timestamp("files_held_at", { withTimezone: true }),
    /** macOS doesn't let that Mac open iCloud Drive. */
    filesBlocked: boolean("files_blocked").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("cloud_storage_accounts_remote_idx").on(
      table.userId,
      table.provider,
      table.providerAccountId,
    ),
    index("cloud_storage_accounts_due_idx").on(table.nextReadAt),
    check(
      "cloud_storage_accounts_provider_check",
      sql`${table.provider} in ('icloud', 'google', 'dropbox')`,
    ),
    check(
      "cloud_storage_accounts_credentials_check",
      sql`(${table.provider} = 'icloud') = (${table.encryptedCredentials} is null)`,
    ),
    check(
      "cloud_storage_accounts_access_check",
      sql`${table.agentAccess} in ('off', 'read', 'change') and ${table.grantedAccess} in ('off', 'read', 'change')`,
    ),
    check("cloud_storage_accounts_failures_check", sql`${table.failures} >= 0`),
  ],
);

/** How full an account was at the end of each day. */
export const cloudStorageReadings = pgTable(
  "cloud_storage_readings",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    usedBytes: bigint("used_bytes", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.day] }),
    check("cloud_storage_readings_used_check", sql`${table.usedBytes} >= 0`),
  ],
);

/** The person's last answer to each question about an account, so nohmi does not ask again. */
export const cloudStorageAnswers = pgTable(
  "cloud_storage_answers",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    kind: text("kind").$type<CloudQuestionKind>().notNull(),
    /** What it cost when they answered. A new price is a new question. */
    costCents: integer("cost_cents"),
    /** Null keeps the answer for good. */
    until: timestamp("until", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.kind] }),
    check("cloud_storage_answers_kind_check", sql`${table.kind} in ('empty_trash', 'stop_paying')`),
  ],
);

/** Names, sizes and dates of files, for accounts whose owner chose that. Never their contents. */
export const cloudStorageFiles = pgTable(
  "cloud_storage_files",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    remoteId: text("remote_id").notNull(),
    name: text("name").notNull(),
    isFolder: boolean("is_folder").notNull().default(false),
    /** The folder's address where the provider has them, as in `/Taxes/2026`. */
    folder: text("folder"),
    /** The folder's own id where the provider uses those instead. */
    parentId: text("parent_id"),
    size: bigint("size", { mode: "number" }).notNull(),
    modifiedAt: timestamp("modified_at", { withTimezone: true }).notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    revision: text("revision"),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.remoteId] }),
    index("cloud_storage_files_size_idx").on(table.accountId, table.size),
    index("cloud_storage_files_folder_idx").on(table.accountId, table.folder),
    index("cloud_storage_files_modified_idx").on(table.accountId, table.modifiedAt),
  ],
);

/** Every file moved, renamed or put in the trash through nohmi, kept so it can be undone. */
export const cloudStorageChanges = pgTable(
  "cloud_storage_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    /** Files changed by one request. They are undone together. */
    batchId: uuid("batch_id").notNull(),
    position: integer("position").notNull(),
    kind: text("kind").$type<"move" | "trash">().notNull(),
    remoteId: text("remote_id").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    fromPath: text("from_path").notNull(),
    /** Null for the trash. The provider can change a taken name, so this is where it ended up. */
    toPath: text("to_path"),
    revision: text("revision").notNull(),
    status: text("status").$type<CloudChangeStatus>().notNull(),
    problem: text("problem"),
    reason: text("reason").notNull(),
    /** The app that asked, as it was called then. Null when the person did. */
    askedBy: text("asked_by"),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it was last sent to the provider, so two passes never send it at once. */
    triedAt: timestamp("tried_at", { withTimezone: true }),
    /** When it ended. While it waits, when the person said yes or asked to undo it. */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("cloud_storage_changes_batch_idx").on(table.batchId, table.position),
    index("cloud_storage_changes_account_idx").on(table.accountId, table.createdAt),
    index("cloud_storage_changes_waiting_idx")
      .on(table.createdAt)
      .where(sql`${table.status} in ('waiting', 'undoing')`),
    check(
      "cloud_storage_changes_kind_check",
      sql`${table.kind} in ('move', 'trash') and (${table.kind} = 'move') = (${table.toPath} is not null)`,
    ),
    check(
      "cloud_storage_changes_status_check",
      sql`${table.status} in ('asked', 'waiting', 'done', 'failed', 'declined', 'undoing', 'undone')`,
    ),
  ],
);

export const xBookmarkAccounts = pgTable(
  "x_bookmark_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerAccountId: text("provider_account_id").notNull(),
    username: text("username").notNull(),
    displayName: text("display_name"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    selectedFolderId: text("selected_folder_id"),
    selectedFolderName: text("selected_folder_name"),
    syncStatus: text("sync_status").$type<"idle" | "syncing" | "error">().notNull().default("idle"),
    syncError: text("sync_error"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("x_bookmark_accounts_user_idx").on(table.userId),
    uniqueIndex("x_bookmark_accounts_remote_idx").on(table.userId, table.providerAccountId),
  ],
);

export const xBookmarkFolders = pgTable(
  "x_bookmark_folders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => xBookmarkAccounts.id, { onDelete: "cascade" }),
    remoteFolderId: text("remote_folder_id").notNull(),
    name: text("name").notNull(),
    ...timestamps,
  },
  (table) => [
    index("x_bookmark_folders_account_idx").on(table.accountId),
    uniqueIndex("x_bookmark_folders_remote_idx").on(table.accountId, table.remoteFolderId),
  ],
);

export const xBookmarks = pgTable(
  "x_bookmarks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => xBookmarkAccounts.id, { onDelete: "cascade" }),
    folderId: uuid("folder_id").references(() => xBookmarkFolders.id, { onDelete: "set null" }),
    remotePostId: text("remote_post_id").notNull(),
    text: text("text").notNull(),
    authorId: text("author_id"),
    authorName: text("author_name"),
    authorUsername: text("author_username"),
    postUrl: text("post_url").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("x_bookmarks_user_synced_idx").on(table.userId, table.syncedAt),
    index("x_bookmarks_account_folder_idx").on(table.accountId, table.folderId),
    uniqueIndex("x_bookmarks_remote_idx").on(table.accountId, table.remotePostId),
  ],
);

export const pinterestConnections = pgTable(
  "pinterest_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    boardUrl: text("board_url"),
    backgroundColor: text("background_color").notNull().default("#ffffff"),
    backgroundMode: text("background_mode")
      .notNull()
      .default("white")
      .$type<"white" | "custom" | "matched" | "random">(),
    cornerRadius: integer("corner_radius").notNull().default(0),
    enabled: boolean("enabled").notNull().default(false),
    frameSpacing: integer("frame_spacing").notNull().default(16),
    layout: text("layout").notNull().default("grid").$type<"grid" | "stack">(),
    lastAppliedAt: timestamp("last_applied_at", { withTimezone: true }),
    mosaicFit: text("mosaic_fit").notNull().default("preserve").$type<"preserve" | "fill">(),
    paddingBottom: integer("padding_bottom").notNull().default(16),
    paddingEnd: integer("padding_end").notNull().default(16),
    paddingLinked: boolean("padding_linked").notNull().default(true),
    paddingStart: integer("padding_start").notNull().default(16),
    paddingTop: integer("padding_top").notNull().default(16),
    rotationDegrees: integer("rotation_degrees").notNull().default(0),
    tileSize: integer("tile_size").notNull().default(64),
    ...timestamps,
  },
  (table) => [uniqueIndex("pinterest_connections_user_idx").on(table.userId)],
);

export const mailboxes = pgTable(
  "mailboxes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    provider: text("provider").$type<MailProvider>().notNull(),
    remoteMailboxId: text("remote_mailbox_id").notNull(),
    name: text("name").notNull(),
    role: text("role").$type<MailboxRole>().notNull().default("custom"),
    providerRevision: text("provider_revision"),
    unreadCount: integer("unread_count").notNull().default(0),
    totalCount: integer("total_count").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("mailboxes_user_idx").on(table.userId),
    uniqueIndex("mailboxes_remote_idx").on(table.accountId, table.remoteMailboxId),
  ],
);

export const mailThreads = pgTable(
  "mail_threads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    provider: text("provider").$type<MailProvider>().notNull(),
    remoteThreadId: text("remote_thread_id").notNull(),
    subject: text("subject").notNull(),
    snippet: text("snippet").notNull(),
    bodyText: text("body_text").notNull(),
    from: jsonb("from_address").$type<MailAddress>().notNull(),
    to: jsonb("to_addresses").$type<MailAddress[]>().notNull().default([]),
    remoteMailboxIds: jsonb("remote_mailbox_ids").$type<string[]>().notNull().default([]),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    agentSeenAt: timestamp("agent_seen_at", { withTimezone: true }),
    agentDiscussedAt: timestamp("agent_discussed_at", { withTimezone: true }),
    messageCount: integer("message_count").notNull().default(1),
    unread: boolean("unread").notNull().default(false),
    starred: boolean("starred").notNull().default(false),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("mail_threads_user_time_idx").on(table.userId, table.receivedAt),
    uniqueIndex("mail_threads_remote_idx").on(table.accountId, table.remoteThreadId),
  ],
);

export const mailMessages = pgTable(
  "mail_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    remoteMessageId: text("remote_message_id").notNull(),
    bodyHtml: text("body_html"),
    bodyText: text("body_text").notNull(),
    from: jsonb("from_address").$type<MailAddress>().notNull(),
    to: jsonb("to_addresses").$type<MailAddress[]>().notNull().default([]),
    cc: jsonb("cc_addresses").$type<MailAddress[]>().notNull().default([]),
    messageId: text("message_id"),
    references: jsonb("references").$type<string[]>().notNull().default([]),
    replyTo: jsonb("reply_to_addresses").$type<MailAddress[]>().notNull().default([]),
    attachments: jsonb("attachments").$type<MailAttachment[]>().notNull().default([]),
    providerMailboxIds: jsonb("provider_mailbox_ids").$type<string[]>().notNull().default([]),
    providerRevision: text("provider_revision"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_messages_remote_idx").on(table.threadId, table.remoteMessageId),
    index("mail_messages_received_idx").on(table.receivedAt, table.threadId),
  ],
);

/**
 * Durable outbox for `MailMessageIngestedEvent`. A row commits with the first projection of a
 * new inbound message; the worker delivers it at least once to registered consumers.
 * `dedupe_key` (RFC 5322 Message-ID, else the provider message id) keeps a message that moves
 * between mailboxes from being announced twice for one account.
 */
export const mailIngestOutbox = pgTable(
  "mail_ingest_outbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => mailMessages.id, { onDelete: "cascade" }),
    dedupeKey: text("dedupe_key").notNull(),
    schemaVersion: integer("schema_version").notNull(),
    payload: jsonb("payload").$type<MailMessageIngestedEvent>().notNull(),
    status: text("status").$type<"pending" | "delivered" | "failed">().notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    claimId: uuid("claim_id"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    lastErrorCode: text("last_error_code"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_ingest_outbox_dedupe_idx").on(table.accountId, table.dedupeKey),
    uniqueIndex("mail_ingest_outbox_message_idx").on(table.messageId),
    index("mail_ingest_outbox_due_idx").on(table.status, table.availableAt),
    index("mail_ingest_outbox_created_idx").on(table.createdAt),
    check(
      "mail_ingest_outbox_status_check",
      sql`${table.status} IN ('pending', 'delivered', 'failed')`,
    ),
    check("mail_ingest_outbox_attempt_count_check", sql`${table.attemptCount} >= 0`),
    check(
      "mail_ingest_outbox_claim_check",
      sql`(${table.claimId} IS NULL) = (${table.claimExpiresAt} IS NULL)`,
    ),
    check(
      "mail_ingest_outbox_delivered_check",
      sql`(${table.status} = 'delivered') = (${table.deliveredAt} IS NOT NULL)`,
    ),
  ],
);

export const mailCalendarCommitmentIntakes = pgTable(
  "mail_calendar_commitment_intakes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    sourceThreadId: uuid("source_thread_id").references(() => mailThreads.id, {
      onDelete: "set null",
    }),
    sourceMessageId: uuid("source_message_id").references(() => mailMessages.id, {
      onDelete: "set null",
    }),
    remoteThreadId: text("remote_thread_id").notNull(),
    remoteMessageId: text("remote_message_id").notNull(),
    remotePartId: text("remote_part_id").notNull(),
    sourceThreadRevision: timestamp("source_thread_revision", { withTimezone: true }).notNull(),
    sourceFingerprint: text("source_fingerprint").notNull(),
    sourceMessageMailboxIds: jsonb("source_message_mailbox_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    sourceMessageRevision: text("source_message_revision"),
    providerAccountAddressHintHash: text("provider_account_address_hint_hash"),
    attachmentFingerprint: text("attachment_fingerprint").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    attachment: jsonb("attachment").$type<MailAttachment>().notNull(),
    evidenceKind: text("evidence_kind").notNull(),
    authority: text("authority")
      .$type<"provider_projected_unverified" | "server_verified">()
      .notNull()
      .default("provider_projected_unverified"),
    status: text("status")
      .$type<"preview_only" | "pending" | "claimed" | "reconcile" | "succeeded" | "failed">()
      .notNull()
      .default("preview_only"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_calendar_commitment_intake_identity_idx").on(
      table.accountId,
      table.remoteMessageId,
      table.remotePartId,
    ),
    uniqueIndex("mail_calendar_commitment_intake_idempotency_idx").on(table.idempotencyKey),
    index("mail_calendar_commitment_intake_user_status_idx").on(table.userId, table.status),
    check(
      "mail_calendar_commitment_intake_source_fingerprint_check",
      sql`${table.sourceFingerprint} ~ '^[0-9a-f]{64}$' AND ${table.attachmentFingerprint} ~ '^[0-9a-f]{64}$' AND ${table.idempotencyKey} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "mail_calendar_commitment_intake_account_address_hint_hash_check",
      sql`${table.providerAccountAddressHintHash} IS NULL OR ${table.providerAccountAddressHintHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "mail_calendar_commitment_intake_authority_check",
      sql`${table.authority} IN ('provider_projected_unverified', 'server_verified')`,
    ),
    check(
      "mail_calendar_commitment_intake_status_check",
      sql`${table.status} IN ('preview_only', 'pending', 'claimed', 'reconcile', 'succeeded', 'failed')`,
    ),
    check(
      "mail_calendar_commitment_intake_authority_status_check",
      sql`${table.authority} <> 'provider_projected_unverified' OR ${table.status} = 'preview_only'`,
    ),
  ],
);

export const mailDrafts = pgTable(
  "mail_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").references(() => mailThreads.id, { onDelete: "set null" }),
    subject: text("subject").notNull().default(""),
    body: text("body").notNull().default(""),
    to: jsonb("to_addresses").$type<MailAddress[]>().notNull().default([]),
    cc: jsonb("cc_addresses").$type<MailAddress[]>().notNull().default([]),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    sendClaimId: uuid("send_claim_id"),
    sendClaimedAt: timestamp("send_claimed_at", { withTimezone: true }),
    sendStatus: text("send_status")
      .$type<"draft" | "sending" | "sent" | "reconcile">()
      .notNull()
      .default("draft"),
    /** Optional client-chosen create identity; a retry with it returns this draft. */
    createRequestId: uuid("create_request_id"),
    /** Digest of the create request, so a reused identity with other content is refused. */
    createRequestFingerprint: text("create_request_fingerprint"),
    /**
     * The last send claim a person reconciled as not sent. Its provider call may
     * still finish; a late acceptance for this claim records the draft as sent.
     */
    sendReleasedClaimId: uuid("send_released_claim_id"),
    sendReleasedClaimedAt: timestamp("send_released_claimed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("mail_drafts_user_updated_idx").on(table.userId, table.updatedAt),
    uniqueIndex("mail_drafts_create_request_idx")
      .on(table.userId, table.accountId, table.createRequestId)
      .where(sql`${table.createRequestId} IS NOT NULL`),
    check(
      "mail_drafts_create_request_check",
      sql`(${table.createRequestId} IS NULL) = (${table.createRequestFingerprint} IS NULL)`,
    ),
    check(
      "mail_drafts_send_release_check",
      sql`
        (${table.sendReleasedClaimId} IS NULL) = (${table.sendReleasedClaimedAt} IS NULL)
        AND (${table.sendReleasedClaimId} IS NULL OR ${table.sentAt} IS NULL)
      `,
    ),
    check(
      "mail_drafts_send_state_check",
      sql`
        (
          ${table.sendStatus} = 'draft'
          AND ${table.sentAt} IS NULL
          AND ${table.sendClaimId} IS NULL
          AND ${table.sendClaimedAt} IS NULL
        )
        OR (
          ${table.sendStatus} = 'sending'
          AND ${table.sentAt} IS NULL
          AND ${table.sendClaimId} IS NOT NULL
          AND ${table.sendClaimedAt} IS NOT NULL
        )
        OR (
          ${table.sendStatus} = 'reconcile'
          AND ${table.sentAt} IS NULL
          AND ${table.sendClaimId} IS NOT NULL
          AND ${table.sendClaimedAt} IS NOT NULL
        )
        OR (
          ${table.sendStatus} = 'sent'
          AND ${table.sentAt} IS NOT NULL
          AND ${table.sendClaimId} IS NULL
          AND ${table.sendClaimedAt} IS NULL
        )
      `,
    ),
  ],
);

export const mailSnoozes = pgTable(
  "mail_snoozes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    until: timestamp("until", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_snoozes_thread_idx").on(table.threadId),
    index("mail_snoozes_until_idx").on(table.until),
  ],
);

/** A conversation the person kept in the inbox although the plain Mail rules would file it. */
export const mailRuleOverrides = pgTable(
  "mail_rule_overrides",
  {
    threadId: uuid("thread_id")
      .primaryKey()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    keptAt: timestamp("kept_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("mail_rule_overrides_user_idx").on(table.userId)],
);

/**
 * A conversation the person is done with, up to the newest message it held then: it needs no
 * reply and none is expected. A later message counts again.
 */
export const mailThreadClears = pgTable(
  "mail_thread_clears",
  {
    threadId: uuid("thread_id")
      .primaryKey()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clearedThrough: timestamp("cleared_through", { withTimezone: true }).notNull(),
  },
  (table) => [index("mail_thread_clears_user_idx").on(table.userId)],
);

/**
 * An agent's short summary of a conversation, and the event it is about. It describes exactly one
 * message, so it stops being shown once a newer one arrives.
 */
export const mailThreadSummaries = pgTable(
  "mail_thread_summaries",
  {
    threadId: uuid("thread_id")
      .primaryKey()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => mailMessages.id, { onDelete: "cascade" }),
    summary: text("summary").notNull(),
    event: jsonb("event").$type<MailBriefEventInput>(),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("mail_thread_summaries_user_idx").on(table.userId),
    index("mail_thread_summaries_message_idx").on(table.messageId),
    check("mail_thread_summaries_length_check", sql`length(${table.summary}) between 1 and 400`),
  ],
);

/** The person's answer to the new-sender card: let this address into the inbox, or keep it out. */
export const mailSenderScreens = pgTable(
  "mail_sender_screens",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Lowercased email address. */
    address: text("address").notNull(),
    decision: text("decision").$type<"allowed" | "blocked">().notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.address] }),
    check("mail_sender_screens_decision_check", sql`${table.decision} in ('allowed', 'blocked')`),
  ],
);

/**
 * Something an agent did in Mail without the person: archived, snoozed or drafted. The daily recap
 * lists these with Undo; `before` keeps what Undo needs (the mailbox IDs an archive removed).
 */
export const mailHandledActions = pgTable(
  "mail_handled_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").references(() => mailThreads.id, { onDelete: "cascade" }),
    draftId: uuid("draft_id").references(() => mailDrafts.id, { onDelete: "set null" }),
    kind: text("kind").$type<"archived" | "snoozed" | "drafted">().notNull(),
    actorId: text("actor_id"),
    /** Archive: the mailboxes before. Snooze: the snooze end the agent set, to undo only its own. */
    before: jsonb("before")
      .$type<{ mailboxIds?: string[]; snoozedUntil?: string }>()
      .notNull()
      .default({}),
    handledAt: timestamp("handled_at", { withTimezone: true }).notNull(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (table) => [
    index("mail_handled_actions_user_time_idx").on(table.userId, table.handledAt),
    // A draft appears in the recap once, however often its create is retried.
    uniqueIndex("mail_handled_actions_draft_idx")
      .on(table.draftId)
      .where(sql`${table.draftId} is not null`),
    check(
      "mail_handled_actions_kind_check",
      sql`${table.kind} in ('archived', 'snoozed', 'drafted')`,
    ),
  ],
);

/**
 * Per-sender counts behind "needs you": replies, reply speed, stars, decision answers, mail opened
 * then archived and mail never opened. Recomputed from Mail history; never calls a model.
 */
export const mailSenderSignals = pgTable(
  "mail_sender_signals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Lowercased email address. */
    address: text("address").notNull(),
    conversations: integer("conversations").notNull().default(0),
    replies: integer("replies").notNull().default(0),
    /** Median minutes from their message to the person's reply, when there were replies. */
    replyMinutes: integer("reply_minutes"),
    stars: integer("stars").notNull().default(0),
    answeredYes: integer("answered_yes").notNull().default(0),
    answeredNo: integer("answered_no").notNull().default(0),
    openedThenArchived: integer("opened_then_archived").notNull().default(0),
    neverOpened: integer("never_opened").notNull().default(0),
    refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.address] })],
);

/**
 * The person's answers about what Mail learned: a removed habit is never relearned silently, and a
 * broader rule applies only once accepted.
 */
export const mailLearningChoices = pgTable(
  "mail_learning_choices",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    choice: text("choice").$type<"removed" | "accepted" | "declined">().notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.key] }),
    check(
      "mail_learning_choices_choice_check",
      sql`${table.choice} in ('removed', 'accepted', 'declined')`,
    ),
  ],
);

export const mailRules = pgTable(
  "mail_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").references(() => domainProfiles.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    declinedVersion: integer("declined_version"),
    legacyQuery: text("query").notNull().default("__personal_os_rule_v2__"),
    legacyAction: text("action").$type<LegacyMailRuleAction>().notNull().default("archive"),
    description: text("description").notNull().default(""),
    condition: jsonb("condition").$type<MailRuleCondition>(),
    actions: jsonb("actions").$type<MailRuleAction[]>(),
    sourceAccountIds: jsonb("source_account_ids").$type<string[]>().notNull().default([]),
    confidenceThreshold: integer("confidence_threshold_basis_points"),
    policy: text("policy").$type<AgentMutationPolicy>().notNull().default("preview"),
    enabled: boolean("enabled").notNull().default(false),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    index("mail_rules_user_idx").on(table.userId),
    index("mail_rules_user_enabled_idx").on(table.userId, table.enabled),
    check(
      "mail_rules_activation_state_check",
      sql`
        (${table.enabled} = false AND ${table.policy} = 'preview')
        OR (${table.enabled} = true AND ${table.policy} = 'approved_rule')
        OR (
          ${table.enabled} = true
          AND ${table.policy} = 'preview'
          AND ${table.condition} IS NULL
          AND ${table.actions} IS NULL
        )
      `,
    ),
    check("mail_rules_exact_match_confidence_check", sql`${table.confidenceThreshold} IS NULL`),
  ],
);

export const mailRuleWorkItems = pgTable(
  "mail_rule_work_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    ruleId: uuid("rule_id")
      .notNull()
      .references(() => mailRules.id, { onDelete: "cascade" }),
    profileId: uuid("profile_id").references(() => domainProfiles.id, { onDelete: "set null" }),
    threadId: uuid("thread_id").references(() => mailThreads.id, { onDelete: "set null" }),
    remoteThreadId: text("remote_thread_id").notNull(),
    ruleVersion: integer("rule_version").notNull(),
    profileVersion: integer("profile_version").notNull(),
    sourceUpdatedAt: timestamp("source_updated_at", { withTimezone: true }).notNull(),
    action: jsonb("action").$type<MailRuleAction>().notNull(),
    actionFingerprint: text("action_fingerprint").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    status: text("status").$type<MailRuleWorkStatus>().notNull().default("pending"),
    claimId: uuid("claim_id"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    claimMode: text("claim_mode").$type<"execute" | "reconcile">(),
    attemptCount: integer("attempt_count").notNull().default(0),
    providerEffect: text("provider_effect")
      .$type<MailRuleProviderEffect>()
      .notNull()
      .default("none"),
    lastErrorCode: text("last_error_code"),
    lastErrorMessage: text("last_error_message"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_rule_work_identity_idx").on(
      table.accountId,
      table.remoteThreadId,
      table.ruleId,
      table.ruleVersion,
      table.profileVersion,
      table.actionFingerprint,
    ),
    index("mail_rule_work_due_idx").on(table.status, table.nextAttemptAt, table.dueAt),
    index("mail_rule_work_account_idx").on(table.accountId, table.status),
    index("mail_rule_work_thread_status_idx").on(table.threadId, table.status),
    index("mail_rule_work_user_status_idx").on(table.userId, table.accountId, table.status),
    check(
      "mail_rule_work_revision_check",
      sql`${table.ruleVersion} > 0 AND ${table.profileVersion} > 0`,
    ),
    check(
      "mail_rule_work_action_fingerprint_check",
      sql`${table.actionFingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "mail_rule_work_attempt_count_check",
      sql`${table.attemptCount} >= 0 AND ${table.attemptCount} <= 5`,
    ),
    check(
      "mail_rule_work_provider_effect_check",
      sql`${table.providerEffect} IN ('none', 'rejected', 'indeterminate', 'applied')`,
    ),
    check(
      "mail_rule_work_claim_mode_check",
      sql`${table.claimMode} IS NULL OR ${table.claimMode} IN ('execute', 'reconcile')`,
    ),
    check(
      "mail_rule_work_claim_state_check",
      sql`
        (
          ${table.status} = 'claimed'
          AND ${table.claimId} IS NOT NULL
          AND ${table.claimedAt} IS NOT NULL
          AND ${table.claimMode} IS NOT NULL
          AND ${table.completedAt} IS NULL
        )
        OR (
          ${table.status} IN ('pending', 'reconcile')
          AND ${table.claimId} IS NULL
          AND ${table.claimedAt} IS NULL
          AND ${table.claimMode} IS NULL
          AND ${table.completedAt} IS NULL
        )
        OR (
          ${table.status} IN ('succeeded', 'failed')
          AND ${table.claimId} IS NULL
          AND ${table.claimedAt} IS NULL
          AND ${table.claimMode} IS NULL
          AND ${table.completedAt} IS NOT NULL
        )
      `,
    ),
  ],
);

export const mailObligations = pgTable(
  "mail_obligations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    sourceMessageId: uuid("source_message_id").references(() => mailMessages.id, {
      onDelete: "set null",
    }),
    sourceThreadRevision: timestamp("source_revision", { withTimezone: true }).notNull(),
    kind: text("kind").$type<MailObligationKind>().notNull(),
    state: text("state").$type<MailObligationState>().notNull().default("open"),
    owner: jsonb("owner")
      .$type<{ kind: "user" } | { kind: "other"; relationshipRef: string | null }>()
      .notNull(),
    goalIds: jsonb("goal_ids").$type<string[]>().notNull().default([]),
    rationale: text("rationale").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    nextReviewAt: timestamp("next_review_at", { withTimezone: true }),
    closureEvidence: jsonb("closure_evidence")
      .$type<MaterialSourceReference[]>()
      .notNull()
      .default([]),
    confidence: text("confidence")
      .$type<"explicit" | "confirmed" | "inferred_candidate">()
      .notNull()
      .default("explicit"),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    index("mail_obligations_thread_idx").on(table.threadId),
    index("mail_obligations_source_message_idx").on(table.sourceMessageId),
    index("mail_obligations_user_state_idx").on(
      table.userId,
      table.state,
      table.nextReviewAt,
      table.dueAt,
    ),
    uniqueIndex("mail_obligations_open_identity_idx")
      .on(table.userId, table.threadId, table.kind, table.sourceThreadRevision)
      .where(sql`${table.state} IN ('open', 'waiting', 'deferred')`),
    check(
      "mail_obligations_kind_check",
      sql`${table.kind} IN ('reply', 'follow_up', 'decide', 'schedule', 'record', 'security_review')`,
    ),
    check(
      "mail_obligations_state_check",
      sql`${table.state} IN ('open', 'waiting', 'deferred', 'resolved', 'dismissed')`,
    ),
    check(
      "mail_obligations_confidence_check",
      sql`${table.confidence} IN ('explicit', 'confirmed', 'inferred_candidate')`,
    ),
    check("mail_obligations_version_check", sql`${table.version} > 0`),
  ],
);

export const mailThreadDispositions = pgTable(
  "mail_thread_dispositions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    disposition: text("disposition").$type<MailDispositionKind>().notNull(),
    rationale: text("rationale").notNull(),
    sourceThreadRevision: timestamp("source_thread_revision", { withTimezone: true }).notNull(),
    version: integer("version").notNull(),
    current: boolean("current").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("mail_thread_dispositions_current_thread_idx")
      .on(table.threadId)
      .where(sql`${table.current} = true`),
    uniqueIndex("mail_thread_dispositions_thread_version_idx").on(table.threadId, table.version),
    index("mail_thread_dispositions_user_current_idx").on(table.userId, table.current),
    check(
      "mail_thread_dispositions_kind_check",
      sql`${table.disposition} IN ('active', 'deferred', 'waiting', 'delegated', 'reference', 'noise', 'resolved')`,
    ),
    check("mail_thread_dispositions_version_check", sql`${table.version} > 0`),
  ],
);

export const mailStewardshipQuestions = pgTable(
  "mail_stewardship_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    kind: text("kind")
      .$type<
        | "needs_disposition"
        | "needs_owner"
        | "needs_due_date"
        | "needs_correction"
        | "needs_exception"
      >()
      .notNull(),
    reason: text("reason").notNull(),
    options: jsonb("options")
      .$type<Array<{ label: string; value: string }>>()
      .notNull()
      .default([]),
    evidence: jsonb("evidence").$type<MaterialSourceReference[]>().notNull(),
    status: text("status").$type<"open" | "answered" | "dismissed">().notNull().default("open"),
    answer: text("answer"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_stewardship_questions_open_fingerprint_idx")
      .on(table.userId, table.fingerprint)
      .where(sql`${table.status} = 'open'`),
    index("mail_stewardship_questions_user_status_idx").on(table.userId, table.status),
    check(
      "mail_stewardship_questions_fingerprint_check",
      sql`${table.fingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "mail_stewardship_questions_status_check",
      sql`${table.status} IN ('open', 'answered', 'dismissed')`,
    ),
    check(
      "mail_stewardship_questions_answer_check",
      sql`(
        (${table.status} = 'answered' AND ${table.answer} IS NOT NULL AND btrim(${table.answer}) <> '' AND ${table.answeredAt} IS NOT NULL)
        OR
        (${table.status} <> 'answered' AND ${table.answer} IS NULL AND ${table.answeredAt} IS NULL)
      )`,
    ),
    check("mail_stewardship_questions_version_check", sql`${table.version} > 0`),
  ],
);

export const mailRuleProposals = pgTable(
  "mail_rule_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    rationale: text("rationale").notNull(),
    examples: jsonb("examples").$type<string[]>().notNull(),
    counterexamples: jsonb("counterexamples").$type<string[]>().notNull().default([]),
    exceptions: jsonb("exceptions").$type<string[]>().notNull().default([]),
    status: text("status")
      .$type<"proposed" | "dismissed" | "approved">()
      .notNull()
      .default("proposed"),
    approvedRuleId: uuid("approved_rule_id").references(() => mailRules.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("mail_rule_proposals_user_fingerprint_idx").on(table.userId, table.fingerprint),
    index("mail_rule_proposals_user_status_idx").on(table.userId, table.status),
    check("mail_rule_proposals_fingerprint_check", sql`${table.fingerprint} ~ '^[0-9a-f]{64}$'`),
    check(
      "mail_rule_proposals_status_check",
      sql`${table.status} IN ('proposed', 'dismissed', 'approved')`,
    ),
    check("mail_rule_proposals_version_check", sql`${table.version} > 0`),
  ],
);

export const mailStewardshipFeedback = pgTable(
  "mail_stewardship_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    targetType: text("target_type")
      .$type<"obligation" | "disposition" | "question" | "rule_proposal" | "review">()
      .notNull(),
    targetId: uuid("target_id").notNull(),
    kind: text("kind").$type<MailStewardshipFeedbackKind>().notNull(),
    comment: text("comment").notNull(),
    evidence: jsonb("evidence").$type<MaterialSourceReference[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("mail_stewardship_feedback_user_created_idx").on(table.userId, table.createdAt),
    index("mail_stewardship_feedback_target_idx").on(table.targetType, table.targetId),
    check(
      "mail_stewardship_feedback_kind_check",
      sql`${table.kind} IN ('correct', 'incorrect', 'outdated', 'exception')`,
    ),
  ],
);

export const mailReviews = pgTable(
  "mail_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id").references(() => workspaceMaintenanceRuns.id, { onDelete: "set null" }),
    scope: jsonb("scope").$type<MaintenanceScope>().notNull().default({ type: "all_outstanding" }),
    state: text("state").$type<"maintained" | "maintained_with_questions" | "blocked">().notNull(),
    evidenceCutoff: timestamp("evidence_cutoff", { withTimezone: true }).notNull(),
    nextMaintenanceAt: timestamp("next_maintenance_at", { withTimezone: true }).notNull(),
    playbookVersion: text("playbook_version").notNull(),
    rulebookVersion: text("rulebook_version").notNull(),
    profileVersion: integer("profile_version"),
    ledgerFingerprint: text("ledger_fingerprint").notNull(),
    sourceFreshness: text("source_freshness")
      .$type<"current" | "stale" | "partial" | "unavailable">()
      .notNull(),
    health: jsonb("health").$type<MailHealthDimension[]>().notNull(),
    obligationCounts: jsonb("obligation_counts")
      .$type<Record<MailObligationState, number>>()
      .notNull(),
    openQuestionCount: integer("open_question_count").notNull(),
    effectCounts: jsonb("effect_counts")
      .$type<{ failed: number; pending: number; reconcile: number }>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("mail_reviews_user_fingerprint_scope_idx").on(
      table.userId,
      table.ledgerFingerprint,
      table.scope,
    ),
    index("mail_reviews_user_created_idx").on(table.userId, table.createdAt),
    check("mail_reviews_fingerprint_check", sql`${table.ledgerFingerprint} ~ '^[0-9a-f]{64}$'`),
    check(
      "mail_reviews_state_check",
      sql`${table.state} IN ('maintained', 'maintained_with_questions', 'blocked')`,
    ),
    check(
      "mail_reviews_source_freshness_check",
      sql`${table.sourceFreshness} IN ('current', 'stale', 'partial', 'unavailable')`,
    ),
    check(
      "mail_reviews_count_check",
      sql`${table.openQuestionCount} >= 0 AND (${table.profileVersion} IS NULL OR ${table.profileVersion} > 0)`,
    ),
  ],
);

export const calendars = pgTable(
  "calendars",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    provider: text("provider").$type<CalendarProvider>().notNull(),
    remoteCalendarId: text("remote_calendar_id"),
    name: text("name").notNull(),
    color: text("color"),
    timezone: text("timezone").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    isSelected: boolean("is_selected").notNull().default(true),
    isWritable: boolean("is_writable").notNull().default(true),
    syncToken: text("sync_token"),
    syncStartedAt: timestamp("sync_started_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("calendars_user_idx").on(table.userId),
    uniqueIndex("calendars_remote_idx").on(table.accountId, table.remoteCalendarId),
  ],
);

export const connectorSubscriptions = pgTable(
  "connector_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"google" | "icloud" | "imap">().notNull(),
    kind: text("kind").$type<ConnectorSubscriptionKind>().notNull(),
    calendarId: uuid("calendar_id").references(() => calendars.id, { onDelete: "cascade" }),
    channelId: text("channel_id"),
    remoteResourceId: text("remote_resource_id"),
    remoteIdentityHash: text("remote_identity_hash"),
    remoteIdentityHashV2: text("remote_identity_hash_v2"),
    verificationTokenHash: text("verification_token_hash"),
    providerCursor: text("provider_cursor"),
    status: text("status").$type<ConnectorSubscriptionStatus>().notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    renewAfter: timestamp("renew_after", { withTimezone: true }),
    lastNotificationAt: timestamp("last_notification_at", { withTimezone: true }),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
    safeFailureCode: text("safe_failure_code"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    leaseClaimId: uuid("lease_claim_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("connector_subscriptions_identity_idx").on(
      table.accountId,
      table.kind,
      sql`COALESCE(${table.calendarId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    uniqueIndex("connector_subscriptions_channel_idx").on(table.channelId),
    index("connector_subscriptions_due_idx").on(table.status, table.nextAttemptAt),
    check(
      "connector_subscriptions_provider_check",
      sql`${table.provider} IN ('google', 'icloud', 'imap')`,
    ),
    check(
      "connector_subscriptions_kind_check",
      sql`${table.kind} IN ('gmail_mailbox', 'google_calendar_list', 'google_calendar_events', 'icloud_mail_idle', 'imap_mail_idle')`,
    ),
    check(
      "connector_subscriptions_status_check",
      sql`${table.status} IN ('pending', 'active', 'renewing', 'expired', 'failed', 'stopped')`,
    ),
    check("connector_subscriptions_failure_count_check", sql`${table.failureCount} >= 0`),
    check(
      "connector_subscriptions_lease_check",
      sql`(${table.leaseClaimId} IS NULL) = (${table.leaseExpiresAt} IS NULL)`,
    ),
  ],
);

export const connectorSyncTriggers = pgTable(
  "connector_sync_triggers",
  {
    accountId: uuid("account_id")
      .primaryKey()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    reason: text("reason").$type<ConnectorSyncTriggerReason>().notNull(),
    firstTriggeredAt: timestamp("first_triggered_at", { withTimezone: true }).notNull(),
    lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true }).notNull(),
    notificationCount: integer("notification_count").notNull().default(1),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    claimId: uuid("claim_id"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("connector_sync_triggers_due_idx").on(table.availableAt),
    check(
      "connector_sync_triggers_reason_check",
      sql`${table.reason} IN ('initial', 'notification', 'reconciliation', 'manual', 'retry', 'recovery')`,
    ),
    check(
      "connector_sync_triggers_count_check",
      sql`${table.notificationCount} BETWEEN 1 AND 1000000`,
    ),
    check(
      "connector_sync_triggers_time_check",
      sql`${table.firstTriggeredAt} <= ${table.lastTriggeredAt}`,
    ),
    check(
      "connector_sync_triggers_claim_check",
      sql`(${table.claimId} IS NULL) = (${table.claimExpiresAt} IS NULL)`,
    ),
  ],
);

export type RawCalendarEvent = Record<string, unknown>;

export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    calendarId: uuid("calendar_id")
      .notNull()
      .references(() => calendars.id, { onDelete: "cascade" }),
    provider: text("provider").$type<CalendarProvider>().notNull(),
    blockSourceEventId: uuid("block_source_event_id").references(
      (): AnyPgColumn => calendarEvents.id,
      { onDelete: "cascade" },
    ),
    blockMode: text("block_mode").$type<"busy" | "details">(),
    remoteEventId: text("remote_event_id"),
    remoteEtag: text("remote_etag"),
    title: text("title").notNull(),
    notes: text("notes"),
    location: text("location"),
    conferenceUrl: text("conference_url"),
    url: text("url"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    allDay: boolean("all_day").notNull().default(false),
    status: text("status")
      .$type<"confirmed" | "tentative" | "cancelled">()
      .notNull()
      .default("confirmed"),
    recurrence: jsonb("recurrence").$type<string[]>().notNull().default([]),
    eventType: text("event_type")
      .$type<"default" | "focus" | "out_of_office">()
      .notNull()
      .default("default"),
    transparency: text("transparency").$type<"busy" | "free">().notNull().default("busy"),
    visibility: text("visibility")
      .$type<"default" | "private" | "public">()
      .notNull()
      .default("default"),
    reminders: jsonb("reminders").$type<Array<{ minutes: number }>>().notNull().default([]),
    attendees: jsonb("attendees")
      .$type<
        Array<{
          email: string;
          name: string | null;
          response: "needs_action" | "accepted" | "declined" | "tentative";
          isOrganizer: boolean;
        }>
      >()
      .notNull()
      .default([]),
    raw: jsonb("raw").$type<RawCalendarEvent>(),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("calendar_events_user_time_idx").on(table.userId, table.startsAt, table.endsAt),
    index("calendar_events_calendar_time_idx").on(table.calendarId, table.startsAt),
    index("calendar_events_block_source_idx").on(table.blockSourceEventId),
    uniqueIndex("calendar_events_block_destination_idx")
      .on(table.blockSourceEventId, table.calendarId)
      .where(sql`${table.deletedAt} is null`),
    uniqueIndex("calendar_events_remote_idx").on(table.calendarId, table.remoteEventId),
  ],
);

export const taskLists = pgTable(
  "task_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<TaskListKind>().notNull().default("standard"),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    description: text("description"),
    color: text("color"),
    icon: text("icon").$type<TaskListIcon>().notNull().default("list"),
    availability: text("availability")
      .$type<TaskContainerAvailability>()
      .notNull()
      .default("active"),
    revision: integer("revision").notNull().default(1),
    createIdempotencyKey: uuid("create_idempotency_key"),
    createIdempotencyFingerprint: text("create_idempotency_fingerprint"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("task_lists_inbox_per_user_idx")
      .on(table.userId)
      .where(sql`${table.kind} = 'inbox'`),
    uniqueIndex("task_lists_active_name_idx")
      .on(table.userId, table.normalizedName)
      .where(sql`${table.deletedAt} is null`),
    uniqueIndex("task_lists_ownership_idx").on(table.id, table.userId),
    uniqueIndex("task_lists_create_idempotency_idx")
      .on(table.userId, table.createIdempotencyKey)
      .where(sql`${table.createIdempotencyKey} is not null`),
    index("task_lists_user_availability_idx").on(table.userId, table.availability),
    check("task_lists_kind_check", sql`${table.kind} IN ('inbox', 'standard')`),
    check(
      "task_lists_icon_check",
      sql`${table.icon} IN ('list', 'home', 'star', 'target', 'calendar', 'wallet', 'people', 'receipt')`,
    ),
    check(
      "task_lists_availability_check",
      sql`
        (${table.availability} = 'active' AND ${table.archivedAt} IS NULL)
        OR (${table.availability} = 'archived' AND ${table.archivedAt} IS NOT NULL)
      `,
    ),
    check("task_lists_revision_check", sql`${table.revision} > 0`),
    check(
      "task_lists_create_idempotency_check",
      sql`
        (${table.createIdempotencyKey} IS NULL AND ${table.createIdempotencyFingerprint} IS NULL)
        OR (
          ${table.createIdempotencyKey} IS NOT NULL
          AND ${table.createIdempotencyFingerprint} IS NOT NULL
          AND ${table.createIdempotencyFingerprint} ~ '^[0-9a-f]{64}$'
        )
      `,
    ),
  ],
);

export const taskProjects = pgTable(
  "task_projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    listId: uuid("list_id").notNull(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    notes: text("notes"),
    why: text("why"),
    targetDate: date("target_date"),
    lifecycle: text("lifecycle").$type<TaskLifecycle>().notNull().default("open"),
    availability: text("availability")
      .$type<TaskContainerAvailability>()
      .notNull()
      .default("active"),
    revision: integer("revision").notNull().default(1),
    createIdempotencyKey: uuid("create_idempotency_key"),
    createIdempotencyFingerprint: text("create_idempotency_fingerprint"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("task_projects_active_name_idx")
      .on(table.userId, table.listId, table.normalizedName)
      .where(sql`${table.deletedAt} is null`),
    uniqueIndex("task_projects_location_idx").on(table.id, table.userId, table.listId),
    uniqueIndex("task_projects_ownership_idx").on(table.id, table.userId),
    uniqueIndex("task_projects_create_idempotency_idx")
      .on(table.userId, table.createIdempotencyKey)
      .where(sql`${table.createIdempotencyKey} is not null`),
    index("task_projects_list_availability_idx").on(table.userId, table.listId, table.availability),
    foreignKey({
      columns: [table.listId, table.userId],
      foreignColumns: [taskLists.id, taskLists.userId],
      name: "task_projects_list_ownership_fk",
    }),
    check(
      "task_projects_lifecycle_check",
      sql`${table.lifecycle} IN ('open', 'completed', 'cancelled')`,
    ),
    check(
      "task_projects_availability_check",
      sql`
        (${table.availability} = 'active' AND ${table.archivedAt} IS NULL)
        OR (${table.availability} = 'archived' AND ${table.archivedAt} IS NOT NULL)
      `,
    ),
    check(
      "task_projects_lifecycle_timestamps_check",
      sql`
        (${table.lifecycle} = 'open' AND ${table.completedAt} IS NULL AND ${table.cancelledAt} IS NULL)
        OR (
          ${table.lifecycle} = 'completed'
          AND ${table.completedAt} IS NOT NULL
          AND ${table.cancelledAt} IS NULL
        )
        OR (
          ${table.lifecycle} = 'cancelled'
          AND ${table.completedAt} IS NULL
          AND ${table.cancelledAt} IS NOT NULL
        )
      `,
    ),
    check("task_projects_revision_check", sql`${table.revision} > 0`),
    check(
      "task_projects_create_idempotency_check",
      sql`
        (${table.createIdempotencyKey} IS NULL AND ${table.createIdempotencyFingerprint} IS NULL)
        OR (
          ${table.createIdempotencyKey} IS NOT NULL
          AND ${table.createIdempotencyFingerprint} IS NOT NULL
          AND ${table.createIdempotencyFingerprint} ~ '^[0-9a-f]{64}$'
        )
      `,
    ),
  ],
);

export const calendarFindings = pgTable(
  "calendar_findings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fingerprint: text("fingerprint").notNull(),
    kind: text("kind").$type<CalendarFindingKind>().notNull(),
    severity: text("severity").$type<CalendarFindingSeverity>().notNull(),
    status: text("status").$type<CalendarFindingStatus>().notNull().default("open"),
    summary: text("summary").notNull(),
    evidence: jsonb("evidence").$type<CalendarFindingEvidence>().notNull(),
    sourceReferences: jsonb("source_references")
      .$type<MaterialSourceReference[]>()
      .notNull()
      .default([]),
    evidenceCutoff: timestamp("evidence_cutoff", { withTimezone: true }).notNull(),
    playbookVersion: text("playbook_version").notNull(),
    rulebookVersion: text("rulebook_version").notNull(),
    firstObservedAt: timestamp("first_observed_at", { withTimezone: true }).notNull(),
    lastObservedAt: timestamp("last_observed_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("calendar_findings_identity_idx").on(table.userId, table.fingerprint),
    index("calendar_findings_user_status_idx").on(table.userId, table.status, table.lastObservedAt),
    check("calendar_findings_fingerprint_check", sql`${table.fingerprint} ~ '^[0-9a-f]{64}$'`),
    check("calendar_findings_status_check", sql`${table.status} IN ('open', 'resolved')`),
    check(
      "calendar_findings_resolution_check",
      sql`(${table.status} = 'resolved') = (${table.resolvedAt} IS NOT NULL)`,
    ),
  ],
);

export const calendarReviews = pgTable(
  "calendar_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    state: text("state").$type<CalendarReviewState>().notNull(),
    scope: jsonb("scope").$type<CalendarMaintenanceScope>().notNull(),
    scopeStart: timestamp("scope_start", { withTimezone: true }).notNull(),
    scopeEnd: timestamp("scope_end", { withTimezone: true }).notNull(),
    evidenceCutoff: timestamp("evidence_cutoff", { withTimezone: true }).notNull(),
    nextMaintenanceAt: timestamp("next_maintenance_at", { withTimezone: true }).notNull(),
    playbookVersion: text("playbook_version").notNull(),
    rulebookVersion: text("rulebook_version").notNull(),
    profileVersion: integer("profile_version"),
    ledgerFingerprint: text("ledger_fingerprint").notNull(),
    sourceFreshness: jsonb("source_freshness").$type<CalendarSourceFreshness[]>().notNull(),
    health: jsonb("health").$type<CalendarHealthAssessment[]>().notNull(),
    findingSnapshots: jsonb("finding_snapshots").$type<CalendarFinding[]>().notNull(),
    recommendations: jsonb("recommendations").$type<CalendarRecommendation[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("calendar_reviews_user_created_idx").on(table.userId, table.createdAt),
    check("calendar_reviews_fingerprint_check", sql`${table.ledgerFingerprint} ~ '^[0-9a-f]{64}$'`),
    check(
      "calendar_reviews_state_check",
      sql`${table.state} IN ('maintained', 'maintained_with_questions', 'blocked')`,
    ),
    check(
      "calendar_reviews_scope_check",
      sql`${table.scopeStart} <= ${table.evidenceCutoff} AND ${table.evidenceCutoff} <= ${table.scopeEnd}`,
    ),
  ],
);

export const activeReminderPreferences = pgTable(
  "active_reminder_preferences",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    defaultActiveReminder: boolean("default_active_reminder").notNull().default(false),
    // NULL inherits the legacy shared default until this account next saves.
    defaultTaskActiveReminder: boolean("default_task_active_reminder"),
    defaultReminderActiveReminder: boolean("default_reminder_active_reminder"),
    revision: integer("revision").notNull(),
    ...timestamps,
  },
  (table) => [check("active_reminder_preferences_revision_check", sql`${table.revision} > 0`)],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activeReminder: boolean("active_reminder").notNull().default(false),
    title: text("title").notNull(),
    notes: text("notes"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    timezone: text("timezone"),
    priority: text("priority").$type<"low" | "medium" | "high">().notNull().default("medium"),
    kind: text("kind").$type<"reminder" | "task">().notNull().default("reminder"),
    status: text("status")
      .$type<"inbox" | "next" | "scheduled" | "completed" | "cancelled">()
      .notNull()
      .default("inbox"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    estimateMinutes: integer("estimate_minutes"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    taskListId: uuid("task_list_id"),
    taskProjectId: uuid("task_project_id"),
    taskWhy: text("task_why"),
    /** The planner's chosen work day (YYYY-MM-DD). Never a deadline, alert or reservation. */
    taskWorkDay: date("task_work_day", { mode: "string" }),
    /** How a Task repeats (TaskRecurrenceRule); null for a one-off. */
    taskRecurrence: jsonb("task_recurrence").$type<TaskRecurrenceRule>(),
    /** The first Task of a repeat series. Null on that first Task and on one-offs. */
    taskSeriesId: uuid("task_series_id"),
    /** The local date this occurrence was planned for (YYYY-MM-DD). */
    taskOccurrenceDate: date("task_occurrence_date", { mode: "string" }),
    /** What later occurrences use while this one was edited on its own; null when they match. */
    taskSeriesContent: jsonb("task_series_content").$type<TaskSeriesContent>(),
    taskLifecycle: text("task_lifecycle").$type<TaskLifecycle>(),
    taskRevision: integer("task_revision"),
    taskCancelledAt: timestamp("task_cancelled_at", { withTimezone: true }),
    taskCreateIdempotencyKey: uuid("task_create_idempotency_key"),
    taskCreateIdempotencyFingerprint: text("task_create_idempotency_fingerprint"),
    /** Who added a Task. Set for every new Task; shown in shared Projects. */
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Who completed a Task, cleared when it reopens. */
    completedByUserId: uuid("completed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** The one member of a shared Project a Task is handed to. Null for personal Tasks. */
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    unique("reminders_user_id_unique").on(table.userId, table.id),
    index("reminders_active_owner_due_idx")
      .on(table.userId, table.dueAt, table.id)
      .where(
        sql`${table.activeReminder} = true AND ${table.completedAt} IS NULL AND ${table.deletedAt} IS NULL`,
      ),
    index("reminders_user_due_idx").on(table.userId, table.completedAt, table.dueAt),
    index("reminders_task_assignee_idx")
      .on(table.assigneeUserId, table.taskLifecycle)
      .where(sql`${table.assigneeUserId} is not null`),
    index("reminders_user_task_idx").on(table.userId, table.kind, table.status, table.scheduledAt),
    index("reminders_task_list_idx")
      .on(table.userId, table.taskListId, table.taskLifecycle)
      .where(sql`${table.kind} = 'task'`),
    index("reminders_task_project_idx")
      .on(table.userId, table.taskProjectId, table.taskLifecycle)
      .where(sql`${table.kind} = 'task'`),
    uniqueIndex("reminders_task_series_occurrence_idx")
      .on(table.userId, table.taskSeriesId, table.taskOccurrenceDate)
      .where(sql`${table.taskSeriesId} is not null`),
    uniqueIndex("reminders_task_create_idempotency_idx")
      .on(table.userId, table.taskCreateIdempotencyKey)
      .where(sql`${table.taskCreateIdempotencyKey} is not null`),
    foreignKey({
      columns: [table.taskListId, table.userId],
      foreignColumns: [taskLists.id, taskLists.userId],
      name: "reminders_task_list_ownership_fk",
    }),
    foreignKey({
      columns: [table.taskProjectId, table.userId, table.taskListId],
      foreignColumns: [taskProjects.id, taskProjects.userId, taskProjects.listId],
      name: "reminders_task_project_location_fk",
    }),
    check("reminders_kind_check", sql`${table.kind} IN ('reminder', 'task')`),
    check("reminders_priority_check", sql`${table.priority} IN ('low', 'medium', 'high')`),
    check(
      "reminders_legacy_status_check",
      sql`${table.status} IN ('inbox', 'next', 'scheduled', 'completed', 'cancelled')`,
    ),
    check(
      "reminders_task_revision_check",
      sql`${table.taskRevision} IS NULL OR ${table.taskRevision} > 0`,
    ),
    check(
      "reminders_task_create_idempotency_check",
      sql`
        (${table.taskCreateIdempotencyKey} IS NULL AND ${table.taskCreateIdempotencyFingerprint} IS NULL)
        OR (
          ${table.taskCreateIdempotencyKey} IS NOT NULL
          AND ${table.taskCreateIdempotencyFingerprint} IS NOT NULL
          AND ${table.taskCreateIdempotencyFingerprint} ~ '^[0-9a-f]{64}$'
        )
      `,
    ),
    check(
      "reminders_task_fields_check",
      sql`
        (
          ${table.kind} = 'task'
          AND ${table.taskListId} IS NOT NULL
          AND ${table.taskLifecycle} IS NOT NULL
          AND ${table.taskLifecycle} IN ('open', 'completed', 'cancelled')
          AND ${table.taskRevision} IS NOT NULL
          AND (
            (
              ${table.taskLifecycle} = 'open'
              AND ${table.completedAt} IS NULL
              AND ${table.taskCancelledAt} IS NULL
            )
            OR (
              ${table.taskLifecycle} = 'completed'
              AND ${table.completedAt} IS NOT NULL
              AND ${table.taskCancelledAt} IS NULL
            )
            OR (
              ${table.taskLifecycle} = 'cancelled'
              AND ${table.completedAt} IS NULL
              AND ${table.taskCancelledAt} IS NOT NULL
            )
          )
        )
        OR (
          ${table.kind} = 'reminder'
          AND ${table.taskListId} IS NULL
          AND ${table.taskProjectId} IS NULL
          AND ${table.taskWhy} IS NULL
          AND ${table.taskLifecycle} IS NULL
          AND ${table.taskRevision} IS NULL
          AND ${table.taskCancelledAt} IS NULL
          AND ${table.taskCreateIdempotencyKey} IS NULL
          AND ${table.taskCreateIdempotencyFingerprint} IS NULL
        )
      `,
    ),
  ],
);

/** One row per pair of people who share, or shared, a Project. `user_low_id` sorts first. */
export const friendships = pgTable(
  "friendships",
  {
    userLowId: uuid("user_low_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    userHighId: uuid("user_high_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    state: text("state").$type<"active" | "blocked">().notNull().default("active"),
    blockedByUserId: uuid("blocked_by_user_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userLowId, table.userHighId] }),
    index("friendships_high_idx").on(table.userHighId),
    check("friendships_order_check", sql`${table.userLowId} < ${table.userHighId}`),
    check("friendships_state_check", sql`${table.state} IN ('active', 'blocked')`),
    check(
      "friendships_block_check",
      sql`
        (${table.state} = 'active' AND ${table.blockedByUserId} IS NULL)
        OR (
          ${table.state} = 'blocked'
          AND ${table.blockedByUserId} IN (${table.userLowId}, ${table.userHighId})
        )
      `,
    ),
  ],
);

/** A link, or a direct invite to one friend, to join a shared Project. */
export const projectInvites = pgTable(
  "project_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    ownerUserId: uuid("owner_user_id").notNull(),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Set for a direct invite to a friend; null for a link. */
    inviteeUserId: uuid("invitee_user_id").references(() => users.id, { onDelete: "cascade" }),
    /** SHA-256 of a link's token. Null for a direct invite. */
    tokenHash: text("token_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    maxUses: integer("max_uses").notNull().default(1),
    usedCount: integer("used_count").notNull().default(0),
    declinedAt: timestamp("declined_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("project_invites_token_idx")
      .on(table.tokenHash)
      .where(sql`${table.tokenHash} is not null`),
    index("project_invites_invitee_idx")
      .on(table.inviteeUserId, table.expiresAt)
      .where(sql`${table.inviteeUserId} is not null`),
    index("project_invites_project_idx").on(table.projectId),
    foreignKey({
      columns: [table.projectId, table.ownerUserId],
      foreignColumns: [taskProjects.id, taskProjects.userId],
      name: "project_invites_project_fk",
    }).onDelete("cascade"),
    check(
      "project_invites_kind_check",
      sql`(${table.tokenHash} IS NULL) <> (${table.inviteeUserId} IS NULL)`,
    ),
    check(
      "project_invites_token_check",
      sql`${table.tokenHash} IS NULL OR ${table.tokenHash} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      "project_invites_uses_check",
      sql`${table.maxUses} BETWEEN 1 AND 8 AND ${table.usedCount} BETWEEN 0 AND ${table.maxUses}`,
    ),
  ],
);

/** A person, other than its owner, who belongs to a shared Project. */
export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id").notNull(),
    ownerUserId: uuid("owner_user_id").notNull(),
    memberUserId: uuid("member_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    state: text("state").$type<"active" | "left" | "removed">().notNull().default("active"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.memberUserId] }),
    index("project_members_member_idx").on(table.memberUserId, table.state),
    foreignKey({
      columns: [table.projectId, table.ownerUserId],
      foreignColumns: [taskProjects.id, taskProjects.userId],
      name: "project_members_project_fk",
    }).onDelete("cascade"),
    check("project_members_state_check", sql`${table.state} IN ('active', 'left', 'removed')`),
    check("project_members_not_owner_check", sql`${table.memberUserId} <> ${table.ownerUserId}`),
    check(
      "project_members_left_check",
      sql`(${table.state} = 'active') = (${table.leftAt} IS NULL)`,
    ),
  ],
);

export const financeProviderItems = pgTable(
  "finance_provider_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"plaid">().notNull(),
    providerItemId: text("provider_item_id"),
    institutionId: text("institution_id"),
    institutionBranding: jsonb("institution_branding").$type<FinanceInstitutionBranding>(),
    brandingNextRefreshAt: timestamp("branding_next_refresh_at", { withTimezone: true }),
    brandingFailureCode: text("branding_failure_code"),
    legacyGroupingKey: text("legacy_grouping_key"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    syncCursor: text("sync_cursor"),
    syncState: text("sync_state")
      .$type<"current" | "stale" | "retrying" | "blocked">()
      .notNull()
      .default("stale"),
    syncClaimId: uuid("sync_claim_id"),
    syncClaimOwner: text("sync_claim_owner"),
    syncClaimGeneration: integer("sync_claim_generation"),
    syncClaimStartedAt: timestamp("sync_claim_started_at", { withTimezone: true }),
    syncClaimExpiresAt: timestamp("sync_claim_expires_at", { withTimezone: true }),
    lastSyncAttemptAt: timestamp("last_sync_attempt_at", { withTimezone: true }),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }),
    /**
     * Latest database time a webhook or app open asked for a sync. A success whose claim started
     * before this request leaves the Item due again instead of waiting the full poll interval.
     */
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    /** The webhook URL Plaid last confirmed for this Item; null until registered by a sync. */
    webhookUrl: text("webhook_url"),
    syncError: text("sync_error"),
    syncErrorCode: text("sync_error_code"),
    syncErrorCategory: text("sync_error_category").$type<ConnectorFailureCategory>(),
    syncRecovery: text("sync_recovery").$type<ConnectorSyncRecovery>(),
    syncFailureCount: integer("sync_failure_count").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_provider_items_user_idx").on(table.userId),
    index("finance_provider_items_provider_item_idx")
      .on(table.provider, table.providerItemId)
      .where(sql`${table.providerItemId} IS NOT NULL`),
    uniqueIndex("finance_provider_items_remote_identity_idx")
      .on(table.userId, table.provider, table.providerItemId)
      .where(sql`${table.providerItemId} IS NOT NULL`),
    uniqueIndex("finance_provider_items_legacy_identity_idx")
      .on(table.userId, table.provider, table.legacyGroupingKey)
      .where(sql`${table.legacyGroupingKey} IS NOT NULL`),
    index("finance_provider_items_sync_due_idx")
      .on(table.nextSyncAt, table.updatedAt)
      .where(sql`${table.nextSyncAt} IS NOT NULL`),
    index("finance_provider_items_sync_claim_recovery_idx")
      .on(table.syncClaimExpiresAt)
      .where(sql`${table.syncClaimId} IS NOT NULL`),
    check("finance_provider_items_provider_check", sql`${table.provider} = 'plaid'`),
    check(
      "finance_provider_items_identity_check",
      sql`${table.providerItemId} IS NOT NULL OR ${table.legacyGroupingKey} IS NOT NULL`,
    ),
    check(
      "finance_provider_items_sync_state_check",
      sql`${table.syncState} IN ('current', 'stale', 'retrying', 'blocked')`,
    ),
    check(
      "finance_provider_items_sync_claim_check",
      sql`num_nonnulls(${table.syncClaimId}, ${table.syncClaimOwner}, ${table.syncClaimGeneration}, ${table.syncClaimStartedAt}, ${table.syncClaimExpiresAt}) IN (0, 5)`,
    ),
    check(
      "finance_provider_items_sync_claim_generation_check",
      sql`${table.syncClaimGeneration} IS NULL OR ${table.syncClaimGeneration} >= 0`,
    ),
    check("finance_provider_items_sync_failure_count_check", sql`${table.syncFailureCount} >= 0`),
    check(
      "finance_provider_items_sync_failure_check",
      sql`(
        (${table.syncState} IN ('current', 'stale') AND ${table.syncFailureCount} = 0 AND ${table.syncError} IS NULL AND ${table.syncErrorCode} IS NULL AND ${table.syncErrorCategory} IS NULL AND ${table.syncRecovery} IS NULL)
        OR
        (${table.syncState} = 'retrying' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IS NOT NULL AND ${table.syncRecovery} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} = 'automatic')
        OR
        (${table.syncState} = 'blocked' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IS NOT NULL AND ${table.syncRecovery} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} IN ('operator', 'reconnect'))
      )`,
    ),
  ],
);

/** @deprecated Migration-only source retained for historical rows after the 0083 cutover. */
export const financeAutomationSettings = pgTable("finance_automation_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  reviewBypassEnabled: boolean("review_bypass_enabled").notNull().default(false),
  ...timestamps,
});

/** Account-wide review bypass; domains must still be registered by the execution-policy seam. */
export const executionPolicySettings = pgTable(
  "execution_policy_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewBypassEnabled: boolean("review_bypass_enabled").notNull().default(false),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [check("execution_policy_settings_version_check", sql`${table.version} > 0`)],
);

export const financeAccounts = pgTable(
  "finance_accounts",
  {
    contextualRevision: bigint("contextual_revision", { mode: "bigint" }).notNull().default(sql`1`),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<FinanceProvider>().notNull(),
    institution: text("institution").notNull(),
    name: text("name").notNull(),
    userAlias: text("user_alias"),
    kind: text("kind").$type<"cash" | "investment" | "debt" | "other">().notNull().default("cash"),
    kindSource: text("kind_source")
      .$type<"provider" | "user" | "default">()
      .notNull()
      .default("default"),
    providerType: text("provider_type").$type<
      "depository" | "investment" | "brokerage" | "credit" | "loan" | "other"
    >(),
    providerSubtype: text("provider_subtype"),
    /** What the person said this account is; null while nohmi still infers it from the provider. */
    confirmedRole: text("confirmed_role").$type<FinanceAccountRole>(),
    /** The account a vault or bucket lives inside; its balance is counted once, as part of it. */
    parentAccountId: uuid("parent_account_id").references((): AnyPgColumn => financeAccounts.id, {
      onDelete: "set null",
    }),
    /** A card's one purpose. Charges keep their own category; one that doesn't fit is asked about. */
    purposeCategoryId: uuid("purpose_category_id").references(
      (): AnyPgColumn => financeCategories.id,
      { onDelete: "set null" },
    ),
    notes: text("notes"),
    includeInPlanning: boolean("include_in_planning").notNull().default(true),
    ownershipType: text("ownership_type")
      .$type<"individual" | "joint" | "unknown">()
      .notNull()
      .default("unknown"),
    ownershipShareBps: integer("ownership_share_bps"),
    balance: integer("balance_cents"),
    currencyCode: text("currency_code"),
    status: text("status")
      .$type<"connected" | "needs_reauth" | "manual">()
      .notNull()
      .default("manual"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>(),
    providerInstitutionId: text("provider_institution_id"),
    providerAccountMask: text("provider_account_mask"),
    providerPersistentAccountId: text("provider_persistent_account_id"),
    providerAccountName: text("provider_account_name"),
    providerAccountId: text("provider_account_id"),
    providerItemId: text("provider_item_id"),
    providerItemRecordId: uuid("provider_item_record_id").references(
      () => financeProviderItems.id,
      {
        onDelete: "set null",
      },
    ),
    syncCursor: text("sync_cursor"),
    syncState: text("sync_state")
      .$type<"current" | "stale" | "retrying" | "blocked">()
      .notNull()
      .default("stale"),
    syncClaimId: uuid("sync_claim_id"),
    syncClaimExpiresAt: timestamp("sync_claim_expires_at", { withTimezone: true }),
    lastSyncAttemptAt: timestamp("last_sync_attempt_at", { withTimezone: true }),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }),
    syncError: text("sync_error"),
    syncErrorCode: text("sync_error_code"),
    syncErrorCategory: text("sync_error_category").$type<ConnectorFailureCategory>(),
    syncRecovery: text("sync_recovery").$type<ConnectorSyncRecovery>(),
    syncFailureCount: integer("sync_failure_count").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_accounts_contextual_owner_unique").on(table.userId, table.id),
    check("finance_accounts_contextual_revision_check", sql`${table.contextualRevision} > 0`),
    index("finance_accounts_user_idx").on(table.userId),
    index("finance_accounts_provider_item_record_id_idx").on(table.providerItemRecordId),
    index("finance_accounts_sync_claim_idx")
      .on(table.syncClaimExpiresAt)
      .where(sql`${table.syncClaimId} IS NOT NULL`),
    index("finance_accounts_sync_due_idx")
      .on(table.nextSyncAt, table.updatedAt)
      .where(sql`${table.provider} = 'plaid' AND ${table.nextSyncAt} IS NOT NULL`),
    index("finance_accounts_sync_initialization_idx")
      .on(table.id)
      .where(sql`(
        (${table.provider} = 'manual' AND ${table.syncState} = 'stale' AND ${table.nextSyncAt} IS NULL)
        OR
        (${table.provider} = 'plaid' AND ${table.status} = 'connected' AND ${table.syncState} = 'stale' AND ${table.nextSyncAt} IS NULL)
      )`),
    uniqueIndex("finance_accounts_provider_idx").on(
      table.userId,
      table.provider,
      table.providerAccountId,
    ),
    check(
      "finance_accounts_sync_state_check",
      sql`${table.syncState} IN ('current', 'stale', 'retrying', 'blocked')`,
    ),
    check(
      "finance_accounts_currency_code_check",
      sql`${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$'`,
    ),
    index("finance_accounts_parent_account_id_idx")
      .on(table.parentAccountId)
      .where(sql`${table.parentAccountId} IS NOT NULL`),
    check(
      "finance_accounts_confirmed_role_check",
      sql`${table.confirmedRole} IS NULL OR ${table.confirmedRole} IN ('checking', 'savings', 'credit_card', 'retirement', 'investment', 'loan', 'vault', 'other')`,
    ),
    check(
      "finance_accounts_parent_account_check",
      sql`${table.parentAccountId} IS NULL OR (${table.confirmedRole} = 'vault' AND ${table.parentAccountId} <> ${table.id})`,
    ),
    check(
      "finance_accounts_notes_check",
      sql`${table.notes} IS NULL OR char_length(${table.notes}) BETWEEN 1 AND 2000`,
    ),
    check(
      "finance_accounts_kind_source_check",
      sql`${table.kindSource} IN ('provider', 'user', 'default')`,
    ),
    check(
      "finance_accounts_provider_type_check",
      sql`${table.providerType} IS NULL OR ${table.providerType} IN ('depository', 'investment', 'brokerage', 'credit', 'loan', 'other')`,
    ),
    check(
      "finance_accounts_ownership_check",
      sql`(
        (${table.ownershipType} = 'individual' AND ${table.ownershipShareBps} IS NOT NULL AND ${table.ownershipShareBps} = 10000)
        OR (${table.ownershipType} = 'joint' AND ${table.ownershipShareBps} IS NOT NULL AND ${table.ownershipShareBps} BETWEEN 1 AND 10000)
        OR (${table.ownershipType} = 'unknown' AND ${table.ownershipShareBps} IS NULL)
      )`,
    ),
    check(
      "finance_accounts_sync_claim_check",
      sql`(${table.syncClaimId} IS NULL) = (${table.syncClaimExpiresAt} IS NULL)`,
    ),
    check("finance_accounts_sync_failure_count_check", sql`${table.syncFailureCount} >= 0`),
    check(
      "finance_accounts_sync_failure_check",
      sql`(
        (${table.syncState} IN ('current', 'stale') AND ${table.syncFailureCount} = 0 AND ${table.syncError} IS NULL AND ${table.syncErrorCode} IS NULL AND ${table.syncErrorCategory} IS NULL AND ${table.syncRecovery} IS NULL)
        OR
        (${table.syncState} = 'retrying' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} = 'automatic')
        OR
        (${table.syncState} = 'blocked' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} IN ('operator', 'reconnect'))
      )`,
    ),
  ],
);

/** A fresh balance ends an omission. It does not certify the omitted ledger interval. */
export const financeAccountGaps = pgTable(
  "finance_account_gaps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    accountId: uuid("account_id").notNull(),
    itemRecordId: uuid("item_record_id").notNull(),
    previousCursor: text("previous_cursor"),
    lastObservedAt: timestamp("last_observed_at", { withTimezone: true }),
    missingAt: timestamp("missing_at", { withTimezone: true }).notNull(),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "finance_account_gaps_owner_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    uniqueIndex("finance_account_gaps_open_idx")
      .on(table.userId, table.accountId)
      .where(sql`${table.restoredAt} IS NULL`),
  ],
);

export const financeCategories = pgTable(
  "finance_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    group: text("group").notNull(),
    color: text("color"),
    isSystem: boolean("is_system").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_categories_id_user_id_unique").on(table.id, table.userId),
    index("finance_categories_user_idx").on(table.userId),
    uniqueIndex("finance_categories_user_slug_idx").on(table.userId, table.slug),
  ],
);

/** User-owned reporting taxonomy; it never changes transaction categories. */
export const financeBudgetTaxonomies = pgTable(
  "finance_budget_taxonomies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budget_taxonomies_user_active_idx")
      .on(table.userId)
      .where(sql`${table.isActive} = true`),
    index("finance_budget_taxonomies_user_idx").on(table.userId),
    check("finance_budget_taxonomies_version_check", sql`${table.version} > 0`),
  ],
);

export const financeBudgetBuckets = pgTable(
  "finance_budget_buckets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taxonomyId: uuid("taxonomy_id")
      .notNull()
      .references(() => financeBudgetTaxonomies.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    position: integer("position").notNull().default(0),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budget_buckets_taxonomy_name_idx").on(table.taxonomyId, table.name),
    index("finance_budget_buckets_user_idx").on(table.userId, table.taxonomyId),
    check("finance_budget_buckets_position_check", sql`${table.position} >= 0`),
    check("finance_budget_buckets_version_check", sql`${table.version} > 0`),
  ],
);

export const financeBudgetBucketCategories = pgTable(
  "finance_budget_bucket_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taxonomyId: uuid("taxonomy_id")
      .notNull()
      .references(() => financeBudgetTaxonomies.id, { onDelete: "cascade" }),
    bucketId: uuid("bucket_id")
      .notNull()
      .references(() => financeBudgetBuckets.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => financeCategories.id, { onDelete: "restrict" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budget_bucket_categories_taxonomy_category_idx").on(
      table.taxonomyId,
      table.categoryId,
    ),
    uniqueIndex("finance_budget_bucket_categories_bucket_category_idx").on(
      table.bucketId,
      table.categoryId,
    ),
    index("finance_budget_bucket_categories_bucket_idx").on(table.bucketId),
  ],
);

export const financeMerchants = pgTable(
  "finance_merchants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    behavior: text("behavior")
      .$type<"unknown" | "consistent" | "mixed">()
      .notNull()
      .default("unknown"),
    isUserConfirmed: boolean("is_user_confirmed").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index("finance_merchants_user_idx").on(table.userId),
    uniqueIndex("finance_merchants_user_normalized_idx").on(table.userId, table.normalizedName),
  ],
);

export const financeMerchantAliases = pgTable(
  "finance_merchant_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => financeMerchants.id, { onDelete: "cascade" }),
    rawName: text("raw_name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    confidence: integer("confidence_basis_points").notNull().default(10_000),
    source: text("source").$type<"agent" | "provider" | "user">().notNull(),
    ...timestamps,
  },
  (table) => [
    index("finance_merchant_aliases_merchant_idx").on(table.merchantId),
    uniqueIndex("finance_merchant_aliases_user_normalized_idx").on(
      table.userId,
      table.normalizedName,
    ),
  ],
);

export const financeTransactionColumns = () => ({
  contextualRevision: bigint("contextual_revision", { mode: "bigint" }).notNull().default(sql`1`),
  reimbursementRelationshipRevision: bigint("reimbursement_relationship_revision", {
    mode: "bigint",
  })
    .notNull()
    .default(sql`1`),
  reimbursementRelationshipState: jsonb("reimbursement_relationship_state")
    .$type<unknown[]>()
    .notNull()
    .default([]),
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: uuid("account_id")
    .notNull()
    .references(() => financeAccounts.id, { onDelete: "cascade" }),
  merchantId: uuid("merchant_id").references(() => financeMerchants.id, { onDelete: "set null" }),
  categoryId: uuid("category_id").references(() => financeCategories.id, {
    onDelete: "set null",
  }),
  providerTransactionId: text("provider_transaction_id"),
  pendingTransactionId: text("pending_transaction_id"),
  providerCategory: text("provider_category"),
  providerCategoryDetailed: text("provider_category_detailed"),
  providerCategoryConfidence: text("provider_category_confidence"),
  providerDirection: text("provider_direction").$type<"expense" | "income">(),
  merchant: text("merchant").notNull(),
  amount: integer("amount_cents").notNull(),
  currencyCode: text("currency_code"),
  direction: text("direction").$type<TransactionDirection>().notNull(),
  transactionDate: text("transaction_date").notNull(),
  category: text("category"),
  categoryConfidence: integer("category_confidence_basis_points"),
  categorySource: text("category_source").$type<"agent" | "provider" | "rule" | "user">(),
  categoryRationale: text("category_rationale"),
  categoryDecidedAt: timestamp("category_decided_at", { withTimezone: true }),
  needsReview: boolean("needs_review").notNull().default(true),
  pending: boolean("pending").notNull().default(false),
  reconciliationStatus: text("reconciliation_status")
    .$type<"candidate" | "confirmed" | "matched" | "not_applicable">()
    .notNull()
    .default("not_applicable"),
  transferGroupId: uuid("transfer_group_id"),
  notes: text("notes"),
  ...timestamps,
});

export const financeTransactions = pgTable(
  "finance_transactions",
  {
    ...financeTransactionColumns(),
    // Removed provider evidence remains a stable parent for immutable match events.
    providerRemoval: jsonb("provider_removal").$type<
      | {
          removedAt: string;
          providerTransactionId: string;
          receipts: unknown[];
        }
      | {
          kind: "superseded_split_part";
          removedAt: string;
          parentId: string;
          relationshipId: string;
        }
    >(),
  },
  (table) => [
    uniqueIndex("finance_transactions_contextual_parent_unique").on(
      table.userId,
      table.id,
      table.accountId,
    ),
    check(
      "finance_transactions_reimbursement_relationship_revision_check",
      sql`${table.reimbursementRelationshipRevision} > 0`,
    ),
    check("finance_transactions_contextual_revision_check", sql`${table.contextualRevision} > 0`),
    uniqueIndex("finance_transactions_id_user_id_unique").on(table.id, table.userId),
    index("finance_transactions_user_date_idx").on(table.userId, table.transactionDate),
    index("finance_transactions_review_idx").on(table.userId, table.needsReview),
    index("finance_transactions_merchant_idx").on(table.userId, table.merchantId),
    index("finance_transactions_reconciliation_idx").on(table.userId, table.reconciliationStatus),
    uniqueIndex("finance_transactions_provider_idx").on(
      table.accountId,
      table.providerTransactionId,
    ),
    check(
      "finance_transactions_provider_direction_check",
      sql`${table.providerDirection} IS NULL OR ${table.providerDirection} IN ('expense', 'income')`,
    ),
    check(
      "finance_transactions_currency_code_check",
      sql`${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

// A simple, automatically updatable PostgreSQL view. Existing rows and FKs stay in
// the base table. Only the bank removal writer needs the private tombstone payload.
export const financeActiveTransactions = pgView("finance_active_transactions").as((qb) =>
  qb.select().from(financeTransactions).where(sql`${financeTransactions.providerRemoval} is null`),
);

export const financeTransactionAllocations = pgTable(
  "finance_transaction_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => financeCategories.id, { onDelete: "restrict" }),
    amount: integer("amount_cents").notNull(),
    allocationOrder: integer("allocation_order").notNull(),
    treatment: text("treatment").$type<"personal" | "reimbursable">().notNull().default("personal"),
    rationale: text("rationale"),
    revision: integer("revision").notNull().default(1),
    state: text("state").$type<"active" | "invalidated">().notNull().default("active"),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_transaction_allocations_transaction_idx").on(table.transactionId),
    check("finance_transaction_allocations_amount_check", sql`${table.amount} > 0`),
    check("finance_transaction_allocations_order_check", sql`${table.allocationOrder} >= 0`),
    check(
      "finance_transaction_allocations_treatment_check",
      sql`${table.treatment} IN ('personal', 'reimbursable')`,
    ),
    check(
      "finance_transaction_allocations_state_check",
      sql`${table.state} IN ('active', 'invalidated')`,
    ),
    index("finance_transaction_allocations_user_category_idx").on(table.userId, table.categoryId),
    uniqueIndex("finance_transaction_allocations_id_user_id_unique").on(table.id, table.userId),
    uniqueIndex("finance_transaction_allocations_transaction_order_idx")
      .on(table.transactionId, table.allocationOrder)
      .where(sql`${table.state} = 'active'`),
    foreignKey({
      columns: [table.transactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
      name: "finance_transaction_allocations_transaction_user_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.categoryId, table.userId],
      foreignColumns: [financeCategories.id, financeCategories.userId],
      name: "finance_transaction_allocations_category_user_fk",
    }).onDelete("restrict"),
  ],
);

/** Money owed for a reimbursable allocation; bank cash remains on its transaction. */
export const financeReimbursements = pgTable(
  "finance_reimbursements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    allocationId: uuid("allocation_id")
      .notNull()
      .references(() => financeTransactionAllocations.id, { onDelete: "restrict" }),
    expectedAmount: integer("expected_amount_cents").notNull(),
    receivedAmount: integer("received_amount_cents").notNull().default(0),
    payer: text("payer"),
    dueDate: text("due_date"),
    evidence: jsonb("evidence").notNull().default({}),
    rationale: text("rationale").notNull(),
    status: text("status")
      .$type<
        "expected" | "partially_received" | "received" | "overdue" | "cancelled" | "needs_input"
      >()
      .notNull()
      .default("expected"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledEvidence: jsonb("cancelled_evidence"),
    cancelledRationale: text("cancelled_rationale"),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("finance_reimbursements_expected_amount_check", sql`${table.expectedAmount} > 0`),
    check(
      "finance_reimbursements_received_amount_check",
      sql`${table.receivedAmount} >= 0 AND ${table.receivedAmount} <= ${table.expectedAmount}`,
    ),
    check(
      "finance_reimbursements_status_check",
      sql`${table.status} IN ('expected', 'partially_received', 'received', 'overdue', 'cancelled', 'needs_input')`,
    ),
    foreignKey({
      columns: [table.allocationId, table.userId],
      foreignColumns: [financeTransactionAllocations.id, financeTransactionAllocations.userId],
      name: "finance_reimbursements_allocation_user_fk",
    }).onDelete("restrict"),
    uniqueIndex("finance_reimbursements_id_user_id_unique").on(table.id, table.userId),
    index("finance_reimbursements_user_status_due_idx").on(
      table.userId,
      table.status,
      table.dueDate,
    ),
    index("finance_reimbursements_user_allocation_idx").on(table.userId, table.allocationId),
  ],
);

/** A credit may settle several reimbursements and a reimbursement may receive several credits. */
export const financeReimbursementMatches = pgTable(
  "finance_reimbursement_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reimbursementId: uuid("reimbursement_id")
      .notNull()
      .references(() => financeReimbursements.id, { onDelete: "cascade" }),
    creditTransactionId: uuid("credit_transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "restrict" }),
    amount: integer("amount_cents").notNull(),
    evidence: jsonb("evidence").notNull().default({}),
    rationale: text("rationale").notNull(),
    ...timestamps,
  },
  (table) => [
    check("finance_reimbursement_matches_amount_check", sql`${table.amount} > 0`),
    foreignKey({
      columns: [table.reimbursementId, table.userId],
      foreignColumns: [financeReimbursements.id, financeReimbursements.userId],
      name: "finance_reimbursement_matches_reimbursement_user_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.creditTransactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
      name: "finance_reimbursement_matches_credit_user_fk",
    }).onDelete("restrict"),
    uniqueIndex("finance_reimbursement_matches_reimbursement_credit_idx").on(
      table.reimbursementId,
      table.creditTransactionId,
    ),
    index("finance_reimbursement_matches_user_credit_idx").on(
      table.userId,
      table.creditTransactionId,
    ),
  ],
);

/** A real-world movement that can group transfers, refunds, reimbursements, and splits. */
export const financeEconomicEvents = pgTable(
  "finance_economic_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<
        | "duplicate"
        | "income"
        | "other"
        | "purchase"
        | "refund"
        | "reimbursement"
        | "reversal"
        | "split"
        | "transfer"
      >()
      .notNull(),
    stableKey: text("stable_key").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_economic_events_user_stable_key_idx").on(table.userId, table.stableKey),
    index("finance_economic_events_user_updated_idx").on(table.userId, table.updatedAt),
  ],
);

export const financeMembershipColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  economicEventId: uuid("economic_event_id")
    .notNull()
    .references(() => financeEconomicEvents.id, { onDelete: "cascade" }),
  transactionId: uuid("transaction_id")
    .notNull()
    .references(() => financeTransactions.id, { onDelete: "cascade" }),
  ...timestamps,
});
export const financeEventTransactions = pgTable(
  "finance_event_transactions",
  {
    ...financeMembershipColumns(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retirementReason: text("retirement_reason"),
  },
  (table) => [
    index("finance_event_transactions_transaction_lookup_idx").on(table.transactionId),
    index("finance_event_transactions_event_idx").on(table.economicEventId),
    uniqueIndex("finance_event_transactions_event_transaction_idx")
      .on(table.economicEventId, table.transactionId)
      .where(sql`${table.retiredAt} is null`),
    uniqueIndex("finance_event_transactions_transaction_idx")
      .on(table.transactionId)
      .where(sql`${table.retiredAt} is null`),
  ],
);
export const financeActiveEventTransactions = pgView("finance_active_event_transactions").as((qb) =>
  qb
    .select()
    .from(financeEventTransactions)
    .where(sql`${financeEventTransactions.retiredAt} is null`),
);

export const financeTransactionRevisions = pgTable(
  "finance_transaction_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
    provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_transaction_revisions_transaction_version_idx").on(
      table.transactionId,
      table.version,
    ),
    index("finance_transaction_revisions_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const financeRelationshipColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  economicEventId: uuid("economic_event_id")
    .notNull()
    .references(() => financeEconomicEvents.id, { onDelete: "cascade" }),
  relationship: text("relationship")
    .$type<"duplicate" | "refund" | "reimbursement" | "reversal" | "split" | "transfer">()
    .notNull(),
  transactionIds: jsonb("transaction_ids").$type<string[]>().notNull(),
  rationale: text("rationale").notNull(),
  provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
export const financeTransactionRelationships = pgTable(
  "finance_transaction_relationships",
  {
    ...financeRelationshipColumns(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retirementReason: text("retirement_reason"),
  },
  (table) => [index("finance_transaction_relationships_event_idx").on(table.economicEventId)],
);
export const financeActiveTransactionRelationships = pgView(
  "finance_active_transaction_relationships",
).as((qb) =>
  qb
    .select()
    .from(financeTransactionRelationships)
    .where(sql`${financeTransactionRelationships.retiredAt} is null`),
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

// Short-lived direct Link consent. The receipt shares this id but outlives
// the intent. Keep a consumed fingerprint across sign-out until token expiry.
export const financePlaidLinkIntents = pgTable(
  "finance_plaid_link_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    linkTokenDigest: text("link_token_digest").notNull(),
    encryptedLinkToken: jsonb("encrypted_link_token").$type<EncryptedCredentials>(),
    publicTokenDigest: text("public_token_digest"),
    duplicateAccounts: boolean("duplicate_accounts").notNull().default(false),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    retainedAt: timestamp("retained_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("finance_plaid_link_origin_idx").on(t.linkTokenDigest),
    uniqueIndex("finance_plaid_link_token_digest_idx").on(t.publicTokenDigest),
    index("finance_plaid_link_expires_idx").on(t.expiresAt),
    check(
      "finance_plaid_link_claim_shape",
      sql`
      (${t.encryptedLinkToken} is null) = (${t.claimedAt} is not null)
      and (${t.publicTokenDigest} is null) = (${t.claimedAt} is null)
      and (not ${t.duplicateAccounts} or ${t.failedAt} is not null)
      and (${t.retainedAt} is null or (${t.claimedAt} is not null and ${t.failedAt} is null))
      and (${t.failedAt} is null or ${t.claimedAt} is not null)
    `,
    ),
  ],
);

export const financeAccountConnections = pgTable(
  "finance_account_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    status: text("status")
      .$type<"connected" | "disconnected" | "failed" | "needs_reauth" | "pending">()
      .notNull()
      .default("pending"),
    accountIds: jsonb("account_ids").$type<string[]>().notNull().default([]),
    externalHandoffUrl: text("external_handoff_url"),
    encryptedHandoffState: jsonb("encrypted_handoff_state").$type<EncryptedCredentials>(),
    externalHandoffExpiresAt: timestamp("external_handoff_expires_at", { withTimezone: true }),
    lastError: jsonb("last_error").$type<Record<string, unknown>>(),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [index("finance_account_connections_user_status_idx").on(table.userId, table.status)],
);

export const financeCategoryRules = pgTable(
  "finance_category_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantNormalized: text("merchant_normalized").notNull(),
    category: text("category").notNull(),
    rationale: text("rationale"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (table) => [
    index("finance_category_rules_user_idx").on(table.userId),
    uniqueIndex("finance_category_rules_merchant_idx").on(table.userId, table.merchantNormalized),
  ],
);

export const financeBudgets = pgTable(
  "finance_budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => financeCategories.id, {
      onDelete: "set null",
    }),
    bucketId: uuid("bucket_id").references(() => financeBudgetBuckets.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull(),
    month: text("month").notNull(),
    limit: integer("limit_cents").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budgets_user_category_month_idx").on(
      table.userId,
      table.category,
      table.month,
    ),
  ],
);

/** @deprecated Migration-only source retained for historical rows after the 0083 cutover. */
export const financeAgentSettings = pgTable("finance_agent_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  reviewBypassEnabled: boolean("review_bypass_enabled").notNull().default(false),
  version: integer("version").notNull().default(1),
  ...timestamps,
});

/** Immutable snapshots of the facts used to give financial guidance. */
export const financeProfileVersions = pgTable(
  "finance_profile_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    jurisdiction: text("jurisdiction"),
    householdSize: integer("household_size"),
    dependents: integer("dependents"),
    expectedMonthlyTakeHome: integer("expected_monthly_take_home_cents"),
    incomeStability: text("income_stability")
      .$type<"seasonal" | "stable" | "unknown" | "variable">()
      .notNull()
      .default("unknown"),
    liquidReserves: integer("liquid_reserves_cents"),
    debts: jsonb("debts").$type<Record<string, unknown>[]>().notNull().default([]),
    insurance: jsonb("insurance").$type<Record<string, unknown>[]>().notNull().default([]),
    planning: jsonb("planning").$type<Record<string, unknown>>(),
    preferences: jsonb("preferences")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({ notes: [] }),
    employment: jsonb("employment").$type<Record<string, unknown>>(),
    provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull().default({}),
    sourceLegacyProfileId: uuid("source_legacy_profile_id").references(() => financeProfiles.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_profile_versions_user_version_idx").on(table.userId, table.version),
    uniqueIndex("finance_profile_versions_id_user_idx").on(table.id, table.userId),
    index("finance_profile_versions_user_created_idx").on(table.userId, table.createdAt),
  ],
);

/** Stable identity for a budget; revisions are stored in finance_budget_versions. */
export const financeBudgetPlans = pgTable(
  "finance_budget_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    month: text("month").notNull().default(sql`'canonical-' || gen_random_uuid()::text`),
    goalIds: jsonb("goal_ids").$type<string[]>().notNull().default([]),
    assumptions: jsonb("assumptions").$type<string[]>().notNull().default([]),
    rationale: text("rationale").notNull().default(""),
    replace: boolean("replace_existing").notNull().default(true),
    scenarioFingerprint: text("scenario_fingerprint"),
    version: integer("version").notNull().default(1),
    name: text("name").notNull().default("Monthly plan"),
    status: text("status").$type<"active" | "archived">().notNull().default("active"),
    ...timestamps,
  },
  (table) => [
    index("finance_budget_plans_user_status_idx").on(table.userId, table.status),
    uniqueIndex("finance_budget_plans_id_user_idx").on(table.id, table.userId),
    uniqueIndex("finance_budget_plans_user_month_idx").on(table.userId, table.month),
  ],
);

export const financeGoals = pgTable(
  "finance_goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    targetAmount: integer("target_amount_cents").notNull(),
    currentAmount: integer("current_amount_cents").notNull().default(0),
    deadline: text("deadline"),
    priority: text("priority").$type<"high" | "low" | "medium">().notNull().default("medium"),
    status: text("status")
      .$type<"active" | "completed" | "paused" | "removed">()
      .notNull()
      .default("active"),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    index("finance_goals_user_status_idx").on(table.userId, table.status),
    uniqueIndex("finance_goals_owner_id_idx").on(table.userId, table.id),
  ],
);

/**
 * The person's answers to payday questions, one per paycheck and goal. A held amount lowers Safe
 * to spend until `hold_until`; it never moves money or counts as progress on the goal.
 */
export const financePaydayChoices = pgTable(
  "finance_payday_choices",
  {
    /** Derived from the paycheck and goal, so every read asks the same question. */
    id: uuid("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id").notNull(),
    goalId: uuid("goal_id").notNull(),
    status: text("status").$type<"declined" | "held" | "moved" | "open">().notNull(),
    amount: integer("amount_cents").notNull(),
    holdUntil: text("hold_until").notNull(),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_payday_choices_paycheck_goal_idx").on(
      table.userId,
      table.transactionId,
      table.goalId,
    ),
    index("finance_payday_choices_held_idx")
      .on(table.userId, table.holdUntil)
      .where(sql`${table.status} = 'held'`),
    foreignKey({
      name: "finance_payday_choices_transaction_fk",
      columns: [table.transactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_payday_choices_goal_fk",
      columns: [table.userId, table.goalId],
      foreignColumns: [financeGoals.userId, financeGoals.id],
    }).onDelete("cascade"),
    check(
      "finance_payday_choices_status_check",
      sql`${table.status} IN ('open', 'held', 'declined', 'moved')`,
    ),
    check("finance_payday_choices_amount_check", sql`${table.amount} > 0`),
    check("finance_payday_choices_revision_check", sql`${table.revision} > 0`),
  ],
);

export const financeBudgetVersions = pgTable(
  "finance_budget_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    planId: uuid("plan_id")
      .notNull()
      .references(() => financeBudgetPlans.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    profileVersionId: uuid("profile_version_id"),
    status: text("status")
      .$type<"active" | "incomplete" | "proposed" | "retired">()
      .notNull()
      .default("incomplete"),
    effectiveFrom: text("effective_from").notNull(),
    expectedResources: integer("expected_resources_cents").notNull(),
    allocatedTotal: integer("allocated_total_cents").notNull(),
    balanceDelta: integer("balance_delta_cents").notNull(),
    resources: jsonb("resources").$type<Record<string, unknown>[]>().notNull().default([]),
    assumptions: jsonb("assumptions").$type<string[]>().notNull().default([]),
    rationale: text("rationale").notNull(),
    createdByActorType: text("created_by_actor_type").$type<ActorType>(),
    createdByActorId: text("created_by_actor_id"),
    approvedByActorType: text("approved_by_actor_type").$type<ActorType>(),
    approvedByActorId: text("approved_by_actor_id"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budget_versions_id_plan_user_idx").on(
      table.id,
      table.planId,
      table.userId,
    ),
    uniqueIndex("finance_budget_versions_plan_version_idx").on(table.planId, table.version),
    foreignKey({
      columns: [table.profileVersionId, table.userId],
      foreignColumns: [financeProfileVersions.id, financeProfileVersions.userId],
      name: "finance_budget_versions_profile_user_fk",
    }),
    index("finance_budget_versions_user_status_idx").on(
      table.userId,
      table.status,
      table.effectiveFrom,
    ),
    uniqueIndex("finance_budget_versions_user_active_month_idx")
      .on(table.userId, table.effectiveFrom)
      .where(sql`${table.status} = 'active'`),
  ],
);

/** Frozen month-end closes. Each revision is immutable; reopening a month appends one. */
export const financeBudgetCloseRevisions = pgTable(
  "finance_budget_close_revisions",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodMonth: text("period_month").notNull(),
    revision: integer("revision").notNull(),
    cutoff: timestamp("cutoff", { withTimezone: true }).notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.periodMonth, table.revision] }),
    check("finance_budget_close_revisions_revision_check", sql`${table.revision} > 0`),
  ],
);

export const financeBudgetAllocations = pgTable(
  "finance_budget_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    budgetVersionId: uuid("budget_version_id")
      .notNull()
      .references(() => financeBudgetVersions.id, { onDelete: "cascade" }),
    /** Set by the server from the durable bill, goal or category and its role. */
    lineIdentity: text("line_identity"),
    obligationId: uuid("obligation_id").references(() => financeRecurringObligations.id, {
      onDelete: "set null",
    }),
    allocationKey: text("allocation_key").notNull(),
    kind: text("kind").$type<"buffer" | "debt" | "goal" | "savings" | "spending">().notNull(),
    amount: integer("amount_cents").notNull(),
    description: text("description"),
    /** Which part of the budget the line belongs to; null for lines made before groups. */
    lineGroup: text("line_group").$type<"fixed" | "flexible" | "saving">(),
    /** A monthly set-aside for a yearly or quarterly bill; rollover settings treat it apart. */
    setAside: boolean("set_aside").notNull().default(false),
    categoryId: uuid("category_id").references(() => financeCategories.id, {
      onDelete: "set null",
    }),
    accountId: uuid("account_id").references(() => financeAccounts.id, {
      onDelete: "set null",
    }),
    goalId: uuid("goal_id").references(() => financeGoals.id, { onDelete: "set null" }),
    legacyCategory: text("legacy_category"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_budget_allocations_version_key_idx").on(
      table.budgetVersionId,
      table.allocationKey,
    ),
    index("finance_budget_allocations_user_idx").on(table.userId),
    check(
      "finance_budget_allocations_line_group_check",
      sql`${table.lineGroup} IS NULL OR ${table.lineGroup} IN ('fixed', 'flexible', 'saving')`,
    ),
    check(
      "finance_budget_allocations_set_aside_check",
      sql`NOT ${table.setAside} OR ${table.kind} = 'spending'`,
    ),
  ],
);

/** Resumable chat setup state. It does not represent a scheduled or background job. */
export const financeSetupSessions = pgTable(
  "finance_setup_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<
        | "budget_approval"
        | "budget_proposal"
        | "collecting_profile"
        | "initial_maintenance"
        | "settled"
      >()
      .notNull()
      .default("collecting_profile"),
    currentQuestionKey: text("current_question_key"),
    skippedQuestions: jsonb("skipped_questions")
      .$type<Array<{ questionId: string; profileVersion: number }>>()
      .notNull()
      .default([]),
    questionProfileVersionId: uuid("question_profile_version_id"),
    proposalProfileVersionId: uuid("proposal_profile_version_id"),
    budgetVersionId: uuid("budget_version_id").references(() => financeBudgetVersions.id, {
      onDelete: "set null",
    }),
    canonicalMaintenanceRunId: uuid("canonical_maintenance_run_id"),
    maintenanceRunId: uuid("maintenance_run_id").references(() => financeMaintenanceRuns.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      columns: [table.questionProfileVersionId, table.userId],
      foreignColumns: [financeProfileVersions.id, financeProfileVersions.userId],
      name: "finance_setup_sessions_question_profile_user_fk",
    }),
    foreignKey({
      columns: [table.proposalProfileVersionId, table.userId],
      foreignColumns: [financeProfileVersions.id, financeProfileVersions.userId],
      name: "finance_setup_sessions_proposal_profile_user_fk",
    }),
    foreignKey({
      columns: [table.canonicalMaintenanceRunId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
      name: "finance_setup_sessions_canonical_user_fk",
    }),
    index("finance_setup_sessions_user_status_idx").on(table.userId, table.status),
    uniqueIndex("finance_setup_sessions_user_active_idx")
      .on(table.userId)
      .where(sql`${table.status} <> 'settled'`),
  ],
);

/** User-authored baseline for financial inference. Effective-dated rather than overwritten. */
export const financeProfiles = pgTable(
  "finance_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    employer: text("employer"),
    role: text("role"),
    employmentType: text("employment_type").$type<
      "contract" | "full_time" | "part_time" | "self_employed" | "unemployed"
    >(),
    grossAnnualIncome: integer("gross_annual_income_cents"),
    expectedNetPay: integer("expected_net_pay_cents"),
    payFrequency: text("pay_frequency").$type<
      "biweekly" | "irregular" | "monthly" | "semimonthly" | "weekly"
    >(),
    nextPayday: text("next_payday"),
    payAccountId: uuid("pay_account_id").references(() => financeAccounts.id, {
      onDelete: "set null",
    }),
    effectiveDate: text("effective_date").notNull(),
    householdSize: integer("household_size"),
    dependents: integer("dependents"),
    housingStatus: text("housing_status").$type<"owning" | "renting" | "shared" | "other">(),
    monthlyHousingCost: integer("monthly_housing_cost_cents"),
    reserveTargetMonths: integer("reserve_target_months"),
    investmentRiskWillingness: text("investment_risk_willingness").$type<
      "conservative" | "balanced" | "growth"
    >(),
    investmentRiskCapacity: text("investment_risk_capacity").$type<"low" | "moderate" | "high">(),
    ...timestamps,
  },
  (table) => [
    index("finance_profiles_user_effective_idx").on(table.userId, table.effectiveDate),
    uniqueIndex("finance_profiles_user_effective_idx_unique").on(table.userId, table.effectiveDate),
  ],
);

/**
 * Owner-only Finance position inputs: the commitments to hold money for before the next payday and
 * the protection floor to keep untouched. One row per owner and fact. `source` records whether the
 * person said it (`person`), an agent set it (`agent`), or nohmi inferred a default (`inferred`)
 * that upkeep refreshes until a person or agent sets it.
 */
export const financePersonFacts = pgTable(
  "finance_person_facts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fact: text("fact").$type<"commitments" | "protection_policy">().notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    source: text("source").$type<"person" | "agent" | "inferred">().notNull(),
    basis: text("basis").notNull(),
    evidence: jsonb("evidence").$type<string[]>().notNull().default([]),
    recordedBy: text("recorded_by").$type<"user" | "agent" | "system">().notNull(),
    recordedById: text("recorded_by_id").notNull(),
    statedAt: timestamp("stated_at", { withTimezone: true }),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_person_facts_user_fact_idx").on(table.userId, table.fact),
    check(
      "finance_person_facts_fact_check",
      sql`${table.fact} IN ('commitments','protection_policy')`,
    ),
    check(
      "finance_person_facts_source_check",
      sql`${table.source} IN ('person','agent','inferred') AND ${table.recordedBy} IN ('user','agent','system') AND (${table.source} = 'inferred') = (${table.recordedBy} = 'system') AND (${table.statedAt} IS NULL OR ${table.source} = 'person')`,
    ),
    check(
      "finance_person_facts_amount_check",
      sql`${table.amountCents} BETWEEN 0 AND 100000000000 AND ${table.revision} > 0 AND char_length(${table.basis}) BETWEEN 1 AND 2000 AND char_length(${table.recordedById}) BETWEEN 1 AND 240`,
    ),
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

export const financeIncomeStreams = pgTable(
  "finance_income_streams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    payrollJobId: uuid("payroll_job_id"),
    payCalendarDays: integer("pay_calendar_days").array(),
    sourceCurrencyCode: text("source_currency_code"),
    setupPayReviewedAt: timestamp("setup_pay_reviewed_at", { withTimezone: true }),
    payrollTransition:
      jsonb("payroll_transition").$type<import("@personal-os/domain").FinancePayrollTransition>(),
    payer: text("payer").notNull(),
    displayName: text("display_name").notNull(),
    cadence: text("cadence")
      .$type<"biweekly" | "irregular" | "monthly" | "semimonthly" | "weekly">()
      .notNull(),
    expectedAmount: integer("expected_amount_cents").notNull(),
    amountTolerance: integer("amount_tolerance_cents").notNull(),
    nextExpectedDate: text("next_expected_date"),
    lastObservedDate: text("last_observed_date"),
    confidence: integer("confidence_basis_points").notNull(),
    source: text("source").$type<"inferred" | "user">().notNull(),
    status: text("status")
      .$type<"active" | "needs_review" | "paused">()
      .notNull()
      .default("needs_review"),
    scheduleCarry: jsonb("schedule_carry").$type<{ from: number; through: number }>(),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_income_calendar_check",
      sql`${table.payCalendarDays} IS NULL OR (array_ndims(${table.payCalendarDays})=1 AND array_lower(${table.payCalendarDays},1)=1 AND cardinality(${table.payCalendarDays})=CASE WHEN ${table.cadence}='semimonthly' THEN 2 ELSE 1 END AND array_position(${table.payCalendarDays},NULL) IS NULL AND 1<=ALL(${table.payCalendarDays}) AND 31>=ALL(${table.payCalendarDays}) AND (cardinality(${table.payCalendarDays})=1 OR ${table.payCalendarDays}[1]<${table.payCalendarDays}[2]))`,
    ),
    check("finance_income_revision_check", sql`${table.revision} > 0`),
    uniqueIndex("finance_income_owner_id_idx").on(table.userId, table.id),
    index("finance_income_streams_user_status_idx").on(table.userId, table.status),
    uniqueIndex("finance_income_streams_user_payer_idx").on(table.userId, table.payer),
  ],
);

export const financeRecurringObligations = pgTable(
  "finance_recurring_obligations",
  {
    // Retain the selected identity even after a provider withdrawal. Never
    // cascade away a confirmed schedule or reassign it to an unrelated debit.
    anchorTransactionId: uuid("anchor_transaction_id"),
    sourceCurrencyCode: text("source_currency_code"),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").references(() => financeAccounts.id, { onDelete: "set null" }),
    merchantId: uuid("merchant_id").references(() => financeMerchants.id, { onDelete: "set null" }),
    merchant: text("merchant").notNull(),
    displayName: text("display_name").notNull(),
    kind: text("kind").$type<"bill" | "savings" | "subscription">().notNull(),
    cadence: text("cadence")
      .$type<"biweekly" | "irregular" | "monthly" | "quarterly" | "weekly" | "yearly">()
      .notNull(),
    expectedAmount: integer("expected_amount_cents").notNull(),
    amountTolerance: integer("amount_tolerance_cents").notNull(),
    nextExpectedDate: text("next_expected_date"),
    // An earlier due date on the bill's own day, so a shorter month doesn't move it for good.
    // It counts only while the next date still falls on that day.
    dueAnchorDate: text("due_anchor_date"),
    lastObservedDate: text("last_observed_date"),
    confidence: integer("confidence_basis_points").notNull(),
    source: text("source").$type<"inferred" | "user">().notNull(),
    status: text("status")
      .$type<"active" | "cancelled" | "needs_review" | "paused">()
      .notNull()
      .default("needs_review"),
    scheduleCarry: jsonb("schedule_carry").$type<{ from: number; through: number }>(),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("finance_recurring_revision_check", sql`${table.revision} > 0`),
    uniqueIndex("finance_recurring_owner_id_idx").on(table.userId, table.id),
    index("finance_recurring_user_status_idx").on(table.userId, table.status),
    uniqueIndex("finance_recurring_anchor_idx").on(table.userId, table.anchorTransactionId),
    uniqueIndex("finance_recurring_inferred_series_idx")
      .on(table.userId, table.accountId, table.merchant)
      .where(sql`${table.anchorTransactionId} is null`),
  ],
);

/**
 * Bank and card accounts found in connected Mail that aren't linked yet. Only the institution,
 * the kind of account, the last four digits and a reference to the email are kept, with the
 * person's answer: connected, not mine or closed. One row per institution and last four.
 */
export const financeMailAccountFinds = pgTable(
  "finance_mail_account_finds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mailAccountId: uuid("mail_account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    findKey: text("find_key").notNull(),
    institutionKey: text("institution_key").notNull(),
    institution: text("institution").notNull(),
    kind: text("kind")
      .$type<"account" | "checking" | "credit_card" | "investment" | "loan" | "savings">()
      .notNull(),
    last4: text("last4"),
    sender: text("sender").notNull(),
    remoteThreadId: text("remote_thread_id").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    answer: text("answer").$type<"closed" | "connected" | "not_mine">(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("finance_mail_account_finds_revision_check", sql`${table.revision} > 0`),
    check(
      "finance_mail_account_finds_kind_check",
      sql`${table.kind} IN ('account', 'checking', 'credit_card', 'investment', 'loan', 'savings')`,
    ),
    check(
      "finance_mail_account_finds_answer_check",
      sql`${table.answer} IS NULL OR ${table.answer} IN ('closed', 'connected', 'not_mine')`,
    ),
    check(
      "finance_mail_account_finds_last4_check",
      sql`${table.last4} IS NULL OR ${table.last4} ~ '^[0-9]{4}$'`,
    ),
    uniqueIndex("finance_mail_account_finds_user_key_idx").on(table.userId, table.findKey),
  ],
);

/** Where one mailbox's part of a look through Mail has got to. Never holds message content. */
export type FinanceMailScanMailboxProgress = {
  mailAccountId: string;
  provider: "google" | "icloud";
  address: string;
  state: "queued" | "running" | "done" | "failed";
  examined: number;
  total: number | null;
  opened: number;
  /** Gmail's page token, or the IMAP folder and UID to continue below. */
  cursor:
    | string
    | { folder: number; path: string; uidValidity: string; below: number | null }
    | null;
  failure: "reconnect" | "unavailable" | null;
  /** Consecutive transient failures; the mailbox fails after a few. */
  attempts: number;
  /** A provider's rate limit can hold one mailbox back without holding the others. */
  notBefore: string | null;
  /** Bodies opened per institution, so one busy sender can't use up the mailbox's budget. */
  openedByInstitution?: Record<string, number>;
  /** True when the look stopped at its message or body limit with mail still unread. */
  capped?: boolean;
};

/**
 * A durable look through a person's connected Mail for bank and card accounts. One open run per
 * person; the scheduler claims it under a lease, works a page per mailbox, and commits progress
 * and cursors so a run interrupted by a crash or deploy resumes when its lease expires.
 */
export const financeMailScanRuns = pgTable(
  "finance_mail_scan_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: text("status").$type<"queued" | "running" | "done" | "failed">().notNull(),
    mailboxes: jsonb("mailboxes").$type<FinanceMailScanMailboxProgress[]>().notNull(),
    found: integer("found").notNull().default(0),
    /** Passes that failed outright; the run fails after a few rather than retrying forever. */
    passFailures: integer("pass_failures").notNull().default(0),
    leaseClaimId: uuid("lease_claim_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_mail_scan_runs_status_check",
      sql`${table.status} IN ('queued', 'running', 'done', 'failed')`,
    ),
    check(
      "finance_mail_scan_runs_lease_check",
      sql`(${table.status} = 'running') = (${table.leaseClaimId} IS NOT NULL AND ${table.leaseExpiresAt} IS NOT NULL) AND (${table.leaseClaimId} IS NULL) = (${table.leaseExpiresAt} IS NULL)`,
    ),
    check(
      "finance_mail_scan_runs_finished_check",
      sql`(${table.status} IN ('done', 'failed')) = (${table.finishedAt} IS NOT NULL)`,
    ),
    check("finance_mail_scan_runs_found_check", sql`${table.found} >= 0`),
    check("finance_mail_scan_runs_pass_failures_check", sql`${table.passFailures} >= 0`),
    check(
      "finance_mail_scan_runs_mailboxes_check",
      sql`jsonb_typeof(${table.mailboxes}) = 'array' AND jsonb_array_length(${table.mailboxes}) <= 20`,
    ),
    uniqueIndex("finance_mail_scan_runs_open_user_idx")
      .on(table.userId)
      .where(sql`${table.status} IN ('queued', 'running')`),
    index("finance_mail_scan_runs_due_idx")
      .on(table.status, table.nextAttemptAt, table.leaseExpiresAt)
      .where(sql`${table.status} IN ('queued', 'running')`),
    index("finance_mail_scan_runs_user_created_idx").on(table.userId, table.createdAt),
  ],
);

/** Explicit user evidence, immutable except for owner-account erasure. No implicit backfill. */
export const financePlanningEvidence = pgTable(
  "finance_planning_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    goalId: uuid("goal_id"),
    obligationId: uuid("obligation_id"),
    sourceRevision: integer("source_revision").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    fixedness: text("fixedness").$type<"fixed" | "variable">(),
    asOf: text("as_of").notNull(),
    approvalActor: jsonb("approval_actor").$type<{ type: "agent"; id: string }>(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Snapshot identity deliberately has no FK: deleting an account must not rewrite evidence.
    boundAccountId: uuid("bound_account_id"),
    boundCadence: text("bound_cadence").$type<
      "weekly" | "biweekly" | "semimonthly" | "monthly" | "quarterly" | "yearly" | "irregular"
    >(),
  },
  (table) => [
    check(
      "finance_planning_evidence_approval_actor_check",
      sql`${table.approvalActor} IS NULL OR (jsonb_typeof(${table.approvalActor}) = 'object' AND ${table.approvalActor}->>'type' = 'agent' AND length(${table.approvalActor}->>'id') > 0) IS TRUE`,
    ),
    check(
      "finance_planning_evidence_source_check",
      sql`(${table.goalId} IS NOT NULL) <> (${table.obligationId} IS NOT NULL)`,
    ),
    check("finance_planning_evidence_revision_check", sql`${table.sourceRevision} > 0`),
    check(
      "finance_planning_evidence_amount_check",
      sql`${table.amountCents} BETWEEN 0 AND 10000000000`,
    ),
    check("finance_planning_evidence_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check("finance_planning_evidence_actor_check", sql`${table.actorUserId} = ${table.userId}`),
    check(
      "finance_planning_evidence_date_check",
      sql`${table.asOf} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND to_char(${table.asOf}::date, 'YYYY-MM-DD') = ${table.asOf}`,
    ),
    check(
      "finance_planning_evidence_binding_check",
      sql`(${table.obligationId} IS NOT NULL AND ${table.fixedness} IS NOT NULL AND ${table.fixedness} IN ('fixed','variable') AND ${table.boundCadence} IS NOT NULL AND ${table.boundCadence} IN ('weekly','biweekly','semimonthly','monthly','quarterly','yearly','irregular')) OR (${table.goalId} IS NOT NULL AND ${table.fixedness} IS NULL AND ${table.boundAccountId} IS NULL AND ${table.boundCadence} IS NULL)`,
    ),
    foreignKey({
      name: "finance_planning_evidence_goal_owner_fk",
      columns: [table.userId, table.goalId],
      foreignColumns: [financeGoals.userId, financeGoals.id],
    }),
    foreignKey({
      name: "finance_planning_evidence_obligation_owner_fk",
      columns: [table.userId, table.obligationId],
      foreignColumns: [financeRecurringObligations.userId, financeRecurringObligations.id],
    }),
    index("finance_planning_evidence_goal_idx").on(table.userId, table.goalId, table.recordedAt),
    index("finance_planning_evidence_obligation_idx").on(
      table.userId,
      table.obligationId,
      table.recordedAt,
    ),
  ],
);

/** Immutable schedules, canonical actual references, and explicit cash inclusion evidence. */
export const financeRecurringScheduleVersions = pgTable(
  "finance_recurring_schedule_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    actorUserId: uuid("actor_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    approvalActor: jsonb("approval_actor").$type<{ type: "agent"; id: string }>(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    incomeStreamId: uuid("income_stream_id"),
    obligationId: uuid("obligation_id"),
    sourceRevision: integer("source_revision").notNull(),
    accountId: uuid("account_id"),
    cadence: text("cadence").notNull(),
    timezone: text("timezone").notNull(),
    anchorLocalDate: text("anchor_local_date").notNull(),
    effectiveFrom: text("effective_from").notNull(),
    semimonthlyDays: integer("semimonthly_days").array(),
    amountCents: bigint("amount_cents", { mode: "number" }),
    amountBasis: text("amount_basis").notNull(),
    currencyCode: text("currency_code").notNull(),
    supersedesId: uuid("supersedes_id"),
  },
  (table) => [
    check(
      "finance_recurring_schedule_versions_approval_actor_check",
      sql`${table.approvalActor} IS NULL OR (jsonb_typeof(${table.approvalActor}) = 'object' AND ${table.approvalActor}->>'type' = 'agent' AND length(${table.approvalActor}->>'id') > 0) IS TRUE`,
    ),
    check(
      "fin_schedule_source_check",
      sql`(${table.incomeStreamId} IS NOT NULL) <> (${table.obligationId} IS NOT NULL)`,
    ),
    check("fin_schedule_revision_check", sql`${table.sourceRevision} > 0`),
    check(
      "fin_schedule_amount_check",
      sql`${table.amountCents} IS NULL OR ${table.amountCents} BETWEEN 0 AND 10000000000`,
    ),
    check(
      "fin_schedule_basis_check",
      sql`${table.amountBasis} IN ('fixed','variable','unknown') AND (${table.amountBasis} <> 'fixed' OR ${table.amountCents} IS NOT NULL)`,
    ),
    check("fin_schedule_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check(
      "fin_schedule_cadence_check",
      sql`${table.cadence} IN ('weekly','biweekly','semimonthly','monthly','quarterly','yearly','irregular','unknown')`,
    ),
    check("fin_schedule_timezone_check", sql`length(btrim(${table.timezone})) BETWEEN 1 AND 100`),
    check(
      "fin_schedule_anchor_check",
      sql`${table.anchorLocalDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND to_char(${table.anchorLocalDate}::date, 'YYYY-MM-DD') = ${table.anchorLocalDate}`,
    ),
    check(
      "fin_schedule_effective_check",
      sql`${table.effectiveFrom} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND to_char(${table.effectiveFrom}::date, 'YYYY-MM-DD') = ${table.effectiveFrom}`,
    ),
    check(
      "fin_schedule_slots_check",
      sql`(${table.cadence} = 'semimonthly' AND ${table.semimonthlyDays} IS NOT NULL AND array_ndims(${table.semimonthlyDays}) = 1 AND array_lower(${table.semimonthlyDays},1) = 1 AND cardinality(${table.semimonthlyDays}) = 2 AND ${table.semimonthlyDays}[1] IS NOT NULL AND ${table.semimonthlyDays}[2] IS NOT NULL AND ${table.semimonthlyDays}[1] BETWEEN 1 AND 31 AND ${table.semimonthlyDays}[2] BETWEEN 1 AND 31 AND ${table.semimonthlyDays}[1] <> ${table.semimonthlyDays}[2]) OR (${table.cadence} <> 'semimonthly' AND ${table.semimonthlyDays} IS NULL)`,
    ),
    check("fin_schedule_actor_check", sql`${table.actorUserId} = ${table.userId}`),
    check(
      "fin_schedule_self_check",
      sql`${table.supersedesId} IS NULL OR ${table.supersedesId} <> ${table.id}`,
    ),
    foreignKey({
      name: "fin_schedule_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }),
    foreignKey({
      name: "fin_schedule_income_fk",
      columns: [table.userId, table.incomeStreamId],
      foreignColumns: [financeIncomeStreams.userId, financeIncomeStreams.id],
    }),
    foreignKey({
      name: "fin_schedule_obligation_fk",
      columns: [table.userId, table.obligationId],
      foreignColumns: [financeRecurringObligations.userId, financeRecurringObligations.id],
    }),
    foreignKey({
      name: "fin_schedule_supersedes_fk",
      columns: [table.userId, table.supersedesId],
      foreignColumns: [table.userId, table.id],
    }),
    uniqueIndex("fin_schedule_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("fin_schedule_income_revision_idx").on(
      table.userId,
      table.incomeStreamId,
      table.sourceRevision,
    ),
    uniqueIndex("fin_schedule_obligation_revision_idx").on(
      table.userId,
      table.obligationId,
      table.sourceRevision,
    ),
    uniqueIndex("fin_schedule_supersedes_idx").on(table.userId, table.supersedesId),
  ],
);

export const financeRecurringOccurrences = pgTable(
  "finance_recurring_occurrences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    scheduleVersionId: uuid("schedule_version_id").notNull(),
    localDate: text("local_date").notNull(),
    slot: integer("slot").notNull(),
    expectedAmountCents: bigint("expected_amount_cents", { mode: "number" }),
    currencyCode: text("currency_code").notNull(),
  },
  (table) => [
    check(
      "fin_occurrence_date_check",
      sql`${table.localDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND to_char(${table.localDate}::date, 'YYYY-MM-DD') = ${table.localDate}`,
    ),
    check("fin_occurrence_slot_check", sql`${table.slot} BETWEEN 0 AND 1`),
    check(
      "fin_occurrence_amount_check",
      sql`${table.expectedAmountCents} IS NULL OR ${table.expectedAmountCents} BETWEEN 0 AND 10000000000`,
    ),
    check("fin_occurrence_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    foreignKey({
      name: "fin_occurrence_version_fk",
      columns: [table.userId, table.scheduleVersionId],
      foreignColumns: [
        financeRecurringScheduleVersions.userId,
        financeRecurringScheduleVersions.id,
      ],
    }),
    uniqueIndex("fin_occurrence_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("fin_occurrence_identity_idx").on(
      table.userId,
      table.scheduleVersionId,
      table.localDate,
      table.slot,
    ),
  ],
);

export const financeOccurrenceMatchEvents = pgTable(
  "finance_occurrence_match_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    actorUserId: uuid("actor_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    approvalActor: jsonb("approval_actor").$type<{ type: "agent"; id: string }>(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    occurrenceId: uuid("occurrence_id").notNull(),
    kind: text("kind").notNull(),
    allocationId: uuid("allocation_id"),
    incomeTransactionId: uuid("income_transaction_id"),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    allocationRevision: integer("allocation_revision"),
    transactionRevision: bigint("transaction_revision", { mode: "bigint" }).notNull(),
    sourceEvidence: jsonb("source_evidence").$type<Record<string, unknown>>().notNull(),
    rationale: text("rationale").notNull(),
    reversesMatchId: uuid("reverses_match_id"),
  },
  (table) => [
    index("fin_occ_match_income_idx").on(table.incomeTransactionId),
    index("fin_occ_match_allocation_idx").on(table.allocationId),
    check(
      "finance_occurrence_match_events_approval_actor_check",
      sql`${table.approvalActor} IS NULL OR (jsonb_typeof(${table.approvalActor}) = 'object' AND ${table.approvalActor}->>'type' = 'agent' AND length(${table.approvalActor}->>'id') > 0) IS TRUE`,
    ),
    check("fin_occ_match_kind_check", sql`${table.kind} IN ('match','reverse')`),
    check(
      "fin_occ_match_source_check",
      sql`(${table.kind} = 'match' AND ${table.reversesMatchId} IS NULL AND ((${table.allocationId} IS NOT NULL AND ${table.incomeTransactionId} IS NULL AND ${table.allocationRevision} IS NOT NULL AND ${table.allocationRevision} > 0) OR (${table.incomeTransactionId} IS NOT NULL AND ${table.allocationId} IS NULL AND ${table.allocationRevision} IS NULL))) OR (${table.kind} = 'reverse' AND ${table.reversesMatchId} IS NOT NULL AND ${table.allocationId} IS NULL AND ${table.incomeTransactionId} IS NULL AND ${table.allocationRevision} IS NULL)`,
    ),
    check("fin_occ_match_amount_check", sql`${table.amountCents} BETWEEN 1 AND 10000000000`),
    check("fin_occ_match_revision_check", sql`${table.transactionRevision} > 0`),
    check("fin_occ_match_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check("fin_occ_match_evidence_check", sql`jsonb_typeof(${table.sourceEvidence}) = 'object'`),
    check(
      "fin_occ_match_rationale_check",
      sql`length(btrim(${table.rationale})) BETWEEN 1 AND 2000`,
    ),
    check("fin_occ_match_actor_check", sql`${table.actorUserId} = ${table.userId}`),
    check(
      "fin_occ_match_self_check",
      sql`${table.reversesMatchId} IS NULL OR ${table.reversesMatchId} <> ${table.id}`,
    ),
    foreignKey({
      name: "fin_occ_match_occurrence_fk",
      columns: [table.userId, table.occurrenceId],
      foreignColumns: [financeRecurringOccurrences.userId, financeRecurringOccurrences.id],
    }),
    foreignKey({
      name: "fin_occ_match_allocation_fk",
      columns: [table.allocationId, table.userId],
      foreignColumns: [financeTransactionAllocations.id, financeTransactionAllocations.userId],
    }),
    foreignKey({
      name: "fin_occ_match_income_fk",
      columns: [table.incomeTransactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
    }),
    foreignKey({
      name: "fin_occ_match_reverses_fk",
      columns: [table.userId, table.reversesMatchId],
      foreignColumns: [table.userId, table.id],
    }),
    uniqueIndex("fin_occ_match_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("fin_occ_match_reversal_idx").on(table.userId, table.reversesMatchId),
  ],
);

export const financeCashBalanceBases = pgTable(
  "finance_cash_balance_bases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    actorUserId: uuid("actor_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    approvalActor: jsonb("approval_actor").$type<{ type: "agent"; id: string }>(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    accountId: uuid("account_id").notNull(),
    basisRevision: integer("basis_revision").notNull(),
    accountContextualRevision: bigint("account_contextual_revision", { mode: "bigint" }).notNull(),
    kind: text("kind").notNull(),
    amountCents: bigint("amount_cents", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    protectedFloorCents: bigint("protected_floor_cents", { mode: "number" }),
  },
  (table) => [
    check(
      "finance_cash_balance_bases_approval_actor_check",
      sql`${table.approvalActor} IS NULL OR (jsonb_typeof(${table.approvalActor}) = 'object' AND ${table.approvalActor}->>'type' = 'agent' AND length(${table.approvalActor}->>'id') > 0) IS TRUE`,
    ),
    check(
      "fin_balance_basis_revision_check",
      sql`${table.basisRevision} > 0 AND ${table.accountContextualRevision} > 0`,
    ),
    check("fin_balance_basis_kind_check", sql`${table.kind} IN ('current','available')`),
    check(
      "fin_balance_basis_amount_check",
      sql`${table.amountCents} BETWEEN -10000000000 AND 10000000000`,
    ),
    check("fin_balance_basis_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check("fin_balance_basis_validity_check", sql`${table.validUntil} >= ${table.asOf}`),
    check(
      "fin_balance_basis_floor_check",
      sql`${table.protectedFloorCents} IS NULL OR ${table.protectedFloorCents} BETWEEN 0 AND 10000000000`,
    ),
    check("fin_balance_basis_actor_check", sql`${table.actorUserId} = ${table.userId}`),
    foreignKey({
      name: "fin_balance_basis_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }),
    uniqueIndex("fin_balance_basis_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("fin_balance_basis_revision_idx").on(
      table.userId,
      table.accountId,
      table.basisRevision,
    ),
  ],
);

export const financeBalanceInclusions = pgTable(
  "finance_balance_inclusions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
    basisId: uuid("basis_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    transactionContextualRevision: bigint("transaction_contextual_revision", {
      mode: "bigint",
    }).notNull(),
    reimbursementRelationshipRevision: bigint("reimbursement_relationship_revision", {
      mode: "bigint",
    }),
    reflection: text("reflection").notNull(),
  },
  (table) => [
    index("fin_balance_inclusion_transaction_lookup_idx").on(table.transactionId),
    check(
      "fin_balance_inclusion_relationship_revision_check",
      sql`${table.reimbursementRelationshipRevision} IS NULL OR ${table.reimbursementRelationshipRevision} > 0`,
    ),
    check("fin_balance_inclusion_revision_check", sql`${table.transactionContextualRevision} > 0`),
    check(
      "fin_balance_inclusion_reflection_check",
      sql`${table.reflection} IN ('included','not_included')`,
    ),
    foreignKey({
      name: "fin_balance_inclusion_basis_fk",
      columns: [table.userId, table.basisId],
      foreignColumns: [financeCashBalanceBases.userId, financeCashBalanceBases.id],
    }),
    foreignKey({
      name: "fin_balance_inclusion_transaction_fk",
      columns: [table.transactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
    }),
    uniqueIndex("fin_balance_inclusion_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("fin_balance_inclusion_transaction_idx").on(
      table.userId,
      table.basisId,
      table.transactionId,
    ),
  ],
);

export const financeAlerts = pgTable(
  "finance_alerts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    incomeStreamId: uuid("income_stream_id").references(() => financeIncomeStreams.id, {
      onDelete: "cascade",
    }),
    recurringObligationId: uuid("recurring_obligation_id").references(
      () => financeRecurringObligations.id,
      { onDelete: "cascade" },
    ),
    transactionId: uuid("transaction_id").references(() => financeTransactions.id, {
      onDelete: "set null",
    }),
    type: text("type")
      .$type<
        | "income_changed"
        | "income_missing"
        | "recurring_amount_changed"
        | "recurring_missing"
        | "subscription_price_changed"
      >()
      .notNull(),
    severity: text("severity").$type<"info" | "warning">().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    status: text("status").$type<"dismissed" | "open" | "resolved">().notNull().default("open"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_alerts_user_status_idx").on(table.userId, table.status, table.createdAt),
    uniqueIndex("finance_alerts_open_fingerprint_idx").on(
      table.userId,
      table.type,
      table.incomeStreamId,
      table.recurringObligationId,
      table.status,
    ),
  ],
);

export const textingConnections = pgTable(
  "texting_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    encryptedPhoneNumber: jsonb("encrypted_phone_number").$type<EncryptedCredentials>(),
    phoneFingerprint: text("phone_fingerprint"),
    phoneLastFour: text("phone_last_four"),
    country: text("country").$type<TextingCountry>(),
    state: text("state").$type<TextingConnectionState>().notNull().default("active"),
    consentVersion: text("consent_version"),
    consentEpoch: integer("consent_epoch").notNull().default(1),
    conversationRevision: integer("conversation_revision").notNull().default(0),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "texting_connections_verified_phone_check",
      sql`num_nonnulls(
        ${table.encryptedPhoneNumber}, ${table.phoneFingerprint}, ${table.phoneLastFour},
        ${table.country}, ${table.consentVersion}, ${table.verifiedAt}
      ) = 6 OR (
        ${table.state} = 'disconnected' AND num_nonnulls(
          ${table.encryptedPhoneNumber}, ${table.phoneFingerprint}, ${table.phoneLastFour},
          ${table.country}, ${table.consentVersion}, ${table.verifiedAt}
        ) = 0
      )`,
    ),
    uniqueIndex("texting_connections_user_idx").on(table.userId),
    uniqueIndex("texting_connections_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("texting_connections_active_phone_idx")
      .on(table.phoneFingerprint)
      .where(sql`${table.state} <> 'disconnected'`),
  ],
);

export const textingVerificationChallenges = pgTable(
  "texting_verification_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    encryptedPhoneNumber: jsonb("encrypted_phone_number").$type<EncryptedCredentials>().notNull(),
    phoneFingerprint: text("phone_fingerprint").notNull(),
    phoneLastFour: text("phone_last_four").notNull(),
    country: text("country").$type<TextingCountry>().notNull(),
    providerVerificationSid: text("provider_verification_sid"),
    consentVersion: text("consent_version").notNull(),
    status: text("status")
      .$type<
        "starting" | "pending" | "approved" | "expired" | "failed" | "uncertain" | "cancelled"
      >()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("texting_verification_user_idx").on(table.userId, table.createdAt)],
);

export const textMessages = pgTable(
  "text_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => textingConnections.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspaces: jsonb("workspaces")
      .$type<import("@personal-os/domain").TextWorkspace[]>()
      .notNull()
      .default([]),
    senderKind: text("sender_kind").$type<"human" | "agent" | "system">(),
    replyToMessageIds: jsonb("reply_to_message_ids").$type<string[]>().notNull().default([]),
    classifiedAt: timestamp("classified_at", { withTimezone: true }),
    agentRunId: uuid("agent_run_id"),
    replyKey: text("reply_key"),
    replyFinal: boolean("reply_final"),
    providerMessageSid: text("provider_message_sid"),
    direction: text("direction").$type<TextMessageDirection>().notNull(),
    status: text("status").$type<TextMessageStatus>().notNull(),
    body: text("body").notNull(),
    contentKind: text("content_kind").$type<TextContentKind>(),
    predictedSegments: integer("predicted_segments"),
    actualSegments: integer("actual_segments"),
    seriesId: uuid("series_id"),
    seriesPart: integer("series_part"),
    seriesTotal: integer("series_total"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    occurredAtSource: text("occurred_at_source").$type<TextOccurredAtSource>().notNull(),
    providerSubmittedAt: timestamp("provider_submitted_at", { withTimezone: true }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "text_messages_provider_submitted_check",
      sql`${table.providerSubmittedAt} IS NULL OR (${table.direction} = 'outbound' AND ${table.providerMessageSid} IS NOT NULL)`,
    ),
    uniqueIndex("text_messages_agent_reply_idx").on(table.userId, table.agentRunId, table.replyKey),
    check(
      "text_messages_sender_kind_check",
      sql`${table.senderKind} IS NULL OR ${table.senderKind} IN ('human','agent','system')`,
    ),
    uniqueIndex("text_messages_provider_sid_idx").on(table.providerMessageSid),
    uniqueIndex("text_messages_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("text_messages_owner_id_connection_idx").on(
      table.userId,
      table.id,
      table.connectionId,
    ),
    index("text_messages_conversation_idx").on(table.connectionId, table.occurredAt, table.id),
    index("text_messages_user_outbound_idx").on(table.userId, table.direction, table.createdAt),
  ],
);

export const managedMailNotices = pgTable(
  "managed_mail_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    actionKey: text("action_key").notNull(),
    connectionId: uuid("connection_id").notNull(),
    consentEpoch: integer("consent_epoch").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    state: text("state")
      .$type<"pending" | "suppressed" | "submitted" | "failed">()
      .notNull()
      .default("pending"),
    failures: integer("failures").notNull().default(0),
    messageId: uuid("message_id"),
  },
  (t) => [
    unique().on(t.userId, t.threadId, t.actionKey),
    foreignKey({
      columns: [t.userId, t.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.userId, t.messageId],
      foreignColumns: [textMessages.userId, textMessages.id],
    }),
    check(
      "managed_mail_notices_state_check",
      sql`${t.state} IN ('pending','submitted','suppressed','failed')`,
    ),
    index("managed_mail_notices_due_idx").on(t.dueAt, t.id).where(sql`${t.state} = 'pending'`),
  ],
);
export const todayDashboardNotices = pgTable(
  "today_dashboard_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: text("planning_date").notNull(),
    revision: integer("revision").notNull(),
    kind: text("kind").$type<"morning" | "weekly" | "plans_changed">().notNull(),
    connectionId: uuid("connection_id").notNull(),
    consentEpoch: integer("consent_epoch").notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    failures: integer("failures").notNull().default(0),
    state: text("state")
      .$type<"pending" | "submitted" | "suppressed" | "failed">()
      .notNull()
      .default("pending"),
    messageId: uuid("message_id"),
  },
  (t) => [
    unique().on(t.userId, t.date, t.revision),
    check(
      "today_dashboard_notices_kind_check",
      sql`${t.kind} IN ('morning','weekly','plans_changed')`,
    ),
    check(
      "today_dashboard_notices_state_check",
      sql`${t.state} IN ('pending','submitted','suppressed','failed')`,
    ),
    foreignKey({
      columns: [t.userId, t.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.userId, t.messageId],
      foreignColumns: [textMessages.userId, textMessages.id],
    }),
    index("today_dashboard_notices_due_idx")
      .on(t.nextAttemptAt, t.id)
      .where(sql`${t.state} = 'pending'`),
  ],
);

/** Admission of an inbound message from the signed SMS webhook or authenticated web conversation. The message records its origin. */
export const textInboundClaims = pgTable(
  "text_inbound_claims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    messageId: uuid("message_id").notNull(),
    consentEpoch: integer("consent_epoch").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("text_inbound_claims_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("text_inbound_claims_owner_id_connection_idx").on(
      table.userId,
      table.id,
      table.connectionId,
    ),
    uniqueIndex("text_inbound_claims_message_idx").on(table.messageId),
    foreignKey({
      name: "text_inbound_claims_connection_fk",
      columns: [table.userId, table.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }).onDelete("no action"),
    foreignKey({
      name: "text_inbound_claims_message_fk",
      columns: [table.userId, table.messageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }).onDelete("no action"),
    check("text_inbound_claims_epoch_check", sql`${table.consentEpoch} > 0`),
  ],
);

/**
 * The first signed delivery of a provider message fixes the only owner that may ever
 * receive it. Stored before the provider lookup and kept after rejection, so a retry
 * after the number moves to another owner or consent epoch is dropped. No content.
 */
export const textInboundDeliveries = pgTable(
  "text_inbound_deliveries",
  {
    providerMessageSid: text("provider_message_sid").primaryKey(),
    phoneFingerprint: text("phone_fingerprint").notNull(),
    connectionId: uuid("connection_id").references(() => textingConnections.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    consentEpoch: integer("consent_epoch"),
    reservedAt: timestamp("reserved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // Deleting the owner or connection nulls the route, which still rejects every retry.
  (table) => [index("text_inbound_deliveries_user_idx").on(table.userId)],
);

/** Mutable completion state is separate from immutable signed inbound evidence. */
export const financeSmsCompletions = pgTable(
  "finance_sms_completions",
  {
    claimId: uuid("claim_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    disposition: text("disposition")
      .$type<"answer_received" | "context_captured" | "clarification_required">()
      .notNull(),
    contextId: uuid("context_id"),
    acknowledgementMessageId: uuid("acknowledgement_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "finance_sms_completions_claim_fk",
      columns: [table.userId, table.claimId, table.connectionId],
      foreignColumns: [
        textInboundClaims.userId,
        textInboundClaims.id,
        textInboundClaims.connectionId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_sms_completions_context_fk",
      columns: [table.userId, table.contextId],
      foreignColumns: [financeContexts.userId, financeContexts.id],
    }).onDelete("no action"),
    foreignKey({
      name: "finance_sms_completions_ack_fk",
      columns: [table.userId, table.acknowledgementMessageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }).onDelete("no action"),
    check(
      "finance_sms_completions_disposition_check",
      sql`${table.disposition} IN ('answer_received','context_captured','clarification_required')`,
    ),
    check(
      "finance_sms_completions_context_check",
      sql`(${table.disposition}='context_captured')=(${table.contextId} IS NOT NULL)`,
    ),
  ],
);

/** One immutable outbound work item with one stable, independently recoverable child operation. */
export const textReplyBindings = pgTable(
  "text_reply_bindings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    outboundMessageId: uuid("outbound_message_id").notNull(),
    consentEpoch: integer("consent_epoch").notNull(),
    itemNumber: integer("item_number").notNull(),
    workKind: text("work_kind").$type<"question" | "approval" | "repair">().notNull(),
    workId: uuid("work_id").notNull(),
    workRevision: text("work_revision").notNull(),
    actionRevision: text("action_revision").notNull(),
    answerMode: text("answer_mode").$type<"choices" | "free_text">().notNull(),
    answerVocabulary: jsonb("answer_vocabulary").$type<string[]>(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    operationId: uuid("operation_id").notNull(),
    inboundClaimId: uuid("inbound_claim_id"),
    canonicalAnswer: text("canonical_answer"),
    state: text("state")
      .$type<
        | "open"
        | "expired"
        | "pending"
        | "waiting"
        | "uncertain"
        | "accepted"
        | "blocked"
        | "unavailable"
      >()
      .notNull()
      .default("open"),
    resultRevision: text("result_revision"),
    reasonCode: text("reason_code"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("text_reply_bindings_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("text_reply_bindings_operation_idx").on(table.userId, table.operationId),
    uniqueIndex("text_reply_bindings_outbound_item_idx").on(
      table.userId,
      table.outboundMessageId,
      table.itemNumber,
    ),
    uniqueIndex("text_reply_bindings_inbound_item_idx")
      .on(table.inboundClaimId, table.itemNumber)
      .where(sql`${table.inboundClaimId} IS NOT NULL`),
    index("text_reply_bindings_recovery_idx").on(table.state, table.updatedAt),
    foreignKey({
      name: "text_reply_bindings_connection_fk",
      columns: [table.userId, table.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }).onDelete("no action"),
    foreignKey({
      name: "text_reply_bindings_outbound_fk",
      columns: [table.userId, table.outboundMessageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }).onDelete("no action"),
    foreignKey({
      name: "text_reply_bindings_claim_fk",
      columns: [table.userId, table.inboundClaimId, table.connectionId],
      foreignColumns: [
        textInboundClaims.userId,
        textInboundClaims.id,
        textInboundClaims.connectionId,
      ],
    }).onDelete("no action"),
    check("text_reply_bindings_epoch_check", sql`${table.consentEpoch} > 0`),
    check("text_reply_bindings_item_check", sql`${table.itemNumber} BETWEEN 1 AND 3`),
    check(
      "text_reply_bindings_work_check",
      sql`${table.workKind} IN ('question','approval','repair') AND length(${table.workRevision}) BETWEEN 1 AND 200 AND length(${table.actionRevision}) BETWEEN 1 AND 200`,
    ),
    check(
      "text_reply_bindings_state_check",
      sql`${table.state} IN ('open','expired','pending','waiting','uncertain','accepted','blocked','unavailable')`,
    ),
    check(
      "text_reply_bindings_mode_check",
      sql`(${table.answerMode} = 'choices' AND ${table.answerVocabulary} IS NOT NULL) OR (${table.answerMode} = 'free_text' AND ${table.answerVocabulary} IS NULL)`,
    ),
    check(
      "text_reply_bindings_vocabulary_check",
      sql`CASE WHEN ${table.answerVocabulary} IS NULL THEN ${table.answerMode} = 'free_text' WHEN jsonb_typeof(${table.answerVocabulary}) = 'array' THEN jsonb_array_length(${table.answerVocabulary}) BETWEEN 1 AND 8 ELSE false END`,
    ),
    check(
      "text_reply_bindings_attachment_check",
      sql`(${table.state} IN ('open','expired') AND ${table.inboundClaimId} IS NULL AND ${table.canonicalAnswer} IS NULL AND ${table.resultRevision} IS NULL AND ${table.reasonCode} IS NULL) OR (${table.state} NOT IN ('open','expired') AND ${table.inboundClaimId} IS NOT NULL AND ${table.canonicalAnswer} IS NOT NULL)`,
    ),
  ],
);

export const textingConsentEvents = pgTable(
  "texting_consent_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id").references(() => textingConnections.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    phoneFingerprint: text("phone_fingerprint").notNull(),
    kind: text("kind")
      .$type<
        "verified_opt_in" | "provider_stop" | "provider_start" | "provider_block" | "disconnected"
      >()
      .notNull(),
    source: text("source").$type<"nohmi" | "twilio">().notNull(),
    providerEventId: text("provider_event_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("texting_consent_phone_idx").on(table.phoneFingerprint, table.occurredAt),
    uniqueIndex("texting_consent_provider_event_idx")
      .on(table.providerEventId)
      .where(sql`${table.providerEventId} IS NOT NULL`),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    actorId: text("actor_id"),
    requestId: text("request_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_user_time_idx").on(table.userId, table.createdAt),
    index("audit_events_entity_idx").on(table.entityType, table.entityId),
  ],
);

// Retain remote-message identities across mailbox reimports; only first observation can alert.
export const desktopMailState = pgTable("desktop_mail_state", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => calendarAccounts.id, { onDelete: "cascade" }),
  establishedAt: timestamp("established_at", { withTimezone: true }).notNull(),
});
export const desktopMailActivity = pgTable(
  "desktop_mail_activity",
  {
    sequence: bigserial("sequence", { mode: "bigint" }).primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    remoteMessageId: text("remote_message_id").notNull(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
    eligible: boolean("eligible").notNull().default(false),
  },
  (table) => [
    uniqueIndex("desktop_mail_activity_remote_idx").on(table.accountId, table.remoteMessageId),
    index("desktop_mail_activity_user_sequence_idx").on(table.userId, table.sequence),
  ],
);

/** Capture pointers and immutable snapshots; migration 0085 defers both cycle FKs. */
export const financeContexts = pgTable(
  "finance_contexts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    currentRevision: bigint("current_revision", { mode: "bigint" }).notNull(),
    ...timestamps,
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex("finance_contexts_user_id_unique").on(table.userId, table.id),
    index("finance_contexts_user_updated_idx").on(table.userId, table.updatedAt, table.id),
    check("finance_contexts_revision_check", sql`${table.currentRevision} > 0`),
    // Drizzle does not express DEFERRABLE INITIALLY DEFERRED; 0085 supplies it.
    foreignKey({
      name: "finance_contexts_current_revision_fk",
      columns: [table.userId, table.id, table.currentRevision],
      foreignColumns: [
        financeContextRevisions.userId,
        financeContextRevisions.contextId,
        financeContextRevisions.revision,
      ],
    }),
  ],
);

export const financeContextRevisions = pgTable(
  "finance_context_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    contextId: uuid("context_id").notNull(),
    revision: bigint("revision", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validThrough: timestamp("valid_through", { withTimezone: true }),
    participants: jsonb("participants").$type<string[]>().notNull().default([]),
    paymentChannel: text("payment_channel"),
    expectedCents: bigint("expected_cents", { mode: "bigint" }),
    categoryId: uuid("category_id"),
    transactionIds: jsonb("transaction_ids").$type<string[]>().notNull().default([]),
    status: text("status").$type<"active" | "expired" | "cancelled">().notNull(),
    sourceKind: text("source_kind").$type<"app" | "agent" | "sms" | "expiry">().notNull(),
    actorType: text("actor_type").$type<"user" | "agent" | "system">().notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    operationId: uuid("operation_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex("finance_context_revisions_user_context_revision_unique").on(
      table.userId,
      table.contextId,
      table.revision,
    ),
    foreignKey({
      name: "finance_context_revisions_context_fk",
      columns: [table.userId, table.contextId],
      foreignColumns: [financeContexts.userId, financeContexts.id],
    }).onDelete("cascade"),
    check("finance_context_revisions_revision_check", sql`${table.revision} > 0`),
    check(
      "finance_context_revisions_text_check",
      sql`char_length(${table.text}) BETWEEN 1 AND 10000 AND ${table.text}=btrim(${table.text})`,
    ),
    check(
      "finance_context_revisions_window_check",
      sql`${table.validFrom} IS NULL OR ${table.validThrough} IS NULL OR ${table.validFrom} <= ${table.validThrough}`,
    ),
    check(
      "finance_context_revisions_participants_check",
      sql`COALESCE(finance_context_participants_valid(${table.participants}), false)`,
    ),
    check(
      "finance_context_revisions_payment_check",
      sql`${table.paymentChannel} IS NULL OR (char_length(${table.paymentChannel}) BETWEEN 1 AND 100 AND ${table.paymentChannel}=btrim(${table.paymentChannel}))`,
    ),
    check(
      "finance_context_revisions_cents_check",
      sql`${table.expectedCents} IS NULL OR ${table.expectedCents} BETWEEN -9007199254740991 AND 9007199254740991`,
    ),
    check("finance_context_revisions_category_check", sql`${table.categoryId} IS NULL`),
    check(
      "finance_context_revisions_transactions_check",
      sql`${table.transactionIds} = '[]'::jsonb`,
    ),
    check(
      "finance_context_revisions_status_check",
      sql`${table.status} IN ('active','expired','cancelled')`,
    ),
    check(
      "finance_context_revisions_source_check",
      sql`${table.sourceKind} IN ('app','agent','sms','expiry')`,
    ),
    check(
      "finance_context_revisions_actor_check",
      sql`${table.actorType} IN ('user','agent','system') AND char_length(${table.actorId}) BETWEEN 1 AND 240`,
    ),
    check(
      "finance_context_revisions_request_check",
      sql`char_length(${table.requestId}) BETWEEN 1 AND 240`,
    ),
    check(
      "finance_context_revisions_operation_check",
      sql`(${table.sourceKind}='expiry')=(${table.operationId} IS NULL)`,
    ),
    check(
      "finance_context_revisions_provenance_check",
      sql`(${table.sourceKind} IN ('app','sms') AND ${table.actorType}='user') OR (${table.sourceKind}='agent' AND ${table.actorType}='agent') OR (${table.sourceKind}='expiry' AND ${table.actorType}='system' AND ${table.actorId}='finance-context-expiry')`,
    ),
  ],
);

function notificationReferenceCheck(column: AnyPgColumn) {
  return sql`COALESCE(jsonb_typeof(${column}) = 'object'
    AND ${column} ?& ARRAY['id','domain','kind','revision','actionRevision']
    AND (${column} - ARRAY['id','domain','kind','revision','actionRevision']) = '{}'::jsonb
    AND ${column}->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND ${column}->>'domain' = 'finances'
    AND ${column}->>'kind' IN ('question','approval','repair')
    AND jsonb_typeof(${column}->'revision') = 'string'
    AND char_length(btrim(${column}->>'revision')) BETWEEN 1 AND 200
    AND jsonb_typeof(${column}->'actionRevision') = 'string'
    AND char_length(btrim(${column}->>'actionRevision')) BETWEEN 1 AND 200, false)`;
}

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").$type<"global" | "finances">().notNull(),
    revision: integer("revision").notNull(),
    preferences: jsonb("preferences").$type<NotificationPreferences>().notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("notification_preferences_owner_scope_idx").on(table.userId, table.scope),
    check("notification_preferences_scope_check", sql`${table.scope} IN ('global', 'finances')`),
    check("notification_preferences_revision_check", sql`${table.revision} > 0`),
    check(
      "notification_preferences_value_check",
      sql`COALESCE(
    jsonb_typeof(${table.preferences}) = 'object'
    AND ${table.preferences} ?& ARRAY['enabled','quietMode','quietStartMinute','quietEndMinute','reminderDays','detail']
    AND (${table.preferences} - ARRAY['enabled','quietMode','quietStartMinute','quietEndMinute','reminderDays','detail']) = '{}'::jsonb
    AND jsonb_typeof(${table.preferences}->'enabled') = 'boolean'
    AND ${table.preferences}->>'quietMode' IN ('window','any_time')
    AND ${table.preferences}->>'detail' IN ('minimal','context')
    AND (${table.preferences}->>'quietStartMinute')::numeric BETWEEN 0 AND 1439
    AND mod((${table.preferences}->>'quietStartMinute')::numeric, 1) = 0
    AND jsonb_typeof(${table.preferences}->'quietStartMinute') = 'number'
    AND (${table.preferences}->>'quietEndMinute')::numeric BETWEEN 0 AND 1439
    AND mod((${table.preferences}->>'quietEndMinute')::numeric, 1) = 0
    AND jsonb_typeof(${table.preferences}->'quietEndMinute') = 'number'
    AND (${table.preferences}->>'quietMode' = 'any_time' OR ${table.preferences}->>'quietStartMinute' <> ${table.preferences}->>'quietEndMinute')
    AND (${table.preferences}->'reminderDays' = 'null'::jsonb OR
      (jsonb_typeof(${table.preferences}->'reminderDays') = 'number' AND (${table.preferences}->>'reminderDays')::numeric BETWEEN 1 AND 365 AND mod((${table.preferences}->>'reminderDays')::numeric, 1) = 0)), false)`,
    ),
  ],
);

export const notificationIntents = pgTable(
  "notification_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    domain: text("domain").$type<"finances">().notNull(),
    workId: uuid("work_id").notNull(),
    work: jsonb("work").$type<FinanceHumanWorkRef>().notNull(),
    state: text("state").notNull().default("pending"),
    reason: text("reason"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("notification_intents_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("notification_intents_work_idx").on(table.userId, table.domain, table.workId),
    check(
      "notification_intents_work_check",
      sql`${table.domain} = 'finances' AND ${table.work}->>'domain' = ${table.domain} AND ${table.work}->>'id' = ${table.workId}::text`,
    ),
    check(
      "notification_intents_state_check",
      sql`${table.state} IN ('pending','deferred','blocked','resolved')`,
    ),
    check("notification_intents_ref_check", notificationReferenceCheck(table.work)),
    index("notification_intents_owner_state_idx").on(table.userId, table.state),
  ],
);

export const notificationDeliveryAttempts = pgTable(
  "notification_delivery_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    state: text("state").$type<NotificationDeliveryState>().notNull(),
    reason: text("reason"),
    claimId: uuid("claim_id").notNull(),
    generation: integer("generation").notNull().default(1),
    leaseUntil: timestamp("lease_until", { withTimezone: true }).notNull(),
    connectionId: uuid("connection_id"),
    consentEpoch: integer("consent_epoch"),
    messageId: uuid("message_id"),
    timeZone: text("time_zone"),
    timezoneRevision: timestamp("timezone_revision", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("notification_attempts_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("notification_attempts_message_idx").on(table.messageId),
    foreignKey({
      columns: [table.userId, table.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }),
    foreignKey({
      columns: [table.userId, table.messageId],
      foreignColumns: [textMessages.userId, textMessages.id],
    }),
    index("notification_attempts_due_idx").on(table.userId, table.state, table.leaseUntil),
    check(
      "notification_attempts_generation_check",
      sql`${table.generation} > 0 AND ${table.consentEpoch} > 0`,
    ),
    check(
      "notification_attempts_connection_check",
      sql`${table.connectionId} IS NOT NULL AND ${table.consentEpoch} IS NOT NULL`,
    ),
    check(
      "notification_attempts_state_check",
      sql`${table.state} IN ('claimed','submitting','accepted','uncertain','failed','suppressed')`,
    ),
    check(
      "notification_attempts_submission_check",
      sql`${table.state} IN ('claimed','suppressed') OR (${table.messageId} IS NOT NULL AND ${table.connectionId} IS NOT NULL AND ${table.consentEpoch} IS NOT NULL AND ${table.submittedAt} IS NOT NULL AND ${table.timeZone} IS NOT NULL AND ${table.timezoneRevision} IS NOT NULL)`,
    ),
  ],
);

export const notificationAttemptItems = pgTable(
  "notification_attempt_items",
  {
    userId: uuid("user_id").notNull(),
    attemptId: uuid("attempt_id").notNull(),
    intentId: uuid("intent_id").notNull(),
    work: jsonb("work").$type<FinanceHumanWorkRef>().notNull(),
  },
  (table) => [
    uniqueIndex("notification_attempt_items_idx").on(table.attemptId, table.intentId),
    check("notification_attempt_items_ref_check", notificationReferenceCheck(table.work)),
    foreignKey({
      columns: [table.userId, table.attemptId],
      foreignColumns: [notificationDeliveryAttempts.userId, notificationDeliveryAttempts.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId, table.intentId],
      foreignColumns: [notificationIntents.userId, notificationIntents.id],
    }).onDelete("cascade"),
  ],
);

export const financeBudgetPolicies = pgTable(
  "finance_budget_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    planId: uuid("plan_id").notNull(),
    lifecycleRevision: integer("lifecycle_revision").notNull(),
    state: text("state").notNull(),
    createdByActorId: text("created_by_actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    disabledByActorId: text("disabled_by_actor_id"),
  },
  (table) => [
    check(
      "finance_budget_policies_scalar_contract_check",
      sql`finance_budget_policy_json_valid(to_jsonb(id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(user_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(plan_id),'uuid') IS TRUE AND isfinite(created_at) AND created_at>='0001-01-01T00:00:00Z'::timestamptz AND created_at<'10000-01-01T00:00:00Z'::timestamptz AND isfinite(updated_at) AND updated_at>='0001-01-01T00:00:00Z'::timestamptz AND updated_at<'10000-01-01T00:00:00Z'::timestamptz AND (disabled_at IS NULL OR (isfinite(disabled_at) AND disabled_at>='0001-01-01T00:00:00Z'::timestamptz AND disabled_at<'10000-01-01T00:00:00Z'::timestamptz))`,
    ),
    check("finance_budget_policies_revision_check", sql`lifecycle_revision >= 1`),
    check(
      "finance_budget_policies_state_check",
      sql`(state = 'draft' AND disabled_at IS NULL AND disabled_by_actor_id IS NULL) OR (state = 'disabled' AND disabled_at IS NOT NULL AND disabled_by_actor_id IS NOT NULL)`,
    ),
    foreignKey({
      name: "finance_budget_policies_owner_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_budget_policies_plan_fk",
      columns: [table.planId, table.userId],
      foreignColumns: [financeBudgetPlans.id, financeBudgetPlans.userId],
    }),
    uniqueIndex("finance_budget_policies_id_plan_user_idx").on(
      table.id,
      table.planId,
      table.userId,
    ),
    uniqueIndex("finance_budget_policies_id_user_idx").on(table.id, table.userId),
    index("finance_budget_policies_user_updated_idx").on(table.userId, table.updatedAt, table.id),
    index("finance_budget_policies_user_plan_state_idx").on(
      table.userId,
      table.planId,
      table.state,
    ),
  ],
);

export const financeBudgetPolicyVersions = pgTable(
  "finance_budget_policy_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    policyId: uuid("policy_id").notNull(),
    planId: uuid("plan_id").notNull(),
    version: integer("version").notNull(),
    baselineBudgetVersionId: uuid("baseline_budget_version_id").notNull(),
    periodMonth: text("period_month").notNull(),
    periodFrom: text("period_from").notNull(),
    periodThrough: text("period_through").notNull(),
    timezone: text("timezone").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    perChangeCapCents: integer("per_change_cap_cents").notNull(),
    monthlyCapCents: integer("monthly_cap_cents").notNull(),
    currency: text("currency").notNull(),
    rollover: text("rollover").notNull(),
    accounting: text("accounting").notNull(),
    usageScope: text("usage_scope").notNull(),
    directions: jsonb("directions").$type<FinanceBudgetPolicyTerms["directions"]>().notNull(),
    protections: jsonb("protections").$type<FinanceBudgetPolicyTerms["protections"]>().notNull(),
    createdByActorId: text("created_by_actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "finance_budget_policy_versions_scalar_contract_check",
      sql`finance_budget_policy_json_valid(to_jsonb(id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(user_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(policy_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(plan_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(baseline_budget_version_id),'uuid') IS TRUE AND isfinite(created_at) AND created_at>='0001-01-01T00:00:00Z'::timestamptz AND created_at<'10000-01-01T00:00:00Z'::timestamptz AND isfinite(expires_at) AND expires_at>='0001-01-01T00:00:00Z'::timestamptz AND expires_at<'10000-01-01T00:00:00Z'::timestamptz`,
    ),
    check(
      "finance_budget_policy_versions_contract_check",
      sql`finance_budget_policy_json_valid(directions,'directions') IS TRUE AND finance_budget_policy_json_valid(protections,'protections') IS TRUE AND finance_budget_policy_json_valid(jsonb_build_object('from',period_from,'through',period_through,'timezone',timezone),'period') IS TRUE`,
    ),
    check("finance_budget_policy_versions_version_check", sql`version >= 1`),
    check(
      "finance_budget_policy_versions_period_check",
      sql`period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND period_from = period_month || '-01' AND period_through = to_char((period_from::date + interval '1 month - 1 day'), 'YYYY-MM-DD') AND char_length(timezone) BETWEEN 1 AND 100`,
    ),
    check(
      "finance_budget_policy_versions_caps_check",
      sql`per_change_cap_cents >= 0 AND monthly_cap_cents >= 0`,
    ),
    check(
      "finance_budget_policy_versions_terms_check",
      sql`currency = 'USD' AND rollover = 'none' AND accounting = 'gross_positive_allocation_deltas' AND usage_scope = 'user_month_all_policy_versions'`,
    ),
    check(
      "finance_budget_policy_versions_directions_check",
      sql`jsonb_typeof(directions) = 'array' AND octet_length(directions::text) <= 131072`,
    ),
    check(
      "finance_budget_policy_versions_protections_check",
      sql`jsonb_typeof(protections) = 'array' AND octet_length(protections::text) <= 131072`,
    ),
    check(
      "finance_budget_policy_versions_entries_check",
      sql`jsonb_array_length(directions) <= 500 AND jsonb_array_length(protections) <= 500`,
    ),
    foreignKey({
      name: "finance_budget_policy_versions_owner_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_budget_policy_versions_policy_fk",
      columns: [table.policyId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetPolicies.id,
        financeBudgetPolicies.planId,
        financeBudgetPolicies.userId,
      ],
    }),
    foreignKey({
      name: "finance_budget_policy_versions_baseline_fk",
      columns: [table.baselineBudgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    uniqueIndex("finance_budget_policy_versions_id_user_idx").on(table.id, table.userId),
    uniqueIndex("finance_budget_policy_versions_policy_owner_idx").on(
      table.id,
      table.policyId,
      table.planId,
      table.userId,
    ),
    uniqueIndex("finance_budget_policy_versions_policy_version_idx").on(
      table.policyId,
      table.version,
    ),
    index("finance_budget_policy_versions_user_policy_version_idx").on(
      table.userId,
      table.policyId,
      table.version,
    ),
    index("finance_budget_policy_versions_user_expiry_idx").on(table.userId, table.expiresAt),
  ],
);

export const financeBudgetRevisionProposals = pgTable(
  "finance_budget_revision_proposals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    policyId: uuid("policy_id").notNull(),
    policyVersionId: uuid("policy_version_id").notNull(),
    planId: uuid("plan_id").notNull(),
    profileVersionId: uuid("profile_version_id"),
    baselineBudgetVersionId: uuid("baseline_budget_version_id").notNull(),
    activeBudgetVersionId: uuid("active_budget_version_id"),
    latestBudgetVersionId: uuid("latest_budget_version_id"),
    candidateSnapshot: jsonb("candidate_snapshot")
      .$type<FinanceBudgetPolicyPlanSnapshot>()
      .notNull(),
    candidateHash: text("candidate_hash").notNull(),
    state: text("state").notNull(),
    lifecycleRevision: integer("lifecycle_revision").notNull(),
    createdByActorId: text("created_by_actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnByActorId: text("withdrawn_by_actor_id"),
  },
  (table) => [
    check(
      "finance_budget_revision_proposals_scalar_contract_check",
      sql`finance_budget_policy_json_valid(to_jsonb(id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(user_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(policy_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(policy_version_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(plan_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(baseline_budget_version_id),'uuid') IS TRUE AND (profile_version_id IS NULL OR (finance_budget_policy_json_valid(to_jsonb(profile_version_id),'uuid') IS TRUE)) AND (active_budget_version_id IS NULL OR (finance_budget_policy_json_valid(to_jsonb(active_budget_version_id),'uuid') IS TRUE)) AND (latest_budget_version_id IS NULL OR (finance_budget_policy_json_valid(to_jsonb(latest_budget_version_id),'uuid') IS TRUE)) AND isfinite(created_at) AND created_at>='0001-01-01T00:00:00Z'::timestamptz AND created_at<'10000-01-01T00:00:00Z'::timestamptz AND isfinite(updated_at) AND updated_at>='0001-01-01T00:00:00Z'::timestamptz AND updated_at<'10000-01-01T00:00:00Z'::timestamptz AND (withdrawn_at IS NULL OR (isfinite(withdrawn_at) AND withdrawn_at>='0001-01-01T00:00:00Z'::timestamptz AND withdrawn_at<'10000-01-01T00:00:00Z'::timestamptz))`,
    ),
    check(
      "finance_budget_revision_proposals_contract_check",
      sql`finance_budget_policy_json_valid(candidate_snapshot,'plan') IS TRUE AND candidate_snapshot->>'userId'=user_id::text AND candidate_snapshot->>'planId'=plan_id::text`,
    ),
    check("finance_budget_revision_proposals_revision_check", sql`lifecycle_revision >= 1`),
    check(
      "finance_budget_revision_proposals_state_check",
      sql`(state = 'inactive' AND withdrawn_at IS NULL AND withdrawn_by_actor_id IS NULL) OR (state = 'withdrawn' AND withdrawn_at IS NOT NULL AND withdrawn_by_actor_id IS NOT NULL)`,
    ),
    check(
      "finance_budget_revision_proposals_candidate_snapshot_check",
      sql`jsonb_typeof(candidate_snapshot) = 'object' AND octet_length(candidate_snapshot::text) <= 524288`,
    ),
    check(
      "finance_budget_revision_proposals_hash_check",
      sql`candidate_hash ~ '^sha256:[0-9a-f]{64}$'`,
    ),
    foreignKey({
      name: "finance_budget_revision_proposals_owner_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_budget_revision_proposals_policy_version_fk",
      columns: [table.policyVersionId, table.policyId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetPolicyVersions.id,
        financeBudgetPolicyVersions.policyId,
        financeBudgetPolicyVersions.planId,
        financeBudgetPolicyVersions.userId,
      ],
    }),
    foreignKey({
      name: "finance_budget_revision_proposals_plan_fk",
      columns: [table.planId, table.userId],
      foreignColumns: [financeBudgetPlans.id, financeBudgetPlans.userId],
    }),
    foreignKey({
      name: "finance_budget_revision_proposals_profile_fk",
      columns: [table.profileVersionId, table.userId],
      foreignColumns: [financeProfileVersions.id, financeProfileVersions.userId],
    }),
    foreignKey({
      name: "finance_budget_revision_proposals_baseline_fk",
      columns: [table.baselineBudgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    foreignKey({
      name: "finance_budget_revision_proposals_active_fk",
      columns: [table.activeBudgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    foreignKey({
      name: "finance_budget_revision_proposals_latest_fk",
      columns: [table.latestBudgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    uniqueIndex("finance_budget_proposals_version_user_idx").on(
      table.id,
      table.policyVersionId,
      table.userId,
    ),
    uniqueIndex("finance_budget_revision_proposals_id_user_idx").on(table.id, table.userId),
    index("finance_budget_revision_proposals_user_state_created_idx").on(
      table.userId,
      table.state,
      table.createdAt,
      table.id,
    ),
    index("finance_budget_revision_proposals_user_policy_created_idx").on(
      table.userId,
      table.policyId,
      table.createdAt,
    ),
  ],
);

export const financeBudgetPolicyPreviews = pgTable(
  "finance_budget_policy_previews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    proposalId: uuid("proposal_id").notNull(),
    policyVersionId: uuid("policy_version_id").notNull(),
    policyLifecycleRevision: integer("policy_lifecycle_revision").notNull(),
    proposalLifecycleRevision: integer("proposal_lifecycle_revision").notNull(),
    inputSnapshot: jsonb("input_snapshot").$type<FinanceBudgetPolicyEvaluationInput>().notNull(),
    resultSnapshot: jsonb("result_snapshot").$type<FinanceBudgetPolicyEvaluation>().notNull(),
    previewHash: text("preview_hash").notNull(),
    evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdByActorId: text("created_by_actor_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "finance_budget_policy_previews_scalar_contract_check",
      sql`finance_budget_policy_json_valid(to_jsonb(id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(user_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(proposal_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(policy_version_id),'uuid') IS TRUE AND isfinite(created_at) AND created_at>='0001-01-01T00:00:00Z'::timestamptz AND created_at<'10000-01-01T00:00:00Z'::timestamptz AND isfinite(evaluated_at) AND evaluated_at>='0001-01-01T00:00:00Z'::timestamptz AND evaluated_at<'10000-01-01T00:00:00Z'::timestamptz AND isfinite(expires_at) AND expires_at>='0001-01-01T00:00:00Z'::timestamptz AND expires_at<'10000-01-01T00:00:00Z'::timestamptz`,
    ),
    check(
      "finance_budget_policy_previews_contract_check",
      sql`finance_budget_policy_json_valid(input_snapshot,'input') IS TRUE AND finance_budget_policy_json_valid(result_snapshot,'result') IS TRUE AND result_snapshot->'input'=input_snapshot AND (input_snapshot->>'evaluatedAt')::timestamptz=evaluated_at AND expires_at <= (input_snapshot->'terms'->>'expiresAt')::timestamptz AND input_snapshot->'observed'->>'userId'=user_id::text AND input_snapshot->'observed'->'policy'->>'id'=policy_version_id::text`,
    ),
    check(
      "finance_budget_policy_previews_revision_check",
      sql`policy_lifecycle_revision >= 1 AND proposal_lifecycle_revision >= 1`,
    ),
    check("finance_budget_policy_previews_expiry_check", sql`expires_at > evaluated_at`),
    check(
      "finance_budget_policy_previews_input_snapshot_check",
      sql`jsonb_typeof(input_snapshot) = 'object' AND octet_length(input_snapshot::text) <= 2097152`,
    ),
    check(
      "finance_budget_policy_previews_result_snapshot_check",
      sql`jsonb_typeof(result_snapshot) = 'object' AND octet_length(result_snapshot::text) <= 4194304`,
    ),
    check("finance_budget_policy_previews_hash_check", sql`preview_hash ~ '^sha256:[0-9a-f]{64}$'`),
    check(
      "finance_budget_policy_previews_execution_check",
      sql`COALESCE(result_snapshot->'executionAvailable' = 'false'::jsonb AND result_snapshot->>'kind' IN ('hypothetical_preview','denied'), false)`,
    ),
    foreignKey({
      name: "finance_budget_policy_previews_owner_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_budget_policy_previews_proposal_fk",
      columns: [table.proposalId, table.policyVersionId, table.userId],
      foreignColumns: [
        financeBudgetRevisionProposals.id,
        financeBudgetRevisionProposals.policyVersionId,
        financeBudgetRevisionProposals.userId,
      ],
    }),
    foreignKey({
      name: "finance_budget_policy_previews_policy_version_fk",
      columns: [table.policyVersionId, table.userId],
      foreignColumns: [financeBudgetPolicyVersions.id, financeBudgetPolicyVersions.userId],
    }),
    uniqueIndex("finance_budget_policy_previews_id_user_idx").on(table.id, table.userId),
    index("finance_budget_policy_previews_user_proposal_created_idx").on(
      table.userId,
      table.proposalId,
      table.createdAt,
      table.id,
    ),
    index("finance_budget_policy_previews_user_expiry_idx").on(table.userId, table.expiresAt),
  ],
);

export const financeBudgetPeriodBaselines = pgTable(
  "finance_budget_period_baselines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    planId: uuid("plan_id").notNull(),
    periodMonth: text("period_month").notNull(),
    periodFrom: text("period_from").notNull(),
    periodThrough: text("period_through").notNull(),
    timezone: text("timezone").notNull(),
    budgetVersionId: uuid("budget_version_id").notNull(),
    confirmedByActorId: text("confirmed_by_actor_id").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "finance_budget_period_baselines_scalar_contract_check",
      sql`finance_budget_policy_json_valid(to_jsonb(id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(user_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(plan_id),'uuid') IS TRUE AND finance_budget_policy_json_valid(to_jsonb(budget_version_id),'uuid') IS TRUE AND isfinite(confirmed_at) AND confirmed_at>='0001-01-01T00:00:00Z'::timestamptz AND confirmed_at<'10000-01-01T00:00:00Z'::timestamptz`,
    ),
    check(
      "finance_budget_period_baselines_contract_check",
      sql`finance_budget_policy_json_valid(jsonb_build_object('from',period_from,'through',period_through,'timezone',timezone),'period') IS TRUE`,
    ),
    check(
      "finance_budget_period_baselines_period_check",
      sql`period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND period_from = period_month || '-01' AND period_through = to_char((period_from::date + interval '1 month - 1 day'), 'YYYY-MM-DD') AND char_length(timezone) BETWEEN 1 AND 100`,
    ),
    foreignKey({
      name: "finance_budget_period_baselines_owner_fk",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_budget_period_baselines_plan_fk",
      columns: [table.planId, table.userId],
      foreignColumns: [financeBudgetPlans.id, financeBudgetPlans.userId],
    }),
    foreignKey({
      name: "finance_budget_period_baselines_budget_fk",
      columns: [table.budgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    uniqueIndex("finance_budget_period_baselines_id_user_idx").on(table.id, table.userId),
    uniqueIndex("finance_budget_period_baselines_user_month_idx").on(
      table.userId,
      table.periodMonth,
    ),
  ],
);

/** One explicit human-created purpose question; answering never settles its financial case. */
export const financeContextualQuestions = pgTable(
  "finance_contextual_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subtype: text("subtype").$type<"manual_transaction_purpose_v1">().notNull(),
    reviewCaseId: uuid("review_case_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    accountId: uuid("account_id").notNull(),
    workRevision: bigint("work_revision", { mode: "bigint" }).notNull().default(sql`1`),
    actionRevision: bigint("action_revision", { mode: "bigint" }).notNull().default(sql`1`),
    accountRevision: bigint("account_revision", { mode: "bigint" }).notNull(),
    transactionRevision: bigint("transaction_revision", { mode: "bigint" }).notNull(),
    reviewRevision: bigint("review_revision", { mode: "bigint" }).notNull(),
    dependencyAdapterVersion: integer("dependency_adapter_version").notNull().default(1),
    state: text("state").$type<"open" | "answered" | "invalidated">().notNull().default("open"),
    prompt: text("prompt").notNull(),
    disclosure: text("disclosure").$type<"minimal">().notNull().default("minimal"),
    merchant: text("merchant").notNull(),
    transactionDate: text("transaction_date").notNull(),
    amount: integer("amount_cents").notNull(),
    currencyCode: text("currency_code"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_contextual_questions_owner_unique").on(table.userId, table.id),
    uniqueIndex("finance_contextual_questions_case_unique").on(
      table.userId,
      table.reviewCaseId,
      table.subtype,
    ),
    uniqueIndex("finance_contextual_questions_transaction_unique").on(
      table.userId,
      table.transactionId,
      table.subtype,
    ),
    foreignKey({
      name: "finance_contextual_questions_case_fk",
      columns: [table.userId, table.reviewCaseId, table.transactionId],
      foreignColumns: [
        financeReviewCases.userId,
        financeReviewCases.id,
        financeReviewCases.transactionId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_contextual_questions_transaction_fk",
      columns: [table.userId, table.transactionId, table.accountId],
      foreignColumns: [
        financeTransactions.userId,
        financeTransactions.id,
        financeTransactions.accountId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_contextual_questions_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    check(
      "finance_contextual_questions_subtype_check",
      sql`${table.subtype} = 'manual_transaction_purpose_v1'`,
    ),
    check(
      "finance_contextual_questions_revisions_check",
      sql`${table.workRevision} > 0 AND ${table.actionRevision} > 0 AND ${table.accountRevision} > 0 AND ${table.transactionRevision} > 0 AND ${table.reviewRevision} > 0 AND ${table.dependencyAdapterVersion} = 1`,
    ),
    check(
      "finance_contextual_questions_state_check",
      sql`${table.state} IN ('open','answered','invalidated')`,
    ),
    check(
      "finance_contextual_questions_presentation_check",
      sql`char_length(${table.prompt}) BETWEEN 1 AND 1000 AND ${table.prompt}=btrim(${table.prompt}) AND ${table.disclosure}='minimal' AND char_length(${table.merchant}) BETWEEN 1 AND 1000 AND ${table.transactionDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND (${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$')`,
    ),
  ],
);

export const financeContextualAnswers = pgTable(
  "finance_contextual_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    questionId: uuid("question_id").notNull(),
    operationId: uuid("operation_id").notNull(),
    answeredWorkRevision: bigint("answered_work_revision", { mode: "bigint" }).notNull(),
    answeredActionRevision: bigint("answered_action_revision", { mode: "bigint" }).notNull(),
    resultingWorkRevision: bigint("resulting_work_revision", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    sourceKind: text("source_kind").$type<"app" | "agent" | "sms">().notNull(),
    sourceMessageId: text("source_message_id"),
    sourceReplyBindingId: uuid("source_reply_binding_id"),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_contextual_answers_sms_binding_unique").on(
      table.userId,
      table.sourceReplyBindingId,
    ),
    uniqueIndex("finance_contextual_answers_operation_unique").on(table.userId, table.operationId),
    uniqueIndex("finance_contextual_answers_revision_unique").on(
      table.userId,
      table.questionId,
      table.answeredWorkRevision,
    ),
    foreignKey({
      name: "finance_contextual_answers_question_fk",
      columns: [table.userId, table.questionId],
      foreignColumns: [financeContextualQuestions.userId, financeContextualQuestions.id],
    }).onDelete("cascade"),
    check(
      "finance_contextual_answers_revisions_check",
      sql`${table.answeredWorkRevision} > 0 AND ${table.answeredActionRevision} > 0 AND ${table.resultingWorkRevision}::numeric = ${table.answeredWorkRevision}::numeric + 1`,
    ),
    check(
      "finance_contextual_answers_text_check",
      sql`char_length(${table.text}) BETWEEN 1 AND 10000 AND ${table.text}=btrim(${table.text})`,
    ),
    check(
      "finance_contextual_answers_provenance_check",
      sql`((((${table.sourceKind}='app' AND ${table.actorType}='user') OR (${table.sourceKind}='agent' AND ${table.actorType}='agent')) AND ${table.sourceMessageId} IS NULL AND ${table.sourceReplyBindingId} IS NULL) OR (${table.sourceKind}='sms' AND ${table.actorType}='user' AND ${table.actorId}=${table.userId}::text AND ${table.sourceMessageId} IS NOT NULL AND ${table.sourceMessageId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND ${table.sourceReplyBindingId} IS NOT NULL)) AND char_length(${table.actorId}) BETWEEN 1 AND 240 AND char_length(${table.requestId}) BETWEEN 1 AND 240`,
    ),
  ],
);

/** Account-owned ritual definitions; immutable snapshots live with occurrences. */
export const ritualDefinitions = pgTable(
  "ritual_definitions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Today or the workspace that shows the ritual and pre-fills it. */
    owner: text("owner").notNull().default("today"),
    /** Built-in identity (one per account), or null for a ritual the person made. */
    template: text("template"),
    trigger: text("trigger").notNull().default("schedule"),
    eventKind: text("event_kind"),
    /** `next_ritual`, `end_of_day` or an HH:MM wall time. */
    windowEnds: text("window_ends").notNull().default("next_ritual"),
    notify: boolean("notify").notNull().default(true),
    liveActivity: boolean("live_activity").notNull().default(false),
    data: jsonb("data").$type<import("@personal-os/domain").RitualDefinition>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_definition_owner_template")
      .on(t.userId, t.template)
      .where(sql`${t.template} is not null`),
    uniqueIndex("ritual_definition_owner_id").on(t.userId, t.id),
    check(
      "ritual_definition_owner",
      sql`${t.owner} in ('today','tasks','calendar','finances','mail')`,
    ),
    check(
      "ritual_definition_template",
      sql`${t.template} is null or ${t.template} in ('morning','evening','sunday_plan','payday')`,
    ),
    check(
      "ritual_definition_trigger",
      sql`(${t.trigger} = 'schedule' and ${t.eventKind} is null) or (${t.trigger} = 'event' and ${t.eventKind} in ('paycheck_received'))`,
    ),
    check(
      "ritual_definition_window_ends",
      sql`${t.windowEnds} in ('next_ritual','end_of_day') or ${t.windowEnds} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
  ],
);
export const ritualOccurrences = pgTable(
  "ritual_occurrences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ritualId: uuid("ritual_id").notNull(),
    localDate: text("local_date").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    data: jsonb("data").$type<import("@personal-os/domain").RitualOccurrence>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_occurrence_date").on(t.userId, t.ritualId, t.localDate),
    uniqueIndex("ritual_occurrence_owner_id").on(t.userId, t.id),
    foreignKey({
      columns: [t.userId, t.ritualId],
      foreignColumns: [ritualDefinitions.userId, ritualDefinitions.id],
    }).onDelete("cascade"),
  ],
);
export const ritualDefinitionRevisions = pgTable(
  "ritual_definition_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    ritualId: uuid("ritual_id").notNull(),
    revision: integer("revision").notNull(),
    data: jsonb("data").$type<import("@personal-os/domain").RitualDefinition>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_definition_revision").on(t.ritualId, t.revision),
    check("ritual_revision_positive", sql`${t.revision} > 0`),
    foreignKey({
      columns: [t.userId, t.ritualId],
      foreignColumns: [ritualDefinitions.userId, ritualDefinitions.id],
    }).onDelete("cascade"),
  ],
);
export const ritualResponses = pgTable(
  "ritual_responses",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    occurrenceId: uuid("occurrence_id").notNull(),
    requestId: uuid("request_id").notNull(),
    data: jsonb("data").$type<import("@personal-os/domain").RitualResponse>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_response_request").on(t.userId, t.requestId),
    foreignKey({
      columns: [t.userId, t.occurrenceId],
      foreignColumns: [ritualOccurrences.userId, ritualOccurrences.id],
    }).onDelete("cascade"),
  ],
);
export const ritualActions = pgTable(
  "ritual_actions",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    occurrenceId: uuid("occurrence_id").notNull(),
    requestId: uuid("request_id").notNull(),
    kind: text("kind").notNull(),
    data: jsonb("data").$type<import("@personal-os/domain").RitualAction>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_action_request_kind").on(t.userId, t.requestId, t.kind),
    foreignKey({
      columns: [t.userId, t.occurrenceId],
      foreignColumns: [ritualOccurrences.userId, ritualOccurrences.id],
    }).onDelete("cascade"),
  ],
);
export const ritualRequests = pgTable(
  "ritual_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").notNull(),
    ritualId: uuid("ritual_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    result: jsonb("result").$type<unknown>().notNull(),
  },
  (t) => [
    uniqueIndex("ritual_request_owner").on(t.userId, t.requestId),
    foreignKey({
      columns: [t.userId, t.ritualId],
      foreignColumns: [ritualDefinitions.userId, ritualDefinitions.id],
    }).onDelete("cascade"),
  ],
);

// Account-owned workspace UI preferences. Domain records and execution policies retain their owners.
const workspacePreferenceColumns = () => ({
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  includeArchivedInSearch: boolean("include_archived_in_search").notNull().default(true),
  revision: integer("revision").notNull().default(1),
  ...timestamps,
});
export const calendarWorkspaceSettings = pgTable(
  "calendar_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    weekStartsOn: text("week_starts_on").notNull().default("sunday"),
    defaultEventDurationMinutes: integer("default_event_duration_minutes").notNull().default(60),
    calendarView: text("calendar_view")
      .$type<"auto" | "day" | "week" | "month">()
      .notNull()
      .default("auto"),
    showWeekends: boolean("show_weekends").notNull().default(true),
    // Null until the person chooses; the domain default applies (NOH-190).
    showTasksAndReminders: boolean("show_tasks_and_reminders"),
    autoFollowToday: boolean("auto_follow_today").notNull().default(true),
    snapToFollow: boolean("snap_to_follow").notNull().default(true),
    followSnapSensitivity: text("follow_snap_sensitivity")
      .$type<"precise" | "balanced" | "generous">()
      .notNull()
      .default("balanced"),
  },
  (table) => [
    check(
      "calendar_workspace_settings_view_check",
      sql`${table.calendarView} IN ('auto', 'day', 'week', 'month')`,
    ),
    check(
      "calendar_workspace_settings_snap_check",
      sql`${table.followSnapSensitivity} IN ('precise', 'balanced', 'generous')`,
    ),
    check(
      "calendar_workspace_settings_week_start_check",
      sql`${table.weekStartsOn} IN ('sunday', 'monday')`,
    ),
    check(
      "calendar_workspace_settings_duration_check",
      sql`${table.defaultEventDurationMinutes} BETWEEN 5 AND 1440`,
    ),
    check("calendar_workspace_settings_revision_check", sql`${table.revision} > 0`),
  ],
);
export const tasksWorkspaceSettings = pgTable(
  "tasks_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    defaultCaptureListId: uuid("default_capture_list_id"),
    showCompletedTasks: boolean("show_completed_tasks").notNull().default(false),
    taskSort: text("task_sort").notNull().default("default"),
    taskGroup: text("task_group").notNull().default("none"),
    taskRowDetails: text("task_row_details")
      .array()
      .notNull()
      .default(sql`ARRAY['estimate']::text[]`),
    taskContainerSort: text("task_container_sort").notNull().default("updated"),
    pinnedListIds: uuid("pinned_list_ids").array().notNull().default(sql`ARRAY[]::uuid[]`),
    pinnedProjectIds: uuid("pinned_project_ids").array().notNull().default(sql`ARRAY[]::uuid[]`),
  },
  (table) => [
    check("tasks_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "tasks_workspace_settings_sort_check",
      sql`${table.taskSort} IN ('default', 'date', 'reserved', 'priority', 'newest', 'oldest', 'title', 'estimate')`,
    ),
    check(
      "tasks_workspace_settings_group_check",
      sql`${table.taskGroup} IN ('none', 'date', 'list', 'project')`,
    ),
    check(
      "tasks_workspace_settings_details_check",
      sql`${table.taskRowDetails} <@ ARRAY['estimate', 'tags', 'notes']::text[] AND cardinality(${table.taskRowDetails}) <= 3`,
    ),
    check(
      "tasks_workspace_settings_container_sort_check",
      sql`${table.taskContainerSort} IN ('updated', 'name', 'newest', 'target')`,
    ),
  ],
);
export const mailWorkspaceSettings = pgTable(
  "mail_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    mailConversationLayout: text("mail_conversation_layout").notNull().default("split"),
    mailListDensity: text("mail_list_density").notNull().default("comfortable"),
    swipeLeft: text("swipe_left").notNull().default("archive"),
    swipeRight: text("swipe_right").notNull().default("unread"),
    notifyNewMail: boolean("notify_new_mail").notNull().default(false),
    notifyAgentReply: boolean("notify_agent_reply").notNull().default(false),
    decisionTexts: boolean("decision_texts").notNull().default(false),
    notifySummary: boolean("notify_summary").notNull().default(false),
    mailListWidth: doublePrecision("mail_list_width").notNull().default(34),
  },
  (table) => [
    check(
      "mail_workspace_settings_layout_check",
      sql`${table.mailConversationLayout} IN ('split', 'single')`,
    ),
    check(
      "mail_workspace_settings_left_swipe_check",
      sql`${table.swipeLeft} IN ('archive','unread','snooze','star','none')`,
    ),
    check(
      "mail_workspace_settings_right_swipe_check",
      sql`${table.swipeRight} IN ('archive','unread','snooze','star','none')`,
    ),
    check("mail_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "mail_workspace_settings_density_check",
      sql`${table.mailListDensity} IN ('compact', 'comfortable', 'expanded')`,
    ),
    check("mail_workspace_settings_width_check", sql`${table.mailListWidth} BETWEEN 5 AND 95`),
  ],
);
export const financesWorkspaceSettings = pgTable(
  "finances_workspace_settings",
  {
    ...workspacePreferenceColumns(),
    spendAccountIds: uuid("spend_account_ids").array(),
    cashAccountIds: uuid("cash_account_ids").array(),
    investmentAccountIds: uuid("investment_account_ids").array(),
    /** The glance's chosen budget categories; null follows the largest flexible budgets. */
    financeGlanceCategoryIds: uuid("finance_glance_category_ids").array(),
    financeTransactionView: text("finance_transaction_view").notNull().default("table"),
    financeTransactionGroup: text("finance_transaction_group").notNull().default("none"),
    financeManualVisibility: text("finance_manual_visibility").notNull().default("auto"),
    financeSpendingView: text("finance_spending_view").notNull().default("list"),
    financeSpendingGrouping: text("finance_spending_grouping").notNull().default("auto"),
    financeSpendingIncludePending: boolean("finance_spending_include_pending")
      .notNull()
      .default(true),
    financeSpendingIncludeUncategorized: boolean("finance_spending_include_uncategorized")
      .notNull()
      .default(true),
    financeSpendingBasis: text("finance_spending_basis").notNull().default("personal_cost"),
    financeSpendingSubtractRefunds: boolean("finance_spending_subtract_refunds")
      .notNull()
      .default(true),
    financeSpendingPeriod: text("finance_spending_period").notNull().default("week"),
    financeRolloverFlexible: text("finance_rollover_flexible").notNull().default("reset"),
    financeRolloverGoals: text("finance_rollover_goals").notNull().default("carry_over"),
    financeRolloverSetAsides: text("finance_rollover_set_asides").notNull().default("carry_over"),
    financeRolloverLeftover: text("finance_rollover_leftover").notNull().default("savings"),
    // No foreign key: a removed goal stays chosen and month close falls back to savings.
    financeRolloverLeftoverGoalId: uuid("finance_rollover_leftover_goal_id"),
    financeRolloverOverrun: text("finance_rollover_overrun")
      .notNull()
      .default("lowest_priority_first"),
    financeCheckInDay: text("finance_check_in_day").notNull().default("sunday"),
  },
  (table) => [
    check("finances_workspace_settings_revision_check", sql`${table.revision} > 0`),
    check(
      "finances_manual_visibility_check",
      sql`${table.financeManualVisibility} IN ('auto','show','hide')`,
    ),
    check(
      "finances_spending_view_check",
      sql`${table.financeSpendingView} IN ('bubbles','list','trends','rhythm')`,
    ),
    check(
      "finances_spending_grouping_check",
      sql`${table.financeSpendingGrouping} IN ('auto','buckets','categories')`,
    ),
    check(
      "finances_spending_basis_check",
      sql`${table.financeSpendingBasis} IN ('personal_cost','full_outflow')`,
    ),
    check(
      "finances_spending_period_check",
      sql`${table.financeSpendingPeriod} IN ('today','week','month','custom')`,
    ),
    check(
      "finances_transaction_view_check",
      sql`${table.financeTransactionView} IN ('table', 'cards')`,
    ),
    check(
      "finances_transaction_group_check",
      sql`${table.financeTransactionGroup} IN ('none', 'date', 'category', 'merchant', 'direction', 'posting')`,
    ),
    check(
      "finances_rollover_modes_check",
      sql`${table.financeRolloverFlexible} IN ('reset','carry_over') AND ${table.financeRolloverGoals} IN ('reset','carry_over') AND ${table.financeRolloverSetAsides} IN ('reset','carry_over')`,
    ),
    check(
      "finances_rollover_leftover_check",
      sql`${table.financeRolloverLeftover} IN ('savings','goal')`,
    ),
    check(
      "finances_rollover_overrun_check",
      sql`${table.financeRolloverOverrun} IN ('lowest_priority_first','protect_goals')`,
    ),
    check(
      "finances_check_in_day_check",
      sql`${table.financeCheckInDay} IN ('sunday','monday','tuesday','wednesday','thursday','friday','saturday')`,
    ),
    check(
      "finances_glance_category_ids_check",
      sql`${table.financeGlanceCategoryIds} IS NULL OR cardinality(${table.financeGlanceCategoryIds}) <= 4`,
    ),
  ],
);

/**
 * The balance a bank reported for an account on each successful sync, written in the same
 * transaction that projects it. Snapshots let nohmi check that the transactions it holds explain
 * the bank's own balance, and later score forecasts against what the balance actually did.
 */
export const financeBalanceSnapshots = pgTable(
  "finance_balance_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    /** The owner's planning day when the balance was observed; the last one each day closes it. */
    observedOn: date("observed_on", { mode: "string" }).notNull(),
    /** The bank's reported current balance in cents, unadjusted for ownership share. */
    balanceCents: bigint("balance_cents", { mode: "number" }),
    currencyCode: text("currency_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_balance_snapshots_account_observed_idx").on(
      table.accountId,
      table.observedAt,
    ),
    index("finance_balance_snapshots_user_account_day_idx").on(
      table.userId,
      table.accountId,
      table.observedOn,
    ),
  ],
);

/**
 * What a Safe to spend forecast predicted, recorded at most once per owner per planning day by
 * Finance maintenance, and scored once its period has ended against the balance snapshots.
 */
export const financeForecastPredictions = pgTable(
  "finance_forecast_predictions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordedOn: date("recorded_on", { mode: "string" }).notNull(),
    untilDate: date("until_date", { mode: "string" }).notNull(),
    /** The lowest projected spending balance through `untilDate`, in owned cents. */
    predictedLowestCents: bigint("predicted_lowest_cents", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    /** The spending accounts behind the forecast and the owner's share of each. */
    accounts: jsonb("accounts").$type<{ accountId: string; shareBps: number }[]>().notNull(),
    actualLowestCents: bigint("actual_lowest_cents", { mode: "number" }),
    outcome: text("outcome").$type<"hit" | "miss" | "unmeasured">(),
    scoredAt: timestamp("scored_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_forecast_predictions_user_day_idx").on(table.userId, table.recordedOn),
    index("finance_forecast_predictions_unscored_idx")
      .on(table.userId, table.untilDate)
      .where(sql`${table.scoredAt} IS NULL`),
    check(
      "finance_forecast_predictions_outcome_check",
      sql`(${table.outcome} IS NULL AND ${table.scoredAt} IS NULL) OR (${table.outcome} IN ('hit', 'miss', 'unmeasured') AND ${table.scoredAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * The last Finances glance verdict per person. A read that finds a different state records the
 * change here in the same transaction; a later widget refresh push keys off it.
 */
export const financeGlanceVerdicts = pgTable(
  "finance_glance_verdicts",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    state: text("state").$type<"okay" | "heads_up" | "cant_tell" | "not_set_up">().notNull(),
    previousState: text("previous_state").$type<"okay" | "heads_up" | "cant_tell" | "not_set_up">(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "finance_glance_verdicts_state_check",
      sql`${table.state} IN ('okay', 'heads_up', 'cant_tell', 'not_set_up')`,
    ),
    check(
      "finance_glance_verdicts_previous_state_check",
      sql`${table.previousState} IS NULL OR (${table.previousState} IN ('okay', 'heads_up', 'cant_tell', 'not_set_up') AND ${table.previousState} <> ${table.state})`,
    ),
  ],
);

/** Migration-time existing Finance access only; never setup completion or agent capability. */
export const financeOnboardingLegacyAccess = pgTable(
  "finance_onboarding_legacy_access",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    provenance: text("provenance")
      .$type<"finance_records_at_migration">()
      .notNull()
      .default("finance_records_at_migration"),
  },
  (table) => [
    check(
      "finance_onboarding_legacy_access_provenance_check",
      sql`${table.provenance} = 'finance_records_at_migration'`,
    ),
  ],
);

/** Host cadence remains outside Personal OS; only explicit tenant-bound references are stored. */
export const automationHostSchedules = pgTable(
  "automation_host_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    schedule: jsonb("schedule").$type<AutomationHostSchedule>().notNull(),
    encryptedFireCredentials: jsonb("encrypted_fire_credentials").$type<EncryptedCredentials>(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("automation_host_schedules_owner_unique").on(table.userId, table.id),
    index("automation_host_schedules_connection_idx").on(
      table.userId,
      table.authorizationConnectionId,
    ),
  ],
);

/** The person turned an agent on, or changed how often it runs, and its app has yet to follow. */
export const agentSetups = pgTable(
  "agent_setups",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agent: text("agent").$type<HostedAgentKey>().notNull(),
    hostSurface: text("host_surface").$type<AutomationHostSurface>().notNull(),
    trigger: jsonb("trigger").$type<AutomationHostTrigger>().notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.agent] })],
);

/** An automation the person made. Its app holds the schedule; nohmi holds the steps. */
export const customAutomations = pgTable(
  "custom_automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer("version").notNull().default(1),
    name: text("name").notNull(),
    icon: text("icon").$type<CustomAutomationIcon>().notNull(),
    request: text("request").notNull(),
    steps: jsonb("steps").$type<CustomAutomationStep[]>().notNull(),
    /** The request changed after these steps were written. */
    stepsOutdated: boolean("steps_outdated").notNull().default(false),
    access: jsonb("access").$type<AutomationAccess>().notNull(),
    hostSurface: text("host_surface").$type<AutomationHostSurface>().notNull(),
    trigger: jsonb("trigger")
      .$type<Extract<AutomationHostTrigger, { type: "scheduled" }>>()
      .notNull(),
    paused: boolean("paused").notNull().default(false),
    /** Its app still has to create or move the scheduled task. */
    waitingSince: timestamp("waiting_since", { withTimezone: true }),
    /** When it was last set up or resumed. Null until its app has created the scheduled task. */
    activeSince: timestamp("active_since", { withTimezone: true }),
    authorizationConnectionId: uuid("authorization_connection_id"),
    hostAutomationId: text("host_automation_id"),
    /** What the scheduled task was called when its app last set it up. */
    taskName: text("task_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("custom_automations_owner_id_uq").on(table.userId, table.id),
    check(
      "custom_automations_active_check",
      sql`${table.activeSince} IS NOT NULL OR ${table.waitingSince} IS NOT NULL`,
    ),
  ],
);

/** One run of the person's own automation. `since` works as it does in `agent_runs`. */
export const customAutomationRuns = pgTable(
  "custom_automation_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    automationId: uuid("automation_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    since: timestamp("since", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    outcome: text("outcome").$type<AgentRunOutcome>(),
    summary: text("summary"),
  },
  (table) => [
    foreignKey({
      name: "custom_automation_runs_owner_fk",
      columns: [table.userId, table.automationId],
      foreignColumns: [customAutomations.userId, customAutomations.id],
    }).onDelete("cascade"),
    index("custom_automation_runs_owner_idx").on(table.userId, table.automationId, table.startedAt),
    check(
      "custom_automation_runs_finished_check",
      sql`(${table.finishedAt} IS NULL) = (${table.outcome} IS NULL) AND (${table.finishedAt} IS NULL) = (${table.summary} IS NULL)`,
    ),
    check(
      "custom_automation_runs_outcome_check",
      sql`${table.outcome} IS NULL OR ${table.outcome} IN ('changed', 'nothing', 'failed')`,
    ),
  ],
);

/** One invocation of an agent, from the moment it loaded its instructions to its own report. */
export const agentRuns = pgTable(
  "agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    agent: text("agent").$type<HostedAgentKey>().notNull(),
    scheduleId: uuid("schedule_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    /** Where this run reads from. Only a run that finished moves the next one forward. */
    since: timestamp("since", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    outcome: text("outcome").$type<AgentRunOutcome>(),
    summary: text("summary"),
  },
  (table) => [
    foreignKey({
      name: "agent_runs_schedule_owner_fk",
      columns: [table.userId, table.scheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    index("agent_runs_owner_agent_idx").on(table.userId, table.agent, table.startedAt),
    check(
      "agent_runs_finished_check",
      sql`(${table.finishedAt} IS NULL) = (${table.outcome} IS NULL) AND (${table.finishedAt} IS NULL) = (${table.summary} IS NULL)`,
    ),
    check(
      "agent_runs_outcome_check",
      sql`${table.outcome} IS NULL OR ${table.outcome} IN ('changed', 'nothing', 'failed')`,
    ),
  ],
);

export const automationHostPromptIssues = pgTable(
  "automation_host_prompt_issues",
  {
    userId: uuid("user_id").notNull(),
    scheduleId: uuid("schedule_id").notNull(),
    templateVersion: integer("template_version").notNull(),
    scheduleVersionAtIssue: integer("schedule_version_at_issue").notNull(),
    text: text("text").notNull(),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({
      name: "automation_host_prompt_issues_pkey",
      columns: [table.userId, table.scheduleId, table.templateVersion],
    }),
    foreignKey({
      name: "automation_host_prompt_issues_owner_fk",
      columns: [table.userId, table.scheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    check(
      "automation_host_prompt_issues_template_version_check",
      sql`${table.templateVersion} > 0`,
    ),
    check(
      "automation_host_prompt_issues_schedule_version_check",
      sql`${table.scheduleVersionAtIssue} > 0`,
    ),
    check("automation_host_prompt_issues_text_check", sql`length(${table.text}) > 0`),
  ],
);

/** Durable review of the exact monthly budget scope; confirmation never activates allocations. */
export const financeBudgetBaselineReviews = pgTable(
  "finance_budget_baseline_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodMonth: text("period_month").notNull(),
    planId: uuid("plan_id").notNull(),
    budgetVersionId: uuid("budget_version_id").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    fingerprint: text("fingerprint").notNull(),
    sourceFingerprint: text("source_fingerprint").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_budget_baseline_reviews_id_user_idx").on(table.id, table.userId),
    foreignKey({
      name: "finance_budget_baseline_reviews_version_fk",
      columns: [table.budgetVersionId, table.planId, table.userId],
      foreignColumns: [
        financeBudgetVersions.id,
        financeBudgetVersions.planId,
        financeBudgetVersions.userId,
      ],
    }),
    check(
      "finance_budget_baseline_reviews_month_check",
      sql`${table.periodMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      "finance_budget_baseline_reviews_snapshot_check",
      sql`(jsonb_typeof(${table.snapshot}) = 'object' AND ${table.snapshot}->>'month' = ${table.periodMonth} AND ${table.snapshot}->>'budgetVersionId' = ${table.budgetVersionId}::text AND ${table.snapshot}->>'planId' = ${table.planId}::text) IS TRUE`,
    ),
    check(
      "finance_budget_baseline_reviews_fingerprint_check",
      sql`${table.fingerprint} ~ '^[a-f0-9]{64}$' AND ${table.sourceFingerprint} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);

/** One immutable, explicitly human-confirmed account universe and currency per month. */
export const financeBudgetBaselineQualifications = pgTable(
  "finance_budget_baseline_qualifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodMonth: text("period_month").notNull(),
    reviewId: uuid("review_id").notNull(),
    snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
    fingerprint: text("fingerprint").notNull(),
    confirmedByActorType: text("confirmed_by_actor_type")
      .$type<"user" | "agent">()
      .notNull()
      .default("user"),
    confirmedByActorId: text("confirmed_by_actor_id").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull(),
    qualificationKind: text("qualification_kind").$type<"current" | "retrospective">().notNull(),
  },
  (table) => [
    uniqueIndex("finance_budget_baseline_qualifications_user_month_idx").on(
      table.userId,
      table.periodMonth,
    ),
    foreignKey({
      name: "finance_budget_baseline_qualifications_review_fk",
      columns: [table.reviewId, table.userId],
      foreignColumns: [financeBudgetBaselineReviews.id, financeBudgetBaselineReviews.userId],
    }),
    check(
      "finance_budget_baseline_qualifications_month_check",
      sql`${table.periodMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
    check(
      "finance_budget_baseline_qualifications_snapshot_check",
      sql`(jsonb_typeof(${table.snapshot}) = 'object' AND ${table.snapshot}->>'month' = ${table.periodMonth}) IS TRUE`,
    ),
    check(
      "finance_budget_baseline_qualifications_fingerprint_check",
      sql`${table.fingerprint} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      "finance_budget_baseline_qualifications_kind_check",
      sql`${table.qualificationKind} IN ('current', 'retrospective')`,
    ),
    check(
      "finance_budget_baseline_qualifications_actor_check",
      sql`(${table.confirmedByActorType} = 'user' AND ${table.confirmedByActorId} = ${table.userId}::text) OR (${table.confirmedByActorType} = 'agent' AND length(${table.confirmedByActorId}) > 0)`,
    ),
  ],
);

/** Owner conversation sequences are allocated under the canonical Finance owner lock. */
export const financeConversations = pgTable(
  "finance_conversations",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    nextSequence: bigint("next_sequence", { mode: "bigint" }).notNull().default(sql`0`),
  },
  (table) => [check("finance_conversations_sequence_check", sql`${table.nextSequence} >= 0`)],
);

/**
 * Frozen archive of Finance chat before the shared channel became its message store (0238).
 * Nothing writes it; the contract migration drops it once the release is past rollback.
 */
export const legacyFinanceConversationMessages = pgTable(
  "finance_conversation_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sequence: bigint("sequence", { mode: "bigint" }).notNull(),
    authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
    text: text("text").notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    recordRefs: jsonb("record_refs")
      .$type<FinanceConversationSendInput["recordRefs"]>()
      .notNull()
      .default([]),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull().default([]),
    runId: uuid("run_id"),
    sourceOperationId: uuid("source_operation_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_messages_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("finance_conversation_messages_sequence_idx").on(table.userId, table.sequence),
    uniqueIndex("finance_conversation_messages_idempotency_idx").on(
      table.userId,
      table.authorKind,
      table.idempotencyKey,
    ),
    foreignKey({
      name: "finance_conversation_messages_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "finance_conversation_messages_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }),
    uniqueIndex("finance_conversation_messages_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    check(
      "finance_conversation_messages_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check("finance_conversation_messages_sequence_check", sql`${table.sequence} > 0`),
    check(
      "finance_conversation_messages_author_check",
      sql`${table.authorKind} IN ('user', 'agent')`,
    ),
    check(
      "finance_conversation_messages_text_check",
      sql`length(btrim(${table.text})) BETWEEN 1 AND 10000`,
    ),
  ],
);

/**
 * Finance-owned facts about each message in the shared Finance channel. The channel row holds the
 * message itself (body, author, record links, time); this side table holds what the channel cannot
 * represent: the owner's gapless sequence, Finance idempotency, every reply source, and the run,
 * operation and review-case links that effect receipts and evidence validate against.
 */
export const financeChatMessageFacts = pgTable(
  "finance_chat_message_facts",
  {
    userId: uuid("user_id").notNull(),
    workspace: text("workspace").$type<"finances">().notNull().default("finances"),
    id: uuid("id").notNull(),
    sequence: bigint("sequence", { mode: "bigint" }).notNull(),
    authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull().default([]),
    runId: uuid("run_id"),
    sourceOperationId: uuid("source_operation_id"),
    idempotencyKey: text("idempotency_key").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    foreignKey({
      name: "finance_chat_message_facts_channel_fk",
      columns: [table.userId, table.workspace, table.id],
      foreignColumns: [
        workspaceChatMessages.userId,
        workspaceChatMessages.workspace,
        workspaceChatMessages.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("finance_chat_message_facts_sequence_idx").on(table.userId, table.sequence),
    uniqueIndex("finance_chat_message_facts_idempotency_idx").on(
      table.userId,
      table.authorKind,
      table.idempotencyKey,
    ),
    uniqueIndex("finance_chat_message_facts_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    foreignKey({
      name: "finance_chat_message_facts_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "finance_chat_message_facts_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }),
    check("finance_chat_message_facts_workspace_check", sql`${table.workspace} = 'finances'`),
    check(
      "finance_chat_message_facts_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check("finance_chat_message_facts_sequence_check", sql`${table.sequence} > 0`),
    check("finance_chat_message_facts_author_check", sql`${table.authorKind} IN ('user', 'agent')`),
  ],
);

export const financeConversationBatches = pgTable(
  "finance_conversation_batches",
  {
    runId: uuid("run_id").primaryKey(),
    userId: uuid("user_id").notNull(),
    automationScheduleId: uuid("automation_schedule_id"),
    authorizationConnectionId: uuid("authorization_connection_id"),
    cursorKey: text("cursor_key").notNull(),
    cutoffSequence: bigint("cutoff_sequence", { mode: "bigint" }).notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_batches_owner_run_idx").on(table.userId, table.runId),
    foreignKey({
      name: "finance_conversation_batches_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_batches_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check("finance_conversation_batches_cutoff_check", sql`${table.cutoffSequence} >= 0`),
    check(
      "finance_conversation_batches_binding_check",
      sql`(${table.automationScheduleId} IS NULL) = (${table.authorizationConnectionId} IS NULL)`,
    ),
  ],
);

export const financeConversationBatchMessages = pgTable(
  "finance_conversation_batch_messages",
  {
    userId: uuid("user_id").notNull(),
    runId: uuid("run_id").notNull(),
    messageId: uuid("message_id").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.runId, table.messageId] }),
    uniqueIndex("finance_conversation_batch_messages_once_idx").on(table.userId, table.messageId),
    foreignKey({
      name: "finance_conversation_batch_messages_batch_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [financeConversationBatches.userId, financeConversationBatches.runId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_batch_messages_message_fk",
      columns: [table.userId, table.messageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    check(
      "finance_conversation_batch_messages_ack_check",
      sql`${table.acknowledgedAt} IS NULL OR (${table.deliveredAt} IS NOT NULL AND ${table.acknowledgedAt} >= ${table.deliveredAt})`,
    ),
  ],
);

/** Human rendered cursor is separate from host batch delivery and acknowledgment. */
export const financeConversationReadCursors = pgTable(
  "finance_conversation_read_cursors",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    readThroughSequence: bigint("read_through_sequence", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "finance_conversation_read_cursors_sequence_check",
      sql`${table.readThroughSequence} >= 0`,
    ),
  ],
);

export const financeConversationCapabilities = pgTable(
  "finance_conversation_capabilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    automationScheduleId: uuid("automation_schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    protocolVersion: text("protocol_version").notNull(),
    generation: bigint("generation", { mode: "bigint" }),
    nonceDigest: text("nonce_digest").notNull(),
    challengeText: text("challenge_text").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    response: text("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "finance_conversation_capabilities_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    index("finance_conversation_capabilities_binding_idx").on(
      table.userId,
      table.automationScheduleId,
      table.authorizationConnectionId,
      table.protocolVersion,
    ),
    uniqueIndex("finance_conversation_capabilities_generation_idx")
      .on(
        table.userId,
        table.automationScheduleId,
        table.authorizationConnectionId,
        table.protocolVersion,
        table.generation,
      )
      .where(sql`${table.generation} IS NOT NULL`),
    check(
      "finance_conversation_capabilities_generation_check",
      sql`${table.generation} IS NULL OR ${table.generation}>0`,
    ),
    check(
      "finance_conversation_capabilities_proof_check",
      sql`(${table.acknowledgedAt} IS NULL OR ${table.fetchedAt} IS NOT NULL) AND (${table.respondedAt} IS NULL OR ${table.acknowledgedAt} IS NOT NULL) AND (${table.verifiedAt} IS NULL OR (${table.respondedAt} IS NOT NULL AND ${table.response} IS NOT NULL))`,
    ),
  ],
);

/** Causal effect evidence, committed by the existing mutation owner transaction. */
export const financeConversationEvidence = pgTable(
  "finance_conversation_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    runId: uuid("run_id").notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    sourceContext: jsonb("source_context").$type<{ caseId: string | null }>().notNull(),
    actionKey: text("action_key").notNull(),
    sourceOperationId: uuid("source_operation_id"),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull(),
    explanation: text("explanation").notNull(),
    effectRefs: jsonb("effect_refs").$type<Array<{ kind: string; id: string }>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_evidence_action_idx").on(table.userId, table.actionKey),
    uniqueIndex("finance_conversation_evidence_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    foreignKey({
      name: "finance_conversation_evidence_batch_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [financeConversationBatches.userId, financeConversationBatches.runId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_evidence_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    check(
      "finance_conversation_evidence_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check(
      "finance_conversation_evidence_explanation_check",
      sql`length(btrim(${table.explanation})) BETWEEN 1 AND 4000`,
    ),
  ],
);

/** Review receipts only; canonical financial values and messaging authority stay with their owners. */
export const financeOnboardingStates = pgTable(
  "finance_onboarding_states",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    answers: jsonb("answers")
      .$type<Array<{ questionId: string; disposition: "answered" | "none" | "unknown" }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    displayPreferencesReviewed: boolean("display_preferences_reviewed").notNull().default(false),
    automationChoice: text("automation_choice").$type<"later" | "now">(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check("finance_onboarding_states_revision_check", sql`${table.revision} >= 0`),
    check(
      "finance_onboarding_states_answers_check",
      sql`jsonb_typeof(${table.answers}) = 'array' AND jsonb_array_length(${table.answers}) <= 100`,
    ),
    check(
      "finance_onboarding_states_choice_check",
      sql`${table.automationChoice} IS NULL OR ${table.automationChoice} IN ('later', 'now')`,
    ),
    check(
      "finance_onboarding_states_completion_check",
      sql`${table.completedAt} IS NULL OR (${table.revision} > 0 AND ${table.automationChoice} IS NOT NULL AND ${table.displayPreferencesReviewed})`,
    ),
  ],
);

/** Exact operation responses support owner-scoped replay in the same commit as the state revision. */
export const financeOnboardingReceipts = pgTable(
  "finance_onboarding_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    operation: text("operation").$type<"save" | "complete">().notNull(),
    requestHash: text("request_hash").notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    actorId: text("actor_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_onboarding_receipts_owner_key_idx").on(table.userId, table.idempotencyKey),
    check(
      "finance_onboarding_receipts_key_check",
      sql`length(btrim(${table.idempotencyKey})) BETWEEN 1 AND 200`,
    ),
    check(
      "finance_onboarding_receipts_operation_check",
      sql`${table.operation} IN ('save', 'complete')`,
    ),
    check("finance_onboarding_receipts_hash_check", sql`${table.requestHash} ~ '^[a-f0-9]{64}$'`),
    check(
      "finance_onboarding_receipts_result_check",
      sql`jsonb_typeof(${table.result}) = 'object'`,
    ),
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

/** Explicit complete transaction intervals, supplied by a statement/import writer. */
export const financeCoverageColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull(),
  fromDate: date("from_date").notNull(),
  throughDate: date("through_date").notNull(),
  timezone: text("timezone").notNull(),
  currencyCode: text("currency_code").notNull(),
  evidenceRef: text("evidence_ref").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
});
export const financeTransactionCoverage = pgTable(
  "finance_transaction_coverage",
  {
    ...financeCoverageColumns(),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    invalidationReason: text("invalidation_reason"),
  },
  (table) => [
    foreignKey({
      name: "finance_transaction_coverage_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    index("finance_transaction_coverage_owner_account_idx").on(table.userId, table.accountId),
    check(
      "finance_transaction_coverage_period_check",
      sql`${table.fromDate} <= ${table.throughDate}`,
    ),
    check("finance_transaction_coverage_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check(
      "finance_transaction_coverage_evidence_check",
      sql`length(trim(${table.evidenceRef})) > 0 AND length(trim(${table.timezone})) > 0`,
    ),
  ],
);
export const financeActiveTransactionCoverage = pgView("finance_active_transaction_coverage").as(
  (qb) =>
    qb
      .select()
      .from(financeTransactionCoverage)
      .where(sql`${financeTransactionCoverage.invalidatedAt} is null`),
);

/** Shared display identity; connection grouping never grants execution authority. */
export const agentAccounts = pgTable(
  "agent_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    platform: text("platform")
      .$type<import("@personal-os/domain").AgentPlatform>()
      .notNull()
      .default("unknown"),
    displayName: text("display_name").notNull(),
    accountLabel: text("account_label"),
    avatarSeed: uuid("avatar_seed").notNull().defaultRandom(),
    avatarVersion: integer("avatar_version").$type<1>().notNull().default(1),
    identitySource: text("identity_source")
      .$type<"connection" | "user_confirmed">()
      .notNull()
      .default("connection"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("agent_accounts_owner_unique").on(table.userId, table.id),
    check(
      "agent_accounts_platform_check",
      sql`${table.platform} IN ('claude', 'codex', 'other', 'unknown')`,
    ),
    check(
      "agent_accounts_source_check",
      sql`${table.identitySource} IN ('connection', 'user_confirmed')`,
    ),
    check("agent_accounts_avatar_version_check", sql`${table.avatarVersion} = 1`),
  ],
);
export const agentAccountConnections = pgTable(
  "agent_account_connections",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    agentAccountId: uuid("agent_account_id").notNull(),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.authorizationConnectionId] }),
    foreignKey({
      columns: [table.userId, table.agentAccountId],
      foreignColumns: [agentAccounts.userId, agentAccounts.id],
      name: "agent_account_connections_owner_fk",
    }).onDelete("cascade"),
    index("agent_account_connections_account_idx").on(table.userId, table.agentAccountId),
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

/** Explicit opt-in: registration alone never starts general SMS execution. */
export const textingAgentSettings = pgTable(
  "texting_agent_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id").notNull(),
    ...timestamps,
  },
  (table) => [
    foreignKey({
      name: "texting_agent_settings_schedule_fk",
      columns: [table.userId, table.scheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
  ],
);

export const textingAgentRuns = pgTable(
  "texting_agent_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    consentEpoch: integer("consent_epoch").notNull(),
    scheduleId: uuid("schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    invocationId: uuid("invocation_id"),
    state: text("state").$type<import("@personal-os/domain").TextingAgentRun["state"]>().notNull(),
    reason: text("reason"),
    hostSessionId: text("host_session_id"),
    hostBindingFingerprint: text("host_binding_fingerprint"),
    inputMessageIds: jsonb("input_message_ids").$type<string[]>().notNull().default([]),
    replyMessageId: uuid("reply_message_id"),
    failureNoticeMessageId: uuid("failure_notice_message_id"),
    work: jsonb("work")
      .$type<import("@personal-os/domain").TextingAgentWork[]>()
      .notNull()
      .default([]),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("texting_agent_runs_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("texting_agent_runs_active_idx")
      .on(table.userId)
      .where(sql`${table.state} IN ('submitting','started','running','uncertain')`),
    index("texting_agent_runs_history_idx").on(table.userId, table.createdAt),
    foreignKey({
      name: "texting_agent_runs_connection_fk",
      columns: [table.userId, table.connectionId],
      foreignColumns: [textingConnections.userId, textingConnections.id],
    }),
    foreignKey({
      name: "texting_agent_runs_notice_fk",
      columns: [table.userId, table.failureNoticeMessageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }),
    foreignKey({
      name: "texting_agent_runs_reply_fk",
      columns: [table.userId, table.replyMessageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }),
    check(
      "texting_agent_runs_state_check",
      sql`${table.state} IN ('submitting','started','running','completed','uncertain','blocked')`,
    ),
    check("texting_agent_runs_epoch_check", sql`${table.consentEpoch} > 0`),
  ],
);

export const textingAgentQueue = pgTable(
  "texting_agent_queue",
  {
    claimId: uuid("claim_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    runId: uuid("run_id"),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("texting_agent_queue_due_idx").on(table.availableAt).where(sql`${table.runId} IS NULL`),
    foreignKey({
      name: "texting_agent_queue_claim_fk",
      columns: [table.userId, table.claimId],
      foreignColumns: [textInboundClaims.userId, textInboundClaims.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "texting_agent_queue_run_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [textingAgentRuns.userId, textingAgentRuns.id],
    }).onDelete("cascade"),
  ],
);

/** Cross-session pending work is independent of the bounded run history projection. */
export const textingAgentWork = pgTable(
  "texting_agent_work",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    key: text("key").notNull(),
    runId: uuid("run_id").notNull(),
    item: jsonb("item").$type<import("@personal-os/domain").TextingAgentWork>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.domain, table.key] }),
    foreignKey({
      name: "texting_agent_work_run_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [textingAgentRuns.userId, textingAgentRuns.id],
    }).onDelete("cascade"),
  ],
);

/** Chat turns are independent of bookkeeping runs and cannot authorize financial effects. */
export const financeConversationTurns = pgTable(
  "finance_conversation_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    automationScheduleId: uuid("automation_schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    cutoffSequence: bigint("cutoff_sequence", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_turns_owner_id_idx").on(table.userId, table.id),
    foreignKey({
      name: "finance_conversation_turns_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check("finance_conversation_turns_cutoff_check", sql`${table.cutoffSequence} > 0`),
  ],
);
export const financeConversationTurnMessages = pgTable(
  "finance_conversation_turn_messages",
  {
    userId: uuid("user_id").notNull(),
    turnId: uuid("turn_id").notNull(),
    messageId: uuid("message_id").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    replyMessageId: uuid("reply_message_id"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.turnId, table.messageId] }),
    uniqueIndex("finance_conversation_turn_messages_once_idx").on(table.userId, table.messageId),
    foreignKey({
      name: "finance_conversation_turn_messages_turn_fk",
      columns: [table.userId, table.turnId],
      foreignColumns: [financeConversationTurns.userId, financeConversationTurns.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_turn_messages_source_fk",
      columns: [table.userId, table.messageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_turn_messages_reply_fk",
      columns: [table.userId, table.replyMessageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    check(
      "finance_conversation_turn_messages_ack_check",
      sql`${table.acknowledgedAt} IS NULL OR ${table.deliveredAt} IS NOT NULL`,
    ),
    check(
      "finance_conversation_turn_messages_reply_check",
      sql`${table.replyMessageId} IS NULL OR ${table.deliveredAt} IS NOT NULL`,
    ),
  ],
);

/** Tokens belong to a live human session; deleting that session removes delivery authority. */
export const nativePushDevices = pgTable(
  "native_push_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    installationId: uuid("installation_id").notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    encryptedToken: jsonb("encrypted_token").$type<EncryptedCredentials>().notNull(),
    tokenFingerprint: text("token_fingerprint").notNull().unique(),
    environment: text("environment").$type<"sandbox" | "production">().notNull(),
    mailEnabled: boolean("mail_enabled").notNull().default(false),
    financeEnabled: boolean("finance_enabled").notNull(),
    revision: integer("revision").notNull().default(1),
    audience: uuid("audience").notNull().defaultRandom(),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    index("native_push_devices_owner_idx").on(table.userId),
    check(
      "native_push_devices_environment_check",
      sql`${table.environment} IN ('sandbox','production')`,
    ),
    check("native_push_devices_revision_check", sql`${table.revision} > 0`),
  ],
);

export const nativePushEvents = pgTable(
  "native_push_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sourceId: uuid("source_id").notNull(),
    sourceType: text("source_type")
      .$type<
        | "mail_chat"
        | "mail_message"
        | "mail_reply"
        | "mail_summary"
        | "conversation_message"
        | "maintenance_run"
        | "contextual_question"
        | "review_case"
        | "action_review"
        // The daily morning briefing: source is the user, revision is the local date.
        | "today_briefing"
        // A Today choice about to close: source is the proposal, once ever.
        | "today_decision"
      >()
      .notNull()
      .default("conversation_message"),
    kind: text("kind").$type<"reply" | "attention" | "activity">().notNull(),
    sourceRevision: text("source_revision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("native_push_events_source_idx").on(
      table.userId,
      table.sourceType,
      table.sourceId,
      table.kind,
      table.sourceRevision,
    ),
    check("native_push_events_kind_check", sql`${table.kind} IN ('reply','attention','activity')`),
  ],
);

/**
 * One row per push handed to APNs, kept per person rather than per device so the per-person push
 * ceiling survives logout, device removal and re-enrollment (deliveries cascade with the device).
 * No foreign key to the event: the charge outlives the event's other rows by design.
 */
export const nativePushCharges = pgTable(
  "native_push_charges",
  {
    eventId: uuid("event_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    chargedAt: timestamp("charged_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("native_push_charges_user_idx").on(table.userId, table.chargedAt)],
);

export const nativePushDeliveries = pgTable(
  "native_push_deliveries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    eventId: uuid("event_id")
      .notNull()
      .references(() => nativePushEvents.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => nativePushDevices.id, { onDelete: "cascade" }),
    audience: uuid("audience").notNull(),
    deviceRevision: integer("device_revision").notNull(),
    state: text("state")
      .$type<"pending" | "submitting" | "accepted" | "uncertain" | "failed" | "suppressed">()
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    outcomeCode: text("outcome_code"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("native_push_deliveries_event_device_idx").on(table.eventId, table.deviceId),
    index("native_push_deliveries_due_idx").on(table.state, table.nextAttemptAt),
    check(
      "native_push_deliveries_state_check",
      sql`${table.state} IN ('pending','submitting','accepted','uncertain','failed','suppressed')`,
    ),
    check("native_push_deliveries_attempts_check", sql`${table.attempts} BETWEEN 0 AND 3`),
  ],
);

/** Immutable code-controlled instruction delivery with separately reported host acknowledgement. */
export const financeHostInstructionReceipts = pgTable(
  "finance_host_instruction_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    actorId: uuid("actor_id").notNull(),
    operationId: uuid("operation_id").notNull(),
    scheduleVersion: integer("schedule_version").notNull(),
    instructionVersion: integer("instruction_version").notNull(),
    text: text("text").notNull(),
    servedAt: timestamp("served_at", { withTimezone: true }).notNull(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("finance_host_instruction_receipts_operation_idx").on(
      table.userId,
      table.scheduleId,
      table.operationId,
    ),
    foreignKey({
      name: "finance_host_instruction_receipts_schedule_fk",
      columns: [table.userId, table.scheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    check(
      "finance_host_instruction_receipts_versions_check",
      sql`${table.scheduleVersion} > 0 AND ${table.instructionVersion} > 0`,
    ),
    check(
      "finance_host_instruction_receipts_text_check",
      sql`length(${table.text}) BETWEEN 1 AND 20000`,
    ),
  ],
);

/** Append-only approved scope decisions. They never resolve or delete ledger history. */
export const financeBudgetStartPolicies = pgTable(
  "finance_budget_start_policies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    firstMonth: text("first_month"),
    timezone: text("timezone").notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }).notNull(),
    approvedBy: text("approved_by").notNull(),
    previewId: uuid("preview_id").notNull(),
  },
  (table) => [
    uniqueIndex("finance_budget_start_owner_revision").on(table.userId, table.revision),
    uniqueIndex("finance_budget_start_preview").on(table.previewId),
    check("finance_budget_start_revision_positive", sql`${table.revision} > 0`),
    check(
      "finance_budget_start_month_valid",
      sql`${table.firstMonth} IS NULL OR ${table.firstMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
    ),
  ],
);
export const financeBudgetStartPreviews = pgTable(
  "finance_budget_start_previews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    attention: jsonb("attention").$type<FinanceAttentionSnapshot>().notNull(),
    projectedAttention: jsonb("projected_attention").$type<FinanceAttentionSnapshot>(),
    firstMonth: text("first_month"),
    timezone: text("timezone").notNull(),
    expectedPolicyRevision: integer("expected_policy_revision").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_budget_start_preview_owner_key").on(table.userId, table.idempotencyKey),
    check("finance_budget_start_preview_revision", sql`${table.expectedPolicyRevision} >= 0`),
    check("finance_budget_start_preview_actor", sql`${table.actorType} IN ('user', 'agent')`),
    check(
      "finance_budget_start_preview_month",
      sql`${table.firstMonth} IS NULL OR ${table.firstMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`,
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

/**
 * Durable "Repair account" work. The bank read runs in the background window by window; the
 * preview it leaves is applied only on request and only as additions and fill-ins.
 */
export const financeAccountRepairs = pgTable(
  "finance_account_repairs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    /**
     * The Plaid Item and account that supply this repair's evidence. A relink to another Item
     * ends the repair: evidence from two Items is never combined or applied across a relink.
     */
    providerItemRecordId: uuid("provider_item_record_id").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    status: text("status")
      .$type<import("@personal-os/domain").FinanceAccountRepairStatus>()
      .notNull()
      .default("queued"),
    historyStart: date("history_start", { mode: "string" }).notNull(),
    historyEnd: date("history_end", { mode: "string" }).notNull(),
    /** The next unread day; null once every window has been read. */
    nextWindowStart: date("next_window_start", { mode: "string" }),
    windowsRead: integer("windows_read").notNull().default(0),
    /** The window size that last read cleanly, so a dense account is not re-split every pass. */
    windowDays: integer("window_days").notNull().default(14),
    findings: jsonb("findings")
      .$type<import("@personal-os/domain").FinanceAccountRepairFindings>()
      .notNull(),
    revision: text("revision"),
    result: jsonb("result").$type<import("@personal-os/domain").FinanceAccountRepairResult>(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    claimId: uuid("claim_id"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    /** When this repair last called the bank; paces every repair on the same Plaid Item. */
    lastReadAt: timestamp("last_read_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    requestedByActorType: text("requested_by_actor_type").$type<ActorType>().notNull(),
    requestedByActorId: text("requested_by_actor_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_account_repairs_status_check",
      sql`${table.status} in ('queued', 'running', 'preview_ready', 'applied', 'failed')`,
    ),
    check(
      "finance_account_repairs_window_check",
      sql`${table.historyStart} <= ${table.historyEnd}`,
    ),
    uniqueIndex("finance_account_repairs_active_account_unique")
      .on(table.accountId)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("finance_account_repairs_due_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("finance_account_repairs_account_idx").on(table.userId, table.accountId, table.createdAt),
  ],
);

/** Explicit signed opening statements are facts, never fabricated ledger transactions. */
export const financeOpeningStatements = pgTable(
  "finance_opening_statements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    month: text("month").notNull(),
    revision: integer("revision").notNull(),
    accountRevision: text("account_revision").notNull(),
    timezone: text("timezone").notNull(),
    signedOpeningBalanceCents: bigint("signed_opening_balance_cents", { mode: "number" }).notNull(),
    currencyCode: text("currency_code").notNull(),
    actorId: uuid("actor_id").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "finance_opening_statement_account_owner",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    uniqueIndex("finance_opening_statement_owner_key").on(table.userId, table.idempotencyKey),
    uniqueIndex("finance_opening_statement_revision").on(
      table.userId,
      table.accountId,
      table.month,
      table.revision,
    ),
    check("finance_opening_statement_owner_actor", sql`${table.actorId} = ${table.userId}`),
    check("finance_opening_statement_positive_revision", sql`${table.revision} > 0`),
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

/** Stable account-owned knowledge identity; content lives in immutable revisions. */
export const knowledgeRecords = pgTable(
  "knowledge_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When the current revision was written; record-state changes (tags, trash) leave it. */
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Trash is a record state, not a revision status; all three columns move together. */
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    trashGroupId: uuid("trash_group_id"),
    statusBeforeTrash: text("status_before_trash"),
    /** Counts every Trash and restore transition, so Delete now confirms one exact Trash state. */
    trashVersion: integer("trash_version").notNull().default(0),
    /** The latest content revision was written by the person, or the person confirmed it. */
    ownerHeld: boolean("owner_held").notNull().default(false),
    /** Person-only override; `blocked` hides the record from every agent read. */
    agentAccess: text("agent_access").$type<"allowed" | "blocked">().notNull().default("allowed"),
    core: boolean("core").notNull().default(false),
    lastConfirmedAt: timestamp("last_confirmed_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("knowledge_records_owner_id_idx").on(table.userId, table.id),
    check("knowledge_records_agent_access", sql`${table.agentAccess} IN ('allowed', 'blocked')`),
    check("knowledge_records_trash_version", sql`${table.trashVersion} >= 0`),
    check(
      "knowledge_records_status_before_trash",
      sql`${table.statusBeforeTrash} IN ('proposed', 'active', 'disputed', 'superseded', 'archived', 'expired')`,
    ),
    index("knowledge_records_trashed_idx")
      .on(table.trashedAt)
      .where(sql`${table.trashedAt} IS NOT NULL`),
    check(
      "knowledge_records_trash_state",
      sql`(${table.trashedAt} IS NULL) = (${table.trashGroupId} IS NULL) AND (${table.trashedAt} IS NULL) = (${table.statusBeforeTrash} IS NULL)`,
    ),
  ],
);
export const knowledgeRevisions = pgTable(
  "knowledge_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    revision: integer("revision").notNull(),
    snapshot: jsonb("snapshot")
      .$type<import("@personal-os/domain").KnowledgeRecordSnapshot>()
      .notNull(),
  },
  (table) => [
    uniqueIndex("knowledge_revisions_owner_record_revision_idx").on(
      table.userId,
      table.recordId,
      table.revision,
    ),
    foreignKey({
      columns: [table.userId, table.recordId],
      foreignColumns: [knowledgeRecords.userId, knowledgeRecords.id],
    }).onDelete("cascade"),
  ],
);
export const knowledgeUsageEvents = pgTable(
  "knowledge_usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    revision: integer("revision").notNull(),
    actorId: uuid("actor_id").notNull(),
    kind: text("kind").$type<"surfaced" | "applied" | "corrected">().notNull(),
    surface: text("surface").notNull(),
    purpose: text("purpose").$type<import("@personal-os/domain").KnowledgePurpose>(),
    outcomeKey: text("outcome_key"),
    requestHash: text("request_hash"),
    stale: boolean("stale").notNull().default(false),
    requiredScopes: jsonb("required_scopes").$type<AccessScope[]>().notNull(),
    sensitive: boolean("sensitive").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "knowledge_usage_revision_fk",
      columns: [table.userId, table.recordId, table.revision],
      foreignColumns: [
        knowledgeRevisions.userId,
        knowledgeRevisions.recordId,
        knowledgeRevisions.revision,
      ],
    }).onDelete("cascade"),
    index("knowledge_usage_owner_record_time_idx").on(
      table.userId,
      table.recordId,
      table.occurredAt,
    ),
    uniqueIndex("knowledge_usage_outcome_record_idx").on(
      table.userId,
      table.actorId,
      table.surface,
      table.outcomeKey,
      table.recordId,
    ),
  ],
);

export const knowledgeSources = pgTable(
  "knowledge_sources",
  {
    id: uuid("id").primaryKey(),
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    source: jsonb("source").$type<import("@personal-os/domain").KnowledgeSource>().notNull(),
  },
  (table) => [
    index("knowledge_sources_owner_record_idx").on(table.userId, table.recordId),
    foreignKey({
      columns: [table.userId, table.recordId],
      foreignColumns: [knowledgeRecords.userId, knowledgeRecords.id],
    }).onDelete("cascade"),
  ],
);
export const knowledgeRelationships = pgTable(
  "knowledge_relationships",
  {
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    relatedRecordId: uuid("related_record_id").notNull(),
  },
  (table) => [
    uniqueIndex("knowledge_relationships_pair_idx").on(
      table.userId,
      table.recordId,
      table.relatedRecordId,
    ),
    index("knowledge_relationships_owner_related_idx").on(table.userId, table.relatedRecordId),
    foreignKey({
      columns: [table.userId, table.recordId],
      foreignColumns: [knowledgeRecords.userId, knowledgeRecords.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId, table.relatedRecordId],
      foreignColumns: [knowledgeRecords.userId, knowledgeRecords.id],
    }).onDelete("cascade"),
  ],
);
/** Owner-scoped canonical memory tags. A merged tag keeps its row so undo can restore it. */
export const knowledgeTags = pgTable(
  "knowledge_tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("knowledge_tags_owner_name_idx").on(table.userId, table.name),
    uniqueIndex("knowledge_tags_owner_id_idx").on(table.userId, table.id),
  ],
);
/** Record tags are record state, not revision content; purge removes them with the record. */
export const knowledgeRecordTags = pgTable(
  "knowledge_record_tags",
  {
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    tagId: uuid("tag_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.recordId, table.tagId] }),
    foreignKey({
      columns: [table.userId, table.recordId],
      foreignColumns: [knowledgeRecords.userId, knowledgeRecords.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId, table.tagId],
      foreignColumns: [knowledgeTags.userId, knowledgeTags.id],
    }).onDelete("cascade"),
    index("knowledge_record_tags_owner_tag_idx").on(table.userId, table.tagId),
  ],
);
/**
 * One merge of tag `from_name` into a canonical tag. `record_ids` carried `from` at merge time;
 * `kept_into_record_ids` already carried the target too, so undo leaves the target on them.
 * `carried_aliases` resolved to `from` before the merge and are restored to it on undo.
 */
export const knowledgeTagMerges = pgTable(
  "knowledge_tag_merges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromName: text("from_name").notNull(),
    intoTagId: uuid("into_tag_id").notNull(),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    actorId: uuid("actor_id").notNull(),
    recordIds: uuid("record_ids").array().notNull(),
    keptIntoRecordIds: uuid("kept_into_record_ids").array().notNull(),
    /** Aliases of `from` this merge re-pointed to the target; undo points them back. */
    carriedAliases: text("carried_aliases").array().notNull(),
    mutationKey: uuid("mutation_key").notNull(),
    requestHash: text("request_hash").notNull(),
    undoMutationKey: uuid("undo_mutation_key"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("knowledge_tag_merges_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("knowledge_tag_merges_owner_key_idx").on(table.userId, table.mutationKey),
    uniqueIndex("knowledge_tag_merges_owner_undo_key_idx").on(table.userId, table.undoMutationKey),
    foreignKey({
      columns: [table.userId, table.intoTagId],
      foreignColumns: [knowledgeTags.userId, knowledgeTags.id],
    }).onDelete("cascade"),
    check("knowledge_tag_merges_actor_check", sql`${table.actorType} IN ('user', 'agent')`),
    check(
      "knowledge_tag_merges_undo_state",
      sql`(${table.undoneAt} IS NULL) = (${table.undoMutationKey} IS NULL)`,
    ),
  ],
);
/** A merged tag name resolving to its canonical tag; never across owners. */
export const knowledgeTagAliases = pgTable(
  "knowledge_tag_aliases",
  {
    userId: uuid("user_id").notNull(),
    alias: text("alias").notNull(),
    tagId: uuid("tag_id").notNull(),
    mergeId: uuid("merge_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.alias] }),
    foreignKey({
      columns: [table.userId, table.tagId],
      foreignColumns: [knowledgeTags.userId, knowledgeTags.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.userId, table.mergeId],
      foreignColumns: [knowledgeTagMerges.userId, knowledgeTagMerges.id],
    }).onDelete("cascade"),
  ],
);
/** Operational receipts retain hashes and references, never knowledge values. They outlive
 * a purged record so a retried mutation stays content-free. */
export const knowledgeReceipts = pgTable(
  "knowledge_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordId: uuid("record_id").notNull(),
    mutationKey: uuid("mutation_key").notNull(),
    requestHash: text("request_hash").notNull(),
    actorId: uuid("actor_id").notNull(),
  },
  (table) => [uniqueIndex("knowledge_receipts_owner_key_idx").on(table.userId, table.mutationKey)],
);

/** Content-free remains of a purged record, so references read as forgotten. */
export const knowledgeTombstones = pgTable(
  "knowledge_tombstones",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recordId: uuid("record_id").notNull(),
    trashedAt: timestamp("trashed_at", { withTimezone: true }).notNull(),
    purgedAt: timestamp("purged_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.recordId] })],
);

/** Revision-keyed provenance projects legacy snapshots without altering their content. */
export const knowledgeRevisionMetadata = pgTable(
  "knowledge_revision_metadata",
  {
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    revision: integer("revision").notNull(),
    claimKey: text("claim_key"),
    metadata: jsonb("metadata")
      .$type<import("@personal-os/domain").KnowledgeRevisionMetadata>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.recordId, table.revision] }),
    foreignKey({
      name: "knowledge_revision_metadata_revision_fk",
      columns: [table.userId, table.recordId, table.revision],
      foreignColumns: [
        knowledgeRevisions.userId,
        knowledgeRevisions.recordId,
        knowledgeRevisions.revision,
      ],
    }).onDelete("cascade"),
    index("knowledge_revision_metadata_owner_claim_idx").on(
      table.userId,
      sql`md5(${table.claimKey})`,
    ),
  ],
);

export const knowledgeOwnerEpochs = pgTable(
  "knowledge_owner_epochs",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    epoch: bigint("epoch", { mode: "number" }).notNull(),
  },
  (table) => [check("knowledge_owner_epochs_positive", sql`${table.epoch} > 0`)],
);

/** A source can be a copied dependency of many revisions. Ordinary links are kept separately. */
export const knowledgeDerivations = pgTable(
  "knowledge_derivations",
  {
    userId: uuid("user_id").notNull(),
    recordId: uuid("record_id").notNull(),
    revision: integer("revision").notNull(),
    sourceRecordId: uuid("source_record_id").notNull(),
    sourceRevision: integer("source_revision").notNull(),
    kind: text("kind").$type<import("@personal-os/domain").KnowledgeDerivationKind>().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.userId,
        table.recordId,
        table.revision,
        table.sourceRecordId,
        table.sourceRevision,
        table.kind,
      ],
    }),
    foreignKey({
      name: "knowledge_derivations_revision_fk",
      columns: [table.userId, table.recordId, table.revision],
      foreignColumns: [
        knowledgeRevisions.userId,
        knowledgeRevisions.recordId,
        knowledgeRevisions.revision,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "knowledge_derivations_source_revision_fk",
      columns: [table.userId, table.sourceRecordId, table.sourceRevision],
      foreignColumns: [
        knowledgeRevisions.userId,
        knowledgeRevisions.recordId,
        knowledgeRevisions.revision,
      ],
    }).onDelete("cascade"),
    index("knowledge_derivations_owner_source_idx").on(table.userId, table.sourceRecordId),
    check(
      "knowledge_derivations_kind_check",
      sql`${table.kind} IN ('source_record', 'entity_meaning', 'content_evidence', 'revision_proposal')`,
    ),
    check("knowledge_derivations_no_self", sql`${table.recordId} <> ${table.sourceRecordId}`),
  ],
);

export const managedMailStatuses = pgTable(
  "managed_mail_statuses",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    writtenAt: timestamp("written_at", { withTimezone: true }).notNull(),
    message: text("message").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.writtenAt] })],
);

export const managedMailProfiles = pgTable("managed_mail_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  profile: jsonb("profile").$type<import("@personal-os/domain").ManagedMailProfile>().notNull(),
  mutedCategories: jsonb("muted_categories").$type<string[]>().notNull().default([]),
});

export const managedMailLists = pgTable(
  "managed_mail_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<import("@personal-os/domain").ManagedMailList["kind"]>().notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    enabled: boolean("enabled").notNull(),
    agentManaged: boolean("agent_managed").notNull().default(true),
    quietCategory: text("quiet_category"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    retention: text("retention").$type<"30_days" | "permanent">().notNull(),
    read: boolean("read").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "managed_mail_list_expiry",
      sql`(${t.retention}='permanent' AND ${t.expiresAt} IS NULL) OR (${t.kind}='custom' AND ${t.retention}='30_days' AND ${t.expiresAt} IS NOT NULL)`,
    ),
    index("managed_mail_lists_owner_idx").on(t.userId),
    uniqueIndex("managed_mail_builtin_idx").on(t.userId, t.kind).where(sql`${t.kind} <> 'custom'`),
  ],
);
export const managedMailLinks = pgTable(
  "managed_mail_links",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => managedMailLists.id, { onDelete: "cascade" }),
    messageId: uuid("message_id")
      .notNull()
      .references(() => mailMessages.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.listId, t.messageId] }),
    index("managed_mail_links_message_idx").on(t.messageId),
  ],
);
export const managedMailDecisions = pgTable(
  "managed_mail_decisions",
  {
    threadId: uuid("thread_id")
      .primaryKey()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    card: jsonb("card").$type<import("@personal-os/domain").ManagedMailDecision>().notNull(),
    draftId: uuid("draft_id")
      .unique()
      .references(() => mailDrafts.id, { onDelete: "restrict" }),
    draftRevision: timestamp("draft_revision", { withTimezone: true }),
    sendVersion: integer("send_version"),
    editedCandidates: jsonb("edited_candidates").$type<string[]>().notNull().default([]),
  },
  (t) => [index("managed_mail_decisions_owner_idx").on(t.userId)],
);

/** A confirmed send keeps its receipt after later conversation revisions. */
export const managedMailSendReceipts = pgTable(
  "managed_mail_send_receipts",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    draftId: uuid("draft_id")
      .notNull()
      .references(() => mailDrafts.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.version] })],
);

export const managedMailDismissals = pgTable(
  "managed_mail_dismissals",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => mailThreads.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    obligationKey: text("obligation_key").notNull(),
    category: text("category")
      .$type<import("@personal-os/domain").ManagedMailDecision["category"]>()
      .notNull(),
    sender: text("sender").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.obligationKey] }),
    index("managed_mail_dismissals_owner_idx").on(t.userId),
  ],
);

/**
 * The person's own changes to a workspace agent's default steps: steps turned off, reworded or
 * added. Only the person writes it; the instruction loader applies it to the pack it serves.
 */
export const workspaceAgentStepOverlays = pgTable(
  "workspace_agent_step_overlays",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").notNull(),
    overlay: jsonb("overlay")
      .$type<import("@personal-os/domain").FinanceAgentStepOverlay>()
      .notNull(),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.workspace] }),
    check("workspace_agent_step_overlays_workspace_check", sql`${table.workspace} IN ('finances')`),
    check("workspace_agent_step_overlays_version_check", sql`${table.version} > 0`),
  ],
);

// One owner-scoped inbox for each workspace agent. Replies reference exactly one queued message.
export const workspaceChatMessages = pgTable(
  "workspace_chat_messages",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").notNull(),
    id: uuid("id").notNull().defaultRandom(),
    body: text("body").notNull(),
    /** Who wrote it. Agents both reply to the person and post on their own. */
    authorKind: text("author_kind").$type<"person" | "agent">().notNull().default("person"),
    /** Records the message points at; each workspace validates its own kinds. */
    recordRefs: jsonb("record_refs").$type<WorkspaceChatRecordRef[]>().notNull().default([]),
    /** Set on agent posts so a retried post is stored once. */
    idempotencyKey: text("idempotency_key"),
    deliveryId: uuid("delivery_id"),
    deliveryHostId: uuid("delivery_host_id"),
    deliveryUntil: timestamp("delivery_until", { withTimezone: true }),
    replyTo: uuid("reply_to"),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.workspace, t.id] }),
    unique().on(t.userId, t.workspace, t.replyTo),
    foreignKey({
      columns: [t.userId, t.workspace, t.replyTo],
      foreignColumns: [t.userId, t.workspace, t.id],
    }),
    index("workspace_chat_history_idx").on(t.userId, t.workspace, t.createdAt, t.id),
    uniqueIndex("workspace_chat_idempotency_idx").on(
      t.userId,
      t.workspace,
      t.authorKind,
      t.idempotencyKey,
    ),
    check("workspace_chat_author_kind_check", sql`${t.authorKind} IN ('person', 'agent')`),
    check(
      "workspace_chat_reply_author_check",
      sql`${t.replyTo} IS NULL OR ${t.authorKind} = 'agent'`,
    ),
  ],
);

/**
 * Finance chat as Finance reads it: each shared-channel message joined to its Finance facts.
 * Content comes from the channel; sequence, idempotency and causal links from the facts.
 */
export const financeChatMessages = pgView("finance_chat_messages", {
  id: uuid("id").notNull(),
  userId: uuid("user_id").notNull(),
  sequence: bigint("sequence", { mode: "bigint" }).notNull(),
  authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
  text: text("text").notNull(),
  caseId: uuid("case_id"),
  caseOwnerId: uuid("case_owner_id"),
  recordRefs: jsonb("record_refs").$type<FinanceConversationSendInput["recordRefs"]>().notNull(),
  sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull(),
  runId: uuid("run_id"),
  sourceOperationId: uuid("source_operation_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  // Defined by migration 0238; drizzle-kit does not manage this view.
}).existing();

/**
 * Finance chat messages whose post must not wait on the shared channel, such as an approved
 * batch's result, written in the same transaction as the approval's terminal state. The id is
 * reserved up front; a drain posts each row to the channel in its own short transaction.
 */
export const financeChatDeferredPosts = pgTable(
  "finance_chat_deferred_posts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: uuid("id").notNull(),
    authorKind: text("author_kind").$type<"agent">().notNull(),
    text: text("text").notNull(),
    recordRefs: jsonb("record_refs")
      .$type<FinanceConversationSendInput["recordRefs"]>()
      .notNull()
      .default([]),
    idempotencyKey: text("idempotency_key").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** SQLSTATE of the last failed post; never message content. */
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    uniqueIndex("finance_chat_deferred_posts_idempotency_idx").on(
      t.userId,
      t.authorKind,
      t.idempotencyKey,
    ),
    index("finance_chat_deferred_posts_due_idx").on(t.nextAttemptAt),
    check("finance_chat_deferred_posts_author_check", sql`${t.authorKind} = 'agent'`),
    check(
      "finance_chat_deferred_posts_text_check",
      sql`length(btrim(${t.text})) BETWEEN 1 AND 10000`,
    ),
    check("finance_chat_deferred_posts_attempts_check", sql`${t.attempts} >= 0`),
  ],
);

// The Finance mirror handles new inserts while one serialized scan drains old messages.
export const financeChannelCopyProgress = pgTable(
  "finance_channel_copy_progress",
  {
    singleton: boolean("singleton").primaryKey().default(true),
    lastId: uuid("last_id"),
    processed: bigint("processed", { mode: "bigint" }).notNull().default(sql`0`),
  },
  (t) => [check("finance_channel_copy_singleton", sql`${t.singleton}`)],
);

/**
 * Finance messages waiting for delivery to the shared Finance channel. A Finance write only
 * queues a row here, so channel contention never rolls back the Finance transaction (for
 * example an approval's terminal state). A drain copies each row in its own short transaction.
 */
export const financeChannelOutbox = pgTable(
  "finance_channel_outbox",
  {
    userId: uuid("user_id").notNull(),
    messageId: uuid("message_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** SQLSTATE of the last failed delivery; never message content. */
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId] }),
    foreignKey({
      name: "finance_channel_outbox_message_fk",
      columns: [t.userId, t.messageId],
      foreignColumns: [
        legacyFinanceConversationMessages.userId,
        legacyFinanceConversationMessages.id,
      ],
    }).onDelete("cascade"),
    index("finance_channel_outbox_due_idx").on(t.nextAttemptAt),
    check("finance_channel_outbox_attempts_check", sql`${t.attempts} >= 0`),
  ],
);

/**
 * Events the Calendar agent added because Mail showed an agreed or given time. One row per
 * source Mail message keeps the once-per-message rule; Undo removes the event and keeps the row.
 */
export const calendarAgentEvents = pgTable(
  "calendar_agent_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    mailMessageId: uuid("mail_message_id").references(() => mailMessages.id, {
      onDelete: "set null",
    }),
    mailThreadId: uuid("mail_thread_id").references(() => mailThreads.id, {
      onDelete: "set null",
    }),
    eventId: uuid("event_id").references(() => calendarEvents.id, { onDelete: "set null" }),
    hostScheduleId: uuid("host_schedule_id").references(() => automationHostSchedules.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    evidenceKind: text("evidence_kind").notNull(),
    evidenceSummary: text("evidence_summary").notNull(),
    /** SHA-256 of the accepted input, so a retry is recognized and a different one refused. */
    inputFingerprint: text("input_fingerprint").notNull(),
    status: text("status").$type<"pending" | "added" | "undone">().notNull().default("pending"),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("calendar_agent_events_message_idx").on(table.userId, table.mailMessageId),
    index("calendar_agent_events_user_created_idx").on(table.userId, table.createdAt),
    check(
      "calendar_agent_events_status_check",
      sql`${table.status} IN ('pending', 'added', 'undone')`,
    ),
    check(
      "calendar_agent_events_evidence_kind_check",
      sql`${table.evidenceKind} IN ('ticket', 'booking', 'registration', 'explicit_acceptance')`,
    ),
    check(
      "calendar_agent_events_fingerprint_check",
      sql`${table.inputFingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

/**
 * What the Tasks agent did or asks: to-dos found in Mail (cards the person answers), tasks it
 * closed on evidence (with Undo), and stale-task questions. `dedupe_key` keeps each once: one
 * card per Mail message, one close-out per task and evidence, one question per task revision,
 * one plan per week.
 */
export const tasksAgentItems = pgTable(
  "tasks_agent_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"suggestion" | "close_out" | "stale" | "week_plan">().notNull(),
    status: text("status")
      .$type<"pending" | "accepted" | "declined" | "closed" | "undone">()
      .notNull()
      .default("pending"),
    /** Bumped by every answer and Undo, so a stale answer is refused. */
    revision: integer("revision").notNull().default(1),
    dedupeKey: text("dedupe_key").notNull(),
    taskId: uuid("task_id").references(() => reminders.id, { onDelete: "set null" }),
    /** The task revision the agent saw when it asked or closed. */
    taskRevision: integer("task_revision"),
    /** The task revision right after this item's own change, so Undo only reverses that. */
    resultRevision: integer("result_revision"),
    mailMessageId: uuid("mail_message_id").references(() => mailMessages.id, {
      onDelete: "set null",
    }),
    mailThreadId: uuid("mail_thread_id").references(() => mailThreads.id, {
      onDelete: "set null",
    }),
    hostScheduleId: uuid("host_schedule_id").references(() => automationHostSchedules.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    /** Kind-specific proposal: the task fields from Mail, the stale action, or the week's picks. */
    proposal: jsonb("proposal").$type<Record<string, unknown>>().notNull().default({}),
    /** What a yes replaced, such as the previous due date, so Undo can put it back. */
    previous: jsonb("previous").$type<Record<string, unknown>>(),
    evidenceKind: text("evidence_kind"),
    evidenceId: uuid("evidence_id"),
    evidenceSummary: text("evidence_summary"),
    reason: text("reason"),
    /** SHA-256 of the accepted input, so a retry is recognized and a different one refused. */
    inputFingerprint: text("input_fingerprint").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    /** The actor that answered; only they may undo the answer. */
    answeredBy: text("answered_by"),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("tasks_agent_items_dedupe_idx").on(table.userId, table.dedupeKey),
    index("tasks_agent_items_user_created_idx").on(table.userId, table.createdAt),
    index("tasks_agent_items_task_idx").on(table.taskId),
    check(
      "tasks_agent_items_kind_check",
      sql`${table.kind} IN ('suggestion', 'close_out', 'stale', 'week_plan')`,
    ),
    check(
      "tasks_agent_items_status_check",
      sql`${table.status} IN ('pending', 'accepted', 'declined', 'closed', 'undone')`,
    ),
    check(
      "tasks_agent_items_evidence_kind_check",
      sql`${table.evidenceKind} IS NULL OR ${table.evidenceKind} IN ('mail_message', 'calendar_event', 'reminder')`,
    ),
    check("tasks_agent_items_fingerprint_check", sql`${table.inputFingerprint} ~ '^[0-9a-f]{64}$'`),
  ],
);

/**
 * The icon, color and short description a person gives one of their records. It lives beside the
 * record so a provider calendar or bank account is never changed. `record_id` names a row in the
 * table for its kind, so there is no foreign key: the API checks ownership before every write, and
 * a row left by a deleted record is never shown.
 */
export const recordAppearances = pgTable(
  "record_appearances",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AppearanceKind>().notNull(),
    recordId: uuid("record_id").notNull(),
    icon: text("icon"),
    color: text("color"),
    description: text("description"),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.kind, table.recordId] }),
    check(
      "record_appearances_kind_check",
      sql`${table.kind} IN ('task_list', 'task_project', 'goal', 'habit', 'ritual', 'calendar', 'finance_category', 'budget_bucket', 'finance_goal', 'finance_account', 'mail_list')`,
    ),
    check("record_appearances_icon_check", sql`${table.icon} ~ '^[a-zA-Z]{1,40}$'`),
    check("record_appearances_color_check", sql`${table.color} ~ '^#[0-9a-f]{6}$'`),
    check(
      "record_appearances_description_check",
      sql`length(${table.description}) BETWEEN 1 AND 500`,
    ),
  ],
);

/**
 * A computer the person added. A small reporter on it calls out to nohmi with its own token, which
 * can do nothing but report. `wake` holds hardware addresses and never leaves the server except to
 * the computer that sends the wake-up.
 */
export const computers = pgTable(
  "computers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    platform: text("platform").$type<ComputerPlatform>().notNull(),
    kind: text("kind").$type<ComputerKind>().notNull(),
    /** It stays awake, so it can wake the others. */
    alwaysOn: boolean("always_on").notNull().default(false),
    tokenHash: text("token_hash").notNull().unique(),
    /** A fingerprint of its hardware, so setting it up again finds the same computer. */
    machineHash: text("machine_hash").notNull(),
    reporterVersion: text("reporter_version"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    reading: jsonb("reading").$type<ComputerReading>(),
    can: jsonb("can").$type<ComputerActionKind[]>().notNull().default([]),
    wake: jsonb("wake").$type<ComputerWakeAddress[]>().notNull().default([]),
    storage: jsonb("storage").$type<ComputerStorage>(),
    cleanup: jsonb("cleanup").$type<ComputerCleanup>(),
    /** When the first update still waiting was first reported. */
    updateSince: timestamp("update_since", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    unique("computers_user_machine_uq").on(table.userId, table.machineHash),
    check("computers_name_check", sql`length(${table.name}) BETWEEN 1 AND 40`),
    check("computers_platform_check", sql`${table.platform} IN ('macos', 'windows')`),
    check("computers_kind_check", sql`${table.kind} IN ('mini', 'laptop', 'desktop')`),
  ],
);

/** A code that adds one computer, once, for a short while. */
export const computerPairings = pgTable(
  "computer_pairings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("computer_pairings_user_idx").on(table.userId)],
);

/** The last storage reading of each day, which is where the forecast comes from. */
export const computerDays = pgTable(
  "computer_days",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    usedBytes: bigint("used_bytes", { mode: "number" }).notNull(),
    totalBytes: bigint("total_bytes", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.computerId, table.day] }),
    check("computer_days_bytes_check", sql`${table.usedBytes} BETWEEN 0 AND ${table.totalBytes}`),
  ],
);

/** What one connected app may do on one computer. No row means it can't see it. */
export const computerAccess = pgTable(
  "computer_access",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    level: text("level").$type<Exclude<ComputerAccessLevel, "off">>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.computerId, table.connectionId] }),
    index("computer_access_connection_idx").on(table.connectionId),
    check("computer_access_level_check", sql`${table.level} IN ('look', 'run')`),
  ],
);

/**
 * One thing done to a computer. `runner_id` is the computer that does it: another one for a
 * wake-up, itself for the rest. It counts as done only on the evidence of a later report.
 */
export const computerActions = pgTable(
  "computer_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    runnerId: uuid("runner_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ComputerActionKind>().notNull(),
    status: text("status").$type<ComputerActionStatus>().notNull(),
    /** The app that asked. Null when the person did. */
    connectionId: uuid("connection_id"),
    askedBy: text("asked_by"),
    digest: text("digest"),
    label: text("label"),
    bytes: bigint("bytes", { mode: "number" }),
    reason: text("reason"),
    askedAt: timestamp("asked_at", { withTimezone: true }).notNull(),
    /** When the person said yes, or when it was asked if nobody had to. */
    allowedAt: timestamp("allowed_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("computer_actions_open_uq")
      .on(table.computerId, table.kind)
      .where(sql`${table.status} IN ('asked', 'waiting', 'running')`),
    index("computer_actions_computer_idx").on(table.computerId, table.askedAt),
    index("computer_actions_runner_idx").on(table.runnerId, table.status),
    check(
      "computer_actions_kind_check",
      sql`${table.kind} IN ('wake', 'restart_nohmi', 'restart', 'clear')`,
    ),
    check(
      "computer_actions_status_check",
      sql`${table.status} IN ('asked', 'waiting', 'running', 'done', 'failed', 'declined')`,
    ),
    check(
      "computer_actions_digest_check",
      sql`(${table.kind} = 'clear') = (${table.digest} IS NOT NULL)`,
    ),
    check(
      "computer_actions_finished_check",
      sql`(${table.status} IN ('done', 'failed', 'declined')) = (${table.finishedAt} IS NOT NULL)`,
    ),
  ],
);

/** A question about a computer the person has answered, so it isn't asked again. */
export const computerAnswers = pgTable(
  "computer_answers",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.computerId, table.questionId] })],
);

/** What a computer went through on its own: it was added, updated or started again. */
export const computerEvents = pgTable(
  "computer_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"added" | "update" | "restart">().notNull(),
    detail: text("detail"),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("computer_events_computer_idx").on(table.computerId, table.at),
    check("computer_events_kind_check", sql`${table.kind} IN ('added', 'update', 'restart')`),
  ],
);
