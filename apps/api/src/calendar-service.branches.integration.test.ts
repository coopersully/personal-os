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
import { createCalendarService } from "./calendar-service.js";
import type { ConnectedEventGateway } from "./connector-service.js";
import type { Principal } from "./types.js";

const timestamp = new Date("2026-07-28T15:00:00.000Z");
const missingId = "99999999-9999-4999-8999-999999999999";

describe.sequential("Calendar service validation and local edits", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let service: ReturnType<typeof createCalendarService>;
  let userId: string;
  let localCalendarId: string;
  let readOnlyCalendarId: string;
  let remoteCalendarId: string;
  const gateway = {
    create: vi.fn<ConnectedEventGateway["create"]>(),
    delete: vi.fn<ConnectedEventGateway["delete"]>(),
    update: vi.fn<ConnectedEventGateway["update"]>(),
  };
  const context = () => ({
    principal: {
      actorId: userId,
      actorType: "user",
      scopes: new Set(["calendar:read", "calendar:write"]),
      userId,
    } satisfies Principal,
    requestId: "calendar-branches-test",
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Calendar",
        email: "calendar-branches@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("User fixture was not created.");
    userId = user.id;
    const [localAccount] = await database.db
      .insert(calendarAccounts)
      .values({ label: "Local", provider: "local", userId })
      .returning();
    const [remoteAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Google",
        provider: "google",
        providerAccountId: "google-calendar-branches",
        syncStatus: "idle",
        userId,
      })
      .returning();
    if (!localAccount || !remoteAccount) throw new Error("Account fixtures were not created.");
    const inserted = await database.db
      .insert(calendars)
      .values([
        {
          accountId: localAccount.id,
          isPrimary: true,
          isWritable: true,
          name: "Personal",
          provider: "local",
          timezone: "UTC",
          userId,
        },
        {
          accountId: remoteAccount.id,
          isWritable: false,
          name: "Holidays",
          provider: "google",
          remoteCalendarId: "holidays",
          timezone: "UTC",
          userId,
        },
        {
          accountId: remoteAccount.id,
          isWritable: true,
          name: "Work",
          provider: "google",
          remoteCalendarId: "work",
          timezone: "UTC",
          userId,
        },
      ])
      .returning();
    const [local, readOnly, remote] = inserted;
    if (!local || !readOnly || !remote) throw new Error("Calendar fixtures were not created.");
    localCalendarId = local.id;
    readOnlyCalendarId = readOnly.id;
    remoteCalendarId = remote.id;
    service = createCalendarService({
      connectedEvents: gateway,
      db: database.db,
      now: () => timestamp,
    });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  const validate = (
    sourceIds: string[],
    status: "active" | "draft",
    preferences: Record<string, boolean | number | string | string[] | null> = {},
  ) => service.validateProfileSources(database.db, userId, sourceIds, status, preferences);

  it("rejects malformed, foreign and unwritable Calendar profile sources", async () => {
    await expect(validate([localCalendarId, localCalendarId], "draft")).rejects.toMatchObject({
      code: "invalid_request",
      message: "Calendar source contexts must be unique.",
    });
    await expect(validate(["not-an-id"], "draft")).rejects.toMatchObject({
      message: "Calendar source contexts must use canonical Calendar IDs.",
    });
    await expect(validate([], "draft", { defaultCalendarId: "not-an-id" })).rejects.toMatchObject({
      message: "The default Calendar destination must use a canonical Calendar ID.",
    });
    await expect(validate([missingId], "draft")).rejects.toMatchObject({
      message: "Calendar source contexts must reference calendars owned by this user.",
      details: { sourceId: missingId },
    });
    await expect(validate([], "draft", { defaultCalendarId: missingId })).rejects.toMatchObject({
      message: "The default Calendar destination must belong to this user.",
    });
    await expect(
      validate([readOnlyCalendarId], "draft", { defaultCalendarId: readOnlyCalendarId }),
    ).rejects.toMatchObject({ message: "The default Calendar destination must be writable." });
  });

  it("accepts a draft profile with owned sources and a writable default", async () => {
    await expect(
      validate([localCalendarId], "draft", { defaultCalendarId: localCalendarId }),
    ).resolves.toBeUndefined();
    await expect(validate([], "draft", { defaultCalendarId: null })).resolves.toBeUndefined();
  });

  it("reports a commitment preview for an absent Calendar profile as not found", async () => {
    await expect(
      service.previewCommitment(userId, {
        candidate: {
          allDay: false,
          buffer: { afterMinutes: 0, beforeMinutes: 0 },
          calendarId: localCalendarId,
          endsAt: "2026-08-02T17:00:00.000Z",
          evidence: {
            kind: "booking",
            source: {
              accountId: missingId,
              provider: "google",
              remoteId: "booking",
              revision: "1",
              sourceType: "mail_thread",
            },
            summary: "Booked.",
          },
          flexibility: "hard",
          location: null,
          notes: null,
          startsAt: "2026-08-02T16:00:00.000Z",
          timezone: "UTC",
          title: "Reservation",
          visibility: "private",
        },
        expectedProfileVersion: 1,
        profileId: missingId,
        requestedPolicy: "preview",
      } as Parameters<typeof service.previewCommitment>[1]),
    ).rejects.toMatchObject({
      code: "not_found",
      message: "The Calendar profile was not found.",
    });
  });

  it("saves attendee defaults and event semantics on a local event", async () => {
    const created = await service.createEvent(
      {
        allDay: false,
        calendarId: localCalendarId,
        endsAt: "2026-08-04T17:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-08-04T16:00:00.000Z",
        timezone: "UTC",
        title: "Planning",
      },
      context(),
    );
    const updated = await service.updateEvent(
      created.id,
      {
        attendees: [
          { email: "guest@example.com" } as never,
          {
            email: "host@example.com",
            isOrganizer: true,
            name: "Host",
            response: "accepted",
          },
        ],
        eventType: "focus",
        reminders: [{ minutes: 10 }],
        transparency: "free",
        visibility: "private",
      },
      context(),
    );
    expect(updated.attendees).toEqual([
      { email: "guest@example.com", isOrganizer: false, name: null, response: "needs_action" },
      { email: "host@example.com", isOrganizer: true, name: "Host", response: "accepted" },
    ]);
    expect(updated).toMatchObject({
      eventType: "focus",
      reminders: [{ minutes: 10 }],
      transparency: "free",
      visibility: "private",
    });
  });

  it("refuses a confirmed review decision for an event with attendees", async () => {
    const created = await service.createEvent(
      {
        allDay: false,
        attendees: [{ email: "guest@example.com" } as never],
        calendarId: localCalendarId,
        endsAt: "2026-08-05T17:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-08-05T16:00:00.000Z",
        timezone: "UTC",
        title: "Shared plan",
      },
      context(),
    );
    const confirm = vi.fn(async () => undefined);
    await expect(
      service.updateEvent(created.id, { title: "Moved" }, context(), confirm),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "Open this event in Calendar to review it.",
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("joins a title match and a shared-UID copy once a later copy links them", async () => {
    const accounts = await database.db
      .insert(calendarAccounts)
      .values(
        ["mirror", "bridge"].map((name) => ({
          label: name,
          provider: "google" as const,
          providerAccountId: `${name}-account`,
          userId,
        })),
      )
      .returning();
    const created = await database.db
      .insert(calendars)
      .values(
        accounts.map((account) => ({
          accountId: account.id,
          isWritable: true,
          name: account.label,
          provider: "google" as const,
          remoteCalendarId: `${account.label}-calendar`,
          timezone: "UTC",
          userId,
        })),
      )
      .returning();
    const mirror = created.find((row) => row.name === "mirror");
    const bridge = created.find((row) => row.name === "bridge");
    if (!mirror || !bridge) throw new Error("Calendar fixtures were not created.");
    const occurrence = {
      endsAt: new Date("2026-08-10T17:00:00.000Z"),
      provider: "google" as const,
      startsAt: new Date("2026-08-10T16:00:00.000Z"),
      timezone: "UTC",
      userId,
    };
    // Rows are read oldest first. The title copy and the UID copy start apart,
    // and only the last copy, which shares both, shows they are one event.
    await database.db.insert(calendarEvents).values([
      {
        ...occurrence,
        calendarId: remoteCalendarId,
        createdAt: new Date("2026-07-01T00:00:00.000Z"),
        remoteEventId: "title-copy",
        title: "Board review",
      },
      {
        ...occurrence,
        calendarId: bridge.id,
        createdAt: new Date("2026-07-02T00:00:00.000Z"),
        raw: { iCalUID: "board-review@example.com" },
        remoteEventId: "uid-copy",
        title: "Quarterly board meeting",
      },
      {
        ...occurrence,
        calendarId: mirror.id,
        createdAt: new Date("2026-07-03T00:00:00.000Z"),
        raw: { iCalUID: "board-review@example.com" },
        remoteEventId: "linking-copy",
        title: "Board review",
      },
    ]);

    const visible = await service.listEvents(userId, {
      from: "2026-08-10T00:00:00.000Z",
      to: "2026-08-11T00:00:00.000Z",
    });

    expect(visible).toHaveLength(1);
    expect(visible[0]?.sourceCalendarIds?.sort()).toEqual(
      [remoteCalendarId, bridge.id, mirror.id].sort(),
    );
  });

  it("records a provider event without a remote id as having no remote source id", async () => {
    const [event] = await database.db
      .insert(calendarEvents)
      .values({
        allDay: false,
        calendarId: remoteCalendarId,
        endsAt: new Date("2026-08-06T17:00:00.000Z"),
        provider: "google",
        remoteEventId: null,
        startsAt: new Date("2026-08-06T16:00:00.000Z"),
        timezone: "UTC",
        title: "Unsynced provider event",
        userId,
      })
      .returning();
    if (!event) throw new Error("Event fixture was not created.");
    const item = await service.upsertAttentionItem(
      event.id,
      {
        expiresAt: null,
        importance: "normal",
        kind: "upcoming",
        occursAt: null,
        summary: "Soon.",
        title: "Upcoming",
      },
      context(),
    );
    expect(item.source).toMatchObject({ provider: "google", remoteId: null });
  });
});
