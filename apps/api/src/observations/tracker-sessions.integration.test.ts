import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  observationRecords,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyStoredObservation,
  createTrackerDefinition,
  readStoredObservationHistory,
} from "./observation-store.js";
import {
  confirmTrackerSession,
  discardTrackerSession,
  listTrackerSessions,
  presentSession,
  readTrackerSession,
  startTrackerSession,
  transitionTrackerSession,
} from "./tracker-sessions.js";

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
        email: `${name}-sessions@example.test`,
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

const at = (minutes: number) => new Date(Date.parse("2026-12-18T23:50:00Z") + minutes * 60_000);
const walkTracker = () =>
  createTrackerDefinition(database.db, owner, {
    name: "Walk",
    kind: "duration",
    unit: "minutes",
  });
const total = async (trackerId: string) =>
  (
    await readStoredObservationHistory(database.db, {
      ownerId: owner,
      trackerIds: [trackerId],
      readableTrackerIds: [trackerId],
      sensitiveTrackerIds: [trackerId],
    })
  ).total;

describe("tracker sessions", () => {
  it("times a walk across midnight, excludes the pause and logs once on confirmation", async () => {
    const walk = await walkTracker();
    const id = crypto.randomUUID();
    const start = { id, trackerId: walk.id, timeZone: "America/New_York" };
    let row = await startTrackerSession(database.db, owner, start, at(0));
    // A retried start returns the same session instead of a second one.
    expect((await startTrackerSession(database.db, owner, start, at(1))).startedAt).toEqual(at(0));
    row = await transitionTrackerSession(database.db, owner, id, "pause", 1, at(5));
    expect(presentSession(row, at(6))).toMatchObject({ status: "paused", activeMs: 5 * 60_000 });
    row = await transitionTrackerSession(database.db, owner, id, "resume", 2, at(7));
    row = await transitionTrackerSession(database.db, owner, id, "stop", 3, at(20));
    // Stopping never logs, and a repeated stop from another device changes nothing.
    expect(await total(walk.id)).toBe(0);
    expect(
      (await transitionTrackerSession(database.db, owner, id, "stop", 3, at(21))).revision,
    ).toBe(4);
    expect(presentSession(row, at(30))).toMatchObject({ activeMs: 18 * 60_000 });

    const confirmed = await confirmTrackerSession(
      database.db,
      owner,
      id,
      { confirmationRevision: 1 },
      at(21),
    );
    expect(confirmed.observation?.history.at(-1)).toMatchObject({
      value: 18,
      observedAt: at(20).toISOString(),
    });
    await confirmTrackerSession(database.db, owner, id, { confirmationRevision: 1 }, at(22));
    expect(await total(walk.id)).toBe(18);
    await confirmTrackerSession(
      database.db,
      owner,
      id,
      { confirmationRevision: 2, correctedMinutes: 15, expectedObservationRevision: 1 },
      at(23),
    );
    expect(await total(walk.id)).toBe(15);
    await expect(
      confirmTrackerSession(database.db, owner, id, { confirmationRevision: 4 }, at(24)),
    ).rejects.toThrow("Confirmation revision conflict");
    const rows = await database.db
      .select()
      .from(observationRecords)
      .where(eq(observationRecords.trackerId, walk.id));
    expect(rows).toHaveLength(1);
    expect(await listTrackerSessions(database.db, owner, [walk.id])).toEqual([]);
  });

  it("keeps one open session per tracker and rejects stale or impossible transitions", async () => {
    const walk = await walkTracker();
    const id = crypto.randomUUID();
    await startTrackerSession(
      database.db,
      owner,
      { id, trackerId: walk.id, timeZone: "UTC" },
      at(0),
    );
    await expect(
      startTrackerSession(
        database.db,
        owner,
        { id: crypto.randomUUID(), trackerId: walk.id, timeZone: "UTC" },
        at(1),
      ),
    ).rejects.toThrow("already running");
    // Resuming a running session from a stale screen changes nothing.
    expect(
      (await transitionTrackerSession(database.db, owner, id, "resume", 1, at(2))).revision,
    ).toBe(1);
    await expect(
      transitionTrackerSession(database.db, owner, id, "pause", 7, at(2)),
    ).rejects.toThrow("revision conflict");
    // Two devices stop at once: one stops it, the other sees it already stopped.
    const stops = await Promise.all([
      transitionTrackerSession(database.db, owner, id, "stop", 1, at(10)),
      transitionTrackerSession(database.db, owner, id, "stop", 1, at(11)),
    ]);
    expect(stops.map((row) => row.revision)).toEqual([2, 2]);
    await expect(
      transitionTrackerSession(database.db, owner, id, "resume", 2, at(12)),
    ).rejects.toThrow("already stopped");
    expect((await listTrackerSessions(database.db, owner, [walk.id])).map((row) => row.id)).toEqual(
      [id],
    );
  });

  it("discards without logging, never revives an erased log and hides sessions from others", async () => {
    const walk = await walkTracker();
    const discarded = crypto.randomUUID();
    await startTrackerSession(
      database.db,
      owner,
      { id: discarded, trackerId: walk.id, timeZone: "UTC" },
      at(0),
    );
    await expect(
      confirmTrackerSession(database.db, owner, discarded, { confirmationRevision: 1 }, at(1)),
    ).rejects.toThrow("Stop the session first");
    await transitionTrackerSession(database.db, owner, discarded, "stop", 1, at(10));
    await discardTrackerSession(database.db, owner, discarded, at(11));
    await expect(
      confirmTrackerSession(database.db, owner, discarded, { confirmationRevision: 1 }, at(12)),
    ).rejects.toThrow("discarded");
    expect(await total(walk.id)).toBe(0);

    const logged = crypto.randomUUID();
    await startTrackerSession(
      database.db,
      owner,
      { id: logged, trackerId: walk.id, timeZone: "UTC" },
      at(20),
    );
    await transitionTrackerSession(database.db, owner, logged, "stop", 1, at(40));
    const { observation } = await confirmTrackerSession(
      database.db,
      owner,
      logged,
      { confirmationRevision: 1 },
      at(41),
    );
    if (!observation) throw new Error("Observation was not logged");
    await applyStoredObservation(
      database.db,
      { kind: "erase", id: observation.id, requestId: "erase", expectedRevision: 1 },
      { ownerId: owner, actorId: owner, writableTrackerIds: [walk.id], sensitiveTrackerIds: [] },
    );
    await confirmTrackerSession(database.db, owner, logged, { confirmationRevision: 1 }, at(42));
    expect(await total(walk.id)).toBe(0);

    await expect(
      transitionTrackerSession(database.db, other, logged, "stop", 2, at(43)),
    ).rejects.toThrow("Session unavailable");
    expect(await listTrackerSessions(database.db, other, [walk.id])).toEqual([]);
    const count = await createTrackerDefinition(database.db, owner, {
      name: "Push-ups",
      kind: "count",
    });
    await expect(
      startTrackerSession(
        database.db,
        owner,
        { id: crypto.randomUUID(), trackerId: count.id, timeZone: "UTC" },
        at(50),
      ),
    ).rejects.toThrow("duration tracker");
  });

  it("explains each request it cannot carry out", async () => {
    const walk = await walkTracker();
    const id = crypto.randomUUID();
    const start = { id, trackerId: walk.id, timeZone: "UTC" };
    await expect(
      startTrackerSession(database.db, owner, { ...start, timeZone: "Not/AZone" }, at(0)),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      startTrackerSession(database.db, owner, { ...start, trackerId: crypto.randomUUID() }, at(0)),
    ).rejects.toMatchObject({ code: "not_found" });
    await startTrackerSession(database.db, owner, start, at(0));
    const other = await walkTracker();
    await expect(
      startTrackerSession(database.db, owner, { ...start, trackerId: other.id }, at(1)),
    ).rejects.toThrow("already used");
    await expect(discardTrackerSession(database.db, owner, id, at(1))).rejects.toThrow(
      "Stop the session first",
    );
    expect(await readTrackerSession(database.db, owner, id)).toMatchObject({ status: "running" });
    expect(await listTrackerSessions(database.db, owner, [])).toEqual([]);

    await transitionTrackerSession(database.db, owner, id, "stop", 1, at(10));
    await expect(
      confirmTrackerSession(
        database.db,
        owner,
        id,
        { confirmationRevision: 1, correctedMinutes: -5 },
        at(11),
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await confirmTrackerSession(database.db, owner, id, { confirmationRevision: 1 }, at(11));
    await expect(discardTrackerSession(database.db, owner, id, at(12))).rejects.toThrow(
      "already logged",
    );

    const dropped = crypto.randomUUID();
    await startTrackerSession(database.db, owner, { ...start, id: dropped }, at(20));
    await transitionTrackerSession(database.db, owner, dropped, "stop", 1, at(21));
    const first = await discardTrackerSession(database.db, owner, dropped, at(22));
    expect(await discardTrackerSession(database.db, owner, dropped, at(23))).toEqual(first);
    const missing = crypto.randomUUID();
    await expect(discardTrackerSession(database.db, owner, missing, at(24))).rejects.toThrow(
      "unavailable",
    );
    await expect(
      confirmTrackerSession(database.db, owner, missing, { confirmationRevision: 1 }, at(24)),
    ).rejects.toThrow("unavailable");
  });
});
