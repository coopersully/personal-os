import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  observationRecords,
  trackerDefinitions,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyStoredObservation,
  archiveTrackerDefinition,
  createTrackerDefinition,
  readStoredObservationHistory,
} from "./observation-store.js";
import { chartObservation, type ObservationDefinition } from "./observations.js";

let container: StartedPostgreSqlContainer, database: DatabaseClient, owner: string, other: string;
beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  database = createDatabaseClient(container.getConnectionUri());
  await migrateDatabase(database.db, resolve("packages/database/migrations"));
  const rows = await database.db
    .insert(users)
    .values(
      ["first", "second"].map((name) => ({
        displayName: name,
        email: `${name}@example.test`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })),
    )
    .returning();
  const [first, second] = rows;
  if (!first || !second) throw new Error("Users were not created");
  owner = first.id;
  other = second.id;
}, 120000);
afterAll(async () => {
  await database?.close();
  await container?.stop();
});

const grants = (ownerId: string, tracker: ObservationDefinition, sensitive = false) => ({
  ownerId,
  actorId: ownerId,
  writableTrackerIds: [tracker.id],
  sensitiveTrackerIds: sensitive ? [tracker.id] : [],
});
const reader = (ownerId: string, tracker: ObservationDefinition, sensitive = false) => ({
  ownerId,
  trackerIds: [tracker.id],
  readableTrackerIds: [tracker.id],
  sensitiveTrackerIds: sensitive ? [tracker.id] : [],
});
function chart(
  ownerId: string,
  definition: ObservationDefinition,
  occurrenceId: string,
  value: string,
  submitted: boolean,
  sourceRevision: number,
  requestId = `${occurrenceId}-r${sourceRevision}`,
) {
  return chartObservation({
    ownerId,
    occurrenceId,
    stepId: "walk",
    timeZone: "America/New_York",
    actorId: ownerId,
    definition,
    sourceRevision,
    response: {
      id: requestId,
      requestId,
      stepId: "walk",
      value,
      submitted,
      observedAt: "2026-12-18T10:00:00Z",
      recordedAt: "2026-12-18T10:01:00Z",
    },
  });
}

describe("durable observations", () => {
  it("replays 0, 18, 15, 15, 0, 0 through storage and keeps no erased payload", async () => {
    const walk = await createTrackerDefinition(database.db, owner, {
      name: "Walk",
      kind: "duration",
      unit: "minutes",
    });
    const totals: (number | null)[] = [];
    const total = async () =>
      totals.push((await readStoredObservationHistory(database.db, reader(owner, walk))).total);
    for (const command of [
      chart(owner, walk, "replay", "18", false, 1),
      chart(owner, walk, "replay", "18", true, 2),
      chart(owner, walk, "replay", "15", true, 3),
      chart(owner, walk, "replay", "15", true, 3),
    ]) {
      await applyStoredObservation(database.db, command, grants(owner, walk));
      await total();
    }
    const [row] = await database.db
      .select()
      .from(observationRecords)
      .where(eq(observationRecords.trackerId, walk.id));
    if (!row) throw new Error("Observation was not stored");
    expect(row.revision).toBe(2);
    const erased = await applyStoredObservation(
      database.db,
      { kind: "erase", id: row.id, requestId: "erase", expectedRevision: 2 },
      grants(owner, walk),
    );
    expect(erased?.erased).toBe(true);
    await total();
    await applyStoredObservation(
      database.db,
      chart(owner, walk, "replay", "18", true, 4),
      grants(owner, walk),
    );
    await total();
    expect(totals).toEqual([0, 18, 15, 15, 0, 0]);
    const [stored] = await database.db
      .select()
      .from(observationRecords)
      .where(eq(observationRecords.trackerId, walk.id));
    expect(stored?.erased).toBe(true);
    expect(JSON.stringify(stored?.record)).not.toContain('"value"');
  });

  it("serializes concurrent devices so one confirmation is stored once", async () => {
    const walk = await createTrackerDefinition(database.db, owner, {
      name: "Evening walk",
      kind: "duration",
      unit: "minutes",
    });
    const command = chart(owner, walk, "concurrent", "20", true, 1);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        applyStoredObservation(database.db, command, grants(owner, walk)),
      ),
    );
    expect(new Set(results.map((record) => record?.revision))).toEqual(new Set([1]));
    const rows = await database.db
      .select()
      .from(observationRecords)
      .where(eq(observationRecords.trackerId, walk.id));
    expect(rows).toHaveLength(1);
    expect((await readStoredObservationHistory(database.db, reader(owner, walk))).total).toBe(20);
  });

  it("keeps owners, sensitive trackers and archived trackers apart", async () => {
    const mood = await createTrackerDefinition(database.db, owner, {
      name: "Mood",
      kind: "rating",
      sensitive: true,
    });
    await applyStoredObservation(
      database.db,
      chart(owner, mood, "mood", "4", true, 1),
      grants(owner, mood),
    );
    // Another owner cannot write to or read this tracker, even when naming its ID.
    await expect(
      applyStoredObservation(
        database.db,
        chart(other, mood, "mood", "1", true, 1),
        grants(other, mood),
      ),
    ).rejects.toThrow("Tracker write denied");
    expect(
      (await readStoredObservationHistory(database.db, reader(other, mood, true))).entries,
    ).toEqual([]);
    // A reader without the sensitive grant sees a restricted result, never a zero total.
    const withheld = await readStoredObservationHistory(database.db, reader(owner, mood));
    expect(withheld).toEqual({ entries: [], total: null, coverage: "restricted" });
    expect((await readStoredObservationHistory(database.db, reader(owner, mood, true))).total).toBe(
      4,
    );
    // Archiving stops new logs but keeps history readable.
    expect(await archiveTrackerDefinition(database.db, owner, mood.id)).toBe(true);
    await expect(
      applyStoredObservation(
        database.db,
        chart(owner, mood, "mood-later", "5", true, 1),
        grants(owner, mood),
      ),
    ).rejects.toThrow("Tracker write denied");
    expect((await readStoredObservationHistory(database.db, reader(owner, mood, true))).total).toBe(
      4,
    );
  });

  it("rejects cross-owner tracker bindings and invalid units in the database", async () => {
    const walk = await createTrackerDefinition(database.db, owner, {
      name: "Owner walk",
      kind: "count",
    });
    await expect(
      database.db.insert(observationRecords).values({
        userId: other,
        id: "forged",
        trackerId: walk.id,
        revision: 1,
        record: {},
      }),
    ).rejects.toThrow();
    await expect(
      database.db
        .insert(trackerDefinitions)
        .values({ userId: owner, name: "Distance", kind: "quantity", unit: " " }),
    ).rejects.toThrow();
    await expect(
      createTrackerDefinition(database.db, owner, { name: "Note", kind: "text", unit: "words" }),
    ).rejects.toThrow("no unit");
  });
});
