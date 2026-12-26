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
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { timestamps } from "./columns.js";
import { financeGoals } from "./finance/planning.js";
import { reminders, taskProjects } from "./tasks.js";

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
