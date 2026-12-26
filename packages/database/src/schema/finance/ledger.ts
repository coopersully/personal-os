import type {
  ActorType,
  ConnectorFailureCategory,
  ConnectorSyncRecovery,
  FinanceAccountRole,
  FinanceInstitutionBranding,
  FinanceProvider,
  TransactionDirection,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  pgView,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "../accounts.js";
import { type EncryptedCredentials, timestamps } from "../columns.js";

export const financeProviderItems = pgTable(
  "finance_provider_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"plaid">().notNull(),
    providerItemId: text("provider_item_id"),
    institutionId: text("institution_id"),
    institutionBranding: jsonb("institution_branding").$type<FinanceInstitutionBranding>(),
    brandingNextRefreshAt: timestamp("branding_next_refresh_at", { withTimezone: true }),
    brandingFailureCode: text("branding_failure_code"),
    legacyGroupingKey: text("legacy_grouping_key"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    syncCursor: text("sync_cursor"),
    syncState: text("sync_state")
      .$type<"current" | "stale" | "retrying" | "blocked">()
      .notNull()
      .default("stale"),
    syncClaimId: uuid("sync_claim_id"),
    syncClaimOwner: text("sync_claim_owner"),
    syncClaimGeneration: integer("sync_claim_generation"),
    syncClaimStartedAt: timestamp("sync_claim_started_at", { withTimezone: true }),
    syncClaimExpiresAt: timestamp("sync_claim_expires_at", { withTimezone: true }),
    lastSyncAttemptAt: timestamp("last_sync_attempt_at", { withTimezone: true }),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }),
    /**
     * Latest database time a webhook or app open asked for a sync. A success whose claim started
     * before this request leaves the Item due again instead of waiting the full poll interval.
     */
    syncRequestedAt: timestamp("sync_requested_at", { withTimezone: true }),
    /** The webhook URL Plaid last confirmed for this Item; null until registered by a sync. */
    webhookUrl: text("webhook_url"),
    syncError: text("sync_error"),
    syncErrorCode: text("sync_error_code"),
    syncErrorCategory: text("sync_error_category").$type<ConnectorFailureCategory>(),
    syncRecovery: text("sync_recovery").$type<ConnectorSyncRecovery>(),
    syncFailureCount: integer("sync_failure_count").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_provider_items_user_idx").on(table.userId),
    index("finance_provider_items_provider_item_idx")
      .on(table.provider, table.providerItemId)
      .where(sql`${table.providerItemId} IS NOT NULL`),
    uniqueIndex("finance_provider_items_remote_identity_idx")
      .on(table.userId, table.provider, table.providerItemId)
      .where(sql`${table.providerItemId} IS NOT NULL`),
    uniqueIndex("finance_provider_items_legacy_identity_idx")
      .on(table.userId, table.provider, table.legacyGroupingKey)
      .where(sql`${table.legacyGroupingKey} IS NOT NULL`),
    index("finance_provider_items_sync_due_idx")
      .on(table.nextSyncAt, table.updatedAt)
      .where(sql`${table.nextSyncAt} IS NOT NULL`),
    index("finance_provider_items_sync_claim_recovery_idx")
      .on(table.syncClaimExpiresAt)
      .where(sql`${table.syncClaimId} IS NOT NULL`),
    check("finance_provider_items_provider_check", sql`${table.provider} = 'plaid'`),
    check(
      "finance_provider_items_identity_check",
      sql`${table.providerItemId} IS NOT NULL OR ${table.legacyGroupingKey} IS NOT NULL`,
    ),
    check(
      "finance_provider_items_sync_state_check",
      sql`${table.syncState} IN ('current', 'stale', 'retrying', 'blocked')`,
    ),
    check(
      "finance_provider_items_sync_claim_check",
      sql`num_nonnulls(${table.syncClaimId}, ${table.syncClaimOwner}, ${table.syncClaimGeneration}, ${table.syncClaimStartedAt}, ${table.syncClaimExpiresAt}) IN (0, 5)`,
    ),
    check(
      "finance_provider_items_sync_claim_generation_check",
      sql`${table.syncClaimGeneration} IS NULL OR ${table.syncClaimGeneration} >= 0`,
    ),
    check("finance_provider_items_sync_failure_count_check", sql`${table.syncFailureCount} >= 0`),
    check(
      "finance_provider_items_sync_failure_check",
      sql`(
        (${table.syncState} IN ('current', 'stale') AND ${table.syncFailureCount} = 0 AND ${table.syncError} IS NULL AND ${table.syncErrorCode} IS NULL AND ${table.syncErrorCategory} IS NULL AND ${table.syncRecovery} IS NULL)
        OR
        (${table.syncState} = 'retrying' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IS NOT NULL AND ${table.syncRecovery} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} = 'automatic')
        OR
        (${table.syncState} = 'blocked' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IS NOT NULL AND ${table.syncRecovery} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} IN ('operator', 'reconnect'))
      )`,
    ),
  ],
);

