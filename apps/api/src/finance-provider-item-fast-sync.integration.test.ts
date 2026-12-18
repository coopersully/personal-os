import { resolve } from "node:path";
import { ConnectorError, type PlaidConnector } from "@personal-os/connectors";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeProviderItems,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createFinanceAccountService } from "./finance/account-service.js";
import { loadFinanceAuthorization } from "./finance/context.js";
import { createFinanceProviderItemSyncService } from "./finance-provider-item-sync-service.js";
import { encryptJson } from "./security.js";
import type { RequestLog } from "./types.js";

const now = new Date("2026-08-16T12:00:00.000Z");
const later = new Date(now.getTime() + 6 * 60 * 60_000);
const key = Buffer.alloc(32, 21).toString("base64");
const webhookUrl = "https://api.example.com/v1/webhooks/plaid";

function emptyPage(cursor: string) {
  return {
    added: [],
    hasMore: false,
    modified: [],
    nextCursor: cursor,
    removed: [],
    transactionsUpdateStatus: "HISTORICAL_UPDATE_COMPLETE" as const,
  };
}

function plaid(overrides: Partial<PlaidConnector> = {}): PlaidConnector {
  return {
    createLinkToken: async () => "unused",
    exchangePublicToken: async () => ({ accessToken: "access-token", itemId: "item-remote" }),
    getAccounts: async () => [],
    getItem: async () => ({ itemId: "item-remote" }),
    syncTransactions: async () => emptyPage("cursor-final"),
    validateCredentials: async () => undefined,
    ...overrides,
  };
}

