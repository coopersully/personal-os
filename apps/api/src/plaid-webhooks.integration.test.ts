import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { resolve } from "node:path";
import type { PlaidConnector, PlaidWebhookVerificationKey } from "@personal-os/connectors";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeProviderItems,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { encryptJson, hashToken } from "./security.js";
import type { RequestLog } from "./types.js";

const clock = new Date("2026-10-24T15:00:00.000Z");
const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const webhookUrl = "https://api.example.com/v1/webhooks/plaid";
const signing = generateKeyPairSync("ec", { namedCurve: "P-256" });
const publicJwk = signing.publicKey.export({ format: "jwk" });
const verificationKey: PlaidWebhookVerificationKey = {
  alg: "ES256",
  createdAt: 1_700_000_000,
  crv: "P-256",
  expiredAt: null,
  kid: "webhook-key",
  kty: "EC",
  x: String(publicJwk.x),
  y: String(publicJwk.y),
};

function signed(body: string, issuedAt = clock) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "ES256", kid: verificationKey.kid, typ: "JWT" });
  const claims = encode({
    iat: Math.floor(issuedAt.getTime() / 1000),
    request_body_sha256: createHash("sha256").update(body).digest("hex"),
  });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), {
    dsaEncoding: "ieee-p1363",
    key: signing.privateKey,
  }).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

function webhookBody(itemId: string, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    environment: "sandbox",
    item_id: itemId,
    new_transactions: 2,
    webhook_code: "SYNC_UPDATES_AVAILABLE",
    webhook_type: "TRANSACTIONS",
    ...overrides,
  });
}

