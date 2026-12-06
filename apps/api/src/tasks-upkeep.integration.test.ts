import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { AccessScope, ScheduleProposal } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { createCalendarService } from "./calendar-service.js";
import { errorResponse } from "./errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "./qa-fixtures.js";
import { registerScheduleProposals } from "./routes/schedule-proposals.js";
import { hashToken } from "./security.js";
import { freeMinutesThisWeek } from "./task-planning.js";
import { createTaskService } from "./task-service.js";
import { createTasksHostService } from "./tasks-host-service.js";
import type { AppEnv, Principal } from "./types.js";

describe.sequential("Tasks upkeep", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const at = new Date("2026-12-06T15:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("registers a Tasks agent only from its own connection and lets only the owner disconnect it", async () => {
    const userId = randomUUID(),
      connectionId = randomUUID(),
      actorId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    await database.db.insert(accessTokens).values({
      id: actorId,
      userId,
      authorizationConnectionId: connectionId,
      name: "Claude Code",
      tokenHash: hashToken(actorId),
      scopes: ["tasks:read", "today:publish"],
    });
    const hosts = createTasksHostService(database.db, () => at);
    const human: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
    };
    const agent: Principal = {
      userId,
      actorId,
      actorType: "agent",
      authorizationConnectionId: connectionId,
      scopes: new Set<AccessScope>(["tasks:read", "today:publish"]),
    };
    const input = {
      hostSurface: "claude_code_routine" as const,
      hostAutomationId: "routine-1",
      trigger: { type: "scheduled" as const, localTimes: ["08:00"], timeZone: "America/Chicago" },
    };

    // No agent yet: the owner sees install instructions and no host.
    expect(await hosts.setup(human)).toMatchObject({ schedules: [] });
    await expect(hosts.register(human, input, "owner")).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      hosts.register({ ...agent, scopes: new Set<AccessScope>(["tasks:read"]) }, input, "narrow"),
    ).rejects.toMatchObject({ code: "forbidden" });

    const registered = await hosts.register(agent, input, "register");
    expect(registered.schedule).toMatchObject({
      state: "active",
      label: "Tasks upkeep",
      effectiveScopes: ["tasks:read", "today:publish"],
    });
    expect(registered.bootstrap).toContain("propose_schedule_decision");
    expect(registered.bootstrap).toContain("Never reprioritize, reschedule");
    // Repeating the same registration is idempotent; a different cadence is a conflict.
    expect((await hosts.register(agent, input, "again")).schedule.id).toBe(registered.schedule.id);
    await expect(
      hosts.register(
        agent,
        { ...input, trigger: { ...input.trigger, localTimes: ["09:00"] } },
        "changed",
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await hosts.setup(human)).schedules).toEqual([
      expect.objectContaining({ id: registered.schedule.id, state: "active" }),
    ]);

    // A revoked grant reads as revoked, so agent surfaces disappear with it.
    await database.db
      .update(accessTokens)
      .set({ revokedAt: at })
      .where(eq(accessTokens.id, actorId));
    expect((await hosts.setup(human)).schedules).toEqual([
      expect.objectContaining({ state: "revoked" }),
    ]);
    await database.db
      .update(accessTokens)
      .set({ revokedAt: null })
      .where(eq(accessTokens.id, actorId));

    await expect(
      hosts.cancel(agent, registered.schedule.id, registered.schedule.version, "agent"),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(hosts.cancel(human, registered.schedule.id, 99, "stale")).rejects.toMatchObject({
      code: "conflict",
    });
    const cancelled = await hosts.cancel(human, registered.schedule.id, 1, "disconnect");
    expect(cancelled.schedule).toMatchObject({ state: "revoked", version: 2 });
    expect(await hosts.cancel(human, registered.schedule.id, 1, "repeat")).toEqual(cancelled);
    expect(
      (await database.db.select().from(auditEvents).where(eq(auditEvents.userId, userId))).map(
        (event) => event.action,
      ),
    ).toEqual(["tasks.host.register", "tasks.host.disconnect"]);
  });

  it("undoes a skipped or accepted Tasks decision, refuses once the task moved on, and only offers free time", async () => {
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts });
    const owner = accounts[0]?.id;
    if (!owner) throw Error("Missing demo account");
    // A mutable scope set, so the test can withdraw access part-way through.
    const principal = {
      actorType: "user" as const,
      userId: owner,
      actorId: owner,
      scopes: new Set<AccessScope>([
        "tasks:read",
        "tasks:write",
        "calendar:read",
        "calendar:write",
        "today:publish",
      ]),
    };
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "undo");
      await next();
    });
    app.onError(errorResponse);
    const reject = async () => {
      throw Error("Provider calls are outside this flow.");
    };
    const calendar = createCalendarService({
      db: database.db,
      now: () => new Date(),
      connectedEvents: { create: reject, delete: reject, update: reject },
    });
    const tasks = createTaskService({
      db: database.db,
      now: () => new Date(),
      movePreviewSecret: "x",
    });
    registerScheduleProposals(app, { db: database.db, tasks, calendar, now: () => at });
    const request = (path: string, body?: unknown) =>
      app.request(`/v1/decisions/schedule/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const [seeded] = (await (await request("tasks")).json()) as ScheduleProposal[];
    if (!seeded) throw Error("Missing Tasks proposal");
    const before = await tasks.get(seeded.sourceId, owner);

    // Skip, then Undo: the card is back and nothing changed on the task.
    expect((await request(`tasks/${seeded.id}/answer`, { choice: "decline" })).status).toBe(200);
    const reopened = await request(`tasks/${seeded.id}/undo`, {});
    expect(reopened.status).toBe(200);
    expect(await reopened.json()).toMatchObject({ status: "pending" });
    expect((await tasks.get(seeded.sourceId, owner)).revision).toBe(before.revision);

    // Accept, then Undo: the task's reserved time is back and the card can be answered again.
    expect((await request(`tasks/${seeded.id}/answer`, { choice: "accept" })).status).toBe(200);
    expect((await tasks.get(seeded.sourceId, owner)).scheduledAt).toBe(seeded.scheduledAt);
    // The accepted slot is held on the person's local nohmi tasks calendar, nowhere else.
    const holds = () =>
      database.db
        .select({ event: calendarEvents, calendar: calendars })
        .from(calendarEvents)
        .innerJoin(calendars, eq(calendars.id, calendarEvents.calendarId))
        .where(sql`${calendarEvents.raw}->'nohmiTaskHold'->>'taskId' = ${seeded.sourceId}`);
    const [held] = await holds();
    expect(held?.calendar).toMatchObject({ name: "nohmi tasks", provider: "local" });
    expect(held?.event).toMatchObject({
      provider: "local",
      remoteEventId: null,
      deletedAt: null,
      startsAt: new Date(seeded.scheduledAt),
    });
    expect(await (await request(`tasks/${seeded.id}`)).json()).toMatchObject({
      holdEventId: held?.event.id,
    });
    const undone = await request(`tasks/${seeded.id}/undo`, {});
    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({ status: "pending" });
    // Undo takes the hold away too.
    expect((await holds()).every(({ event }) => event.deletedAt !== null)).toBe(true);
    expect((await tasks.get(seeded.sourceId, owner)).scheduledAt).toBe(before.scheduledAt);
    expect(
      ((await (await request("tasks")).json()) as ScheduleProposal[]).map((p) => p.id),
    ).toContain(seeded.id);

    // Accept again, then change the task elsewhere: Undo refuses and changes nothing.
    expect((await request(`tasks/${seeded.id}/answer`, { choice: "accept" })).status).toBe(200);
    const accepted = await tasks.get(seeded.sourceId, owner);
    await tasks.update(
      seeded.sourceId,
      { scheduledAt: "2026-12-24T15:00:00.000Z", expectedRevision: accepted.revision },
      { principal, requestId: "elsewhere" },
    );
    expect((await request(`tasks/${seeded.id}/undo`, {})).status).toBe(409);
    expect((await tasks.get(seeded.sourceId, owner)).scheduledAt).toBe("2026-12-24T15:00:00.000Z");

    // A Tasks proposal is a task and a free slot on the person's calendars, checked when it is
    // proposed and again when it is accepted. All-day, free and cancelled events do not block.
    const [own] = await database.db
      .select({ id: calendars.id })
      .from(calendars)
      .where(eq(calendars.userId, owner));
    if (!own) throw Error("Missing calendar");
    const event = (
      title: string,
      startsAt: string,
      endsAt: string,
      patch: Partial<typeof calendarEvents.$inferInsert> = {},
    ): typeof calendarEvents.$inferInsert => ({
      id: randomUUID(),
      userId: owner,
      calendarId: own.id,
      title,
      startsAt: new Date(startsAt),
      endsAt: new Date(endsAt),
      timezone: "UTC",
      provider: "local",
      status: "confirmed",
      transparency: "busy",
      visibility: "private",
      ...patch,
    });
    await database.db.insert(calendarEvents).values([
      event("Dentist", "2027-01-05T15:00:00Z", "2027-01-05T16:00:00Z"),
      event("Holiday", "2027-01-06T00:00:00Z", "2027-01-07T00:00:00Z", { allDay: true }),
      event("Maybe", "2027-01-07T15:00:00Z", "2027-01-07T16:00:00Z", { transparency: "free" }),
      event("Called off", "2027-01-08T15:00:00Z", "2027-01-08T16:00:00Z", {
        status: "cancelled",
      }),
    ]);
    const current = await tasks.get(seeded.sourceId, owner);
    const propose = (scheduledAt: string) =>
      request("tasks", {
        id: randomUUID(),
        workspace: "tasks",
        sourceId: seeded.sourceId,
        expectedSourceRevision: String(current.revision),
        scheduledAt,
        reason: "Free this morning.",
      });
    expect((await propose("2027-01-05T15:30:00Z")).status).toBe(409);
    expect((await propose("2027-01-05T14:50:00Z")).status).toBe(409);
    expect((await propose("2026-12-01T15:00:00Z")).status).toBe(400);
    for (const free of ["2027-01-06T15:00:00Z", "2027-01-07T15:00:00Z", "2027-01-08T15:00:00Z"])
      expect((await propose(free)).status).toBe(200);
    const slot = (await (await propose("2027-01-05T16:00:00Z")).json()) as ScheduleProposal;
    expect(slot.endsAt).toBe(
      new Date(
        Date.parse(slot.scheduledAt) + (current.estimateMinutes ?? 30) * 60_000,
      ).toISOString(),
    );
    // The slot filled up before the person said yes: nothing changes and the card goes stale.
    await database.db
      .insert(calendarEvents)
      .values(event("Call", "2027-01-05T16:00:00Z", "2027-01-05T16:15:00Z"));
    expect((await request(`tasks/${slot.id}/answer`, { choice: "accept" })).status).toBe(409);
    expect(await (await request(`tasks/${slot.id}`)).json()).toMatchObject({ status: "stale" });
    expect((await tasks.get(seeded.sourceId, owner)).scheduledAt).toBe(current.scheduledAt);

    // The plan stays small. This week's free waking time is cut to one gap three times the
    // task's estimate, so a plan may use at most half of it: one proposal fits, two do not.
    const latest = await tasks.get(seeded.sourceId, owner);
    const minutes = latest.estimateMinutes ?? 30;
    const gapStart = Date.parse("2026-12-08T18:00:00Z");
    const iso = (ms: number) => new Date(ms).toISOString();
    const week = [
      event("Booked", "2026-12-06T15:00:00Z", iso(gapStart)),
      event("Booked", iso(gapStart + 3 * minutes * 60_000), "2026-12-14T00:00:00Z"),
    ];
    // An event inside a booked stretch does not count twice.
    week.push(event("Overlap", "2026-12-07T15:00:00Z", "2026-12-07T16:00:00Z"));
    await database.db.insert(calendarEvents).values(week);
    expect(await freeMinutesThisWeek(database.db, owner, at)).toBe(3 * minutes);
    const proposeNow = (scheduledAt: string) =>
      request("tasks", {
        id: randomUUID(),
        workspace: "tasks",
        sourceId: seeded.sourceId,
        expectedSourceRevision: String(latest.revision),
        scheduledAt,
        reason: "The one free hour this week.",
      });
    expect((await proposeNow(iso(gapStart))).status).toBe(200);
    const overBudget = await proposeNow(iso(gapStart + minutes * 60_000));
    expect(overBudget.status).toBe(409);
    expect(await overBudget.text()).toContain("half of this week");
    await database.db
      .update(calendarEvents)
      .set({ deletedAt: at })
      .where(
        sql`${calendarEvents.id} IN (${sql.join(
          week.map((e) => sql`${e.id}`),
          sql`, `,
        )})`,
      );

    // And at most about seven cards wait at once.
    let refused: Response | undefined;
    for (let day = 10; day < 20 && !refused; day++) {
      const response = await proposeNow(`2027-01-${day}T15:00:00Z`);
      if (response.status !== 200) refused = response;
    }
    expect(refused?.status).toBe(409);
    expect(await refused?.text()).toContain("7 cards");
    expect(((await (await request("tasks")).json()) as ScheduleProposal[]).length).toBe(7);

    // Only Tasks decisions offer Undo, and only to a person with Tasks write access.
    expect((await request(`calendar/${seeded.id}/undo`, {})).status).toBe(400);
    principal.scopes.delete("tasks:write");
    expect((await request(`tasks/${seeded.id}/undo`, {})).status).toBe(403);
  });
});
