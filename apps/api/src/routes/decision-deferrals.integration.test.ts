import { resolve } from "node:path";
import {
  calendarEvents,
  calendars,
  createDatabaseClient,
  migrateDatabase,
  reminders,
  users,
  workspaceDecisionDeferrals,
  workspaceScheduleProposals,
} from "@personal-os/database";
import type { AccessScope, DecisionDeferrals } from "@personal-os/domain";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, vi } from "vitest";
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
    const start = Date.parse("2026-12-18T15:00:00Z");
    let clock = start;
    const now = () => new Date(clock);
    await loadQaFixtures(db, { accounts, now: now() });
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
    registerDecisionDeferrals(app, db, now);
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
      const blockedPut = async (tx: typeof db) => {
        const response = defer("3");
        await vi.waitFor(
          async () => {
            await tx.execute(sql`SELECT pg_stat_clear_snapshot()`);
            const blocked = await tx.execute(sql`SELECT 1 FROM pg_stat_activity
              WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`);
            expect(blocked.rows).toHaveLength(1);
          },
          { timeout: 5000 },
        );
        return { response };
      };
      if (workspace === "tasks") {
        for (const change of ["midnight", "zone"]) {
          clock = Date.parse("2026-12-19T04:59:59Z");
          // The stale PUT is already past eligibility and blocked on the saved
          // row when the other writer commits tomorrow's deferral.
          const { response } = await db.transaction(async (tx) => {
            await tx
              .update(workspaceDecisionDeferrals)
              .set({ planningDate: "2026-12-19" })
              .where(
                and(
                  eq(workspaceDecisionDeferrals.userId, userId),
                  eq(workspaceDecisionDeferrals.workspace, workspace),
                  eq(workspaceDecisionDeferrals.id, id),
                ),
              );
            const blocked = await blockedPut(tx);
            if (change === "midnight") clock += 1000;
            else
              await tx.update(users).set({ planningTimezone: "UTC" }).where(eq(users.id, userId));
            return blocked;
          });
          expect((await response).status, change).toBe(409);
          expect(await read()).toMatchObject({
            date: "2026-12-19",
            deferred: [{ workspace, id, revision: "3" }],
          });
          clock = start;
          if (change === "zone")
            await db
              .update(users)
              .set({ planningTimezone: "America/New_York" })
              .where(eq(users.id, userId));
          expect((await defer("3")).status).toBe(200);
        }
      }
      // A racing editor can commit a source change with no proposal write. A
      // deferral must wait, read the committed eligibility, and leave revision 3 intact.
      const savedDeferral = () =>
        db
          .select({
            revision: workspaceDecisionDeferrals.revision,
            writtenBy: sql<string>`xmin::text`,
          })
          .from(workspaceDecisionDeferrals)
          .where(
            and(
              eq(workspaceDecisionDeferrals.userId, userId),
              eq(workspaceDecisionDeferrals.workspace, workspace),
              eq(workspaceDecisionDeferrals.id, id),
            ),
          );
      const saved = await savedDeferral();
      expect(saved).toMatchObject([{ revision: "3" }]);
      const raceEdit = async (
        edit: (tx: typeof db) => Promise<unknown>,
        whileBlocked?: (tx: typeof db) => Promise<void>,
      ) => {
        const { response } = await db.transaction(async (tx) => {
          await edit(tx);
          const { response } = await blockedPut(tx);
          await whileBlocked?.(tx);
          // An owner settling the edit must still be able to lock the proposal last.
          await tx
            .select({ id: workspaceScheduleProposals.id })
            .from(workspaceScheduleProposals)
            .where(
              and(
                eq(workspaceScheduleProposals.userId, userId),
                eq(workspaceScheduleProposals.id, id),
              ),
            )
            .for("update", { noWait: true });
          return { response };
        });
        expect((await response).status).toBe(409);
        // The write must not even replace the same revision with another UPSERT.
        expect(await savedDeferral()).toEqual(saved);
      };
      if (workspace === "calendar") {
        const source = and(eq(calendarEvents.id, row.sourceId), eq(calendarEvents.userId, userId));
        const event = await db.query.calendarEvents.findFirst({ where: source });
        if (!event) throw Error("Missing fixture event");
        const calendar = and(eq(calendars.id, event.calendarId), eq(calendars.userId, userId));
        await raceEdit((tx) => tx.update(calendars).set({ isWritable: false }).where(calendar));
        await db.update(calendars).set({ isWritable: true }).where(calendar);
        await raceEdit((tx) =>
          tx.update(calendarEvents).set({ status: "cancelled" }).where(source),
        );
        await db.update(calendarEvents).set({ status: event.status }).where(source);
        expect((await read()).deferred).toContainEqual({ workspace, id, revision: "3" });
        // Match deleteLocalCalendar. A blocked deferral must not already hold the event.
        const deletedAt = new Date("2026-12-18T15:00:00Z");
        await raceEdit(
          (tx) => tx.update(calendars).set({ deletedAt }).where(calendar),
          async (tx) => {
            const events = await tx
              .select({ id: calendarEvents.id })
              .from(calendarEvents)
              .where(source)
              .for("update", { noWait: true });
            expect(events).toEqual([{ id: row.sourceId }]);
            await tx.update(calendarEvents).set({ deletedAt }).where(source);
          },
        );
      } else {
        await raceEdit((tx) =>
          tx
            .update(reminders)
            .set({ taskRevision: Number(proposal.expectedSourceRevision) + 1 })
            .where(eq(reminders.id, row.sourceId)),
        );
      }
      expect((await read()).deferred.some((d) => d.id === id)).toBe(false);
      expect((await defer("3")).status).toBe(409);
    }
  } finally {
    await database.close();
    await container.stop();
  }
}, 300_000);
