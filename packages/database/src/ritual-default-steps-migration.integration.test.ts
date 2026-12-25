import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { sql } from "drizzle-orm";
import {
  createDatabaseClient,
  migrateDatabase,
  ritualDefinitionRevisions,
  ritualDefinitions,
  users,
} from "./index.js";

const current = resolve("packages/database/migrations");

type Journal = { entries: { tag: string }[] };

describe.sequential("default ritual steps across migrations 0282 and 0283", () => {
  let container: StartedPostgreSqlContainer;
  let scratch: string;

  beforeEach(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    scratch = await mkdtemp(join(tmpdir(), "ritual-default-steps-"));
  }, 120_000);

  afterEach(async () => {
    await rm(scratch, { recursive: true, force: true });
    await container?.stop();
  });

  /** The migrations as they were just before one of them. */
  async function before(tag: string) {
    const folder = join(scratch, tag);
    await cp(current, folder, { recursive: true });
    const journalPath = join(folder, "meta/_journal.json");
    const journal = JSON.parse(await readFile(journalPath, "utf8")) as Journal;
    const at = journal.entries.findIndex((entry) => entry.tag === tag);
    expect(at).toBeGreaterThan(-1);
    journal.entries = journal.entries.slice(0, at);
    await writeFile(journalPath, JSON.stringify(journal, null, 2));
    return folder;
  }

  it.each([
    ["run together", false],
    ["run in two releases", true],
  ])(
    "makes steps with a default name act, as a new revision, when %s",
    async (_name, apart) => {
      const database = createDatabaseClient(container.getConnectionUri());
      try {
        await migrateDatabase(database.db, await before("0282_ritual_default_steps"));
        const [user] = await database.db
          .insert(users)
          .values({ displayName: "Owner", email: "owner@example.com", passwordHash: "unused" })
          .returning({ id: users.id });
        if (!user) throw new Error("Fixture user was not created.");
        const checkbox = (id: string, label: string, extra: object = {}) => ({
          id,
          label,
          kind: "checkbox",
          ...extra,
        });
        const steps = [
          checkbox("own", "Take meds"),
          checkbox("glance", "Glance at today's briefing"),
          checkbox("pick", "Pick the one thing that matters most", { optional: true }),
          checkbox("sort", "Check off what got done", { days: [1, 2] }),
          checkbox("ahead", "Glance at tomorrow"),
          checkbox("timed", "Glance at tomorrow", { timerMinutes: 2 }),
          { id: "text", label: "Check off what got done", kind: "short_text" },
        ];
        const data = { title: "Morning", revision: 3, steps } as never;
        const typed = { title: "Evening", revision: 1, steps: [steps[6]] } as never;
        const definitions = await database.db
          .insert(ritualDefinitions)
          .values([
            { userId: user.id, template: "morning", data },
            { userId: user.id, template: "evening", data: typed },
          ])
          .returning();
        await database.db.insert(ritualDefinitionRevisions).values(
          definitions.map((row) => ({
            userId: user.id,
            ritualId: row.id,
            revision: row.data.revision,
            data: row.data,
          })),
        );

        if (apart)
          await migrateDatabase(database.db, await before("0283_ritual_default_steps_revision"));
        await migrateDatabase(database.db, current);

        const rows = await database.db.execute<{ template: string; data: unknown }>(
          sql`SELECT template, data FROM ritual_definitions ORDER BY template DESC`,
        );
        const upgraded = {
          title: "Morning",
          revision: 4,
          steps: [
            steps[0],
            { ...steps[1], type: "show", source: "today.glance" },
            { ...steps[2], kind: "short_text", suggest: "today.tasks" },
            { ...steps[3], kind: "short_text", suggest: "today.sort" },
            { ...steps[4], suggest: "tomorrow" },
            steps[5],
            steps[6],
          ],
        };
        expect(rows.rows).toEqual([
          { template: "morning", data: upgraded },
          { template: "evening", data: typed },
        ]);
        // Settings opened before the change now conflict instead of saving the old steps back.
        const history = await database.db.execute<{ revision: number; data: unknown }>(
          sql`SELECT revision, data FROM ritual_definition_revisions ORDER BY revision`,
        );
        expect(history.rows).toEqual([
          { revision: 1, data: typed },
          { revision: 3, data },
          { revision: 4, data: upgraded },
        ]);
      } finally {
        await database.close();
      }
    },
    120_000,
  );
});
