import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeGoals,
  goalLinks,
  habits,
  migrateDatabase,
  reminders,
  taskLists,
  taskProjects,
  trackerDefinitions,
  users,
} from "@personal-os/database";
import type { AccessScope, Goal } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { createGoalsService } from "../goals/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerGoalsRoutes } from "./goals.js";

const all: AccessScope[] = [
  "goals:read",
  "goals:write",
  "tasks:read",
  "tracking:read",
  "finances:read",
];

describe.sequential("goal fields and links", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let count = 0;

  async function person() {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Person",
        email: `goal-${count++}@example.test`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User was not created");
    return user.id;
  }
  function session(
    userId: string,
    scopes: AccessScope[] = all,
    actorType: Principal["actorType"] = "user",
  ) {
    const app = new Hono<AppEnv>();
    const principal: Principal = { userId, actorId: userId, actorType, scopes: new Set(scopes) };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    registerGoalsRoutes({
      app,
      goals: createGoalsService({ db: database.db, now: () => new Date() }),
      mutationContext: () => ({ principal, requestId: randomUUID() }),
    });
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const create = async (input: Record<string, unknown> = {}) => {
      const result = await send("POST", "/v1/goals", { title: "Run a 10K", ...input });
      expect(result.status, JSON.stringify(result.body)).toBe(201);
      return result.body.goal as Goal;
    };
    const link = (goalId: string, kind: string, targetId: string) =>
      send("POST", `/v1/goals/${goalId}/links`, { kind, targetId });
    const list = async () => (await send("GET", "/v1/goals")).body.goals as Goal[];
    return { send, create, link, list };
  }
  async function one<T>(rows: PromiseLike<T[]>): Promise<T> {
    const [row] = await rows;
    if (!row) throw new Error("Fixture row was not created");
    return row;
  }
  async function records(userId: string) {
    const { db } = database;
    const taskList = await one(
      db
        .insert(taskLists)
        .values({ userId, name: "Health", normalizedName: `health-${userId}` })
        .returning(),
    );
    const project = await one(
      db
        .insert(taskProjects)
        .values({ userId, listId: taskList.id, name: "Train", normalizedName: "train" })
        .returning(),
    );
    const task = (title: string, taskLifecycle: "open" | "completed") =>
      one(
        db
          .insert(reminders)
          .values({
            userId,
            kind: "task",
            title,
            taskLifecycle,
            taskRevision: 1,
            taskListId: taskList.id,
            taskProjectId: project.id,
            status: taskLifecycle === "completed" ? "completed" : "inbox",
            completedAt: taskLifecycle === "completed" ? new Date() : null,
          })
          .returning(),
      );
    const open = await task("Buy shoes", "open");
    await task("Pick a race", "completed");
    const habit = async (sensitive: boolean) => {
      const tracker = await one(
        db
          .insert(trackerDefinitions)
          .values({
            userId,
            name: "Run",
            kind: "yes_no",
            sensitive,
            historicalSensitive: sensitive,
          })
          .returning(),
      );
      return one(
        db
          .insert(habits)
          .values({
            userId,
            trackerId: tracker.id,
            name: sensitive ? "Private run" : "Run",
            schedule: [
              { effectiveFromWeek: "2026-12-14", sessions: 3, timeZone: "UTC", revision: 1 },
            ],
          })
          .returning(),
      );
    };
    const money = await one(
      db
        .insert(financeGoals)
        .values({ userId, name: "Race trip", targetAmount: 90_000, currentAmount: 12_345 })
        .returning(),
    );
    return { project, open, habit: await habit(false), hidden: await habit(true), money };
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("keeps an unmeasured goal and derives progress once it has a measure", async () => {
    const api = session(await person());
    const id = randomUUID();
    const goal = await api.create({ id, horizon: "year", reviewCadence: "monthly" });
    expect(goal).toMatchObject({
      id,
      measure: null,
      progress: 0,
      priority: "medium",
      horizon: "year",
      reviewCadence: "monthly",
      links: [],
      linksComplete: true,
    });
    // A retry with the same id finds the goal it already created.
    expect((await api.create({ id, horizon: "year", reviewCadence: "monthly" })).id).toBe(id);
    expect((await api.send("POST", "/v1/goals", { id, title: "Other" })).status).toBe(409);
    expect(await api.list()).toHaveLength(1);

    const measure = { name: "Longest run", unit: "km", baseline: 2, current: 6, target: 10 };
    let expectedUpdatedAt = goal.updatedAt;
    const change = async (body: object) => {
      const result = await api.send("PATCH", `/v1/goals/${id}`, { expectedUpdatedAt, ...body });
      if (result.status === 200) expectedUpdatedAt = result.body.goal.updatedAt;
      return result;
    };
    expect((await change({ measure })).body.goal).toMatchObject({ measure, progress: 50 });
    expect((await change({ progress: 90 })).status).toBe(400);
    expect((await change({ measure: { ...measure, current: 9.99 } })).body.goal.progress).toBe(99);
    // Going down counts too, and the target never equals the start.
    expect(
      (await change({ measure: { baseline: 80, current: 75, target: 70 } })).body.goal.progress,
    ).toBe(50);
    expect((await change({ measure: { ...measure, target: 2 } })).status).toBe(400);
    expect((await change({ measure: null, progress: 10 })).body.goal).toMatchObject({
      measure: null,
      progress: 10,
    });
  });

  it("deduplicates concurrent creates by the original intent and rejects reuse after deletion", async () => {
    const userId = await person();
    const api = session(userId);
    const id = randomUUID();
    const intent = {
      id,
      title: "Swim",
      description: "Saturday",
      progress: 10,
      targetDate: "2027-02-10",
    };
    const [a, b] = await Promise.all([api.create(intent), api.create(intent)]);
    expect(a).toEqual(b);
    const path = `/v1/goals/${id}`;
    expect((await api.send("PATCH", path, { description: "Sunday" })).status).toBe(400);
    expect((await api.send("DELETE", path)).status).toBe(400);
    const updated = await api.send("PATCH", path, {
      expectedUpdatedAt: a.updatedAt,
      description: "Sunday",
    });
    expect(updated.status).toBe(200);
    expect((await api.create(intent)).description).toBe("Sunday");
    for (const change of [
      { description: "Sunday" },
      { progress: 11 },
      { targetDate: null },
      { measure: { target: 5 } },
    ])
      expect((await api.send("POST", "/v1/goals", { ...intent, ...change })).status).toBe(409);
    expect((await session(await person()).send("POST", "/v1/goals", intent)).status).toBe(409);
    const events = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, id), eq(auditEvents.action, "goal.created")));
    expect(events).toHaveLength(1);
    expect(
      (await api.send("DELETE", path + "?expectedUpdatedAt=" + encodeURIComponent(a.updatedAt)))
        .status,
    ).toBe(409);
    expect(
      (
        await api.send(
          "DELETE",
          path + "?expectedUpdatedAt=" + encodeURIComponent(updated.body.goal.updatedAt),
        )
      ).status,
    ).toBe(204);
    expect((await api.send("POST", "/v1/goals", intent)).status).toBe(409);
    expect(await api.list()).toHaveLength(0);
    expect((await api.create({ ...intent, id: randomUUID() })).title).toBe("Swim");
  });
  it("serializes competing edits and rebases only independent fields", async () => {
    const api = session(await person());
    const goal = await api.create();
    const patch = (fields: object) =>
      api.send("PATCH", `/v1/goals/${goal.id}`, { expectedUpdatedAt: goal.updatedAt, ...fields });
    const results = await Promise.all([
      patch({ description: "Saturday", progress: 45 }),
      patch({ description: "Sunday", progress: 50 }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const winner = results.find((r) => r.status === 200)?.body.goal;
    expect((await patch({ status: "paused" })).status).toBe(409);
    expect((await patch({ measure: { target: 100 } })).status).toBe(409);
    expect((await patch({ title: "Swim" })).status).toBe(200);
    expect(await api.list()).toMatchObject([
      { title: "Swim", description: winner.description, progress: winner.progress },
    ]);
  });
  it("links each kind of record once and shows counts, never money", async () => {
    const userId = await person();
    const api = session(userId);
    const { project, open, habit, hidden, money } = await records(userId);
    const motive = (await api.send("POST", "/v1/motives", { title: "Health" })).body.motive;
    const parent = await api.create({ title: "Get fit" });
    const goal = await api.create();
    for (const [kind, targetId] of [
      ["parent", parent.id],
      ["project", project.id],
      ["task", open.id],
      ["habit", habit.id],
      ["habit", hidden.id],
      ["motive", motive.id],
      ["finance_goal", money.id],
      ["project", project.id],
    ] as const)
      expect((await api.link(goal.id, kind, targetId)).status, kind).toBe(200);
    const linked = (await api.list()).find((item) => item.id === goal.id);
    expect(linked?.links).toEqual([
      { kind: "parent", targetId: parent.id, title: "Get fit" },
      { kind: "project", targetId: project.id, title: "Train", openTasks: 1, completedTasks: 1 },
      { kind: "task", targetId: open.id, title: "Buy shoes", completed: false },
      { kind: "habit", targetId: habit.id, title: "Run" },
      { kind: "habit", targetId: hidden.id, title: "Private run" },
      { kind: "motive", targetId: motive.id, title: "Health" },
      { kind: "finance_goal", targetId: money.id, title: "Race trip" },
    ]);
    expect(JSON.stringify(linked)).not.toMatch(/12345|123\.45|90000/);
    const events = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, goal.id), eq(auditEvents.action, "goal.linked")));
    expect(events).toHaveLength(7);

    // An agent sees only what its scopes allow, and never learns of a private habit.
    const agent = session(userId, ["goals:read", "goals:write", "tracking:read"], "agent");
    const seen = (await agent.list()).find((item) => item.id === goal.id);
    expect(seen?.links.map((item) => item.title)).toEqual(["Get fit", "Run", "Health"]);
    expect(seen?.linksComplete).toBe(false);
    expect((await agent.link(goal.id, "habit", hidden.id)).status).toBe(404);
    expect((await agent.link(goal.id, "finance_goal", money.id)).status).toBe(403);
    expect(
      (await agent.send("DELETE", `/v1/goals/${goal.id}/links/project/${project.id}`)).status,
    ).toBe(403);

    // A trashed project drops out and comes back; unlinking leaves the record alone.
    const trash = (deletedAt: Date | null) =>
      database.db.update(taskProjects).set({ deletedAt }).where(eq(taskProjects.id, project.id));
    const kinds = async () =>
      (await api.list()).find((item) => item.id === goal.id)?.links.map((item) => item.kind);
    await trash(new Date());
    expect(await kinds()).not.toContain("project");
    await trash(null);
    expect(await kinds()).toContain("project");
    const removed = await api.send("DELETE", `/v1/goals/${goal.id}/links/project/${project.id}`);
    expect(removed.body.goal.links.map((item: { kind: string }) => item.kind)).not.toContain(
      "project",
    );
    expect(
      await database.db.select().from(taskProjects).where(eq(taskProjects.id, project.id)),
    ).toHaveLength(1);
    // Deleting the goal removes its links only.
    expect(
      (
        await api.send(
          "DELETE",
          `/v1/goals/${goal.id}?expectedUpdatedAt=${encodeURIComponent(goal.updatedAt)}`,
        )
      ).status,
    ).toBe(204);
    expect(await database.db.select().from(goalLinks).where(eq(goalLinks.goalId, goal.id))).toEqual(
      [],
    );
    expect(await database.db.select().from(habits).where(eq(habits.id, habit.id))).toHaveLength(1);
  });

  it("refuses a loop of parents, even from two edits at once", async () => {
    const api = session(await person());
    const [a, b, c] = [await api.create(), await api.create(), await api.create()];
    expect((await api.link(b.id, "parent", a.id)).status).toBe(200);
    expect((await api.link(c.id, "parent", b.id)).status).toBe(200);
    expect((await api.link(a.id, "parent", c.id)).status).toBe(409);
    expect((await api.link(a.id, "parent", a.id)).status).toBe(409);
    // A new parent replaces the old one.
    const moved = await api.link(c.id, "parent", a.id);
    expect(moved.body.goal.links).toEqual([{ kind: "parent", targetId: a.id, title: "Run a 10K" }]);
    const [x, y] = [await api.create(), await api.create()];
    const race = await Promise.all([
      api.link(x.id, "parent", y.id),
      api.link(y.id, "parent", x.id),
    ]);
    expect(race.map((result) => result.status).sort()).toEqual([200, 409]);
  });

  it("never crosses owners", async () => {
    const [mine, theirs] = [await person(), await person()];
    const other = await records(theirs);
    const api = session(mine);
    const goal = await api.create();
    const foreign = await session(theirs).create();
    for (const [kind, targetId] of [
      ["parent", foreign.id],
      ["project", other.project.id],
      ["task", other.open.id],
      ["habit", other.habit.id],
      ["finance_goal", other.money.id],
    ] as const)
      expect((await api.link(goal.id, kind, targetId)).status, kind).toBe(404);
    expect((await api.link(foreign.id, "parent", goal.id)).status).toBe(404);
    expect((await api.send("POST", "/v1/goals", { id: foreign.id, title: "Mine" })).status).toBe(
      409,
    );
    await expect(
      database.db
        .insert(goalLinks)
        .values({ userId: mine, goalId: goal.id, taskId: other.open.id }),
    ).rejects.toThrow();
  });
});
