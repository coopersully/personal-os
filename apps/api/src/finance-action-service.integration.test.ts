import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  domainProfiles,
  executionPolicySettings,
  financeAccounts,
  financeAgentActionReviews,
  financeAlerts,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeEconomicEvents,
  financeIncomeStreams,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeMerchants,
  financeMutationRecords,
  financeProfiles,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactions,
  goals,
  migrateDatabase,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  financeCandidateLedgerProjectionSchema,
  type MaterialSourceReference,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, desc, eq, inArray } from "drizzle-orm";
import { financeCandidateEffectKey } from "./finance/candidate-effect-receipt.js";
import { reimbursementAnswerContext } from "./finance/reimbursement-question.js";
import { previewRule } from "./finance/rule-preview.js";
import { financeCandidateActionFingerprint } from "./finance-action-identity.js";
import type { SupportedActionKind } from "./finance-action-service.js";
import { createFinanceActionService } from "./finance-action-service.js";
import { createFinanceService } from "./finance-service.js";
import type { Principal } from "./types.js";
import { createWorkspaceMaintenanceService } from "./workspace-maintenance-service.js";

const now = new Date("2026-08-17T12:00:00.000Z");

function agent(userId: string, actorId = "finance-agent"): Principal {
  return {
    actorId,
    actorType: "agent",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

function user(userId: string): Principal {
  return {
    actorId: userId,
    actorType: "user",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

async function waitForLockWaiter(
  pool: ReturnType<typeof createDatabaseClient>["pool"],
  tableName: string,
  minimum = 1,
) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND wait_event_type = 'Lock'
         AND query LIKE $1`,
      [`%${tableName}%`],
    );
    if (Number(result.rows[0]?.count ?? 0) >= minimum) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error(`Expected ${minimum} database lock waiter(s) for ${tableName}.`);
}

async function settleWithoutDeadlock(operations: Promise<unknown>[]) {
  const outcomes = await Promise.race([
    Promise.allSettled(operations),
    new Promise<"timed_out">((resolvePromise) =>
      setTimeout(() => resolvePromise("timed_out"), 5_000),
    ),
  ]);
  expect(outcomes).not.toBe("timed_out");
  if (outcomes === "timed_out") throw new Error("Concurrent Finance operations did not finish.");
  return outcomes;
}

async function waitForAdvisoryLockWaiters(
  pool: ReturnType<typeof createDatabaseClient>["pool"],
  minimum = 1,
  timeoutMs = 5_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'advisory'",
    );
    if (Number(result.rows[0]?.count ?? 0) >= minimum) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error(`Expected ${minimum} reimbursement topology lock waiter(s).`);
}

function createStatementTimedDatabase(connectionUri: string, statementTimeoutMs = 5_000) {
  const url = new URL(connectionUri);
  // Every writer session gets a server-side ceiling as well as the test's
  // client-side completion assertion, so a reversed lock order cannot hang
  // this suite indefinitely.
  url.searchParams.set("options", `-c statement_timeout=${statementTimeoutMs}`);
  return createDatabaseClient(url.toString());
}

type ActionCase = {
  actionKind: SupportedActionKind;
  foreignInput: Record<string, unknown>;
  input: Record<string, unknown>;
  missingInput: Record<string, unknown>;
};

async function seedActionCases(
  database: ReturnType<typeof createDatabaseClient>,
  ownerId: string,
  label: string,
): Promise<ActionCase[]> {
  const [account] = await database.db
    .insert(financeAccounts)
    .values({
      institution: label,
      name: `${label} checking`,
      provider: "manual",
      status: "manual",
      userId: ownerId,
    })
    .returning();
  const [category] = await database.db
    .insert(financeCategories)
    .values({
      group: "Test",
      name: `${label} category`,
      slug: `${label.toLowerCase()}-${crypto.randomUUID()}`,
      userId: ownerId,
    })
    .returning();
  const [merchant] = await database.db
    .insert(financeMerchants)
    .values({
      displayName: `${label} merchant`,
      normalizedName: `${label.toLowerCase()} merchant`,
      userId: ownerId,
    })
    .returning();
  if (!account || !category || !merchant)
    throw new Error("Finance action targets were not created.");
  const [transaction] = await database.db
    .insert(financeTransactions)
    .values({
      accountId: account.id,
      amount: 1234,
      direction: "expense",
      merchant: merchant.displayName,
      merchantId: merchant.id,
      transactionDate: "2026-08-17",
      userId: ownerId,
    })
    .returning();
  const [income] = await database.db
    .insert(financeIncomeStreams)
    .values({
      cadence: "monthly",
      confidence: 9000,
      displayName: `${label} income`,
      expectedAmount: 100_000,
      amountTolerance: 0,
      payer: `${label} payer`,
      source: "user",
      status: "active",
      userId: ownerId,
    })
    .returning();
  const [recurring] = await database.db
    .insert(financeRecurringObligations)
    .values({
      cadence: "monthly",
      confidence: 9000,
      displayName: `${label} bill`,
      expectedAmount: 1000,
      amountTolerance: 0,
      kind: "bill",
      merchant: `${label} bill`,
      source: "user",
      status: "active",
      userId: ownerId,
    })
    .returning();
  if (!transaction || !income || !recurring)
    throw new Error("Finance action records were not created.");
  const [alert] = await database.db
    .insert(financeAlerts)
    .values({
      body: `${label} alert`,
      evidence: {},
      severity: "warning",
      title: `${label} alert`,
      type: "income_missing",
      userId: ownerId,
    })
    .returning();
  if (!alert) throw new Error("Finance alert was not created.");

  return [
    {
      actionKind: "profile",
      foreignInput: { payAccountId: account.id },
      input: { effectiveDate: "2026-08-17", employer: label, payAccountId: account.id },
      missingInput: { effectiveDate: 1 },
    },
    {
      actionKind: "budget_plan",
      foreignInput: {
        allocations: [{ categoryId: category.id, limit: 10 }],
        month: "2026-10",
        rationale: label,
      },
      input: {
        allocations: [{ categoryId: category.id, limit: 10 }],
        month: "2026-09",
        rationale: label,
      },
      missingInput: {},
    },
    {
      actionKind: "categorization",
      foreignInput: {
        decisions: [
          {
            categoryId: category.id,
            confidence: 1,
            expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
            learnMerchant: "suggest",
            rationale: label,
            transactionId: transaction.id,
          },
        ],
      },
      input: {
        decisions: [
          {
            categoryId: category.id,
            confidence: 1,
            expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
            learnMerchant: "suggest",
            rationale: label,
            transactionId: transaction.id,
          },
        ],
      },
      missingInput: { decisions: [] },
    },
    {
      actionKind: "merchant",
      foreignInput: { displayName: `${label} renamed`, id: merchant.id },
      input: { displayName: `${label} renamed`, id: merchant.id },
      missingInput: {},
    },
    {
      actionKind: "recurring_obligation",
      foreignInput: { id: recurring.id, expectedRevision: recurring.revision, status: "paused" },
      input: { id: recurring.id, expectedRevision: recurring.revision, status: "paused" },
      missingInput: {},
    },
    {
      actionKind: "alert",
      foreignInput: { action: "resolve", id: alert.id },
      input: { action: "resolve", id: alert.id },
      missingInput: {},
    },
    {
      actionKind: "transaction",
      foreignInput: { id: transaction.id, notes: label },
      input: { id: transaction.id, notes: label },
      missingInput: {},
    },
    {
      actionKind: "transaction_breakdown",
      foreignInput: {
        allocations: [{ amount: 12.34, categoryId: category.id, rationale: label }],
        expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
        id: transaction.id,
        rationale: label,
      },
      input: {
        allocations: [{ amount: 12.34, categoryId: category.id, rationale: label }],
        expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
        id: transaction.id,
        rationale: label,
      },
      missingInput: {},
    },
    {
      actionKind: "income_stream",
      foreignInput: { id: income.id, expectedRevision: income.revision, status: "paused" },
      input: { id: income.id, expectedRevision: income.revision, status: "paused" },
      missingInput: {},
    },
  ];
}

async function storeReimbursementQuestion(
  database: ReturnType<typeof createDatabaseClient>,
  input: {
    accountId: string;
    candidate: Record<string, unknown>;
    maintenanceAnswerAuthority?: boolean;
    requestingAgentId?: string;
    source?: MaterialSourceReference;
    transaction: typeof financeTransactions.$inferSelect;
    userId: string;
  },
) {
  const source = input.source ?? {
    accountId: input.accountId,
    provider: "local" as const,
    remoteId: input.transaction.id,
    revision: input.transaction.updatedAt.toISOString(),
    sourceType: "finance_transaction" as const,
  };
  const [stored] = await database.db
    .insert(financeAgentActionReviews)
    .values({
      actionKind: "question",
      expectedRevision: "maintenance-question",
      fingerprint: `maintenance-reimbursement-${crypto.randomUUID()}`,
      privatePayload: {
        candidate: input.candidate,
        ...(input.maintenanceAnswerAuthority === false
          ? {}
          : { maintenanceAnswerAuthority: "same_user_finances_write" }),
        original: { actionKind: "reimbursement", input: { operation: "answer_question" } },
        question: {
          actionKind: "reimbursement",
          choices: [],
          expectedAnswer: [{ name: "answer", required: true, type: "object" }],
          id: "pending",
          prompt: "Resolve reimbursement evidence.",
          sourceRefs: [source],
          why: "Maintenance needs reimbursement evidence.",
        },
      },
      requestingAgentId: input.requestingAgentId ?? "finance-maintenance",
      safeChanges: [
        { entityId: input.transaction.id, entityType: "finance_transaction", summary: "Classify." },
      ],
      semanticTargetKeys: [`transaction:${input.transaction.id}`],
      sourceRefs: [source],
      userId: input.userId,
    })
    .returning();
  if (!stored) throw new Error("Maintenance reimbursement question was not created.");
  return stored;
}

describe.sequential("finance action service", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let userId: string;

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
        displayName: "Finance actions",
        email: "finance-actions@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Finance action test user was not created.");
    userId = user.id;
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("pages pending Finance approvals before limiting and resolves exact terminal targets", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Review pages",
        email: "review-pages@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw Error("Missing owner");
    const service = createFinanceActionService({
      db: database.db,
      finances: {} as never,
      now: () => new Date(),
    });
    const records = Array.from({ length: 203 }, (_, index) => ({
      actionKind: "transaction",
      userId: owner.id,
      requestingAgentId: "review-agent",
      fingerprint: `review-page-${index}`,
      safeChanges: [{ entityType: "transaction", summary: "Check this purchase" }],
      privatePayload: { rationale: "Verify this purchase." },
      createdAt: new Date(index < 2 ? 1 : 2),
      status: index < 2 ? ("pending" as const) : ("applied" as const),
    }));
    const stored = await database.db.insert(financeAgentActionReviews).values(records).returning();
    const first = (await service.listReviews(owner.id, 1))[0]!;
    const second = (await service.listReviews(owner.id, 1, undefined, first.id))[0]!;
    // A pending page carries the pending total, so a short read is never mistaken for all.
    await expect(service.listReviewsPage(owner.id, 1)).resolves.toEqual({
      reviews: [first],
      total: 2,
    });
    await expect(service.listReviewsPage(owner.id, 1, first.id)).resolves.toEqual({
      reviews: [second],
      total: 2,
    });
    await expect(service.listQuestionsPage(owner.id, 10)).resolves.toEqual({
      nextAfter: null,
      questions: [],
      total: 0,
      unreadable: [],
    });
    expect([first.id, second.id]).toEqual(
      stored
        .slice(0, 2)
        .map((row) => row.id)
        .sort()
        .reverse(),
    );
    await database.db
      .update(financeAgentActionReviews)
      .set({ status: "superseded" })
      .where(eq(financeAgentActionReviews.id, first.id));
    expect(await service.listReviews(owner.id, 1, undefined, first.id)).toEqual([second]);
    expect(await service.listReviews(owner.id, 1, first.id)).toMatchObject([
      { status: "superseded" },
    ]);
    expect(await service.listReviews(userId, 1, first.id)).toEqual([]);
    expect(await service.listReviews(owner.id, 1, stored[2]!.id)).toMatchObject([
      { status: "applied" },
    ]);
    expect(await service.listQuestions(owner.id, 1, second.id)).toEqual([]);
    await expect(service.listReviews(owner.id, 1, first.id, second.id)).rejects.toThrow(
      "exact Finance item",
    );
  });

  async function executionAgent(ownerId: string): Promise<Principal> {
    const [grant] = await database.db
      .insert(accessTokens)
      .values({
        userId: ownerId,
        name: "Budget authority test",
        tokenHash: crypto.randomUUID(),
        scopes: ["finances:read", "finances:write", "finances:execute"],
      })
      .returning();
    if (!grant) throw new Error("Missing execution grant.");
    return { ...agent(ownerId, grant.id), scopes: new Set(grant.scopes) };
  }

  async function createSettlementFixture(options: {
    bypass: boolean;
    includeQuestion?: boolean;
    categoryBudget?: boolean;
    itemCount?: number;
    label: string;
  }) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: options.label,
        email: `settlement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Settlement fixture user was not created.");
    const ownerId = owner.id;
    await database.db.insert(executionPolicySettings).values({
      reviewBypassEnabled: options.bypass,
      userId: ownerId,
    });
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const workspace = createWorkspaceMaintenanceService({ db: database.db, now: () => now });
    const run = await workspace.createOrResume(
      ownerId,
      "finances",
      { type: "all_outstanding" },
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
    const ownerContext = {
      principal: user(ownerId),
      requestId: `settlement-seed-${options.label}`,
    };
    const account = await finances.createAccount(
      {
        balance: 1_000,
        institution: "Settlement Bank",
        kind: "cash",
        name: "Settlement checking",
        provider: "manual",
      },
      ownerContext,
    );
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Settlement groceries ${crypto.randomUUID()}`,
        slug: `settlement-groceries-${crypto.randomUUID()}`,
        userId: ownerId,
      })
      .returning();
    if (!category) throw new Error("Settlement fixture category was not created.");
    const count = options.itemCount ?? 3;
    const createdTransactions = await Promise.all(
      Array.from({ length: count }, (_, index) =>
        finances.createTransaction(
          {
            accountId: account.id,
            amount: 10 + index,
            category: null,
            categoryConfidence: null,
            date: "2026-08-17",
            direction: "expense",
            merchant: `Settlement merchant ${index + 1}`,
            notes: null,
          },
          ownerContext,
        ),
      ),
    );
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Settlement merchant",
        normalizedName: `settlement-merchant-${crypto.randomUUID()}`,
        userId: ownerId,
      })
      .returning();
    if (!merchant) throw new Error("Settlement fixture merchant was not created.");
    await database.db
      .update(financeTransactions)
      .set({ merchantId: merchant.id, updatedAt: now })
      .where(
        inArray(
          financeTransactions.id,
          createdTransactions.map((item) => item.id),
        ),
      );
    const transactions = await Promise.all(
      createdTransactions.map(async (transaction) => {
        const [current] = await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, transaction.id));
        if (!current) throw new Error("Settlement fixture transaction was not refreshed.");
        return current;
      }),
    );
    const [firstTransaction] = transactions;
    if (!firstTransaction) throw new Error("Settlement fixture has no transaction.");
    await database.db.insert(financeClassificationDecisions).values(
      Array.from({ length: 2 }, () => ({
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: merchant.id,
        outcome: "confirmed" as const,
        rationale: "Two prior user confirmations support this merchant category.",
        source: "user" as const,
        transactionId: firstTransaction.id,
        userId: ownerId,
      })),
    );
    const categorizationInput = (transaction: (typeof transactions)[number]) => ({
      decisions: [
        {
          categoryId: category.id,
          confidence: 0.965,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          learnMerchant: "never" as const,
          rationale: "Deterministic settlement fixture evidence.",
          transactionId: transaction.id,
        },
      ],
    });
    const [categoryBudget] = options.categoryBudget
      ? await database.db
          .insert(financeBudgets)
          .values({
            userId: ownerId,
            category: category.name,
            month: "2026-08",
            limit: 100,
            updatedAt: now,
          })
          .returning()
      : [];
    const drafts =
      options.itemCount && options.itemCount > 3
        ? await Promise.all(
            transactions.map((transaction) =>
              actions.prepareMaintenanceCandidateDraft(
                "categorization",
                categorizationInput(transaction),
                ownerId,
              ),
            ),
          )
        : [
            await actions.prepareMaintenanceCandidateDraft(
              "categorization",
              categorizationInput(firstTransaction),
              ownerId,
            ),
            await actions.prepareMaintenanceCandidateDraft(
              "profile",
              {
                effectiveDate: "2026-08-17",
                employer: "Settlement employer",
                payAccountId: account.id,
              },
              ownerId,
            ),
            await actions.prepareMaintenanceCandidateDraft(
              "budget_plan",
              categoryBudget
                ? {
                    budgetId: categoryBudget.id,
                    expectedBudgetUpdatedAt: categoryBudget.updatedAt.toISOString(),
                    category: category.name,
                    month: "2026-08",
                    limit: 75,
                  }
                : {
                    allocations: [{ categoryId: category.id, limit: 75 }],
                    assumptions: [],
                    goalIds: [],
                    month: "2026-08",
                    rationale: "Settlement budget evidence.",
                    replace: true,
                    scenarioFingerprint: null,
                  },
              ownerId,
            ),
          ];
    if (options.includeQuestion) {
      drafts.push(
        await actions.prepareMaintenanceCandidateDraft(
          "categorization",
          { decisions: [] },
          ownerId,
        ),
      );
    }
    const revision = `sha256:${"a".repeat(64)}`;
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        revision,
        runId: run.id,
        state: "ready_for_challenge",
        userId: ownerId,
      })
      .returning();
    if (!candidate) throw new Error("Settlement candidate was not created.");
    expect(financeCandidateLedgerProjectionSchema.parse(candidate.projection)).toEqual({
      budgetActual: null,
      budgetTotal: null,
      budgetVariance: null,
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
    });
    await database.db.insert(financeMaintenanceCandidateItems).values(
      drafts.map((draft, ordinal) => ({
        ...draft,
        candidateId: candidate.id,
        ordinal,
      })),
    );
    const storedItems = await database.db
      .select()
      .from(financeMaintenanceCandidateItems)
      .where(eq(financeMaintenanceCandidateItems.candidateId, candidate.id));
    const snapshot = await finances.maintenanceCandidateSnapshot(
      ownerId,
      run.scope,
      storedItems,
      candidate.discoveryRevision,
    );
    // Task 7 owns the challenge. Settlement tests deliberately begin after
    // that boundary with a manually challenged, otherwise-real candidate.
    const [challenged] = await database.db
      .update(financeMaintenanceCandidates)
      .set({ revision: snapshot.revision, state: "challenged", updatedAt: now })
      .where(eq(financeMaintenanceCandidates.id, candidate.id))
      .returning();
    if (!challenged) throw new Error("Settlement candidate was not challenged.");
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        checkpoint: {
          candidateId: challenged.id,
          phase: "challenge",
          revision: challenged.revision,
        },
        status: "awaiting_agent_challenge",
        updatedAt: now,
      })
      .where(eq(workspaceMaintenanceRuns.id, run.id));
    return {
      actions,
      candidate: challenged,
      categorization: categorizationInput(firstTransaction),
      category,
      ownerId,
      run,
      transactions,
    };
  }

  it("serializes every prepared action variant as a strict maintenance candidate draft", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Candidate draft variants",
        email: `candidate-drafts-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Candidate draft owner was not created.");
    const ownerId = owner.id;
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const cases = await seedActionCases(database, ownerId, `Candidate ${crypto.randomUUID()}`);
    const drafts = await Promise.all(
      cases.map((item) =>
        actions.prepareMaintenanceCandidateDraft(item.actionKind, item.input, ownerId),
      ),
    );
    expect(drafts).toHaveLength(cases.length);
    expect(drafts.every((draft) => ["prepared", "question"].includes(draft.disposition))).toBe(
      true,
    );
    const accountId = String(
      cases.find((item) => item.actionKind === "profile")?.input.payAccountId,
    );
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "transaction",
        {
          accountId,
          amount: 12.34,
          category: null,
          categoryConfidence: null,
          date: "2026-08-17",
          direction: "income",
          merchant: "Candidate draft income",
          notes: null,
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "transaction", disposition: "prepared" });
    await expect(
      actions.prepareMaintenanceCandidateDraft("alert", { operation: "refresh" }, ownerId),
    ).resolves.toMatchObject({ actionKind: "alert", disposition: "prepared" });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "budget_plan",
        { category: "Candidate simple", limit: 12, month: "2026-08" },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "budget_plan", disposition: "prepared" });
    const rename = cases.find((item) => item.actionKind === "merchant");
    const sourceMerchantId = String(rename?.input.id);
    const [target] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Candidate merge target",
        normalizedName: `candidate-merge-${crypto.randomUUID()}`,
        userId: ownerId,
      })
      .returning();
    if (!target) throw new Error("Candidate merge target was not created.");
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "merchant",
        {
          rationale: "Combine duplicate merchant records.",
          sourceMerchantId,
          targetMerchantId: target.id,
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "merchant", disposition: "prepared" });
    const categorization = cases.find((item) => item.actionKind === "categorization");
    const categorizationInput = categorization?.input as
      | { decisions?: Array<{ categoryId?: string; transactionId?: string }> }
      | undefined;
    const decision = categorizationInput?.decisions?.[0];
    const transactionId = String(decision?.transactionId);
    const categoryId = String(decision?.categoryId);
    const [transaction] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transactionId));
    if (!transaction) throw new Error("Candidate reimbursement transaction was not found.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: transaction.amount,
        categoryId,
        rationale: "Candidate reimbursement evidence.",
        transactionId: transaction.id,
        treatment: "reimbursable",
        userId: ownerId,
      })
      .returning();
    if (!allocation) throw new Error("Candidate reimbursement allocation was not created.");
    const reimbursementInput = {
      answer: {
        amount: 12.34,
        dueDate: null,
        kind: "reimbursable" as const,
        payer: "Alex",
        rationale: "Alex agreed to reimburse this expense.",
      },
      candidate: { allocationIds: [allocation.id], transactionId: transaction.id },
      operation: "answer_question" as const,
      sourceRefs: [
        {
          accountId: transaction.accountId,
          provider: "local" as const,
          remoteId: transaction.id,
          revision: transaction.updatedAt.toISOString(),
          sourceType: "finance_transaction" as const,
        },
      ],
    };
    const reimbursementDraft = await actions.prepareMaintenanceCandidateDraft(
      "reimbursement",
      reimbursementInput,
      ownerId,
    );
    expect(reimbursementDraft).toMatchObject({
      actionKind: "reimbursement",
      disposition: "prepared",
    });
    if (reimbursementDraft.disposition !== "prepared")
      throw new Error("Expected reimbursement question to prepare.");
    expect(reimbursementDraft.privatePayload.input).toMatchObject({
      candidate: reimbursementInput.candidate,
      operation: "answer_question",
    });
    expect(reimbursementDraft.fingerprint).toBe(
      financeCandidateActionFingerprint(
        reimbursementDraft.actionKind,
        reimbursementDraft.privatePayload.input,
      ),
    );

    // Exercise the evidence alternatives agents routinely encounter: a
    // previously displayed transaction that has changed, an unavailable
    // category, and an incomplete direct category edit. Each must stop at a
    // question rather than quietly applying a guess.
    const categorizationCase = cases.find((item) => item.actionKind === "categorization");
    const preparedDecision = (
      categorizationCase?.input as { decisions?: Array<Record<string, unknown>> } | undefined
    )?.decisions?.[0] as {
      categoryId: string;
      expectedTransactionUpdatedAt: string;
      transactionId: string;
    };
    if (!preparedDecision) throw new Error("Candidate categorization fixture was not created.");
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "categorization",
        {
          decisions: [
            {
              ...preparedDecision,
              confidence: 1,
              expectedTransactionUpdatedAt: "2020-01-01T00:00:00.000Z",
              learnMerchant: "suggest",
              rationale: "The displayed evidence is stale.",
            },
          ],
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "question", disposition: "question" });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "categorization",
        {
          decisions: [
            {
              ...preparedDecision,
              categoryId: crypto.randomUUID(),
              confidence: 1,
              learnMerchant: "suggest",
              rationale: "The category was removed.",
            },
          ],
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "question", disposition: "question" });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "transaction",
        { category: "Candidate category", id: transaction.id },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "question", disposition: "question" });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "transaction",
        {
          category: "Removed category",
          confidence: 1,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          id: transaction.id,
          rationale: "Use the shown transaction evidence.",
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "question", disposition: "question" });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "alert",
        {
          action: "dismiss",
          id: String(cases.find((item) => item.actionKind === "alert")?.input.id),
        },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "alert", disposition: "prepared" });

    await database.db.insert(financeBudgets).values({
      category: "Candidate simple",
      limit: 1_200,
      month: "2026-08",
      userId: ownerId,
    });
    await expect(
      actions.prepareMaintenanceCandidateDraft(
        "budget_plan",
        { category: "Candidate simple", limit: 12, month: "2026-08" },
        ownerId,
      ),
    ).resolves.toMatchObject({ actionKind: "budget_plan", disposition: "prepared" });
  });

  it.each([
    ["direct", "transaction"],
    ["direct", "categorization"],
    ["direct", "transaction_breakdown"],
    ["approval", "transaction_breakdown"],
    ["maintenance", "maintenance_turn"],
  ] as const)(
    "locks ledger topology before policy and posting rows during %s %s settlement",
    async (path, kind) => {
      const f = await createSettlementFixture({
        bypass: path !== "approval",
        label: `Ledger ordering ${path} ${kind}`,
      });
      const principal = await executionAgent(f.ownerId);
      const context = { principal, requestId: crypto.randomUUID() };
      let start: () => Promise<unknown>;
      if (path === "maintenance") {
        start = () =>
          f.actions.settleFinanceMaintenanceCandidate(
            f.candidate.id,
            f.candidate.revision,
            context,
          );
      } else if (kind === "categorization") {
        start = () => f.actions.performDirect(kind, f.categorization, context);
      } else {
        const action = (await seedActionCases(database, f.ownerId, crypto.randomUUID())).find(
          (item) => item.actionKind === kind,
        );
        if (!action) throw new Error(`Missing ${kind} fixture`);
        const submit = () => f.actions.performDirect(action.actionKind, action.input, context);
        if (path === "approval") {
          const queued = await submit();
          if (queued.status !== "pending_review") throw new Error("Missing pending review");
          start = () =>
            f.actions.approve(queued.review.id, {
              principal: user(f.ownerId),
              requestId: crypto.randomUUID(),
            });
        } else start = submit;
      }
      // A sync or manual split owns topology and is about to lock its target.
      // NOWAIT detects a reverse-order writer without relying on PostgreSQL's
      // deadlock victim choice or racing a sleep against the second connection.
      const blocker = await database.pool.connect();
      let result: Promise<unknown> | undefined;
      try {
        await blocker.query("BEGIN");
        await blocker.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
          `finance-reimbursement-topology:${f.ownerId}`,
        ]);
        result = start();
        await Promise.race([
          waitForAdvisoryLockWaiters(database.pool),
          result.then(() => {
            throw new Error("Writer completed without waiting for topology.");
          }),
        ]);
        await blocker.query(
          "select id from finance_accounts where user_id = $1 for update nowait",
          [f.ownerId],
        );
        await blocker.query(
          "select id from finance_transactions where user_id = $1 for update nowait",
          [f.ownerId],
        );
        await blocker.query(
          "select id from finance_agent_action_reviews where user_id = $1 for update nowait",
          [f.ownerId],
        );
        await blocker.query(
          "select user_id from execution_policy_settings where user_id = $1 for update nowait",
          [f.ownerId],
        );
        await blocker.query("COMMIT");
        await expect(result).resolves.toMatchObject({
          status: path === "maintenance" ? "committed" : "applied",
        });
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
        await result?.catch(() => undefined);
      }
    },
    30000,
  );

  it("queues one bounded maintenance review without semantic writes and retains all private fingerprints", async () => {
    // Removing the 100-row public projection cap or applying before human
    // approval makes this persistence-level regression fail.
    const fixture = await createSettlementFixture({
      bypass: false,
      itemCount: 101,
      label: "Bounded settlement review",
    });
    const context = { principal: agent(fixture.ownerId), requestId: "settlement-review-queue" };
    const first = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      context,
    );
    const second = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      context,
    );
    if (first.status !== "pending_review" || second.status !== "pending_review")
      throw new Error("Expected the candidate to reuse its one pending review.");
    expect(first).toMatchObject({ review: { actionKind: "maintenance_turn" } });
    expect(second).toMatchObject({ review: { id: first.review.id } });
    const items = await database.db
      .select()
      .from(financeMaintenanceCandidateItems)
      .where(eq(financeMaintenanceCandidateItems.candidateId, fixture.candidate.id));
    expect(items).toHaveLength(101);
    expect(new Set(items.map((item) => item.fingerprint))).toHaveLength(101);
    const reviews = await database.db
      .select()
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.maintenanceRunId, fixture.run.id));
    expect(reviews).toHaveLength(1);
    expect(reviews[0]?.safeChanges).toHaveLength(100);
    await expect(
      database.db
        .select({
          checkpoint: workspaceMaintenanceRuns.checkpoint,
          status: workspaceMaintenanceRuns.status,
        })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, fixture.run.id)),
    ).resolves.toEqual([
      expect.objectContaining({
        checkpoint: expect.objectContaining({ phase: "approval" }),
        status: "awaiting_approval",
      }),
    ]);
    expect(
      await database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(
          inArray(
            financeTransactions.id,
            fixture.transactions.map((item) => item.id),
          ),
        ),
    ).toEqual(Array.from({ length: 101 }, () => ({ categoryId: null })));
    await expect(
      fixture.actions.dismiss(first.review.id, {
        principal: user(fixture.ownerId),
        requestId: "settlement-review-dismiss",
      }),
    ).resolves.toMatchObject({ status: "dismissed" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "superseded" }]);
    await expect(
      database.db
        .select({
          lastSafeError: workspaceMaintenanceRuns.lastSafeError,
          status: workspaceMaintenanceRuns.status,
        })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, fixture.run.id)),
    ).resolves.toEqual([
      {
        lastSafeError: expect.objectContaining({
          code: "finance_maintenance_review_dismissed",
        }),
        status: "failed_terminal",
      },
    ]);
    await expect(
      database.db
        .insert(workspaceMaintenanceRuns)
        .values({
          domain: "finances",
          rulebookVersion: "test-v1",
          scope: { type: "all_outstanding" },
          userId: fixture.ownerId,
        })
        .returning({ id: workspaceMaintenanceRuns.id }),
    ).resolves.toHaveLength(1);
  });

  it("requires the whole maintenance manifest before a 101-change approval", async () => {
    // A duplicate item loop, review terminalization omission, or wrong-run
    // requeue makes one of these durable state assertions fail.
    const fixture = await createSettlementFixture({
      bypass: false,
      itemCount: 101,
      label: "Human settlement",
    });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "settlement-human-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a maintenance review.");

    expect(queued.review.changes).toHaveLength(100);
    expect(fixture.transactions).toHaveLength(101);
    const actor = user(fixture.ownerId);
    const page = await fixture.actions.readReviewManifest(queued.review.id, actor);
    expect(page).toMatchObject({ changeCount: 101, approvalProof: null });
    expect(page.changes).toHaveLength(100);
    if (!page.nextCursor) throw new Error("Missing continuation");
    await expect(
      fixture.actions.readReviewManifest(queued.review.id, user(crypto.randomUUID())),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      fixture.actions.readReviewManifest(queued.review.id, actor, page.nextCursor + "x"),
    ).rejects.toMatchObject({ code: "conflict" });
    for (const proof of [undefined, page.nextCursor]) {
      await expect(
        fixture.actions.approve(queued.review.id, {
          principal: actor,
          requestId: "no-preview",
          manifestProof: proof,
        }),
      ).rejects.toMatchObject({ code: "conflict" });
    }
    const end = await fixture.actions.readReviewManifest(queued.review.id, actor, page.nextCursor);
    expect(end.changes).toHaveLength(1);
    expect(end.nextCursor).toBeNull();
    if (!end.approvalProof) throw new Error("Missing proof");
    expect(JSON.stringify(end)).not.toContain("privatePayload");
    await expect(
      fixture.actions.approve(queued.review.id, {
        manifestProof: end.approvalProof,
        principal: user(fixture.ownerId),
        requestId: "audit-human-approve",
      }),
    ).resolves.toMatchObject({ result: { status: "committed" } });
    const applied = await database.db
      .select({ categoryId: financeTransactions.categoryId })
      .from(financeTransactions)
      .where(
        inArray(
          financeTransactions.id,
          fixture.transactions.map((t) => t.id),
        ),
      );
    expect(applied.filter((t) => t.categoryId !== null)).toHaveLength(101);
  }, 60000);
  it("commits a human-approved maintenance turn once and requeues the same run", async () => {
    // A duplicate item loop, review terminalization omission, or wrong-run
    // requeue makes one of these durable state assertions fail.
    const fixture = await createSettlementFixture({ bypass: false, label: "Human settlement" });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "settlement-human-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a maintenance review.");
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: agent(fixture.ownerId),
        requestId: "settlement-agent-denied",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      fixture.actions.dismiss(queued.review.id, {
        principal: agent(fixture.ownerId),
        requestId: "settlement-agent-dismiss-denied",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "settlement-human-approve",
      }),
    ).resolves.toMatchObject({
      result: { candidateId: fixture.candidate.id, status: "committed" },
    });
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "settlement-human-repeat",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    expect(
      await database.db.query.auditEvents.findMany({
        where: eq(auditEvents.entityId, queued.review.id),
      }),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "finance.action_review_approved",
          actorType: "user",
          actorId: fixture.ownerId,
          requestId: "settlement-human-approve",
        }),
      ]),
    );
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        fixture.candidate.revision,
        { principal: agent(fixture.ownerId), requestId: "settlement-repeat" },
      ),
    ).resolves.toMatchObject({ status: "committed" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "committed" }]);
    await expect(
      database.db
        .select({ disposition: financeMaintenanceCandidateItems.disposition })
        .from(financeMaintenanceCandidateItems)
        .where(eq(financeMaintenanceCandidateItems.candidateId, fixture.candidate.id)),
    ).resolves.toEqual([
      { disposition: "committed" },
      { disposition: "committed" },
      { disposition: "committed" },
    ]);
    await expect(
      database.db
        .select({
          checkpoint: workspaceMaintenanceRuns.checkpoint,
          status: workspaceMaintenanceRuns.status,
        })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, fixture.run.id)),
    ).resolves.toEqual([
      {
        checkpoint: { candidateId: fixture.candidate.id, phase: "health_refresh" },
        status: "queued",
      },
    ]);
  });

  it("refuses to approve an incomplete maintenance review and supersedes one whose run moved on", async () => {
    const fixture = await createSettlementFixture({ bypass: false, label: "Moved settlement" });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "moved-settlement-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a maintenance review.");
    const approve = (requestId: string) =>
      fixture.actions.approve(queued.review.id, { principal: user(fixture.ownerId), requestId });
    const [stored] = await database.db
      .select()
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    if (!stored) throw new Error("Expected the stored maintenance review.");
    const { candidateId: _candidateId, ...incomplete } = stored.privatePayload as Record<
      string,
      unknown
    >;
    await database.db
      .update(financeAgentActionReviews)
      .set({ privatePayload: incomplete })
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    await expect(approve("moved-settlement-incomplete")).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance review payload is incomplete.",
    });
    await database.db
      .update(financeAgentActionReviews)
      .set({ privatePayload: stored.privatePayload })
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ checkpoint: { phase: "prepare" } })
      .where(eq(workspaceMaintenanceRuns.id, fixture.run.id));
    await expect(approve("moved-settlement-approve")).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate requires rebuilding.",
    });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.not.toEqual([{ state: "committed" }]);
  });

  it("keeps a maintenance review pending when its dismissal lineage is incomplete or stale", async () => {
    const fixture = await createSettlementFixture({ bypass: false, label: "Dismissal lineage" });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "dismissal-lineage-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a maintenance review.");
    const [stored] = await database.db
      .select({ privatePayload: financeAgentActionReviews.privatePayload })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    if (!stored) throw new Error("Expected the maintenance review payload.");

    await database.db
      .update(financeAgentActionReviews)
      .set({ privatePayload: { candidateId: fixture.candidate.id } })
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    await expect(
      fixture.actions.dismiss(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "dismissal-lineage-incomplete",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await database.db
      .update(financeAgentActionReviews)
      .set({ privatePayload: stored.privatePayload })
      .where(eq(financeAgentActionReviews.id, queued.review.id));
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "failed_terminal" })
      .where(eq(workspaceMaintenanceRuns.id, fixture.run.id));
    await expect(
      fixture.actions.dismiss(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "dismissal-lineage-stale-run",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "awaiting_approval" }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("queues a budget maintenance candidate without bypass and preserves human approval under agent execution", async () => {
    const fixture = await createSettlementFixture({
      bypass: false,
      label: "Budget authority settlement",
    });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "budget-authority-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Budget changes require a review.");
    expect(
      await database.db.query.financeBudgets.findMany({
        where: eq(financeBudgets.userId, fixture.ownerId),
      }),
    ).toEqual([]);
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: await executionAgent(fixture.ownerId),
        requestId: "budget-authority-agent-approval",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "budget-authority-human-approval",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    const effect = await database.db.query.financeMutationRecords.findFirst({
      where: eq(
        financeMutationRecords.idempotencyKey,
        financeCandidateEffectKey(fixture.candidate.id, fixture.candidate.revision),
      ),
    });
    if (!effect) throw new Error("Missing canonical candidate effect receipt.");
    const audits = await database.db.query.auditEvents.findMany({
      where: eq(auditEvents.requestId, `finance-candidate-effect:${effect.id}`),
    });
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "finance.budget_plan_set",
          actorType: "agent",
          after: expect.objectContaining({
            approvedByActorType: "user",
            approvedByActorId: fixture.ownerId,
            reviewId: queued.review.id,
          }),
        }),
      ]),
    );
  });

  it("commits complete budget maintenance under bypass with honest agent approval provenance", async () => {
    const fixture = await createSettlementFixture({
      bypass: true,
      label: "Bypassed budget maintenance",
    });
    const principal = await executionAgent(fixture.ownerId);
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        fixture.candidate.revision,
        { principal, requestId: "bypass-budget-maintenance" },
      ),
    ).resolves.toMatchObject({ status: "committed" });
    const budgets = await database.db
      .select()
      .from(financeBudgets)
      .where(eq(financeBudgets.userId, fixture.ownerId));
    expect(budgets.length).toBeGreaterThan(0);
    const audits = await database.db.query.auditEvents.findMany({
      where: eq(auditEvents.userId, fixture.ownerId),
    });
    expect(audits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "finance.budget_plan_set",
          actorType: "agent",
          after: expect.objectContaining({
            approvalSource: "agent_self_approval",
            approvedByActorId: principal.actorId,
            approvedByActorType: "agent",
          }),
        }),
      ]),
    );
  });

  it("blocks unresolved candidate questions without changing canonical Finance records", async () => {
    const fixture = await createSettlementFixture({
      bypass: true,
      includeQuestion: true,
      label: "Settlement question",
    });
    const [transaction] = fixture.transactions;
    if (!transaction) throw new Error("Settlement fixture has no transaction.");
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        fixture.candidate.revision,
        {
          principal: agent(fixture.ownerId),
          requestId: "settlement-question",
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "challenged" }]);
    await expect(
      database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ categoryId: null }]);
  });

  it("supersedes a drifted candidate and requeues its same run before any approval write", async () => {
    // Revalidating and applying one item at a time would leave preceding
    // writes behind when a later source revision drifts.
    const fixture = await createSettlementFixture({ bypass: false, label: "Settlement drift" });
    const [transaction] = fixture.transactions;
    if (!transaction) throw new Error("Settlement fixture has no transaction.");
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "settlement-drift-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a maintenance review.");
    await database.db
      .update(financeTransactions)
      .set({ notes: "Changed after challenge", updatedAt: new Date("2026-08-17T12:01:00.000Z") })
      .where(eq(financeTransactions.id, transaction.id));
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "settlement-drift-approval",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "superseded" }]);
    await expect(
      database.db
        .select({
          checkpoint: workspaceMaintenanceRuns.checkpoint,
          status: workspaceMaintenanceRuns.status,
        })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, fixture.run.id)),
    ).resolves.toEqual([
      {
        checkpoint: {
          candidateId: fixture.candidate.id,
          phase: "prepare",
          reason: "candidate_drift",
        },
        status: "queued",
      },
    ]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    await expect(
      database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ categoryId: null }]);
    await expect(
      database.db
        .select({ id: financeProfiles.id })
        .from(financeProfiles)
        .where(eq(financeProfiles.userId, fixture.ownerId)),
    ).resolves.toEqual([]);
  });

  it("supersedes maintenance approval when a bound category budget changed", async () => {
    const fixture = await createSettlementFixture({
      bypass: false,
      categoryBudget: true,
      label: "Stale category maintenance",
    });
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "category-maintenance-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected maintenance review.");
    await database.db
      .update(financeBudgets)
      .set({ limit: 150, updatedAt: new Date(now.getTime() + 1000) })
      .where(eq(financeBudgets.userId, fixture.ownerId));
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "category-maintenance-approve",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "superseded" }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    await expect(
      database.db
        .select({ limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(eq(financeBudgets.userId, fixture.ownerId)),
    ).resolves.toEqual([{ limit: 150 }]);
  });

  it("rolls back every candidate item when a later audit write fails and retries safely", async () => {
    const fixture = await createSettlementFixture({ bypass: false, label: "Settlement rollback" });
    const [transaction] = fixture.transactions;
    if (!transaction) throw new Error("Settlement fixture has no transaction.");
    const queued = await fixture.actions.settleFinanceMaintenanceCandidate(
      fixture.candidate.id,
      fixture.candidate.revision,
      { principal: agent(fixture.ownerId), requestId: "rollback-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected budget approval review.");
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_second_settlement_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.user_id = '${fixture.ownerId}'::uuid AND NEW.request_id LIKE 'finance-candidate-effect:%' AND EXISTS (
          SELECT 1 FROM audit_events WHERE request_id = NEW.request_id
        ) THEN
          RAISE EXCEPTION 'forced later settlement audit failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_second_settlement_audit
      BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION fail_second_settlement_audit();
    `);
    try {
      await expect(
        fixture.actions.approve(queued.review.id, {
          principal: user(fixture.ownerId),
          requestId: "settlement-rollback",
        }),
      ).rejects.toThrow(/Failed query: insert into "audit_events"/);
    } finally {
      await database.pool.query("DROP TRIGGER fail_second_settlement_audit ON audit_events");
      await database.pool.query("DROP FUNCTION fail_second_settlement_audit()");
    }
    await expect(
      database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ categoryId: null }]);
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id)),
    ).resolves.toEqual([{ state: "awaiting_approval" }]);
    await expect(
      fixture.actions.approve(queued.review.id, {
        principal: user(fixture.ownerId),
        requestId: "settlement-retry",
      }),
    ).resolves.toMatchObject({ status: "applied" });
  });

  it("queues prepared agent work when durable bypass is disabled, then applies the same action after it is enabled", async () => {
    // A regression that applies before queueing would make the first assertion fail.
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const updateProfile = vi.fn(async () => ({ id: "profile-1", updatedAt: now.toISOString() }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "action-queue" };
    const input = { effectiveDate: "2026-08-17", employer: "nohmi", payFrequency: "monthly" };

    await expect(service.performDirect("profile", input, context)).resolves.toMatchObject({
      status: "pending_review",
      review: { actionKind: "profile", status: "pending" },
    });
    expect(updateProfile).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.userId, userId)),
    ).resolves.toEqual([{ status: "pending" }]);

    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    await expect(service.performDirect("profile", input, context)).resolves.toMatchObject({
      result: { id: "profile-1" },
      status: "applied",
    });
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("prepares reimbursement evidence before bypass and keeps its semantic write in the action transaction", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Reimbursement",
        name: "checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Test",
        name: "Reimbursement dining",
        slug: `reimbursement-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Reimbursement action fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 22_000,
        direction: "expense",
        merchant: "Dinner",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Reimbursement expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 22_000,
        categoryId: category.id,
        rationale: "split",
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Reimbursement allocation fixture failed.");
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const input = {
      allocationId: allocation.id,
      dueDate: "2026-08-20",
      evidence: {
        sourceRefs: [
          {
            accountId: null,
            provider: "local",
            remoteId: "receipt",
            revision: null,
            sourceType: "local",
          },
        ],
        summary: "Receipt attached",
      },
      expectedAmount: 220,
      operation: "create",
      payer: "Alex",
      rationale: "Alex agreed to repay this share",
    } as const;
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const queued = await actions.performDirect("reimbursement", input, {
      principal: agent(userId),
      requestId: "reimbursement-queue",
    });
    if (queued.status !== "pending_review") throw new Error("Expected reimbursement review.");
    await expect(
      database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toHaveLength(0);
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_reimbursement_review_terminalization() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'applied' THEN RAISE EXCEPTION 'forced reimbursement terminalization failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_reimbursement_review_terminalization
      BEFORE UPDATE ON finance_agent_action_reviews
      FOR EACH ROW EXECUTE FUNCTION fail_reimbursement_review_terminalization();
    `);
    try {
      await expect(
        actions.approve(queued.review.id, {
          principal: user(userId),
          requestId: "reimbursement-fail",
        }),
      ).rejects.toThrow(/finance_agent_action_reviews/);
    } finally {
      await database.pool.query(
        "DROP TRIGGER fail_reimbursement_review_terminalization ON finance_agent_action_reviews",
      );
      await database.pool.query("DROP FUNCTION fail_reimbursement_review_terminalization()");
    }
    await expect(
      database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toHaveLength(0);
    await expect(
      actions.approve(queued.review.id, {
        principal: user(userId),
        requestId: "reimbursement-approve",
      }),
    ).resolves.toMatchObject({ result: { status: "expected" }, status: "applied" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const appliedReimbursement = await actions.performDirect("reimbursement", input, {
      principal: agent(userId),
      requestId: "reimbursement-apply",
    });
    expect(appliedReimbursement).toMatchObject({
      result: { status: "expected" },
      status: "applied",
    });
    await expect(
      actions.performDirect("reimbursement", input, {
        principal: agent(userId),
        requestId: "reimbursement-replay",
      }),
    ).resolves.toMatchObject({ result: { status: "expected" }, status: "applied" });
    await expect(
      database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toHaveLength(1);
    await expect(
      actions.performDirect(
        "reimbursement",
        { ...input, evidence: {} },
        { principal: agent(userId), requestId: "reimbursement-missing" },
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
  });

  it("returns a question before consulting bypass when a categorization lacks evidence", async () => {
    // A regression that uses bypass as permission to invent a category would apply this action.
    const getAutomationSettings = vi.fn();
    const service = createFinanceActionService({
      db: database.db,
      finances: { getAutomationSettings } as never,
      now: () => now,
    });

    await expect(
      service.performDirect(
        "categorization",
        { decisions: [] },
        {
          principal: agent(userId),
          requestId: "missing-evidence",
        },
      ),
    ).resolves.toMatchObject({
      question: { actionKind: "categorization" },
      status: "needs_input",
    });
    expect(getAutomationSettings).not.toHaveBeenCalled();
  });

  it("locks a pending review so repeated human approval applies its prepared action once", async () => {
    // A regression that replays an applied review would call updateProfile twice.
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const updateProfile = vi.fn(async () => ({ id: "profile-approved" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    const input = {
      effectiveDate: "2026-08-18",
      employer: "nohmi",
      payFrequency: "monthly",
    };
    const queued = await service.performDirect("profile", input, {
      principal: agent(userId),
      requestId: "approval-queue",
    });
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    const approvalContext = { principal: user(userId), requestId: "approval" };

    await expect(service.approve(queued.review.id, approvalContext)).resolves.toMatchObject({
      result: { id: "profile-approved" },
      status: "applied",
    });
    await expect(service.approve(queued.review.id, approvalContext)).resolves.toMatchObject({
      result: { id: "profile-approved" },
      status: "applied",
    });
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("audits human approval once without attributing bypass application to the approver", async () => {
    const updateProfile = vi.fn(async () => ({ id: "approved-profile" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    await expect(
      service.performDirect(
        "profile",
        { effectiveDate: "2026-12-10", employer: "Bypass profile" },
        { principal: agent(userId), requestId: "approval-audit-bypass" },
      ),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, "approval-audit-bypass")),
    ).resolves.toEqual([]);

    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const queued = await service.performDirect(
      "profile",
      { effectiveDate: "2026-12-11", employer: "Approved profile" },
      { principal: agent(userId), requestId: "approval-audit-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "approval-audit-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({
          action: auditEvents.action,
          after: auditEvents.after,
          actorId: auditEvents.actorId,
          actorType: auditEvents.actorType,
          requestId: auditEvents.requestId,
        })
        .from(auditEvents)
        .where(eq(auditEvents.entityId, queued.review.id)),
    ).resolves.toContainEqual({
      action: "finance.action_review_approved",
      after: {
        actionKind: "profile",
        fingerprint: queued.review.fingerprint,
        reviewId: queued.review.id,
      },
      actorId: userId,
      actorType: "user",
      requestId: "approval-audit-approve",
    });
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "approval-audit-replay",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.entityId, queued.review.id)),
    ).resolves.toHaveLength(1);

    const rollback = await service.performDirect(
      "profile",
      { effectiveDate: "2026-12-12", employer: "Rollback profile" },
      { principal: agent(userId), requestId: "approval-audit-rollback-queue" },
    );
    if (rollback.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_finance_action_approval_audit() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'applied' THEN RAISE EXCEPTION 'forced action approval failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_finance_action_approval_audit
      BEFORE UPDATE ON finance_agent_action_reviews
      FOR EACH ROW EXECUTE FUNCTION fail_finance_action_approval_audit();
    `);
    try {
      await expect(
        service.approve(rollback.review.id, {
          principal: user(userId),
          requestId: "approval-audit-rollback-approve",
        }),
      ).rejects.toThrow(/finance_agent_action_reviews/);
    } finally {
      await database.pool.query(
        "DROP TRIGGER fail_finance_action_approval_audit ON finance_agent_action_reviews",
      );
      await database.pool.query("DROP FUNCTION fail_finance_action_approval_audit()");
    }
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.entityId, rollback.review.id)),
    ).resolves.toEqual([]);
  });

  it("holds the bypass settings lock until a bypassed agent action is applied", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    let writerStarted!: () => void;
    let releaseWriter!: () => void;
    const started = new Promise<void>((resolve) => {
      writerStarted = resolve;
    });
    const release = new Promise<void>((resolve) => {
      releaseWriter = resolve;
    });
    const updateProfile = vi.fn(async () => {
      writerStarted();
      await release;
      return { id: "profile-locked" };
    });
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });

    const applying = service.performDirect(
      "profile",
      { effectiveDate: "2026-08-18", employer: "nohmi", payFrequency: "monthly" },
      { principal: agent(userId), requestId: "bypass-lock" },
    );
    await started;
    const disabling = database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const disabledBeforeApply = await Promise.race([
      disabling.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
    ]);
    expect(disabledBeforeApply).toBe(false);

    releaseWriter();
    await expect(applying).resolves.toMatchObject({
      result: { id: "profile-locked" },
      status: "applied",
    });
    await disabling;
    expect(updateProfile).toHaveBeenCalledOnce();
  });

  it("rolls back a writer and retains the pending review when an approval writer fails", async () => {
    // Without the approval transaction being passed to the writer, this fails
    // with a missing executor before the injected failure and cannot prove the
    // writer/review rollback boundary.
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const updateProfile = vi.fn(async (_input, _context, executor) => {
      await executor.insert(financeProfiles).values({
        effectiveDate: "2026-08-19",
        employer: "Rolled back",
        payFrequency: "monthly",
        userId,
      });
      throw new Error("forced profile failure");
    });
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    const queued = await service.performDirect(
      "profile",
      { effectiveDate: "2026-08-19", employer: "nohmi", payFrequency: "monthly" },
      { principal: agent(userId), requestId: "rollback-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");

    await expect(
      service.approve(queued.review.id, { principal: user(userId), requestId: "rollback" }),
    ).rejects.toThrow("forced profile failure");
    await expect(
      database.db
        .select({ employer: financeProfiles.employer })
        .from(financeProfiles)
        .where(eq(financeProfiles.effectiveDate, "2026-08-19")),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("rolls back a real transaction update when terminal review persistence fails", async () => {
    // A root-db writer would commit this update before the outer review status
    // trigger fails. The action writer must share the approval transaction.
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Action test bank",
        name: "Action checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Action test account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 1250,
        direction: "expense",
        merchant: "Atomic test merchant",
        notes: "before approval",
        transactionDate: "2026-08-20",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Action test transaction was not created.");
    const finances = createFinanceService({ db: database.db, now: () => now });
    const service = createFinanceActionService({ db: database.db, finances, now: () => now });
    const queued = await service.performDirect(
      "transaction",
      { id: transaction.id, notes: "must roll back" },
      { principal: agent(userId), requestId: "terminal-rollback-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_finance_action_terminalization() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'applied' THEN RAISE EXCEPTION 'forced terminal failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_finance_action_terminalization
      BEFORE UPDATE ON finance_agent_action_reviews
      FOR EACH ROW EXECUTE FUNCTION fail_finance_action_terminalization();
    `);

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "terminal-rollback",
      }),
    ).rejects.toThrow(/finance_agent_action_reviews/);
    await database.pool.query(
      "DROP TRIGGER fail_finance_action_terminalization ON finance_agent_action_reviews",
    );
    await database.pool.query("DROP FUNCTION fail_finance_action_terminalization()");
    await expect(
      database.db
        .select({ notes: financeTransactions.notes })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ notes: "before approval" }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("rolls back a real profile update when terminal review persistence fails", async () => {
    const finances = createFinanceService({ db: database.db, now: () => now });
    const service = createFinanceActionService({ db: database.db, finances, now: () => now });
    const queued = await service.performDirect(
      "profile",
      {
        effectiveDate: "2026-08-21",
        employer: "Atomic profile",
        employmentType: null,
        expectedNetPay: null,
        grossAnnualIncome: null,
        nextPayday: null,
        payAccountId: null,
        payFrequency: "monthly",
        role: null,
      },
      { principal: agent(userId), requestId: "profile-terminal-rollback-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_finance_profile_terminalization() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'applied' THEN RAISE EXCEPTION 'forced profile terminal failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_finance_profile_terminalization
      BEFORE UPDATE ON finance_agent_action_reviews
      FOR EACH ROW EXECUTE FUNCTION fail_finance_profile_terminalization();
    `);

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "profile-terminal-rollback",
      }),
    ).rejects.toThrow(/finance_agent_action_reviews/);
    await database.pool.query(
      "DROP TRIGGER fail_finance_profile_terminalization ON finance_agent_action_reviews",
    );
    await database.pool.query("DROP FUNCTION fail_finance_profile_terminalization()");
    await expect(
      database.db
        .select({ employer: financeProfiles.employer })
        .from(financeProfiles)
        .where(eq(financeProfiles.effectiveDate, "2026-08-21")),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("audits approved refreshes redactively and rolls the audit back when review terminalization fails", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const queued = await service.performDirect(
      "alert",
      { operation: "refresh" },
      { principal: agent(userId), requestId: "refresh-audit-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending refresh review.");

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "refresh-audit-approve",
      }),
    ).resolves.toMatchObject({ result: { refreshed: true }, status: "applied" });
    const refreshAuditEvents = await database.db
      .select({
        action: auditEvents.action,
        actorId: auditEvents.actorId,
        actorType: auditEvents.actorType,
        after: auditEvents.after,
        before: auditEvents.before,
        entityId: auditEvents.entityId,
        entityType: auditEvents.entityType,
        requestId: auditEvents.requestId,
      })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "refresh-audit-approve"));
    expect(refreshAuditEvents).toHaveLength(2);
    expect(refreshAuditEvents).toEqual(
      expect.arrayContaining([
        {
          action: "finance.insights_refreshed",
          actorId: userId,
          actorType: "user",
          after: { refreshed: true },
          before: null,
          entityId: userId,
          entityType: "finance_alert",
          requestId: "refresh-audit-approve",
        },
        {
          action: "finance.action_review_approved",
          actorId: userId,
          actorType: "user",
          after: {
            actionKind: "alert",
            fingerprint: queued.review.fingerprint,
            reviewId: queued.review.id,
          },
          before: null,
          entityId: queued.review.id,
          entityType: "finance_agent_action_review",
          requestId: "refresh-audit-approve",
        },
      ]),
    );

    const queuedForRollback = await service.performDirect(
      "alert",
      { operation: "refresh" },
      { principal: agent(userId), requestId: "refresh-terminal-rollback-queue" },
    );
    if (queuedForRollback.status !== "pending_review")
      throw new Error("Expected a pending refresh review.");
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_finance_refresh_terminalization() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'applied' THEN RAISE EXCEPTION 'forced refresh terminal failure'; END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_finance_refresh_terminalization
      BEFORE UPDATE ON finance_agent_action_reviews
      FOR EACH ROW EXECUTE FUNCTION fail_finance_refresh_terminalization();
    `);
    try {
      await expect(
        service.approve(queuedForRollback.review.id, {
          principal: user(userId),
          requestId: "refresh-terminal-rollback-approve",
        }),
      ).rejects.toThrow(/finance_agent_action_reviews/);
    } finally {
      await database.pool.query(
        "DROP TRIGGER fail_finance_refresh_terminalization ON finance_agent_action_reviews",
      );
      await database.pool.query("DROP FUNCTION fail_finance_refresh_terminalization()");
    }
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, "refresh-terminal-rollback-approve")),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queuedForRollback.review.id)),
    ).resolves.toEqual([{ status: "pending" }]);
  });

  it("supersedes a stale prepared transaction instead of applying it on approval", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Stale test bank",
        name: "Stale checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Stale test account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 2_500,
        direction: "expense",
        merchant: "Stale merchant",
        notes: "before",
        transactionDate: "2026-08-22",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Stale test transaction was not created.");
    const updateTransaction = vi.fn(async () => ({ id: transaction.id }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateTransaction } as never,
      now: () => now,
    });
    const queued = await service.performDirect(
      "transaction",
      { id: transaction.id, notes: "prepared edit" },
      { principal: agent(userId), requestId: "stale-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await database.db
      .update(financeTransactions)
      .set({ notes: "changed elsewhere", updatedAt: new Date("2026-08-17T12:01:00.000Z") })
      .where(eq(financeTransactions.id, transaction.id));

    await expect(
      service.approve(queued.review.id, { principal: user(userId), requestId: "stale-approve" }),
    ).resolves.toMatchObject({ status: "needs_input" });
    expect(updateTransaction).not.toHaveBeenCalled();
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
  });

  it("holds prepared target locks so a concurrent human edit cannot be overwritten by approval", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Approval lock bank",
        name: "Approval lock checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Approval-lock account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 500,
        direction: "expense",
        merchant: "Approval lock merchant",
        notes: "before",
        transactionDate: "2026-08-23",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Approval-lock transaction was not created.");

    let startWriter!: () => void;
    const writerStarted = new Promise<void>((resolve) => {
      startWriter = resolve;
    });
    let releaseWriter!: () => void;
    const writerReleased = new Promise<void>((resolve) => {
      releaseWriter = resolve;
    });
    const updateTransaction = vi.fn(async (_id, _input, _context, executor) => {
      startWriter();
      await writerReleased;
      await executor
        .update(financeTransactions)
        .set({ notes: "approved change" })
        .where(eq(financeTransactions.id, transaction.id));
      return { id: transaction.id };
    });
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateTransaction } as never,
      now: () => now,
    });
    const queued = await service.performDirect(
      "transaction",
      { id: transaction.id, notes: "approved change" },
      { principal: agent(userId), requestId: "approval-lock-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");

    const approval = service.approve(queued.review.id, {
      principal: user(userId),
      requestId: "approval-lock",
    });
    await writerStarted;
    const humanEdit = database.db
      .update(financeTransactions)
      .set({ notes: "human edit" })
      .where(eq(financeTransactions.id, transaction.id));
    const humanEditFinishedDuringApproval = await Promise.race([
      humanEdit.then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 100)),
    ]);
    expect(humanEditFinishedDuringApproval).toBe(false);

    releaseWriter();
    await approval;
    await humanEdit;
    await expect(
      database.db
        .select({ notes: financeTransactions.notes })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ notes: "human edit" }]);
  });

  it("orders account locks before pending transaction approval locks during account deletion", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Delete lock-order bank",
        name: "Delete lock-order checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Delete lock-order account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 500,
        direction: "expense",
        merchant: "Delete lock-order merchant",
        notes: "before",
        transactionDate: "2026-08-24",
        userId,
      })
      .returning();
    const [profile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "finances",
        instructions: [],
        objective: "Keep account deletion ordered.",
        preferences: {},
        sourceContexts: [],
        summary: "A test-only deletion lock barrier.",
        userId,
      })
      .returning();
    if (!transaction || !profile) throw new Error("Delete lock-order fixtures were not created.");

    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const queued = await actions.performDirect(
      "transaction",
      { id: transaction.id, notes: "approved change" },
      { principal: agent(userId), requestId: "delete-lock-order-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");

    const profileBlocker = await database.pool.connect();
    try {
      await profileBlocker.query("BEGIN");
      await profileBlocker.query("SET LOCAL statement_timeout = '5s'");
      await profileBlocker.query("SELECT id FROM domain_profiles WHERE id = $1 FOR UPDATE", [
        profile.id,
      ]);
      const deletion = finances.deleteAccount(account.id, {
        principal: user(userId),
        requestId: "delete-lock-order-delete",
      });
      await waitForLockWaiter(database.pool, "domain_profiles");
      const approval = actions.approve(queued.review.id, {
        principal: user(userId),
        requestId: "delete-lock-order-approve",
      });
      // Deletion holds topology while blocked on the profile. Approval must
      // wait on that earlier lock and leave its review available to deletion.
      await waitForAdvisoryLockWaiters(database.pool);
      await profileBlocker.query(
        "SELECT id FROM finance_agent_action_reviews WHERE id = $1 FOR UPDATE NOWAIT",
        [queued.review.id],
      );

      await profileBlocker.query("COMMIT");
      const outcomes = await Promise.race([
        Promise.allSettled([deletion, approval]),
        new Promise<"timed_out">((resolvePromise) =>
          setTimeout(() => resolvePromise("timed_out"), 5_000),
        ),
      ]);
      expect(outcomes).not.toBe("timed_out");
      if (outcomes === "timed_out")
        throw new Error("Account deletion and approval did not finish.");
      expect(outcomes).toEqual([
        expect.objectContaining({ status: "fulfilled" }),
        expect.objectContaining({ status: "fulfilled" }),
      ]);
      await expect(
        database.db
          .select({ id: financeAccounts.id })
          .from(financeAccounts)
          .where(eq(financeAccounts.id, account.id)),
      ).resolves.toEqual([]);
      await expect(
        database.db
          .select({ id: financeTransactions.id })
          .from(financeTransactions)
          .where(eq(financeTransactions.id, transaction.id)),
      ).resolves.toEqual([]);
    } finally {
      await profileBlocker.query("ROLLBACK").catch(() => undefined);
      profileBlocker.release();
    }
  });

  it("describes the public answer fields for every supported action family", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: {} as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "action-question-descriptors" };
    const cases = [
      ["profile", { effectiveDate: 42 }, "effectiveDate"],
      ["budget_plan", {}, "category"],
      ["categorization", {}, "decisions"],
      ["merchant", {}, "displayName"],
      ["recurring_obligation", {}, "id"],
      ["alert", {}, "action"],
      ["transaction", {}, "id"],
      ["transaction_breakdown", {}, "id"],
      ["income_stream", {}, "id"],
    ] as const;

    for (const [actionKind, input, expectedField] of cases) {
      const outcome = await service.performDirect(actionKind, input, context);
      if (outcome.status !== "needs_input") throw new Error("Expected a Finance question.");
      expect(outcome.question.actionKind).toBe(actionKind);
      expect(outcome.question.expectedAnswer).toContainEqual(
        expect.objectContaining({ name: expectedField, required: true }),
      );
      expect(outcome.question).not.toHaveProperty("privatePayload");
    }
  });

  it.each([
    { actorType: "user", bypass: false, suppliedRevision: true },
    { actorType: "agent", bypass: false, suppliedRevision: true },
    { actorType: "agent", bypass: true, suppliedRevision: true },
    { actorType: "user", bypass: false, suppliedRevision: false },
    { actorType: "agent", bypass: false, suppliedRevision: false },
    { actorType: "agent", bypass: true, suppliedRevision: false },
  ] as const)(
    "conflicts on a budget changed during direct revalidation ($actorType, bypass=$bypass, revision=$suppliedRevision)",
    async ({ actorType, bypass, suppliedRevision }) => {
      const [owner] = await database.db
        .insert(users)
        .values({
          email: `budget-race-${crypto.randomUUID()}@example.com`,
          displayName: "Budget race",
          passwordHash: "unused",
          planningTimezone: "UTC",
        })
        .returning();
      if (!owner) throw new Error("Owner fixture missing.");
      await database.db.insert(executionPolicySettings).values({
        userId: owner.id,
        reviewBypassEnabled: bypass,
      });
      const [budget] = await database.db
        .insert(financeBudgets)
        .values({
          userId: owner.id,
          category: "Groceries",
          month: "2026-08",
          limit: 100,
          updatedAt: now,
        })
        .returning();
      if (!budget) throw new Error("Budget fixture missing.");
      const finances = createFinanceService({ db: database.db, now: () => now });
      const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
      const blocker = await database.pool.connect();
      try {
        await blocker.query("BEGIN");
        await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
          `finance-budget-plan:${owner.id}:${budget.month}`,
        ]);
        const outcome = actions
          .performDirect(
            "budget_plan",
            {
              category: budget.category,
              month: budget.month,
              limit: 125,
              ...(suppliedRevision
                ? {
                    budgetId: budget.id,
                    expectedBudgetUpdatedAt: budget.updatedAt.toISOString(),
                  }
                : {}),
            },
            {
              principal: actorType === "user" ? user(owner.id) : agent(owner.id),
              requestId: `budget-race-${crypto.randomUUID()}`,
            },
          )
          .then(
            (value) => ({ status: "resolved" as const, value }),
            (error: unknown) => ({ status: "rejected" as const, error }),
          );
        // Initial preparation is complete; revalidation is blocked on the month lock.
        await waitForLockWaiter(database.pool, "pg_advisory_xact_lock");
        await database.db
          .update(financeBudgets)
          .set({
            limit: 150,
            updatedAt: new Date(now.getTime() + 1000),
          })
          .where(eq(financeBudgets.id, budget.id));
        await blocker.query("COMMIT");
        await expect(outcome).resolves.toMatchObject({
          status: "rejected",
          error: { code: "conflict" },
        });
        await expect(
          database.db
            .select({ limit: financeBudgets.limit })
            .from(financeBudgets)
            .where(eq(financeBudgets.id, budget.id)),
        ).resolves.toEqual([{ limit: 150 }]);
        await expect(
          database.db
            .select({ id: financeAgentActionReviews.id })
            .from(financeAgentActionReviews)
            .where(eq(financeAgentActionReviews.userId, owner.id)),
        ).resolves.toEqual([]);
        await expect(
          database.db
            .select({ id: financeMutationRecords.id })
            .from(financeMutationRecords)
            .where(eq(financeMutationRecords.userId, owner.id)),
        ).resolves.toEqual([]);
      } finally {
        await blocker.query("ROLLBACK").catch(() => undefined);
        blocker.release();
      }
    },
  );

  it("supersedes a stale category-budget review while direct stale edits still conflict", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        email: `stale-budget-${crypto.randomUUID()}@example.com`,
        displayName: "Stale budget review",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Owner fixture missing.");
    const userId = owner.id;
    await database.db
      .insert(executionPolicySettings)
      .values({ userId, reviewBypassEnabled: false })
      .onConflictDoUpdate({
        target: executionPolicySettings.userId,
        set: { reviewBypassEnabled: false },
      });
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const [budget] = await database.db
      .insert(financeBudgets)
      .values({
        userId,
        category: `Stale category ${crypto.randomUUID()}`,
        month: "2026-08",
        limit: 100,
        updatedAt: now,
      })
      .returning();
    if (!budget) throw new Error("Budget fixture missing.");
    const input = {
      budgetId: budget.id,
      expectedBudgetUpdatedAt: budget.updatedAt.toISOString(),
      category: budget.category,
      month: budget.month,
      limit: 125,
    };
    const queued = await actions.performDirect("budget_plan", input, {
      principal: agent(userId),
      requestId: "category-budget-queue",
    });
    if (queued.status !== "pending_review") throw new Error("Expected queued category budget.");
    await database.db
      .update(financeBudgets)
      .set({ limit: 150, updatedAt: new Date(now.getTime() + 1000) })
      .where(eq(financeBudgets.id, budget.id));
    await expect(
      actions.performDirect("budget_plan", input, {
        principal: user(userId),
        requestId: "category-budget-direct-stale",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      actions.approve(queued.review.id, {
        principal: user(userId),
        requestId: "category-budget-stale-review",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    await expect(
      database.db
        .select({ limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(eq(financeBudgets.id, budget.id)),
    ).resolves.toEqual([{ limit: 150 }]);
  });

  it("lets bypass execution agents approve legacy plans and rejects stale or foreign reviews", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false },
        target: executionPolicySettings.userId,
      });
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const budgetCase = (
      await seedActionCases(database, userId, `Authority ${crypto.randomUUID()}`)
    ).find((item) => item.actionKind === "budget_plan");
    if (!budgetCase) throw new Error("Missing budget fixture.");
    const queued = await actions.performDirect("budget_plan", budgetCase.input, {
      principal: agent(userId),
      requestId: "exact-budget-queue",
    });
    if (queued.status !== "pending_review") throw new Error("Budget must queue despite bypass.");
    const executingAgent = await executionAgent(userId);
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true })
      .where(eq(executionPolicySettings.userId, userId));
    await expect(
      actions.approve(queued.review.id, {
        principal: executingAgent,
        requestId: "exact-budget-agent",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      actions.approve(queued.review.id, {
        principal: user(crypto.randomUUID()),
        requestId: "exact-budget-foreign",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      actions.approve(queued.review.id, {
        principal: user(userId),
        requestId: "exact-budget-human",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      actions.approve(queued.review.id, {
        principal: executingAgent,
        requestId: "exact-budget-agent-replay",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, userId));
    const next = await actions.performDirect(
      "budget_plan",
      { ...budgetCase.input, rationale: "New exact review" },
      { principal: agent(userId), requestId: "exact-budget-next" },
    );
    if (next.status !== "pending_review") throw new Error("Expected next review.");
    await database.db
      .update(financeBudgets)
      .set({ limit: 99999, updatedAt: new Date(now.getTime() + 1000) })
      .where(eq(financeBudgets.userId, userId));
    await expect(
      actions.approve(next.review.id, { principal: user(userId), requestId: "exact-budget-stale" }),
    ).resolves.toMatchObject({ status: "needs_input" });
    expect(
      await database.db.query.auditEvents.findMany({
        where: eq(auditEvents.requestId, "exact-budget-stale"),
      }),
    ).toEqual([]);
  });

  it("keeps newer human plans intact after delayed proposals, stale approvals, and approval replay", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, userId));
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const budgetCase = (
      await seedActionCases(database, userId, `Human replay ${crypto.randomUUID()}`)
    ).find((item) => item.actionKind === "budget_plan");
    if (!budgetCase) throw new Error("Missing budget fixture.");
    const context = { principal: user(userId), requestId: "human-plan" };
    const submit = (input: Record<string, unknown>) =>
      actions.performDirect("budget_plan", input, context);
    const first = await submit(budgetCase.input);
    if (first.status !== "pending_review") throw new Error("Human plan must queue.");
    await expect(actions.approve(first.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    const delayed = await submit({ ...budgetCase.input, rationale: "Delayed A" });
    const next = await submit({
      ...budgetCase.input,
      allocations: (budgetCase.input.allocations as { categoryId: string; limit: number }[]).map(
        (allocation) => ({ ...allocation, limit: 20 }),
      ),
      rationale: "Newer B",
    });
    if (delayed.status !== "pending_review" || next.status !== "pending_review")
      throw new Error("Expected human reviews.");
    await expect(actions.approve(next.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    const snapshot = async () => ({
      budgets: await database.db
        .select()
        .from(financeBudgets)
        .where(eq(financeBudgets.userId, userId)),
      plans: await database.db
        .select()
        .from(financeBudgetPlans)
        .where(eq(financeBudgetPlans.userId, userId)),
    });
    const newer = await snapshot();
    const writes = await database.db.$count(
      auditEvents,
      and(eq(auditEvents.userId, userId), eq(auditEvents.action, "finance.budget_plan_set")),
    );
    await expect(actions.approve(delayed.review.id, context)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(actions.approve(first.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    await expect(submit(budgetCase.input)).resolves.toMatchObject({ status: "pending_review" });
    await expect(finances.setBudgetPlan(budgetCase.input as never, context)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await snapshot()).toEqual(newer);
    expect(
      await database.db.$count(
        auditEvents,
        and(eq(auditEvents.userId, userId), eq(auditEvents.action, "finance.budget_plan_set")),
      ),
    ).toBe(writes);
  });

  it("binds category approvals to the whole month and never replays a removed allocation", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, userId));
    const finances = createFinanceService({ db: database.db, now: () => now });
    const actions = createFinanceActionService({ db: database.db, finances, now: () => now });
    const categories = await finances.listCategories(userId);
    const category = categories[0];
    const replacementCategory = categories[1];
    if (!category || !replacementCategory) throw new Error("Missing categories.");
    const context = { principal: user(userId), requestId: "human-category-replay" };
    const input = { category: category.name, limit: 10, month: "2027-03" };
    const absentInput = { category: "Absent category", limit: 5, month: input.month };
    const first = await actions.performDirect("budget_plan", input, context);
    if (first.status !== "pending_review") throw new Error("Expected category review.");
    await expect(actions.approve(first.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    await expect(actions.approve(first.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    expect(
      await database.db.$count(
        financeBudgets,
        and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, input.month)),
      ),
    ).toBe(1);
    const pending = await actions.performDirect("budget_plan", absentInput, context);
    if (pending.status !== "pending_review") throw new Error("Expected absent-category review.");
    const beforeRevision = await actions.prepare("budget_plan", absentInput, userId);
    const replacement = await actions.performDirect(
      "budget_plan",
      {
        allocations: [{ categoryId: replacementCategory.id, limit: 20 }],
        month: input.month,
        rationale: "Replace A with B and leave absent category absent.",
      },
      context,
    );
    if (replacement.status !== "pending_review") throw new Error("Expected replacement review.");
    await expect(actions.approve(replacement.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    const afterRevision = await actions.prepare("budget_plan", absentInput, userId);
    if ("status" in beforeRevision || "status" in afterRevision)
      throw new Error("Expected prepared category.");
    expect(afterRevision.expectedRevision).not.toBe(beforeRevision.expectedRevision);
    const snapshot = async () => ({
      budgets: await database.db
        .select()
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, userId), eq(financeBudgets.month, input.month))),
      plans: await database.db
        .select()
        .from(financeBudgetPlans)
        .where(
          and(eq(financeBudgetPlans.userId, userId), eq(financeBudgetPlans.month, input.month)),
        ),
      audits: await database.db.$count(
        auditEvents,
        and(
          eq(auditEvents.userId, userId),
          inArray(auditEvents.action, ["finance.budget_created", "finance.budget_plan_set"]),
        ),
      ),
    });
    const newer = await snapshot();
    await expect(actions.approve(first.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    await expect(actions.approve(pending.review.id, context)).rejects.toMatchObject({
      code: "conflict",
    });
    const delayed = await actions.performDirect("budget_plan", input, context);
    if (delayed.status !== "pending_review")
      throw new Error("Delayed category must need fresh review.");
    await expect(finances.createBudget(input, context)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await snapshot()).toEqual(newer);
    await expect(actions.approve(delayed.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    const approved = await snapshot();
    expect(approved.budgets).toHaveLength(2);
    expect(approved.audits).toBe(newer.audits + 1);
    await expect(actions.approve(delayed.review.id, context)).resolves.toMatchObject({
      status: "applied",
    });
    expect(await snapshot()).toEqual(approved);
  });

  it("disposes every Finance action family safely across bypass, evidence, and ownership states", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: {
        applyCategorizations: vi.fn(async () => []),
        resolveAlert: vi.fn(async () => ({})),
        setBudgetPlan: vi.fn(async () => ({})),
        setTransactionBreakdown: vi.fn(async () => ({})),
        updateIncomeStream: vi.fn(async () => ({})),
        updateMerchant: vi.fn(async () => ({})),
        updateProfile: vi.fn(async () => ({})),
        updateRecurringObligation: vi.fn(async () => ({})),
        updateTransaction: vi.fn(async () => ({})),
        validatePreparedCategorizations: vi.fn(async () => true),
      } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "action-disposition-matrix" };
    const updateBypass = async (enabled: boolean) => {
      await database.db
        .insert(executionPolicySettings)
        .values({ reviewBypassEnabled: enabled, userId })
        .onConflictDoUpdate({
          set: { reviewBypassEnabled: enabled, updatedAt: now },
          target: executionPolicySettings.userId,
        });
    };

    await updateBypass(true);
    for (const item of await seedActionCases(database, userId, `Applied ${crypto.randomUUID()}`)) {
      const outcome = await service.performDirect(item.actionKind, item.input, context);
      expect(outcome.status).toBe("applied");
    }

    await updateBypass(false);
    for (const item of await seedActionCases(database, userId, `Queued ${crypto.randomUUID()}`)) {
      const outcome = await service.performDirect(item.actionKind, item.input, context);
      if (outcome.status !== "pending_review")
        throw new Error("Expected a pending Finance review.");
      expect(outcome.review.actionKind).toBe(item.actionKind);
      expect(outcome.review.status).toBe("pending");
      expect(outcome.review.expectedRevision?.length ?? 0).toBeLessThanOrEqual(128);
      expect(outcome.review.changes).toContainEqual(
        expect.objectContaining({ entityType: expect.stringContaining("finance_") }),
      );
      expect(outcome.review.sourceRefs).toContainEqual(
        expect.objectContaining({ provider: expect.any(String) }),
      );
      expect(outcome.review).not.toHaveProperty("privatePayload");
    }

    for (const bypass of [false, true]) {
      await updateBypass(bypass);
      for (const item of await seedActionCases(
        database,
        userId,
        `Missing ${bypass} ${crypto.randomUUID()}`,
      )) {
        await expect(
          service.performDirect(item.actionKind, item.missingInput, context),
        ).resolves.toMatchObject({
          question: { actionKind: item.actionKind },
          status: "needs_input",
        });
      }
    }

    const [foreignUser] = await database.db
      .insert(users)
      .values({
        displayName: "Foreign Finance",
        email: `foreign-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!foreignUser) throw new Error("Foreign Finance user was not created.");
    await updateBypass(true);
    for (const item of await seedActionCases(
      database,
      foreignUser.id,
      `Foreign ${crypto.randomUUID()}`,
    )) {
      await expect(
        service.performDirect(item.actionKind, item.foreignInput, context),
      ).resolves.toMatchObject({
        question: { actionKind: item.actionKind },
        status: "needs_input",
      });
    }
  });

  it("validates transaction breakdowns before bypass or queueing and recovers a corrected allocation once", async () => {
    const setTransactionBreakdown = vi.fn(async () => ({}));
    const service = createFinanceActionService({
      db: database.db,
      finances: { setTransactionBreakdown } as never,
      now: () => now,
    });
    const updateBypass = async (enabled: boolean) => {
      await database.db
        .insert(executionPolicySettings)
        .values({ reviewBypassEnabled: enabled, userId })
        .onConflictDoUpdate({
          set: { reviewBypassEnabled: enabled, updatedAt: now },
          target: executionPolicySettings.userId,
        });
    };
    const breakdown = (
      await seedActionCases(database, userId, `Breakdown validation ${crypto.randomUUID()}`)
    ).find((item) => item.actionKind === "transaction_breakdown");
    if (!breakdown) throw new Error("Breakdown fixture was not created.");
    const context = { principal: agent(userId), requestId: "breakdown-validation" };

    await updateBypass(false);
    const queued = await service.performDirect("transaction_breakdown", breakdown.input, context);
    if (queued.status === "pending_review")
      expect(queued.review.changes[0]?.summary).toMatch(/12\.34 · .+ · personal/);
    if (queued.status !== "pending_review") throw new Error("Expected a pending breakdown review.");
    expect(queued.review.sourceRefs).toContainEqual(
      expect.objectContaining({ provider: "local", sourceType: "finance_transaction" }),
    );

    await updateBypass(true);
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "breakdown-validation-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });

    const invalidSum = {
      ...breakdown.input,
      allocations: [
        {
          amount: 1,
          categoryId: (breakdown.input.allocations as Array<{ categoryId: string }>)[0]?.categoryId,
          rationale: "wrong sum",
        },
      ],
    };
    await expect(
      service.performDirect("transaction_breakdown", invalidSum, context),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { expectedAnswer: [expect.objectContaining({ name: "allocations" })] },
    });
    await expect(
      service.performDirect(
        "transaction_breakdown",
        { ...breakdown.input, expectedTransactionUpdatedAt: "2020-01-01T00:00:00.000Z" },
        context,
      ),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: {
        expectedAnswer: [expect.objectContaining({ name: "expectedTransactionUpdatedAt" })],
      },
    });
    const [foreignOwner] = await database.db
      .insert(users)
      .values({
        displayName: "Foreign breakdown category owner",
        email: `foreign-breakdown-category-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!foreignOwner) throw new Error("Foreign breakdown category owner was not created.");
    const [foreignCategory] = await database.db
      .insert(financeCategories)
      .values({
        group: "Test",
        name: "Foreign breakdown category",
        slug: `foreign-breakdown-${crypto.randomUUID()}`,
        userId: foreignOwner.id,
      })
      .returning();
    if (!foreignCategory) throw new Error("Foreign breakdown category was not created.");
    await expect(
      service.performDirect(
        "transaction_breakdown",
        {
          ...breakdown.input,
          allocations: [
            { amount: 12.34, categoryId: foreignCategory.id, rationale: "Foreign category" },
          ],
        },
        context,
      ),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { expectedAnswer: [expect.objectContaining({ name: "allocations" })] },
    });

    const transactionId = String(breakdown.input.id);
    await database.db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, transactionId));
    await expect(
      service.performDirect("transaction_breakdown", breakdown.input, context),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { expectedAnswer: [expect.objectContaining({ name: "id" })] },
    });
    await database.db
      .update(financeTransactions)
      .set({ pending: false })
      .where(eq(financeTransactions.id, transactionId));
    const [current] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transactionId));
    if (!current) throw new Error("Breakdown transaction was not found.");
    const recoveryInput = {
      ...invalidSum,
      expectedTransactionUpdatedAt: current.updatedAt.toISOString(),
    };
    const asked = await service.performDirect("transaction_breakdown", recoveryInput, context);
    if (asked.status !== "needs_input")
      throw new Error("Expected a recoverable allocation question.");
    await expect(
      service.answerQuestion(
        asked.question.id,
        JSON.stringify({ allocations: breakdown.input.allocations }),
        { principal: agent(userId), requestId: "breakdown-validation-recovery" },
      ),
    ).resolves.toMatchObject({ status: "applied" });
  });

  it("makes an evidence-backed future merchant rule independently reviewable and rejects mixed history", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const breakdown = (
      await seedActionCases(database, userId, `Future rule ${crypto.randomUUID()}`)
    ).find((item) => item.actionKind === "transaction_breakdown");
    if (!breakdown) throw new Error("Future-rule breakdown fixture was not created.");
    const [row] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, String(breakdown.input.id)));
    const categoryId = (breakdown.input.allocations as Array<{ categoryId: string }>)[0]
      ?.categoryId;
    const [category] = await database.db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.id, categoryId ?? ""));
    if (!row?.merchantId || !category)
      throw new Error("Future-rule evidence fixture was not created.");
    await database.db.insert(financeClassificationDecisions).values(
      [0, 1].map(() => ({
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: row.merchantId,
        outcome: "confirmed" as const,
        source: "user" as const,
        transactionId: row.id,
        userId,
      })),
    );
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const input = {
      ...breakdown.input,
      futureRule: {
        categoryId: category.id,
        rulePreviewRevision: (
          await previewRule(database.db, userId, {
            operation: "create",
            merchant: row.merchant,
            category: category.name,
          })
        ).revision,
        rationale: "Apply this confirmed merchant pattern.",
      },
    };
    const queued = await service.performDirect("transaction_breakdown", input, {
      principal: agent(userId),
      requestId: "future-rule-review",
    });
    if (queued.status !== "pending_review") throw new Error("Expected a future-rule review.");
    expect(queued.review.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entityType: "finance_category_rule",
          summary: expect.stringContaining(category.name),
        }),
      ]),
    );
    expect(queued.review.sourceRefs).toContainEqual(
      expect.objectContaining({ provider: "local", remoteId: row.merchantId }),
    );
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "future-rule-review-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    const [updatedTransaction] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, row.id));
    if (!updatedTransaction) throw new Error("Approved future-rule transaction was not found.");
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    await expect(
      service.performDirect(
        "transaction_breakdown",
        { ...input, expectedTransactionUpdatedAt: updatedTransaction.updatedAt.toISOString() },
        { principal: agent(userId), requestId: "future-rule-stale-preview" },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const refreshed = await previewRule(database.db, userId, {
      operation: "create",
      merchant: row.merchant,
      category: category.name,
    });
    await expect(
      service.performDirect(
        "transaction_breakdown",
        {
          ...input,
          futureRule: { ...input.futureRule, rulePreviewRevision: refreshed.revision },
          expectedTransactionUpdatedAt: updatedTransaction.updatedAt.toISOString(),
        },
        { principal: agent(userId), requestId: "future-rule-bypass" },
      ),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ category: financeCategoryRules.category })
        .from(financeCategoryRules)
        .where(eq(financeCategoryRules.userId, userId)),
    ).resolves.toEqual(expect.arrayContaining([{ category: category.name }]));
    await expect(
      database.db
        .select({ after: auditEvents.after, before: auditEvents.before })
        .from(auditEvents)
        .where(eq(auditEvents.action, "finance.transaction_breakdown_set"))
        .orderBy(auditEvents.createdAt),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          after: expect.objectContaining({
            futureRule: expect.objectContaining({ category: category.name }),
          }),
          before: expect.objectContaining({ futureRule: null }),
        }),
      ]),
    );

    const [otherCategory] = await database.db
      .insert(financeCategories)
      .values({
        group: "Future rule",
        name: `Other ${crypto.randomUUID()}`,
        slug: `other-future-rule-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!otherCategory) throw new Error("Mixed future-rule category was not created.");
    const [currentTransaction] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, row.id));
    if (!currentTransaction) throw new Error("Future-rule transaction was not found.");
    const proposedMixedRule = {
      ...input,
      allocations: [
        { amount: 6, categoryId: category.id, rationale: "Personal share" },
        { amount: 6.34, categoryId: otherCategory.id, rationale: "Reimbursable share" },
      ],
      expectedTransactionUpdatedAt: currentTransaction.updatedAt.toISOString(),
    };
    await expect(
      service.performDirect("transaction_breakdown", proposedMixedRule, {
        principal: agent(userId),
        requestId: "future-rule-proposed-mixed-bypass",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    await expect(
      service.performDirect("transaction_breakdown", proposedMixedRule, {
        principal: agent(userId),
        requestId: "future-rule-proposed-mixed-review",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    const pendingMixedBreakdown = await service.performDirect(
      "transaction_breakdown",
      { ...proposedMixedRule, futureRule: undefined },
      { principal: agent(userId), requestId: "mixed-breakdown-review" },
    );
    if (pendingMixedBreakdown.status !== "pending_review")
      throw new Error("Expected the one-off mixed breakdown to be reviewable.");
    await expect(
      service.approve(pendingMixedBreakdown.review.id, {
        principal: user(userId),
        requestId: "mixed-breakdown-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ behavior: financeMerchants.behavior })
        .from(financeMerchants)
        .where(eq(financeMerchants.id, row.merchantId)),
    ).resolves.toEqual([{ behavior: "mixed" }]);
    await expect(
      database.db
        .select({ outcome: financeClassificationDecisions.outcome })
        .from(financeClassificationDecisions)
        .where(
          and(
            eq(financeClassificationDecisions.transactionId, row.id),
            eq(financeClassificationDecisions.categoryId, otherCategory.id),
          ),
        ),
    ).resolves.toEqual(expect.arrayContaining([{ outcome: "applied" }]));
    await database.db.insert(financeClassificationDecisions).values({
      categoryId: otherCategory.id,
      categoryName: otherCategory.name,
      confidence: 10_000,
      merchantId: row.merchantId,
      outcome: "confirmed",
      source: "user",
      transactionId: row.id,
      userId,
    });
    await expect(
      service.performDirect("transaction_breakdown", input, {
        principal: agent(userId),
        requestId: "future-rule-mixed",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
  });

  it("records a legacy category correction when an approved agent breakdown replaces an unbackfilled row", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const breakdown = (
      await seedActionCases(database, userId, `Legacy agent ${crypto.randomUUID()}`)
    ).find((item) => item.actionKind === "transaction_breakdown");
    if (!breakdown) throw new Error("Legacy agent breakdown fixture was not created.");
    const oldCategoryId = (breakdown.input.allocations as Array<{ categoryId: string }>)[0]
      ?.categoryId;
    const [oldCategory] = await database.db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.id, oldCategoryId ?? ""));
    const [replacementCategory] = await database.db
      .insert(financeCategories)
      .values({
        group: "Test",
        name: `Legacy replacement ${crypto.randomUUID()}`,
        slug: `legacy-replacement-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!oldCategory || !replacementCategory)
      throw new Error("Legacy agent categories were not created.");
    const transactionId = String(breakdown.input.id);
    await database.db
      .update(financeTransactions)
      .set({ category: oldCategory.name, categoryId: oldCategory.id })
      .where(eq(financeTransactions.id, transactionId));
    const [legacyTransaction] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transactionId));
    if (!legacyTransaction) throw new Error("Legacy agent transaction was not found.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const queued = await service.performDirect(
      "transaction_breakdown",
      {
        ...breakdown.input,
        allocations: [
          { amount: 12.34, categoryId: replacementCategory.id, rationale: "Approved replacement" },
        ],
        expectedTransactionUpdatedAt: legacyTransaction.updatedAt.toISOString(),
      },
      { principal: agent(userId), requestId: "legacy-agent-breakdown" },
    );
    if (queued.status !== "pending_review")
      throw new Error("Expected the legacy agent breakdown to await approval.");
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "legacy-agent-breakdown-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({
          categoryId: financeClassificationDecisions.categoryId,
          outcome: financeClassificationDecisions.outcome,
        })
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, transactionId)),
    ).resolves.toEqual(
      expect.arrayContaining([
        { categoryId: oldCategory.id, outcome: "corrected" },
        { categoryId: replacementCategory.id, outcome: "applied" },
      ]),
    );
  });

  it.each([0, 1])(
    "holds agent categorization evidence steady when decision %i learns the same merchant",
    async (ruleIndex) => {
      await database.db
        .insert(executionPolicySettings)
        .values({ userId, reviewBypassEnabled: true })
        .onConflictDoUpdate({
          target: executionPolicySettings.userId,
          set: { reviewBypassEnabled: true, updatedAt: now },
        });
      const [account] = await database.db
        .insert(financeAccounts)
        .values({
          institution: "Bank",
          name: "Checking",
          provider: "manual",
          status: "manual",
          userId,
        })
        .returning();
      const name = `Regular merchant ${ruleIndex}`;
      const [category] = await database.db
        .insert(financeCategories)
        .values({
          group: "Fixtures",
          name: `Regular shopping ${ruleIndex}`,
          slug: `regular-${ruleIndex}`,
          userId,
        })
        .returning();
      const [merchant] = await database.db
        .insert(financeMerchants)
        .values({ displayName: name, normalizedName: name.toLowerCase(), userId })
        .returning();
      if (!merchant || !account || !category) throw new Error("Missing categorization fixture");
      const rows = await database.db
        .insert(financeTransactions)
        .values(
          [101, 202, 303, 404].map((amount) => ({
            userId,
            accountId: account.id,
            merchant: name,
            merchantId: merchant.id,
            amount,
            direction: "expense" as const,
            transactionDate: "2026-07-05",
          })),
        )
        .returning();
      await database.db.insert(financeClassificationDecisions).values(
        rows.slice(0, 2).map((row) => ({
          userId,
          categoryId: category.id,
          categoryName: category.name,
          confidence: 10000,
          merchantId: merchant.id,
          outcome: "confirmed" as const,
          source: "user" as const,
          transactionId: row.id,
        })),
      );
      const finances = createFinanceService({ db: database.db, now: () => now });
      const service = createFinanceActionService({ db: database.db, finances, now: () => now });
      const rule = { operation: "create" as const, merchant: name, category: category.name };
      const preview = await finances.previewFinanceRule(userId, rule);
      const result = await service.performDirect(
        "categorization",
        {
          decisions: rows.slice(2).map((row, index) => ({
            transactionId: row.id,
            expectedTransactionUpdatedAt: row.updatedAt.toISOString(),
            confidence: 0.965,
            categoryId: category.id,
            learnMerchant: index === ruleIndex ? "always" : "suggest",
            rulePreviewRevision: preview.revision,
            rationale: "Two confirmations support this category.",
          })),
        },
        { principal: agent(userId), requestId: `same-merchant-${ruleIndex}` },
      );
      expect(result).toMatchObject({
        status: "applied",
        result: [{ applied: true }, { applied: true }],
      });
      expect((await finances.previewFinanceRule(userId, rule)).prior?.category).toBe(category.name);
    },
  );
  it("keeps bypass out of categorization evidence while allowing prepared permanent rules", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ userId, reviewBypassEnabled: true })
      .onConflictDoUpdate({
        target: executionPolicySettings.userId,
        set: { reviewBypassEnabled: true, updatedAt: now },
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Evidence",
        name: "Evidence",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Test",
        name: "Evidence category",
        slug: `evidence-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Evidence merchant",
        normalizedName: `evidence-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category || !merchant) throw new Error("Evidence targets were not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 100,
        direction: "expense",
        merchant: merchant.displayName,
        merchantId: merchant.id,
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Evidence transaction was not created.");
    const rulePreviewRevision = (
      await previewRule(database.db, userId, {
        operation: "create",
        merchant: transaction.merchant,
        category: category.name,
      })
    ).revision;
    const decision = (confidence: number, learnMerchant: "always" | "suggest" = "suggest") => ({
      decisions: [
        {
          categoryId: category.id,
          confidence,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          learnMerchant,
          rulePreviewRevision,
          rationale: "Two confirmed merchant observations.",
          transactionId: transaction.id,
        },
      ],
    });
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "evidence-bypass" };

    const lowConfidence = await service.performDirect("categorization", decision(0.5), context);
    if (lowConfidence.status !== "needs_input") throw new Error("Expected an evidence question.");
    expect(lowConfidence.question.expectedAnswer.map((field) => field.name)).toEqual(["decisions"]);
    expect(lowConfidence.question.sourceRefs).toEqual([
      expect.objectContaining({ remoteId: transaction.id }),
    ]);
    // Persist the original deployed shape: no references in either public or private question.
    const [storedQuestion] = await database.db
      .select()
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.id, lowConfidence.question.id));
    if (!storedQuestion) throw new Error("Missing question");
    await database.db
      .update(financeAgentActionReviews)
      .set({
        sourceRefs: [],
        privatePayload: {
          ...storedQuestion.privatePayload,
          question: { ...lowConfidence.question, sourceRefs: [] },
        },
      })
      .where(eq(financeAgentActionReviews.id, storedQuestion.id));
    expect(await service.listQuestions(userId, 50, storedQuestion.id)).toEqual([
      expect.objectContaining({
        sourceRefs: [expect.objectContaining({ remoteId: transaction.id })],
      }),
    ]);
    expect(await service.listQuestions(crypto.randomUUID(), 50, storedQuestion.id)).toEqual([]);

    await expect(
      database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ categoryId: null }]);
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "candidate" })
      .where(eq(financeTransactions.id, transaction.id));
    const ambiguousTransfer = await service.performDirect("categorization", decision(0.5), context);
    if (ambiguousTransfer.status !== "needs_input")
      throw new Error("Expected an evidence question.");
    expect(ambiguousTransfer.question.expectedAnswer.map((field) => field.name)).toEqual([
      "decisions",
    ]);
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "not_applicable", updatedAt: transaction.updatedAt })
      .where(eq(financeTransactions.id, transaction.id));
    await database.db.insert(financeClassificationDecisions).values([
      {
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: merchant.id,
        outcome: "confirmed",
        source: "user",
        transactionId: transaction.id,
        userId,
      },
      {
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: merchant.id,
        outcome: "confirmed",
        source: "user",
        transactionId: transaction.id,
        userId,
      },
    ]);
    await expect(
      service.performDirect("categorization", decision(0.965, "always"), context),
    ).resolves.toMatchObject({ status: "applied" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [nextTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 101,
        direction: "expense",
        merchant: merchant.displayName,
        merchantId: merchant.id,
        transactionDate: "2026-08-18",
        userId,
      })
      .returning();
    if (!nextTransaction) throw new Error("Queued evidence transaction was not created.");
    const queued = await service.performDirect(
      "categorization",
      {
        decisions: [
          {
            categoryId: category.id,
            confidence: 1,
            expectedTransactionUpdatedAt: nextTransaction.updatedAt.toISOString(),
            learnMerchant: "always",
            rulePreviewRevision: (
              await previewRule(database.db, userId, {
                operation: "create",
                merchant: nextTransaction.merchant,
                category: category.name,
              })
            ).revision,
            rationale: "Two confirmed merchant observations.",
            transactionId: nextTransaction.id,
          },
        ],
      },
      context,
    );
    if (queued.status !== "pending_review") throw new Error("Expected a rule review");
    expect(queued.review.changes).toEqual([
      expect.objectContaining({ entityType: "finance_transaction" }),
      expect.objectContaining({
        entityType: "finance_category_rule",
        entityId: expect.any(String),
        summary: expect.stringContaining("Replace the rule"),
      }),
    ]);
    await database.db.insert(financeTransactions).values({
      accountId: account.id,
      amount: 301,
      direction: "expense",
      merchant: merchant.displayName,
      transactionDate: "2026-08-19",
      userId,
    });
    const changed = await service.approve(queued.review.id, {
      principal: user(userId),
      requestId: "changed-rule-scope",
    });
    expect(changed).not.toMatchObject({ status: "applied" });
    expect(
      (
        await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, nextTransaction.id))
      )[0]?.categoryId,
    ).toBeNull();
  });

  it("excludes question rows from approvals and terminalizes a valid answer", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Question owner",
        email: "action-question@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing question owner.");
    const userId = owner.id;
    await database.db.insert(executionPolicySettings).values({ userId, reviewBypassEnabled: true });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Question bank",
        name: "Question checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Question account was not created.");
    const [stored] = await database.db
      .insert(financeAgentActionReviews)
      .values({
        actionKind: "question",
        fingerprint: "question-list-and-answer",
        privatePayload: {
          original: {
            actionKind: "profile",
            input: { payAccountId: "00000000-0000-4000-8000-000000000000" },
          },
          question: {
            actionKind: "profile",
            choices: [],
            expectedAnswer: [
              {
                example: "00000000-0000-4000-8000-000000000000",
                name: "payAccountId",
                required: true,
                type: "string",
              },
              {
                choices: ["full_time"],
                name: "employmentType",
                required: true,
                type: "string",
              },
            ],
            id: "00000000-0000-4000-8000-000000000001",
            prompt: "Choose a pay account.",
            sourceRefs: [],
            why: "The supplied account is not owned.",
          },
        },
        requestingAgentId: "finance-agent",
        safeChanges: [
          { entityId: null, entityType: "finance_profile", summary: "Supply account." },
        ],
        sourceRefs: [],
        userId,
      })
      .returning();
    if (!stored) throw new Error("Question row was not created.");
    const updateProfile = vi.fn(async () => ({ id: "answered-profile" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });

    await expect(service.listReviews(userId)).resolves.not.toContainEqual(
      expect.objectContaining({ id: stored.id }),
    );
    await expect(service.listQuestions(userId)).resolves.toContainEqual(
      expect.objectContaining({
        expectedAnswer: expect.arrayContaining([
          expect.objectContaining({ name: "payAccountId", type: "string" }),
        ]),
        id: stored.id,
      }),
    );
    const publicQuestion = (await service.listQuestions(userId)).find(
      (question) => question.id === stored.id,
    );
    if (!publicQuestion) throw new Error("Question was not listed.");
    expect(publicQuestion).not.toHaveProperty("privatePayload");
    expect(publicQuestion).not.toHaveProperty("answer");

    // A known question remains owner-addressable even when three older questions fill the list.
    await database.db.insert(financeAgentActionReviews).values(
      [1, 2, 3].map((offset) => ({
        userId,
        actionKind: "question",
        createdAt: new Date(stored.createdAt.getTime() - offset * 1000),
        fingerprint: crypto.randomUUID(),
        privatePayload: stored.privatePayload,
        requestingAgentId: stored.requestingAgentId,
      })),
    );
    const visible = await service.listQuestions(userId, 50);
    expect(visible).toHaveLength(3);
    expect(visible.map((row) => row.id)).not.toContain(stored.id);
    await expect(service.listQuestions(userId, 50, stored.id)).resolves.toEqual([publicQuestion]);
    await expect(service.listQuestions(crypto.randomUUID(), 50, stored.id)).resolves.toEqual([]);
    // The bound never hides a question from a page: every pending one is listed with its total.
    const page = await service.listQuestionsPage(userId, 50);
    expect(page.total).toBe(4);
    expect(page.questions.map((row) => row.id)).toContain(stored.id);
    expect(page.questions).toHaveLength(4);
    expect(page.nextAfter).toBeNull();
    const previous = stored.privatePayload;
    await database.db
      .update(financeAgentActionReviews)
      .set({
        privatePayload: {
          ...previous,
          question: {
            ...publicQuestion,
            expectedAnswer: [{ name: "payAccountId", type: "string", required: false }],
          },
        },
      })
      .where(eq(financeAgentActionReviews.id, stored.id));
    await expect(
      service.answerQuestion(stored.id, JSON.stringify({ payAccountId: account.id }), {
        principal: agent(userId),
        requestId: "stale-schema",
        expectedQuestionRevision: publicQuestion.revision!,
      }),
    ).rejects.toThrow("question changed");
    await database.db
      .update(financeAgentActionReviews)
      .set({ privatePayload: previous })
      .where(eq(financeAgentActionReviews.id, stored.id));

    await expect(
      service.answerQuestion(stored.id, "not JSON", {
        principal: agent(userId),
        requestId: "answer-question-malformed",
      }),
    ).resolves.toMatchObject({
      question: { id: stored.id },
      status: "needs_input",
    });
    await expect(
      service.answerQuestion(stored.id, JSON.stringify({ unrelated: account.id }), {
        principal: agent(userId),
        requestId: "answer-question-unexpected-key",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    await expect(
      service.answerQuestion(stored.id, JSON.stringify({ payAccountId: 42 }), {
        principal: agent(userId),
        requestId: "answer-question-invalid-type",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, stored.id)),
    ).resolves.toEqual([{ status: "pending" }]);
    await expect(
      service.answerQuestion(
        stored.id,
        JSON.stringify({ payAccountId: account.id, employmentType: "full_time" }),
        {
          principal: agent(userId),
          requestId: "answer-question",
          expectedQuestionRevision: publicQuestion.revision!,
        },
      ),
    ).resolves.toMatchObject({ result: { id: "answered-profile" }, status: "applied" });
    await expect(
      service.answerQuestion(
        stored.id,
        JSON.stringify({ employmentType: "full_time", payAccountId: account.id }),
        {
          principal: agent(userId),
          requestId: "answer-question-reordered",
          expectedQuestionRevision: publicQuestion.revision!,
        },
      ),
    ).resolves.toMatchObject({ result: { id: "answered-profile" }, status: "applied" });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, stored.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    expect(updateProfile).toHaveBeenCalledOnce();
    expect(await service.listQuestions(userId, 1, stored.id)).toMatchObject([
      { resolution: "answered" },
    ]);
  });

  it("asks for a replacement pay account and resumes the original profile action", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [ownedAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Owned question bank",
        name: "Owned question account",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [otherUser] = await database.db
      .insert(users)
      .values({
        displayName: "Other Finance owner",
        email: `other-question-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!otherUser) throw new Error("Other Finance owner was not created.");
    const [foreignAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Foreign question bank",
        name: "Foreign question account",
        provider: "manual",
        status: "manual",
        userId: otherUser.id,
      })
      .returning();
    if (!ownedAccount || !foreignAccount)
      throw new Error("Question account fixtures were not created.");
    const updateProfile = vi.fn(async () => ({ id: "resumed-profile" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    const asked = await service.performDirect(
      "profile",
      {
        effectiveDate: "2026-09-01",
        employer: "nohmi",
        payAccountId: foreignAccount.id,
        payFrequency: "monthly",
      },
      { principal: agent(userId), requestId: "foreign-pay-account" },
    );
    if (asked.status !== "needs_input") throw new Error("Expected a Finance question.");
    expect(asked.question.expectedAnswer).toEqual([
      expect.objectContaining({ name: "payAccountId", required: true, type: "string" }),
    ]);

    await expect(
      service.answerQuestion(asked.question.id, JSON.stringify({ payAccountId: ownedAccount.id }), {
        principal: agent(userId),
        requestId: "replace-pay-account",
      }),
    ).resolves.toMatchObject({ result: { id: "resumed-profile" }, status: "applied" });
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveDate: "2026-09-01", payAccountId: ownedAccount.id }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("projects only bounded material profile changes into a pending review", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    });
    const outcome = await service.performDirect(
      "profile",
      {
        effectiveDate: "2026-12-01",
        employer: "Private employer text must not be projected",
        expectedNetPay: 1234.56,
        payFrequency: "monthly",
      },
      { principal: agent(userId), requestId: "profile-projection" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(outcome.review.changes[0]?.summary).toContain("net pay unset → $1234.56");
    expect(outcome.review.changes[0]?.summary).toContain("pay frequency unset → monthly");
    expect(outcome.review.changes[0]?.summary).not.toContain("Private employer text");
  });

  it("summarizes every material profile field while redacting private employer and role values", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Profile summary bank",
        name: "Profile summary checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Profile summary account was not created.");
    const outcome = await createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "profile",
      {
        dependents: 2,
        effectiveDate: "2026-12-02",
        employer: "Private employer canary",
        employmentType: "full_time",
        expectedNetPay: 1234.56,
        grossAnnualIncome: 98765.43,
        householdSize: 4,
        housingStatus: "renting",
        investmentRiskCapacity: "moderate",
        investmentRiskWillingness: "growth",
        monthlyHousingCost: 2100,
        nextPayday: "2026-12-06",
        payAccountId: account.id,
        payFrequency: "biweekly",
        reserveTargetMonths: 6,
        role: "Private role canary",
      },
      { principal: agent(userId), requestId: "profile-all-material-fields" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    const summary = outcome.review.changes[0]?.summary ?? "";
    expect(summary).toContain("employer updated.");
    expect(summary).toContain("role updated.");
    expect(summary).toContain("employment unset → full time");
    expect(summary).toContain("net pay unset → $1234.56");
    expect(summary).toContain("annual income unset → $98765.43");
    expect(summary).toContain("next payday unset → 2026-12-06");
    expect(summary).toContain("pay account unset → selected account");
    expect(summary).toContain("housing status unset → renting");
    expect(summary).toContain("housing cost unset → $2100.00");
    expect(summary).toContain("risk capacity unset → moderate");
    expect(summary).toContain("risk willingness unset → growth");
    expect(summary).toContain("reserve target unset → 6 months");
    expect(summary).toContain("household size unset → 4");
    expect(summary).toContain("dependents unset → 2");
    expect(summary).not.toContain("Private employer canary");
    expect(summary).not.toContain("Private role canary");
    expect(summary.length).toBeLessThanOrEqual(500);
  });

  it("renders nullable profile clears as unset without converting them to zero", async () => {
    const [existing] = await database.db
      .insert(financeProfiles)
      .values({
        effectiveDate: "2026-12-05",
        expectedNetPay: 123_456,
        grossAnnualIncome: 9_876_543,
        monthlyHousingCost: 2_100_00,
        payFrequency: "monthly",
        reserveTargetMonths: 6,
        userId,
      })
      .returning();
    if (!existing) throw new Error("Clearable Finance profile was not created.");
    const outcome = await createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "profile",
      {
        effectiveDate: existing.effectiveDate,
        expectedNetPay: null,
        grossAnnualIncome: null,
        monthlyHousingCost: null,
        payFrequency: null,
        reserveTargetMonths: null,
      },
      { principal: agent(userId), requestId: "profile-clear-projection" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    const summary = outcome.review.changes[0]?.summary ?? "";
    expect(summary).toContain("net pay $1234.56 → unset");
    expect(summary).toContain("annual income $98765.43 → unset");
    expect(summary).toContain("housing cost $2100.00 → unset");
    expect(summary).toContain("pay frequency monthly → unset");
    expect(summary).toContain("reserve target 6 months → unset");
    expect(summary).not.toContain("$0.00");
  });

  it("describes and recovers each representative invalid profile field", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const updateProfile = vi.fn(async () => ({ id: "recovered-profile" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now: () => now,
    });
    const cases = [
      {
        expected: {
          choices: ["contract", "full_time", "part_time", "self_employed", "unemployed"],
          name: "employmentType",
          nullable: true,
          type: "string",
        },
        input: {
          effectiveDate: "2026-12-06",
          employmentType: "sometimes",
          monthlyHousingCost: null,
        },
        patch: { employmentType: null },
      },
      {
        expected: { example: "0 to 20", name: "dependents", nullable: true, type: "number" },
        input: { dependents: 21, effectiveDate: "2026-12-07" },
        patch: { dependents: 1 },
      },
      {
        expected: { example: "YYYY-MM-DD", name: "nextPayday", nullable: true, type: "string" },
        input: { effectiveDate: "2026-12-08", nextPayday: "tomorrow" },
        patch: { nextPayday: null },
      },
      {
        expected: {
          example: "0 to 100000000",
          name: "monthlyHousingCost",
          nullable: true,
          type: "number",
        },
        input: { effectiveDate: "2026-12-09", monthlyHousingCost: -1 },
        patch: { monthlyHousingCost: null },
      },
    ];
    for (const item of cases) {
      const asked = await service.performDirect("profile", item.input, {
        principal: agent(userId),
        requestId: `profile-invalid-${item.expected.name}`,
      });
      if (asked.status !== "needs_input")
        throw new Error("Expected a recoverable Finance question.");
      expect(asked.question.expectedAnswer).toEqual([
        expect.objectContaining({ ...item.expected, required: true }),
      ]);
      await expect(
        service.answerQuestion(asked.question.id, JSON.stringify(item.patch), {
          principal: agent(userId),
          requestId: `profile-recover-${item.expected.name}`,
        }),
      ).resolves.toMatchObject({ status: "applied" });
    }
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ monthlyHousingCost: null }),
      expect.anything(),
      expect.anything(),
    );
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
  });

  it("marks every nullable profile correction and rejects null for effective date", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn(async () => ({ id: "nullable-profile" })) } as never,
      now: () => now,
    });
    const nullableCases: Array<[string, Record<string, unknown>]> = [
      ["dependents", { dependents: 21 }],
      ["employer", { employer: "x".repeat(161) }],
      ["employmentType", { employmentType: "invalid" }],
      ["expectedNetPay", { expectedNetPay: -1 }],
      ["grossAnnualIncome", { grossAnnualIncome: "invalid" }],
      ["householdSize", { householdSize: 0 }],
      ["housingStatus", { housingStatus: "invalid" }],
      ["investmentRiskCapacity", { investmentRiskCapacity: "invalid" }],
      ["investmentRiskWillingness", { investmentRiskWillingness: "invalid" }],
      ["monthlyHousingCost", { monthlyHousingCost: -1 }],
      ["nextPayday", { nextPayday: "tomorrow" }],
      ["payAccountId", { payAccountId: "not-an-id" }],
      ["payFrequency", { payFrequency: "sometimes" }],
      ["reserveTargetMonths", { reserveTargetMonths: 0 }],
      ["role", { role: "x".repeat(161) }],
    ];

    for (const [index, [field, invalid]] of nullableCases.entries()) {
      const asked = await service.performDirect(
        "profile",
        { effectiveDate: `2026-11-${String(index + 1).padStart(2, "0")}`, ...invalid },
        { principal: agent(userId), requestId: `profile-nullable-descriptor-${field}` },
      );
      if (asked.status !== "needs_input")
        throw new Error("Expected a profile correction question.");
      expect(asked.question.expectedAnswer).toEqual([
        expect.objectContaining({ name: field, nullable: true, required: true }),
      ]);
    }

    const nonNullable = await service.performDirect(
      "profile",
      { effectiveDate: null },
      { principal: agent(userId), requestId: "profile-non-nullable-effective-date" },
    );
    if (nonNullable.status !== "needs_input")
      throw new Error("Expected an effective date question.");
    expect(nonNullable.question.expectedAnswer).toEqual([
      expect.objectContaining({ name: "effectiveDate", nullable: false, required: true }),
    ]);
    await expect(
      service.answerQuestion(nonNullable.question.id, JSON.stringify({ effectiveDate: null }), {
        principal: agent(userId),
        requestId: "profile-non-nullable-effective-date-answer",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
  });

  it("labels merchant merge source and target by their requested IDs", async () => {
    const [source] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Source merchant",
        normalizedName: `source-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    const [target] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Target merchant",
        normalizedName: `target-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!source || !target) throw new Error("Merchant merge fixtures were not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: { mergeMerchants: vi.fn() } as never,
      now: () => now,
    });
    const outcome = await service.performDirect(
      "merchant",
      {
        rationale: "Consolidate aliases.",
        sourceMerchantId: source.id,
        targetMerchantId: target.id,
      },
      { principal: agent(userId), requestId: "merchant-projection" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(outcome.review.changes[0]?.summary).toBe("Merge Source merchant into Target merchant.");
  });

  it("names the existing and replacement merchant in a rename review", async () => {
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Merchant before rename",
        normalizedName: `merchant-before-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!merchant) throw new Error("Merchant rename fixture was not created.");
    const outcome = await createFinanceActionService({
      db: database.db,
      finances: { updateMerchant: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "merchant",
      { displayName: "Merchant after rename", id: merchant.id },
      { principal: agent(userId), requestId: "merchant-rename-projection" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(outcome.review.changes[0]?.summary).toBe(
      "Rename Merchant before rename to Merchant after rename.",
    );
  });

  it("serializes concurrent changed profile proposals on their semantic target", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "concurrent-profile" };
    const [left, right] = await Promise.all([
      service.performDirect("profile", { effectiveDate: "2026-09-01", employer: "Left" }, context),
      service.performDirect("profile", { effectiveDate: "2026-09-01", employer: "Right" }, context),
    ]);
    expect([left.status, right.status]).toEqual(["pending_review", "pending_review"]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.userId, userId)),
    ).resolves.toEqual(expect.arrayContaining([{ status: "superseded" }, { status: "pending" }]));
  });

  it("reuses one pending review for concurrent exact profile proposals", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, userId));
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    });
    const input = { effectiveDate: "2026-09-02", employer: "Exact" };
    const context = { principal: agent(userId), requestId: "concurrent-exact" };
    const [left, right] = await Promise.all([
      service.performDirect("profile", input, context),
      service.performDirect("profile", input, context),
    ]);
    if (left.status !== "pending_review" || right.status !== "pending_review")
      throw new Error("Expected pending reviews.");
    expect(left.review.id).toBe(right.review.id);
  });

  it("keeps concurrent disjoint profile targets pending independently", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "concurrent-disjoint" };
    const [left, right] = await Promise.all([
      service.performDirect("profile", { effectiveDate: "2026-09-03", employer: "A" }, context),
      service.performDirect("profile", { effectiveDate: "2026-09-04", employer: "B" }, context),
    ]);
    if (left.status !== "pending_review" || right.status !== "pending_review")
      throw new Error("Expected pending reviews.");
    expect(left.review.id).not.toBe(right.review.id);
  });

  it("supersedes concurrent overlapping categorization proposals", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Overlap",
        name: "Overlap",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({ group: "Custom", name: "Overlap", slug: `overlap-${crypto.randomUUID()}`, userId })
      .returning();
    if (!account || !category) throw new Error("Overlap categorization fixtures were not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 100,
        direction: "expense",
        merchant: "Overlap",
        transactionDate: "2026-09-05",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Overlap categorization transaction was not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: {
        applyCategorizations: vi.fn(),
        validatePreparedCategorizations: vi.fn(async () => true),
      } as never,
      now: () => now,
    });
    const decision = (rationale: string) => ({
      decisions: [
        {
          categoryId: category.id,
          confidence: 1,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          learnMerchant: "suggest",
          rationale,
          transactionId: transaction.id,
        },
      ],
    });
    const context = { principal: agent(userId), requestId: "categorization-overlap" };
    await Promise.all([
      service.performDirect("categorization", decision("first"), context),
      service.performDirect("categorization", decision("second"), context),
    ]);
    const rows = await database.db
      .select({ status: financeAgentActionReviews.status })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, userId));
    expect(rows.filter((row) => row.status === "pending").length).toBeGreaterThan(0);
    expect(rows.some((row) => row.status === "superseded")).toBe(true);
  });

  it("supersedes concurrent changed budget plans for the same month", async () => {
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Custom",
        name: "Budget overlap",
        slug: `budget-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!category) throw new Error("Budget category was not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan: vi.fn() } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "budget-overlap" };
    const plan = (limit: number) => ({
      allocations: [{ categoryId: category.id, limit }],
      assumptions: [],
      goalIds: [],
      month: "2026-09",
      rationale: `Plan ${limit}`,
      replace: true,
      scenarioFingerprint: null,
    });
    await Promise.all([
      service.performDirect("budget_plan", plan(100), context),
      service.performDirect("budget_plan", plan(200), context),
    ]);
    const rows = await database.db
      .select({ status: financeAgentActionReviews.status })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, userId));
    expect(rows.some((row) => row.status === "pending")).toBe(true);
    expect(rows.some((row) => row.status === "superseded")).toBe(true);
  });

  it("prepares and applies a bucket mutation through the budget action family", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const mutateFinanceBudgetBucket = vi.fn(async (input: unknown) => ({ input }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { mutateFinanceBudgetBucket } as never,
      now: () => now,
    });

    try {
      await expect(
        service.performDirect(
          "budget_plan",
          {
            description: "Core spending",
            idempotencyKey: "bucket-action-create",
            name: "Core",
            operation: "create",
          },
          { principal: agent(userId), requestId: "bucket-action-create" },
        ),
      ).resolves.toMatchObject({ status: "applied" });
      expect(mutateFinanceBudgetBucket).toHaveBeenCalledOnce();
    } finally {
      await database.db
        .insert(executionPolicySettings)
        .values({ reviewBypassEnabled: false, userId })
        .onConflictDoUpdate({
          set: { reviewBypassEnabled: false, updatedAt: now },
          target: executionPolicySettings.userId,
        });
    }

    const queued = await service.performDirect(
      "budget_plan",
      {
        description: "Future context",
        idempotencyKey: "bucket-action-review",
        name: "Future",
        operation: "create",
      },
      { principal: agent(userId), requestId: "bucket-action-review" },
    );
    expect(queued).toMatchObject({ status: "pending_review" });
    const [review] = await database.db
      .select({ semanticTargetKeys: financeAgentActionReviews.semanticTargetKeys })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, userId))
      .orderBy(desc(financeAgentActionReviews.createdAt))
      .limit(1);
    expect(review?.semanticTargetKeys).toContain(`finance-budget-buckets:${userId}`);
  });

  it("requests bucket recovery fields when an update omits its expected version", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: { mutateFinanceBudgetBucket: vi.fn() } as never,
      now: () => now,
    });

    const result = await service.performDirect(
      "budget_plan",
      {
        bucketId: crypto.randomUUID(),
        description: "Updated context",
        operation: "update",
      },
      { principal: agent(userId), requestId: "bucket-action-missing-version" },
    );

    expect(result.status).toBe("needs_input");
    if (result.status !== "needs_input") throw new Error("Expected a recoverable bucket question.");
    expect(result.question.expectedAnswer.map((field) => field.name)).toEqual([
      "bucketId",
      "expectedVersion",
    ]);
  });

  it("keeps malformed bucket mutations in bucket-specific recovery", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: { mutateFinanceBudgetBucket: vi.fn() } as never,
      now: () => now,
    });

    const update = await service.performDirect(
      "budget_plan",
      {
        bucketId: "not-a-bucket-id",
        expectedVersion: 1,
        operation: "update",
      },
      { principal: agent(userId), requestId: "bucket-action-invalid-update" },
    );
    expect(update).toMatchObject({ status: "needs_input" });
    if (update.status !== "needs_input") throw new Error("Expected bucket update recovery.");
    expect(update.question.expectedAnswer.map((field) => field.name)).toEqual([
      "idempotencyKey",
      "bucketId",
    ]);

    const create = await service.performDirect(
      "budget_plan",
      { name: "", operation: "create" },
      { principal: agent(userId), requestId: "bucket-action-invalid-create" },
    );
    expect(create).toMatchObject({ status: "needs_input" });
    if (create.status !== "needs_input") throw new Error("Expected bucket create recovery.");
    expect(create.question.expectedAnswer.map((field) => field.name)).toEqual([
      "idempotencyKey",
      "name",
    ]);
  });

  it("applies a bypassed bucket mutation in the action transaction without nesting a writer", async () => {
    const contentionDatabase = createStatementTimedDatabase(container.getConnectionUri());
    await contentionDatabase.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const finances = createFinanceService({ db: contentionDatabase.db, now: () => now });
    const service = createFinanceActionService({
      db: contentionDatabase.db,
      finances,
      now: () => now,
    });
    const bucketInput = {
      description: "Serialized inside the action transaction",
      idempotencyKey: `bucket-action-transaction-${crypto.randomUUID()}`,
      name: `Action bucket ${crypto.randomUUID()}`,
      operation: "create" as const,
    };

    try {
      const recoveredName = `Recovered action bucket ${crypto.randomUUID()}`;
      const recoverable = await service.performDirect(
        "budget_plan",
        {
          idempotencyKey: `bucket-action-recovery-${crypto.randomUUID()}`,
          name: "",
          operation: "create",
        },
        { principal: agent(userId), requestId: "bucket-action-recovery" },
      );
      expect(recoverable).toMatchObject({ status: "needs_input" });
      if (recoverable.status !== "needs_input")
        throw new Error("Expected a recoverable bucket create question.");
      expect(recoverable.question.expectedAnswer.map((field) => field.name)).toEqual(["name"]);
      await expect(
        service.answerQuestion(recoverable.question.id, JSON.stringify({ name: recoveredName }), {
          principal: agent(userId),
          requestId: "bucket-action-recovery-answer",
        }),
      ).resolves.toMatchObject({ status: "applied" });

      const applied = await service.performDirect("budget_plan", bucketInput, {
        principal: agent(userId),
        requestId: "bucket-action-transaction",
      });
      const replayed = await service.performDirect("budget_plan", bucketInput, {
        principal: agent(userId),
        requestId: "bucket-action-transaction-replay",
      });
      expect(applied).toMatchObject({ status: "applied" });
      expect(replayed).toEqual(applied);

      const directInput = {
        description: "Direct idempotent mutation",
        idempotencyKey: `bucket-direct-${crypto.randomUUID()}`,
        name: `Direct bucket ${crypto.randomUUID()}`,
      };
      const directContext = {
        principal: user(userId),
        requestId: "bucket-direct-transaction",
      };
      const created = await finances.mutateFinanceBudgetBucket(directInput, directContext);
      await expect(finances.mutateFinanceBudgetBucket(directInput, directContext)).resolves.toEqual(
        created,
      );
      await expect(
        finances.mutateFinanceBudgetBucket(
          { ...directInput, idempotencyKey: `bucket-direct-duplicate-${crypto.randomUUID()}` },
          directContext,
        ),
      ).rejects.toThrow("already exists");
      const failedAgentInput = {
        description: "Duplicate through an agent action",
        idempotencyKey: `bucket-agent-duplicate-${crypto.randomUUID()}`,
        name: directInput.name,
        operation: "create" as const,
      };
      await expect(
        service.performDirect("budget_plan", failedAgentInput, {
          principal: agent(userId),
          requestId: "bucket-agent-duplicate-first",
        }),
      ).rejects.toThrow("already exists");
      await expect(
        service.performDirect("budget_plan", failedAgentInput, {
          principal: agent(userId),
          requestId: "bucket-agent-duplicate-retry",
        }),
      ).rejects.toThrow("already exists");
      await expect(
        contentionDatabase.db
          .select({ id: financeMutationRecords.id })
          .from(financeMutationRecords)
          .where(eq(financeMutationRecords.idempotencyKey, failedAgentInput.idempotencyKey)),
      ).resolves.toEqual([]);
      const bucket = created.buckets.find((item) => item.name === directInput.name);
      if (!bucket) throw new Error("The direct budget bucket was not created.");
      const [category] = await contentionDatabase.db
        .insert(financeCategories)
        .values({
          group: "Custom",
          name: `Direct bucket category ${crypto.randomUUID()}`,
          slug: `direct-bucket-category-${crypto.randomUUID()}`,
          userId,
        })
        .returning();
      if (!category) throw new Error("The direct budget category was not created.");
      const sourceInput = {
        description: null,
        idempotencyKey: `bucket-source-${crypto.randomUUID()}`,
        name: `Source bucket ${crypto.randomUUID()}`,
      };
      const sourceCreated = await finances.mutateFinanceBudgetBucket(sourceInput, directContext);
      const sourceBucket = sourceCreated.buckets.find((item) => item.name === sourceInput.name);
      if (!sourceBucket) throw new Error("The source budget bucket was not created.");
      const sourceAssigned = await finances.mutateFinanceBudgetBucket(
        {
          bucketId: sourceBucket.id,
          categoryIds: [category.id],
          expectedVersion: sourceBucket.version,
          idempotencyKey: `bucket-source-assign-${crypto.randomUUID()}`,
        },
        directContext,
      );
      const assignedSourceBucket = sourceAssigned.buckets.find(
        (item) => item.id === sourceBucket.id,
      );
      if (!assignedSourceBucket) throw new Error("The source budget bucket was not updated.");
      const [unmappedCategory] = await contentionDatabase.db
        .insert(financeCategories)
        .values({
          group: "Custom",
          name: `Unmapped direct category ${crypto.randomUUID()}`,
          slug: `unmapped-direct-category-${crypto.randomUUID()}`,
          userId,
        })
        .returning();
      const [unspentCategory] = await contentionDatabase.db
        .insert(financeCategories)
        .values({
          group: "Custom",
          name: `Unspent direct category ${crypto.randomUUID()}`,
          slug: `unspent-direct-category-${crypto.randomUUID()}`,
          userId,
        })
        .returning();
      const [account] = await contentionDatabase.db
        .insert(financeAccounts)
        .values({
          institution: "Direct bucket bank",
          currencyCode: "USD",
          name: "Direct bucket checking",
          ownershipShareBps: 10_000,
          ownershipType: "individual",
          provider: "manual",
          status: "manual",
          userId,
        })
        .returning();
      if (!unmappedCategory || !unspentCategory || !account)
        throw new Error("The direct bucket rollup fixtures were not created.");
      await contentionDatabase.db.insert(financeBudgets).values([
        {
          bucketId: bucket.id,
          category: category.name.toLowerCase(),
          limit: 10_000,
          month: "2026-08",
          userId,
        },
        {
          category: category.name,
          limit: 3_000,
          month: "2026-08",
          userId,
        },
        {
          category: "Unmapped direct budget",
          limit: 2_000,
          month: "2026-08",
          userId,
        },
      ]);
      await contentionDatabase.db.insert(financeTransactions).values([
        {
          accountId: account.id,
          amount: 2_500,
          categoryId: category.id,
          direction: "expense",
          merchant: "Mapped direct expense",
          transactionDate: "2026-08-17",
          userId,
        },
        {
          // Money moved between own accounts keeps its category, and is still not spending.
          accountId: account.id,
          amount: 9_000,
          categoryId: category.id,
          direction: "transfer",
          merchant: "Mapped own transfer",
          transactionDate: "2026-08-18",
          userId,
        },
        {
          accountId: account.id,
          amount: 1_000,
          categoryId: unmappedCategory.id,
          direction: "expense",
          merchant: "Unmapped direct expense",
          transactionDate: "2026-08-17",
          userId,
        },
      ]);
      const updateInput = {
        bucketId: bucket.id,
        categoryIds: [category.id, unspentCategory.id],
        description: "Direct idempotent update",
        expectedVersion: bucket.version,
        idempotencyKey: `bucket-direct-update-${crypto.randomUUID()}`,
      };
      const updated = await finances.mutateFinanceBudgetBucket(updateInput, directContext);
      await expect(finances.mutateFinanceBudgetBucket(updateInput, directContext)).resolves.toEqual(
        updated,
      );
      const updatedBucket = updated.buckets.find((item) => item.id === bucket.id);
      if (!updatedBucket) throw new Error("The direct budget bucket was not updated.");
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: assignedSourceBucket.id,
            description: "Stale source update",
            expectedVersion: assignedSourceBucket.version,
            idempotencyKey: `bucket-source-stale-${crypto.randomUUID()}`,
          },
          directContext,
        ),
      ).rejects.toThrow("changed");
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: updatedBucket.id,
            expectedVersion: updatedBucket.version,
            idempotencyKey: `bucket-direct-duplicate-rename-${crypto.randomUUID()}`,
            name: sourceInput.name,
          },
          directContext,
        ),
      ).rejects.toThrow("already exists");
      expect(updated.rollups).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ bucketId: bucket.id, budgeted: 100, spent: 25 }),
          expect.objectContaining({ bucketId: null, budgeted: 50 }),
        ]),
      );
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: crypto.randomUUID(),
            expectedVersion: 1,
            idempotencyKey: `bucket-direct-missing-${crypto.randomUUID()}`,
          },
          directContext,
        ),
      ).rejects.toThrow("not found");
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: updatedBucket.id,
            expectedVersion: bucket.version,
            idempotencyKey: `bucket-direct-stale-${crypto.randomUUID()}`,
          },
          directContext,
        ),
      ).rejects.toThrow("changed");
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: updatedBucket.id,
            categoryIds: [crypto.randomUUID()],
            expectedVersion: updatedBucket.version,
            idempotencyKey: `bucket-direct-foreign-category-${crypto.randomUUID()}`,
          },
          directContext,
        ),
      ).rejects.toThrow("belong to you");
      const cleared = await finances.mutateFinanceBudgetBucket(
        {
          bucketId: updatedBucket.id,
          categoryIds: [],
          expectedVersion: updatedBucket.version,
          idempotencyKey: `bucket-direct-clear-${crypto.randomUUID()}`,
        },
        directContext,
      );
      expect(cleared.buckets).toEqual(
        expect.arrayContaining([expect.objectContaining({ categories: [], id: updatedBucket.id })]),
      );
      const clearedBucket = cleared.buckets.find((item) => item.id === updatedBucket.id);
      if (!clearedBucket) throw new Error("The cleared budget bucket was not returned.");
      await expect(
        finances.mutateFinanceBudgetBucket(
          {
            bucketId: updatedBucket.id,
            categoryIds: [category.id],
            expectedVersion: clearedBucket.version,
            idempotencyKey: `bucket-direct-reassign-${crypto.randomUUID()}`,
          },
          directContext,
        ),
      ).resolves.toMatchObject({
        buckets: expect.arrayContaining([
          expect.objectContaining({ categories: [category.id], id: updatedBucket.id }),
        ]),
      });

      const [emptyUser] = await contentionDatabase.db
        .insert(users)
        .values({
          displayName: "Empty bucket owner",
          email: `empty-bucket-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })
        .returning();
      if (!emptyUser) throw new Error("The empty bucket owner was not created.");
      await expect(finances.listFinanceBudgetBuckets(emptyUser.id)).resolves.toEqual({
        taxonomy: null,
      });
    } finally {
      await contentionDatabase.db
        .insert(executionPolicySettings)
        .values({ reviewBypassEnabled: false, userId })
        .onConflictDoUpdate({
          set: { reviewBypassEnabled: false, updatedAt: now },
          target: executionPolicySettings.userId,
        });
      await contentionDatabase.close();
    }
  }, 15_000);

  it("supersedes a single-category budget review with a complete plan for the same month", async () => {
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Custom",
        name: "Cross variant budget",
        slug: `cross-budget-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!category) throw new Error("Budget category was not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: { createBudget: vi.fn(), setBudgetPlan: vi.fn() } as never,
      now: () => now,
    });
    const context = { principal: agent(userId), requestId: "budget-cross-variant" };
    const month = "2026-10";

    await service.performDirect(
      "budget_plan",
      { category: category.name, limit: 100, month },
      context,
    );
    await service.performDirect(
      "budget_plan",
      {
        allocations: [{ categoryId: category.id, limit: 200 }],
        assumptions: [],
        goalIds: [],
        month,
        rationale: "Replace the single allocation.",
        replace: true,
        scenarioFingerprint: null,
      },
      context,
    );

    const rows = await database.db
      .select({
        semanticTargetKeys: financeAgentActionReviews.semanticTargetKeys,
        status: financeAgentActionReviews.status,
      })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, userId));
    const monthRows = rows.filter((row) =>
      (row.semanticTargetKeys as string[]).some((key) => key.includes(month)),
    );
    expect(monthRows.filter((row) => row.status === "pending").length).toBe(1);
    expect(monthRows.some((row) => row.status === "superseded")).toBe(true);
  });

  it("supersedes a complete budget plan when a capacity input changes before approval", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Custom",
        name: "Capacity budget",
        slug: `capacity-budget-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    const [obligation] = await database.db
      .insert(financeRecurringObligations)
      .values({
        cadence: "monthly",
        confidence: 10_000,
        displayName: "Capacity obligation",
        expectedAmount: 10_000,
        amountTolerance: 0,
        kind: "bill",
        merchant: `capacity-${crypto.randomUUID()}`,
        source: "user",
        status: "active",
        userId,
      })
      .returning();
    if (!category || !obligation) throw new Error("Budget capacity fixtures were not created.");
    const setBudgetPlan = vi.fn(async () => ({ id: "capacity-plan" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan } as never,
      now: () => now,
    });
    const queued = await service.performDirect(
      "budget_plan",
      {
        allocations: [{ categoryId: category.id, limit: 100 }],
        assumptions: [],
        goalIds: [],
        month: "2026-11",
        rationale: "Use the current capacity evidence.",
        replace: true,
        scenarioFingerprint: null,
      },
      { principal: agent(userId), requestId: "capacity-budget-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    await database.db
      .update(financeRecurringObligations)
      .set({ status: "paused", updatedAt: new Date("2026-08-17T12:02:00.000Z") })
      .where(eq(financeRecurringObligations.id, obligation.id));

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "capacity-budget-approve",
      }),
    ).resolves.toMatchObject({ status: "needs_input" });
    expect(setBudgetPlan).not.toHaveBeenCalled();
  });

  it("makes each budget-plan allocation independently reviewable by category, amount, and plan count", async () => {
    const categories = await database.db
      .insert(financeCategories)
      .values([
        {
          group: "Budget review",
          name: "Budget review groceries",
          slug: `budget-review-groceries-${crypto.randomUUID()}`,
          userId,
        },
        {
          group: "Budget review",
          name: "Budget review utilities",
          slug: `budget-review-utilities-${crypto.randomUUID()}`,
          userId,
        },
      ])
      .returning();
    if (categories.length !== 2) throw new Error("Budget review categories were not created.");
    const outcome = await createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "budget_plan",
      {
        allocations: [
          { categoryId: categories[0]?.id, limit: 123.45 },
          { categoryId: categories[1]?.id, limit: 67.89 },
        ],
        assumptions: [],
        goalIds: [],
        month: "2026-12",
        rationale: "Make the plan review actionable.",
        replace: true,
        scenarioFingerprint: null,
      },
      { principal: agent(userId), requestId: "budget-plan-actionable-summary" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(outcome.review.changes).toHaveLength(2);
    expect(outcome.review.changes.map((change) => change.summary)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "Set 2026-12 Budget review groceries allocation to $123.45 (2 allocations).",
        ),
        "Set 2026-12 Budget review utilities allocation to $67.89 (2 allocations).",
      ]),
    );
  });

  it("discloses plan replacement mode and bounded existing allocation effects", async () => {
    const categories = await database.db
      .insert(financeCategories)
      .values([
        {
          group: "Replacement review",
          name: "Replacement groceries",
          slug: `replacement-groceries-${crypto.randomUUID()}`,
          userId,
        },
        {
          group: "Replacement review",
          name: "Replacement transit",
          slug: `replacement-transit-${crypto.randomUUID()}`,
          userId,
        },
      ])
      .returning();
    if (categories.length !== 2) throw new Error("Replacement review categories were not created.");
    await database.db.insert(financeBudgets).values([
      { category: "Replacement groceries", limit: 4_000, month: "2026-11", userId },
      { category: "Legacy removed category", limit: 2_500, month: "2026-11", userId },
      { category: "Third", limit: 2_000, month: "2026-11", userId },
      { category: "Fourth", limit: 1_000, month: "2026-11", userId },
    ]);
    const outcome = await createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "budget_plan",
      {
        allocations: [
          { categoryId: categories[0]?.id, limit: 123.45 },
          { categoryId: categories[1]?.id, limit: 67.89 },
        ],
        assumptions: [],
        goalIds: [],
        month: "2026-11",
        rationale: "Review replacement effects.",
        replace: true,
        scenarioFingerprint: null,
      },
      { principal: agent(userId), requestId: "budget-plan-replacement-summary" },
    );
    if (outcome.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(outcome.review.changes.map((row) => row.summary)).toEqual([
      "Change 2026-11 Replacement groceries from $40.00 to $123.45.",
      "Set 2026-11 Replacement transit allocation to $67.89 (2 allocations).",
      expect.stringMatching(/^Remove 2026-11 /),
      expect.stringMatching(/^Remove 2026-11 /),
      expect.stringMatching(/^Remove 2026-11 /),
    ]);
    expect(outcome.review.changes).toContainEqual(
      expect.objectContaining({ summary: "Remove 2026-11 Fourth allocation of $10.00." }),
    );
    const retained = await createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan: vi.fn() } as never,
      now: () => now,
    }).performDirect(
      "budget_plan",
      {
        allocations: [{ categoryId: categories[0]?.id, limit: 123.45 }],
        assumptions: [],
        goalIds: [],
        month: "2026-11",
        rationale: "Review retained allocations.",
        replace: false,
        scenarioFingerprint: null,
      },
      { principal: agent(userId), requestId: "budget-plan-retained-summary" },
    );
    if (retained.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(retained.review.changes).toContainEqual(
      expect.objectContaining({
        summary: "Keep 2026-11 Legacy removed category allocation of $25.00.",
      }),
    );
  });

  it("queues and revalidates a maximum-size budget plan with a bounded public revision", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const categories = await database.db
      .insert(financeCategories)
      .values(
        Array.from({ length: 100 }, (_, index) => ({
          group: "Maximum plan",
          name: `Maximum category ${index}`,
          slug: `maximum-plan-${crypto.randomUUID()}`,
          userId,
        })),
      )
      .returning();
    const goalsForPlan = await database.db
      .insert(goals)
      .values(
        Array.from({ length: 25 }, (_, index) => ({ title: `Maximum goal ${index}`, userId })),
      )
      .returning();
    const setBudgetPlan = vi.fn(async () => ({ id: "maximum-plan" }));
    const service = createFinanceActionService({
      db: database.db,
      finances: { setBudgetPlan } as never,
      now: () => now,
    });
    await database.db
      .insert(financeBudgets)
      .values({ category: "Older", limit: 100, month: "2026-12", userId });
    const queued = await service.performDirect(
      "budget_plan",
      {
        allocations: categories.map((category) => ({ categoryId: category.id, limit: 1 })),
        assumptions: Array.from({ length: 25 }, (_, index) => `Maximum assumption ${index}`),
        goalIds: goalsForPlan.map((goal) => goal.id),
        month: "2026-12",
        rationale: "Exercise the bounded plan-review envelope.",
        replace: true,
        scenarioFingerprint: null,
      },
      { principal: agent(userId), requestId: "maximum-budget-plan" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    const revision = queued.review.expectedRevision;
    if (!revision) throw new Error("Expected a bounded revision.");
    const principal = user(userId);
    const first = await service.readReviewManifest(queued.review.id, principal);
    expect(first.changes).toHaveLength(100);
    expect(first.approvalProof).toBeNull();
    if (!first.nextCursor) throw new Error("Expected additional sources");
    await expect(
      service.approve(queued.review.id, { principal, requestId: "missing-proof" }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(setBudgetPlan).not.toHaveBeenCalled();
    const end = await service.readReviewManifest(queued.review.id, principal, first.nextCursor);
    if (!end.approvalProof) throw new Error("Missing complete proof");
    expect(end.changes).toHaveLength(1);
    expect([...first.changes, ...end.changes]).toContainEqual(
      expect.objectContaining({ summary: "Remove 2026-12 Older allocation of $1.00." }),
    );
    expect(revision).toHaveLength(64);
    expect(revision.length).toBeLessThanOrEqual(128);
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        manifestProof: end.approvalProof,
        requestId: "maximum-budget-plan-approve",
      }),
    ).resolves.toMatchObject({ result: { id: "maximum-plan" }, status: "applied" });
    expect(setBudgetPlan).toHaveBeenCalledOnce();
  });

  it("queues, revalidates, and atomically approves a two-item evidence-backed categorization batch", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Batch evidence bank",
        name: "Batch evidence checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const categories = await database.db
      .insert(financeCategories)
      .values([
        {
          group: "Batch evidence",
          name: "Batch groceries",
          slug: `batch-groceries-${crypto.randomUUID()}`,
          userId,
        },
        {
          group: "Batch evidence",
          name: "Batch transport",
          slug: `batch-transport-${crypto.randomUUID()}`,
          userId,
        },
      ])
      .returning();
    const merchants = await database.db
      .insert(financeMerchants)
      .values([
        {
          displayName: "Batch food vendor",
          normalizedName: `batch-grocery-${crypto.randomUUID()}`,
          userId,
        },
        {
          displayName: "Batch city vendor",
          normalizedName: `batch-transport-${crypto.randomUUID()}`,
          userId,
        },
      ])
      .returning();
    if (!account || categories.length !== 2 || merchants.length !== 2)
      throw new Error("Batch categorization fixtures were not created.");
    const [groceryCategory, transportCategory] = categories;
    const [foodMerchant, cityMerchant] = merchants;
    if (!groceryCategory || !transportCategory || !foodMerchant || !cityMerchant)
      throw new Error("Batch categorization fixtures were not created.");
    const transactions = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 100,
          direction: "expense",
          merchant: foodMerchant.displayName,
          merchantId: foodMerchant.id,
          transactionDate: "2026-12-01",
          userId,
        },
        {
          accountId: account.id,
          amount: 101,
          direction: "expense",
          merchant: cityMerchant.displayName,
          merchantId: cityMerchant.id,
          transactionDate: "2026-12-02",
          userId,
        },
      ])
      .returning();
    if (transactions.length !== 2) throw new Error("Batch transactions were not created.");
    const [groceryTransaction, transportTransaction] = transactions;
    if (!groceryTransaction || !transportTransaction)
      throw new Error("Batch transactions were not created.");
    await database.db.insert(financeClassificationDecisions).values([
      ...Array.from({ length: 2 }, () => ({
        categoryId: groceryCategory.id,
        categoryName: groceryCategory.name,
        confidence: 10_000,
        merchantId: foodMerchant.id,
        outcome: "confirmed" as const,
        source: "user" as const,
        transactionId: groceryTransaction.id,
        userId,
      })),
      ...Array.from({ length: 2 }, () => ({
        categoryId: transportCategory.id,
        categoryName: transportCategory.name,
        confidence: 10_000,
        merchantId: cityMerchant.id,
        outcome: "confirmed" as const,
        source: "user" as const,
        transactionId: transportTransaction.id,
        userId,
      })),
    ]);
    const input = {
      decisions: [
        {
          categoryId: groceryCategory.id,
          confidence: 0.965,
          expectedTransactionUpdatedAt: groceryTransaction.updatedAt.toISOString(),
          learnMerchant: "suggest" as const,
          rationale: "Two user confirmations support this categorization.",
          transactionId: groceryTransaction.id,
        },
        {
          categoryId: transportCategory.id,
          confidence: 0.965,
          expectedTransactionUpdatedAt: transportTransaction.updatedAt.toISOString(),
          learnMerchant: "suggest" as const,
          rationale: "Two user confirmations support this categorization.",
          transactionId: transportTransaction.id,
        },
      ],
    };
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });

    const queued = await service.performDirect("categorization", input, {
      principal: agent(userId),
      requestId: "two-item-categorization-queue",
    });
    if (queued.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(queued.review.expectedRevision?.length ?? 0).toBeGreaterThan(0);
    expect(queued.review.expectedRevision?.length ?? 0).toBeLessThanOrEqual(128);
    expect(queued.review.changes).toHaveLength(2);
    expect(queued.review.changes.length).toBeLessThanOrEqual(100);
    expect(queued.review.sourceRefs).toHaveLength(2);
    expect(queued.review.sourceRefs.length).toBeLessThanOrEqual(100);
    expect(queued.review).not.toHaveProperty("privatePayload");

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "two-item-categorization-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({
          categoryId: financeTransactions.categoryId,
          category: financeTransactions.category,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, groceryTransaction.id)),
    ).resolves.toEqual([{ categoryId: groceryCategory.id, category: groceryCategory.name }]);
    await expect(
      database.db
        .select({
          categoryId: financeTransactions.categoryId,
          category: financeTransactions.category,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transportTransaction.id)),
    ).resolves.toEqual([{ categoryId: transportCategory.id, category: transportCategory.name }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, queued.review.id)),
    ).resolves.toEqual([{ status: "applied" }]);
  });

  it("queues a maximum-size categorization review with bounded public evidence", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Maximum categorization bank",
        name: "Maximum categorization checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Maximum categorization",
        name: "Maximum categorization category",
        slug: `maximum-categorization-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Maximum categorization fixtures were not created.");
    const transactions = await database.db
      .insert(financeTransactions)
      .values(
        Array.from({ length: 100 }, (_, index) => ({
          accountId: account.id,
          amount: index + 1,
          direction: "expense" as const,
          merchant: `Maximum vendor ${index}`,
          transactionDate: "2026-12-04",
          userId,
        })),
      )
      .returning();
    const validatePreparedCategorizations = vi.fn(async () => true);
    const service = createFinanceActionService({
      db: database.db,
      finances: { validatePreparedCategorizations } as never,
      now: () => now,
    });

    const firstTransaction = transactions[0];
    if (!firstTransaction) throw new Error("Missing first transaction");
    const scope = await previewRule(database.db, userId, {
      operation: "create",
      merchant: firstTransaction.merchant,
      category: category.name,
    });
    const queued = await service.performDirect(
      "categorization",
      {
        decisions: transactions.map((transaction) => ({
          categoryId: category.id,
          confidence: 1,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          ...(transaction.id === firstTransaction.id
            ? { learnMerchant: "always" as const, rulePreviewRevision: scope.revision }
            : { learnMerchant: "suggest" as const }),
          rationale: "Exercise the bounded categorization review envelope.",
          transactionId: transaction.id,
        })),
      },
      { principal: agent(userId), requestId: "maximum-categorization-queue" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(validatePreparedCategorizations).toHaveBeenCalledTimes(2);
    expect(queued.review.expectedRevision).toHaveLength(64);
    expect(queued.review.expectedRevision?.length ?? 0).toBeLessThanOrEqual(128);
    expect(queued.review.changes).toHaveLength(100);
    expect(queued.review.sourceRefs).toHaveLength(100);
    expect(queued.review).not.toHaveProperty("privatePayload");
    const principal = user(userId);
    const page = await service.readReviewManifest(queued.review.id, principal);
    expect(page.changes).toHaveLength(100);
    expect(page.approvalProof).toBeNull();
    await expect(
      service.approve(queued.review.id, { principal, requestId: "missing-rule-page" }),
    ).rejects.toMatchObject({ code: "conflict" });
    if (!page.nextCursor) throw new Error("Expected a rule disclosure");
    const end = await service.readReviewManifest(queued.review.id, principal, page.nextCursor);
    expect(end.changes).toEqual([
      expect.objectContaining({
        entityType: "finance_category_rule",
        summary: expect.stringContaining("future transactions"),
      }),
    ]);
    expect(end.approvalProof).toBeTruthy();
  });

  it("queues and approves a merchant merge when selected rows sort target before source", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const merchants = await database.db
      .insert(financeMerchants)
      .values([
        {
          displayName: "Merge candidate A",
          normalizedName: `merge-candidate-a-${crypto.randomUUID()}`,
          userId,
        },
        {
          displayName: "Merge candidate B",
          normalizedName: `merge-candidate-b-${crypto.randomUUID()}`,
          userId,
        },
      ])
      .returning();
    if (merchants.length !== 2) throw new Error("Merchant merge fixtures were not created.");
    const [target, source] = [...merchants].sort((left, right) => left.id.localeCompare(right.id));
    if (!source || !target) throw new Error("Merchant merge ordering fixtures were not created.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Merge test bank",
        name: "Merge test checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Merchant merge account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 100,
        direction: "expense",
        merchant: source.displayName,
        merchantId: source.id,
        transactionDate: "2026-12-03",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Merchant merge transaction was not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });

    const queued = await service.performDirect(
      "merchant",
      {
        rationale: "Consolidate duplicate merchant records.",
        sourceMerchantId: source.id,
        targetMerchantId: target.id,
      },
      { principal: agent(userId), requestId: "merchant-merge-reversed-order" },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending review.");
    expect(source.id > target.id).toBe(true);
    expect(queued.review.changes[0]?.summary).toBe(
      `Merge ${source.displayName} into ${target.displayName}.`,
    );
    expect(queued.review.expectedRevision?.length ?? 0).toBeLessThanOrEqual(128);
    expect(queued.review.sourceRefs).toHaveLength(2);
    expect(queued.review.changes).toHaveLength(1);

    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "merchant-merge-reversed-order-approve",
      }),
    ).resolves.toMatchObject({ result: { id: target.id }, status: "applied" });
    await expect(
      database.db
        .select({ merchantId: financeTransactions.merchantId })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ merchantId: target.id }]);
    await expect(
      database.db
        .select({ id: financeMerchants.id })
        .from(financeMerchants)
        .where(eq(financeMerchants.id, source.id)),
    ).resolves.toEqual([]);
  });

  it("asks only for the failed prerequisite and accepts its correction across every action family", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [foreignUser] = await database.db
      .insert(users)
      .values({
        displayName: "Question descriptor foreign owner",
        email: `question-descriptor-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!foreignUser) throw new Error("Question descriptor foreign owner was not created.");
    const owned = await seedActionCases(
      database,
      userId,
      `Descriptor owned ${crypto.randomUUID()}`,
    );
    const foreign = await seedActionCases(
      database,
      foreignUser.id,
      `Descriptor foreign ${crypto.randomUUID()}`,
    );
    const service = createFinanceActionService({
      db: database.db,
      finances: {
        applyCategorizations: vi.fn(async () => []),
        createBudget: vi.fn(async () => ({})),
        createTransaction: vi.fn(async () => ({})),
        resolveAlert: vi.fn(async () => ({})),
        setBudgetPlan: vi.fn(async () => ({})),
        setTransactionBreakdown: vi.fn(async () => ({})),
        updateIncomeStream: vi.fn(async () => ({})),
        updateMerchant: vi.fn(async () => ({})),
        updateProfile: vi.fn(async () => ({})),
        updateRecurringObligation: vi.fn(async () => ({})),
        updateTransaction: vi.fn(async () => ({})),
        validatePreparedCategorizations: vi.fn(async () => true),
      } as never,
      now: () => now,
    });
    const ownedByKind = new Map(owned.map((item) => [item.actionKind, item]));
    const ownedProfile = ownedByKind.get("profile");
    const ownedBudget = ownedByKind.get("budget_plan");
    const ownedCategorization = ownedByKind.get("categorization");
    const ownedMerchant = ownedByKind.get("merchant");
    const ownedRecurring = ownedByKind.get("recurring_obligation");
    const ownedAlert = ownedByKind.get("alert");
    const ownedTransaction = ownedByKind.get("transaction");
    const ownedBreakdown = ownedByKind.get("transaction_breakdown");
    const ownedIncome = ownedByKind.get("income_stream");
    const foreignProfile = foreign.find((item) => item.actionKind === "profile");
    if (
      !ownedProfile ||
      !ownedBudget ||
      !ownedCategorization ||
      !ownedMerchant ||
      !ownedRecurring ||
      !ownedAlert ||
      !ownedTransaction ||
      !ownedBreakdown ||
      !ownedIncome ||
      !foreignProfile
    )
      throw new Error("Question descriptor fixtures were not created.");
    const descriptor = new Map<
      SupportedActionKind,
      { fields: string[]; patch: ActionCase["input"] }
    >([
      [
        "profile",
        { fields: ["payAccountId"], patch: { payAccountId: ownedProfile.input.payAccountId } },
      ],
      [
        "budget_plan",
        { fields: ["allocations"], patch: { allocations: ownedBudget.input.allocations } },
      ],
      [
        "categorization",
        { fields: ["decisions"], patch: { decisions: ownedCategorization.input.decisions } },
      ],
      ["merchant", { fields: ["id"], patch: { id: ownedMerchant.input.id } }],
      ["recurring_obligation", { fields: ["id"], patch: { id: ownedRecurring.input.id } }],
      ["alert", { fields: ["id"], patch: { id: ownedAlert.input.id } }],
      ["transaction", { fields: ["id"], patch: { id: ownedTransaction.input.id } }],
      ["transaction_breakdown", { fields: ["id"], patch: { id: ownedBreakdown.input.id } }],
      ["income_stream", { fields: ["id"], patch: { id: ownedIncome.input.id } }],
    ]);

    for (const foreignCase of foreign) {
      const expected = descriptor.get(foreignCase.actionKind);
      if (!expected) throw new Error("Question descriptor case was not configured.");
      const input =
        foreignCase.actionKind === "transaction_breakdown"
          ? { ...ownedBreakdown.input, id: foreignCase.foreignInput.id }
          : foreignCase.foreignInput;
      const asked = await service.performDirect(foreignCase.actionKind, input, {
        principal: agent(userId),
        requestId: `question-descriptor-${foreignCase.actionKind}`,
      });
      if (asked.status !== "needs_input")
        throw new Error("Expected a recoverable Finance question.");
      expect(asked.question.expectedAnswer.map((field) => field.name)).toEqual(expected.fields);
      await expect(
        service.answerQuestion(asked.question.id, JSON.stringify(expected.patch), {
          principal: agent(userId),
          requestId: `question-descriptor-answer-${foreignCase.actionKind}`,
        }),
      ).resolves.toMatchObject({
        status: "applied",
      });
    }

    const [foreignGoal] = await database.db
      .insert(goals)
      .values({ title: "Foreign descriptor goal", userId: foreignUser.id })
      .returning();
    if (!foreignGoal) throw new Error("Foreign descriptor goal was not created.");
    const extraCases = [
      {
        actionKind: "profile" as const,
        fields: ["grossAnnualIncome"],
        input: { effectiveDate: "2026-12-03", grossAnnualIncome: "invalid" },
        patch: { grossAnnualIncome: 75_000 },
      },
      {
        actionKind: "budget_plan" as const,
        fields: ["goalIds"],
        input: { ...ownedBudget.input, goalIds: [foreignGoal.id] },
        patch: { goalIds: [] },
      },
      {
        actionKind: "categorization" as const,
        fields: ["decisions"],
        input: {
          decisions: (ownedCategorization.input.decisions as Array<Record<string, unknown>>).map(
            (decision) => ({
              ...decision,
              expectedTransactionUpdatedAt: "2020-01-01T00:00:00.000Z",
            }),
          ),
        },
        patch: { decisions: ownedCategorization.input.decisions },
      },
      {
        actionKind: "transaction" as const,
        fields: ["accountId"],
        input: {
          accountId: foreignProfile.input.payAccountId,
          amount: 1,
          date: "2026-09-01",
          direction: "expense",
          merchant: "Descriptor account correction",
        },
        patch: { accountId: ownedProfile.input.payAccountId },
      },
      {
        actionKind: "transaction" as const,
        fields: ["notes"],
        input: { id: ownedTransaction.input.id, notes: 42 },
        patch: { notes: "Corrected descriptor note." },
      },
    ];
    for (const item of extraCases) {
      const asked = await service.performDirect(item.actionKind, item.input, {
        principal: agent(userId),
        requestId: `question-descriptor-extra-${item.fields[0]}`,
      });
      if (asked.status !== "needs_input")
        throw new Error("Expected a recoverable Finance question.");
      expect(asked.question.expectedAnswer.map((field) => field.name)).toEqual(item.fields);
      await expect(
        service.answerQuestion(asked.question.id, JSON.stringify(item.patch), {
          principal: agent(userId),
          requestId: `question-descriptor-extra-answer-${item.fields[0]}`,
        }),
      ).resolves.toMatchObject({
        status: "applied",
      });
    }

    await database.db.insert(financeProfiles).values({
      effectiveDate: "2026-08-01",
      expectedNetPay: 500,
      payFrequency: "monthly",
      userId,
    });
    const capacityAsked = await service.performDirect("budget_plan", ownedBudget.input, {
      principal: agent(userId),
      requestId: "question-descriptor-capacity",
    });
    if (capacityAsked.status !== "needs_input") throw new Error("Expected a capacity question.");
    expect(capacityAsked.question.expectedAnswer.map((field) => field.name)).toEqual([
      "acknowledgeOverAllocation",
    ]);
    await expect(
      service.answerQuestion(
        capacityAsked.question.id,
        JSON.stringify({ acknowledgeOverAllocation: true }),
        { principal: agent(userId), requestId: "question-descriptor-capacity-answer" },
      ),
    ).resolves.toMatchObject({ status: "applied" });
  });

  it("reuses a pending question only for the same requesting agent", async () => {
    const service = createFinanceActionService({
      db: database.db,
      finances: { updateProfile: vi.fn() } as never,
      now: () => now,
    });
    const input = { effectiveDate: "2026-12-04", grossAnnualIncome: "invalid" };
    const first = await service.performDirect("profile", input, {
      principal: agent(userId, "question-agent-one"),
      requestId: "question-fingerprint-first",
    });
    const repeated = await service.performDirect("profile", input, {
      principal: agent(userId, "question-agent-one"),
      requestId: "question-fingerprint-repeat",
    });
    const independent = await service.performDirect("profile", input, {
      principal: agent(userId, "question-agent-two"),
      requestId: "question-fingerprint-independent",
    });
    if (
      first.status !== "needs_input" ||
      repeated.status !== "needs_input" ||
      independent.status !== "needs_input"
    )
      throw new Error("Expected recoverable Finance questions.");
    expect(repeated.question.id).toBe(first.question.id);
    expect(independent.question.id).not.toBe(first.question.id);
  });

  it("turns missing owned targets into bounded candidate questions across action families", async () => {
    const missingId = crypto.randomUUID();
    const actions = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const sourceRefs = [
      {
        accountId: null,
        provider: "local" as const,
        remoteId: "missing-evidence",
        revision: null,
        sourceType: "local" as const,
      },
    ];
    const cases: Array<{ actionKind: SupportedActionKind; input: Record<string, unknown> }> = [
      { actionKind: "profile", input: { effectiveDate: "2026-12-10", payAccountId: missingId } },
      {
        actionKind: "budget_plan",
        input: {
          allocations: [{ categoryId: missingId, limit: 10 }],
          month: "2026-12",
          rationale: "Missing category.",
        },
      },
      {
        actionKind: "categorization",
        input: {
          decisions: [
            {
              categoryId: missingId,
              confidence: 1,
              expectedTransactionUpdatedAt: now.toISOString(),
              learnMerchant: "suggest",
              rationale: "Missing transaction.",
              transactionId: missingId,
            },
          ],
        },
      },
      { actionKind: "merchant", input: { displayName: "Missing", id: missingId } },
      {
        actionKind: "merchant",
        input: {
          rationale: "Missing merchants.",
          sourceMerchantId: missingId,
          targetMerchantId: crypto.randomUUID(),
        },
      },
      {
        actionKind: "recurring_obligation",
        input: { id: missingId, expectedRevision: 1, status: "paused" },
      },
      { actionKind: "alert", input: { action: "resolve", id: missingId } },
      { actionKind: "transaction", input: { id: missingId, notes: "Missing" } },
      {
        actionKind: "transaction",
        input: {
          accountId: missingId,
          amount: 10,
          date: "2026-12-10",
          direction: "expense",
          merchant: "Missing account",
        },
      },
      {
        actionKind: "transaction_breakdown",
        input: {
          allocations: [{ amount: 10, categoryId: missingId, rationale: "Missing." }],
          expectedTransactionUpdatedAt: now.toISOString(),
          id: missingId,
          rationale: "Missing transaction.",
        },
      },
      {
        actionKind: "income_stream",
        input: { id: missingId, expectedRevision: 1, status: "paused" },
      },
      {
        actionKind: "reimbursement",
        input: {
          allocationId: missingId,
          dueDate: null,
          evidence: { sourceRefs, summary: "Missing allocation." },
          expectedAmount: 10,
          operation: "create",
          payer: null,
          rationale: "Missing allocation.",
        },
      },
      {
        actionKind: "reimbursement",
        input: {
          expectedRevision: 1,
          evidence: { sourceRefs, summary: "Missing reimbursement." },
          operation: "cancel",
          rationale: "Missing reimbursement.",
          reimbursementId: missingId,
        },
      },
      {
        actionKind: "reimbursement",
        input: {
          amount: 10,
          creditTransactionId: crypto.randomUUID(),
          evidence: { sourceRefs, summary: "Missing match." },
          expectedRevision: 1,
          operation: "match_credit",
          rationale: "Missing reimbursement.",
          reimbursementId: missingId,
        },
      },
    ];

    for (const item of cases) {
      await expect(
        actions.prepareMaintenanceCandidateDraft(item.actionKind, item.input, userId),
      ).resolves.toMatchObject({ actionKind: "question", disposition: "question" });
    }
  });

  it("requires agent transaction categories to satisfy categorization evidence before applying", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Transaction authority bank",
        name: "Transaction authority checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Test",
        name: "Transaction authority category",
        slug: `transaction-authority-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({
        displayName: "Authority Grocer",
        normalizedName: `authority-grocer-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category || !merchant) throw new Error("Authority fixtures were not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 600,
        direction: "expense",
        merchant: "Authority Grocer",
        merchantId: merchant.id,
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Authority transaction was not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });

    await expect(
      service.performDirect(
        "transaction",
        {
          category: category.name,
          confidence: 0.1,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          id: transaction.id,
          rationale: "One weak observation is not enough evidence.",
        },
        { principal: agent(userId), requestId: "agent-transaction-low-confidence" },
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "candidate" })
      .where(eq(financeTransactions.id, transaction.id));
    await expect(
      service.performDirect(
        "transaction",
        {
          category: category.name,
          confidence: 0.965,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          id: transaction.id,
          rationale: "Evidence cannot override an ambiguous transfer.",
        },
        { principal: agent(userId), requestId: "agent-transaction-candidate-transfer" },
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "not_applicable", updatedAt: transaction.updatedAt })
      .where(eq(financeTransactions.id, transaction.id));
    await database.db.insert(financeClassificationDecisions).values([
      {
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: merchant.id,
        outcome: "confirmed",
        rationale: "Person-confirmed authority evidence.",
        source: "user",
        transactionId: transaction.id,
        userId,
      },
      {
        categoryId: category.id,
        categoryName: category.name,
        confidence: 10_000,
        merchantId: merchant.id,
        outcome: "confirmed",
        rationale: "Second person-confirmed authority evidence.",
        source: "user",
        transactionId: transaction.id,
        userId,
      },
    ]);
    const rationale = "Two confirmed observations support a permanent rule.";
    await expect(
      service.performDirect(
        "transaction",
        {
          category: category.name,
          confidence: 0.965,
          expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
          id: transaction.id,
          learnMerchant: true,
          rulePreviewRevision: (
            await previewRule(database.db, userId, {
              operation: "create",
              merchant: transaction.merchant,
              category: category.name,
            })
          ).revision,
          rationale,
        },
        { principal: agent(userId), requestId: "agent-transaction-permanent-rule" },
      ),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({
          categoryRationale: financeTransactions.categoryRationale,
          categorySource: financeTransactions.categorySource,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ categoryRationale: rationale, categorySource: "agent" }]);
  });

  it("applies server-validated merchant-rule transaction updates through bypass and human approval", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Merchant rule basis bank",
        name: "Merchant rule basis checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Merchant rule basis",
        name: "Merchant rule basis category",
        slug: `merchant-rule-basis-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Merchant rule basis fixtures were not created.");
    await database.db.insert(financeCategoryRules).values({
      category: category.name,
      merchantNormalized: "merchant rule vendor",
      userId,
    });
    const transactions = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 1200,
          direction: "expense",
          merchant: "Merchant Rule Vendor #1234",
          transactionDate: "2026-12-13",
          userId,
        },
        {
          accountId: account.id,
          amount: 3400,
          direction: "expense",
          merchant: "Merchant Rule Vendor #5678",
          transactionDate: "2026-12-14",
          userId,
        },
      ])
      .returning();
    if (transactions.length !== 2)
      throw new Error("Merchant rule basis transactions were not created.");
    const [bypassTransaction, approvalTransaction] = transactions;
    if (!bypassTransaction || !approvalTransaction)
      throw new Error("Merchant rule basis transactions were not created.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const proposal = (transaction: (typeof transactions)[number]) => ({
      category: category.name,
      confidence: 1,
      expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
      id: transaction.id,
      rationale: "The approved merchant rule matches this transaction.",
      suggestionBasis: "merchant_rule" as const,
    });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const bypass = await service.performDirect("transaction", proposal(bypassTransaction), {
      principal: agent(userId),
      requestId: "merchant-rule-bypass",
    });
    expect(bypass).toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ categorySource: financeTransactions.categorySource })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, bypassTransaction.id)),
    ).resolves.toEqual([{ categorySource: "rule" }]);

    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    await database.db
      .update(financeTransactions)
      .set({ notes: "Private existing text", updatedAt: approvalTransaction.updatedAt })
      .where(eq(financeTransactions.id, approvalTransaction.id));
    const queued = await service.performDirect(
      "transaction",
      { ...proposal(approvalTransaction), notes: null },
      {
        principal: agent(userId),
        requestId: "merchant-rule-queue",
      },
    );
    if (queued.status !== "pending_review") throw new Error("Expected a pending Finance review.");
    expect(queued.review.changes.map((change) => change.summary)).toEqual([
      expect.stringContaining(category.name),
      expect.stringContaining("Clear the private note"),
    ]);
    expect(JSON.stringify(queued.review)).not.toContain("Private existing text");
    await expect(
      service.approve(queued.review.id, {
        principal: user(userId),
        requestId: "merchant-rule-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
    await expect(
      database.db
        .select({ categorySource: financeTransactions.categorySource })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, approvalTransaction.id)),
    ).resolves.toEqual([{ categorySource: "rule" }]);
    expect(
      (
        await database.db.query.financeTransactions.findFirst({
          where: eq(financeTransactions.id, approvalTransaction.id),
        })
      )?.notes,
    ).toBeNull();
    await expect(
      database.db
        .select({ actorId: auditEvents.actorId, actorType: auditEvents.actorType })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, "merchant-rule-approve")),
    ).resolves.toContainEqual({ actorId: "finance-agent", actorType: "agent" });

    const [withoutRule] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 5600,
        direction: "expense",
        merchant: "Merchant Rule Missing Vendor",
        transactionDate: "2026-12-15",
        userId,
      })
      .returning();
    if (!withoutRule) throw new Error("Missing merchant rule transaction was not created.");
    await expect(
      service.performDirect(
        "transaction",
        {
          ...proposal(withoutRule),
          suggestionBasis: "merchant_rule",
        },
        { principal: agent(userId), requestId: "merchant-rule-missing" },
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
  });

  it("resumes a human answer with the requesting agent authority and audits the responder", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Responder bank",
        name: "Responder checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Responder account was not created.");
    const asked = await createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    }).performDirect(
      "profile",
      {
        effectiveDate: "2026-08-17",
        employer: "Responder employer",
        payAccountId: "00000000-0000-4000-8000-000000000000",
      },
      { principal: agent(userId), requestId: "agent-asks-question" },
    );
    if (asked.status !== "needs_input") throw new Error("Expected an agent question.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    await expect(
      service.answerQuestion(asked.question.id, JSON.stringify({ payAccountId: account.id }), {
        principal: user(userId),
        requestId: "human-supplies-evidence",
      }),
    ).resolves.toMatchObject({ status: "pending_review" });
    await expect(
      database.db
        .select({
          action: auditEvents.action,
          actorId: auditEvents.actorId,
          actorType: auditEvents.actorType,
        })
        .from(auditEvents)
        .where(eq(auditEvents.entityId, asked.question.id)),
    ).resolves.toContainEqual(
      expect.objectContaining({
        action: "finance.question_answered",
        actorId: userId,
        actorType: "user",
      }),
    );
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const secondQuestion = await service.performDirect(
      "profile",
      {
        effectiveDate: "2026-08-18",
        employer: "Responder employer",
        payAccountId: "00000000-0000-4000-8000-000000000000",
      },
      { principal: agent(userId), requestId: "agent-asks-question-bypass-on" },
    );
    if (secondQuestion.status !== "needs_input")
      throw new Error("Expected a second agent question.");
    await expect(
      service.answerQuestion(
        secondQuestion.question.id,
        JSON.stringify({ payAccountId: account.id }),
        {
          principal: user(userId),
          requestId: "human-supplies-evidence-bypass-on",
        },
      ),
    ).resolves.toMatchObject({ status: "applied" });
  });

  it("resolves a maintenance expense reimbursement answer through the bounded answer object", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Question reimbursement bank",
        name: "Question reimbursement checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: "Dining",
        slug: `question-reimbursement-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Question reimbursement fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 31_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Dinner House",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Question reimbursement expense failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 31_000,
        categoryId: category.id,
        rationale: "Original dinner allocation",
        transactionId: expense.id,
        treatment: "personal",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Question reimbursement allocation failed.");
    const source = {
      accountId: account.id,
      provider: "local" as const,
      remoteId: expense.id,
      revision: expense.updatedAt.toISOString(),
      sourceType: "finance_transaction" as const,
    };
    const [stored] = await database.db
      .insert(financeAgentActionReviews)
      .values({
        actionKind: "question",
        expectedRevision: "maintenance-question",
        fingerprint: `maintenance-reimbursement-${crypto.randomUUID()}`,
        privatePayload: {
          candidate: { allocationIds: [allocation.id], transactionId: expense.id },
          maintenanceAnswerAuthority: "same_user_finances_write",
          original: { actionKind: "reimbursement", input: { operation: "answer_question" } },
          question: {
            actionKind: "reimbursement",
            choices: [],
            expectedAnswer: [{ name: "answer", required: true, type: "object" }],
            id: "pending",
            prompt: "Is this expense personal or reimbursable?",
            sourceRefs: [source],
            why: "Large dinner needs confirmation.",
          },
        },
        requestingAgentId: "finance-maintenance",
        safeChanges: [
          { entityId: expense.id, entityType: "finance_transaction", summary: "Classify expense." },
        ],
        semanticTargetKeys: [`transaction:${expense.id}`],
        sourceRefs: [source],
        userId,
      })
      .returning();
    if (!stored) throw new Error("Question reimbursement row failed.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });

    await expect(
      service.answerQuestion(
        stored.id,
        JSON.stringify({
          answer: {
            amount: 220,
            dueDate: null,
            kind: "reimbursable",
            payer: "Alex",
            rationale: "Alex agreed to pay their share.",
          },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "maintenance-answer" },
      ),
    ).resolves.toMatchObject({
      result: { personalAmount: 90, reimbursementAmount: 220 },
      status: "applied",
    });
    await expect(
      database.db
        .select({
          amount: financeTransactionAllocations.amount,
          treatment: financeTransactionAllocations.treatment,
        })
        .from(financeTransactionAllocations)
        .where(
          and(
            eq(financeTransactionAllocations.transactionId, expense.id),
            eq(financeTransactionAllocations.state, "active"),
          ),
        )
        .orderBy(financeTransactionAllocations.allocationOrder),
    ).resolves.toEqual([
      { amount: 9_000, treatment: "personal" },
      { amount: 22_000, treatment: "reimbursable" },
    ]);
    const cases = await database.db
      .select({
        expectedAmount: financeReimbursements.expectedAmount,
        payer: financeReimbursements.payer,
      })
      .from(financeReimbursements)
      .where(eq(financeReimbursements.userId, userId));
    expect(cases).toContainEqual({ expectedAmount: 22_000, payer: "Alex" });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, stored.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    await expect(
      database.db
        .select({ id: financeReimbursementMatches.id })
        .from(financeReimbursementMatches)
        .where(eq(financeReimbursementMatches.userId, userId)),
    ).resolves.toEqual([]);
    const [currentExpense] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, expense.id));
    const [activeReimbursableAllocation] = await database.db
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.transactionId, expense.id),
          eq(financeTransactionAllocations.state, "active"),
          eq(financeTransactionAllocations.treatment, "reimbursable"),
        ),
      );
    if (!currentExpense || !activeReimbursableAllocation)
      throw new Error("Expected the active reimbursement case fixture.");
    const duplicateQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: {
        allocationIds: [activeReimbursableAllocation.id],
        transactionId: currentExpense.id,
      },
      transaction: currentExpense,
      userId,
    });
    await expect(
      service.answerQuestion(
        duplicateQuestion.id,
        JSON.stringify({
          answer: { kind: "entirely_personal", rationale: "Changed my mind." },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "active-case-personal" },
      ),
    ).resolves.toMatchObject({ question: { id: duplicateQuestion.id }, status: "needs_input" });
    await expect(
      database.db
        .select({ id: financeReimbursements.id })
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, activeReimbursableAllocation.id)),
    ).resolves.toHaveLength(1);
  });

  it.each(["received", "partially_cancelled", "replaced", "linked"] as const)(
    "keeps an expense question from replacing a reserved purchase (%s)",
    async (kind) => {
      const db = database.db;
      const [account] = await db
        .insert(financeAccounts)
        .values({
          institution: "Bank",
          name: "Checking",
          provider: "manual",
          status: "manual",
          currencyCode: "USD",
          userId,
        })
        .returning();
      const [category] = await db
        .insert(financeCategories)
        .values({
          name: `Shared ${kind}`,
          group: "Spending",
          slug: `shared-${crypto.randomUUID()}`,
          userId,
        })
        .returning();
      if (!account || !category) throw new Error("Account unavailable.");
      const posting = {
        userId,
        accountId: account.id,
        categoryId: category.id,
        amount: 10000,
        merchant: "Train",
        transactionDate: "2026-08-17",
        currencyCode: "USD",
      };
      const [expense, credit] = await db
        .insert(financeTransactions)
        .values([
          { ...posting, direction: "expense" },
          { ...posting, direction: "income" },
        ])
        .returning();
      if (!expense || !credit) throw new Error("Source unavailable.");
      const allocationInput = {
        amount: 10000,
        userId,
        categoryId: category.id,
        allocationOrder: 0,
        transactionId: expense.id,
        treatment: "reimbursable" as const,
      };
      const [original] = await db
        .insert(financeTransactionAllocations)
        .values(allocationInput)
        .returning();
      if (!original) throw new Error("No allocation.");
      let selected = original;
      if (kind === "linked") {
        const [event] = await db
          .insert(financeEconomicEvents)
          .values({ userId, kind: "refund", stableKey: expense.id })
          .returning();
        if (!event) throw new Error("No event.");
        await db.insert(financeTransactionRelationships).values({
          userId,
          economicEventId: event.id,
          relationship: "refund",
          transactionIds: [expense.id, credit.id],
          rationale: "Returned ticket",
          provenance: { actorId: userId, actorType: "user", requestId: crypto.randomUUID() },
        });
      } else {
        const partial = kind === "partially_cancelled";
        const receivedAmount = partial ? 5000 : 10000;
        const [claim] = await db
          .insert(financeReimbursements)
          .values({
            userId,
            allocationId: original.id,
            expectedAmount: 10000,
            receivedAmount,
            status: partial ? "cancelled" : "received",
            cancelledAt: partial ? now : null,
            rationale: "Refunded",
          })
          .returning();
        if (!claim) throw new Error("No reimbursement.");
        await db.insert(financeReimbursementMatches).values({
          userId,
          reimbursementId: claim.id,
          creditTransactionId: credit.id,
          amount: receivedAmount,
          rationale: "Returned",
        });
        if (kind === "replaced") {
          await db
            .update(financeTransactionAllocations)
            .set({ state: "invalidated", invalidatedAt: now })
            .where(eq(financeTransactionAllocations.id, original.id));
          const [next] = await db
            .insert(financeTransactionAllocations)
            .values(allocationInput)
            .returning();
          if (!next) throw new Error("No replacement.");
          selected = next;
        }
      }
      const candidate = { allocationIds: [selected.id], transactionId: expense.id };
      const question = await storeReimbursementQuestion(database, {
        userId,
        accountId: account.id,
        transaction: expense,
        candidate,
      });
      const service = createFinanceActionService({
        db,
        finances: createFinanceService({ db, now: () => now }),
        now: () => now,
      });
      await expect(reimbursementAnswerContext(db, userId, candidate)).resolves.toBeUndefined();
      await expect(
        service.answerQuestion(
          question.id,
          JSON.stringify({
            answer: {
              kind: "reimbursable",
              amount: 100,
              payer: "Alex",
              dueDate: null,
              rationale: "Shared ride",
            },
          }),
          { principal: user(userId), requestId: crypto.randomUUID() },
        ),
      ).resolves.toMatchObject({ status: "needs_input" });
      expect(
        await db.query.financeTransactionAllocations.findFirst({
          where: eq(financeTransactionAllocations.id, selected.id),
        }),
      ).toMatchObject({ state: "active" });
    },
  );

  it("keeps stale and contradictory maintenance reimbursement evidence recoverable", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Reimbursement recovery bank",
        name: "Reimbursement recovery checking",
        currencyCode: "USD",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Recovery dining ${crypto.randomUUID()}`,
        slug: `recovery-dining-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Reimbursement recovery fixture failed.");
    const makeExpense = async (amount: number, allocations: number[]) => {
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: "Recovery dinner",
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!transaction) throw new Error("Recovery expense was not created.");
      const rows = await database.db
        .insert(financeTransactionAllocations)
        .values(
          allocations.map((allocationAmount, allocationOrder) => ({
            allocationOrder,
            amount: allocationAmount,
            categoryId: category.id,
            transactionId: transaction.id,
            treatment: "personal" as const,
            userId,
          })),
        )
        .returning();
      return { allocations: rows, transaction };
    };
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const answer = (questionId: string, value: Record<string, unknown>, requestId: string) =>
      service.answerQuestion(questionId, JSON.stringify(value), {
        principal: agent(userId, "maintenance-answerer"),
        requestId,
      });
    const single = await makeExpense(10_000, [10_000]);
    const [singleAllocation] = single.allocations;
    if (!singleAllocation) throw new Error("Single-allocation expense fixture failed.");
    const store = (candidate: Record<string, unknown>, source?: MaterialSourceReference) =>
      storeReimbursementQuestion(database, {
        accountId: account.id,
        candidate,
        ...(source ? { source } : {}),
        transaction: single.transaction,
        userId,
      });

    const incomplete = await store({ transactionId: single.transaction.id });
    await expect(answer(incomplete.id, {}, "reimbursement-incomplete")).resolves.toMatchObject({
      status: "needs_input",
    });
    const invalidTransaction = await store({});
    await expect(
      answer(invalidTransaction.id, { answer: { kind: "not_sure" } }, "reimbursement-no-id"),
    ).resolves.toMatchObject({ status: "needs_input" });
    const missingCase = await store({
      reimbursementIds: [crypto.randomUUID()],
      transactionId: single.transaction.id,
    });
    await expect(
      answer(missingCase.id, { answer: { kind: "not_sure" } }, "reimbursement-missing-case"),
    ).resolves.toMatchObject({ status: "needs_input" });
    const missingTransaction = await store({ transactionId: crypto.randomUUID() });
    await expect(
      answer(
        missingTransaction.id,
        { answer: { kind: "not_sure" } },
        "reimbursement-missing-transaction",
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    const staleSource = await store(
      { allocationIds: [singleAllocation.id], transactionId: single.transaction.id },
      {
        accountId: account.id,
        provider: "local",
        remoteId: single.transaction.id,
        revision: "stale-revision",
        sourceType: "finance_transaction",
      },
    );
    await expect(
      answer(staleSource.id, { answer: { kind: "not_sure" } }, "reimbursement-stale-source"),
    ).resolves.toMatchObject({ status: "needs_input" });
    const wrongExpenseAnswer = await store({
      allocationIds: [singleAllocation.id],
      transactionId: single.transaction.id,
    });
    await expect(
      answer(
        wrongExpenseAnswer.id,
        { answer: { kind: "not_reimbursement", rationale: "This is income." } },
        "reimbursement-wrong-expense-answer",
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    const changedAllocation = await store({
      allocationIds: [crypto.randomUUID()],
      transactionId: single.transaction.id,
    });
    await expect(
      answer(
        changedAllocation.id,
        { answer: { kind: "entirely_personal", rationale: "Personal." } },
        "reimbursement-changed-allocation",
      ),
    ).resolves.toMatchObject({ status: "needs_input" });

    const split = await makeExpense(10_000, [4_000, 6_000]);
    const splitQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: {
        allocationIds: split.allocations.map((item) => item.id),
        transactionId: split.transaction.id,
      },
      transaction: split.transaction,
      userId,
    });
    await expect(
      answer(
        splitQuestion.id,
        { answer: { kind: "entirely_personal", rationale: "Personal." } },
        "reimbursement-split-allocation",
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    const excessive = await store({
      allocationIds: [singleAllocation.id],
      transactionId: single.transaction.id,
    });
    await expect(
      answer(
        excessive.id,
        {
          answer: {
            amount: 101,
            dueDate: null,
            kind: "reimbursable",
            payer: "Alex",
            rationale: "Too much.",
          },
        },
        "reimbursement-excessive",
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    const unsupported = await store({ transactionId: single.transaction.id });
    await expect(
      answer(unsupported.id, { answer: { kind: "not_sure" } }, "reimbursement-unsupported"),
    ).resolves.toMatchObject({ status: "needs_input" });

    await database.db
      .update(financeTransactionAllocations)
      .set({ treatment: "reimbursable" })
      .where(eq(financeTransactionAllocations.id, singleAllocation.id));
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        allocationId: singleAllocation.id,
        evidence: { sourceRefs: [], summary: "Dinner receipt" },
        expectedAmount: 10_000,
        payer: "Alex",
        rationale: "Alex owes dinner money.",
        userId,
      })
      .returning();
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 10_000,
        direction: "income",
        merchant: "Alex repayment",
        transactionDate: "2026-08-18",
        userId,
      })
      .returning();
    if (!reimbursement || !credit) throw new Error("Direct reconciliation fixture failed.");
    const directEvidence = {
      sourceRefs: [
        {
          accountId: account.id,
          provider: "local" as const,
          remoteId: credit.id,
          revision: credit.updatedAt.toISOString(),
          sourceType: "finance_transaction" as const,
        },
      ],
      summary: "Posted repayment credit.",
    };
    const matched = await service.performDirect(
      "reimbursement",
      {
        amount: 50,
        creditTransactionId: credit.id,
        evidence: directEvidence,
        expectedRevision: reimbursement.revision,
        operation: "match_credit",
        rationale: "Match half of the repayment.",
        reimbursementId: reimbursement.id,
      },
      { principal: agent(userId), requestId: "direct-reimbursement-match" },
    );
    expect(matched).toMatchObject({ status: "applied" });
    if (matched.status !== "applied" || typeof matched.result !== "object" || !matched.result)
      throw new Error("Expected a direct reimbursement match.");
    const revision = (matched.result as { revision: number }).revision;
    await expect(
      service.performDirect(
        "reimbursement",
        {
          evidence: {
            sourceRefs: [
              {
                accountId: account.id,
                provider: "local",
                remoteId: single.transaction.id,
                revision: single.transaction.updatedAt.toISOString(),
                sourceType: "finance_transaction",
              },
            ],
            summary: "Cancel remaining balance.",
          },
          expectedRevision: revision,
          operation: "cancel",
          rationale: "The remaining balance was forgiven.",
          reimbursementId: reimbursement.id,
        },
        { principal: agent(userId), requestId: "direct-reimbursement-cancel" },
      ),
    ).resolves.toMatchObject({ result: { status: "cancelled" }, status: "applied" });
  });

  it("keeps uncertain answers recoverable, records personal evidence, and queues bypass-off answers", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Question choices bank",
        name: "Question choices checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Question choices ${crypto.randomUUID()}`,
        slug: `question-choices-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Question choice fixture failed.");
    const createExpense = async (amount: number) => {
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: "Question dinner",
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!transaction) throw new Error("Question choice expense failed.");
      const [allocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount,
          categoryId: category.id,
          transactionId: transaction.id,
          treatment: "personal",
          userId,
        })
        .returning();
      if (!allocation) throw new Error("Question choice allocation failed.");
      return { allocation, transaction };
    };
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));

    const uncertain = await createExpense(10_000);
    const uncertainQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: {
        allocationIds: [uncertain.allocation.id],
        transactionId: uncertain.transaction.id,
      },
      transaction: uncertain.transaction,
      userId,
    });
    await expect(
      service.answerQuestion(
        uncertainQuestion.id,
        JSON.stringify({ answer: { kind: "not_sure" } }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "uncertain-answer" },
      ),
    ).resolves.toMatchObject({ question: { id: uncertainQuestion.id }, status: "needs_input" });
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, uncertainQuestion.id)),
    ).resolves.toEqual([{ status: "pending" }]);
    const agentOwnedQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: {
        allocationIds: [uncertain.allocation.id],
        transactionId: uncertain.transaction.id,
      },
      maintenanceAnswerAuthority: false,
      requestingAgentId: "answer-owner",
      transaction: uncertain.transaction,
      userId,
    });
    await expect(
      service.answerQuestion(
        agentOwnedQuestion.id,
        JSON.stringify({ answer: { kind: "not_sure" } }),
        { principal: agent(userId, "other-agent"), requestId: "cross-agent-question" },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    const [otherUser] = await database.db
      .insert(users)
      .values({
        displayName: "Other reimbursement owner",
        email: `other-reimbursement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!otherUser) throw new Error("Cross-user fixture failed.");
    await expect(
      service.answerQuestion(
        agentOwnedQuestion.id,
        JSON.stringify({ answer: { kind: "not_sure" } }),
        { principal: agent(otherUser.id, "answer-owner"), requestId: "cross-user-question" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const personal = await createExpense(12_000);
    const personalQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: {
        allocationIds: [personal.allocation.id],
        transactionId: personal.transaction.id,
      },
      transaction: personal.transaction,
      userId,
    });
    const personalAnswer = JSON.stringify({
      answer: { kind: "entirely_personal", rationale: "This was my own meal." },
    });
    await expect(
      service.answerQuestion(personalQuestion.id, personalAnswer, {
        principal: agent(userId, "maintenance-answerer"),
        requestId: "personal-answer",
      }),
    ).resolves.toMatchObject({ result: { disposition: "entirely_personal" }, status: "applied" });
    await expect(
      service.answerQuestion(personalQuestion.id, personalAnswer, {
        principal: agent(userId, "maintenance-answerer"),
        requestId: "personal-answer-replay",
      }),
    ).resolves.toMatchObject({ result: { disposition: "entirely_personal" }, status: "applied" });
    await expect(
      service.answerQuestion(
        personalQuestion.id,
        JSON.stringify({ answer: { kind: "entirely_personal", rationale: "Changed answer." } }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "personal-answer-change" },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ outcome: financeClassificationDecisions.outcome })
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, personal.transaction.id)),
    ).resolves.toContainEqual({ outcome: "confirmed" });

    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const queued = await createExpense(13_000);
    const queuedQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { allocationIds: [queued.allocation.id], transactionId: queued.transaction.id },
      transaction: queued.transaction,
      userId,
    });
    const queuedOutcome = await service.answerQuestion(
      queuedQuestion.id,
      JSON.stringify({
        answer: {
          amount: 50,
          dueDate: null,
          kind: "reimbursable",
          payer: "Alex",
          rationale: "Alex owes part.",
        },
      }),
      { principal: agent(userId, "maintenance-answerer"), requestId: "queued-answer" },
    );
    if (queuedOutcome.status !== "pending_review" || !("review" in queuedOutcome))
      throw new Error("Expected a queued answer review.");
    await expect(
      service.approve(queuedOutcome.review.id, {
        principal: user(userId),
        requestId: "queued-approve",
      }),
    ).resolves.toMatchObject({ status: "applied" });
  });

  it("matches a partial combined credit and dismisses an unrelated credit without a match", async () => {
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Credit question bank",
        name: "Credit question checking",
        currencyCode: "USD",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Credit question ${crypto.randomUUID()}`,
        slug: `credit-question-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Credit question fixture failed.");
    const createCase = async (amount: number) => {
      const [expense] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: "Shared dinner",
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!expense) throw new Error("Credit question expense failed.");
      const [allocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount,
          categoryId: category.id,
          transactionId: expense.id,
          treatment: "reimbursable",
          userId,
        })
        .returning();
      if (!allocation) throw new Error("Credit question allocation failed.");
      const [reimbursement] = await database.db
        .insert(financeReimbursements)
        .values({
          allocationId: allocation.id,
          evidence: {
            sourceRefs: [
              {
                accountId: account.id,
                provider: "local",
                remoteId: expense.id,
                revision: expense.updatedAt.toISOString(),
                sourceType: "finance_transaction",
              },
            ],
            summary: "Shared dinner receipt",
          },
          expectedAmount: amount,
          payer: "Alex",
          rationale: "Alex owes a share.",
          userId,
        })
        .returning();
      if (!reimbursement) throw new Error("Credit question case failed.");
      return reimbursement;
    };
    const [first, second] = await Promise.all([createCase(6_000), createCase(8_000)]);
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 12_000,
        direction: "income",
        merchant: "Venmo Alex",
        transactionDate: "2026-08-18",
        userId,
      })
      .returning();
    if (!credit) throw new Error("Credit question credit failed.");
    const question = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { reimbursementIds: [first.id, second.id], transactionId: credit.id },
      transaction: credit,
      userId,
    });
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    // Invalid decisions cannot consume the question or reserve the credit.
    const decide = (answer: Record<string, unknown>, candidate: Record<string, unknown>) =>
      service.prepare(
        "reimbursement",
        {
          operation: "answer_question",
          sourceRefs: question.sourceRefs,
          candidate: { ...candidate, transactionId: credit.id },
          answer,
        },
        userId,
      );
    const cases = { reimbursementIds: [first.id, second.id] };
    const personal = { kind: "entirely_personal", rationale: "Dinner" };
    expect(await decide({ kind: "not_sure" }, cases)).toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("incoming credit") },
    });
    expect(await decide(personal, cases)).toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("credit reimbursement") },
    });
    expect(
      await decide({ kind: "not_reimbursement" }, { allocationIds: [first.allocationId] }),
    ).toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("expense reimbursement") },
    });
    const reconcile = (overrides: Record<string, unknown>) =>
      service.prepare(
        "reimbursement",
        {
          operation: "match_credit",
          creditTransactionId: credit.id,
          expectedRevision: first.revision,
          reimbursementId: first.id,
          rationale: "Shared cost",
          evidence: first.evidence,
          amount: 50,
          ...overrides,
        },
        userId,
      );
    for (const [change, why] of [
      [{ creditTransactionId: crypto.randomUUID() }, "owned posted"],
      [{ expectedRevision: first.revision + 1 }, "refresh its revision"],
      [{ amount: 61 }, "remaining amount"],
    ] as const)
      expect(await reconcile(change)).toMatchObject({
        status: "needs_input",
        question: { why: expect.stringContaining(why) },
      });
    expect(await reconcile({})).toMatchObject({
      safeChanges: [{ summary: expect.stringContaining("Match an observed credit") }],
    });
    await expect(
      service.answerQuestion(
        question.id,
        JSON.stringify({
          answer: {
            kind: "match",
            matches: [
              { amount: 30, reimbursementId: first.id },
              { amount: 40, reimbursementId: second.id },
            ],
          },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "combined-credit" },
      ),
    ).resolves.toMatchObject({ result: { disposition: "match" }, status: "applied" });
    await expect(
      database.db
        .select({
          receivedAmount: financeReimbursements.receivedAmount,
          status: financeReimbursements.status,
        })
        .from(financeReimbursements)
        .where(inArray(financeReimbursements.id, [first.id, second.id]))
        .orderBy(financeReimbursements.expectedAmount),
    ).resolves.toEqual([
      { receivedAmount: 3_000, status: "partially_received" },
      { receivedAmount: 4_000, status: "partially_received" },
    ]);
    const repeatedCandidate = { reimbursementIds: [first.id, second.id], transactionId: credit.id };
    const repeated = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: repeatedCandidate,
      transaction: credit,
      userId,
    });
    await expect(
      reimbursementAnswerContext(database.db, userId, repeatedCandidate),
    ).resolves.toMatchObject({ claims: [] });
    await expect(
      service.answerQuestion(
        repeated.id,
        JSON.stringify({
          answer: { kind: "match", matches: [{ amount: 10, reimbursementId: first.id }] },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "repeated-credit-pair" },
      ),
    ).resolves.toMatchObject({ status: "needs_input" });
    const [unrelated] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 2_500,
        direction: "income",
        merchant: "Venmo Alex unrelated",
        transactionDate: "2026-08-19",
        userId,
      })
      .returning();
    if (!unrelated) throw new Error("Unrelated credit failed.");
    const unrelatedQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { reimbursementIds: [first.id], transactionId: unrelated.id },
      transaction: unrelated,
      userId,
    });
    await expect(
      service.answerQuestion(
        unrelatedQuestion.id,
        JSON.stringify({ answer: { kind: "not_reimbursement" } }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "unrelated-credit" },
      ),
    ).resolves.toMatchObject({ result: { disposition: "not_reimbursement" }, status: "applied" });
    await expect(
      database.db
        .select({ creditTransactionId: financeReimbursementMatches.creditTransactionId })
        .from(financeReimbursementMatches)
        .where(eq(financeReimbursementMatches.creditTransactionId, unrelated.id)),
    ).resolves.toEqual([]);
  });

  it("serializes a typed credit answer with a direct signed-in reconciliation on the same case and credit", async () => {
    // If either writer stops locking the reimbursement case before its credit
    // work, this real PostgreSQL barrier can deadlock or persist two matches.
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Credit race bank",
        name: `Credit race ${crypto.randomUUID()}`,
        currencyCode: "USD",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Credit race ${crypto.randomUUID()}`,
        slug: `credit-race-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Credit-race account/category fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 22_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Credit race dinner",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Credit-race expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 22_000,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Credit-race allocation fixture failed.");
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        allocationId: allocation.id,
        evidence: { sourceRefs: [], summary: "Credit race receipt" },
        expectedAmount: 22_000,
        payer: "Alex",
        rationale: "Credit race share",
        userId,
      })
      .returning();
    const [credit] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 22_000,
        direction: "income",
        merchant: "Venmo credit race",
        transactionDate: "2026-08-18",
        userId,
      })
      .returning();
    if (!reimbursement || !credit) throw new Error("Credit-race reimbursement fixture failed.");
    const question = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { reimbursementIds: [reimbursement.id], transactionId: credit.id },
      transaction: credit,
      userId,
    });
    const contentionDatabase = createStatementTimedDatabase(container.getConnectionUri());
    const finances = createFinanceService({ db: contentionDatabase.db, now: () => now });
    const actions = createFinanceActionService({
      db: contentionDatabase.db,
      finances,
      now: () => now,
    });
    const blocker = await database.pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT id FROM finance_reimbursements WHERE id = $1 FOR UPDATE", [
        reimbursement.id,
      ]);
      const typedAnswer = actions.answerQuestion(
        question.id,
        JSON.stringify({
          answer: {
            kind: "match",
            matches: [{ amount: 220, reimbursementId: reimbursement.id }],
          },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "credit-race-question" },
      );
      const directReconciliation = finances.reconcileReimbursement(
        {
          amount: 220,
          creditTransactionId: credit.id,
          evidence: { sourceRefs: [], summary: "Signed-in credit reconciliation" },
          expectedRevision: reimbursement.revision,
          operation: "match_credit",
          rationale: "Signed-in reconciliation",
          reimbursementId: reimbursement.id,
        },
        { principal: user(userId), requestId: "credit-race-direct" },
      );
      await waitForLockWaiter(database.pool, "finance_reimbursements");
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock([typedAnswer, directReconciliation]);
      expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
      expect(
        outcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            (outcome.reason as { code?: string }).code === "conflict",
        ),
      ).toBe(true);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
      await contentionDatabase.close();
    }
    await expect(
      database.db
        .select({ amount: financeReimbursementMatches.amount })
        .from(financeReimbursementMatches)
        .where(
          and(
            eq(financeReimbursementMatches.reimbursementId, reimbursement.id),
            eq(financeReimbursementMatches.creditTransactionId, credit.id),
          ),
        ),
    ).resolves.toEqual([{ amount: 22_000 }]);
    await expect(
      database.db
        .select({
          receivedAmount: financeReimbursements.receivedAmount,
          status: financeReimbursements.status,
        })
        .from(financeReimbursements)
        .where(eq(financeReimbursements.id, reimbursement.id)),
    ).resolves.toEqual([{ receivedAmount: 22_000, status: "received" }]);
    await expect(
      database.db
        .select({ state: financeTransactionAllocations.state })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.id, allocation.id)),
    ).resolves.toEqual([{ state: "active" }]);
    const [questionReview] = await database.db
      .select({ status: financeAgentActionReviews.status })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.id, question.id));
    expect(questionReview).toEqual(
      expect.objectContaining({ status: expect.stringMatching(/pending|superseded/) }),
    );
    const questionAudits = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityId, question.id),
          eq(auditEvents.action, "finance.question_answered"),
        ),
      );
    expect(questionAudits.length).toBeLessThanOrEqual(1);
  }, 10_000);

  it("serializes an expense reimbursement answer with a direct breakdown replacement", async () => {
    // The barrier lets either writer acquire the expense lock first; the other
    // must recover without deleting an allocation backing a reimbursement case.
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: true, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Expense race bank",
        name: `Expense race ${crypto.randomUUID()}`,
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Expense race ${crypto.randomUUID()}`,
        slug: `expense-race-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Expense-race account/category fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 31_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Expense race dinner",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Expense-race expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 31_000,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "personal",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Expense-race allocation fixture failed.");
    const question = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { allocationIds: [allocation.id], transactionId: expense.id },
      transaction: expense,
      userId,
    });
    const contentionDatabase = createStatementTimedDatabase(container.getConnectionUri());
    const finances = createFinanceService({ db: contentionDatabase.db, now: () => now });
    const actions = createFinanceActionService({
      db: contentionDatabase.db,
      finances,
      now: () => now,
    });
    const blocker = await database.pool.connect();
    let typedAnswerApplied = false;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT id FROM finance_transactions WHERE id = $1 FOR UPDATE", [
        expense.id,
      ]);
      const typedAnswer = actions.answerQuestion(
        question.id,
        JSON.stringify({
          answer: {
            amount: 220,
            dueDate: null,
            kind: "reimbursable",
            payer: "Alex",
            rationale: "Alex owes the shared portion.",
          },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "expense-race-question" },
      );
      const replacement = finances.setTransactionBreakdown(
        expense.id,
        {
          allocations: [
            { amount: 310, categoryId: category.id, rationale: "Personal replacement" },
          ],
          expectedTransactionUpdatedAt: expense.updatedAt.toISOString(),
          rationale: "Direct signed-in replacement",
        },
        { principal: user(userId), requestId: "expense-race-direct" },
      );
      await waitForLockWaiter(database.pool, "finance_active_transactions");
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock([typedAnswer, replacement]);
      const typedOutcome = outcomes[0];
      const replacementOutcome = outcomes[1];
      if (typedOutcome?.status !== "fulfilled")
        throw new Error("The typed expense answer did not finish recoverably.");
      typedAnswerApplied = (typedOutcome.value as { status: string }).status === "applied";
      if (typedAnswerApplied) {
        expect(replacementOutcome).toEqual(
          expect.objectContaining({
            reason: expect.objectContaining({ code: "conflict" }),
            status: "rejected",
          }),
        );
      } else {
        expect(typedOutcome.value).toMatchObject({ status: "needs_input" });
        expect(replacementOutcome).toEqual(expect.objectContaining({ status: "fulfilled" }));
      }
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
      await contentionDatabase.close();
    }
    const allocations = await database.db
      .select({
        amount: financeTransactionAllocations.amount,
        id: financeTransactionAllocations.id,
        state: financeTransactionAllocations.state,
        treatment: financeTransactionAllocations.treatment,
      })
      .from(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, expense.id));
    const cases = await database.db
      .select({
        allocationId: financeReimbursements.allocationId,
        expectedAmount: financeReimbursements.expectedAmount,
        receivedAmount: financeReimbursements.receivedAmount,
        status: financeReimbursements.status,
      })
      .from(financeReimbursements)
      .where(
        and(
          eq(financeReimbursements.userId, userId),
          inArray(
            financeReimbursements.allocationId,
            allocations.map((item) => item.id),
          ),
        ),
      );
    expect(
      allocations
        .filter((item) => item.state === "active")
        .reduce((sum, item) => sum + item.amount, 0),
    ).toBe(31_000);
    if (typedAnswerApplied) {
      expect(cases).toEqual([
        expect.objectContaining({ expectedAmount: 22_000, receivedAmount: 0, status: "expected" }),
      ]);
      expect(allocations.find((item) => item.id === allocation.id)).toEqual(
        expect.objectContaining({ state: "invalidated" }),
      );
      expect(allocations.filter((item) => item.state === "active")).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ amount: 9_000, treatment: "personal" }),
          expect.objectContaining({ amount: 22_000, treatment: "reimbursable" }),
        ]),
      );
    } else {
      expect(cases).toEqual([]);
      expect(allocations).toEqual([
        expect.objectContaining({ amount: 31_000, state: "active", treatment: "personal" }),
      ]);
    }
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, question.id)),
    ).resolves.toEqual([
      expect.objectContaining({ status: expect.stringMatching(/pending|superseded/) }),
    ]);
    await expect(
      database.db
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, question.id),
            eq(auditEvents.action, "finance.question_answered"),
          ),
        ),
    ).resolves.toEqual([{ action: "finance.question_answered" }]);
  });

  it("serializes direct reimbursement creation before replacing its allocation breakdown", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Topology",
        name: `create-breakdown-${crypto.randomUUID()}`,
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Topology",
        name: `create-breakdown-${crypto.randomUUID()}`,
        slug: `create-breakdown-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Topology create/breakdown fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 10_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Topology",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Topology expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 10_000,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Topology allocation fixture failed.");
    const finances = createFinanceService({ db: database.db, now: () => now });
    const blocker = await database.pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-reimbursement-topology:${userId}`,
      ]);
      const created = finances.reconcileReimbursement(
        {
          allocationId: allocation.id,
          dueDate: null,
          evidence: { sourceRefs: [], summary: "Topology" },
          expectedAmount: 100,
          operation: "create",
          payer: "Alex",
          rationale: "Topology",
        },
        { principal: user(userId), requestId: "topology-create" },
      );
      const replaced = finances.setTransactionBreakdown(
        expense.id,
        {
          allocations: [{ amount: 100, categoryId: category.id, rationale: "Replacement" }],
          expectedTransactionUpdatedAt: expense.updatedAt.toISOString(),
          rationale: "Replacement",
        },
        { principal: user(userId), requestId: "topology-breakdown" },
      );
      await waitForAdvisoryLockWaiters(database.pool, 2);
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock([created, replaced]);
      expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
      expect(
        outcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            (outcome.reason as { code?: string }).code === "conflict" ||
            (outcome.reason as { code?: string }).code === "invalid_request",
        ),
      ).toBe(true);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
    }
    const cases = await database.db
      .select({ allocationId: financeReimbursements.allocationId })
      .from(financeReimbursements)
      .where(eq(financeReimbursements.allocationId, allocation.id));
    expect(cases.length).toBeLessThanOrEqual(1);
  });

  it("serializes direct reimbursement creation before expense-account deletion", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Topology",
        name: `create-delete-${crypto.randomUUID()}`,
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Topology",
        name: `create-delete-${crypto.randomUUID()}`,
        slug: `create-delete-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Topology create/delete fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 10_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Topology",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Topology delete expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 10_000,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Topology delete allocation fixture failed.");
    const finances = createFinanceService({ db: database.db, now: () => now });
    const blocker = await database.pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-reimbursement-topology:${userId}`,
      ]);
      const created = finances.reconcileReimbursement(
        {
          allocationId: allocation.id,
          dueDate: null,
          evidence: { sourceRefs: [], summary: "Topology" },
          expectedAmount: 100,
          operation: "create",
          payer: "Alex",
          rationale: "Topology",
        },
        { principal: user(userId), requestId: "topology-create-delete" },
      );
      const deletion = finances.deleteAccount(account.id, {
        principal: user(userId),
        requestId: "topology-delete",
      });
      await waitForAdvisoryLockWaiters(database.pool, 2);
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock([created, deletion]);
      expect(outcomes.some((outcome) => outcome.status === "fulfilled")).toBe(true);
      expect(
        outcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            (outcome.reason as { code?: string }).code === "conflict" ||
            (outcome.reason as { code?: string }).code === "invalid_request",
        ),
      ).toBe(true);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
    }
    const accounts = await database.db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(eq(financeAccounts.id, account.id));
    const cases = await database.db
      .select({ allocationId: financeReimbursements.allocationId })
      .from(financeReimbursements)
      .where(eq(financeReimbursements.allocationId, allocation.id));
    expect(accounts.length === 1 || cases.length === 0).toBe(true);
  });

  it("serializes crossed reimbursement matches without overmatching either credit", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Topology",
        name: `crossed-${crypto.randomUUID()}`,
        currencyCode: "USD",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Topology",
        name: `crossed-${crypto.randomUUID()}`,
        slug: `crossed-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Crossed topology account fixture failed.");
    const cases = [] as Array<typeof financeReimbursements.$inferSelect>;
    for (const payer of ["R1", "R2"]) {
      const [expense] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 10_000,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: payer,
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!expense) throw new Error("Crossed topology expense fixture failed.");
      const [allocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount: 10_000,
          categoryId: category.id,
          transactionId: expense.id,
          treatment: "reimbursable",
          userId,
        })
        .returning();
      if (!allocation) throw new Error("Crossed topology allocation fixture failed.");
      const [reimbursement] = await database.db
        .insert(financeReimbursements)
        .values({
          allocationId: allocation.id,
          evidence: { sourceRefs: [], summary: "Crossed" },
          expectedAmount: 10_000,
          payer,
          rationale: "Crossed",
          receivedAmount: 3_000,
          revision: 1,
          status: "partially_received",
          userId,
        })
        .returning();
      if (!reimbursement) throw new Error("Crossed topology reimbursement fixture failed.");
      cases.push(reimbursement);
    }
    const credits = [] as Array<typeof financeTransactions.$inferSelect>;
    for (const merchant of ["C1", "C2"]) {
      const [credit] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 10_000,
          direction: "income",
          merchant,
          transactionDate: "2026-08-18",
          userId,
        })
        .returning();
      if (!credit) throw new Error("Crossed topology credit fixture failed.");
      credits.push(credit);
    }
    await database.db.insert(financeReimbursementMatches).values([
      {
        amount: 3_000,
        creditTransactionId: credits[1]?.id ?? "",
        evidence: { sourceRefs: [], summary: "Crossed" },
        rationale: "Crossed",
        reimbursementId: cases[0]?.id ?? "",
        userId,
      },
      {
        amount: 3_000,
        creditTransactionId: credits[0]?.id ?? "",
        evidence: { sourceRefs: [], summary: "Crossed" },
        rationale: "Crossed",
        reimbursementId: cases[1]?.id ?? "",
        userId,
      },
    ]);
    const finances = createFinanceService({ db: database.db, now: () => now });
    const blocker = await database.pool.connect();
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-reimbursement-topology:${userId}`,
      ]);
      const r1c1 = finances.reconcileReimbursement(
        {
          amount: 70,
          creditTransactionId: credits[0]?.id ?? "",
          evidence: { sourceRefs: [], summary: "Crossed" },
          expectedRevision: 1,
          operation: "match_credit",
          rationale: "Crossed",
          reimbursementId: cases[0]?.id ?? "",
        },
        { principal: user(userId), requestId: "crossed-r1-c1" },
      );
      const r2c2 = finances.reconcileReimbursement(
        {
          amount: 70,
          creditTransactionId: credits[1]?.id ?? "",
          evidence: { sourceRefs: [], summary: "Crossed" },
          expectedRevision: 1,
          operation: "match_credit",
          rationale: "Crossed",
          reimbursementId: cases[1]?.id ?? "",
        },
        { principal: user(userId), requestId: "crossed-r2-c2" },
      );
      await waitForAdvisoryLockWaiters(database.pool, 2);
      await blocker.query("COMMIT");
      await expect(settleWithoutDeadlock([r1c1, r2c2])).resolves.toEqual([
        expect.objectContaining({ status: "fulfilled" }),
        expect.objectContaining({ status: "fulfilled" }),
      ]);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      blocker.release();
    }
    await expect(
      database.db
        .select({
          receivedAmount: financeReimbursements.receivedAmount,
          status: financeReimbursements.status,
        })
        .from(financeReimbursements)
        .where(
          inArray(
            financeReimbursements.id,
            cases.map((item) => item.id),
          ),
        )
        .orderBy(financeReimbursements.payer),
    ).resolves.toEqual([
      { receivedAmount: 10_000, status: "received" },
      { receivedAmount: 10_000, status: "received" },
    ]);
    const matched = await database.db
      .select({
        creditTransactionId: financeReimbursementMatches.creditTransactionId,
        amount: financeReimbursementMatches.amount,
      })
      .from(financeReimbursementMatches)
      .where(
        inArray(
          financeReimbursementMatches.creditTransactionId,
          credits.map((item) => item.id),
        ),
      );
    expect(
      credits.map((credit) =>
        matched
          .filter((match) => match.creditTransactionId === credit.id)
          .reduce((sum, match) => sum + match.amount, 0),
      ),
    ).toEqual([10_000, 10_000]);
  });

  it("serializes reimbursement review approval before a competing same-target agent request", async () => {
    // Before the terminal path acquired topology before the review row, this
    // two-session barrier could cycle: approval held the review while waiting
    // for topology, while queueing held topology while superseding the review.
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Review-order",
        name: `Review order ${crypto.randomUUID()}`,
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Review order ${crypto.randomUUID()}`,
        slug: `review-order-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Review-order account/category fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 22_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Review order dinner",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Review-order expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: expense.amount,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Review-order allocation fixture failed.");
    const reviewIdsBefore = new Set(
      (
        await database.db
          .select({ id: financeAgentActionReviews.id })
          .from(financeAgentActionReviews)
          .where(eq(financeAgentActionReviews.userId, userId))
      ).map((review) => review.id),
    );
    const input = {
      allocationId: allocation.id,
      dueDate: "2026-08-24",
      evidence: {
        sourceRefs: [
          {
            accountId: null,
            provider: "local",
            remoteId: "review-order-receipt",
            revision: null,
            sourceType: "local",
          },
        ],
        summary: "Review-order receipt",
      },
      expectedAmount: 220,
      operation: "create" as const,
      payer: "Alex",
      rationale: "Alex owes the shared dinner.",
    };
    const initialActions = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const queued = await initialActions.performDirect("reimbursement", input, {
      principal: agent(userId, "initial-agent"),
      requestId: "review-order-initial",
    });
    if (queued.status !== "pending_review")
      throw new Error("Expected a pending reimbursement review.");

    const waiterObservationTimeoutMs = 15_000;
    const writerStatementTimeoutMs = 30_000;
    const contentionDatabase = createStatementTimedDatabase(
      container.getConnectionUri(),
      writerStatementTimeoutMs,
    );
    const actions = createFinanceActionService({
      db: contentionDatabase.db,
      finances: createFinanceService({ db: contentionDatabase.db, now: () => now }),
      now: () => now,
    });
    const blocker = await database.pool.connect();
    let operationSettlement: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-reimbursement-topology:${userId}`,
      ]);
      const approval = actions.approve(queued.review.id, {
        principal: user(userId),
        requestId: "review-order-approval",
      });
      const competingRequest = actions.performDirect(
        "reimbursement",
        { ...input, expectedAmount: 180, rationale: "Alex owes the smaller shared portion." },
        { principal: agent(userId, "competing-agent"), requestId: "review-order-competing" },
      );
      const operations = [approval, competingRequest];
      operationSettlement = Promise.allSettled(operations);
      await waitForAdvisoryLockWaiters(database.pool, 2, waiterObservationTimeoutMs);
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock(operations);
      expect(
        outcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            (outcome.reason as { code?: string }).code === "conflict",
        ),
      ).toBe(true);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      await operationSettlement;
      blocker.release();
      await contentionDatabase.close();
    }

    const cases = await database.db
      .select({
        expectedAmount: financeReimbursements.expectedAmount,
        id: financeReimbursements.id,
      })
      .from(financeReimbursements)
      .where(eq(financeReimbursements.allocationId, allocation.id));
    const matches = cases[0]
      ? await database.db
          .select({ id: financeReimbursementMatches.id })
          .from(financeReimbursementMatches)
          .where(eq(financeReimbursementMatches.reimbursementId, cases[0].id))
      : [];
    const [storedAllocation] = await database.db
      .select({
        amount: financeTransactionAllocations.amount,
        state: financeTransactionAllocations.state,
      })
      .from(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.id, allocation.id));
    const reviews = (
      await database.db
        .select({ id: financeAgentActionReviews.id, status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(
          and(
            eq(financeAgentActionReviews.userId, userId),
            eq(financeAgentActionReviews.actionKind, "reimbursement"),
          ),
        )
    ).filter((review) => !reviewIdsBefore.has(review.id));
    const initialReview = reviews.find((review) => review.id === queued.review.id);
    expect(matches).toEqual([]);
    expect(storedAllocation).toEqual({ amount: 22_000, state: "active" });
    if (initialReview?.status === "applied") {
      expect(cases).toEqual([expect.objectContaining({ expectedAmount: 22_000 })]);
      expect(reviews.filter((review) => review.status === "pending")).toHaveLength(0);
    } else {
      expect(initialReview).toEqual(expect.objectContaining({ status: "superseded" }));
      expect(cases).toEqual([]);
      expect(reviews.filter((review) => review.status === "pending")).toHaveLength(1);
    }
  }, 40_000);

  it("serializes a reimbursement maintenance answer before a competing same-target agent request", async () => {
    // This barriers a question terminalization and a competing review queue
    // behind the actual PostgreSQL topology lock. The server-side timeout is
    // the regression fence for a reversed question-row/topology lock order.
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: false, userId })
      .onConflictDoUpdate({
        set: { reviewBypassEnabled: false, updatedAt: now },
        target: executionPolicySettings.userId,
      });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Question-order",
        name: `Question order ${crypto.randomUUID()}`,
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Question order ${crypto.randomUUID()}`,
        slug: `question-order-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Question-order account/category fixture failed.");
    const [expense] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 31_000,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        merchant: "Question order dinner",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!expense) throw new Error("Question-order expense fixture failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: expense.amount,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Question-order allocation fixture failed.");
    const reviewIdsBefore = new Set(
      (
        await database.db
          .select({ id: financeAgentActionReviews.id })
          .from(financeAgentActionReviews)
          .where(eq(financeAgentActionReviews.userId, userId))
      ).map((review) => review.id),
    );
    const matchIdsBefore = new Set(
      (
        await database.db
          .select({ id: financeReimbursementMatches.id })
          .from(financeReimbursementMatches)
          .where(eq(financeReimbursementMatches.userId, userId))
      ).map((match) => match.id),
    );
    const pendingQuestion = await storeReimbursementQuestion(database, {
      accountId: account.id,
      candidate: { allocationIds: [allocation.id], transactionId: expense.id },
      transaction: expense,
      userId,
    });

    const waiterObservationTimeoutMs = 15_000;
    const writerStatementTimeoutMs = 30_000;
    const contentionDatabase = createStatementTimedDatabase(
      container.getConnectionUri(),
      writerStatementTimeoutMs,
    );
    const actions = createFinanceActionService({
      db: contentionDatabase.db,
      finances: createFinanceService({ db: contentionDatabase.db, now: () => now }),
      now: () => now,
    });
    const blocker = await database.pool.connect();
    let operationSettlement: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SET LOCAL statement_timeout = '5s'");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-reimbursement-topology:${userId}`,
      ]);
      const answer = actions.answerQuestion(
        pendingQuestion.id,
        JSON.stringify({
          answer: {
            amount: 220,
            dueDate: null,
            kind: "reimbursable",
            payer: "Alex",
            rationale: "Alex owes the shared portion.",
          },
        }),
        { principal: agent(userId, "maintenance-answerer"), requestId: "question-order-answer" },
      );
      // Delay the second writer beyond the old five-second statement ceiling:
      // both must remain blocked until the real PostgreSQL barrier is observed.
      const competingRequest = new Promise<void>((resolvePromise) =>
        setTimeout(resolvePromise, 6_000),
      ).then(() =>
        actions.performDirect(
          "reimbursement",
          {
            allocationId: allocation.id,
            dueDate: "2026-08-24",
            evidence: {
              sourceRefs: [
                {
                  accountId: null,
                  provider: "local",
                  remoteId: "question-order-receipt",
                  revision: null,
                  sourceType: "local",
                },
              ],
              summary: "Question-order receipt",
            },
            expectedAmount: 180,
            operation: "create",
            payer: "Alex",
            rationale: "Alex owes the smaller shared portion.",
          },
          { principal: agent(userId, "competing-agent"), requestId: "question-order-competing" },
        ),
      );
      const operations = [answer, competingRequest];
      operationSettlement = Promise.allSettled(operations);
      await waitForAdvisoryLockWaiters(database.pool, 2, waiterObservationTimeoutMs);
      await blocker.query("COMMIT");
      const outcomes = await settleWithoutDeadlock([answer, competingRequest]);
      expect(
        outcomes.every(
          (outcome) =>
            outcome.status === "fulfilled" ||
            (outcome.reason as { code?: string }).code === "conflict",
        ),
      ).toBe(true);
    } finally {
      await blocker.query("ROLLBACK").catch(() => undefined);
      await operationSettlement;
      blocker.release();
      await contentionDatabase.close();
    }

    await expect(
      database.db
        .select({ id: financeReimbursements.id })
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toEqual([]);
    const matches = await database.db
      .select({ id: financeReimbursementMatches.id })
      .from(financeReimbursementMatches)
      .where(eq(financeReimbursementMatches.userId, userId));
    expect(matches.every((match) => matchIdsBefore.has(match.id))).toBe(true);
    await expect(
      database.db
        .select({
          amount: financeTransactionAllocations.amount,
          state: financeTransactionAllocations.state,
        })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.id, allocation.id)),
    ).resolves.toEqual([{ amount: 31_000, state: "active" }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, pendingQuestion.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
    const reviews = (
      await database.db
        .select({ id: financeAgentActionReviews.id, status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(
          and(
            eq(financeAgentActionReviews.userId, userId),
            eq(financeAgentActionReviews.actionKind, "reimbursement"),
          ),
        )
    ).filter((review) => !reviewIdsBefore.has(review.id));
    expect(reviews.filter((review) => review.status === "pending")).toHaveLength(1);
    expect(reviews.filter((review) => review.status === "superseded")).toHaveLength(1);
    await expect(
      database.db
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.entityId, pendingQuestion.id),
            eq(auditEvents.action, "finance.question_answered"),
          ),
        ),
    ).resolves.toEqual([{ action: "finance.question_answered" }]);
  }, 15_000);

  it("accepts canonical provider-backed expense and credit evidence and rejects a stale provider revision", async () => {
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true, updatedAt: now })
      .where(eq(executionPolicySettings.userId, userId));
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Provider evidence ${crypto.randomUUID()}`,
        slug: `provider-evidence-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!category) throw new Error("Provider evidence category failed.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    for (const provider of ["plaid", "paypal", "venmo", "zelle"] as const) {
      const [account] = await database.db
        .insert(financeAccounts)
        .values({
          institution: `${provider} evidence`,
          currencyCode: "USD",
          name: `${provider} account`,
          provider,
          status: "connected",
          userId,
        })
        .returning();
      if (!account) throw new Error("Provider evidence account failed.");
      const [expense] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 2_000,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: `${provider} expense`,
          providerTransactionId: `${provider}-expense-${crypto.randomUUID()}`,
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!expense?.providerTransactionId) throw new Error("Provider expense failed.");
      const [expenseAllocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount: expense.amount,
          categoryId: category.id,
          transactionId: expense.id,
          treatment: "personal",
          userId,
        })
        .returning();
      if (!expenseAllocation) throw new Error("Provider expense allocation failed.");
      const expenseSource: MaterialSourceReference = {
        accountId: account.id,
        provider,
        remoteId: expense.providerTransactionId,
        revision: expense.updatedAt.toISOString(),
        sourceType: "finance_transaction",
      };
      const expenseQuestion = await storeReimbursementQuestion(database, {
        accountId: account.id,
        candidate: { allocationIds: [expenseAllocation.id], transactionId: expense.id },
        source: expenseSource,
        transaction: expense,
        userId,
      });
      await expect(
        service.answerQuestion(
          expenseQuestion.id,
          JSON.stringify({ answer: { kind: "entirely_personal", rationale: "Personal." } }),
          { principal: agent(userId, "maintenance-answerer"), requestId: `${provider}-expense` },
        ),
      ).resolves.toMatchObject({ status: "applied" });
      if (provider === "plaid") {
        const [currentExpense] = await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, expense.id));
        if (!currentExpense) throw new Error("Provider stale fixture was not refreshed.");
        const staleQuestion = await storeReimbursementQuestion(database, {
          accountId: account.id,
          candidate: { allocationIds: [expenseAllocation.id], transactionId: currentExpense.id },
          source: {
            accountId: account.id,
            provider,
            remoteId: expense.providerTransactionId,
            revision: currentExpense.updatedAt.toISOString(),
            sourceType: "finance_transaction",
          },
          transaction: currentExpense,
          userId,
        });
        await database.db
          .update(financeTransactions)
          .set({ notes: "Provider revision changed", updatedAt: new Date("2026-08-18T12:00:00Z") })
          .where(eq(financeTransactions.id, currentExpense.id));
        await expect(
          service.answerQuestion(
            staleQuestion.id,
            JSON.stringify({ answer: { kind: "entirely_personal", rationale: "Personal." } }),
            { principal: agent(userId, "maintenance-answerer"), requestId: "plaid-stale" },
          ),
        ).resolves.toMatchObject({ question: { id: staleQuestion.id }, status: "needs_input" });
      }

      const [caseExpense] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 2_000,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: `${provider} shared expense`,
          providerTransactionId: `${provider}-case-${crypto.randomUUID()}`,
          transactionDate: "2026-08-17",
          userId,
        })
        .returning();
      if (!caseExpense?.providerTransactionId)
        throw new Error("Provider reimbursement expense failed.");
      const [caseAllocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount: caseExpense.amount,
          categoryId: category.id,
          transactionId: caseExpense.id,
          treatment: "reimbursable",
          userId,
        })
        .returning();
      if (!caseAllocation) throw new Error("Provider reimbursement allocation failed.");
      const [reimbursement] = await database.db
        .insert(financeReimbursements)
        .values({
          allocationId: caseAllocation.id,
          evidence: {
            sourceRefs: [
              {
                accountId: account.id,
                provider,
                remoteId: caseExpense.providerTransactionId,
                revision: caseExpense.updatedAt.toISOString(),
                sourceType: "finance_transaction",
              },
            ],
            summary: "Provider receipt",
          },
          expectedAmount: 2_000,
          payer: "Alex",
          rationale: "Shared expense.",
          userId,
        })
        .returning();
      const [credit] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 1_000,
          direction: "income",
          merchant: `${provider} repayment`,
          providerTransactionId: `${provider}-credit-${crypto.randomUUID()}`,
          transactionDate: "2026-08-18",
          userId,
        })
        .returning();
      if (!reimbursement || !credit?.providerTransactionId)
        throw new Error("Provider credit fixture failed.");
      const creditQuestion = await storeReimbursementQuestion(database, {
        accountId: account.id,
        candidate: { reimbursementIds: [reimbursement.id], transactionId: credit.id },
        source: {
          accountId: account.id,
          provider,
          remoteId: credit.providerTransactionId,
          revision: credit.updatedAt.toISOString(),
          sourceType: "finance_transaction",
        },
        transaction: credit,
        userId,
      });
      await expect(
        service.answerQuestion(
          creditQuestion.id,
          JSON.stringify({
            answer: { kind: "match", matches: [{ amount: 10, reimbursementId: reimbursement.id }] },
          }),
          { principal: agent(userId, "maintenance-answerer"), requestId: `${provider}-credit` },
        ),
      ).resolves.toMatchObject({ status: "applied" });
    }
  });

  it("binds the pay account into a budget approval, and requires valid revisions for corrected dates", async () => {
    const db = database.db;
    const actions = createFinanceActionService({
      db,
      finances: createFinanceService({ db, now: () => now }),
      now: () => now,
    });
    const label = `Approval basis ${crypto.randomUUID()}`;
    const cases = await seedActionCases(database, userId, label);
    const input = (kind: SupportedActionKind) =>
      cases.find((x) => x.actionKind === kind)?.input ?? {};
    const payAccountId = String(input("profile").payAccountId);
    const plan = { ...input("budget_plan"), payAccountId, acknowledgeOverAllocation: true };
    const budget = () => actions.prepare("budget_plan", plan, userId);
    const prepared = await budget();
    if ("status" in prepared) throw new Error(prepared.question.why);
    expect(prepared.sourceRefs).toContainEqual(expect.objectContaining({ remoteId: payAccountId }));
    await db
      .update(financeAccounts)
      .set({ updatedAt: new Date("2027-01-01T00:00:00Z") })
      .where(eq(financeAccounts.id, payAccountId));
    expect(await budget()).not.toMatchObject({ expectedRevision: prepared.expectedRevision });
    await expect(
      actions.prepare("budget_plan", { ...plan, payAccountId: crypto.randomUUID() }, userId),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("pay account") },
    });
    await expect(
      actions.prepare(
        "budget_plan",
        {
          operation: "update",
          idempotencyKey: crypto.randomUUID(),
          expectedVersion: 1,
          bucketId: crypto.randomUUID(),
          name: "Housing",
        },
        userId,
      ),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("bucket was not found") },
    });
    const id = input("transaction").id;
    const transaction = (changes: Record<string, unknown>) =>
      actions.prepare("transaction", { id, ...changes }, userId);
    for (const change of [{ date: "2026-08-10" }, { category: 1234 }, { category: null }])
      expect(await transaction(change)).toMatchObject({ status: "needs_input" });
    const expectedTransactionUpdatedAt =
      input("transaction_breakdown").expectedTransactionUpdatedAt;
    expect(await transaction({ date: "2026-08-10", expectedTransactionUpdatedAt })).toMatchObject({
      safeChanges: [{ summary: expect.stringContaining("2026-08-10") }],
    });
    expect(
      await transaction({
        category: label,
        learnMerchant: true,
        rulePreviewRevision: "0".repeat(64),
        expectedTransactionUpdatedAt,
      }),
    ).toMatchObject({
      status: "needs_input",
      question: { why: expect.stringContaining("Preview") },
    });
    expect(
      await actions.prepare("merchant", { sourceMerchantId: crypto.randomUUID() }, userId),
    ).toMatchObject({ status: "needs_input" });
  });

  it("keeps review and question boundary failures explicit for every caller", async () => {
    const finances = createFinanceService({ db: database.db, now: () => now });
    const service = createFinanceActionService({ db: database.db, finances, now: () => now });
    const missingId = crypto.randomUUID();
    const userContext = { principal: user(userId), requestId: "missing-review-boundaries" };
    const agentContext = { principal: agent(userId), requestId: "agent-review-boundaries" };

    await expect(service.approve(missingId, agentContext)).rejects.toThrow(
      "explicit finances:execute access",
    );
    await expect(service.approve(missingId, userContext)).rejects.toThrow("review was not found");
    await expect(service.dismiss(missingId, agentContext)).rejects.toThrow(
      "explicit finances:execute access",
    );
    await expect(service.dismiss(missingId, userContext)).rejects.toThrow("review was not found");
    await expect(service.answerQuestion(missingId, "", userContext)).rejects.toThrow(
      "Provide a bounded",
    );
    await expect(service.answerQuestion(missingId, "x".repeat(4_001), userContext)).rejects.toThrow(
      "Provide a bounded",
    );
    await expect(service.answerQuestion(missingId, "not json", userContext)).rejects.toThrow(
      "question was not found",
    );
    await expect(service.listReviews(userId)).resolves.toEqual(expect.any(Array));
    await expect(service.listQuestions(userId)).resolves.toEqual(expect.any(Array));
  });

  describe("Finance action preparation boundaries", () => {
    function draftService() {
      return createFinanceActionService({
        db: database.db,
        finances: createFinanceService({ db: database.db, now: () => now }),
        now: () => now,
      });
    }

    async function draftOwner(label: string) {
      const [owner] = await database.db
        .insert(users)
        .values({
          displayName: label,
          email: `draft-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })
        .returning();
      if (!owner) throw new Error("Draft owner was not created.");
      const [account] = await database.db
        .insert(financeAccounts)
        .values({
          institution: "Draft bank",
          name: "Draft checking",
          provider: "manual",
          status: "manual",
          userId: owner.id,
        })
        .returning();
      const [category] = await database.db
        .insert(financeCategories)
        .values({
          group: "Spending",
          name: "Draft groceries",
          slug: `draft-groceries-${crypto.randomUUID()}`,
          userId: owner.id,
        })
        .returning();
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          accountId: account?.id ?? crypto.randomUUID(),
          amount: 4_200,
          direction: "expense",
          merchant: "Draft market",
          transactionDate: "2026-08-17",
          userId: owner.id,
        })
        .returning();
      if (!account || !category || !transaction) throw new Error("Draft fixture failed.");
      return { account, category, ownerId: owner.id, transaction };
    }

    it("binds a monthly plan to an explicit pay account and asks when that account is missing", async () => {
      const f = await draftOwner("Plan pay account");
      const actions = draftService();
      await database.db.insert(financeBudgets).values({
        userId: f.ownerId,
        category: "Existing dining",
        month: "2026-08",
        limit: 5_000,
        updatedAt: now,
      });
      const plan = {
        allocations: [{ categoryId: f.category.id, limit: 75 }],
        assumptions: [],
        goalIds: [],
        month: "2026-08",
        rationale: "Plan around the paycheck account.",
        replace: true,
        scenarioFingerprint: null,
      };
      const draft = await actions.prepareMaintenanceCandidateDraft(
        "budget_plan",
        { ...plan, payAccountId: f.account.id },
        f.ownerId,
      );
      expect(draft).toMatchObject({
        disposition: "prepared",
        privatePayload: { input: { payAccountId: f.account.id } },
        // Replacing the plan sets the new allocation and removes the one it no longer lists.
        safeChanges: [
          {
            entityType: "finance_budget",
            summary: "Set 2026-08 Draft groceries allocation to $75.00 (1 allocations).",
          },
          {
            entityType: "finance_budget",
            summary: "Remove 2026-08 Existing dining allocation of $50.00.",
          },
        ],
      });
      expect(draft.sourceRefs).toContainEqual(
        expect.objectContaining({ remoteId: f.account.id, sourceType: "local" }),
      );

      const missingAccount = await actions.prepareMaintenanceCandidateDraft(
        "budget_plan",
        { ...plan, payAccountId: crypto.randomUUID() },
        f.ownerId,
      );
      expect(missingAccount).toMatchObject({
        disposition: "question",
        privatePayload: {
          expectedAnswer: [expect.objectContaining({ name: "payAccountId" })],
          why: "The effective Finance profile pay account is unavailable.",
        },
      });
    });

    it("asks for an existing bucket before preparing a bucket update", async () => {
      const f = await draftOwner("Missing bucket");
      const draft = await draftService().prepareMaintenanceCandidateDraft(
        "budget_plan",
        {
          bucketId: crypto.randomUUID(),
          description: "Updated context",
          expectedVersion: 1,
          idempotencyKey: "missing-bucket-update",
          operation: "update",
        },
        f.ownerId,
      );
      expect(draft).toMatchObject({
        disposition: "question",
        privatePayload: {
          expectedAnswer: [
            expect.objectContaining({ name: "bucketId" }),
            expect.objectContaining({ name: "expectedVersion" }),
          ],
          why: "The budget bucket was not found.",
        },
      });
    });

    it("names the correction a malformed transaction update needs and summarizes valid ones", async () => {
      const f = await draftOwner("Transaction update");
      const actions = draftService();
      const fields = async (input: Record<string, unknown>) => {
        const draft = await actions.prepareMaintenanceCandidateDraft(
          "transaction",
          input,
          f.ownerId,
        );
        expect(draft.disposition).toBe("question");
        return (
          draft.privatePayload as { expectedAnswer: Array<{ name: string }> }
        ).expectedAnswer.map((field) => field.name);
      };
      await expect(fields({ id: f.transaction.id, category: 42 })).resolves.toEqual(["category"]);
      await expect(fields({ id: f.transaction.id, date: "2026-08-20" })).resolves.toEqual([
        "date",
        "expectedTransactionUpdatedAt",
      ]);
      await expect(fields({ id: f.transaction.id, notes: 42 })).resolves.toEqual(["notes"]);
      // An agent cannot clear a category without categorization evidence.
      await expect(
        actions.prepareMaintenanceCandidateDraft(
          "transaction",
          { id: f.transaction.id, category: null },
          f.ownerId,
        ),
      ).resolves.toMatchObject({ disposition: "question" });

      const recategorized = await actions.prepareMaintenanceCandidateDraft(
        "transaction",
        { id: f.transaction.id, category: "Draft groceries" },
        f.ownerId,
        undefined,
        "user",
      );
      expect(recategorized.safeChanges).toEqual([
        {
          entityId: f.transaction.id,
          entityType: "finance_transaction",
          summary: "Set Draft market category to Draft groceries.",
        },
      ]);
      const redated = await actions.prepareMaintenanceCandidateDraft(
        "transaction",
        {
          id: f.transaction.id,
          date: "2026-08-20",
          expectedTransactionUpdatedAt: f.transaction.updatedAt.toISOString(),
        },
        f.ownerId,
        undefined,
        "user",
      );
      expect(redated.safeChanges[0]?.summary).toBe(
        "Change the date of Draft market to 2026-08-20.",
      );
    });

    it("applies a person's own direct edits without queueing them for review", async () => {
      const f = await draftOwner("Direct person edits");
      const actions = draftService();
      const context = { principal: user(f.ownerId), requestId: "direct-person-edit" };
      await expect(
        actions.performDirect(
          "transaction",
          { id: f.transaction.id, notes: "Weekly shop" },
          context,
        ),
      ).resolves.toMatchObject({ status: "applied" });
      const [noted] = await database.db
        .select({ notes: financeTransactions.notes })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, f.transaction.id));
      expect(noted?.notes).toBe("Weekly shop");

      await database.db
        .insert(executionPolicySettings)
        .values({ reviewBypassEnabled: true, userId: f.ownerId });
      await expect(
        actions.performDirect(
          "budget_plan",
          {
            allocations: [{ categoryId: f.category.id, limit: 120 }],
            assumptions: [],
            goalIds: [],
            month: "2026-08",
            rationale: "Owner-set grocery budget.",
            replace: true,
            scenarioFingerprint: null,
          },
          context,
        ),
      ).resolves.toMatchObject({ status: "applied" });
      await expect(
        database.db
          .select({ category: financeBudgets.category, limit: financeBudgets.limit })
          .from(financeBudgets)
          .where(eq(financeBudgets.userId, f.ownerId)),
      ).resolves.toEqual([{ category: "Draft groceries", limit: 12_000 }]);
      await expect(
        database.db
          .select()
          .from(financeAgentActionReviews)
          .where(eq(financeAgentActionReviews.userId, f.ownerId)),
      ).resolves.toEqual([]);
    });

    it("validates reimbursement reconciliation drafts against current cases, credits, and capacity", async () => {
      const f = await draftOwner("Reimbursement drafts");
      const actions = draftService();
      const [allocation] = await database.db
        .insert(financeTransactionAllocations)
        .values({
          allocationOrder: 0,
          amount: 4_200,
          categoryId: f.category.id,
          transactionId: f.transaction.id,
          treatment: "reimbursable",
          userId: f.ownerId,
        })
        .returning();
      const [credit, wrongDirection] = await database.db
        .insert(financeTransactions)
        .values([
          {
            accountId: f.account.id,
            amount: 2_000,
            direction: "income",
            merchant: "Venmo Riley",
            transactionDate: "2026-08-18",
            userId: f.ownerId,
          },
          {
            accountId: f.account.id,
            amount: 2_000,
            direction: "expense",
            merchant: "Not a credit",
            transactionDate: "2026-08-18",
            userId: f.ownerId,
          },
        ])
        .returning();
      if (!allocation || !credit || !wrongDirection)
        throw new Error("Reimbursement fixture failed.");
      const source = (transaction: typeof financeTransactions.$inferSelect) => ({
        accountId: f.account.id,
        provider: "local" as const,
        remoteId: transaction.id,
        revision: transaction.updatedAt.toISOString(),
        sourceType: "finance_transaction" as const,
      });
      const evidence = { sourceRefs: [source(f.transaction)], summary: "Shared groceries." };
      const [open, cancelled] = await database.db
        .insert(financeReimbursements)
        .values([
          {
            allocationId: allocation.id,
            evidence,
            expectedAmount: 2_000,
            payer: "Riley",
            rationale: "Riley owes half.",
            revision: 2,
            userId: f.ownerId,
          },
          {
            allocationId: allocation.id,
            evidence,
            expectedAmount: 1_000,
            payer: "Jordan",
            rationale: "Jordan owed a share.",
            revision: 3,
            status: "cancelled",
            userId: f.ownerId,
          },
        ])
        .returning();
      if (!open || !cancelled) throw new Error("Reimbursement cases failed.");
      const matchEvidence = {
        sourceRefs: [source(f.transaction), source(credit)],
        summary: "Riley paid back.",
      };
      const [match] = await database.db
        .insert(financeReimbursementMatches)
        .values({
          amount: 1_000,
          creditTransactionId: credit.id,
          evidence: matchEvidence,
          rationale: "Riley paid part.",
          reimbursementId: open.id,
          userId: f.ownerId,
        })
        .returning();
      if (!match) throw new Error("Reimbursement match failed.");
      const draft = (input: Record<string, unknown>) =>
        actions.prepareMaintenanceCandidateDraft("reimbursement", input, f.ownerId);
      const why = async (input: Record<string, unknown>) =>
        ((await draft(input)).privatePayload as { why?: string }).why;
      const summary = async (input: Record<string, unknown>) => {
        const prepared = await draft(input);
        expect(prepared.disposition).toBe("prepared");
        return prepared.safeChanges[0]?.summary;
      };

      // Replaying the exact recorded match or cancellation is accepted despite a stale revision.
      await expect(
        summary({
          amount: 10,
          creditTransactionId: credit.id,
          evidence: matchEvidence,
          expectedRevision: 1,
          operation: "match_credit",
          rationale: "Riley paid part.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("Match an observed credit to a reimbursement.");
      await expect(
        summary({
          evidence,
          expectedRevision: 1,
          operation: "cancel",
          rationale: "Jordan will not pay.",
          reimbursementId: cancelled.id,
        }),
      ).resolves.toBe(
        "Cancel the reimbursement and restore its unmatched share to personal spending.",
      );
      await expect(
        summary({
          dueDate: null,
          evidence,
          expectedAmount: 15,
          expectedRevision: 2,
          idempotencyKey: "correct-riley-share",
          operation: "correct_expected",
          payer: "Riley",
          rationale: "Riley owes a little less.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("Correct the expected reimbursement amount and payer.");
      await expect(
        summary({
          evidence: matchEvidence,
          expectedRevision: 2,
          idempotencyKey: "unmatch-riley-credit",
          matchId: match.id,
          operation: "unmatch_credit",
          rationale: "That credit was for something else.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("Remove the incorrect reimbursement credit match.");

      // The open $20 share leaves $22 of the $42 allocation; the cancelled share no longer counts.
      await expect(
        summary({
          allocationId: allocation.id,
          dueDate: null,
          evidence,
          expectedAmount: 22,
          operation: "create",
          payer: "Sam",
          rationale: "Sam owes too.",
        }),
      ).resolves.toBe("Track an expected reimbursement against a reimbursable allocation.");
      await expect(
        why({
          allocationId: allocation.id,
          dueDate: null,
          evidence,
          expectedAmount: 23,
          operation: "create",
          payer: "Sam",
          rationale: "Sam owes too.",
        }),
      ).resolves.toBe("The reimbursement exceeds the allocation's remaining capacity.");
      await expect(
        why({
          amount: 5,
          creditTransactionId: wrongDirection.id,
          evidence,
          expectedRevision: 2,
          operation: "match_credit",
          rationale: "Not income.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("Choose a posted income credit to reconcile.");
      // Older imports stored money from a person as a transfer waiting for its other side.
      await database.db
        .update(financeTransactions)
        .set({
          direction: "transfer",
          providerDirection: "income",
          reconciliationStatus: "candidate",
        })
        .where(eq(financeTransactions.id, wrongDirection.id));
      await expect(
        summary({
          amount: 5,
          creditTransactionId: wrongDirection.id,
          evidence,
          expectedRevision: 2,
          operation: "match_credit",
          rationale: "Riley paid the rest.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("Match an observed credit to a reimbursement.");
      await expect(
        why({
          amount: 15,
          creditTransactionId: credit.id,
          evidence,
          expectedRevision: 2,
          operation: "match_credit",
          rationale: "Too much.",
          reimbursementId: open.id,
        }),
      ).resolves.toBe("The credit or reimbursement no longer has the requested remaining amount.");
    });

    it("keeps a breakdown one-off until its merchant history supports a reusable rule", async () => {
      const f = await draftOwner("Breakdown rules");
      const actions = draftService();
      const breakdown = (transaction: typeof financeTransactions.$inferSelect) => ({
        allocations: [{ amount: 42, categoryId: f.category.id, rationale: "Groceries." }],
        expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
        futureRule: { categoryId: f.category.id, rationale: "Always groceries." },
        id: transaction.id,
        rationale: "Weekly shop.",
      });
      const why = async (transaction: typeof financeTransactions.$inferSelect) =>
        (
          (
            await actions.prepareMaintenanceCandidateDraft(
              "transaction_breakdown",
              breakdown(transaction),
              f.ownerId,
            )
          ).privatePayload as { why?: string }
        ).why;
      await expect(why(f.transaction)).resolves.toBe(
        "A reusable merchant rule needs an identified merchant; save this as a one-off breakdown instead.",
      );
      const [merchant] = await database.db
        .insert(financeMerchants)
        .values({ displayName: "Draft market", normalizedName: "draft market", userId: f.ownerId })
        .returning();
      if (!merchant) throw new Error("Merchant fixture failed.");
      const [withMerchant] = await database.db
        .update(financeTransactions)
        .set({ merchantId: merchant.id, updatedAt: new Date(now.getTime() + 1_000) })
        .where(eq(financeTransactions.id, f.transaction.id))
        .returning();
      if (!withMerchant) throw new Error("Merchant transaction fixture failed.");
      await expect(why(withMerchant)).resolves.toBe(
        "This merchant history is not eligible for a reusable rule. Keep the breakdown one-off or provide a separately reviewed merchant rule.",
      );
    });

    it("rejects an action kind outside the supported families", async () => {
      const f = await draftOwner("Unsupported kind");
      await expect(
        draftService().prepareMaintenanceCandidateDraft(
          "maintenance_turn" as SupportedActionKind,
          {},
          f.ownerId,
        ),
      ).rejects.toMatchObject({
        code: "invalid_request",
        message: "Unsupported Finance action kind: maintenance_turn.",
      });
    });
  });

  it("keeps reimbursement answers that do not fit the question's evidence pending", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Answer kind bank",
        name: "Answer kind checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: `Answer kind ${crypto.randomUUID()}`,
        slug: `answer-kind-${crypto.randomUUID()}`,
        userId,
      })
      .returning();
    if (!account || !category) throw new Error("Answer kind fixture failed.");
    const [expense, pendingCredit, credit] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 9_000,
          category: category.name,
          categoryId: category.id,
          direction: "expense",
          merchant: "Answer kind dinner",
          transactionDate: "2026-08-17",
          userId,
        },
        {
          accountId: account.id,
          amount: 3_000,
          direction: "income",
          merchant: "Pending Venmo",
          pending: true,
          transactionDate: "2026-08-18",
          userId,
        },
        {
          accountId: account.id,
          amount: 3_000,
          direction: "income",
          merchant: "Posted Venmo",
          transactionDate: "2026-08-18",
          userId,
        },
      ])
      .returning();
    if (!expense || !pendingCredit || !credit) throw new Error("Answer kind transactions failed.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 9_000,
        categoryId: category.id,
        transactionId: expense.id,
        treatment: "reimbursable",
        userId,
      })
      .returning();
    if (!allocation) throw new Error("Answer kind allocation failed.");
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        allocationId: allocation.id,
        evidence: { sourceRefs: [], summary: "Shared dinner" },
        expectedAmount: 3_000,
        payer: "Sam",
        rationale: "Sam owes a share.",
        userId,
      })
      .returning();
    if (!reimbursement) throw new Error("Answer kind reimbursement failed.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const ask = async (
      transaction: typeof financeTransactions.$inferSelect,
      candidate: Record<string, unknown>,
      answer: Record<string, unknown>,
    ) => {
      const question = await storeReimbursementQuestion(database, {
        accountId: account.id,
        candidate: { ...candidate, transactionId: transaction.id },
        transaction,
        userId,
      });
      const result = await service.answerQuestion(question.id, JSON.stringify({ answer }), {
        principal: agent(userId, "maintenance-answerer"),
        requestId: `answer-kind-${crypto.randomUUID()}`,
      });
      const [stored] = await database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, question.id));
      expect(stored?.status).toBe("pending");
      return result;
    };
    const expenseCandidate = { allocationIds: [allocation.id] };
    const creditCandidate = { reimbursementIds: [reimbursement.id] };
    await expect(
      ask(expense, expenseCandidate, { kind: "not_reimbursement" }),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: "Choose an expense reimbursement answer for this expense." },
    });
    await expect(ask(credit, creditCandidate, { kind: "not_sure" })).resolves.toMatchObject({
      status: "needs_input",
      question: { why: "The incoming credit still needs a reimbursement decision." },
    });
    await expect(
      ask(credit, creditCandidate, { kind: "entirely_personal", rationale: "Mine." }),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: "Choose a credit reimbursement answer for this incoming credit." },
    });
    await expect(
      ask(pendingCredit, creditCandidate, { kind: "not_reimbursement" }),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: "The reimbursement credit must remain a posted income transaction." },
    });
    await expect(
      ask(expense, creditCandidate, { kind: "not_reimbursement" }),
    ).resolves.toMatchObject({
      status: "needs_input",
      question: { why: "The reimbursement credit must remain a posted income transaction." },
    });
  });

  it("replays only the exact recorded answer to a terminal question and keeps malformed answers recoverable", async () => {
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Terminal question bank",
        name: "Terminal question checking",
        provider: "manual",
        status: "manual",
        userId,
      })
      .returning();
    if (!account) throw new Error("Terminal question account failed.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 2_500,
        direction: "expense",
        merchant: "Terminal question lunch",
        transactionDate: "2026-08-17",
        userId,
      })
      .returning();
    if (!transaction) throw new Error("Terminal question transaction failed.");
    const service = createFinanceActionService({
      db: database.db,
      finances: createFinanceService({ db: database.db, now: () => now }),
      now: () => now,
    });
    const context = { principal: user(userId), requestId: "terminal-question" };
    const question = async () =>
      storeReimbursementQuestion(database, {
        accountId: account.id,
        candidate: { allocationIds: [crypto.randomUUID()], transactionId: transaction.id },
        transaction,
        userId,
      });

    await expect(
      service.answerQuestion(crypto.randomUUID(), "anything", context),
    ).rejects.toMatchObject({ code: "not_found", message: "The Finance question was not found." });

    // A JSON value that is not an answer object leaves the question open for a retry.
    const open = await question();
    await expect(service.answerQuestion(open.id, "[1, 2]", context)).resolves.toMatchObject({
      question: { id: open.id },
      status: "needs_input",
    });

    const recorded = await question();
    const outcome = { result: { id: transaction.id }, status: "applied" };
    await database.db
      .update(financeAgentActionReviews)
      .set({
        privatePayload: {
          ...(recorded.privatePayload as object),
          answer: "Lunch with Sam",
          outcome,
        },
        status: "applied",
      })
      .where(eq(financeAgentActionReviews.id, recorded.id));
    await expect(service.answerQuestion(recorded.id, " Lunch with Sam ", context)).resolves.toEqual(
      outcome,
    );
    await expect(service.answerQuestion(recorded.id, "Dinner", context)).rejects.toMatchObject({
      code: "conflict",
      message: "This Finance question has already been answered.",
    });

    const unrecorded = await question();
    await database.db
      .update(financeAgentActionReviews)
      .set({ status: "dismissed" })
      .where(eq(financeAgentActionReviews.id, unrecorded.id));
    await expect(
      service.answerQuestion(
        unrecorded.id,
        JSON.stringify({ answer: { kind: "not_sure" } }),
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "This Finance question has already been answered.",
    });
  });

  it("refuses to settle an unknown or differently committed maintenance candidate", async () => {
    const fixture = await createSettlementFixture({ bypass: false, label: "Settlement boundary" });
    const context = { principal: agent(fixture.ownerId), requestId: "settlement-boundary" };
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        crypto.randomUUID(),
        fixture.candidate.revision,
        context,
      ),
    ).rejects.toMatchObject({
      code: "not_found",
      message: "The Finance maintenance candidate is not available.",
    });
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        `sha256:${"f".repeat(64)}`,
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance candidate changed before settlement.",
    });
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        crypto.randomUUID(),
        fixture.candidate.revision,
        {
          principal: user(fixture.ownerId),
          requestId: "settlement-boundary-person",
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const [savedRun] = await database.db
      .select({ checkpoint: workspaceMaintenanceRuns.checkpoint })
      .from(workspaceMaintenanceRuns)
      .where(eq(workspaceMaintenanceRuns.id, fixture.run.id));
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ checkpoint: { phase: "prepare" } })
      .where(eq(workspaceMaintenanceRuns.id, fixture.run.id));
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        fixture.candidate.revision,
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The Finance maintenance run changed before settlement.",
    });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ checkpoint: savedRun?.checkpoint ?? null })
      .where(eq(workspaceMaintenanceRuns.id, fixture.run.id));
    await database.db
      .update(financeMaintenanceCandidates)
      .set({ state: "committed", updatedAt: now })
      .where(eq(financeMaintenanceCandidates.id, fixture.candidate.id));
    await expect(
      fixture.actions.settleFinanceMaintenanceCandidate(
        fixture.candidate.id,
        `sha256:${"f".repeat(64)}`,
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The committed candidate has a different exact revision.",
    });
    expect(
      await database.db
        .select({ categoryId: financeTransactions.categoryId })
        .from(financeTransactions)
        .where(
          inArray(
            financeTransactions.id,
            fixture.transactions.map((item) => item.id),
          ),
        ),
    ).toEqual(fixture.transactions.map(() => ({ categoryId: null })));
  });
});
