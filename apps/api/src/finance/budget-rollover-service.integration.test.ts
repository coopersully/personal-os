import { resolve } from "node:path";
import {
  accessTokens,
  createDatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeBudgetAllocations,
  financeBudgetPlans,
  financeBudgetStartPolicies,
  financeBudgetVersions,
  financeCategories,
  financeEconomicEvents,
  financeGoals,
  financeMutationRecords,
  financeRecurringObligations,
  financesWorkspaceSettings,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { type BudgetCloseAccess, createFinanceBudgetCloseService } from "./budget-close-service.js";
import {
  carriedInByCategory,
  readFinanceBudgetRollover,
  shiftFinanceMonth,
} from "./budget-rollover-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { readFinanceMonthlyWork } from "./monthly-work.js";
import { projectFinanceSpending } from "./spending-contributions.js";
import { loadFinanceSpendingEvidence } from "./spending-evidence.js";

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
    // Fixture only until the serialized migration lands.
    await database.db.execute(sql`CREATE TABLE finance_budget_close_revisions (
      user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period_month text NOT NULL,
      revision integer NOT NULL CHECK (revision > 0),
      cutoff timestamptz NOT NULL,
      snapshot jsonb NOT NULL,
      PRIMARY KEY (user_id, period_month, revision)
    )`);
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

  async function secondWallet(userId: string) {
    return required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId,
            provider: "manual",
            name: "Second wallet",
            institution: "Synthetic",
            kind: "cash",
            balance: 1200,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10000,
            syncState: "current",
          })
          .returning()
      )[0],
    );
  }

  async function insuranceBill(f: Awaited<ReturnType<typeof owner>>) {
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
    return required(insurance);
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
    const insurance = await insuranceBill(f);
    const august = await f.budget("2026-08", "retired", "2026-08-01T12:00:00Z", [
      { allocationKey: "food", lineGroup: "flexible", categoryId: f.category.id, amount: 6000 },
      {
        allocationKey: "Car insurance set-aside",
        obligationId: insurance.id,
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
        obligationId: insurance.id,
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

  async function closeFixture(f: Awaited<ReturnType<typeof owner>>) {
    const context = await loadFinanceAuthorization({
      db: database.db,
      principal: {
        actorId: f.user.id,
        actorType: "user",
        userId: f.user.id,
        scopes: new Set(["finances:write"]),
      },
      requestId: "close",
    });
    const input = { accountIds: [f.account.id], entitlementRevision: 3 };
    const grant: Awaited<ReturnType<BudgetCloseAccess>> = {
      allowed: true,
      allowedAccountIds: input.accountIds,
      entitlements: { userId: f.user.id, revision: 3, workspaces: ["finances"] },
    };
    const service = createFinanceBudgetCloseService({
      db: database.db,
      now: () => new Date("2027-02-02T16:00:00Z"),
      access: async () => grant,
    });
    const certify = (accountId = f.account.id) =>
      database.db.insert(financeTransactionCoverage).values({
        userId: f.user.id,
        accountId,
        fromDate: "2026-12-01",
        throughDate: "2027-01-31",
        timezone: "America/New_York",
        currencyCode: "USD",
        evidenceRef: "verified-interval",
        recordedAt: new Date("2027-02-01T16:00:00Z"),
      });
    const close = (month: string) => ({
      ...input,
      month,
      operation: "close" as const,
      expectedRevision: 0,
      idempotencyKey: crypto.randomUUID(),
    });
    return { service, context, grant, input, certify, close };
  }

  it("rejects a partial close without a receipt and includes all planning accounts on retry", async () => {
    const f = await owner();
    const wallet = await secondWallet(f.user.id);
    const { service, context, grant, close, certify } = await closeFixture(f);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await f.spend({
      accountId: wallet.id,
      categoryId: f.category.id,
      amount: 6500,
      transactionDate: "2027-01-09",
    });
    await certify();
    await certify(wallet.id);
    const partial = close("2027-01");
    const full = { ...partial, accountIds: [wallet.id, f.account.id] };
    await expect(service.record(full, context)).rejects.toMatchObject({ code: "forbidden" });
    grant.allowedAccountIds = full.accountIds;
    await expect(service.record(partial, context)).rejects.toMatchObject({ code: "conflict" });
    expect(
      await database.db
        .select()
        .from(financeMutationRecords)
        .where(eq(financeMutationRecords.userId, f.user.id)),
    ).toEqual([]);
    expect(await service.history(full, context)).toEqual([]);
    const result = await service.record(full, context);
    expect(result.affected[0]?.close.lines[0]?.spentCents).toBe(6500);
    await expect(service.history(partial, context)).rejects.toMatchObject({ code: "conflict" });
  }, 30_000);

  it("recovers a lost receipt after adding a planning account only while the original source remains authorized", async () => {
    const f = await owner();
    const { service, context, grant, close, certify } = await closeFixture(f);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await certify();
    const request = close("2027-01");
    const original = await service.record(request, context);
    const wallet = await secondWallet(f.user.id);
    expect(await service.record(request, context)).toEqual(original);
    await expect(service.record(close(request.month), context)).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await service.history(request, context)).map((row) => row.result)).toEqual(
      original.affected,
    );
    const receipts = await database.db
      .select({ key: financeMutationRecords.idempotencyKey })
      .from(financeMutationRecords)
      .where(eq(financeMutationRecords.userId, f.user.id));
    expect(receipts).toEqual([{ key: request.idempotencyKey }]);
    grant.allowedAccountIds = [wallet.id];
    await expect(service.record(request, context)).rejects.toMatchObject({ code: "forbidden" });
  }, 30_000);

  it("uses the approved month's exact account qualification even when other wallets are in planning", async () => {
    const f = await qualified();
    const wallet = await secondWallet(f.user.id);
    const { service, context, grant, close } = await closeFixture(f);
    const november = close("2026-11");
    const accountIds = [wallet.id, f.account.id];
    grant.allowedAccountIds = accountIds;
    await database.db.insert(financeTransactionCoverage).values({
      userId: f.user.id,
      accountId: f.account.id,
      fromDate: "2026-11-01",
      throughDate: "2026-11-30",
      timezone: "America/New_York",
      currencyCode: "USD",
      evidenceRef: "verified-november",
      recordedAt: new Date("2026-12-01T16:00:00Z"),
    });
    await expect(service.record({ ...november, accountIds }, context)).rejects.toMatchObject({
      code: "conflict",
    });
    const result = await service.record(november, context);
    expect(result.affected[0]?.month).toBe("2026-11");
    expect((await service.history(november, context))[0]?.basis.accountIds).toEqual([f.account.id]);
  }, 30_000);

  it("keeps history readable after timezone and planning changes but blocks incompatible carry", async () => {
    const f = await owner();
    const { service, context, grant, input, close, certify } = await closeFixture(f);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await certify();
    const january = close("2027-01");
    await service.record(january, context);
    const history = () => service.history(january, context);
    const saved = await history();
    expect(saved[0]?.basis.timezone).toBe("America/New_York");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/Chicago" })
      .where(eq(users.id, f.user.id));
    expect(await history()).toEqual(saved);
    await expect(service.rollover(input, context)).rejects.toMatchObject({ code: "conflict" });
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, f.user.id));
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, f.account.id));
    expect(await history()).toEqual(saved);
    await expect(service.rollover(input, context)).rejects.toMatchObject({ code: "conflict" });
    grant.allowedAccountIds = [];
    await expect(history()).rejects.toMatchObject({ code: "forbidden" });
  }, 30_000);

  it("withholds current set-aside carry when its bill is cancelled after the only close", async () => {
    const f = await owner();
    const { service, context, input, close, certify } = await closeFixture(f);
    const insurance = await insuranceBill(f);
    const lines = [
      {
        allocationKey: "Car insurance",
        obligationId: insurance.id,
        lineGroup: "fixed" as const,
        setAside: true,
        amount: 3000,
      },
    ];
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", lines);
    await f.budget("2027-02", "active", "2027-02-01T12:00:00Z", lines);
    await certify();
    const january = close("2027-01");
    await service.record(january, context);
    const saved = await service.history(january, context);
    const before = await service.rollover(input, context);
    expect(before.carriedIntoCurrent.lines[0]?.cents).toBe(3000);
    await database.db
      .update(financeRecurringObligations)
      .set({ status: "cancelled" })
      .where(eq(financeRecurringObligations.id, insurance.id));
    const after = await service.rollover(input, context);
    expect(after.carriedIntoCurrent.lines).toEqual([]);
    expect(after.provisionalCarry).toEqual(before.carriedIntoCurrent);
    expect(after.evidence.provisionalMonths).toEqual(["2027-02"]);
    expect(await service.history(january, context)).toEqual(saved);
  }, 30_000);

  it("freezes goal priority and rebases January from its own approved inputs only on explicit reopen", async () => {
    const f = await owner();
    const { service, context, grant, input, certify, close } = await closeFixture(f);
    const goals = await database.db
      .insert(financeGoals)
      .values([
        { userId: f.user.id, name: "Travel", targetAmount: 50000, priority: "low" },
        { userId: f.user.id, name: "Home", targetAmount: 50000, priority: "high" },
      ])
      .returning();
    const lines = goals.map((row) => ({
      allocationKey: row.name,
      kind: "goal" as const,
      lineGroup: "saving" as const,
      goalId: row.id,
      amount: 2000,
    }));
    const budget = await f.budget("2026-12", "retired", "2026-12-01T12:00:00Z", lines);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", lines);
    await f.budget("2027-02", "active", "2027-02-01T12:00:00Z", lines);
    await f.spend({ amount: 1500, transactionDate: "2026-12-15" });
    const december = close("2026-12");
    await expect(service.record(december, context)).rejects.toMatchObject({ code: "conflict" });
    await certify();
    const first = await service.record(december, context);
    expect(first.affected[0]?.close.coverage[0]).toMatchObject({ key: "Travel", cents: 1500 });
    expect(await service.record(december, context)).toEqual(first);
    const january = close("2027-01");
    await service.record(january, context);
    const history = () => service.history({ ...input, month: december.month }, context);
    const [snapshot] = await history();
    expect(snapshot).toMatchObject({
      actor: { type: "user", id: f.user.id },
      basis: {
        plan: { budgetVersionId: budget.id, approvedByActorId: f.user.id },
        postings: [{ contribution: { netCents: 1500 } }],
      },
      result: { revision: 1 },
    });
    for (const goal of goals)
      await database.db
        .update(financeGoals)
        .set({ priority: goal.priority === "low" ? "high" : "low" })
        .where(eq(financeGoals.id, goal.id));
    // A newer January approval must not replace the already closed plan on a December correction.
    await f.budget(
      "2027-01",
      "retired",
      "2027-02-02T11:00:00Z",
      lines.map((item) => ({ ...item, amount: 3000 })),
    );
    const carry = async () =>
      (await service.rollover(input, context)).carriedIntoCurrent.lines.find(
        (row) => row.key === "Travel",
      )?.cents;
    expect(await carry()).toBe(2500);
    expect(await history()).toEqual([snapshot]);
    const reopen = () =>
      service.record(
        { ...close(december.month), operation: "reopen", expectedRevision: 1 },
        context,
      );
    const attempts = await Promise.allSettled([reopen(), reopen()]);
    expect(attempts.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find((entry) => entry.status === "rejected")).toMatchObject({
      reason: { code: "conflict" },
    });
    await expect(reopen()).rejects.toMatchObject({ code: "conflict" });
    const revisions = await history();
    expect(revisions[1]).toEqual(snapshot);
    expect(revisions[0]?.result.close.coverage[0]).toMatchObject({ key: "Home", cents: 1500 });
    expect(await carry()).toBe(4000);
    const [revisedJan, firstJan] = await service.history(
      { ...input, month: january.month },
      context,
    );
    expect(revisedJan?.basis).toEqual(firstJan?.basis);
    expect(revisedJan).toMatchObject({
      operation: "rebase",
      priorMonthRevision: 2,
      result: { revision: 2 },
    });
    await expect(
      service.history({ ...input, month: december.month, entitlementRevision: 2 }, context),
    ).rejects.toMatchObject({ code: "forbidden" });
    const alternate = await secondWallet(f.user.id);
    grant.allowedAccountIds = [alternate.id];
    await expect(
      service.rollover({ ...input, accountIds: [alternate.id] }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.history({ ...input, accountIds: [alternate.id], month: december.month }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "EUR" })
      .where(eq(financeAccounts.id, alternate.id));
    await expect(
      service.rollover({ ...input, accountIds: [alternate.id] }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    const other = await owner();
    grant.allowedAccountIds = [other.account.id];
    await expect(
      service.history({ ...input, accountIds: [other.account.id], month: december.month }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    grant.allowedAccountIds = [];
    await expect(history()).rejects.toMatchObject({ code: "forbidden" });
    grant.allowedAccountIds = input.accountIds;
    grant.entitlements = { userId: other.user.id, revision: 3, workspaces: ["finances"] };
    await expect(history()).rejects.toMatchObject({ code: "forbidden" });
    grant.entitlements = { userId: f.user.id, revision: 3, workspaces: ["tasks"] };
    await expect(history()).rejects.toMatchObject({ code: "forbidden" });
    grant.entitlements = null;
    await expect(service.record(december, context)).rejects.toMatchObject({ code: "forbidden" });
  }, 30_000);

  it("checks current execution authority even for a lost-response replay", async () => {
    const f = await owner();
    const { service, certify, close, input, context } = await closeFixture(f);
    await f.budget("2026-12", "retired", "2026-12-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await certify();
    const userId = f.user.id;
    const token = required(
      (
        await database.db
          .insert(accessTokens)
          .values({
            userId,
            name: "Close",
            tokenHash: crypto.randomUUID(),
            scopes: ["finances:write", "finances:execute"],
          })
          .returning()
      )[0],
    );
    await database.db.insert(executionPolicySettings).values({ userId, reviewBypassEnabled: true });
    const agent = await loadFinanceAuthorization({
      db: database.db,
      requestId: "agent-close",
      principal: {
        userId,
        actorId: token.id,
        actorType: "agent",
        scopes: new Set(token.scopes),
      },
    });
    const cmd = close("2026-12");
    const result = await service.record(cmd, agent);
    expect(await service.record(cmd, agent)).toEqual(result);
    expect(agent.requiresApprovalBypass).toBeUndefined();
    const history = () => service.history({ ...input, month: cmd.month }, context);
    expect((await history())[0]?.actor).toEqual({ type: "agent", id: token.id });
    await database.db
      .update(executionPolicySettings)
      .set({ reviewBypassEnabled: false })
      .where(eq(executionPolicySettings.userId, userId));
    await expect(service.record(cmd, agent)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.record({ ...close(cmd.month), operation: "reopen", expectedRevision: 1 }, agent),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await history()).toHaveLength(1);
  }, 30_000);

  it("excludes a December authorization from the posted close", async () => {
    const f = await owner();
    await f.budget("2026-12", "active", "2026-12-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await f.spend({
      amount: 6000,
      categoryId: f.category.id,
      transactionDate: "2026-12-31",
      pending: true,
      providerTransactionId: "december-authorization",
    });
    const scope = {
      from: "2026-12-01",
      through: "2026-12-31",
      timezone: "America/New_York",
      accountIds: [f.account.id],
      categoryIds: null,
      basis: "personal_cost" as const,
      includePending: true,
      subtractRefunds: true,
    };
    const live = await loadFinanceSpendingEvidence(
      database.db,
      f.user.id,
      "2026-12-31T18:00:00Z",
      scope,
    );
    expect(projectFinanceSpending(live, scope).contributions.map((row) => row.netCents)).toEqual([
      6000,
    ]);
    const rollover = await database.db.transaction((tx) =>
      readFinanceBudgetRollover({
        db: database.db,
        tx,
        userId: f.user.id,
        asOf: new Date("2027-01-02T16:00:00Z"),
        accountIds: [f.account.id],
      }),
    );
    expect(rollover.months[0]?.close?.lines[0]?.spentCents).toBe(0);
    const { service, context, certify, close, input } = await closeFixture(f);
    await certify();
    const december = await service.record(close("2026-12"), context);
    expect(december.affected[0]?.close.lines[0]?.spentCents).toBe(0);

    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    const purchase = required(
      (
        await f
          .spend({
            amount: 6500,
            categoryId: f.category.id,
            transactionDate: "2027-01-02",
            providerTransactionId: "january-posting",
            pendingTransactionId: "december-authorization",
          })
          .returning()
      )[0],
    );
    const refund = required(
      (
        await f
          .spend({
            amount: 2000,
            categoryId: f.category.id,
            transactionDate: "2027-01-04",
            direction: "income",
            providerDirection: "income",
          })
          .returning()
      )[0],
    );
    const event = required(
      (
        await database.db
          .insert(financeEconomicEvents)
          .values({
            userId: f.user.id,
            kind: "refund",
            stableKey: crypto.randomUUID(),
          })
          .returning()
      )[0],
    );
    await database.db.insert(financeTransactionRelationships).values({
      userId: f.user.id,
      economicEventId: event.id,
      transactionIds: [purchase.id, refund.id],
      relationship: "refund",
      rationale: "Partial credit",
      provenance: {
        actorId: f.user.id,
        actorType: "user",
        confidence: null,
        evidence: {},
        maintenanceRunId: null,
        observedAt: "2027-01-04T18:00:00Z",
        requestId: null,
        sourceId: null,
      },
    });
    const january = await database.db.transaction((tx) =>
      readFinanceBudgetRollover({
        db: database.db,
        tx,
        userId: f.user.id,
        asOf: new Date("2027-02-02T16:00:00Z"),
        accountIds: [f.account.id],
      }),
    );
    expect(january.months.map((row) => row.close?.lines[0]?.spentCents)).toEqual([0, 4500]);
    // Bank postings invalidate the prior statement interval. The saved December close survives.
    await expect(service.record(close("2027-01"), context)).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await service.history({ ...input, month: "2026-12" }, context))[0]?.result).toEqual(
      december.affected[0],
    );
    await certify();
    await service.record(close("2027-01"), context);
    const recorded = await service.rollover(input, context);
    expect(recorded.months.map((row) => [row.revision, row.close?.lines[0]?.spentCents])).toEqual([
      [1, 0],
      [1, 4500],
    ]);
  }, 30_000);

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
