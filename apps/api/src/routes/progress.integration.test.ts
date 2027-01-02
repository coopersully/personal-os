import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  goals,
  mailHandledActions,
  mailMessages,
  mailRuleOverrides,
  mailThreads,
  migrateDatabase,
  notePages,
  noteVersions,
  reminders,
  ritualDefinitions,
  ritualOccurrences,
  taskLists,
  trackerDefinitions,
  users,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import {
  type AccessScope,
  type CalendarEvent,
  type FinanceMonths,
  type ProgressMeasureKey,
  type ProgressOverview,
  type ProgressRecords,
  progressWorkspaces,
  type RitualDefinition,
  type RitualOccurrence,
  type WorkspaceProgress,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { errorResponse } from "../errors.js";
import { createProgressService } from "../progress/progress-service.js";
import { createHabitService } from "../tasks/habit-service.js";
import { createTaskService } from "../tasks/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerHabitRoutes } from "./habits.js";
import { registerProgressRoutes } from "./progress.js";

const scopes: AccessScope[] = [
  "today:read",
  "tasks:read",
  "tasks:write",
  "tracking:read",
  "tracking:write",
  "goals:read",
  "mail:read",
  "calendar:read",
  "finances:read",
  "notes:read",
];
/** Saturday. The last finished week is December 21 to 27. */
const today = new Date("2027-01-02T17:00:00.000Z");
const day = (date: string, time = "15:00") => new Date(`${date}T${time}:00.000Z`);

describe.sequential("progress", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = today;
  let events: CalendarEvent[] = [];
  let months: Pick<FinanceMonths["months"][number], "month" | "state" | "totals">[] = [];
  let financeFails = false;
  let loading = false;

  async function person() {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Dana",
        email: `${randomUUID()}@example.test`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    if (!user) throw new Error("User was not created");
    const [list] = await database.db
      .insert(taskLists)
      .values({ userId: user.id, name: "Tasks", normalizedName: "tasks" })
      .returning();
    lists.set(user.id, list?.id as string);
    return user.id;
  }
  const failures: string[] = [];
  const lists = new Map<string, string>();
  function session(
    userId: string,
    actorType: Principal["actorType"] = "user",
    granted: AccessScope[] = scopes,
  ) {
    const app = new Hono<AppEnv>();
    const principal: Principal = {
      userId,
      actorId: actorType === "agent" ? "a9e00000-0000-4000-8000-000000000001" : userId,
      actorType,
      scopes: new Set(granted),
    };
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "request");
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
    registerProgressRoutes(app, {
      onFailure: (workspace) => failures.push(workspace),
      progress: createProgressService({
        db: database.db,
        listEvents: async () => events,
        months: {
          read: async () => {
            if (financeFails) throw new Error("bank");
            return { history: { from: null, loading }, months } as unknown as FinanceMonths;
          },
        },
        now,
      }),
    });
    const send = async <T>(method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      });
      return { status: response.status, body: (await response.json()) as T };
    };
    return {
      send,
      overview: () => send<ProgressOverview>("GET", "/v1/progress"),
      read: async (workspace: string) =>
        (await send<WorkspaceProgress>("GET", `/v1/progress/${workspace}`)).body,
      records: (workspace: string, measure: string, period: string) =>
        send<ProgressRecords>(
          "GET",
          `/v1/progress/${workspace}/records?measure=${measure}&period=${period}`,
        ),
    };
  }
  const values = (view: WorkspaceProgress, key: ProgressMeasureKey) =>
    view.measures.find((measure) => measure.key === key)?.values;
  const task = (userId: string, more: Partial<typeof reminders.$inferInsert> = {}) => ({
    userId,
    title: "Task",
    kind: "task" as const,
    taskLifecycle: "open" as const,
    taskListId: lists.get(userId) as string,
    taskRevision: 1,
    createdAt: day("2026-12-22"),
    ...more,
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(() => {
    clock = today;
    events = [];
    months = [];
    financeFails = false;
    failures.length = 0;
  });

  it("counts tasks by week, without repeats, and leaves weeks before the first task blank", async () => {
    const userId = await person();
    const other = await person();
    await database.db.insert(reminders).values([
      task(userId, { title: "First", createdAt: day("2026-10-06") }),
      task(userId, {
        title: "Done",
        completedAt: day("2026-12-23"),
        status: "completed",
        taskLifecycle: "completed",
      }),
      // Sunday 11 PM in New York is already Monday in UTC.
      task(userId, { title: "Sunday night", createdAt: new Date("2026-12-28T04:00:00.000Z") }),
      task(userId, { title: "This week", createdAt: day("2026-12-29") }),
      task(userId, {
        title: "Repeat",
        taskRecurrence: { frequency: "daily", interval: 1 } as never,
      }),
      task(userId, { title: "Trashed", deletedAt: day("2026-12-24") }),
      task(userId, {
        title: "A reminder",
        kind: "reminder",
        taskLifecycle: null,
        taskListId: null,
        taskRevision: null,
      }),
      task(other, { title: "Someone else’s" }),
    ]);
    const mine = session(userId);
    const view = await mine.read("tasks");
    expect(view.periods.at(-1)).toBe("2026-12-21");
    expect(values(view, "added")).toEqual([null, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(values(view, "finished")?.at(-1)).toBe(1);
    // "First" was added on October 6, so it is 60 days old in the week of November 30.
    expect(values(view, "old_open")).toEqual([null, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]);

    const added = await mine.records("tasks", "added", "2026-12-21");
    expect(added.body).toMatchObject({
      total: 2,
      records: [{ title: "Sunday night" }, { title: "Done" }],
    });
    expect(added.body.records[0]?.path).toMatch(/^\/tasks\?task=/);
    expect((await mine.records("tasks", "added", "2026-10-05")).status).toBe(404);
    expect((await mine.records("tasks", "filed", "2026-12-21")).status).toBe(404);
  });

  it("offers to sort old tasks, rests for four weeks, and shows that sorting helped", async () => {
    const userId = await person();
    await database.db.insert(reminders).values([
      ...Array.from({ length: 12 }, () => task(userId, { createdAt: day("2026-10-08") })),
      task(userId, { createdAt: day("2026-10-01") }),
      task(userId, {
        createdAt: day("2026-09-01"),
        taskCancelledAt: day("2026-10-02"),
        taskLifecycle: "cancelled",
        status: "cancelled",
      }),
    ]);
    const mine = session(userId);
    const view = await mine.read("tasks");
    expect(view).toMatchObject({
      state: "behind",
      title: "Old tasks are piling up",
      suggestion: { kind: "sort_old_tasks" },
    });
    expect(
      (await mine.send("PUT", "/v1/progress/rest", { kind: "sort_old_tasks", resting: true }))
        .status,
    ).toBe(200);
    await mine.send("PUT", "/v1/progress/rest", { kind: "sort_old_tasks", resting: true });
    expect(await mine.read("tasks")).toMatchObject({
      state: "behind",
      suggestion: null,
      putOff: true,
    });
    await database.db
      .update(workspaceDecisionDeferrals)
      .set({ planningDate: "2026-12-05" })
      .where(eq(workspaceDecisionDeferrals.userId, userId));
    expect((await mine.read("tasks")).suggestion).not.toBeNull();
    await mine.send("PUT", "/v1/progress/rest", { kind: "sort_old_tasks", resting: true });
    await mine.send("PUT", "/v1/progress/rest", { kind: "sort_old_tasks", resting: false });
    expect((await mine.read("tasks")).suggestion).not.toBeNull();
    const agent = session(userId, "agent");
    expect(
      (await agent.send("PUT", "/v1/progress/rest", { kind: "sort_old_tasks", resting: true }))
        .status,
    ).toBe(403);

    // Removing them today leaves last week's number as it was, and shows in the next one.
    await database.db
      .update(reminders)
      .set({ deletedAt: day("2026-12-29") })
      .where(eq(reminders.userId, userId));
    clock = new Date("2027-01-04T17:00:00.000Z");
    expect(values(await mine.read("tasks"), "old_open")?.slice(-2)).toEqual([13, 0]);
  });

  it("shows habits and rituals by week, and keeps a private one from agents", async () => {
    const userId = await person();
    const mine = session(userId);
    clock = new Date("2026-12-15T15:00:00.000Z");
    const create = async (name: string) =>
      (
        await mine.send<{ habit: { id: string; trackerId: string } }>("POST", "/v1/habits", {
          id: randomUUID(),
          name,
          daysPerWeek: 3,
        })
      ).body.habit;
    const walk = await create("Walk");
    clock = new Date("2026-12-15T15:01:00.000Z");
    const secret = await create("Private");
    for (const date of ["2026-12-14", "2026-12-15"])
      expect(
        (
          await mine.send("POST", `/v1/habits/${walk.id}/check-ins`, {
            entryId: randomUUID(),
            date,
            value: true,
          })
        ).status,
      ).toBeLessThan(300);
    clock = today;
    await database.db
      .update(trackerDefinitions)
      .set({ sensitive: true, historicalSensitive: true })
      .where(eq(trackerDefinitions.id, secret.trackerId));
    const ritualId = randomUUID();
    const definition = {
      id: ritualId,
      title: "Morning",
      trigger: "schedule",
    } as unknown as RitualDefinition;
    await database.db.insert(ritualDefinitions).values({
      id: ritualId,
      userId,
      data: definition,
    } as typeof ritualDefinitions.$inferInsert);
    const occurrence = (
      localDate: string,
      status: RitualOccurrence["status"],
      trigger = "schedule",
    ) => ({
      userId,
      ritualId,
      localDate,
      dueAt: day(localDate),
      data: {
        definition: { ...definition, trigger },
        status,
        localDate,
      } as unknown as RitualOccurrence,
    });
    await database.db
      .insert(ritualOccurrences)
      .values([
        occurrence("2026-12-21", "completed"),
        occurrence("2026-12-22", "missed"),
        occurrence("2026-12-23", "cancelled_configuration"),
        occurrence("2026-12-24", "completed", "event"),
      ]);
    await database.db.insert(goals).values([
      { userId, title: "Measured", measure: { kind: "count" } as never },
      { userId, title: "Late", targetDate: "2026-12-01" },
      { userId, title: "Later", targetDate: "2027-12-01" },
      { userId, title: "Done", status: "completed" },
    ]);

    const view = await mine.read("tasks");
    expect(view.habits?.map(({ name, kind }) => [name, kind])).toEqual([
      ["Walk", "habit"],
      ["Private", "habit"],
      ["Morning", "ritual"],
    ]);
    expect(view.habits?.[0]?.weeks.slice(-3)).toEqual([
      null,
      { done: 2, target: 3 },
      { done: 0, target: 3 },
    ]);
    expect(view.habits?.[2]?.weeks.slice(-2)).toEqual([null, { done: 1, target: 2 }]);
    expect(view.goals).toEqual({ active: 3, withoutMeasure: 2, pastDate: 1 });
    const agent = await session(userId, "agent").read("tasks");
    expect(agent.habits?.map(({ name }) => name)).toEqual(["Walk", "Morning"]);
    expect(await session(userId, "agent", ["tasks:read"]).read("tasks")).toMatchObject({
      habits: null,
      goals: null,
    });
  });

  it("measures how long people wait for a reply, and what was filed and moved back", async () => {
    const userId = await person();
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({
        userId,
        provider: "google",
        email: "Dana@example.test",
        label: "Dana",
        mailEnabled: true,
      } as typeof calendarAccounts.$inferInsert)
      .returning();
    const thread = async (subject: string) => {
      const [row] = await database.db
        .insert(mailThreads)
        .values({
          userId,
          accountId: account?.id as string,
          provider: "google",
          remoteThreadId: randomUUID(),
          subject,
          snippet: "",
          bodyText: "",
          from: { address: "sam@example.test", name: "Sam" },
          receivedAt: day("2026-10-01"),
        } as typeof mailThreads.$inferInsert)
        .returning();
      return row?.id as string;
    };
    const message = (threadId: string, address: string, receivedAt: Date) => ({
      threadId,
      remoteMessageId: randomUUID(),
      bodyText: "",
      from: { address, name: null } as never,
      receivedAt,
    });
    const lease = await thread("Lease");
    const receipt = await thread("Receipt");
    await database.db.insert(mailMessages).values([
      // Two messages, one wait: it is counted from the first.
      message(lease, "sam@example.test", day("2026-12-21", "15:00")),
      message(lease, "sam@example.test", day("2026-12-21", "20:00")),
      message(lease, "dana@example.test", day("2026-12-22", "15:00")),
      // Nobody was waiting for a second message in a row.
      message(lease, "dana@example.test", day("2026-12-22", "16:00")),
      message(receipt, "no-reply@example.test", day("2026-12-22")),
      message(receipt, "dana@example.test", day("2026-12-23")),
    ]);
    await database.db.insert(mailHandledActions).values([
      { userId, threadId: lease, kind: "archived", handledAt: day("2026-12-22") },
      {
        userId,
        threadId: receipt,
        kind: "archived",
        handledAt: day("2026-12-23"),
        undoneAt: day("2026-12-24"),
      },
      { userId, threadId: receipt, kind: "snoozed", handledAt: day("2026-12-23") },
    ]);
    const mine = session(userId);
    const view = await mine.read("mail");
    expect(values(view, "reply_hours")).toEqual([...Array(11).fill(null), 24]);
    expect(values(view, "filed")).toEqual([...Array(11).fill(null), null]);
    clock = new Date("2027-01-04T17:00:00.000Z");
    await database.db
      .insert(mailHandledActions)
      .values({ userId, threadId: lease, kind: "archived", handledAt: day("2026-12-01") });
    expect(values(await mine.read("mail"), "filed")?.slice(-2)).toEqual([2, 0]);
    expect(values(await mine.read("mail"), "moved_back")?.slice(-2)).toEqual([1, 0]);
    // Taken back in a later week than it was filed, and one a rule had put away.
    await database.db.insert(mailHandledActions).values({
      userId,
      threadId: receipt,
      kind: "archived",
      handledAt: day("2026-09-01"),
      undoneAt: day("2026-12-29"),
    });
    await database.db
      .insert(mailRuleOverrides)
      .values({ userId, threadId: lease, keptAt: day("2026-12-30") });
    expect(values(await mine.read("mail"), "moved_back")?.slice(-2)).toEqual([1, 2]);
    expect(
      (await mine.records("mail", "moved_back", "2026-12-28")).body.records.map(
        ({ title }) => title,
      ),
    ).toEqual(expect.arrayContaining(["Lease", "Receipt"]));
    expect((await mine.records("mail", "reply_hours", "2026-12-21")).body.records).toMatchObject([
      { title: "Lease", path: `/mail?thread=${lease}` },
    ]);
  });

  it("reads time with people, free evenings and clashes from the calendar", async () => {
    const userId = await person();
    await database.db.insert(calendarAccounts).values({
      userId,
      provider: "google",
      email: "dana@example.test",
      label: "Dana",
    } as typeof calendarAccounts.$inferInsert);
    const event = (
      title: string,
      startsAt: string,
      endsAt: string,
      more: Partial<CalendarEvent> = {},
    ) =>
      ({
        id: randomUUID(),
        title,
        startsAt: `${startsAt}:00.000Z`,
        endsAt: `${endsAt}:00.000Z`,
        allDay: false,
        status: "confirmed",
        recurrence: [],
        attendees: [],
        location: null,
        conferenceUrl: null,
        ...more,
      }) as unknown as CalendarEvent;
    const guest = (email: string, response = "accepted") =>
      ({ email, name: null, response, isOrganizer: false }) as never;
    const sam = { attendees: [guest("dana@example.test"), guest("sam@example.test")] };
    events = [
      event("Kickoff", "2026-12-14T15:00", "2026-12-14T16:00", sam),
      // Sunday 10 PM to Monday 2 AM in New York: two hours in each week.
      event("Late set", "2026-12-21T03:00", "2026-12-21T07:00", sam),
      // Two hours that overlap by one are three with people, and one clash.
      event("Lunch", "2026-12-21T17:00", "2026-12-21T19:00", sam),
      event("Review", "2026-12-21T18:00", "2026-12-21T20:00", sam),
      // 7 to 9 PM in New York fills Tuesday evening.
      event("Dinner", "2026-12-23T00:00", "2026-12-23T02:00", { location: "Nonna" }),
      // A prompt to oneself every evening fills nothing.
      ...["24", "25", "26"].map((date) =>
        event("Work on music", `2026-12-${date}T00:00`, `2026-12-${date}T03:00`),
      ),
      event("Stretch", "2026-12-27T00:00", "2026-12-27T03:00", {
        recurrence: ["RRULE:FREQ=DAILY"],
      }),
      event("Trip", "2026-12-21T05:00", "2026-12-24T05:00", sam),
      event("Holiday", "2026-12-25T05:00", "2026-12-26T05:00", { allDay: true }),
      event("Cancelled", "2026-12-21T17:00", "2026-12-21T19:00", { status: "cancelled" }),
      event("Free", "2026-12-21T17:00", "2026-12-21T19:00", { transparency: "free" }),
      event("Copy", "2026-12-21T17:00", "2026-12-21T19:00", { blockSourceEventId: randomUUID() }),
      event("Declined", "2026-12-21T17:00", "2026-12-21T19:00", {
        attendees: [guest("dana@example.test", "declined"), guest("sam@example.test")],
      }),
    ];
    const mine = session(userId);
    const view = await mine.read("calendar");
    expect(values(view, "people_hours")).toEqual([...Array(10).fill(null), 3, 5]);
    expect(values(view, "evenings_free")?.slice(-2)).toEqual([7, 6]);
    expect(values(view, "clashes")?.slice(-2)).toEqual([0, 1]);
    expect((await mine.records("calendar", "clashes", "2026-12-21")).body.records).toMatchObject([
      { title: "Lunch and Review" },
    ]);
    expect(
      (await mine.records("calendar", "evenings_free", "2026-12-21")).body.records.map(
        ({ title }) => title,
      ),
    ).not.toContain("Tuesday, December 22");
  });

  it("counts new notes and old ones the person came back to, without private ones for agents", async () => {
    const userId = await person();
    const page = (title: string, createdAt: Date, more = {}) => ({
      id: randomUUID(),
      userId,
      title,
      createdAt,
      ...more,
    });
    const old = page("Recipes", day("2026-10-06"));
    const kept = page("", day("2026-10-06"), { editedBy: "agent" as const });
    await database.db
      .insert(notePages)
      .values([
        old,
        kept,
        page("New", day("2026-12-22")),
        page("Hidden", day("2026-12-22"), { private: true }),
        page("Template", day("2026-12-22"), { template: true }),
        page("Trashed", day("2026-12-22"), { trashedAt: day("2026-12-23") }),
      ]);
    const version = (pageId: string, revision: number) => ({
      userId,
      pageId,
      revision,
      title: "",
      blocks: [],
      editedBy: "user" as const,
      createdAt: day("2026-12-23"),
    });
    // Recipes was changed twice by the person; the other page by an agent.
    await database.db
      .insert(noteVersions)
      .values([version(old.id, 1), version(old.id, 2), version(kept.id, 1)]);
    const mine = session(userId);
    const view = await mine.read("notes");
    expect(values(view, "written")).toEqual([null, ...Array(10).fill(0), 2]);
    expect(values(view, "returned")?.at(-1)).toBe(1);
    expect((await mine.records("notes", "returned", "2026-12-21")).body.records).toMatchObject([
      { title: "Recipes", path: `/notes/page?id=${old.id}` },
    ]);
    expect(values(await session(userId, "agent").read("notes"), "written")?.at(-1)).toBe(1);
  });

  it("reads finished months, and never counts one with a gap or still settling", async () => {
    const month = (name: string, state: string, keptCents: number) =>
      ({ month: name, state, totals: { keptCents, outCents: 300_000 } }) as never;
    months = [
      month("2026-07", "finished", 80_000),
      month("2026-08", "gap", 1),
      month("2026-09", "finished", 80_000),
      month("2026-10", "finished", 10_000),
      month("2026-11", "finished", 20_000),
      month("2026-12", "settling", 99_000),
      month("2027-01", "current", 5),
    ];
    const mine = session(await person());
    const view = await mine.read("finances");
    expect(view.periods).toEqual([
      "2026-07-01",
      "2026-08-01",
      "2026-09-01",
      "2026-10-01",
      "2026-11-01",
    ]);
    expect(values(view, "kept")).toEqual([80_000, null, 80_000, 10_000, 20_000]);
    expect((await mine.records("finances", "kept", "2026-11-01")).status).toBe(404);
    // A finished month can still change until the bank has sent everything.
    loading = true;
    expect(values(await mine.read("finances"), "kept")).toEqual(Array(5).fill(null));
    loading = false;
  });

  it("puts every workspace together, and is honest about what it couldn't read", async () => {
    const userId = await person();
    const all = await session(userId).overview();
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ title: "Too early to tell", behind: null, missing: [] });
    expect(all.body.workspaces).toHaveLength(progressWorkspaces.length);
    financeFails = true;
    const partial = await session(userId, "agent", [
      "today:read",
      "tasks:read",
      "finances:read",
    ]).overview();
    expect(partial.body.workspaces.map(({ workspace }) => workspace)).toEqual(["tasks"]);
    expect(partial.body.missing).toEqual(
      expect.arrayContaining([
        { workspace: "finances", reason: "unavailable" },
        { workspace: "mail", reason: "withheld" },
      ]),
    );
    expect(failures).toEqual(["finances"]);
    expect((await session(userId, "agent", ["tasks:read"]).overview()).status).toBe(403);
    const withheld = session(userId, "agent", ["today:read"]);
    expect((await withheld.send("GET", "/v1/progress/mail")).status).toBe(403);
    expect((await withheld.send("GET", "/v1/progress/cooking")).status).toBe(400);
    expect((await session(randomUUID()).overview()).status).toBe(404);
  });
});
