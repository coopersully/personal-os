import { randomUUID } from "node:crypto";
import { type Database, noteLinks, notePages, noteUpkeep } from "@personal-os/database";
import {
  isNoteNameable,
  linkNoteMention,
  type NoteBlock,
  type NoteField,
  type NoteUpkeep,
  type NoteUpkeepChange,
  type NoteUpkeepItem,
  type NoteUpkeepResult,
  type NoteUpkeepWork,
  type NoteValue,
  noteBlocksSchema,
  noteMentionPlaces,
  noteUpkeepQuestionsPerDay,
  unlinkNoteMention,
} from "@personal-os/domain";
import { and, desc, eq, gte, inArray, isNull, ne, type SQL, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import { visiblePages } from "./records.js";
import { createNotesService, lockNotes, type NotesService } from "./service.js";

type Context = { principal: Principal; requestId: string };
type Page = typeof notePages.$inferSelect;
type Saved = typeof noteUpkeep.$inferSelect;
type Of<Kind extends NoteUpkeepChange["kind"]> = Extract<NoteUpkeepChange, { kind: Kind }>;
/** A page put back as it was, unless someone wrote on it since. */
type Kept = { id: string; revision: number; blocks: NoteBlock[] };

const day = 24 * 60 * 60_000;
const shownDays = 30;
const questions = ["group", "merge"] as const;
const isQuestion = (change: NoteUpkeepChange): change is Of<"group" | "merge"> =>
  (questions as readonly string[]).includes(change.kind);
const begins = 200;
const listed = 50;
/** Pages looked through in a night. More than are listed, so a day of many pages is not lost. */
const looked = 300;
class Skip extends Error {}

function keyOf(change: NoteUpkeepChange) {
  switch (change.kind) {
    case "title":
      return `title:${change.pageId}`;
    case "link":
      return `link:${change.pageId}:${change.toPageId}`;
    case "fill":
      return `fill:${change.pageId}:${change.fieldId}`;
    case "group":
      return `group:${[...change.pageIds].sort().join(",")}`;
    case "merge":
      return `merge:${[change.keepId, change.fromId].sort().join(",")}`;
  }
}
function pagesOf(change: NoteUpkeepChange) {
  switch (change.kind) {
    case "link":
      return [change.pageId, change.toPageId];
    case "group":
      return [...change.pageIds, ...(change.intoId ? [change.intoId] : [])];
    case "merge":
      return [change.keepId, change.fromId];
    default:
      return [change.pageId];
  }
}
const nameOf = (page: Pick<Page, "title"> | undefined) => page?.title.trim() || "Untitled";
const said = (field: NoteField | undefined, value: NoteValue) => {
  if (typeof value === "boolean") return value ? "on" : "off";
  const names = [value].flat().map((one) => {
    const option = field?.options?.find(({ id }) => id === one);
    return option?.name ?? String(one);
  });
  return names.join(", ");
};
/** Points every link and record of one page at another one. */
const pointAt = (blocks: NoteBlock[], from: string, to: string): NoteBlock[] =>
  JSON.parse(JSON.stringify(blocks).replaceAll(from, to));

/** Reads pages the caller may see. `lock` keeps them as they are until the change is done. */
function readerOf(db: Database) {
  return {
    async pages(principal: Principal, ids: readonly string[], lock = false) {
      if (!ids.length) return new Map<string, Page>();
      const query = db
        .select()
        .from(notePages)
        .where(and(visiblePages(principal), inArray(notePages.id, [...new Set(ids)])))
        .orderBy(notePages.id);
      const rows = await (lock ? query.for("update") : query);
      return new Map(rows.map((row) => [row.id, row]));
    },
  };
}

/** The changes themselves, inside one transaction. */
function toolsOf(db: Database, notes: NotesService) {
  const { pages } = readerOf(db);
  /** Tidying is not writing: a page keeps its place in Recent. */
  const keepTime = (page: Pick<Page, "id" | "updatedAt">) =>
    db.update(notePages).set({ updatedAt: page.updatedAt }).where(eq(notePages.id, page.id));
  const usable = (found: Map<string, Page>, id: string) => {
    const page = found.get(id);
    // A private page is unknown to an agent, so it reads as one that isn't there. It may have
    // turned private after the question was asked, and then it stays out of every other page.
    if (!page || page.trashedAt || page.private) throw new Skip("That page isn’t there.");
    if (page.template) throw new Skip("Templates are the person’s own.");
    return page;
  };

  /** Whether a page is inside one of these, however deep. */
  async function inside(userId: string, id: string, ids: readonly string[]) {
    const { rows } = await db.execute<{ id: string }>(sql`
      with recursive above as (
        select id, parent_id from ${notePages} where user_id = ${userId}::uuid and id = ${id}::uuid
        union
        select p.id, p.parent_id from ${notePages} p join above a on p.id = a.parent_id
        where p.user_id = ${userId}::uuid
      ) select id from above where id <> ${id}::uuid`);
    return rows.some((row) => ids.includes(row.id));
  }
  /** What stands in the way of a question, when it is asked and again when it is answered. */
  async function check(
    change: Of<"group" | "merge">,
    found: Map<string, Page>,
    principal: Principal,
  ) {
    const into = change.kind === "group" ? change.intoId : change.keepId;
    const moved = change.kind === "group" ? change.pageIds : [change.fromId];
    for (const id of pagesOf(change)) {
      const page = usable(found, id);
      if (page.day && (id !== into || change.kind === "merge"))
        throw new Skip("The page for a day stays where it is.");
      if (change.kind === "merge" && page.kind !== "page")
        throw new Skip("Collections don’t merge.");
    }
    const above = await pages(
      principal,
      moved.flatMap((id) => found.get(id)?.parentId ?? []),
    );
    // Its values belong to the collection's fields, and would go out of sight.
    if ([...above.values()].some(({ kind }) => kind === "collection"))
      throw new Skip("The pages of a collection stay in it.");
    if (into && (await inside(principal.userId, into, moved)))
      throw new Skip("One of the pages is inside the other.");
    if (change.kind === "group" && into && moved.every((id) => found.get(id)?.parentId === into))
      throw new Skip("They are there already.");
  }

  /** Makes a change and returns what Undo needs. */
  const make = {
    async title({ pageId, title }: Of<"title">, found: Map<string, Page>, context: Context) {
      const page = usable(found, pageId);
      if (page.title.trim()) throw new Skip("The page has a title.");
      if (!page.blocks.length) throw new Skip("The page is empty.");
      await notes.update(pageId, { title }, context);
      await keepTime(page);
      return {};
    },
    async link({ pageId, toPageId }: Of<"link">, found: Map<string, Page>, context: Context) {
      const page = usable(found, pageId);
      const to = usable(found, toPageId);
      if (pageId === toPageId) throw new Skip("A page doesn’t link to itself.");
      const blocks = linkNoteMention(page.blocks, to.title, { kind: "page", id: toPageId });
      if (!blocks) throw new Skip("The page doesn’t write that title.");
      const saved = await notes.save(
        pageId,
        { baseRevision: page.revision, title: page.title, blocks: noteBlocksSchema.parse(blocks) },
        context,
      );
      await keepTime(page);
      return { pages: [{ id: pageId, revision: saved.revision, blocks: page.blocks }] };
    },
    async fill({ pageId, fieldId, value }: Of<"fill">, found: Map<string, Page>, context: Context) {
      const page = usable(found, pageId);
      const held = page.properties[fieldId];
      if (held !== undefined && held !== "" && !(Array.isArray(held) && !held.length))
        throw new Skip("The field has a value.");
      await notes.update(pageId, { properties: { [fieldId]: value } }, context);
      await keepTime(page);
      return {};
    },
    async group(
      { pageIds, title, intoId }: Of<"group">,
      found: Map<string, Page>,
      context: Context,
    ) {
      const moved = pageIds.map((id) => usable(found, id));
      const into = intoId ?? (await notes.create(blank(title as string), context)).id;
      for (const page of moved) await notes.update(page.id, { parentId: into }, context);
      return {
        into,
        made: !intoId,
        parents: moved.map(({ id, parentId }) => ({ id, parentId })),
      };
    },
    async merge({ keepId, fromId }: Of<"merge">, found: Map<string, Page>, context: Context) {
      const keep = usable(found, keepId);
      const from = usable(found, fromId);
      const ids = new Set(keep.blocks.map(({ id }) => id));
      const added = [
        { id: randomUUID(), type: "heading", level: 2, text: "", indent: 0 },
        ...from.blocks.map((block) => (ids.has(block.id) ? { ...block, id: randomUUID() } : block)),
      ] as NoteBlock[];
      (added[0] as { text: string }).text = nameOf(from).replace(/[[\]\\*_`~<>]/g, "\\$&");
      const blocks = noteBlocksSchema.safeParse([
        // A line that only showed the other page has it below now.
        ...pointAt(
          keep.blocks.filter(
            (block) =>
              !(
                block.type === "record" &&
                block.record.kind === "page" &&
                block.record.id === fromId
              ),
          ),
          fromId,
          keepId,
        ),
        ...pointAt(from.title.trim() ? added : added.slice(1), fromId, keepId),
      ]);
      if (!blocks.success) throw new Skip("Together they are too long for one page.");
      const below = await db
        .select({ id: notePages.id })
        .from(notePages)
        .where(
          and(
            eq(notePages.userId, context.principal.userId),
            eq(notePages.parentId, fromId),
            isNull(notePages.trashedAt),
          ),
        );
      for (const { id } of below) await notes.update(id, { parentId: keepId }, context);
      const kept: Kept[] = [];
      const write = async (page: Page, next: NoteBlock[]) => {
        const { revision } = await notes.save(
          page.id,
          { baseRevision: page.revision, title: page.title, blocks: next },
          context,
        );
        kept.push({ id: page.id, revision, blocks: page.blocks });
      };
      await write(keep, blocks.data);
      // Whatever led to the page that goes now leads to the one that stays.
      const leading = await db
        .selectDistinct({ id: notePages.id })
        .from(noteLinks)
        .innerJoin(notePages, eq(notePages.id, noteLinks.pageId))
        .where(
          and(
            eq(noteLinks.userId, context.principal.userId),
            eq(noteLinks.targetKind, "page"),
            eq(noteLinks.targetId, fromId),
            ne(notePages.id, fromId),
            ne(notePages.id, keepId),
            isNull(notePages.trashedAt),
          ),
        );
      const locked = await pages(
        context.principal,
        leading.map(({ id }) => id),
        true,
      );
      for (const page of locked.values()) {
        await write(page, pointAt(page.blocks, fromId, keepId));
        await keepTime(page);
      }
      await notes.trash(fromId, context);
      return { pages: kept, below: below.map(({ id }) => id) };
    },
  };
  const blank = (title: string) => ({
    title,
    parentId: null,
    kind: "page" as const,
    icon: null,
    color: null,
    cover: null,
    private: false,
    fields: [],
    properties: {},
  });
  const apply = (change: NoteUpkeepChange, found: Map<string, Page>, context: Context) =>
    make[change.kind](change as never, found, context) as Promise<Record<string, unknown>>;

  const back = async (kept: readonly Kept[], context: Context) => {
    const found = await pages(
      context.principal,
      kept.map(({ id }) => id),
      true,
    );
    let all = true;
    for (const { id, revision, blocks } of kept) {
      const page = found.get(id);
      if (!page || page.trashedAt || page.revision !== revision) {
        all = false;
        continue;
      }
      await notes.save(id, { baseRevision: revision, title: page.title, blocks }, context);
      await keepTime(page);
    }
    return all;
  };
  async function undo({ change, before }: Saved, found: Map<string, Page>, context: Context) {
    const wrote = () =>
      new AppError(
        "conflict",
        "This page was changed since, so it can’t be put back by itself. Its history has the page as it was.",
      );
    switch (change.kind) {
      case "title": {
        const page = found.get(change.pageId);
        if (page?.title !== change.title) throw wrote();
        await notes.update(page.id, { title: "" }, context);
        return keepTime(page);
      }
      case "link": {
        const [kept] = before.pages as [Kept];
        const page = found.get(change.pageId);
        if (!page || page.trashedAt) throw wrote();
        if (await back([kept], context)) return;
        // Something else was written since, often another link that same night. Only this one goes.
        const blocks = unlinkNoteMention(page.blocks, kept.blocks, {
          kind: "page",
          id: change.toPageId,
        });
        if (!blocks) throw wrote();
        await notes.save(
          page.id,
          {
            baseRevision: page.revision,
            title: page.title,
            blocks: noteBlocksSchema.parse(blocks),
          },
          context,
        );
        return keepTime(page);
      }
      case "fill": {
        const page = found.get(change.pageId);
        if (JSON.stringify(page?.properties[change.fieldId]) !== JSON.stringify(change.value))
          throw wrote();
        await notes.update(change.pageId, { properties: { [change.fieldId]: null } }, context);
        return page && keepTime(page);
      }
      case "group": {
        const { into, made, parents } = before as {
          into: string;
          made: boolean;
          parents: { id: string; parentId: string | null }[];
        };
        const now = await pages(context.principal, [
          ...parents.flatMap(({ id, parentId }) => [id, ...(parentId ? [parentId] : [])]),
        ]);
        for (const { id, parentId } of parents) {
          // One the person has moved on since stays where they put it.
          if (now.get(id)?.parentId !== into || now.get(id)?.trashedAt) continue;
          // The page it was in may be in Trash by now, or gone for good.
          const old = now.get(parentId ?? "");
          const home = old && !old.trashedAt ? old.id : null;
          await notes.update(id, { parentId: home }, context);
        }
        if (made) {
          const page = await notes.get(context.principal, into).catch(() => null);
          if (page && !page.trashedAt && !page.childCount && !page.blocks.length)
            await notes.trash(into, context);
        }
        return;
      }
      case "merge": {
        const [first, ...others] = before.pages as [Kept, ...Kept[]];
        const from = found.get(change.fromId);
        if (!from)
          throw new AppError("conflict", "The other page was deleted, so it can’t be put back.");
        if (!(await back([first], context))) throw wrote();
        if (from.trashedAt) await notes.restore(from.id, context);
        const below = await pages(context.principal, before.below as string[]);
        for (const page of below.values())
          if (page.parentId === change.keepId && !page.trashedAt)
            await notes.update(page.id, { parentId: from.id }, context);
        await back(others, context);
        return;
      }
    }
  }

  return { pages, check, apply, undo };
}

/**
 * What the Notes agent may change without being asked, and what it asks first
 * (docs/specs/notes-workspace.md). Every rule is held here, whatever the agent sends.
 */
export function createNoteUpkeep({ db, now }: { db: Database; now: () => Date }) {
  const reading = readerOf(db);
  const { pages } = reading;
  /** All of it or none, and one at a time for each person. A page being tidied can't be typed on. */
  const whole = <Result>(
    { userId }: Principal,
    run: (tools: ReturnType<typeof toolsOf> & { tx: Database }) => Promise<Result>,
  ) =>
    db.transaction(async (transaction) => {
      await lockNotes(transaction, userId);
      const tx = transaction as unknown as Database;
      return run({ ...toolsOf(tx, createNotesService({ db: tx, now })), tx });
    });

  async function shown(principal: Principal, rows: readonly Saved[]): Promise<NoteUpkeepItem[]> {
    const found = await pages(
      principal,
      rows.flatMap(({ change }) => pagesOf(change)),
    );
    const above = await pages(
      principal,
      [...found.values()].flatMap(({ parentId }) => (parentId ? [parentId] : [])),
    );
    return rows.flatMap(({ id, change, state, createdAt }) => {
      const ids = pagesOf(change);
      // One that is about a page gone for good, or hidden from this reader, has nothing to say.
      if (ids.some((one) => !found.has(one))) return [];
      const [first, second] = ids.map((one) => found.get(one));
      // A question about a page in Trash, or one hidden from the agent since, has answered itself.
      if (
        state === "waiting" &&
        ids.some((one) => found.get(one)?.trashedAt || found.get(one)?.private)
      )
        return [];
      const text = () => {
        switch (change.kind) {
          case "title":
            return `Named it “${change.title}”`;
          case "link":
            return `Linked “${nameOf(second)}”`;
          case "fill": {
            const field = above
              .get(first?.parentId ?? "")
              ?.fields.find((one) => one.id === change.fieldId);
            return `Set ${field?.name ?? "a field"} to ${said(field, change.value)}`;
          }
          case "group": {
            const name = change.intoId ? nameOf(found.get(change.intoId)) : change.title;
            return `Put these ${change.pageIds.length} pages in “${name}”?`;
          }
          case "merge":
            return `Combine “${nameOf(second)}” into “${nameOf(first)}”?`;
        }
      };
      return [
        {
          id,
          kind: change.kind,
          state,
          pages: ids.map((one) => ({ id: one, title: nameOf(found.get(one)) })),
          text: text(),
          reason: isQuestion(change) ? change.reason : null,
          at: createdAt.toISOString(),
        },
      ];
    });
  }
  const mine = (principal: Principal, id: string) =>
    and(eq(noteUpkeep.userId, principal.userId), eq(noteUpkeep.id, id));
  const settle = async (
    tx: Database,
    principal: Principal,
    id: string,
    from: Saved["state"],
    to: Saved["state"],
    more: { before?: Record<string, unknown> } = {},
  ) => {
    const [row] = await tx
      .update(noteUpkeep)
      .set({ state: to, settledAt: to === "waiting" ? null : now(), ...more })
      .where(and(mine(principal, id), eq(noteUpkeep.state, from)))
      .returning();
    return row;
  };
  const get = async (tx: Database, principal: Principal, id: string) => {
    const [row] = await tx.select().from(noteUpkeep).where(mine(principal, id));
    if (!row) throw new AppError("not_found", "That was not found.");
    return row;
  };
  const one = async (principal: Principal, id: string) => {
    const [row] = await db.select().from(noteUpkeep).where(mine(principal, id));
    const [item] = row ? await shown(principal, [row]) : [];
    return item ?? null;
  };
  const asked = async (tx: Database, userId: string) => {
    const rows = await tx
      .select({ id: noteUpkeep.id })
      .from(noteUpkeep)
      .where(
        and(
          eq(noteUpkeep.userId, userId),
          inArray(sql`${noteUpkeep.change}->>'kind'`, [...questions]),
          gte(noteUpkeep.createdAt, new Date(now().getTime() - day)),
        ),
      );
    return rows.length;
  };

  return {
    /** What it asks, and what it did lately. */
    async list(principal: Principal): Promise<NoteUpkeep> {
      const some = (which: SQL | undefined, most: number) =>
        db
          .select()
          .from(noteUpkeep)
          .where(and(eq(noteUpkeep.userId, principal.userId), which))
          .orderBy(desc(noteUpkeep.createdAt), noteUpkeep.id)
          .limit(most);
      const since = new Date(now().getTime() - shownDays * day);
      const [waiting, done] = await Promise.all([
        some(eq(noteUpkeep.state, "waiting"), listed),
        some(and(eq(noteUpkeep.state, "done"), gte(noteUpkeep.createdAt, since)), 200),
      ]);
      return { questions: await shown(principal, waiting), done: await shown(principal, done) };
    },

    /** What there is to do, so a night costs one look instead of reading every page. */
    async work(principal: Principal, since: Date): Promise<NoteUpkeepWork> {
      const own = and(
        visiblePages(principal),
        // Its work is for agents, so what the person keeps from them is left out for everyone.
        eq(notePages.private, false),
        isNull(notePages.trashedAt),
        eq(notePages.template, false),
      );
      const settled = new Set(
        (
          await db
            .select({ key: noteUpkeep.key })
            .from(noteUpkeep)
            .where(eq(noteUpkeep.userId, principal.userId))
        ).map(({ key }) => key),
      );
      const start = sql<string>`left(${notePages.searchText}, ${sql.raw(String(begins))})`;
      const untitled = await db
        .select({ id: notePages.id, begins: start })
        .from(notePages)
        .where(
          and(own, sql`btrim(${notePages.title}) = ''`, sql`length(${notePages.searchText}) > 20`),
        )
        .orderBy(desc(notePages.updatedAt))
        .limit(listed * 2);
      const changed = await db
        .select()
        .from(notePages)
        .where(and(own, gte(notePages.updatedAt, since)))
        .orderBy(desc(notePages.updatedAt))
        .limit(looked);
      const named = (
        await db
          .select({ id: notePages.id, title: notePages.title })
          .from(notePages)
          .where(and(own, isNull(notePages.day)))
          .orderBy(desc(notePages.updatedAt))
          .limit(2000)
      ).filter(({ title }) => isNoteNameable(title));
      const links = changed.length
        ? await db
            .select({ pageId: noteLinks.pageId, targetId: noteLinks.targetId })
            .from(noteLinks)
            .where(
              inArray(
                noteLinks.pageId,
                changed.map(({ id }) => id),
              ),
            )
        : [];
      const linked = new Set(links.map(({ pageId, targetId }) => `${pageId}:${targetId}`));
      const mentions: NoteUpkeepWork["mentions"] = [];
      for (const page of changed) {
        const text = page.searchText.toLowerCase();
        for (const to of named) {
          if (mentions.length >= listed) break;
          if (
            to.id === page.id ||
            linked.has(`${page.id}:${to.id}`) ||
            settled.has(`link:${page.id}:${to.id}`) ||
            !text.includes(to.title.trim().toLowerCase()) ||
            !noteMentionPlaces(page.blocks, to.title).length
          )
            continue;
          mentions.push({
            pageId: page.id,
            title: nameOf(page),
            toPageId: to.id,
            toTitle: to.title,
          });
        }
      }
      const above = await pages(
        principal,
        changed.flatMap(({ parentId }) => (parentId ? [parentId] : [])),
      );
      return {
        untitled: untitled.filter(({ id }) => !settled.has(`title:${id}`)).slice(0, listed),
        mentions,
        empty: changed
          .flatMap((page) => {
            const parent = above.get(page.parentId ?? "");
            const fields = (parent?.fields ?? []).filter(
              ({ id }) =>
                page.properties[id] === undefined && !settled.has(`fill:${page.id}:${id}`),
            );
            return parent?.kind === "collection" && fields.length && page.searchText.trim()
              ? [{ pageId: page.id, title: nameOf(page), collection: nameOf(parent), fields }]
              : [];
          })
          .slice(0, listed),
        changed: changed.slice(0, listed).map(({ id, title, parentId, searchText }) => ({
          id,
          title,
          parentId,
          begins: searchText.slice(0, begins),
        })),
        questionsLeft: Math.max(0, noteUpkeepQuestionsPerDay - (await asked(db, principal.userId))),
      };
    },

    async tidy(change: NoteUpkeepChange, context: Context): Promise<NoteUpkeepResult> {
      const { principal } = context;
      const question = isQuestion(change);
      try {
        const id = await whole(principal, async ({ tx, pages, check, apply }) => {
          const found = await pages(principal, pagesOf(change), true);
          if (question) {
            await check(change, found, principal);
            if ((await asked(tx, principal.userId)) >= noteUpkeepQuestionsPerDay)
              throw new Skip("The person has had today’s questions. Ask on another day.");
          }
          const [row] = await tx
            .insert(noteUpkeep)
            .values({
              userId: principal.userId,
              key: keyOf(change),
              change,
              state: question ? "waiting" : "done",
              createdAt: now(),
            })
            .onConflictDoNothing()
            .returning();
          if (!row) throw new Skip("This was done, asked or put back before. Leave it.");
          if (!question) {
            const before = await apply(change, found, context);
            await tx.update(noteUpkeep).set({ before }).where(eq(noteUpkeep.id, row.id));
          }
          return row.id;
        });
        const item = await one(principal, id);
        return { state: question ? "waiting" : "done", ...(item && { item }) };
      } catch (error) {
        if (error instanceof Skip) return { state: "skipped", why: error.message };
        throw error;
      }
    },

    /** The person's yes or no. A no is kept, so it is never asked again. */
    async answer(id: string, yes: boolean, context: Context): Promise<NoteUpkeepItem | null> {
      const { principal } = context;
      if (principal.actorType !== "user")
        throw new AppError(
          "forbidden",
          "Only the person can answer this. Ask them to do it in nohmi.",
        );
      const to = yes ? "done" : "kept";
      try {
        await whole(principal, async ({ tx, pages, check, apply }) => {
          const { state, change } = await get(tx, principal, id);
          // The same answer sent twice is one answer. Another device's is not this one.
          if (state === to) return;
          if (state !== "waiting" || !isQuestion(change))
            throw new AppError("conflict", "This was answered already.");
          if (!yes) return void (await settle(tx, principal, id, "waiting", to));
          const found = await pages(principal, pagesOf(change), true);
          await check(change, found, principal);
          const before = await apply(change, found, context);
          await settle(tx, principal, id, "waiting", to, { before });
        });
      } catch (error) {
        if (!(error instanceof Skip)) throw error;
        // The pages changed so that it can't be done any more, so it is not asked any more.
        await settle(db, principal, id, "waiting", "kept");
        throw new AppError("conflict", error.message);
      }
      return one(principal, id);
    },

    /** Puts back what it did. A question answered a moment ago is asked again; later it is a no. */
    async undo(id: string, context: Context): Promise<NoteUpkeepItem | null> {
      const { principal } = context;
      await whole(principal, async ({ tx, pages, undo }) => {
        const row = await get(tx, principal, id);
        const question = isQuestion(row.change);
        if (question && principal.actorType !== "user")
          throw new AppError("forbidden", "The person answered this, so only they can undo it.");
        if (row.state === "undone") return;
        if (row.state === "waiting") throw new AppError("conflict", "There is nothing to undo.");
        const again = question && (row.settledAt?.getTime() ?? 0) > now().getTime() - 2 * 60_000;
        if (row.state === "done")
          await undo(row, await pages(principal, pagesOf(row.change), true), context);
        else if (!again) return;
        await settle(tx, principal, id, row.state, again ? "waiting" : "undone");
      });
      return one(principal, id);
    },
  };
}
export type NoteUpkeepService = ReturnType<typeof createNoteUpkeep>;
