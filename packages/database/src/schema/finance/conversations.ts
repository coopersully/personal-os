import type { FinanceConversationSendInput } from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  type PgTableExtraConfigValue,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "../accounts.js";
import {
  automationHostSchedules,
  workspaceChatMessages,
  workspaceMaintenanceRuns,
} from "../agents.js";
import { timestamps } from "../columns.js";
import { textInboundClaims, textMessages } from "../texting.js";
import { financeAccounts, financeTransactions } from "./ledger.js";
import { financeReviewCases } from "./review.js";

/** Mutable completion state is separate from immutable signed inbound evidence. */
export const financeSmsCompletions = pgTable(
  "finance_sms_completions",
  {
    claimId: uuid("claim_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    disposition: text("disposition")
      .$type<"answer_received" | "context_captured" | "clarification_required">()
      .notNull(),
    contextId: uuid("context_id"),
    acknowledgementMessageId: uuid("acknowledgement_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "finance_sms_completions_claim_fk",
      columns: [table.userId, table.claimId, table.connectionId],
      foreignColumns: [
        textInboundClaims.userId,
        textInboundClaims.id,
        textInboundClaims.connectionId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_sms_completions_context_fk",
      columns: [table.userId, table.contextId],
      foreignColumns: [financeContexts.userId, financeContexts.id],
    }).onDelete("no action"),
    foreignKey({
      name: "finance_sms_completions_ack_fk",
      columns: [table.userId, table.acknowledgementMessageId, table.connectionId],
      foreignColumns: [textMessages.userId, textMessages.id, textMessages.connectionId],
    }).onDelete("no action"),
    check(
      "finance_sms_completions_disposition_check",
      sql`${table.disposition} IN ('answer_received','context_captured','clarification_required')`,
    ),
    check(
      "finance_sms_completions_context_check",
      sql`(${table.disposition}='context_captured')=(${table.contextId} IS NOT NULL)`,
    ),
  ],
);

/** Capture pointers and immutable snapshots; migration 0085 defers both cycle FKs. */
export const financeContexts = pgTable(
  "finance_contexts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    currentRevision: bigint("current_revision", { mode: "bigint" }).notNull(),
    ...timestamps,
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex("finance_contexts_user_id_unique").on(table.userId, table.id),
    index("finance_contexts_user_updated_idx").on(table.userId, table.updatedAt, table.id),
    check("finance_contexts_revision_check", sql`${table.currentRevision} > 0`),
    // Drizzle does not express DEFERRABLE INITIALLY DEFERRED; 0085 supplies it.
    foreignKey({
      name: "finance_contexts_current_revision_fk",
      columns: [table.userId, table.id, table.currentRevision],
      foreignColumns: [
        financeContextRevisions.userId,
        financeContextRevisions.contextId,
        financeContextRevisions.revision,
      ],
    }),
  ],
);

