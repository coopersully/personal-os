import type {
  TextContentKind,
  TextingConnectionState,
  TextingCountry,
  TextMessageDirection,
  TextMessageStatus,
  TextOccurredAtSource,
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
import { automationHostSchedules } from "./agents.js";
import { type EncryptedCredentials, timestamps } from "./columns.js";
import { mailThreads } from "./mail.js";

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
    index("managed_mail_notices_thread_idx").on(t.threadId),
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
