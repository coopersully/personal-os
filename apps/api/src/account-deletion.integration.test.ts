import { resolve } from "node:path";
import type { GoogleConnector, PlaidConnector, XConnector } from "@personal-os/connectors";
import {
  calendarAccounts,
  createDatabaseClient,
  credentialRevocations,
  type DatabaseClient,
  financeProviderItems,
  migrateDatabase,
  sessions,
  textingConsentEvents,
  users,
  xBookmarkAccounts,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "./app.js";
import { loadConfig } from "./config.js";
import { loadQaFixtures } from "./qa-fixtures.js";
import { encryptJson } from "./security.js";

const encryptionKey = Buffer.alloc(32, 1).toString("base64");
const password = "FixtureOnly123!";
const confirmation = "delete my account";
const migrations = resolve("packages/database/migrations");
const token = (name: string) => ({
  accessToken: `${name}-access`,
  expiresAt: "2026-12-10T16:00:00Z",
  refreshToken: `${name}-refresh`,
  scope: "",
  tokenType: "Bearer",
});

/**
 * Tables a deleted person can leave rows in, and why that is not their data. A new table that
 * survives its owner has to be erased in `deleteAccount` or justified here.
 */
const ownerless = [
  "credential_revocations",
  "finance_channel_copy_progress",
  "finance_setup_backfill_state",
  "oauth_clients",
];

describe.sequential("deleting an account", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let clock = new Date("2026-12-10T15:00:00Z");
  const google = vi.fn(async (_: { refreshToken: string }) => {});
  const x = vi.fn(async (_: { refreshToken: string }) => {});
  const plaid = vi.fn(async (_: string) => {});

  const createTestApp = (client: DatabaseClient, uri: string) =>
    createApp({
      config: loadConfig({
        NODE_ENV: "test",
        APP_BASE_URL: "http://localhost:8081",
        API_BASE_URL: "http://localhost:8787",
        DATABASE_URL: uri,
        APP_ENCRYPTION_KEY: encryptionKey,
        GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
        X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
        REGISTRATION_MODE: "open",
      }),
      db: client.db,
      email: { send: async () => {} },
      google: { revokeAccess: google } as unknown as GoogleConnector,
      now: () => clock,
      plaid: { removeItem: plaid } as unknown as PlaidConnector,
      x: { revokeAccess: x } as unknown as XConnector,
    });
  const send = (path: string, body: unknown, authorization?: string) =>
    app.request(path, {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization } : {}),
      },
      method: "POST",
    });
  async function register(email: string) {
    const response = await send("/v1/auth/register", {
      displayName: "Sam Rivera",
      email,
      password,
      planningTimezone: "UTC",
    });
    const { sessionToken, user } = await response.json();
    return { id: user.id as string, session: `Session ${sessionToken}` };
  }
  const exists = async (id: string) =>
    (await database.db.select().from(users).where(eq(users.id, id))).length === 1;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, migrations);
    app = createTestApp(database, container.getConnectionUri());
  }, 120_000);
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("needs the person's session, the typed words and the right password", async () => {
    const sam = await register("sam@example.test");
    expect((await send("/v1/me/delete", { confirmation, password })).status).toBe(401);
    expect(
      (await send("/v1/me/delete", { confirmation: "delete", password }, sam.session)).status,
    ).toBe(400);
    const wrong = await send(
      "/v1/me/delete",
      { confirmation, password: "NotThePassword1!" },
      sam.session,
    );
    expect(wrong.status).toBe(403);
    expect((await wrong.json()).error.message).toBe("That password is incorrect.");
    const created = await send(
      "/v1/access-tokens",
      { name: "Agent", scopes: ["tasks:read"] },
      sam.session,
    );
    const agent = `Bearer ${(await created.json()).token.token}`;
    expect((await send("/v1/me/delete", { confirmation, password }, agent)).status).toBe(403);
    expect(await exists(sam.id)).toBe(true);

    const deleted = await send(
      "/v1/me/delete",
      { confirmation: " Delete my account ", password },
      sam.session,
    );
    expect(deleted.status).toBe(204);
    expect(deleted.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await exists(sam.id)).toBe(false);
    for (const authorization of [sam.session, agent])
      expect((await app.request("/v1/me", { headers: { authorization } })).status).toBe(401);
    expect((await send("/v1/auth/login", { email: "sam@example.test", password })).status).toBe(
      401,
    );
    // The address is free again.
    expect(await exists((await register("sam@example.test")).id)).toBe(true);
  });

  it("withdraws provider access, retries an outage, and leaves other people's access alone", async () => {
    const [robin, alex] = [
      await register("robin@example.test"),
      await register("alex@example.test"),
    ];
    const link = (userId: string, name: string, providerAccountId: string) =>
      database.db.insert(calendarAccounts).values({
        encryptedCredentials: encryptJson(token(name), encryptionKey),
        label: name,
        provider: "google",
        providerAccountId,
        userId,
      });
    await link(robin.id, "own", "google-own");
    await link(robin.id, "shared", "google-shared");
    await link(alex.id, "alex", "google-shared");
    await database.db.insert(financeProviderItems).values({
      encryptedCredentials: encryptJson({ accessToken: "bank" }, encryptionKey),
      provider: "plaid",
      providerItemId: "item",
      userId: robin.id,
    });
    await database.db.insert(xBookmarkAccounts).values({
      encryptedCredentials: encryptJson(token("x"), encryptionKey),
      providerAccountId: "x",
      userId: robin.id,
      username: "robin",
    });
    expect((await send("/v1/me/delete", { confirmation, password }, robin.session)).status).toBe(
      204,
    );
    expect(google).not.toHaveBeenCalled();

    plaid.mockRejectedValueOnce(new Error("Plaid is down"));
    expect(await app.revokeDeletedCredentials()).toEqual({ failed: 1, expired: 0 });
    expect(google.mock.calls.map(([sent]) => sent.refreshToken)).toEqual(["own-refresh"]);
    expect(x.mock.calls.map(([sent]) => sent.refreshToken)).toEqual(["x-refresh"]);
    // Not due again yet.
    expect(await app.revokeDeletedCredentials()).toEqual({ failed: 0, expired: 0 });
    expect(plaid).toHaveBeenCalledTimes(1);
    clock = new Date(clock.getTime() + 3 * 60_000);
    expect(await app.revokeDeletedCredentials()).toEqual({ failed: 0, expired: 0 });
    expect(plaid.mock.calls).toEqual([["bank"], ["bank"]]);
    expect(await database.db.select().from(credentialRevocations)).toEqual([]);
    expect(await exists(alex.id)).toBe(true);
  });

  it("stops keeping access a provider never lets it withdraw", async () => {
    await database.db.insert(credentialRevocations).values({
      encryptedCredentials: encryptJson({ accessToken: "stuck" }, encryptionKey),
      expiresAt: clock,
      nextAttemptAt: clock,
      provider: "plaid",
    });
    expect(await app.revokeDeletedCredentials()).toEqual({ failed: 0, expired: 1 });
    expect(plaid).not.toHaveBeenCalled();
  });

  it("keeps only the fact that a number asked not to be texted", async () => {
    const consent = async (
      userId: string,
      phoneFingerprint: string,
      kinds: ("verified_opt_in" | "provider_stop" | "provider_start")[],
    ) => {
      for (const [index, kind] of kinds.entries())
        await database.db.insert(textingConsentEvents).values({
          kind,
          occurredAt: new Date(clock.getTime() + index * 1000),
          phoneFingerprint,
          providerEventId: `${phoneFingerprint}-${index}`,
          source: "twilio",
          userId,
        });
    };
    const kai = await register("kai@example.test");
    await consent(kai.id, "stopped", ["verified_opt_in", "provider_start", "provider_stop"]);
    await consent(kai.id, "restarted", ["provider_stop", "provider_start"]);
    await send("/v1/me/delete", { confirmation, password }, kai.session);
    expect(await database.db.select().from(textingConsentEvents)).toEqual([
      expect.objectContaining({
        connectionId: null,
        kind: "provider_stop",
        phoneFingerprint: "stopped",
        providerEventId: null,
        userId: null,
      }),
    ]);
  });

  it("erases every filled-in demo account", async () => {
    await loadQaFixtures(database.db);
    const people = await database.db.select({ id: users.id }).from(users);
    expect(people.length).toBeGreaterThan(15);
    const [first] = await database.db.select({ hash: users.passwordHash }).from(users).limit(1);
    if (!first) throw new Error("The demo accounts are missing.");
    const { createAccountDeletionService } = await import("./account-deletion-service.js");
    const { hashPassword } = await import("./security.js");
    await database.db.update(users).set({ passwordHash: await hashPassword(password) });
    const service = createAccountDeletionService({
      db: database.db,
      encryptionKey,
      google: {},
      now: () => clock,
      plaid: undefined,
      x: {},
    });
    for (const { id } of people) await service.deleteAccount(id, { confirmation, password });
    expect(await database.db.select().from(users)).toEqual([]);
    expect(await database.db.select().from(sessions)).toEqual([]);
  }, 60_000);

  /**
   * Fills every table with one row whose keys all match, so each foreign key in the schema has
   * something to point at, then deletes the person. A new table that blocks the deletion, or that
   * keeps a row after it, fails here.
   */
  it("leaves nothing of the person in any table", async () => {
    await database.db.execute(sql`CREATE DATABASE every_table`);
    const uri = new URL(container.getConnectionUri());
    uri.pathname = "/every_table";
    const every = createDatabaseClient(uri.toString());
    try {
      await migrateDatabase(every.db, migrations);
      const id = "00000000-0000-4000-8000-000000000001";
      await every.db.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL session_replication_role = replica`);
        await tx.execute(
          sql.raw(`DO $$ DECLARE entry record; names text; vals text; BEGIN
            FOR entry IN SELECT conrelid::regclass t, conname FROM pg_constraint
              WHERE contype = 'c' AND connamespace = 'public'::regnamespace LOOP
              EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', entry.t, entry.conname);
            END LOOP;
            FOR entry IN SELECT oid::regclass t, oid FROM pg_class
              WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace LOOP
              SELECT string_agg(quote_ident(attname), ','), string_agg(CASE
                WHEN typname = 'uuid' THEN '''${id}''::uuid'
                WHEN typname = 'text' THEN '''x'''
                WHEN typname IN ('int4', 'int8', 'int2', 'numeric', 'float8') THEN '1'
                WHEN typname = 'bool' THEN 'true'
                WHEN typname = 'jsonb' THEN '''{}''::jsonb'
                WHEN typname LIKE 'timestamp%' THEN 'now()'
                WHEN typname = 'date' THEN 'current_date'
                WHEN typname LIKE '\\_%' THEN '''{}''::' || typname
                ELSE 'NULL' END, ',') INTO names, vals
              FROM pg_attribute JOIN pg_type ON pg_type.oid = atttypid
              WHERE attrelid = entry.oid AND attnum > 0 AND NOT attisdropped AND attgenerated = '';
              EXECUTE format('INSERT INTO %s (%s) VALUES (%s) ON CONFLICT DO NOTHING', entry.t, names, vals);
            END LOOP; END $$`),
        );
      });
      const { hashPassword } = await import("./security.js");
      await every.db.update(users).set({ passwordHash: await hashPassword(password) });
      const { createAccountDeletionService } = await import("./account-deletion-service.js");
      const { rows: tables } = await every.db.execute<{ name: string }>(
        sql`SELECT relname AS name FROM pg_class
          WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace`,
      );
      const filled = async () => {
        const names: string[] = [];
        for (const { name } of tables) {
          const { rows } = await every.db.execute(
            sql`SELECT 1 FROM ${sql.identifier(name)} LIMIT 1`,
          );
          if (rows.length) names.push(name);
        }
        return names.sort();
      };
      expect(await filled()).toEqual(tables.map(({ name }) => name).sort());
      await createAccountDeletionService({
        db: every.db,
        encryptionKey,
        google: {},
        now: () => clock,
        plaid: undefined,
        x: {},
      }).deleteAccount(id, { confirmation, password });
      expect(await filled()).toEqual(ownerless);
    } finally {
      await every.close();
    }
  }, 60_000);
});
