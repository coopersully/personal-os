import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeReviewCases,
  migrateDatabase,
  taskLists,
  taskProjects,
  users,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  type ScheduleProposal,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createCalendarService } from "../calendar-service.js";
import { errorResponse } from "../errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa-fixtures.js";
import { createSharingService } from "../sharing-service.js";
import { createTaskService } from "../task-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerDecisionDeferrals } from "./decision-deferrals.js";
import { listPendingScheduleProposals, registerScheduleProposals } from "./schedule-proposals.js";

describe.sequential("workspace decision routes", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let owner: string;
  let principal: Principal;
  let app: Hono<AppEnv>;
  let tasks: ReturnType<typeof createTaskService>;
  const clock = new Date("2026-11-25T20:00:00Z");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts });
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
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "decision-routes");
      await next();
    });
    app.onError(errorResponse);
    registerDecisionDeferrals(app, database.db, () => clock);
    const rejectProvider = async () => {
      throw new Error("Provider calls are outside this decision flow.");
    };
    const calendar = createCalendarService({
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

  it("records UTC for a task proposal whose source task has no timezone", async () => {
    const seeded = await seededTaskProposal();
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
      timezone: "UTC",
      endsAt: null,
      status: "pending",
    });
  });

  let taskSource: string | undefined;
  const freshTaskProposal = async () => {
    taskSource ??= (await seededTaskProposal()).sourceId;
    const task = await tasks.get(taskSource, owner);
    const input = {
      id: crypto.randomUUID(),
      workspace: "tasks" as const,
      sourceId: taskSource,
      expectedSourceRevision: String(task.revision),
      scheduledAt: "2026-11-26T16:00:00.000Z",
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
          await listPendingScheduleProposals(database.db, principal.userId, "tasks"),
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
    // Undoing a pending proposal is a no-op that reports the current state.
    await expect((await post(`${path}/undo`, {})).json()).resolves.toMatchObject({
      status: "pending",
    });
    // Outside the window the answer stands.
    expect((await post(`${path}/answer`, { choice: "decline" })).status).toBe(200);
    await database.db
      .update(workspaceScheduleProposals)
      .set({ answeredAt: new Date(clock.getTime() - 3 * 60_000) })
      .where(eq(workspaceScheduleProposals.id, input.id));
    const late = await post(`${path}/undo`, {});
    expect(late.status).toBe(409);
    await expect(late.json()).resolves.toMatchObject({
      error: { message: "The time to undo this decision has passed." },
    });
    await expect((await app.request(path)).json()).resolves.toMatchObject({ status: "declined" });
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
    expect((await post(`${path}/answer`, { choice: "accept" })).status).toBe(200);
    expect((await tasks.get(input.sourceId, owner)).scheduledAt).toBe(input.scheduledAt);
    // A later change to the task makes the answer final.
    const moved = await tasks.get(input.sourceId, owner);
    await tasks.update(
      input.sourceId,
      { scheduledAt: "2026-11-27T09:00:00.000Z", expectedRevision: moved.revision },
      { principal, requestId: "moved" },
    );
    const refused = await post(`${path}/undo`, {});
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
});
