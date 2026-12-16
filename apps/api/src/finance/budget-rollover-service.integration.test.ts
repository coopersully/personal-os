import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBudgetAllocations,
  financeBudgetPlans,
  financeBudgetStartPolicies,
  financeBudgetVersions,
  financeCategories,
  financeGoals,
  financeRecurringObligations,
  financesWorkspaceSettings,
  financeTransactionCoverage,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import {
  carriedInByCategory,
  readFinanceBudgetRollover,
  shiftFinanceMonth,
} from "./budget-rollover-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { readFinanceMonthlyWork } from "./monthly-work.js";

const now = new Date("2026-11-02T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing rollover fixture");
  return value;
}

describe("finance month arithmetic", () => {
  it("shifts across years and reads a bare year as January", () => {
    expect(shiftFinanceMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftFinanceMonth("2026-11", 14)).toBe("2028-01");
    expect(shiftFinanceMonth("2026", 0)).toBe("2026-01");
  });
});

describe.sequential("budget rollover and monthly work reads", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-budget-rollover" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function owner() {
    const user = required(
      (
        await database.db
          .insert(users)
          .values({
            displayName: "Rollover owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const category = required(
      (
        await database.db
          .insert(financeCategories)
          .values({ userId: user.id, name: "Food", slug: "food", group: "living" })
          .returning()
      )[0],
    );
    const account = required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId: user.id,
            provider: "manual",
            name: "Cash",
            institution: "Synthetic",
            kind: "cash",
            balance: 20000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10000,
            syncState: "current",
          })
          .returning()
      )[0],
    );
    const plan = required(
      (
        await database.db
          .insert(financeBudgetPlans)
          .values({ userId: user.id, name: "Monthly" })
          .returning()
      )[0],
    );
    let nextVersion = 1;
    const budget = async (
      month: string,
      status: "active" | "retired",
      approvedAt: string,
      lines: Array<Partial<typeof financeBudgetAllocations.$inferInsert>>,
    ) => {
      const total = lines.reduce((sum, line) => sum + (line.amount ?? 0), 0);
      const version = required(
        (
          await database.db
            .insert(financeBudgetVersions)
            .values({
              userId: user.id,
              planId: plan.id,
              version: nextVersion++,
              effectiveFrom: month,
              status,
              approvedAt: new Date(approvedAt),
              approvedByActorType: "user",
              approvedByActorId: user.id,
              expectedResources: total,
              allocatedTotal: total,
              balanceDelta: 0,
              resources: [{ key: "income", kind: "income", amount: total }],
              rationale: `Synthetic ${month} budget`,
            })
            .returning()
        )[0],
      );
      if (lines.length)
        await database.db.insert(financeBudgetAllocations).values(
          lines.map((line, index) => ({
            userId: user.id,
            budgetVersionId: version.id,
            allocationKey: `line-${index}`,
            kind: "spending" as const,
            amount: 0,
            ...line,
          })),
        );
      return version;
    };
    const spend = (values: Partial<typeof financeTransactions.$inferInsert>) =>
      database.db.insert(financeTransactions).values({
        userId: user.id,
        accountId: account.id,
        amount: 1000,
        direction: "expense",
        providerDirection: "expense",
        currencyCode: "USD",
        merchant: "Grocer",
        transactionDate: "2026-10-15",
        ...values,
      });
    const settings = (values: Partial<typeof financesWorkspaceSettings.$inferInsert>) =>
      database.db
        .insert(financesWorkspaceSettings)
        .values({ userId: user.id, revision: 1, ...values });
    return { user, category, account, budget, spend, settings };
  }

  const read = (userId: string, accountIds: string[] | null = null) =>
    database.db.transaction((tx) =>
      readFinanceBudgetRollover({ db: database.db, tx, userId, asOf: now, accountIds }),
    );

  it("closes each month since the first approved budget, through gaps and replaced approvals", async () => {
    const f = await owner();
    const goal = required(
      (
        await database.db
          .insert(financeGoals)
          .values({ userId: f.user.id, name: "Emergency fund", targetAmount: 500000 })
          .returning()
      )[0],
    );
    const [insurance] = await database.db
      .insert(financeRecurringObligations)
      .values({
        userId: f.user.id,
        accountId: f.account.id,
        sourceCurrencyCode: "USD",
        merchant: "GEICO",
        displayName: "Car insurance",
        kind: "bill",
        cadence: "yearly",
        expectedAmount: 3000,
        amountTolerance: 100,
        nextExpectedDate: "2027-10-20",
        confidence: 9000,
        source: "inferred",
        status: "active",
      })
      .returning();
    const august = await f.budget("2026-08", "retired", "2026-08-01T12:00:00Z", [
      { allocationKey: "food", lineGroup: "flexible", categoryId: f.category.id, amount: 6000 },
      {
        allocationKey: "Car insurance set-aside",
        obligationId: required(insurance).id,
        lineGroup: "fixed",
        setAside: true,
        amount: 3000,
      },
      // Names no open bill, so its category's spending meets it instead.
      { allocationKey: "Boat set-aside", lineGroup: "fixed", setAside: true, amount: 1000 },
    ]);
    // An earlier approval for October that a later one replaced.
    await f.budget("2026-10", "retired", "2026-09-30T12:00:00Z", [
      { allocationKey: "food", lineGroup: "flexible", categoryId: f.category.id, amount: 10000 },
    ]);
    const october = await f.budget("2026-10", "retired", "2026-10-01T12:00:00Z", [
      { allocationKey: "food", lineGroup: "flexible", categoryId: f.category.id, amount: 6000 },
      {
        allocationKey: "Car insurance set-aside",
        obligationId: required(insurance).id,
        lineGroup: "fixed",
        setAside: true,
        amount: 3000,
      },
      {
        allocationKey: "emergency",
        kind: "goal",
        lineGroup: "saving",
        goalId: goal.id,
        amount: 1000,
      },
    ]);
    const november = await f.budget("2026-11", "active", "2026-11-01T12:00:00Z", [
      { allocationKey: "food", lineGroup: "flexible", categoryId: f.category.id, amount: 9000 },
      {
        allocationKey: "emergency",
        kind: "goal",
        lineGroup: "saving",
        goalId: goal.id,
        amount: 1000,
      },
    ]);
    // A grocery charge the size of the premium is not the premium.
    await f.spend({ amount: 3000, categoryId: f.category.id, transactionDate: "2026-10-15" });
    await f.spend({ amount: 3000, merchant: "GEICO", transactionDate: "2026-10-20" });
    // A close is confirmed only when October's records were certified complete.
    await database.db.insert(financeTransactionCoverage).values({
      userId: f.user.id,
      accountId: f.account.id,
      fromDate: "2026-10-01",
      throughDate: "2026-10-31",
      timezone: "America/New_York",
      currencyCode: "USD",
      evidenceRef: "verified-october",
      recordedAt: now,
    });

    const defaults = await read(f.user.id);
    expect(defaults.currentMonth).toBe("2026-11");
    expect(defaults.months.map((month) => [month.month, month.state, month.budget])).toEqual([
      ["2026-08", "closed", { id: august.id, version: august.version }],
      ["2026-09", "no_budget", null],
      ["2026-10", "closed", { id: october.id, version: october.version }],
    ]);
    const lines = defaults.months[2]?.close?.lines ?? [];
    expect(lines.find((line) => line.key === "Car insurance set-aside")).toMatchObject({
      spentCents: 3000,
    });
    expect(lines.find((line) => line.key === "food")).toMatchObject({ spentCents: 3000 });
    // Goal lines carry over by default; the unfunded goal line has nowhere else to go.
    expect(defaults.carriedIntoCurrent).toMatchObject({
      budget: { id: november.id, version: november.version },
      lines: [
        {
          key: "emergency",
          lineClass: "goal",
          categoryId: null,
          goalId: goal.id,
          cents: 1000,
        },
      ],
      unplacedCents: 0,
    });
    expect(carriedInByCategory(defaults)).toEqual(new Map());

    await f.settings({ financeRolloverFlexible: "carry_over" });
    const carried = await read(f.user.id);
    expect(carried.carriedIntoCurrent.lines.map((line) => [line.key, line.cents]).sort()).toEqual([
      ["emergency", 1000],
      ["food", 3000],
    ]);
    // Only the spending line counts toward category room; the goal line stays out.
    expect(carriedInByCategory(carried)).toEqual(new Map([[f.category.id, 3000]]));

    await expect(read(f.user.id, [crypto.randomUUID()])).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("reads an unknown owner as nothing closed, in UTC", async () => {
    const empty = await read(crypto.randomUUID());
    expect(empty).toMatchObject({
      currentMonth: "2026-11",
      months: [],
      evidence: { coverage: "none", freshness: null },
      carriedIntoCurrent: { budget: null, lines: [], unplacedCents: 0 },
    });
  });

  async function qualified() {
    const f = await owner();
    const budget = await f.budget("2026-11", "active", "2026-11-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    const context = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: f.user.id,
        actorType: "user",
        userId: f.user.id,
        scopes: new Set(["finances:write"]),
      },
      requestId: "monthly-work",
    });
    const qualifier = createFinanceBudgetBaselineQualificationService({
      db: database.db,
      now: () => now,
    });
    const review = await qualifier.prepare(
      {
        budgetVersionId: budget.id,
        accountIds: [f.account.id],
        month: "2026-11",
        timezone: "America/New_York",
        currency: "USD",
        idempotencyKey: crypto.randomUUID(),
      },
      context,
    );
    await qualifier.confirm(
      {
        reviewId: review.id,
        expectedFingerprint: review.fingerprint,
        idempotencyKey: crypto.randomUUID(),
      },
      context,
    );
    await database.db.insert(financeBudgetStartPolicies).values({
      userId: f.user.id,
      firstMonth: "2026-11",
      revision: 1,
      timezone: "America/New_York",
      approvedBy: f.user.id,
      previewId: crypto.randomUUID(),
      approvedAt: now,
    });
    return f;
  }

  it("reads this month's work over the qualified accounts and the owner's carry settings", async () => {
    const f = await qualified();
    await f.settings({
      financeRolloverFlexible: "carry_over",
      financeRolloverGoals: "reset",
      financeRolloverSetAsides: "reset",
      financeRolloverLeftover: "goal",
    });
    const work = await readFinanceMonthlyWork(database.db, f.user.id, now);
    expect(work).toMatchObject({
      period: "2026-11",
      enabled: true,
      carryover: "by_settings",
      rollover: {
        accountIds: [f.account.id],
        lastClosed: null,
        carriedIntoCurrent: { lines: [], unplacedCents: 0 },
      },
    });
    const guidance = work?.guidance.join(" ") ?? "";
    expect(guidance).toContain(
      "flexible lines carry over, goal lines reset, set-asides reset; other leftover goes to the chosen goal (savings if it is gone).",
    );
    expect(guidance).toContain("$0.00 carried into this month's lines.");
  });

  it("reports no carry at all when every line starts fresh", async () => {
    const f = await qualified();
    await f.settings({
      financeRolloverFlexible: "reset",
      financeRolloverGoals: "reset",
      financeRolloverSetAsides: "reset",
    });
    const work = await readFinanceMonthlyWork(database.db, f.user.id, now);
    expect(work?.carryover).toBe("none");
    expect(work?.guidance.join(" ")).toContain(
      "flexible lines reset, goal lines reset, set-asides reset; other leftover goes to savings.",
    );
  });
});