describe.sequential("Finance fast sync requests", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);

  afterAll(async () => {
    await database?.pool.end();
    await container?.stop();
  });

  async function fixture(
    input: {
      lastSyncedAt?: Date | null;
      nextSyncAt?: Date | null;
      retrying?: boolean;
      reconnect?: boolean;
      userId?: string;
      withAccount?: boolean;
    } = {},
  ) {
    const userId = input.userId ?? crypto.randomUUID();
    if (!input.userId)
      await database.db.insert(users).values({
        displayName: `Fast sync ${userId}`,
        email: `fast-sync-${userId}@example.com`,
        id: userId,
        passwordHash: "unused",
        planningTimezone: "UTC",
      });
    const failing = input.retrying || input.reconnect;
    const providerItemId = `remote-${crypto.randomUUID()}`;
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        encryptedCredentials: encryptJson({ accessToken: `token-${providerItemId}` }, key),
        lastSyncedAt: input.lastSyncedAt === undefined ? null : input.lastSyncedAt,
        nextSyncAt: input.nextSyncAt === undefined ? later : input.nextSyncAt,
        provider: "plaid",
        providerItemId,
        syncState: input.reconnect ? "blocked" : input.retrying ? "retrying" : "current",
        ...(failing
          ? {
              syncError: "Plaid is temporarily unavailable.",
              syncErrorCategory: "transport" as const,
              syncErrorCode: "plaid_transport_failure",
              syncFailureCount: 1,
              syncRecovery: input.reconnect ? ("reconnect" as const) : ("automatic" as const),
            }
          : {}),
        userId,
      })
      .returning();
    if (!item) throw new Error("Provider Item fixture was not created.");
    if (input.withAccount !== false)
      await database.db.insert(financeAccounts).values({
        institution: "Fast Bank",
        name: "Checking",
        provider: "plaid",
        providerAccountId: `account-${providerItemId}`,
        providerItemId,
        providerItemRecordId: item.id,
        status: "connected",
        syncState: "current",
        userId,
      });
    return { item, providerItemId, userId };
  }

  function service(
    provider: PlaidConnector | null = plaid(),
    log?: (entry: RequestLog) => void,
    beforeClaim?: () => Promise<void>,
  ) {
    return createFinanceProviderItemSyncService({
      db: database.db,
      ...(beforeClaim ? { assertMaintenanceClaim: beforeClaim } : {}),
      encryptionKey: key,
      ...(log ? { log } : {}),
      now: () => now,
      ...(provider ? { plaid: provider } : {}),
      prepareTransaction: async (remote) => ({
        category: null,
        categoryConfidence: null,
        categorySource: null,
        isTransfer: false,
        merchant: remote.name,
        needsReview: false,
        remote,
      }),
      resolveProjectionLookups: async () => ({ categoryId: null, merchantId: null }),
      resolveScopeAccountId: async () => undefined,
      webhookUrl,
    });
  }

  async function item(id: string) {
    const [row] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, id));
    if (!row) throw new Error("Provider Item disappeared.");
    return row;
  }

  function accountsFor(providerItemId: string) {
    return async () => [
      {
        accountId: `account-${providerItemId}`,
        balanceCurrent: 10,
        currencyCode: "USD",
        mask: null,
        name: "Checking",
        officialName: null,
        subtype: "checking",
        type: "depository" as const,
      },
    ];
  }

  it("makes an idle Item due on a webhook, then returns to the poll interval after the sync", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture();
    const logs: RequestLog[] = [];
    const subject = service(
      plaid({
        getAccounts: accountsFor(created.providerItemId),
        updateItemWebhook: async (_token, url) => ({ webhook: url }),
      }),
      (entry) => logs.push(entry),
    );
    await expect(subject.requestSyncForProviderItem(created.providerItemId)).resolves.toEqual({
      alreadyDue: 0,
      fresh: 0,
      inFlight: 0,
      requested: 1,
      unavailable: 0,
    });
    const requested = await item(created.item.id);
    expect(requested.nextSyncAt).toEqual(now);
    expect(requested.syncRequestedAt).not.toBeNull();
    expect(requested.syncCursor).toBeNull();
    expect(logs).toContainEqual(
      expect.objectContaining({
        event: "finance_sync_requested",
        matchedItemCount: 1,
        requestedItemCount: 1,
        source: "webhook",
      }),
    );

    await expect(subject.syncDueItems()).resolves.toMatchObject({ attempted: 1, succeeded: 1 });
    const synced = await item(created.item.id);
    expect(synced.nextSyncAt).toEqual(later);
    expect(synced.syncRequestedAt).toBeNull();
    expect(synced.syncCursor).toBe("cursor-final");
  });

  it("keeps an Item due when a webhook arrives while its sync is in flight", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture({ nextSyncAt: now });
    let release!: () => void;
    const gate = new Promise<void>((resolvePromise) => {
      release = resolvePromise;
    });
    let entered!: () => void;
    const inProvider = new Promise<void>((resolvePromise) => {
      entered = resolvePromise;
    });
    let calls = 0;
    const subject = service(
      plaid({
        getAccounts: accountsFor(created.providerItemId),
        syncTransactions: async () => {
          calls += 1;
          if (calls === 1) {
            entered();
            await gate;
          }
          return emptyPage(`cursor-${calls}`);
        },
        updateItemWebhook: async (_token, url) => ({ webhook: url }),
      }),
    );
    const running = subject.syncDueItems();
    await inProvider;
    await expect(subject.requestSyncForProviderItem(created.providerItemId)).resolves.toMatchObject(
      { inFlight: 1, requested: 0 },
    );
    // An app open while the same sync runs is deduplicated against the live claim.
    await expect(subject.requestSyncForUser(created.userId)).resolves.toMatchObject({
      inFlight: 1,
      requested: 0,
    });
    release();
    await expect(running).resolves.toMatchObject({ succeeded: 1 });
    const afterFirst = await item(created.item.id);
    expect(afterFirst.nextSyncAt).toEqual(now);
    expect(afterFirst.syncRequestedAt).not.toBeNull();

    await expect(subject.syncDueItems()).resolves.toMatchObject({ succeeded: 1 });
    const afterSecond = await item(created.item.id);
    expect(calls).toBe(2);
    expect(afterSecond.nextSyncAt).toEqual(later);
    expect(afterSecond.syncRequestedAt).toBeNull();
  });

  it("rechecks the due time if another worker finishes after selection", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture();
    const syncTransactions = vi.fn(async () => emptyPage("only-once"));
    const provider = plaid({ getAccounts: accountsFor(created.providerItemId), syncTransactions });
    const winner = service(provider);
    const requests = await Promise.all([
      winner.requestSyncForUser(created.userId),
      winner.requestSyncForUser(created.userId),
    ]);
    expect(requests.map((result) => result.requested).sort()).toEqual([0, 1]);
    const beforeClaim = vi.fn().mockImplementationOnce(async () => {
      expect(await winner.syncDueItems()).toMatchObject({ succeeded: 1 });
    });
    expect(await service(provider, undefined, beforeClaim).syncDueItems()).toMatchObject({
      skipped: 1,
    });
    expect(syncTransactions).toHaveBeenCalledTimes(1);
    expect((await item(created.item.id)).nextSyncAt).toEqual(later);
  });

  const liveClaim = {
    syncClaimId: crypto.randomUUID(),
    syncClaimOwner: "fixture",
    syncClaimGeneration: 1,
    syncClaimStartedAt: sql`NOW()`,
    syncClaimExpiresAt: sql`NOW() + INTERVAL '1 minute'`,
  };

  it("waits for settlement to commit and schedules a single follow-up for racing deliveries", async () => {
    const created = await fixture({ nextSyncAt: now });
    const target = eq(financeProviderItems.id, created.item.id);
    await database.db.update(financeProviderItems).set(liveClaim).where(target);
    const subject = service();
    const settling = await database.pool.connect();
    try {
      await settling.query("BEGIN");
      await settling.query(
        `UPDATE finance_provider_items SET sync_claim_id = NULL, sync_claim_owner = NULL,
         sync_claim_generation = NULL, sync_claim_started_at = NULL, sync_claim_expires_at = NULL,
         next_sync_at = $1 WHERE id = $2`,
        [later, created.item.id],
      );
      const waiting = subject.requestSyncForProviderItem(created.providerItemId);
      await vi.waitFor(async () => {
        const blocked = await settling.query(
          "SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))",
        );
        expect(blocked.rowCount).toBeGreaterThan(0);
      });
      await settling.query("COMMIT");
      expect(await waiting).toMatchObject({ requested: 1 });
      expect(await subject.requestSyncForProviderItem(created.providerItemId)).toMatchObject({
        alreadyDue: 1,
      });
      expect((await item(created.item.id)).nextSyncAt).toEqual(now);
    } finally {
      await settling.query("ROLLBACK");
      settling.release();
    }
  });

  it("recovers a dropped lease, respects provider backoff and retries with one cursor sync", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture();
    const target = eq(financeProviderItems.id, created.item.id);
    await database.db.update(financeProviderItems).set(liveClaim).where(target);
    const syncTransactions = vi
      .fn()
      .mockRejectedValueOnce(
        new ConnectorError({
          category: "temporary",
          code: "plaid_temporary_failure",
          disposition: "retry",
          message: "temporary",
        }),
      )
      .mockResolvedValue(emptyPage("recovered"));
    const subject = service(
      plaid({ getAccounts: accountsFor(created.providerItemId), syncTransactions }),
    );
    expect(await subject.requestSyncForProviderItem(created.providerItemId)).toMatchObject({
      inFlight: 1,
    });
    expect(await subject.syncDueItems()).toMatchObject({ skipped: 1 });
    expect(syncTransactions).not.toHaveBeenCalled();
    await database.db
      .update(financeProviderItems)
      .set({
        syncClaimStartedAt: sql`NOW() - INTERVAL '6 minutes'`,
        syncClaimExpiresAt: sql`NOW() - INTERVAL '1 minute'`,
      })
      .where(target);
    expect(await subject.syncDueItems()).toMatchObject({ failed: 1 });
    const failed = await item(created.item.id);
    expect(failed.nextSyncAt?.getTime()).toBeGreaterThan(now.getTime());
    expect(await subject.requestSyncForProviderItem(created.providerItemId)).toMatchObject({
      unavailable: 1,
    });
    expect((await item(created.item.id)).nextSyncAt).toEqual(failed.nextSyncAt);
    await database.db.update(financeProviderItems).set({ nextSyncAt: now }).where(target);
    expect(await subject.syncDueItems()).toMatchObject({ recovered: 1, succeeded: 1 });
    expect(await item(created.item.id)).toMatchObject({
      syncCursor: "recovered",
      syncRequestedAt: null,
      nextSyncAt: later,
    });
    expect(syncTransactions).toHaveBeenCalledTimes(2);
  });

  it("fences a recovered provider response after the owner disconnects the expired recovery claim", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture({ nextSyncAt: now });
    const target = eq(financeProviderItems.id, created.item.id);
    const [account] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.providerItemRecordId, created.item.id));
    if (!account) throw new Error("Missing recovery account");
    const [history] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 100,
        direction: "expense",
        merchant: "Retained history",
        transactionDate: "2026-08-14",
        userId: created.userId,
      })
      .returning();
    await database.db
      .update(financeProviderItems)
      .set({
        ...liveClaim,
        syncClaimStartedAt: sql`NOW() - INTERVAL '6 minutes'`,
        syncClaimExpiresAt: sql`NOW() - INTERVAL '1 minute'`,
      })
      .where(target);
    let release!: () => void;
    const gate = new Promise<void>((resolvePromise) => {
      release = resolvePromise;
    });
    let entered!: () => void;
    const inProvider = new Promise<void>((resolvePromise) => {
      entered = resolvePromise;
    });
    const syncTransactions = vi.fn(async () => {
      entered();
      await gate;
      return {
        ...emptyPage("stale-recovery-cursor"),
        added: [
          {
            accountId: `account-${created.providerItemId}`,
            amount: 8.25,
            currencyCode: "USD",
            date: "2026-08-15",
            merchantName: "Late response",
            name: "LATE RESPONSE",
            pending: false,
            pendingTransactionId: null,
            personalFinanceCategory: null,
            transactionId: `late-${created.userId}`,
          },
        ],
      };
    });
    const subject = service(
      plaid({ getAccounts: accountsFor(created.providerItemId), syncTransactions }),
    );
    const running = subject.syncDueItems();
    try {
      await inProvider;
      // The recovered worker has acquired a fresh claim. Ordinary disconnect must not race it.
      const context = await loadFinanceAuthorization({
        db: database.db,
        principal: {
          actorId: created.userId,
          actorType: "user",
          scopes: new Set(["finances:write"]),
          userId: created.userId,
        },
        requestId: "disconnect-recovered-sync",
      });
      const accounts = createFinanceAccountService({ db: database.db, now: () => now });
      await expect(
        accounts.disconnect(account.id, "live-recovery-disconnect", context),
      ).rejects.toMatchObject({ code: "conflict" });
      // Simulate the recovered worker outliving its lease during the provider wait, not a direct deletion.
      await database.db
        .update(financeProviderItems)
        .set({ syncClaimExpiresAt: sql`NOW() - INTERVAL '1 minute'` })
        .where(target);
      await database.db
        .update(financeAccounts)
        .set({ syncClaimExpiresAt: sql`NOW() - INTERVAL '1 minute'` })
        .where(eq(financeAccounts.id, account.id));
      await expect(
        subject.requestSyncForProviderItem(created.providerItemId),
      ).resolves.toMatchObject({ alreadyDue: 1 });
      const disconnected = await accounts.disconnect(
        account.id,
        "expired-recovery-disconnect",
        context,
      );
      expect(disconnected.data).toMatchObject({ status: "needs_reauth" });
      const [stopped] = await database.db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.id, account.id));
      expect(stopped).toMatchObject({
        providerItemRecordId: null,
        encryptedCredentials: null,
        syncCursor: null,
        nextSyncAt: null,
        syncClaimId: null,
        syncErrorCode: "finance_account_disconnected",
      });
      release();
      await expect(running).resolves.toMatchObject({
        attempted: 1,
        skipped: 1,
        failed: 0,
        succeeded: 0,
      });
      expect(
        await database.db.select().from(financeAccounts).where(eq(financeAccounts.id, account.id)),
      ).toEqual([stopped]);
      expect(
        await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.accountId, account.id)),
      ).toEqual([history]);
      expect(await database.db.select().from(financeProviderItems).where(target)).toEqual([]);
      // Replayed signals cannot restore credentials, a cursor, or scheduler work after owner revocation.
      await expect(
        subject.requestSyncForProviderItem(created.providerItemId),
      ).resolves.toMatchObject({ requested: 0, inFlight: 0 });
      await expect(subject.requestSyncForUser(created.userId)).resolves.toMatchObject({
        requested: 0,
        inFlight: 0,
      });
      await expect(subject.syncDueItems()).resolves.toMatchObject({ attempted: 0 });
      expect(syncTransactions).toHaveBeenCalledTimes(1);
      expect(await accounts.disconnect(account.id, "expired-recovery-disconnect", context)).toEqual(
        disconnected,
      );
    } finally {
      release();
      await running;
    }
  });

  it("never overrides backoff or repair and ignores unknown or account-less Items", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const retrying = await fixture({ retrying: true });
    const reconnect = await fixture({ nextSyncAt: null, reconnect: true });
    const orphan = await fixture({ withAccount: false });
    const subject = service();
    await expect(subject.requestSyncForProviderItem(retrying.providerItemId)).resolves.toEqual({
      alreadyDue: 0,
      fresh: 0,
      inFlight: 0,
      requested: 0,
      unavailable: 1,
    });
    await expect(
      subject.requestSyncForProviderItem(reconnect.providerItemId),
    ).resolves.toMatchObject({ requested: 0, unavailable: 1 });
    await expect(subject.requestSyncForProviderItem(orphan.providerItemId)).resolves.toEqual({
      alreadyDue: 0,
      fresh: 0,
      inFlight: 0,
      requested: 0,
      unavailable: 0,
    });
    await expect(subject.requestSyncForProviderItem("never-connected")).resolves.toMatchObject({
      requested: 0,
    });
    expect((await item(retrying.item.id)).nextSyncAt).toEqual(later);
    expect((await item(reconnect.item.id)).nextSyncAt).toBeNull();
    expect((await item(orphan.item.id)).nextSyncAt).toEqual(later);
    // A recovering Item still learns that Plaid had news, for its eventual success.
    expect((await item(retrying.item.id)).syncRequestedAt).not.toBeNull();
    await expect(subject.syncDueItems()).resolves.toMatchObject({ attempted: 0 });
  });

  it("asks only for the opener's stale, idle Items and deduplicates repeated opens", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const stale = await fixture({ lastSyncedAt: new Date(now.getTime() - 16 * 60_000) });
    const fresh = await fixture({
      lastSyncedAt: new Date(now.getTime() - 5 * 60_000),
      userId: stale.userId,
    });
    await fixture({ lastSyncedAt: new Date(now.getTime() - 15 * 60_000), userId: stale.userId });
    const never = await fixture({ lastSyncedAt: null, userId: stale.userId });
    const due = await fixture({ nextSyncAt: now, userId: stale.userId });
    const backoff = await fixture({ retrying: true, userId: stale.userId });
    const otherUser = await fixture({ lastSyncedAt: new Date(now.getTime() - 60 * 60_000) });
    const subject = service();

    await expect(subject.requestSyncForUser(stale.userId)).resolves.toEqual({
      alreadyDue: 1,
      fresh: 2,
      inFlight: 0,
      requested: 2,
      unavailable: 1,
    });
    expect((await item(stale.item.id)).nextSyncAt).toEqual(now);
    expect((await item(never.item.id)).nextSyncAt).toEqual(now);
    expect((await item(fresh.item.id)).nextSyncAt).toEqual(later);
    expect((await item(due.item.id)).nextSyncAt).toEqual(now);
    expect((await item(backoff.item.id)).nextSyncAt).toEqual(later);
    expect((await item(otherUser.item.id)).nextSyncAt).toEqual(later);

    await expect(subject.requestSyncForUser(stale.userId)).resolves.toMatchObject({
      alreadyDue: 3,
      requested: 0,
    });
  });

  it("leaves every schedule untouched when no provider is configured", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const stale = await fixture({ lastSyncedAt: new Date(now.getTime() - 60 * 60_000) });
    const never = await fixture({ lastSyncedAt: null, nextSyncAt: null, userId: stale.userId });
    const subject = service(null);

    await expect(subject.requestSyncForUser(stale.userId)).resolves.toEqual({
      alreadyDue: 0,
      fresh: 0,
      inFlight: 0,
      requested: 0,
      unavailable: 2,
    });
    await expect(subject.requestSyncForProviderItem(stale.providerItemId)).resolves.toMatchObject({
      requested: 0,
      unavailable: 1,
    });
    for (const id of [stale.item.id, never.item.id]) {
      const row = await item(id);
      expect(row.syncRequestedAt).toBeNull();
      expect(row.syncState).toBe("current");
    }
    expect((await item(stale.item.id)).nextSyncAt).toEqual(later);
    expect((await item(never.item.id)).nextSyncAt).toBeNull();
    await expect(subject.syncDueItems()).resolves.toMatchObject({ attempted: 0 });
  });

  it("registers the configured webhook once per Item and never fails a sync over it", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const created = await fixture({ nextSyncAt: now });
    const updates: Array<{ token: string; url: string }> = [];
    let fail = true;
    const logs: RequestLog[] = [];
    const subject = service(
      plaid({
        getAccounts: accountsFor(created.providerItemId),
        updateItemWebhook: async (token, url) => {
          updates.push({ token, url });
          if (fail)
            throw new ConnectorError({
              category: "rejected",
              code: "plaid_rejected",
              disposition: "operator",
              message: "Plaid rejected the request.",
              status: 400,
            });
          return { webhook: url };
        },
      }),
      (entry) => logs.push(entry),
    );
    await expect(subject.syncDueItems()).resolves.toMatchObject({ succeeded: 1 });
    expect((await item(created.item.id)).webhookUrl).toBeNull();
    expect(logs).toContainEqual(
      expect.objectContaining({
        code: "plaid_rejected",
        event: "plaid_webhook_registration_failed",
        status: 400,
      }),
    );
    expect(JSON.stringify(logs)).not.toContain(`token-${created.providerItemId}`);

    fail = false;
    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: now })
      .where(eq(financeProviderItems.id, created.item.id));
    await expect(subject.syncDueItems()).resolves.toMatchObject({ succeeded: 1 });
    expect((await item(created.item.id)).webhookUrl).toBe(webhookUrl);

    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: now })
      .where(eq(financeProviderItems.id, created.item.id));
    await expect(subject.syncDueItems()).resolves.toMatchObject({ succeeded: 1 });
    expect(updates).toEqual([
      { token: `token-${created.providerItemId}`, url: webhookUrl },
      { token: `token-${created.providerItemId}`, url: webhookUrl },
    ]);
  });
});
