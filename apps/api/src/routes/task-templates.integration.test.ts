import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import type { TaskTemplate } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, asc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { createTaskTemplateService } from "../tasks/template-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerTaskTemplateRoutes } from "./task-templates.js";

const NY = "America/New_York";

describe.sequential("project templates", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let count = 0;

  async function one<T>(rows: PromiseLike<T[]>): Promise<T> {
    const [row] = await rows;
    if (!row) throw new Error("Fixture row was not created");
    return row;
  }
  async function person() {
    const user = await one(
      database.db
        .insert(users)
        .values({
          displayName: "Person",
          email: `template-${count++}@example.test`,
          passwordHash: "unused",
          planningTimezone: NY,
        })
        .returning(),
    );
    const list = await one(
      database.db
        .insert(taskLists)
        .values({ userId: user.id, name: "Travel", normalizedName: "travel" })
        .returning(),
    );
    return { userId: user.id, listId: list.id };
  }
  type Owner = Awaited<ReturnType<typeof person>>;
  type TaskInput = Partial<typeof reminders.$inferInsert> & { title: string };
  async function project(
    owner: Owner,
    tasks: TaskInput[],
    values: Partial<typeof taskProjects.$inferInsert> = {},
  ) {
    const name = `Trip ${count++}`;
    const row = await one(
      database.db
        .insert(taskProjects)
        .values({ ...owner, name, normalizedName: name.toLowerCase(), ...values })
        .returning(),
    );
    for (const [index, task] of tasks.entries())
      await database.db.insert(reminders).values({
        userId: owner.userId,
        kind: "task",
        taskLifecycle: "open",
        taskRevision: 1,
        taskListId: owner.listId,
        taskProjectId: row.id,
        createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
        ...task,
      });
    return row;
  }
  function session({ userId }: { userId: string }) {
    const app = new Hono<AppEnv>();
    const principal: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["tasks:read", "tasks:write"]),
    };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    registerTaskTemplateRoutes({
      app,
      mutationContext: () => ({ principal, requestId: randomUUID() }),
      templates: createTaskTemplateService({ db: database.db, now: () => new Date() }),
    });
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    };
    const save = async (projectId: string, id = randomUUID()) => {
      const result = await send("POST", "/v1/task-templates", { id, projectId });
      expect(result.status, JSON.stringify(result.body)).toBe(201);
      return result.body.template as TaskTemplate;
    };
    const copy = (templateId: string, body: Record<string, unknown>) =>
      send("POST", `/v1/task-templates/${templateId}/copies`, { id: randomUUID(), ...body });
    const undo = (copyId: string) => send("POST", `/v1/task-template-copies/${copyId}/undo`);
    return { send, save, copy, undo };
  }
  const tasksIn = (projectId: string) =>
    database.db
      .select()
      .from(reminders)
      .where(and(eq(reminders.taskProjectId, projectId), isNull(reminders.deletedAt)))
      .orderBy(asc(reminders.createdAt), asc(reminders.id));

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("saves a repeating task once, however many times it was done", async () => {
    const owner = await person();
    const api = session(owner);
    const first = randomUUID();
    const weekly = (date: string) => ({
      title: "Water the plants",
      dueAt: new Date(`${date}T17:00:00Z`),
      taskOccurrenceDate: date,
      taskRecurrence: {
        basis: "calendar" as const,
        endsOn: null,
        frequency: "weekly" as const,
        interval: 1,
        minuteOfDay: null,
        skippedDates: [],
        startsOn: "2026-12-07",
        timeZone: NY,
        weekdays: null,
      },
    });
    const done = { taskLifecycle: "completed" as const, completedAt: new Date() };
    const source = await project(owner, [
      { id: first, ...weekly("2026-12-07"), ...done },
      { title: "Buy a pot", dueAt: new Date("2026-12-09T17:00:00Z") },
      { ...weekly("2026-12-14"), ...done, taskSeriesId: first },
      { ...weekly("2026-12-21"), taskSeriesId: first },
    ]);
    const template = await api.save(source.id);
    expect(
      template.tasks.map((task: { title: string; dueInDays: number | null }) => [
        task.title,
        task.dueInDays,
      ]),
    ).toEqual([
      ["Water the plants", 0],
      ["Buy a pot", 2],
    ]);
  });

  it("keeps the work and its spacing, and leaves out who, when and private time", async () => {
    const owner = await person();
    const api = session(owner);
    const source = await project(
      owner,
      [
        {
          title: "Book flights",
          notes: "Window seat",
          taskWhy: "Cheaper early",
          estimateMinutes: 45,
          tags: ["travel"],
          priority: "high",
          // 5 PM in New York on February 20, already the 20th at 22:00 UTC.
          dueAt: new Date("2027-02-20T22:00:00Z"),
          taskLifecycle: "completed",
          status: "completed",
          completedAt: new Date(),
          completedByUserId: owner.userId,
          assigneeUserId: owner.userId,
          scheduledAt: new Date("2027-02-19T15:00:00Z"),
          activeReminder: true,
        },
        { title: "Pack" },
        {
          title: "Not doing",
          taskLifecycle: "cancelled",
          status: "cancelled",
          taskCancelledAt: new Date(),
        },
        { title: "Gone", deletedAt: new Date() },
      ],
      { targetDate: "2027-03-02", why: "Rest", notes: "Two weeks" },
    );
    const id = randomUUID();
    const template = await api.save(source.id, id);
    expect(template).toMatchObject({ id, anchor: "end", why: "Rest", notes: "Two weeks" });
    expect(template.tasks).toEqual([
      {
        title: "Book flights",
        notes: "Window seat",
        why: "Cheaper early",
        priority: "high",
        estimateMinutes: 45,
        tags: ["travel"],
        dueInDays: -10,
        dueMinute: 1020,
      },
      expect.objectContaining({ title: "Pack", dueInDays: null, dueMinute: null }),
    ]);
    // A retried save finds the same template.
    expect((await api.save(source.id, id)).id).toBe(id);
    expect((await api.send("GET", "/v1/task-templates")).body.templates).toHaveLength(1);

    // The copy lands ten days before the new finish, at 5 PM local across the clock change.
    const result = await api.copy(id, { listId: owner.listId, name: "Spring", date: "2027-04-01" });
    expect(result.status, JSON.stringify(result.body)).toBe(201);
    const { projectId, taskCount } = result.body.copy;
    expect(taskCount).toBe(2);
    const made = await tasksIn(projectId);
    expect(made.map((task) => task.title)).toEqual(["Book flights", "Pack"]);
    expect(made[0]).toMatchObject({
      dueAt: new Date("2027-03-22T21:00:00Z"),
      timezone: NY,
      taskLifecycle: "open",
      completedAt: null,
      completedByUserId: null,
      assigneeUserId: null,
      scheduledAt: null,
      activeReminder: false,
    });
    expect(made[1]).toMatchObject({ dueAt: null, timezone: null });
    const [target] = await database.db
      .select()
      .from(taskProjects)
      .where(eq(taskProjects.id, projectId));
    expect(target).toMatchObject({ name: "Spring", targetDate: "2027-04-01", why: "Rest" });
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, projectId)),
    ).toHaveLength(1);
  });

  it("makes one Project from repeated or simultaneous requests", async () => {
    const owner = await person();
    const api = session(owner);
    const source = await project(owner, [
      { title: "Start", dueAt: new Date("2027-01-04T17:00:00Z") },
      { title: "Later", dueAt: new Date("2027-01-07T17:00:00Z") },
    ]);
    const template = await api.save(source.id);
    expect(template.anchor).toBe("start");
    expect(template.tasks.map((task) => task.dueInDays)).toEqual([0, 3]);
    const input = { id: randomUUID(), listId: owner.listId, name: "Twice", date: "2027-02-01" };
    const results = await Promise.all([api.copy(template.id, input), api.copy(template.id, input)]);
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect(results[0]?.body).toEqual(results[1]?.body);
    expect(await tasksIn(results[0]?.body.copy.projectId)).toHaveLength(2);
    expect((await api.copy(template.id, { ...input, date: null })).status).toBe(409);
    // Another copy with a taken name makes nothing at all.
    const before = await database.db.$count(reminders, eq(reminders.userId, owner.userId));
    expect((await api.copy(template.id, { ...input, id: randomUUID() })).status).toBe(409);
    expect(await database.db.$count(reminders, eq(reminders.userId, owner.userId))).toBe(before);
    // Without a date every task is undated.
    const undated = await api.copy(template.id, { listId: owner.listId, name: "Someday" });
    expect((await tasksIn(undated.body.copy.projectId)).map((task) => task.dueAt)).toEqual([
      null,
      null,
    ]);
  });

  it("changes later copies only", async () => {
    const owner = await person();
    const api = session(owner);
    const template = await api.save((await project(owner, [{ title: "Old" }])).id);
    const first = await api.copy(template.id, { listId: owner.listId, name: "First" });
    const change = (body: unknown) => api.send("PATCH", `/v1/task-templates/${template.id}`, body);
    const edited = await change({ expectedRevision: 1, tasks: [{ title: "New" }, { title: "B" }] });
    expect(edited.body.template).toMatchObject({ revision: 2, tasks: [{ title: "New" }, {}] });
    expect((await change({ expectedRevision: 1, name: "Stale" })).status).toBe(409);
    const second = await api.copy(template.id, { listId: owner.listId, name: "Second" });
    const titles = async (result: typeof first) =>
      (await tasksIn(result.body.copy.projectId)).map((task) => task.title);
    expect(await titles(first)).toEqual(["Old"]);
    expect(await titles(second)).toEqual(["New", "B"]);
    // This template has no dates, so a date cannot silently do nothing.
    expect(
      (await api.copy(template.id, { listId: owner.listId, name: "C", date: "2027-01-01" })).status,
    ).toBe(400);
    expect((await change({ expectedRevision: 2, deleted: true })).status).toBe(200);
    expect((await api.send("GET", "/v1/task-templates")).body.templates).toEqual([]);
    expect((await api.copy(template.id, { listId: owner.listId, name: "D" })).status).toBe(404);
    expect((await change({ expectedRevision: 3, deleted: false })).status).toBe(200);
    expect((await api.send("GET", "/v1/task-templates")).body.templates).toHaveLength(1);
    expect(await titles(first)).toEqual(["Old"]);
  });

  it("undoes an untouched copy and keeps work already done in one", async () => {
    const owner = await person();
    const api = session(owner);
    const source = await project(owner, [{ title: "A" }, { title: "B" }]);
    const template = await api.save(source.id);
    const clean = (await api.copy(template.id, { listId: owner.listId, name: "Clean" })).body.copy;
    const removed = { removedTasks: 2, keptTasks: 0, projectRemoved: true };
    expect((await api.undo(clean.id)).body.undo).toEqual(removed);
    expect((await api.undo(clean.id)).body.undo).toEqual(removed);
    // The name is free again.
    const used = (await api.copy(template.id, { listId: owner.listId, name: "Clean" })).body.copy;
    const [task] = await tasksIn(used.projectId);
    await database.db
      .update(reminders)
      .set({ title: "A, edited", taskRevision: 2 })
      .where(eq(reminders.id, task?.id ?? ""));
    expect((await api.undo(used.id)).body.undo).toEqual({
      removedTasks: 1,
      keptTasks: 1,
      projectRemoved: false,
    });
    expect((await tasksIn(used.projectId)).map((row) => row.title)).toEqual(["A, edited"]);
    // The Project it was saved from never changed.
    expect(await tasksIn(source.id)).toHaveLength(2);
  });

  it("never reaches another person's Projects, templates, Lists or copies", async () => {
    const [mine, theirs] = [await person(), await person()];
    const [api, other] = [session(mine), session(theirs)];
    const source = await project(theirs, [{ title: "Private" }]);
    const template = await other.save(source.id);
    const copy = (await other.copy(template.id, { listId: theirs.listId, name: "X" })).body.copy;
    const own = await api.save((await project(mine, [{ title: "Mine" }])).id);
    const statuses = await Promise.all([
      api.send("POST", "/v1/task-templates", { id: randomUUID(), projectId: source.id }),
      api.send("PATCH", `/v1/task-templates/${template.id}`, { expectedRevision: 1, name: "Y" }),
      api.copy(template.id, { listId: mine.listId, name: "Y" }),
      api.copy(own.id, { listId: theirs.listId, name: "Y" }),
      api.undo(copy.id),
    ]);
    expect(statuses.map((result) => result.status)).toEqual([404, 404, 404, 404, 404]);
    expect(await tasksIn(copy.projectId)).toHaveLength(1);
  });
});
