import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBalanceInclusions,
  financeBalanceSnapshots,
  financeBudgetPlans,
  financeBudgets,
  financeBudgetVersions,
  financeCashBalanceBases,
  financeCategories,
  financeForecastPredictions,
  financeGlanceVerdicts,
  financeGoals,
  financeIncomeStreams,
  financeOnboardingStates,
  financeProfiles,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactionCoverage,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createWorkspaceSettingsService } from "../workspace-settings/service.js";
import { createFinanceDiagnosticsService } from "./diagnostics-service.js";
import { createFinanceForecastScoringService } from "./forecast-scoring-service.js";
import { createFinanceGlanceService } from "./glance-service.js";
import {
  qualifyPayday,
  readFinanceLeftToSpendRows,
  readFinancePlanningDate,
  readPaydayBasis,
} from "./payday-read.js";
import { createFinancePositionService } from "./position-service.js";
import { rememberGaps } from "./provider-history-gaps.js";
import { createFinanceService } from "./service.js";
import { createFinanceSetupDraftService } from "./setup-draft-service.js";
import { createFinanceSpendingService } from "./spending-service.js";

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
    const providerItemId = `item-${crypto.randomUUID()}`;
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId,
        provider: "plaid",
        providerItemId,
        syncState: "current",
        lastSyncedAt: lastSynced,
        encryptedCredentials: { ciphertext: "fixture", iv: "fixture", tag: "fixture", version: 1 },
      })
      .returning();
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
            providerItemId,
            providerItemRecordId: values.status === "needs_reauth" ? null : required(item).id,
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
      setupPayReviewedAt: new Date("2026-12-04T12:00:00Z"),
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
    await payday(person.id, account.id);
    const rentBill = await bill(person.id, account.id, "Rent", rent, "2026-12-08");
    return { person, account, rentBill };
  }
  it("withholds the amount until posted transactions explain the bank balance", async () => {
    const { person, account } = await ready();
    const db = database.db;
    const budgets = createFinanceService({ db, now });
    const snapshot = (observedOn: string, balanceCents: number) => ({
      userId: person.id,
      accountId: account.id,
      observedAt: new Date(`${observedOn}T20:00:00Z`),
      observedOn,
      balanceCents,
      currencyCode: "USD",
    });
    // The balance fell $100 between two settled days with no transaction to explain it.
    await db
      .insert(financeBalanceSnapshots)
      .values([snapshot("2026-12-01", 260_000), snapshot("2026-12-05", 250_000)]);
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "cant_tell",
      reasonCode: "balance_review",
      reason: "Checking’s balance changed by more than its transactions explain",
      leftToSpend: null,
    });
    await expect(budgets.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "balance_review",
      unreconciledAccounts: ["Checking"],
    });
    const health = await budgets.getLedgerHealth(person.id);
    expect(health.balanceReconciliation).toEqual([
      {
        state: "broken",
        accountId: account.id,
        from: "2026-12-01",
        through: "2026-12-05",
        gapCents: -10_000,
      },
    ]);
    expect(health.repairSuggestions).toEqual([
      expect.objectContaining({ accountId: account.id, reason: "balance_mismatch" }),
    ]);
    // The bank delivers the charge; the ledger now explains the balance.
    await db.insert(financeTransactions).values({
      userId: person.id,
      accountId: account.id,
      merchant: "Grocer",
      amount: 10_000,
      direction: "expense",
      providerDirection: "expense",
      currencyCode: "USD",
      pending: false,
      transactionDate: "2026-12-03",
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "okay",
      leftToSpend: { amountCents: 130_000 },
    });
    await expect(budgets.getForecast(person.id)).resolves.not.toHaveProperty(
      "unreconciledAccounts",
    );
    expect((await budgets.getLedgerHealth(person.id)).balanceReconciliation).toEqual([
      { state: "reconciled", accountId: account.id, from: "2026-12-01", through: "2026-12-05" },
    ]);
    // On the oldest day still read, a charge posted after that day's balance is timing too.
    await db.insert(financeBalanceSnapshots).values(snapshot("2026-11-02", 265_000));
    await db.insert(financeTransactions).values({
      userId: person.id,
      accountId: account.id,
      merchant: "Pharmacy",
      amount: 5_000,
      direction: "expense",
      providerDirection: "expense",
      currencyCode: "USD",
      pending: false,
      transactionDate: "2026-11-02",
    });
    expect((await budgets.getLedgerHealth(person.id)).balanceReconciliation).toEqual([
      { state: "reconciled", accountId: account.id, from: "2026-11-02", through: "2026-12-05" },
    ]);
  });
  it("records a forecast once a day and scores it after payday from later balances", async () => {
    const { person, account } = await ready();
    const db = database.db;
    const scoring = createFinanceForecastScoringService({
      db,
      finances: createFinanceService({ db, now }),
    });
    await expect(scoring.recordAndScoreFinanceForecasts(person.id, clock)).resolves.toEqual({
      recorded: true,
      scored: 0,
    });
    await expect(scoring.recordAndScoreFinanceForecasts(person.id, clock)).resolves.toEqual({
      recorded: false,
      scored: 0,
    });
    const [prediction] = await db
      .select()
      .from(financeForecastPredictions)
      .where(eq(financeForecastPredictions.userId, person.id));
    expect(prediction).toMatchObject({
      recordedOn: "2026-12-07",
      untilDate: "2026-12-11",
      predictedLowestCents: 130_000,
      currencyCode: "USD",
      accounts: [{ accountId: account.id, shareBps: 10_000 }],
      outcome: null,
    });
    await expect(
      createFinanceService({ db, now }).getLedgerHealth(person.id),
    ).resolves.toMatchObject({
      forecastAccuracy: { scored: 0, pending: 1, hitRate: null },
    });
    // Daily balances through payday never went below zero.
    await db.insert(financeBalanceSnapshots).values(
      ["2026-12-07", "2026-12-08", "2026-12-10", "2026-12-11"].map((observedOn, index) => ({
        userId: person.id,
        accountId: account.id,
        observedAt: new Date(`${observedOn}T20:00:00Z`),
        observedOn,
        balanceCents: 250_000 - index * 40_000,
        currencyCode: "USD",
      })),
    );
    clock = new Date("2026-12-14T16:00:00Z");
    await scoring.recordAndScoreFinanceForecasts(person.id, clock);
    const [scored] = await db
      .select()
      .from(financeForecastPredictions)
      .where(eq(financeForecastPredictions.id, required(prediction).id));
    expect(scored).toMatchObject({ outcome: "hit", actualLowestCents: 130_000 });
    expect(scored?.scoredAt).toEqual(clock);
    await expect(
      createFinanceService({ db, now }).getLedgerHealth(person.id),
    ).resolves.toMatchObject({
      forecastAccuracy: { scored: 1, hits: 1, hitRate: 1, unmeasured: 0 },
    });
  });
  it("keeps overlapping Today reads available when a bill changes the verdict", async () => {
    const { person, rentBill } = await ready();
    const read = () => service().getFinanceGlance(person.id);
    await expect(read()).resolves.toMatchObject({ state: "okay" });
    await database.db
      .update(financeRecurringObligations)
      .set({ expectedAmount: 300_000 })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    const results = await Promise.all(Array.from({ length: 6 }, read));
    for (const result of results) {
      expect(result).toMatchObject({
        state: "heads_up",
        leftToSpend: { amountCents: -50_000, untilDate: "2026-12-11" },
        lastVerdictChange: { from: "okay", to: "heads_up" },
      });
    }
  });
  it("reserves an unpaid bill after midnight in the owner's zone across all payday views", async () => {
    const { person, account, rentBill } = await ready(300_000);
    const db = database.db;
    const budgets = createFinanceService({ db, now });
    const setup = createFinanceSetupDraftService({ db, now });
    const context = {
      userId: person.id,
      actorId: person.id,
      actorType: "user" as const,
      canMutate: true,
      canSelfApprove: false,
      bypassEnabled: false,
      requestId: crypto.randomUUID(),
    };
    const due = "2026-12-06";
    await db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: due })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    clock = new Date("2026-12-05T16:00:00Z");
    await budgets.confirmFinanceRecurringSchedule(
      {
        source: { kind: "obligation", id: rentBill.id },
        expectedSourceRevision: 1,
        accountId: account.id,
        cadence: "monthly",
        timezone: "America/New_York",
        anchorLocalDate: due,
        effectiveFrom: due,
        amountBasis: "fixed",
        amountCents: 300_000,
        currencyCode: "USD",
        semimonthlyDays: null,
        supersedesId: null,
        idempotencyKey: crypto.randomUUID(),
      },
      context,
    );
    clock = firstRead;
    await expect(budgets.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: 0,
      lowestProjectedBalance: -500,
      lowestProjectedDate: "2026-12-07",
      upcomingObligations: 3000,
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "heads_up",
      leftToSpend: { amountCents: -50_000 },
      nextBill: { name: "Rent", amountCents: 300_000, dueDate: due, coveredBeforePayday: false },
    });
    expect((await setup.getFinanceSetupDraft(person.id)).verdict).toMatchObject({
      amountCents: -50_000,
      remainingBills: [{ date: due, amountCents: 300_000 }],
    });
    // A pending source can point past payday while its current schedule still carries
    // an open earlier obligation. Use the occurrence, not that later cursor.
    await db
      .update(financeRecurringObligations)
      .set({ status: "needs_review", nextExpectedDate: "2027-01-06" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(budgets.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "unconfirmed_schedule",
    });
    expect((await setup.getFinanceSetupDraft(person.id)).verdict).toMatchObject({
      billReviewRequired: true,
      amountCents: -50_000,
      billsBeforePaydayCount: 1,
    });
    await db
      .update(financeRecurringObligations)
      .set({ status: "cancelled" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(budgets.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: 2500,
      upcomingObligations: 0,
    });
  });

  it("retains reserve deposits in pay history but counts them as money to spend", async () => {
    const { person, account } = await ready();
    const db = database.db;
    const reserve = await checking(person.id, {
      name: "Savings",
      confirmedRole: "savings",
      balance: 400_000,
    });
    const [extra] = await db
      .insert(financeIncomeStreams)
      .values({
        userId: person.id,
        accountId: reserve.id,
        payer: "Second job",
        displayName: "Savings payroll",
        cadence: "biweekly",
        expectedAmount: 400_000,
        amountTolerance: 0,
        nextExpectedDate: "2026-12-08",
        confidence: 10000,
        source: "user",
        status: "active",
        setupPayReviewedAt: firstRead,
      })
      .returning();
    const finance = createFinanceService({ db, now });
    const setup = createFinanceSetupDraftService({ db, now });
    const forecast = () => finance.getForecast(person.id);
    const expected = {
      untilDate: "2026-12-11",
      safeToSpend: 1300,
      upcomingIncome: 2000,
      projectedBalanceAtNextPayday: 3300,
    };
    await expect(forecast()).resolves.toMatchObject(expected);
    await approvedBudget(person.id, { Dining: 400_000 });
    await db
      .update(financeBudgetVersions)
      .set({
        resources: [
          {
            key: "Reserve payroll",
            kind: "income",
            sourceId: required(extra).id,
            amount: 4000,
            payday: true,
          },
        ],
      })
      .where(eq(financeBudgetVersions.userId, person.id));
    await expect(forecast()).resolves.toMatchObject({
      safeToSpend: null,
      unavailableReason: "no_payday",
    });
    // Once the pay the budget names has ended, the next confirmed payday counts.
    await db
      .update(financeIncomeStreams)
      .set({ status: "paused" })
      .where(eq(financeIncomeStreams.id, required(extra).id));
    await expect(forecast()).resolves.toMatchObject(expected);
    await db
      .update(financeIncomeStreams)
      .set({ status: "active" })
      .where(eq(financeIncomeStreams.id, required(extra).id));
    await db
      .update(financeBudgetVersions)
      .set({ resources: [] })
      .where(eq(financeBudgetVersions.userId, person.id));
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
    });
    const draft = await setup.getFinanceSetupDraft(person.id);
    expect(draft.pay.map((row) => row.id)).toContain(required(extra).id);
    expect(draft.fundingAccounts).toMatchObject([{ id: account.id }]);
    expect(draft.verdict).toMatchObject({ amountCents: 130_000, untilDate: "2026-12-11" });
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2026-12-11" })
      .where(eq(financeIncomeStreams.id, required(extra).id));
    await expect(forecast()).resolves.toMatchObject(expected);
    await db
      .update(financeAccounts)
      .set({ confirmedRole: "checking" })
      .where(eq(financeAccounts.id, reserve.id));
    await expect(forecast()).resolves.toMatchObject({ upcomingIncome: 6000, safeToSpend: 5300 });
    await db
      .update(financeAccounts)
      .set({ confirmedRole: "savings" })
      .where(eq(financeAccounts.id, reserve.id));
    await db
      .update(financeIncomeStreams)
      .set({ status: "paused" })
      .where(eq(financeIncomeStreams.accountId, account.id));
    // With no checking paycheck left, the savings one still marks the day and adds no money.
    await expect(forecast()).resolves.toMatchObject({
      untilDate: "2026-12-11",
      safeToSpend: 1300,
      upcomingIncome: 0,
      projectedBalanceAtNextPayday: 1300,
    });
    expect((await setup.getFinanceSetupDraft(person.id)).verdict).toMatchObject({
      state: "estimate",
      amountCents: 130_000,
      payLandsInSavings: true,
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
      reasonCode: "okay",
    });
  });

  it("retains the original rent day after observing the clipped February payment", async () => {
    const { person, account, rentBill } = await ready(130_000);
    const db = database.db;
    const [anchor] = await db
      .insert(financeTransactions)
      .values({
        userId: person.id,
        accountId: account.id,
        merchant: "Rent",
        amount: 130_000,
        direction: "expense",
        currencyCode: "USD",
        category: "Rent",
        pending: false,
        transactionDate: "2026-01-31",
      })
      .returning();
    await db
      .update(financeRecurringObligations)
      .set({
        anchorTransactionId: required(anchor).id,
        lastObservedDate: "2026-02-28",
        nextExpectedDate: "2027-02-28",
      })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2027-03-29" })
      .where(eq(financeIncomeStreams.accountId, account.id));
    const view = await readPaydayBasis(db, db, person.id, firstRead);
    expect(view.left.verdict).toMatchObject({
      amountCents: 120_000,
      remainingBills: [{ date: "2027-02-28", amountCents: 130_000 }],
    });
    expect(view.forecast).toMatchObject({ upcomingObligations: 130_000 });
  });

  it.each([
    ["included", 10_000, false],
    ["not_included", 10_000, false],
    ["not_included", 12_000, true],
  ] as const)(
    "keeps position and payday equal through pending debit replacement (%s, %i, in place %s)",
    async (reflection, postedAmount, inPlace) => {
      const person = await owner();
      const db = database.db;
      const balance = reflection === "included" ? 50_000 : 60_000;
      const account = await checking(person.id, { balance });
      await payday(person.id, account.id);
      const day = "2026-12-07";
      const finance = createFinanceService({ db, now });
      const [income] = await db
        .select()
        .from(financeIncomeStreams)
        .where(eq(financeIncomeStreams.accountId, account.id));
      await finance.confirmFinanceRecurringSchedule(
        {
          source: { kind: "income", id: required(income).id },
          expectedSourceRevision: 1,
          cadence: "biweekly",
          accountId: account.id,
          timezone: "America/New_York",
          anchorLocalDate: "2026-12-11",
          effectiveFrom: day,
          amountBasis: "fixed",
          amountCents: 200_000,
          currencyCode: "USD",
          semimonthlyDays: null,
          supersedesId: null,
          idempotencyKey: crypto.randomUUID(),
        },
        {
          userId: person.id,
          actorId: person.id,
          actorType: "user",
          canMutate: true,
          canSelfApprove: false,
          bypassEnabled: false,
          requestId: crypto.randomUUID(),
        },
      );
      const timeline = async () =>
        (
          await finance.getFinanceCashflowProjection(person.id, {
            accountIds: [account.id],
            from: day,
            to: "2026-12-11",
            selectedIncomeStreamId: required(income).id,
          })
        ).projection;
      // An in-place replacement can post with a date older than the last balance sync.
      const holdDay = inPlace ? "2026-12-05" : day;
      const scope = { from: holdDay, through: day, accountIds: [account.id] };
      await db.insert(financeTransactionCoverage).values({
        userId: person.id,
        accountId: account.id,
        timezone: "America/New_York",
        currencyCode: "USD",
        recordedAt: lastSynced,
        evidenceRef: "fixture",
        fromDate: holdDay,
        throughDate: day,
      });
      const charge = {
        userId: person.id,
        accountId: account.id,
        amount: 10_000,
        direction: "expense" as const,
        providerDirection: "expense" as const,
        merchant: "Pending",
        category: "Groceries",
        transactionDate: holdDay,
        createdAt: new Date(`${holdDay}T13:00:00Z`),
        currencyCode: "USD",
      };
      const [hold] = await db
        .insert(financeTransactions)
        .values({
          ...charge,
          pending: true,
          providerTransactionId: `hold-${person.id}`,
        })
        .returning();
      const position = createFinancePositionService({ db, now });
      const read = () => position.readSnapshot(person.id, scope);
      const forecast = () => readPaydayBasis(db, db, person.id, firstRead);
      expect((await read()).pendingReserve.cents).toBeNull();
      expect((await forecast()).left.verdict).toMatchObject({
        state: "unknown",
        reason: "balance_review",
      });
      const [basis] = await db
        .insert(financeCashBalanceBases)
        .values({
          userId: person.id,
          actorUserId: person.id,
          accountId: account.id,
          basisRevision: 1,
          accountContextualRevision: account.contextualRevision,
          amountCents: balance,
          kind: "current",
          currencyCode: "USD",
          asOf: lastSynced,
          recordedAt: lastSynced,
          validUntil: firstRead,
        })
        .returning();
      await db.insert(financeBalanceInclusions).values({
        userId: person.id,
        basisId: required(basis).id,
        transactionId: required(hold).id,
        transactionContextualRevision: required(hold).contextualRevision,
        reimbursementRelationshipRevision: required(hold).reimbursementRelationshipRevision,
        recordedAt: lastSynced,
        reflection,
      });
      const before = await read();
      expect(before.position.pendingExposure.cents).toBe(10_000);
      expect(before.position.spendingCash?.cents).toBe(balance);
      expect(before.pendingReserve.cents).toBe(balance - 50_000);
      expect((await forecast()).left.verdict).toMatchObject({ amountCents: 50_000 });
      expect(await timeline()).toMatchObject({
        status: "estimated",
        lowestIntradayBalance: { amountMinorUnits: 50_000 },
        endingBalanceMinorUnits: 250_000,
        evidence: {
          actualMovements: [{ postingStatus: "pending", balanceReflection: reflection }],
        },
      });
      const replacement = {
        ...charge,
        transactionDate: inPlace ? "2026-12-06" : day,
        amount: postedAmount,
        pending: false,
        providerTransactionId: `posted-${person.id}`,
        pendingTransactionId: required(hold).providerTransactionId,
        updatedAt: firstRead,
      };
      const [postedRow] = inPlace
        ? await db
            .update(financeTransactions)
            .set(replacement)
            .where(eq(financeTransactions.id, required(hold).id))
            .returning()
        : await db.insert(financeTransactions).values(replacement).returning();
      // A posting alone never says whether the bank has refreshed its balance.
      expect((await read()).pendingReserve.cents).toBeNull();
      expect((await forecast()).left.verdict).toMatchObject({
        state: "unknown",
        reason: "balance_review",
      });
      expect(await timeline()).toMatchObject({ status: "unavailable" });
      const updatedBalance = 60_000 - postedAmount;
      const [updated] = await db
        .update(financeAccounts)
        .set({ balance: updatedBalance })
        .where(eq(financeAccounts.id, account.id))
        .returning();
      const [current] = await db
        .insert(financeCashBalanceBases)
        .values({
          userId: person.id,
          actorUserId: person.id,
          accountId: account.id,
          basisRevision: 2,
          accountContextualRevision: required(updated).contextualRevision,
          amountCents: updatedBalance,
          kind: "current",
          currencyCode: "USD",
          asOf: firstRead,
          recordedAt: firstRead,
          validUntil: firstRead,
        })
        .returning();
      await db.insert(financeBalanceInclusions).values({
        userId: person.id,
        basisId: required(current).id,
        transactionId: required(postedRow).id,
        transactionContextualRevision: required(postedRow).contextualRevision,
        reimbursementRelationshipRevision: required(postedRow).reimbursementRelationshipRevision,
        recordedAt: firstRead,
        reflection: "included",
      });
      const posted = await read();
      expect(posted.position.postedSpend.cents).toBe(postedAmount);
      expect(posted.position.pendingExposure.cents).toBe(0);
      expect(posted.pendingReserve.cents).toBe(0);
      expect(posted.position.spendingCash?.cents).toBe(updatedBalance);
      expect(await timeline()).toMatchObject({
        status: "estimated",
        lowestIntradayBalance: { amountMinorUnits: updatedBalance },
        endingBalanceMinorUnits: updatedBalance + 200_000,
      });
      expect((await forecast()).left.verdict).toMatchObject({
        amountCents: updatedBalance,
        pendingCents: 0,
      });
      // The contextual revision can survive a balance change. An included posting
      // against the previous amount cannot justify either a current or historical low.
      const [changed] = await db
        .update(financeAccounts)
        .set({ balance: updatedBalance - 5_000 })
        .where(eq(financeAccounts.id, account.id))
        .returning();
      expect(required(changed).contextualRevision).toBe(required(updated).contextualRevision);
      expect(await timeline()).toMatchObject({ status: "unavailable" });
    },
  );

  it("keeps an old category correction on a second account out of the first account's hold", async () => {
    const person = await owner();
    const db = database.db;
    const first = await checking(person.id, { balance: 60_000 });
    const second = await checking(person.id, {
      balance: 20_000,
      institution: "Other bank",
      name: "Other account",
    });
    await payday(person.id, first.id);
    const charge = {
      userId: person.id,
      amount: 10_000,
      merchant: "Hold",
      direction: "expense" as const,
      currencyCode: "USD",
    };
    const [hold] = await db
      .insert(financeTransactions)
      .values({
        ...charge,
        accountId: first.id,
        providerTransactionId: "shared",
        pending: true,
        transactionDate: "2026-12-07",
      })
      .returning();
    await db.insert(financeTransactions).values({
      ...charge,
      accountId: second.id,
      providerTransactionId: "posted",
      pendingTransactionId: "shared",
      pending: false,
      transactionDate: "2026-11-15",
      category: "Dining",
      createdAt: new Date("2026-11-16T12:00:00Z"),
      updatedAt: firstRead,
    });
    const [basis] = await db
      .insert(financeCashBalanceBases)
      .values({
        userId: person.id,
        actorUserId: person.id,
        accountId: first.id,
        basisRevision: 1,
        accountContextualRevision: first.contextualRevision,
        amountCents: 60_000,
        kind: "current",
        currencyCode: "USD",
        asOf: lastSynced,
        recordedAt: lastSynced,
        validUntil: firstRead,
      })
      .returning();
    await db.insert(financeBalanceInclusions).values({
      userId: person.id,
      basisId: required(basis).id,
      transactionId: required(hold).id,
      transactionContextualRevision: required(hold).contextualRevision,
      reimbursementRelationshipRevision: required(hold).reimbursementRelationshipRevision,
      recordedAt: lastSynced,
      reflection: "not_included",
    });
    expect((await readPaydayBasis(db, db, person.id, firstRead)).left.verdict).toMatchObject({
      amountCents: 70_000,
      pendingCents: 10_000,
    });
  });

  it("keeps the raw payday low separate from protected room in forecast and glance", async () => {
    const person = await owner();
    const db = database.db;
    const account = await checking(person.id, { balance: 50_000 });
    await payday(person.id, account.id);
    await db
      .update(financeIncomeStreams)
      .set({ expectedAmount: 20_000 })
      .where(eq(financeIncomeStreams.accountId, account.id));
    await bill(person.id, account.id, "Rent", 45_000, "2026-12-11");
    await db.insert(financeCashBalanceBases).values({
      userId: person.id,
      actorUserId: person.id,
      accountId: account.id,
      basisRevision: 1,
      accountContextualRevision: account.contextualRevision,
      amountCents: 50_000,
      kind: "current",
      currencyCode: "USD",
      asOf: lastSynced,
      recordedAt: lastSynced,
      validUntil: firstRead,
      protectedFloorCents: 10_000,
    });
    await expect(createFinanceService({ db, now }).getForecast(person.id)).resolves.toMatchObject({
      lowestProjectedBalance: 50,
      lowestProjectedDate: "2026-12-11",
      safeToSpend: 0,
      projectedBalanceAtNextPayday: 250,
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "heads_up",
      reason: expect.stringContaining("protected minimum"),
      leftToSpend: { amountCents: -5_000 },
    });
  });

  it("reserves only unreflected debits and reflected credits through local payday", async () => {
    const { person, account } = await ready();
    const db = database.db;
    const read = async () => (await readPaydayBasis(db, db, person.id, firstRead)).left.verdict;
    const pending = {
      userId: person.id,
      accountId: account.id,
      merchant: "Pending",
      amount: 2000,
      direction: "expense" as const,
      category: "Groceries",
      pending: true,
      transactionDate: "2026-12-12T05:00:00Z",
    };
    await db.insert(financeTransactions).values(pending);
    expect(await read()).toMatchObject({ amountCents: 130000, pendingCents: 0 });
    // An investment the bank stopped sharing doesn't hold up Safe to spend; a card does.
    const [dropped] = await db
      .insert(financeAccounts)
      .values({
        userId: person.id,
        provider: "plaid",
        kind: "investment",
        name: "Closing",
        institution: "Fixture Bank",
        currencyCode: "USD",
        providerAccountId: crypto.randomUUID(),
        lastSyncedAt: lastSynced,
        status: "needs_reauth",
        syncError: "Missing account",
        syncErrorCategory: "not_found",
        syncErrorCode: "plaid_account_missing_from_item",
        syncFailureCount: 1,
        syncRecovery: "operator",
        syncState: "blocked",
      })
      .returning();
    const droppedRow = eq(financeAccounts.id, required(dropped).id);
    expect(await read()).toMatchObject({ amountCents: 130000 });
    await db.update(financeAccounts).set({ kind: "debt" }).where(droppedRow);
    expect(await read()).toEqual({ state: "unknown", reason: "missing_source" });
    await db.delete(financeAccounts).where(droppedRow);
    const rows = await db
      .insert(financeTransactions)
      .values(
        (["expense", "income", "expense", "income"] as const).map((direction, i) => ({
          ...pending,
          direction,
          amount: (i + 1) * 1000,
          transactionDate: "2026-12-12T04:59:00Z",
        })),
      )
      .returning();
    expect(await read()).toEqual({ state: "unknown", reason: "balance_review" });
    const [basis] = await db
      .insert(financeCashBalanceBases)
      .values({
        userId: person.id,
        actorUserId: person.id,
        accountId: account.id,
        basisRevision: 1,
        accountContextualRevision: account.contextualRevision,
        amountCents: 250000,
        kind: "current",
        currencyCode: "USD",
        asOf: lastSynced,
        recordedAt: lastSynced,
        validUntil: new Date(firstRead.getTime() + 3600000),
      })
      .returning();
    await db.insert(financeBalanceInclusions).values(
      rows.map((row) => ({
        userId: person.id,
        basisId: required(basis).id,
        transactionId: row.id,
        transactionContextualRevision: row.contextualRevision,
        reimbursementRelationshipRevision: row.reimbursementRelationshipRevision,
        reflection: row.amount <= 2000 ? ("not_included" as const) : ("included" as const),
        recordedAt: lastSynced,
      })),
    );
    expect(await read()).toMatchObject({ amountCents: 125000, pendingCents: 5000 });
    await db
      .insert(financeTransactions)
      .values({ ...pending, currencyCode: "CAD", transactionDate: "2026-12-10" });
    expect(await read()).toEqual({ state: "unknown", reason: "missing_source" });
    for (let i = 0; i < 5; i++)
      await db
        .insert(financeTransactions)
        .values(Array.from({ length: 200 }, () => ({ ...pending, transactionDate: "2026-12-10" })));
    expect(await read()).toEqual({ state: "unknown", reason: "balance_review" });
  });
  it("refuses missing, changed and incomplete projection inputs and sorts same-day bills", async () => {
    const db = database.db;
    await expect(readFinancePlanningDate(db, crypto.randomUUID(), firstRead)).rejects.toThrow(
      "Account not found",
    );
    const { person, account } = await ready();
    await bill(person.id, account.id, "Auto", 1000, "2026-12-08");
    const facts = await readFinanceLeftToSpendRows(db, person.id, firstRead, true);
    const read = async (overrides: Partial<typeof facts>) =>
      (
        await qualifyPayday(
          db,
          db,
          person.id,
          firstRead,
          "2026-12-07",
          { ...facts, ...overrides },
          false,
        )
      ).left.verdict;
    expect(await read({})).toMatchObject({ remainingBills: [{ name: "Auto" }, { name: "Rent" }] });
    expect(await read({ rawAccounts: [] })).toMatchObject({ reason: "no_spending_account" });
    expect(
      await read({ rawAccounts: facts.rawAccounts.map((a) => ({ ...a, balance: 100 })) }),
    ).toMatchObject({ reason: "missing_source" });
    expect(
      await read({
        obligations: Array.from({ length: 1001 }, () => required(facts.obligations[0])),
      }),
    ).toMatchObject({ reason: "unconfirmed_schedule" });
    expect(
      await read({
        incomeStreams: facts.incomeStreams.map((s) => ({ ...s, nextExpectedDate: "2028-01-01" })),
      }),
    ).toMatchObject({ reason: "no_payday" });
  });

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

  it.each([8_200, 9_700])(
    "withholds the old payday until a new payroll candidate is resolved at confidence %i",
    async (confidence) => {
      const { person, account } = await ready();
      const read = () => service().getFinanceGlance(person.id);
      expect((await read()).leftToSpend?.amountCents).toBe(130_000);
      const [candidate] = await database.db
        .insert(financeIncomeStreams)
        .values({
          userId: person.id,
          accountId: account.id,
          payer: "NEW PAYROLL",
          displayName: "New payroll",
          cadence: "biweekly",
          expectedAmount: 215_000,
          amountTolerance: 500,
          lastObservedDate: "2026-12-04",
          nextExpectedDate: "2026-12-18",
          confidence,
          source: "inferred",
          status: "needs_review",
        })
        .returning();
      expect((await read()).leftToSpend).toBeNull();
      await database.db
        .update(financeIncomeStreams)
        .set({ status: "paused", setupPayReviewedAt: firstRead })
        .where(eq(financeIncomeStreams.id, required(candidate).id));
      expect((await read()).leftToSpend?.amountCents).toBe(130_000);
    },
  );

  it.each(["income", "transfer"] as const)(
    "keeps a reflected pending %s credit dated past payday out of available funds",
    async (direction) => {
      const db = database.db;
      const person = await owner();
      const account = await checking(person.id, { balance: 50_000 });
      await payday(person.id, account.id);
      const rent = await bill(person.id, account.id, "Rent", 45_000, "2026-12-08");
      const finance = createFinanceService({ db, now });
      const [income] = await db
        .select()
        .from(financeIncomeStreams)
        .where(eq(financeIncomeStreams.accountId, account.id));
      const today = "2026-12-07";
      for (const schedule of [
        {
          source: { kind: "income", id: required(income).id },
          cadence: "biweekly",
          anchorLocalDate: "2026-12-11",
          amountCents: 200_000,
        },
        {
          source: { kind: "obligation", id: rent.id },
          cadence: "monthly",
          anchorLocalDate: "2026-12-08",
          amountCents: 45_000,
        },
      ] as const) {
        await finance.confirmFinanceRecurringSchedule(
          {
            ...schedule,
            expectedSourceRevision: 1,
            accountId: account.id,
            timezone: "America/New_York",
            effectiveFrom: today,
            amountBasis: "fixed",
            currencyCode: "USD",
            semimonthlyDays: null,
            supersedesId: null,
            idempotencyKey: crypto.randomUUID(),
          },
          {
            userId: person.id,
            actorId: person.id,
            actorType: "user",
            canMutate: true,
            canSelfApprove: false,
            bypassEnabled: false,
            requestId: crypto.randomUUID(),
          },
        );
      }
      const [credit] = await db
        .insert(financeTransactions)
        .values({
          userId: person.id,
          accountId: account.id,
          merchant: "Pending credit",
          pending: true,
          category: "Other",
          transactionDate: "2026-12-15",
          currencyCode: "USD",
          amount: 10_000,
          direction,
          providerDirection: "income",
        })
        .returning();
      const [basis] = await db
        .insert(financeCashBalanceBases)
        .values({
          userId: person.id,
          actorUserId: person.id,
          accountId: account.id,
          basisRevision: 1,
          accountContextualRevision: account.contextualRevision,
          amountCents: 50_000,
          kind: "current",
          currencyCode: "USD",
          asOf: lastSynced,
          recordedAt: lastSynced,
          validUntil: firstRead,
        })
        .returning();
      await db.insert(financeBalanceInclusions).values({
        userId: person.id,
        basisId: required(basis).id,
        transactionId: required(credit).id,
        transactionContextualRevision: required(credit).contextualRevision,
        reimbursementRelationshipRevision: required(credit).reimbursementRelationshipRevision,
        reflection: "included",
        recordedAt: lastSynced,
      });

      const position = await createFinancePositionService({ db, now }).readSnapshot(person.id, {
        from: today,
        through: today,
        accountIds: [account.id],
      });
      expect(position.position.spendingCash?.cents).toBe(50_000);
      expect(position.pendingReserve.cents).toBe(10_000);
      expect((await readPaydayBasis(db, db, person.id, firstRead)).left.verdict).toMatchObject({
        amountCents: -5_000,
        pendingCents: 10_000,
      });
      const { projection } = await finance.getFinanceCashflowProjection(person.id, {
        accountIds: [account.id],
        from: today,
        to: "2026-12-11",
        selectedIncomeStreamId: required(income).id,
      });
      // A lone transfer leg cannot be presented as external income on the timeline.
      if (direction === "transfer") {
        expect(projection).toMatchObject({
          status: "unavailable",
          reasons: [{ code: "actual_review_required" }],
        });
      } else {
        expect(projection).toMatchObject({
          status: "estimated",
          lowestIntradayBalance: { amountMinorUnits: -5_000, localDate: "2026-12-08" },
          endingBalanceMinorUnits: 195_000,
        });
      }
    },
  );

  it("removes included future pending credits without reserving debits beyond payday", async () => {
    const { person, account } = await ready();
    const fields = {
      userId: person.id,
      accountId: account.id,
      merchant: "Pending",
      pending: true,
      category: "Other",
      transactionDate: "2026-12-15",
    };
    const pending = await database.db
      .insert(financeTransactions)
      .values([
        { ...fields, direction: "income", amount: 30_000 },
        { ...fields, direction: "expense", amount: 10_000 },
        { ...fields, direction: "transfer", providerDirection: "income", amount: 7_000 },
        { ...fields, direction: "transfer", providerDirection: "expense", amount: 6_000 },
        { ...fields, direction: "transfer", providerDirection: "income", amount: 9_000 },
        { ...fields, direction: "transfer", providerDirection: "expense", amount: 8_000 },
        ...(["expense", "income"] as const).flatMap((providerDirection, index) =>
          [0, 1].map((flag) => ({
            ...fields,
            transactionDate: "2026-12-10",
            direction: "transfer" as const,
            providerDirection,
            amount: 1_000 * (1 + 2 * index + flag),
          })),
        ),
      ])
      .returning();
    const read = () => service().getFinanceGlance(person.id);
    expect((await read()).leftToSpend).toBeNull();
    const [basis] = await database.db
      .insert(financeCashBalanceBases)
      .values({
        userId: person.id,
        actorUserId: person.id,
        accountId: account.id,
        basisRevision: 1,
        accountContextualRevision: account.contextualRevision,
        amountCents: 250000,
        kind: "current",
        currencyCode: "USD",
        asOf: lastSynced,
        recordedAt: lastSynced,
        validUntil: new Date(firstRead.getTime() + 3600000),
      })
      .returning();
    for (const row of pending) {
      await database.db.insert(financeBalanceInclusions).values({
        userId: person.id,
        basisId: required(basis).id,
        transactionId: row.id,
        transactionContextualRevision: row.contextualRevision,
        reimbursementRelationshipRevision: row.reimbursementRelationshipRevision,
        reflection: [30_000, 7_000, 8_000, 2_000, 4_000].includes(row.amount)
          ? "included"
          : "not_included",
        recordedAt: lastSynced,
      });
    }
    // Subtract included credits (30k, 7k and 4k) and only the excluded 1k debit due by payday.
    expect((await read()).leftToSpend).toEqual({ amountCents: 88_000, untilDate: "2026-12-11" });
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: null })
      .where(eq(financeTransactions.id, required(pending.find((row) => row.amount === 1_000)).id));
    expect((await read()).leftToSpend).toBeNull();
  });

  it("is okay, defaults to the largest flexible budgets and counts pending charges without inferring refunds from deposits", async () => {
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
    const [pending] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, account.id))
      .then((rows) => rows.filter((r) => r.pending));
    if (!pending) throw new Error("Missing pending transaction");
    expect((await service().getFinanceGlance(person.id)).leftToSpend).toBeNull();
    const [basis] = await database.db
      .insert(financeCashBalanceBases)
      .values({
        userId: person.id,
        actorUserId: person.id,
        accountId: account.id,
        basisRevision: 1,
        accountContextualRevision: account.contextualRevision,
        amountCents: 250000,
        kind: "current",
        currencyCode: "USD",
        asOf: lastSynced,
        recordedAt: lastSynced,
        validUntil: new Date(firstRead.getTime() + 3600000),
      })
      .returning();
    await database.db.insert(financeBalanceInclusions).values({
      userId: person.id,
      basisId: required(basis).id,
      transactionId: pending.id,
      transactionContextualRevision: pending.contextualRevision,
      reimbursementRelationshipRevision: pending.reimbursementRelationshipRevision,
      reflection: "included",
      recordedAt: lastSynced,
    });
    await database.db.insert(financeGoals).values([
      {
        userId: person.id,
        name: "Trip",
        targetAmount: 300_000,
        currentAmount: 50_000,
        priority: "medium",
      },
      // Never confirmed, so the summary skips it although its deadline is nearer.
      {
        userId: person.id,
        name: "House",
        targetAmount: 5_000_000,
        currentAmount: 0,
        priority: "high",
        deadline: "2027-01-31",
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
        currencyCode: "USD",
        dueDate: "2026-12-08",
        coveredBeforePayday: true,
      },
      billsToPayday: [{ dueDate: "2026-12-08", amountCents: 120_000 }],
      openQuestions: 0,
      goal: {
        name: "Emergency fund",
        savedCents: 120_000,
        targetCents: 1_000_000,
        targetDate: "2027-06-30",
      },
      // The balance's own time, not the request's.
      computedAt: lastSynced.toISOString(),
      timeZone: "America/New_York",
      lastVerdictChange: { from: "cant_tell", to: "okay", changedAt: firstRead.toISOString() },
    });
    expect(glance.categories).toEqual([
      {
        categoryId: named.get("Groceries")?.id,
        name: "Groceries",
        budgetCents: 60_000,
        // The $10 credit has no refund link. November is excluded.
        spentCents: 12_500,
        leftCents: 47_500,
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
    expect(status.find((row) => row.budget.category === "Groceries")?.spent).toBe(100);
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
      ((await createFinanceService({ db: database.db, now }).getForecast(userId)).safeToSpend ??
        Number.NaN) * 100,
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

  async function finishSetup(userId: string) {
    await database.db.insert(financeOnboardingStates).values({
      userId,
      revision: 1,
      completedAt: firstRead,
      automationChoice: "later",
      displayPreferencesReviewed: true,
      updatedAt: firstRead,
    });
  }

  it("keeps the amount on payday, without the paycheck, until its deposit shows up", async () => {
    const { person, account } = await ready();
    const db = database.db;
    const expectPay = (nextExpectedDate: string) =>
      db
        .update(financeIncomeStreams)
        .set({ nextExpectedDate })
        .where(eq(financeIncomeStreams.userId, person.id));
    // Rent is due tomorrow, after today's payday, so today's estimate does not include it.
    for (const date of ["2026-12-07", "2026-12-04"]) {
      await expectPay(date);
      await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
        state: "okay",
        reason: "$2,500 left until your paycheck arrives",
        leftToSpend: { amountCents: 250_000, untilDate: "2026-12-07" },
      });
    }
    await expectPay("2026-12-03");
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "cant_tell",
      leftToSpend: null,
    });
    // Once money that size lands, the balance may already hold the paycheck.
    await expectPay("2026-12-07");
    await db.insert(financeTransactions).values({
      userId: person.id,
      accountId: account.id,
      merchant: "Unfamiliar payer",
      amount: 150_000,
      direction: "income",
      providerDirection: "income",
      currencyCode: "USD",
      pending: true,
      transactionDate: "2026-12-07",
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "cant_tell",
      reasonCode: "unconfirmed_schedule",
    });
  });

  it("forecasts to a later budget payday without counting a paycheck that is late", async () => {
    const { person, account } = await ready();
    const db = database.db;
    await db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2026-12-07" })
      .where(eq(financeIncomeStreams.userId, person.id));
    const [second] = await db
      .insert(financeIncomeStreams)
      .values({
        userId: person.id,
        accountId: account.id,
        payer: "SECOND PAYROLL",
        displayName: "Second payroll",
        cadence: "biweekly",
        expectedAmount: 100_000,
        amountTolerance: 5_000,
        nextExpectedDate: "2026-12-11",
        confidence: 9_700,
        setupPayReviewedAt: new Date("2026-12-04T12:00:00Z"),
        source: "user",
        status: "active",
      })
      .returning();
    await approvedBudget(person.id, { Dining: 400_000 });
    await db
      .update(financeBudgetVersions)
      .set({
        resources: [
          {
            key: "Second payroll",
            kind: "income",
            sourceId: required(second).id,
            amount: 1000,
            payday: true,
          },
        ],
      })
      .where(eq(financeBudgetVersions.userId, person.id));
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      reason: "$1,300 left until Friday",
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
    });
  });

  it("sets a late bill aside instead of hiding the amount", async () => {
    const { person, rentBill } = await ready();
    const due = (nextExpectedDate: string) =>
      database.db
        .update(financeRecurringObligations)
        .set({ nextExpectedDate })
        .where(eq(financeRecurringObligations.id, rentBill.id));
    await due("2026-12-06");
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "okay",
      leftToSpend: { amountCents: 130_000, untilDate: "2026-12-11" },
      nextBill: { name: "Rent", dueDate: "2026-12-06", coveredBeforePayday: true },
    });
    // A whole month late is a schedule to check, not a bill to guess about.
    await due("2026-11-05");
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "cant_tell",
      leftToSpend: null,
    });
  });

  it("withholds a confident verdict for unreviewed rent until the owner resolves it", async () => {
    const { person, account, rentBill } = await ready(165_000);
    const db = database.db;
    await db
      .update(financeAccounts)
      .set({ balance: 842_500 })
      .where(eq(financeAccounts.id, account.id));
    await db
      .update(financeRecurringObligations)
      .set({ status: "needs_review", source: "inferred" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    const finance = createFinanceService({ db, now });
    const setup = createFinanceSetupDraftService({ db, now });
    await expect(finance.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: null,
      lowestProjectedBalance: null,
      unavailableReason: "unconfirmed_schedule",
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "cant_tell",
      leftToSpend: null,
      reasonCode: "unconfirmed_schedule",
    });
    expect((await setup.getFinanceSetupDraft(person.id)).verdict).toMatchObject({
      state: "estimate",
      amountCents: 677_500,
      billsBeforePaydayCount: 1,
      billReviewRequired: true,
    });
    await db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: "2026-12-12" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(finance.getForecast(person.id)).resolves.toMatchObject({ safeToSpend: 8425 });
    await db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: "2026-12-11" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(finance.getForecast(person.id)).resolves.toMatchObject({ safeToSpend: null });
    await db
      .update(financeRecurringObligations)
      .set({ status: "active" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(finance.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: 6775,
      upcomingObligations: 1650,
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      state: "okay",
      leftToSpend: { amountCents: 677_500 },
    });
    expect((await setup.getFinanceSetupDraft(person.id)).verdict).not.toHaveProperty(
      "billReviewRequired",
    );
    await db
      .update(financeRecurringObligations)
      .set({ status: "cancelled" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(finance.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: 8425,
      upcomingObligations: 0,
    });
  });

  it("uses the lowest balance before a later selected payday and reserves same-day bills first", async () => {
    const { person, account, rentBill } = await ready(130_000);
    const db = database.db;
    await db
      .update(financeAccounts)
      .set({ balance: 100_000 })
      .where(eq(financeAccounts.id, account.id));
    const [later] = await db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, person.id));
    const [earlier] = await db
      .insert(financeIncomeStreams)
      .values({
        userId: person.id,
        accountId: account.id,
        payer: "Other employer",
        displayName: "Other employer",
        cadence: "biweekly",
        expectedAmount: 200_000,
        amountTolerance: 0,
        nextExpectedDate: "2026-12-08",
        confidence: 10000,
        source: "user",
        status: "active",
        setupPayReviewedAt: firstRead,
      })
      .returning();
    await approvedBudget(person.id, { Dining: 400_000 });
    await db
      .update(financeBudgetVersions)
      .set({
        resources: [
          { key: "First pay", kind: "income", sourceId: required(earlier).id, amount: 2000 },
          {
            key: "Selected pay",
            kind: "income",
            sourceId: required(later).id,
            amount: 2000,
            payday: true,
          },
        ],
      })
      .where(eq(financeBudgetVersions.userId, person.id));
    const finance = createFinanceService({ db, now });
    const setup = createFinanceSetupDraftService({ db, now });
    for (const [date, low] of [
      ["2026-12-09", 100_000],
      ["2026-12-08", -30_000],
      ["2026-12-11", 100_000],
    ] as const) {
      await db
        .update(financeRecurringObligations)
        .set({ nextExpectedDate: date })
        .where(eq(financeRecurringObligations.id, rentBill.id));
      await expect(finance.getForecast(person.id)).resolves.toMatchObject({
        untilDate: "2026-12-11",
        lowestProjectedBalance: low / 100,
        safeToSpend: Math.max(0, low / 100),
        upcomingObligations: 1300,
        upcomingIncome: 4000,
      });
      await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
        state: low < 0 ? "heads_up" : "okay",
        leftToSpend: { amountCents: low, untilDate: "2026-12-11" },
      });
      expect((await setup.getFinanceSetupDraft(person.id)).verdict).toMatchObject({
        amountCents: low,
        billsBeforePaydayCents: 130_000,
      });
    }
  });

  it("uses the reviewed stream over a conflicting saved date and leaves out bills under review after setup", async () => {
    const { person, account } = await ready();
    await finishSetup(person.id);
    // The saved date is earlier than this bill, but the confirmed payday is later.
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
      reason: "$800 left until Friday",
      leftToSpend: { amountCents: 80000, untilDate: "2026-12-11" },
    });
    expect(glance.leftToSpend?.amountCents).toBe(await safeToSpendCents(person.id));
  });

  it("never relabels a foreign obligation with the currency of the checking account", async () => {
    const { person, rentBill } = await ready();
    await database.db
      .update(financeRecurringObligations)
      .set({ sourceCurrencyCode: "EUR" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      nextBill: null,
      leftToSpend: null,
    });
  });
  it("counts three weekly charges including one on payday in the owner calendar", async () => {
    const { person, rentBill } = await ready(10000);
    clock = new Date("2026-12-08T01:00:00Z");
    await database.db
      .update(financeRecurringObligations)
      .set({ cadence: "weekly", nextExpectedDate: "2026-12-07" })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    await database.db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2026-12-21" })
      .where(eq(financeIncomeStreams.userId, person.id));
    const server = createFinanceService({ db: database.db, now });
    await expect(server.getForecast(person.id)).resolves.toMatchObject({
      safeToSpend: 2200,
      upcomingObligations: 300,
      lowestProjectedDate: "2026-12-21",
      projectedBalanceAtNextPayday: 4200,
    });
    await expect(service().getFinanceGlance(person.id)).resolves.toMatchObject({
      leftToSpend: { amountCents: 220000, untilDate: "2026-12-21" },
    });
  });
  it("distinguishes stale balances from a scheduled sync", async () => {
    const { person } = await ready();
    const account = await checking(person.id, {
      name: "Joint checking",
      syncState: "stale",
      balance: 40_000,
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "stale_source",
      leftToSpend: null,
    });
    await database.db
      .update(financeProviderItems)
      .set({ nextSyncAt: new Date(clock.getTime() + 60_000) })
      .where(eq(financeProviderItems.id, required(account.providerItemRecordId ?? undefined)));
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reason: "nohmi is still syncing your accounts",
      reasonCode: "syncing",
      leftToSpend: null,
    });
  });

  it("projects blocked sibling history across Spending, Glance and diagnostics until verified", async () => {
    const { person, account } = await ready();
    const itemId = required(account.providerItemRecordId ?? undefined);
    const sibling = await checking(person.id, {
      name: "River checking",
      providerItemRecordId: itemId,
      providerItemId: account.providerItemId,
      lastSyncedAt: new Date("2026-12-03T15:00:00Z"),
    });
    const db = database.db;
    await rememberGaps(db, itemId, [sibling], null, lastSynced);
    await db
      .update(financeAccounts)
      .set({ lastSyncedAt: lastSynced })
      .where(eq(financeAccounts.id, sibling.id));
    const diagnostics = createFinanceDiagnosticsService({ db, now });
    const health = async () =>
      (await diagnostics.connectionHealth(person.id)).connections.find(
        (row) => row.connectionId === itemId,
      );
    expect(await health()).toMatchObject({
      issue: "blocked",
      failureCode: "plaid_account_history_gap",
      nextAttemptAt: null,
      nextStep: {
        accountId: sibling.id,
        label: expect.stringContaining("2026-12-03 through 2026-12-07"),
      },
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "incomplete_history",
      leftToSpend: null,
      reason: expect.stringContaining("Check statements for 2026-12-03 through 2026-12-07"),
    });
    const spending = (accountIds: string[] | null, from = "2026-12-06", through = "2026-12-12") =>
      createFinanceSpendingService({ db, now }).readSpending(person.id, {
        grouping: "auto",
        includeUncategorized: true,
        scope: {
          from,
          through,
          timezone: "America/New_York",
          accountIds,
          categoryIds: null,
          basis: "personal_cost",
          includePending: true,
          subtractRefunds: true,
        },
      });
    expect((await spending(null)).source).toMatchObject({
      freshness: "unavailable",
      historyGaps: [
        {
          accountId: sibling.id,
          from: "2026-12-03",
          through: "2026-12-07",
          statementSupported: true,
        },
      ],
    });
    expect((await spending([account.id])).source.historyGaps).toBeUndefined();
    expect((await spending(null, "2026-11-28", "2026-12-02")).source.historyGaps).toBeUndefined();
    await db.insert(financeTransactionCoverage).values({
      userId: person.id,
      accountId: sibling.id,
      timezone: "America/New_York",
      currencyCode: "USD",
      recordedAt: lastSynced,
      evidenceRef: "fixture",
      fromDate: "2026-12-03",
      throughDate: "2026-12-07",
    });
    expect((await spending(null)).source.historyGaps).toBeUndefined();
    expect(await health()).toMatchObject({ issue: "healthy", failureCode: null });
    expect((await service().getFinanceGlance(person.id)).reasonCode).toBe("okay");
  });

  it("gives a heads up when bills leave the person short and records each verdict change once", async () => {
    const { person, rentBill } = await ready();
    expect((await service().getFinanceGlance(person.id)).state).toBe("okay");
    await database.db
      .update(financeRecurringObligations)
      .set({ expectedAmount: 300_000 })
      .where(eq(financeRecurringObligations.id, rentBill.id));
    clock = new Date("2026-12-07T18:00:00Z");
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
    await checking(person.id, {
      status: "needs_reauth",
      providerItemId: null,
      providerAccountId: null,
      lastSyncedAt: null,
      syncState: "stale",
      balance: null,
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "okay",
      reasonCode: "okay",
      leftToSpend: { amountCents: 130000 },
    });
    // A real account whose connection disappeared must not be mistaken for an unfinished link.
    await checking(person.id, {
      status: "needs_reauth",
      institution: "Chase",
      syncState: "stale",
      balance: null,
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "missing_source",
      leftToSpend: null,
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
    // An agent reads what the screens show, not an amount they hold back.
    const agent = createFinanceService({ db: database.db, now });
    await expect(agent.getLeftToSpend(other.person.id)).resolves.toEqual({
      amountCents: null,
      untilDate: null,
      unavailableReason: "reconnect_needed",
    });
    const fine = await ready();
    const shown = (await service().getFinanceGlance(fine.person.id)).leftToSpend;
    expect(shown?.amountCents).toBe(130_000);
    await expect(agent.getLeftToSpend(fine.person.id)).resolves.toEqual({
      ...shown,
      unavailableReason: null,
    });
  });

  it("asks to set up Finances only before onboarding and any connected bank", async () => {
    const person = await owner();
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
    await expect(
      createFinanceService({ db: database.db, now }).getLeftToSpend(person.id),
    ).resolves.toMatchObject({ amountCents: null, unavailableReason: "not_set_up" });
    await database.db.insert(financeOnboardingStates).values({
      userId: person.id,
      revision: 1,
      completedAt: firstRead,
      automationChoice: "later",
      displayPreferencesReviewed: true,
      updatedAt: firstRead,
    });
    expect(await service().getFinanceGlance(person.id)).toMatchObject({
      state: "cant_tell",
      reasonCode: "no_payday",
      lastVerdictChange: { from: "not_set_up", to: "cant_tell" },
    });
  });
});