/** @deprecated Migration-only source retained for historical rows after the 0083 cutover. */
export const financeAutomationSettings = pgTable("finance_automation_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  reviewBypassEnabled: boolean("review_bypass_enabled").notNull().default(false),
  ...timestamps,
});

export const financeAccounts = pgTable(
  "finance_accounts",
  {
    contextualRevision: bigint("contextual_revision", { mode: "bigint" }).notNull().default(sql`1`),
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<FinanceProvider>().notNull(),
    institution: text("institution").notNull(),
    name: text("name").notNull(),
    userAlias: text("user_alias"),
    kind: text("kind").$type<"cash" | "investment" | "debt" | "other">().notNull().default("cash"),
    kindSource: text("kind_source")
      .$type<"provider" | "user" | "default">()
      .notNull()
      .default("default"),
    providerType: text("provider_type").$type<
      "depository" | "investment" | "brokerage" | "credit" | "loan" | "other"
    >(),
    providerSubtype: text("provider_subtype"),
    /** What the person said this account is; null while nohmi still infers it from the provider. */
    confirmedRole: text("confirmed_role").$type<FinanceAccountRole>(),
    /** The account a vault or bucket lives inside; its balance is counted once, as part of it. */
    parentAccountId: uuid("parent_account_id").references((): AnyPgColumn => financeAccounts.id, {
      onDelete: "set null",
    }),
    /** A card's one purpose. Charges keep their own category; one that doesn't fit is asked about. */
    purposeCategoryId: uuid("purpose_category_id").references(
      (): AnyPgColumn => financeCategories.id,
      { onDelete: "set null" },
    ),
    notes: text("notes"),
    includeInPlanning: boolean("include_in_planning").notNull().default(true),
    ownershipType: text("ownership_type")
      .$type<"individual" | "joint" | "unknown">()
      .notNull()
      .default("unknown"),
    ownershipShareBps: integer("ownership_share_bps"),
    balance: integer("balance_cents"),
    currencyCode: text("currency_code"),
    status: text("status")
      .$type<"connected" | "needs_reauth" | "manual">()
      .notNull()
      .default("manual"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>(),
    providerInstitutionId: text("provider_institution_id"),
    providerAccountMask: text("provider_account_mask"),
    providerPersistentAccountId: text("provider_persistent_account_id"),
    providerAccountName: text("provider_account_name"),
    providerAccountId: text("provider_account_id"),
    providerItemId: text("provider_item_id"),
    providerItemRecordId: uuid("provider_item_record_id").references(
      () => financeProviderItems.id,
      {
        onDelete: "set null",
      },
    ),
    syncCursor: text("sync_cursor"),
    syncState: text("sync_state")
      .$type<"current" | "stale" | "retrying" | "blocked">()
      .notNull()
      .default("stale"),
    syncClaimId: uuid("sync_claim_id"),
    syncClaimExpiresAt: timestamp("sync_claim_expires_at", { withTimezone: true }),
    lastSyncAttemptAt: timestamp("last_sync_attempt_at", { withTimezone: true }),
    nextSyncAt: timestamp("next_sync_at", { withTimezone: true }),
    syncError: text("sync_error"),
    syncErrorCode: text("sync_error_code"),
    syncErrorCategory: text("sync_error_category").$type<ConnectorFailureCategory>(),
    syncRecovery: text("sync_recovery").$type<ConnectorSyncRecovery>(),
    syncFailureCount: integer("sync_failure_count").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_accounts_contextual_owner_unique").on(table.userId, table.id),
    check("finance_accounts_contextual_revision_check", sql`${table.contextualRevision} > 0`),
    index("finance_accounts_user_idx").on(table.userId),
    index("finance_accounts_provider_item_record_id_idx").on(table.providerItemRecordId),
    index("finance_accounts_sync_claim_idx")
      .on(table.syncClaimExpiresAt)
      .where(sql`${table.syncClaimId} IS NOT NULL`),
    index("finance_accounts_sync_due_idx")
      .on(table.nextSyncAt, table.updatedAt)
      .where(sql`${table.provider} = 'plaid' AND ${table.nextSyncAt} IS NOT NULL`),
    index("finance_accounts_sync_initialization_idx")
      .on(table.id)
      .where(sql`(
        (${table.provider} = 'manual' AND ${table.syncState} = 'stale' AND ${table.nextSyncAt} IS NULL)
        OR
        (${table.provider} = 'plaid' AND ${table.status} = 'connected' AND ${table.syncState} = 'stale' AND ${table.nextSyncAt} IS NULL)
      )`),
    uniqueIndex("finance_accounts_provider_idx").on(
      table.userId,
      table.provider,
      table.providerAccountId,
    ),
    check(
      "finance_accounts_sync_state_check",
      sql`${table.syncState} IN ('current', 'stale', 'retrying', 'blocked')`,
    ),
    check(
      "finance_accounts_currency_code_check",
      sql`${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$'`,
    ),
    index("finance_accounts_parent_account_id_idx")
      .on(table.parentAccountId)
      .where(sql`${table.parentAccountId} IS NOT NULL`),
    check(
      "finance_accounts_confirmed_role_check",
      sql`${table.confirmedRole} IS NULL OR ${table.confirmedRole} IN ('checking', 'savings', 'credit_card', 'retirement', 'investment', 'loan', 'vault', 'other')`,
    ),
    check(
      "finance_accounts_parent_account_check",
      sql`${table.parentAccountId} IS NULL OR (${table.confirmedRole} = 'vault' AND ${table.parentAccountId} <> ${table.id})`,
    ),
    check(
      "finance_accounts_notes_check",
      sql`${table.notes} IS NULL OR char_length(${table.notes}) BETWEEN 1 AND 2000`,
    ),
    check(
      "finance_accounts_kind_source_check",
      sql`${table.kindSource} IN ('provider', 'user', 'default')`,
    ),
    check(
      "finance_accounts_provider_type_check",
      sql`${table.providerType} IS NULL OR ${table.providerType} IN ('depository', 'investment', 'brokerage', 'credit', 'loan', 'other')`,
    ),
    check(
      "finance_accounts_ownership_check",
      sql`(
        (${table.ownershipType} = 'individual' AND ${table.ownershipShareBps} IS NOT NULL AND ${table.ownershipShareBps} = 10000)
        OR (${table.ownershipType} = 'joint' AND ${table.ownershipShareBps} IS NOT NULL AND ${table.ownershipShareBps} BETWEEN 1 AND 10000)
        OR (${table.ownershipType} = 'unknown' AND ${table.ownershipShareBps} IS NULL)
      )`,
    ),
    check(
      "finance_accounts_sync_claim_check",
      sql`(${table.syncClaimId} IS NULL) = (${table.syncClaimExpiresAt} IS NULL)`,
    ),
    check("finance_accounts_sync_failure_count_check", sql`${table.syncFailureCount} >= 0`),
    check(
      "finance_accounts_sync_failure_check",
      sql`(
        (${table.syncState} IN ('current', 'stale') AND ${table.syncFailureCount} = 0 AND ${table.syncError} IS NULL AND ${table.syncErrorCode} IS NULL AND ${table.syncErrorCategory} IS NULL AND ${table.syncRecovery} IS NULL)
        OR
        (${table.syncState} = 'retrying' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} = 'automatic')
        OR
        (${table.syncState} = 'blocked' AND ${table.syncFailureCount} > 0 AND ${table.syncError} IS NOT NULL AND ${table.syncErrorCode} IS NOT NULL AND ${table.syncErrorCategory} IN ('authorization', 'configuration', 'invalid_response', 'not_found', 'rate_limited', 'rejected', 'temporary', 'transport', 'unknown') AND ${table.syncRecovery} IN ('operator', 'reconnect'))
      )`,
    ),
  ],
);

/** A fresh balance ends an omission. It does not certify the omitted ledger interval. */
export const financeAccountGaps = pgTable(
  "finance_account_gaps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").notNull(),
    accountId: uuid("account_id").notNull(),
    itemRecordId: uuid("item_record_id").notNull(),
    previousCursor: text("previous_cursor"),
    lastObservedAt: timestamp("last_observed_at", { withTimezone: true }),
    missingAt: timestamp("missing_at", { withTimezone: true }).notNull(),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "finance_account_gaps_owner_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    uniqueIndex("finance_account_gaps_open_idx")
      .on(table.userId, table.accountId)
      .where(sql`${table.restoredAt} IS NULL`),
  ],
);