export const financeContextRevisions = pgTable(
  "finance_context_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    contextId: uuid("context_id").notNull(),
    revision: bigint("revision", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    validFrom: timestamp("valid_from", { withTimezone: true }),
    validThrough: timestamp("valid_through", { withTimezone: true }),
    participants: jsonb("participants").$type<string[]>().notNull().default([]),
    paymentChannel: text("payment_channel"),
    expectedCents: bigint("expected_cents", { mode: "bigint" }),
    categoryId: uuid("category_id"),
    transactionIds: jsonb("transaction_ids").$type<string[]>().notNull().default([]),
    status: text("status").$type<"active" | "expired" | "cancelled">().notNull(),
    sourceKind: text("source_kind").$type<"app" | "agent" | "sms" | "expiry">().notNull(),
    actorType: text("actor_type").$type<"user" | "agent" | "system">().notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    operationId: uuid("operation_id"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table): PgTableExtraConfigValue[] => [
    uniqueIndex("finance_context_revisions_user_context_revision_unique").on(
      table.userId,
      table.contextId,
      table.revision,
    ),
    foreignKey({
      name: "finance_context_revisions_context_fk",
      columns: [table.userId, table.contextId],
      foreignColumns: [financeContexts.userId, financeContexts.id],
    }).onDelete("cascade"),
    check("finance_context_revisions_revision_check", sql`${table.revision} > 0`),
    check(
      "finance_context_revisions_text_check",
      sql`char_length(${table.text}) BETWEEN 1 AND 10000 AND ${table.text}=btrim(${table.text})`,
    ),
    check(
      "finance_context_revisions_window_check",
      sql`${table.validFrom} IS NULL OR ${table.validThrough} IS NULL OR ${table.validFrom} <= ${table.validThrough}`,
    ),
    check(
      "finance_context_revisions_participants_check",
      sql`COALESCE(finance_context_participants_valid(${table.participants}), false)`,
    ),
    check(
      "finance_context_revisions_payment_check",
      sql`${table.paymentChannel} IS NULL OR (char_length(${table.paymentChannel}) BETWEEN 1 AND 100 AND ${table.paymentChannel}=btrim(${table.paymentChannel}))`,
    ),
    check(
      "finance_context_revisions_cents_check",
      sql`${table.expectedCents} IS NULL OR ${table.expectedCents} BETWEEN -9007199254740991 AND 9007199254740991`,
    ),
    check("finance_context_revisions_category_check", sql`${table.categoryId} IS NULL`),
    check(
      "finance_context_revisions_transactions_check",
      sql`${table.transactionIds} = '[]'::jsonb`,
    ),
    check(
      "finance_context_revisions_status_check",
      sql`${table.status} IN ('active','expired','cancelled')`,
    ),
    check(
      "finance_context_revisions_source_check",
      sql`${table.sourceKind} IN ('app','agent','sms','expiry')`,
    ),
    check(
      "finance_context_revisions_actor_check",
      sql`${table.actorType} IN ('user','agent','system') AND char_length(${table.actorId}) BETWEEN 1 AND 240`,
    ),
    check(
      "finance_context_revisions_request_check",
      sql`char_length(${table.requestId}) BETWEEN 1 AND 240`,
    ),
    check(
      "finance_context_revisions_operation_check",
      sql`(${table.sourceKind}='expiry')=(${table.operationId} IS NULL)`,
    ),
    check(
      "finance_context_revisions_provenance_check",
      sql`(${table.sourceKind} IN ('app','sms') AND ${table.actorType}='user') OR (${table.sourceKind}='agent' AND ${table.actorType}='agent') OR (${table.sourceKind}='expiry' AND ${table.actorType}='system' AND ${table.actorId}='finance-context-expiry')`,
    ),
  ],
);

/** One explicit human-created purpose question; answering never settles its financial case. */
export const financeContextualQuestions = pgTable(
  "finance_contextual_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subtype: text("subtype").$type<"manual_transaction_purpose_v1">().notNull(),
    reviewCaseId: uuid("review_case_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    accountId: uuid("account_id").notNull(),
    workRevision: bigint("work_revision", { mode: "bigint" }).notNull().default(sql`1`),
    actionRevision: bigint("action_revision", { mode: "bigint" }).notNull().default(sql`1`),
    accountRevision: bigint("account_revision", { mode: "bigint" }).notNull(),
    transactionRevision: bigint("transaction_revision", { mode: "bigint" }).notNull(),
    reviewRevision: bigint("review_revision", { mode: "bigint" }).notNull(),
    dependencyAdapterVersion: integer("dependency_adapter_version").notNull().default(1),
    state: text("state").$type<"open" | "answered" | "invalidated">().notNull().default("open"),
    prompt: text("prompt").notNull(),
    disclosure: text("disclosure").$type<"minimal">().notNull().default("minimal"),
    merchant: text("merchant").notNull(),
    transactionDate: text("transaction_date").notNull(),
    amount: integer("amount_cents").notNull(),
    currencyCode: text("currency_code"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_contextual_questions_owner_unique").on(table.userId, table.id),
    uniqueIndex("finance_contextual_questions_case_unique").on(
      table.userId,
      table.reviewCaseId,
      table.subtype,
    ),
    uniqueIndex("finance_contextual_questions_transaction_unique").on(
      table.userId,
      table.transactionId,
      table.subtype,
    ),
    foreignKey({
      name: "finance_contextual_questions_case_fk",
      columns: [table.userId, table.reviewCaseId, table.transactionId],
      foreignColumns: [
        financeReviewCases.userId,
        financeReviewCases.id,
        financeReviewCases.transactionId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_contextual_questions_transaction_fk",
      columns: [table.userId, table.transactionId, table.accountId],
      foreignColumns: [
        financeTransactions.userId,
        financeTransactions.id,
        financeTransactions.accountId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_contextual_questions_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    check(
      "finance_contextual_questions_subtype_check",
      sql`${table.subtype} = 'manual_transaction_purpose_v1'`,
    ),
    check(
      "finance_contextual_questions_revisions_check",
      sql`${table.workRevision} > 0 AND ${table.actionRevision} > 0 AND ${table.accountRevision} > 0 AND ${table.transactionRevision} > 0 AND ${table.reviewRevision} > 0 AND ${table.dependencyAdapterVersion} = 1`,
    ),
    check(
      "finance_contextual_questions_state_check",
      sql`${table.state} IN ('open','answered','invalidated')`,
    ),
    check(
      "finance_contextual_questions_presentation_check",
      sql`char_length(${table.prompt}) BETWEEN 1 AND 1000 AND ${table.prompt}=btrim(${table.prompt}) AND ${table.disclosure}='minimal' AND char_length(${table.merchant}) BETWEEN 1 AND 1000 AND ${table.transactionDate} ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' AND (${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$')`,
    ),
  ],
);

export const financeContextualAnswers = pgTable(
  "finance_contextual_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    questionId: uuid("question_id").notNull(),
    operationId: uuid("operation_id").notNull(),
    answeredWorkRevision: bigint("answered_work_revision", { mode: "bigint" }).notNull(),
    answeredActionRevision: bigint("answered_action_revision", { mode: "bigint" }).notNull(),
    resultingWorkRevision: bigint("resulting_work_revision", { mode: "bigint" }).notNull(),
    text: text("text").notNull(),
    sourceKind: text("source_kind").$type<"app" | "agent" | "sms">().notNull(),
    sourceMessageId: text("source_message_id"),
    sourceReplyBindingId: uuid("source_reply_binding_id"),
    actorType: text("actor_type").$type<"user" | "agent">().notNull(),
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_contextual_answers_sms_binding_unique").on(
      table.userId,
      table.sourceReplyBindingId,
    ),
    uniqueIndex("finance_contextual_answers_operation_unique").on(table.userId, table.operationId),
    uniqueIndex("finance_contextual_answers_revision_unique").on(
      table.userId,
      table.questionId,
      table.answeredWorkRevision,
    ),
    foreignKey({
      name: "finance_contextual_answers_question_fk",
      columns: [table.userId, table.questionId],
      foreignColumns: [financeContextualQuestions.userId, financeContextualQuestions.id],
    }).onDelete("cascade"),
    check(
      "finance_contextual_answers_revisions_check",
      sql`${table.answeredWorkRevision} > 0 AND ${table.answeredActionRevision} > 0 AND ${table.resultingWorkRevision}::numeric = ${table.answeredWorkRevision}::numeric + 1`,
    ),
    check(
      "finance_contextual_answers_text_check",
      sql`char_length(${table.text}) BETWEEN 1 AND 10000 AND ${table.text}=btrim(${table.text})`,
    ),
    check(
      "finance_contextual_answers_provenance_check",
      sql`((((${table.sourceKind}='app' AND ${table.actorType}='user') OR (${table.sourceKind}='agent' AND ${table.actorType}='agent')) AND ${table.sourceMessageId} IS NULL AND ${table.sourceReplyBindingId} IS NULL) OR (${table.sourceKind}='sms' AND ${table.actorType}='user' AND ${table.actorId}=${table.userId}::text AND ${table.sourceMessageId} IS NOT NULL AND ${table.sourceMessageId} ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND ${table.sourceReplyBindingId} IS NOT NULL)) AND char_length(${table.actorId}) BETWEEN 1 AND 240 AND char_length(${table.requestId}) BETWEEN 1 AND 240`,
    ),
  ],
);

/** Owner conversation sequences are allocated under the canonical Finance owner lock. */
export const financeConversations = pgTable(
  "finance_conversations",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    nextSequence: bigint("next_sequence", { mode: "bigint" }).notNull().default(sql`0`),
  },
  (table) => [check("finance_conversations_sequence_check", sql`${table.nextSequence} >= 0`)],
);

/**
 * Frozen archive of Finance chat before the shared channel became its message store (0238).
 * Nothing writes it; the contract migration drops it once the release is past rollback.
 */
export const legacyFinanceConversationMessages = pgTable(
  "finance_conversation_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sequence: bigint("sequence", { mode: "bigint" }).notNull(),
    authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
    text: text("text").notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    recordRefs: jsonb("record_refs")
      .$type<FinanceConversationSendInput["recordRefs"]>()
      .notNull()
      .default([]),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull().default([]),
    runId: uuid("run_id"),
    sourceOperationId: uuid("source_operation_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_messages_owner_id_idx").on(table.userId, table.id),
    uniqueIndex("finance_conversation_messages_sequence_idx").on(table.userId, table.sequence),
    uniqueIndex("finance_conversation_messages_idempotency_idx").on(
      table.userId,
      table.authorKind,
      table.idempotencyKey,
    ),
    foreignKey({
      name: "finance_conversation_messages_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "finance_conversation_messages_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }),
    uniqueIndex("finance_conversation_messages_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    check(
      "finance_conversation_messages_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check("finance_conversation_messages_sequence_check", sql`${table.sequence} > 0`),
    check(
      "finance_conversation_messages_author_check",
      sql`${table.authorKind} IN ('user', 'agent')`,
    ),
    check(
      "finance_conversation_messages_text_check",
      sql`length(btrim(${table.text})) BETWEEN 1 AND 10000`,
    ),
  ],
);

/**
 * Finance-owned facts about each message in the shared Finance channel. The channel row holds the
 * message itself (body, author, record links, time); this side table holds what the channel cannot
 * represent: the owner's gapless sequence, Finance idempotency, every reply source, and the run,
 * operation and review-case links that effect receipts and evidence validate against.
 */
export const financeChatMessageFacts = pgTable(
  "finance_chat_message_facts",
  {
    userId: uuid("user_id").notNull(),
    workspace: text("workspace").$type<"finances">().notNull().default("finances"),
    id: uuid("id").notNull(),
    sequence: bigint("sequence", { mode: "bigint" }).notNull(),
    authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull().default([]),
    runId: uuid("run_id"),
    sourceOperationId: uuid("source_operation_id"),
    idempotencyKey: text("idempotency_key").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.id] }),
    foreignKey({
      name: "finance_chat_message_facts_channel_fk",
      columns: [table.userId, table.workspace, table.id],
      foreignColumns: [
        workspaceChatMessages.userId,
        workspaceChatMessages.workspace,
        workspaceChatMessages.id,
      ],
    }).onDelete("cascade"),
    uniqueIndex("finance_chat_message_facts_sequence_idx").on(table.userId, table.sequence),
    uniqueIndex("finance_chat_message_facts_idempotency_idx").on(
      table.userId,
      table.authorKind,
      table.idempotencyKey,
    ),
    uniqueIndex("finance_chat_message_facts_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    foreignKey({
      name: "finance_chat_message_facts_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    foreignKey({
      name: "finance_chat_message_facts_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }),
    check("finance_chat_message_facts_workspace_check", sql`${table.workspace} = 'finances'`),
    check(
      "finance_chat_message_facts_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check("finance_chat_message_facts_sequence_check", sql`${table.sequence} > 0`),
    check("finance_chat_message_facts_author_check", sql`${table.authorKind} IN ('user', 'agent')`),
  ],
);

export const financeConversationBatches = pgTable(
  "finance_conversation_batches",
  {
    runId: uuid("run_id").primaryKey(),
    userId: uuid("user_id").notNull(),
    automationScheduleId: uuid("automation_schedule_id"),
    authorizationConnectionId: uuid("authorization_connection_id"),
    cursorKey: text("cursor_key").notNull(),
    cutoffSequence: bigint("cutoff_sequence", { mode: "bigint" }).notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_batches_owner_run_idx").on(table.userId, table.runId),
    foreignKey({
      name: "finance_conversation_batches_run_fk",
      columns: [table.runId, table.userId],
      foreignColumns: [workspaceMaintenanceRuns.id, workspaceMaintenanceRuns.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_batches_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check("finance_conversation_batches_cutoff_check", sql`${table.cutoffSequence} >= 0`),
    check(
      "finance_conversation_batches_binding_check",
      sql`(${table.automationScheduleId} IS NULL) = (${table.authorizationConnectionId} IS NULL)`,
    ),
  ],
);

export const financeConversationBatchMessages = pgTable(
  "finance_conversation_batch_messages",
  {
    userId: uuid("user_id").notNull(),
    runId: uuid("run_id").notNull(),
    messageId: uuid("message_id").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.runId, table.messageId] }),
    uniqueIndex("finance_conversation_batch_messages_once_idx").on(table.userId, table.messageId),
    foreignKey({
      name: "finance_conversation_batch_messages_batch_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [financeConversationBatches.userId, financeConversationBatches.runId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_batch_messages_message_fk",
      columns: [table.userId, table.messageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    check(
      "finance_conversation_batch_messages_ack_check",
      sql`${table.acknowledgedAt} IS NULL OR (${table.deliveredAt} IS NOT NULL AND ${table.acknowledgedAt} >= ${table.deliveredAt})`,
    ),
  ],
);

/** Human rendered cursor is separate from host batch delivery and acknowledgment. */
export const financeConversationReadCursors = pgTable(
  "finance_conversation_read_cursors",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    readThroughSequence: bigint("read_through_sequence", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    check(
      "finance_conversation_read_cursors_sequence_check",
      sql`${table.readThroughSequence} >= 0`,
    ),
  ],
);

export const financeConversationCapabilities = pgTable(
  "finance_conversation_capabilities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    automationScheduleId: uuid("automation_schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    protocolVersion: text("protocol_version").notNull(),
    generation: bigint("generation", { mode: "bigint" }),
    nonceDigest: text("nonce_digest").notNull(),
    challengeText: text("challenge_text").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    response: text("response"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: "finance_conversation_capabilities_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    index("finance_conversation_capabilities_binding_idx").on(
      table.userId,
      table.automationScheduleId,
      table.authorizationConnectionId,
      table.protocolVersion,
    ),
    uniqueIndex("finance_conversation_capabilities_generation_idx")
      .on(
        table.userId,
        table.automationScheduleId,
        table.authorizationConnectionId,
        table.protocolVersion,
        table.generation,
      )
      .where(sql`${table.generation} IS NOT NULL`),
    check(
      "finance_conversation_capabilities_generation_check",
      sql`${table.generation} IS NULL OR ${table.generation}>0`,
    ),
    check(
      "finance_conversation_capabilities_proof_check",
      sql`(${table.acknowledgedAt} IS NULL OR ${table.fetchedAt} IS NOT NULL) AND (${table.respondedAt} IS NULL OR ${table.acknowledgedAt} IS NOT NULL) AND (${table.verifiedAt} IS NULL OR (${table.respondedAt} IS NOT NULL AND ${table.response} IS NOT NULL))`,
    ),
  ],
);

/** Causal effect evidence, committed by the existing mutation owner transaction. */
export const financeConversationEvidence = pgTable(
  "finance_conversation_evidence",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    runId: uuid("run_id").notNull(),
    caseId: uuid("case_id"),
    caseOwnerId: uuid("case_owner_id"),
    sourceContext: jsonb("source_context").$type<{ caseId: string | null }>().notNull(),
    actionKey: text("action_key").notNull(),
    sourceOperationId: uuid("source_operation_id"),
    sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull(),
    explanation: text("explanation").notNull(),
    effectRefs: jsonb("effect_refs").$type<Array<{ kind: string; id: string }>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_evidence_action_idx").on(table.userId, table.actionKey),
    uniqueIndex("finance_conversation_evidence_operation_idx").on(
      table.userId,
      table.sourceOperationId,
    ),
    foreignKey({
      name: "finance_conversation_evidence_batch_fk",
      columns: [table.userId, table.runId],
      foreignColumns: [financeConversationBatches.userId, financeConversationBatches.runId],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_evidence_case_fk",
      columns: [table.caseOwnerId, table.caseId],
      foreignColumns: [financeReviewCases.userId, financeReviewCases.id],
    }).onDelete("set null"),
    check(
      "finance_conversation_evidence_case_owner_check",
      sql`(${table.caseId} IS NULL AND ${table.caseOwnerId} IS NULL) OR (${table.caseId} IS NOT NULL AND ${table.caseOwnerId} IS NOT NULL AND ${table.caseOwnerId} = ${table.userId})`,
    ),
    check(
      "finance_conversation_evidence_explanation_check",
      sql`length(btrim(${table.explanation})) BETWEEN 1 AND 4000`,
    ),
  ],
);

/** Chat turns are independent of bookkeeping runs and cannot authorize financial effects. */
export const financeConversationTurns = pgTable(
  "finance_conversation_turns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    automationScheduleId: uuid("automation_schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    cutoffSequence: bigint("cutoff_sequence", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("finance_conversation_turns_owner_id_idx").on(table.userId, table.id),
    foreignKey({
      name: "finance_conversation_turns_schedule_fk",
      columns: [table.userId, table.automationScheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }),
    check("finance_conversation_turns_cutoff_check", sql`${table.cutoffSequence} > 0`),
  ],
);

export const financeConversationTurnMessages = pgTable(
  "finance_conversation_turn_messages",
  {
    userId: uuid("user_id").notNull(),
    turnId: uuid("turn_id").notNull(),
    messageId: uuid("message_id").notNull(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    replyMessageId: uuid("reply_message_id"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.turnId, table.messageId] }),
    uniqueIndex("finance_conversation_turn_messages_once_idx").on(table.userId, table.messageId),
    foreignKey({
      name: "finance_conversation_turn_messages_turn_fk",
      columns: [table.userId, table.turnId],
      foreignColumns: [financeConversationTurns.userId, financeConversationTurns.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_turn_messages_source_fk",
      columns: [table.userId, table.messageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "finance_conversation_turn_messages_reply_fk",
      columns: [table.userId, table.replyMessageId],
      foreignColumns: [financeChatMessageFacts.userId, financeChatMessageFacts.id],
    }).onDelete("cascade"),
    check(
      "finance_conversation_turn_messages_ack_check",
      sql`${table.acknowledgedAt} IS NULL OR ${table.deliveredAt} IS NOT NULL`,
    ),
    check(
      "finance_conversation_turn_messages_reply_check",
      sql`${table.replyMessageId} IS NULL OR ${table.deliveredAt} IS NOT NULL`,
    ),
  ],
);

/** Immutable code-controlled instruction delivery with separately reported host acknowledgement. */
export const financeHostInstructionReceipts = pgTable(
  "finance_host_instruction_receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scheduleId: uuid("schedule_id").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    actorId: uuid("actor_id").notNull(),
    operationId: uuid("operation_id").notNull(),
    scheduleVersion: integer("schedule_version").notNull(),
    instructionVersion: integer("instruction_version").notNull(),
    text: text("text").notNull(),
    servedAt: timestamp("served_at", { withTimezone: true }).notNull(),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("finance_host_instruction_receipts_operation_idx").on(
      table.userId,
      table.scheduleId,
      table.operationId,
    ),
    foreignKey({
      name: "finance_host_instruction_receipts_schedule_fk",
      columns: [table.userId, table.scheduleId],
      foreignColumns: [automationHostSchedules.userId, automationHostSchedules.id],
    }).onDelete("cascade"),
    check(
      "finance_host_instruction_receipts_versions_check",
      sql`${table.scheduleVersion} > 0 AND ${table.instructionVersion} > 0`,
    ),
    check(
      "finance_host_instruction_receipts_text_check",
      sql`length(${table.text}) BETWEEN 1 AND 20000`,
    ),
  ],
);

/**
 * Finance chat as Finance reads it: each shared-channel message joined to its Finance facts.
 * Content comes from the channel; sequence, idempotency and causal links from the facts.
 */
export const financeChatMessages = pgView("finance_chat_messages", {
  id: uuid("id").notNull(),
  userId: uuid("user_id").notNull(),
  sequence: bigint("sequence", { mode: "bigint" }).notNull(),
  authorKind: text("author_kind").$type<"user" | "agent">().notNull(),
  text: text("text").notNull(),
  caseId: uuid("case_id"),
  caseOwnerId: uuid("case_owner_id"),
  recordRefs: jsonb("record_refs").$type<FinanceConversationSendInput["recordRefs"]>().notNull(),
  sourceMessageIds: jsonb("source_message_ids").$type<string[]>().notNull(),
  runId: uuid("run_id"),
  sourceOperationId: uuid("source_operation_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  // Defined by migration 0238; drizzle-kit does not manage this view.
}).existing();

/**
 * Finance chat messages whose post must not wait on the shared channel, such as an approved
 * batch's result, written in the same transaction as the approval's terminal state. The id is
 * reserved up front; a drain posts each row to the channel in its own short transaction.
 */
export const financeChatDeferredPosts = pgTable(
  "finance_chat_deferred_posts",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: uuid("id").notNull(),
    authorKind: text("author_kind").$type<"agent">().notNull(),
    text: text("text").notNull(),
    recordRefs: jsonb("record_refs")
      .$type<FinanceConversationSendInput["recordRefs"]>()
      .notNull()
      .default([]),
    idempotencyKey: text("idempotency_key").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** SQLSTATE of the last failed post; never message content. */
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.id] }),
    uniqueIndex("finance_chat_deferred_posts_idempotency_idx").on(
      t.userId,
      t.authorKind,
      t.idempotencyKey,
    ),
    index("finance_chat_deferred_posts_due_idx").on(t.nextAttemptAt),
    check("finance_chat_deferred_posts_author_check", sql`${t.authorKind} = 'agent'`),
    check(
      "finance_chat_deferred_posts_text_check",
      sql`length(btrim(${t.text})) BETWEEN 1 AND 10000`,
    ),
    check("finance_chat_deferred_posts_attempts_check", sql`${t.attempts} >= 0`),
  ],
);

// The Finance mirror handles new inserts while one serialized scan drains old messages.
export const financeChannelCopyProgress = pgTable(
  "finance_channel_copy_progress",
  {
    singleton: boolean("singleton").primaryKey().default(true),
    lastId: uuid("last_id"),
    processed: bigint("processed", { mode: "bigint" }).notNull().default(sql`0`),
  },
  (t) => [check("finance_channel_copy_singleton", sql`${t.singleton}`)],
);

/**
 * Finance messages waiting for delivery to the shared Finance channel. A Finance write only
 * queues a row here, so channel contention never rolls back the Finance transaction (for
 * example an approval's terminal state). A drain copies each row in its own short transaction.
 */
export const financeChannelOutbox = pgTable(
  "finance_channel_outbox",
  {
    userId: uuid("user_id").notNull(),
    messageId: uuid("message_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    /** SQLSTATE of the last failed delivery; never message content. */
    lastErrorCode: text("last_error_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.messageId] }),
    foreignKey({
      name: "finance_channel_outbox_message_fk",
      columns: [t.userId, t.messageId],
      foreignColumns: [
        legacyFinanceConversationMessages.userId,
        legacyFinanceConversationMessages.id,
      ],
    }).onDelete("cascade"),
    index("finance_channel_outbox_due_idx").on(t.nextAttemptAt),
    check("finance_channel_outbox_attempts_check", sql`${t.attempts} >= 0`),
  ],
);
