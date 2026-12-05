import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { MigrationArchive } from "./baseline-ledger.js";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "./client.js";
import { historicalMigrations } from "./historical-migrations.fixture.js";

const current = resolve("packages/database/migrations");
const sourceHistory = historicalMigrations();
const ledger = "SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id";

describe.sequential("schema baseline migration", () => {
  let container: StartedPostgreSqlContainer;
  let admin: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withTmpFs({ "/var/lib/postgresql/data": "rw,size=768m" })
      .start();
    admin = createDatabaseClient(container.getConnectionUri());
  }, 120_000);

  afterAll(async () => {
    await admin?.close();
    await container?.stop();
  });

  async function newDatabase(name: string): Promise<DatabaseClient> {
    await admin.pool.query(`CREATE DATABASE ${name}`);
    const url = new URL(container.getConnectionUri());
    url.pathname = name;
    return createDatabaseClient(url.toString());
  }

  it("initializes the application schema exactly once on concurrent starts", async () => {
    const client = await newDatabase("baseline_fresh");
    try {
      await Promise.all([migrateDatabase(client.db, current), migrateDatabase(client.db, current)]);
      const firstLedger = (await client.pool.query(ledger)).rows;
      expect(firstLedger).toHaveLength(1);
      expect(
        (
          await client.pool.query(
            "select count(*)::int AS count from pg_tables where schemaname='public'",
          )
        ).rows,
      ).toEqual([{ count: 194 }]);
      await migrateDatabase(client.db, current);
      expect((await client.pool.query(ledger)).rows).toEqual(firstLedger);
    } finally {
      await client.close();
    }
  });

  it.each([
    "baseline_complete",
    "baseline_reconciled",
  ] as const)("adopts %s without modifying prior rows or user data", async (name) => {
    const client = await newDatabase(name);
    try {
      await migrateDatabase(client.db, sourceHistory);
      if (name === "baseline_reconciled") {
        const { readFile } = await import("node:fs/promises");
        const archive = JSON.parse(
          await readFile(resolve(current, "previous-ledger.json"), "utf8"),
        ) as MigrationArchive;
        await client.pool.query("TRUNCATE drizzle.__drizzle_migrations RESTART IDENTITY");
        for (const index of archive.reconciledOrder) {
          const entry = archive.entries[index];
          if (!entry) throw new Error("Invalid reconciled ledger fixture");
          await client.pool.query(
            "INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES($1,$2)",
            [entry.hash, entry.createdAt],
          );
        }
      }
      const before = (await client.pool.query(ledger)).rows;
      const user = await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'baseline@example.test','Preserved','fixture') RETURNING *",
        [randomUUID()],
      );
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      const after = (await client.pool.query(ledger)).rows;
      expect(after).toHaveLength(before.length + 1);
      expect(after.slice(0, before.length)).toEqual(before);
      expect(
        (await client.pool.query("SELECT * FROM users WHERE email='baseline@example.test'")).rows,
      ).toEqual(user.rows);
    } finally {
      await client.close();
    }
  });

  it("rejects incomplete history and preserves its exact ledger", async () => {
    const client = await newDatabase("baseline_incomplete");
    try {
      await migrateDatabase(client.db, sourceHistory);
      await client.pool.query("DELETE FROM drizzle.__drizzle_migrations WHERE id=1");
      const before = (await client.pool.query(ledger)).rows;
      await expect(migrateDatabase(client.db, current)).rejects.toThrow(
        /archived migration history/,
      );
      expect((await client.pool.query(ledger)).rows).toEqual(before);
    } finally {
      await client.close();
    }
  });

  it("preserves untracked schemas and rolls back the attempted ledger creation", async () => {
    const client = await newDatabase("baseline_untracked");
    try {
      await client.pool.query("CREATE TABLE fixture(value int); INSERT INTO fixture VALUES (42)");
      await expect(migrateDatabase(client.db, current)).rejects.toThrow(/untracked schema/);
      expect((await client.pool.query("SELECT * FROM fixture")).rows).toEqual([{ value: 42 }]);
      expect(
        (await client.pool.query("SELECT to_regclass('drizzle.__drizzle_migrations') AS ledger"))
          .rows,
      ).toEqual([{ ledger: null }]);
    } finally {
      await client.close();
    }
  });
});
