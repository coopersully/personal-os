import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeAnswerContinuations,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createAutomationHostService } from "./automation-host-service.js";

const encryptionKey = Buffer.alloc(32, 7).toString("base64");
const instant = new Date("2026-10-09T15:00:00Z");
const now = () => instant;

/** State and identity fences on host schedules, answer binding and delivery reconciliation. */
describe.sequential("automation host fences", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function fixture() {
    const userId = randomUUID();
    const connectionId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.com`,
      displayName: "Host owner",
      passwordHash: "unused",
    });
    await database.db.insert(executionPolicySettings).values({ userId, reviewBypassEnabled: true });
    const scopes = ["finances:maintain", "finances:write", "finances:execute"] as const;
    await database.db.insert(accessTokens).values({
      userId,
      name: "Original host",
      authorizationConnectionId: connectionId,
      tokenHash: randomUUID(),
      scopes: ["finances:maintain"],
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const [token] = await database.db
      .insert(accessTokens)
      .values({
        userId,
        name: "Executing host",
        authorizationConnectionId: connectionId,
        tokenHash: randomUUID(),
        scopes: [...scopes],
        expiresAt: new Date(Date.now() + 86_400_000),
      })
      .returning();
    if (!token) throw new Error("token");
    const human: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const agent: Principal = {
      userId,
      actorId: token.id,
      actorType: "agent",
      authorizationConnectionId: connectionId,
      scopes: new Set(scopes),
    };
    const service = createAutomationHostService({ db: database.db, now, encryptionKey });
    const create = () =>
      service.create(human, {
        tenantAuthorizationConnectionId: connectionId,
        label: "Finance",
        requestedScopes: ["finances:maintain"],
        hostSurface: "codex_desktop",
        trigger: {
          type: "recurring",
          recurrence: { type: "interval", everyMinutes: 15, timeZone: "America/New_York" },
        },
      });
    const activate = async () => {
      const created = await create();
      return service.bind(human, created.schedule.id, {
        expectedVersion: 1,
        expectedState: "setup_pending",
        hostSurface: "codex_desktop",
        hostAutomationId: `host-${randomUUID()}`,
        nextExpectedAt: "2026-10-09T15:15:00Z",
      });
    };
    const answer = async (values: Partial<typeof financeAnswerContinuations.$inferInsert> = {}) => {
      const [row] = await database.db
        .insert(financeAnswerContinuations)
        .values({
          userId,
          operationId: randomUUID(),
          reviewCaseId: randomUUID(),
          transactionId: randomUUID(),
          resultingWorkRevision: 2n,
          ...values,
        })
        .returning();
      if (!row) throw new Error("answer");
      return row;
    };
    return { userId, connectionId, human, agent, service, create, activate, answer };
  }

  it("fences observation, cancellation and revocation on the expected state", async () => {
    const f = await fixture();
    const created = await f.create();
    const id = created.schedule.id;
    await expect(
      f.service.observe(f.agent, id, {
        expectedVersion: 1,
        expectedState: "active",
        hostSurface: "codex_desktop",
        observedState: "active",
        observedAt: instant.toISOString(),
        nextExpectedAt: "2026-10-09T15:15:00Z",
      }),
    ).rejects.toMatchObject({ code: "conflict", message: "The host schedule state changed." });
    await expect(
      f.service.revoke(f.human, id, { expectedVersion: 1, expectedState: "active" }),
    ).rejects.toMatchObject({ code: "conflict", message: "The host schedule state changed." });
    expect((await f.service.list(f.human))[0]?.schedule).toMatchObject({
      state: "setup_pending",
      version: 1,
    });
    const active = await f.activate();
    await expect(
      f.service.cancel(f.human, active.schedule.id, {
        expectedVersion: 2,
        expectedState: "setup_pending",
      }),
    ).rejects.toMatchObject({ code: "conflict", message: "The host schedule state changed." });
  });

  it("refuses an agent schedule that asks for scopes the caller does not hold", async () => {
    const f = await fixture();
    await expect(
      f.service.create(f.agent, {
        tenantAuthorizationConnectionId: f.connectionId,
        label: "Wider",
        requestedScopes: ["finances:maintain", "finances:read"],
        hostSurface: "codex_desktop",
        trigger: {
          type: "recurring",
          recurrence: { type: "interval", everyMinutes: 15, timeZone: "America/New_York" },
        },
      }),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "A schedule cannot expand the caller's scopes.",
    });
  });

  it("binds answers and recovers runs only through an active schedule", async () => {
    const f = await fixture();
    const pending = await f.create();
    const unbound = await f.answer();
    // The owner assigns an answer against the receiving host and revision they last saw.
    const binding = (scheduleId: string) => ({
      scheduleId,
      expectedScheduleId: unbound.automationScheduleId,
      expectedUpdatedAt: unbound.updatedAt.toISOString(),
      expectedFireState: unbound.fireState as "pending" | "unavailable",
    });
    await expect(
      f.service.bindAnswer(f.human, unbound.id, binding(pending.schedule.id)),
    ).rejects.toMatchObject({ code: "conflict", message: "Choose an active host schedule." });
    await expect(
      f.service.recoverHostRun(f.human, randomUUID(), {
        scheduleId: pending.schedule.id,
        expectedScheduleId: pending.schedule.id,
        expectedConnectionId: f.connectionId,
        expectedUpdatedAt: instant.toISOString(),
        hostChecked: true,
      }),
    ).rejects.toMatchObject({ code: "conflict", message: "Choose an active host schedule." });

    const active = await f.activate();
    await expect(
      f.service.bindAnswer(f.agent, unbound.id, binding(active.schedule.id)),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "Only the owner can assign an unbound answer.",
    });
    await expect(
      f.service.bindAnswer(f.human, randomUUID(), binding(active.schedule.id)),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "This answer has been submitted or is no longer pending.",
    });
    expect(await f.service.bindAnswer(f.human, unbound.id, binding(active.schedule.id))).toEqual({
      id: unbound.id,
    });
  });

  it("reads continuations only through the original agent connection", async () => {
    const f = await fixture();
    const active = await f.activate();
    await expect(f.service.continuations(f.human, active.schedule.id)).rejects.toMatchObject({
      code: "forbidden",
      message: "Read continuations through the original active host connection.",
    });
    expect(await f.service.hostRuns(f.human)).toEqual([]);
  });

  it("reconciles delivery only after the host had time to respond", async () => {
    const f = await fixture();
    const recent = await f.answer({ fireState: "submitting", updatedAt: instant });
    await expect(
      f.service.reconcileDelivery(f.human, recent.id, {
        expectedUpdatedAt: instant.toISOString(),
        hostChecked: true,
      }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "This delivery changed or may still be executing. Reload before recovery.",
    });

    const tenMinutesAgo = new Date(instant.getTime() - 10 * 60_000);
    const orphan = await f.answer({ fireState: "uncertain", updatedAt: tenMinutesAgo });
    await expect(
      f.service.reconcileDelivery(f.agent, orphan.id, {
        expectedUpdatedAt: tenMinutesAgo.toISOString(),
        hostChecked: true,
      }),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "This answer has no original host connection.",
    });

    const accepted = await f.answer({ fireState: "accepted", updatedAt: tenMinutesAgo });
    expect(
      await f.service.reconcileDelivery(f.human, accepted.id, {
        expectedUpdatedAt: tenMinutesAgo.toISOString(),
        hostChecked: true,
      }),
    ).toEqual({ id: accepted.id });
    const [stored] = await database.db
      .select({ fireState: financeAnswerContinuations.fireState })
      .from(financeAnswerContinuations)
      .where(eq(financeAnswerContinuations.id, accepted.id));
    expect(stored?.fireState).toBe("unavailable");
  });
});
