import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
} from "@personal-os/database";
import type { FinanceAgentSteps } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "../app.js";
import { loadConfig } from "../config.js";

describe.sequential("Finance agent steps API", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      REGISTRATION_MODE: "open",
    });
    app = createApp({
      config,
      db: database.db,
      now: () => new Date("2026-12-17T15:00:00Z"),
      log: () => {},
    });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function register(name: string) {
    const response = await app.request("/v1/auth/register", {
      body: JSON.stringify({
        displayName: name,
        email: `${name}-${randomUUID()}@example.test`,
        password: "LocalTestOnly123!",
        planningTimezone: "America/New_York",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { sessionToken: string; user: { id: string } };
    const session = { authorization: `Session ${body.sessionToken}` };
    return {
      session,
      userId: body.user.id,
      async token(scopes: string[]) {
        const created = await app.request("/v1/access-tokens", {
          body: JSON.stringify({ name: `${name} ${scopes.join(" ")}`, scopes }),
          headers: { ...session, "content-type": "application/json" },
          method: "POST",
        });
        expect(created.status).toBe(201);
        const token = ((await created.json()) as { token: { token: string } }).token.token;
        return { authorization: `Bearer ${token}` };
      },
    };
  }
  const read = (headers: Record<string, string>) =>
    app.request("/v1/finances/agent-steps", { headers });
  const save = (headers: Record<string, string>, body: unknown) =>
    app.request("/v1/finances/agent-steps", {
      body: JSON.stringify(body),
      headers: { ...headers, "content-type": "application/json" },
      method: "PUT",
    });
  const overlay = {
    defaults: [
      { id: "monthly", enabled: false, text: null },
      { id: "report", enabled: true, text: "Message me only on Sundays." },
    ],
    added: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        title: "Watch the gym",
        text: "Ask before I renew the gym.",
        enabled: true,
      },
    ],
  };

  it("serves defaults, saves at the expected version and refuses a stale one", async () => {
    const owner = await register("steps-owner");
    const initial = await read(owner.session);
    expect(initial.status).toBe(200);
    expect(initial.headers.get("cache-control")).toBe("no-store");
    const first = (await initial.json()) as FinanceAgentSteps;
    expect(first).toMatchObject({
      version: 0,
      overlay: { defaults: [], added: [] },
      authority: "person_steps_never_authorize",
    });
    expect(first.steps).toHaveLength(8);
    expect(first.steps.filter((step) => step.locked).map((step) => step.id)).toEqual([
      "chat",
      "connection",
      "maintenance",
      "budget",
    ]);

    const saved = await save(owner.session, { expectedVersion: 0, overlay });
    expect(saved.status).toBe(200);
    const after = (await saved.json()) as FinanceAgentSteps;
    expect(after.version).toBe(1);
    expect(after.steps.at(-1)).toMatchObject({ kind: "added", title: "Watch the gym" });
    expect(after.steps.find((step) => step.id === "monthly")?.enabled).toBe(false);
    expect(after.steps.find((step) => step.id === "report")).toMatchObject({
      reworded: true,
      text: "Message me only on Sundays.",
    });
    expect(await (await read(owner.session)).json()).toEqual(after);

    const stale = await save(owner.session, { expectedVersion: 0, overlay });
    expect(stale.status).toBe(409);
    const next = await save(owner.session, {
      expectedVersion: 1,
      overlay: { defaults: [], added: [] },
    });
    expect(((await next.json()) as FinanceAgentSteps).version).toBe(2);

    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, owner.userId));
    expect(audits.filter((row) => row.action === "finances.agent.steps_updated")).toHaveLength(2);
  });

  it("refuses to change a locked step", async () => {
    const owner = await register("steps-locked");
    const response = await save(owner.session, {
      expectedVersion: 0,
      overlay: { defaults: [{ id: "maintenance", enabled: false, text: null }], added: [] },
    });
    expect(response.status).toBe(400);
    expect(((await (await read(owner.session)).json()) as FinanceAgentSteps).version).toBe(0);
  });

  it("lets agents read the same steps but never change them", async () => {
    const owner = await register("steps-agent");
    await save(owner.session, { expectedVersion: 0, overlay });
    const agent = await owner.token(["finances:read", "finances:write", "finances:maintain"]);
    const seen = await read(agent);
    expect(seen.status).toBe(200);
    expect(await seen.json()).toEqual(await (await read(owner.session)).json());
    const write = await save(agent, { expectedVersion: 1, overlay: { defaults: [], added: [] } });
    expect(write.status).toBe(403);
    expect(((await (await read(owner.session)).json()) as FinanceAgentSteps).version).toBe(1);

    const other = await register("steps-other");
    expect(((await (await read(other.session)).json()) as FinanceAgentSteps).version).toBe(0);
  });
});
