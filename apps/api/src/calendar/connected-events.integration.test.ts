import { resolve } from "node:path";
import {
  createGoogleConnector,
  createICloudConnector,
  type GoogleConnector,
  type NormalizedRemoteEvent,
  type RemoteCalendar,
  type RemoteEventChange,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { CreateEventInput } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createConnectorService } from "../connectors/service.js";
import type { Principal } from "../types.js";
import { createCalendarService } from "./service.js";

const credentials = {
  accessToken: "access",
  expiresAt: "2027-01-01T00:00:00.000Z",
  refreshToken: "refresh",
  scope: "https://www.googleapis.com/auth/calendar",
  tokenType: "Bearer",
};
const week = { from: "2026-08-02T00:00:00.000Z", to: "2026-08-09T00:00:00.000Z" };

const remoteCalendar = (id: string): RemoteCalendar => ({
  accessRole: "owner",
  color: null,
  id,
  name: id,
  primary: id === "home",
  selected: true,
  timezone: "UTC",
  writable: true,
});

function remoteEvent(
  id: string,
  values: Partial<NormalizedRemoteEvent> = {},
): NormalizedRemoteEvent {
  return {
    allDay: false,
    conferenceUrl: null,
    endsAt: new Date("2026-08-04T17:00:00.000Z"),
    etag: `${id}-1`,
    location: null,
    notes: null,
    raw: { id },
    recurrence: [],
    remoteEventId: id,
    startsAt: new Date("2026-08-04T16:00:00.000Z"),
    status: "confirmed",
    timezone: "UTC",
    title: id,
    ...values,
  };
}

