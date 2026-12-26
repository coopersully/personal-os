import { resolve } from "node:path";
import { ConnectorError, type XConnector, type XCredentials } from "@personal-os/connectors";
import { createDatabaseClient, migrateDatabase, users } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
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
      value: [
        { id: "folder-calendar", name: "Calendar" },
        { id: "folder-later", name: "Later" },
      ],
    })),
    listFolderBookmarks: vi.fn(async (value, _userId, folderId) => ({
      credentials: { ...value, accessToken: "rotated" },
      value: [
        {
          authorId: "author-1",
          authorName: "Ada Lovelace",
          authorUsername: "ada",
          postedAt: new Date("2026-07-19T11:00:00.000Z"),
          raw: { id: "post-1" },
          remotePostId: "post-1",
          text: `${folderId}: See this event`,
          url: "https://x.com/ada/status/post-1",
        },
        {
          authorId: "author-2",
          authorName: "Grace Hopper",
          authorUsername: "grace",
          postedAt: null,
          raw: { id: "post-2" },
          remotePostId: "post-2",
          text: `${folderId}: Read this later`,
          url: "https://x.com/grace/status/post-2",
        },
      ],
    })),
  };
}

describe.sequential("X Bookmarks service", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let userId: string;
  let x: XConnector;
  let service: ReturnType<typeof createXBookmarksService>;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "X Test",
        email: "x@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    x = mockX();
    service = createXBookmarksService({ db: database.db, encryptionKey, now: () => timestamp, x });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("authorizes once, persists folders, syncs the chosen folder, and exposes attributed bookmarks", async () => {
    const url = await service.startAuthorization(userId);
    const state = String(new URL(url).searchParams.get("state"));
    const connected = await service.completeAuthorization(userId, state, "code");
    expect(connected).toMatchObject({
      username: "example_user",
      selectedFolderId: null,
    });
    expect(x.listBookmarkFolders).not.toHaveBeenCalled();
    await expect(service.completeAuthorization(userId, state, "code")).resolves.toEqual(connected);
    expect(x.exchangeCode).toHaveBeenCalledTimes(1);
    expect(x.exchangeCode).toHaveBeenCalledWith(
      "code",
      expect.stringMatching(/^pkce_/),
      "https://api.nohmi.invalid/v1/x-bookmarks/callback",
    );
    expect(await service.folders(userId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Calendar", remoteFolderId: "folder-calendar" }),
      ]),
    );
    await expect(service.selectFolder(userId, "missing")).rejects.toThrow("not found");
    await expect(service.selectFolder(userId, "folder-calendar")).resolves.toEqual({ changed: 2 });
    await expect(service.sync(userId)).resolves.toEqual({ changed: 0 });
    await expect(service.list(userId, 10)).resolves.toMatchObject([
      {
        authorUsername: "grace",
        postUrl: "https://x.com/grace/status/post-2",
        postedAt: null,
        source: { provider: "x", remoteId: "post-2", sourceType: "bookmark" },
        text: "folder-calendar: Read this later",
      },
      {
        authorUsername: "ada",
        postUrl: "https://x.com/ada/status/post-1",
        source: { provider: "x", remoteId: "post-1", sourceType: "bookmark" },
        text: "folder-calendar: See this event",
      },
    ]);
    expect(await service.getAccount(userId)).toMatchObject({
      selectedFolderName: "Calendar",
      syncStatus: "idle",
    });
  });

  it("requires a selected folder and can disconnect", async () => {
    await service.disconnect(userId);
    const url = await service.startAuthorization(userId);
    const state = String(new URL(url).searchParams.get("state"));
    await service.completeAuthorization(userId, state, "code");
    await expect(service.sync(userId)).rejects.toThrow("Choose an X bookmark folder first");
    vi.mocked(x.listBookmarkFolders).mockRejectedValueOnce(
      new ConnectorError({
        category: "temporary",
        code: "x_temporary_failure",
        disposition: "retry",
        message: "X is unavailable",
        status: 503,
      }),
    );
    await expect(service.folders(userId)).rejects.toThrow("X is unavailable");
    await expect(service.getAccount(userId)).resolves.toMatchObject({
      syncError: "X is temporarily unavailable. nohmi will retry automatically.",
      syncStatus: "error",
    });
    vi.mocked(x.listBookmarkFolders).mockRejectedValueOnce("opaque provider failure");
    await expect(service.folders(userId)).rejects.toMatchObject({ code: "internal_error" });
    await expect(service.getAccount(userId)).resolves.toMatchObject({
      syncError: "X is temporarily unavailable. nohmi will retry automatically.",
      syncStatus: "error",
    });
    await service.selectFolder(userId, "folder-calendar");
    vi.mocked(x.listFolderBookmarks).mockRejectedValueOnce(
      new ConnectorError({
        category: "authorization",
        code: "x_authorization_failed",
        disposition: "reconnect",
        message: "X needs reauthorization",
        status: 401,
      }),
    );
    await expect(service.sync(userId)).rejects.toThrow("X needs reauthorization");
    await service.disconnect(userId);
    await expect(service.list(userId, 10)).rejects.toThrow("Connect X Bookmarks first");
    await expect(service.disconnect(userId)).rejects.toThrow("Connect X Bookmarks first");
  });

  it("lists only the chosen folder's posts after the folder changes", async () => {
    const url = await service.startAuthorization(userId);
    await service.completeAuthorization(
      userId,
      String(new URL(url).searchParams.get("state")),
      "code",
    );
    await service.selectFolder(userId, "folder-calendar");
    vi.mocked(x.listFolderBookmarks).mockResolvedValueOnce({
      credentials,
      value: [
        {
          authorId: "author-1",
          authorName: "Ada Lovelace",
          authorUsername: "ada",
          postedAt: new Date("2026-07-18T11:00:00.000Z"),
          raw: { id: "post-3" },
          remotePostId: "post-3",
          text: "A recipe",
          url: "https://x.com/ada/status/post-3",
        },
      ],
    });
    await expect(service.selectFolder(userId, "folder-later")).resolves.toEqual({ changed: 1 });
    const listed = async () => (await service.list(userId, 10)).map((post) => post.remotePostId);
    expect(await listed()).toEqual(["post-3"]);
    await service.selectFolder(userId, "folder-calendar");
    expect(await listed()).toEqual(["post-2", "post-1"]);
    await service.disconnect(userId);
  });

  it("closes invalid, cancelled, incomplete, and provider-failed authorization callbacks", async () => {
    await expect(
      service.handleAuthorizationCallback({
        userId,
        code: "code",
        requestId: "invalid-state",
        state: "invalid",
      }),
    ).resolves.toMatchObject({ attemptId: null, status: "failed" });

    const callback = async (values: { code?: string; error?: string; requestId: string }) => {
      const url = await service.startAuthorization(userId);
      return service.handleAuthorizationCallback({
        userId,
        ...values,
        state: String(new URL(url).searchParams.get("state")),
      });
    };
    const cancelledUrl = await service.startAuthorization(userId);
    const cancelledInput = {
      userId,
      error: "access_denied",
      requestId: "cancelled",
      state: String(new URL(cancelledUrl).searchParams.get("state")),
    };
    await expect(service.handleAuthorizationCallback(cancelledInput)).resolves.toMatchObject({
      status: "cancelled",
    });
    await expect(service.handleAuthorizationCallback(cancelledInput)).resolves.toMatchObject({
      status: "cancelled",
    });

    const failedUrl = await service.startAuthorization(userId);
    const failedInput = {
      userId,
      error: "server_error",
      requestId: "provider-error",
      state: String(new URL(failedUrl).searchParams.get("state")),
    };
    await expect(service.handleAuthorizationCallback(failedInput)).resolves.toMatchObject({
      status: "failed",
    });
    await expect(service.handleAuthorizationCallback(failedInput)).resolves.toMatchObject({
      status: "failed",
    });
    await expect(callback({ requestId: "missing-code" })).resolves.toMatchObject({
      status: "failed",
    });

    vi.mocked(x.exchangeCode).mockRejectedValueOnce(
      new ConnectorError({
        category: "temporary",
        code: "x_temporary_failure",
        disposition: "retry",
        message: "X is unavailable",
        status: 503,
      }),
    );
    await expect(callback({ code: "code", requestId: "temporary" })).resolves.toMatchObject({
      status: "failed",
    });
    vi.mocked(x.exchangeCode).mockRejectedValueOnce(new Error("invalid grant"));
    await expect(callback({ code: "code", requestId: "invalid-grant" })).resolves.toMatchObject({
      status: "failed",
    });
  });
});
