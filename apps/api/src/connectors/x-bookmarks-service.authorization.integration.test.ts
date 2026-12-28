import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { ConnectorError, type XConnector, type XCredentials } from "@personal-os/connectors";
import { createDatabaseClient, migrateDatabase, oauthStates, users } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { hashToken } from "../security.js";
import { createXBookmarksService } from "./x-bookmarks-service.js";

const timestamp = new Date("2026-07-20T12:00:00.000Z");
const encryptionKey = Buffer.alloc(32, 8).toString("base64");
const credentials: XCredentials = {
  accessToken: "access",
  expiresAt: "2026-07-20T13:00:00.000Z",
  refreshToken: "refresh",
  scope: "bookmark.read",
  tokenType: "Bearer",
};

function mockX(): XConnector {
  return {
    authorizationUrl: vi.fn((state) => `https://x.example.com/auth?state=${state}`),
    exchangeCode: vi.fn(async () => credentials),
    getProfile: vi.fn(async (value) => ({
      credentials: value,
      value: { id: "x-user", name: "Example User", username: "example_user" },
    })),
    listBookmarkFolders: vi.fn(async (value) => ({
      credentials: value,
      value: [{ id: "folder-later", name: "Later" }],
    })),
    listFolderBookmarks: vi.fn(async (value) => ({ credentials: value, value: [] })),
  };
}

describe.sequential("X Bookmarks authorization outcomes", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let x: XConnector;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function owner() {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "X Test",
      email: `${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    return userId;
  }

  const service = (now = timestamp) =>
    createXBookmarksService({ db: database.db, encryptionKey, now: () => now, x });

  async function start(userId: string) {
    const url = await service().startAuthorization(userId);
    return String(new URL(url).searchParams.get("state"));
  }

  beforeEach(() => {
    x = mockX();
  });

  it("reports no account before X is connected", async () => {
    expect(await service().getAccount(await owner())).toBeNull();
  });

  it("expires an authorization returned after its window", async () => {
    const userId = await owner();
    const state = await start(userId);
    const late = service(new Date(timestamp.getTime() + 24 * 60 * 60 * 1000));
    await expect(
      late.handleAuthorizationCallback({ userId, code: "code", requestId: "late", state }),
    ).resolves.toMatchObject({ status: "expired" });
    expect(x.exchangeCode).not.toHaveBeenCalled();
    expect(await service().getAccount(userId)).toBeNull();
  });

  it("reports a callback still in progress as pending without exchanging the code again", async () => {
    const userId = await owner();
    const state = await start(userId);
    await database.db
      .update(oauthStates)
      .set({ status: "processing", consumedAt: timestamp, requestId: "first" })
      .where(eq(oauthStates.tokenHash, hashToken(state)));
    await expect(
      service().handleAuthorizationCallback({ userId, code: "code", requestId: "second", state }),
    ).resolves.toMatchObject({ status: "pending" });
    await expect(service().completeAuthorization(userId, state, "code")).rejects.toThrow(
      "could not be completed",
    );
    expect(x.exchangeCode).not.toHaveBeenCalled();
  });

  it("fails a callback when X's transport drops during code exchange", async () => {
    const userId = await owner();
    const state = await start(userId);
    vi.mocked(x.exchangeCode).mockRejectedValueOnce(
      new ConnectorError({
        category: "transport",
        code: "x_transport_failure",
        disposition: "retry",
        message: "Socket closed",
        status: 502,
      }),
    );
    await expect(service().completeAuthorization(userId, state, "code")).rejects.toThrow(
      "could not be completed",
    );
    const [attempt] = await database.db
      .select()
      .from(oauthStates)
      .where(eq(oauthStates.tokenHash, hashToken(state)));
    expect(attempt).toMatchObject({
      status: "failed",
      outcomeCode: "provider_temporarily_unavailable",
    });
  });

  it("passes through an unexpected sync error and records a safe sync failure", async () => {
    const userId = await owner();
    await service().completeAuthorization(userId, await start(userId), "code");
    await service().selectFolder(userId, "folder-later");
    const failure = new Error("unexpected parser failure");
    vi.mocked(x.listFolderBookmarks).mockRejectedValueOnce(failure);
    await expect(service().sync(userId)).rejects.toBe(failure);
    expect(await service().getAccount(userId)).toMatchObject({ syncStatus: "error" });
  });

  it("exchanges a legacy attempt without a stored redirect URI at the configured callback", async () => {
    const userId = await owner();
    const state = await start(userId);
    await database.db
      .update(oauthStates)
      .set({ redirectUri: null })
      .where(eq(oauthStates.tokenHash, hashToken(state)));
    await expect(service().completeAuthorization(userId, state, "code")).resolves.toMatchObject({
      username: "example_user",
    });
    expect(x.exchangeCode).toHaveBeenCalledWith(
      "code",
      expect.any(String),
      "https://api.nohmi.invalid/v1/x-bookmarks/callback",
    );
  });
});
