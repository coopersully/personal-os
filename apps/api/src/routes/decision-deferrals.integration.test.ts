import { resolve } from "node:path";
import {
  calendarEvents,
  createDatabaseClient,
  migrateDatabase,
  reminders,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { AccessScope, DecisionDeferrals } from "@personal-os/domain";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { errorResponse } from "../errors.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa-fixtures.js";
import type { AppEnv } from "../types.js";
import { registerDecisionDeferrals } from "./decision-deferrals.js";

it("invalidates prior deferrals on answer and rejects an offline deferral after Undo", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  const db = database.db;
  try {
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(db, { accounts });
    const userId = accounts[0]?.id;
    if (!userId) throw Error("Missing fixture owner");
    const scopes = new Set<AccessScope>(["calendar:read", "tasks:read"]);
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", { userId, actorId: userId, actorType: "user", scopes });
      c.set("requestId", "decision-deferral");
      await next();
    });
    app.onError(errorResponse);
    registerDecisionDeferrals(app, db, () => new Date("2026-12-18T15:00:00Z"));
    const path = "/v1/decisions/deferred";
    const read = async () => (await (await app.request(path)).json()) as DecisionDeferrals;
    const { date } = await read();
    for (const workspace of ["calendar", "tasks"] as const) {
      const row = await db.query.workspaceScheduleProposals.findFirst({
        where: and(
          eq(workspaceScheduleProposals.userId, userId),
          eq(workspaceScheduleProposals.workspace, workspace),
        ),
      });
      if (!row) throw Error("Missing fixture proposal");
      const { id, proposal } = row;
      const defer = (revision: string) =>
        app.request(path, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ workspace, id, date, revision }),
        });
      // Simulate the owner's persisted answer and Undo without touching the provider.
      const transition = (status: "accepted" | "pending", decisionRevision: string) =>
        db
          .update(workspaceScheduleProposals)
          .set({ status, proposal: { ...proposal, decisionRevision } })
          .where(
            and(
              eq(workspaceScheduleProposals.userId, userId),
              eq(workspaceScheduleProposals.id, id),
            ),
          );
      expect((await defer("1")).status).toBe(200);
      expect((await read()).deferred).toContainEqual({ workspace, id, revision: "1" });
      await transition("accepted", "2");
      expect((await read()).deferred.some((d) => d.id === id)).toBe(false);
      expect((await defer("2")).status).toBe(409);
      await transition("pending", "3");
      expect((await defer("1")).status).toBe(409);
      expect((await read()).deferred.some((d) => d.id === id)).toBe(false);
      expect((await defer("3")).status).toBe(200);
      expect((await read()).deferred).toContainEqual({ workspace, id, revision: "3" });
      scopes.delete(`${workspace}:read`);
      expect((await read()).deferred.some((d) => d.id === id)).toBe(false);
      expect((await defer("3")).status).toBe(403);
      scopes.add(`${workspace}:read`);
      // A source can change without any write to the still-pending proposal.
      if (workspace === "calendar") {
        await db
          .update(calendarEvents)
          .set({ status: "cancelled" })
          .where(eq(calendarEvents.id, row.sourceId));
      } else {
        await db
          .update(reminders)
          .set({ taskRevision: Number(proposal.expectedSourceRevision) + 1 })
          .where(eq(reminders.id, row.sourceId));
      }
      expect((await read()).deferred.some((d) => d.id === id)).toBe(false);
      expect((await defer("3")).status).toBe(409);
    }
  } finally {
    await database.close();
    await container.stop();
  }
}, 300_000);
