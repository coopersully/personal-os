import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeCategories,
  financeChatMessages,
  financeClassificationDecisions,
  financeDecisionDeclines,
  financeMerchants,
  financeProviderItems,
  financeReviewActionRequests,
  financeReviewBatchApprovals,
  financeReviewBatchEffects,
  financeReviewBatchRuns,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
  migrateDatabase,
  nativePushEvents,
  users,
} from "@personal-os/database";
import {
  decideFinanceReviewActionTransition,
  type FinanceReviewBatchDecision,
  issueFinanceReviewAction,
  previewFinanceReviewBatchInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq, sql } from "drizzle-orm";
import type { PoolClient } from "pg";
import { createFinanceReimbursementService } from "../finance-reimbursement-service.js";
import { createFinanceService } from "../finance-service.js";
import type { Principal } from "../types.js";
import { readFinanceAttentionSnapshot } from "./attention-read.js";
import { createFinanceBatchApprovalService } from "./batch-approval-service.js";
import { captureFinanceBatchEffect } from "./batch-effect-state.js";
import { insertFinanceChatMessages } from "./chat-messages.js";
import { validateFinanceCompletionBatch } from "./completion-service.js";
import { createFinanceReviewBatchService } from "./review-batch-service.js";

const stamp = new Date("2026-10-24T12:00:00.000Z");
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Missing test fixture");
  return value;
}
const now = () => new Date("2026-10-24T12:01:00.000Z");
describe.sequential("durable Finance review batches", () => {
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

  async function fixture(count = 1, review = false) {
    const userId = randomUUID();
    const accountId = randomUUID();
    const categoryId = randomUUID();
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
      status: "connected",
    });
    await database.db.insert(financeCategories).values({
      id: categoryId,
      userId,
      name: "Food",
      slug: "food",
      group: "Living",
      isSystem: false,
    });
    const decisions: FinanceReviewBatchDecision[] = [];
    for (let index = 0; index < count; index++) {
      const transactionId = randomUUID();
      await database.db.insert(financeTransactions).values({
        id: transactionId,
        userId,
        accountId,
        merchant: "Fixture grocery",
        amount: 1500,
        direction: "expense",
        transactionDate: "2026-10-24",
        needsReview: true,
        updatedAt: stamp,
      });
      const base = {
        transactionId,
        expectedTransactionUpdatedAt: stamp.toISOString(),
        expectedTransactionRevision: "1",
        categoryId,
        confidence: 1,
        rationale: "Owner reviewed the receipt.",
        evidence: "Receipt identifies grocery purchases for this transaction.",
        learnMerchant: "never" as const,
      };
      if (review) {
        const reviewId = randomUUID();
        await database.db.insert(financeReviewCases).values({
          id: reviewId,
          userId,
          transactionId,
          reason: "low_confidence",
          updatedAt: stamp,
        });
        decisions.push({
          ...base,
          kind: "review",
          reviewId,
          expectedReviewUpdatedAt: stamp.toISOString(),
          expectedReviewRevision: "1",
          expectedActionRevision: "0",
          action: "recategorize",
        });
      } else decisions.push({ ...base, kind: "categorization" });
    }
    const principal: Principal = {
      actorId: userId,
      actorType: "user",
      userId,
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const context = { principal, requestId: randomUUID() };
    const finance = createFinanceService({ db: database.db, now });
    const service = createFinanceReviewBatchService({ db: database.db, now, finance });
    return {
      userId,
      decisions,
      context,
      service,
      finance,
      input: { idempotencyKey: randomUUID(), decisions },
    };
  }
  it("freezes server-owned transaction identity and amount with the reviewed manifest", async () => {
    const f = await fixture();
    const preview = await f.service.preview(f.input, f.context);
    expect(preview).toMatchObject({
      transactionSummaries: [
        {
          index: 0,
          merchant: "Fixture grocery",
          amountCents: 1500,
          currencyCode: null,
          date: "2026-10-24",
        },
      ],
    });
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Changed later", amount: 2500 })
      .where(eq(financeTransactions.id, required(f.decisions[0]).transactionId));
    expect(await f.service.get(preview.id, f.context)).toMatchObject({
      transactionSummaries: [{ merchant: "Fixture grocery", amountCents: 1500 }],
    });
  });
  async function agent(userId: string, execute = true) {
    const principal: Principal = {
      actorId: randomUUID(),
      actorType: "agent",
      userId,
      authorizationConnectionId: randomUUID(),
      scopes: new Set(
        execute
          ? ["finances:read", "finances:write", "finances:execute"]
          : ["finances:read", "finances:write"],
      ),
    };
    await database.db.insert(accessTokens).values({
      id: principal.actorId,
      userId,
      name: "Batch agent",
      authorizationConnectionId: principal.authorizationConnectionId,
      tokenHash: randomUUID(),
      scopes: [...principal.scopes],
    });
    await database.db
      .insert(executionPolicySettings)
      .values({ userId, reviewBypassEnabled: true })
      .onConflictDoNothing();
    return { principal, requestId: randomUUID() };
  }
  async function transaction(id: string) {
    return database.db.query.financeTransactions.findFirst({
      where: eq(financeTransactions.id, id),
    });
  }
  async function transferFixture(action: "confirm_transfer" | "recategorize" = "confirm_transfer") {
    const f = await fixture(2, true);
    const decision = required(f.decisions[0]);
    const following = required(f.decisions[1]);
    if (decision.kind !== "review" || following.kind !== "review") throw new Error("fixture");
    decision.action = action;
    decision.evidence = "Signed source records show opposite USD movements between owned accounts.";
    following.action = "defer";
    await database.db
      .update(financeReviewCases)
      .set({ reason: "possible_transfer" })
      .where(eq(financeReviewCases.id, decision.reviewId));
    await database.db
      .update(financeTransactions)
      .set({
        direction: "transfer",
        providerDirection: "expense",
        providerCategory: "TRANSFER_OUT",
        currencyCode: "USD",
        reconciliationStatus: "candidate",
      })
      .where(eq(financeTransactions.id, decision.transactionId));
    const counterpartAccountId = randomUUID();
    await database.db.insert(financeAccounts).values({
      id: counterpartAccountId,
      userId: f.userId,
      institution: "Fixture",
      name: "Savings",
      provider: "manual",
      status: "connected",
    });
    const [counterpart] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.userId,
        accountId: counterpartAccountId,
        merchant: "Internal movement",
        amount: 1500,
        direction: "transfer",
        providerDirection: "income",
        providerCategory: "TRANSFER_IN",
        currencyCode: "USD",
        transactionDate: "2026-10-24",
        updatedAt: stamp,
      })
      .returning();
    const current = required(await transaction(decision.transactionId));
    const review = required(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, decision.reviewId),
      }),
    );
    decision.expectedTransactionRevision = current.contextualRevision.toString();
    decision.expectedReviewRevision = review.contextualRevision.toString();
    return {
      ...f,
      decision,
      following,
      counterpart: required(counterpart),
      agentContext: await agent(f.userId),
    };
  }
  async function pairFixture(caseCount = 0) {
    const f = await transferFixture();
    await database.db.delete(financeReviewCases).where(eq(financeReviewCases.userId, f.userId));
    await database.db
      .update(financeAccounts)
      .set({
        status: "manual",
        currencyCode: "USD",
        syncState: "current",
        ownershipType: "individual",
        ownershipShareBps: 10000,
      })
      .where(eq(financeAccounts.userId, f.userId));
    for (const id of [f.decision.transactionId, f.counterpart.id].slice(0, caseCount)) {
      await database.db
        .insert(financeReviewCases)
        .values({ userId: f.userId, transactionId: id, reason: "possible_transfer" });
    }
    const left = required(await transaction(f.decision.transactionId));
    const right = required(await transaction(f.counterpart.id));
    const decision = {
      kind: "transfer_pair",
      transactionId: left.id,
      expectedTransactionUpdatedAt: left.updatedAt.toISOString(),
      expectedTransactionRevision: left.contextualRevision.toString(),
      counterpartTransactionId: right.id,
      expectedCounterpartUpdatedAt: right.updatedAt.toISOString(),
      expectedCounterpartRevision: right.contextualRevision.toString(),
      rationale: "The two signed source movements match between fully owned accounts.",
      evidence: "Exact USD pair and account ownership.",
      confidence: 1,
      learnMerchant: "never",
    };
    return { ...f, left, right, pairDecision: decision };
  }
  async function reimbursementPair() {
    const f = await pairFixture();
    await database.db
      .update(financeTransactions)
      .set({
        direction: "income",
        reconciliationStatus: "not_applicable",
        needsReview: false,
      })
      .where(eq(financeTransactions.id, f.right.id));
    const credit = required(await transaction(f.right.id));
    f.pairDecision.expectedCounterpartRevision = credit.contextualRevision.toString();
    f.pairDecision.expectedCounterpartUpdatedAt = credit.updatedAt.toISOString();
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 1500,
        categoryId: required(f.following.categoryId),
        rationale: "Shared lunch",
        transactionId: f.following.transactionId,
        treatment: "reimbursable",
        userId: f.userId,
      })
      .returning();
    const reimbursements = createFinanceReimbursementService({ db: database.db, now });
    const evidence = {
      sourceRefs: [
        {
          accountId: null,
          provider: "local" as const,
          remoteId: "receipt",
          revision: null,
          sourceType: "local" as const,
        },
      ],
      summary: "Shared lunch receipt",
    };
    const claim = await reimbursements.reconcile(
      {
        allocationId: required(allocation).id,
        dueDate: "2026-10-25",
        evidence,
        expectedAmount: 15,
        operation: "create",
        payer: "Alex",
        rationale: "Alex owes lunch",
      },
      f.context,
    );
    const match = () =>
      reimbursements.reconcile(
        {
          amount: 5,
          creditTransactionId: credit.id,
          evidence,
          expectedRevision: claim.revision,
          operation: "match_credit",
          rationale: "Alex sent a partial payment",
          reimbursementId: claim.id,
        },
        f.context,
      );
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    const confirm = () =>
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      );
    return { ...f, credit, match, confirm, reimbursements };
  }
  it("reserves a partially matched credit against maintenance and an already previewed transfer", async () => {
    const f = await reimbursementPair();
    await expect(f.match()).resolves.toMatchObject({ receivedAmount: 5 });
    const matched = required(await transaction(f.credit.id));
    await expect(
      f.finance.reconcileExactTransfersForUser(f.userId, { type: "all_outstanding" }),
    ).resolves.toEqual({ paired: 0, transfers: 0 });
    expect(await transaction(f.credit.id)).toEqual(matched);
    expect(
      await database.db.query.financeReviewCases.findMany({
        where: eq(financeReviewCases.userId, f.userId),
      }),
    ).toEqual([]);
    await expect(f.confirm()).resolves.toMatchObject({
      outcomes: [{ status: "failed", recovery: "new_preview", error: { code: "conflict" } }],
    });
    await f.finance.reconcileTransfers(f.userId);
    expect(await transaction(f.credit.id)).toEqual(matched);
    expect(await transaction(f.left.id)).toMatchObject({ transferGroupId: null });
    expect(await f.reimbursements.list(f.userId)).toMatchObject({
      reimbursements: [{ receivedAmount: 5 }],
    });
  });
  it("rejects a receipt after the owner confirmed the same credit as a transfer", async () => {
    const f = await reimbursementPair();
    await expect(f.confirm()).resolves.toMatchObject({
      status: "completed",
      outcomes: [{ status: "applied" }],
    });
    await expect(f.match()).rejects.toMatchObject({ code: "invalid_request" });
    expect(await f.reimbursements.list(f.userId)).toMatchObject({
      reimbursements: [{ receivedAmount: 0 }],
    });
  });
  it("checks both sides outside the maintenance window and preserves separate questions", async () => {
    const f = await pairFixture();
    const [other] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: f.right.accountId,
        amount: f.right.amount,
        direction: "income",
        currencyCode: "USD",
        merchant: "Second plausible receipt",
        providerCategory: "TRANSFER_IN",
        providerDirection: "income",
        transactionDate: "2026-10-25",
        userId: f.userId,
      })
      .returning();
    const window = { type: "window" as const, start: "2026-10-24", end: "2026-10-24" };
    await f.finance.reconcileExactTransfersForUser(f.userId, window);
    const reviews = () =>
      database.db.query.financeReviewCases.findMany({
        where: eq(financeReviewCases.userId, f.userId),
      });
    expect(await reviews()).toEqual([]);
    expect(await transaction(required(other).id)).toEqual(other);
    await database.db
      .delete(financeTransactions)
      .where(eq(financeTransactions.id, required(other).id));
    await database.db.insert(financeReviewCases).values({
      userId: f.userId,
      transactionId: f.left.id,
      reason: "possible_duplicate",
      status: "deferred",
    });
    await f.finance.reconcileExactTransfersForUser(f.userId, window);
    expect(await reviews()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: f.left.id,
          reason: "possible_duplicate",
          status: "deferred",
        }),
        expect.objectContaining({
          transactionId: f.left.id,
          reason: "possible_transfer",
          status: "open",
        }),
        expect.objectContaining({
          transactionId: f.right.id,
          reason: "possible_transfer",
          status: "open",
        }),
      ]),
    );
  });
  it("lets an agent confirm its own transfer pair only under the owner's standing consent", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.agentContext,
    );
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, f.userId));
    await expect(
      f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true })
      .where(eq(executionPolicySettings.userId, f.userId));
    const qualified = await f.service.qualify({ decisions: [f.pairDecision] }, f.agentContext);
    expect(qualified.items[0]?.reasons).not.toContain("approval_required");
    expect(
      await f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.agentContext),
    ).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
    const left = await transaction(f.left.id);
    expect(left).toMatchObject({ needsReview: false, reconciliationStatus: "confirmed" });
    expect(left?.transferGroupId).toBeTruthy();
    expect((await transaction(f.right.id))?.transferGroupId).toBe(left?.transferGroupId);
    // The agent applied this pair under its own authority, so it can reverse it exactly.
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.agentContext,
    );
    expect(
      await f.service.executeUndo(
        correction.id,
        { fingerprint: correction.fingerprint },
        f.agentContext,
      ),
    ).toMatchObject({ status: "completed" });
    expect(await transaction(f.left.id)).toMatchObject({
      needsReview: true,
      transferGroupId: null,
    });
  });
  it("never lets an agent confirm another actor's transfer preview", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await expect(
      f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
  });
  it("rejects direct owner execution without an explicit transfer attestation", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await expect(
      f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.context),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
  });
  it("reviews a three-calendar-day transfer across the fall clock change and rejects a fourth day", async () => {
    const f = await pairFixture();
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, f.userId));
    const change = async (id: string, transactionDate: string) =>
      required(
        (
          await database.db
            .update(financeTransactions)
            .set({ transactionDate })
            .where(eq(financeTransactions.id, id))
            .returning()
        )[0],
      );
    const left = await change(f.left.id, "2026-10-31T04:30:00Z");
    const preview = async (stamp: string) => {
      const right = await change(f.right.id, stamp);
      return f.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [
            {
              ...f.pairDecision,
              expectedTransactionRevision: left.contextualRevision.toString(),
              expectedTransactionUpdatedAt: left.updatedAt.toISOString(),
              expectedCounterpartRevision: right.contextualRevision.toString(),
              expectedCounterpartUpdatedAt: right.updatedAt.toISOString(),
            },
          ],
        },
        f.context,
      );
    };
    // 96 hours apart, but the actual posting days are October 31 and November 3.
    expect(await preview("2026-11-04T04:30:00Z")).toMatchObject({ pendingCount: 1 });
    await expect(preview("2026-11-04T05:00:00Z")).rejects.toThrow(/unique/);
  });
  it("accepts sign-consistent detailed provider transfer categories as candidates", async () => {
    const f = await pairFixture();
    await database.db
      .update(financeTransactions)
      .set({ providerCategoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" })
      .where(eq(financeTransactions.id, f.left.id));
    const left = required(await transaction(f.left.id));
    const preview = await f.service.preview(
      {
        idempotencyKey: randomUUID(),
        decisions: [
          {
            ...f.pairDecision,
            expectedTransactionRevision: left.contextualRevision.toString(),
            expectedTransactionUpdatedAt: left.updatedAt.toISOString(),
          },
        ],
      },
      f.context,
    );
    expect(preview.pendingCount).toBe(1);
  });
  async function vaultPairFixture(sharedConnection = true) {
    const f = await pairFixture();
    const connect = async (itemId: string) =>
      required(
        (
          await database.db
            .insert(financeProviderItems)
            .values({
              userId: f.userId,
              provider: "plaid",
              providerItemId: itemId,
              encryptedCredentials: {
                ciphertext: "unused",
                iv: "unused",
                tag: "unused",
                version: 1,
              },
              syncState: "current",
              lastSyncedAt: stamp,
            })
            .returning()
        )[0],
      );
    const bank = await connect(`vault-bank-${randomUUID()}`);
    const other = sharedConnection ? bank : await connect(`vault-other-${randomUUID()}`);
    for (const [accountId, item] of [
      [f.left.accountId, bank],
      [f.right.accountId, other],
    ] as const)
      await database.db
        .update(financeAccounts)
        .set({
          provider: "plaid",
          status: "connected",
          providerItemRecordId: item.id,
          providerItemId: item.providerItemId,
          providerAccountId: `account-${accountId}`,
          syncState: "current",
          lastSyncedAt: stamp,
        })
        .where(eq(financeAccounts.id, accountId));
    // The legacy heuristic confirmed the savings-side leg alone; its provider category
    // describes the vault's purpose, not the movement.
    const [left] = await database.db
      .update(financeTransactions)
      .set({
        merchant: "To Tithes Vault",
        providerCategory: "GOVERNMENT_AND_NON_PROFIT",
        reconciliationStatus: "confirmed",
        needsReview: false,
      })
      .where(eq(financeTransactions.id, f.left.id))
      .returning();
    const [right] = await database.db
      .update(financeTransactions)
      .set({ merchant: "From Savings Balance", needsReview: true })
      .where(eq(financeTransactions.id, f.right.id))
      .returning();
    const vaultLeft = required(left);
    const vaultRight = required(right);
    return {
      ...f,
      vaultLeft,
      vaultRight,
      vaultDecision: {
        ...f.pairDecision,
        expectedTransactionRevision: vaultLeft.contextualRevision.toString(),
        expectedTransactionUpdatedAt: vaultLeft.updatedAt.toISOString(),
        expectedCounterpartRevision: vaultRight.contextualRevision.toString(),
        expectedCounterpartUpdatedAt: vaultRight.updatedAt.toISOString(),
      },
    };
  }
  it("pairs a bank vault movement with a legacy one-sided confirmation inside one connection", async () => {
    const f = await vaultPairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.vaultDecision] },
      f.context,
    );
    expect(preview.pendingCount).toBe(1);
    await expect(
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).resolves.toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
    const left = required(await transaction(f.left.id));
    const right = required(await transaction(f.right.id));
    expect(left.transferGroupId).not.toBeNull();
    expect(right).toMatchObject({
      transferGroupId: left.transferGroupId,
      reconciliationStatus: "confirmed",
      needsReview: false,
    });
  });
  it("does not treat vault wording as transfer evidence across separate connections", async () => {
    const f = await vaultPairFixture(false);
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.vaultDecision] }, f.context),
    ).rejects.toThrow(/unique/);
  });
  it("releases a vault pair after an exact undo so the owner can pair it again", async () => {
    const f = await vaultPairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.vaultDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.context,
    );
    await expect(
      f.service.executeUndo(
        correction.id,
        { fingerprint: correction.fingerprint, limit: 10 },
        f.context,
      ),
    ).resolves.toMatchObject({ status: "completed" });
    const left = required(await transaction(f.left.id));
    const right = required(await transaction(f.right.id));
    expect(left).toMatchObject({ reconciliationStatus: "confirmed", transferGroupId: null });
    const again = await f.service.preview(
      {
        idempotencyKey: randomUUID(),
        decisions: [
          {
            ...f.vaultDecision,
            expectedTransactionRevision: left.contextualRevision.toString(),
            expectedTransactionUpdatedAt: left.updatedAt.toISOString(),
            expectedCounterpartRevision: right.contextualRevision.toString(),
            expectedCounterpartUpdatedAt: right.updatedAt.toISOString(),
          },
        ],
      },
      f.context,
    );
    expect(again.pendingCount).toBe(1);
  });
  it("does not trust vault wording that disagrees with the signed direction", async () => {
    const f = await vaultPairFixture();
    const [left] = await database.db
      .update(financeTransactions)
      .set({ merchant: "From Tithes Vault" })
      .where(eq(financeTransactions.id, f.left.id))
      .returning();
    const moved = required(left);
    await expect(
      f.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [
            {
              ...f.vaultDecision,
              expectedTransactionRevision: moved.contextualRevision.toString(),
              expectedTransactionUpdatedAt: moved.updatedAt.toISOString(),
            },
          ],
        },
        f.context,
      ),
    ).rejects.toThrow(/unique/);
  });
  it("keeps a confirmed leg named as another receipt's current counterpart out of a new pair", async () => {
    const f = await vaultPairFixture();
    await database.db.insert(auditEvents).values({
      userId: f.userId,
      actorType: "user",
      actorId: f.userId,
      requestId: randomUUID(),
      action: "finance.transfer_confirmed",
      entityType: "finance_transaction",
      entityId: randomUUID(),
      before: {},
      after: {
        confirmedTransferPair: {
          transactionRevision: "1",
          counterpartTransactionId: f.left.id,
          counterpartRevision: f.vaultLeft.contextualRevision.toString(),
        },
      },
    });
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.vaultDecision] }, f.context),
    ).rejects.toThrow(/unique/);
  });
  it("keeps a confirmed leg bound by its receipt out of another pair", async () => {
    const f = await vaultPairFixture();
    await database.db.insert(auditEvents).values({
      userId: f.userId,
      actorType: "user",
      actorId: f.userId,
      requestId: randomUUID(),
      action: "finance.transfer_confirmed",
      entityType: "finance_transaction",
      entityId: f.left.id,
      before: {},
      after: {},
    });
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.vaultDecision] }, f.context),
    ).rejects.toThrow(/unique/);
  });
  async function duplicatePairFixture(outs: number, ins: number, sharedConnection = true) {
    const f = await vaultPairFixture(sharedConnection);
    await database.db
      .update(financeTransactions)
      .set({ merchant: "To Fuck It Fund Vault", reconciliationStatus: "candidate" })
      .where(eq(financeTransactions.id, f.left.id));
    const copy = async (row: typeof f.left, overrides: Partial<typeof f.left> = {}) => {
      const {
        id: _id,
        contextualRevision: _revision,
        ...rest
      } = required(await transaction(row.id));
      return required(
        (
          await database.db
            .insert(financeTransactions)
            .values({ ...rest, ...overrides })
            .returning()
        )[0],
      );
    };
    const outLegs = [required(await transaction(f.left.id))];
    const inLegs = [required(await transaction(f.right.id))];
    while (outLegs.length < outs) outLegs.push(await copy(f.left));
    while (inLegs.length < ins) inLegs.push(await copy(f.right));
    const pair = async (
      out: typeof f.left,
      income: typeof f.left,
    ): Promise<FinanceReviewBatchDecision> => {
      const left = required(await transaction(out.id));
      const right = required(await transaction(income.id));
      return {
        ...f.vaultDecision,
        transactionId: left.id,
        expectedTransactionUpdatedAt: left.updatedAt.toISOString(),
        expectedTransactionRevision: left.contextualRevision.toString(),
        counterpartTransactionId: right.id,
        expectedCounterpartUpdatedAt: right.updatedAt.toISOString(),
        expectedCounterpartRevision: right.contextualRevision.toString(),
      } as FinanceReviewBatchDecision;
    };
    return { ...f, outLegs, inLegs, copy, pair };
  }
  it("pairs interchangeable same-day duplicate legs one to one in one batch", async () => {
    const f = await duplicatePairFixture(2, 2);
    const [out1, out2] = f.outLegs.map(required);
    const [in1, in2] = f.inLegs.map(required);
    const preview = await f.service.preview(
      {
        idempotencyKey: randomUUID(),
        decisions: [
          await f.pair(required(out1), required(in1)),
          await f.pair(required(out2), required(in2)),
        ],
      },
      f.context,
    );
    expect(preview.pendingCount).toBe(2);
    await expect(
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).resolves.toMatchObject({
      status: "completed",
      outcomes: [{ status: "applied" }, { status: "applied" }],
    });
    const rows = await Promise.all(
      [out1, in1, out2, in2].map(async (row) => required(await transaction(required(row).id))),
    );
    const groups = rows.map((row) => row.transferGroupId);
    expect(groups.every(Boolean)).toBe(true);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[2]).toBe(groups[3]);
    expect(groups[0]).not.toBe(groups[2]);
  });
  it("pairs two of three duplicate outs and rejects the surplus leg", async () => {
    const f = await duplicatePairFixture(3, 2);
    const [out1, out2, out3] = f.outLegs.map(required);
    const [in1, in2] = f.inLegs.map(required);
    const preview = await f.service.preview(
      {
        idempotencyKey: randomUUID(),
        decisions: [
          await f.pair(required(out2), required(in1)),
          await f.pair(required(out3), required(in2)),
        ],
      },
      f.context,
    );
    await expect(
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).resolves.toMatchObject({
      status: "completed",
      outcomes: [{ status: "applied" }, { status: "applied" }],
    });
    for (const income of [in1, in2])
      await expect(
        f.service.preview(
          {
            idempotencyKey: randomUUID(),
            decisions: [await f.pair(required(out1), required(income))],
          },
          f.context,
        ),
      ).rejects.toThrow(/unique/);
    expect(await transaction(required(out1).id)).toMatchObject({ transferGroupId: null });
  });
  it("keeps rejecting cross-day pairs and duplicate counterparts that differ by account", async () => {
    const dated = await duplicatePairFixture(2, 1);
    const later = await dated.copy(required(dated.inLegs[0]), { transactionDate: "2026-10-25" });
    await expect(
      dated.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [await dated.pair(required(dated.outLegs[0]), later)],
        },
        dated.context,
      ),
    ).rejects.toThrow(/unique/);
    // The same-day legs remain the bank's own pairing; the later leg waits for its own.
    await expect(
      dated.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [await dated.pair(required(dated.outLegs[0]), required(dated.inLegs[0]))],
        },
        dated.context,
      ),
    ).resolves.toMatchObject({ pendingCount: 1 });
    const moved = await duplicatePairFixture(2, 1);
    const income = required(moved.inLegs[0]);
    const savings = required(
      await database.db.query.financeAccounts.findFirst({
        where: eq(financeAccounts.id, income.accountId),
      }),
    );
    const { id: _id, providerAccountId: _remote, contextualRevision: _rev, ...account } = savings;
    const [vault] = await database.db
      .insert(financeAccounts)
      .values({ ...account, name: "Vault", providerAccountId: `account-${randomUUID()}` })
      .returning();
    await moved.copy(income, { accountId: required(vault).id });
    await expect(
      moved.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [await moved.pair(required(moved.outLegs[0]), income)],
        },
        moved.context,
      ),
    ).rejects.toThrow(/unique/);
  });
  async function categorized(
    f: Awaited<ReturnType<typeof duplicatePairFixture>>,
    row: { id: string },
    values: Partial<typeof f.left>,
  ) {
    await database.db
      .update(financeTransactions)
      .set(values)
      .where(eq(financeTransactions.id, row.id));
    return required(await transaction(row.id));
  }
  async function roundUpFixture(outDetail: string, inDetail: string, sharedConnection = true) {
    const f = await duplicatePairFixture(1, 1, sharedConnection);
    // A round-up names the purchase on the checking leg; neither leg names a transfer
    // account, and neither detail is an account transfer.
    const out = await categorized(f, required(f.outLegs[0]), {
      merchant: "Shake Shack",
      providerCategory: "TRANSFER_OUT",
      providerCategoryDetailed: outDetail,
    });
    const income = await categorized(f, required(f.inLegs[0]), {
      merchant: "Round Up",
      providerCategory: "TRANSFER_IN",
      providerCategoryDetailed: inDetail,
    });
    return { ...f, out, income };
  }
  it("pairs a round-up whose savings or other-transfer details share one connection", async () => {
    for (const inDetail of ["TRANSFER_IN_OTHER_TRANSFER_IN", "TRANSFER_IN_SAVINGS"]) {
      const f = await roundUpFixture("TRANSFER_OUT_SAVINGS", inDetail);
      const preview = await f.service.preview(
        { idempotencyKey: randomUUID(), decisions: [await f.pair(f.out, f.income)] },
        f.context,
      );
      await expect(
        f.service.execute(
          preview.id,
          { fingerprint: preview.fingerprint, confirmTransferPairs: true },
          f.context,
        ),
      ).resolves.toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
      const left = required(await transaction(f.out.id));
      expect(left.transferGroupId).not.toBeNull();
      expect(await transaction(f.income.id)).toMatchObject({
        transferGroupId: left.transferGroupId,
      });
    }
    const other = await roundUpFixture(
      "TRANSFER_OUT_OTHER_TRANSFER_OUT",
      "TRANSFER_IN_ACCOUNT_TRANSFER",
    );
    await expect(
      other.service.preview(
        { idempotencyKey: randomUUID(), decisions: [await other.pair(other.out, other.income)] },
        other.context,
      ),
    ).resolves.toMatchObject({ pendingCount: 1 });
  });
  it("does not trust savings or other-transfer details across separate connections", async () => {
    const f = await roundUpFixture("TRANSFER_OUT_SAVINGS", "TRANSFER_IN_OTHER_TRANSFER_IN", false);
    await expect(
      f.service.preview(
        { idempotencyKey: randomUUID(), decisions: [await f.pair(f.out, f.income)] },
        f.context,
      ),
    ).rejects.toThrow(/unique/);
  });
  it("does not treat app, deposit, wire, withdrawal or investment details as transfer hints", async () => {
    for (const [outDetail, inDetail] of [
      ["TRANSFER_OUT_SAVINGS", "TRANSFER_IN_FROM_APPS"],
      ["TRANSFER_OUT_SAVINGS", "TRANSFER_IN_DEPOSIT"],
      ["TRANSFER_OUT_SAVINGS", "TRANSFER_IN_WIRE"],
      ["TRANSFER_OUT_WITHDRAWAL", "TRANSFER_IN_SAVINGS"],
      ["TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "TRANSFER_IN_SAVINGS"],
    ] as const) {
      const f = await roundUpFixture(outDetail, inDetail);
      await expect(
        f.service.preview(
          { idempotencyKey: randomUUID(), decisions: [await f.pair(f.out, f.income)] },
          f.context,
        ),
      ).rejects.toThrow(/unique/);
    }
  });
  it("pairs repeated equal moves on consecutive days with their same-day partners only", async () => {
    const f = await duplicatePairFixture(1, 1);
    const days = ["2026-10-22", "2026-10-23", "2026-10-24"] as const;
    const firstOut = await categorized(f, required(f.outLegs[0]), {
      merchant: "To Account - 0902",
      providerCategory: "TRANSFER_OUT",
      providerCategoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
      transactionDate: days[0],
    });
    const firstIn = await categorized(f, required(f.inLegs[0]), {
      merchant: "From Account - 3206",
      providerCategory: "TRANSFER_IN",
      providerCategoryDetailed: null,
      transactionDate: days[0],
    });
    const outs = [firstOut];
    const ins = [firstIn];
    for (const day of days.slice(1)) {
      outs.push(await f.copy(firstOut, { transactionDate: day }));
      ins.push(await f.copy(firstIn, { transactionDate: day }));
    }
    // Every leg sees all three opposite legs inside the 3-day window.
    for (const [out, income] of [
      [outs[0], ins[1]],
      [outs[1], ins[2]],
      [outs[2], ins[0]],
    ] as const)
      await expect(
        f.service.preview(
          {
            idempotencyKey: randomUUID(),
            decisions: [await f.pair(required(out), required(income))],
          },
          f.context,
        ),
      ).rejects.toThrow(/unique/);
    const preview = await f.service.preview(
      {
        idempotencyKey: randomUUID(),
        decisions: await Promise.all(
          days.map((_day, index) => f.pair(required(outs[index]), required(ins[index]))),
        ),
      },
      f.context,
    );
    expect(preview.pendingCount).toBe(3);
    await expect(
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).resolves.toMatchObject({
      status: "completed",
      outcomes: [{ status: "applied" }, { status: "applied" }, { status: "applied" }],
    });
    const groups = await Promise.all(
      [...outs, ...ins].map(async (row) => required(await transaction(row.id)).transferGroupId),
    );
    expect(groups.every(Boolean)).toBe(true);
    expect(groups.slice(0, 3)).toEqual(groups.slice(3));
    expect(new Set(groups).size).toBe(3);
  });
  it("does not apply the same-day rule to a pair across separate connections", async () => {
    const f = await duplicatePairFixture(1, 1, false);
    const out = required(f.outLegs[0]);
    const income = await categorized(f, required(f.inLegs[0]), {
      merchant: "From Account - 3206",
    });
    await categorized(f, out, {
      merchant: "To Account - 0902",
      providerCategory: "TRANSFER_OUT",
      providerCategoryDetailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
    });
    await f.copy(income, { transactionDate: "2026-10-25" });
    await expect(
      f.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [await f.pair(required(await transaction(out.id)), income)],
        },
        f.context,
      ),
    ).rejects.toThrow(/unique/);
  });
  it("does not execute a legacy approval without the saved pair attestation", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.approveForContinuation(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const events = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, f.userId),
          eq(auditEvents.action, "finance_review_batch.approved"),
        ),
      );
    for (const event of events) {
      const { confirmedTransferPairIndexes: _old, ...legacy } = event.after ?? {};
      await database.db
        .update(auditEvents)
        .set({ after: legacy })
        .where(eq(auditEvents.id, event.id));
    }
    await f.service.processApproved();
    expect(await transaction(f.left.id)).toMatchObject({
      needsReview: true,
      transferGroupId: null,
    });
    expect(await f.service.getContinuation(preview.id, f.context)).toMatchObject({
      state: "blocked",
    });
  });
  it("rejects a legacy pair preview missing frozen counterpart details on both execution paths", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    const stored = required(
      await database.db.query.financeReviewBatchRuns.findFirst({
        where: eq(financeReviewBatchRuns.id, preview.id),
      }),
    );
    const manifest = stored.manifest.map((raw) => {
      const item = raw as { transferCounterpart?: { summary?: unknown } };
      const copy = structuredClone(item);
      if (copy.transferCounterpart) delete copy.transferCounterpart.summary;
      return copy;
    });
    await database.db
      .update(financeReviewBatchRuns)
      .set({ manifest })
      .where(eq(financeReviewBatchRuns.id, preview.id));
    await expect(
      f.service.approveForContinuation(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("requires explicit owner confirmation of the transfer pairs in an approved batch", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.agentContext,
    );
    await expect(
      f.service.approveForContinuation(preview.id, { fingerprint: preview.fingerprint }, f.context),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await f.service.approveForContinuation(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    await f.service.processApproved();
    const left = required(await transaction(f.left.id));
    const right = required(await transaction(f.right.id));
    expect(left.transferGroupId).toBeTruthy();
    expect(right.transferGroupId).toBe(left.transferGroupId);
    expect(left.direction).toBe("transfer");
  });
  it.each([0, 1, 2])(
    "resolves an exact transfer pair with %i existing cases without inventing reviews",
    async (caseCount) => {
      const f = await pairFixture(caseCount);
      const { left, right, pairDecision: decision } = f;
      const preview = await f.service.preview(
        { idempotencyKey: randomUUID(), decisions: [decision] },
        f.context,
      );
      const result = await f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.context,
      );
      expect(result).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
      expect(await transaction(left.id)).toMatchObject({
        needsReview: false,
        direction: "transfer",
        reconciliationStatus: "confirmed",
      });
      expect(await transaction(right.id)).toMatchObject({
        needsReview: false,
        direction: "transfer",
        reconciliationStatus: "confirmed",
      });
      const cases = await database.db.query.financeReviewCases.findMany({
        where: eq(financeReviewCases.userId, f.userId),
      });
      expect(cases).toHaveLength(caseCount);
      expect(cases.every((row) => row.status === "resolved")).toBe(true);
      expect(
        await f.service.execute(
          preview.id,
          { fingerprint: preview.fingerprint, confirmTransferPairs: true },
          f.context,
        ),
      ).toEqual(result);
    },
  );
  it("keeps unrelated review reasons open when the transfer pair is resolved", async () => {
    const f = await pairFixture(2);
    const [unrelated] = await database.db
      .insert(financeReviewCases)
      .values({ userId: f.userId, transactionId: f.left.id, reason: "possible_reimbursement" })
      .returning();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
    expect(await transaction(f.right.id)).toMatchObject({ needsReview: false });
    expect(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, required(unrelated).id),
      }),
    ).toMatchObject({ status: "open" });
  });
  it.each([
    "pending",
    "currency",
    "fees",
    "sign mismatch",
    "unknown destination",
    "source stale",
    "ambiguous",
  ])("rejects a transfer pair with %s evidence", async (scenario) => {
    const f = await pairFixture();
    if (scenario === "pending")
      await database.db
        .update(financeTransactions)
        .set({ pending: true })
        .where(eq(financeTransactions.id, f.right.id));
    if (scenario === "currency")
      await database.db
        .update(financeTransactions)
        .set({ currencyCode: "EUR" })
        .where(eq(financeTransactions.id, f.right.id));
    if (scenario === "sign mismatch")
      await database.db
        .update(financeTransactions)
        .set({ providerCategory: "TRANSFER_OUT" })
        .where(eq(financeTransactions.id, f.right.id));
    if (scenario === "fees")
      await database.db
        .update(financeTransactions)
        .set({ amount: 1499 })
        .where(eq(financeTransactions.id, f.right.id));
    if (scenario === "unknown destination")
      await database.db
        .update(financeAccounts)
        .set({ ownershipType: "unknown", ownershipShareBps: null })
        .where(eq(financeAccounts.id, f.right.accountId));
    if (scenario === "source stale")
      await database.db
        .update(financeAccounts)
        .set({ status: "needs_reauth" })
        .where(eq(financeAccounts.id, f.right.accountId));
    if (scenario === "ambiguous")
      await database.db.insert(financeTransactions).values({
        userId: f.userId,
        accountId: f.right.accountId,
        merchant: "Other equal movement",
        amount: f.right.amount,
        direction: "transfer",
        providerDirection: "income",
        providerCategory: "TRANSFER_IN",
        currencyCode: "USD",
        transactionDate: f.right.transactionDate,
      });
    const right = required(await transaction(f.right.id));
    const decision = {
      ...f.pairDecision,
      expectedCounterpartRevision: right.contextualRevision.toString(),
      expectedCounterpartUpdatedAt: right.updatedAt.toISOString(),
    };
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [decision] }, f.agentContext),
    ).rejects.toBeInstanceOf(Error);
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
  });
  it("refuses a changed case or source between pair preview and execution", async () => {
    const f = await pairFixture(1);
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.agentContext,
    );
    await database.db
      .update(financeReviewCases)
      .set({ reason: "possible_reimbursement" })
      .where(eq(financeReviewCases.userId, f.userId));
    expect(
      await f.service.execute(
        preview.id,
        { fingerprint: preview.fingerprint, confirmTransferPairs: true },
        f.agentContext,
      ),
    ).toMatchObject({
      status: "completed_with_exceptions",
      outcomes: [{ status: "failed", recovery: "new_preview" }],
    });
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
    expect(await transaction(f.right.id)).toMatchObject({ needsReview: true });
  });
  it("undoes a pair as a new audited correction and replays the receipt without repeating effects", async () => {
    const f = await pairFixture(2);
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const applied = required(await transaction(f.left.id));
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.context,
    );
    expect(correction.effects).toEqual([
      expect.objectContaining({
        index: 0,
        transactions: expect.arrayContaining([
          expect.objectContaining({
            id: f.left.id,
            merchant: f.left.merchant,
            amountCents: f.left.amount,
            before: expect.objectContaining({ category: f.left.category, needsReview: true }),
            after: expect.objectContaining({ direction: "transfer", needsReview: false }),
          }),
          expect.objectContaining({ id: f.right.id, merchant: f.right.merchant }),
        ]),
        reopenedReviews: expect.arrayContaining([
          expect.objectContaining({ reason: "possible_transfer" }),
        ]),
      }),
    ]);
    const result = await f.service.executeUndo(
      correction.id,
      { fingerprint: correction.fingerprint, limit: 10 },
      f.context,
    );
    expect(result).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
    const restored = required(await transaction(f.left.id));
    expect(restored).toMatchObject({
      categoryId: f.left.categoryId,
      transferGroupId: null,
      needsReview: true,
      reconciliationStatus: f.left.reconciliationStatus,
    });
    expect(restored.contextualRevision > applied.contextualRevision).toBe(true);
    const classificationEvidence = await database.db.query.financeClassificationDecisions.findMany({
      where: eq(financeClassificationDecisions.userId, f.userId),
    });
    expect(classificationEvidence).toHaveLength(2);
    expect(
      classificationEvidence.every((row) => "retractedAt" in row && row.retractedAt !== null),
    ).toBe(true);
    expect(await transaction(f.right.id)).toMatchObject({
      categoryId: f.right.categoryId,
      needsReview: true,
    });
    expect(
      (
        await database.db.query.financeReviewCases.findMany({
          where: eq(financeReviewCases.userId, f.userId),
        })
      ).every((row) => row.status === "open"),
    ).toBe(true);
    expect(
      await f.service.executeUndo(
        correction.id,
        { fingerprint: correction.fingerprint, limit: 10 },
        f.context,
      ),
    ).toEqual(result);
  });
  it("returns an uncategorized purchase to spending when its batch category is undone", async () => {
    const f = await fixture();
    const id = required(f.decisions[0]).transactionId;
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "USD", ownershipType: "individual", ownershipShareBps: 10000 })
      .where(eq(financeAccounts.userId, f.userId));
    const spending = async () =>
      (await f.finance.listOverview(f.userId, "2026-10")).spendingThisMonth;
    expect(await spending()).toBe(15);
    const preview = await f.service.preview(f.input, f.context);
    await f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.context);
    expect(await transaction(id)).toMatchObject({ category: "Food" });
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.context,
    );
    expect(
      await f.service.executeUndo(
        correction.id,
        { fingerprint: correction.fingerprint },
        f.context,
      ),
    ).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });

    expect(await transaction(id)).toMatchObject({ category: null, categoryId: null });
    // An invalidated leftover would read as a split awaiting review and count as nothing.
    expect(
      await database.db.query.financeTransactionAllocations.findMany({
        where: eq(financeTransactionAllocations.transactionId, id),
      }),
    ).toEqual([]);
    expect(await spending()).toBe(15);
  });
  it("refuses undo after a later edit instead of overwriting that edit", async () => {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.context,
    );
    await database.db
      .update(financeTransactions)
      .set({ notes: "Later owner edit" })
      .where(eq(financeTransactions.id, f.left.id));
    const result = await f.service.executeUndo(
      correction.id,
      { fingerprint: correction.fingerprint, limit: 10 },
      f.context,
    );
    expect(result).toMatchObject({
      status: "completed_with_exceptions",
      outcomes: [{ status: "failed", recovery: "new_preview" }],
    });
    expect(await transaction(f.left.id)).toMatchObject({
      notes: "Later owner edit",
      reconciliationStatus: "confirmed",
    });
  });
  it("guards correction authority and serializes duplicate correction execution", async () => {
    const f = await pairFixture();
    const other = await fixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.agentContext,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const input = { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() };
    const correction = await f.service.previewUndo(input, f.agentContext);
    expect(await f.service.previewUndo(input, f.agentContext)).toEqual(correction);
    // The owner confirmed this pair, so the preparing agent cannot reverse it alone.
    await expect(
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await transaction(f.left.id)).toMatchObject({ reconciliationStatus: "confirmed" });
    await expect(f.service.getUndo(correction.id, other.context)).rejects.toMatchObject({
      code: "not_found",
    });
    const alternateAgent = await agent(f.userId);
    await expect(f.service.getUndo(correction.id, alternateAgent)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      f.service.executeUndo(
        correction.id,
        { fingerprint: `sha256:${"0".repeat(64)}` },
        f.agentContext,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, f.agentContext.principal.actorId));
    await expect(
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    const [a, b] = await Promise.all([
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.context),
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.context),
    ]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
  });
  it("lets an agent apply a correction only to effects its own authority applied", async () => {
    const f = await transferFixture("recategorize");
    const run = await f.service.preview(f.input, f.agentContext);
    const executed = await f.service.execute(
      run.id,
      { fingerprint: run.fingerprint },
      f.agentContext,
    );
    expect(executed.outcomes[0]).toMatchObject({ status: "applied" });
    const correction = await f.service.previewUndo(
      { batchId: run.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.agentContext,
    );
    // Legacy receipts carry no authority record and are treated as the owner's.
    await database.db
      .update(financeReviewBatchEffects)
      .set({ appliedByActorType: null, appliedByActorId: null })
      .where(eq(financeReviewBatchEffects.batchId, run.id));
    await expect(
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(financeReviewBatchEffects)
      .set({ appliedByActorType: "agent", appliedByActorId: f.agentContext.principal.actorId })
      .where(eq(financeReviewBatchEffects.batchId, run.id));
    expect(
      await f.service.executeUndo(
        correction.id,
        { fingerprint: correction.fingerprint },
        f.agentContext,
      ),
    ).toMatchObject({ status: "completed", outcomes: [{ status: "applied" }] });
  });
  async function publish(userId: string, kind: "review_batch" | "review_batch_undo", id: string) {
    await insertFinanceChatMessages(database.db, [
      {
        userId,
        sequence: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)),
        authorKind: "agent",
        text: "Synthetic card",
        recordRefs: [{ kind, id }],
        idempotencyKey: randomUUID(),
        createdAt: now(),
      },
    ]);
  }
  const decisions = async (userId: string) =>
    (await readFinanceAttentionSnapshot(database.db, userId, now())).activeDecisionCount;
  it("lets only the owner decline a published batch, durably and exactly once", async () => {
    const f = await fixture(2);
    const other = await fixture();
    const preparer = await agent(f.userId);
    const run = await f.service.preview(f.input, preparer);
    await publish(f.userId, "review_batch", run.id);
    expect(await decisions(f.userId)).toBe(1);
    // Write and execute grants are not the person's answer.
    await expect(f.service.declineBatch(run.id, preparer)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(f.service.declineBatch(run.id, other.context)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await decisions(f.userId)).toBe(1);
    const declined = await f.service.declineBatch(run.id, f.context);
    expect(declined).toMatchObject({ kind: "review_batch", id: run.id, recovery: "new_preview" });
    expect(await f.service.declineBatch(run.id, { ...f.context, requestId: randomUUID() })).toEqual(
      declined,
    );
    expect(await decisions(f.userId)).toBe(0);
    // Reads distinguish a declined batch from one that is simply not approved yet.
    expect(run.declinedAt).toBeNull();
    expect(await f.service.get(run.id, f.context)).toMatchObject({
      declinedAt: declined.declinedAt,
    });
    expect(await f.service.get(run.id, preparer)).toMatchObject({
      declinedAt: declined.declinedAt,
    });
    expect((await f.service.list(preparer)).find((item) => item.id === run.id)).toMatchObject({
      declinedAt: declined.declinedAt,
    });
    expect(await f.service.preview(f.input, preparer)).toMatchObject({
      declinedAt: declined.declinedAt,
    });
    const refused = { code: "conflict", details: { recovery: "new_preview" } };
    await expect(
      f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context),
    ).rejects.toMatchObject(refused);
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, preparer),
    ).rejects.toMatchObject(refused);
    expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
    expect(
      await database.db
        .select()
        .from(financeDecisionDeclines)
        .where(eq(financeDecisionDeclines.targetId, run.id)),
    ).toEqual([expect.objectContaining({ userId: f.userId, declinedBy: f.userId })]);
    expect(
      (await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId))).filter(
        (event) => event.action === "finance_review_batch.declined",
      ),
    ).toEqual([expect.objectContaining({ actorType: "user", actorId: f.userId })]);
  });
  it("refuses to decline an approved batch and to re-approve a stopped approval", async () => {
    const f = await fixture(2);
    const run = await f.service.preview(f.input, f.context);
    await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context);
    await expect(f.service.declineBatch(run.id, f.context)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("approval/cancel"),
    });
    expect(await f.service.cancelContinuation(run.id, f.context)).toMatchObject({
      state: "cancelled",
    });
    // Approving again must not report success for an approval that will never run.
    await expect(
      f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context),
    ).rejects.toMatchObject({ code: "conflict", details: { recovery: "new_preview" } });
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "cancelled",
    });
  });
  it("lets only the owner decline a published correction, which then cannot be applied", async () => {
    const f = await pairFixture();
    const other = await fixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.agentContext,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.agentContext,
    );
    const before = await decisions(f.userId);
    await publish(f.userId, "review_batch_undo", correction.id);
    expect(await decisions(f.userId)).toBe(before + 1);
    await expect(f.service.declineUndo(correction.id, f.agentContext)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(f.service.declineUndo(correction.id, other.context)).rejects.toMatchObject({
      code: "not_found",
    });
    const declined = await f.service.declineUndo(correction.id, f.context);
    expect(declined).toMatchObject({ kind: "review_batch_undo", id: correction.id });
    expect(await f.service.declineUndo(correction.id, f.context)).toEqual(declined);
    expect(correction.declinedAt).toBeNull();
    expect(await f.service.getUndo(correction.id, f.agentContext)).toMatchObject({
      declinedAt: declined.declinedAt,
    });
    expect(await decisions(f.userId)).toBe(before);
    await expect(
      f.service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.context),
    ).rejects.toMatchObject({ code: "conflict", details: { recovery: "new_preview" } });
    expect(await transaction(f.left.id)).toMatchObject({ reconciliationStatus: "confirmed" });
  });
  async function confirmedPair() {
    const f = await pairFixture();
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const undo = (outcomeIndexes = [0], idempotencyKey: string = randomUUID()) =>
      f.service.previewUndo({ batchId: preview.id, outcomeIndexes, idempotencyKey }, f.context);
    return { ...f, preview, undo };
  }
  it("refuses to prepare a correction it could not apply exactly", async () => {
    const f = await confirmedPair();
    // Only applied outcomes with a saved receipt can be reversed.
    await expect(f.undo([1])).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("reversible effect receipts"),
    });
    const key = randomUUID();
    const correction = await f.undo([0], key);
    await expect(f.undo([0, 1], key)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("different effects"),
    });
    expect(await f.undo([0], key)).toEqual(correction);
    await database.db
      .update(financeTransactions)
      .set({ notes: "Later owner edit" })
      .where(eq(financeTransactions.id, f.left.id));
    await expect(f.undo()).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("changed after the batch"),
    });
    // A receipt that cannot show what it would restore is never undone blindly.
    await database.db
      .update(financeReviewBatchEffects)
      .set({ before: sql`${financeReviewBatchEffects.before} - 'display'` })
      .where(eq(financeReviewBatchEffects.batchId, f.preview.id));
    await expect(f.undo()).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("exact display"),
    });
    expect((await f.service.getUndo(correction.id, f.context)).effects).toEqual([]);
    expect(await transaction(f.left.id)).toMatchObject({ reconciliationStatus: "confirmed" });
  });
  it("pauses a cancelled correction and refuses one whose receipt is gone", async () => {
    const f = await confirmedPair();
    const correction = await f.undo();
    const accept = { fingerprint: correction.fingerprint };
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      f.service.executeUndo(correction.id, accept, { ...f.context, signal: cancelled.signal }),
    ).rejects.toMatchObject({
      code: "service_unavailable",
      message: expect.stringContaining("Correction paused"),
    });
    await database.db
      .delete(financeReviewBatchEffects)
      .where(eq(financeReviewBatchEffects.batchId, f.preview.id));
    await expect(f.service.executeUndo(correction.id, accept, f.context)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("unavailable"),
    });
    expect(await f.service.getUndo(correction.id, f.context)).toMatchObject({
      status: "previewed",
      pendingCount: 1,
      outcomes: [],
    });
    expect(await transaction(f.left.id)).toMatchObject({ reconciliationStatus: "confirmed" });
  });
  it("reports partial correction progress and refuses to decline a finished correction", async () => {
    const f = await fixture(2);
    const run = await f.service.preview(f.input, f.context);
    const executed = await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(executed.outcomes.map((outcome) => outcome.status)).toEqual(["applied", "applied"]);
    const correction = await f.service.previewUndo(
      { batchId: run.id, outcomeIndexes: [0, 1], idempotencyKey: randomUUID() },
      f.context,
    );
    const accept = { fingerprint: correction.fingerprint };
    expect(
      await f.service.executeUndo(correction.id, { ...accept, limit: 1 }, f.context),
    ).toMatchObject({ status: "in_progress", pendingCount: 1, outcomes: [{ status: "applied" }] });
    expect(await f.service.executeUndo(correction.id, accept, f.context)).toMatchObject({
      status: "completed",
      pendingCount: 0,
    });
    await expect(f.service.declineUndo(correction.id, f.context)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("already finished"),
    });
    for (const decision of f.decisions)
      expect(await transaction(decision.transactionId)).toMatchObject({ needsReview: true });
  });
  it("keeps a transfer pair behind approval without execution consent and rejects unknown transactions", async () => {
    const f = await pairFixture();
    const reader = await agent(f.userId, false);
    const qualified = await f.service.qualify({ decisions: [f.pairDecision] }, reader);
    expect(qualified.items[0]?.reasons).toContain("execution_not_authorized");
    expect(qualified.items[0]?.state).not.toBe("qualified");
    await expect(
      f.service.preview(
        {
          idempotencyKey: randomUUID(),
          decisions: [{ ...f.pairDecision, transactionId: randomUUID() }],
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
  it("stops an agent's own execution once its preparation grant has expired", async () => {
    const f = await transferFixture("recategorize");
    const run = await f.service.preview(f.input, f.agentContext);
    await database.db
      .update(accessTokens)
      .set({ expiresAt: new Date(now().getTime() - 1) })
      .where(eq(accessTokens.id, f.agentContext.principal.actorId));
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
  });
  it("confirms or restores a pair only inside an exact owner-confirmed batch", async () => {
    const f = await pairFixture();
    const scope = { transactionId: f.left.id, reviewId: null };
    const reader = await agent(f.userId, false);
    await database.db.transaction(async (tx) => {
      await expect(
        f.finance.applyVerifiedTransferPair(f.pairDecision, f.context, tx),
      ).rejects.toMatchObject({ code: "forbidden", message: expect.stringContaining("exact") });
      await expect(f.finance.restoreReviewBatchEffect({}, {}, f.context, tx)).rejects.toMatchObject(
        { code: "forbidden", message: expect.stringContaining("exact") },
      );
      // A batch scope alone is not the owner's confirmation of both displayed legs.
      await expect(
        f.finance.applyVerifiedTransferPair(
          f.pairDecision,
          { ...f.context, financeReviewBatchScope: scope },
          tx,
        ),
      ).rejects.toMatchObject({
        code: "forbidden",
        message: expect.stringContaining("Confirm both displayed legs"),
      });
      await expect(
        f.finance.applyVerifiedTransferPair(
          f.pairDecision,
          // An agent without the owner's standing execution consent cannot confirm a pair.
          { ...reader, financeReviewBatchScope: { ...scope, ownerConfirmedTransferPair: true } },
          tx,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
    });
    const preview = (decision: typeof f.pairDecision) =>
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [decision] }, f.context);
    await expect(
      preview({ ...f.pairDecision, expectedCounterpartRevision: "999" }),
    ).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("pair changed"),
    });
    await expect(
      preview({ ...f.pairDecision, counterpartTransactionId: randomUUID() }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await transaction(f.left.id)).toMatchObject({ needsReview: true });
    expect(await transaction(f.right.id)).toMatchObject({ needsReview: true });
  });
  it("captures an effect only for one existing transaction or one distinct pair", async () => {
    const f = await pairFixture();
    for (const ids of [[], [f.left.id, f.left.id], [f.left.id, f.right.id, randomUUID()]])
      await expect(captureFinanceBatchEffect(database.db, f.userId, ids)).rejects.toMatchObject({
        code: "invalid_request",
      });
    await expect(
      captureFinanceBatchEffect(database.db, f.userId, [f.left.id, randomUUID()]),
    ).rejects.toMatchObject({ code: "not_found" });
    const other = await fixture();
    await expect(
      captureFinanceBatchEffect(database.db, other.userId, [f.left.id]),
    ).rejects.toMatchObject({ code: "not_found" });
    const state = await captureFinanceBatchEffect(database.db, f.userId, [f.left.id, f.right.id]);
    expect(state.transactions.map((row) => row.id).sort()).toEqual([f.left.id, f.right.id].sort());
    expect(state.display?.transactions).toHaveLength(2);
  });
  it("rolls back a lost correction writer and resumes without duplicate effects", async () => {
    const f = await pairFixture(1);
    const preview = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.pairDecision] },
      f.context,
    );
    await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint, confirmTransferPairs: true },
      f.context,
    );
    const correction = await f.service.previewUndo(
      { batchId: preview.id, outcomeIndexes: [0], idempotencyKey: randomUUID() },
      f.context,
    );
    let fail = true;
    const service = createFinanceReviewBatchService({
      db: database.db,
      now,
      finance: {
        ...f.finance,
        async restoreReviewBatchEffect(...args) {
          await f.finance.restoreReviewBatchEffect(...args);
          if (fail) {
            fail = false;
            throw new Error("Synthetic correction process loss");
          }
        },
      },
    });
    await expect(
      service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.context),
    ).rejects.toThrow("Synthetic correction process loss");
    expect(await transaction(f.left.id)).toMatchObject({ reconciliationStatus: "confirmed" });
    expect(await service.getUndo(correction.id, f.context)).toMatchObject({
      pendingCount: 1,
      outcomes: [],
    });
    expect(
      await service.executeUndo(correction.id, { fingerprint: correction.fingerprint }, f.context),
    ).toMatchObject({ status: "completed" });
  });
  async function qualifyFixture() {
    const f = await transferFixture();
    await database.db
      .update(financeAccounts)
      .set({ status: "manual" })
      .where(eq(financeAccounts.userId, f.userId));
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "USD" })
      .where(eq(financeTransactions.id, f.following.transactionId));
    f.following.expectedTransactionRevision = required(
      await transaction(f.following.transactionId),
    ).contextualRevision.toString();
    return f;
  }
  it("qualifies an independent exact pair while retaining stale and inaccessible work without writes", async () => {
    const f = await qualifyFixture();
    const foreign = await fixture();
    const stale = { ...f.following, expectedTransactionRevision: "999" };
    const before = await transaction(f.decision.transactionId);
    const result = await f.service.qualify(
      { decisions: [f.decision, stale, required(foreign.decisions[0])] },
      f.agentContext,
    );
    expect(result.items.map(({ state }) => state)).toEqual([
      "eligible",
      "awaiting_evidence",
      "source_blocked",
    ]);
    expect(result.items[0]?.sourceRefs.map(({ transactionId }) => transactionId)).toEqual([
      f.decision.transactionId,
      f.counterpart.id,
    ]);
    expect(result.items[1]?.reasons).toContain("stale_decision");
    expect(result.items[2]?.sourceRefs).toEqual([]);
    expect(result).toMatchObject({
      advisoryOnly: true,
      previewRequired: true,
      executionRevalidationRequired: true,
    });
    expect(await transaction(f.decision.transactionId)).toEqual(before);
    expect(
      await database.db
        .select()
        .from(financeReviewBatchRuns)
        .where(eq(financeReviewBatchRuns.userId, f.userId)),
    ).toEqual([]);
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId)),
    ).toEqual([]);
  });
  it("qualifies categorization only against the current server-owned merchant evidence", async () => {
    const f = await fixture(4);
    const base = required(f.decisions[0]);
    if (base.kind !== "categorization") throw new Error("Missing category fixture");
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({
        userId: f.userId,
        displayName: "Blue Finch Fixture",
        normalizedName: "blue finch fixture",
      })
      .returning();
    await database.db
      .update(financeAccounts)
      .set({ status: "manual" })
      .where(eq(financeAccounts.userId, f.userId));
    await database.db
      .update(financeTransactions)
      .set({
        merchantId: required(merchant).id,
        merchant: "Blue Finch Fixture",
        currencyCode: "USD",
      })
      .where(eq(financeTransactions.userId, f.userId));
    for (const decision of f.decisions.slice(1))
      await database.db.insert(financeClassificationDecisions).values({
        userId: f.userId,
        transactionId: decision.transactionId,
        merchantId: required(merchant).id,
        categoryId: base.categoryId,
        categoryName: "Food",
        source: "user",
        confidence: 10000,
        outcome: "confirmed",
      });
    const proposals = await f.finance.proposeCategorizations(f.userId, {
      limit: 10,
      review: "needs_review",
    });
    const proposal = required(
      proposals.items.find((row) => row.transaction.id === base.transactionId),
    );
    expect(proposal.meetsPolicyThreshold).toBe(true);
    const current = required(await transaction(base.transactionId));
    const decision = {
      ...base,
      confidence: proposal.confidence,
      expectedTransactionRevision: current.contextualRevision.toString(),
    };
    const result = await f.service.qualify({ decisions: [decision] }, await agent(f.userId));
    expect(result.items[0]).toMatchObject({ state: "eligible", reasons: [] });
    const wrong = await f.service.qualify(
      { decisions: [{ ...decision, confidence: 0.01 }] },
      await agent(f.userId),
    );
    expect(wrong.items[0]?.state).toBe("awaiting_evidence");
    await database.db
      .update(financeClassificationDecisions)
      .set({ retractedAt: now() })
      .where(eq(financeClassificationDecisions.userId, f.userId));
    const retracted = await f.service.qualify({ decisions: [decision] }, await agent(f.userId));
    expect(retracted.items[0]?.state).toBe("awaiting_evidence");
  });
  it("does not infer evidence readiness from valid current rows or confidence", async () => {
    const f = await fixture();
    await database.db
      .update(financeAccounts)
      .set({ status: "manual" })
      .where(eq(financeAccounts.userId, f.userId));
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "USD" })
      .where(eq(financeTransactions.id, required(f.decisions[0]).transactionId));
    const current = required(await transaction(required(f.decisions[0]).transactionId));
    const result = await f.service.qualify(
      {
        decisions: [
          {
            ...required(f.decisions[0]),
            expectedTransactionRevision: current.contextualRevision.toString(),
            confidence: 1,
          },
        ],
      },
      await agent(f.userId),
    );
    expect(result.items[0]).toMatchObject({
      state: "awaiting_evidence",
      reasons: ["decision_evidence_not_qualified"],
    });
  });
  it("checks the counterpart source rather than borrowing the primary account's readiness", async () => {
    const f = await qualifyFixture();
    await database.db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(financeAccounts.id, f.counterpart.accountId));
    const result = await f.service.qualify({ decisions: [f.decision] }, f.agentContext);
    expect(result.items[0]).toMatchObject({
      state: "source_blocked",
      reasons: ["counterpart_source_not_current"],
    });
  });
  it("uses authoritative Item and account freshness without borrowing a healthy source", async () => {
    const f = await qualifyFixture();
    const primary = required(await transaction(f.decision.transactionId));
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId: f.userId,
        provider: "plaid",
        providerItemId: "qualification-item",
        encryptedCredentials: { ciphertext: "unused", iv: "unused", tag: "unused", version: 1 },
        syncState: "current",
        lastSyncedAt: stamp,
      })
      .returning();
    const provider = required(item);
    await database.db
      .update(financeAccounts)
      .set({
        provider: "plaid",
        status: "connected",
        providerItemRecordId: provider.id,
        providerItemId: provider.providerItemId,
        syncState: "current",
        lastSyncedAt: stamp,
      })
      .where(eq(financeAccounts.id, primary.accountId));
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0]?.state,
    ).toBe("eligible");
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: new Date("2026-10-20T00:00:00Z") })
      .where(eq(financeProviderItems.id, provider.id));
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0],
    ).toMatchObject({ state: "source_blocked", reasons: ["source_not_current"] });
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: stamp })
      .where(eq(financeProviderItems.id, provider.id));
    await database.db
      .update(financeAccounts)
      .set({ syncState: "stale" })
      .where(eq(financeAccounts.id, primary.accountId));
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0]?.state,
    ).toBe("source_blocked");
  });
  it.each(["pending", "currency"] as const)(
    "retains unknown or pending %s source evidence",
    async (field) => {
      const f = await qualifyFixture();
      await database.db
        .update(financeTransactions)
        .set(field === "pending" ? { pending: true } : { currencyCode: null })
        .where(eq(financeTransactions.id, f.decision.transactionId));
      expect(
        (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0]?.state,
      ).toBe("source_blocked");
    },
  );
  it("keeps execution denial distinct from source failure and standing approval", async () => {
    const f = await qualifyFixture();
    const reader = await agent(f.userId, false);
    expect((await f.service.qualify({ decisions: [f.decision] }, reader)).items[0]).toMatchObject({
      state: "authorization_denied",
      reasons: ["execution_not_authorized"],
    });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, f.userId));
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0],
    ).toMatchObject({ state: "awaiting_approval", reasons: ["approval_required"] });
    await database.db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, f.agentContext.principal.actorId));
    await expect(
      f.service.qualify({ decisions: [f.decision] }, f.agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("does not resolve repeated same-amount transfer ambiguity by selecting a preferred date", async () => {
    const f = await qualifyFixture();
    await database.db.insert(financeTransactions).values({
      userId: f.userId,
      accountId: f.counterpart.accountId,
      merchant: "Internal movement",
      amount: 1500,
      direction: "transfer",
      providerDirection: "income",
      providerCategory: "TRANSFER_IN",
      currencyCode: "USD",
      transactionDate: "2026-10-25",
    });
    const result = await f.service.qualify({ decisions: [f.decision] }, f.agentContext);
    expect(result.items[0]).toMatchObject({
      state: "awaiting_evidence",
      reasons: ["decision_evidence_not_qualified"],
    });
  });
  it("does not use qualification as a capability after the source revision changes", async () => {
    const f = await qualifyFixture();
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0]?.state,
    ).toBe("eligible");
    await database.db
      .update(financeTransactions)
      .set({ merchant: "Changed source" })
      .where(eq(financeTransactions.id, f.decision.transactionId));
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.decision] }, f.agentContext),
    ).rejects.toMatchObject({ code: "conflict" });
  });
  it("retains uncertainty when the bounded owner-wide counterpart scan is incomplete", async () => {
    const f = await qualifyFixture();
    await database.db.insert(financeTransactions).values(
      Array.from({ length: 199 }, () => ({
        userId: f.userId,
        accountId: f.counterpart.accountId,
        merchant: "Unrelated same amount",
        amount: 1500,
        direction: "expense" as const,
        transactionDate: "2026-01-01",
      })),
    );
    expect(
      (await f.service.qualify({ decisions: [f.decision] }, f.agentContext)).items[0],
    ).toMatchObject({ state: "awaiting_evidence", reasons: ["counterpart_evidence_limit"] });
  });
  it.each(["revision", "replacement", "legacy"] as const)(
    "requires a new preview after counterpart %s without blocking independent decisions",
    async (scenario) => {
      const f = await transferFixture();
      const run = await f.service.preview(f.input, f.agentContext);
      const before = await transaction(f.decision.transactionId);
      expect(run.transferCounterparts).toEqual([
        {
          index: 0,
          transactionId: f.counterpart.id,
          revision: f.counterpart.contextualRevision.toString(),
        },
      ]);
      if (scenario === "revision") {
        const stored = required(
          await database.db.query.financeReviewBatchRuns.findFirst({
            where: eq(financeReviewBatchRuns.id, run.id),
          }),
        );
        expect(validateFinanceCompletionBatch(f.userId, stored, run.fingerprint).manifest).toEqual(
          run.decisions,
        );
        const { index, transactionId } = required(run.transferCounterparts[0]);
        const alteredManifest = stored.manifest.map((entry, position) =>
          position === index
            ? {
                decision: required(run.decisions[index]),
                transferCounterpart: {
                  transactionId,
                  revision: (f.counterpart.contextualRevision + 1n).toString(),
                },
              }
            : entry,
        );
        expect(() =>
          validateFinanceCompletionBatch(
            f.userId,
            { ...stored, manifest: alteredManifest },
            run.fingerprint,
          ),
        ).toThrow("The saved Finance batch source is inconsistent.");

        await database.db
          .update(financeTransactions)
          .set({ merchant: "Updated source merchant" })
          .where(eq(financeTransactions.id, f.counterpart.id));
      } else if (scenario === "replacement") {
        await database.db
          .update(financeTransactions)
          .set({ pending: true })
          .where(eq(financeTransactions.id, f.counterpart.id));
        await database.db.insert(financeTransactions).values({
          userId: f.userId,
          accountId: f.counterpart.accountId,
          merchant: "Replacement source entry",
          amount: f.counterpart.amount,
          direction: "transfer",
          providerDirection: "income",
          providerCategory: "TRANSFER_IN",
          currencyCode: "USD",
          transactionDate: f.counterpart.transactionDate,
        });
      } else {
        await database.db
          .update(financeReviewBatchRuns)
          .set({ manifest: run.decisions })
          .where(eq(financeReviewBatchRuns.id, run.id));
      }
      const replay = await f.service.preview(f.input, f.agentContext);
      expect(replay.fingerprint).toBe(run.fingerprint);
      expect(replay.transferCounterparts).toEqual(
        scenario === "legacy" ? [] : run.transferCounterparts,
      );
      const fresh = await f.service.preview(
        { ...f.input, idempotencyKey: "fresh-counterpart" },
        f.agentContext,
      );
      if (scenario !== "legacy") expect(fresh.fingerprint).not.toBe(run.fingerprint);
      const result = await f.service.execute(
        run.id,
        { fingerprint: run.fingerprint },
        scenario === "legacy" ? f.context : f.agentContext,
      );
      expect(result.outcomes).toMatchObject([
        { status: "failed", recovery: "new_preview", error: { code: "conflict" } },
        { status: "deferred" },
      ]);
      expect(await transaction(f.decision.transactionId)).toEqual(before);
    },
  );
  it.each(["confirm_transfer", "recategorize"] as const)(
    "executes an exact agent %s with the real writer and continues the batch",
    async (action) => {
      const f = await transferFixture(action);
      const siblingId = randomUUID();
      await database.db.insert(financeReviewCases).values({
        id: siblingId,
        userId: f.userId,
        transactionId: f.decision.transactionId,
        reason: "possible_reimbursement",
        updatedAt: stamp,
      });
      const siblingBefore = await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, siblingId),
      });
      const run = await f.service.preview(f.input, f.agentContext);
      const result = await f.service.execute(
        run.id,
        { fingerprint: run.fingerprint },
        f.agentContext,
      );
      expect(result.outcomes.map((outcome) => outcome.status)).toEqual(["applied", "deferred"]);
      expect(result.pendingCount).toBe(0);
      expect(await transaction(f.decision.transactionId)).toMatchObject({
        direction: action === "confirm_transfer" ? "transfer" : "expense",
        reconciliationStatus: action === "confirm_transfer" ? "confirmed" : "not_applicable",
        category: action === "confirm_transfer" ? "Transfers" : "Food",
        needsReview: true,
      });
      expect(await transaction(f.counterpart.id)).toEqual(f.counterpart);
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, siblingId),
        }),
      ).toEqual(siblingBefore);
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, f.decision.reviewId),
        }),
      ).toMatchObject({ status: "resolved" });
      const audits = await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.userId, f.userId));
      expect(audits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action:
              action === "confirm_transfer"
                ? "finance.transfer_confirmed"
                : "finance.transaction_categorized",
            actorType: "agent",
            actorId: f.agentContext.principal.actorId,
            entityId: f.decision.transactionId,
          }),
        ]),
      );
      expect(
        await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.agentContext),
      ).toEqual(result);
      expect(
        await database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.userId, f.userId)),
      ).toHaveLength(1);
    },
  );
  async function twoLegTransferFixture() {
    const f = await transferFixture();
    await database.db
      .update(financeTransactions)
      .set({ needsReview: true })
      .where(eq(financeTransactions.id, f.counterpart.id));
    const counterpart = required(await transaction(f.counterpart.id));
    const [review] = await database.db
      .insert(financeReviewCases)
      .values({
        userId: f.userId,
        transactionId: counterpart.id,
        reason: "possible_transfer",
        updatedAt: stamp,
      })
      .returning();
    const second: FinanceReviewBatchDecision = {
      ...f.decision,
      transactionId: counterpart.id,
      expectedTransactionUpdatedAt: counterpart.updatedAt.toISOString(),
      expectedTransactionRevision: counterpart.contextualRevision.toString(),
      reviewId: required(review).id,
      expectedReviewRevision: "1",
      expectedActionRevision: "0",
    };
    const siblings = await database.db
      .insert(financeReviewCases)
      .values([
        {
          userId: f.userId,
          transactionId: f.decision.transactionId,
          reason: "possible_duplicate" as const,
          updatedAt: stamp,
        },
        {
          userId: f.userId,
          transactionId: counterpart.id,
          reason: "possible_reimbursement" as const,
          updatedAt: stamp,
        },
      ])
      .returning();
    f.decisions.splice(1, 0, second);
    return { ...f, counterpart, second, siblings };
  }
  it("does not inherit a counterpart revision advance committed by a different batch", async () => {
    const f = await twoLegTransferFixture();
    const pending = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.second] },
      f.agentContext,
    );
    const first = await f.service.preview(
      { idempotencyKey: randomUUID(), decisions: [f.decision] },
      f.agentContext,
    );
    expect(
      (await f.service.execute(first.id, { fingerprint: first.fingerprint }, f.agentContext))
        .outcomes[0]?.status,
    ).toBe("applied");
    const result = await f.service.execute(
      pending.id,
      { fingerprint: pending.fingerprint },
      f.agentContext,
    );
    expect(result.outcomes[0]).toMatchObject({
      status: "failed",
      recovery: "new_preview",
      error: { code: "conflict" },
    });
    expect(await transaction(f.second.transactionId)).toEqual(f.counterpart);
  });
  it.each(["same batch", "resumed chunk", "owner resumes agent preview", "fresh preview"] as const)(
    "confirms both exact transfer legs through %s without consuming unrelated cases",
    async (mode) => {
      const f = await twoLegTransferFixture();
      const run = await f.service.preview(
        { ...f.input, decisions: mode === "fresh preview" ? [f.decision] : f.decisions },
        f.agentContext,
      );
      const first = await f.service.execute(
        run.id,
        { fingerprint: run.fingerprint, limit: mode === "same batch" ? 10 : 1 },
        f.agentContext,
      );
      if (mode !== "same batch") {
        expect(first.outcomes.map((outcome) => outcome.status)).toEqual(["applied"]);
        expect(await transaction(f.counterpart.id)).toEqual(f.counterpart);
        expect(
          await database.db.query.financeReviewCases.findFirst({
            where: eq(financeReviewCases.id, f.second.reviewId),
          }),
        ).toMatchObject({ status: "open" });
      }
      const freshService = createFinanceReviewBatchService({
        db: database.db,
        now,
        finance: f.finance,
      });
      const resumedRun =
        mode === "fresh preview"
          ? await freshService.preview(
              { idempotencyKey: randomUUID(), decisions: [f.second, f.following] },
              f.agentContext,
            )
          : run;
      const result = await freshService.execute(
        resumedRun.id,
        { fingerprint: resumedRun.fingerprint },
        mode === "owner resumes agent preview" ? f.context : f.agentContext,
      );
      expect(result.pendingCount).toBe(0);
      expect(result.outcomes.map((outcome) => outcome.status)).toEqual(
        mode === "fresh preview" ? ["applied", "deferred"] : ["applied", "applied", "deferred"],
      );
      for (const decision of [f.decision, f.second]) {
        expect(await transaction(decision.transactionId)).toMatchObject({
          direction: "transfer",
          reconciliationStatus: "confirmed",
          needsReview: true,
        });
        expect(
          await database.db.query.financeReviewCases.findFirst({
            where: eq(financeReviewCases.id, decision.reviewId),
          }),
        ).toMatchObject({ status: "resolved" });
      }
      for (const sibling of f.siblings)
        expect(
          await database.db.query.financeReviewCases.findFirst({
            where: eq(financeReviewCases.id, sibling.id),
          }),
        ).toEqual(sibling);
      expect(
        await freshService.execute(
          resumedRun.id,
          { fingerprint: resumedRun.fingerprint },
          f.agentContext,
        ),
      ).toEqual(result);
      expect(
        await database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.userId, f.userId)),
      ).toHaveLength(2);
      const audits = await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.userId, f.userId));
      const confirmations = audits.filter((event) => event.action === "finance.transfer_confirmed");
      expect(confirmations).toHaveLength(2);
      expect(confirmations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            entityId: f.decision.transactionId,
            after: expect.objectContaining({
              confirmedTransferPair: {
                transactionRevision: (
                  BigInt(f.decision.expectedTransactionRevision) + 1n
                ).toString(),
                counterpartTransactionId: f.second.transactionId,
                counterpartRevision: f.second.expectedTransactionRevision,
              },
            }),
          }),
        ]),
      );
    },
  );
  it("does not reuse a reserved counterpart for a third transaction after first-leg confirmation", async () => {
    const f = await twoLegTransferFixture();
    const original = required(await transaction(f.decision.transactionId));
    const run = await f.service.preview({ ...f.input, decisions: [f.decision] }, f.agentContext);
    await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.agentContext);
    const thirdId = randomUUID();
    const [thirdTransaction] = await database.db
      .insert(financeTransactions)
      .values({ ...original, id: thirdId, contextualRevision: 1n })
      .returning();
    const [thirdReview] = await database.db
      .insert(financeReviewCases)
      .values({
        userId: f.userId,
        transactionId: thirdId,
        reason: "possible_transfer",
        updatedAt: stamp,
      })
      .returning();
    const third = {
      ...f.decision,
      transactionId: thirdId,
      expectedTransactionRevision: required(thirdTransaction).contextualRevision.toString(),
      reviewId: required(thirdReview).id,
      expectedReviewRevision: "1",
    };
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [third] }, f.agentContext),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message:
        "Confirming this transfer requires a unique owned counterpart with current source evidence.",
    });
    // The original second leg must also retain reciprocal uniqueness when a new
    // ambiguous candidate appears, even though its confirmed partner is bound.
    await expect(
      f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.second] }, f.agentContext),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(await transaction(f.counterpart.id)).toEqual(f.counterpart);
  });
  it.each(["confirmed source", "pending partner"] as const)(
    "rejects stale exact-pair receipts after editing the %s",
    async (changed) => {
      const f = await twoLegTransferFixture();
      const run = await f.service.preview({ ...f.input, decisions: [f.decision] }, f.agentContext);
      await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.agentContext);
      const id = changed === "confirmed source" ? f.decision.transactionId : f.second.transactionId;
      await database.db
        .update(financeTransactions)
        .set({ notes: "New evidence after confirmation" })
        .where(eq(financeTransactions.id, id));
      const current = required(await transaction(f.second.transactionId));
      await expect(
        f.service.preview(
          {
            idempotencyKey: randomUUID(),
            decisions: [
              { ...f.second, expectedTransactionRevision: current.contextualRevision.toString() },
            ],
          },
          f.agentContext,
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, f.second.reviewId),
        }),
      ).toMatchObject({ status: "open" });
    },
  );
  it.each([
    null,
    { confirmedTransferPair: "legacy confirmation" },
    { confirmedTransferPair: {} },
    { confirmedTransferPair: { transactionRevision: 1 } },
    { confirmedTransferPair: { transactionRevision: "1" } },
    { confirmedTransferPair: { transactionRevision: "1", counterpartTransactionId: 1 } },
    { confirmedTransferPair: { transactionRevision: "1", counterpartTransactionId: "missing" } },
    {
      confirmedTransferPair: {
        transactionRevision: "1",
        counterpartTransactionId: "missing",
        counterpartRevision: 1,
      },
    },
  ])(
    "does not use a legacy or incomplete confirmation receipt as exact-pair authority: %j",
    async (after) => {
      const f = await twoLegTransferFixture();
      await database.db
        .update(financeTransactions)
        .set({ reconciliationStatus: "confirmed" })
        .where(eq(financeTransactions.id, f.decision.transactionId));
      await database.db.insert(auditEvents).values({
        userId: f.userId,
        actorId: f.userId,
        actorType: "user",
        requestId: randomUUID(),
        action: "finance.transfer_confirmed",
        entityType: "finance_transaction",
        entityId: f.decision.transactionId,
        after,
      });
      await expect(
        f.service.preview({ idempotencyKey: randomUUID(), decisions: [f.second] }, f.agentContext),
      ).rejects.toMatchObject({ code: "invalid_request" });
      expect(await transaction(f.counterpart.id)).toEqual(f.counterpart);
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, f.second.reviewId),
        }),
      ).toMatchObject({ status: "open" });
    },
  );
  it.each(["confirm ordinary", "approve transfer", "existing relationship"] as const)(
    "rejects a decision outside its exact transfer authority: %s",
    async (scenario) => {
      const f = await transferFixture();
      if (scenario === "confirm ordinary") f.following.action = "confirm_transfer";
      else if (scenario === "approve transfer") f.decision.action = "approve";
      else {
        await database.db
          .update(financeTransactions)
          .set({ transferGroupId: randomUUID() })
          .where(eq(financeTransactions.id, f.decision.transactionId));
        f.decision.expectedTransactionRevision = required(
          await transaction(f.decision.transactionId),
        ).contextualRevision.toString();
      }
      await expect(
        f.service.preview(
          { ...f.input, decisions: [scenario === "confirm ordinary" ? f.following : f.decision] },
          f.agentContext,
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
      expect(await f.service.list(f.agentContext)).toEqual([]);
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, f.decision.reviewId),
        }),
      ).toMatchObject({ status: "open" });
    },
  );
  it("records a deleted review as a failed item and still processes the next exact case", async () => {
    const f = await fixture(2, true);
    const first = required(f.decisions[0]);
    const second = required(f.decisions[1]);
    if (first.kind !== "review" || second.kind !== "review") throw new Error("fixture");
    second.action = "defer";
    const run = await f.service.preview(f.input, f.context);
    await database.db.delete(financeReviewCases).where(eq(financeReviewCases.id, first.reviewId));
    const result = await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(result.outcomes.map((item) => item.status)).toEqual(["failed", "deferred"]);
    expect(result.outcomes[0]).toMatchObject({
      error: { code: "not_found" },
      recovery: "new_preview",
    });
    expect((await transaction(first.transactionId))?.needsReview).toBe(true);
  });
  it.each(["finances:read", "finances:write"] as const)(
    "requires the caller's %s scope even when its persisted grant is broader",
    async (missing) => {
      const f = await fixture();
      const context = await agent(f.userId);
      const run = await f.service.preview(f.input, context);
      context.principal.scopes = new Set(
        [...context.principal.scopes].filter((scope) => scope !== missing),
      );
      await expect(
        f.service.execute(run.id, { fingerprint: run.fingerprint }, context),
      ).rejects.toMatchObject({ code: "forbidden" });
      expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
      expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
    },
  );
  it.each([
    "currency",
    "direction",
    "pending",
    "amount",
    "date",
    "account",
    "owner",
    "provenance",
    "ambiguous",
  ] as const)("rejects unsupported transfer counterpart evidence: %s", async (change) => {
    const f = await transferFixture();
    const target = required(await transaction(f.decision.transactionId));
    if (change === "ambiguous") {
      await database.db.insert(financeTransactions).values({ ...f.counterpart, id: randomUUID() });
    } else {
      const other = change === "owner" ? await fixture() : null;
      await database.db
        .update(financeTransactions)
        .set({
          ...(change === "currency" ? { currencyCode: "EUR" } : {}),
          ...(change === "direction" ? { providerDirection: "expense" as const } : {}),
          ...(change === "pending" ? { pending: true } : {}),
          ...(change === "amount" ? { amount: 1400 } : {}),
          ...(change === "date" ? { transactionDate: "2026-09-01" } : {}),
          ...(change === "account" ? { accountId: target.accountId } : {}),
          ...(other ? { userId: other.userId } : {}),
          ...(change === "provenance"
            ? { direction: "income" as const, providerCategory: null }
            : {}),
        })
        .where(eq(financeTransactions.id, f.counterpart.id));
    }
    await expect(f.service.preview(f.input, f.agentContext)).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect((await transaction(target.id))?.reconciliationStatus).toBe("candidate");
  });
  it("records changed counterpart evidence as an item failure and continues without closing cases", async () => {
    const f = await transferFixture();
    const run = await f.service.preview(f.input, f.agentContext);
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "EUR" })
      .where(eq(financeTransactions.id, f.counterpart.id));
    const result = await f.service.execute(
      run.id,
      { fingerprint: run.fingerprint },
      f.agentContext,
    );
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual(["failed", "deferred"]);
    expect(result.outcomes[0]).toMatchObject({
      error: { code: "invalid_request" },
      recovery: "new_preview",
    });
    expect((await transaction(f.decision.transactionId))?.reconciliationStatus).toBe("candidate");
    expect(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, f.decision.reviewId),
      }),
    ).toMatchObject({ status: "open" });
  });
  it("stops admitting slow items before the request deadline and resumes committed receipts once", async () => {
    const f = await fixture(3);
    const run = await f.service.preview(f.input, f.context);
    let elapsed = 0;
    let calls = 0;
    const slow = createFinanceReviewBatchService({
      db: database.db,
      now,
      elapsedNow: () => elapsed,
      finance: {
        ...f.finance,
        async applyCategorizations(...args) {
          calls++;
          const result = await f.finance.applyCategorizations(...args);
          elapsed += 21_000;
          return result;
        },
      },
    });
    const partial = await slow.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(calls).toBe(2);
    expect(partial).toMatchObject({ status: "in_progress", pendingCount: 1 });
    expect(partial.outcomes.map((outcome) => outcome.status)).toEqual(["applied", "applied"]);
    const completed = await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(completed).toMatchObject({ status: "completed", pendingCount: 0 });
    expect(
      await database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.userId, f.userId)),
    ).toHaveLength(3);
  });
  it.each(["deadline", "disconnect"] as const)(
    "rolls back the current item on %s and resumes pending work",
    async (reason) => {
      const f = await fixture(2);
      const run = await f.service.preview(f.input, f.context);
      const abort = new AbortController();
      let elapsed = 0;
      let calls = 0;
      let writerFinished!: () => void;
      const finished = new Promise<void>((resolve) => {
        writerFinished = resolve;
      });
      const slow = createFinanceReviewBatchService({
        db: database.db,
        now,
        elapsedNow: () => elapsed,
        finance: {
          ...f.finance,
          async applyCategorizations(...args) {
            calls++;
            const result = await f.finance.applyCategorizations(...args);
            if (reason === "deadline") elapsed = 45_001;
            else abort.abort();
            writerFinished();
            return result;
          },
        },
      });
      const partial = await slow.execute(
        run.id,
        { fingerprint: run.fingerprint },
        { ...f.context, signal: abort.signal },
      );
      await finished;
      expect(calls).toBe(1);
      expect(partial).toMatchObject({ status: "previewed", pendingCount: 2, outcomes: [] });
      // The owner lock makes resume wait for the interrupted transaction's rollback.
      const completed = await f.service.execute(
        run.id,
        { fingerprint: run.fingerprint },
        f.context,
      );
      expect(completed.status).toBe("completed");
      expect(
        await database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.userId, f.userId)),
      ).toHaveLength(2);
    },
  );
  // Faults wrap only the pg transport boundary; transactions and writers remain real.
  function withSessionFault(
    isolated: DatabaseClient,
    intercept: (query: unknown, proceed: () => unknown) => unknown,
  ) {
    const wrapped = new WeakSet<PoolClient>();
    const pool = new Proxy(isolated.pool, {
      get(target, key, receiver) {
        if (key !== "connect") return Reflect.get(target, key, receiver);
        return async () => {
          const client = await target.connect();
          if (!wrapped.has(client)) {
            wrapped.add(client);
            client.query = new Proxy(client.query, {
              apply(query, receiver, args) {
                return intercept(args[0], () => Reflect.apply(query, receiver, args));
              },
            });
          }
          return client;
        };
      },
    });
    return new Proxy(isolated.db, {
      get(target, key, receiver) {
        return key === "$client" ? pool : Reflect.get(target, key, receiver);
      },
    });
  }
  function sessionQueryText(query: unknown) {
    return typeof query === "string"
      ? query
      : query && typeof query === "object" && "text" in query
        ? String(query.text)
        : "";
  }
  it.each(["read", "missing", "set", "primitive"] as const)(
    "fails closed and discards the checkout when session deadline setup fails: %s",
    async (failure) => {
      const f = await fixture();
      const run = await f.service.preview(f.input, f.context);
      const isolated = createDatabaseClient({
        connectionString: container.getConnectionUri(),
        max: 1,
      });
      try {
        const original = await isolated.pool.query("SELECT pg_backend_pid() AS pid");
        const fault = new Error("Session configuration unavailable");
        let intercepted = false;
        const db = withSessionFault(isolated, (query, proceed) => {
          const text = sessionQueryText(query);
          const matches =
            failure === "set" ? text.includes("set_config") : text.includes("current_setting");
          if (!intercepted && matches) {
            intercepted = true;
            if (failure === "missing") return Promise.resolve({ rows: [] });
            return Promise.reject(failure === "primitive" ? "connection lost" : fault);
          }
          return proceed();
        });
        const service = createFinanceReviewBatchService({ db, now, finance: f.finance });
        const execution = service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
        if (failure === "missing")
          await expect(execution).rejects.toMatchObject({ code: "internal_error" });
        else
          await expect(execution).rejects.toBe(failure === "primitive" ? "connection lost" : fault);
        expect(intercepted).toBe(true);
        const recovered = await isolated.pool.query(
          "SELECT pg_backend_pid() AS pid, current_setting('transaction_timeout') AS timeout",
        );
        expect(recovered.rows[0]?.pid).not.toBe(original.rows[0]?.pid);
        expect(recovered.rows[0]?.timeout).toBe("0");
        expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
        expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
        expect(
          (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
        ).toBe("completed");
      } finally {
        await isolated.close();
      }
    },
  );
  it("keeps committed receipts truthful when restoring the session deadline fails", async () => {
    const f = await fixture();
    const run = await f.service.preview(f.input, f.context);
    const isolated = createDatabaseClient({
      connectionString: container.getConnectionUri(),
      max: 1,
    });
    try {
      const original = await isolated.pool.query("SELECT pg_backend_pid() AS pid");
      let written = false;
      let resetFailed = false;
      const db = withSessionFault(isolated, (query, proceed) => {
        if (written && !resetFailed && sessionQueryText(query).includes("set_config")) {
          resetFailed = true;
          return Promise.reject(new Error("Connection lost during post-commit reset"));
        }
        return proceed();
      });
      const service = createFinanceReviewBatchService({
        db,
        now,
        finance: {
          ...f.finance,
          async applyCategorizations(...args) {
            const result = await f.finance.applyCategorizations(...args);
            written = true;
            return result;
          },
        },
      });
      const completed = await service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
      expect(resetFailed).toBe(true);
      expect(completed).toMatchObject({ status: "completed", pendingCount: 0 });
      expect(await f.service.get(run.id, f.context)).toEqual(completed);
      const recovered = await isolated.pool.query(
        "SELECT pg_backend_pid() AS pid, current_setting('transaction_timeout') AS timeout",
      );
      expect(recovered.rows[0]?.pid).not.toBe(original.rows[0]?.pid);
      expect(recovered.rows[0]?.timeout).toBe("0");
      expect(await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).toEqual(
        completed,
      );
      expect(
        await database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.userId, f.userId)),
      ).toHaveLength(1);
    } finally {
      await isolated.close();
    }
  });
  it("rolls back real writer effects when the writer omits its required outcome", async () => {
    const f = await fixture();
    const run = await f.service.preview(f.input, f.context);
    const service = createFinanceReviewBatchService({
      db: database.db,
      now,
      finance: {
        ...f.finance,
        async applyCategorizations(...args) {
          await f.finance.applyCategorizations(...args);
          return [];
        },
      },
    });
    await expect(
      service.execute(run.id, { fingerprint: run.fingerprint }, f.context),
    ).rejects.toMatchObject({
      code: "internal_error",
      message: "The categorization outcome is missing.",
    });
    expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
    expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
    expect(
      await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId)),
    ).toHaveLength(0);
    expect(
      (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
    ).toBe("completed");
  });
  it("restores the checked-out session's timeout without changing unrelated pool settings", async () => {
    const f = await fixture();
    const run = await f.service.preview(f.input, f.context);
    const isolated = createDatabaseClient({
      connectionString: container.getConnectionUri(),
      max: 1,
    });
    try {
      await isolated.pool.query("SET transaction_timeout = '17s'");
      await isolated.pool.query("SET statement_timeout = '19s'");
      await isolated.pool.query("SET lock_timeout = '23s'");
      const settingsSql =
        "SELECT pg_backend_pid() AS pid, current_setting('transaction_timeout') AS transaction_timeout, current_setting('statement_timeout') AS statement_timeout, current_setting('lock_timeout') AS lock_timeout";
      const before = await isolated.pool.query(settingsSql);
      const service = createFinanceReviewBatchService({
        db: isolated.db,
        now,
        finance: f.finance,
        transactionBudgetMs: 1_000,
      });
      expect(
        (await service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
      ).toBe("completed");
      expect((await isolated.pool.query(settingsSql)).rows).toEqual(before.rows);
    } finally {
      await isolated.close();
    }
  });
  it("recovers a real PostgreSQL transaction_timeout despite rollback masking 25P04", async () => {
    const f = await fixture(3);
    const run = await f.service.preview(f.input, f.context);
    const isolated = createDatabaseClient({
      connectionString: container.getConnectionUri(),
      max: 1,
    });
    try {
      const initialSession = await isolated.pool.query("SELECT pg_backend_pid() AS pid");
      let calls = 0;
      let observedCode: unknown;
      let rollbackFailure: unknown;
      const slow = createFinanceReviewBatchService({
        db: isolated.db,
        now,
        transactionBudgetMs: 3_000,
        finance: {
          ...f.finance,
          async applyCategorizations(...args) {
            calls++;
            if (calls === 2) {
              const tx = required(args[2]);
              // Use the production pre-BEGIN session setup. Every statement stays
              // below its 1500ms statement timeout, but the sequence crosses the
              // real 3s server transaction deadline after real writer effects.
              // Allow normal writer/setup work room under parallel DB suites. On a
              // loaded runner the deadline can already pass inside the writer itself,
              // so the writer runs inside the same observation as the sleeps.
              // Few long sleeps, not many short ones: a deadline that passes between two
              // statements closes the connection, and the next one fails without a code.
              try {
                await f.finance.applyCategorizations(...args);
                for (let step = 0; step < 6; step++) await tx.execute(sql`SELECT pg_sleep(1)`);
              } catch (error) {
                let cause: unknown = error;
                while (typeof cause === "object" && cause !== null) {
                  if ("code" in cause) {
                    observedCode = cause.code;
                    break;
                  }
                  cause = "cause" in cause ? cause.cause : null;
                }
                try {
                  await tx.execute(sql`rollback to savepoint sp1`);
                } catch (rollbackError) {
                  rollbackFailure = rollbackError;
                }
                throw error;
              }
              throw new Error("PostgreSQL did not enforce the transaction timeout");
            }
            return f.finance.applyCategorizations(...args);
          },
        },
      });
      const partial = await slow.execute(run.id, { fingerprint: run.fingerprint }, f.context);
      expect(calls, JSON.stringify(partial)).toBe(2);
      expect(observedCode).toBe("25P04");
      const recoveredSession = await isolated.pool.query(
        "SELECT pg_backend_pid() AS pid, current_setting('transaction_timeout') AS timeout",
      );
      expect(recoveredSession.rows[0]?.pid).not.toBe(initialSession.rows[0]?.pid);
      expect(recoveredSession.rows[0]?.timeout).toBe("0");
      // A real rollback on the terminated session fails too; Drizzle performs
      // the same rollback internally, which must not hide the observed 25P04.
      expect(rollbackFailure).toMatchObject({ query: "rollback to savepoint sp1" });
      expect(calls).toBe(2);
      expect(partial).toMatchObject({ status: "in_progress", pendingCount: 2 });
      expect(partial.outcomes).toEqual([expect.objectContaining({ index: 0, status: "applied" })]);
      // Read durable state on a new transaction/connection: no optimistic receipt or
      // classification/audit from the terminated writer may survive.
      expect(await f.service.get(run.id, f.context)).toEqual(partial);
      for (const [index, decision] of f.decisions.entries())
        expect((await transaction(decision.transactionId))?.needsReview).toBe(index !== 0);
      const classifications = () =>
        database.db
          .select()
          .from(financeClassificationDecisions)
          .where(eq(financeClassificationDecisions.userId, f.userId));
      const audits = () =>
        database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId));
      expect(await classifications()).toEqual([
        expect.objectContaining({ transactionId: required(f.decisions[0]).transactionId }),
      ]);
      expect(await audits()).toEqual([
        expect.objectContaining({
          entityId: required(f.decisions[0]).transactionId,
          action: "finance.transaction_categorized",
        }),
      ]);
      const resumed = createFinanceReviewBatchService({ db: database.db, now, finance: f.finance });
      const completed = await resumed.execute(run.id, { fingerprint: run.fingerprint }, f.context);
      expect(completed).toMatchObject({ status: "completed", pendingCount: 0 });
      expect(completed.outcomes.map((outcome) => outcome.status)).toEqual([
        "applied",
        "applied",
        "applied",
      ]);
      expect(await resumed.execute(run.id, { fingerprint: run.fingerprint }, f.context)).toEqual(
        completed,
      );
      expect(await classifications()).toHaveLength(3);
      expect(await audits()).toHaveLength(3);
    } finally {
      await isolated.close();
    }
  });
  it.each(["deadline", "disconnect"] as const)(
    "discards a late pool checkout after %s without starting work",
    async (reason) => {
      const f = await fixture();
      const run = await f.service.preview(f.input, f.context);
      let release!: () => void;
      const hold = new Promise<void>((resolve) => {
        release = resolve;
      });
      let acquisition: Promise<PoolClient> | undefined;
      let discarded = false;
      const controller = new AbortController();
      const delayedPool = new Proxy(database.pool, {
        get(target, key) {
          if (key !== "connect") return Reflect.get(target, key);
          return () => {
            acquisition = hold.then(async () => {
              const client = await target.connect();
              const releaseClient = client.release.bind(client);
              client.release = (destroy) => {
                discarded = destroy === true;
                releaseClient(destroy);
              };
              return client;
            });
            return acquisition;
          };
        },
      });
      const delayedDb = new Proxy(database.db, {
        get(target, key, receiver) {
          return key === "$client" ? delayedPool : Reflect.get(target, key, receiver);
        },
      });
      const bounded = createFinanceReviewBatchService({
        db: delayedDb,
        now,
        finance: f.finance,
        executionBudgetMs: reason === "deadline" ? 20 : 45_000,
      });
      const execution = bounded.execute(
        run.id,
        { fingerprint: run.fingerprint },
        { ...f.context, signal: controller.signal },
      );
      if (reason === "disconnect") controller.abort();
      await expect(execution).rejects.toMatchObject({ code: "service_unavailable" });
      release();
      await acquisition;
      // The delayed checkout is released/discarded without starting a transaction.
      expect(discarded).toBe(true);
      expect((await f.service.get(run.id, f.context)).outcomes).toEqual([]);
      expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
      expect(
        (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
      ).toBe("completed");
    },
  );
  it("bounds lock contention and leaves the interrupted item pending", async () => {
    const f = await fixture(2);
    const run = await f.service.preview(f.input, f.context);
    let release!: () => void;
    let locked!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const blocker = database.db.transaction(async (tx) => {
      await tx
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, required(f.decisions[0]).transactionId))
        .for("update");
      locked();
      await hold;
    });
    await ready;
    try {
      const bounded = createFinanceReviewBatchService({
        db: database.db,
        now,
        finance: f.finance,
        executionBudgetMs: 1_000,
      });
      const partial = await bounded.execute(run.id, { fingerprint: run.fingerprint }, f.context);
      expect(partial).toMatchObject({ pendingCount: 2, outcomes: [] });
    } finally {
      release();
      await blocker;
    }
    expect(
      (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
    ).toBe("completed");
  }, 15000);
  it("persists exact preview without ledger effects, resumes bounded work and replays once", async () => {
    const f = await fixture(12);
    const preview = await f.service.preview(f.input, f.context);
    expect(preview).toMatchObject({
      status: "previewed",
      pendingCount: 12,
      decisions: f.decisions,
    });
    expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
    expect(await f.service.preview(f.input, f.context)).toEqual(preview);
    await expect(
      f.service.preview({ ...f.input, decisions: f.decisions.slice(0, 1) }, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      f.service.execute(preview.id, { fingerprint: `sha256:${"0".repeat(64)}` }, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
    const partial = await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint },
      f.context,
    );
    expect(partial).toMatchObject({ status: "in_progress", pendingCount: 2 });
    const freshService = createFinanceReviewBatchService({
      db: database.db,
      now,
      finance: f.finance,
    });
    expect((await freshService.list(f.context))[0]?.id).toBe(preview.id);
    const completed = await freshService.execute(
      preview.id,
      { fingerprint: preview.fingerprint },
      f.context,
    );
    expect(completed).toMatchObject({ status: "completed", pendingCount: 0 });
    expect(
      await freshService.execute(preview.id, { fingerprint: preview.fingerprint }, f.context),
    ).toEqual(completed);
    expect(
      await database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.userId, f.userId)),
    ).toHaveLength(12);
  });
  it("rolls back unexpected writer failure and resumes without duplicate effects", async () => {
    const f = await fixture();
    const preview = await f.service.preview(f.input, f.context);
    const failing = createFinanceReviewBatchService({
      db: database.db,
      now,
      finance: {
        ...f.finance,
        async applyCategorizations(...args) {
          await f.finance.applyCategorizations(...args);
          throw new Error("simulated process loss before receipt");
        },
      },
    });
    await expect(
      failing.execute(preview.id, { fingerprint: preview.fingerprint }, f.context),
    ).rejects.toThrow("simulated process loss");
    expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
    expect((await f.service.get(preview.id, f.context)).outcomes).toEqual([]);
    expect(
      await database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.userId, f.userId)),
    ).toHaveLength(0);
    expect(
      (await f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.context)).status,
    ).toBe("completed");
  });
  it("fails stale transactions independently and preserves their edits", async () => {
    const f = await fixture(2);
    const preview = await f.service.preview(f.input, f.context);
    await database.db
      .update(financeTransactions)
      .set({ notes: "Concurrent edit", updatedAt: now() })
      .where(eq(financeTransactions.id, required(f.decisions[0]).transactionId));
    const run = await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint },
      f.context,
    );
    expect(run.status).toBe("completed_with_exceptions");
    expect(run.outcomes.map((item) => item.status)).toEqual(["failed", "applied"]);
    expect(run.outcomes[0]).toMatchObject({ error: { code: "conflict" }, recovery: "new_preview" });
    expect(await transaction(required(f.decisions[0]).transactionId)).toMatchObject({
      needsReview: true,
      notes: "Concurrent edit",
    });
    expect(
      await f.service.execute(preview.id, { fingerprint: preview.fingerprint }, f.context),
    ).toEqual(run);
  });
  it("revision-checks review rows independently and uses the same transaction for defer", async () => {
    const f = await fixture(2, true);
    const first = required(f.decisions[0]);
    const second = required(f.decisions[1]);
    if (first.kind !== "review" || second.kind !== "review") throw new Error("fixture");
    second.action = "defer";
    const preview = await f.service.preview(f.input, f.context);
    await database.db
      .update(financeReviewCases)
      .set({ rationale: "new evidence", updatedAt: now() })
      .where(eq(financeReviewCases.id, first.reviewId));
    const run = await f.service.execute(
      preview.id,
      { fingerprint: preview.fingerprint },
      f.context,
    );
    expect(run.outcomes.map((item) => item.status)).toEqual(["failed", "deferred"]);
    expect(run.status).toBe("completed_with_exceptions");
    expect(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, second.reviewId),
      }),
    ).toMatchObject({ status: "deferred" });
  });
  it("atomically rolls back review resolution and defer receipts on writer loss", async () => {
    for (const action of ["recategorize", "defer"] as const) {
      const f = await fixture(1, true);
      const decision = required(f.decisions[0]);
      if (decision.kind !== "review") throw new Error("fixture");
      decision.action = action;
      const preview = await f.service.preview(f.input, f.context);
      const failing = createFinanceReviewBatchService({
        db: database.db,
        now,
        finance: {
          ...f.finance,
          async resolveReview(...args) {
            await f.finance.resolveReview(...args);
            throw new Error("lost before outcome");
          },
        },
      });
      await expect(
        failing.execute(preview.id, { fingerprint: preview.fingerprint }, f.context),
      ).rejects.toThrow("lost before outcome");
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, decision.reviewId),
        }),
      ).toMatchObject({ status: "open" });
      expect((await f.service.get(preview.id, f.context)).outcomes).toEqual([]);
      expect(
        await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId)),
      ).toHaveLength(0);
    }
  });
  it("serializes concurrent duplicate execution and different runs for one transaction", async () => {
    const f = await fixture();
    const run = await f.service.preview(f.input, f.context);
    const other = await f.service.preview({ ...f.input, idempotencyKey: randomUUID() }, f.context);
    const results = await Promise.all([
      f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context),
      f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context),
      f.service.execute(other.id, { fingerprint: other.fingerprint }, f.context),
    ]);
    expect(results[0]?.outcomes).toEqual(results[1]?.outcomes);
    expect([results[0]?.outcomes[0]?.status, results[2]?.outcomes[0]?.status].sort()).toEqual([
      "applied",
      "failed",
    ]);
    expect(
      await database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.userId, f.userId)),
    ).toHaveLength(1);
    // Two concurrent executions wait on each other's row locks; a loaded runner needs more than 5s.
  }, 15000);
  it("persists exact owner approval and resumes bounded work after the request is gone", async () => {
    const f = await fixture(12);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    expect(approval).toMatchObject({ batchId: run.id, state: "pending" });
    expect(
      await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context),
    ).toEqual(approval);
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(12);
    await f.service.processApproved();
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(2);
    // A freshly composed service continues the persisted approval, not an in-memory promise.
    const resumed = createFinanceReviewBatchService({ db: database.db, now, finance: f.finance });
    await resumed.processApproved();
    expect((await resumed.get(run.id, f.context)).pendingCount).toBe(0);
    expect(await resumed.getContinuation(run.id, f.context)).toMatchObject({ state: "completed" });
    await resumed.processApproved();
    expect((await resumed.get(run.id, f.context)).outcomes).toHaveLength(12);
    expect(
      await database.db
        .select()
        .from(financeChatMessages)
        .where(eq(financeChatMessages.userId, f.userId)),
    ).toEqual([
      expect.objectContaining({ text: "Batch finished: 12 changes applied.", authorKind: "agent" }),
    ]);
    expect(
      await database.db
        .select()
        .from(nativePushEvents)
        .where(eq(nativePushEvents.userId, f.userId)),
    ).toHaveLength(1);
  });
  it("returns one approval idempotently when duplicate approvals race", async () => {
    const f = await fixture(2);
    const run = await f.service.preview(f.input, f.context);
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, (_, index) =>
        f.service.approveForContinuation(
          run.id,
          { fingerprint: run.fingerprint },
          { ...f.context, requestId: `race-${index}` },
        ),
      ),
    );
    expect(results.filter((result) => result.status === "rejected")).toEqual([]);
    const approvals = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    expect(new Set(approvals.map((approval) => approval.id)).size).toBe(1);
    expect(approvals[0]).toMatchObject({ batchId: run.id, state: "pending" });
    expect(
      await database.db
        .select()
        .from(financeReviewBatchApprovals)
        .where(eq(financeReviewBatchApprovals.batchId, run.id)),
    ).toHaveLength(1);
    // The worker claims approvals across owners; never leave this one for a later test.
    await f.service.cancelContinuation(run.id, f.context);
    // Only the request that created the approval records the owner's attestation.
    expect(
      (await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId))).filter(
        (event) => event.action === "finance_review_batch.approved",
      ),
    ).toHaveLength(1);
  });
  it("keeps duplicate approvals idempotent without relying on a caller's row locks", async () => {
    const f = await fixture(2);
    const run = await f.service.preview(f.input, f.context);
    const racers = 4;
    let arrived = 0;
    let release: () => void = () => {};
    const everyoneArrived = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Unlike the composed service, these dependencies take no owner or batch lock, so
    // every request reads "no approval yet" before any of them inserts.
    const approvals = (fingerprint: string, gate: boolean) =>
      createFinanceBatchApprovalService({
        db: database.db,
        now,
        authorize: async () => {},
        find: async () => {
          if (gate && ++arrived === racers) release();
          if (gate) await everyoneArrived;
          return { id: run.id, fingerprint };
        },
        execute: async () => {
          throw new Error("Approval never executes inline.");
        },
      });
    const service = approvals(run.fingerprint, true);
    const results = await Promise.allSettled(
      Array.from({ length: racers }, (_, index) =>
        service.approveForContinuation(
          run.id,
          { fingerprint: run.fingerprint },
          { ...f.context, requestId: `unlocked-race-${index}` },
        ),
      ),
    );
    expect(results.filter((result) => result.status === "rejected")).toEqual([]);
    const ids = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.id] : [],
    );
    expect(new Set(ids).size).toBe(1);
    expect(
      await database.db
        .select()
        .from(financeReviewBatchApprovals)
        .where(eq(financeReviewBatchApprovals.batchId, run.id)),
    ).toHaveLength(1);
    // The same batch presented under a different fingerprint is a typed conflict.
    const changed = `sha256:${"f".repeat(64)}`;
    await expect(
      approvals(changed, false).approveForContinuation(run.id, { fingerprint: changed }, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
    // The worker claims approvals across owners; never leave this one for a later test.
    await f.service.cancelContinuation(run.id, f.context);
  });
  it("approves a batch saved in the earlier bare-decision manifest format", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    await database.db
      .update(financeReviewBatchRuns)
      .set({ manifest: f.decisions })
      .where(eq(financeReviewBatchRuns.id, run.id));
    expect(
      await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context),
    ).toMatchObject({ batchId: run.id, state: "pending" });
    await f.service.cancelContinuation(run.id, f.context);
  });
  it("counts an unexpected failure while recording an attempt and keeps the approval retryable", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    const worker = createFinanceBatchApprovalService({
      db: database.db,
      now,
      authorize: async () => {},
      find: async () => ({ id: run.id, fingerprint: run.fingerprint }),
      // The saved receipt becomes unreadable before the attempt's result is recorded.
      execute: async () => {
        await database.db
          .update(financeReviewBatchRuns)
          .set({ outcomes: [{ unreadable: true }] })
          .where(eq(financeReviewBatchRuns.id, run.id));
        return {} as never;
      },
    });
    await expect(worker.processApproved()).rejects.toBeDefined();
    expect(
      (
        await database.db
          .select()
          .from(financeReviewBatchApprovals)
          .where(eq(financeReviewBatchApprovals.id, approval.id))
      )[0],
    ).toMatchObject({
      state: "pending",
      failures: 1,
      failureCode: "reconciliation_failed",
      claimId: null,
      leaseUntil: null,
    });
    await database.db
      .update(financeReviewBatchRuns)
      .set({ outcomes: [] })
      .where(eq(financeReviewBatchRuns.id, run.id));
    await f.service.cancelContinuation(run.id, f.context);
  });
  it("lists only the caller's own batches, newest first, and nothing for a new owner", async () => {
    const f = await fixture(1);
    const preparer = await agent(f.userId);
    const stranger = await fixture(1);
    expect(await f.service.list(f.context)).toEqual([]);
    const mine = await f.service.preview(f.input, f.context);
    const agents = await f.service.preview({ ...f.input, idempotencyKey: randomUUID() }, preparer);
    // The owner sees every batch on the account; an agent sees only what it prepared.
    expect((await f.service.list(f.context)).map((run) => run.id).sort()).toEqual(
      [mine.id, agents.id].sort(),
    );
    expect((await f.service.list(preparer)).map((run) => run.id)).toEqual([agents.id]);
    expect(await f.service.list(preparer, { limit: 1 })).toHaveLength(1);
    expect(await f.service.list(stranger.context)).toEqual([]);
    expect((await f.service.list(f.context)).every((run) => run.declinedAt === null)).toBe(true);
  });
  it("returns the same cancelled approval when cancelled twice", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context);
    const cancelled = await f.service.cancelContinuation(run.id, f.context);
    expect(cancelled).toMatchObject({ state: "cancelled", recovery: "new_preview" });
    expect(await f.service.cancelContinuation(run.id, f.context)).toEqual(cancelled);
    expect(
      (await database.db.select().from(auditEvents).where(eq(auditEvents.userId, f.userId))).filter(
        (event) => event.action === "finance_review_batch.cancelled",
      ),
    ).toHaveLength(1);
    const unapproved = await f.service.preview(
      { ...f.input, idempotencyKey: randomUUID() },
      f.context,
    );
    await expect(f.service.cancelContinuation(unapproved.id, f.context)).rejects.toMatchObject({
      code: "not_found",
    });
  });
  it("does not overwrite a cancellation that lands while an approved attempt is executing", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    const worker = createFinanceBatchApprovalService({
      db: database.db,
      now,
      authorize: async () => {},
      find: async () => ({ id: run.id, fingerprint: run.fingerprint }),
      // The owner cancels after the attempt started and before its result is recorded.
      execute: async () => {
        await database.db
          .update(financeReviewBatchApprovals)
          .set({ state: "cancelled", claimId: null, leaseUntil: null })
          .where(eq(financeReviewBatchApprovals.id, approval.id));
        return f.service.get(run.id, f.context);
      },
    });
    expect(await worker.processApproved()).toEqual({ inspected: 1 });
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "cancelled",
      failureCode: null,
    });
    expect(
      await database.db
        .select()
        .from(financeChatMessages)
        .where(eq(financeChatMessages.userId, f.userId)),
    ).toEqual([]);
  });
  it("stops remaining owner-approved effects when the originating preparation grant is revoked", async () => {
    const f = await fixture(12);
    const origin = await agent(f.userId, false);
    const run = await f.service.preview(f.input, origin);
    await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context);
    await f.service.processApproved();
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(2);
    await database.db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, origin.principal.actorId));
    await f.service.processApproved();
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(2);
    expect(
      (await f.service.get(run.id, f.context)).outcomes.filter((row) => row.status === "applied"),
    ).toHaveLength(10);
  });
  it.each([1, 2])(
    "reconciles %i committed effects after process loss across approval expiry",
    async (appliedCount) => {
      const f = await fixture(2);
      const run = await f.service.preview(f.input, f.context);
      const approval = await f.service.approveForContinuation(
        run.id,
        { fingerprint: run.fingerprint },
        f.context,
      );
      // Effects survived; the worker did not save its final approval/Chat transition.
      await f.service.execute(
        run.id,
        { fingerprint: run.fingerprint, limit: appliedCount },
        f.context,
      );
      await database.db
        .update(financeReviewBatchApprovals)
        .set({ approvedAt: new Date(now().getTime() - 1000), expiresAt: now() })
        .where(eq(financeReviewBatchApprovals.id, approval.id));
      await f.service.processApproved();
      await f.service.processApproved();
      expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
        state: appliedCount === 2 ? "completed" : "expired",
      });
      const audits = await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.entityId, run.id));
      expect(
        audits.find((row) => row.action.startsWith("finance_review_batch.continuation_"))?.after,
      ).toMatchObject({ applied: appliedCount, remaining: 2 - appliedCount });
      expect(
        await database.db
          .select()
          .from(nativePushEvents)
          .where(eq(nativePushEvents.userId, f.userId)),
      ).toHaveLength(1);
    },
  );
  it("expires approval without effects and reports the saved recovery once", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    await database.db
      .update(financeReviewBatchApprovals)
      .set({ approvedAt: new Date(now().getTime() - 1000), expiresAt: now() })
      .where(eq(financeReviewBatchApprovals.id, approval.id));
    await f.service.processApproved();
    await f.service.processApproved();
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(1);
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "expired",
      recovery: "new_preview",
    });
    expect(
      await database.db
        .select()
        .from(nativePushEvents)
        .where(eq(nativePushEvents.userId, f.userId)),
    ).toHaveLength(1);
  });
  it("bounds unexpected continuation retries and keeps unsaved effects pending", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    const failure = vi
      .spyOn(f.finance, "applyCategorizations")
      .mockRejectedValue(new Error("Synthetic execution failure"));
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        await database.db
          .update(financeReviewBatchApprovals)
          .set({ nextAttemptAt: now() })
          .where(eq(financeReviewBatchApprovals.id, approval.id));
        await f.service.processApproved();
      }
      expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
        state: "blocked",
        attempts: 3,
        failureCode: "execution_failed",
      });
      expect((await f.service.get(run.id, f.context)).pendingCount).toBe(1);
      expect(
        await database.db
          .select()
          .from(nativePushEvents)
          .where(eq(nativePushEvents.userId, f.userId)),
      ).toHaveLength(1);
    } finally {
      failure.mockRestore();
    }
  });
  it("counts a failed reconciliation toward the retry bound instead of re-claiming it forever", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    // The saved receipt no longer matches the approval, so reconciliation itself throws.
    await database.db
      .update(financeReviewBatchRuns)
      .set({ fingerprint: `sha256:${"e".repeat(64)}` })
      .where(eq(financeReviewBatchRuns.id, run.id));
    const saved = async () =>
      required(
        (
          await database.db
            .select()
            .from(financeReviewBatchApprovals)
            .where(eq(financeReviewBatchApprovals.id, approval.id))
        )[0],
      );
    for (let attempt = 1; attempt <= 3; attempt++) {
      await database.db
        .update(financeReviewBatchApprovals)
        .set({ nextAttemptAt: now() })
        .where(eq(financeReviewBatchApprovals.id, approval.id));
      await expect(f.service.processApproved()).rejects.toMatchObject({ code: "conflict" });
      expect(await saved()).toMatchObject({
        state: attempt < 3 ? "pending" : "blocked",
        failures: attempt,
        failureCode: "reconciliation_conflict",
        claimId: null,
        leaseUntil: null,
      });
    }
    // Terminal: even when due again it is never claimed.
    await database.db
      .update(financeReviewBatchApprovals)
      .set({ nextAttemptAt: now() })
      .where(eq(financeReviewBatchApprovals.id, approval.id));
    expect(await f.service.processApproved()).toEqual({ inspected: 0 });
    expect(await saved()).toMatchObject({ state: "blocked", attempts: 3 });
  });
  it("recovers an expired worker lease but rejects changed source evidence with an honest result", async () => {
    const f = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    await database.db
      .update(financeReviewBatchApprovals)
      .set({ state: "running", claimId: randomUUID(), leaseUntil: new Date(now().getTime() - 1) })
      .where(eq(financeReviewBatchApprovals.id, approval.id));
    await database.db
      .update(financeTransactions)
      .set({ amount: 9900, updatedAt: new Date(now().getTime() + 1000) })
      .where(eq(financeTransactions.id, required(f.decisions[0]).transactionId));
    await f.service.processApproved();
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "completed_with_exceptions",
    });
    expect((await f.service.get(run.id, f.context)).outcomes[0]?.status).toBe("failed");
    expect(
      await database.db
        .select()
        .from(financeChatMessages)
        .where(eq(financeChatMessages.userId, f.userId)),
    ).toEqual([
      expect.objectContaining({ text: "Batch finished: 0 changes applied; 1 needs another look." }),
    ]);
    await f.service.cancelContinuation(run.id, f.context);
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "cancelled",
    });
  });
  it("keeps approvals private and does not pick up an unexpired worker lease", async () => {
    const f = await fixture(1),
      other = await fixture(1);
    const run = await f.service.preview(f.input, f.context);
    expect(await f.service.getContinuation(run.id, f.context)).toBeNull();
    await expect(f.service.cancelContinuation(run.id, f.context)).rejects.toMatchObject({
      code: "not_found",
    });
    const approval = await f.service.approveForContinuation(
      run.id,
      { fingerprint: run.fingerprint },
      f.context,
    );
    await expect(other.service.getContinuation(run.id, other.context)).rejects.toMatchObject({
      code: "not_found",
    });
    await database.db
      .update(financeReviewBatchApprovals)
      .set({
        state: "running",
        claimId: randomUUID(),
        leaseUntil: new Date(now().getTime() + 120000),
      })
      .where(eq(financeReviewBatchApprovals.id, approval.id));
    expect(await f.service.processApproved()).toEqual({ inspected: 0 });
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(1);
    await f.service.cancelContinuation(run.id, f.context);
  });
  it("never accepts agent approval and cancels queued work without applying it", async () => {
    const f = await fixture(1);
    const agentContext = await agent(f.userId, false);
    const run = await f.service.preview(f.input, agentContext);
    await expect(
      f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      f.service.approveForContinuation(
        run.id,
        { fingerprint: `sha256:${"0".repeat(64)}` },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await f.service.approveForContinuation(run.id, { fingerprint: run.fingerprint }, f.context);
    await f.service.cancelContinuation(run.id, f.context);
    await f.service.processApproved();
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(1);
    expect(await f.service.getContinuation(run.id, f.context)).toMatchObject({
      state: "cancelled",
    });
  });
  it("allows the owner to discover and execute an agent preview with human audit attribution", async () => {
    const f = await fixture(1, true);
    const agentContext = await agent(f.userId, false);
    const run = await f.service.preview(f.input, agentContext);
    expect((await f.service.list(f.context))[0]?.id).toBe(run.id);
    expect((await f.service.get(run.id, f.context)).id).toBe(run.id);
    expect(
      (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).status,
    ).toBe("completed");
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.userId, f.userId));
    expect(audits.length).toBeGreaterThan(0);
    expect(audits.every((event) => event.actorType === "user" && event.actorId === f.userId)).toBe(
      true,
    );
    const stored = await database.db.query.financeReviewBatchRuns.findFirst({
      where: eq(financeReviewBatchRuns.id, run.id),
    });
    expect(stored?.actorId).toBe(agentContext.principal.actorId);
  });
  it("denies wrong-owner access and agent/connection substitution", async () => {
    const f = await fixture();
    const agentContext = await agent(f.userId);
    const run = await f.service.preview(f.input, agentContext);
    const other = await fixture();
    const otherAgent = await agent(f.userId);
    for (const context of [other.context, otherAgent]) {
      expect(await f.service.list(context)).toEqual([]);
      await expect(f.service.get(run.id, context)).rejects.toMatchObject({ code: "not_found" });
      await expect(
        f.service.execute(run.id, { fingerprint: run.fingerprint }, context),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    await expect(
      f.service.get(run.id, {
        ...agentContext,
        principal: { ...agentContext.principal, authorizationConnectionId: randomUUID() },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
  it("rechecks execution permission, owner policy, revocation and expiry after preview", async () => {
    const f = await fixture();
    const agentContext = await agent(f.userId, false);
    const run = await f.service.preview(f.input, agentContext);
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    const scopes = ["finances:read", "finances:write", "finances:execute"] as const;
    agentContext.principal.scopes = new Set(scopes);
    await database.db
      .update(accessTokens)
      .set({ scopes: [...scopes] })
      .where(eq(accessTokens.id, agentContext.principal.actorId));
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, f.userId));
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: true })
      .where(eq(executionPolicySettings.userId, f.userId));
    await database.db
      .update(accessTokens)
      .set({ expiresAt: stamp })
      .where(eq(accessTokens.id, agentContext.principal.actorId));
    await expect(f.service.get(run.id, agentContext)).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(accessTokens)
      .set({ expiresAt: null, revokedAt: now() })
      .where(eq(accessTokens.id, agentContext.principal.actorId));
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await f.service.get(run.id, f.context)).pendingCount).toBe(1);
  });
  it("retains agent proposal policy even with execution scope and supplied confidence", async () => {
    const f = await fixture();
    const context = await agent(f.userId);
    const run = await f.service.preview(f.input, context);
    const executed = await f.service.execute(run.id, { fingerprint: run.fingerprint }, context);
    expect(executed.status).toBe("completed_with_exceptions");
    expect(executed.outcomes[0]?.status).not.toBe("applied");
    expect((await transaction(required(f.decisions[0]).transactionId))?.needsReview).toBe(true);
  });
  it("rejects blind dismissal, learning, missing evidence, duplicates and oversized inputs", async () => {
    const f = await fixture();
    const decision = required(f.decisions[0]);
    for (const decisions of [
      [{ ...decision, evidence: " " }],
      [{ ...decision, learnMerchant: "always" }],
      [{ ...decision, action: "dismiss" }],
      [decision, decision],
      Array.from({ length: 101 }, () => decision),
      [],
    ])
      expect(
        previewFinanceReviewBatchInputSchema.safeParse({ ...f.input, decisions }).success,
      ).toBe(false);
    const run = await f.service.preview(f.input, f.context);
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint, limit: 11 }, f.context),
    ).rejects.toThrow();
    await expect(f.service.list(f.context, { limit: 51 })).rejects.toThrow();
  });
  it("does not route an ambiguous transfer through ordinary categorization", async () => {
    const f = await fixture();
    await database.db.insert(financeReviewCases).values({
      userId: f.userId,
      transactionId: required(f.decisions[0]).transactionId,
      reason: "possible_transfer",
      updatedAt: stamp,
    });
    await expect(f.service.preview(f.input, f.context)).rejects.toMatchObject({
      code: "invalid_request",
    });
  });
  it("replays concurrent previews once and rejects foreign-owner manifest targets", async () => {
    const f = await fixture();
    const [first, second] = await Promise.all([
      f.service.preview(f.input, f.context),
      f.service.preview(f.input, f.context),
    ]);
    expect(first.id).toBe(second.id);
    expect(await f.service.list(f.context)).toHaveLength(1);
    const other = await fixture();
    await expect(
      f.service.preview(
        { ...f.input, idempotencyKey: randomUUID(), decisions: other.decisions },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      f.service.preview(
        {
          ...f.input,
          idempotencyKey: randomUUID(),
          decisions: [
            {
              ...required(f.decisions[0]),
              categoryId: required(
                "categoryId" in required(other.decisions[0])
                  ? (
                      other.decisions[0] as Extract<
                        FinanceReviewBatchDecision,
                        { kind: "categorization" }
                      >
                    ).categoryId
                  : undefined,
              ),
            },
          ],
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await f.service.list(f.context)).toHaveLength(1);
  });
  it("checks persisted scopes even when the caller retains a stale authenticated principal", async () => {
    const f = await fixture();
    const context = await agent(f.userId);
    const run = await f.service.preview(f.input, context);
    await database.db
      .update(accessTokens)
      .set({ scopes: ["finances:read", "finances:write"] })
      .where(eq(accessTokens.id, context.principal.actorId));
    await expect(
      f.service.execute(run.id, { fingerprint: run.fingerprint }, context),
    ).rejects.toMatchObject({ code: "forbidden" });
    await database.db
      .update(accessTokens)
      .set({ scopes: ["finances:read"] })
      .where(eq(accessTokens.id, context.principal.actorId));
    await expect(f.service.preview(f.input, context)).rejects.toMatchObject({ code: "forbidden" });
    expect((await f.service.get(run.id, context)).pendingCount).toBe(1);
  });
  it("resolves only the explicit owned case and preserves duplicate/reimbursement cases and flags", async () => {
    const f = await fixture(1, true);
    const decision = required(f.decisions[0]);
    if (decision.kind !== "review") throw new Error("fixture");
    const foreign = await fixture();
    const siblings = [
      { id: randomUUID(), userId: f.userId, reason: "possible_duplicate" as const },
      { id: randomUUID(), userId: f.userId, reason: "possible_reimbursement" as const },
      { id: randomUUID(), userId: foreign.userId, reason: "low_confidence" as const },
    ];
    await database.db.insert(financeReviewCases).values(
      siblings.map((row) => ({
        ...row,
        transactionId: decision.transactionId,
        updatedAt: stamp,
      })),
    );
    const run = await f.service.preview(f.input, f.context);
    const result = await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(result.outcomes[0]?.status).toBe("applied");
    expect(await transaction(decision.transactionId)).toMatchObject({ needsReview: true });
    expect(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, decision.reviewId),
      }),
    ).toMatchObject({ status: "resolved" });
    for (const row of siblings)
      expect(
        await database.db.query.financeReviewCases.findFirst({
          where: eq(financeReviewCases.id, row.id),
        }),
      ).toMatchObject({ status: "open", contextualRevision: 1n, updatedAt: stamp });
  });
  it("ordinary categorization leaves all existing cases and their outstanding flags intact", async () => {
    const f = await fixture();
    const decision = required(f.decisions[0]);
    const reviewId = randomUUID();
    await database.db.insert(financeReviewCases).values({
      id: reviewId,
      userId: f.userId,
      transactionId: decision.transactionId,
      reason: "possible_duplicate",
      updatedAt: stamp,
    });
    const run = await f.service.preview(f.input, f.context);
    await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
    expect(await transaction(decision.transactionId)).toMatchObject({ needsReview: true });
    expect(
      await database.db.query.financeReviewCases.findFirst({
        where: eq(financeReviewCases.id, reviewId),
      }),
    ).toMatchObject({ status: "open", contextualRevision: 1n });
  });
  it("rejects timestamp-only manifests rather than guessing missing generations", async () => {
    const f = await fixture(1, true);
    const decision = required(f.decisions[0]);
    for (const field of [
      "expectedTransactionRevision",
      "expectedReviewRevision",
      "expectedActionRevision",
    ]) {
      const incomplete = { ...decision } as Record<string, unknown>;
      delete incomplete[field];
      await expect(
        f.service.preview({ ...f.input, decisions: [incomplete] }, f.context),
      ).rejects.toThrow();
    }
  });
  it("rejects transaction and review changes with identical timestamps", async () => {
    for (const change of ["transaction", "review"] as const) {
      const f = await fixture(1, true);
      const decision = required(f.decisions[0]);
      if (decision.kind !== "review") throw new Error("fixture");
      const run = await f.service.preview(f.input, f.context);
      if (change === "transaction")
        await database.db
          .update(financeTransactions)
          .set({ amount: 2000 })
          .where(eq(financeTransactions.id, decision.transactionId));
      else
        await database.db
          .update(financeReviewCases)
          .set({ rationale: "New review evidence" })
          .where(eq(financeReviewCases.id, decision.reviewId));
      const result = await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context);
      expect(result.outcomes[0]).toMatchObject({ status: "failed", error: { code: "conflict" } });
      expect((await transaction(decision.transactionId))?.updatedAt).toEqual(stamp);
      expect((await transaction(decision.transactionId))?.needsReview).toBe(true);
    }
  });
  it("rejects newly issued review actions whose timestamp is unchanged", async () => {
    const f = await fixture(1, true);
    const decision = required(f.decisions[0]);
    if (decision.kind !== "review") throw new Error("fixture");
    const run = await f.service.preview(f.input, f.context);
    const transition = decideFinanceReviewActionTransition({
      current: { state: "absent" },
      intent: "observe",
      desired: {
        action: {
          version: 1,
          kind: "question",
          answerMode: "free_text",
          purpose: "maintenance_clarification",
        },
        basis: {
          subject: { kind: "transaction", id: decision.transactionId },
          source: { kind: "finance_review_case", id: decision.reviewId },
          reason: "missing_provenance",
          consequence: { kind: "resume_finance_maintenance", target: "same_review_case" },
        },
        work: { domain: "finances", kind: "question", id: decision.reviewId, revision: "2" },
      },
    });
    const issued = issueFinanceReviewAction({
      decision: transition,
      authorityOperationId: randomUUID(),
      requestId: randomUUID(),
      retirementOperationId: null,
      actionRevision: "1",
    });
    if (issued.decision !== "issue") throw new Error("fixture issuance");
    await database.db.transaction(async (tx) => {
      await tx.insert(financeReviewActionRequests).values({
        id: issued.request.requestId,
        userId: f.userId,
        reviewCaseId: decision.reviewId,
        authorityOperationId: issued.request.authorityOperationId,
        actionRevision: 1n,
        request: issued.request,
        prompt: "What was this purchase?",
      });
      await tx
        .update(financeReviewCases)
        .set({ humanAction: { state: "open", request: issued.request } })
        .where(eq(financeReviewCases.id, decision.reviewId));
    });
    const changed = await database.db.query.financeReviewCases.findFirst({
      where: eq(financeReviewCases.id, decision.reviewId),
    });
    expect(changed).toMatchObject({ contextualRevision: 2n, actionRevision: 1n, updatedAt: stamp });
    expect(
      (await f.service.execute(run.id, { fingerprint: run.fingerprint }, f.context)).outcomes[0],
    ).toMatchObject({ status: "failed", error: { code: "conflict" } });
    // Even a current work revision cannot waive the separate accepted action generation.
    await expect(
      f.service.preview(
        { idempotencyKey: randomUUID(), decisions: [{ ...decision, expectedReviewRevision: "2" }] },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });
});
