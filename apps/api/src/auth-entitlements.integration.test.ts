import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  invitations,
  migrateDatabase,
  users,
  waitlistEntries,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { getAccountEntitlements } from "./account-entitlements.js";
import { createApp, type PersonalOsApp } from "./app.js";
import { createAuthService } from "./auth-service.js";
import { loadConfig } from "./config.js";

describe.sequential("invitation workspace authority", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let auth: ReturnType<typeof createAuthService>;
  let ownerId: string;
  const now = () => new Date("2026-12-18T12:00:00Z");
  const metadata = { ipAddress: null, userAgent: "test" };
  const account = { displayName: "Tester", password: "FixtureOnly123!", planningTimezone: "UTC" };
  const key = Buffer.alloc(32, 1).toString("base64");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: key,
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      OWNER_EMAILS: "owner@example.com",
    });
    app = createApp({ config, db: database.db, now, log: () => {} });
    auth = createAuthService({
      db: database.db,
      now,
      sessionTtlDays: 7,
      ownerEmails: ["owner@example.com"],
    });
    ownerId = (await auth.register({ ...account, email: "owner@example.com" }, metadata)).user.id;
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function invite(email: string, waitlist: boolean) {
    if (waitlist)
      await database.db.insert(waitlistEntries).values({
        email,
        firstName: "Test",
        lastName: "Person",
        intendedUse: "Finance",
        verifiedAt: now(),
      });
    const invitation = await auth.createInvitation(ownerId, { email, expiresInDays: 1 });
    // Restricted issuance stays closed outside this isolated fixture.
    await database.db
      .update(invitations)
      .set({ workspaceGrants: ["finances"] })
      .where(eq(invitations.id, invitation.id));
    return { ...account, email, inviteCode: invitation.code };
  }

  it("keeps issuance closed and fails closed when waitlist proof disappears", async () => {
    await expect(
      auth.createInvitation(ownerId, { expiresInDays: 1, workspaces: ["finances"] }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const input = await invite("lost@example.com", true);
    await database.db
      .update(waitlistEntries)
      .set({ verifiedAt: null })
      .where(eq(waitlistEntries.email, input.email));
    expect(await auth.invitationDetails(input.inviteCode)).toEqual({ valid: false });
    await expect(auth.register(input, metadata)).rejects.toMatchObject({ code: "forbidden" });
    expect(
      await database.db.query.users.findFirst({ where: eq(users.email, input.email) }),
    ).toBeUndefined();
  });

  it("allows open registration without a code but never ignores an invitation supplied in open mode", async () => {
    const open = createAuthService({
      db: database.db,
      now,
      sessionTtlDays: 7,
      registrationMode: "open",
    });
    const direct = await open.register({ ...account, email: "open@example.com" }, metadata);
    expect((await open.authenticateSession(direct.token)).scopes.has("calendar:read")).toBe(true);
    const input = await invite("open-invite@example.com", false);
    expect(await open.invitationDetails(input.inviteCode)).toEqual({ valid: true });
    const session = await open.register(input, metadata);
    expect((await open.authenticateSession(session.token)).scopes.has("calendar:read")).toBe(false);
    expect(await open.invitationDetails(input.inviteCode)).toEqual({ valid: false });
    await expect(
      open.register({ ...input, email: "replay@example.com" }, metadata),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it.each([false, true])("binds grants with redemption, waitlist=%s", async (waitlist) => {
    const input = await invite(`beta-${waitlist}@example.com`, waitlist);
    if (waitlist)
      await expect(auth.register(input, metadata)).rejects.toMatchObject({ code: "forbidden" });
    const session = await auth.register(
      input,
      metadata,
      waitlist ? { key, phone: "+12025550128" } : undefined,
    );
    const userId = session.user.id;
    expect(session.user.emailVerified).toBe(waitlist);
    expect(session.user.setup.selectedWorkspaces).toEqual(["finances"]);
    expect(
      await database.db.query.calendarAccounts.findFirst({
        where: eq(calendarAccounts.userId, userId),
      }),
    ).toBeUndefined();
    await expect(auth.register(input, metadata)).rejects.toMatchObject({ code: "forbidden" });
    await auth.updateAccountSetup(userId, {
      action: "preferences",
      selectedWorkspaces: ["calendar", "tasks"],
    });
    expect(await getAccountEntitlements(database.db, userId)).toEqual({
      userId,
      revision: 1,
      workspaces: ["finances"],
    });
    const principal = await auth.authenticateSession(session.token);
    expect(principal.scopes.has("calendar:read")).toBe(false);
    expect(principal.scopes.has("finances:write")).toBe(true);
  });

  it("rechecks old credentials on downgrade, allowing only personal Finance steps and account basics", async () => {
    const invitation = await auth.createInvitation(ownerId, { expiresInDays: 1 });
    const { user, token } = await auth.register(
      { ...account, email: "stale@example.com", inviteCode: invitation.code },
      metadata,
    );
    const agent = await auth.createAccessToken(user.id, {
      name: "Old token",
      scopes: ["calendar:read", "finances:read", "finances:write", "today:read"],
    });
    const session = `Session ${token}`;
    const bearer = `Bearer ${agent.token}`;
    const request = (authorization: string, path: string, method = "GET", body?: unknown) =>
      app.request(path, {
        method,
        headers: { authorization, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    for (const credential of [session, bearer])
      expect((await request(credential, "/v1/calendars")).status).toBe(200);
    await database.db
      .update(users)
      .set({ workspaceGrants: ["finances"] })
      .where(eq(users.id, user.id));
    expect((await auth.authenticateAccessToken(agent.token)).scopes).toEqual(
      new Set(["finances:read"]),
    );
    expect(
      (
        await request(session, "/v1/setup", "PATCH", {
          action: "preferences",
          selectedWorkspaces: ["calendar"],
        })
      ).status,
    ).toBe(200);
    expect(await getAccountEntitlements(database.db, user.id)).toEqual({
      userId: user.id,
      revision: 2,
      workspaces: ["finances"],
    });
    const steps = "/v1/finances/agent-steps";
    for (const credential of [session, bearer]) {
      expect((await request(credential, steps)).status).toBe(200);
      for (const path of [
        "/v1/calendars",
        "/v1/knowledge/export",
        "/v1/today/dashboard",
        "/v1/desktop/activity",
      ]) {
        expect((await request(credential, path)).status, path).toBe(403);
      }
      expect((await request(credential, "/v1/knowledge/search", "POST", {})).status).toBe(403);
      expect((await request(credential, "/v1/native-push/devices/phone", "PUT", {})).status).toBe(
        403,
      );
    }
    const edit = {
      expectedVersion: 0,
      overlay: { defaults: [{ id: "monthly", enabled: false, text: null }], added: [] },
    };
    expect((await request(bearer, steps, "PUT", edit)).status).toBe(403);
    expect((await request(session, steps, "PUT", edit)).status).toBe(200);
    await database.db.update(users).set({ workspaceGrants: [] }).where(eq(users.id, user.id));
    expect((await request(session, steps)).status).toBe(403);
    expect((await request(bearer, steps)).status).toBe(403);
    expect(await getAccountEntitlements(database.db, user.id)).toEqual({
      userId: user.id,
      revision: 3,
      workspaces: [],
    });
    expect(await getAccountEntitlements(database.db, crypto.randomUUID())).toBeNull();
  });
});
