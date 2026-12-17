import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import { historicalUsers } from "./historical-migrations.fixture.js";
import { createDatabaseClient, migrateDatabase } from "./index.js";

const current = resolve("packages/database/migrations");

type Journal = { entries: { tag: string }[] };

describe.sequential("Today morning briefing upgrade across migration 0187", () => {
  let container: StartedPostgreSqlContainer;
  let scratch: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    scratch = await mkdtemp(join(tmpdir(), "today-briefing-upgrade-"));
  }, 120_000);

  afterAll(async () => {
    await rm(scratch, { recursive: true, force: true });
    await container?.stop();
  });

  it("keeps a changed morning hour and gives the 8:00 default the 7:30 briefing", async () => {
    const truncated = join(scratch, "through-0186");
    await cp(current, truncated, { recursive: true });
    const journalPath = join(truncated, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as Journal;
    const last = journal.entries.findIndex((entry) => entry.tag === "0186_ritual_generalization");
    expect(last).toBeGreaterThan(-1);
    expect(journal.entries[last + 1]?.tag).toBe("0187_today_morning_briefing");
    journal.entries = journal.entries.slice(0, last + 1);
    await writeFile(journalPath, JSON.stringify(journal, null, 2));

    const database = createDatabaseClient(container.getConnectionUri());
    try {
      await migrateDatabase(database.db, truncated);
      const hours = [8, 6, 23] as const;
      const owners: string[] = [];
      for (const hour of hours) {
        const [user] = await database.db
          .insert(historicalUsers)
          .values({
            displayName: `Hour ${hour}`,
            email: `hour-${hour}@example.com`,
            passwordHash: "unused",
          })
          .returning();
        if (!user) throw new Error("Fixture user was not created.");
        owners.push(user.id);
        await database.db.execute(
          sql`INSERT INTO today_dashboard_settings (user_id, morning_hour) VALUES (${user.id}, ${hour})`,
        );
      }

      await migrateDatabase(database.db, current);

      const rows = await database.db.execute<{
        user_id: string;
        morning_hour: number;
        morning_minute: number;
        morning_briefing_enabled: boolean;
        setup_seen_at: Date | null;
        setup_completed_at: Date | null;
        agent_order_asked_at: Date | null;
      }>(
        sql`SELECT user_id, morning_hour, morning_minute, morning_briefing_enabled, setup_seen_at,
                   setup_completed_at, agent_order_asked_at
            FROM today_dashboard_settings`,
      );
      const byOwner = new Map(rows.rows.map((row) => [row.user_id, row]));
      expect(owners.map((owner) => byOwner.get(owner))).toEqual(
        [
          [8, 450],
          [6, 360],
          [23, 1380],
        ].map(([hour, minute], index) => ({
          user_id: owners[index],
          // The dashboard and Mail digest hour is untouched.
          morning_hour: hour,
          morning_minute: minute,
          morning_briefing_enabled: true,
          setup_seen_at: null,
          setup_completed_at: null,
          agent_order_asked_at: null,
        })),
      );
      await expect(
        database.db.execute(
          sql`UPDATE today_dashboard_settings SET morning_minute = 1440 WHERE user_id = ${owners[0]}`,
        ),
      ).rejects.toThrow();
    } finally {
      await database.close();
    }
  }, 120_000);
});
