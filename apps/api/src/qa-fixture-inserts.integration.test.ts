import { resolve } from "node:path";
import { createDatabaseClient, financeChatMessages, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { expect, it, vi } from "vitest";
import { loadQaFixtures, qaFixtureAccounts } from "./qa-fixtures.js";
import { transactionWithRetry } from "./transaction-retry.js";

// Missing artwork is a valid fixture state: accounts still load without provider projections.
vi.mock("./fixtures/institution-branding.js", () => ({ fixtureInstitutionBranding: {} }));
it("loads empty and unbranded personas without submitting empty Finance inserts", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const empty = qaFixtureAccounts.filter((account) => account.key === "qa-empty");
    expect(empty).toHaveLength(1);
    await loadQaFixtures(database.db, { accounts: empty });
    expect(await database.db.query.financeAccounts.findMany()).toHaveLength(0);
    expect(await database.db.query.financeProviderItems.findMany()).toHaveLength(0);
    const complete = qaFixtureAccounts.filter((account) => account.key === "qa-loaded");
    expect(complete).toHaveLength(1);
    const run = database.db.transaction.bind(database.db);
    // A live maintenance read can deadlock against the owner cascade. Replay after all
    // generated ids have been consumed to catch references escaping a rollback.
    const transactionSpy = vi.spyOn(database.db, "transaction").mockImplementationOnce((write) =>
      run(async (tx) => {
        await write(tx);
        throw new Error("replacing fixture users", {
          cause: Object.assign(new Error("deadlock detected"), { code: "40P01" }),
        });
      }),
    );
    await loadQaFixtures(database.db, { accounts: complete });
    expect(transactionSpy).toHaveBeenCalledTimes(2);
    transactionSpy.mockRestore();
    expect(await database.db.query.financeAccounts.findMany()).toHaveLength(4);
    expect(await database.db.query.financeProviderItems.findMany()).toHaveLength(0);
    const messages = await database.db.select().from(financeChatMessages);
    expect(messages).toHaveLength(6);
    const transaction = await database.db.query.financeTransactions.findFirst({
      where: (row, { eq }) => eq(row.id, messages[0]?.recordRefs[0]?.id ?? ""),
    });
    expect(transaction).toMatchObject({ merchant: "SQ *UNKNOWN POPUP 8821", needsReview: true });
    expect(messages.every((message) => message.recordRefs[0]?.id === transaction?.id)).toBe(true);
  } finally {
    await database.close();
    await container.stop();
  }
}, 120_000);

it("only retries known rollbacks and stops after three failed transactions", async () => {
  const run = vi.fn();
  const db = { transaction: run } as unknown as Parameters<typeof transactionWithRetry>[0];
  const timeout = Object.assign(new Error("connection lost"), { code: "08006" });
  run.mockRejectedValueOnce(timeout);
  await expect(transactionWithRetry(db, async () => {})).rejects.toBe(timeout);
  expect(run).toHaveBeenCalledTimes(1);
  const conflict = Object.assign(new Error("serialization failure"), { code: "40001" });
  run.mockClear().mockRejectedValue(conflict);
  await expect(transactionWithRetry(db, async () => {})).rejects.toBe(conflict);
  expect(run).toHaveBeenCalledTimes(3);
});
