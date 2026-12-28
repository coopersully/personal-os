import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeCategories,
  financeMaintenanceCandidates,
  financeReviewActionRequests,
  financeReviewCases,
  financeTransactions,
  migrateDatabase,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceLedgerService } from "./ledger-service.js";
import { upkeepQuestionLimit } from "./question-limit.js";
import { issueMaintenanceReviewQuestion } from "./review-action-service.js";
import { createFinanceService } from "./service.js";

type Seed = Partial<typeof financeTransactions.$inferInsert> & { merchant: string };

describe.sequential("Finance reviews with nothing left to ask", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  const now = new Date("2026-12-28T12:00:00Z");
  const letters = (index: number) =>
    `${String.fromCharCode(65 + (index % 26))}${String.fromCharCode(65 + Math.floor(index / 26))}x`;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  }, 60_000);

  /** One transaction per seed, each already asked about by an earlier upkeep run. */
  async function setup(seeds: Seed[]) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Review owner",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const userId = owner.id;
    const [account] = await database.db
      .insert(financeAccounts)
      .values({ institution: "Bank", name: "Checking", provider: "manual", userId })
      .returning();
    const [category] = await database.db
      .insert(financeCategories)
      .values({ color: "#123456", group: "wants", name: "Eating out", slug: "eating-out", userId })
      .returning();
    if (!account || !category) throw new Error("Missing fixtures");
    const [oldRun] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        domain: "finances",
        rulebookVersion: "rules:v1",
        scope: { type: "all_outstanding" },
        status: "completed_with_questions",
        userId,
      })
      .returning();
    if (!oldRun) throw new Error("Missing run");
    const revision = `sha256:${"a".repeat(64)}`;
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({ revision, runId: oldRun.id, state: "challenged", userId })
      .returning();
    if (!candidate) throw new Error("Missing candidate");
    const transactions = await database.db
      .insert(financeTransactions)
      .values(
        seeds.map((seed) => ({
          accountId: account.id,
          amount: 1_000,
          direction: "expense" as const,
          needsReview: true,
          pending: false,
          transactionDate: "2025-03-04",
          userId,
          ...seed,
        })),
      )
      .returning();
    const cases = await database.db
      .insert(financeReviewCases)
      .values(
        transactions.map((row) => ({
          evidence: {
            candidateId: candidate.id,
            candidateRevision: revision,
            maintenanceRunId: oldRun.id,
          },
          impactAmount: row.amount,
          reasonCode: "category_ambiguity" as const,
          transactionId: row.id,
          userId,
        })),
      )
      .returning();
    await database.db.transaction(async (tx) => {
      for (const row of cases) await issueMaintenanceReviewQuestion(tx, userId, row.id);
    });
    const open = async () =>
      (
        await database.db
          .select({ review: financeReviewCases, transaction: financeTransactions })
          .from(financeReviewCases)
          .innerJoin(
            financeTransactions,
            eq(financeTransactions.id, financeReviewCases.transactionId),
          )
          .where(and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.status, "open")))
      ).toSorted((a, b) => a.transaction.merchant.localeCompare(b.transaction.merchant));
    const service = createFinanceService({ db: database.db, now: () => now });
    const upkeep = async () => {
      const claimId = crypto.randomUUID();
      const runId = crypto.randomUUID();
      await database.db.insert(workspaceMaintenanceRuns).values({
        domain: "finances",
        id: runId,
        leaseClaimId: claimId,
        leaseExpiresAt: new Date(Date.now() + 60_000),
        rulebookVersion: "rules:v1",
        scope: { type: "all_outstanding" },
        status: "running",
        userId,
      });
      await service.reconcileExactTransfersForUser(
        userId,
        { type: "all_outstanding" },
        {
          maintenance: {
            idempotencyKey: "finances:rules:v1:reconcile",
            policy: "approved_rule",
            rulebookVersion: "rules:v1",
            runId,
          },
          maintenanceClaim: { claimId, runId },
          principal: {
            actorId: userId,
            actorType: "agent",
            scopes: new Set(["finances:read", "finances:write"]),
            userId,
          },
          requestId: `maintenance:${runId}:reconcile`,
        },
      );
      await database.db
        .update(workspaceMaintenanceRuns)
        .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
        .where(eq(workspaceMaintenanceRuns.id, runId));
    };
    return { cases, category, open, transactions, upkeep, userId };
  }

  it("clears a two-year backlog down to the limit, recent charges first", async () => {
    const sorted = {
      categoryDecidedAt: now,
      categorySource: "agent" as const,
      needsReview: false,
    };
    const f = await setup([
      ...Array.from({ length: 60 }, (_, index) => ({
        merchant: `Diner ${letters(index)}`,
        ...sorted,
      })),
      ...Array.from({ length: 40 }, () => ({ amount: 90_000, merchant: "Venmo" })),
      ...Array.from({ length: 40 }, (_, index) => ({
        amount: 50_000,
        merchant: `Old ${letters(index)}`,
      })),
      ...Array.from({ length: 10 }, (_, index) => ({
        merchant: `Recent ${letters(index)}`,
        transactionDate: "2026-12-20",
      })),
    ]);
    const answering = f.cases[60];
    const transfer = f.transactions[0];
    if (!answering || !transfer) throw new Error("Missing fixtures");
    await database.db
      .update(financeReviewCases)
      .set({ resolution: { clarification: "Rent share", type: "clarify" } })
      .where(eq(financeReviewCases.id, answering.id));
    await database.db.insert(financeReviewCases).values({
      reason: "possible_transfer",
      transactionId: transfer.id,
      userId: f.userId,
    });
    expect(
      (await readFinanceAttentionSnapshot(database.db, f.userId, now)).activeDecisionCount,
    ).toBe(150);

    await f.upkeep();

    const open = await f.open();
    const asked = open.filter((row) => row.review.humanAction.state === "open");
    // The limit, and the one the person had already started to answer.
    expect(asked).toHaveLength(upkeepQuestionLimit + 1);
    expect(asked.map((row) => row.review.id)).toContain(answering.id);
    expect(asked.filter((row) => row.transaction.merchant.startsWith("Recent"))).toHaveLength(10);
    expect(asked.filter((row) => row.transaction.merchant === "Venmo")).toHaveLength(2);
    // A question about a transfer is separate from what the transaction was.
    expect(open.filter((row) => row.transaction.merchant.startsWith("Diner"))).toMatchObject([
      { review: { reason: "possible_transfer" } },
    ]);
    expect(
      (await readFinanceAttentionSnapshot(database.db, f.userId, now)).activeDecisionCount,
    ).toBe(upkeepQuestionLimit + 1);

    const closed = await database.db
      .select({ review: financeReviewCases, needsReview: financeTransactions.needsReview })
      .from(financeReviewCases)
      .innerJoin(financeTransactions, eq(financeTransactions.id, financeReviewCases.transactionId))
      .where(
        and(eq(financeReviewCases.userId, f.userId), eq(financeReviewCases.status, "resolved")),
      );
    const because = (cause: string) =>
      closed.filter((row) => row.review.resolution?.cause === cause);
    expect(because("already_sorted")).toHaveLength(60);
    expect(because("over_question_limit")).toHaveLength(64);
    // Taking a question back does not call the transaction sorted.
    expect(because("over_question_limit").every((row) => row.needsReview)).toBe(true);
    const requests = await database.db
      .select()
      .from(financeReviewActionRequests)
      .where(eq(financeReviewActionRequests.userId, f.userId));
    expect(requests.filter((row) => row.state === "withdrawn")).toHaveLength(124);

    await f.upkeep();
    expect((await f.open()).map((row) => row.review.id)).toEqual(open.map((row) => row.review.id));
  }, 60_000);

  it("leaves questions alone while they are within the limit", async () => {
    const f = await setup(Array.from({ length: 25 }, () => ({ merchant: "Venmo" })));
    await f.upkeep();
    expect(await f.open()).toHaveLength(25);
  }, 60_000);

  it("closes the question when an agent sorts the transaction", async () => {
    const f = await setup([{ merchant: "Diner" }, { merchant: "Unsure" }]);
    const [grant] = await database.db
      .insert(accessTokens)
      .values({
        name: "Agent",
        scopes: ["finances:write", "finances:execute"],
        tokenHash: crypto.randomUUID(),
        userId: f.userId,
      })
      .returning();
    if (!grant) throw new Error("Missing grant");
    await database.db
      .insert(executionPolicySettings)
      .values({ reviewBypassEnabled: true, userId: f.userId });
    const context = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: grant.id,
        actorType: "agent",
        scopes: new Set(["finances:write", "finances:execute"]),
        userId: f.userId,
      },
      requestId: "sort",
    });
    await createFinanceLedgerService({ db: database.db, now: () => now }).classifyTransactions(
      f.transactions.map((row) => ({
        categoryId: f.category.id,
        confidence: row.merchant === "Diner" ? 0.9 : 0.6,
        meaning: "Restaurant",
        rationale: "Food merchant.",
        transactionId: row.id,
      })),
      "sort-diner",
      context,
    );
    // An unsure agent has not answered it.
    expect((await f.open()).map((row) => row.transaction.merchant)).toEqual(["Unsure"]);
  }, 30_000);
});
