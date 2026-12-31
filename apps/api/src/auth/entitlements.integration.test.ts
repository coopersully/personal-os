import { createHash, randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  accessTokens,
  calendarAccounts,
  computerAccess,
  computers,
  createDatabaseClient,
  type DatabaseClient,
  invitations,
  migrateDatabase,
  users,
  waitlistEntries,
} from "@personal-os/database";
import * as databaseSchema from "@personal-os/database/schema";
import { textingAgentScopes, userSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { createApp, type PersonalOsApp } from "../app.js";
import { loadConfig } from "../config.js";
import { hashPassword, hashToken } from "../security.js";
import { getAccountEntitlements } from "./account-entitlements.js";
import { createOAuthService } from "./oauth-service.js";
import { createAuthService } from "./service.js";

describe.sequential("invitation workspace authority", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let auth: ReturnType<typeof createAuthService>;
  let ownerId: string;
  const now = () => new Date("2026-12-18T12:00:00Z");
  const metadata = { ipAddress: null, userAgent: "test" };
  const account = { displayName: "Tester", password: "FixtureOnly123!", planningTimezone: "UTC" };
  const mcpSecret = "fixture-only-internal-mcp-key-000000000000";
  const key = Buffer.alloc(32, 1).toString("base64");

  const startVerification = vi.fn(async () => ({ sid: "VEexample", status: "pending" }));
  const checkVerification = vi.fn(async () => "approved" as const);
  const handler = vi.fn(() => new Response("private"));
  const request = (authorization: string, path: string, method = "GET", body?: unknown) =>
    app.request(path, {
      method,
      headers: { authorization, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const environment = () => ({
    NODE_ENV: "test",
    APP_BASE_URL: "http://localhost:8081",
    API_BASE_URL: "http://localhost:8787",
    DATABASE_URL: container.getConnectionUri(),
    APP_ENCRYPTION_KEY: key,
    MCP_INTERNAL_SECRET: mcpSecret,
    GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
    X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
    OWNER_EMAILS: "owner@example.com",
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const config = loadConfig(environment());
    app = createApp({
      config,
      db: database.db,
      now,
      log: () => {},
      twilio: {
        startVerification,
        checkVerification,
        sendMessage: vi.fn(),
        getMessageOccurredAt: vi.fn(),
        validateWebhook: vi.fn(),
      },
    });
    app.get("/v1/finances/authority-probe", handler);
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

  it("limits how many confirmation emails one account can send", async () => {
    const { code } = await auth.createInvitation(ownerId, { expiresInDays: 1 });
    const created = await auth.register(
      { ...account, email: "sender@example.com", inviteCode: code },
      metadata,
    );
    const session = `Session ${created.token}`;
    const change = (email: string) =>
      request(session, "/v1/me", "PATCH", { currentPassword: account.password, email });
    const resend = () => request(session, "/v1/auth/email-verification", "POST");
    expect((await resend()).status).toBe(204);
    for (let sent = 1; sent < 5; sent += 1)
      expect((await change(`stranger-${sent}@example.com`)).status).toBe(200);

    const refused = await change("stranger-5@example.com");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    // The refused change saved nothing, so nobody waits on an email that was never sent.
    expect((await auth.getUser(created.user.id)).email).toBe("stranger-4@example.com");
    expect((await resend()).status).toBe(429);
    expect((await request(session, "/v1/me", "PATCH", { displayName: "Renamed" })).status).toBe(
      200,
    );
  });

  it("limits how many password reset emails one address can be sent", async () => {
    const sent = vi.fn(async () => {});
    const config = loadConfig({ ...environment(), TRUST_PROXY: "true" });
    const recovery = createApp({
      config,
      db: database.db,
      now,
      log: () => {},
      email: { send: sent },
    });
    const ask = (email: string, network: number) =>
      recovery.request("/v1/auth/recovery", {
        body: JSON.stringify({ email }),
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": `2001:db8:0:${network}::1`,
        },
        method: "POST",
      });
    const askAndReceive = async (network: number, received: number) => {
      expect((await ask("owner@example.com", network)).status).toBe(204);
      await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(received));
    };
    for (let asked = 1; asked <= 5; asked += 1) await askAndReceive(1, asked);
    const refused = await ask("OWNER@example.com", 1);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);

    // Someone else using up theirs leaves the owner's own, until one inbox has had 15 in all.
    for (let network = 2; network <= 11; network += 1) await askAndReceive(network, network + 4);
    expect((await ask("owner@example.com", 12)).status).toBe(429);

    // An address with no account is refused at the same point, so the limit gives nothing away.
    for (let network = 1; network <= 15; network += 1)
      expect((await ask("nobody@example.com", network)).status).toBe(204);
    expect((await ask("nobody@example.com", 16)).status).toBe(429);
    await recovery.sendAccountEmails();
    expect(sent).toHaveBeenCalledTimes(15);
  });

  it("counts every address in one IPv6 network as the same sign-in source", async () => {
    const config = loadConfig({
      ...environment(),
      AUTH_RATE_LIMIT_MAX_REQUESTS: "2",
      TRUST_PROXY: "true",
    });
    const limited = createApp({ config, db: database.db, now, log: () => {} });
    const signIn = (address: string) =>
      limited.request("/v1/auth/login", {
        body: JSON.stringify({ email: "owner@example.com", password: "WrongPassword123!" }),
        headers: { "content-type": "application/json", "x-forwarded-for": address },
        method: "POST",
      });
    expect((await signIn("2001:db8:0:1::1")).status).toBe(401);
    expect((await signIn("2001:db8:0:1::2")).status).toBe(401);
    expect((await signIn("2001:db8:0:1:ffff::3")).status).toBe(429);
    expect((await signIn("2001:db8:0:2::1")).status).toBe(401);
  });

  it("preserves an existing session, pending invitations, push charges and Finance facts across 0241", async () => {
    await database.pool.query("CREATE DATABASE entitlement_upgrade");
    const url = new URL(container.getConnectionUri());
    url.pathname = "/entitlement_upgrade";
    const current = resolve("packages/database/migrations");
    const folder = await mkdtemp(resolve(tmpdir(), "personal-os-entitlement-upgrade-"));
    const { db, pool, close } = createDatabaseClient(url.toString());
    try {
      await cp(current, folder, {
        recursive: true,
        filter: (path) => !path.endsWith("_snapshot.json"),
      });
      const path = resolve(folder, "meta/_journal.json");
      const journal = JSON.parse(await readFile(path, "utf8")) as {
        entries: { tag: string; when: number }[];
      };
      const index = journal.entries.findIndex((entry) => entry.tag === "0241_account_entitlements");
      expect(journal.entries[index - 1]?.tag).toBe("0240_native_push_charges");
      await writeFile(
        path,
        JSON.stringify({ ...journal, entries: journal.entries.slice(0, index) }),
      );
      await migrateDatabase(db, folder);
      const owner = randomUUID();
      const email = "upgrade@example.com";
      const token = randomUUID();
      const expires = new Date(now().getTime() + 86_400_000);
      await pool.query(
        `INSERT INTO users(id,email,display_name,password_hash,setup_selected_workspaces)
         VALUES ($1,$2,'Owner',$3,'["finances"]')`,
        [owner, email, await hashPassword(account.password)],
      );
      await pool.query("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES ($1,$2,$3)", [
        owner,
        hashToken(token),
        expires,
      ]);
      await pool.query("INSERT INTO native_push_charges(event_id,user_id) VALUES ($1,$2)", [
        randomUUID(),
        owner,
      ]);
      await pool.query(
        `INSERT INTO finance_person_facts(user_id,fact,amount_cents,source,basis,recorded_by,recorded_by_id)
         VALUES ($1,'commitments',12500,'person','Rent','user',$2)`,
        [owner, owner],
      );
      const pending = [
        { email: "manual@example.com", delivery: "manual", code: "XMNP3245" },
        { email: "linked@example.com", delivery: "waitlist_email", code: "YJKT7645" },
      ];
      for (const invite of pending) {
        if (invite.delivery === "waitlist_email")
          await pool.query(
            `INSERT INTO waitlist_entries(email,first_name,last_name,intended_use,verified_at)
             VALUES ($1,'Lee','Test','Finance',$2)`,
            [invite.email, now()],
          );
        await pool.query(
          `INSERT INTO invitations(code_hash,email,delivery,created_by_user_id,expires_at)
           VALUES ($1,$2,$3,$4,$5)`,
          [hashToken(invite.code), invite.email, invite.delivery, owner, expires],
        );
      }
      const rows = async (sql: string) => (await pool.query(sql)).rows;
      const retained = () =>
        Promise.all([
          rows("SELECT * FROM sessions"),
          rows("SELECT * FROM native_push_charges"),
          rows("SELECT * FROM finance_person_facts"),
          rows(
            "SELECT id,email,delivery,code_hash,redeemed_at,redeemed_by_user_id FROM invitations ORDER BY email",
          ),
        ]);
      const ledger = "SELECT id,hash,created_at FROM drizzle.__drizzle_migrations ORDER BY id";
      const before = await rows(ledger);
      const records = await retained();
      await migrateDatabase(db, current);
      const after = await rows(ledger);
      expect(after.slice(0, index)).toEqual(before);
      expect(after[index].created_at).toBe(String(journal.entries[index]?.when));
      await migrateDatabase(db, current);
      expect(await rows(ledger)).toEqual(after);
      expect(await retained()).toEqual(records);

      await pool.query("UPDATE users SET email_verified_at = $2 WHERE id = $1", [owner, now()]);
      const service = createAuthService({
        db,
        now,
        sessionTtlDays: 7,
        registrationMode: "invite",
        ownerEmails: [email],
      });
      const full = ["calendar", "tasks", "mail", "finances"];
      const principal = await service.authenticateSession(token);
      expect(principal.entitlements).toEqual({ revision: 1, userId: owner, workspaces: full });
      expect(
        (await service.login({ email, password: account.password }, metadata)).user,
      ).toMatchObject({
        canManageInvitations: true,
        entitlementRevision: 1,
        setup: { selectedWorkspaces: ["finances"] },
      });
      for (const invite of pending) {
        const waitlist = invite.delivery === "waitlist_email";
        const input = { ...account, email: invite.email, inviteCode: invite.code };
        if (waitlist)
          await expect(service.register(input, metadata)).rejects.toMatchObject({
            code: "forbidden",
          });
        const session = await service.register(
          input,
          metadata,
          waitlist ? { key, phone: "+12025550128" } : undefined,
        );
        expect(session.user.emailVerified).toBe(waitlist);
        expect((await service.authenticateSession(session.token)).entitlements.workspaces).toEqual(
          full,
        );
        await expect(service.register(input, metadata)).rejects.toMatchObject({
          code: "forbidden",
        });
      }
      await pool.query("UPDATE users SET entitlement_revision = 42 WHERE id = $1", [owner]);
      expect((await service.authenticateSession(token)).entitlements).toEqual(
        principal.entitlements,
      );
      await pool.query(
        `UPDATE users SET workspace_grants = '[]', entitlement_revision = 1 WHERE id = $1`,
        [owner],
      );
      expect((await service.authenticateSession(token)).entitlements).toEqual({
        revision: 2,
        userId: owner,
        workspaces: [],
      });
    } finally {
      await close();
      await rm(folder, { recursive: true, force: true });
    }
  }, 120_000);

  async function invite(email: string, waitlist: boolean) {
    if (waitlist)
      await database.db.insert(waitlistEntries).values({
        email,
        firstName: "Test",
        lastName: "Person",
        intendedUse: "Finance",
        verifiedAt: now(),
      });
    const invitation = await auth.createInvitation(ownerId, {
      email,
      expiresInDays: 1,
      workspaces: ["finances"],
    });
    expect(invitation.workspaces).toEqual(["finances"]);
    return { ...account, email, inviteCode: invitation.code };
  }

  it.each([false, true])(
    "rejects malformed invitation grants before disclosure or verification and again at redemption, waitlist=%s",
    async (waitlist) => {
      const input = await invite(`invalid-grant-${waitlist}@example.com`, waitlist);
      const { inviteCode, email } = input;
      const phone = "+12025550191";
      const start = () => request("", "/v1/auth/invitations/phone", "POST", { inviteCode, phone });
      expect(await auth.invitationDetails(inviteCode)).toMatchObject({ valid: true });
      // A valid challenge may already have been issued before the invitation changed.
      const challenge = waitlist ? (await (await start()).json()).challenge : undefined;
      if (waitlist) expect(challenge).toEqual(expect.any(String));
      startVerification.mockClear();
      checkVerification.mockClear();
      await database.pool.query(
        "UPDATE invitations SET workspace_grants=$1::jsonb WHERE code_hash=$2",
        [
          JSON.stringify(waitlist ? ["unknown-grant"] : ["finances", "finances"]),
          hashToken(inviteCode),
        ],
      );
      const validation = await request("", "/v1/auth/invitations/validate", "POST", { inviteCode });
      expect(validation.status).toBe(200);
      expect(await validation.json()).toEqual({ valid: false });
      expect((await start()).status).toBe(403);
      const registration = await request("", "/v1/auth/register", "POST", {
        ...input,
        ...(waitlist ? { phoneChallenge: challenge, phoneCode: "123456" } : {}),
      });
      expect(registration.status).toBe(403);
      expect(await registration.text()).not.toContain(email);
      expect(startVerification).not.toHaveBeenCalled();
      expect(checkVerification).not.toHaveBeenCalled();
      await expect(
        auth.register(input, metadata, waitlist ? { phone, key } : undefined),
      ).rejects.toMatchObject({ code: "forbidden" });
      expect(
        await database.db.query.users.findFirst({ where: eq(users.email, email) }),
      ).toBeUndefined();
      expect(
        await database.db.query.invitations.findFirst({ where: eq(invitations.email, email) }),
      ).toMatchObject({ redeemedAt: null, redeemedByUserId: null });
    },
  );

  it("offers only reviewed access and fails closed when waitlist proof disappears", async () => {
    for (const workspaces of [["mail"], ["finances", "tasks"]] as const)
      await expect(
        auth.createInvitation(ownerId, { expiresInDays: 1, workspaces: [...workspaces] }),
      ).rejects.toMatchObject({ code: "invalid_request" });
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

  it("reports account access and its revisions without trusting profile edits", async () => {
    const email = "revision@example.com";
    const invitation = await auth.createInvitation(ownerId, { email, expiresInDays: 1 });
    const { user, token } = await auth.register(
      { ...account, email, inviteCode: invitation.code },
      metadata,
    );
    expect(user.entitlementRevision).toBe(1);
    const { entitlementRevision, workspaces: _workspaces, ...legacy } = user;
    expect(userSchema.parse(legacy)).toEqual(legacy);
    expect(userSchema.safeParse({ ...legacy, entitlementRevision: 0 }).success).toBe(false);
    const session = `Session ${token}`;
    const check = async (
      revision: number,
      workspaces = ["calendar", "tasks", "mail", "finances"],
    ) => {
      const response = await request(session, "/v1/me");
      expect(response.status).toBe(200);
      const current = (await response.json()).user;
      expect(userSchema.parse(current)).toMatchObject({
        id: user.id,
        entitlementRevision: revision,
        workspaces,
      });
      expect(current).not.toHaveProperty("workspaceGrants");
      expect(current).not.toHaveProperty("entitlements");
    };
    await check(1);
    const profile = await request(session, "/v1/me", "PATCH", {
      displayName: "Edited",
      entitlementRevision: 20,
      workspaces: ["mail"],
    });
    expect((await profile.json()).user).toMatchObject({
      displayName: "Edited",
      entitlementRevision,
    });
    await check(1);
    await database.db
      .update(users)
      .set({ workspaceGrants: ["finances"] })
      .where(eq(users.id, user.id));
    await check(2, ["finances"]);
    const setup = await request(session, "/v1/setup", "PATCH", {
      action: "preferences",
      selectedWorkspaces: ["calendar"],
    });
    expect((await setup.json()).user.entitlementRevision).toBe(2);
    await check(2, ["finances"]);
    expect(
      (await auth.login({ email, password: account.password }, metadata)).user.entitlementRevision,
    ).toBe(2);
    await database.db.update(users).set({ workspaceGrants: [] }).where(eq(users.id, user.id));
    await check(3, []);
  });

  it("rechecks old credentials on downgrade, leaving a wider agent only the Finance steps read", async () => {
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
    for (const credential of [session, bearer])
      expect((await request(credential, "/v1/calendars")).status).toBe(200);
    expect((await request(session, "/v1/finances/person-facts")).status).toBe(200);
    const tokens = async () => (await (await request(session, "/v1/access-tokens")).json()).tokens;
    expect(await tokens()).toMatchObject([{ id: agent.id, scopes: agent.scopes }]);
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
    expect(await tokens()).toMatchObject([
      {
        id: agent.id,
        scopes: [],
        limitedAccess: { grantedScopes: agent.scopes, available: "finance_upkeep_read" },
      },
    ]);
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
    }
    expect((await request(session, "/v1/finances/person-facts")).status).toBe(200);
    for (const path of ["/v1/finances/person-facts", "/v1/assistant/context"])
      expect((await request(bearer, path)).status, path).toBe(403);
    const edit = {
      expectedVersion: 0,
      overlay: { defaults: [{ id: "monthly", enabled: false, text: null }], added: [] },
    };
    expect((await request(bearer, steps, "PUT", edit)).status).toBe(403);
    expect((await request(session, steps, "PUT", edit)).status).toBe(200);
    await database.db.update(users).set({ workspaceGrants: [] }).where(eq(users.id, user.id));
    expect(await tokens()).toMatchObject([
      {
        id: agent.id,
        scopes: [],
        limitedAccess: { grantedScopes: agent.scopes, available: "none" },
      },
    ]);
    expect((await request(session, steps)).status).toBe(403);
    expect((await request(bearer, steps)).status).toBe(403);
    expect(await getAccountEntitlements(database.db, user.id)).toEqual({
      userId: user.id,
      revision: 3,
      workspaces: [],
    });
    expect(await getAccountEntitlements(database.db, crypto.randomUUID())).toBeNull();
  });

  it("runs a Finances-only account and its agent without opening another workspace", async () => {
    const { user, token } = await auth.register(
      await invite("finance-only@example.com", false),
      metadata,
    );
    expect(user.workspaces).toEqual(["finances"]);
    const session = `Session ${token}`;
    const status = async (credential: string, path: string, method = "GET", body?: unknown) =>
      (await request(credential, path, method, body)).status;
    const closed = [
      "/v1/calendars",
      "/v1/tasks",
      "/v1/mail/threads",
      "/v1/reminders",
      "/v1/goals",
      "/v1/habits",
      "/v1/knowledge/export",
      "/v1/knowledge/overview",
      `/v1/knowledge/${crypto.randomUUID()}/usage`,
      "/v1/today/dashboard",
      "/v1/manager/chat",
      "/v1/decisions/schedule/tasks",
      "/v1/friends",
      "/v1/rituals",
      "/v1/connectors",
      "/v1/audit",
      "/v1/texting",
      "/v1/daily-brief",
      "/v1/weather",
      "/v1/desktop/activity",
      "/v1/invitations",
      "/v1/workspaces/mail/search?q=rent",
      "/v1/workspaces/tasks/settings",
      "/v1/assistant/profiles/mail",
      "/v1/assistant/attention?domain=mail",
      "/v1/finances/setup/mail-accounts",
    ];
    const finance = [
      "/v1/finances/status",
      "/v1/finances/transactions",
      "/v1/finances/person-facts",
      "/v1/finances/balance-history",
      "/v1/finances/months",
      "/v1/workspaces/finances/settings",
      "/v1/workspaces/finances/search?q=rent",
      "/v1/assistant/context",
      "/v1/assistant/setup-status",
      "/v1/assistant/work-items",
      "/v1/assistant/profiles/finances",
      "/v1/assistant/attention?domain=finances",
    ];
    for (const path of closed) expect(await status(session, path), path).toBe(403);
    expect(await status("Session unknown", "/v1/agents/overview")).toBe(401);
    for (const path of [
      ...finance,
      "/v1/me",
      "/v1/agent-accounts",
      "/v1/decisions/deferred",
      "/v1/decisions/open",
      "/v1/appearances",
    ])
      expect(await status(session, path), path).toBe(200);
    const agents = await request(session, "/v1/agents/overview?since=2026-07-14T04:00:00.000Z");
    expect(agents.status).toBe(200);
    const overview = await agents.json();
    expect(overview.agents.map(({ agent }: { agent: string }) => agent)).toEqual(["finances"]);
    expect(await status(session, "/v1/me", "PATCH", { displayName: "Renamed" })).toBe(200);

    // The person can give an agent Finances and nothing else.
    const issue = (scopes: string[]) =>
      request(session, "/v1/access-tokens", "POST", { name: "Finance agent", scopes });
    for (const scopes of [["mail:read"], ["finances:read", "knowledge:read"]])
      expect((await issue(scopes)).status).toBe(403);
    const issued = await issue(["finances:read", "finances:write"]);
    expect(issued.status).toBe(201);
    const manual = `Bearer ${(await issued.json()).token.token}`;

    // A client that asks for everything is offered, and granted, only Finances.
    const oauth = createOAuthService({
      db: database.db,
      now,
      resource: "http://localhost:8787/mcp",
    });
    const redirectUri = "https://client.example/callback";
    const client = await oauth.registerClient("Fixture", [redirectUri]);
    const codeVerifier = "v".repeat(43);
    const query = {
      client_id: client.client_id,
      redirect_uri: redirectUri,
      response_type: "code",
      code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
      code_challenge_method: "S256",
      resource: "http://localhost:8787/mcp",
    };
    const cookie = `personal_os_session=${token}`;
    await database.db.update(users).set({ emailVerifiedAt: now() }).where(eq(users.id, user.id));
    const asked = await app.request(`/v1/oauth/approval?${new URLSearchParams(query)}`, {
      headers: { cookie },
    });
    expect(asked.status).toBe(200);
    expect((await asked.json()).approval.options).toEqual([
      { area: "finances", levels: ["off", "read", "change"] },
    ]);
    const withoutAny = await app.request(
      `/v1/oauth/approval?${new URLSearchParams({ ...query, scope: "mail:read" })}`,
      { headers: { cookie } },
    );
    expect((await withoutAny.json()).approval.options).toEqual([]);
    const approve = (scope?: string) =>
      app.request("/v1/oauth/approval", {
        method: "POST",
        headers: { cookie, origin: "http://localhost:8787", "content-type": "application/json" },
        body: JSON.stringify({
          request: { ...query, ...(scope ? { scope } : {}) },
          access: { finances: "change", mail: "change" },
          account: user.id,
        }),
      });
    expect((await approve("mail:read")).status).toBe(403);
    const approved = await approve();
    const code = new URL((await approved.json()).redirectTo).searchParams.get("code") ?? "";
    const grant = await oauth.exchangeCode({
      code,
      clientId: client.client_id,
      redirectUri,
      resource: "http://localhost:8787/mcp",
      codeVerifier,
    });
    const renewed = await oauth.refresh({
      clientId: client.client_id,
      resource: "http://localhost:8787/mcp",
      refreshToken: grant.refresh_token,
    });
    const mcp = "http://localhost:8787/mcp";
    for (const [bearer, resource] of [[manual], [`Bearer ${renewed.access_token}`, mcp]]) {
      const send = (path: string, method = "GET", body?: unknown) =>
        app.request(path, {
          method,
          headers: {
            authorization: bearer ?? "",
            "content-type": "application/json",
            ...(resource
              ? { "x-personal-os-mcp-resource": resource, "x-personal-os-mcp-key": mcpSecret }
              : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
      for (const path of closed) expect((await send(path)).status, path).toBe(403);
      for (const path of finance) expect((await send(path)).status, path).toBe(200);
      const { context } = await (await send("/v1/assistant/context")).json();
      expect(context.access.grantedScopes).toEqual(["finances:read", "finances:write"]);
      expect((await send("/v1/access-tokens")).status).toBe(403);
      expect((await send("/v1/me", "PATCH", { displayName: "Agent" })).status).toBe(403);
    }
    const { tokens } = await (await request(session, "/v1/access-tokens")).json();
    expect(tokens).toMatchObject([{ scopes: ["finances:read", "finances:write"] }]);
    expect(tokens[0]).not.toHaveProperty("limitedAccess");
  });

  async function inventorySnapshot<T>(read: (db: DatabaseClient["db"]) => Promise<T>) {
    const statements: string[] = [];
    const db = drizzle(database.pool, {
      schema: databaseSchema,
      logger: {
        logQuery(sql) {
          statements.push(sql);
        },
      },
    });
    const result = await read(db);
    // Separate SELECTs can pair the pre-revocation credential with post-downgrade grants.
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('"workspace_grants"');
    expect(statements[0]).not.toMatch(/token_hash|password_hash|encrypted_verified_phone/);
    expect(JSON.stringify(result)).not.toMatch(
      /tokenHash|passwordHash|workspaceGrants|entitlementRevision/,
    );
    return result;
  }

  it("never describes an expired or revoked personal token as usable after downgrade", async () => {
    const { userId, session } = await credentials("inactive@example.com");
    await database.db.delete(accessTokens).where(eq(accessTokens.userId, userId));
    const agent = await auth.createAccessToken(userId, {
      name: "Wide",
      scopes: ["calendar:read", "finances:read"],
    });
    await database.db
      .update(users)
      .set({ workspaceGrants: ["finances"] })
      .where(eq(users.id, userId));
    const list = () =>
      inventorySnapshot((db) =>
        createAuthService({ db, now, sessionTtlDays: 7 }).listAccessTokens(userId),
      );
    expect(await list()).toMatchObject([
      { id: agent.id, limitedAccess: { available: "finance_upkeep_read" } },
    ]);
    await database.db
      .update(accessTokens)
      .set({ expiresAt: now() })
      .where(eq(accessTokens.id, agent.id));
    const inventory = async () =>
      (await (await request(session, "/v1/access-tokens")).json()).tokens;
    const inactive = [
      {
        id: agent.id,
        scopes: [],
        limitedAccess: { grantedScopes: agent.scopes, available: "none" },
      },
    ];
    expect(await inventory()).toMatchObject(inactive);
    expect(await list()).toMatchObject(inactive);
    await database.db
      .update(accessTokens)
      .set({ expiresAt: null, revokedAt: now() })
      .where(eq(accessTokens.id, agent.id));
    expect(await inventory()).toMatchObject(inactive);
    expect(await list()).toMatchObject(inactive);
  });

  async function credentials(email: string) {
    const invitation = await auth.createInvitation(ownerId, { email, expiresInDays: 1 });
    const first = await auth.register({ ...account, email, inviteCode: invitation.code }, metadata);
    const agent = await auth.createAccessToken(first.user.id, {
      name: "Manual",
      scopes: ["finances:read"],
    });
    return {
      userId: first.user.id,
      session: `Session ${first.token}`,
      bearer: `Bearer ${agent.token}`,
      agent,
    };
  }

  it("rolls back account changes and keeps the verification link usable when grants are corrupt", async () => {
    const email = "repair@example.com";
    const { userId } = await credentials(email);
    const token = await auth.createEmailVerificationToken(userId);
    const state = async () =>
      (
        await database.pool.query(
          `SELECT u.email_verified_at, u.display_name, u.setup_selected_workspaces, t.used_at,
        (SELECT count(*)::int FROM sessions s WHERE s.user_id=u.id) AS session_count
      FROM users u JOIN account_action_tokens t ON u.id=t.user_id
      WHERE u.id=$1 AND t.purpose='email_verification'`,
          [userId],
        )
      ).rows;
    const before = await state();
    expect(before).toMatchObject([{ email_verified_at: null, used_at: null, session_count: 1 }]);
    await database.pool.query("UPDATE users SET workspace_grants=$1::jsonb WHERE id=$2", [
      JSON.stringify(["private-value"]),
      userId,
    ]);
    const login = () =>
      request("", "/v1/auth/login", "POST", { email, password: account.password });
    const verify = () => request("", "/v1/auth/email-verification/confirm", "POST", { token });
    for (const action of [login, verify]) {
      const failure = await action();
      expect(failure.status).toBe(500);
      expect(failure.headers.has("set-cookie")).toBe(false);
      expect(await failure.json()).toMatchObject({
        error: { code: "internal_error", message: "Account access could not be verified." },
      });
      expect(await state()).toEqual(before);
    }
    const failure = { code: "internal_error" };
    await expect(auth.updateUser(userId, { displayName: "Changed" })).rejects.toMatchObject(
      failure,
    );
    await expect(
      auth.updateAccountSetup(userId, { action: "preferences", selectedWorkspaces: ["calendar"] }),
    ).rejects.toMatchObject(failure);
    expect(await state()).toEqual(before);
    await database.db
      .update(users)
      .set({ workspaceGrants: ["finances"] })
      .where(eq(users.id, userId));
    expect((await login()).status).toBe(200);
    const confirmed = await verify();
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).user).toMatchObject({
      emailVerified: true,
      entitlementRevision: 3,
    });
    expect((await verify()).status).toBe(400);
    expect(await state()).toMatchObject([
      { email_verified_at: now(), used_at: now(), session_count: 2 },
    ]);
  });

  it("claims password reset links once and revokes the prior sessions", async () => {
    const email = "reset-once@example.com";
    const { session } = await credentials(email);
    const reset = await auth.createPasswordResetToken(email);
    if (!reset) throw new Error("Missing password reset link");
    const password = "LocalNewPassword123!";
    await auth.resetPassword(reset.token, password);
    await expect(auth.resetPassword(reset.token, account.password)).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect((await request(session, "/v1/me")).status).toBe(401);
    await expect(auth.login({ email, password }, metadata)).resolves.toMatchObject({
      user: { email },
    });
  });

  it("ends agent access with a reset only when asked", async () => {
    const email = "reset-agents@example.com";
    const { bearer, session, userId } = await credentials(email);
    const { sessionId } = await auth.authenticateSession(session.slice("Session ".length));
    const reset = async (disconnectAgents: boolean) => {
      const link = await auth.createPasswordResetToken(email);
      await auth.resetPassword(link?.token ?? "", account.password, disconnectAgents);
    };
    const [connection] = await database.db
      .select({ id: accessTokens.authorizationConnectionId })
      .from(accessTokens)
      .where(eq(accessTokens.userId, userId));
    const [computer] = await database.db
      .insert(computers)
      .values({
        userId,
        name: "Mac",
        platform: "macos",
        kind: "laptop",
        machineHash: randomUUID(),
        tokenHash: randomUUID(),
      })
      .returning();
    if (!connection || !computer) throw new Error("The app was not connected");
    const grant = { computerId: computer.id, connectionId: connection.id, level: "run" as const };
    await database.db.insert(computerAccess).values(grant);
    const reach = async () =>
      (
        await database.db
          .select()
          .from(computerAccess)
          .where(eq(computerAccess.computerId, computer.id))
      ).length;
    const path = "/v1/finances/authority-probe";
    await reset(false);
    expect((await request(bearer, path)).status).toBe(200);
    expect(await reach()).toBe(1);
    await reset(true);
    expect((await request(bearer, path)).status).toBe(401);
    expect(await reach()).toBe(0);
    // A request that arrived on the old session can't make a new token afterwards.
    await expect(
      auth.createAccessToken(userId, { name: "Late", scopes: ["finances:read"] }, sessionId),
    ).rejects.toMatchObject({ code: "unauthorized" });
    handler.mockClear();
  });

  it("redacts corrupted grants before any handler can run for either credential", async () => {
    const { userId, session, bearer } = await credentials("invalid@example.com");
    const path = "/v1/finances/authority-probe";
    for (const credential of [session, bearer])
      expect((await request(credential, path)).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(2);
    handler.mockClear();
    await database.pool.query("UPDATE users SET workspace_grants = $1::jsonb WHERE id=$2", [
      JSON.stringify(["private-value"]),
      userId,
    ]);
    for (const credential of [session, bearer]) {
      const failure = await request(credential, path);
      expect(failure.status).toBe(500);
      expect(await failure.json()).toEqual({
        error: {
          code: "internal_error",
          message: "Account access could not be verified.",
          requestId: expect.any(String),
        },
      });
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("lets only the owner list and revoke existing sessions and personal tokens after downgrade", async () => {
    const email = "revoke@example.com";
    const { userId, session, bearer, agent } = await credentials(email);
    const other = await credentials("other@example.com");
    const second = await auth.login({ email, password: account.password }, metadata);
    const secondId = (await auth.authenticateSession(second.token)).sessionId;
    const [foreign] = await auth.listSessions(other.userId);
    if (!foreign || !secondId) throw new Error("Missing sessions");
    await database.db.update(users).set({ workspaceGrants: [] }).where(eq(users.id, userId));
    expect(
      (await request(session, "/v1/access-tokens", "POST", { name: "New", scopes: ["mail:read"] }))
        .status,
    ).toBe(403);
    await expect(
      auth.createAccessToken(userId, { name: "New", scopes: ["mail:read"] }),
    ).rejects.toMatchObject({ code: "forbidden" });
    for (const [path, key, ownId, otherId, replay] of [
      ["/v1/sessions", "sessions", secondId, foreign.id, `Session ${second.token}`],
      ["/v1/access-tokens", "tokens", agent.id, other.agent.id, bearer],
    ] as const) {
      const listing = await request(session, path);
      expect(listing.status).toBe(200);
      const ids = (await listing.json())[key].map((row: { id: string }) => row.id);
      expect(ids).toContain(ownId);
      expect(ids).not.toContain(otherId);
      expect((await request(bearer, path)).status).toBe(403);
      expect((await request(bearer, `${path}/${ownId}`, "DELETE")).status).toBe(403);
      expect((await request(session, `${path}/${otherId}`, "DELETE")).status).toBe(404);
      expect((await request(session, `${path}/${ownId}`, "DELETE")).status).toBe(204);
      expect((await request(replay, "/v1/me")).status).toBe(401);
    }
    expect((await request(other.session, "/v1/me")).status).toBe(200);
    expect((await request(other.bearer, "/v1/finances/agent-steps")).status).toBe(200);
  });

  it.each([false, true])(
    "locks current grants at exchange and refresh and preserves owner revocation, texting=%s",
    async (texting) => {
      const { userId, session, bearer } = await credentials(`oauth-${texting}@example.com`);
      const resource = `http://localhost:8787/mcp${texting ? "/texting" : ""}`;
      const service = createOAuthService({
        db: database.db,
        now,
        resource,
        ...(texting ? { supportedScopes: textingAgentScopes } : {}),
      });
      const redirectUri = "https://client.example/callback";
      const { client_id: clientId } = await service.registerClient("Fixture", [redirectUri]);
      const codeVerifier = "v".repeat(43);
      const scopes = service.parseScopes(texting ? "texting:read" : "calendar:read finances:read");
      const authorize = (id: string) =>
        service.authorize({
          clientId,
          redirectUri,
          userId: id,
          codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url"),
          scopes,
        });
      const exchange = (code: string) =>
        service.exchangeCode({ code, clientId, redirectUri, resource, codeVerifier });
      const refresh = (refreshToken: string) =>
        service.refresh({ clientId, resource, refreshToken });
      const foreign = await exchange(await authorize(ownerId));
      const issued = await exchange(await authorize(userId));
      const current = await refresh(issued.refresh_token);
      const unusedCode = await authorize(userId);
      await database.db
        .update(users)
        .set({ workspaceGrants: ["finances"] })
        .where(eq(users.id, userId));
      const snapshot = async () =>
        (
          await database.pool.query(
            `SELECT
        (SELECT count(*) FROM access_tokens WHERE user_id=$1) AS bearer,
        (SELECT count(*) FROM oauth_refresh_tokens WHERE user_id=$1 AND replaced_at IS NULL) AS refresh,
        (SELECT count(*) FROM oauth_authorization_codes WHERE user_id=$1 AND used_at IS NULL) AS code,
        (SELECT count(*) FROM oauth_access_token_rotations WHERE user_id=$1) AS rotations`,
            [userId],
          )
        ).rows[0];
      const before = await snapshot();
      await expect(authorize(userId)).rejects.toMatchObject({ code: "forbidden" });
      await expect(exchange(unusedCode)).rejects.toMatchObject({ code: "forbidden" });
      await expect(refresh(current.refresh_token)).rejects.toMatchObject({ code: "forbidden" });
      expect(await snapshot()).toEqual(before);
      const path = "/v1/oauth/clients";
      const id = texting ? `texting:${clientId}` : clientId;
      const target = `${path}/${encodeURIComponent(id)}`;
      expect(
        await inventorySnapshot((db) =>
          createOAuthService({ db, now, resource }).listAuthorizedClients(userId),
        ),
      ).toMatchObject([
        { id: clientId, scopes: [], limitedAccess: { grantedScopes: scopes, available: "none" } },
      ]);
      expect((await (await request(session, path)).json()).clients).toEqual([
        expect.objectContaining({
          id,
          scopes: [],
          limitedAccess: { grantedScopes: scopes, available: "none" },
        }),
      ]);
      expect((await request(bearer, path)).status).toBe(403);
      expect((await request(bearer, target, "DELETE")).status).toBe(403);
      expect((await request(session, target, "DELETE")).status).toBe(204);
      expect((await (await request(session, path)).json()).clients).toEqual([]);
      await expect(
        auth.authenticateAccessToken(current.access_token, resource),
      ).rejects.toMatchObject({ code: "unauthorized" });
      await expect(refresh(current.refresh_token)).rejects.toMatchObject({ code: "unauthorized" });
      await expect(refresh(foreign.refresh_token)).resolves.toHaveProperty("access_token");
    },
  );
});
