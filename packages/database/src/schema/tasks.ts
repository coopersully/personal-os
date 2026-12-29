import type {
  TaskContainerAvailability,
  TaskDeadlineIntent,
  TaskLifecycle,
  TaskListIcon,
  TaskListKind,
  TaskRecurrenceRule,
  TaskSeriesContent,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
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
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { automationHostSchedules } from "./agents.js";
import { timestamps } from "./columns.js";
import { mailMessages, mailThreads } from "./mail.js";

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
    /** Independent of a one-off dueAt override, reminder time or daylight-saving adjustment. */
    taskDeadlineIntent: jsonb("task_deadline_intent").$type<TaskDeadlineIntent>(),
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
    /** The other person blocked too. Each block lasts until whoever made it lifts it. */
    blockedByBoth: boolean("blocked_by_both").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userLowId, table.userHighId] }),
    index("friendships_high_idx").on(table.userHighId),
    check("friendships_order_check", sql`${table.userLowId} < ${table.userHighId}`),
    check("friendships_state_check", sql`${table.state} IN ('active', 'blocked')`),
    check(
      "friendships_both_blocked_check",
      sql`NOT ${table.blockedByBoth} OR ${table.state} = 'blocked'`,
    ),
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
    index("tasks_agent_items_mail_thread_idx").on(table.mailThreadId),
    index("tasks_agent_items_mail_message_idx").on(table.mailMessageId),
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
