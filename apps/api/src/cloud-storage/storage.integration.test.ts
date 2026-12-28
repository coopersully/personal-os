import { resolve } from "node:path";
import {
  ConnectorError,
  type DropboxConnector,
  type DropboxFile,
  type DropboxPage,
  type GoogleConnector,
  type GoogleDriveFile,
} from "@personal-os/connectors";
import {
  accessTokens,
  calendarAccounts,
  cloudStorageAccounts,
  cloudStorageFiles,
  cloudStorageReadings,
  computers,
  createDatabaseClient,
  credentialRevocations,
  type DatabaseClient,
  financeRecurringObligations,
  migrateDatabase,
} from "@personal-os/database";
import {
  type AccessScope,
  type CloudChange,
  type CloudFiles,
  type CloudStorage,
  cloudStorageSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp, type PersonalOsApp } from "../app.js";
import { loadConfig } from "../config.js";
import { createRuntimeLifecycle } from "../runtime-lifecycle.js";
import { encryptJson, generateToken, hashToken } from "../security.js";
import { createCloudStorageFilesService } from "./files-service.js";
import { createICloudService } from "./icloud-service.js";
import { createCloudStorageService } from "./service.js";

const encryptionKey = Buffer.alloc(32, 1).toString("base64");
const GB = 1024 ** 3;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const start = new Date("2026-12-10T15:00:00Z");

const credentials = (scope: string) => ({
  accessToken: "access",
  expiresAt: "2027-12-10T16:00:00Z",
  refreshToken: "refresh",
  scope,
  tokenType: "Bearer",
});
const failure = (disposition: "operator" | "reconnect" | "retry", message = "No.") =>
  new ConnectorError({
    category:
      disposition === "reconnect"
        ? "authorization"
        : disposition === "retry"
          ? "temporary"
          : "not_found",
    code: "test",
    disposition,
    message,
    status: 409,
  });
const dropboxScopes = {
  totals: "account_info.read",
  files: "account_info.read files.metadata.read",
  change: "account_info.read files.metadata.read files.content.read files.content.write",
};
const file = (id: string, path: string, size = GB, modifiedAt = "2026-11-01T10:00:00Z") =>
  ({
    id,
    path,
    name: path.slice(path.lastIndexOf("/") + 1),
    size,
    modifiedAt,
    contentHash: null,
    revision: `rev-${id}`,
  }) satisfies DropboxFile;

