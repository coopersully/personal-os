import { resolve } from "node:path";
import { ConnectorError, createPlaidConnector, type PlaidConnector } from "@personal-os/connectors";
import {
  accessTokens,
  attentionItems,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccountGaps,
  financeAccounts,
  financeBalanceSnapshots,
  financeCategories,
  financeEconomicEvents,
  financeMerchants,
  financeProviderItems,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, inArray } from "drizzle-orm";
import { AppError } from "./errors.js";
import { createFinanceEvidenceRefreshService } from "./finance/evidence-refresh-service.js";
import { activeLinks, linkLedgerTransactions, provenance } from "./finance/ledger-relationships.js";
import { repairFinanceLedger } from "./finance/ledger-repair.js";
import { reviewedLegs } from "./finance/link-evidence.test-support.js";
import { createFinanceProviderItemService } from "./finance-provider-item-service.js";
import { createFinanceProviderItemSyncService } from "./finance-provider-item-sync-service.js";
import { createFinanceService } from "./finance-service.js";
import { encryptJson } from "./security.js";
import type { Principal, RequestLog } from "./types.js";

const now = new Date("2026-08-16T12:00:00.000Z");
const key = Buffer.alloc(32, 13).toString("base64");

function principal(userId: string): Principal {
  return {
    actorId: userId,
    actorType: "user",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

function emptyPage(cursor: string, hasMore = false) {
  return {
    added: [],
    hasMore,
    modified: [],
    nextCursor: cursor,
    removed: [],
    transactionsUpdateStatus: "HISTORICAL_UPDATE_COMPLETE" as const,
  };
}

function remoteAccount(accountId: string, balanceCurrent = 12.34) {
  return {
    accountId,
    balanceCurrent,
    currencyCode: "USD",
    name: `Account ${accountId}`,
    officialName: null,
  };
}

async function waitForAdvisoryWaiter(pool: DatabaseClient["pool"]) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query<{ count: string }>(`
      SELECT count(*)::text AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND wait_event_type = 'Lock'
        AND query LIKE '%pg_advisory_xact_lock%'
        AND query NOT LIKE '%pg_stat_activity%'
    `);
    if (Number(result.rows[0]?.count ?? 0) > 0) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error("Expected a Provider Item lookup advisory-lock waiter.");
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

describe.sequential("Finance Provider Item synchronization", () => {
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
    await database?.close();
    await container?.stop();
  });

  async function fixture(
    input: {
      accountCount?: number;
      cursor?: string | null;
      itemId?: string | null;
      nextSyncAt?: Date | null;
    } = {},
  ) {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      displayName: `Item sync ${userId}`,
      email: `item-sync-${userId}@example.com`,
      id: userId,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        encryptedCredentials: encryptJson({ accessToken: `token-${userId}` }, key),
        legacyGroupingKey: input.itemId === null ? `legacy-${userId}` : null,
        nextSyncAt: input.nextSyncAt === undefined ? now : input.nextSyncAt,
        provider: "plaid",
        providerItemId: input.itemId === undefined ? `remote-${userId}` : input.itemId,
        syncCursor: input.cursor ?? null,
        syncState: "stale",
        userId,
      })
      .returning();
    if (!item) throw new Error("Provider Item fixture was not created.");
    const accounts = [];
    for (let index = 0; index < (input.accountCount ?? 2); index += 1) {
      const [account] = await database.db
        .insert(financeAccounts)
        .values({
          encryptedCredentials: encryptJson({ accessToken: `legacy-${index}` }, key),
          institution: "Item Bank",
          name: `Account ${index}`,
          nextSyncAt: new Date(index === 0 ? now.getTime() - 86_400_000 : now.getTime()),
          provider: "plaid",
          providerAccountId: `provider-${userId}-${index}`,
          providerItemId: `legacy-shadow-${userId}`,
          providerItemRecordId: item.id,
          status: "connected",
          syncCursor: index === 0 ? "legacy-newer" : "legacy-older",
          syncState: "stale",
          userId,
        })
        .returning();
      if (!account) throw new Error("Finance account fixture was not created.");
      accounts.push(account);
    }
    return { accounts, item, userId };
  }

  function service(
    provider?: PlaidConnector,
    log?: (entry: RequestLog) => void,
    includeEncryptionKey = true,
    needsReview = true,
  ) {
    return createFinanceProviderItemSyncService({
      db: database.db,
      ...(includeEncryptionKey ? { encryptionKey: key } : {}),
      ...(log ? { log } : {}),
      now: () => now,
      ...(provider ? { plaid: provider } : {}),
      prepareTransaction: async (remote) => ({
        category: remote.personalFinanceCategory?.primary ?? null,
        categoryConfidence: null,
        categorySource: remote.personalFinanceCategory ? ("provider" as const) : null,
        isTransfer: false,
        merchant: remote.merchantName ?? remote.name,
        needsReview,
        remote,
      }),
      resolveProjectionLookups: async () => ({ categoryId: null, merchantId: null }),
      resolveScopeAccountId: async (_userId, scope) =>
        scope.type === "target" && scope.entityType === "finance_account" ? scope.id : undefined,
    });
  }

  async function revokeClaimBridge(itemId: string) {
    await database.db.transaction(async (tx) => {
      await tx
        .update(financeProviderItems)
        .set({
          syncClaimExpiresAt: null,
          syncClaimGeneration: null,
          syncClaimId: null,
          syncClaimOwner: null,
          syncClaimStartedAt: null,
        })
        .where(eq(financeProviderItems.id, itemId));
      await tx
        .update(financeAccounts)
        .set({ syncClaimExpiresAt: null, syncClaimId: null })
        .where(eq(financeAccounts.providerItemRecordId, itemId));
    });
  }

  it("refreshes original provider identity metadata during fenced account projection", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Identity fixture missing.");
    const providerAccountId = target.providerAccountId;
    const provider = plaid({
      getAccounts: async () => [
        {
          ...remoteAccount(providerAccountId),
          institutionId: "ins-synced",
          mask: "0042",
          persistentAccountId: "persistent-synced",
          name: "Original provider checking",
        },
      ],
    });
    await service(provider).syncAccount(target.id, {
      principal: principal(userId),
      requestId: "identity-projection",
    });
    const [stored] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.id, target.id));
    expect(stored).toMatchObject({
      providerInstitutionId: "ins-synced",
      providerAccountMask: "0042",
      providerPersistentAccountId: "persistent-synced",
      providerAccountName: "Original provider checking",
    });
  });

  it("keeps a pending event out once repair saved the posted row that names it", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1, cursor: "cursor-before" });
    const target = accounts[0];
    if (!target?.providerAccountId)
      throw new Error("The pending-successor target was not created.");
    const providerAccountId = target.providerAccountId;
    await database.db.insert(financeTransactions).values({
      accountId: target.id,
      amount: 825,
      direction: "expense",
      merchant: "Posted by repair",
      pending: false,
      pendingTransactionId: `pending-${userId}`,
      providerTransactionId: `posted-${userId}`,
      transactionDate: "2026-08-15",
      userId,
    });
    await expect(
      service(
        plaid({
          getAccounts: async () => [remoteAccount(providerAccountId)],
          syncTransactions: async () => ({
            ...emptyPage("cursor-after"),
            added: [
              {
                accountId: providerAccountId,
                amount: 8.25,
                currencyCode: "USD",
                date: "2026-08-14",
                merchantName: "Posted by repair",
                name: "POSTED BY REPAIR",
                pending: true,
                pendingTransactionId: null,
                personalFinanceCategory: null,
                transactionId: `pending-${userId}`,
              },
            ],
          }),
        }),
      ).syncAccount(target.id, { principal: principal(userId), requestId: "pending-successor" }),
    ).resolves.toEqual({ changed: 0 });
    const rows = await database.db
      .select({ id: financeTransactions.providerTransactionId })
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, target.id));
    expect(rows).toEqual([{ id: `posted-${userId}` }]);
  });

  it("commits legacy identity before paging and ignores divergent account cursor shadows", async () => {
    const { accounts, item, userId } = await fixture({ itemId: null });
    const observed: Array<{ cursor: string | null; identity: string | null }> = [];
    const provider = plaid({
      getItem: async () => ({ itemId: `resolved-${userId}` }),
      syncTransactions: async ({ cursor }) => {
        const [current] = await database.db
          .select({ providerItemId: financeProviderItems.providerItemId })
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, item.id));
        observed.push({ cursor, identity: current?.providerItemId ?? null });
        return emptyPage("cursor-resolved");
      },
    });
    const target = accounts[0];
    if (!target) throw new Error("Target account was not created.");

    await expect(
      service(provider).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "legacy-identity",
      }),
    ).resolves.toEqual({ changed: 0 });
    expect(observed).toEqual([{ cursor: null, identity: `resolved-${userId}` }]);
    await expect(
      database.db
        .select({ cursor: financeProviderItems.syncCursor })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "cursor-resolved" }]);
  });

  it("bridges Item ownership into legacy account leases while provider work is in flight", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, cursor: "cursor-before" });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("The claim-bridge target was not created.");
    const providerAccountId = target.providerAccountId;
    const legacyClaimId = "23232323-2323-4232-8232-232323232323";
    await database.db
      .update(financeAccounts)
      .set({
        syncClaimExpiresAt: new Date("2099-08-17T12:00:00.000Z"),
        syncClaimId: legacyClaimId,
      })
      .where(eq(financeAccounts.id, target.id));
    const blockedProviderCall = vi.fn(async () => emptyPage("must-not-advance"));

    await expect(
      service(plaid({ syncTransactions: blockedProviderCall })).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "legacy-claim-wins",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(blockedProviderCall).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({
          cursor: financeProviderItems.syncCursor,
          itemClaim: financeProviderItems.syncClaimId,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "cursor-before", itemClaim: null }]);

    await database.db
      .update(financeAccounts)
      .set({ syncClaimExpiresAt: null, syncClaimId: null })
      .where(eq(financeAccounts.id, target.id));
    let releaseProvider!: () => void;
    const providerReleased = new Promise<void>((resolvePromise) => {
      releaseProvider = resolvePromise;
    });
    let providerStarted!: () => void;
    const providerEntered = new Promise<void>((resolvePromise) => {
      providerStarted = resolvePromise;
    });
    const providerTransactionId = `claim-bridge-${userId}`;
    const synchronization = service(
      plaid({
        getAccounts: async () => [remoteAccount(providerAccountId, 44.5)],
        syncTransactions: async () => {
          providerStarted();
          await providerReleased;
          return {
            ...emptyPage("cursor-after"),
            added: [
              {
                accountId: providerAccountId,
                amount: 8.25,
                currencyCode: "USD",
                date: "2026-08-16",
                merchantName: "Claim bridge merchant",
                name: "CLAIM BRIDGE MERCHANT",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: null,
                transactionId: providerTransactionId,
              },
            ],
          };
        },
      }),
    ).syncAccount(target.id, {
      principal: principal(userId),
      requestId: "item-claim-wins",
    });
    await providerEntered;

    const [claimBridge] = await database.db
      .select({
        accountClaim: financeAccounts.syncClaimId,
        accountExpiresAt: financeAccounts.syncClaimExpiresAt,
        itemClaim: financeProviderItems.syncClaimId,
        itemExpiresAt: financeProviderItems.syncClaimExpiresAt,
      })
      .from(financeAccounts)
      .innerJoin(
        financeProviderItems,
        eq(financeProviderItems.id, financeAccounts.providerItemRecordId),
      )
      .where(eq(financeAccounts.id, target.id));
    expect(claimBridge?.itemClaim).not.toBeNull();
    expect(claimBridge).toMatchObject({
      accountClaim: claimBridge?.itemClaim,
      accountExpiresAt: claimBridge?.itemExpiresAt,
    });
    const oldRuntimeAttempt = await database.pool.query<{ id: string }>(
      `UPDATE finance_accounts
       SET sync_claim_id = $2,
           sync_claim_expires_at = CURRENT_TIMESTAMP + INTERVAL '5 minutes'
       WHERE id = $1
         AND (sync_claim_id IS NULL OR sync_claim_expires_at <= CURRENT_TIMESTAMP)
       RETURNING id`,
      [target.id, legacyClaimId],
    );
    expect(oldRuntimeAttempt.rowCount).toBe(0);

    releaseProvider();
    await expect(synchronization).resolves.toEqual({ changed: 1 });
    await expect(
      database.db
        .select({
          cursor: financeProviderItems.syncCursor,
          itemClaim: financeProviderItems.syncClaimId,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "cursor-after", itemClaim: null }]);
    await expect(
      database.db
        .select({ accountClaim: financeAccounts.syncClaimId })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, target.id)),
    ).resolves.toEqual([{ accountClaim: null }]);
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, providerTransactionId)),
    ).resolves.toHaveLength(1);
  });

  it("projects attached sibling deltas during a snapshot omission and preserves the first safe cursor", async () => {
    const { accounts, item, userId } = await fixture({ cursor: "safe" });
    const [a, b] = accounts;
    if (!a?.providerAccountId || !b?.providerAccountId) throw new Error("Missing siblings");
    const visible = remoteAccount(a.providerAccountId);
    const restored = remoteAccount(b.providerAccountId);
    const id = crypto.randomUUID();
    const delta = {
      accountId: b.providerAccountId,
      amount: 8.25,
      currencyCode: "USD",
      date: "2026-08-16",
      merchantName: "Example",
      name: "EXAMPLE",
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: null,
      transactionId: id,
    };
    for (const step of [1, 2, 3, 4]) {
      await service(
        plaid({
          getAccounts: async () => (step === 4 ? [visible, restored] : [visible]),
          syncTransactions: async () => ({
            ...emptyPage("cursor-" + step),
            added:
              step === 1
                ? [
                    delta,
                    { ...delta, accountId: "unauthorized", transactionId: crypto.randomUUID() },
                  ]
                : [],
            modified: step === 2 ? [{ ...delta, amount: 9.25 }] : [],
          }),
        }),
      ).syncAccount(a.id, { principal: principal(userId), requestId: "sibling-" + step });
      const [current] = await database.db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.id, b.id));
      expect(current?.syncState).toBe(step === 4 ? "current" : "blocked");
      const gaps = await database.db
        .select()
        .from(financeAccountGaps)
        .where(eq(financeAccountGaps.userId, userId));
      expect(gaps).toMatchObject([
        {
          accountId: b.id,
          itemRecordId: item.id,
          previousCursor: "safe",
          restoredAt: step === 4 ? now : null,
        },
      ]);
    }
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, userId)),
    ).toMatchObject([{ accountId: b.id, providerTransactionId: id, amount: 925 }]);
    expect(
      await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).toMatchObject([{ syncCursor: "cursor-4" }]);
  });

  it.each([false, true])(
    "requires statements for legacy omissions after an empty sync (prior snapshot failure %s)",
    async (failedSnapshot) => {
      const { accounts, userId } = await fixture({ cursor: "already-advanced" });
      const [present, legacy] = accounts;
      if (!present?.providerAccountId || !legacy?.providerAccountId)
        throw new Error("Missing siblings");
      const snapshot = [
        remoteAccount(present.providerAccountId),
        remoteAccount(legacy.providerAccountId),
      ];
      const lastSyncedAt = new Date("2026-08-12T12:00:00Z");
      await database.db
        .update(financeAccounts)
        .set({
          syncState: "blocked",
          status: "needs_reauth",
          syncError: "Missing account",
          syncErrorCategory: "not_found",
          syncFailureCount: 1,
          syncRecovery: "operator",
          syncErrorCode: "plaid_account_missing_from_item",
          lastSyncedAt,
        })
        .where(eq(financeAccounts.id, legacy.id));
      if (failedSnapshot) {
        const interrupted = service(
          plaid({
            getAccounts: async () => {
              throw new ConnectorError({
                category: "temporary",
                code: "plaid_temporary_failure",
                disposition: "retry",
                message: "temporary",
              });
            },
          }),
        );
        await expect(
          interrupted.syncAccount(present.id, {
            principal: principal(userId),
            requestId: crypto.randomUUID(),
          }),
        ).rejects.toMatchObject({ code: "service_unavailable" });
      }
      const cursors: Array<string | null> = [];
      const provider = service(
        plaid({
          getAccounts: async () => snapshot,
          syncTransactions: async ({ cursor }) => {
            cursors.push(cursor);
            return emptyPage("cursor-" + cursors.length);
          },
        }),
      );
      const sync = () =>
        provider.syncAccount(present.id, {
          principal: principal(userId),
          requestId: crypto.randomUUID(),
        });
      const finances = createFinanceService({ db: database.db, now: () => now });
      const read = async () =>
        (await finances.listOverview(userId)).accounts.find((row) => row.id === legacy.id);
      await sync();
      const blocked = {
        status: "connected",
        synchronization: {
          state: "blocked",
          failureCode: "plaid_account_history_gap",
          message: expect.stringContaining("2026-08-12 through 2026-08-16"),
        },
      };
      expect(await read()).toMatchObject(blocked);
      expect(
        (await finances.listOverview(userId)).accounts.find((row) => row.id === present.id),
      ).toMatchObject({ synchronization: { state: "current" } });
      const gap = () =>
        database.db.query.financeAccountGaps.findFirst({
          where: eq(financeAccountGaps.accountId, legacy.id),
        });
      expect(await gap()).toMatchObject({
        previousCursor: null,
        restoredAt: null,
        lastObservedAt: lastSyncedAt,
      });
      const cover = (fromDate: string, throughDate: string) =>
        database.db.insert(financeTransactionCoverage).values({
          accountId: legacy.id,
          userId,
          currencyCode: "USD",
          recordedAt: now,
          evidenceRef: "checked statement",
          timezone: "UTC",
          fromDate,
          throughDate,
        });
      await cover("2026-08-12", "2026-08-13");
      await cover("2026-08-15", "2026-08-16");
      await sync();
      expect(await read()).toMatchObject(blocked);
      await cover("2026-08-14", "2026-08-14");
      await sync();
      expect(await read()).toMatchObject({ synchronization: { state: "current" } });
      expect(await gap()).toMatchObject({ restoredAt: now });
      await database.db
        .delete(financeTransactionCoverage)
        .where(eq(financeTransactionCoverage.accountId, legacy.id));
      expect(await read()).toMatchObject(blocked);
      await sync();
      expect(await read()).toMatchObject(blocked);
      expect(cursors).toEqual(["already-advanced", "cursor-1", "cursor-2", "cursor-3"]);
    },
  );
  it("blocks a linked account omitted from the complete Item snapshot without refreshing its balance", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 2 });
    const present = accounts[0];
    const missing = accounts[1];
    if (!present?.providerAccountId || !missing) {
      throw new Error("The membership snapshot fixtures were not created.");
    }
    const presentProviderAccountId = present.providerAccountId;
    const staleAt = new Date("2026-08-10T12:00:00.000Z");
    await database.db
      .update(financeAccounts)
      .set({ balance: 99_999, lastSyncedAt: staleAt, syncState: "current" })
      .where(eq(financeAccounts.id, missing.id));

    await expect(
      service(
        plaid({
          getAccounts: async () => [
            remoteAccount(presentProviderAccountId, 81.25),
            remoteAccount(`unlinked-${userId}`, 999),
          ],
          syncTransactions: async () => emptyPage("membership-cursor"),
        }),
      ).syncAccount(present.id, {
        principal: principal(userId),
        requestId: "missing-item-membership",
      }),
    ).resolves.toEqual({ changed: 0 });

    await expect(
      database.db
        .select({
          balance: financeAccounts.balance,
          errorCategory: financeAccounts.syncErrorCategory,
          errorCode: financeAccounts.syncErrorCode,
          lastSyncedAt: financeAccounts.lastSyncedAt,
          nextSyncAt: financeAccounts.nextSyncAt,
          recovery: financeAccounts.syncRecovery,
          state: financeAccounts.syncState,
          status: financeAccounts.status,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, missing.id)),
    ).resolves.toEqual([
      {
        balance: null,
        errorCategory: "not_found",
        errorCode: "plaid_account_missing_from_item",
        lastSyncedAt: staleAt,
        nextSyncAt: null,
        recovery: "operator",
        state: "blocked",
        status: "needs_reauth",
      },
    ]);
    await expect(
      database.db
        .select({
          cursor: financeProviderItems.syncCursor,
          lastSyncedAt: financeProviderItems.lastSyncedAt,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "membership-cursor", lastSyncedAt: now, state: "current" }]);
    await expect(
      database.db
        .select({ balance: financeAccounts.balance, state: financeAccounts.syncState })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, present.id)),
    ).resolves.toEqual([{ balance: 8_125, state: "current" }]);
    // The projected balance is kept as evidence; the omitted account records nothing.
    await expect(
      database.db
        .select({
          accountId: financeBalanceSnapshots.accountId,
          balanceCents: financeBalanceSnapshots.balanceCents,
          currencyCode: financeBalanceSnapshots.currencyCode,
          observedAt: financeBalanceSnapshots.observedAt,
          observedOn: financeBalanceSnapshots.observedOn,
        })
        .from(financeBalanceSnapshots)
        .where(eq(financeBalanceSnapshots.userId, userId)),
    ).resolves.toEqual([
      {
        accountId: present.id,
        balanceCents: 8_125,
        currencyCode: "USD",
        observedAt: now,
        observedOn: "2026-08-16",
      },
    ]);

    const finance = createFinanceService({ db: database.db, now: () => now });
    const overview = await finance.listOverview(userId);
    expect(overview.accounts.find((account) => account.id === missing.id)).toMatchObject({
      balance: null,
      status: "needs_reauth",
      lastSyncedAt: staleAt.toISOString(),
      synchronization: {
        state: "blocked",
        failureCode: "plaid_account_missing_from_item",
        message: expect.stringMatching(
          /stopped sharing .+ closed, or should it be reconnected\?$/u,
        ),
        recovery: "reconnect",
      },
    });
    expect(overview.accounts.find((account) => account.id === present.id)).toMatchObject({
      balance: 81.25,
      status: "connected",
      synchronization: { state: "current" },
    });
    const other = await fixture({ accountCount: 1 });
    expect(
      (await finance.listOverview(other.userId)).accounts.map((account) => account.id),
    ).not.toContain(missing.id);

    await database.db
      .update(financeProviderItems)
      .set({
        syncState: "blocked",
        syncError: "Reconnect this institution.",
        syncErrorCode: "plaid_authorization_failed",
        syncErrorCategory: "authorization",
        syncRecovery: "reconnect",
        syncFailureCount: 1,
        nextSyncAt: null,
      })
      .where(eq(financeProviderItems.id, item.id));
    const blockedOverview = await finance.listOverview(userId);
    for (const account of blockedOverview.accounts) {
      expect(account).toMatchObject({
        status: "needs_reauth",
        synchronization: {
          state: "blocked",
          failureCode: "plaid_authorization_failed",
          recovery: "reconnect",
        },
      });
    }
  });

  it("stops before projection when a linked account loses the mirrored Item lease", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 2 });
    const target = accounts[0];
    if (!target) throw new Error("Mirrored-lease target account was not created.");
    let releaseAccounts!: () => void;
    let signalAccountsStarted!: () => void;
    const accountsStarted = new Promise<void>((resolvePromise) => {
      signalAccountsStarted = resolvePromise;
    });
    const accountsRelease = new Promise<void>((resolvePromise) => {
      releaseAccounts = resolvePromise;
    });
    const syncTransactions = vi.fn(async () => emptyPage("must-not-project"));
    const synchronization = service(
      plaid({
        getAccounts: async () => {
          signalAccountsStarted();
          await accountsRelease;
          return accounts.flatMap((account) =>
            account.providerAccountId ? [remoteAccount(account.providerAccountId)] : [],
          );
        },
        syncTransactions,
      }),
    ).syncAccount(target.id, {
      principal: principal(userId),
      requestId: "mirrored-account-lease-lost",
    });
    void synchronization.catch(() => undefined);
    await accountsStarted;
    await database.db
      .update(financeAccounts)
      .set({ syncClaimExpiresAt: null, syncClaimId: null })
      .where(eq(financeAccounts.id, target.id));
    releaseAccounts();

    await expect(synchronization).rejects.toMatchObject({ code: "conflict" });
    expect(syncTransactions).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({
          claimId: financeProviderItems.syncClaimId,
          cursor: financeProviderItems.syncCursor,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ claimId: expect.any(String), cursor: null }]);
  });

  it("blocks a legacy Item when its resolved remote identity already belongs to another aggregate", async () => {
    const { accounts, item, userId } = await fixture({ itemId: null });
    const resolvedItemId = `resolved-conflict-${userId}`;
    await database.db.insert(financeProviderItems).values({
      encryptedCredentials: encryptJson({ accessToken: "other-token" }, key),
      nextSyncAt: null,
      provider: "plaid",
      providerItemId: resolvedItemId,
      syncState: "stale",
      userId,
    });
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));
    const target = accounts[0];
    if (!target) throw new Error("Conflict target account was not created.");

    await expect(
      service(
        plaid({
          getItem: async () => ({ itemId: resolvedItemId }),
          syncTransactions,
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "legacy-identity-conflict",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(syncTransactions).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({ code: financeProviderItems.syncErrorCode, state: financeProviderItems.syncState })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ code: "finance_provider_item_identity_conflict", state: "blocked" }]);
  });

  it("blocks legacy identity drift detected between provider resolution and the fenced commit", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, itemId: null });
    const target = accounts[0];
    if (!target) throw new Error("Identity drift target was not created.");
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));

    await expect(
      service(
        plaid({
          getAccounts,
          getItem: async () => {
            await database.db
              .update(financeProviderItems)
              .set({ providerItemId: `drifted-${userId}` })
              .where(eq(financeProviderItems.id, item.id));
            return { itemId: `resolved-${userId}` };
          },
          syncTransactions,
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "legacy-identity-drift",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          identity: financeProviderItems.providerItemId,
          recovery: financeProviderItems.syncRecovery,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      {
        code: "finance_provider_item_identity_mismatch",
        identity: `drifted-${userId}`,
        recovery: "operator",
      },
    ]);
  });

  it("settles missing sync configuration safely and rejects unowned direct targets before provider work", async () => {
    const missingProvider = await fixture({ accountCount: 1 });
    const missingProviderTarget = missingProvider.accounts[0];
    if (!missingProviderTarget) throw new Error("Missing-provider target was not created.");
    await expect(
      service().syncAccount(missingProviderTarget.id, {
        principal: principal(missingProvider.userId),
        requestId: "missing-provider",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({ code: financeProviderItems.syncErrorCode })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, missingProvider.item.id)),
    ).resolves.toEqual([{ code: "plaid_configuration_missing" }]);

    const missingEncryption = await fixture({ accountCount: 1 });
    const missingEncryptionTarget = missingEncryption.accounts[0];
    if (!missingEncryptionTarget) throw new Error("Missing-encryption target was not created.");
    await expect(
      service(plaid(), undefined, false).syncAccount(missingEncryptionTarget.id, {
        principal: principal(missingEncryption.userId),
        requestId: "missing-encryption",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({ code: financeProviderItems.syncErrorCode })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, missingEncryption.item.id)),
    ).resolves.toEqual([{ code: "finance_encryption_configuration_missing" }]);

    const providerCalls = vi.fn(async () => emptyPage("must-not-run"));
    const guarded = service(plaid({ syncTransactions: providerCalls }));
    await expect(
      guarded.syncAccount(crypto.randomUUID(), {
        principal: principal(missingProvider.userId),
        requestId: "missing-direct-account",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const [manualAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Manual",
        name: "Manual direct target",
        provider: "manual",
        status: "manual",
        userId: missingProvider.userId,
      })
      .returning();
    if (!manualAccount) throw new Error("Manual direct target was not created.");
    await expect(
      guarded.syncAccount(manualAccount.id, {
        principal: principal(missingProvider.userId),
        requestId: "manual-direct-account",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    const foreign = await fixture({ accountCount: 1 });
    const pointerOwnerId = crypto.randomUUID();
    await database.db.insert(users).values({
      displayName: "Foreign pointer owner",
      email: `foreign-pointer-${pointerOwnerId}@example.com`,
      id: pointerOwnerId,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const [foreignPointer] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Foreign Pointer Bank",
        name: "Foreign Item pointer",
        provider: "plaid",
        providerAccountId: `foreign-pointer-${pointerOwnerId}`,
        providerItemRecordId: foreign.item.id,
        status: "connected",
        userId: pointerOwnerId,
      })
      .returning();
    if (!foreignPointer) throw new Error("Foreign direct pointer was not created.");
    const foreignBefore = (
      await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, foreign.item.id))
    )[0];
    await expect(
      guarded.syncAccount(foreignPointer.id, {
        principal: principal(pointerOwnerId),
        requestId: "foreign-direct-account",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(
      (
        await database.db
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, foreign.item.id))
      )[0],
    ).toEqual(foreignBefore);
    expect(providerCalls).not.toHaveBeenCalled();
  });

  it("atomically checkpoints every page and resumes exactly there after process loss", async () => {
    const { accounts, item, userId } = await fixture();
    const cursors: Array<string | null> = [];
    let calls = 0;
    const firstProvider = plaid({
      getAccounts: async () =>
        accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
      syncTransactions: async ({ cursor }) => {
        cursors.push(cursor);
        calls += 1;
        if (calls === 1) {
          return {
            ...emptyPage("page-one", true),
            added: [
              {
                accountId: accounts[0]?.providerAccountId ?? "missing",
                amount: 12,
                currencyCode: "USD",
                date: "2026-08-15",
                merchantName: "Page one",
                name: "PAGE ONE",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: null,
                transactionId: `page-one-${userId}`,
              },
            ],
          };
        }
        throw new ConnectorError({
          category: "temporary",
          code: "plaid_temporary_failure",
          disposition: "retry",
          message: "temporary",
        });
      },
    });
    const target = accounts[0];
    if (!target) throw new Error("Target account was not created.");
    await expect(
      service(firstProvider).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "process-loss",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({ cursor: financeProviderItems.syncCursor })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "page-one" }]);
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, `page-one-${userId}`)),
    ).resolves.toHaveLength(1);

    await expect(
      service(
        plaid({
          getAccounts: async () =>
            accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
          syncTransactions: async ({ cursor }) => {
            cursors.push(cursor);
            return emptyPage("page-two");
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "process-resume",
      }),
    ).resolves.toEqual({ changed: 0 });
    expect(cursors).toEqual([null, "page-one", "page-one"]);
  });

  it("restarts a multi-page update from its first cursor when Plaid's data changes mid-way", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, cursor: "settled" });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Restart target account was not created.");
    const providerAccountId = target.providerAccountId;
    const purchase = {
      accountId: providerAccountId,
      amount: 12,
      currencyCode: "USD",
      date: "2026-08-15",
      merchantName: "Page one",
      name: "PAGE ONE",
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: null,
      transactionId: `restart-${userId}`,
    };
    const mutated = () =>
      new ConnectorError({
        category: "temporary",
        code: "plaid_sync_mutated_during_pagination",
        disposition: "retry",
        message: "safe pagination mutation",
        status: 400,
      });
    const cursors: Array<string | null> = [];
    const sync = (
      requestId: string,
      page: (cursor: string | null) => ReturnType<typeof emptyPage>,
    ) =>
      service(
        plaid({
          getAccounts: async () => [remoteAccount(providerAccountId)],
          syncTransactions: async ({ cursor }) => {
            cursors.push(cursor);
            return page(cursor);
          },
        }),
      ).syncAccount(target.id, { principal: principal(userId), requestId });
    const stored = async () => {
      const [row] = await database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          cursor: financeProviderItems.syncCursor,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id));
      return row;
    };

    await expect(
      sync("mutated-after-page-one", (cursor) => {
        if (cursor === "settled")
          return { ...emptyPage("page-one", true), added: [purchase] } as never;
        throw mutated();
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(stored()).resolves.toEqual({
      code: "plaid_sync_mutated_during_pagination",
      cursor: "settled",
      recovery: "automatic",
      state: "retrying",
    });

    await expect(
      sync("restarted", (cursor) =>
        cursor === "settled"
          ? ({ ...emptyPage("page-one-again", true), added: [purchase] } as never)
          : emptyPage("settled-again"),
      ),
    ).resolves.toEqual({ changed: 1 });
    await expect(stored()).resolves.toMatchObject({ code: null, cursor: "settled-again" });
    expect(cursors).toEqual(["settled", "page-one", "settled", "page-one-again"]);

    // A pass that died between pages left a checkpoint Plaid no longer continues.
    await database.db
      .update(financeProviderItems)
      .set({ syncCursor: "abandoned-page" })
      .where(eq(financeProviderItems.id, item.id));
    await expect(
      sync("abandoned-checkpoint", () => {
        throw mutated();
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(stored()).resolves.toMatchObject({ cursor: null, recovery: "automatic" });
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.accountId, target.id)),
    ).resolves.toHaveLength(1);
  });

  it("fences a source Item when its account is relinked during a provider page", async () => {
    const { accounts, item: sourceItem, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Relink target account was not created.");
    const context = { principal: principal(userId), requestId: "relink-during-page" };
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    await providerItems.upsertConnection({
      accessToken: "destination-token",
      accounts: [
        {
          accountId: `destination-anchor-${userId}`,
          balanceCurrent: 1,
          currencyCode: "USD",
          name: "Destination anchor",
          officialName: null,
        },
      ],
      context,
      institution: "Destination Bank",
      itemId: `destination-item-${userId}`,
    });
    const [destinationItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.providerItemId, `destination-item-${userId}`));
    if (!destinationItem) throw new Error("Destination Item was not created.");

    let releasePage!: () => void;
    let signalPageStarted!: () => void;
    const pageStarted = new Promise<void>((resolvePromise) => {
      signalPageStarted = resolvePromise;
    });
    const pageRelease = new Promise<void>((resolvePromise) => {
      releasePage = resolvePromise;
    });
    const resolveProjectionLookups = vi.fn(async () => ({ categoryId: null, merchantId: null }));
    const syncService = createFinanceProviderItemSyncService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: plaid({
        syncTransactions: async () => {
          signalPageStarted();
          await pageRelease;
          return {
            ...emptyPage(`moved-page-${userId}`),
            added: [
              {
                accountId: target.providerAccountId ?? "missing",
                amount: 42,
                currencyCode: "USD",
                date: "2026-08-16",
                merchantName: "Moved merchant",
                name: "MOVED MERCHANT",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: {
                  confidenceLevel: "VERY_HIGH",
                  detailed: "FOOD_AND_DRINK_RESTAURANTS",
                  primary: "FOOD_AND_DRINK",
                },
                transactionId: `moved-transaction-${userId}`,
              },
            ],
          };
        },
      }),
      prepareTransaction: async (remote) => ({
        category: remote.personalFinanceCategory?.primary ?? null,
        categoryConfidence: null,
        categorySource: "provider",
        isTransfer: false,
        merchant: remote.merchantName ?? remote.name,
        needsReview: false,
        remote,
      }),
      resolveProjectionLookups,
      resolveScopeAccountId: async () => undefined,
    });

    const oldSync = syncService.syncAccount(target.id, context);
    void oldSync.catch(() => undefined);
    await pageStarted;
    await expect(
      providerItems.upsertConnection({
        accessToken: "destination-token-relinked",
        accounts: [remoteAccount(target.providerAccountId)],
        context: { ...context, requestId: "relink-commit" },
        institution: "Destination Bank",
        itemId: `destination-item-${userId}`,
      }),
    ).resolves.toHaveLength(1);
    releasePage();
    await expect(oldSync).rejects.toMatchObject({ code: "conflict" });

    expect(resolveProjectionLookups).not.toHaveBeenCalled();
    expect(
      await database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, `moved-transaction-${userId}`)),
    ).toEqual([]);
    expect(
      await database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "finance.plaid_page_projected"),
            eq(auditEvents.entityId, sourceItem.id),
          ),
        ),
    ).toEqual([]);
    expect(
      await database.db
        .select({ itemId: financeAccounts.providerItemRecordId })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, target.id)),
    ).toEqual([{ itemId: destinationItem.id }]);
    expect(
      await database.db
        .select({ id: financeProviderItems.id })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, sourceItem.id)),
    ).toEqual([]);
  });

  it("rejects an Item whose linked account has a different provider before provider work", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Provider-integrity target account was not created.");
    const [foreignProviderAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Manual Bank",
        name: "Malformed manual pointer",
        provider: "manual",
        providerAccountId: `manual-pointer-${userId}`,
        providerItemRecordId: item.id,
        status: "manual",
        userId,
      })
      .returning();
    if (!foreignProviderAccount) throw new Error("Malformed provider pointer was not created.");
    const itemBefore = (
      await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id))
    )[0];
    const accountBefore = (
      await database.db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.id, foreignProviderAccount.id))
    )[0];
    const auditsBefore = await database.db.$count(auditEvents);
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));

    await expect(
      service(plaid({ getAccounts, syncTransactions })).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "cross-provider-sync",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
    expect(
      (
        await database.db
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, item.id))
      )[0],
    ).toEqual(itemBefore);
    expect(
      (
        await database.db
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.id, foreignProviderAccount.id))
      )[0],
    ).toEqual(accountBefore);
    expect(await database.db.$count(auditEvents)).toBe(auditsBefore);
  });

  it("rejects an Item with a cross-owner linked account before provider work", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Ownership-integrity target account was not created.");
    const otherUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      displayName: "Foreign sync pointer owner",
      email: `foreign-sync-pointer-${otherUserId}@example.com`,
      id: otherUserId,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const [foreignAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Foreign Bank",
        name: "Cross-owner sync pointer",
        provider: "plaid",
        providerAccountId: `foreign-sync-${otherUserId}`,
        providerItemRecordId: item.id,
        status: "connected",
        userId: otherUserId,
      })
      .returning();
    if (!foreignAccount) throw new Error("Cross-owner sync pointer was not created.");
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));
    const auditsBefore = await database.db.$count(auditEvents);

    await expect(
      service(plaid({ getAccounts, syncTransactions })).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "cross-owner-sync",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
    expect(await database.db.$count(auditEvents)).toBe(auditsBefore);
    expect(
      (
        await database.db
          .select({ itemId: financeAccounts.providerItemRecordId })
          .from(financeAccounts)
          .where(eq(financeAccounts.id, foreignAccount.id))
      )[0]?.itemId,
    ).toBe(item.id);
  });

  it("defers a late legacy sibling until the active Item claim bridge settles", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, cursor: "shared-cursor" });
    const target = accounts[0];
    if (!target) throw new Error("Backfill/sync target account was not created.");
    const legacyGroupingKey = `legacy-active-sync-${userId}`;
    await database.db
      .update(financeProviderItems)
      .set({ legacyGroupingKey })
      .where(eq(financeProviderItems.id, item.id));
    const [lateSibling] = await database.db
      .insert(financeAccounts)
      .values({
        encryptedCredentials: encryptJson({ accessToken: `token-${userId}` }, key),
        institution: "Late Legacy Bank",
        name: "Late equal-cursor sibling",
        provider: "plaid",
        providerAccountId: `late-provider-${userId}`,
        providerItemId: legacyGroupingKey,
        status: "connected",
        syncCursor: "shared-cursor",
        userId,
      })
      .returning();
    if (!lateSibling) throw new Error("Backfill/sync late sibling was not created.");
    let releaseProvider!: () => void;
    let signalProviderStarted!: () => void;
    const providerStarted = new Promise<void>((resolvePromise) => {
      signalProviderStarted = resolvePromise;
    });
    const providerRelease = new Promise<void>((resolvePromise) => {
      releaseProvider = resolvePromise;
    });
    const activeSync = service(
      plaid({
        getAccounts: async () => [remoteAccount(target.providerAccountId ?? "missing")],
        syncTransactions: async ({ cursor }) => {
          expect(cursor).toBe("shared-cursor");
          signalProviderStarted();
          await providerRelease;
          return emptyPage("shared-cursor");
        },
      }),
    ).syncAccount(target.id, {
      principal: principal(userId),
      requestId: "backfill-active-sync",
    });
    void activeSync.catch(() => undefined);
    await providerStarted;

    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    await expect(providerItems.backfillLegacyItems()).resolves.toMatchObject({
      complete: false,
      linked: 0,
    });
    releaseProvider();
    await expect(activeSync).resolves.toEqual({ changed: 0 });
    await expect(providerItems.backfillLegacyItems()).resolves.toMatchObject({
      complete: true,
      linked: 1,
    });

    expect(
      (
        await database.db
          .select({ itemId: financeAccounts.providerItemRecordId })
          .from(financeAccounts)
          .where(eq(financeAccounts.id, lateSibling.id))
      )[0]?.itemId,
    ).toBe(item.id);
    expect(
      (
        await database.db
          .select({
            claimId: financeProviderItems.syncClaimId,
            cursor: financeProviderItems.syncCursor,
            state: financeProviderItems.syncState,
          })
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, item.id))
      )[0],
    ).toEqual({ claimId: null, cursor: "shared-cursor", state: "stale" });
    expect(
      await database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "finance.plaid_page_projected"),
            eq(auditEvents.entityId, item.id),
          ),
        ),
    ).toHaveLength(1);
  });

  it.each(["modified", "removed"] as const)(
    "holds the cursor on a %s historical split until operator repair",
    async (change) => {
      const { accounts, item, userId } = await fixture({ accountCount: 1, cursor: "before" });
      const a = accounts[0];
      if (!a?.providerAccountId) throw new Error("Missing account");
      const db = database.db;
      const parent = crypto.randomUUID();
      const economicEventId = crypto.randomUUID();
      const common = {
        userId,
        accountId: a.id,
        merchant: "Split",
        transactionDate: "2026-08-01",
        currencyCode: "USD",
      };
      const info = provenance(
        {
          userId,
          actorId: userId,
          actorType: "user",
          requestId: parent,
          canMutate: true,
          canSelfApprove: false,
          bypassEnabled: false,
        },
        now,
      );
      await db.transaction(async (tx) => {
        await tx.insert(financeTransactions).values({
          ...common,
          id: parent,
          amount: 900,
          category: "Split",
          categoryRationale: "Replaced by linked split parts.",
          direction: "transfer",
          providerDirection: "expense",
          providerTransactionId: "purchase",
        });
        const categories = await tx
          .insert(financeCategories)
          .values(
            ["Travel", "Meals"].map((name) => ({
              userId,
              group: "other",
              name,
              slug: name.toLowerCase(),
            })),
          )
          .returning();
        const parts = await tx
          .insert(financeTransactions)
          .values(
            categories.map((c) => ({
              ...common,
              amount: 450,
              direction: "expense" as const,
              category: c.name,
              categoryId: c.id,
              categorySource: "user" as const,
              reconciliationStatus: "matched" as const,
            })),
          )
          .returning();
        const splitPartIds = parts.map((part) => part.id);
        await tx
          .insert(financeEconomicEvents)
          .values({ userId, id: economicEventId, kind: "split", stableKey: `split:${parent}` });
        await tx.insert(financeTransactionRelationships).values({
          userId,
          economicEventId,
          relationship: "split",
          transactionIds: [parent, ...splitPartIds],
          provenance: info,
          rationale: "Historical split",
        });
        await tx.insert(financeTransactionRevisions).values({
          userId,
          transactionId: parent,
          version: 2,
          changes: { splitPartIds },
          provenance: info,
        });
      });
      const remote = {
        accountId: a.providerAccountId,
        transactionId: "purchase",
        amount: 15,
        date: common.transactionDate,
        merchantName: common.merchant,
        name: common.merchant,
        pending: false,
        pendingTransactionId: null,
        currencyCode: "USD",
        personalFinanceCategory: null,
      };
      const provider = service(
        plaid({
          getAccounts: async () => [remoteAccount(remote.accountId)],
          syncTransactions: async () => ({
            ...emptyPage("after"),
            modified: change === "modified" ? [remote] : [],
            removed: change === "removed" ? [{ transactionId: remote.transactionId }] : [],
          }),
        }),
      );
      const sync = () =>
        provider.syncAccount(a.id, {
          principal: principal(userId),
          requestId: crypto.randomUUID(),
        });
      const readItem = () =>
        db.query.financeProviderItems.findFirst({ where: eq(financeProviderItems.id, item.id) });
      const rows = () =>
        db.query.financeTransactions.findMany({ where: eq(financeTransactions.accountId, a.id) });
      await expect(sync()).rejects.toMatchObject({ details: { recovery: "operator" } });
      expect(await readItem()).toMatchObject({
        syncState: "blocked",
        syncCursor: "before",
        syncErrorCode: "finance_unrepaired_split",
      });
      expect(await rows()).toHaveLength(3);
      expect(await activeLinks(db, userId, [parent])).toHaveLength(1);
      const preview = await repairFinanceLedger(db, userId);
      expect(preview.converted).toBe(1);
      await repairFinanceLedger(db, userId, { revision: preview.revision });
      await sync();
      expect(await readItem()).toMatchObject({ syncCursor: "after", syncErrorCode: null });
      expect(await rows()).toMatchObject(
        change === "modified" ? [{ id: parent, amount: 1500, needsReview: true }] : [],
      );
    },
  );

  async function matchedBankReceipt() {
    const { accounts, item, userId } = await fixture();
    const [a, b] = accounts;
    if (!a?.providerAccountId || !b?.providerAccountId) throw new Error("Missing accounts");
    const [category] = await database.db
      .insert(financeCategories)
      .values({ userId, name: "Travel", slug: "travel", group: "Other" })
      .returning();
    const [expense, credit] = await database.db
      .insert(financeTransactions)
      .values([
        {
          userId,
          accountId: a.id,
          direction: "expense",
          merchant: "Train",
          providerTransactionId: "source-expense",
          amount: 900,
          transactionDate: "2026-08-12",
          currencyCode: "USD",
        },
        {
          userId,
          accountId: a.id,
          direction: "income",
          merchant: "Receipt",
          amount: 900,
          transactionDate: "2026-08-14",
          currencyCode: "USD",
          providerTransactionId: "credit",
        },
      ])
      .returning();
    if (!expense || !credit || !category) throw new Error("Missing charge");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId,
        transactionId: expense.id,
        categoryId: category.id,
        allocationOrder: 0,
        amount: 900,
        treatment: "reimbursable",
      })
      .returning();
    if (!allocation) throw new Error("Missing allocation");
    const [claim] = await database.db
      .insert(financeReimbursements)
      .values({
        userId,
        allocationId: allocation.id,
        expectedAmount: 900,
        receivedAmount: 900,
        status: "received",
        rationale: "Ticket",
      })
      .returning();
    if (!claim) throw new Error("Missing claim");
    await database.db.insert(financeReimbursementMatches).values({
      userId,
      reimbursementId: claim.id,
      amount: 900,
      creditTransactionId: credit.id,
      rationale: "Repaid",
    });
    return { a, b, userId, item, credit, expense, claim, allocation };
  }
  it.each(["amount", "pending", "currency", "direction", "expense"] as const)(
    "releases a reimbursement once when the bank corrects its %s",
    async (change) => {
      const { a, b, userId, credit, expense, claim, allocation } = await matchedBankReceipt();
      if (!a.providerAccountId || !b.providerAccountId) throw new Error("Missing accounts");
      const snapshots = [remoteAccount(a.providerAccountId), remoteAccount(b.providerAccountId)];
      const corrected = change === "expense" ? expense : credit;
      const row = {
        accountId: a.providerAccountId,
        amount: change === "expense" || change === "direction" ? 9 : change === "amount" ? -1 : -9,
        currencyCode: change === "currency" ? "EUR" : "USD",
        date: corrected.transactionDate,
        merchantName: corrected.merchant,
        name: corrected.merchant,
        pending: change === "pending",
        pendingTransactionId: null,
        personalFinanceCategory: null,
        transactionId: change === "expense" ? "source-expense" : "credit",
      };
      if (change === "expense") row.amount = 2;
      for (const step of [1, 2]) {
        const provider = service(
          plaid({
            getAccounts: async () => snapshots,
            syncTransactions: async () => ({ ...emptyPage(`page-${step}`), modified: [row] }),
          }),
          undefined,
          true,
          false,
        );
        await provider.syncAccount(a.id, {
          principal: principal(userId),
          requestId: `correct-${step}`,
        });
      }
      const db = database.db;
      expect(
        await db.query.financeTransactions.findFirst({
          where: eq(financeTransactions.id, corrected.id),
        }),
      ).toMatchObject({
        amount: Math.abs(row.amount) * 100,
        providerTransactionId: row.transactionId,
        needsReview: true,
      });
      expect(
        await db.query.financeReimbursements.findFirst({
          where: eq(financeReimbursements.id, claim.id),
        }),
      ).toMatchObject({
        receivedAmount: 0,
        status: change === "expense" ? "needs_input" : "expected",
        revision: 2,
      });
      expect(
        await db.query.financeTransactionAllocations.findFirst({
          where: eq(financeTransactionAllocations.id, allocation.id),
        }),
      ).toMatchObject({ state: change === "expense" ? "invalidated" : "active" });
      expect(
        await db.query.financeReimbursementMatches.findMany({
          where: eq(financeReimbursementMatches.userId, userId),
        }),
      ).toEqual([]);
      expect(
        await db.query.financeReviewCases.findMany({
          where: eq(financeReviewCases.transactionId, corrected.id),
        }),
      ).toMatchObject([{ status: "open", reason: "amount_changed" }]);
      expect(
        await db.query.attentionItems.findMany({ where: eq(attentionItems.userId, userId) }),
      ).toHaveLength(1);
      expect(
        await db.query.auditEvents.findMany({ where: eq(auditEvents.entityId, claim.id) }),
      ).toMatchObject([
        {
          action: "finance.reimbursement_bank_correction",
          before: { receipts: [{ amount: 900 }] },
        },
      ]);
    },
  );

  it("retires the refund when a modified credit exceeds the purchase, retaining both original IDs", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const a = accounts[0];
    if (!a?.providerAccountId) throw new Error("Missing account");
    const shared = {
      userId,
      accountId: a.id,
      merchant: "Vendor",
      transactionDate: "2026-08-13",
      currencyCode: "USD",
      amount: 900,
    };
    const [expense, credit] = await database.db
      .insert(financeTransactions)
      .values([
        { ...shared, direction: "expense", providerTransactionId: "purchase" },
        { ...shared, direction: "income", providerTransactionId: "refund" },
      ])
      .returning();
    if (!expense || !credit) throw new Error("Missing activity");
    const expectedEdits = await reviewedLegs(database.db, userId, [expense.id, credit.id]);
    const event = await database.db.transaction((tx) =>
      linkLedgerTransactions(
        tx,
        {
          userId,
          actorId: userId,
          actorType: "user",
          requestId: crypto.randomUUID(),
          canMutate: true,
          canSelfApprove: false,
          bypassEnabled: false,
        },
        {
          transactionIds: [expense.id, credit.id],
          relationship: "refund",
          rationale: "Item returned",
        },
        now,
        { source: "reviewed", expectedEdits },
      ),
    );
    const snapshots = [remoteAccount(a.providerAccountId)];
    const row = {
      accountId: a.providerAccountId,
      amount: -30,
      currencyCode: "USD",
      date: shared.transactionDate,
      merchantName: "Vendor",
      name: "Vendor",
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: null,
      transactionId: "refund",
    };
    for (const step of [1, 2]) {
      await service(
        plaid({
          getAccounts: async () => snapshots,
          syncTransactions: async () => ({ ...emptyPage(`refund-${step}`), modified: [row] }),
        }),
      ).syncAccount(a.id, { principal: principal(userId), requestId: `refund-${step}` });
    }
    expect(await activeLinks(database.db, userId, [expense.id, credit.id])).toEqual([]);
    expect(
      await database.db.query.financeTransactions.findFirst({
        where: eq(financeTransactions.id, expense.id),
      }),
    ).toMatchObject({ needsReview: true, reconciliationStatus: "not_applicable" });
    expect(
      await database.db.query.financeTransactions.findFirst({
        where: eq(financeTransactions.id, credit.id),
      }),
    ).toMatchObject({ amount: 3000, needsReview: true, reconciliationStatus: "not_applicable" });
    expect(
      await database.db.query.auditEvents.findMany({
        where: eq(auditEvents.entityId, event.economicEventId),
      }),
    ).toMatchObject([
      {
        action: "finance.relationship_retired",
        after: { reason: "provider_corrected", corrected: [credit.id] },
      },
    ]);
  });
  it.each(["expense_first", "credit_first", "same_page"] as const)(
    "releases each receipt once when both sides disappear (%s)",
    async (order) => {
      const { a, b, userId, claim } = await matchedBankReceipt();
      if (!a.providerAccountId || !b.providerAccountId) throw new Error("Missing accounts");
      const accounts = [remoteAccount(a.providerAccountId), remoteAccount(b.providerAccountId)];
      const expense = { transactionId: "source-expense" },
        credit = { transactionId: "credit" };
      const pages =
        order === "same_page"
          ? [[expense, credit]]
          : order === "expense_first"
            ? [[expense], [credit]]
            : [[credit], [expense]];
      for (const [index, removed] of pages.entries()) {
        for (const retry of [1, 2]) {
          await service(
            plaid({
              getAccounts: async () => accounts,
              syncTransactions: async () => ({
                ...emptyPage(`removed-${index}-${retry}`),
                removed,
              }),
            }),
          ).syncAccount(a.id, { principal: principal(userId), requestId: crypto.randomUUID() });
          expect(
            await database.db.query.financeReimbursementMatches.findMany({
              where: eq(financeReimbursementMatches.userId, userId),
            }),
          ).toEqual([]);
        }
      }
      expect(
        await database.db.query.financeReimbursements.findFirst({
          where: eq(financeReimbursements.id, claim.id),
        }),
      ).toMatchObject({
        receivedAmount: 0,
        status: "needs_input",
        revision: order === "credit_first" ? 3 : 2,
      });
      const changes = await database.db.query.auditEvents.findMany({
        where: eq(auditEvents.entityId, claim.id),
      });
      expect(changes.filter((row) => row.before?.receivedAmount === 900)).toMatchObject([
        { action: "finance.reimbursement_bank_removal", before: { receipts: [{ amount: 900 }] } },
      ]);
    },
  );

  it("retires a matched bank credit once while importing a sibling purchase and preserving its evidence", async () => {
    const { a, b, userId, item, credit, claim } = await matchedBankReceipt();
    if (!a.providerAccountId || !b.providerAccountId) throw new Error("Missing accounts");
    const snapshots = [remoteAccount(a.providerAccountId), remoteAccount(b.providerAccountId)];
    const purchase = {
      accountId: b.providerAccountId,
      amount: 5,
      currencyCode: "USD",
      date: "2026-08-16",
      merchantName: "Coffee",
      name: "coffee",
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: null,
      transactionId: "coffee",
    };
    for (const step of [1, 2])
      await service(
        plaid({
          getAccounts: async () => snapshots,
          syncTransactions: async () => ({
            ...emptyPage("page-" + step),
            removed: [{ transactionId: "credit" }],
            added: [purchase],
          }),
        }),
      ).syncAccount(a.id, { principal: principal(userId), requestId: "remove-" + step });
    expect(
      await database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.id, claim.id)),
    ).toMatchObject([{ receivedAmount: 0, status: "expected", revision: 2 }]);
    expect(
      await database.db
        .select()
        .from(financeReimbursementMatches)
        .where(eq(financeReimbursementMatches.userId, userId)),
    ).toHaveLength(0);
    expect(
      await database.db.select().from(attentionItems).where(eq(attentionItems.userId, userId)),
    ).toHaveLength(1);
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, userId)),
    ).toHaveLength(2);
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, credit.id)),
    ).toHaveLength(0);
    expect(
      (
        await database.pool.query("select provider_removal from finance_transactions where id=$1", [
          credit.id,
        ])
      ).rows,
    ).toMatchObject([
      { provider_removal: { providerTransactionId: "credit", receipts: [{ amount_cents: 900 }] } },
    ]);
    expect(
      await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).toMatchObject([{ syncCursor: "page-2" }]);
  });

  it("durably carries a pending removal across process loss before successful settlement", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Pending-removal target account was not created.");
    const pendingProviderId = `pending-removed-${userId}`;
    await database.db.insert(financeTransactions).values({
      accountId: target.id,
      amount: 1_500,
      direction: "expense",
      merchant: "Pending removal",
      pending: true,
      providerTransactionId: pendingProviderId,
      transactionDate: "2026-08-15",
      userId,
    });
    let calls = 0;
    await expect(
      service(
        plaid({
          getAccounts: async () =>
            accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
          syncTransactions: async ({ cursor }) => {
            calls += 1;
            if (calls === 1) {
              expect(cursor).toBeNull();
              return {
                ...emptyPage("pending-removal-page", true),
                removed: [{ transactionId: pendingProviderId }],
              };
            }
            expect(cursor).toBe("pending-removal-page");
            await revokeClaimBridge(item.id);
            throw new Error("simulated process loss after deferred removal");
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "pending-removal-loss",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ cursor: financeProviderItems.syncCursor })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: "pending-removal-page" }]);

    await expect(
      service(
        plaid({
          getAccounts: async () =>
            accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
          syncTransactions: async ({ cursor }) => {
            expect(cursor).toBe("pending-removal-page");
            return emptyPage("pending-removal-finished");
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "pending-removal-resume",
      }),
    ).resolves.toEqual({ changed: 1 });
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, pendingProviderId)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ state: financeProviderItems.syncState })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ state: "current" }]);
  });

  it("rejects a provider-added pending self-reference before it can be mistaken for a tombstone", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Self-referential pending target was not created.");
    const providerTransactionId = `self-referential-${userId}`;

    await expect(
      service(
        plaid({
          getAccounts: async () => [remoteAccount(target.providerAccountId ?? "missing")],
          syncTransactions: async () => ({
            ...emptyPage("must-not-commit"),
            added: [
              {
                accountId: target.providerAccountId ?? "missing",
                amount: 15,
                currencyCode: "USD",
                date: "2026-08-16",
                merchantName: "Malformed pending",
                name: "MALFORMED PENDING",
                pending: true,
                pendingTransactionId: providerTransactionId,
                personalFinanceCategory: null,
                transactionId: providerTransactionId,
              },
            ],
          }),
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "self-referential-pending",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, providerTransactionId)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ cursor: financeProviderItems.syncCursor })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ cursor: null }]);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, item.id),
            eq(auditEvents.action, "finance.plaid_page_projected"),
          ),
        ),
    ).resolves.toEqual([]);
  });

  it("preserves user and agent decisions while reviewing only provider sign reversals", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target?.providerAccountId)
      throw new Error("Protected transaction target was not created.");
    const providerAccountId = target.providerAccountId;
    const userTransactionId = `protected-user-${userId}`;
    const agentTransactionId = `protected-agent-${userId}`;
    const [userTransaction, agentTransaction] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: target.id,
          amount: 1_000,
          category: "USER_PROTECTED",
          categoryConfidence: 10_000,
          categoryDecidedAt: now,
          categoryRationale: "User-confirmed category.",
          categorySource: "user",
          direction: "income",
          merchant: "Protected user merchant",
          needsReview: false,
          pending: false,
          providerDirection: null,
          providerTransactionId: userTransactionId,
          reconciliationStatus: "not_applicable",
          transactionDate: "2026-08-14",
          userId,
        },
        {
          accountId: target.id,
          amount: 2_000,
          category: "AGENT_PROTECTED",
          categoryConfidence: 9_500,
          categoryDecidedAt: now,
          categoryRationale: "Agent-confirmed transfer.",
          categorySource: "agent",
          direction: "transfer",
          merchant: "Protected agent merchant",
          needsReview: false,
          pending: false,
          providerDirection: "expense",
          providerTransactionId: agentTransactionId,
          reconciliationStatus: "matched",
          transactionDate: "2026-08-14",
          userId,
        },
      ])
      .returning();
    if (!userTransaction || !agentTransaction) {
      throw new Error("Protected transactions were not created.");
    }
    const [existingReview] = await database.db
      .insert(financeReviewCases)
      .values({
        rationale: "Original review rationale.",
        reason: "low_confidence",
        status: "open",
        transactionId: userTransaction.id,
        userId,
      })
      .returning();
    if (!existingReview) throw new Error("Protected transaction review was not created.");

    await expect(
      service(
        plaid({
          getAccounts: async () => [remoteAccount(providerAccountId)],
          syncTransactions: async () => ({
            ...emptyPage("protected-finished"),
            modified: [
              {
                accountId: providerAccountId,
                amount: -11,
                currencyCode: "USD",
                date: "2026-08-16",
                merchantName: "Shared provider merchant",
                name: "PROVIDER USER RENAME",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: {
                  confidenceLevel: "HIGH",
                  detailed: "PROVIDER_USER_DETAIL",
                  primary: "PROVIDER_USER",
                },
                transactionId: userTransactionId,
              },
              {
                accountId: providerAccountId,
                amount: -22,
                currencyCode: "USD",
                date: "2026-08-16",
                merchantName: "Shared provider merchant",
                name: "PROVIDER AGENT RENAME",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: {
                  confidenceLevel: "HIGH",
                  detailed: "PROVIDER_AGENT_DETAIL",
                  primary: "PROVIDER_AGENT",
                },
                transactionId: agentTransactionId,
              },
            ],
          }),
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "protected-sign-reversals",
      }),
    ).resolves.toEqual({ changed: 2 });
    await expect(
      database.db
        .select({
          category: financeTransactions.category,
          categorySource: financeTransactions.categorySource,
          direction: financeTransactions.direction,
          needsReview: financeTransactions.needsReview,
          providerDirection: financeTransactions.providerDirection,
          reconciliationStatus: financeTransactions.reconciliationStatus,
        })
        .from(financeTransactions)
        .where(inArray(financeTransactions.id, [userTransaction.id, agentTransaction.id]))
        .orderBy(financeTransactions.category),
    ).resolves.toEqual([
      {
        category: "AGENT_PROTECTED",
        categorySource: "agent",
        direction: "transfer",
        needsReview: true,
        providerDirection: "income",
        reconciliationStatus: "matched",
      },
      {
        category: "USER_PROTECTED",
        categorySource: "user",
        direction: "income",
        needsReview: false,
        providerDirection: "income",
        reconciliationStatus: "not_applicable",
      },
    ]);
    const reviews = await database.db
      .select({
        id: financeReviewCases.id,
        reason: financeReviewCases.reason,
        transactionId: financeReviewCases.transactionId,
      })
      .from(financeReviewCases)
      .where(inArray(financeReviewCases.transactionId, [userTransaction.id, agentTransaction.id]));
    expect(reviews).toHaveLength(2);
    expect(reviews).toEqual(
      expect.arrayContaining([
        {
          id: expect.any(String),
          reason: "refund_or_reversal",
          transactionId: agentTransaction.id,
        },
        {
          id: existingReview.id,
          reason: "low_confidence",
          transactionId: userTransaction.id,
        },
      ]),
    );
  });

  it("asks about a synced card charge that doesn't fit the card's purpose without re-sorting it", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const card = accounts[0];
    if (!card?.providerAccountId) throw new Error("Card fixture was not created.");
    const providerAccountId = card.providerAccountId;
    const [travel, dining] = await database.db
      .insert(financeCategories)
      .values([
        { group: "Spending", name: "Travel", slug: "travel", userId },
        { group: "Spending", name: "Dining", slug: "dining", userId },
      ])
      .returning();
    if (!travel || !dining) throw new Error("Category fixtures were not created.");
    await database.db
      .update(financeAccounts)
      .set({ purposeCategoryId: travel.id })
      .where(eq(financeAccounts.id, card.id));
    const charge = (transactionId: string, pending: boolean) => ({
      accountId: providerAccountId,
      amount: 42,
      currencyCode: "USD",
      date: "2026-08-15",
      merchantName: "Corner Bistro",
      name: "CORNER BISTRO",
      pending,
      pendingTransactionId: null,
      personalFinanceCategory: {
        confidenceLevel: "HIGH" as const,
        detailed: "FOOD_AND_DRINK_RESTAURANT",
        primary: "FOOD_AND_DRINK",
      },
      transactionId,
    });
    const sync = createFinanceProviderItemSyncService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: plaid({
        getAccounts: async () => [
          { ...remoteAccount(providerAccountId), subtype: "credit card", type: "credit" },
        ],
        syncTransactions: async () => ({
          ...emptyPage("card-purpose-finished"),
          added: [charge(`posted-${userId}`, false), charge(`pending-${userId}`, true)],
        }),
      }),
      prepareTransaction: async (remote) => ({
        category: "Dining",
        categoryConfidence: null,
        categorySource: "provider" as const,
        isTransfer: false,
        merchant: remote.merchantName ?? remote.name,
        needsReview: false,
        remote,
      }),
      resolveProjectionLookups: async () => ({ categoryId: dining.id, merchantId: null }),
      resolveScopeAccountId: async (_userId, scope) =>
        scope.type === "target" && scope.entityType === "finance_account" ? scope.id : undefined,
    });
    await expect(
      sync.syncAccount(card.id, { principal: principal(userId), requestId: "card-purpose" }),
    ).resolves.toEqual({ changed: 2 });
    const saved = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, card.id));
    expect(saved.map((row) => row.categoryId)).toEqual([dining.id, dining.id]);
    const reviews = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, userId));
    expect(reviews).toEqual([
      expect.objectContaining({
        rationale: `Charged to Account ${providerAccountId}, which is for Travel, but sorted as Dining.`,
        reason: "card_purpose_mismatch",
        status: "open",
        transactionId: saved.find((row) => !row.pending)?.id,
      }),
    ]);
  });

  it("clears an invalid Item cursor for one controlled replay", async () => {
    const { accounts, item, userId } = await fixture({ cursor: "opaque-cursor" });
    const target = accounts[0];
    if (!target) throw new Error("Target account was not created.");
    await expect(
      service(
        plaid({
          syncTransactions: async () => {
            throw new ConnectorError({
              category: "rejected",
              code: "plaid_invalid_cursor",
              disposition: "operator",
              message: "raw provider cursor canary",
            });
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          cursor: financeProviderItems.syncCursor,
          error: financeProviderItems.syncError,
          nextSyncAt: financeProviderItems.nextSyncAt,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      {
        code: "plaid_invalid_cursor_replay_in_progress",
        cursor: null,
        error: "Plaid transaction history is being replayed from a safe checkpoint.",
        nextSyncAt: now,
        recovery: "automatic",
        state: "retrying",
      },
    ]);

    await expect(
      service(
        plaid({
          syncTransactions: async () => {
            throw new ConnectorError({
              category: "rejected",
              code: "plaid_invalid_cursor",
              disposition: "retry",
              message: "raw provider cursor canary",
            });
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor-replay",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      { code: "plaid_invalid_cursor_replay_failed", recovery: "operator", state: "blocked" },
    ]);
  });

  it("keeps invalid-cursor replay state across page checkpoints and terminates a repeated failure", async () => {
    const { accounts, item, userId } = await fixture({ cursor: "invalid-before-replay" });
    const target = accounts[0];
    if (!target) throw new Error("Invalid-cursor target account was not created.");
    const invalidCursor = () =>
      new ConnectorError({
        category: "rejected",
        code: "plaid_invalid_cursor",
        disposition: "retry",
        message: "safe invalid cursor",
      });
    await expect(
      service(
        plaid({
          syncTransactions: async () => {
            throw invalidCursor();
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor-start-replay",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });

    let calls = 0;
    await expect(
      service(
        plaid({
          syncTransactions: async ({ cursor }) => {
            calls += 1;
            if (calls === 1) {
              expect(cursor).toBeNull();
              return emptyPage("replay-page-one", true);
            }
            expect(cursor).toBe("replay-page-one");
            throw invalidCursor();
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor-repeat-after-page",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          cursor: financeProviderItems.syncCursor,
          nextSyncAt: financeProviderItems.nextSyncAt,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      {
        code: "plaid_invalid_cursor_replay_failed",
        cursor: "replay-page-one",
        nextSyncAt: null,
        recovery: "operator",
        state: "blocked",
      },
    ]);
    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: now })
      .where(eq(financeProviderItems.id, item.id));
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-restart"));
    const blockedService = service(plaid({ getAccounts, syncTransactions }));
    await expect(
      blockedService.syncDueItemsForUser(userId, { type: "all_outstanding" }),
    ).resolves.toEqual({
      attempted: 0,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 0,
    });
    await expect(
      blockedService.syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor-terminal-direct-attempt",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
  });

  it.each([
    ["ENOTFOUND", "dns"],
    ["CERT_HAS_EXPIRED", "tls"],
    ["ECONNRESET", "socket"],
  ])("logs sanitized %s from the real Plaid connector", async (code, transportPhase) => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Transport target was not created.");
    const logs: RequestLog[] = [];
    const provider = createPlaidConnector({
      clientId: "PRIVATE_CANARY",
      secret: "PRIVATE_CANARY",
      environment: "sandbox",
      fetch: async () => {
        throw new TypeError("PRIVATE_CANARY", {
          cause: Object.assign(new Error("PRIVATE_CANARY"), { code, hostname: "PRIVATE_CANARY" }),
        });
      },
    });
    await expect(
      service(provider, (entry) => logs.push(entry)).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "transport-diagnostics",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(logs).toEqual([
      expect.objectContaining({
        event: "connector_sync_failed",
        code: "plaid_transport_failure",
        transportCode: code,
        transportPhase,
      }),
    ]);
    expect(JSON.stringify(logs)).not.toContain("PRIVATE_CANARY");
  });

  it("preserves an in-progress replay marker across an automatic transport failure and logs safely", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Replay-marker target was not created.");
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: now,
        syncError: "Plaid transaction history is being replayed from a safe checkpoint.",
        syncErrorCategory: "rejected",
        syncErrorCode: "plaid_invalid_cursor_replay_in_progress",
        syncFailureCount: 1,
        syncRecovery: "automatic",
        syncState: "retrying",
      })
      .where(eq(financeProviderItems.id, item.id));
    const logs: RequestLog[] = [];

    await expect(
      service(
        plaid({
          syncTransactions: async () => {
            throw new ConnectorError({
              category: "temporary",
              code: "plaid_transport_failure",
              disposition: "retry",
              message: "raw replay transport canary",
            });
          },
        }),
        (entry) => logs.push(entry),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "replay-marker-transport-failure",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          code: financeProviderItems.syncErrorCode,
          failureCount: financeProviderItems.syncFailureCount,
          message: financeProviderItems.syncError,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      {
        code: "plaid_invalid_cursor_replay_in_progress",
        failureCount: 2,
        message: "Plaid transaction history is being replayed from a safe checkpoint.",
        recovery: "automatic",
        state: "retrying",
      },
    ]);
    expect(logs).toEqual([
      expect.objectContaining({
        code: "plaid_transport_failure",
        event: "connector_sync_failed",
        status: 503,
      }),
    ]);
    expect(JSON.stringify(logs)).not.toContain("raw replay transport canary");
  });

  it("retries an ordinary operator-owned failure after its configuration is repaired and due", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Operator retry target account was not created.");
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: now,
        syncError: "Plaid configuration requires repair.",
        syncErrorCategory: "configuration",
        syncErrorCode: "plaid_configuration_invalid",
        syncFailureCount: 2,
        syncRecovery: "operator",
        syncState: "blocked",
      })
      .where(eq(financeProviderItems.id, item.id));

    await expect(
      service(plaid()).syncDueItemsForUser(userId, { type: "all_outstanding" }),
    ).resolves.toEqual({
      attempted: 1,
      failed: 0,
      recovered: 1,
      skipped: 0,
      succeeded: 1,
    });
    await expect(
      database.db
        .select({
          nextSyncAt: financeProviderItems.nextSyncAt,
          syncErrorCode: financeProviderItems.syncErrorCode,
          syncFailureCount: financeProviderItems.syncFailureCount,
          syncState: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      {
        nextSyncAt: new Date(now.getTime() + 6 * 60 * 60_000),
        syncErrorCode: null,
        syncFailureCount: 0,
        syncState: "current",
      },
    ]);
  });

  it("skips missing provider account identities while logging a durable retry recovery", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    const identityMissing = accounts[1];
    if (!target || !identityMissing) throw new Error("Missing-identity siblings were not created.");
    await database.db
      .update(financeAccounts)
      .set({ name: "Must remain unchanged", providerAccountId: null })
      .where(eq(financeAccounts.id, identityMissing.id));
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: now,
        syncError: "Temporary provider failure.",
        syncErrorCategory: "temporary",
        syncErrorCode: "plaid_transport_failure",
        syncFailureCount: 2,
        syncRecovery: "automatic",
        syncState: "retrying",
      })
      .where(eq(financeProviderItems.id, item.id));
    const logs: RequestLog[] = [];

    await expect(
      service(
        plaid({
          getAccounts: async () => [
            {
              accountId: target.providerAccountId ?? "missing",
              balanceCurrent: 88.5,
              currencyCode: "USD",
              name: "Recovered target",
              officialName: null,
            },
          ],
          syncTransactions: async () => emptyPage("recovered-cursor"),
        }),
        (entry) => logs.push(entry),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "missing-provider-account-identity",
      }),
    ).resolves.toEqual({ changed: 0 });
    await expect(
      database.db
        .select({
          name: financeAccounts.name,
          providerAccountId: financeAccounts.providerAccountId,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, identityMissing.id)),
    ).resolves.toEqual([{ name: "Must remain unchanged", providerAccountId: null }]);
    expect(logs.map((entry) => entry.event)).toEqual([
      "connector_sync_completed",
      "connector_sync_recovered",
    ]);
    expect(logs[1]).toMatchObject({ failureCount: 2, provider: "plaid", status: 200 });
    await expect(
      database.db
        .select({ action: auditEvents.action, after: auditEvents.after })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, item.id),
            eq(auditEvents.action, "finance.plaid_accounts_projected"),
          ),
        ),
    ).resolves.toEqual([
      { action: "finance.plaid_accounts_projected", after: { missing: 1, projected: 1 } },
    ]);
  });

  it("classifies retryable operator contention as conflict while the winning runtime recovers", async () => {
    const { accounts, item, userId } = await fixture();
    const firstAccount = accounts[0];
    const secondAccount = accounts[1];
    if (!firstAccount || !secondAccount) {
      throw new Error("Operator contention sibling accounts were not created.");
    }
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: now,
        syncError: "Plaid configuration requires repair.",
        syncErrorCategory: "configuration",
        syncErrorCode: "plaid_configuration_invalid",
        syncFailureCount: 2,
        syncRecovery: "operator",
        syncState: "blocked",
      })
      .where(eq(financeProviderItems.id, item.id));
    let releaseWinner!: () => void;
    const winnerRelease = new Promise<void>((resolvePromise) => {
      releaseWinner = resolvePromise;
    });
    let markWinnerStarted!: () => void;
    const winnerStarted = new Promise<void>((resolvePromise) => {
      markWinnerStarted = resolvePromise;
    });
    const winnerProvider = plaid({
      syncTransactions: async () => {
        markWinnerStarted();
        await winnerRelease;
        return emptyPage("operator-recovered");
      },
    });
    const losingGetAccounts = vi.fn(async () => []);
    const losingSyncTransactions = vi.fn(async () => emptyPage("must-not-run"));
    const winner = service(winnerProvider);
    const loser = service(
      plaid({ getAccounts: losingGetAccounts, syncTransactions: losingSyncTransactions }),
    );
    const winningSync = winner.syncAccount(firstAccount.id, {
      principal: principal(userId),
      requestId: "operator-contention-winner",
    });
    await winnerStarted;

    await expect(
      loser.syncAccount(secondAccount.id, {
        principal: principal(userId),
        requestId: "operator-contention-loser",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(loser.syncDueItemsForUser(userId, { type: "all_outstanding" })).resolves.toEqual({
      attempted: 1,
      failed: 0,
      recovered: 0,
      skipped: 1,
      succeeded: 0,
    });
    expect(losingGetAccounts).not.toHaveBeenCalled();
    expect(losingSyncTransactions).not.toHaveBeenCalled();

    releaseWinner();
    await expect(winningSync).resolves.toEqual({ changed: 0 });
    await expect(
      database.db
        .select({
          syncErrorCode: financeProviderItems.syncErrorCode,
          syncFailureCount: financeProviderItems.syncFailureCount,
          syncState: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ syncErrorCode: null, syncFailureCount: 0, syncState: "current" }]);
  });

  it("never automatically or directly claims a reconnect Item even with a stale due timestamp", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Reconnect target account was not created.");
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: now,
        syncError: "Reconnect Plaid to continue.",
        syncErrorCategory: "authorization",
        syncErrorCode: "plaid_authorization_failed",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncState: "blocked",
      })
      .where(eq(financeProviderItems.id, item.id));
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));
    const reconnectService = service(plaid({ getAccounts, syncTransactions }));

    await expect(
      reconnectService.syncDueItemsForUser(userId, { type: "all_outstanding" }),
    ).resolves.toEqual({
      attempted: 0,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 0,
    });
    await expect(
      reconnectService.syncAccount(target.id, {
        principal: principal(userId),
        requestId: "reconnect-direct-attempt",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
  });

  it("returns stored repair guidance for terminal reconnect and operator Items", async () => {
    for (const recovery of ["reconnect", "operator"] as const) {
      const { accounts, item, userId } = await fixture({ accountCount: 1 });
      const target = accounts[0];
      if (!target) throw new Error("Terminal target account was not created.");
      await database.db
        .update(financeProviderItems)
        .set({
          nextSyncAt: null,
          syncError: "Stored repair guidance.",
          syncErrorCategory: recovery === "reconnect" ? "authorization" : "configuration",
          syncErrorCode:
            recovery === "reconnect" ? "plaid_authorization_failed" : "plaid_configuration_missing",
          syncFailureCount: 1,
          syncRecovery: recovery,
          syncState: "blocked",
        })
        .where(eq(financeProviderItems.id, item.id));

      await expect(
        service(plaid()).syncAccount(target.id, {
          principal: principal(userId),
          requestId: `terminal-without-message-${recovery}`,
        }),
      ).rejects.toMatchObject({
        code: "service_unavailable",
        message: "Stored repair guidance.",
      });
    }
  });

  it("persists a failed maintenance heartbeat as an automatic connector failure", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Maintenance heartbeat target was not created.");
    const getAccounts = vi.fn(async () => []);
    const syncTransactions = vi.fn(async () => emptyPage("must-not-run"));

    await expect(
      service(plaid({ getAccounts, syncTransactions })).syncAccount(
        target.id,
        { principal: principal(userId), requestId: "maintenance-heartbeat-failure" },
        async () => {
          throw new Error("maintenance lease expired");
        },
      ),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(getAccounts).not.toHaveBeenCalled();
    expect(syncTransactions).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({
          claimId: financeProviderItems.syncClaimId,
          errorCode: financeProviderItems.syncErrorCode,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ claimId: null, errorCode: "connector_unknown_failure" }]);
  });

  it("normalizes invalid currency evidence instead of stalling an Item", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Currency target was not created.");
    const providerAccountId = target.providerAccountId;

    await expect(
      service(
        plaid({
          getAccounts: async () => [{ ...remoteAccount(providerAccountId), currencyCode: "usd" }],
          syncTransactions: async () => ({
            ...emptyPage("currency-normalized"),
            added: [
              {
                accountId: providerAccountId,
                amount: 12,
                currencyCode: "US Dollars",
                date: "2026-08-16",
                merchantName: "Currency merchant",
                name: "CURRENCY MERCHANT",
                pending: false,
                pendingTransactionId: null,
                personalFinanceCategory: null,
                transactionId: `currency-${userId}`,
              },
            ],
          }),
        }),
      ).syncAccount(target.id, { principal: principal(userId), requestId: "currency-normalized" }),
    ).resolves.toEqual({ changed: 1 });
    await expect(
      database.db
        .select({
          accountCurrency: financeAccounts.currencyCode,
          transactionCurrency: financeTransactions.currencyCode,
        })
        .from(financeAccounts)
        .innerJoin(financeTransactions, eq(financeTransactions.accountId, financeAccounts.id))
        .where(eq(financeAccounts.id, target.id)),
    ).resolves.toEqual([{ accountCurrency: null, transactionCurrency: null }]);
  });

  it("settles a non-advancing Plaid cursor as a visible provider failure", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, cursor: "stalled-cursor" });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Cursor target was not created.");
    const providerAccountId = target.providerAccountId;

    await expect(
      service(
        plaid({
          getAccounts: async () => [remoteAccount(providerAccountId)],
          syncTransactions: async () => emptyPage("stalled-cursor", true),
        }),
      ).syncAccount(target.id, { principal: principal(userId), requestId: "cursor-stalled" }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          errorCode: financeProviderItems.syncErrorCode,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ errorCode: "plaid_sync_cursor_not_advancing", state: "blocked" }]);
  });

  it("uses one Item claim across sibling runtimes and fences page and final writes after claim loss", async () => {
    const { accounts, item, userId } = await fixture();
    let releaseProvider!: () => void;
    const providerRelease = new Promise<void>((resolvePromise) => {
      releaseProvider = resolvePromise;
    });
    let providerStarted!: () => void;
    const providerStart = new Promise<void>((resolvePromise) => {
      providerStarted = resolvePromise;
    });
    let streams = 0;
    const deferred = plaid({
      getAccounts: async () =>
        accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
      syncTransactions: async () => {
        streams += 1;
        providerStarted();
        await providerRelease;
        return emptyPage("winner");
      },
    });
    const firstAccount = accounts[0];
    const secondAccount = accounts[1];
    if (!firstAccount || !secondAccount) throw new Error("Sibling accounts were not created.");
    const first = service(deferred).syncAccount(firstAccount.id, {
      principal: principal(userId),
      requestId: "runtime-one",
    });
    await providerStart;
    await expect(
      service(deferred).syncAccount(secondAccount.id, {
        principal: principal(userId),
        requestId: "runtime-two",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    releaseProvider();
    await expect(first).resolves.toEqual({ changed: 0 });
    expect(streams).toBe(1);

    const effectsBefore = await database.pool.query(
      `SELECT
        (SELECT count(*)::int FROM finance_merchants WHERE user_id = $1) AS merchants,
        (SELECT count(*)::int FROM finance_categories WHERE user_id = $1) AS categories,
        (SELECT count(*)::int FROM finance_transactions WHERE user_id = $1) AS transactions,
        (SELECT count(*)::int FROM audit_events
          WHERE user_id = $1 AND action = 'finance.plaid_page_projected') AS audits`,
      [userId],
    );
    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: now, syncState: "stale" })
      .where(eq(financeProviderItems.id, item.id));
    const claimLosing = plaid({
      getAccounts: async () =>
        accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
      syncTransactions: async () => {
        await revokeClaimBridge(item.id);
        return {
          ...emptyPage("lost-page"),
          added: [
            {
              accountId: firstAccount.providerAccountId ?? "missing",
              amount: 99,
              currencyCode: "USD",
              date: "2026-08-16",
              merchantName: "Must not persist",
              name: "MUST NOT PERSIST",
              pending: false,
              pendingTransactionId: null,
              personalFinanceCategory: null,
              transactionId: `claim-loss-${userId}`,
            },
          ],
        };
      },
    });
    await expect(
      service(claimLosing).syncAccount(firstAccount.id, {
        principal: principal(userId),
        requestId: "claim-loss-page",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.pool.query(
        `SELECT
          (SELECT count(*)::int FROM finance_merchants WHERE user_id = $1) AS merchants,
          (SELECT count(*)::int FROM finance_categories WHERE user_id = $1) AS categories,
          (SELECT count(*)::int FROM finance_transactions WHERE user_id = $1) AS transactions,
          (SELECT count(*)::int FROM audit_events
            WHERE user_id = $1 AND action = 'finance.plaid_page_projected') AS audits`,
        [userId],
      ),
    ).resolves.toMatchObject({ rows: effectsBefore.rows });

    const finalAuditsBefore = await database.db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(and(eq(auditEvents.userId, userId), eq(auditEvents.action, "finance.plaid_synced")));
    let progressCalls = 0;
    await expect(
      service(
        plaid({
          getAccounts: async () =>
            accounts.map((account) => remoteAccount(account.providerAccountId ?? "missing")),
          syncTransactions: async () => emptyPage("settlement-page"),
        }),
      ).syncAccount(
        firstAccount.id,
        { principal: principal(userId), requestId: "claim-loss-settlement" },
        async () => {
          progressCalls += 1;
          if (progressCalls === 6) {
            await revokeClaimBridge(item.id);
          }
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const [afterSettlementLoss] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(afterSettlementLoss).toMatchObject({ lastSyncedAt: now, syncState: "stale" });
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(and(eq(auditEvents.userId, userId), eq(auditEvents.action, "finance.plaid_synced"))),
    ).resolves.toHaveLength(finalAuditsBefore.length);
  });

  it("serializes reversed first-time merchant and category lookup creation across two Items", async () => {
    const first = await fixture({ accountCount: 1 });
    const firstAccount = first.accounts[0];
    if (!firstAccount) throw new Error("First crossed-lookup account was not created.");
    const [secondItem] = await database.db
      .insert(financeProviderItems)
      .values({
        encryptedCredentials: encryptJson({ accessToken: `second-token-${first.userId}` }, key),
        nextSyncAt: now,
        provider: "plaid",
        providerItemId: `second-item-${first.userId}`,
        syncState: "stale",
        userId: first.userId,
      })
      .returning();
    if (!secondItem) throw new Error("Second crossed-lookup Item was not created.");
    const [secondAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Item Bank",
        name: "Second crossed lookup",
        provider: "plaid",
        providerAccountId: `second-account-${first.userId}`,
        providerItemId: secondItem.providerItemId,
        providerItemRecordId: secondItem.id,
        status: "connected",
        syncState: "stale",
        userId: first.userId,
      })
      .returning();
    if (!secondAccount) throw new Error("Second crossed-lookup account was not created.");
    await database.db.insert(financeCategories).values([
      {
        group: "Other",
        name: "CROSSED_A",
        slug: `crossed-a-${first.userId}`,
        userId: first.userId,
      },
      {
        group: "Other",
        name: "CROSSED_B",
        slug: `crossed-b-${first.userId}`,
        userId: first.userId,
      },
    ]);
    const remote = (accountId: string, merchant: string, category: "CROSSED_A" | "CROSSED_B") => ({
      accountId,
      amount: 10,
      currencyCode: "USD",
      date: "2026-08-16",
      merchantName: merchant,
      name: merchant.toUpperCase(),
      pending: false,
      pendingTransactionId: null,
      personalFinanceCategory: {
        confidenceLevel: "HIGH" as const,
        detailed: `${category}_DETAIL`,
        primary: category,
      },
      transactionId: `${merchant.toLowerCase()}-${first.userId}`,
    });
    const provider = plaid({
      getAccounts: async (accessToken) =>
        accessToken === `token-${first.userId}`
          ? [remoteAccount(firstAccount.providerAccountId ?? "missing")]
          : [remoteAccount(secondAccount.providerAccountId ?? "missing")],
      syncTransactions: async ({ accessToken }) =>
        accessToken === `token-${first.userId}`
          ? {
              ...emptyPage("crossed-first-finished"),
              added: [
                remote(firstAccount.providerAccountId ?? "missing", "Alpha merchant", "CROSSED_B"),
                remote(firstAccount.providerAccountId ?? "missing", "Zulu merchant", "CROSSED_A"),
              ],
            }
          : {
              ...emptyPage("crossed-second-finished"),
              added: [
                remote(secondAccount.providerAccountId ?? "missing", "Beta merchant", "CROSSED_A"),
                remote(
                  secondAccount.providerAccountId ?? "missing",
                  "Yankee merchant",
                  "CROSSED_B",
                ),
              ],
            },
    });
    let firstLookupCount = 0;
    let releaseFirstLookups!: () => void;
    const firstLookups = new Promise<void>((resolvePromise) => {
      releaseFirstLookups = resolvePromise;
    });
    const crossedService = () =>
      createFinanceProviderItemSyncService({
        db: database.db,
        encryptionKey: key,
        now: () => now,
        plaid: provider,
        prepareTransaction: async (providerTransaction) => ({
          category: providerTransaction.personalFinanceCategory?.primary ?? null,
          categoryConfidence: 9_000,
          categorySource: "provider",
          isTransfer: false,
          merchant: providerTransaction.merchantName ?? providerTransaction.name,
          needsReview: false,
          remote: providerTransaction,
        }),
        resolveProjectionLookups: async (executor, userId, prepared) => {
          const [merchant] = await executor
            .insert(financeMerchants)
            .values({
              displayName: prepared.merchant,
              normalizedName: prepared.merchant.toLowerCase(),
              userId,
            })
            .returning();
          const [category] = await executor
            .update(financeCategories)
            .set({ updatedAt: now })
            .where(
              and(
                eq(financeCategories.userId, userId),
                eq(financeCategories.name, prepared.category ?? "missing"),
              ),
            )
            .returning();
          if (prepared.merchant === "Alpha merchant" || prepared.merchant === "Beta merchant") {
            firstLookupCount += 1;
            if (firstLookupCount === 2) releaseFirstLookups();
            await Promise.race([firstLookups, waitForAdvisoryWaiter(database.pool)]);
          }
          return { categoryId: category?.id ?? null, merchantId: merchant?.id ?? null };
        },
        resolveScopeAccountId: async () => undefined,
      });

    await expect(
      Promise.all([
        crossedService().syncAccount(firstAccount.id, {
          principal: principal(first.userId),
          requestId: "crossed-lookups-first",
        }),
        crossedService().syncAccount(secondAccount.id, {
          principal: principal(first.userId),
          requestId: "crossed-lookups-second",
        }),
      ]),
    ).resolves.toEqual([{ changed: 2 }, { changed: 2 }]);
    await expect(
      database.db
        .select({ name: financeMerchants.displayName })
        .from(financeMerchants)
        .where(eq(financeMerchants.userId, first.userId)),
    ).resolves.toHaveLength(4);
    await expect(
      database.db
        .select({ category: financeTransactions.category, merchant: financeTransactions.merchant })
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, first.userId))
        .orderBy(financeTransactions.merchant),
    ).resolves.toEqual([
      { category: "CROSSED_B", merchant: "Alpha merchant" },
      { category: "CROSSED_A", merchant: "Beta merchant" },
      { category: "CROSSED_B", merchant: "Yankee merchant" },
      { category: "CROSSED_A", merchant: "Zulu merchant" },
    ]);
  });

  it("projects the complete Item for a target and stores shared retry and reconnect state on the Item", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    const sibling = accounts[1];
    if (!target || !sibling) throw new Error("Scoped sibling accounts were not created.");
    const scoped = service(
      plaid({
        getAccounts: async () => [
          {
            accountId: sibling.providerAccountId ?? "missing",
            balanceCurrent: 321.45,
            currencyCode: "USD",
            name: "Sibling refreshed",
            officialName: "Sibling refreshed official",
          },
        ],
        syncTransactions: async () => ({
          ...emptyPage("scoped-cursor"),
          added: [
            {
              accountId: sibling.providerAccountId ?? "missing",
              amount: 25,
              currencyCode: "USD",
              date: "2026-08-01",
              merchantName: "Sibling raw evidence",
              name: "SIBLING RAW EVIDENCE",
              pending: false,
              pendingTransactionId: null,
              personalFinanceCategory: null,
              transactionId: `scoped-sibling-${userId}`,
            },
          ],
        }),
      }),
    );
    await expect(
      scoped.syncAccount(
        target.id,
        { principal: principal(userId), requestId: "scoped-item" },
        undefined,
        { type: "target", entityType: "finance_account", id: target.id },
      ),
    ).resolves.toEqual({ changed: 1 });
    await expect(
      database.db
        .select({ accountId: financeTransactions.accountId })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, `scoped-sibling-${userId}`)),
    ).resolves.toEqual([{ accountId: sibling.id }]);
    await expect(
      database.db
        .select({ balance: financeAccounts.balance, name: financeAccounts.name })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, sibling.id)),
    ).resolves.toEqual([{ balance: 32_145, name: "Sibling refreshed official" }]);

    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: now, syncState: "stale" })
      .where(eq(financeProviderItems.id, item.id));
    await expect(
      service(
        plaid({
          syncTransactions: async () => {
            throw new ConnectorError({
              category: "authorization",
              code: "plaid_authorization_failed",
              disposition: "reconnect",
              message: "raw login canary",
            });
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "shared-reconnect",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          failureCount: financeProviderItems.syncFailureCount,
          lastSuccessAt: financeProviderItems.lastSyncedAt,
          recovery: financeProviderItems.syncRecovery,
          state: financeProviderItems.syncState,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([
      { failureCount: 1, lastSuccessAt: now, recovery: "reconnect", state: "blocked" },
    ]);
  });

  it("ignores provider transactions for an account that is no longer linked to the Item", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    const deletedSibling = accounts[1];
    if (!target || !deletedSibling) throw new Error("Unlinked account fixture was not created.");
    const deletedProviderAccountId = deletedSibling.providerAccountId ?? "missing";
    await database.db.delete(financeAccounts).where(eq(financeAccounts.id, deletedSibling.id));
    const unlinkedTransactionId = `unlinked-${userId}`;
    const unlinked = createFinanceProviderItemSyncService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: plaid({
        syncTransactions: async () => ({
          ...emptyPage("unlinked-finished"),
          added: [
            {
              accountId: deletedProviderAccountId,
              amount: 10,
              currencyCode: "USD",
              date: "2026-08-16",
              merchantName: "Deleted sibling merchant",
              name: "DELETED SIBLING MERCHANT",
              pending: false,
              pendingTransactionId: null,
              personalFinanceCategory: {
                confidenceLevel: "HIGH",
                detailed: "UNLINKED_CATEGORY_DETAIL",
                primary: "UNLINKED_CATEGORY",
              },
              transactionId: unlinkedTransactionId,
            },
          ],
          removed: [{ transactionId: `unlinked-removed-${userId}` }],
        }),
      }),
      prepareTransaction: async (remote) => ({
        category: remote.personalFinanceCategory?.primary ?? null,
        categoryConfidence: 9_000,
        categorySource: "provider",
        isTransfer: false,
        merchant: remote.merchantName ?? remote.name,
        needsReview: false,
        remote,
      }),
      resolveProjectionLookups: async (executor, lookupUserId, prepared) => {
        const [merchant] = await executor
          .insert(financeMerchants)
          .values({
            displayName: prepared.merchant,
            normalizedName: prepared.merchant.toLowerCase(),
            userId: lookupUserId,
          })
          .returning();
        const [category] = await executor
          .insert(financeCategories)
          .values({
            group: "Other",
            name: prepared.category ?? "Unlinked Category",
            slug: "unlinked-category",
            userId: lookupUserId,
          })
          .returning();
        return { categoryId: category?.id ?? null, merchantId: merchant?.id ?? null };
      },
      resolveScopeAccountId: async () => undefined,
    });

    await expect(
      unlinked.syncAccount(target.id, {
        principal: principal(userId),
        requestId: "unlinked-provider-account",
      }),
    ).resolves.toEqual({ changed: 0 });
    await expect(
      database.db
        .select({ name: financeMerchants.displayName })
        .from(financeMerchants)
        .where(eq(financeMerchants.userId, userId)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ name: financeCategories.name })
        .from(financeCategories)
        .where(eq(financeCategories.userId, userId)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, unlinkedTransactionId)),
    ).resolves.toEqual([]);
    const [pageAudit] = await database.db
      .select({ after: auditEvents.after })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityId, item.id),
          eq(auditEvents.action, "finance.plaid_page_projected"),
        ),
      );
    expect(pageAudit?.after).toMatchObject({ added: 0, changed: 0, modified: 0, removed: 0 });
  });

  it.each(["active", "revoked", "backoff", "ordinary", "claim_race", "item_race"])(
    "fences requested refresh dispatch without changing ordinary scheduling: %s",
    async (state) => {
      await database.db.update(financeProviderItems).set({ nextSyncAt: null });
      const future = new Date(now.getTime() + 3600000);
      const f = await fixture({ accountCount: 1, nextSyncAt: future });
      const [token] = await database.db
        .insert(accessTokens)
        .values({
          userId: f.userId,
          name: "Refresh fixture",
          tokenHash: crypto.randomUUID(),
          scopes: ["finances:read", "finances:write", "finances:maintain"],
        })
        .returning();
      if (!token) throw new Error("Missing grant");
      if (state === "backoff")
        await database.db
          .update(financeProviderItems)
          .set({
            syncState: "retrying",
            syncRecovery: "automatic",
            syncFailureCount: 1,
            syncError: "Rate limited",
            syncErrorCode: "RATE_LIMIT",
            syncErrorCategory: "rate_limited",
          })
          .where(eq(financeProviderItems.id, f.item.id));
      const [account] = await database.db
        .update(financeAccounts)
        .set({ providerItemId: f.item.providerItemId })
        .where(eq(financeAccounts.id, f.accounts[0]?.id ?? ""))
        .returning();
      if (!account?.providerAccountId) throw new Error("Missing account");
      const providerAccountId = account.providerAccountId;
      await createFinanceEvidenceRefreshService({
        db: database.db,
        now: () => now,
      }).prepareEvidenceRefresh(
        {
          principal: {
            userId: f.userId,
            actorId: token.id,
            actorType: "agent",
            authorizationConnectionId: token.authorizationConnectionId,
            scopes: new Set(["finances:read", "finances:write", "finances:maintain"]),
          },
          requestId: crypto.randomUUID(),
        },
        {
          period: "2026-08",
          idempotencyKey: crypto.randomUUID(),
          sourceRefs: [
            {
              accountId: account.id,
              expectedAccountRevision: account.contextualRevision.toString(),
            },
          ],
        },
      );
      if (state === "revoked" || state === "ordinary")
        await database.db
          .update(accessTokens)
          .set({ revokedAt: now })
          .where(eq(accessTokens.id, token.id));
      if (state === "ordinary")
        await database.db
          .update(financeProviderItems)
          .set({ nextSyncAt: now })
          .where(eq(financeProviderItems.id, f.item.id));
      const syncTransactions = vi.fn(async () => emptyPage("refreshed"));
      const sync = () =>
        service(
          plaid({ syncTransactions, getAccounts: async () => [remoteAccount(providerAccountId)] }),
        ).syncDueItems();
      if (state === "item_race") {
        const lock = await database.pool.connect();
        await lock.query("BEGIN");
        await lock.query("SELECT id FROM finance_provider_items WHERE id=$1 FOR UPDATE", [
          f.item.id,
        ]);
        const pending = sync();
        try {
          await vi.waitFor(async () => {
            const result = await database.pool.query<{ count: string }>(
              "SELECT count(*)::text AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%finance_provider_items%' AND query NOT LIKE '%pg_stat_activity%'",
            );
            expect(Number(result.rows[0]?.count)).toBeGreaterThan(0);
          });
          await lock.query(
            "UPDATE finance_provider_items SET sync_state='retrying', sync_recovery='automatic', sync_failure_count=1, sync_error='Rate limited', sync_error_code='RATE_LIMIT', sync_error_category='rate_limited', last_sync_attempt_at=$2, next_sync_at=$3 WHERE id=$1",
            [f.item.id, now, future],
          );
        } finally {
          await lock.query("COMMIT");
          lock.release();
        }
        await pending;
      } else if (state === "claim_race") {
        const lock = await database.pool.connect();
        await lock.query("BEGIN");
        await lock.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [f.userId]);
        const pending = sync();
        try {
          await vi.waitFor(async () => {
            const result = await database.pool.query<{ count: string }>(
              "SELECT count(*)::text AS count FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%users%' AND query NOT LIKE '%pg_stat_activity%'",
            );
            expect(Number(result.rows[0]?.count)).toBeGreaterThan(0);
          });
          await database.db
            .update(accessTokens)
            .set({ revokedAt: now })
            .where(eq(accessTokens.id, token.id));
        } finally {
          await lock.query("ROLLBACK");
          lock.release();
        }
        await pending;
      } else await sync();
      const shouldSync = state === "active" || state === "ordinary";
      expect(syncTransactions).toHaveBeenCalledTimes(shouldSync ? 1 : 0);
      if (!shouldSync)
        expect(
          (
            await database.db.query.financeProviderItems.findFirst({
              where: eq(financeProviderItems.id, f.item.id),
            })
          )?.nextSyncAt,
        ).toEqual(future);
    },
  );
  it("selects at most 25 due Items with at most three provider workers", async () => {
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const itemIds: string[] = [];
    for (let index = 0; index < 26; index += 1) {
      const created = await fixture({ accountCount: 1 });
      itemIds.push(created.item.id);
    }
    let active = 0;
    let maximumActive = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolvePromise) => {
      release = resolvePromise;
    });
    let started = 0;
    let firstWave!: () => void;
    const firstThree = new Promise<void>((resolvePromise) => {
      firstWave = resolvePromise;
    });
    const provider = plaid({
      syncTransactions: async () => {
        active += 1;
        started += 1;
        maximumActive = Math.max(maximumActive, active);
        if (started === 3) firstWave();
        await gate;
        active -= 1;
        return emptyPage(`bounded-${started}`);
      },
    });
    const pending = service(provider).syncDueItems();
    await firstThree;
    expect(maximumActive).toBe(3);
    release();
    await expect(pending).resolves.toMatchObject({ attempted: 25, succeeded: 25 });
    const remaining = await database.db
      .select({ id: financeProviderItems.id })
      .from(financeProviderItems)
      .where(
        and(inArray(financeProviderItems.id, itemIds), eq(financeProviderItems.syncState, "stale")),
      );
    expect(remaining).toHaveLength(1);
  });

  it("selects a linked due Item ahead of 25 earlier orphan Items and excludes orphans from freshness", async () => {
    await database.db.delete(financeReimbursements);
    await database.db.delete(financeAccounts);
    await database.db.delete(financeProviderItems);
    for (let index = 0; index < 25; index += 1) {
      const userId = crypto.randomUUID();
      await database.db.insert(users).values({
        displayName: `Orphan ${index}`,
        email: `orphan-${userId}@example.com`,
        id: userId,
        passwordHash: "unused",
        planningTimezone: "UTC",
      });
      await database.db.insert(financeProviderItems).values({
        encryptedCredentials: encryptJson({ accessToken: `orphan-token-${index}` }, key),
        nextSyncAt: new Date(now.getTime() - 60_000),
        provider: "plaid",
        providerItemId: `orphan-item-${userId}`,
        syncState: "stale",
        userId,
      });
    }
    const valid = await fixture({ accountCount: 1, nextSyncAt: now });
    const logs = vi.fn();
    await expect(service(plaid(), logs).syncDueItems()).resolves.toEqual({
      attempted: 1,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 1,
    });
    expect(logs.mock.calls.map(([entry]) => entry)).toContainEqual(
      expect.objectContaining({
        eligibleAccountCount: 1,
        event: "connector_sync_freshness_observed",
      }),
    );
    await expect(
      database.db
        .select({ state: financeProviderItems.syncState })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, valid.item.id)),
    ).resolves.toEqual([{ state: "current" }]);
  });
  it("persists branding and masks, reuses its cache and retains last-good metadata through failure", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Missing fixture");
    const branding = {
      institutionId: "ins_1",
      logo: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/9ZkAAAAASUVORK5CYII=",
      primaryColor: "#004466",
      url: "https://bank.example",
    };
    const fetchBranding = vi.fn().mockResolvedValue(branding);
    const provider = plaid({
      getAccounts: async () =>
        accounts.map((account) => ({
          ...remoteAccount(account.providerAccountId ?? ""),
          institutionId: "ins_1",
          mask: "1234",
        })),
      getInstitutionBranding: fetchBranding,
    });
    const context = { principal: principal(userId), requestId: "institution-branding" };
    await service(provider).syncAccount(target.id, context);
    const [cached] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(cached).toMatchObject({
      institutionId: "ins_1",
      institutionBranding: branding,
      brandingFailureCode: null,
    });
    expect(cached?.brandingNextRefreshAt).toEqual(new Date(now.getTime() + 7 * 86_400_000));
    const { serializeFinanceAccountRows } = await import("./finance/account-service.js");
    expect((await serializeFinanceAccountRows(database.db, accounts, now))[0]).toMatchObject({
      accountMask: "1234",
      institutionBranding: { ...branding, logo: null },
    });
    expect(
      (await serializeFinanceAccountRows(database.db, accounts, now, true))[0]?.institutionBranding
        ?.logo,
    ).toBe(branding.logo);
    await service(provider).syncAccount(target.id, context);
    expect(fetchBranding).toHaveBeenCalledTimes(1);
    await database.db
      .update(financeProviderItems)
      .set({ brandingNextRefreshAt: new Date(0) })
      .where(eq(financeProviderItems.id, item.id));
    fetchBranding.mockRejectedValue(new Error("raw-secret-canary"));
    await expect(service(provider).syncAccount(target.id, context)).resolves.toEqual({
      changed: 0,
    });
    const [failed] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(failed).toMatchObject({
      syncState: "current",
      institutionBranding: branding,
      brandingFailureCode: "institution_branding_unavailable",
    });
    expect(failed?.brandingNextRefreshAt).toEqual(new Date(now.getTime() + 3_600_000));
    expect(JSON.stringify(failed)).not.toContain("raw-secret-canary");
    const other = await fixture({ accountCount: 1 });
    const otherTarget = other.accounts[0];
    if (!otherTarget) throw new Error("Missing other owner");
    await service(
      plaid({
        getAccounts: async () =>
          other.accounts.map((account) => ({
            ...remoteAccount(account.providerAccountId ?? ""),
            institutionId: "ins_1",
          })),
        getInstitutionBranding: fetchBranding,
      }),
    ).syncAccount(otherTarget.id, { principal: principal(other.userId), requestId: "other-owner" });
    const [otherItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, other.item.id));
    expect(otherItem?.institutionBranding).toBeNull();
    expect(fetchBranding).toHaveBeenCalledTimes(3);
  });

  it.each(["explicit-null", "empty-snapshot"] as const)(
    "clears branding only for an explicit missing institution identity: %s",
    async (scenario) => {
      const { accounts, item, userId } = await fixture();
      const target = accounts[0];
      if (!target) throw new Error("Missing fixture");
      const branding = {
        institutionId: "ins_1",
        logo: null,
        primaryColor: "#004466",
        url: null,
      };
      await database.db
        .update(financeProviderItems)
        .set({
          institutionId: "ins_1",
          institutionBranding: branding,
          brandingNextRefreshAt: new Date(now.getTime() + 86_400_000),
        })
        .where(eq(financeProviderItems.id, item.id));
      const fetchBranding = vi.fn();
      const provider = plaid({
        getAccounts: async () =>
          scenario === "empty-snapshot"
            ? []
            : accounts.map((account) => ({
                ...remoteAccount(account.providerAccountId ?? ""),
                institutionId: null,
              })),
        getInstitutionBranding: fetchBranding,
      });
      await expect(
        service(provider).syncAccount(target.id, {
          principal: principal(userId),
          requestId: "missing-institution-branding",
        }),
      ).resolves.toEqual({ changed: 0 });
      const [stored] = await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id));
      expect(stored).toMatchObject({
        syncState: "current",
        institutionId: scenario === "empty-snapshot" ? "ins_1" : null,
        institutionBranding: scenario === "empty-snapshot" ? branding : null,
      });
      expect(fetchBranding).not.toHaveBeenCalled();
      if (scenario === "explicit-null") {
        const currentAccounts = await database.db
          .select()
          .from(financeAccounts)
          .where(eq(financeAccounts.providerItemRecordId, item.id));
        const { serializeFinanceAccountRows } = await import("./finance/account-service.js");
        expect(currentAccounts[0]?.providerInstitutionId).toBeNull();
        expect(
          (await serializeFinanceAccountRows(database.db, currentAccounts, now))[0]
            ?.institutionBranding,
        ).toBeNull();
      }
    },
  );

  it("discards a branding response after its sync claim is revoked", async () => {
    const { accounts, item, userId } = await fixture();
    const target = accounts[0];
    if (!target) throw new Error("Missing fixture");
    let release!: () => void;
    let started!: () => void;
    const fetching = new Promise<void>((resolve) => {
      started = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const provider = plaid({
      getAccounts: async () =>
        accounts.map((account) => ({
          ...remoteAccount(account.providerAccountId ?? ""),
          institutionId: "ins_1",
        })),
      getInstitutionBranding: async () => {
        started();
        await gate;
        return { institutionId: "ins_1", logo: null, primaryColor: "#004466", url: null };
      },
    });
    const pending = service(provider).syncAccount(target.id, {
      principal: principal(userId),
      requestId: "fenced-branding",
    });
    await fetching;
    await revokeClaimBridge(item.id);
    release();
    await expect(pending).rejects.toMatchObject({ code: "conflict" });
    const [stored] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(stored?.institutionBranding).toBeNull();
    expect(stored?.brandingNextRefreshAt).toBeNull();
  });
  it("propagates a non-claim maintenance and progress failure without claiming or contacting Plaid", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target) throw new Error("Maintenance target was not created.");
    const getAccounts = vi.fn(async () => []);
    const offline = createFinanceProviderItemSyncService({
      assertMaintenanceClaim: async () => {
        throw new Error("Maintenance lease store is offline.");
      },
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: plaid({ getAccounts }),
      prepareTransaction: async () => {
        throw new Error("Unexpected projection.");
      },
      resolveProjectionLookups: async () => ({ categoryId: null, merchantId: null }),
      resolveScopeAccountId: async () => undefined,
    });
    await expect(
      offline.syncAccount(target.id, {
        principal: principal(userId),
        requestId: "maintenance-store-offline",
      }),
    ).rejects.toThrow("Maintenance lease store is offline.");
    await expect(
      service(plaid({ getAccounts })).syncDueItemsForUser(
        userId,
        { type: "all_outstanding" },
        undefined,
        async () => {
          throw new Error("Progress heartbeat store is offline.");
        },
      ),
    ).rejects.toThrow("Progress heartbeat store is offline.");
    await expect(
      service(plaid({ getAccounts })).syncDueItemsForUser(
        userId,
        { type: "all_outstanding" },
        undefined,
        async () => {
          throw new AppError("conflict", "The maintenance lease moved to another runtime.");
        },
      ),
    ).rejects.toMatchObject({ name: "MaintenanceClaimLostError" });
    expect(getAccounts).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({ claimId: financeProviderItems.syncClaimId })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, item.id)),
    ).resolves.toEqual([{ claimId: null }]);
  });

  it("reuses open reviews for sign reversals and split amount changes, and inserts unmatched posted rows", async () => {
    const { accounts, userId } = await fixture({ accountCount: 1 });
    const target = accounts[0];
    if (!target?.providerAccountId) throw new Error("Review target was not created.");
    const providerAccountId = target.providerAccountId;
    const [category] = await database.db
      .insert(financeCategories)
      .values({ group: "Spending", name: "Dining", slug: `dining-${userId}`, userId })
      .returning();
    if (!category) throw new Error("Category fixture was not created.");
    const reversedId = `reversed-${userId}`;
    const splitId = `split-${userId}`;
    const [reversed, split] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: target.id,
          amount: 1_000,
          category: "USER_DECIDED",
          categoryDecidedAt: now,
          categorySource: "user",
          direction: "expense",
          merchant: "Reversed merchant",
          needsReview: false,
          pending: false,
          providerDirection: "expense",
          providerTransactionId: reversedId,
          transactionDate: "2026-08-14",
          userId,
        },
        {
          accountId: target.id,
          amount: 3_000,
          direction: "expense",
          merchant: "Split merchant",
          needsReview: false,
          pending: false,
          providerDirection: "expense",
          providerTransactionId: splitId,
          transactionDate: "2026-08-14",
          userId,
        },
      ])
      .returning();
    if (!reversed || !split) throw new Error("Transactions were not created.");
    await database.db.insert(financeTransactionAllocations).values([
      {
        allocationOrder: 0,
        amount: 1_000,
        categoryId: category.id,
        transactionId: split.id,
        userId,
      },
      {
        allocationOrder: 1,
        amount: 2_000,
        categoryId: category.id,
        transactionId: split.id,
        userId,
      },
    ]);
    const [reversedReview, splitReview] = await database.db
      .insert(financeReviewCases)
      .values([
        {
          rationale: "Earlier question.",
          reason: "refund_or_reversal",
          status: "open",
          transactionId: reversed.id,
          userId,
        },
        {
          rationale: "Earlier split question.",
          reason: "amount_changed",
          status: "open",
          transactionId: split.id,
          userId,
        },
      ])
      .returning();
    if (!reversedReview || !splitReview) throw new Error("Reviews were not created.");
    const remote = (
      transactionId: string,
      amount: number,
      pendingTransactionId: string | null,
    ) => ({
      accountId: providerAccountId,
      amount,
      currencyCode: "USD",
      date: "2026-08-15",
      merchantName: "Provider merchant",
      name: "PROVIDER ROW",
      pending: false,
      pendingTransactionId,
      personalFinanceCategory: null,
      transactionId,
    });
    const postedId = `posted-${userId}`;
    await expect(
      service(
        plaid({
          getAccounts: async () => [remoteAccount(providerAccountId)],
          syncTransactions: async () => ({
            ...emptyPage("reviews-finished"),
            added: [remote(postedId, 7.5, `never-seen-pending-${userId}`)],
            modified: [remote(reversedId, -10, null), remote(splitId, 35, null)],
          }),
        }),
      ).syncAccount(target.id, { principal: principal(userId), requestId: "review-reuse" }),
    ).resolves.toEqual({ changed: 3 });
    const reviews = await database.db
      .select({
        id: financeReviewCases.id,
        reason: financeReviewCases.reason,
        transactionId: financeReviewCases.transactionId,
      })
      .from(financeReviewCases)
      .where(inArray(financeReviewCases.transactionId, [reversed.id, split.id]));
    expect(reviews).toHaveLength(2);
    expect(reviews).toEqual(
      expect.arrayContaining([
        { id: reversedReview.id, reason: "refund_or_reversal", transactionId: reversed.id },
        { id: splitReview.id, reason: "amount_changed", transactionId: split.id },
      ]),
    );
    await expect(
      database.db
        .select({ state: financeTransactionAllocations.state })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, split.id)),
    ).resolves.toEqual([{ state: "invalidated" }, { state: "invalidated" }]);
    await expect(
      database.db
        .select({
          amount: financeTransactions.amount,
          pendingTransactionId: financeTransactions.pendingTransactionId,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, postedId)),
    ).resolves.toEqual([{ amount: 750, pendingTransactionId: `never-seen-pending-${userId}` }]);
  });
  it("settles a non-database failure during legacy identity resolution as an Item failure", async () => {
    const { accounts, item, userId } = await fixture({ accountCount: 1, itemId: null });
    const target = accounts[0];
    if (!target) throw new Error("Legacy target was not created.");
    let checks = 0;
    const getItem = vi.fn(async () => ({ itemId: `resolved-${userId}` }));
    const getAccounts = vi.fn(async () => []);
    const flaky = createFinanceProviderItemSyncService({
      assertMaintenanceClaim: async () => {
        checks += 1;
        if (checks === 2) throw new Error("Lease heartbeat dropped mid-resolution.");
      },
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: plaid({ getAccounts, getItem }),
      prepareTransaction: async () => {
        throw new Error("Unexpected projection.");
      },
      resolveProjectionLookups: async () => ({ categoryId: null, merchantId: null }),
      resolveScopeAccountId: async () => undefined,
    });
    await expect(
      flaky.syncAccount(target.id, {
        principal: principal(userId),
        requestId: "legacy-resolution-failure",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(getItem).toHaveBeenCalledTimes(1);
    expect(getAccounts).not.toHaveBeenCalled();
    const [settled] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(settled).toMatchObject({
      providerItemId: null,
      syncClaimId: null,
      syncErrorCode: "connector_unknown_failure",
      syncFailureCount: 1,
      syncRecovery: "automatic",
      syncState: "retrying",
    });
  });
  it("dispatches an owner-requested refresh and fences one whose account changed first", async () => {
    const future = new Date(now.getTime() + 3_600_000);
    const prepare = async (changeAccount: boolean) => {
      await database.db.update(financeProviderItems).set({ nextSyncAt: null });
      const f = await fixture({ accountCount: 1, nextSyncAt: future });
      const [account] = await database.db
        .update(financeAccounts)
        .set({ providerItemId: f.item.providerItemId })
        .where(eq(financeAccounts.id, f.accounts[0]?.id ?? ""))
        .returning();
      if (!account?.providerAccountId) throw new Error("Missing account");
      await createFinanceEvidenceRefreshService({
        db: database.db,
        now: () => now,
      }).prepareEvidenceRefresh(
        {
          principal: {
            ...principal(f.userId),
            scopes: new Set(["finances:read", "finances:write", "finances:maintain"]),
          },
          requestId: crypto.randomUUID(),
        },
        {
          period: "2026-08",
          idempotencyKey: crypto.randomUUID(),
          sourceRefs: [
            {
              accountId: account.id,
              expectedAccountRevision: account.contextualRevision.toString(),
            },
          ],
        },
      );
      if (changeAccount)
        await database.db
          .update(financeAccounts)
          .set({ providerAccountId: `${account.providerAccountId}-relinked` })
          .where(eq(financeAccounts.id, account.id));
      const syncTransactions = vi.fn(async () => emptyPage("owner-refreshed"));
      const result = await service(
        plaid({
          syncTransactions,
          getAccounts: async () => [remoteAccount(account.providerAccountId ?? "")],
        }),
      ).syncDueItems();
      return { item: f.item, result, syncTransactions };
    };
    const dispatched = await prepare(false);
    expect(dispatched.syncTransactions).toHaveBeenCalledTimes(1);
    expect(dispatched.result).toMatchObject({ attempted: 1, succeeded: 1 });
    const fenced = await prepare(true);
    expect(fenced.syncTransactions).not.toHaveBeenCalled();
    expect(fenced.result.succeeded).toBe(0);
    expect(
      (
        await database.db
          .select({ nextSyncAt: financeProviderItems.nextSyncAt })
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, fenced.item.id))
      )[0]?.nextSyncAt,
    ).toEqual(future);
  });
  it("clears projected account cursor shadows when an invalid Item cursor schedules a replay", async () => {
    const { accounts, item, userId } = await fixture({ cursor: "opaque-cursor" });
    const target = accounts[0];
    if (!target) throw new Error("Target account was not created.");
    await expect(
      service(
        plaid({
          getAccounts: async () =>
            accounts.map((account) => remoteAccount(account.providerAccountId ?? "")),
          syncTransactions: async () => {
            throw new ConnectorError({
              category: "rejected",
              code: "plaid_invalid_cursor",
              disposition: "operator",
              message: "raw provider cursor canary",
            });
          },
        }),
      ).syncAccount(target.id, {
        principal: principal(userId),
        requestId: "invalid-cursor-with-accounts",
      }),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await expect(
      database.db
        .select({
          code: financeAccounts.syncErrorCode,
          cursor: financeAccounts.syncCursor,
          nextSyncAt: financeAccounts.nextSyncAt,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.providerItemRecordId, item.id)),
    ).resolves.toEqual([
      { code: "plaid_invalid_cursor_replay_in_progress", cursor: null, nextSyncAt: now },
      { code: "plaid_invalid_cursor_replay_in_progress", cursor: null, nextSyncAt: now },
    ]);
  });
});
