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
