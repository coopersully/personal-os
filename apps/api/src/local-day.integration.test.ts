import { resolve } from "node:path";
import {
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  domainProfiles,
  executionPolicySettings,
  financeBudgetVersions,
  mailMessages,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  addCalendarEventFromMailSchema,
  type CreateEventInput,
  providerAllDayDate,
  providerAllDayEndDate,
  updateFinanceProfileInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createCalendarAgentService } from "./calendar/agent-service.js";
import { createCalendarService } from "./calendar/service.js";
import { createFinanceActionService } from "./finance/action-service.js";
import { loadFinanceAuthorization } from "./finance/context.js";
import { createProfileBudgetService } from "./finance/profile-budget-service.js";
import { createFinanceService } from "./finance/service.js";
import { createSetupService } from "./finance/setup-service.js";
import { createMailService } from "./mail/service.js";
import type { Principal } from "./types.js";

/** The server clock is UTC, so an American evening is already the next date there. */
describe.sequential("dates in the person's own time zone", () => {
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

  async function person(planningTimezone: string) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Evening",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone,
      })
      .returning();
    if (!owner) throw new Error("Missing account");
    return owner.id;
  }

  async function ownCalendar(userId: string) {
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "local", label: "Personal" })
      .returning();
    if (!account) throw new Error("Missing account");
    const [calendar] = await database.db
      .insert(calendars)
      .values({
        accountId: account.id,
        isWritable: true,
        name: "Personal",
        provider: "local",
        timezone: "America/New_York",
        userId,
      })
      .returning();
    if (!calendar) throw new Error("Missing calendar");
    return calendar;
  }

  it("finds the receipt that arrives the evening of the purchase", async () => {
    const userId = await person("America/New_York");
    const [mailbox] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", mailEnabled: true, label: "Receipts" })
      .returning();
    if (!mailbox) throw new Error("Missing mailbox");
    const receipt = (receivedAt: string) => ({
      userId,
      accountId: mailbox.id,
      provider: "google" as const,
      remoteThreadId: crypto.randomUUID(),
      subject: "Receipt",
      snippet: "Receipt",
      bodyText: "Corner Market receipt USD 12.34",
      from: { name: null, address: "sender@example.org" },
      receivedAt: new Date(receivedAt),
    });
    const [, evening] = await database.db
      .insert(mailThreads)
      .values([
        // 11:30 PM on December 22, the day before the window.
        receipt("2026-12-23T04:30:00Z"),
        // 9 PM on December 25, the day of the purchase.
        receipt("2026-12-26T02:00:00Z"),
        // 12:30 AM on December 26.
        receipt("2026-12-26T05:30:00Z"),
      ])
      .returning();
    const mail = createMailService({
      db: database.db,
      now: () => new Date("2026-12-27T18:00:00Z"),
      gateway: {} as never,
      reviewSigningKey: "unused",
    });

    await expect(
      mail.searchReceiptCandidates(userId, {
        amountCents: 1234,
        currencyCode: "USD",
        mailAccountIds: [mailbox.id],
        from: "2026-12-23",
        merchant: "Corner Market",
        to: "2026-12-25",
      }),
    ).resolves.toEqual([
      { date: "2026-12-25", fields: ["merchant", "amount"], sourceId: evening?.id },
    ]);
  });

  it("starts a pay profile saved with no date today, not tomorrow", async () => {
    const userId = await person("America/Los_Angeles");
    // 6 PM on March 9 in Los Angeles.
    const now = () => new Date("2027-03-10T02:00:00Z");
    const finances = createFinanceService({ db: database.db, now });
    const input = updateFinanceProfileInputSchema.parse({ employer: "Corner Studio" });
    const context = (principal: Partial<Principal>) => ({
      principal: {
        actorId: userId,
        actorType: "user" as const,
        userId,
        scopes: new Set(["finances:read", "finances:write"] as const),
        ...principal,
      },
      requestId: crypto.randomUUID(),
    });

    await expect(finances.updateProfile(input, context({}))).resolves.toMatchObject({
      effectiveDate: "2027-03-09",
    });
    await expect(finances.getProfile(userId)).resolves.toMatchObject({ employer: "Corner Studio" });

    await database.db.insert(executionPolicySettings).values({ reviewBypassEnabled: true, userId });
    const updateProfile = vi.fn(async () => ({ id: "profile", updatedAt: now().toISOString() }));
    const actions = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now,
    });
    await actions.performDirect(
      "profile",
      { employer: "Corner Studio" },
      context({ actorId: crypto.randomUUID(), actorType: "agent" }),
    );
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveDate: "2027-03-09" }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("starts the first money plan in this month on the last evening of it", async () => {
    const userId = await person("America/Los_Angeles");
    await database.db.insert(executionPolicySettings).values({ reviewBypassEnabled: true, userId });
    // 6 PM on December 31 in Los Angeles.
    const now = () => new Date("2027-01-01T02:00:00Z");
    const setup = createSetupService({
      db: database.db,
      now,
      planning: createProfileBudgetService({ db: database.db, now }),
    });
    await setup.setupFinances(
      { operation: "prepare_budget" },
      await loadFinanceAuthorization({
        db: database.db,
        principal: {
          actorId: userId,
          actorType: "user",
          scopes: new Set(["finances:write"]),
          userId,
        },
        requestId: "first-plan",
      }),
    );
    const plans = await database.db
      .select({ effectiveFrom: financeBudgetVersions.effectiveFrom })
      .from(financeBudgetVersions)
      .where(eq(financeBudgetVersions.userId, userId));
    expect(plans).toEqual([{ effectiveFrom: "2026-12" }]);
  });

  it("keeps an all-day event on the dates an agent names as UTC midnight", async () => {
    const userId = await person("America/New_York");
    const calendar = await ownCalendar(userId);
    const refuse = async (): Promise<never> => {
      throw new Error("This calendar has no provider.");
    };
    const service = createCalendarService({
      connectedEvents: { create: refuse, delete: refuse, update: refuse },
      db: database.db,
      now: () => new Date("2026-12-26T02:00:00Z"),
    });
    const context = {
      principal: { actorId: userId, actorType: "user", scopes: new Set(), userId } as Principal,
      requestId: "stay",
    };
    const stay = {
      allDay: true,
      calendarId: calendar.id,
      timezone: "America/New_York",
      title: "Hotel",
    };
    const nights = { startsAt: "2026-12-28T05:00:00.000Z", endsAt: "2026-12-30T05:00:00.000Z" };
    const created = await service.createEvent(
      { ...stay, startsAt: "2026-12-28T00:00:00Z", endsAt: "2026-12-30T00:00:00Z" },
      context,
    );
    expect(created).toMatchObject(nights);
    // The phone already sends midnight at home.
    expect(await service.createEvent({ ...stay, ...nights }, context)).toMatchObject(nights);
    expect(
      await service.updateEvent(
        created.id,
        {
          startsAt: "2026-12-29T00:00:00Z",
          endsAt: "2026-12-31T00:00:00Z",
          expectedUpdatedAt: created.updatedAt,
          expectedBlockUpdatedAtById: {},
        },
        context,
      ),
    ).toMatchObject({
      startsAt: "2026-12-29T05:00:00.000Z",
      endsAt: "2026-12-31T05:00:00.000Z",
    });
  });

  it("blocks an agent's all-day event on its own dates, whichever zone the agent names", async () => {
    const userId = await person("America/New_York");
    const calendar = await ownCalendar(userId);
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", calendarEnabled: true, label: "Work" })
      .returning();
    if (!account) throw new Error("Missing account");
    const [work] = await database.db
      .insert(calendars)
      .values({
        accountId: account.id,
        isWritable: true,
        name: "Work",
        provider: "google",
        remoteCalendarId: "work",
        timezone: "America/New_York",
        userId,
      })
      .returning();
    if (!work) throw new Error("Missing work calendar");
    const sent: string[][] = [];
    const service = createCalendarService({
      connectedEvents: {
        create: async (_calendar: unknown, input: CreateEventInput) => {
          const first = providerAllDayDate(input.startsAt, input.timezone);
          const after = providerAllDayEndDate(input.endsAt, input.timezone);
          sent.push([first, after]);
          return {
            allDay: true,
            conferenceUrl: null,
            endsAt: new Date(`${after}T00:00:00Z`),
            etag: "one",
            location: null,
            notes: null,
            raw: {},
            recurrence: [],
            remoteEventId: crypto.randomUUID(),
            startsAt: new Date(`${first}T00:00:00Z`),
            status: "confirmed",
            timezone: input.timezone,
            title: input.title,
          };
        },
        delete: async () => undefined,
        update: async () => {
          throw new Error("No update expected.");
        },
      } as never,
      db: database.db,
      now: () => new Date("2026-12-26T02:00:00Z"),
    });
    const context = {
      principal: { actorId: userId, actorType: "user", scopes: new Set(), userId } as Principal,
      requestId: "blocks",
    };
    const named = [
      { startsAt: "2026-12-28T00:00:00Z", endsAt: "2026-12-29T00:00:00Z", timezone: "UTC" },
      {
        startsAt: "2026-12-28T00:00:00-08:00",
        endsAt: "2026-12-29T00:00:00-08:00",
        timezone: "America/Los_Angeles",
      },
    ];
    for (const times of named) {
      const event = await service.createEvent(
        { allDay: true, calendarId: calendar.id, title: times.timezone, ...times },
        context,
      );
      expect(event).toMatchObject({
        startsAt: "2026-12-28T05:00:00.000Z",
        endsAt: "2026-12-29T05:00:00.000Z",
      });
      await service.createEventBlock(event.id, { calendarId: work.id, mode: "details" }, context);
      expect(sent.pop()).toEqual(["2026-12-28", "2026-12-29"]);
      await service.deleteEvent(event.id, context);
    }
    const long = await service.createEvent(
      {
        allDay: true,
        calendarId: calendar.id,
        title: "Trip",
        startsAt: "2027-01-04T00:00:00Z",
        endsAt: "2027-01-08T00:00:00Z",
        timezone: "UTC",
      },
      context,
    );
    expect(
      await service.updateEvent(long.id, { startsAt: "2027-01-05T00:00:00Z" }, context),
    ).toMatchObject({
      startsAt: "2027-01-05T05:00:00.000Z",
      endsAt: "2027-01-08T05:00:00.000Z",
    });
  });

  it("blocks a Google all-day event on a nohmi calendar for the same days", async () => {
    const userId = await person("America/New_York");
    const own = await ownCalendar(userId);
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", calendarEnabled: true, label: "Work" })
      .returning();
    if (!account) throw new Error("Missing account");
    const [work] = await database.db
      .insert(calendars)
      .values({
        accountId: account.id,
        isWritable: true,
        name: "Work",
        provider: "google",
        remoteCalendarId: "work",
        timezone: "America/New_York",
        userId,
      })
      .returning();
    if (!work) throw new Error("Missing work calendar");
    const [offsite] = await database.db
      .insert(calendarEvents)
      .values({
        allDay: true,
        calendarId: work.id,
        endsAt: new Date("2026-12-30T00:00:00Z"),
        provider: "google",
        remoteEventId: "offsite",
        startsAt: new Date("2026-12-28T00:00:00Z"),
        timezone: "America/New_York",
        title: "Offsite",
        userId,
      })
      .returning();
    if (!offsite) throw new Error("Missing event");
    const refuse = async (): Promise<never> => {
      throw new Error("This calendar has no provider.");
    };
    const service = createCalendarService({
      connectedEvents: { create: refuse, delete: refuse, update: refuse },
      db: database.db,
      now: () => new Date("2026-12-26T02:00:00Z"),
    });
    await service.createEventBlock(
      offsite.id,
      { calendarId: own.id, mode: "busy" },
      {
        principal: { actorId: userId, actorType: "user", scopes: new Set(), userId } as Principal,
        requestId: "own-block",
      },
    );
    const blocks = await database.db
      .select({ startsAt: calendarEvents.startsAt, endsAt: calendarEvents.endsAt })
      .from(calendarEvents)
      .where(eq(calendarEvents.blockSourceEventId, offsite.id));
    expect(blocks).toEqual([
      {
        startsAt: new Date("2026-12-28T05:00:00Z"),
        endsAt: new Date("2026-12-30T05:00:00Z"),
      },
    ]);
  });

  it("adds a stay from Mail once, however its dates are written, and undoes it", async () => {
    const userId = await person("America/New_York");
    const calendar = await ownCalendar(userId);
    const now = () => new Date("2026-12-26T02:00:00Z");
    const [mailbox] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", mailEnabled: true, label: "Mail" })
      .returning();
    if (!mailbox) throw new Error("Missing mailbox");
    await database.db.insert(domainProfiles).values({
      userId,
      domain: "calendar",
      objective: "Track bookings",
      summary: "Bookings",
      instructions: [],
      status: "active",
      preferences: {
        automaticEventCreation: true,
        automaticEventEvidence: ["booking"],
        defaultCalendarId: calendar.id,
        defaultTimezone: "America/New_York",
        busyBlockPrivacy: "busy",
        afterBufferMinutes: 0,
        beforeBufferMinutes: 0,
      },
      sourceContexts: [
        { sourceId: calendar.id, sourceLabel: "Personal", purpose: "Bookings", notes: null },
      ],
    });
    const content = {
      bodyText: "Your stay is December 28 to 30.",
      from: { address: "bookings@example.com", name: null },
      receivedAt: now(),
    };
    const [thread] = await database.db
      .insert(mailThreads)
      .values({
        ...content,
        userId,
        provider: "google",
        accountId: mailbox.id,
        remoteThreadId: "stay",
        subject: "Your stay",
        snippet: "Your stay",
      })
      .returning();
    if (!thread) throw new Error("Missing thread");
    const [booking, forward] = await database.db
      .insert(mailMessages)
      .values(
        ["booking", "forward"].map((remoteMessageId) => ({
          ...content,
          remoteMessageId,
          threadId: thread.id,
        })),
      )
      .returning();
    if (!booking || !forward) throw new Error("Missing messages");
    const host = { id: null };
    const agent = createCalendarAgentService({
      calendar: {} as never,
      db: database.db,
      hosts: {
        now,
        bind: async () => host,
        asHost: (
          _principal: unknown,
          _host: unknown,
          work: (tx: unknown, row: unknown) => unknown,
        ) => database.db.transaction(async (tx) => work(tx, host)),
      } as never,
      prepareProposal: vi.fn() as never,
    });
    const context = {
      principal: { actorId: "agent", actorType: "agent", scopes: new Set(), userId } as Principal,
      requestId: "stay",
    };
    const add = (mailMessageId: string, startsAt: string, endsAt: string) =>
      agent.addFromMail(
        context,
        addCalendarEventFromMailSchema.parse({
          host: { scheduleId: crypto.randomUUID(), expectedVersion: 1 },
          mailMessageId,
          evidence: { kind: "booking", summary: content.bodyText },
          event: {
            allDay: true,
            calendarId: calendar.id,
            endsAt,
            startsAt,
            timezone: "America/New_York",
            title: "Hotel",
          },
        }),
      );
    const added = await add(booking.id, "2026-12-28T00:00:00Z", "2026-12-30T00:00:00Z");
    expect(added).toMatchObject({
      outcome: "added",
      record: { startsAt: "2026-12-28T05:00:00.000Z", endsAt: "2026-12-30T05:00:00.000Z" },
    });
    expect(
      await add(forward.id, "2026-12-28T00:00:00-05:00", "2026-12-30T00:00:00-05:00"),
    ).toMatchObject({ outcome: "already_on_calendar", eventId: added.eventId });
    if (!added.record) throw new Error("Missing record");
    expect(await agent.undo(context, added.record.id)).toMatchObject({ status: "undone" });
  });
});
