import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBalanceSnapshots,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBalanceHistoryService } from "./balance-history-service.js";

describe.sequential("Balance history", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-balance-history" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function person() {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Balance owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: owner?.id as string,
        provider: "manual",
        status: "manual",
        name: "Savings",
        institution: "Harbor Bank",
        kind: "cash",
        currencyCode: "USD",
      })
      .returning();
    return { userId: owner?.id as string, accountId: account?.id as string };
  }

  it("closes each day on its last balance and skips days nothing changed", async () => {
    const mine = await person();
    const other = await person();
    const snapshot = (
      who: typeof mine,
      observedOn: string,
      hour: number,
      cents: number | null,
    ) => ({
      ...who,
      observedOn,
      observedAt: new Date(`${observedOn}T${hour}:00:00Z`),
      balanceCents: cents,
      currencyCode: "USD",
    });
    await database.db
      .insert(financeBalanceSnapshots)
      .values([
        snapshot(mine, "2025-06-01", 12, 1),
        snapshot(mine, "2026-12-18", 12, 900_000),
        snapshot(mine, "2026-12-18", 18, 910_000),
        snapshot(mine, "2026-12-19", 12, 910_000),
        snapshot(mine, "2026-12-20", 12, null),
        snapshot(mine, "2026-12-21", 12, 928_000),
        snapshot(other, "2026-12-21", 12, 5_000),
      ]);
    const service = createFinanceBalanceHistoryService({
      db: database.db,
      now: () => new Date("2026-12-22T17:00:00Z"),
    });
    const point = (date: string, balanceCents: number) => ({
      accountId: mine.accountId,
      date,
      balanceCents,
      currencyCode: "USD",
    });
    await expect(service.read(mine.userId)).resolves.toEqual({
      asOf: "2026-12-22",
      points: [point("2026-12-18", 910_000), point("2026-12-21", 928_000)],
    });
  });
});
