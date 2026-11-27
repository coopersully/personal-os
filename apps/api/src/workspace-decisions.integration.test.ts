import { resolve } from "node:path";
import {
  answerFinanceDecisionReply,
  applyFinanceDecision,
  applyMailDecision,
  readFinanceDecisions,
  readMailDecisions,
} from "@personal-os/api-client/decisions";
import { createDatabaseClient, financeTransactions, migrateDatabase } from "@personal-os/database";
import type { AccessScope, ScheduleProposal } from "@personal-os/domain";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { createCalendarService } from "./calendar-service.js";
import { errorResponse } from "./errors.js";
import { createInboxService } from "./finance/inbox-service.js";
import { createMailService } from "./mail-service.js";
import { loadQaFixtures, qaFixtureAccounts } from "./qa-fixtures.js";
import { registerDecisionDeferrals } from "./routes/decision-deferrals.js";
import { registerScheduleProposals } from "./routes/schedule-proposals.js";
import { createTaskService } from "./task-service.js";
import type { AppEnv } from "./types.js";

it("applies owned workspace decisions, guards changing sources and recovers answered cards after a lost response", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const complete = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts: complete });
    const owner = complete[0]?.id;
    if (!owner) throw Error("Missing demo account");
    const mail = createMailService({
      db: database.db,
      now: () => new Date(),
      reviewSigningKey: "test",
      gateway: { send: async () => {}, update: async () => {} },
    });
    const principal = {
      actorType: "user" as const,
      userId: owner,
      actorId: owner,
      scopes: new Set<AccessScope>([
        "mail:read",
        "mail:write",
        "tasks:read",
        "tasks:write",
        "calendar:read",
        "calendar:write",
        "today:publish",
      ]),
    };
    const mctx = { principal, requestId: "decision" };
    const mailApi = {
      listMailRules: () => mail.listRules(owner),
      activateMailRule: (id: string, input: Parameters<typeof mail.activateRule>[1]) =>
        mail.activateRule(id, input, mctx),
      declineMailRule: (id: string, version: number) => mail.declineRule(id, version, mctx),
    };
    const [rule] = await readMailDecisions(mailApi);
    if (!rule) throw Error("Missing seeded Mail decision");
    let clock = new Date("2026-11-25T20:00:00Z");
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", principal);
      c.set("requestId", "acceptance");
      await next();
    });
    app.onError(errorResponse);
    registerDecisionDeferrals(app, database.db, () => clock);
    const rejectProvider = async () => {
      throw Error("Provider calls are outside this decision flow.");
    };
    const calendar = createCalendarService({
      db: database.db,
      now: () => new Date(),
      connectedEvents: { create: rejectProvider, delete: rejectProvider, update: rejectProvider },
    });
    const tasks = createTaskService({
      db: database.db,
      now: () => new Date(),
      movePreviewSecret: "demo",
    });
    registerScheduleProposals(app, { db: database.db, tasks, calendar, now: () => clock });
    const request = (path: string, body?: unknown) =>
      app.request(
        `/v1/decisions/schedule/${path}`,
        body
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
    for (const workspace of ["calendar", "tasks"] as const) {
      const [seeded] = (await (await request(workspace)).json()) as ScheduleProposal[];
      if (!seeded) throw Error(`Missing ${workspace} proposal`);
      const input = {
        id: crypto.randomUUID(),
        workspace,
        sourceId: seeded.sourceId,
        expectedSourceRevision: seeded.expectedSourceRevision,
        scheduledAt: seeded.scheduledAt,
        reason: "Try another time.",
      };
      expect((await request(workspace, input)).status).toBe(200);
      expect((await request(workspace, input)).status).toBe(200);
      expect((await request(workspace, { ...input, reason: "Different command" })).status).toBe(
        409,
      );
      const path = `${workspace}/${seeded.id}/answer`;
      expect((await request(path, { choice: "accept" })).status).toBe(200);
      expect((await request(path, { choice: "accept" })).status).toBe(200);
      expect((await request(path, { choice: "decline" })).status).toBe(409);
      expect(await (await request(`${workspace}/${seeded.id}`)).json()).toMatchObject({
        status: "accepted",
      });
      expect(
        workspace === "calendar"
          ? (await calendar.getEvent(seeded.sourceId, owner)).startsAt
          : (await tasks.get(seeded.sourceId, owner)).scheduledAt,
      ).toBe(seeded.scheduledAt);
      expect((await request(`${workspace}/${input.id}/answer`, { choice: "accept" })).status).toBe(
        409,
      );
      expect(await (await request(`${workspace}/${input.id}`)).json()).toMatchObject({
        status: "stale",
      });
    }
    const read = async () =>
      (await (await app.request("/v1/decisions/deferred")).json()) as {
        date: string;
        deferred: unknown[];
      };
    const defer = async (date: string, revision: string) =>
      app.request("/v1/decisions/deferred", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace: "mail", id: rule.id, revision, date }),
      });
    const date = (await read()).date;
    expect((await defer(date, "99")).status).toBe(409);
    expect((await defer(date, String(rule.version))).status).toBe(200);
    expect((await defer(date, String(rule.version))).status).toBe(200);
    expect((await read()).deferred).toHaveLength(1);
    clock = new Date("2026-11-26T20:00:00Z");
    expect((await read()).deferred).toEqual([]);
    expect((await defer(date, String(rule.version))).status).toBe(409);
    const preview = await mail.previewSavedRule(owner, rule.id);
    expect(await applyMailDecision(mailApi, rule, preview, "decline")).toBe("applied");
    expect(await applyMailDecision(mailApi, rule, preview, "decline")).toBe("applied");
    expect((await readMailDecisions(mailApi)).some((r) => r.id === rule.id)).toBe(false);
    expect(await applyMailDecision(mailApi, rule, preview, "accept")).toBe("stale");
    const edited = await mail.updateRule(
      rule.id,
      { expectedVersion: rule.version + 1, name: "Updated newsletters" },
      mctx,
    );
    expect((await readMailDecisions(mailApi)).some((r) => r.id === edited.id)).toBe(true);
    const editedPreview = await mail.previewSavedRule(owner, edited.id);
    expect(await applyMailDecision(mailApi, edited, editedPreview, "accept")).toBe("applied");
    const service = createInboxService({ db: database.db, now: () => new Date() });
    const context = {
      actorType: "user" as const,
      actorId: owner,
      userId: owner,
      canMutate: true,
      canSelfApprove: false,
      bypassEnabled: false,
      requestId: "decision-test",
    };
    const reader = {
      getFinanceInbox: () => service.getFinanceInbox(owner),
      getFinanceCategories: () =>
        database.db.query.financeCategories.findMany({
          where: (row, { eq }) => eq(row.userId, owner),
        }),
    };
    const [original] = await readFinanceDecisions(reader);
    if (!original) throw Error("Missing seeded decision");
    const reviewRow = await service.getFinanceReviewHistoryItem(owner, original.id);
    if (!reviewRow.transactionId) throw Error("Missing seeded transaction");
    await database.db
      .update(financeTransactions)
      .set({ category: "Travel" })
      .where(eq(financeTransactions.id, reviewRow.transactionId));
    const [card] = await readFinanceDecisions(reader);
    expect(card).toMatchObject({
      category: "Subscriptions",
      transaction: { merchant: "FIGMA", amount: 19.99 },
    });
    if (!card) throw Error("Missing seeded decision");
    const writer = {
      answerFinanceReview: async (
        id: string,
        input: Parameters<typeof service.answerFinanceReview>[1],
      ) => {
        await service.answerFinanceReview(id, input, context);
        throw Error("Connection closed after commit");
      },
      getFinanceReviewHistoryItem: (id: string) => service.getFinanceReviewHistoryItem(owner, id),
    };
    expect(card.revision).toBe(original.revision);
    expect(card.transaction.revision).not.toBe(original.transaction.revision);
    expect(await applyFinanceDecision(writer, original, "accept")).toBe("stale");
    expect(
      await database.db.query.financeTransactions.findFirst({
        where: eq(financeTransactions.id, reviewRow.transactionId),
      }),
    ).toMatchObject({ category: "Travel" });
    expect((await writer.getFinanceReviewHistoryItem(card.id)).status).toBe("open");
    await expect(
      service.answerFinanceReview(
        card.id,
        {
          answer: "Stale decision",
          expectedRevision: "99",
          idempotencyKey: "stale",
          resolution: { type: "dismiss", rationale: "Expired" },
        },
        context,
      ),
    ).rejects.toThrow("proposal changed");
    const reply = {
      id: card.id,
      run: (side: "accept" | "decline") => applyFinanceDecision(writer, card, side),
    };
    expect(await answerFinanceDecisionReply("yeah, but can you check?", reply, reply)).toBe(
      "unmatched",
    );
    expect(await answerFinanceDecisionReply("yes", reply, { ...reply, id: "new-card" })).toBe(
      "stale",
    );
    expect(await answerFinanceDecisionReply("yeah, use it", reply, reply)).toBe("applied");
    expect(await applyFinanceDecision(writer, card, "accept")).toBe("applied");
    expect(await applyFinanceDecision(writer, card, "decline")).toBe("stale");
    expect(await readFinanceDecisions(reader)).toEqual([]);
    expect(await writer.getFinanceReviewHistoryItem(card.id)).toMatchObject({
      status: "resolved",
      resolution: card.proposal,
    });
  } finally {
    await database.close();
    await container.stop();
  }
}, 120_000);
