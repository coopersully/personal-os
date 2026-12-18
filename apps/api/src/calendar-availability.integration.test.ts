import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { readCalendarAvailability } from "./calendar-availability.js";

const zone = "America/New_York";
const from = new Date("2026-03-08T13:00:00Z");
const to = new Date("2026-03-08T15:00:00Z");
const startsAt = new Date("2026-03-08T13:30:00Z");
const endsAt = new Date("2026-03-08T14:30:00Z");
const now = new Date("2026-03-08T12:00:00Z");

describe("Calendar availability", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture(provider: "icloud" | "local" | "google" = "local") {
    const userId = randomUUID();
    const accountId = randomUUID();
    const calendarId = randomUUID();
    const email = `${userId}@example.com`;
    const { db } = database;
    await db.insert(users).values({
      id: userId,
      displayName: "Calendar",
      email,
      passwordHash: "unused",
      planningTimezone: zone,
    });
    await db
      .insert(calendarAccounts)
      .values({ id: accountId, userId, provider, label: "Calendar", email, lastSyncedAt: now });
    const calendar = {
      id: calendarId,
      userId,
      accountId,
      provider,
      name: "confidential",
      timezone: zone,
      isSelected: false,
    };
    await db.insert(calendars).values(calendar);
    const event = {
      id: randomUUID(),
      userId,
      calendarId,
      provider,
      startsAt,
      endsAt,
      timezone: zone,
      title: "confidential",
      visibility: "private" as const,
    };
    return { calendar, event, request: { userId, from, to, now }, email };
  }

  it("counts hidden busy time once, preserves two separate gaps and excludes only the moving event and its mirrors", async () => {
    const { db } = database;
    const { calendar, event, request, email } = await fixture();
    const other = await fixture();
    await db.insert(calendarEvents).values([
      event,
      { ...other.event, startsAt: from, endsAt: to },
      { ...event, id: randomUUID(), startsAt: from, endsAt: to, status: "cancelled" },
      { ...event, id: randomUUID(), startsAt: from, endsAt: to, transparency: "free" },
      {
        ...event,
        id: randomUUID(),
        startsAt: from,
        endsAt: to,
        attendees: [
          { email: email.toUpperCase(), response: "declined", isOrganizer: false, name: null },
        ],
      },
    ]);
    const result = await readCalendarAvailability(db, request);
    expect(result).toMatchObject({
      zone,
      coverage: { complete: true, reasons: [] },
      conflicts: [{ from: startsAt, to: endsAt }],
      windows: [
        { from, to: startsAt },
        { from: endsAt, to },
      ],
    });
    expect(result.windows.some((gap) => gap.to.getTime() - gap.from.getTime() >= 45 * 60_000)).toBe(
      false,
    );
    expect(JSON.stringify(result)).not.toContain("confidential");
    expect(JSON.stringify(result)).not.toContain(calendar.id);
    const mirrorId = randomUUID();
    await db.insert(calendars).values({ ...calendar, id: mirrorId });
    await db.insert(calendarEvents).values({
      ...event,
      id: randomUUID(),
      calendarId: mirrorId,
      blockSourceEventId: event.id,
      blockMode: "busy",
    });
    const mirrored = await readCalendarAvailability(db, request);
    expect(mirrored.conflicts).toEqual(result.conflicts);
    await db
      .update(calendars)
      .set({ isSelected: true, lastSyncedAt: now })
      .where(eq(calendars.id, mirrorId));
    expect(await readCalendarAvailability(db, request)).toEqual(mirrored);
    const moved = await db.transaction((tx) =>
      readCalendarAvailability(tx, { ...request, excludeEventId: event.id }),
    );
    expect(moved.windows).toEqual([{ from, to }]);
    expect(moved.revision).not.toEqual(mirrored.revision);
  });

  it("preserves known busy time and withholds slots when a recurrence, sync or permission is unresolved", async () => {
    const { db } = database;
    const { calendar, event, request } = await fixture("icloud");
    await db
      .insert(calendarEvents)
      .values([event, { ...event, id: randomUUID(), recurrence: ["RRULE:FREQ=DAILY"] }]);
    const partial = await readCalendarAvailability(db, request);
    expect(partial).toMatchObject({
      conflicts: [{ from: startsAt, to: endsAt }],
      windows: [],
      coverage: { complete: false, reasons: ["recurrence_unresolved"] },
    });
    const stale = await readCalendarAvailability(db, {
      ...request,
      now: new Date(now.getTime() + 16 * 60_000),
    });
    expect(stale.coverage.reasons).toContain("stale");
    expect(stale.revision).not.toEqual(partial.revision);
    expect(stale.windows).toEqual([]);
    await db
      .update(calendarAccounts)
      .set({ calendarEnabled: false })
      .where(eq(calendarAccounts.id, calendar.accountId));
    const revoked = await readCalendarAvailability(db, request);
    expect(revoked.coverage.reasons).toContain("disconnected");
    expect(revoked.windows).toEqual([]);
    expect(revoked.conflicts).toEqual([]);
  });

  it("keeps wall time across the spring transition and respects excluded occurrences", async () => {
    const { db } = database;
    const { event, request } = await fixture();
    const rule = "RRULE:FREQ=DAILY;COUNT=2";
    await db.insert(calendarEvents).values({
      ...event,
      startsAt: new Date("2026-03-07T14:30:00Z"),
      endsAt: new Date("2026-03-07T15:30:00Z"),
      recurrence: [rule],
    });
    expect((await readCalendarAvailability(db, request)).conflicts).toEqual([
      { from: startsAt, to: endsAt },
    ]);
    await db
      .update(calendarEvents)
      .set({ recurrence: [rule, "EXDATE:20260308T133000Z"] })
      .where(eq(calendarEvents.id, event.id));
    expect((await readCalendarAvailability(db, request)).windows).toEqual([{ from, to }]);
  });
  it("keeps read-only subscriptions out of occupancy and separates all-day time off", async () => {
    const { db } = database;
    const { calendar, event, request } = await fixture("google");
    await db.update(calendars).set({ isWritable: false }).where(eq(calendars.id, calendar.id));
    await db.insert(calendarEvents).values(event);
    const onlyShared = await readCalendarAvailability(db, request);
    expect(onlyShared).toMatchObject({
      windows: [],
      conflicts: [],
      coverage: { complete: false, reasons: ["no_source"] },
    });
    const ownId = randomUUID();
    await db.insert(calendars).values({ ...calendar, id: ownId });
    expect((await readCalendarAvailability(db, request)).windows).toEqual([{ from, to }]);
    await db
      .insert(calendarEvents)
      .values({
        ...event,
        id: randomUUID(),
        calendarId: ownId,
        allDay: true,
        eventType: "out_of_office",
        startsAt: new Date("2026-03-08T00:00:00Z"),
        endsAt: new Date("2026-03-09T00:00:00Z"),
      });
    const holiday = await readCalendarAvailability(db, request);
    expect(holiday).toMatchObject({
      windows: [],
      conflicts: [{ from, to }],
      timedConflicts: [],
      coverage: { complete: true },
    });
  });
});
