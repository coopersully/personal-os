import { randomUUID } from "node:crypto";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { finishActiveCardPreview } from "./active-card-preview.js";
import { createDatabaseClient, migrateDatabase } from "./client.js";
import { activeCardPreviewMigrations, currentMigrations } from "./historical-migrations.fixture.js";

it.each(["feature", "settings", "main-first", "complete"])(
  "upgrades the %s preview with unchanged receipts and user data",
  async (history) => {
    const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    const client = createDatabaseClient(container.getConnectionUri());
    const query = client.pool.query.bind(client.pool);
    try {
      await query(
        "CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations(id serial primary key,hash text not null,created_at bigint)",
      );
      const files = readMigrationFiles({ migrationsFolder: activeCardPreviewMigrations() });
      await client.db.transaction(async (tx) => {
        for (const m of files) {
          if (history === "feature" && m.folderMillis > 1792353611000) break;
          if (history === "settings" && [1793300055681, 1793635200002].includes(m.folderMillis))
            continue;
          if (history === "main-first" && m.folderMillis === 1792353611000) continue;
          for (const statement of m.sql) await tx.execute(sql.raw(statement));
          await tx.execute(
            sql`INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES(${m.hash},${m.folderMillis})`,
          );
        }
      });
      const ledger = "SELECT * FROM drizzle.__drizzle_migrations ORDER BY id";
      const before = (await query(ledger)).rows;
      const owner = randomUUID();
      await query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'owner@example.test','Owner','fixture')",
        [owner],
      );
      await query(
        "INSERT INTO reminders(user_id,title,active_reminder) VALUES($1,'Keep me',true)",
        [owner],
      );
      await query(
        "INSERT INTO active_reminder_preferences(user_id,default_active_reminder,revision) VALUES($1,true,4)",
        [owner],
      );
      if (history !== "feature")
        await query(
          "UPDATE active_reminder_preferences SET default_task_active_reminder=false,default_reminder_active_reminder=true",
        );
      await expect(migrateDatabase(client.db, currentMigrations())).rejects.toThrow(
        /archived migration history/,
      );
      if (history === "complete") {
        await query("UPDATE drizzle.__drizzle_migrations SET hash='invalid' WHERE id=1");
        await expect(finishActiveCardPreview(client.db)).rejects.toThrow(
          /archived migration history/,
        );
        expect((await query(ledger)).rows).toHaveLength(before.length);
        await query("UPDATE drizzle.__drizzle_migrations SET hash=$1 WHERE id=1", [before[0].hash]);
      }
      await finishActiveCardPreview(client.db);
      await finishActiveCardPreview(client.db);
      await migrateDatabase(client.db, currentMigrations());
      await migrateDatabase(client.db, currentMigrations());
      expect((await query(ledger)).rows.slice(0, before.length)).toEqual(before);
      expect(
        (await query("SELECT title,active_reminder FROM reminders WHERE user_id=$1", [owner])).rows,
      ).toEqual([{ title: "Keep me", active_reminder: true }]);
      expect(
        (await query("SELECT * FROM active_reminder_preferences WHERE user_id=$1", [owner]))
          .rows[0],
      ).toMatchObject({
        revision: 4,
        default_active_reminder: true,
        default_task_active_reminder: history === "feature" ? null : false,
        default_reminder_active_reminder: history === "feature" ? null : true,
      });
    } finally {
      await client.close();
      await container.stop();
    }
  },
  120000,
);
