import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgets,
  financeBudgetTaxonomies,
  financeCategories,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBudgetBucketService } from "./budget-bucket-service.js";

const now = new Date("2026-11-20T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing bucket fixture");
  return value;
}

describe.sequential("budget bucket rollups", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-budget-buckets" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("puts a category's limit in the bucket that holds its spending", async () => {
    const user = required(
      (
        await database.db
          .insert(users)
          .values({
            displayName: "Bucket owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const userId = user.id;
    const [dining, coffee, fun] = await database.db
      .insert(financeCategories)
      .values(
        ["Dining", "Coffee", "Fun"].map((name) => ({
          userId,
          name,
          slug: name.toLowerCase(),
          group: "living",
        })),
      )
      .returning();
    const account = required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId,
            provider: "manual",
            name: "Checking",
            institution: "Synthetic",
            balance: 500_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
          })
          .returning()
      )[0],
    );
    const taxonomy = required(
      (
        await database.db
          .insert(financeBudgetTaxonomies)
          .values({ userId, name: "My budget" })
          .returning()
      )[0],
    );
    const [food, treats] = await database.db
      .insert(financeBudgetBuckets)
      .values(["Food", "Treats"].map((name) => ({ userId, name, taxonomyId: taxonomy.id })))
      .returning();
    await database.db.insert(financeBudgetBucketCategories).values([
      {
        userId,
        taxonomyId: taxonomy.id,
        bucketId: required(food).id,
        categoryId: required(dining).id,
      },
      {
        userId,
        taxonomyId: taxonomy.id,
        bucketId: required(food).id,
        categoryId: required(coffee).id,
      },
    ]);
    await database.db.insert(financeBudgets).values([
      // Limits set one by one or by a plan name only their category.
      {
        userId,
        month: "2026-11",
        category: "Dining",
        categoryId: required(dining).id,
        limit: 40_000,
      },
      { userId, month: "2026-11", category: "Fun", categoryId: required(fun).id, limit: 5_000 },
      // A limit that was filed under a bucket stays there after its category moves.
      {
        userId,
        month: "2026-11",
        category: "Coffee",
        categoryId: required(coffee).id,
        bucketId: required(treats).id,
        limit: 3_000,
      },
    ]);
    await database.db.insert(financeTransactions).values(
      [
        { categoryId: required(dining).id, amount: 38_000 },
        { categoryId: required(fun).id, amount: 2_000 },
        { categoryId: null, amount: 1_500 },
      ].map((values) => ({
        userId,
        accountId: account.id,
        direction: "expense" as const,
        providerDirection: "expense" as const,
        currencyCode: "USD",
        merchant: "Synthetic shop",
        transactionDate: "2026-11-12",
        ...values,
      })),
    );

    const { taxonomy: read } = await createFinanceBudgetBucketService({
      db: database.db,
      now: () => now,
    }).list(userId, { month: "2026-11" });

    const figures = Object.fromEntries(
      required(read ?? undefined).rollups.map(({ label, budgeted, spent, remaining }) => [
        label,
        { budgeted, spent, remaining },
      ]),
    );
    expect(figures).toEqual({
      Food: { budgeted: 400, spent: 380, remaining: 20 },
      Treats: { budgeted: 30, spent: 0, remaining: 30 },
      "Unmapped categories": { budgeted: 50, spent: 20, remaining: 30 },
    });
    // It has no category, so it belongs to no rollup and is reported on its own.
    expect(read?.uncategorizedSpent).toBe(15);
  });
});
