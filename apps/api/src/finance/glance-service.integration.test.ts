import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBalanceSnapshots,
  financeBudgetPlans,
  financeBudgets,
  financeBudgetVersions,
  financeCategories,
  financeGlanceVerdicts,
  financeGoals,
  financeIncomeStreams,
  financeOnboardingStates,
  financeProfiles,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactions,
  financeVerdictPredictions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import type { Principal } from "../types.js";
import { createWorkspaceSettingsService } from "../workspace-settings/service.js";
import { createFinanceGlanceService } from "./glance-service.js";

// Monday, December 7, 2026 in New York; the next payday is Friday the 11th.
const firstRead = new Date("2026-12-07T16:00:00Z");
// The checking balance behind every verdict was last synced half an hour earlier.
const lastSynced = new Date("2026-12-07T15:30:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing glance fixture");
  return value;
}

describe.sequential("Finances glance", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let clock = firstRead;
  const now = () => clock;
  const service = () =>
    createFinanceGlanceService({
      db: database.db,
      now,
      budgets: createFinanceService({ db: database.db, now }),
    });
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-glance" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });
  beforeEach(() => {
    clock = firstRead;
  });

  async function owner() {
    return required(
      (
        await database.db
          .insert(users)
          .values({
            displayName: "Glance owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
  }
  async function checking(
    userId: string,
    values: Partial<typeof financeAccounts.$inferInsert> = {},
  ) {
    return required(
      (
        await database.db
          .insert(financeAccounts)
          .values({
            userId,
            provider: "plaid",
            status: "connected",
            name: "Checking",
            institution: "Synthetic Bank",
            kind: "cash",
            providerType: "depository",
            providerSubtype: "checking",
            providerItemId: `item-${crypto.randomUUID()}`,
            providerAccountId: crypto.randomUUID(),
            balance: 250_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
            syncState: "current",
            lastSyncedAt: lastSynced,
            ...values,
          })
          .returning()
      )[0],
    );
  }
  async function payday(userId: string, accountId: string) {
    await database.db.insert(financeIncomeStreams).values({
      userId,
      accountId,
      payer: "HARBOR PAYROLL",
      displayName: "Harbor payroll",
      cadence: "biweekly",
      expectedAmount: 200_000,
      amountTolerance: 5_000,
      nextExpectedDate: "2026-12-11",
      confidence: 9_700,
      source: "user",
      status: "active",
    });
  }
  async function bill(
    userId: string,
    accountId: string,
    merchant: string,
    amount: number,
    next: string,
  ) {
    return required(
      (
        await database.db
          .insert(financeRecurringObligations)
          .values({
            userId,
            accountId,
            merchant,
            displayName: merchant,
            kind: "bill",
            cadence: "monthly",
            expectedAmount: amount,
            amountTolerance: 500,
            nextExpectedDate: next,
            confidence: 9_000,
            source: "user",
            status: "active",
          })
          .returning()
      )[0],
    );
  }
  /** Checking with $2,500, Friday payday and rent of `rent` due Tuesday. */
  async function ready(rent = 120_000) {
    const person = await owner();
    const account = await checking(person.id);
    await database.db.insert(financeBalanceSnapshots).values(
      ["2026-12-06", "2026-12-07"].map((day) => ({
        userId: person.id,
        accountId: account.id,
        observedAt: new Date(`${day}T15:30:00Z`),
        observedOn: day,
        currencyCode: "USD",
        balanceCents: 250000,
      })),
    );
    await payday(person.id, account.id);
    const rentBill = await bill(person.id, account.id, "Rent", rent, "2026-12-08");
    return { person, account, rentBill };
  }
  async function categories(userId: string) {
    const rows = await database.db
      .insert(financeCategories)
      .values(
        (
          [
            ["Groceries", "groceries", "Spending"],
            ["Dining", "dining", "Spending"],
            ["Shopping", "shopping", "Spending"],
            ["Travel", "travel", "Spending"],
            ["Entertainment", "entertainment", "Spending"],
            ["Subscriptions", "subscriptions", "Spending"],
            ["Housing", "housing", "Essential"],
          ] as const
        ).map(([name, slug, group]) => ({ userId, name, slug, group })),
      )
      .returning();
    return new Map(rows.map((row) => [row.name, row]));
  }
  async function approvedBudget(userId: string, limits: Record<string, number>) {
    const plan = required(
      (await database.db.insert(financeBudgetPlans).values({ userId }).returning())[0],
    );
    await database.db.insert(financeBudgetVersions).values({
      planId: plan.id,
      userId,
      version: 1,
      status: "active",
      effectiveFrom: "2026-12",
      expectedResources: 400_000,
      allocatedTotal: 400_000,
      balanceDelta: 0,
      rationale: "December plan",
      approvedAt: new Date("2026-12-01T12:00:00Z"),
      approvedByActorType: "user",
      approvedByActorId: userId,
    });
    await database.db.insert(financeBudgets).values(
      Object.entries(limits).map(([category, limit]) => ({
        userId,
        category,
        limit,
        month: "2026-12",
      })),
    );
  }
  const settingsContext = (userId: string) => ({
    principal: {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    } as Principal,
    requestId: "finance-glance-settings",
  });

  it("is okay, defaults to the largest flexible budgets and counts pending charges less refunds", async () => {
    const { person, account } = await ready();
    const named = await categories(person.id);
    await approvedBudget(person.id, {
      Groceries: 60_000,
      Dining: 30_000,
      Shopping: 20_000,
      Travel: 40_000,
      Entertainment: 10_000,
      Subscriptions: 50_000,
      Housing: 150_000,
    });
    const spend = (values: Partial<typeof financeTransactions.$inferInsert>) => ({
      userId: person.id,
      accountId: account.id,
      merchant: "Grocer",
      amount: 10_000,
      direction: "expense" as const,
      category: "Groceries",
      transactionDate: "2026-12-02",
      ...values,
    });
    await database.db
      .insert(financeTransactions)
      .values([
        spend({}),
        spend({ amount: 2_500, pending: true, transactionDate: "2026-12-05" }),
        spend({ amount: 1_000, direction: "income", transactionDate: "2026-12-04" }),
        spend({ amount: 7_000, transactionDate: "2026-11-28" }),
      ]);
    await database.db.insert(financeGoals).values([
      {
        userId: person.id,
        name: "Trip",
        targetAmount: 300_000,
        currentAmount: 50_000,
        priority: "medium",
      },
      {
        userId: person.id,
        name: "Emergency fund",
        targetAmount: 1_000_000,
        currentAmount: 120_000,
        priority: "high",
        deadline: "2027-06-30",
      },
    ]);

    // Reading never writes; the verdict is recorded when its inputs change.
    await service().getFinanceGlance(person.id);
    expect(
      await database.db
        .select()
        .from(financeGlanceVerdicts)
        .where(eq(financeGlanceVerdicts.userId, person.id)),
    ).toEqual([]);
    await service().recordFinanceGlanceVerdict(person.id);
    const glance = await service().getFinanceGlance(person.id);
    expect(glance).toMatchObject({
      state: "okay",
      headline: "You’re okay",
      reason: "$1,300 left until Friday",
      reasonCode: "okay",
      currencyCode: "USD",
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
      nextBill: {
        name: "Rent",
        amountCents: 120_000,
        dueDate: "2026-12-08",
        coveredBeforePayday: true,
      },
      openQuestions: 0,
      goal: {
        name: "Emergency fund",
        savedCents: 120_000,
        targetCents: 1_000_000,
        targetDate: "2027-06-30",
      },
      // The balance's own time, not the request's.
      computedAt: lastSynced.toISOString(),
      lastVerdictChange: { from: null, to: "okay", changedAt: firstRead.toISOString() },
    });
    expect(glance.categories).toEqual([
      {
        categoryId: named.get("Groceries")?.id,
        name: "Groceries",
        budgetCents: 60_000,
        // $100 posted + $25 pending - $10 refund; November is excluded.
        spentCents: 11_500,
        leftCents: 48_500,
      },
      expect.objectContaining({ name: "Travel", spentCents: 0, leftCents: 40_000 }),
      expect.objectContaining({ name: "Dining" }),
      expect.objectContaining({ name: "Shopping" }),
    ]);
    // The budget status screen keeps its posted-only spent; only the glance asks for pending.
    const status = await createFinanceService({ db: database.db, now }).getBudgetStatus(
      person.id,
      "2026-12",
    );
    expect(status.find((row) => row.budget.category === "Groceries")?.spent).toBe(90);
    expect(JSON.stringify(glance)).not.toMatch(/providerAccount|mask|transactions/i);
  });

  it("uses the person's own chosen flexible categories and rejects another person's", async () => {
    const { person } = await ready();
    const named = await categories(person.id);
    await approvedBudget(person.id, { Groceries: 60_000, Dining: 30_000, Entertainment: 10_000 });
    const stranger = await owner();
    const strangerCategories = await categories(stranger.id);
    const settings = createWorkspaceSettingsService(database.db, now);
    const chosen = [named.get("Entertainment")?.id, named.get("Dining")?.id] as string[];
    await settings.update(
      "finances",
      { expectedRevision: 0, preferences: { financeGlanceCategoryIds: chosen } },
      settingsContext(person.id),
    );
    expect((await service().getFinanceGlance(person.id)).categories.map((row) => row.name)).toEqual(
      ["Entertainment", "Dining"],
    );
    for (const financeGlanceCategoryIds of [
      [strangerCategories.get("Dining")?.id],
      [named.get("Housing")?.id],
    ])
      await expect(
        settings.update(
          "finances",
          { expectedRevision: 1, preferences: { financeGlanceCategoryIds } },
          settingsContext(person.id),
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
    expect(
      (await settings.get(person.id, "finances")).preferences.financeGlanceCategoryIds,
    ).toEqual(chosen);
    await settings.update(
      "finances",
      { expectedRevision: 1, preferences: { financeGlanceCategoryIds: null } },
      settingsContext(person.id),
    );
    expect((await service().getFinanceGlance(person.id)).categories.map((row) => row.name)).toEqual(
      ["Groceries", "Dining", "Entertainment"],
    );
  });

  it("returns no categories without an approved budget", async () => {
    const { person } = await ready();
    await categories(person.id);
    await database.db
      .insert(financeBudgets)
      .values({ userId: person.id, category: "Groceries", limit: 60_000, month: "2026-12" });
    expect((await service().getFinanceGlance(person.id)).categories).toEqual([]);
  });

  /** Safe to spend on the Finances page, in cents. */
  const safeToSpendCents = async (userId: string) =>
    Math.round(
      required(
        (await createFinanceService({ db: database.db, now }).getForecast(userId)).safeToSpend ??
          undefined,
      ) * 100,
    );

  it("counts a manual checking account and dates the verdict by its last edit, as Safe to spend does", async () => {
    const person = await owner();
    await database.db.insert(financeOnboardingStates).values({
      userId: person.id,
      revision: 1,
      completedAt: firstRead,
      automationChoice: "later",
      displayPreferencesReviewed: true,
      updatedAt: firstRead,
    });
    const edited = new Date("2026-12-06T21:00:00Z");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        userId: person.id,
        provider: "manual",
        status: "connected",
        name: "Credit union checking",
        institution: "Credit union",
        kind: "cash",
        balance: 100_000,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10_000,
        syncState: "current",
        updatedAt: edited,
      })
      .returning();
    await payday(person.id, required(account).id);
    await bill(person.id, required(account).id, "Rent", 40_000, "2026-12-08");
    const glance = await service().getFinanceGlance(person.id);
    expect(glance).toMatchObject({
      state: "okay",
      reason: "$600 left until Friday",
      leftToSpend: { amountCents: 60_000, untilDate: "2026-12-11" },
      computedAt: edited.toISOString(),
    });
    expect(glance.leftToSpend?.amountCents).toBe(await safeToSpendCents(person.id));
  });

  it("stops at a saved next payday and leaves out bills still under review, as Safe to spend does", async () => {
    const { person, account } = await ready();
    // Due after the saved payday: Safe to spend leaves it to the next pay period.
    await bill(person.id, account.id, "Car insurance", 50_000, "2026-12-10");
    const unsure = await bill(person.id, account.id, "Maybe a gym", 99_000, "2026-12-08");
    await database.db
      .update(financeRecurringObligations)
      .set({ status: "needs_review" })
      .where(eq(financeRecurringObligations.id, unsure.id));
    await database.db.insert(financeProfiles).values({
      userId: person.id,
      nextPayday: "2026-12-09",
      effectiveDate: "2026-12-01",
    });
    const glance = await service().getFinanceGlance(person.id);
    expect(glance).toMatchObject({
      state: "okay",
      reason: "$1,300 left until Wednesday",
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-09" },
    });
    expect(glance.leftToSpend?.amountCents).toBe(await safeToSpendCents(person.id));
  });

  it("can't tell, with no amount, while any spending account is still syncing", async () => {
    const { person } = await ready();
    await checking(person.id, { name: "Joint checking", syncState: "stale", balance: 40_000 });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reason: "nohmi is still syncing your accounts",
      reasonCode: "syncing",
      leftToSpend: null,
    });
  });

  it("gives a heads up when bills leave the person short and records each verdict change once", async () => {
    const { person, rentBill } = await ready();
    expect(await service().recordFinanceGlanceVerdict(person.id)).toBe("okay");
    await database.db
      .update(financeRecurringObligations)
      .set({ expectedAmount: 300_000 })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    clock = new Date("2026-12-07T18:00:00Z");
    await service().recordFinanceGlanceVerdict(person.id);
    const short = await service().getFinanceGlance(person.id);
    expect(short).toMatchObject({
      state: "heads_up",
      headline: "Heads up",
      reason: "Bills before Friday leave you $500 short",
      reasonCode: "short_before_payday",
      leftToSpend: { amountCents: -50_000, untilDate: "2026-12-11" },
      nextBill: { name: "Rent", coveredBeforePayday: false },
      lastVerdictChange: { from: "okay", to: "heads_up", changedAt: clock.toISOString() },
    });
    const changedAt = clock.toISOString();
    clock = new Date("2026-12-07T19:00:00Z");
    await service().recordFinanceGlanceVerdict(person.id);
    expect((await service().getFinanceGlance(person.id)).lastVerdictChange).toEqual({
      from: "okay",
      to: "heads_up",
      changedAt,
    });
    expect(
      await database.db
        .select()
        .from(financeGlanceVerdicts)
        .where(eq(financeGlanceVerdicts.userId, person.id)),
    ).toEqual([
      {
        userId: person.id,
        state: "heads_up",
        previousState: "okay",
        changedAt: new Date(changedAt),
      },
    ]);
  });

  it("never calls a bill after payday not covered", async () => {
    // $2,500 cash less a $3,000 savings transfer leaves -$500; the $90 bill on the 20th is after payday.
    const { person, account, rentBill } = await ready();
    await database.db
      .update(financeRecurringObligations)
      .set({ status: "cancelled" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await bill(person.id, account.id, "Power", 9_000, "2026-12-20");
    // A $3,000 savings transfer before payday counts toward left-to-spend but is not a bill.
    const sweep = await bill(person.id, account.id, "Savings sweep", 300_000, "2026-12-09");
    await database.db
      .update(financeRecurringObligations)
      .set({ kind: "savings" })
      .where(eq(financeRecurringObligations.id, sweep.id));
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "heads_up",
      nextBill: { name: "Power", dueDate: "2026-12-20", coveredBeforePayday: null },
    });
  });

  it("rejects stale evidence and changes after the last observation", async () => {
    const { person, account } = await ready();
    clock = new Date("2026-12-09T16:00:00Z");
    expect((await service().getFinanceGlance(person.id)).leftToSpend).toBeNull();
    clock = firstRead;
    await database.db
      .update(financeAccounts)
      .set({ balance: 500000 })
      .where(eq(financeAccounts.id, account.id));
    expect((await service().getFinanceGlance(person.id)).leftToSpend).toBeNull();
  });
  it("withholds both surfaces until two distinct sync days exist", async () => {
    const person = await owner();
    const account = await checking(person.id);
    await payday(person.id, account.id);
    await database.db.insert(financeBalanceSnapshots).values({
      userId: person.id,
      accountId: account.id,
      observedOn: "2026-12-07",
      observedAt: lastSynced,
      balanceCents: 250000,
      currencyCode: "USD",
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      leftToSpend: null,
    });
    expect(
      await createFinanceService({ db: database.db, now }).getForecast(person.id),
    ).toMatchObject({ safeToSpend: null, lowestProjectedBalance: null });
  });
  it("can't tell without a regular payday", async () => {
    const person = await owner();
    const account = await checking(person.id);
    await bill(person.id, account.id, "Rent", 120_000, "2026-12-08");
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      headline: "Can’t tell yet",
      reason: "nohmi hasn’t found a regular payday yet",
      reasonCode: "no_payday",
      leftToSpend: null,
      nextBill: { name: "Rent", coveredBeforePayday: null },
    });
  });

  it("does not ask for sign-in while a Plaid link is still being completed", async () => {
    const { person } = await ready();
    // An account created for a connection that has not finished: needs_reauth, no connection.
    await checking(person.id, {
      status: "needs_reauth",
      institution: "Chase",
      syncState: "stale",
      balance: null,
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "okay",
      reasonCode: "okay",
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
    });
  });

  it("can't tell, with no amount, while a bank needs the person to sign in again", async () => {
    // A connection-wide failure that only reconnecting repairs.
    const other = await ready();
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId: other.person.id,
        provider: "plaid",
        providerItemId: `remote-${crypto.randomUUID()}`,
        encryptedCredentials: {
          ciphertext: "synthetic",
          iv: "synthetic",
          tag: "synthetic",
          version: 1,
        },
        syncState: "blocked",
        syncRecovery: "reconnect",
        syncFailureCount: 1,
        syncError: "Sign in to the bank again.",
        syncErrorCode: "ITEM_LOGIN_REQUIRED",
        syncErrorCategory: "authorization",
      })
      .returning();
    await database.db
      .update(financeAccounts)
      .set({ providerItemRecordId: required(item).id, institution: "Ally" })
      .where(eq(financeAccounts.id, other.account.id));
    expect(await service().getFinanceGlance(other.person.id)).toMatchObject({
      state: "cant_tell",
      reason: "Ally needs you to sign in again",
      reasonCode: "reconnect_needed",
      leftToSpend: null,
      nextBill: { name: "Rent", coveredBeforePayday: null },
    });
  });

  it("can't tell when the spending account's transactions don't explain its balance", async () => {
    const { person, account } = await ready();
    await database.db.insert(financeBalanceSnapshots).values([
      {
        userId: person.id,
        accountId: account.id,
        balanceCents: 300_000,
        currencyCode: "USD",
        observedAt: new Date("2026-12-01T12:00:00Z"),
        observedOn: "2026-12-01",
      },
      {
        userId: person.id,
        accountId: account.id,
        balanceCents: 250_000,
        currencyCode: "USD",
        observedAt: new Date("2026-12-05T12:00:00Z"),
        observedOn: "2026-12-05",
      },
    ]);
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "no_balance",
      reason: `${account.name}’s transactions don’t match its balance yet`,
      leftToSpend: null,
    });
  });

  it("stores what the verdict predicts and scores it after payday", async () => {
    const { person, account } = await ready();
    await expect(service().recordFinanceGlanceVerdict(person.id)).resolves.toBe("okay");
    await service().recordFinanceGlanceVerdict(person.id);
    const [prediction] = await database.db
      .select()
      .from(financeVerdictPredictions)
      .where(eq(financeVerdictPredictions.userId, person.id));
    expect(prediction).toMatchObject({
      state: "okay",
      untilDate: "2026-12-11",
      accountIds: [account.id],
      scoredAt: null,
    });
    const recordedOn = prediction?.recordedOn ?? "";
    const days = [
      "2026-12-05",
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ];
    await database.db.insert(financeBalanceSnapshots).values(
      days
        .filter((day) => day >= recordedOn)
        .map((day, index) => ({
          userId: person.id,
          accountId: account.id,
          balanceCents: 250_000 - index * 10_000,
          currencyCode: "USD",
          observedAt: new Date(`${day}T23:00:00Z`),
          observedOn: day,
        })),
    );
    const before = clock;
    clock = new Date("2026-12-12T12:00:00Z");
    try {
      await service().recordFinanceGlanceVerdict(person.id);
    } finally {
      clock = before;
    }
    const [scored] = await database.db
      .select()
      .from(financeVerdictPredictions)
      .where(eq(financeVerdictPredictions.id, prediction?.id ?? ""));
    expect(scored).toMatchObject({ outcome: "hit", scoredAt: expect.any(Date) });
    await expect(
      createFinanceService({ db: database.db, now }).getLedgerHealth(person.id),
    ).resolves.toMatchObject({ forecast: { scored: 1, verdictHitRate: 1, unmeasured: 0 } });
  });

  it("asks to set up Finances only before onboarding and any connected bank", async () => {
    const person = await owner();
    await service().recordFinanceGlanceVerdict(person.id);
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "not_set_up",
      headline: "Set up Finances",
      reasonCode: "not_set_up",
      leftToSpend: null,
      categories: [],
      nextBill: null,
      goal: null,
      lastVerdictChange: { from: null, to: "not_set_up" },
    });
    await database.db.insert(financeOnboardingStates).values({
      userId: person.id,
      revision: 1,
      completedAt: firstRead,
      automationChoice: "later",
      displayPreferencesReviewed: true,
      updatedAt: firstRead,
    });
    await service().recordFinanceGlanceVerdict(person.id);
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "no_payday",
      lastVerdictChange: { from: "not_set_up", to: "cant_tell" },
    });
  });
});
