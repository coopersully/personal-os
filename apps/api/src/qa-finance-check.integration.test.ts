import { resolve } from "node:path";
import { createDatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { checkFinanceFixtures } from "./qa-finance-check.js";
import { loadQaFixtures, qaFixtureAccounts } from "./qa-fixtures.js";

it("reloads the full Finance catalog across local midnight, including payroll, linked bills, periods and imports", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    for (const instant of ["2027-01-01T04:59:00Z", "2027-01-01T05:01:00Z"]) {
      const now = new Date(instant);
      await loadQaFixtures(database.db, { now });
      const result = await checkFinanceFixtures(database.db, now, true);
      expect(result.missing).toEqual([]);
      expect(result.rows).toHaveLength(qaFixtureAccounts.length);
    }
  } finally {
    await database.close();
    await container.stop();
  }
}, 120_000);
