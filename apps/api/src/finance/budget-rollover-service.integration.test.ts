import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  executionPolicySettings,
  financeAccounts,
  financeBalanceSnapshots,
  financeBudgetAllocations,
  financeBudgetCloseRevisions,
  financeBudgetPlans,
  financeBudgetStartPolicies,
  financeBudgetVersions,
  financeCategories,
  financeEconomicEvents,
  financeGoals,
  financeMutationRecords,
  financeProviderItems,
  financeRecurringObligations,
  financesWorkspaceSettings,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, desc, eq } from "drizzle-orm";
import { createFinanceBudgetBaselineQualificationService } from "./baseline-qualification-service.js";
import { createFinanceBudgetCloseService } from "./budget-close-service.js";
import { closeSnapshotSchema } from "./budget-close-snapshot.js";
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
    const input: { accountIds: [string, ...string[]]; entitlementRevision: number } = {
      accountIds: [f.account.id],
      entitlementRevision: f.user.entitlementRevision,
    };
    const at = new Date("2027-02-02T16:00:00Z");
    const service = createFinanceBudgetCloseService({ db: database.db, now: () => at });
    const rollover = () =>
      database.db.transaction((tx) =>
        readFinanceBudgetRollover({
          db: database.db,
          tx,
          userId: f.user.id,
          asOf: at,
          accountIds: null,
        }),
      );
    const history = async (month: string) => (await service.status(f.user.id, month)).revisions;
    const snapshots = async (month: string) =>
      (
        await database.db
          .select({ snapshot: financeBudgetCloseRevisions.snapshot })
          .from(financeBudgetCloseRevisions)
          .where(
            and(
              eq(financeBudgetCloseRevisions.userId, f.user.id),
              eq(financeBudgetCloseRevisions.periodMonth, month),
            ),
          )
          .orderBy(desc(financeBudgetCloseRevisions.revision))
      ).map((row) => closeSnapshotSchema.parse(row.snapshot));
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
    return { service, context, input, certify, close, rollover, history, snapshots };
  }

  it("rejects a partial close without a receipt and includes all planning accounts on retry", async () => {
    const f = await owner();
    const wallet = await secondWallet(f.user.id);
    const { service, context, close, certify, history } = await closeFixture(f);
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
    const full = {
      ...partial,
      accountIds: [wallet.id, f.account.id] as [string, ...string[]],
    };
    await expect(service.record(partial, context)).rejects.toMatchObject({ code: "conflict" });
    expect(
      await database.db
        .select()
        .from(financeMutationRecords)
        .where(eq(financeMutationRecords.userId, f.user.id)),
    ).toEqual([]);
    expect(await history(full.month)).toEqual([]);
    const result = await service.record(full, context);
    expect(result.affected[0]?.close?.lines[0]?.spentCents).toBe(6500);
  }, 30_000);

  it("recovers a lost receipt after adding a planning account only while Finances stays granted", async () => {
    const f = await owner();
    const { service, context, close, certify, history } = await closeFixture(f);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      { allocationKey: "food", categoryId: f.category.id, amount: 10000 },
    ]);
    await certify();
    const request = close("2027-01");
    const original = await service.record(request, context);
    await secondWallet(f.user.id);
    expect(await service.record(request, context)).toEqual(original);
    await expect(service.record(close(request.month), context)).rejects.toMatchObject({
      code: "conflict",
    });
    expect((await history(request.month)).map((row) => row.close)).toEqual(
      original.affected.map((row) => row.close),
    );
    const receipts = await database.db
      .select({ key: financeMutationRecords.idempotencyKey })
      .from(financeMutationRecords)
      .where(eq(financeMutationRecords.userId, f.user.id));
    expect(receipts).toEqual([{ key: request.idempotencyKey }]);
    await database.db
      .update(users)
      .set({ workspaceGrants: ["tasks"] })
      .where(eq(users.id, f.user.id));
    await expect(service.record(request, context)).rejects.toMatchObject({ code: "forbidden" });
    await expect(history(request.month)).rejects.toMatchObject({ code: "forbidden" });
  }, 30_000);

  it("uses the approved month's exact account qualification even when other wallets are in planning", async () => {
    const f = await qualified();
    const wallet = await secondWallet(f.user.id);
    const { service, context, close, snapshots } = await closeFixture(f);
    const november = close("2026-11");
    const accountIds: [string, ...string[]] = [wallet.id, f.account.id];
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
    expect((await snapshots("2026-11"))[0]?.basis.accountIds).toEqual([f.account.id]);
  }, 30_000);

  it("keeps a recorded close and its carry after the timezone or planning accounts change", async () => {
    const f = await owner();
    const { service, context, close, certify, rollover, snapshots } = await closeFixture(f);
    await f.settings({ financeRolloverFlexible: "carry_over" });
    const lines = [
      {
        allocationKey: "food",
        lineGroup: "flexible" as const,
        categoryId: f.category.id,
        amount: 10000,
      },
    ];
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", lines);
    await f.budget("2027-02", "active", "2027-02-01T12:00:00Z", lines);
    await certify();
    await service.record(close("2027-01"), context);
    const saved = await snapshots("2027-01");
    expect(saved[0]?.basis.timezone).toBe("America/New_York");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/Chicago" })
      .where(eq(users.id, f.user.id));
    await secondWallet(f.user.id);
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, f.account.id));
    expect(await snapshots("2027-01")).toEqual(saved);
    const carried = await rollover();
    expect(carried.provisionalCarry).toBeUndefined();
    expect(carried.carriedIntoCurrent.lines.map((line) => line.cents)).toEqual([10000]);
    // The records behind the close can no longer be verified, which isn't the same as a change.
    expect(await service.status(f.user.id, "2027-01")).toMatchObject({
      state: "closed",
      changedSinceClose: null,
      blockers: [],
    });
  }, 30_000);

  it("withholds current set-aside carry when its bill is cancelled after the only close", async () => {
    const f = await owner();
    const { service, context, close, certify, rollover, snapshots } = await closeFixture(f);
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
    const saved = await snapshots("2027-01");
    const before = await rollover();
    expect(before.carriedIntoCurrent.lines[0]?.cents).toBe(3000);
    await database.db
      .update(financeRecurringObligations)
      .set({ status: "cancelled" })
      .where(eq(financeRecurringObligations.id, insurance.id));
    const after = await rollover();
    expect(after.carriedIntoCurrent.lines).toEqual([]);
    expect(after.provisionalCarry).toEqual(before.carriedIntoCurrent);
    expect(after.evidence.provisionalMonths).toEqual(["2027-02"]);
    expect(await snapshots("2027-01")).toEqual(saved);
  }, 30_000);

  it("freezes goal priority and rebases January from its own approved inputs only on explicit reopen", async () => {
    const f = await owner();
    const { service, context, certify, close, rollover, snapshots } = await closeFixture(f);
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
    expect(first.affected[0]?.close?.coverage[0]).toMatchObject({ key: "Travel", cents: 1500 });
    expect(await service.record(december, context)).toEqual(first);
    const january = close("2027-01");
    await service.record(january, context);
    const history = () => snapshots(december.month);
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
      (await rollover()).carriedIntoCurrent.lines.find((row) => row.key === "Travel")?.cents;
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
    const [revisedJan, firstJan] = await snapshots(january.month);
    expect(revisedJan?.basis).toEqual(firstJan?.basis);
    expect(revisedJan).toMatchObject({
      operation: "rebase",
      priorMonthRevision: 2,
      result: { revision: 2 },
    });
    expect(await service.status(f.user.id, december.month)).toMatchObject({
      state: "closed",
      changedSinceClose: false,
      revisions: [
        { revision: 2, operation: "reopen", closedBy: "user" },
        { revision: 1, operation: "close", closedBy: "user" },
      ],
      selection: { expectedRevision: 2 },
    });
    await expect(
      service.record({ ...close(december.month), entitlementRevision: 2 }, context),
    ).rejects.toMatchObject({ code: "forbidden" });
    const other = await owner();
    expect((await service.status(other.user.id, december.month)).revisions).toEqual([]);
  }, 30_000);

  it("checks current execution authority even for a lost-response replay", async () => {
    const f = await owner();
    const { service, certify, close, snapshots } = await closeFixture(f);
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
    const history = () => snapshots(cmd.month);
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
    const projected = await database.db.transaction((tx) =>
      readFinanceBudgetRollover({
        db: database.db,
        tx,
        userId: f.user.id,
        asOf: new Date("2027-01-02T16:00:00Z"),
        accountIds: [f.account.id],
      }),
    );
    expect(projected.months[0]?.close?.lines[0]?.spentCents).toBe(0);
    const { service, context, certify, close, rollover, snapshots } = await closeFixture(f);
    await certify();
    const december = await service.record(close("2026-12"), context);
    expect(december.affected[0]?.close?.lines[0]?.spentCents).toBe(0);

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
    expect((await snapshots("2026-12"))[0]?.result).toEqual(december.affected[0]);
    await certify();
    await service.record(close("2027-01"), context);
    const recorded = await rollover();
    expect(recorded.months.map((row) => [row.revision, row.close?.lines[0]?.spentCents])).toEqual([
      [1, 0],
      [1, 4500],
    ]);
  }, 30_000);

  /** A bank-fed account: the item and account agree, and synced within the last day. */
  async function bankFeed(f: Awaited<ReturnType<typeof owner>>, at: Date) {
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId: f.user.id,
        provider: "plaid",
        providerItemId: crypto.randomUUID(),
        encryptedCredentials: { ciphertext: "x", iv: "x", tag: "x", version: 1 } as never,
        syncState: "current",
        lastSyncedAt: at,
      })
      .returning();
    const connection = required(item);
    await database.db
      .update(financeAccounts)
      .set({
        provider: "plaid",
        status: "connected",
        providerAccountId: crypto.randomUUID(),
        providerItemId: connection.providerItemId,
        providerItemRecordId: connection.id,
        syncState: "current",
        lastSyncedAt: at,
      })
      .where(eq(financeAccounts.id, f.account.id));
    const balance = (observedOn: string, balanceCents: number) =>
      database.db.insert(financeBalanceSnapshots).values({
        userId: f.user.id,
        accountId: f.account.id,
        balanceCents,
        currencyCode: "USD",
        observedOn,
        observedAt: new Date(`${observedOn}T20:00:00Z`),
      });
    return { balance };
  }

  it("closes finished months by itself once bank balances prove them, and only once", async () => {
    const f = await owner();
    let at = new Date("2027-02-03T16:00:00Z");
    const { balance } = await bankFeed(f, at);
    // Its balance moves with the market, so no activity could ever prove it. It must not wait on it.
    await database.db.insert(financeAccounts).values({
      userId: f.user.id,
      institution: "Local fixture",
      provider: "manual",
      name: "Retirement",
      kind: "investment",
      currencyCode: "USD",
      status: "manual",
      includeInPlanning: true,
    });
    await f.settings({ financeRolloverFlexible: "carry_over" });
    const lines = [
      {
        allocationKey: "food",
        lineGroup: "flexible" as const,
        categoryId: f.category.id,
        amount: 10000,
      },
    ];
    // December has no balance from before it, so it can never be proven this way.
    await f.budget("2026-12", "retired", "2026-12-01T12:00:00Z", lines);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", lines);
    await f.budget("2027-02", "active", "2027-02-01T12:00:00Z", lines);
    await balance("2026-12-30", 50000);
    await balance("2027-02-02", 47000);
    await f.spend({ amount: 4000, categoryId: f.category.id, transactionDate: "2027-01-20" });
    // The bank says $30 left, the ledger says $40: something is missing.
    const service = createFinanceBudgetCloseService({ db: database.db, now: () => at });
    const closed = async () =>
      (
        await database.db
          .select({ month: financeBudgetCloseRevisions.periodMonth })
          .from(financeBudgetCloseRevisions)
          .where(eq(financeBudgetCloseRevisions.userId, f.user.id))
      ).map((row) => row.month);
    // Too early: the bank hasn't had two settled days after the month.
    await service.closeDue();
    expect(await closed()).toEqual([]);
    at = new Date("2027-02-04T16:00:00Z");
    for (const table of [financeAccounts, financeProviderItems])
      await database.db.update(table).set({ lastSyncedAt: at }).where(eq(table.userId, f.user.id));
    expect(await service.status(f.user.id)).toMatchObject({
      month: "2027-01",
      state: "waiting",
      result: null,
      blockers: [
        { code: "posted_history_unproven", accounts: [{ id: f.account.id, name: "Cash" }] },
      ],
    });
    const later = createFinanceBudgetCloseService({ db: database.db, now: () => at });
    await later.closeDue();
    expect(await closed()).toEqual([]);
    // Purchases on any other kind of account count as spending, so the close still covers it.
    const [prepaid] = await database.db
      .insert(financeAccounts)
      .values({
        userId: f.user.id,
        institution: "Local fixture",
        provider: "manual",
        name: "Prepaid",
        kind: "other",
        currencyCode: "USD",
        status: "manual",
        includeInPlanning: true,
      })
      .returning();
    expect(JSON.stringify((await later.status(f.user.id)).blockers)).toContain("Prepaid");
    await database.db.delete(financeAccounts).where(eq(financeAccounts.id, required(prepaid).id));
    await f.spend({
      amount: 1000,
      direction: "income",
      providerDirection: "income",
      transactionDate: "2027-01-25",
    });
    const [uncategorized] = await f
      .spend({ amount: 500, transactionDate: "2027-01-26" })
      .returning();
    await balance("2027-02-01", 46500);
    await database.db
      .update(financeBalanceSnapshots)
      .set({ balanceCents: 46500 })
      .where(
        and(
          eq(financeBalanceSnapshots.userId, f.user.id),
          eq(financeBalanceSnapshots.observedOn, "2027-02-02"),
        ),
      );
    expect(await later.status(f.user.id)).toMatchObject({
      state: "ready",
      uncategorized: { count: 1, netCents: 500 },
      priorUnclosedMonth: "2026-12",
      result: { close: { lines: [{ spentCents: 4000 }] } },
    });
    // A purchase without a category waits, quietly, and is not retried on every tick.
    const again = createFinanceBudgetCloseService({ db: database.db, now: () => at });
    await again.closeDue();
    expect(await closed()).toEqual([]);
    await database.db
      .update(financeTransactions)
      .set({ categoryId: f.category.id })
      .where(eq(financeTransactions.id, required(uncategorized).id));
    await again.closeDue();
    expect(await closed()).toEqual([]);
    at = new Date(at.getTime() + 7 * 60 * 60 * 1_000);
    await again.closeDue();
    await createFinanceBudgetCloseService({ db: database.db, now: () => at }).closeDue();
    expect(await closed()).toEqual(["2027-01"]);
    expect(await again.status(f.user.id)).toMatchObject({
      state: "closed",
      changedSinceClose: false,
      revisions: [{ closedBy: "system", priorMonthRevision: null }],
    });
    const events = await database.db
      .select({ action: auditEvents.action, actor: auditEvents.actorType })
      .from(auditEvents)
      .where(eq(auditEvents.userId, f.user.id));
    expect(events).toEqual([{ action: "finance.month_closed", actor: "system" }]);

    // February starts with January's recorded money, and a late posting is reported, not absorbed.
    const carry = () =>
      database.db.transaction((tx) =>
        readFinanceBudgetRollover({
          db: database.db,
          tx,
          userId: f.user.id,
          asOf: at,
          accountIds: null,
        }),
      );
    expect((await carry()).carriedIntoCurrent.lines.map((line) => line.cents)).toEqual([5500]);
    expect((await carry()).provisionalCarry).toBeUndefined();
    await f.spend({ amount: 700, categoryId: f.category.id, transactionDate: "2027-01-31" });
    await database.db
      .update(financeBalanceSnapshots)
      .set({ balanceCents: 45800 })
      .where(
        and(
          eq(financeBalanceSnapshots.userId, f.user.id),
          eq(financeBalanceSnapshots.observedOn, "2027-02-02"),
        ),
      );
    expect(await again.status(f.user.id)).toMatchObject({ changedSinceClose: true });
    expect((await carry()).carriedIntoCurrent.lines.map((line) => line.cents)).toEqual([5500]);
  }, 30_000);

  it("lists every blocker and asks before leaving an earlier month's carry behind", async () => {
    const f = await owner();
    const { service, context, close, certify } = await closeFixture(f);
    const lines = [{ allocationKey: "food", categoryId: f.category.id, amount: 10000 }];
    expect(await service.status(f.user.id)).toMatchObject({ state: "no_budget", result: null });
    expect(await service.status(f.user.id, "2027-02")).toMatchObject({ state: "open" });
    await expect(service.record(close("2027-02"), context)).rejects.toMatchObject({
      code: "invalid_request",
    });
    await f.budget("2026-12", "retired", "2026-12-01T12:00:00Z", lines);
    await f.budget("2027-01", "retired", "2027-01-01T12:00:00Z", [
      ...lines,
      { allocationKey: "boat", lineGroup: "fixed", setAside: true, amount: 100 },
    ]);
    await f.spend({
      amount: 900,
      direction: "transfer",
      providerDirection: null,
      transactionDate: "2027-01-09",
    });
    await database.db
      .update(financeAccounts)
      .set({ ownershipType: "unknown", ownershipShareBps: null })
      .where(eq(financeAccounts.id, f.account.id));
    const waiting = await service.status(f.user.id);
    expect(waiting.state).toBe("waiting");
    expect(waiting.blockers.map((row) => row.code).sort()).toEqual([
      "ownership_unknown",
      "posted_history_unproven",
      "set_aside_unlinked",
      "unresolved_transactions",
    ]);
    await expect(service.record(close("2027-01"), context)).rejects.toMatchObject({
      code: "conflict",
      details: { blockers: waiting.blockers },
    });
    await database.db.delete(financeTransactions).where(eq(financeTransactions.userId, f.user.id));
    await database.db
      .delete(financeBudgetAllocations)
      .where(
        and(
          eq(financeBudgetAllocations.userId, f.user.id),
          eq(financeBudgetAllocations.allocationKey, "boat"),
        ),
      );
    await database.db
      .update(financeBudgetVersions)
      .set({
        expectedResources: 10000,
        allocatedTotal: 10000,
        resources: [{ key: "income", kind: "income", amount: 10000 }],
      })
      .where(eq(financeBudgetVersions.userId, f.user.id));
    await database.db
      .update(financeAccounts)
      .set({ ownershipType: "individual", ownershipShareBps: 10000 })
      .where(eq(financeAccounts.id, f.account.id));
    await certify();
    await expect(service.record(close("2027-01"), context)).rejects.toThrow(
      "Close 2026-12 first, or start fresh",
    );
    await service.record({ ...close("2027-01"), startFresh: true }, context);
    // Closing December afterwards corrects January from its own saved evidence.
    const december = await service.record(close("2026-12"), context);
    expect(december.affected.map((row) => [row.month, row.revision])).toEqual([
      ["2026-12", 1],
      ["2027-01", 2],
    ]);
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "EUR" })
      .where(eq(financeAccounts.id, f.account.id));
    await database.db
      .delete(financeBudgetCloseRevisions)
      .where(eq(financeBudgetCloseRevisions.userId, f.user.id));
    expect(await service.status(f.user.id)).toMatchObject({
      state: "waiting",
      blockers: [{ code: "accounts_unsupported", accounts: [{ name: "Cash" }] }],
    });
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
