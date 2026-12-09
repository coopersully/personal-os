import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeCategories,
  financeReviewCases,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceQuestionBudget } from "./question-budget-service.js";

describe.sequential("finance question budget", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const now = () => new Date("2026-12-09T12:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("assumes small and stale guesses, keeps the rest for the person, and is idempotent", async () => {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ userId, provider: "manual", institution: "Bank", name: "Checking", kind: "cash" })
      .returning();
    const [groceries] = await database.db
      .insert(financeCategories)
      .values({ userId, name: "Groceries", slug: "groceries", group: "needs" } as never)
      .returning();
    if (!account || !groceries) throw new Error("Fixture rows were not created.");
    const question = async (
      merchant: string,
      amount: number,
      firstSeenAt: string,
      suggested: string | null = groceries.id,
    ) => {
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          userId,
          accountId: account.id,
          merchant,
          amount,
          direction: "expense",
          transactionDate: firstSeenAt.slice(0, 10),
        })
        .returning();
      if (!transaction) throw new Error("Transaction was not created.");
      const [item] = await database.db
        .insert(financeReviewCases)
        .values({
          userId,
          transactionId: transaction.id,
          impactAmount: amount,
          firstSeenAt: new Date(firstSeenAt),
          suggestedCategoryId: suggested,
        })
        .returning();
      if (!item) throw new Error("Review case was not created.");
      return { item, transaction };
    };
    const small = await question("Corner market", 450, "2026-12-08T00:00:00Z");
    const stale = await question("Big market", 9_000, "2026-11-20T00:00:00Z");
    const material = await question("Hardware store", 12_000, "2026-12-08T00:00:00Z");
    const unknown = await question("Mystery", 100, "2026-12-08T00:00:00Z", null);
    const budget = createFinanceQuestionBudget(database.db, now);

    await expect(budget.apply()).resolves.toEqual({ owners: 1, assumed: 2 });
    const cases = await database.db
      .select({ id: financeReviewCases.id, status: financeReviewCases.status })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, userId));
    expect(Object.fromEntries(cases.map((row) => [row.id, row.status]))).toEqual({
      [small.item.id]: "resolved",
      [stale.item.id]: "resolved",
      [material.item.id]: "open",
      [unknown.item.id]: "open",
    });
    const [assumed] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, small.transaction.id));
    expect(assumed).toMatchObject({
      category: "Groceries",
      categoryId: groceries.id,
      categorySource: "agent",
      needsReview: false,
    });
    expect(assumed?.categoryRationale).toMatch(/too small/);
    expect(
      await database.db
        .select({ action: auditEvents.action })
        .from(auditEvents)
        .where(eq(auditEvents.userId, userId)),
    ).toEqual([{ action: "finance.review_assumed" }, { action: "finance.review_assumed" }]);
    await expect(budget.applyForUser(userId)).resolves.toEqual({ assumed: 0, asked: 2 });
  });
});
