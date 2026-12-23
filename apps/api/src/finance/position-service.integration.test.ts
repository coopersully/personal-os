import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeEconomicEvents,
  financeProviderItems,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { financePositionEvidenceSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinancePositionService } from "./position-service.js";
import { readScopedFinanceLedger } from "./scoped-ledger-reader.js";
import { createFinanceSpendingService } from "./spending-service.js";

const dates = { from: "2026-09-01", through: "2026-09-18" };
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("Position fixture was not created.");
  return value;
}
const timestamp = new Date("2026-09-18T12:00:00.000Z");

describe.sequential("Finance position persistence boundary", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let userId: string;
  let foreignId: string;
  let cashId: string;
  let foreignAccountId: string;
  let expenseId: string;
  let creditId: string;
  let service: ReturnType<typeof createFinancePositionService>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const owners = await database.db
      .insert(users)
      .values([
        { displayName: "Position", email: "position@example.com", passwordHash: "unused" },
        { displayName: "Other", email: "other-position@example.com", passwordHash: "unused" },
      ])
      .returning();
    userId = required(owners[0]).id;
    foreignId = required(owners[1]).id;
    const accounts = await database.db
      .insert(financeAccounts)
      .values([
        {
          userId,
          provider: "manual",
          institution: "Synthetic",
          name: "Cash",
          balance: 10_000,
          currencyCode: "USD",
          ownershipType: "individual",
          ownershipShareBps: 10_000,
        },
        {
          userId: foreignId,
          provider: "manual",
          institution: "Synthetic",
          name: "Other cash",
          balance: 999_999,
          currencyCode: "USD",
          ownershipType: "individual",
          ownershipShareBps: 10_000,
        },
      ])
      .returning();
    cashId = required(accounts[0]).id;
    foreignAccountId = required(accounts[1]).id;
    const transactions = await database.db
      .insert(financeTransactions)
      .values([
        {
          userId,
          accountId: cashId,
          amount: 1_000,
          direction: "expense",
          providerDirection: "expense",
          merchant: "Synthetic",
          transactionDate: "2026-09-12",
        },
        {
          userId,
          accountId: cashId,
          amount: 500,
          direction: "income",
          providerDirection: "income",
          merchant: "Synthetic credit",
          transactionDate: "2026-09-13",
        },
        {
          userId: foreignId,
          accountId: foreignAccountId,
          amount: 999_999,
          direction: "expense",
          merchant: "Private",
          transactionDate: "2026-09-12",
        },
      ])
      .returning();
    expenseId = required(transactions[0]).id;
    creditId = required(transactions[1]).id;
    service = createFinancePositionService({ db: database.db, now: () => timestamp });
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("supports the detached validating port and rejects foreign account scope", async () => {
    const { readPosition } = service;
    const position = await readPosition(userId, dates);
    expect(financePositionEvidenceSchema.safeParse(position).success).toBe(true);
    expect(position.cash.cents).toBe(10_000);
    expect(position.postedSpend.cents).toBe(1_000);
    expect(position.scope.accountIds).toEqual([cashId]);
    expect(position.spendable.cents).toBeNull();
    await expect(
      readPosition(userId, { ...dates, accountIds: [foreignAccountId] }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
  it("requires explicit full date coverage before treating observed spending as verified", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Coverage",
        email: "position-coverage@example.com",
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    const ownerId = required(owner).id;
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: ownerId,
        provider: "manual",
        institution: "Synthetic",
        name: "Covered cash",
        kind: "cash",
        balance: 10_000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10_000,
      })
      .returning();
    const accountId = required(account).id;
    await database.db.insert(financeTransactions).values({
      userId: ownerId,
      accountId,
      amount: 1_000,
      currencyCode: "USD",
      direction: "expense",
      providerDirection: "expense",
      merchant: "Synthetic",
      pending: false,
      transactionDate: "2026-09-12",
    });
    const unknown = await service.readPosition(ownerId, dates);
    expect(unknown.postedSpend).toMatchObject({
      cents: 1_000,
      quality: "qualified",
      reasons: ["incomplete_evidence"],
    });
    expect(unknown.cash.quality).toBe("verified");
    const coverage = {
      userId: ownerId,
      accountId,
      timezone: "America/New_York",
      currencyCode: "USD",
      evidenceRef: "statement:synthetic-coverage",
      recordedAt: timestamp,
    };
    await database.db.insert(financeTransactionCoverage).values([
      { ...coverage, fromDate: dates.from, throughDate: dates.through, timezone: "UTC" },
      { ...coverage, fromDate: dates.from, throughDate: dates.through, currencyCode: "EUR" },
      {
        ...coverage,
        fromDate: dates.from,
        throughDate: dates.through,
        recordedAt: new Date("2026-09-19T12:00:00Z"),
      },
      {
        ...coverage,
        userId: foreignId,
        accountId: foreignAccountId,
        fromDate: dates.from,
        throughDate: dates.through,
      },
    ]);
    const incompatible = await service.readPosition(ownerId, dates);
    expect(incompatible.postedSpend).toMatchObject({
      cents: 1_000,
      quality: "qualified",
      reasons: ["incomplete_evidence"],
    });
    await database.db.insert(financeTransactionCoverage).values([
      { ...coverage, fromDate: dates.from, throughDate: "2026-09-08" },
      { ...coverage, fromDate: "2026-09-10", throughDate: dates.through },
    ]);
    const gap = await service.readPosition(ownerId, dates);
    expect(gap.postedSpend.quality).toBe("qualified");
    expect(gap.postedSpend.cents).toBe(unknown.postedSpend.cents);
    expect(gap.revision).not.toBe(unknown.revision);
    await database.db.insert(financeTransactionCoverage).values({
      ...coverage,
      fromDate: "2026-09-09",
      throughDate: "2026-09-09",
    });
    const complete = await service.readPosition(ownerId, dates);
    expect(complete.postedSpend).toMatchObject({ cents: 1_000, quality: "verified", reasons: [] });
    expect(complete.revision).not.toBe(gap.revision);
    expect(complete.pendingExposure.quality).toBe("verified");
    expect(complete.spendable.cents).toBeNull();
    await database.db.insert(financeTransactions).values(
      [false, true].map((pending) => ({
        userId: ownerId,
        accountId,
        amount: pending ? 3_000 : 2_000,
        currencyCode: "USD",
        direction: "expense" as const,
        providerDirection: "expense" as const,
        merchant: "Future synthetic expense",
        pending,
        transactionDate: "2026-09-19",
      })),
    );
    // A current month's future days are not claimed as observed history.
    const currentMonth = await service.readPosition(ownerId, { ...dates, through: "2026-09-30" });
    expect(currentMonth.postedSpend).toMatchObject({ cents: 1_000, quality: "verified" });
    expect(currentMonth.pendingExposure.cents).toBe(0);
    const late = createFinancePositionService({
      db: database.db,
      now: () => new Date("2026-09-19T02:00:00Z"),
    });
    expect(
      (await late.readPosition(ownerId, { ...dates, through: "2026-09-30" })).postedSpend,
    ).toMatchObject({ cents: 1_000, quality: "verified" });
    await database.db.insert(financeAccounts).values({
      userId: ownerId,
      provider: "manual",
      institution: "Synthetic",
      name: "No observed transactions",
      kind: "cash",
      balance: 1_000,
      currencyCode: "USD",
      ownershipType: "individual",
      ownershipShareBps: 10_000,
    });
    const missingAccountHistory = await service.readPosition(ownerId, dates);
    expect(missingAccountHistory.postedSpend).toMatchObject({ cents: 1_000, quality: "qualified" });
    const selected = await service.readPosition(ownerId, { ...dates, accountIds: [accountId] });
    expect(selected.postedSpend.quality).toBe("verified");
  });
  it("treats explicit empty selection as none and checks ordered scope", async () => {
    const position = await service.readPosition(userId, { ...dates, accountIds: [] });
    expect(position.scope.accountIds).toEqual([]);
    expect(position.cash.cents).toBeNull();
    await expect(
      service.readPosition(userId, { ...dates, from: "2026-09-19" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });
  it("honors only current validated tenant relationships and invalidates corrections", async () => {
    const [event] = await database.db
      .insert(financeEconomicEvents)
      .values({ userId, kind: "reimbursement", stableKey: "position-repayment" })
      .returning();
    const provenance = {
      actorId: userId,
      actorType: "user",
      confidence: null,
      evidence: {},
      maintenanceRunId: null,
      observedAt: timestamp.toISOString(),
      requestId: null,
      sourceId: null,
    };
    await database.db.insert(financeTransactionRelationships).values([
      {
        userId,
        economicEventId: required(event).id,
        relationship: "reimbursement",
        transactionIds: [expenseId, creditId],
        rationale: "Synthetic",
        provenance,
        createdAt: new Date("2026-09-18T10:00:00.000Z"),
      },
      {
        userId: foreignId,
        economicEventId: required(event).id,
        relationship: "transfer",
        transactionIds: [expenseId, creditId],
        rationale: "Foreign",
        provenance: { ...provenance, actorId: foreignId },
        createdAt: timestamp,
      },
      {
        userId,
        economicEventId: required(event).id,
        relationship: "transfer",
        transactionIds: [expenseId, creditId],
        rationale: "Malformed",
        provenance: {},
        createdAt: timestamp,
      },
    ]);
    const first = await service.readSnapshot(userId, dates);
    expect(first.position.postedSpend.cents).toBe(500);
    expect(first.activity.observedIncomeCents).toBe(0);
    await database.db.insert(financeTransactionRelationships).values({
      userId,
      economicEventId: required(event).id,
      relationship: "duplicate",
      transactionIds: [expenseId, creditId],
      rationale: "Manual correction",
      provenance,
      createdAt: new Date("2026-09-18T11:00:00.000Z"),
    });
    const second = await service.readSnapshot(userId, dates);
    expect(second.position.revision).not.toBe(first.position.revision);
    expect(second.activity.reimbursementReceivedCents).toBe(0);
    const third = await service.readPosition(userId, dates);
    expect(third.revision).toBe(second.position.revision);
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false, updatedAt: timestamp })
      .where(eq(financeAccounts.id, cashId));
    expect((await service.readPosition(userId, dates)).cash.cents).toBeNull();
  });
  it("qualifies provider failures and stale cutoffs, then recovers without poisoning manual assets", async () => {
    const owner = required(
      (
        await database.db
          .insert(users)
          .values({
            displayName: "Freshness",
            email: "freshness-position@example.com",
            passwordHash: "unused",
          })
          .returning()
      )[0],
    );
    const item = required(
      (
        await database.db
          .insert(financeProviderItems)
          .values({
            userId: owner.id,
            provider: "plaid",
            providerItemId: "synthetic-position-item",
            encryptedCredentials: { ciphertext: "unused", iv: "unused", tag: "unused", version: 1 },
            syncState: "current",
            lastSyncedAt: timestamp,
          })
          .returning()
      )[0],
    );
    const linked = required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId: owner.id,
            provider: "plaid",
            providerItemRecordId: item.id,
            institution: "Synthetic",
            name: "Linked cash",
            balance: 10_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
            status: "connected",
            syncState: "stale",
            lastSyncedAt: null,
          })
          .returning()
      )[0],
    );
    await database.db.insert(financeAccounts).values({
      userId: owner.id,
      provider: "manual",
      institution: "Synthetic",
      name: "Manual debt",
      kind: "debt",
      balance: -2_000,
      currencyCode: "USD",
      ownershipType: "individual",
      ownershipShareBps: 10_000,
    });
    const spending = async () =>
      (
        await createFinanceSpendingService({ db: database.db, now: () => timestamp }).readSpending(
          owner.id,
          {
            scope: {
              ...dates,
              timezone: owner.planningTimezone,
              accountIds: [linked.id],
              categoryIds: null,
              basis: "personal_cost",
              subtractRefunds: true,
              includePending: true,
            },
            grouping: "auto",
            includeUncategorized: true,
          },
        )
      ).source;
    const expectUnverified = async (unavailable: boolean) => {
      const observed = await service.readPosition(owner.id, dates);
      const reasons = unavailable ? ["source_unavailable", "stale_evidence"] : ["stale_evidence"];
      expect(observed.cash).toMatchObject({ quality: "qualified", reasons });
      expect(observed.netWorth).toMatchObject({ quality: "qualified", reasons });
      expect(observed.debt.quality).toBe("verified");
      expect((await spending()).freshness).toBe(unavailable ? "unavailable" : "stale");
    };
    // A fresh Item cannot stand in for an unidentified or missing account.
    await expectUnverified(true);
    const identity = { providerAccountId: "linked-cash", providerItemId: item.providerItemId };
    const healthyRow = { ...identity, syncState: "current" as const, lastSyncedAt: timestamp };
    for (const missing of [{ providerItemId: "another-item" }, { providerAccountId: null }]) {
      await database.db
        .update(financeAccounts)
        .set({ ...healthyRow, ...missing })
        .where(eq(financeAccounts.id, linked.id));
      await expectUnverified(true);
    }
    for (const stale of [
      { syncState: "stale" as const },
      { lastSyncedAt: null },
      { lastSyncedAt: new Date(timestamp.getTime() - 86_400_001) },
      { lastSyncedAt: new Date(timestamp.getTime() + 1) },
    ]) {
      await database.db
        .update(financeAccounts)
        .set({ ...healthyRow, ...stale })
        .where(eq(financeAccounts.id, linked.id));
      await expectUnverified(false);
    }
    const oldest = new Date(timestamp.getTime() - 86_400_000);
    await database.db
      .update(financeAccounts)
      .set({ ...healthyRow, lastSyncedAt: oldest })
      .where(eq(financeAccounts.id, linked.id));
    const healthy = await service.readPosition(owner.id, dates);
    expect(healthy.cash).toMatchObject({ cents: 10_000, quality: "verified", reasons: [] });
    expect(healthy.netWorth.quality).toBe("verified");
    expect(await spending()).toMatchObject({
      freshness: "current",
      lastSyncedAt: oldest.toISOString(),
    });
    for (const syncState of ["retrying", "blocked"] as const) {
      await database.db
        .update(financeProviderItems)
        .set({
          syncState,
          syncError: "Synthetic failure",
          syncErrorCode: "synthetic_failure",
          syncErrorCategory: "temporary",
          syncFailureCount: 1,
          syncRecovery: syncState === "retrying" ? "automatic" : "reconnect",
        })
        .where(eq(financeProviderItems.id, item.id));
      const failed = await service.readPosition(owner.id, dates);
      expect(failed.cash).toMatchObject({
        quality: "qualified",
        reasons: ["source_unavailable", "stale_evidence"],
      });
      expect(failed.debt).toMatchObject({ cents: -2_000, quality: "verified", reasons: [] });
      expect(failed.revision).not.toBe(healthy.revision);
      expect(failed.spendable.cents).toBeNull();
    }
    for (const lastSyncedAt of [
      null,
      new Date(timestamp.getTime() - 86_400_001),
      new Date(timestamp.getTime() + 1),
    ]) {
      await database.db
        .update(financeProviderItems)
        .set({
          syncState: "current",
          lastSyncedAt,
          syncError: null,
          syncErrorCode: null,
          syncErrorCategory: null,
          syncFailureCount: 0,
          syncRecovery: null,
        })
        .where(eq(financeProviderItems.id, item.id));
      await expectUnverified(false);
    }
    // The exact 24-hour cutoff is current; reauthorization still independently blocks the source.
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: new Date(timestamp.getTime() - 86_400_000) })
      .where(eq(financeProviderItems.id, item.id));
    await database.db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(financeAccounts.id, linked.id));
    await expectUnverified(true);
    // An account failure must not borrow a healthy sibling Item's freshness.
    for (const syncState of ["retrying", "blocked"] as const) {
      await database.db
        .update(financeAccounts)
        .set({
          status: "connected",
          syncState,
          syncError: "Synthetic reconnect",
          syncErrorCode: "synthetic_authorization",
          syncErrorCategory: "authorization",
          syncFailureCount: 1,
          syncRecovery: syncState === "retrying" ? "automatic" : "reconnect",
        })
        .where(eq(financeAccounts.id, linked.id));
      expect((await service.readPosition(owner.id, dates)).cash.reasons).toEqual([
        "source_unavailable",
        "stale_evidence",
      ]);
    }
    await database.db
      .update(financeAccounts)
      .set({
        syncState: "current",
        syncError: null,
        syncErrorCode: null,
        syncErrorCategory: null,
        syncFailureCount: 0,
        syncRecovery: null,
      })
      .where(eq(financeAccounts.id, linked.id));
    const recovered = await service.readPosition(owner.id, dates);
    expect(recovered.cash).toMatchObject({ quality: "verified", reasons: [] });
    expect(recovered.debt.cents).toBe(-2_000);
  });
  it("resolves cross-account card receipts before limiting balances and activity to checking", async () => {
    const db = database.db;
    const timezone = "America/New_York";
    const owner = crypto.randomUUID();
    await db.insert(users).values({
      id: owner,
      email: "position-receipts@example.test",
      displayName: "Receipts",
      passwordHash: "unused",
      planningTimezone: timezone,
    });
    const [item] = await db
      .insert(financeProviderItems)
      .values({
        userId: owner,
        provider: "plaid",
        providerItemId: "receipts-item",
        encryptedCredentials: { ciphertext: "unused", iv: "unused", tag: "unused", version: 1 },
        syncState: "current",
        lastSyncedAt: timestamp,
      })
      .returning();
    const bank = {
      userId: owner,
      institution: "Bank",
      provider: "plaid" as const,
      providerItemId: required(item).providerItemId,
      providerItemRecordId: required(item).id,
      status: "connected" as const,
      lastSyncedAt: timestamp,
      syncState: "current" as const,
      currencyCode: "USD",
      ownershipType: "individual" as const,
      ownershipShareBps: 10000,
    };
    const checking = crypto.randomUUID(),
      card = crypto.randomUUID();
    await db.insert(financeAccounts).values([
      {
        ...bank,
        id: checking,
        name: "Checking",
        providerAccountId: "checking",
        balance: 10000,
        kind: "cash",
        providerType: "depository",
        providerSubtype: "checking",
      },
      {
        ...bank,
        id: card,
        name: "Card",
        providerAccountId: "card",
        balance: 6500,
        kind: "debt",
        providerType: "credit",
      },
      {
        ...bank,
        name: "Brokerage",
        providerAccountId: "brokerage",
        providerAccountMask: "4821",
        balance: 0,
        kind: "investment",
        providerType: "investment",
      },
    ]);
    const payment = {
      userId: owner,
      amount: 2050,
      currencyCode: "USD",
      transactionDate: "2026-09-18",
      merchant: "Payment",
      providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
    };
    const [debit, receipt, , move] = await db
      .insert(financeTransactions)
      .values([
        { ...payment, accountId: checking, direction: "expense" },
        { ...payment, accountId: card, direction: "income" },
        {
          ...payment,
          accountId: card,
          direction: "expense",
          merchant: "Other purchase",
          amount: 700,
          providerCategoryDetailed: null,
        },
        {
          ...payment,
          accountId: checking,
          direction: "expense",
          merchant: "Withdrawal to Brokerage - 4821",
          amount: 900,
          providerCategory: "TRANSFER_OUT",
          providerCategoryDetailed: null,
        },
      ])
      .returning();
    await db.insert(financeTransactionCoverage).values(
      [checking, card].map((accountId) => ({
        accountId,
        userId: owner,
        timezone,
        currencyCode: "USD",
        evidenceRef: "Statement",
        fromDate: dates.from,
        throughDate: dates.through,
        recordedAt: timestamp,
      })),
    );
    const dashboard = createFinanceSpendingService({ db, now: () => timestamp });
    const compare = async (accountIds: string[], expected: number) => {
      const scope = { ...dates, accountIds };
      const details = await service.readSnapshot(owner, scope);
      expect(details.activity).toMatchObject({
        grossPostedExpenseCents: expected,
        observedIncomeCents: 0,
      });
      expect(details.position.postedSpend).toMatchObject({ quality: "verified", cents: expected });
      const result = await dashboard.readSpending(owner, {
        scope: {
          ...scope,
          timezone,
          categoryIds: null,
          basis: "personal_cost",
          subtractRefunds: true,
          includePending: true,
        },
        grouping: "auto",
        includeUncategorized: true,
      });
      expect(result.snapshot.netCents).toBe(expected);
      return details.position;
    };
    expect((await compare([checking], 0)).netWorth.cents).toBe(10000);
    expect((await compare([checking, card], 700)).netWorth.cents).toBe(3500);
    await db.transaction(async (tx) => {
      const scope = { ...dates, accountIds: [checking] };
      const selected = await readScopedFinanceLedger(tx, owner, scope);
      if (selected.state !== "complete") throw new Error("Missing scoped evidence");
      expect(selected.ledger.transactions.map((row) => row.id).sort()).toEqual(
        [required(debit).id, required(receipt).id, required(move).id].sort(),
      );
      const scoped = await service.readPosition(owner, scope, tx, selected.ledger);
      expect(scoped.postedSpend).toMatchObject({ quality: "verified", cents: 0 });
      expect(scoped.netWorth.cents).toBe(10000);
    });
    // The bank reports only the sending side of the move to the owner's own brokerage. Without
    // wording that names one account of theirs, the same debit is spending again.
    const rename = (merchant: string) =>
      db
        .update(financeTransactions)
        .set({ merchant })
        .where(eq(financeTransactions.id, required(move).id));
    await rename("Withdrawal to Someone - 9999");
    await compare([checking], 900);
    await rename("Withdrawal to Brokerage - 4821");
    await compare([checking], 0);
    // An account left out of planning can still make the destination ambiguous.
    await db.insert(financeAccounts).values({
      ...bank,
      id: crypto.randomUUID(),
      name: "Old brokerage",
      providerAccountId: "old-brokerage",
      providerAccountMask: "4821",
      balance: 0,
      kind: "investment",
      providerType: "investment",
      includeInPlanning: false,
    });
    await compare([checking], 900);
    await db.delete(financeAccounts).where(eq(financeAccounts.providerAccountId, "old-brokerage"));
    // Confirmed purchases must not be swallowed by provider labels.
    await db
      .update(financeTransactions)
      .set({ category: "Shopping", categorySource: "user" })
      .where(eq(financeTransactions.id, required(debit).id));
    await compare([checking], 2050);
    await db
      .update(financeTransactions)
      .set({ category: null, categorySource: null })
      .where(eq(financeTransactions.id, required(debit).id));
    // An unselected card that is no longer observed cannot settle this debit.
    await db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, card));
    await compare([checking], 2050);
  });
  it("preserves exactly 100 requested accounts and reports an explicit omitted-all limit", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Bounded",
        email: "bounded-position@example.com",
        passwordHash: "unused",
      })
      .returning();
    const accounts = await database.db
      .insert(financeAccounts)
      .values(
        Array.from({ length: 100 }, (_, index) => ({
          userId: required(owner).id,
          provider: "manual" as const,
          institution: "Synthetic",
          name: `Cash ${index}`,
          balance: 1,
          currencyCode: "USD",
          ownershipType: "individual" as const,
          ownershipShareBps: 10_000,
        })),
      )
      .returning();
    const ids = accounts.map((account) => account.id);
    await expect(
      service.readPosition(required(owner).id, {
        ...dates,
        accountIds: [...ids, required(owner).id],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const position = await service.readPosition(required(owner).id, { ...dates, accountIds: ids });
    expect(position.scope.accountIds).toHaveLength(100);
    expect(position.cash.sources).toHaveLength(100);
    expect(position.spendable.sources.length).toBeLessThanOrEqual(100);
    expect(position.cash.cents).toBe(100);
    await database.db.insert(financeAccounts).values({
      userId: required(owner).id,
      provider: "manual",
      institution: "Synthetic",
      name: "Overflow",
    });
    await expect(service.readPosition(required(owner).id, dates)).rejects.toMatchObject({
      code: "invalid_request",
      message: "Select at most 100 accounts for position evidence.",
    });
    expect(
      (await service.readPosition(required(owner).id, { ...dates, accountIds: ids })).scope
        .accountIds,
    ).toHaveLength(100);
  });
});
