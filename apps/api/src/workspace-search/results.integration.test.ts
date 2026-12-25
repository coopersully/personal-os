import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeMerchants,
  financeTransactions,
  mailboxes,
  mailThreads,
  migrateDatabase,
  reminders,
  users,
} from "@personal-os/database";
import { type SearchableWorkspace, workspaceSearchQuerySchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createWorkspaceSearchService } from "./service.js";

describe.sequential("workspace search results", () => {
  let database: DatabaseClient;
  let container: StartedPostgreSqlContainer;
  let userId: string;
  let accountId: string;
  const find = async (workspace: SearchableWorkspace, q: string, limit = 5) =>
    (
      await createWorkspaceSearchService(database.db).search(
        userId,
        workspace,
        workspaceSearchQuerySchema.parse({ q, limit }),
      )
    ).items;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        email: "search-results@example.com",
        displayName: "Search",
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    if (!user) throw new Error("Missing test user");
    userId = user.id;
    const [bank] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        institution: "Example bank",
        name: "Checking",
        kind: "cash",
      })
      .returning();
    if (!bank) throw new Error("Missing test bank");
    accountId = bank.id;
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("finds a transaction by the merchant name the ledger shows, on the day it shows", async () => {
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({ userId, displayName: "Corner Bakery", normalizedName: "crnr-bkry" })
      .returning();
    if (!merchant) throw new Error("Missing test merchant");
    await database.db.insert(financeTransactions).values({
      userId,
      accountId,
      merchantId: merchant.id,
      merchant: "SQ *CRNR BKRY 0412",
      amount: 640,
      // Still December 1 in New York.
      transactionDate: "2026-12-02T03:30:00.000Z",
      direction: "expense",
    });
    const [byName] = await find("finances", "corner bakery");
    expect(byName).toMatchObject({ kind: "Transaction", title: "Corner Bakery" });
    expect(byName?.preview).toContain(" · 2026-12-01 · ");
    // The bank's own text still finds it.
    expect((await find("finances", "crnr bkry"))[0]?.id).toBe(byName?.id);
  });
});
