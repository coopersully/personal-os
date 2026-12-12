import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  financeAccounts,
  financeCategories,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { createFinanceService } from "../finance-service.js";

const now = new Date("2026-12-06T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing account fixture");
  return value;
}

describe.sequential("Finance account structure", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-account-structure" })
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
            displayName: "Account owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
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
          kindSource: "provider",
          providerType: "depository",
          providerSubtype: "checking",
          providerAccountId: crypto.randomUUID(),
          balance: 250_000,
          currencyCode: "USD",
          ...values,
        })
        .returning()
        .then((rows) => required(rows[0]));
    const checking = await account({});
    const vault = await account({ name: "Travel vault", providerSubtype: "cash management" });
    const card = await account({
      name: "Freedom",
      kind: "debt",
      providerType: "credit",
      providerSubtype: "credit card",
    });
    const gas = required(
      (
        await db
          .insert(financeCategories)
          .values({ userId: owner.id, name: "Gas", slug: "gas", group: "Transportation" })
          .returning()
      )[0],
    );
    const context = {
      actorId: owner.id,
      actorType: "user" as const,
      bypassEnabled: false,
      canMutate: true,
      canSelfApprove: false,
      requestId: "account-structure",
      userId: owner.id,
    };
    const service = createFinanceService({ db, now: () => now });
    const update = (id: string, change: Record<string, unknown>) =>
      service.updateFinanceAccount(id, { idempotencyKey: crypto.randomUUID(), ...change }, context);
    return { owner, checking, vault, card, gas, account, update, service };
  }

  it("confirms a vault inside checking and a card's purpose, and reads them back", async () => {
    const { checking, vault, card, gas, update, service, owner } = await fixture();
    await expect(
      update(vault.id, { role: "vault", parentAccountId: checking.id, notes: "  Japan trip  " }),
    ).resolves.toMatchObject({
      data: {
        confirmedRole: "vault",
        parentAccountId: checking.id,
        notes: "Japan trip",
        kind: "cash",
        kindSource: "user",
      },
    });
    await expect(
      update(card.id, { role: "credit_card", purposeCategoryId: gas.id }),
    ).resolves.toMatchObject({
      data: { confirmedRole: "credit_card", purposeCategoryId: gas.id, kind: "debt" },
    });
    const listed = await service.listFinanceAccounts(owner.id, { includeExcluded: true });
    expect(listed.accounts.find((row) => row.id === vault.id)).toMatchObject({
      parentAccountId: checking.id,
    });
    const [audit] = await database.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, vault.id), eq(auditEvents.userId, owner.id)));
    expect(audit?.after).toMatchObject({ confirmedRole: "vault", hasNotes: true });
    expect(JSON.stringify(audit?.after)).not.toContain("Japan");

    // Blank notes clear; a new role that isn't a vault drops the parent.
    await expect(update(vault.id, { notes: "  ", role: "savings" })).resolves.toMatchObject({
      data: { notes: null, confirmedRole: "savings", parentAccountId: null },
    });
    // Clearing the role returns to nohmi's guess and keeps the kind.
    await expect(update(card.id, { role: null })).resolves.toMatchObject({
      data: { confirmedRole: null, kind: "debt" },
    });
  });

  it("corrects checking to savings on the reviewed revision and rejects a stale reclassification", async () => {
    const { checking, update } = await fixture();
    const reviewed = await update(checking.id, { role: "checking" });
    const expectedUpdatedAt = required(reviewed.data).updatedAt;
    await expect(
      update(checking.id, { expectedUpdatedAt, role: "savings", kind: "cash" }),
    ).resolves.toMatchObject({
      data: { confirmedRole: "savings", kind: "cash", kindSource: "user" },
    });
    await expect(
      update(checking.id, { expectedUpdatedAt, role: "checking" }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(update(checking.id, { kind: "debt" })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("requires a cash parent when assigning a vault and protects it across later changes", async () => {
    const { checking, vault, card, update } = await fixture();
    await expect(update(vault.id, { role: "vault" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(
      update(vault.id, { role: "vault", parentAccountId: card.id }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await update(vault.id, { role: "vault", parentAccountId: checking.id });
    await expect(update(vault.id, { parentAccountId: null })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(update(checking.id, { role: "loan" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(update(checking.id, { kind: "debt" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(update(checking.id, { role: "savings" })).resolves.toMatchObject({
      data: { confirmedRole: "savings" },
    });
  });

  it("serializes changing a cash account to debt against putting a vault inside it", async () => {
    const { checking, vault, update } = await fixture();
    const result = await Promise.allSettled([
      update(vault.id, { role: "vault", parentAccountId: checking.id }),
      update(checking.id, { role: "credit_card" }),
    ]);
    expect(result.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    expect(result.find((item) => item.status === "rejected")).toMatchObject({
      reason: { code: "invalid_request" },
    });
  });

  it("refuses structures that would count money twice or point outside the person's data", async () => {
    const { checking, vault, card, update } = await fixture();
    const other = await fixture();
    await expect(update(card.id, { parentAccountId: checking.id })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(
      update(vault.id, { role: "vault", parentAccountId: vault.id }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      update(vault.id, { role: "vault", parentAccountId: other.checking.id }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(update(card.id, { purposeCategoryId: other.gas.id })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(update(card.id, { role: "checking", kind: "debt" })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await update(vault.id, { role: "vault", parentAccountId: checking.id });
    // A vault can't hold another vault, and an account holding a vault can't become one.
    await expect(
      update(card.id, { role: "vault", parentAccountId: vault.id }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(update(checking.id, { role: "vault" })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("checks the parent after the proposed role removes a checking sibling", async () => {
    const { account, update } = await fixture();
    const bank = { providerItemId: crypto.randomUUID() };
    const first = await account(bank);
    const second = await account(bank);
    const parent = await account({ ...bank, providerSubtype: "cash management" });
    // With two checking accounts there's no inferred parent. With only one, this
    // cash-management account would itself become a vault under the other one.
    await expect(
      update(first.id, { role: "vault", parentAccountId: parent.id }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      update(first.id, { role: "vault", parentAccountId: second.id }),
    ).resolves.toMatchObject({ data: { confirmedRole: "vault", parentAccountId: second.id } });
  });

  it("prevents a role clear from turning a holding account into an inferred vault until the child moves", async () => {
    const { account, update, vault } = await fixture();
    const bank = { providerItemId: crypto.randomUUID() };
    await account(bank);
    const parent = await account({
      ...bank,
      providerSubtype: "cash management",
      confirmedRole: "savings",
    });
    await update(vault.id, { role: "vault", parentAccountId: parent.id });
    await expect(update(parent.id, { role: null })).rejects.toMatchObject({
      code: "invalid_request",
    });
    await expect(update(vault.id, { role: null, parentAccountId: null })).resolves.toMatchObject({
      data: { confirmedRole: null, parentAccountId: null },
    });
    await expect(update(parent.id, { role: null })).resolves.toMatchObject({
      data: { confirmedRole: null },
    });
  });

  it("serializes a sibling reclassification with a newly assigned vault", async () => {
    const { account, update, vault } = await fixture();
    const bank = { providerItemId: crypto.randomUUID() };
    const first = await account(bank);
    await account(bank);
    const holder = await account({ ...bank, providerSubtype: "cash management" });
    const result = await Promise.allSettled([
      update(vault.id, { role: "vault", parentAccountId: holder.id }),
      update(first.id, { role: "savings" }),
    ]);
    expect(result.filter((change) => change.status === "fulfilled")).toHaveLength(1);
    expect(result.find((change) => change.status === "rejected")).toMatchObject({
      reason: { code: "invalid_request" },
    });
  });

  it("refuses a parent that nohmi guesses is a vault, as the setup screen shows it", async () => {
    const { account, card, update } = await fixture();
    const bank = { providerItemId: `item-${crypto.randomUUID()}` };
    await account({ name: "Bank checking", ...bank });
    const guessed = await account({
      name: "Bank vault",
      providerSubtype: "cash management",
      ...bank,
    });
    await expect(
      update(card.id, { role: "vault", parentAccountId: guessed.id }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });
});
