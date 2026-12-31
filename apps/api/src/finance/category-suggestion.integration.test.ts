import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeAgentActionReviews,
  financeCategories,
  financeCategoryRules,
  financeClassificationDecisions,
  financeEconomicEvents,
  financeMerchants,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type FinanceQuestion,
  financeCategoryProposal,
  personCanAnswerFinanceQuestion,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { closeAnsweredReviews } from "./answered-reviews.js";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { createInboxService } from "./inbox-service.js";
import { agentOnlyQuestion } from "./person-question.js";

describe.sequential("Finance questions a person can answer", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function person() {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Person",
        email: `${randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    const userId = owner?.id as string;
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId, institution: "Bank", name: "Checking", provider: "manual" })
      .returning();
    const category = async (name: string) => {
      const [row] = await database.db
        .insert(financeCategories)
        .values({ userId, name, slug: name.toLowerCase(), group: "Everyday" })
        .returning();
      return row?.id as string;
    };
    const merchant = async (displayName: string) => {
      const [row] = await database.db
        .insert(financeMerchants)
        .values({ userId, displayName, normalizedName: displayName.toLowerCase() })
        .returning();
      return row?.id as string;
    };
    const charge = async (
      name: string,
      amount: number,
      values: Partial<typeof financeTransactions.$inferInsert> = {},
    ) => {
      const [row] = await database.db
        .insert(financeTransactions)
        .values({
          userId,
          accountId: account?.id as string,
          amount,
          direction: "expense",
          merchant: name,
          transactionDate: "2026-12-01",
          ...values,
        })
        .returning();
      return row?.id as string;
    };
    const service = createInboxService({ db: database.db, now: () => new Date() });
    const ask = async (
      transactionId: string,
      impactAmount: number,
      reason: "category_ambiguity" | "unusual_amount" = "category_ambiguity",
    ) => {
      const [event] = await database.db
        .insert(financeEconomicEvents)
        .values({ userId, kind: "purchase", stableKey: transactionId })
        .returning();
      return service.upsertFinanceReview({
        userId,
        economicEventId: event?.id as string,
        transactionId,
        evidence: {},
        impactAmount,
        reason,
      });
    };
    const read = async () =>
      (await service.getFinanceInbox(userId)).data.map((item) => ({
        merchant: item.context?.merchant,
        proposal: financeCategoryProposal(item)?.proposal,
      }));
    return { userId, category, merchant, charge, ask, read };
  }

  it("puts a category to the person, from their own filing first and the first guess last", async () => {
    const { userId, category, merchant, charge, ask, read } = await person();
    const [dining, groceries, shopping] = await Promise.all([
      category("Dining"),
      category("Groceries"),
      category("Shopping"),
    ]);
    const cafe = await merchant("Cafe");
    for (const [index, categoryId] of [dining, dining, groceries].entries())
      await database.db.insert(financeClassificationDecisions).values({
        userId,
        transactionId: await charge("Cafe", 100 + index, { merchantId: cafe }),
        merchantId: cafe,
        categoryId: categoryId as string,
        categoryName: "Any",
        source: "user",
        confidence: 10_000,
        outcome: "confirmed",
        // The latest one is Dining, and most of them agree with it.
        createdAt: new Date(Date.UTC(2026, 10, 10 - index)),
      });
    await database.db
      .insert(financeCategoryRules)
      .values({ userId, merchantNormalized: "market", category: "groceries" });

    await ask(await charge("Cafe", 300, { merchantId: cafe, categoryId: groceries as string }), 3);
    await ask(await charge("Market", 200), 2);
    await ask(await charge("Outfitter", 100, { categoryId: shopping as string }), 1);
    expect(await read()).toEqual([
      {
        merchant: "Cafe",
        proposal: {
          type: "classify_transaction",
          categoryId: dining,
          meaning: "You filed 2 other charges from here there.",
        },
      },
      { merchant: "Market", proposal: expect.objectContaining({ categoryId: groceries }) },
      { merchant: "Outfitter", proposal: expect.objectContaining({ categoryId: shopping }) },
    ]);
  });

  it("asks what one yes can settle before what needs words, and never guesses about a person", async () => {
    const { userId, category, charge, ask, read } = await person();
    const shopping = await category("Shopping");
    const split = await charge("Rent", 90_000, { categoryId: shopping });
    for (const [allocationOrder, amount] of [60_000, 30_000].entries())
      await database.db
        .insert(financeTransactionAllocations)
        .values({ userId, transactionId: split, categoryId: shopping, amount, allocationOrder });
    await ask(split, 900);
    await ask(await charge("Venmo", 80_000, { categoryId: shopping }), 800);
    await ask(await charge("Mystery", 70_000), 700);
    await ask(await charge("Jewelry", 60_000, { categoryId: shopping }), 600, "unusual_amount");
    await ask(await charge("Outfitter", 100, { categoryId: shopping }), 1);
    const shown = await read();
    expect(shown[0]).toEqual({
      merchant: "Outfitter",
      proposal: expect.objectContaining({ categoryId: shopping }),
    });
    expect(shown.slice(1)).toEqual([
      { merchant: "Rent", proposal: undefined },
      { merchant: "Venmo", proposal: undefined },
    ]);
  });

  it("keeps an agent's own questions out of the person's queue, count and slots", async () => {
    const { userId, category, charge, ask, read } = await person();
    const shopping = await category("Shopping");
    await ask(await charge("Outfitter", 100, { categoryId: shopping }), 1);
    const field = (
      name: string,
      type: FinanceQuestion["expectedAnswer"][number]["type"],
      required = true,
    ) => ({ name, type, required, nullable: false });
    const questions = [
      { actionKind: "categorization", expectedAnswer: [field("decisions", "object_array")] },
      { actionKind: "transaction", expectedAnswer: [field("id", "string")] },
      { actionKind: "profile", expectedAnswer: [field("effectiveDate", "string")] },
      { actionKind: "budget_plan", expectedAnswer: [] },
      { actionKind: "reimbursement", expectedAnswer: [field("answer", "object")] },
      { actionKind: "profile", expectedAnswer: [field("housingStatus", "string")] },
      {
        actionKind: "transaction",
        expectedAnswer: [field("answer", "string"), field("id", "string", false)],
      },
    ] as unknown as Pick<FinanceQuestion, "actionKind" | "expectedAnswer">[];
    const rows = await database.db
      .insert(financeAgentActionReviews)
      .values(
        questions.map((question) => ({
          userId,
          actionKind: "question" as const,
          requestingAgentId: "agent",
          fingerprint: randomUUID(),
          sourceRefs: [],
          privatePayload: { question },
        })),
      )
      .returning();
    const stored = await database.db
      .select({
        id: financeAgentActionReviews.id,
        agentOnly: sql<boolean>`${agentOnlyQuestion("finance_agent_action_reviews")}`,
      })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, userId));
    // The stored check and the one the app makes agree on every question.
    const byId = new Map(stored.map((row) => [row.id, !row.agentOnly]));
    expect(rows.map((row) => byId.get(row.id))).toEqual(
      questions.map(personCanAnswerFinanceQuestion),
    );
    expect(questions.map(personCanAnswerFinanceQuestion)).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
    ]);

    const before = await readFinanceAttentionSnapshot(database.db, userId, new Date());
    expect(before.activeDecisionCount).toBe(3);
    // Three the person can answer already fill every place.
    expect(await read()).toEqual([]);
    await database.db
      .delete(financeAgentActionReviews)
      .where(
        and(
          eq(financeAgentActionReviews.userId, userId),
          sql`NOT ${agentOnlyQuestion("finance_agent_action_reviews")}`,
        ),
      );
    const after = await readFinanceAttentionSnapshot(database.db, userId, new Date());
    expect(after.activeDecisionCount).toBe(0);
    expect((await read()).map((item) => item.merchant)).toEqual(["Outfitter"]);
  });

  it("closes a question about a charge whose shares already add up", async () => {
    const { userId, category, charge, ask } = await person();
    const housing = await category("Housing");
    const whole = await charge("Landlord", 90_000, { needsReview: false });
    const partial = await charge("Hotel", 90_000, { needsReview: false });
    for (const [transactionId, amounts] of [
      [whole, [60_000, 30_000]],
      [partial, [60_000]],
    ] as const)
      for (const [allocationOrder, amount] of amounts.entries())
        await database.db
          .insert(financeTransactionAllocations)
          .values({ userId, transactionId, categoryId: housing, amount, allocationOrder });
    await ask(whole, 900);
    await ask(partial, 900);
    await database.db
      .update(financeReviewCases)
      .set({ reason: "low_confidence" })
      .where(eq(financeReviewCases.userId, userId));
    expect(
      await database.db.transaction((tx) => closeAnsweredReviews(tx, userId, new Date())),
    ).toBe(1);
    const open = await database.db
      .select({ transactionId: financeReviewCases.transactionId })
      .from(financeReviewCases)
      .where(and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.status, "open")));
    expect(open).toEqual([{ transactionId: partial }]);
  });
});
