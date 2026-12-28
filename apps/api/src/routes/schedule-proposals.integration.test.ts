import { resolve } from "node:path";
import { createApiClient } from "@personal-os/api-client";
import {
  applyScheduleDecision,
  composeWorkspaceDecisions,
  undoScheduleDecision,
} from "@personal-os/api-client/decisions";
import {
  auditEvents,
  calendarAccounts,
  calendarAgentEvents,
  calendarEvents,
  calendars,
  createDatabaseClient,
  financeReviewCases,
  migrateDatabase,
  projectMembers,
  reminders,
  taskLists,
  taskProjects,
  users,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  type ScheduleProposal,
  tasksHostScopes,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { onTestFinished } from "vitest";
import { createCalendarService } from "../calendar/service.js";
import { readCalendarWeek } from "../calendar/week-handoff.js";
import { errorResponse } from "../errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa/fixtures.js";
import { createTaskService } from "../tasks/service.js";
import { createSharingService } from "../tasks/sharing-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerDecisionDeferrals } from "./decision-deferrals.js";
import { listPendingScheduleProposals, registerScheduleProposals } from "./schedule-proposals.js";
import { scheduleSessionFixture } from "./schedule-session.fixture.js";

describe.sequential("workspace decision routes", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let owner: string;
  let principal: Principal;
  let app: Hono<AppEnv>;
  let calendar: ReturnType<typeof createCalendarService>;
  let tasks: ReturnType<typeof createTaskService>;
  // The seeded Tasks choice starts at 14:00 New York time. Start an hour earlier.
  const initialClock = new Date("2026-11-25T18:00:00Z");
  let clock = initialClock;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts, now: clock });
    const id = accounts[0]?.id;
    if (!id) throw new Error("Missing demo account");
    owner = id;
    principal = {
      actorType: "user",
      userId: owner,
      actorId: owner,
      scopes: new Set<AccessScope>([
        "finances:read",
        "mail:read",
        "tasks:read",
        "tasks:write",
        "calendar:read",
        "calendar:write",
        "today:publish",
      ]),
    };
    app = new Hono<AppEnv>();
    const withSession = scheduleSessionFixture(database.db);
    app.use("*", async (c, next) => {
      c.set("principal", await withSession(principal));
      c.set("requestId", "decision-routes");
      await next();
    });
    app.onError(errorResponse);
    registerDecisionDeferrals(app, database.db, () => clock);
    const rejectProvider = async () => {
      throw new Error("Provider calls are outside this decision flow.");
    };
    calendar = createCalendarService({
      db: database.db,
      now: () => new Date(),
      connectedEvents: { create: rejectProvider, delete: rejectProvider, update: rejectProvider },
    });
    tasks = createTaskService({
      db: database.db,
      now: () => new Date(),
      movePreviewSecret: "demo",
    });
    registerScheduleProposals(app, { db: database.db, tasks, calendar, now: () => clock });
  }, 300_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  afterEach(() => {
    clock = initialClock;
    vi.restoreAllMocks();
  });

  const post = (path: string, body: unknown, method = "POST") =>
    app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const seededTaskProposal = async () => {
    const [seeded] = (await (
      await app.request("/v1/decisions/schedule/tasks")
    ).json()) as ScheduleProposal[];
    if (!seeded) throw new Error("Missing seeded task proposal");
    return seeded;
  };

  it("reports an unavailable account and an unknown decision as not found", async () => {
    const original = principal;
    principal = { ...principal, userId: crypto.randomUUID() };
    try {
      const missingOwner = await app.request("/v1/decisions/deferred");
      expect(missingOwner.status).toBe(404);
      await expect(missingOwner.json()).resolves.toMatchObject({
        error: { code: "not_found", message: "Account unavailable." },
      });
    } finally {
      principal = original;
    }
    const { date } = (await (await app.request("/v1/decisions/deferred")).json()) as {
      date: string;
    };
    const unknown = await post(
      "/v1/decisions/deferred",
      { date, id: crypto.randomUUID(), revision: "1", workspace: "mail" },
      "PUT",
    );
    expect(unknown.status).toBe(404);
    await expect(unknown.json()).resolves.toMatchObject({
      error: { code: "not_found", message: "Decision unavailable." },
    });
  });

  it("defers only an open Finance review at its current revision", async () => {
    const review = await database.db.query.financeReviewCases.findFirst({
      where: and(eq(financeReviewCases.userId, owner), eq(financeReviewCases.status, "open")),
    });
    if (!review) throw new Error("Missing seeded Finance review");
    const { date } = (await (await app.request("/v1/decisions/deferred")).json()) as {
      date: string;
    };
    const defer = (revision: string) =>
      post(
        "/v1/decisions/deferred",
        { date, id: review.id, revision, workspace: "finances" },
        "PUT",
      );
    expect((await defer(`${review.contextualRevision}0`)).status).toBe(409);
    const deferred = await defer(String(review.contextualRevision));
    expect(deferred.status).toBe(200);
    await expect(deferred.json()).resolves.toEqual({ date });
    const listed = (await (await app.request("/v1/decisions/deferred")).json()) as {
      deferred: unknown[];
    };
    expect(listed.deferred).toContainEqual({
      workspace: "finances",
      id: review.id,
      revision: String(review.contextualRevision),
    });
  });

  it("offers a time in the person's planning zone when the task has no timezone", async () => {
    const seeded = await seededTaskProposal();
    const [person] = await database.db
      .select({ timezone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, owner));
    expect(person?.timezone).not.toBe("UTC");
    const task = await tasks.get(seeded.sourceId, owner);
    vi.spyOn(tasks, "get").mockResolvedValueOnce({ ...task, timezone: null });
    const input = {
      id: crypto.randomUUID(),
      workspace: "tasks" as const,
      sourceId: seeded.sourceId,
      expectedSourceRevision: seeded.expectedSourceRevision,
      scheduledAt: seeded.scheduledAt,
      reason: "Try a floating time.",
    };
    const created = await post("/v1/decisions/schedule/tasks", input);
    expect(created.status).toBe(200);
    await expect(created.json()).resolves.toMatchObject({
      id: input.id,
      timezone: person?.timezone,
      endsAt: null,
      status: "pending",
    });
  });

  let taskSource: string | undefined;
  const freshTaskProposal = async (scheduledAt = "2026-11-26T16:00:00.000Z") => {
    taskSource ??= (await seededTaskProposal()).sourceId;
    const task = await tasks.get(taskSource, owner);
    const input = {
      id: crypto.randomUUID(),
      workspace: "tasks" as const,
      sourceId: taskSource,
      expectedSourceRevision: String(task.revision),
      scheduledAt,
      reason: "A quiet hour for it.",
    };
    expect((await post("/v1/decisions/schedule/tasks", input)).status).toBe(200);
    return { input, task };
  };
  const listed = async (w: "tasks" | "calendar") =>
    ((await (await app.request(`/v1/decisions/schedule/${w}`)).json()) as ScheduleProposal[]).map(
      (row) => row.id,
    );

  async function privateProjectChoice() {
    const db = database.db;
    const key = crypto.randomUUID();
    const [guest] = await db
      .insert(users)
      .values({
        displayName: "Guest",
        email: `guest-${key}@example.com`,
        passwordHash: "unused",
      })
      .returning({ id: users.id });
    const [list] = await db
      .insert(taskLists)
      .values({ userId: owner, name: key, normalizedName: key })
      .returning();
    if (!guest || !list) throw new Error("Missing owner setup");
    const [project] = await db
      .insert(taskProjects)
      .values({
        userId: owner,
        listId: list.id,
        name: key,
        normalizedName: key,
      })
      .returning();
    if (!project) throw new Error("Missing Project");
    const context = { principal, requestId: key };
    const member = { ...context, principal: { ...principal, actorId: guest.id, userId: guest.id } };
    const sharing = createSharingService({ db, now: () => new Date() });
    const task = await tasks.create(
      createTaskInputSchema.parse({
        title: "Prepare itinerary",
        projectId: project.id,
        scheduledAt: "2026-11-26T09:00:00.000Z",
        timezone: "Pacific/Auckland",
      }),
      context,
    );
    // Keep the private Project's reopened card out of the seeded midnight queue.
    onTestFinished(async () => {
      await db
        .delete(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.sourceId, task.id));
    });
    const input = {
      id: key,
      workspace: "tasks" as const,
      sourceId: task.id,
      expectedSourceRevision: String(task.revision),
      scheduledAt: "2026-11-26T16:00:00.000Z",
      reason: "Review the itinerary.",
    };
    const root = "/v1/decisions/schedule/tasks";
    expect((await post(root, input)).status).toBe(200);
    const share = async () => {
      const invite = await sharing.createInviteLink(project.id, context);
      await sharing.acceptInvite({ token: invite.token }, member);
    };
    return { root, path: `${root}/${key}`, project, task, input, context, member, share, sharing };
  }

  it("binds mixed-case Task proposal UUIDs through retry, Later and answer without accepting mismatched pointers", async () => {
    const { root, input } = await privateProjectChoice();
    const lower = { ...input, id: crypto.randomUUID() };
    const upper = { ...lower, id: lower.id.toUpperCase(), sourceId: lower.sourceId.toUpperCase() };
    const path = `${root}/${upper.id}`;
    const created = await post(root, upper);
    expect(created.status).toBe(200);
    expect(await created.json()).toMatchObject(lower);
    const saved = () =>
      database.db
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.id, lower.id));
    const [row] = await saved();
    if (!row) throw new Error("Missing Task choice");
    expect(row.proposal).toMatchObject(lower);
    const replace = (patch: { id: string; sourceId: string }) =>
      database.db
        .update(workspaceScheduleProposals)
        .set({ proposal: { ...row.proposal, ...patch } })
        .where(eq(workspaceScheduleProposals.id, lower.id));
    const deferred = "/v1/decisions/deferred";
    const { date } = (await (await app.request(deferred)).json()) as { date: string };
    const later = () =>
      post(deferred, { workspace: "tasks", id: upper.id, revision: "1", date }, "PUT");
    for (const patch of [
      { ...upper, id: crypto.randomUUID() },
      { ...upper, sourceId: crypto.randomUUID() },
    ]) {
      await replace(patch);
      expect((await app.request(path)).status).toBe(404);
      expect(await listed("tasks")).not.toContain(lower.id);
      expect((await later()).status).toBe(409);
    }
    // Older writes preserved the caller's original casing in the JSON snapshot.
    await replace(upper);
    expect((await post(root, lower)).status).toBe(200);
    expect(await listed("tasks")).toContain(lower.id);
    expect((await later()).status).toBe(200);
    expect(await (await app.request(deferred)).json()).toMatchObject({
      deferred: expect.arrayContaining([{ id: lower.id, workspace: "tasks", revision: "1" }]),
    });
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(200);
    expect(await saved()).toMatchObject([{ id: lower.id, status: "accepted" }]);
    const client = createApiClient({
      baseUrl: "https://local.test",
      fetch: async (input, init) => app.request(new Request(input, init)),
    });
    const cached = { workspace: "tasks" as const, id: upper.id };
    expect(await undoScheduleDecision(client, cached)).toBe("undone");
    expect(await client.getScheduleProposal("tasks", upper.id)).toMatchObject({
      id: lower.id,
      sourceId: lower.sourceId,
      decisionRevision: "3",
      status: "pending",
    });
    expect(await applyScheduleDecision(client, cached, "accept")).toBe("stale");
    const reopened = { ...cached, revision: "3" };
    expect(await applyScheduleDecision(client, reopened, "decline")).toBe("applied");
    expect(await undoScheduleDecision(client, reopened)).toBe("undone");
    expect(await client.getScheduleProposal("tasks", upper.id)).toMatchObject({
      id: lower.id,
      sourceId: lower.sourceId,
      decisionRevision: "5",
      status: "pending",
    });
  });

  it("withdraws shared choices from Today, detail, replay, Later, publishing and settlement", async () => {
    const { root, path, project, task, input, context, member, share, sharing } =
      await privateProjectChoice();
    const deferred = "/v1/decisions/deferred";
    const { date } = (await (await app.request(deferred)).json()) as { date: string };
    const later = () =>
      post(deferred, { workspace: "tasks", id: input.id, date, revision: "1" }, "PUT");
    expect((await later()).status).toBe(200);
    await share();
    expect(await listed("tasks")).not.toContain(input.id);
    expect(await (await app.request(deferred)).text()).not.toContain(input.id);
    await sharing.assignTask(task.id, { assigneeUserId: member.principal.userId }, context);
    const assigned = await tasks.get(task.id, owner);
    // Simulate a legacy producer that had a matching source revision and recorded private timing.
    const legacy = { ...input, expectedSourceRevision: String(assigned.revision) };
    await database.db
      .update(workspaceScheduleProposals)
      .set({
        proposal: {
          ...legacy,
          title: task.title,
          previousAt: task.scheduledAt,
          timezone: "Pacific/Auckland",
          endsAt: null,
          status: "pending",
        },
      })
      .where(eq(workspaceScheduleProposals.id, input.id));
    for (const actor of [context, member]) {
      principal = actor.principal;
      try {
        expect(
          await listPendingScheduleProposals(database.db, principal.userId, "tasks", clock),
        ).not.toContainEqual(expect.objectContaining({ id: input.id }));
        const fresh = { ...legacy, id: crypto.randomUUID() };
        for (const response of [
          await app.request(path),
          await post(root, legacy),
          await post(root, fresh),
          await later(),
          await post(`${path}/answer`, { choice: "accept" }),
          await post(`${path}/answer`, { choice: "decline" }),
          await post(`${path}/undo`, {}),
        ]) {
          expect([404, 409]).toContain(response.status);
          expect(await response.text()).not.toMatch(/Auckland|itinerary|09:00:00/);
        }
        expect(
          await database.db.query.workspaceScheduleProposals.findFirst({
            where: eq(workspaceScheduleProposals.id, fresh.id),
          }),
        ).toBeUndefined();
      } finally {
        principal = context.principal;
      }
    }
    expect(await tasks.get(task.id, owner)).toEqual(assigned);
    await sharing.removeMember(project.id, member.principal.userId, context);
    expect((await app.request(path)).status).toBe(404);
    const privateAgain = await tasks.get(task.id, owner);
    const fresh = {
      ...input,
      id: crypto.randomUUID(),
      expectedSourceRevision: String(privateAgain.revision),
    };
    expect((await post(root, fresh)).status).toBe(200);
    expect(await listed("tasks")).toContain(fresh.id);
    const move = {
      expectedRevision: privateAgain.revision,
      destinationListId: project.listId,
      destinationProjectId: null,
    };
    const { previewToken } = await tasks.previewMove(task.id, move, context);
    await tasks.move(task.id, { ...move, previewToken }, context);
    const detail = await app.request(path);
    expect(await detail.text()).not.toMatch(/Auckland|09:00:00/);
  });

  it.each(["answer", "undo"] as const)(
    "rolls back a Task %s raced by a new Project member",
    async (action) => {
      const { path, task, input, share } = await privateProjectChoice();
      const accept = () => post(`${path}/answer`, { choice: "accept" });
      if (action === "undo") expect((await accept()).status).toBe(200);
      const before = await tasks.get(task.id, owner);
      const update = tasks.update.bind(tasks);
      vi.spyOn(tasks, "update").mockImplementationOnce(async (...args) => {
        await share();
        return update(...args);
      });
      const result = await (action === "undo" ? post(`${path}/undo`, {}) : accept());
      expect([404, 409]).toContain(result.status);
      expect(await tasks.get(task.id, owner)).toEqual(before);
      expect((await app.request(path)).status).toBe(404);
      expect(
        await database.db.query.workspaceScheduleProposals.findFirst({
          where: eq(workspaceScheduleProposals.id, input.id),
        }),
      ).toMatchObject({
        status: action === "undo" ? "accepted" : "pending",
      });
    },
  );

  it("keeps a reopened choice when an earlier acceptance loses the Task race", async () => {
    const { path, input } = await privateProjectChoice();
    const accept = () => post(`${path}/answer`, { choice: "accept" });
    const update = tasks.update.bind(tasks);
    vi.spyOn(tasks, "update").mockImplementationOnce(async (...args) => {
      expect((await accept()).status).toBe(200);
      expect((await post(`${path}/undo`, {})).status).toBe(200);
      return update(...args);
    });
    expect((await accept()).status).toBe(409);
    expect(await (await app.request(path)).json()).toMatchObject({
      status: "pending",
      expectedSourceRevision: String(Number(input.expectedSourceRevision) + 2),
    });
  });

  it("rejects Task Undo after an intervening edit that kept the accepted time", async () => {
    const { path, task, context } = await privateProjectChoice();
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(200);
    const edited = await tasks.update(
      task.id,
      { title: "Edited after answer", expectedRevision: task.revision + 1 },
      context,
    );
    expect((await post(`${path}/undo`, {})).status).toBe(409);
    expect(await tasks.get(task.id, owner)).toEqual(edited);
    // A mismatched receipt cannot widen the single-revision Task inverse.
    await database.db
      .update(workspaceScheduleProposals)
      .set({
        proposal: sql`jsonb_set(${workspaceScheduleProposals.proposal}, '{acceptedSourceRevision}', to_jsonb(${String(edited.revision)}::text))`,
      })
      .where(eq(workspaceScheduleProposals.sourceId, task.id));
    expect((await post(`${path}/undo`, { expectedRevision: "2" })).status).toBe(409);
    expect(await tasks.get(task.id, owner)).toEqual(edited);
  });

  it("releases only a future revision at local midnight after a cross-device replay", async () => {
    const client = () =>
      createApiClient({
        baseUrl: "https://local.test",
        fetch: async (input, init) => app.request(new Request(input, init)),
      });
    const phone = client(),
      mac = client();
    const original = await seededTaskProposal();
    const { input } = await freshTaskProposal();
    const ref = { workspace: "tasks" as const, id: input.id, revision: "1" };
    expect(await applyScheduleDecision(phone, ref, "decline")).toBe("applied");
    expect(await undoScheduleDecision(mac, ref)).toBe("undone");
    expect(await applyScheduleDecision(phone, ref, "accept")).toBe("stale");
    const { date } = await phone.listDecisionDeferrals();
    await mac.deferWorkspaceDecision({ ...ref, id: original.id, date });
    await mac.deferWorkspaceDecision({ ...ref, revision: "3", date });
    const queue = async () =>
      composeWorkspaceDecisions({
        tasks: await phone.listScheduleProposals("tasks"),
        deferred: (await phone.listDecisionDeferrals()).deferred,
      });
    clock = new Date("2026-11-26T04:59:59Z");
    const beforeMidnight = await phone.listDecisionDeferrals();
    expect(beforeMidnight.date).toBe(date);
    expect(beforeMidnight.deferred.filter((item) => item.workspace === "tasks")).toEqual([
      { ...ref, revision: "3" },
    ]);
    expect(await queue()).toEqual([]);
    clock = new Date("2026-11-26T05:00:00Z");
    expect(await phone.listDecisionDeferrals()).toEqual({ date: "2026-11-26", deferred: [] });
    expect(await queue()).toMatchObject([{ ...ref, revision: "3" }]);
    expect(await phone.getScheduleProposal("tasks", original.id)).toMatchObject({
      status: "stale",
    });
    expect(await applyScheduleDecision(phone, { ...ref, revision: "3" }, "decline")).toBe(
      "applied",
    );
    expect(await undoScheduleDecision(mac, ref)).toBe("refused");
    expect(await phone.getScheduleProposal("tasks", input.id)).toMatchObject({
      status: "declined",
      decisionRevision: "4",
    });
    expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(original.previousAt);
  });

  it.each(["shared", "shared after acceptance", "shared when stale"] as const)(
    "counts a private waiting card once and hides it when %s",
    async (loss) => {
      const { db } = database;
      const original = principal;
      const userId = crypto.randomUUID();
      const email = `${userId}@example.com`;
      const zone = "UTC";
      const accountId = crypto.randomUUID();
      const projectId = crypto.randomUUID();
      const listId = crypto.randomUUID();
      const sourceId = crypto.randomUUID();
      const weekOf = "2026-11-30";
      const title = "Shared handoff";
      const root = "/v1/decisions/schedule/tasks";
      const input = {
        id: crypto.randomUUID(),
        workspace: "tasks",
        sourceId,
        expectedSourceRevision: "1",
        scheduledAt: "2026-11-30T10:00:00.000Z",
        reason: "Before lunch.",
      };
      const path = `${root}/${input.id}`;
      await db.insert(users).values({
        id: userId,
        email,
        displayName: "Assignee",
        passwordHash: "unused",
        planningTimezone: zone,
      });
      await db
        .insert(calendarAccounts)
        .values({ id: accountId, userId, provider: "local", label: "Local", email });
      await db
        .insert(calendars)
        .values({ userId, accountId, provider: "local", timezone: zone, name: "Private" });
      await db
        .insert(taskLists)
        .values({ id: listId, userId, name: listId, normalizedName: listId });
      await db
        .insert(taskProjects)
        .values({ id: projectId, userId, listId, name: "Private", normalizedName: "private" });
      await db.insert(reminders).values({
        id: sourceId,
        userId,
        kind: "task",
        taskListId: listId,
        taskProjectId: projectId,
        taskRevision: 1,
        taskLifecycle: "open",
        assigneeUserId: userId,
        timezone: "America/Denver",
        title,
        estimateMinutes: 45,
      });
      try {
        principal = { ...principal, userId, actorId: userId };
        const pickId = crypto.randomUUID();
        const preview = () =>
          readCalendarWeek(
            db,
            {
              userId,
              weekOf,
              zone,
              now: clock,
              optedIn: true,
              skippedWeeks: [],
              scopes: new Set(["tasks:read", "calendar:read"]),
              expectedPolicyRevision: "policy-1",
            },
            {
              policy: async () => ({
                userId,
                weekOf,
                zone,
                revision: "policy-1",
                enabled: true,
                skipped: false,
                remainingTaskSlots: 2,
                ownerWindows: [
                  { from: new Date(input.scheduledAt), to: new Date("2026-11-30T14:00:00Z") },
                ],
              }),
              tasks: () => ({
                weekPicks: async () => ({
                  weekOf,
                  pickId,
                  pickRevision: 1,
                  pickedAt: clock.toISOString(),
                  pickedBy: null,
                  picks: [
                    {
                      taskId: sourceId,
                      taskRevision: 1,
                      readinessRevision: 1,
                      priority: "medium",
                      title,
                      reason: input.reason,
                      dueAt: null,
                      scheduledAt: null,
                      estimateMinutes: 45,
                    },
                  ],
                }),
              }),
            },
          );
        expect(await preview()).toMatchObject({
          status: "ready",
          candidates: [{ taskId: sourceId }],
        });
        expect((await post(root, input)).status).toBe(200);
        expect((await post(root, input)).status).toBe(200);
        expect(await listed("tasks")).toEqual([input.id]);
        const waiting = await preview();
        expect(waiting).toMatchObject({ status: "ready", candidates: [], missing: [] });
        const deferrals = "/v1/decisions/deferred";
        const date = "2026-11-25";
        const ref = (revision: string) => ({ workspace: "tasks", id: input.id, revision });
        const defer = (revision: string) => post(deferrals, { ...ref(revision), date }, "PUT");
        const visibleDeferrals = async () => {
          const response = await app.request(deferrals);
          expect(response.status).toBe(200);
          return response.json();
        };
        expect((await defer("1")).status).toBe(200);
        expect(await visibleDeferrals()).toEqual({ date, deferred: [ref("1")] });
        // Hiding a question for the day does not release its weekly capacity.
        expect(await preview()).toEqual(waiting);
        expect(await listed("tasks")).toEqual([input.id]);
        const answer = (expectedRevision: string) =>
          post(`${path}/answer`, { choice: "accept", expectedRevision });
        expect((await answer("1")).status).toBe(200);
        expect(await visibleDeferrals()).toEqual({ date, deferred: [] });
        expect((await tasks.get(sourceId, userId)).scheduledAt).toBe(input.scheduledAt);
        const undo = await post(`${path}/undo`, { expectedRevision: "2" });
        expect(undo.status).toBe(200);
        await expect(undo.json()).resolves.toMatchObject({
          id: input.id,
          status: "pending",
          decisionRevision: "3",
        });
        expect((await tasks.get(sourceId, userId)).scheduledAt).toBeNull();
        expect(await listed("tasks")).toEqual([input.id]);

        expect((await defer("1")).status).toBe(409);
        expect(await visibleDeferrals()).toEqual({ date, deferred: [] });
        expect((await defer("3")).status).toBe(200);
        expect(await visibleDeferrals()).toEqual({ date, deferred: [ref("3")] });
        if (loss === "shared after acceptance") {
          expect((await answer("3")).status).toBe(200);
        } else if (loss === "shared when stale") {
          await db.update(reminders).set({ taskRevision: 4 }).where(eq(reminders.id, sourceId));
          await expect((await app.request(path)).json()).resolves.toMatchObject({
            status: "stale",
          });
        }
        // The owner remains the assignee. Membership alone closes the schedule audience.
        await db.insert(projectMembers).values({
          projectId,
          ownerUserId: userId,
          memberUserId: owner,
          joinedAt: clock,
        });
        expect(await listed("tasks")).toEqual([]);
        expect((await defer("3")).status).toBe(404);
        expect(await visibleDeferrals()).toEqual({ date, deferred: [] });
        const detail = await app.request(path);
        expect(detail.status).toBe(404);
        const hidden = await detail.text();
        expect(hidden).toContain("Decision unavailable.");
        expect(hidden).not.toContain(title);
        expect(hidden).not.toContain(input.scheduledAt);
        expect((await answer("3")).status).toBe(404);
        expect((await post(`${path}/undo`, { expectedRevision: "4" })).status).toBe(404);
        const [task] = await db.select().from(reminders).where(eq(reminders.id, sourceId));
        expect(task?.scheduledAt?.toISOString() ?? null).toBe(
          loss === "shared after acceptance" ? input.scheduledAt : null,
        );
      } finally {
        principal = original;
      }
    },
  );

  it("retires elapsed task slots from the queue, deferrals and answers", async () => {
    const { input, task } = await freshTaskProposal();
    const root = "/v1/decisions/schedule/tasks";
    const path = `${root}/${input.id}`;
    const ref = { workspace: "tasks", id: input.id, revision: "1" };
    const defer = () => post("/v1/decisions/deferred", { ...ref, date: "2026-11-26" }, "PUT");
    clock = new Date(Date.parse(input.scheduledAt) - 1);
    expect((await defer()).status).toBe(200);
    expect(await listed("tasks")).toContain(input.id);
    clock = new Date(input.scheduledAt);
    expect(await listed("tasks")).not.toContain(input.id);
    await expect((await app.request(path)).json()).resolves.toMatchObject({ status: "stale" });
    expect((await defer()).status).toBe(409);
    await expect((await app.request("/v1/decisions/deferred")).json()).resolves.toEqual({
      date: "2026-11-26",
      deferred: [],
    });
    expect((await post(`${path}/answer`, { choice: "accept", expectedRevision: "1" })).status).toBe(
      409,
    );
    const late = { ...input, id: crypto.randomUUID() };
    expect((await post(root, late)).status).toBe(409);
    expect((await app.request(`${root}/${late.id}`)).status).toBe(404);
    expect(await tasks.get(input.sourceId, owner)).toMatchObject({
      revision: task.revision,
      scheduledAt: task.scheduledAt,
    });
  });

  it("rolls back the actual Tasks update when the slot elapses before settlement", async () => {
    const { input, task } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    const update = tasks.update;
    const spy = vi.spyOn(tasks, "update").mockImplementationOnce((id, change, context, settle) =>
      update(id, change, context, async (tx) => {
        if (!settle) throw Error("Missing transactional settlement");
        clock = new Date(input.scheduledAt);
        await settle(tx);
      }),
    );
    const answered = await post(`${path}/answer`, { choice: "accept", expectedRevision: "1" });
    expect(spy).toHaveBeenCalledOnce();
    expect(answered.status).toBe(409);
    await expect(answered.json()).resolves.toMatchObject({
      error: { message: "This time has passed." },
    });
    expect(await tasks.get(input.sourceId, owner)).toMatchObject({
      revision: task.revision,
      scheduledAt: task.scheduledAt,
    });
    await expect((await app.request(path)).json()).resolves.toMatchObject({
      status: "stale",
      decisionRevision: "2",
    });
  });

  it("undoes a declined proposal by reopening it, once, inside the undo window", async () => {
    const { input } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    expect((await post(`${path}/answer`, { choice: "decline" })).status).toBe(200);
    expect(await listed("tasks")).not.toContain(input.id);
    const undone = await post(`${path}/undo`, {});
    expect(undone.status).toBe(200);
    await expect(undone.json()).resolves.toMatchObject({ id: input.id, status: "pending" });
    expect(await listed("tasks")).toContain(input.id);
    // A replay must be tied to the generation its caller actually saw.
    expect((await post(`${path}/undo`, {})).status).toBe(409);
    await expect(
      (await post(`${path}/undo`, { expectedRevision: "3" })).json(),
    ).resolves.toMatchObject({
      status: "pending",
    });
    // Outside the window the answer stands.
    expect(
      (await post(`${path}/answer`, { choice: "decline", expectedRevision: "3" })).status,
    ).toBe(200);
    await database.db
      .update(workspaceScheduleProposals)
      .set({ answeredAt: new Date(clock.getTime() - 3 * 60_000) })
      .where(eq(workspaceScheduleProposals.id, input.id));
    const late = await post(`${path}/undo`, { expectedRevision: "4" });
    expect(late.status).toBe(409);
    await expect(late.json()).resolves.toMatchObject({
      error: { message: "The time to undo this decision has passed." },
    });
    await expect((await app.request(path)).json()).resolves.toMatchObject({ status: "declined" });
  });

  it.each(["accept", "decline"] as const)(
    "returns only the immediate %s receipt without writing twice",
    async (choice) => {
      const { path, task, input } = await privateProjectChoice();
      const { db } = database;
      const answer = (expectedRevision?: string) =>
        post(`${path}/answer`, { choice, expectedRevision });
      const state = async () => ({
        task: await tasks.get(task.id, owner),
        proposal: await db
          .select()
          .from(workspaceScheduleProposals)
          .where(eq(workspaceScheduleProposals.id, input.id)),
        audits: await db.$count(auditEvents, eq(auditEvents.entityId, task.id)),
      });
      const first = await answer("1");
      expect(first.status).toBe(200);
      const receipt = await first.json();
      expect(receipt).toMatchObject({ decisionRevision: "2" });
      const original = await state();
      for (const revision of ["1", undefined]) {
        const replay = await answer(revision);
        expect(replay.status).toBe(200);
        expect(await replay.json()).toEqual(receipt);
      }
      expect((await answer("2")).status).toBe(409);
      expect(
        (
          await post(`${path}/answer`, {
            choice: choice === "accept" ? "decline" : "accept",
            expectedRevision: "1",
          })
        ).status,
      ).toBe(409);
      expect(await state()).toEqual(original);
      expect((await post(`${path}/undo`, { expectedRevision: "2" })).status).toBe(200);
      const reopened = await state();
      expect((await answer("1")).status).toBe(409);
      expect((await answer()).status).toBe(409);
      expect(await state()).toEqual(reopened);
      expect((await answer("3")).status).toBe(200);
      const latest = await state();
      expect((await answer("1")).status).toBe(409);
      expect((await answer()).status).toBe(409);
      expect((await answer("3")).status).toBe(200);
      expect(await state()).toEqual(latest);
    },
  );

  it("refuses an old revision after another device answers and undoes the decision", async () => {
    const { input } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    const answer = (expectedRevision: string) =>
      post(`${path}/answer`, { choice: "decline", expectedRevision });
    expect((await answer("1")).status).toBe(200);
    expect((await post(`${path}/undo`, { expectedRevision: "1" })).status).toBe(409);
    expect((await post(`${path}/undo`, { expectedRevision: "2" })).status).toBe(200);
    expect((await answer("1")).status).toBe(409);
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(409);
    await expect((await app.request(path)).json()).resolves.toMatchObject({
      status: "pending",
      decisionRevision: "3",
    });
    expect((await answer("3")).status).toBe(200);
    expect((await post(`${path}/answer`, { choice: "decline" })).status).toBe(409);
    expect((await post(`${path}/undo`, { expectedRevision: "2" })).status).toBe(409);
    expect((await post(`${path}/undo`, {})).status).toBe(409);
  });

  it("undoes an accepted task proposal by moving the task back and reopening it", async () => {
    const { input, task } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(200);
    expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(input.scheduledAt);
    const undone = await post(`${path}/undo`, {});
    expect(undone.status).toBe(200);
    const restored = await tasks.get(input.sourceId, owner);
    expect(restored.scheduledAt).toBe(task.scheduledAt);
    await expect(undone.json()).resolves.toMatchObject({
      status: "pending",
      expectedSourceRevision: String(restored.revision),
    });
    // The reopened question is current again and can be answered once more.
    expect(await listed("tasks")).toContain(input.id);
    expect((await post(`${path}/answer`, { choice: "accept", expectedRevision: "3" })).status).toBe(
      200,
    );
    expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(input.scheduledAt);
    // A later change to the task makes the answer final.
    const moved = await tasks.get(input.sourceId, owner);
    await tasks.update(
      input.sourceId,
      { scheduledAt: "2026-11-27T09:00:00.000Z", expectedRevision: moved.revision },
      { principal, requestId: "moved" },
    );
    const refused = await post(`${path}/undo`, { expectedRevision: "4" });
    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toMatchObject({
      error: { message: "This changed since you answered." },
    });
    await expect((await app.request(path)).json()).resolves.toMatchObject({ status: "accepted" });
  });

  it("undoes an accepted calendar proposal by moving the event back", async () => {
    const calendarRows = (await (
      await app.request("/v1/decisions/schedule/calendar")
    ).json()) as ScheduleProposal[];
    const proposal = calendarRows[0];
    if (!proposal?.previousAt) throw new Error("Missing seeded calendar proposal");
    const path = `/v1/decisions/schedule/calendar/${proposal.id}`;
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(200);
    const read = () =>
      database.db.query.calendarEvents.findFirst({
        where: (events, { eq: same }) => same(events.id, proposal.sourceId),
      });
    expect((await read())?.startsAt.toISOString()).toBe(proposal.scheduledAt);
    const undone = await post(`${path}/undo`, {});
    expect(undone.status).toBe(200);
    await expect(undone.json()).resolves.toMatchObject({ status: "pending" });
    const event = await read();
    expect(event?.startsAt.toISOString()).toBe(new Date(proposal.previousAt).toISOString());
    expect(await listed("calendar")).toContain(proposal.id);
  });

  it.each(["cancel", "elapsed", "occupy"])(
    "rechecks a coordinator repair during commit (%s)",
    async (change) => {
      const path = "/v1/decisions/schedule/calendar";
      const [seeded] = (await (await app.request(path)).json()) as ScheduleProposal[];
      if (!seeded) throw Error("Missing local reservation");
      const event = await calendar.getEvent(seeded.sourceId, owner);
      const booking = {
        userId: owner,
        calendarId: event.calendarId,
        provider: "local" as const,
        title: "Meeting",
        timezone: event.timezone,
        startsAt: new Date(event.startsAt),
        endsAt: new Date(event.endsAt),
      };
      const [other] = await database.db.insert(calendarEvents).values(booking).returning();
      if (!other) throw Error("Missing conflict");
      const id = crypto.randomUUID();
      const scheduledAt = "2026-11-30T15:00:00Z";
      expect(
        (
          await post(path, {
            id,
            workspace: "calendar",
            sourceId: event.id,
            expectedSourceRevision: event.updatedAt,
            scheduledAt,
            reason: "Move around the meeting.",
          })
        ).status,
      ).toBe(200);
      if (change === "elapsed") {
        clock = new Date(scheduledAt);
        expect(await listed("calendar")).not.toContain(id);
        await expect((await app.request(`${path}/${id}`)).json()).resolves.toMatchObject({
          status: "stale",
        });
        clock = initialClock;
      }
      const update = calendar.updateEvent;
      const spy = vi.spyOn(calendar, "updateEvent").mockImplementationOnce(async (...args) => {
        if (change === "elapsed") {
          clock = new Date(scheduledAt);
        } else if (change === "cancel") {
          await database.db
            .update(calendarEvents)
            .set({ status: "cancelled" })
            .where(eq(calendarEvents.id, other.id));
        } else {
          await database.db.insert(calendarEvents).values({
            ...booking,
            startsAt: new Date(scheduledAt),
            endsAt: new Date("2026-11-30T15:30:00Z"),
          });
        }
        return update(...args);
      });
      expect((await post(`${path}/${id}/answer`, { choice: "accept" })).status).toBe(409);
      expect(spy).toHaveBeenCalledOnce();
      expect((await calendar.getEvent(event.id, owner)).startsAt).toBe(event.startsAt);
      expect(await listed("calendar")).not.toContain(id);
    },
  );

  it.each(["Mail receipt", "Tasks hold"])(
    "keeps a coordinator move stale when a %s arrives during acceptance",
    async (kind) => {
      const path = "/v1/decisions/schedule/calendar";
      const [seeded] = (await (await app.request(path)).json()) as ScheduleProposal[];
      if (!seeded) throw Error("Missing seeded calendar");
      const source = await calendar.getEvent(seeded.sourceId, owner);
      const date = kind === "Tasks hold" ? "2026-12-15" : "2026-12-14";
      const event = await calendar.createEvent(
        {
          calendarId: source.calendarId,
          title: kind,
          timezone: "UTC",
          visibility: "private",
          startsAt: `${date}T15:00:00Z`,
          endsAt: `${date}T16:00:00Z`,
        },
        { principal, requestId: "ticket" },
      );
      const publish = (id: string) =>
        post(path, {
          id,
          workspace: "calendar",
          sourceId: event.id,
          expectedSourceRevision: event.updatedAt,
          scheduledAt: `${date}T16:00:00Z`,
          reason: "Move the reservation.",
        });
      const late = crypto.randomUUID();
      const pending = crypto.randomUUID();
      expect((await publish(late)).status).toBe(200);
      expect((await publish(pending)).status).toBe(200);
      const update = calendar.updateEvent;
      const spy = vi.spyOn(calendar, "updateEvent").mockImplementationOnce(async (...args) => {
        if (kind === "Tasks hold") {
          const { input: task } = await freshTaskProposal();
          await database.db
            .update(calendarEvents)
            .set({
              raw: { nohmiTaskHold: { taskId: task.sourceId, proposalId: task.id } },
            })
            .where(eq(calendarEvents.id, event.id));
        } else
          await database.db.insert(calendarAgentEvents).values({
            userId: owner,
            eventId: event.id,
            status: "added",
            title: event.title,
            startsAt: new Date(event.startsAt),
            endsAt: new Date(event.endsAt),
            timezone: event.timezone,
            evidenceKind: "ticket",
            evidenceSummary: "Reserved seat",
            inputFingerprint: "a".repeat(64),
          });
        return update(...args);
      });
      expect((await post(`${path}/${late}/answer`, { choice: "accept" })).status).toBe(409);
      expect(spy).toHaveBeenCalledOnce();
      expect(await listed("calendar")).not.toContain(pending);
      await expect((await app.request(`${path}/${pending}`)).json()).resolves.toMatchObject({
        status: "stale",
      });
      expect((await post(`${path}/${pending}/answer`, { choice: "accept" })).status).toBe(409);
      expect((await publish(crypto.randomUUID())).status).toBe(409);
      expect((await calendar.getEvent(event.id, owner)).startsAt).toBe(event.startsAt);
    },
  );

  it("refuses Undo after a task title changes without moving its time", async () => {
    const { input } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    const result = await post(`${path}/answer`, { choice: "accept" });
    expect(result.status).toBe(200);
    expect(await result.json()).not.toHaveProperty("acceptedSourceRevision");
    const moved = await tasks.get(input.sourceId, owner);
    await tasks.update(
      input.sourceId,
      { title: "Edited on phone", expectedRevision: moved.revision },
      { principal, requestId: "edited-title" },
    );
    expect((await post(`${path}/undo`, { expectedRevision: "2" })).status).toBe(409);
    expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(input.scheduledAt);
  });

  it("refuses Undo after an event edit that preserves both endpoints", async () => {
    const path = "/v1/decisions/schedule/calendar";
    const [row] = (await (await app.request(path)).json()) as (ScheduleProposal & {
      decisionRevision: string;
    })[];
    if (!row) throw Error("Missing local reservation");
    const result = await post(`${path}/${row.id}/answer`, {
      choice: "accept",
      expectedRevision: row.decisionRevision,
    });
    expect(result.status).toBe(200);
    const accepted = (await result.json()) as { decisionRevision: string };
    const moved = await calendar.getEvent(row.sourceId, owner);
    await database.db
      .update(calendarEvents)
      .set({
        title: "Edited on phone",
        updatedAt: new Date(Date.parse(moved.updatedAt) + 1),
      })
      .where(eq(calendarEvents.id, row.sourceId));
    expect(
      (await post(`${path}/${row.id}/undo`, { expectedRevision: accepted.decisionRevision }))
        .status,
    ).toBe(409);
    expect((await calendar.getEvent(row.sourceId, owner)).startsAt).toBe(moved.startsAt);
  });

  it("confirms an expired slot's exact Undo after response loss without showing it again", async () => {
    const { path, input, task } = await privateProjectChoice();
    clock = new Date(Date.parse(input.scheduledAt) - 5_000);
    expect((await post(`${path}/answer`, { choice: "accept", expectedRevision: "1" })).status).toBe(
      200,
    );
    expect((await tasks.get(task.id, owner)).scheduledAt).toBe(input.scheduledAt);
    clock = new Date(clock.getTime() + 6_000);
    const requests: string[] = [];
    const client = createApiClient({
      baseUrl: "https://local.test",
      fetch: async (endpoint, init) => {
        const request = new Request(endpoint, init);
        requests.push(request.method);
        const response = await app.request(request);
        if (request.method === "POST") throw Error("Lost Undo response");
        return response;
      },
    });
    const outcome = await undoScheduleDecision(client, {
      workspace: "tasks",
      id: input.id,
      revision: "1",
    });
    expect(requests).toEqual(["POST", "GET"]);
    expect((await tasks.get(task.id, owner)).scheduledAt).toBe(task.scheduledAt);
    expect(await listed("tasks")).not.toContain(input.id);
    expect(await client.getScheduleProposal("tasks", input.id)).toMatchObject({
      status: "stale",
      decisionRevision: "3",
      undoOfRevision: "2",
    });
    expect(outcome).toBe("undone");
    await database.db
      .update(workspaceScheduleProposals)
      .set({ status: "stale", answeredAt: clock })
      .where(eq(workspaceScheduleProposals.id, input.id));
    expect(await client.getScheduleProposal("tasks", input.id)).not.toHaveProperty(
      "undoOfRevision",
    );
  });

  it.each(["bound", "legacy"] as const)(
    "rechecks Calendar occupancy after acceptance waits for the proposal lock (%s)",
    async (kind) => {
      const day = kind === "bound" ? "2026-12-07" : "2026-12-08";
      const at = (hour: number) => `${day}T${hour}:00:00.000Z`;
      const { db } = database;
      const local = await db.query.calendars.findFirst({
        where: and(
          eq(calendars.userId, owner),
          eq(calendars.provider, "local"),
          eq(calendars.isWritable, true),
        ),
      });
      if (!local) throw Error("Missing local calendar");
      const event = {
        userId: owner,
        calendarId: local.id,
        provider: "local" as const,
        title: "Draft",
        timezone: "UTC",
        startsAt: new Date(at(14)),
        endsAt: new Date(at(15)),
        updatedAt: initialClock,
      };
      const [source, other] = await db
        .insert(calendarEvents)
        .values([
          event,
          {
            ...event,
            title: "Unrelated appointment",
            startsAt: new Date(at(18)),
            endsAt: new Date(at(19)),
          },
        ])
        .returning();
      if (!source || !other) throw Error("Missing event");
      const root = "/v1/decisions/schedule/calendar";
      const input = {
        id: crypto.randomUUID(),
        workspace: "calendar",
        sourceId: source.id,
        expectedSourceRevision: source.updatedAt.toISOString(),
        scheduledAt: at(16),
        reason: "Move the draft.",
      };
      const answer = (id: string) =>
        post(`${root}/${id}/answer`, { choice: "accept", expectedRevision: "1" });
      const audits = () => db.$count(auditEvents, eq(auditEvents.entityId, source.id));
      const publish = async (proposal: typeof input) => {
        expect((await post(root, proposal)).status).toBe(200);
        if (kind === "legacy") {
          // A direct coordinator proposal predating occupancy revisions.
          await db
            .update(workspaceScheduleProposals)
            .set({ proposal: sql`${workspaceScheduleProposals.proposal} - 'repair'` })
            .where(eq(workspaceScheduleProposals.id, proposal.id));
        }
      };
      await publish(input);
      const before = await audits();
      const { result } = await db.transaction(async (tx) => {
        await tx
          .select()
          .from(workspaceScheduleProposals)
          .where(eq(workspaceScheduleProposals.id, input.id))
          .for("update");
        const result = answer(input.id);
        await vi.waitFor(
          async () => {
            await tx.execute(sql`select pg_stat_clear_snapshot()`);
            const waiting = await tx.execute(sql`select 1 from pg_stat_activity
            where pg_backend_pid() = any(pg_blocking_pids(pid))
            and query ilike '%workspace_schedule_proposals%'`);
            expect(waiting.rows).toHaveLength(1);
          },
          { timeout: 5000 },
        );
        await calendar.updateEvent(
          other.id,
          {
            startsAt: input.scheduledAt,
            endsAt: at(17),
            expectedUpdatedAt: other.updatedAt.toISOString(),
            expectedBlockUpdatedAtById: {},
          },
          { principal, requestId: "concurrent-appointment" },
        );
        return { result };
      });
      expect((await result).status).toBe(409);
      expect(
        await db.query.calendarEvents.findFirst({ where: eq(calendarEvents.id, source.id) }),
      ).toEqual(source);
      expect(await audits()).toBe(before);
      expect((await calendar.getEvent(other.id, owner)).startsAt).toBe(input.scheduledAt);
      expect(await (await app.request(`${root}/${input.id}`)).json()).toMatchObject({
        status: "stale",
      });
      const retry = { ...input, id: crypto.randomUUID(), scheduledAt: at(20) };
      await publish(retry);
      expect((await answer(retry.id)).status).toBe(200);
      expect((await calendar.getEvent(source.id, owner)).startsAt).toBe(retry.scheduledAt);
      expect(await audits()).toBe(before + 1);
    },
  );

  it.each(["edit", "cancel", "clash"] as const)(
    "rechecks Calendar decline after the proposal lock wait (%s)",
    async (change) => {
      const { db } = database;
      const [local] = await db
        .select()
        .from(calendars)
        .where(
          and(
            eq(calendars.userId, owner),
            eq(calendars.provider, "local"),
            eq(calendars.isWritable, true),
          ),
        );
      if (!local) throw Error("Missing local calendar");
      const event = {
        userId: owner,
        calendarId: local.id,
        provider: "local" as const,
        title: "Draft",
        timezone: "UTC",
        startsAt: new Date("2026-12-05T14:00:00Z"),
        endsAt: new Date("2026-12-05T15:00:00Z"),
        updatedAt: initialClock,
      };
      const [source, clash] = await db
        .insert(calendarEvents)
        .values([event, { ...event, title: "Clash" }])
        .returning();
      if (!source || !clash) throw Error("Missing event");
      const root = "/v1/decisions/schedule/calendar";
      const id = crypto.randomUUID();
      const input = {
        id,
        workspace: "calendar",
        sourceId: source.id,
        expectedSourceRevision: source.updatedAt.toISOString(),
        scheduledAt: "2026-12-05T16:00:00Z",
        reason: "Avoid clash.",
      };
      expect((await post(root, input)).status).toBe(200);
      const scope = eq(workspaceScheduleProposals.id, id);
      const saved = () => db.select().from(workspaceScheduleProposals).where(scope);
      const before = await saved();
      const { result } = await db.transaction(async (tx) => {
        await tx.select().from(workspaceScheduleProposals).where(scope).for("update");
        const result = post(`${root}/${id}/answer`, { choice: "decline", expectedRevision: "1" });
        await vi.waitFor(
          async () => {
            await tx.execute(sql`select pg_stat_clear_snapshot()`);
            const waiting = await tx.execute(sql`select 1 from pg_stat_activity
            where pg_backend_pid() = any(pg_blocking_pids(pid))
            and query ilike '%workspace_schedule_proposals%'`);
            expect(waiting.rows).toHaveLength(1);
          },
          { timeout: 5000 },
        );
        await tx.execute(sql`set local lock_timeout = '1s'`);
        await tx
          .update(calendarEvents)
          .set(
            change === "edit"
              ? {
                  updatedAt: new Date(initialClock.getTime() + 1000),
                  title: "Changed",
                }
              : { status: "cancelled" },
          )
          .where(eq(calendarEvents.id, change === "clash" ? clash.id : source.id));
        return { result };
      });
      expect((await result).status).toBe(409);
      expect(await saved()).toEqual(before);
      expect(await listed("calendar")).not.toContain(id);
    },
  );

  async function waitPastWindow(id: string, start: () => ReturnType<typeof post>) {
    const { result } = await database.db.transaction(async (tx) => {
      await tx
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.id, id))
        .for("update");
      const result = start();
      await vi.waitFor(
        async () => {
          await tx.execute(sql`select pg_stat_clear_snapshot()`);
          const waiting = await tx.execute(sql`select 1 from pg_stat_activity
          where pg_backend_pid() = any(pg_blocking_pids(pid))
            and query ilike '%workspace_schedule_proposals%'`);
          expect(waiting.rows).toHaveLength(1);
        },
        { timeout: 5000 },
      );
      clock = new Date(initialClock.getTime() + 121_000);
      return { result };
    });
    return result;
  }

  it.each(["accept", "decline"] as const)(
    "starts Undo after a delayed %s obtains the proposal lock",
    async (choice) => {
      const { input, task } = await freshTaskProposal("2026-11-28T21:00:00.000Z");
      const path = `/v1/decisions/schedule/tasks/${input.id}`;
      const answered = await waitPastWindow(input.id, () =>
        post(`${path}/answer`, { choice, expectedRevision: "1" }),
      );
      expect(answered.status).toBe(200);
      const [decision] = await database.db
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.id, input.id));
      expect(decision?.answeredAt).toEqual(clock);
      clock = new Date(clock.getTime() + 1000);
      const undo = await post(`${path}/undo`, { expectedRevision: "2" });
      expect(undo.status).toBe(200);
      expect(await undo.json()).toMatchObject({ status: "pending", decisionRevision: "3" });
      expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(task.scheduledAt);
    },
  );

  it.each(["accept", "decline"] as const)(
    "rolls back a late Undo of %s after the proposal lock wait",
    async (choice) => {
      const { db } = database;
      const { input, task } = await freshTaskProposal("2026-11-27T21:00:00.000Z");
      const path = `/v1/decisions/schedule/tasks/${input.id}`;
      expect((await post(`${path}/answer`, { choice, expectedRevision: "1" })).status).toBe(200);
      const scope = eq(workspaceScheduleProposals.id, input.id);
      const state = async () => ({
        task: await db.select().from(reminders).where(eq(reminders.id, input.sourceId)),
        decision: await db.select().from(workspaceScheduleProposals).where(scope),
        audits: await db.$count(auditEvents, eq(auditEvents.entityId, input.sourceId)),
      });
      const settled = await state();
      expect(settled.decision).toMatchObject([
        {
          status: choice === "accept" ? "accepted" : "declined",
          proposal: { decisionRevision: "2" },
        },
      ]);
      if (choice === "accept") {
        expect(input.scheduledAt).not.toBe(task.scheduledAt);
        expect(settled.task).toMatchObject([{ scheduledAt: new Date(input.scheduledAt) }]);
      }
      clock = new Date(initialClock.getTime() + 119_000);
      const response = await waitPastWindow(input.id, () =>
        post(`${path}/undo`, { expectedRevision: "2" }),
      );
      expect(response.status).toBe(409);
      await expect(response.json()).resolves.toMatchObject({
        error: { message: "The time to undo this decision has passed." },
      });
      expect(await state()).toEqual(settled);
    },
  );

  it("requires write access to undo", async () => {
    const { input } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    expect((await post(`${path}/answer`, { choice: "decline" })).status).toBe(200);
    const original = principal;
    principal = {
      ...principal,
      scopes: new Set<AccessScope>(["tasks:read"]),
    };
    try {
      expect((await post(`${path}/undo`, {})).status).toBe(403);
    } finally {
      principal = original;
    }
    expect(
      (await post(`/v1/decisions/schedule/tasks/${crypto.randomUUID()}/undo`, {})).status,
    ).toBe(404);
  });

  it("refuses an approval whose proposal was settled while the source update ran", async () => {
    const { input: seeded } = await freshTaskProposal();
    const update = vi
      .spyOn(tasks, "update")
      .mockImplementationOnce(async (_id, _input, _context, confirmDecision) => {
        await database.db
          .update(workspaceScheduleProposals)
          .set({ status: "declined", answeredAt: clock })
          .where(eq(workspaceScheduleProposals.id, seeded.id));
        await database.db.transaction(async (tx) => {
          await confirmDecision?.(tx);
        });
        throw new Error("The decision should not have been confirmed.");
      });
    const answered = await post(`/v1/decisions/schedule/tasks/${seeded.id}/answer`, {
      choice: "accept",
    });
    expect(update).toHaveBeenCalledOnce();
    expect(answered.status).toBe(409);
    await expect(answered.json()).resolves.toMatchObject({
      error: { code: "conflict", message: "This decision was already handled." },
    });
    await expect(
      (await app.request(`/v1/decisions/schedule/tasks/${seeded.id}`)).json(),
    ).resolves.toMatchObject({ status: "declined" });
  });

  it("takes an answer and its undo from an agent the person directs, not a reader or a scheduled agent", async () => {
    const { input, task } = await freshTaskProposal();
    const path = `/v1/decisions/schedule/tasks/${input.id}`;
    const person = principal;
    const as = (scopes: readonly AccessScope[]) => {
      principal = {
        ...person,
        actorType: "agent",
        actorId: crypto.randomUUID(),
        scopes: new Set(scopes),
      };
    };
    try {
      as(["tasks:read"]);
      expect(await listed("tasks")).toContain(input.id);
      expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(403);
      as(tasksHostScopes);
      expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(403);
      as(["tasks:read", "tasks:write"]);
      const accepted = await post(`${path}/answer`, { choice: "accept" });
      expect(accepted.status, await accepted.clone().text()).toBe(200);
      expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(input.scheduledAt);
      const undone = await post(`${path}/undo`, {
        expectedRevision: ((await accepted.json()) as ScheduleProposal).decisionRevision,
      });
      expect(undone.status, await undone.clone().text()).toBe(200);
      expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(task.scheduledAt);
      expect(
        (await post(`${path}/answer`, { choice: "decline", expectedRevision: "3" })).status,
      ).toBe(200);
    } finally {
      principal = person;
    }
  });
});
