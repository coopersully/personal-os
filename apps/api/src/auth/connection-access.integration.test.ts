import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  computerAccess,
  computers,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { type AccessScope, managedMailHostScopes, tasksHostScopes } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, isNull } from "drizzle-orm";
import type { Principal } from "../types.js";
import {
  createConnectionAccessService,
  findReturningConnection,
} from "./connection-access-service.js";
import { createOAuthService } from "./oauth-service.js";

describe.sequential("one app, one connection", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  // The database stamps when a token was issued, so the test's clock has to stay just ahead of it.
  const start = () => new Date(Date.now() + 60_000);
  let current = start();
  const resource = "https://mcp.example.com/mcp";
  const oldResource = "https://old.example.com/mcp";
  const callback = "https://claude.example/callback";
  const codeVerifier = "v".repeat(43);
  const onConnectionEnded = vi.fn();
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(() => {
    current = start();
    onConnectionEnded.mockClear();
  });
  const later = (ms: number) => {
    current = new Date(current.getTime() + ms);
  };
  const oauth = (audience = resource) =>
    createOAuthService({
      db: database.db,
      now: () => current,
      onConnectionEnded,
      resource: audience,
    });
  const access = () => createConnectionAccessService({ db: database.db, now: () => current });
  const person = async () => {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Person",
      passwordHash: "unused",
    });
    return { userId, actorId: userId, actorType: "user", scopes: new Set() } as Principal;
  };
  async function connect(
    userId: string,
    options: {
      audience?: string;
      name?: string;
      redirectUri?: string;
      sameAs?: string;
      scopes?: AccessScope[];
    } = {},
  ) {
    const { audience = resource, name = "Claude", redirectUri = callback, sameAs } = options;
    const service = oauth(audience);
    const { client_id: clientId } = await service.registerClient(name, [redirectUri]);
    const code = await service.authorize({
      userId,
      clientId,
      codeChallenge: createHash("sha256").update(codeVerifier).digest("base64url"),
      redirectUri,
      sameAs,
      scopes: options.scopes ?? ["mail:read", "mail:write", "tasks:read"],
    });
    const exchange = () =>
      service.exchangeCode({ clientId, code, codeVerifier, redirectUri, resource: audience });
    const tokens = await exchange();
    const refresh = (refreshToken = tokens.refresh_token) =>
      service.refresh({ clientId, refreshToken, resource: audience });
    const [live] = await liveTokens(userId, clientId);
    if (!live) throw new Error("No live token");
    return { clientId, connectionId: live.authorizationConnectionId, exchange, refresh };
  }
  /** The schedule an app keeps for one of nohmi's agents. */
  async function runAgent(userId: string, connectionId: string, key: "mail" | "tasks") {
    const id = randomUUID();
    const effectiveScopes = [...(key === "mail" ? managedMailHostScopes : tasksHostScopes)];
    await database.db.insert(automationHostSchedules).values({
      id,
      userId,
      authorizationConnectionId: connectionId,
      schedule: {
        id,
        tenantAuthorizationConnectionId: connectionId,
        label: key,
        effectiveScopes,
        lastObservedAt: null,
        version: 1,
        createdAt: current.toISOString(),
        updatedAt: current.toISOString(),
        hostSurface: "codex_desktop",
        hostAutomationId: `${key}-fixture`,
        trigger: {
          type: "recurring",
          recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
        },
        state: "active",
        nextExpectedAt: current.toISOString(),
      },
    });
  }
  const liveTokens = (userId: string, clientId: string) =>
    database.db
      .select()
      .from(accessTokens)
      .where(
        and(
          eq(accessTokens.userId, userId),
          eq(accessTokens.clientId, clientId),
          isNull(accessTokens.revokedAt),
        ),
      );
  const earlier = (userId: string, clientId: string, redirectUri = callback) =>
    findReturningConnection(database.db, {
      userId,
      clientId,
      redirectUri,
      resources: [resource, oldResource],
    });

  it("changes what an app may do on its current login and every renewal after it", async () => {
    const owner = await person();
    const app = await connect(owner.userId);
    const change = (choice: Parameters<ReturnType<typeof access>["change"]>[2]) =>
      access().change(owner, app.connectionId, choice, randomUUID());
    expect(await change({ mail: "read", calendar: "change" })).toMatchObject({
      access: { mail: "read", tasks: "read", calendar: "change" },
    });
    const renewed = await app.refresh();
    expect(new Set(renewed.scope.split(" "))).toEqual(
      new Set(["mail:read", "tasks:read", "calendar:read", "calendar:write"]),
    );
    await change({ mail: "off", tasks: "off" });
    // The renewed login loses it at once, not an hour later.
    const live = await liveTokens(owner.userId, app.clientId);
    for (const { scopes } of live) expect(scopes).toEqual(["calendar:read", "calendar:write"]);
    await expect(change({ calendar: "off" })).rejects.toMatchObject({ code: "invalid_request" });
    const [event] = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, owner.userId),
          eq(auditEvents.action, "agent_connection.access_changed"),
        ),
      )
      .limit(1);
    expect(event).toMatchObject({ entityId: app.connectionId, actorType: "user" });
  });

  it("refuses an agent, another person and an ended connection", async () => {
    const owner = await person();
    const app = await connect(owner.userId);
    const change = (principal: Principal) =>
      access().change(principal, app.connectionId, { mail: "read" }, randomUUID());
    await expect(
      change({ ...owner, actorType: "agent", actorId: randomUUID() }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(change(await person())).rejects.toMatchObject({ code: "not_found" });
    await oauth().revokeAuthorizedClient(owner.userId, app.clientId);
    await expect(change(owner)).rejects.toMatchObject({ code: "not_found" });
  });

  it("carries on the earlier connection and ends its old login", async () => {
    const owner = await person();
    const first = await connect(owner.userId, { audience: oldResource });
    const other = await connect(owner.userId, { name: "Codex" });
    const again = await oauth().registerClient("Claude", [callback]);
    expect(await earlier(owner.userId, again.client_id)).toMatchObject({
      connectionId: first.connectionId,
      scopes: ["mail:read", "mail:write", "tasks:read"],
    });
    later(1_000);
    const second = await connect(owner.userId, { sameAs: first.connectionId });
    expect(second.connectionId).toBe(first.connectionId);
    expect(await liveTokens(owner.userId, first.clientId)).toEqual([]);
    expect(await liveTokens(owner.userId, other.clientId)).toHaveLength(1);
    // The old login still trying to renew must not end the new one.
    later(2 * 60_000);
    await expect(first.refresh()).rejects.toMatchObject({ code: "unauthorized" });
    await expect(first.exchange()).rejects.toMatchObject({ code: "unauthorized" });
    expect(onConnectionEnded).not.toHaveBeenCalled();
    await expect(second.refresh()).resolves.toHaveProperty("access_token");
  });

  it("recognizes an app only by its name and the place it returns to", async () => {
    const owner = await person();
    await connect(owner.userId);
    const local = await connect(owner.userId, {
      name: "Codex",
      redirectUri: "http://127.0.0.1:4312/callback",
    });
    const register = async (name: string, uri: string) =>
      (await oauth().registerClient(name, [uri])).client_id;
    const elsewhere = "https://other.example/callback";
    expect(await earlier(owner.userId, await register("Claude", elsewhere), elsewhere)).toBeNull();
    expect(await earlier(owner.userId, await register("Gemini", callback))).toBeNull();
    expect(await earlier((await person()).userId, local.clientId)).toBeNull();
    const nextPort = "http://localhost:9999/callback";
    expect(await earlier(owner.userId, await register("Codex", nextPort), nextPort)).toMatchObject({
      connectionId: local.connectionId,
    });
  });

  async function reachesComputer(userId: string, connectionId: string) {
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
    if (!computer) throw new Error("Computer was not created");
    await database.db
      .insert(computerAccess)
      .values({ computerId: computer.id, connectionId, level: "run" });
    return async () =>
      (
        await database.db
          .select()
          .from(computerAccess)
          .where(eq(computerAccess.computerId, computer.id))
      ).length;
  }

  it("ends the connection when its sign-in answer is used again much later", async () => {
    const owner = await person();
    const app = await connect(owner.userId);
    const reach = await reachesComputer(owner.userId, app.connectionId);
    later(30_000);
    await expect(app.exchange()).rejects.toMatchObject({ code: "unauthorized" });
    expect(await liveTokens(owner.userId, app.clientId)).toHaveLength(1);
    expect(await reach()).toBe(1);
    later(60_000);
    await expect(app.exchange()).rejects.toMatchObject({ code: "unauthorized" });
    expect(await liveTokens(owner.userId, app.clientId)).toEqual([]);
    expect(await reach()).toBe(0);
    expect(onConnectionEnded).toHaveBeenCalledOnce();
    await expect(app.refresh()).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("lists each app and key once, with what it may do and the agents it runs", async () => {
    const owner = await person();
    const { userId } = owner;
    const claude = await connect(userId);
    const codex = await connect(userId, { name: "Codex", scopes: ["tasks:read"] });
    await runAgent(userId, codex.connectionId, "tasks");
    later(1_000);
    await claude.refresh();
    await database.db.insert(accessTokens).values({
      userId,
      name: "Mac Mini",
      tokenHash: randomUUID(),
      scopes: ["finances:read", "finances:execute"],
      expiresAt: new Date(current.getTime() + 86_400_000),
      createdAt: current,
    });
    const listed = await access().list(owner);
    expect(listed).toHaveLength(3);
    expect(listed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: claude.connectionId,
          kind: "app",
          name: "Claude",
          returnsTo: "claude.example",
          access: { mail: "change", tasks: "read" },
          actsAlone: [],
          live: true,
          expiresAt: null,
          agents: [],
        }),
        expect.objectContaining({ id: codex.connectionId, name: "Codex", agents: ["tasks"] }),
        expect.objectContaining({
          kind: "key",
          name: "Mac Mini",
          returnsTo: null,
          actsAlone: ["finances"],
        }),
      ]),
    );
    expect(await access().list(await person())).toEqual([]);
    await expect(access().list({ ...owner, actorType: "agent" })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("disconnects one app and keeps showing one that signed out by itself", async () => {
    const owner = await person();
    const { userId } = owner;
    const app = await connect(userId);
    const other = await connect(userId, { name: "Codex" });
    await runAgent(userId, app.connectionId, "mail");
    await runAgent(userId, other.connectionId, "tasks");
    await oauth().revokeAuthorizedClient(userId, other.clientId);
    const shown = async () =>
      (await access().list(owner)).map(({ name, live }) => [name, live]).sort();
    expect(await shown()).toEqual([
      ["Claude", true],
      ["Codex", false],
    ]);
    const end = (connectionId: string, principal = owner) =>
      access().disconnect(principal, connectionId, randomUUID());
    await expect(end(app.connectionId, await person())).rejects.toMatchObject({
      code: "not_found",
    });
    await end(app.connectionId);
    await expect(app.refresh()).rejects.toMatchObject({ code: "unauthorized" });
    expect(await shown()).toEqual([["Codex", false]]);
    await end(other.connectionId);
    expect(await shown()).toEqual([]);
  });

  it("stops asking for an app back once another one runs its agents", async () => {
    const owner = await person();
    const old = await connect(owner.userId);
    await runAgent(owner.userId, old.connectionId, "mail");
    await oauth().revokeAuthorizedClient(owner.userId, old.clientId);
    expect(await access().list(owner)).toMatchObject([{ live: false }]);
    const next = await connect(owner.userId, { name: "Codex" });
    await runAgent(owner.userId, next.connectionId, "mail");
    expect(await access().list(owner)).toMatchObject([{ id: next.connectionId, live: true }]);
  });
});
