import { resolve } from "node:path";
import {
  attentionItems,
  auditEvents,
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  domainProfiles,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import {
  type CalendarProviderFailureObservation,
  createCalendarService,
} from "./calendar-service.js";
import type { ConnectedEventGateway } from "./connector-service.js";
import type { Principal } from "./types.js";

const timestamp = new Date("2026-07-28T15:00:00.000Z");

describe.sequential("Calendar commitment proposals", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let localCalendarId: string;
  let profileId: string;
  let remoteAccountId: string;
  let remoteCalendarId: string;
  let secondRemoteCalendarId: string;
  let service: ReturnType<typeof createCalendarService>;
  let userId: string;
  const providerFailureObservations: CalendarProviderFailureObservation[] = [];
  const gateway = {
    create: vi.fn<ConnectedEventGateway["create"]>(async () => ({
      allDay: false,
      conferenceUrl: null,
      endsAt: new Date("2026-08-01T17:00:00.000Z"),
      etag: "remote-etag-new",
      location: null,
      notes: null,
      raw: { id: "remote-duplicate" },
      recurrence: [],
      remoteEventId: "remote-duplicate",
      startsAt: new Date("2026-08-01T16:00:00.000Z"),
      status: "confirmed" as const,
      timezone: "UTC",
      title: "Provider reservation",
    })),
    delete: vi.fn<ConnectedEventGateway["delete"]>(async () => undefined),
    update: vi.fn<ConnectedEventGateway["update"]>(async () => ({
      allDay: false,
      conferenceUrl: null,
      endsAt: new Date("2026-08-01T17:00:00.000Z"),
      etag: "remote-etag-updated",
      location: null,
      notes: null,
      raw: { id: "remote-updated" },
      recurrence: [],
      remoteEventId: "remote-updated",
      startsAt: new Date("2026-08-01T16:00:00.000Z"),
      status: "confirmed" as const,
      timezone: "UTC",
      title: "Updated provider event",
    })),
  };
  const context = () => ({
    principal: {
      actorId: userId,
      actorType: "user",
      scopes: new Set(["calendar:read", "calendar:write"]),
      userId,
    } satisfies Principal,
    requestId: "calendar-proposal-test",
  });
  const agentContext = () => ({
    principal: {
      actorId: userId,
      actorType: "agent" as const,
      scopes: new Set(["calendar:read", "calendar:write"]),
      userId,
    } satisfies Principal,
    requestId: "calendar-agent-revision-test",
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Calendar",
        email: "calendar-proposal@example.com",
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
        lastSyncedAt: timestamp,
        provider: "google",
        providerAccountId: "google-calendar-proposal",
        syncStatus: "idle",
        userId,
      })
      .returning();
    if (!localAccount || !remoteAccount) throw new Error("Account fixtures were not created.");
    remoteAccountId = remoteAccount.id;
    const [localCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: localAccount.id,
        isPrimary: true,
        isWritable: true,
        name: "Personal",
        provider: "local",
        timezone: "UTC",
        userId,
      })
      .returning();
    const [remoteCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: remoteAccount.id,
        isWritable: true,
        lastSyncedAt: timestamp,
        name: "Connected",
        provider: "google",
        remoteCalendarId: "remote-calendar",
        timezone: "UTC",
        userId,
      })
      .returning();
    const [secondRemoteCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: remoteAccount.id,
        isWritable: true,
        lastSyncedAt: timestamp,
        name: "Connected team",
        provider: "google",
        remoteCalendarId: "remote-calendar-2",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!localCalendar || !remoteCalendar || !secondRemoteCalendar)
      throw new Error("Calendar fixtures were not created.");
    localCalendarId = localCalendar.id;
    remoteCalendarId = remoteCalendar.id;
    secondRemoteCalendarId = secondRemoteCalendar.id;
    const [profile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "calendar",
        instructions: ["Never move hard events automatically."],
        objective: "Keep confirmed commitments accurate.",
        preferences: {
          afterBufferMinutes: 15,
          automaticEventCreation: true,
          automaticEventEvidence: ["ticket", "booking", "registration"],
          beforeBufferMinutes: 15,
          busyBlockPrivacy: "busy",
          defaultCalendarId: localCalendar.id,
          defaultTimezone: "UTC",
        },
        sourceContexts: [
          {
            notes: null,
            purpose: "Personal commitments",
            sourceId: localCalendar.id,
            sourceLabel: "Personal",
          },
        ],
        status: "active",
        summary: "Personal is the default.",
        userId,
      })
      .returning();
    if (!profile) throw new Error("Profile fixture was not created.");
    profileId = profile.id;
    await database.db.insert(calendarEvents).values({
      allDay: false,
      calendarId: remoteCalendar.id,
      endsAt: new Date("2026-08-01T17:00:00.000Z"),
      provider: "google",
      remoteEtag: "remote-etag-existing",
      remoteEventId: "remote-duplicate",
      startsAt: new Date("2026-08-01T16:00:00.000Z"),
      timezone: "UTC",
      title: "Existing provider event",
      userId,
    });
    await database.db.insert(calendarEvents).values([
      {
        allDay: false,
        calendarId: remoteCalendar.id,
        endsAt: new Date("2026-08-03T17:00:00.000Z"),
        provider: "google",
        remoteEventId: "focus-1",
        startsAt: new Date("2026-08-03T16:00:00.000Z"),
        timezone: "UTC",
        title: "Independent focus",
        userId,
      },
      {
        allDay: false,
        calendarId: secondRemoteCalendar.id,
        endsAt: new Date("2026-08-03T17:00:00.000Z"),
        provider: "google",
        remoteEventId: "focus-2",
        startsAt: new Date("2026-08-03T16:00:00.000Z"),
        timezone: "UTC",
        title: "Independent focus",
        userId,
      },
    ]);
    service = createCalendarService({
      connectedEvents: gateway,
      db: database.db,
      now: () => timestamp,
      observeProviderFailure: (entry) => providerFailureObservations.push(entry),
    });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  function candidate(calendarId = localCalendarId) {
    return {
      allDay: false,
      buffer: { afterMinutes: 15, beforeMinutes: 15 },
      calendarId,
      endsAt: "2026-08-02T17:00:00.000Z",
      evidence: {
        kind: "booking" as const,
        source: {
          accountId: "22222222-2222-4222-8222-222222222222",
          provider: "google" as const,
          remoteId: "invented-booking",
          revision: "invented-revision",
          sourceType: "mail_thread" as const,
        },
        summary: "Caller says this is confirmed.",
      },
      flexibility: "hard" as const,
      location: null,
      notes: null,
      startsAt: "2026-08-02T16:00:00.000Z",
      timezone: "UTC",
      title: "Reservation",
      visibility: "private" as const,
    };
  }

  async function createCompoundFixture(label: string, deleted = false) {
    const [source] = await database.db
      .insert(calendarEvents)
      .values({
        allDay: false,
        calendarId: localCalendarId,
        deletedAt: deleted ? timestamp : null,
        endsAt: new Date("2026-08-04T17:00:00.000Z"),
        provider: "local",
        startsAt: new Date("2026-08-04T16:00:00.000Z"),
        timezone: "UTC",
        title: `${label} source`,
        userId,
      })
      .returning();
    if (!source) throw new Error("Compound source fixture was not created.");
    const blocks = await database.db
      .insert(calendarEvents)
      .values([
        {
          allDay: false,
          blockMode: "busy",
          blockSourceEventId: source.id,
          calendarId: remoteCalendarId,
          createdAt: new Date(timestamp.getTime() + 1_000),
          deletedAt: deleted ? timestamp : null,
          endsAt: source.endsAt,
          provider: "google",
          remoteEventId: `${label}-block-1`,
          startsAt: source.startsAt,
          timezone: "UTC",
          title: "Busy",
          userId,
        },
        {
          allDay: false,
          blockMode: "busy",
          blockSourceEventId: source.id,
          calendarId: secondRemoteCalendarId,
          createdAt: new Date(timestamp.getTime() + 2_000),
          deletedAt: deleted ? timestamp : null,
          endsAt: source.endsAt,
          provider: "google",
          remoteEventId: `${label}-block-2`,
          startsAt: source.startsAt,
          timezone: "UTC",
          title: "Busy",
          userId,
        },
      ])
      .returning();
    return { blocks, source };
  }

  it("reads legacy Google all-day dates correctly without changing source identity", async () => {
    const [row] = await database.db
      .insert(calendarEvents)
      .values({
        userId,
        calendarId: remoteCalendarId,
        provider: "google",
        remoteEventId: "legacy-holiday",
        title: "Holiday",
        allDay: true,
        timezone: "America/New_York",
        startsAt: new Date("2026-10-12T04:00:00Z"),
        endsAt: new Date("2026-10-13T04:00:00Z"),
        raw: { start: { date: "2026-10-12" }, end: { date: "2026-10-13" } },
      })
      .returning();
    if (!row) throw new Error("Missing calendar fixture");
    const query = { from: "2026-10-10T04:00:00Z", to: "2026-10-15T04:00:00Z" };
    const events = await service.listEvents(userId, query);
    const first = events.find((event) => event.id === row.id);
    expect(first).toMatchObject({
      startsAt: "2026-10-12T00:00:00.000Z",
      endsAt: "2026-10-13T00:00:00.000Z",
      remoteEventId: "legacy-holiday",
    });
    expect((await service.listEvents(userId, query)).find((event) => event.id === row.id)).toEqual(
      first,
    );
    expect(
      (
        await service.listEvents(userId, {
          from: "2026-10-12T01:00:00Z",
          to: "2026-10-12T03:00:00Z",
        })
      ).some((event) => event.id === row.id),
    ).toBe(true);
    expect(
      (
        await service.listEvents(userId, {
          from: "2026-10-13T00:00:00Z",
          to: "2026-10-13T04:00:00Z",
        })
      ).some((event) => event.id === row.id),
    ).toBe(false);
  });

  it("blocks a legacy Google all-day event once and recognizes the block on retry", async () => {
    const [row] = await database.db
      .insert(calendarEvents)
      .values({
        userId,
        calendarId: remoteCalendarId,
        provider: "google",
        remoteEventId: "legacy-block-holiday",
        title: "Holiday",
        allDay: true,
        timezone: "America/New_York",
        startsAt: new Date("2026-11-12T05:00:00Z"),
        endsAt: new Date("2026-11-13T05:00:00Z"),
        raw: { start: { date: "2026-11-12" }, end: { date: "2026-11-13" } },
      })
      .returning();
    if (!row) throw new Error("Missing calendar fixture");
    const first = await service.createEventBlock(
      row.id,
      { calendarId: localCalendarId, mode: "busy" },
      context(),
    );
    expect(first.blocks).toEqual([
      expect.objectContaining({ calendarId: localCalendarId, sourceEventId: row.id }),
    ]);
    const retry = await service.createEventBlock(
      row.id,
      { calendarId: localCalendarId, mode: "busy" },
      context(),
    );
    expect(retry.blocks).toEqual(first.blocks);
  });

  it("lists a repeating event at each time it happens, and once as its series", async () => {
    const values = {
      userId,
      recurrence: ["RRULE:FREQ=DAILY"],
      timezone: "UTC",
      startsAt: new Date("2026-10-01T12:00Z"),
      endsAt: new Date("2026-10-01T13:00Z"),
    };
    const [lunch, blocked, old] = await database.db
      .insert(calendarEvents)
      .values([
        { ...values, calendarId: localCalendarId, provider: "local", title: "Lunch" },
        // A series nohmi can't work out is not guessed at.
        {
          ...values,
          calendarId: localCalendarId,
          provider: "local",
          title: "Odd",
          recurrence: ["RRULE:FREQ=DAILY", "RDATE:20261012T150000Z"],
        },
        // Google is synced as one record for each time already, so its series is not one of them.
        {
          ...values,
          calendarId: remoteCalendarId,
          provider: "google",
          remoteEventId: "old-series",
          title: "Series",
        },
      ])
      .returning();
    const range = { from: "2026-10-12T00:00:00.000Z", to: "2026-10-14T00:00:00.000Z" };
    const ids = [lunch?.id, blocked?.id, old?.id];
    const listed = (await service.listEvents(userId, range)).filter(({ id }) => ids.includes(id));
    expect(listed.map(({ id, startsAt, endsAt }) => [id, startsAt, endsAt])).toEqual([
      [lunch?.id, "2026-10-12T12:00:00.000Z", "2026-10-12T13:00:00.000Z"],
      [lunch?.id, "2026-10-13T12:00:00.000Z", "2026-10-13T13:00:00.000Z"],
    ]);
    const series = await service.listEvents(userId, range, { asSeries: true });
    expect(series.filter(({ id }) => ids.includes(id)).map(({ startsAt }) => startsAt)).toEqual([
      "2026-10-01T12:00:00.000Z",
      "2026-10-01T12:00:00.000Z",
      "2026-10-01T12:00:00.000Z",
    ]);
  });

  it("folds a copy into the occurrence it copies, and loses no other occurrence", async () => {
    const notes = "Event blocked with Notion Calendar https://example.com";
    const day = (date: string, clock: string) => new Date(`2026-09-${date}T${clock}Z`);
    const values = { userId, timezone: "UTC" };
    const rows = await database.db
      .insert(calendarEvents)
      .values([
        {
          ...values,
          calendarId: localCalendarId,
          provider: "local",
          title: "Standup",
          recurrence: ["RRULE:FREQ=DAILY;COUNT=3"],
          startsAt: day("01", "09:00"),
          endsAt: day("01", "09:30"),
        },
        // The copy of one later standup.
        {
          ...values,
          calendarId: remoteCalendarId,
          provider: "google",
          remoteEventId: "standup-copy",
          title: "Busy",
          notes,
          startsAt: day("02", "09:00"),
          endsAt: day("02", "09:30"),
        },
        {
          ...values,
          calendarId: remoteCalendarId,
          provider: "google",
          remoteEventId: "dentist-original",
          title: "Dentist",
          startsAt: day("01", "15:00"),
          endsAt: day("01", "16:00"),
        },
        // A repeating copy that begins with an event that happens once.
        {
          ...values,
          calendarId: localCalendarId,
          provider: "local",
          title: "Busy",
          notes,
          recurrence: ["RRULE:FREQ=DAILY;COUNT=2"],
          startsAt: day("01", "15:00"),
          endsAt: day("01", "16:00"),
        },
      ])
      .returning();
    const [standup, standupCopy, dentist, repeatingCopy] = rows.map(({ id }) => id);
    const range = { from: "2026-09-01T00:00:00.000Z", to: "2026-09-05T00:00:00.000Z" };
    const listed = await service.listEvents(userId, range);
    expect(listed.map(({ id, startsAt }) => [id, startsAt.slice(8, 16)])).toEqual([
      [standup, "01T09:00"],
      [dentist, "01T15:00"],
      [standup, "02T09:00"],
      [repeatingCopy, "02T15:00"],
      [standup, "03T09:00"],
    ]);
    expect(listed.map(({ sourceCalendarIds }) => sourceCalendarIds?.length)).toEqual([
      1, 2, 2, 1, 1,
    ]);
    const copies = await service.listEventCopies(userId, range);
    expect(copies.map((group) => [group.eventId, group.copies.map(({ id }) => id)])).toEqual(
      expect.arrayContaining([
        [standup, [standupCopy]],
        [dentist, [repeatingCopy]],
      ]),
    );
    expect(copies).toHaveLength(2);
  });

  it("keeps caller-supplied strong evidence preview-only and exposes source state", async () => {
    const proposal = await service.previewCommitment(userId, {
      candidate: candidate(),
      expectedProfileVersion: 1,
      profileId,
      requestedPolicy: "approved_rule",
    });
    expect(proposal).toMatchObject({
      authority: "caller_supplied_unverified",
      destination: {
        id: localCalendarId,
        source: { accountLabel: "Local", remoteCalendarId: null, syncStatus: "idle" },
      },
      possibleDuplicateEventId: null,
      policy: {
        canApply: false,
        effectivePolicy: "preview",
        requestedPolicy: "approved_rule",
        requiresInteractiveApproval: true,
      },
      providerEffect: "local_write",
    });
    expect(proposal.policy.reasons).toContainEqual(expect.stringContaining("not authority"));
    expect(proposal.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    await expect(service.list(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: remoteCalendarId,
          source: expect.objectContaining({
            accountLabel: "Google",
            remoteCalendarId: "remote-calendar",
            syncStatus: "idle",
          }),
        }),
      ]),
    );
    await expect(
      service.listEvents(userId, {
        from: "2026-08-01T00:00:00.000Z",
        to: "2026-08-02T00:00:00.000Z",
      }),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: expect.objectContaining({
            accountId: remoteAccountId,
            remoteId: "remote-duplicate",
          }),
        }),
      ]),
    );
    const sameTimeEvents = await service.listEvents(userId, {
      from: "2026-08-03T00:00:00.000Z",
      to: "2026-08-04T00:00:00.000Z",
    });
    expect(sameTimeEvents).toHaveLength(2);
    expect(sameTimeEvents.map((event) => event.source?.remoteId).sort()).toEqual([
      "focus-1",
      "focus-2",
    ]);
  });

  it("keeps same-time managed busy blocks from different sources distinct", async () => {
    const [otherAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Other Google",
        provider: "google",
        providerAccountId: "other-google-blocks",
        userId,
      })
      .returning();
    if (!otherAccount) throw new Error("Other account fixture was not created.");
    const [realEventAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Real event account",
        provider: "google",
        providerAccountId: "real-google-busy-event",
        userId,
      })
      .returning();
    if (!realEventAccount) throw new Error("Real event account fixture was not created.");
    const [hiddenSourceCalendar, otherDestinationCalendar, realEventCalendar] = await database.db
      .insert(calendars)
      .values([
        {
          accountId: otherAccount.id,
          isSelected: false,
          isWritable: true,
          name: "Hidden block sources",
          provider: "google",
          remoteCalendarId: "hidden-block-sources",
          timezone: "UTC",
          userId,
        },
        {
          accountId: otherAccount.id,
          isWritable: true,
          name: "Other destination",
          provider: "google",
          remoteCalendarId: "other-block-destination",
          timezone: "UTC",
          userId,
        },
        {
          accountId: realEventAccount.id,
          isWritable: true,
          name: "Real events",
          provider: "google",
          remoteCalendarId: "real-events",
          timezone: "UTC",
          userId,
        },
      ])
      .returning();
    if (!hiddenSourceCalendar || !otherDestinationCalendar || !realEventCalendar) {
      throw new Error("Managed block calendar fixtures were not created.");
    }
    const sources = await database.db
      .insert(calendarEvents)
      .values([
        {
          calendarId: hiddenSourceCalendar.id,
          endsAt: new Date("2026-08-05T17:00:00.000Z"),
          provider: "google",
          remoteEventId: "hidden-source-one",
          startsAt: new Date("2026-08-05T16:00:00.000Z"),
          timezone: "UTC",
          title: "Source one",
          userId,
        },
        {
          calendarId: hiddenSourceCalendar.id,
          endsAt: new Date("2026-08-05T17:00:00.000Z"),
          provider: "google",
          remoteEventId: "hidden-source-two",
          startsAt: new Date("2026-08-05T16:00:00.000Z"),
          timezone: "UTC",
          title: "Source two",
          userId,
        },
      ])
      .returning();
    const firstSource = sources[0];
    const secondSource = sources[1];
    if (!firstSource || !secondSource) throw new Error("Managed block sources were not created.");
    await database.db.insert(calendarEvents).values([
      {
        blockMode: "busy",
        blockSourceEventId: firstSource.id,
        calendarId: remoteCalendarId,
        endsAt: firstSource.endsAt,
        provider: "google",
        remoteEventId: "managed-busy-one",
        startsAt: firstSource.startsAt,
        timezone: "UTC",
        title: "Busy",
        userId,
      },
      {
        blockMode: "busy",
        blockSourceEventId: secondSource.id,
        calendarId: otherDestinationCalendar.id,
        endsAt: secondSource.endsAt,
        provider: "google",
        remoteEventId: "managed-busy-two",
        startsAt: secondSource.startsAt,
        timezone: "UTC",
        title: "Busy",
        userId,
      },
    ]);
    await database.db.insert(calendarEvents).values({
      calendarId: realEventCalendar.id,
      endsAt: firstSource.endsAt,
      provider: "google",
      remoteEventId: "real-busy-event",
      startsAt: firstSource.startsAt,
      timezone: "UTC",
      title: "Busy",
      userId,
    });

    const visibleBlocks = await service.listEvents(userId, {
      from: "2026-08-05T00:00:00.000Z",
      to: "2026-08-06T00:00:00.000Z",
    });

    expect(visibleBlocks.map((event) => event.remoteEventId).sort()).toEqual([
      "managed-busy-one",
      "managed-busy-two",
      "real-busy-event",
    ]);
  });

  it("exposes backing mirror calendars and refuses to block into them", async () => {
    const [mirrorAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Mirror account",
        provider: "google",
        providerAccountId: "mirror-account",
        userId,
      })
      .returning();
    if (!mirrorAccount) throw new Error("Mirror account fixture was not created.");
    const [mirrorCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: mirrorAccount.id,
        isSelected: false,
        isWritable: true,
        name: "Mirrored calendar",
        provider: "google",
        remoteCalendarId: "mirrored-calendar",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!mirrorCalendar) throw new Error("Mirror calendar fixture was not created.");
    const [bridgeAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        label: "Bridge account",
        provider: "google",
        providerAccountId: "bridge-account",
        userId,
      })
      .returning();
    if (!bridgeAccount) throw new Error("Bridge account fixture was not created.");
    const [bridgeCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: bridgeAccount.id,
        isSelected: false,
        isWritable: true,
        name: "Bridge calendar",
        provider: "google",
        remoteCalendarId: "bridge-calendar",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!bridgeCalendar) throw new Error("Bridge calendar fixture was not created.");
    const [sourceEvent, mirrorEvent, bridgeEvent] = await database.db
      .insert(calendarEvents)
      .values([
        {
          calendarId: remoteCalendarId,
          endsAt: new Date("2026-08-06T17:00:00.000Z"),
          provider: "google",
          remoteEventId: "mirror-source-one",
          startsAt: new Date("2026-08-06T16:00:00.000Z"),
          timezone: "UTC",
          title: "Mirrored appointment",
          userId,
        },
        {
          calendarId: mirrorCalendar.id,
          endsAt: new Date("2026-08-06T17:00:00.000Z"),
          provider: "google",
          remoteEventId: "mirror-source-two",
          raw: { iCalUID: "transitive-bridge" },
          startsAt: new Date("2026-08-06T16:00:00.000Z"),
          timezone: "UTC",
          title: "Mirrored appointment",
          userId,
        },
        {
          calendarId: bridgeCalendar.id,
          endsAt: new Date("2026-08-06T17:00:00.000Z"),
          provider: "google",
          raw: { iCalUID: "transitive-bridge" },
          remoteEventId: "mirror-source-three",
          startsAt: new Date("2026-08-06T16:00:00.000Z"),
          timezone: "UTC",
          title: "Alternate provider title",
          userId,
        },
      ])
      .returning();
    if (!sourceEvent || !mirrorEvent || !bridgeEvent) {
      throw new Error("Mirror event fixtures were not created.");
    }
    const [existingMirrorBlock] = await database.db
      .insert(calendarEvents)
      .values({
        blockMode: "busy",
        blockSourceEventId: mirrorEvent.id,
        calendarId: secondRemoteCalendarId,
        endsAt: mirrorEvent.endsAt,
        provider: "google",
        remoteEventId: "existing-mirror-block",
        startsAt: mirrorEvent.startsAt,
        timezone: "UTC",
        title: "Busy",
        userId,
      })
      .returning();
    if (!existingMirrorBlock) throw new Error("Mirror block fixture was not created.");

    const visible = await service.listEvents(userId, {
      from: "2026-08-06T00:00:00.000Z",
      to: "2026-08-07T00:00:00.000Z",
    });

    expect(visible).toHaveLength(1);
    expect(visible[0]?.sourceCalendarIds?.sort()).toEqual(
      [remoteCalendarId, mirrorCalendar.id, bridgeCalendar.id].sort(),
    );
    // Its copies are on hidden calendars, so there is nothing to list beside it.
    expect(
      await service.listEventCopies(userId, {
        from: "2026-08-06T00:00:00.000Z",
        to: "2026-08-07T00:00:00.000Z",
      }),
    ).toEqual([]);
    expect(visible[0]?.blocks).toEqual([
      expect.objectContaining({
        calendarId: secondRemoteCalendarId,
        eventId: existingMirrorBlock.id,
        sourceEventId: mirrorEvent.id,
      }),
    ]);
    await expect(
      service.createEventBlock(
        visible[0]?.id ?? "",
        { calendarId: mirrorCalendar.id, mode: "busy" },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "An event cannot block a calendar that already contains this occurrence.",
    });
    await expect(
      service.createEventBlock(
        visible[0]?.id ?? "",
        { calendarId: bridgeCalendar.id, mode: "busy" },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "An event cannot block a calendar that already contains this occurrence.",
    });
    const idempotent = await service.createEventBlock(
      visible[0]?.id ?? "",
      { calendarId: secondRemoteCalendarId, mode: "busy" },
      context(),
    );
    expect(idempotent.blocks).toEqual([
      expect.objectContaining({ eventId: existingMirrorBlock.id, sourceEventId: mirrorEvent.id }),
    ]);
    expect(gateway.create).not.toHaveBeenCalled();

    const [concurrentDestination] = await database.db
      .insert(calendars)
      .values({
        accountId: remoteAccountId,
        isSelected: true,
        isWritable: true,
        name: "Concurrent destination",
        provider: "google",
        remoteCalendarId: "concurrent-destination",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!concurrentDestination) throw new Error("Concurrent destination fixture was not created.");
    const [lateMirrorCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: bridgeAccount.id,
        isSelected: false,
        isWritable: true,
        name: "Late mirror calendar",
        provider: "google",
        remoteCalendarId: "late-mirror-calendar",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!lateMirrorCalendar) throw new Error("Late mirror calendar fixture was not created.");
    let releaseProvider: (() => void) | undefined;
    const providerStarted = new Promise<void>((resolveStarted) => {
      gateway.create.mockImplementationOnce(async (...args) => {
        resolveStarted();
        await new Promise<void>((resolveProvider) => {
          releaseProvider = resolveProvider;
        });
        return {
          allDay: sourceEvent.allDay,
          conferenceUrl: null,
          endsAt: sourceEvent.endsAt,
          etag: "concurrent-create",
          location: args[1].location ?? null,
          notes: args[1].notes ?? null,
          raw: { id: "concurrent-create" },
          recurrence: [],
          remoteEventId: "concurrent-create",
          startsAt: sourceEvent.startsAt,
          status: "confirmed",
          timezone: args[1].timezone ?? sourceEvent.timezone,
          title: args[1].title,
        };
      });
    });
    const firstCreate = service.createEventBlock(
      sourceEvent.id,
      { calendarId: concurrentDestination.id, mode: "busy" },
      context(),
    );
    await providerStarted;
    const [lateMirrorEvent] = await database.db
      .insert(calendarEvents)
      .values({
        calendarId: lateMirrorCalendar.id,
        endsAt: sourceEvent.endsAt,
        provider: "google",
        raw: { iCalUID: "transitive-bridge" },
        remoteEventId: "late-mirror-source",
        startsAt: sourceEvent.startsAt,
        timezone: "UTC",
        title: "Late provider title",
        userId,
      })
      .returning();
    if (!lateMirrorEvent) throw new Error("Late mirror event fixture was not created.");
    const secondCreate = service.createEventBlock(
      lateMirrorEvent.id,
      { calendarId: concurrentDestination.id, mode: "busy" },
      context(),
    );
    releaseProvider?.();
    const concurrentResults = await Promise.all([firstCreate, secondCreate]);
    expect(gateway.create).toHaveBeenCalledTimes(1);
    expect(concurrentResults[0].blocks).toEqual(concurrentResults[1].blocks);
    const concurrentBlocks = await database.db
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.calendarId, concurrentDestination.id),
          eq(calendarEvents.blockSourceEventId, sourceEvent.id),
        ),
      );
    expect(concurrentBlocks).toHaveLength(1);
  });

  it("reports profile drift, weak/flexible evidence, and exact projection duplicates", async () => {
    await expect(
      service.createEvent(
        {
          ...candidate(),
          conferenceProvider: "google_meet",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Google Meet can only be generated on a writable Google calendar.",
    });
    const created = await service.createEvent(
      {
        ...candidate(),
        attendees: [],
        recurrence: [],
      },
      context(),
    );
    expect(created.source).toMatchObject({
      provider: "local",
      remoteId: created.id,
      sourceType: "calendar_event",
    });
    const duplicate = await service.previewCommitment(userId, {
      candidate: candidate(),
      expectedProfileVersion: 2,
      profileId,
      requestedPolicy: "approved_rule",
    });
    expect(duplicate.possibleDuplicateEventId).toBe(created.id);
    expect(duplicate.policy.reasons).toContainEqual(
      expect.stringContaining("profile version changed"),
    );
    expect(duplicate.warnings).toContainEqual(expect.stringContaining("possible duplicate"));
    const weak = await service.previewCommitment(userId, {
      candidate: {
        ...candidate(),
        evidence: { ...candidate().evidence, kind: "other" },
        flexibility: "flexible",
        title: "Tentative idea",
      },
      expectedProfileVersion: 1,
      profileId,
      requestedPolicy: "approved_rule",
    });
    expect(weak.policy.reasons).toEqual(
      expect.arrayContaining([
        expect.stringContaining("eligible evidence shape"),
        expect.stringContaining("Flexible commitments"),
      ]),
    );
    expect(weak.policy.canApply).toBe(false);
  });

  it("discloses a completed provider write when projection persistence fails", async () => {
    const auditsBefore = (
      await database.db.select().from(auditEvents).where(eq(auditEvents.userId, userId))
    ).filter((event) => event.requestId === "calendar-proposal-test").length;
    await expect(
      service.createEvent(
        {
          allDay: false,
          calendarId: remoteCalendarId,
          endsAt: "2026-08-01T17:00:00.000Z",
          location: null,
          notes: null,
          startsAt: "2026-08-01T16:00:00.000Z",
          timezone: "UTC",
          title: "Reservation",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "service_unavailable",
      details: {
        completedEffects: [
          expect.objectContaining({
            action: "create",
            remoteEventId: "remote-duplicate",
            role: "source",
          }),
        ],
        operation: "create_event",
        partialEffect: "provider_event_created",
        pendingEffects: [],
        provider: "google",
        remoteEventId: "remote-duplicate",
      },
    });
    expect(gateway.create).toHaveBeenCalled();
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, userId));
    expect(audits.filter((event) => event.requestId === "calendar-proposal-test")).toHaveLength(
      auditsBefore,
    );
    expect(providerFailureObservations.at(-1)).toMatchObject({
      actorId: userId,
      code: "service_unavailable",
      details: {
        completedEffects: [
          expect.objectContaining({
            remoteEventId: "remote-duplicate",
            role: "source",
          }),
        ],
        operation: "create_event",
      },
      operation: "create_event",
      requestId: "calendar-proposal-test",
      status: 503,
      userId,
    });
  });

  it("rejects conferencing links a connected provider cannot round-trip", async () => {
    gateway.create.mockClear();

    await expect(
      service.createEvent(
        {
          allDay: false,
          calendarId: remoteCalendarId,
          conferenceUrl: "https://video.example.com/room/123",
          endsAt: "2026-08-05T17:00:00.000Z",
          location: null,
          notes: null,
          startsAt: "2026-08-05T16:00:00.000Z",
          timezone: "UTC",
          title: "Unsupported conferencing",
        },
        context(),
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(gateway.create).not.toHaveBeenCalled();
  });

  it("preserves related and conference links through connected updates and detailed blocks", async () => {
    const [source] = await database.db
      .insert(calendarEvents)
      .values({
        calendarId: remoteCalendarId,
        conferenceUrl: "https://meet.google.com/abc-defg-hij",
        endsAt: new Date("2026-08-06T17:00:00.000Z"),
        provider: "google",
        remoteEventId: "linked-source",
        startsAt: new Date("2026-08-06T16:00:00.000Z"),
        timezone: "UTC",
        title: "Linked source",
        url: "https://example.com/old",
        userId,
      })
      .returning();
    if (!source) throw new Error("Linked source fixture was not created.");
    const [block] = await database.db
      .insert(calendarEvents)
      .values({
        blockMode: "details",
        blockSourceEventId: source.id,
        calendarId: localCalendarId,
        endsAt: source.endsAt,
        provider: "local",
        startsAt: source.startsAt,
        timezone: "UTC",
        title: source.title,
        url: source.url,
        userId,
      })
      .returning();
    if (!block) throw new Error("Detailed block fixture was not created.");
    gateway.update.mockImplementationOnce(async (_calendar, _event, input) => ({
      allDay: false,
      conferenceUrl: input.conferenceUrl ?? null,
      endsAt: source.endsAt,
      etag: "linked-source-v2",
      location: null,
      notes: input.notes ?? null,
      raw: { id: "linked-source" },
      recurrence: [],
      remoteEventId: "linked-source",
      startsAt: source.startsAt,
      status: "confirmed",
      timezone: "UTC",
      title: source.title,
    }));

    const updated = await service.updateEvent(
      source.id,
      { notes: "Changed notes", url: "https://example.com/new" },
      context(),
    );
    const [updatedBlock] = await database.db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, block.id));

    expect(gateway.update).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: source.id }),
      expect.objectContaining({
        conferenceUrl: "https://meet.google.com/abc-defg-hij",
        notes: "Changed notes",
      }),
    );
    expect(updated).toMatchObject({
      conferenceUrl: "https://meet.google.com/abc-defg-hij",
      url: "https://example.com/new",
    });
    expect(updatedBlock?.url).toBe("https://example.com/new");
  });

  it("returns an explicit pending state for accepted Google Meet creation", async () => {
    gateway.create.mockImplementationOnce(async () => ({
      allDay: false,
      conferenceUrl: null,
      endsAt: new Date("2026-08-07T17:00:00.000Z"),
      etag: "pending-meet-v1",
      location: null,
      notes: null,
      raw: {
        conferenceData: { createRequest: { status: { statusCode: "pending" } } },
        id: "pending-meet",
      },
      recurrence: [],
      remoteEventId: "pending-meet",
      startsAt: new Date("2026-08-07T16:00:00.000Z"),
      status: "confirmed",
      timezone: "UTC",
      title: "Pending Meet",
    }));

    const created = await service.createEvent(
      {
        allDay: false,
        calendarId: remoteCalendarId,
        conferenceProvider: "google_meet",
        endsAt: "2026-08-07T17:00:00.000Z",
        location: null,
        notes: null,
        startsAt: "2026-08-07T16:00:00.000Z",
        timezone: "UTC",
        title: "Pending Meet",
      },
      context(),
    );

    expect(created).toMatchObject({ conferenceStatus: "pending", conferenceUrl: null });
  });

  it("reports completed and pending provider effects when an event update fails mid-block", async () => {
    const { blocks, source } = await createCompoundFixture("update");
    gateway.update
      .mockImplementationOnce(async () => ({
        allDay: false,
        conferenceUrl: null,
        endsAt: source.endsAt,
        etag: "update-etag",
        location: null,
        notes: null,
        raw: { id: "updated-block-1" },
        recurrence: [],
        remoteEventId: "updated-block-1",
        startsAt: source.startsAt,
        status: "confirmed",
        timezone: "UTC",
        title: "Busy",
      }))
      .mockRejectedValueOnce(new Error("Injected second block update failure."));
    await expect(
      service.updateEvent(source.id, { title: "Changed" }, context()),
    ).rejects.toMatchObject({
      code: "service_unavailable",
      details: {
        completedEffects: [
          expect.objectContaining({
            action: "update",
            remoteEventId: "updated-block-1",
            role: "block",
          }),
        ],
        operation: "update_event",
        pendingEffects: [
          expect.objectContaining({
            action: "update",
            remoteEventId: blocks[1]?.remoteEventId,
            role: "block",
          }),
        ],
        recovery: expect.stringContaining("Synchronize Calendar before retrying"),
      },
    });
  });

  it("reports completed provider effects when a block changes before projection", async () => {
    const { blocks, source } = await createCompoundFixture("concurrent-update");
    const firstBlock = blocks[0];
    const secondBlock = blocks[1];
    if (!firstBlock || !secondBlock) throw new Error("Compound blocks were not created.");
    await database.db
      .update(calendarEvents)
      .set({ deletedAt: timestamp, updatedAt: timestamp })
      .where(eq(calendarEvents.id, secondBlock.id));
    await expect(
      service.updateEvent(
        source.id,
        {
          expectedBlockUpdatedAtById: {},
          expectedUpdatedAt: source.updatedAt.toISOString(),
          title: "Missing block revision",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: {
        currentBlockUpdatedAtById: {
          [firstBlock.id]: firstBlock.updatedAt.toISOString(),
        },
      },
    });
    const concurrentTimestamp = new Date(timestamp.getTime() + 60_000);
    gateway.update.mockImplementationOnce(async () => {
      await database.db
        .update(calendarEvents)
        .set({ updatedAt: concurrentTimestamp })
        .where(eq(calendarEvents.id, firstBlock.id));
      return {
        allDay: false,
        conferenceUrl: null,
        endsAt: source.endsAt,
        etag: "concurrent-etag",
        location: null,
        notes: null,
        raw: { id: "concurrent-block" },
        recurrence: [],
        remoteEventId: "concurrent-block",
        startsAt: source.startsAt,
        status: "confirmed",
        timezone: "UTC",
        title: "Busy",
      };
    });

    await expect(
      service.updateEvent(source.id, { title: "Concurrent change" }, context()),
    ).rejects.toMatchObject({
      code: "conflict",
      details: {
        completedEffects: [
          expect.objectContaining({
            action: "update",
            eventId: firstBlock.id,
            remoteEventId: "concurrent-block",
            role: "block",
          }),
        ],
        operation: "update_event",
        pendingEffects: [],
      },
    });
    const [currentBlock] = await database.db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, firstBlock.id));
    expect(currentBlock?.updatedAt).toEqual(concurrentTimestamp);
    expect(currentBlock?.remoteEventId).toBe(firstBlock.remoteEventId);
  });

  it("requires current source and block revisions for every agent mutation path", async () => {
    const { blocks, source } = await createCompoundFixture("agent-revisions");
    const block = blocks[0];
    if (!block) throw new Error("Agent revision block fixture is missing.");
    const { source: deletedSource } = await createCompoundFixture("agent-restore", true);
    const callsBefore = {
      create: gateway.create.mock.calls.length,
      delete: gateway.delete.mock.calls.length,
      update: gateway.update.mock.calls.length,
    };

    await expect(
      service.createEventBlock(
        source.id,
        { calendarId: secondRemoteCalendarId, mode: "busy" },
        agentContext(),
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      details: { missingFields: ["expectedUpdatedAt"] },
    });
    await expect(
      service.updateEvent(source.id, { title: "Stale agent update" }, agentContext()),
    ).rejects.toMatchObject({
      code: "invalid_request",
      details: {
        missingFields: ["expectedBlockUpdatedAtById", "expectedUpdatedAt"],
      },
    });
    await expect(service.deleteEvent(source.id, agentContext())).rejects.toMatchObject({
      code: "invalid_request",
      details: {
        missingFields: ["expectedBlockUpdatedAtById", "expectedUpdatedAt"],
      },
    });
    await expect(service.restoreEvent(deletedSource.id, agentContext())).rejects.toMatchObject({
      code: "invalid_request",
      details: {
        missingFields: ["expectedBlockUpdatedAtById", "expectedUpdatedAt"],
      },
    });
    await expect(
      service.updateEventBlock(source.id, block.id, { mode: "details" }, agentContext()),
    ).rejects.toMatchObject({
      code: "invalid_request",
      details: {
        missingFields: ["expectedBlockUpdatedAt", "expectedUpdatedAt"],
      },
    });
    await expect(
      service.deleteEventBlock(source.id, block.id, agentContext()),
    ).rejects.toMatchObject({
      code: "invalid_request",
      details: {
        missingFields: ["expectedBlockUpdatedAt", "expectedUpdatedAt"],
      },
    });
    expect({
      create: gateway.create.mock.calls.length,
      delete: gateway.delete.mock.calls.length,
      update: gateway.update.mock.calls.length,
    }).toEqual(callsBefore);
  });

  it("rejects a compound update when a linked block is added after its provider snapshot", async () => {
    const { blocks, source } = await createCompoundFixture("concurrent-block-add");
    const [sourceCalendar] = await database.db
      .select()
      .from(calendars)
      .where(eq(calendars.id, localCalendarId));
    if (!sourceCalendar) throw new Error("Source calendar fixture is missing.");
    const [lateCalendar] = await database.db
      .insert(calendars)
      .values({
        accountId: sourceCalendar.accountId,
        isWritable: true,
        name: "Late local block",
        provider: "local",
        timezone: "UTC",
        userId,
      })
      .returning();
    if (!lateCalendar) throw new Error("Late block calendar fixture was not created.");
    let lateBlockId: string | undefined;
    gateway.update.mockImplementationOnce(async () => {
      const [lateBlock] = await database.db
        .insert(calendarEvents)
        .values({
          allDay: source.allDay,
          blockMode: "busy",
          blockSourceEventId: source.id,
          calendarId: lateCalendar.id,
          endsAt: source.endsAt,
          provider: "local",
          startsAt: source.startsAt,
          timezone: source.timezone,
          title: "Busy",
          userId,
        })
        .returning();
      lateBlockId = lateBlock?.id;
      return {
        allDay: false,
        conferenceUrl: null,
        endsAt: source.endsAt,
        etag: "concurrent-add-etag",
        location: null,
        notes: null,
        raw: { id: "concurrent-add-block" },
        recurrence: [],
        remoteEventId: "concurrent-add-block",
        startsAt: source.startsAt,
        status: "confirmed",
        timezone: "UTC",
        title: "Busy",
      };
    });

    await expect(
      service.updateEvent(
        source.id,
        {
          expectedBlockUpdatedAtById: Object.fromEntries(
            blocks.map((block) => [block.id, block.updatedAt.toISOString()]),
          ),
          expectedUpdatedAt: source.updatedAt.toISOString(),
          title: "Must not commit",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: {
        completedEffects: expect.arrayContaining([
          expect.objectContaining({ action: "update", role: "block" }),
        ]),
        operation: "update_event",
      },
    });
    const [currentSource] = await database.db
      .select()
      .from(calendarEvents)
      .where(eq(calendarEvents.id, source.id));
    const [lateBlock] = lateBlockId
      ? await database.db.select().from(calendarEvents).where(eq(calendarEvents.id, lateBlockId))
      : [];
    expect(currentSource?.title).toBe(source.title);
    expect(lateBlock).toMatchObject({ blockSourceEventId: source.id, deletedAt: null });
  });

  it("reports completed and pending provider effects when deletion fails mid-block", async () => {
    const { blocks, source } = await createCompoundFixture("delete");
    gateway.delete
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Injected second block delete failure."));
    await expect(service.deleteEvent(source.id, context())).rejects.toMatchObject({
      code: "service_unavailable",
      details: {
        completedEffects: [
          expect.objectContaining({
            action: "delete",
            remoteEventId: blocks[0]?.remoteEventId,
            role: "block",
          }),
        ],
        operation: "delete_event",
        pendingEffects: [
          expect.objectContaining({
            action: "delete",
            remoteEventId: blocks[1]?.remoteEventId,
            role: "block",
          }),
        ],
      },
    });
  });

  it("reports completed and pending provider effects when restoration fails mid-block", async () => {
    const { source } = await createCompoundFixture("restore", true);
    gateway.create
      .mockImplementationOnce(async () => ({
        allDay: false,
        conferenceUrl: null,
        endsAt: source.endsAt,
        etag: "restore-etag",
        location: null,
        notes: null,
        raw: { id: "restored-block-1" },
        recurrence: [],
        remoteEventId: "restored-block-1",
        startsAt: source.startsAt,
        status: "confirmed",
        timezone: "UTC",
        title: "Busy",
      }))
      .mockRejectedValueOnce(new Error("Injected second block restore failure."));
    await expect(service.restoreEvent(source.id, context())).rejects.toMatchObject({
      code: "service_unavailable",
      details: {
        completedEffects: [
          expect.objectContaining({
            action: "create",
            remoteEventId: "restored-block-1",
            role: "block",
          }),
        ],
        operation: "restore_event",
        pendingEffects: [
          expect.objectContaining({
            action: "create",
            remoteEventId: null,
            role: "block",
          }),
        ],
      },
    });
  });

  it("upserts event attention with derived provenance and redacted atomic audits", async () => {
    const privateNotes = "private event notes never copy";
    const created = await service.createEvent(
      {
        allDay: false,
        calendarId: localCalendarId,
        endsAt: "2026-08-06T17:00:00.000Z",
        location: null,
        notes: privateNotes,
        startsAt: "2026-08-06T16:00:00.000Z",
        timezone: "UTC",
        title: "Important local commitment",
      },
      context(),
    );
    const input = {
      expiresAt: null,
      importance: "high" as const,
      kind: "upcoming" as const,
      occursAt: "2026-08-06T16:00:00.000Z",
      summary: "Starts soon.",
      title: "Upcoming commitment",
    };

    await expect(
      service.updateEvent(
        created.id,
        {
          expectedBlockUpdatedAtById: {},
          expectedUpdatedAt: "2026-07-28T14:59:59.000Z",
          title: "Stale update",
        },
        context(),
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { currentUpdatedAt: created.updatedAt, eventId: created.id },
    });

    const [first, concurrent] = await Promise.all([
      service.upsertAttentionItem(created.id, input, context()),
      service.upsertAttentionItem(created.id, input, context()),
    ]);
    const [sourceCalendar] = await database.db
      .select()
      .from(calendars)
      .where(eq(calendars.id, localCalendarId));
    expect(concurrent.id).toBe(first.id);
    expect(first.source).toMatchObject({
      accountId: sourceCalendar?.accountId,
      provider: "local",
      remoteId: created.id,
      revision: created.updatedAt,
      sourceType: "calendar_event",
    });
    const storedAfterConcurrent = await database.db
      .select()
      .from(attentionItems)
      .where(
        and(
          eq(attentionItems.userId, userId),
          eq(attentionItems.relatedEntityId, created.id),
          eq(attentionItems.kind, "upcoming"),
          eq(attentionItems.status, "open"),
        ),
      );
    expect(storedAfterConcurrent).toHaveLength(1);

    const refreshedAt = new Date(timestamp.getTime() + 120_000);
    await database.db
      .update(calendarEvents)
      .set({ updatedAt: refreshedAt })
      .where(eq(calendarEvents.id, created.id));
    const refreshed = await service.upsertAttentionItem(
      created.id,
      {
        ...input,
        expiresAt: "2026-08-07T16:00:00.000Z",
        occursAt: null,
      },
      context(),
    );
    expect(refreshed.id).toBe(first.id);
    expect(refreshed.expiresAt).toBe("2026-08-07T16:00:00.000Z");
    expect(refreshed.occursAt).toBeNull();
    expect(refreshed.source?.revision).toBe(refreshedAt.toISOString());

    const [otherUser] = await database.db
      .insert(users)
      .values({
        displayName: "Other Calendar",
        email: "other-calendar-proposal@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!otherUser) throw new Error("Cross-user fixture was not created.");
    await expect(
      service.upsertAttentionItem(created.id, input, {
        principal: {
          actorId: otherUser.id,
          actorType: "user",
          scopes: new Set(["calendar:read", "calendar:write"]),
          userId: otherUser.id,
        },
        requestId: "calendar-cross-user-attention",
      }),
    ).rejects.toMatchObject({ code: "not_found" });

    const attentionAudits = (
      await database.db.select().from(auditEvents).where(eq(auditEvents.userId, userId))
    ).filter(
      (event) =>
        event.entityType === "attention_item" &&
        event.entityId === first.id &&
        event.requestId === "calendar-proposal-test",
    );
    expect(attentionAudits).toHaveLength(3);
    expect(
      JSON.stringify({
        audits: attentionAudits.map(({ after, before }) => ({ after, before })),
        items: storedAfterConcurrent,
      }),
    ).not.toContain(privateNotes);
    expect(attentionAudits.at(-1)?.after).toEqual({
      domain: "calendar",
      importance: "high",
      kind: "upcoming",
      relatedEntityType: "calendar_event",
      status: "open",
      version: 3,
    });
  });

  it("redacts shared-account provider errors from Calendar source discovery", async () => {
    const privateProviderError =
      "Gmail API request failed: private mailbox response body and provider diagnostics";
    await database.db
      .update(calendarAccounts)
      .set({
        nextSyncAt: new Date(timestamp.getTime() + 60_000),
        syncError: "Google returned an unexpected response. nohmi is resolving this.",
        syncErrorCategory: "invalid_response",
        syncErrorCode: "google_invalid_response",
        syncFailureCount: 1,
        syncRecovery: "operator",
        syncStatus: "error",
      })
      .where(eq(calendarAccounts.id, remoteAccountId));
    const listed = await service.list(userId);
    expect(JSON.stringify(listed)).not.toContain(privateProviderError);
    expect(listed.find((calendar) => calendar.accountId === remoteAccountId)?.source).toMatchObject(
      {
        health: {
          message: "Google returned an unexpected response. nohmi is resolving this.",
          nextSyncAt: new Date(timestamp.getTime() + 60_000).toISOString(),
          recovery: "operator",
          state: "service_attention",
        },
        syncError:
          "The connected account needs attention. Synchronize Calendar or review Connections.",
        syncStatus: "error",
      },
    );
  });
});
