import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeEconomicEvents,
  financeGoals,
  financeIncomeStreams,
  financeMerchants,
  financeProfileVersions,
  financeProviderItems,
  financeRecurringObligations,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  confirmFinanceSetupDraftInputSchema,
  type SetupGoalReview,
  selectedBudgetPayday,
  setupBudgetResources,
  setupGoalReview,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { createProfileBudgetService } from "./profile-budget-service.js";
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
    const item = required(
      (
        await db
          .insert(financeProviderItems)
          .values({
            userId: owner.id,
            provider: "plaid",
            providerItemId: crypto.randomUUID(),
            syncState: "current",
            lastSyncedAt: now,
            encryptedCredentials: {
              ciphertext: "fixture",
              iv: "fixture",
              tag: "fixture",
              version: 1,
            },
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
          providerItemId: item.providerItemId,
          providerItemRecordId: item.id,
          providerAccountId: crypto.randomUUID(),
          lastSyncedAt: now,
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
      currencyCode: "USD",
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
        providerDirection: "expense",
        reconciliationStatus: "matched",
        transferGroupId,
      }),
      tx({
        transactionDate: "2026-11-20",
        direction: "transfer",
        merchant: "From checking",
        accountId: vault.id,
        providerDirection: "income",
        reconciliationStatus: "matched",
        transferGroupId,
      }),
      tx({ accountId: manual.id, transactionDate: "2026-11-15", amount: 99_000 }),
    ]);
    await db.insert(financeTransactionCoverage).values(
      [checking, vault].map((account) => ({
        userId: owner.id,
        accountId: account.id,
        fromDate: "2026-09-01",
        throughDate: "2026-11-30",
        timezone: "America/New_York",
        currencyCode: "USD",
        recordedAt: now,
        evidenceRef: "Complete three months",
      })),
    );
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

  it("uses the owned share of flexible charges but compares bills at the full posted amount", async () => {
    const f = await fixture();
    await database.db
      .update(financeAccounts)
      .set({ ownershipType: "joint", ownershipShareBps: 5000 })
      .where(eq(financeAccounts.id, f.checking.id));
    const partial = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(partial.history.months).toBe(0);
    await database.db.insert(financeTransactionCoverage).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      fromDate: "2026-09-01",
      throughDate: "2026-11-30",
      timezone: "America/New_York",
      currencyCode: "USD",
      recordedAt: now,
      evidenceRef: "Verified joint account",
    });
    const reviewed = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(reviewed.plan).toMatchObject({ basisMonths: 3, flexibleMonthlyCents: 15000 });
    expect(reviewed.reviewRevision).not.toBe(partial.reviewRevision);
  });

  it.each([
    ["04:59", false],
    ["05:01", true],
  ] as const)(
    "recognizes the card receipt in local calendar days at %s UTC",
    async (clock, matched) => {
      const f = await fixture();
      const db = database.db;
      await db
        .update(financeAccounts)
        .set({ kind: "debt", providerType: "credit", providerSubtype: "credit card" })
        .where(eq(financeAccounts.id, f.vault.id));
      const payment = {
        userId: f.owner.id,
        amount: 2050,
        currencyCode: "USD",
        category: "LOAN_PAYMENTS",
        providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
      };
      await db.insert(financeTransactions).values([
        {
          ...payment,
          merchant: "Funding",
          accountId: f.checking.id,
          direction: "expense",
          transactionDate: `2026-11-24T${clock}:00Z`,
        },
        {
          ...payment,
          merchant: "Receipt",
          accountId: f.vault.id,
          direction: "income",
          transactionDate: "2026-11-30T05:01:00Z",
        },
      ]);
      await db.insert(financeTransactionCoverage).values(
        [f.checking, f.vault].map((account) => ({
          userId: f.owner.id,
          accountId: account.id,
          fromDate: "2026-09-01",
          throughDate: "2026-11-30",
          timezone: "America/New_York",
          currencyCode: "USD",
          recordedAt: now,
          evidenceRef: "Reviewed after card posting",
        })),
      );
      const draft = await f.service.getFinanceSetupDraft(f.owner.id);
      expect(draft.notSpending.items.some((row) => row.name === "Funding")).toBe(matched);
      expect(draft.plan.flexibleMonthlyCents).toBe(matched ? 30000 : 30683);
    },
  );

  it("reads synced facts and withholds payday until explicit pay review", async () => {
    const f = await fixture();
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(draft.source).toBe("ready");
    expect(draft.asOf).toBe("2026-12-06");
    // Both synced accounts have certified periods. Manual rows do not count.
    expect(draft.history).toEqual({ months: 3 });
    expect(draft.verdict).toEqual({ state: "unknown", reason: "no_payday" });
    expect(draft.pay).toEqual([
      expect.objectContaining({ id: f.stream.id, steady: true, status: "needs_review" }),
    ]);
    expect(draft.bills.map((row) => row.name)).toEqual(["Rent", "Gym"]);
    expect(draft.notSpending.transferCount).toBe(1);
    expect(draft.plan).toMatchObject({
      basisMonths: 3,
      flexibleMonthlyCents: 30_000,
      billsMonthlyCents: 124_000,
      incomeMonthlyCents: null,
    });
  });

  it("previews only the unconfirmed bills checking could still owe", async () => {
    const f = await fixture();
    const db = database.db;
    await db
      .update(financeIncomeStreams)
      .set({ status: "active", setupPayReviewedAt: now, confidence: 10_000 })
      .where(eq(financeIncomeStreams.id, f.stream.id));
    const before = (await f.service.getFinanceSetupDraft(f.owner.id)).verdict;
    // Rent is unconfirmed but due from checking by payday, so the preview counts it and says so.
    expect(before).toMatchObject({
      state: "estimate",
      billReviewRequired: true,
      billsBeforePaydayCents: 120_000,
    });
    const [card] = await db
      .insert(financeAccounts)
      .values({
        ...f.checking,
        id: crypto.randomUUID(),
        name: "Card",
        kind: "debt",
        providerType: "credit",
        providerSubtype: "credit card",
        providerAccountId: crypto.randomUUID(),
        balance: 0,
      })
      .returning();
    const guess = { ...f.rent, expectedAmount: 300_000 };
    await db.insert(financeRecurringObligations).values([
      { ...guess, id: crypto.randomUUID(), merchant: "On a card", accountId: required(card).id },
      { ...guess, id: crypto.randomUUID(), merchant: "Ended", nextExpectedDate: "2026-09-08" },
    ]);
    expect((await f.service.getFinanceSetupDraft(f.owner.id)).verdict).toMatchObject({
      billsBeforePaydayCents: 120_000,
      amountCents: before.state === "estimate" ? before.amountCents : null,
    });
  });

  it.each(["payroll_switch", "job_change", "concurrent", "split_deposit"] as const)(
    "uses the owner's %s answer on the same evidence and keeps it across reads",
    async (kind) => {
      const f = await fixture();
      const db = database.db;
      const [later] = await db
        .insert(financeIncomeStreams)
        .values({
          userId: f.owner.id,
          accountId: kind === "split_deposit" ? f.vault.id : f.checking.id,
          payer: "NEW PAYROLL",
          displayName: "New payroll",
          cadence: "biweekly",
          expectedAmount: 215_000,
          amountTolerance: 500,
          confidence: 9_700,
          lastObservedDate: "2026-12-04",
          nextExpectedDate: kind === "split_deposit" ? "2026-12-11" : "2026-12-18",
          source: "inferred",
          status: "active",
        })
        .returning();
      if (!later) throw new Error("Missing second pay source fixture.");
      const previous = f.stream;
      const both = kind === "concurrent" || kind === "split_deposit";
      const input = {
        idempotencyKey: `setup-${crypto.randomUUID()}`,
        pay: [
          { id: previous.id, revision: previous.revision, keep: both },
          { id: later.id, revision: later.revision, keep: true },
        ],
        payReview: { transition: { previousId: previous.id, currentId: later.id, kind } },
        bills: [],
      };
      const { draft } = await f.service.confirmFinanceSetupDraft(input, f.context);
      expect(draft.verdict).toMatchObject({
        state: "estimate",
        untilDate: both ? "2026-12-11" : "2026-12-18",
      });
      expect(draft.pay.find((row) => row.id === later.id)?.transition?.kind).toBe(kind);
      const original = [...draft.pay, ...(draft.pastPay ?? [])].find(
        (row) => row.id === previous.id,
      );
      expect(original?.status).toBe(both ? "active" : "paused");
      expect(draft.pay.find((row) => row.id === later.id)?.jobId).toBe(
        kind === "payroll_switch" || kind === "split_deposit" ? previous.id : later.id,
      );
      const replay = await f.service.confirmFinanceSetupDraft(input, f.context);
      expect(replay.draft).toEqual(draft);
      await expect(
        f.service.confirmFinanceSetupDraft(
          {
            ...input,
            idempotencyKey: `setup-${crypto.randomUUID()}`,
          },
          f.context,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
      if (!original) throw new Error("Missing previous payroll");
      const cashflow = createFinanceService({ db, now: () => now });
      if (kind === "split_deposit") {
        // Pay review alone has not acknowledged the inferred rent due before payday.
        await expect(cashflow.getForecast(f.owner.id)).resolves.toMatchObject({
          upcomingIncome: null,
          unavailableReason: "unconfirmed_schedule",
        });
        const resources = required(setupBudgetResources(draft) ?? undefined);
        expect(resources.filter((row) => row.payday).map((row) => row.sourceId)).toEqual([
          previous.id,
        ]);
        expect(resources).toHaveLength(2);
        expect(setupBudgetResources(draft, later.id)).toBeNull();
      }
      const manage = (operation: "pause" | "resume", expectedRevision: number) =>
        cashflow.manageFinanceRecurringItem(
          {
            operation,
            itemType: "income",
            itemId: previous.id,
            expectedRevision,
            idempotencyKey: crypto.randomUUID(),
          },
          f.context,
        );
      if (both) {
        await manage("pause", original.revision);
        await manage("resume", original.revision + 1);
      } else {
        await expect(manage("resume", original.revision)).rejects.toMatchObject({
          code: "invalid_request",
        });
      }
      const refreshed = await f.service.getFinanceSetupDraft(f.owner.id);
      expect(refreshed.verdict).toEqual(draft.verdict);
      expect(refreshed.plan.incomeMonthlyCents).toEqual(draft.plan.incomeMonthlyCents);
      if (kind === "split_deposit") {
        await f.service.confirmFinanceSetupDraft(
          {
            idempotencyKey: crypto.randomUUID(),
            reviewRevision: required(refreshed.reviewRevision),
            pay: [],
            bills: refreshed.bills.map(({ id, revision }) => ({ id, revision, keep: true })),
          },
          f.context,
        );
        // The vault receives a second leg, but only checking is spendable.
        await expect(cashflow.getForecast(f.owner.id)).resolves.toMatchObject({
          upcomingIncome: 2000,
          upcomingObligations: 1200,
        });
      }
    },
  );

  it("retires every split component and recomputes later job identity after unlinking a processor", async () => {
    const f = await fixture();
    const insert = async (name: string, accountId: string) =>
      required(
        (
          await database.db
            .insert(financeIncomeStreams)
            .values({
              userId: f.owner.id,
              accountId,
              payer: name,
              displayName: name,
              cadence: "biweekly",
              expectedAmount: 50000,
              amountTolerance: 500,
              nextExpectedDate: "2026-12-11",
              confidence: 9700,
              source: "inferred",
              status: "needs_review",
            })
            .returning()
        )[0],
      );
    const a = f.stream.id;
    const b = (await insert("Second processor", f.checking.id)).id;
    const answer = async (
      active: string[],
      transition?: NonNullable<
        import("@personal-os/domain").ConfirmFinanceSetupDraftInput["payReview"]
      >["transition"],
      unlinkId?: string,
    ) => {
      const draft = await f.service.getFinanceSetupDraft(f.owner.id);
      return (
        await f.service.confirmFinanceSetupDraft(
          {
            reviewRevision: draft.reviewRevision,
            idempotencyKey: crypto.randomUUID(),
            bills: [],
            pay: [...draft.pay, ...(draft.pastPay ?? [])].map((row) => ({
              id: row.id,
              revision: row.revision,
              keep: active.includes(row.id),
            })),
            payReview: { transition, unlinkId },
          },
          f.context,
        )
      ).draft;
    };
    await answer([b], {
      previousId: a,
      currentId: b,
      kind: "payroll_switch",
      effectiveDate: "2026-11-01",
    });
    const leg = (await insert("Split B", f.vault.id)).id;
    await answer([b, leg], {
      previousId: b,
      currentId: leg,
      kind: "split_deposit",
      effectiveDate: "2026-11-02",
    });
    const c = (await insert("Third processor", f.checking.id)).id;
    const next = {
      previousId: b,
      currentId: c,
      kind: "payroll_switch" as const,
      effectiveDate: "2026-12-01",
    };
    await expect(answer([leg, c], next)).rejects.toMatchObject({ code: "invalid_request" });
    const changed = await answer([c], next);
    expect(changed.pay).toMatchObject([{ id: c, jobId: a }]);
    expect(changed.pastPay).toHaveLength(3);
    await expect(
      answer([a], { previousId: c, currentId: a, kind: "job_change" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const corrected = await answer([c], undefined, b);
    expect(corrected.pay).toMatchObject([{ id: c, jobId: b }]);
    expect(corrected.pastPay?.find((row) => row.id === leg)?.jobId).toBe(b);
    expect(corrected.pastPay?.find((row) => row.id === b)?.transition).toBeNull();
    const removed = await answer([]);
    expect(removed.plan.incomeMonthlyCents).toBeNull();
    expect(removed.verdict.state).toBe("unknown");
  });

  it("does not mistake an older bulk keep for explicit payroll confirmation", async () => {
    const f = await fixture();
    const result = await f.service.confirmFinanceSetupDraft(
      {
        idempotencyKey: `setup-${crypto.randomUUID()}`,
        pay: [{ id: f.stream.id, revision: f.stream.revision, keep: true }],
        bills: [],
      },
      f.context,
    );
    expect(result.draft.pay[0]).toMatchObject({ status: "active", reviewed: false });
    expect(result.draft.verdict).toEqual({ state: "unknown", reason: "no_payday" });
  });

  it("requires a consistent pair of calendar days and invalidates old schedule terms after a correction", async () => {
    const f = await fixture();
    await database.db
      .update(financeIncomeStreams)
      .set({ cadence: "semimonthly", payCalendarDays: [1, 15], nextExpectedDate: "2026-12-15" })
      .where(eq(financeIncomeStreams.id, f.stream.id));
    const confirm = (semimonthlyDays?: [number, number]) =>
      f.service.confirmFinanceSetupDraft(
        {
          idempotencyKey: crypto.randomUUID(),
          payReview: {},
          bills: [],
          pay: [
            {
              id: f.stream.id,
              revision: f.stream.revision,
              keep: true,
              nextDate: "2026-12-16",
              semimonthlyDays,
            },
          ],
        },
        f.context,
      );
    await expect(confirm()).rejects.toMatchObject({ code: "invalid_request" });
    const result = await confirm([1, 16]);
    expect(result.draft.pay[0]).toMatchObject({ payCalendarDays: [1, 16], nextDate: "2026-12-16" });
    const [current] = await database.db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.id, f.stream.id));
    expect(current?.scheduleCarry).toBeNull();
  });
  it("corrects pay that was read as every two weeks", async () => {
    const f = await fixture();
    expect(f.stream.cadence).toBe("biweekly");
    const result = await f.service.confirmFinanceSetupDraft(
      {
        idempotencyKey: crypto.randomUUID(),
        payReview: {},
        bills: [],
        pay: [
          {
            id: f.stream.id,
            revision: f.stream.revision,
            keep: true,
            nextDate: "2026-12-15",
            semimonthlyDays: [15, 31],
          },
        ],
      },
      f.context,
    );
    expect(result.draft.pay[0]).toMatchObject({
      cadence: "semimonthly",
      payCalendarDays: [15, 31],
      nextDate: "2026-12-15",
    });
    const [saved] = await database.db
      .select()
      .from(financeIncomeStreams)
      .where(eq(financeIncomeStreams.id, f.stream.id));
    expect(saved).toMatchObject({ cadence: "semimonthly", scheduleCarry: null });
  });
  it("rejects invalid or stale salary edits without moving the monthly calendar", async () => {
    const f = await fixture();
    const db = database.db;
    await db
      .update(financeIncomeStreams)
      .set({ cadence: "monthly" })
      .where(eq(financeIncomeStreams.id, f.stream.id));
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    const decision = {
      id: f.stream.id,
      revision: f.stream.revision,
      keep: true,
      nextDate: "2026-12-31",
    };
    const input = {
      idempotencyKey: crypto.randomUUID(),
      pay: [decision],
      bills: [],
      payReview: {},
    };
    const confirm = f.service.confirmFinanceSetupDraft;
    await expect(confirm(input, { ...f.context, actorType: "agent" })).rejects.toThrow(
      /owner must/,
    );
    await expect(
      confirm(
        {
          ...input,
          payReview: {
            transition: {
              previousId: f.stream.id,
              currentId: crypto.randomUUID(),
              kind: "job_change",
              effectiveDate: "2027-01-01",
            },
          },
        },
        f.context,
      ),
    ).rejects.toThrow(/took effect/);
    const past = { ...decision, nextDate: "2026-12-01" };
    await expect(
      confirm({ ...input, idempotencyKey: crypto.randomUUID(), pay: [past] }, f.context),
    ).rejects.toThrow(/upcoming payday/);
    await expect(
      confirm(
        {
          ...input,
          idempotencyKey: crypto.randomUUID(),
          pay: [past],
          reviewRevision: draft.reviewRevision,
        },
        f.context,
      ),
    ).rejects.toThrow(/upcoming date/);
    const { draft: result } = await confirm(
      { ...input, idempotencyKey: crypto.randomUUID(), reviewRevision: draft.reviewRevision },
      f.context,
    );
    expect(result.pay[0]).toMatchObject({
      nextDate: "2026-12-31",
      payCalendarDays: [31],
      reviewed: true,
    });
    const edited = { ...decision, revision: required(result.pay[0]).revision };
    await expect(
      confirm(
        {
          ...input,
          idempotencyKey: crypto.randomUUID(),
          pay: [{ ...edited, keep: null }],
          reviewRevision: result.reviewRevision,
        },
        f.context,
      ),
    ).rejects.toThrow(/unconfirmed pay/);
    await expect(
      confirm(
        { ...input, idempotencyKey: crypto.randomUUID(), pay: [edited], payReview: undefined },
        f.context,
      ),
    ).rejects.toThrow(/current version/);
  });
  it("only defaults a manual monthly deposit to the sole eligible funding account", async () => {
    const f = await fixture();
    const manual = {
      name: "Salary",
      amountCents: 400000,
      cadence: "monthly" as const,
      nextDate: "2026-12-31",
    };
    const confirm = (change: Partial<typeof manual & { accountId: string }>) =>
      f.service.confirmFinanceSetupDraft(
        {
          idempotencyKey: crypto.randomUUID(),
          pay: [{ id: f.stream.id, revision: f.stream.revision, keep: false }],
          bills: [],
          payReview: { manual: { ...manual, ...change } },
        },
        f.context,
      );
    await expect(confirm({ nextDate: "2026-12-01" })).rejects.toThrow(/upcoming payday/);
    await expect(confirm({ accountId: crypto.randomUUID() })).rejects.toMatchObject({
      code: "invalid_request",
    });
    const { draft } = await confirm({});
    expect(draft.pay[0]).toMatchObject({
      name: "Salary",
      payCalendarDays: [31],
      accountId: f.checking.id,
    });
    const corrected = await f.service.confirmFinanceSetupDraft(
      {
        idempotencyKey: crypto.randomUUID(),
        pay: [],
        bills: [{ id: f.rent.id, revision: f.rent.revision, keep: true, amountCents: 132000 }],
      },
      f.context,
    );
    expect(corrected.draft.bills.find((row) => row.id === f.rent.id)).toMatchObject({
      amountCents: 132000,
    });
  });

  it("adds manually confirmed pay once and does not revive an excluded bank candidate", async () => {
    const f = await fixture();
    const input = {
      idempotencyKey: `setup-${crypto.randomUUID()}`,
      pay: [{ id: f.stream.id, revision: f.stream.revision, keep: false }],
      bills: [],
      payReview: {
        manual: {
          name: "Current job",
          amountCents: 476_481,
          cadence: "biweekly" as const,
          nextDate: "2026-12-18",
        },
      },
    };
    const { draft } = await f.service.confirmFinanceSetupDraft(input, f.context);
    expect(draft.pay).toMatchObject([
      { name: "Current job", reviewed: true, amountCents: 476_481 },
    ]);
    expect(draft.pastPay).toMatchObject([{ id: f.stream.id, reviewed: true, status: "paused" }]);
    expect(draft.verdict).toMatchObject({ state: "estimate", untilDate: "2026-12-18" });
    await f.service.confirmFinanceSetupDraft(input, f.context);
    expect((await f.service.getFinanceSetupDraft(f.owner.id)).pay).toHaveLength(1);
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
      currencyCode: "USD",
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
    // A power bill is never the same twice, so few charges match what it is expected to cost.
    await db.insert(financeRecurringObligations).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "EXAMPLE POWER",
      displayName: "Power",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 8_200,
      amountTolerance: 656,
      nextExpectedDate: "2026-12-20",
      confidence: 9_000,
      source: "inferred",
      status: "needs_review",
    });
    // A yearly bill must not borrow the dates of a monthly one at the same price.
    await db.insert(financeRecurringObligations).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "EXAMPLE CLUB",
      displayName: "Club",
      kind: "bill",
      cadence: "yearly",
      expectedAmount: 2_000,
      amountTolerance: 300,
      anchorTransactionId: (
        await db
          .insert(financeTransactions)
          .values({ ...charge("2026-02-20", 2_000, fees.id), merchant: "EXAMPLE CLUB" })
          .returning({ id: financeTransactions.id })
      )[0]?.id,
      sourceCurrencyCode: "USD",
      lastObservedDate: "2026-02-20",
      nextExpectedDate: "2027-02-20",
      confidence: 10_000,
      source: "user",
      status: "active",
    });
    await db.insert(financeTransactions).values(
      ["2026-07-08", "2026-08-08", "2026-09-08", "2026-10-08", "2026-11-08"].map((date) => ({
        ...charge(date, 2_000, fees.id),
        merchant: "EXAMPLE CLUB",
      })),
    );
    await db.insert(financeTransactions).values(
      (
        [
          ["2026-07-05", 6_100],
          ["2026-08-05", 9_800],
          ["2026-09-05", 12_500],
          ["2026-10-05", 7_400],
          ["2026-11-05", 5_200],
        ] as const
      ).map(([transactionDate, amount]) => ({
        userId: f.owner.id,
        accountId: f.checking.id,
        merchant: "EXAMPLE POWER",
        amount,
        currencyCode: "USD",
        category: "Utilities",
        direction: "expense" as const,
        transactionDate,
      })),
    );
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    const evidence = (name: string) => draft.bills.find((row) => row.name === name)?.recentCharges;
    expect(evidence("Car insurance")).toEqual([{ date: "2026-03-14", amountCents: 95_500 }]);
    expect(evidence("Club")?.map((row) => row.date)).toEqual(["2026-02-20"]);
    expect(evidence("Power")?.map((row) => row.amountCents)).toEqual([5_200, 7_400, 12_500]);
    expect(draft.plan.setAsides.find((row) => row.name === "Car insurance")?.categoryId).toBe(
      insurance.id,
    );
  });

  it("does not save a partial income total for one regular and one irregular job", async () => {
    const f = await fixture();
    const [other] = await database.db
      .insert(financeIncomeStreams)
      .values({
        userId: f.owner.id,
        accountId: f.checking.id,
        payer: "FREELANCE",
        displayName: "Freelance",
        cadence: "irregular",
        expectedAmount: 35000,
        amountTolerance: 500,
        confidence: 9800,
        source: "inferred",
        status: "needs_review",
      })
      .returning();
    if (!other) throw new Error("Missing second job");
    const result = await f.service.confirmFinanceSetupDraft(
      {
        idempotencyKey: `setup-${crypto.randomUUID()}`,
        pay: [f.stream, other].map((row) => ({ id: row.id, revision: row.revision, keep: true })),
        payReview: {},
        bills: [],
      },
      f.context,
    );
    expect(result.draft.pay.filter((row) => row.reviewed)).toHaveLength(2);
    expect(result.draft.plan.incomeMonthlyCents).toBeNull();
    const [profile] = await database.db
      .select()
      .from(financeProfileVersions)
      .where(eq(financeProfileVersions.userId, f.owner.id));
    expect(profile).toMatchObject({
      incomeStability: "variable",
      expectedMonthlyTakeHome: null,
      planning: { recurringIncome: null },
    });
  });

  it("applies answers, fixes and the derived profile facts in one idempotent commit", async () => {
    const f = await fixture();
    const input = {
      idempotencyKey: `setup-${crypto.randomUUID()}`,
      pay: [{ id: f.stream.id, revision: f.stream.revision, keep: true, amountCents: 210_000 }],
      payReview: {},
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
    // Nothing changed, so a budget waiting on this version can still be approved.
    expect((await confirm()).profileVersion).toBe(1);
    const versions = await database.db
      .select({
        version: financeProfileVersions.version,
        reserves: financeProfileVersions.liquidReserves,
      })
      .from(financeProfileVersions)
      .where(eq(financeProfileVersions.userId, f.owner.id));
    expect(versions.sort((a, b) => a.version - b.version)).toEqual([
      { version: 1, reserves: 600_000 },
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

  it("advances a bill from a timestamped anchor with the same local day as the ledger filter", async () => {
    const f = await fixture();
    const db = database.db;
    const { id: userId } = f.owner;
    const service = createFinanceService({ db, now: () => new Date("2027-01-07T04:59:30Z") });
    const post = async (transactionDate: string) =>
      required(
        (
          await db
            .insert(financeTransactions)
            .values({
              userId,
              accountId: f.checking.id,
              merchant: "Broadband",
              currencyCode: "USD",
              amount: 7000,
              direction: "expense",
              transactionDate,
            })
            .returning()
        )[0],
      );
    const anchor = await post("2026-12-07T04:59:00Z");
    const { bill } = await f.service.addFinanceSetupBill(
      { transactionId: anchor.id, cadence: "monthly", idempotencyKey: crypto.randomUUID() },
      f.context,
    );
    expect(bill.nextDate).toBe("2027-01-06");
    const ledger = (day: string) =>
      service.listTransactions(userId, {
        search: "Broadband",
        from: day,
        to: day,
        limit: 10,
        review: "all",
      });
    expect((await ledger("2026-12-06")).items).toMatchObject([
      { id: anchor.id, date: "2026-12-06" },
    ]);
    expect((await service.getFinanceTransaction(userId, anchor.id)).data.date).toBe("2026-12-06");
    expect((await ledger("2026-12-07")).items).toHaveLength(0);
    await post("2027-01-06");
    const refresh = async () => {
      await service.refreshCashflowInsights(userId);
      return required(
        (
          await db
            .select()
            .from(financeRecurringObligations)
            .where(eq(financeRecurringObligations.id, bill.id))
        )[0],
      );
    };
    const advanced = await refresh();
    expect(advanced).toMatchObject({
      lastObservedDate: "2027-01-06",
      nextExpectedDate: "2027-02-06",
    });
    expect((await refresh()).revision).toBe(advanced.revision);
    const [record] = await db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, anchor.id));
    expect(record?.transactionDate).toBe(anchor.transactionDate);
  });
  it("anchors the final local day, shows the category, and distinguishes a paused bill from a duplicate", async () => {
    const f = await fixture();
    const db = database.db;
    const [category] = await db
      .insert(financeCategories)
      .values({ userId: f.owner.id, name: "Cloud", slug: "cloud", group: "bills" })
      .returning();
    const [charge] = await db
      .insert(financeTransactions)
      .values({
        userId: f.owner.id,
        accountId: f.checking.id,
        merchant: "Cloud",
        currencyCode: "USD",
        categoryId: required(category).id,
        category: "Cloud",
        amount: 1250,
        direction: "expense",
        transactionDate: "2026-12-07T04:59:00Z",
      })
      .returning();
    const add = () =>
      f.service.addFinanceSetupBill(
        {
          transactionId: required(charge).id,
          cadence: "yearly",
          idempotencyKey: crypto.randomUUID(),
        },
        f.context,
      );
    const added = await add();
    expect(added).toMatchObject({ categoryName: "Cloud", bill: { nextDate: "2027-12-06" } });
    await db
      .update(financeRecurringObligations)
      .set({ status: "paused" })
      .where(eq(financeRecurringObligations.id, added.bill.id));
    await expect(add()).rejects.toThrow(/paused/i);
  });
  it.each([
    "identified",
    "lost",
    "stale cancelled terms",
    "ambiguous",
    "paused",
    "distinct amount",
    "distinct date",
  ])("preserves retained setup bill identities for %s charges", async (scenario) => {
    const f = await fixture();
    const db = database.db;
    const merchant = required(
      (
        await db
          .insert(financeMerchants)
          .values({ userId: f.owner.id, displayName: "Gym Club", normalizedName: "gym club" })
          .returning()
      )[0],
    );
    const base = {
      userId: f.owner.id,
      accountId: f.checking.id,
      merchantId: merchant.id,
      displayName: "Gym Club",
      kind: "subscription" as const,
      cadence: "monthly" as const,
      expectedAmount: 5000,
      amountTolerance: 400,
      lastObservedDate: "2026-10-20",
      nextExpectedDate: "2026-11-20",
      confidence: 9000,
      source: "inferred" as const,
      sourceCurrencyCode: "USD",
    };
    const canonical = required(
      (
        await db
          .insert(financeRecurringObligations)
          .values({
            ...base,
            merchant: "gym club",
            status: "cancelled",
            ...(scenario === "stale cancelled terms"
              ? { expectedAmount: 3000, cadence: "yearly", lastObservedDate: "2025-01-05" }
              : {}),
          })
          .returning()
      )[0],
    );
    const alias = required(
      (
        await db
          .insert(financeRecurringObligations)
          .values({
            ...base,
            merchant: "gym club membership",
            status: scenario === "paused" ? "paused" : "active",
          })
          .returning()
      )[0],
    );
    if (scenario === "ambiguous")
      await db
        .insert(financeRecurringObligations)
        .values({ ...base, merchant: "gym club alternate", status: "active" });
    const charge = required(
      (
        await db
          .insert(financeTransactions)
          .values({
            userId: f.owner.id,
            accountId: f.checking.id,
            merchant: "Gym Club",
            merchantId: scenario === "identified" ? merchant.id : null,
            amount: scenario === "distinct amount" ? 9000 : 5000,
            currencyCode: "USD",
            direction: "expense",
            pending: false,
            transactionDate: scenario === "distinct date" ? "2026-11-05" : "2026-11-20",
          })
          .returning()
      )[0],
    );
    const add = () =>
      f.service.addFinanceSetupBill(
        { idempotencyKey: crypto.randomUUID(), transactionId: charge.id, cadence: "monthly" },
        f.context,
      );
    if (scenario.startsWith("distinct")) {
      const result = await add();
      expect(result.bill.id).not.toBe(alias.id);
      expect(result.bill.id).not.toBe(canonical.id);
    } else {
      await expect(add()).rejects.toMatchObject({ code: "conflict" });
      const [unchanged] = await db
        .select()
        .from(financeRecurringObligations)
        .where(eq(financeRecurringObligations.id, canonical.id));
      expect(unchanged).toMatchObject({
        status: "cancelled",
        revision: canonical.revision,
        anchorTransactionId: null,
      });
    }
    const [retained] = await db
      .select()
      .from(financeRecurringObligations)
      .where(eq(financeRecurringObligations.id, alias.id));
    expect(retained).toMatchObject({
      status: alias.status,
      revision: alias.revision,
      merchant: "gym club membership",
      source: "inferred",
      anchorTransactionId: null,
    });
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
          currencyCode: "USD",
          merchant: "City Power",
          amount: 9_500,
          direction: "expense",
          transactionDate: "2026-11-05",
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    await charge({ merchant: "CITY POWER #8812", transactionDate: "2026-10-05", amount: 9_000 });
    // A bank timestamp near midnight is still November 5 on the owner's calendar.
    const tapped = await charge({ transactionDate: "2026-11-06T04:57:00Z" });
    await charge({ transactionDate: "2026-12-05", pending: true, amount: 9_900 });
    // Late postings revoke the prior comparison. Verify the revised statement.
    expect((await f.service.getFinanceSetupDraft(f.owner.id)).plan.basisMonths).toBe(0);
    await db.insert(financeTransactionCoverage).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      fromDate: "2026-09-01",
      throughDate: "2026-11-30",
      timezone: "America/New_York",
      currencyCode: "USD",
      recordedAt: now,
      evidenceRef: "Reconciled after new bills",
    });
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

  it("keeps the selected charge and separates series by account, cadence and amount", async () => {
    const f = await fixture();
    const charge = async (
      accountId: string,
      amount: number,
      transactionDate: string,
      currencyCode = "USD",
    ) =>
      required(
        (
          await database.db
            .insert(financeTransactions)
            .values({
              accountId,
              userId: f.owner.id,
              amount,
              transactionDate,
              currencyCode,
              direction: "expense",
              merchant: "Studio",
            })
            .returning()
        )[0],
      );
    const small = await charge(f.checking.id, 1200, "2026-11-01");
    const renewal = await charge(f.checking.id, 10000, "2026-11-19");
    const sibling = await charge(f.vault.id, 1300, "2026-12-01");
    const foreign = await charge(f.checking.id, 1250, "2026-12-01", "EUR");
    const add = (transactionId: string, cadence: "monthly" | "yearly" = "monthly") =>
      f.service.addFinanceSetupBill(
        { transactionId, cadence, idempotencyKey: crypto.randomUUID() },
        f.context,
      );
    await expect(add(foreign.id)).rejects.toMatchObject({ code: "unprocessable" });
    await expect(add(small.id)).resolves.toMatchObject({
      linkedCharges: 0,
      bill: { amountCents: 1200, nextDate: "2027-01-01" },
    });
    await expect(add(renewal.id, "yearly")).resolves.toMatchObject({
      linkedCharges: 0,
      bill: { amountCents: 10000 },
    });
    await expect(add(sibling.id)).resolves.toMatchObject({
      linkedCharges: 0,
      bill: { amountCents: 1300 },
    });
    await expect(add(small.id, "yearly")).rejects.toMatchObject({ code: "conflict" });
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
          currencyCode: "USD",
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
    await insert({ transactionDate: "2026-11-02" });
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

  it.each(["irregular", "biweekly"] as const)(
    "preserves an undecided %s deposit and withholds incomplete recurring totals",
    async (cadence) => {
      const f = await fixture();
      const [another] = await database.db
        .insert(financeIncomeStreams)
        .values({
          ...f.stream,
          id: crypto.randomUUID(),
          payer: "CHECK",
          displayName: "Other deposit",
          cadence,
          confidence: 4000,
        })
        .returning();
      const deferred = required(another);
      const first = await f.service.getFinanceSetupDraft(f.owner.id);
      const { draft } = await f.service.confirmFinanceSetupDraft(
        {
          reviewRevision: first.reviewRevision,
          idempotencyKey: crypto.randomUUID(),
          pay: [
            { id: f.stream.id, revision: 1, keep: true },
            { id: deferred.id, revision: 1, keep: null },
          ],
          payReview: {},
          bills: [],
        },
        f.context,
      );
      expect(draft.pay.find((item) => item.id === deferred.id)).toMatchObject({
        reviewed: false,
        revision: 1,
      });
      expect(draft.plan.incomeMonthlyCents).toBe(cadence === "irregular" ? 433333 : null);
      expect(
        await database.db.query.financeIncomeStreams.findFirst({
          where: eq(financeIncomeStreams.id, deferred.id),
        }),
      ).toEqual(deferred);
    },
  );

  it("binds setup goal progress to the reviewed version and rechecks before approval", async () => {
    const f = await fixture();
    const db = database.db;
    const budget = createProfileBudgetService({ db, now: () => now });
    const first = await f.service.getFinanceSetupDraft(f.owner.id);
    const { draft } = await f.service.confirmFinanceSetupDraft(
      {
        reviewRevision: first.reviewRevision,
        idempotencyKey: crypto.randomUUID(),
        pay: [{ id: f.stream.id, revision: 1, keep: true }],
        payReview: {},
        bills: [],
      },
      f.context,
    );
    const resources = required(setupBudgetResources(draft) ?? undefined);
    const [goal] = await db
      .insert(financeGoals)
      .values({ userId: f.owner.id, name: "Trip", targetAmount: 50000, deadline: "2027-06-01" })
      .returning();
    const goalId = required(goal).id;
    const read = async () => (await budget.listFinanceGoals(f.owner.id)).data;
    const create = (setupGoals: SetupGoalReview, fund = true) =>
      budget.createFinanceBudget(
        {
          idempotencyKey: crypto.randomUUID(),
          effectiveFrom: "2026-12",
          assumptions: [],
          rationale: "Current pay",
          name: "Budget",
          resources: resources.map((row) => ({ ...row, setupGoals })),
          allocations: [
            ...(fund ? [{ key: "Trip", kind: "goal" as const, goalId, amount: 50 }] : []),
            { key: "Buffer", kind: "buffer" as const, amount: fund ? 4283.33 : 4333.33 },
          ],
        },
        f.context,
      );
    const before = await read();
    expect(before[0]?.progress).toEqual({ state: "unknown", reason: "missing_evidence" });
    const unverified = setupGoalReview(before, draft.asOf);
    expect(unverified.mode).toBe("without_unverified");
    await expect(create(unverified)).rejects.toMatchObject({ code: "conflict" });
    await expect(create({ mode: "without_goals" })).rejects.toMatchObject({ code: "conflict" });
    expect(
      (await create({ mode: "without_goals" }, false)).data.resources[0]?.setupGoals?.mode,
    ).toBe("without_goals");
    const confirm = (expectedVersion: number, currencyCode: string) =>
      budget.manageFinanceGoal(
        {
          operation: "confirm_progress",
          idempotencyKey: crypto.randomUUID(),
          goalId,
          expectedVersion,
          progressAmountCents: 0,
          currencyCode,
          asOf: draft.asOf,
        },
        f.context,
      );
    await confirm(1, "USD");
    const current = await read();
    expect(current[0]?.progress).toMatchObject({
      state: "applicable",
      amountCents: 0,
      currencyCode: "USD",
    });
    const verified = setupGoalReview(current, draft.asOf);
    expect(verified.mode).toBe("reviewed");
    const { data } = await create(verified);
    await confirm(2, "EUR");
    await expect(create(verified)).rejects.toMatchObject({ code: "conflict" });
    const changed = setupGoalReview(await read(), draft.asOf);
    expect(changed).toMatchObject({
      mode: "without_unverified",
      goals: [{ progress: { state: "unknown", reason: "currency_mismatch" } }],
    });
    await expect(
      budget.approveFinanceBudget(
        {
          budgetVersionId: data.id,
          expectedVersion: data.version,
          expectedProfileVersionId: data.profileVersionId ?? null,
          approvalSource: "user_instruction",
          idempotencyKey: crypto.randomUUID(),
        },
        f.context,
      ),
    ).rejects.toThrow("Goal progress changed");
  });

  it("recovers the original proposal by owner before reconfirmation, then reads live approval and retirement", async () => {
    const f = await fixture();
    const other = await fixture();
    const budget = createProfileBudgetService({ db: database.db, now: () => now });
    const readDraft = () => f.service.getFinanceSetupDraft(f.owner.id);
    const { draft: paid } = await f.service.confirmFinanceSetupDraft(
      {
        reviewRevision: (await readDraft()).reviewRevision,
        idempotencyKey: crypto.randomUUID(),
        pay: [{ id: f.stream.id, revision: f.stream.revision, keep: true }],
        payReview: {},
        bills: [],
      },
      f.context,
    );
    const { draft } = await f.service.confirmFinanceSetupDraft(
      {
        reviewRevision: paid.reviewRevision,
        idempotencyKey: crypto.randomUUID(),
        pay: [],
        bills: paid.bills.map(({ id, revision }) => ({ id, revision, keep: true })),
      },
      f.context,
    );
    expect(draft.reviewRevision).not.toBe(paid.reviewRevision);
    expect(draft.bills[0]?.revision).toBe(f.rent.revision + 1);
    const resources = required(setupBudgetResources(draft) ?? undefined);
    const intent = { create: crypto.randomUUID(), approve: crypto.randomUUID() };
    const recover = () => budget.recoverFinanceSetupBudget(intent, f.context);
    expect(await recover()).toEqual({ state: "missing" });
    const create = (idempotencyKey: string) =>
      budget.createFinanceBudget(
        {
          name: "Monthly plan",
          effectiveFrom: "2026-12",
          assumptions: [],
          rationale: "Reviewed bills",
          resources,
          allocations: [{ key: "Buffer", kind: "buffer", amount: 4333.33 }],
          idempotencyKey,
        },
        f.context,
      );
    const { data } = await create(intent.create);
    expect(await budget.recoverFinanceSetupBudget(intent, other.context)).toEqual({
      state: "missing",
    });
    await expect(
      budget.recoverFinanceSetupBudget(intent, { ...f.context, actorType: "agent" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(
      await budget.recoverFinanceSetupBudget(
        { agentVersionId: data.id, approve: intent.approve },
        f.context,
      ),
    ).toEqual({ state: "missing" });
    expect(await recover()).toEqual({ state: "proposal", budget: data });
    expect((await readDraft()).reviewRevision).toBe(draft.reviewRevision);
    const approve = (proposal: typeof data, idempotencyKey: string) =>
      budget.approveFinanceBudget(
        {
          budgetVersionId: proposal.id,
          expectedVersion: proposal.version,
          expectedProfileVersionId: proposal.profileVersionId ?? null,
          approvalSource: "user_instruction",
          idempotencyKey,
        },
        f.context,
      );
    await approve(data, intent.approve);
    expect(await recover()).toEqual({ state: "active", month: "2026-12" });
    const replacement = await create(crypto.randomUUID());
    await approve(replacement.data, crypto.randomUUID());
    expect(await recover()).toEqual({ state: "changed", versionId: data.id });
  });

  it("keeps the exact source for payday room and rechecks pay before budget approval", async () => {
    const f = await fixture();
    const db = database.db;
    const first = await f.service.getFinanceSetupDraft(f.owner.id);
    const { draft } = await f.service.confirmFinanceSetupDraft(
      {
        reviewRevision: first.reviewRevision,
        idempotencyKey: crypto.randomUUID(),
        pay: [{ id: f.stream.id, revision: 1, keep: true }],
        payReview: {},
        bills: [],
      },
      f.context,
    );
    const resources = setupBudgetResources(draft);
    if (!resources) throw Error("Expected pay resources");
    expect(selectedBudgetPayday(resources)).toBe(f.stream.id);
    const budget = createProfileBudgetService({ db, now: () => now });
    const input = {
      name: "Monthly plan",
      effectiveFrom: "2026-12",
      assumptions: [],
      rationale: "Current pay",
      resources,
      allocations: [{ key: "Buffer", kind: "buffer" as const, amount: 4333.33 }],
      idempotencyKey: crypto.randomUUID(),
    };
    const { data } = await budget.createFinanceBudget(input, f.context);
    expect(data.resources).toEqual(resources);
    const intent = { create: input.idempotencyKey, approve: crypto.randomUUID() };
    await db
      .update(financeIncomeStreams)
      .set({ revision: 3, expectedAmount: 190000 })
      .where(eq(financeIncomeStreams.id, f.stream.id));
    expect(await budget.recoverFinanceSetupBudget(intent, f.context)).toEqual({
      state: "changed",
      versionId: data.id,
    });
    await expect(
      budget.approveFinanceBudget(
        {
          budgetVersionId: data.id,
          expectedVersion: data.version,
          expectedProfileVersionId: data.profileVersionId ?? null,
          approvalSource: "user_instruction",
          idempotencyKey: crypto.randomUUID(),
        },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      budget.createFinanceBudget({ ...input, idempotencyKey: crypto.randomUUID() }, f.context),
    ).rejects.toMatchObject({ code: "conflict" });
  });
  it("binds all 51 deposits and 201 bills to one displayed revision and rejects a partial or stale review", async () => {
    const f = await fixture();
    const db = database.db;
    const read = () => f.service.getFinanceSetupDraft(f.owner.id);
    const first = await read();
    await db.insert(financeIncomeStreams).values(
      Array.from({ length: 50 }, (_, i) => ({
        userId: f.owner.id,
        accountId: f.checking.id,
        payer: `deposit-${i}`,
        displayName: `Deposit ${i}`,
        cadence: "monthly" as const,
        expectedAmount: 10000,
        amountTolerance: 0,
        confidence: 9500,
        source: "inferred" as const,
        status: "needs_review" as const,
        nextExpectedDate: "2026-12-28",
      })),
    );
    await db.insert(financeRecurringObligations).values(
      Array.from({ length: 199 }, (_, i) => ({
        userId: f.owner.id,
        accountId: f.checking.id,
        merchant: `bill-${i}`,
        displayName: `Bill ${i}`,
        kind: "bill" as const,
        cadence: "monthly" as const,
        expectedAmount: 100,
        amountTolerance: 0,
        confidence: 9500,
        source: "inferred" as const,
        status: "needs_review" as const,
        nextExpectedDate: "2026-12-28",
      })),
    );
    const current = await read();
    const decisions = (rows: { id: string; revision: number }[]) =>
      rows.map(({ id, revision }) => ({ id, revision, keep: true }));
    const confirm = (draft: typeof current, pay: boolean, omitLast = false) =>
      f.service.confirmFinanceSetupDraft(
        confirmFinanceSetupDraftInputSchema.parse({
          idempotencyKey: crypto.randomUUID(),
          reviewRevision: draft.reviewRevision,
          pay: pay ? decisions(draft.pay).slice(0, omitLast ? -1 : undefined) : [],
          ...(pay ? { payReview: {} } : {}),
          bills: pay ? [] : decisions(draft.bills).slice(0, omitLast ? -1 : undefined),
        }),
        f.context,
      );
    await expect(confirm(first, true)).rejects.toMatchObject({ code: "conflict" });
    await expect(confirm(current, true, true)).rejects.toMatchObject({ code: "conflict" });
    const saved = await confirm(current, true);
    expect(saved.draft.pay.filter((row) => row.reviewed)).toHaveLength(51);
    await expect(confirm(saved.draft, false, true)).rejects.toMatchObject({ code: "conflict" });
    const reviewed = await confirm(saved.draft, false);
    expect(reviewed.draft.bills.filter((row) => row.status === "active")).toHaveLength(201);
  }, 30000);
  it("withholds both pay and spending estimates on stale funds and refuses a mixed-currency plan", async () => {
    const f = await fixture();
    const db = database.db;
    const read = () => f.service.getFinanceSetupDraft(f.owner.id);
    const first = await read();
    const confirmed = await f.service.confirmFinanceSetupDraft(
      {
        reviewRevision: first.reviewRevision,
        idempotencyKey: crypto.randomUUID(),
        pay: [{ id: f.stream.id, revision: 1, keep: true }],
        payReview: {},
        bills: [],
      },
      f.context,
    );
    expect(confirmed.draft.verdict.state).toBe("estimate");
    await db
      .update(financeAccounts)
      .set({ lastSyncedAt: new Date(now.getTime() - 86400001) })
      .where(eq(financeAccounts.id, f.checking.id));
    expect(await read()).toMatchObject({
      source: "syncing",
      unavailableReason: "stale_source",
      verdict: { state: "unknown" },
      plan: { incomeMonthlyCents: null, billsMonthlyCents: null, flexibleMonthlyCents: null },
    });
    await db
      .update(financeAccounts)
      .set({ lastSyncedAt: now })
      .where(eq(financeAccounts.id, f.checking.id));
    await db.insert(financeTransactions).values({
      userId: f.owner.id,
      accountId: f.checking.id,
      merchant: "Foreign purchase",
      amount: 1000,
      currencyCode: "EUR",
      transactionDate: "2026-11-11",
      direction: "expense",
    });
    expect(await read()).toMatchObject({
      unavailableReason: "mixed_currency",
      plan: { incomeMonthlyCents: null, categories: [] },
    });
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

  it("sets card payments, refunds and matched transfers apart from spending, but not an unmatched transfer", async () => {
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
          currencyCode: "USD",
          merchant: "Payment thank you",
          amount: 40_000,
          direction: "transfer",
          providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT",
          transactionDate: "2026-11-25",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          currencyCode: "USD",
          merchant: "Store refund",
          amount: 2_500,
          direction: "income",
          transactionDate: "2026-11-26",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          currencyCode: "USD",
          merchant: "Move to brokerage",
          amount: 7_000,
          direction: "transfer",
          transactionDate: "2026-11-27",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          currencyCode: "USD",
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
      provenance: {
        actorId: null,
        actorType: "user",
        confidence: null,
        evidence: {},
        maintenanceRunId: null,
        observedAt: "2026-11-26T12:00:00.000Z",
        requestId: null,
        sourceId: null,
      },
    });
    const draft = await f.service.getFinanceSetupDraft(f.owner.id);
    expect(draft.notSpending).toMatchObject({
      cardPaymentCount: 1,
      refundCount: 1,
      // Only the fixture's matched pair counts; a lone transfer has no proven other side.
      transferCount: 1,
    });
    expect(draft.notSpending.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "card_payment", amountCents: 40_000 }),
        expect.objectContaining({ id: refund.id, kind: "refund", name: "Store refund" }),
      ]),
    );
    expect(draft.notSpending.items.map((item) => item.id)).not.toContain(transfer.id);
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
          currencyCode: "USD",
          merchant: "STREAM CO",
          amount: 1_500,
          direction: "expense",
          transactionDate: "2026-10-03",
        },
        {
          userId: f.owner.id,
          accountId: f.checking.id,
          currencyCode: "USD",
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
          currencyCode: "USD",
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
        // Pay was reviewed, so the profile records how steady it is.
        payReview: {},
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
