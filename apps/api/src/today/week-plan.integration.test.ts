import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  automationHostSchedules,
  calendarAccounts,
  calendarEvents,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  nativePushEvents,
  reminders,
  taskLists,
  users,
  weekPlans,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type AccessScope,
  coordinatorHostScopes,
  type ScheduleProposal,
  type WeekPlan,
  type WeekTaskPicks,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createCalendarService } from "../calendar/service.js";
import { errorResponse } from "../errors.js";
import { registerScheduleProposals } from "../routes/schedule-proposals.js";
import { scheduleSessionFixture } from "../routes/schedule-session.fixture.js";
import { registerWeekPlanRoutes } from "../routes/week-plan.js";
import { createTaskService } from "../tasks/service.js";
import type { AppEnv, Principal } from "../types.js";
import { createWeekPlanService } from "./week-plan-service.js";

const root = "/v1/today/week-plan";
const weekOf = "2026-03-02";
/** Sunday 1 PM in New York, before the week of March 2. */
const sunday = new Date("2026-03-01T18:00:00Z");
/** Minutes after 9 AM on that Monday. */
const at = (minutes: number) => new Date(Date.parse("2026-03-02T14:00:00Z") + minutes * 60_000);
const DAY = 24 * 60;

describe("the Sunday plan", () => {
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

  async function fixture() {
    const { db } = database;
    const userId = randomUUID();
    const accountId = randomUUID();
    const calendarId = randomUUID();
    const listId = randomUUID();
    const state = { now: sunday, picks: null as WeekTaskPicks | null };
    const now = () => state.now;
    await db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Owner",
      passwordHash: "unused",
      planningTimezone: "America/New_York",
      workdayStartMinute: 9 * 60,
    });
    await db
      .insert(calendarAccounts)
      .values({ id: accountId, userId, provider: "local", label: "Local", email: "a@example.com" });
    await db.insert(calendars).values({
      id: calendarId,
      userId,
      accountId,
      provider: "local",
      timezone: "America/New_York",
      name: "Home",
    });
    await db
      .insert(taskLists)
      .values({ id: listId, userId, name: "Tasks", normalizedName: "tasks" });
    let order = 0;
    const task = async (title: string, values: Partial<typeof reminders.$inferInsert> = {}) => {
      const id = randomUUID();
      order += 1;
      await db.insert(reminders).values({
        id,
        userId,
        kind: "task",
        taskListId: listId,
        title,
        taskRevision: 1,
        taskLifecycle: "open",
        estimateMinutes: 60,
        createdAt: new Date(Date.parse("2026-02-01T17:00:00Z") + order * 60_000),
        ...values,
      });
      return id;
    };
    const event = (from: number, to: number) =>
      db.insert(calendarEvents).values({
        userId,
        calendarId,
        provider: "local",
        title: "Meeting",
        timezone: "America/New_York",
        startsAt: at(from),
        endsAt: at(to),
      });
    const person: Principal = {
      actorType: "user",
      userId,
      actorId: userId,
      scopes: new Set<AccessScope>([
        "today:read",
        "today:publish",
        "tasks:read",
        "tasks:write",
        "calendar:read",
        "calendar:write",
      ]),
    };
    let principal = person;
    const app = new Hono<AppEnv>();
    const withSession = scheduleSessionFixture(db);
    app.use("*", async (c, next) => {
      c.set("principal", principal.actorType === "user" ? await withSession(principal) : principal);
      c.set("requestId", "week-plan");
      await next();
    });
    app.onError(errorResponse);
    const rejectProvider = async () => {
      throw new Error("No provider call belongs in a plan.");
    };
    registerScheduleProposals(app, {
      db,
      now,
      tasks: createTaskService({ db, now, movePreviewSecret: "test" }),
      calendar: createCalendarService({
        db,
        now,
        connectedEvents: { create: rejectProvider, delete: rejectProvider, update: rejectProvider },
      }),
    });
    registerWeekPlanRoutes(app, {
      plans: createWeekPlanService({ db, now, weekPicks: async () => state.picks }),
      mutationContext: (c) => ({ principal: c.get("principal"), requestId: c.get("requestId") }),
    });
    const send = async (path: string, body?: unknown, method = "POST") => {
      const response = await app.request(
        path,
        body === undefined
          ? undefined
          : {
              method,
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      return { status: response.status, body: await response.json() };
    };
    const plan = async (path = root, body?: unknown, method?: string): Promise<WeekPlan> => {
      const response = await send(path, body, method);
      expect(response, JSON.stringify(response.body)).toMatchObject({ status: 200 });
      return response.body;
    };
    const prepare = (expectedRevision = 0, more: object = {}) =>
      plan(`${root}/prepare`, { weekOf, expectedRevision, ...more });
    const answer = (card: WeekPlan["cards"][number] | undefined, choice: "accept" | "decline") =>
      send(`/v1/decisions/schedule/tasks/${card?.id}/answer`, {
        choice,
        expectedRevision: card?.decisionRevision,
      });
    const queue = async () =>
      (await send("/v1/decisions/schedule/tasks")).body as ScheduleProposal[];
    return {
      db,
      userId,
      state,
      task,
      event,
      send,
      plan,
      prepare,
      answer,
      queue,
      person,
      as: (next: Principal) => {
        principal = next;
      },
    };
  }

  async function coordinator(f: Awaited<ReturnType<typeof fixture>>) {
    const tokenId = randomUUID();
    const connectionId = randomUUID();
    const scheduleId = randomUUID();
    await f.db.insert(accessTokens).values({
      id: tokenId,
      userId: f.userId,
      authorizationConnectionId: connectionId,
      name: "nohmi",
      tokenHash: randomUUID(),
      scopes: [...coordinatorHostScopes],
    });
    const createdAt = sunday.toISOString();
    await f.db.insert(automationHostSchedules).values({
      id: scheduleId,
      userId: f.userId,
      authorizationConnectionId: connectionId,
      schedule: {
        id: scheduleId,
        tenantAuthorizationConnectionId: connectionId,
        label: "nohmi",
        effectiveScopes: [...coordinatorHostScopes],
        version: 1,
        createdAt,
        updatedAt: createdAt,
        lastObservedAt: null,
        hostSurface: "claude_code_routine",
        hostAutomationId: "coordinator-hourly",
        trigger: {
          type: "scheduled",
          timeZone: "UTC",
          localTimes: Array.from(
            { length: 24 },
            (_, hour) => `${String(hour).padStart(2, "0")}:15`,
          ),
        },
        state: "active",
        nextExpectedAt: createdAt,
      },
    });
    const principal: Principal = {
      actorType: "agent",
      userId: f.userId,
      actorId: tokenId,
      authorizationConnectionId: connectionId,
      scopes: new Set<AccessScope>(coordinatorHostScopes),
    };
    return { principal, scheduleId };
  }

  it("plans by hand with no agent, in a fixed order with plain reasons", async () => {
    const f = await fixture();
    const later = await f.task("Someday");
    const high = await f.task("Call the bank", { priority: "high" });
    const due = await f.task("File the form", { dueAt: at(3 * DAY) });
    const overdue = await f.task("Renew passport", { dueAt: at(-10 * DAY) });
    const unknown = await f.task("Clean garage", { estimateMinutes: null });
    await f.task("Already timed", { scheduledAt: at(0) });
    await f.task("Chosen for a day", { taskWorkDay: "2026-03-04" });
    await f.task("Done", { taskLifecycle: "completed", completedAt: sunday });

    const before = await f.plan();
    expect(before).toMatchObject({
      weekOf,
      timezone: "America/New_York",
      revision: 0,
      skipped: false,
      automatic: true,
      due: true,
      prepared: null,
      pickedBy: "due_and_priority",
      calendarReady: true,
      cards: [],
      leftOut: [
        { taskId: unknown, title: "Clean garage", why: "needs_estimate", estimateMinutes: null },
      ],
    });
    expect(before.suggestions.map((row) => [row.taskId, row.reason])).toEqual([
      [overdue, "Was due Feb 20."],
      [due, "Due Thursday."],
      [high, "High priority."],
      [later, "On your list since Feb 1."],
    ]);
    // The 9 AM start is taken by the task that already has a time.
    expect(before.suggestions[0]?.startsAt).toBe(at(60).toISOString());

    const after = await f.prepare();
    expect(after).toMatchObject({
      revision: 1,
      due: false,
      prepared: { by: "person", at: sunday.toISOString() },
      suggestions: [],
    });
    expect(after.cards).toHaveLength(4);
    expect(after.cards.every((card) => card.status === "pending")).toBe(true);
    const queue = await f.queue();
    expect(queue.map((card) => card.id)).toEqual(
      before.suggestions.map((row) => after.cards.find((card) => card.taskId === row.taskId)?.id),
    );
    expect(queue[0]).toMatchObject({ weekOf, title: "Renew passport", workspace: "tasks" });
    // Nothing is scheduled and nothing is sent.
    const [untouched] = await f.db.select().from(reminders).where(eq(reminders.id, due));
    expect(untouched).toMatchObject({ scheduledAt: null, taskRevision: 1 });
    expect(
      await f.db.select().from(nativePushEvents).where(eq(nativePushEvents.userId, f.userId)),
    ).toEqual([]);
    expect(
      await f.db.select().from(auditEvents).where(eq(auditEvents.action, "week_plan.prepared")),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: f.userId, after: { weekOf, cards: 4 } }),
      ]),
    );
  });

  it("asks at most seven cards a week, counting the ones already answered", async () => {
    const f = await fixture();
    for (let index = 0; index < 10; index++) await f.task(`Task ${index}`, { estimateMinutes: 30 });
    const first = await f.prepare();
    expect(first.cards).toHaveLength(7);
    expect(first.leftOut.map((row) => row.why)).toEqual(["week_full", "week_full", "week_full"]);
    expect((await f.answer(first.cards[0], "accept")).status).toBe(200);
    expect((await f.answer(first.cards[1], "decline")).status).toBe(200);
    const again = await f.prepare(1);
    expect(again.cards).toHaveLength(7);
    expect(again.cards.map((card) => card.status).sort()).toEqual([
      "accepted",
      "declined",
      ...Array(5).fill("pending"),
    ]);
    expect(again.suggestions).toEqual([]);
  });

  it("uses at most half the free time and never a busy hour", async () => {
    const f = await fixture();
    // Only Monday 9 AM to 1 PM is free: two of four hours can be planned.
    await f.event(4 * 60, 7 * DAY);
    for (const title of ["One", "Two", "Three"]) await f.task(title);
    const plan = await f.prepare();
    expect(plan.cards.map((card) => [card.startsAt, card.endsAt])).toEqual([
      [at(0).toISOString(), at(60).toISOString()],
      [at(60).toISOString(), at(120).toISOString()],
    ]);
    expect(plan.leftOut).toMatchObject([{ title: "Three", why: "week_full" }]);
  });

  it("schedules on yes, refuses a time that filled up, and reopens on Undo", async () => {
    const f = await fixture();
    const first = await f.task("First");
    await f.task("Second");
    const { cards } = await f.prepare();
    const yes = cards.find((card) => card.taskId === first);
    const other = cards.find((card) => card.taskId !== first);
    expect((await f.answer(yes, "accept")).body).toMatchObject({ status: "accepted" });
    const [scheduled] = await f.db.select().from(reminders).where(eq(reminders.id, first));
    expect(scheduled?.scheduledAt?.toISOString()).toBe(yes?.startsAt);
    const undone = await f.send(`/v1/decisions/schedule/tasks/${yes?.id}/undo`, {
      expectedRevision: "2",
    });
    expect(undone.body).toMatchObject({ status: "pending" });
    expect((await f.plan()).cards.map((card) => card.status)).toEqual(["pending", "pending"]);

    const start = (Date.parse(other?.startsAt ?? "") - at(0).getTime()) / 60_000;
    await f.event(start + 30, start + 90);
    expect(await f.answer(other, "accept")).toMatchObject({
      status: 409,
      body: { error: { message: "That time is no longer free. Plan the week again." } },
    });
    const now = await f.plan();
    expect(now.cards).toHaveLength(1);
    // The task can be asked again at a time that is free.
    expect(now.suggestions).toMatchObject([{ title: "Second" }]);
    expect((await f.prepare(1)).cards).toHaveLength(2);
  });

  it("hides a skipped week's cards and brings them back", async () => {
    const f = await fixture();
    await f.task("First");
    const { cards } = await f.prepare();
    const skip = { weekOf, expectedRevision: 1, skipped: true };
    expect(await f.plan(`${root}/skip`, skip)).toMatchObject({ skipped: true, revision: 2 });
    // A lost response can be sent again.
    expect(await f.plan(`${root}/skip`, skip)).toMatchObject({ skipped: true, revision: 2 });
    expect(await f.queue()).toEqual([]);
    expect((await f.answer(cards[0], "accept")).status).toBe(409);
    expect((await f.send(`${root}/prepare`, { weekOf, expectedRevision: 2 })).status).toBe(409);
    expect((await f.send(`${root}/skip`, { ...skip, skipped: false })).status).toBe(409);
    expect(
      await f.plan(`${root}/skip`, { weekOf, expectedRevision: 2, skipped: false }),
    ).toMatchObject({ skipped: false, revision: 3, cards });
    expect(await f.queue()).toHaveLength(1);
  });

  it("offers no time while a calendar is out of date", async () => {
    const f = await fixture();
    const taskId = await f.task("First");
    await f.db.insert(calendarAccounts).values({
      userId: f.userId,
      provider: "google",
      label: "Work",
      email: "work@example.com",
      syncStatus: "error",
    });
    const plan = await f.plan();
    expect(plan).toMatchObject({
      calendarReady: false,
      suggestions: [],
      leftOut: [{ taskId, why: "calendar_unavailable" }],
    });
    expect((await f.send(`${root}/prepare`, { weekOf, expectedRevision: 0 })).status).toBe(409);
  });

  it("uses the Tasks agent's picks and a chosen order", async () => {
    const f = await fixture();
    const [a, b] = [await f.task("A"), await f.task("B")];
    await f.task("Not picked");
    const pick = (taskId: string, title: string) => ({
      taskId,
      title,
      reason: `Pick ${title}`,
      dueAt: null,
      scheduledAt: null,
      priority: "medium" as const,
      taskRevision: 1,
      readinessRevision: null,
      estimateMinutes: 60,
    });
    f.state.picks = {
      weekOf,
      pickId: randomUUID(),
      pickRevision: 1,
      pickedAt: sunday.toISOString(),
      pickedBy: null,
      picks: [pick(a, "A"), pick(b, "B"), pick(randomUUID(), "Someone else's")],
    };
    expect(await f.plan()).toMatchObject({
      pickedBy: "tasks_agent",
      suggestions: [{ title: "A" }, { title: "B" }],
    });
    expect(
      (
        await f.send(`${root}/prepare`, {
          weekOf,
          expectedRevision: 0,
          picks: [{ taskId: randomUUID() }],
        })
      ).status,
    ).toBe(409);
    const plan = await f.prepare(0, { picks: [{ taskId: b, reason: "Before the trip." }] });
    expect(plan.cards).toMatchObject([
      { taskId: b, reason: "Before the trip.", startsAt: at(0).toISOString() },
    ]);
  });

  it("lets the coordinator prepare once, only when due and allowed", async () => {
    const f = await fixture();
    const first = await f.task("First", { estimateMinutes: null });
    const agent = await coordinator(f);
    f.as(agent.principal);
    const input = { weekOf, expectedRevision: 0, scheduleId: agent.scheduleId };
    const status = async (body: object) => (await f.send(`${root}/prepare`, body)).status;
    expect(await status({ weekOf, expectedRevision: 0 })).toBe(403);
    expect(await status({ ...input, scheduleId: randomUUID() })).toBe(403);
    expect((await f.send(`${root}/automatic`, { automatic: false }, "PATCH")).status).toBe(403);
    expect(
      (await f.send(`${root}/skip`, { weekOf, expectedRevision: 0, skipped: true })).status,
    ).toBe(403);
    f.state.now = new Date("2026-03-01T15:00:00Z");
    expect(await status(input)).toBe(409);
    f.state.now = sunday;
    f.as(f.person);
    expect(await f.plan(`${root}/automatic`, { automatic: false }, "PATCH")).toMatchObject({
      automatic: false,
      due: false,
    });
    f.as(agent.principal);
    expect(await status(input)).toBe(409);
    f.as(f.person);
    await f.plan(`${root}/automatic`, { automatic: true }, "PATCH");
    f.as(agent.principal);
    // With no task ready for a time, the week stays due instead of being used up.
    expect(await f.prepare(0, { scheduleId: agent.scheduleId })).toMatchObject({
      prepared: null,
      due: true,
      cards: [],
      leftOut: [{ title: "First", why: "needs_estimate" }],
    });
    await f.db.update(reminders).set({ estimateMinutes: 30 }).where(eq(reminders.id, first));
    const prepared = await f.prepare(0, { scheduleId: agent.scheduleId });
    expect(prepared.prepared).toMatchObject({ by: "agent" });
    await f.task("Added later");
    // The next hourly run changes nothing.
    expect((await f.prepare(0, { scheduleId: agent.scheduleId })).cards).toEqual(prepared.cards);
    f.as(f.person);
    expect(await status(input)).toBe(403);
    expect((await f.prepare(1)).cards).toHaveLength(2);
  });

  it("serializes two clients and refuses other weeks", async () => {
    const f = await fixture();
    await f.task("First");
    const body = { weekOf, expectedRevision: 0 };
    const both = await Promise.all([
      f.send(`${root}/prepare`, body),
      f.send(`${root}/prepare`, body),
    ]);
    expect(both.map((response) => response.status).sort()).toEqual([200, 409]);
    expect(
      await f.db
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.userId, f.userId)),
    ).toHaveLength(1);
    expect(
      await f.db
        .select()
        .from(weekPlans)
        .where(and(eq(weekPlans.userId, f.userId), eq(weekPlans.weekOf, weekOf))),
    ).toHaveLength(1);
    for (const other of ["2026-03-09", "2026-03-03"])
      expect((await f.send(`${root}?weekOf=${other}`)).status).toBe(400);
  });
});
