import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeBudgets,
  financeCategories,
  financeEconomicEvents,
  financeMembershipHistory,
  financeMerchantAliases,
  financeMerchants,
  financeReimbursements,
  financeRelationshipHistory,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionCoverage,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { lockReimbursementTopology } from "../finance-reimbursement-locks.js";
import { createFinanceService } from "../finance-service.js";
import { prepareBreakdown } from "./ledger-allocations.js";
import { activeLinks, linkLedgerTransactions, provenance } from "./ledger-relationships.js";
import { repairFinanceLedger } from "./ledger-repair.js";
import { reviewedLegs } from "./link-evidence.test-support.js";
import { retireBankTransactions } from "./provider-removal.js";
import { readScopedFinanceLedger } from "./scoped-ledger-reader.js";

it("previews owner-scoped repairs, archives duplicate split value and recovers only verified decisions", async () => {
  const pg = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const client = createDatabaseClient(pg.getConnectionUri());
  const db = client.db;
  try {
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const userId = crypto.randomUUID();
    const accountId = crypto.randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "Ledger",
      email: "owner@ledger.example",
      passwordHash: "unused",
    });
    await db.insert(financeAccounts).values({
      userId,
      id: accountId,
      provider: "manual",
      institution: "Fixture",
      name: "Cash",
      currencyCode: "USD",
    });
    const common = {
      userId,
      accountId,
      transactionDate: "2026-11-01",
      merchant: "Local fixture",
      amount: 1000,
      currencyCode: "USD",
      direction: "expense" as const,
    };
    const categories = await db
      .insert(financeCategories)
      .values(
        ["Shopping", "Groceries"].map((name) => ({
          name,
          slug: name.toLowerCase(),
          group: "needs",
          userId,
        })),
      )
      .returning();
    // Preserve ambiguous split shapes in the ledger for manual repair.
    const broken = [
      "missing-parent-marker",
      "wrong-event",
      "wrong-revision",
      "wrong-total",
      "edited-part",
    ];
    for (const scenario of ["pending", "posted", ...broken]) {
      const pending = scenario === "pending";
      const actorType = scenario === "posted" ? ("agent" as const) : ("user" as const);
      await db.transaction(async (tx) => {
        const parent = crypto.randomUUID();
        const eventId = crypto.randomUUID();
        const info = provenance(
          {
            userId,
            actorId: userId,
            actorType,
            requestId: parent,
            canMutate: true,
            canSelfApprove: false,
            bypassEnabled: false,
          },
          new Date(),
        );
        await tx.insert(financeTransactions).values({
          ...common,
          id: parent,
          pending,
          category: scenario === "missing-parent-marker" ? null : "Split",
          categoryRationale: "Replaced by linked split parts.",
          direction: "transfer",
        });
        const children = await tx
          .insert(financeTransactions)
          .values(
            categories.map((item, index) => ({
              ...common,
              amount: index ? 400 : scenario === "wrong-total" ? 601 : 600,
              category: item.name,
              categoryId: item.id,
              categorySource: actorType,
              reconciliationStatus: "matched" as const,
            })),
          )
          .returning();
        const ids = children.map((item) => item.id);
        if (scenario === "edited-part" && ids[0])
          await tx.insert(financeTransactionRevisions).values({
            userId,
            transactionId: ids[0],
            version: 2,
            changes: { notes: "Independent edit" },
            provenance: info,
          });
        await tx.insert(financeEconomicEvents).values({
          kind: "split",
          stableKey: scenario === "wrong-event" ? eventId : "split:" + parent,
          id: eventId,
          userId,
        });
        await tx.insert(financeTransactionRelationships).values({
          userId,
          economicEventId: eventId,
          relationship: "split",
          transactionIds: [parent, ...ids],
          provenance: info,
          rationale: "Original split.",
        });
        // A fresh breakdown must not claim a child that still contributes
        // to a legacy split, even when its full amount and category match.
        if (scenario === "posted") {
          const [child] = children;
          if (!child?.categoryId) throw new Error("Missing linked part");
          await expect(
            prepareBreakdown(
              tx,
              child,
              {
                allocations: [
                  {
                    amount: child.amount / 100,
                    categoryId: child.categoryId,
                    treatment: "personal",
                    rationale: "Reclassify part",
                  },
                ],
                rationale: "Replace",
              },
              "user",
              () => new Date(),
            ),
          ).rejects.toThrow(/linked split/);
        }
        await tx.insert(financeTransactionRevisions).values({
          userId,
          transactionId: parent,
          version: 2,
          changes: { splitPartIds: scenario === "wrong-revision" ? [...ids].reverse() : ids },
          provenance: info,
        });
      });
    }
    const historical = new Date("2025-01-02T00:00:00Z");
    const newer = new Date("2025-02-01T00:00:00Z");
    let validId = "";
    for (const valid of [true, false]) {
      const main = crypto.randomUUID(),
        credit = crypto.randomUUID(),
        event = crypto.randomUUID();
      const info = { actorId: userId, actorType: "user" as const, requestId: event };
      await db.insert(financeTransactions).values([
        { ...common, id: main, updatedAt: newer },
        { ...common, id: credit, direction: "income" },
      ]);
      await db
        .insert(financeEconomicEvents)
        .values({ userId, id: event, kind: "refund", stableKey: event });
      await db.insert(financeTransactionRelationships).values({
        userId,
        economicEventId: event,
        relationship: "refund",
        transactionIds: [main, credit],
        provenance: info,
        rationale: "Refund",
      });
      if (valid) validId = main;
      await db.insert(financeReviewCases).values({
        userId,
        economicEventId: event,
        transactionId: main,
        status: "resolved",
        resolvedAt: historical,
        resolvedByActorId: userId,
        resolvedByActorType: "user",
        resolutionProvenance: info,
        resolution: {
          answer: "Refund",
          type: "link_transactions",
          relatedTransactionId: valid ? credit : main,
          relationship: "refund",
        },
      });
    }
    await db.insert(financeTransactions).values({
      ...common,
      categorySource: "rule",
      categoryRationale: "User rule: example is rent.",
    });
    const old = await repairFinanceLedger(db, userId);
    const correctedAt = new Date("2025-01-03T00:00:00Z");
    await db
      .update(financeReviewCases)
      .set({ resolvedAt: correctedAt })
      .where(eq(financeReviewCases.transactionId, validId));
    await expect(repairFinanceLedger(db, userId, { revision: old.revision })).rejects.toMatchObject(
      { code: "conflict" },
    );
    const preview = await repairFinanceLedger(db, userId);
    expect(preview).toMatchObject({
      inspected: 5 + broken.length,
      converted: 2,
      reviews: 3 + broken.length,
      recovered: 1,
    });
    expect(await db.select().from(financeTransactions)).toHaveLength(11 + 3 * broken.length);
    expect(await db.select().from(financeTransactionAllocations)).toHaveLength(0);
    await expect(
      repairFinanceLedger(db, userId, { revision: "a".repeat(64) }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(repairFinanceLedger(db, userId, { revision: preview.revision })).resolves.toEqual(
      preview,
    );
    await expect(repairFinanceLedger(db, userId, { revision: preview.revision })).resolves.toEqual(
      preview,
    );
    expect(await db.select().from(financeTransactions)).toHaveLength(7 + 3 * broken.length);
    const [posting] = await db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, validId));
    expect(posting?.updatedAt.getTime()).toBeGreaterThan(newer.getTime());
    expect((await activeLinks(db, userId, [validId]))[0]?.provenance.observedAt).toBe(
      correctedAt.toISOString(),
    );
    expect(await db.select().from(financeTransactionAllocations)).toHaveLength(2);
    expect(
      await db.select().from(financeReviewCases).where(eq(financeReviewCases.status, "open")),
    ).toHaveLength(3 + broken.length);
    expect(await repairFinanceLedger(db, userId)).toMatchObject({
      converted: 0,
      reviews: 0,
      recovered: 0,
    });
  } finally {
    await client.close();
    await pg.stop();
  }
}, 60000);

