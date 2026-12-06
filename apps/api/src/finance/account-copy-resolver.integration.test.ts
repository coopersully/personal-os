import { resolve } from "node:path";
import type { PlaidAccountSnapshot } from "@personal-os/connectors";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccountConnections,
  financeAccounts,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createFinanceProviderItemService } from "../finance-provider-item-service.js";
import type { Principal } from "../types.js";
import { createFinanceAccountService } from "./account-service.js";

const encryptionKey = Buffer.alloc(32, 9).toString("base64");
const now = new Date("2026-12-06T18:00:00.000Z");

function principal(userId: string): Principal {
  return {
    actorId: userId,
    actorType: "user",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

const discover = (accountId: string): PlaidAccountSnapshot => ({
  accountId,
  balanceCurrent: 9.99,
  currencyCode: "USD",
  institutionId: "ins_33",
  mask: "5136",
  name: "Discover it chrome Card",
  officialName: null,
  subtype: "credit card",
  type: "credit",
});

describe.sequential("Finance account copy resolver", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;

  const service = () =>
    createFinanceProviderItemService({ db: database.db, encryptionKey, now: () => now });

  async function link(accountId: string, itemId = `item-${accountId}`) {
    const [account] = await service().upsertConnection({
      accessToken: `token-${itemId}`,
      accounts: [discover(accountId)],
      context: { principal: principal(userId), requestId: `link-${accountId}` },
      institution: "Discover",
      itemId,
    });
    if (!account) throw new Error("Link fixture missing.");
    return account.id;
  }

  async function markSynced(accountId: string) {
    const [account] = await database.db
      .update(financeAccounts)
      .set({ lastSyncedAt: now, syncState: "current" })
      .where(eq(financeAccounts.id, accountId))
      .returning();
    if (!account?.providerItemRecordId) throw new Error("Synced fixture missing.");
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: now, syncState: "current" })
      .where(eq(financeProviderItems.id, account.providerItemRecordId));
  }

  async function stale(overrides: Partial<typeof financeAccounts.$inferInsert>) {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        balance: 9699,
        currencyCode: "USD",
        institution: "Plaid",
        kind: "debt",
        name: "Discover it chrome Card",
        provider: "plaid",
        providerAccountId: `legacy-${crypto.randomUUID()}`,
        providerAccountName: "Discover it chrome Card",
        status: "needs_reauth",
        syncError: "This account is disconnected.",
        syncErrorCategory: "authorization",
        syncErrorCode: "finance_account_disconnected",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncState: "blocked",
        userId,
        ...overrides,
      })
      .returning();
    if (!account) throw new Error("Stale fixture missing.");
    return account.id;
  }

  async function charge(accountId: string, date: string, amount: number, pending = false) {
    const [row] = await database.db
      .insert(financeTransactions)
      .values({
        accountId,
        amount,
        currencyCode: "USD",
        direction: "expense",
        merchant: "Coffee",
        pending,
        transactionDate: date,
        userId,
      })
      .returning();
    if (!row) throw new Error("Charge fixture missing.");
    return row.id;
  }

  const accountOf = async (transactionId: string) =>
    (
      await database.db
        .select({ accountId: financeTransactions.accountId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transactionId))
    )[0]?.accountId;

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
        displayName: "Copy Resolver",
        email: "copy-resolver@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning({ id: users.id });
    if (!user) throw new Error("User fixture missing.");
    userId = user.id;
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  beforeEach(async () => {
    await database.db.delete(auditEvents);
    await database.db.delete(financeRecurringObligations);
    await database.db.delete(financeAccountConnections);
    await database.db.delete(financeAccounts);
    await database.db.delete(financeProviderItems);
  });

  it("folds legacy, disconnected and excluded copies into the live card once, without double counting", async () => {
    const legacy = await stale({
      createdAt: new Date("2026-07-28T20:37:25.711Z"),
      kindSource: "user",
      ownershipShareBps: 10_000,
      ownershipType: "individual",
      syncErrorCode: "plaid_authorization_failed",
    });
    const disconnected = await stale({ createdAt: new Date("2026-08-23T17:43:10.061Z") });
    const excluded = await stale({
      includeInPlanning: false,
      providerAccountMask: "5136",
      providerInstitutionId: "ins_33",
    });
    const julyOnly = await charge(legacy, "2026-07-30", 1200);
    const overlapOld = await charge(disconnected, "2026-10-01", 999);
    const renamedOld = await charge(disconnected, "2026-10-05", 2500);
    const pendingOld = await charge(disconnected, "2026-10-27", 500, true);
    const septemberOnly = await charge(disconnected, "2026-09-02", 450);
    await database.db.insert(financeRecurringObligations).values({
      accountId: disconnected,
      amountTolerance: 0,
      cadence: "monthly",
      confidence: 9_000,
      displayName: "Discover fee",
      expectedAmount: 999,
      kind: "bill",
      merchant: "Discover fee",
      source: "inferred",
      userId,
    });

    // Linking again is never blocked by stale rows, and creates one live row.
    const live = await link("discover-live");
    const overlapLive = await charge(live, "2026-10-01", 999);
    expect(
      (await service().resolveStaleAccountCopies({ userId })).merged,
      "a connection that has not synced yet never absorbs history",
    ).toBe(0);
    await markSynced(live);

    expect(await service().resolveStaleAccountCopies({ userId })).toEqual({
      merged: 3,
      owners: 1,
      skipped: 0,
    });
    expect(await accountOf(julyOnly)).toBe(live);
    expect(await accountOf(septemberOnly)).toBe(live);
    expect(await accountOf(overlapLive)).toBe(live);
    expect(await accountOf(overlapOld), "an equivalent charge stays on the retired copy").toBe(
      disconnected,
    );
    expect(
      await accountOf(renamedOld),
      "the live feed is authoritative from its first charge on, whatever the merchant text",
    ).toBe(disconnected);
    expect(await accountOf(pendingOld)).toBe(disconnected);
    expect(await database.db.$count(financeTransactions)).toBe(6);

    const rows = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.userId, userId));
    expect(rows).toHaveLength(4);
    for (const copy of rows.filter((row) => row.id !== live))
      expect(copy).toMatchObject({
        includeInPlanning: false,
        mergedIntoAccountId: live,
        providerItemRecordId: null,
        syncErrorCode: "finance_account_merged",
      });
    expect(rows.find((row) => row.id === live)).toMatchObject({
      kindSource: "user",
      mergedIntoAccountId: null,
      ownershipShareBps: 10_000,
      ownershipType: "individual",
      status: "connected",
    });
    const [obligation] = await database.db.select().from(financeRecurringObligations);
    expect(obligation).toMatchObject({ accountId: live, revision: 2 });
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "finance.account_copy_merged"));
    expect(audits.map((audit) => audit.entityId).sort()).toEqual(
      [legacy, disconnected, excluded].sort(),
    );

    const list = await createFinanceAccountService({ db: database.db, now: () => now }).list(
      userId,
      { includeExcluded: true },
    );
    expect(list.accounts.map((account) => account.id)).toEqual([live]);
    expect(list.accountSemantics.possibleDuplicateGroups).toEqual([]);
    expect(list.accountSemantics.trustworthy).toBe(true);

    expect(await service().resolveStaleAccountCopies()).toEqual({
      merged: 0,
      owners: 0,
      skipped: 0,
    });
  });

  it("re-links after an expired login without blocking, then retires the old row after sync", async () => {
    const original = await link("discover-original");
    await markSynced(original);
    await database.db
      .update(financeAccounts)
      .set({
        status: "needs_reauth",
        syncError: "Plaid authorization is no longer valid.",
        syncErrorCategory: "authorization",
        syncErrorCode: "plaid_authorization_failed",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncState: "blocked",
      })
      .where(eq(financeAccounts.id, original));
    const replacement = await link("discover-replacement");
    expect(replacement).not.toBe(original);
    await markSynced(replacement);
    await expect(
      link("discover-third"),
      "a healthy live account still blocks a duplicate link",
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await service().resolveStaleAccountCopies({ userId })).toMatchObject({ merged: 1 });
    const [retired] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.id, original));
    expect(retired?.mergedIntoAccountId).toBe(replacement);
    expect(
      await database.db.$count(financeProviderItems),
      "the emptied old Item is removed like an explicit disconnection",
    ).toBe(1);
    await link("discover-replacement", "item-discover-replacement");
    expect(
      await database.db.$count(
        financeAccounts,
        and(eq(financeAccounts.userId, userId), eq(financeAccounts.status, "connected")),
      ),
    ).toBe(1);
  });

  it("serializes concurrent links of one card so only one live row exists", async () => {
    const results = await Promise.allSettled([link("concurrent-a"), link("concurrent-b")]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(await database.db.$count(financeAccounts)).toBe(1);
  });

  it("keeps two distinct cards at one bank and asks about an ambiguous copy", async () => {
    const first = await link("card-one");
    await markSynced(first);
    const [second] = await service().upsertConnection({
      accessToken: "token-second",
      accounts: [{ ...discover("card-two"), mask: "7777" }],
      context: { principal: principal(userId), requestId: "second-card" },
      institution: "Discover",
      itemId: "item-card-two",
    });
    if (!second) throw new Error("Second card missing.");
    await markSynced(second.id);
    const unsure = await stale({});
    const otherClosed = await stale({ providerAccountMask: "9999" });
    expect(await service().resolveStaleAccountCopies({ userId })).toEqual({
      merged: 0,
      owners: 1,
      skipped: 1,
    });
    const rows = await database.db.select().from(financeAccounts);
    expect(rows.every((row) => row.mergedIntoAccountId === null)).toBe(true);
    expect(rows.map((row) => row.id)).toEqual(
      expect.arrayContaining([first, second.id, unsure, otherClosed]),
    );
  });

  it("skips an owner whose topology is busy and resolves on the next pass", async () => {
    const live = await link("busy-live");
    await markSynced(live);
    await stale({});
    const client = await database.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-provider-topology:${userId}`,
      ]);
      expect(await service().resolveStaleAccountCopies()).toEqual({
        merged: 0,
        owners: 0,
        skipped: 1,
      });
      await client.query("COMMIT");
    } finally {
      client.release();
    }
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 1 });
  });
});
