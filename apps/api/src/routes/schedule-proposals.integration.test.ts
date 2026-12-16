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

  it("refuses an approval whose proposal was settled while the source update ran", async () => {
    const seeded = await seededTaskProposal();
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
