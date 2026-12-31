import { resolve } from "node:path";
import {
  auditEvents,
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  goals,
  mailThreads,
  migrateDatabase,
  notePages,
  noteVersions,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createNoteInputSchema,
  editNoteInputSchema,
  type NoteBlock,
  noteListQuerySchema,
  saveNoteInputSchema,
  updateNoteInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { registerNotesRoutes } from "../routes/notes.js";
import type { AppEnv, Principal } from "../types.js";
import { createNoteRecords } from "./records.js";
import { createNotesService } from "./service.js";

const everything: AccessScope[] = [
  "notes:read",
  "notes:write",
  "tasks:read",
  "goals:read",
  "calendar:read",
  "mail:read",
  "finances:read",
];
const absent = "99999999-9999-4999-8999-999999999999";
const text = (id: string, words: string): NoteBlock => ({
  id,
  type: "text",
  text: words,
  indent: 0,
});

describe.sequential("notes", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = new Date("2026-12-25T12:00:00.000Z");
  const people: string[] = [];
  const as = (
    who: "user" | "agent" = "user",
    person = 0,
    scopes: AccessScope[] = everything,
  ): { principal: Principal; requestId: string } => ({
    principal: {
      actorId: people[person] as string,
      actorType: who,
      scopes: new Set(scopes),
      userId: people[person] as string,
    },
    requestId: "notes-test",
  });
  const service = () => createNotesService({ db: database.db, now: () => clock });
  const later = (minutes: number) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
  };
  const create = (input: object, context = as()) =>
    service().create(createNoteInputSchema.parse(input), context);
  const update = (id: string, input: object, context = as()) =>
    service().update(id, updateNoteInputSchema.parse(input), context);
  const save = (id: string, input: object, context = as()) =>
    service().save(id, saveNoteInputSchema.parse(input), context);
  const list = async (query: object = {}, context = as()) =>
    (await service().list(context.principal, noteListQuerySchema.parse(query))).pages.map(
      ({ title }) => title,
    );

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    for (const email of ["one@example.com", "two@example.com"]) {
      const [user] = await database.db
        .insert(users)
        .values({ displayName: "A", email, passwordHash: "x", planningTimezone: "America/Chicago" })
        .returning();
      people.push(user?.id as string);
    }
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(notePages);
    await database.db.delete(auditEvents);
  });

  it("makes pages from Markdown and HTML, once each, and reads them back", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const page = await create({ id, markdown: "# Trip\n\nPack **light**\n\n- [ ] Tickets" });
    expect(page).toMatchObject({
      id,
      title: "Trip",
      preview: "Pack light Tickets",
      revision: 1,
      editedBy: "user",
      path: [],
      blocks: [{ type: "text" }, { type: "todo", checked: false }],
    });
    // A retry finds the page; another person's id is not found.
    expect((await create({ id, title: "Again" })).title).toBe("Trip");
    await expect(create({ id }, as("user", 1))).rejects.toThrow("not found");
    const child = await create({ parentId: id, title: "Keep", html: "<h1>Head</h1><p>in</p>" });
    expect(child).toMatchObject({ title: "Keep", path: [{ id, title: "Trip" }] });
    expect(child.blocks.map(({ type }) => type)).toEqual(["heading", "text"]);
    expect((await service().get(as().principal, id)).childCount).toBe(1);
    await expect(create({ markdown: "-\n".repeat(2_001) })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("lists by recency, name, kind, place and words", async () => {
    const a = await create({ title: "Beta", markdown: "about 50% of it" });
    later(1);
    await create({ title: "alpha", parentId: a.id });
    later(1);
    await create({ title: "Books", kind: "collection" });
    expect(await list()).toEqual(["Books", "alpha", "Beta"]);
    expect(await list({ view: "all" })).toEqual(["alpha", "Beta", "Books"]);
    expect(await list({ view: "collections" })).toEqual(["Books"]);
    expect(await list({ parentId: "none" })).toEqual(["Books", "Beta"]);
    expect(await list({ parentId: a.id })).toEqual(["alpha"]);
    expect(await list({ q: "50%" })).toEqual(["Beta"]);
    expect(await list({ q: "5_%" })).toEqual([]);
    await create({ title: "Other", markdown: "a book on alpha" });
    expect(await list({ q: "alpha" })).toEqual(["alpha", "Other"]);
    const page = await service().list(as().principal, noteListQuerySchema.parse({ limit: 2 }));
    expect([page.pages.length, page.nextOffset]).toEqual([2, 2]);
    expect(await list({}, as("user", 1))).toEqual([]);
  });

  it("orders old pins before the first offset, keeping search relevance independent", async () => {
    const old = await create({ title: "Agenda" });
    await update(old.id, { pinned: true });
    later(1);
    await database.db.insert(notePages).values(
      Array.from({ length: 100 }, (_, i) => ({
        userId: as().principal.userId,
        title: `Agenda ${i}`,
        updatedAt: clock,
      })),
    );
    const front = await service().list(as().principal, noteListQuerySchema.parse({}));
    expect(front.pages[0]?.id).toBe(old.id);
    expect(front.nextOffset).toBe(100);
    const tail = await list({ offset: 100 });
    expect(new Set([...front.pages.map((p) => p.title), ...tail]).size).toBe(101);
    expect(await list({ q: "Agenda", limit: 1 })).not.toContain("Agenda");
    await update(old.id, { pinned: false });
    expect((await service().get(as().principal, old.id)).pinnedAt).toBeNull();
  });

  it("matches every accepted search word, including the thirteenth", async () => {
    const q = "agenda march april may june july august september october november december january";
    await create({ title: "Planning", markdown: q });
    expect(await list({ q })).toEqual(["Planning"]);
    expect(await list({ q: q + "  Reykjavik" })).toEqual([]);
    await create({ title: "Reykjavik", markdown: q });
    expect(await list({ q: q + "  Reykjavik" })).toEqual(["Reykjavik"]);
  });

  it("rejects new ambiguous choice labels but keeps legacy IDs readable and repairable", async () => {
    const field = {
      id: "owner",
      type: "select" as const,
      name: "Owner",
      options: [
        { id: "a", name: "Maria" },
        { id: "b", name: " maria " },
      ],
    };
    expect(createNoteInputSchema.safeParse({ fields: [field] }).success).toBe(false);
    expect(updateNoteInputSchema.safeParse({ fields: [field] }).success).toBe(false);
    const page = await create({ kind: "collection" });
    await database.db
      .update(notePages)
      .set({ fields: [field] })
      .where(eq(notePages.id, page.id));
    const child = await create({ parentId: page.id, properties: { owner: "b" } });
    expect((await service().get(as().principal, page.id)).fields).toEqual([field]);
    await update(page.id, {
      fields: [{ ...field, options: [field.options[0], { id: "b", name: "Maria C." }] }],
    });
    expect((await service().get(as().principal, child.id)).properties.owner).toBe("b");
  });

  it("saves from the revision it started at, and refuses a stale one", async () => {
    const page = await create({ title: "A", blocks: [text("a", "one")] });
    const saved = await save(page.id, {
      baseRevision: 1,
      title: "A",
      blocks: [text("a", "two")],
    });
    expect(saved).toMatchObject({ revision: 2, preview: "two" });
    await expect(save(page.id, { baseRevision: 1, title: "A", blocks: [] })).rejects.toMatchObject({
      code: "conflict",
      details: { revision: 2 },
    });
    // The same words again are not another revision.
    expect(
      (await save(page.id, { baseRevision: 2, title: "A", blocks: [text("a", "two")] })).revision,
    ).toBe(2);
    await expect(
      save(page.id, { baseRevision: 2, title: "A", blocks: [] }, as("user", 1)),
    ).rejects.toThrow("not found");
  });

  it("keeps versions at a sensible pace, and puts one back so it can be undone", async () => {
    const page = await create({ title: "A", blocks: [text("a", "first")] });
    let revision = 1;
    const type = async (words: string, who: "user" | "agent" = "user") => {
      const saved = await save(
        page.id,
        { baseRevision: revision, title: "A", blocks: [text("a", words)] },
        as(who),
      );
      revision = saved.revision;
    };
    await type("second");
    later(1);
    await type("third");
    const revisions = async () =>
      (await service().versions(as().principal, page.id)).map((version) => version.revision);
    expect(await revisions()).toEqual([1]);
    await type("agent", "agent");
    expect(await revisions()).toEqual([3, 1]);
    later(11);
    await type("agent again", "agent");
    expect(await revisions()).toEqual([4, 3, 1]);
    const [, before] = await service().versions(as().principal, page.id);
    expect(before).toMatchObject({ preview: "third", editedBy: "user" });
    const restored = await service().restoreVersion(page.id, before?.id as string, as());
    expect(restored).toMatchObject({ preview: "third", editedBy: "user", revision: 6 });
    expect(await revisions()).toEqual([5, 4, 3, 1]);
    await expect(service().version(as().principal, page.id, absent)).rejects.toThrow("version");
    for (let index = 0; index < 52; index += 1) {
      later(11);
      revision = (await service().get(as().principal, page.id)).revision;
      await type(`v${index}`);
    }
    expect(await revisions()).toHaveLength(50);
    const log = await database.db.select().from(auditEvents);
    expect(JSON.stringify(log)).not.toMatch(/third|agent again/);
  });

  it("edits by block id under a lock", async () => {
    const page = await create({ title: "A", markdown: "- [ ] a\n\nb" });
    const edit = (edits: object[], context = as("agent")) =>
      service().edit(page.id, editNoteInputSchema.parse({ edits }), context);
    const [todo, words] = page.blocks;
    const edited = await edit([
      { action: "check", blockId: todo?.id, checked: true },
      { action: "add", markdown: "c" },
      { action: "remove", blockId: words?.id },
    ]);
    expect(edited).toMatchObject({ editedBy: "agent", preview: "a c", revision: 2 });
    await expect(edit([{ action: "remove", blockId: "nope" }])).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(edit([{ action: "add", markdown: "-\n".repeat(2_001) }])).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("hides private pages from agents, with everything under them", async () => {
    const page = await create({ title: "Diary", private: true, markdown: "secret" });
    const child = await create({ title: "Inner", parentId: page.id });
    expect(child.private).toBe(true);
    const open = await create({ title: "Open", markdown: `[x](nohmi:page/${page.id})` });
    const agent = as("agent");
    expect(await list({}, agent)).toEqual(["Open"]);
    expect(await list({ q: "secret" }, agent)).toEqual([]);
    for (const attempt of [
      () => service().get(agent.principal, child.id),
      () => service().versions(agent.principal, page.id),
      () => service().trash(page.id, agent),
      () => update(child.id, { title: "x" }, agent),
      () => create({ parentId: page.id }, agent),
    ])
      await expect(attempt()).rejects.toMatchObject({ code: "not_found" });
    const records = createNoteRecords(database.db);
    const ref = { kind: "page" as const, id: page.id };
    expect(await records.resolve(agent.principal, [ref])).toEqual([{ ...ref, state: "missing" }]);
    expect(await records.search(agent.principal, { q: "Diary" })).toEqual([]);
    await expect(create({ private: true }, agent)).rejects.toMatchObject({ code: "forbidden" });
    await expect(update(open.id, { private: true }, agent)).rejects.toMatchObject({
      code: "forbidden",
    });

    // Moving a page in makes it private; it can't be opened up while its parent is private.
    expect((await update(open.id, { parentId: child.id })).private).toBe(true);
    await expect(update(open.id, { private: false })).rejects.toMatchObject({ code: "conflict" });
    await update(page.id, { private: false });
    expect((await list({ view: "all" }, agent)).length).toBe(3);
    // A private page inside an open one leaves no trace, and the agent can't move it to Trash.
    await update(child.id, { private: true });
    expect((await service().get(agent.principal, page.id)).childCount).toBe(0);
    await expect(service().trash(page.id, agent)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("shows a page again without showing one inside it that was hidden on its own", async () => {
    const agent = as("agent");
    const health = await create({ title: "Health" });
    const inner = await create({ title: "Results", parentId: health.id, private: true });
    const plain = await create({ title: "Runs", parentId: health.id });
    await create({ title: "Scan", parentId: inner.id });
    await update(health.id, { private: true });
    expect(await list({ view: "all" }, agent)).toEqual([]);
    await update(health.id, { private: false });
    expect(await list({ view: "all" }, agent)).toEqual(["Health", "Runs"]);

    // Moving out of a hidden page, by hand or because it is in Trash, shows nothing by itself.
    await update(health.id, { private: true });
    expect((await update(plain.id, { parentId: null })).private).toBe(true);
    expect((await update(plain.id, { private: false })).private).toBe(false);
    const note = await create({ title: "Plan", parentId: health.id });
    await service().trash(note.id, as());
    later(1);
    await service().trash(health.id, as());
    expect(await service().restore(note.id, as())).toMatchObject({ parentId: null, private: true });
    expect((await update(note.id, { pinned: true })).private).toBe(true);
    expect(await list({ view: "all" }, agent)).toEqual(["Runs"]);
  });

  it("stores words with characters the database refuses, without them", async () => {
    const page = await create({ title: "a\0b", blocks: [text("a", "one\uD83D two\0")] });
    expect(page).toMatchObject({ title: "ab", blocks: [{ text: "one two" }] });
    expect(await list({ q: "one\0" })).toEqual(["ab"]);
  });

  it("moves pages without loops, and pins without calling it an edit", async () => {
    const a = await create({ title: "A" });
    const b = await create({ title: "B", parentId: a.id });
    await expect(update(a.id, { parentId: b.id })).rejects.toMatchObject({ code: "conflict" });
    await expect(update(a.id, { parentId: a.id })).rejects.toMatchObject({ code: "conflict" });
    await expect(update(a.id, { parentId: absent })).rejects.toMatchObject({ code: "not_found" });
    later(5);
    const pinned = await update(b.id, { pinned: true, parentId: null, icon: "🌱", color: "green" });
    expect(pinned).toMatchObject({ parentId: null, icon: "🌱", updatedAt: b.updatedAt });
    expect(pinned.pinnedAt).toBe(clock.toISOString());
    expect((await update(b.id, { pinned: false, title: "B2" })).revision).toBe(2);
  });

  it("moves a page and what is under it to Trash, brings it back, and deletes it for good", async () => {
    const a = await create({ title: "A" });
    const b = await create({ title: "B", parentId: a.id });
    const c = await create({ title: "C", parentId: b.id });
    await service().trash(c.id, as());
    later(1);
    await service().trash(b.id, as("agent"));
    later(1);
    const last = await create({ title: "D", parentId: a.id });
    await service().trash(a.id, as());
    expect((await service().get(as().principal, last.id)).trashedAt).toBe(clock.toISOString());
    expect((await service().trash(a.id, as())).trashedAt).toBe(clock.toISOString());
    expect(await list()).toEqual([]);
    expect(await list({ view: "trash" })).toEqual(["A", "B", "C"]);
    await expect(update(a.id, { pinned: true })).rejects.toThrow("Trash");
    await expect(create({ parentId: a.id })).rejects.toThrow("Trash");
    // Its own parent is still in Trash, so it comes back on its own, without what left earlier.
    expect(await service().restore(b.id, as())).toMatchObject({ parentId: null, trashedAt: null });
    expect(await list()).toEqual(["B"]);
    expect((await service().restore(b.id, as())).trashedAt).toBeNull();
    await expect(service().remove(b.id, as())).rejects.toMatchObject({ code: "conflict" });
    await expect(service().remove(a.id, as("agent"))).rejects.toMatchObject({ code: "forbidden" });
    await service().remove(a.id, as());
    await expect(service().get(as().principal, a.id)).rejects.toThrow("not found");
    expect(await database.db.select().from(noteVersions)).toEqual([]);
  });

  it("lists a collection once in the folded view, by the page inside it that changed last", async () => {
    const books = await create({ title: "Books", kind: "collection" });
    const secret = await create({ title: "Diary", kind: "collection", private: true });
    const kept = await create({ title: "Kept", parentId: books.id });
    later(1);
    const plan = await create({ title: "Plan" });
    await update(kept.id, { pinned: true });
    later(1);
    await create({ title: "Part", parentId: plan.id });
    later(1);
    const dune = await create({ title: "Dune", parentId: books.id });
    const changed = clock.toISOString();
    later(1);
    await create({ title: "Hidden", parentId: secret.id });
    expect(await list({ view: "folded" })).toEqual(["Kept", "Diary", "Books", "Part", "Plan"]);
    const { pages } = await service().list(
      as().principal,
      noteListQuerySchema.parse({ view: "folded" }),
    );
    expect(pages.map(({ newest }) => newest)).toEqual([
      null,
      expect.objectContaining({ title: "Hidden" }),
      { id: dune.id, title: "Dune", updatedAt: changed },
      null,
      null,
    ]);
    const agent = as("agent", 0, ["notes:read"]);
    expect(await list({ view: "folded" }, agent)).toEqual(["Kept", "Books", "Part", "Plan"]);
    // A search still finds every page, and Trash takes a page out of the count.
    expect(await list({ view: "folded", q: "dune" })).toEqual(["Dune"]);
    await service().trash(dune.id, as());
    expect(await list({ view: "folded" })).toEqual(["Kept", "Diary", "Part", "Plan", "Books"]);
    // A collection inside another is placed by its own pages.
    later(1);
    const poems = await create({ title: "Poems", kind: "collection", parentId: books.id });
    later(1);
    await create({ title: "Ode", parentId: poems.id });
    expect((await list({ view: "folded" })).slice(0, 2)).toEqual(["Kept", "Poems"]);
  });

  it("starts pages from a template or as a copy, and lists templates apart", async () => {
    const books = await create({
      title: "Books",
      kind: "collection",
      fields: [{ id: "s", name: "Read", type: "checkbox" }],
    });
    const plan = await create({
      title: "Review",
      icon: "book",
      color: "green",
      parentId: books.id,
      properties: { s: true },
      blocks: [text("a", "What went well")],
    });
    const before = plan.updatedAt;
    expect((await update(plan.id, { template: true })).template).toBe(true);
    expect((await service().get(as().principal, plan.id)).updatedAt).toBe(before);
    expect(await list({ view: "templates" })).toEqual(["Review"]);
    for (const query of [
      {},
      { view: "folded" },
      { view: "all" },
      { parentId: books.id },
      { q: "well" },
    ])
      expect(await list(query)).not.toContain("Review");
    expect((await service().get(as().principal, books.id)).childCount).toBe(0);

    const id = "22222222-2222-4222-8222-222222222222";
    const inside = { id, copyOf: plan.id, parentId: books.id, title: "Dune" };
    const made = await create(inside);
    expect(made).toMatchObject({
      id,
      title: "Dune",
      icon: plan.icon,
      color: "green",
      template: false,
      properties: { s: true },
      preview: "What went well",
      blocks: plan.blocks,
    });
    expect((await create({ ...inside, title: "Again" })).title).toBe("Dune");
    // Outside its collection a copy has no use for the collection's values.
    const loose = await create({ copyOf: plan.id });
    expect(loose).toMatchObject({ title: "Review", parentId: null, properties: {} });
    expect(createNoteInputSchema.safeParse({ copyOf: plan.id, markdown: "x" }).success).toBe(false);
    expect(createNoteInputSchema.safeParse({ copyOf: plan.id, kind: "collection" }).success).toBe(
      false,
    );

    // What is hidden stays hidden in its copy, and an agent can't copy what it can't see.
    const diary = await create({ title: "Diary", private: true });
    expect((await create({ copyOf: diary.id })).private).toBe(true);
    // So does a copy of one that is hidden only by the page above it.
    const kid = await create({ title: "Kid", parentId: diary.id });
    expect((await create({ copyOf: kid.id })).private).toBe(true);
    await expect(create({ copyOf: diary.id }, as("agent"))).rejects.toThrow("not found");
    await expect(create({ copyOf: plan.id }, as("user", 1))).rejects.toThrow("not found");
    // A template in Trash is listed there.
    await service().trash(plan.id, as());
    expect(await list({ view: "trash" })).toEqual(["Review"]);
    expect(await list({ view: "templates" })).toEqual([]);
  });

  it("keeps one page for each day, hidden from agents until the person shows one", async () => {
    const { principal } = as();
    const day = "2026-12-25";
    const found = await service().day(principal, day);
    expect(found).toMatchObject({
      day,
      made: false,
      start: { title: "Friday, December 25", private: true, blocks: [] },
    });
    expect(await list()).toEqual([]);
    const made = await create({ day, ...found.start });
    expect(made).toMatchObject({ id: found.id, day, private: true });
    // Begun on another device too, it is still one page.
    expect((await create({ day, title: "Other" })).title).toBe("Friday, December 25");
    expect(await service().day(principal, day)).toMatchObject({ id: found.id, made: true });
    expect((await service().day(as("user", 1).principal, day)).id).not.toBe(found.id);
    // It is in Recent, but not among the pages the person arranges.
    expect(await list()).toEqual(["Friday, December 25"]);
    expect(await list({ view: "all", parentId: "none" })).toEqual([]);
    expect(await list({ view: "days" }, as("agent"))).toEqual([]);

    await update(made.id, { private: false });
    const next = await service().day(principal, "2026-12-26");
    expect(next.start.private).toBe(false);
    later(1);
    await create({ day: next.day, ...next.start });
    expect(await list({ view: "days" })).toEqual(["Saturday, December 26", "Friday, December 25"]);

    await expect(update(made.id, { template: true })).rejects.toThrow("can’t be a template");
    await expect(create({ day }, as("agent"))).rejects.toThrow("Only the person");
    await expect(service().day(as("agent").principal, day)).rejects.toThrow("Only the person");
    await expect(create({ day, parentId: made.id })).rejects.toThrow("at the top");
  });

  it("checks a page's values against its collection", async () => {
    const fields = [
      { id: "s", name: "Status", type: "select", options: [{ id: "o", name: "Open" }] },
      { id: "n", name: "Pages", type: "number" },
    ];
    const books = await create({ title: "Books", kind: "collection", fields });
    const book = await create({ title: "One", parentId: books.id, properties: { s: "o" } });
    expect((await update(book.id, { properties: { n: 3, s: null } })).properties).toEqual({ n: 3 });
    for (const [properties, message] of [
      [{ n: "3" }, "needs a number"],
      [{ s: "x" }, "one of its choices"],
      [{ z: 1 }, "no field"],
    ] as const)
      await expect(update(book.id, { properties })).rejects.toThrow(message);
    // Dropping a field hides its values and keeps them.
    await update(books.id, { fields: fields.slice(0, 1), view: { layout: "board", groupBy: "s" } });
    expect((await service().get(as().principal, book.id)).properties).toEqual({ n: 3 });
    expect((await service().get(as().principal, books.id)).view).toEqual({
      layout: "board",
      groupBy: "s",
      sortBy: "edited",
      descending: true,
    });
  });

  it("shows records as they are now, to those who may read them", async () => {
    const userId = people[0] as string;
    const { db } = database;
    const one = async <T>(rows: Promise<T[]>) => (await rows)[0] as T & { id: string };
    const listed = await one(
      db.insert(taskLists).values({ userId, name: "Home", normalizedName: "home" }).returning(),
    );
    const project = await one(
      db
        .insert(taskProjects)
        .values({ userId, listId: listed.id, name: "Move", normalizedName: "move" })
        .returning(),
    );
    const task = await one(
      db
        .insert(reminders)
        .values({
          userId,
          title: "Pay rent",
          kind: "task",
          taskLifecycle: "open",
          taskRevision: 1,
          taskListId: listed.id,
          taskProjectId: project.id,
          dueAt: new Date("2027-01-01T05:00:00Z"),
        })
        .returning(),
    );
    const goal = await one(
      db.insert(goals).values({ userId, title: "Run 5k", progress: 40 }).returning(),
    );
    const account = await one(
      db
        .insert(calendarAccounts)
        .values({
          userId,
          provider: "google",
          email: "one@example.com",
          label: "One",
        })
        .returning(),
    );
    const calendar = await one(
      db
        .insert(calendars)
        .values({
          userId,
          accountId: account.id,
          name: "Main",
          provider: "google",
          timezone: "UTC",
        })
        .returning(),
    );
    const event = await one(
      db
        .insert(calendarEvents)
        .values({
          userId,
          calendarId: calendar.id,
          provider: "google",
          title: "Dentist",
          startsAt: new Date("2030-01-02T21:00:00Z"),
          endsAt: new Date("2030-01-02T22:00:00Z"),
          timezone: "America/Chicago",
        })
        .returning(),
    );
    // At home the event is on January 2, though its evening is the next day elsewhere.
    const held = (day: string, scopes?: AccessScope[]) =>
      service()
        .day(as("user", 0, scopes).principal, day)
        .then(({ start }) => start.blocks.map((block) => "record" in block && block.record));
    expect(await held("2030-01-02")).toEqual([{ kind: "event", id: event.id }]);
    expect(await held("2030-01-03")).toEqual([]);
    expect(await held("2030-01-02", ["notes:read"])).toEqual([]);
    await db
      .update(reminders)
      .set({ dueAt: new Date("2030-01-03T03:00:00Z") })
      .where(eq(reminders.id, task.id));
    expect(await held("2030-01-02")).toEqual([
      { kind: "event", id: event.id },
      { kind: "task", id: task.id },
    ]);
    await db.update(reminders).set({ dueAt: task.dueAt }).where(eq(reminders.id, task.id));
    const mail = await one(
      db
        .insert(mailThreads)
        .values({
          userId,
          accountId: account.id,
          provider: "google",
          remoteThreadId: "r1",
          subject: "Lease",
          snippet: "",
          bodyText: "",
          from: { name: "Sam", address: "sam@example.com" },
          to: [],
          remoteMailboxIds: [],
          receivedAt: clock,
        })
        .returning(),
    );
    const money = await one(
      db
        .insert(financeAccounts)
        .values({ userId, provider: "manual", institution: "Bank", name: "Checking" })
        .returning(),
    );
    const refs = [
      { kind: "task" as const, id: task.id },
      { kind: "project" as const, id: project.id },
      { kind: "goal" as const, id: goal.id },
      { kind: "event" as const, id: event.id },
      { kind: "mail" as const, id: mail.id },
      { kind: "account" as const, id: money.id },
      { kind: "task" as const, id: absent },
    ];
    const records = createNoteRecords(db);
    const shown = await records.resolve(as().principal, refs);
    expect(
      shown.map((item) =>
        item.state === "ok" ? [item.title, item.detail, item.done] : item.state,
      ),
    ).toEqual([
      ["Pay rent", "Due Dec 31", false],
      ["Move", "1 open", false],
      ["Run 5k", "40%", false],
      ["Dentist", "Wed, Jan 2, 3:00 PM", false],
      ["Lease", "Sam", false],
      ["Checking", "Bank", false],
      "missing",
    ]);
    // Without the permission only the kind shows, and another person sees nothing at all.
    expect(
      (await records.resolve(as("agent", 0, ["notes:read"]).principal, refs)).map((r) => r.state),
    ).toEqual(Array(7).fill("no_access"));
    expect(
      (await records.resolve(as("user", 1).principal, refs)).every((r) => r.state === "missing"),
    ).toBe(true);
    expect((await records.search(as().principal, { q: "pay" })).map((r) => r.kind)).toEqual([
      "task",
    ]);
    expect(await records.search(as().principal, { q: "", kind: "goal" })).toHaveLength(1);

    const page = await create({
      title: "Move plan",
      blocks: [{ id: "a", type: "record", record: refs[0], indent: 0 }],
    });
    const about = async (context = as()) =>
      (await service().about(context.principal, { kind: "task", id: task.id })).map((p) => p.title);
    expect(await about()).toEqual(["Move plan"]);
    expect(await about(as("user", 1))).toEqual([]);
    await save(page.id, { baseRevision: 1, title: "Move plan", blocks: [] });
    expect(await about()).toEqual([]);
  });

  it("shows what is one link away, with the sentences, and hides private pages from agents", async () => {
    const spot = await create({ title: "The shortlist", markdown: "Three places." });
    const link = `nohmi:page/${spot.id}`;
    later(1);
    const trip = await create({
      title: "Lisbon trip",
      markdown: `Alfama is pretty. [The shortlist](${link}) has prices.`,
    });
    later(1);
    await create({
      title: "Friday",
      private: true,
      markdown: `Sent [](${link}) to [](nohmi:page/${trip.id}).`,
    });
    later(1);
    await create({ title: "Places to eat", markdown: "Pick once the shortlist is settled." });
    await create({ title: "Lists", markdown: "Not these shortlists." });
    const around = async (id: string, context = as()) => {
      const { linked, mentioned, leads } = await service().connections(context.principal, id);
      const line = (page: (typeof linked)[number]) =>
        `${page.title}: ${page.places.map((at) => `${at.before}[${at.words}]${at.after}`)}`;
      return [linked.map(line), mentioned.map(line), leads.map(({ title }) => title)];
    };
    expect(await around(spot.id)).toEqual([
      ["Friday: Sent [The shortlist] to Lisbon trip.", "Lisbon trip: [The shortlist] has prices."],
      ["Places to eat: Pick once [the shortlist] is settled."],
      [],
    ]);
    expect((await around(spot.id, as("agent")))[0]).toEqual([
      "Lisbon trip: [The shortlist] has prices.",
    ]);
    expect((await around(trip.id))[2]).toEqual(["The shortlist"]);
    await expect(around(spot.id, as("user", 1))).rejects.toMatchObject({ code: "not_found" });
    // Whole words only, also when the title has marks a pattern would read.
    const art = await create({ title: "Art (old)" });
    await create({ title: "Older", markdown: `Hang the art (old) by [](nohmi:page/${spot.id}).` });
    await create({ title: "Newer", markdown: "A cart (old) and art (older)." });
    expect((await around(art.id))[1]).toEqual(["Older: Hang the [art (old)] by The shortlist."]);
  });

  it("serves the routes with their permissions", async () => {
    let context = as();
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", context.principal);
      c.set("requestId", "routes");
      await next();
    });
    app.onError((error, c) => errorResponse(error, c));
    registerNotesRoutes({
      app,
      notes: service(),
      records: createNoteRecords(database.db),
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: c.get("requestId") }),
    });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(`/v1/notes/${path}`, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      });
      const words = await response.text();
      return { status: response.status, body: words ? JSON.parse(words) : null };
    };
    const made = await call("POST", "pages", { title: "A", markdown: "one" });
    expect(made.status).toBe(201);
    const { id } = made.body.page;
    expect((await call("GET", `pages/${id}`)).body.page.title).toBe("A");
    expect((await call("GET", "pages?view=all")).body.pages).toHaveLength(1);
    expect(
      (await call("PUT", `pages/${id}/content`, { baseRevision: 1, title: "B", blocks: [] })).body
        .page.revision,
    ).toBe(2);
    expect(
      (await call("PUT", `pages/${id}/content`, { baseRevision: 1, title: "B", blocks: [] }))
        .status,
    ).toBe(409);
    expect((await call("PATCH", `pages/${id}`, { pinned: true })).body.page.pinnedAt).toBeTruthy();
    expect((await call("PATCH", `pages/${id}`, {})).status).toBe(400);
    // The person is told which limit a page went over.
    expect(
      (
        await call("PUT", `pages/${id}/content`, {
          baseRevision: 2,
          title: "B",
          blocks: Array.from({ length: 2_001 }, (_, at) => text(`b${at}`, "")),
        })
      ).body.error.message,
    ).toBe("A page holds up to 2000 blocks.");
    expect(
      (await call("POST", `pages/${id}/edits`, { edits: [{ action: "add", markdown: "x" }] })).body
        .page.blocks,
    ).toHaveLength(1);
    const { versions } = (await call("GET", `pages/${id}/versions`)).body;
    expect(versions).toHaveLength(1);
    expect((await call("GET", `pages/${id}/versions/${versions[0].id}`)).body.version.title).toBe(
      "A",
    );
    expect(
      (await call("POST", `pages/${id}/versions/${versions[0].id}/restore`)).body.page.title,
    ).toBe("A");
    const ref = { kind: "page", id };
    expect((await call("POST", "records", { records: [ref] })).body.records[0].state).toBe("ok");
    expect((await call("GET", "records?q=A&kind=page")).body.records).toHaveLength(1);
    expect((await call("GET", `about/page/${id}`)).body.pages).toEqual([]);
    expect((await call("GET", `pages/${id}/connections`)).body.connections).toEqual({
      linked: [],
      mentioned: [],
      leads: [],
    });
    expect((await call("GET", "pages/nope")).status).toBe(400);
    expect((await call("POST", `pages/${id}/trash`)).body.page.trashedAt).toBeTruthy();
    expect((await call("POST", `pages/${id}/restore`)).body.page.trashedAt).toBeNull();
    await call("POST", `pages/${id}/trash`);
    expect((await call("DELETE", `pages/${id}`)).status).toBe(204);

    context = as("agent", 0, ["notes:read"]);
    expect((await call("POST", "pages", { title: "x" })).status).toBe(403);
    expect((await call("POST", "records", { records: [] })).status).toBe(200);
    context = as("agent", 0, ["tasks:read"]);
    expect((await call("POST", "records", { records: [] })).status).toBe(403);
    expect((await call("GET", "pages")).status).toBe(403);
  });

  it("goes when the account goes", async () => {
    const [user] = await database.db
      .insert(users)
      .values({ displayName: "Gone", email: "gone@example.com", passwordHash: "x" })
      .returning();
    people.push(user?.id as string);
    const parent = await create({ title: "A" }, as("user", 2));
    await create({ title: "B", parentId: parent.id }, as("user", 2));
    await database.db.delete(users).where(eq(users.id, user?.id as string));
    expect(await database.db.select().from(notePages)).toEqual([]);
  });
});
