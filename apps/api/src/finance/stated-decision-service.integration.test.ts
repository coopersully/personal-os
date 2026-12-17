import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeCategories,
  financeClassificationDecisions,
  financeEconomicEvents,
  financeMaintenanceRuns,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createFinanceStatusService } from "../finance-status-service.js";
import type { Principal } from "../types.js";
import { findUnverifiedLegacyFinanceEffects } from "./legacy-maintenance-evidence.js";
import { createFinanceStatedDecisionService } from "./stated-decision-service.js";

const legacyAt = new Date("2026-07-15T12:00:00Z");
const nowAt = new Date("2026-12-15T12:00:00Z");

describe.sequential("Finance upkeep blockers and stated decisions", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  /** Nine historical category changes awaiting confirmation, as in the reported case. */
  async function fixture(count = 9) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Stated decisions",
        email: `stated-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Owner missing.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: owner.id,
        name: "Manual cash",
        institution: "Fixture bank",
        syncState: "current",
        kind: "cash",
        provider: "manual",
        status: "manual",
        balance: 100_000,
      })
      .returning();
    if (!account) throw new Error("Account missing.");
    const [groceries, dining] = await database.db
      .insert(financeCategories)
      .values([
        { userId: owner.id, name: "Groceries", slug: "groceries", group: "essentials" },
        { userId: owner.id, name: "Dining", slug: "dining", group: "lifestyle" },
      ])
      .returning();
    if (!groceries || !dining) throw new Error("Categories missing.");
    const transactions = await database.db
      .insert(financeTransactions)
      .values(
        Array.from({ length: count }, (_, index) => ({
          userId: owner.id,
          accountId: account.id,
          amount: 1000 + index,
          transactionDate: `2026-07-${String(index + 1).padStart(2, "0")}`,
          merchant: index === 0 ? "Joe's Pizza" : `Historical merchant ${index}`,
          direction: "expense" as const,
          category: "Groceries",
          categoryId: groceries.id,
          categorySource: "agent" as const,
          categoryConfidence: 8_100,
          categoryDecidedAt: legacyAt,
          categoryRationale: "Legacy maintenance guess",
          needsReview: true,
        })),
      )
      .returning();
    await database.db.insert(financeTransactionAllocations).values(
      transactions.map((transaction) => ({
        userId: owner.id,
        transactionId: transaction.id,
        categoryId: groceries.id,
        amount: transaction.amount,
        allocationOrder: 0,
        rationale: "Legacy allocation",
      })),
    );
    const legacyRunId = crypto.randomUUID();
    await database.db
      .insert(financeMaintenanceRuns)
      .values({ id: legacyRunId, userId: owner.id, scope: { type: "all" } });
    const revisions = await database.db
      .insert(financeTransactionRevisions)
      .values(
        transactions.map((transaction) => ({
          userId: owner.id,
          transactionId: transaction.id,
          version: 1,
          changes: { category: { before: null, after: "Groceries" } },
          provenance: { actorType: "agent", maintenanceRunId: legacyRunId },
          createdAt: legacyAt,
        })),
      )
      .returning();
    const scopes = ["finances:read", "finances:write", "finances:execute"] as const;
    const [grant] = await database.db
      .insert(accessTokens)
      .values({
        userId: owner.id,
        name: "Stated decisions agent",
        tokenHash: `stated-${crypto.randomUUID()}`,
        scopes: [...scopes],
      })
      .returning();
    if (!grant) throw new Error("Grant missing.");
    // The owner's standing consent for agent execution, as agent categorization requires.
    await database.db
      .insert(executionPolicySettings)
      .values({ userId: owner.id, reviewBypassEnabled: true });
    const agent: Principal = {
      actorId: grant.id,
      actorType: "agent",
      scopes: new Set(["finances:read", "finances:write", "finances:execute"]),
      userId: owner.id,
    };
    const ownerSession: Principal = {
      actorId: owner.id,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write", "finances:execute"]),
      userId: owner.id,
    };
    return {
      account,
      agent,
      dining,
      groceries,
      legacyRunId,
      owner,
      ownerSession,
      revisions,
      transactions,
    };
  }

  function statusService() {
    return createFinanceStatusService({
      db: database.db,
      now: () => nowAt,
      assistant: {} as never,
      finances: {} as never,
      goals: {} as never,
      maintenance: {} as never,
    });
  }

  async function readTransaction(id: string) {
    const [row] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, id));
    if (!row) throw new Error("Transaction missing.");
    return row;
  }

  async function activeAllocations(id: string) {
    return database.db
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.transactionId, id),
          eq(financeTransactionAllocations.state, "active"),
        ),
      );
  }

  function decision(
    effectId: string,
    transaction: { id: string; updatedAt: Date },
    categoryId: string,
    statement = "Joe's Pizza is Dining.",
  ) {
    return {
      effectId,
      transactionId: transaction.id,
      expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
      categoryId,
      statement,
      statedAt: "2026-12-15T11:59:00.000Z",
    };
  }

  it("lists every unverified change blocking upkeep, never only the first", async () => {
    const setup = await fixture();
    // A bank timestamp is shown as the owner's local posting day, never thrown on.
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, setup.owner.id));
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2026-07-02T02:30:00.000Z" })
      .where(eq(financeTransactions.id, setup.transactions[0]?.id as string));
    const status = await statusService().getFinanceStatus(setup.owner.id, {
      type: "all_outstanding",
    });
    expect(status.state).toBe("blocked");
    expect(status.work.blocked).toBe(9);
    const stack = status.details.unverifiedEffects;
    expect(stack?.total).toBe(9);
    expect(stack?.items).toHaveLength(9);
    expect(stack?.items.map((item) => item.transactionIds[0]).toSorted()).toEqual(
      setup.transactions.map((row) => row.id).toSorted(),
    );
    expect(stack?.items[0]).toMatchObject({
      acceptsStatedDecision: true,
      code: "legacy_maintenance_unverified",
      kind: "classification",
      legacyRunId: setup.legacyRunId,
      transactions: [
        {
          amount: 10,
          category: "Groceries",
          categoryId: setup.groceries.id,
          date: "2026-07-01",
          merchant: "Joe's Pizza",
        },
      ],
    });
    const blocker = status.freshness.blockers.find(
      (item) => item.code === "legacy_maintenance_unverified",
    );
    expect(blocker?.message).toContain("9 Finance effect(s)");
    expect(blocker?.message).not.toContain(setup.transactions[0]?.id);
    expect(blocker?.recovery).toContain("record_finance_stated_decisions");
    expect(status.recommendedNextOperation).toEqual({
      href: "/finances/transactions",
      label: "Review 9 unverified Finance change(s)",
      operation: "review_finance_unverified_effects",
    });
    expect(status.validNextOperations.map((operation) => operation.operation)).toEqual([
      "review_finance_unverified_effects",
      "record_finance_stated_decisions",
    ]);
  });

  it("records a person-stated decision through the categorization guards and undoes it exactly", async () => {
    const setup = await fixture(2);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [pizza, other] = setup.transactions;
    const [pizzaEffect, otherEffect] = setup.revisions;
    if (!pizza || !other || !pizzaEffect || !otherEffect) throw new Error("Fixture missing.");
    // An ordinary agent write is agent work and does not verify the legacy change.
    await database.db.insert(financeTransactionRevisions).values({
      userId: setup.owner.id,
      transactionId: pizza.id,
      version: 2,
      changes: { meaning: { before: null, after: "Food" } },
      provenance: { actorType: "agent", actorId: setup.agent.actorId, maintenanceRunId: null },
      createdAt: nowAt,
    });
    expect(
      await findUnverifiedLegacyFinanceEffects(database.db, setup.owner.id, {
        type: "all_outstanding",
      }),
    ).toHaveLength(2);
    // An unrelated open review on the other transaction must stay open and flagged.
    const [openReview] = await database.db
      .insert(financeReviewCases)
      .values({
        userId: setup.owner.id,
        transactionId: other.id,
        reason: "low_confidence",
        status: "open",
      })
      .returning();

    await expect(
      service.recordStatedDecisions(
        { principal: setup.ownerSession, requestId: "user" },
        { decisions: [decision(pizzaEffect.id, pizza, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.recordStatedDecisions(
        {
          principal: { ...setup.agent, scopes: new Set(["finances:read", "finances:write"]) },
          requestId: "no-execute",
        },
        { decisions: [decision(pizzaEffect.id, pizza, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "stale" },
        {
          decisions: [
            {
              ...decision(pizzaEffect.id, pizza, setup.dining.id),
              expectedTransactionUpdatedAt: legacyAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const result = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "stated" },
      {
        decisions: [
          decision(pizzaEffect.id, pizza, setup.dining.id),
          decision(otherEffect.id, other, setup.groceries.id, "Yes, that one is groceries."),
        ],
      },
    );
    expect(result.remainingUnverifiedEffects).toBe(0);
    expect(result.recorded).toEqual([
      expect.objectContaining({
        category: { before: "Groceries", after: "Dining" },
        outcome: "corrected",
        provenance: expect.objectContaining({
          actorType: "agent",
          actorId: setup.agent.actorId,
          decidedBy: "owner",
          statement: "Joe's Pizza is Dining.",
          statedAt: "2026-12-15T11:59:00.000Z",
        }),
      }),
      expect.objectContaining({
        category: { before: "Groceries", after: "Groceries" },
        outcome: "confirmed",
      }),
    ]);
    expect(await readTransaction(pizza.id)).toMatchObject({
      category: "Dining",
      categoryId: setup.dining.id,
      categorySource: "agent",
      categoryConfidence: 10_000,
      needsReview: false,
    });
    // Spending follows the category: the single personal allocation moves with it.
    expect(await activeAllocations(pizza.id)).toEqual([
      expect.objectContaining({ amount: pizza.amount, categoryId: setup.dining.id }),
    ]);
    expect(
      await database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, pizza.id)),
    ).toEqual([
      expect.objectContaining({
        categoryId: setup.dining.id,
        outcome: "applied",
        retractedAt: null,
        source: "agent",
      }),
    ]);
    // Confirming the other transaction leaves its unrelated review open and flagged.
    expect(await readTransaction(other.id)).toMatchObject({
      categoryId: setup.groceries.id,
      needsReview: true,
    });
    expect(
      (
        await database.db
          .select()
          .from(financeReviewCases)
          .where(eq(financeReviewCases.id, openReview?.id as string))
      )[0]?.status,
    ).toBe("open");
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, setup.owner.id),
          eq(auditEvents.action, "finance.stated_decision_recorded"),
        ),
      );
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ actorType: "agent", actorId: setup.agent.actorId });
    expect(audits.map((row) => row.after?.decidedBy)).toEqual(["owner", "owner"]);
    const status = await statusService().getFinanceStatus(setup.owner.id, {
      type: "all_outstanding",
    });
    expect(status.details.unverifiedEffects).toEqual({ items: [], total: 0 });
    expect(
      status.freshness.blockers.some((item) => item.code === "legacy_maintenance_unverified"),
    ).toBe(false);

    const recordedPizza = result.recorded[0];
    if (!recordedPizza) throw new Error("Decision missing.");
    const { decisionId, transactionUpdatedAt } = recordedPizza;
    await expect(
      service.undoStatedDecision(
        {
          principal: { ...setup.agent, scopes: new Set(["finances:read", "finances:write"]) },
          requestId: "no-execute",
        },
        decisionId,
        { expectedTransactionUpdatedAt: transactionUpdatedAt },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "stale" }, decisionId, {
        expectedTransactionUpdatedAt: pizza.updatedAt.toISOString(),
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    // The owner can retract it from a signed-in session; every changed field is restored.
    const undo = await service.undoStatedDecision(
      { principal: setup.ownerSession, requestId: "undo" },
      decisionId,
      { expectedTransactionUpdatedAt: transactionUpdatedAt },
    );
    expect(undo.category).toEqual({ before: "Dining", after: "Groceries" });
    expect(await readTransaction(pizza.id)).toMatchObject({
      category: "Groceries",
      categoryConfidence: 8_100,
      categoryDecidedAt: legacyAt,
      categoryId: setup.groceries.id,
      categoryRationale: "Legacy maintenance guess",
      categorySource: "agent",
      needsReview: true,
    });
    expect(await activeAllocations(pizza.id)).toEqual([
      expect.objectContaining({
        amount: pizza.amount,
        categoryId: setup.groceries.id,
        rationale: "Legacy allocation",
      }),
    ]);
    expect(
      (
        await database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.transactionId, pizza.id))
      )[0]?.retractedAt,
    ).toEqual(nowAt);
    const [undoAudit] = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, setup.owner.id),
          eq(auditEvents.action, "finance.stated_decision_undone"),
        ),
      );
    expect(undoAudit).toMatchObject({ actorType: "user", actorId: setup.owner.id });
    // The owner's retraction reopens the effect; it is not itself a decision.
    expect(
      (
        await findUnverifiedLegacyFinanceEffects(database.db, setup.owner.id, {
          type: "all_outstanding",
        })
      ).map((effect) => effect.effectId),
    ).toEqual([pizzaEffect.id]);
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "again" }, decisionId, {
        expectedTransactionUpdatedAt: undo.transactionUpdatedAt,
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "missing" }, pizzaEffect.id, {
        expectedTransactionUpdatedAt: undo.transactionUpdatedAt,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    // A settled effect cannot be decided again.
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "settled" },
        {
          decisions: [
            decision(otherEffect.id, await readTransaction(other.id), setup.groceries.id),
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("refuses transfers, splits, reimbursements and relationship effects with a pointer to Finances Review", async () => {
    const setup = await fixture(5);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [first, second, third, candidate, split] = setup.transactions;
    const [firstEffect, , , candidateEffect, splitEffect] = setup.revisions;
    if (!first || !second || !third || !candidate || !split) throw new Error("Fixture missing.");
    if (!firstEffect || !candidateEffect || !splitEffect) throw new Error("Fixture missing.");
    const [event] = await database.db
      .insert(financeEconomicEvents)
      .values({ userId: setup.owner.id, kind: "transfer", stableKey: crypto.randomUUID() })
      .returning();
    if (!event) throw new Error("Event missing.");
    const [relationship] = await database.db
      .insert(financeTransactionRelationships)
      .values({
        userId: setup.owner.id,
        economicEventId: event.id,
        relationship: "transfer",
        transactionIds: [second.id, third.id],
        rationale: "Legacy link",
        provenance: { actorType: "agent", maintenanceRunId: setup.legacyRunId },
      })
      .returning();
    if (!relationship) throw new Error("Relationship missing.");
    const status = await statusService().getFinanceStatus(setup.owner.id, {
      type: "all_outstanding",
    });
    expect(
      status.details.unverifiedEffects?.items.find((item) => item.effectId === relationship.id),
    ).toMatchObject({ acceptsStatedDecision: false, kind: "relationship" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "relationship" },
        { decisions: [decision(relationship.id, second, setup.groceries.id)] },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "category" },
        { decisions: [decision(firstEffect.id, first, crypto.randomUUID())] },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    // An ambiguous transfer needs the person's interactive decision.
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "candidate" })
      .where(eq(financeTransactions.id, candidate.id));
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "candidate" },
        {
          decisions: [
            decision(candidateEffect.id, await readTransaction(candidate.id), setup.dining.id),
          ],
        },
      ),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: expect.stringContaining("Finances Review"),
    });
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "not_applicable" })
      .where(eq(financeTransactions.id, candidate.id));
    await database.db.insert(financeReviewCases).values({
      userId: setup.owner.id,
      transactionId: candidate.id,
      reason: "possible_transfer",
      status: "open",
    });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "possible-transfer" },
        {
          decisions: [
            decision(candidateEffect.id, await readTransaction(candidate.id), setup.dining.id),
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });

    // A split breakdown is never replaced by a single relayed category.
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, split.id));
    await database.db.insert(financeTransactionAllocations).values([
      {
        userId: setup.owner.id,
        transactionId: split.id,
        categoryId: setup.groceries.id,
        amount: split.amount - 400,
        allocationOrder: 0,
      },
      {
        userId: setup.owner.id,
        transactionId: split.id,
        categoryId: setup.dining.id,
        amount: 400,
        allocationOrder: 1,
      },
    ]);
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "split" },
        { decisions: [decision(splitEffect.id, split, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("Finances Review"),
    });
    // A legacy split relationship is refused the same way.
    const [splitEvent] = await database.db
      .insert(financeEconomicEvents)
      .values({ userId: setup.owner.id, kind: "split", stableKey: crypto.randomUUID() })
      .returning();
    await database.db.insert(financeTransactionRelationships).values({
      userId: setup.owner.id,
      economicEventId: splitEvent?.id as string,
      relationship: "split",
      transactionIds: [first.id],
      rationale: "Owner split",
      provenance: { actorType: "user", maintenanceRunId: null },
    });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "legacy-split" },
        { decisions: [decision(firstEffect.id, first, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("part of a split"),
    });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "missing" },
        {
          decisions: [
            {
              ...decision(firstEffect.id, first, setup.dining.id),
              transactionId: crypto.randomUUID(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("never undoes over an owner's later choice", async () => {
    const setup = await fixture(2);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [first, second] = setup.transactions;
    const [firstEffect, secondEffect] = setup.revisions;
    if (!first || !second || !firstEffect || !secondEffect) throw new Error("Fixture missing.");
    const recorded = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "record" },
      {
        decisions: [
          decision(firstEffect.id, first, setup.dining.id),
          decision(secondEffect.id, second, setup.dining.id),
        ],
      },
    );
    const [firstDecision, secondDecision] = recorded.recorded;
    if (!firstDecision || !secondDecision) throw new Error("Decision missing.");
    // The owner recategorizes in the app without a revision row.
    const ownerChangedAt = new Date("2026-12-15T13:00:00Z");
    await database.db
      .update(financeTransactions)
      .set({ category: "Groceries", categoryId: setup.groceries.id, updatedAt: ownerChangedAt })
      .where(eq(financeTransactions.id, first.id));
    await expect(
      service.undoStatedDecision(
        { principal: setup.agent, requestId: "old" },
        firstDecision.decisionId,
        {
          expectedTransactionUpdatedAt: firstDecision.transactionUpdatedAt,
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.undoStatedDecision(
        { principal: setup.agent, requestId: "new" },
        firstDecision.decisionId,
        {
          expectedTransactionUpdatedAt: ownerChangedAt.toISOString(),
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await readTransaction(first.id)).toMatchObject({ categoryId: setup.groceries.id });
    // A later recorded category revision also blocks undo.
    await database.db.insert(financeTransactionRevisions).values({
      userId: setup.owner.id,
      transactionId: second.id,
      version: 10,
      changes: { category: { before: "Dining", after: "Dining" } },
      provenance: { actorType: "user", maintenanceRunId: null },
    });
    await expect(
      service.undoStatedDecision(
        { principal: setup.agent, requestId: "late" },
        secondDecision.decisionId,
        { expectedTransactionUpdatedAt: secondDecision.transactionUpdatedAt },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("needs the owner's review bypass and an active grant, but the owner can always retract", async () => {
    const setup = await fixture(2);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [first, second] = setup.transactions;
    const [firstEffect, secondEffect] = setup.revisions;
    if (!first || !second || !firstEffect || !secondEffect) throw new Error("Fixture missing.");
    const recorded = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "record" },
      { decisions: [decision(firstEffect.id, first, setup.dining.id)] },
    );
    const firstDecision = recorded.recorded[0];
    if (!firstDecision) throw new Error("Decision missing.");
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, setup.owner.id));
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "no-bypass" },
        { decisions: [decision(secondEffect.id, second, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("bypass") });
    await expect(
      service.undoStatedDecision(
        { principal: setup.agent, requestId: "no-bypass-undo" },
        firstDecision.decisionId,
        { expectedTransactionUpdatedAt: firstDecision.transactionUpdatedAt },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await readTransaction(second.id)).toMatchObject({ categoryId: setup.groceries.id });
    // A revoked grant is refused even with the bypass back on.
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true })
      .where(eq(executionPolicySettings.userId, setup.owner.id));
    await database.db
      .update(accessTokens)
      .set({ revokedAt: nowAt })
      .where(eq(accessTokens.id, setup.agent.actorId));
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "revoked" },
        { decisions: [decision(secondEffect.id, second, setup.dining.id)] },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, setup.owner.id));
    const undo = await service.undoStatedDecision(
      { principal: setup.ownerSession, requestId: "owner-undo" },
      firstDecision.decisionId,
      { expectedTransactionUpdatedAt: firstDecision.transactionUpdatedAt },
    );
    expect(undo.category).toEqual({ before: "Dining", after: "Groceries" });
    expect(await readTransaction(first.id)).toMatchObject({ categoryId: setup.groceries.id });
  });

  it("orders batch locks and keeps allocations on the decided category", async () => {
    const setup = await fixture(4);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [a, b, outOfStep, pending] = setup.transactions;
    const [aEffect, bEffect, outOfStepEffect, pendingEffect] = setup.revisions;
    if (!a || !b || !outOfStep || !pending) throw new Error("Fixture missing.");
    if (!aEffect || !bEffect || !outOfStepEffect || !pendingEffect)
      throw new Error("Fixture missing.");
    // Opposite orders: one batch wins, the other sees settled effects; neither deadlocks.
    const results = await Promise.allSettled([
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "ab" },
        {
          decisions: [
            decision(aEffect.id, a, setup.dining.id),
            decision(bEffect.id, b, setup.dining.id),
          ],
        },
      ),
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "ba" },
        {
          decisions: [
            decision(bEffect.id, b, setup.dining.id),
            decision(aEffect.id, a, setup.dining.id),
          ],
        },
      ),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected");
    expect((rejected as PromiseRejectedResult).reason).toMatchObject({ code: "conflict" });
    const winner = results.find((result) => result.status === "fulfilled") as
      | PromiseFulfilledResult<Awaited<ReturnType<typeof service.recordStatedDecisions>>>
      | undefined;
    // The response keeps the request order.
    expect(winner?.value.recorded.map((item) => item.transactionId)).toHaveLength(2);

    // A confirmation moves an out-of-step allocation onto the confirmed category.
    await database.db
      .update(financeTransactionAllocations)
      .set({ categoryId: setup.dining.id })
      .where(eq(financeTransactionAllocations.transactionId, outOfStep.id));
    const confirmed = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "confirm" },
      { decisions: [decision(outOfStepEffect.id, outOfStep, setup.groceries.id, "Groceries.")] },
    );
    expect(confirmed.recorded[0]?.outcome).toBe("confirmed");
    expect(await activeAllocations(outOfStep.id)).toEqual([
      expect.objectContaining({ categoryId: setup.groceries.id }),
    ]);

    // A pending decision changes no allocation; one created after posting returns on undo.
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, pending.id));
    await database.db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, pending.id));
    const pendingRecord = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "pending" },
      {
        decisions: [decision(pendingEffect.id, await readTransaction(pending.id), setup.dining.id)],
      },
    );
    expect(await activeAllocations(pending.id)).toEqual([]);
    const posted = await database.db
      .update(financeTransactions)
      .set({ pending: false })
      .where(eq(financeTransactions.id, pending.id))
      .returning();
    await database.db.insert(financeTransactionAllocations).values({
      userId: setup.owner.id,
      transactionId: pending.id,
      categoryId: setup.dining.id,
      amount: pending.amount,
      allocationOrder: 0,
      rationale: "Backfill",
    });
    await service.undoStatedDecision(
      { principal: setup.ownerSession, requestId: "undo-pending" },
      pendingRecord.recorded[0]?.decisionId as string,
      { expectedTransactionUpdatedAt: posted[0]?.updatedAt.toISOString() as string },
    );
    expect(await activeAllocations(pending.id)).toEqual([
      expect.objectContaining({ categoryId: setup.groceries.id, rationale: "Backfill" }),
    ]);
  });
});
