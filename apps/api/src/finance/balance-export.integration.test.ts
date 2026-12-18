import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeBalanceSnapshots,
  financeProviderItems,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";
import type { Principal } from "../types.js";
import { createFinanceAccountService } from "./account-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceForecastScoringService } from "./forecast-scoring-service.js";

const now = () => new Date("2026-12-07T16:00:00Z");
describe.sequential("Finance balance evidence", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-balance-export" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 240_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  }, 30_000);

  async function fixture() {
    const db = database.db;
    const userId = randomUUID();
    const accountId = randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: "Balance owner",
      email: `${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "America/New_York",
    });
    const itemId = randomUUID();
    const providerItemId = randomUUID();
    await db.insert(financeProviderItems).values({
      id: itemId,
      userId,
      provider: "plaid",
      providerItemId,
      syncState: "current",
      lastSyncedAt: now(),
      encryptedCredentials: { ciphertext: "fixture", iv: "fixture", tag: "fixture", version: 1 },
    });
    await db.insert(financeAccounts).values({
      userId,
      id: accountId,
      provider: "plaid",
      providerItemRecordId: itemId,
      providerItemId,
      providerAccountId: randomUUID(),
      status: "connected",
      institution: "Synthetic Bank",
      name: "Checking",
      kind: "cash",
      currencyCode: "USD",
    });
    const principal: Principal = {
      userId,
      actorId: userId,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write"]),
    };
    const original = {
      id: randomUUID(),
      userId,
      accountId,
      observedOn: "2025-11-01",
      observedAt: new Date("2025-11-01T15:00:00Z"),
      createdAt: new Date("2025-11-01T15:00:01Z"),
      balanceCents: -12345,
      currencyCode: "USD",
    };
    await db.insert(financeBalanceSnapshots).values(original);
    return { db, principal, original, accountId };
  }

  it("preserves the bank observation 401 days later after forecast maintenance and disconnection", async () => {
    const { db, principal, original, accountId } = await fixture();
    const scoring = createFinanceForecastScoringService({
      db,
      finances: createFinanceService({ db, now }),
    });
    await scoring.recordAndScoreFinanceForecasts(principal.userId, now());
    const read = () =>
      db.select().from(financeBalanceSnapshots).where(eq(financeBalanceSnapshots.id, original.id));
    expect(await read()).toEqual([original]);
    const context = await loadFinanceAuthorization({ db, principal, requestId: randomUUID() });
    await createFinanceAccountService({ db, now }).disconnect(accountId, "disconnect", context);
    expect(await read()).toEqual([original]);
  });
});
