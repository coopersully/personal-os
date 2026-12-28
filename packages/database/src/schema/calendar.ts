import type {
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
  ConnectorAccountProvider,
  ConnectorCapabilities,
  ConnectorFailureCategory,
  ConnectorSyncRecovery,
  ConnectorSyncStatus,
  MaterialSourceReference,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { automationHostSchedules } from "./agents.js";
import { type EncryptedCredentials, timestamps } from "./columns.js";
import { mailMessages, mailThreads } from "./mail.js";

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
    index("calendar_agent_events_mail_thread_idx").on(table.mailThreadId),
    index("calendar_agent_events_mail_message_idx").on(table.mailMessageId),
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
