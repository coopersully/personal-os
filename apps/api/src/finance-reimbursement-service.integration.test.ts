import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeAgentActionReviews,
  financeCategories,
  financeIncomeStreams,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkLedgerTransactions } from "./finance/ledger-relationships.js";
import { reviewedLegs } from "./finance/link-evidence.test-support.js";
import {
  createFinanceReimbursementService,
  deriveReimbursementStatus,
} from "./finance-reimbursement-service.js";
import { createFinanceService } from "./finance-service.js";
import type { Principal } from "./types.js";

const now = new Date("2026-08-17T12:00:00.000Z");
const evidence = (summary = "Receipt provided") => ({
  sourceRefs: [
    {
      accountId: null,
      provider: "local" as const,
      remoteId: "receipt",
      revision: null,
      sourceType: "local" as const,
    },
  ],
  summary,
});

describe.sequential("reimbursement lifecycle", () => {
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

  async function fixture() {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Reimbursement Test",
        email: `reimbursement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User fixture failed.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Test Bank",
        kind: "cash",
        name: "Checking",
        provider: "manual",
        currencyCode: "USD",
        providerAccountId: crypto.randomUUID(),
        status: "manual",
        userId: user.id,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({ group: "Spending", name: "Dining", slug: `dining-${user.id}`, userId: user.id })
      .returning();
    if (!account || !category) throw new Error("Ledger fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 31_000,
        direction: "expense",
        merchant: "Dinner House",
        transactionDate: "2026-08-17",
        userId: user.id,
      })
      .returning();
    if (!expense) throw new Error("Expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 22_000,
        categoryId: category.id,
        rationale: "Friend share",
        transactionId: expense.id,
        treatment: "reimbursable",
        userId: user.id,
      })
      .returning();
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 22_000,
        direction: "income",
        merchant: "Friend repayment",
        transactionDate: "2026-08-18",
        userId: user.id,
      })
      .returning();
    if (!allocation || !credit) throw new Error("Reimbursement fixture failed.");
    const principal: Principal = {
      actorId: user.id,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
      userId: user.id,
    };
    return { account, allocation, credit, expense, principal };
  }

  function manualSource(accountId: string, userId: string, name = "Acme PAYROLL") {
    const id = crypto.randomUUID();
    return {
      accountId,
      userId,
      id,
      payrollJobId: id,
      payer: `manual:${id}`,
      displayName: name,
      source: "user" as const,
      sourceCurrencyCode: "USD",
      status: "active" as const,
      setupPayReviewedAt: now,
      cadence: "biweekly" as const,
      confidence: 10000,
      expectedAmount: 22000,
      amountTolerance: 0,
      nextExpectedDate: "2026-08-18",
    };
  }
  const payrollRefresh = () =>
    createFinanceService({ db: database.db, now: () => new Date("2026-08-20T12:00:00Z") });
  it("does not mix foreign or unknown deposits into a final USD payroll observation", async () => {
    const {
      account,
      principal: { userId },
    } = await fixture();
    const service = payrollRefresh();
    const deposit = (transactionDate: string, currencyCode: string | null, amount: number) => ({
      userId,
      accountId: account.id,
      amount,
      direction: "income" as const,
      merchant: "Acme Payroll",
      currencyCode,
      transactionDate,
    });
    await database.db
      .insert(financeTransactions)
      .values([
        deposit("2026-06-23", "EUR", 100000),
        deposit("2026-07-07", null, 100000),
        deposit("2026-07-21", "EUR", 100000),
        deposit("2026-08-04", "USD", 22000),
        deposit("2026-08-18", "USD", 22000),
      ]);
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toEqual([]);
    await database.db
      .insert(financeTransactions)
      .values([deposit("2026-07-21", "USD", 22000), deposit("2026-07-07", "USD", 22000)]);
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "EUR" })
      .where(eq(financeAccounts.id, account.id));
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toEqual([]);
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "USD" })
      .where(eq(financeAccounts.id, account.id));
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      {
        expectedAmount: 220,
        cadence: "biweekly",
        confidence: 0.97,
        lastObservedDate: "2026-08-18",
      },
    ]);
  });
  it("reopens review when a deposit is later proven to be a refund", async () => {
    const {
      account,
      credit,
      expense,
      principal: { userId },
    } = await fixture();
    const source = manualSource(account.id, userId);
    await database.db.insert(financeIncomeStreams).values(source);
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Acme Payroll", currencyCode: "USD" })
      .where(eq(financeTransactions.id, credit.id));
    const service = payrollRefresh();
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      { id: source.id, status: "active", revision: 2, lastObservedDate: "2026-08-18" },
    ]);
    await database.db.transaction(async (tx) =>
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
          relationship: "refund",
          transactionIds: [expense.id, credit.id],
          rationale: "Refund receipt",
        },
        now,
        {
          source: "reviewed",
          expectedEdits: await reviewedLegs(database.db, userId, [expense.id, credit.id]),
        },
      ),
    );
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      { id: source.id, status: "needs_review", revision: 3 },
    ]);
  });
  it("does not strip identifying digits when matching a manual payer", async () => {
    const {
      account,
      credit,
      principal: { userId },
    } = await fixture();
    const source = manualSource(account.id, userId, "Acme Payroll #123");
    await database.db.insert(financeIncomeStreams).values(source);
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Acme Payroll #456", currencyCode: "USD" })
      .where(eq(financeTransactions.id, credit.id));
    const service = payrollRefresh();
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      { id: source.id, revision: 1, lastObservedDate: null },
    ]);
  });
  it("does not advance a manual payer or infer another from a reimbursement receipt", async () => {
    const { account, allocation, credit, principal } = await fixture();
    const { userId } = principal;
    const service = payrollRefresh();
    const source = manualSource(account.id, userId);
    await database.db.insert(financeIncomeStreams).values(source);
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Acme Payroll", currencyCode: "USD" })
      .where(eq(financeTransactions.id, credit.id));
    const reimbursements = createFinanceReimbursementService({ db: database.db, now: () => now });
    const context = { principal, requestId: crypto.randomUUID() };
    const claim = await reimbursements.reconcile(
      {
        allocationId: allocation.id,
        dueDate: "2026-08-20",
        evidence: evidence(),
        expectedAmount: 220,
        operation: "create",
        payer: "Acme",
        rationale: "Work travel",
      },
      context,
    );
    await reimbursements.reconcile(
      {
        creditTransactionId: credit.id,
        amount: 20,
        operation: "match_credit",
        evidence: evidence(),
        expectedRevision: claim.revision,
        reimbursementId: claim.id,
        rationale: "Partial expense repayment",
      },
      context,
    );
    await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      { id: source.id, revision: 1, lastObservedDate: null, nextExpectedDate: "2026-08-18" },
    ]);
    await database.db.insert(financeTransactions).values(
      ["2026-07-07", "2026-07-21", "2026-08-04", "2026-08-18"].map((transactionDate) => ({
        userId,
        accountId: account.id,
        amount: 22000,
        direction: "income" as const,
        merchant: " ACME   Payroll ",
        currencyCode: "USD",
        transactionDate,
      })),
    );
    for (const _ of [1, 2]) await service.refreshCashflowInsights(userId);
    expect(await service.listIncomeStreams(userId)).toMatchObject([
      {
        id: source.id,
        payer: source.displayName,
        revision: 2,
        lastObservedDate: "2026-08-18",
        nextExpectedDate: "2026-09-01",
      },
    ]);
  });
  it("returns competing manual pay sources to review without assigning the same deposit twice", async () => {
    const {
      account,
      credit,
      principal: { userId },
    } = await fixture();
    await database.db
      .insert(financeIncomeStreams)
      .values([manualSource(account.id, userId), manualSource(account.id, userId, "ACME Payroll")]);
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Acme Payroll", currencyCode: "USD" })
      .where(eq(financeTransactions.id, credit.id));
    const service = payrollRefresh();
    await service.refreshCashflowInsights(userId);
    await service.refreshCashflowInsights(userId);
    const review = {
      revision: 2,
      lastObservedDate: null,
      nextExpectedDate: "2026-08-18",
      status: "needs_review",
    };
    expect(await service.listIncomeStreams(userId)).toMatchObject([review, review]);
  });
  async function claimAndRefund() {
    const { principal, allocation, expense, credit } = await fixture();
    const userId = principal.userId;
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const context = { principal, requestId: crypto.randomUUID() };
    const create = () =>
      service.reconcile(
        {
          operation: "create",
          allocationId: allocation.id,
          expectedAmount: 100,
          payer: "Avery",
          dueDate: "2026-08-20",
          evidence: evidence(),
          rationale: "Avery's share",
        },
        context,
      );
    const refund = () =>
      database.db.transaction(async (tx) =>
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
            relationship: "refund",
            transactionIds: [expense.id, credit.id],
            rationale: "Bank refund",
          },
          now,
          {
            source: "reviewed",
            expectedEdits: await reviewedLegs(database.db, userId, [expense.id, credit.id]),
          },
        ),
      );
    return { service, context, allocation, create, refund };
  }
  it.each([true, false])(
    "keeps a create retry bound to the same claim after repeated corrections (legacy receipt %s)",
    async (legacy) => {
      const { context, service, create } = await claimAndRefund();
      const claim = await create();
      if (legacy)
        await database.db
          .update(auditEvents)
          .set({ after: { status: "expected", revision: 1, matchCount: 0 } })
          .where(eq(auditEvents.entityId, claim.id));
      let current = claim;
      for (const expectedAmount of [80, 60]) {
        current = await service.reconcile(
          {
            operation: "correct_expected",
            reimbursementId: claim.id,
            expectedRevision: current.revision,
            expectedAmount,
            payer: "Corrected payer",
            dueDate: null,
            evidence: evidence("Corrected evidence"),
            rationale: "Corrected share",
            idempotencyKey: crypto.randomUUID(),
          },
          context,
        );
      }
      const retries = await Promise.all([create(), create()]);
      expect(retries).toEqual([current, current]);
      expect((await service.list(context.principal.userId)).reimbursements).toHaveLength(1);
    },
  );
  it("requires a previously reserved allocation to be resolved before creating on a later generation", async () => {
    const { context, service, create, allocation } = await claimAndRefund();
    const claim = await create();
    await database.db
      .update(financeTransactionAllocations)
      .set({ state: "invalidated", invalidatedAt: now })
      .where(eq(financeTransactionAllocations.id, allocation.id));
    const [next] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId: allocation.userId,
        transactionId: allocation.transactionId,
        categoryId: allocation.categoryId,
        amount: allocation.amount,
        allocationOrder: 0,
        treatment: "reimbursable",
      })
      .returning();
    if (!next) throw new Error("Next generation missing.");
    const reserve = () =>
      service.reconcile(
        {
          operation: "create",
          allocationId: next.id,
          payer: "Avery",
          dueDate: null,
          rationale: "Rebuilt",
          expectedAmount: 150,
          evidence: evidence(),
        },
        context,
      );
    await expect(reserve()).rejects.toMatchObject({ code: "conflict" });
    await service.reconcile(
      {
        operation: "cancel",
        reimbursementId: claim.id,
        expectedRevision: claim.revision,
        rationale: "Rebuilt",
        evidence: evidence(),
      },
      context,
    );
    await expect(reserve()).resolves.toMatchObject({ allocationId: next.id });
  });

  it("rejects a new reimbursement after a refund and the reverse order", async () => {
    const first = await claimAndRefund();
    await first.refund();
    await expect(first.create()).rejects.toMatchObject({ code: "conflict" });
    expect(await first.service.list(first.context.principal.userId)).toMatchObject({
      reimbursements: [],
    });
    const second = await claimAndRefund();
    const claim = await second.create();
    await expect(second.refund()).rejects.toMatchObject({ code: "conflict" });
    await expect(second.create()).resolves.toMatchObject({ id: claim.id, expectedAmount: 100 });
  });
  it("serializes competing refunds and reimbursement claims for the same purchase", async () => {
    const f = await claimAndRefund();
    const results = await Promise.allSettled([f.create(), f.refund()]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: "conflict" },
    });
  });
  it("blocks increasing a legacy overlapping claim but allows reducing or cancelling it", async () => {
    const { service, context, allocation, refund } = await claimAndRefund();
    await refund();
    const [claim] = await database.db
      .insert(financeReimbursements)
      .values({
        userId: context.principal.userId,
        allocationId: allocation.id,
        expectedAmount: 10000,
        payer: "Avery",
        dueDate: "2026-08-20",
        evidence: evidence(),
        rationale: "Historical overlap",
        status: "expected",
      })
      .returning();
    if (!claim) throw new Error("Claim fixture failed.");
    const correct = (expectedAmount: number) =>
      service.reconcile(
        {
          operation: "correct_expected",
          reimbursementId: claim.id,
          expectedRevision: claim.revision,
          expectedAmount,
          payer: claim.payer,
          dueDate: claim.dueDate,
          evidence: evidence(),
          rationale: "Correct Avery's share",
          idempotencyKey: crypto.randomUUID(),
        },
        context,
      );
    await expect(correct(110)).rejects.toMatchObject({ code: "conflict" });
    const reduced = await correct(90);
    expect(reduced.expectedAmount).toBe(90);
    await expect(
      service.reconcile(
        {
          operation: "cancel",
          reimbursementId: claim.id,
          expectedRevision: reduced.revision,
          evidence: evidence(),
          rationale: "Already refunded by the merchant",
        },
        context,
      ),
    ).resolves.toMatchObject({ status: "cancelled" });
  });
  it("keeps foreign and unknown credits out of both suggestions and settlement", async () => {
    const { account, allocation, credit, principal } = await fixture();
    const context = { principal, requestId: crypto.randomUUID() };
    await database.db
      .update(users)
      .set({ planningTimezone: "America/Los_Angeles" })
      .where(eq(users.id, principal.userId));
    const service = createFinanceReimbursementService({
      db: database.db,
      now: () => new Date("2026-08-18T04:00:00Z"),
    });
    const claim = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: "2026-08-17",
        evidence: evidence(),
        expectedAmount: 220,
        operation: "create",
        payer: "Casey",
        rationale: "Casey owes dinner",
      },
      context,
    );
    expect(claim.status).toBe("expected");
    for (const currencyCode of ["EUR", null]) {
      await database.db
        .update(financeTransactions)
        .set({ currencyCode, merchant: "Venmo Casey" })
        .where(eq(financeTransactions.id, credit.id));
      if (!currencyCode)
        await database.db
          .update(financeAccounts)
          .set({ currencyCode: null })
          .where(eq(financeAccounts.id, account.id));
      await expect(
        service.reconcile(
          {
            amount: 20,
            creditTransactionId: credit.id,
            evidence: evidence(),
            expectedRevision: claim.revision,
            operation: "match_credit",
            rationale: "Casey repayment",
            reimbursementId: claim.id,
          },
          context,
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
      expect(await service.list(principal.userId)).toMatchObject({
        unmatchedCredits: [],
        reimbursements: [{ receivedAmount: 0, status: "expected", revision: claim.revision }],
      });
    }
  });

  it("records multi-payer, combined-credit, and idempotent lifecycle transitions", async () => {
    const { allocation, credit, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const create = (payer: string, expectedAmount: number) =>
      service.reconcile(
        {
          allocationId: allocation.id,
          dueDate: "2026-08-19",
          evidence: evidence(`Receipt from ${payer}`),
          expectedAmount,
          operation: "create",
          payer,
          rationale: `Expected repayment from ${payer}`,
        },
        { principal, requestId: crypto.randomUUID() },
      );
    const first = await create("Alex", 100);
    const second = await create("Blair", 120);
    expect((await create("Alex", 100)).id).toBe(first.id);
    const firstMatch = await service.reconcile(
      {
        amount: 100,
        creditTransactionId: credit.id,
        evidence: evidence("Matched bank credit"),
        expectedRevision: first.revision,
        operation: "match_credit",
        rationale: "Credit identifies the reimbursement payment",
        reimbursementId: first.id,
      },
      { principal, requestId: crypto.randomUUID() },
    );
    expect(firstMatch.status).toBe("received");
    const secondMatch = await service.reconcile(
      {
        amount: 120,
        creditTransactionId: credit.id,
        evidence: evidence("Matched bank credit"),
        expectedRevision: second.revision,
        operation: "match_credit",
        rationale: "Credit identifies the reimbursement payment",
        reimbursementId: second.id,
      },
      { principal, requestId: crypto.randomUUID() },
    );
    expect(secondMatch).toMatchObject({ receivedAmount: 120, status: "received" });
    const replay = await service.reconcile(
      {
        amount: 120,
        creditTransactionId: credit.id,
        evidence: evidence("Matched bank credit"),
        expectedRevision: second.revision,
        operation: "match_credit",
        rationale: "Credit identifies the reimbursement payment",
        reimbursementId: second.id,
      },
      { principal, requestId: crypto.randomUUID() },
    );
    expect(replay.revision).toBe(secondMatch.revision);
    const broadAudits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityType, "finance_reimbursement"));
    expect(JSON.stringify(broadAudits)).not.toContain("Alex");
    expect(JSON.stringify(broadAudits)).not.toContain("10000");
  });

  it("matches a repayment the bank stored as a transfer and closes its question", async () => {
    const { allocation, credit, principal } = await fixture();
    const { userId } = principal;
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const context = { principal, requestId: crypto.randomUUID() };
    const stored = {
      direction: "transfer" as const,
      providerDirection: "income" as const,
      reconciliationStatus: "candidate" as const,
    };
    const setCredit = (value: Partial<typeof financeTransactions.$inferInsert>) =>
      database.db
        .update(financeTransactions)
        .set(value)
        .where(eq(financeTransactions.id, credit.id));
    const claim = (expectedAmount: number, payer: string) =>
      service.reconcile(
        {
          allocationId: allocation.id,
          dueDate: null,
          evidence: evidence(),
          expectedAmount,
          operation: "create",
          payer,
          rationale: "Shared dinner",
        },
        context,
      );
    const question = async (reimbursementId: string) => {
      const [row] = await database.db
        .insert(financeAgentActionReviews)
        .values({
          actionKind: "question",
          fingerprint: crypto.randomUUID(),
          privatePayload: {
            original: {
              actionKind: "reimbursement",
              input: { operation: "match_credit", reimbursementId },
            },
          },
          requestingAgentId: "agent",
          userId,
        })
        .returning();
      if (!row) throw new Error("Question fixture failed.");
      return async () =>
        (
          await database.db
            .select({ status: financeAgentActionReviews.status })
            .from(financeAgentActionReviews)
            .where(eq(financeAgentActionReviews.id, row.id))
        )[0]?.status;
    };
    const paid = await claim(100, "Friend");
    const dropped = await claim(50, "Neighbor");
    const paidQuestion = await question(paid.id);
    const droppedQuestion = await question(dropped.id);
    const match = {
      amount: 100,
      creditTransactionId: credit.id,
      evidence: evidence(),
      expectedRevision: paid.revision,
      operation: "match_credit" as const,
      rationale: "Friend paid back",
      reimbursementId: paid.id,
    };

    // Money out, and a transfer already paired with an own account, are still refused.
    await setCredit({ ...stored, providerDirection: "expense" });
    await expect(service.reconcile(match, context)).rejects.toThrow("Choose a posted credit");
    await setCredit({ ...stored, reconciliationStatus: "matched" });
    await expect(service.reconcile(match, context)).rejects.toThrow("Choose a posted credit");
    expect(await paidQuestion()).toBe("pending");

    await setCredit(stored);
    await expect(service.reconcile(match, context)).resolves.toMatchObject({
      receivedAmount: 100,
      status: "received",
    });
    const [saved] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, credit.id));
    expect(saved?.direction).toBe("income");
    expect(await paidQuestion()).toBe("superseded");
    expect(await droppedQuestion()).toBe("pending");

    await service.reconcile(
      {
        evidence: evidence(),
        expectedRevision: dropped.revision,
        operation: "cancel",
        rationale: "Not owed",
        reimbursementId: dropped.id,
      },
      context,
    );
    expect(await droppedQuestion()).toBe("superseded");

    // A question left behind by an earlier version closes at the next upkeep.
    const leftBehind = await question(dropped.id);
    await createFinanceService({ db: database.db, now: () => now }).reconcileExactTransfersForUser(
      userId,
      { type: "all_outstanding" },
      context,
    );
    expect(await leftBehind()).toBe("superseded");
  });
  it("rolls back supplied action transactions", async () => {
    const { allocation, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    await expect(
      database.db.transaction(async (tx) => {
        await service.reconcile(
          {
            allocationId: allocation.id,
            dueDate: null,
            evidence: evidence(),
            expectedAmount: 220,
            operation: "create",
            payer: "Casey",
            rationale: "Expected repayment from Casey",
          },
          { principal, requestId: crypto.randomUUID() },
          tx,
        );
        throw new Error("inject rollback");
      }),
    ).rejects.toThrow("inject rollback");
    await expect(
      database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toHaveLength(0);
  });

  it("serializes concurrent expectations against one allocation", async () => {
    const { allocation, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const outcomes = await Promise.allSettled(
      ["Alex", "Blair"].map((payer) =>
        service.reconcile(
          {
            allocationId: allocation.id,
            dueDate: "2026-08-19",
            evidence: evidence(`Receipt from ${payer}`),
            expectedAmount: 220,
            operation: "create",
            payer,
            rationale: `Expected repayment from ${payer}`,
          },
          { principal, requestId: crypto.randomUUID() },
        ),
      ),
    );
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    await expect(
      database.db
        .select({ expectedAmount: financeReimbursements.expectedAmount })
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toEqual([{ expectedAmount: 22_000 }]);
  });

  it("records partial receipt then idempotently cancels the unmatched remainder", async () => {
    const { allocation, credit, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const created = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: "2026-08-19",
        evidence: evidence(),
        expectedAmount: 220,
        operation: "create",
        payer: "Casey",
        rationale: "Expected repayment from Casey",
      },
      { principal, requestId: crypto.randomUUID() },
    );
    const partial = await service.reconcile(
      {
        amount: 100,
        creditTransactionId: credit.id,
        evidence: evidence("Matched bank credit"),
        expectedRevision: created.revision,
        operation: "match_credit",
        rationale: "Credit identifies the reimbursement payment",
        reimbursementId: created.id,
      },
      { principal, requestId: crypto.randomUUID() },
    );
    expect(partial).toMatchObject({ receivedAmount: 100, status: "partially_received" });
    const cancelled = await service.reconcile(
      {
        expectedRevision: partial.revision,
        evidence: evidence("Cancellation confirmation"),
        operation: "cancel",
        rationale: "Payer cannot repay",
        reimbursementId: created.id,
      },
      { principal, requestId: crypto.randomUUID() },
    );
    expect(cancelled).toMatchObject({ receivedAmount: 100, status: "cancelled" });
    await expect(
      service.reconcile(
        {
          expectedRevision: partial.revision,
          evidence: evidence("Cancellation confirmation"),
          operation: "cancel",
          rationale: "Payer cannot repay",
          reimbursementId: created.id,
        },
        { principal, requestId: crypto.randomUUID() },
      ),
    ).resolves.toMatchObject({ revision: cancelled.revision, status: "cancelled" });
  });

  it("rejects a pending reimbursement credit for direct callers", async () => {
    const { allocation, credit, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const created = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: null,
        evidence: evidence(),
        expectedAmount: 100,
        operation: "create",
        payer: "Casey",
        rationale: "Casey agreed to repay this share",
      },
      { principal, requestId: crypto.randomUUID() },
    );
    await database.db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, credit.id));
    await expect(
      service.reconcile(
        {
          amount: 100,
          creditTransactionId: credit.id,
          evidence: evidence("Pending credit evidence"),
          expectedRevision: created.revision,
          operation: "match_credit",
          rationale: "Credit should settle this reimbursement",
          reimbursementId: created.id,
        },
        { principal, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("bounds plausible credits to the oldest open expense and 500 rows", async () => {
    const { account, allocation, expense, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: "2026-08-20",
        evidence: evidence(),
        expectedAmount: 220,
        operation: "create",
        payer: "Casey",
        rationale: "Casey agreed to repay this share",
      },
      { principal, requestId: crypto.randomUUID() },
    );
    const [olderCredit, currentCredit] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 22_000,
          direction: "income",
          merchant: "Old repayment",
          transactionDate: "2026-08-16",
          userId: principal.userId,
        },
        {
          accountId: account.id,
          amount: 22_000,
          direction: "income",
          merchant: "Zelle Casey repayment",
          transactionDate: "2026-08-18",
          userId: principal.userId,
        },
      ])
      .returning();
    if (!olderCredit || !currentCredit) throw new Error("Credit fixtures failed.");

    const listed = await service.list(principal.userId);

    expect(expense.transactionDate).toBe("2026-08-17");
    expect(listed.reimbursements[0]?.createdAt).toBe(now.toISOString());
    expect(listed.unmatchedCredits).toEqual(
      expect.arrayContaining([expect.objectContaining({ transactionId: currentCredit.id })]),
    );
    expect(listed.unmatchedCredits).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ transactionId: olderCredit.id })]),
    );
    expect(listed.unmatchedCredits.length).toBeLessThanOrEqual(500);
  });

  it("rejects conflicting reimbursement revisions, evidence, amounts, and credit kinds", async () => {
    const emptyUser = crypto.randomUUID();
    await database.db.insert(users).values({
      displayName: "Empty reimbursement owner",
      email: `empty-reimbursement-${emptyUser}@example.com`,
      id: emptyUser,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    await expect(service.list(emptyUser)).resolves.toEqual({
      reimbursements: [],
      unmatchedCredits: [],
    });

    const { allocation, credit, expense, principal } = await fixture();
    const context = { principal, requestId: crypto.randomUUID() };
    const created = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: null,
        evidence: evidence(),
        expectedAmount: 100,
        operation: "create",
        payer: "Casey",
        rationale: "Casey owes part of dinner",
      },
      context,
    );
    await expect(
      service.reconcile(
        {
          allocationId: allocation.id,
          dueDate: null,
          evidence: evidence("Other evidence"),
          expectedAmount: 130,
          operation: "create",
          payer: "Blair",
          rationale: "Too much combined",
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.reconcile(
        {
          expectedRevision: created.revision + 1,
          evidence: evidence(),
          operation: "cancel",
          rationale: "Stale cancellation",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.reconcile(
        {
          amount: 101,
          creditTransactionId: credit.id,
          evidence: evidence(),
          expectedRevision: created.revision,
          operation: "match_credit",
          rationale: "Exceeds remaining",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.reconcile(
        {
          amount: 50,
          creditTransactionId: expense.id,
          evidence: evidence(),
          expectedRevision: created.revision,
          operation: "match_credit",
          rationale: "Expense is not a credit",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const matched = await service.reconcile(
      {
        amount: 50,
        creditTransactionId: credit.id,
        evidence: evidence(),
        expectedRevision: created.revision,
        operation: "match_credit",
        rationale: "Partial repayment",
        reimbursementId: created.id,
      },
      { ...context, requestId: crypto.randomUUID() },
    );
    await expect(
      service.reconcile(
        {
          amount: 50,
          creditTransactionId: credit.id,
          evidence: evidence("Changed evidence"),
          expectedRevision: created.revision,
          operation: "match_credit",
          rationale: "Partial repayment",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.reconcile(
        {
          amount: 40,
          creditTransactionId: credit.id,
          evidence: evidence(),
          expectedRevision: matched.revision,
          operation: "match_credit",
          rationale: "Different amount",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const cancelled = await service.reconcile(
      {
        expectedRevision: matched.revision,
        evidence: evidence("Cancel evidence"),
        operation: "cancel",
        rationale: "No more repayment",
        reimbursementId: created.id,
      },
      { ...context, requestId: crypto.randomUUID() },
    );
    await expect(
      service.reconcile(
        {
          expectedRevision: matched.revision,
          evidence: evidence("Different cancellation"),
          operation: "cancel",
          rationale: "Different cancellation",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.reconcile(
        {
          amount: 1,
          creditTransactionId: crypto.randomUUID(),
          evidence: evidence(),
          expectedRevision: cancelled.revision,
          operation: "match_credit",
          rationale: "Cancelled case",
          reimbursementId: created.id,
        },
        { ...context, requestId: crypto.randomUUID() },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("marks overdue expected money without treating it as received", () => {
    expect(
      deriveReimbursementStatus({
        cancelledAt: null,
        dueDate: "2026-08-16",
        expectedCents: 22_000,
        receivedCents: 10_000,
        now,
      }),
    ).toBe("overdue");
  });
  it("keeps an explicit needs-input conflict actionable over calendar and cancellation state", () => {
    expect(
      deriveReimbursementStatus({
        cancelledAt: now,
        dueDate: "2026-08-01",
        expectedCents: 100,
        receivedCents: 100,
        now,
        status: "needs_input",
      }),
    ).toBe("needs_input");
  });

  it("refuses expectations on a personal allocation and unknown or stale cases", async () => {
    const { account, allocation, credit, expense, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const context = () => ({ principal, requestId: crypto.randomUUID() });
    const [personal] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 1,
        amount: 9_000,
        categoryId: allocation.categoryId,
        rationale: "My share",
        transactionId: expense.id,
        treatment: "personal",
        userId: principal.userId,
      })
      .returning();
    if (!personal) throw new Error("Personal allocation fixture failed.");
    await expect(
      service.reconcile(
        {
          allocationId: personal.id,
          dueDate: null,
          evidence: evidence(),
          expectedAmount: 10,
          operation: "create",
          payer: "Casey",
          rationale: "Personal share is not reimbursable",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "A reimbursement must use one of your active reimbursable allocations.",
    });
    await expect(
      service.reconcile(
        {
          expectedRevision: 1,
          evidence: evidence(),
          operation: "cancel",
          rationale: "Unknown case",
          reimbursementId: crypto.randomUUID(),
        },
        context(),
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const created = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: null,
        evidence: evidence(),
        expectedAmount: 100,
        operation: "create",
        payer: "Casey",
        rationale: "Casey owes part of dinner",
      },
      context(),
    );
    await expect(
      service.reconcile(
        {
          amount: 10,
          creditTransactionId: credit.id,
          evidence: evidence(),
          expectedRevision: created.revision + 1,
          operation: "match_credit",
          rationale: "Stale revision",
          reimbursementId: created.id,
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The reimbursement changed before reconciliation.",
    });
    const [smallCredit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 5_000,
        direction: "income",
        merchant: "Small repayment",
        transactionDate: "2026-08-18",
        userId: principal.userId,
      })
      .returning();
    if (!smallCredit) throw new Error("Credit fixture failed.");
    await expect(
      service.reconcile(
        {
          amount: 60,
          creditTransactionId: smallCredit.id,
          evidence: evidence(),
          expectedRevision: created.revision,
          operation: "match_credit",
          rationale: "Credit is smaller than the match",
          reimbursementId: created.id,
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "A credit cannot be matched for more than its amount.",
    });
    await expect(
      database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.id, created.id)),
    ).resolves.toMatchObject([{ receivedAmount: 0, revision: created.revision }]);
  });

  it("reserves only actual receipts of a cancelled sibling against allocation capacity", async () => {
    const { allocation, credit, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const context = () => ({ principal, requestId: crypto.randomUUID() });
    const create = (payer: string, expectedAmount: number) =>
      service.reconcile(
        {
          allocationId: allocation.id,
          dueDate: null,
          evidence: evidence(`Receipt from ${payer}`),
          expectedAmount,
          operation: "create",
          payer,
          rationale: `Expected repayment from ${payer}`,
        },
        context(),
      );
    const first = await create("Alex", 220);
    const matched = await service.reconcile(
      {
        amount: 100,
        creditTransactionId: credit.id,
        evidence: evidence("Bank credit"),
        expectedRevision: first.revision,
        operation: "match_credit",
        rationale: "Partial repayment",
        reimbursementId: first.id,
      },
      context(),
    );
    await service.reconcile(
      {
        expectedRevision: matched.revision,
        evidence: evidence("Cancellation"),
        operation: "cancel",
        rationale: "Alex will not repay the rest",
        reimbursementId: first.id,
      },
      context(),
    );
    await expect(create("Blair", 120)).resolves.toMatchObject({
      expectedAmount: 120,
      status: "expected",
    });
    await expect(create("Casey", 0.01)).rejects.toMatchObject({
      code: "invalid_request",
      message: "Expected reimbursements cannot exceed the reimbursable allocation.",
    });
  });

  it("omits malformed correction history without failing the reimbursement list", async () => {
    const { allocation, principal } = await fixture();
    const service = createFinanceReimbursementService({ db: database.db, now: () => now });
    const created = await service.reconcile(
      {
        allocationId: allocation.id,
        dueDate: null,
        evidence: evidence(),
        expectedAmount: 100,
        operation: "create",
        payer: "Casey",
        rationale: "Casey owes part of dinner",
      },
      { principal, requestId: crypto.randomUUID() },
    );
    await database.db.insert(auditEvents).values({
      action: "finance.reimbursement_corrected",
      actorId: principal.actorId,
      actorType: "user",
      after: { correction: { operation: "rewrite_history" } },
      entityId: created.id,
      entityType: "finance_reimbursement",
      requestId: crypto.randomUUID(),
      userId: principal.userId,
    });
    const listed = await service.list(principal.userId);
    expect(listed.reimbursements).toEqual([
      expect.objectContaining({ id: created.id, corrections: [] }),
    ]);
  });
});
