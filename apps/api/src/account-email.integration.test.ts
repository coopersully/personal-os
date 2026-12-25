import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "./app.js";
import { loadConfig } from "./config.js";
import type { EmailMessage } from "./email-delivery.js";
import { AppError } from "./errors.js";
import type { RequestLog } from "./types.js";

const owner = "owner@example.test";
const password = "FixtureOnly123!";

/** Account changes that are already saved when the verification email is sent. */
describe.sequential("verification email delivery", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let failing = false;
  const sent: EmailMessage[] = [];
  const logs: RequestLog[] = [];

  const send = (path: string, body: unknown, session?: string, method = "POST") =>
    app.request(path, {
      body: JSON.stringify(body),
      headers: {
        "content-type": "application/json",
        ...(session ? { authorization: `Session ${session}` } : {}),
      },
      method,
    });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    app = createApp({
      config: loadConfig({
        NODE_ENV: "test",
        APP_BASE_URL: "http://localhost:8081",
        API_BASE_URL: "http://localhost:8787",
        DATABASE_URL: container.getConnectionUri(),
        APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
        GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
        X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
        OWNER_EMAILS: owner,
        REGISTRATION_MODE: "invite",
      }),
      db: database.db,
      email: {
        send: async (message) => {
          if (failing)
            throw new AppError("service_unavailable", "Account email could not be delivered.");
          sent.push(message);
        },
      },
      log: (entry) => logs.push(entry),
      now: () => new Date("2026-12-10T15:00:00Z"),
    });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("signs in a new account whose invitation is spent, and lets setup send another email", async () => {
    const account = { displayName: "Sam Rivera", password, planningTimezone: "UTC" };
    const { sessionToken } = await (
      await send("/v1/auth/register", { ...account, email: owner })
    ).json();
    await database.db
      .update(users)
      .set({ emailVerifiedAt: new Date("2026-12-10T15:00:00Z") })
      .where(eq(users.email, owner));
    const { invitation } = await (await send("/v1/invitations", {}, sessionToken)).json();
    failing = true;
    const registered = await send("/v1/auth/register", {
      ...account,
      email: "sam@example.test",
      inviteCode: invitation.code,
    });
    failing = false;
    expect(registered.status).toBe(201);
    expect(registered.headers.get("set-cookie")).toContain("personal_os_session=");
    const created = await registered.json();
    expect(created.user).toMatchObject({ email: "sam@example.test", emailVerified: false });
    expect(logs).toContainEqual(
      expect.objectContaining({
        event: "account_email_failed",
        path: "/v1/auth/register",
        status: 503,
      }),
    );
    expect(sent.at(-1)?.to).toBe(owner);
    expect((await send("/v1/auth/email-verification", {}, created.sessionToken)).status).toBe(204);
    expect(sent.at(-1)?.to).toBe("sam@example.test");

    // A new address is the one that signs in, so the profile must report it as saved.
    failing = true;
    const renamed = await send(
      "/v1/me",
      { email: "sam.rivera@example.test" },
      created.sessionToken,
      "PATCH",
    );
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).user).toMatchObject({
      email: "sam.rivera@example.test",
      emailVerified: false,
    });
    expect(
      (await send("/v1/auth/login", { email: "sam.rivera@example.test", password })).status,
    ).toBe(200);
    // Asking for the email itself still says when it could not be sent.
    expect((await send("/v1/auth/email-verification", {}, created.sessionToken)).status).toBe(503);
    failing = false;
  });
});
