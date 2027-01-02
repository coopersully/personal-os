import type {
  DecisionAlertPace,
  FinanceHumanWorkRef,
  NotificationDeliveryState,
  NotificationPreferences,
  WorkspaceAppId,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigserial,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sessions, users } from "./accounts.js";
import { calendarAccounts } from "./calendar.js";
import { type EncryptedCredentials, timestamps } from "./columns.js";
import { mailThreads } from "./mail.js";
import { textingConnections, textMessages } from "./texting.js";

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
    index("desktop_mail_activity_thread_idx").on(table.threadId),
    uniqueIndex("desktop_mail_activity_remote_idx").on(table.accountId, table.remoteMessageId),
    index("desktop_mail_activity_user_sequence_idx").on(table.userId, table.sequence),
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
    tasksEnabled: boolean("tasks_enabled").notNull().default(false),
    /** nohmi itself, or the workspace whose own app this is. */
    app: text("app").$type<"nohmi" | WorkspaceAppId>().notNull().default("nohmi"),
    /** For a workspace's own app, nohmi's installation on the same iPhone. */
    phoneId: uuid("phone_id"),
    /** The number last put on this app's icon; null until the first one. */
    badge: integer("badge"),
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
    check(
      "native_push_devices_app_check",
      sql`${table.app} IN ('nohmi','mail','tasks','calendar','finances','notes') AND (${table.app} = 'nohmi') = (${table.phoneId} IS NULL)`,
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
        // A connection that stopped working: source is the account or bank connection.
        | "connection_problem"
        // A task or reminder whose time came: revision is that time. Only for the Tasks app.
        | "task_due"
        // An event about to start: source is the event, revision when this occurrence starts.
        | "event_soon"
        // Decisions that came up in a workspace: source is the user, revision when it was noticed.
        | "mail_decisions"
        | "tasks_decisions"
        | "calendar_decisions"
        | "notes_decisions"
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

const workspaceCheck = (column: AnyPgColumn) =>
  sql`${column} IN ('mail','tasks','calendar','finances','notes')`;

/** How a workspace may reach the person. No row is the defaults in the domain package. */
export const workspaceAlertSettings = pgTable(
  "workspace_alert_settings",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").$type<WorkspaceAppId>().notNull(),
    badge: boolean("badge").notNull(),
    sound: boolean("sound").notNull(),
    decisions: text("decisions").$type<DecisionAlertPace>().notNull(),
    replies: boolean("replies").notNull(),
    updates: boolean("updates").notNull(),
    eventMinutes: integer("event_minutes"),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.workspace] }),
    check("workspace_alert_settings_workspace_check", workspaceCheck(table.workspace)),
    check(
      "workspace_alert_settings_decisions_check",
      sql`${table.decisions} IN ('off','daily','soon')`,
    ),
    check(
      "workspace_alert_settings_event_check",
      sql`${table.eventMinutes} IS NULL OR ${table.eventMinutes} BETWEEN 0 AND 1440`,
    ),
  ],
);

/** How many decisions wait in each workspace, as last counted, for app icons and alerts. */
export const workspaceDecisionCounts = pgTable(
  "workspace_decision_counts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workspace: text("workspace").$type<WorkspaceAppId>().notNull(),
    count: integer("count").notNull(),
    /** How many the person knows of: seen in the app or told of. Never more than `count`. */
    known: integer("known").notNull(),
    alertedAt: timestamp("alerted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.workspace] }),
    check("workspace_decision_counts_workspace_check", workspaceCheck(table.workspace)),
    check(
      "workspace_decision_counts_count_check",
      sql`${table.known} >= 0 AND ${table.known} <= ${table.count}`,
    ),
  ],
);