it("retires every version once and releases the survivor for relinking after bank reappearance", async () => {
  const pg = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const client = createDatabaseClient(pg.getConnectionUri());
  const db = client.db;
  try {
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const userId = crypto.randomUUID(),
      accountId = crypto.randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "Correction",
      email: "correction@ledger.example",
      passwordHash: "unused",
    });
    await db.insert(financeAccounts).values({
      userId,
      id: accountId,
      provider: "plaid",
      institution: "Fixture",
      name: "Cash",
      currencyCode: "USD",
    });
    const shared = {
      userId,
      accountId,
      transactionDate: "2026-11-01",
      merchant: "Local fixture",
      amount: 1000,
      currencyCode: "USD",
    };
    const debit = crypto.randomUUID(),
      credit = crypto.randomUUID(),
      replacement = crypto.randomUUID();
    const received = { ...shared, direction: "income" as const, providerTransactionId: "returned" };
    await db.insert(financeTransactions).values([
      { ...shared, id: debit, providerTransactionId: "purchase", direction: "expense" },
      { ...received, id: credit },
    ]);
    const link = (id: string) =>
      db.transaction(async (tx) =>
        linkLedgerTransactions(
          tx,
          {
            userId,
            actorId: userId,
            actorType: "user",
            requestId: id,
            canMutate: true,
            canSelfApprove: false,
            bypassEnabled: false,
          },
          { relationship: "refund", transactionIds: [debit, id], rationale: "Returned" },
          new Date(),
          { source: "reviewed", expectedEdits: await reviewedLegs(db, userId, [debit, id]) },
        ),
      );
    const prior = await link(credit);
    await db
      .insert(financeTransactionRelationships)
      .values({ ...prior, id: crypto.randomUUID(), createdAt: new Date(0) });
    const retire = () =>
      db.transaction(async (tx) => {
        await lockReimbursementTopology(tx, userId);
        return retireBankTransactions(tx, userId, [credit], new Date());
      });
    expect(await retire()).toBe(1);
    expect(await activeLinks(db, userId, [debit])).toEqual([]);
    const historic = await db.select().from(financeRelationshipHistory);
    expect(historic).toHaveLength(2);
    expect(historic).toContainEqual(
      expect.objectContaining({
        id: prior.id,
        retirementReason: "provider_removed",
        retiredAt: expect.any(Date),
      }),
    );
    expect(await db.select().from(financeMembershipHistory)).toHaveLength(2);
    const scope = { from: "2026-11-01", through: "2026-11-01", accountIds: [accountId] };
    await expect(readScopedFinanceLedger(db, userId, scope)).resolves.toMatchObject({
      state: "complete",
      ledger: { relationships: [], transactions: [{ id: debit }] },
    });
    expect(
      (
        await db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.action, "finance.relationship_retired"))
      )[0]?.before?.relationships,
    ).toHaveLength(2);
    await db.insert(financeTransactions).values({ ...received, id: replacement });
    const newLink = await link(replacement);
    expect(await retire()).toBe(0);
    expect(await activeLinks(db, userId, [debit])).toEqual([newLink]);
    expect((await link(replacement)).id).toBe(newLink.id);
    await expect(readScopedFinanceLedger(db, userId, scope)).resolves.toMatchObject({
      state: "complete",
      ledger: { relationships: [{ id: newLink.id }] },
    });

    // Simulate a historical account cascade. Only the *second* leg survives.
    await db.delete(financeTransactions).where(eq(financeTransactions.id, debit));
    const at = new Date("2026-11-20T12:00:00Z");
    const service = createFinanceService({ db, now: () => at });
    await db
      .insert(financeBudgets)
      .values({ userId, category: "Books", month: "2026-11", limit: 12525 });
    await db.insert(financeTransactionCoverage).values({
      userId,
      accountId,
      fromDate: "2026-11-01",
      throughDate: "2026-11-19",
      currencyCode: "USD",
      timezone: "UTC",
      evidenceRef: "Statement",
      recordedAt: at,
    });
    await expect(service.getBudgetStatus(userId)).rejects.toThrow(
      "Some related ledger entries need review",
    );
    await expect(service.getGuidedSetupContext(userId)).resolves.toMatchObject({
      budgetSummary: { month: "2026-11", count: 1, planned: 125.25 },
    });
    const initial = await repairFinanceLedger(db, userId);
    expect(initial).toMatchObject({ inspected: 1, retiredOrphans: 1, reviews: 1 });
    expect(await activeLinks(db, userId, [replacement])).toEqual([newLink]);
    await db
      .update(financeTransactions)
      .set({ notes: "Corrected" })
      .where(eq(financeTransactions.id, replacement));
    await expect(repairFinanceLedger(db, userId, { revision: initial.revision })).rejects.toThrow(
      "historical evidence changed",
    );
    const next = await repairFinanceLedger(db, userId);
    for (let attempt = 0; attempt < 2; attempt++)
      expect(await repairFinanceLedger(db, userId, { revision: next.revision })).toEqual(next);
    expect(await activeLinks(db, userId, [replacement])).toEqual([]);
    expect(await db.select().from(financeTransactions)).toMatchObject([
      {
        id: replacement,
        needsReview: true,
        reconciliationStatus: "not_applicable",
        direction: "income",
        amount: 1000,
      },
    ]);
    expect(await db.select().from(financeTransactionCoverage)).toHaveLength(1);
    expect(await db.select().from(financeReviewCases)).toHaveLength(1);
    await expect(service.getBudgetStatus(userId)).resolves.toHaveLength(1);
    await expect(repairFinanceLedger(db, userId)).resolves.toMatchObject({
      inspected: 0,
      retiredOrphans: 0,
    });

    // A competing live claim is not permission to reopen an expense. Keep it
    // and the orphan in place, report the conflict and leave unrelated days alone.
    const contested = crypto.randomUUID();
    const categoryId = crypto.randomUUID();
    const allocationId = crypto.randomUUID();
    await db.insert(financeTransactions).values({
      ...shared,
      id: contested,
      direction: "expense",
      transactionDate: "2026-10-01",
    });
    await db
      .insert(financeCategories)
      .values({ userId, id: categoryId, name: "Meals", slug: "meals", group: "needs" });
    await db.insert(financeTransactionAllocations).values({
      id: allocationId,
      transactionId: contested,
      userId,
      categoryId,
      amount: 1000,
      allocationOrder: 0,
      treatment: "reimbursable",
    });
    await db
      .insert(financeReimbursements)
      .values({ userId, allocationId, expectedAmount: 1000, rationale: "Shared dinner." });
    await db.insert(financeTransactionRelationships).values({
      ...newLink,
      id: crypto.randomUUID(),
      transactionIds: [contested, crypto.randomUUID()],
    });
    const occupied = await repairFinanceLedger(db, userId);
    expect(occupied).toMatchObject({ inspected: 1, retiredOrphans: 0, reviews: 1 });
    await repairFinanceLedger(db, userId, { revision: occupied.revision });
    expect(await activeLinks(db, userId, [contested])).toHaveLength(1);
    expect(await db.select().from(financeReimbursements)).toMatchObject([
      { expectedAmount: 1000, receivedAmount: 0, revision: 1 },
    ]);
    expect(await db.select().from(financeTransactionCoverage)).toHaveLength(1);

    // Two independent orphan events share one surviving posting. Never pick one
    // to retire. The operator must see both and approve the exact evidence.
    const survivor = crypto.randomUUID();
    await db.insert(financeTransactions).values({ ...shared, id: survivor, direction: "expense" });
    const linkIds = [crypto.randomUUID(), crypto.randomUUID()].sort();
    for (const linkId of linkIds) {
      const event = crypto.randomUUID();
      await db
        .insert(financeEconomicEvents)
        .values({ userId, id: event, kind: "refund", stableKey: event });
      await db.insert(financeTransactionRelationships).values({
        ...newLink,
        id: linkId,
        economicEventId: event,
        transactionIds: [crypto.randomUUID(), survivor],
      });
    }
    const overlap = await repairFinanceLedger(db, userId);
    expect(overlap).toMatchObject({ inspected: 2, retiredOrphans: 0, reviews: 1, next: null });
    await db
      .update(financeTransactionRelationships)
      .set({ rationale: "Another source" })
      .where(eq(financeTransactionRelationships.id, linkIds[1] as string));
    await expect(repairFinanceLedger(db, userId, { revision: overlap.revision })).rejects.toThrow(
      "historical evidence changed",
    );
    const updated = await repairFinanceLedger(db, userId);
    await repairFinanceLedger(db, userId, { revision: updated.revision });
    expect(await activeLinks(db, userId, [survivor])).toHaveLength(2);
    const reviews = () =>
      db.select().from(financeReviewCases).where(eq(financeReviewCases.transactionId, survivor));
    const [previousReview] = await reviews();
    expect(previousReview).toMatchObject({ evidence: { relationshipIds: linkIds } });
    if (!previousReview) throw new Error("Expected active ledger review");
    const rerun = async (expected: number) => {
      const preview = await repairFinanceLedger(db, userId);
      expect(preview.reviews).toBe(expected);
      await repairFinanceLedger(db, userId, { revision: preview.revision });
    };
    await rerun(0);
    const compete = async () => {
      const event = crypto.randomUUID();
      const id = crypto.randomUUID();
      await db
        .insert(financeEconomicEvents)
        .values({ userId, id: event, kind: "refund", stableKey: event });
      await db.insert(financeTransactionRelationships).values({
        ...newLink,
        id,
        economicEventId: event,
        transactionIds: [crypto.randomUUID(), survivor],
      });
      linkIds.push(id);
      linkIds.sort();
    };
    await db
      .update(financeReviewCases)
      .set({ status: "deferred" })
      .where(eq(financeReviewCases.id, previousReview.id));
    await compete();
    await rerun(1);
    expect(await reviews()).toMatchObject([
      {
        id: previousReview.id,
        status: "open",
        contextualRevision: previousReview.contextualRevision + 2n,
        evidence: { relationshipIds: linkIds },
      },
    ]);
    await db
      .update(financeReviewCases)
      .set({ status: "resolved", resolvedAt: new Date() })
      .where(eq(financeReviewCases.id, previousReview.id));
    await rerun(0);
    await compete();
    await rerun(1);
    const history = await reviews();
    expect(history).toHaveLength(2);
    expect(history.find((item) => item.status === "open")).toMatchObject({
      reopenedFromId: previousReview.id,
      evidence: { relationshipIds: linkIds },
    });
    await rerun(0);
    const active = history.find((item) => item.status === "open");
    if (!active) throw new Error("Missing reopened review");
    await db
      .update(financeReviewCases)
      .set({
        resolution: { type: "clarify", answer: "Previous explanation" },
        resolutionProvenance: { requestId: "original" },
      })
      .where(eq(financeReviewCases.id, active.id));
    await rerun(0);
    // Change only the merchant evidence. Keep all four relationships identical.
    const merchantId = crypto.randomUUID();
    await db
      .insert(financeMerchants)
      .values({ id: merchantId, userId, displayName: "Café", normalizedName: "café" });
    await db
      .insert(financeMerchantAliases)
      .values({ merchantId, userId, rawName: "Café", normalizedName: "", source: "provider" });
    await db
      .update(financeTransactions)
      .set({ merchantId })
      .where(eq(financeTransactions.id, survivor));
    await rerun(1);
    const revised = await reviews();
    expect(revised.find((item) => item.id === active.id)).toMatchObject({
      status: "resolved",
      resolution: { type: "clarify", answer: "Previous explanation" },
    });
    expect(revised.filter((item) => item.status === "open")).toMatchObject([
      {
        reopenedFromId: active.id,
        reason: "ambiguous_merchant",
        resolution: null,
        resolutionProvenance: null,
        evidence: { effects: ["review_link", "review_alias"], relationshipIds: linkIds },
      },
    ]);
    await db
      .update(financeMerchantAliases)
      .set({ normalizedName: "café" })
      .where(eq(financeMerchantAliases.merchantId, merchantId));
    await rerun(1);
    expect((await reviews()).filter((item) => item.status === "open")).toMatchObject([
      {
        reason: "low_confidence",
        reasonCode: "missing_provenance",
        evidence: { effects: ["review_link"], relationshipIds: linkIds },
      },
    ]);
    await rerun(0);
  } finally {
    await client.close();
    await pg.stop();
  }
}, 60000);

