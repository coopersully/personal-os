import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  type DatabaseRow,
  type MigrationArchive,
  planBaselineMigrations,
} from "./baseline-ledger.mjs";
import type { Database } from "./client.js";

/** Initialize a fresh database, or adopt a complete archived ledger without editing its rows. */
export async function migrateFromBaseline(
  db: Database,
  migrationsFolder: string,
  archivePath: string,
): Promise<void> {
  const archive = JSON.parse(
    await readFile(join(migrationsFolder, archivePath), "utf8"),
  ) as MigrationArchive;
  const migrations = readMigrationFiles({ migrationsFolder });
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(2078072891, 97)`);
    await tx.execute(sql`CREATE SCHEMA IF NOT EXISTS drizzle`);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
        id serial PRIMARY KEY,
        hash text NOT NULL,
        created_at bigint
      )
    `);
    const { rows } = await tx.execute<DatabaseRow>(sql`
      SELECT hash, created_at::text AS created_at
      FROM drizzle.__drizzle_migrations
      ORDER BY id
    `);

    const { appliedCount, initialState, order } = planBaselineMigrations(
      rows,
      archive,
      migrations.map((migration) => ({ hash: migration.hash, createdAt: migration.folderMillis })),
    );
    if (initialState === "fresh") {
      const {
        rows: [state],
      } = await tx.execute<{ occupied: boolean }>(sql`
        SELECT EXISTS (
          SELECT FROM pg_catalog.pg_class AS relation
          JOIN pg_catalog.pg_namespace AS schema ON schema.oid = relation.relnamespace
          WHERE schema.nspname = 'public'
          UNION ALL
          SELECT FROM pg_catalog.pg_proc AS routine
          JOIN pg_catalog.pg_namespace AS schema ON schema.oid = routine.pronamespace
          WHERE schema.nspname = 'public'
          UNION ALL
          SELECT FROM pg_catalog.pg_type AS type
          JOIN pg_catalog.pg_namespace AS schema ON schema.oid = type.typnamespace
          WHERE schema.nspname = 'public'
        ) AS occupied
      `);
      if (state?.occupied !== false)
        throw new Error("Cannot apply the baseline over an untracked schema.");
    }

    for (const [index, source] of (order ?? Array.from(migrations.keys())).entries()) {
      const migration = migrations[source];
      if (!migration) throw new Error("Missing planned migration.");
      if (index < appliedCount) continue;
      if (index > 0 || initialState === "fresh") {
        for (const statement of migration.sql) await tx.execute(sql.raw(statement));
      }
      await tx.execute(sql`
        INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
        VALUES (${migration.hash}, ${migration.folderMillis})
      `);
    }
  });
}
