import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeCoverageHistory,
  financeProviderEvidenceRows,
  financeTransactionCoverage,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { createFinanceStatusService } from "../finance-status-service.js";
import { createFinanceAccountService } from "./account-service.js";
import { readFinanceLeftToSpendRows } from "./payday-read.js";
import { createFinancePositionService } from "./position-service.js";
import { createFinanceSpendingService } from "./spending-service.js";
import { createStatementCoverageService } from "./statement-coverage.js";

it("attests exact posted periods and permanently retires changed, disconnected or revoked evidence", async () => {
  const pg = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const client = createDatabaseClient(pg.getConnectionUri());
  try {
    const db = client.db;
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const userId = crypto.randomUUID(),
      accountId = crypto.randomUUID();
    const timezone = "America/New_York";
    await db.insert(users).values({
      id: userId,
      displayName: "Owner",
      email: "statement@example.test",
      passwordHash: "unused",
      planningTimezone: timezone,
    });
    await db.insert(financeAccounts).values({
      userId,
      id: accountId,
      provider: "manual",
      institution: "Test",
      name: "Cash",
      currencyCode: "USD",
    });
    const now = () => new Date("2026-12-12T01:00:00Z");
    const act = createStatementCoverageService({ db, now });
    const scope = {
      accountId,
      from: "2026-11-01",
      through: "2026-11-30",
      currencyCode: "USD",
      timezone,
      evidenceRef: "November ledger",
    } as const;
    const preview = async () => {
      const { preview } = await act(userId, { action: "preview", ...scope }, "preview");
      if (!preview) throw new Error("No comparison");
      return {
        input: {
          ...scope,
          action: "confirm",
          allPostingsMatch: true,
          id: preview.id,
          reviewRevision: preview.reviewRevision,
        } as const,
        preview,
      };
    };
    const certify = async () => {
      const { input } = await preview();
      await act(userId, input, "confirm");
      return input;
    };
    const current = () => db.select().from(financeTransactionCoverage);
    await expect(
      act(userId, { action: "preview", ...scope, through: "2026-12-12" }, "future"),
    ).rejects.toThrow("elapsed");
    await expect(
      act(crypto.randomUUID(), { action: "preview", ...scope }, "foreign"),
    ).rejects.toThrow("unavailable");
    const quiet = await preview();
    expect(quiet.preview).toMatchObject({ postedCount: 0, debitsCents: 0, creditsCents: 0 });
    await act(userId, quiet.input, "once");
    await act(userId, quiet.input, "again");
    const row = {
      id: crypto.randomUUID(),
      userId,
      accountId,
      transactionDate: "2026-12-01T05:01:00Z",
      amount: 2050,
      merchant: "Test",
      direction: "expense" as const,
    };
    await db.insert(financeTransactions).values(row);
    expect(await current()).toHaveLength(1);
    await db
      .update(financeTransactions)
      .set({ transactionDate: "2026-12-01T04:59:00Z" })
      .where(eq(financeTransactions.id, row.id));
    expect(await current()).toHaveLength(0);
    await expect(act(userId, quiet.input, "stale")).rejects.toThrow("changed");
    expect((await preview()).preview).toMatchObject({ postedCount: 1, debitsCents: 2050 });
    await certify();
    await db
      .update(financeTransactions)
      .set({ notes: "Unrelated" })
      .where(eq(financeTransactions.id, row.id));
    expect(await current()).toHaveLength(1);
    await db
      .update(financeProviderEvidenceRows)
      .set({
        providerRemoval: {
          removedAt: now().toISOString(),
          providerTransactionId: "removed",
          receipts: [],
        },
      })
      .where(eq(financeProviderEvidenceRows.id, row.id));
    expect(await current()).toHaveLength(0);
    const confirmed = await certify();
    await act(userId, { action: "revoke", accountId, id: confirmed.id }, "revoke");
    await expect(act(userId, confirmed, "replay")).rejects.toThrow("no longer current");
    await certify();
    await db.update(users).set({ planningTimezone: "UTC" }).where(eq(users.id, userId));
    await db.update(users).set({ planningTimezone: timezone }).where(eq(users.id, userId));
    expect(await current()).toHaveLength(0);
    await certify();
    await db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(financeAccounts.id, accountId));
    expect(await current()).toHaveLength(0);
    await expect(preview()).rejects.toThrow("current account");
    await db.transaction(async (tx) => {
      const interval = {
        userId,
        accountId,
        fromDate: scope.from,
        throughDate: scope.through,
        timezone,
        currencyCode: "USD",
        evidenceRef: "verified",
        recordedAt: now(),
      };
      await tx.insert(financeTransactionCoverage).values(interval);
      await tx
        .insert(financeTransactions)
        .values({ ...row, id: crypto.randomUUID(), transactionDate: scope.through });
      await tx
        .insert(financeTransactionCoverage)
        .values({ ...interval, evidenceRef: "after postings" });
    });
    expect(await current()).toMatchObject([{ evidenceRef: "after postings" }]);
    expect(await db.select().from(financeCoverageHistory)).toHaveLength(7);
  } finally {
    await client.close();
    await pg.stop();
  }
}, 60000);

