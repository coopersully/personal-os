import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  financeEconomicEvents,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { provenance } from "./ledger-relationships.js";
import { repairFinanceLedger } from "./ledger-repair.js";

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
    for (const pending of [true, false]) {
      await db.transaction(async (tx) => {
        const parent = crypto.randomUUID();
        const eventId = crypto.randomUUID();
        const info = provenance(
          {
            userId,
            actorId: userId,
            actorType: "user",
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
          category: "Split",
          categoryRationale: "Replaced by linked split parts.",
          direction: "transfer",
        });
        const children = await tx
          .insert(financeTransactions)
          .values(
            categories.map((item, index) => ({
              ...common,
              amount: index ? 400 : 600,
              category: item.name,
              categoryId: item.id,
              categorySource: "user" as const,
              reconciliationStatus: "matched" as const,
            })),
          )
          .returning();
        const ids = children.map((item) => item.id);
        await tx
          .insert(financeEconomicEvents)
          .values({ kind: "split", stableKey: "split:" + parent, id: eventId, userId });
        await tx.insert(financeTransactionRelationships).values({
          userId,
          economicEventId: eventId,
          relationship: "split",
          transactionIds: [parent, ...ids],
          provenance: info,
          rationale: "Original split.",
        });
        await tx.insert(financeTransactionRevisions).values({
          userId,
          transactionId: parent,
          version: 2,
          changes: { splitPartIds: ids },
          provenance: info,
        });
      });
    }
    for (const valid of [true, false]) {
      const main = crypto.randomUUID(),
        credit = crypto.randomUUID(),
        event = crypto.randomUUID();
      const info = { actorId: userId, actorType: "user" as const, requestId: event };
      await db.insert(financeTransactions).values([
        { ...common, id: main },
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
      await db.insert(financeReviewCases).values({
        userId,
        economicEventId: event,
        transactionId: main,
        status: "resolved",
        resolvedAt: new Date(),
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
    const preview = await repairFinanceLedger(db, userId);
    expect(preview).toMatchObject({ inspected: 5, converted: 2, reviews: 3, recovered: 1 });
    expect(await db.select().from(financeTransactions)).toHaveLength(11);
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
    expect(await db.select().from(financeTransactions)).toHaveLength(7);
    expect(await db.select().from(financeTransactionAllocations)).toHaveLength(2);
    expect(
      await db.select().from(financeReviewCases).where(eq(financeReviewCases.status, "open")),
    ).toHaveLength(3);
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
