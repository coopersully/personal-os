import type { ActorType } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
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
import { users } from "../accounts.js";
import { workspaceMaintenanceRuns } from "../agents.js";
import { calendarAccounts } from "../calendar.js";
import { timestamps } from "../columns.js";
import { financeAccounts } from "./ledger.js";
import { financeBudgetVersions } from "./planning.js";
import { financeMaintenanceRuns } from "./review.js";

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
