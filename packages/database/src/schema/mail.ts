import type {
  AgentMutationPolicy,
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
  MaintenanceScope,
  MaterialSourceReference,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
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
import { domainProfiles, workspaceMaintenanceRuns } from "./agents.js";
import { calendarAccounts } from "./calendar.js";
import { timestamps } from "./columns.js";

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
    index("mail_calendar_commitment_intakes_thread_idx").on(table.sourceThreadId),
    index("mail_calendar_commitment_intakes_message_idx").on(table.sourceMessageId),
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
    index("mail_drafts_thread_idx").on(table.threadId),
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
    /** Undo proof for the original mailboxes, snooze end or agent-created draft revision. */
    before: jsonb("before")
      .$type<{ mailboxIds?: string[]; snoozedUntil?: string; draftUpdatedAt?: string }>()
      .notNull()
      .default({}),
    handledAt: timestamp("handled_at", { withTimezone: true }).notNull(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (table) => [
    index("mail_handled_actions_thread_idx").on(table.threadId),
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
    index("mail_stewardship_questions_thread_idx").on(table.threadId),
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
