import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  calendarAccounts,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  habitAdjustments,
  migrateDatabase,
  reminders,
  taskLists,
  users,
} from "@personal-os/database";
import type { AccessScope, HabitList, TrackedHabit } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { createHabitService } from "../tasks/habit-service.js";
import { createTaskService } from "../tasks/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerHabitRoutes } from "./habits.js";
import { registerObservationRoutes } from "./observations.js";

const NY = "America/New_York";
const agentId = "a9e00000-0000-4000-8000-000000000001";
const all: AccessScope[] = ["tracking:read", "tracking:write", "tasks:write", "calendar:read"];

describe.sequential("habits", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = new Date("2026-12-14T15:00:00.000Z");

  async function person(name: string) {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: name,
        email: `${name}@example.test`,
        passwordHash: "unused",
        planningTimezone: NY,
      })
      .returning();
    if (!user) throw new Error("User was not created");
    return user.id;
  }
  function session(
    userId: string,
    actorType: Principal["actorType"] = "user",
    scopes: AccessScope[] = all,
  ) {
    const app = new Hono<AppEnv>();
    const actorId = actorType === "agent" ? agentId : userId;
    const principal: Principal = { userId, actorId, actorType, scopes: new Set(scopes) };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    const now = () => clock;
    const tasks = createTaskService({ db: database.db, movePreviewSecret: "secret", now });
    registerHabitRoutes({
      app,
      habits: createHabitService({ db: database.db, now, tasks }),
      mutationContext: () => ({ principal, requestId: randomUUID() }),
    });
    registerObservationRoutes(app, database.db);
    const send = async (method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    };
    const list = async () => (await send("GET", "/v1/habits")).body as HabitList;
    const create = async (input: Record<string, unknown> = {}) => {
      const result = await send("POST", "/v1/habits", {
        id: randomUUID(),
        name: "Walk",
        daysPerWeek: 3,
        ...input,
      });
      expect(result.status, JSON.stringify(result.body)).toBe(201);
      return result.body.habit as TrackedHabit;
    };
    const log = (id: string, date: string, value: unknown = true, entryId = randomUUID()) =>
      send("POST", `/v1/habits/${id}/check-ins`, { entryId, date, value });
    return { send, list, create, log };
  }
  async function localCalendar(userId: string) {
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        userId,
        provider: "local",
        label: "Local",
      })
      .returning();
    if (!account) throw new Error("Account was not created");
    await database.db.insert(calendars).values({
      userId,
      accountId: account.id,
      provider: "local",
      timezone: NY,
      name: "Local",
      isPrimary: true,
    });
  }

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("counts one day once, keeps open days unjudged and undoes a check-in", async () => {
    const own = session(await person("counts"));
    clock = new Date("2026-12-15T15:00:00.000Z");
    const id = randomUUID();
    const habit = await own.create({ id });
    expect((await own.create({ id })).id).toBe(habit.id);
    expect((await own.list()).habits).toHaveLength(1);
    expect(habit.week).toMatchObject({ start: "2026-12-14", completed: 0 });
    expect(habit.week.days.map((day) => day.state)).toEqual([
      ...["open", "open"],
      ...Array(5).fill("upcoming"),
    ]);

    const entryId = randomUUID();
    await own.log(id, "2026-12-15", true, entryId);
    await own.log(id, "2026-12-15", true, entryId);
    const second = await own.log(id, "2026-12-15");
    expect(second.body.habit.week).toMatchObject({ completed: 1 });
    expect(second.body.habit.week.days[1].entries).toHaveLength(1);
    expect((await own.log(id, "2026-12-14")).body.habit.week.completed).toBe(2);
    for (const [date, value] of [
      ["2026-12-16", true],
      ["2026-12-13", true],
      ["2026-12-15", 4],
    ])
      expect((await own.log(id, String(date), value)).status).toBe(400);

    const [entry] = second.body.habit.week.days[1].entries;
    await own.send("POST", "/v1/observations/trash", {
      id: entry.id,
      requestId: randomUUID(),
      expectedRevision: entry.revision,
    });
    const [after] = (await own.list()).habits;
    expect(after?.week.completed).toBe(1);
    expect(after?.week.days[1]?.state).toBe("open");
    // The day can be logged again after an Undo.
    expect((await own.log(id, "2026-12-15")).body.habit.week.completed).toBe(2);
  });

  it("adds amounts to a day without counting the day twice", async () => {
    const own = session(await person("amounts"));
    clock = new Date("2026-12-15T15:00:00.000Z");
    const habit = await own.create({ name: "Read", kind: "duration" });
    expect(habit.unit).toBe("minutes");
    await own.log(habit.id, "2026-12-15", 20);
    const { body } = await own.log(habit.id, "2026-12-15", 15);
    expect(body.habit.week.completed).toBe(1);
    expect(
      body.habit.week.days[1].entries.map((entry: { value: number }) => entry.value).sort(),
    ).toEqual([15, 20]);
    expect((await own.log(habit.id, "2026-12-15", true)).status).toBe(400);
  });

  it("starts a new target next Monday and keeps past weeks on theirs", async () => {
    const own = session(await person("targets"));
    clock = new Date("2026-12-08T15:00:00.000Z");
    const habit = await own.create();
    const edit = async (change: Record<string, unknown>, expectedRevision: number) =>
      own.send("PATCH", `/v1/habits/${habit.id}`, { expectedRevision, ...change });
    // The first week has no result to protect, so a correction applies at once.
    expect((await edit({ daysPerWeek: 4 }, 1)).body.habit).toMatchObject({
      daysPerWeek: 4,
      nextDaysPerWeek: null,
    });
    clock = new Date("2026-12-15T15:00:00.000Z");
    expect((await edit({ daysPerWeek: 2 }, 2)).body.habit).toMatchObject({
      daysPerWeek: 4,
      nextDaysPerWeek: 2,
    });
    expect((await edit({ daysPerWeek: 5 }, 2)).status).toBe(409);
    expect((await edit({ daysPerWeek: 4 }, 3)).body.habit.nextDaysPerWeek).toBeNull();
    await edit({ daysPerWeek: 5 }, 4);
    clock = new Date("2026-12-22T15:00:00.000Z");
    expect((await own.list()).habits[0]).toMatchObject({ daysPerWeek: 5, nextDaysPerWeek: null });
  });

  it("keeps this week's days when the person changes time zone", async () => {
    const userId = await person("travel");
    const own = session(userId);
    clock = new Date("2026-12-15T04:30:00.000Z"); // Monday 11:30 PM in New York.
    const habit = await own.create();
    await own.log(habit.id, "2026-12-14");
    await database.db
      .update(users)
      .set({ planningTimezone: "Asia/Tokyo" })
      .where(eq(users.id, userId));
    clock = new Date("2026-12-15T20:00:00.000Z");
    const { body } = await own.log(habit.id, "2026-12-15");
    expect(body.habit.week).toMatchObject({ completed: 2, timeZone: NY });
    clock = new Date("2026-12-21T16:00:00.000Z");
    expect((await own.list()).habits[0]?.week).toMatchObject({
      start: "2026-12-21",
      timeZone: "Asia/Tokyo",
      completed: 0,
    });
  });

  it("suggests one free time a week, plans it once and never logs it", async () => {
    const userId = await person("slipping");
    const own = session(userId);
    await localCalendar(userId);
    clock = new Date("2026-12-08T15:00:00.000Z");
    const habit = await own.create();
    clock = new Date("2026-12-11T15:00:00.000Z");
    expect((await own.list()).suggestions).toEqual([]); // First week.
    clock = new Date("2026-12-15T15:00:00.000Z");
    expect((await own.list()).suggestions).toEqual([]); // Too early in the week.

    clock = new Date("2026-12-17T15:00:00.000Z");
    const [offer] = (await own.list()).suggestions;
    if (!offer) throw new Error("Expected a suggestion");
    expect(offer).toMatchObject({
      habitId: habit.id,
      completed: 0,
      daysPerWeek: 3,
      startsAt: "2026-12-17T23:00:00.000Z", // Thursday 6 PM in New York.
    });
    const answer = (answer: string, change = {}) =>
      own.send("POST", `/v1/habits/${habit.id}/suggestion`, {
        weekStart: offer.weekStart,
        evidence: offer.evidence,
        startsAt: offer.startsAt,
        answer,
        ...change,
      });
    expect((await answer("accepted", { evidence: "stale" })).status).toBe(409);

    const results = await Promise.all([answer("accepted"), answer("accepted")]);
    expect(results.some((result) => result.status === 200)).toBe(true);
    const planned = () => database.db.select().from(reminders).where(eq(reminders.userId, userId));
    expect(await planned()).toHaveLength(1);
    expect((await answer("dismissed")).status).toBe(409);
    const after = await own.list();
    expect(after.suggestions).toEqual([]);
    expect(after.habits[0]?.week.completed).toBe(0);

    await own.send("POST", `/v1/habits/${habit.id}/suggestion/undo`, {
      weekStart: offer.weekStart,
    });
    expect((await planned())[0]?.deletedAt).not.toBeNull();
    expect((await own.list()).suggestions).toHaveLength(1);

    expect((await answer("dismissed")).status).toBe(200);
    clock = new Date("2026-12-19T15:00:00.000Z");
    expect((await own.list()).suggestions).toEqual([]);
    expect(
      await database.db
        .select()
        .from(habitAdjustments)
        .where(eq(habitAdjustments.habitId, habit.id)),
    ).toHaveLength(1);
  });

  it("does not suggest a time without a certain calendar or while paused", async () => {
    const userId = await person("quiet");
    const own = session(userId);
    clock = new Date("2026-12-08T15:00:00.000Z");
    const habit = await own.create();
    clock = new Date("2026-12-17T15:00:00.000Z");
    expect((await own.list()).suggestions).toEqual([]);
    await localCalendar(userId);
    expect((await own.list()).suggestions).toHaveLength(1);
    await own.send("PATCH", `/v1/habits/${habit.id}`, { expectedRevision: 1, paused: true });
    expect((await own.list()).suggestions).toEqual([]);
  });

  it("offers behind habits different times, near when each was last done", async () => {
    const userId = await person("two-behind");
    const own = session(userId);
    await localCalendar(userId);
    clock = new Date("2026-12-08T15:00:00.000Z"); // Tuesday 10 AM in New York.
    const morning = await own.create({ name: "Stretch" });
    const evening = await own.create({ name: "Read" });
    const late = await own.create({ name: "Draw" });
    await own.log(morning.id, "2026-12-08");
    clock = new Date("2026-12-17T10:00:00.000Z");
    const { suggestions } = await own.list();
    const at = (id: string) => suggestions.find((item) => item.habitId === id)?.startsAt;
    expect(at(morning.id)).toBe("2026-12-17T15:00:00.000Z");
    expect(at(evening.id)).toBeDefined();
    expect(at(late.id)).toBeDefined();
    expect(new Set(suggestions.map((item) => item.startsAt)).size).toBe(3);
    // A suggested time says when the calendar is open, so an agent needs to read it.
    expect((await session(userId, "agent").list()).suggestions).toHaveLength(3);
    expect((await session(userId, "agent", ["tracking:read"]).list()).suggestions).toEqual([]);
  });

  it("keeps a suggestion clear of the person's own open plans and nobody else's", async () => {
    const userId = await person("planner");
    const guest = await person("guest");
    const own = session(userId);
    await localCalendar(userId);
    clock = new Date("2026-12-08T15:00:00.000Z");
    await own.create();
    clock = new Date("2026-12-17T15:00:00.000Z");
    const sixPm = "2026-12-17T23:00:00.000Z"; // The usual time, in New York.
    const offered = async () => (await own.list()).suggestions[0]?.startsAt;
    const plan = async (holder: string, values: Partial<typeof reminders.$inferInsert> = {}) => {
      const name = randomUUID();
      const [list] = await database.db
        .insert(taskLists)
        .values({ userId: holder, name, normalizedName: name })
        .returning();
      const [task] = await database.db
        .insert(reminders)
        .values({
          kind: "task",
          scheduledAt: new Date(sixPm),
          taskLifecycle: "open",
          taskListId: list?.id,
          taskRevision: 1,
          title: "Dinner",
          userId: holder,
          ...values,
        })
        .returning();
      return task?.id as string;
    };
    await plan(userId, { status: "cancelled", taskCancelledAt: clock, taskLifecycle: "cancelled" });
    // The time a guest set aside for a Task handed to them in this person's shared Project.
    await plan(userId, { assigneeUserId: guest });
    expect(await offered()).toBe(sixPm);
    // A Task handed to this person lives in the other account, but the time is theirs.
    const handed = await plan(guest, { assigneeUserId: userId });
    expect(await offered()).not.toBe(sixPm);
    await database.db.delete(reminders).where(eq(reminders.id, handed));
    await plan(userId);
    expect(await offered()).not.toBe(sixPm);
  });

  it("refuses a suggestion once its week is over, and has nothing to undo", async () => {
    const own = session(await person("late-answer"));
    clock = new Date("2026-12-08T15:00:00.000Z");
    const habit = await own.create();
    clock = new Date("2026-12-22T15:00:00.000Z");
    const late = await own.send("POST", `/v1/habits/${habit.id}/suggestion`, {
      weekStart: "2026-12-14",
      evidence: "old",
      startsAt: "2026-12-17T23:00:00.000Z",
      answer: "accepted",
    });
    expect(late.status).toBe(409);
    const undo = await own.send("POST", `/v1/habits/${habit.id}/suggestion/undo`, {
      weekStart: "2026-12-14",
    });
    expect(undo.status).toBeLessThan(300);
  });

  it("builds one habit on an existing tracker, and only on one that can repeat", async () => {
    const own = session(await person("tracker"));
    clock = new Date("2026-12-15T15:00:00.000Z");
    const tracker = async (name: string, kind: string, unit: string | null) =>
      (await own.send("POST", "/v1/trackers", { name, kind, unit, sensitive: false })).body.tracker
        .id as string;
    const miles = await tracker("Miles", "quantity", "miles");
    const habit = await own.create({ name: "Run", trackerId: miles });
    expect(habit).toMatchObject({ trackerId: miles, kind: "quantity", unit: "miles" });
    const attempt = async (trackerId: string) =>
      (
        await own.send("POST", "/v1/habits", {
          id: randomUUID(),
          name: "Again",
          daysPerWeek: 1,
          trackerId,
        })
      ).status;
    expect(await attempt(miles)).toBe(409);
    expect(await attempt(await tracker("Mood", "rating", null))).toBe(400);
    expect(await attempt(randomUUID())).toBe(404);
  });

  it("changes only the fields it is sent", async () => {
    const own = session(await person("edits"));
    clock = new Date("2026-12-15T15:00:00.000Z");
    const habit = await own.create({ cue: "After lunch" });
    const edit = async (change: Record<string, unknown>, expectedRevision: number) =>
      (await own.send("PATCH", `/v1/habits/${habit.id}`, { expectedRevision, ...change })).body
        .habit;
    expect(await edit({ name: "Long walk", sessionMinutes: 45 }, 1)).toMatchObject({
      name: "Long walk",
      cue: "After lunch",
      sessionMinutes: 45,
      daysPerWeek: 3,
    });
    expect(await edit({ cue: null }, 2)).toMatchObject({ name: "Long walk", cue: null });
    expect(await edit({ paused: true }, 3)).toMatchObject({ paused: true });
    expect(await edit({ paused: false }, 4)).toMatchObject({ paused: false });
  });

  it("lets an agent the person directs add, log, change and undo, under its own name", async () => {
    const userId = await person("directed");
    clock = new Date("2026-12-15T15:00:00.000Z");
    const agent = session(userId, "agent");
    const habit = await agent.create({ name: "Stretch" });
    const logged = await agent.log(habit.id, "2026-12-15");
    expect(logged.body.habit.week.completed).toBe(1);
    const [entry] = logged.body.habit.week.days[1].entries;
    const changed = await agent.send("PATCH", `/v1/habits/${habit.id}`, {
      expectedRevision: habit.revision,
      name: "Stretch and breathe",
    });
    expect(changed.body.habit.name).toBe("Stretch and breathe");
    const move = (kind: string, expectedRevision: number) =>
      agent.send("POST", `/v1/observations/${kind}`, {
        id: entry.id,
        requestId: randomUUID(),
        expectedRevision,
      });
    // Trash can be put back, so an agent may use it. Erasing cannot.
    expect((await move("erase", entry.revision)).status).toBe(403);
    expect((await move("trash", entry.revision)).status).toBe(200);
    expect((await session(userId).list()).habits[0]?.week.completed).toBe(0);
    const events = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, userId));
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining(["habit.created", "habit.logged", "habit.updated"]),
    );
    expect(events.every((event) => event.actorId === agentId)).toBe(true);
    // Yes to a suggestion plans a task, which needs Tasks.
    const answer = { weekStart: "2026-12-14", evidence: "x", startsAt: clock.toISOString() };
    const narrow = session(userId, "agent", ["tracking:read", "tracking:write"]);
    const path = `/v1/habits/${habit.id}/suggestion`;
    expect((await narrow.send("POST", path, { ...answer, answer: "accepted" })).status).toBe(403);
    expect((await narrow.send("POST", path, { ...answer, answer: "dismissed" })).status).toBe(200);
  });

  it("keeps private habits away from agents, and everything away from other people", async () => {
    const userId = await person("private");
    const own = session(userId);
    clock = new Date("2026-12-15T15:00:00.000Z");
    const shown = await own.create();
    const hidden = await own.create({ name: "Take meds", sensitive: true });
    const agent = session(userId, "agent");
    expect((await agent.list()).habits.map((habit) => habit.id)).toEqual([shown.id]);
    expect((await agent.log(hidden.id, "2026-12-15")).status).toBe(404);
    expect(
      (await agent.send("PATCH", `/v1/habits/${hidden.id}`, { expectedRevision: 1, name: "Meds" }))
        .status,
    ).toBe(404);
    expect(
      (
        await agent.send("POST", "/v1/habits", {
          id: randomUUID(),
          name: "Secret",
          daysPerWeek: 1,
          sensitive: true,
        })
      ).status,
    ).toBe(403);
    const reader = session(userId, "agent", ["tracking:read"]);
    expect((await reader.log(shown.id, "2026-12-15")).status).toBe(403);
    const other = session(await person("stranger"));
    expect((await other.list()).habits).toEqual([]);
    expect((await other.log(shown.id, "2026-12-15")).status).toBe(404);
    expect(
      (await other.send("POST", "/v1/habits", { id: shown.id, name: "Copy", daysPerWeek: 1 }))
        .status,
    ).toBe(409);
    const events = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, hidden.id));
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("Take meds");
  });

  it("archives a habit without losing it", async () => {
    const own = session(await person("archive"));
    clock = new Date("2026-12-15T15:00:00.000Z");
    const habit = await own.create();
    await own.send("PATCH", `/v1/habits/${habit.id}`, { expectedRevision: 1, archived: true });
    expect((await own.list()).habits[0]?.archived).toBe(true);
    expect((await own.log(habit.id, "2026-12-15")).status).toBe(409);
    await own.send("PATCH", `/v1/habits/${habit.id}`, { expectedRevision: 2, archived: false });
    expect((await own.log(habit.id, "2026-12-15")).status).toBe(200);
  });
});
