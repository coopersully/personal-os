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
        // project_members (0185), finance_account_gaps (0190), finance_plaid_link_intents (0197),
        // finance_account_repairs (0198), finance_channel_copy_progress (0227),
        // workspace_agent_step_overlays (0228), finance_channel_outbox (0229),
        // calendar_agent_events (0230), the two waitlist tables (0220, 0222),
        // knowledge_usage_events (0231), active_reminder_preferences (0233),
        // finance_balance_snapshots (0235) and finance_forecast_predictions (0236),
        // tasks_agent_items (0237), and finance_chat_message_facts and
        // finance_chat_deferred_posts (0238), finance_person_facts (0239),
        // native_push_charges (0240), finance_budget_close_revisions (0242),
        // text_inbound_deliveries (0243), and tracker_definitions and
        // observation_records (0245), week_plans (0250), tracker_sessions (0266), and
        // finance_payday_choices (0251), and record_appearances (0271), and
        // mail_thread_clears (0272), and mail_thread_summaries (0273), and
        // the seven tables behind Devices (0288), the five behind Cloud storage (0290) and the three
        // behind Notes (0295), and note_files (0303) and note_upkeep (0304), and
        // workspace_alert_settings and workspace_decision_counts (0307).
      ).toEqual([{ count: 273 }]);
      await migrateDatabase(client.db, current);
      expect((await client.pool.query(ledger)).rows).toEqual(firstLedger);
    } finally {
      await client.close();
    }
  });

  it("preserves Mail messages and deliveries when adding channel authors", async () => {
    const client = await newDatabase("channel_upgrade");
    const folder = await mkdtemp(join(tmpdir(), "personal-os-channel-upgrade-"));
    try {
      await cp(current, folder, { recursive: true });
      const path = join(folder, "meta/_journal.json");
      const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { tag: string }[] };
      const index = journal.entries.findIndex((entry) =>
        entry.tag.endsWith("_workspace_chat_authors"),
      );
      expect(index).toBeGreaterThan(0);
      journal.entries = journal.entries.slice(0, index);
      await writeFile(path, JSON.stringify(journal));
      await migrateDatabase(client.db, folder);
      const owner = randomUUID(),
        question = randomUUID(),
        reply = randomUUID(),
        pending = randomUUID(),
        delivery = randomUUID();
      await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'channel@example.test','Mail','fixture')",
        [owner],
      );
      await client.pool.query(
        `INSERT INTO workspace_chat_messages(user_id,workspace,id,body,reply_to,delivery_id)
        VALUES ($1,'mail',$2,'Question',NULL,NULL),($1,'mail',$3,'Reply',$2,NULL),($1,'mail',$4,'Pending',NULL,$5)`,
        [owner, question, reply, pending, delivery],
      );
      const before = (await client.pool.query("SELECT * FROM workspace_chat_messages ORDER BY id"))
        .rows;
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      expect(
        (await client.pool.query("SELECT * FROM workspace_chat_messages ORDER BY id")).rows,
      ).toEqual(
        before.map((row) => ({
          ...row,
          author_kind: row.id === reply ? "agent" : "person",
          record_refs: [],
          idempotency_key: null,
        })),
      );
      // Pre-upgrade writers must be drained before cutover.
      await expect(
        client.pool.query(
          "INSERT INTO workspace_chat_messages(user_id,workspace,body,reply_to) VALUES($1,'mail','Old writer',$2)",
          [owner, pending],
        ),
      ).rejects.toMatchObject({ code: "23514", constraint: "workspace_chat_reply_author_check" });
    } finally {
      await client.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("adds Dream after the existing ledger without changing evidence or inventing usage", async () => {
    const client = await newDatabase("before_dream");
    const folder = await mkdtemp(join(tmpdir(), "before-dream-"));
    try {
      await cp(current, folder, { recursive: true });
      const path = join(folder, "meta/_journal.json");
      const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { tag: string }[] };
      const index = journal.entries.findIndex((entry) =>
        entry.tag.endsWith("_knowledge_usage_events"),
      );
      expect(index).toBeGreaterThan(0);
      journal.entries = journal.entries.slice(0, index);
      await writeFile(path, JSON.stringify(journal));
      await migrateDatabase(client.db, folder);
      const before = (await client.pool.query(ledger)).rows;
      const owner = randomUUID(),
        record = randomUUID();
      await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'dream@example.test','Owner','fixture')",
        [owner],
      );
      await client.pool.query("INSERT INTO knowledge_records(user_id,id) VALUES($1,$2)", [
        owner,
        record,
      ]);
      const evidence = await client.pool.query(
        "INSERT INTO knowledge_revisions(user_id,record_id,revision,snapshot) VALUES($1,$2,1,$3) RETURNING *",
        [owner, record, { value: "preserved" }],
      );
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      expect((await client.pool.query(ledger)).rows.slice(0, index)).toEqual(before);
      expect((await client.pool.query("SELECT * FROM knowledge_revisions")).rows).toEqual(
        evidence.rows,
      );
      expect((await client.pool.query("SELECT * FROM knowledge_usage_events")).rows).toEqual([]);
      await expect(
        client.pool.query(
          "INSERT INTO knowledge_usage_events(user_id,record_id,revision,actor_id,kind,surface,required_scopes,sensitive,occurred_at) VALUES($1,$2,1,$1,'surfaced','read','[]',false,now())",
          [randomUUID(), record],
        ),
      ).rejects.toMatchObject({ code: "23503", constraint: "knowledge_usage_revision_fk" });
    } finally {
      await client.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("preserves existing Plaid Items when adding fast sync and on repeated startup", async () => {
    const scratch = await mkdtemp(join(tmpdir(), "plaid-upgrade-"));
    const client = await newDatabase("plaid_upgrade");
    try {
      await cp(current, scratch, { recursive: true });
      const journal = join(scratch, "meta/_journal.json");
      const history = JSON.parse(await readFile(journal, "utf8")) as { entries: { tag: string }[] };
      const index = history.entries.findIndex((entry) =>
        entry.tag.endsWith("_finance_provider_item_fast_sync"),
      );
      expect(index).toBeGreaterThan(0);
      history.entries.splice(index);
      await writeFile(journal, JSON.stringify(history));
      await migrateDatabase(client.db, scratch);
      const owner = randomUUID();
      await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES($1,'upgrade@example.test','Fixture','fixture')",
        [owner],
      );
      await client.pool.query(
        `INSERT INTO finance_provider_items(user_id,provider,provider_item_id,encrypted_credentials,sync_cursor)
        VALUES($1,'plaid','fixture','{}','preserved')`,
        [owner],
      );
      await migrateDatabase(client.db, current);
      await migrateDatabase(client.db, current);
      expect(
        (
          await client.pool.query(
            "SELECT sync_cursor, sync_requested_at, webhook_url FROM finance_provider_items WHERE user_id=$1",
            [owner],
          )
        ).rows,
      ).toEqual([{ sync_cursor: "preserved", sync_requested_at: null, webhook_url: null }]);
      expect((await client.pool.query(ledger)).rows).toHaveLength(await activeMigrationCount());
    } finally {
      await client.close();
      await rm(scratch, { recursive: true, force: true });
    }
  });

  it("carries an unknown sibling interval and posted money through the pre-Finance upgrade", async () => {
    const client = await newDatabase("finance_upgrade");
    const folder = await mkdtemp(join(tmpdir(), "personal-os-pre-finance-"));
    try {
      await cp(current, folder, { recursive: true });
      const path = join(folder, "meta/_journal.json");
      const journal = JSON.parse(await readFile(path, "utf8")) as { entries: { tag: string }[] };
      const boundary = journal.entries.findIndex(
        ({ tag }) => tag === "0188_finance_payroll_review",
      );
      expect(boundary).toBe(20);
      journal.entries = journal.entries.slice(0, boundary);
      await writeFile(path, JSON.stringify(journal));
      await migrateDatabase(client.db, folder);
      const before = (await client.pool.query(ledger)).rows;
      const user = randomUUID(),
        item = randomUUID(),
        account = randomUUID();
      const observed = new Date("2026-11-30T15:30:00Z");
      await client.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash) VALUES ($1,'upgrade@example.test','Upgrade','fixture')",
        [user],
      );
      await client.pool.query(
        `INSERT INTO finance_provider_items(id,user_id,provider,provider_item_id,encrypted_credentials,sync_cursor)
        VALUES ($1,$2,'plaid','old','{}','already-advanced')`,
        [item, user],
      );
      await client.pool.query(
        `INSERT INTO finance_accounts(id,user_id,provider,institution,name,provider_item_record_id,provider_item_id,
        provider_account_id,last_synced_at,sync_state,sync_failure_count,sync_error,sync_error_code,sync_error_category,sync_recovery)
        VALUES ($1,$2,'plaid','Bank','Checking',$3,'old','checking',$4,'blocked',1,'Missing','plaid_account_missing_from_item','authorization','reconnect')`,
        [account, user, item, observed],
      );
      await client.pool.query(
        `INSERT INTO finance_transactions(user_id,account_id,merchant,amount_cents,direction,transaction_date)
        VALUES ($1,$2,'Retained',2050,'expense','2026-11-29')`,
        [user, account],
      );
      await migrateDatabase(client.db, current);
      await client.pool.query(
        `UPDATE finance_accounts SET sync_state='current',sync_failure_count=0,sync_error=NULL,sync_error_code=NULL,
        sync_error_category=NULL,sync_recovery=NULL,last_synced_at=now() WHERE id=$1`,
        [account],
      );
      await migrateDatabase(client.db, current);
      const after = (await client.pool.query(ledger)).rows;
      expect(after.slice(0, boundary)).toEqual(before);
      expect(after).toHaveLength(await activeMigrationCount());
      expect(
        (
          await client.pool.query(
            "SELECT account_id,item_record_id,previous_cursor,last_observed_at,restored_at FROM finance_account_gaps",
          )
        ).rows,
      ).toEqual([
        {
          account_id: account,
          item_record_id: item,
          previous_cursor: null,
          last_observed_at: observed,
          restored_at: null,
        },
      ]);
      expect(
        (await client.pool.query("SELECT account_id,amount_cents FROM finance_active_transactions"))
          .rows,
      ).toEqual([{ account_id: account, amount_cents: 2050 }]);
    } finally {
      await client.close();
      await rm(folder, { recursive: true, force: true });
    }
  });

  it.each([0, 1, 2, 3, 4])(
    "upgrades main or a published waitlist prefix of %i without replay",
    async (count) => {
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
        const start = journal.entries.findIndex(({ tag }) => tag === "0220_waitlist_entries");
        expect(start).toBeGreaterThan(16);
        const prefix = journal.entries
          .slice(start, start + count)
          .map((entry, index) => ({ ...entry, idx: 16 + index, when: times[index] ?? 0 }));
        journal.entries = count
          ? [...journal.entries.slice(0, 16), ...prefix]
          : journal.entries.slice(0, start);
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
    },
  );

  it.each(["baseline_complete", "baseline_reconciled"] as const)(
    "adopts %s without modifying prior rows or user data",
    async (name) => {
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
            workspace_grants: ["calendar", "tasks", "mail", "finances"],
            entitlement_revision: 1,
          })),
        );
      } finally {
        await client.close();
      }
    },
  );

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
