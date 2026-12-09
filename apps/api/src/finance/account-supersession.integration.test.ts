import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  attentionItems,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeProviderItems,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { supersedeCertainFinanceAccountDuplicates } from "./account-duplicate-service.js";
import { createFinanceBlockedRunRepairs } from "./blocked-run-repair.js";

describe.sequential("finance duplicate supersession and blocked-run repairs", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const now = () => new Date("2026-12-08T15:00:00Z");
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(users);
  });

  async function owner() {
    const userId = randomUUID();
    await database.db.insert(users).values({
      id: userId,
      email: `${userId}@example.test`,
      displayName: "Owner",
      passwordHash: "unused",
    });
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId,
        provider: "plaid",
        providerItemId: `item-${userId}`,
        encryptedCredentials: { ciphertext: "x", iv: "x", tag: "x" } as never,
        syncState: "current",
      })
      .returning();
    const account = (id: string, values: Partial<typeof financeAccounts.$inferInsert>) => ({
      id,
      userId,
      provider: "plaid" as const,
      institution: "Bank",
      name: "Everyday Checking",
      providerAccountId: randomUUID(),
      providerInstitutionId: "ins_1",
      providerAccountMask: "1234",
      providerAccountName: "Everyday Checking",
      ownershipType: "individual" as const,
      ownershipShareBps: 10_000,
      status: "connected" as const,
      ...values,
    });
    return { userId, itemId: item?.id ?? "", account };
  }

  it("retires the stale copy once, keeps its history and writes an audit event", async () => {
    const { userId, itemId, account } = await owner();
    const live = randomUUID();
    const stale = randomUUID();
    await database.db
      .insert(financeAccounts)
      .values([
        account(live, { providerItemRecordId: itemId }),
        account(stale, { providerItemRecordId: null, status: "needs_reauth" }),
      ]);
    await expect(
      supersedeCertainFinanceAccountDuplicates(database.db, userId, now()),
    ).resolves.toEqual([{ staleId: stale, liveId: live }]);
    const [row] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.id, stale));
    expect(row).toMatchObject({ includeInPlanning: false, supersededByAccountId: live });
    const audits = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(eq(auditEvents.entityId, stale), eq(auditEvents.action, "finance.account_superseded")),
      );
    expect(audits).toHaveLength(1);
    await expect(
      supersedeCertainFinanceAccountDuplicates(database.db, userId, now()),
    ).resolves.toEqual([]);
  });

  it("keeps one open repair per person, updates it in place and resolves it", async () => {
    const { userId } = await owner();
    const repairs = createFinanceBlockedRunRepairs(database.db, now);
    const runId = randomUUID();
    const blocker = { code: "bank_login", message: "Chase needs you.", recovery: "reconnect" };
    await repairs.recordBlockedRun(userId, runId, [blocker]);
    await repairs.recordBlockedRun(userId, runId, [blocker]);
    await repairs.recordBlockedRun(userId, randomUUID(), [{ ...blocker, recovery: "retry" }]);
    const open = await database.db
      .select()
      .from(attentionItems)
      .where(and(eq(attentionItems.userId, userId), eq(attentionItems.status, "open")));
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      domain: "finances",
      importance: "normal",
      relatedEntityType: "finance_maintenance_repair",
      title: "Finance upkeep paused",
      version: 2,
    });
    await repairs.resolve(userId);
    const after = await database.db
      .select()
      .from(attentionItems)
      .where(and(eq(attentionItems.userId, userId), eq(attentionItems.status, "open")));
    expect(after).toHaveLength(0);
  });
});
