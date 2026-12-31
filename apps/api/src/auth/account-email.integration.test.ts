import { resolve } from "node:path";
import {
  accountEmails,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "../app.js";
import { loadConfig } from "../config.js";
import type { EmailMessage } from "../email-delivery.js";
import { AppError } from "../errors.js";
import type { RequestLog } from "../types.js";

const owner = "owner@example.test";
const password = "FixtureOnly123!";

/** Account changes that are already saved when the verification email is sent. */
describe.sequential("verification email delivery", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let failing = false;
  let clock = new Date("2026-12-10T15:00:00Z");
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
        AUTH_RATE_LIMIT_MAX_REQUESTS: "100",
        TRUST_PROXY: "true",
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
      now: () => clock,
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
      { currentPassword: password, email: "sam.rivera@example.test" },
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

  it("confirms an email with its code, once, for the person it was sent to", async () => {
    const account = { displayName: "Sam Rivera", password, planningTimezone: "UTC" };
    const ownerSession = (await (await send("/v1/auth/login", { email: owner, password })).json())
      .sessionToken;
    const join = async (email: string) => {
      const { invitation } = await (await send("/v1/invitations", {}, ownerSession)).json();
      const created = await send("/v1/auth/register", {
        ...account,
        email,
        inviteCode: invitation.code,
      });
      return (await created.json()).sessionToken as string;
    };
    const codeSent = () => sent.at(-1)?.text.match(/^\d{6}$/m)?.[0] ?? "";
    const confirm = (code: string, session: string) =>
      send("/v1/auth/email-verification/code", { code }, session);

    const other = await join("other@example.test");
    const otherCode = codeSent();
    const first = await join("code@example.test");
    const code = codeSent();
    expect(code).toMatch(/^\d{6}$/);
    expect((await confirm("12", first)).status).toBe(400);
    if (otherCode !== code) expect((await confirm(otherCode, first)).status).toBe(400);
    const confirmed = await confirm(` ${code.slice(0, 3)} ${code.slice(3)} `, first);
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).user.emailVerified).toBe(true);
    expect((await confirm(code, first)).status).toBe(400);

    // The code stops after 30 minutes; the link in the same email still works.
    const link = sent.at(-2)?.text.match(/verifyEmail=(\S+)/)?.[1] ?? "";
    const began = clock;
    clock = new Date(began.getTime() + 31 * 60_000);
    expect((await confirm(otherCode, other)).status).toBe(400);
    // Four more tries use up the allowance, whatever they say.
    for (let tries = 0; tries < 4; tries += 1) await confirm(otherCode, other);
    const limited = await confirm(otherCode, other);
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(
      (await send("/v1/auth/email-verification/confirm", { token: decodeURIComponent(link) }))
        .status,
    ).toBe(200);
    clock = began;
  });

  const signIn = (network: number, typed = password, email = owner) =>
    app.request("/v1/auth/login", {
      body: JSON.stringify({ email, password: typed }),
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${network}` },
      method: "POST",
    });

  it("asks for the password before moving an account, and tells the address it left", async () => {
    const { sessionToken } = await (await signIn(1)).json();
    const move = (body: object) => send("/v1/me", body, sessionToken, "PATCH");
    const email = "owner.new@example.test";
    sent.length = 0;

    expect((await move({ email: owner, displayName: "Sam" })).status).toBe(200);
    const unasked = await move({ email });
    expect(unasked.status).toBe(403);
    expect((await unasked.json()).error.message).toContain("Enter your password");
    const wrong = await move({ email, currentPassword: "NotThePassword1!" });
    expect(wrong.status).toBe(403);
    expect((await wrong.json()).error.message).toBe("That password is incorrect.");
    expect(sent.filter(({ subject }) => subject === "Your nohmi email was changed")).toEqual([]);

    // The notice waits out an outage instead of being lost with it.
    failing = true;
    expect((await move({ email, currentPassword: password })).status).toBe(200);
    await vi.waitFor(async () => {
      const [waiting] = await database.db.select().from(accountEmails);
      expect(waiting).toMatchObject({ address: owner, attempts: 1, kind: "email_changed" });
      expect(waiting?.nextAttemptAt).toEqual(new Date(clock.getTime() + 60_000));
    });
    failing = false;
    clock = new Date(clock.getTime() + 60_000);
    expect(await app.sendAccountEmails()).toEqual({ failed: 0, expired: 0 });
    expect(sent.at(-1)).toMatchObject({ subject: "Your nohmi email was changed", to: owner });
    const notice = sent.at(-1);
    expect(notice?.text).not.toContain(email);
    expect(notice?.html).not.toContain(email);
    expect(notice?.html).toContain('href="http://localhost:8081/support"');
    expect(notice?.html).toContain('<html lang="en">');
    expect(await database.db.select().from(accountEmails)).toEqual([]);

    // This address was never confirmed, so nobody at it is told.
    sent.length = 0;
    expect((await move({ email: owner, currentPassword: password })).status).toBe(200);
    expect(await database.db.select().from(accountEmails)).toEqual([]);
    expect(sent.map(({ subject }) => subject)).toEqual(["Confirm your nohmi email"]);
  });

  it("gives up on a reset link nobody is waiting for any more", async () => {
    failing = true;
    // An attempt counts before its email is sent. Its retry time says that the send has failed.
    const failed = { attempts: 1, nextAttemptAt: new Date(clock.getTime() + 60_000) };
    expect((await send("/v1/auth/recovery", { email: owner })).status).toBe(204);
    await vi.waitFor(async () =>
      expect(await database.db.select().from(accountEmails)).toMatchObject([failed]),
    );
    // Asking again replaces the first request, whose retry would end the newer link.
    const [first] = await database.db.select().from(accountEmails);
    expect((await send("/v1/auth/recovery", { email: owner })).status).toBe(204);
    await vi.waitFor(async () => {
      const waiting = await database.db.select().from(accountEmails);
      expect(waiting).toMatchObject([failed]);
      expect(waiting[0]?.id).not.toBe(first?.id);
    });
    failing = false;
    clock = new Date(clock.getTime() + 60 * 60_000);
    sent.length = 0;
    expect(await app.sendAccountEmails()).toEqual({ failed: 0, expired: 1 });
    expect(sent).toEqual([]);
  });

  it("stops guessing from many networks without locking the owner out", async () => {
    for (let network = 100; network < 130; network += 1)
      expect((await signIn(network, "Guess1234567!")).status).toBe(401);
    expect((await signIn(130, "Guess1234567!")).status).toBe(429);
    // Even the right password waits, or a guess would show it was right.
    expect((await signIn(130)).status).toBe(429);
    // The owner is already signed in here.
    expect((await signIn(1)).status).toBe(200);

    // From anywhere else, a reset opens sign-in again.
    expect((await send("/v1/auth/recovery", { email: owner })).status).toBe(204);
    const token = await vi.waitFor(() => {
      const link = sent.at(-1)?.text.match(/resetPassword=([^\s]+)/)?.[1];
      if (!link) throw new Error("No reset email yet.");
      return decodeURIComponent(link);
    });
    expect((await send("/v1/auth/password-reset", { password, token })).status).toBe(204);
    expect((await signIn(130)).status).toBe(200);
  });

  it("limits guesses at an address with no account the same way", async () => {
    for (let network = 100; network < 130; network += 1)
      expect((await signIn(network, "Guess1234567!", "nobody@example.test")).status).toBe(401);
    expect((await signIn(130, "Guess1234567!", "nobody@example.test")).status).toBe(429);
  });
});
