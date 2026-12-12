import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { createApiClient } from "@personal-os/api-client";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  mailMessages,
  mailThreads,
  managedMailProfiles,
  migrateDatabase,
  reminders,
  taskLists,
  users,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { AccessScope, ScheduleProposal, TaskSuggestion } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { createCalendarService } from "./calendar-service.js";
import { loadConfig } from "./config.js";
import { errorResponse } from "./errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "./qa-fixtures.js";
import { registerDecisionDeferrals } from "./routes/decision-deferrals.js";
import { registerScheduleProposals } from "./routes/schedule-proposals.js";
import { registerTaskSuggestions } from "./routes/task-suggestions.js";
import { hashToken } from "./security.js";
import { createTaskListService } from "./task-list-service.js";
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

    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      REGISTRATION_MODE: "open",
    });
    const app = createApp({ config, db: database.db, now: () => at, log: () => {} });
    const api = createApiClient({
      baseUrl: config.apiBaseUrl,
      token: actorId,
      fetch: async (input, init) => app.request(new Request(input, init)),
    });
    const { authorizationConnectionId: _connection, ...unlinked } = agent;
    expect((await hosts.setup(unlinked)).schedules).toEqual([]);
    const registered = await api.registerTasksHost(input);
    expect((await api.getTasksHostSetup()).schedules).toEqual([registered.schedule]);
    expect(
      (await hosts.setup({ ...agent, authorizationConnectionId: randomUUID() })).schedules,
    ).toEqual([]);
    await expect(hosts.cancel(human, randomUUID(), 1, "missing")).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await api.listTasks({ lifecycle: "open" })).items).toEqual([]);
    await expect(api.cancelTasksHost(registered.schedule.id, 1)).rejects.toMatchObject({
      status: 403,
    });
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

    expect(registered.bootstrap).toContain("list_tasks");
    expect(registered.bootstrap).not.toContain("list_task_workspace");
    expect(registered.bootstrap).toContain("report_tasks_check");
    expect(registered.schedule.lastObservedAt).toBeNull();
    const report = {
      scheduleId: registered.schedule.id,
      expectedVersion: 1,
      observedAt: at.toISOString(),
    };
    await expect(hosts.report(human, report, "owner")).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      hosts.report(agent, { ...report, observedAt: new Date(+at + 1).toISOString() }, "future"),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      hosts.report(agent, { ...report, scheduleId: randomUUID() }, "missing"),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      hosts.report(agent, { ...report, expectedVersion: 2 }, "wrong-version"),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      hosts.report(agent, { ...report, observedAt: new Date(+at - 301000).toISOString() }, "late"),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const result = await api.reportTasksCheck(report);
    expect(await hosts.report(agent, report, "retry")).toEqual(result);
    expect((await hosts.setup(human)).schedules[0]?.lastObservedAt).toBe(report.observedAt);
    // A revoked grant reads as revoked, so agent surfaces disappear with it.
    await database.db
      .update(accessTokens)
      .set({ revokedAt: at })
      .where(eq(accessTokens.id, actorId));
    expect((await hosts.setup(human)).schedules).toEqual([
      expect.objectContaining({ state: "revoked" }),
    ]);
    await expect(hosts.report(agent, report, "revoked")).rejects.toMatchObject({
      code: "forbidden",
    });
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
    await expect(hosts.report(agent, report, "disconnected")).rejects.toMatchObject({
      code: "conflict",
    });
    expect(cancelled.schedule).toMatchObject({ state: "revoked", version: 2 });
    expect(await hosts.cancel(human, registered.schedule.id, 1, "repeat")).toEqual(cancelled);
    expect(
      (await database.db.select().from(auditEvents).where(eq(auditEvents.userId, userId)))
        .map((event) => event.action)
        .filter((action) => action.startsWith("tasks.host.")),
    ).toEqual(["tasks.host.register", "tasks.host.check", "tasks.host.disconnect"]);
  });

  it("requires a future Codex slot and does not let a retry rewrite an observed check", async () => {
    const userId = randomUUID(),
      actorId = randomUUID(),
      authorizationConnectionId = randomUUID();
    const scopes: AccessScope[] = ["tasks:read", "today:publish"];
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    await database.db.insert(accessTokens).values({
      id: actorId,
      userId,
      authorizationConnectionId,
      name: "Codex",
      tokenHash: hashToken(actorId),
      scopes,
    });
    const agent: Principal = {
      userId,
      actorId,
      actorType: "agent",
      authorizationConnectionId,
      scopes: new Set(scopes),
    };
    const hosts = createTasksHostService(database.db, () => at);
    const recurrence = {
      type: "interval" as const,
      everyMinutes: 15,
      timeZone: "America/New_York",
    };
    const input = {
      hostSurface: "codex_desktop" as const,
      hostAutomationId: "codex-1",
      trigger: { type: "recurring" as const, recurrence },
      nextExpectedAt: new Date(+at + 900000).toISOString(),
    };
    await expect(
      hosts.register(agent, { ...input, nextExpectedAt: at.toISOString() }, "past"),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const { schedule } = await hosts.register(agent, input, "register");
    expect(schedule.lastObservedAt).toBeNull();
    expect((await hosts.register(agent, input, "retry")).schedule).toEqual(schedule);
    for (const patch of [{ everyMinutes: 30 }, { timeZone: "UTC" }]) {
      await expect(
        hosts.register(
          agent,
          { ...input, trigger: { ...input.trigger, recurrence: { ...recurrence, ...patch } } },
          "changed",
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    }
    const report = {
      scheduleId: schedule.id,
      expectedVersion: schedule.version,
      observedAt: at.toISOString(),
    };
    await expect(hosts.report(agent, report, "missing-slot")).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect((await hosts.setup(agent)).schedules).toEqual([schedule]);
    const check = { ...report, nextExpectedAt: input.nextExpectedAt };
    const receipt = await hosts.report(agent, check, "done");
    expect(receipt.schedule).toMatchObject({
      lastObservedAt: check.observedAt,
      nextExpectedAt: check.nextExpectedAt,
      version: schedule.version,
    });
    expect(await hosts.report(agent, check, "retry")).toEqual(receipt);
    await expect(
      hosts.report(
        agent,
        { ...check, nextExpectedAt: new Date(+at + 1800000).toISOString() },
        "rewrite",
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await hosts.setup(agent)).schedules).toEqual([receipt.schedule]);
  });

  it("undoes a skipped or accepted Tasks decision and refuses once the task moved on", async () => {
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

    expect((await request(`tasks/${randomUUID()}/undo`, {})).status).toBe(404);
    // Skip, then Undo: the card is back and nothing changed on the task.
    expect((await request(`tasks/${seeded.id}/answer`, { choice: "decline" })).status).toBe(200);
    const reopened = await request(`tasks/${seeded.id}/undo`, {});
    expect(reopened.status).toBe(200);
    expect(await reopened.json()).toMatchObject({ status: "pending" });
    expect((await request(`tasks/${seeded.id}/undo`, {})).status).toBe(200);
    expect((await tasks.get(seeded.sourceId, owner)).revision).toBe(before.revision);

    // Accept, then Undo: the task's reserved time is back and the card can be answered again.
    expect((await request(`tasks/${seeded.id}/answer`, { choice: "accept" })).status).toBe(200);
    expect((await tasks.get(seeded.sourceId, owner)).scheduledAt).toBe(seeded.scheduledAt);
    const undone = await request(`tasks/${seeded.id}/undo`, {});
    expect(undone.status).toBe(200);
    expect(await undone.json()).toMatchObject({ status: "pending" });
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

    // Only Tasks decisions offer Undo, and only to a person with Tasks write access.
    expect((await request(`calendar/${seeded.id}/undo`, {})).status).toBe(400);
    principal.scopes.delete("tasks:write");
    expect((await request(`tasks/${seeded.id}/undo`, {})).status).toBe(403);
  });

  it("turns Mail-found and stale task cards into a yes or no, with Undo and the Mail interrupt budget", async () => {
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts });
    const owner = accounts[0]?.id;
    if (!owner) throw Error("Missing demo account");
    const principal = {
      actorType: "user" as const,
      userId: owner,
      actorId: owner,
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write", "today:publish", "mail:read"]),
    };
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "suggestions");
      await next();
    });
    app.onError(errorResponse);
    const tasks = createTaskService({
      db: database.db,
      now: () => new Date(),
      movePreviewSecret: "x",
    });
    const lists = createTaskListService({ db: database.db, now: () => new Date() });
    registerDecisionDeferrals(app, database.db, () => at);
    registerTaskSuggestions(app, { db: database.db, tasks, lists, now: () => new Date() });
    const send = (path: string, body?: unknown) =>
      app.request(`/v1/decisions/task-suggestions${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const reject = async () => {
      throw Error("No provider calls");
    };
    const calendar = createCalendarService({
      db: database.db,
      now: () => at,
      connectedEvents: { create: reject, delete: reject, update: reject },
    });
    registerScheduleProposals(app, { db: database.db, tasks, calendar, now: () => at });
    await database.db
      .delete(workspaceScheduleProposals)
      .where(eq(workspaceScheduleProposals.userId, owner));
    const [message] = await database.db
      .select({ id: mailMessages.id, subject: mailThreads.subject })
      .from(mailMessages)
      .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
      .where(eq(mailThreads.userId, owner))
      .limit(2);
    if (!message) throw Error("Missing Mail message");

    // A task found in Mail arrives as a card; nothing exists until the person says yes.
    const found = {
      kind: "create",
      id: randomUUID(),
      sourceMessageId: message.id,
      title: "Return the signed lease",
      reason: "The landlord asked for it by Friday.",
    };
    // Echoing a Mail sender and subject needs Mail read access.
    principal.scopes.delete("mail:read");
    expect((await send("", found)).status).toBe(403);
    principal.scopes.add("mail:read");
    expect((await send(`/${found.id}`)).status).toBe(404);
    expect((await send(`/${found.id}/undo`, {})).status).toBe(404);
    expect((await send("", { ...found, sourceMessageId: randomUUID() })).status).toBe(404);
    const [created, replayed] = await Promise.all([send("", found), send("", found)]);
    expect(replayed.status).toBe(200);
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject({
      status: "pending",
      source: { messageId: message.id, subject: message.subject },
    });
    expect((await send("", found)).status).toBe(200);
    // One Mail message is proposed once, whatever the card ID.
    expect((await send("", { ...found, id: randomUUID() })).status).toBe(409);
    const titled = () =>
      database.db
        .select({ id: reminders.id, deletedAt: reminders.deletedAt })
        .from(reminders)
        .where(and(eq(reminders.userId, owner), eq(reminders.title, found.title)));
    expect(await titled()).toEqual([]);

    // Deferral uses the same owner and revision as the visible suggestion.
    const deferred = "/v1/decisions/deferred";
    const { date } = (await (await app.request(deferred)).json()) as { date: string };
    const ref = { workspace: "tasks", id: found.id, revision: "1" };
    const defer = () =>
      app.request(deferred, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...ref, date }),
      });
    expect((await defer()).status).toBe(200);
    expect(await (await app.request(deferred)).json()).toMatchObject({
      deferred: expect.arrayContaining([ref]),
    });
    // Yes creates the task; Undo trashes the untouched task and returns the card.
    const yes = await send(`/${found.id}/answer`, { choice: "accept" });
    expect(yes.status).toBe(200);
    expect((await defer()).status).toBe(409);
    const accepted = (await yes.json()) as Extract<TaskSuggestion, { kind: "create" }>;
    expect(accepted).toMatchObject({ status: "accepted" });
    expect(await (await send(`/${found.id}/answer`, { choice: "accept" })).json()).toEqual(
      accepted,
    );
    expect((await send(`/${found.id}/answer`, { choice: "decline" })).status).toBe(409);
    expect(await titled()).toHaveLength(1);
    expect((await tasks.get(accepted.createdTaskId as string, owner)).title).toBe(found.title);
    const undone = await send(`/${found.id}/undo`, {});
    expect(await undone.json()).toMatchObject({ status: "pending", createdTaskId: null });
    expect(await (await send(`/${found.id}/undo`, {})).json()).toMatchObject({
      status: "pending",
    });
    expect((await titled()).every((row) => row.deletedAt)).toBe(true);
    expect((await send(`/${found.id}/answer`, { choice: "decline" })).status).toBe(200);
    expect((await titled()).filter((row) => !row.deletedAt)).toEqual([]);

    // A stale task: a no moves it to Someday, never Trash, and Undo puts it back.
    const [stale] = await database.db
      .select({ id: reminders.id, listId: reminders.taskListId, revision: reminders.taskRevision })
      .from(reminders)
      .where(
        and(
          eq(reminders.userId, owner),
          eq(reminders.kind, "task"),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
          isNull(reminders.taskProjectId),
        ),
      )
      .limit(1);
    if (!stale) throw Error("Missing open task");
    const ask = {
      kind: "stale",
      id: randomUUID(),
      taskId: stale.id,
      expectedSourceRevision: String(stale.revision),
      reason: "Untouched since September.",
    };
    expect(
      (await send("", { ...ask, expectedSourceRevision: String(Number(stale.revision) + 1) }))
        .status,
    ).toBe(409);
    const other = { ...ask, id: randomUUID() };
    const race = await Promise.all([send("", ask), send("", other)]);
    expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
    if (race[1].ok) ask.id = other.id;
    expect((await send("", ask)).status).toBe(200);
    expect((await send("", { ...ask, reason: "Different request" })).status).toBe(409);
    // The same task is not asked about twice.
    expect((await send("", { ...ask, id: randomUUID() })).status).toBe(409);
    expect((await send(`/${ask.id}/answer`, { choice: "decline" })).status).toBe(200);
    const moved = await tasks.get(stale.id, owner);
    expect(moved).toMatchObject({ lifecycle: "open", deletedAt: null });
    const [someday] = await database.db
      .select({ name: taskLists.name })
      .from(taskLists)
      .where(eq(taskLists.id, moved.listId));
    expect(someday?.name).toBe("Someday");
    expect(await (await send(`/${ask.id}/undo`, {})).json()).toMatchObject({ status: "pending" });
    expect((await tasks.get(stale.id, owner)).listId).toBe(stale.listId);
    // Keeping a task does not move it. Undo must reopen the card unchanged.
    expect(await (await send(`/${ask.id}/answer`, { choice: "accept" })).json()).toMatchObject({
      status: "accepted",
    });
    expect(
      (
        await send("", {
          ...ask,
          id: randomUUID(),
          expectedSourceRevision: String((await tasks.get(stale.id, owner)).revision),
        })
      ).status,
    ).toBe(409);
    expect(await (await send(`/${ask.id}/undo`, {})).json()).toMatchObject({
      status: "pending",
    });
    // A changed task makes the card stale instead of moving anything.
    const before = await tasks.get(stale.id, owner);
    await tasks.update(
      stale.id,
      { title: "Renamed elsewhere", expectedRevision: before.revision },
      { principal, requestId: "elsewhere" },
    );
    expect(((await (await send("")).json()) as TaskSuggestion[]).map((s) => s.id)).not.toContain(
      ask.id,
    );
    expect((await send(`/${ask.id}/answer`, { choice: "decline" })).status).toBe(409);
    expect((await tasks.get(stale.id, owner)).listId).toBe(stale.listId);

    // Tasks reuses Mail's interrupt setting: daily allows one waiting card.
    await database.db
      .insert(managedMailProfiles)
      .values({
        userId: owner,
        profile: {
          interrupt: "daily",
          calibration: [],
          goal: "",
          instructions: "",
          setupComplete: true,
        },
      })
      .onConflictDoUpdate({
        target: managedMailProfiles.userId,
        set: {
          profile: {
            interrupt: "daily",
            calibration: [],
            goal: "",
            instructions: "",
            setupComplete: true,
          },
        },
      });
    expect((await createTasksHostService(database.db, () => at).setup(principal)).interrupt).toBe(
      "daily",
    );
    const open = await database.db
      .select({ id: reminders.id, revision: reminders.taskRevision })
      .from(reminders)
      .where(
        and(
          eq(reminders.userId, owner),
          eq(reminders.kind, "task"),
          eq(reminders.taskLifecycle, "open"),
          isNull(reminders.deletedAt),
        ),
      );
    const candidates = open.filter((row) => row.id !== stale.id);
    expect(candidates.length).toBeGreaterThan(1);
    const card = (row: { id: string; revision: number | null }) => ({
      kind: "stale",
      id: randomUUID(),
      taskId: row.id,
      expectedSourceRevision: String(row.revision),
      reason: "Untouched for weeks.",
    });
    const [first, second] = candidates;
    if (!first || !second) throw Error("Missing tasks");
    const schedule = {
      workspace: "tasks",
      sourceId: first.id,
      expectedSourceRevision: String(first.revision),
      id: randomUUID(),
      scheduledAt: "2026-12-19T12:00:00Z",
      reason: "A free hour",
    };
    const propose = (input = schedule) =>
      app.request("/v1/decisions/schedule/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
    // Both kinds share the decision ID namespace, even across retries.
    expect((await propose({ ...schedule, id: found.id })).status).toBe(409);
    const trial = { ...schedule, id: randomUUID() };
    const pair = await Promise.all([propose(trial), propose(trial)]);
    expect(pair.map((r) => r.status)).toEqual([200, 200]);
    expect((await propose({ ...trial, reason: "Different request" })).status).toBe(409);
    expect((await send("", { ...card(second), id: trial.id })).status).toBe(409);
    const trialPath = `/v1/decisions/schedule/tasks/${trial.id}`;
    const skip = await app.request(`${trialPath}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ choice: "decline" }),
    });
    expect(skip.status).toBe(200);
    // An archived Someday must fail safely and release the queue slot.
    const blocked = card(second);
    await lists.archive(moved.listId, {}, { principal, requestId: "archive" });
    expect((await send("", blocked)).status).toBe(200);
    expect((await send(`/${blocked.id}/answer`, { choice: "decline" })).status).toBe(409);
    expect(await (await send(`/${blocked.id}`)).json()).toMatchObject({ status: "stale" });
    expect((await send(`/${blocked.id}/undo`, {})).status).toBe(409);
    expect((await tasks.get(second.id, owner)).revision).toBe(second.revision);
    const offer = card(first);
    const outcomes = await Promise.all([propose(), send("", offer)]);
    expect(outcomes.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(JSON.stringify(await outcomes.find((r) => !r.ok)?.json())).toContain("already waiting");
    expect((await send(`/${found.id}/undo`, {})).status).toBe(409);
    const retry = outcomes[0]?.ok ? await propose() : await send("", offer);
    expect(retry.status).toBe(200);
    expect((await app.request(`${trialPath}/undo`, { method: "POST" })).status).toBe(409);
    expect(await (await app.request(trialPath)).json()).toMatchObject({ status: "declined" });
  });
});
