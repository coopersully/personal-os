import { resolve } from "node:path";
import type {
  PlaidConnector,
  PlaidTransactionSnapshot,
  PlaidTransactionWindow,
  PlaidTransactionWindowInput,
} from "@personal-os/connectors";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  financeAccountRepairs,
  financeAccounts,
  financeMerchants,
  financeProviderEvidenceRows,
  financeProviderItems,
  financeReviewCases,
  financeTransactions,
  migrateDatabase,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { AppError, errorResponse } from "../errors.js";
import { registerFinanceRepairRoutes } from "../routes/finance-repair.js";
import type { AppEnv, Principal } from "../types.js";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceDiagnosticsService } from "./diagnostics-service.js";
import { createFinancePersonFactQuestions } from "./person-fact-questions.js";
import { createFinancePersonFactsService } from "./person-facts-service.js";
import { createFinanceProviderItemService } from "./provider-item-service.js";
import { createFinanceService } from "./service.js";

type WindowReader = (input: PlaidTransactionWindowInput) => Promise<PlaidTransactionWindow>;

describe.sequential("Finance account repair and diagnostics", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = new Date("2026-03-01T12:00:00Z");
  const now = () => clock;
  const encryptionKey = Buffer.alloc(32, 7).toString("base64");
  let reader: WindowReader;
  const plaid = {
    readTransactionWindow: (input: PlaidTransactionWindowInput) => reader(input),
  } as unknown as PlaidConnector;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  beforeEach(() => {
    clock = new Date("2026-03-01T12:00:00Z");
  });

  const window = (
    transactions: PlaidTransactionSnapshot[],
    state: PlaidTransactionWindow["coverage"]["state"] = "complete",
    reason = "exhausted",
    pages = 1,
  ): PlaidTransactionWindow => ({
    observedAt: clock.toISOString(),
    providerUpdatedAt: null,
    transactions,
    coverage: {
      state,
      scope: "window",
      reason,
      pages,
      returnedTransactions: transactions.length,
    } as unknown as PlaidTransactionWindow["coverage"],
  });
  const remote = (
    id: string,
    date: string,
    amount: number,
    overrides: Partial<PlaidTransactionSnapshot> = {},
  ): PlaidTransactionSnapshot => ({
    accountId: "remote-checking",
    amount,
    currencyCode: "USD",
    date,
    merchantName: `Merchant ${id}`,
    name: `MERCHANT ${id}`,
    pending: false,
    pendingTransactionId: null,
    personalFinanceCategory: null,
    transactionId: id,
    ...overrides,
  });

  async function fixture() {
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Repair",
        email: `${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
      })
      .returning();
    if (!user) throw new Error("Missing user");
    const principal: Principal = {
      actorId: user.id,
      actorType: "user",
      scopes: new Set(["finances:read", "finances:write", "finances:execute"]),
      userId: user.id,
    };
    const context = await loadFinanceAuthorization({
      db: database.db,
      principal,
      requestId: "repair",
    });
    const provider = createFinanceProviderItemService({ db: database.db, encryptionKey, now });
    const [account] = await provider.upsertConnection({
      accessToken: "synthetic-token",
      accounts: [
        {
          accountId: "remote-checking",
          balanceCurrent: 100,
          currencyCode: "USD",
          mask: "4321",
          name: "Everyday Checking",
          officialName: null,
          type: "depository",
          subtype: "checking",
        },
      ],
      context: { principal, requestId: "connect" },
      institution: "Fixture Bank",
      itemId: `item-${user.id}`,
    });
    if (!account) throw new Error("Missing account");
    await database.db
      .update(financeProviderItems)
      .set({ syncState: "current", lastSyncedAt: clock })
      .where(eq(financeProviderItems.userId, user.id));
    await database.db
      .update(financeAccounts)
      .set({ syncState: "current", lastSyncedAt: clock })
      .where(eq(financeAccounts.id, account.id));
    const finances = createFinanceService({ db: database.db, encryptionKey, now, plaid });
    const insert = (values: Partial<typeof financeTransactions.$inferInsert>) =>
      database.db
        .insert(financeTransactions)
        .values({
          accountId: account.id,
          amount: 1000,
          direction: "expense",
          merchant: "Ledger",
          transactionDate: "2026-02-10",
          userId: user.id,
          ...values,
        })
        .returning()
        .then((rows) => rows[0] as typeof financeTransactions.$inferSelect);
    return { account, context, finances, insert, principal, user };
  }

  /** Run passes until nothing is due, moving the clock past the per-Item pace each time. */
  async function drain(finances: ReturnType<typeof createFinanceService>, step = 61_000) {
    for (let pass = 0; pass < 20; pass += 1) {
      clock = new Date(clock.getTime() + step);
      const result = await finances.accountRepairs.runDue();
      if (result.processed === 0) return;
    }
  }

  it("previews bank differences, applies only additions and fill-ins, and routes conflicts to review", async () => {
    const { account, context, finances, insert, user } = await fixture();
    const unchanged = await insert({
      providerTransactionId: "same",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-10",
    });
    const missingFacts = await insert({
      providerTransactionId: "facts",
      transactionDate: "2026-02-11",
      amount: 2000,
    });
    const changed = await insert({
      providerTransactionId: "changed",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-12",
      amount: 999,
    });
    const gone = await insert({
      providerTransactionId: "gone",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-13",
    });
    const reads: string[] = [];
    reader = async (input) => {
      reads.push(`${input.startDate}..${input.endDate}`);
      if (input.endDate < "2026-02-10" || input.startDate > "2026-02-14") return window([]);
      return window(
        [
          remote("same", "2026-02-10", 10),
          remote("facts", "2026-02-11", 20),
          remote("changed", "2026-02-12", 10),
          remote("new-posted", "2026-02-14", -55.25),
          remote("new-pending", "2026-02-14", 4, { pending: true }),
        ].filter((row) => row.date >= input.startDate && row.date <= input.endDate),
      );
    };

    const requested = await finances.accountRepairs.requestRepair(
      account.id,
      { months: 1 },
      context,
    );
    expect(requested).toMatchObject({ status: "queued", accountId: account.id, revision: null });
    expect(
      await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context),
    ).toMatchObject({ id: requested.id });
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, requested.id);
    expect(preview.status).toBe("preview_ready");
    expect(reads.length).toBeGreaterThan(1);
    expect(preview.findings.missing.map((item) => item.providerTransactionId)).toEqual([
      "new-posted",
    ]);
    expect(preview.findings.fillIns).toEqual([
      expect.objectContaining({ transactionId: missingFacts.id, providerDirection: "expense" }),
    ]);
    expect(preview.findings.conflicts).toEqual([
      expect.objectContaining({ transactionId: changed.id, field: "amount" }),
    ]);
    expect(preview.findings.notReturned).toEqual([
      expect.objectContaining({ transactionId: gone.id }),
    ]);
    expect(preview.findings.pendingSkipped).toBe(1);
    expect(await finances.accountRepairs.getLatestRepair(user.id, account.id)).toMatchObject({
      id: requested.id,
    });

    await expect(
      finances.accountRepairs.applyRepair(
        requested.id,
        { revision: "0".repeat(64), idempotencyKey: "stale" },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const input = { revision: preview.revision as string, idempotencyKey: "apply-1" };
    const applied = await finances.accountRepairs.applyRepair(requested.id, input, context);
    expect(applied).toMatchObject({
      status: "applied",
      result: { added: 1, filledIn: 1, reviewItems: 2, skippedChanged: 0 },
    });
    expect(await finances.accountRepairs.applyRepair(requested.id, input, context)).toEqual(
      applied,
    );

    const rows = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, account.id));
    expect(rows).toHaveLength(5);
    const byProvider = new Map(rows.map((row) => [row.providerTransactionId, row]));
    expect(byProvider.get("new-posted")).toMatchObject({
      amount: 5525,
      direction: "income",
      providerDirection: "income",
      currencyCode: "USD",
    });
    expect(byProvider.get("facts")).toMatchObject({
      providerDirection: "expense",
      currencyCode: "USD",
    });
    // Changed and missing rows are never edited or deleted.
    expect(byProvider.get("changed")).toMatchObject({ amount: 999 });
    expect(byProvider.get("gone")?.id).toBe(gone.id);
    expect(byProvider.get("same")?.updatedAt).toEqual(unchanged.updatedAt);
    const reviews = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.userId, user.id));
    expect(reviews.map((review) => [review.transactionId, review.reason]).sort()).toEqual(
      [
        [changed.id, "amount_changed"],
        [gone.id, "possible_duplicate"],
      ].sort(),
    );
    const audits = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.userId, user.id));
    expect(audits.map((row) => row.action)).toEqual(
      expect.arrayContaining([
        "finance.account_repair_requested",
        "finance.account_repair_previewed",
        "finance.account_repaired",
      ]),
    );
    await expect(
      finances.accountRepairs.applyRepair(
        requested.id,
        { ...input, idempotencyKey: "apply-again" },
        context,
      ),
    ).rejects.toBeInstanceOf(AppError);
  });

  it("skips fill-ins on rows that changed after the preview", async () => {
    const { account, context, finances, insert, user } = await fixture();
    const target = await insert({ providerTransactionId: "facts", transactionDate: "2026-02-11" });
    reader = async (input) =>
      window(
        input.startDate <= "2026-02-11" && input.endDate >= "2026-02-11"
          ? [remote("facts", "2026-02-11", 10)]
          : [],
      );
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    await database.db
      .update(financeTransactions)
      .set({ notes: "Edited after the preview" })
      .where(eq(financeTransactions.id, target.id));
    const applied = await finances.accountRepairs.applyRepair(
      repair.id,
      { revision: preview.revision as string, idempotencyKey: "changed" },
      context,
    );
    expect(applied.result).toMatchObject({ filledIn: 0, skippedChanged: 1 });
  });

  it("narrows partial windows, retries an unavailable bank, then fails honestly", async () => {
    const { account, context, finances, user } = await fixture();
    let calls = 0;
    reader = async (input) => {
      calls += 1;
      if (input.startDate !== input.endDate && calls < 3)
        return window([], "partial", "page_limit");
      return window([], "unavailable", "provider_error");
    };
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await finances.accountRepairs.runDue();
      clock = new Date(clock.getTime() + 60 * 60_000);
    }
    const failed = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(failed).toMatchObject({
      status: "failed",
      failure: { code: "bank_history_unavailable" },
    });
    // A failed repair no longer blocks a new one.
    const next = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    expect(next.id).not.toBe(repair.id);
  });

  it("fails when the bank has not prepared history or the account was disconnected", async () => {
    const { account, context, finances, user } = await fixture();
    reader = async () => window([], "unavailable", "not_initialized");
    const notReady = await finances.accountRepairs.requestRepair(
      account.id,
      { months: 1 },
      context,
    );
    await finances.accountRepairs.runDue();
    expect(await finances.accountRepairs.getRepair(user.id, notReady.id)).toMatchObject({
      status: "failed",
      failure: { code: "bank_history_not_ready" },
    });
    const second = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await database.db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(financeAccounts.id, account.id));
    // The failed pass called the bank, so the Item rests before the next one.
    expect((await finances.accountRepairs.runDue()).processed).toBe(0);
    clock = new Date(clock.getTime() + 61_000);
    await finances.accountRepairs.runDue();
    expect(await finances.accountRepairs.getRepair(user.id, second.id)).toMatchObject({
      status: "failed",
      failure: { code: "account_not_repairable" },
    });
    await expect(
      finances.accountRepairs.requestRepair(account.id, { months: 1 }, context),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      finances.accountRepairs.getRepair(user.id, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("guards apply and survives a throwing or conflicting bank", async () => {
    const { account, context, finances, insert, user } = await fixture();
    await insert({ providerTransactionId: "facts", transactionDate: "2026-02-11" });
    let throwOnce = true;
    reader = async (input) => {
      if (throwOnce) {
        throwOnce = false;
        throw new Error("network");
      }
      if (input.startDate <= "2026-02-11" && input.endDate >= "2026-02-11")
        return window([remote("facts", "2026-02-11", 10)]);
      return input.startDate === input.endDate
        ? window([], "conflict", "changed_total")
        : window([], "conflict", "changed_total");
    };
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await finances.accountRepairs.runDue();
    expect(await finances.accountRepairs.getRepair(user.id, repair.id)).toMatchObject({
      status: "running",
    });
    await expect(
      finances.accountRepairs.applyRepair(
        repair.id,
        { revision: "a".repeat(64), idempotencyKey: "early" },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    clock = new Date(clock.getTime() + 10 * 60_000);
    reader = async (input) =>
      input.startDate <= "2026-02-11" && input.endDate >= "2026-02-11"
        ? window([remote("facts", "2026-02-11", 10)])
        : window([], "conflict", "changed_total");
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(preview.status).toBe("preview_ready");
    expect(preview.findings.windows.incomplete).toBeGreaterThan(0);
    expect(preview.progress.readThrough).toBe(preview.historyEnd);
    await database.db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      finances.accountRepairs.applyRepair(
        repair.id,
        { revision: preview.revision as string, idempotencyKey: "disconnected" },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it.each(["balance_payments", "spending_balance"])(
    "explains the %s confirmation the last upkeep run waits on",
    async (confirmation) => {
      const { user } = await fixture();
      const diagnostics = createFinanceDiagnosticsService({
        db: database.db,
        now,
        getFinanceStatus: async () =>
          ({ details: { accounts: { items: [] } }, freshness: { blockers: [] } }) as never,
      });
      await database.db.insert(workspaceMaintenanceRuns).values({
        userId: user.id,
        domain: "finances",
        scope: { type: "all_outstanding" },
        status: "completed_with_questions",
        rulebookVersion: "test",
        settledResult: {
          code: "needs_confirmation",
          confirmations: [confirmation],
          recovery: "needs_confirmation",
        },
      });
      expect(await diagnostics.explainUpkeep(user.id)).toMatchObject({
        state: "waiting_on_you",
        latestRun: { code: "needs_confirmation" },
        blockers: [
          {
            code: `needs_confirmation:${confirmation}`,
            message: expect.stringContaining("left to spend"),
            nextStep: { tool: "get_finance_glance" },
          },
        ],
      });
    },
  );

  it("limits historical person-fact diagnostics to live missing questions without writes", async () => {
    const { user, principal } = await fixture();
    let blocked = false;
    const diagnostics = createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({
          details: { accounts: { items: [] } },
          freshness: {
            blockers: blocked
              ? [{ code: "independent_source", message: "Reconnect bank", recovery: "reconnect" }]
              : [],
          },
        }) as never,
    });
    await database.db.insert(workspaceMaintenanceRuns).values({
      userId: user.id,
      domain: "finances",
      scope: { type: "all_outstanding" },
      status: "completed_with_questions",
      rulebookVersion: "test",
      settledResult: {
        code: "needs_person_facts",
        recovery: "needs_person_facts",
        missingFacts: ["commitments", "protection_policy"],
      },
    });
    const questions = createFinancePersonFactQuestions({ db: database.db, now });
    const facts = createFinancePersonFactsService({ db: database.db, now, questions });
    await questions.raise(user.id, ["commitments", "protection_policy"]);
    const codes = async () =>
      (await diagnostics.explainUpkeep(user.id)).blockers
        .filter((item) => item.code.startsWith("needs_person_facts"))
        .map((item) => item.code);
    expect(await codes()).toEqual([
      "needs_person_facts:commitments",
      "needs_person_facts:protection_policy",
    ]);
    await facts.set(principal, {
      facts: [{ fact: "commitments", amountCents: 0, expectedRevision: null }],
    });
    expect(await codes()).toEqual(["needs_person_facts:protection_policy"]);
    // Expiration alone is enough: no raise/inference or maintenance rerun occurs.
    clock = new Date(clock.getTime() + 14 * 86400000);
    expect(await diagnostics.explainUpkeep(user.id)).toMatchObject({
      state: "clear",
      latestRun: { code: "needs_person_facts" },
    });
    expect(await codes()).toEqual([]);
    blocked = true;
    expect(await diagnostics.explainUpkeep(user.id)).toMatchObject({
      state: "blocked",
      blockers: [expect.objectContaining({ code: "independent_source" })],
    });
    blocked = false;
    await facts.set(principal, {
      facts: [{ fact: "protection_policy", amountCents: 0, expectedRevision: null }],
    });
    expect(await diagnostics.explainUpkeep(user.id)).toMatchObject({
      state: "clear",
      latestRun: { status: "completed_with_questions" },
    });
    // A qualified agent estimate is present, not a missing input, even if its question is active.
    const other = await fixture();
    await database.db.insert(workspaceMaintenanceRuns).values({
      userId: other.user.id,
      domain: "finances",
      scope: { type: "all_outstanding" },
      status: "completed_with_questions",
      rulebookVersion: "test",
      settledResult: {
        code: "needs_person_facts",
        recovery: "needs_person_facts",
        missingFacts: ["commitments"],
      },
    });
    await facts.set(
      { ...other.principal, actorType: "agent", actorId: "agent" },
      {
        facts: [
          {
            fact: "commitments",
            amountCents: 10,
            expectedRevision: null,
            basis: "supported estimate",
          },
        ],
      },
    );
    expect(await diagnostics.explainUpkeep(other.user.id)).toMatchObject({
      state: "clear",
      blockers: [],
    });
  });

  it("explains upkeep, leftovers, missing facts, stale balances, connections and activity", async () => {
    const { account, insert, principal, user } = await fixture();
    const diagnostics = createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({
          freshness: {
            blockers: [
              {
                code: "finance_account_superseded",
                message: "A current connection replaced this account.",
                recovery: "operator",
              },
              {
                code: "plaid_item_login_required",
                message: "Sign in again.",
                recovery: "reconnect",
              },
              { code: "plaid_rate_limited", message: "Busy.", recovery: "automatic" },
              { code: "legacy_ledger_evidence", message: "Old rows.", recovery: null },
              {
                code: "legacy_maintenance_unverified",
                message: "2 Finance effect(s) still need an explicit financial decision.",
                recovery: "Review all 2 in Finances Review.",
              },
              { code: "budget_stale", message: "Stale.", recovery: "Open the budget." },
            ],
          },
          details: {
            accounts: { items: [] },
            unverifiedEffects: {
              total: 2,
              items: [
                { code: "legacy_maintenance_unverified", acceptsStatedDecision: true },
                { code: "legacy_maintenance_unverified", acceptsStatedDecision: false },
              ],
            },
          },
        }) as never,
    });
    expect(await diagnostics.explainUpkeep(user.id)).toMatchObject({
      state: "blocked",
      blockers: [
        expect.objectContaining({ source: "account" }),
        expect.objectContaining({
          source: "connection",
          nextStep: expect.objectContaining({ tool: "start_finance_account_connection" }),
        }),
        expect.objectContaining({
          source: "connection",
          nextStep: expect.objectContaining({ tool: null }),
        }),
        expect.objectContaining({ source: "ledger", count: 1 }),
        expect.objectContaining({
          code: "legacy_maintenance_unverified",
          source: "ledger",
          count: 2,
          nextStep: expect.objectContaining({
            label: "Review all 2 in Finances Review.",
            tool: "record_finance_stated_decisions",
          }),
        }),
        expect.objectContaining({
          source: "maintenance",
          nextStep: expect.objectContaining({ label: "Open the budget." }),
        }),
      ],
    });

    // Accounts the bank stopped sharing are asked about one by one and block nothing else.
    const droppedCode = "plaid_account_missing_from_item";
    const dropped = (id: string, name: string) => ({
      id,
      includeInPlanning: true,
      institution: "Fixture Bank",
      name,
      synchronization: {
        failureCode: droppedCode,
        message: name === "Closing A" ? `Fixture Bank stopped sharing ${name}.` : null,
      },
    });
    const ids = [crypto.randomUUID(), crypto.randomUUID()] as const;
    const explainDropped = (blockers: unknown[]) =>
      createFinanceDiagnosticsService({
        db: database.db,
        now,
        getFinanceStatus: async () =>
          ({
            details: {
              accounts: { items: [dropped(ids[0], "Closing A"), dropped(ids[1], "Closing B")] },
            },
            freshness: { blockers },
          }) as never,
      }).explainUpkeep(user.id);
    const droppedOnly = await explainDropped([]);
    expect(droppedOnly.state).toBe("waiting_on_you");
    expect(droppedOnly.blockers.filter((row) => row.code === droppedCode)).toEqual(
      ids.map((accountId, index) => ({
        code: droppedCode,
        count: 1,
        message: `Fixture Bank stopped sharing Closing ${index ? "B" : "A"}.`,
        nextStep: {
          accountId,
          label: expect.stringContaining("closed: true"),
          tool: "disconnect_finance_account",
        },
        source: "account",
      })),
    );
    const only = await explainDropped([{ code: droppedCode, message: "", recovery: "reconnect" }]);
    expect(only.state).toBe("blocked");
    expect(only.blockers.filter((row) => row.code === droppedCode)).toHaveLength(2);

    // Leftover: same mask/name, no provider item.
    const [legacy] = await database.db
      .insert(financeAccounts)
      .values({
        userId: user.id,
        provider: "plaid",
        institution: "Fixture Bank",
        name: "Everyday Checking",
        kind: "cash",
        includeInPlanning: true,
        balance: 5000,
        currencyCode: "USD",
        status: "connected",
        providerAccountMask: "4321",
        providerAccountName: account.name,
        providerAccountId: "old-remote-checking",
      })
      .returning();
    if (!legacy) throw new Error("Missing legacy account");
    const leftovers = await diagnostics.leftoverAccounts(user.id);
    expect(leftovers.accounts).toEqual([
      expect.objectContaining({
        accountId: legacy.id,
        keeper: { accountId: account.id, name: account.name },
        nextStep: expect.objectContaining({ tool: "resolve_finance_account_duplicate" }),
      }),
    ]);
    const blockedByLeftover = await createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({ details: { accounts: { items: [] } }, freshness: { blockers: [] } }) as never,
    }).explainUpkeep(user.id);
    expect(blockedByLeftover).toMatchObject({
      state: "blocked",
      blockers: [expect.objectContaining({ code: "leftover_accounts_in_planning", count: 1 })],
    });
    // A second current account that looks the same makes the keeper ambiguous.
    const [twin] = await database.db
      .insert(financeAccounts)
      .values({
        userId: user.id,
        provider: "plaid",
        institution: "Fixture Bank",
        name: "Everyday Checking",
        kind: "cash",
        currencyCode: "USD",
        status: "connected",
        providerAccountMask: "4321",
        providerAccountId: "twin-remote",
        providerItemRecordId: (
          await database.db
            .select({ id: financeProviderItems.id })
            .from(financeProviderItems)
            .where(eq(financeProviderItems.userId, user.id))
        )[0]?.id,
        syncState: "current",
      })
      .returning();
    expect((await diagnostics.leftoverAccounts(user.id)).accounts[0]).toMatchObject({
      keeper: null,
      nextStep: { tool: "get_finance_account_duplicate_preview" },
    });
    if (twin) await database.db.delete(financeAccounts).where(eq(financeAccounts.id, twin.id));
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, legacy.id));

    await insert({ providerTransactionId: "no-facts", transactionDate: "2025-06-01" });
    for (let index = 0; index < 30; index += 1)
      await insert({
        providerTransactionId: `dense-${index}`,
        providerDirection: "expense",
        currencyCode: "USD",
        transactionDate: index < 15 ? "2025-07-01" : "2026-01-01",
      });
    const missing = await diagnostics.missingSourceFacts(user.id);
    expect(missing).toMatchObject({
      total: 1,
      accounts: [{ accountId: account.id, repairable: true, missingDirection: 1 }],
    });
    const suggestions = await diagnostics.repairSuggestions(user.id);
    expect(suggestions).toEqual([
      expect.objectContaining({ accountId: account.id, reason: "missing_source_facts" }),
    ]);
    // Older than a repair can read: still counted, never offered a repair that can't help.
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2020-01-01" })
      .where(eq(financeTransactions.providerTransactionId, "no-facts"));
    expect(await diagnostics.missingSourceFacts(user.id)).toMatchObject({
      total: 1,
      accounts: [{ accountId: account.id, repairable: false, nextStep: { tool: null } }],
    });
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([
      expect.objectContaining({ reason: "history_gap" }),
    ]);
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: "expense", currencyCode: "USD" })
      .where(eq(financeTransactions.providerTransactionId, "no-facts"));
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([
      expect.objectContaining({ reason: "history_gap" }),
    ]);
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2026-01-01" })
      .where(eq(financeTransactions.accountId, account.id));
    await database.db
      .update(financeProviderItems)
      .set({
        syncState: "blocked",
        syncFailureCount: 1,
        syncError: "Replay failed.",
        syncErrorCode: "plaid_invalid_cursor_replay_failed",
        syncErrorCategory: "invalid_response",
        syncRecovery: "operator",
      })
      .where(eq(financeProviderItems.userId, user.id));
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([
      expect.objectContaining({ reason: "stale_source" }),
    ]);
    await database.db
      .update(financeProviderItems)
      .set({
        syncState: "current",
        syncFailureCount: 0,
        syncError: null,
        syncErrorCode: null,
        syncErrorCategory: null,
        syncRecovery: null,
      })
      .where(eq(financeProviderItems.userId, user.id));
    const [legacyRow] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: legacy.id,
        amount: 100,
        direction: "expense",
        merchant: "Old",
        transactionDate: "2025-01-01",
        userId: user.id,
        providerTransactionId: "legacy-no-facts",
      })
      .returning();
    expect((await diagnostics.missingSourceFacts(user.id)).accounts).toEqual([
      expect.objectContaining({
        accountId: legacy.id,
        repairable: false,
        nextStep: expect.objectContaining({ tool: "start_finance_account_connection" }),
      }),
    ]);
    if (legacyRow)
      await database.db.delete(financeTransactions).where(eq(financeTransactions.id, legacyRow.id));

    clock = new Date("2026-03-10T12:00:00Z");
    const stale = await diagnostics.staleBalances(user.id, 3);
    expect(stale).toMatchObject({
      accounts: [{ accountId: account.id, reason: "stale", ageDays: 9 }],
      affected: { assets: 100 },
    });
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: true })
      .where(eq(financeAccounts.id, legacy.id));
    expect(
      (await diagnostics.staleBalances(user.id, 3)).accounts.map((entry) => entry.reason).sort(),
    ).toEqual(["disconnected", "stale"]);
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, legacy.id));
    const connections = await diagnostics.connectionHealth(user.id);
    expect(connections.connections).toEqual([
      expect.objectContaining({ issue: "overdue", accountIds: [account.id] }),
    ]);
    await database.db
      .update(financeProviderItems)
      .set({
        syncState: "blocked",
        syncFailureCount: 1,
        syncError: "Sign in again.",
        syncErrorCode: "plaid_item_login_required",
        syncErrorCategory: "authorization",
        syncRecovery: "reconnect",
      })
      .where(eq(financeProviderItems.userId, user.id));
    expect((await diagnostics.connectionHealth(user.id)).connections[0]?.issue).toBe(
      "reconnect_required",
    );
    for (const [state, code, recovery, category, issue] of [
      [
        "blocked",
        "plaid_invalid_cursor_replay_failed",
        "operator",
        "invalid_response",
        "replay_failed",
      ],
      ["blocked", "plaid_unknown", "operator", "unknown", "blocked"],
      ["retrying", "plaid_temporary", "automatic", "temporary", "retrying"],
    ] as const) {
      await database.db
        .update(financeProviderItems)
        .set({
          syncState: state,
          syncErrorCode: code,
          syncRecovery: recovery,
          syncErrorCategory: category,
        })
        .where(eq(financeProviderItems.userId, user.id));
      expect((await diagnostics.connectionHealth(user.id)).connections[0]?.issue).toBe(issue);
    }
    await database.db
      .update(financeProviderItems)
      .set({
        syncState: "current",
        syncFailureCount: 0,
        syncError: null,
        syncErrorCode: null,
        syncErrorCategory: null,
        syncRecovery: null,
        lastSyncedAt: null,
      })
      .where(eq(financeProviderItems.userId, user.id));
    expect((await diagnostics.connectionHealth(user.id)).connections[0]?.issue).toBe(
      "never_synced",
    );
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: clock })
      .where(eq(financeProviderItems.userId, user.id));
    expect((await diagnostics.connectionHealth(user.id)).connections[0]?.issue).toBe("healthy");

    await database.db.insert(workspaceMaintenanceRuns).values({
      userId: user.id,
      domain: "finances",
      scope: { type: "all_outstanding" },
      status: "blocked",
      rulebookVersion: "test",
      settledResult: { code: "finance_position_evidence_changed" },
    } as typeof workspaceMaintenanceRuns.$inferInsert);
    const clearDiagnostics = createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({ details: { accounts: { items: [] } }, freshness: { blockers: [] } }) as never,
    });
    const explanation = await clearDiagnostics.explainUpkeep(user.id);
    expect(explanation).toMatchObject({
      state: "blocked",
      latestRun: { status: "blocked", code: "finance_position_evidence_changed" },
      blockers: [expect.objectContaining({ source: "maintenance" })],
    });
    expect(explanation.summary).toMatch(/Next: Start upkeep again/u);
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "completed_with_questions" } as never)
      .where(eq(workspaceMaintenanceRuns.userId, user.id))
      .catch(() => undefined);
    const [reviewed] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.providerTransactionId, "dense-0"));
    await database.db.insert(financeReviewCases).values({
      userId: user.id,
      transactionId: reviewed?.id as string,
      reason: "amount_changed",
      reasonCode: "source_freshness",
      stableKey: "test:review",
      status: "open",
      evidence: {},
    } as typeof financeReviewCases.$inferInsert);
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: null })
      .where(eq(financeTransactions.providerTransactionId, "dense-1"));
    const waiting = await clearDiagnostics.explainUpkeep(user.id);
    expect(waiting.reviews).toMatchObject({
      open: 1,
      byReason: { amount_changed: 1 },
      oldestDate: "2026-01-01",
    });
    expect(waiting.blockers.map((blocker) => blocker.code)).toEqual(
      expect.arrayContaining(["reviews_waiting", "missing_source_facts"]),
    );
    // A run waiting on owner-only facts lists every missing fact, not just the first.
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        settledResult: {
          code: "needs_person_facts",
          recovery: "needs_person_facts",
          missingFacts: ["commitments", "protection_policy"],
        },
      })
      .where(eq(workspaceMaintenanceRuns.userId, user.id));
    await createFinancePersonFactQuestions({ db: database.db, now }).raise(user.id, [
      "commitments",
      "protection_policy",
    ]);
    const personFacts = await clearDiagnostics.explainUpkeep(user.id);
    expect(personFacts).toMatchObject({
      state: "waiting_on_you",
      latestRun: { code: "needs_person_facts" },
    });
    expect(
      personFacts.blockers
        .filter((blocker) => blocker.code.startsWith("needs_person_facts"))
        .map((blocker) => [blocker.code, blocker.nextStep.tool]),
    ).toEqual([
      ["needs_person_facts:commitments", "get_finance_person_facts"],
      ["needs_person_facts:protection_policy", "get_finance_person_facts"],
    ]);

    const guidance = JSON.stringify(personFacts.blockers);
    expect(guidance).toContain("Read current facts and revisions first");
    expect(guidance).toContain("basis and expectedRevision");
    expect(guidance).toContain("Only authenticated owner confirmation");
    expect(guidance).toContain("suppressed question");
    expect(guidance).not.toContain("statedByPerson");

    await database.db.insert(auditEvents).values(
      Array.from({ length: 200 }, () => ({
        userId: user.id,
        actorType: "system" as const,
        actorId: "sync",
        requestId: "sync",
        createdAt: clock,
        action: "finance.sync_completed",
        entityType: "finance_provider_item",
        entityId: account.id,
      })),
    );
    const sessionId = crypto.randomUUID();
    const authorizationConnectionId = crypto.randomUUID();
    const actorId = crypto.randomUUID();
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: user.id,
      tokenHash: crypto.randomUUID(),
      expiresAt: new Date(clock.getTime() + 60000),
    });
    await database.db.insert(accessTokens).values({
      id: actorId,
      authorizationConnectionId,
      userId: user.id,
      name: "Activity",
      tokenHash: crypto.randomUUID(),
      scopes: ["audit:read"],
    });
    const auditReader: Principal = { ...principal, sessionId, scopes: new Set(["audit:read"]) };
    const activity = createFinanceDiagnosticsService({
      db: database.db,
      now,
      activityCutoff: clock.toISOString(),
    });
    const volume = await activity.activityVolume(auditReader, 7);
    expect(volume.noisy).toEqual(["finance.sync_completed"]);
    expect(volume.groups[0]).toMatchObject({ action: "finance.sync_completed", count: 200 });
    const agentVolume = await activity.activityVolume(
      {
        userId: user.id,
        actorId,
        authorizationConnectionId,
        scopes: auditReader.scopes,
        actorType: "agent",
      },
      7,
    );
    expect(agentVolume.total).toBeGreaterThan(0);
    await expect(
      createFinanceDiagnosticsService({ db: database.db, now }).explainUpkeep(user.id),
    ).rejects.toThrow();
    expect(
      await database.db
        .select()
        .from(financeAccountRepairs)
        .where(and(eq(financeAccountRepairs.userId, user.id))),
    ).toEqual([]);
  });

  it("waits out a Plaid rate limit without splitting the window, and paces each pass", async () => {
    const { account, context, finances, user } = await fixture();
    const reads: PlaidTransactionWindowInput[] = [];
    let limited = 1;
    reader = async (input) => {
      reads.push(input);
      if (limited > 0) {
        limited -= 1;
        return window([], "unavailable", "rate_limited", 0);
      }
      // Ten pages a window: two fit in a pass, the third only has four pages left.
      const budget = input.maxPages ?? 16;
      if (budget < 10) return window([], "partial", "page_limit", budget);
      return window([], "complete", "exhausted", 10);
    };
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 2 }, context);
    await finances.accountRepairs.runDue();
    expect(reads).toHaveLength(1);
    expect(await finances.accountRepairs.getRepair(user.id, repair.id)).toMatchObject({
      status: "running",
      progress: { windowsRead: 0 },
    });
    // Backing off: nothing runs until the wait is over, and the window is read again whole.
    clock = new Date(clock.getTime() + 61_000);
    expect((await finances.accountRepairs.runDue()).processed).toBe(0);
    clock = new Date(clock.getTime() + 2 * 60_000);
    await finances.accountRepairs.runDue();
    const pass = reads.slice(1);
    expect(
      pass.map((read) => [read.startDate, read.endDate, read.preflight, read.maxPages]),
    ).toEqual([
      [reads[0]?.startDate, reads[0]?.endDate, true, 16],
      [expect.any(String), expect.any(String), false, 14],
      [expect.any(String), expect.any(String), false, 4],
    ]);
    expect(pass[0]?.endDate).toBe(reads[0]?.endDate);
    // The budget-limited window is not halved: the next pass reads all 14 days of it again.
    const afterPass = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(afterPass.progress.windowsRead).toBe(2);
    expect((await finances.accountRepairs.runDue()).processed).toBe(0);
    clock = new Date(clock.getTime() + 61_000);
    await finances.accountRepairs.runDue();
    expect(reads[4]).toMatchObject({
      startDate: pass[2]?.startDate,
      endDate: pass[2]?.endDate,
      preflight: true,
    });
    await drain(finances);
    expect(await finances.accountRepairs.getRepair(user.id, repair.id)).toMatchObject({
      status: "preview_ready",
    });
  });

  it("finishes a long repair through scattered rate limits because progress resets attempts", async () => {
    const { account, context, finances, user } = await fixture();
    let calls = 0;
    let limits = 0;
    reader = async () => {
      calls += 1;
      if (calls % 3 === 0) {
        limits += 1;
        return window([], "unavailable", "rate_limited", 0);
      }
      return window([]);
    };
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 12 }, context);
    for (let pass = 0; pass < 60; pass += 1) {
      await finances.accountRepairs.runDue();
      clock = new Date(clock.getTime() + 5 * 60_000);
    }
    expect(limits).toBeGreaterThan(5);
    expect(await finances.accountRepairs.getRepair(user.id, repair.id)).toMatchObject({
      status: "preview_ready",
      failure: null,
    });
  });

  it("never runs two repairs on one Item at once and lets the Item rest between passes", async () => {
    const { account, context, finances, user } = await fixture();
    const [savings] = await database.db
      .insert(financeAccounts)
      .values({
        userId: user.id,
        provider: "plaid",
        institution: "Fixture Bank",
        name: "Savings",
        kind: "cash",
        currencyCode: "USD",
        status: "connected",
        providerAccountId: "remote-savings",
        providerItemRecordId: (
          await database.db
            .select({ id: financeProviderItems.id })
            .from(financeProviderItems)
            .where(eq(financeProviderItems.userId, user.id))
        )[0]?.id,
        syncState: "current",
      })
      .returning();
    if (!savings) throw new Error("Missing savings");
    const accounts: string[] = [];
    reader = async (input) => {
      accounts.push(input.accountId);
      return window([]);
    };
    await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await finances.accountRepairs.requestRepair(savings.id, { months: 1 }, context);
    expect((await finances.accountRepairs.runDue(2)).processed).toBe(1);
    const first = accounts[0];
    expect(new Set(accounts)).toEqual(new Set([first]));
    clock = new Date(clock.getTime() + 30_000);
    expect((await finances.accountRepairs.runDue(2)).processed).toBe(0);
    clock = new Date(clock.getTime() + 31_000);
    expect((await finances.accountRepairs.runDue(2)).processed).toBe(1);
    expect(new Set(accounts).size).toBe(2);
    await drain(finances);
  });

  it("lets the old Item rest after a relink retires a repair whose read may still be running", async () => {
    const { account, context, finances, user } = await fixture();
    const [itemX] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, user.id));
    if (!itemX) throw new Error("Missing item");
    const [savings] = await database.db
      .insert(financeAccounts)
      .values({
        userId: user.id,
        provider: "plaid",
        institution: "Fixture Bank",
        name: "Savings",
        kind: "cash",
        currencyCode: "USD",
        status: "connected",
        providerAccountId: "remote-savings",
        providerItemRecordId: itemX.id,
        syncState: "current",
      })
      .returning();
    if (!savings) throw new Error("Missing savings");
    const stale = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    // A worker holds the stale repair's lease and may still be reading Item X.
    const leaseEnd = new Date(clock.getTime() + 5 * 60_000);
    await database.db
      .update(financeAccountRepairs)
      .set({ status: "running", claimId: crypto.randomUUID(), claimExpiresAt: leaseEnd })
      .where(eq(financeAccountRepairs.id, stale.id));
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = itemX;
    const [itemY] = await database.db
      .insert(financeProviderItems)
      .values({ ...copy, providerItemId: `item-y-${user.id}` })
      .returning();
    if (!itemY) throw new Error("Missing item Y");
    await database.db
      .update(financeAccounts)
      .set({ providerItemRecordId: itemY.id })
      .where(eq(financeAccounts.id, account.id));
    await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await finances.accountRepairs.requestRepair(savings.id, { months: 1 }, context);
    const reads: string[] = [];
    reader = async (input) => {
      reads.push(input.accountId);
      return window([]);
    };
    clock = new Date(clock.getTime() + 61_000);
    await finances.accountRepairs.runDue(2);
    expect(reads).not.toContain("remote-savings");
    clock = new Date(leaseEnd.getTime() + 61_000);
    await finances.accountRepairs.runDue(2);
    expect(reads).toContain("remote-savings");
  });

  it("fails with a stated reason when the bank wants a sign-in or nohmi keeps erroring", async () => {
    const { account, context, finances, user } = await fixture();
    reader = async () => window([], "unavailable", "reconnect_required", 0);
    const signIn = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await finances.accountRepairs.runDue();
    expect(await finances.accountRepairs.getRepair(user.id, signIn.id)).toMatchObject({
      status: "failed",
      failure: { code: "bank_reconnect_required", message: expect.stringMatching(/sign in/u) },
    });

    // An unexpected failure outside the bank read counts as an attempt instead of stranding it.
    reader = async () => null as unknown as PlaidTransactionWindow;
    clock = new Date(clock.getTime() + 61_000);
    const broken = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await finances.accountRepairs.runDue();
    expect(await finances.accountRepairs.getRepair(user.id, broken.id)).toMatchObject({
      status: "running",
      failure: null,
    });
    for (let pass = 0; pass < 6; pass += 1) {
      clock = new Date(clock.getTime() + 60 * 60_000);
      await finances.accountRepairs.runDue();
    }
    expect(await finances.accountRepairs.getRepair(user.id, broken.id)).toMatchObject({
      status: "failed",
      failure: { code: "repair_error" },
    });
  });

  it("does not resurrect a bank-removed row, expires old previews, and never re-asks a resolved question", async () => {
    const { account, context, finances, insert, user } = await fixture();
    const changed = await insert({
      providerTransactionId: "changed",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-12",
      amount: 999,
    });
    reader = async (input) =>
      window(
        [remote("changed", "2026-02-12", 10), remote("new-posted", "2026-02-14", 5)].filter(
          (row) => row.date >= input.startDate && row.date <= input.endDate,
        ),
      );
    const first = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, first.id);
    expect(preview.previewExpiresAt).toBe(
      new Date(Date.parse(preview.completedAt as string) + 86_400_000).toISOString(),
    );
    // The bank removed the new row after the preview: sync retired it and cleared its key.
    await database.db.insert(financeProviderEvidenceRows).values({
      accountId: account.id,
      amount: 500,
      direction: "expense",
      merchant: "Removed",
      transactionDate: "2026-02-14",
      userId: user.id,
      providerTransactionId: null,
      providerRemoval: {
        removedAt: clock.toISOString(),
        providerTransactionId: "new-posted",
        receipts: [],
      },
    });
    const applied = await finances.accountRepairs.applyRepair(
      first.id,
      { revision: preview.revision as string, idempotencyKey: "tombstone" },
      context,
    );
    expect(applied.result).toMatchObject({ added: 0, skippedChanged: 1, reviewItems: 1 });
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, user.id),
            eq(financeTransactions.providerTransactionId, "new-posted"),
          ),
        ),
    ).toEqual([]);

    // The person settles the question; a later repair finds the same difference but stays quiet.
    await database.db
      .update(financeReviewCases)
      .set({ status: "resolved", resolution: { action: "keep" }, resolvedAt: clock })
      .where(eq(financeReviewCases.transactionId, changed.id));
    const second = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    const diagnostics = createFinanceDiagnosticsService({ db: database.db, now });
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([
      expect.objectContaining({ accountId: account.id, reason: "repair_running" }),
    ]);
    await drain(finances);
    const again = await finances.accountRepairs.getRepair(user.id, second.id);
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([
      expect.objectContaining({ accountId: account.id, reason: "repair_ready" }),
    ]);
    expect(again.findings.conflicts).toEqual([
      expect.objectContaining({ transactionId: changed.id }),
    ]);

    // A preview left for more than a day must be read again before it can be applied.
    clock = new Date(clock.getTime() + 86_400_000 + 1_000);
    await expect(
      finances.accountRepairs.applyRepair(
        second.id,
        { revision: again.revision as string, idempotencyKey: "expired" },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/day old/u) });
    expect(await diagnostics.repairSuggestions(user.id)).toEqual([]);
    clock = new Date(clock.getTime() - 86_400_000);
    const reapplied = await finances.accountRepairs.applyRepair(
      second.id,
      { revision: again.revision as string, idempotencyKey: "fresh" },
      context,
    );
    expect(reapplied.result).toMatchObject({ reviewItems: 0 });
    const reviews = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, changed.id));
    expect(reviews.map((review) => review.status)).toEqual(["resolved"]);
  });

  it("leaves a posted row to ordinary sync once its pending predecessor reaches the ledger", async () => {
    const { account, context, finances, insert, user } = await fixture();
    reader = async (input) =>
      window(
        [
          remote("posted-late", "2026-02-14", 7, { pendingTransactionId: "pending-late" }),
          remote("posted-alone", "2026-02-15", 8, { pendingTransactionId: "pending-alone" }),
        ].filter((row) => row.date >= input.startDate && row.date <= input.endDate),
      );
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(preview.findings.missing.map((item) => item.pendingTransactionId).sort()).toEqual([
      "pending-alone",
      "pending-late",
    ]);
    // Ordinary sync saved the pending purchase after the preview; it will move it to posted.
    await insert({
      providerTransactionId: "pending-late",
      pending: true,
      amount: 700,
      transactionDate: "2026-02-13",
    });
    const applied = await finances.accountRepairs.applyRepair(
      repair.id,
      { revision: preview.revision as string, idempotencyKey: "predecessor" },
      context,
    );
    expect(applied.result).toMatchObject({ added: 1, skippedChanged: 1 });
    const rows = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.userId, user.id));
    expect(
      rows.map((row) => [row.providerTransactionId, row.pendingTransactionId, row.pending]).sort(),
    ).toEqual([
      ["pending-late", null, true],
      ["posted-alone", "pending-alone", false],
    ]);
  });

  it("never mixes or applies evidence across a relink to another Plaid Item", async () => {
    const { account, context, finances, principal, user } = await fixture();
    const provider = createFinanceProviderItemService({ db: database.db, encryptionKey, now });
    const relink = (itemId: string) =>
      provider.upsertConnection({
        accessToken: "synthetic-token-2",
        accounts: [
          {
            accountId: "remote-checking",
            balanceCurrent: 100,
            currencyCode: "USD",
            mask: "4321",
            name: "Everyday Checking",
            officialName: null,
            type: "depository",
            subtype: "checking",
          },
        ],
        context: { principal, requestId: `relink-${itemId}` },
        institution: "Fixture Bank",
        itemId,
      });
    reader = async (input) =>
      window(
        [remote("posted-new", "2026-02-14", 5)].filter(
          (row) => row.date >= input.startDate && row.date <= input.endDate,
        ),
      );

    // A relink after the preview: the preview came from the old Item and cannot be applied.
    const first = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, first.id);
    expect(preview.status).toBe("preview_ready");
    await relink(`item-second-${user.id}`);
    await database.db
      .update(financeAccounts)
      .set({ syncState: "current", lastSyncedAt: clock })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      finances.accountRepairs.applyRepair(
        first.id,
        { revision: preview.revision as string, idempotencyKey: "relinked" },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict", message: expect.stringMatching(/reconnected/u) });
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, user.id)),
    ).toEqual([]);

    // Repair again after a relink, before the worker reached the old job: a new read starts.
    const stale = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await relink(`item-fourth-${user.id}`);
    const fresh = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    expect(fresh.id).not.toBe(stale.id);
    expect(fresh.status).toBe("queued");
    expect(await finances.accountRepairs.getRepair(user.id, stale.id)).toMatchObject({
      status: "failed",
      failure: { code: "account_relinked" },
    });
    await drain(finances);

    // A relink while the repair is reading: the repair stops instead of reading the new Item.
    const second = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await relink(`item-third-${user.id}`);
    const reads: string[] = [];
    reader = async (input) => {
      reads.push(input.startDate);
      return window([]);
    };
    await drain(finances);
    const stopped = await finances.accountRepairs.getRepair(user.id, second.id);
    expect(stopped.status).toBe("failed");
    expect(stopped.failure).toMatchObject({ code: "account_relinked" });
    expect(reads).toEqual([]);
  });

  it("halves a window whose first page is too large and reads a day that still is not as incomplete", async () => {
    const { account, context, finances, user } = await fixture();
    const spans: number[] = [];
    reader = async (input) => {
      const span = (Date.parse(input.endDate) - Date.parse(input.startDate)) / 86_400_000 + 1;
      spans.push(span);
      if (span > 1) return window([], "unavailable", "byte_limit", 0);
      return input.startDate === "2026-02-01"
        ? window([], "unavailable", "byte_limit", 0)
        : window([]);
    };
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(preview.status).toBe("preview_ready");
    expect(spans.slice(0, 4)).toEqual([14, 7, 3, 1]);
    expect(preview.findings.windows.incomplete).toBe(1);
    expect(preview.findings.windows.complete).toBeGreaterThan(0);
  });

  it("stops instead of saving a preview it could not read back", async () => {
    const { account, context, finances, user } = await fixture();
    reader = async (input) => window([remote("odd-date", `${input.startDate}T00:00:00`, 5)]);
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const stopped = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(stopped).toMatchObject({
      status: "failed",
      failure: { code: "repair_error", message: expect.stringMatching(/could not save/u) },
      findings: { missing: [] },
    });
  });

  it("skips a previewed row sync saved first without creating its merchant", async () => {
    const { account, context, finances, insert, user } = await fixture();
    reader = async (input) =>
      window(
        [remote("raced", "2026-02-14", 5, { merchantName: "Preview Only Merchant" })].filter(
          (row) => row.date >= input.startDate && row.date <= input.endDate,
        ),
      );
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    await insert({ providerTransactionId: "raced", merchant: "Synced Name", amount: 500 });
    const applied = await finances.accountRepairs.applyRepair(
      repair.id,
      { revision: preview.revision as string, idempotencyKey: "raced" },
      context,
    );
    expect(applied.result).toMatchObject({ added: 0, skippedChanged: 1 });
    expect(
      await database.db
        .select()
        .from(financeMerchants)
        .where(
          and(
            eq(financeMerchants.userId, user.id),
            eq(financeMerchants.displayName, "Preview Only Merchant"),
          ),
        ),
    ).toEqual([]);
  });

  it("asks again when the bank reports a different difference after one was answered", async () => {
    const { account, context, finances, insert, user } = await fixture();
    const changed = await insert({
      providerTransactionId: "moving",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-12",
      amount: 999,
    });
    let bankAmount = 10;
    reader = async (input) =>
      window(
        [remote("moving", "2026-02-12", bankAmount)].filter(
          (row) => row.date >= input.startDate && row.date <= input.endDate,
        ),
      );
    const runAndApply = async (key: string) => {
      const repair = await finances.accountRepairs.requestRepair(
        account.id,
        { months: 1 },
        context,
      );
      await drain(finances);
      const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
      return finances.accountRepairs.applyRepair(
        repair.id,
        { revision: preview.revision as string, idempotencyKey: key },
        context,
      );
    };
    expect((await runAndApply("first")).result).toMatchObject({ reviewItems: 1 });
    await database.db
      .update(financeReviewCases)
      .set({ status: "resolved", resolution: { action: "keep" }, resolvedAt: clock })
      .where(eq(financeReviewCases.transactionId, changed.id));
    expect((await runAndApply("same")).result).toMatchObject({ reviewItems: 0 });
    bankAmount = 11;
    expect((await runAndApply("different")).result).toMatchObject({ reviewItems: 1 });
  });

  it("opens no review for a row the bank removed after the preview", async () => {
    const { account, context, finances, insert, user } = await fixture();
    const gone = await insert({
      providerTransactionId: "gone-later",
      providerDirection: "expense",
      currencyCode: "USD",
      transactionDate: "2026-02-13",
    });
    reader = async () => window([]);
    const repair = await finances.accountRepairs.requestRepair(account.id, { months: 1 }, context);
    await drain(finances);
    const preview = await finances.accountRepairs.getRepair(user.id, repair.id);
    expect(preview.findings.notReturned).toEqual([
      expect.objectContaining({ transactionId: gone.id }),
    ]);
    // Sync retires the row between preview and apply, the way provider removal does.
    await database.db
      .update(financeProviderEvidenceRows)
      .set({
        providerTransactionId: null,
        providerRemoval: {
          removedAt: clock.toISOString(),
          providerTransactionId: "gone-later",
          receipts: [],
        },
      })
      .where(eq(financeProviderEvidenceRows.id, gone.id));
    const applied = await finances.accountRepairs.applyRepair(
      repair.id,
      { revision: preview.revision as string, idempotencyKey: "removed-review" },
      context,
    );
    expect(applied.result).toMatchObject({ reviewItems: 0 });
    expect(
      await database.db
        .select()
        .from(financeReviewCases)
        .where(eq(financeReviewCases.transactionId, gone.id)),
    ).toEqual([]);
  });

  it("counts never-synced debt and names a stopped run by its saved error", async () => {
    const { account, user } = await fixture();
    const diagnostics = createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({ details: { accounts: { items: [] } }, freshness: { blockers: [] } }) as never,
    });
    const [item] = await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: null })
      .where(eq(financeProviderItems.userId, user.id))
      .returning();
    await database.db.insert(financeAccounts).values({
      userId: user.id,
      provider: "plaid",
      institution: "Fixture Bank",
      name: "Card",
      kind: "debt",
      includeInPlanning: true,
      balance: -2500,
      currencyCode: "USD",
      status: "connected",
      providerAccountId: "remote-card",
      providerItemRecordId: item?.id,
      syncState: "current",
    });
    const stale = await diagnostics.staleBalances(user.id, 3);
    expect(stale.accounts.map((entry) => entry.reason)).toEqual(["never_synced", "never_synced"]);
    expect(stale.affected).toMatchObject({ assets: 100, debt: 25 });
    expect(stale.accounts.map((entry) => entry.accountId)).toContain(account.id);

    const [run] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        userId: user.id,
        domain: "finances",
        scope: { type: "all_outstanding" },
        status: "blocked",
        rulebookVersion: "test",
        lastSafeError: { code: "finance_canonical_evidence_changed", message: "Changed." },
      } as typeof workspaceMaintenanceRuns.$inferInsert)
      .returning();
    expect((await diagnostics.explainUpkeep(user.id)).blockers).toContainEqual(
      expect.objectContaining({
        code: "finance_canonical_evidence_changed",
        message: expect.stringMatching(/Starting upkeep again/u),
      }),
    );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ lastSafeError: null } as never)
      .where(eq(workspaceMaintenanceRuns.id, run?.id as string));
    expect((await diagnostics.explainUpkeep(user.id)).blockers).toContainEqual(
      expect.objectContaining({
        code: "finance_maintenance_blocked",
        message: "The last upkeep run stopped before finishing.",
      }),
    );
  });

  it("keeps every repair and diagnosis route inside the signed-in owner's data", async () => {
    const owner = await fixture();
    const stranger = await fixture();
    await owner.insert({ providerTransactionId: "owner-only", transactionDate: "2025-06-01" });
    reader = async () => window([]);
    const repair = await owner.finances.accountRepairs.requestRepair(
      owner.account.id,
      { months: 1 },
      owner.context,
    );
    await drain(owner.finances);
    const preview = await owner.finances.accountRepairs.getRepair(owner.user.id, repair.id);
    const diagnostics = createFinanceDiagnosticsService({
      db: database.db,
      now,
      getFinanceStatus: async () =>
        ({ details: { accounts: { items: [] } }, freshness: { blockers: [] } }) as never,
    });
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("principal", stranger.principal);
      c.set("requestId", "isolation");
      await next();
    });
    app.onError(errorResponse);
    registerFinanceRepairRoutes({
      app,
      db: database.db,
      diagnostics,
      financeContext: async () => stranger.context,
      repairs: stranger.finances.accountRepairs,
    });
    const send = (path: string, body?: unknown) =>
      app.request(
        path,
        body === undefined
          ? {}
          : {
              method: "POST",
              body: JSON.stringify(body),
              headers: { "content-type": "application/json" },
            },
      );

    expect((await send(`/v1/finances/accounts/${owner.account.id}/repair`, {})).status).toBe(404);
    expect(await (await send(`/v1/finances/accounts/${owner.account.id}/repair`)).json()).toEqual({
      repair: null,
    });
    expect((await send(`/v1/finances/repairs/${repair.id}`)).status).toBe(404);
    for (const path of [
      `/v1/finances/accounts/${owner.account.id}/repair`,
      `/v1/finances/repairs/${repair.id}`,
    ])
      expect((await send(path)).headers.get("Cache-Control")).toBe("no-store");
    expect(
      (
        await send(`/v1/finances/repairs/${repair.id}/apply`, {
          revision: preview.revision,
          idempotencyKey: "stranger",
        })
      ).status,
    ).toBe(404);
    expect(await owner.finances.accountRepairs.getRepair(owner.user.id, repair.id)).toMatchObject({
      status: "preview_ready",
    });

    const owned = JSON.stringify(owner.account.id);
    for (const path of [
      "upkeep",
      "leftover-accounts",
      "missing-source-facts",
      "stale-balances?thresholdDays=1",
      "connections",
    ]) {
      const response = await send(`/v1/finances/diagnostics/${path}`);
      expect(response.status, path).toBe(200);
      expect(await response.text(), path).not.toContain(owned.slice(1, -1));
    }
    expect(await diagnostics.repairSuggestions(stranger.user.id)).toEqual([]);
    expect(
      (await diagnostics.missingSourceFacts(owner.user.id)).accounts.map(
        (entry) => entry.accountId,
      ),
    ).toEqual([owner.account.id]);
  });
});