it("qualifies owner-verified export history separately from checking and live balance freshness", async () => {
  const pg = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const client = createDatabaseClient(pg.getConnectionUri());
  try {
    const db = client.db;
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const now = () => new Date("2026-12-12T01:00:00Z");
    const accounts = createFinanceAccountService({ db, now });
    const position = createFinancePositionService({ db, now });
    const status = createFinanceStatusService({
      db,
      now,
      assistant: {} as never,
      finances: {} as never,
      goals: {} as never,
      maintenance: {} as never,
    });
    const act = createStatementCoverageService({ db, now });
    const timezone = "America/New_York";
    for (const provider of ["venmo", "paypal", "zelle"] as const) {
      const userId = crypto.randomUUID(),
        accountId = crypto.randomUUID();
      await db.insert(users).values({
        id: userId,
        displayName: "Owner",
        email: `${provider}@example.test`,
        passwordHash: "unused",
        planningTimezone: timezone,
      });
      const [created] = await db
        .insert(financeAccounts)
        .values({
          id: accountId,
          userId,
          provider,
          name: provider,
          institution: provider,
          status: provider === "venmo" ? "manual" : "needs_reauth",
          balance: 7000,
          currencyCode: null,
          syncState: "stale",
          ownershipType: "individual",
          ownershipShareBps: 10000,
        })
        .returning();
      if (!created) throw new Error("Missing wallet");
      const context = {
        userId,
        actorId: userId,
        actorType: "user" as const,
        requestId: "identify",
        bypassEnabled: false,
        canMutate: true,
        canSelfApprove: false,
      };
      const dates = { from: "2026-11-01", through: "2026-11-30" };
      const scope = {
        accountId,
        ...dates,
        currencyCode: "USD" as const,
        timezone,
        evidenceRef: "November statement",
      };
      const report = { type: "window" as const, start: dates.from, end: dates.through };
      await db.insert(financeTransactions).values({
        userId,
        accountId,
        transactionDate: "2026-12-01T04:59:00Z",
        direction: "expense",
        amount: 2050,
        currencyCode: "USD",
        merchant: "Shop",
        providerTransactionId: "purchase",
        needsReview: true,
      });
      // This one posts in December. Its UTC date is the same as the November purchase.
      await db.insert(financeTransactions).values({
        userId,
        accountId,
        transactionDate: "2026-12-01T05:00:00Z",
        direction: "expense",
        amount: 500,
        currencyCode: "USD",
        merchant: "December",
        providerTransactionId: "next-purchase",
        needsReview: true,
      });
      const preview = () => act(userId, { action: "preview", ...scope }, "preview");
      await expect(preview()).rejects.toThrow("current account");
      const update = {
        idempotencyKey: "choose-eur",
        expectedUpdatedAt: created.updatedAt.toISOString(),
        currencyCode: "EUR",
      };
      await expect(accounts.update(accountId, update, context)).rejects.toThrow(
        "conflicts with this account",
      );
      const updated = await accounts.update(
        accountId,
        { ...update, idempotencyKey: "choose-usd", currencyCode: "USD" },
        context,
      );
      expect(updated.data).toMatchObject({
        currencyCode: "USD",
        status: "manual",
        lastSyncedAt: null,
        synchronization: { state: "stale", recovery: null },
      });
      await expect(
        accounts.update(
          accountId,
          { ...update, idempotencyKey: "change-again", expectedUpdatedAt: updated.data?.updatedAt },
          context,
        ),
      ).rejects.toThrow("without a currency");
      const { preview: comparison } = await preview();
      expect(comparison).toMatchObject({ postedCount: 1, debitsCents: 2050, creditsCents: 0 });
      if (!comparison) throw new Error("Missing preview");
      expect((await status.getFinanceStatus(userId, report)).freshness.state).not.toBe("current");
      await act(
        userId,
        {
          action: "confirm",
          ...scope,
          allPostingsMatch: true,
          id: comparison.id,
          reviewRevision: comparison.reviewRevision,
        },
        "confirm",
      );
      const verified = await status.getFinanceStatus(userId, report);
      expect(verified.freshness.state).toBe("current");
      expect(verified.details.accounts).toMatchObject({ current: 0, stale: 1 });
      expect(verified.details.evidence.cutoff).toBe(now().toISOString());
      const spending = () =>
        createFinanceSpendingService({ db, now }).readSpending(userId, {
          scope: {
            ...dates,
            timezone,
            accountIds: [accountId],
            categoryIds: null,
            basis: "personal_cost",
            includePending: true,
            subtractRefunds: true,
          },
          grouping: "auto",
          includeUncategorized: true,
        });
      expect(await spending()).toMatchObject({
        snapshot: { coverage: "complete", netCents: 2050 },
        source: { freshness: "current", lastSyncedAt: null, reasons: ["owner_verified_exports"] },
      });
      expect(
        (await status.getFinanceStatus(userId, { type: "all_outstanding" })).freshness.state,
      ).not.toBe("current");
      const evidence = await position.readPosition(userId, dates);
      expect(evidence.postedSpend).toMatchObject({ quality: "verified", cents: 2050 });
      expect(evidence.cash.reasons).toContain("stale_evidence");
      expect(
        (await position.readPosition(userId, { from: "2026-12-01", through: "2026-12-01" }))
          .postedSpend.cents,
      ).toBe(500);
      expect(verified.details.review.coverage?.flaggedTransactions).toBe(1);
      await act(userId, { action: "revoke", accountId, id: comparison.id }, "revoke");
      expect((await status.getFinanceStatus(userId, report)).freshness.state).not.toBe("current");
      expect(await spending()).toMatchObject({
        snapshot: { coverage: "unknown" },
        source: { freshness: "unknown", lastSyncedAt: null },
      });
      expect((await position.readPosition(userId, dates)).postedSpend.reasons).toContain(
        "incomplete_evidence",
      );
      const checkingId = crypto.randomUUID();
      await db.insert(financeAccounts).values({
        id: checkingId,
        userId,
        provider: "manual",
        name: "Checking",
        institution: "Bank",
        status: "manual",
        syncState: "current",
        balance: 20000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10000,
      });
      const facts = await db.transaction((tx) =>
        readFinanceLeftToSpendRows(tx, userId, now(), true),
      );
      expect(facts.synced).toEqual([]);
      expect(facts.accounts.map((account) => account.id)).toEqual([checkingId]);
    }
  } finally {
    await client.close();
    await pg.stop();
  }
}, 60000);
