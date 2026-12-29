import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeGoals,
  goals,
  migrateDatabase,
  reminders,
  todayWeeklyReviews,
  users,
} from "@personal-os/database";
import { createTaskInputSchema, type TodayDashboard } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterAll, beforeAll, expect, it } from "vitest";
import { errorResponse } from "../errors.js";
import { createGoalsService } from "../goals/service.js";
import { createTaskService } from "../tasks/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerSpecialistRequests } from "./specialist-requests.js";
import { registerTodayDashboard } from "./today-dashboard.js";
import { registerWeeklyReview } from "./weekly-review.js";

let container: StartedPostgreSqlContainer, database: DatabaseClient, owner: string, other: string;
let clock = new Date("2026-11-01T17:00:00Z");
beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  database = createDatabaseClient(container.getConnectionUri());
  await migrateDatabase(database.db, resolve("packages/database/migrations"));
  const rows = await database.db
    .insert(users)
    .values(
      ["first", "second"].map((name) => ({
        displayName: name,
        email: name + "@example.test",
        passwordHash: "unused",
        planningTimezone: "America/Chicago",
      })),
    )
    .returning();
  owner = rows[0]!.id;
  other = rows[1]!.id;
}, 120000);
afterAll(async () => {
  await database?.close();
  await container?.stop();
});
function session(
  userId: string,
  actorType: Principal["actorType"] = "user",
  scopes: Principal["scopes"] = new Set(["today:read", "today:publish"]),
  notify?: Parameters<typeof registerTodayDashboard>[3],
) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", { userId, actorId: userId, actorType, scopes });
    await next();
  });
  app.onError(errorResponse);
  registerWeeklyReview(
    app,
    database.db,
    () => clock,
    createTaskService({ db: database.db, now: () => clock, movePreviewSecret: "test-secret" }),
  );
  registerTodayDashboard(app, database.db, () => clock, notify);
  return (method = "GET", body?: Record<string, unknown>) =>
    app.request(
      "/v1/today/" +
        (method === "PATCH"
          ? body && "morningHour" in body
            ? "morning-time"
            : "preferences"
          : "dashboard"),
      {
        method,
        ...(body
          ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }
          : {}),
      },
    );
}
it("serializes user and manager edits, keeps explicit pins, scopes reads and expires only daily overrides at planning midnight", async () => {
  const notices: string[] = [];
  const request = session(owner),
    agent = session(owner, "agent", undefined, async (_tx, _user, kind) => {
      notices.push(kind);
    });
  const read = async () => (await (await request()).json()) as TodayDashboard;
  let board = await read();
  const update = async (method: string, body: Record<string, unknown>) => {
    const res = await (method === "PUT" ? agent : request)(method, {
      date: board.date,
      revision: board.revision,
      ...body,
    });
    expect(res.status, await res.clone().text()).toBe(200);
    board = (await res.json()) as TodayDashboard;
  };
  await update("PUT", {
    reason: "morning",
    cards: ["schedule", "weather", "money"],
    summaries: { note: "Morning" },
  });
  expect(notices).toEqual(["morning"]);
  const workspaceReader: Principal["scopes"] = new Set([
    "today:read",
    "automations:read",
    "tasks:read",
    "reminders:read",
    "goals:read",
    "finances:read",
    "mail:read",
    "calendar:read",
  ]);
  expect(
    (await (await session(owner, "agent", workspaceReader)()).json()).composition.summaries,
  ).toEqual({});
  expect(
    (
      await (
        await session(owner, "agent", new Set([...workspaceReader, "today:delegate"]))()
      ).json()
    ).composition.summaries.note,
  ).toBe("Morning");
  expect(board.weeklyReviewEnabled).toBe(true);
  await update("PATCH", { weeklyReviewEnabled: false });
  expect(board.morningHour).toBe(8);
  const hourEdit = { date: board.date, revision: board.revision, morningHour: 7 };
  const reading = session(owner, "agent", new Set(["today:read"]));
  expect((await reading("PATCH", hourEdit)).status).toBe(403);
  await update("PATCH", { morningHour: 7 });
  expect((await request("PATCH", hourEdit)).status).toBe(409);
  await update("PATCH", { card: "weather", action: "pin", slot: 0 });
  expect(board.slots[0]).toBe("weather");
  expect(
    (
      await request("PATCH", {
        date: board.date,
        revision: board.revision,
        card: "schedule",
        action: "pin",
        slot: 0,
      })
    ).status,
  ).toBe(409);
  await update("PATCH", { card: "weather", action: "pin", slot: 1 });
  await update("PATCH", { card: "money", action: "hide" });
  await update("PATCH", { card: "mail", action: "always" });
  const race = await Promise.all([
    request("PATCH", { date: board.date, revision: board.revision, card: "tasks", action: "show" }),
    agent("PUT", {
      date: board.date,
      revision: board.revision,
      cards: ["mail", "money", "schedule"],
      reason: "plans_changed",
      summaries: {},
    }),
  ]);
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  board = await read();
  await update("PUT", {
    reason: "plans_changed",
    cards: ["money", "mail", "note", "schedule"],
    summaries: { note: "Changed" },
  });
  expect(board.slots[1]).toBe("weather");
  expect(board.slots).not.toContain("mail");
  expect(board.slots).not.toContain("money");
  const order = board.slots;
  await update("PUT", {
    reason: "content_update",
    cards: ["money"],
    summaries: { note: "New details" },
  });
  expect(board.slots).toEqual(order);
  expect(notices.at(-1)).toBe("plans_changed");
  const noticeCount = notices.length;
  board = await read();
  await update("PUT", { ...board.composition, reason: "plans_changed" });
  expect(notices).toHaveLength(noticeCount);
  expect((await agent("PATCH", {})).status).toBe(400);
  expect((await session(owner, "agent", new Set(["today:read"]))("PUT", {})).status).toBe(403);
  expect((await (await session(other)()).json()).preferences).toEqual({});
  clock = new Date("2026-11-02T06:01:00Z");
  board = await read();
  expect(board.date).toBe("2026-11-02");
  expect(board.morningHour).toBe(7);
  expect(board.weeklyReviewEnabled).toBe(false);
  expect(board.slots[1]).toBe("weather");
  expect(board.slots).toContain("money");
  expect(board.slots).not.toContain("mail");
});
it("snapshots a completed local week across DST and filters stored sources again on read", async () => {
  clock = new Date("2026-11-08T14:00:00Z");
  await database.db.insert(reminders).values([
    {
      userId: owner,
      title: "Due on Sunday",
      kind: "reminder",
      dueAt: new Date("2026-11-01T05:30:00Z"),
      completedAt: new Date("2026-11-07T22:00:00Z"),
    },
    {
      userId: owner,
      title: "Still open",
      kind: "reminder",
      dueAt: new Date("2026-11-08T05:59:00Z"),
    },
    {
      userId: owner,
      title: "Next week",
      kind: "reminder",
      dueAt: new Date("2026-11-08T06:00:00Z"),
    },
  ]);
  await database.db.insert(goals).values({ userId: owner, title: "Run three times", progress: 50 });
  const app = new Hono<AppEnv>();
  let principal: Principal = {
    userId: owner,
    actorId: owner,
    actorType: "agent",
    scopes: new Set(["today:read", "today:publish", "reminders:read", "goals:read"]),
  };
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", crypto.randomUUID());
    await next();
  });
  app.onError(errorResponse);
  registerWeeklyReview(
    app,
    database.db,
    () => clock,
    createTaskService({ db: database.db, now: () => clock, movePreviewSecret: "test-secret" }),
  );
  const path = "/v1/today/weekly-review";
  const ownerRequest = session(owner);
  const changeCheckIn = async (enabled: boolean) => {
    const { date, revision } = await (await ownerRequest()).json();
    expect(
      (await ownerRequest("PATCH", { date, revision, weeklyReviewEnabled: enabled })).status,
    ).toBe(200);
  };
  await changeCheckIn(false);
  expect((await app.request(path, { method: "POST" })).status).toBe(409);
  await changeCheckIn(true);
  expect((await app.request(path, { method: "POST" })).status).toBe(403);
  expect(await (await app.request(path)).json()).toMatchObject({
    saved: false,
    tasks: null,
    financeGoals: null,
  });
  principal = {
    ...principal,
    scopes: new Set([...principal.scopes, "tasks:read", "finances:read"]),
  };
  const saved = await (await app.request(path, { method: "POST" })).json();
  expect(saved).toMatchObject({
    periodStart: "2026-11-01",
    periodEnd: "2026-11-07",
    reminders: { due: 2, completedByEnd: 1, completedDuringWeek: 1 },
    goals: [{ title: "Run three times", progress: 50 }],
    tasks: { due: 0 },
    financeGoals: [],
  });
  principal = {
    ...principal,
    actorType: "user",
    scopes: new Set(["today:read", "reminders:read", "tasks:write"]),
  };
  const accept = () =>
    app.request(path + "/carry-forward", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ periodStart: saved.periodStart, kind: "reminders" }),
    });
  const carry = (periodStart: string, kind: "tasks" | "reminders") =>
    app.request(`${path}/carry-forward`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ periodStart, kind }),
    });
  expect((await carry(saved.periodStart, "tasks")).status).toBe(409); // outside the visible domains
  principal.scopes = new Set([...principal.scopes, "tasks:read"]);
  expect((await carry(saved.periodStart, "tasks")).status).toBe(409); // visible, all complete
  const accepted = await (await accept()).json();
  expect(accepted.task, JSON.stringify(accepted)).toBeDefined();
  expect(accepted.task.title).toContain("unfinished reminders");
  expect((await (await accept()).json()).task.id).toBe(accepted.task.id);
  clock = new Date("2026-11-15T15:00:00Z");
  expect((await carry("2026-11-08", "reminders")).status).toBe(409); // unsaved period
  principal.scopes = new Set(["today:read", "goals:read", "tasks:read", "finances:read"]);
  expect(
    await (await app.request(path + "?periodStart=" + saved.periodStart)).json(),
  ).toMatchObject({
    goals: [{ title: "Run three times" }],
    tasks: { due: 0 },
    financeGoals: [],
    reminders: null,
  });

  principal = { ...principal, scopes: new Set(["today:read"]) };
  expect(await (await app.request(path + "?periodStart=2026-11-01")).json()).toMatchObject({
    tasks: null,
    goals: null,
    observedAt: saved.observedAt,
  });
  principal = { ...principal, userId: other };
  expect((await app.request(path + "?periodStart=2026-11-01")).status).toBe(404);
});
it("saves a human Tasks-only review with rollback-compatible storage and honest source coverage", async () => {
  clock = new Date("2027-01-10T15:00:00Z");
  const taskService = createTaskService({
    db: database.db,
    now: () => clock,
    movePreviewSecret: "test-secret",
  });
  const task = await taskService.create(
    createTaskInputSchema.parse({
      title: "Task evidence",
      dueAt: "2027-01-05T15:00:00Z",
    }),
    {
      principal: {
        userId: other,
        actorId: other,
        actorType: "user",
        scopes: new Set(["tasks:read", "tasks:write"]),
      },
      requestId: crypto.randomUUID(),
    },
  );
  await database.db.insert(financeGoals).values({
    userId: other,
    name: "private-finance-answer",
    targetAmount: 10000,
    currentAmount: 2500,
  });
  const fullScopes: Principal["scopes"] = new Set([
    "today:read",
    "today:publish",
    "tasks:read",
    "reminders:read",
    "goals:read",
    "finances:read",
  ]);
  let principal: Principal = {
    userId: other,
    actorId: other,
    actorType: "agent",
    scopes: new Set(["today:read", "today:publish", "tasks:read"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  registerWeeklyReview(
    app,
    database.db,
    () => clock,
    createTaskService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "test-secret",
    }),
  );
  const path = "/v1/today/weekly-review";
  expect((await app.request(path, { method: "POST" })).status).toBe(403);
  principal.scopes = fullScopes;
  expect((await app.request(path + "/tasks", { method: "POST" })).status).toBe(403);
  principal = { ...principal, actorType: "user" };
  for (const selection of ["tasks", "finance", "", "tasks,finance", "tasks&sources=tasks"]) {
    expect((await app.request(path + "?sources=" + selection, { method: "POST" })).status).toBe(
      400,
    );
  }
  expect((await app.request(path + "/tasks?sources=tasks", { method: "POST" })).status).toBe(400);
  const response = await app.request(path + "/tasks", { method: "POST" });
  expect(response.status).toBe(200);
  const saved = await response.json();
  expect(saved).toMatchObject({
    saved: true,
    periodStart: "2027-01-03",
    periodEnd: "2027-01-09",
    tasks: { due: 1, completedByEnd: 0, completedDuringWeek: 0 },
    reminders: null,
    goals: null,
    financeGoals: null,
    coverage: {
      tasks: "included",
      reminders: "withheld",
      goals: "withheld",
      financeGoals: "withheld",
    },
  });
  principal.scopes = new Set(["today:read", "today:publish"]);
  expect((await app.request(path + "/tasks", { method: "POST" })).status).toBe(403);
  principal.scopes = fullScopes;
  expect(saved).not.toHaveProperty("evidence");
  expect(await (await app.request(path + "/tasks", { method: "POST" })).json()).toEqual(saved);
  const reopened = await (await app.request(path)).json();
  expect(reopened).toMatchObject({
    financeGoals: null,
    coverage: { financeGoals: "not_recorded" },
  });
  const rows = await database.db.select().from(todayWeeklyReviews);
  const stored = rows.find((row) => row.userId === other && row.periodStart === saved.periodStart)!;
  expect(Object.keys(stored.snapshot).sort()).toEqual(
    [
      "saved",
      "periodStart",
      "periodEnd",
      "timezone",
      "observedAt",
      "tasks",
      "reminders",
      "goals",
      "financeGoals",
    ].sort(),
  );
  expect(stored.snapshot.tasks).toEqual({ due: 1, completedByEnd: 0, completedDuringWeek: 0 });
  expect(stored.snapshot).not.toHaveProperty("coverage");
  expect(stored.snapshot).not.toHaveProperty("evidence");
  expect(JSON.stringify(stored.snapshot)).not.toContain(task.id);
  expect(stored.snapshot).toMatchObject({ reminders: null, goals: null, financeGoals: null });
  expect(JSON.stringify(stored.snapshot)).not.toContain("private-finance-answer");
  expect(JSON.stringify(stored.snapshot)).not.toContain('"source":"financeGoals"');
  principal.scopes = new Set(["today:read", "finances:read"]);
  const revoked = await (await app.request(path)).json();
  expect(revoked).toMatchObject({
    tasks: null,
    financeGoals: null,
    coverage: { tasks: "withheld", financeGoals: "not_recorded" },
  });
  expect(JSON.stringify(revoked)).not.toContain(task.id);
  expect(revoked).not.toHaveProperty("evidence");
  // A previously saved full review must also honor the explicit narrowed request.
  clock = new Date("2027-01-17T15:00:00Z");
  principal.scopes = fullScopes;
  const full = await (await app.request(path, { method: "POST" })).json();
  expect(full.financeGoals).toEqual([expect.objectContaining({ name: "private-finance-answer" })]);
  const narrowed = await (await app.request(path + "/tasks", { method: "POST" })).json();
  expect(narrowed).toMatchObject({ reminders: null, goals: null, financeGoals: null });
  expect(JSON.stringify(narrowed)).not.toContain("private-finance-answer");
  expect(narrowed).not.toHaveProperty("evidence");
  expect(await (await app.request(path + "/tasks", { method: "POST" })).json()).toEqual(narrowed);
  expect(await (await app.request(path)).json()).toEqual(full);
});

it("allowlists legacy review fields on reopening after source access is revoked", async () => {
  const legacy = {
    saved: true,
    periodStart: "2025-12-28",
    periodEnd: "2026-01-03",
    timezone: "America/Chicago",
    observedAt: "2026-01-04T15:00:00Z",
    tasks: { due: 3, completedByEnd: 1, completedDuringWeek: 1, explanation: "sensitive-answer" },
    reminders: null,
    goals: [{ id: crypto.randomUUID(), title: "sensitive-answer", progress: 50 }],
    financeGoals: null,
    calendar: { count: 8, answer: "sensitive-answer" },
    tracker: { answer: "sensitive-answer" },
    explanation: "sensitive-answer",
    evidence: { references: ["sensitive-answer"] },
  };
  await database.db
    .insert(todayWeeklyReviews)
    .values({ userId: other, periodStart: legacy.periodStart, snapshot: legacy });
  const app = new Hono<AppEnv>();
  let scopes: Principal["scopes"] = new Set(["today:read", "tasks:read"]);
  app.use("*", async (c, next) => {
    c.set("principal", { userId: other, actorId: other, actorType: "user", scopes });
    await next();
  });
  app.onError(errorResponse);
  registerWeeklyReview(
    app,
    database.db,
    () => clock,
    createTaskService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "test-secret",
    }),
  );
  const path = "/v1/today/weekly-review?periodStart=" + legacy.periodStart;
  const permitted = await (await app.request(path)).json();
  expect(permitted.tasks).toEqual({ due: 3, completedByEnd: 1, completedDuringWeek: 1 });
  expect(JSON.stringify(permitted)).not.toContain("sensitive-answer");
  expect(permitted).not.toHaveProperty("calendar");
  expect(permitted).not.toHaveProperty("tracker");
  expect(permitted).not.toHaveProperty("evidence");
  scopes = new Set(["today:read"]);
  const revoked = await (await app.request(path)).json();
  expect(revoked.tasks).toBeNull();
  expect(revoked.goals).toBeNull();
  expect(revoked.coverage.tasks).toBe("withheld");
  expect(JSON.stringify(revoked)).not.toContain("sensitive-answer");
  expect(revoked).not.toHaveProperty("due");
});

