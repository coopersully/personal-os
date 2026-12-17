import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeEconomicEvents,
  financeProviderItems,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createFinanceAttentionService } from "./attention-service.js";
import { createFinanceOpeningPositionService } from "./opening-position-service.js";

describe.sequential("Finance opening statements", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  async function fixture(provider: "manual" | "paypal" = "manual") {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Opening fixture",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: owner.id,
        institution: "Synthetic",
        name: "Cash",
        provider,
        status: provider === "manual" ? "manual" : "needs_reauth",
        syncState: provider === "manual" ? "current" : "stale",
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10000,
      })
      .returning();
    if (!account) throw new Error("Missing account");
    const principal: Principal = {
      actorType: "user",
      actorId: owner.id,
      userId: owner.id,
      scopes: new Set(["finances:read", "finances:write"]),
    };
    return { context: { principal, requestId: crypto.randomUUID() }, account };
  }
  const service = () =>
    createFinanceOpeningPositionService({
      db: database.db,
      now: () => new Date("2026-11-12T16:00:00Z"),
    });
  it.each(["identity", "account_stale"])(
    "rejects inconsistent connected opening evidence: %s",
    async (problem) => {
      const f = await fixture();
      const at = new Date("2026-11-12T16:00:00Z");
      const [item] = await database.db
        .insert(financeProviderItems)
        .values({
          userId: f.context.principal.userId,
          provider: "plaid",
          providerItemId: "fixture-item",
          encryptedCredentials: { ciphertext: "unused", iv: "unused", tag: "unused", version: 1 },
          syncState: "current",
          lastSyncedAt: at,
        })
        .returning();
      const [account] = await database.db
        .update(financeAccounts)
        .set({
          provider: "plaid",
          status: "connected",
          providerItemRecordId: item?.id,
          providerItemId: problem === "identity" ? "wrong-item" : "fixture-item",
          providerAccountId: "fixture-account",
          providerPersistentAccountId: "fixture-persistent",
          syncState: problem === "account_stale" ? "stale" : "current",
          lastSyncedAt: at,
        })
        .where(eq(financeAccounts.id, f.account.id))
        .returning();
      if (!account) throw new Error("Missing account");
      await service().confirmOpeningStatement(f.context, {
        accountId: account.id,
        month: "2026-11",
        expectedAccountRevision: account.contextualRevision.toString(),
        expectedStatementRevision: 0,
        signedOpeningBalanceCents: 125000,
        idempotencyKey: crypto.randomUUID(),
      });
      expect(
        (await service().readOpeningPosition(f.context.principal.userId, "2026-11")).qualified,
      ).toBe(false);
    },
  );
  it("binds a statement key to its values and refuses stale account or statement revisions", async () => {
    const f = await fixture();
    const input = {
      accountId: f.account.id,
      month: "2026-11",
      expectedAccountRevision: f.account.contextualRevision.toString(),
      expectedStatementRevision: 0,
      signedOpeningBalanceCents: 125000,
      idempotencyKey: crypto.randomUUID(),
    };
    const first = await service().confirmOpeningStatement(f.context, input);
    expect(first).toMatchObject({ revision: 1, signedOpeningBalanceCents: 125000 });
    expect(await service().confirmOpeningStatement(f.context, input)).toEqual(first);
    await expect(
      service().confirmOpeningStatement(f.context, { ...input, signedOpeningBalanceCents: 1 }),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("key") });
    const fresh = () => ({ ...input, idempotencyKey: crypto.randomUUID() });
    // A second writer still holding revision 0 cannot overwrite the saved statement.
    await expect(service().confirmOpeningStatement(f.context, fresh())).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("opening statement changed"),
    });
    await expect(
      service().confirmOpeningStatement(f.context, { ...fresh(), expectedAccountRevision: "999" }),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("Refresh") });
    const revised = await service().confirmOpeningStatement(f.context, {
      ...fresh(),
      expectedStatementRevision: 1,
      signedOpeningBalanceCents: 130000,
    });
    expect(revised).toMatchObject({ revision: 2, signedOpeningBalanceCents: 130000 });
    expect(
      (await service().readOpeningPosition(f.context.principal.userId, "2026-11")).statements.map(
        (statement) => statement.revision,
      ),
    ).toContain(2);
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "EUR" })
      .where(eq(financeAccounts.id, f.account.id));
    await expect(
      service().confirmOpeningStatement(f.context, {
        ...fresh(),
        expectedStatementRevision: 2,
      }),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringContaining("USD") });
  });
  it("reports a missing owner as not found and bounds the planning accounts it reconstructs", async () => {
    const f = await fixture();
    const missing = crypto.randomUUID();
    await expect(service().readOpeningPosition(missing, "2026-11")).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      service().confirmOpeningStatement(
        {
          ...f.context,
          principal: { ...f.context.principal, actorId: missing, userId: missing },
        },
        {
          accountId: f.account.id,
          month: "2026-11",
          expectedAccountRevision: "1",
          expectedStatementRevision: 0,
          signedOpeningBalanceCents: 1,
          idempotencyKey: crypto.randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await database.db.insert(financeAccounts).values(
      Array.from({ length: 100 }, (_, index) => ({
        userId: f.context.principal.userId,
        institution: "Synthetic",
        name: `Extra ${index}`,
        provider: "manual" as const,
        status: "manual" as const,
        includeInPlanning: true,
      })),
    );
    await expect(
      service().readOpeningPosition(f.context.principal.userId, "2026-11"),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("at most 100"),
    });
  });
  it("requires explicit opening evidence instead of assuming today's account balance", async () => {
    const f = await fixture();
    expect(
      await service().readOpeningPosition(f.context.principal.userId, "2026-11"),
    ).toMatchObject({
      qualified: false,
      accounts: [
        {
          accountId: f.account.id,
          name: "Cash",
          accountRevision: f.account.contextualRevision.toString(),
          currencyCode: "USD",
        },
      ],
    });
    const input = {
      accountId: f.account.id,
      month: "2026-11",
      expectedAccountRevision: f.account.contextualRevision.toString(),
      expectedStatementRevision: 0,
      signedOpeningBalanceCents: 125000,
      idempotencyKey: crypto.randomUUID(),
    };
    const statement = await service().confirmOpeningStatement(f.context, input);
    expect(statement).toMatchObject({ signedOpeningBalanceCents: 125000, revision: 1 });
    expect(await service().confirmOpeningStatement(f.context, input)).toEqual(statement);
    expect(
      await service().readOpeningPosition(f.context.principal.userId, "2026-11"),
    ).toMatchObject({ qualified: true, accounts: [{ openingBalanceCents: 125000 }] });
    expect(
      await service().readOpeningPosition(f.context.principal.userId, "2026-12"),
    ).toMatchObject({ qualified: false });
    await database.db
      .update(financeAccounts)
      .set({ balance: 140000, name: "Renamed cash" })
      .where(eq(financeAccounts.id, f.account.id));
    expect(
      await service().readOpeningPosition(f.context.principal.userId, "2026-11"),
    ).toMatchObject({ qualified: true });
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "EUR" })
      .where(eq(financeAccounts.id, f.account.id));
    expect(
      await service().readOpeningPosition(f.context.principal.userId, "2026-11"),
    ).toMatchObject({ qualified: false });
  });
  it("separates old cleanup only after explicit start approval and qualified opening evidence", async () => {
    const f = await fixture();
    await database.db.insert(financeTransactions).values({
      userId: f.context.principal.userId,
      accountId: f.account.id,
      merchant: "Historical fixture",
      amount: 1000,
      direction: "expense",
      transactionDate: "2026-10-20",
      needsReview: true,
    });
    const attention = createFinanceAttentionService({
      db: database.db,
      now: () => new Date("2026-11-12T16:00:00Z"),
    });
    const preview = await attention.previewBudgetStart(f.context, {
      firstMonth: "2026-11",
      expectedPolicyRevision: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    await attention.applyBudgetStart(f.context, {
      previewId: preview.id,
      fingerprint: preview.fingerprint,
    });
    await service().confirmOpeningStatement(f.context, {
      accountId: f.account.id,
      month: "2026-11",
      expectedAccountRevision: f.account.contextualRevision.toString(),
      expectedStatementRevision: 0,
      signedOpeningBalanceCents: 125000,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(await attention.getAttentionSnapshot(f.context.principal.userId)).toMatchObject({
      historicalRecordCount: 1,
      activeTransactionCount: 0,
      budgetReady: false,
      readiness: { openingPositionQualified: true, budgetApproved: false },
    });
    const historical = await database.db.query.financeTransactions.findFirst({
      where: eq(financeTransactions.accountId, f.account.id),
    });
    const [current] = await database.db
      .insert(financeTransactions)
      .values({
        userId: f.context.principal.userId,
        accountId: f.account.id,
        merchant: "Current refund fixture",
        amount: 1000,
        direction: "income",
        transactionDate: "2026-11-03",
        needsReview: false,
      })
      .returning();
    const [event] = await database.db
      .insert(financeEconomicEvents)
      .values({
        userId: f.context.principal.userId,
        kind: "refund",
        stableKey: crypto.randomUUID(),
      })
      .returning();
    if (!historical || !current || !event) throw new Error("Missing relationship fixture");
    await database.db.insert(financeTransactionRelationships).values({
      userId: f.context.principal.userId,
      economicEventId: event.id,
      relationship: "refund",
      transactionIds: [historical.id, current.id],
      rationale: "Synthetic current-period dependency",
      provenance: {},
    });
    expect(await attention.getAttentionSnapshot(f.context.principal.userId)).toMatchObject({
      historicalRecordCount: 0,
      activeTransactionCount: 1,
      dependencyRefs: [`flag:${historical.id}`],
    });
  });
  it("previews historical separation without presenting it as already applied", async () => {
    const f = await fixture();
    await database.db.insert(financeTransactions).values({
      userId: f.context.principal.userId,
      accountId: f.account.id,
      merchant: "Old fixture",
      amount: 1000,
      direction: "expense",
      transactionDate: "2026-10-20",
      needsReview: true,
    });
    await service().confirmOpeningStatement(f.context, {
      accountId: f.account.id,
      month: "2026-11",
      expectedAccountRevision: f.account.contextualRevision.toString(),
      expectedStatementRevision: 0,
      signedOpeningBalanceCents: 125000,
      idempotencyKey: crypto.randomUUID(),
    });
    const attention = createFinanceAttentionService({
      db: database.db,
      now: () => new Date("2026-11-12T16:00:00Z"),
    });
    const preview = await attention.previewBudgetStart(f.context, {
      firstMonth: "2026-11",
      expectedPolicyRevision: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(preview.attention).toMatchObject({
      historicalRecordCount: 0,
      activeTransactionCount: 1,
    });
    expect(preview.projectedAttention).toMatchObject({
      historicalRecordCount: 1,
      activeTransactionCount: 0,
    });
    expect(await attention.getBudgetStart(f.context.principal.userId)).toBeNull();
  });
  it.each(["manual", "paypal"] as const)(
    "carries %s cash into the next month only with complete movement evidence and coverage",
    async (provider) => {
      const f = await fixture(provider);
      await service().confirmOpeningStatement(f.context, {
        accountId: f.account.id,
        month: "2026-11",
        expectedAccountRevision: f.account.contextualRevision.toString(),
        expectedStatementRevision: 0,
        signedOpeningBalanceCents: 125000,
        idempotencyKey: crypto.randomUUID(),
      });
      const owner = await database.db.query.users.findFirst({
        where: eq(users.id, f.context.principal.userId),
      });
      if (!owner) throw new Error("Missing owner");
      const december = createFinanceOpeningPositionService({
        db: database.db,
        now: () => new Date("2026-12-02T16:00:00Z"),
      });
      const [movement] = await database.db
        .insert(financeTransactions)
        .values({
          userId: owner.id,
          accountId: f.account.id,
          merchant: "Synthetic transfer",
          amount: 2500,
          direction: "transfer",
          transactionDate: "2026-11-30T09:00:00Z",
          currencyCode: "USD",
          providerDirection: "expense",
        })
        .returning();
      expect((await december.readOpeningPosition(owner.id, "2026-12")).qualified).toBe(false);
      if (!owner) throw new Error("Missing owner");
      await database.db.insert(financeTransactionCoverage).values({
        userId: owner.id,
        accountId: f.account.id,
        fromDate: "2026-11-01",
        throughDate: "2026-11-30",
        timezone: owner.planningTimezone,
        currencyCode: "USD",
        evidenceRef: "synthetic-full-statement",
        recordedAt: new Date("2026-12-01T16:00:00Z"),
      });
      expect(await december.readOpeningPosition(owner.id, "2026-12")).toMatchObject({
        qualified: true,
        accounts: [{ openingBalanceCents: 122500 }],
      });
      if (!movement) throw new Error("Missing movement");
      await database.db
        .update(financeTransactions)
        .set({ providerDirection: null })
        .where(eq(financeTransactions.id, movement.id));
      expect(await december.readOpeningPosition(owner.id, "2026-12")).toMatchObject({
        qualified: false,
        reasons: expect.arrayContaining(["movement_evidence_missing"]),
      });
    },
  );
  it("does not accept an agent assertion as a personal statement or cross-owner account", async () => {
    const f = await fixture();
    const other = await fixture();
    const input = {
      accountId: f.account.id,
      month: "2026-11",
      expectedAccountRevision: f.account.contextualRevision.toString(),
      expectedStatementRevision: 0,
      signedOpeningBalanceCents: 125000,
      idempotencyKey: crypto.randomUUID(),
    };
    await expect(
      service().confirmOpeningStatement(
        {
          ...f.context,
          principal: { ...f.context.principal, actorType: "agent", actorId: crypto.randomUUID() },
        },
        input,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(service().confirmOpeningStatement(other.context, input)).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
