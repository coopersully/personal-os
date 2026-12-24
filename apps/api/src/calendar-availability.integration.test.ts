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
    await db.insert(calendarEvents).values({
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

  it("counts a moved iCloud occurrence at its real time, and withholds an unreadable one", async () => {
    const { db } = database;
    const { event, request } = await fixture("icloud");
    const data = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:weekly",
      "DTSTART;TZID=America/New_York:20260301T090000",
      "DTEND;TZID=America/New_York:20260301T093000",
      "RRULE:FREQ=WEEKLY",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:weekly",
      "RECURRENCE-ID;TZID=America/New_York:20260308T090000",
      "DTSTART:20260308T150000Z",
      "DTEND:20260308T153000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    await db.insert(calendarEvents).values({
      ...event,
      startsAt: new Date("2026-03-01T14:00:00Z"),
      endsAt: new Date("2026-03-01T14:30:00Z"),
      recurrence: ["RRULE:FREQ=WEEKLY"],
      raw: { data },
    });
    const movedSlot = {
      ...request,
      from: new Date("2026-03-08T15:00:00Z"),
      to: new Date("2026-03-08T15:30:00Z"),
    };
    const blocked = await readCalendarAvailability(db, movedSlot);
    expect(blocked).toMatchObject({
      conflicts: [{ from: movedSlot.from, to: movedSlot.to }],
      windows: [],
      coverage: { complete: true, reasons: [] },
    });
    // The 09:00 slot it moved away from is open again.
    expect(await readCalendarAvailability(db, request)).toMatchObject({
      conflicts: [],
      windows: [{ from, to }],
    });
    await db.update(calendarEvents).set({ raw: null }).where(eq(calendarEvents.id, event.id));
    expect(await readCalendarAvailability(db, movedSlot)).toMatchObject({
      conflicts: [],
      windows: [],
      coverage: { complete: false, reasons: ["recurrence_unresolved"] },
    });
    const masterOnly = `${data.slice(0, data.lastIndexOf("BEGIN:VEVENT"))}END:VCALENDAR`;
    await db
      .update(calendarEvents)
      .set({ raw: { data: masterOnly } })
      .where(eq(calendarEvents.id, event.id));
    expect((await readCalendarAvailability(db, movedSlot)).coverage.complete).toBe(true);
  });

  it.each(["declined", "cancelled", "free"] as const)(
    "counts an accepted exception of a %s weekly master",
    async (kind) => {
      const { db } = database;
      const { event, request, email } = await fixture("icloud");
      const property =
        kind === "declined"
          ? `ATTENDEE;PARTSTAT=DECLINED:mailto:${email}`
          : kind === "cancelled"
            ? "STATUS:CANCELLED"
            : "TRANSP:TRANSPARENT";
      const master = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "BEGIN:VEVENT",
        "UID:weekly",
        "DTSTART:20260301T133000Z",
        "DTEND:20260301T143000Z",
        "RRULE:FREQ=WEEKLY",
        property,
        "END:VEVENT",
      ];
      const detached = [
        "BEGIN:VEVENT",
        "UID:weekly",
        "RECURRENCE-ID:20260308T133000Z",
        "DTSTART:20260308T133000Z",
        "DTEND:20260308T143000Z",
        "STATUS:CONFIRMED",
        "TRANSP:OPAQUE",
        `ATTENDEE;PARTSTAT=ACCEPTED:mailto:${email}`,
        "END:VEVENT",
      ];
      await db.insert(calendarEvents).values({
        ...event,
        timezone: "UTC",
        startsAt: new Date("2026-03-01T13:30:00Z"),
        endsAt: new Date("2026-03-01T14:30:00Z"),
        recurrence: ["RRULE:FREQ=WEEKLY"],
        attendees:
          kind === "declined"
            ? [{ email, name: null, response: "declined", isOrganizer: false }]
            : [],
        status: kind === "cancelled" ? "cancelled" : "confirmed",
        transparency: kind === "free" ? "free" : "busy",
        raw: { data: [...master, ...detached, "END:VCALENDAR"].join("\r\n") },
      });
      const partial = await readCalendarAvailability(db, request);
      expect(partial).toMatchObject({
        conflicts: [{ from: startsAt, to: endsAt }],
        coverage: { complete: true, reasons: [] },
      });
      await db
        .update(calendarEvents)
        .set({ raw: { data: [...master, "END:VCALENDAR"].join("\r\n") } })
        .where(eq(calendarEvents.id, event.id));
      const known = await readCalendarAvailability(db, request);
      expect(known).toMatchObject({
        conflicts: [],
        windows: [{ from, to }],
        coverage: { complete: true, reasons: [] },
      });
      expect(known.revision).not.toBe(partial.revision);
    },
  );

  it.each([
    {
      name: "a detached occurrence before its series master",
      extra: [
        "RECURRENCE-ID:20260301T133000Z",
        "END:VEVENT",
        "BEGIN:VEVENT",
        "UID:series",
        "DTSTART:20260222T133000Z",
        "DTEND:20260222T143000Z",
        "RRULE:FREQ=WEEKLY",
      ],
    },
    { name: "an RDATE-only series", extra: ["RDATE;VALUE=DATE-TIME:20260308T133000Z"] },
    { name: "a folded RDATE property", extra: ["RDA", " TE:20260308T133000Z"] },
  ])("counts $name when the projected rule list is empty", async ({ extra }) => {
    const { db } = database;
    const { event, request } = await fixture("icloud");
    const data = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:series",
      "DTSTART:20260301T153000Z",
      "DTEND:20260301T163000Z",
      ...extra,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    await db.insert(calendarEvents).values({
      ...event,
      startsAt: new Date("2026-03-01T15:30:00Z"),
      endsAt: new Date("2026-03-01T16:30:00Z"),
      recurrence: [],
      raw: { data },
    });
    expect(await readCalendarAvailability(db, request)).toMatchObject({
      conflicts: [{ from: startsAt, to: endsAt }],
      coverage: { complete: true, reasons: [] },
    });
  });

  it("ignores time-zone rules and mentions of recurrence inside event prose", async () => {
    const { db } = database;
    const { event, request } = await fixture("icloud");
    const data = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VTIMEZONE",
      "TZID:America/New_York",
      "BEGIN:DAYLIGHT",
      "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU",
      "END:DAYLIGHT",
      "END:VTIMEZONE",
      "BEGIN:VEVENT",
      "UID:single",
      "SUMMARY:Discuss RDATE: Monday",
      "DTSTART:20260308T133000Z",
      "DTEND:20260308T143000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    await db.insert(calendarEvents).values({ ...event, recurrence: [], raw: { data } });
    expect(await readCalendarAvailability(db, request)).toMatchObject({
      conflicts: [{ from: startsAt, to: endsAt }],
      coverage: { complete: true, reasons: [] },
    });
  });

  it("repairs a hidden legacy Google time-off DATE before interpreting it in Tokyo", async () => {
    const { db } = database;
    const { event, request } = await fixture("google");
    await db
      .update(users)
      .set({ planningTimezone: "Asia/Tokyo" })
      .where(eq(users.id, request.userId));
    const range = { from: new Date("2026-05-01T15:00:00Z"), to: new Date("2026-05-02T15:00:00Z") };
    await db.insert(calendarEvents).values({
      ...event,
      allDay: true,
      eventType: "out_of_office",
      timezone: "Asia/Tokyo",
      startsAt: range.from,
      endsAt: range.to,
      raw: {
        start: { date: "2026-05-02" },
        end: { date: "2026-05-03" },
        summary: "private raw title",
      },
    });
    const result = await readCalendarAvailability(db, { ...request, ...range });
    expect(result).toMatchObject({
      zone: "Asia/Tokyo",
      conflicts: [range],
      timedConflicts: [],
      windows: [],
      coverage: { complete: true },
    });
    expect(JSON.stringify(result)).not.toContain("private raw title");
    const before = { from: new Date("2026-05-01T14:00:00Z"), to: range.from };
    expect((await readCalendarAvailability(db, { ...request, ...before })).windows).toEqual([
      before,
    ]);
  });
});
