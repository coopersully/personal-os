import type {
  ActorType,
  CloudAgentAccess,
  CloudChangeStatus,
  CloudDetail,
  CloudPart,
  CloudProvider,
  CloudQuestionKind,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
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
import { type EncryptedCredentials, timestamps } from "./columns.js";
import { computers } from "./computers.js";

/** Somewhere a person keeps files: how full it is now, and how nohmi reads it. */
export const cloudStorageAccounts = pgTable(
  "cloud_storage_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").$type<CloudProvider>().notNull(),
    /** iCloud gives no identity, so each person has one, named `icloud`. */
    providerAccountId: text("provider_account_id").notNull(),
    label: text("label"),
    /** Null for iCloud, which a Mac reads with nothing to sign in to. */
    encryptedCredentials: jsonb("encrypted_credentials").$type<EncryptedCredentials>(),
    detail: text("detail").$type<CloudDetail>().notNull().default("totals"),
    /** The furthest an agent's access can go before the person has to sign in again. */
    grantedAccess: text("granted_access").$type<CloudAgentAccess>().notNull().default("off"),
    agentAccess: text("agent_access").$type<CloudAgentAccess>().notNull().default("off"),
    totalBytes: bigint("total_bytes", { mode: "number" }),
    totalIsGuess: boolean("total_is_guess").notNull().default(false),
    usedBytes: bigint("used_bytes", { mode: "number" }),
    parts: jsonb("parts").$type<CloudPart[]>().notNull().default([]),
    readAt: timestamp("read_at", { withTimezone: true }),
    readBy: text("read_by"),
    problem: text("problem").$type<"reconnect" | "unreachable">(),
    failures: integer("failures").notNull().default(0),
    /** Also the claim on a reading in progress: whoever moves it forward does the work. */
    nextReadAt: timestamp("next_read_at", { withTimezone: true }).notNull().defaultNow(),
    /** Where the listing of file names got to. */
    filesCursor: text("files_cursor"),
    /** When the full listing in progress began. Files not seen since then are gone. */
    filesStartedAt: timestamp("files_started_at", { withTimezone: true }),
    filesReadAt: timestamp("files_read_at", { withTimezone: true }),
    /** iCloud only: the Mac whose file ids these are. Another one starts the names over. */
    filesComputerId: uuid("files_computer_id").references(() => computers.id, {
      onDelete: "set null",
    }),
    /** When that Mac last said it can still look after them. Another may once this is days ago. */
    filesHeldAt: timestamp("files_held_at", { withTimezone: true }),
    /** macOS doesn't let that Mac open iCloud Drive. */
    filesBlocked: boolean("files_blocked").notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("cloud_storage_accounts_remote_idx").on(
      table.userId,
      table.provider,
      table.providerAccountId,
    ),
    index("cloud_storage_accounts_due_idx").on(table.nextReadAt),
    check(
      "cloud_storage_accounts_provider_check",
      sql`${table.provider} in ('icloud', 'google', 'dropbox')`,
    ),
    check(
      "cloud_storage_accounts_credentials_check",
      sql`(${table.provider} = 'icloud') = (${table.encryptedCredentials} is null)`,
    ),
    check(
      "cloud_storage_accounts_access_check",
      sql`${table.agentAccess} in ('off', 'read', 'change') and ${table.grantedAccess} in ('off', 'read', 'change')`,
    ),
    check("cloud_storage_accounts_failures_check", sql`${table.failures} >= 0`),
  ],
);

/** How full an account was at the end of each day. */
export const cloudStorageReadings = pgTable(
  "cloud_storage_readings",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    usedBytes: bigint("used_bytes", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.day] }),
    check("cloud_storage_readings_used_check", sql`${table.usedBytes} >= 0`),
  ],
);

/** The person's last answer to each question about an account, so nohmi does not ask again. */
export const cloudStorageAnswers = pgTable(
  "cloud_storage_answers",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    kind: text("kind").$type<CloudQuestionKind>().notNull(),
    /** What it cost when they answered. A new price is a new question. */
    costCents: integer("cost_cents"),
    /** Null keeps the answer for good. */
    until: timestamp("until", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.kind] }),
    check("cloud_storage_answers_kind_check", sql`${table.kind} in ('empty_trash', 'stop_paying')`),
  ],
);

/** Names, sizes and dates of files, for accounts whose owner chose that. Never their contents. */
export const cloudStorageFiles = pgTable(
  "cloud_storage_files",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    remoteId: text("remote_id").notNull(),
    name: text("name").notNull(),
    isFolder: boolean("is_folder").notNull().default(false),
    /** The folder's address where the provider has them, as in `/Taxes/2026`. */
    folder: text("folder"),
    /** The folder's own id where the provider uses those instead. */
    parentId: text("parent_id"),
    size: bigint("size", { mode: "number" }).notNull(),
    modifiedAt: timestamp("modified_at", { withTimezone: true }).notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    revision: text("revision"),
    seenAt: timestamp("seen_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.remoteId] }),
    index("cloud_storage_files_size_idx").on(table.accountId, table.size),
    index("cloud_storage_files_folder_idx").on(table.accountId, table.folder),
    index("cloud_storage_files_modified_idx").on(table.accountId, table.modifiedAt),
  ],
);

/** Every file moved, renamed or put in the trash through nohmi, kept so it can be undone. */
export const cloudStorageChanges = pgTable(
  "cloud_storage_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => cloudStorageAccounts.id, { onDelete: "cascade" }),
    /** Files changed by one request. They are undone together. */
    batchId: uuid("batch_id").notNull(),
    position: integer("position").notNull(),
    kind: text("kind").$type<"move" | "trash">().notNull(),
    remoteId: text("remote_id").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    fromPath: text("from_path").notNull(),
    /** Null for the trash. The provider can change a taken name, so this is where it ended up. */
    toPath: text("to_path"),
    revision: text("revision").notNull(),
    status: text("status").$type<CloudChangeStatus>().notNull(),
    problem: text("problem"),
    reason: text("reason").notNull(),
    /** The app that asked, as it was called then. Null when the person did. */
    askedBy: text("asked_by"),
    actorId: text("actor_id").notNull(),
    actorType: text("actor_type").$type<ActorType>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it was last sent to the provider, so two passes never send it at once. */
    triedAt: timestamp("tried_at", { withTimezone: true }),
    /** When it ended. While it waits, when the person said yes or asked to undo it. */
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("cloud_storage_changes_batch_idx").on(table.batchId, table.position),
    index("cloud_storage_changes_account_idx").on(table.accountId, table.createdAt),
    index("cloud_storage_changes_waiting_idx")
      .on(table.createdAt)
      .where(sql`${table.status} in ('waiting', 'undoing')`),
    check(
      "cloud_storage_changes_kind_check",
      sql`${table.kind} in ('move', 'trash') and (${table.kind} = 'move') = (${table.toPath} is not null)`,
    ),
    check(
      "cloud_storage_changes_status_check",
      sql`${table.status} in ('asked', 'waiting', 'done', 'failed', 'declined', 'undoing', 'undone')`,
    ),
  ],
);
