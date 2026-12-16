import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeEconomicEvents,
  financeIncomeStreams,
  financeMerchants,
  financeProfileVersions,
  financeRecurringObligations,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceSetupDraftService, readFinancePlanningDate } from "./setup-draft-service.js";

const now = new Date("2026-12-06T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing setup fixture");
  return value;
}

describe.sequential("Finance setup draft", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-setup-draft" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  async function fixture() {
    const db = database.db;
    const owner = required(
      (
        await db
          .insert(users)
          .values({
            displayName: "Setup owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const account = (values: Partial<typeof financeAccounts.$inferInsert>) =>
      db
        .insert(financeAccounts)
        .values({
          userId: owner.id,
          provider: "plaid",
          status: "connected",
          name: "Checking",
          institution: "Synthetic Bank",
          kind: "cash",
          providerType: "depository",
          providerSubtype: "checking",
          providerItemId: "item-synthetic",
          balance: 250_000,
          currencyCode: "USD",
          ownershipType: "individual",
          ownershipShareBps: 10_000,
          syncState: "current",
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    const checking = await account({});
    // A bank vault on the same connection is a reserve and must not raise the number.
    const vault = await account({
      name: "Travel vault",
      providerSubtype: "cash management",
      providerAccountId: "vault-1",
      balance: 600_000,
    });
    const manual = await account({
      provider: "manual",
      status: "manual",
      name: "Cash jar",
      balance: 900_000,
    });
    const stream = required(
      (
        await db
          .insert(financeIncomeStreams)
          .values({
            userId: owner.id,
            accountId: checking.id,
            payer: "HARBOR PAYROLL",
            displayName: "Harbor payroll",
            cadence: "biweekly",
            expectedAmount: 200_000,
            amountTolerance: 5_000,
            nextExpectedDate: "2026-12-11",
            confidence: 9_700,
            source: "inferred",
            status: "needs_review",
          })
          .returning()
      )[0],
    );
    const obligation = (merchant: string, amount: number, next: string) =>
      db
        .insert(financeRecurringObligations)
        .values({
          userId: owner.id,
          accountId: checking.id,
          merchant,
          displayName: merchant,
          kind: "bill",
          cadence: "monthly",
          expectedAmount: amount,
          amountTolerance: 500,
          nextExpectedDate: next,
          confidence: 9_000,
          source: "inferred",
          status: "needs_review",
        })
        .returning()
        .then((rows) => required(rows[0]));
    const rent = await obligation("Rent", 120_000, "2026-12-08");
    const gym = await obligation("Gym", 4_000, "2026-12-20");
    const transferGroupId = crypto.randomUUID();
    const tx = (values: Partial<typeof financeTransactions.$inferInsert>) => ({
      userId: owner.id,
      accountId: checking.id,
      merchant: "Grocer",
      amount: 10_000,
      direction: "expense" as const,
      transactionDate: "2026-11-10",
      ...values,
    });
    await db.insert(financeTransactions).values([
      tx({ transactionDate: "2026-09-01", amount: 30_000 }),
      tx({ transactionDate: "2026-10-12", amount: 30_000 }),
      tx({ transactionDate: "2026-11-10", amount: 30_000 }),
      tx({ transactionDate: "2026-11-01", merchant: "Rent", amount: 120_000 }),
      tx({
        transactionDate: "2026-11-20",
        direction: "transfer",
        merchant: "To savings",
        transferGroupId,
      }),
      tx({
        transactionDate: "2026-11-20",
        direction: "transfer",
        merchant: "From checking",
        transferGroupId,
      }),
      tx({ accountId: manual.id, transactionDate: "2026-11-15", amount: 99_000 }),
    ]);
    const context = await loadFinanceAuthorization({
      db,
      principal: {
        actorId: owner.id,
        actorType: "user",
        userId: owner.id,
        scopes: new Set(["finances:write"]),
      },
      requestId: "setup-draft",
    });
    const service = createFinanceSetupDraftService({ db, now: () => now });
    return { owner, checking, manual, stream, rent, gym, vault, context, service };
  }

  it("reads only synced facts and estimates what is left until payday", async () => {
    const f = await fixture();
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(draft.source).toBe("ready");
    expect(draft.asOf).toBe("2026-12-06");
    // From September 1, the earliest synced charge; manual rows don't count.
    expect(draft.history).toEqual({ months: 3 });
    expect(draft.verdict).toMatchObject({
      state: "estimate",
      balanceCents: 250_000,
      billsBeforePaydayCents: 120_000,
      amountCents: 130_000,
      untilDate: "2026-12-11",
      assumptions: [],
    });
    expect(draft.pay).toEqual([
      expect.objectContaining({ id: f.stream.id, steady: true, status: "needs_review" }),
    ]);
    expect(draft.bills.map((row) => row.name)).toEqual(["Rent", "Gym"]);
    expect(draft.notSpending.transferCount).toBe(1);
    expect(draft.plan).toMatchObject({
      basisMonths: 3,
      flexibleMonthlyCents: 30_000,
      billsMonthlyCents: 124_000,
      incomeMonthlyCents: 433_333,
    });
  });

  it("files a yearly bill's set-aside under the category its payments had before the window", async () => {
    const f = await fixture();
    const db = database.db;
    const insurance = required(
      (
        await db
          .insert(financeCategories)
          .values({ userId: f.owner.id, name: "Insurance", slug: "insurance", group: "bills" })
          .returning()
      )[0],
    );
    const fees = required(
      (
        await db
          .insert(financeCategories)
          .values({ userId: f.owner.id, name: "Fees", slug: "fees", group: "other" })
          .returning()
      )[0],
    );
    await db.insert(financeRecurringObligations).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "GEICO",
      displayName: "Car insurance",
      kind: "bill",
      cadence: "yearly",
      expectedAmount: 96_000,
      amountTolerance: 2_000,
      nextExpectedDate: "2027-03-14",
      confidence: 9_000,
      source: "inferred",
      status: "active",
    });
    const charge = (transactionDate: string, amount: number, categoryId: string) => ({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "GEICO",
      amount,
      categoryId,
      direction: "expense" as const,
      transactionDate,
    });
    await db.insert(financeTransactions).values([
      // Last year's premium, months before the 130-day spending window.
      charge("2026-03-14", 95_500, insurance.id),
      // A small fee at the same merchant is not the bill.
      charge("2026-05-02", 1_500, fees.id),
    ]);
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(draft.plan.setAsides).toEqual([
      expect.objectContaining({ name: "Car insurance", categoryId: insurance.id }),
    ]);
  });

  it("applies answers, fixes and the derived profile facts in one idempotent commit", async () => {
    const f = await fixture();
    const input = {
      idempotencyKey: `setup-${crypto.randomUUID()}`,
      pay: [{ id: f.stream.id, revision: f.stream.revision, keep: true, amountCents: 210_000 }],
      bills: [
        { id: f.rent.id, revision: f.rent.revision, keep: true, nextDate: "2026-12-09" },
        { id: f.gym.id, revision: f.gym.revision, keep: false },
      ],
    };
    const result = await f.service.confirmFinanceSetupDraft(input, f.context);
    expect(result.profileVersion).toBe(1);
    expect(result.draft.bills.map((row) => row.name)).toEqual(["Rent"]);
    expect(result.draft.pay[0]).toMatchObject({ amountCents: 210_000, status: "active" });
    const [stream] = await database.db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.id, f.stream.id));
    expect(stream).toMatchObject({ source: "user", status: "active", revision: 2 });
    const [gym] = await database.db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.id, f.gym.id));
    expect(gym?.status).toBe("cancelled");
    const [profile] = await database.db
      .select()
      .from(financeProfileVersions)
      .where(eq(financeProfileVersions.userId, f.owner.id));
    expect(profile).toMatchObject({
      incomeStability: "stable",
      expectedMonthlyTakeHome: 455_000,
      // The vault on the checking connection is the reserve; checking is spending money.
      liquidReserves: 600_000,
    });
    expect(profile?.planning).toMatchObject({
      recurringIncome: { amountCents: 455_000, nextDate: "2026-12-11" },
      obligations: [expect.objectContaining({ id: f.rent.id, amountCents: 120_000, dueDay: 9 })],
    });
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.userId, f.owner.id), eq(auditEvents.requestId, "setup-draft")));
    expect(audits.map((row) => row.action).sort()).toEqual(
      [
        "finance.income_stream_updated",
        "finance.profile.updated",
        "finance.recurring_obligation_updated",
        "finance.recurring_obligation_updated",
      ].sort(),
    );
    const replay = await f.service.confirmFinanceSetupDraft(input, f.context);
    expect(replay.profileVersion).toBe(1);
  });

  it("fills liquid reserves from reserve accounts only once, never over an earlier answer", async () => {
    const f = await fixture();
    const confirm = () =>
      f.service.confirmFinanceSetupDraft(
        { idempotencyKey: `setup-${crypto.randomUUID()}`, pay: [], bills: [] },
        f.context,
      );
    await confirm();
    await database.db
      .update(financeAccounts)
      .set({ balance: 700_000 })
      .where(eq(financeAccounts.id, f.vault.id));
    expect((await confirm()).profileVersion).toBe(2);
    const versions = await database.db
      .select({
        version: financeProfileVersions.version,
        reserves: financeProfileVersions.liquidReserves,
      })
      .from(financeProfileVersions)
      .where(eq(financeProfileVersions.userId, f.owner.id));
    expect(versions.sort((a, b) => a.version - b.version)).toEqual([
      { version: 1, reserves: 600_000 },
      { version: 2, reserves: 600_000 },
    ]);
  });

  it("refuses answers to items that changed since they were shown", async () => {
    const f = await fixture();
    await expect(
      f.service.confirmFinanceSetupDraft(
        {
          idempotencyKey: `setup-${crypto.randomUUID()}`,
          pay: [{ id: f.stream.id, revision: f.stream.revision + 1, keep: true }],
          bills: [],
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    const [stream] = await database.db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.id, f.stream.id));
    expect(stream?.status).toBe("needs_review");
  });

  it("adds a missed bill from a charge, links earlier charges and refuses duplicates", async () => {
    const f = await fixture();
    const db = database.db;
    const charge = (values: Partial<typeof financeTransactions.$inferInsert>) =>
      db
        .insert(financeTransactions)
        .values({
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "City Power",
          amount: 9_500,
          direction: "expense",
          transactionDate: "2026-11-05",
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    await charge({ merchant: "CITY POWER #8812", transactionDate: "2026-10-05", amount: 9_000 });
    const tapped = await charge({});
    await charge({ transactionDate: "2026-12-05", pending: true, amount: 9_900 });
    const input = {
      idempotencyKey: `add-${crypto.randomUUID()}`,
      transactionId: tapped.id,
      cadence: "monthly" as const,
    };
    const added = await f.service.addFinanceSetupBill(input, f.context);
    expect(added).toMatchObject({
      linkedCharges: 1,
      categoryName: null,
      restored: false,
      bill: {
        name: "City Power",
        kind: "bill",
        amountCents: 9_500,
        cadence: "monthly",
        nextDate: "2027-01-05",
        status: "active",
      },
    });
    expect(added.draft.bills.map((row) => row.name)).toEqual(["Rent", "Gym", "City Power"]);
    // The October and November charges now count as bills, not flexible spending.
    expect(added.draft.plan).toMatchObject({ flexibleMonthlyCents: 30_000 });
    const [row] = await db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.id, added.bill.id));
    expect(row).toMatchObject({
      merchant: "city power",
      source: "user",
      status: "active",
      lastObservedDate: "2026-11-05",
      revision: 1,
    });

    const replay = await f.service.addFinanceSetupBill(input, f.context);
    expect(replay.bill.id).toBe(added.bill.id);
    await expect(
      f.service.addFinanceSetupBill(
        { ...input, idempotencyKey: `add-${crypto.randomUUID()}` },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "City Power is already a bill." });
    const gym = await charge({ merchant: "GYM", amount: 4_000 });
    await expect(
      f.service.addFinanceSetupBill(
        { ...input, idempotencyKey: `add-${crypto.randomUUID()}`, transactionId: gym.id },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict", message: "Gym is already a bill." });

    // Removed and added again: the same bill comes back instead of a second one.
    await db
      .update(financeRecurringObligations)
      .set({ status: "cancelled", revision: 2 })
      .where(eq(financeRecurringObligations.id, added.bill.id));
    const restored = await f.service.addFinanceSetupBill(
      { idempotencyKey: `add-${crypto.randomUUID()}`, transactionId: tapped.id, cadence: "yearly" },
      f.context,
    );
    expect(restored).toMatchObject({
      restored: true,
      bill: { id: added.bill.id, revision: 3, cadence: "yearly", nextDate: "2027-11-05" },
    });
    const audits = await db
      .select({ action: auditEvents.action, entityId: auditEvents.entityId })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, added.bill.id));
    expect(audits.map((audit) => audit.action).sort()).toEqual([
      "finance.recurring_obligation_created",
      "finance.recurring_obligation_updated",
    ]);
  });

  it("adds only settled spending from the owner's linked accounts", async () => {
    const f = await fixture();
    const other = await fixture();
    const db = database.db;
    const insert = (values: Partial<typeof financeTransactions.$inferInsert>) =>
      db
        .insert(financeTransactions)
        .values({
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "Water Co",
          amount: 3_000,
          direction: "expense",
          transactionDate: "2026-11-15",
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    const add = (transactionId: string) =>
      f.service.addFinanceSetupBill(
        { idempotencyKey: `add-${crypto.randomUUID()}`, transactionId, cadence: "monthly" },
        f.context,
      );
    const income = await insert({ direction: "income", merchant: "Refund Co" });
    await expect(add(income.id)).rejects.toMatchObject({ code: "unprocessable" });
    const manual = await insert({ accountId: f.manual.id });
    await expect(add(manual.id)).rejects.toMatchObject({ code: "not_found" });
    const cardPayment = await insert({
      merchant: "Card autopay",
      providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
    });
    await expect(add(cardPayment.id)).rejects.toMatchObject({ code: "unprocessable" });
    const pending = await insert({ pending: true });
    await expect(add(pending.id)).rejects.toMatchObject({ code: "unprocessable" });
    const theirs = await insert({ userId: other.owner.id, accountId: other.checking.id });
    await expect(add(theirs.id)).rejects.toMatchObject({ code: "not_found" });
    const bills = await db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, f.owner.id));
    expect(bills).toHaveLength(2);
  });

  it("does not let one owner answer for another owner's items", async () => {
    const f = await fixture();
    const other = await fixture();
    await expect(
      f.service.confirmFinanceSetupDraft(
        {
          idempotencyKey: `setup-${crypto.randomUUID()}`,
          pay: [{ id: other.stream.id, revision: other.stream.revision, keep: false }],
          bills: [],
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("reads an owner with nothing synced yet and refuses an unknown owner", async () => {
    const db = database.db;
    const owner = required(
      (
        await db
          .insert(users)
          .values({
            displayName: "Manual only",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "UTC",
          })
          .returning()
      )[0],
    );
    const jar = required(
      (
        await db
          .insert(financeAccounts)
          .values({
            userId: owner.id,
            provider: "manual",
            status: "manual",
            name: "Cash jar",
            institution: "Home",
            kind: "cash",
            balance: 10_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
          })
          .returning()
      )[0],
    );
    await db.insert(financeTransactions).values({
      userId: owner.id,
      accountId: jar.id,
      merchant: "Corner shop",
      amount: 2_000,
      direction: "expense",
      transactionDate: "2026-11-30",
    });
    const service = createFinanceSetupDraftService({ db, now: () => now });
    const draft = await service.getFinanceSetupDraft(owner.id);
    expect(draft).toMatchObject({
      asOf: "2026-12-06",
      history: { months: 0 },
      pay: [],
      bills: [],
      notSpending: { items: [], transferCount: 0, cardPaymentCount: 0, refundCount: 0 },
    });
    expect(draft.source).not.toBe("ready");
    await expect(readFinancePlanningDate(db, crypto.randomUUID(), now)).rejects.toMatchObject({
      code: "not_found",
      message: "Account not found.",
    });
    await expect(service.getFinanceSetupDraft(crypto.randomUUID())).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("sets card payments, refunds and ungrouped transfers apart from spending", async () => {
    const f = await fixture();
    const db = database.db;
    const card = required(
      (
        await db
          .insert(financeAccounts)
          .values({
            userId: f.owner.id,
            provider: "plaid",
            status: "connected",
            name: "Rewards card",
            institution: "Synthetic Bank",
            kind: "debt",
            providerType: "credit",
            providerSubtype: "credit card",
            balance: 0,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
            syncState: "current",
          })
          .returning()
      )[0],
    );
    // A synced account its provider gave no type, subtype or connection for still counts.
    const bare = required(
      (
        await db
          .insert(financeAccounts)
          .values({
            userId: f.owner.id,
            provider: "plaid",
            status: "connected",
            name: "Untyped",
            institution: "Synthetic Bank",
            kind: "cash",
            balance: 5_000,
            currencyCode: "USD",
            ownershipType: "individual",
            ownershipShareBps: 10_000,
            syncState: "current",
          })
          .returning()
      )[0],
    );
    const groceries = required(
      (
        await db
          .insert(financeCategories)
          .values({ userId: f.owner.id, name: "Groceries", slug: "groceries", group: "food" })
          .returning()
      )[0],
    );
    const inserted = await db
      .insert(financeTransactions)
      .values([
        {
          userId: f.owner.id,
          accountId: card.id,
          merchant: "Payment thank you",
          amount: 40_000,
          direction: "transfer",
          providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
          transactionDate: "2026-11-25",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "Store refund",
          amount: 2_500,
          direction: "income",
          transactionDate: "2026-11-26",
        },
        {
          userId: f.owner.id,
          accountId: bare.id,
          merchant: "Move to brokerage",
          amount: 7_000,
          direction: "transfer",
          transactionDate: "2026-11-27",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "Market",
          amount: 6_000,
          categoryId: groceries.id,
          direction: "expense",
          transactionDate: "2026-11-28",
        },
      ])
      .returning();
    const refund = required(inserted[1]);
    const transfer = required(inserted[2]);
    const event = required(
      (
        await db
          .insert(financeEconomicEvents)
          .values({ userId: f.owner.id, kind: "refund", stableKey: `refund:${refund.id}` })
          .returning()
      )[0],
    );
    await db.insert(financeTransactionRelationships).values({
      userId: f.owner.id,
      economicEventId: event.id,
      relationship: "refund",
      transactionIds: [refund.id],
      rationale: "Returned groceries.",
      provenance: { source: "test" },
    });
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(draft.notSpending).toMatchObject({
      cardPaymentCount: 1,
      refundCount: 1,
      transferCount: 2,
    });
    expect(draft.notSpending.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "card_payment", amountCents: 40_000 }),
        expect.objectContaining({ id: refund.id, kind: "refund", name: "Store refund" }),
        expect.objectContaining({ id: transfer.id, kind: "transfer", name: "Move to brokerage" }),
      ]),
    );
  });

  it("adds a bill by merchant identity with its category, and refuses a paused duplicate", async () => {
    const f = await fixture();
    const db = database.db;
    const merchant = required(
      (
        await db
          .insert(financeMerchants)
          .values({ userId: f.owner.id, displayName: "Stream Co", normalizedName: "stream co" })
          .returning()
      )[0],
    );
    const subscriptions = required(
      (
        await db
          .insert(financeCategories)
          .values({
            userId: f.owner.id,
            name: "Subscriptions",
            slug: "subscriptions",
            group: "bills",
          })
          .returning()
      )[0],
    );
    const inserted = await db
      .insert(financeTransactions)
      .values([
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "STREAM CO",
          amount: 1_500,
          direction: "expense",
          transactionDate: "2026-10-03",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "Stream Co",
          merchantId: merchant.id,
          categoryId: subscriptions.id,
          amount: 1_500,
          direction: "expense",
          transactionDate: "2026-11-03",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          merchant: "Paused Club",
          amount: 2_000,
          direction: "expense",
          transactionDate: "2026-11-04",
        },
      ])
      .returning();
    const added = await f.service.addFinanceSetupBill(
      {
        idempotencyKey: `add-${crypto.randomUUID()}`,
        transactionId: required(inserted[1]).id,
        cadence: "monthly",
      },
      f.context,
    );
    expect(added).toMatchObject({
      categoryName: "Subscriptions",
      linkedCharges: 1,
      restored: false,
      bill: { name: "Stream Co", amountCents: 1_500, nextDate: "2027-01-03" },
    });
    await db.insert(financeRecurringObligations).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "paused club",
      displayName: "Paused Club",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 2_000,
      amountTolerance: 300,
      nextExpectedDate: "2026-12-04",
      confidence: 10_000,
      source: "user",
      status: "paused",
    });
    await expect(
      f.service.addFinanceSetupBill(
        {
          idempotencyKey: `add-${crypto.randomUUID()}`,
          transactionId: required(inserted[2]).id,
          cadence: "monthly",
        },
        f.context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "Paused Club is already a bill, paused in Finances settings.",
    });
  });

  it("pauses declined pay, keeps irregular pay as variable income and an undated bill", async () => {
    const f = await fixture();
    const db = database.db;
    const gig = required(
      (
        await db
          .insert(financeIncomeStreams)
          .values({
            userId: f.owner.id,
            accountId: f.checking.id,
            payer: "GIG APP",
            displayName: "Gig app",
            cadence: "irregular",
            expectedAmount: 30_000,
            amountTolerance: 10_000,
            nextExpectedDate: null,
            confidence: 5_000,
            source: "inferred",
            status: "needs_review",
          })
          .returning()
      )[0],
    );
    const undated = required(
      (
        await db
          .insert(financeRecurringObligations)
          .values({
            userId: f.owner.id,
            accountId: f.checking.id,
            merchant: "Water",
            displayName: "Water",
            kind: "bill",
            cadence: "monthly",
            expectedAmount: 3_000,
            amountTolerance: 300,
            nextExpectedDate: null,
            confidence: 9_000,
            source: "inferred",
            status: "needs_review",
          })
          .returning()
      )[0],
    );
    const result = await f.service.confirmFinanceSetupDraft(
      {
        idempotencyKey: `setup-${crypto.randomUUID()}`,
        pay: [
          { id: f.stream.id, revision: f.stream.revision, keep: false, nextDate: "2026-12-12" },
          { id: gig.id, revision: gig.revision, keep: true },
        ],
        bills: [
          { id: f.rent.id, revision: f.rent.revision, keep: true, amountCents: 125_000 },
          { id: undated.id, revision: undated.revision, keep: true },
        ],
      },
      f.context,
    );
    expect(result.profileVersion).toBe(1);
    const streams = await db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.userId, f.owner.id));
    expect(streams.find((row) => row.id === f.stream.id)).toMatchObject({
      status: "paused",
      expectedAmount: 200_000,
      nextExpectedDate: "2026-12-12",
    });
    const [rent] = await db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.id, f.rent.id));
    expect(rent).toMatchObject({ status: "active", expectedAmount: 125_000 });
    const [profile] = await db
      .select()
      .from(financeProfileVersions)
      .where(eq(financeProfileVersions.userId, f.owner.id));
    expect(profile).toMatchObject({ incomeStability: "variable", expectedMonthlyTakeHome: null });
    expect(profile?.planning).toMatchObject({
      recurringIncome: null,
      obligations: expect.arrayContaining([
        expect.objectContaining({ id: undated.id, dueDay: null }),
        expect.objectContaining({ id: f.rent.id, amountCents: 125_000 }),
      ]),
    });
  });
});