it("allows one specialist answer per request, recovers an expired claim, and isolates workspace threads", async () => {
  const id = crypto.randomUUID();
  let principal: Principal = {
    userId: owner,
    actorId: owner,
    actorType: "agent",
    scopes: new Set(["today:delegate", "today:publish", "tasks:read", "tasks:write"]),
  };
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    c.set("requestId", crypto.randomUUID());
    await next();
  });
  app.onError(errorResponse);
  registerSpecialistRequests(app, database.db, () => clock);
  const path = "/v1/today/specialists/tasks/requests";
  const call = (method: string, url: string, body?: unknown) =>
    app.request(url, {
      method,
      ...(body
        ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } }
        : {}),
    });
  expect((await call("POST", path, { id, prompt: "Review tomorrow’s tasks" })).status).toBe(200);
  expect((await call("POST", path, { id, prompt: "Different request" })).status).toBe(409);
  const claim = await (await call("POST", path + "/" + id + "/claim")).json();
  expect(claim.lease).toBeTruthy();
  expect((await call("POST", path + "/" + id + "/claim")).status).toBe(409);
  clock = new Date(clock.getTime() + 360000);
  expect(
    (await call("PUT", `${path}/${id}/result`, { lease: claim.lease, answer: "Too late" })).status,
  ).toBe(409);
  expect((await call("POST", `${path}/${crypto.randomUUID()}/claim`)).status).toBe(404);
  const next = await (await call("POST", path + "/" + id + "/claim")).json();
  const result = { lease: next.lease, answer: "There are two tasks to review." };
  expect(
    (await call("PUT", path + "/" + id + "/result", { ...result, lease: claim.lease })).status,
  ).toBe(409);
  for (let i = 0; i < 2; i++)
    expect(await (await call("PUT", path + "/" + id + "/result", result)).json()).toMatchObject({
      status: "answered",
      answer: result.answer,
    });
  expect(
    (await call("PUT", `${path}/${id}/result`, { ...result, answer: "Changed result" })).status,
  ).toBe(409);
  expect((await (await call("GET", path)).json()).requests).toHaveLength(1);
  expect((await call("GET", path.replace("tasks", "mail"))).status).toBe(403);
  principal = { ...principal, userId: other };
  expect((await (await call("GET", path)).json()).requests).toEqual([]);
  principal = { ...principal, scopes: new Set(["tasks:read"]) };
  expect((await call("GET", path)).status).toBe(403);
});

