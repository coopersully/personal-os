import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeReviewCases,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import type { Principal } from "../types.js";
import { reconcileCardPurposeReviews } from "./card-purpose-review.js";
import { createInboxService } from "./inbox-service.js";

const now = new Date("2026-12-06T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing card purpose fixture");
  return value;
}

describe.sequential("Card purpose questions", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-card-purpose" })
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
            displayName: "Card owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
          })
          .returning()
      )[0],
    );
    const category = (name: string, group: string) =>
      db
        .insert(financeCategories)
        .values({ userId: owner.id, name, slug: name.toLowerCase(), group })
        .returning()
        .then((rows) => required(rows[0]));
    const travel = await category("Travel", "Spending");
    const dining = await category("Dining", "Spending");
    const transfers = await category("Transfers", "Financial");
    const card = required(
      (
        await db
          .insert(financeAccounts)
          .values({
            userId: owner.id,
            provider: "plaid",
            status: "connected",
            name: "Travel card",
            institution: "Synthetic Bank",
            kind: "debt",
            kindSource: "provider",
            providerType: "credit",
            providerSubtype: "credit card",
            providerAccountId: crypto.randomUUID(),
            balance: 50_000,
            currencyCode: "USD",
          })
          .returning()
      )[0],
    );
    const charge = (values: Partial<typeof financeTransactions.$inferInsert>) =>
      db
        .insert(financeTransactions)
        .values({
          userId: owner.id,
          accountId: card.id,
          amount: 4_200,
          direction: "expense",
          merchant: "Corner Bistro",
          transactionDate: "2026-12-01",
          category: dining.name,
          categoryId: dining.id,
          categorySource: "provider",
          needsReview: false,
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    const context = {
      actorId: owner.id,
      actorType: "user" as const,
      bypassEnabled: false,
      canMutate: true,
      canSelfApprove: false,
      requestId: "card-purpose",
      userId: owner.id,
    };
    const principal: Principal = {
      actorId: owner.id,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
      userId: owner.id,
    };
    const service = createFinanceService({ db, now: () => now });
    const inbox = createInboxService({ db, now: () => now });
    const update = (change: Record<string, unknown>) =>
      service.updateFinanceAccount(
        card.id,
        { idempotencyKey: crypto.randomUUID(), ...change },
        context,
      );
    const cases = () =>
      db
        .select()
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, owner.id),
            eq(financeReviewCases.reason, "card_purpose_mismatch"),
          ),
        );
    const sweep = () => reconcileCardPurposeReviews(db, { userId: owner.id, now });
    return {
      card,
      cases,
      charge,
      context,
      dining,
      inbox,
      owner,
      principal,
      service,
      sweep,
      transfers,
      travel,
      update,
    };
  }

  it("asks once about a charge that doesn't fit, and never re-sorts it", async () => {
    const { cases, charge, dining, owner, service, sweep, transfers, travel, update } =
      await fixture();
    const dinner = await charge({});
    // None of these is asked about.
    await charge({ merchant: "Airline", category: travel.name, categoryId: travel.id });
    await charge({ merchant: "Pending bistro", pending: true });
    await charge({ merchant: "Card payment", category: transfers.name, categoryId: transfers.id });
    await charge({ merchant: "Moved money", transferGroupId: crypto.randomUUID() });
    await charge({ merchant: "Transfer candidate", reconciliationStatus: "candidate" });
    await charge({ merchant: "Refund", direction: "income" });
    await charge({ merchant: "Old dinner", transactionDate: "2026-06-01" });
    await charge({ merchant: "Unsorted", category: null, categoryId: null });

    await update({ purposeCategoryId: travel.id });
    const opened = await cases();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      transactionId: dinner.id,
      status: "open",
      reasonCode: "card_purpose_mismatch",
      stableKey: `card-purpose:${dinner.id}`,
      suggestedCategoryId: null,
      rationale: "Charged to Travel card, which is for Travel, but sorted as Dining.",
      evidence: { purposeCategoryId: travel.id, categoryId: dining.id },
    });

    const [after] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, dinner.id));
    expect(after).toMatchObject({
      categoryId: dining.id,
      category: dining.name,
      needsReview: false,
    });
    expect(after?.updatedAt.toISOString()).toBe(dinner.updatedAt.toISOString());

    // Running again adds nothing.
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 0 });
    expect(await cases()).toHaveLength(1);

    // It is in the review queue with the plain-words rationale.
    const queue = await service.listReviewQueue(owner.id);
    expect(queue).toEqual([
      expect.objectContaining({
        reason: "card_purpose_mismatch",
        rationale: "Charged to Travel card, which is for Travel, but sorted as Dining.",
        suggestedCategory: null,
      }),
    ]);
  });

  it("keeps the category when the person says so and doesn't ask again", async () => {
    const { cases, charge, dining, owner, principal, service, sweep, travel, update } =
      await fixture();
    const dinner = await charge({});
    await update({ purposeCategoryId: travel.id });
    const [review] = await service.listReviewQueue(owner.id);
    await service.resolveReview(
      required(review).id,
      {
        action: "approve",
        expectedTransactionUpdatedAt: dinner.updatedAt.toISOString(),
        learnMerchant: "never",
        rationale: null,
      },
      { principal, requestId: "card-purpose-keep" },
    );
    const [saved] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, dinner.id));
    expect(saved?.categoryId).toBe(dining.id);
    expect((await cases())[0]?.status).toBe("resolved");
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 0 });
    expect(await cases()).toHaveLength(1);
  });

  it("closes the question when the person dismisses it through the inbox answer", async () => {
    const { cases, charge, context, inbox, sweep, travel, update } = await fixture();
    await charge({});
    await update({ purposeCategoryId: travel.id });
    const [review] = await cases();
    await inbox.answerFinanceReview(
      required(review).id,
      {
        answer: "That was a work dinner on purpose.",
        idempotencyKey: crypto.randomUUID(),
        resolution: { type: "dismiss", rationale: "On purpose." },
      },
      context,
    );
    expect((await cases())[0]).toMatchObject({ status: "resolved", resolvedByActorType: "user" });
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 0 });
    expect(await cases()).toHaveLength(1);
  });

  it("withdraws open questions when the purpose is cleared and asks again when it returns", async () => {
    const { cases, charge, travel, update } = await fixture();
    await charge({});
    await update({ purposeCategoryId: travel.id });
    await update({ purposeCategoryId: null });
    const [withdrawn] = await cases();
    expect(withdrawn).toMatchObject({
      status: "resolved",
      resolvedByActorType: "system",
      resolution: { type: "dismiss", withdrawn: true, cause: "card_purpose_cleared" },
    });
    expect(withdrawn?.resolvedAt).not.toBeNull();

    // nohmi's own withdrawal doesn't count as an answer.
    await update({ purposeCategoryId: travel.id });
    const all = await cases();
    expect(all).toHaveLength(2);
    expect(all.filter((row) => row.status === "open")).toHaveLength(1);
  });

  it("withdraws when the card stops being a card or the charge comes to fit", async () => {
    const { card, cases, charge, dining, sweep, travel, update } = await fixture();
    const dinner = await charge({});
    await update({ purposeCategoryId: travel.id });
    await update({ role: "checking" });
    expect((await cases())[0]?.resolution).toMatchObject({ cause: "no_longer_a_card" });

    await update({ role: "credit_card" });
    expect((await cases()).filter((row) => row.status === "open")).toHaveLength(1);
    await database.db
      .update(financeTransactions)
      .set({ category: travel.name, categoryId: travel.id })
      .where(eq(financeTransactions.id, dinner.id));
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 1 });
    const latest = (await cases()).find(
      (row) => row.resolution?.cause === "category_matches_purpose",
    );
    expect(latest?.status).toBe("resolved");

    // The purpose changing to what the charge already is asks nothing.
    await database.db
      .update(financeTransactions)
      .set({ category: dining.name, categoryId: dining.id })
      .where(eq(financeTransactions.id, dinner.id));
    await database.db
      .update(financeAccounts)
      .set({ purposeCategoryId: dining.id })
      .where(eq(financeAccounts.id, card.id));
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 0 });
  });

  it("leaves a charge with its own open question alone", async () => {
    const { cases, charge, owner, travel, update } = await fixture();
    const dinner = await charge({});
    await database.db.insert(financeReviewCases).values({
      reason: "low_confidence",
      status: "open",
      transactionId: dinner.id,
      userId: owner.id,
    });
    await update({ purposeCategoryId: travel.id });
    expect(await cases()).toHaveLength(0);
  });

  it("withdraws when the purpose or the charge changes, and skips empty or unknown scopes", async () => {
    const { card, cases, charge, owner, sweep, travel, update } = await fixture();
    const db = database.db;
    const category = (name: string) =>
      db
        .insert(financeCategories)
        .values({ userId: owner.id, name, slug: name.toLowerCase(), group: "Spending" })
        .returning()
        .then((rows) => required(rows[0]));
    const groceries = await category("Groceries");
    const shopping = await category("Shopping");
    const dinner = await charge({});
    await update({ purposeCategoryId: travel.id });
    const causes = async () =>
      (await cases())
        .filter((row) => row.status === "resolved")
        .map((row) => row.resolution?.cause)
        .toSorted();

    await db
      .update(financeAccounts)
      .set({ purposeCategoryId: groceries.id })
      .where(eq(financeAccounts.id, card.id));
    await expect(sweep()).resolves.toEqual({ opened: 1, withdrawn: 1 });
    expect(await causes()).toEqual(["card_purpose_changed"]);
    expect((await cases()).find((row) => row.status === "open")?.evidence).toMatchObject({
      purposeCategoryId: groceries.id,
    });

    await db
      .update(financeTransactions)
      .set({ category: shopping.name, categoryId: shopping.id })
      .where(eq(financeTransactions.id, dinner.id));
    await expect(sweep()).resolves.toEqual({ opened: 1, withdrawn: 1 });
    expect(await causes()).toEqual(["card_purpose_changed", "category_changed"]);

    await db
      .update(financeTransactions)
      .set({ pending: true })
      .where(eq(financeTransactions.id, dinner.id));
    await expect(sweep()).resolves.toEqual({ opened: 0, withdrawn: 1 });
    expect(await causes()).toEqual([
      "card_purpose_changed",
      "category_changed",
      "no_longer_applies",
    ]);

    for (const accountIds of [[], [crypto.randomUUID()]])
      await expect(
        reconcileCardPurposeReviews(db, { userId: owner.id, accountIds, now }),
      ).resolves.toEqual({ opened: 0, withdrawn: 0 });
    expect(await cases()).toHaveLength(3);
  });
});