describe.sequential("cloud storage", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let clock = start;
  const lifecycle = createRuntimeLifecycle();
  let people = 0;
  const usualSpace = {
    totalBytes: 100 * GB,
    usedBytes: 80 * GB,
    driveBytes: 30 * GB,
    trashBytes: 6 * GB,
  };
  let googleSpace = usualSpace;
  let dropboxSpace = { totalBytes: 2048 * GB, usedBytes: 100 * GB };

  /** What Dropbox holds, by id, for the tests that change files. */
  let held = new Map<string, DropboxFile>();
  const settle = (id: string, path: string) => {
    const next = { ...(held.get(id) ?? file(id, path)), path, name: path.split("/").at(-1) ?? "" };
    held.set(id, next);
    return next;
  };
  const dropbox = {
    authorizationUrl: vi.fn(
      (state: string, _challenge: string, reach: string) =>
        `https://dropbox.test/authorize?state=${state}&reach=${reach}`,
    ),
    exchangeCode: vi.fn(async (code: string) =>
      credentials(dropboxScopes[code as keyof typeof dropboxScopes] ?? ""),
    ),
    getProfile: vi.fn(async (held) => ({
      credentials: held,
      value: { email: "sam@example.test", id: "dbid:sam" },
    })),
    getSpace: vi.fn(async (held) => ({ credentials: held, value: dropboxSpace })),
    listFiles: vi.fn(async (held, _cursor: string | null) => ({
      credentials: held,
      value: { files: [], removed: [], cursor: "end", more: false } as DropboxPage | null,
    })),
    findFile: vi.fn(async (credentials, at: string) => ({
      credentials,
      value: held.get(at) ?? [...held.values()].find(({ path }) => path === at) ?? null,
    })),
    openFile: vi.fn(async (held) => ({
      credentials: held,
      value: { url: "https://uc.dropboxusercontent.com/file" },
    })),
    readText: vi.fn(async () => "hello" as string | null),
    moveFile: vi.fn(async (credentials, from: string, to: string) => ({
      credentials,
      value: settle(from, to),
    })),
    trashFile: vi.fn(async (credentials, at: string) => {
      held.delete(at);
      return { credentials, value: null };
    }),
    restoreFile: vi.fn(async (credentials, path: string) => ({
      credentials,
      value: settle("id:b", path),
    })),
    revokeAccess: vi.fn(async () => undefined),
  } satisfies DropboxConnector;
  const google = {
    authorizationUrl: vi.fn(
      (state: string, _challenge: string, hint?: string, services?: readonly string[]) =>
        `https://google.test/authorize?state=${state}&hint=${hint ?? ""}&services=${services}`,
    ),
    exchangeCode: vi.fn(async (code: string) =>
      credentials(
        code === "files"
          ? "https://www.googleapis.com/auth/drive.metadata.readonly"
          : code === "totals"
            ? "https://www.googleapis.com/auth/drive.file"
            : "email",
      ),
    ),
    getProfile: vi.fn(async (held) => ({
      credentials: held,
      value: { email: "sam@gmail.test", id: "google-sam", name: "Sam", pictureUrl: null },
    })),
    getStorage: vi.fn(async (held) => ({ credentials: held, value: googleSpace })),
    listDriveFiles: vi.fn(async (held, _page: string | null) => ({
      credentials: held,
      value: { files: [] as GoogleDriveFile[], nextPageToken: null as string | null },
    })),
    revokeAccess: vi.fn(async () => undefined),
  };

  async function person() {
    people += 1;
    const response = await app.request("/v1/auth/register", {
      body: JSON.stringify({
        displayName: "Sam Rivera",
        email: `sam-${people}@example.test`,
        password: "FixtureOnly123!",
        planningTimezone: "UTC",
      }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    const { sessionToken, user } = await response.json();
    return { id: user.id as string, ...client(`Session ${sessionToken}`) };
  }
  function client(authorization: string) {
    const send = (path: string, method = "GET", body?: unknown) =>
      app.request(`/v1/cloud-storage${path}`, {
        method,
        headers: { authorization, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return {
      authorization,
      send,
      get: async (path: string) => app.request(path, { headers: { authorization } }),
      all: async () => cloudStorageSchema.parse(await (await send("")).json()) as CloudStorage,
      files: async (query = "") => (await (await send(`/files${query}`)).json()) as CloudFiles,
      change: async (path: string, body?: unknown) => {
        const response = await send(path, "POST", body);
        return {
          status: response.status,
          ...((await response.json()) as { change: CloudChange; error?: { message: string } }),
        };
      },
    };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  async function agent(owner: Person, scopes: AccessScope[]) {
    const token = generateToken("pos");
    await database.db.insert(accessTokens).values({
      authorizationConnectionId: crypto.randomUUID(),
      name: "Claude",
      scopes,
      tokenHash: hashToken(token),
      userId: owner.id,
    });
    return client(`Bearer ${token}`);
  }
  /** Signs in at the provider, and answers with what nohmi opened afterwards. */
  async function connect(
    owner: Person,
    provider: "dropbox" | "google",
    reach: string,
    answer: Record<string, string> = { code: reach },
  ) {
    const response = await owner.send("/connect", "POST", { provider, reach });
    expect(response.status).toBe(200);
    const state = new URL((await response.json()).url).searchParams.get("state") as string;
    return callback(owner, provider, { state, ...answer });
  }
  /** The provider's return: its address hands the answer to the app, and the person finishes it. */
  async function finish(by: Person, provider: "dropbox" | "google", query: Record<string, string>) {
    const path =
      provider === "google"
        ? "/v1/connectors/google/callback"
        : "/v1/cloud-storage/callback/dropbox";
    const response = await app.request(`${path}?${new URLSearchParams(query)}`);
    expect(response.status).toBe(303);
    const handed = new URL(response.headers.get("location") as string);
    expect(handed.pathname).toBe("/settings/connections/finish");
    return app.request("/v1/connectors/authorization-attempts/finish", {
      body: JSON.stringify(Object.fromEntries(handed.searchParams)),
      headers: { authorization: by.authorization, "content-type": "application/json" },
      method: "POST",
    });
  }
  async function callback(
    by: Person,
    provider: "dropbox" | "google",
    query: Record<string, string>,
  ) {
    const response = await finish(by, provider, query);
    expect(response.status).toBe(200);
    const location = new URL((await response.json()).returnTo, "https://app.example.test");
    expect(location.pathname).toBe("/settings/cloud-storage");
    return location.searchParams;
  }
  /** Lets the passes nohmi started itself finish, however slow, then runs one here. */
  async function pass(times = 1) {
    await lifecycle.waitForIdle();
    for (let index = 0; index < times; index += 1) await app.runCloudStorage();
  }
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };
  /** Pretends the account was read every day before today, using this much. */
  const past = (accountId: string, days: number, used: (day: number) => number) =>
    database.db
      .insert(cloudStorageReadings)
      .values(
        Array.from({ length: days }, (_, index) => ({
          accountId,
          day: new Date(clock.getTime() - (days - index) * DAY).toISOString().slice(0, 10),
          usedBytes: used(index),
        })),
      )
      .onConflictDoNothing();
  const only = async (owner: Person) => {
    const { accounts } = await owner.all();
    expect(accounts).toHaveLength(1);
    return accounts[0] as CloudStorage["accounts"][number];
  };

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
        APP_ENCRYPTION_KEY: encryptionKey,
        GOOGLE_CLIENT_ID: "google",
        GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
        X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
        REGISTRATION_MODE: "open",
        AUTH_RATE_LIMIT_MAX_REQUESTS: "1000",
      }),
      db: database.db,
      dropbox,
      email: { send: async () => {} },
      google: google as unknown as GoogleConnector,
      now: () => clock,
      runtimeLifecycle: lifecycle,
    });
  }, 120_000);
  beforeEach(async () => {
    // A pass the last test started may still be running, and would count as this one's.
    await lifecycle.waitForIdle();
    clock = start;
    held = new Map();
    googleSpace = usualSpace;
    dropboxSpace = { totalBytes: 2048 * GB, usedBytes: 100 * GB };
    vi.clearAllMocks();
    // One pass reads everyone's accounts, so each test starts with none.
    await database.db.delete(cloudStorageAccounts);
    await database.db.delete(credentialRevocations);
  });
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("connects Google for totals through the shared callback and reads it", async () => {
    const owner = await person();
    expect(await owner.all()).toMatchObject({
      accounts: [],
      available: ["icloud", "google", "dropbox"],
    });
    const opened = await connect(owner, "google", "totals");
    expect(google.authorizationUrl.mock.calls[0]?.[3]).toEqual(["storage"]);
    await pass();
    const account = await only(owner);
    expect(opened.get("connected")).toBe(account.id);
    expect(account).toMatchObject({
      provider: "google",
      label: "sam@gmail.test",
      status: "ready",
      grantedAccess: "off",
      totalBytes: 100 * GB,
      usedBytes: 80 * GB,
      freeBytes: 20 * GB,
      parts: [
        { kind: "drive", bytes: 24 * GB },
        { kind: "other", bytes: 50 * GB },
        { kind: "trash", bytes: 6 * GB },
      ],
      history: [{ day: "2026-12-10", usedBytes: 80 * GB }],
    });
    // Names were never asked for.
    expect(google.listDriveFiles).not.toHaveBeenCalled();
    const refused = await owner.send(`/accounts/${account.id}`, "PATCH", { agentAccess: "read" });
    expect(refused.status).toBe(409);
    expect(
      (await owner.send("/connect", "POST", { provider: "google", reach: "read" })).status,
    ).toBe(400);
  });

  it("says why a sign-in did not finish, and keeps nothing from it", async () => {
    const owner = await person();
    const problem = async (...input: Parameters<typeof connect>) =>
      (await connect(...input)).get("problem");
    expect(await problem(owner, "google", "totals", { error: "access_denied" })).toBe("cancelled");
    expect(await problem(owner, "google", "totals", { error: "server_error" })).toBe("failed");
    expect(await problem(owner, "google", "totals", { code: "email" })).toBe("permission");
    expect(await problem(owner, "google", "files", { code: "totals" })).toBe("permission");
    expect(await problem(owner, "dropbox", "change", { code: "files" })).toBe("permission");
    expect(await problem(owner, "dropbox", "files", {})).toBe("failed");
    expect(
      await problem(owner, "google", "totals", { code: "totals", iss: "https://evil.test" }),
    ).toBe("failed");
    dropbox.exchangeCode.mockRejectedValueOnce(failure("retry"));
    expect(await problem(owner, "dropbox", "files")).toBe("failed");
    expect((await finish(owner, "dropbox", { state: "never-started", code: "x" })).status).toBe(
      404,
    );
    const unusable = await app.request("/v1/cloud-storage/callback/dropbox");
    expect(unusable.headers.get("location")).toMatch(/\/settings\/cloud-storage\?problem=failed$/);

    const response = await owner.send("/connect", "POST", { provider: "dropbox", reach: "files" });
    const state = new URL((await response.json()).url).searchParams.get("state") as string;
    later(HOUR);
    expect((await callback(owner, "dropbox", { state, code: "files" })).get("problem")).toBe(
      "expired",
    );
    expect((await owner.all()).accounts).toEqual([]);
  });

  it.each(["dropbox", "google"] as const)(
    "connects %s storage only for the person who started, whoever approved it",
    async (provider) => {
      const [owner, other] = [await person(), await person()];
      const response = await owner.send("/connect", "POST", { provider });
      const state = new URL((await response.json()).url).searchParams.get("state") as string;
      const answer = { state, code: "totals" };

      expect((await finish(other, provider, answer)).status).toBe(404);
      expect((await owner.all()).accounts).toEqual([]);
      expect((await other.all()).accounts).toEqual([]);

      expect((await callback(owner, provider, answer)).get("connected")).toBeTruthy();
      expect((await other.all()).accounts).toEqual([]);
    },
  );

  it("answers a repeated callback the same way and shows one account for two sign-ins", async () => {
    const owner = await person();
    const response = await owner.send("/connect", "POST", { provider: "dropbox" });
    const state = new URL((await response.json()).url).searchParams.get("state") as string;
    const first = await callback(owner, "dropbox", { state, code: "totals" });
    const again = await callback(owner, "dropbox", { state, code: "totals" });
    expect(again.get("connected")).toBe(first.get("connected"));
    expect(dropbox.exchangeCode).toHaveBeenCalledTimes(1);
    await connect(owner, "dropbox", "change");
    expect(await only(owner)).toMatchObject({
      id: first.get("connected"),
      detail: "files",
      agentAccess: "change",
      grantedAccess: "change",
    });
    // Signing in with less forgets the names and what agents could do.
    await database.db.insert(cloudStorageFiles).values({
      accountId: first.get("connected") as string,
      modifiedAt: clock,
      name: "a.txt",
      remoteId: "id:a",
      seenAt: clock,
      size: 1,
    });
    await connect(owner, "dropbox", "totals");
    expect(await only(owner)).toMatchObject({ detail: "totals", grantedAccess: "off" });
    expect(await owner.files()).toMatchObject({ files: [], reading: [] });
  });

  it("offers Google addresses that are already connected for Mail", async () => {
    const owner = await person();
    await database.db.insert(calendarAccounts).values({
      userId: owner.id,
      provider: "google",
      providerAccountId: "google-sam",
      email: "sam@gmail.test",
      label: "Sam",
    });
    expect((await owner.all()).googleAddresses).toEqual(["sam@gmail.test"]);
    await connect(owner, "google", "totals");
    expect((await owner.all()).googleAddresses).toEqual([]);
  });

  it("retries quietly, then says an account can't be reached, then recovers", async () => {
    const owner = await person();
    await connect(owner, "dropbox", "totals");
    await pass();
    expect(await only(owner)).toMatchObject({ status: "ready" });
    dropbox.getSpace.mockRejectedValue(failure("retry"));
    for (const expected of ["ready", "ready", "unreachable"]) {
      later(7 * HOUR);
      await pass();
      expect(await only(owner)).toMatchObject({ status: expected, usedBytes: 100 * GB });
    }
    // Not due yet, so nothing is asked of the provider.
    const calls = dropbox.getSpace.mock.calls.length;
    await pass();
    expect(dropbox.getSpace).toHaveBeenCalledTimes(calls);
    dropbox.getSpace.mockRejectedValue(failure("reconnect"));
    later(7 * HOUR);
    await pass();
    expect(await only(owner)).toMatchObject({ status: "reconnect" });
    dropboxSpace = { ...dropboxSpace, usedBytes: 101 * GB };
    dropbox.getSpace.mockImplementation(async (held) => ({
      credentials: held,
      value: dropboxSpace,
    }));
    expect((await owner.send("/refresh", "POST")).status).toBe(202);
    await pass();
    expect(await only(owner)).toMatchObject({ status: "ready", usedBytes: 101 * GB });
  });

  it("asks about Google's trash before it fills, and remembers each answer", async () => {
    const owner = await person();
    await connect(owner, "google", "totals");
    await pass();
    const { id } = await only(owner);
    await past(id, 20, (day) => (60 + day) * GB);
    googleSpace = {
      totalBytes: 85 * GB,
      usedBytes: 80 * GB,
      driveBytes: 30 * GB,
      trashBytes: 6 * GB,
    };
    later(7 * HOUR);
    await pass();
    expect(await only(owner)).toMatchObject({
      outlook: { state: "filling", fillsOn: "2026-12-15" },
    });
    const [question] = (await owner.all()).questions;
    expect(question).toMatchObject({
      kind: "empty_trash",
      title: "Empty 6 GB of trash?",
      url: expect.stringContaining("drive.google.com/drive/trash"),
    });
    const answer = (yes: boolean) =>
      owner.send(`/accounts/${id}/answers`, "POST", { kind: "empty_trash", yes });
    expect((await answer(false)).status).toBe(200);
    expect((await owner.all()).questions).toEqual([]);
    expect((await answer(false)).status).toBe(409);
    expect((await owner.send(`/accounts/${id}/answers/empty_trash`, "DELETE")).status).toBe(200);
    expect((await owner.all()).questions).toHaveLength(1);
    expect((await answer(true)).status).toBe(200);
    later(4 * DAY);
    await pass();
    // Still there days after a yes, so it is asked again.
    expect((await owner.all()).questions).toHaveLength(1);
  });

  it("asks about paying for an unused Dropbox once, and again when the price changes", async () => {
    const owner = await person();
    await connect(owner, "dropbox", "totals");
    googleSpace = { totalBytes: 2048 * GB, usedBytes: 80 * GB, driveBytes: 1, trashBytes: 0 };
    await connect(owner, "google", "totals");
    await pass();
    const { accounts } = await owner.all();
    const paid = accounts.find(({ provider }) => provider === "dropbox")?.id as string;
    await database.db.insert(financeRecurringObligations).values({
      amountTolerance: 0,
      cadence: "monthly",
      confidence: 9000,
      displayName: "Dropbox",
      expectedAmount: 1199,
      kind: "subscription",
      lastObservedDate: "2026-12-03",
      merchant: "DROPBOX*PLUS",
      nextExpectedDate: "2027-01-03",
      source: "inferred",
      sourceCurrencyCode: "USD",
      status: "active",
      userId: owner.id,
    });
    expect((await owner.all()).questions).toEqual([]);
    await past(paid, 199, () => 100 * GB);
    const [question] = (await owner.all()).questions;
    expect(question).toMatchObject({ kind: "stop_paying", accountId: paid });
    expect(question?.reason).toContain("$11.99 a month for 100 GB");
    expect(question?.reason).toContain("Copy your files there");
    await owner.send(`/accounts/${paid}/answers`, "POST", { kind: "stop_paying", yes: false });
    later(10 * DAY);
    expect((await owner.all()).questions).toEqual([]);
    await database.db
      .update(financeRecurringObligations)
      .set({ expectedAmount: 1399 })
      .where(eq(financeRecurringObligations.userId, owner.id));
    expect((await owner.all()).questions).toHaveLength(1);
    // A price is a Finance fact: an agent without Finances doesn't get it.
    await database.db.update(cloudStorageAccounts).set({ agentAccess: "read" });
    const without = await agent(owner, ["storage:read"]);
    expect((await without.all()).accounts.every(({ cost }) => cost === null)).toBe(true);
    const withFinances = await agent(owner, ["storage:read", "finances:read"]);
    expect((await withFinances.all()).accounts.some(({ cost }) => cost)).toBe(true);
    expect((await withFinances.all()).questions).toEqual([]);
  });

  it("takes iCloud from a Mac, guesses the plan and moves the past when it is corrected", async () => {
    const owner = await person();
    const files = createCloudStorageFilesService({
      db: database.db,
      dropbox,
      encryptionKey,
      google: google as unknown as GoogleConnector,
      now: () => clock,
    });
    const service = createCloudStorageService({
      db: database.db,
      dropbox,
      dropboxConfigured: true,
      dropboxRedirectUri: "http://localhost/dropbox",
      encryptionKey,
      files,
      google: google as unknown as GoogleConnector,
      googleConfigured: true,
      googleRedirectUri: "http://localhost/google",
      now: () => clock,
    });
    const read = (remaining: number, drive: number | null = 10 * GB) =>
      service.recordICloud(owner.id, "MacBook", {
        remainingBytes: remaining,
        driveBytes: drive,
        driveFiles: drive === null ? null : 12,
      });
    expect(await read(20 * GB)).toBe(false);
    expect((await owner.send("/icloud", "POST")).status).toBe(200);
    expect((await owner.send("/icloud", "POST")).status).toBe(200);
    expect(await only(owner)).toMatchObject({ provider: "icloud", status: "waiting" });
    expect((await owner.all()).available).not.toContain("icloud");
    expect(await read(20 * GB)).toBe(true);
    const { id, ...guessed } = await only(owner);
    expect(guessed).toMatchObject({
      status: "ready",
      readBy: "MacBook",
      totalBytes: 50 * GB,
      totalIsGuess: true,
      usedBytes: 30 * GB,
      parts: [
        { kind: "drive", bytes: 10 * GB },
        { kind: "other", bytes: 20 * GB },
      ],
    });
    const plan = (totalBytes: number) => owner.send(`/accounts/${id}`, "PATCH", { totalBytes });
    expect((await plan(5 * GB)).status).toBe(400);
    expect((await plan(200 * GB)).status).toBe(200);
    expect(await only(owner)).toMatchObject({
      totalIsGuess: false,
      usedBytes: 180 * GB,
      history: [{ usedBytes: 180 * GB }],
      parts: [{ bytes: 10 * GB }, { bytes: 170 * GB }],
    });
    // Later readings keep the plan the person chose, until there is more room than it holds.
    await read(19 * GB, null);
    expect(await only(owner)).toMatchObject({ usedBytes: 181 * GB, parts: [{ kind: "other" }] });
    await read(1000 * GB);
    expect(await only(owner)).toMatchObject({ totalBytes: 2048 * GB, totalIsGuess: true });
    await connect(owner, "google", "totals");
    const googleId = (await owner.all()).accounts.at(-1)?.id;
    expect(
      (await owner.send(`/accounts/${googleId}`, "PATCH", { totalBytes: 5 * GB })).status,
    ).toBe(400);
  });

  it("reads names in pages, follows changes and forgets what is gone", async () => {
    const owner = await person();
    const page = (value: Partial<DropboxPage> | null) =>
      dropbox.listFiles.mockImplementationOnce(async (held) => ({
        credentials: held,
        value: value && { files: [], removed: [], cursor: "next", more: false, ...value },
      }));
    page({
      files: [file("id:a", "/Taxes/2026/w2.pdf", 5), file("id:b", "/Video/trip_1.mov", 9 * GB)],
      cursor: "one",
      more: true,
    });
    page({ files: [file("id:c", "/Video/Old/100%.mov", 2 * GB, "2020-01-01T00:00:00Z")] });
    await connect(owner, "dropbox", "files");
    await pass();
    expect(dropbox.listFiles.mock.calls.map(([, cursor]) => cursor)).toEqual([null, "one"]);
    const names = async (query: string) => (await owner.files(query)).files.map(({ name }) => name);
    expect(await names("?sort=largest")).toEqual(["trip_1.mov", "100%.mov", "w2.pdf"]);
    expect(await names("?sort=oldest&limit=1")).toEqual(["100%.mov"]);
    expect(await names("?q=TAXES+w2")).toEqual(["w2.pdf"]);
    expect(await names("?q=0%25")).toEqual(["100%.mov"]);
    expect(await names("?q=p_1")).toEqual(["trip_1.mov"]);
    expect(await names("?q=nothing")).toEqual([]);
    expect(await owner.files("?limit=2")).toMatchObject({ more: true, reading: [] });
    expect((await owner.files("?q=w2")).files[0]).toMatchObject({
      folder: "Taxes/2026",
      url: "https://www.dropbox.com/home/Taxes/2026?preview=w2.pdf",
    });
    expect(await only(owner)).toMatchObject({ lastChangedOn: "2026-11-01" });

    page({ removed: ["/video"], files: [file("id:b", "/Trips/trip_1.mov", 9 * GB)] });
    later(7 * HOUR);
    await pass();
    expect(dropbox.listFiles.mock.calls.at(-1)?.[1]).toBe("next");
    expect(await names("?sort=largest")).toEqual(["trip_1.mov", "w2.pdf"]);

    // Dropbox lost its place, so everything is read again and the rest swept away.
    page(null);
    page({ files: [file("id:a", "/w2.pdf", 5)] });
    later(7 * HOUR);
    await pass();
    expect(await names("")).toEqual(["w2.pdf"]);
    const other = await person();
    expect(await other.files()).toEqual({ files: [], more: false, reading: [] });
  });

  it("reads Google's names for the person only, and lists them again a day later", async () => {
    const owner = await person();
    const item = (id: string, name: string, more: Partial<GoogleDriveFile> = {}) => ({
      id,
      name,
      isFolder: false,
      parentId: null,
      size: GB,
      modifiedAt: "2026-11-01T10:00:00Z",
      openedAt: null,
      ...more,
    });
    google.listDriveFiles
      .mockResolvedValueOnce({
        credentials: credentials(""),
        value: {
          files: [
            item("f", "Trips", { isFolder: true, size: 0 }),
            item("1", "rome.mov", { parentId: "f", openedAt: "2026-12-01T10:00:00Z" }),
          ],
          nextPageToken: "two",
        },
      })
      .mockResolvedValueOnce({
        credentials: credentials(""),
        value: { files: [item("2", "notes.txt")], nextPageToken: null },
      });
    await connect(owner, "google", "files");
    await pass();
    expect((await owner.files("?q=trips")).files).toMatchObject([
      { name: "rome.mov", folder: "Trips", url: expect.stringContaining("id=1") },
    ]);
    later(7 * HOUR);
    await pass();
    expect(google.listDriveFiles).toHaveBeenCalledTimes(2);
    google.listDriveFiles.mockResolvedValueOnce({
      credentials: credentials(""),
      value: { files: [item("2", "notes.txt")], nextPageToken: null },
    });
    later(DAY);
    await pass();
    expect((await owner.files()).files.map(({ name }) => name)).toEqual(["notes.txt"]);
    const reader = await agent(owner, ["storage:read", "storage:write"]);
    expect(await reader.all()).toMatchObject({ accounts: [], available: [], googleAddresses: [] });
    expect(await reader.files()).toMatchObject({ files: [] });
  });

  it("starts Google's list over when Google forgot where it was", async () => {
    const owner = await person();
    const page = (name: string, nextPageToken: string | null) => ({
      credentials: { ...credentials(""), accessToken: "renewed" },
      value: {
        files: [
          {
            id: name,
            name,
            isFolder: false,
            parentId: null,
            size: GB,
            modifiedAt: "2026-11-01T10:00:00Z",
            openedAt: null,
          },
        ],
        nextPageToken,
      },
    });
    google.listDriveFiles
      .mockResolvedValueOnce(page("gone.txt", "two"))
      .mockRejectedValueOnce(
        new ConnectorError({
          category: "not_found",
          code: "test",
          disposition: "operator",
          message: "Invalid page token.",
          status: 400,
        }),
      )
      .mockResolvedValueOnce(page("kept.txt", null));
    await connect(owner, "google", "files");
    later(1000);
    await pass();
    expect(google.listDriveFiles.mock.calls.map(([, token]) => token)).toEqual([null, "two", null]);
    expect((await owner.files()).files.map(({ name }) => name)).toContain("kept.txt");
    expect(await only(owner)).toMatchObject({ status: "ready" });
  });

  async function dropboxWithFiles(owner: Person) {
    const files = [file("id:a", "/scan.pdf", 1000), file("id:b", "/old.zip", 3 * GB)];
    held = new Map(files.map((each) => [each.id, each]));
    dropbox.listFiles.mockImplementationOnce(async (credentials) => ({
      credentials,
      value: {
        files,
        removed: [],
        cursor: "end",
        more: false,
      },
    }));
    await connect(owner, "dropbox", "change");
    await pass();
    return only(owner);
  }

  it("lets an agent move files at once and undo it", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const claude = await agent(owner, ["storage:read", "storage:write"]);
    const moved = await claude.change("/changes", {
      accountId: id,
      reason: "It belongs with your taxes.",
      files: [{ id: "id:a", moveTo: "/Taxes/scan 2026.pdf" }],
    });
    expect(moved).toMatchObject({ status: 202, change: { askedBy: "Claude" } });
    await pass();
    expect(dropbox.moveFile).toHaveBeenCalledWith(
      expect.anything(),
      "id:a",
      "/Taxes/scan 2026.pdf",
    );
    const [done] = (await owner.all()).changes;
    expect(done).toMatchObject({ status: "done", canUndo: true, askedBy: "Claude" });
    expect((await owner.files("?q=taxes")).files).toMatchObject([{ name: "scan 2026.pdf" }]);
    const undone = await claude.change(`/changes/${moved.change.id}/undo`);
    expect(undone.status).toBe(202);
    await pass();
    expect(dropbox.moveFile).toHaveBeenLastCalledWith(expect.anything(), "id:a", "/scan.pdf");
    expect((await owner.all()).changes[0]).toMatchObject({ status: "undone", canUndo: false });
    expect((await claude.change(`/changes/${moved.change.id}/undo`)).status).toBe(409);
  });

  it("waits for the person before an agent's cleanup, and restores it on undo", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const claude = await agent(owner, ["storage:read", "storage:write"]);
    const request = {
      accountId: id,
      reason: "Nobody opened it since 2019.",
      files: [{ id: "id:b", trash: true }],
    };
    const asked = await claude.change("/changes", request);
    expect(asked.change.status).toBe("asked");
    await pass();
    expect(dropbox.trashFile).not.toHaveBeenCalled();
    expect((await claude.change("/changes", request)).status).toBe(409);
    expect((await owner.all()).questions).toMatchObject([
      { kind: "clean_up", title: "Put old.zip in the trash?", batchId: asked.change.id },
    ]);
    const answer = (who: { send: Person["send"] }, yes: boolean, batch = asked.change.id) =>
      who.send(`/changes/${batch}/answer`, "POST", { yes });
    expect((await answer(claude, true)).status).toBe(403);
    expect((await answer(owner, true)).status).toBe(200);
    await pass();
    expect(dropbox.trashFile).toHaveBeenCalledWith(expect.anything(), "id:b", "rev-id:b");
    expect((await owner.files()).files.map(({ name }) => name)).toEqual(["scan.pdf"]);
    expect((await answer(owner, true)).status).toBe(409);
    expect((await owner.change(`/changes/${asked.change.id}/undo`)).status).toBe(202);
    await pass();
    expect(dropbox.restoreFile).toHaveBeenCalledWith(expect.anything(), "/old.zip", "rev-id:b");
    expect((await owner.files()).files).toHaveLength(2);

    const again = await claude.change("/changes", request);
    expect((await answer(owner, false, again.change.id)).status).toBe(200);
    expect((await owner.all()).questions).toEqual([]);
    expect(dropbox.trashFile).toHaveBeenCalledTimes(1);
  });

  it("counts a file that is already gone as in the trash, and can bring it back", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    dropbox.trashFile.mockRejectedValueOnce(failure("operator", "Gone."));
    const sent = await owner.change("/changes", {
      accountId: id,
      reason: "Old",
      files: [{ id: "id:b", trash: true }],
    });
    expect(sent.status).toBe(202);
    await pass();
    expect((await owner.all()).changes).toMatchObject([{ status: "done", canUndo: true }]);
  });

  it("keeps a change waiting while Dropbox is down, and says why one failed", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const move = (to: string) =>
      owner.change("/changes", {
        accountId: id,
        reason: "Tidy",
        files: [{ id: "id:a", moveTo: to }],
      });
    dropbox.moveFile.mockRejectedValueOnce(failure("retry"));
    await move("/a.pdf");
    await pass(2);
    expect((await owner.all()).changes[0]).toMatchObject({ status: "waiting" });
    expect(dropbox.moveFile).toHaveBeenCalledTimes(1);
    later(6 * 60_000);
    await pass();
    expect((await owner.all()).changes[0]).toMatchObject({ status: "done" });
    later(1000);
    dropbox.moveFile.mockRejectedValueOnce(failure("operator", "That file is gone."));
    await move("/b.pdf");
    await pass();
    expect((await owner.all()).changes[0]).toMatchObject({
      status: "failed",
      canUndo: false,
      files: [{ problem: "That file is gone." }],
    });
    later(1000);
    dropbox.moveFile.mockRejectedValue(failure("retry"));
    await move("/c.pdf");
    await pass();
    later(2 * DAY);
    await pass();
    expect((await owner.all()).changes[0]).toMatchObject({
      status: "failed",
      files: [{ problem: "Dropbox couldn’t be reached." }],
    });
    dropbox.moveFile.mockImplementation(async (credentials, from, to) => ({
      credentials,
      value: settle(from, to),
    }));
  });

  it("moves several files in order and puts them back in reverse", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const before = dropbox.moveFile.mock.calls.length;
    const { change } = await owner.change("/changes", {
      accountId: id,
      reason: "Tidy",
      files: [
        { id: "id:a", moveTo: "/One/scan.pdf" },
        { id: "id:b", moveTo: "/Two/old.zip" },
      ],
    });
    await pass();
    expect((await owner.change(`/changes/${change.id}/undo`)).status).toBe(202);
    await pass();
    expect(dropbox.moveFile.mock.calls.slice(before).map(([, , to]) => to)).toEqual([
      "/One/scan.pdf",
      "/Two/old.zip",
      "/old.zip",
      "/scan.pdf",
    ]);
    expect((await owner.all()).changes[0]).toMatchObject({ status: "undone" });
  });

  it("says when to sign in again, and what it can no longer find", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    dropbox.moveFile.mockRejectedValueOnce(failure("reconnect"));
    await owner.change("/changes", {
      accountId: id,
      reason: "Tidy",
      files: [{ id: "id:a", moveTo: "/a.pdf" }],
    });
    await pass();
    expect((await owner.all()).changes[0]).toMatchObject({
      status: "failed",
      files: [{ problem: "Sign in to Dropbox again first." }],
    });
    const gone = await owner.change("/changes", {
      accountId: id,
      reason: "Tidy",
      files: [
        { id: "id:x", trash: true },
        { id: "id:y", trash: true },
      ],
    });
    expect(gone.error?.message).toMatch(/^2 files are no longer there/);
    expect((await owner.send(`/accounts/${id}/file?file=id:x`)).status).toBe(404);
    expect((await owner.send(`/changes/${crypto.randomUUID()}`)).status).toBe(404);
    expect((await owner.files(`?accountId=${id}`)).files).toHaveLength(2);
    expect((await owner.files(`?accountId=${crypto.randomUUID()}`)).files).toEqual([]);
    // How much nohmi sees at Dropbox is Dropbox's to grant.
    expect((await owner.send(`/accounts/${id}`, "PATCH", { detail: "totals" })).status).toBe(400);
  });

  it("recognizes a change whose answer was lost, and leaves files alone that moved since", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const request = (change: object) =>
      owner.change("/changes", { accountId: id, reason: "Tidy", files: [change] });
    const latest = async () => (await owner.all()).changes[0] as CloudChange;
    const retry = async () => {
      await pass();
      expect((await latest()).status).toMatch(/waiting|undoing/);
      later(6 * 60_000);
      await pass();
    };
    // Dropbox did it, gave the taken name a number, and then the connection broke.
    dropbox.moveFile.mockImplementationOnce(async () => {
      settle("id:a", "/taxes/scan (1).pdf");
      throw failure("retry");
    });
    await request({ id: "id:a", moveTo: "/Taxes/scan.pdf" });
    await retry();
    expect(await latest()).toMatchObject({
      status: "done",
      files: [{ to: "/taxes/scan (1).pdf" }],
    });
    expect(dropbox.moveFile).toHaveBeenCalledTimes(1);
    dropbox.moveFile.mockImplementationOnce(async () => {
      settle("id:a", "/scan.pdf");
      throw failure("retry");
    });
    await owner.change(`/changes/${(await latest()).id}/undo`);
    await retry();
    expect(await latest()).toMatchObject({ status: "undone" });
    expect(dropbox.moveFile).toHaveBeenCalledTimes(2);

    later(1000);
    await request({ id: "id:b", trash: true });
    await pass();
    dropbox.restoreFile.mockImplementationOnce(async () => {
      settle("id:b", "/old.zip");
      throw failure("retry");
    });
    await owner.change(`/changes/${(await latest()).id}/undo`);
    await retry();
    expect(await latest()).toMatchObject({ status: "undone" });
    expect(dropbox.restoreFile).toHaveBeenCalledTimes(1);

    // Another file took the name, so bringing the old one back would replace it.
    later(1000);
    await request({ id: "id:b", trash: true });
    await pass();
    settle("id:new", "/old.zip");
    await owner.change(`/changes/${(await latest()).id}/undo`);
    await pass();
    expect(await latest()).toMatchObject({
      status: "done",
      files: [{ problem: "Another file has its name now." }],
    });
    expect(dropbox.restoreFile).toHaveBeenCalledTimes(1);

    // A name the person chose is theirs, also in the folder nohmi was asked to use.
    settle("id:a", "/mine.pdf");
    later(1000);
    await request({ id: "id:a", moveTo: "/w2.pdf" });
    await pass();
    expect(await latest()).toMatchObject({ status: "failed" });

    settle("id:a", "/Elsewhere/scan.pdf");
    for (const problem of ["moved in the meantime", "no longer in Dropbox"]) {
      later(1000);
      await request({ id: "id:a", moveTo: "/Later/scan.pdf" });
      await pass();
      expect(await latest()).toMatchObject({
        status: "failed",
        files: [{ problem: expect.stringContaining(problem) }],
      });
      held.delete("id:a");
    }
    expect(dropbox.moveFile).toHaveBeenCalledTimes(2);
  });

  it("drops an agent's waiting move once the person turns changes off", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const claude = await agent(owner, ["storage:read", "storage:write"]);
    dropbox.moveFile.mockRejectedValueOnce(failure("retry"));
    await claude.change("/changes", {
      accountId: id,
      reason: "Tidy",
      files: [{ id: "id:a", moveTo: "/x.pdf" }],
    });
    await pass();
    await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "read" });
    later(6 * 60_000);
    await pass();
    expect(dropbox.moveFile).toHaveBeenCalledTimes(1);
    expect((await owner.all()).changes[0]).toMatchObject({
      status: "failed",
      files: [{ problem: expect.stringContaining("turned this off") }],
    });
  });

  it("lets go of a cleanup nobody answered for a month", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const claude = await agent(owner, ["storage:read", "storage:write"]);
    const request = { accountId: id, reason: "Old", files: [{ id: "id:b", trash: true }] };
    expect((await claude.change("/changes", request)).change.status).toBe("asked");
    later(31 * DAY);
    await pass();
    expect(await claude.all()).toMatchObject({ changes: [] });
    expect((await claude.change("/changes", request)).change.status).toBe("asked");
  });

  it("keeps agents off after signing in again, and ends the old Dropbox sign-in", async () => {
    const owner = await person();
    await connect(owner, "dropbox", "change");
    const { id } = await only(owner);
    await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "off" });
    await connect(owner, "dropbox", "change");
    expect(await only(owner)).toMatchObject({ grantedAccess: "change", agentAccess: "off" });
    await app.revokeDeletedCredentials();
    expect(dropbox.revokeAccess).toHaveBeenCalledTimes(1);
    await connect(owner, "dropbox", "files");
    await connect(owner, "dropbox", "change");
    // Asking for more than before is the person turning it on.
    expect(await only(owner)).toMatchObject({ agentAccess: "change" });
    // After nohmi's key changes, signing in again is the way back.
    await database.db
      .update(cloudStorageAccounts)
      .set({ encryptedCredentials: encryptJson({}, Buffer.alloc(32, 9).toString("base64")) });
    expect((await connect(owner, "dropbox", "change")).get("connected")).toBe(id);
  });

  it("keeps the numbers when only the file names can't be read", async () => {
    const owner = await person();
    dropbox.listFiles.mockRejectedValueOnce(failure("retry"));
    await connect(owner, "dropbox", "files");
    await pass();
    expect(await only(owner)).toMatchObject({ status: "ready", usedBytes: 100 * GB });
    later(16 * 60_000);
    dropbox.listFiles.mockRejectedValueOnce(failure("reconnect"));
    await pass();
    expect(dropbox.listFiles).toHaveBeenCalledTimes(2);
    expect(await only(owner)).toMatchObject({ status: "reconnect", usedBytes: 100 * GB });
  });

  it("doesn't tell agents about storage through the activity list", async () => {
    const owner = await person();
    await connect(owner, "google", "totals");
    const claude = await agent(owner, ["storage:read", "audit:read"]);
    const activity = async (who: { get: (path: string) => Promise<Response> }) =>
      JSON.stringify(await (await who.get("/v1/audit")).json());
    expect(await activity(owner)).toContain("cloud_storage");
    expect(await activity(claude)).not.toContain("cloud_storage");
  });

  it("holds every agent to what the person turned on for that account", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    const move = {
      accountId: id,
      reason: "Tidy",
      files: [{ id: "id:a", moveTo: "/x.pdf" }],
    };
    const writer = await agent(owner, ["storage:read", "storage:write"]);
    const reader = await agent(owner, ["storage:read"]);
    const outsider = await agent(owner, ["mail:read"]);
    expect((await outsider.send("")).status).toBe(403);
    expect((await reader.send("/changes", "POST", move)).status).toBe(403);
    expect((await reader.send(`/accounts/${id}`, "DELETE")).status).toBe(403);
    const opened = await reader.send(`/accounts/${id}/file?file=id:a`);
    expect(await opened.json()).toMatchObject({ text: "hello", file: { name: "scan.pdf" } });
    // Too large to hand over as text.
    const large = await reader.send(`/accounts/${id}/file?file=id:b`);
    expect(await large.json()).toMatchObject({ text: null });

    await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "read" });
    expect((await writer.send("/changes", "POST", move)).status).toBe(403);
    await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "off" });
    expect((await writer.all()).accounts).toEqual([]);
    expect((await writer.send(`/accounts/${id}/file?file=id:a`)).status).toBe(404);

    const path = (moveTo: string) =>
      owner.send("/changes", "POST", { ...move, files: [{ id: "id:a", moveTo }] });
    for (const bad of ["x.pdf", "/../x", "/a//b", "/a/", "/ x"])
      expect((await path(bad)).status).toBe(400);
    const missing = await owner.change("/changes", { ...move, files: [{ id: "no", trash: true }] });
    expect(missing.status).toBe(404);
    const stranger = await person();
    expect((await stranger.send(`/accounts/${id}`, "DELETE")).status).toBe(404);
    expect((await stranger.send("/changes", "POST", move)).status).toBe(404);
  });

  it("forgets everything on disconnect and ends access at the provider", async () => {
    const owner = await person();
    const { id } = await dropboxWithFiles(owner);
    expect((await owner.send(`/accounts/${id}`, "DELETE")).status).toBe(200);
    expect(await database.db.select().from(cloudStorageFiles)).toEqual([]);
    expect(await database.db.select().from(cloudStorageReadings)).toEqual([]);
    await app.revokeDeletedCredentials();
    expect(dropbox.revokeAccess).toHaveBeenCalledTimes(1);

    // Google ends every permission at once, so Mail on the same account keeps it alive.
    await connect(owner, "google", "totals");
    await database.db.insert(calendarAccounts).values({
      userId: owner.id,
      provider: "google",
      providerAccountId: "google-sam",
      email: "sam@gmail.test",
      encryptedCredentials: encryptJson(credentials(""), encryptionKey),
      label: "Sam",
    });
    await owner.send(`/accounts/${(await only(owner)).id}`, "DELETE");
    await app.revokeDeletedCredentials();
    expect(google.revokeAccess).not.toHaveBeenCalled();
    expect(await database.db.select().from(credentialRevocations)).toEqual([]);
  });

  describe("iCloud Drive through a Mac", () => {
    const named = (id: string, path: string, size = 10, changed = 1_700_000_000) => ({
      id,
      path,
      size,
      changed,
    });
    async function linked(owner: Person, name = "MacBook") {
      const token = generateToken("pos");
      const [mac] = await database.db
        .insert(computers)
        .values({
          kind: "laptop",
          machineHash: hashToken(token),
          name,
          platform: "macos",
          tokenHash: hashToken(token),
          userId: owner.id,
        })
        .returning({ id: computers.id, userId: computers.userId });
      if (!mac) throw new Error("No Mac.");
      const service = createICloudService({ db: database.db, now: () => clock });
      return {
        id: mac.id,
        token,
        work: async (results: Parameters<typeof service.work>[2] = [], able = true) => {
          return service.work(mac, able, results);
        },
        names: (body: unknown) =>
          app.request("/v1/computer-reports/icloud-names", {
            method: "POST",
            headers: { authorization: `Computer ${token}`, "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
      };
    }
    async function icloudWithFiles(owner: Person) {
      await owner.send("/icloud", "POST");
      const { id } = await only(owner);
      const mac = await linked(owner);
      expect(await mac.work()).toEqual({ list: null, changes: [] });
      expect((await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "read" })).status).toBe(
        409,
      );
      expect((await owner.send(`/accounts/${id}`, "PATCH", { detail: "files" })).status).toBe(200);
      expect(await only(owner)).toMatchObject({
        detail: "files",
        names: "waiting",
        agentAccess: "off",
        grantedAccess: "change",
      });
      const { list } = await mac.work();
      expect((await mac.work()).list).toBeNull();
      const files = [named("1", "/scan.pdf"), named("2", "/Old/notes.txt")];
      expect((await mac.names({ list, files, done: true })).status).toBe(204);
      return { id, mac };
    }

    it("lists names in parts, forgets what is gone and never mixes two lists", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      expect(await only(owner)).toMatchObject({ names: "ready" });
      expect((await owner.files("?q=notes")).files).toMatchObject([
        { id: "2", folder: "Old", name: "notes.txt", url: "https://www.icloud.com/iclouddrive/" },
      ]);
      expect((await owner.send(`/accounts/${id}/file?file=2`)).status).toBe(409);
      expect((await mac.work()).list).toBeNull();
      later(7 * HOUR);
      const { list } = await mac.work();
      const part = { list, files: [named("3", "/new.pdf")], done: false };
      expect((await mac.names(part)).status).toBe(204);
      expect((await owner.files()).files).toHaveLength(3);
      expect((await mac.names({ ...part, list: crypto.randomUUID() })).status).toBe(409);
      expect(
        (await mac.names({ list, files: [named("1", "/scan 2.pdf")], done: true })).status,
      ).toBe(204);
      expect((await owner.files("?sort=largest")).files.map(({ name }) => name).sort()).toEqual([
        "new.pdf",
        "scan 2.pdf",
      ]);
      expect((await owner.send(`/accounts/${id}`, "PATCH", { detail: "totals" })).status).toBe(200);
      expect((await owner.files()).files).toEqual([]);
      expect(await only(owner)).toMatchObject({ names: null, grantedAccess: "off" });
      expect(await mac.work()).toEqual({ list: null, changes: [] });
    });

    it("sends an agent's move to the Mac, and undoes it from where it landed", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "change" });
      const claude = await agent(owner, ["storage:read", "storage:write"]);
      const asked = await claude.change("/changes", {
        accountId: id,
        reason: "It belongs with your taxes.",
        files: [{ id: "1", moveTo: "/Taxes/scan.pdf" }],
      });
      expect(asked.status).toBe(202);
      await pass();
      const { changes } = await mac.work();
      expect(changes).toMatchObject([
        { kind: "move", file: "1", from: "/scan.pdf", to: "/Taxes/scan.pdf", size: 10 },
      ]);
      // It isn't sent twice while the Mac is at it, but it is once no answer came.
      expect((await mac.work()).changes).toEqual([]);
      later(6 * 60_000);
      const [order] = (await mac.work()).changes;
      expect(order).toEqual(changes[0]);
      const answer = { id: order?.id ?? "", ok: true, undo: false };
      await mac.work([{ ...answer, path: "/Taxes/scan 2.pdf" }]);
      expect((await owner.all()).changes).toMatchObject([{ status: "done", canUndo: true }]);
      expect((await owner.files("?q=taxes")).files).toMatchObject([{ name: "scan 2.pdf" }]);
      expect((await claude.change(`/changes/${asked.change.id}/undo`)).status).toBe(202);
      expect((await mac.work()).changes).toMatchObject([
        { kind: "move", from: "/Taxes/scan 2.pdf", to: "/scan.pdf" },
      ]);
      // The first answer again, because nohmi's reply to it got lost.
      await mac.work([{ ...answer, path: "/Taxes/scan 2.pdf" }]);
      expect((await owner.all()).changes).toMatchObject([{ status: "undoing" }]);
      await mac.work([{ ...answer, undo: true, path: "/scan.pdf" }]);
      expect((await owner.all()).changes).toMatchObject([{ status: "undone" }]);
      expect((await owner.files("?q=scan")).files).toMatchObject([{ folder: "" }]);
    });

    it("does all of it through the Mac's own reports", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      const report = async (more: object) => {
        const response = await app.request("/v1/computer-reports", {
          method: "POST",
          headers: { authorization: `Computer ${mac.token}`, "content-type": "application/json" },
          body: JSON.stringify({
            reporter: "2",
            can: [],
            wake: [],
            results: [],
            icloudFiles: true,
            icloudResults: [],
            reading: {
              osVersion: "macOS 27.2",
              uptimeSeconds: 86_400,
              processorPercent: 12,
              memory: { usedBytes: 9 * GB, totalBytes: 16 * GB, tight: false },
              disk: { totalBytes: 250 * GB, freeBytes: 100 * GB },
              heat: "normal",
              battery: null,
              updates: [],
              copy: { set: true, lastAt: null },
              nohmi: null,
            },
            ...more,
          }),
        });
        expect(response.status).toBe(200);
        return response.json();
      };
      // With nothing to do, the reply doesn't mention iCloud at all.
      expect(
        await report({
          icloud: { remainingBytes: 20 * GB, driveBytes: null, driveFiles: null },
        }),
      ).toEqual({ orders: [] });
      expect(await only(owner)).toMatchObject({ freeBytes: 20 * GB, readBy: "MacBook" });
      await owner.change("/changes", {
        accountId: id,
        reason: "Tidy",
        files: [{ id: "1", moveTo: "/Taxes/scan.pdf" }],
      });
      const { icloud } = await report({});
      expect(icloud).toMatchObject({ list: null, changes: [{ to: "/Taxes/scan.pdf" }] });
      await report({
        icloudResults: [{ id: icloud.changes[0].id, undo: false, ok: false, reason: "" }],
      });
      expect((await owner.all()).changes[0]).toMatchObject({
        status: "failed",
        files: [{ problem: "Your Mac couldn’t do it." }],
      });
    });

    it("sends undos first and backwards, then new changes in the order they were asked", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      const move = async (files: { id: string; moveTo: string }[]) => {
        later(1000);
        const { change, status } = await owner.change("/changes", {
          accountId: id,
          reason: "Tidying up.",
          files,
        });
        expect(status).toBe(202);
        return change.id;
      };
      const order = async () =>
        (await mac.work()).changes.map(({ file, to, undo }) => ({ file, to, undo }));
      const both = await move([
        { id: "1", moveTo: "/One/scan.pdf" },
        { id: "2", moveTo: "/Two/notes.txt" },
      ]);
      const { changes } = await mac.work();
      expect(changes.map(({ file }) => file)).toEqual(["1", "2"]);
      await mac.work(changes.map(({ id, to }) => ({ id, undo: false, ok: true, path: to })));
      const third = await move([{ id: "1", moveTo: "/Three/scan.pdf" }]);
      expect(await order()).toEqual([{ file: "1", to: "/Three/scan.pdf", undo: false }]);
      const [row] = (await owner.all()).changes.filter((change) => change.id === third);
      expect(row).toMatchObject({ status: "waiting" });
      later(6 * 60_000);
      expect((await owner.change(`/changes/${both}/undo`)).status).toBe(202);
      expect(await order()).toEqual([
        { file: "2", to: "/Old/notes.txt", undo: true },
        { file: "1", to: "/scan.pdf", undo: true },
        { file: "1", to: "/Three/scan.pdf", undo: false },
      ]);
    });

    it("waits for the person before the trash, and says why the Mac couldn't", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "change" });
      const claude = await agent(owner, ["storage:read", "storage:write"]);
      const ask = (file: string) =>
        claude.change("/changes", {
          accountId: id,
          reason: "Nobody opened it in years.",
          files: [{ id: file, trash: true }],
        });
      const yes = async (file: string) => {
        const { change } = await ask(file);
        expect((await mac.work()).changes).toEqual([]);
        // The week a Mac has starts with the yes, not with the question.
        later(8 * DAY);
        await owner.send(`/changes/${change.id}/answer`, "POST", { yes: true });
        await pass();
        const [order] = (await mac.work()).changes;
        expect(order).toMatchObject({ kind: "trash", to: null });
        return { batch: change.id, id: order?.id ?? "" };
      };
      const first = await yes("2");
      await mac.work([{ id: first.id, undo: false, ok: true, path: null }]);
      expect((await owner.files()).files.map(({ name }) => name)).toEqual(["scan.pdf"]);
      await owner.change(`/changes/${first.batch}/undo`);
      expect((await mac.work()).changes).toMatchObject([
        { kind: "restore", from: "/Old/notes.txt", to: "/Old/notes.txt" },
      ]);
      await mac.work([
        { id: first.id, undo: true, ok: false, reason: "It is no longer in the trash." },
      ]);
      const at = async (batch: string) =>
        (await owner.all()).changes.find((change) => change.id === batch);
      expect(await at(first.batch)).toMatchObject({ status: "done" });
      const second = await yes("1");
      await mac.work([{ id: second.id, undo: false, ok: false, reason: "The file changed." }]);
      expect(await at(second.batch)).toMatchObject({ status: "failed" });
    });

    it("drops a waiting move once agents are turned down, or no Mac came for a week", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      const access = (agentAccess: string) =>
        owner.send(`/accounts/${id}`, "PATCH", { agentAccess });
      await access("change");
      const claude = await agent(owner, ["storage:read", "storage:write"]);
      const move = (moveTo = "/Taxes/scan.pdf") =>
        claude.change("/changes", {
          accountId: id,
          reason: "Tidier.",
          files: [{ id: "1", moveTo }],
        });
      // iCloud's own trash is not a way around the person's yes.
      expect((await move("/.Trash/scan.pdf")).status).toBe(400);
      await move();
      await access("read");
      expect((await mac.work()).changes).toEqual([]);
      await access("change");
      await move();
      later(8 * DAY);
      await pass();
      expect((await owner.all()).changes.map(({ status }) => status)).toEqual(["failed", "failed"]);
    });

    it("lets one Mac look after it, until that one is put away or signed out", async () => {
      const owner = await person();
      const { mac } = await icloudWithFiles(owner);
      const other = await linked(owner, "Mac Mini");
      later(7 * HOUR);
      expect(await other.work()).toEqual({ list: null, changes: [] });
      expect((await mac.work()).list).toBeTruthy();
      // One failed look at iCloud costs nothing.
      await mac.work([], false);
      expect((await owner.files()).files).toHaveLength(2);
      expect((await other.work()).list).toBeNull();
      later(4 * DAY);
      const { list } = await other.work();
      expect(list).toBeTruthy();
      // The ids came from the other Mac's disk.
      expect((await owner.files()).files).toEqual([]);
      expect((await mac.names({ list, files: [], done: true })).status).toBe(409);
      later(8 * DAY);
      expect((await mac.work()).list).toBeTruthy();
    });

    it("can't undo on another Mac, and asks the person to let agents in again", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      await owner.send(`/accounts/${id}`, "PATCH", { agentAccess: "change" });
      const moved = async (file: string, moveTo: string) => {
        const { change } = await owner.change("/changes", {
          accountId: id,
          reason: "Tidy.",
          files: [{ id: file, moveTo }],
        });
        const [order] = (await mac.work()).changes;
        await mac.work([{ id: order?.id ?? "", undo: false, ok: true, path: moveTo }]);
        return change.id;
      };
      const kept = await moved("1", "/Taxes/scan.pdf");
      const undoing = await moved("2", "/Taxes/notes.txt");
      expect((await owner.change(`/changes/${undoing}/undo`)).status).toBe(202);
      const other = await linked(owner, "Mac Mini");
      later(4 * DAY);
      expect((await other.work()).changes).toEqual([]);
      expect(await only(owner)).toMatchObject({ agentAccess: "off", names: "waiting" });
      expect((await owner.all()).changes).toMatchObject([
        { status: "done", canUndo: false },
        { status: "done", canUndo: false },
      ]);
      expect((await owner.change(`/changes/${kept}/undo`)).status).toBe(409);
    });

    it("believes the Mac when it did something nohmi had given up on", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      const { change } = await owner.change("/changes", {
        accountId: id,
        reason: "Tidy.",
        files: [{ id: "1", moveTo: "/Taxes/scan.pdf" }],
      });
      const late = { id: (await mac.work()).changes[0]?.id ?? "", ok: true, undo: false };
      later(8 * DAY);
      await pass();
      expect((await owner.all()).changes).toMatchObject([{ status: "failed" }]);
      await mac.work([{ ...late, path: "/Taxes/scan.pdf" }]);
      expect((await owner.all()).changes).toMatchObject([{ status: "done", canUndo: true }]);
      expect((await owner.files("?q=taxes")).files).toHaveLength(1);
      await owner.change(`/changes/${change.id}/undo`);
      expect((await mac.work()).changes).toHaveLength(1);
      later(8 * DAY);
      await pass();
      expect((await owner.all()).changes).toMatchObject([{ status: "done" }]);
      await mac.work([{ ...late, undo: true, path: "/scan.pdf" }]);
      expect((await owner.all()).changes).toMatchObject([{ status: "undone" }]);
    });

    it("keeps a trashed file out of a list that was being made", async () => {
      const owner = await person();
      const { id, mac } = await icloudWithFiles(owner);
      later(7 * HOUR);
      const { list } = await mac.work();
      await owner.change("/changes", {
        accountId: id,
        reason: "Old.",
        files: [{ id: "1", trash: true }],
      });
      const [order] = (await mac.work()).changes;
      later(1000);
      await mac.work([{ id: order?.id ?? "", undo: false, ok: true, path: null }]);
      const files = [named("1", "/scan.pdf"), named("2", "/Old/notes.txt")];
      expect((await mac.names({ list, files, done: true })).status).toBe(204);
      expect((await owner.files()).files.map(({ name }) => name)).toEqual(["notes.txt"]);
    });

    it("keeps agents out when file names go off in the same step", async () => {
      const owner = await person();
      const { id } = await icloudWithFiles(owner);
      const both = { detail: "totals", agentAccess: "change" };
      await owner.send(`/accounts/${id}`, "PATCH", both);
      expect(await only(owner)).toMatchObject({ detail: "totals", agentAccess: "off" });
    });

    it("says when macOS keeps iCloud Drive closed, and tries again when asked", async () => {
      const owner = await person();
      const { mac } = await icloudWithFiles(owner);
      later(7 * HOUR);
      const { list } = await mac.work();
      const blocked = { list, blocked: true, files: [], done: false };
      expect((await mac.names(blocked)).status).toBe(204);
      expect(await only(owner)).toMatchObject({ names: "blocked" });
      expect((await mac.work()).list).toBeNull();
      expect((await owner.send("/refresh", "POST")).status).toBe(202);
      const again = await mac.work();
      expect(again.list).toBeTruthy();
      expect((await mac.names({ list: again.list, files: [], done: true })).status).toBe(204);
      expect(await only(owner)).toMatchObject({ names: "ready" });
      const nobody = await app.request("/v1/computer-reports/icloud-names", {
        method: "POST",
        headers: { authorization: "Computer nope", "content-type": "application/json" },
        body: JSON.stringify(blocked),
      });
      expect(nobody.status).toBe(401);
    });
  });
});
