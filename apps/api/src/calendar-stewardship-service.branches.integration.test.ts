import { resolve } from "node:path";
import {
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  domainProfiles,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { ConnectorCapabilitySync } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createCalendarStewardshipService } from "./calendar-stewardship-service.js";

const initialNow = new Date("2026-08-23T12:00:00.000Z");

function calendarCapability(errorCode: string | null): ConnectorCapabilitySync {
  return {
    errorCategory: errorCode ? "temporary" : null,
    errorCode,
    failureCount: errorCode ? 1 : 0,
    health: {
      message: null,
      nextSyncAt: null,
      recovery: null,
      state: errorCode ? "retrying" : "ready",
    },
    lastAttemptAt: initialNow.toISOString(),
    lastSyncedAt: initialNow.toISOString(),
    status: null,
  };
}

describe.sequential("Calendar stewardship source states and tentative holds", () => {
  let accountId: string;
  let calendarId: string;
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let now: Date;
  let service: ReturnType<typeof createCalendarStewardshipService>;
  let userId: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  beforeEach(async () => {
    await database.db.delete(users);
    now = new Date(initialNow);
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Calendar owner",
        email: "calendar-stewardship-branches@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User fixture was not created.");
    userId = user.id;
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Connected calendar",
        lastSyncedAt: now,
        provider: "google",
        providerAccountId: "calendar-stewardship-branches",
        syncGeneration: 1,
        syncStatus: "idle",
        userId,
      })
      .returning();
    if (!account) throw new Error("Account fixture was not created.");
    accountId = account.id;
    const [calendar] = await database.db
      .insert(calendars)
      .values({
        accountId,
        isSelected: true,
        isWritable: true,
        lastSyncedAt: now,
        name: "Calendar",
        provider: "google",
        remoteCalendarId: "remote-calendar",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!calendar) throw new Error("Calendar fixture was not created.");
    calendarId = calendar.id;
    await database.db.insert(domainProfiles).values({
      categories: [],
      domain: "calendar",
      instructions: [],
      objective: "Keep calendar evidence dependable.",
      preferences: {
        afterBufferMinutes: 15,
        automaticEventCreation: false,
        automaticEventEvidence: [],
        beforeBufferMinutes: 15,
        busyBlockPrivacy: "busy",
        defaultCalendarId: calendarId,
        defaultTimezone: "UTC",
      },
      sourceContexts: [],
      status: "active",
      summary: "Profile",
      userId,
    });
    service = createCalendarStewardshipService({ db: database.db, now: () => now });
  });

  it("reports a syncing source as not current and keeps the review degraded", async () => {
    await database.db
      .update(calendarAccounts)
      .set({
        syncClaimId: "00000000-0000-4000-8000-0000000000aa",
        syncStatus: "syncing",
      })
      .where(eq(calendarAccounts.id, accountId));
    const status = await service.getStatus(userId);
    expect(status.readiness).toBe("degraded");
    expect(status.sources).toHaveLength(1);
    expect(status.sources[0]?.state).not.toBe("current");
  });

  it("reads per-capability calendar sync evidence before the account aggregate", async () => {
    await database.db
      .update(calendarAccounts)
      .set({ syncCapabilities: { calendar: calendarCapability(null) }, syncStatus: "error" })
      .where(eq(calendarAccounts.id, accountId));
    const healthy = await service.getStatus(userId);
    expect(healthy.sources[0]?.state).toBe("current");
    expect(healthy.readiness).toBe("ready");

    await database.db
      .update(calendarAccounts)
      .set({
        syncCapabilities: { calendar: calendarCapability("provider_unavailable") },
        syncStatus: "idle",
        updatedAt: new Date(now.getTime() + 1_000),
      })
      .where(eq(calendarAccounts.id, accountId));
    const failing = await service.getStatus(userId);
    expect(failing.sources[0]?.state).not.toBe("current");
    expect(failing.readiness).toBe("degraded");
  });

  it("schedules the next review at the earliest tentative hold transition", async () => {
    await database.db.insert(calendarEvents).values([
      {
        // A recent hold ages out in seven days, before it starts.
        allDay: false,
        calendarId,
        endsAt: new Date("2026-09-20T15:00:00.000Z"),
        provider: "google",
        remoteEtag: "hold-recent",
        remoteEventId: "hold-recent",
        startsAt: new Date("2026-09-20T14:00:00.000Z"),
        status: "tentative",
        timezone: "UTC",
        title: "Recent hold",
        updatedAt: new Date("2026-08-23T11:00:00.000Z"),
        userId,
      },
      {
        // An already-aged hold is next reconsidered when it starts.
        allDay: false,
        calendarId,
        endsAt: new Date("2026-08-23T12:10:00.000Z"),
        provider: "google",
        remoteEtag: "hold-aged",
        remoteEventId: "hold-aged",
        startsAt: new Date("2026-08-23T12:05:00.000Z"),
        status: "tentative",
        timezone: "UTC",
        title: "Aged hold",
        updatedAt: new Date("2026-08-01T00:00:00.000Z"),
        userId,
      },
      {
        // A hold that already started adds no transition.
        allDay: false,
        calendarId,
        endsAt: new Date("2026-08-23T13:00:00.000Z"),
        provider: "google",
        remoteEtag: "hold-started",
        remoteEventId: "hold-started",
        startsAt: new Date("2026-08-23T11:30:00.000Z"),
        status: "tentative",
        timezone: "UTC",
        title: "Started hold",
        updatedAt: new Date("2026-08-23T11:00:00.000Z"),
        userId,
      },
    ]);
    const review = await service.createReview(userId, { scope: { type: "all_outstanding" } });
    expect(review.nextMaintenanceAt).toBe("2026-08-23T12:05:00.000Z");

    await database.db
      .update(calendarEvents)
      .set({ status: "confirmed", remoteEtag: "hold-aged-confirmed" })
      .where(eq(calendarEvents.remoteEventId, "hold-aged"));
    const later = await service.createReview(userId, { scope: { type: "all_outstanding" } });
    // The source freshness window (15 minutes after this evidence) is now earliest.
    expect(later.nextMaintenanceAt).toBe("2026-08-23T12:15:00.000Z");
  });
});
