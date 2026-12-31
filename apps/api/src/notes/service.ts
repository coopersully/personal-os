import { createHash } from "node:crypto";
import {
  auditEvents,
  type Database,
  noteLinks,
  notePages,
  noteUpkeep,
  noteVersions,
} from "@personal-os/database";
import {
  applyNoteEdits,
  changeNoteView,
  type createNoteInputSchema,
  type editNoteInputSchema,
  htmlToBlocks,
  isNoteNameable,
  markdownToBlocks,
  type Note,
  type NoteAbout,
  type NoteBlock,
  type NoteConnections,
  type NoteDay,
  NoteEditError,
  type NoteField,
  type NoteList,
  type NotePlace,
  type NoteProperties,
  type NoteRecordKind,
  type NoteRecordRef,
  type NoteSummary,
  type NotesToday,
  type NoteValue,
  type NoteVersion,
  type NoteVersionPage,
  noteBlocksSchema,
  noteLinkPlaces,
  type noteListQuerySchema,
  noteMentionPlaces,
  noteRecordHref,
  noteRecords,
  noteSearchTerms,
  noteText,
  noteValueProblem,
  plainInline,
  sameBlocks,
  type saveNoteInputSchema,
  takeTitle,
  type updateNoteInputSchema,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { auditValues } from "../audit.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { dropUnused, filesOn, theseFiles } from "./files.js";
import { createNoteRecords, dayRecords, likePattern, visiblePages } from "./records.js";

type MutationContext = { principal: Principal; requestId: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Reader = Database | Transaction;
type Row = typeof notePages.$inferSelect;

/** What the Notes agent kept, to undo with, of pages that are gone for good. Their words go too. */
async function forget(tx: Transaction, userId: string, gone: readonly string[]) {
  const named = gone.map(
    (id) =>
      sql`(${noteUpkeep.change}::text like ${`%${id}%`} or ${noteUpkeep.before}->'pages' @> ${JSON.stringify([{ id }])}::jsonb)`,
  );
  const rows = await tx
    .select()
    .from(noteUpkeep)
    .where(and(eq(noteUpkeep.userId, userId), or(...named)));
  for (const { id, change, before } of rows) {
    const mine = eq(noteUpkeep.id, id);
    const about = JSON.stringify(change);
    if (gone.some((page) => about.includes(page))) await tx.delete(noteUpkeep).where(mine);
    else {
      const pages = (before.pages as { id: string }[]).filter((page) => !gone.includes(page.id));
      await tx
        .update(noteUpkeep)
        .set({ before: { ...before, pages } })
        .where(mine);
    }
  }
}

const hash = (words: string) => createHash("sha256").update(words).digest("hex");
/** The same on every device, so a day begun on two of them is one page. */
const dayPageId = (userId: string, day: string) => {
  const hex = hash(`nohmi:note-day:${userId}:${day}`);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
/** The pages of one person move one at a time, so two moves cannot close a loop together. */
export const lockNotes = (tx: Pick<Database, "execute">, userId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`notes:${userId}`}, 0))`);
const dayTitle = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

/** Someone who wrote a day's page this lately keeps one, so Today offers the next. */
const keepsDays = 14;
/** A version is kept at most this often while one writer is typing. */
const versionGapMs = 10 * 60_000;
const versionsKept = 50;
const previewLength = 160;
const previewBlocks = 10;
const notFound = () => new AppError("not_found", "The page was not found.");
const personOnly = (what: string) =>
  new AppError("forbidden", `Only the person can ${what}. Ask them to do it in nohmi.`);

const summaryColumns = {
  id: notePages.id,
  parentId: notePages.parentId,
  kind: notePages.kind,
  title: notePages.title,
  icon: notePages.icon,
  color: notePages.color,
  cover: notePages.cover,
  private: notePages.private,
  pinnedAt: notePages.pinnedAt,
  properties: notePages.properties,
  day: notePages.day,
  template: notePages.template,
  editedBy: notePages.editedBy,
  trashedAt: notePages.trashedAt,
  createdAt: notePages.createdAt,
  updatedAt: notePages.updatedAt,
  preview: sql<string>`left(${notePages.searchText}, ${sql.raw(String(previewLength))})`,
};
/** A page's own column inside a subquery, where a bare name would mean the inner page's. */
const outer = (column: "id" | "kind" | "user_id" | "parent_id" | "trashed_at") =>
  sql.raw(`"note_pages"."${column}"`);
/** Matches some words where no letter goes on before or after them. */
const wholeWords = (words: string) =>
  `(^|[^[:alnum:]])${words.replace(/[^\p{L}\p{N}\s]/gu, "\\$&")}([^[:alnum:]]|$)`;
/** Counts only what the caller could open, so a private page leaves no trace. */
const childCount = (principal: Principal) =>
  sql<number>`(select count(*)::int from ${notePages} c where c.user_id = ${outer("user_id")} and c.parent_id = ${outer("id")} and c.trashed_at is not distinct from ${outer("trashed_at")} and not c.template${principal.actorType === "user" ? sql`` : sql` and not c.private`})`;

/** The page inside that changed last, as JSON so the time keeps its zone. */
const newestInside = (principal: Principal) =>
  sql<
    NoteSummary["newest"]
  >`(select json_build_object('id', c.id, 'title', c.title, 'updatedAt', c.updated_at) from ${notePages} c where c.user_id = ${outer("user_id")} and c.parent_id = ${outer("id")} and c.trashed_at is null and c.kind = 'page' and not c.template and ${outer("kind")} = 'collection'${principal.actorType === "user" ? sql`` : sql` and not c.private`} order by c.updated_at desc, c.id limit 1)`;

type SummaryRow = Omit<Pick<Row, keyof NoteSummary & keyof Row>, never> & {
  preview: string;
  childCount: number;
};
const summary = (row: SummaryRow): NoteSummary => ({
  id: row.id,
  parentId: row.parentId,
  kind: row.kind,
  title: row.title,
  icon: row.icon,
  color: row.color,
  cover: row.cover,
  private: row.private,
  pinnedAt: row.pinnedAt?.toISOString() ?? null,
  preview: row.preview.replace(/\s+/g, " ").trim(),
  properties: row.properties,
  day: row.day,
  template: row.template,
  childCount: row.childCount,
  editedBy: row.editedBy,
  trashedAt: row.trashedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
const writer = (principal: Principal) => (principal.actorType === "user" ? "user" : "agent");
const words = (blocks: readonly NoteBlock[]) =>
  noteText(blocks)
    .split("\n")
    .map((line) => plainInline(line))
    .join("\n");
/** The first words of a version, read from no more of it than a list shows. */
const opening = (blocks: readonly NoteBlock[]) => {
  let found = "";
  for (const block of blocks) {
    if (found.length >= previewLength) break;
    found += ` ${plainInline(noteText([block]).slice(0, previewLength * 4))}`;
  }
  return found.replace(/\s+/g, " ").trim().slice(0, previewLength);
};

export function createNotesService({ db, now }: { db: Database; now: () => Date }) {
  const records = createNoteRecords(db);
  /** The sentences `look` finds on each page, with every record in them by its name today. */
  async function withPlaces(
    principal: Principal,
    rows: (SummaryRow & Pick<Row, "blocks">)[],
    look: (blocks: NoteBlock[], titles: (one: NoteRecordRef) => string) => NotePlace[],
  ): Promise<NoteAbout[]> {
    const named = new Map<string, NoteRecordRef>();
    const places = (titles: (one: NoteRecordRef) => string) =>
      rows.map((row) => look(row.blocks, titles));
    let found = places((one) => {
      named.set(noteRecordHref(one), one);
      return "";
    });
    if (named.size) {
      const known = new Map(
        (await records.resolve(principal, [...named.values()].slice(0, 500))).map((record) => [
          noteRecordHref(record),
          record.state === "ok" ? record.title : null,
        ]),
      );
      found = places((one) => known.get(noteRecordHref(one)) || "Untitled");
    }
    return rows.map((row, at) => ({ ...summary(row), places: found[at] as NotePlace[] }));
  }
  /** One page the caller may see. A page they may not see does not exist. */
  async function find(tx: Reader, principal: Principal, id: string, lock = false): Promise<Row> {
    const query = tx
      .select()
      .from(notePages)
      .where(and(visiblePages(principal), eq(notePages.id, id)));
    const [row] = await (lock ? query.for("update") : query);
    if (!row) throw notFound();
    return row;
  }
  async function editable(tx: Transaction, principal: Principal, id: string) {
    const row = await find(tx, principal, id, true);
    if (row.trashedAt)
      throw new AppError("conflict", "This page is in Trash. Restore it to change it.");
    return row;
  }
  /** The page and everything under it, whoever may see it. */
  async function branch(tx: Reader, userId: string, id: string) {
    const rows = await tx.execute<{ id: string; private: boolean }>(sql`
      with recursive below as (
        select id, private from ${notePages} where user_id = ${userId}::uuid and id = ${id}::uuid
        union
        select p.id, p.private from ${notePages} p join below b on p.parent_id = b.id
        where p.user_id = ${userId}::uuid
      ) select id, private from below`);
    return rows.rows;
  }
  /** Works out again who sees a page and everything under it, after one of them changed. */
  const applyPrivacy = (tx: Transaction, userId: string, id: string, parentPrivate: boolean) =>
    tx.execute(sql`
      with recursive below as (
        select id, (hidden or ${parentPrivate}::boolean) as private
        from ${notePages} where user_id = ${userId}::uuid and id = ${id}::uuid
        union all
        select p.id, (p.hidden or b.private) from ${notePages} p join below b on p.parent_id = b.id
        where p.user_id = ${userId}::uuid
      )
      update ${notePages} as page set private = below.private from below
      where page.id = below.id and page.private <> below.private`);
  async function above(tx: Reader, principal: Principal, parentId: string | null) {
    const path: Note["path"] = [];
    const seen = new Set<string>();
    for (let at = parentId; at && !seen.has(at) && path.length < 50; ) {
      seen.add(at);
      const [row] = await tx
        .select({
          id: notePages.id,
          title: notePages.title,
          kind: notePages.kind,
          parentId: notePages.parentId,
        })
        .from(notePages)
        .where(and(visiblePages(principal), eq(notePages.id, at)));
      if (!row) break;
      path.unshift({ id: row.id, title: row.title, kind: row.kind });
      at = row.parentId;
    }
    return path;
  }
  async function view(tx: Reader, principal: Principal, row: Row): Promise<Note> {
    const [counted] = await tx
      .select({ childCount: childCount(principal) })
      .from(notePages)
      .where(and(eq(notePages.userId, row.userId), eq(notePages.id, row.id)));
    return {
      ...summary({
        ...row,
        preview: row.searchText.slice(0, previewLength),
        childCount: counted?.childCount ?? 0,
      }),
      blocks: row.blocks,
      fields: row.fields,
      view: changeNoteView(row.view),
      revision: row.revision,
      path: await above(tx, principal, row.parentId),
    };
  }
  async function audit(
    tx: Transaction,
    context: MutationContext,
    action: string,
    row: Pick<Row, "id" | "revision">,
    detail: Record<string, unknown> = {},
  ) {
    // Ids and revisions only: the audit log never holds a page's words or its title.
    await tx.insert(auditEvents).values(
      auditValues({
        action: `note.${action}`,
        before: null,
        after: { revision: row.revision, ...detail },
        entityId: row.id,
        entityType: "note",
        ...context,
      }),
    );
  }
  async function relink(tx: Transaction, row: Pick<Row, "id" | "userId">, blocks: NoteBlock[]) {
    await tx.delete(noteLinks).where(eq(noteLinks.pageId, row.id));
    const links = noteRecords(blocks);
    if (links.length)
      await tx.insert(noteLinks).values(
        links.map(({ kind, id }) => ({
          userId: row.userId,
          pageId: row.id,
          targetKind: kind,
          targetId: id,
        })),
      );
  }
  /** Keeps the page as it is, before it changes. Returns whether it did. */
  async function keepVersion(tx: Transaction, row: Row, principal: Principal, always = false) {
    if (!row.blocks.length && !row.title) return false;
    const [last] = await tx
      .select({ createdAt: noteVersions.createdAt })
      .from(noteVersions)
      .where(eq(noteVersions.pageId, row.id))
      .orderBy(desc(noteVersions.revision))
      .limit(1);
    const due =
      always ||
      !last ||
      row.editedBy !== writer(principal) ||
      now().getTime() - last.createdAt.getTime() > versionGapMs;
    if (!due) return false;
    await tx
      .insert(noteVersions)
      .values({
        userId: row.userId,
        pageId: row.id,
        revision: row.revision,
        title: row.title,
        blocks: row.blocks,
        editedBy: row.editedBy,
        createdAt: now(),
      })
      .onConflictDoNothing();
    await tx
      .delete(noteVersions)
      .where(
        and(
          eq(noteVersions.pageId, row.id),
          sql`${noteVersions.id} not in (select v.id from ${noteVersions} v where v.page_id = ${row.id}::uuid order by v.revision desc limit ${sql.raw(String(versionsKept))})`,
        ),
      );
    return true;
  }
  /** Writes a page's words: its version, its links and its next revision, together. */
  async function write(
    tx: Transaction,
    row: Row,
    next: { title: string; blocks: NoteBlock[] },
    context: MutationContext,
    options: { action?: string } = {},
  ): Promise<Row> {
    if (row.title === next.title && sameBlocks(row.blocks, next.blocks)) return row;
    const kept = await keepVersion(tx, row, context.principal, !!options.action);
    const updated = requireDatabaseRecord(
      (
        await tx
          .update(notePages)
          .set({
            ...next,
            searchText: words(next.blocks),
            revision: row.revision + 1,
            editedBy: writer(context.principal),
            updatedAt: now(),
          })
          .where(eq(notePages.id, row.id))
          .returning()
      )[0],
      "The page",
    );
    await relink(tx, updated, next.blocks);
    // One entry for each kept version, not one for every pause in typing.
    if (kept || options.action) await audit(tx, context, options.action ?? "edited", updated);
    return updated;
  }
  async function parentOf(tx: Transaction, principal: Principal, id: string | null) {
    if (!id) return null;
    const row = await find(tx, principal, id);
    if (row.trashedAt) throw new AppError("conflict", "That page is in Trash.");
    return row;
  }
  function checkValues(
    fields: readonly NoteField[],
    values: Record<string, NoteValue | null | undefined>,
  ) {
    for (const [id, value] of Object.entries(values)) {
      if (value === null || value === undefined) continue;
      const field = fields.find((item) => item.id === id);
      if (!field)
        throw new AppError("invalid_request", `The collection has no field with the id ${id}.`);
      const problem = noteValueProblem(field, value);
      if (problem) throw new AppError("invalid_request", problem);
    }
  }
  const read = async (principal: Principal, row: Row) => view(db, principal, row);

  /** A page that starts as another one: its words, look, fields and values, not its pages. */
  async function copy(
    input: z.output<typeof createNoteInputSchema> & { copyOf: string },
    context: MutationContext,
  ) {
    const { principal } = context;
    const row = await db.transaction(async (tx) => {
      await lockNotes(tx, principal.userId);
      const from = await find(tx, principal, input.copyOf);
      const parent = await parentOf(tx, principal, input.parentId);
      checkValues(parent?.fields ?? [], input.properties);
      // Values belong to the fields of the collection they were given in.
      const properties = {
        ...(parent && parent.id === from.parentId ? from.properties : {}),
        ...input.properties,
      };
      // A copy that leaves a private page stays hidden until the person shows it.
      const hidden = input.private || from.hidden || (from.private && !parent?.private);
      const [created] = await tx
        .insert(notePages)
        .values({
          ...(input.id ? { id: input.id } : {}),
          userId: principal.userId,
          parentId: parent?.id ?? null,
          kind: from.kind,
          title: input.title || from.title,
          icon: input.icon ?? from.icon,
          color: input.color ?? from.color,
          cover: input.cover ?? from.cover,
          private: hidden || (parent?.private ?? false),
          hidden,
          blocks: from.blocks,
          fields: from.fields,
          view: from.view,
          properties,
          searchText: from.searchText,
          editedBy: writer(principal),
          createdAt: now(),
          updatedAt: now(),
        })
        .onConflictDoNothing({ target: notePages.id })
        .returning();
      if (!created) return find(tx, principal, input.id ?? "");
      await relink(tx, created, created.blocks);
      await audit(tx, context, "created", created, { copyOf: from.id });
      return created;
    });
    return read(principal, row);
  }

  return {
    async list(
      principal: Principal,
      query: z.output<typeof noteListQuerySchema>,
    ): Promise<NoteList> {
      const terms = noteSearchTerms(query.q);
      const matches = terms.map(
        (term) =>
          sql`(${notePages.title} ilike ${likePattern(term)} or ${notePages.searchText} ilike ${likePattern(term)})`,
      );
      const parentIsTrashed = sql`exists (select 1 from ${notePages} p where p.user_id = ${outer("user_id")} and p.id = ${outer("parent_id")} and p.trashed_at = ${outer("trashed_at")})`;
      const folded = query.view === "folded" && !terms.length && !query.parentId;
      const inCollection = sql`exists (select 1 from ${notePages} p where p.user_id = ${outer("user_id")} and p.id = ${outer("parent_id")} and p.kind = 'collection' and not p.template)`;
      const changedInside = sql`(select max(c.updated_at) from ${notePages} c where c.user_id = ${outer("user_id")} and c.parent_id = ${outer("id")} and c.trashed_at is null and c.kind = 'page' and not c.template and ${outer("kind")} = 'collection'${principal.actorType === "user" ? sql`` : sql` and not c.private`})`;
      const order: SQL[] =
        query.view === "all"
          ? [asc(sql`lower(${notePages.title})`), asc(notePages.id)]
          : query.view === "days"
            ? [desc(notePages.day)]
            : query.view === "trash"
              ? [desc(notePages.trashedAt), asc(notePages.id)]
              : [
                  // The sidebar and Recent share this page. Pin before LIMIT so even an
                  // old pin stays visible. Searches keep their own relevance order.
                  ...((query.view === "recent" || folded) && !terms.length && !query.parentId
                    ? [desc(isNotNull(notePages.pinnedAt))]
                    : []),
                  folded
                    ? desc(sql`greatest(${notePages.updatedAt}, ${changedInside})`)
                    : desc(notePages.updatedAt),
                  asc(notePages.id),
                ];
      const rows = await db
        .select({
          ...summaryColumns,
          childCount: childCount(principal),
          newest: folded ? newestInside(principal) : sql<null>`null`,
        })
        .from(notePages)
        .where(
          and(
            visiblePages(principal),
            folded
              ? or(
                  isNotNull(notePages.pinnedAt),
                  // A collection inside another keeps its own row, or its pages would be nowhere.
                  eq(notePages.kind, "collection"),
                  sql`not ${inCollection}`,
                )
              : undefined,
            // Trash lists what was moved there, not every page that went with it.
            query.view === "trash"
              ? and(isNotNull(notePages.trashedAt), sql`not ${parentIsTrashed}`)
              : isNull(notePages.trashedAt),
            query.view === "collections" ? eq(notePages.kind, "collection") : undefined,
            query.view === "templates"
              ? eq(notePages.template, true)
              : query.view === "trash"
                ? undefined
                : eq(notePages.template, false),
            query.view === "days" ? isNotNull(notePages.day) : undefined,
            // One page a day would bury the pages someone put there by hand.
            query.view === "all" && query.parentId === "none" ? isNull(notePages.day) : undefined,
            query.parentId === "none"
              ? isNull(notePages.parentId)
              : query.parentId
                ? eq(notePages.parentId, query.parentId)
                : undefined,
            ...matches,
          ),
        )
        .orderBy(
          ...(terms.length
            ? [
                sql`case when ${and(...terms.map((term) => sql`${notePages.title} ilike ${likePattern(term)}`))} then 0 else 1 end`,
              ]
            : []),
          ...order,
        )
        .limit(query.limit + 1)
        .offset(query.offset);
      return {
        pages: rows.slice(0, query.limit).map((row) => ({
          ...summary(row),
          ...(folded && {
            newest: row.newest
              ? { ...row.newest, updatedAt: new Date(row.newest.updatedAt).toISOString() }
              : null,
          }),
        })),
        nextOffset: rows.length > query.limit ? query.offset + query.limit : null,
      };
    },

    async get(principal: Principal, id: string): Promise<Note> {
      return read(principal, await find(db, principal, id));
    },

    /**
     * The person's page for a day. Nothing is made by looking: it says what the page would start
     * with, and the first word written on it makes it.
     */
    async day(principal: Principal, day: string): Promise<NoteDay> {
      if (principal.actorType !== "user") throw personOnly("open the page for a day");
      const id = dayPageId(principal.userId, day);
      const [made] = await db
        .select({ id: notePages.id })
        .from(notePages)
        .where(and(eq(notePages.userId, principal.userId), eq(notePages.id, id)));
      // Agents see a day's page once the person has shown them one.
      const [last] = await db
        .select({ hidden: notePages.hidden })
        .from(notePages)
        .where(
          and(
            eq(notePages.userId, principal.userId),
            isNotNull(notePages.day),
            isNull(notePages.trashedAt),
          ),
        )
        .orderBy(desc(notePages.day))
        .limit(1);
      const refs = made ? [] : await dayRecords(db, principal, day);
      return {
        id,
        day,
        made: !!made,
        start: {
          title: dayTitle(day),
          private: last?.hidden ?? true,
          // The same on every device, so two that begin one day hold each event once.
          blocks: refs.map((record) => ({
            id: hash(`${id}:${record.kind}:${record.id}`).slice(0, 12),
            indent: 0,
            type: "record",
            record,
          })),
        },
      };
    },

    /** What Today shows from Notes: the page for the day, and pages about its events and tasks. */
    async today(principal: Principal, day: string): Promise<NotesToday> {
      if (principal.actorType !== "user") throw personOnly("read Notes for Today");
      const live = and(eq(notePages.userId, principal.userId), isNull(notePages.trashedAt));
      const [last] = await db
        .select({ day: notePages.day })
        .from(notePages)
        .where(
          and(
            live,
            sql`${notePages.day} between ${day}::date - ${keepsDays}::int and ${day}::date`,
          ),
        )
        .orderBy(desc(notePages.day))
        .limit(1);
      const refs = await dayRecords(db, principal, day);
      const rows = refs.length
        ? await db
            .select({
              id: notePages.id,
              title: notePages.title,
              icon: notePages.icon,
              color: notePages.color,
              kind: noteLinks.targetKind,
              target: noteLinks.targetId,
            })
            .from(noteLinks)
            .innerJoin(notePages, eq(notePages.id, noteLinks.pageId))
            .where(
              and(
                live,
                isNull(notePages.day),
                eq(notePages.template, false),
                or(
                  ...refs.map(({ kind, id }) =>
                    and(eq(noteLinks.targetKind, kind), eq(noteLinks.targetId, id)),
                  ),
                ),
              ),
            )
            .orderBy(desc(notePages.updatedAt), asc(notePages.id))
            .limit(20)
        : [];
      const pages = rows
        .filter(({ id }, index) => rows.findIndex((row) => row.id === id) === index)
        .slice(0, 3);
      const named = await createNoteRecords(db).resolve(
        principal,
        pages.map(({ kind, target }) => ({ kind: kind as NoteRecordKind, id: target })),
      );
      return {
        day: last ? { id: dayPageId(principal.userId, day), made: last.day === day } : null,
        about: pages.map(({ id, title, icon, color, target }) => {
          const record = named.find((one) => one.id === target);
          return { id, title, icon, color, about: record?.state === "ok" ? record.title : "" };
        }),
      };
    },

    /** The pages that point at a record, newest first. */
    async about(principal: Principal, ref: NoteRecordRef): Promise<NoteAbout[]> {
      const rows = await db
        .select({ ...summaryColumns, blocks: notePages.blocks, childCount: childCount(principal) })
        .from(notePages)
        .innerJoin(
          noteLinks,
          and(eq(noteLinks.userId, notePages.userId), eq(noteLinks.pageId, notePages.id)),
        )
        .where(
          and(
            visiblePages(principal),
            isNull(notePages.trashedAt),
            eq(notePages.template, false),
            eq(noteLinks.targetKind, ref.kind),
            eq(noteLinks.targetId, ref.id),
          ),
        )
        .orderBy(desc(notePages.updatedAt))
        .limit(100);
      return withPlaces(principal, rows, (blocks, titles) => noteLinkPlaces(blocks, ref, titles));
    },

    /** One link away from a page: what links here, what it links to, and who names it without a link. */
    async connections(principal: Principal, id: string): Promise<NoteConnections> {
      const page = await find(db, principal, id);
      const linked = await this.about(principal, { kind: "page", id });
      const to = noteRecords(page.blocks).flatMap((ref) =>
        ref.kind === "page" && ref.id !== id ? [ref.id] : [],
      );
      const shown = and(
        visiblePages(principal),
        isNull(notePages.trashedAt),
        eq(notePages.template, false),
      );
      const leads = to.length
        ? await db
            .select({ ...summaryColumns, childCount: childCount(principal) })
            .from(notePages)
            .where(and(shown, inArray(notePages.id, to)))
            .orderBy(desc(notePages.updatedAt))
            .limit(100)
        : [];
      const title = page.title.trim();
      // A day's title, a template's and a very short one say nothing about this page.
      const nameable = isNoteNameable(title) && !page.day && !page.template && !page.trashedAt;
      const naming = nameable
        ? await db
            .select({
              ...summaryColumns,
              blocks: notePages.blocks,
              childCount: childCount(principal),
            })
            .from(notePages)
            .where(
              and(
                shown,
                sql`${notePages.id} <> ${id}::uuid`,
                sql`${notePages.searchText} ilike ${likePattern(title)}`,
                // “Art” is in every “part” and “start”, which would crowd out the pages that mean it.
                sql`${notePages.searchText} ~* ${wholeWords(title)}`,
                sql`not exists (select 1 from ${noteLinks} l where l.page_id = ${outer("id")} and l.target_kind = 'page' and l.target_id = ${id}::uuid)`,
              ),
            )
            .orderBy(desc(notePages.updatedAt))
            .limit(50)
        : [];
      const mentioned = await withPlaces(principal, naming, (blocks, titles) =>
        noteMentionPlaces(blocks, title, titles),
      );
      return {
        linked: linked.filter((one) => one.id !== id),
        leads: leads.map(summary),
        mentioned: mentioned.filter(({ places }) => places.length).slice(0, 20),
      };
    },

    async create(
      input: z.output<typeof createNoteInputSchema>,
      context: MutationContext,
    ): Promise<Note> {
      const { principal } = context;
      if (input.private && principal.actorType !== "user") throw personOnly("make a page private");
      if (input.day && principal.actorType !== "user") throw personOnly("begin the page for a day");
      if (input.day && (input.parentId || input.kind !== "page"))
        throw new AppError("invalid_request", "The page for a day is a page at the top.");
      if (input.copyOf) return copy({ ...input, copyOf: input.copyOf }, context);
      const id = input.day ? dayPageId(principal.userId, input.day) : input.id;
      const from = input.markdown ?? input.html;
      const source =
        input.blocks ??
        (input.markdown !== undefined
          ? markdownToBlocks(input.markdown)
          : htmlToBlocks(input.html ?? ""));
      const parsed = noteBlocksSchema.safeParse(source);
      if (!parsed.success)
        throw new AppError("invalid_request", parsed.error.issues[0]?.message ?? "Invalid page.");
      // A whole document's own heading is its title.
      const taken =
        from !== undefined && !input.title
          ? takeTitle(parsed.data)
          : { title: input.title, blocks: parsed.data };
      const row = await db.transaction(async (tx) => {
        await lockNotes(tx, principal.userId);
        const parent = await parentOf(tx, principal, input.parentId);
        checkValues(parent?.fields ?? [], input.properties);
        const [created] = await tx
          .insert(notePages)
          .values({
            ...(id ? { id } : {}),
            userId: principal.userId,
            parentId: parent?.id ?? null,
            kind: input.kind,
            title: taken.title,
            icon: input.icon,
            color: input.color,
            cover: input.cover,
            private: input.private || (parent?.private ?? false),
            hidden: input.private,
            blocks: taken.blocks,
            fields: input.fields,
            view: input.view ?? null,
            properties: input.properties,
            day: input.day ?? null,
            searchText: words(taken.blocks),
            editedBy: writer(principal),
            createdAt: now(),
            updatedAt: now(),
          })
          .onConflictDoNothing({ target: notePages.id })
          .returning();
        // A retry finds the page it made. Someone else's id stays unknown to the caller.
        if (!created) return find(tx, principal, id ?? "");
        await relink(tx, created, taken.blocks);
        await audit(tx, context, "created", created);
        return created;
      });
      return read(principal, row);
    },

    /** Saves a page's words. The caller merges and saves again when the page has moved on. */
    async save(
      id: string,
      input: z.output<typeof saveNoteInputSchema>,
      context: MutationContext,
    ): Promise<Note> {
      const row = await db.transaction(async (tx) => {
        const before = await editable(tx, context.principal, id);
        if (before.revision !== input.baseRevision)
          throw new AppError("conflict", "This page changed somewhere else.", {
            revision: before.revision,
          });
        return write(tx, before, { title: input.title, blocks: input.blocks }, context);
      });
      return read(context.principal, row);
    },

    /** Changes blocks by id under a lock, so no stale copy of the page is written back. */
    async edit(
      id: string,
      input: z.output<typeof editNoteInputSchema>,
      context: MutationContext,
    ): Promise<Note> {
      const row = await db.transaction(async (tx) => {
        const before = await editable(tx, context.principal, id);
        try {
          const parsed = noteBlocksSchema.safeParse(applyNoteEdits(before.blocks, input.edits));
          if (!parsed.success)
            throw new NoteEditError(parsed.error.issues[0]?.message ?? "Invalid page.");
          return await write(tx, before, { title: before.title, blocks: parsed.data }, context);
        } catch (error) {
          if (error instanceof NoteEditError) throw new AppError("invalid_request", error.message);
          throw error;
        }
      });
      return read(context.principal, row);
    },

    async update(
      id: string,
      input: z.output<typeof updateNoteInputSchema>,
      context: MutationContext,
    ): Promise<Note> {
      const { principal } = context;
      if (input.private !== undefined && principal.actorType !== "user")
        throw personOnly("change who sees a page");
      const row = await db.transaction(async (tx) => {
        if (input.parentId !== undefined || input.private !== undefined)
          await lockNotes(tx, principal.userId);
        let page = await editable(tx, principal, id);
        if (input.template && page.day)
          throw new AppError("conflict", "The page for a day can’t be a template. Copy it first.");
        const parent = await parentOf(
          tx,
          principal,
          input.parentId === undefined ? page.parentId : input.parentId,
        );
        const placed = input.parentId !== undefined || input.private !== undefined;
        const below = placed ? await branch(tx, principal.userId, id) : [];
        if (input.parentId && below.some((item) => item.id === input.parentId))
          throw new AppError("conflict", "A page can’t go inside itself or a page under it.");
        if (input.private === false && parent?.private)
          throw new AppError(
            "conflict",
            "The page above this one is private, so this one is too. Move it out first.",
          );
        const { properties: values, pinned, private: hidden, title, view, ...rest } = input;
        const properties: NoteProperties = { ...page.properties };
        if (values) {
          checkValues(parent?.fields ?? [], values);
          for (const [field, value] of Object.entries(values)) {
            if (value === null) delete properties[field];
            else properties[field] = value;
          }
        }
        if (title !== undefined)
          page = await write(tx, page, { title, blocks: page.blocks }, context);
        // A page moved out of a private one stays hidden until the person shows it.
        const kept = input.parentId !== undefined && page.private && !parent?.private;
        const own = hidden ?? (kept || page.hidden);
        const updated = requireDatabaseRecord(
          (
            await tx
              .update(notePages)
              .set({
                ...rest,
                ...(view && { view: changeNoteView(page.view, view) }),
                properties,
                ...(pinned === undefined ? {} : { pinnedAt: pinned ? now() : null }),
                ...(placed ? { hidden: own, private: own || (parent?.private ?? false) } : {}),
                // Pinning or moving a page is not an edit of it.
                updatedAt: values || input.fields ? now() : page.updatedAt,
              })
              .where(eq(notePages.id, id))
              .returning()
          )[0],
          "The page",
        );
        if (below.length > 1)
          await applyPrivacy(tx, principal.userId, id, parent?.private ?? false);
        await audit(tx, context, "updated", updated, { changed: Object.keys(input).sort() });
        return updated;
      });
      return read(principal, row);
    },

    /** Moves a page and the pages under it to Trash. */
    async trash(id: string, context: MutationContext): Promise<Note> {
      const { principal } = context;
      const row = await db.transaction(async (tx) => {
        await lockNotes(tx, principal.userId);
        const page = await find(tx, principal, id, true);
        if (page.trashedAt) return page;
        const below = await branch(tx, principal.userId, id);
        if (principal.actorType !== "user" && below.some((item) => item.private))
          throw personOnly("move this page to Trash");
        const at = now();
        await tx
          .update(notePages)
          .set({ trashedAt: at })
          .where(
            and(
              isNull(notePages.trashedAt),
              inArray(
                notePages.id,
                below.map((item) => item.id),
              ),
            ),
          );
        await audit(tx, context, "trashed", page, { pages: below.length });
        return { ...page, trashedAt: at };
      });
      return read(principal, row);
    },

    /** Brings back a page and what went to Trash with it. */
    async restore(id: string, context: MutationContext): Promise<Note> {
      const { principal } = context;
      const row = await db.transaction(async (tx) => {
        await lockNotes(tx, principal.userId);
        const page = await find(tx, principal, id, true);
        if (!page.trashedAt) return page;
        const below = await branch(tx, principal.userId, id);
        const [parent] = page.parentId
          ? await tx
              .select({ trashedAt: notePages.trashedAt })
              .from(notePages)
              .where(and(eq(notePages.userId, principal.userId), eq(notePages.id, page.parentId)))
          : [];
        await tx
          .update(notePages)
          .set({ trashedAt: null })
          .where(
            and(
              eq(notePages.trashedAt, page.trashedAt),
              inArray(
                notePages.id,
                below.map((item) => item.id),
              ),
            ),
          );
        // The page it was in is still in Trash, so it comes back on its own.
        if (parent?.trashedAt)
          await tx
            .update(notePages)
            .set({ parentId: null, hidden: page.private })
            .where(eq(notePages.id, id));
        await audit(tx, context, "restored", page, { pages: below.length });
        return find(tx, principal, id);
      });
      return read(principal, row);
    },

    /** Deletes a page in Trash and everything under it, for good. */
    async remove(id: string, context: MutationContext): Promise<void> {
      const { principal } = context;
      if (principal.actorType !== "user") throw personOnly("delete a page forever");
      await db.transaction(async (tx) => {
        await lockNotes(tx, principal.userId);
        const page = await find(tx, principal, id, true);
        if (!page.trashedAt)
          throw new AppError("conflict", "Move this page to Trash before you delete it.");
        const below = await branch(tx, principal.userId, id);
        const files = await filesOn(
          tx,
          below.map((item) => item.id),
        );
        await tx.delete(notePages).where(eq(notePages.id, id));
        await forget(
          tx,
          principal.userId,
          below.map((item) => item.id),
        );
        if (files.length) await dropUnused(tx, principal.userId, theseFiles(files));
        await audit(tx, context, "deleted", page);
      });
    },

    async versions(principal: Principal, id: string): Promise<NoteVersion[]> {
      await find(db, principal, id);
      const rows = await db
        .select({
          id: noteVersions.id,
          revision: noteVersions.revision,
          title: noteVersions.title,
          editedBy: noteVersions.editedBy,
          createdAt: noteVersions.createdAt,
          first: sql<
            NoteBlock[]
          >`jsonb_path_query_array(${noteVersions.blocks}, '$[0 to ${sql.raw(String(previewBlocks - 1))}]')`,
        })
        .from(noteVersions)
        .where(and(eq(noteVersions.userId, principal.userId), eq(noteVersions.pageId, id)))
        .orderBy(desc(noteVersions.revision));
      return rows.map(({ first, createdAt, ...row }) => ({
        ...row,
        preview: opening(first),
        createdAt: createdAt.toISOString(),
      }));
    },

    async version(principal: Principal, id: string, versionId: string): Promise<NoteVersionPage> {
      const page = await find(db, principal, id);
      const [row] = await db
        .select()
        .from(noteVersions)
        .where(and(eq(noteVersions.pageId, page.id), eq(noteVersions.id, versionId)));
      if (!row) throw new AppError("not_found", "That version was not found.");
      return {
        id: row.id,
        revision: row.revision,
        title: row.title,
        preview: "",
        editedBy: row.editedBy,
        createdAt: row.createdAt.toISOString(),
        blocks: row.blocks,
      };
    },

    /** Puts an earlier version back. The page as it is now is kept first, so this can be undone. */
    async restoreVersion(id: string, versionId: string, context: MutationContext): Promise<Note> {
      const { title, blocks } = await this.version(context.principal, id, versionId);
      const row = await db.transaction(async (tx) =>
        write(tx, await editable(tx, context.principal, id), { title, blocks }, context, {
          action: "version_restored",
        }),
      );
      return read(context.principal, row);
    },
  };
}
export type NotesService = ReturnType<typeof createNotesService>;
