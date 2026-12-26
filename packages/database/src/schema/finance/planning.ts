import type {
  ActorType,
  FinanceAttentionSnapshot,
  FinanceBudgetPolicyEvaluation,
  FinanceBudgetPolicyEvaluationInput,
  FinanceBudgetPolicyPlanSnapshot,
  FinanceBudgetPolicyTerms,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "../accounts.js";
import { timestamps } from "../columns.js";
import {
  financeAccounts,
  financeCategories,
  financeMerchants,
  financeTransactionAllocations,
  financeTransactions,
} from "./ledger.js";
import { financeProfileVersions } from "./setup.js";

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
