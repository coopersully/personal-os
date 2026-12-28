import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeAlerts,
  financeBalanceInclusions,
  financeCashBalanceBases,
  financeCategories,
  financeEconomicEvents,
  financeIncomeStreams,
  financeOccurrenceMatchEvents,
  financeRecurringObligations,
  financeRecurringOccurrences,
  financeRecurringScheduleVersions,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { captureFinanceBatchEffect, restoreFinanceBatchEffect } from "./batch-effect-state.js";
import { type FinanceMutationContext, loadFinanceAuthorization } from "./context.js";
import { createFinanceService } from "./service.js";
import { createFinanceSetupDraftService } from "./setup-draft-service.js";

describe.sequential("recurring schedule actual matching and explicit balance basis", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const now = () => new Date("2026-03-01T12:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  async function fixture(cardPayment = false, nextExpectedDate: string | null = null) {
    const billAmount = cardPayment ? 2050 : 10000;
    const [user] = await database.db
      .insert(users)
      .values({
        email: `occurrence-${randomUUID()}@nohmi.test`,
        displayName: "Synthetic occurrence",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Missing user");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: user.id,
        name: "Synthetic cash",
        balance: 100000,
        status: "manual",
        syncState: "current",
        institution: "Local fixture",
        provider: "manual",
        kind: "cash",
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10000,
        includeInPlanning: true,
      })
      .returning();
    if (!account) throw new Error("Missing account");
    const [income] = await database.db
      .insert(financeIncomeStreams)
      .values({
        userId: user.id,
        accountId: account.id,
        payer: "synthetic salary",
        setupPayReviewedAt: now(),
        nextExpectedDate: "2026-03-31",
        displayName: "Synthetic salary",
        cadence: "monthly",
        expectedAmount: 300000,
        amountTolerance: 0,
        confidence: 10000,
        source: "user",
        status: "active",
      })
      .returning();
    const [obligation] = await database.db
      .insert(financeRecurringObligations)
      .values({
        userId: user.id,
        accountId: account.id,
        merchant: "synthetic rent",
        nextExpectedDate,
        displayName: "Synthetic weekly bill",
        cadence: "weekly",
        kind: "bill",
        expectedAmount: billAmount,
        amountTolerance: 0,
        confidence: 10000,
        source: "user",
        status: "active",
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({ userId: user.id, name: "Rent", slug: "rent", group: "needs" })
      .returning();
    const [actual] = await database.db
      .insert(financeTransactions)
      .values({
        userId: user.id,
        accountId: account.id,
        merchant: "Synthetic bill",
        amount: billAmount,
        currencyCode: "USD",
        direction: "expense",
        transactionDate: "2026-03-01",
        category: cardPayment ? "LOAN_PAYMENTS" : "Rent",
        providerCategoryDetailed: cardPayment ? "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" : null,
        categorySource: "user",
        categoryConfidence: 10000,
      })
      .returning();
    if (!income || !obligation || !category || !actual) throw new Error("Missing sources");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId: user.id,
        transactionId: actual.id,
        categoryId: category.id,
        amount: billAmount,
        allocationOrder: 0,
        treatment: "personal",
      })
      .returning();
    if (!allocation) throw new Error("Missing allocation");
    const context: FinanceMutationContext = {
      userId: user.id,
      actorId: user.id,
      actorType: "user",
      canMutate: true,
      canSelfApprove: false,
      bypassEnabled: false,
      requestId: randomUUID(),
    };
    const service = createFinanceService({ db: database.db, now });
    const costInput = {
      source: { kind: "obligation" as const, id: obligation.id },
      accountId: account.id,
      expectedSourceRevision: 1,
      cadence: "weekly" as const,
      timezone: "UTC",
      anchorLocalDate: "2026-02-01",
      effectiveFrom: "2026-02-01",
      semimonthlyDays: null,
      amountBasis: "fixed" as const,
      amountCents: billAmount,
      currencyCode: "USD",
      supersedesId: null,
      idempotencyKey: randomUUID(),
    };
    const cost = await service.confirmFinanceRecurringSchedule(costInput, context);
    await service.confirmFinanceRecurringSchedule(
      {
        source: { kind: "income", id: income.id },
        accountId: account.id,
        expectedSourceRevision: 1,
        cadence: "monthly",
        timezone: "UTC",
        anchorLocalDate: "2026-01-31",
        effectiveFrom: "2026-02-01",
        semimonthlyDays: null,
        amountBasis: "fixed",
        amountCents: 300000,
        currencyCode: "USD",
        supersedesId: null,
        idempotencyKey: randomUUID(),
      },
      context,
    );
    const match = {
      operation: "match_expense" as const,
      occurrence: { scheduleVersionId: cost.data.id, localDate: "2026-03-01", slot: 0 },
      transactionId: actual.id,
      expectedTransactionRevision: actual.contextualRevision.toString(),
      expectedReimbursementRelationshipRevision:
        actual.reimbursementRelationshipRevision.toString(),
      allocationId: allocation.id,
      expectedAllocationRevision: allocation.revision,
      amountCents: billAmount,
      currencyCode: "USD",
      rationale: "Explicit synthetic bill actual",
      idempotencyKey: randomUUID(),
    };
    return {
      user,
      account,
      income,
      obligation,
      actual,
      allocation,
      context,
      service,
      cost,
      costInput,
      match,
    };
  }
  it.each(["2026-03-01", "2026-03-06"])(
    "prevents a checking debit settling another bill when an observed card receives it on %s",
    async (receiptDate) => {
      const f = await fixture(true);
      const userId = f.user.id;
      const query = { from: "2026-03-01", to: "2026-03-01", accountIds: [f.account.id] };
      const [card] = await database.db
        .insert(financeAccounts)
        .values({
          userId,
          name: "Card",
          institution: "Local fixture",
          provider: "plaid",
          kind: "debt",
          providerType: "credit",
          status: "connected",
          currencyCode: "USD",
          includeInPlanning: true,
          ownershipType: "individual",
          ownershipShareBps: 10000,
        })
        .returning();
      if (!card) throw new Error("Missing card");
      const selected = () => f.service.listFinanceCashflowSources(userId, query);
      expect((await selected()).transactions[0]?.allocations[0]?.expenseEligibility.eligible).toBe(
        true,
      );
      const priorMatch = receiptDate !== query.from;
      if (priorMatch) await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
      const [receipt] = await database.db
        .insert(financeTransactions)
        .values({
          userId,
          accountId: card.id,
          transactionDate: receiptDate,
          merchant: "Payment received",
          amount: f.actual.amount,
          currencyCode: "USD",
          direction: "income",
          category: "LOAN_PAYMENTS",
        })
        .returning();
      const reasons = expect.arrayContaining(["transfer_or_card_payment"]);
      const full = await f.service.listFinanceCashflowSources(userId, {
        from: query.from,
        to: receiptDate,
      });
      expect(full.transactions.map((row) => row.id)).toContain(receipt?.id);
      expect(
        full.transactions.find((row) => row.id === f.actual.id)?.allocations[0]?.expenseEligibility,
      ).toMatchObject({ eligible: false, reasons });
      await expect(
        f.service.manageFinanceOccurrenceMatch(
          { ...f.match, idempotencyKey: randomUUID() },
          f.context,
        ),
      ).rejects.toMatchObject({ code: "conflict", details: { reasons } });
      for (const view of [
        await selected(),
        await f.service.listFinanceBalanceBasisSources(userId, { accountIds: query.accountIds }),
      ]) {
        expect(view.coverage.truncated).toBe(false);
        expect(view.accounts.map((row) => row.id)).toEqual(query.accountIds);
        expect(view.transactions).toMatchObject([
          { id: f.actual.id, allocations: [{ expenseEligibility: { eligible: false, reasons } }] },
        ]);
      }
      if (priorMatch) {
        const day = await f.service.listFinanceCashflowSources(userId, {
          from: query.from,
          to: query.to,
        });
        expect(day.transactions.map((row) => row.id)).toEqual([f.actual.id]);
        expect(day.transactions[0]?.allocations[0]?.expenseEligibility).toMatchObject({
          eligible: false,
          reasons,
        });
      }
      const schedule = await f.service.listFinanceRecurringOccurrences(userId, query);
      expect(
        schedule.occurrences.find((row) => row.scheduleVersionId === f.cost.data.id),
      ).toMatchObject({
        matchState: priorMatch ? "invalidated" : "expected",
        matchedAmountCents: 0,
      });
      expect(schedule.matchEvents).toHaveLength(priorMatch ? 1 : 0);
    },
  );
  it("refuses to undo a batch category that a later bill match relies on", async () => {
    const f = await fixture();
    const after = await captureFinanceBatchEffect(database.db, f.user.id, [f.actual.id]);
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await expect(
      database.db.transaction((tx) =>
        restoreFinanceBatchEffect(
          tx,
          { ...after, allocations: [] },
          after,
          {
            principal: {
              actorId: f.user.id,
              actorType: "user",
              scopes: new Set(["finances:write"]),
              userId: f.user.id,
            },
            requestId: randomUUID(),
          },
          now(),
          async () => undefined,
        ),
      ),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("bill") });
    expect(
      await database.db.query.financeTransactionAllocations.findMany({
        where: eq(financeTransactionAllocations.transactionId, f.actual.id),
      }),
    ).toMatchObject([{ id: f.allocation.id, state: "active" }]);
  });
  it("recategorizes, splits and refuses to clear a purchase already matched to a bill", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const owner = {
      principal: {
        actorId: userId,
        actorType: "user" as const,
        scopes: new Set(["finances:read", "finances:write"] as const),
        userId,
      },
      requestId: randomUUID(),
    };
    const [home] = await database.db
      .insert(financeCategories)
      .values({ userId, name: "Home", slug: "home", group: "needs" })
      .returning();
    if (!home) throw new Error("Missing category");
    const allocations = () =>
      database.db.query.financeTransactionAllocations.findMany({
        where: eq(financeTransactionAllocations.transactionId, f.actual.id),
      });
    const bill = async () =>
      (
        await f.service.listFinanceRecurringOccurrences(userId, {
          from: "2026-03-01",
          to: "2026-03-01",
        })
      ).occurrences.find((row) => row.scheduleVersionId === f.cost.data.id);
    const spending = async () =>
      (await f.service.listOverview(userId, "2026-03")).spendingThisMonth;
    const first = await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    expect(await bill()).toMatchObject({ matchedAmountCents: 10000 });

    // Clearing would leave only history behind, which spending reads as a split awaiting review.
    await expect(
      f.service.updateTransaction(f.actual.id, { category: null }, owner),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("bill") });
    expect(await allocations()).toMatchObject([{ id: f.allocation.id, state: "active" }]);

    await expect(
      f.service.updateTransaction(f.actual.id, { category: "Home" }, owner),
    ).resolves.toMatchObject({ category: "Home" });
    expect((await allocations()).map((row) => [row.categoryId, row.state]).sort()).toEqual(
      [
        [f.allocation.categoryId, "invalidated"],
        [home.id, "active"],
      ].sort(),
    );
    // The match counted the old part, so the bill asks to be matched again.
    expect(await bill()).toMatchObject({ matchState: "invalidated", matchedAmountCents: 0 });
    expect(await spending()).toBe(100);

    // The matched part is history now, but it is still there, so clearing would hide the purchase.
    await expect(
      f.service.updateTransaction(f.actual.id, { category: null }, owner),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("bill") });
    expect(await spending()).toBe(100);

    const current = await database.db.query.financeTransactions.findFirst({
      where: eq(financeTransactions.id, f.actual.id),
    });
    const active = (await allocations()).find((row) => row.state === "active");
    if (!current || !active) throw new Error("Missing recategorized purchase");
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: first.data.id,
        rationale: "The category changed",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.manageFinanceOccurrenceMatch(
      {
        ...f.match,
        allocationId: active.id,
        expectedAllocationRevision: active.revision,
        expectedTransactionRevision: current.contextualRevision.toString(),
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.setTransactionBreakdown(
      f.actual.id,
      {
        allocations: [
          { amount: 60, categoryId: f.allocation.categoryId, rationale: "Rent" },
          { amount: 40, categoryId: home.id, rationale: "Furniture" },
        ],
        expectedTransactionUpdatedAt: current.updatedAt.toISOString(),
        rationale: "Part rent, part furniture",
      },
      owner,
    );
    expect(
      (await allocations())
        .filter((row) => row.state === "active")
        .map((row) => row.amount)
        .sort(),
    ).toEqual([4000, 6000]);
    expect(await spending()).toBe(100);
  });
  it("keeps a manual transaction that a bill match or reimbursement still points at", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const remove = async (id: string) => {
      const { data } = await f.service.getFinanceTransaction(userId, id);
      if (!data.editRevision) throw new Error("Missing edit revision");
      return f.service.removeFinanceTransaction(
        id,
        {
          expectedEditRevision: data.editRevision,
          expectedTransactionUpdatedAt: data.updatedAt,
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
    };
    const kept = { code: "conflict", message: expect.stringContaining("can't be removed") };
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await expect(remove(f.actual.id)).rejects.toMatchObject(kept);

    const manual = {
      userId,
      accountId: f.account.id,
      amount: 3000,
      currencyCode: "USD",
      transactionDate: "2026-03-01",
    };
    const [lunch] = await database.db
      .insert(financeTransactions)
      .values({ ...manual, merchant: "Lunch", direction: "expense" })
      .returning();
    const [repayment] = await database.db
      .insert(financeTransactions)
      .values({ ...manual, merchant: "Alex", direction: "income" })
      .returning();
    const [mistake] = await database.db
      .insert(financeTransactions)
      .values({ ...manual, merchant: "Typed twice", direction: "expense" })
      .returning();
    if (!lunch || !repayment || !mistake) throw new Error("Missing manual transactions");
    const [share] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId,
        transactionId: lunch.id,
        categoryId: f.allocation.categoryId,
        amount: 3000,
        allocationOrder: 0,
        treatment: "reimbursable",
      })
      .returning();
    if (!share) throw new Error("Missing reimbursable share");
    const [claim] = await database.db
      .insert(financeReimbursements)
      .values({
        userId,
        allocationId: share.id,
        expectedAmount: 3000,
        receivedAmount: 3000,
        status: "received",
        rationale: "Alex paid back lunch",
      })
      .returning();
    if (!claim) throw new Error("Missing claim");
    await database.db.insert(financeReimbursementMatches).values({
      userId,
      reimbursementId: claim.id,
      creditTransactionId: repayment.id,
      amount: 3000,
      rationale: "Alex paid back lunch",
    });
    await expect(remove(lunch.id)).rejects.toMatchObject(kept);
    await expect(remove(repayment.id)).rejects.toMatchObject(kept);
    await expect(remove(mistake.id)).resolves.toMatchObject({ data: { removed: true } });
  });
  it("refuses to clear the category of a purchase whose reimbursement was cancelled", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const owner = {
      principal: {
        actorId: userId,
        actorType: "user" as const,
        scopes: new Set(["finances:read", "finances:write"] as const),
        userId,
      },
      requestId: randomUUID(),
    };
    const spending = async () =>
      (await f.service.listOverview(userId, "2026-03")).spendingThisMonth;
    await database.db
      .update(financeTransactionAllocations)
      .set({ treatment: "reimbursable" })
      .where(eq(financeTransactionAllocations.id, f.allocation.id));
    await database.db.insert(financeReimbursements).values({
      userId,
      allocationId: f.allocation.id,
      expectedAmount: 10000,
      status: "cancelled",
      cancelledAt: now(),
      rationale: "Paid by me after all",
    });
    expect(await spending()).toBe(100);
    await expect(
      f.service.updateTransaction(f.actual.id, { category: null }, owner),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("reimbursement"),
    });
    expect(await spending()).toBe(100);
    await expect(
      f.service.updateTransaction(f.actual.id, { category: "Rent" }, owner),
    ).resolves.toMatchObject({ category: "Rent" });
    expect(await spending()).toBe(100);
  });
  it("advances a confirmed bill across two paid dates and closes the prior missing alert only once", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const charge = {
      accountId: f.account.id,
      userId,
      amount: 6500,
      direction: "expense" as const,
      currencyCode: "USD",
      merchant: "Utility Direct",
    };
    const [anchor] = await database.db
      .insert(financeTransactions)
      .values({ ...charge, transactionDate: "2025-12-31" })
      .returning();
    if (!anchor) throw new Error("Missing original bill charge.");
    const [bill] = await database.db
      .insert(financeRecurringObligations)
      .values({
        userId,
        accountId: f.account.id,
        anchorTransactionId: anchor.id,
        merchant: "utility direct",
        displayName: "Utility Direct",
        kind: "bill",
        cadence: "monthly",
        expectedAmount: 6500,
        amountTolerance: 300,
        sourceCurrencyCode: "USD",
        lastObservedDate: "2025-12-31",
        nextExpectedDate: "2026-01-31",
        confidence: 10000,
        source: "user",
        status: "active",
      })
      .returning();
    if (!bill) throw new Error("Missing confirmed bill.");
    const read = () =>
      database.db.query.financeRecurringObligations.findFirst({
        where: eq(financeRecurringObligations.id, bill.id),
      });
    const alerts = () =>
      database.db
        .select()
        .from(financeAlerts)
        .where(eq(financeAlerts.recurringObligationId, bill.id));
    // Presence in February cannot clear a missed January.
    await database.db
      .insert(financeTransactions)
      .values({ ...charge, transactionDate: "2026-02-28" });
    await f.service.refreshCashflowInsights(userId);
    expect(await read()).toMatchObject({ revision: 1, nextExpectedDate: "2026-01-31" });
    expect(await alerts()).toContainEqual(
      expect.objectContaining({ type: "recurring_missing", status: "open" }),
    );
    // One delayed posting should not change the confirmed month-end anchor.
    await database.db
      .insert(financeTransactions)
      .values({ ...charge, transactionDate: "2026-02-01" });
    await f.service.refreshCashflowInsights(userId);
    await f.service.refreshCashflowInsights(userId);
    expect(await read()).toMatchObject({
      revision: 2,
      nextExpectedDate: "2026-03-31",
      lastObservedDate: "2026-02-28",
      scheduleCarry: { from: 1, through: 2 },
      source: "user",
      expectedAmount: 6500,
      anchorTransactionId: anchor.id,
    });
    expect((await alerts()).filter((row) => row.type === "recurring_missing")).toEqual([
      expect.objectContaining({ status: "resolved" }),
    ]);
  });
  it.each([
    { action: "dismiss", closed: "dismissed" },
    { action: "resolve", closed: "resolved" },
  ] as const)(
    "keeps a missing bill alert $closed until another date is missed",
    async ({ action, closed }) => {
      const f = await fixture(false, "2026-02-20");
      const statuses = async () =>
        (
          await database.db
            .select({ status: financeAlerts.status })
            .from(financeAlerts)
            .where(eq(financeAlerts.recurringObligationId, f.obligation.id))
            .orderBy(financeAlerts.createdAt)
        ).map((row) => row.status);
      const expectOn = async (nextExpectedDate: string) => {
        await database.db
          .update(financeRecurringObligations)
          .set({ nextExpectedDate })
          .where(eq(financeRecurringObligations.id, f.obligation.id));
        await f.service.refreshCashflowInsights(f.user.id);
      };
      await f.service.refreshCashflowInsights(f.user.id);
      const [alert] = await f.service.listAlerts(f.user.id);
      if (!alert) throw new Error("Missing bill alert.");
      await f.service.resolveAlert(
        alert.id,
        { action, rationale: null },
        {
          principal: {
            userId: f.user.id,
            actorId: f.user.id,
            actorType: "user",
            scopes: new Set(["finances:write"]),
          },
          requestId: randomUUID(),
        },
      );
      await f.service.refreshCashflowInsights(f.user.id);
      expect(await statuses()).toEqual([closed]);
      await expectOn("2026-02-27");
      expect(await statuses()).toEqual([closed, "open"]);
      // The payment arrives, and then the bank takes it back.
      await expectOn("2026-03-06");
      expect(await statuses()).toEqual([closed, "resolved"]);
      await expectOn("2026-02-27");
      expect(await statuses()).toEqual([closed, "resolved", "open"]);
    },
  );
  it("does not repeat a closed price alert for the same charge", async () => {
    const f = await fixture();
    const charge = {
      userId: f.user.id,
      accountId: f.account.id,
      direction: "expense" as const,
      currencyCode: "USD",
      merchant: "City Water",
      category: "Bills",
    };
    await database.db.insert(financeRecurringObligations).values({
      userId: f.user.id,
      accountId: f.account.id,
      merchant: "city water",
      displayName: "City Water",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 4000,
      amountTolerance: 300,
      sourceCurrencyCode: "USD",
      nextExpectedDate: "2026-03-20",
      confidence: 10000,
      source: "user",
      status: "active",
    });
    await database.db.insert(financeTransactions).values(
      ["2025-11-20", "2025-12-20", "2026-01-20", "2026-02-20"].map((transactionDate, index) => ({
        ...charge,
        transactionDate,
        amount: index === 3 ? 9000 : 4000,
      })),
    );
    await f.service.refreshCashflowInsights(f.user.id);
    const changed = async () =>
      (await f.service.listAlerts(f.user.id)).filter((row) => row.type.endsWith("_changed"));
    const [alert] = await changed();
    if (!alert) throw new Error("Missing price alert.");
    await database.db
      .update(financeAlerts)
      .set({ status: "dismissed", resolvedAt: now() })
      .where(eq(financeAlerts.id, alert.id));
    await f.service.refreshCashflowInsights(f.user.id);
    expect(await changed()).toEqual([]);
  });
  it("advances a confirmed bill whose price moved a little or whose bank calls it a transfer", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const bill = {
      userId,
      accountId: f.account.id,
      kind: "bill" as const,
      cadence: "monthly" as const,
      amountTolerance: 0,
      sourceCurrencyCode: "USD",
      nextExpectedDate: "2026-02-20",
      confidence: 10000,
      source: "user" as const,
      status: "active" as const,
    };
    await database.db.insert(financeRecurringObligations).values([
      { ...bill, merchant: "stream club", displayName: "Stream", expectedAmount: 814 },
      { ...bill, merchant: "home rental", displayName: "Rent", expectedAmount: 500_000 },
      { ...bill, merchant: "price jump", displayName: "Jump", expectedAmount: 1_000 },
    ]);
    const charge = {
      userId,
      accountId: f.account.id,
      direction: "expense" as const,
      currencyCode: "USD",
      transactionDate: "2026-02-20",
    };
    await database.db.insert(financeTransactions).values([
      { ...charge, merchant: "Stream Club", amount: 815 },
      {
        ...charge,
        merchant: "Home Rental",
        amount: 500_000,
        reconciliationStatus: "candidate" as const,
      },
      { ...charge, merchant: "Price Jump", amount: 2_000 },
    ]);
    await f.service.refreshCashflowInsights(userId);
    const rows = await database.db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const next = Object.fromEntries(rows.map((row) => [row.displayName, row.nextExpectedDate]));
    expect(next).toMatchObject({
      Stream: "2026-03-20",
      Rent: "2026-03-20",
      Jump: "2026-02-20",
    });
  });
  it("advances a monthly bill paid up to a week off unless another date could explain it", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const shared = { userId, accountId: f.account.id };
    // Today is March 1.
    const cases = [
      { name: "Late", due: "2026-02-20", paid: ["2026-02-26"], next: "2026-03-20" },
      { name: "Early", due: "2026-02-24", paid: ["2026-02-18"], next: "2026-03-24" },
      { name: "Moved", due: "2026-03-02", paid: ["2026-02-24"], next: "2026-03-02" },
      { name: "Twice", due: "2026-02-20", paid: ["2026-02-14", "2026-02-26"], next: "2026-02-20" },
      { name: "Usual", due: "2026-02-20", paid: ["2026-02-21", "2026-02-26"], next: "2026-03-20" },
      { name: "Biweekly", due: "2026-02-20", paid: ["2026-02-26"], next: "2026-02-20" },
      { name: "Twin", due: "2026-02-10", paid: ["2026-02-16"], next: "2026-02-10" },
      { name: "Twin", due: "2026-02-16", paid: [], next: "2026-03-16" },
    ];
    await database.db.insert(financeRecurringObligations).values(
      cases.map(({ name, due }) => ({
        ...shared,
        merchant: name.toLowerCase(),
        displayName: name,
        kind: "bill" as const,
        cadence: name === "Biweekly" ? ("biweekly" as const) : ("monthly" as const),
        expectedAmount: 6500,
        amountTolerance: 0,
        sourceCurrencyCode: "USD",
        nextExpectedDate: due,
        confidence: 10000,
        source: "user" as const,
        status: "active" as const,
        anchorTransactionId: randomUUID(),
      })),
    );
    await database.db.insert(financeTransactions).values(
      cases.flatMap(({ name, paid }) =>
        paid.map((transactionDate) => ({
          ...shared,
          merchant: name,
          amount: 6500,
          direction: "expense" as const,
          currencyCode: "USD",
          transactionDate,
        })),
      ),
    );
    await f.service.refreshCashflowInsights(userId);
    const rows = await database.db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const dates = (list: { name: string; next: string | null }[]) =>
      list.map(({ name, next }) => `${name} ${next}`).sort();
    expect(
      dates(
        rows
          .filter((row) => row.source === "user" && row.anchorTransactionId)
          .map((row) => ({ name: row.displayName, next: row.nextExpectedDate })),
      ),
    ).toEqual(dates(cases));
  });
  it("does not infer settlement from partial, foreign, pending, ambiguous or off-account charges", async () => {
    const f = await fixture();
    const userId = f.user.id;
    const [other] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        institution: "Local fixture",
        provider: "manual",
        name: "Other",
        currencyCode: "USD",
        status: "manual",
      })
      .returning();
    if (!other) throw new Error("Missing second account.");
    const charge = {
      accountId: f.account.id,
      userId,
      amount: 6500,
      direction: "expense" as const,
      currencyCode: "USD",
      transactionDate: "2026-02-28",
    };
    const rows = await database.db
      .insert(financeRecurringObligations)
      .values(
        ["partial", "foreign", "pending", "duplicate", "other", "competing", "competing"].map(
          (merchant) => ({
            accountId: f.account.id,
            userId,
            merchant,
            displayName: merchant,
            kind: "bill" as const,
            cadence: "monthly" as const,
            expectedAmount: 6500,
            amountTolerance: 300,
            nextExpectedDate: "2026-02-28",
            confidence: 10000,
            source: "user" as const,
            status: "active" as const,
            anchorTransactionId: randomUUID(),
            sourceCurrencyCode: "USD",
          }),
        ),
      )
      .returning();
    await database.db.insert(financeTransactions).values([
      { ...charge, merchant: "partial", amount: 6400 },
      { ...charge, merchant: "foreign", currencyCode: "EUR" },
      { ...charge, merchant: "pending", pending: true },
      { ...charge, merchant: "duplicate" },
      { ...charge, merchant: "duplicate" },
      { ...charge, merchant: "other", accountId: other.id },
      { ...charge, merchant: "competing" },
    ]);
    await f.service.refreshCashflowInsights(userId);
    const updated = await database.db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    expect(updated).toEqual(expect.arrayContaining(rows));
  });
  it("uses full current schedule matches instead of the gross posting for a confirmed bill", async () => {
    for (const amountCents of [4000, 10000]) {
      const f = await fixture();
      await database.db
        .update(financeRecurringObligations)
        .set({ nextExpectedDate: "2026-03-01", merchant: f.actual.merchant })
        .where(eq(financeRecurringObligations.id, f.obligation.id));
      await f.service.manageFinanceOccurrenceMatch({ ...f.match, amountCents }, f.context);
      await f.service.refreshCashflowInsights(f.user.id);
      const result = await database.db.query.financeRecurringObligations.findFirst({
        where: eq(financeRecurringObligations.id, f.obligation.id),
      });
      expect(result).toMatchObject(
        amountCents === 10000
          ? { revision: 3, nextExpectedDate: "2026-03-08", scheduleCarry: { from: 2, through: 3 } }
          : { revision: 2, nextExpectedDate: "2026-03-01" },
      );
      const schedule = await f.service.listFinanceRecurringOccurrences(f.user.id, {
        from: "2026-03-01",
        to: "2026-03-08",
      });
      expect(schedule.occurrences).toContainEqual(
        expect.objectContaining({
          localDate: "2026-03-01",
          matchedAmountCents: amountCents,
          inCurrentSchedule: true,
        }),
      );
    }
  });
  it("preserves unchanged pay and bill schedules across repeated confirmations, rejects stale edits and invalidates a real amount change", async () => {
    const f = await fixture();
    const scope = { from: "2026-03-01", to: "2026-04-06" };
    const read = () => f.service.listFinanceRecurringOccurrences(f.user.id, scope);
    const before = await read();
    expect(new Set(before.occurrences.map((row) => row.source.id))).toEqual(
      new Set([f.income.id, f.obligation.id]),
    );
    const setup = createFinanceSetupDraftService({ db: database.db, now });
    const confirm = (revision: number, amountCents = 300000) =>
      setup.confirmFinanceSetupDraft(
        {
          payReview: {},
          pay: [{ id: f.income.id, revision, keep: true, amountCents }],
          bills: [{ id: f.obligation.id, revision, keep: true }],
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
    await confirm(2);
    await expect(confirm(2)).rejects.toMatchObject({ code: "conflict" });
    await confirm(3);
    expect(await read()).toEqual(before);
    await confirm(4, 310000);
    const changed = await read();
    expect(changed.unavailableSources).toContainEqual({
      source: { kind: "income", id: f.income.id },
      reason: "source_changed",
    });
    expect(changed.occurrences.every((row) => row.source.id === f.obligation.id)).toBe(true);
  });
  it.each([
    ["the next bill", undefined, "2026-03-06", "2026-03-01", "2026-03-06"],
    // A schedule can start on the very bill whose cost changes.
    ["the day its schedule starts", undefined, "2026-02-01", undefined, "2026-02-01"],
    ["the bill after the ones already paid", "paid", "2026-03-01", "2026-03-01", "2026-03-02"],
  ])("keeps a bill's dates at its new cost from %s", async (_name, paid, next, last, first) => {
    const f = await fixture(false, next);
    if (paid) await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    const change = {
      operation: "confirm_cost" as const,
      itemType: "obligation" as const,
      itemId: f.obligation.id,
      expectedRevision: 2,
      expectedAmountCents: f.obligation.expectedAmount,
      newAmountCents: 12_345,
      cadence: "weekly" as const,
      accountId: f.account.id,
      currencyCode: "USD",
      fixedness: "variable" as const,
      asOf: "2026-03-01",
      idempotencyKey: randomUUID(),
    };
    await f.service.manageFinanceRecurringItem(change, f.context);
    await f.service.manageFinanceRecurringItem(change, f.context);
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-02-01",
      to: "2026-03-31",
    });
    expect(view.unavailableSources).toEqual([]);
    const rows = view.occurrences.filter((item) => item.source.id === f.obligation.id);
    const changed = rows.filter((item) => item.expectedAmountCents === 12_345);
    expect(changed.length).toBeGreaterThan(0);
    expect(
      changed.every((item) => item.localDate >= first && item.amountBasis === "variable"),
    ).toBe(true);
    // Every week is still there once: earlier ones at the old cost, later ones at the new.
    expect(new Set(rows.map((item) => item.localDate)).size).toBe(rows.length);
    expect(rows).toHaveLength(9);
    if (last)
      expect(rows.filter((item) => item.localDate <= last)).toEqual(
        rows.filter((item) => item.expectedAmountCents === f.obligation.expectedAmount),
      );
    const schedules = (await f.service.listFinanceRecurringSchedules(f.user.id)).filter(
      (item) => item.source.id === f.obligation.id,
    );
    expect(schedules).toEqual([
      expect.objectContaining({
        supersedesId: f.cost.data.id,
        sourceRevision: 3,
        effectiveFrom: first,
        anchorLocalDate: "2026-02-01",
        amountCents: 12_345,
      }),
    ]);
  });
  it("keeps a bill's confirmed dates through a pause and resume", async () => {
    const f = await fixture(false, "2026-03-08");
    const actor = {
      principal: {
        userId: f.user.id,
        actorId: f.user.id,
        actorType: "user" as const,
        scopes: new Set(["finances:write" as const]),
      },
      requestId: randomUUID(),
    };
    const read = () =>
      f.service.listFinanceRecurringOccurrences(f.user.id, {
        from: "2026-03-08",
        to: "2026-03-08",
      });
    const bill = async () =>
      (await read()).occurrences.filter((row) => row.source.id === f.obligation.id);
    expect(await bill()).toHaveLength(1);
    const set = async (status: "active" | "paused") => {
      const row = await database.db.query.financeRecurringObligations.findFirst({
        where: eq(financeRecurringObligations.id, f.obligation.id),
      });
      await f.service.updateRecurringObligation(
        f.obligation.id,
        { status, expectedRevision: row?.revision ?? 0 },
        actor,
      );
    };
    await set("paused");
    expect(await bill()).toHaveLength(0);
    await set("active");
    expect(await bill()).toHaveLength(1);
    expect((await read()).unavailableSources).toEqual([]);
  });
  it("leaves a bill's dates to the person when its schedule had already stopped applying", async () => {
    const f = await fixture();
    await database.db
      .update(financeRecurringObligations)
      .set({ revision: 5, nextExpectedDate: "2026-03-11" })
      .where(eq(financeRecurringObligations.id, f.obligation.id));
    await f.service.manageFinanceRecurringItem(
      {
        operation: "confirm_cost",
        itemType: "obligation",
        itemId: f.obligation.id,
        expectedRevision: 5,
        expectedAmountCents: f.obligation.expectedAmount,
        newAmountCents: 12_345,
        cadence: "weekly",
        accountId: f.account.id,
        currencyCode: "USD",
        fixedness: "fixed",
        asOf: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const schedules = await f.service.listFinanceRecurringSchedules(f.user.id);
    expect(schedules.find((item) => item.source.id === f.obligation.id)?.id).toBe(f.cost.data.id);
  });
  async function statement(
    f: Awaited<ReturnType<typeof fixture>>,
    validUntil = "2026-05-01T00:00:00Z",
  ) {
    const sources = await f.service.listFinanceBalanceBasisSources(f.user.id, {
      accountIds: [f.account.id],
    });
    expect(sources.coverage).toMatchObject({ complete: true, truncated: false });
    return f.service.confirmFinanceBalanceBasis(
      {
        accountId: f.account.id,
        kind: "current",
        amountCents: 100000,
        currencyCode: "USD",
        asOf: now().toISOString(),
        validUntil,
        protectedFloorCents: 0,
        expectedAccountRevision: f.account.contextualRevision.toString(),
        expectedBasisRevision: 0,
        reflections: sources.transactions.map((row) => ({
          transactionId: row.id,
          transactionRevision: row.transactionRevision,
          reimbursementRelationshipRevision: row.reimbursementRelationshipRevision,
          reflection: "included" as const,
        })),
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
  }
  async function closePreviousPayday(
    f: Awaited<ReturnType<typeof fixture>>,
    transactionDate = "2026-02-28",
  ) {
    const [salary] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic salary",
        amount: 300000,
        currencyCode: "USD",
        direction: "income",
        transactionDate,
        category: "Income",
        categorySource: "user",
        categoryConfidence: 10000,
      })
      .returning();
    if (!salary) throw new Error("Missing synthetic salary");
    const schedule = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-02-28",
      to: "2026-02-28",
    });
    const payday = schedule.occurrences.find((row) => row.source.kind === "income");
    if (!payday) throw new Error("Missing previous payday");
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "match_income",
        occurrence: {
          scheduleVersionId: payday.scheduleVersionId,
          localDate: payday.localDate,
          slot: payday.slot,
        },
        transactionId: salary.id,
        expectedTransactionRevision: salary.contextualRevision.toString(),
        expectedReimbursementRelationshipRevision:
          salary.reimbursementRelationshipRevision.toString(),
        amountCents: 300000,
        currencyCode: "USD",
        rationale: "Explicit previous salary",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
  }

  it("rechecks a date-only bill and timestamped paycheck across the owner’s midnight", async () => {
    const f = await fixture();
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, f.user.id));
    await closePreviousPayday(f, "2026-03-01T04:59:00Z");
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    const result = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-02-28",
      to: "2026-03-01",
      accountIds: [f.account.id],
    });
    expect(result.occurrences).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          localDate: "2026-02-28",
          matchState: "matched",
          matchedAmountCents: 300000,
        }),
        expect.objectContaining({
          localDate: "2026-03-01",
          matchState: "matched",
          matchedAmountCents: 10000,
        }),
      ]),
    );
  });

  it.each(["retained", "replaced"] as const)(
    "keeps persisted matches valid across scoped relationship history reads (%s)",
    async (transactionSet) => {
      const f = await fixture();
      const [peerAccount] = await database.db
        .insert(financeAccounts)
        .values({
          userId: f.user.id,
          provider: "manual",
          name: "Excluded duplicate source",
          institution: "Local fixture",
          kind: "cash",
          currencyCode: "USD",
          ownershipType: "individual",
          ownershipShareBps: 10000,
          includeInPlanning: false,
        })
        .returning();
      if (!peerAccount) throw new Error("Missing duplicate account");
      const [peer, replacementPeer] = await database.db
        .insert(financeTransactions)
        .values(
          Array.from({ length: 2 }, () => ({
            userId: f.user.id,
            accountId: peerAccount.id,
            merchant: "Duplicate synthetic bill",
            amount: 10000,
            currencyCode: "USD",
            providerDirection: "expense" as const,
            direction: "expense" as const,
            transactionDate: "2026-03-01",
            category: "Rent",
            categorySource: "user" as const,
          })),
        )
        .returning();
      const [event] = await database.db
        .insert(financeEconomicEvents)
        .values({ userId: f.user.id, kind: "duplicate", stableKey: randomUUID() })
        .returning();
      if (!peer || !replacementPeer || !event) throw new Error("Missing duplicate evidence");
      const relationship = {
        userId: f.user.id,
        economicEventId: event.id,
        relationship: "duplicate" as const,
        transactionIds: [f.actual.id, peer.id],
        provenance: {
          actorId: f.user.id,
          actorType: "user",
          confidence: 1,
          evidence: {},
          maintenanceRunId: null,
          observedAt: now().toISOString(),
          requestId: randomUUID(),
          sourceId: null,
        },
      };
      // Both versions predate the match. A superseding relationship can drop
      // the selected transaction without changing its historical fingerprint.
      await database.db.insert(financeTransactionRelationships).values([
        {
          ...relationship,
          rationale: "Initial duplicate evidence",
          createdAt: new Date(now().getTime() - 2000),
        },
        {
          ...relationship,
          transactionIds:
            transactionSet === "replaced"
              ? [peer.id, replacementPeer.id]
              : relationship.transactionIds,
          rationale: "Reviewed duplicate evidence",
          createdAt: new Date(now().getTime() - 1000),
        },
      ]);
      const matched = await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
      await statement(f);
      const stored = await database.db.query.financeOccurrenceMatchEvents.findFirst({
        where: eq(financeOccurrenceMatchEvents.id, matched.data.id),
      });
      if (!stored) throw new Error("Missing immutable occurrence match");
      const query = {
        from: "2026-03-01",
        to: "2026-04-30",
        accountIds: [f.account.id],
        selectedIncomeStreamId: f.income.id,
      };
      const current = await f.service.getFinanceCashflowProjection(f.user.id, query);
      expect(current.projection).toMatchObject({
        status: "estimated",
        endingBalanceMinorUnits: 360000,
      });
      expect(
        current.schedule.occurrences.find(
          (row) => row.scheduleVersionId === f.cost.data.id && row.localDate === "2026-03-01",
        ),
      ).toMatchObject({ matchState: "matched", matchedAmountCents: 10000 });
      expect(
        await database.db.query.financeOccurrenceMatchEvents.findFirst({
          where: eq(financeOccurrenceMatchEvents.id, matched.data.id),
        }),
      ).toEqual(stored);

      // A real post-match recognition change must still invalidate confirmation.
      await database.db.insert(financeTransactionRelationships).values({
        ...relationship,
        relationship: "split",
        rationale: "The actual is now a split parent",
        createdAt: now(),
      });
      const changed = await f.service.getFinanceCashflowProjection(f.user.id, query);
      expect(
        changed.schedule.occurrences.find(
          (row) => row.scheduleVersionId === f.cost.data.id && row.localDate === "2026-03-01",
        ),
      ).toMatchObject({ matchState: "invalidated" });
      expect(changed.projection).toMatchObject({
        status: "unavailable",
        reasons: [{ code: "unknown_amount" }],
      });
    },
  );

  it("reviews historical current revisions separately and refuses an incomplete balance statement", async () => {
    const f = await fixture();
    const [old] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Historical included expense",
        amount: 500,
        currencyCode: "USD",
        direction: "expense",
        transactionDate: "2025-01-01",
        category: "Rent",
        categorySource: "user",
      })
      .returning();
    const timeline = await f.service.listFinanceCashflowSources(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(timeline.transactions.map((row) => row.id)).not.toContain(old?.id);
    const review = await f.service.listFinanceBalanceBasisSources(f.user.id, {
      accountIds: [f.account.id],
    });
    expect(review.transactions.map((row) => row.id)).toContain(old?.id);
    expect(
      (await f.service.listFinanceBalanceBasisSources(f.user.id, { accountIds: [] })).transactions,
    ).toEqual([]);
    await expect(
      f.service.confirmFinanceBalanceBasis(
        {
          accountId: f.account.id,
          kind: "current",
          amountCents: 100000,
          currencyCode: "USD",
          asOf: now().toISOString(),
          validUntil: "2026-05-01T00:00:00Z",
          protectedFloorCents: 0,
          expectedAccountRevision: f.account.contextualRevision.toString(),
          expectedBasisRevision: 0,
          reflections: [
            {
              transactionId: f.actual.id,
              transactionRevision: f.actual.contextualRevision.toString(),
              reimbursementRelationshipRevision:
                f.actual.reimbursementRelationshipRevision.toString(),
              reflection: "included",
            },
          ],
          idempotencyKey: randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-03-01",
      to: "2026-04-30",
      selectedIncomeStreamId: f.income.id,
    });
    expect(view.projection).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 360000 });
  });

  it("shares one canonical allocation capacity across two occurrence matches without double cash", async () => {
    const f = await fixture();
    await f.service.manageFinanceOccurrenceMatch({ ...f.match, amountCents: 4000 }, f.context);
    await f.service.manageFinanceOccurrenceMatch(
      {
        ...f.match,
        occurrence: { ...f.match.occurrence, localDate: "2026-03-08" },
        amountCents: 6000,
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await statement(f);
    expect(
      (
        await f.service.getFinanceCashflowProjection(f.user.id, {
          from: "2026-03-01",
          to: "2026-04-30",
          selectedIncomeStreamId: f.income.id,
        })
      ).projection,
    ).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 360000 });
  });

  it("preserves separate canonical allocation identities for multiple matches to one transaction", async () => {
    const f = await fixture();
    await database.db
      .update(financeTransactionAllocations)
      .set({ state: "invalidated" })
      .where(eq(financeTransactionAllocations.id, f.allocation.id));
    const allocations = await database.db
      .insert(financeTransactionAllocations)
      .values(
        [4000, 6000].map((amount, allocationOrder) => ({
          userId: f.user.id,
          transactionId: f.actual.id,
          categoryId: f.allocation.categoryId,
          amount,
          allocationOrder,
          treatment: "personal" as const,
        })),
      )
      .returning();
    for (const allocation of allocations)
      await f.service.manageFinanceOccurrenceMatch(
        {
          ...f.match,
          allocationId: allocation.id,
          expectedAllocationRevision: allocation.revision,
          amountCents: allocation.amount,
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
    await statement(f);
    expect(
      (
        await f.service.getFinanceCashflowProjection(f.user.id, {
          from: "2026-03-01",
          to: "2026-04-30",
          selectedIncomeStreamId: f.income.id,
        })
      ).projection,
    ).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 360000 });
  });

  it("retains an unpaid fixed predecessor before its successor boundary and withholds the estimate", async () => {
    const f = await fixture();
    await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-03-01",
        anchorLocalDate: "2026-03-01",
        amountCents: 12000,
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await closePreviousPayday(f);
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-02-22",
      to: "2026-03-31",
      selectedIncomeStreamId: f.income.id,
    });
    expect(
      view.schedule.occurrences.find(
        (row) => row.scheduleVersionId === f.cost.data.id && row.localDate === "2026-02-22",
      ),
    ).toMatchObject({ inCurrentSchedule: true, remainingExpectedCents: 10000 });
    expect(view.projection.status).toBe("unavailable");
    expect(
      view.projection.status === "unavailable" &&
        view.projection.reasons.map((reason) => reason.code),
    ).toContain("overdue_expected");
  });

  it("keeps a reversed unpaid variable predecessor unknown inside its original effective interval", async () => {
    const f = await fixture();
    const variable = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-02-15",
        anchorLocalDate: "2026-02-15",
        amountBasis: "variable",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const match = await f.service.manageFinanceOccurrenceMatch(
      {
        ...f.match,
        occurrence: { scheduleVersionId: variable.data.id, localDate: "2026-02-22", slot: 0 },
      },
      f.context,
    );
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: match.data.id,
        rationale: "Correct variable schedule",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 3,
        supersedesId: variable.data.id,
        effectiveFrom: "2026-03-01",
        anchorLocalDate: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await closePreviousPayday(f);
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-02-22",
      to: "2026-04-30",
      selectedIncomeStreamId: f.income.id,
    });
    expect(
      view.schedule.occurrences.some(
        (row) => row.scheduleVersionId === variable.data.id && row.amountBasis === "variable",
      ),
    ).toBe(true);
    expect(view.schedule.matchEvents.some((row) => row.kind === "reverse")).toBe(true);
    expect(
      view.schedule.occurrences.find(
        (row) => row.scheduleVersionId === variable.data.id && row.localDate === "2026-02-22",
      ),
    ).toMatchObject({ inCurrentSchedule: true, remainingExpectedCents: 10000 });
    expect(view.projection.status).toBe("unavailable");
    expect(
      view.projection.status === "unavailable" &&
        view.projection.reasons.map((reason) => reason.code),
    ).toContain("unknown_amount");
  });

  it("uses today's next payday while retaining reversed variable history outside its effective interval", async () => {
    const f = await fixture();
    const variable = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-02-15",
        anchorLocalDate: "2026-02-15",
        amountBasis: "variable",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const match = await f.service.manageFinanceOccurrenceMatch(
      {
        ...f.match,
        occurrence: { scheduleVersionId: variable.data.id, localDate: "2026-03-01", slot: 0 },
      },
      f.context,
    );
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: match.data.id,
        rationale: "Correct variable schedule",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 3,
        supersedesId: variable.data.id,
        effectiveFrom: "2026-03-01",
        anchorLocalDate: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await closePreviousPayday(f);
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-02-28",
      to: "2026-04-30",
      selectedIncomeStreamId: f.income.id,
    });
    expect(
      view.schedule.occurrences.some(
        (row) => row.scheduleVersionId === variable.data.id && row.amountBasis === "variable",
      ),
    ).toBe(true);
    expect(view.schedule.matchEvents.some((row) => row.kind === "reverse")).toBe(true);
    expect(
      view.schedule.occurrences.find(
        (row) => row.scheduleVersionId === variable.data.id && row.localDate === "2026-03-01",
      ),
    ).toMatchObject({ inCurrentSchedule: false, remainingExpectedCents: 0 });
    expect(view.projection).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 350000 });
  });

  it("retains historical irregular disclosure without blocking a fixed successor's current forecast", async () => {
    const f = await fixture();
    const irregular = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-02-15",
        cadence: "irregular",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 3,
        supersedesId: irregular.data.id,
        effectiveFrom: "2026-03-01",
        anchorLocalDate: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await closePreviousPayday(f);
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-02-22",
      to: "2026-04-30",
      selectedIncomeStreamId: f.income.id,
    });
    expect(view.schedule.unavailableSources).toContainEqual({
      source: f.costInput.source,
      reason: "irregular_cadence",
    });
    expect(view.projection).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 350000 });
    const current = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(current.unavailableSources).not.toContainEqual({
      source: f.costInput.source,
      reason: "irregular_cadence",
    });
  });

  it("does not classify out-of-scope cash or unexplained in-scope actuals as eligible projection cash", async () => {
    const f = await fixture();
    const [excludedAccount] = await database.db
      .insert(financeAccounts)
      .values({
        userId: f.user.id,
        name: "Unselected synthetic account",
        institution: "Local fixture",
        provider: "manual",
        kind: "cash",
        currencyCode: "USD",
        includeInPlanning: true,
      })
      .returning();
    if (!excludedAccount) throw new Error("Missing excluded account");
    await database.db.insert(financeTransactions).values({
      userId: f.user.id,
      accountId: excludedAccount.id,
      merchant: "Out of scope unclassified cash",
      amount: 500,
      currencyCode: "USD",
      direction: "expense",
      transactionDate: "2026-03-01",
      category: null,
    });
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await statement(f);
    const query = {
      from: "2026-03-01",
      to: "2026-04-30",
      accountIds: [f.account.id],
      selectedIncomeStreamId: f.income.id,
    };
    expect((await f.service.getFinanceCashflowProjection(f.user.id, query)).projection.status).toBe(
      "estimated",
    );
    await database.db
      .update(financeTransactions)
      .set({ category: null })
      .where(eq(financeTransactions.id, f.actual.id));
    expect((await f.service.getFinanceCashflowProjection(f.user.id, query)).projection.status).toBe(
      "unavailable",
    );
  });

  it("binds both actual generations so a reimbursement graph ABA cannot resurrect an old match or replay stale input", async () => {
    const f = await fixture();
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Explicit synthetic income",
        amount: 10000,
        currencyCode: "USD",
        direction: "income",
        transactionDate: "2026-03-01",
        category: "Income",
        categorySource: "user",
      })
      .returning();
    if (!credit) throw new Error("Missing credit");
    const schedule = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-31",
      to: "2026-03-31",
    });
    const payday = schedule.occurrences.find((row) => row.source.kind === "income");
    if (!payday) throw new Error("Missing payday");
    const input = {
      operation: "match_income" as const,
      occurrence: {
        scheduleVersionId: payday.scheduleVersionId,
        localDate: payday.localDate,
        slot: payday.slot,
      },
      transactionId: credit.id,
      expectedTransactionRevision: credit.contextualRevision.toString(),
      expectedReimbursementRelationshipRevision:
        credit.reimbursementRelationshipRevision.toString(),
      amountCents: 10000,
      currencyCode: "USD",
      rationale: "Explicit income before relationship change",
      idempotencyKey: randomUUID(),
    };
    const matched = await f.service.manageFinanceOccurrenceMatch(input, f.context);
    expect(matched.data.reimbursementRelationshipRevision).toBe(
      credit.reimbursementRelationshipRevision.toString(),
    );
    await statement(f);
    await database.db
      .update(financeTransactionAllocations)
      .set({ treatment: "reimbursable" })
      .where(eq(financeTransactionAllocations.id, f.allocation.id));
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        userId: f.user.id,
        allocationId: f.allocation.id,
        expectedAmount: 10000,
        rationale: "Synthetic reimbursement",
      })
      .returning();
    if (!reimbursement) throw new Error("Missing reimbursement");
    const [link] = await database.db
      .insert(financeReimbursementMatches)
      .values({
        userId: f.user.id,
        reimbursementId: reimbursement.id,
        creditTransactionId: credit.id,
        amount: 10000,
        rationale: "Synthetic graph transition",
      })
      .returning();
    if (!link) throw new Error("Missing graph link");
    await database.db
      .delete(financeReimbursementMatches)
      .where(eq(financeReimbursementMatches.id, link.id));
    const [current] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, credit.id));
    expect(current?.contextualRevision).toBe(credit.contextualRevision);
    expect(current?.reimbursementRelationshipRevision).toBeGreaterThan(
      credit.reimbursementRelationshipRevision,
    );
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-31",
      to: "2026-03-31",
    });
    expect(view.occurrences.find((row) => row.source.kind === "income")?.matchState).toBe(
      "invalidated",
    );
    await expect(
      f.service.manageFinanceOccurrenceMatch({ ...input, idempotencyKey: randomUUID() }, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(
      (
        await f.service.getFinanceCashflowProjection(f.user.id, {
          from: "2026-03-01",
          to: "2026-03-31",
          selectedIncomeStreamId: f.income.id,
        })
      ).projection.status,
    ).toBe("unavailable");
  });

  it.each(["repayment", "refund"] as const)(
    "keeps an included canonical %s in opening cash without adding recurring income",
    async (kind) => {
      const f = await fixture();
      const [credit] = await database.db
        .insert(financeTransactions)
        .values({
          userId: f.user.id,
          accountId: f.account.id,
          merchant: `Synthetic ${kind}`,
          amount: 2000,
          currencyCode: "USD",
          direction: "income",
          transactionDate: "2026-03-01",
          category: "Income",
          categorySource: "user",
        })
        .returning();
      if (!credit) throw new Error("Missing credit");
      if (kind === "repayment") {
        await database.db
          .update(financeTransactionAllocations)
          .set({ treatment: "reimbursable" })
          .where(eq(financeTransactionAllocations.id, f.allocation.id));
        const [reimbursement] = await database.db
          .insert(financeReimbursements)
          .values({
            userId: f.user.id,
            allocationId: f.allocation.id,
            expectedAmount: 10000,
            receivedAmount: 2000,
            status: "partially_received",
            rationale: "Synthetic repayment",
          })
          .returning();
        if (!reimbursement) throw new Error("Missing reimbursement");
        await database.db.insert(financeReimbursementMatches).values({
          userId: f.user.id,
          reimbursementId: reimbursement.id,
          creditTransactionId: credit.id,
          amount: 2000,
          rationale: "Synthetic repayment link",
        });
      } else {
        const [event] = await database.db
          .insert(financeEconomicEvents)
          .values({ userId: f.user.id, kind: "refund", stableKey: randomUUID() })
          .returning();
        if (!event) throw new Error("Missing refund event");
        await database.db.insert(financeTransactionRelationships).values({
          userId: f.user.id,
          economicEventId: event.id,
          relationship: "refund",
          transactionIds: [f.actual.id, credit.id],
          rationale: "Explicit synthetic refund",
          provenance: {
            actorId: f.user.id,
            actorType: "user",
            confidence: 1,
            evidence: {},
            maintenanceRunId: null,
            observedAt: now().toISOString(),
            requestId: randomUUID(),
            sourceId: null,
          },
        });
      }
      const sources = await f.service.listFinanceBalanceBasisSources(f.user.id, {
        accountIds: [f.account.id],
      });
      const currentCredit = sources.transactions.find((row) => row.id === credit.id);
      expect(currentCredit?.incomeEligibility).toEqual({
        eligible: false,
        reasons: ["reimbursement_or_refund_credit"],
      });
      await statement(f);
      const view = await f.service.getFinanceCashflowProjection(f.user.id, {
        from: "2026-03-01",
        to: "2026-03-31",
        selectedIncomeStreamId: f.income.id,
      });
      expect(view.projection).toMatchObject({
        status: "estimated",
        openingBalanceMinorUnits: 100000,
        endingBalanceMinorUnits: 350000,
        expectedEndPaydayIncomeMinorUnits: 300000,
      });
      expect(
        view.projection.status === "estimated" &&
          view.projection.evidence.actualMovements.some(
            (row) => row.id === `transaction:${credit.id}`,
          ),
      ).toBe(false);
      const payday = view.schedule.occurrences.find((row) => row.source.kind === "income");
      if (!payday || !currentCredit) throw new Error("Missing current income source");
      await expect(
        f.service.manageFinanceOccurrenceMatch(
          {
            operation: "match_income",
            occurrence: {
              scheduleVersionId: payday.scheduleVersionId,
              localDate: payday.localDate,
              slot: payday.slot,
            },
            transactionId: credit.id,
            expectedTransactionRevision: currentCredit.transactionRevision,
            expectedReimbursementRelationshipRevision:
              currentCredit.reimbursementRelationshipRevision,
            amountCents: 2000,
            currencyCode: "USD",
            rationale: "Must not become recurring income",
            idempotencyKey: randomUUID(),
          },
          f.context,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    },
  );

  it("keeps legacy NULL balance reflection generations unknown without inventing a current revision", async () => {
    const f = await fixture();
    // Seed a pre-generation legacy statement without mutating immutable history.
    const [legacy] = await database.db
      .insert(financeCashBalanceBases)
      .values({
        userId: f.user.id,
        actorUserId: f.user.id,
        accountId: f.account.id,
        basisRevision: 1,
        accountContextualRevision: f.account.contextualRevision,
        kind: "current",
        amountCents: 100000,
        currencyCode: "USD",
        asOf: now(),
        validUntil: new Date("2026-05-01T00:00:00Z"),
        protectedFloorCents: 0,
      })
      .returning();
    if (!legacy) throw new Error("Missing legacy basis");
    await database.db.insert(financeBalanceInclusions).values({
      userId: f.user.id,
      basisId: legacy.id,
      transactionId: f.actual.id,
      transactionContextualRevision: f.actual.contextualRevision,
      reflection: "included",
    });
    const bases = await f.service.listFinanceBalanceBases(f.user.id, [f.account.id]);
    expect(bases[0]?.reflections[0]?.reimbursementRelationshipRevision).toBeNull();
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-31",
      selectedIncomeStreamId: f.income.id,
    });
    expect(view.projection).toMatchObject({
      status: "unavailable",
      reasons: [{ code: "actual_review_required" }],
    });
  });

  it("expands stable month-end identities without creating occurrence rows on reads", async () => {
    const f = await fixture();
    const broad = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-04-30",
    });
    const narrow = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-31",
      to: "2026-04-01",
    });
    expect(narrow.occurrences.find((row) => row.source.kind === "income")?.key).toBe(
      broad.occurrences.find(
        (row) => row.source.kind === "income" && row.localDate === "2026-03-31",
      )?.key,
    );
    expect(
      broad.occurrences.some(
        (row) => row.source.kind === "income" && row.localDate === "2026-04-30",
      ),
    ).toBe(true);
    expect(
      await database.db
        .select()
        .from(financeRecurringOccurrences)
        .where(eq(financeRecurringOccurrences.userId, f.user.id)),
    ).toHaveLength(0);
  });
  it("matches once, replays once and records a full immutable one-time reversal", async () => {
    const f = await fixture();
    const first = await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    expect(await f.service.manageFinanceOccurrenceMatch(f.match, f.context)).toEqual(first);
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-01",
    });
    expect(view.occurrences[0]).toMatchObject({
      matchState: "matched",
      matchedAmountCents: 10000,
      remainingExpectedCents: 0,
    });
    expect(view.matchEvents).toHaveLength(1);
    const reversal = {
      operation: "reverse" as const,
      matchId: first.data.id,
      rationale: "Explicit full reversal",
      idempotencyKey: randomUUID(),
    };
    const reversed = await f.service.manageFinanceOccurrenceMatch(reversal, f.context);
    expect(reversed.data).toMatchObject({
      kind: "reverse",
      amountCents: 10000,
      reversesMatchId: first.data.id,
    });
    await expect(
      f.service.manageFinanceOccurrenceMatch(
        { ...reversal, idempotencyKey: randomUUID() },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(
      (
        await f.service.listFinanceRecurringOccurrences(f.user.id, {
          from: "2026-03-01",
          to: "2026-03-01",
        })
      ).matchEvents,
    ).toHaveLength(2);
  });
  it("serializes competing capacity claims under topology locks", async () => {
    const f = await fixture();
    const outcomes = await Promise.allSettled([
      f.service.manageFinanceOccurrenceMatch({ ...f.match, amountCents: 6000 }, f.context),
      f.service.manageFinanceOccurrenceMatch(
        { ...f.match, amountCents: 6000, idempotencyKey: randomUUID() },
        f.context,
      ),
    ]);
    expect(outcomes.filter((row) => row.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((row) => row.status === "rejected")).toHaveLength(1);
    expect(
      await database.db
        .select()
        .from(financeOccurrenceMatchEvents)
        .where(eq(financeOccurrenceMatchEvents.userId, f.user.id)),
    ).toHaveLength(1);
  });
  it("rejects pending and cross-owner actuals before materializing a fake identity", async () => {
    const f = await fixture();
    await database.db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, f.actual.id));
    await expect(f.service.manageFinanceOccurrenceMatch(f.match, f.context)).rejects.toMatchObject({
      code: "conflict",
    });
    const other = await fixture();
    await expect(
      f.service.manageFinanceOccurrenceMatch(
        { ...f.match, idempotencyKey: randomUUID() },
        other.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(
      await database.db
        .select()
        .from(financeRecurringOccurrences)
        .where(eq(financeRecurringOccurrences.userId, f.user.id)),
    ).toHaveLength(0);
  });
  it("preserves matched history and requires reversal before changing its effective dates", async () => {
    const f = await fixture();
    const matched = await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    const successor = {
      ...f.costInput,
      expectedSourceRevision: 2,
      supersedesId: f.cost.data.id,
      effectiveFrom: "2026-03-01",
      anchorLocalDate: "2026-03-02",
      idempotencyKey: randomUUID(),
    };
    await expect(
      f.service.confirmFinanceRecurringSchedule(successor, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: matched.data.id,
        rationale: "Reverse before date correction",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await f.service.confirmFinanceRecurringSchedule(
      { ...successor, idempotencyKey: randomUUID() },
      f.context,
    );
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-02",
    });
    expect(view.occurrences.find((row) => row.localDate === "2026-03-01")).toMatchObject({
      inCurrentSchedule: false,
      remainingExpectedCents: 0,
    });
    expect(view.occurrences.find((row) => row.localDate === "2026-03-02")).toMatchObject({
      inCurrentSchedule: true,
    });
  });
  it.each([5000, 10000])(
    "uses only the remaining weekly charge after %i reflected cents",
    async (amountCents) => {
      const f = await fixture();
      await f.service.manageFinanceOccurrenceMatch({ ...f.match, amountCents }, f.context);
      await expect(f.service.getForecast(f.user.id)).resolves.toMatchObject({
        safeToSpend: null,
        unavailableReason: "balance_review",
      });
      await f.service.confirmFinanceBalanceBasis(
        {
          accountId: f.account.id,
          kind: "current",
          amountCents: 100000,
          currencyCode: "USD",
          asOf: now().toISOString(),
          validUntil: "2026-04-01T00:00:00Z",
          protectedFloorCents: 0,
          expectedAccountRevision: f.account.contextualRevision.toString(),
          expectedBasisRevision: 0,
          reflections: [
            {
              transactionId: f.actual.id,
              transactionRevision: f.actual.contextualRevision.toString(),
              reimbursementRelationshipRevision:
                f.actual.reimbursementRelationshipRevision.toString(),
              reflection: "included",
            },
          ],
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
      await expect(f.service.getForecast(f.user.id)).resolves.toMatchObject({
        safeToSpend: 500 + amountCents / 100,
        upcomingObligations: 500 - amountCents / 100,
      });
      await database.db
        .update(financeTransactions)
        .set({ amount: 13000 })
        .where(eq(financeTransactions.id, f.actual.id));
      await expect(f.service.getForecast(f.user.id)).resolves.toMatchObject({
        safeToSpend: null,
        unavailableReason: "unconfirmed_schedule",
      });
    },
  );
  it.each([5000, 10000])(
    "retains the outstanding remainder of an overdue bill after a %i cent reflected match",
    async (amountCents) => {
      const f = await fixture(false, "2026-03-01");
      const later = createFinanceService({
        db: database.db,
        now: () => new Date("2026-03-02T12:00:00Z"),
      });
      const read = () => later.getForecast(f.user.id);
      const match = await f.service.manageFinanceOccurrenceMatch(
        { ...f.match, amountCents },
        f.context,
      );
      await expect(read()).resolves.toMatchObject({
        safeToSpend: null,
        unavailableReason: "balance_review",
      });
      await f.service.confirmFinanceBalanceBasis(
        {
          accountId: f.account.id,
          kind: "current",
          amountCents: 100000,
          currencyCode: "USD",
          asOf: now().toISOString(),
          validUntil: "2026-04-01T00:00:00Z",
          protectedFloorCents: 0,
          expectedAccountRevision: f.account.contextualRevision.toString(),
          expectedBasisRevision: 0,
          reflections: [
            {
              transactionId: f.actual.id,
              transactionRevision: f.actual.contextualRevision.toString(),
              reimbursementRelationshipRevision:
                f.actual.reimbursementRelationshipRevision.toString(),
              reflection: "included",
            },
          ],
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
      await expect(read()).resolves.toMatchObject({
        safeToSpend: 500 + amountCents / 100,
        upcomingObligations: 500 - amountCents / 100,
      });
      await f.service.manageFinanceOccurrenceMatch(
        {
          operation: "reverse",
          matchId: match.data.id,
          rationale: "Undo bill assignment",
          idempotencyKey: randomUUID(),
        },
        f.context,
      );
      await expect(read()).resolves.toMatchObject({ safeToSpend: 500, upcomingObligations: 500 });
    },
  );
  it.each([null, "2026-03-08"])(
    "carries confirmed dates past midnight even when the older source says %s",
    async (nextDate) => {
      const f = await fixture(false, nextDate);
      const later = createFinanceService({
        db: database.db,
        now: () => new Date("2026-03-02T12:00:00Z"),
      });
      await expect(later.getForecast(f.user.id)).resolves.toMatchObject({
        safeToSpend: 500,
        upcomingObligations: 500,
        upcomingIncome: 3000,
      });
    },
  );
  it("checks earlier bill versions across years, including settlements and later reversals", async () => {
    const f = await fixture(false, "2027-03-31");
    const db = database.db;
    const horizon = "2027-03-31";
    const later = createFinanceService({ db, now: () => new Date("2027-03-15T12:00:00Z") });
    const read = () => later.getForecast(f.user.id);
    // One old weekly occurrence was due before a replacement annual schedule.
    await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-03-02",
        anchorLocalDate: horizon,
        cadence: "yearly",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: horizon })
      .where(eq(financeIncomeStreams.id, f.income.id));
    await expect(
      later.listFinanceRecurringOccurrences(f.user.id, {
        from: "2026-03-01",
        to: horizon,
      }),
    ).rejects.toThrow("366 calendar dates");
    const unpaid = {
      untilDate: horizon,
      safeToSpend: 800,
      upcomingObligations: 200,
      upcomingIncome: 3000,
    };
    await expect(read()).resolves.toMatchObject(unpaid);
    const match = await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await expect(read()).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "balance_review",
    });
    await statement(f, "2027-04-01T00:00:00Z");
    await expect(read()).resolves.toMatchObject({
      ...unpaid,
      safeToSpend: 900,
      upcomingObligations: 100,
    });
    await later.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: match.data.id,
        rationale: "Undo the historical match",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    await expect(read()).resolves.toMatchObject(unpaid);
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2040-03-31" })
      .where(eq(financeIncomeStreams.id, f.income.id));
    const excessive = createFinanceService({ db, now: () => new Date("2040-03-15T12:00:00Z") });
    await expect(excessive.getForecast(f.user.id)).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "unconfirmed_schedule",
    });
  });

  it("applies the occurrence row bound to the whole history even when each date range fits", async () => {
    const f = await fixture();
    const db = database.db;
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2027-03-31" })
      .where(eq(financeIncomeStreams.id, f.income.id));
    const extra = await db
      .insert(financeRecurringObligations)
      .values(
        Array.from({ length: 88 }, (_, index) => ({
          userId: f.user.id,
          accountId: f.account.id,
          merchant: `Vendor ${index}`,
          displayName: `Vendor ${index}`,
          cadence: "weekly" as const,
          kind: "bill" as const,
          expectedAmount: 10,
          amountTolerance: 0,
          confidence: 10000,
          source: "user" as const,
          status: "active" as const,
        })),
      )
      .returning();
    await db.insert(financeRecurringScheduleVersions).values(
      extra.map((row) => ({
        userId: f.user.id,
        actorUserId: f.user.id,
        accountId: f.account.id,
        obligationId: row.id,
        sourceRevision: row.revision,
        recordedAt: now(),
        anchorLocalDate: "2026-03-01",
        effectiveFrom: "2026-03-01",
        cadence: "weekly",
        timezone: "UTC",
        amountBasis: "fixed",
        amountCents: row.expectedAmount,
        currencyCode: "USD",
      })),
    );
    // 89 bills x 53 weeks in page one, then another four weeks in the second page.
    const later = createFinanceService({ db, now: () => new Date("2027-03-15T12:00:00Z") });
    const first = await later.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2027-03-01",
    });
    expect(first.occurrences.filter((event) => event.source.kind === "obligation")).toHaveLength(
      89 * 53,
    );
    const second = await later.listFinanceRecurringOccurrences(f.user.id, {
      from: "2027-03-02",
      to: "2027-03-31",
    });
    expect(second.occurrences.filter((event) => event.source.kind === "obligation")).toHaveLength(
      89 * 4,
    );
    await expect(later.getForecast(f.user.id)).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "unconfirmed_schedule",
    });
  });

  it("withholds the estimate rather than clipping unresolved history to the range limit", async () => {
    const f = await fixture(false, "2025-01-01");
    await expect(f.service.getForecast(f.user.id)).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "unconfirmed_schedule",
    });
  });
  it("returns current source revisions, accepts an explicit balance reflection and never double-counts matched cash", async () => {
    const f = await fixture();
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    const sources = await f.service.listFinanceCashflowSources(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(sources.accounts[0]?.accountRevision).toBe(f.account.contextualRevision.toString());
    expect(sources.income[0]?.revision).toBe(2);
    expect(sources.transactions[0]?.allocations[0]?.revision).toBe(f.allocation.revision);
    await f.service.confirmFinanceBalanceBasis(
      {
        accountId: f.account.id,
        kind: "current",
        amountCents: 100000,
        currencyCode: "USD",
        asOf: now().toISOString(),
        validUntil: "2026-04-01T00:00:00Z",
        protectedFloorCents: 0,
        expectedAccountRevision: f.account.contextualRevision.toString(),
        expectedBasisRevision: 0,
        reflections: [
          {
            transactionId: f.actual.id,
            transactionRevision: f.actual.contextualRevision.toString(),
            reimbursementRelationshipRevision:
              f.actual.reimbursementRelationshipRevision.toString(),
            reflection: "included",
          },
        ],
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-31",
      selectedIncomeStreamId: f.income.id,
    });
    expect(view.projection).toMatchObject({ status: "estimated", endingBalanceMinorUnits: 360000 });
    await database.db.insert(financeTransactions).values({
      userId: f.user.id,
      accountId: f.account.id,
      merchant: "New unknown reflection",
      amount: 100,
      currencyCode: "USD",
      direction: "expense",
      transactionDate: "2026-02-28",
      category: "Rent",
    });
    expect(
      (
        await f.service.getFinanceCashflowProjection(f.user.id, {
          from: "2026-03-01",
          to: "2026-03-31",
          selectedIncomeStreamId: f.income.id,
        })
      ).projection,
    ).toMatchObject({ status: "unavailable" });
  });
  it("invalidates a match when its actual revision changes rather than settling by amount similarity", async () => {
    const f = await fixture();
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await database.db
      .update(financeTransactions)
      .set({ amount: 12000 })
      .where(eq(financeTransactions.id, f.actual.id));
    expect(
      (
        await f.service.listFinanceRecurringOccurrences(f.user.id, {
          from: "2026-03-01",
          to: "2026-03-01",
        })
      ).occurrences[0]?.matchState,
    ).toBe("invalidated");
  });
  it("links posted income directly without creating an allocation ledger", async () => {
    const f = await fixture();
    const [actual] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic salary",
        amount: 300000,
        currencyCode: "USD",
        direction: "income",
        transactionDate: "2026-03-31",
        category: "Salary",
        categorySource: "user",
      })
      .returning();
    if (!actual) throw new Error("Missing income actual");
    const expected = (
      await f.service.listFinanceRecurringOccurrences(f.user.id, {
        from: "2026-03-31",
        to: "2026-03-31",
      })
    ).occurrences.find((row) => row.source.kind === "income");
    if (!expected) throw new Error("Missing income occurrence");
    const matched = await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "match_income",
        occurrence: {
          scheduleVersionId: expected.scheduleVersionId,
          localDate: expected.localDate,
          slot: expected.slot,
        },
        transactionId: actual.id,
        expectedTransactionRevision: actual.contextualRevision.toString(),
        expectedReimbursementRelationshipRevision:
          actual.reimbursementRelationshipRevision.toString(),
        amountCents: 300000,
        currencyCode: "USD",
        rationale: "Explicit salary actual",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    expect(matched.data).toMatchObject({ incomeTransactionId: actual.id, allocationId: null });
    expect(
      await database.db
        .select()
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, actual.id)),
    ).toHaveLength(0);
  });
  it("confirms schedules, actual matches and balance statements under bypass with agent provenance", async () => {
    const f = await fixture();
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId: f.user.id,
        name: "Planning confirmations",
        tokenHash: randomUUID(),
        scopes: ["finances:write", "finances:execute"],
      })
      .returning();
    if (!token) throw new Error("Missing execution token");
    await database.db
      .insert(executionPolicySettings)
      .values({ userId: f.user.id, reviewBypassEnabled: true });
    const authority = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: token.id,
        actorType: "agent",
        userId: f.user.id,
        scopes: new Set(token.scopes),
      },
      requestId: "agent-confirmation",
    });
    const schedule = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        effectiveFrom: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      authority,
    );
    expect(schedule.data.approvalActor).toEqual({ type: "agent", id: token.id });
    const occurrences = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-01",
    });
    const occurrence = occurrences.occurrences.find(
      (item) => item.scheduleVersionId === schedule.data.id,
    );
    if (!occurrence) throw new Error("Missing occurrence");
    const match = await f.service.manageFinanceOccurrenceMatch(
      {
        ...f.match,
        occurrence: {
          scheduleVersionId: schedule.data.id,
          localDate: occurrence.localDate,
          slot: occurrence.slot,
        },
        idempotencyKey: randomUUID(),
      },
      authority,
    );
    expect(match.data).toMatchObject({ approvalActor: { type: "agent", id: token.id } });
    const sources = await f.service.listFinanceBalanceBasisSources(f.user.id, {
      accountIds: [f.account.id],
    });
    const basis = await f.service.confirmFinanceBalanceBasis(
      {
        accountId: f.account.id,
        kind: "current",
        amountCents: 100000,
        currencyCode: "USD",
        asOf: now().toISOString(),
        validUntil: "2026-05-01T00:00:00Z",
        protectedFloorCents: 0,
        expectedAccountRevision: f.account.contextualRevision.toString(),
        expectedBasisRevision: 0,
        reflections: sources.transactions.map((row) => ({
          transactionId: row.id,
          transactionRevision: row.transactionRevision,
          reimbursementRelationshipRevision: row.reimbursementRelationshipRevision,
          reflection: "included" as const,
        })),
        idempotencyKey: randomUUID(),
      },
      authority,
    );
    expect(basis.data.approvalActor).toEqual({ type: "agent", id: token.id });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, f.user.id));
    await expect(
      f.service.manageFinanceOccurrenceMatch(
        {
          operation: "reverse",
          matchId: match.data.id,
          rationale: "Stale approval",
          idempotencyKey: randomUUID(),
        },
        authority,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("refuses unknown, mismatched, unavailable and stale matches before materializing anything", async () => {
    const f = await fixture();
    await expect(
      f.service.manageFinanceOccurrenceMatch(
        {
          operation: "reverse",
          matchId: randomUUID(),
          rationale: "Unknown original",
          idempotencyKey: randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const {
      allocationId: _allocationId,
      expectedAllocationRevision: _revision,
      ...actual
    } = f.match;
    await expect(
      f.service.manageFinanceOccurrenceMatch(
        { ...actual, operation: "match_income", idempotencyKey: randomUUID() },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    for (const patch of [
      { occurrence: { ...f.match.occurrence, slot: 1 } },
      { occurrence: { ...f.match.occurrence, localDate: "2026-03-02" } },
      { currencyCode: "EUR" },
      { expectedAllocationRevision: f.allocation.revision + 1 },
    ])
      await expect(
        f.service.manageFinanceOccurrenceMatch(
          { ...f.match, ...patch, idempotencyKey: randomUUID() },
          f.context,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    expect(
      await database.db
        .select()
        .from(financeRecurringOccurrences)
        .where(eq(financeRecurringOccurrences.userId, f.user.id)),
    ).toHaveLength(0);
    expect(
      await database.db
        .select()
        .from(financeOccurrenceMatchEvents)
        .where(eq(financeOccurrenceMatchEvents.userId, f.user.id)),
    ).toHaveLength(0);
  });
  it("shares one occurrence remainder across actuals and reopens it after a reversal", async () => {
    const f = await fixture();
    const [second] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic second bill",
        amount: 10000,
        currencyCode: null,
        direction: "expense",
        transactionDate: "2026-03-01",
        category: "Rent",
        categorySource: "user",
        categoryConfidence: 10000,
      })
      .returning();
    if (!second) throw new Error("Missing second actual");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId: f.user.id,
        transactionId: second.id,
        categoryId: f.allocation.categoryId,
        amount: 10000,
        allocationOrder: 0,
        treatment: "personal",
      })
      .returning();
    if (!allocation) throw new Error("Missing second allocation");
    const first = await f.service.manageFinanceOccurrenceMatch(
      { ...f.match, amountCents: 6000 },
      f.context,
    );
    const secondMatch = {
      ...f.match,
      transactionId: second.id,
      expectedTransactionRevision: second.contextualRevision.toString(),
      expectedReimbursementRelationshipRevision:
        second.reimbursementRelationshipRevision.toString(),
      allocationId: allocation.id,
      expectedAllocationRevision: allocation.revision,
      amountCents: 6000,
      idempotencyKey: randomUUID(),
    };
    await expect(
      f.service.manageFinanceOccurrenceMatch(secondMatch, f.context),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("occurrence's remaining amount"),
    });
    await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: first.data.id,
        rationale: "Wrong actual",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    // The account currency stands in for an actual without its own currency code.
    const matched = await f.service.manageFinanceOccurrenceMatch(
      { ...secondMatch, idempotencyKey: randomUUID() },
      f.context,
    );
    expect(matched.data).toMatchObject({
      occurrenceId: first.data.occurrenceId,
      allocationId: allocation.id,
      currencyCode: "USD",
      amountCents: 6000,
    });
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-01",
    });
    expect(view.occurrences.find((row) => row.source.kind === "obligation")).toMatchObject({
      matchState: "partially_matched",
      matchedAmountCents: 6000,
      remainingExpectedCents: 4000,
    });
  });
  it("discloses a changed source, semimonthly slots, unknown amounts and unmatched stored rows", async () => {
    const f = await fixture();
    await database.db
      .update(financeIncomeStreams)
      .set({ revision: 7 })
      .where(eq(financeIncomeStreams.id, f.income.id));
    const [stored] = await database.db
      .insert(financeRecurringOccurrences)
      .values({
        userId: f.user.id,
        scheduleVersionId: f.cost.data.id,
        localDate: "2026-02-08",
        slot: 0,
        expectedAmountCents: 10000,
        currencyCode: "USD",
      })
      .returning();
    if (!stored) throw new Error("Missing stored occurrence");
    const semimonthly = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 2,
        supersedesId: f.cost.data.id,
        cadence: "semimonthly",
        semimonthlyDays: [1, 15],
        anchorLocalDate: "2026-03-01",
        effectiveFrom: "2026-03-01",
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const variable = await f.service.confirmFinanceRecurringSchedule(
      {
        ...f.costInput,
        expectedSourceRevision: 3,
        supersedesId: semimonthly.data.id,
        cadence: "monthly",
        anchorLocalDate: "2026-04-01",
        effectiveFrom: "2026-04-01",
        amountBasis: "variable",
        amountCents: null,
        idempotencyKey: randomUUID(),
      },
      f.context,
    );
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-02-01",
      to: "2026-04-30",
    });
    expect(view.unavailableSources).toContainEqual({
      source: { kind: "income", id: f.income.id },
      reason: "source_changed",
    });
    expect(view.occurrences.find((row) => row.localDate === "2026-02-08")).toMatchObject({
      occurrenceId: stored.id,
      matchState: "expected",
    });
    expect(
      view.occurrences
        .filter((row) => row.scheduleVersionId === semimonthly.data.id)
        .map((row) => row.localDate),
    ).toEqual(["2026-03-01", "2026-03-15"]);
    expect(
      view.occurrences.find((row) => row.scheduleVersionId === variable.data.id),
    ).toMatchObject({
      localDate: "2026-04-01",
      expectedAmountCents: null,
      remainingExpectedCents: null,
      inCurrentSchedule: true,
    });
  });
  it.each([
    ["an unclassified in-horizon actual", "unavailable", { category: null }, null],
    ["an actual whose breakdown does not sum to its amount", "unavailable", {}, 1000],
    [
      "an expense the provider reported as incoming",
      "unavailable",
      { providerDirection: "income" },
      null,
    ],
    [
      "a classified actual after the next payday",
      "estimated",
      { transactionDate: "2026-04-10" },
      null,
    ],
  ] as const)("projects with %s as %s", async (_label, status, patch, allocated) => {
    const f = await fixture();
    const [extra] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic extra actual",
        amount: 2000,
        currencyCode: null,
        direction: "expense",
        transactionDate: "2026-03-05",
        category: "Rent",
        categorySource: "user",
        categoryConfidence: 10000,
        ...patch,
      })
      .returning();
    if (!extra) throw new Error("Missing extra actual");
    if (allocated)
      await database.db.insert(financeTransactionAllocations).values({
        userId: f.user.id,
        transactionId: extra.id,
        categoryId: f.allocation.categoryId,
        amount: allocated,
        allocationOrder: 0,
        treatment: "personal",
      });
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    const sources = await f.service.listFinanceBalanceBasisSources(f.user.id, {
      accountIds: [f.account.id],
    });
    // A missing actual currency is presented as the account's currency.
    expect(sources.transactions.find((row) => row.id === extra.id)).toMatchObject({
      currencyCode: "USD",
    });
    await statement(f);
    const view = await f.service.getFinanceCashflowProjection(f.user.id, {
      from: "2026-03-01",
      to: "2026-04-30",
      accountIds: [f.account.id],
      selectedIncomeStreamId: f.income.id,
    });
    expect(view.projection.status).toBe(status);
    if (view.projection.status === "unavailable")
      expect(view.projection.reasons.map((reason) => reason.code)).toContain(
        "actual_review_required",
      );
  });
  it("keeps an expense match valid when an unrelated reimbursement graph changes", async () => {
    const f = await fixture();
    const [other] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic shared dinner",
        amount: 3000,
        currencyCode: "USD",
        direction: "expense",
        transactionDate: "2026-02-20",
        category: "Rent",
        categorySource: "user",
        categoryConfidence: 10000,
      })
      .returning();
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        merchant: "Synthetic friend repayment",
        amount: 3000,
        currencyCode: "USD",
        direction: "income",
        transactionDate: "2026-02-21",
        category: "Income",
        categorySource: "user",
      })
      .returning();
    if (!other || !credit) throw new Error("Missing reimbursement actuals");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId: f.user.id,
        transactionId: other.id,
        categoryId: f.allocation.categoryId,
        amount: 3000,
        allocationOrder: 0,
        treatment: "reimbursable",
      })
      .returning();
    if (!allocation) throw new Error("Missing reimbursable allocation");
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        userId: f.user.id,
        allocationId: allocation.id,
        expectedAmount: 3000,
        rationale: "Unrelated synthetic reimbursement",
      })
      .returning();
    if (!reimbursement) throw new Error("Missing reimbursement");
    const [link] = await database.db
      .insert(financeReimbursementMatches)
      .values({
        userId: f.user.id,
        reimbursementId: reimbursement.id,
        creditTransactionId: credit.id,
        amount: 3000,
        rationale: "Unrelated synthetic repayment",
      })
      .returning();
    if (!link) throw new Error("Missing reimbursement match");
    await f.service.manageFinanceOccurrenceMatch(f.match, f.context);
    await database.db
      .delete(financeReimbursementMatches)
      .where(eq(financeReimbursementMatches.id, link.id));
    const view = await f.service.listFinanceRecurringOccurrences(f.user.id, {
      from: "2026-03-01",
      to: "2026-03-01",
    });
    expect(view.occurrences.find((row) => row.source.kind === "obligation")).toMatchObject({
      matchState: "matched",
      matchedAmountCents: 10000,
    });
  });
  it("records agent provenance on a bypass-approved reversal", async () => {
    const f = await fixture();
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId: f.user.id,
        name: "Planning reversals",
        tokenHash: randomUUID(),
        scopes: ["finances:write", "finances:execute"],
      })
      .returning();
    if (!token) throw new Error("Missing execution token");
    await database.db
      .insert(executionPolicySettings)
      .values({ userId: f.user.id, reviewBypassEnabled: true });
    const authority = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: token.id,
        actorType: "agent",
        userId: f.user.id,
        scopes: new Set(token.scopes),
      },
      requestId: "agent-reversal",
    });
    const match = await f.service.manageFinanceOccurrenceMatch(f.match, authority);
    const reversal = await f.service.manageFinanceOccurrenceMatch(
      {
        operation: "reverse",
        matchId: match.data.id,
        rationale: "Agent correction",
        idempotencyKey: randomUUID(),
      },
      authority,
    );
    expect(reversal.data).toMatchObject({
      kind: "reverse",
      reversesMatchId: match.data.id,
      approvalActor: { type: "agent", id: token.id },
    });
  });
  it("refuses a range read when recurring sources exceed the safe bound", async () => {
    const f = await fixture();
    await database.db.insert(financeIncomeStreams).values(
      Array.from({ length: 1001 }, (_, index) => ({
        userId: f.user.id,
        accountId: f.account.id,
        payer: `synthetic payer ${index}`,
        displayName: `Synthetic payer ${index}`,
        cadence: "monthly" as const,
        expectedAmount: 100,
        amountTolerance: 0,
        confidence: 10000,
        source: "user" as const,
      })),
    );
    await expect(
      f.service.listFinanceRecurringOccurrences(f.user.id, {
        from: "2026-03-01",
        to: "2026-03-31",
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("safe read bound"),
    });
  });
});
