import { resolve } from "node:path";
import { createApiClient } from "@personal-os/api-client";
import {
  answerFinanceDecision,
  type FinanceDecision,
  readFinanceDecisions,
  undoFinanceDecision,
} from "@personal-os/api-client/decisions";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeClassificationDecisions,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  workspaceDecisionDeferrals,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createApp } from "../app.js";
import { createAuthService } from "../auth-service.js";
import { loadConfig } from "../config.js";
import { loadQaFixtures, qaFixtureAccounts } from "../qa-fixtures.js";

/** The Finance Inbox answer's inverse, through the HTTP route and the app's decision helpers. */
describe.sequential("Finance Inbox answer undo", { timeout: 60_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let api: ReturnType<typeof createApiClient>;
  let agent: ReturnType<typeof createApiClient>;
  let owner: string;
  let clock = new Date("2026-12-17T15:00:00Z");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    const accounts = qaFixtureAccounts.filter((account) => account.key === "demo-full");
    await loadQaFixtures(database.db, { accounts });
    const account = accounts[0];
    if (!account) throw Error("Missing demo account");
    owner = account.id;
    const config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      REGISTRATION_MODE: "open",
    });
    const now = () => clock;
    const app = createApp({ config, db: database.db, now, log: () => {} });
    const auth = createAuthService({
      db: database.db,
      now,
      sessionTtlDays: 30,
      registrationMode: "open",
    });
    const fetch: typeof globalThis.fetch = async (input, init) =>
      app.request(new Request(input, init));
    const session = await auth.login(
      { email: account.email, password: account.password },
      { ipAddress: null, userAgent: "test" },
    );
    api = createApiClient({ baseUrl: config.apiBaseUrl, sessionToken: session.token, fetch });
    const token = await auth.createAccessToken(owner, {
      name: "Agent",
      scopes: ["finances:read", "finances:write"],
    });
    agent = createApiClient({ baseUrl: config.apiBaseUrl, token: token.token, fetch });
  }, 180_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  const card = async () => {
    const [decision] = await readFinanceDecisions(api);
    if (!decision) throw Error("Missing seeded Finance decision");
    return decision;
  };
  const transactionId = async (decision: FinanceDecision) => {
    const row = await database.db.query.financeReviewCases.findFirst({
      where: eq(financeReviewCases.id, decision.id),
    });
    if (!row) throw Error("Missing review case");
    return row.transactionId;
  };
  const transaction = async (decision: FinanceDecision) => {
    const id = await transactionId(decision);
    return database.db.query.financeTransactions.findFirst({
      where: eq(financeTransactions.id, id),
    });
  };
  const allocations = async (decision: FinanceDecision) =>
    database.db
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.transactionId, await transactionId(decision)),
          eq(financeTransactionAllocations.state, "active"),
        ),
      );

  it("asks the widget the same first question, and drops it once it is put off for today", async () => {
    const decision = await card();
    const { question, openQuestions } = await api.getFinanceNeedsYou();
    expect(question).toMatchObject({
      id: decision.id,
      revision: decision.revision,
      transactionRevision: decision.transaction.revision,
      merchant: decision.transaction.merchant,
      category: decision.category,
      proposal: decision.proposal,
    });
    expect(openQuestions).toBe((await api.getFinanceGlance()).openQuestions);
    const defer = (date: string) =>
      database.db
        .insert(workspaceDecisionDeferrals)
        .values({
          userId: owner,
          workspace: "finances",
          id: decision.id,
          revision: decision.revision,
          planningDate: date,
        })
        .onConflictDoUpdate({
          target: [
            workspaceDecisionDeferrals.userId,
            workspaceDecisionDeferrals.workspace,
            workspaceDecisionDeferrals.id,
          ],
          set: { planningDate: date },
        });
    await defer("2026-12-17");
    expect((await api.getFinanceNeedsYou()).question?.id).not.toBe(decision.id);
    await defer("2026-12-16");
    expect((await api.getFinanceNeedsYou()).question?.id).toBe(decision.id);
  });

  it("undoes a category answer exactly: category, breakdown, classification and the case", async () => {
    const decision = await card();
    const before = await transaction(decision);
    const beforeAllocations = (await allocations(decision)).map((row) => row.categoryId);
    const answered = await answerFinanceDecision(api, decision, "accept");
    expect(answered.outcome).toBe("applied");
    expect(answered.undoRevision).toBeDefined();
    expect((await transaction(decision))?.categoryId).toBe(decision.proposal.categoryId);
    expect(await readFinanceDecisions(api)).toEqual([]);

    // Another actor cannot undo the person's answer.
    await expect(
      agent.undoFinanceReviewAnswer(decision.id, { expectedRevision: answered.undoRevision ?? "" }),
    ).rejects.toMatchObject({ status: 403 });
    // A stale revision is refused and names nothing new.
    await expect(
      api.undoFinanceReviewAnswer(decision.id, { expectedRevision: "999" }),
    ).rejects.toMatchObject({ status: 409 });

    expect(await undoFinanceDecision(api, decision.id, answered.undoRevision ?? "")).toBe("undone");
    const after = await transaction(decision);
    expect(after).toMatchObject({
      category: before?.category,
      categoryId: before?.categoryId,
      categorySource: before?.categorySource,
      categoryRationale: before?.categoryRationale,
      needsReview: before?.needsReview,
    });
    expect((await allocations(decision)).map((row) => row.categoryId)).toEqual(beforeAllocations);
    const decisions = await database.db
      .select()
      .from(financeClassificationDecisions)
      .where(eq(financeClassificationDecisions.transactionId, await transactionId(decision)));
    expect(decisions.filter((row) => row.retractedAt === null && row.source === "user")).toEqual(
      [],
    );
    const reopened = await api.getFinanceReviewHistoryItem(decision.id);
    expect(reopened).toMatchObject({ status: "open", resolvedAt: null, resolution: null });
    const audit = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.action, "finance.review_answer_undone"));
    expect(audit).toHaveLength(1);
    // The reopened question is back in the stack and can be answered again.
    const again = await card();
    expect(again.id).toBe(decision.id);
    expect(again.revision).not.toBe(decision.revision);
    // A second undo of the same answer reports what it finds instead of writing twice.
    expect(await undoFinanceDecision(api, decision.id, answered.undoRevision ?? "")).toBe("undone");
  });

  it("undoes a decline and restores the note the case had", async () => {
    const decision = await card();
    await api.answerFinanceReview(decision.id, {
      answer: "It was a team tool.",
      expectedRevision: decision.revision,
      expectedTransactionRevision: decision.transaction.revision,
      idempotencyKey: `note-${decision.revision}`,
      resolution: { type: "clarify", clarification: "It was a team tool." },
    });
    const noted = await card();
    const answered = await answerFinanceDecision(api, noted, "decline");
    expect(answered).toMatchObject({ outcome: "applied", undoRevision: expect.any(String) });
    const before = await transaction(noted);
    expect(await undoFinanceDecision(api, noted.id, answered.undoRevision ?? "")).toBe("undone");
    expect(await transaction(noted)).toMatchObject({ updatedAt: before?.updatedAt });
    expect(await api.getFinanceReviewHistoryItem(noted.id)).toMatchObject({
      status: "open",
      resolution: { type: "clarify", clarification: "It was a team tool." },
    });
  });

  it("refuses an undo after the window or after the category changed again", async () => {
    const decision = await card();
    const answered = await answerFinanceDecision(api, decision, "accept");
    clock = new Date(clock.getTime() + 3 * 60_000);
    expect(await undoFinanceDecision(api, decision.id, answered.undoRevision ?? "")).toBe(
      "refused",
    );
    expect((await api.getFinanceReviewHistoryItem(decision.id)).status).toBe("resolved");

    // A fresh answer inside its window, then a later category change, is final.
    await database.db
      .update(financeReviewCases)
      .set({ status: "open", resolution: null, resolutionProvenance: null, resolvedAt: null })
      .where(eq(financeReviewCases.id, decision.id));
    const reopened = await card();
    const second = await answerFinanceDecision(api, reopened, "accept");
    await database.db
      .update(financeTransactions)
      .set({ categoryId: null, category: null })
      .where(eq(financeTransactions.id, await transactionId(reopened)));
    await expect(
      api.undoFinanceReviewAnswer(reopened.id, { expectedRevision: second.undoRevision ?? "" }),
    ).rejects.toMatchObject({
      status: 409,
      message: "The category changed again after this answer.",
    });
  });

  it("offers no undo for an answer that recorded no inverse", async () => {
    const [row] = await database.db
      .select()
      .from(financeReviewCases)
      .where(and(eq(financeReviewCases.userId, owner), eq(financeReviewCases.status, "resolved")))
      .limit(1);
    if (!row) throw Error("Missing resolved case");
    await database.db
      .update(financeReviewCases)
      .set({ resolutionProvenance: { actorId: owner, actorType: "user" } })
      .where(eq(financeReviewCases.id, row.id));
    const fresh = await api.getFinanceReviewHistoryItem(row.id);
    await expect(
      api.undoFinanceReviewAnswer(row.id, { expectedRevision: fresh.revision ?? "" }),
    ).rejects.toMatchObject({ status: 409, message: "This answer can't be undone." });
  });
});
