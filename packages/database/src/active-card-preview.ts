import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  type DatabaseRow,
  type MigrationArchive,
  planBaselineMigrations,
} from "./baseline-ledger.mjs";
import type { Database } from "./client.js";
import {
  activeCardPreviewMigrations,
  currentMigrations,
  historicalMigrations,
} from "./historical-migrations.fixture.js";

/** Explicit offline step for preview copies only. Never run Git during API startup. */
export async function finishActiveCardPreview(db: Database) {
  const archive: MigrationArchive = JSON.parse(
    readFileSync(join(currentMigrations(), "previous-ledger.json"), "utf8"),
  );
  const preview = readMigrationFiles({ migrationsFolder: activeCardPreviewMigrations() });
  const suffix = readMigrationFiles({ migrationsFolder: historicalMigrations() }).filter(
    (m) => m.folderMillis > 1793635200002,
  );
  const baseline = readMigrationFiles({ migrationsFolder: currentMigrations() })[0];
  if (!baseline) throw new Error("Missing baseline");
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(2078072891, 97)`);
    const { rows } = await tx.execute<DatabaseRow>(
      sql`SELECT hash,created_at::text AS created_at FROM drizzle.__drizzle_migrations ORDER BY id`,
    );
    const last = Number(rows.at(-1)?.created_at);
    if (
      !rows.some((row) => [1792353611000, 1793635200000].includes(Number(row.created_at))) ||
      last >= baseline.folderMillis
    )
      throw new Error("Expected an archived active-card preview");
    const missing = [...preview, ...suffix].filter((m) => m.folderMillis > last);
    // Refuse holes, foreign hashes and incorrect order before executing even one statement.
    planBaselineMigrations(
      [...rows, ...missing.map((m) => ({ hash: m.hash, created_at: String(m.folderMillis) }))],
      archive,
      [{ hash: baseline.hash, createdAt: baseline.folderMillis }],
    );
    for (const migration of missing) {
      for (const statement of migration.sql) await tx.execute(sql.raw(statement));
      await tx.execute(
        sql`INSERT INTO drizzle.__drizzle_migrations (hash,created_at) VALUES (${migration.hash},${migration.folderMillis})`,
      );
    }
  });
}
