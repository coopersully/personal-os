import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeAccountConnections,
  financeAccounts,
  financeCategories,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, inArray } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createFinanceAccountService } from "./account-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { classifyOwnedTransaction, prepareBreakdown } from "./ledger-allocations.js";
import { activeLinks } from "./ledger-relationships.js";
import { createFinanceLedgerService } from "./ledger-service.js";
import { reviewedLegs } from "./link-evidence.test-support.js";

describe.sequential("canonical Finance account and ledger mutations", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let context: Awaited<ReturnType<typeof loadFinanceAuthorization>>;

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
      .values({ displayName: "Ledger", email: "ledger@example.com", passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    const [grant] = await database.db
      .insert(accessTokens)
      .values({
        userId,
        name: "Ledger execution fixture",
        tokenHash: "ledger-execution-fixture",
        scopes: ["finances:write", "finances:execute"],
      })
      .returning();
    if (!grant) throw new Error("Fixture execution grant was not created.");
    await database.db.insert(executionPolicySettings).values({ userId, reviewBypassEnabled: true });
    const principal: Principal = {
      actorId: grant.id,
      actorType: "agent",
      scopes: new Set(["finances:write", "finances:execute"]),
      userId,
    };
    context = await loadFinanceAuthorization({ db: database.db, principal, requestId: "ledger" });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("reads the owned transaction version with its active saved allocations without changing history", async () => {
    const service = createFinanceLedgerService({ db: database.db, now: () => new Date() });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        institution: "Allocation Bank",
        name: "Allocation wallet",
      })
      .returning();
    const categories = await database.db
      .insert(financeCategories)
      .values([
        {
          userId,
          name: "Allocation rent",
          slug: "allocation-rent",
          group: "needs",
          color: "#123456",
        },
        {
          userId,
          name: "Allocation insurance",
          slug: "allocation-insurance",
          group: "needs",
          color: "#654321",
        },
      ])
      .returning();
    if (!account || !categories[0] || !categories[1])
      throw new Error("Allocation fixtures missing.");
    const [row] = await database.db
      .insert(financeTransactions)
      .values({
        userId,
        accountId: account.id,
        amount: 8700,
        direction: "expense",
        merchant: "Storage",
        transactionDate: "2026-11-02",
      })
      .returning();
    if (!row) throw new Error("Transaction fixture missing.");
    const original = (await service.getTransaction(userId, row.id)).data;
    if (!original.editRevision) throw new Error("Missing edit revision.");
    const history = await database.db
      .insert(financeTransactionAllocations)
      .values([
        {
          userId,
          transactionId: row.id,
          allocationOrder: 1,
          amount: 900,
          categoryId: categories[1].id,
          rationale: "Insurance",
          treatment: "reimbursable",
        },
        {
          userId,
          transactionId: row.id,
          allocationOrder: 0,
          amount: 7800,
          categoryId: categories[0].id,
          rationale: "Rent",
          treatment: "personal",
        },
        {
          userId,
          transactionId: row.id,
          allocationOrder: 0,
          amount: 8700,
          categoryId: categories[0].id,
          rationale: "Prior breakdown",
          treatment: "personal",
          state: "invalidated",
          invalidatedAt: new Date(),
        },
      ])
      .returning();
    await expect(
      service.removeTransaction(
        row.id,
        {
          expectedEditRevision: original.editRevision,
          expectedTransactionUpdatedAt: original.updatedAt,
          idempotencyKey: "remove-pre-split",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const loaded = await service.getTransaction(userId, row.id);
    expect(loaded.data).toMatchObject({
      amount: 87,
      categoryId: null,
      updatedAt: row.updatedAt.toISOString(),
      version: Number(row.contextualRevision),
    });
    expect(loaded.data.allocations).toEqual(
      history
        .filter((item) => item.state === "active")
        .sort((a, b) => a.allocationOrder - b.allocationOrder)
        .map((item) => ({
          id: item.id,
          allocationOrder: item.allocationOrder,
          amount: item.amount / 100,
          categoryId: item.categoryId,
          rationale: item.rationale,
          treatment: item.treatment,
          state: "active",
          invalidatedAt: null,
          revision: item.revision,
        })),
    );
    await expect(service.getTransaction(crypto.randomUUID(), row.id)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(
      await database.db
        .select()
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, row.id)),
    ).toEqual(expect.arrayContaining(history));
    await database.db.delete(financeTransactions).where(eq(financeTransactions.id, row.id));
    await database.db.delete(financeAccounts).where(eq(financeAccounts.id, account.id));
  });

  it("updates and disconnects an account without deleting its ledger", async () => {
    const now = () => new Date("2026-08-23T20:00:00Z");
    const service = createFinanceAccountService({ db: database.db, now });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        encryptedCredentials: { ciphertext: "secret", iv: "iv", tag: "tag", version: 1 },
        institution: "Provider Bank",
        lastSyncedAt: new Date("2026-08-23T19:00:00Z"),
        name: "Checking",
        provider: "plaid",
        providerAccountId: "provider-account",
        providerItemId: "provider-item",
        status: "connected",
        userId,
      })
      .returning();
    if (!account) throw new Error("Account fixture missing.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 1200,
        direction: "expense",
        merchant: "Historical",
        transactionDate: "2026-08-20",
        userId,
      })
      .returning();
    const [connection] = await database.db
      .insert(financeAccountConnections)
      .values({
        accountIds: [account.id],
        externalHandoffExpiresAt: new Date("2026-08-24T20:00:00Z"),
        externalHandoffUrl: "https://provider.example/connect",
        lastError: { code: "expired", message: "Authorization expired.", retryable: true },
        provider: "plaid",
        status: "connected",
        userId,
      })
      .returning();
    if (!transaction || !connection) throw new Error("Connection fixtures missing.");

    await expect(service.getConnection(userId, connection.id)).resolves.toMatchObject({
      data: {
        accountIds: [account.id],
        externalHandoff: null,
        lastError: { code: "expired", retryable: true },
        status: "connected",
      },
    });
    await database.db
      .update(financeAccountConnections)
      .set({
        encryptedHandoffState: { ciphertext: "ciphertext", iv: "iv", tag: "tag", version: 1 },
        accountIds: [],
        status: "pending",
        lastError: null,
      })
      .where(eq(financeAccountConnections.id, connection.id));
    await expect(service.getConnection(userId, connection.id)).resolves.toMatchObject({
      data: { externalHandoff: null },
    });
    await expect(
      service.getConnection(userId, connection.id, database.db, true),
    ).resolves.toMatchObject({
      data: {
        externalHandoff: {
          artifact: "https://provider.example/connect",
          expiresAt: "2026-08-24T20:00:00.000Z",
        },
      },
    });
    await expect(
      service.update(
        account.id,
        { idempotencyKey: "agent-confirm-currency", currencyCode: "USD" },
        context,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.update(
        account.id,
        { idempotencyKey: "invalid-joint-zero", ownershipShare: 0, ownershipType: "joint" },
        context,
      ),
    ).rejects.toThrow(/ownership type and share/);
    const [plainConnection] = await database.db
      .insert(financeAccountConnections)
      .values({ accountIds: [], provider: "plaid", status: "pending", userId })
      .returning();
    if (!plainConnection) throw new Error("Plain connection fixture missing.");
    await expect(service.getConnection(userId, plainConnection.id)).resolves.toMatchObject({
      data: { externalHandoff: null, lastError: null },
    });
    const malformedConnections = await database.db
      .insert(financeAccountConnections)
      .values([
        { accountIds: [], lastError: { code: 1 }, provider: "plaid", status: "failed", userId },
        {
          accountIds: [],
          lastError: { code: "bad", message: 2 },
          provider: "plaid",
          status: "failed",
          userId,
        },
        {
          accountIds: [],
          lastError: { code: "bad", message: "Bad", retryable: "yes" },
          provider: "plaid",
          status: "failed",
          userId,
        },
        {
          accountIds: [],
          externalHandoffUrl: "https://provider.example/retry",
          provider: "plaid",
          status: "pending",
          userId,
        },
      ])
      .returning();
    for (const malformed of malformedConnections) {
      await expect(service.getConnection(userId, malformed.id)).resolves.toMatchObject({
        data: { lastError: null },
      });
    }
    await expect(
      service.update(
        account.id,
        { balance: 2500, idempotencyKey: "account-update", name: "Primary checking" },
        context,
      ),
    ).resolves.toMatchObject({ data: { balance: 2500, name: "Primary checking" } });
    await expect(
      service.update(
        account.id,
        { balance: null, idempotencyKey: "account-clear-balance" },
        context,
      ),
    ).resolves.toMatchObject({ data: { balance: null } });
    await expect(
      service.update(
        "00000000-0000-4000-8000-000000000000",
        { idempotencyKey: "account-missing", name: "Missing" },
        context,
      ),
    ).rejects.toThrow("not found");
    await expect(
      service.disconnect(account.id, "account-disconnect", context),
    ).resolves.toMatchObject({
      communication: { headline: expect.stringContaining("history was preserved") },
    });
    const [preserved] = await database.db.select().from(financeTransactions);
    const [disconnected] = await database.db.select().from(financeAccounts);
    expect(preserved?.id).toBe(transaction.id);
    expect(disconnected).toMatchObject({ encryptedCredentials: null, providerItemId: null });
  });

  it("lets the owner give a hand-entered account its missing currency once", async () => {
    const service = createFinanceAccountService({ db: database.db, now: () => new Date() });
    const [row] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "By hand",
        name: "Wallet",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!row) throw new Error("Missing account");
    const owner = { ...context, actorId: userId, actorType: "user" as const };
    const set = {
      currencyCode: "USD",
      expectedUpdatedAt: row.updatedAt.toISOString(),
      idempotencyKey: "manual-currency",
    };
    const saved = await service.update(row.id, set, owner);
    expect(saved.data.currencyCode).toBe("USD");
    await expect(
      service.update(
        row.id,
        {
          currencyCode: "EUR",
          expectedUpdatedAt: saved.data.updatedAt,
          idempotencyKey: "manual-currency-again",
        },
        owner,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("rejects stale account edits and advances the revision even within one clock tick", async () => {
    const instant = new Date("2026-09-03T10:00:00.000Z");
    const service = createFinanceAccountService({ db: database.db, now: () => instant });
    const [row] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Revision Bank",
        name: "Checking",
        provider: "manual",
        userId,
        updatedAt: instant,
      })
      .returning();
    if (!row) throw new Error("Missing account");
    const input = {
      expectedUpdatedAt: row.updatedAt.toISOString(),
      idempotencyKey: "revision-first",
      name: "Bills",
    };
    const saved = await service.update(row.id, input, context);
    expect(saved.data.updatedAt).not.toBe(input.expectedUpdatedAt);
    await expect(
      service.update(
        row.id,
        { ...input, idempotencyKey: "revision-stale", name: "Stale" },
        context,
      ),
    ).rejects.toThrow("changed");
    expect(
      (await service.list(userId, { includeExcluded: true })).accounts.find(
        (item) => item.id === row.id,
      )?.name,
    ).toBe("Bills");
    await expect(service.update(row.id, input, context)).resolves.toMatchObject(saved);
  });

  it("classifies, links, splits, reads, and safely removes ledger activity", async () => {
    const now = () => new Date("2026-08-24T20:00:00Z");
    const service = createFinanceLedgerService({ db: database.db, now });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Manual",
        name: "Cash",
        currencyCode: "USD",
        provider: "manual",
        userId,
      })
      .returning();
    const [destination] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Manual",
        name: "Other",
        currencyCode: "USD",
        provider: "manual",
        userId,
      })
      .returning();
    if (!destination) throw new Error("Destination missing.");
    const categories = await database.db
      .insert(financeCategories)
      .values([
        { group: "Living", name: "Dining", slug: "ledger-dining", userId },
        { group: "Living", name: "Groceries", slug: "ledger-groceries", userId },
      ])
      .returning();
    if (!account || !categories[0] || !categories[1]) throw new Error("Ledger fixtures missing.");
    const rows = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 1500,
          direction: "expense",
          merchant: "Lunch",
          transactionDate: "2026-08-21",
          userId,
        },
        {
          accountId: account.id,
          amount: 2000,
          direction: "expense",
          merchant: "Transfer out",
          transactionDate: "2026-08-21",
          userId,
        },
        {
          accountId: destination.id,
          amount: 2000,
          direction: "income",
          merchant: "Transfer in",
          transactionDate: "2026-08-21",
          userId,
        },
        {
          accountId: account.id,
          amount: 3000,
          direction: "expense",
          merchant: "Mixed shop",
          transactionDate: "2026-08-22",
          userId,
        },
        {
          accountId: account.id,
          amount: 500,
          direction: "expense",
          merchant: "Mistake",
          transactionDate: "2026-08-22",
          userId,
        },
      ])
      .returning();
    const [lunch, transferOut, transferIn, mixed, mistake] = rows;
    if (!lunch || !transferOut || !transferIn || !mixed || !mistake)
      throw new Error("Transaction fixtures missing.");
    const userContext = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: userId,
        actorType: "user",
        scopes: new Set(["finances:write"]),
        userId,
      },
      requestId: "ledger-user",
    });

    await expect(service.getTransaction(userId, lunch.id)).resolves.toMatchObject({
      data: { merchant: "Lunch" },
    });
    await expect(
      service.getTransaction(userId, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toThrow("not found");
    await expect(
      service.classifyTransactions(
        [
          {
            categoryId: categories[0].id,
            confidence: 0.95,
            meaning: "A meal",
            rationale: "Restaurant purchase",
            transactionId: lunch.id,
          },
        ],
        "classify",
        context,
      ),
    ).resolves.toMatchObject({
      data: [expect.objectContaining({ category: "Dining", needsReview: false })],
    });
    await expect(
      service.classifyTransactions(
        [
          {
            categoryId: categories[1].id,
            confidence: 0.4,
            meaning: "Maybe groceries",
            rationale: "User correction with remaining uncertainty.",
            transactionId: lunch.id,
          },
        ],
        "classify-user-correction",
        userContext,
      ),
    ).resolves.toMatchObject({
      data: [
        expect.objectContaining({
          category: "Groceries",
          needsReview: true,
          allocations: [expect.objectContaining({ categoryId: categories[1].id, amount: 15 })],
        }),
      ],
    });
    await expect(
      service.classifyTransactions(
        [
          {
            categoryId: "00000000-0000-4000-8000-000000000000",
            confidence: 1,
            meaning: "Missing",
            rationale: "Missing category fixture.",
            transactionId: mistake.id,
          },
        ],
        "classify-missing-category",
        context,
      ),
    ).rejects.toThrow("category was not found");
    await expect(
      service.linkTransactions(
        {
          transactionIds: [lunch.id, transferIn.id],
          expectedEdits: await reviewedLegs(database.db, userId, [lunch.id, transferIn.id]),
          relationship: "transfer",
          idempotencyKey: "unbalanced",
          rationale: "Unequal",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const pair = [transferOut.id, transferIn.id];
    const captured = await reviewedLegs(database.db, userId, pair);
    const draft = {
      transactionIds: pair,
      relationship: "transfer" as const,
      rationale: "Transfer fixture",
      expectedEdits: captured,
    };
    for (const amount of [2500, 2000])
      await database.db
        .update(financeTransactions)
        .set({ amount })
        .where(inArray(financeTransactions.id, pair));
    await expect(
      service.linkTransactions({ ...draft, idempotencyKey: "stale-linked-pair" }, context),
    ).rejects.toThrow("A transaction changed");
    await expect(
      service.linkTransactions(
        { ...draft, expectedEdits: captured.slice(0, 1), idempotencyKey: "missing-link-evidence" },
        context,
      ),
    ).rejects.toThrow("Reload every transaction");
    await database.db
      .update(financeAccounts)
      .set({ providerPersistentAccountId: "same-source" })
      .where(inArray(financeAccounts.id, [account.id, destination.id]));
    await expect(
      service.linkTransactions(
        {
          ...draft,
          expectedEdits: await reviewedLegs(database.db, userId, pair),
          idempotencyKey: "same-bank-source",
        },
        context,
      ),
    ).rejects.toThrow("different accounts");
    await database.db
      .update(financeAccounts)
      .set({ providerPersistentAccountId: null })
      .where(inArray(financeAccounts.id, [account.id, destination.id]));
    await expect(
      service.linkTransactions(
        {
          idempotencyKey: "link",
          rationale: "Same movement between owned accounts",
          relationship: "transfer",
          transactionIds: [transferOut.id, transferIn.id],
          expectedEdits: await reviewedLegs(database.db, userId, [transferOut.id, transferIn.id]),
        },
        context,
      ),
    ).resolves.toMatchObject({ communication: { headline: expect.stringContaining("transfer") } });
    await expect(
      service.linkTransactions(
        {
          idempotencyKey: "link-again",
          rationale: "Reconfirmed same transfer.",
          relationship: "transfer",
          transactionIds: [transferOut.id, transferIn.id],
          expectedEdits: await reviewedLegs(database.db, userId, [transferOut.id, transferIn.id]),
        },
        context,
      ),
    ).resolves.toMatchObject({ data: { relationship: "transfer" } });
    await expect(
      service.linkTransactions(
        {
          transactionIds: pair,
          relationship: "refund",
          idempotencyKey: "already-linked-transfer",
          rationale: "Incoming reversal",
          expectedEdits: await reviewedLegs(database.db, userId, pair),
        },
        context,
      ),
    ).rejects.toThrow(/already linked/);
    // A disputed charge that was first called a refund can be corrected, and nothing else replaces it.
    const [charge, credit] = await database.db
      .insert(financeTransactions)
      .values(
        (["expense", "income"] as const).map((direction) => ({
          accountId: destination.id,
          amount: 4200,
          direction,
          merchant: "Disputed shop",
          transactionDate: "2026-08-20",
          userId,
        })),
      )
      .returning();
    if (!charge || !credit) throw new Error("Dispute fixtures missing.");
    const disputed = [charge.id, credit.id];
    const called = async (relationship: "refund" | "reversal" | "reimbursement") =>
      service.linkTransactions(
        {
          idempotencyKey: `disputed-${relationship}`,
          rationale: "The card gave all of it back",
          relationship,
          transactionIds: disputed,
          expectedEdits: await reviewedLegs(database.db, userId, disputed),
        },
        context,
      );
    const refund = await called("refund");
    const reversal = await called("reversal");
    expect(reversal.data).toMatchObject({
      eventId: refund.data.eventId,
      relationship: "reversal",
    });
    expect(await activeLinks(database.db, userId, disputed)).toMatchObject([
      { relationship: "reversal" },
    ]);
    await expect(called("reimbursement")).rejects.toThrow(/already linked/);
    const alternatives = await database.db
      .insert(financeTransactions)
      .values(
        ["A", "B"].map((name) => ({
          accountId: destination.id,
          amount: 1500,
          direction: "income" as const,
          merchant: "Candidate " + name,
          transactionDate: "2026-08-21",
          userId,
        })),
      )
      .returning();
    const results = await Promise.allSettled(
      alternatives.map(async (entry) =>
        service.linkTransactions(
          {
            idempotencyKey: "link-race-" + entry.id,
            rationale: "One of two plausible movements",
            relationship: "transfer",
            transactionIds: [lunch.id, entry.id],
            expectedEdits: await reviewedLegs(database.db, userId, [lunch.id, entry.id]),
          },
          context,
        ),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    await expect(
      service.linkTransactions(
        {
          idempotencyKey: "link-one",
          rationale: "Invalid self-link.",
          relationship: "duplicate",
          transactionIds: [lunch.id, lunch.id],
          expectedEdits: await reviewedLegs(database.db, userId, [lunch.id, lunch.id]),
        },
        context,
      ),
    ).rejects.toThrow("different transactions");
    await expect(
      service.splitTransaction(
        {
          expectedVersion: 1,
          idempotencyKey: "split",
          parts: [
            { amount: 10, categoryId: categories[0].id, meaning: "Prepared food", notes: null },
            { amount: 20, categoryId: categories[1].id, meaning: "Groceries", notes: null },
          ],
          transactionId: mixed.id,
        },
        context,
      ),
    ).resolves.toMatchObject({
      data: [expect.objectContaining({ amount: 10 }), expect.objectContaining({ amount: 20 })],
    });
    await expect(
      service.splitTransaction(
        {
          expectedVersion: 1,
          idempotencyKey: "split-unbalanced",
          parts: [
            { amount: 1, categoryId: categories[0].id, meaning: "One", notes: null },
            { amount: 1, categoryId: categories[1].id, meaning: "Two", notes: null },
          ],
          transactionId: mistake.id,
        },
        context,
      ),
    ).rejects.toThrow("exactly equal");
    const [userSplit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 400,
        direction: "expense",
        merchant: "User split",
        transactionDate: "2026-08-24",
        userId,
      })
      .returning();
    if (!userSplit) throw new Error("User split fixture missing.");
    await expect(
      service.splitTransaction(
        {
          expectedVersion: 1,
          idempotencyKey: "split-user",
          parts: [
            { amount: 2, categoryId: categories[0].id, meaning: "One", notes: null },
            { amount: 2, categoryId: categories[1].id, meaning: "Two", notes: null },
          ],
          transactionId: userSplit.id,
        },
        userContext,
      ),
    ).resolves.toMatchObject({ data: [expect.any(Object), expect.any(Object)] });
    await expect(
      service.splitTransaction(
        {
          expectedVersion: 1,
          idempotencyKey: "split-stale",
          parts: [
            { amount: 10, categoryId: categories[0].id, meaning: "One", notes: null },
            { amount: 20, categoryId: categories[1].id, meaning: "Two", notes: null },
          ],
          transactionId: mixed.id,
        },
        context,
      ),
    ).rejects.toThrow("expectedVersion 2");
    expect((await service.getTransaction(userId, mixed.id)).data).toMatchObject({
      direction: "expense",
      amount: 30,
      allocations: [{ amount: 10 }, { amount: 20 }],
    });
    await expect(
      service.classifyTransactions(
        [
          {
            categoryId: categories[1].id,
            confidence: 1,
            meaning: "Split",
            rationale: "One category cannot replace a split",
            transactionId: mixed.id,
          },
        ],
        "split-classify",
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const [pending] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 10_000,
        currencyCode: "EUR",
        pending: true,
        direction: "expense",
        merchant: "Pending split",
        transactionDate: "2026-08-21",
        userId,
      })
      .returning();
    if (!pending) throw new Error("Pending fixture missing.");
    await expect(
      service.splitTransaction(
        {
          expectedVersion: 1,
          idempotencyKey: "pending",
          parts: [
            { amount: 60, categoryId: categories[0].id, meaning: "First part", notes: null },
            { amount: 40, categoryId: categories[1].id, meaning: "Second part", notes: null },
          ],
          transactionId: pending.id,
        },
        context,
      ),
    ).rejects.toThrow("Pending");
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.merchant, "Pending split")),
    ).toMatchObject([{ pending: true, currencyCode: "EUR", direction: "expense" }]);
    const [dining, groceries] = categories;
    if (!dining || !groceries) throw new Error("Missing classification categories");
    const choice = {
      categoryId: categories[0].id,
      confidence: 0.93,
      meaning: "Pending meal",
      rationale: "Known merchant",
      transactionId: pending.id,
    };
    await expect(
      service.classifyTransactions([choice, choice], "duplicate-classification", context),
    ).rejects.toThrow(/once/);
    await expect(
      service.classifyTransactions(
        [{ ...choice, transactionId: crypto.randomUUID() }],
        "missing-classification",
        context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.classifyTransactions([choice], "provisional-classification", context),
    ).resolves.toMatchObject({
      data: [{ pending: true, category: "Dining" }],
    });
    expect(
      await database.db
        .select()
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, pending.id)),
    ).toEqual([]);
    for (const [other, error] of [
      [pending, /same known currency/],
      [mixed, /Duplicate amounts/],
    ] as const) {
      const ids = [other.id, mistake.id];
      await expect(
        service.linkTransactions(
          {
            transactionIds: ids,
            relationship: "duplicate",
            expectedEdits: await reviewedLegs(database.db, userId, ids),
            idempotencyKey: "bad-duplicate-" + other.id,
            rationale: "Two charges",
          },
          context,
        ),
      ).rejects.toThrow(error);
    }
    await expect(
      service.splitTransaction(
        {
          transactionId: mistake.id,
          expectedVersion: 1,
          idempotencyKey: "unknown-allocation-category",
          parts: [
            { amount: 2, categoryId: crypto.randomUUID(), meaning: "First", notes: null },
            { amount: 3, categoryId: categories[1].id, meaning: "Second", notes: null },
          ],
        },
        context,
      ),
    ).rejects.toThrow(/must belong/);
    await expect(
      database.db.transaction((tx) =>
        prepareBreakdown(
          tx,
          mistake,
          {
            rationale: "Partial amount",
            allocations: [
              {
                amount: 4,
                categoryId: groceries.id,
                rationale: "Missing dollar",
                treatment: "personal",
              },
            ],
          },
          "user",
          now,
        ),
      ),
    ).rejects.toThrow(/sum exactly/);
    await expect(
      database.db.transaction((tx) =>
        classifyOwnedTransaction(
          tx,
          mistake,
          { ...dining, userId: crypto.randomUUID() },
          context,
          choice,
          now,
        ),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    // A legacy transfer group may exist even without a canonical relationship.
    const legacyGroup = crypto.randomUUID();
    const legacyIds = [crypto.randomUUID(), crypto.randomUUID()];
    await database.db.insert(financeTransactions).values(
      legacyIds.map((id, i) => ({
        id,
        userId,
        accountId: i ? destination.id : account.id,
        amount: 500,
        direction: i ? ("income" as const) : ("expense" as const),
        transactionDate: "2026-08-23",
        merchant: "Existing transfer",
        transferGroupId: legacyGroup,
      })),
    );
    await expect(
      service.linkTransactions(
        {
          transactionIds: legacyIds,
          relationship: "transfer",
          idempotencyKey: "legacy-group-guard",
          rationale: "Reconfirm",
          expectedEdits: await reviewedLegs(database.db, userId, legacyIds),
        },
        context,
      ),
    ).rejects.toThrow(/already belongs/);
    const removal = async (id: string) => {
      const detail = (await service.getTransaction(userId, id)).data;
      if (!detail.editRevision) throw new Error("Missing edit revision.");
      return {
        expectedEditRevision: detail.editRevision,
        expectedTransactionUpdatedAt: detail.updatedAt,
        idempotencyKey: `remove-${id}`,
      };
    };
    await expect(
      service.removeTransaction(lunch.id, await removal(lunch.id), context),
    ).rejects.toMatchObject({ code: "conflict" });
    const stale = await removal(mistake.id);
    await database.db
      .update(financeTransactions)
      .set({ notes: "Corrected" })
      .where(eq(financeTransactions.id, mistake.id));
    await expect(service.removeTransaction(mistake.id, stale, context)).rejects.toMatchObject({
      code: "conflict",
    });
    const current = { ...(await removal(mistake.id)), idempotencyKey: "remove-after-review" };
    const removed = await service.removeTransaction(mistake.id, current, context);
    expect(removed.data).toMatchObject({ removed: true });
    await expect(service.removeTransaction(mistake.id, current, context)).resolves.toMatchObject({
      data: removed.data,
    });
    await expect(
      service.removeTransaction(
        mistake.id,
        { ...stale, idempotencyKey: current.idempotencyKey },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
    });
    const providerTransaction = await database.db.query.financeTransactions.findFirst({
      where: (table, { eq }) => eq(table.merchant, "Historical"),
    });
    if (!providerTransaction) throw new Error("Provider transaction fixture missing.");
    await expect(
      service.removeTransaction(
        providerTransaction.id,
        await removal(providerTransaction.id),
        context,
      ),
    ).rejects.toThrow("Provider transactions must be linked");
    const accounts = createFinanceAccountService({ db: database.db, now });
    await expect(
      accounts.disconnect(account.id, "disconnect-manual", context),
    ).resolves.toMatchObject({
      data: { status: "manual" },
    });
  });

  it("filters accounts and reports ownership-weighted planning totals", async () => {
    const now = () => new Date("2026-08-25T20:00:00Z");
    const service = createFinanceAccountService({ db: database.db, now });
    const rows = await database.db
      .insert(financeAccounts)
      .values([
        {
          balance: 100_000,
          institution: "Semantics Bank",
          currencyCode: "USD",
          kind: "investment" as const,
          kindSource: "user" as const,
          name: "Shared IRA",
          syncState: "current" as const,
          ownershipShareBps: 5_000,
          ownershipType: "joint" as const,
          provider: "manual" as const,
          userId,
        },
        {
          balance: 20_000,
          includeInPlanning: false,
          institution: "Semantics Bank",
          currencyCode: "USD",
          kind: "cash" as const,
          kindSource: "user" as const,
          name: "Excluded",
          syncState: "current" as const,
          ownershipShareBps: 10_000,
          ownershipType: "individual" as const,
          provider: "manual" as const,
          userId,
        },
        {
          balance: -15_000,
          institution: "Semantics Bank",
          currencyCode: "USD",
          kind: "debt" as const,
          kindSource: "user" as const,
          name: "Card",
          syncState: "current" as const,
          ownershipShareBps: 10_000,
          ownershipType: "individual" as const,
          provider: "manual" as const,
          userId,
        },
      ])
      .returning();

    await expect(
      service.list(userId, { includeExcluded: true, query: "Semantics Bank" }),
    ).resolves.toMatchObject({
      accounts: expect.arrayContaining([expect.objectContaining({ name: "Shared IRA" })]),
      accountSemantics: { excludedAccountIds: [rows[1]?.id], trustworthy: true },
      totals: { cash: 0, debt: -150, investments: 500, netWorth: 650, otherAssets: 0 },
    });
    await expect(
      service.update(
        rows[0]?.id ?? "",
        {
          idempotencyKey: "resolve-joint-account",
          kind: "other",
          ownershipShare: 1,
          ownershipType: "individual",
        },
        context,
      ),
    ).resolves.toMatchObject({
      data: { kind: "other", kindSource: "user", ownershipShare: 1, ownershipType: "individual" },
    });
    await expect(
      service.update(
        rows[0]?.id ?? "",
        { idempotencyKey: "invalid-joint-account", ownershipShare: null, ownershipType: "joint" },
        context,
      ),
    ).rejects.toThrow("ownership type and share conflict");
  });
});