describe.sequential("Plaid webhook and Finance open sync routes", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const fetchKey = vi.fn(async (kid: string) => {
    if (kid !== verificationKey.kid) throw new Error("unknown key");
    return verificationKey;
  });
  const syncTransactions = vi.fn<PlaidConnector["syncTransactions"]>();
  const createLinkToken = vi.fn<PlaidConnector["createLinkToken"]>(
    async () => `link-${randomUUID()}`,
  );
  const plaid: PlaidConnector = {
    createLinkToken,
    exchangePublicToken: async () => ({ accessToken: "a", itemId: "i" }),
    getAccounts: async () => [],
    getItem: async () => ({ itemId: "i" }),
    getWebhookVerificationKey: fetchKey,
    syncTransactions,
    validateCredentials: async () => undefined,
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  function httpApp(options: { log?: RequestLog[]; plaid?: boolean; webhook?: boolean } = {}) {
    return createApp({
      config: loadConfig({
        API_BASE_URL: "https://api.example.com",
        APP_BASE_URL: "https://app.example.com",
        APP_ENCRYPTION_KEY: encryptionKey,
        DATABASE_URL: container.getConnectionUri(),
        GOOGLE_REDIRECT_URI: "https://api.example.com/v1/connectors/google/callback",
        ...(options.plaid === false
          ? {}
          : { PLAID_CLIENT_ID: "client", PLAID_ENV: "sandbox", PLAID_SECRET: "secret" }),
        ...(options.webhook === false || options.plaid === false
          ? {}
          : { PLAID_WEBHOOK_URL: webhookUrl }),
        X_REDIRECT_URI: "https://api.example.com/v1/x-bookmarks/callback",
      }),
      db: database.db,
      ...(options.log ? { log: (entry: RequestLog) => options.log?.push(entry) } : {}),
      now: () => clock,
      ...(options.plaid === false ? {} : { plaid }),
    });
  }

  async function connectedUser(lastSyncedAt: Date | null = null) {
    const userId = randomUUID();
    const token = randomUUID();
    const providerItemId = `remote-${randomUUID()}`;
    await database.db.insert(users).values({
      displayName: "Owner",
      email: `${userId}@example.test`,
      id: userId,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(sessions).values({
      expiresAt: new Date(clock.getTime() + 7 * 86_400_000),
      id: randomUUID(),
      tokenHash: hashToken(token),
      userId,
    });
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        encryptedCredentials: encryptJson({ accessToken: "access" }, encryptionKey),
        lastSyncedAt,
        nextSyncAt: new Date(clock.getTime() + 6 * 60 * 60_000),
        provider: "plaid",
        providerItemId,
        syncState: "current",
        userId,
      })
      .returning();
    if (!item) throw new Error("Item fixture missing.");
    await database.db.insert(financeAccounts).values({
      institution: "Route Bank",
      name: "Checking",
      provider: "plaid",
      providerAccountId: `account-${providerItemId}`,
      providerItemId,
      providerItemRecordId: item.id,
      status: "connected",
      syncState: "current",
      userId,
    });
    return { itemId: item.id, providerItemId, token, userId };
  }

  async function nextSyncAt(itemId: string) {
    const [row] = await database.db
      .select({ nextSyncAt: financeProviderItems.nextSyncAt })
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, itemId));
    return row?.nextSyncAt;
  }

  function deliver(app: ReturnType<typeof httpApp>, body: string, signature?: string) {
    return app.request("/v1/webhooks/plaid", {
      body,
      headers: {
        "content-type": "application/json",
        ...(signature === undefined ? {} : { "plaid-verification": signature }),
      },
      method: "POST",
    });
  }

  it("accepts a signed transaction webhook without a session and only schedules a sync", async () => {
    const owner = await connectedUser();
    const logs: RequestLog[] = [];
    const app = httpApp({ log: logs });
    const body = webhookBody(owner.providerItemId);
    const response = await deliver(app, body, signed(body));
    expect(response.status).toBe(200);
    expect(await nextSyncAt(owner.itemId)).toEqual(clock);
    expect(syncTransactions).not.toHaveBeenCalled();
    expect(logs).toContainEqual(
      expect.objectContaining({
        code: "TRANSACTIONS:SYNC_UPDATES_AVAILABLE",
        event: "plaid_webhook_received",
        requestedItemCount: 1,
        source: "sync_requested",
      }),
    );
    expect(JSON.stringify(logs)).not.toContain(owner.providerItemId);
  });

  it("rejects forged, replayed, reshaped and oversized deliveries without changing schedules", async () => {
    const owner = await connectedUser();
    const scheduled = await nextSyncAt(owner.itemId);
    const app = httpApp();
    const body = webhookBody(owner.providerItemId);
    expect((await deliver(app, body)).status).toBe(401);
    expect((await deliver(app, body, "not.a.jwt")).status).toBe(401);
    expect(
      (await deliver(app, body, signed(body, new Date(clock.getTime() - 6 * 60_000)))).status,
    ).toBe(401);
    expect((await deliver(app, `\uFEFF${body}`, signed(body))).status).toBe(401);
    const tampered = webhookBody(owner.providerItemId, { webhook_code: "DEFAULT_UPDATE" });
    expect((await deliver(app, tampered, signed(body))).status).toBe(401);
    expect((await deliver(app, "x".repeat(70_000), signed(body))).status).toBe(413);
    expect(await nextSyncAt(owner.itemId)).toEqual(scheduled);
  });

  it("acknowledges verified webhooks it ignores and asks Plaid to retry when it cannot record", async () => {
    const owner = await connectedUser();
    const scheduled = await nextSyncAt(owner.itemId);
    const app = httpApp();
    for (const body of [
      webhookBody(owner.providerItemId, {
        webhook_code: "PENDING_EXPIRATION",
        webhook_type: "ITEM",
      }),
      webhookBody(owner.providerItemId, { environment: "production" }),
      webhookBody("unknown-item"),
    ])
      expect((await deliver(app, body, signed(body))).status).toBe(200);
    expect(await nextSyncAt(owner.itemId)).toEqual(scheduled);
    const malformed = JSON.stringify({ item_id: owner.providerItemId });
    expect((await deliver(app, malformed, signed(malformed))).status).toBe(400);

    fetchKey.mockRejectedValueOnce(new Error("Plaid unavailable"));
    const fresh = webhookBody(owner.providerItemId);
    // A new app has an empty key cache, so the outage reaches the key lookup.
    expect((await deliver(httpApp(), fresh, signed(fresh))).status).toBe(503);
    expect(await nextSyncAt(owner.itemId)).toEqual(scheduled);
  });

  it("puts the configured webhook on new Link tokens only", async () => {
    const owner = await connectedUser();
    const linkToken = async (app: ReturnType<typeof httpApp>) =>
      app.request("/v1/finances/plaid/link-token", {
        headers: { authorization: `Session ${owner.token}` },
        method: "POST",
      });
    expect((await linkToken(httpApp())).status).toBe(200);
    expect(createLinkToken).toHaveBeenLastCalledWith(
      expect.objectContaining({ webhook: webhookUrl }),
    );
    expect((await linkToken(httpApp({ webhook: false }))).status).toBe(200);
    expect(createLinkToken.mock.lastCall?.[0]).not.toHaveProperty("webhook");
  });

  it("is absent when no webhook URL is configured", async () => {
    const owner = await connectedUser();
    const body = webhookBody(owner.providerItemId);
    expect((await deliver(httpApp({ webhook: false }), body, signed(body))).status).toBe(404);
  });

  it("requests a sync for the signed-in owner's stale Items when Finances opens", async () => {
    const stale = await connectedUser(new Date(clock.getTime() - 60 * 60_000));
    const fresh = await connectedUser(new Date(clock.getTime() - 60_000));
    const app = httpApp();
    const open = (token: string | null) =>
      app.request("/v1/finances/sync-requests", {
        headers: token ? { authorization: `Session ${token}` } : {},
        method: "POST",
      });
    expect((await open(null)).status).toBe(401);
    const first = await open(stale.token);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({
      result: { alreadyDue: 0, fresh: 0, inFlight: 0, requested: 1, unavailable: 0 },
    });
    expect(await nextSyncAt(stale.itemId)).toEqual(clock);
    expect(await (await open(stale.token)).json()).toMatchObject({
      result: { alreadyDue: 1, requested: 0 },
    });
    expect(await (await open(fresh.token)).json()).toMatchObject({
      result: { fresh: 1, requested: 0 },
    });
    expect(syncTransactions).not.toHaveBeenCalled();
  });

  it("schedules nothing when Finances opens without a Plaid connector", async () => {
    const stale = await connectedUser(new Date(clock.getTime() - 60 * 60_000));
    const before = await nextSyncAt(stale.itemId);
    const response = await httpApp({ plaid: false }).request("/v1/finances/sync-requests", {
      headers: { authorization: `Session ${stale.token}` },
      method: "POST",
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({
      result: { alreadyDue: 0, fresh: 0, inFlight: 0, requested: 0, unavailable: 0 },
    });
    expect(await nextSyncAt(stale.itemId)).toEqual(before);
  });
});