export const financeCategories = pgTable(
  "finance_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    group: text("group").notNull(),
    color: text("color"),
    isSystem: boolean("is_system").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_categories_id_user_id_unique").on(table.id, table.userId),
    index("finance_categories_user_idx").on(table.userId),
    uniqueIndex("finance_categories_user_slug_idx").on(table.userId, table.slug),
  ],
);

export const financeMerchants = pgTable(
  "finance_merchants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    behavior: text("behavior")
      .$type<"unknown" | "consistent" | "mixed">()
      .notNull()
      .default("unknown"),
    isUserConfirmed: boolean("is_user_confirmed").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index("finance_merchants_user_idx").on(table.userId),
    uniqueIndex("finance_merchants_user_normalized_idx").on(table.userId, table.normalizedName),
  ],
);

export const financeMerchantAliases = pgTable(
  "finance_merchant_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantId: uuid("merchant_id")
      .notNull()
      .references(() => financeMerchants.id, { onDelete: "cascade" }),
    rawName: text("raw_name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    confidence: integer("confidence_basis_points").notNull().default(10_000),
    source: text("source").$type<"agent" | "provider" | "user">().notNull(),
    ...timestamps,
  },
  (table) => [
    index("finance_merchant_aliases_merchant_idx").on(table.merchantId),
    uniqueIndex("finance_merchant_aliases_user_normalized_idx").on(
      table.userId,
      table.normalizedName,
    ),
  ],
);

