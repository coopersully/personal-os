import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import type { MigrationArchive } from "./baseline-ledger.mjs";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "./client.js";
import { historicalMigrations } from "./historical-migrations.fixture.js";

const current = resolve("packages/database/migrations");
const sourceHistory = historicalMigrations();
const ledger = "SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id";
/** Active migrations: the baseline receipt plus every migration appended after it. */
async function activeMigrationCount(): Promise<number> {
  const journal = JSON.parse(await readFile(resolve(current, "meta/_journal.json"), "utf8")) as {
    entries: unknown[];
  };
  return journal.entries.length;
}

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
      expect(firstLedger).toHaveLength(await activeMigrationCount());
      expect(
        (
          await client.pool.query(
            "select count(*)::int AS count from pg_tables where schemaname='public'",
          )
        ).rows,
        // The baseline's 203 tables, 0171–0175's five, mail_ingest_outbox (0176),
        // finance_mail_account_finds (0180), finance_mail_scan_runs (0182),
        // finance_glance_verdicts (0183), and friendships, project_invites and
        // project_members (0185), plus the two waitlist tables.
      ).toEqual([{ count: 217 }]);
      await migrateDatabase(client.db, current);
      expect((await client.pool.query(ledger)).rows).toEqual(firstLedger);
    } finally {
      await client.close();
    }
  });

  it.each([
    0, 1, 2, 3, 4,
  ])("upgrades main or a published waitlist prefix of %i without replay", async (count) => {
    const client = await newDatabase(`signup_upgrade_${count}`);
    const folder = await mkdtemp(join(tmpdir(), "signup-ledger-"));
    try {
      await cp(current, folder, {
        recursive: true,
        filter: (path) => !path.endsWith("_snapshot.json"),
      });
      const file = join(folder, "meta/_journal.json");
      const journal = JSON.parse(await readFile(file, "utf8")) as {
        entries: Array<{ idx: number; when: number; tag: string }>;
      };
      const times = [1796696652112, 1796696652138, 1796696848486, 1796697466190];
      const prefix = journal.entries
        .slice(19, 19 + count)
        .map((entry, index) => ({ ...entry, idx: 16 + index, when: times[index] ?? 0 }));
      journal.entries = count
        ? [...journal.entries.slice(0, 16), ...prefix]
        : journal.entries.slice(0, 19);
      await writeFile(file, JSON.stringify(journal));
      await migrateDatabase(client.db, folder);
      if (count) {
        await client.pool.query(
          "INSERT INTO waitlist_entries(email,first_name,last_name,phone,intended_use) VALUES('legacy@example.test','A','B','+12025550101','Calendar')",
        );
      }
      const before = (await client.pool.query(ledger)).rows;
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      const after = (await client.pool.query(ledger)).rows;
      expect(after.slice(0, before.length)).toEqual(before);
      expect(after).toHaveLength(await activeMigrationCount());
      await client.pool.query(
        "SELECT show_tasks_and_reminders FROM calendar_workspace_settings LIMIT 0",
      );
      await client.pool.query("SELECT verified_phone_fingerprint FROM users LIMIT 0");
      if (count) {
        expect((await client.pool.query("SELECT email FROM waitlist_entries")).rows).toEqual([
          { email: "legacy@example.test" },
        ]);
        await client.pool.query(
          "UPDATE drizzle.__drizzle_migrations SET hash = 'incorrect' WHERE created_at = $1",
          [times[0]],
        );
        await expect(migrateDatabase(client.db, current)).rejects.toThrow(
          /active migration history/,
        );
      }
    } finally {
      await client.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it.each([
    "baseline_complete",
    "baseline_reconciled",
  ] as const)("adopts %s without modifying prior rows or user data", async (name) => {
    const client = await newDatabase(name);
    try {
      if (name === "baseline_reconciled") {
        const archive = JSON.parse(
          await readFile(resolve(current, "previous-ledger.json"), "utf8"),
        ) as MigrationArchive;
        const folder = await mkdtemp(join(tmpdir(), "personal-os-reconciled-history-"));
        try {
          await cp(sourceHistory, folder, { recursive: true });
          const journalPath = join(folder, "meta/_journal.json");
          const journal = JSON.parse(await readFile(journalPath, "utf8")) as {
            entries: Array<{ tag: string }>;
          };
          journal.entries = archive.reconciledOrder.map((index) => {
            const entry = journal.entries[index];
            if (!entry) throw new Error("Invalid reconciled migration journal");
            return entry;
          });
          await writeFile(journalPath, JSON.stringify(journal));
          await migrateDatabase(client.db, folder);
        } finally {
          await rm(folder, { recursive: true, force: true });
        }
      } else {
        await migrateDatabase(client.db, sourceHistory);
      }
      const before = (await client.pool.query(ledger)).rows;
      const user = await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'baseline@example.test','Preserved','fixture') RETURNING *",
        [randomUUID()],
      );
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      const after = (await client.pool.query(ledger)).rows;
      expect(after).toHaveLength(before.length + (await activeMigrationCount()));
      expect(after.slice(0, before.length)).toEqual(before);
      expect(
        (await client.pool.query("SELECT * FROM users WHERE email='baseline@example.test'")).rows,
      ).toEqual(
        user.rows.map((row) => ({
          ...row,
          verified_phone: null,
          encrypted_verified_phone: null,
          verified_phone_fingerprint: null,
        })),
      );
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
