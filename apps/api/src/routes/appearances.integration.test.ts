import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  goals,
  migrateDatabase,
  taskLists,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  type Appearance,
  accessScopeSchema,
  tasksHostScopes,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createAppearanceService } from "../appearance-service.js";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerAppearanceRoutes } from "./appearances.js";

describe.sequential("appearances", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  async function person(name: string) {
    const [user] = await database.db
      .insert(users)
      .values({ displayName: name, email: `${name}@example.test`, passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("User was not created");
    return user.id;
  }
  function session(
    userId: string,
    actorType: Principal["actorType"] = "user",
    scopes: readonly AccessScope[] = accessScopeSchema.options,
  ) {
    const app = new Hono<AppEnv>();
    const principal: Principal = { userId, actorId: userId, actorType, scopes: new Set(scopes) };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    registerAppearanceRoutes({
      app,
      appearances: createAppearanceService({ db: database.db, now: () => new Date() }),
      mutationContext: () => ({ principal, requestId: randomUUID() }),
    });
    return {
      list: async () =>
        ((await (await app.request("/v1/appearances")).json()) as { appearances: Appearance[] })
          .appearances,
      set: (kind: string, id: string, body: unknown) =>
        app.request(`/v1/appearances/${kind}/${id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      get: () => app.request("/v1/appearances"),
    };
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

  it("keeps the fields an edit leaves out, clears on null and records each change", async () => {
    const owner = await person("look-owner");
    const [goal] = await database.db
      .insert(goals)
      .values({ userId: owner, title: "Run a race" })
      .returning();
    const id = goal?.id ?? "";
    const { set, list } = session(owner);
    expect(await list()).toEqual([]);
    expect((await set("goal", id, { icon: "running", color: "#22C55E" })).status).toBe(200);
    expect((await set("goal", id, { description: " In spring " })).status).toBe(200);
    expect(await list()).toMatchObject([
      { kind: "goal", recordId: id, icon: "running", color: "#22c55e", description: "In spring" },
    ]);
    expect((await set("goal", id, { icon: null })).status).toBe(200);
    expect(await list()).toMatchObject([{ icon: null, color: "#22c55e" }]);
    const audits = await database.db.select().from(auditEvents).where(eq(auditEvents.entityId, id));
    expect(audits).toHaveLength(3);
    expect((await set("goal", id, {})).status).toBe(400);
    expect((await set("spaceship", id, { icon: "star" })).status).toBe(400);
  });

  it("shows and changes only the workspaces the account can open", async () => {
    const owner = await person("look-finances");
    const [list] = await database.db
      .insert(taskLists)
      .values({ userId: owner, name: "Garden", normalizedName: "garden" })
      .returning();
    const id = list?.id ?? "";
    expect((await session(owner).set("task_list", id, { icon: "plant" })).status).toBe(200);
    const limited = session(owner, "user", ["finances:read", "finances:write"]);
    expect(await limited.list()).toEqual([]);
    expect((await limited.set("task_list", id, { icon: "star" })).status).toBe(403);
    expect(await session(owner).list()).toMatchObject([{ icon: "plant" }]);
  });

  it("refuses another person's record, a record of another kind and an agent without that access", async () => {
    const owner = await person("look-first");
    const other = await person("look-second");
    const [list] = await database.db
      .insert(taskLists)
      .values({ userId: owner, name: "Garden", normalizedName: "garden" })
      .returning();
    const id = list?.id ?? "";
    expect((await session(other).set("task_list", id, { icon: "plant" })).status).toBe(404);
    expect((await session(owner).set("task_project", id, { icon: "plant" })).status).toBe(404);
    expect((await session(owner).set("task_list", id, { icon: "plant" })).status).toBe(200);
    expect(await session(other).list()).toEqual([]);
    const agent = (scopes: AccessScope[]) => session(owner, "agent", scopes);
    expect(await agent(["mail:read"]).list()).toEqual([]);
    expect((await agent(["tasks:read"]).set("task_list", id, { icon: "star" })).status).toBe(403);
    expect(
      (await agent(["tasks:read", "tasks:write"]).set("task_list", id, { icon: "star" })).status,
    ).toBe(200);
    // The Tasks agent's own grant is for its cards, not for how the person's lists look.
    expect((await session(owner, "agent", tasksHostScopes).get()).status).toBe(403);
  });
});
