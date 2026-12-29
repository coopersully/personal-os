import { resolve } from "node:path";
import { createApiClient } from "@personal-os/api-client";
import {
  applyScheduleDecision,
  composeWorkspaceDecisions,
  undoScheduleDecision,
} from "@personal-os/api-client/decisions";
import {
  createDatabaseClient,
  migrateDatabase,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { createCalendarService } from "../calendar/service.js";
import { errorResponse } from "../errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa/fixtures.js";
import { createReminderService } from "../tasks/reminder-service.js";
import { createTaskService } from "../tasks/service.js";
import { createTodayGlanceWiring } from "../today/glance-wiring.js";
import type { AppEnv } from "../types.js";
import { registerDecisionDeferrals } from "./decision-deferrals.js";
import { registerScheduleProposals } from "./schedule-proposals.js";
import { scheduleSessionFixture } from "./schedule-session.fixture.js";
import { registerTodayGlance } from "./today-glance.js";

it("keeps Today and Reviews on the reopened choice through a phone replay and grant loss", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine")
    .withTmpFs({ "/var/lib/postgresql/data": "rw,size=256m" })
    .start();
  const database = createDatabaseClient(container.getConnectionUri());
  const { db } = database;
  try {
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    let clock = Date.parse("2026-11-25T15:00:00Z");
    const now = () => new Date(clock);
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(db, { accounts, now: now() });
    const userId = accounts[0]?.id;
    if (!userId) throw Error("Missing fixture owner");

    // The fixture's same-day slot would expire before the midnight deferral returns.
    await db
      .update(workspaceScheduleProposals)
      .set({
        proposal: sql`jsonb_set(${workspaceScheduleProposals.proposal}, '{scheduledAt}', '"2026-11-26T15:00:00.000Z"')`,
      })
      .where(
        and(
          eq(workspaceScheduleProposals.userId, userId),
          eq(workspaceScheduleProposals.workspace, "tasks"),
        ),
      );

    // Inject the session and agent directory. Both clients use the actual HTTP
    // contracts and the owner's local task and event writers, without a provider.
    const scopes = new Set<AccessScope>([
      "today:read",
      "reminders:read",
      "tasks:read",
      "tasks:write",
      "calendar:read",
      "calendar:write",
    ]);
    const app = new Hono<AppEnv>();
    const withSession = scheduleSessionFixture(db);
    app.use("*", async (c, next) => {
      c.set("principal", await withSession({ userId, actorId: userId, actorType: "user", scopes }));
      c.set("requestId", crypto.randomUUID());
      await next();
    });
    app.onError(errorResponse);
    const unavailable = vi.fn(async (): Promise<never> => {
      throw Error("Unexpected provider or out-of-scope read");
    });
    const calendar = createCalendarService({
      db,
      now,
      connectedEvents: { create: unavailable, delete: unavailable, update: unavailable },
    });
    const tasks = createTaskService({ db, now, movePreviewSecret: "test" });
    registerScheduleProposals(app, { db, calendar, tasks, now });
    registerDecisionDeferrals(app, db, now);
    registerTodayGlance(app, {
      getTimeZone: async () => "America/New_York",
      glance: createTodayGlanceWiring({
        db,
        now,
        calendar,
        tasks,
        reminders: createReminderService({ db, now }),
        agentAccounts: {
          list: async () => ({
            accounts: [],
            connections: [
              {
                id: userId,
                label: "Test",
                agentAccountId: null,
                scopes: [],
                active: true,
                lastUsedAt: null,
              },
            ],
          }),
        },
        mail: { todayGlance: unavailable, listReadStatus: unavailable },
        financeGlance: { getFinanceGlance: unavailable },
        finances: { listFinanceAccounts: unavailable },
      }),
    });
    const client = () =>
      createApiClient({
        baseUrl: "https://local.test",
        fetch: async (input, init) => app.request(new Request(input, init)),
      });
    const phone = client();
    const mac = client();
    const { date } = await phone.listDecisionDeferrals();
    for (const workspace of ["calendar", "tasks"] as const) {
      const queue = async () =>
        composeWorkspaceDecisions({
          [workspace]: await mac.listScheduleProposals(workspace),
          deferred: (await mac.listDecisionDeferrals()).deferred,
        });
      const [review] = await queue();
      if (!review || !("schedule" in review)) throw Error("Missing schedule choice");
      const { id, schedule } = review;
      const source = async () => {
        if (workspace === "calendar") {
          const event = await calendar.getEvent(schedule.sourceId, userId);
          return { time: event.startsAt, version: event.updatedAt };
        }
        const task = await tasks.get(schedule.sourceId, userId);
        return { time: task.scheduledAt, version: task.revision };
      };
      const today = async () =>
        (await phone.getTodayGlance()).decisions?.find(
          (item) => item.workspace === workspace && item.recordId === id,
        );
      const original = await today();
      expect(original).toMatchObject({ action: "yes_no", decisionRevision: "1" });
      const captured = { workspace, id, revision: original?.decisionRevision };
      const deferral = { workspace, id, date, revision: review.revision };
      await mac.deferWorkspaceDecision(deferral);
      expect(await queue()).toEqual([]);
      const later = await phone.getTodayGlance();
      expect(later.decisions).not.toContainEqual(expect.objectContaining({ recordId: id }));
      expect(later.needsYou).not.toContainEqual(expect.objectContaining({ recordId: id }));

      clock += 1000;
      expect(await applyScheduleDecision(phone, captured, "accept")).toBe("applied");
      expect(await phone.getScheduleProposal(workspace, id)).toMatchObject({
        id,
        workspace,
        status: "accepted",
        decisionRevision: "2",
      });
      expect((await source()).time).toBe(schedule.scheduledAt);
      expect(await today()).toBeUndefined();
      scopes.delete(`${workspace}:write`);
      expect(await undoScheduleDecision(mac, review)).toBe("refused");
      expect((await source()).time).toBe(schedule.scheduledAt);
      scopes.add(`${workspace}:write`);
      clock += 1000;
      expect(await undoScheduleDecision(mac, review)).toBe("undone");
      expect(await mac.getScheduleProposal(workspace, id)).toMatchObject({
        id,
        workspace,
        status: "pending",
        decisionRevision: "3",
      });
      const restored = await source();
      expect(restored.time).toBe(schedule.previousAt);
      expect(await today()).toMatchObject({ id: original?.id, decisionRevision: "3" });
      expect(await queue()).toMatchObject([{ id, revision: "3" }]);
      expect(await applyScheduleDecision(phone, captured, "accept")).toBe("stale");
      await expect(phone.deferWorkspaceDecision(deferral)).rejects.toMatchObject({ status: 409 });

      const current = { workspace, id, revision: "3" };
      scopes.delete(`${workspace}:write`);
      expect(await applyScheduleDecision(phone, current, "accept")).toBe("denied");
      scopes.add(`${workspace}:write`);
      scopes.delete(`${workspace}:read`);
      expect(await applyScheduleDecision(phone, current, "accept")).toBe("denied");
      await expect(phone.deferWorkspaceDecision({ ...current, date })).rejects.toMatchObject({
        status: 403,
      });
      const hidden = await phone.getTodayGlance();
      expect(hidden.sources).toContainEqual({ workspace, coverage: "no_access", checkedAt: null });
      expect(JSON.stringify(hidden)).not.toContain(id);
      scopes.add(`${workspace}:read`);
      expect(await source()).toEqual(restored);
      expect(await today()).toMatchObject({ id: original?.id, decisionRevision: "3" });
    }
    // Midnight in New York, not UTC, returns a deferred task to both clients.
    const [pendingTask] = await mac.listScheduleProposals("tasks");
    if (!pendingTask?.decisionRevision) throw Error("Missing reopened task");
    await mac.deferWorkspaceDecision({
      workspace: "tasks",
      id: pendingTask.id,
      revision: pendingTask.decisionRevision,
      date,
    });
    clock = Date.parse("2026-11-26T04:59:59Z");
    expect((await phone.getTodayGlance()).decisions).toEqual([]);
    expect((await mac.listDecisionDeferrals()).deferred).toHaveLength(1);
    clock += 1000;
    expect((await phone.getTodayGlance()).decisions).toMatchObject([
      { recordId: pendingTask.id, decisionRevision: "3" },
    ]);
    expect((await mac.listDecisionDeferrals()).deferred).toEqual([]);
    expect(unavailable).not.toHaveBeenCalled();
  } finally {
    await database.close();
    await container.stop();
  }
}, 300_000);
