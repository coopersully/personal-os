import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeIncomeStreams,
  financeProfileVersions,
  financeRecurringObligations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceSetupDraftService } from "./setup-draft-service.js";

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
    return { owner, stream, rent, gym, vault, context, service };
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
});
