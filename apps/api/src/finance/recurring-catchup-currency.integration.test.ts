import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  financeAccounts,
  financeAlerts,
  financeMerchants,
  financeRecurringObligations,
  financeTransactions,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";

function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing currency fixture");
  return value;
}
describe.sequential("recurring catchup currency evidence", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 150000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  it.each([
    "CAD",
    null,
    "USD",
    "bound_CAD",
    "unbound_USD",
    "unbound_USD_other_merchant",
    "unbound_USD_wrong_amount",
    "unbound_CAD_history",
    "normalized_unknown",
    "blocked_cancelled",
  ])(
    "requires compatible currency for two-cycle %s catchup before changing a bill or clearing its alert",
    async (scenario) => {
      const unboundUsd = scenario?.startsWith("unbound_USD");
      const currencyCode =
        scenario === "bound_CAD" ||
        scenario === "unbound_CAD_history" ||
        scenario === "blocked_cancelled"
          ? "CAD"
          : unboundUsd
            ? "USD"
            : scenario === "normalized_unknown"
              ? null
              : scenario;
      const owner = required(
        (
          await database.db
            .insert(users)
            .values({
              email: `${randomUUID()}@nohmi.test`,
              displayName: "Currency owner",
              passwordHash: "unused",
              planningTimezone: "UTC",
            })
            .returning()
        )[0],
      );
      const account = required(
        (
          await database.db
            .insert(financeAccounts)
            .values({
              userId: owner.id,
              provider: "manual",
              status: "manual",
              institution: "Local",
              name: "USD checking",
              currencyCode: "USD",
              ownershipType: "individual",
              ownershipShareBps: 10000,
            })
            .returning()
        )[0],
      );
      const merchant = required(
        (
          await database.db
            .insert(financeMerchants)
            .values({ userId: owner.id, displayName: "Gym Club", normalizedName: "gym club" })
            .returning()
        )[0],
      );
      const otherMerchant =
        scenario === "unbound_USD_other_merchant"
          ? required(
              (
                await database.db
                  .insert(financeMerchants)
                  .values({
                    userId: owner.id,
                    displayName: "Gym Club",
                    normalizedName: "gym club downtown",
                  })
                  .returning()
              )[0],
            )
          : null;
      const alias = required(
        (
          await database.db
            .insert(financeRecurringObligations)
            .values({
              userId: owner.id,
              accountId: account.id,
              merchantId: merchant.id,
              merchant: scenario === "normalized_unknown" ? "gym club" : "gym club membership",
              displayName: "Gym Club",
              kind: "subscription",
              cadence: "monthly",
              source: "inferred",
              sourceCurrencyCode:
                unboundUsd || scenario === "unbound_CAD_history" || scenario === "blocked_cancelled"
                  ? null
                  : "USD",
              status: "active",
              expectedAmount: 5000,
              amountTolerance: 400,
              confidence: 9700,
              lastObservedDate: "2026-05-05",
              nextExpectedDate: "2026-06-05",
            })
            .returning()
        )[0],
      );
      const cancelled =
        scenario === "blocked_cancelled"
          ? required(
              (
                await database.db
                  .insert(financeRecurringObligations)
                  .values({ ...alias, id: randomUUID(), merchant: "gym club", status: "cancelled" })
                  .returning()
              )[0],
            )
          : null;
      await database.db.insert(financeTransactions).values(
        ["2026-03-05", "2026-04-05", "2026-05-05", "2026-06-05", "2026-07-05"].map(
          (transactionDate, index) => ({
            userId: owner.id,
            accountId: account.id,
            merchantId: index === 2 && otherMerchant ? otherMerchant.id : merchant.id,
            merchant: "Gym Club",
            direction: "expense" as const,
            providerDirection: "expense" as const,
            amount: index === 2 && scenario === "unbound_USD_wrong_amount" ? 5401 : 5000,
            currencyCode:
              index < 3 && (scenario === "unbound_CAD_history" || scenario === "blocked_cancelled")
                ? null
                : scenario !== "bound_CAD" && index < 3
                  ? "USD"
                  : currencyCode,
            transactionDate,
            category: "Subscriptions",
            categorySource: "user" as const,
            needsReview: false,
          }),
        ),
      );
      const missing = required(
        (
          await database.db
            .insert(financeAlerts)
            .values({
              userId: owner.id,
              recurringObligationId: alias.id,
              type: "recurring_missing",
              title: "Expected payment missing",
              body: "USD bill expected June 5",
              severity: "info",
            })
            .returning()
        )[0],
      );
      const finance = createFinanceService({
        db: database.db,
        now: () => new Date("2026-07-19T12:00:00Z"),
      });
      let prior: typeof alias | undefined;
      for (let retry = 0; retry < 2; retry++) {
        await finance.refreshCashflowForUser(owner.id, { type: "all_outstanding" });
        const bills = await database.db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, owner.id));
        expect(bills).toHaveLength(cancelled ? 2 : 1);
        const current = required(bills.find((row) => row.id === alias.id));
        if (cancelled) expect(bills.find((row) => row.id === cancelled.id)).toEqual(cancelled);
        const alert = required(
          (
            await database.db.select().from(financeAlerts).where(eq(financeAlerts.id, missing.id))
          )[0],
        );
        if (scenario === "USD" || scenario === "unbound_USD") {
          expect(current).toMatchObject({
            id: alias.id,
            status: "active",
            expectedAmount: 5000,
            lastObservedDate: "2026-07-05",
            nextExpectedDate: "2026-08-05",
          });
          expect(alert.status).toBe("resolved");
          if (prior) expect(current).toEqual(prior);
        } else {
          expect(current).toEqual(alias);
          expect(alert).toMatchObject({ status: "open", resolvedAt: null });
        }
        prior = current;
      }
      if (scenario === "unbound_CAD_history" || scenario === "normalized_unknown") {
        await database.db
          .update(financeTransactions)
          .set({ currencyCode: "USD" })
          .where(eq(financeTransactions.userId, owner.id));
        await finance.refreshCashflowForUser(owner.id, { type: "all_outstanding" });
        const repaired = await database.db
          .select()
          .from(financeRecurringObligations)
          .where(eq(financeRecurringObligations.userId, owner.id));
        expect(repaired).toMatchObject([
          {
            id: alias.id,
            revision: alias.revision + 1,
            lastObservedDate: "2026-07-05",
            nextExpectedDate: "2026-08-05",
            status: "active",
          },
        ]);
        expect(
          (
            await database.db.select().from(financeAlerts).where(eq(financeAlerts.id, missing.id))
          )[0],
        ).toMatchObject({ status: "resolved" });
        await finance.refreshCashflowForUser(owner.id, { type: "all_outstanding" });
        expect(
          await database.db
            .select()
            .from(financeRecurringObligations)
            .where(eq(financeRecurringObligations.userId, owner.id)),
        ).toEqual(repaired);
      }
    },
  );
});
