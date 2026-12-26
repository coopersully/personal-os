import type {
  AccessScope,
  AccountSetupStatus,
  AccountSetupStep,
  AccountSetupWorkspace,
  ActorType,
  AppearanceKind,
  HomeLocation,
  Theme,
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
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { type EncryptedCredentials, timestamps, workspaceGrants } from "./columns.js";

export const waitlistEntries = pgTable(
  "waitlist_entries",
  {
    email: text("email").primaryKey(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    phone: text("phone").unique(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    intendedUse: text("intended_use").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("waitlist_phone_e164", sql`${table.phone} ~ '^[+][1-9][0-9]{1,14}$'`),
    check("waitlist_email_normalized", sql`${table.email} = lower(btrim(${table.email}))`),
  ],
);

export const waitlistEmailChallenges = pgTable(
  "waitlist_email_challenges",
  {
    tokenHash: text("token_hash").primaryKey(),
    email: text("email").notNull(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    intendedUse: text("intended_use").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("waitlist_email_challenges_expiry").on(table.expiresAt)],
);

export const users = pgTable("users", {
  workspaceGrants: workspaceGrants(),
  entitlementRevision: integer("entitlement_revision").notNull().default(1),
  accentColor: text("accent_color").notNull().default("#c7d23c"),
  theme: text("theme").$type<Theme>().notNull().default("system"),
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  // Transitional source for accounts created with migration 0222. Startup seals and clears it.
  verifiedPhone: text("verified_phone").unique(),
  encryptedVerifiedPhone: jsonb("encrypted_verified_phone").$type<EncryptedCredentials>(),
  verifiedPhoneFingerprint: text("verified_phone_fingerprint").unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  setupStatus: text("setup_status").$type<AccountSetupStatus>().notNull().default("dismissed"),
  setupCurrentStep: text("setup_current_step")
    .$type<AccountSetupStep>()
    .notNull()
    .default("welcome"),
  setupSelectedWorkspaces: jsonb("setup_selected_workspaces")
    .$type<AccountSetupWorkspace[]>()
    .notNull()
    .default(sql`'["calendar","tasks","mail","finances"]'::jsonb`),
  setupStartedAt: timestamp("setup_started_at", { withTimezone: true }),
  setupCompletedAt: timestamp("setup_completed_at", { withTimezone: true }),
  setupDismissedAt: timestamp("setup_dismissed_at", { withTimezone: true }),
  planningTimezone: text("planning_timezone").notNull().default("UTC"),
  homeLocation: jsonb("home_location").$type<HomeLocation>(),
  workdayStartMinute: integer("workday_start_minute")
    .notNull()
    .default(9 * 60),
  workdayEndMinute: integer("workday_end_minute")
    .notNull()
    .default(17 * 60),
  ...timestamps,
});

export const accountActionTokens = pgTable(
  "account_action_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<"email_verification" | "password_reset">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("account_action_tokens_token_hash_idx").on(table.tokenHash),
    index("account_action_tokens_user_purpose_idx").on(table.userId, table.purpose),
  ],
);

/** Account emails sent after the request that asked for them has been answered. */
export const accountEmails = pgTable(
  "account_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"password_reset" | "email_changed">().notNull(),
    address: text("address").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("account_emails_due_idx").on(table.nextAttemptAt),
    index("account_emails_user_idx").on(table.userId),
    check("account_emails_kind_check", sql`${table.kind} in ('password_reset', 'email_changed')`),
    check("account_emails_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull(),
    workspaceGrants: workspaceGrants(),
    email: text("email"),
    // Fixed at issuance: only an invitation emailed to an already-confirmed
    // waitlist address may verify that address at redemption.
    delivery: text("delivery").$type<"manual" | "waitlist_email">().notNull().default("manual"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redeemedAt: timestamp("redeemed_at", { withTimezone: true }),
    redeemedByUserId: uuid("redeemed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invitations_code_hash_idx").on(table.codeHash),
    index("invitations_created_by_user_idx").on(table.createdByUserId),
    index("invitations_redeemable_idx").on(table.redeemedAt, table.expiresAt),
    check("invitations_delivery_kind", sql`${table.delivery} in ('manual', 'waitlist_email')`),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_idx").on(table.tokenHash),
    index("sessions_user_idx").on(table.userId),
  ],
);

export const accessTokens = pgTable(
  "access_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorizationConnectionId: uuid("authorization_connection_id").notNull().defaultRandom(),
    name: text("name").notNull(),
    audience: text("audience"),
    clientId: text("client_id"),
    tokenHash: text("token_hash").notNull(),
    scopes: jsonb("scopes").$type<AccessScope[]>().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("access_tokens_token_hash_idx").on(table.tokenHash),
    index("access_tokens_user_idx").on(table.userId),
    uniqueIndex("access_tokens_owner_id_unique").on(table.userId, table.id),
  ],
);

/** Immutable successful canonical OAuth rotations; contains identities, never credentials. */
export const oauthAccessTokenRotations = pgTable(
  "oauth_access_token_rotations",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fromAccessTokenId: uuid("from_access_token_id").notNull(),
    toAccessTokenId: uuid("to_access_token_id").primaryKey(),
    clientId: text("client_id").notNull(),
    audience: text("audience").notNull(),
    authorizationConnectionId: uuid("authorization_connection_id").notNull(),
    predecessorScopes: jsonb("predecessor_scopes").$type<AccessScope[]>().notNull(),
    successorScopes: jsonb("successor_scopes").$type<AccessScope[]>().notNull(),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("oauth_rotation_predecessor_unique").on(table.fromAccessTokenId),
    index("oauth_rotation_owner_successor_idx").on(table.userId, table.toAccessTokenId),
    check(
      "oauth_rotation_distinct_actors",
      sql`${table.fromAccessTokenId} <> ${table.toAccessTokenId}`,
    ),
    // SQL migration makes both endpoint NO ACTION FKs DEFERRABLE INITIALLY DEFERRED
    // so owner cascade may remove tokens and evidence in either FK-trigger order.
    foreignKey({
      name: "oauth_rotation_predecessor_owner_fk",
      columns: [table.userId, table.fromAccessTokenId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
    foreignKey({
      name: "oauth_rotation_successor_owner_fk",
      columns: [table.userId, table.toAccessTokenId],
      foreignColumns: [accessTokens.userId, accessTokens.id],
    }),
  ],
);

export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: jsonb("redirect_uris").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const oauthAuthorizationCodes = pgTable(
  "oauth_authorization_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The connection its tokens belong to. Null only on codes written before this column. */
    authorizationConnectionId: uuid("authorization_connection_id"),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    codeChallenge: text("code_challenge").notNull(),
    codeHash: text("code_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    redirectUri: text("redirect_uri").notNull(),
    resource: text("resource").notNull(),
    scopes: jsonb("scopes").$type<AccessScope[]>().notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("oauth_authorization_codes_hash_idx").on(table.codeHash)],
);

export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accessTokenId: uuid("access_token_id")
      .notNull()
      .references(() => accessTokens.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    replacedAt: timestamp("replaced_at", { withTimezone: true }),
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("oauth_refresh_tokens_hash_idx").on(table.tokenHash),
    // Every agent request asks whether its access token can still be renewed.
    index("oauth_refresh_tokens_access_token_idx").on(table.accessTokenId),
  ],
);

/** Account-wide review bypass; domains must still be registered by the execution-policy seam. */
export const executionPolicySettings = pgTable(
  "execution_policy_settings",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    reviewBypassEnabled: boolean("review_bypass_enabled").notNull().default(false),
    version: integer("version").notNull().default(1),
    ...timestamps,
  },
  (table) => [check("execution_policy_settings_version_check", sql`${table.version} > 0`)],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    actorId: text("actor_id"),
    requestId: text("request_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_events_user_time_idx").on(table.userId, table.createdAt),
    index("audit_events_entity_idx").on(table.entityType, table.entityId),
  ],
);

/**
 * The icon, color and short description a person gives one of their records. It lives beside the
 * record so a provider calendar or bank account is never changed. `record_id` names a row in the
 * table for its kind, so there is no foreign key: the API checks ownership before every write, and
 * a row left by a deleted record is never shown.
 */
export const recordAppearances = pgTable(
  "record_appearances",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AppearanceKind>().notNull(),
    recordId: uuid("record_id").notNull(),
    icon: text("icon"),
    color: text("color"),
    description: text("description"),
    ...timestamps,
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.kind, table.recordId] }),
    check(
      "record_appearances_kind_check",
      sql`${table.kind} IN ('task_list', 'task_project', 'goal', 'habit', 'ritual', 'calendar', 'finance_category', 'budget_bucket', 'finance_goal', 'finance_account', 'mail_list')`,
    ),
    check("record_appearances_icon_check", sql`${table.icon} ~ '^[a-zA-Z]{1,40}$'`),
    check("record_appearances_color_check", sql`${table.color} ~ '^#[0-9a-f]{6}$'`),
    check(
      "record_appearances_description_check",
      sql`length(${table.description}) BETWEEN 1 AND 500`,
    ),
  ],
);