it("pages through ambiguous historical aliases once and preserves every original merchant", async () => {
  const pg = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const client = createDatabaseClient(pg.getConnectionUri());
  const db = client.db;
  try {
    await migrateDatabase(db, resolve(process.cwd(), "packages/database/migrations"));
    const userId = crypto.randomUUID(),
      accountId = crypto.randomUUID(),
      merchantId = crypto.randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "History",
      email: "legacy-alias@example.com",
      passwordHash: "unused",
    });
    await db
      .insert(financeAccounts)
      .values({ id: accountId, userId, provider: "manual", institution: "Manual", name: "Cash" });
    await db
      .insert(financeMerchants)
      .values({ id: merchantId, userId, displayName: "Café", normalizedName: "café" });
    await db
      .insert(financeMerchantAliases)
      .values({ merchantId, userId, rawName: "Café", normalizedName: "", source: "provider" });
    await db.insert(financeTransactions).values(
      Array.from({ length: 26 }, (_, index) => ({
        userId,
        accountId,
        merchantId,
        merchant: "Café",
        amount: 100 + index,
        direction: "expense" as const,
        transactionDate: "2026-11-12",
        categorySource: "rule" as const,
      })),
    );
    const preview = await repairFinanceLedger(db, userId);
    expect(preview).toMatchObject({ inspected: 25, reviews: 25, next: expect.any(String) });
    if (!preview.next) throw new Error("Missing repair cursor");
    expect(await db.select().from(financeReviewCases)).toHaveLength(0);
    await repairFinanceLedger(db, userId, { revision: preview.revision });
    const tail = await repairFinanceLedger(db, userId, { after: preview.next });
    expect(tail).toMatchObject({ inspected: 1, reviews: 1, next: null });
    await repairFinanceLedger(db, userId, { after: preview.next, revision: tail.revision });
    const reviews = await db.select().from(financeReviewCases);
    expect(new Set(reviews.map((row) => row.transactionId)).size).toBe(26);
    expect(
      reviews.every(
        (row) => row.reason === "ambiguous_merchant" && row.reasonCode === "merchant_identity",
      ),
    ).toBe(true);
    expect(
      (await db.select().from(financeTransactions)).every(
        (row) => row.merchant === "Café" && row.merchantId === merchantId,
      ),
    ).toBe(true);
  } finally {
    await client.close();
    await pg.stop();
  }
}, 60000);
