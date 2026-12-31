import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeBudgetAllocations,
  financeBudgetPlans,
  financeBudgetVersions,
  financeGoals,
  financeIncomeStreams,
  financePaydayChoices,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import type { FinancePayday, FinancePaydayDecision } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createFinanceActionService } from "./action-service.js";
import { createFinancePaydayService } from "./payday-service.js";
import { createFinanceService } from "./service.js";

// Friday, December 11, 2026 in New York: the paycheck posted this morning, the next is the 25th.
const payFriday = new Date("2026-12-11T17:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing payday fixture");
  return value;
}

describe.sequential("Payday", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  let clock = payFriday;
  const now = () => clock;
  const service = () => createFinancePaydayService({ db: database.db, now });
  const finances = () => createFinanceService({ db: database.db, now });
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-payday" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });
  beforeEach(() => {
    clock = payFriday;
  });

  const context = (userId: string) => ({
    principal: {
      actorId: userId,
      actorType: "user",
      userId,
      scopes: new Set(["finances:read", "finances:write"]),
    } as unknown as Principal,
    requestId: "payday-test",
  });

  /** Checking holds $2,500 after a $2,000 paycheck; rent of $1,200 is due before the next one. */
  async function person({ received = true, rent = 120_000 } = {}) {
    const { db } = database;
    const owner = required(
      (
        await db
          .insert(users)
          .values({
            displayName: "Payday owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const userId = owner.id;
    const providerItemId = `item-${crypto.randomUUID()}`;
    const item = required(
      (
        await db
          .insert(financeProviderItems)
          .values({
            userId,
            provider: "plaid",
            providerItemId,
            syncState: "current",
            lastSyncedAt: payFriday,
            encryptedCredentials: { ciphertext: "x", iv: "x", tag: "x", version: 1 },
          })
          .returning()
      )[0],
    );
    const account = required(
      (
        await db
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
            providerItemRecordId: item.id,
            providerAccountId: crypto.randomUUID(),
            balance: 250_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
            syncState: "current",
            lastSyncedAt: payFriday,
          })
          .returning()
      )[0],
    );
    const stream = required(
      (
        await db
          .insert(financeIncomeStreams)
          .values({
            userId,
            accountId: account.id,
            payer: "HARBOR PAYROLL",
            sourceCurrencyCode: "USD",
            displayName: "Harbor payroll",
            cadence: "biweekly",
            expectedAmount: 200_000,
            amountTolerance: 5_000,
            nextExpectedDate: received ? "2026-12-25" : "2026-12-18",
            lastObservedDate: received ? "2026-12-11" : null,
            confidence: 9_700,
            setupPayReviewedAt: new Date("2026-12-04T12:00:00Z"),
            source: "user",
            status: "active",
          })
          .returning()
      )[0],
    );
    if (rent)
      await db.insert(financeRecurringObligations).values({
        userId,
        accountId: account.id,
        merchant: "Rent",
        displayName: "Rent",
        kind: "bill",
        cadence: "monthly",
        expectedAmount: rent,
        amountTolerance: 500,
        nextExpectedDate: "2026-12-20",
        confidence: 9_000,
        source: "user",
        status: "active",
      });
    const deposit = received ? await paycheck(userId, account.id) : undefined;
    return { userId, account, stream, deposit };
  }
  async function paycheck(
    userId: string,
    accountId: string,
    values: Partial<typeof financeTransactions.$inferInsert> = {},
  ) {
    return required(
      (
        await database.db
          .insert(financeTransactions)
          .values({
            userId,
            accountId,
            merchant: "HARBOR PAYROLL",
            amount: 200_000,
            direction: "income",
            providerDirection: "income",
            currencyCode: "USD",
            pending: false,
            transactionDate: "2026-12-11",
            ...values,
          })
          .returning()
      )[0],
    );
  }
  async function goal(userId: string, values: Partial<typeof financeGoals.$inferInsert> = {}) {
    return required(
      (
        await database.db
          .insert(financeGoals)
          .values({ userId, name: "Emergency fund", targetAmount: 1_000_000, ...values })
          .returning()
      )[0],
    );
  }
  async function budget(
    userId: string,
    lines: { goalId: string; amount: number; obligationId?: string }[],
  ) {
    const { db } = database;
    const plan = required(
      (
        await db
          .insert(financeBudgetPlans)
          .values({ userId, month: "2026-12", status: "active" } as never)
          .returning()
      )[0],
    );
    const total = lines.reduce((sum, line) => sum + line.amount, 0);
    const version = required(
      (
        await db
          .insert(financeBudgetVersions)
          .values({
            planId: plan.id,
            userId,
            version: 1,
            status: "active",
            effectiveFrom: "2026-12",
            expectedResources: total,
            allocatedTotal: total,
            balanceDelta: 0,
            rationale: "Synthetic",
            approvedAt: payFriday,
          })
          .returning()
      )[0],
    );
    await db.insert(financeBudgetAllocations).values(
      lines.map((line) => ({
        userId,
        budgetVersionId: version.id,
        allocationKey: `goal:${line.goalId}`,
        kind: "goal" as const,
        ...line,
      })),
    );
  }
  const only = (payday: FinancePayday): FinancePaydayDecision => {
    expect(payday.decisions).toHaveLength(1);
    return required(payday.decisions[0]);
  };
  const yes = (card: FinancePaydayDecision) => ({
    id: card.id,
    expectedRevision: card.revision,
    amountCents: card.amountCents,
    answer: "hold" as const,
  });

  it("goes from a guess to a payday with one yes when pay lands in savings", async () => {
    const { db } = database;
    const { userId, account, stream } = await person({ received: false });
    const savings = required(
      (
        await db
          .insert(financeAccounts)
          .values({
            ...account,
            id: crypto.randomUUID(),
            name: "Savings",
            providerSubtype: "savings",
            providerAccountId: crypto.randomUUID(),
            balance: 90_000,
          })
          .returning()
      )[0],
    );
    await db
      .update(financeIncomeStreams)
      .set({ accountId: savings.id, setupPayReviewedAt: null, status: "needs_review" })
      .where(eq(financeIncomeStreams.id, stream.id));
    // Bank interest arrives on a schedule too, and nobody should have to rule on it.
    await db.insert(financeIncomeStreams).values({
      ...stream,
      id: crypto.randomUUID(),
      accountId: savings.id,
      payer: "interest earned",
      displayName: "Interest Earned",
      cadence: "monthly",
      expectedAmount: 1_200,
      nextExpectedDate: "2026-12-31",
      setupPayReviewedAt: null,
      status: "needs_review",
    });
    // Only the pay itself counts as evidence: not a pending copy, nor an unrelated deposit.
    for (const transactionDate of ["2026-10-23", "2026-11-06", "2026-11-20", "2026-12-04"])
      await paycheck(userId, savings.id, { transactionDate });
    await paycheck(userId, savings.id, { pending: true });
    await paycheck(userId, savings.id, { merchant: "Interest earned", amount: 1_200 });
    const before = await service().read(userId);
    expect(before.suggestedPaycheck?.recentDeposits).toEqual(
      ["2026-11-06", "2026-11-20", "2026-12-04"].map((date) => ({ date, amountCents: 200_000 })),
    );
    expect(before.suggestedPaycheck?.landsInSavings).toBe(true);
    expect(before).toMatchObject({
      state: "unavailable",
      unavailableReason: "no_payday",
      suggestedPaycheck: {
        incomeStreamId: stream.id,
        name: "Harbor payroll",
        accountName: "Savings",
        amountCents: 200_000,
        nextDate: "2026-12-18",
      },
    });
    const question = required(before.suggestedPaycheck ?? undefined);
    await createFinanceService({ db, now: () => payFriday }).updateIncomeStream(
      question.incomeStreamId,
      { expectedRevision: question.revision, status: "active" },
      context(userId),
    );
    const after = await service().read(userId);
    expect(after).toMatchObject({
      state: "waiting",
      nextPayday: "2026-12-18",
      payLandsInSavings: true,
      // Checking's $2,500 only: neither the savings balance nor the coming pay is added.
      safeToSpendCents: 250_000,
      paycheck: null,
    });
    expect(after.suggestedPaycheck).toBeUndefined();
  });

  it("finds the payday again when a confirmed schedule had the wrong rhythm", async () => {
    const { db } = database;
    // Confirmed as every two weeks, but it comes twice a month, a few business days early.
    const { userId, account, stream } = await person({ received: false });
    await db
      .update(financeIncomeStreams)
      .set({ lastObservedDate: "2025-09-11", nextExpectedDate: "2025-09-22" })
      .where(eq(financeIncomeStreams.id, stream.id));
    const dates = ["2025-07-11", "2025-07-29", "2025-08-13", "2025-08-27", "2025-09-11"];
    for (const transactionDate of [...dates, "2025-09-26"])
      await paycheck(userId, account.id, { transactionDate });
    const finance = createFinanceService({ db, now: () => new Date("2025-09-27T16:00:00Z") });
    const refresh = async () => {
      await finance.refreshCashflowInsights(userId);
      return required(
        (
          await db
            .select()
            .from(financeIncomeStreams)
            .where(eq(financeIncomeStreams.userId, userId))
        )[0],
      );
    };
    const saved = await refresh();
    expect(saved).toMatchObject({
      cadence: "semimonthly",
      payCalendarDays: [11, 27],
      nextExpectedDate: "2025-10-11",
      lastObservedDate: "2025-09-26",
      expectedAmount: 200_000,
      // It is still the pay the person confirmed.
      source: "user",
      status: "active",
      setupPayReviewedAt: stream.setupPayReviewedAt,
    });
    expect((await refresh()).revision).toBe(saved.revision);

    // The person is told, and only they can put it back.
    clock = new Date("2025-09-27T16:00:00Z");
    expect((await service().read(userId)).correctedPayday).toEqual({
      incomeStreamId: stream.id,
      revision: saved.revision,
      name: saved.displayName,
      cadence: "semimonthly",
      calendarDays: [11, 27],
      previousCadence: "biweekly",
      nextDate: "2025-10-11",
    });
    const input = { id: stream.id, expectedRevision: saved.revision };
    const agent = context(userId);
    await expect(
      service().undoCorrection(
        { ...agent, principal: { ...agent.principal, actorType: "agent" } },
        input,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service().undoCorrection(context((await person()).userId), input),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service().undoCorrection(context(userId), { ...input, expectedRevision: 1 }),
    ).rejects.toMatchObject({ code: "conflict" });
    const undone = await service().undoCorrection(context(userId), input);
    expect(undone.correctedPayday).toBeUndefined();
    // Every two weeks from September 22, at its next date, and it stays that way.
    expect(await refresh()).toMatchObject({
      cadence: "biweekly",
      nextExpectedDate: "2025-10-06",
      revision: saved.revision + 1,
    });
    clock = new Date("2025-10-30T16:00:00Z");
    for (const transactionDate of ["2025-10-13", "2025-10-29"])
      await paycheck(userId, account.id, { transactionDate });
    await finances().refreshCashflowInsights(userId);
    expect((await service().read(userId)).correctedPayday).toBeUndefined();
    const [kept] = await db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.id, stream.id));
    expect(kept?.cadence).toBe("biweekly");
    await expect(service().undoCorrection(context(userId), input)).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("asks nothing before the paycheck really arrives", async () => {
    const { userId, account, stream } = await person({ received: false });
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    await expect(service().read(userId)).resolves.toMatchObject({
      state: "waiting",
      paycheck: null,
      decisions: [],
      safeToSpendCents: 250_000,
    });
    // A pending deposit on the day is still a prediction.
    await database.db
      .update(financeIncomeStreams)
      .set({ lastObservedDate: "2026-12-11" })
      .where(eq(financeIncomeStreams.id, stream.id));
    await paycheck(userId, account.id, { pending: true });
    await expect(service().read(userId)).resolves.toMatchObject({ paycheck: null, decisions: [] });
  });

  it("waits for the next paycheck once its day comes instead of asking about the last one", async () => {
    const { userId, stream } = await person();
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    const before = await service().read(userId);
    expect(before.paycheck).not.toBeNull();
    await database.db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: before.asOf })
      .where(eq(financeIncomeStreams.id, stream.id));
    // The last deposit is inside the arrival window, so move the payday it settled further back.
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2026-11-27" })
      .where(eq(financeTransactions.userId, userId));
    await expect(service().read(userId)).resolves.toMatchObject({
      state: "waiting",
      nextPayday: before.asOf,
      paycheck: null,
      decisions: [],
    });
  });

  it("lets an agent correct when confirmed pay arrives, with setup's checks and history", async () => {
    const { userId, stream } = await person();
    const { db } = database;
    const agent = {
      principal: { ...context(userId).principal, actorType: "agent" } as Principal,
      requestId: "pay-schedule-test",
    };
    const schedule = {
      cadence: "semimonthly" as const,
      nextDate: "2026-12-31",
      semimonthlyDays: [15, 31] as [number, number],
    };
    const correct = (input: object = {}, id = stream.id) =>
      finances().updateIncomeStream(
        id,
        { expectedRevision: stream.revision, status: "active", schedule, ...input },
        agent,
      );
    await expect(correct({ status: "paused" })).rejects.toThrow(/pay that is active/);
    await expect(
      correct({ schedule: { cadence: "weekly", nextDate: "2026-12-11" } }),
    ).rejects.toThrow("Choose an upcoming payday.");
    await expect(correct()).resolves.toMatchObject({
      cadence: "semimonthly",
      nextExpectedDate: "2026-12-31",
      payCalendarDays: [15, 31],
      expectedAmount: 2_000,
    });
    await expect(correct()).rejects.toThrow("The recurring source changed.");
    await expect(service().read(userId)).resolves.toMatchObject({ nextPayday: "2026-12-31" });
    const history = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "pay-schedule-test"));
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      action: "finance.income_stream_updated",
      before: { cadence: "biweekly", nextExpectedDate: "2026-12-25", payCalendarDays: null },
      after: { cadence: "semimonthly", nextExpectedDate: "2026-12-31", payCalendarDays: [15, 31] },
    });
    // Monthly pay keeps its day; confirming the pay itself stays with the person.
    const monthly = { schedule: { cadence: "monthly", nextDate: "2027-01-05" } };
    await expect(
      correct({ ...monthly, expectedRevision: stream.revision + 1 }),
    ).resolves.toMatchObject({ cadence: "monthly", payCalendarDays: [5] });
    await db
      .update(financeIncomeStreams)
      .set({ setupPayReviewedAt: null })
      .where(eq(financeIncomeStreams.id, stream.id));
    await expect(correct({ expectedRevision: stream.revision + 2 })).rejects.toThrow(
      /has to confirm this pay/,
    );
  });

  it("asks about a paycheck of another amount and moves the payday on either answer", async () => {
    const answer = async (newUsual: boolean) => {
      const { userId, account, stream } = await person({ received: false });
      await database.db
        .update(financeIncomeStreams)
        .set({ nextExpectedDate: "2026-12-11" })
        .where(eq(financeIncomeStreams.id, stream.id));
      const deposit = await paycheck(userId, account.id, { amount: 260_000 });
      const { changedPaycheck } = await service().read(userId);
      expect(changedPaycheck).toEqual({
        incomeStreamId: stream.id,
        revision: stream.revision,
        name: "Harbor payroll",
        transactionId: deposit.id,
        expectedCents: 200_000,
        amountCents: 260_000,
        receivedDate: "2026-12-11",
      });
      const input = {
        expectedRevision: stream.revision,
        status: "active" as const,
        paycheck: { transactionId: deposit.id, newUsual },
      };
      const agent = context(userId);
      await expect(
        finances().updateIncomeStream(stream.id, input, {
          ...agent,
          principal: { ...agent.principal, actorType: "agent" } as Principal,
        }),
      ).rejects.toThrow("Only the person can say");
      await expect(
        finances().updateIncomeStream(
          stream.id,
          { ...input, paycheck: { transactionId: crypto.randomUUID(), newUsual } },
          context(userId),
        ),
      ).rejects.toThrow("This deposit changed");
      const saved = await finances().updateIncomeStream(stream.id, input, context(userId));
      expect((await service().read(userId)).changedPaycheck).toBeUndefined();
      return saved;
    };
    const moved = { nextExpectedDate: "2026-12-25", lastObservedDate: "2026-12-11" };
    await expect(answer(true)).resolves.toMatchObject({ ...moved, expectedAmount: 2_600 });
    await expect(answer(false)).resolves.toMatchObject({ ...moved, expectedAmount: 2_000 });
  });

  it("does not ask when the usual amount arrived, or when two deposits could be the paycheck", async () => {
    for (const amounts of [[200_000], [260_000, 270_000]]) {
      const { userId, account, stream } = await person({ received: false });
      await database.db
        .update(financeIncomeStreams)
        .set({ nextExpectedDate: "2026-12-11" })
        .where(eq(financeIncomeStreams.id, stream.id));
      for (const amount of amounts) await paycheck(userId, account.id, { amount });
      expect((await service().read(userId)).changedPaycheck).toBeUndefined();
    }
  });

  it("keeps both halves of a split paycheck on one schedule", async () => {
    const { userId, account, stream } = await person();
    const { db } = database;
    const { id: _id, providerAccountId: _provider, ...copy } = account;
    const savings = required(
      (
        await db
          .insert(financeAccounts)
          .values({ ...copy, name: "Savings", providerAccountId: crypto.randomUUID() })
          .returning()
      )[0],
    );
    const id = crypto.randomUUID();
    await db.insert(financeIncomeStreams).values({
      ...stream,
      id,
      accountId: savings.id,
      payer: "HARBOR SAVINGS",
      payrollJobId: stream.id,
      payrollTransition: { previousId: stream.id, currentId: id, kind: "split_deposit" },
    });
    await expect(
      finances().updateIncomeStream(
        stream.id,
        {
          expectedRevision: stream.revision,
          status: "active",
          schedule: { cadence: "weekly", nextDate: "2026-12-18" },
        },
        context(userId),
      ),
    ).rejects.toThrow(/same payday and frequency/);
  });

  it("shows the person the corrected paydays when an agent's change needs review", async () => {
    const { userId, stream } = await person();
    const actions = createFinanceActionService({
      db: database.db,
      finances: finances(),
      now: () => clock,
    });
    const outcome = await actions.performDirect(
      "income_stream",
      {
        id: stream.id,
        expectedRevision: stream.revision,
        status: "active",
        schedule: { cadence: "semimonthly", nextDate: "2026-12-31", semimonthlyDays: [15, 31] },
      },
      {
        principal: {
          ...context(userId).principal,
          actorType: "agent",
          scopes: new Set(["finances:write"]),
        } as Principal,
        requestId: "pay-schedule-review",
      },
    );
    expect(JSON.stringify(outcome)).toContain(
      "Set Harbor payroll to arrive twice a month on days 15 and 31, next on 2026-12-31.",
    );
  });

  it("starts from a deposit the bank posted, and closes when it is reversed", async () => {
    const { userId, account, stream } = await person({ received: false, rent: 0 });
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    clock = new Date("2026-12-18T17:00:00Z");
    await database.db
      .update(financeAccounts)
      .set({ lastSyncedAt: clock })
      .where(eq(financeAccounts.id, account.id));
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: clock })
      .where(eq(financeProviderItems.userId, userId));
    const deposit = await paycheck(userId, account.id, { transactionDate: "2026-12-18" });
    await finances().refreshCashflowInsights(userId);
    const payday = await service().read(userId);
    expect(payday).toMatchObject({
      state: "ready",
      nextPayday: "2027-01-01",
      paycheck: { transactionId: deposit.id, incomeStreamId: stream.id, amountCents: 200_000 },
    });
    // December 4 and 18 share the month's $400.
    await service().answer(context(userId), yes(only(payday)));
    await expect(finances().getForecast(userId)).resolves.toMatchObject({ safeToSpend: 2_300 });
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "matched" })
      .where(eq(financeTransactions.id, deposit.id));
    const reversed = await service().read(userId);
    expect(reversed).toMatchObject({ paycheck: null, decisions: [], holds: [], heldCents: 0 });
    await expect(finances().getForecast(userId)).resolves.toMatchObject({ safeToSpend: 2_500 });
  });

  it("holds the budget's share, lowers Safe to spend and can be undone", async () => {
    const { userId } = await person();
    const fund = await goal(userId);
    await budget(userId, [{ goalId: fund.id, amount: 40_000 }]);
    const payday = await service().read(userId);
    expect(payday).toMatchObject({
      state: "ready",
      asOf: "2026-12-11",
      nextPayday: "2026-12-25",
      billsBeforePaydayCents: 120_000,
      billsBeforePaydayCount: 1,
      safeToSpendCents: 130_000,
      heldCents: 0,
    });
    const card = only(payday);
    expect(card).toMatchObject({
      goalId: fund.id,
      amountCents: 20_000,
      plannedCents: 20_000,
      basis: "budget",
      revision: 0,
      reason:
        "This paycheck’s share of your budget for Emergency fund. Bills through Dec 25 are already covered.",
    });
    expect(only(await service().read(userId)).id).toBe(card.id);

    const held = await service().answer(context(userId), yes(card));
    expect(held).toMatchObject({
      decisions: [],
      safeToSpendCents: 110_000,
      heldCents: 20_000,
      holds: [{ id: card.id, revision: 1, amountCents: 20_000, untilDate: "2026-12-25" }],
    });
    await expect(finances().getForecast(userId)).resolves.toMatchObject({ safeToSpend: 1_100 });
    // The same tap again changes nothing, and neither the goal nor the budget moved.
    await expect(service().answer(context(userId), yes(card))).rejects.toMatchObject({
      code: "conflict",
    });
    const [saved] = await database.db
      .select()
      .from(financeGoals)
      .where(eq(financeGoals.id, fund.id));
    expect(saved?.currentAmount).toBe(0);

    const change = { id: card.id, expectedRevision: 1 };
    const moved = await service().markMoved(context(userId), change);
    expect(moved).toMatchObject({
      safeToSpendCents: 130_000,
      holds: [],
      settled: [{ id: card.id, status: "moved", revision: 2 }],
    });
    await expect(service().markMoved(context(userId), change)).rejects.toMatchObject({
      code: "conflict",
    });
    const heldAgain = await service().undo(context(userId), { ...change, expectedRevision: 2 });
    expect(heldAgain.holds).toMatchObject([{ id: card.id, revision: 3 }]);
    const reopened = await service().undo(context(userId), { ...change, expectedRevision: 3 });
    expect(only(reopened)).toMatchObject({ id: card.id, revision: 4, amountCents: 20_000 });
    await expect(
      service().undo(context(userId), { ...change, expectedRevision: 4 }),
    ).rejects.toMatchObject({ code: "conflict" });
    const audit = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.userId, userId));
    expect(audit.map((row) => row.action).sort()).toEqual([
      "finance.payday_choice_held",
      "finance.payday_choice_held",
      "finance.payday_choice_moved",
      "finance.payday_choice_reopened",
    ]);
  });

  it("keeps a no, and ends a hold on the next payday", async () => {
    const { userId, account } = await person();
    const fund = await goal(userId, { priority: "high" });
    const trip = await goal(userId, {
      name: "Trip",
      targetAmount: 90_000,
      deadline: "2027-01-08",
    });
    await budget(userId, [{ goalId: fund.id, amount: 40_000 }]);
    const first = await service().read(userId);
    expect(first.decisions.map((row) => [row.goalName, row.amountCents, row.basis])).toEqual([
      ["Emergency fund", 20_000, "budget"],
      ["Trip", 30_000, "deadline"],
    ]);
    expect(first.decisions[1]?.reason).toBe(
      "Keeps Trip on track for Jan 8, 2027. Bills through Dec 25 are already covered.",
    );
    const [a, b] = first.decisions as [FinancePaydayDecision, FinancePaydayDecision];
    await service().answer(context(userId), { ...yes(a), answer: "skip" });
    const settled = await service().answer(context(userId), yes(b));
    expect(settled).toMatchObject({
      decisions: [],
      safeToSpendCents: 100_000,
      settled: [{ goalId: fund.id, status: "declined" }],
      holds: [{ goalId: trip.id }],
    });
    clock = new Date("2026-12-25T17:00:00Z");
    await database.db
      .update(financeIncomeStreams)
      .set({ lastObservedDate: "2026-12-25", nextExpectedDate: "2027-01-08" })
      .where(eq(financeIncomeStreams.userId, userId));
    await paycheck(userId, account.id, { transactionDate: "2026-12-25" });
    await database.db
      .update(financeAccounts)
      .set({ lastSyncedAt: clock })
      .where(eq(financeAccounts.id, account.id));
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: clock })
      .where(eq(financeProviderItems.userId, userId));
    await database.db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: "2027-01-20" })
      .where(eq(financeRecurringObligations.userId, userId));
    const next = await service().read(userId);
    expect(next).toMatchObject({ heldCents: 0, holds: [], settled: [] });
    // Nothing marked as moved, so the trip still needs all of it from the two checks left.
    expect(next.decisions.map((row) => [row.goalName, row.amountCents])).toEqual([
      ["Emergency fund", 20_000],
      ["Trip", 45_000],
    ]);
  });

  it("asks only for what bills leave, and never for a goal a transfer already pays", async () => {
    const { userId } = await person({ rent: 240_000 });
    const [fund, car, auto] = [
      await goal(userId),
      await goal(userId, { name: "Car", priority: "high" }),
      await goal(userId, { name: "Auto-saved", priority: "high" }),
    ];
    const [transfer] = await database.db
      .select({ id: financeRecurringObligations.id })
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    await budget(userId, [
      { goalId: fund.id, amount: 40_000 },
      { goalId: car.id, amount: 15_000 },
      { goalId: auto.id, amount: 10_000, obligationId: required(transfer).id },
    ]);
    const payday = await service().read(userId);
    expect(payday.safeToSpendCents).toBe(10_000);
    expect(payday.decisions.map((row) => [row.goalName, row.amountCents, row.reason])).toEqual([
      [
        "Car",
        7_500,
        "This paycheck’s share of your budget for Car. Bills through Dec 25 are already covered.",
      ],
      [
        "Emergency fund",
        2_500,
        "This paycheck’s share of your budget for Emergency fund. The plan was $200, but this is all that’s left after bills through Dec 25.",
      ],
    ]);
    // A hold never turns a later shortfall into a bigger one.
    await service().answer(context(userId), yes(required(payday.decisions[0])));
    await database.db
      .update(financeAccounts)
      .set({ balance: 245_000 })
      .where(eq(financeAccounts.userId, userId));
    await expect(service().read(userId)).resolves.toMatchObject({
      safeToSpendCents: 0,
      heldCents: 5_000,
      decisions: [],
    });
    await database.db
      .update(financeAccounts)
      .set({ balance: 230_000 })
      .where(eq(financeAccounts.userId, userId));
    await expect(service().read(userId)).resolves.toMatchObject({
      safeToSpendCents: -10_000,
      heldCents: 0,
      decisions: [],
    });
  });

  it("refuses a changed amount, two matching deposits and someone else's choice", async () => {
    const { userId, account } = await person();
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    const card = only(await service().read(userId));
    await expect(
      service().answer(context(userId), { ...yes(card), amountCents: 19_999 }),
    ).rejects.toMatchObject({ code: "conflict" });
    // Two taps at once settle one answer.
    const both = await Promise.allSettled([
      service().answer(context(userId), yes(card)),
      service().answer(context(userId), { ...yes(card), answer: "skip" }),
    ]);
    expect(both.map((row) => row.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(
      await database.db
        .select()
        .from(financePaydayChoices)
        .where(eq(financePaydayChoices.userId, userId)),
    ).toHaveLength(1);
    const other = await person();
    for (const change of ["undo", "markMoved"] as const)
      await expect(
        service()[change](context(other.userId), { id: card.id, expectedRevision: 1 }),
      ).rejects.toMatchObject({ code: "not_found" });
    await paycheck(userId, account.id);
    await expect(service().read(userId)).resolves.toMatchObject({
      state: "waiting",
      paycheck: null,
    });
  });

  it("reads the owner's posting day and only the schedule's own payer", async () => {
    const { userId, account, deposit } = await person();
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    // 11 PM on December 11 in New York is already the 12th in UTC.
    const id = required(deposit).id;
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2026-12-12T04:00:00Z" })
      .where(eq(financeTransactions.id, id));
    await expect(service().read(userId)).resolves.toMatchObject({
      paycheck: { transactionId: id, receivedDate: "2026-12-11" },
      decisions: [{ amountCents: 20_000 }],
    });
    // Another credit of the same amount on the day is not a second paycheck, or the paycheck.
    await paycheck(userId, account.id, { merchant: "RIVER REFUNDS" });
    await expect(service().read(userId)).resolves.toMatchObject({
      paycheck: { transactionId: id },
    });
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "matched" })
      .where(eq(financeTransactions.id, id));
    await expect(service().read(userId)).resolves.toMatchObject({ paycheck: null, decisions: [] });
  });

  it("counts earlier holds toward the month unless their paycheck was reversed", async () => {
    const { userId, account } = await person();
    const fund = await goal(userId);
    await budget(userId, [{ goalId: fund.id, amount: 40_000 }]);
    // Two earlier checks this month; the first posted at 11 PM on November 30 in New York.
    const earlier = async (transactionDate: string) => {
      const row = await paycheck(userId, account.id, { transactionDate });
      await database.db.insert(financePaydayChoices).values({
        id: crypto.randomUUID(),
        userId,
        transactionId: row.id,
        goalId: fund.id,
        status: "held",
        amount: 30_000,
        holdUntil: "2026-12-11",
        revision: 1,
        updatedAt: payFriday,
      });
      return row;
    };
    await earlier("2026-12-01T04:00:00Z");
    expect(only(await service().read(userId)).amountCents).toBe(20_000);
    const counted = await earlier("2026-12-04");
    expect(only(await service().read(userId)).amountCents).toBe(10_000);
    await database.db
      .update(financeTransactions)
      .set({ reconciliationStatus: "matched" })
      .where(eq(financeTransactions.id, counted.id));
    expect(only(await service().read(userId)).amountCents).toBe(20_000);
  });

  it("asks nothing while Safe to spend can't be worked out", async () => {
    const { userId, account } = await person();
    await budget(userId, [{ goalId: (await goal(userId)).id, amount: 40_000 }]);
    await database.db
      .update(financeAccounts)
      .set({ balance: null })
      .where(eq(financeAccounts.id, account.id));
    await expect(service().read(userId)).resolves.toMatchObject({
      state: "unavailable",
      unavailableReason: "no_balance",
      safeToSpendCents: null,
      decisions: [],
    });
  });
});
