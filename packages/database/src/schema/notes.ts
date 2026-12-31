import type {
  NoteBlock,
  NoteColor,
  NoteField,
  NoteKind,
  NoteProperties,
  NoteRecordKind,
  NoteView,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./accounts.js";
import { timestamps } from "./columns.js";

/**
 * Notes pages (docs/specs/notes-workspace.md). A page is one row with its blocks in order, so a
 * save is one write with one revision. Records are pointed at from `note_links`, never copied.
 */
export const notePages = pgTable(
  "note_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    kind: text("kind").$type<NoteKind>().notNull().default("page"),
    title: text("title").notNull().default(""),
    icon: text("icon"),
    color: text("color").$type<NoteColor>(),
    /** Agents never see this page: it is hidden itself, or a page above it is. */
    private: boolean("private").notNull().default(false),
    /** The person hid this page itself. Showing the page above does not show this one. */
    hidden: boolean("hidden").notNull().default(false),
    pinnedAt: timestamp("pinned_at", { withTimezone: true }),
    blocks: jsonb("blocks").$type<NoteBlock[]>().notNull().default([]),
    fields: jsonb("fields").$type<NoteField[]>().notNull().default([]),
    view: jsonb("view").$type<NoteView>(),
    /** The day a page is for. Its id is made from the person and the day, so there is only one. */
    day: date("day", { mode: "string" }),
    template: boolean("template").notNull().default(false),
    properties: jsonb("properties").$type<NoteProperties>().notNull().default({}),
    /** The blocks' words without their marks, for search and previews. */
    searchText: text("search_text").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    editedBy: text("edited_by").$type<"user" | "agent">().notNull().default("user"),
    trashedAt: timestamp("trashed_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index("note_pages_user_updated_idx").on(table.userId, table.updatedAt),
    index("note_pages_user_parent_idx").on(table.userId, table.parentId),
    unique("note_pages_user_day_unique").on(table.userId, table.day),
    unique("note_pages_user_id_unique").on(table.userId, table.id),
    foreignKey({
      name: "note_pages_parent_fk",
      columns: [table.userId, table.parentId],
      foreignColumns: [table.userId, table.id],
    }).onDelete("cascade"),
    check("note_pages_kind_check", sql`${table.kind} in ('page', 'collection')`),
    check("note_pages_edited_by_check", sql`${table.editedBy} in ('user', 'agent')`),
    check("note_pages_hidden_check", sql`${table.private} or not ${table.hidden}`),
    check("note_pages_revision_check", sql`${table.revision} > 0`),
    check("note_pages_not_own_parent_check", sql`${table.parentId} <> ${table.id}`),
    check(
      "note_pages_json_check",
      sql`jsonb_typeof(${table.blocks}) = 'array' and jsonb_typeof(${table.fields}) = 'array' and jsonb_typeof(${table.properties}) = 'object'`,
    ),
  ],
);

/** What each page points at: ids only. A record may be gone; reading it says so. */
export const noteLinks = pgTable(
  "note_links",
  {
    userId: uuid("user_id").notNull(),
    pageId: uuid("page_id").notNull(),
    targetKind: text("target_kind").$type<NoteRecordKind>().notNull(),
    targetId: uuid("target_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.pageId, table.targetKind, table.targetId] }),
    index("note_links_user_target_idx").on(table.userId, table.targetKind, table.targetId),
    foreignKey({
      name: "note_links_page_fk",
      columns: [table.userId, table.pageId],
      foreignColumns: [notePages.userId, notePages.id],
    }).onDelete("cascade"),
    check(
      "note_links_target_kind_check",
      sql`${table.targetKind} in ('page', 'task', 'project', 'goal', 'event', 'mail', 'account')`,
    ),
  ],
);

/** A page as it was before a change, for history and Undo. */
export const noteVersions = pgTable(
  "note_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull(),
    pageId: uuid("page_id").notNull(),
    revision: integer("revision").notNull(),
    title: text("title").notNull(),
    blocks: jsonb("blocks").$type<NoteBlock[]>().notNull(),
    editedBy: text("edited_by").$type<"user" | "agent">().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("note_versions_page_revision_unique").on(table.pageId, table.revision),
    foreignKey({
      name: "note_versions_page_fk",
      columns: [table.userId, table.pageId],
      foreignColumns: [notePages.userId, notePages.id],
    }).onDelete("cascade"),
    check("note_versions_edited_by_check", sql`${table.editedBy} in ('user', 'agent')`),
  ],
);
