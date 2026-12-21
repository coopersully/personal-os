import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  migrateDatabase,
  workspaceScheduleProposals as proposals,
  reminders,
  sessions,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createApp } from "../app.js";
import { createAuthService } from "../auth-service.js";
import { loadConfig } from "../config.js";

describe.sequential("schedule authority at settlement", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let app: ReturnType<typeof createApp>;
  let auth: ReturnType<typeof createAuthService>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    const { db } = database;
    await migrateDatabase(db, resolve("packages/database/migrations"));
    const now = () => new Date("2026-11-25T18:00:00Z");
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
    });
    app = createApp({ db, config, now, log: () => {} });
    auth = createAuthService({
      db,
      now,
      sessionTtlDays: 7,
      registrationMode: "open",
      ownerEmails: [],
    });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it.each([
    "accept",
    "decline",
    "undo accept",
    "undo decline",
    "stale fallback",
    "session revocation",
    "duplicate receipt",
  ])("denies %s when authority changes after authentication", async (scenario) => {
    const { db } = database;
    const { user, token } = await auth.register(
      {
        email: `${crypto.randomUUID()}@example.com`,
        displayName: "Owner",
        password: "FixtureOnly123!",
        planningTimezone: "UTC",
      },
      { ipAddress: null, userAgent: "schedule-test" },
    );
    const send = (path: string, body: unknown) =>
      app.request(path, {
        method: "POST",
        headers: { authorization: `Session ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const created = await send("/v1/tasks", { title: "Private work" });
    expect(created.status).toBe(201);
    const { task } = (await created.json()) as { task: { id: string; revision: number } };
    const root = "/v1/decisions/schedule/tasks";
    const id = crypto.randomUUID();
    expect(
      (
        await send(root, {
          id,
          sourceId: task.id,
          workspace: "tasks",
          expectedSourceRevision: String(task.revision),
          scheduledAt: "2026-11-26T15:00:00Z",
          reason: "Plan for tomorrow.",
        })
      ).status,
    ).toBe(200);
    const answer = () =>
      send(`${root}/${id}/answer`, {
        choice: scenario.includes("decline") ? "decline" : "accept",
        expectedRevision: "1",
      });
    const undo = scenario.startsWith("undo");
    if (undo || scenario === "duplicate receipt") expect((await answer()).status).toBe(200);
    const state = async () => ({
      task: await db.query.reminders.findFirst({
        where: eq(reminders.id, task.id),
        columns: { taskRevision: true, scheduledAt: true },
      }),
      proposal: await db.query.workspaceScheduleProposals.findFirst({
        where: eq(proposals.id, id),
      }),
      audits: await db.$count(auditEvents, eq(auditEvents.entityId, task.id)),
    });
    const before = await state();
    const { response } = await db.transaction(async (tx) => {
      if (scenario === "duplicate receipt") {
        // Pause the initial receipt read after the session was authenticated.
        await tx.execute(sql`lock table ${proposals} in access exclusive mode`);
      } else if (scenario === "stale fallback") {
        await tx.select().from(reminders).where(eq(reminders.id, task.id)).for("update");
      } else {
        await tx.select().from(proposals).where(eq(proposals.id, id)).for("update");
      }
      const response = undo ? send(`${root}/${id}/undo`, { expectedRevision: "2" }) : answer();
      await vi.waitFor(
        async () => {
          const waiting = await tx.execute(sql`select 1 from pg_locks
          where not granted and pg_backend_pid()=any(pg_blocking_pids(pid))`);
          expect(waiting.rows).toHaveLength(1);
        },
        { timeout: 5000 },
      );
      await tx.execute(sql`set local lock_timeout='1s'`);
      if (scenario === "stale fallback") {
        await tx
          .update(reminders)
          .set({ taskRevision: task.revision + 1 })
          .where(eq(reminders.id, task.id));
      }
      if (scenario === "session revocation") {
        await tx.delete(sessions).where(eq(sessions.userId, user.id));
      } else {
        await tx
          .update(users)
          .set({ workspaceGrants: ["tasks"] })
          .where(eq(users.id, user.id));
        if (scenario !== "decline")
          await tx
            .update(users)
            .set({ workspaceGrants: ["calendar", "tasks", "mail", "finances"] })
            .where(eq(users.id, user.id));
      }
      return { response };
    });
    const result = await response;
    expect.soft(result.status).toBe(403);
    expect.soft(await result.text()).not.toContain("Private work");
    if (scenario === "stale fallback" && before.task) before.task.taskRevision = task.revision + 1;
    expect(await state()).toEqual(before);
    if (scenario === "accept") expect((await answer()).status).toBe(200);
  });
});
