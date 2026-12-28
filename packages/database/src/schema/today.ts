import type { TodayComposition, TodayOverrides, WeeklyReview } from "@personal-os/domain";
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { timestamps } from "./columns.js";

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
