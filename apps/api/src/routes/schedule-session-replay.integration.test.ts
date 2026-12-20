import { resolve } from "node:path";
import {
  createDatabaseClient,
  migrateDatabase,
  reminders,
  workspaceScheduleProposals,
} from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createApp } from "../app.js";
import { createAuthService } from "../auth-service.js";
import { loadConfig } from "../config.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa-fixtures.js";

it("rejects old schedule answers and Undo across authenticated sessions and account switches", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    const { db } = database;
    await migrateDatabase(db, resolve("packages/database/migrations"));
    const now = () => new Date("2026-11-25T18:00:00Z");
    const accounts = qaFixtureAccounts.filter(
      ({ key }) => key === "demo-full" || key === "qa-loaded",
    );
    await loadQaFixtures(db, { accounts, now: now() });
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
    });
    const app = createApp({ db, config, now, log: () => {} });
    const auth = createAuthService({ db, now, sessionTtlDays: 7, ownerEmails: [] });
    const login = async ({ email, password }: (typeof accounts)[number]) =>
      (await auth.login({ email, password }, { ipAddress: null, userAgent: "schedule-test" }))
        .token;
    const [first, second] = accounts;
    if (!first || !second) throw Error("Missing schedule accounts");

    // Separate seeded tasks keep a broken replay in one sequence from masking the other.
    for (const [owner, other, replay] of [
      [first, second, "answer"],
      [second, first, "undo"],
    ] as const) {
      const phone = await login(owner);
      const mac = await login(owner);
      const switched = await login(other);
      const proposal = await db.query.workspaceScheduleProposals.findFirst({
        where: and(
          eq(workspaceScheduleProposals.userId, owner.id),
          eq(workspaceScheduleProposals.workspace, "tasks"),
        ),
      });
      if (!proposal) throw Error("Missing Task choice");
      const path = `/v1/decisions/schedule/tasks/${proposal.id}`;
      const send = (token: string, action: "answer" | "undo", expectedRevision: string) =>
        app.request(`${path}/${action}`, {
          method: "POST",
          headers: { authorization: `Session ${token}`, "content-type": "application/json" },
          body: JSON.stringify(
            action === "answer" ? { choice: "accept", expectedRevision } : { expectedRevision },
          ),
        });
      const state = async () => {
        const source = await db.query.reminders.findFirst({
          where: and(eq(reminders.userId, owner.id), eq(reminders.id, proposal.sourceId)),
          columns: { taskRevision: true, scheduledAt: true },
        });
        const decision = await db.query.workspaceScheduleProposals.findFirst({
          where: and(
            eq(workspaceScheduleProposals.userId, owner.id),
            eq(workspaceScheduleProposals.id, proposal.id),
          ),
        });
        if (!source || !decision) throw Error("Missing schedule state");
        return {
          scheduledAt: source.scheduledAt?.toISOString() ?? null,
          taskRevision: source.taskRevision,
          status: decision.status,
          decisionRevision: decision.proposal.decisionRevision ?? "1",
        };
      };
      const transition = async (token: string, action: "answer" | "undo", revision: string) => {
        const result = await send(token, action, revision);
        expect(result.status).toBe(200);
        const version = Number(revision) + 1;
        const expected = {
          status: action === "answer" ? "accepted" : "pending",
          decisionRevision: String(version),
        };
        expect.soft(await result.json()).toMatchObject({ id: proposal.id, ...expected });
        expect
          .soft(await state())
          .toEqual({
            ...expected,
            taskRevision: version,
            scheduledAt:
              action === "answer" ? proposal.proposal.scheduledAt : proposal.proposal.previousAt,
          });
      };
      await transition(phone, "answer", "1");
      const accepted = await state();
      expect((await send(switched, "undo", "2")).status).toBe(404);
      expect(await state()).toEqual(accepted);
      await transition(mac, "undo", "2");
      const reopened = await state();
      expect((await send(switched, "answer", "3")).status).toBe(404);
      expect(await state()).toEqual(reopened);
      if (replay === "undo") await transition(phone, "answer", "3");
      const before = await state();
      const stale = await send(phone, replay, replay === "answer" ? "1" : "2");
      expect.soft(stale.status, `stale ${replay}`).toBe(409);
      expect.soft(await state(), `after stale ${replay}`).toEqual(before);
    }
  } finally {
    await database.close();
    await container.stop();
  }
}, 120_000);
