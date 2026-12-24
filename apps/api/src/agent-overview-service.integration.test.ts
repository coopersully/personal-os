import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import { type AutomationHostSchedule, managedMailHostScopes } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createAgentOverviewService } from "./agent-overview-service.js";
import { createAuditService } from "./audit.js";

describe.sequential("agent overview", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let tokenId: string;
  const now = new Date("2026-07-14T12:00:00.000Z");
  const since = "2026-07-14T04:00:00.000Z";
  const scheduleId = randomUUID();
  const connectionId = randomUUID();

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({ email: `${randomUUID()}@example.test`, displayName: "Sam", passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("User fixture was not created.");
    userId = user.id;
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId,
        authorizationConnectionId: connectionId,
        name: "Mail agent",
        tokenHash: randomUUID(),
        scopes: [...managedMailHostScopes],
      })
      .returning();
    if (!token) throw new Error("Token fixture was not created.");
    tokenId = token.id;
    const schedule: AutomationHostSchedule = {
      id: scheduleId,
      tenantAuthorizationConnectionId: connectionId,
      label: "Mail agent",
      effectiveScopes: [...managedMailHostScopes],
      lastObservedAt: "2026-07-14T11:00:00.000Z",
      version: 1,
      createdAt: since,
      updatedAt: since,
      hostSurface: "codex_desktop",
      hostAutomationId: "mail-fixture",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      state: "active",
      nextExpectedAt: "2026-07-14T13:00:00.000Z",
    };
    await database.db
      .insert(automationHostSchedules)
      .values({ id: scheduleId, userId, authorizationConnectionId: connectionId, schedule });
    const event = (action: string, entityType: string, time: string) => ({
      userId,
      actorType: "agent" as const,
      actorId: tokenId,
      requestId: randomUUID(),
      action,
      entityType,
      entityId: entityType === "mail_host" ? scheduleId : randomUUID(),
      createdAt: new Date(`2026-07-14T${time}:00.000Z`),
    });
    await database.db
      .insert(auditEvents)
      .values([
        event("mail.host.instructions_loaded", "mail_host", "03:00"),
        event("mail.host.instructions_loaded", "mail_host", "11:00"),
        event("mail.thread.updated", "mail_thread", "11:05"),
        event("mail.synced", "calendar_account", "11:06"),
      ]);
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("reports a registered agent's runs, changes and next run", async () => {
    const overview = await createAgentOverviewService(database.db, () => now).read(userId, since);
    expect(overview.runs).toMatchObject([{ agent: "mail", changes: 1, failed: false }]);
    const mail = overview.agents.find(({ agent }) => agent === "mail");
    expect(mail).toMatchObject({
      state: "on",
      surface: "codex_desktop",
      lastRunAt: "2026-07-14T11:00:00.000Z",
      nextRunAt: "2026-07-14T13:00:00.000Z",
      changes: [{ action: "mail.thread.updated", count: 1 }],
    });
    expect(overview.agents.find(({ agent }) => agent === "tasks")).toMatchObject({
      state: "off",
      lastRunAt: null,
    });
  });

  it("never looks back more than two days", async () => {
    const overview = await createAgentOverviewService(database.db, () => now).read(
      userId,
      "2020-01-01T00:00:00.000Z",
    );
    expect(overview.since).toBe("2026-07-12T12:00:00.000Z");
    expect(overview.runs).toHaveLength(2);
  });

  it("turns an agent off once its connection is revoked", async () => {
    await database.db.update(accessTokens).set({ revokedAt: now });
    const overview = await createAgentOverviewService(database.db, () => now).read(userId, since);
    expect(overview.agents.find(({ agent }) => agent === "mail")).toMatchObject({
      state: "off",
      nextRunAt: null,
    });
  });

  it("pages only what changed when routine activity is left out", async () => {
    const audit = createAuditService(database.db);
    const [session] = await database.db
      .insert(sessions)
      .values({ userId, tokenHash: randomUUID(), expiresAt: new Date("2100-01-01") })
      .returning();
    if (!session) throw new Error("Session fixture was not created.");
    const owner = {
      userId,
      actorId: userId,
      actorType: "user" as const,
      scopes: new Set(["audit:read" as const]),
      sessionId: session.id,
    };
    const page = await audit.listPage(owner, { changes: "true", limit: 10 });
    expect(page.events.map(({ action }) => action)).toEqual(["mail.thread.updated"]);
    // The person's own change is found however much the agents did after it.
    await database.db.insert(auditEvents).values({
      userId,
      actorType: "user",
      actorId: userId,
      requestId: randomUUID(),
      action: "task.completed",
      entityType: "task",
      entityId: randomUUID(),
      createdAt: new Date("2026-07-13T09:00:00.000Z"),
    });
    const by = async (actor: "agent" | "user") =>
      (await audit.listPage(owner, { actor, changes: "true", limit: 1 })).events.map(
        ({ action }) => action,
      );
    expect(await by("user")).toEqual(["task.completed"]);
    expect(await by("agent")).toEqual(["mail.thread.updated"]);
  });

  it("shows an account with only Finances nothing of the other agents", async () => {
    await database.db.update(users).set({ workspaceGrants: ["finances"] });
    const overview = await createAgentOverviewService(database.db, () => now).read(userId, since);
    expect(overview.agents.map(({ agent }) => agent)).toEqual(["finances"]);
    expect(overview.runs).toEqual([]);
  });
});
