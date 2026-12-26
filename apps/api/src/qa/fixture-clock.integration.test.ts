import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeChatMessages,
  financeIncomeStreams,
  financeTransactions,
  migrateDatabase,
  sessions,
} from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { asc, eq } from "drizzle-orm";
import { createFinanceAccountService } from "../finance/account-service.js";
import { createFinanceBudgetBaselineQualificationService } from "../finance/baseline-qualification-service.js";
import { createProfileBudgetService } from "../finance/profile-budget-service.js";
import { createFinanceReviewBatchService } from "../finance/review-batch-service.js";
import { createFinanceService } from "../finance/service.js";
import { fixtureInstitutionBranding } from "../fixtures/institution-branding.js";
import { refreshQaFinanceFixtures } from "./fixture-clock.js";
import { loadQaFixtures, qaFixtureAccounts } from "./fixtures.js";

it("catches up through DST/month rollover without duplicates, lost edits, sessions or other persona changes", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    expect(await refreshQaFinanceFixtures(database.db)).toBeNull();
    const seed = new Date("2026-10-31T23:00:00Z");
    await loadQaFixtures(database.db, {
      accounts: qaFixtureAccounts.filter((row) => ["demo-full", "qa-empty"].includes(row.key)),
      now: seed,
    });
    const owner = qaFixtureAccounts[0].id;
    const accountService = createFinanceAccountService({ db: database.db, now: () => seed });
    const demoAccounts = await accountService.list(owner, { includeExcluded: true }, true);
    expect(demoAccounts.accounts).toHaveLength(4);
    for (const account of demoAccounts.accounts) {
      expect(account.institutionBranding?.logo).toBe(
        fixtureInstitutionBranding[account.institution as keyof typeof fixtureInstitutionBranding]
          .logo,
      );
      expect(account.accountMask).toMatch(/^\d{4}$/);
    }

    const messages = await database.db
      .select()
      .from(financeChatMessages)
      .where(eq(financeChatMessages.userId, owner))
      .orderBy(asc(financeChatMessages.sequence));
    expect(messages.map((message) => message.authorKind)).toEqual([
      "user",
      "agent",
      "user",
      "agent",
      "user",
      "agent",
      "user",
      "agent",
    ]);
    expect(messages[1]?.text).toContain("$78.25");
    expect(messages[3]?.text).toContain("I haven’t changed it yet");
    expect(
      await database.db.query.financeConversations.findFirst({
        where: (row, { eq }) => eq(row.userId, owner),
      }),
    ).toMatchObject({ nextSequence: 8n });
    const linked = await database.db.query.financeTransactions.findFirst({
      where: (row, { eq }) => eq(row.id, messages[1]?.recordRefs[0]?.id ?? ""),
    });
    expect(linked).toMatchObject({ merchant: "SQ *UNKNOWN POPUP 8821", needsReview: true });
    const previewRefs = messages.at(-1)?.recordRefs ?? [];
    expect(previewRefs.map(({ kind }) => kind)).toEqual([
      "budget_plan",
      "review_batch",
      "transaction",
      "transaction",
      "account",
      "review_case",
    ]);
    const plan = previewRefs.find((ref) => ref.kind === "budget_plan");
    const batch = previewRefs.find((ref) => ref.kind === "review_batch");
    if (!plan || !batch) throw new Error("Missing Finance Chat demo references");
    const db = database.db;
    const readBudget = createProfileBudgetService({ db, now: () => seed });
    expect(await readBudget.getFinanceBudget(owner, plan.id)).toMatchObject({
      data: { id: plan.budgetVersionId, version: 2, status: "proposed", balanceDelta: 0 },
      approvalReadiness: { ready: true },
    });
    const finance = createFinanceService({ db, now: () => seed });
    const batches = createFinanceReviewBatchService({ db, now: () => seed, finance });
    const run = await batches.get(batch.id, {
      principal: {
        userId: owner,
        actorId: owner,
        actorType: "user",
        scopes: new Set(["finances:read"]),
      },
      requestId: "fixture-clock-batch",
    });
    expect(run).toMatchObject({ status: "previewed", pendingCount: 2 });
    expect(run.transferCounterparts).toEqual([
      { index: 0, transactionId: previewRefs[3]?.id, revision: "1" },
      { index: 1, transactionId: previewRefs[2]?.id, revision: "1" },
    ]);
    const original = await database.db.query.financeTransactions.findFirst({
      where: (row, { eq }) => eq(row.userId, owner),
    });
    if (!original) throw new Error("Fixture transaction missing");
    await database.db
      .update(financeTransactions)
      .set({ notes: "Keep my demo edit" })
      .where(eq(financeTransactions.id, original.id));
    await database.db.insert(sessions).values({
      userId: owner,
      tokenHash: "fixture-clock-session",
      expiresAt: new Date("2027-01-01T00:00:00Z"),
    });
    const now = new Date("2026-11-02T17:00:00Z");
    expect(await refreshQaFinanceFixtures(database.db, now)).toMatchObject({
      days: 2,
      caughtUp: true,
    });
    const payroll = () =>
      database.db.query.financeIncomeStreams.findFirst({
        where: eq(financeIncomeStreams.userId, owner),
      });
    expect(await payroll()).toMatchObject({
      nextExpectedDate: "2026-11-15",
      lastObservedDate: "2026-11-01",
    });
    expect(
      (await createFinanceService({ db, now: () => now }).getForecast(owner)).safeToSpend,
    ).not.toBeNull();
    const rows = await database.db.query.financeTransactions.findMany({
      where: (row, { like }) => like(row.providerTransactionId, "fixture-live-%"),
    });
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.transactionDate).sort()).toEqual([
      "2026-11-01",
      "2026-11-01",
      "2026-11-02",
    ]);
    expect(await refreshQaFinanceFixtures(database.db, now)).toMatchObject({
      days: 0,
      caughtUp: true,
    });
    expect(
      await database.db.query.financeTransactions.findMany({
        where: (row, { like }) => like(row.providerTransactionId, "fixture-live-%"),
      }),
    ).toHaveLength(3);
    expect(
      (
        await database.db.query.financeTransactions.findFirst({
          where: eq(financeTransactions.id, original.id),
        })
      )?.notes,
    ).toBe("Keep my demo edit");
    expect(await database.db.query.sessions.findMany()).toHaveLength(1);
    const empty = qaFixtureAccounts.find((row) => row.key === "qa-empty");
    expect(
      await database.db.query.financeTransactions.findMany({
        where: eq(financeTransactions.userId, empty?.id ?? ""),
      }),
    ).toHaveLength(0);
    expect(
      await database.db.query.financeTransactionCoverage.findMany({
        where: (row, { eq }) => eq(row.throughDate, "2026-11-01"),
      }),
    ).toHaveLength(4);
    expect(
      (
        await createFinanceBudgetBaselineQualificationService({
          db: database.db,
          now: () => now,
        }).getQualification(owner, "2026-11")
      ).state,
    ).toBe("qualified");
    expect(
      await refreshQaFinanceFixtures(database.db, new Date("2026-11-03T17:00:00Z")),
    ).toMatchObject({ days: 1, caughtUp: true });
    expect(
      await database.db.query.financeTransactionCoverage.findMany({
        where: (row, { eq }) => eq(row.throughDate, "2026-11-02"),
      }),
    ).toHaveLength(4);
    // Simulate a dormant local runtime and concurrent startup/timer recovery across a year.
    const restartAt = new Date("2027-01-10T17:00:00Z");
    expect(await refreshQaFinanceFixtures(database.db, restartAt)).toMatchObject({
      days: 31,
      caughtUp: false,
    });
    const firstCoverage = await database.db.query.financeTransactionCoverage.findMany();
    expect(firstCoverage.every((row) => row.throughDate <= "2026-12-04")).toBe(true);
    const resumed = await Promise.all([
      refreshQaFinanceFixtures(database.db, restartAt),
      refreshQaFinanceFixtures(database.db, restartAt),
    ]);
    expect(resumed.map((row) => row?.days).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([6, 31]);
    expect(resumed.some((row) => row?.caughtUp)).toBe(true);
    const recovered = await database.db.query.financeTransactions.findMany({
      where: (row, { like }) => like(row.providerTransactionId, "fixture-live-%"),
    });
    const dates = [...new Set(recovered.map((row) => row.transactionDate))].sort();
    expect(dates).toHaveLength(71);
    expect(dates[0]).toBe("2026-11-01");
    expect(dates.at(-1)).toBe("2027-01-10");
    expect(new Set(recovered.map((row) => row.providerTransactionId)).size).toBe(recovered.length);
    expect(await refreshQaFinanceFixtures(database.db, restartAt)).toMatchObject({
      days: 0,
      caughtUp: true,
    });
    const currentVersions = await database.db.query.financeBudgetVersions.findMany({
      where: (row, { and, eq }) => and(eq(row.userId, owner), eq(row.effectiveFrom, "2027-01")),
    });
    expect(currentVersions).toHaveLength(1);
    expect(
      (await database.db.query.financeTransactionCoverage.findMany()).every(
        (row) => row.throughDate <= "2027-01-09",
      ),
    ).toBe(true);
    expect(await payroll()).toMatchObject({
      nextExpectedDate: "2027-01-15",
      lastObservedDate: "2027-01-01",
    });
    const deposits = await db.query.financeTransactions.findMany({
      where: (row, { like }) => like(row.providerTransactionId, "fixture-pay-%"),
    });
    expect(deposits.map((row) => row.transactionDate).sort()).toEqual([
      "2026-11-01",
      "2026-11-15",
      "2026-12-01",
      "2026-12-15",
      "2027-01-01",
    ]);
    await db
      .update(financeIncomeStreams)
      .set({ status: "paused" })
      .where(eq(financeIncomeStreams.userId, owner));
    await refreshQaFinanceFixtures(db, new Date("2027-01-16T17:00:00Z"));
    expect(await payroll()).toMatchObject({ nextExpectedDate: "2027-01-15", status: "paused" });
    expect(
      await db.query.financeTransactions.findFirst({
        where: eq(financeTransactions.providerTransactionId, "fixture-pay-2027-01-15"),
      }),
    ).toBeUndefined();
  } finally {
    await database.close();
    await container.stop();
  }
}, 120_000);
