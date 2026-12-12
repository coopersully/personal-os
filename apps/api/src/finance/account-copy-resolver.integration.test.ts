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
  financeTransactionCoverage,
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
        providerAccountMask: "5136",
        providerInstitutionId: "ins_33",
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
        id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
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

  it.each([
    true,
    false,
  ])("moves all disjoint posted history once (July first %s)", async (julyFirst) => {
    const first = "00000000-0000-4000-8000-000000000001";
    const second = "00000000-0000-4000-8000-000000000002";
    const legacy = await stale({
      id: julyFirst ? first : second,
      createdAt: new Date("2026-07-28T20:37:25.711Z"),
      kindSource: "user",
      ownershipShareBps: 10_000,
      ownershipType: "individual",
      syncErrorCode: "plaid_authorization_failed",
    });
    const disconnected = await stale({
      id: julyFirst ? second : first,
      createdAt: new Date("2026-08-23T17:43:10.061Z"),
    });
    const excluded = await stale({
      includeInPlanning: false,
      providerAccountMask: "5136",
      providerInstitutionId: "ins_33",
    });
    const julyOnly = await charge(legacy, "2026-07-30", 1200);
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
    expect(await database.db.$count(financeTransactions)).toBe(3);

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

  it.each([
    "pending",
    "overlap",
    "later",
    "empty",
    "another copy",
    "same provider ID",
  ])("preserves the whole group with %s history", async (scenario) => {
    const live = await link("history");
    await markSynced(live);
    const old = await stale({});
    const other = await stale({});
    const date =
      scenario === "overlap" ? "2026-10-01" : scenario === "later" ? "2026-10-05" : "2026-09-02";
    const chargeId = await charge(old, date, 450, scenario === "pending");
    if (scenario !== "empty") await charge(live, "2026-10-01", 999);
    if (scenario === "another copy") await charge(other, date, 450);
    if (scenario === "same provider ID")
      await database.db.update(financeTransactions).set({ providerTransactionId: "same" });
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 2 });
    expect(await accountOf(chargeId)).toBe(old);
    const list = await createFinanceAccountService({ db: database.db, now: () => now }).list(
      userId,
      { includeExcluded: true },
    );
    expect(list.accounts.map((a) => a.id).sort()).toEqual([live, old, other].sort());
  });

  it("does not reintroduce excluded transactions or infer identity from a display name", async () => {
    const live = await link("excluded");
    await markSynced(live);
    await charge(live, "2026-10-01", 999);
    const old = await stale({ includeInPlanning: false });
    const id = await charge(old, "2026-09-01", 450);
    const ambiguous = await stale({ providerInstitutionId: null, providerAccountMask: null });
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 2 });
    expect(await accountOf(id)).toBe(old);
    expect(
      (await database.db.select().from(financeAccounts).where(eq(financeAccounts.id, ambiguous)))[0]
        ?.mergedIntoAccountId,
    ).toBeNull();
  });

  it.each([
    "same Item",
    "statement coverage",
    "conflicting masks",
  ])("leaves history visible when a group has %s", async (scenario) => {
    const live = await link("protected");
    await markSynced(live);
    await charge(live, "2026-10-01", 999);
    const [keeper] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.id, live));
    if (!keeper?.providerItemRecordId) throw new Error("Missing keeper Item.");
    const old = await stale(
      scenario === "same Item"
        ? {
            providerItemRecordId: keeper.providerItemRecordId,
            providerItemId: keeper.providerItemId,
            syncErrorCode: "plaid_account_missing_from_item",
            syncRecovery: "operator",
          }
        : {},
    );
    const id = await charge(old, "2026-09-01", 450);
    if (scenario === "statement coverage") {
      await database.db.insert(financeTransactionCoverage).values({
        userId,
        accountId: old,
        fromDate: "2026-09-01",
        throughDate: "2026-09-30",
        timezone: "UTC",
        currencyCode: "USD",
        evidenceRef: "synthetic-statement",
        recordedAt: now,
      });
    }
    if (scenario === "conflicting masks") {
      await database.db.update(financeAccounts).set({ providerPersistentAccountId: "shared" });
      await database.db
        .update(financeAccounts)
        .set({ providerAccountMask: null })
        .where(eq(financeAccounts.id, live));
      await stale({ providerAccountMask: "2222", providerPersistentAccountId: "shared" });
    }
    expect(await service().resolveStaleAccountCopies({ userId })).toMatchObject({ merged: 0 });
    expect(await accountOf(id)).toBe(old);
    const list = await createFinanceAccountService({ db: database.db, now: () => now }).list(
      userId,
      { includeExcluded: true },
    );
    expect(list.accounts.map((account) => account.id)).toContain(old);
    expect(
      await database.db.$count(auditEvents, eq(auditEvents.action, "finance.account_copy_merged")),
    ).toBe(0);
  });

  it("retains conflicting ownership, a vault parent and personal notes", async () => {
    const live = await link("facts");
    await markSynced(live);
    const old = await stale({ ownershipType: "individual", ownershipShareBps: 10000 });
    const other = await stale({ ownershipType: "joint", ownershipShareBps: 5000 });
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 2 });
    await database.db
      .update(financeAccounts)
      .set({ ownershipType: "unknown", ownershipShareBps: null, notes: "Keep me" })
      .where(eq(financeAccounts.id, other));
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 2 });
    await database.db
      .update(financeAccounts)
      .set({ notes: null })
      .where(eq(financeAccounts.id, other));
    await stale({ confirmedRole: "vault", parentAccountId: old, providerAccountMask: "8888" });
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 2 });
  });

  it("rolls back the transfer and retirement when audit fails, then retries once", async () => {
    const live = await link("rollback");
    await markSynced(live);
    await charge(live, "2026-10-01", 999);
    const old = await stale({});
    const id = await charge(old, "2026-09-01", 450);
    await database.pool.query(
      "ALTER TABLE audit_events ADD CONSTRAINT reject_merge CHECK (action <> 'finance.account_copy_merged')",
    );
    try {
      await expect(service().resolveStaleAccountCopies()).rejects.toThrow(/resolution failed/);
      expect(await accountOf(id)).toBe(old);
      expect(
        (await database.db.select().from(financeAccounts).where(eq(financeAccounts.id, old)))[0]
          ?.mergedIntoAccountId,
      ).toBeNull();
    } finally {
      await database.pool.query("ALTER TABLE audit_events DROP CONSTRAINT reject_merge");
    }
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 1 });
    expect(await accountOf(id)).toBe(live);
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0 });
  });

  it("advances past an unmatched owner and never moves another owner's account", async () => {
    const earlier = "00000000-0000-4000-8000-000000000001";
    await database.db.insert(users).values({
      id: earlier,
      displayName: "Earlier",
      email: "earlier@example.test",
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const [account] = await service().upsertConnection({
      accessToken: "synthetic",
      accounts: [discover("earlier")],
      context: { principal: principal(earlier), requestId: "earlier" },
      institution: "Discover",
      itemId: "earlier",
    });
    if (!account) throw new Error("Missing owner fixture");
    await markSynced(account.id);
    const other = await stale({ userId: earlier, providerAccountMask: "2222" });
    const live = await link("later");
    await markSynced(live);
    const old = await stale({});
    const worker = service();
    expect(await worker.resolveStaleAccountCopies({ limit: 1 })).toMatchObject({
      owners: 1,
      merged: 0,
    });
    expect(await worker.resolveStaleAccountCopies({ limit: 1 })).toMatchObject({
      owners: 1,
      merged: 1,
    });
    const rows = await database.db.select().from(financeAccounts);
    expect(rows.find((row) => row.id === other)?.mergedIntoAccountId).toBeNull();
    expect(rows.find((row) => row.id === old)?.mergedIntoAccountId).toBe(live);
  });

  it("defers active claims and rejects a retired ID on replay", async () => {
    const live = await link("claimed");
    await markSynced(live);
    const old = await stale({
      providerAccountId: "retired",
      syncClaimId: crypto.randomUUID(),
      syncClaimExpiresAt: new Date(now.getTime() + 60000),
    });
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 1 });
    await database.db
      .update(financeAccounts)
      .set({ syncClaimId: null, syncClaimExpiresAt: null })
      .where(eq(financeAccounts.id, old));
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 1 });
    await expect(link("retired")).rejects.toMatchObject({ code: "conflict" });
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
    const unsure = await stale({ providerAccountMask: null });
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

  it("defers oversized groups without moving a partial ledger", async () => {
    const live = await link("large");
    await markSynced(live);
    await charge(live, "2026-10-01", 999);
    const old = await stale({});
    await database.pool.query(
      `INSERT INTO finance_transactions
      (user_id,account_id,amount_cents,direction,merchant,transaction_date)
      SELECT $1,$2,100,'expense','Fixture','2026-09-01' FROM generate_series(1,50000)`,
      [userId, old],
    );
    expect(await service().resolveStaleAccountCopies()).toMatchObject({ merged: 0, skipped: 1 });
    expect(
      await database.db.$count(financeTransactions, eq(financeTransactions.accountId, old)),
    ).toBe(50000);
  }, 60000);
});
