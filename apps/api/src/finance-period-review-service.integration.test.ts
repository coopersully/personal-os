import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeLedgerChallenges,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financePeriodReviews,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactions,
  migrateDatabase,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  type FinancePositionEvidenceCheckpoint,
  type FinanceStatus,
  financeLedgerChallengeChecks,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { linkLedgerTransactions } from "./finance/ledger-relationships.js";
import { createFinancePositionService } from "./finance/position-service.js";
import { editRevision } from "./finance/transaction-edit.js";
import { createFinancePeriodReviewService } from "./finance-period-review-service.js";
import { createFinanceService } from "./finance-service.js";

const now = new Date("2026-08-21T12:00:00.000Z");
const actualProjection = {
  budgetActual: 20,
  budgetTotal: 100,
  budgetVariance: -80,
  grossCashSpending: 30,
  matchedReimbursementIncome: 10,
  monthlyCapacity: 100,
  personalSpending: 20,
  plannedIncome: 200,
  profileExpectedNetIncome: 200,
  questions: 0,
  recurringCommittedOutflow: 100,
  reimbursementsOutstanding: 0,
  workItems: 0,
};
const snapshot = vi.fn<ReturnType<typeof createFinanceService>["maintenanceCandidateSnapshot"]>(
  async () => ({
    assumptions: [],
    projection: actualProjection,
    revision: `sha256:${"1".repeat(64)}`,
    sourceRevision: `sha256:${"2".repeat(64)}`,
  }),
);
const finances = { maintenanceCandidateSnapshot: snapshot };
const verifiedPositionFact = { quality: "verified" as const, reasons: [] };
const template: FinancePositionEvidenceCheckpoint = {
  revision: `sha256:${"e".repeat(64)}`,
  scope: { accountIds: [], from: "2026-08-01", through: "2026-08-31" },
  facts: {
    cash: verifiedPositionFact,
    postedSpend: verifiedPositionFact,
    pendingExposure: verifiedPositionFact,
    committed: verifiedPositionFact,
    protected: verifiedPositionFact,
    spendable: verifiedPositionFact,
    debt: verifiedPositionFact,
    investments: verifiedPositionFact,
    netWorth: verifiedPositionFact,
  },
};

