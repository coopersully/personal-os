import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { migrationsWithout } from "../test-migrations.js";

const migrationsFolder = resolve("packages/database/migrations");

/** A definition as stored before generalization: identity in `kind`, no owner or window. */
function legacyDefinition(id: string, kind: "morning" | "night", time: string) {
  return {
    id,
    kind,
    revision: 2,
    enabledAt: "2026-10-01T04:00:00.000Z",
    title: kind === "morning" ? "Good morning" : "Wind down",
    enabled: true,
    time,
    reminderTime: kind === "morning" ? "12:00" : "22:00",
    timeZone: "America/New_York",
    steps: [{ id: "one", label: "One", kind: "checkbox" }],
  };
}

describe.sequential("ritual generalization migration", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const userId = randomUUID();
  const morningId = randomUUID();
  const nightId = randomUUID();
  const occurrenceId = randomUUID();
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    const prior = await migrationsWithout(migrationsFolder, "nohmi-ritual-generalization-", [
      "0186_ritual_generalization",
    ]);
    try {
      await migrateDatabase(database.db, prior);
      await database.pool.query(
        "INSERT INTO users(id,email,display_name,password_hash,planning_timezone) VALUES($1,$2,'Ritual','unused','America/New_York')",
        [userId, `${userId}@example.test`],
      );
      const night = legacyDefinition(nightId, "night", "21:00");
      for (const [id, kind, data] of [
        [morningId, "morning", legacyDefinition(morningId, "morning", "06:00")],
        [nightId, "night", night],
      ] as const) {
        await database.pool.query(
          "INSERT INTO ritual_definitions(id,user_id,kind,data) VALUES($1,$2,$3,$4)",
          [id, userId, kind, data],
        );
        await database.pool.query(
          "INSERT INTO ritual_definition_revisions(user_id,ritual_id,revision,data) VALUES($1,$2,2,$3)",
          [userId, id, data],
        );
      }
      await database.pool.query(
        "INSERT INTO ritual_occurrences(id,user_id,ritual_id,local_date,due_at,data) VALUES($1,$2,$3,'2026-10-02','2026-10-03T01:00:00Z',$4)",
        [
          occurrenceId,
          userId,
          nightId,
          {
            id: occurrenceId,
            ritualId: nightId,
            definitionRevision: 2,
            scheduledLocalDate: "2026-10-02",
            timeZone: "America/New_York",
            dueAt: "2026-10-03T01:00:00.000Z",
            expiresAt: "2026-10-03T10:00:00.000Z",
            definition: night,
            status: "pending",
            revision: 3,
            snoozedUntil: "2026-10-03T01:10:00.000Z",
            settledAt: null,
            responses: [],
            actions: [],
          },
        ],
      );
      await migrateDatabase(database.db, migrationsFolder);
    } finally {
      await rm(prior, { recursive: true, force: true });
    }
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("rewrites night to evening and fills the generalized definition shape", async () => {
    const { rows } = await database.pool.query(
      "SELECT id, template, owner, trigger, event_kind, window_ends, notify, live_activity, data FROM ritual_definitions WHERE user_id = $1",
      [userId],
    );
    const byId = new Map(rows.map((row) => [row.id as string, row]));
    for (const [id, template, title] of [
      [morningId, "morning", "Good morning"],
      [nightId, "evening", "Wind down"],
    ] as const) {
      const row = byId.get(id)!;
      expect(row).toMatchObject({
        template,
        owner: "today",
        trigger: "schedule",
        event_kind: null,
        window_ends: "next_ritual",
        notify: true,
        live_activity: true,
      });
      expect(row.data).not.toHaveProperty("kind");
      expect(row.data).toMatchObject({
        id,
        revision: 2,
        title,
        template,
        owner: "today",
        trigger: "schedule",
        eventKind: null,
        windowEnds: "next_ritual",
        notify: true,
        liveActivity: true,
        steps: [{ id: "one", label: "One", kind: "checkbox" }],
      });
    }
    const revisions = await database.pool.query(
      "SELECT ritual_id, data FROM ritual_definition_revisions WHERE user_id = $1",
      [userId],
    );
    expect(revisions.rows).toHaveLength(2);
    for (const revision of revisions.rows) {
      expect(revision.data).not.toHaveProperty("kind");
      expect(revision.data).toMatchObject({
        template: revision.ritual_id === nightId ? "evening" : "morning",
        owner: "today",
        windowEnds: "next_ritual",
        liveActivity: true,
      });
    }
  });

  it("removes snooze state and rewrites the occurrence snapshot", async () => {
    const {
      rows: [row],
    } = await database.pool.query("SELECT data FROM ritual_occurrences WHERE id = $1", [
      occurrenceId,
    ]);
    expect(row.data).not.toHaveProperty("snoozedUntil");
    expect(row.data).toMatchObject({ id: occurrenceId, status: "pending", revision: 3 });
    expect(row.data.definition).not.toHaveProperty("kind");
    expect(row.data.definition).toMatchObject({
      id: nightId,
      title: "Wind down",
      time: "21:00",
      template: "evening",
      owner: "today",
      trigger: "schedule",
      windowEnds: "next_ritual",
      notify: true,
      liveActivity: true,
    });
  });

  it("allows one definition per template and any number of custom rituals", async () => {
    const custom = { title: "Custom" };
    await expect(
      database.pool.query(
        "INSERT INTO ritual_definitions(id,user_id,template,data) VALUES($1,$2,'evening',$3)",
        [randomUUID(), userId, custom],
      ),
    ).rejects.toThrow(/ritual_definition_owner_template/);
    for (let index = 0; index < 2; index++)
      await database.pool.query(
        "INSERT INTO ritual_definitions(id,user_id,template,owner,data) VALUES($1,$2,NULL,'finances',$3)",
        [randomUUID(), userId, custom],
      );
    const { rows } = await database.pool.query(
      "SELECT count(*)::int AS count FROM ritual_definitions WHERE user_id = $1 AND template IS NULL",
      [userId],
    );
    expect(rows[0].count).toBe(2);
    await expect(
      database.pool.query(
        "INSERT INTO ritual_definitions(id,user_id,template,data) VALUES($1,$2,'night',$3)",
        [randomUUID(), userId, custom],
      ),
    ).rejects.toThrow(/ritual_definition_template/);
    await expect(
      database.pool.query(
        "INSERT INTO ritual_definitions(id,user_id,template,owner,data) VALUES($1,$2,NULL,'health',$3)",
        [randomUUID(), userId, custom],
      ),
    ).rejects.toThrow(/ritual_definition_owner/);
  });
});
