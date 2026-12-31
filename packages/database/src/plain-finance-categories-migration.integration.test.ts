import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { financeCategoryForProvider } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import {
  createDatabaseClient,
  financeAccounts,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgets,
  financeBudgetTaxonomies,
  financeCategories,
  financeCategoryRules,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  users,
} from "./index.js";

const current = resolve("packages/database/migrations");
const tag = "0301_plain_finance_categories";

describe("bank category codes across migration 0301", () => {
  let container: StartedPostgreSqlContainer;
  let scratch: string;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    scratch = await mkdtemp(join(tmpdir(), "plain-finance-categories-"));
  }, 120_000);
  afterAll(async () => {
    await rm(scratch, { recursive: true, force: true });
    await container?.stop();
  });

  it("files everything under the category each code means", async () => {
    const folder = join(scratch, "before");
    await cp(current, folder, { recursive: true });
    const path = join(folder, "meta/_journal.json");
    const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { tag: string }[] };
    journal.entries = journal.entries.slice(
      0,
      journal.entries.findIndex((entry) => entry.tag === tag),
    );
    await writeFile(path, JSON.stringify(journal));
    const { db, ...client } = createDatabaseClient(container.getConnectionUri());
    try {
      await migrateDatabase(db, folder);
      const one = <T>(rows: T[]) => {
        const [row] = rows;
        if (!row) throw new Error("Fixture row was not created.");
        return row;
      };
      const user = one(
        await db
          .insert(users)
          .values({ displayName: "Owner", email: "owner@example.com", passwordHash: "unused" })
          .returning(),
      );
      const own = { userId: user.id };
      const account = one(
        await db
          .insert(financeAccounts)
          .values({
            ...own,
            provider: "manual",
            name: "Checking",
            institution: "Bank",
            kind: "cash",
            balance: 0,
          })
          .returning(),
      );
      const category = async (name: string, slug: string, isSystem = false) =>
        one(
          await db
            .insert(financeCategories)
            .values({ ...own, name, slug, group: "Custom", isSystem })
            .returning(),
        );
      const food = await category("FOOD_AND_DRINK", "food-and-drink");
      const rent = await category("RENT_AND_UTILITIES", "rent-and-utilities");
      const care = await category("PERSONAL_CARE", "personal-care");
      const therapy = await category("Therapy", "therapy");
      const dining = await category("Dining", "dining", true);
      const add = async (
        name: string,
        categoryId: string | null,
        primary: string | null,
        detailed: string | null,
        categorySource: "agent" | "provider" = "provider",
      ) =>
        one(
          await db
            .insert(financeTransactions)
            .values({
              ...own,
              accountId: account.id,
              amount: 100,
              category: name,
              categoryId,
              categorySource,
              direction: "expense",
              merchant: "Shop",
              providerCategory: primary,
              providerCategoryDetailed: detailed,
              transactionDate: "2026-06-01",
            })
            .returning(),
        ).id;
      const groceries = await add(
        "FOOD_AND_DRINK",
        food.id,
        "FOOD_AND_DRINK",
        "FOOD_AND_DRINK_GROCERIES",
      );
      // An agent chose the code over what the bank said, so the bank's detail doesn't apply.
      const chosen = await add(
        "FOOD_AND_DRINK",
        food.id,
        "GENERAL_MERCHANDISE",
        "GENERAL_MERCHANDISE_OTHER",
        "agent",
      );
      const house = await add(
        "RENT_AND_UTILITIES",
        rent.id,
        "RENT_AND_UTILITIES",
        "RENT_AND_UTILITIES_RENT",
      );
      const haircut = await add("PERSONAL_CARE", care.id, "PERSONAL_CARE", null);
      const kept = await add("Therapy", therapy.id, "MEDICAL", null, "agent");
      const unlinked = await add("MEDICAL", null, "MEDICAL", null);
      const unknown = await add("OTHER", null, "OTHER", null);
      await db.insert(financeTransactionAllocations).values({
        ...own,
        transactionId: house,
        categoryId: rent.id,
        amount: 100,
        allocationOrder: 0,
      });
      const taxonomy = one(
        await db
          .insert(financeBudgetTaxonomies)
          .values({ ...own, name: "Mine" })
          .returning(),
      );
      const bucket = one(
        await db
          .insert(financeBudgetBuckets)
          .values({ ...own, taxonomyId: taxonomy.id, name: "Food" })
          .returning(),
      );
      const held = { ...own, taxonomyId: taxonomy.id, bucketId: bucket.id };
      await db.insert(financeBudgetBucketCategories).values([
        { ...held, categoryId: food.id },
        { ...held, categoryId: dining.id },
      ]);
      await db.insert(financeBudgets).values([
        { ...own, category: "TRANSPORTATION", month: "2026-06", limit: 100 },
        { ...own, category: "FOOD_AND_DRINK", month: "2026-06", limit: 100 },
        { ...own, category: "Dining", month: "2026-06", limit: 200 },
      ]);
      await db
        .insert(financeCategoryRules)
        .values({ ...own, merchantNormalized: "clinic", category: "MEDICAL" });

      await migrateDatabase(db, current);

      const categories = await db.select().from(financeCategories);
      const nameOf = new Map(categories.map((row) => [row.id, row.name]));
      const rows = new Map(
        (await db.select().from(financeTransactions)).map((row) => [row.id, row]),
      );
      const filed = (id: string) => {
        const row = rows.get(id);
        return [row?.category, row?.categoryId ? nameOf.get(row.categoryId) : null];
      };
      expect(filed(groceries)).toEqual(["Groceries", "Groceries"]);
      expect(filed(chosen)).toEqual(["Dining", "Dining"]);
      expect(filed(house)).toEqual(["Housing", "Housing"]);
      expect(filed(haircut)).toEqual(["Personal Care", "Personal Care"]);
      expect(rows.get(haircut)?.categoryId).toBe(care.id);
      expect(filed(kept)).toEqual(["Therapy", "Therapy"]);
      expect(filed(unlinked)).toEqual(["Health", "Health"]);
      expect(filed(unknown)).toEqual([null, null]);
      const [part] = await db.select().from(financeTransactionAllocations);
      expect(nameOf.get(part?.categoryId ?? "")).toBe("Housing");
      const buckets = await db.select().from(financeBudgetBucketCategories);
      expect(buckets.map((row) => nameOf.get(row.categoryId)).sort()).toEqual([
        "Dining",
        "Groceries",
      ]);
      // The person already had a limit for dining, so the coded one is left alone.
      const budgets = await db.select().from(financeBudgets);
      expect(budgets.map((row) => row.category).sort()).toEqual([
        "Auto & Transport",
        "Dining",
        "FOOD_AND_DRINK",
      ]);
      const [rule] = await db
        .select()
        .from(financeCategoryRules)
        .where(eq(financeCategoryRules.userId, user.id));
      expect(rule?.category).toBe("Health");
      // Nothing left behind for the next connection.
      const left = await db.execute(
        sql`select 1 from pg_proc where proname = 'plain_category' and pronamespace <> pg_my_temp_schema()`,
      );
      expect(left.rows).toEqual([]);
      expect(financeCategoryForProvider("FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES")).toBe(
        "Groceries",
      );
    } finally {
      await client.close();
    }
  }, 120_000);
});
