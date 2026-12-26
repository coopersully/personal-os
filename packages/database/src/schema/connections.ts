import type {
  CalendarProvider,
  CloudReach,
  ConnectorSubscriptionKind,
  ConnectorSubscriptionStatus,
  ConnectorSyncTriggerReason,
  GoogleConnectionService,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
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
import { calendarAccounts, calendars } from "./calendar.js";
import { type EncryptedCredentials, timestamps } from "./columns.js";

export const oauthStates = pgTable(
  "oauth_states",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** `google_storage` returns to the Google callback, and links Cloud storage instead of Mail. */
    provider: text("provider")
      .$type<CalendarProvider | "x" | "dropbox" | "google_storage">()
      .notNull(),
    encryptedVerifier: jsonb("encrypted_verifier").$type<EncryptedCredentials>(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    status: text("status")
      .$type<
        | "pending"
        | "processing"
        | "connected"
        | "cancelled"
        | "expired"
        | "permission_incomplete"
        | "failed"
      >()
      .notNull()
      .default("pending"),
    outcomeCode: text("outcome_code"),
    connectedAccountId: uuid("connected_account_id"),
    redirectUri: text("redirect_uri"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    requestId: text("request_id"),
    targetAccountId: uuid("target_account_id"),
    /** A Cloud storage sign-in holds how far it should reach instead. */
    requestedServices:
      jsonb("requested_services").$type<(GoogleConnectionService | CloudReach)[]>(),
    returnPath: text("return_path"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_states_token_hash_idx").on(table.tokenHash),
    index("oauth_states_user_idx").on(table.userId),
    index("oauth_states_status_expiry_idx").on(table.status, table.expiresAt),
    index("oauth_states_expiry_idx").on(table.expiresAt),
    index("oauth_states_user_created_idx").on(table.userId, table.createdAt),
    check(
      "oauth_states_status_check",
      sql`${table.status} IN ('pending', 'processing', 'connected', 'cancelled', 'expired', 'permission_incomplete', 'failed')`,
    ),
    check(
      "oauth_states_lifecycle_check",
      sql`(
        (${table.status} = 'pending' AND ${table.consumedAt} IS NULL AND ${table.completedAt} IS NULL)
        OR (${table.status} = 'processing' AND ${table.consumedAt} IS NOT NULL AND ${table.completedAt} IS NULL)
        OR (${table.status} IN ('connected', 'cancelled', 'expired', 'permission_incomplete', 'failed') AND ${table.consumedAt} IS NOT NULL AND ${table.completedAt} IS NOT NULL)
      )`,
    ),
  ],
);

/**
 * Provider access still to be withdrawn after its account was deleted. It holds no owner, so nothing
 * here leads back to a person, and each row is deleted once the provider confirms or gives up on it.
 */
export const credentialRevocations = pgTable(
  "credential_revocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").$type<"dropbox" | "google" | "plaid" | "x">().notNull(),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("credential_revocations_due_idx").on(table.nextAttemptAt),
    check(
      "credential_revocations_provider_check",
      sql`${table.provider} in ('dropbox', 'google', 'plaid', 'x')`,
    ),
    check("credential_revocations_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const xBookmarkAccounts = pgTable(
  "x_bookmark_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerAccountId: text("provider_account_id").notNull(),
    username: text("username").notNull(),
    displayName: text("display_name"),
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>().notNull(),
    selectedFolderId: text("selected_folder_id"),
    selectedFolderName: text("selected_folder_name"),
    syncStatus: text("sync_status").$type<"idle" | "syncing" | "error">().notNull().default("idle"),
    syncError: text("sync_error"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("x_bookmark_accounts_user_idx").on(table.userId),
    uniqueIndex("x_bookmark_accounts_remote_idx").on(table.userId, table.providerAccountId),
  ],
);

export const xBookmarkFolders = pgTable(
  "x_bookmark_folders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => xBookmarkAccounts.id, { onDelete: "cascade" }),
    remoteFolderId: text("remote_folder_id").notNull(),
    name: text("name").notNull(),
    ...timestamps,
  },
  (table) => [
    index("x_bookmark_folders_account_idx").on(table.accountId),
    uniqueIndex("x_bookmark_folders_remote_idx").on(table.accountId, table.remoteFolderId),
  ],
);

export const xBookmarks = pgTable(
  "x_bookmarks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: uuid("account_id")
      .notNull()
      .references(() => xBookmarkAccounts.id, { onDelete: "cascade" }),
    folderId: uuid("folder_id").references(() => xBookmarkFolders.id, { onDelete: "set null" }),
    remotePostId: text("remote_post_id").notNull(),
    text: text("text").notNull(),
    authorId: text("author_id"),
    authorName: text("author_name"),
    authorUsername: text("author_username"),
    postUrl: text("post_url").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("x_bookmarks_user_synced_idx").on(table.userId, table.syncedAt),
    index("x_bookmarks_account_folder_idx").on(table.accountId, table.folderId),
    uniqueIndex("x_bookmarks_remote_idx").on(table.accountId, table.remotePostId),
  ],
);

export const pinterestConnections = pgTable(
  "pinterest_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    boardUrl: text("board_url"),
    backgroundColor: text("background_color").notNull().default("#ffffff"),
    backgroundMode: text("background_mode")
      .notNull()
      .default("white")
      .$type<"white" | "custom" | "matched" | "random">(),
    cornerRadius: integer("corner_radius").notNull().default(0),
    enabled: boolean("enabled").notNull().default(false),
    frameSpacing: integer("frame_spacing").notNull().default(16),
    layout: text("layout").notNull().default("grid").$type<"grid" | "stack">(),
    lastAppliedAt: timestamp("last_applied_at", { withTimezone: true }),
    mosaicFit: text("mosaic_fit").notNull().default("preserve").$type<"preserve" | "fill">(),
    paddingBottom: integer("padding_bottom").notNull().default(16),
    paddingEnd: integer("padding_end").notNull().default(16),
    paddingLinked: boolean("padding_linked").notNull().default(true),
    paddingStart: integer("padding_start").notNull().default(16),
    paddingTop: integer("padding_top").notNull().default(16),
    rotationDegrees: integer("rotation_degrees").notNull().default(0),
    tileSize: integer("tile_size").notNull().default(64),
    ...timestamps,
  },
  (table) => [uniqueIndex("pinterest_connections_user_idx").on(table.userId)],
);

