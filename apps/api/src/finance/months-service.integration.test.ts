import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeBalanceSnapshots,
  financeCategories,
  financeEconomicEvents,
  financeIncomeStreams,
  financeRecurringObligations,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { finalDayOfMonth } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceMonthsService } from "./months-service.js";
import { createFinanceSpendingService } from "./spending-service.js";

const required = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("Missing Months fixture");
  return value;
};

const provenance = (actorId: string) => ({
  actorId,
  actorType: "user",
  confidence: null,
  evidence: {},
  maintenanceRunId: null,
  observedAt: "2026-09-12T18:00:00Z",
  requestId: null,
  sourceId: null,
});

describe.sequential("Months", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-months" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  type Row = Partial<typeof financeTransactions.$inferInsert> & {
    merchant: string;
    amount: number;
    transactionDate: string;
  };
  async function person() {
    const { db } = database;
    const owner = required(
      (
        await db
          .insert(users)
          .values({
            displayName: "Months owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const userId = owner.id;
    const account = async (values: Partial<typeof financeAccounts.$inferInsert>) =>
      required(
        (
          await db
            .insert(financeAccounts)
            .values({
              userId,
              provider: "manual",
              name: "Checking",
              institution: "Harbor Bank",
              kind: "cash",
              currencyCode: "USD",
              ownershipType: "individual",
              ownershipShareBps: 10_000,
              ...values,
            })
            .returning()
        )[0],
      ).id;
    const checking = await account({});
    const add = async (rows: Row[]) =>
      db
        .insert(financeTransactions)
        .values(
          rows.map((row) => ({
            userId,
            accountId: checking,
            direction: "expense" as const,
            providerDirection: row.direction === "income" ? ("income" as const) : undefined,
            ...row,
          })),
        )
        .returning();
    const category = async (name: string) =>
      required(
        (
          await db
            .insert(financeCategories)
            .values({ userId, name, slug: name.toLowerCase(), group: "essentials" })
            .returning()
        )[0],
      ).id;
    return { userId, checking, account, add, category };
  }
  const service = (at: string) =>
    createFinanceMonthsService({ db: database.db, now: () => new Date(at) });
  const pay = (transactionDate: string, amount = 400_000): Row => ({
    merchant: "Studio North",
    amount,
    transactionDate,
    direction: "income",
    providerCategory: "INCOME",
    providerCategoryDetailed: "INCOME_WAGES",
    category: "INCOME",
    categorySource: "provider",
  });

  it("adds up each month the way Spending does, and averages the finished ones", async () => {
    const me = await person();
    const food = await me.category("Eating out");
    const raw = await me.category("FOOD_AND_DRINK");
    const own = await me.category("Food & Drink");
    const home = await me.category("Rent");
    await database.db.insert(financeRecurringObligations).values({
      userId: me.userId,
      merchant: "Maple Street Rent",
      displayName: "Rent",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 200_000,
      amountTolerance: 0,
      confidence: 10_000,
      source: "user",
      status: "active",
    });
    const months = ["06", "07", "08", "09", "10", "11"].map((month) => `2026-${month}`);
    for (const [index, month] of months.entries()) {
      await me.add([
        pay(`${month}-01`),
        pay(`${month}-15`),
        {
          merchant: "Maple Street Rent",
          amount: 200_000,
          transactionDate: `${month}-02`,
          categoryId: home,
        },
        {
          merchant: "Olmsted",
          amount: 20_000 + index * 5_000,
          transactionDate: `${month}-20`,
          categoryId: food,
        },
        {
          merchant: "Corner Coffee",
          amount: 1_000,
          transactionDate: `${month}-21`,
          categoryId: raw,
        },
        {
          merchant: "Corner Coffee",
          amount: 1_000,
          transactionDate: `${month}-22`,
          categoryId: own,
        },
        { merchant: "Odd shop", amount: 500, transactionDate: `${month}-23` },
      ]);
    }
    await me.add([
      pay("2026-07-30"),
      {
        merchant: "Northside Electronics",
        amount: 700_000,
        transactionDate: "2026-08-14",
        categoryId: food,
      },
      // Money that isn't income, and money that isn't spent.
      {
        merchant: "Payment from a friend",
        amount: 5_000,
        transactionDate: "2026-10-03",
        direction: "income",
        providerCategory: "TRANSFER_IN",
        category: "TRANSFER_IN",
        categorySource: "provider",
      },
      {
        merchant: "Automatic investment",
        amount: 9_000,
        transactionDate: "2026-10-04",
        providerDirection: "expense",
        providerCategory: "TRANSFER_OUT",
        providerCategoryDetailed: "TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS",
        category: "TRANSFER_OUT",
        categorySource: "provider",
      },
      {
        merchant: "Interest earned",
        amount: 300,
        transactionDate: "2026-10-31",
        direction: "income",
        providerCategory: "INCOME",
        category: "INCOME",
        categorySource: "provider",
      },
      pay("2026-12-10"),
      {
        merchant: "Olmsted",
        amount: 9_000,
        transactionDate: "2026-12-12",
        categoryId: food,
        pending: true,
      },
    ]);
    // A returned purchase comes off spending and never looks like income.
    const [bought, returned] = await me.add([
      { merchant: "Outfitters", amount: 8_000, transactionDate: "2026-09-05", categoryId: home },
      {
        merchant: "Outfitters",
        amount: 8_000,
        transactionDate: "2026-09-09",
        categoryId: home,
        direction: "income",
      },
    ]);
    const event = required(
      (
        await database.db
          .insert(financeEconomicEvents)
          .values({
            userId: me.userId,
            kind: "refund",
            stableKey: "returned",
          })
          .returning()
      )[0],
    );
    await database.db.insert(financeTransactionRelationships).values({
      userId: me.userId,
      economicEventId: event.id,
      relationship: "refund",
      transactionIds: [required(bought).id, required(returned).id],
      rationale: "Set up for this test.",
      provenance: provenance(me.userId),
    });

    const at = "2026-12-22T17:00:00Z";
    const view = await service(at).read(me.userId);
    expect(view.months.map((item) => [item.month, item.state])).toEqual([
      ...months.map((month) => [month, "finished"]),
      ["2026-12", "current"],
    ]);

    // The deciding checks: Out is Spending's own figure, and In less Out is Kept, to the cent.
    const spending = createFinanceSpendingService({ db: database.db, now: () => new Date(at) });
    for (const item of view.months) {
      const { snapshot } = await spending.readSpending(me.userId, {
        scope: {
          from: item.from,
          through: finalDayOfMonth(item.month),
          timezone: "America/New_York",
          accountIds: null,
          categoryIds: null,
          basis: "personal_cost",
          includePending: true,
          subtractRefunds: true,
        },
        grouping: "auto",
        includeUncategorized: true,
      });
      const totals = required(item.totals ?? undefined);
      expect(totals.outCents, item.month).toBe(snapshot.netCents);
      expect(totals.keptCents).toBe(totals.inCents - totals.outCents);
      expect(item.categories.reduce((sum, row) => sum + row.cents, 0)).toBe(totals.outCents);
    }

    const [june, july, august, september, october] = view.months;
    expect(june?.totals).toEqual({
      inCents: 800_000,
      outCents: 222_500,
      keptCents: 577_500,
      billsCents: 200_000,
    });
    expect(june?.categories.map((row) => [row.name, row.cents])).toEqual([
      ["Rent", 200_000],
      ["Eating out", 20_000],
      // The bank's own code joined the person's category.
      ["Food & Drink", 2_000],
      ["Not sorted yet", 500],
    ]);
    expect(june?.categories[2]).toMatchObject({
      id: own,
      shops: [{ name: "Corner Coffee", cents: 2_000, count: 2 }],
    });
    expect(july?.paychecks).toHaveLength(3);
    expect(july?.notes[0]).toMatchObject({ kind: "paychecks", title: "Three paychecks" });
    expect(august?.totals?.keptCents).toBeLessThan(0);
    expect(august?.notes[0]).toMatchObject({
      kind: "one_off",
      title: "Northside Electronics, $7,000",
    });
    expect(september?.notIncome.paidBackCents).toBe(8_000);
    expect(october?.notIncome).toEqual({
      paidBackCents: 0,
      betweenAccountsCents: 0,
      unsortedCents: 5_000,
    });
    expect(october?.sources).toEqual([
      { kind: "pay", name: "Studio North", cents: 800_000, count: 2 },
      { kind: "interest", name: "Interest", cents: 300, count: 1 },
    ]);
    expect(view.months.at(-1)).toMatchObject({ pendingCents: 9_000, checked: false });
    expect(view.average).toMatchObject({
      months,
      billsCents: 200_000,
      paychecks: { count: 2, cents: 800_000 },
    });
    expect(view.average?.keptCents).toBe(
      (view.average?.inCents ?? 0) - (view.average?.outCents ?? 0),
    );
    expect(view.notes[0]).toMatchObject({ kind: "paychecks", title: "Plan on $8,000" });
  }, 60_000);

  it("splits the net worth change into what was kept and what moved by itself", async () => {
    const me = await person();
    const fund = await me.account({ name: "Index fund", kind: "investment", provider: "plaid" });
    await me.add([
      { merchant: "Opening", amount: 100_000, transactionDate: "2026-09-01", direction: "income" },
      pay("2026-11-05", 50_000),
      { merchant: "Olmsted", amount: 20_000, transactionDate: "2026-11-09" },
    ]);
    const snapshot = (accountId: string, observedOn: string, balanceCents: number) => ({
      userId: me.userId,
      accountId,
      observedOn,
      observedAt: new Date(`${observedOn}T15:00:00Z`),
      balanceCents,
      currencyCode: "USD",
    });
    await database.db
      .insert(financeBalanceSnapshots)
      .values([
        snapshot(fund, "2026-10-31", 500_000),
        snapshot(fund, "2026-11-30", 512_000),
        snapshot(me.checking, "2026-12-02", 130_000),
      ]);
    const view = await service("2026-12-04T17:00:00Z").read(me.userId);
    const november = view.months.find((item) => item.month === "2026-11");
    expect(november).toMatchObject({
      state: "finished",
      netWorth: { endCents: 642_000, changeCents: 42_000, marketsCents: 12_000, workedOut: true },
    });
    // The fund's value in September was never recorded, so October has no change to show.
    expect(view.months.find((item) => item.month === "2026-10")?.netWorth).toBeNull();
    expect(view.average?.netWorth?.months).toEqual(["2026-11"]);
  }, 60_000);

  it("keeps the other months when one can't be reconciled, and leaves unfinished ones out", async () => {
    const me = await person();
    const [broken] = await me.add([
      { merchant: "Broken link", amount: 100, transactionDate: "2026-09-12" },
      { merchant: "Late start", amount: 100, transactionDate: "2026-08-20" },
      { merchant: "Olmsted", amount: 100, transactionDate: "2026-10-12" },
      { merchant: "Olmsted", amount: 300, transactionDate: "2026-11-12" },
    ]);
    const event = required(
      (
        await database.db
          .insert(financeEconomicEvents)
          .values({
            userId: me.userId,
            kind: "refund",
            stableKey: "broken",
          })
          .returning()
      )[0],
    );
    await database.db.insert(financeTransactionRelationships).values({
      userId: me.userId,
      economicEventId: event.id,
      relationship: "refund",
      transactionIds: [required(broken).id, crypto.randomUUID()],
      rationale: "Set up for this test.",
      provenance: provenance(me.userId),
    });
    const view = await service("2026-12-02T17:00:00Z").read(me.userId);
    expect(view.months.map((item) => [item.month, item.state])).toEqual([
      ["2026-08", "partial"],
      ["2026-09", "unreadable"],
      ["2026-10", "finished"],
      ["2026-11", "settling"],
      ["2026-12", "current"],
    ]);
    expect(view.months[1]).toMatchObject({ totals: null, netWorth: null, categories: [] });
    expect(view.average).toMatchObject({ months: ["2026-10"], outCents: 100 });
    expect(view.average?.netWorth).toBeNull();
  }, 60_000);

  it("waits for a bank that is still sending its past", async () => {
    const me = await person();
    await me.add([{ merchant: "Olmsted", amount: 100, transactionDate: "2026-10-01" }]);
    await me.account({ provider: "plaid", status: "connected", name: "Blue Card", kind: "debt" });
    const loading = await service("2026-12-22T17:00:00Z").read(me.userId);
    expect(loading).toMatchObject({ average: null, history: { loading: true } });
    await database.db
      .update(financeAccounts)
      .set({ lastSyncedAt: new Date("2026-12-22T16:00:00Z") })
      .where(eq(financeAccounts.userId, me.userId));
    const ready = await service("2026-12-22T17:00:00Z").read(me.userId);
    expect(ready.average?.months).toEqual(["2026-10", "2026-11"]);

    const nobody = await person();
    const empty = await service("2026-12-22T17:00:00Z").read(nobody.userId);
    expect(empty).toMatchObject({ average: null, history: { from: null, loading: false } });
    expect(empty.months).toHaveLength(1);
    await expect(service("2026-12-22T17:00:00Z").read(crypto.randomUUID())).rejects.toThrow(
      "Account not found.",
    );
  }, 60_000);

  it("names a paycheck by the person's own pay schedule", async () => {
    const me = await person();
    await database.db.insert(financeIncomeStreams).values({
      userId: me.userId,
      accountId: me.checking,
      payer: `studio north payroll:${me.checking}`,
      displayName: "Studio North",
      cadence: "biweekly",
      expectedAmount: 400_000,
      amountTolerance: 0,
      confidence: 10_000,
      source: "user",
      status: "active",
    });
    await me.add([
      {
        merchant: "Studio North Payroll",
        amount: 400_000,
        transactionDate: "2026-12-04",
        direction: "income",
        providerCategory: "TRANSFER_IN",
        category: "TRANSFER_IN",
        categorySource: "provider",
      },
    ]);
    const view = await service("2026-12-22T17:00:00Z").read(me.userId);
    expect(view.months.at(-1)?.paychecks).toEqual([
      { name: "Studio North", date: "2026-12-04", cents: 400_000 },
    ]);
  }, 60_000);
});