export const financeTransactionColumns = () => ({
  contextualRevision: bigint("contextual_revision", { mode: "bigint" }).notNull().default(sql`1`),
  reimbursementRelationshipRevision: bigint("reimbursement_relationship_revision", {
    mode: "bigint",
  })
    .notNull()
    .default(sql`1`),
  reimbursementRelationshipState: jsonb("reimbursement_relationship_state")
    .$type<unknown[]>()
    .notNull()
    .default([]),
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: uuid("account_id")
    .notNull()
    .references(() => financeAccounts.id, { onDelete: "cascade" }),
  merchantId: uuid("merchant_id").references(() => financeMerchants.id, { onDelete: "set null" }),
  categoryId: uuid("category_id").references(() => financeCategories.id, {
    onDelete: "set null",
  }),
  providerTransactionId: text("provider_transaction_id"),
  pendingTransactionId: text("pending_transaction_id"),
  providerCategory: text("provider_category"),
  providerCategoryDetailed: text("provider_category_detailed"),
  providerCategoryConfidence: text("provider_category_confidence"),
  providerDirection: text("provider_direction").$type<"expense" | "income">(),
  merchant: text("merchant").notNull(),
  amount: integer("amount_cents").notNull(),
  currencyCode: text("currency_code"),
  direction: text("direction").$type<TransactionDirection>().notNull(),
  transactionDate: text("transaction_date").notNull(),
  category: text("category"),
  categoryConfidence: integer("category_confidence_basis_points"),
  categorySource: text("category_source").$type<"agent" | "provider" | "rule" | "user">(),
  categoryRationale: text("category_rationale"),
  categoryDecidedAt: timestamp("category_decided_at", { withTimezone: true }),
  needsReview: boolean("needs_review").notNull().default(true),
  pending: boolean("pending").notNull().default(false),
  reconciliationStatus: text("reconciliation_status")
    .$type<"candidate" | "confirmed" | "matched" | "not_applicable">()
    .notNull()
    .default("not_applicable"),
  transferGroupId: uuid("transfer_group_id"),
  notes: text("notes"),
  ...timestamps,
});

