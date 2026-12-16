import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeCategories,
  financeReviewBatchRuns,
  financeReviewCases,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { FinanceReviewBatchDecision } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import type { Principal } from "../types.js";
import { createFinanceReviewBatchService } from "./review-batch-service.js";

const stamp = new Date("2026-10-24T12:00:00.000Z");
const now = () => new Date("2026-10-24T12:01:00.000Z");

describe.sequential("Finance review batch qualification and preview boundaries", () => {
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

  async function fixture(elapsedNow?: () => number) {
    const userId = randomUUID();
    const accountId = randomUUID();
    const categoryId = randomUUID();
    const transactionId = randomUUID();
    const reviewId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Batch owner",
      email: `${userId}@example.com`,
      passwordHash: "unused",
    });
    await database.db.insert(financeAccounts).values({
      id: accountId,
      userId,
      institution: "Fixture",
      name: "Checking",
      provider: "manual",
      status: "manual",
    });
    await database.db.insert(financeCategories).values({
      id: categoryId,
      userId,
      name: "Food",
      slug: "food",
      group: "Living",
      isSystem: false,
    });
    await database.db.insert(financeTransactions).values({
      id: transactionId,
      userId,
      accountId,
      merchant: "Fixture grocery",
      amount: 1500,
      currencyCode: "USD",
      direction: "expense",
      transactionDate: "2026-10-24",
      needsReview: true,
      updatedAt: stamp,
    });
    await database.db.insert(financeReviewCases).values({
      id: reviewId,
      userId,
      transactionId,
      reason: "low_confidence",
      updatedAt: stamp,
    });
    const [transaction] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transactionId));
    if (!transaction) throw new Error("Missing transaction fixture");
    const base = {
      transactionId,
      expectedTransactionUpdatedAt: transaction.updatedAt.toISOString(),
      expectedTransactionRevision: transaction.contextualRevision.toString(),
      confidence: 1,
      rationale: "Owner reviewed the receipt.",
      evidence: "Receipt identifies grocery purchases for this transaction.",
      learnMerchant: "never" as const,
    };
    const categorization: FinanceReviewBatchDecision = {
      ...base,
      kind: "categorization",
      categoryId,
    };
    const deferral: FinanceReviewBatchDecision = {
      ...base,
      kind: "review",
      reviewId,
      expectedReviewUpdatedAt: stamp.toISOString(),
      expectedReviewRevision: "1",
      expectedActionRevision: "0",
      action: "defer",
    };
    const principal: Principal = {
      actorId: userId,
      actorType: "user",
      userId,
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const finance = createFinanceService({ db: database.db, now });
    const service = createFinanceReviewBatchService({
      db: database.db,
      now,
      finance,
      ...(elapsedNow ? { elapsedNow } : {}),
    });
    return {
      userId,
      transactionId,
      categorization,
      deferral,
      context: { principal, requestId: randomUUID() },
      service,
    };
  }

  it("qualifies the owner's own work as advisory without agent standing approval", async () => {
    const f = await fixture();
    const result = await f.service.qualify({ decisions: [f.categorization] }, f.context);
    expect(result).toMatchObject({ advisoryOnly: true, previewRequired: true });
    expect(result.items[0]).toMatchObject({ transactionId: f.transactionId });
    expect(result.items[0]?.state).not.toBe("authorization_denied");
    expect(result.items[0]?.reasons).toContain("approval_required");
    expect(result.items[0]?.reasons).not.toContain("execution_not_authorized");
    expect(result.items[0]?.sourceRefs.map((ref) => ref.transactionId)).toEqual([f.transactionId]);
  });
  it("stops qualification once its bounded read window has elapsed", async () => {
    let calls = 0;
    // The first reading sets the deadline; every later reading is past it.
    const f = await fixture(() => (calls++ === 0 ? 0 : 10_000));
    await expect(
      f.service.qualify({ decisions: [f.categorization] }, f.context),
    ).rejects.toMatchObject({ code: "service_unavailable" });
  });
  it("previews a review deferral that names no category", async () => {
    const f = await fixture();
    const run = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.deferral] },
      f.context,
    );
    expect(run.decisions).toHaveLength(1);
    expect(run.decisions[0]).toMatchObject({ kind: "review", action: "defer" });
    expect(run.decisions[0]).not.toHaveProperty("categoryId");
    expect(run).toMatchObject({ status: "previewed", pendingCount: 1 });
  });
  it("converges concurrent previews with one idempotency key on one saved manifest", async () => {
    const f = await fixture();
    const input = { idempotencyKey: randomUUID(), decisions: [f.categorization] };
    const [first, second] = await Promise.all([
      f.service.preview(input, f.context),
      f.service.preview(input, f.context),
    ]);
    expect(second.id).toBe(first.id);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(
      await database.db
        .select()
        .from(financeReviewBatchRuns)
        .where(eq(financeReviewBatchRuns.userId, f.userId)),
    ).toHaveLength(1);
  });
});