export const connectorSubscriptions = pgTable(
  "connector_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"google" | "icloud" | "imap">().notNull(),
    kind: text("kind").$type<ConnectorSubscriptionKind>().notNull(),
    calendarId: uuid("calendar_id").references(() => calendars.id, { onDelete: "cascade" }),
    channelId: text("channel_id"),
    remoteResourceId: text("remote_resource_id"),
    remoteIdentityHash: text("remote_identity_hash"),
    remoteIdentityHashV2: text("remote_identity_hash_v2"),
    verificationTokenHash: text("verification_token_hash"),
    providerCursor: text("provider_cursor"),
    status: text("status").$type<ConnectorSubscriptionStatus>().notNull().default("pending"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    renewAfter: timestamp("renew_after", { withTimezone: true }),
    lastNotificationAt: timestamp("last_notification_at", { withTimezone: true }),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
    safeFailureCode: text("safe_failure_code"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    leaseClaimId: uuid("lease_claim_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("connector_subscriptions_identity_idx").on(
      table.accountId,
      table.kind,
      sql`COALESCE(${table.calendarId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
    ),
    uniqueIndex("connector_subscriptions_channel_idx").on(table.channelId),
    index("connector_subscriptions_due_idx").on(table.status, table.nextAttemptAt),
    check(
      "connector_subscriptions_provider_check",
      sql`${table.provider} IN ('google', 'icloud', 'imap')`,
    ),
    check(
      "connector_subscriptions_kind_check",
      sql`${table.kind} IN ('gmail_mailbox', 'google_calendar_list', 'google_calendar_events', 'icloud_mail_idle', 'imap_mail_idle')`,
    ),
    check(
      "connector_subscriptions_status_check",
      sql`${table.status} IN ('pending', 'active', 'renewing', 'expired', 'failed', 'stopped')`,
    ),
    check("connector_subscriptions_failure_count_check", sql`${table.failureCount} >= 0`),
    check(
      "connector_subscriptions_lease_check",
      sql`(${table.leaseClaimId} IS NULL) = (${table.leaseExpiresAt} IS NULL)`,
    ),
  ],
);

export const connectorSyncTriggers = pgTable(
  "connector_sync_triggers",
  {
    accountId: uuid("account_id")
      .primaryKey()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    reason: text("reason").$type<ConnectorSyncTriggerReason>().notNull(),
    firstTriggeredAt: timestamp("first_triggered_at", { withTimezone: true }).notNull(),
    lastTriggeredAt: timestamp("last_triggered_at", { withTimezone: true }).notNull(),
    notificationCount: integer("notification_count").notNull().default(1),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    claimId: uuid("claim_id"),
    claimExpiresAt: timestamp("claim_expires_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("connector_sync_triggers_due_idx").on(table.availableAt),
    check(
      "connector_sync_triggers_reason_check",
      sql`${table.reason} IN ('initial', 'notification', 'reconciliation', 'manual', 'retry', 'recovery')`,
    ),
    check(
      "connector_sync_triggers_count_check",
      sql`${table.notificationCount} BETWEEN 1 AND 1000000`,
    ),
    check(
      "connector_sync_triggers_time_check",
      sql`${table.firstTriggeredAt} <= ${table.lastTriggeredAt}`,
    ),
    check(
      "connector_sync_triggers_claim_check",
      sql`(${table.claimId} IS NULL) = (${table.claimExpiresAt} IS NULL)`,
    ),
  ],
);
