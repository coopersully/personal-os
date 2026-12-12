import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createDatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationsWithout } from "../test-migrations.js";

it("upgrades populated accounts without retiring any and rejects self-merges", async () => {
  const folder = resolve("packages/database/migrations");
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    const prior = await migrationsWithout(folder, "nohmi-copy-upgrade-", [
      "0187_finance_account_copy_merge",
    ]);
    try {
      await migrateDatabase(database.db, prior);
    } finally {
      await rm(prior, { recursive: true, force: true });
    }
    await database.pool.query(`WITH owner AS (
 INSERT INTO users(email,display_name,password_hash,planning_timezone) VALUES('upgrade@example.test','Upgrade','unused','UTC') RETURNING id)
 INSERT INTO finance_accounts(user_id,provider,institution,name,balance_cents)
 SELECT id,'manual','Manual','Existing',1234 FROM owner`);
    await migrateDatabase(database.db, folder);
    await migrateDatabase(database.db, folder);
    expect(
      (
        await database.pool.query(
          "SELECT name,balance_cents,merged_into_account_id FROM finance_accounts",
        )
      ).rows,
    ).toEqual([{ name: "Existing", balance_cents: 1234, merged_into_account_id: null }]);
    await expect(
      database.pool.query("UPDATE finance_accounts SET merged_into_account_id=id"),
    ).rejects.toMatchObject({ code: "23514" });
  } finally {
    await database.close();
    await container.stop();
  }
}, 120000);
