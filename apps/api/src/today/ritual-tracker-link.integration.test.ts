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
import {
  archiveTrackerDefinition,
  createTrackerDefinition,
  readStoredObservationHistory,
} from "../observations/observation-store.js";
import type { Principal } from "../types.js";
import { createRitualService } from "./ritual-service.js";

describe.sequential("ritual answers logged to trackers", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let service: ReturnType<typeof createRitualService>;
  const clock = new Date("2026-12-18T12:00:00Z");
  const context = () => ({
    principal: {
      actorId: userId,
      actorType: "user",
      scopes: new Set(["tracking:read", "tracking:write"]),
      userId,
    } satisfies Principal,
    requestId: crypto.randomUUID(),
  });
  const mutation = (revision: number) => ({
    requestId: crypto.randomUUID(),
    deviceId: "test",
    expectedRevision: revision,
    observedAt: clock.toISOString(),
  });
  const total = async (trackerId: string) =>
    (
      await readStoredObservationHistory(database.db, {
        ownerId: userId,
        trackerIds: [trackerId],
        readableTrackerIds: [trackerId],
        sensitiveTrackerIds: [trackerId],
      })
    ).total;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        planningTimezone: "America/New_York",
        displayName: "Ritual",
        email: "ritual-tracker@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!user) throw new Error("User was not created");
    userId = user.id;
    service = createRitualService({ db: database.db, now: () => clock });
  }, 120000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("logs a confirmed chart answer once, corrects it in place and skips drafts", async () => {
    const walk = await createTrackerDefinition(database.db, userId, {
      name: "Walk",
      kind: "duration",
      unit: "minutes",
    });
    const stretched = await createTrackerDefinition(database.db, userId, {
      name: "Stretched",
      kind: "yes_no",
    });
    const ritualId = crypto.randomUUID();
    await service.saveDefinition(
      ritualId,
      {
        ...mutation(0),
        owner: "today",
        template: "morning",
        title: "Morning",
        enabled: true,
        time: "06:00",
        timeZone: "America/New_York",
        steps: [
          { id: "walk", label: "Minutes walked", kind: "number", trackerId: walk.id },
          { id: "stretch", label: "Stretched", kind: "checkbox", trackerId: stretched.id },
          { id: "note", label: "Note", kind: "short_text" },
        ],
      },
      context(),
    );
    let state = await service.current(context());
    const occurrence = state.current;
    if (!occurrence) throw new Error("No current ritual");
    const answer = async (stepId: string, value: string | boolean, submitted: boolean) => {
      state = await service.saveResponse(
        occurrence.id,
        stepId,
        { ...mutation(state.current?.revision ?? 0), value, submitted },
        context(),
      );
    };
    const totals = [];
    await answer("walk", "18", false);
    totals.push(await total(walk.id));
    await answer("walk", "18", true);
    totals.push(await total(walk.id));
    await answer("walk", "15", true);
    totals.push(await total(walk.id));
    await answer("stretch", false, true);
    expect(totals).toEqual([0, 18, 15]);
    const rows = await database.db
      .select()
      .from(observationRecords)
      .where(eq(observationRecords.userId, userId));
    // One record per tracker-linked step; the unlinked note logs nothing.
    expect(rows.map((row) => row.trackerId).sort()).toEqual([walk.id, stretched.id].sort());
    expect(rows.find((row) => row.trackerId === walk.id)?.revision).toBe(2);
    const stretch = await readStoredObservationHistory(database.db, {
      ownerId: userId,
      trackerIds: [stretched.id],
      readableTrackerIds: [stretched.id],
      sensitiveTrackerIds: [],
    });
    // A confirmed No is an entry, not an absence.
    expect(stretch.entries.map((entry) => entry.value)).toEqual([false]);
    // After archive, answering still saves the ritual but adds no new log.
    expect(await archiveTrackerDefinition(database.db, userId, walk.id)).toBe(true);
    await answer("walk", "30", true);
    expect(state.current?.responses.find((r) => r.stepId === "walk")?.value).toBe("30");
    expect(await total(walk.id)).toBe(15);
    // Deleting the ritual deletes the logged copies of its answers too.
    await service.deleteData(ritualId, context());
    expect(
      await database.db
        .select()
        .from(observationRecords)
        .where(eq(observationRecords.userId, userId)),
    ).toEqual([]);
  });

  it("rejects links to a missing, archived or mismatched tracker", async () => {
    const text = await createTrackerDefinition(database.db, userId, { name: "Mood", kind: "text" });
    const pages = await createTrackerDefinition(database.db, userId, {
      name: "Pages",
      kind: "count",
    });
    const save = (
      trackerId: string,
      kind: "number" | "checkbox" = "number",
      id: string = crypto.randomUUID(),
      revision = 0,
    ) =>
      service.saveDefinition(
        id,
        {
          ...mutation(revision),
          owner: "today",
          template: "evening",
          title: "Evening",
          enabled: true,
          time: "20:00",
          timeZone: "America/New_York",
          steps: [{ id: "read", label: "Pages read", kind, trackerId }],
        },
        context(),
      );
    await expect(save(text.id)).rejects.toThrow("numeric tracker");
    await expect(save(pages.id, "checkbox")).rejects.toThrow("yes/no tracker");
    await expect(save(crypto.randomUUID())).rejects.toThrow("numeric tracker");
    const old = await createTrackerDefinition(database.db, userId, { name: "Old", kind: "count" });
    await archiveTrackerDefinition(database.db, userId, old.id);
    await expect(save(old.id)).rejects.toThrow("numeric tracker");
    const mood = await createTrackerDefinition(database.db, userId, {
      name: "Low days",
      kind: "count",
      sensitive: true,
    });
    await expect(save(mood.id)).rejects.toThrow("private tracker");
    const id = crypto.randomUUID();
    const saved = await save(pages.id, "number", id);
    expect(saved).toMatchObject({ steps: [{ trackerId: pages.id }] });
    // Turning a linked number step into a checkbox revalidates the unchanged link.
    await expect(save(pages.id, "checkbox", id, saved.revision)).rejects.toThrow("yes/no tracker");
  });
});