describe.sequential("Finance period review service", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;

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

  async function activity(userId: string, refundCents = 0) {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        status: "manual",
        name: "Checking",
        institution: "Fixture",
        balance: 300000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10000,
        syncState: "current",
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({ userId, name: "Travel", slug: "travel", group: "Other" })
      .returning();
    if (!account || !category) throw new Error("Missing account");
    const base = {
      userId,
      accountId: account.id,
      currencyCode: "USD",
      merchant: "Trip",
      direction: "expense" as const,
    };
    const [expense, credit, priorPurchase] = await database.db
      .insert(financeTransactions)
      .values([
        { ...base, amount: 10000, transactionDate: "2026-08-15" },
        // UTC August 22 is still August 21 for this owner. Both the posted
        // and proposed report must see the same credit through August 21.
        {
          ...base,
          amount: 2000,
          transactionDate: refundCents ? "2026-08-22T03:59:00Z" : "2026-08-17",
          direction: "income",
        },
        { ...base, amount: 90000, transactionDate: "2026-07-30" },
        { ...base, amount: 50000, transactionDate: "2026-08-28" },
        { ...base, amount: 40000, transactionDate: "2026-08-18", pending: true },
      ])
      .returning();
    if (!expense || !credit) throw new Error("Missing expense");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        userId,
        transactionId: expense.id,
        categoryId: category.id,
        allocationOrder: 0,
        amount: 10000,
        treatment: "reimbursable",
      })
      .returning();
    if (!allocation) throw new Error("Missing allocation");
    const [claim] = await database.db
      .insert(financeReimbursements)
      .values({ userId, allocationId: allocation.id, expectedAmount: 2000, rationale: "Trip" })
      .returning();
    if (!claim) throw new Error("Missing reimbursement");
    if (refundCents) {
      const [refund] = await database.db
        .insert(financeTransactions)
        .values({
          ...base,
          direction: "income",
          amount: refundCents,
          transactionDate: "2026-08-20",
        })
        .returning();
      if (!refund || !priorPurchase) throw new Error("Missing refund pair");
      await database.db.transaction((tx) =>
        linkLedgerTransactions(
          tx,
          {
            userId,
            actorId: userId,
            actorType: "user",
            canMutate: true,
            canSelfApprove: false,
            bypassEnabled: false,
            requestId: crypto.randomUUID(),
          },
          {
            transactionIds: [priorPurchase.id, refund.id],
            relationship: "refund",
            rationale: "July return",
          },
          now,
          {
            source: "reviewed",
            expectedEdits: [priorPurchase, refund].map((row) => ({
              transactionId: row.id,
              expectedEditRevision: editRevision(row, []),
              expectedTransactionUpdatedAt: row.updatedAt.toISOString(),
            })),
          },
        ),
      );
      await database.db.insert(financeTransactionCoverage).values({
        userId,
        accountId: account.id,
        fromDate: "2026-08-01",
        throughDate: "2026-08-21",
        timezone: "America/New_York",
        currencyCode: "USD",
        evidenceRef: "August statement",
        recordedAt: now,
      });
    }
    const source = createFinancePositionService({ db: database.db, now: () => now });
    const position = await source.readPosition(userId, {
      ...template.scope,
      accountIds: [account.id],
    });
    return {
      positionCheckpoint: { ...template, scope: position.scope, revision: position.revision },
      credit,
      claim,
      account,
    };
  }

  it("publishes one reproducible review from a committed challenged candidate", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Period review owner",
        email: `period-review-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Period review owner was not created.");
    const { positionCheckpoint, account } = await activity(owner.id);
    const rulebookVersion = `sha256:${"a".repeat(64)}`;
    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        domain: "finances",
        rulebookVersion,
        scope: { type: "all_outstanding" },
        status: "queued",
        userId: owner.id,
      })
      .returning();
    if (!run) throw new Error("Period review run was not created.");
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        projection: {
          budgetActual: 200,
          budgetTotal: 250,
          budgetVariance: -50,
          grossCashSpending: 310,
          matchedReimbursementIncome: 220,
          monthlyCapacity: 1_000,
          personalSpending: 90,
          plannedIncome: 2_000,
          profileExpectedNetIncome: 2_000,
          questions: 0,
          recurringCommittedOutflow: 1_000,
          reimbursementsOutstanding: 0,
          workItems: 1,
        },
        revision: `sha256:${"b".repeat(64)}`,
        runId: run.id,
        state: "committed",
        userId: owner.id,
      })
      .returning();
    if (!candidate) throw new Error("Period review candidate was not created.");
    const [item] = await database.db
      .insert(financeMaintenanceCandidateItems)
      .values({
        actionKind: "alert",
        candidateId: candidate.id,
        disposition: "committed",
        evidence: {},
        fingerprint: `sha256:${"c".repeat(64)}`,
        ordinal: 0,
        privatePayload: { actionKind: "alert", input: { operation: "refresh" } },
      })
      .returning();
    if (!item) throw new Error("Period review item was not created.");
    await database.db.insert(financeLedgerChallenges).values({
      candidateId: candidate.id,
      candidateRevision: candidate.revision,
      coverage: { checked: financeLedgerChallengeChecks, reviewedItemIds: [item.id] },
      cutoff: now,
      rubricVersion: "finance-ledger-challenge-v1",
      runId: run.id,
      state: "resolved",
      submittedAt: now,
      submittingAgentId: "connected-agent",
      userId: owner.id,
    });
    const observed = {
      asOf: now.toISOString(),
      details: {
        activeGoals: [],
        budget: { month: "2026-08" },
        cashFlow: { net: 500, projectedLowestBalance: 1_250 },
        closeReadiness: {
          missingProvenance: 0,
          possibleDuplicates: 0,
          ready: true,
          reconciledThrough: "2026-08-21",
          unansweredExceptions: 0,
          uncategorized: 0,
          unmatchedTransfers: 0,
        },
        evidence: { cutoff: now.toISOString(), current: true },
        income: { monthly: 2_000 },
        reimbursements: {
          anomalies: 0,
          expected: 0,
          needsInput: 0,
          open: 0,
          overdue: 0,
          outstanding: 0,
          received: 1,
          unresolved: 0,
          unmatchedCredits: 0,
        },
        questions: [],
        rulebookVersion,
        wealth: { cash: 3_000, debt: 0, netWorth: 3_000 },
      },
      freshness: { blockers: [], state: "current" },
    } as unknown as FinanceStatus;
    let snapshotExecutor: unknown;
    let statusReads = 0;
    const service = createFinancePeriodReviewService({
      db: database.db,
      finances,
      status: {
        getFinanceStatus: async (_userId, _scope, executor) => {
          snapshotExecutor = executor;
          statusReads += 1;
          return observed;
        },
      },
    });
    observed.details.budget.month = "2026-09";
    await expect(service.createForRun(owner.id, run.id, positionCheckpoint)).rejects.toMatchObject({
      code: "invalid_request",
    });
    observed.details.budget.month = "2026-08";
    await expect(
      service.createForRun(owner.id, run.id, {
        ...positionCheckpoint,
        revision: template.revision,
      }),
    ).rejects.toThrow("changed before publication");
    const concurrent = Promise.all([
      service.createForRun(owner.id, run.id, positionCheckpoint),
      service.createForRun(owner.id, run.id, positionCheckpoint),
    ]);
    const [first, concurrentReplay] = await concurrent;
    expect(snapshotExecutor).toBeDefined();
    expect(statusReads).toBeGreaterThan(0);
    expect(concurrentReplay).toEqual(first);
    // A late posting in the same window cannot mutate the saved report.
    await database.db.insert(financeTransactions).values({
      userId: owner.id,
      accountId: account.id,
      currencyCode: "USD",
      merchant: "Late deposit",
      direction: "income",
      amount: 90000,
      transactionDate: "2026-08-20",
    });
    const replay = await service.createForRun(owner.id, run.id, positionCheckpoint);
    expect(replay).toEqual(first);
    expect(first).toMatchObject({
      challenge: { checked: financeLedgerChallengeChecks, findings: 0 },
      period: { end: "2026-08-31", start: "2026-08-01" },
      position: {
        closing: null,
        evidence: positionCheckpoint,
        opening: null,
      },
      income: 20,
      spending: { budgetVariance: null, gross: 100, personal: 100, savings: null },
      basis: { through: "2026-08-21", qualified: true },
      status: "completed",
      work: { questions: 0, rulesAndActions: 1 },
    });
    await expect(service.getOwned(owner.id, first.id)).resolves.toEqual(first);
    await expect(service.getLatest(owner.id)).resolves.toEqual(first);
    await expect(
      database.db
        .select({ id: financePeriodReviews.id })
        .from(financePeriodReviews)
        .where(eq(financePeriodReviews.runId, run.id)),
    ).resolves.toHaveLength(1);
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    const nextRun = crypto.randomUUID();
    const nextCandidate = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({ ...run, id: nextRun });
    await database.db
      .insert(financeMaintenanceCandidates)
      .values({ ...candidate, id: nextCandidate, runId: nextRun });
    await database.db.insert(financeLedgerChallenges).values({
      candidateId: nextCandidate,
      candidateRevision: candidate.revision,
      coverage: { checked: financeLedgerChallengeChecks, reviewedItemIds: [] },
      cutoff: now,
      rubricVersion: "finance-ledger-challenge-v1",
      runId: nextRun,
      state: "resolved",
      submittedAt: now,
      submittingAgentId: "connected-agent",
      userId: owner.id,
    });
    await expect(service.createForRun(owner.id, nextRun, positionCheckpoint)).rejects.toThrow(
      "changed before publication",
    );
    const current = await createFinancePositionService({
      db: database.db,
      now: () => now,
    }).readPosition(owner.id, positionCheckpoint.scope);
    await expect(
      service.createForRun(owner.id, nextRun, {
        ...positionCheckpoint,
        revision: current.revision,
      }),
    ).resolves.toMatchObject({ basis: { supersedesReviewId: first.id }, income: 920 });
    await expect(service.getOwned(owner.id, first.id)).resolves.toEqual(first);
  });

  it("rejects incomplete packets and post-challenge drift before publishing a qualified question review", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Incomplete period owner",
        email: `incomplete-period-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    if (!owner) throw new Error("Incomplete period owner was not created.");
    // A posted refund of a July purchase reduces August personal spending,
    // even below zero. It is neither income nor part of the proposed change.
    const { positionCheckpoint, credit, claim, account } = await activity(owner.id, 14000);
    const rulebookVersion = `sha256:${"d".repeat(64)}`;
    const observed = {
      asOf: now.toISOString(),
      details: {
        activeGoals: [],
        cashFlow: { net: null, projectedLowestBalance: null },
        closeReadiness: {
          missingProvenance: 1,
          possibleDuplicates: 0,
          ready: false,
          reconciledThrough: null,
          unansweredExceptions: 1,
          uncategorized: 1,
          unmatchedTransfers: 0,
        },
        evidence: { cutoff: null, current: true },
        income: { monthly: null },
        questions: [],
        reimbursements: {
          anomalies: 0,
          expected: 0,
          needsInput: 0,
          open: 0,
          overdue: 0,
          outstanding: 0,
          received: 0,
          unresolved: 0,
          unmatchedCredits: 0,
        },
        rulebookVersion,
        wealth: { cash: null, debt: null, netWorth: null },
      },
      freshness: { blockers: [], state: "current" },
    } as unknown as FinanceStatus;
    const service = createFinancePeriodReviewService({
      db: database.db,
      finances,
      status: { getFinanceStatus: async () => observed },
    });
    await expect(service.getLatest(owner.id)).resolves.toBeNull();
    await expect(service.getOwned(owner.id, crypto.randomUUID())).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      service.createForRun(owner.id, crypto.randomUUID(), positionCheckpoint),
    ).rejects.toMatchObject({
      code: "not_found",
    });

    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        domain: "finances",
        rulebookVersion,
        scope: { entityType: "finance_account", id: account.id, type: "target" },
        status: "queued",
        userId: owner.id,
      })
      .returning();
    if (!run) throw new Error("Incomplete period run was not created.");
    await expect(service.createForRun(owner.id, run.id, positionCheckpoint)).rejects.toMatchObject({
      code: "conflict",
    });

    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        projection: {
          budgetActual: 0,
          budgetTotal: 0,
          budgetVariance: 0,
          grossCashSpending: 0,
          matchedReimbursementIncome: 0,
          monthlyCapacity: null,
          personalSpending: 0,
          plannedIncome: 0,
          profileExpectedNetIncome: null,
          questions: 0,
          recurringCommittedOutflow: 0,
          reimbursementsOutstanding: 0,
          workItems: 0,
        },
        revision: `sha256:${"e".repeat(64)}`,
        runId: run.id,
        state: "committed",
        userId: owner.id,
      })
      .returning();
    if (!candidate) throw new Error("Incomplete period candidate was not created.");
    await expect(service.createForRun(owner.id, run.id, positionCheckpoint)).rejects.toMatchObject({
      code: "conflict",
    });

    const staleService = createFinancePeriodReviewService({
      db: database.db,
      finances,
      status: {
        getFinanceStatus: async () => ({
          ...observed,
          freshness: {
            blockers: [
              {
                code: "provider_sync",
                message: "Provider synchronization is stale.",
                recovery: null,
              },
            ],
            observedAt: now.toISOString(),
            state: "stale",
          },
        }),
      },
    });
    await expect(
      staleService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });

    const wrongRulebookService = createFinancePeriodReviewService({
      db: database.db,
      finances,
      status: {
        getFinanceStatus: async () => ({
          ...observed,
          details: { ...observed.details, rulebookVersion: `sha256:${"f".repeat(64)}` },
        }),
      },
    });
    await expect(
      wrongRulebookService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    const [challenge] = await database.db
      .insert(financeLedgerChallenges)
      .values({
        candidateId: candidate.id,
        candidateRevision: `sha256:${"0".repeat(64)}`,
        coverage: {},
        cutoff: now,
        rubricVersion: "finance-ledger-challenge-v1",
        runId: run.id,
        state: "resolved",
        submittedAt: now,
        submittingAgentId: "connected-agent",
        userId: owner.id,
      })
      .returning();
    if (!challenge) throw new Error("Incomplete period challenge was not created.");
    const currentService = createFinancePeriodReviewService({
      db: database.db,
      finances,
      status: { getFinanceStatus: async () => observed },
    });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ scope: { end: "2026-08-31", start: "2026-08-02", type: "window" } })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    await expect(currentService.createForRun(owner.id, run.id, positionCheckpoint)).rejects.toThrow(
      "Canonical Finance position evidence does not match the maintenance period.",
    );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ scope: { end: "2026-08-31", start: "2026-08-01", type: "window" } })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    await expect(currentService.createForRun(owner.id, run.id, positionCheckpoint)).rejects.toThrow(
      "A resolved ledger challenge is required.",
    );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ scope: { type: "all_outstanding" } })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    await expect(
      currentService.createForRun(owner.id, run.id, {
        ...positionCheckpoint,
        scope: { ...positionCheckpoint.scope, from: "2026-08-02" },
      }),
    ).rejects.toThrow("Canonical Finance position evidence does not identify one complete month.");
    await expect(
      currentService.createForRun(owner.id, run.id, {
        ...positionCheckpoint,
        scope: { ...positionCheckpoint.scope, through: "2026-08-30" },
      }),
    ).rejects.toThrow("Canonical Finance position evidence does not identify one complete month.");
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ scope: run.scope })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(financeLedgerChallenges)
      .set({ candidateRevision: candidate.revision })
      .where(eq(financeLedgerChallenges.id, challenge.id));
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ state: "challenged" })
      .where(eq(financeMaintenanceCandidates.id, candidate.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    const [question] = await database.db
      .insert(financeMaintenanceCandidateItems)
      .values({
        candidateId: candidate.id,
        actionKind: "question",
        disposition: "question",
        fingerprint: `sha256:${"3".repeat(64)}`,
        ordinal: 0,
        privatePayload: { question: "Who owns this expense?" },
      })
      .returning();
    if (!question) throw new Error("Missing question.");
    const [prepared] = await database.db
      .insert(financeMaintenanceCandidateItems)
      .values({
        candidateId: candidate.id,
        actionKind: "reimbursement",
        disposition: "prepared",
        fingerprint: `sha256:${"4".repeat(64)}`,
        ordinal: 1,
        privatePayload: {
          actionKind: "reimbursement",
          input: {
            operation: "match_credit",
            amount: 20,
            reimbursementId: claim.id,
            creditTransactionId: credit.id,
          },
        },
      })
      .returning();
    if (!prepared) throw new Error("Missing prepared action.");
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(financeLedgerChallenges)
      .set({
        coverage: { checked: financeLedgerChallengeChecks, reviewedItemIds: [question.id] },
      })
      .where(eq(financeLedgerChallenges.id, challenge.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(financeLedgerChallenges)
      .set({
        coverage: {
          checked: financeLedgerChallengeChecks,
          reviewedItemIds: [question.id, prepared.id],
        },
        state: "submitted",
      })
      .where(eq(financeLedgerChallenges.id, challenge.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(financeLedgerChallenges)
      .set({ state: "resolved" })
      .where(eq(financeLedgerChallenges.id, challenge.id));
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ state: "ready_for_challenge" })
      .where(eq(financeMaintenanceCandidates.id, candidate.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ state: "challenged" })
      .where(eq(financeMaintenanceCandidates.id, candidate.id));
    await expect(
      currentService.createForRun(crypto.randomUUID(), run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "not_found",
    });
    snapshot.mockResolvedValueOnce({
      assumptions: [],
      projection: actualProjection,
      revision: `sha256:${"9".repeat(64)}`,
      sourceRevision: `sha256:${"8".repeat(64)}`,
    });
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).rejects.toMatchObject({
      code: "conflict",
    });
    expect(snapshot).toHaveBeenLastCalledWith(
      owner.id,
      run.scope,
      [
        expect.objectContaining({ id: question.id, ordinal: 0 }),
        expect.objectContaining({ id: prepared.id, ordinal: 1 }),
      ],
      candidate.discoveryRevision,
      expect.anything(),
      expect.objectContaining({ userId: owner.id }),
    );
    await expect(
      database.db
        .select({ id: financePeriodReviews.id })
        .from(financePeriodReviews)
        .where(eq(financePeriodReviews.runId, run.id)),
    ).resolves.toHaveLength(0);
    const ledger = createFinanceService({ db: database.db, now: () => now });
    snapshot.mockImplementationOnce(async (...args) => ({
      ...(await ledger.maintenanceCandidateSnapshot(...args)),
      revision: candidate.revision,
      sourceRevision: `sha256:${"2".repeat(64)}`,
    }));
    const completedWithQuestions = await currentService.createForRun(
      owner.id,
      run.id,
      positionCheckpoint,
    );
    expect(completedWithQuestions).toMatchObject({
      challenge: { checked: financeLedgerChallengeChecks, findings: 0, observations: 0 },
      period: { end: "2026-08-31", start: "2026-08-01" },
      position: { closing: null, opening: null },
      income: 20,
      spending: { gross: 100, personal: -40, budgetVariance: null, savings: 60 },
      proposed: { gross: 100, personal: -60, personalDelta: -20, income: 0 },
      status: "completed_with_questions",
      closeReadiness: { ready: false },
      work: { approvals: 0, rulesAndActions: 0, questions: 1 },
    });
    expect(snapshot).toHaveBeenLastCalledWith(
      owner.id,
      run.scope,
      [
        expect.objectContaining({ id: question.id, ordinal: 0 }),
        expect.objectContaining({ id: prepared.id, ordinal: 1 }),
      ],
      null,
      expect.anything(),
      expect.objectContaining({ userId: owner.id }),
    );
    expect(completedWithQuestions.recommendations[0]).toMatchObject({ disposition: "needs_input" });
    expect(completedWithQuestions.recommendations[0]?.evidence).toContain(
      `Candidate revision: ${candidate.revision}`,
    );
    expect(completedWithQuestions.recommendations[0]?.evidence).toContain(
      `Source revision: sha256:${"2".repeat(64)}`,
    );
    expect(completedWithQuestions.sourceIds).toEqual(
      expect.arrayContaining([candidate.id, challenge.id, question.id, prepared.id]),
    );
    await expect(
      currentService.getOwned(crypto.randomUUID(), completedWithQuestions.id),
    ).rejects.toMatchObject({ code: "not_found" });
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ revision: `sha256:${"5".repeat(64)}` })
      .where(eq(financeMaintenanceCandidates.id, candidate.id));
    await expect(
      currentService.createForRun(owner.id, run.id, positionCheckpoint),
    ).resolves.toEqual(completedWithQuestions);
    const [unchangedRun] = await database.db
      .select()
      .from(workspaceMaintenanceRuns)
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    expect(unchangedRun?.status).toBe("queued");
    const [unchangedCandidate] = await database.db
      .select()
      .from(financeMaintenanceCandidates)
      .where(eq(financeMaintenanceCandidates.id, candidate.id));
    expect(unchangedCandidate?.state).toBe("challenged");
    expect(
      await database.db.query.financeReimbursements.findFirst({
        where: eq(financeReimbursements.id, claim.id),
      }),
    ).toMatchObject({ receivedAmount: 0, status: "expected" });
  });
});