/** The connector and calendar services on one database, with only Google itself replaced. */
describe.sequential("events on a connected calendar", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let connector: ReturnType<typeof createConnectorService>;
  let service: ReturnType<typeof createCalendarService>;
  let userId: string;
  let accountId: string;
  let localCalendarId: string;
  let clock = Date.parse("2026-08-01T12:00:00.000Z");
  /** What Google holds: its calendars, and the changes each one reports on the next sync. */
  let remoteCalendars: RemoteCalendar[] = [];
  let changes: Record<string, RemoteEventChange[]> = {};
  let created = 0;
  const syncCalendar = vi.fn<GoogleConnector["syncCalendar"]>(async (value, id) => ({
    credentials: value,
    value: {
      changes: changes[id] ?? [],
      nextSyncToken: `${id}-token`,
      reset: false,
    },
  }));
  const updateEvent = vi.fn<GoogleConnector["updateEvent"]>();
  const createEvent = vi.fn<GoogleConnector["createEvent"]>(async (value, _calendar, input) => {
    created += 1;
    return {
      credentials: value,
      value: remoteEvent(`created-${created}`, {
        endsAt: new Date(input.endsAt),
        startsAt: new Date(input.startsAt),
        title: input.title,
      }),
    };
  });
  const deleteEvent = vi.fn<GoogleConnector["deleteEvent"]>(async (value) => value);
  const context = (actorType: "agent" | "user" = "user") => ({
    principal: {
      actorId: userId,
      actorType,
      scopes: new Set(["calendar:read", "calendar:write"]),
      userId,
    } satisfies Principal,
    requestId: "connected-events-test",
  });
  const sync = async () => {
    clock += 10 * 60_000;
    await connector.syncAccount(userId, accountId);
  };
  const shown = async () => service.listEvents(userId, week);
  const calendarId = async (remoteCalendarId: string) => {
    const rows = await database.db.select().from(calendars);
    const row = rows.find((calendar) => calendar.remoteCalendarId === remoteCalendarId);
    if (!row) throw new Error(`${remoteCalendarId} is missing.`);
    return row.id;
  };
  const eventInput = (values: Partial<CreateEventInput>): CreateEventInput => ({
    calendarId: localCalendarId,
    endsAt: "2026-08-05T17:00:00.000Z",
    startsAt: "2026-08-05T16:00:00.000Z",
    timezone: "UTC",
    title: "Planning",
    ...values,
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Calendar",
        email: "connected-events@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("The user was not created.");
    userId = user.id;
    const [local] = await database.db
      .insert(calendarAccounts)
      .values({ label: "nohmi", provider: "local", userId })
      .returning();
    if (!local) throw new Error("The nohmi account was not created.");
    const [personal] = await database.db
      .insert(calendars)
      .values({
        accountId: local.id,
        isWritable: true,
        name: "Personal",
        provider: "local",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!personal) throw new Error("The nohmi calendar was not created.");
    localCalendarId = personal.id;
    connector = createConnectorService({
      db: database.db,
      encryptionKey: Buffer.alloc(32, 7).toString("base64"),
      google: {
        ...createGoogleConnector({
          clientId: "client",
          clientSecret: "secret",
          redirectUri: "https://api.example.com/callback",
        }),
        createEvent,
        deleteEvent,
        exchangeCode: async () => credentials,
        getProfile: async (value) => ({
          credentials: value,
          value: { email: "person@example.com", id: "google-person", name: null },
        }),
        listCalendars: async (value) => ({ credentials: value, value: remoteCalendars }),
        syncCalendar,
        updateEvent,
      },
      icloud: createICloudConnector(),
      now: () => new Date(clock),
    });
    service = createCalendarService({
      connectedEvents: connector.eventGateway,
      db: database.db,
      now: () => new Date(clock),
    });
    const url = await connector.startGoogleAuthorization(userId, {
      returnTo: "/settings?section=connections",
      services: ["calendar"],
    });
    ({ accountId } = await connector.completeGoogleAuthorization(
      userId,
      String(new URL(url).searchParams.get("state")),
      "code",
    ));
  }, 120_000);

  beforeEach(async () => {
    remoteCalendars = [remoteCalendar("home"), remoteCalendar("work")];
    changes = {};
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("shows a calendar's events again when the calendar comes back", async () => {
    remoteCalendars = [remoteCalendar("home"), remoteCalendar("trips")];
    changes = { trips: [{ event: remoteEvent("flight"), kind: "upsert" }] };
    await sync();
    expect((await shown()).map(({ title }) => title)).toEqual(["flight"]);

    remoteCalendars = [remoteCalendar("home")];
    await sync();
    expect(await shown()).toEqual([]);

    remoteCalendars = [remoteCalendar("home"), remoteCalendar("trips")];
    syncCalendar.mockClear();
    await sync();
    expect(syncCalendar).toHaveBeenCalledWith(expect.anything(), "trips", null, expect.anything());
    expect(syncCalendar).toHaveBeenCalledWith(
      expect.anything(),
      "home",
      "home-token",
      expect.anything(),
    );
    expect((await shown()).map(({ title }) => title)).toEqual(["flight"]);

    changes = { trips: [{ kind: "delete", remoteEventId: "flight" }] };
    await sync();
  });

  it("leaves a block the person removed out of a restored event", async () => {
    await sync();
    const event = await service.createEvent(eventInput({}), context());
    const home = await calendarId("home");
    const work = await calendarId("work");
    const first = await service.createEventBlock(
      event.id,
      { calendarId: home, mode: "busy" },
      context(),
    );
    await service.createEventBlock(event.id, { calendarId: work, mode: "busy" }, context());
    const removed = first.blocks.find((block) => block.calendarId === home);
    if (!removed) throw new Error("The home block is missing.");
    clock += 1_000;
    await service.deleteEventBlock(event.id, removed.eventId, context());

    clock += 1_000;
    const deleted = await service.deleteEvent(event.id, context());
    clock += 1_000;
    createEvent.mockClear();
    const restored = await service.restoreEvent(event.id, context("agent"), {
      expectedBlockUpdatedAtById: deleted.blockUpdatedAtById,
      expectedUpdatedAt: deleted.updatedAt,
    });

    expect(restored.blocks.map((block) => block.calendarId)).toEqual([work]);
    expect(createEvent).toHaveBeenCalledOnce();
    clock += 1_000;
    await service.deleteEvent(event.id, context());
  });

  it("keeps an all-day event all-day when a caller gives only its new dates", async () => {
    const allDay = {
      allDay: true,
      endsAt: new Date("2026-08-05T00:00:00.000Z"),
      startsAt: new Date("2026-08-04T00:00:00.000Z"),
    };
    changes = { home: [{ event: remoteEvent("holiday", allDay), kind: "upsert" }] };
    await sync();
    const [event] = await shown();
    if (!event) throw new Error("The holiday is missing.");
    updateEvent.mockImplementation(async (value) => ({
      credentials: value,
      value: remoteEvent("holiday", { ...allDay, etag: "holiday-2" }),
    }));

    await service.updateEvent(
      event.id,
      { endsAt: "2026-08-07T00:00:00.000Z", startsAt: "2026-08-06T00:00:00.000Z" },
      context(),
    );
    expect(updateEvent.mock.lastCall?.[4]).toEqual({
      allDay: true,
      endsAt: "2026-08-07T00:00:00.000Z",
      startsAt: "2026-08-06T00:00:00.000Z",
      timezone: "UTC",
    });

    clock += 1_000;
    await service.updateEvent(event.id, { allDay: false }, context());
    expect(updateEvent.mock.lastCall?.[4]).toEqual({
      allDay: false,
      endsAt: "2026-08-05T00:00:00.000Z",
      startsAt: "2026-08-04T00:00:00.000Z",
      timezone: "UTC",
    });

    clock += 1_000;
    await service.updateEvent(event.id, { title: "Day off" }, context());
    expect(updateEvent.mock.lastCall?.[4]).toEqual({ title: "Day off" });
    changes = { home: [{ kind: "delete", remoteEventId: "holiday" }] };
    await sync();
  });

  it("keeps an event's notes when a caller changes only its meeting link", async () => {
    const oldLink = "https://zoom.us/j/1";
    changes = {
      home: [
        {
          event: remoteEvent("call", {
            conferenceUrl: oldLink,
            notes: `Bring the plan.\n\n${oldLink}`,
          }),
          kind: "upsert",
        },
      ],
    };
    await sync();
    const [event] = await shown();
    if (!event) throw new Error("The call is missing.");
    updateEvent.mockImplementation(async (value) => ({
      credentials: value,
      value: remoteEvent("call", {
        conferenceUrl: oldLink,
        etag: `call-${clock}`,
        notes: `Bring the plan.\n\n${oldLink}`,
      }),
    }));

    await service.updateEvent(event.id, { conferenceUrl: "https://zoom.us/j/2" }, context());
    expect(updateEvent.mock.lastCall?.[4]).toEqual({
      conferenceUrl: "https://zoom.us/j/2",
      notes: "Bring the plan.\n\nhttps://zoom.us/j/2",
    });

    clock += 1_000;
    await service.updateEvent(event.id, { conferenceUrl: null }, context());
    expect(updateEvent.mock.lastCall?.[4]).toEqual({
      conferenceUrl: null,
      notes: "Bring the plan.",
    });
    changes = { home: [{ kind: "delete", remoteEventId: "call" }] };
    await sync();
  });

  it("lets a person delete a busy block whose event is gone", async () => {
    changes = { home: [{ event: remoteEvent("dentist"), kind: "upsert" }] };
    await sync();
    const [event] = await shown();
    if (!event) throw new Error("The dentist visit is missing.");
    const blocked = await service.createEventBlock(
      event.id,
      { calendarId: await calendarId("work"), mode: "busy" },
      context(),
    );
    const blockId = String(blocked.blocks[0]?.eventId);
    await expect(service.deleteEvent(blockId, context())).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await service.getEvent(blockId, userId)).toMatchObject({ blockSourceEventId: event.id });

    changes = { home: [{ kind: "delete", remoteEventId: "dentist" }] };
    await sync();

    const alone = { blockMode: null, blockSourceEventId: null, id: blockId, title: "Busy" };
    expect(await shown()).toMatchObject([alone]);
    expect(await service.getEvent(blockId, userId)).toMatchObject(alone);
    await service.deleteEvent(blockId, context());
    expect(deleteEvent).toHaveBeenCalledOnce();
    expect(await shown()).toEqual([]);
  });

  it("saves the repeat rule of a new nohmi event", async () => {
    const event = await service.createEvent(
      eventInput({ recurrence: ["RRULE:FREQ=WEEKLY"] }),
      context(),
    );
    expect(event.recurrence).toEqual(["RRULE:FREQ=WEEKLY"]);
    await service.deleteEvent(event.id, context());
  });

  it("searches for a percent sign as it was typed", async () => {
    const sale = await service.createEvent(eventInput({ title: "50% off" }), context());
    const review = await service.createEvent(eventInput({ title: "Review" }), context());
    const found = await service.listEvents(userId, { ...week, query: "%" });
    expect(found.map(({ id }) => id)).toEqual([sale.id]);
    await service.deleteEvent(sale.id, context());
    await service.deleteEvent(review.id, context());
  });

  it("gives an all-day event that stops being all-day its own days, not the evening before", async () => {
    const allDay = {
      allDay: true,
      endsAt: new Date("2026-08-05T00:00:00.000Z"),
      startsAt: new Date("2026-08-04T00:00:00.000Z"),
      timezone: "America/New_York",
    };
    changes = { home: [{ event: remoteEvent("offsite", allDay), kind: "upsert" }] };
    await sync();
    const [event] = await shown();
    if (!event) throw new Error("The offsite is missing.");
    updateEvent.mockImplementation(async (value) => ({
      credentials: value,
      value: remoteEvent("offsite", { ...allDay, etag: "offsite-2" }),
    }));

    clock += 1_000;
    await service.updateEvent(event.id, { allDay: false }, context());
    expect(updateEvent.mock.lastCall?.[4]).toEqual({
      allDay: false,
      endsAt: "2026-08-05T04:00:00.000Z",
      startsAt: "2026-08-04T04:00:00.000Z",
      timezone: "America/New_York",
    });
    changes = { home: [{ kind: "delete", remoteEventId: "offsite" }] };
    await sync();
  });
});
