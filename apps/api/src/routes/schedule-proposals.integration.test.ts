import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeReviewCases,
  migrateDatabase,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { AccessScope, ScheduleProposal } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createCalendarService } from "../calendar-service.js";
import { errorResponse } from "../errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa-fixtures.js";
import { createTaskService } from "../task-service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerDecisionDeferrals } from "./decision-deferrals.js";
import { registerScheduleProposals } from "./schedule-proposals.js";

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
