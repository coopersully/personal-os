import type {
  ComputerAccessLevel,
  ComputerActionKind,
  ComputerActionStatus,
  ComputerCleanup,
  ComputerKind,
  ComputerPlatform,
  ComputerReading,
  ComputerStorage,
  ComputerWakeAddress,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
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

/**
 * A computer the person added. A small reporter on it calls out to nohmi with its own token, which
 * can do nothing but report. `wake` holds hardware addresses and never leaves the server except to
 * the computer that sends the wake-up.
 */
export const computers = pgTable(
  "computers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    platform: text("platform").$type<ComputerPlatform>().notNull(),
    kind: text("kind").$type<ComputerKind>().notNull(),
    /** It stays awake, so it can wake the others. */
    alwaysOn: boolean("always_on").notNull().default(false),
    tokenHash: text("token_hash").notNull().unique(),
    /** A fingerprint of its hardware, so setting it up again finds the same computer. */
    machineHash: text("machine_hash").notNull(),
    reporterVersion: text("reporter_version"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    reading: jsonb("reading").$type<ComputerReading>(),
    can: jsonb("can").$type<ComputerActionKind[]>().notNull().default([]),
    wake: jsonb("wake").$type<ComputerWakeAddress[]>().notNull().default([]),
    storage: jsonb("storage").$type<ComputerStorage>(),
    cleanup: jsonb("cleanup").$type<ComputerCleanup>(),
    /** When the first update still waiting was first reported. */
    updateSince: timestamp("update_since", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    unique("computers_user_machine_uq").on(table.userId, table.machineHash),
    check("computers_name_check", sql`length(${table.name}) BETWEEN 1 AND 40`),
    check("computers_platform_check", sql`${table.platform} IN ('macos', 'windows')`),
    check("computers_kind_check", sql`${table.kind} IN ('mini', 'laptop', 'desktop')`),
  ],
);

/** A code that adds one computer, once, for a short while. */
export const computerPairings = pgTable(
  "computer_pairings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("computer_pairings_user_idx").on(table.userId)],
);

/** The last storage reading of each day, which is where the forecast comes from. */
export const computerDays = pgTable(
  "computer_days",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    usedBytes: bigint("used_bytes", { mode: "number" }).notNull(),
    totalBytes: bigint("total_bytes", { mode: "number" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.computerId, table.day] }),
    check("computer_days_bytes_check", sql`${table.usedBytes} BETWEEN 0 AND ${table.totalBytes}`),
  ],
);

/** What one connected app may do on one computer. No row means it can't see it. */
export const computerAccess = pgTable(
  "computer_access",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    connectionId: uuid("connection_id").notNull(),
    level: text("level").$type<Exclude<ComputerAccessLevel, "off">>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.computerId, table.connectionId] }),
    index("computer_access_connection_idx").on(table.connectionId),
    check("computer_access_level_check", sql`${table.level} IN ('look', 'run')`),
  ],
);

/**
 * One thing done to a computer. `runner_id` is the computer that does it: another one for a
 * wake-up, itself for the rest. It counts as done only on the evidence of a later report.
 */
export const computerActions = pgTable(
  "computer_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    runnerId: uuid("runner_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<ComputerActionKind>().notNull(),
    status: text("status").$type<ComputerActionStatus>().notNull(),
    /** The app that asked. Null when the person did. */
    connectionId: uuid("connection_id"),
    askedBy: text("asked_by"),
    digest: text("digest"),
    label: text("label"),
    bytes: bigint("bytes", { mode: "number" }),
    reason: text("reason"),
    askedAt: timestamp("asked_at", { withTimezone: true }).notNull(),
    /** When the person said yes, or when it was asked if nobody had to. */
    allowedAt: timestamp("allowed_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("computer_actions_open_uq")
      .on(table.computerId, table.kind)
      .where(sql`${table.status} IN ('asked', 'waiting', 'running')`),
    index("computer_actions_computer_idx").on(table.computerId, table.askedAt),
    index("computer_actions_runner_idx").on(table.runnerId, table.status),
    check(
      "computer_actions_kind_check",
      sql`${table.kind} IN ('wake', 'restart_nohmi', 'restart', 'clear')`,
    ),
    check(
      "computer_actions_status_check",
      sql`${table.status} IN ('asked', 'waiting', 'running', 'done', 'failed', 'declined')`,
    ),
    check(
      "computer_actions_digest_check",
      sql`(${table.kind} = 'clear') = (${table.digest} IS NOT NULL)`,
    ),
    check(
      "computer_actions_finished_check",
      sql`(${table.status} IN ('done', 'failed', 'declined')) = (${table.finishedAt} IS NOT NULL)`,
    ),
  ],
);

/** A question about a computer the person has answered, so it isn't asked again. */
export const computerAnswers = pgTable(
  "computer_answers",
  {
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.computerId, table.questionId] })],
);

/** What a computer went through on its own: it was added, updated or started again. */
export const computerEvents = pgTable(
  "computer_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    computerId: uuid("computer_id")
      .notNull()
      .references(() => computers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"added" | "update" | "restart">().notNull(),
    detail: text("detail"),
    at: timestamp("at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("computer_events_computer_idx").on(table.computerId, table.at),
    check("computer_events_kind_check", sql`${table.kind} IN ('added', 'update', 'restart')`),
  ],
);
