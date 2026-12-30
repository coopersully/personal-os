import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  calendarHostScopes,
  coordinatorHostScopes,
  tasksHostScopes,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "../app.js";
import { loadConfig } from "../config.js";
import { hashToken } from "../security.js";
import { createAuthService } from "./service.js";

describe.sequential("closing Google data to agents", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let open: PersonalOsApp;
  let closed: PersonalOsApp;
  let userId: string;
  let session: string;
  const now = () => new Date("2027-02-01T12:00:00Z");

  const connect = (input: { calendar: boolean; mail: boolean; provider: "google" | "icloud" }) =>
    database.db.insert(calendarAccounts).values({
      calendarEnabled: input.calendar,
      label: input.provider,
      mailEnabled: input.mail,
      provider: input.provider,
      userId,
    });
  const agent = async (scopes: readonly AccessScope[]) => {
    const token = randomUUID();
    await database.db.insert(accessTokens).values({
      authorizationConnectionId: randomUUID(),
      name: "Agent",
      scopes: [...scopes],
      tokenHash: hashToken(token),
      userId,
    });
    return `Bearer ${token}`;
  };
  const request = (app: PersonalOsApp, authorization: string, path: string, body?: unknown) =>
    app.request(path, {
      headers: { authorization, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body), method: "POST" }),
    });
  const status = async (...input: Parameters<typeof request>) => (await request(...input)).status;
  const access = async (app: PersonalOsApp, authorization: string) =>
    (await (await request(app, authorization, "/v1/assistant/context")).json()).context.access;

  const broad: AccessScope[] = [
    "audit:read",
    "calendar:read",
    "calendar:write",
    "mail:execute",
    "mail:read",
    "mail:write",
    "reminders:read",
    "tasks:read",
    "tasks:write",
  ];
  const closedPaths = ["/v1/mailboxes", "/v1/mail/recap", "/v1/calendars", "/v1/audit"];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const build = (withheld: "true" | "false") =>
      createApp({
        config: loadConfig({
          API_BASE_URL: "http://localhost:8787",
          APP_BASE_URL: "http://localhost:8081",
          APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
          DATABASE_URL: container.getConnectionUri(),
          GOOGLE_AGENT_ACCESS_WITHHELD: withheld,
          GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
          NODE_ENV: "test",
          X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
        }),
        db: database.db,
        log: () => {},
        now,
      });
    open = build("false");
    closed = build("true");
    const created = await createAuthService({
      db: database.db,
      now,
      registrationMode: "open",
      sessionTtlDays: 7,
    }).register(
      {
        displayName: "Tester",
        email: "tester@example.com",
        password: "FixtureOnly123!",
        planningTimezone: "UTC",
      },
      { ipAddress: null, userAgent: "test" },
    );
    userId = created.user.id;
    session = `Session ${created.token}`;
    await database.db
      .update(users)
      .set({ workspaceGrants: ["mail", "tasks", "calendar", "finances"] })
      .where(eq(users.id, userId));
  }, 120_000);

  beforeEach(async () => {
    await database.db.delete(calendarAccounts).where(eq(calendarAccounts.userId, userId));
  });

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("changes nothing while it is off", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    const token = await agent(broad);
    for (const path of closedPaths) expect(await status(open, token, path), path).toBe(200);
    expect(await access(open, token)).toEqual({
      grantedScopes: broad.toSorted(),
      turnedOff: ["finances", "notes", "storage", "memory", "texting"],
    });
  });

  it("closes Mail, Calendar and Activity to an agent and leaves the rest", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    const token = await agent(broad);
    for (const path of closedPaths) {
      const response = await request(closed, token, path);
      expect(response.status, path).toBe(403);
      expect(await response.text()).toContain("closed to agents on this nohmi");
    }
    expect(await status(closed, token, "/v1/tasks")).toBe(200);
    expect(
      await status(closed, token, "/v1/tasks", {
        idempotencyKey: randomUUID(),
        title: "Still works",
      }),
    ).toBe(201);
    expect(await access(closed, token)).toEqual({
      grantedScopes: ["reminders:read", "tasks:read", "tasks:write"],
      withheldWorkspaces: ["mail", "calendar"],
      turnedOff: ["finances", "notes", "storage", "memory", "today", "texting"],
    });
  });

  it("keeps everything open for the person", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    for (const path of closedPaths) expect(await status(closed, session, path), path).toBe(200);
  });

  it("closes only the workspaces Google supplies", async () => {
    await connect({ calendar: true, mail: true, provider: "icloud" });
    const token = await agent(broad);
    for (const path of closedPaths) expect(await status(closed, token, path), path).toBe(200);

    await connect({ calendar: true, mail: false, provider: "google" });
    expect(await status(closed, token, "/v1/calendars")).toBe(403);
    expect(await status(closed, token, "/v1/mailboxes")).toBe(200);
  });

  it("never widens a scheduled agent by narrowing its exact grant", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    const token = await agent(tasksHostScopes);
    const add = { idempotencyKey: randomUUID(), title: "Added around its cards" };
    expect(await status(open, token, "/v1/tasks", add)).toBe(403);
    expect(await status(closed, token, "/v1/tasks", add)).toBe(403);
    expect(await status(closed, token, "/v1/tasks")).toBe(200);
  });

  it("keeps every scheduled agent away from what only a directed one may reach", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    for (const grant of [tasksHostScopes, calendarHostScopes, coordinatorHostScopes]) {
      const token = await agent(grant);
      for (const app of [open, closed]) {
        expect(await status(app, token, "/v1/computers")).toBe(403);
        expect(await status(app, token, "/v1/computers/pairings", {})).toBe(403);
      }
    }
    expect(await status(closed, await agent(broad), "/v1/computers")).toBe(200);
  });

  it("tells an agent that can't be turned on that reconnecting won't help", async () => {
    await connect({ calendar: true, mail: true, provider: "google" });
    const response = await request(
      closed,
      await agent(broad),
      "/v1/agents/setups/plans?agent=mail",
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("closed to agents on this nohmi");
  });
});
