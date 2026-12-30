import { resolve } from "node:path";
import {
  attentionItems,
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  domainProfileApprovals,
  domainProfiles,
  financeAccounts,
  financeAgentActionReviews,
  financeAlerts,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgetTaxonomies,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeProviderItems,
  financeRecurringObligations,
  financeRecurringScheduleVersions,
  financeReimbursements,
  financeReviewCases,
  financeSetupBackfillState,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type { MaintenanceScope } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { encryptJson } from "../security.js";
import type { Principal } from "../types.js";
import { financeActionFingerprint } from "./action-identity.js";
import { loadFinanceAuthorization } from "./context.js";
import { issueDirectLinkIntent } from "./plaid-link-intent.js";
import { createFinanceService } from "./service.js";

const now = new Date("2026-07-19T12:00:00.000Z");
const key = Buffer.alloc(32, 7).toString("base64");

function userPrincipal(userId: string): Principal {
  return {
    sessionId: userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

function agentPrincipal(userId: string): Principal {
  return {
    actorId: crypto.randomUUID(),
    actorType: "agent",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

function fakePlaid(overrides: Record<string, unknown> = {}) {
  return {
    createLinkToken: vi.fn().mockResolvedValue("link-token"),
    exchangePublicToken: vi
      .fn()
      .mockResolvedValue({ accessToken: "access-token", itemId: "item-guard" }),
    getAccounts: vi.fn().mockResolvedValue([
      {
        accountId: "guard-account",
        balanceCurrent: 10,
        currencyCode: "USD",
        name: "Guard checking",
        officialName: null,
      },
    ]),
    getHostedLinkResult: vi.fn(async (linkToken: string) => ({
      publicTokens: [linkToken.replace("fixture-link-", "")],
    })),
    getItem: vi.fn().mockResolvedValue({ itemId: "item-guard" }),
    syncTransactions: async () => ({
      added: [],
      hasMore: false,
      modified: [],
      nextCursor: "unused",
      removed: [],
      transactionsUpdateStatus: null,
    }),
    validateCredentials: async () => undefined,
    ...overrides,
  };
}

describe.sequential("finance service guards and scoped maintenance", { timeout: 60_000 }, () => {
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
    await database.close();
    await container.stop();
  });

  async function makeOwner(label: string) {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: label,
        email: `${label.toLowerCase().replaceAll(" ", "-")}-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    return user.id;
  }

  // Bank sign-in runs only from a live user session with a server-issued Link intent.
  async function signIn(ownerId: string) {
    const principal = userPrincipal(ownerId);
    await database.db
      .insert(sessions)
      .values({
        expiresAt: new Date("2032-01-01"),
        id: principal.sessionId ?? ownerId,
        tokenHash: crypto.randomUUID(),
        userId: ownerId,
      })
      .onConflictDoNothing();
    return principal;
  }

  async function directIntent(ownerId: string, publicToken: string) {
    const principal = await signIn(ownerId);
    return issueDirectLinkIntent(database.db, principal, now, `fixture-link-${publicToken}`, key);
  }

  function financeService(options: Partial<Parameters<typeof createFinanceService>[0]> = {}) {
    return createFinanceService({ db: database.db, now: () => now, ...options });
  }

  async function seedLedger(label: string) {
    const ownerId = await makeOwner(label);
    const service = financeService();
    const context = { principal: userPrincipal(ownerId), requestId: `${label}-seed` };
    const account = await service.createAccount(
      {
        balance: 1_000,
        currencyCode: "USD",
        institution: "Bank",
        kind: "cash",
        name: "Checking",
        provider: "manual",
      },
      context,
    );
    const create = async (
      merchant: string,
      amount: number,
      date: string,
      category: string | null,
    ) => {
      const created = await service.createTransaction(
        {
          accountId: account.id,
          amount,
          category,
          categoryConfidence: category ? 1 : null,
          date,
          direction: "expense",
          merchant,
          notes: null,
        },
        context,
      );
      if (category) return created;
      // Uncategorized evidence waits for review, as provider imports do.
      const [flagged] = await database.db
        .update(financeTransactions)
        .set({ needsReview: true })
        .where(eq(financeTransactions.id, created.id))
        .returning();
      return { ...created, updatedAt: flagged?.updatedAt.toISOString() ?? created.updatedAt };
    };
    return { account, context, create, ownerId, service };
  }

  function reviewedCreateBudget(
    service: ReturnType<typeof createFinanceService>,
    input: Parameters<ReturnType<typeof createFinanceService>["createBudget"]>[0],
    context: { principal: Principal; requestId: string },
  ) {
    return database.db.transaction((tx) =>
      service.createBudget(
        input,
        {
          ...context,
          financeBudgetApproval: {
            fingerprint: financeActionFingerprint("budget_plan", input),
            principal: context.principal,
            reviewId: context.requestId,
          },
        },
        tx,
      ),
    );
  }

  it("validates every maintenance scope shape before reconciling transfers", async () => {
    const { account, create, ownerId, service } = await seedLedger("Scoped transfers");
    const inside = await create("Window Grocer", 20, "2026-07-10", null);
    await create("Outside Grocer", 30, "2026-06-01", null);
    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });
    const [review] = await database.db
      .select()
      .from(financeReviewCases)
      .where(
        and(
          eq(financeReviewCases.userId, ownerId),
          eq(financeReviewCases.transactionId, inside.id),
        ),
      );
    if (!review) throw new Error("Scoped review fixture was not created.");

    for (const scope of [
      { end: "2026-07-31", start: "2026-07-01", type: "window" as const },
      { entityType: "finance_transaction", id: inside.id, type: "target" as const },
      { entityType: "finance_account", id: account.id, type: "target" as const },
      { entityType: "finance_review_case", id: review.id, type: "target" as const },
    ]) {
      await expect(service.reconcileTransfersForUser(ownerId, scope)).resolves.toEqual({
        paired: 0,
        transfers: 0,
      });
      await expect(service.reconcileExactTransfersForUser(ownerId, scope)).resolves.toEqual({
        paired: 0,
        transfers: 0,
      });
    }
    await expect(
      service.reconcileTransfersForUser(ownerId, {
        entityType: "finance_goal",
        id: crypto.randomUUID(),
        type: "target",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.reconcileTransfersForUser(ownerId, {
        entityType: "finance_review_case",
        id: crypto.randomUUID(),
        type: "target",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  describe("settling what nohmi already knows", () => {
    const everything = { type: "all_outstanding" as const };
    async function ledger(label: string) {
      const { account, ownerId, service } = await seedLedger(label);
      const [card] = await database.db
        .insert(financeAccounts)
        .values({
          balance: 0,
          currencyCode: "USD",
          institution: "Card",
          kind: "debt",
          name: "Everyday card",
          provider: "plaid",
          providerType: "credit",
          status: "connected",
          userId: ownerId,
        })
        .returning();
      if (!card) throw new Error("Missing card");
      const add = async (value: Partial<typeof financeTransactions.$inferInsert>) => {
        const [row] = await database.db
          .insert(financeTransactions)
          .values({
            accountId: account.id,
            amount: 1_800,
            category: "Transfers",
            categorySource: "provider",
            currencyCode: "USD",
            direction: "expense",
            merchant: "Corner Slice",
            needsReview: true,
            providerDirection: value.direction === "income" ? "income" : "expense",
            transactionDate: "2026-07-01",
            userId: ownerId,
            ...value,
          })
          .returning();
        if (!row) throw new Error("Missing transaction");
        return row;
      };
      const ask = (transactionId: string, reason: "low_confidence" | "possible_transfer") =>
        database.db
          .insert(financeReviewCases)
          .values({ reason, status: "open", transactionId, userId: ownerId });
      const settle = () =>
        service.reconcileExactTransfersForUser(ownerId, everything, {
          principal: { ...userPrincipal(ownerId), actorType: "agent" },
          requestId: "maintenance:test:reconcile",
        });
      const read = async (id: string) => {
        const [row] = await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, id));
        const open = await database.db
          .select()
          .from(financeReviewCases)
          .where(
            and(eq(financeReviewCases.transactionId, id), eq(financeReviewCases.status, "open")),
          );
        return { ...row, open: open.length };
      };
      return { account, add, ask, card, ownerId, read, service, settle };
    }

    it("applies a confirmed merchant rule to transactions that were already waiting", async () => {
      const { add, ask, card, ownerId, read, service, settle } = await ledger("Waiting rules");
      await database.db
        .insert(financeCategoryRules)
        .values({ category: "Dining", merchantNormalized: "corner slice", userId: ownerId });
      const waiting = await add({ category: "GENERAL_SERVICES" });
      await ask(waiting.id, "low_confidence");
      // The bank called this purchase a transfer, and nothing pairs with it.
      const mislabelled = await add({
        amount: 1_900,
        direction: "transfer",
        providerCategory: "TRANSFER_OUT",
        reconciliationStatus: "candidate",
      });
      await ask(mislabelled.id, "possible_transfer");
      // This one has a matching deposit elsewhere, so it may really be a transfer.
      const paired = await add({
        amount: 2_000,
        providerCategory: "TRANSFER_OUT",
        reconciliationStatus: "candidate",
      });
      await add({
        accountId: card.id,
        amount: 2_000,
        direction: "income",
        merchant: "Deposit",
        providerCategory: "TRANSFER_IN",
        reconciliationStatus: "candidate",
      });
      const decided = await add({
        amount: 2_100,
        category: "Groceries",
        categoryDecidedAt: now,
        categorySource: "user",
      });
      await settle();
      const settled = {
        category: "Dining",
        categorySource: "rule",
        direction: "expense",
        needsReview: false,
        open: 0,
        reconciliationStatus: "not_applicable",
      };
      expect(await read(waiting.id)).toMatchObject(settled);
      expect(await read(mislabelled.id)).toMatchObject(settled);
      expect(await read(paired.id)).toMatchObject({ category: "Transfers", needsReview: true });
      expect(await read(decided.id)).toMatchObject({ category: "Groceries", needsReview: true });
      // The next account sync leaves it settled.
      await service.reconcileTransfersForUser(ownerId, everything);
      expect(await read(mislabelled.id)).toMatchObject(settled);
    });

    it("links a card payment to its only matching receipt, up to six days later", async () => {
      const { add, ask, card, read, settle } = await ledger("Card payments");
      const payment = (amount: number, transactionDate = "2026-07-01") =>
        add({
          amount,
          category: "LOAN_PAYMENTS",
          merchant: "Card epayment",
          providerCategory: "LOAN_PAYMENTS",
          providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
          reconciliationStatus: "candidate",
          transactionDate,
        });
      const receipt = (amount: number, transactionDate: string) =>
        add({
          accountId: card.id,
          amount,
          category: "LOAN_PAYMENTS",
          direction: "income",
          merchant: "Payment thank you",
          providerCategory: "LOAN_PAYMENTS",
          providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
          reconciliationStatus: "candidate",
          transactionDate,
        });
      const sent = await payment(50_000);
      const received = await receipt(50_000, "2026-07-07");
      await ask(sent.id, "possible_transfer");
      // Two payments of one amount could each be the receipt's.
      const either = [await payment(70_000), await payment(70_000, "2026-07-02")];
      await receipt(70_000, "2026-07-03");
      await expect(settle()).resolves.toMatchObject({ paired: 1 });
      for (const row of [sent, received])
        expect(await read(row.id)).toMatchObject({
          needsReview: false,
          open: 0,
          reconciliationStatus: "matched",
        });
      for (const row of either) expect(await read(row.id)).toMatchObject({ needsReview: true });
      await expect(settle()).resolves.toMatchObject({ paired: 0 });
    });

    it("counts older payments to people as money out or in, and keeps the question", async () => {
      const { add, ask, read, settle } = await ledger("Payments to people");
      const app = (amount: number, providerDirection: "expense" | "income") =>
        add({
          amount,
          direction: "transfer",
          merchant: "Venmo",
          providerCategory: providerDirection === "income" ? "TRANSFER_IN" : "TRANSFER_OUT",
          providerDirection,
          reconciliationStatus: "candidate",
          transactionDate: "2026-06-01",
        });
      const sent = await app(3_100, "expense");
      const received = await app(3_200, "income");
      await ask(sent.id, "possible_transfer");
      await settle();
      expect(await read(sent.id)).toMatchObject({
        direction: "expense",
        needsReview: true,
        open: 1,
      });
      expect(await read(received.id)).toMatchObject({ direction: "income" });
    });

    it("links the two sides of a move inside one bank, and leaves two banks alone", async () => {
      const { account, add, ask, card, ownerId, read, settle } = await ledger("Own accounts");
      const [item] = await database.db
        .insert(financeProviderItems)
        .values({
          encryptedCredentials: { ciphertext: "synthetic", iv: "iv", tag: "tag", version: 1 },
          provider: "plaid",
          providerItemId: `own-accounts-${ownerId}`,
          userId: ownerId,
        })
        .returning();
      if (!item) throw new Error("Missing provider item");
      const connect = (id: string) =>
        database.db
          .update(financeAccounts)
          .set({
            kind: "cash",
            provider: "plaid",
            providerItemId: item.providerItemId,
            providerItemRecordId: item.id,
            providerType: "depository",
          })
          .where(eq(financeAccounts.id, id));
      await connect(account.id);
      const sent = await add({
        amount: 4_000,
        merchant: "To Holiday Vault",
        providerCategory: "TRANSFER_OUT",
        reconciliationStatus: "candidate",
      });
      const received = await add({
        accountId: card.id,
        amount: 4_000,
        direction: "income",
        merchant: "From Savings - 0000",
        providerCategory: "TRANSFER_IN",
        reconciliationStatus: "candidate",
      });
      await ask(sent.id, "possible_transfer");
      await ask(received.id, "possible_transfer");
      await expect(settle()).resolves.toMatchObject({ paired: 0 });
      await connect(card.id);
      await expect(settle()).resolves.toMatchObject({ paired: 1 });
      for (const row of [sent, received])
        expect(await read(row.id)).toMatchObject({
          needsReview: false,
          open: 0,
          reconciliationStatus: "matched",
        });
    });

    it("links a returned wire to the payment it brought back", async () => {
      const { add, ask, ownerId, read, settle } = await ledger("Returned wires");
      const wire = (amount: number) =>
        add({
          amount,
          direction: "transfer",
          providerCategory: "TRANSFER_OUT",
          reconciliationStatus: "candidate",
        });
      const back = (amount: number) =>
        add({
          amount,
          direction: "transfer",
          merchant: "Returned Outgoing Wire",
          providerCategory: "TRANSFER_IN",
          providerDirection: "income",
          reconciliationStatus: "candidate",
          transactionDate: "2026-07-03",
        });
      const sent = await wire(30_000);
      const returned = await back(30_000);
      await ask(sent.id, "possible_transfer");
      await ask(returned.id, "possible_transfer");
      const unexplained = await back(40_000);
      await expect(settle()).resolves.toMatchObject({ paired: 1 });
      for (const row of [sent, returned])
        expect(await read(row.id)).toMatchObject({
          needsReview: false,
          open: 0,
          reconciliationStatus: "matched",
        });
      expect(await read(unexplained.id)).toMatchObject({ needsReview: true });
      await expect(
        database.db
          .select({ relationship: financeTransactionRelationships.relationship })
          .from(financeTransactionRelationships)
          .where(eq(financeTransactionRelationships.userId, ownerId)),
      ).resolves.toEqual([{ relationship: "reversal" }]);
    });
  });

  it("refreshes questions only for the requested maintenance scope", async () => {
    const { account, create, ownerId, service } = await seedLedger("Scoped questions");
    const july = await create("Corner Market", 25, "2026-07-12", null);
    const june = await create("Corner Market", 26, "2026-06-12", null);
    const openReviews = async () =>
      database.db
        .select({ transactionId: financeReviewCases.transactionId })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.userId, ownerId));

    await service.refreshMaintenanceQuestionsForUser(ownerId, {
      end: "2026-07-31",
      start: "2026-07-01",
      type: "window",
    });
    expect((await openReviews()).map((row) => row.transactionId)).toEqual([july.id]);

    await service.refreshMaintenanceQuestionsForUser(ownerId, {
      entityType: "finance_transaction",
      id: june.id,
      type: "target",
    });
    expect((await openReviews()).map((row) => row.transactionId).sort()).toEqual(
      [july.id, june.id].sort(),
    );
    const [julyReview] = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, july.id));
    if (!julyReview) throw new Error("July review missing.");
    for (const scope of [
      { entityType: "finance_account", id: account.id, type: "target" as const },
      { entityType: "finance_review_case", id: julyReview.id, type: "target" as const },
    ]) {
      await service.refreshMaintenanceQuestionsForUser(ownerId, scope);
    }
    await expect(openReviews()).resolves.toHaveLength(2);
    await expect(
      service.refreshMaintenanceQuestionsForUser(ownerId, {
        entityType: "finance_goal",
        id: crypto.randomUUID(),
        type: "target",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("flags posted duplicates without a maintenance claim and keeps them out of category review", async () => {
    const { create, ownerId, service } = await seedLedger("Duplicate questions");
    const first = await create("Twin Cafe", 9, "2026-07-11", "Dining");
    const second = await create("Twin Cafe", 9, "2026-07-11", "Dining");

    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });

    const reviews = await database.db
      .select({
        reason: financeReviewCases.reason,
        transactionId: financeReviewCases.transactionId,
      })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, ownerId));
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ reason: "possible_duplicate" });
    expect([first.id, second.id]).toContain(reviews[0]?.transactionId);
  });

  it("resolves account ownership for synchronization and cash-flow scopes", async () => {
    const { account, create, ownerId, service } = await seedLedger("Scoped sync");
    const item = await create("Scoped Bakery", 7, "2026-07-14", null);
    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });
    const [review] = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, item.id));
    if (!review) throw new Error("Scoped sync review missing.");

    for (const scope of [
      { entityType: "finance_transaction", id: item.id, type: "target" as const },
      { entityType: "finance_review_case", id: review.id, type: "target" as const },
      { end: "2026-07-31", start: "2026-07-01", type: "window" as const },
    ]) {
      await expect(service.syncDueAccountsForUser(ownerId, scope)).resolves.toMatchObject({
        failed: 0,
      });
    }
    await database.db
      .update(financeAccounts)
      .set({ nextSyncAt: null, syncState: "stale" })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      service.syncDueAccountsForUser(ownerId, {
        entityType: "finance_account",
        id: account.id,
        type: "target",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.refreshCashflowForUser(ownerId, {
        end: "2026-07-31",
        start: "2026-07-01",
        type: "window",
      }),
    ).resolves.toEqual({ refreshed: false });
    await expect(
      service.refreshCashflowForUser(ownerId, { type: "all_outstanding" }),
    ).resolves.toEqual({ refreshed: true });
  });

  it("rejects invalid transaction breakdowns before replacing allocations", async () => {
    const { create, ownerId, service } = await seedLedger("Breakdown guards");
    const context = { principal: userPrincipal(ownerId), requestId: "breakdown-guards" };
    const categories = await service.listCategories(ownerId);
    const dining = categories.find((category) => category.name === "Dining");
    const groceries = categories.find((category) => category.name === "Groceries");
    if (!dining || !groceries) throw new Error("Default categories missing.");
    const posted = await create("Mixed Store", 40, "2026-07-15", null);
    const breakdown = (
      overrides: Partial<Parameters<typeof service.setTransactionBreakdown>[1]> = {},
    ) => ({
      allocations: [
        { amount: 25, categoryId: dining.id, rationale: "Lunch.", treatment: "personal" as const },
        {
          amount: 15,
          categoryId: groceries.id,
          rationale: "Food.",
          treatment: "personal" as const,
        },
      ],
      expectedTransactionUpdatedAt: posted.updatedAt,
      rationale: "Mixed basket.",
      ...overrides,
    });

    await expect(
      service.setTransactionBreakdown(posted.id, breakdown(), {
        principal: agentPrincipal(ownerId),
        requestId: "agent-breakdown",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({
          allocations: [
            {
              amount: 40,
              categoryId: crypto.randomUUID(),
              rationale: "Unknown.",
              treatment: "personal",
            },
          ],
        }),
        context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({
          allocations: [
            { amount: 30, categoryId: dining.id, rationale: "Short.", treatment: "personal" },
          ],
        }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Transaction allocation amounts must sum exactly to the transaction amount.",
    });
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({ futureRule: { categoryId: dining.id, rationale: "Always dining." } }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("single-category breakdown"),
    });
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({
          allocations: [
            { amount: 40, categoryId: dining.id, rationale: "All dining.", treatment: "personal" },
          ],
          futureRule: { categoryId: dining.id, rationale: "Always dining." },
        }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("not eligible for a reusable category rule"),
    });
    await database.db
      .update(financeTransactions)
      .set({ merchantId: null, updatedAt: now })
      .where(eq(financeTransactions.id, posted.id));
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({
          allocations: [
            { amount: 40, categoryId: dining.id, rationale: "All dining.", treatment: "personal" },
          ],
          expectedTransactionUpdatedAt: now.toISOString(),
          futureRule: { categoryId: dining.id, rationale: "Always dining." },
        }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("needs an identified merchant"),
    });
    await database.db
      .update(financeTransactions)
      .set({ pending: true, updatedAt: now })
      .where(eq(financeTransactions.id, posted.id));
    await expect(
      service.setTransactionBreakdown(
        posted.id,
        breakdown({ expectedTransactionUpdatedAt: now.toISOString() }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Pending transactions cannot receive a final breakdown.",
    });
    await expect(
      database.db
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.userId, ownerId),
            eq(auditEvents.action, "finance.transaction_breakdown_set"),
          ),
        ),
    ).resolves.toEqual([]);
  });

  it("guards direct transaction edits by actor, revision and pending state", async () => {
    const { create, ownerId, service } = await seedLedger("Transaction edit guards");
    const context = { principal: userPrincipal(ownerId), requestId: "edit-guards" };
    const posted = await create("Guarded Store", 12, "2026-07-16", null);

    await expect(
      service.updateTransaction(
        posted.id,
        { category: "Dining" },
        { financePreparedAction: true, principal: agentPrincipal(ownerId), requestId: "agent" },
      ),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "Agent transaction categorization requires an explicitly prepared Finance action.",
    });
    await expect(
      service.updateTransaction(
        posted.id,
        { category: "Dining" },
        { principal: agentPrincipal(ownerId), requestId: "agent" },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });

    const renamed = await service.updateTransaction(
      posted.id,
      { category: "Brand New Custom Category" },
      context,
    );
    expect(renamed).toMatchObject({ category: "Brand New Custom Category" });
    await expect(
      database.db
        .select({ categoryName: financeClassificationDecisions.categoryName })
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, posted.id)),
    ).resolves.toEqual([{ categoryName: "Brand New Custom Category" }]);

    await database.db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, posted.id));
    await expect(
      service.updateTransaction(posted.id, { category: "Dining", learnMerchant: true }, context),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Pending transactions cannot create permanent categorization evidence.",
    });
  });

  it("requires an owned bucket, category and membership for bucketed budgets", async () => {
    const ownerId = await makeOwner("Bucket budgets");
    const service = financeService();
    const context = { principal: userPrincipal(ownerId), requestId: "bucket-budget" };
    await service.createCategory({ name: "Dining" }, context);
    const persisted = await database.db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, ownerId));
    const dining = persisted.find((category) => category.name === "Dining");
    const groceries = persisted.find((category) => category.name === "Groceries");
    if (!dining || !groceries) throw new Error("Categories missing.");
    const [taxonomy] = await database.db
      .insert(financeBudgetTaxonomies)
      .values({ name: "My budget", userId: ownerId })
      .returning();
    if (!taxonomy) throw new Error("Taxonomy missing.");
    const [bucket] = await database.db
      .insert(financeBudgetBuckets)
      .values({ name: "Food", taxonomyId: taxonomy.id, userId: ownerId })
      .returning();
    if (!bucket) throw new Error("Bucket missing.");
    await database.db.insert(financeBudgetBucketCategories).values({
      bucketId: bucket.id,
      categoryId: dining.id,
      taxonomyId: taxonomy.id,
      userId: ownerId,
    });

    await expect(
      reviewedCreateBudget(
        service,
        { bucketId: crypto.randomUUID(), category: "Dining", limit: 100, month: "2026-07" },
        context,
      ),
    ).rejects.toMatchObject({ code: "not_found", message: "The budget bucket was not found." });
    await expect(
      reviewedCreateBudget(
        service,
        { bucketId: bucket.id, category: "Nonexistent spend", limit: 100, month: "2026-07" },
        context,
      ),
    ).rejects.toMatchObject({ code: "not_found", message: "The budget category was not found." });
    await expect(
      reviewedCreateBudget(
        service,
        { bucketId: bucket.id, category: "groceries", limit: 100, month: "2026-07" },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "The budget category is not in that bucket.",
    });
    await expect(
      reviewedCreateBudget(
        service,
        { bucketId: bucket.id, category: "dining", limit: 100, month: "2026-07" },
        context,
      ),
    ).resolves.toMatchObject({ category: "Dining", limit: 100, month: "2026-07" });
  });
  it("reports receipt evidence status from the mail search result count", async () => {
    const { create, ownerId } = await seedLedger("Receipt evidence");
    const purchase = await create("Receipt Shop", 18, "2026-07-12", "Shopping");
    const match = (sourceId: string) => ({
      date: "2026-07-12",
      fields: ["merchant", "amount"] as Array<"merchant" | "amount" | "date">,
      sourceId,
    });
    const results = [[match("mail-1")], [match("mail-1"), match("mail-2")], []];
    const searchReceiptCandidates = vi.fn(async () => results.shift() ?? []);
    const searching = financeService({ searchReceiptCandidates });
    const principal: Principal = {
      ...(await signIn(ownerId)),
      scopes: new Set(["finances:read", "mail:read"]),
    };
    const [mailbox] = await database.db
      .insert(calendarAccounts)
      .values({ label: "Receipts", mailEnabled: true, provider: "google", userId: ownerId })
      .returning();
    if (!mailbox) throw new Error("Mailbox fixture missing.");
    const input = { mailAccountIds: [mailbox.id], searchMail: true, windowDays: 3 };

    // Text matches are evidence to review, never a calibrated confidence.
    await expect(searching.reviewReceipt(principal, purchase.id, input)).resolves.toMatchObject({
      evidence: { confidence: 0, nextAction: "review_evidence", status: "matched" },
    });
    await expect(searching.reviewReceipt(principal, purchase.id, input)).resolves.toMatchObject({
      evidence: { confidence: 0, nextAction: "ask_person", status: "conflicting" },
    });
    await expect(searching.reviewReceipt(principal, purchase.id, input)).resolves.toMatchObject({
      evidence: { confidence: 0, matches: [], nextAction: "ask_person", status: "no_match" },
    });
    expect(searchReceiptCandidates).toHaveBeenCalledWith(ownerId, {
      amountCents: 1_800,
      currencyCode: "USD",
      from: "2026-07-09",
      mailAccountIds: [mailbox.id],
      merchant: "Receipt Shop",
      to: "2026-07-12",
    });
    await expect(
      financeService().reviewReceipt(principal, purchase.id, input),
    ).resolves.toMatchObject({ evidence: { status: "unavailable" } });
    await expect(
      searching.reviewReceipt(principal, purchase.id, { searchMail: false, windowDays: 3 }),
    ).resolves.toMatchObject({ evidence: { status: "not_requested" } });
    await expect(
      searching.reviewReceipt(userPrincipal(ownerId), purchase.id, input),
    ).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(calendarAccounts)
      .set({ mailEnabled: false })
      .where(eq(calendarAccounts.id, mailbox.id));
    await expect(searching.reviewReceipt(principal, purchase.id, input)).resolves.toMatchObject({
      evidence: { status: "mail_disabled" },
    });
  });

  it("saves housing cost and every pay cadence in the payroll profile", async () => {
    const { account, ownerId, service } = await seedLedger("Payroll cadence");
    const context = { principal: userPrincipal(ownerId), requestId: "payroll-cadence" };
    const base = {
      effectiveDate: "2026-07-01",
      employer: "Acme",
      employmentType: "full_time" as const,
      expectedNetPay: 2_000,
      grossAnnualIncome: 96_000,
      nextPayday: "2026-07-31",
      payAccountId: account.id,
      role: "Engineer",
    };

    await expect(
      service.updateProfile(
        { ...base, monthlyHousingCost: 1_800, payFrequency: "semimonthly" },
        context,
      ),
    ).resolves.toMatchObject({ monthlyHousingCost: 1_800, payFrequency: "semimonthly" });
    await expect(
      service.updateProfile(
        { ...base, monthlyHousingCost: 1_900, payFrequency: "weekly" },
        context,
      ),
    ).resolves.toMatchObject({ monthlyHousingCost: 1_900, payFrequency: "weekly" });
    await expect(service.getProfile(ownerId)).resolves.toMatchObject({
      monthlyHousingCost: 1_900,
      payFrequency: "weekly",
    });
    await expect(service.getProfile(crypto.randomUUID())).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(service.getGuidedSetupContext(crypto.randomUUID())).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("stores Finance attention timing and refuses agent guidance activation without authority", async () => {
    const { account, create, ownerId, service } = await seedLedger("Attention timing");
    const context = { principal: userPrincipal(ownerId), requestId: "attention-timing" };
    const purchase = await create("Timed Store", 31, "2026-07-13", "Shopping");

    const item = await service.upsertAttentionItem(
      purchase.id,
      {
        expiresAt: "2026-07-30T00:00:00.000Z",
        importance: "high",
        kind: "upcoming",
        occursAt: "2026-07-25T15:00:00.000Z",
        summary: "A refund window closes soon.",
        title: "Refund window",
      },
      context,
    );
    expect(item).toMatchObject({
      expiresAt: "2026-07-30T00:00:00.000Z",
      occursAt: "2026-07-25T15:00:00.000Z",
    });
    await expect(
      database.db
        .select({ occursAt: attentionItems.occursAt })
        .from(attentionItems)
        .where(eq(attentionItems.id, item.id)),
    ).resolves.toEqual([{ occursAt: new Date("2026-07-25T15:00:00.000Z") }]);
    expect(service.plaidEnvironment()).toBeNull();
    expect(financeService({ plaidEnvironment: "sandbox" }).plaidEnvironment()).toBe("sandbox");
    await expect(
      service.validateProfileSources(database.db, ownerId, [account.id], "active", "agent"),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses Plaid credential work without usable stored credentials", async () => {
    const ownerId = await makeOwner("Plaid guards");
    const context = { principal: userPrincipal(ownerId), requestId: "plaid-guards" };
    const plaid = fakePlaid();
    const keyed = financeService({ encryptionKey: key, plaid });
    const keyless = financeService({ plaid });

    await expect(
      keyless.exchangePlaidToken(
        {
          institution: null,
          intentId: crypto.randomUUID(),
          metadata: {
            accounts: [{ mask: "0001", name: "Fresh checking" }],
            institutionId: "ins_1",
          },
          publicToken: "public-token",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    expect(plaid.exchangePublicToken).not.toHaveBeenCalled();

    const [account] = await keyed.exchangePlaidToken(
      {
        institution: "Guard Bank",
        intentId: await directIntent(ownerId, "guard-token"),
        publicToken: "guard-token",
      },
      context,
    );
    if (!account) throw new Error("Plaid guard account missing.");
    const authorization = await loadFinanceAuthorization({
      db: database.db,
      principal: userPrincipal(ownerId),
      requestId: "plaid-guards-reconnect",
    });

    await expect(keyless.createPlaidLinkToken(context.principal, account.id)).rejects.toMatchObject(
      {
        code: "conflict",
        message: "This bank connection needs recovery before reconnecting.",
      },
    );
    await expect(
      keyless.completePlaidReconnect(
        account.id,
        { idempotencyKey: crypto.randomUUID() },
        authorization,
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    await database.db
      .update(financeAccounts)
      .set({
        syncClaimExpiresAt: new Date("2026-07-19T13:00:00.000Z"),
        syncClaimId: crypto.randomUUID(),
      })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      keyed.completePlaidReconnect(
        account.id,
        { idempotencyKey: crypto.randomUUID() },
        authorization,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "This bank connection is synchronizing. Retry reconnect completion shortly.",
    });
    await database.db
      .update(financeAccounts)
      .set({ syncClaimExpiresAt: null, syncClaimId: null })
      .where(eq(financeAccounts.id, account.id));
    await database.db
      .update(financeProviderItems)
      .set({ encryptedCredentials: encryptJson({ accessToken: "" }, key) })
      .where(eq(financeProviderItems.userId, ownerId));
    await expect(keyed.createPlaidLinkToken(context.principal, account.id)).rejects.toMatchObject({
      code: "conflict",
      message: "This bank connection needs recovery before reconnecting.",
    });
    await expect(
      keyed.completePlaidReconnect(
        account.id,
        { idempotencyKey: crypto.randomUUID() },
        authorization,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "This bank connection needs recovery before reconnecting.",
    });
    expect(plaid.getItem).not.toHaveBeenCalled();

    await database.db
      .update(financeProviderItems)
      .set({
        syncClaimExpiresAt: new Date(Date.now() + 60 * 60 * 1_000),
        syncClaimGeneration: 1,
        syncClaimId: crypto.randomUUID(),
        syncClaimOwner: "other-runtime",
        syncClaimStartedAt: new Date(),
      })
      .where(eq(financeProviderItems.userId, ownerId));
    await expect(keyed.deleteAccount(account.id, context)).rejects.toMatchObject({
      code: "conflict",
      message: "The Plaid connection is synchronizing. Retry account deletion after it finishes.",
    });
  });

  it("deletes failing manual accounts and refuses deletion while guidance approval is corrupt", async () => {
    const { account, ownerId, service } = await seedLedger("Account deletion");
    const context = { principal: userPrincipal(ownerId), requestId: "account-deletion" };
    const retrying = await service.createAccount(
      { balance: 5, institution: "Bank", kind: "cash", name: "Retrying", provider: "manual" },
      context,
    );
    await database.db
      .update(financeAccounts)
      .set({
        nextSyncAt: new Date("2026-07-20T00:00:00.000Z"),
        syncError: "Temporary provider failure.",
        syncErrorCategory: "temporary",
        syncErrorCode: "provider_unavailable",
        syncRecovery: "automatic",
        syncState: "retrying",
        syncFailureCount: 2,
      })
      .where(eq(financeAccounts.id, retrying.id));
    await database.db
      .update(financeAccounts)
      .set({
        nextSyncAt: null,
        syncError: "Temporary provider failure.",
        syncErrorCategory: "temporary",
        syncErrorCode: "provider_unavailable",
        syncRecovery: "automatic",
        syncState: "retrying",
        syncFailureCount: 1,
      })
      .where(eq(financeAccounts.id, account.id));

    await expect(service.deleteAccount(retrying.id, context)).resolves.toBeUndefined();
    await expect(
      database.db.select().from(financeAccounts).where(eq(financeAccounts.id, retrying.id)),
    ).resolves.toEqual([]);

    // The stored snapshot satisfies the table constraint but not the profile contract.
    const [profile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "finances",
        instructions: [],
        objective: "Keep spending steady.",
        preferences: {},
        sourceContexts: [],
        status: "draft",
        summary: "Draft guidance.",
        userId: ownerId,
      })
      .returning();
    if (!profile) throw new Error("Profile fixture missing.");
    const profileId = profile.id;
    await database.db.insert(domainProfileApprovals).values({
      approvedAt: now,
      approvedByUserId: ownerId,
      domain: "finances",
      // A truncated snapshot, as left by a corrupt legacy write.
      profile: {
        domain: "finances",
        id: profileId,
        status: "active",
        version: 1,
      } as unknown as typeof domainProfileApprovals.$inferInsert.profile,
      profileId,
      profileVersion: 1,
      userId: ownerId,
    });
    await expect(service.deleteAccount(account.id, context)).rejects.toMatchObject({
      code: "conflict",
      message: "Finance guidance approval integrity must be restored before deleting this account.",
    });
    await expect(
      database.db.select().from(financeAccounts).where(eq(financeAccounts.id, account.id)),
    ).resolves.toHaveLength(1);
  });

  it("validates Finance rule management requests", async () => {
    const ownerId = await makeOwner("Rule guards");
    const service = financeService();
    const context = {
      actorId: ownerId,
      actorType: "user" as const,
      bypassEnabled: false,
      canMutate: true,
      canSelfApprove: false,
      requestId: "rule-guards",
      userId: ownerId,
    };

    // A rule change must confirm the preview the person saw.
    await expect(
      service.manageFinanceRule(
        {
          category: "Dining",
          idempotencyKey: crypto.randomUUID(),
          merchant: "Coffee",
          operation: "create",
          rulePreviewRevision: "stale-preview",
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "Preview the current merchant rule and its matches before confirming this change.",
    });
    // An empty category still previews, but cannot be saved as a rule.
    const emptyCategory = { category: "", merchant: "Coffee", operation: "create" as const };
    const preview = await service.previewFinanceRule(ownerId, emptyCategory);
    await expect(
      service.manageFinanceRule(
        {
          ...emptyCategory,
          idempotencyKey: crypto.randomUUID(),
          rulePreviewRevision: preview.revision,
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "A merchant and category are required.",
    });
    await expect(
      service.manageFinanceRule(
        {
          idempotencyKey: crypto.randomUUID(),
          operation: "remove",
          ruleId: crypto.randomUUID(),
          rulePreviewRevision: "stale-preview",
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("marks budget pace neutral when spending tracks plan and ignores other months", async () => {
    const { create, ownerId, service } = await seedLedger("Neutral pace");
    const context = { principal: userPrincipal(ownerId), requestId: "neutral-pace" };
    await reviewedCreateBudget(
      service,
      { category: "Dining", limit: 310, month: "2026-07" },
      context,
    );
    await reviewedCreateBudget(
      service,
      { category: "Dining", limit: 50, month: "2025-01" },
      context,
    );
    await create("Pace Diner", 190, "2026-07-19", "Dining");

    const pace = await service.getBudgetPace(ownerId, "week");

    expect(pace.cells).toContainEqual(
      expect.objectContaining({ date: "2026-07-19", planned: 190, spent: 190, status: "neutral" }),
    );
  });

  it("bounds non-finite maintenance batch limits", async () => {
    const service = financeService();
    await expect(service.initializeSyncHealth(Number.NaN)).resolves.toMatchObject({
      complete: true,
    });
    await expect(service.backfillTransactionAllocations(0)).resolves.toMatchObject({
      claimed: true,
    });
    await expect(service.backfillSetupIntegrity(Number.POSITIVE_INFINITY)).resolves.toMatchObject({
      claimed: true,
    });
  });
  async function maintenanceRun(ownerId: string, scope: MaintenanceScope) {
    // A user has one open Finance run; settle earlier fixtures before opening another.
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
      .where(eq(workspaceMaintenanceRuns.userId, ownerId));
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        domain: "finances",
        leaseClaimId: crypto.randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
        rulebookVersion: "rules:v1",
        scope,
        status: "running",
        userId: ownerId,
      })
      .returning();
    if (!run) throw new Error("Maintenance run fixture missing.");
    return run.id;
  }

  const fingerprint = (ordinal: number) => `sha256:${ordinal.toString(16).padStart(64, "0")}`;

  async function stagePreparedItems(
    candidateId: string,
    items: Array<{
      actionKind: string;
      input: Record<string, unknown>;
      safeChanges?: Array<Record<string, unknown>>;
    }>,
  ) {
    if (items.length === 0) return;
    await database.db.insert(financeMaintenanceCandidateItems).values(
      items.map((item, ordinal) => ({
        actionKind: item.actionKind,
        candidateId,
        disposition: "prepared" as const,
        fingerprint: fingerprint(ordinal),
        ordinal,
        privatePayload: { actionKind: item.actionKind, assumptions: [], input: item.input },
        safeChanges: item.safeChanges ?? [],
      })),
    );
  }

  it("projects every prepared candidate action kind onto the scoped ledger", async () => {
    const { account, create, ownerId, service } = await seedLedger("Candidate overlay");
    const categories = await service.listCategories(ownerId);
    const dining = categories.find((category) => category.name === "Dining");
    if (!dining) throw new Error("Dining category missing.");
    const lunch = await create("Overlay Diner", 40, "2026-07-08", "Dining");
    const runId = await maintenanceRun(ownerId, {
      end: "2026-07-31",
      start: "2026-07-01",
      type: "window",
    });
    const prepared = await service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId });
    const unknownId = crypto.randomUUID();
    const transactionChange = { entityId: lunch.id, entityType: "finance_transaction" };
    await stagePreparedItems(prepared.candidateId, [
      { actionKind: "categorization", input: {} },
      {
        actionKind: "categorization",
        input: { decisions: [{ categoryId: unknownId, transactionId: lunch.id }] },
      },
      {
        actionKind: "transaction_breakdown",
        input: { allocations: [{ amount: 40, categoryId: dining.id, treatment: "personal" }] },
      },
      {
        actionKind: "transaction_breakdown",
        input: {
          allocations: [
            { amount: 30, categoryId: dining.id, treatment: "personal" },
            { amount: 10, categoryId: unknownId, treatment: "reimbursable" },
          ],
        },
        safeChanges: [transactionChange],
      },
      {
        actionKind: "reimbursement",
        input: { allocationId: unknownId, expectedAmount: 25, operation: "create" },
      },
      {
        actionKind: "reimbursement",
        input: { allocationId: unknownId, expectedAmount: 15, operation: "create" },
      },
      {
        actionKind: "reimbursement",
        input: { operation: "cancel", reimbursementId: "candidate:4" },
      },
      {
        actionKind: "reimbursement",
        input: { amount: 15, operation: "match_credit", reimbursementId: "candidate:5" },
      },
      { actionKind: "reimbursement", input: { operation: "answer_question" } },
      {
        actionKind: "budget_plan",
        input: { allocations: [{ categoryId: dining.id, limit: 100 }], month: "2026-03" },
      },
      {
        actionKind: "budget_plan",
        input: {
          allocations: [
            { categoryId: dining.id, limit: 120 },
            { categoryId: unknownId, limit: 80 },
          ],
          month: "2026-07",
          replace: false,
        },
      },
      {
        actionKind: "transaction",
        input: {
          accountId: account.id,
          amount: 99,
          category: null,
          date: "2026-09-01",
          direction: "expense",
        },
      },
      { actionKind: "transaction", input: { category: "Dining" } },
      { actionKind: "income_stream", input: { status: "paused" } },
      {
        actionKind: "profile",
        input: {
          effectiveDate: "2026-07-01",
          expectedNetPay: 3_000,
          grossAnnualIncome: 90_000,
          monthlyHousingCost: null,
          payFrequency: "monthly",
        },
      },
      {
        actionKind: "profile",
        input: {
          effectiveDate: "2026-07-01",
          expectedNetPay: null,
          grossAnnualIncome: null,
          monthlyHousingCost: 1_500,
          payFrequency: "monthly",
        },
      },
      { actionKind: "recurring_obligation", input: { status: "paused" } },
      { actionKind: "merchant", input: {} },
      { actionKind: "alert", input: {} },
    ]);

    await expect(
      service.finalizeMaintenanceCandidatePreparation({ runId, userId: ownerId }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate page ordinal changed.",
    });
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ nextOrdinal: 19 })
      .where(eq(financeMaintenanceCandidates.id, prepared.candidateId));
    const finalized = await service.finalizeMaintenanceCandidatePreparation({
      runId,
      userId: ownerId,
    });

    expect(finalized).toMatchObject({ prepared: 19, questions: 0 });
    await expect(
      service.getMaintenanceCandidate(ownerId, prepared.candidateId),
    ).resolves.toMatchObject({
      // Unknown categories are neither budgeted nor counted; the cancelled and fully
      // matched reimbursements leave nothing outstanding; the last profile has no pay.
      projection: {
        budgetActual: 30,
        budgetTotal: 120,
        grossCashSpending: 40,
        matchedReimbursementIncome: 15,
        monthlyCapacity: null,
        personalSpending: 40,
        profileExpectedNetIncome: null,
        reimbursementsOutstanding: 0,
        workItems: 2,
      },
      state: "ready_for_challenge",
    });
  });

  it("projects a confirmed twice-monthly bill, and the bill's own terms once a change is prepared", async () => {
    const { account, ownerId, service } = await seedLedger("Candidate schedules");
    const bills = await database.db
      .insert(financeRecurringObligations)
      .values(
        (["active", "needs_review"] as const).map((status) => ({
          accountId: account.id,
          amountTolerance: 0,
          cadence: "monthly" as const,
          confidence: 10_000,
          displayName: status,
          expectedAmount: 50_000,
          kind: "bill" as const,
          merchant: status,
          source: "user" as const,
          status,
          userId: ownerId,
        })),
      )
      .returning();
    await database.db.insert(financeRecurringScheduleVersions).values(
      bills.map((bill) => ({
        userId: ownerId,
        actorUserId: ownerId,
        obligationId: bill.id,
        sourceRevision: bill.revision,
        accountId: account.id,
        cadence: "semimonthly",
        semimonthlyDays: [1, 15],
        timezone: "UTC",
        anchorLocalDate: "2026-01-01",
        effectiveFrom: "2026-01-01",
        amountCents: 50_000,
        amountBasis: "fixed",
        currencyCode: "USD",
      })),
    );
    const waiting = bills.find((bill) => bill.status === "needs_review");
    if (!waiting) throw new Error("Waiting bill missing.");
    const runId = await maintenanceRun(ownerId, {
      end: "2026-07-31",
      start: "2026-07-01",
      type: "window",
    });
    const prepared = await service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId });
    await stagePreparedItems(prepared.candidateId, [
      {
        actionKind: "recurring_obligation",
        input: { status: "active" },
        safeChanges: [{ entityId: waiting.id, entityType: "finance_recurring_obligation" }],
      },
    ]);
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ nextOrdinal: 1 })
      .where(eq(financeMaintenanceCandidates.id, prepared.candidateId));
    await service.finalizeMaintenanceCandidatePreparation({ runId, userId: ownerId });

    // $500 twice for the confirmed bill, once for the one whose saved change outdates its schedule.
    await expect(
      service.getMaintenanceCandidate(ownerId, prepared.candidateId),
    ).resolves.toMatchObject({ projection: { recurringCommittedOutflow: 1_500 } });
  });

  it("projects target scopes, provider freshness and refuses unsupported prepared actions", async () => {
    const ownerId = await makeOwner("Candidate scopes");
    const context = { principal: userPrincipal(ownerId), requestId: "candidate-scopes" };
    const service = financeService({ encryptionKey: key, plaid: fakePlaid() });
    const [account] = await service.exchangePlaidToken(
      {
        institution: "Scope Bank",
        intentId: await directIntent(ownerId, "scope-token"),
        publicToken: "scope-token",
      },
      context,
    );
    if (!account) throw new Error("Connected account missing.");
    const [connected] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 2_500,
        direction: "expense",
        merchant: "Connected Grocer",
        pending: false,
        providerTransactionId: "provider-scope-1",
        transactionDate: "2026-07-09",
        userId: ownerId,
      })
      .returning();
    if (!connected) throw new Error("Connected transaction missing.");
    const finalize = async (scope: MaintenanceScope) => {
      const runId = await maintenanceRun(ownerId, scope);
      await service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId });
      return service.finalizeMaintenanceCandidatePreparation({ runId, userId: ownerId });
    };

    const byAccount = await finalize({
      entityType: "finance_account",
      id: account.id,
      type: "target",
    });
    const byTransaction = await finalize({
      entityType: "finance_transaction",
      id: connected.id,
      type: "target",
    });
    const byGoal = await finalize({
      entityType: "finance_goal",
      id: crypto.randomUUID(),
      type: "target",
    });
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: now, syncCursor: "cursor-after-sync" })
      .where(eq(financeProviderItems.userId, ownerId));
    const afterSync = await finalize({
      entityType: "finance_account",
      id: account.id,
      type: "target",
    });

    expect(byGoal.revision).not.toBe(byAccount.revision);
    expect(afterSync.revision).not.toBe(byAccount.revision);
    for (const candidate of [byAccount, byTransaction]) {
      await expect(
        service.getMaintenanceCandidate(ownerId, candidate.candidateId),
      ).resolves.toMatchObject({ projection: { grossCashSpending: 25 } });
    }
    await expect(
      service.getMaintenanceCandidate(ownerId, byGoal.candidateId),
    ).resolves.toMatchObject({ projection: { grossCashSpending: 0 } });

    const runId = await maintenanceRun(ownerId, { type: "all_outstanding" });
    const prepared = await service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId });
    await stagePreparedItems(prepared.candidateId, [{ actionKind: "goal", input: {} }]);
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ nextOrdinal: 1 })
      .where(eq(financeMaintenanceCandidates.id, prepared.candidateId));
    await expect(
      service.finalizeMaintenanceCandidatePreparation({ runId, userId: ownerId }),
    ).rejects.toThrow("Unsupported candidate projection action");
  });

  it("guards candidate preparation pages and replays identical prepared candidates", async () => {
    const { create, ownerId, service } = await seedLedger("Candidate preparation");
    const purchase = await create("Prepared Shop", 12, "2026-07-10", null);
    const missingRun = crypto.randomUUID();
    const page = {
      cursor: null,
      discoveryRevision: fingerprint(900),
      items: [],
      nextCursor: "page-2",
    };

    await expect(
      service.appendMaintenanceCandidatePage({ ...page, runId: missingRun, userId: ownerId }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.prepareMaintenanceCandidate({ items: [], runId: missingRun, userId: ownerId }),
    ).rejects.toMatchObject({ code: "not_found" });
    const pagedRun = await maintenanceRun(ownerId, { type: "all_outstanding" });
    await expect(
      service.appendMaintenanceCandidatePage({ ...page, runId: pagedRun, userId: ownerId }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate is not preparing.",
    });
    await expect(
      service.finalizeMaintenanceCandidatePreparation({ runId: pagedRun, userId: ownerId }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate is not preparing.",
    });
    await service.beginMaintenanceCandidatePreparation({ runId: pagedRun, userId: ownerId });
    await expect(
      service.appendMaintenanceCandidatePage({ ...page, runId: pagedRun, userId: ownerId }),
    ).resolves.toMatchObject({ status: "appended" });
    await expect(
      service.finalizeMaintenanceCandidatePreparation({ runId: pagedRun, userId: ownerId }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate still has another page.",
    });

    const runId = await maintenanceRun(ownerId, { type: "all_outstanding" });
    const empty = await service.prepareMaintenanceCandidate({ items: [], runId, userId: ownerId });
    expect(empty).toMatchObject({ fingerprints: [], prepared: 0, questions: 0 });
    await expect(
      service.prepareMaintenanceCandidate({ items: [], runId, userId: ownerId }),
    ).resolves.toEqual(empty);
    await expect(
      service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate is no longer preparing.",
    });
    const question = {
      actionKind: "question" as const,
      assumptions: [],
      disposition: "question" as const,
      evidence: { confidence: 0.5, rationale: "The merchant is unfamiliar." },
      expectedRevision: purchase.updatedAt,
      fingerprint: fingerprint(901),
      privatePayload: {
        asOf: now.toISOString(),
        choices: [],
        expectedAnswer: [],
        prompt: "What did you buy at Prepared Shop?",
        transactionId: purchase.id,
        underlyingAction: "categorization" as const,
        why: "No category evidence exists for this merchant.",
      },
      safeChanges: [],
      sourceRefs: [],
    };
    const replaced = await service.prepareMaintenanceCandidate({
      items: [question],
      runId,
      userId: ownerId,
    });

    expect(replaced).toMatchObject({ fingerprints: [fingerprint(901)], questions: 1 });
    expect(replaced.candidateId).not.toBe(empty.candidateId);
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, empty.candidateId)),
    ).resolves.toEqual([{ state: "superseded" }]);
  });
  async function openReview(
    ownerId: string,
    transactionId: string,
    values: Partial<typeof financeReviewCases.$inferInsert> = {},
  ) {
    const [review] = await database.db
      .insert(financeReviewCases)
      .values({
        rationale: "Review fixture.",
        reason: "low_confidence",
        status: "open",
        transactionId,
        userId: ownerId,
        ...values,
      })
      .returning();
    if (!review) throw new Error("Review fixture missing.");
    return review;
  }

  it("rejects review decisions that skip required evidence or authority", async () => {
    const { create, ownerId, service } = await seedLedger("Review guards");
    const context = { principal: userPrincipal(ownerId), requestId: "review-guards" };
    const agent = { principal: agentPrincipal(ownerId), requestId: "review-guards-agent" };
    const uncategorized = await create("Unclear Vendor", 14, "2026-07-11", null);
    const transfer = await create("Online Transfer", 200, "2026-07-12", null);
    const review = await openReview(ownerId, uncategorized.id, { suggestedCategoryId: null });
    const transferReview = await openReview(ownerId, transfer.id, { reason: "possible_transfer" });
    const decision = {
      expectedTransactionUpdatedAt: uncategorized.updatedAt,
      learnMerchant: "suggest" as const,
      rationale: null,
    };

    await expect(
      service.resolveReview(
        review.id,
        { ...decision, action: "approve", learnMerchant: "always" },
        agent,
      ),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "Permanent merchant rules require review in an interactive user session.",
    });
    await expect(
      service.resolveReview(
        transferReview.id,
        { ...decision, action: "approve", expectedTransactionUpdatedAt: transfer.updatedAt },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Confirm or recategorize an ambiguous transfer explicitly.",
    });
    await expect(
      service.resolveReview(
        transferReview.id,
        {
          ...decision,
          action: "recategorize",
          categoryId: crypto.randomUUID(),
          expectedTransactionUpdatedAt: transfer.updatedAt,
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Choose whether this non-transfer transaction is income or an expense.",
    });
    await expect(
      service.resolveReview(
        review.id,
        { action: "approve", learnMerchant: "suggest", rationale: null },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Resolving a Finance review requires the displayed transaction revision.",
    });
    await expect(
      service.resolveReview(review.id, { ...decision, action: "approve" }, context),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Choose a category before resolving this review.",
    });
    await expect(
      service.resolveReview(review.id, { ...decision, action: "approve", confidence: 0.4 }, agent),
    ).rejects.toBeInstanceOf(Error);
    await expect(
      database.db
        .select({ status: financeReviewCases.status })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.id, review.id)),
    ).resolves.toEqual([{ status: "open" }]);
  });

  it("approves a saved breakdown review only for category evidence and a matching batch scope", async () => {
    const { create, ownerId, service } = await seedLedger("Breakdown review");
    const context = { principal: userPrincipal(ownerId), requestId: "breakdown-review" };
    const lunch = await create("Saved Split Cafe", 22, "2026-07-13", "Dining");
    const duplicate = await create("Saved Split Bakery", 8, "2026-07-13", "Dining");
    const review = await openReview(ownerId, lunch.id, { reasonCode: "category_ambiguity" });
    const duplicateReview = await openReview(ownerId, duplicate.id, {
      reason: "possible_duplicate",
    });
    const approve = {
      action: "approve" as const,
      expectedTransactionUpdatedAt: lunch.updatedAt,
      learnMerchant: "never" as const,
      rationale: "The saved split is right.",
    };

    await expect(
      service.resolveReview(review.id, { ...approve, learnMerchant: "always" }, context),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "A saved breakdown cannot become a single merchant category rule.",
    });
    await expect(
      service.resolveReview(
        duplicateReview.id,
        { ...approve, expectedTransactionUpdatedAt: duplicate.updatedAt },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "This review needs its own evidence-specific resolution.",
    });
    const scoped = (
      scope: NonNullable<Parameters<typeof service.resolveReview>[2]["financeReviewBatchScope"]>,
    ) =>
      database.db.transaction((tx) =>
        service.resolveReview(
          review.id,
          approve,
          { ...context, financeReviewBatchScope: scope },
          tx,
        ),
      );
    await expect(
      service.resolveReview(review.id, approve, {
        ...context,
        financeReviewBatchScope: { reviewId: review.id, transactionId: lunch.id },
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    for (const scope of [
      { reviewId: review.id, transactionId: duplicate.id },
      { reviewId: duplicateReview.id, transactionId: lunch.id },
      { reviewId: review.id, transactionId: lunch.id, transferReview: true },
    ]) {
      await expect(scoped(scope)).rejects.toMatchObject({
        code: "invalid_request",
        message: "The internal Finance batch scope does not match the saved breakdown review.",
      });
    }

    await expect(scoped({ reviewId: review.id, transactionId: lunch.id })).resolves.toMatchObject({
      applied: true,
      replayed: false,
    });
    await expect(
      database.db
        .select({ status: financeReviewCases.status })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.id, review.id)),
    ).resolves.toEqual([{ status: "resolved" }]);
  });
  it("explains candidate question context from the latest saved review evidence", async () => {
    const { create, ownerId, service } = await seedLedger("Question contexts");
    const credit = await create("Shared Dinner", 60, "2026-07-02", null);
    const transfer = await create("Bank Move", 300, "2026-07-03", null);
    const clarified = await create("Clarified Store", 15, "2026-07-04", null);
    const noted = await create("Noted Store", 16, "2026-07-05", null);
    const emptyClarify = await create("Empty Clarify Store", 17, "2026-07-06", null);
    await openReview(ownerId, credit.id, { rationale: null, reason: "possible_reimbursement" });
    await openReview(ownerId, credit.id, {
      rationale: "An older duplicate question.",
      reason: "possible_reimbursement",
      updatedAt: new Date("2026-07-01T00:00:00.000Z"),
    });
    await openReview(ownerId, transfer.id, { rationale: null, reason: "possible_transfer" });
    await openReview(ownerId, clarified.id, {
      resolution: { clarification: "It was a gift.", type: "clarify" },
    });
    await openReview(ownerId, noted.id, { evidence: { clarification: "Office supplies." } });
    await openReview(ownerId, emptyClarify.id, { resolution: { type: "clarify" } });
    const prefix =
      "Resolve the saved clarification through the Finance Inbox before changing this transaction: ";

    const contexts = await service.getMaintenanceCandidateQuestionContexts(ownerId, [
      credit.id,
      transfer.id,
      clarified.id,
      noted.id,
      emptyClarify.id,
    ]);

    expect(contexts[credit.id]).toMatchObject({
      reviewReason: "reimbursement",
      underlyingAction: "reimbursement",
      why: "This transaction may be reimbursable and needs a bounded reimbursement decision.",
    });
    expect(contexts[transfer.id]).toMatchObject({
      reviewReason: "possible_transfer",
      underlyingAction: "transaction",
      why: "This transaction may be a transfer and needs a bounded transfer decision.",
    });
    expect(contexts[clarified.id]?.why).toBe(`${prefix}It was a gift.`);
    expect(contexts[noted.id]?.why).toBe(`${prefix}Office supplies.`);
    expect(contexts[emptyClarify.id]?.why).toBe(
      `${prefix}User context is awaiting an explicit decision.`,
    );
    await expect(service.getMaintenanceCandidateQuestionContexts(ownerId, [])).resolves.toEqual({});
  });
  it("alerts when pay or a recurring charge moves away from its established amount", async () => {
    const { account, ownerId, service } = await seedLedger("Cashflow changes");
    const context = { principal: userPrincipal(ownerId), requestId: "cashflow-changes" };
    const record = (
      merchant: string,
      amount: number,
      date: string,
      direction: "expense" | "income",
    ) =>
      service.createTransaction(
        {
          accountId: account.id,
          amount,
          category: direction === "income" ? "Income" : "Bills",
          categoryConfidence: 1,
          date,
          direction,
          merchant,
          notes: null,
        },
        context,
      );
    const months = ["2026-03-15", "2026-04-15", "2026-05-15", "2026-06-15"];
    for (const date of months) {
      await record("Acme Payroll", 2_000, date, "income");
      await record("Beta Payroll", 1_000, date, "income");
      await record("Netflix", 15, date, "expense");
      await record("City Water", 40, date, "expense");
    }
    await service.refreshCashflowForUser(ownerId, { type: "all_outstanding" });
    // The person confirms the inferred water bill as their own active bill.
    const confirmed = await database.db
      .update(financeRecurringObligations)
      .set({ amountTolerance: 300, expectedAmount: 4_000, source: "user", status: "active" })
      .where(
        and(
          eq(financeRecurringObligations.userId, ownerId),
          eq(financeRecurringObligations.merchant, "city water"),
        ),
      )
      .returning();
    expect(confirmed).toHaveLength(1);
    await record("Acme Payroll", 1_000, "2026-07-15", "income");
    await record("Beta Payroll", 2_500, "2026-07-15", "income");
    await record("Netflix", 9, "2026-07-15", "expense");
    await record("City Water", 90, "2026-07-15", "expense");

    await expect(
      service.refreshCashflowForUser(ownerId, { type: "all_outstanding" }),
    ).resolves.toEqual({ refreshed: true });

    const alerts = await database.db
      .select({ body: financeAlerts.body, title: financeAlerts.title, type: financeAlerts.type })
      .from(financeAlerts)
      .where(eq(financeAlerts.userId, ownerId));
    expect(alerts).toEqual(
      expect.arrayContaining([
        {
          body: expect.stringMatching(/^Acme Payroll was \$1,000\.00 lower/),
          title: "Expected income changed",
          type: "income_changed",
        },
        {
          body: expect.stringMatching(/^Beta Payroll was \$1,500\.00 higher/),
          title: "Expected income changed",
          type: "income_changed",
        },
        {
          body: expect.stringMatching(/^Netflix was \$6\.00 lower/),
          title: "Subscription price changed",
          type: "subscription_price_changed",
        },
        {
          body: expect.stringMatching(/^City Water was \$50\.00 higher/),
          title: "Recurring payment changed",
          type: "recurring_amount_changed",
        },
      ]),
    );
  });
  it("defers below-threshold agent categorizations into review and protects ambiguous transfers", async () => {
    const { create, ownerId, service } = await seedLedger("Agent deferral");
    const agent = { principal: agentPrincipal(ownerId), requestId: "agent-deferral" };
    // One user confirmation is evidence for the merchant, but not enough to automate it.
    const confirmedVisit = await create("Obscure Boutique", 40, "2026-07-10", null);
    await service.updateTransaction(
      confirmedVisit.id,
      { category: "Shopping" },
      { principal: userPrincipal(ownerId), requestId: "agent-deferral-confirm" },
    );
    const grocer = await create("Obscure Boutique", 32, "2026-07-14", null);
    const reviewed = await create("Obscure Boutique", 18, "2026-07-15", null);
    const transfer = await create("Obscure Boutique", 27, "2026-07-16", null);
    const batched = await create("Obscure Boutique", 11, "2026-07-17", null);
    const annotated = await create("Obscure Boutique", 13, "2026-07-18", null);
    await openReview(ownerId, reviewed.id, { reason: "unknown_merchant" });
    await openReview(ownerId, transfer.id, { reason: "possible_transfer" });
    const proposals = (
      await service.proposeCategorizations(ownerId, {
        limit: 50,
        review: "all",
        sortBy: "date",
        sortDirection: "asc",
      })
    ).items;
    const decisionFor = (id: string) => {
      const proposal = proposals.find((item) => item.transaction.id === id);
      if (!proposal?.suggestedCategory) throw new Error("Proposal missing.");
      expect(proposal).toMatchObject({
        meetsPolicyThreshold: false,
        suggestionBasis: "transaction_evidence",
      });
      return {
        categoryId: proposal.suggestedCategory.id,
        confidence: proposal.confidence,
        expectedTransactionUpdatedAt: proposal.transaction.updatedAt,
        learnMerchant: "suggest" as const,
        rationale: "Boutique purchase.",
        transactionId: id,
      };
    };

    await expect(
      database.db.transaction((tx) =>
        service.applyCategorizations({ decisions: [decisionFor(grocer.id)] }, agent, tx),
      ),
    ).resolves.toEqual([expect.objectContaining({ applied: false, status: "review_required" })]);
    await expect(
      service.applyCategorizations({ decisions: [decisionFor(reviewed.id)] }, agent),
    ).resolves.toEqual([expect.objectContaining({ applied: false })]);
    await expect(
      service.applyCategorizations({ decisions: [decisionFor(transfer.id)] }, agent),
    ).resolves.toEqual([
      expect.objectContaining({
        error: expect.objectContaining({ code: "forbidden" }),
        status: "failed",
      }),
    ]);
    await expect(
      database.db.transaction((tx) =>
        service.applyCategorizations(
          { decisions: [decisionFor(batched.id)] },
          {
            ...agent,
            financeReviewBatchScope: { reviewId: null, transactionId: batched.id },
          },
          tx,
        ),
      ),
    ).resolves.toEqual([expect.objectContaining({ applied: false })]);

    const reviews = await database.db
      .select({
        reason: financeReviewCases.reason,
        transactionId: financeReviewCases.transactionId,
      })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, ownerId));
    expect(reviews).toEqual(
      expect.arrayContaining([
        { reason: "low_confidence", transactionId: grocer.id },
        { reason: "low_confidence", transactionId: reviewed.id },
        { reason: "possible_transfer", transactionId: transfer.id },
      ]),
    );
    expect(reviews.some((review) => review.transactionId === batched.id)).toBe(false);

    const annotatedDecision = decisionFor(annotated.id);
    await expect(
      service.updateTransaction(
        annotated.id,
        {
          category: "Shopping",
          confidence: annotatedDecision.confidence,
          expectedTransactionUpdatedAt: annotatedDecision.expectedTransactionUpdatedAt,
          notes: "Gift for a friend.",
          rationale: annotatedDecision.rationale,
        },
        { ...agent, financePreparedAction: true },
      ),
    ).resolves.toMatchObject({ categoryId: null, notes: "Gift for a friend." });

    const [deferredReview] = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, reviewed.id));
    if (!deferredReview) throw new Error("Deferred review missing.");
    const exact = decisionFor(reviewed.id);
    await expect(
      service.resolveReview(
        deferredReview.id,
        {
          action: "approve",
          confidence: exact.confidence,
          expectedTransactionUpdatedAt: exact.expectedTransactionUpdatedAt,
          learnMerchant: "suggest",
          rationale: exact.rationale,
        },
        agent,
      ),
    ).resolves.toMatchObject({ applied: false, replayed: true });
  });
  it("qualifies prepared and batch categorizations only against current evidence", async () => {
    const { create, ownerId, service } = await seedLedger("Prepared basis");
    const agent = { principal: agentPrincipal(ownerId), requestId: "prepared-basis" };
    const purchase = await create("Basis Store", 21, "2026-07-12", null);
    const transfer = await create("Basis Store", 22, "2026-07-13", null);
    await openReview(ownerId, transfer.id, { reason: "possible_transfer" });
    const [stored] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, purchase.id));
    if (!stored) throw new Error("Stored purchase missing.");
    const categories = await service.listCategories(ownerId);
    const shopping = categories.find((category) => category.name === "Shopping");
    if (!shopping) throw new Error("Shopping category missing.");
    const decision = {
      categoryId: shopping.id,
      confidence: 0.9,
      expectedTransactionUpdatedAt: purchase.updatedAt,
      learnMerchant: "never" as const,
      rationale: "Store purchase.",
      transactionId: purchase.id,
    };
    const batchBasis = {
      confidence: 0.9,
      evidence: "Receipt shows clothing.",
      expectedTransactionRevision: stored.contextualRevision.toString(),
      expectedTransactionUpdatedAt: purchase.updatedAt,
      rationale: "Store purchase.",
      transactionId: purchase.id,
    };

    await expect(
      service.preparedCategorizationBasis(
        { ...decision, expectedTransactionUpdatedAt: "2020-01-01T00:00:00.000Z" },
        ownerId,
      ),
    ).resolves.toBeNull();
    await expect(
      service.preparedCategorizationBasis(
        {
          ...decision,
          expectedTransactionUpdatedAt: transfer.updatedAt,
          transactionId: transfer.id,
        },
        ownerId,
      ),
    ).resolves.toBeNull();
    await expect(
      service.qualifyBatchCategorization(
        {
          ...batchBasis,
          action: "defer",
          expectedActionRevision: "0",
          expectedReviewRevision: "1",
          expectedReviewUpdatedAt: purchase.updatedAt,
          kind: "review",
          reviewId: crypto.randomUUID(),
        },
        ownerId,
        database.db,
      ),
    ).resolves.toBe(false);
    await expect(
      service.qualifyBatchCategorization(
        {
          ...batchBasis,
          categoryId: shopping.id,
          expectedTransactionRevision: "99",
          kind: "categorization",
        },
        ownerId,
        database.db,
      ),
    ).resolves.toBe(false);
    await expect(service.applyApprovedOneOffs({ decisions: [decision] }, agent)).resolves.toEqual([
      expect.objectContaining({ transactionId: purchase.id }),
    ]);
    await expect(
      service.applyApprovedOneOffs(
        {
          decisions: [
            {
              ...decision,
              expectedTransactionUpdatedAt: transfer.updatedAt,
              transactionId: transfer.id,
            },
          ],
        },
        agent,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("materializes a default category on first use and rejects unknown categories", async () => {
    const ownerId = await makeOwner("First category use");
    const service = financeService();
    const context = { principal: userPrincipal(ownerId), requestId: "first-category" };
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Bank",
        name: "Fresh checking",
        provider: "manual",
        status: "manual",
        userId: ownerId,
      })
      .returning();
    if (!account) throw new Error("Fresh account missing.");
    const [purchase] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 1_250,
        direction: "expense",
        merchant: "First Market",
        needsReview: true,
        transactionDate: "2026-07-11",
        userId: ownerId,
      })
      .returning();
    if (!purchase) throw new Error("Fresh purchase missing.");
    await expect(
      database.db.select().from(financeCategories).where(eq(financeCategories.userId, ownerId)),
    ).resolves.toEqual([]);
    const groceries = (await service.listCategories(ownerId)).find(
      (category) => category.slug === "groceries",
    );
    if (!groceries) throw new Error("Synthetic groceries category missing.");
    const decision = {
      categoryId: crypto.randomUUID(),
      confidence: 1,
      expectedTransactionUpdatedAt: purchase.updatedAt.toISOString(),
      learnMerchant: "never" as const,
      rationale: "Weekly groceries.",
      transactionId: purchase.id,
    };

    await expect(service.applyCategorizations({ decisions: [decision] }, context)).resolves.toEqual(
      [
        expect.objectContaining({
          error: expect.objectContaining({ code: "not_found" }),
          status: "failed",
        }),
      ],
    );
    await expect(
      service.applyCategorizations(
        { decisions: [{ ...decision, categoryId: groceries.id }] },
        context,
      ),
    ).resolves.toEqual([expect.objectContaining({ applied: true, status: "applied" })]);
    await expect(
      database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, purchase.id)),
    ).resolves.toEqual([{ categoryId: groceries.id }]);

    // A store-number-only descriptor has no normalized name, so it keeps its raw text.
    const [numbered] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 900,
        direction: "expense",
        merchant: "#4821",
        needsReview: true,
        transactionDate: "2026-07-12",
        userId: ownerId,
      })
      .returning();
    if (!numbered) throw new Error("Numbered purchase missing.");
    const proposals = await service.proposeOutstandingCategorizations(ownerId, {
      entityType: "finance_transaction",
      id: numbered.id,
      type: "target",
    });
    expect(proposals.items).toHaveLength(1);
    expect(proposals.items[0]).toMatchObject({
      suggestedCategory: null,
      transaction: { id: numbered.id, merchant: "#4821" },
    });
    const listed = await service.listTransactions(ownerId, { limit: 10, review: "needs_review" });
    expect(listed.items).toEqual([expect.objectContaining({ id: numbered.id, merchant: "#4821" })]);
  });

  it("keeps duplicate questions and resolved-review scopes bounded", async () => {
    const { create, ownerId, service } = await seedLedger("Bounded questions");
    const first = await create("Echo Shop", 19, "2026-07-09", null);
    const second = await create("Echo Shop", 19, "2026-07-09", null);
    const firstReview = await openReview(ownerId, first.id);
    await openReview(ownerId, second.id);

    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });

    // Both rows already have open questions, so no duplicate question is layered over them.
    const reasons = await database.db
      .select({ reason: financeReviewCases.reason })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, ownerId));
    expect(reasons.map((row) => row.reason)).toEqual(["low_confidence", "low_confidence"]);
    await database.db
      .update(financeReviewCases)
      .set({ resolvedAt: now, status: "resolved" })
      .where(eq(financeReviewCases.userId, ownerId));
    await service.refreshMaintenanceQuestionsForUser(ownerId, {
      entityType: "finance_review_case",
      id: firstReview.id,
      type: "target",
    });
    await expect(
      database.db
        .select()
        .from(financeReviewCases)
        .where(and(eq(financeReviewCases.userId, ownerId), eq(financeReviewCases.status, "open"))),
    ).resolves.toEqual([]);
  });

  it("reads preparing candidates on request and fingerprints scenario budget plans", async () => {
    const { ownerId, service } = await seedLedger("Preparing reads");
    const context = { principal: userPrincipal(ownerId), requestId: "preparing-reads" };
    const dining = (await service.listCategories(ownerId)).find(
      (category) => category.name === "Dining",
    );
    if (!dining) throw new Error("Dining category missing.");
    const plan = (month: string, scenarioFingerprint: string | null) => ({
      acknowledgeOverAllocation: false,
      allocations: [{ categoryId: dining.id, limit: 150 }],
      assumptions: [],
      goalIds: [],
      month,
      rationale: "Keep dining steady.",
      replace: false,
      scenarioFingerprint,
    });
    for (const input of [plan("2026-06", null), plan("2026-07", "scenario-a")]) {
      await database.db.transaction((tx) =>
        service.setBudgetPlan(
          input,
          {
            ...context,
            financeBudgetApproval: {
              fingerprint: financeActionFingerprint("budget_plan", input),
              principal: context.principal,
              reviewId: context.requestId,
            },
          },
          tx,
        ),
      );
    }
    const unknownCategoryPlan = {
      ...plan("2026-08", null),
      allocations: [{ categoryId: crypto.randomUUID(), limit: 10 }],
    };
    await expect(
      database.db.transaction((tx) =>
        service.setBudgetPlan(
          unknownCategoryPlan,
          {
            ...context,
            financeBudgetApproval: {
              fingerprint: financeActionFingerprint("budget_plan", unknownCategoryPlan),
              principal: context.principal,
              reviewId: context.requestId,
            },
          },
          tx,
        ),
      ),
    ).rejects.toMatchObject({
      code: "not_found",
      message: "A Finance budget category was not found.",
    });
    const runId = await maintenanceRun(ownerId, {
      end: "2026-07-31",
      start: "2026-06-01",
      type: "window",
    });
    const prepared = await service.beginMaintenanceCandidatePreparation({ runId, userId: ownerId });

    await expect(
      service.getMaintenanceCandidate(ownerId, prepared.candidateId),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.getMaintenanceCandidate(ownerId, prepared.candidateId, true),
    ).resolves.toMatchObject({ id: prepared.candidateId, state: "preparing" });
    await expect(
      service.listMaintenanceCandidateItems(ownerId, prepared.candidateId, undefined, 10, true),
    ).resolves.toMatchObject({ items: [] });
    const finalized = await service.finalizeMaintenanceCandidatePreparation({
      runId,
      userId: ownerId,
    });
    await expect(
      service.getMaintenanceCandidate(ownerId, finalized.candidateId),
    ).resolves.toMatchObject({ projection: { budgetTotal: 300 } });
  });
  it("questions a recurring charge outside the window its cadence allows", async () => {
    const { account, create, ownerId, service } = await seedLedger("Recurring windows");
    for (const [merchant, cadence] of [
      ["weekly gym", "weekly"],
      ["biweekly tutor", "biweekly"],
      ["monthly storage", "monthly"],
    ] as const) {
      await database.db.insert(financeRecurringObligations).values({
        accountId: account.id,
        amountTolerance: 100,
        cadence,
        confidence: 10_000,
        displayName: merchant,
        expectedAmount: 3_000,
        kind: "bill",
        merchant,
        nextExpectedDate: "2026-07-10",
        source: "user",
        status: "active",
        userId: ownerId,
      });
    }
    // Each charge has the expected amount but arrives four days after its expected date.
    const weekly = await create("Weekly Gym", 30, "2026-07-14", "Bills");
    const biweekly = await create("Biweekly Tutor", 30, "2026-07-14", "Bills");
    const monthly = await create("Monthly Storage", 30, "2026-07-14", "Bills");

    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });

    const questions = await database.db
      .select({ privatePayload: financeAgentActionReviews.privatePayload })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, ownerId));
    const questioned = questions.map(
      (row) =>
        row.privatePayload as {
          candidate: { transactionId: string };
          question: { prompt: string; why: string };
        },
    );
    expect(questioned.map((row) => row.candidate.transactionId).sort()).toEqual(
      [weekly.id, biweekly.id].sort(),
    );
    expect(questioned.map((row) => row.candidate.transactionId)).not.toContain(monthly.id);
    expect(questioned[0]?.question).toMatchObject({
      prompt: "Is this expense personal or reimbursable?",
      why: "A recurring charge arrived outside its expected cadence window.",
    });
  });
  it("repairs setup integrity in independent profile and category phases", async () => {
    const ownerId = await makeOwner("Integrity phases");
    const service = financeService();
    const profileFor = async (domain: "finances" | "mail") => {
      const [profile] = await database.db
        .insert(domainProfiles)
        .values({
          categories: [],
          domain,
          instructions: [],
          objective: "Stay organized.",
          preferences: {},
          sourceContexts: [],
          status: "active",
          summary: "Approved guidance.",
          userId: ownerId,
        })
        .returning();
      if (!profile) throw new Error("Profile fixture missing.");
      return profile;
    };
    const approvedFinance = await profileFor("finances");
    const mailProfile = await profileFor("mail");
    await database.db.insert(domainProfileApprovals).values({
      approvedAt: now,
      approvedByUserId: ownerId,
      domain: "finances",
      profile: {
        categories: [],
        createdAt: approvedFinance.createdAt.toISOString(),
        domain: "finances",
        id: approvedFinance.id,
        instructions: [],
        objective: approvedFinance.objective,
        preferences: {},
        sourceContexts: [],
        status: "active",
        summary: approvedFinance.summary,
        updatedAt: approvedFinance.updatedAt.toISOString(),
        version: 1,
      },
      profileId: approvedFinance.id,
      profileVersion: 1,
      userId: ownerId,
    });
    const phase = async (profilesComplete: boolean, categoriesComplete: boolean) => {
      await service.backfillSetupIntegrity(1);
      await database.db
        .update(financeSetupBackfillState)
        .set({ categoriesComplete, profileCursor: null, profilesComplete, userCursor: null })
        .where(eq(financeSetupBackfillState.key, "finance_setup_integrity_v1"));
      const passes = [];
      for (let pass = 0; pass < 200; pass += 1) {
        const result = await service.backfillSetupIntegrity(100);
        passes.push(result);
        if (result.profilesComplete && result.categoriesComplete) break;
      }
      return passes;
    };

    const profilePasses = await phase(false, true);
    expect(profilePasses.every((result) => result.userRowsScanned === 0)).toBe(true);
    expect(profilePasses.some((result) => result.profileRowsScanned > 0)).toBe(true);
    await expect(
      database.db
        .select({ id: domainProfiles.id, status: domainProfiles.status })
        .from(domainProfiles)
        .where(eq(domainProfiles.userId, ownerId)),
    ).resolves.toEqual(
      expect.arrayContaining([
        { id: approvedFinance.id, status: "active" },
        { id: mailProfile.id, status: "active" },
      ]),
    );

    const categoryPasses = await phase(true, false);
    expect(categoryPasses.every((result) => result.profileRowsScanned === 0)).toBe(true);
    expect(categoryPasses.at(-1)).toMatchObject({
      categoriesComplete: true,
      profilesComplete: true,
    });
  });
  it("asks which outstanding reimbursements an incoming payment-app credit settles", async () => {
    const { account, create, ownerId, service } = await seedLedger("Credit matching");
    const dining = (await service.listCategories(ownerId)).find(
      (category) => category.name === "Dining",
    );
    if (!dining) throw new Error("Dining category missing.");
    const dinner = await create("Dinner Spot", 100, "2026-07-01", "Dining");
    const concert = await create("Concert Hall", 80, "2026-07-02", "Dining");
    // Replace the default personal allocations with the shared (reimbursable) breakdown.
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.userId, ownerId));
    const allocations = await database.db
      .insert(financeTransactionAllocations)
      .values(
        [dinner, concert, concert].map((transaction, index) => ({
          allocationOrder: index === 2 ? 1 : 0,
          amount: transaction.id === dinner.id ? 10_000 : 4_000,
          categoryId: dining.id,
          rationale: "Shared with a friend.",
          transactionId: transaction.id,
          treatment: "reimbursable" as const,
          userId: ownerId,
        })),
      )
      .returning();
    const [dinnerShare, concertShare, cancelledShare] = allocations;
    if (!dinnerShare || !concertShare || !cancelledShare) throw new Error("Allocations missing.");
    await database.db.insert(financeReimbursements).values([
      {
        allocationId: dinnerShare.id,
        dueDate: "2026-07-10",
        expectedAmount: 5_000,
        payer: "Alex",
        rationale: "Alex owes half of dinner.",
        userId: ownerId,
      },
      {
        allocationId: concertShare.id,
        dueDate: "2026-07-10",
        expectedAmount: 3_000,
        rationale: "A friend owes for the ticket.",
        userId: ownerId,
      },
      {
        allocationId: cancelledShare.id,
        cancelledAt: now,
        cancelledRationale: "Forgiven.",
        dueDate: "2026-07-10",
        expectedAmount: 1_000,
        rationale: "Forgiven share.",
        status: "cancelled",
        userId: ownerId,
      },
    ]);
    const credit = async (merchant: string, amount: number) => {
      const [row] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount,
          category: "OTHER",
          direction: "income",
          merchant,
          needsReview: false,
          transactionDate: "2026-07-12",
          userId: ownerId,
        })
        .returning();
      if (!row) throw new Error("Credit missing.");
      return row;
    };
    const fromAlex = await credit("Venmo Alex", 6_000);
    const fromFriend = await credit("Zelle Transfer", 2_500);

    await service.refreshMaintenanceQuestionsForUser(ownerId, { type: "all_outstanding" });

    const questions = (
      await database.db
        .select({ privatePayload: financeAgentActionReviews.privatePayload })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.userId, ownerId))
    ).map(
      (row) =>
        row.privatePayload as {
          candidate: { reimbursementIds?: string[]; transactionId: string };
          question: { prompt: string; why: string };
        },
    );
    const forCredit = (id: string) => questions.find((item) => item.candidate.transactionId === id);
    expect(forCredit(fromAlex.id)).toMatchObject({
      candidate: { reimbursementIds: [expect.any(String)] },
      question: {
        prompt: "Does this incoming credit reimburse one or more recorded expenses?",
        why: expect.stringMatching(
          /^This incoming payment has 1 plausible outstanding reimbursement candidate\./,
        ),
      },
    });
    expect(forCredit(fromFriend.id)?.question.why).toMatch(
      /^This incoming payment has 2 plausible outstanding reimbursement candidates\./,
    );
  });
  it.each([
    "paused",
    "owner_alert",
    "distinct_series",
    "stale_merge",
    "sole_price",
    "sole_catchup",
    "paused_other",
    "paused_other_date",
  ] as const)("preserves recurring intent for %s", async (scenario) => {
    const f = await seedLedger(`Recurring ${scenario}`);
    let latest: Awaited<ReturnType<typeof f.create>> | undefined;
    const catchup = scenario === "sole_catchup";
    const days = ["2026-03-05", "2026-04-05", "2026-05-05"];
    if (!catchup) days.push("2026-06-05");
    for (const day of days) latest = await f.create("Gym Club", 50, day, "Subscriptions");
    if (!latest) throw new Error("Missing charge");
    const [posting] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, latest.id));
    if (!posting?.merchantId) throw new Error("Missing merchant");
    const other =
      scenario === "stale_merge"
        ? await f.create("Unrelated merchant", 25, "2026-06-05", "Shopping")
        : null;
    await database.db
      .delete(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, f.ownerId));
    const base = {
      userId: f.ownerId,
      accountId: f.account.id,
      amountTolerance: 400,
      cadence: "monthly" as const,
      confidence: 9700,
      displayName: "Gym Club",
      expectedAmount: 5000,
      kind: "subscription" as const,
      nextExpectedDate: catchup ? "2026-06-05" : "2026-07-05",
      lastObservedDate: catchup ? "2026-05-05" : "2026-06-05",
      source: "inferred" as const,
    };
    const [canonical] = await database.db
      .insert(financeRecurringObligations)
      .values({
        ...base,
        merchant: "gym club",
        status: scenario.startsWith("paused_other")
          ? "active"
          : scenario === "distinct_series"
            ? "needs_review"
            : "cancelled",
      })
      .returning();
    const [alias] = await database.db
      .insert(financeRecurringObligations)
      .values({
        ...base,
        merchant: "gym club membership",
        merchantId: scenario === "owner_alert" ? null : posting.merchantId,
        status: scenario === "paused" || scenario.startsWith("paused_other") ? "paused" : "active",
        ...(scenario === "paused_other" ? { cadence: "yearly" as const } : {}),
        ...(scenario === "paused_other_date" ? { nextExpectedDate: "2026-07-20" } : {}),
        ...(scenario === "distinct_series"
          ? { expectedAmount: 9000, cadence: "yearly" as const, nextExpectedDate: "2027-06-05" }
          : {}),
      })
      .returning();
    if (!canonical || !alias) throw new Error("Missing peers");
    if (scenario === "paused" || scenario === "stale_merge")
      await database.db
        .update(financeTransactions)
        .set({ merchantId: null })
        .where(
          and(
            eq(financeTransactions.userId, f.ownerId),
            eq(financeTransactions.merchant, "Gym Club"),
          ),
        );
    if (catchup || scenario === "sole_price" || scenario.startsWith("paused_other")) {
      if (catchup || scenario === "sole_price")
        await database.db
          .delete(financeRecurringObligations)
          .where(eq(financeRecurringObligations.id, canonical.id));
      const backfill = catchup ? ["2026-06-05", "2026-07-05"] : ["2026-07-05"];
      await database.db.insert(financeTransactions).values(
        backfill.map((transactionDate) => ({
          ...posting,
          id: crypto.randomUUID(),
          contextualRevision: 1n,
          reimbursementRelationshipRevision: 1n,
          reimbursementRelationshipState: [],
          amount: catchup ? 5000 : 5500,
          transactionDate,
          providerTransactionId: null,
        })),
      );
    }
    if (scenario === "owner_alert") {
      await database.db.insert(financeRecurringObligations).values({
        ...base,
        merchant: "owner gym",
        merchantId: posting.merchantId,
        source: "user",
        status: "active",
      });
      await database.db.insert(financeTransactions).values({
        ...posting,
        id: crypto.randomUUID(),
        contextualRevision: 1n,
        reimbursementRelationshipRevision: 1n,
        reimbursementRelationshipState: [],
        amount: 5500,
        transactionDate: "2026-07-05",
        providerTransactionId: null,
      });
    }
    if (scenario === "stale_merge") {
      const [target] = await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, other?.id ?? ""));
      if (!target?.merchantId) throw new Error("Missing merge target");
      await database.db.insert(financeTransactions).values({
        ...posting,
        id: crypto.randomUUID(),
        contextualRevision: 1n,
        reimbursementRelationshipRevision: 1n,
        reimbursementRelationshipState: [],
        merchantId: null,
        transactionDate: "2026-07-05",
        providerTransactionId: null,
      });
      let merged = false;
      const wrap = <T extends object>(query: T): T =>
        new Proxy(query, {
          get(object, key) {
            const value = Reflect.get(object, key, object);
            if (key === "then" && typeof value === "function")
              return (resolve: (rows: unknown) => unknown, reject: (error: unknown) => unknown) =>
                value
                  .call(object, async (rows: unknown) => {
                    if (
                      !merged &&
                      Array.isArray(rows) &&
                      rows.some((row) => row?.id === alias.id && row?.merchant === alias.merchant)
                    ) {
                      merged = true;
                      await f.service.mergeMerchants(
                        {
                          sourceMerchantId: posting.merchantId ?? "",
                          targetMerchantId: target.merchantId ?? "",
                          rationale: "Merge after refresh snapshot",
                        },
                        { principal: userPrincipal(f.ownerId), requestId: `race:${f.ownerId}` },
                      );
                    }
                    return rows;
                  })
                  .then(resolve, reject);
            return typeof value === "function"
              ? (...args: unknown[]) => {
                  const next = value.apply(object, args);
                  return next && typeof next === "object" ? wrap(next) : next;
                }
              : value;
          },
        });
      const db = new Proxy(database.db, {
        get(object, key) {
          const value = Reflect.get(object, key, object);
          if (key === "select") return (...args: unknown[]) => wrap(value.apply(object, args));
          if (key === "transaction")
            return (callback: (tx: typeof database.db) => unknown, ...args: unknown[]) =>
              value.call(
                object,
                (tx: typeof database.db) =>
                  callback(
                    new Proxy(tx, {
                      get(inner, name) {
                        const method = Reflect.get(inner, name, inner);
                        if (name === "select")
                          return (...queryArgs: unknown[]) => wrap(method.apply(inner, queryArgs));
                        return typeof method === "function" ? method.bind(inner) : method;
                      },
                    }),
                  ),
                ...args,
              );
          return typeof value === "function" ? value.bind(object) : value;
        },
      });
      const raced = createFinanceService({ db, now: () => now });
      await expect(
        raced.refreshCashflowForUser(f.ownerId, { type: "all_outstanding" }),
      ).resolves.toEqual({ refreshed: true });
      expect(merged).toBe(true);
    } else {
      await f.service.refreshCashflowForUser(f.ownerId, { type: "all_outstanding" });
    }

    const [after] = await database.db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.id, alias.id));
    if (scenario === "stale_merge")
      expect(after).toMatchObject({
        id: alias.id,
        merchantId: null,
        lastObservedDate: "2026-07-05",
      });
    else if (catchup) {
      const bills = () =>
        database.db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, f.ownerId));
      const refreshed = await bills();
      expect.soft(refreshed).toMatchObject([
        {
          id: alias.id,
          status: "active",
          expectedAmount: 5000,
          lastObservedDate: "2026-07-05",
          nextExpectedDate: "2026-08-05",
        },
      ]);
      await f.service.refreshCashflowForUser(f.ownerId, { type: "all_outstanding" });
      expect(await bills()).toEqual(refreshed);
      expect(
        await database.db
          .select()
          .from(financeAlerts)
          .where(
            and(eq(financeAlerts.userId, f.ownerId), eq(financeAlerts.type, "recurring_missing")),
          ),
      ).toEqual([]);
    } else if (scenario === "sole_price") {
      expect(after).toMatchObject({
        id: alias.id,
        status: "active",
        expectedAmount: 5100,
        lastObservedDate: "2026-07-05",
      });
      await f.service.refreshCashflowForUser(f.ownerId, { type: "all_outstanding" });
      expect(
        await database.db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, f.ownerId)),
      ).toHaveLength(1);
      expect(
        await database.db
          .select()
          .from(financeAlerts)
          .where(
            and(
              eq(financeAlerts.userId, f.ownerId),
              eq(financeAlerts.type, "subscription_price_changed"),
            ),
          ),
      ).toHaveLength(1);
    } else expect(after).toEqual(alias);
    if (scenario.startsWith("paused_other")) {
      await f.service.refreshCashflowForUser(f.ownerId, { type: "all_outstanding" });
      expect(
        await database.db.query.financeRecurringObligations.findFirst({
          where: eq(financeRecurringObligations.id, alias.id),
        }),
      ).toEqual(alias);
      expect(
        await database.db.query.financeRecurringObligations.findFirst({
          where: eq(financeRecurringObligations.id, canonical.id),
        }),
      ).toMatchObject({ status: "active", expectedAmount: 5100, cadence: "monthly" });
      expect(
        await database.db
          .select({
            id: financeAlerts.id,
            recurringObligationId: financeAlerts.recurringObligationId,
          })
          .from(financeAlerts)
          .where(
            and(
              eq(financeAlerts.userId, f.ownerId),
              eq(financeAlerts.type, "subscription_price_changed"),
            ),
          ),
      ).toEqual([expect.objectContaining({ recurringObligationId: canonical.id })]);
    }
    if (scenario === "paused")
      expect(
        await database.db.query.financeRecurringObligations.findFirst({
          where: eq(financeRecurringObligations.id, canonical.id),
        }),
      ).toEqual(canonical);
    if (scenario === "distinct_series")
      expect(
        await database.db.query.financeRecurringObligations.findFirst({
          where: eq(financeRecurringObligations.id, canonical.id),
        }),
      ).toMatchObject({ status: "active", expectedAmount: 5000 });
    if (scenario === "owner_alert")
      expect(
        await database.db.select().from(financeAlerts).where(eq(financeAlerts.userId, f.ownerId)),
      ).toEqual(
        expect.arrayContaining([expect.objectContaining({ type: "subscription_price_changed" })]),
      );
  });
  it.each([
    {
      source: "inferred" as const,
      status: "needs_review" as const,
      anchored: false,
      sole: false,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "cancelled" as const,
      anchored: false,
      sole: false,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "cancelled" as const,
      anchored: true,
      sole: false,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "user" as const,
      status: "active" as const,
      anchored: false,
      sole: false,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "user" as const,
      status: "cancelled" as const,
      anchored: false,
      sole: false,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "needs_review" as const,
      anchored: false,
      sole: true,
      subscription: false,
      merged: false,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "needs_review" as const,
      anchored: false,
      sole: false,
      subscription: true,
      merged: false,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "needs_review" as const,
      anchored: false,
      sole: false,
      subscription: true,
      merged: true,
      intact: false,
    },
    {
      source: "inferred" as const,
      status: "needs_review" as const,
      anchored: false,
      sole: false,
      subscription: true,
      merged: false,
      intact: true,
    },
  ])(
    "withdraws repeated or everyday inferred bills during attributed maintenance ($source/$status, anchored=$anchored, sole=$sole, subscription=$subscription, merged=$merged, intact=$intact)",
    async ({ source, status, anchored, sole, subscription, merged, intact }) => {
      const { account, create, ownerId, service } = await seedLedger("Withdrawn bills");
      const months = ["2026-03-05", "2026-04-05", "2026-05-05", "2026-06-05"];
      let gym: Awaited<ReturnType<typeof create>> | undefined;
      for (const date of months) {
        gym = await create("Gym Club", 50, date, subscription ? "Subscriptions" : "Fitness");
        await create("Corner Grocer", 60, date, "Groceries");
      }
      if (!gym) throw new Error("Gym charge missing.");
      const [gymRow] = await database.db
        .select({ merchantId: financeTransactions.merchantId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, gym.id));
      const inferred = (merchant: string, merchantId: string | null) => ({
        accountId: account.id,
        amountTolerance: 400,
        cadence: "monthly" as const,
        confidence: 8_200,
        displayName: merchant,
        expectedAmount: 5_000,
        kind: "bill" as const,
        merchant,
        merchantId,
        nextExpectedDate: "2026-07-05",
        source: "inferred" as const,
        status: "needs_review" as const,
        userId: ownerId,
      });
      // Replace what was inferred on entry with two inferred twins of the same gym bill (one
      // matched by merchant identity) and an inferred grocery bill.
      await database.db
        .delete(financeRecurringObligations)
        .where(eq(financeRecurringObligations.userId, ownerId));
      // The alias sorts first by timestamp: keeper choice must not depend
      // on insertion timing or random IDs. A cancelled canonical may still own the key.
      const [alias] = await database.db
        .insert(financeRecurringObligations)
        .values({
          ...inferred("gym club membership", gymRow?.merchantId ?? null),
          status: subscription ? "active" : "needs_review",
          kind: subscription ? "subscription" : "bill",
          id: crypto.randomUUID(),
          createdAt: new Date("2026-01-01T00:00:00Z"),
        })
        .returning();
      const [canonical] = sole
        ? []
        : await database.db
            .insert(financeRecurringObligations)
            .values({
              ...inferred("gym club", null),
              source,
              status,
              anchorTransactionId: anchored ? gym.id : null,
              sourceCurrencyCode: anchored ? "USD" : null,
              createdAt: new Date("2026-02-01T00:00:00Z"),
            })
            .returning();
      if (!alias || (!sole && !canonical)) throw new Error("Recurring peers missing.");
      await database.db.insert(financeRecurringObligations).values(inferred("corner grocer", null));
      const runId = await maintenanceRun(ownerId, { type: "all_outstanding" });
      const [run] = await database.db
        .select({ leaseClaimId: workspaceMaintenanceRuns.leaseClaimId })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, runId));
      const maintenanceContext = {
        maintenance: {
          idempotencyKey: "finances:rules:v1:withdrawn",
          policy: "approved_rule" as const,
          rulebookVersion: "rules:v1",
          runId,
        },
        maintenanceClaim: { claimId: run?.leaseClaimId ?? "", runId },
        principal: agentPrincipal(ownerId),
        requestId: `maintenance:${runId}:withdrawn`,
      };

      await service.refreshCashflowForUser(
        ownerId,
        { type: "all_outstanding" },
        maintenanceContext,
      );

      const readObligations = () =>
        database.db
          .select({
            id: financeRecurringObligations.id,
            merchant: financeRecurringObligations.merchant,
            status: financeRecurringObligations.status,
          })
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, ownerId))
          .orderBy(financeRecurringObligations.id);
      let obligations = await readObligations();
      const aliasRetained =
        subscription || sole || (source === "inferred" && status === "cancelled");
      if (canonical)
        expect(obligations.find((row) => row.id === canonical.id)).toMatchObject({
          merchant: "gym club",
          status: source === "user" ? status : aliasRetained ? "cancelled" : "needs_review",
        });
      expect(obligations.find((row) => row.id === alias.id)).toMatchObject({
        merchant: sole || (aliasRetained && anchored) ? "gym club" : "gym club membership",
        status: subscription ? "active" : aliasRetained ? "needs_review" : "cancelled",
      });
      expect(obligations.find((row) => row.merchant === "corner grocer")?.status).toBe("cancelled");
      expect(obligations.filter((row) => row.status === "cancelled")).toHaveLength(
        sole ? 1 : source === "user" && status === "cancelled" ? 3 : 2,
      );
      // Normalizing a sole alias preserves matching even if provider merchant identity disappears.
      const [otherMerchant] = await database.db
        .select({ merchantId: financeTransactions.merchantId })
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, ownerId),
            eq(financeTransactions.merchant, "Corner Grocer"),
          ),
        );
      if (!otherMerchant?.merchantId) throw new Error("Distinct merchant fixture missing");
      if (merged) {
        const [targetSubscription] = await database.db
          .insert(financeRecurringObligations)
          .values({
            ...inferred("target subscription", otherMerchant.merchantId),
            source: "user",
            kind: "subscription",
            status: "active",
            cadence: "yearly",
            expectedAmount: 9_000,
            nextExpectedDate: "2027-02-03",
          })
          .returning();
        if (!targetSubscription) throw new Error("Target subscription fixture missing");
        const readSchedules = () =>
          database.db
            .select({
              id: financeRecurringObligations.id,
              amount: financeRecurringObligations.expectedAmount,
              nextDate: financeRecurringObligations.nextExpectedDate,
            })
            .from(financeRecurringObligations)
            .where(
              and(
                eq(financeRecurringObligations.userId, ownerId),
                eq(financeRecurringObligations.status, "active"),
              ),
            )
            .orderBy(financeRecurringObligations.id);
        const schedules = await readSchedules();
        expect(schedules).toHaveLength(2);
        obligations = await readObligations();
        if (!gymRow?.merchantId) throw new Error("Merge source fixture missing");
        await service.mergeMerchants(
          {
            sourceMerchantId: gymRow.merchantId,
            targetMerchantId: otherMerchant.merchantId,
            rationale: "Combine attributed merchant records",
          },
          { principal: userPrincipal(ownerId), requestId: `merge:${ownerId}` },
        );
        const [mergedAlias] = await database.db
          .select({ merchantId: financeRecurringObligations.merchantId })
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.id, alias.id));
        expect(mergedAlias?.merchantId).toBeNull();
        for (const phase of ["merged", "merged-replay"]) {
          await service.refreshCashflowForUser(
            ownerId,
            { type: "all_outstanding" },
            {
              ...maintenanceContext,
              maintenance: {
                ...maintenanceContext.maintenance,
                idempotencyKey: `finances:rules:v1:withdrawn:${phase}`,
              },
            },
          );
          expect(await readObligations()).toEqual(obligations);
          expect(await readSchedules()).toEqual(schedules);
        }
      }
      if (!intact && (sole || (aliasRetained && !anchored)))
        await database.db
          .update(financeTransactions)
          .set({ merchantId: null })
          .where(eq(financeTransactions.userId, ownerId));
      await expect(
        service.refreshCashflowForUser(
          ownerId,
          { type: "all_outstanding" },
          {
            ...maintenanceContext,
            maintenance: {
              ...maintenanceContext.maintenance,
              idempotencyKey: "finances:rules:v1:withdrawn:replay",
            },
          },
        ),
      ).resolves.toEqual({ refreshed: true });
      expect(await readObligations()).toEqual(obligations);
      if (subscription)
        expect(obligations.filter((row) => row.status === "active")).toHaveLength(merged ? 2 : 1);
      if (subscription && !merged) {
        const scheduleState = () =>
          database.db
            .select({
              amount: financeRecurringObligations.expectedAmount,
              nextDate: financeRecurringObligations.nextExpectedDate,
              observed: financeRecurringObligations.lastObservedDate,
            })
            .from(financeRecurringObligations)
            .where(eq(financeRecurringObligations.id, alias.id));
        const beforePrice = await scheduleState();
        const [template] = await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, gym.id));
        if (!template) throw new Error("Subscription posting fixture missing");
        await database.db.insert(financeTransactions).values({
          ...template,
          contextualRevision: 1n,
          reimbursementRelationshipRevision: 1n,
          reimbursementRelationshipState: [],
          id: crypto.randomUUID(),
          providerTransactionId: null,
          merchantId: intact ? gymRow?.merchantId : null,
          amount: 5_500,
          transactionDate: "2026-07-05",
        });
        for (const phase of ["price-change", "price-replay"]) {
          await service.refreshCashflowForUser(
            ownerId,
            { type: "all_outstanding" },
            {
              ...maintenanceContext,
              maintenance: {
                ...maintenanceContext.maintenance,
                idempotencyKey: `finances:rules:v1:withdrawn:${phase}`,
              },
            },
          );
          expect(await readObligations()).toEqual(obligations);
          expect((await readObligations()).filter((row) => row.status === "active")).toHaveLength(
            1,
          );
        }
        if (!intact) {
          expect(await scheduleState()).toEqual(beforePrice);
          expect(
            await database.db.select().from(financeAlerts).where(eq(financeAlerts.userId, ownerId)),
          ).not.toEqual(
            expect.arrayContaining([
              expect.objectContaining({ type: "subscription_price_changed" }),
            ]),
          );
          await database.db
            .update(financeTransactions)
            .set({ amount: 5000 })
            .where(
              and(
                eq(financeTransactions.userId, ownerId),
                eq(financeTransactions.transactionDate, "2026-07-05"),
              ),
            );
          await service.refreshCashflowForUser(
            ownerId,
            { type: "all_outstanding" },
            maintenanceContext,
          );
          const advanced = await scheduleState();
          expect(advanced[0]).toMatchObject({ amount: 5000, observed: "2026-07-05" });
          expect((advanced[0]?.nextDate ?? "") > (beforePrice[0]?.nextDate ?? "")).toBe(true);
        }
      }
      if (intact) {
        const priceAlerts = await database.db
          .select({
            type: financeAlerts.type,
            recurringObligationId: financeAlerts.recurringObligationId,
          })
          .from(financeAlerts)
          .where(
            and(
              eq(financeAlerts.userId, ownerId),
              eq(financeAlerts.type, "subscription_price_changed"),
            ),
          );
        expect(priceAlerts).toEqual([
          { type: "subscription_price_changed", recurringObligationId: alias.id },
        ]);
      }
      if (!intact && aliasRetained && !sole && !anchored) {
        await database.db.insert(financeRecurringObligations).values({
          ...inferred("another gym label", otherMerchant.merchantId),
          displayName: "Gym Club",
          lastObservedDate: "2026-06-05",
        });
        const withUnrelatedPeer = await readObligations();
        await service.refreshCashflowForUser(
          ownerId,
          { type: "all_outstanding" },
          {
            ...maintenanceContext,
            maintenance: {
              ...maintenanceContext.maintenance,
              idempotencyKey: "finances:rules:v1:withdrawn:ambiguous",
            },
          },
        );
        expect(await readObligations()).toEqual(withUnrelatedPeer);
      }
      const audits = await database.db
        .select({ action: auditEvents.action, after: auditEvents.after })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId));
      expect(
        audits.filter(
          (audit) =>
            audit.action === "finance.recurring_refreshed" &&
            (audit.after as { status?: string }).status === "cancelled",
        ),
      ).toHaveLength(aliasRetained && !subscription ? 1 : 2);
    },
  );
});
