import type {
  ActorType,
  AgentAccessDomain,
  AgentAccessWorkItem,
  AgentAccessWorkItemKind,
  AgentAccessWorkItemSummary,
  AgentRunOutcome,
  AssistantDomain,
  AttentionItemImportance,
  AttentionItemKind,
  AttentionItemStatus,
  AutomationAccess,
  AutomationHostSchedule,
  AutomationHostSurface,
  AutomationHostTrigger,
  CustomAutomationIcon,
  CustomAutomationStep,
  DomainProfile,
  HostedAgentKey,
  MaintenanceRunStatus,
  MaintenanceScope,
  MaterialSourceReference,
  SpecialistWorkspace,
  WorkspaceChatRecordRef,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { type EncryptedCredentials, type MaintenanceSafeError, timestamps } from "./columns.js";
import type { StoredDailyBrief } from "./today.js";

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