it("rejects premature, duplicate and unavailable dashboard publications while allowing preference reversal", async () => {
  const date = "2026-11-15";
  clock = new Date(date + "T14:00:00Z");
  const request = session(other);
  const publish = { date, revision: 0, reason: "morning", cards: ["tasks"], summaries: {} };
  expect((await request("PUT", { ...publish, reason: "plans_changed" })).status).toBe(409);
  expect((await request("PUT", publish)).status).toBe(200);
  expect((await request("PUT", { ...publish, revision: 1 })).status).toBe(409);
  expect(
    (await request("PATCH", { date, revision: 1, card: "weather", action: "pin" })).status,
  ).toBe(409);
  const pref = { date, card: "tasks" };
  expect((await request("PATCH", { ...pref, revision: 1, action: "pin" })).status).toBe(200);
  expect((await request("PATCH", { ...pref, revision: 2, action: "unpin" })).status).toBe(200);
  expect((await request("PATCH", { ...pref, revision: 3, action: "always" })).status).toBe(200);
  expect((await request("PATCH", { ...pref, revision: 4, action: "show" })).status).toBe(409);
  expect((await request("PATCH", { ...pref, revision: 4, action: "auto" })).status).toBe(200);
  expect((await session(crypto.randomUUID())()).status).toBe(404);
});

