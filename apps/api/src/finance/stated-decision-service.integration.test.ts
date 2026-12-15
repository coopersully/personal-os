import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeEconomicEvents,
  financeMaintenanceRuns,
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
          needsReview: false,
        })),
      )
      .returning();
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
    const agent: Principal = {
      actorId: "agent-connection",
      actorType: "agent",
      scopes: new Set(["finances:read", "finances:write"]),
      userId: owner.id,
    };
    return { account, agent, dining, groceries, legacyRunId, owner, revisions, transactions };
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

  it("lists every unverified change blocking upkeep, never only the first", async () => {
    const setup = await fixture();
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

  it("records a person-stated decision with distinct provenance, clears the blocker and can be undone", async () => {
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
      changes: { category: { before: "Groceries", after: "Dining" } },
      provenance: { actorType: "agent", actorId: "agent-connection", maintenanceRunId: null },
      createdAt: nowAt,
    });
    expect(
      await findUnverifiedLegacyFinanceEffects(database.db, setup.owner.id, {
        type: "all_outstanding",
      }),
    ).toHaveLength(2);

    await expect(
      service.recordStatedDecisions(
        { principal: { ...setup.agent, actorType: "user" }, requestId: "user" },
        {
          decisions: [
            {
              effectId: pizzaEffect.id,
              transactionId: pizza.id,
              expectedTransactionUpdatedAt: pizza.updatedAt.toISOString(),
              categoryId: setup.dining.id,
              statement: "Joe's Pizza is Dining.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "stale" },
        {
          decisions: [
            {
              effectId: pizzaEffect.id,
              transactionId: pizza.id,
              expectedTransactionUpdatedAt: legacyAt.toISOString(),
              categoryId: setup.dining.id,
              statement: "Joe's Pizza is Dining.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const result = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "stated" },
      {
        decisions: [
          {
            effectId: pizzaEffect.id,
            transactionId: pizza.id,
            expectedTransactionUpdatedAt: pizza.updatedAt.toISOString(),
            categoryId: setup.dining.id,
            statement: "Joe's Pizza is Dining.",
            statedAt: "2026-12-15T11:59:00.000Z",
          },
          {
            effectId: otherEffect.id,
            transactionId: other.id,
            expectedTransactionUpdatedAt: other.updatedAt.toISOString(),
            categoryId: setup.groceries.id,
            statement: "Yes, that one is groceries.",
            statedAt: "2026-12-15T11:59:30.000Z",
          },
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
          actorId: "agent-connection",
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
    const [updated] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, pizza.id));
    expect(updated).toMatchObject({
      category: "Dining",
      categoryId: setup.dining.id,
      categorySource: "agent",
    });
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
    expect(audits[0]).toMatchObject({ actorType: "agent", actorId: "agent-connection" });
    expect(audits.map((row) => row.after?.decidedBy)).toEqual(["owner", "owner"]);
    const status = await statusService().getFinanceStatus(setup.owner.id, {
      type: "all_outstanding",
    });
    expect(status.details.unverifiedEffects).toEqual({ items: [], total: 0 });
    expect(
      status.freshness.blockers.some((item) => item.code === "legacy_maintenance_unverified"),
    ).toBe(false);

    const decisionId = result.recorded[0]?.decisionId;
    if (!decisionId) throw new Error("Decision missing.");
    await expect(
      service.undoStatedDecision(
        { principal: { ...setup.agent, actorType: "user" }, requestId: "u" },
        decisionId,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    const undo = await service.undoStatedDecision(
      { principal: setup.agent, requestId: "undo" },
      decisionId,
    );
    expect(undo.category).toEqual({ before: "Dining", after: "Groceries" });
    const [restored] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, pizza.id));
    expect(restored).toMatchObject({ category: "Groceries", categoryId: setup.groceries.id });
    expect(
      (
        await findUnverifiedLegacyFinanceEffects(database.db, setup.owner.id, {
          type: "all_outstanding",
        })
      ).map((effect) => effect.effectId),
    ).toEqual([pizzaEffect.id]);
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "again" }, decisionId),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "missing" }, pizzaEffect.id),
    ).rejects.toMatchObject({ code: "not_found" });
    // A settled effect cannot be decided again; a relationship needs review in nohmi.
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "settled" },
        {
          decisions: [
            {
              effectId: otherEffect.id,
              transactionId: other.id,
              expectedTransactionUpdatedAt: (
                await database.db
                  .select()
                  .from(financeTransactions)
                  .where(eq(financeTransactions.id, other.id))
              )[0]?.updatedAt.toISOString() as string,
              categoryId: setup.groceries.id,
              statement: "Groceries.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("refuses stated decisions for relationship effects and later category changes on undo", async () => {
    const setup = await fixture(3);
    const service = createFinanceStatedDecisionService({ db: database.db, now: () => nowAt });
    const [first, second, third] = setup.transactions;
    const [firstEffect] = setup.revisions;
    if (!first || !second || !third || !firstEffect) throw new Error("Fixture missing.");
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
        {
          decisions: [
            {
              effectId: relationship.id,
              transactionId: second.id,
              expectedTransactionUpdatedAt: second.updatedAt.toISOString(),
              categoryId: setup.groceries.id,
              statement: "That is a transfer.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "category" },
        {
          decisions: [
            {
              effectId: firstEffect.id,
              transactionId: first.id,
              expectedTransactionUpdatedAt: first.updatedAt.toISOString(),
              categoryId: crypto.randomUUID(),
              statement: "Dining.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    const recorded = await service.recordStatedDecisions(
      { principal: setup.agent, requestId: "first" },
      {
        decisions: [
          {
            effectId: firstEffect.id,
            transactionId: first.id,
            expectedTransactionUpdatedAt: first.updatedAt.toISOString(),
            categoryId: setup.dining.id,
            statement: "Dining.",
            statedAt: nowAt.toISOString(),
          },
        ],
      },
    );
    const decisionId = recorded.recorded[0]?.decisionId;
    if (!decisionId) throw new Error("Decision missing.");
    await database.db.insert(financeTransactionRevisions).values({
      userId: setup.owner.id,
      transactionId: first.id,
      version: 10,
      changes: { category: { before: "Dining", after: "Groceries" } },
      provenance: { actorType: "user", maintenanceRunId: null },
    });
    await expect(
      service.undoStatedDecision({ principal: setup.agent, requestId: "late" }, decisionId),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.recordStatedDecisions(
        { principal: setup.agent, requestId: "missing" },
        {
          decisions: [
            {
              effectId: firstEffect.id,
              transactionId: crypto.randomUUID(),
              expectedTransactionUpdatedAt: nowAt.toISOString(),
              categoryId: setup.dining.id,
              statement: "Dining.",
              statedAt: nowAt.toISOString(),
            },
          ],
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
