import { createHash } from "node:crypto";
import { computerAccess, type Database, users } from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { createOAuthService } from "./oauth-service.js";

const owner = {
  id: crypto.randomUUID(),
  workspaceGrants: ["calendar", "mail", "tasks", "finances"],
  entitlementRevision: 1,
};

const serviceOptions = {
  now: () => new Date("2026-07-21T12:00:00.000Z"),
  resource: "https://mcp.nohmi.example/mcp",
};

describe("OAuth authorized clients", () => {
  it("orders never-used clients by the refresh grant expiry", async () => {
    const db = {
      select: () => ({
        from() {
          return this;
        },
        innerJoin: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: async () => [
                {
                  account: owner,
                  client: { id: "older", name: "Older grant", redirectUris: [] },
                  refresh: {
                    expiresAt: new Date("2026-08-20T12:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: { lastUsedAt: null, scopes: ["mail:read"] },
                },
                {
                  account: owner,
                  client: { id: "newer", name: "Newer grant", redirectUris: [] },
                  refresh: {
                    expiresAt: new Date("2026-08-22T12:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: { lastUsedAt: null, scopes: ["calendar:read"] },
                },
              ],
            }),
          }),
        }),
      }),
    } as unknown as Database;
    const service = createOAuthService({ db, ...serviceOptions });

    await expect(service.listAuthorizedClients(owner.id)).resolves.toEqual([
      {
        id: "newer",
        lastUsedAt: null,
        name: "Newer grant",
        redirectUris: [],
        scopes: ["calendar:read"],
      },
      {
        id: "older",
        lastUsedAt: null,
        name: "Older grant",
        redirectUris: [],
        scopes: ["mail:read"],
      },
    ]);
  });

  it("lists each active client once with its latest token details", async () => {
    const client = {
      id: "mcp-client",
      name: "Codex",
      redirectUris: ["http://127.0.0.1/callback"],
    };
    const refreshOnlyClient = {
      id: "refresh-only-client",
      name: "Claude",
      redirectUris: ["https://claude.example/callback"],
    };
    const db = {
      select: () => ({
        from() {
          return this;
        },
        innerJoin: () => ({
          innerJoin: () => ({
            innerJoin: () => ({
              where: async () => [
                {
                  account: owner,
                  client,
                  refresh: {
                    expiresAt: new Date("2026-08-21T12:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: {
                    expiresAt: new Date("2026-07-21T11:00:00.000Z"),
                    lastUsedAt: null,
                    scopes: ["calendar:read", "mail:read"],
                  },
                },
                {
                  account: owner,
                  client: refreshOnlyClient,
                  refresh: {
                    expiresAt: new Date("2026-08-20T12:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: {
                    expiresAt: new Date("2026-07-21T11:00:00.000Z"),
                    lastUsedAt: new Date("2026-07-21T12:00:00.000Z"),
                    scopes: ["mail:read"],
                  },
                },
                {
                  account: owner,
                  client: refreshOnlyClient,
                  refresh: {
                    expiresAt: new Date("2026-08-23T12:00:00.000Z"),
                    replacedAt: new Date("2026-07-21T11:30:00.000Z"),
                  },
                  token: {
                    expiresAt: new Date("2026-07-21T14:00:00.000Z"),
                    lastUsedAt: new Date("2026-07-21T12:30:00.000Z"),
                    scopes: ["mail:write"],
                  },
                },
                {
                  account: owner,
                  client,
                  refresh: {
                    expiresAt: new Date("2026-08-22T12:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: {
                    expiresAt: new Date("2026-07-21T14:00:00.000Z"),
                    lastUsedAt: new Date("2026-07-21T12:00:00.000Z"),
                    scopes: ["calendar:read", "tasks:read"],
                  },
                },
                {
                  account: owner,
                  client,
                  refresh: {
                    expiresAt: new Date("2026-07-21T11:00:00.000Z"),
                    replacedAt: null,
                  },
                  token: {
                    expiresAt: new Date("2026-07-21T11:00:00.000Z"),
                    lastUsedAt: new Date("2026-07-21T12:30:00.000Z"),
                    scopes: ["mail:write"],
                  },
                },
              ],
            }),
          }),
        }),
      }),
    } as unknown as Database;
    const service = createOAuthService({
      db,
      ...serviceOptions,
    });

    await expect(service.listAuthorizedClients(owner.id)).resolves.toEqual([
      {
        id: "mcp-client",
        lastUsedAt: "2026-07-21T12:00:00.000Z",
        name: "Codex",
        redirectUris: ["http://127.0.0.1/callback"],
        scopes: ["calendar:read", "tasks:read", "mail:read"],
      },
      {
        id: "refresh-only-client",
        lastUsedAt: "2026-07-21T12:00:00.000Z",
        name: "Claude",
        redirectUris: ["https://claude.example/callback"],
        scopes: ["mail:read"],
      },
    ]);
  });

  it("revokes access and refresh tokens together, and what it could do on a computer", async () => {
    const where = vi.fn(() =>
      Object.assign(Promise.resolve(), { returning: async () => [{ connectionId: "one" }] }),
    );
    const forget = vi.fn(() => ({ where }));
    const set = vi.fn(() => ({ where }));
    const update = vi.fn(() => ({ set }));
    const transaction = vi.fn(async (run: (value: { update: typeof update }) => Promise<void>) =>
      run({
        update,
        delete: forget,
        execute: vi.fn().mockResolvedValue(undefined),
        select: () => ({
          from: () => ({
            where: () => ({
              for: () => ({ limit: async () => [owner] }),
              orderBy: () => ({ for: async () => [] }),
            }),
          }),
        }),
      } as { update: typeof update }),
    );
    const db = { transaction } as unknown as Database;
    const now = new Date("2026-07-21T12:00:00.000Z");
    const service = createOAuthService({
      db,
      now: () => now,
      resource: serviceOptions.resource,
    });

    await service.revokeAuthorizedClient("user-1", "mcp-client");

    expect(transaction).toHaveBeenCalledOnce();
    expect(update).toHaveBeenCalledTimes(3);
    expect(set).toHaveBeenNthCalledWith(1, { revokedAt: now });
    expect(forget).toHaveBeenCalledWith(computerAccess);
    expect(set).toHaveBeenNthCalledWith(2, expect.objectContaining({ status: "declined" }));
    expect(set).toHaveBeenNthCalledWith(3, { replacedAt: now });
  });

  it("parses defaults, removes duplicates, and rejects empty or unsupported scopes", () => {
    const service = createOAuthService({ db: {} as Database, ...serviceOptions });

    expect(service.parseScopes("knowledge:read knowledge:write knowledge:read")).toEqual([
      "knowledge:read",
      "knowledge:write",
    ]);
    expect(service.parseScopes(undefined)).toContain("bookmarks:read");
    expect(service.parseScopes(undefined)).toContain("mail:write");
    expect(service.parseScopes(undefined)).not.toContain("finances:maintain");
    expect(service.parseScopes(undefined)).toContain("tasks:read");
    expect(service.parseScopes(undefined)).not.toContain("automations:write");
    expect(service.parseScopes("tasks:read  tasks:read calendar:read")).toEqual([
      "tasks:read",
      "calendar:read",
    ]);
    expect(service.parseScopes("finances:maintain")).toEqual(["finances:maintain"]);
    expect(() => service.parseScopes("")).toThrow("requested scopes are not supported");
    expect(() => service.parseScopes("tasks:read unknown:read")).toThrow(
      "requested scopes are not supported",
    );
    expect(() => service.parseScopes("automations:write")).toThrow(
      "requested scopes are not supported",
    );
  });

  it("rejects saving memory without reading it, as personal access tokens do", () => {
    const service = createOAuthService({ db: {} as Database, ...serviceOptions });

    expect(() => service.parseScopes("tasks:read knowledge:write")).toThrow(
      expect.objectContaining({
        code: "invalid_request",
        message: "The knowledge:write scope requires knowledge:read.",
      }),
    );
    expect(service.parseScopes("knowledge:write knowledge:read")).toEqual([
      "knowledge:write",
      "knowledge:read",
    ]);
  });

  it("default_oauth_scopes_include_memory", () => {
    const service = createOAuthService({ db: {} as Database, ...serviceOptions });
    const defaults = service.parseScopes(undefined);

    expect(defaults).toEqual(expect.arrayContaining(["knowledge:read", "knowledge:write"]));
    // Memory joins the defaults without widening any workspace authority.
    expect(defaults.filter((scope) => scope.endsWith(":execute"))).toEqual([]);
    expect(defaults).not.toContain("finances:maintain");
  });

  it("accepts secure and loopback redirects while rejecting fragments and insecure hosts", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    const db = { insert: vi.fn(() => ({ values })) } as unknown as Database;
    const service = createOAuthService({ db, ...serviceOptions });

    await service.registerClient("Codex", [
      "https://client.example/callback",
      "http://localhost/callback",
      "http://127.0.0.1/callback",
    ]);
    expect(values).toHaveBeenCalledOnce();

    await expect(
      service.registerClient("Fragment", ["https://client.example/callback#fragment"]),
    ).rejects.toThrow("cannot contain a fragment");
    await expect(
      service.registerClient("Remote HTTP", ["http://client.example/callback"]),
    ).rejects.toThrow("must use HTTPS");
    await expect(
      service.registerClient("Other protocol", ["ftp://localhost/callback"]),
    ).rejects.toThrow("must use HTTPS");
  });

  it("rejects unregistered authorization redirects and stores valid authorization codes", async () => {
    const clients = [
      [],
      [{ id: "client-1", redirectUris: ["https://client.example/callback"] }],
      [{ id: "client-1", redirectUris: ["https://client.example/callback"] }],
    ];
    const values = vi.fn().mockResolvedValue(undefined);
    const db = {
      transaction: async (run: (tx: unknown) => unknown) =>
        run({
          insert: vi.fn(() => ({ values })),
          select: () => ({
            from: () => ({
              where: () => ({ for: () => ({ limit: async () => [owner] }) }),
            }),
          }),
        }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => clients.shift() ?? [],
          }),
        }),
      }),
    } as unknown as Database;
    const service = createOAuthService({ db, ...serviceOptions });
    const authorization = {
      clientId: "client-1",
      codeChallenge: "challenge",
      redirectUri: "https://client.example/callback",
      scopes: ["tasks:read"] as AccessScope[],
      userId: owner.id,
    };

    await expect(service.authorize(authorization)).rejects.toThrow("not registered");
    await expect(
      service.authorize({ ...authorization, redirectUri: "https://other.example/callback" }),
    ).rejects.toThrow("not registered");
    await expect(service.authorize(authorization)).resolves.toMatch(/^oauth_code_/);
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: "client-1",
        redirectUri: "https://client.example/callback",
        userId: owner.id,
      }),
    );
  });

  it("rejects code exchange and refresh requests for another resource before querying storage", async () => {
    const service = createOAuthService({ db: {} as Database, ...serviceOptions });

    await expect(
      service.exchangeCode({
        clientId: "client-1",
        code: "code",
        codeVerifier: "verifier",
        redirectUri: "https://client.example/callback",
        resource: "https://other.example/mcp",
      }),
    ).rejects.toThrow("not this MCP server");
    await expect(
      service.refresh({
        clientId: "client-1",
        refreshToken: "refresh",
        resource: "https://other.example/mcp",
      }),
    ).rejects.toThrow("not this MCP server");
  });

  it("rejects missing, mismatched, and already-consumed authorization codes", async () => {
    const verifier = "verifier";
    const validCode = {
      clientId: "client-1",
      codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
      id: "code-1",
      scopes: ["tasks:read"] as AccessScope[],
      userId: owner.id,
    };
    const exchange = {
      clientId: "client-1",
      code: "code",
      codeVerifier: verifier,
      redirectUri: "https://client.example/callback",
      resource: serviceOptions.resource,
    };
    const createDb = (codes: unknown[], used: unknown[]) =>
      ({
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => codes,
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => used,
            }),
          }),
        }),
        transaction: async (run: (tx: unknown) => unknown) =>
          run({
            execute: vi.fn(),
            select: () => ({
              from: () => ({
                where: () => ({ for: () => ({ limit: async () => [owner] }) }),
              }),
            }),
            update: () => ({ set: () => ({ where: () => ({ returning: async () => used }) }) }),
          }),
      }) as unknown as Database;

    await expect(
      createOAuthService({ db: createDb([], []), ...serviceOptions }).exchangeCode(exchange),
    ).rejects.toThrow("invalid or expired");
    await expect(
      createOAuthService({
        db: createDb([{ ...validCode, codeChallenge: "different" }], []),
        ...serviceOptions,
      }).exchangeCode(exchange),
    ).rejects.toThrow("invalid or expired");
    await expect(
      createOAuthService({ db: createDb([validCode], []), ...serviceOptions }).exchangeCode(
        exchange,
      ),
    ).rejects.toThrow("invalid or expired");
  });

  it("rejects missing, reused, and disconnected refresh tokens", async () => {
    const record = {
      accessTokenId: "access-1",
      clientId: "client-1",
      id: "refresh-1",
      userId: owner.id,
    };
    const input = {
      clientId: "client-1",
      refreshToken: "refresh",
      resource: serviceOptions.resource,
    };
    const createDb = (selectResults: unknown[][], replaced: unknown[]) => {
      const executor = {
        select: () => ({
          from: (table: unknown) => ({
            where: () => ({
              limit: async () => selectResults.shift() ?? [],
              for: () => ({
                limit: async () => (table === users ? [owner] : (selectResults.shift() ?? [])),
              }),
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: () => ({
              returning: async () => replaced,
            }),
          }),
        }),
      };
      return {
        ...executor,
        transaction: async (run: (tx: unknown) => unknown) =>
          run({ ...executor, execute: vi.fn().mockResolvedValue(undefined) }),
      } as unknown as Database;
    };

    await expect(
      createOAuthService({ db: createDb([[]], []), ...serviceOptions }).refresh(input),
    ).rejects.toThrow("invalid or expired");
    await expect(
      createOAuthService({ db: createDb([[record]], []), ...serviceOptions }).refresh(input),
    ).rejects.toThrow("already been used");
    await expect(
      createOAuthService({
        db: createDb([[record], []], [{ id: "refresh-1" }]),
        ...serviceOptions,
      }).refresh(input),
    ).rejects.toThrow("no longer valid");
  });

  it("reports a storage failure when an exchanged access token cannot be returned", async () => {
    const verifier = "verifier";
    const db = {
      insert: () => ({
        values: () => ({
          returning: async () => [],
        }),
      }),
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                clientId: "client-1",
                codeChallenge: createHash("sha256").update(verifier).digest("base64url"),
                id: "code-1",
                scopes: ["tasks:read"] as AccessScope[],
                userId: owner.id,
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => [{ id: "code-1" }],
          }),
        }),
      }),
    } as unknown as Database;

    Object.assign(db, {
      transaction: async (run: (tx: unknown) => unknown) =>
        run({
          ...db,
          execute: vi.fn(),
          select: () => ({
            from: () => ({
              where: () => ({ for: () => ({ limit: async () => [owner] }) }),
            }),
          }),
        }),
    });
    await expect(
      createOAuthService({ db, ...serviceOptions }).exchangeCode({
        clientId: "client-1",
        code: "code",
        codeVerifier: verifier,
        redirectUri: "https://client.example/callback",
        resource: serviceOptions.resource,
      }),
    ).rejects.toThrow("Could not issue OAuth access token");
  });
});