it("withholds erased goal sources on reopen while retaining paused and completed history", async () => {
  const [goal] = await database.db
    .insert(goals)
    .values({ userId: other, title: "erase-private-answer", progress: 18 })
    .returning();
  const [finance] = await database.db
    .insert(financeGoals)
    .values({ userId: other, name: "erase-finance-answer", targetAmount: 100, currentAmount: 15 })
    .returning();
  if (!goal || !finance) throw new Error("Missing fixtures");
  const periodStart = "2028-01-02";
  await database.db.insert(todayWeeklyReviews).values({
    userId: other,
    periodStart,
    snapshot: {
      saved: true,
      periodStart,
      periodEnd: "2028-01-08",
      timezone: "America/Chicago",
      observedAt: "2028-01-09T15:00:00Z",
      tasks: null,
      reminders: null,
      goals: [{ id: goal.id, title: goal.title, progress: 18 }],
      financeGoals: [{ id: finance.id, name: finance.name, targetAmount: 100, currentAmount: 15 }],
    },
  });
  const app = new Hono<AppEnv>();
  const principal: Principal = {
    userId: other,
    actorId: other,
    actorType: "user",
    scopes: new Set(["today:read", "goals:read", "finances:read"]),
  };
  app.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  app.onError(errorResponse);
  registerWeeklyReview(
    app,
    database.db,
    () => clock,
    createTaskService({ db: database.db, now: () => clock, movePreviewSecret: "test-secret" }),
  );
  const path = "/v1/today/weekly-review?periodStart=" + periodStart;
  const historical = await (await app.request(path)).json();
  expect(historical.goals).toEqual([{ id: goal.id, title: "erase-private-answer", progress: 18 }]);
  expect(historical.financeGoals).toEqual([
    { id: finance.id, name: "erase-finance-answer", targetAmount: 100, currentAmount: 15 },
  ]);
  expect(historical.coverage).toMatchObject({ goals: "included", financeGoals: "included" });
  for (const status of ["paused", "completed"] as const) {
    await database.db.update(goals).set({ status, progress: 99 }).where(eq(goals.id, goal.id));
    await database.db
      .update(financeGoals)
      .set({ status, currentAmount: 99 })
      .where(eq(financeGoals.id, finance.id));
    expect(await (await app.request(path)).json()).toEqual(historical);
  }
  await createGoalsService({ db: database.db, now: () => clock }).deleteGoal(
    goal.id,
    goal.updatedAt.toISOString(),
    {
      principal,
      requestId: crypto.randomUUID(),
    },
  );
  await database.db
    .update(financeGoals)
    .set({ status: "removed" })
    .where(eq(financeGoals.id, finance.id));
  const erased = await (await app.request(path)).json();
  expect(erased).toMatchObject({
    goals: null,
    financeGoals: null,
    coverage: { goals: "unavailable", financeGoals: "unavailable" },
  });
  expect(JSON.stringify(erased)).not.toContain("erase-private-answer");
  expect(JSON.stringify(erased)).not.toContain("erase-finance-answer");
  // This change suppresses disclosure, rather than claiming storage erasure.
  const retained = await database.db.select().from(todayWeeklyReviews);
  const raw = retained.find((row) => row.userId === other && row.periodStart === periodStart);
  expect(raw?.snapshot.goals?.[0]?.title).toBe("erase-private-answer");
  expect(raw?.snapshot.financeGoals?.[0]?.name).toBe("erase-finance-answer");
  principal.scopes = new Set(["today:read"]);
  const revoked = await (await app.request(path)).json();
  expect(revoked).toMatchObject({
    goals: null,
    financeGoals: null,
    coverage: { goals: "withheld", financeGoals: "withheld" },
  });
  expect(JSON.stringify(revoked)).not.toContain(goal.id);
  expect(JSON.stringify(revoked)).not.toContain(finance.id);
});