export const financeTransactions = pgTable(
  "finance_transactions",
  {
    ...financeTransactionColumns(),
    // Removed provider evidence remains a stable parent for immutable match events.
    providerRemoval: jsonb("provider_removal").$type<
      | {
          removedAt: string;
          providerTransactionId: string;
          receipts: unknown[];
        }
      | {
          kind: "superseded_split_part";
          removedAt: string;
          parentId: string;
          relationshipId: string;
        }
    >(),
  },
  (table) => [
    uniqueIndex("finance_transactions_contextual_parent_unique").on(
      table.userId,
      table.id,
      table.accountId,
    ),
    check(
      "finance_transactions_reimbursement_relationship_revision_check",
      sql`${table.reimbursementRelationshipRevision} > 0`,
    ),
    check("finance_transactions_contextual_revision_check", sql`${table.contextualRevision} > 0`),
    uniqueIndex("finance_transactions_id_user_id_unique").on(table.id, table.userId),
    index("finance_transactions_user_date_idx").on(table.userId, table.transactionDate),
    index("finance_transactions_review_idx").on(table.userId, table.needsReview),
    index("finance_transactions_merchant_idx").on(table.userId, table.merchantId),
    index("finance_transactions_merchant_only_idx").on(table.merchantId),
    index("finance_transactions_category_idx").on(table.categoryId),
    index("finance_transactions_reconciliation_idx").on(table.userId, table.reconciliationStatus),
    uniqueIndex("finance_transactions_provider_idx").on(
      table.accountId,
      table.providerTransactionId,
    ),
    check(
      "finance_transactions_provider_direction_check",
      sql`${table.providerDirection} IS NULL OR ${table.providerDirection} IN ('expense', 'income')`,
    ),
    check(
      "finance_transactions_currency_code_check",
      sql`${table.currencyCode} IS NULL OR ${table.currencyCode} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

// A simple, automatically updatable PostgreSQL view. Existing rows and FKs stay in
// the base table. Only the bank removal writer needs the private tombstone payload.
export const financeActiveTransactions = pgView("finance_active_transactions").as((qb) =>
  qb.select().from(financeTransactions).where(sql`${financeTransactions.providerRemoval} is null`),
);

export const financeTransactionAllocations = pgTable(
  "finance_transaction_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => financeCategories.id, { onDelete: "restrict" }),
    amount: integer("amount_cents").notNull(),
    allocationOrder: integer("allocation_order").notNull(),
    treatment: text("treatment").$type<"personal" | "reimbursable">().notNull().default("personal"),
    rationale: text("rationale"),
    revision: integer("revision").notNull().default(1),
    state: text("state").$type<"active" | "invalidated">().notNull().default("active"),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("finance_transaction_allocations_transaction_idx").on(table.transactionId),
    check("finance_transaction_allocations_amount_check", sql`${table.amount} > 0`),
    check("finance_transaction_allocations_order_check", sql`${table.allocationOrder} >= 0`),
    check(
      "finance_transaction_allocations_treatment_check",
      sql`${table.treatment} IN ('personal', 'reimbursable')`,
    ),
    check(
      "finance_transaction_allocations_state_check",
      sql`${table.state} IN ('active', 'invalidated')`,
    ),
    index("finance_transaction_allocations_user_category_idx").on(table.userId, table.categoryId),
    uniqueIndex("finance_transaction_allocations_id_user_id_unique").on(table.id, table.userId),
    uniqueIndex("finance_transaction_allocations_transaction_order_idx")
      .on(table.transactionId, table.allocationOrder)
      .where(sql`${table.state} = 'active'`),
    foreignKey({
      columns: [table.transactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
      name: "finance_transaction_allocations_transaction_user_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.categoryId, table.userId],
      foreignColumns: [financeCategories.id, financeCategories.userId],
      name: "finance_transaction_allocations_category_user_fk",
    }).onDelete("restrict"),
  ],
);

/** Money owed for a reimbursable allocation; bank cash remains on its transaction. */
export const financeReimbursements = pgTable(
  "finance_reimbursements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    allocationId: uuid("allocation_id")
      .notNull()
      .references(() => financeTransactionAllocations.id, { onDelete: "restrict" }),
    expectedAmount: integer("expected_amount_cents").notNull(),
    receivedAmount: integer("received_amount_cents").notNull().default(0),
    payer: text("payer"),
    dueDate: text("due_date"),
    evidence: jsonb("evidence").notNull().default({}),
    rationale: text("rationale").notNull(),
    status: text("status")
      .$type<
        "expected" | "partially_received" | "received" | "overdue" | "cancelled" | "needs_input"
      >()
      .notNull()
      .default("expected"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledEvidence: jsonb("cancelled_evidence"),
    cancelledRationale: text("cancelled_rationale"),
    revision: integer("revision").notNull().default(1),
    ...timestamps,
  },
  (table) => [
    check("finance_reimbursements_expected_amount_check", sql`${table.expectedAmount} > 0`),
    check(
      "finance_reimbursements_received_amount_check",
      sql`${table.receivedAmount} >= 0 AND ${table.receivedAmount} <= ${table.expectedAmount}`,
    ),
    check(
      "finance_reimbursements_status_check",
      sql`${table.status} IN ('expected', 'partially_received', 'received', 'overdue', 'cancelled', 'needs_input')`,
    ),
    foreignKey({
      columns: [table.allocationId, table.userId],
      foreignColumns: [financeTransactionAllocations.id, financeTransactionAllocations.userId],
      name: "finance_reimbursements_allocation_user_fk",
    }).onDelete("restrict"),
    uniqueIndex("finance_reimbursements_id_user_id_unique").on(table.id, table.userId),
    index("finance_reimbursements_user_status_due_idx").on(
      table.userId,
      table.status,
      table.dueDate,
    ),
    index("finance_reimbursements_user_allocation_idx").on(table.userId, table.allocationId),
  ],
);

/** A credit may settle several reimbursements and a reimbursement may receive several credits. */
export const financeReimbursementMatches = pgTable(
  "finance_reimbursement_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reimbursementId: uuid("reimbursement_id")
      .notNull()
      .references(() => financeReimbursements.id, { onDelete: "cascade" }),
    creditTransactionId: uuid("credit_transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "restrict" }),
    amount: integer("amount_cents").notNull(),
    evidence: jsonb("evidence").notNull().default({}),
    rationale: text("rationale").notNull(),
    ...timestamps,
  },
  (table) => [
    check("finance_reimbursement_matches_amount_check", sql`${table.amount} > 0`),
    foreignKey({
      columns: [table.reimbursementId, table.userId],
      foreignColumns: [financeReimbursements.id, financeReimbursements.userId],
      name: "finance_reimbursement_matches_reimbursement_user_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.creditTransactionId, table.userId],
      foreignColumns: [financeTransactions.id, financeTransactions.userId],
      name: "finance_reimbursement_matches_credit_user_fk",
    }).onDelete("restrict"),
    uniqueIndex("finance_reimbursement_matches_reimbursement_credit_idx").on(
      table.reimbursementId,
      table.creditTransactionId,
    ),
    index("finance_reimbursement_matches_user_credit_idx").on(
      table.userId,
      table.creditTransactionId,
    ),
  ],
);

/** A real-world movement that can group transfers, refunds, reimbursements, and splits. */
export const financeEconomicEvents = pgTable(
  "finance_economic_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind")
      .$type<
        | "duplicate"
        | "income"
        | "other"
        | "purchase"
        | "refund"
        | "reimbursement"
        | "reversal"
        | "split"
        | "transfer"
      >()
      .notNull(),
    stableKey: text("stable_key").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("finance_economic_events_user_stable_key_idx").on(table.userId, table.stableKey),
    index("finance_economic_events_user_updated_idx").on(table.userId, table.updatedAt),
  ],
);

export const financeMembershipColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  economicEventId: uuid("economic_event_id")
    .notNull()
    .references(() => financeEconomicEvents.id, { onDelete: "cascade" }),
  transactionId: uuid("transaction_id")
    .notNull()
    .references(() => financeTransactions.id, { onDelete: "cascade" }),
  ...timestamps,
});

export const financeEventTransactions = pgTable(
  "finance_event_transactions",
  {
    ...financeMembershipColumns(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retirementReason: text("retirement_reason"),
  },
  (table) => [
    index("finance_event_transactions_transaction_lookup_idx").on(table.transactionId),
    index("finance_event_transactions_event_idx").on(table.economicEventId),
    uniqueIndex("finance_event_transactions_event_transaction_idx")
      .on(table.economicEventId, table.transactionId)
      .where(sql`${table.retiredAt} is null`),
    uniqueIndex("finance_event_transactions_transaction_idx")
      .on(table.transactionId)
      .where(sql`${table.retiredAt} is null`),
  ],
);

export const financeActiveEventTransactions = pgView("finance_active_event_transactions").as((qb) =>
  qb
    .select()
    .from(financeEventTransactions)
    .where(sql`${financeEventTransactions.retiredAt} is null`),
);

export const financeTransactionRevisions = pgTable(
  "finance_transaction_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => financeTransactions.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    changes: jsonb("changes").$type<Record<string, unknown>>().notNull(),
    provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_transaction_revisions_transaction_version_idx").on(
      table.transactionId,
      table.version,
    ),
    index("finance_transaction_revisions_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const financeRelationshipColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  economicEventId: uuid("economic_event_id")
    .notNull()
    .references(() => financeEconomicEvents.id, { onDelete: "cascade" }),
  relationship: text("relationship")
    .$type<"duplicate" | "refund" | "reimbursement" | "reversal" | "split" | "transfer">()
    .notNull(),
  transactionIds: jsonb("transaction_ids").$type<string[]>().notNull(),
  rationale: text("rationale").notNull(),
  provenance: jsonb("provenance").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const financeTransactionRelationships = pgTable(
  "finance_transaction_relationships",
  {
    ...financeRelationshipColumns(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retirementReason: text("retirement_reason"),
  },
  (table) => [index("finance_transaction_relationships_event_idx").on(table.economicEventId)],
);

export const financeActiveTransactionRelationships = pgView(
  "finance_active_transaction_relationships",
).as((qb) =>
  qb
    .select()
    .from(financeTransactionRelationships)
    .where(sql`${financeTransactionRelationships.retiredAt} is null`),
);

// Short-lived direct Link consent. The receipt shares this id but outlives
// the intent. Keep a consumed fingerprint across sign-out until token expiry.
export const financePlaidLinkIntents = pgTable(
  "finance_plaid_link_intents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    linkTokenDigest: text("link_token_digest").notNull(),
    encryptedLinkToken: jsonb("encrypted_link_token").$type<EncryptedCredentials>(),
    publicTokenDigest: text("public_token_digest"),
    duplicateAccounts: boolean("duplicate_accounts").notNull().default(false),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    retainedAt: timestamp("retained_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("finance_plaid_link_origin_idx").on(t.linkTokenDigest),
    uniqueIndex("finance_plaid_link_token_digest_idx").on(t.publicTokenDigest),
    index("finance_plaid_link_expires_idx").on(t.expiresAt),
    check(
      "finance_plaid_link_claim_shape",
      sql`
      (${t.encryptedLinkToken} is null) = (${t.claimedAt} is not null)
      and (${t.publicTokenDigest} is null) = (${t.claimedAt} is null)
      and (not ${t.duplicateAccounts} or ${t.failedAt} is not null)
      and (${t.retainedAt} is null or (${t.claimedAt} is not null and ${t.failedAt} is null))
      and (${t.failedAt} is null or ${t.claimedAt} is not null)
    `,
    ),
  ],
);

export const financeAccountConnections = pgTable(
  "finance_account_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    status: text("status")
      .$type<"connected" | "disconnected" | "failed" | "needs_reauth" | "pending">()
      .notNull()
      .default("pending"),
    accountIds: jsonb("account_ids").$type<string[]>().notNull().default([]),
    externalHandoffUrl: text("external_handoff_url"),
    encryptedHandoffState: jsonb("encrypted_handoff_state").$type<EncryptedCredentials>(),
    externalHandoffExpiresAt: timestamp("external_handoff_expires_at", { withTimezone: true }),
    lastError: jsonb("last_error").$type<Record<string, unknown>>(),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [index("finance_account_connections_user_status_idx").on(table.userId, table.status)],
);

export const financeCategoryRules = pgTable(
  "finance_category_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantNormalized: text("merchant_normalized").notNull(),
    category: text("category").notNull(),
    rationale: text("rationale"),
    evidence: jsonb("evidence").$type<Record<string, unknown>>().notNull().default({}),
    ...timestamps,
  },
  (table) => [
    index("finance_category_rules_user_idx").on(table.userId),
    uniqueIndex("finance_category_rules_merchant_idx").on(table.userId, table.merchantNormalized),
  ],
);

/**
 * The balance a bank reported for an account on each successful sync, written in the same
 * transaction that projects it. Snapshots let nohmi check that the transactions it holds explain
 * the bank's own balance, and later score forecasts against what the balance actually did.
 */
export const financeBalanceSnapshots = pgTable(
  "finance_balance_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
    /** The owner's planning day when the balance was observed; the last one each day closes it. */
    observedOn: date("observed_on", { mode: "string" }).notNull(),
    /** The bank's reported current balance in cents, unadjusted for ownership share. */
    balanceCents: bigint("balance_cents", { mode: "number" }),
    currencyCode: text("currency_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("finance_balance_snapshots_account_observed_idx").on(
      table.accountId,
      table.observedAt,
    ),
    index("finance_balance_snapshots_user_account_day_idx").on(
      table.userId,
      table.accountId,
      table.observedOn,
    ),
  ],
);

/** Explicit complete transaction intervals, supplied by a statement/import writer. */
export const financeCoverageColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  accountId: uuid("account_id").notNull(),
  fromDate: date("from_date").notNull(),
  throughDate: date("through_date").notNull(),
  timezone: text("timezone").notNull(),
  currencyCode: text("currency_code").notNull(),
  evidenceRef: text("evidence_ref").notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
});

export const financeTransactionCoverage = pgTable(
  "finance_transaction_coverage",
  {
    ...financeCoverageColumns(),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    invalidationReason: text("invalidation_reason"),
  },
  (table) => [
    foreignKey({
      name: "finance_transaction_coverage_account_fk",
      columns: [table.userId, table.accountId],
      foreignColumns: [financeAccounts.userId, financeAccounts.id],
    }).onDelete("cascade"),
    index("finance_transaction_coverage_owner_account_idx").on(table.userId, table.accountId),
    check(
      "finance_transaction_coverage_period_check",
      sql`${table.fromDate} <= ${table.throughDate}`,
    ),
    check("finance_transaction_coverage_currency_check", sql`${table.currencyCode} ~ '^[A-Z]{3}$'`),
    check(
      "finance_transaction_coverage_evidence_check",
      sql`length(trim(${table.evidenceRef})) > 0 AND length(trim(${table.timezone})) > 0`,
    ),
  ],
);

export const financeActiveTransactionCoverage = pgView("finance_active_transaction_coverage").as(
  (qb) =>
    qb
      .select()
      .from(financeTransactionCoverage)
      .where(sql`${financeTransactionCoverage.invalidatedAt} is null`),
);

/**
 * Durable "Repair account" work. The bank read runs in the background window by window; the
 * preview it leaves is applied only on request and only as additions and fill-ins.
 */
export const financeAccountRepairs = pgTable(
  "finance_account_repairs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => financeAccounts.id, { onDelete: "cascade" }),
    /**
     * The Plaid Item and account that supply this repair's evidence. A relink to another Item
     * ends the repair: evidence from two Items is never combined or applied across a relink.
     */
    providerItemRecordId: uuid("provider_item_record_id").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    status: text("status")
      .$type<import("@personal-os/domain").FinanceAccountRepairStatus>()
      .notNull()
      .default("queued"),
    historyStart: date("history_start", { mode: "string" }).notNull(),
    historyEnd: date("history_end", { mode: "string" }).notNull(),
    /** The next unread day; null once every window has been read. */
    nextWindowStart: date("next_window_start", { mode: "string" }),
    windowsRead: integer("windows_read").notNull().default(0),
    /** The window size that last read cleanly, so a dense account is not re-split every pass. */
    windowDays: integer("window_days").notNull().default(14),
    findings: jsonb("findings")
      .$type<import("@personal-os/domain").FinanceAccountRepairFindings>()
      .notNull(),
    revision: text("revision"),
    result: jsonb("result").$type<import("@personal-os/domain").FinanceAccountRepairResult>(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    claimId: uuid("claim_id"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    /** When this repair last called the bank; paces every repair on the same Plaid Item. */
    lastReadAt: timestamp("last_read_at", { withTimezone: true }),
    failureCode: text("failure_code"),
    failureMessage: text("failure_message"),
    requestedByActorType: text("requested_by_actor_type").$type<ActorType>().notNull(),
    requestedByActorId: text("requested_by_actor_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check(
      "finance_account_repairs_status_check",
      sql`${table.status} in ('queued', 'running', 'preview_ready', 'applied', 'failed')`,
    ),
    check(
      "finance_account_repairs_window_check",
      sql`${table.historyStart} <= ${table.historyEnd}`,
    ),
    uniqueIndex("finance_account_repairs_active_account_unique")
      .on(table.accountId)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("finance_account_repairs_due_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} in ('queued', 'running')`),
    index("finance_account_repairs_account_idx").on(table.userId, table.accountId, table.createdAt),
  ],
);
