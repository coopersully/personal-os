import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  executionPolicySettings,
  financeBudgetVersions,
  mailThreads,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { updateFinanceProfileInputSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { loadFinanceAuthorization } from "./finance/context.js";
import { createProfileBudgetService } from "./finance/profile-budget-service.js";
import { createSetupService } from "./finance/setup-service.js";
import { createFinanceActionService } from "./finance-action-service.js";
import { createFinanceService } from "./finance-service.js";
import { createMailService } from "./mail-service.js";
import type { Principal } from "./types.js";

/** The server clock is UTC, so an American evening is already the next date there. */
describe.sequential("dates in the person's own time zone", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function person(planningTimezone: string) {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Evening",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone,
      })
      .returning();
    if (!owner) throw new Error("Missing account");
    return owner.id;
  }

  it("finds the receipt that arrives the evening of the purchase", async () => {
    const userId = await person("America/New_York");
    const [mailbox] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", mailEnabled: true, label: "Receipts" })
      .returning();
    if (!mailbox) throw new Error("Missing mailbox");
    const receipt = (receivedAt: string) => ({
      userId,
      accountId: mailbox.id,
      provider: "google" as const,
      remoteThreadId: crypto.randomUUID(),
      subject: "Receipt",
      snippet: "Receipt",
      bodyText: "Corner Market receipt USD 12.34",
      from: { name: null, address: "sender@example.org" },
      receivedAt: new Date(receivedAt),
    });
    const [, evening] = await database.db
      .insert(mailThreads)
      .values([
        // 11:30 PM on December 22, the day before the window.
        receipt("2026-12-23T04:30:00Z"),
        // 9 PM on December 25, the day of the purchase.
        receipt("2026-12-26T02:00:00Z"),
        // 12:30 AM on December 26.
        receipt("2026-12-26T05:30:00Z"),
      ])
      .returning();
    const mail = createMailService({
      db: database.db,
      now: () => new Date("2026-12-27T18:00:00Z"),
      gateway: {} as never,
      reviewSigningKey: "unused",
    });

    await expect(
      mail.searchReceiptCandidates(userId, {
        amountCents: 1234,
        currencyCode: "USD",
        mailAccountIds: [mailbox.id],
        from: "2026-12-23",
        merchant: "Corner Market",
        to: "2026-12-25",
      }),
    ).resolves.toEqual([
      { date: "2026-12-25", fields: ["merchant", "amount"], sourceId: evening?.id },
    ]);
  });

  it("starts a pay profile saved with no date today, not tomorrow", async () => {
    const userId = await person("America/Los_Angeles");
    // 6 PM on March 9 in Los Angeles.
    const now = () => new Date("2027-03-10T02:00:00Z");
    const finances = createFinanceService({ db: database.db, now });
    const input = updateFinanceProfileInputSchema.parse({ employer: "Corner Studio" });
    const context = (principal: Partial<Principal>) => ({
      principal: {
        actorId: userId,
        actorType: "user" as const,
        userId,
        scopes: new Set(["finances:read", "finances:write"] as const),
        ...principal,
      },
      requestId: crypto.randomUUID(),
    });

    await expect(finances.updateProfile(input, context({}))).resolves.toMatchObject({
      effectiveDate: "2027-03-09",
    });
    await expect(finances.getProfile(userId)).resolves.toMatchObject({ employer: "Corner Studio" });

    await database.db.insert(executionPolicySettings).values({ reviewBypassEnabled: true, userId });
    const updateProfile = vi.fn(async () => ({ id: "profile", updatedAt: now().toISOString() }));
    const actions = createFinanceActionService({
      db: database.db,
      finances: { updateProfile } as never,
      now,
    });
    await actions.performDirect(
      "profile",
      { employer: "Corner Studio" },
      context({ actorId: crypto.randomUUID(), actorType: "agent" }),
    );
    expect(updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({ effectiveDate: "2027-03-09" }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("starts the first money plan in this month on the last evening of it", async () => {
    const userId = await person("America/Los_Angeles");
    await database.db.insert(executionPolicySettings).values({ reviewBypassEnabled: true, userId });
    // 6 PM on December 31 in Los Angeles.
    const now = () => new Date("2027-01-01T02:00:00Z");
    const setup = createSetupService({
      db: database.db,
      now,
      planning: createProfileBudgetService({ db: database.db, now }),
    });
    await setup.setupFinances(
      { operation: "prepare_budget" },
      await loadFinanceAuthorization({
        db: database.db,
        principal: {
          actorId: userId,
          actorType: "user",
          scopes: new Set(["finances:write"]),
          userId,
        },
        requestId: "first-plan",
      }),
    );
    const plans = await database.db
      .select({ effectiveFrom: financeBudgetVersions.effectiveFrom })
      .from(financeBudgetVersions)
      .where(eq(financeBudgetVersions.userId, userId));
    expect(plans).toEqual([{ effectiveFrom: "2026-12" }]);
  });
});
