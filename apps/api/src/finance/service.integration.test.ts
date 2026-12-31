import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { createPlaidConnector } from "@personal-os/connectors";
import {
  accessTokens,
  attentionItems,
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  domainProfileApprovals,
  domainProfiles,
  executionPolicySettings,
  financeAccountConnections,
  financeAccountGaps,
  financeAccounts,
  financeAgentActionReviews,
  financeAlerts,
  financeBudgetPlans,
  financeBudgets,
  financeCategories,
  financeClassificationDecisions,
  financeIncomeStreams,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeMerchants,
  financeMutationRecords,
  financePeriodReviews,
  financePlaidLinkIntents,
  financeProfiles,
  financeProfileVersions,
  financeProviderItems,
  financeRecurringObligations,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeSetupBackfillState,
  financeTransactionAllocations,
  financeTransactionRelationships,
  financeTransactionRevisions,
  financeTransactions,
  goals,
  mailThreads,
  migrateDatabase,
  sessions,
  users,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  currentMigrations,
  historicalMigrations,
  historicalUsers,
} from "@personal-os/database/historical-migrations.fixture";
import { financeProviderSourceAdmissionResultSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { createExecutionPolicyService } from "../agents/execution-policy-service.js";
import { createMailService } from "../mail/service.js";
import { decryptJson, encryptJson, hashToken } from "../security.js";
import { migrationsWithout } from "../test-migrations.js";
import type { Principal } from "../types.js";
import { createFinanceAccountService } from "./account-service.js";
import { financeActionFingerprint, stableFinanceActionInput } from "./action-identity.js";
import { createFinanceActionService } from "./action-service.js";
import { createFinanceConnectionHandoffService } from "./connection-handoff-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { retireLedgerEvents } from "./ledger-relationships.js";
import { reviewedLegs } from "./link-evidence.test-support.js";
import { issueDirectLinkIntent } from "./plaid-link-intent.js";
import { providerHistoryGaps } from "./provider-history-gaps.js";
import { createFinanceProviderItemService } from "./provider-item-service.js";
import { financeCsvImportErrorMessage } from "./service/support.js";
import { createFinanceService } from "./service.js";
import { createFinanceStatusService } from "./status-service.js";
import { lockFinanceTransactionRevision } from "./transaction-revision-lock.js";

const now = new Date("2026-07-19T12:00:00.000Z");
const key = Buffer.alloc(32, 3).toString("base64");

function financePrincipal(userId: string): Principal {
  return {
    sessionId: userId,
    actorId: userId,
    actorType: "user",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

function financeAgentPrincipal(userId: string): Principal {
  return {
    actorId: crypto.randomUUID(),
    actorType: "agent",
    scopes: new Set(["finances:read", "finances:write"]),
    userId,
  };
}

async function waitForLockWaiters(pool: DatabaseClient["pool"], expected: number) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query<{ count: string }>(`
      SELECT count(*)::text AS count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND wait_event_type = 'Lock'
        AND (
          query LIKE '%finance_%'
          OR query LIKE '%workspace_maintenance_runs%'
          OR query LIKE '%pg_advisory_xact_lock%'
        )
        AND query NOT LIKE '%pg_stat_activity%'
    `);
    if (Number(result.rows[0]?.count ?? 0) >= expected) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error(`Expected at least ${expected} database lock waiter(s).`);
}

async function waitForPostgresSleep(pool: DatabaseClient["pool"]) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await pool.query<{ count: string }>(`
      SELECT count(*)::text AS count
      FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event = 'PgSleep'
    `);
    if (Number(result.rows[0]?.count ?? 0) > 0) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 20));
  }
  throw new Error("Expected the first Finance budget plan write to reach its test barrier.");
}

// Existing ingestion fixtures mint the public token named by each direct
// intent. Attribution tests below use Plaid's real /link/token/get parser.
async function directResults(linkToken: string) {
  if (!linkToken.startsWith("fixture-link-")) throw new Error("Unknown test Link");
  return { publicTokens: [linkToken.slice("fixture-link-".length)] };
}
function directPlaidConnector(options: Parameters<typeof createPlaidConnector>[0]) {
  return { ...createPlaidConnector(options), getHostedLinkResult: directResults };
}

function plaidFetch(): typeof globalThis.fetch {
  let exchangeCall = 0;
  let syncCall = 0;
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestUrl =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const path = new URL(requestUrl).pathname;
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (path === "/link/token/create") {
      expect(body.link_customization_name).toBe("default");
      return Response.json({
        link_token: "link-token",
        hosted_link_url: "https://secure.plaid.com/hl/fixture",
        expiration: "2026-07-19T12:30:00.000Z",
      });
    }
    if (path === "/item/public_token/exchange") {
      expect(body.public_token).toMatch(/^public-token(?:-|$)/);
      exchangeCall += 1;
      return Response.json(
        exchangeCall === 1
          ? { access_token: "access-token", item_id: "item-1" }
          : { access_token: "replacement-access-token", item_id: "item-2" },
      );
    }
    if (path === "/accounts/get") {
      return Response.json({
        accounts: [
          {
            account_id: "plaid-account-1",
            balances: { current: 91.25, iso_currency_code: "USD" },
            name: "Checking",
            official_name: null,
            subtype: "checking",
            type: "depository",
          },
          {
            account_id: "plaid-account-2",
            balances: { current: null, iso_currency_code: "USD" },
            name: "Savings",
            official_name: "High Yield Savings",
            subtype: "savings",
            type: "depository",
          },
        ],
      });
    }
    if (path === "/transactions/sync") {
      syncCall += 1;
      expect(body.access_token).toBe("access-token");
      expect(body.account_id).toBeUndefined();
      return Response.json(
        syncCall === 1
          ? {
              added: [
                {
                  account_id: "plaid-account-1",
                  amount: 20,
                  date: "2026-07-19",
                  iso_currency_code: "USD",
                  merchant_name: "Acme Bookstore",
                  name: "ACME BOOKSTORE",
                  pending: true,
                  personal_finance_category: {
                    confidence_level: "HIGH",
                    detailed: "FOOD_AND_DRINK_GROCERIES",
                    primary: "FOOD_AND_DRINK",
                  },
                  transaction_id: "pending-txn-1",
                },
                {
                  account_id: "plaid-account-1",
                  amount: -50,
                  date: "2026-07-18",
                  merchant_name: null,
                  name: "Payroll",
                  personal_finance_category: null,
                  transaction_id: "txn-2",
                },
              ],
              has_more: true,
              modified: [],
              next_cursor: "cursor-1",
              removed: [],
            }
          : syncCall === 2
            ? {
                added: [],
                has_more: false,
                modified: [
                  {
                    account_id: "plaid-account-1",
                    amount: 22,
                    date: "2026-07-19",
                    iso_currency_code: "USD",
                    merchant_name: "Trader Joe's",
                    name: "TRADER JOE'S",
                    pending: true,
                    personal_finance_category: {
                      confidence_level: "VERY_HIGH",
                      detailed: "FOOD_AND_DRINK_GROCERIES",
                      primary: "FOOD_AND_DRINK",
                    },
                    transaction_id: "pending-txn-1",
                  },
                ],
                next_cursor: "cursor-2",
                removed: [{ transaction_id: "txn-2" }],
              }
            : syncCall === 3
              ? {
                  added: [
                    {
                      account_id: "plaid-account-1",
                      amount: -40,
                      date: "2026-07-20",
                      merchant_name: "Incoming transfer",
                      name: "INCOMING TRANSFER",
                      personal_finance_category: {
                        confidence_level: "VERY_HIGH",
                        detailed: "TRANSFER_IN_ACCOUNT_TRANSFER",
                        primary: "TRANSFER_IN",
                      },
                      transaction_id: "txn-transfer-in",
                    },
                    {
                      account_id: "plaid-account-1",
                      amount: 35,
                      date: "2026-07-20",
                      merchant_name: "Outgoing transfer",
                      name: "OUTGOING TRANSFER",
                      personal_finance_category: {
                        confidence_level: "VERY_HIGH",
                        detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
                        primary: "TRANSFER_OUT",
                      },
                      transaction_id: "txn-transfer-out",
                    },
                    {
                      account_id: "plaid-account-1",
                      amount: 60,
                      date: "2026-07-20",
                      iso_currency_code: "USD",
                      merchant_name: "Transfer to SoFi Vault",
                      name: "TRANSFER TO SOFI VAULT",
                      personal_finance_category: null,
                      transaction_id: "txn-late-transfer",
                    },
                  ],
                  has_more: true,
                  modified: [],
                  next_cursor: "cursor-2-removed",
                  removed: [{ transaction_id: "pending-txn-1" }],
                }
              : syncCall === 4
                ? {
                    added: [
                      {
                        account_id: "plaid-account-1",
                        amount: 22,
                        date: "2026-07-19",
                        merchant_name: "Trader Joe's",
                        name: "TRADER JOE'S",
                        pending: false,
                        pending_transaction_id: "pending-txn-1",
                        personal_finance_category: {
                          confidence_level: "VERY_HIGH",
                          detailed: "FOOD_AND_DRINK_GROCERIES",
                          primary: "FOOD_AND_DRINK",
                        },
                        transaction_id: "txn-1",
                      },
                    ],
                    has_more: false,
                    modified: [],
                    next_cursor: "cursor-3",
                    removed: [],
                  }
                : {
                    added: [
                      {
                        account_id: "plaid-account-2",
                        amount: -60,
                        date: "2026-07-21",
                        merchant_name: "Payment thank you",
                        name: "PAYMENT THANK YOU",
                        personal_finance_category: {
                          confidence_level: "VERY_HIGH",
                          detailed: "GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE",
                          primary: "GENERAL_MERCHANDISE",
                        },
                        transaction_id: "txn-late-counterpart",
                      },
                    ],
                    has_more: false,
                    modified: [
                      {
                        account_id: "plaid-account-1",
                        amount: -30,
                        date: "2026-07-21",
                        merchant_name: "Trader Joe's",
                        name: "TRADER JOE'S",
                        pending: false,
                        personal_finance_category: {
                          confidence_level: "LOW",
                          detailed: "GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE",
                          primary: "GENERAL_MERCHANDISE",
                        },
                        transaction_id: "txn-1",
                      },
                      {
                        account_id: "plaid-account-1",
                        amount: -40,
                        date: "2026-07-21",
                        merchant_name: "Incoming transfer renamed",
                        name: "INCOMING TRANSFER RENAMED",
                        pending: false,
                        personal_finance_category: {
                          confidence_level: "VERY_HIGH",
                          detailed: "TRANSFER_IN_ACCOUNT_TRANSFER",
                          primary: "TRANSFER_IN",
                        },
                        transaction_id: "txn-transfer-in",
                      },
                      {
                        account_id: "plaid-account-1",
                        amount: 35,
                        date: "2026-07-21",
                        merchant_name: "Outgoing transfer renamed",
                        name: "OUTGOING TRANSFER RENAMED",
                        pending: false,
                        personal_finance_category: {
                          confidence_level: "VERY_HIGH",
                          detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
                          primary: "TRANSFER_OUT",
                        },
                        transaction_id: "txn-transfer-out",
                      },
                    ],
                    next_cursor: "cursor-4",
                    removed: [],
                  },
      );
    }
    return Response.json({ error_message: "Unexpected Plaid path" }, { status: 400 });
  });
}

describe.sequential("finance service", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  async function signInForBank(principal: Principal) {
    await database.db
      .insert(sessions)
      .values({
        id: principal.sessionId ?? principal.userId,
        userId: principal.userId,
        tokenHash: crypto.randomUUID(),
        expiresAt: new Date("2032-01-01"),
      })
      .onConflictDoNothing();
    return principal;
  }
  async function directIntent(principal: Principal, publicToken: string) {
    return issueDirectLinkIntent(
      database.db,
      await signInForBank(principal),
      now,
      `fixture-link-${publicToken}`,
      key,
    );
  }

  // These persistence tests exercise the semantic writer inside the already-reviewed
  // transaction. Public review/revision/replay behavior is covered by action-service tests.
  function reviewedSetBudgetPlan(
    service: ReturnType<typeof createFinanceService>,
    input: Parameters<typeof service.setBudgetPlan>[0],
    context: Parameters<typeof service.setBudgetPlan>[1],
  ) {
    return database.db.transaction((tx) =>
      service.setBudgetPlan(
        input,
        {
          ...context,
          financeBudgetApproval: {
            principal: context.principal,
            reviewId: context.requestId,
            fingerprint: financeActionFingerprint("budget_plan", input),
          },
        },
        tx,
      ),
    );
  }
  function reviewedCreateBudget(
    service: ReturnType<typeof createFinanceService>,
    input: Parameters<typeof service.createBudget>[0],
    context: Parameters<typeof service.createBudget>[1],
  ) {
    return database.db.transaction((tx) =>
      service.createBudget(
        input,
        {
          ...context,
          financeBudgetApproval: {
            principal: context.principal,
            reviewId: context.requestId,
            fingerprint: financeActionFingerprint("budget_plan", input),
          },
        },
        tx,
      ),
    );
  }
  let userId: string;

  it("keeps import errors useful even for non-Error throws", () => {
    expect(financeCsvImportErrorMessage(new Error("Malformed export"))).toBe("Malformed export");
    expect(financeCsvImportErrorMessage("malformed export")).toBe("The CSV could not be imported.");
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    const migrationsFolder = historicalMigrations();
    const legacyMigrations = await migrationsWithout(migrationsFolder, "nohmi-finance-legacy-", [
      "0041_domain_profile_approvals",
      "0042_finance_provider_direction",
      "0043_finance_setup_backfill_state",
      "0044_durable_mail_rule_work",
      "0045_mail_calendar_commitment_intake",
      "0046_mail_calendar_account_hint",
      "0047_icloud_uidvalidity_identity",
      "0048_connector_sync_generation",
      "0049_attention_item_versions",
      "0050_connector_sync_health",
      "0051_connector_authorization_attempts",
      "0052_connector_notifications",
      "0053_oauth_states_expiry_index",
      "0054_agent_access_work_item_snapshots",
      "0055_task_organization",
      "0055_finance_sync_health",
      "0056_workspace_maintenance_runs",
      "0057_finance_currency_evidence",
      "0058_finance_provider_items",
      "0059_task_organization_reconciliation",
      "0059_finance_automation_settings",
      "0060_finance_agent_action_reviews",
      "0061_finance_transaction_allocations",
      // 0062 has a deliberate FK dependency on the allocation table and is
      // applied with the current chain during this legacy-upgrade test.
      "0062_finance_reimbursements",
      // Candidate storage depends on the maintenance-run migration omitted
      // by this legacy schema fixture.
      "0063_finance_maintenance_candidates",
      "0064_finance_ledger_challenges",
      "0065_finance_period_reviews",
      "0066_finance_plan_versions",
      "0067_finance_ledger_protocol",
      "0068_finance_mutation_leases",
      "0069_finance_legacy_budget_backfill",
      "0070_calendar_stewardship_foundations",
      "0071_calendar_event_links",
      "0072_finance_parallel_migration_reconciliation",
      "0073_task_organization_reconciliation",
      "0072_finance_account_semantics",
      "0072_texting",
      "0073_texting_review_hardening",
      "0073_finance_account_semantics_recovery",
      "0074_finance_budget_buckets",
      "0075_finance_ownership_constraint",
      // The task-list icon migration depends on task organization, which this
      // legacy Finance-upgrade fixture deliberately omits above.
      "0076_task_list_icons",
      "0077_desktop_mail_activity",
      "0073_mail_workspace_stewardship",
      "0078_mail_workspace_stewardship_reconciliation",
      "0079_mail_stewardship_integrity",
      "0080_mail_reply_metadata",
      "0081_finance_legacy_disconnect_repair",
      "0082_finance_maintenance_lineage",
      "0083_global_execution_policy",
      "0084_finance_setup_profile_lineage",
      "0085_finance_context_capture",
      "0086_notification_foundation",
      "0087_finance_budget_policy_management",
      "0088_finance_budget_policy_nonempty_text",
      "0089_finance_contextual_questions",
    ]);
    await migrateDatabase(database.db, legacyMigrations);
    await expect(
      database.pool.query<{ relation: string | null }>(
        "SELECT to_regclass('public.finance_setup_backfill_state')::text AS relation",
      ),
    ).resolves.toMatchObject({ rows: [{ relation: null }] });
    const [upgradeUser] = await database.db
      .insert(historicalUsers)
      .values({
        displayName: "Finance Upgrade",
        email: "finance-upgrade@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!upgradeUser) throw new Error("Finance upgrade fixture user was not created.");
    const legacyAttentionId = crypto.randomUUID();
    await database.pool.query(
      `INSERT INTO attention_items (
        id, user_id, domain, kind, importance, status, title, summary
      ) VALUES ($1, $2, 'finances', 'important', 'normal', 'open', $3, $4)`,
      [
        legacyAttentionId,
        upgradeUser.id,
        "Legacy Finance attention",
        "Existing attention must receive version one.",
      ],
    );
    const [upgradeAccount] = (
      await database.pool.query<{ id: string; name: string }>(
        `INSERT INTO finance_accounts (user_id, institution, name, provider, status)
         VALUES ($1, 'Legacy Bank', 'Legacy checking', 'manual', 'manual')
         RETURNING id, name`,
        [upgradeUser.id],
      )
    ).rows;
    if (!upgradeAccount) throw new Error("Finance upgrade fixture account was not created.");
    await database.db.insert(domainProfiles).values({
      categories: [],
      domain: "finances",
      instructions: ["Legacy active guidance without approval provenance."],
      objective: "Legacy objective",
      preferences: {},
      sourceContexts: [
        {
          notes: null,
          purpose: "Legacy spending",
          sourceId: upgradeAccount.id,
          sourceLabel: upgradeAccount.name,
        },
      ],
      status: "active",
      summary: "Legacy active Finance profile",
      userId: upgradeUser.id,
    });
    const [secondUpgradeUser] = await database.db
      .insert(historicalUsers)
      .values({
        displayName: "Second Finance Upgrade",
        email: "finance-upgrade-2@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!secondUpgradeUser) throw new Error("Second Finance upgrade fixture was not created.");
    const [secondUpgradeAccount] = (
      await database.pool.query<{ id: string; name: string }>(
        `INSERT INTO finance_accounts (user_id, institution, name, provider, status)
         VALUES ($1, 'Second Legacy Bank', 'Second legacy checking', 'manual', 'manual')
         RETURNING id, name`,
        [secondUpgradeUser.id],
      )
    ).rows;
    if (!secondUpgradeAccount) throw new Error("Second Finance upgrade account was not created.");
    await database.pool.query(
      `INSERT INTO finance_accounts (
         user_id, institution, name, provider, status, provider_account_id, last_synced_at
       ) VALUES
         ($1, 'Fresh Legacy Plaid', 'Fresh connected account', 'plaid', 'connected', 'fresh-legacy', CURRENT_TIMESTAMP - INTERVAL '1 hour'),
         ($1, 'Stale Legacy Plaid', 'Stale connected account', 'plaid', 'connected', 'stale-legacy', CURRENT_TIMESTAMP - INTERVAL '25 hours')`,
      [upgradeUser.id],
    );
    const [secondUpgradeProfile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "finances",
        instructions: ["Second legacy active guidance."],
        objective: "Second legacy objective",
        preferences: {},
        sourceContexts: [
          {
            notes: null,
            purpose: "Second legacy spending",
            sourceId: secondUpgradeAccount.id,
            sourceLabel: secondUpgradeAccount.name,
          },
        ],
        status: "active",
        summary: "Second legacy active Finance profile",
        userId: secondUpgradeUser.id,
      })
      .returning();
    if (!secondUpgradeProfile) {
      throw new Error("Second Finance upgrade profile was not created.");
    }
    const [legacyPostedTransaction] = (
      await database.pool.query<{ id: string }>(
        `INSERT INTO finance_transactions (
          user_id, account_id, provider_transaction_id, merchant, amount_cents,
          direction, transaction_date, category, category_source,
          category_decided_at, needs_review, pending
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id`,
        [
          upgradeUser.id,
          upgradeAccount.id,
          "legacy-provider-transaction",
          "Legacy provider purchase",
          4200,
          "expense",
          "2026-07-01",
          "Shopping",
          "user",
          new Date("2026-07-01T12:00:00.000Z"),
          false,
          false,
        ],
      )
    ).rows;
    if (!legacyPostedTransaction) {
      throw new Error("Legacy posted transaction fixture was not created.");
    }
    const [legacyManualTransaction] = (
      await database.pool.query<{ id: string }>(
        `INSERT INTO finance_transactions (
          user_id, account_id, merchant, amount_cents, direction,
          transaction_date, category, category_source, category_decided_at,
          needs_review, pending
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING id`,
        [
          upgradeUser.id,
          upgradeAccount.id,
          "Legacy manual purchase",
          1800,
          "expense",
          "2026-07-02",
          "Dining",
          "user",
          new Date("2026-07-02T12:00:00.000Z"),
          false,
          false,
        ],
      )
    ).rows;
    if (!legacyManualTransaction) {
      throw new Error("Legacy manual transaction fixture was not created.");
    }
    await migrateDatabase(database.db, migrationsFolder);
    await migrateDatabase(database.db, currentMigrations());
    await expect(
      database.pool.query<{
        name: string;
        next_sync_at: Date | null;
        sync_state: string;
      }>(
        `SELECT name, next_sync_at, sync_state
         FROM finance_accounts
         WHERE user_id = $1
         ORDER BY name`,
        [upgradeUser.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          name: "Fresh connected account",
          next_sync_at: null,
          sync_state: "stale",
        },
        { name: "Legacy checking", next_sync_at: null, sync_state: "stale" },
        {
          name: "Stale connected account",
          next_sync_at: null,
          sync_state: "stale",
        },
      ],
    });
    const initializationLogs = vi.fn();
    const upgradeService = createFinanceService({
      db: database.db,
      log: initializationLogs,
      now: () => now,
    });
    const interruptedInitialization = await database.pool.connect();
    let firstInitializationPass!: Awaited<ReturnType<typeof upgradeService.initializeSyncHealth>>;
    try {
      await interruptedInitialization.query("BEGIN");
      await interruptedInitialization.query(
        "SELECT id FROM finance_accounts WHERE id = $1 FOR UPDATE",
        [upgradeAccount.id],
      );
      firstInitializationPass = await upgradeService.initializeSyncHealth(2);
    } finally {
      await interruptedInitialization.query("ROLLBACK");
      interruptedInitialization.release();
    }
    expect(firstInitializationPass).toMatchObject({
      complete: false,
      initialized: 1,
    });
    await expect(
      database.pool.query<{ initialized: string }>(
        `SELECT count(*)::text AS initialized
         FROM finance_accounts
         WHERE (provider = 'manual' AND sync_state = 'current')
            OR (provider = 'plaid' AND next_sync_at IS NOT NULL)`,
      ),
    ).resolves.toMatchObject({ rows: [{ initialized: "1" }] });
    const restartedSyncHealthService = createFinanceService({
      db: database.db,
      log: initializationLogs,
      now: () => now,
    });
    const initializationPasses = [firstInitializationPass];
    for (let pass = 0; pass < 5; pass += 1) {
      const result = await restartedSyncHealthService.initializeSyncHealth(1);
      initializationPasses.push(result);
      if (result.complete) break;
    }
    expect(initializationPasses.at(-1)).toMatchObject({ complete: true });
    expect(
      initializationPasses.reduce(
        (total, pass) => ({
          initialized: total.initialized + pass.initialized,
          manual: total.manual + pass.manual,
          plaidCurrent: total.plaidCurrent + pass.plaidCurrent,
          plaidDue: total.plaidDue + pass.plaidDue,
        }),
        { initialized: 0, manual: 0, plaidCurrent: 0, plaidDue: 0 },
      ),
    ).toEqual({ initialized: 2, manual: 2, plaidCurrent: 0, plaidDue: 0 });
    await expect(restartedSyncHealthService.initializeSyncHealth(1)).resolves.toEqual({
      complete: true,
      initialized: 0,
      manual: 0,
      plaidCurrent: 0,
      plaidDue: 0,
    });
    await expect(restartedSyncHealthService.syncDuePlaidAccounts()).resolves.toMatchObject({
      attempted: 0,
      failed: 0,
    });
    await database.pool.query(
      `UPDATE finance_accounts
       SET next_sync_at = NOW() + INTERVAL '30 days'
       WHERE user_id = $1 AND provider = 'plaid'`,
      [upgradeUser.id],
    );
    expect(initializationLogs.mock.calls.map(([entry]) => entry)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: "finance_sync_health_initialized",
          initializedAccountCount: expect.any(Number),
        }),
      ]),
    );
    await expect(
      database.pool.query<{ relation: string | null }>(
        "SELECT to_regclass('public.finance_setup_backfill_state')::text AS relation",
      ),
    ).resolves.toMatchObject({ rows: [{ relation: "finance_setup_backfill_state" }] });
    await expect(
      database.db
        .select({ version: attentionItems.version })
        .from(attentionItems)
        .where(eq(attentionItems.id, legacyAttentionId)),
    ).resolves.toEqual([{ version: 1 }]);
    await expect(
      database.db.select().from(domainProfiles).where(eq(domainProfiles.domain, "finances")),
    ).resolves.toEqual([
      expect.objectContaining({ status: "active", version: 1 }),
      expect.objectContaining({ status: "active", version: 1 }),
    ]);
    await database.db.insert(domainProfileApprovals).values({
      approvedAt: new Date("2026-07-18T12:00:00.000Z"),
      approvedByUserId: secondUpgradeUser.id,
      domain: "finances",
      profile: {
        categories: secondUpgradeProfile.categories,
        createdAt: secondUpgradeProfile.createdAt.toISOString(),
        domain: secondUpgradeProfile.domain,
        id: secondUpgradeProfile.id,
        instructions: secondUpgradeProfile.instructions,
        objective: secondUpgradeProfile.objective,
        preferences: secondUpgradeProfile.preferences,
        sourceContexts: secondUpgradeProfile.sourceContexts,
        status: secondUpgradeProfile.status,
        summary: secondUpgradeProfile.summary,
        updatedAt: secondUpgradeProfile.updatedAt.toISOString(),
        version: secondUpgradeProfile.version,
      },
      profileId: secondUpgradeProfile.id,
      profileVersion: secondUpgradeProfile.version,
      userId: secondUpgradeUser.id,
    });
    await database.db
      .update(domainProfiles)
      .set({
        summary: "A newer active revision without signed approval.",
        updatedAt: new Date("2026-07-18T13:00:00.000Z"),
        version: secondUpgradeProfile.version + 1,
      })
      .where(eq(domainProfiles.id, secondUpgradeProfile.id));
    await expect(
      database.db
        .select()
        .from(domainProfileApprovals)
        .where(eq(domainProfileApprovals.userId, upgradeUser.id)),
    ).resolves.toHaveLength(0);
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, upgradeUser.id)),
    ).resolves.toHaveLength(0);
    await expect(
      database.db
        .select({ providerDirection: financeTransactions.providerDirection })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, legacyPostedTransaction.id)),
    ).resolves.toEqual([{ providerDirection: null }]);
    await expect(
      database.db
        .select({ providerDirection: financeTransactions.providerDirection })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, legacyManualTransaction.id)),
    ).resolves.toEqual([{ providerDirection: null }]);
    const syntheticCategories = await upgradeService.listCategories(upgradeUser.id);
    expect(syntheticCategories).toHaveLength(22);
    expect(
      syntheticCategories.every((category) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/.test(category.id),
      ),
    ).toBe(true);
    await expect(upgradeService.listCategories(upgradeUser.id)).resolves.toEqual(
      syntheticCategories,
    );
    const [syntheticProposalCandidate] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: upgradeAccount.id,
        amount: 1_200,
        direction: "expense",
        merchant: "Trader Joe's",
        needsReview: true,
        transactionDate: "2026-07-03",
        userId: upgradeUser.id,
      })
      .returning();
    if (!syntheticProposalCandidate) {
      throw new Error("Synthetic category proposal fixture was not created.");
    }
    const syntheticProposal = (
      await upgradeService.proposeCategorizations(upgradeUser.id, {
        limit: 50,
        review: "needs_review",
        sortBy: "date",
        sortDirection: "desc",
      })
    ).items.find((proposal) => proposal.transaction.id === syntheticProposalCandidate.id);
    expect(syntheticProposal?.suggestedCategory).toEqual(
      syntheticCategories.find((category) => category.slug === "groceries"),
    );
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, upgradeUser.id)),
    ).resolves.toHaveLength(0);
    await expect(upgradeService.getGuidedSetupContext(upgradeUser.id)).resolves.toMatchObject({
      guidance: {
        approvedProfile: null,
        draftProposal: { status: "draft", version: 1 },
      },
    });
    await database.db
      .insert(financeSetupBackfillState)
      .values({ key: "finance_setup_integrity_v1" })
      .onConflictDoNothing();
    const backfillLock = await database.pool.connect();
    try {
      await backfillLock.query("BEGIN");
      await backfillLock.query(
        "SELECT key FROM finance_setup_backfill_state WHERE key = $1 FOR UPDATE",
        ["finance_setup_integrity_v1"],
      );
      await expect(upgradeService.backfillSetupIntegrity(1)).resolves.toMatchObject({
        categoriesInserted: 0,
        claimed: false,
        processed: 0,
        profilesDemoted: 0,
      });
    } finally {
      await backfillLock.query("ROLLBACK");
      backfillLock.release();
    }
    const firstPass = await upgradeService.backfillSetupIntegrity(1);
    expect(firstPass).toMatchObject({
      categoriesInserted: 22,
      claimed: true,
      processed: 2,
      profileRowsScanned: 1,
      profilesDemoted: 1,
      userRowsScanned: 1,
    });
    await expect(
      database.db.select().from(domainProfiles).where(eq(domainProfiles.status, "active")),
    ).resolves.toHaveLength(1);
    const restartedUpgradeService = createFinanceService({ db: database.db, now: () => now });
    const passes = [firstPass];
    for (let pass = 0; pass < 5; pass += 1) {
      const result = await restartedUpgradeService.backfillSetupIntegrity(1);
      passes.push(result);
      if (result.profilesComplete && result.categoriesComplete) break;
    }
    expect(passes.at(-1)).toMatchObject({
      categoriesComplete: true,
      profilesComplete: true,
    });
    expect(passes.reduce((sum, result) => sum + result.profilesDemoted, 0)).toBe(2);
    expect(passes.reduce((sum, result) => sum + result.categoriesInserted, 0)).toBe(44);
    await expect(restartedUpgradeService.backfillSetupIntegrity(1)).resolves.toEqual({
      categoriesComplete: true,
      categoriesInserted: 0,
      claimed: true,
      processed: 0,
      profileRowsScanned: 0,
      profilesComplete: true,
      profilesDemoted: 0,
      userRowsScanned: 0,
    });
    const repairedProfiles = await database.db
      .select()
      .from(domainProfiles)
      .where(eq(domainProfiles.domain, "finances"));
    expect(repairedProfiles).toHaveLength(2);
    expect(
      repairedProfiles.find((profile) => profile.id === secondUpgradeProfile.id),
    ).toMatchObject({
      status: "draft",
      version: 3,
    });
    expect(
      repairedProfiles.find((profile) => profile.id !== secondUpgradeProfile.id),
    ).toMatchObject({
      status: "draft",
      version: 2,
    });
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(inArray(financeCategories.userId, [upgradeUser.id, secondUpgradeUser.id])),
    ).resolves.toHaveLength(44);
    await rm(legacyMigrations, { force: true, recursive: true });
    const [user] = await database.db
      .insert(users)
      .values({
        displayName: "Finance",
        email: "finance@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  it("keeps review bypass off until a signed-in user explicitly enables it", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const executionPolicy = createExecutionPolicyService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "finance-review-bypass" };

    await expect(service.getAutomationSettings(userId)).resolves.toEqual({
      reviewBypassEnabled: false,
    });
    await expect(
      executionPolicy.update({ expectedVersion: 1, reviewBypassEnabled: true }, context),
    ).resolves.toEqual({ reviewBypassEnabled: true, version: 2 });
    await expect(service.getAutomationSettings(userId)).resolves.toEqual({
      reviewBypassEnabled: true,
    });
    await expect(
      executionPolicy.update({ expectedVersion: 1, reviewBypassEnabled: false }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(service.getGuidedSetupContext(userId)).resolves.toMatchObject({
      humanOnlyActions: ["provider_authorization"],
    });
    await expect(
      database.db
        .select({ reviewBypassEnabled: executionPolicySettings.reviewBypassEnabled })
        .from(executionPolicySettings)
        .where(eq(executionPolicySettings.userId, userId)),
    ).resolves.toEqual([{ reviewBypassEnabled: true }]);
    await expect(
      database.db
        .select({ action: auditEvents.action, actorType: auditEvents.actorType })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, context.requestId)),
    ).resolves.toEqual([{ action: "execution_policy.review_bypass_updated", actorType: "user" }]);
  });

  it("logs receipt Mail search failures without exposing the error", async () => {
    const [receiptOwner] = await database.db
      .insert(users)
      .values({
        displayName: "Receipt failure owner",
        email: `receipt-failure-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!receiptOwner) throw new Error("Receipt failure owner was not created.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Receipt failure bank",
        name: "Receipt failure account",
        provider: "manual",
        status: "connected",
        userId: receiptOwner.id,
      })
      .returning();
    if (!account) throw new Error("Receipt failure account was not created.");
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 1234,
        currencyCode: "USD",
        direction: "expense",
        merchant: "Amazon",
        transactionDate: "2026-07-19",
        userId: receiptOwner.id,
      })
      .returning();
    if (!transaction) throw new Error("Receipt failure transaction was not created.");
    const userId = receiptOwner.id;
    const db = database.db;
    const [session] = await db
      .insert(sessions)
      .values({
        userId,
        tokenHash: crypto.randomUUID(),
        expiresAt: new Date(now.getTime() + 3600000),
      })
      .returning();
    const [mailbox] = await db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", mailEnabled: true, label: "Receipts" })
      .returning();
    if (!mailbox || !session) throw new Error("Missing receipt fixture");
    const principal: Principal = {
      userId,
      actorType: "user",
      actorId: userId,
      sessionId: session.id,
      scopes: new Set(["mail:read", "finances:read"]),
    };
    const input = { searchMail: true, mailAccountIds: [mailbox.id], windowDays: 7 };
    const logs = vi.fn();
    const service = createFinanceService({
      db: database.db,
      log: logs,
      now: () => now,
      searchReceiptCandidates: async () => {
        throw new Error("private connector failure");
      },
    });

    await expect(service.reviewReceipt(principal, transaction.id, input)).resolves.toMatchObject({
      evidence: { status: "unavailable" },
    });
    expect(logs).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "finance_receipt_mail_search_failed",
        method: "INTERNAL",
        path: "/v1/finances/transactions/receipt-review",
        status: 503,
      }),
    );
    expect(JSON.stringify(logs.mock.calls)).not.toContain("private connector failure");

    const mail = createMailService({
      db,
      now: () => now,
      gateway: {} as never,
      reviewSigningKey: "unused",
    });
    const search = vi.fn(mail.searchReceiptCandidates);
    const review = createFinanceService({
      db,
      now: () => now,
      searchReceiptCandidates: search,
    }).reviewReceipt;
    expect(
      (await review(principal, transaction.id, { ...input, searchMail: false })).evidence.status,
    ).toBe("not_requested");
    await expect(
      review({ ...principal, scopes: new Set(["finances:read"]) }, transaction.id, input),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      review(principal, transaction.id, { ...input, mailAccountIds: [] }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(search).not.toHaveBeenCalled();
    const thread = (amount: string, age: number) => ({
      userId,
      accountId: mailbox.id,
      provider: "google" as const,
      remoteThreadId: crypto.randomUUID(),
      subject: "Private",
      snippet: "Secret",
      bodyText: `Private Amazon receipt ${amount}`,
      from: { name: null, address: "sender@example.org" },
      receivedAt: new Date(now.getTime() - age),
    });
    await db
      .insert(mailThreads)
      .values(
        Array.from({ length: 20 }, (_, i) =>
          thread(
            [
              "USD 12x34",
              "USD 1234",
              "EUR 12.34",
              "12.34",
              "USD 112.34",
              "USD 12.345",
              "USD 12.34,50",
              "1,12.34 USD",
              "1.12.34 USD",
            ][i % 9] ?? "",
            i,
          ),
        ),
      );
    expect((await review(principal, transaction.id, input)).evidence.status).toBe("no_match");
    await db.insert(mailThreads).values(thread("USD 12.34.", 1000));
    const one = await review(principal, transaction.id, input);
    expect(one.evidence).toMatchObject({
      status: "matched",
      nextAction: "review_evidence",
      confidence: 0,
    });
    expect(JSON.stringify(one.evidence)).not.toMatch(/Private|Secret|sender/);
    await db.insert(mailThreads).values(thread("12.34 USD, paid", 2000));
    expect((await review(principal, transaction.id, input)).evidence.status).toBe("conflicting");
    search.mockImplementationOnce(async (...args) => {
      const result = await mail.searchReceiptCandidates(...args);
      await db
        .update(calendarAccounts)
        .set({ mailEnabled: false })
        .where(eq(calendarAccounts.id, mailbox.id));
      return result;
    });
    expect((await review(principal, transaction.id, input)).evidence).toMatchObject({
      status: "mail_disabled",
      matches: [],
    });
    await db
      .update(calendarAccounts)
      .set({ mailEnabled: true })
      .where(eq(calendarAccounts.id, mailbox.id));
    search.mockImplementationOnce(async (...args) => {
      const result = await mail.searchReceiptCandidates(...args);
      await db.delete(sessions).where(eq(sessions.id, session.id));
      return result;
    });
    await expect(review(principal, transaction.id, input)).rejects.toMatchObject({
      code: "forbidden",
    });
  });
  it("withholds a forecast without verified sources while preserving account assumptions", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Vault owner",
        email: "vault-owner@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Vault owner was not created.");
    const account = (
      name: string,
      providerSubtype: string | null,
      balance: number,
      extra: Partial<typeof financeAccounts.$inferInsert> = {},
    ) => ({
      userId: owner.id,
      provider: "plaid" as const,
      status: "connected" as const,
      institution: "SoFi",
      name,
      kind: "cash" as const,
      providerType: "depository" as const,
      providerSubtype,
      providerItemId: "item-sofi",
      ownershipType: "individual" as const,
      ownershipShareBps: 10000,
      providerAccountId: `vault-test-${name}`,
      balance,
      currencyCode: "USD",
      ...extra,
    });
    await database.db
      .insert(financeAccounts)
      .values([
        account("Checking", "checking", 842_534),
        account("Emergency vault", "cash management", 600_000),
        account("Travel vault", "cash management", 125_000),
        account("Savings", "savings", 1_520_000, { providerItemId: "item-discover" }),
        account("Old checking", "checking", 90_000, { includeInPlanning: false }),
        account("Mystery", null, 40_000, { providerItemId: "item-other" }),
      ]);
    const forecast = await createFinanceService({ db: database.db, now: () => now }).getForecast(
      owner.id,
    );
    expect(forecast.safeToSpend).toBeNull();
    expect(forecast.lowestProjectedBalance).toBeNull();
    expect(forecast.spendingAssumptions).toEqual([
      "Mystery is left out of money to spend because its account type is unknown.",
    ]);
  });

  it("keeps gross salary and ineligible deposits out of available monthly money", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Monthly money",
      email: `${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "America/New_York",
    });
    const service = createFinanceService({
      db: database.db,
      now: () => new Date("2026-08-01T02:00:00Z"),
    });
    const [current, excluded] = await database.db
      .insert(financeAccounts)
      .values(
        [true, false].map((includeInPlanning) => ({
          userId,
          includeInPlanning,
          name: "Cash",
          kind: "cash" as const,
          provider: "manual" as const,
          status: "manual" as const,
          institution: "Bank",
          currencyCode: "USD",
          ownershipType: "individual" as const,
          ownershipShareBps: 10000,
        })),
      )
      .returning();
    if (!current || !excluded) throw Error("missing accounts");
    await database.db.insert(financeTransactions).values(
      [
        {},
        { pending: true },
        { accountId: excluded.id },
        { currencyCode: "EUR" },
        { transactionDate: "2026-08-01" },
        { category: "Refund" },
      ].map((fields) => ({
        userId,
        merchant: "Deposit",
        category: "Income",
        accountId: current.id,
        amount: 100000,
        transactionDate: "2026-07-31",
        direction: "income" as const,
        currencyCode: "USD",
        ...fields,
      })),
    );
    await database.db
      .insert(financeProfiles)
      .values({ userId, effectiveDate: "2026-07-01", grossAnnualIncome: 12000000 });
    await database.db
      .insert(financeBudgets)
      .values({ userId, limit: 800000, category: "Plan", month: "2026-07" });
    await expect(service.getWealthSummary(userId)).resolves.toMatchObject({
      monthlyIncome: null,
      monthlyPlanRemaining: null,
      observedAnnualIncome: 1000,
    });
    await database.db
      .insert(financeProfileVersions)
      .values({ userId, version: 1, expectedMonthlyTakeHome: 700000 });
    await expect(service.getWealthSummary(userId)).resolves.toMatchObject({
      monthlyIncome: 7000,
      monthlyPlanRemaining: -1000,
      observedAnnualIncome: 1000,
      statedAnnualIncome: 120000,
    });
  });
  it("atomically replaces an owned budget plan and records only a redacted audit summary", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Budget plan owner",
        email: "budget-plan-owner@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Budget plan owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const categories = await service.listCategories(owner.id);
    const category = categories[0];
    if (!category) throw new Error("Default Finance categories were not seeded.");
    await database.db.insert(financeProfiles).values({
      effectiveDate: "2026-07-01",
      grossAnnualIncome: 5_000_00,
      expectedNetPay: 41000,
      payFrequency: "monthly",
      userId: owner.id,
    });
    const context = { principal: financePrincipal(owner.id), requestId: "budget-plan" };
    const input = {
      allocations: [{ categoryId: category.id, limit: 400 }],
      acknowledgeOverAllocation: false,
      assumptions: ["Income stays stable."],
      goalIds: [],
      month: "2026-07",
      rationale: "Fund essentials first.",
      replace: true,
      scenarioFingerprint: `sha256:${"a".repeat(64)}`,
    };

    await expect(reviewedSetBudgetPlan(service, input, context)).resolves.toEqual(input);
    await expect(
      database.db
        .select({ category: financeBudgets.category, limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(eq(financeBudgets.userId, owner.id)),
    ).resolves.toEqual([{ category: category.name, limit: 40_000 }]);
    await expect(
      database.db
        .select({ after: auditEvents.after })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, context.requestId)),
    ).resolves.toEqual([
      {
        after: expect.objectContaining({
          assumptionsCount: 1,
          rationaleProvided: true,
          scenarioFingerprint: input.scenarioFingerprint,
        }),
      },
    ]);
    await expect(
      reviewedSetBudgetPlan(
        service,
        { ...input, allocations: [{ categoryId: category.id, limit: 6_000 }] },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("keeps budget-plan ownership, durable metadata, and audits atomic and private", async () => {
    const [owner, otherUser] = await database.db
      .insert(users)
      .values([
        {
          displayName: "Budget plan metadata owner",
          email: "budget-plan-metadata-owner@example.com",
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Budget plan metadata other user",
          email: "budget-plan-metadata-other@example.com",
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
      ])
      .returning();
    if (!owner || !otherUser) throw new Error("Fixture users were not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const [category, secondCategory] = await service.listCategories(owner.id);
    const [foreignCategory] = await service.listCategories(otherUser.id);
    if (!category || !secondCategory || !foreignCategory)
      throw new Error("Default Finance categories were not seeded.");
    const [goal, foreignGoal] = await database.db
      .insert(goals)
      .values([
        { title: "Owner goal", userId: owner.id },
        { title: "Foreign goal", userId: otherUser.id },
      ])
      .returning();
    if (!goal || !foreignGoal) throw new Error("Finance goals were not created.");
    const input = {
      acknowledgeOverAllocation: false,
      allocations: [{ categoryId: category.id, limit: 400 }],
      assumptions: ["Income stays stable.", "Housing cost is unchanged."],
      goalIds: [goal.id],
      month: "2026-07",
      rationale: "Fund essentials first.",
      replace: true,
      scenarioFingerprint: `sha256:${"b".repeat(64)}`,
    };
    const context = { principal: financePrincipal(owner.id), requestId: "budget-plan-metadata" };

    await expect(reviewedSetBudgetPlan(service, input, context)).resolves.toEqual(input);
    await expect(
      database.db
        .select({
          assumptions: financeBudgetPlans.assumptions,
          goalIds: financeBudgetPlans.goalIds,
          rationale: financeBudgetPlans.rationale,
          replace: financeBudgetPlans.replace,
          scenarioFingerprint: financeBudgetPlans.scenarioFingerprint,
          version: financeBudgetPlans.version,
        })
        .from(financeBudgetPlans)
        .where(
          and(eq(financeBudgetPlans.userId, owner.id), eq(financeBudgetPlans.month, input.month)),
        ),
    ).resolves.toEqual([
      {
        assumptions: input.assumptions,
        goalIds: input.goalIds,
        rationale: input.rationale,
        replace: input.replace,
        scenarioFingerprint: input.scenarioFingerprint,
        version: 1,
      },
    ]);
    await expect(
      database.db
        .select({ category: financeBudgets.category, limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, owner.id), eq(financeBudgets.month, input.month))),
    ).resolves.toEqual([{ category: category.name, limit: 40_000 }]);
    await expect(
      database.db
        .select({ after: auditEvents.after, before: auditEvents.before })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, context.requestId)),
    ).resolves.toEqual([
      {
        after: expect.objectContaining({
          allocationCount: 1,
          assumptionsCount: 2,
          goalCount: 1,
          month: input.month,
          planVersion: 1,
          rationaleProvided: true,
          scenarioFingerprint: input.scenarioFingerprint,
        }),
        before: {
          allocations: [],
          allocationCount: 0,
          month: input.month,
          priorAllocationCount: 0,
        },
      },
    ]);

    const persistedPlan = await database.db
      .select({ rationale: financeBudgetPlans.rationale, version: financeBudgetPlans.version })
      .from(financeBudgetPlans)
      .where(
        and(eq(financeBudgetPlans.userId, owner.id), eq(financeBudgetPlans.month, input.month)),
      );
    const persistedBudgets = await database.db
      .select({ category: financeBudgets.category, limit: financeBudgets.limit })
      .from(financeBudgets)
      .where(and(eq(financeBudgets.userId, owner.id), eq(financeBudgets.month, input.month)));
    const auditCount = await database.db.$count(auditEvents, eq(auditEvents.userId, owner.id));

    await expect(
      reviewedSetBudgetPlan(
        service,
        { ...input, allocations: [{ categoryId: foreignCategory.id, limit: 100 }] },
        { ...context, requestId: "budget-plan-foreign-category" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      reviewedSetBudgetPlan(
        service,
        { ...input, goalIds: [foreignGoal.id] },
        { ...context, requestId: "budget-plan-foreign-goal" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    await expect(
      database.db
        .select({ rationale: financeBudgetPlans.rationale, version: financeBudgetPlans.version })
        .from(financeBudgetPlans)
        .where(
          and(eq(financeBudgetPlans.userId, owner.id), eq(financeBudgetPlans.month, input.month)),
        ),
    ).resolves.toEqual(persistedPlan);
    await expect(
      database.db
        .select({ category: financeBudgets.category, limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, owner.id), eq(financeBudgets.month, input.month))),
    ).resolves.toEqual(persistedBudgets);
    await expect(database.db.$count(auditEvents, eq(auditEvents.userId, owner.id))).resolves.toBe(
      auditCount,
    );

    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_finance_budget_plan_allocation_for_test() RETURNS trigger AS $$
      BEGIN
        IF NEW.month = '2026-07' AND (
          SELECT count(*) FROM finance_budgets WHERE user_id = NEW.user_id AND month = NEW.month
        ) >= 1 THEN
          RAISE EXCEPTION 'forced Finance budget plan allocation failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_finance_budget_plan_allocation_for_test
      BEFORE INSERT ON finance_budgets
      FOR EACH ROW EXECUTE FUNCTION fail_finance_budget_plan_allocation_for_test();
    `);
    try {
      let allocationFailure: unknown;
      try {
        await reviewedSetBudgetPlan(
          service,
          {
            ...input,
            allocations: [
              { categoryId: category.id, limit: 350 },
              { categoryId: secondCategory.id, limit: 50 },
            ],
            rationale: "Attempt a replacement that will fail midway.",
          },
          { ...context, requestId: "budget-plan-allocation-rollback" },
        );
      } catch (error) {
        allocationFailure = error;
      }
      expect(allocationFailure).toBeInstanceOf(Error);
      expect((allocationFailure as Error & { cause?: Error }).cause?.message).toContain(
        "forced Finance budget plan allocation failure",
      );
    } finally {
      await database.pool.query(`
        DROP TRIGGER IF EXISTS fail_finance_budget_plan_allocation_for_test ON finance_budgets;
        DROP FUNCTION IF EXISTS fail_finance_budget_plan_allocation_for_test();
      `);
    }

    await expect(
      database.db
        .select({ rationale: financeBudgetPlans.rationale, version: financeBudgetPlans.version })
        .from(financeBudgetPlans)
        .where(
          and(eq(financeBudgetPlans.userId, owner.id), eq(financeBudgetPlans.month, input.month)),
        ),
    ).resolves.toEqual(persistedPlan);
    await expect(
      database.db
        .select({ category: financeBudgets.category, limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, owner.id), eq(financeBudgets.month, input.month))),
    ).resolves.toEqual(persistedBudgets);
    await expect(database.db.$count(auditEvents, eq(auditEvents.userId, owner.id))).resolves.toBe(
      auditCount,
    );
  });

  it("serializes concurrent complete budget-plan replacements across disjoint categories", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Concurrent budget plan owner",
        email: "concurrent-budget-plan-owner@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Fixture user was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const [firstCategory, secondCategory] = await service.listCategories(owner.id);
    if (!firstCategory || !secondCategory)
      throw new Error("Default Finance categories were not seeded.");
    const firstPlan = {
      acknowledgeOverAllocation: false,
      allocations: [{ categoryId: firstCategory.id, limit: 250 }],
      assumptions: [],
      goalIds: [],
      month: "2026-10",
      rationale: "First complete plan.",
      replace: true,
      scenarioFingerprint: "finance-race-first",
    };
    const secondPlan = {
      ...firstPlan,
      allocations: [{ categoryId: secondCategory.id, limit: 500 }],
      rationale: "Second complete plan.",
      scenarioFingerprint: "finance-race-second",
    };

    await database.pool.query(`
      CREATE OR REPLACE FUNCTION pause_first_finance_budget_plan_for_test() RETURNS trigger AS $$
      BEGIN
        IF NEW.month = '2026-10' AND NEW.scenario_fingerprint = 'finance-race-first' THEN
          PERFORM pg_sleep(0.25);
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER pause_first_finance_budget_plan_for_test
      AFTER INSERT OR UPDATE ON finance_budget_plans
      FOR EACH ROW EXECUTE FUNCTION pause_first_finance_budget_plan_for_test();
    `);
    let first: ReturnType<ReturnType<typeof createFinanceService>["setBudgetPlan"]> | undefined;
    let second: ReturnType<ReturnType<typeof createFinanceService>["setBudgetPlan"]> | undefined;
    try {
      first = reviewedSetBudgetPlan(service, firstPlan, {
        principal: financePrincipal(owner.id),
        requestId: "concurrent-budget-plan-first",
      });
      void first.catch(() => undefined);
      await waitForPostgresSleep(database.pool);
      second = reviewedSetBudgetPlan(service, secondPlan, {
        principal: financePrincipal(owner.id),
        requestId: "concurrent-budget-plan-second",
      });
      void second.catch(() => undefined);
      await expect(Promise.all([first, second])).resolves.toEqual([firstPlan, secondPlan]);
    } finally {
      await database.pool.query(`
        DROP TRIGGER IF EXISTS pause_first_finance_budget_plan_for_test ON finance_budget_plans;
        DROP FUNCTION IF EXISTS pause_first_finance_budget_plan_for_test();
      `);
      await Promise.allSettled([first, second].filter((value) => value !== undefined));
    }

    await expect(
      database.db
        .select({ category: financeBudgets.category, limit: financeBudgets.limit })
        .from(financeBudgets)
        .where(and(eq(financeBudgets.userId, owner.id), eq(financeBudgets.month, firstPlan.month))),
    ).resolves.toEqual([{ category: secondCategory.name, limit: 50_000 }]);
    await expect(
      database.db
        .select({
          scenarioFingerprint: financeBudgetPlans.scenarioFingerprint,
          version: financeBudgetPlans.version,
        })
        .from(financeBudgetPlans)
        .where(
          and(
            eq(financeBudgetPlans.userId, owner.id),
            eq(financeBudgetPlans.month, firstPlan.month),
          ),
        ),
    ).resolves.toEqual([{ scenarioFingerprint: secondPlan.scenarioFingerprint, version: 2 }]);
  });

  it("derives Finance attention provenance, deduplicates open items, and audits atomically", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const [attentionOwner] = await database.db
      .insert(users)
      .values({
        displayName: "Finance Attention",
        email: "finance-attention@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!attentionOwner) throw new Error("Finance attention user was not created.");
    const context = {
      principal: financeAgentPrincipal(attentionOwner.id),
      requestId: "finance-attention",
    };
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Attention Bank",
        name: "Attention checking",
        provider: "manual",
        status: "manual",
        userId: attentionOwner.id,
      })
      .returning();
    if (!account) throw new Error("Finance attention account was not created.");
    const [financeTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 4_200,
        direction: "expense",
        merchant: "Important merchant",
        needsReview: true,
        transactionDate: "2026-07-19",
        userId: attentionOwner.id,
      })
      .returning();
    if (!financeTransaction) throw new Error("Finance attention transaction was not created.");
    const input = {
      expiresAt: null,
      importance: "high" as const,
      kind: "important" as const,
      occursAt: null,
      summary: "Review the current transaction evidence.",
      title: "Finance transaction needs review",
    };
    const [first, refreshed] = await Promise.all([
      service.upsertAttentionItem(financeTransaction.id, input, context),
      service.upsertAttentionItem(financeTransaction.id, input, context),
    ]);
    expect(first.id).toBe(refreshed.id);
    expect([first.version, refreshed.version].sort()).toEqual([1, 2]);
    expect(refreshed.source).toEqual({
      accountId: account.id,
      provider: "local",
      remoteId: financeTransaction.id,
      revision: financeTransaction.updatedAt.toISOString(),
      sourceType: "finance_transaction",
    });
    await expect(
      database.db
        .select()
        .from(attentionItems)
        .where(eq(attentionItems.relatedEntityId, financeTransaction.id)),
    ).resolves.toHaveLength(1);

    const proposal = (
      await service.proposeCategorizations(attentionOwner.id, {
        limit: 50,
        review: "needs_review",
        sortBy: "date",
        sortDirection: "desc",
      })
    ).items.find((item) => item.transaction.id === financeTransaction.id);
    expect(proposal?.source).toEqual(refreshed.source);

    let markSnapshotRead: (() => void) | undefined;
    const snapshotRead = new Promise<void>((resolve) => {
      markSnapshotRead = resolve;
    });
    let releaseSnapshot: (() => void) | undefined;
    const snapshotRelease = new Promise<void>((resolve) => {
      releaseSnapshot = resolve;
    });
    const snapshotService = createFinanceService({
      db: database.db,
      now: () => now,
      onProposalSnapshotRead: async () => {
        markSnapshotRead?.();
        await snapshotRelease;
      },
    });
    const deferredProposal = snapshotService.proposeCategorizations(attentionOwner.id, {
      limit: 50,
      review: "needs_review",
      sortBy: "date",
      sortDirection: "desc",
    });
    await snapshotRead;
    const concurrentUpdatedAt = new Date("2026-07-29T18:00:00.000Z");
    await database.db
      .update(financeTransactions)
      .set({ updatedAt: concurrentUpdatedAt })
      .where(eq(financeTransactions.id, financeTransaction.id));
    releaseSnapshot?.();
    const deferredItem = (await deferredProposal).items.find(
      (item) => item.transaction.id === financeTransaction.id,
    );
    expect(deferredItem?.source.revision).toBe(deferredItem?.transaction.updatedAt);
    expect(deferredItem?.source.revision).not.toBe(concurrentUpdatedAt.toISOString());

    const [plaidAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Attention Plaid Bank",
        name: "Attention Plaid checking",
        provider: "plaid",
        status: "connected",
        userId: attentionOwner.id,
      })
      .returning();
    if (!plaidAccount) throw new Error("Finance Plaid attention account was not created.");
    const [plaidTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: plaidAccount.id,
        amount: 5_100,
        direction: "expense",
        merchant: "Plaid merchant",
        needsReview: true,
        transactionDate: "2026-07-20",
        userId: attentionOwner.id,
      })
      .returning();
    if (!plaidTransaction) throw new Error("Finance Plaid attention transaction was not created.");
    const plaidAttention = await service.upsertAttentionItem(plaidTransaction.id, input, {
      ...context,
      requestId: "finance-plaid-attention",
    });
    expect(plaidAttention).toMatchObject({
      source: {
        accountId: plaidAccount.id,
        provider: "plaid",
        remoteId: null,
        revision: plaidTransaction.updatedAt.toISOString(),
        sourceType: "finance_transaction",
      },
    });
    await service.deleteAccount(plaidAccount.id, {
      principal: financePrincipal(attentionOwner.id),
      requestId: "delete-plaid-attention-account",
    });

    const [paypalAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "PayPal",
        name: "PayPal import",
        provider: "paypal",
        status: "manual",
        userId: attentionOwner.id,
      })
      .returning();
    if (!paypalAccount) throw new Error("Finance PayPal attention account was not created.");
    const [paypalTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: paypalAccount.id,
        amount: 2_300,
        direction: "expense",
        merchant: "Imported merchant",
        needsReview: true,
        providerTransactionId: "paypal-fingerprint",
        transactionDate: "2026-07-21",
        userId: attentionOwner.id,
      })
      .returning();
    if (!paypalTransaction)
      throw new Error("Finance PayPal attention transaction was not created.");
    const paypalAttention = await service.upsertAttentionItem(paypalTransaction.id, input, {
      ...context,
      requestId: "finance-paypal-attention",
    });
    expect(paypalAttention).toMatchObject({
      source: {
        accountId: paypalAccount.id,
        provider: "paypal",
        remoteId: "paypal-fingerprint",
        revision: paypalTransaction.updatedAt.toISOString(),
        sourceType: "finance_transaction",
      },
    });
    await service.deleteAccount(paypalAccount.id, {
      principal: financePrincipal(attentionOwner.id),
      requestId: "delete-paypal-attention-account",
    });
    const [detachedPayPalAttention] = await database.db
      .select()
      .from(attentionItems)
      .where(eq(attentionItems.id, paypalAttention.id))
      .limit(1);
    expect(detachedPayPalAttention).toMatchObject({
      relatedEntityId: null,
      relatedEntityType: null,
      source: null,
      status: "resolved",
      version: 2,
    });

    const [otherUser] = await database.db
      .insert(users)
      .values({
        displayName: "Other Finance",
        email: "other-finance-attention@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!otherUser) throw new Error("Other Finance user was not created.");
    await expect(
      service.upsertAttentionItem(financeTransaction.id, input, {
        principal: financeAgentPrincipal(otherUser.id),
        requestId: "forged-finance-attention",
      }),
    ).rejects.toMatchObject({ code: "not_found" });

    try {
      await database.pool.query(`
        CREATE OR REPLACE FUNCTION fail_finance_attention_audit_for_test() RETURNS trigger AS $$
        BEGIN
          IF NEW.request_id = 'finance-attention-audit-failure' THEN
            RAISE EXCEPTION 'forced Finance attention audit failure';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER fail_finance_attention_audit_for_test
        BEFORE INSERT ON audit_events
        FOR EACH ROW EXECUTE FUNCTION fail_finance_attention_audit_for_test();
      `);
      let auditFailure: unknown;
      try {
        await service.upsertAttentionItem(
          financeTransaction.id,
          { ...input, kind: "follow_up", title: "Must roll back" },
          { ...context, requestId: "finance-attention-audit-failure" },
        );
      } catch (error) {
        auditFailure = error;
      }
      expect(auditFailure).toBeInstanceOf(Error);
      expect((auditFailure as Error & { cause?: Error }).cause?.message).toContain(
        "forced Finance attention audit failure",
      );
    } finally {
      await database.pool.query(`
        DROP TRIGGER IF EXISTS fail_finance_attention_audit_for_test ON audit_events;
        DROP FUNCTION IF EXISTS fail_finance_attention_audit_for_test();
      `);
    }
    await expect(
      database.db
        .select()
        .from(attentionItems)
        .where(
          and(
            eq(attentionItems.relatedEntityId, financeTransaction.id),
            eq(attentionItems.kind, "follow_up"),
          ),
        ),
    ).resolves.toEqual([]);
    const attentionAudits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "finance-attention"));
    expect(attentionAudits).toHaveLength(2);
    expect(attentionAudits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          after: expect.objectContaining({
            policy: "approved_rule",
            source: refreshed.source,
          }),
        }),
      ]),
    );
    const attentionAuditPayloads = JSON.stringify(
      attentionAudits.map(({ after, before }) => ({ after, before })),
    );
    expect(attentionAuditPayloads).not.toContain(input.title);
    expect(attentionAuditPayloads).not.toContain(financeTransaction.merchant);
    expect(attentionAuditPayloads).not.toMatch(/(?:^|[^0-9A-Za-z-])4200(?:[^0-9A-Za-z-]|$)/);
  });

  it("serializes Finance account deletion with attention upserts and detaches every material link", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Finance Delete",
        email: "finance-delete-attention@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Finance delete user was not created.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Delete Bank",
        name: "Delete checking",
        provider: "manual",
        status: "manual",
        userId: owner.id,
      })
      .returning();
    if (!account) throw new Error("Finance delete account was not created.");
    const [financeTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 1_500,
        direction: "expense",
        merchant: "Delete merchant",
        transactionDate: "2026-07-21",
        userId: owner.id,
      })
      .returning();
    if (!financeTransaction) throw new Error("Finance delete transaction was not created.");
    await database.db.insert(financeTransactions).values(
      Array.from({ length: 1_000 }, (_, index) => ({
        accountId: account.id,
        amount: index + 1,
        direction: "expense" as const,
        merchant: `Delete filler ${index}`,
        transactionDate: "2026-07-20",
        userId: owner.id,
      })),
    );
    const input = {
      expiresAt: null,
      importance: "high" as const,
      kind: "important" as const,
      occursAt: null,
      summary: "Review before deleting.",
      title: "Delete-safe attention",
    };
    await service.upsertAttentionItem(financeTransaction.id, input, {
      principal: financeAgentPrincipal(owner.id),
      requestId: "finance-delete-attention-create",
    });
    const [deletion, concurrentUpsert] = await Promise.allSettled([
      service.deleteAccount(account.id, {
        principal: financePrincipal(owner.id),
        requestId: "finance-delete-account",
      }),
      service.upsertAttentionItem(financeTransaction.id, input, {
        principal: financeAgentPrincipal(owner.id),
        requestId: "finance-delete-attention-race",
      }),
    ]);
    expect(deletion.status).toBe("fulfilled");
    if (concurrentUpsert.status === "rejected") {
      expect(concurrentUpsert.reason).toMatchObject({ code: "not_found" });
    }
    const linked = await database.db
      .select()
      .from(attentionItems)
      .where(eq(attentionItems.userId, owner.id));
    expect(linked).toEqual([
      expect.objectContaining({
        relatedEntityId: null,
        relatedEntityType: null,
        source: null,
        status: "resolved",
      }),
    ]);
  });

  it("deletes a credential-bearing Provider Item when its last linked account is deleted", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Provider Item deletion",
        email: `provider-item-delete-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Provider Item deletion user was not created.");
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: directPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        fetch: plaidFetch(),
        secret: "secret",
      }),
    });
    const context = {
      principal: financePrincipal(owner.id),
      requestId: "delete-provider-item-accounts",
    };
    const connected = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "public-token-delete"),
        institution: "Deletion Bank",
        publicToken: "public-token-delete",
      },
      context,
    );
    expect(connected).toHaveLength(2);
    const [itemBefore] = await database.db
      .select({
        encryptedCredentials: financeProviderItems.encryptedCredentials,
        id: financeProviderItems.id,
      })
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, owner.id));
    expect(itemBefore).toMatchObject({ encryptedCredentials: expect.any(Object) });
    if (!itemBefore || !connected[0] || !connected[1]) {
      throw new Error("Provider Item deletion fixture was incomplete.");
    }

    const membership = () =>
      database.db
        .select()
        .from(financeAccountConnections)
        .where(eq(financeAccountConnections.userId, owner.id));
    await service.deleteAccount(connected[0].id, context);
    expect(await membership()).toMatchObject([
      { accountIds: [connected[1].id], status: "connected" },
    ]);
    await expect(
      database.db
        .select({ id: financeProviderItems.id })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, itemBefore.id)),
    ).resolves.toEqual([{ id: itemBefore.id }]);

    await service.deleteAccount(connected[1].id, context);
    const completed = await membership();
    expect(completed).toMatchObject([{ accountIds: [], status: "disconnected" }]);
    await expect(service.deleteAccount(connected[1].id, context)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await membership()).toEqual(completed);
    await expect(
      database.db
        .select({
          encryptedCredentials: financeProviderItems.encryptedCredentials,
          id: financeProviderItems.id,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, itemBefore.id)),
    ).resolves.toEqual([]);
  });

  it("rejects account deletion when an owned Item has a cross-owner account pointer", async () => {
    const [owner, foreignOwner] = await database.db
      .insert(users)
      .values([
        {
          displayName: "Delete topology owner",
          email: `delete-topology-owner-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Delete topology foreign owner",
          email: `delete-topology-foreign-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
      ])
      .returning();
    if (!owner || !foreignOwner) throw new Error("Delete topology users were not created.");
    const context = {
      principal: financePrincipal(owner.id),
      requestId: "delete-cross-owner-pointer",
    };
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    const [target] = await providerItems.upsertConnection({
      accessToken: "delete-owned-token",
      accounts: [
        {
          accountId: "delete-owned-account",
          balanceCurrent: 10,
          currencyCode: "USD",
          name: "Delete owned account",
          officialName: null,
        },
      ],
      context,
      institution: "Delete Owned Bank",
      itemId: "delete-owned-item",
    });
    const [ownedItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, owner.id));
    if (!target || !ownedItem) throw new Error("Delete topology Item was not created.");
    const [foreignPointer] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Foreign Pointer Bank",
        name: "Foreign pointer account",
        provider: "plaid",
        providerAccountId: "delete-foreign-pointer",
        providerItemId: "delete-owned-item",
        providerItemRecordId: ownedItem.id,
        status: "connected",
        userId: foreignOwner.id,
      })
      .returning();
    if (!foreignPointer) throw new Error("Foreign delete pointer was not created.");
    const itemBefore = (
      await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, ownedItem.id))
    )[0];
    const auditsBefore = await database.db.$count(auditEvents);

    await expect(
      createFinanceService({ db: database.db, now: () => now }).deleteAccount(target.id, context),
    ).rejects.toMatchObject({ code: "conflict" });

    expect(
      await database.db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [target.id, foreignPointer.id])),
    ).toHaveLength(2);
    expect(
      (
        await database.db
          .select()
          .from(financeProviderItems)
          .where(eq(financeProviderItems.id, ownedItem.id))
      )[0],
    ).toEqual(itemBefore);
    expect(await database.db.$count(auditEvents)).toBe(auditsBefore);
    await database.db.delete(users).where(inArray(users.id, [owner.id, foreignOwner.id]));
  });

  it("rejects account deletion when an owned Item has a linked non-Plaid account", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Delete provider-integrity owner",
        email: `delete-provider-integrity-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Delete provider-integrity owner was not created.");
    const context = {
      principal: financePrincipal(owner.id),
      requestId: "delete-cross-provider-pointer",
    };
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    const [target] = await providerItems.upsertConnection({
      accessToken: "delete-provider-token",
      accounts: [
        {
          accountId: "delete-provider-account",
          balanceCurrent: 10,
          currencyCode: "USD",
          name: "Delete provider account",
          officialName: null,
        },
      ],
      context,
      institution: "Delete Provider Bank",
      itemId: "delete-provider-item",
    });
    const [ownedItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, owner.id));
    if (!target || !ownedItem) throw new Error("Delete provider Item was not created.");
    const [manualPointer] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Manual Pointer",
        name: "Manual delete pointer",
        provider: "manual",
        providerItemRecordId: ownedItem.id,
        status: "manual",
        userId: owner.id,
      })
      .returning();
    if (!manualPointer) throw new Error("Manual delete pointer was not created.");
    const auditsBefore = await database.db.$count(auditEvents);

    await expect(
      createFinanceService({ db: database.db, now: () => now }).deleteAccount(target.id, context),
    ).rejects.toMatchObject({ code: "conflict" });

    expect(
      await database.db
        .select({ id: financeAccounts.id })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [target.id, manualPointer.id])),
    ).toHaveLength(2);
    expect(await database.db.$count(auditEvents)).toBe(auditsBefore);
    await database.db.delete(users).where(eq(users.id, owner.id));
  });

  it("serializes a relink with account deletion without orphaning credential Items", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Provider Item relink delete",
        email: `provider-item-relink-delete-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Relink/delete user was not created.");
    const context = {
      principal: financePrincipal(owner.id),
      requestId: "relink-delete-race",
    };
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    const remote = (accountId: string) => ({
      accountId,
      balanceCurrent: 10,
      currencyCode: "USD",
      name: accountId,
      officialName: null,
    });
    const [moving] = await providerItems.upsertConnection({
      accessToken: "source-token",
      accounts: [remote("relink-delete-moving")],
      context,
      institution: "Source Bank",
      itemId: "relink-delete-source",
    });
    await providerItems.upsertConnection({
      accessToken: "destination-token",
      accounts: [remote("relink-delete-anchor")],
      context,
      institution: "Destination Bank",
      itemId: "relink-delete-destination",
    });
    if (!moving) throw new Error("Relink/delete account was not created.");

    const blocker = await database.pool.connect();
    let relink: ReturnType<typeof providerItems.upsertConnection> | undefined;
    let deletion: ReturnType<ReturnType<typeof createFinanceService>["deleteAccount"]> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `finance-provider-topology:${owner.id}`,
      ]);
      relink = providerItems.upsertConnection({
        accessToken: "destination-relink-token",
        accounts: [remote("relink-delete-moving")],
        context: { ...context, requestId: "relink-delete-move" },
        institution: "Destination Bank",
        itemId: "relink-delete-destination",
      });
      void relink.catch(() => undefined);
      await waitForLockWaiters(database.pool, 1);
      deletion = createFinanceService({ db: database.db, now: () => now }).deleteAccount(
        moving.id,
        { ...context, requestId: "relink-delete-delete" },
      );
      void deletion.catch(() => undefined);
      await waitForLockWaiters(database.pool, 2);
      await blocker.query("COMMIT");

      await expect(relink).resolves.toHaveLength(1);
      await expect(deletion).resolves.toBeUndefined();
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await Promise.allSettled([relink, deletion].filter((value) => value !== undefined));
    }

    expect(
      await database.db
        .select({ providerAccountId: financeAccounts.providerAccountId })
        .from(financeAccounts)
        .where(eq(financeAccounts.userId, owner.id)),
    ).toEqual([{ providerAccountId: "relink-delete-anchor" }]);
    expect(
      await database.db
        .select({ providerItemId: financeProviderItems.providerItemId })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.userId, owner.id)),
    ).toEqual([{ providerItemId: "relink-delete-destination" }]);
    const orphanItems = await database.pool.query<{ id: string }>(
      `SELECT item.id
       FROM finance_provider_items AS item
       LEFT JOIN finance_accounts AS account ON account.provider_item_record_id = item.id
       WHERE item.user_id = $1 AND account.id IS NULL`,
      [owner.id],
    );
    expect(orphanItems.rows).toEqual([]);
    await database.db.delete(users).where(eq(users.id, owner.id));
  });

  it("searches only owned transactions by merchant or notes and treats wildcard characters literally", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Search owner",
        email: "finance-search@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Search owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "finance-search" };
    const account = await service.createAccount(
      { balance: 100, institution: "Test", name: "Search account", provider: "manual" },
      context,
    );
    const item = await service.createTransaction(
      {
        accountId: account.id,
        amount: 12,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Everyday Supplies",
        notes: "Receipt 100%_matched",
      },
      context,
    );
    expect(
      (
        await service.listTransactions(owner.id, {
          search: "everyday supplies",
          limit: 50,
          review: "all",
        })
      ).items.map((row) => row.id),
    ).toEqual([item.id]);
    expect(
      (
        await service.listTransactions(owner.id, {
          search: "100%_matched",
          limit: 50,
          review: "all",
        })
      ).items.map((row) => row.id),
    ).toEqual([item.id]);
    expect(
      (
        await service.listTransactions(owner.id, {
          search: "absent merchant",
          limit: 50,
          review: "all",
        })
      ).items,
    ).toEqual([]);
    expect(
      (await service.listTransactions(userId, { search: "100%_matched", limit: 50, review: "all" }))
        .items,
    ).toEqual([]);
  });

  it("filters transactions by several accounts, money flow, amount range, category and notes", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Filter owner",
        email: "finance-filters@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Filter owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "finance-filters" };
    const checking = await service.createAccount(
      { balance: 100, institution: "Test", name: "Checking", provider: "manual" },
      context,
    );
    const card = await service.createAccount(
      { balance: 0, institution: "Test", name: "Card", provider: "manual" },
      context,
    );
    const savings = await service.createAccount(
      { balance: 0, institution: "Test", name: "Savings", provider: "manual" },
      context,
    );
    const add = (
      accountId: string,
      merchant: string,
      amount: number,
      direction: "expense" | "income" | "transfer",
      notes: string | null = null,
    ) =>
      service.createTransaction(
        {
          accountId,
          amount,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction,
          merchant,
          notes,
        },
        context,
      );
    const groceries = await add(checking.id, "Grocer", 40, "expense", "weekly shop");
    const coffee = await add(card.id, "Cafe", 6, "expense");
    const pay = await add(checking.id, "Employer", 2_000, "income");
    const moved = await add(savings.id, "Move to savings", 300, "transfer", "  ");
    const ids = async (query: Partial<Parameters<typeof service.listTransactions>[1]>) =>
      (await service.listTransactions(owner.id, { limit: 50, review: "all", ...query })).items
        .map((row) => row.id)
        .sort();

    expect(await ids({ accountIds: [checking.id, card.id] })).toEqual(
      [groceries.id, coffee.id, pay.id].sort(),
    );
    expect(await ids({ flow: "out" })).toEqual([groceries.id, coffee.id].sort());
    expect(await ids({ flow: "in" })).toEqual([pay.id]);
    expect(await ids({ flow: "transfer" })).toEqual([moved.id]);
    expect(await ids({ minAmount: 6, maxAmount: 40 })).toEqual([groceries.id, coffee.id].sort());
    expect(await ids({ minAmount: 300 })).toEqual([pay.id, moved.id].sort());
    expect(await ids({ hasNotes: true })).toEqual([groceries.id]);
    expect(await ids({ hasNotes: false })).toEqual([coffee.id, pay.id, moved.id].sort());
    const category = await service.createCategory({ name: "Market purchases" }, context);
    await database.db
      .update(financeTransactions)
      .set({ categoryId: category.id })
      .where(eq(financeTransactions.id, groceries.id));
    await database.db
      .update(financeTransactions)
      .set({ categoryId: null, notes: "\t\n", amount: -600 })
      .where(eq(financeTransactions.id, coffee.id));
    // Category filters read active allocations first, so keep the fixture's shares consistent.
    await database.db
      .update(financeTransactionAllocations)
      .set({ categoryId: category.id })
      .where(eq(financeTransactionAllocations.transactionId, groceries.id));
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, coffee.id));
    expect(await ids({ minAmount: 6, maxAmount: 6, hasNotes: false })).toEqual([coffee.id]);
    expect(await ids({ maxAmount: 100_000_000 })).toHaveLength(4);
    expect(await ids({ maxAmount: 0 })).toEqual([]);
    expect(await ids({ uncategorized: true, flow: "out" })).toEqual([coffee.id]);
    expect(await ids({ categoryIds: [category.id], flow: "out" })).toEqual([groceries.id]);
    if (!coffee.merchantId || !groceries.merchantId) throw new Error("Missing merchant fixture");
    expect(await ids({ merchantIds: [coffee.merchantId] })).toEqual([coffee.id]);
    const filters: Parameters<typeof service.listTransactions>[1] = {
      accountIds: [checking.id, card.id],
      categoryIds: [category.id],
      uncategorized: true,
      merchantIds: [coffee.merchantId, groceries.merchantId],
      flow: "out",
      minAmount: 6,
      maxAmount: 40,
      review: "all",
      limit: 1,
    };
    expect(await ids({ ...filters, hasNotes: false })).toEqual([coffee.id]);
    const first = await service.listTransactions(owner.id, filters);
    expect(first.items).toHaveLength(1);
    if (!first.nextCursor) throw new Error("Expected another filtered page");
    const second = await service.listTransactions(owner.id, {
      ...filters,
      cursor: first.nextCursor,
    });
    expect(second.nextCursor).toBeNull();
    expect([...first.items, ...second.items].map((row) => row.id).sort()).toEqual(
      [groceries.id, coffee.id].sort(),
    );
    expect((await service.listTransactions(userId, filters)).items).toEqual([]);
    // Someone else filtering on this owner's account sees none of it.
    expect(
      (
        await service.listTransactions(userId, {
          accountIds: [checking.id],
          limit: 50,
          review: "all",
        })
      ).items,
    ).toEqual([]);
    await expect(ids({ minAmount: 50, maxAmount: 10 })).rejects.toMatchObject({
      code: "invalid_request",
    });
    // The same face amount in two currencies must not satisfy a dollar-only filter.
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "USD", amount: 4000 })
      .where(eq(financeTransactions.id, groceries.id));
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "EUR", amount: 4000 })
      .where(eq(financeTransactions.id, coffee.id));
    const exact = { minAmount: 40, maxAmount: 40 };
    expect(await ids(exact)).toEqual([coffee.id, groceries.id].sort());
    expect(await ids({ ...exact, amountCurrency: "USD" })).toEqual([groceries.id]);
    expect(await ids({ maxAmount: 40, amountCurrency: "EUR" })).toEqual([coffee.id]);
    expect(await ids({ minAmount: 40, amountCurrency: "EUR" })).toEqual([coffee.id]);
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: null })
      .where(eq(financeTransactions.id, coffee.id));
    expect(await ids({ ...exact, amountCurrency: "USD" })).toEqual([groceries.id]);

    // Both flag-only and review-only rows must be reachable, even with several reasons per row.
    await database.db.delete(financeReviewCases).where(eq(financeReviewCases.userId, owner.id));
    await database.db
      .update(financeTransactions)
      .set({ needsReview: false })
      .where(eq(financeTransactions.userId, owner.id));
    await database.db
      .update(financeTransactions)
      .set({ needsReview: true })
      .where(eq(financeTransactions.id, coffee.id));
    await database.db.insert(financeReviewCases).values([
      {
        userId: owner.id,
        transactionId: groceries.id,
        reason: "possible_reimbursement",
        status: "open",
      },
      {
        userId: owner.id,
        transactionId: groceries.id,
        reason: "unknown_merchant",
        status: "deferred",
      },
    ]);
    const underReview = { review: "needs_review" as const };
    expect(await ids(underReview)).toEqual([coffee.id, groceries.id].sort());
    expect(await ids({ review: "resolved" })).toEqual([moved.id, pay.id].sort());
    const flagged = await service.listTransactions(owner.id, { ...underReview, limit: 1 });
    expect(flagged.nextCursor).toBeTruthy();
    const next = await service.listTransactions(owner.id, {
      ...underReview,
      limit: 1,
      cursor: flagged.nextCursor ?? undefined,
    });
    expect([...flagged.items, ...next.items]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: coffee.id, needsReview: true, hasOpenReview: false }),
        expect.objectContaining({ id: groceries.id, needsReview: false, hasOpenReview: true }),
      ]),
    );
    expect(next.nextCursor).toBeNull();
    // Upkeep asks about flagged rows only. A settled row with a case left open would read as
    // changed evidence when its question is saved, and restart the run every time.
    const proposed = await service.proposeOutstandingCategorizations(owner.id, {
      type: "all_outstanding",
    });
    expect(proposed.items.map((item) => item.transaction.id)).toEqual([coffee.id]);
    await database.db
      .update(financeReviewCases)
      .set({ status: "resolved" })
      .where(
        and(
          eq(financeReviewCases.transactionId, groceries.id),
          eq(financeReviewCases.reason, "possible_reimbursement"),
        ),
      );
    expect(await ids(underReview)).toContain(groceries.id);
    await database.db
      .update(financeReviewCases)
      .set({ status: "resolved" })
      .where(eq(financeReviewCases.transactionId, groceries.id));
    expect(await ids(underReview)).toEqual([coffee.id]);

    // Matching a move between the person's own accounts is nohmi's job, so it never waits on them.
    await database.db.insert(financeReviewCases).values({
      userId: owner.id,
      transactionId: coffee.id,
      reason: "possible_transfer",
      status: "open",
    });
    expect(await ids(underReview)).toEqual([coffee.id]);
    expect(
      (await service.listTransactions(owner.id, { ...underReview, limit: 50, forPerson: true }))
        .items,
    ).toEqual([]);
    expect(
      (await service.listTransactions(owner.id, { limit: 50, review: "all" })).items.find(
        (item) => item.id === coffee.id,
      ),
    ).toMatchObject({ needsReview: true, hasOpenReview: true, matchingTransfer: true });
    expect((await service.listReviewQueuePage(owner.id, {})).total).toBe(1);
    expect(await service.listReviewQueuePage(owner.id, { forPerson: true })).toMatchObject({
      reviews: [],
      total: 0,
    });
    await database.db.delete(users).where(eq(users.id, owner.id));
  });

  it("creates reusable categories without transactions and isolates owners", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "category-create" };
    const first = await service.createCategory({ name: "Custom hobby supplies" }, context);
    const repeated = await service.createCategory({ name: "custom hobby supplies" }, context);
    expect(repeated.id).toBe(first.id);
    expect(await service.listCategories(userId)).toContainEqual(first);
    expect(await service.listCategories("00000000-0000-4000-8000-000000000000")).not.toContainEqual(
      first,
    );
  });

  it("keeps colliding and non-ASCII category names distinct without renaming", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "category-collision" };
    const names = ["R&D", "R and D", "食費", "交通"];
    const created = await Promise.all(
      names.map((name) => service.createCategory({ name }, context)),
    );
    expect(new Set(created.map((category) => category.id)).size).toBe(names.length);
    const stored = await service.listCategories(userId);
    for (const category of created) expect(stored).toContainEqual(category);
    const original = created[0];
    if (!original) throw new Error("Missing category");
    await database.db
      .update(financeCategories)
      .set({ name: "Renamed research" })
      .where(eq(financeCategories.id, original.id));
    const recreated = await service.createCategory({ name: "R&D" }, context);
    expect(recreated.id).not.toBe(original.id);
    expect(recreated.name).toBe("R&D");
    expect(await service.listCategories(userId)).toContainEqual(
      expect.objectContaining({ id: original.id, name: "Renamed research" }),
    );
    const repeated = await Promise.all([
      service.createCategory({ name: "Concurrent custom" }, context),
      service.createCategory({ name: "Concurrent custom" }, context),
    ]);
    expect(repeated[0]?.id).toBe(repeated[1]?.id);
  });

  async function manualFinanceFixture(label: string) {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Manual Finance scenario",
      email: `manual-finance-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: `manual-finance-${label}` };
    const agentContext = {
      principal: financeAgentPrincipal(userId),
      requestId: `agent-finance-${label}`,
    };
    // The original scenario inherited this owner's approval from a sibling test.
    await createExecutionPolicyService({ db: database.db, now: () => now }).update(
      { expectedVersion: 1, reviewBypassEnabled: true },
      context,
    );
    const account = await service.createAccount(
      {
        balance: 1500,
        currencyCode: "USD",
        institution: "Cash",
        name: "Wallet",
        provider: "manual",
      },
      context,
    );
    const shopping = (await service.listCategories(userId)).find(
      (item) => item.slug === "shopping",
    );
    if (!shopping) throw new Error("Shopping category was not seeded.");
    return { service, context, agentContext, userId, account, shopping };
  }

  it("keeps correction, reimbursement and category reviews separate across repeated maintenance", async () => {
    const { userId, service, account } = await manualFinanceFixture("review-evidence");
    const db = database.db;
    const reasons = ["amount_changed", "refund_or_reversal", "possible_reimbursement"] as const;
    const entries = await db
      .insert(financeTransactions)
      .values(
        reasons.map((reason) => ({
          accountId: account.id,
          userId,
          direction: "expense" as const,
          transactionDate: "2026-07-16",
          currencyCode: "USD",
          amount: 1700,
          merchant: `Store ${reason}`,
          needsReview: true,
        })),
      )
      .returning();
    const related = await db
      .insert(financeReviewCases)
      .values(
        entries.map((entry, i) => {
          const reason = reasons[i];
          if (!reason) throw new Error("Missing reason");
          return {
            transactionId: entry.id,
            userId,
            status: i === 0 ? ("deferred" as const) : ("open" as const),
            reason,
            rationale: `Original ${reason}`,
            evidence: { receipt: `source-${i}` },
          };
        }),
      )
      .returning();
    for (let i = 0; i < 2; i++)
      await service.refreshMaintenanceQuestionsForUser(userId, { type: "all_outstanding" });
    const read = () =>
      db.select().from(financeReviewCases).where(eq(financeReviewCases.userId, userId));
    expect(await read()).toEqual(expect.arrayContaining(related));
    const [entry] = entries;
    if (!entry) throw new Error("Missing row");
    await db.insert(financeReviewCases).values([
      { userId, transactionId: entry.id, reason: "low_confidence", rationale: "Old category" },
      {
        userId,
        transactionId: entry.id,
        reason: "possible_reimbursement",
        reasonCode: "reimbursement",
        rationale: "Paid by another person",
      },
    ]);
    const before = await read();
    const others = before.filter(
      (r) => r.reason !== "low_confidence" && r.reason !== "unknown_merchant",
    );
    const scope = { type: "all_outstanding" } as const;
    for (let i = 0; i < 2; i++) {
      const result = await service.refreshMaintenanceQuestionsForUser(userId, scope);
      expect(await read()).toEqual(expect.arrayContaining(others));
      expect(result.total).toBe(before.length);
    }
  });
  it("does not recreate a question resolved by its owner during maintenance", async () => {
    const { userId, service, account, shopping, context } =
      await manualFinanceFixture("maintenance-owner");
    const entry = await service.createTransaction(
      {
        accountId: account.id,
        amount: 27,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Mystery Basket",
        notes: null,
      },
      context,
    );
    const [review] = await database.db
      .insert(financeReviewCases)
      .values({
        userId,
        transactionId: entry.id,
        reason: "low_confidence",
        rationale: "Old category",
      })
      .returning();
    if (!review) throw new Error("Missing review");
    let progress = 0;
    const result = await service.refreshMaintenanceQuestionsForUser(
      userId,
      { type: "all_outstanding" },
      undefined,
      async () => {
        if (++progress === 2)
          await service.resolveReview(
            review.id,
            {
              action: "recategorize",
              categoryId: shopping.id,
              expectedTransactionUpdatedAt: entry.updatedAt,
              learnMerchant: "never",
              rationale: "I checked the receipt.",
            },
            context,
          );
      },
    );
    expect(progress).toBeGreaterThanOrEqual(2);
    expect(
      await database.db
        .select()
        .from(financeReviewCases)
        .where(eq(financeReviewCases.userId, userId)),
    ).toMatchObject([{ id: review.id, status: "resolved" }]);
    expect(result).toEqual({ created: 0, total: 0 });
  });
  it("collapses confirmed duplicate events but keeps a third independent charge visible", async () => {
    const { userId, service, account, context } = await manualFinanceFixture("linked-duplicate");
    const db = database.db;
    const item = {
      userId,
      accountId: account.id,
      amount: 2000,
      merchant: "Shop",
      currencyCode: "USD",
      transactionDate: "2026-07-16",
      needsReview: false,
      direction: "expense" as const,
    };
    const ids = (await db.insert(financeTransactions).values([item, item]).returning()).map(
      (r) => r.id,
    );
    const scope = { type: "all_outstanding" } as const;
    const close = async () =>
      (
        await createFinanceStatusService({
          assistant: {} as never,
          db,
          finances: service,
          goals: {} as never,
          maintenance: {} as never,
          now: () => now,
        }).getFinanceStatus(userId, scope)
      ).details.closeReadiness.possibleDuplicates;
    const link = () =>
      loadFinanceAuthorization({ db, ...context }).then(async (auth) =>
        service.linkFinanceTransactions(
          {
            expectedEdits: await reviewedLegs(db, userId, ids),
            transactionIds: ids,
            relationship: "duplicate",
            rationale: "I confirmed the matching receipts.",
            idempotencyKey: crypto.randomUUID(),
          },
          auth,
        ),
      );
    let progress = 0;
    // The owner can finish linking after the scanner saw two candidate rows.
    await service.refreshMaintenanceQuestionsForUser(userId, scope, undefined, async () => {
      if (++progress === 2) await link();
    });
    expect(progress).toBeGreaterThanOrEqual(2);
    expect(await service.getLedgerHealth(userId)).toMatchObject({
      possibleDuplicates: 0,
      unresolvedReviews: 0,
    });
    expect(await close()).toBe(0);
    expect(await service.refreshMaintenanceQuestionsForUser(userId, scope)).toEqual({
      created: 0,
      total: 0,
    });
    const [relation] = await db
      .select()
      .from(financeTransactionRelationships)
      .where(eq(financeTransactionRelationships.userId, userId));
    if (!relation) throw new Error("Missing link");
    await db.transaction(async (tx) => {
      await retireLedgerEvents(tx, userId, [relation.economicEventId], now, "provider_corrected");
    });
    expect(await close()).toBe(1);
    await link();
    expect(await close()).toBe(0);
    const [third] = await db.insert(financeTransactions).values(item).returning();
    expect(await service.getLedgerHealth(userId)).toMatchObject({ possibleDuplicates: 1 });
    expect(await close()).toBe(1);
    await Promise.all([
      service.refreshMaintenanceQuestionsForUser(userId, scope),
      service.refreshMaintenanceQuestionsForUser(userId, scope),
    ]);
    expect(
      await db.select().from(financeReviewCases).where(eq(financeReviewCases.userId, userId)),
    ).toMatchObject([{ transactionId: third?.id, reason: "possible_duplicate" }]);
  });
  it("counts the same posted duplicate group in health, close and maintenance across local midnight", async () => {
    const { userId, service, account } = await manualFinanceFixture("duplicates");
    const db = database.db;
    await db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
    const charge = {
      accountId: account.id,
      userId,
      direction: "expense" as const,
      transactionDate: "2026-07-16",
      amount: 1700,
      merchant: "Corner Deli",
      currencyCode: "USD",
    };
    await db.insert(financeTransactions).values([
      { ...charge, currencyCode: null },
      { ...charge, merchant: "CORNER DELI ", transactionDate: "2026-07-17T03:59:00Z" },
      // Routine repeat merchants never count as duplicates.
      { ...charge, merchant: "Venmo" },
      { ...charge, merchant: "VENMO " },
      { ...charge, merchant: "Cafe #1" },
      { ...charge, merchant: "Cafe #2" },
      { ...charge, merchant: "Store" },
      { ...charge, merchant: "Store", pending: true },
      { ...charge, merchant: "Trip" },
      { ...charge, merchant: "Trip", currencyCode: "CAD" },
    ]);
    const scope = { type: "all_outstanding" as const };
    expect(await service.getLedgerHealth(userId)).toMatchObject({ possibleDuplicates: 1 });
    expect(
      (
        await createFinanceStatusService({
          assistant: {} as never,
          db,
          finances: service,
          goals: {} as never,
          maintenance: {} as never,
          now: () => now,
        }).getFinanceStatus(userId, scope)
      ).details.closeReadiness.possibleDuplicates,
    ).toBe(1);
    for (let pass = 0; pass < 2; pass++)
      await service.refreshMaintenanceQuestionsForUser(userId, scope);
    const reviews = await db
      .select()
      .from(financeReviewCases)
      .where(
        and(
          eq(financeReviewCases.userId, userId),
          eq(financeReviewCases.reason, "possible_duplicate"),
        ),
      );
    expect(reviews).toHaveLength(1);
    expect(
      (
        await service.getFinanceTransaction(userId, reviews[0]?.transactionId ?? "")
      ).data.rawMerchant
        ?.trim()
        .toLowerCase(),
    ).toBe("corner deli");
  });

  it("keeps EUR and unknown currency on manual entries through save, split and reopen", async () => {
    const { userId, service, context, shopping } = await manualFinanceFixture("entry-currency");
    const other = (await service.listCategories(userId)).find((item) => item.slug === "groceries");
    if (!other) throw new Error("Groceries category missing");
    for (const currencyCode of ["EUR", null]) {
      const account = await service.createAccount(
        {
          balance: 100,
          currencyCode,
          institution: "Travel",
          name: currencyCode ?? "No currency",
          provider: "manual",
        },
        context,
      );
      const saved = await service.createTransaction(
        {
          accountId: account.id,
          amount: 50,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Bistro",
          notes: null,
        },
        context,
      );
      const identity = { id: saved.id, accountId: account.id, amount: 50, currencyCode };
      expect(saved).toMatchObject(identity);
      const updated = await service.setTransactionBreakdown(
        saved.id,
        {
          allocations: [
            { amount: 20, categoryId: shopping.id, rationale: "Supplies" },
            { amount: 30, categoryId: other.id, rationale: "Groceries" },
          ],
          expectedEditRevision: saved.editRevision,
          expectedTransactionUpdatedAt: saved.updatedAt,
          rationale: "Split a receipt.",
        },
        context,
      );
      expect(updated).toMatchObject(identity);
      const reopened = (await service.getFinanceTransaction(userId, saved.id)).data;
      expect(reopened).toMatchObject(identity);
      const posts = await service.listTransactions(userId, {
        limit: 10,
        review: "all",
        categoryId: shopping.id,
      });
      expect(posts.items.find((post) => post.id === saved.id)).toMatchObject({
        ...identity,
        matchingCategoryAmount: 20,
      });
    }
  });

  it("keeps manual account availability and wealth independent of other scenarios", async () => {
    const { service, context, userId } = await manualFinanceFixture("accounts");
    await expect(service.listMerchants("00000000-0000-4000-8000-000000000000")).resolves.toEqual(
      [],
    );
    expect(service.plaidAvailable()).toBe(false);
    await expect(service.createPlaidLinkToken(financePrincipal(userId))).rejects.toThrow(
      "Plaid is not configured",
    );
    const wealthAccounts = await Promise.all(
      [
        { balance: 250, kind: "debt" as const, name: "Card" },
        { balance: 500, kind: "investment" as const, name: "Brokerage" },
        { balance: 125, kind: "other" as const, name: "Other asset" },
      ].map((item) =>
        service.createAccount(
          { ...item, currencyCode: "USD", institution: "Wealth fixture", provider: "manual" },
          context,
        ),
      ),
    );
    await expect(service.getWealthSummary(userId)).resolves.toMatchObject({
      debt: 250,
      investments: 500,
      otherAssets: 125,
    });
    for (const wealthAccount of wealthAccounts) {
      await service.deleteAccount(wealthAccount.id, context);
    }
  });

  it("preserves categorization authority, stale previews and deferred-review replay", async () => {
    const { service, context, agentContext, userId, account, shopping } =
      await manualFinanceFixture("categorization");
    const categorized = await service.createTransaction(
      {
        accountId: account.id,
        amount: 12.5,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Trader Joe's",
        notes: null,
      },
      context,
    );
    const review = await service.createTransaction(
      {
        accountId: account.id,
        amount: 6,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Mystery Shop",
        notes: null,
      },
      context,
    );
    expect(categorized).toMatchObject({
      category: "Groceries",
      categoryConfidence: 0.9,
      needsReview: false,
    });
    expect(review.needsReview).toBe(true);
    const [pendingCandidate] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 800,
        category: null,
        direction: "expense",
        merchant: "Pending Card Hold",
        needsReview: true,
        pending: true,
        transactionDate: "2026-07-19",
        userId,
      })
      .returning();
    if (!pendingCandidate) throw new Error("Pending categorization fixture was not created.");
    await expect(
      service.applyCategorizations(
        {
          decisions: [
            {
              categoryId: shopping.id,
              confidence: 1,
              expectedTransactionUpdatedAt: pendingCandidate.updatedAt.toISOString(),
              learnMerchant: "never",
              rationale: "Organize the provisional card hold without learning from it.",
              transactionId: pendingCandidate.id,
            },
          ],
        },
        context,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        applied: true,
        transaction: expect.objectContaining({ category: "Shopping", pending: true }),
      }),
    ]);
    await expect(
      database.db
        .select()
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, pendingCandidate.id)),
    ).resolves.toHaveLength(0);
    await expect(
      service.applyCategorizations(
        {
          decisions: [
            {
              categoryId: shopping.id,
              confidence: 1,
              expectedTransactionUpdatedAt: review.updatedAt,
              learnMerchant: "always",
              rationale: "The agent should not create a permanent rule.",
              transactionId: review.id,
            },
          ],
        },
        agentContext,
      ),
    ).rejects.toThrow("Permanent merchant rules require review");
    await expect(
      service.updateTransaction(
        review.id,
        { category: "Shopping", learnMerchant: false },
        agentContext,
      ),
    ).rejects.toThrow("transaction edits require an interactive user session");
    await expect(
      service.updateTransaction(review.id, { notes: "Agent overwrite" }, agentContext),
    ).rejects.toThrow("transaction edits require an interactive user session");
    const stale = await service.createTransaction(
      {
        accountId: account.id,
        amount: 7,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Revision Race",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({
        notes: "Changed after preview",
        updatedAt: new Date("2026-07-19T12:01:00.000Z"),
      })
      .where(eq(financeTransactions.id, stale.id));
    await expect(
      service.applyCategorizations(
        {
          decisions: [
            {
              categoryId: shopping.id,
              confidence: 1,
              expectedTransactionUpdatedAt: stale.updatedAt,
              learnMerchant: "never",
              rationale: "This decision was prepared from a stale preview.",
              transactionId: stale.id,
            },
          ],
        },
        context,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        error: expect.objectContaining({ code: "conflict" }),
        status: "failed",
        transaction: null,
      }),
    ]);
    const [staleAfter] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, stale.id));
    expect(staleAfter).toMatchObject({ category: null, notes: "Changed after preview" });
    const [readOnlyCandidate] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 900,
        category: null,
        direction: "expense",
        merchant: "SQ *READ ONLY 8821",
        needsReview: true,
        transactionDate: "2026-07-19",
        userId,
      })
      .returning();
    if (!readOnlyCandidate) throw new Error("Read-only proposal fixture was not created.");
    const readOnlyProposals = await service.proposeCategorizations(userId, {
      limit: 50,
      review: "needs_review",
    });
    expect(
      readOnlyProposals.items.find((item) => item.transaction.id === readOnlyCandidate.id),
    ).toMatchObject({
      transaction: {
        merchant: "Sq Read Only 8821",
        rawMerchant: "SQ *READ ONLY 8821",
      },
    });
    const [readOnlyCandidateAfter] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, readOnlyCandidate.id));
    expect(readOnlyCandidateAfter).toMatchObject({
      categoryId: null,
      merchantId: null,
      updatedAt: readOnlyCandidate.updatedAt,
    });
    await database.db
      .delete(financeTransactions)
      .where(eq(financeTransactions.id, readOnlyCandidate.id));
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 1,
        category: "Shopping",
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Single Evidence",
        notes: null,
      },
      context,
    );
    const lowConfidenceCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 2,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Single Evidence",
        notes: null,
      },
      context,
    );
    await expect(
      service.proposeCategorizations(userId, { limit: 50, review: "needs_review" }),
    ).resolves.toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          confidence: 0.95,
          threshold: 0.9725,
          transaction: expect.objectContaining({ id: lowConfidenceCandidate.id }),
        }),
      ]),
    });
    const lowConfidenceInput = {
      decisions: [
        {
          categoryId: shopping.id,
          confidence: 0.95,
          expectedTransactionUpdatedAt: lowConfidenceCandidate.updatedAt,
          learnMerchant: "suggest" as const,
          rationale: "One confirmation remains below the adaptive threshold.",
          transactionId: lowConfidenceCandidate.id,
        },
      ],
    };
    await expect(service.applyCategorizations(lowConfidenceInput, agentContext)).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        replayed: false,
        status: "review_required",
        threshold: 0.9725,
      }),
    ]);
    const lowConfidenceAudits = await database.db
      .select({ after: auditEvents.after, before: auditEvents.before })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.action, "finance.categorization_deferred"),
          eq(auditEvents.entityId, lowConfidenceCandidate.id),
        ),
      );
    expect(lowConfidenceAudits).toHaveLength(1);
    expect(lowConfidenceAudits[0]).toEqual({
      after: {
        categoryId: shopping.id,
        confidence: 0.95,
        reviewId: expect.any(String),
        status: "review_required",
        threshold: 0.9725,
      },
      before: {
        categoryId: null,
        needsReview: true,
        updatedAt: lowConfidenceCandidate.updatedAt,
      },
    });
    const lowConfidenceReview = (await service.listReviewQueue(userId)).find(
      (item) => item.transaction.id === lowConfidenceCandidate.id,
    );
    if (!lowConfidenceReview) throw new Error("Low-confidence review was not created.");
    const [reviewBeforeRetry] = await database.db
      .select({ updatedAt: financeReviewCases.updatedAt })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.id, lowConfidenceReview.id));
    if (!reviewBeforeRetry) throw new Error("Low-confidence review row was not found.");
    await expect(service.applyCategorizations(lowConfidenceInput, agentContext)).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        replayed: true,
        status: "review_required",
        threshold: 0.9725,
      }),
    ]);
    const replayReviews = await database.db
      .select()
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, lowConfidenceCandidate.id));
    const replayDecisions = await database.db
      .select()
      .from(financeClassificationDecisions)
      .where(
        and(
          eq(financeClassificationDecisions.transactionId, lowConfidenceCandidate.id),
          eq(financeClassificationDecisions.outcome, "deferred"),
        ),
      );
    const replayAudits = await database.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.action, "finance.categorization_deferred"),
          eq(auditEvents.entityId, lowConfidenceCandidate.id),
        ),
      );
    expect(replayReviews).toHaveLength(1);
    expect(replayReviews[0]?.updatedAt.toISOString()).toBe(
      reviewBeforeRetry.updatedAt.toISOString(),
    );
    expect(replayDecisions).toHaveLength(1);
    expect(replayAudits).toHaveLength(1);
    await expect(
      service.resolveReview(
        lowConfidenceReview.id,
        {
          action: "confirm_transfer",
          expectedTransactionUpdatedAt: lowConfidenceReview.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "A non-transfer review cannot become a transfer.",
        },
        context,
      ),
    ).rejects.toThrow("Only a possible-transfer review can be confirmed as a transfer");
    const [sibling] = await database.db
      .insert(financeReviewCases)
      .values({
        reason: "possible_duplicate",
        reasonCode: "possible_duplicate",
        status: "open",
        transactionId: lowConfidenceCandidate.id,
        userId,
      })
      .returning();
    if (!sibling) throw Error("Missing duplicate review");
    await service.resolveReview(
      lowConfidenceReview.id,
      {
        action: "recategorize",
        categoryId: shopping.id,
        expectedTransactionUpdatedAt: lowConfidenceReview.transaction.updatedAt,
        learnMerchant: "never",
        rationale: "The user accepted the individual category.",
      },
      context,
    );
    const pending = await service.listReviewQueue(userId);
    expect(pending.some((row) => row.id === lowConfidenceReview.id)).toBe(false);
    expect(pending.find((row) => row.id === sibling.id)).toMatchObject({
      reason: "possible_duplicate",
      status: "open",
      transaction: { id: lowConfidenceCandidate.id, needsReview: true, categoryId: shopping.id },
    });
  });

  it("fences concurrent category evidence and reviewed mutations with paginated reads", async () => {
    const { service, context, agentContext, userId, account, shopping } =
      await manualFinanceFixture("evidence");
    const review = await service.createTransaction(
      {
        accountId: account.id,
        amount: 6,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Mystery Shop",
        notes: null,
      },
      context,
    );
    const policyRaceEvidence = await service.createTransaction(
      {
        accountId: account.id,
        amount: 2,
        category: "Shopping",
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Policy Race",
        notes: null,
      },
      context,
    );
    const policyRaceCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 3,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Policy Race",
        notes: null,
      },
      context,
    );
    const policyRaceProposal = (
      await service.proposeCategorizations(userId, { limit: 50, review: "needs_review" })
    ).items.find((item) => item.transaction.id === policyRaceCandidate.id);
    if (!policyRaceProposal || !policyRaceCandidate.merchantId) {
      throw new Error("The policy-race proposal fixture was not created.");
    }
    let policyLockAcquired = () => {};
    const policyLocked = new Promise<void>((resolve) => {
      policyLockAcquired = resolve;
    });
    let releasePolicyLock = () => {};
    const policyLockRelease = new Promise<void>((resolve) => {
      releasePolicyLock = resolve;
    });
    const concurrentPolicyWriter = database.db.transaction(async (tx) => {
      await tx
        .select({ id: financeCategories.id })
        .from(financeCategories)
        .where(eq(financeCategories.userId, userId))
        .orderBy(financeCategories.id)
        .for("update");
      policyLockAcquired();
      await policyLockRelease;
      await tx.insert(financeClassificationDecisions).values({
        categoryId: shopping.id,
        categoryName: shopping.name,
        confidence: 10_000,
        merchantId: policyRaceCandidate.merchantId,
        outcome: "confirmed",
        rationale: "Concurrent user confirmation.",
        source: "user",
        transactionId: policyRaceEvidence.id,
        userId,
      });
    });
    await policyLocked;
    const concurrentApply = service.applyCategorizations(
      {
        decisions: [
          {
            categoryId: shopping.id,
            confidence: policyRaceProposal.confidence,
            expectedTransactionUpdatedAt: policyRaceProposal.transaction.updatedAt,
            learnMerchant: "never",
            rationale: "Apply only if the proposal evidence is still current.",
            transactionId: policyRaceCandidate.id,
          },
        ],
      },
      agentContext,
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    releasePolicyLock();
    await concurrentPolicyWriter;
    await expect(concurrentApply).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        error: expect.objectContaining({ code: "conflict" }),
        status: "failed",
      }),
    ]);
    for (const amount of [3, 4]) {
      await service.createTransaction(
        {
          accountId: account.id,
          amount,
          category: "Shopping",
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Everyday Supplies",
          notes: null,
        },
        context,
      );
    }
    const filteredPage = await service.listTransactions(userId, {
      accountId: account.id,
      categoryId: shopping.id,
      from: "2026-07-01",
      limit: 1,
      pending: false,
      review: "resolved",
      sortBy: "merchant",
      sortDirection: "asc",
      to: "2026-07-31",
    });
    expect(filteredPage.items).toHaveLength(1);
    expect(filteredPage.nextCursor).toEqual(expect.any(String));
    if (!filteredPage.nextCursor) throw new Error("Expected a second transaction page.");
    await expect(
      service.listTransactions(userId, {
        accountId: account.id,
        categoryId: shopping.id,
        cursor: filteredPage.nextCursor,
        from: "2026-07-01",
        limit: 1,
        pending: false,
        review: "resolved",
        sortBy: "merchant",
        sortDirection: "asc",
        to: "2026-07-31",
      }),
    ).resolves.toMatchObject({ items: [expect.objectContaining({ category: "Shopping" })] });
    await expect(
      service.listTransactions(userId, {
        cursor: filteredPage.nextCursor,
        limit: 1,
        review: "all",
        sortBy: "amount",
        sortDirection: "asc",
      }),
    ).rejects.toThrow("does not match this sort");
    await expect(
      service.listTransactions(userId, { cursor: "not-a-cursor", limit: 1, review: "all" }),
    ).rejects.toThrow("cursor is invalid");
    const amountPage = await service.listTransactions(userId, {
      limit: 1,
      review: "all",
      sortBy: "amount",
      sortDirection: "desc",
    });
    expect(amountPage).toMatchObject({
      items: [expect.any(Object)],
      nextCursor: expect.any(String),
    });
    if (!amountPage.nextCursor) throw new Error("Expected another amount-sorted page.");
    await expect(
      service.listTransactions(userId, {
        cursor: amountPage.nextCursor,
        limit: 1,
        review: "all",
        sortBy: "amount",
        sortDirection: "desc",
      }),
    ).resolves.toMatchObject({ items: [expect.any(Object)] });
    const evidenceCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 5,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Everyday Supplies",
        notes: null,
      },
      context,
    );
    await expect(
      service.proposeCategorizations(userId, { limit: 50, review: "needs_review" }),
    ).resolves.toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          meetsPolicyThreshold: true,
          policy: "preview",
          confidence: 0.965,
          threshold: 0.96,
          transaction: expect.objectContaining({ id: evidenceCandidate.id }),
        }),
      ]),
    });
    await expect(
      service.applyCategorizations(
        {
          decisions: [
            {
              categoryId: shopping.id,
              confidence: 1,
              expectedTransactionUpdatedAt: review.updatedAt,
              learnMerchant: "suggest",
              rationale: "An agent cannot substitute its own confidence and category.",
              transactionId: review.id,
            },
          ],
        },
        agentContext,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        error: expect.objectContaining({ code: "conflict" }),
        status: "failed",
      }),
    ]);
    await expect(
      service.applyCategorizations(
        {
          decisions: [
            {
              categoryId: shopping.id,
              confidence: 0.965,
              expectedTransactionUpdatedAt: now.toISOString(),
              learnMerchant: "never",
              rationale: "This missing transaction should fail independently.",
              transactionId: "00000000-0000-4000-8000-000000000000",
            },
            {
              categoryId: shopping.id,
              confidence: 0.965,
              expectedTransactionUpdatedAt: evidenceCandidate.updatedAt,
              learnMerchant: "suggest",
              rationale: "The user accepted the current server proposal.",
              transactionId: evidenceCandidate.id,
            },
          ],
        },
        agentContext,
      ),
    ).resolves.toEqual([
      expect.objectContaining({
        applied: false,
        error: expect.objectContaining({ code: "not_found" }),
        status: "failed",
      }),
      expect.objectContaining({ applied: true, status: "applied" }),
    ]);
    const agentReviewCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 6,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Everyday Supplies",
        notes: null,
      },
      context,
    );
    const [agentReview] = await database.db
      .insert(financeReviewCases)
      .values({
        rationale: "Review the current evidence.",
        reason: "low_confidence",
        status: "open",
        suggestedCategoryId: shopping.id,
        transactionId: agentReviewCandidate.id,
        userId,
      })
      .returning();
    const agentReviewProposal = (
      await service.proposeCategorizations(userId, { limit: 50, review: "needs_review" })
    ).items.find((item) => item.transaction.id === agentReviewCandidate.id);
    if (!agentReviewProposal || !agentReview) {
      throw new Error("The agent review proposal fixture was not created.");
    }
    await expect(
      service.resolveReview(
        agentReview.id,
        {
          action: "recategorize",
          categoryId: agentReviewProposal.suggestedCategory?.id,
          confidence: agentReviewProposal.confidence,
          expectedTransactionUpdatedAt: agentReviewProposal.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "The user accepted the current reviewed proposal.",
        },
        agentContext,
      ),
    ).resolves.toMatchObject({ applied: true });
    const staleAgentReviewCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 7,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Everyday Supplies",
        notes: null,
      },
      context,
    );
    const [staleAgentReview] = await database.db
      .insert(financeReviewCases)
      .values({
        rationale: "Review the current evidence.",
        reason: "low_confidence",
        status: "open",
        suggestedCategoryId: shopping.id,
        transactionId: staleAgentReviewCandidate.id,
        userId,
      })
      .returning();
    const staleAgentReviewProposal = (
      await service.proposeCategorizations(userId, { limit: 50, review: "needs_review" })
    ).items.find((item) => item.transaction.id === staleAgentReviewCandidate.id);
    if (!staleAgentReviewProposal || !staleAgentReview) {
      throw new Error("The stale agent review fixture was not created.");
    }
    await database.db
      .update(financeTransactions)
      .set({
        notes: "Changed after the review was displayed.",
        updatedAt: new Date("2026-07-19T12:02:00.000Z"),
      })
      .where(eq(financeTransactions.id, staleAgentReviewCandidate.id));
    await expect(
      service.resolveReview(
        staleAgentReview.id,
        {
          action: "recategorize",
          categoryId: staleAgentReviewProposal.suggestedCategory?.id,
          confidence: staleAgentReviewProposal.confidence,
          expectedTransactionUpdatedAt: staleAgentReviewProposal.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "This accepted review is stale.",
        },
        agentContext,
      ),
    ).rejects.toThrow("changed after the proposal");
    await service.resolveReview(
      staleAgentReview.id,
      {
        action: "recategorize",
        categoryId: shopping.id,
        expectedTransactionUpdatedAt: "2026-07-19T12:02:00.000Z",
        learnMerchant: "never",
        rationale: "The user resolved the stale review in Finance.",
      },
      context,
    );
    await database.db
      .delete(financeTransactions)
      .where(
        inArray(financeTransactions.id, [
          agentReviewCandidate.id,
          policyRaceCandidate.id,
          policyRaceEvidence.id,
          staleAgentReviewCandidate.id,
        ]),
      );
  });

  it("keeps transfer guidance, human decisions and concurrent review outcomes together", async () => {
    const { service, context, agentContext, userId, account, shopping } =
      await manualFinanceFixture("transfers");
    const transferCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 25,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "transfer",
        merchant: "Account movement",
        notes: null,
      },
      context,
    );
    await service.reconcileTransfers(userId);
    const transferReview = (await service.listReviewQueue(userId)).find(
      (item) => item.transaction.id === transferCandidate.id,
    );
    if (!transferReview) throw new Error("Transfer candidate was not queued for review.");
    const categorizationWorkflow = (
      await service.getGuidedSetupContext(userId)
    ).suggestedWorkflows.find((workflow) => workflow.key === "categorization_review");
    expect(categorizationWorkflow).toMatchObject({
      available: true,
      policy: "approved_rule",
      unavailableReason: null,
    });
    const guidedSetupSnapshot = await service.getGuidedSetupContext(userId);
    expect(guidedSetupSnapshot.ledgerHealth.unresolvedReviews).toBe(
      guidedSetupSnapshot.reviewSummary.count,
    );
    await expect(
      service.resolveReview(
        transferReview.id,
        {
          action: "confirm_transfer",
          expectedTransactionUpdatedAt: transferReview.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "An agent may not confirm this transfer.",
        },
        agentContext,
      ),
    ).rejects.toThrow("ambiguous transfer requires an interactive user session");
    await expect(
      service.resolveReview(
        transferReview.id,
        {
          action: "approve",
          expectedTransactionUpdatedAt: transferReview.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "A generic approval must not resolve an ambiguous transfer.",
        },
        context,
      ),
    ).rejects.toThrow("Confirm or recategorize an ambiguous transfer explicitly");
    await expect(
      service.resolveReview(
        transferReview.id,
        { action: "defer", learnMerchant: "never", rationale: "Review this in Finance." },
        context,
      ),
    ).resolves.toEqual({ deferred: true });
    await expect(
      service.resolveReview(
        transferReview.id,
        { action: "defer", learnMerchant: "never", rationale: "Retry after a lost response." },
        context,
      ),
    ).resolves.toEqual({ deferred: true });
    const deferAudits = await database.db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.action, "finance.review_deferred"),
          eq(auditEvents.entityId, transferReview.id),
        ),
      );
    expect(deferAudits).toHaveLength(1);
    const concurrentTransferDecisions = await Promise.allSettled([
      service.resolveReview(
        transferReview.id,
        {
          action: "confirm_transfer",
          expectedTransactionUpdatedAt: transferReview.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "The user confirmed this is movement between owned accounts.",
        },
        context,
      ),
      service.resolveReview(
        transferReview.id,
        {
          action: "confirm_transfer",
          expectedTransactionUpdatedAt: transferReview.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "A concurrent duplicate decision must not overwrite the first.",
        },
        context,
      ),
    ]);
    expect(
      concurrentTransferDecisions.filter((decision) => decision.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      concurrentTransferDecisions.filter((decision) => decision.status === "rejected"),
    ).toHaveLength(1);
    expect(
      concurrentTransferDecisions.find((decision) => decision.status === "fulfilled"),
    ).toMatchObject({
      status: "fulfilled",
      value: {
        applied: true,
        transaction: expect.objectContaining({
          category: "Transfers",
          direction: "transfer",
          needsReview: false,
          reconciliationStatus: "confirmed",
        }),
      },
    });
    await service.reconcileTransfers(userId);
    expect(
      (await service.listReviewQueue(userId)).some(
        (item) => item.transaction.id === transferCandidate.id,
      ),
    ).toBe(false);
    const recategorizedTransfer = await service.createTransaction(
      {
        accountId: account.id,
        amount: 18,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "transfer",
        merchant: "Misclassified purchase",
        notes: null,
      },
      context,
    );
    await service.reconcileTransfers(userId);
    const recategorizedTransferReview = (await service.listReviewQueue(userId)).find(
      (item) => item.transaction.id === recategorizedTransfer.id,
    );
    if (!recategorizedTransferReview) {
      throw new Error("The second transfer candidate was not queued for review.");
    }
    await expect(
      service.resolveReview(
        recategorizedTransferReview.id,
        {
          action: "recategorize",
          categoryId: shopping.id,
          expectedTransactionUpdatedAt: recategorizedTransferReview.transaction.updatedAt,
          learnMerchant: "never",
          nonTransferDirection: "expense",
          rationale: "The user confirmed this was a purchase, not a transfer.",
        },
        context,
      ),
    ).resolves.toMatchObject({
      applied: true,
      transaction: expect.objectContaining({
        category: "Shopping",
        direction: "expense",
        needsReview: false,
        reconciliationStatus: "not_applicable",
      }),
    });
    await service.reconcileTransfers(userId);
    expect(
      (await service.listReviewQueue(userId)).some(
        (item) => item.transaction.id === recategorizedTransfer.id,
      ),
    ).toBe(false);
  });

  it("corrects the date of a manual transaction only, against its current revision", async () => {
    const { service, context, agentContext, userId, account, shopping } =
      await manualFinanceFixture("date");
    const manual = await service.createTransaction(
      {
        accountId: account.id,
        amount: 9,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Dated Shop",
        notes: null,
      },
      context,
    );
    const storedDate = async (id: string) =>
      (
        await database.db
          .select({ transactionDate: financeTransactions.transactionDate })
          .from(financeTransactions)
          .where(eq(financeTransactions.id, id))
      )[0]?.transactionDate;
    const revision = async (id: string) => {
      const [row] = await database.db
        .select({ updatedAt: financeTransactions.updatedAt })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, id));
      if (!row) throw new Error("Transaction revision was not found.");
      return row.updatedAt.toISOString();
    };

    await expect(
      service.updateTransaction(
        manual.id,
        { date: "2026-07-02", expectedTransactionUpdatedAt: "2020-01-01T00:00:00.000Z" },
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      message: "The transaction changed; reload it before editing.",
      status: 409,
    });
    await expect(
      service.updateTransaction(manual.id, { date: "2026-07-02" }, context),
    ).rejects.toMatchObject({ code: "invalid_request", status: 400 });
    await expect(storedDate(manual.id)).resolves.toBe("2026-07-19");

    const dateContext = { ...context, requestId: "manual-finance-date-change" };
    const redated = await service.updateTransaction(
      manual.id,
      { date: "2026-07-02", expectedTransactionUpdatedAt: manual.updatedAt },
      dateContext,
    );
    expect(redated).toMatchObject({ date: "2026-07-02", id: manual.id, notes: null });
    await expect(storedDate(manual.id)).resolves.toBe("2026-07-02");
    await expect(
      database.db
        .select({
          action: auditEvents.action,
          after: auditEvents.after,
          before: auditEvents.before,
        })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, dateContext.requestId)),
    ).resolves.toEqual([
      {
        action: "finance.transaction_updated",
        after: { changedFields: ["date"], date: "2026-07-02" },
        before: { date: "2026-07-19" },
      },
    ]);

    await expect(
      service.updateTransaction(
        manual.id,
        {
          category: "Shopping",
          confidence: 0.99,
          date: "2026-07-03",
          expectedTransactionUpdatedAt: await revision(manual.id),
          rationale: "Agent evidence.",
        },
        { ...agentContext, financePreparedAction: true },
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Change a transaction's date separately from an agent categorization.",
    });
    const combinedContext = { ...context, requestId: "manual-finance-date-and-category" };
    const recategorized = await service.updateTransaction(
      manual.id,
      {
        category: "Shopping",
        date: "2026-07-03",
        expectedTransactionUpdatedAt: await revision(manual.id),
        notes: "Receipt dated the third",
      },
      combinedContext,
    );
    expect(recategorized).toMatchObject({
      category: "Shopping",
      date: "2026-07-03",
      notes: "Receipt dated the third",
    });
    await expect(
      database.db
        .select({
          action: auditEvents.action,
          after: auditEvents.after,
          before: auditEvents.before,
        })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, combinedContext.requestId)),
    ).resolves.toEqual([
      {
        action: "finance.transaction_categorized",
        after: expect.objectContaining({ categoryId: shopping.id, date: "2026-07-03" }),
        before: expect.objectContaining({ categoryId: null, date: "2026-07-02" }),
      },
    ]);
    // A save that leaves the date as it was records only the fields that changed.
    const unchangedContext = { ...context, requestId: "manual-finance-date-unchanged" };
    await service.updateTransaction(
      manual.id,
      {
        date: "2026-07-03",
        expectedTransactionUpdatedAt: await revision(manual.id),
        notes: "Kept",
      },
      unchangedContext,
    );
    await expect(
      database.db
        .select({ after: auditEvents.after, before: auditEvents.before })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, unchangedContext.requestId)),
    ).resolves.toEqual([{ after: { changedFields: ["notes"] }, before: null }]);

    const [plaidAccount] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Synced Bank",
        name: "Synced checking",
        provider: "plaid",
        status: "connected",
        userId,
      })
      .returning();
    if (!plaidAccount) throw new Error("Synced account was not created.");
    const [synced] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: plaidAccount.id,
        amount: 1_200,
        direction: "expense",
        merchant: "Synced Shop",
        transactionDate: "2026-07-19",
        userId,
      })
      .returning();
    if (!synced) throw new Error("Synced transaction was not created.");
    await expect(
      service.updateTransaction(
        synced.id,
        { date: "2026-07-02", expectedTransactionUpdatedAt: synced.updatedAt.toISOString() },
        context,
      ),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "Dates on synced transactions can't be changed.",
      status: 400,
    });
    await expect(storedDate(synced.id)).resolves.toBe("2026-07-19");
    await expect(
      database.db
        .select({ updatedAt: financeTransactions.updatedAt })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, synced.id)),
    ).resolves.toEqual([{ updatedAt: synced.updatedAt }]);
  });

  it.each([
    ["", "", "anonymous"],
    ["old-ref", "old-ref", "identified"],
    ["", "new-ref", "newly identified"],
    ["old-ref", "", "ID removed"],
  ] as const)(
    "holds a legacy date-only import across a month boundary (%s → %s, %s)",
    async (oldId, newId, _case) => {
      const { service, context, userId } = await manualFinanceFixture("legacy-zone");
      await database.db
        .update(users)
        .set({ planningTimezone: "America/New_York" })
        .where(eq(users.id, userId));
      const wallet = await service.createAccount(
        {
          balance: null,
          currencyCode: "USD",
          name: "Imported payments",
          institution: "Zelle",
          provider: "zelle",
        },
        context,
      );
      // The pre-migration importer stored the literal day, no transaction currency,
      // and the source ID or a digest built from the signed amount and file index.
      // The new export omits the first row, so index-based matching alone fails.
      const createdAt = new Date("2026-12-03T10:00:00Z");
      const providerTransactionId = createHash("sha256")
        .update(`zelle:${oldId || "2026-12-01:Cloud:20:1"}`)
        .digest("hex");
      await database.db.insert(financeTransactions).values({
        userId,
        accountId: wallet.id,
        providerTransactionId,
        createdAt,
        transactionDate: "2026-12-01",
        merchant: "Cloud",
        amount: 2000,
        direction: "expense",
      });
      const input = {
        provider: "zelle" as const,
        accountId: wallet.id,
        csv: `Date,Name,Amount,Transaction ID\n2026-12-01T04:59:00Z,Cloud,20,${newId}`,
      };
      if (oldId && newId)
        await expect(
          service.previewCsv(userId, { ...input, csv: input.csv.replace(oldId, "different") }),
        ).resolves.toMatchObject({ importable: 0, ambiguous: 1 });
      await database.db.insert(auditEvents).values({
        userId,
        createdAt,
        entityId: wallet.id,
        entityType: "finance_account",
        action: "finance.csv_imported",
        actorType: "user",
        actorId: userId,
        requestId: crypto.randomUUID(),
        after: { imported: 1, skipped: 1, provider: "zelle" },
      });
      const preview = await service.previewCsv(userId, input);
      expect(preview).toMatchObject({ importable: 0, duplicates: 0, ambiguous: 1 });
      await expect(
        service.importCsv({ ...input, previewRevision: preview.revision }, context),
      ).resolves.toMatchObject({ imported: 0, ambiguous: 1 });
      if (oldId && newId) {
        // A matching ID cannot excuse different amounts or unrelated dates.
        for (const csv of [input.csv.replace(",20,", ",21,"), input.csv.replace("12-01", "12-10")])
          await expect(service.previewCsv(userId, { ...input, csv })).rejects.toMatchObject({
            code: "conflict",
          });
        await expect(
          service.previewCsv(userId, { ...input, csv: input.csv.replace(oldId, "different") }),
        ).resolves.toMatchObject({ importable: 1, ambiguous: 0 });
      }
      expect(
        await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.accountId, wallet.id)),
      ).toMatchObject([{ transactionDate: "2026-12-01", providerTransactionId }]);
    },
  );

  it.each([
    ["", "", true],
    ["stable", "stable", true],
    ["", "stable", false],
    ["stable", "", false],
  ] as const)(
    "retains precise CSV instants and one posting across owner-zone changes (%s → %s)",
    async (first, second, identified) => {
      const { service, context, userId } = await manualFinanceFixture("changed-zone");
      const zone = (planningTimezone: string) =>
        database.db.update(users).set({ planningTimezone }).where(eq(users.id, userId));
      await zone("America/New_York");
      const wallet = await service.createAccount(
        {
          balance: null,
          currencyCode: "USD",
          name: "Imported payments",
          institution: "Zelle",
          provider: "zelle",
        },
        context,
      );
      const input = (id: string, when = "2026-12-01T04:59:00.123Z") => ({
        provider: "zelle" as const,
        accountId: wallet.id,
        csv: `Date,Name,Amount,Transaction ID\n${when},Cloud,20,${id}`,
      });
      await service.importCsv(input(first), context);
      const stale = await service.previewCsv(userId, input(second));
      await zone("Europe/London");
      await expect(
        service.importCsv({ ...input(second), previewRevision: stale.revision }, context),
      ).rejects.toMatchObject({ code: "conflict" });
      const equivalent = input(second, "2026-11-30T23:59:00.123-05:00");
      const summary = await service.previewCsv(userId, equivalent);
      expect(summary).toMatchObject({
        importable: 0,
        duplicates: identified ? 1 : 0,
        ambiguous: identified ? 0 : 1,
      });
      await expect(
        service.importCsv({ ...equivalent, previewRevision: summary.revision }, context),
      ).resolves.toMatchObject({ imported: 0 });
      const ledger = () =>
        database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.accountId, wallet.id));
      expect(await ledger()).toMatchObject([{ transactionDate: "2026-12-01T04:59:00.123Z" }]);
      if (first && second)
        await expect(
          service.previewCsv(userId, input(second, "2026-12-01T05:01Z")),
        ).rejects.toMatchObject({ code: "conflict" });
      // A separate instant that originally landed the following day remains distinct.
      await expect(
        service.importCsv(input("", "2026-12-01T05:01Z"), context),
      ).resolves.toMatchObject({ imported: 1 });
      await zone("America/New_York");
      await expect(service.previewCsv(userId, input(first))).resolves.toMatchObject({
        duplicates: 1,
        importable: 0,
      });
      expect(await ledger()).toHaveLength(2);
    },
  );

  it("matches exact calendar rows before considering legacy alternate days, regardless of file order", async () => {
    const { service, context, userId } = await manualFinanceFixture("separate-dates");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Imported payments",
        institution: "Zelle",
        provider: "zelle",
      },
      context,
    );
    const input = (...dates: string[]) => ({
      accountId: wallet.id,
      provider: "zelle" as const,
      csv: ["Date,Name,Amount", ...dates.map((date) => `${date},Cloud,20`)].join("\n"),
    });
    const instant = "2026-12-01T04:59:00Z",
      plain = "2026-12-01";
    await service.importCsv(input(plain), context);
    await expect(service.previewCsv(userId, input(instant))).resolves.toMatchObject({
      importable: 1,
      ambiguous: 0,
    });
    for (const dates of [
      [instant, plain],
      [plain, instant],
    ])
      await expect(service.previewCsv(userId, input(...dates))).resolves.toMatchObject({
        importable: 1,
        duplicates: 1,
        ambiguous: 0,
      });
  });
  it("holds a legacy Venmo posting even when the old parser used the sender and opposite direction", async () => {
    const { service, context, userId } = await manualFinanceFixture("legacy-signed");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Outgoing payments",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    await database.db.insert(financeTransactions).values(
      [20, 30].map((amount, index) => ({
        userId,
        accountId: wallet.id,
        providerTransactionId: createHash("sha256")
          .update(`venmo:2026-12-01:Sender:-${amount}:${index}`)
          .digest("hex"),
        transactionDate: "2026-12-01",
        merchant: "Sender",
        amount: amount * 100,
        direction: "income" as const,
      })),
    );
    const payment = (amount: number, id = "") =>
      `2026-12-01T04:59Z,Sender,Recipient,Payment,${amount},${id}`;
    const input = (...rows: string[]) => ({
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: ["Datetime,From,To,Type,Amount (total),ID", ...rows].join("\n"),
    });
    for (const rows of [
      [payment(-20), payment(-30)],
      [payment(-30), payment(-20)],
      [payment(-30)],
      [payment(-30, "newly-identified")],
      [payment(-30).replace("T04:59Z", "")],
      [payment(-30, "thirty").replace("T04:59Z", ""), payment(-20).replace("T04:59Z", "")],
      [payment(-30, "thirty"), payment(-20, "twenty")],
    ]) {
      const statement = input(...rows);
      const preview = await service.previewCsv(userId, statement);
      expect(preview).toMatchObject({ importable: 0, ambiguous: rows.length });
      await expect(
        service.importCsv({ ...statement, previewRevision: preview.revision }, context),
      ).resolves.toMatchObject({ imported: 0, ambiguous: rows.length });
    }
    // Only one ambiguous posting can be consumed by each historical entry.
    await expect(
      service.previewCsv(userId, input(payment(-30), payment(-30))),
    ).resolves.toMatchObject({ importable: 1, ambiguous: 1 });
    for (const distinct of [
      payment(-31),
      payment(30),
      payment(30).replace("T04:59Z", ""),
      payment(-30).replace("Sender", "Another sender"),
      payment(-30).replace("12-01", "12-02"),
    ])
      await expect(service.previewCsv(userId, input(distinct))).resolves.toMatchObject({
        importable: 1,
        ambiguous: 0,
      });
  });
  it("recognizes current stable Venmo payments without a currency when an export drops IDs", async () => {
    const { service, context, userId } = await manualFinanceFixture("missing-currency");
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: null,
        name: "Wallet",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const input = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Datetime,From,To,Type,Amount (total),ID\n2026-12-01,Sender,Recipient,Payment,-30,stable",
    };
    await service.importCsv(input, context);
    await expect(
      service.previewCsv(userId, { ...input, csv: input.csv.replace("stable", "") }),
    ).resolves.toMatchObject({ ambiguous: 1, importable: 0 });
    await expect(service.previewCsv(userId, input)).resolves.toMatchObject({
      duplicates: 1,
      importable: 0,
    });
    await expect(
      service.previewCsv(userId, { ...input, csv: input.csv.replace("stable", "new") }),
    ).resolves.toMatchObject({ ambiguous: 0, importable: 1 });
  });
  it("reuses anonymous rows when another export supplies a UTC timestamp for the same posting", async () => {
    const { service, context, userId } = await manualFinanceFixture("incoming-utc");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Venmo transfers",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const input = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Date,Type,Amount (total),ID\n2026-11-30,Standard Transfer,-20,",
    };
    await service.importCsv(input, context);
    const utc = { ...input, csv: input.csv.replace("2026-11-30", "2026-12-01T04:59:00Z") };
    const summary = await service.previewCsv(userId, utc);
    expect(summary).toMatchObject({ duplicates: 1, importable: 0, ambiguous: 0 });
    await expect(
      service.importCsv({ ...utc, previewRevision: summary.revision }, context),
    ).resolves.toMatchObject({ imported: 0, skipped: 1 });
    const midnight = { ...utc, csv: utc.csv.replace("04:59", "05:00") };
    await expect(service.importCsv(midnight, context)).resolves.toMatchObject({
      imported: 1,
      skipped: 0,
    });
    expect(
      (
        await database.db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.accountId, wallet.id))
      )
        .map((row) => row.transactionDate)
        .sort(),
    ).toEqual(["2026-11-30", "2026-12-01T05:00:00.000Z"]);
  });
  it("matches timestamped imports by the owner's posting day across a UTC month boundary", async () => {
    const { service, context, userId } = await manualFinanceFixture("import-calendar");
    await database.db
      .update(users)
      .set({ planningTimezone: "America/New_York" })
      .where(eq(users.id, userId));
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Signed export",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const input = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Date,Type,Amount (total),ID\n2026-11-30,Standard Transfer,-20,payout",
    };
    await expect(
      service.previewCsv(userId, { ...input, accountId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ code: "not_found" });
    await service.importCsv(input, context);
    const stored = () =>
      database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.accountId, wallet.id));
    const [saved] = await stored();
    if (!saved) throw new Error("Missing imported transfer");
    const posted = "2026-12-01T04:59:00Z";
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: posted, currencyCode: null })
      .where(eq(financeTransactions.id, saved.id));
    const summary = await service.previewCsv(userId, input);
    expect(summary).toMatchObject({ duplicates: 1, importable: 0, ambiguous: 0 });
    await expect(
      service.importCsv({ ...input, previewRevision: summary.revision }, context),
    ).resolves.toMatchObject({ imported: 0, skipped: 1 });
    const timestamped = { ...input, csv: input.csv.replace("2026-11-30", posted) };
    const duplicate = await service.previewCsv(userId, timestamped);
    expect(duplicate).toMatchObject({ duplicates: 1, importable: 0 });
    await expect(
      service.importCsv({ ...timestamped, previewRevision: duplicate.revision }, context),
    ).resolves.toMatchObject({ imported: 0, skipped: 1 });
    const anonymous = { ...input, csv: input.csv.replace("payout", "") };
    await expect(service.previewCsv(userId, anonymous)).resolves.toMatchObject({
      ambiguous: 1,
      importable: 0,
    });
    await expect(
      service.previewCsv(userId, { ...anonymous, csv: anonymous.csv.replace("11-30", "12-01") }),
    ).resolves.toMatchObject({ ambiguous: 0, importable: 1 });
    expect(await stored()).toMatchObject([{ id: saved.id, transactionDate: posted }]);
    await database.db
      .update(financeTransactions)
      .set({ transactionDate: "2026-12-01T05:00:00Z" })
      .where(eq(financeTransactions.id, saved.id));
    await expect(service.previewCsv(userId, anonymous)).resolves.toMatchObject({
      ambiguous: 0,
      importable: 1,
    });
    await expect(
      service.importCsv({ ...input, previewRevision: summary.revision }, context),
    ).rejects.toMatchObject({ code: "conflict" });
  });
  it.each([
    ["", "new-id"],
    ["old-id", ""],
    ["", ""],
  ])("holds a CSV overlap after a note changes (%s to %s)", async (initial, incoming) => {
    const { service, context, userId } = await manualFinanceFixture("csv-edit");
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Wallet",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const input = (...rows: string[]) => ({
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: [
        "Date,Type,Amount (total),Name,Note,ID",
        ...rows.map((row) => "2026-07-01,Payment,-20,Shop," + row),
      ].join("\n"),
    });
    await service.importCsv(input("Lunch," + initial), context);
    await database.db
      .update(financeTransactions)
      .set({ notes: "Work lunch" })
      .where(eq(financeTransactions.accountId, wallet.id));
    for (const note of ["Lunch", "Edited", ""]) {
      const next = input(note + "," + incoming);
      const preview = await service.previewCsv(userId, next);
      expect(preview).toMatchObject({ importable: 0, ambiguous: 1 });
      await expect(
        service.importCsv({ ...next, previewRevision: preview.revision }, context),
      ).resolves.toMatchObject({ imported: 0, ambiguous: 1 });
    }
    const repeated = input("Lunch," + incoming, "Second meal," + (incoming ? "second-id" : ""));
    await expect(service.previewCsv(userId, repeated)).resolves.toMatchObject({
      importable: 1,
      ambiguous: 1,
    });
    const saved = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, wallet.id));
    expect(saved).toMatchObject([{ notes: "Work lunch" }]);
  });
  it("holds an unlabelled signed digest even when the user edited its note and the account has no currency", async () => {
    const { service, userId, context } = await manualFinanceFixture("csv-legacy-note");
    const wallet = await service.createAccount(
      {
        name: "Old wallet",
        balance: null,
        currencyCode: null,
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const key = JSON.stringify(["2026-07-01", "expense", 2000, null, "Shop", "Lunch"]);
    await database.db.insert(financeTransactions).values({
      accountId: wallet.id,
      userId,
      transactionDate: "2026-07-01",
      merchant: "Shop",
      notes: "Edited",
      amount: 2000,
      direction: "expense",
      currencyCode: null,
      providerTransactionId: createHash("sha256")
        .update(`venmo:anonymous:fallback:${key}:1`)
        .digest("hex"),
    });
    const input = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Date,Type,Amount (total),Name,Note,ID\n2026-07-01,Payment,-20,Shop,Lunch,new-ref",
    };
    await expect(service.previewCsv(userId, input)).resolves.toMatchObject({
      importable: 0,
      ambiguous: 1,
    });
  });
  it.each(["2026-07-01", "2026-07-01T16:00Z"])(
    "reconciles opposite signed anonymous transfers by source direction on %s",
    async (date) => {
      const { service, context, userId } = await manualFinanceFixture("transfer-sign");
      const wallet = await service.createAccount(
        {
          balance: null,
          currencyCode: "USD",
          name: "Wallet",
          institution: "Venmo",
          provider: "venmo",
        },
        context,
      );
      const input = (...amounts: string[]) => ({
        accountId: wallet.id,
        provider: "venmo" as const,
        csv: [
          "Date,Type,Amount (total),Name",
          ...amounts.map((amount) => date + ",Standard Transfer," + amount + ",Bank"),
        ].join("\n"),
      });
      await service.importCsv(input("-20"), context);
      await expect(service.previewCsv(userId, input("20"))).resolves.toMatchObject({
        importable: 1,
        duplicates: 0,
        ambiguous: 0,
      });
      await service.importCsv(input("20"), context);
      for (const amounts of [["20", "-20"], ["-20", "20"], ["20"], ["-20"]]) {
        const next = input(...amounts);
        const preview = await service.previewCsv(userId, next);
        expect(preview).toMatchObject({ importable: 0, duplicates: amounts.length, ambiguous: 0 });
        await expect(
          service.importCsv({ ...next, previewRevision: preview.revision }, context),
        ).resolves.toMatchObject({ imported: 0, skipped: amounts.length });
      }
      const prior = await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.accountId, wallet.id));
      expect(prior).toHaveLength(2);
      // Prior clients generated one unsigned ordinal sequence for both signs.
      for (const [i, entry] of prior.entries()) {
        const oldIdentity = JSON.stringify([date, "transfer", 2000, "USD", "Bank", null]);
        const hash = createHash("sha256")
          .update("venmo:anonymous:fallback:" + oldIdentity + ":" + (i + 1))
          .digest("hex");
        await database.db
          .update(financeTransactions)
          .set({ providerTransactionId: "anonymous:" + hash })
          .where(eq(financeTransactions.id, entry.id));
      }
      await expect(service.previewCsv(userId, input("20", "-20"))).resolves.toMatchObject({
        importable: 0,
        ambiguous: 2,
      });
      await expect(service.previewCsv(userId, input("20", "20"))).resolves.toMatchObject({
        importable: 1,
        ambiguous: 1,
      });
    },
  );
  it("holds anonymous transfer repairs, including legacy digests, apart from unrelated manual entries", async () => {
    const { service, context, userId } = await manualFinanceFixture("legacy-transfer");
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Signed export",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const input = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Date,Type,Amount (total),ID\n2026-07-01,Standard Transfer,-20,",
    };
    await expect(
      service.previewCsv(userId, { ...input, csv: "Date,Amount,Status\n2026-07-01,10,Cancelled" }),
    ).resolves.toMatchObject({ importable: 0, unsupported: 1 });
    await service.importCsv(input, context);
    const [saved] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, wallet.id));
    if (!saved) throw new Error("Missing anonymous transfer");
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: null })
      .where(eq(financeTransactions.id, saved.id));
    await database.db.insert(financeTransactions).values({
      userId,
      accountId: wallet.id,
      transactionDate: "2026-07-01",
      merchant: "Manual",
      amount: 100,
      direction: "expense",
    });
    await expect(service.previewCsv(userId, input)).resolves.toMatchObject({
      ambiguous: 1,
      duplicates: 0,
      importable: 0,
    });
    const identity = JSON.stringify(["2026-07-01", "transfer", 2000, "USD", saved.merchant, null]);
    const legacy = createHash("sha256")
      .update("venmo:anonymous:fallback:" + identity + ":1")
      .digest("hex");
    await database.db
      .update(financeTransactions)
      .set({ providerTransactionId: legacy })
      .where(eq(financeTransactions.id, saved.id));
    await expect(
      service.previewCsv(userId, { ...input, csv: input.csv + "new-id" }),
    ).resolves.toMatchObject({ ambiguous: 1, importable: 0 });
  });
  it("repairs only the reviewed direction of identified signed transfers", async () => {
    const { service, context, userId } = await manualFinanceFixture("signed-transfers");
    const wallet = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        name: "Signed export",
        institution: "Venmo",
        provider: "venmo",
      },
      context,
    );
    const signedInput = {
      accountId: wallet.id,
      provider: "venmo" as const,
      csv: "Date,Type,Amount (total),ID\n2026-07-01,Standard Transfer,-20,transfer-1",
    };
    await expect(service.importCsv(signedInput, context)).resolves.toMatchObject({ imported: 1 });
    const [signed] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.accountId, wallet.id));
    expect(signed).toMatchObject({ direction: "transfer", providerDirection: "expense" });
    await expect(
      service.previewCsv(userId, { ...signedInput, csv: signedInput.csv.replace("-20", "20") }),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: null })
      .where(eq(financeTransactions.accountId, wallet.id));
    const repair = await service.previewCsv(userId, signedInput);
    expect(repair).toMatchObject({ importable: 0, directionRepairs: 1 });
    await expect(service.importCsv(signedInput, context)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(
      service.importCsv({ ...signedInput, previewRevision: repair.revision }, context),
    ).resolves.toMatchObject({ imported: 0, directionRepairs: 1 });
    expect(
      await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.accountId, wallet.id)),
    ).toMatchObject([{ id: signed?.id, providerDirection: "expense" }]);
  });
  it("preserves the manual ledger through learning, import, budgets and guidance-fenced deletion", async () => {
    const { service, context, userId, account, shopping } = await manualFinanceFixture("ledger");
    const review = await service.createTransaction(
      {
        accountId: account.id,
        amount: 6,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Mystery Shop",
        notes: null,
      },
      context,
    );
    // Preserve the same posted/pending and transfer contributions as the original journey.
    // Their edge-case mutations are covered above; this fixture makes the aggregate explicit.
    for (const item of [
      { amount: 12.5, category: null, merchant: "Trader Joe's" },
      { amount: 7, category: null, merchant: "Revision Race" },
      { amount: 1, category: "Shopping", merchant: "Single Evidence" },
      { amount: 2, category: "Shopping", merchant: "Single Evidence" },
      { amount: 3, category: "Shopping", merchant: "Everyday Supplies" },
      { amount: 4, category: "Shopping", merchant: "Everyday Supplies" },
      { amount: 5, category: "Shopping", merchant: "Everyday Supplies" },
    ]) {
      await service.createTransaction(
        {
          ...item,
          accountId: account.id,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          notes: item.merchant === "Revision Race" ? "Changed after preview" : null,
        },
        context,
      );
    }
    await database.db.insert(financeTransactions).values({
      accountId: account.id,
      amount: 800,
      category: "Shopping",
      categoryId: shopping.id,
      direction: "expense",
      merchant: "Pending Card Hold",
      needsReview: false,
      pending: true,
      transactionDate: "2026-07-19",
      userId,
    });
    // Exercise transfer recognition and both human decisions before the aggregate read.
    for (const [amount, merchant, action] of [
      [25, "Account movement", "confirm_transfer"],
      [18, "Misclassified purchase", "recategorize"],
    ] as const) {
      const candidate = await service.createTransaction(
        {
          accountId: account.id,
          amount,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "transfer",
          merchant,
          notes: null,
        },
        context,
      );
      await service.reconcileTransfers(userId);
      const queued = (await service.listReviewQueue(userId)).find(
        (item) => item.transaction.id === candidate.id,
      );
      if (!queued) throw new Error("Ledger transfer was not queued for review.");
      await service.resolveReview(
        queued.id,
        {
          action,
          ...(action === "recategorize"
            ? { categoryId: shopping.id, nonTransferDirection: "expense" as const }
            : {}),
          expectedTransactionUpdatedAt: queued.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "Preserve the ledger fixture's human transfer decision.",
        },
        context,
      );
      await service.reconcileTransfers(userId);
    }
    const change = {
      operation: "create" as const,
      merchant: review.rawMerchant ?? review.merchant,
      category: "Shopping",
    };
    const rulePreview = await service.previewFinanceRule(userId, change);
    expect(rulePreview).toMatchObject({ prior: null, category: "Shopping" });
    await expect(
      service.updateTransaction(review.id, { category: "Shopping", learnMerchant: true }, context),
    ).rejects.toThrow("Preview the current merchant rule");
    await service.updateTransaction(
      review.id,
      { category: "Shopping", learnMerchant: true, rulePreviewRevision: rulePreview.revision },
      context,
    );
    await expect(
      service.createTransaction(
        {
          accountId: account.id,
          amount: 8,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Mystery Shop #4821",
          notes: null,
        },
        context,
      ),
    ).resolves.toMatchObject({
      category: "Shopping",
      categoryConfidence: 1,
      needsReview: false,
    });
    await expect(
      service.updateTransaction(review.id, { category: null }, context),
    ).resolves.toMatchObject({
      category: null,
      categoryConfidence: null,
      needsReview: true,
    });
    await expect(
      service.createTransaction(
        {
          accountId: account.id,
          amount: 8,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Mystery Shop #9137",
          notes: null,
        },
        context,
      ),
    ).resolves.toMatchObject({ category: "Shopping", needsReview: false });
    expect(await service.previewFinanceRule(userId, change)).toMatchObject({
      prior: { category: "Shopping" },
    });
    await expect(
      service.updateTransaction(
        review.id,
        { category: "Shopping", learnMerchant: true, rulePreviewRevision: rulePreview.revision },
        context,
      ),
    ).rejects.toThrow("Preview the current merchant rule");
    await expect(
      service.updateTransaction(review.id, { category: "Personal", learnMerchant: false }, context),
    ).resolves.toMatchObject({ category: "Personal", needsReview: false });
    await expect(
      service.updateTransaction(review.id, { notes: "Needs a receipt" }, context),
    ).resolves.toMatchObject({
      notes: "Needs a receipt",
    });
    await expect(
      service.createTransaction(
        {
          accountId: account.id,
          amount: 5,
          category: "Gifts",
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Gift shop",
          notes: null,
        },
        context,
      ),
    ).resolves.toMatchObject({ category: "Gifts", categoryConfidence: 1, needsReview: false });
    await expect(
      service.createTransaction(
        {
          accountId: account.id,
          amount: 4,
          category: "Shopping",
          categoryConfidence: 0.5,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Unknown shop",
          notes: null,
        },
        context,
      ),
    ).resolves.toMatchObject({ category: "Shopping", categoryConfidence: 0.5, needsReview: true });
    const imported = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        institution: "PayPal",
        name: "PayPal export",
        provider: "paypal",
      },
      context,
    );
    expect(imported).toMatchObject({
      balance: null,
      status: "manual",
      lastSyncedAt: null,
      synchronization: { state: "stale", recovery: null },
    });
    await expect(
      service.importCsv(
        {
          accountId: imported.id,
          csv: "Date,Name,Amount,Transaction ID\n07/19/2026,Trader Joe's,14.25,paypal-1",
          provider: "paypal",
        },
        context,
      ),
    ).resolves.toEqual({ imported: 1, skipped: 0 });
    await expect(
      service.importCsv(
        {
          accountId: imported.id,
          csv: "Date,Name,Amount,Transaction ID\n07/19/2026,Trader Joe's,14.25,paypal-1",
          provider: "paypal",
        },
        context,
      ),
    ).resolves.toEqual({ imported: 0, skipped: 1 });
    await expect(
      service.importCsv(
        {
          accountId: imported.id,
          csv: "Date,Name,Amount\n2026-07-19,Ignored,2",
          provider: "venmo",
        },
        context,
      ),
    ).rejects.toThrow("Choose a venmo account");
    await expect(
      service.importCsv(
        {
          accountId: imported.id,
          csv: "Date,Amount\nnot-a-date,10",
          provider: "paypal",
        },
        context,
      ),
    ).rejects.toThrow("date that cannot be read");
    const header = "Date,Name,Amount,Status,Currency";
    const same = "2026-02-15,Same shop,12,Completed,USD";
    const other = "2026-02-14,Other,10,Completed,USD";
    const exportInput = {
      provider: "paypal" as const,
      accountId: imported.id,
      csv: [header, same, other, same, "2026-02-15,Ignored,3,Cancelled,EUR"].join("\n"),
    };
    const summary = await service.previewCsv(userId, exportInput);
    expect(summary).toMatchObject({ importable: 3, unsupported: 1 });
    await expect(
      service.importCsv({ ...exportInput, previewRevision: summary.revision }, context),
    ).resolves.toMatchObject({ imported: 3, skipped: 1, unsupported: 1 });
    await expect(
      service.importCsv({ ...exportInput, previewRevision: summary.revision }, context),
    ).rejects.toThrow("Preview the export again");
    await expect(
      service.importCsv(
        { ...exportInput, csv: [header, other, same, same, same].join("\n") },
        context,
      ),
    ).resolves.toMatchObject({ imported: 1, skipped: 3 });
    const overlap = (...ids: string[]) => ({
      ...exportInput,
      csv: [
        `${header},Transaction ID`,
        ...ids.map((id) => `2026-01-19,Bookshop,20,Completed,USD,${id}`),
      ].join("\n"),
    });
    await expect(service.importCsv(overlap(""), context)).resolves.toMatchObject({ imported: 1 });
    await expect(service.previewCsv(userId, overlap("new-id"))).resolves.toMatchObject({
      importable: 0,
      ambiguous: 1,
    });
    await expect(service.importCsv(overlap("new-id"), context)).resolves.toMatchObject({
      imported: 0,
      ambiguous: 1,
    });
    await expect(service.importCsv(overlap("new-id", "second-id"), context)).resolves.toMatchObject(
      { imported: 1, ambiguous: 1 },
    );
    await expect(service.importCsv(overlap("second-id", "new-id"), context)).resolves.toMatchObject(
      { imported: 0, ambiguous: 1 },
    );
    const stable = (...ids: string[]) => ({
      ...exportInput,
      csv: overlap(...ids).csv.replaceAll("Bookshop", "Bookshop 2"),
    });
    await expect(service.importCsv(stable("other-id", "last-id"), context)).resolves.toMatchObject({
      imported: 2,
    });
    await expect(service.importCsv(stable(""), context)).resolves.toMatchObject({
      imported: 0,
      ambiguous: 1,
    });
    await expect(
      service.updateTransaction("00000000-0000-4000-8000-000000000000", { notes: "Nope" }, context),
    ).rejects.toThrow("transaction was not found");
    await reviewedCreateBudget(
      service,
      { category: "Groceries", limit: 400, month: "2026-07" },
      context,
    );
    const overview = await service.listOverview(userId);
    expect(overview).toMatchObject({ reviewCount: 2, spendingThisMonth: 97.75 });
    expect(overview.budgets).toHaveLength(1);
    await expect(service.listOverview(userId, "2026-06")).resolves.toMatchObject({
      budgets: [],
      spendingThisMonth: 0,
      transactions: [],
    });
    await database.db.insert(domainProfiles).values({
      categories: [],
      domain: "finances",
      instructions: [],
      objective: "Keep account meanings durable.",
      preferences: {},
      sourceContexts: [
        {
          notes: null,
          purpose: "Daily spending",
          sourceId: account.id,
          sourceLabel: account.name,
        },
      ],
      status: "active",
      summary: "The wallet is in scope.",
      userId,
    });
    await expect(service.deleteAccount(account.id, context)).rejects.toThrow(
      "Remove this account from active approved Finance guidance",
    );
    await database.db
      .delete(domainProfiles)
      .where(and(eq(domainProfiles.userId, userId), eq(domainProfiles.domain, "finances")));
    await service.deleteAccount(account.id, context);
    expect((await service.listOverview(userId)).accounts).not.toContainEqual(
      expect.objectContaining({ id: account.id }),
    );
    await expect(service.deleteAccount(account.id, context)).rejects.toThrow(
      "financial account was not found",
    );
  });

  it("uses the planning-timezone month for Finance guided setup", async () => {
    const timezoneUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: timezoneUserId,
      displayName: "Timezone Finance",
      email: `timezone-finance-${timezoneUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "America/Los_Angeles",
    });
    const service = createFinanceService({
      db: database.db,
      now: () => new Date("2026-08-01T00:30:00.000Z"),
    });
    await expect(service.getGuidedSetupContext(timezoneUserId)).resolves.toMatchObject({
      asOf: "2026-08-01T00:30:00.000Z",
      budgetSummary: { month: "2026-07" },
      ledgerHealth: { asOf: "2026-08-01T00:30:00.000Z", unresolvedReviews: 0 },
      reviewSummary: { count: 0 },
    });
  });

  it("rolls back default categories when manual account onboarding fails", async () => {
    const atomicUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: atomicUserId,
      displayName: "Atomic Finance",
      email: `atomic-finance-${atomicUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    await expect(
      service.createAccount(
        { balance: 10, institution: "Atomic Bank", name: "Checking", provider: "manual" },
        {
          principal: financePrincipal(atomicUserId),
          requestId: null as unknown as string,
        },
      ),
    ).rejects.toThrow();
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, atomicUserId)),
    ).resolves.toHaveLength(0);
    await expect(
      database.db.select().from(financeAccounts).where(eq(financeAccounts.userId, atomicUserId)),
    ).resolves.toHaveLength(0);
  });

  it("reconnects an owned existing Plaid Item without exchanging tokens or resetting its ledger cursors", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Update mode",
      email: `update-mode-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const exchangePublicToken = vi
      .fn()
      .mockResolvedValue({ accessToken: "existing-access", itemId: "existing-item" });
    const createLinkToken = vi.fn(async (input: { accessToken?: string }) =>
      input.accessToken ? "update-link" : crypto.randomUUID(),
    );
    const getItem = vi.fn().mockResolvedValue({ itemId: "existing-item" });
    const getAccounts = vi.fn().mockResolvedValue([
      {
        accountId: "existing-account",
        balanceCurrent: 10,
        currencyCode: "USD",
        name: "Provider checking",
        officialName: null,
      },
    ]);
    const plaid = {
      getHostedLinkResult: directResults,
      createLinkToken,
      validateCredentials: async () => undefined,
      exchangePublicToken,
      getItem,
      getAccounts,
      syncTransactions: async () => ({
        added: [],
        modified: [],
        removed: [],
        hasMore: false,
        nextCursor: "unused",
        transactionsUpdateStatus: null,
      }),
    };
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const context = { principal: financePrincipal(userId), requestId: "update-mode" };
    const [account] = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "initial-token"),
        publicToken: "initial-token",
        institution: "Fixture",
      },
      context,
    );
    if (!account) throw new Error("Reconnect fixture missing.");
    const [item] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, userId));
    if (!item) throw new Error("Reconnect Item missing.");
    await database.db
      .update(financeProviderItems)
      .set({ syncCursor: "preserved-item-cursor", syncState: "current", nextSyncAt: null })
      .where(eq(financeProviderItems.id, item.id));
    await database.db
      .update(financeAccounts)
      .set({
        syncCursor: "preserved-account-cursor",
        syncErrorCode: "plaid_account_missing_from_item",
        syncError: "Missing account",
        syncErrorCategory: "authorization",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncState: "blocked",
        name: "My renamed checking",
        status: "needs_reauth",
        nextSyncAt: null,
      })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      service.createPlaidLinkToken(financePrincipal(userId), account.id),
    ).resolves.toEqual({ linkToken: "update-link", intentId: null });
    expect(createLinkToken).toHaveBeenCalledWith(
      // The bank stopped sharing this account, so the person must be able to choose it again.
      expect.objectContaining({ accessToken: "existing-access", accountSelection: true }),
    );
    // Without the iPhone redirect setting, naming the iPhone app changes nothing in the request.
    const unset = createLinkToken.mock.calls.at(-1)?.[0];
    await service.createPlaidLinkToken(financePrincipal(userId), account.id, "ios");
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual(unset);
    await service.createPlaidLinkToken(financePrincipal(userId));
    const unsetConnect = createLinkToken.mock.calls.at(-1)?.[0];
    expect(unsetConnect).not.toHaveProperty("accountSelection");
    await service.createPlaidLinkToken(financePrincipal(userId), undefined, "ios");
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual(unsetConnect);
    expect(unset).not.toHaveProperty("redirectUri");
    expect(unsetConnect).not.toHaveProperty("redirectUri");
    // With it, only the iPhone app's tokens carry the redirect, in connect and update mode.
    const redirectUri = "https://app.example.com/plaid/return";
    const configured = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
      plaidIosRedirectUri: redirectUri,
    });
    await configured.createPlaidLinkToken(financePrincipal(userId), account.id);
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual(unset);
    await configured.createPlaidLinkToken(financePrincipal(userId));
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual(unsetConnect);
    await configured.createPlaidLinkToken(financePrincipal(userId), account.id, "ios");
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual({ ...unset, redirectUri });
    await configured.createPlaidLinkToken(financePrincipal(userId), undefined, "ios");
    expect(createLinkToken.mock.calls.at(-1)?.[0]).toEqual({ ...unsetConnect, redirectUri });
    await expect(
      service.createPlaidLinkToken(financePrincipal(crypto.randomUUID()), account.id),
    ).rejects.toMatchObject({ code: "not_found" });
    const authorization = await loadFinanceAuthorization({
      db: database.db,
      principal: financePrincipal(userId),
      requestId: "update-complete",
    });
    const input = { idempotencyKey: "update-completion" };
    await expect(service.completePlaidReconnect(account.id, input, authorization)).resolves.toEqual(
      { accountId: account.id, authorizationVerified: true, synchronizationScheduled: true },
    );
    await service.completePlaidReconnect(account.id, input, authorization);
    expect(
      await database.db
        .select()
        .from(financeAccountGaps)
        .where(eq(financeAccountGaps.accountId, account.id)),
    ).toMatchObject([{ previousCursor: null, restoredAt: null, itemRecordId: item.id }]);
    expect(exchangePublicToken).toHaveBeenCalledExactlyOnceWith("initial-token");
    expect(getItem).toHaveBeenCalledOnce();
    const [savedItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    const [savedAccount] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.id, account.id));
    expect(savedItem).toMatchObject({
      syncCursor: "preserved-item-cursor",
      nextSyncAt: now,
      syncState: "stale",
    });
    expect(savedAccount).toMatchObject({
      syncCursor: "preserved-account-cursor",
      name: "My renamed checking",
      status: "connected",
    });
    const otherOwnerId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: otherOwnerId,
      displayName: "Other reconnect owner",
      email: `other-reconnect-${otherOwnerId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await expect(
      service.completePlaidReconnect(
        account.id,
        { idempotencyKey: "other-owner" },
        { ...authorization, userId: otherOwnerId, actorId: otherOwnerId },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await database.db.delete(users).where(eq(users.id, otherOwnerId));
    getAccounts.mockResolvedValueOnce([]);
    await expect(
      service.completePlaidReconnect(
        account.id,
        { idempotencyKey: "missing-account" },
        authorization,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    getItem.mockResolvedValueOnce({ itemId: "wrong-item" });
    await expect(
      service.completePlaidReconnect(account.id, { idempotencyKey: "wrong-item" }, authorization),
    ).rejects.toMatchObject({ code: "conflict" });
    getItem.mockRejectedValueOnce(new Error("Synthetic provider unavailable"));
    await expect(
      service.completePlaidReconnect(
        account.id,
        { idempotencyKey: "provider-failure" },
        authorization,
      ),
    ).rejects.toThrow("Synthetic provider unavailable");
    const claimId = crypto.randomUUID();
    await database.db
      .update(financeProviderItems)
      .set({
        syncClaimId: claimId,
        syncClaimOwner: "worker",
        syncClaimGeneration: 1,
        syncClaimStartedAt: now,
        syncClaimExpiresAt: new Date(now.getTime() + 60_000),
      })
      .where(eq(financeProviderItems.id, item.id));
    await expect(
      service.completePlaidReconnect(account.id, { idempotencyKey: "active-claim" }, authorization),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.db
      .update(financeProviderItems)
      .set({ syncClaimExpiresAt: new Date(now.getTime() - 1) })
      .where(eq(financeProviderItems.id, item.id));
    await expect(
      service.completePlaidReconnect(
        account.id,
        { idempotencyKey: "expired-claim" },
        authorization,
      ),
    ).resolves.toMatchObject({ synchronizationScheduled: true });
    const [recovered] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.id, item.id));
    expect(recovered).toMatchObject({
      syncClaimId: null,
      syncClaimOwner: null,
      syncClaimGeneration: null,
      syncCursor: "preserved-item-cursor",
    });
    const unconfigured = createFinanceService({ db: database.db, now: () => now, plaid });
    await expect(unconfigured.createPlaidLinkToken(context.principal)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    await expect(
      unconfigured.createPlaidLinkToken(context.principal, account.id),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      unconfigured.completePlaidReconnect(
        account.id,
        { idempotencyKey: "missing-key" },
        authorization,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      unconfigured.exchangePlaidToken(
        { intentId: crypto.randomUUID(), institution: null, publicToken: "no-key" },
        context,
      ),
    ).rejects.toMatchObject({ code: "service_unavailable" });
    await database.db
      .update(financeAccounts)
      .set({
        syncClaimId: crypto.randomUUID(),
        syncClaimExpiresAt: new Date(now.getTime() + 60000),
      })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      service.completePlaidReconnect(account.id, { idempotencyKey: "account-busy" }, authorization),
    ).rejects.toThrow(/synchronizing/);
    await database.db
      .update(financeAccounts)
      .set({ syncClaimId: null, syncClaimExpiresAt: null })
      .where(eq(financeAccounts.id, account.id));
    await database.db
      .update(financeProviderItems)
      .set({ encryptedCredentials: encryptJson({ accessToken: "" }, key) })
      .where(eq(financeProviderItems.id, item.id));
    await expect(service.createPlaidLinkToken(context.principal, account.id)).rejects.toMatchObject(
      { code: "conflict" },
    );
    await expect(
      service.completePlaidReconnect(
        account.id,
        { idempotencyKey: "unusable-token" },
        authorization,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(exchangePublicToken).toHaveBeenCalledOnce();
    await database.db.delete(users).where(eq(users.id, userId));
  });

  it("verifies the originating Link before claiming either of two swapped direct callbacks", async () => {
    const a = crypto.randomUUID(),
      b = crypto.randomUUID();
    await database.db.insert(users).values(
      [a, b].map((id) => ({
        id,
        displayName: "Bank sign-in",
        email: `${id}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })),
    );
    const first = await signInForBank(financePrincipal(a)),
      second = await signInForBank(financePrincipal(b));
    const fallback = plaidFetch();
    let result: "ok" | "unavailable" | "empty" | "multiple" | "mismatch" | "logout" = "ok";
    let reads = 0,
      exchanges = 0;
    const plaid = createPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      secret: "secret",
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        const request = JSON.parse(String(init?.body));
        if (path === "/link/token/create")
          return Response.json({
            link_token: request.user.client_user_id === a ? "link-alpha" : "link-beta",
          });
        if (path === "/link/token/get") {
          reads++;
          const token = request.link_token === "link-alpha" ? "public-token-a" : "public-token-b";
          if (result === "unavailable")
            return Response.json({ error_code: "RATE_LIMIT_EXCEEDED" }, { status: 429 });
          if (result === "logout") await database.db.delete(sessions).where(eq(sessions.userId, b));
          const tokens =
            result === "empty" ? [] : result === "multiple" ? [token, "unexpected"] : [token];
          return Response.json({
            link_token: result === "mismatch" ? "invalid-origin" : request.link_token,
            link_sessions: [
              { results: { item_add_results: tokens.map((public_token) => ({ public_token })) } },
            ],
          });
        }
        if (path === "/item/public_token/exchange") exchanges++;
        return fallback(input, init);
      },
    });
    const options = { db: database.db, now: () => now, encryptionKey: key };
    const service = createFinanceService({ ...options, plaid });
    const begin = async (principal: Principal, publicToken: string) => {
      const { intentId } = await service.createPlaidLinkToken(principal);
      if (!intentId) throw new Error("Missing intent");
      return { intentId, institution: null, publicToken };
    };
    const left = await begin(first, "public-token-a"),
      right = await begin(second, "public-token-b");
    await expect(begin(second, "another")).rejects.toMatchObject({ code: "service_unavailable" });
    const context = (principal: Principal) => ({ principal, requestId: crypto.randomUUID() });
    const exchange = (principal: Principal, input: typeof left) =>
      service.exchangePlaidToken(input, context(principal));
    await expect(
      service.createPlaidLinkToken({ ...first, actorType: "agent" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const wrongKey = Buffer.alloc(32, 12).toString("base64");
    await expect(
      createFinanceService({ ...options, plaid, encryptionKey: wrongKey }).exchangePlaidToken(
        left,
        context(first),
      ),
    ).rejects.toMatchObject({ details: { recovery: "verification_unavailable" } });
    const issued = await database.db
      .select()
      .from(financePlaidLinkIntents)
      .where(inArray(financePlaidLinkIntents.id, [left.intentId, right.intentId]));
    const encrypted = (id: string) => issued.find((row) => row.id === id)?.encryptedLinkToken;
    const replace = (fromId: string) =>
      database.db
        .update(financePlaidLinkIntents)
        .set({ encryptedLinkToken: encrypted(fromId) })
        .where(eq(financePlaidLinkIntents.id, left.intentId));
    await replace(right.intentId);
    await expect(exchange(first, left)).rejects.toMatchObject({
      details: { recovery: "verification_unavailable" },
    });
    await replace(left.intentId);
    expect(reads).toBe(0);
    await expect(
      exchange(first, { ...left, publicToken: right.publicToken }),
    ).rejects.toMatchObject({ details: { recovery: "restart_connection" } });
    await expect(
      exchange(second, { ...right, publicToken: left.publicToken }),
    ).rejects.toMatchObject({ details: { recovery: "restart_connection" } });
    for (const mode of ["unavailable", "empty", "multiple", "mismatch"] as const) {
      result = mode;
      await expect(exchange(first, left)).rejects.toMatchObject({
        details: {
          recovery:
            mode === "multiple"
              ? "restart_connection"
              : mode === "mismatch"
                ? "verification_unavailable"
                : "verification_delayed",
        },
      });
    }
    const { getHostedLinkResult: _, ...unsupported } = plaid;
    await expect(
      createFinanceService({ ...options, plaid: unsupported }).exchangePlaidToken(
        left,
        context(first),
      ),
    ).rejects.toMatchObject({ details: { recovery: "verification_unavailable" } });
    result = "logout";
    await expect(exchange(second, right)).rejects.toMatchObject({ code: "forbidden" });
    expect(exchanges).toBe(0);
    const rows = await database.db
      .select()
      .from(financePlaidLinkIntents)
      .where(inArray(financePlaidLinkIntents.id, [left.intentId, right.intentId]));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toMatchObject({
        publicTokenDigest: null,
        claimedAt: null,
        encryptedLinkToken: expect.any(Object),
      });
      expect(JSON.stringify(row)).not.toMatch(/link-alpha|link-beta|public-token-[ab]/);
    }
    result = "ok";
    await expect(exchange(first, left)).resolves.toHaveLength(2);
    const beforeReplay = reads;
    result = "unavailable";
    await expect(exchange(first, left)).resolves.toHaveLength(2);
    expect(reads).toBe(beforeReplay);
    expect(exchanges).toBe(1);
    await database.db.delete(users).where(inArray(users.id, [a, b]));
  });
  it("binds direct Plaid callbacks to the initiating live session and consumes a token once across workers", async () => {
    const ownerId = crypto.randomUUID(),
      otherId = crypto.randomUUID();
    await database.db.insert(users).values(
      [ownerId, otherId].map((id) => ({
        id,
        displayName: "Bank sign-in",
        email: `${id}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })),
    );
    const original = await signInForBank(financePrincipal(ownerId));
    const other = await signInForBank(financePrincipal(otherId));
    const renewed = await signInForBank({ ...original, sessionId: crypto.randomUUID() });
    const context = (principal: Principal) => ({ principal, requestId: crypto.randomUUID() });
    const fetch = plaidFetch();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const connector = createPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch,
      secret: "secret",
    });
    const exchangePublicToken = vi.fn(async (token: string) => {
      await gate;
      return connector.exchangePublicToken(token);
    });
    const runtime = () =>
      createFinanceService({
        db: database.db,
        now: () => now,
        encryptionKey: key,
        plaid: {
          ...connector,
          exchangePublicToken,
          createLinkToken: async () => crypto.randomUUID(),
          getHostedLinkResult: async () => ({ publicTokens: ["public-token-owner"] }),
        },
      });
    const first = runtime(),
      second = runtime();
    const begin = async (principal: Principal) => {
      const link = await first.createPlaidLinkToken(principal);
      if (!link.intentId) throw new Error("Missing Link intent");
      return link.intentId;
    };
    const input = {
      intentId: await begin(original),
      publicToken: "public-token-owner",
      institution: "Fixture",
    };
    for (const principal of [other, renewed])
      await expect(second.exchangePlaidToken(input, context(principal))).rejects.toMatchObject({
        code: "forbidden",
      });
    expect(exchangePublicToken).not.toHaveBeenCalled();
    const leader = first.exchangePlaidToken(input, context(original));
    try {
      await vi.waitFor(() => expect(exchangePublicToken).toHaveBeenCalledTimes(1));
      await expect(second.exchangePlaidToken(input, context(original))).rejects.toMatchObject({
        code: "conflict",
        details: { connectionId: input.intentId, recovery: "check_connection" },
      });
      await expect(
        second.exchangePlaidToken({ ...input, intentId: await begin(other) }, context(other)),
      ).rejects.toMatchObject({ code: "conflict", details: { recovery: "restart_connection" } });
      expect(exchangePublicToken).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
    const accounts = await leader;
    expect(accounts).toHaveLength(2);
    expect((await second.exchangePlaidToken(input, context(original))).map((a) => a.id)).toEqual(
      accounts.map((a) => a.id),
    );
    await expect(
      second.exchangePlaidToken({ ...input, publicToken: "changed" }, context(original)),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.db.delete(sessions).where(eq(sessions.id, ownerId));
    await expect(second.exchangePlaidToken(input, context(original))).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(exchangePublicToken).toHaveBeenCalledTimes(1);
    const [intent] = await database.db
      .select()
      .from(financePlaidLinkIntents)
      .where(eq(financePlaidLinkIntents.id, input.intentId));
    expect(intent).toMatchObject({ retainedAt: now, failedAt: null, encryptedLinkToken: null });
    expect(JSON.stringify(intent)).not.toContain(input.publicToken);
    expect(
      await database.db.select().from(financeAccounts).where(eq(financeAccounts.userId, otherId)),
    ).toEqual([]);
    await database.db.delete(users).where(inArray(users.id, [ownerId, otherId]));
  });
  it("requires a fresh Link after an expired or interrupted exchange and fences a late worker", async () => {
    const ownerId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      displayName: "Interrupted bank sign-in",
      email: `${ownerId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const principal = await signInForBank(financePrincipal(ownerId));
    const context = { principal, requestId: crypto.randomUUID() };
    let clock = now;
    const connector = createPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch: plaidFetch(),
      secret: "secret",
    });
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const exchangePublicToken = vi.fn(async (token: string) => {
      await gate;
      if (token === "unavailable") throw new Error("sensitive provider message");
      return connector.exchangePublicToken(token);
    });
    const runtime = () =>
      createFinanceService({
        db: database.db,
        now: () => clock,
        encryptionKey: key,
        plaid: {
          ...connector,
          exchangePublicToken,
          createLinkToken: async () => `fixture-link-${nextPublicToken}`,
          getHostedLinkResult: directResults,
        },
      });
    const first = runtime();
    let nextPublicToken: string;
    const begin = async (publicToken: string) => {
      nextPublicToken = publicToken;
      const link = await first.createPlaidLinkToken(principal);
      if (!link.intentId) throw new Error("Missing Link intent");
      return { intentId: link.intentId, publicToken, institution: "Fixture" };
    };
    const expired = await begin("expired");
    clock = new Date(clock.getTime() + 31 * 60_000);
    await expect(first.exchangePlaidToken(expired, context)).rejects.toMatchObject({
      details: { recovery: "restart_connection" },
    });
    expect(exchangePublicToken).not.toHaveBeenCalled();
    const lost = await begin("public-token-lost");
    const pending = first.exchangePlaidToken(lost, context);
    try {
      await vi.waitFor(() => expect(exchangePublicToken).toHaveBeenCalledTimes(1));
      clock = new Date(clock.getTime() + 121_000);
      await expect(runtime().exchangePlaidToken(lost, context)).rejects.toMatchObject({
        details: { recovery: "restart_connection" },
      });
    } finally {
      release();
    }
    await expect(pending).rejects.toMatchObject({ details: { recovery: "restart_connection" } });
    const unavailable = await begin("unavailable");
    await expect(runtime().exchangePlaidToken(unavailable, context)).rejects.toMatchObject({
      code: "service_unavailable",
      details: { recovery: "restart_connection" },
    });
    await expect(runtime().exchangePlaidToken(unavailable, context)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await first.listRecoverableFinanceConnections(ownerId)).toEqual([]);
    await expect(
      runtime().exchangePlaidToken(await begin("public-token-fresh"), context),
    ).resolves.toHaveLength(2);
    expect(exchangePublicToken).toHaveBeenCalledTimes(3);
    await database.db.delete(users).where(eq(users.id, ownerId));
  });

  it("rejects known Link account metadata before a duplicate public token is exchanged", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Duplicate preflight",
      email: `preflight-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const exchangePublicToken = vi
      .fn()
      .mockResolvedValue({ accessToken: "preflight-access", itemId: "preflight-item" });
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: {
        getHostedLinkResult: directResults,
        createLinkToken: async () => "unused",
        validateCredentials: async () => undefined,
        exchangePublicToken,
        getItem: async () => ({ itemId: "preflight-item" }),
        getAccounts: async () => [
          {
            accountId: "preflight-account",
            balanceCurrent: 10,
            currencyCode: "USD",
            name: "Checking",
            officialName: null,
            institutionId: "ins-fixture",
            mask: "0042",
          },
        ],
        syncTransactions: async () => ({
          added: [],
          modified: [],
          removed: [],
          hasMore: false,
          nextCursor: "unused",
          transactionsUpdateStatus: null,
        }),
      },
    });
    const context = { principal: financePrincipal(userId), requestId: "duplicate-preflight" };
    const [saved] = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "first-token"),
        publicToken: "first-token",
        institution: "Fixture",
      },
      context,
    );
    const retry = {
      intentId: await directIntent(context.principal, "must-not-exchange"),
      publicToken: "must-not-exchange",
      institution: "Fixture",
    };
    const duplicate = {
      reason: "duplicate_bank_accounts",
      recovery: "review_existing_accounts",
    };
    await expect(
      service.exchangePlaidToken(
        {
          ...retry,
          metadata: {
            institutionId: "ins-fixture",
            accounts: [{ name: " checking ", mask: "0042" }],
          },
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { ...duplicate, accountIds: [saved?.id] },
    });
    // The first response was lost. The retry omits all Link metadata.
    const replay = service.exchangePlaidToken(retry, context);
    await expect(replay).rejects.toMatchObject({
      code: "conflict",
      details: duplicate,
    });
    await expect(replay).rejects.not.toHaveProperty("details.accountIds");
    await expect(
      service.exchangePlaidToken({ ...retry, publicToken: "different-token" }, context),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { recovery: "restart_connection" },
    });
    const renewed = await signInForBank({ ...context.principal, sessionId: crypto.randomUUID() });
    await expect(
      service.exchangePlaidToken(retry, { ...context, principal: renewed }),
    ).rejects.toMatchObject({
      code: "forbidden",
      details: { recovery: "restart_connection" },
    });
    const [marker] = await database.db
      .select()
      .from(financePlaidLinkIntents)
      .where(eq(financePlaidLinkIntents.id, retry.intentId));
    expect(marker).toMatchObject({ duplicateAccounts: true, failedAt: now, retainedAt: null });
    expect(JSON.stringify(marker)).not.toContain(saved?.id);
    expect(exchangePublicToken).toHaveBeenCalledExactlyOnceWith("first-token");
    await database.db.delete(users).where(eq(users.id, userId));
  });

  it.each([false, true])(
    "retires a Plaid receipt requiring new consent (first retained read fails transiently %s)",
    async (transient) => {
      const id = crypto.randomUUID();
      await database.db.insert(users).values({
        id,
        displayName: "Reconnect",
        email: `${id}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      });
      const principal = await signInForBank(financePrincipal(id));
      const context = { principal, requestId: crypto.randomUUID() };
      const authorization = await loadFinanceAuthorization({ db: database.db, ...context });
      const input = {
        intentId: await directIntent(principal, `public-token-${id}`),
        institution: null,
        publicToken: `public-token-${id}`,
      };
      let reads = 0,
        exchanges = 0;
      const plaid = directPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        secret: "secret",
        fetch: async (input) => {
          switch (new URL(String(input)).pathname) {
            case "/item/public_token/exchange":
              exchanges++;
              return Response.json({ access_token: "secret-token", item_id: "unusable-item" });
            case "/accounts/get":
              reads++;
              return transient && reads === 1
                ? Response.json({ error_code: "RATE_LIMIT_EXCEEDED" }, { status: 429 })
                : Response.json(
                    { error_code: "ITEM_LOGIN_REQUIRED", error_message: "sensitive" },
                    { status: 400 },
                  );
            default:
              return Response.json({}, { status: 404 });
          }
        },
      });
      const runtime = () =>
        createFinanceService({ db: database.db, now: () => now, encryptionKey: key, plaid });
      if (transient) {
        await expect(runtime().exchangePlaidToken(input, context)).rejects.toMatchObject({
          details: { recovery: "complete_connection" },
        });
        expect(await runtime().listRecoverableFinanceConnections(id)).toHaveLength(1);
      }
      const restart = {
        code: "conflict",
        details: { connectionId: input.intentId, recovery: "restart_connection" },
      };
      await expect(
        transient
          ? runtime().completeFinanceAccountConnection(input.intentId, authorization)
          : runtime().exchangePlaidToken(input, context),
      ).rejects.toMatchObject(restart);
      await expect(runtime().exchangePlaidToken(input, context)).rejects.toMatchObject(restart);
      await expect(
        runtime().completeFinanceAccountConnection(input.intentId, authorization),
      ).rejects.toMatchObject(restart);
      const row = await database.db.query.financeAccountConnections.findFirst({
        where: eq(financeAccountConnections.id, input.intentId),
      });
      expect(row).toMatchObject({
        status: "needs_reauth",
        externalHandoffExpiresAt: null,
        encryptedHandoffState: null,
        lastError: { code: "plaid_authorization_failed", retryable: false },
      });
      expect(JSON.stringify(row)).not.toContain("sensitive");
      expect(await runtime().listRecoverableFinanceConnections(id)).toEqual([]);
      expect(exchanges).toBe(1);
      expect(reads).toBe(transient ? 2 : 1);
      await database.db.delete(users).where(eq(users.id, id));
    },
  );

  it("disposes of duplicates and recovers retained direct Plaid exchanges without repeating consent", async () => {
    const ownerId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      displayName: "Exchange recovery",
      email: `${ownerId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    let remoteId = "first-account";
    const getAccounts = vi.fn(async () => [
      {
        accountId: remoteId,
        balanceCurrent: 10,
        currencyCode: "USD",
        name: "Checking",
        officialName: null,
        institutionId: "ins-recovery",
        mask: "0042",
      },
    ]);
    const exchangePublicToken = vi.fn(async (token: string) => ({
      accessToken: `access-${token}`,
      itemId: `item-${token}`,
    }));
    const recoveryLogs: unknown[] = [];
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      log: (entry) => recoveryLogs.push(entry),
      plaid: {
        getHostedLinkResult: directResults,
        createLinkToken: async () => "unused",
        validateCredentials: async () => undefined,
        exchangePublicToken,
        getAccounts,
        getItem: async () => ({ itemId: "unused" }),
        syncTransactions: async () => ({
          added: [],
          modified: [],
          removed: [],
          hasMore: false,
          nextCursor: "unused",
          transactionsUpdateStatus: null,
        }),
      },
    });
    const context = { principal: financePrincipal(ownerId), requestId: "direct-recovery" };
    await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "first"),
        institution: null,
        publicToken: "first",
      },
      context,
    );
    remoteId = "duplicate-account";
    const duplicate = await service
      .exchangePlaidToken(
        {
          intentId: await directIntent(context.principal, "duplicate"),
          institution: null,
          publicToken: "duplicate",
        },
        context,
      )
      .catch((error: unknown) => error);
    expect(duplicate).toMatchObject({
      code: "conflict",
      details: {
        reason: "duplicate_bank_accounts",
        recovery: "review_existing_accounts",
        connectionId: expect.any(String),
      },
    });
    const retained = await database.db
      .select()
      .from(financeAccountConnections)
      .where(eq(financeAccountConnections.userId, ownerId));
    const duplicateReceipt = retained.find((row) => row.status === "failed");
    if (!duplicateReceipt) throw new Error("Missing terminal duplicate receipt");
    await expect(
      service.exchangePlaidToken(
        { intentId: duplicateReceipt.id, publicToken: "duplicate", institution: null },
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: {
        reason: "duplicate_bank_accounts",
        recovery: "review_existing_accounts",
        connectionId: duplicateReceipt.id,
      },
    });
    expect(duplicateReceipt.encryptedHandoffState).toBeNull();
    expect(JSON.stringify(duplicate)).not.toContain("access-duplicate");
    const outsider = await loadFinanceAuthorization({
      db: database.db,
      principal: financePrincipal(userId),
      requestId: "foreign-recovery",
    });
    await expect(
      service.completeFinanceAccountConnection(duplicateReceipt.id, outsider),
    ).rejects.toMatchObject({ code: "not_found" });
    remoteId = "recoverable-account";
    let retainedBeforeRead: unknown;
    getAccounts.mockImplementationOnce(async () => {
      const [receiptBeforeRead] = await database.db
        .select()
        .from(financeAccountConnections)
        .where(
          and(
            eq(financeAccountConnections.userId, ownerId),
            eq(financeAccountConnections.status, "pending"),
          ),
        );
      if (!receiptBeforeRead?.encryptedHandoffState)
        throw new Error("Exchange was not durable before provider read");
      retainedBeforeRead = decryptJson(receiptBeforeRead.encryptedHandoffState, key);
      throw new Error("provider-read-canary access-secret");
    });
    const failed = await service
      .exchangePlaidToken(
        {
          intentId: await directIntent(context.principal, "read-failure"),
          institution: null,
          publicToken: "read-failure",
        },
        context,
      )
      .catch((error: unknown) => error);
    expect(failed).toMatchObject({
      code: "service_unavailable",
      details: { connectionId: expect.any(String), recovery: "complete_connection" },
    });
    expect(retainedBeforeRead).toMatchObject({
      phase: "exchanged",
      accessToken: "access-read-failure",
    });
    expect(JSON.stringify(failed)).not.toContain("access-secret");
    const [pending] = await database.db
      .select()
      .from(financeAccountConnections)
      .where(
        and(
          eq(financeAccountConnections.userId, ownerId),
          eq(financeAccountConnections.status, "pending"),
        ),
      );
    if (!pending?.encryptedHandoffState) throw new Error("Missing retained provider-read exchange");
    const authorization = await loadFinanceAuthorization({ db: database.db, ...context });
    // The next snapshot is a distinct account, so completion can commit its projection.
    getAccounts.mockResolvedValueOnce([
      {
        accountId: remoteId,
        balanceCurrent: 10,
        currencyCode: "USD",
        name: "Checking",
        officialName: null,
        institutionId: "ins-recovery",
        mask: "9999",
      },
    ]);
    expect(await service.listRecoverableFinanceConnections(userId)).toEqual([]);
    expect(await service.listRecoverableFinanceConnections(ownerId)).toEqual([
      {
        id: pending.id,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 86400000).toISOString(),
        busy: false,
      },
    ]);
    const results = await Promise.allSettled([
      service.completeFinanceAccountConnection(pending.id, authorization),
      service.completeFinanceAccountConnection(pending.id, authorization),
    ]);
    const completed = await service.completeFinanceAccountConnection(pending.id, authorization);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    expect(getAccounts).toHaveBeenCalledTimes(4);
    expect(await service.listRecoverableFinanceConnections(ownerId)).toEqual([]);
    expect(completed.data.status).toBe("connected");
    expect(completed.data.accountIds).toHaveLength(1);
    const [settled] = await database.db
      .select()
      .from(financeAccountConnections)
      .where(eq(financeAccountConnections.id, pending.id));
    expect(settled?.encryptedHandoffState).toBeNull();
    expect(exchangePublicToken).toHaveBeenCalledTimes(3);
    const [abandoned] = await database.db
      .insert(financeAccountConnections)
      .values({
        provider: "plaid",
        userId: ownerId,
        status: "pending",
        encryptedHandoffState: pending.encryptedHandoffState,
        externalHandoffExpiresAt: now,
      })
      .returning();
    if (!abandoned) throw new Error("Missing abandoned receipt");
    expect(await service.listRecoverableFinanceConnections(ownerId)).toEqual([]);
    await createFinanceConnectionHandoffService({
      db: database.db,
      now: () => now,
      accounts: createFinanceAccountService({ db: database.db, now: () => now }),
      preparePersistence: async () => {
        throw new Error("Cleanup must be local");
      },
    }).expireAbandoned();
    expect(
      await database.db.query.financeAccountConnections.findFirst({
        where: eq(financeAccountConnections.id, abandoned.id),
      }),
    ).toMatchObject({ status: "needs_reauth", encryptedHandoffState: null });
    await database.pool.query(`CREATE SEQUENCE direct_receipt_failures;
      CREATE FUNCTION reject_direct_receipt() RETURNS trigger AS $$ BEGIN
        PERFORM nextval('direct_receipt_failures');
        RAISE EXCEPTION 'synthetic credential storage outage';
      END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER reject_direct_receipt BEFORE INSERT ON finance_account_connections
      FOR EACH ROW EXECUTE FUNCTION reject_direct_receipt();`);
    const readsBeforeOutage = getAccounts.mock.calls.length;
    try {
      await expect(
        service.exchangePlaidToken(
          {
            intentId: await directIntent(context.principal, "persistence-outage"),
            institution: null,
            publicToken: "persistence-outage",
          },
          context,
        ),
      ).rejects.toMatchObject({ code: "service_unavailable" });
      const attempts = await database.pool.query("SELECT last_value FROM direct_receipt_failures");
      expect(Number(attempts.rows[0]?.last_value)).toBe(3);
      expect(getAccounts).toHaveBeenCalledTimes(readsBeforeOutage);
      expect(exchangePublicToken).toHaveBeenCalledTimes(4);
      expect(recoveryLogs).toContainEqual(
        expect.objectContaining({
          event: "connector_handoff_failed",
          code: "exchange_persistence_failed",
        }),
      );
      expect(JSON.stringify(recoveryLogs)).not.toContain("access-persistence-outage");
    } finally {
      await database.pool.query(
        "DROP TRIGGER reject_direct_receipt ON finance_account_connections; DROP FUNCTION reject_direct_receipt(); DROP SEQUENCE direct_receipt_failures;",
      );
    }
    await database.db.delete(users).where(eq(users.id, ownerId));
  });

  it("commits Plaid categories, Item, accounts, and audits atomically", async () => {
    const atomicUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: atomicUserId,
      displayName: "Atomic Plaid Finance",
      email: `atomic-plaid-finance-${atomicUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const plaid = directPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch: async (input) => {
        switch (new URL(String(input)).pathname) {
          case "/item/public_token/exchange":
            return Response.json({ access_token: "atomic-token", item_id: "atomic-item" });
          case "/accounts/get":
            return Response.json({
              accounts: [
                {
                  account_id: "atomic-account",
                  balances: { current: 42, iso_currency_code: "USD" },
                  name: "Atomic checking",
                  official_name: null,
                  subtype: "checking",
                  type: "depository",
                },
              ],
            });
          default:
            return Response.json({}, { status: 404 });
        }
      },
      secret: "secret",
    });
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const context = {
      principal: financePrincipal(atomicUserId),
      requestId: "atomic-plaid-connect",
    };
    await database.pool.query(`
      CREATE FUNCTION fail_atomic_provider_item() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'forced Provider Item persistence failure';
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_atomic_provider_item
      BEFORE INSERT ON finance_provider_items
      FOR EACH ROW EXECUTE FUNCTION fail_atomic_provider_item();
    `);
    const atomicIntent = await directIntent(context.principal, "atomic-public-token");
    try {
      await expect(
        service.exchangePlaidToken(
          {
            intentId: atomicIntent,
            institution: "Atomic Bank",
            publicToken: "atomic-public-token",
          },
          context,
        ),
      ).rejects.toThrow();
    } finally {
      await database.pool.query(`
        DROP TRIGGER fail_atomic_provider_item ON finance_provider_items;
        DROP FUNCTION fail_atomic_provider_item();
      `);
    }
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, atomicUserId)),
    ).resolves.toHaveLength(0);
    await expect(
      database.db.select().from(financeAccounts).where(eq(financeAccounts.userId, atomicUserId)),
    ).resolves.toHaveLength(0);

    await expect(
      service.exchangePlaidToken(
        { intentId: atomicIntent, institution: "Atomic Bank", publicToken: "atomic-public-token" },
        context,
      ),
    ).resolves.toHaveLength(1);
    await expect(
      database.db
        .select()
        .from(financeCategories)
        .where(eq(financeCategories.userId, atomicUserId)),
    ).resolves.toHaveLength(22);
    await expect(
      database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.userId, atomicUserId)),
    ).resolves.toHaveLength(1);
    await expect(
      database.db.select().from(financeAccounts).where(eq(financeAccounts.userId, atomicUserId)),
    ).resolves.toHaveLength(1);
    await expect(
      database.db.select().from(auditEvents).where(eq(auditEvents.userId, atomicUserId)),
    ).resolves.toHaveLength(1);
    await database.db.delete(users).where(eq(users.id, atomicUserId));
  });

  it("completes a partial default taxonomy under concurrent reconciliation", async () => {
    const partialUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: partialUserId,
      displayName: "Partial taxonomy",
      email: `partial-taxonomy-${partialUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await database.db.insert(financeAccounts).values({
      institution: "Partial Bank",
      name: "Partial checking",
      provider: "manual",
      status: "manual",
      userId: partialUserId,
    });
    await database.db.insert(financeCategories).values({
      group: "Spending",
      isSystem: true,
      name: "Groceries",
      slug: "groceries",
      userId: partialUserId,
    });
    const service = createFinanceService({ db: database.db, now: () => now });

    await expect(
      Promise.all([
        service.reconcileTransfers(partialUserId),
        service.reconcileTransfers(partialUserId),
      ]),
    ).resolves.toEqual([
      { paired: 0, transfers: 0 },
      { paired: 0, transfers: 0 },
    ]);
    const categories = await database.db
      .select()
      .from(financeCategories)
      .where(eq(financeCategories.userId, partialUserId));
    expect(categories).toHaveLength(22);
    expect(new Set(categories.map((category) => category.slug)).size).toBe(22);
  });

  it("records merchant merge intent without exposing the supplied rationale", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "merchant-merge-audit" };
    const account = await service.createAccount(
      {
        balance: 100,
        institution: "Merge audit",
        name: "Merge audit wallet",
        provider: "manual",
      },
      context,
    );
    const sourceTransaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 5,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Merge Audit Source",
        notes: null,
      },
      context,
    );
    await service.updateTransaction(
      sourceTransaction.id,
      { category: "Shopping", learnMerchant: false },
      context,
    );
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 7,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Merge Audit Target",
        notes: null,
      },
      context,
    );
    const merchants = await service.listMerchants(userId, 200);
    const source = merchants.find((item) => item.displayName === "Merge Audit Source");
    const target = merchants.find((item) => item.displayName === "Merge Audit Target");
    if (!source || !target) throw new Error("Merchant merge fixtures were not created.");

    const rationale = "The private receipt confirms these are the same merchant.";
    await service.mergeMerchants(
      {
        rationale,
        sourceMerchantId: source.id,
        targetMerchantId: target.id,
      },
      context,
    );

    const [event] = await database.db
      .select({ after: auditEvents.after, before: auditEvents.before })
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.action, "finance.merchants_merged"),
          eq(auditEvents.entityId, target.id),
        ),
      );
    expect(event).toEqual({
      after: {
        rationaleProvided: true,
        sourceMerchantId: source.id,
        targetMerchantId: target.id,
      },
      before: {
        id: source.id,
        isUserConfirmed: false,
      },
    });
    expect(JSON.stringify(event)).not.toContain(rationale);
    const sourceDecisions = await database.db
      .select()
      .from(financeClassificationDecisions)
      .where(eq(financeClassificationDecisions.transactionId, sourceTransaction.id));
    expect(sourceDecisions).toHaveLength(1);
    expect(sourceDecisions[0]?.merchantId).toBe(target.id);
  });

  it("keeps mixed merchant evidence non-actionable even when one category has more confirmations", async () => {
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "merchant-evidence-tie" };
    const account = await service.createAccount(
      { balance: 100, institution: "Tie Bank", name: "Tie wallet", provider: "manual" },
      context,
    );
    const confirm = async (category: string) => {
      const transaction = await service.createTransaction(
        {
          accountId: account.id,
          amount: 5,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Evidence Tie Merchant",
          notes: null,
        },
        context,
      );
      await service.updateTransaction(transaction.id, { category, learnMerchant: false }, context);
    };
    await confirm("Shopping");
    await confirm("Dining");
    const tiedCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 7,
        category: null,
        categoryConfidence: null,
        date: "2026-07-20",
        direction: "expense",
        merchant: "Evidence Tie Merchant",
        notes: null,
      },
      context,
    );
    const tiedProposal = (
      await service.proposeCategorizations(userId, {
        limit: 50,
        review: "needs_review",
      })
    ).items.find((proposal) => proposal.transaction.id === tiedCandidate.id);
    expect(tiedProposal).toMatchObject({
      confidence: 0.95,
      meetsPolicyThreshold: false,
      suggestedCategory: expect.objectContaining({ name: "Shopping" }),
    });

    await confirm("Shopping");
    const winningCandidate = await service.createTransaction(
      {
        accountId: account.id,
        amount: 9,
        category: null,
        categoryConfidence: null,
        date: "2026-07-21",
        direction: "expense",
        merchant: "Evidence Tie Merchant",
        notes: null,
      },
      context,
    );
    const winningProposal = (
      await service.proposeCategorizations(userId, {
        limit: 50,
        review: "needs_review",
      })
    ).items.find((proposal) => proposal.transaction.id === winningCandidate.id);
    expect(winningProposal).toMatchObject({
      meetsPolicyThreshold: false,
      suggestedCategory: expect.objectContaining({ name: "Shopping" }),
    });
  });

  it("atomically stores an exact-cent CVS split and derives budgets and exports from allocations", async () => {
    const [owner, other] = await database.db
      .insert(users)
      .values([
        {
          displayName: "Breakdown owner",
          email: "breakdown-owner@example.com",
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Breakdown other",
          email: "breakdown-other@example.com",
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
      ])
      .returning();
    if (!owner || !other) throw new Error("Breakdown users were not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "transaction-breakdown" };
    const categories = await service.listCategories(owner.id);
    const byName = new Map(categories.map((category) => [category.name, category]));
    const health = byName.get("Health");
    const groceries = byName.get("Groceries");
    const personalCare = byName.get("Personal Care");
    if (!health || !groceries || !personalCare)
      throw new Error("Breakdown categories were not seeded.");
    const account = await service.createAccount(
      {
        balance: 100,
        currencyCode: "USD",
        institution: "Breakdown Bank",
        name: "Breakdown wallet",
        provider: "manual",
      },
      context,
    );
    const transaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 62.14,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "CVS Health",
        notes: null,
      },
      context,
    );
    const input = {
      allocations: [
        { amount: 20, categoryId: health.id, rationale: "Prescription" },
        { amount: 30, categoryId: groceries.id, rationale: "Groceries" },
        {
          amount: 12.14,
          categoryId: personalCare.id,
          rationale: "Toiletries",
          treatment: "reimbursable" as const,
        },
      ],
      expectedTransactionUpdatedAt: transaction.updatedAt,
      rationale: "Receipt itemization.",
    };
    const breakdown = await service.setTransactionBreakdown(
      transaction.id,
      { ...input, expectedEditRevision: transaction.editRevision },
      context,
    );
    expect(
      (await service.listTransactions(owner.id, { limit: 1, review: "all", categoryId: health.id }))
        .items,
    ).toMatchObject([{ id: transaction.id, amount: 62.14, matchingCategoryAmount: 20 }]);
    expect(breakdown.editRevision).toBeDefined();
    expect(breakdown.editRevision).not.toBe(transaction.editRevision);
    for (const fields of [{ notes: "Stale note" }, { category: health.name }]) {
      await expect(
        service.updateTransaction(
          transaction.id,
          { ...fields, expectedTransactionUpdatedAt: transaction.updatedAt },
          context,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
      await expect(
        service.updateTransaction(
          transaction.id,
          {
            ...fields,
            expectedTransactionUpdatedAt: breakdown.updatedAt,
            expectedEditRevision: transaction.editRevision,
          },
          context,
        ),
      ).rejects.toMatchObject({ code: "conflict" });
    }
    expect(breakdown.allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ amount: 20, categoryId: health.id, treatment: "personal" }),
        expect.objectContaining({ amount: 30, categoryId: groceries.id, treatment: "personal" }),
        expect.objectContaining({
          amount: 12.14,
          categoryId: personalCare.id,
          treatment: "reimbursable",
        }),
      ]),
    );
    expect(
      (breakdown.allocations ?? []).reduce((sum, allocation) => sum + allocation.amount, 0),
    ).toBe(62.14);
    await expect(
      service.setTransactionBreakdown(
        transaction.id,
        { ...input, expectedTransactionUpdatedAt: transaction.updatedAt },
        { principal: financePrincipal(other.id), requestId: "transaction-breakdown-other" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.setTransactionBreakdown(
        transaction.id,
        { ...input, expectedTransactionUpdatedAt: transaction.updatedAt },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await reviewedCreateBudget(
      service,
      { category: "Health", limit: 100, month: "2026-07" },
      context,
    );
    await reviewedCreateBudget(
      service,
      { category: "Personal Care", limit: 100, month: "2026-07" },
      context,
    );
    await expect(service.getBudgetStatus(owner.id, "2026-07")).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          budget: expect.objectContaining({ category: "Health" }),
          spent: 20,
        }),
        expect.objectContaining({
          budget: expect.objectContaining({ category: "Personal Care" }),
          spent: 12.14,
        }),
      ]),
    );
    const healthBudget = (await service.getBudgetStatus(owner.id, "2026-07")).find(
      (item) => item.budget.category === "Health",
    )?.budget;
    if (!healthBudget) throw new Error("Health budget was not created.");
    const contributing = await service.listTransactions(owner.id, {
      budgetId: healthBudget.id,
      limit: 50,
      review: "all",
    });
    expect(contributing.items.map((item) => item.id)).toContain(transaction.id);
    await expect(
      service.listTransactions(other.id, { budgetId: healthBudget.id, limit: 50, review: "all" }),
    ).rejects.toMatchObject({ code: "not_found" });
    const changed = await reviewedCreateBudget(
      service,
      {
        budgetId: healthBudget.id,
        expectedBudgetUpdatedAt: healthBudget.updatedAt,
        category: healthBudget.category,
        month: healthBudget.month,
        limit: 125,
      },
      context,
    );
    expect(changed.id).toBe(healthBudget.id);
    expect(changed.limit).toBe(125);
    expect(
      (await service.getBudgetStatus(owner.id, "2026-07")).filter(
        (item) => item.budget.category === "Health",
      ),
    ).toHaveLength(1);
    await expect(
      reviewedCreateBudget(
        service,
        {
          budgetId: healthBudget.id,
          expectedBudgetUpdatedAt: "2020-01-01T00:00:00.000Z",
          category: healthBudget.category,
          month: healthBudget.month,
          limit: 999,
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(service.listOverview(owner.id, "2026-07")).resolves.toMatchObject({
      spendingThisMonth: 62.14,
      transactions: expect.arrayContaining([
        expect.objectContaining({ amount: 62.14, id: transaction.id }),
      ]),
    });
    await expect(service.getBudgetPace(owner.id, "month")).resolves.toMatchObject({
      cells: expect.arrayContaining([
        // Health and Personal Care have limits. The $30 of groceries has none.
        expect.objectContaining({ date: "2026-07-19", spent: 32.14 }),
      ]),
    });
    await expect(service.exportData(owner.id)).resolves.toMatchObject({
      transactions: [
        expect.objectContaining({ id: transaction.id, allocations: expect.any(Array) }),
      ],
    });
    await expect(
      database.db
        .select({ amount: financeTransactionAllocations.amount })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, transaction.id)),
    ).resolves.toEqual([{ amount: 2_000 }, { amount: 3_000 }, { amount: 1_214 }]);
  });

  it("enforces allocation ownership in PostgreSQL and backfills category-name legacy rows", async () => {
    const [owner, other] = await database.db
      .insert(users)
      .values([
        {
          displayName: "Allocation FK owner",
          email: `allocation-fk-owner-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Allocation FK other",
          email: `allocation-fk-other-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
      ])
      .returning();
    if (!owner || !other) throw new Error("Allocation ownership users were not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const ownerContext = {
      principal: financePrincipal(owner.id),
      requestId: "allocation-fk-owner",
    };
    const ownerAccount = await service.createAccount(
      { balance: 100, institution: "Owner", name: "Owner account", provider: "manual" },
      ownerContext,
    );
    const ownerCategory = (await service.listCategories(owner.id))[0];
    const otherCategory = (await service.listCategories(other.id))[0];
    if (!ownerCategory || !otherCategory)
      throw new Error("Allocation ownership categories were not seeded.");
    const ownerTransaction = await service.createTransaction(
      {
        accountId: ownerAccount.id,
        amount: 10,
        category: ownerCategory.name,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Ownership fixture",
        notes: null,
      },
      ownerContext,
    );
    await expect(
      database.db.insert(financeTransactionAllocations).values({
        allocationOrder: 99,
        amount: 1000,
        categoryId: otherCategory.id,
        transactionId: ownerTransaction.id,
        userId: other.id,
      }),
    ).rejects.toThrow();
    const cascadeTransaction = await service.createTransaction(
      {
        accountId: ownerAccount.id,
        amount: 10,
        category: ownerCategory.name,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Cascade fixture",
        notes: null,
      },
      ownerContext,
    );
    await expect(
      database.db.delete(financeCategories).where(eq(financeCategories.id, ownerCategory.id)),
    ).rejects.toThrow();
    await database.db
      .delete(financeTransactions)
      .where(eq(financeTransactions.id, cascadeTransaction.id));
    await expect(
      database.db
        .select({ id: financeTransactionAllocations.id })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, cascadeTransaction.id)),
    ).resolves.toEqual([]);
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, ownerTransaction.id));
    await database.db
      .update(financeTransactions)
      .set({ category: "Legacy Only", categoryId: null })
      .where(eq(financeTransactions.id, ownerTransaction.id));
    await database.db
      .delete(financeSetupBackfillState)
      .where(eq(financeSetupBackfillState.key, "finance_transaction_allocation_backfill_v1"));
    await expect(service.backfillTransactionAllocations(100)).resolves.toMatchObject({
      inserted: expect.any(Number),
    });
    await expect(
      database.db
        .select({
          amount: financeTransactionAllocations.amount,
          treatment: financeTransactionAllocations.treatment,
        })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, ownerTransaction.id)),
    ).resolves.toEqual([{ amount: 1000, treatment: "personal" }]);
    await expect(
      database.db
        .select({ name: financeCategories.name, userId: financeCategories.userId })
        .from(financeCategories)
        .where(eq(financeCategories.name, "Legacy Only")),
    ).resolves.toEqual([{ name: "Legacy Only", userId: owner.id }]);
  });

  it("resumes bounded allocation backfill without duplicating concurrent worker allocations", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Allocation cursor owner",
        email: `allocation-cursor-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Allocation cursor owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "allocation-cursor" };
    const account = await service.createAccount(
      { balance: 50, institution: "Cursor", name: "Cursor account", provider: "manual" },
      context,
    );
    const category = (await service.listCategories(owner.id))[0];
    if (!category) throw new Error("Allocation cursor category was not seeded.");
    const stateKey = "finance_transaction_allocation_backfill_v1";
    const cursor = "ffffffff-ffff-4fff-8fff-ffffffffff00";
    const firstId = "ffffffff-ffff-4fff-8fff-ffffffffff01";
    const secondId = "ffffffff-ffff-4fff-8fff-ffffffffff02";
    await database.db
      .delete(financeSetupBackfillState)
      .where(eq(financeSetupBackfillState.key, stateKey));
    await database.db.insert(financeSetupBackfillState).values({
      allocationCursor: cursor,
      key: stateKey,
    });
    await database.db.insert(financeTransactions).values([
      {
        accountId: account.id,
        amount: 111,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        id: firstId,
        merchant: "Cursor first",
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      },
      {
        accountId: account.id,
        amount: 222,
        category: category.name,
        categoryId: category.id,
        direction: "expense",
        id: secondId,
        merchant: "Cursor second",
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      },
    ]);
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      complete: false,
      inserted: 1,
      processed: 1,
    });
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      complete: false,
      inserted: 1,
      processed: 1,
    });
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      complete: true,
      inserted: 0,
      processed: 0,
    });
    const thirdId = "ffffffff-ffff-4fff-8fff-ffffffffff03";
    await database.db.insert(financeTransactions).values({
      accountId: account.id,
      amount: 333,
      category: category.name,
      categoryId: category.id,
      direction: "expense",
      id: thirdId,
      merchant: "Cursor concurrent",
      needsReview: false,
      pending: false,
      transactionDate: "2026-07-19",
      userId: owner.id,
    });
    await database.db
      .update(financeSetupBackfillState)
      .set({ allocationCursor: secondId, allocationsComplete: false })
      .where(eq(financeSetupBackfillState.key, stateKey));
    const concurrent = await Promise.all([
      service.backfillTransactionAllocations(1),
      service.backfillTransactionAllocations(1),
    ]);
    expect(concurrent.filter((result) => result.claimed)).toHaveLength(2);
    expect(concurrent.reduce((sum, result) => sum + result.inserted, 0)).toBe(1);
    await expect(
      database.db
        .select({ transactionId: financeTransactionAllocations.transactionId })
        .from(financeTransactionAllocations)
        .where(inArray(financeTransactionAllocations.transactionId, [firstId, secondId, thirdId])),
    ).resolves.toHaveLength(3);
  });

  it("waits for an earlier provider writer instead of advancing the allocation cursor past it", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Allocation lock convergence",
        email: `allocation-lock-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Allocation lock owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "allocation-lock" };
    const account = await service.createAccount(
      { balance: 20, institution: "Lock", name: "Lock account", provider: "manual" },
      context,
    );
    const category = (await service.listCategories(owner.id))[0];
    if (!category) throw new Error("Allocation lock category was not seeded.");
    const cursor = "ffffffff-ffff-4fff-8fff-ffffffffff10";
    const firstId = "ffffffff-ffff-4fff-8fff-ffffffffff11";
    const secondId = "ffffffff-ffff-4fff-8fff-ffffffffff12";
    await database.db
      .delete(financeSetupBackfillState)
      .where(eq(financeSetupBackfillState.key, "finance_transaction_allocation_backfill_v1"));
    await database.db.insert(financeSetupBackfillState).values({
      allocationCursor: cursor,
      key: "finance_transaction_allocation_backfill_v1",
    });
    await database.db.insert(financeTransactions).values(
      [firstId, secondId].map((id, index) => ({
        accountId: account.id,
        amount: 100 + index,
        category: category.name,
        categoryId: category.id,
        direction: "expense" as const,
        id,
        merchant: `Lock fixture ${index}`,
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      })),
    );
    let releaseWriter: (() => void) | undefined;
    let writerLocked: (() => void) | undefined;
    const writerReleased = new Promise<void>((resolvePromise) => {
      releaseWriter = resolvePromise;
    });
    const writerReady = new Promise<void>((resolvePromise) => {
      writerLocked = resolvePromise;
    });
    const writer = database.db.transaction(async (tx) => {
      await tx
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, firstId))
        .for("update");
      writerLocked?.();
      await writerReleased;
    });
    await writerReady;
    const backfill = service.backfillTransactionAllocations(2);
    let beforeRelease = "advanced";
    try {
      beforeRelease = await Promise.race([
        backfill.then(() => "advanced"),
        new Promise<string>((resolvePromise) => setTimeout(() => resolvePromise("waiting"), 100)),
      ]);
    } finally {
      releaseWriter?.();
      await writer;
    }
    expect(beforeRelease).toBe("waiting");
    await expect(backfill).resolves.toMatchObject({ inserted: 2, processed: 2 });
    await expect(
      database.db
        .select({ transactionId: financeTransactionAllocations.transactionId })
        .from(financeTransactionAllocations)
        .where(inArray(financeTransactionAllocations.transactionId, [firstId, secondId])),
    ).resolves.toHaveLength(2);
  });

  it("advances zero-dollar legacy rows and materializes colliding legacy category names", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Allocation zero and slug",
        email: `allocation-zero-slug-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Allocation zero/slug owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "allocation-zero-slug" };
    const account = await service.createAccount(
      { balance: 20, institution: "Slug", name: "Slug account", provider: "manual" },
      context,
    );
    const cursor = "ffffffff-ffff-4fff-8fff-ffffffffff20";
    const zeroId = "ffffffff-ffff-4fff-8fff-ffffffffff21";
    const collisionId = "ffffffff-ffff-4fff-8fff-ffffffffff22";
    await database.db
      .delete(financeSetupBackfillState)
      .where(eq(financeSetupBackfillState.key, "finance_transaction_allocation_backfill_v1"));
    await database.db.insert(financeSetupBackfillState).values({
      allocationCursor: cursor,
      key: "finance_transaction_allocation_backfill_v1",
    });
    await database.db.insert(financeCategories).values({
      group: "Spending",
      name: "Foo Bar",
      slug: "foo-bar",
      userId: owner.id,
    });
    await database.db.insert(financeTransactions).values([
      {
        accountId: account.id,
        amount: 0,
        category: "Zero legacy",
        direction: "expense",
        id: zeroId,
        merchant: "Zero fixture",
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      },
      {
        accountId: account.id,
        amount: 123,
        category: "Foo/Bar",
        direction: "expense",
        id: collisionId,
        merchant: "Slug fixture",
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      },
    ]);
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      inserted: 0,
      processed: 1,
    });
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      inserted: 1,
      processed: 1,
    });
    await expect(service.backfillTransactionAllocations(1)).resolves.toMatchObject({
      complete: true,
      inserted: 0,
      processed: 0,
    });
    await expect(
      database.db
        .select({ id: financeTransactionAllocations.id })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, zeroId)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({
          amount: financeTransactionAllocations.amount,
          treatment: financeTransactionAllocations.treatment,
        })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, collisionId)),
    ).resolves.toEqual([{ amount: 123, treatment: "personal" }]);
    await expect(
      database.db
        .select({ name: financeCategories.name, slug: financeCategories.slug })
        .from(financeCategories)
        .where(and(eq(financeCategories.userId, owner.id), eq(financeCategories.name, "Foo/Bar"))),
    ).resolves.toEqual([expect.objectContaining({ slug: expect.not.stringMatching(/^foo-bar$/) })]);
  });

  it("materializes the intended legacy category after an occupied canonical slug under concurrent batches", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Allocation canonical collision",
        email: `allocation-canonical-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Allocation canonical collision owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "allocation-canonical" };
    const account = await service.createAccount(
      { balance: 20, institution: "Canonical", name: "Canonical account", provider: "manual" },
      context,
    );
    const name = "Canonical / Category";
    const canonicalSlug = `canonical-category-${createHash("sha256")
      .update(`finance-legacy-category:${owner.id}:${name.toLocaleLowerCase()}`)
      .digest("hex")
      .slice(0, 12)}`;
    const cursor = "ffffffff-ffff-4fff-8fff-ffffffffff30";
    const firstId = "ffffffff-ffff-4fff-8fff-ffffffffff31";
    const secondId = "ffffffff-ffff-4fff-8fff-ffffffffff32";
    await database.db
      .delete(financeSetupBackfillState)
      .where(eq(financeSetupBackfillState.key, "finance_transaction_allocation_backfill_v1"));
    await database.db.insert(financeSetupBackfillState).values({
      allocationCursor: cursor,
      key: "finance_transaction_allocation_backfill_v1",
    });
    const [occupied] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: "Different canonical occupant",
        slug: canonicalSlug,
        userId: owner.id,
      })
      .returning();
    if (!occupied) throw new Error("Canonical slug occupant was not created.");
    await database.db.insert(financeTransactions).values(
      [firstId, secondId].map((id, index) => ({
        accountId: account.id,
        amount: 123 + index,
        category: name,
        direction: "expense" as const,
        id,
        merchant: `Canonical fixture ${index}`,
        needsReview: false,
        pending: false,
        transactionDate: "2026-07-19",
        userId: owner.id,
      })),
    );
    const results = await Promise.all([
      service.backfillTransactionAllocations(1),
      service.backfillTransactionAllocations(1),
    ]);
    expect(results.reduce((sum, result) => sum + result.inserted, 0)).toBe(2);
    const [intended] = await database.db
      .select({ id: financeCategories.id, slug: financeCategories.slug })
      .from(financeCategories)
      .where(and(eq(financeCategories.userId, owner.id), eq(financeCategories.name, name)));
    if (!intended) throw new Error("Intended canonical category was not materialized.");
    expect(intended.slug).not.toBe(canonicalSlug);
    await expect(
      database.db
        .select({ categoryId: financeTransactionAllocations.categoryId })
        .from(financeTransactionAllocations)
        .where(inArray(financeTransactionAllocations.transactionId, [firstId, secondId])),
    ).resolves.toEqual([{ categoryId: intended.id }, { categoryId: intended.id }]);
  });

  it("audits breakdown replacement counts and rolls every write back when audit persistence fails", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Breakdown audit",
        email: `breakdown-audit-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Breakdown audit owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "breakdown-audit" };
    const [first, second] = await service.listCategories(owner.id);
    if (!first || !second) throw new Error("Breakdown audit categories were not seeded.");
    const account = await service.createAccount(
      { balance: 100, institution: "Audit", name: "Audit", provider: "manual" },
      context,
    );
    const transaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 10,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Audit merchant",
        notes: null,
      },
      context,
    );
    const initial = {
      allocations: [
        { amount: 4, categoryId: first.id, rationale: "Personal" },
        {
          amount: 6,
          categoryId: second.id,
          rationale: "Reimbursable",
          treatment: "reimbursable" as const,
        },
      ],
      expectedTransactionUpdatedAt: transaction.updatedAt,
      rationale: "Initial split.",
    };
    const saved = await service.setTransactionBreakdown(transaction.id, initial, context);
    await service.setTransactionBreakdown(
      transaction.id,
      {
        allocations: [{ amount: 10, categoryId: first.id, rationale: "Replacement" }],
        expectedTransactionUpdatedAt: saved.updatedAt,
        rationale: "Replacement split.",
      },
      context,
    );
    const [audit] = await database.db
      .select({ after: auditEvents.after, before: auditEvents.before })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, context.requestId))
      .orderBy(desc(auditEvents.createdAt))
      .limit(1);
    expect(audit).toMatchObject({
      before: { allocationCount: 2, reimbursableAllocationCount: 1, futureRule: null },
      after: { allocationCount: 1, reimbursableAllocationCount: 0, futureRule: null },
    });
    expect(JSON.stringify(audit)).not.toContain("Replacement split.");
    const [latest] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transaction.id));
    if (!latest) throw new Error("Breakdown audit transaction was not found.");
    await expect(
      database.db.transaction(async (tx) =>
        service.setTransactionBreakdown(
          transaction.id,
          {
            allocations: [{ amount: 10, categoryId: second.id, rationale: "Will fail" }],
            expectedTransactionUpdatedAt: latest.updatedAt.toISOString(),
            rationale: "Must roll back.",
          },
          context,
          new Proxy(tx, {
            get(target, property) {
              if (property !== "insert") return Reflect.get(target, property);
              return (table: unknown) => {
                if (table === auditEvents) throw new Error("audit failure");
                return target.insert(table as never);
              };
            },
          }) as never,
        ),
      ),
    ).rejects.toThrow("audit failure");
    await expect(
      database.db
        .select({ categoryId: financeTransactionAllocations.categoryId })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, transaction.id)),
    ).resolves.toEqual([{ categoryId: first.id }]);
  });

  it("blocks allocation and account lifecycle changes while reimbursement evidence exists", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Reimbursement lifecycle",
        email: `reimbursement-lifecycle-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Reimbursement lifecycle owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "reimbursement-lifecycle" };
    const [first, second] = await service.listCategories(owner.id);
    if (!first || !second) throw new Error("Reimbursement lifecycle categories were not seeded.");
    const expenseAccount = await service.createAccount(
      { balance: 500, institution: "Local", name: "Expense", provider: "manual" },
      context,
    );
    const expense = await service.createTransaction(
      {
        accountId: expenseAccount.id,
        amount: 100,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Shared dinner",
        notes: null,
      },
      context,
    );
    const brokenDown = await service.setTransactionBreakdown(
      expense.id,
      {
        allocations: [
          {
            amount: 100,
            categoryId: second.id,
            rationale: "Alex share",
            treatment: "reimbursable",
          },
        ],
        expectedTransactionUpdatedAt: expense.updatedAt,
        rationale: "Shared dinner.",
      },
      context,
    );
    const [allocation] = await database.db
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.transactionId, expense.id),
          eq(financeTransactionAllocations.state, "active"),
        ),
      );
    if (!allocation) throw new Error("Reimbursement allocation was not created.");
    const [reimbursement] = await database.db
      .insert(financeReimbursements)
      .values({
        allocationId: allocation.id,
        evidence: { sourceRefs: [], summary: "Receipt" },
        expectedAmount: 10_000,
        payer: "Alex",
        rationale: "Shared dinner.",
        userId: owner.id,
      })
      .returning();
    if (!reimbursement) throw new Error("Reimbursement case was not created.");
    await expect(
      service.setTransactionBreakdown(
        expense.id,
        {
          allocations: [{ amount: 100, categoryId: first.id, rationale: "Replace" }],
          expectedTransactionUpdatedAt: brokenDown.updatedAt,
          rationale: "Replace.",
        },
        context,
      ),
    ).rejects.toThrow("Cancel or adjust the reimbursement");
    await expect(
      service.updateTransaction(expense.id, { category: first.name }, context),
    ).rejects.toThrow("Cancel or adjust the reimbursement");
    await expect(service.deleteAccount(expenseAccount.id, context)).rejects.toThrow(
      "reimbursement cases or matched credits",
    );

    const creditAccount = await service.createAccount(
      { balance: 500, institution: "Local", name: "Credit", provider: "manual" },
      context,
    );
    const credit = await service.createTransaction(
      {
        accountId: creditAccount.id,
        amount: 100,
        category: null,
        categoryConfidence: null,
        date: "2026-07-20",
        direction: "income",
        merchant: "Alex",
        notes: null,
      },
      context,
    );
    await database.db.insert(financeReimbursementMatches).values({
      amount: 10_000,
      creditTransactionId: credit.id,
      evidence: { sourceRefs: [], summary: "Payment" },
      rationale: "Matched.",
      reimbursementId: reimbursement.id,
      userId: owner.id,
    });
    await expect(service.deleteAccount(creditAccount.id, context)).rejects.toThrow(
      "reimbursement cases or matched credits",
    );
    await database.db
      .update(financeReimbursements)
      .set({ status: "cancelled", cancelledAt: now })
      .where(eq(financeReimbursements.id, reimbursement.id));
    await expect(
      service.updateTransaction(expense.id, { category: first.name }, context),
    ).rejects.toThrow("Cancel or adjust");
    await database.db
      .delete(financeReimbursementMatches)
      .where(eq(financeReimbursementMatches.reimbursementId, reimbursement.id));
    await service.setTransactionBreakdown(
      expense.id,
      {
        allocations: [
          { amount: 100, categoryId: first.id, rationale: "Reentered after cancellation" },
        ],
        expectedTransactionUpdatedAt: brokenDown.updatedAt,
        rationale: "Cancelled and corrected",
      },
      context,
    );
    expect(
      await database.db
        .select()
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.id, allocation.id)),
    ).toMatchObject([{ state: "invalidated" }]);
    expect(
      await database.db
        .select()
        .from(financeReimbursements)
        .where(eq(financeReimbursements.id, reimbursement.id)),
    ).toMatchObject([{ status: "cancelled", allocationId: allocation.id }]);
    const unrelated = await service.createAccount(
      { balance: 0, institution: "Local", name: "Disposable", provider: "manual" },
      context,
    );
    await expect(service.deleteAccount(unrelated.id, context)).resolves.toBeUndefined();
  });

  it("keeps allocation-based merchant evidence mixed without downgrading explicit mixed behavior", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Mixed allocation merchant",
        email: `mixed-allocation-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Mixed allocation owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "mixed-allocation" };
    const [firstCategory, secondCategory] = await service.listCategories(owner.id);
    if (!firstCategory || !secondCategory)
      throw new Error("Allocation categories were not seeded.");
    const account = await service.createAccount(
      { balance: 500, institution: "Local", name: "Local checking", provider: "manual" },
      context,
    );
    const transaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 310,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Neighborhood Dining",
        notes: null,
      },
      context,
    );
    await service.setTransactionBreakdown(
      transaction.id,
      {
        allocations: [
          { amount: 90, categoryId: firstCategory.id, rationale: "Personal meal" },
          {
            amount: 220,
            categoryId: secondCategory.id,
            rationale: "Client meal",
            treatment: "reimbursable",
          },
        ],
        expectedTransactionUpdatedAt: transaction.updatedAt,
        rationale: "Dining receipt split.",
      },
      context,
    );
    const [merchant] = await database.db
      .select()
      .from(financeMerchants)
      .where(eq(financeMerchants.displayName, "Neighborhood Dining"));
    expect(merchant?.behavior).toBe("mixed");
    await database.db
      .update(financeMerchants)
      .set({ behavior: "mixed" })
      .where(eq(financeMerchants.id, merchant?.id ?? ""));
    const [updatedTransaction] = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transaction.id));
    if (!updatedTransaction) throw new Error("Mixed transaction was not updated.");
    await service.setTransactionBreakdown(
      transaction.id,
      {
        allocations: [{ amount: 310, categoryId: firstCategory.id, rationale: "Final receipt" }],
        expectedTransactionUpdatedAt: updatedTransaction.updatedAt.toISOString(),
        rationale: "Corrected receipt.",
      },
      context,
    );
    await expect(
      database.db
        .select({ behavior: financeMerchants.behavior })
        .from(financeMerchants)
        .where(eq(financeMerchants.id, merchant?.id ?? "")),
    ).resolves.toEqual([{ behavior: "mixed" }]);
  });

  it("records active-category replacements as corrections without treating treatment-only changes as diversity", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Allocation replacement evidence",
        email: `allocation-replacement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Allocation replacement owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "allocation-replacement" };
    const [firstCategory, secondCategory, thirdCategory] = await service.listCategories(owner.id);
    if (!firstCategory || !secondCategory || !thirdCategory)
      throw new Error("Replacement categories were not seeded.");
    const account = await service.createAccount(
      { balance: 200, institution: "Local", name: "Replacement checking", provider: "manual" },
      context,
    );
    const transaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 100,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Replacement merchant",
        notes: null,
      },
      context,
    );
    await service.setTransactionBreakdown(
      transaction.id,
      {
        allocations: [
          { amount: 40, categoryId: firstCategory.id, rationale: "First share" },
          { amount: 60, categoryId: secondCategory.id, rationale: "Second share" },
        ],
        expectedTransactionUpdatedAt: transaction.updatedAt,
        rationale: "Initial mixed receipt.",
      },
      context,
    );
    const [replacedRevision] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transaction.id));
    if (!replacedRevision) throw new Error("Replacement transaction was not found.");
    await service.setTransactionBreakdown(
      transaction.id,
      {
        allocations: [
          { amount: 50, categoryId: secondCategory.id, rationale: "Retained share" },
          { amount: 50, categoryId: thirdCategory.id, rationale: "New share" },
        ],
        expectedTransactionUpdatedAt: replacedRevision.updatedAt.toISOString(),
        rationale: "Corrected mixed receipt.",
      },
      context,
    );
    await expect(
      database.db
        .select({
          categoryId: financeClassificationDecisions.categoryId,
          outcome: financeClassificationDecisions.outcome,
        })
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, transaction.id)),
    ).resolves.toEqual(
      expect.arrayContaining([
        { categoryId: firstCategory.id, outcome: "corrected" },
        { categoryId: thirdCategory.id, outcome: "confirmed" },
      ]),
    );

    const treatmentOnly = await service.createTransaction(
      {
        accountId: account.id,
        amount: 100,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Treatment-only merchant",
        notes: null,
      },
      context,
    );
    await service.setTransactionBreakdown(
      treatmentOnly.id,
      {
        allocations: [{ amount: 100, categoryId: firstCategory.id, rationale: "Initial share" }],
        expectedTransactionUpdatedAt: treatmentOnly.updatedAt,
        rationale: "Initial receipt.",
      },
      context,
    );
    const [treatmentRevision] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, treatmentOnly.id));
    if (!treatmentRevision) throw new Error("Treatment-only transaction was not found.");
    await service.setTransactionBreakdown(
      treatmentOnly.id,
      {
        allocations: [
          { amount: 50, categoryId: firstCategory.id, rationale: "Personal share" },
          {
            amount: 50,
            categoryId: firstCategory.id,
            rationale: "Reimbursable share",
            treatment: "reimbursable",
          },
        ],
        expectedTransactionUpdatedAt: treatmentRevision.updatedAt.toISOString(),
        rationale: "Treatment-only correction.",
      },
      context,
    );
    await expect(
      database.db
        .select({ outcome: financeClassificationDecisions.outcome })
        .from(financeClassificationDecisions)
        .where(
          and(
            eq(financeClassificationDecisions.transactionId, treatmentOnly.id),
            eq(financeClassificationDecisions.outcome, "corrected"),
          ),
        ),
    ).resolves.toEqual([]);
  });

  it("uses a legacy category as replacement evidence only when no allocation history exists", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Legacy replacement evidence",
        email: `legacy-replacement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Legacy replacement owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "legacy-replacement" };
    const [oldCategory, newCategory] = await service.listCategories(owner.id);
    if (!oldCategory || !newCategory)
      throw new Error("Legacy replacement categories were not seeded.");
    const account = await service.createAccount(
      { balance: 20, institution: "Legacy", name: "Legacy checking", provider: "manual" },
      context,
    );
    const legacy = await service.createTransaction(
      {
        accountId: account.id,
        amount: 10,
        category: oldCategory.name,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Legacy replacement merchant",
        notes: null,
      },
      context,
    );
    await database.db
      .delete(financeTransactionAllocations)
      .where(eq(financeTransactionAllocations.transactionId, legacy.id));
    await service.setTransactionBreakdown(
      legacy.id,
      {
        allocations: [{ amount: 10, categoryId: newCategory.id, rationale: "Reclassified legacy" }],
        expectedTransactionUpdatedAt: legacy.updatedAt,
        rationale: "Replace unbackfilled legacy category.",
      },
      context,
    );
    await expect(
      database.db
        .select({
          categoryId: financeClassificationDecisions.categoryId,
          outcome: financeClassificationDecisions.outcome,
        })
        .from(financeClassificationDecisions)
        .where(eq(financeClassificationDecisions.transactionId, legacy.id)),
    ).resolves.toEqual(
      expect.arrayContaining([{ categoryId: oldCategory.id, outcome: "corrected" }]),
    );

    const invalidated = await service.createTransaction(
      {
        accountId: account.id,
        amount: 10,
        category: oldCategory.name,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Invalidated replacement merchant",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactionAllocations)
      .set({ invalidatedAt: now, state: "invalidated" })
      .where(eq(financeTransactionAllocations.transactionId, invalidated.id));
    await service.setTransactionBreakdown(
      invalidated.id,
      {
        allocations: [
          { amount: 10, categoryId: newCategory.id, rationale: "Reviewed replacement" },
        ],
        expectedTransactionUpdatedAt: invalidated.updatedAt,
        rationale: "Do not reuse invalidated history as legacy evidence.",
      },
      context,
    );
    await expect(
      database.db
        .select({ outcome: financeClassificationDecisions.outcome })
        .from(financeClassificationDecisions)
        .where(
          and(
            eq(financeClassificationDecisions.transactionId, invalidated.id),
            eq(financeClassificationDecisions.categoryId, oldCategory.id),
            eq(financeClassificationDecisions.outcome, "corrected"),
          ),
        ),
    ).resolves.toEqual([]);
  });

  it("allows a Dining receipt to split personal and reimbursable shares in the same category", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Same category allocation",
        email: `same-category-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Same-category allocation owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = {
      principal: financePrincipal(owner.id),
      requestId: "same-category-allocation",
    };
    const dining = (await service.listCategories(owner.id)).find(
      (category) => category.name === "Dining",
    );
    if (!dining) throw new Error("Dining category was not seeded.");
    const account = await service.createAccount(
      { balance: 310, institution: "Local", name: "Dining card", provider: "manual" },
      context,
    );
    const transaction = await service.createTransaction(
      {
        accountId: account.id,
        amount: 310,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Dining receipt",
        notes: null,
      },
      context,
    );
    await expect(
      service.setTransactionBreakdown(
        transaction.id,
        {
          allocations: [
            { amount: 90, categoryId: dining.id, rationale: "Personal share" },
            {
              amount: 220,
              categoryId: dining.id,
              rationale: "Client share",
              treatment: "reimbursable",
            },
          ],
          expectedTransactionUpdatedAt: transaction.updatedAt,
          rationale: "Dining reimbursement split.",
        },
        context,
      ),
    ).resolves.toMatchObject({
      allocations: expect.arrayContaining([
        expect.objectContaining({ amount: 90, categoryId: dining.id, treatment: "personal" }),
        expect.objectContaining({ amount: 220, categoryId: dining.id, treatment: "reimbursable" }),
      ]),
    });
  });

  it("questions vault moves and card payments, and preserves rent spending", async () => {
    let reconciliationNow = now;
    const service = createFinanceService({ db: database.db, now: () => reconciliationNow });
    const context = { principal: financePrincipal(userId), requestId: "transfer-reconciliation" };
    const cash = await service.createAccount(
      { balance: 2000, institution: "SoFi", kind: "cash", name: "Checking", provider: "manual" },
      context,
    );
    const card = await service.createAccount(
      { balance: -500, institution: "Card", kind: "debt", name: "Credit card", provider: "manual" },
      context,
    );
    const vault = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 500,
        category: "RENT_AND_UTILITIES",
        categoryConfidence: null,
        date: "2026-07-18",
        direction: "expense",
        merchant: "To Rent Vault",
        notes: null,
      },
      context,
    );
    const rent = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 1500,
        category: null,
        categoryConfidence: null,
        date: "2026-07-18",
        direction: "expense",
        merchant: "Lee Tackman",
        notes: null,
      },
      context,
    );
    const payment = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 200,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-18",
        direction: "expense",
        merchant: "AMEX EPAYMENT",
        notes: null,
      },
      context,
    );
    const cardPayment = await service.createTransaction(
      {
        accountId: card.id,
        amount: 200,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "income",
        merchant: "AUTOPAY PAYMENT - THANK YOU",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider" })
      .where(inArray(financeTransactions.id, [vault.id, payment.id, cardPayment.id]));
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "USD" })
      .where(inArray(financeTransactions.id, [payment.id, cardPayment.id]));

    await expect(service.reconcileTransfers(userId)).resolves.toEqual({ paired: 0, transfers: 0 });
    const transactions = await service.listTransactions(userId, { limit: 200, review: "all" });
    expect(transactions.items.find((item) => item.id === vault.id)).toMatchObject({
      direction: "expense",
      needsReview: true,
      reconciliationStatus: "candidate",
    });
    expect(transactions.items.find((item) => item.id === payment.id)).toMatchObject({
      category: "LOAN_PAYMENTS",
      needsReview: true,
      reconciliationStatus: "candidate",
      direction: "expense",
    });
    expect(transactions.items.find((item) => item.id === cardPayment.id)).toMatchObject({
      category: "LOAN_PAYMENTS",
      needsReview: true,
      reconciliationStatus: "candidate",
      direction: "income",
    });
    const categorizedRent = transactions.items.find((item) => item.id === rent.id);
    expect(categorizedRent).toMatchObject({
      category: null,
      direction: "expense",
    });
    reconciliationNow = new Date(now.getTime() + 60_000);
    await expect(service.reconcileTransfers(userId)).resolves.toEqual({ paired: 0, transfers: 0 });
    expect(
      (await service.listTransactions(userId, { limit: 200, review: "all" })).items.find(
        (item) => item.id === rent.id,
      )?.updatedAt,
    ).toBe(categorizedRent?.updatedAt);
    const secondPayment = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 325,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-20",
        direction: "expense",
        merchant: "AMEX EPAYMENT",
        notes: null,
      },
      context,
    );
    const secondCardPayment = await service.createTransaction(
      {
        accountId: card.id,
        amount: 325,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-20",
        direction: "income",
        merchant: "AUTOPAY PAYMENT - THANK YOU",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider" })
      .where(inArray(financeTransactions.id, [secondPayment.id, secondCardPayment.id]));
    await database.db
      .update(financeTransactions)
      .set({ currencyCode: "USD" })
      .where(inArray(financeTransactions.id, [secondPayment.id, secondCardPayment.id]));
    const concurrentReconciliations = await Promise.all([
      service.reconcileTransfers(userId),
      service.reconcileTransfers(userId),
    ]);
    expect(concurrentReconciliations.reduce((sum, result) => sum + result.paired, 0)).toBe(0);
    const concurrentlyQueued = await database.db
      .select({
        reconciliationStatus: financeTransactions.reconciliationStatus,
        transferGroupId: financeTransactions.transferGroupId,
      })
      .from(financeTransactions)
      .where(inArray(financeTransactions.id, [secondPayment.id, secondCardPayment.id]));
    expect(concurrentlyQueued).toHaveLength(2);
    expect(concurrentlyQueued[0]?.transferGroupId).toBeNull();
    expect(concurrentlyQueued[1]?.transferGroupId).toBe(concurrentlyQueued[0]?.transferGroupId);
    expect(concurrentlyQueued.every((item) => item.reconciliationStatus === "candidate")).toBe(
      true,
    );
    const currencyOut = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 777,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-22",
        direction: "expense",
        merchant: "CARD PAYMENT",
        notes: null,
      },
      context,
    );
    const currencyIn = await service.createTransaction(
      {
        accountId: card.id,
        amount: 777,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-22",
        direction: "income",
        merchant: "CARD PAYMENT",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider", currencyCode: "USD" })
      .where(eq(financeTransactions.id, currencyOut.id));
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider", currencyCode: "EUR" })
      .where(eq(financeTransactions.id, currencyIn.id));
    await expect(service.reconcileTransfers(userId)).resolves.toEqual({ paired: 0, transfers: 0 });
    await expect(
      database.db
        .select({ reconciliationStatus: financeTransactions.reconciliationStatus })
        .from(financeTransactions)
        .where(inArray(financeTransactions.id, [currencyOut.id, currencyIn.id])),
    ).resolves.toEqual([
      { reconciliationStatus: "candidate" },
      { reconciliationStatus: "candidate" },
    ]);
    await Promise.all([
      service.reconcileTransfers(userId),
      service.updateTransaction(rent.id, { category: "Shopping", learnMerchant: false }, context),
    ]);
    expect(
      (await service.listTransactions(userId, { limit: 200, review: "all" })).items.find(
        (item) => item.id === rent.id,
      ),
    ).toMatchObject({
      category: "Shopping",
      categorySource: "user",
      direction: "expense",
    });
    const unrelatedTransactionLock = await database.pool.connect();
    let reconciliation: ReturnType<typeof service.reconcileTransfers> | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await unrelatedTransactionLock.query("BEGIN");
      await unrelatedTransactionLock.query(
        "SELECT id FROM finance_transactions WHERE id = $1 FOR UPDATE",
        [rent.id],
      );
      reconciliation = service.reconcileTransfers(userId);
      await expect(
        Promise.race([
          reconciliation,
          new Promise((_, reject) => {
            timeout = setTimeout(
              () => reject(new Error("Reconciliation waited on an explicit unrelated decision.")),
              1_000,
            );
          }),
        ]),
      ).resolves.toEqual(expect.objectContaining({ paired: 0 }));
    } finally {
      if (timeout) clearTimeout(timeout);
      await unrelatedTransactionLock.query("ROLLBACK");
      unrelatedTransactionLock.release();
      if (reconciliation) await Promise.allSettled([reconciliation]);
    }
  });

  it("leaves a card payment out of spending and refunds only when a connected card received it", async () => {
    const [cardUser] = await database.db
      .insert(users)
      .values({
        displayName: "Card payer",
        email: "card-payer@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!cardUser) throw new Error("Card user was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(cardUser.id), requestId: "card-payment" };
    const checking = await service.createAccount(
      {
        balance: 5000,
        institution: "Test bank",
        name: "Checking",
        currencyCode: "USD",
        provider: "manual",
      },
      context,
    );
    const card = await service.createAccount(
      {
        balance: 300,
        institution: "Test bank",
        name: "Card",
        currencyCode: "USD",
        provider: "manual",
      },
      context,
    );
    const observe = (status: "connected" | "needs_reauth") =>
      database.db
        .update(financeAccounts)
        .set({ kind: "debt", providerType: "credit", status })
        .where(eq(financeAccounts.id, card.id));
    await observe("connected");
    const add = async (
      accountId: string,
      amount: number,
      direction: "expense" | "income",
      category: string,
      date: string,
      cardPayment: boolean,
    ) => {
      const created = await service.createTransaction(
        {
          accountId,
          amount,
          category,
          categoryConfidence: null,
          date,
          direction,
          merchant: `${category} ${amount}`,
          notes: null,
        },
        context,
      );
      if (cardPayment)
        await database.db
          .update(financeTransactions)
          .set({ providerCategoryDetailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" })
          .where(eq(financeTransactions.id, created.id));
    };
    await add(card.id, 40, "expense", "Shopping", "2026-07-08", false);
    await add(checking.id, 300, "expense", "LOAN_PAYMENTS", "2026-07-10", true);
    await add(card.id, 300, "income", "LOAN_PAYMENTS", "2026-07-11", true);
    // No observed card received this one: it paid a card nohmi cannot see.
    await add(checking.id, 77, "expense", "LOAN_PAYMENTS", "2026-07-12", true);
    await reviewedCreateBudget(
      service,
      { category: "Debt Payments", limit: 500, month: "2026-07" },
      context,
    );

    await expect(service.listOverview(cardUser.id, "2026-07")).resolves.toMatchObject({
      refundCreditsThisMonth: 0,
      spendingThisMonth: 117,
    });
    await expect(service.getBudgetStatus(cardUser.id, "2026-07")).resolves.toEqual([
      expect.objectContaining({ spent: 77 }),
    ]);
    await expect(service.getBudgetPace(cardUser.id, "month")).resolves.toMatchObject({
      cells: expect.arrayContaining([
        // Cumulative: the settled payment and its receipt add nothing on the 10th and 11th, and
        // the $40 in a category with no limit is not measured against this one.
        expect.objectContaining({ date: "2026-07-11", spent: 0 }),
        expect.objectContaining({ date: "2026-07-12", spent: 77 }),
      ]),
    });

    // A lost connection is never affirmative evidence that a payment became a refund.
    await observe("needs_reauth");
    await expect(service.listOverview(cardUser.id, "2026-07")).resolves.toMatchObject({
      refundCreditsThisMonth: 0,
    });
    await expect(service.getBudgetStatus(cardUser.id, "2026-07")).resolves.toEqual([
      // The inactive card cannot verify settlement, and the receipt is not a linked refund.
      expect.objectContaining({ spent: 377 }),
    ]);
  });

  it("uses posted net spending, requires verified refund links, and exposes complete ledger health and export data", async () => {
    const [integrityUser] = await database.db
      .insert(users)
      .values({
        displayName: "Integrity",
        email: "integrity@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!integrityUser) throw new Error("Integrity user was not created.");
    const integrityId = integrityUser.id;
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(integrityId), requestId: "ledger-integrity" };
    const account = await service.createAccount(
      {
        balance: 1000,
        currencyCode: "USD",
        institution: "Test bank",
        name: "Checking",
        provider: "manual",
      },
      context,
    );
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 100,
        category: "Shopping",
        categoryConfidence: null,
        date: "2026-07-10",
        direction: "expense",
        merchant: "Store",
        notes: null,
      },
      context,
    );
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 20,
        category: "Shopping",
        categoryConfidence: null,
        date: "2026-07-11",
        direction: "income",
        merchant: "Store refund",
        notes: null,
      },
      context,
    );
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 1,
        category: null,
        categoryConfidence: null,
        date: "2026-07-12",
        direction: "transfer",
        merchant: "12345",
        notes: null,
      },
      context,
    );
    await reviewedCreateBudget(
      service,
      { category: "Shopping", limit: 90, month: "2026-07" },
      context,
    );

    await expect(service.getBudgetStatus(integrityId, "2026-07")).resolves.toEqual([
      // The unmatched deposit is not a verified refund.
      expect.objectContaining({ remaining: -10, spent: 100 }),
    ]);
    await expect(service.listOverview(integrityId, "2026-07")).resolves.toMatchObject({
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      spendingThisMonth: 100,
    });
    await expect(service.getLedgerHealth(integrityId)).resolves.toMatchObject({
      balanceOnlyAccounts: 0,
      pendingTransactions: 0,
    });
    await expect(service.exportData(integrityId)).resolves.toMatchObject({
      accounts: [expect.objectContaining({ id: account.id })],
      transactions: expect.arrayContaining([
        expect.objectContaining({ merchant: "12345" }),
        expect.objectContaining({ merchant: "Store" }),
        expect.objectContaining({ merchant: "Store refund" }),
      ]),
    });
  });

  it("rejects foreign and non-Plaid Provider Item pointers from every account health projection", async () => {
    const [foreignOwner, crossOwnerReader, manualReader] = await database.db
      .insert(users)
      .values([
        {
          displayName: "Foreign health owner",
          email: `foreign-health-owner-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Cross-owner health reader",
          email: `cross-owner-health-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
        {
          displayName: "Manual pointer reader",
          email: `manual-pointer-health-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        },
      ])
      .returning();
    if (!foreignOwner || !crossOwnerReader || !manualReader) {
      throw new Error("Account health integrity users were not created.");
    }
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    const [foreignAccount] = await providerItems.upsertConnection({
      accessToken: "foreign-health-token",
      accounts: [
        {
          accountId: "foreign-health-anchor",
          balanceCurrent: 10,
          currencyCode: "USD",
          name: "Foreign health anchor",
          officialName: null,
        },
      ],
      context: {
        principal: financePrincipal(foreignOwner.id),
        requestId: "foreign-health-connect",
      },
      institution: "Foreign Health Bank",
      itemId: "foreign-health-item",
    });
    const [manualAnchor] = await providerItems.upsertConnection({
      accessToken: "manual-pointer-token",
      accounts: [
        {
          accountId: "manual-pointer-anchor",
          balanceCurrent: 20,
          currencyCode: "USD",
          name: "Manual pointer anchor",
          officialName: null,
        },
      ],
      context: {
        principal: financePrincipal(manualReader.id),
        requestId: "manual-pointer-connect",
      },
      institution: "Manual Pointer Bank",
      itemId: "manual-pointer-item",
    });
    if (!foreignAccount || !manualAnchor) {
      throw new Error("Account health integrity Items were not created.");
    }
    const [foreignItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, foreignOwner.id));
    const [manualItem] = await database.db
      .select()
      .from(financeProviderItems)
      .where(eq(financeProviderItems.userId, manualReader.id));
    if (!foreignItem || !manualItem) {
      throw new Error("Account health integrity Item rows were not created.");
    }
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: null,
        syncError: "FOREIGN_HEALTH_CANARY",
        syncErrorCategory: "configuration",
        syncErrorCode: "foreign_health_canary",
        syncFailureCount: 1,
        syncRecovery: "operator",
        syncState: "blocked",
      })
      .where(eq(financeProviderItems.id, foreignItem.id));
    await database.db.insert(financeAccounts).values([
      {
        institution: "Corrupt Cross-owner Bank",
        name: "Cross-owner corrupt pointer",
        provider: "plaid",
        providerAccountId: "cross-owner-health-pointer",
        providerItemRecordId: foreignItem.id,
        status: "connected",
        userId: crossOwnerReader.id,
      },
      {
        institution: "Corrupt Manual Bank",
        name: "Manual corrupt pointer",
        provider: "manual",
        providerItemRecordId: manualItem.id,
        status: "manual",
        userId: manualReader.id,
      },
    ]);
    const service = createFinanceService({ db: database.db, now: () => now });
    const projections = (readerId: string) => [
      service.listOverview(readerId),
      service.exportData(readerId),
      service.getGuidedSetupContext(readerId),
      service.getLedgerHealth(readerId),
    ];

    for (const readerId of [crossOwnerReader.id, manualReader.id]) {
      const results = await Promise.allSettled(projections(readerId));
      expect(results).toHaveLength(4);
      for (const result of results) {
        expect(result.status).toBe("rejected");
        if (result.status === "rejected") {
          expect(result.reason).toMatchObject({ code: "conflict" });
          expect(String(result.reason)).not.toContain("FOREIGN_HEALTH_CANARY");
        }
      }
    }

    await database.db
      .delete(users)
      .where(inArray(users.id, [foreignOwner.id, crossOwnerReader.id, manualReader.id]));
  });

  it("keeps everyday spending out of bills and matches a known bill however its merchant is written", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Bill finder",
      email: `bills-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "bill-finder" };
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 5_000, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      context,
    );
    const obligation = (
      merchant: string,
      source: "inferred" | "user",
      status: "active" | "needs_review",
    ) => ({
      accountId: account.id,
      amountTolerance: 500,
      cadence: "monthly" as const,
      confidence: source === "user" ? 9_000 : 8_200,
      displayName: merchant,
      expectedAmount: 165_000,
      kind: "bill" as const,
      merchant,
      nextExpectedDate: "2026-08-01",
      source,
      status,
      userId,
    });
    // The person's own rent, written in capitals, and an earlier mistaken guess about groceries.
    await database.db
      .insert(financeRecurringObligations)
      .values([
        obligation("RENT", "user", "active"),
        { ...obligation("whole foods", "inferred", "needs_review"), expectedAmount: 10_920 },
        { ...obligation("joe s pizza", "user", "active"), expectedAmount: 3_150 },
      ]);
    const charges: Array<[string, string, number]> = [
      ["RENT", "Housing", 1_650],
      ["Whole Foods", "Groceries", 109.2],
      ["Joe's Pizza", "Dining", 31.5],
      ["Hudson Table", "Dining", 69],
      ["Con Edison", "Utilities", 84],
    ];
    for (const date of ["2026-04-01", "2026-05-01", "2026-06-01", "2026-07-01"])
      for (const [merchant, category, amount] of charges)
        await service.createTransaction(
          {
            accountId: account.id,
            amount,
            category,
            categoryConfidence: 1,
            date,
            direction: "expense",
            merchant,
            notes: null,
          },
          context,
        );
    await service.refreshCashflowInsights(userId);

    const bills = await service.listRecurringObligations(userId);
    const byMerchant = new Map(bills.map((row) => [row.merchant, row]));
    // One rent: the confirmed bill, not a second "rent" guessed from the same charges.
    expect(bills.filter((row) => /rent/i.test(row.merchant))).toEqual([
      expect.objectContaining({ merchant: "RENT", source: "user", status: "active" }),
    ]);
    // Groceries and restaurants are habits, not bills; the old guess is withdrawn.
    expect(byMerchant.get("whole foods")).toMatchObject({ status: "cancelled" });
    expect(byMerchant.has("hudson table")).toBe(false);
    // What the person confirmed is never withdrawn.
    expect(byMerchant.get("joe s pizza")).toMatchObject({ source: "user", status: "active" });
    // A real bill is still found.
    expect(byMerchant.get("con edison")).toMatchObject({
      kind: "bill",
      source: "inferred",
      cadence: "monthly",
    });

    // The refresh sees the last committed, inferred version until the human
    // confirmation commits. Its queued withdrawal must lose that race.
    const [candidate] = await database.db
      .insert(financeRecurringObligations)
      .values({ ...obligation("hudson table", "inferred", "needs_review"), expectedAmount: 6900 })
      .returning();
    if (!candidate) throw new Error("Missing concurrent bill fixture.");
    const { refresh, confirmed } = await database.db.transaction(async (tx) => {
      const confirmed = await service.updateRecurringObligation(
        candidate.id,
        { status: "active", expectedRevision: candidate.revision },
        context,
        tx,
      );
      const refresh = service.refreshCashflowInsights(userId);
      void refresh.catch(() => undefined);
      await waitForLockWaiters(database.pool, 1);
      return { refresh, confirmed };
    });
    await refresh;
    expect(
      (await service.listRecurringObligations(userId)).find((row) => row.id === candidate.id),
    ).toEqual(confirmed);
  });

  it("keeps a month-end bill on its day after a shorter month", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Month end",
      email: `month-end-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 5_000, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      { principal: financePrincipal(userId), requestId: "month-end" },
    );
    await database.db.insert(financeTransactions).values(
      ["2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"].map((transactionDate) => ({
        accountId: account.id,
        amount: 8_400,
        category: "Utilities",
        currencyCode: "USD",
        direction: "expense" as const,
        merchant: "Example Power",
        transactionDate,
        userId,
      })),
    );
    await service.refreshCashflowInsights(userId);
    expect(await service.listRecurringObligations(userId)).toEqual([
      expect.objectContaining({ cadence: "monthly", nextExpectedDate: "2026-07-31" }),
    ]);
  });

  it("keeps a confirmed month-end bill on its day when February's payment posts late", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Late month end",
      email: `late-month-end-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const account = await createFinanceService({ db: database.db, now: () => now }).createAccount(
      { balance: 5_000, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      { principal: financePrincipal(userId), requestId: "late-month-end" },
    );
    await database.db
      .update(financeAccounts)
      .set({ currencyCode: "USD" })
      .where(eq(financeAccounts.id, account.id));
    await database.db.insert(financeRecurringObligations).values({
      userId,
      accountId: account.id,
      merchant: "Example Power",
      displayName: "Example Power",
      kind: "bill",
      cadence: "monthly",
      expectedAmount: 8_400,
      amountTolerance: 700,
      lastObservedDate: "2025-12-31",
      nextExpectedDate: "2026-01-31",
      confidence: 10_000,
      source: "user",
      status: "active",
    });
    const paid = async (transactionDate: string, today: string) => {
      await database.db.insert(financeTransactions).values({
        accountId: account.id,
        amount: 8_400,
        category: "Utilities",
        currencyCode: "USD",
        direction: "expense",
        merchant: "Example Power",
        transactionDate,
        userId,
      });
      const service = createFinanceService({
        db: database.db,
        now: () => new Date(`${today}T12:00:00Z`),
      });
      await service.refreshCashflowInsights(userId);
      return (await service.listRecurringObligations(userId))[0]?.nextExpectedDate;
    };
    // Each payment posts a day or two late, in the month after the one it pays for.
    expect(await paid("2026-02-01", "2026-02-02")).toBe("2026-02-28");
    expect(await paid("2026-03-02", "2026-03-03")).toBe("2026-03-31");
    expect(await paid("2026-04-01", "2026-04-02")).toBe("2026-04-30");
  });

  it("never guesses a bill or income again after the person says it is not one", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Wrong guesses",
      email: `wrong-guesses-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "wrong-guesses" };
    const at = (today: string) =>
      createFinanceService({ db: database.db, now: () => new Date(`${today}T12:00:00Z`) });
    const account = await at("2026-05-20").createAccount(
      {
        currencyCode: "USD",
        balance: 5_000,
        institution: "Bank",
        kind: "cash",
        name: "Checking",
        provider: "manual",
      },
      context,
    );
    const add = (dates: string[]) =>
      database.db.insert(financeTransactions).values(
        dates.flatMap((transactionDate) => [
          {
            accountId: account.id,
            amount: 8_400,
            category: "Utilities",
            currencyCode: "USD",
            direction: "expense" as const,
            merchant: "Example Power",
            transactionDate,
            userId,
          },
          {
            accountId: account.id,
            amount: 90_000,
            category: "Income",
            currencyCode: "USD",
            direction: "income" as const,
            merchant: "Harbor Corner Payroll",
            transactionDate,
            userId,
          },
        ]),
      );
    const read = async (service: ReturnType<typeof at>) => ({
      income: await service.listIncomeStreams(userId),
      bills: await service.listRecurringObligations(userId),
    });
    await add(["2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15", "2026-05-15"]);
    const may = at("2026-05-20");
    await may.refreshCashflowInsights(userId);
    const guessed = await read(may);
    expect(guessed.income).toMatchObject([{ source: "inferred" }]);
    expect(guessed.bills).toMatchObject([{ source: "inferred" }]);
    for (const [itemType, item, operation] of [
      ["income", guessed.income[0], "pause"],
      ["obligation", guessed.bills[0], "cancel"],
    ] as const) {
      if (!item?.revision) throw new Error("Missing guess.");
      await may.manageFinanceRecurringItem(
        {
          operation,
          itemType,
          itemId: item.id,
          expectedRevision: item.revision,
          idempotencyKey: `wrong-${itemType}`,
        },
        await loadFinanceAuthorization({ db: database.db, ...context }),
      );
    }
    await add(["2026-06-15", "2026-07-15"]);
    const july = at("2026-07-20");
    await july.refreshCashflowInsights(userId);
    const later = await read(july);
    expect(later.income).toMatchObject([{ source: "user", status: "paused" }]);
    expect(later.bills).toMatchObject([{ source: "user", status: "cancelled" }]);
  });

  it("keeps real bills and withdraws ones that were habits, ended or left with their account", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Real bills",
      email: `real-bills-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "real-bills" };
    const service = createFinanceService({ db: database.db, now: () => now });
    const open = (name: string) =>
      service.createAccount(
        { balance: 5_000, institution: "Bank", kind: "cash", name, provider: "manual" },
        context,
      );
    const account = await open("Checking");
    const closed = await open("Old checking");
    const unheard = await open("Failing sync");
    const charge = (
      merchant: string,
      amount: number,
      dates: string[],
      category: string,
      accountId = account.id,
    ) =>
      dates.map((transactionDate) => ({
        accountId,
        amount,
        category,
        currencyCode: "USD",
        direction: "expense" as const,
        merchant,
        transactionDate,
        userId,
      }));
    const months = ["2026-04-03", "2026-05-03", "2026-06-03", "2026-07-03"];
    await database.db
      .insert(financeTransactions)
      .values([
        ...charge("Example Power", 8_400, months, "Utilities"),
        ...charge("Example Pizza", 1_900, months, "Dining"),
        ...charge("Example Alarm", 5_000, ["2025-10-03", "2025-11-03", "2025-12-03"], "Bills"),
        ...charge("Example Phone", 4_000, months, "Phone", closed.id),
        ...charge(
          "Example Internet",
          6_000,
          ["2026-03-03", "2026-04-03", "2026-05-03"],
          "Internet",
          unheard.id,
        ),
      ]);
    const guess = (merchant: string, over: object = {}) => ({
      accountId: account.id,
      amountTolerance: 700,
      cadence: "monthly" as const,
      confidence: 8_200,
      displayName: merchant,
      expectedAmount: 5_000,
      kind: "bill" as const,
      merchant: merchant.toLowerCase(),
      nextExpectedDate: "2026-08-01",
      source: "inferred" as const,
      status: "needs_review" as const,
      userId,
      ...over,
    });
    await database.db
      .insert(financeRecurringObligations)
      .values([
        guess("Example Pizza"),
        guess("Example Alarm", { status: "active", kind: "subscription" }),
        guess("Example Phone", { accountId: closed.id }),
        guess("Example Club", { source: "user", status: "active" }),
      ]);
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, closed.id));
    // Still connected, but nothing has come through since May.
    await database.db
      .update(financeAccounts)
      .set({ provider: "plaid", lastSyncedAt: new Date("2026-05-20T12:00:00Z") })
      .where(eq(financeAccounts.id, unheard.id));

    await service.refreshCashflowInsights(userId);

    const found = new Map(
      (await service.listRecurringObligations(userId)).map((row) => [row.displayName, row.status]),
    );
    expect(Object.fromEntries(found)).toEqual({
      "Example Power": "needs_review",
      "Example Internet": "needs_review",
      "Example Pizza": "cancelled",
      "Example Alarm": "cancelled",
      "Example Phone": "cancelled",
      "Example Club": "active",
    });
  });

  it("keeps the same inferred bill open on every refresh when a withdrawn twin exists", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Stable bills",
      email: `stable-bills-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "stable-bills" };
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 5_000, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      context,
    );
    const bill = (merchant: string, status: "cancelled" | "needs_review", createdAt: Date) => ({
      accountId: account.id,
      amountTolerance: 700,
      cadence: "monthly" as const,
      confidence: 8_200,
      displayName: "Con Edison",
      expectedAmount: 8_400,
      kind: "bill" as const,
      merchant,
      nextExpectedDate: "2026-08-01",
      source: "inferred" as const,
      status,
      userId,
      createdAt,
    });
    for (const date of ["2026-04-03", "2026-05-03", "2026-06-03", "2026-07-03"])
      await service.createTransaction(
        {
          accountId: account.id,
          amount: 84,
          category: "Utilities",
          categoryConfidence: 1,
          date,
          direction: "expense",
          merchant: "Con Edison",
          notes: null,
        },
        context,
      );
    await database.db
      .delete(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    // A withdrawn guess, stored first, and the open bill for the same merchant.
    const [withdrawn, open] = await database.db
      .insert(financeRecurringObligations)
      .values([
        bill("CON EDISON", "cancelled", new Date("2026-05-01T00:00:00Z")),
        bill("con edison", "needs_review", new Date("2026-06-01T00:00:00Z")),
      ])
      .returning();
    const statuses = async () =>
      new Map((await service.listRecurringObligations(userId)).map((row) => [row.id, row.status]));
    await service.refreshCashflowInsights(userId);
    const first = await statuses();
    await service.refreshCashflowInsights(userId);
    const second = await statuses();
    if (!open || !withdrawn) throw new Error("Missing bill fixture");
    expect(first.get(open.id)).toBe("needs_review");
    expect(first.get(withdrawn.id)).toBe("cancelled");
    expect(second).toEqual(first);
  });

  it("recovers concurrent manual creates by owner and attempt without replaying a corrected draft", async () => {
    const db = database.db;
    const owner = async () => {
      const userId = crypto.randomUUID();
      await db.insert(users).values({
        id: userId,
        displayName: "Creation test",
        email: `${userId}@example.com`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      });
      return { principal: financePrincipal(userId), requestId: crypto.randomUUID() };
    };
    const context = await owner();
    const { userId } = context.principal;
    const auth = await loadFinanceAuthorization({ db, ...context });
    const service = createFinanceService({ db, now: () => now });
    const idempotencyKey = crypto.randomUUID();
    const intent = { kind: "account" as const, expectedOwnerId: userId, idempotencyKey };
    const input = {
      expectedOwnerId: userId,
      idempotencyKey,
      balance: 2400,
      institution: "Test Bank",
      kind: "cash" as const,
      name: "Checking",
      provider: "manual" as const,
      currencyCode: "USD",
    };
    const create = () => service.createAccount(input, context);
    expect(await service.recoverFinanceCreation(intent, auth)).toEqual({ state: "unknown" });
    const [first, second] = await Promise.all([create(), create()]);
    expect(second.id).toBe(first.id);
    expect(await service.recoverFinanceCreation(intent, auth)).toEqual({
      state: "completed",
      id: first.id,
    });
    expect(await service.recoverFinanceCreation({ ...intent, kind: "transaction" }, auth)).toEqual({
      state: "unknown",
    });
    const other = await owner();
    const otherAuth = await loadFinanceAuthorization({ db, ...other });
    await expect(service.recoverFinanceCreation(intent, otherAuth)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      service.createAccount({ ...input, idempotencyKey: undefined }, other),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.createAccount(input, other)).rejects.toMatchObject({ code: "forbidden" });
    expect(
      await service.recoverFinanceCreation(
        { ...intent, expectedOwnerId: otherAuth.userId },
        otherAuth,
      ),
    ).toEqual({ state: "unknown" });
    await expect(
      service.recoverFinanceCreation(intent, { ...auth, actorType: "agent" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.createAccount(input, { ...context, principal: financeAgentPrincipal(userId) }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.createAccount({ ...input, balance: 2900 }, context)).rejects.toMatchObject(
      { code: "conflict" },
    );
    await db
      .update(financeAccounts)
      .set({ balance: 275000 })
      .where(eq(financeAccounts.id, first.id));
    expect(await create()).toMatchObject({ id: first.id, balance: 2750 });
    const transaction = {
      accountId: first.id,
      expectedOwnerId: userId,
      amount: 21.25,
      category: null,
      categoryConfidence: null,
      date: "2026-07-14",
      direction: "expense" as const,
      merchant: "Grocer",
      notes: null,
      idempotencyKey: crypto.randomUUID(),
    };
    await expect(
      service.createTransaction({ ...transaction, idempotencyKey: undefined }, other),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(service.createTransaction(transaction, other)).rejects.toMatchObject({
      code: "forbidden",
    });
    const post = () => service.createTransaction(transaction, context);
    const [saved, replay] = await Promise.all([post(), post()]);
    expect(replay.id).toBe(saved.id);
    const check = (key: string) =>
      service.recoverFinanceCreation(
        { kind: "transaction", expectedOwnerId: userId, idempotencyKey: key },
        auth,
      );
    expect(await check(transaction.idempotencyKey)).toEqual({ state: "completed", id: saved.id });
    const invalid = {
      ...transaction,
      accountId: crypto.randomUUID(),
      idempotencyKey: crypto.randomUUID(),
    };
    await expect(service.createTransaction(invalid, context)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(await check(invalid.idempotencyKey)).toEqual({ state: "failed" });
    const records = await db
      .select()
      .from(financeMutationRecords)
      .where(eq(financeMutationRecords.userId, userId));
    expect(records.filter((row) => row.status === "completed").map((row) => row.response)).toEqual(
      expect.arrayContaining([{ id: first.id }, { id: saved.id }]),
    );
    expect(
      await db.select().from(financeAccounts).where(eq(financeAccounts.userId, userId)),
    ).toHaveLength(1);
    expect(
      await db.select().from(financeTransactions).where(eq(financeTransactions.userId, userId)),
    ).toHaveLength(1);
    const writes = await db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.userId, userId),
          inArray(auditEvents.action, ["finance.account_created", "finance.transaction_created"]),
        ),
      );
    expect(writes).toHaveLength(2);
    await db.delete(financeTransactions).where(eq(financeTransactions.id, saved.id));
    expect(await check(transaction.idempotencyKey)).toEqual({ state: "removed" });
    await db.delete(financeAccounts).where(eq(financeAccounts.id, first.id));
    expect(await service.recoverFinanceCreation(intent, auth)).toEqual({ state: "removed" });
  });

  async function payrollDeposits(
    userId: string,
    accountId: string,
    merchant: string,
    amount: number,
  ) {
    await database.db.insert(financeTransactions).values(
      ["2026-06-05", "2026-06-19", "2026-07-03", "2026-07-17"].map((transactionDate) => ({
        userId,
        accountId,
        merchant,
        transactionDate,
        amount,
        currencyCode: "USD",
        direction: "income" as const,
      })),
    );
  }

  it("keeps recurring payroll processor references separate on the same account", async () => {
    const { account, userId, service } = await manualFinanceFixture("pay-identifiers");
    await payrollDeposits(userId, account.id, "Acme Payroll #123", 125000);
    await payrollDeposits(userId, account.id, "Acme Payroll *456", 250000);
    for (let i = 0; i < 2; i++) {
      await service.refreshCashflowForUser(userId, { type: "all_outstanding" });
      const streams = await service.listIncomeStreams(userId);
      expect(streams).toHaveLength(2);
      expect(streams.map((row) => row.expectedAmount).sort((a, b) => a - b)).toEqual([1250, 2500]);
    }
  });

  it("reuses an active legacy payroll key without reassigning its receipts to the next processor", async () => {
    const { account, userId, service } = await manualFinanceFixture("active-legacy");
    await payrollDeposits(userId, account.id, "Acme Payroll #123", 125000);
    await service.refreshCashflowForUser(userId, { type: "all_outstanding" });
    const [original] = await service.listIncomeStreams(userId);
    if (!original) throw new Error("Missing inferred payroll");
    await database.db
      .update(financeIncomeStreams)
      .set({ payer: `acme payroll:${account.id}` })
      .where(eq(financeIncomeStreams.id, original.id));
    await payrollDeposits(userId, account.id, "Acme Payroll #456", 250000);
    for (let i = 0; i < 2; i++) {
      await service.refreshCashflowForUser(userId, { type: "all_outstanding" });
      const streams = await service.listIncomeStreams(userId);
      expect(streams).toHaveLength(2);
      expect(streams.find((row) => row.id === original.id)).toMatchObject({
        expectedAmount: 1250,
        displayName: "Acme Payroll #123",
        status: "active",
        revision: original.revision,
      });
      expect(streams.find((row) => row.id !== original.id)).toMatchObject({
        expectedAmount: 2500,
        displayName: "Acme Payroll #456",
      });
    }
  });

  it.each(["raw", "legacy", "manual", "unidentified"] as const)(
    "respects paused %s payroll without treating distinct numbered deposits as the old provider",
    async (mode) => {
      const { account, userId, service } = await manualFinanceFixture("pay-legacy");
      const id = crypto.randomUUID();
      const payer =
        mode === "raw"
          ? ` ACME PAYROLL #123:${account.id.toUpperCase()}  `
          : mode === "manual"
            ? `manual:${id}`
            : `acme payroll:${account.id}`;
      await database.db.insert(financeIncomeStreams).values({
        userId,
        id,
        accountId: account.id,
        displayName: mode === "unidentified" ? "Acme Payroll" : "Acme Payroll #123",
        payer,
        cadence: "biweekly",
        confidence: 10000,
        expectedAmount: 125000,
        amountTolerance: 0,
        source: "user",
        status: "paused",
        sourceCurrencyCode: "USD",
      });
      await payrollDeposits(userId, account.id, "Acme   Payroll #123", 125000);
      if (mode === "unidentified") {
        // One deposit can arrive without the punctuation later used for the same reference.
        // Inspect the full group, even when the first label does not need legacy normalization.
        await database.db.insert(financeTransactions).values({
          userId,
          accountId: account.id,
          transactionDate: "2026-05-22",
          merchant: "Acme Payroll 123",
          amount: 125000,
          currencyCode: "USD",
          direction: "income",
        });
      }
      if (mode !== "unidentified")
        await payrollDeposits(userId, account.id, "Acme Payroll #456", 250000);
      // A legacy key that lost its digits still owns the unsuffixed storage slot.
      if (mode === "legacy") await payrollDeposits(userId, account.id, "Acme Payroll", 125000);
      for (let i = 0; i < 2; i++) {
        await service.refreshCashflowForUser(userId, { type: "all_outstanding" });
        const streams = await service.listIncomeStreams(userId);
        expect(streams.find((row) => row.id === id)).toMatchObject({
          status: "paused",
          revision: 1,
        });
        const others = streams.filter((row) => row.id !== id);
        if (mode === "unidentified") expect(others).toEqual([]);
        else
          expect(others).toMatchObject([
            { displayName: "Acme Payroll #456", expectedAmount: 2500 },
          ]);
      }
    },
  );

  it("keeps the same payroll descriptor on different accounts available as separate review evidence", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Payroll review",
      email: `pay-review-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "pay-review" };
    const service = createFinanceService({ db: database.db, now: () => now });
    const accounts = [];
    for (const [name, amount] of [
      ["Checking", 2500],
      ["Savings", 500],
    ] as const) {
      const account = await service.createAccount(
        {
          currencyCode: "USD",
          balance: 0,
          institution: "Bank",
          kind: "cash",
          name,
          provider: "manual",
        },
        context,
      );
      accounts.push(account.id);
      for (const date of ["2026-06-05", "2026-06-19", "2026-07-03", "2026-07-17"]) {
        await service.createTransaction(
          {
            accountId: account.id,
            amount,
            category: "INCOME",
            categoryConfidence: 1,
            date,
            direction: "income",
            merchant: "Shared Payroll",
            notes: null,
          },
          context,
        );
      }
    }
    const streams = await service.listIncomeStreams(userId);
    expect(streams).toHaveLength(2);
    expect(streams.map((row) => row.accountId).sort()).toEqual(accounts.sort());
    expect(streams.map((row) => row.expectedAmount).sort((a, b) => a - b)).toEqual([500, 2500]);
    expect(streams.every((row) => row.displayName === "Shared Payroll")).toBe(true);
    await expect(service.getForecast(userId)).resolves.toMatchObject({ upcomingIncome: null });

    // Historical sources can store a raw provider label, with or without the account suffix.
    // A refresh must never create a second stream or reactivate a paused provider.
    for (const [index, stream] of streams.entries()) {
      await database.db
        .update(financeIncomeStreams)
        .set({
          payer: index ? `SHARED PAYROLL:${stream.accountId}` : " SHARED   PAYROLL ",
          source: "user",
          status: index ? "paused" : "active",
        })
        .where(eq(financeIncomeStreams.id, stream.id));
    }
    await service.refreshCashflowForUser(userId, { type: "all_outstanding" });
    const refreshed = await service.listIncomeStreams(userId);
    expect(refreshed.map((row) => row.id).sort()).toEqual(streams.map((row) => row.id).sort());
    expect(refreshed.find((row) => row.id === streams[1]?.id)?.status).toBe("paused");
  });

  it.each([0, 1])(
    "checks a same-merchant rule against pre-write history at batch index %i",
    async (ruleIndex) => {
      const userId = crypto.randomUUID();
      await database.db.insert(users).values({
        id: userId,
        displayName: "Rule scope",
        email: `rule-${userId}@example.com`,
        passwordHash: "hash",
        planningTimezone: "UTC",
      });
      const service = createFinanceService({ db: database.db, now: () => now });
      const context = { principal: financePrincipal(userId), requestId: "rule-scope" };
      const [account] = await database.db
        .insert(financeAccounts)
        .values({ institution: "Bank", name: "Checking", provider: "manual", userId })
        .returning();
      const [category] = await database.db
        .insert(financeCategories)
        .values({ group: "Fixtures", name: "Groceries", slug: "groceries", userId })
        .returning();
      if (!account || !category) throw new Error("Missing categorization fixture");
      const merchant = "Weekly groceries";
      const rows = await database.db
        .insert(financeTransactions)
        .values(
          [101, 202].map((amount) => ({
            userId,
            accountId: account.id,
            merchant,
            amount,
            direction: "expense" as const,
            transactionDate: "2026-07-05",
          })),
        )
        .returning();
      const rule = { operation: "create" as const, merchant, category: category.name };
      const preview = await service.previewFinanceRule(userId, rule);
      const apply = (revision: string) =>
        database.db.transaction((tx) =>
          service.applyCategorizations(
            {
              decisions: rows.map((row, index) => ({
                transactionId: row.id,
                expectedTransactionUpdatedAt: row.updatedAt.toISOString(),
                confidence: 1,
                categoryId: category.id,
                learnMerchant: index === ruleIndex ? ("always" as const) : ("never" as const),
                rulePreviewRevision: revision,
                rationale: "Classify and learn once",
              })),
            },
            context,
            tx,
          ),
        );
      await expect(apply("0".repeat(64))).rejects.toMatchObject({ code: "conflict" });
      expect((await service.previewFinanceRule(userId, rule)).revision).toEqual(preview.revision);
      const result = await apply(preview.revision);
      expect(result.map((row) => row.applied)).toEqual([true, true]);
      expect((await service.previewFinanceRule(userId, rule)).prior?.category).toBe(category.name);
    },
  );

  it("keeps payroll edit tokens distinct for two saves during one clock tick", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Salary revision",
      email: `salary-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "salary-revision" };
    const input = {
      effectiveDate: "2026-01-01",
      employer: "Employer",
      employmentType: "full_time" as const,
      expectedNetPay: null,
      grossAnnualIncome: 130000,
      nextPayday: null,
      payAccountId: null,
      payFrequency: null,
      role: null,
    };
    const initial = await service.updateProfile({ ...input, expectedUpdatedAt: null }, context);
    const revised = await service.updateProfile(
      { ...input, expectedUpdatedAt: initial.updatedAt, grossAnnualIncome: 145000 },
      context,
    );
    expect(revised.updatedAt > initial.updatedAt).toBe(true);
    await expect(
      service.updateProfile({ ...input, expectedUpdatedAt: initial.updatedAt }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await service.getProfile(userId)).toMatchObject({
      grossAnnualIncome: 145000,
      expectedNetPay: null,
    });
  });

  it("checks a future salary against the displayed effective date and preserves omitted profile facts", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Effective salary",
      email: `salary-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(userId), requestId: "future-salary" };
    const input = {
      effectiveDate: "2026-07-01",
      employer: "Employer",
      employmentType: "full_time" as const,
      expectedNetPay: null,
      grossAnnualIncome: 130000,
      nextPayday: null,
      payAccountId: null,
      payFrequency: null,
      role: null,
    };
    const current = await service.updateProfile({ ...input, expectedUpdatedAt: null }, context);
    const next = {
      ...input,
      effectiveDate: "2026-08-01",
      grossAnnualIncome: 145000,
      expectedUpdatedAt: current.updatedAt,
    };
    const future = await service.updateProfile(
      { ...next, housingStatus: "renting", monthlyHousingCost: 1600 },
      context,
    );
    await expect(
      service.updateProfile({ ...next, grossAnnualIncome: 155000 }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    const saved = await service.updateProfile(
      { ...next, expectedUpdatedAt: future.updatedAt, grossAnnualIncome: 150000 },
      context,
    );
    expect(saved).toMatchObject({
      grossAnnualIncome: 150000,
      housingStatus: "renting",
      monthlyHousingCost: 1600,
    });
    expect(await service.getProfile(userId)).toEqual(current);
    expect(await service.getProfile(userId, "2026-08-10")).toEqual(saved);
  });

  it("builds an individual cash-flow profile, conservative paycheck stream, and high-confidence subscription", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Cash flow",
      email: `cash-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "cashflow" };
    const canonicalContext = await loadFinanceAuthorization({
      db: database.db,
      principal: context.principal,
      requestId: context.requestId,
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      {
        currencyCode: "USD",
        balance: 5_000,
        institution: "Bank",
        kind: "cash",
        name: "Checking",
        provider: "manual",
      },
      context,
    );
    await service.updateProfile(
      {
        effectiveDate: "2026-07-01",
        employer: "Acme",
        employmentType: "full_time",
        expectedNetPay: 2_500,
        grossAnnualIncome: 130_000,
        nextPayday: "2026-07-31",
        payAccountId: account.id,
        payFrequency: "biweekly",
        role: "Engineer",
      },
      context,
    );
    for (const date of ["2026-06-05", "2026-06-19", "2026-07-03", "2026-07-17"]) {
      await service.createTransaction(
        {
          accountId: account.id,
          amount: 2_500,
          category: "INCOME",
          categoryConfidence: 1,
          date,
          direction: "income",
          merchant: "Acme Payroll",
          notes: null,
        },
        context,
      );
    }
    for (const date of ["2026-04-15", "2026-05-15", "2026-06-15", "2026-07-15"]) {
      await service.createTransaction(
        {
          accountId: account.id,
          amount: 15.49,
          category: "Subscriptions",
          categoryConfidence: 1,
          date,
          direction: "expense",
          merchant: "Netflix",
          notes: null,
        },
        context,
      );
    }
    await service.updateProfile(
      {
        effectiveDate: "2026-08-01",
        employer: "Future employer",
        employmentType: "full_time",
        expectedNetPay: 3_000,
        grossAnnualIncome: 156_000,
        nextPayday: "2026-08-14",
        payAccountId: account.id,
        payFrequency: "biweekly",
        role: "Staff Engineer",
      },
      context,
    );
    await expect(service.getProfile(userId)).resolves.toMatchObject({
      employer: "Acme",
      expectedNetPay: 2_500,
      grossAnnualIncome: 130_000,
      payFrequency: "biweekly",
    });
    await expect(service.listIncomeStreams(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayName: "Acme Payroll",
          expectedAmount: 2_500,
          status: "active",
        }),
      ]),
    );
    await expect(service.listRecurringObligations(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ displayName: "Netflix", kind: "subscription", status: "active" }),
      ]),
    );
    await expect(service.getForecast(userId)).resolves.toMatchObject({ upcomingIncome: null });
    const paycheck = (await service.listIncomeStreams(userId)).find(
      (row) => row.displayName === "Acme Payroll",
    );
    if (!paycheck?.revision) throw new Error("Missing detected paycheck.");
    await service.updateIncomeStream(
      paycheck.id,
      { expectedRevision: paycheck.revision, status: "active" },
      context,
    );
    await expect(service.getForecast(userId)).resolves.toMatchObject({
      upcomingIncome: 2_500,
      upcomingObligations: 0,
    });
    await expect(service.getWealthSummary(userId)).resolves.toMatchObject({
      annualIncome: 130_000,
      incomeBasis: "stated",
      observedAnnualIncome: 10_000,
      statedAnnualIncome: 130_000,
    });
    await expect(service.exportData(userId)).resolves.toMatchObject({
      profile: expect.objectContaining({ employer: "Acme" }),
      incomeStreams: expect.arrayContaining([
        expect.objectContaining({ displayName: "Acme Payroll" }),
      ]),
      recurringObligations: expect.arrayContaining([
        expect.objectContaining({ displayName: "Netflix" }),
      ]),
    });
    await database.db.delete(financeIncomeStreams).where(eq(financeIncomeStreams.userId, userId));
    await database.db
      .delete(financeRecurringObligations)
      .where(eq(financeRecurringObligations.userId, userId));
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    let healthNow = now;
    const healthService = createFinanceService({ db: database.db, now: () => healthNow });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:health",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${runId}:health`,
    };
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    const firstHealthRows = await database.pool.query(
      `SELECT id, updated_at FROM finance_income_streams WHERE user_id = $1
       UNION ALL
       SELECT id, updated_at FROM finance_recurring_obligations WHERE user_id = $1
       ORDER BY id`,
      [userId],
    );
    const firstHealthAudits = await database.db
      .select({ action: auditEvents.action, after: auditEvents.after })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, maintenanceContext.requestId));
    expect(firstHealthAudits.map((item) => item.action).sort()).toEqual([
      "finance.income_stream_refreshed",
      "finance.recurring_refreshed",
    ]);
    for (const audit of firstHealthAudits) {
      expect(audit.after).toMatchObject({
        maintenance: maintenanceContext.maintenance,
        source: { revision: expect.any(String), sourceType: "finance_transaction" },
      });
    }
    healthNow = new Date("2026-07-19T12:01:00.000Z");
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    await expect(
      database.pool.query(
        `SELECT id, updated_at FROM finance_income_streams WHERE user_id = $1
         UNION ALL
         SELECT id, updated_at FROM finance_recurring_obligations WHERE user_id = $1
         ORDER BY id`,
        [userId],
      ),
    ).resolves.toMatchObject({ rows: firstHealthRows.rows });
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toHaveLength(2);
    healthNow = new Date("2026-09-01T12:00:00.000Z");
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    const healthActionsAfterAlerts = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, maintenanceContext.requestId));
    expect(healthActionsAfterAlerts.map((item) => item.action).sort()).toEqual([
      "finance.alert_queued",
      "finance.alert_queued",
      "finance.income_stream_refreshed",
      "finance.recurring_refreshed",
    ]);
    healthNow = new Date("2026-09-01T12:01:00.000Z");
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toHaveLength(4);
    await database.db.insert(financeTransactions).values([
      ...["2026-07-31", "2026-08-14", "2026-08-28"].map((transactionDate) => ({
        accountId: account.id,
        currencyCode: "USD",
        amount: 250_000,
        category: "INCOME",
        direction: "income" as const,
        merchant: "Acme Payroll",
        needsReview: false,
        pending: false,
        reconciliationStatus: "not_applicable" as const,
        transactionDate,
        userId,
      })),
      {
        accountId: account.id,
        amount: 1_549,
        category: "Subscriptions",
        direction: "expense",
        merchant: "Netflix",
        needsReview: false,
        pending: false,
        reconciliationStatus: "not_applicable",
        transactionDate: "2026-08-15",
        userId,
      },
    ]);
    healthNow = new Date("2026-09-02T12:00:00.000Z");
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    const healthActionsAfterRecovery = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, maintenanceContext.requestId));
    expect(healthActionsAfterRecovery.map((item) => item.action).sort()).toEqual([
      "finance.alert_queued",
      "finance.alert_queued",
      "finance.alert_resolved",
      "finance.alert_resolved",
      "finance.income_stream_refreshed",
      "finance.income_stream_refreshed",
      "finance.recurring_refreshed",
      "finance.recurring_refreshed",
    ]);
    healthNow = new Date("2026-09-02T12:01:00.000Z");
    await healthService.refreshCashflowForUser(
      userId,
      { type: "all_outstanding" },
      maintenanceContext,
      async () => {},
    );
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toHaveLength(8);
    const [incomeStream] = await service.listIncomeStreams(userId);
    const [recurring] = await service.listRecurringObligations(userId);
    if (!incomeStream || !recurring) throw new Error("Cash-flow patterns were not inferred.");
    async function displayedRevision(kind: "income" | "obligations", id: string) {
      const { data } = await service.listFinanceRecurringItems(userId);
      const current = data[kind].find((item) => item.id === id);
      if (!current?.revision) throw new Error("Expected the displayed source revision.");
      return current.revision;
    }
    await expect(
      service.updateIncomeStream(
        incomeStream.id,
        { expectedRevision: await displayedRevision("income", incomeStream.id), status: "paused" },
        context,
      ),
    ).resolves.toMatchObject({ source: "user", status: "paused" });
    await expect(
      service.updateIncomeStream(
        incomeStream.id,
        { expectedRevision: await displayedRevision("income", incomeStream.id), status: "active" },
        context,
      ),
    ).resolves.toMatchObject({ status: "active" });
    await expect(
      service.updateRecurringObligation(
        recurring.id,
        {
          expectedRevision: await displayedRevision("obligations", recurring.id),
          status: "paused",
        },
        context,
      ),
    ).resolves.toMatchObject({ source: "user", status: "paused" });
    await expect(
      service.updateRecurringObligation(
        recurring.id,
        {
          expectedRevision: await displayedRevision("obligations", recurring.id),
          status: "active",
        },
        context,
      ),
    ).resolves.toMatchObject({ status: "active" });
    await expect(service.listFinanceRecurringItems(userId)).resolves.toMatchObject({
      data: {
        income: [expect.objectContaining({ id: incomeStream.id })],
        obligations: [expect.objectContaining({ id: recurring.id })],
      },
    });
    await expect(
      service.manageFinanceRecurringItem(
        {
          idempotencyKey: "cashflow-income-pause",
          itemId: incomeStream.id,
          expectedRevision: await displayedRevision("income", incomeStream.id),
          itemType: "income",
          operation: "pause",
        },
        canonicalContext,
      ),
    ).resolves.toMatchObject({ data: { status: "paused" } });
    await expect(
      service.manageFinanceRecurringItem(
        {
          idempotencyKey: "cashflow-income-resume",
          itemId: incomeStream.id,
          expectedRevision: await displayedRevision("income", incomeStream.id),
          itemType: "income",
          operation: "resume",
        },
        canonicalContext,
      ),
    ).resolves.toMatchObject({ data: { status: "active" } });
    await expect(
      service.manageFinanceRecurringItem(
        {
          idempotencyKey: "cashflow-income-cancel",
          itemId: incomeStream.id,
          expectedRevision: await displayedRevision("income", incomeStream.id),
          itemType: "income",
          operation: "cancel",
        },
        canonicalContext,
      ),
    ).rejects.toThrow("only obligations can be cancelled");
    for (const operation of ["pause", "resume", "cancel"] as const) {
      await expect(
        service.manageFinanceRecurringItem(
          {
            idempotencyKey: `cashflow-obligation-${operation}`,
            itemId: recurring.id,
            expectedRevision: await displayedRevision("obligations", recurring.id),
            itemType: "obligation",
            operation,
          },
          canonicalContext,
        ),
      ).resolves.toMatchObject({ data: { id: recurring.id } });
    }
    await expect(service.refreshCashflowInsights(userId)).resolves.toEqual({ refreshed: true });
    await database.db.insert(financeAlerts).values({
      body: "A paycheck was different from its expected amount.",
      evidence: {},
      severity: "warning",
      title: "Expected income changed",
      type: "income_changed",
      userId,
    });
    const [alert] = await service.listAlerts(userId);
    if (!alert) throw new Error("Fixture alert was not created.");
    await expect(
      service.resolveAlert(
        alert.id,
        { action: "resolve", rationale: "Pay change confirmed." },
        context,
      ),
    ).resolves.toMatchObject({ status: "resolved" });
    await expect(service.backfillCashflowInsights()).resolves.toMatchObject({
      processed: expect.any(Number),
    });
  });

  it("audits manual cashflow alert creation and resolution from stable configured-record evidence", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Configured cashflow evidence",
      email: `configured-cashflow-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 0, institution: "Manual", kind: "cash", name: "Checking", provider: "manual" },
      { principal: financePrincipal(userId), requestId: "configured-cashflow-account" },
    );
    const [stream] = await database.db
      .insert(financeIncomeStreams)
      .values({
        accountId: account.id,
        amountTolerance: 10_000,
        cadence: "monthly",
        confidence: 10_000,
        displayName: "Configured paycheck",
        expectedAmount: 250_000,
        nextExpectedDate: "2026-07-01",
        payer: "Configured employer",
        source: "user",
        status: "active",
        userId,
      })
      .returning();
    const [obligation] = await database.db
      .insert(financeRecurringObligations)
      .values({
        accountId: account.id,
        amountTolerance: 500,
        cadence: "monthly",
        confidence: 10_000,
        displayName: "Configured bill",
        expectedAmount: 12_000,
        kind: "bill",
        merchant: "Configured utility",
        nextExpectedDate: "2026-07-01",
        source: "user",
        status: "active",
        userId,
      })
      .returning();
    if (!stream || !obligation) throw new Error("Configured cashflow fixtures were not created.");
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:health",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${runId}:health`,
    };

    await service.refreshCashflowForUser(userId, { type: "all_outstanding" }, maintenanceContext);
    await expect(
      database.db
        .select({ action: auditEvents.action, after: auditEvents.after })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "finance.alert_queued",
          after: expect.objectContaining({
            source: expect.objectContaining({
              provider: "local",
              remoteId: stream.id,
              sourceType: "finance_income_stream",
            }),
          }),
        }),
        expect.objectContaining({
          action: "finance.alert_queued",
          after: expect.objectContaining({
            source: expect.objectContaining({
              provider: "local",
              remoteId: obligation.id,
              sourceType: "finance_recurring_obligation",
            }),
          }),
        }),
      ]),
    );
    await service.refreshCashflowForUser(userId, { type: "all_outstanding" }, maintenanceContext);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toHaveLength(2);

    await database.db
      .update(financeIncomeStreams)
      .set({ nextExpectedDate: "2026-08-01", updatedAt: new Date(now.getTime() + 1_000) })
      .where(eq(financeIncomeStreams.id, stream.id));
    await database.db
      .update(financeRecurringObligations)
      .set({ nextExpectedDate: "2026-08-01", updatedAt: new Date(now.getTime() + 1_000) })
      .where(eq(financeRecurringObligations.id, obligation.id));
    await service.refreshCashflowForUser(userId, { type: "all_outstanding" }, maintenanceContext);
    const resolvedAudits = await database.db
      .select({ action: auditEvents.action, after: auditEvents.after })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, maintenanceContext.requestId));
    // The audit query has no ORDER BY, so compare the two resolutions as a set.
    const resolvedOnly = resolvedAudits.filter((item) => item.action === "finance.alert_resolved");
    expect(resolvedOnly).toHaveLength(2);
    expect(resolvedOnly).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          after: expect.objectContaining({
            source: expect.objectContaining({ sourceType: "finance_income_stream" }),
          }),
        }),
        expect.objectContaining({
          after: expect.objectContaining({
            source: expect.objectContaining({ sourceType: "finance_recurring_obligation" }),
          }),
        }),
      ]),
    );
    await service.refreshCashflowForUser(userId, { type: "all_outstanding" }, maintenanceContext);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, maintenanceContext.requestId)),
    ).resolves.toHaveLength(4);
  });

  it("calculates budget pace across complete display periods with neutral blank cells", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Budget pace",
      email: `pace-${userId}@example.com`,
      passwordHash: "hash",
      planningTimezone: "UTC",
    });
    const context = { principal: financePrincipal(userId), requestId: "budget-pace" };
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      {
        balance: 5_000,
        currencyCode: "USD",
        institution: "Bank",
        kind: "cash",
        name: "Checking",
        provider: "manual",
      },
      context,
    );
    await reviewedCreateBudget(
      service,
      { category: "Dining", limit: 310, month: "2026-07" },
      context,
    );
    for (const [date, amount] of [
      ["2026-07-01", 100],
      ["2026-07-19", 150],
    ] as const) {
      await service.createTransaction(
        {
          accountId: account.id,
          amount,
          category: "Dining",
          categoryConfidence: 1,
          date,
          direction: "expense",
          merchant: `Dining ${date}`,
          notes: null,
        },
        context,
      );
    }
    // No limit covers rent, so it cannot put the limits over pace.
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 2_850,
        category: "Housing",
        categoryConfidence: 1,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Home rental",
        notes: null,
      },
      context,
    );
    const [weekPace, monthPace, yearPace] = await Promise.all([
      service.getBudgetPace(userId, "week"),
      service.getBudgetPace(userId, "month"),
      service.getBudgetPace(userId, "year"),
    ]);

    expect(weekPace).toMatchObject({
      asOf: "2026-07-19",
      cells: expect.arrayContaining([
        expect.objectContaining({
          date: "2026-07-19",
          planned: 190,
          spent: 250,
          status: "behind",
        }),
        expect.objectContaining({
          date: "2026-07-20",
          planned: 0,
          spent: 0,
          status: "blank",
        }),
      ]),
      period: "week",
    });
    expect(weekPace.cells).toHaveLength(7);
    expect(monthPace).toMatchObject({
      asOf: "2026-07-19",
      cells: expect.arrayContaining([
        expect.objectContaining({
          date: "2026-07-18",
          status: "blank",
        }),
        expect.objectContaining({
          date: "2026-07-20",
          planned: 0,
          spent: 0,
          status: "blank",
        }),
      ]),
      period: "month",
    });
    expect(monthPace.cells).toHaveLength(31);
    expect(yearPace).toMatchObject({
      period: "year",
    });
    expect(yearPace.cells).toHaveLength(365);
  });

  it("creates Plaid Link sessions, exchanges tokens, and synchronizes incremental changes", async () => {
    const [plaidOnlyUser] = await database.db
      .insert(users)
      .values({
        displayName: "Plaid Only",
        email: "plaid-only@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!plaidOnlyUser) throw new Error("Plaid-only fixture user was not created.");
    const fetch = plaidFetch();
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: directPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        fetch,
        secret: "secret",
      }),
    });
    const context = {
      principal: financePrincipal(plaidOnlyUser.id),
      requestId: "plaid-finance",
    };
    expect(service.plaidAvailable()).toBe(true);
    await expect(service.createPlaidLinkToken(context.principal)).resolves.toEqual({
      linkToken: "link-token",
      intentId: expect.any(String),
    });
    const financeContext = await loadFinanceAuthorization({
      db: database.db,
      principal: context.principal,
      requestId: "plaid-connection",
    });
    const connectionResult = await service.startFinanceAccountConnection(
      { idempotencyKey: "plaid-connection", provider: "plaid" },
      financeContext,
    );
    expect(connectionResult).toMatchObject({
      data: {
        connectionId: expect.any(String),
        externalHandoff: {
          artifact: "https://secure.plaid.com/hl/fixture",
          expiresAt: "2026-07-19T12:30:00.000Z",
        },
        status: "pending",
      },
      outcome: "external_action_required",
    });
    const [persistedConnection] = await database.db
      .select()
      .from(financeAccountConnections)
      .where(eq(financeAccountConnections.id, connectionResult.data.connectionId));
    expect(persistedConnection).toMatchObject({
      externalHandoffUrl: "https://secure.plaid.com/hl/fixture",
      status: "pending",
    });
    const accounts = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "public-token"),
        institution: "Plaid Bank",
        publicToken: "public-token",
      },
      context,
    );
    expect(accounts).toHaveLength(2);
    expect(accounts.every((account) => account.currencyCode === "USD")).toBe(true);
    await expect(service.listCategories(plaidOnlyUser.id)).resolves.not.toHaveLength(0);
    const plaidAccount = accounts[0];
    const debtAccount = accounts[1];
    if (!plaidAccount) throw new Error("Plaid checking account was not saved.");
    if (!debtAccount) throw new Error("Plaid debt account was not saved.");
    await database.db
      .update(financeAccounts)
      .set({ kind: "debt" })
      .where(eq(financeAccounts.id, debtAccount.id));
    await expect(service.syncPlaidAccount(plaidAccount.id, context)).resolves.toEqual({
      changed: 4,
    });
    await expect(service.syncDuePlaidAccounts()).resolves.toEqual({
      attempted: 0,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 0,
    });
    const [transaction] = await database.db
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.providerTransactionId, "pending-txn-1"),
          eq(financeTransactions.userId, plaidOnlyUser.id),
        ),
      );
    expect(transaction).toMatchObject({
      amount: 2200,
      categoryConfidence: 9850,
      currencyCode: "USD",
      direction: "expense",
      needsReview: false,
      pending: true,
      pendingTransactionId: null,
      providerCategory: "FOOD_AND_DRINK",
      providerCategoryConfidence: "VERY_HIGH",
    });
    if (!transaction) throw new Error("The pending Plaid transaction was not found.");
    const categories = await service.listCategories(plaidOnlyUser.id);
    const shopping = categories.find((category) => category.name === "Shopping");
    if (!shopping) throw new Error("The Shopping category was not seeded.");
    await service.updateTransaction(
      transaction.id,
      { category: "Shopping", learnMerchant: false },
      context,
    );
    const [pendingDecision] = await database.db
      .select({
        category: financeTransactions.category,
        categoryDecidedAt: financeTransactions.categoryDecidedAt,
        categoryRationale: financeTransactions.categoryRationale,
        categorySource: financeTransactions.categorySource,
      })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transaction.id));
    await expect(service.syncPlaidAccount(plaidAccount.id, context)).resolves.toEqual({
      changed: 4,
    });
    const postedTransaction = (
      await service.listTransactions(plaidOnlyUser.id, {
        limit: 20,
        review: "all",
        sortBy: "date",
        sortDirection: "desc",
      })
    ).items.find((item) => item.id === transaction?.id);
    if (!postedTransaction) throw new Error("The posted Plaid transaction was not found.");
    expect(postedTransaction).toMatchObject({
      category: "Shopping",
      categorySource: "user",
      pending: false,
    });
    await expect(
      database.db
        .select({
          category: financeTransactions.category,
          categoryDecidedAt: financeTransactions.categoryDecidedAt,
          categoryRationale: financeTransactions.categoryRationale,
          categorySource: financeTransactions.categorySource,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, postedTransaction.id)),
    ).resolves.toEqual([pendingDecision]);
    const transferReviews = (await service.listReviewQueue(plaidOnlyUser.id)).filter(
      (review) => review.reason === "possible_transfer",
    );
    expect(transferReviews).toHaveLength(3);
    expect(transferReviews.map((review) => review.transaction)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          direction: "income",
          providerDirection: "income",
          reconciliationStatus: "candidate",
        }),
        expect.objectContaining({
          direction: "expense",
          providerDirection: "expense",
          reconciliationStatus: "candidate",
        }),
      ]),
    );
    expect(transferReviews.every((review) => review.transaction.direction !== "transfer")).toBe(
      true,
    );
    expect(
      transferReviews.find((review) =>
        review.transaction.rawMerchant?.toLowerCase().includes("sofi vault"),
      )?.transaction,
    ).toMatchObject({
      currencyCode: "USD",
      direction: "expense",
      providerDirection: "expense",
      reconciliationStatus: "candidate",
    });
    for (const review of transferReviews) {
      await service.resolveReview(
        review.id,
        {
          action: "recategorize",
          categoryId: shopping.id,
          expectedTransactionUpdatedAt: review.transaction.updatedAt,
          learnMerchant: "never",
          rationale: "The signed provider direction must survive transfer recategorization.",
        },
        context,
      );
    }
    // Simulate the first sync after the online provider-direction migration:
    // legacy rows have no stored provider baseline, so their explicit
    // non-transfer direction is the safe comparison baseline.
    await database.db
      .update(financeTransactions)
      .set({ providerDirection: null })
      .where(eq(financeTransactions.id, postedTransaction.id));
    await expect(service.syncPlaidAccount(plaidAccount.id, context)).resolves.toEqual({
      changed: 4,
    });
    const protectedRows = await database.db
      .select()
      .from(financeTransactions)
      .where(
        and(
          eq(financeTransactions.userId, plaidOnlyUser.id),
          inArray(financeTransactions.providerTransactionId, [
            "txn-1",
            "txn-late-counterpart",
            "txn-late-transfer",
            "txn-transfer-in",
            "txn-transfer-out",
          ]),
        ),
      );
    expect(protectedRows.find((row) => row.providerTransactionId === "txn-1")).toMatchObject({
      amount: 3000,
      category: "Shopping",
      categorySource: "user",
      direction: "income",
      needsReview: true,
      pending: false,
      providerDirection: "income",
      transactionDate: "2026-07-21",
    });
    expect(
      protectedRows.find((row) => row.providerTransactionId === "txn-transfer-in"),
    ).toMatchObject({
      category: "Shopping",
      categorySource: "user",
      direction: "income",
      needsReview: false,
      providerDirection: "income",
      reconciliationStatus: "not_applicable",
      transferGroupId: null,
    });
    expect(
      protectedRows.find((row) => row.providerTransactionId === "txn-transfer-out"),
    ).toMatchObject({
      category: "Shopping",
      categorySource: "user",
      direction: "expense",
      needsReview: false,
      providerDirection: "expense",
      reconciliationStatus: "not_applicable",
      transferGroupId: null,
    });
    expect(
      protectedRows.find((row) => row.providerTransactionId === "txn-late-transfer"),
    ).toMatchObject({
      category: "Shopping",
      categorySource: "user",
      direction: "expense",
      needsReview: false,
      reconciliationStatus: "not_applicable",
      transferGroupId: null,
    });
    expect(
      protectedRows.find((row) => row.providerTransactionId === "txn-late-counterpart"),
    ).toMatchObject({
      direction: "income",
      reconciliationStatus: "candidate",
      transferGroupId: null,
    });
    expect(await service.listReviewQueue(plaidOnlyUser.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reason: "refund_or_reversal",
          transaction: expect.objectContaining({ id: postedTransaction.id }),
        }),
      ]),
    );
    expect(
      (await service.listReviewQueue(plaidOnlyUser.id)).some(
        (review) =>
          review.transaction.id ===
            protectedRows.find((row) => row.providerTransactionId === "txn-transfer-in")?.id ||
          review.transaction.id ===
            protectedRows.find((row) => row.providerTransactionId === "txn-transfer-out")?.id,
      ),
    ).toBe(false);
    const postedDecision = await database.db
      .select()
      .from(financeClassificationDecisions)
      .where(eq(financeClassificationDecisions.transactionId, postedTransaction.id));
    // A pending decision remains protected when the provider posts it, but it
    // does not become durable learning evidence without a posted user action.
    expect(postedDecision).toHaveLength(0);
    const maintenanceRunId = crypto.randomUUID();
    const maintenanceClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: maintenanceRunId,
      leaseClaimId: maintenanceClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: plaidOnlyUser.id,
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:concurrent-sync-reconcile",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId: maintenanceRunId,
      },
      maintenanceClaim: { claimId: maintenanceClaimId, runId: maintenanceRunId },
      principal: financeAgentPrincipal(plaidOnlyUser.id),
      requestId: `maintenance:${maintenanceRunId}:reconcile`,
    };
    const blocker = await database.pool.connect();
    let concurrentSync: ReturnType<typeof service.syncPlaidAccount> | undefined;
    let concurrentReconciliation: ReturnType<typeof service.reconcileTransfersForUser> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM finance_transactions WHERE id = $1 FOR UPDATE", [
        postedTransaction.id,
      ]);
      concurrentSync = service.syncPlaidAccount(
        plaidAccount.id,
        maintenanceContext,
        async () => {},
      );
      await waitForLockWaiters(database.pool, 1);
      concurrentReconciliation = service.reconcileTransfersForUser(
        plaidOnlyUser.id,
        { type: "all_outstanding" },
        maintenanceContext,
        async () => {},
      );
      await waitForLockWaiters(database.pool, 2);
      await blocker.query("COMMIT");
      const [syncResult, reconciliationResult] = await Promise.all([
        concurrentSync,
        concurrentReconciliation,
      ]);
      expect(syncResult).toEqual({ changed: 4 });
      expect(reconciliationResult).toEqual({
        paired: expect.any(Number),
        transfers: expect.any(Number),
      });
      await expect(
        database.db
          .select({ claimId: workspaceMaintenanceRuns.leaseClaimId })
          .from(workspaceMaintenanceRuns)
          .where(eq(workspaceMaintenanceRuns.id, maintenanceRunId)),
      ).resolves.toEqual([{ claimId: maintenanceClaimId }]);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      const pendingOperations: Promise<unknown>[] = [];
      if (concurrentSync) pendingOperations.push(concurrentSync);
      if (concurrentReconciliation) pendingOperations.push(concurrentReconciliation);
      await Promise.allSettled(pendingOperations);
    }
    const amountPage = await service.listTransactions(plaidOnlyUser.id, {
      limit: 1,
      review: "all",
      sortBy: "amount",
      sortDirection: "desc",
    });
    expect(amountPage.items).toHaveLength(1);
    expect(amountPage.nextCursor).toEqual(expect.any(String));
    const nextAmountPage = await service.listTransactions(plaidOnlyUser.id, {
      cursor: amountPage.nextCursor as string,
      limit: 1,
      review: "all",
      sortBy: "amount",
      sortDirection: "desc",
    });
    expect(nextAmountPage.items[0]?.id).not.toBe(amountPage.items[0]?.id);
    await expect(
      service.listTransactions(plaidOnlyUser.id, {
        cursor: amountPage.nextCursor as string,
        limit: 1,
        review: "all",
        sortBy: "date",
        sortDirection: "desc",
      }),
    ).rejects.toThrow("does not match this sort");
    for (const sortBy of ["date", "merchant"] as const) {
      for (const sortDirection of ["asc", "desc"] as const) {
        const page = await service.listTransactions(plaidOnlyUser.id, {
          accountId: plaidAccount.id,
          from: "2026-01-01",
          limit: 1,
          pending: false,
          review: "resolved",
          sortBy,
          sortDirection,
          to: "2026-12-31",
        });
        expect(page.items).toHaveLength(1);
        if (page.nextCursor) {
          await expect(
            service.listTransactions(plaidOnlyUser.id, {
              accountId: plaidAccount.id,
              cursor: page.nextCursor,
              from: "2026-01-01",
              limit: 1,
              pending: false,
              review: "resolved",
              sortBy,
              sortDirection,
              to: "2026-12-31",
            }),
          ).resolves.toEqual(expect.objectContaining({ items: expect.any(Array) }));
        }
      }
    }
    await expect(
      service.listTransactions(plaidOnlyUser.id, {
        limit: 200,
        pending: true,
        review: "needs_review",
      }),
    ).resolves.toEqual(expect.objectContaining({ items: expect.any(Array) }));
    const manual = await service.createAccount(
      { balance: null, institution: "Cash", name: "Emergency", provider: "manual" },
      context,
    );
    await expect(service.syncPlaidAccount(manual.id, context)).rejects.toThrow(
      "not a connected Plaid account",
    );
    const exchangeBlocker = await database.pool.connect();
    let reconnectSync: ReturnType<typeof service.syncPlaidAccount> | undefined;
    let reconnectExchange: ReturnType<typeof service.exchangePlaidToken> | undefined;
    try {
      await exchangeBlocker.query("BEGIN");
      await exchangeBlocker.query("SELECT id FROM finance_accounts WHERE id = $1 FOR UPDATE", [
        plaidAccount.id,
      ]);
      reconnectExchange = service.exchangePlaidToken(
        {
          intentId: await directIntent(context.principal, "public-token-relink"),
          institution: null,
          publicToken: "public-token-relink",
        },
        context,
      );
      await waitForLockWaiters(database.pool, 1);
      reconnectSync = service.syncPlaidAccount(plaidAccount.id, context);
      void reconnectSync.catch(() => undefined);
      await waitForLockWaiters(database.pool, 2);
      await exchangeBlocker.query("COMMIT");
      await expect(reconnectExchange).resolves.toHaveLength(2);
      await expect(reconnectSync).rejects.toMatchObject({ code: "conflict" });
      const reconnectedAccounts = await database.db
        .select({
          providerItemId: financeAccounts.providerItemId,
          syncCursor: financeAccounts.syncCursor,
        })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [plaidAccount.id, debtAccount.id]));
      expect(reconnectedAccounts).toHaveLength(2);
      expect(reconnectedAccounts.every((account) => account.syncCursor === null)).toBe(true);
      expect(new Set(reconnectedAccounts.map((account) => account.providerItemId)).size).toBe(1);
    } finally {
      await exchangeBlocker.query("ROLLBACK");
      exchangeBlocker.release();
      const pendingOperations: Promise<unknown>[] = [];
      if (reconnectSync) pendingOperations.push(reconnectSync);
      if (reconnectExchange) pendingOperations.push(reconnectExchange);
      await Promise.allSettled(pendingOperations);
    }
  });

  it("keeps provider amount drift from leaving active allocations out of balance", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Provider amount drift",
        email: `provider-amount-drift-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Provider amount-drift owner was not created.");
    let syncCall = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL) => {
      const requestUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const path = new URL(requestUrl).pathname;
      if (path === "/item/public_token/exchange")
        return Response.json({ access_token: "amount-drift-token", item_id: "amount-drift-item" });
      if (path === "/accounts/get") {
        return Response.json({
          accounts: [
            {
              account_id: "amount-drift-account",
              balances: { current: 100, iso_currency_code: "USD" },
              name: "Amount drift checking",
              official_name: null,
              subtype: "checking",
              type: "depository",
            },
          ],
        });
      }
      if (path === "/transactions/sync") {
        syncCall += 1;
        return Response.json(
          syncCall === 1
            ? {
                added: [
                  {
                    account_id: "amount-drift-account",
                    amount: 10,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Single amount drift",
                    personal_finance_category: null,
                    transaction_id: "single-amount-drift",
                  },
                  {
                    account_id: "amount-drift-account",
                    amount: 30,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Mixed amount drift",
                    personal_finance_category: null,
                    transaction_id: "mixed-amount-drift",
                  },
                  {
                    account_id: "amount-drift-account",
                    amount: 7,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Pending to posted",
                    pending: true,
                    personal_finance_category: null,
                    transaction_id: "pending-amount-drift",
                  },
                ],
                has_more: false,
                modified: [],
                next_cursor: "amount-drift-1",
                removed: [],
              }
            : {
                added: [
                  {
                    account_id: "amount-drift-account",
                    amount: 7,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Pending to posted",
                    pending: false,
                    pending_transaction_id: "pending-amount-drift",
                    personal_finance_category: null,
                    transaction_id: "posted-amount-drift",
                  },
                ],
                has_more: false,
                modified: [
                  {
                    account_id: "amount-drift-account",
                    amount: 12,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Single amount drift",
                    personal_finance_category: null,
                    transaction_id: "single-amount-drift",
                  },
                  {
                    account_id: "amount-drift-account",
                    amount: 31,
                    date: "2026-07-19",
                    merchant_name: null,
                    name: "Mixed amount drift",
                    personal_finance_category: null,
                    transaction_id: "mixed-amount-drift",
                  },
                ],
                next_cursor: "amount-drift-2",
                removed: [],
              },
        );
      }
      return Response.json({ error_message: "Unexpected Plaid path" }, { status: 400 });
    });
    const context = { principal: financePrincipal(owner.id), requestId: "provider-amount-drift" };
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: directPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        fetch,
        secret: "secret",
      }),
    });
    const [account] = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "amount-drift-public"),
        institution: "Amount Drift Bank",
        publicToken: "amount-drift-public",
      },
      context,
    );
    if (!account) throw new Error("Amount-drift account was not created.");
    await database.db
      .update(financeAccounts)
      .set({ ownershipType: "individual", ownershipShareBps: 10_000 })
      .where(eq(financeAccounts.id, account.id));
    await service.syncPlaidAccount(account.id, context);
    const categories = await service.listCategories(owner.id);
    const [firstCategory, secondCategory] = categories;
    if (!firstCategory || !secondCategory)
      throw new Error("Amount-drift categories were not seeded.");
    const rows = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.userId, owner.id));
    const single = rows.find((row) => row.providerTransactionId === "single-amount-drift");
    const mixed = rows.find((row) => row.providerTransactionId === "mixed-amount-drift");
    if (!single || !mixed) throw new Error("Amount-drift transactions were not projected.");
    await service.setTransactionBreakdown(
      single.id,
      {
        allocations: [{ amount: 10, categoryId: firstCategory.id, rationale: "One category" }],
        expectedTransactionUpdatedAt: single.updatedAt.toISOString(),
        rationale: "One-category provider drift fixture.",
      },
      context,
    );
    await service.setTransactionBreakdown(
      mixed.id,
      {
        allocations: [
          { amount: 12, categoryId: firstCategory.id, rationale: "First part" },
          { amount: 18, categoryId: secondCategory.id, rationale: "Second part" },
        ],
        expectedTransactionUpdatedAt: mixed.updatedAt.toISOString(),
        rationale: "Mixed provider drift fixture.",
      },
      context,
    );
    await reviewedCreateBudget(
      service,
      { category: firstCategory.name, limit: 100, month: "2026-07" },
      context,
    );

    await service.syncPlaidAccount(account.id, context);

    const allocations = await database.db
      .select({
        amount: financeTransactionAllocations.amount,
        invalidatedAt: financeTransactionAllocations.invalidatedAt,
        state: financeTransactionAllocations.state,
        transactionId: financeTransactionAllocations.transactionId,
      })
      .from(financeTransactionAllocations)
      .where(inArray(financeTransactionAllocations.transactionId, [single.id, mixed.id]))
      .orderBy(
        financeTransactionAllocations.transactionId,
        financeTransactionAllocations.allocationOrder,
      );
    expect(allocations.filter((allocation) => allocation.transactionId === single.id)).toEqual([
      expect.objectContaining({ amount: 1200, invalidatedAt: null, state: "active" }),
    ]);
    expect(allocations.filter((allocation) => allocation.transactionId === mixed.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ amount: 1200, state: "invalidated" }),
        expect.objectContaining({ amount: 1800, state: "invalidated" }),
      ]),
    );
    expect(
      allocations
        .filter((allocation) => allocation.transactionId === mixed.id)
        .every((item) => item.invalidatedAt !== null),
    ).toBe(true);
    await expect(
      database.db
        .select({
          amount: financeTransactions.amount,
          needsReview: financeTransactions.needsReview,
        })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, mixed.id)),
    ).resolves.toEqual([{ amount: 3100, needsReview: true }]);
    await expect(service.listReviewQueue(owner.id)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          reason: "amount_changed",
          transaction: expect.objectContaining({ id: mixed.id }),
        }),
      ]),
    );
    await expect(service.getBudgetStatus(owner.id, "2026-07")).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          budget: expect.objectContaining({ category: firstCategory.name }),
          spent: 12,
        }),
      ]),
    );
    await expect(service.listOverview(owner.id, "2026-07")).resolves.toMatchObject({
      spendingThisMonth: 19,
    });
    await expect(service.getBudgetPace(owner.id, "month")).resolves.toMatchObject({
      cells: expect.arrayContaining([expect.objectContaining({ date: "2026-07-19", spent: 12 })]),
    });
    await expect(
      createFinanceStatusService({
        assistant: {} as never,
        db: database.db,
        finances: service,
        goals: {} as never,
        maintenance: {} as never,
        now: () => now,
      }).getFinanceStatus(owner.id, { type: "all_outstanding" }),
    ).resolves.toMatchObject({
      details: {
        cashFlow: { net: -50 },
        closeReadiness: { unansweredExceptions: 1 },
        month: { spending: 19 },
      },
    });
    await expect(service.exportData(owner.id)).resolves.toMatchObject({
      transactions: expect.arrayContaining([
        expect.objectContaining({
          id: mixed.id,
          allocations: expect.arrayContaining([expect.objectContaining({ state: "invalidated" })]),
        }),
      ]),
    });
    const [mixedAfterDrift] = await database.db
      .select({ updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(eq(financeTransactions.id, mixed.id));
    if (!mixedAfterDrift) throw new Error("Amount-drift transaction was not updated.");
    await service.setTransactionBreakdown(
      mixed.id,
      {
        allocations: [{ amount: 31, categoryId: firstCategory.id, rationale: "Re-reviewed" }],
        expectedTransactionUpdatedAt: mixedAfterDrift.updatedAt.toISOString(),
        rationale: "Replace the invalidated split after reviewing the provider amount.",
      },
      context,
    );
    await expect(
      database.db
        .select({
          amount: financeTransactionAllocations.amount,
          state: financeTransactionAllocations.state,
        })
        .from(financeTransactionAllocations)
        .where(eq(financeTransactionAllocations.transactionId, mixed.id))
        .orderBy(
          financeTransactionAllocations.state,
          financeTransactionAllocations.allocationOrder,
        ),
    ).resolves.toEqual([
      { amount: 3100, state: "active" },
      { amount: 1200, state: "invalidated" },
      { amount: 1800, state: "invalidated" },
    ]);
    await expect(service.getBudgetStatus(owner.id, "2026-07")).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          budget: expect.objectContaining({ category: firstCategory.name }),
          spent: 43,
        }),
      ]),
    );
    await expect(
      database.db
        .select({ amount: financeTransactions.amount, pending: financeTransactions.pending })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, "posted-amount-drift")),
    ).resolves.toEqual([{ amount: 700, pending: false }]);
  });

  it("fences Plaid claims and durably settles classified failures and recovery", async () => {
    const [healthUser] = await database.db
      .insert(users)
      .values({
        displayName: "Plaid Health",
        email: "plaid-health@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!healthUser) throw new Error("Plaid health fixture user was not created.");

    type SyncMode = "authorization" | "configuration" | "deferred" | "rate" | "success";
    let mode: SyncMode = "deferred";
    let releaseDeferredSync: (() => void) | undefined;
    let observeDeferredSync: (() => void) | undefined;
    let deferredSyncCalls = 0;
    const deferredSyncStarted = new Promise<void>((resolvePromise) => {
      observeDeferredSync = resolvePromise;
    });
    const deferredSyncRelease = new Promise<void>((resolvePromise) => {
      releaseDeferredSync = resolvePromise;
    });
    let successfulCursor = 0;
    const fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const path = new URL(requestUrl).pathname;
      if (path === "/item/public_token/exchange") {
        return Response.json({ access_token: "health-token", item_id: "health-item" });
      }
      if (path === "/accounts/get") {
        return Response.json({
          accounts: [
            {
              account_id: "health-account",
              balances: { current: 250 },
              name: "Health checking",
              official_name: null,
              subtype: "checking",
              type: "depository",
            },
            {
              account_id: "health-sibling-account",
              balances: { current: 500 },
              name: "Health savings",
              official_name: null,
              subtype: "savings",
              type: "depository",
            },
          ],
        });
      }
      if (path === "/transactions/sync") {
        if (mode === "deferred") {
          deferredSyncCalls += 1;
          if (deferredSyncCalls === 1) {
            observeDeferredSync?.();
            await deferredSyncRelease;
          }
        }
        if (mode === "configuration") {
          return Response.json(
            {
              error_code: "INVALID_API_KEYS",
              error_message: "raw-configuration-canary",
            },
            { status: 400 },
          );
        }
        if (mode === "rate") {
          return Response.json(
            { error_code: "RATE_LIMIT_EXCEEDED", error_message: "raw-rate-canary" },
            { headers: { "retry-after": "120" }, status: 429 },
          );
        }
        if (mode === "authorization") {
          return Response.json(
            { error_code: "ITEM_LOGIN_REQUIRED", error_message: "raw-auth-canary" },
            { status: 400 },
          );
        }
        successfulCursor += 1;
        return Response.json({
          added: [],
          has_more: false,
          modified: [],
          next_cursor: `health-cursor-${successfulCursor}`,
          removed: [],
          transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
        });
      }
      return Response.json(
        { error_code: "UNEXPECTED", error_message: "unexpected" },
        { status: 400 },
      );
    });
    const logs = vi.fn();
    const plaid = directPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch,
      secret: "secret",
    });
    const workerOne = createFinanceService({
      db: database.db,
      encryptionKey: key,
      log: logs,
      now: () => now,
      plaid,
    });
    const slowClockWorker = createFinanceService({
      db: database.db,
      encryptionKey: key,
      log: logs,
      now: () => new Date(now.getTime() - 60 * 60_000),
      plaid,
    });
    const fastClockWorker = createFinanceService({
      db: database.db,
      encryptionKey: key,
      log: logs,
      now: () => new Date(now.getTime() + 60 * 60_000),
      plaid,
    });
    const settlementFastClockWorker = createFinanceService({
      db: database.db,
      encryptionKey: key,
      log: logs,
      now: () => new Date(Date.now() + 60 * 60_000),
      plaid,
    });
    const context = {
      principal: financePrincipal(healthUser.id),
      requestId: "plaid-health",
    };
    const connectedHealthAccounts = await workerOne.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "health-public-token"),
        institution: "Health Bank",
        publicToken: "health-public-token",
      },
      context,
    );
    const [healthSiblingAccount, healthAccount] = [...connectedHealthAccounts].sort((left, right) =>
      left.id.localeCompare(right.id),
    );
    if (!healthAccount) throw new Error("Plaid health account was not created.");
    if (!healthSiblingAccount) throw new Error("Plaid health sibling account was not created.");
    expect(healthAccount.synchronization).toEqual({
      failureCode: null,
      failureCount: 0,
      lastAttemptAt: null,
      lastSuccessAt: null,
      message: null,
      nextRetryAt: null,
      recovery: null,
      state: "stale",
    });

    await database.pool.query(
      `UPDATE finance_provider_items
       SET next_sync_at = $2
       WHERE id <> (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)
         AND next_sync_at <= $3`,
      [healthAccount.id, new Date(now.getTime() + 24 * 60 * 60_000), now],
    );
    const firstPass = slowClockWorker.syncPlaidAccount(healthAccount.id, context);
    await Promise.race([
      deferredSyncStarted,
      firstPass.then((result) => {
        throw new Error(
          `First Plaid health pass settled before provider call: ${JSON.stringify(result)}`,
        );
      }),
    ]);
    const activeLease = await database.pool.query<{ remaining_ms: number }>(
      `SELECT EXTRACT(EPOCH FROM (sync_claim_expires_at - NOW())) * 1000 AS remaining_ms
       FROM finance_provider_items
       WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
      [healthSiblingAccount.id],
    );
    const remainingLeaseMs = Number(activeLease.rows[0]?.remaining_ms);
    expect(remainingLeaseMs).toBeGreaterThan(4 * 60_000);
    expect(remainingLeaseMs).toBeLessThanOrEqual(5 * 60_000);
    const overlappingPass = fastClockWorker.syncDuePlaidAccounts();
    const siblingSync = fastClockWorker.syncPlaidAccount(healthSiblingAccount.id, context);
    const siblingOutcome = await siblingSync.then(
      () => ({ code: "resolved" }),
      (error: unknown) => error,
    );
    await expect(overlappingPass).resolves.toEqual({
      attempted: 1,
      failed: 0,
      recovered: 0,
      skipped: 1,
      succeeded: 0,
    });
    releaseDeferredSync?.();
    expect(siblingOutcome).toMatchObject({ code: "conflict" });
    await expect(firstPass).resolves.toEqual({ changed: 0 });
    mode = "success";
    const siblingLeaseId = crypto.randomUUID();
    await database.pool.query(
      `UPDATE finance_accounts
       SET sync_state = 'stale', sync_claim_id = $2,
           sync_claim_expires_at = NOW() + INTERVAL '30 minutes', next_sync_at = NOW()
       WHERE id = $1`,
      [healthAccount.id, siblingLeaseId],
    );
    await expect(
      settlementFastClockWorker.syncPlaidAccount(healthAccount.id, context),
    ).rejects.toMatchObject({ code: "conflict" });
    await database.pool.query(
      `UPDATE finance_accounts
       SET sync_claim_expires_at = NOW() - INTERVAL '1 second'
       WHERE id = $1`,
      [healthAccount.id],
    );
    await expect(
      settlementFastClockWorker.syncPlaidAccount(healthAccount.id, context),
    ).resolves.toEqual({ changed: 0 });
    await expect(
      database.pool.query(`SELECT sync_claim_id, sync_state FROM finance_accounts WHERE id = $1`, [
        healthAccount.id,
      ]),
    ).resolves.toMatchObject({
      rows: [{ sync_claim_id: null, sync_state: "current" }],
    });
    await database.pool.query(
      `UPDATE finance_accounts
       SET sync_claim_id = NULL, sync_claim_expires_at = NULL,
           sync_state = 'current', next_sync_at = NOW() + INTERVAL '1 day'
       WHERE id = $1`,
      [healthAccount.id],
    );
    const expiredClaimId = crypto.randomUUID();
    await database.pool.query(
      `UPDATE finance_accounts
       SET sync_state = 'stale', sync_claim_id = $2,
           sync_claim_expires_at = NOW() - INTERVAL '1 second'
       WHERE id = $1`,
      [healthSiblingAccount.id, expiredClaimId],
    );
    await database.pool.query(`UPDATE finance_accounts SET next_sync_at = NOW() WHERE id = $1`, [
      healthAccount.id,
    ]);
    await expect(slowClockWorker.syncPlaidAccount(healthAccount.id, context)).resolves.toEqual({
      changed: 0,
    });

    const makeDue = async () =>
      database.pool.query(
        `UPDATE finance_provider_items
         SET next_sync_at = $2
         WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
        [healthAccount.id, now],
      );
    const repairAndMakeDue = async () =>
      database.pool.query(
        `UPDATE finance_provider_items
         SET sync_state = 'stale', sync_error = NULL, sync_error_code = NULL,
             sync_error_category = NULL, sync_recovery = NULL, sync_failure_count = 0,
             next_sync_at = $2
         WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
        [healthAccount.id, now],
      );
    const unconfiguredWorker = createFinanceService({
      db: database.db,
      encryptionKey: key,
      log: logs,
      now: () => now,
    });
    await makeDue();
    await expect(unconfiguredWorker.syncDuePlaidAccounts()).resolves.toMatchObject({ failed: 1 });
    await expect(
      database.pool.query(
        `SELECT sync_error_code, sync_error_category, sync_recovery
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          sync_error_category: "configuration",
          sync_error_code: "plaid_configuration_missing",
          sync_recovery: "operator",
        },
      ],
    });

    const unencryptedWorker = createFinanceService({
      db: database.db,
      log: logs,
      now: () => now,
      plaid,
    });
    await repairAndMakeDue();
    await expect(unencryptedWorker.syncDuePlaidAccounts()).resolves.toMatchObject({ failed: 1 });
    await expect(
      database.pool.query(
        `SELECT sync_error_code, sync_error_category, sync_recovery
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          sync_error_category: "configuration",
          sync_error_code: "finance_encryption_configuration_missing",
          sync_recovery: "operator",
        },
      ],
    });

    mode = "configuration";
    await repairAndMakeDue();
    await expect(workerOne.syncDuePlaidAccounts()).resolves.toMatchObject({ failed: 1 });
    await expect(
      database.pool.query(
        `SELECT status, sync_state, sync_error, sync_error_code, sync_error_category, sync_recovery
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          status: "connected",
          sync_error: "Plaid is not configured correctly. nohmi is resolving this.",
          sync_error_category: "configuration",
          sync_error_code: "plaid_configuration_invalid",
          sync_recovery: "operator",
          sync_state: "blocked",
        },
      ],
    });

    mode = "rate";
    await repairAndMakeDue();
    await expect(workerOne.syncDuePlaidAccounts()).resolves.toMatchObject({ failed: 1 });
    await expect(
      database.pool.query(
        `SELECT sync_state, sync_error_category, sync_recovery, next_sync_at
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          next_sync_at: expect.any(Date),
          sync_error_category: "rate_limited",
          sync_recovery: "automatic",
          sync_state: "retrying",
        },
      ],
    });
    await database.db
      .update(financeAccounts)
      .set({
        nextSyncAt: null,
        syncError: null,
        syncErrorCategory: null,
        syncErrorCode: null,
        syncFailureCount: 0,
        syncRecovery: null,
        syncState: "current",
      })
      .where(eq(financeAccounts.id, healthAccount.id));
    expect(
      (await workerOne.listOverview(healthUser.id)).accounts.find(
        (financeAccount) => financeAccount.id === healthAccount.id,
      )?.synchronization,
    ).toMatchObject({
      nextRetryAt: expect.any(String),
      recovery: "automatic",
      state: "retrying",
    });
    await database.pool.query(
      `UPDATE finance_provider_items
       SET last_synced_at = $2
       WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
      [healthAccount.id, new Date(now.getTime() - 48 * 60 * 60_000)],
    );
    await database.pool.query(
      `UPDATE finance_accounts
       SET last_synced_at = $2
       WHERE provider_item_record_id = (
         SELECT provider_item_record_id FROM finance_accounts WHERE id = $1
       )`,
      [healthAccount.id, now],
    );
    await expect(workerOne.getLedgerHealth(healthUser.id)).resolves.toMatchObject({
      staleAccounts: 2,
    });

    mode = "authorization";
    await makeDue();
    await expect(workerOne.syncDuePlaidAccounts()).resolves.toMatchObject({ failed: 1 });
    await expect(
      database.pool.query(
        `SELECT status, sync_state, sync_error_category, sync_recovery, next_sync_at
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          next_sync_at: null,
          status: "needs_reauth",
          sync_error_category: "authorization",
          sync_recovery: "reconnect",
          sync_state: "blocked",
        },
      ],
    });
    expect(
      (await workerOne.listOverview(healthUser.id)).accounts.find(
        (financeAccount) => financeAccount.id === healthAccount.id,
      )?.synchronization,
    ).toMatchObject({
      nextRetryAt: null,
      recovery: "reconnect",
      state: "blocked",
    });

    mode = "success";
    await workerOne.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "health-reconnect-token"),
        institution: "Health Bank",
        publicToken: "health-reconnect-token",
      },
      { ...context, requestId: "plaid-health-reconnect" },
    );
    await expect(workerOne.syncDuePlaidAccounts()).resolves.toEqual({
      attempted: 1,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 1,
    });
    await expect(
      database.pool.query(
        `SELECT sync_state, sync_claim_id, sync_claim_expires_at,
                sync_error, sync_error_code, sync_error_category, sync_recovery,
                sync_failure_count, last_synced_at
         FROM finance_accounts WHERE id = $1`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({
      rows: [
        {
          last_synced_at: expect.any(Date),
          sync_claim_expires_at: null,
          sync_claim_id: null,
          sync_error: null,
          sync_error_category: null,
          sync_error_code: null,
          sync_failure_count: 0,
          sync_recovery: null,
          sync_state: "current",
        },
      ],
    });
    await expect(
      database.pool.query(
        `SELECT status FROM finance_accounts WHERE provider_item_id = (
           SELECT provider_item_id FROM finance_accounts WHERE id = $1
         )`,
        [healthAccount.id],
      ),
    ).resolves.toMatchObject({ rows: [{ status: "connected" }, { status: "connected" }] });
    await database.pool.query(
      `UPDATE finance_provider_items
       SET next_sync_at = $2
       WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
      [healthAccount.id, new Date(now.getTime() + 24 * 60 * 60_000)],
    );
    await database.pool.query(
      `UPDATE finance_accounts
       SET provider_item_id = NULL, next_sync_at = $2
       WHERE id = $1`,
      [healthAccount.id, now],
    );
    await expect(workerOne.syncDuePlaidAccounts()).resolves.toEqual({
      attempted: 0,
      failed: 0,
      recovered: 0,
      skipped: 0,
      succeeded: 0,
    });
    expect(logs.mock.calls.map(([entry]) => entry)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: "connector_sync_completed", provider: "plaid" }),
        expect.objectContaining({ event: "connector_sync_failed", provider: "plaid" }),
        expect.objectContaining({ event: "connector_sync_freshness_observed", provider: "plaid" }),
      ]),
    );
    expect(JSON.stringify(logs.mock.calls)).not.toContain("raw-");
  }, 20_000);

  it("observes Provider Item freshness without reading account status shadows", async () => {
    const connectedAccounts = await database.db
      .select({ id: financeAccounts.id })
      .from(financeAccounts)
      .where(and(eq(financeAccounts.provider, "plaid"), eq(financeAccounts.status, "connected")));
    await database.db
      .update(financeAccounts)
      .set({ status: "needs_reauth" })
      .where(
        inArray(
          financeAccounts.id,
          connectedAccounts.map((account) => account.id),
        ),
      );
    await database.db.update(financeProviderItems).set({ nextSyncAt: null });
    const logs = vi.fn();
    try {
      const service = createFinanceService({ db: database.db, log: logs, now: () => now });
      await expect(service.syncDuePlaidAccounts()).resolves.toEqual({
        attempted: 0,
        failed: 0,
        recovered: 0,
        skipped: 0,
        succeeded: 0,
      });
      const freshness = logs.mock.calls
        .map(([entry]) => entry)
        .findLast((entry) => entry.event === "connector_sync_freshness_observed");
      expect(freshness).toMatchObject({
        eligibleAccountCount: expect.any(Number),
        freshnessAgeMs: expect.any(Number),
        provider: "plaid",
      });
    } finally {
      await database.db
        .update(financeAccounts)
        .set({ status: "connected" })
        .where(
          inArray(
            financeAccounts.id,
            connectedAccounts.map((account) => account.id),
          ),
        );
    }
  });

  it("resumes a removal window from its last atomically projected Item page", async () => {
    const [restartUser] = await database.db
      .insert(users)
      .values({
        displayName: "Plaid Restart",
        email: "plaid-restart@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!restartUser) throw new Error("Plaid restart fixture user was not created.");
    let failSecondPage = true;
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const path = new URL(requestUrl).pathname;
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (path === "/item/public_token/exchange") {
        return Response.json({ access_token: "restart-token", item_id: "restart-item" });
      }
      if (path === "/accounts/get") {
        return Response.json({
          accounts: [
            {
              account_id: "restart-account",
              balances: { current: 100 },
              name: "Restart checking",
              official_name: null,
              subtype: "checking",
              type: "depository",
            },
          ],
        });
      }
      if (path === "/transactions/sync" && body.cursor === null) {
        return Response.json({
          added: [],
          has_more: true,
          modified: [],
          next_cursor: "restart-page-1",
          removed: [{ transaction_id: "stale-provider-transaction" }],
        });
      }
      if (path === "/transactions/sync" && body.cursor === "restart-page-1") {
        if (failSecondPage) {
          failSecondPage = false;
          return Response.json({ error_message: "Temporary page failure" }, { status: 503 });
        }
        return Response.json({
          added: [],
          has_more: false,
          modified: [],
          next_cursor: "restart-final",
          removed: [],
          transactions_update_status: "HISTORICAL_UPDATE_COMPLETE",
        });
      }
      return Response.json({ error_message: "Unexpected Plaid request" }, { status: 400 });
    });
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: directPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        fetch,
        secret: "secret",
      }),
    });
    const context = {
      principal: financePrincipal(restartUser.id),
      requestId: "plaid-restart",
    };
    const [restartAccount] = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "restart-public-token"),
        institution: "Restart Bank",
        publicToken: "restart-public-token",
      },
      context,
    );
    if (!restartAccount) throw new Error("Plaid restart account was not created.");
    const [staleTransaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: restartAccount.id,
        amount: 2500,
        category: "Shopping",
        direction: "expense",
        merchant: "Removed purchase",
        pending: false,
        providerDirection: "expense",
        providerTransactionId: "stale-provider-transaction",
        transactionDate: "2026-07-10",
        userId: restartUser.id,
      })
      .returning();
    if (!staleTransaction) throw new Error("Stale Plaid transaction was not created.");

    await expect(service.syncPlaidAccount(restartAccount.id, context)).rejects.toThrow(
      "Plaid is temporarily unavailable.",
    );
    await expect(
      database.db
        .select({ syncCursor: financeAccounts.syncCursor })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, restartAccount.id)),
    ).resolves.toEqual([{ syncCursor: "restart-page-1" }]);
    await expect(
      database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, staleTransaction.id)),
    ).resolves.toHaveLength(0);

    await expect(service.syncPlaidAccount(restartAccount.id, context)).resolves.toEqual({
      changed: 0,
    });
    await expect(
      database.db
        .select({ syncCursor: financeAccounts.syncCursor })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, restartAccount.id)),
    ).resolves.toEqual([{ syncCursor: "restart-final" }]);
    await expect(
      database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, staleTransaction.id)),
    ).resolves.toHaveLength(0);
  });

  it("surfaces Plaid API failures without persisting credentials", async () => {
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: createPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        fetch: vi.fn(async () =>
          Response.json({ error_message: "Bad public token" }, { status: 400 }),
        ),
        secret: "secret",
      }),
    });
    await expect(service.createPlaidLinkToken(financePrincipal(userId))).rejects.toThrow(
      "Plaid rejected the request.",
    );
    const fallbackService = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid: createPlaidConnector({
        clientId: "client",
        environment: "sandbox",
        secret: "secret",
      }),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({}, { status: 500 })),
    );
    await expect(fallbackService.createPlaidLinkToken(financePrincipal(userId))).rejects.toThrow(
      "Plaid is temporarily unavailable.",
    );
    vi.unstubAllGlobals();
  });

  it("fences normalized ingestion when the maintenance claim expires during provider work", async () => {
    const [maintenanceUser] = await database.db
      .insert(users)
      .values({
        displayName: "Maintenance heartbeat",
        email: `finance-heartbeat-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!maintenanceUser) throw new Error("Maintenance heartbeat user was not created.");
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    const plaid = directPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch: async (input) => {
        switch (new URL(String(input)).pathname) {
          case "/item/public_token/exchange":
            return Response.json({ access_token: "access-token", item_id: "heartbeat-item" });
          case "/accounts/get":
            return Response.json({
              accounts: [
                {
                  account_id: "heartbeat-account",
                  balances: { current: 100 },
                  name: "Checking",
                  official_name: null,
                  subtype: "checking",
                  type: "depository",
                },
              ],
            });
          case "/transactions/sync":
            await database.db
              .update(workspaceMaintenanceRuns)
              .set({ leaseExpiresAt: new Date(0) })
              .where(eq(workspaceMaintenanceRuns.id, runId));
            return Response.json({
              added: [
                {
                  account_id: "heartbeat-account",
                  amount: 25,
                  date: "2026-07-19",
                  merchant_name: "Heartbeat canary",
                  name: "Heartbeat canary",
                  pending: false,
                  personal_finance_category: null,
                  transaction_id: "heartbeat-transaction",
                },
              ],
              has_more: false,
              modified: [],
              next_cursor: "heartbeat-cursor",
              removed: [],
            });
          default:
            return Response.json({}, { status: 404 });
        }
      },
      secret: "secret",
    });
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const context = {
      principal: financePrincipal(maintenanceUser.id),
      requestId: "maintenance-heartbeat",
    };
    const [account] = await service.exchangePlaidToken(
      {
        intentId: await directIntent(context.principal, "public-token-heartbeat"),
        institution: "Heartbeat Bank",
        publicToken: "public-token-heartbeat",
      },
      context,
    );
    if (!account) throw new Error("Maintenance heartbeat account was not created.");
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: maintenanceUser.id,
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:synchronize",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(maintenanceUser.id),
      requestId: `maintenance:${runId}:synchronize`,
    };
    const effectsBefore = await database.pool.query(
      `
      SELECT
        (SELECT count(*)::int FROM finance_merchants WHERE user_id = $1) AS merchants,
        (SELECT count(*)::int FROM finance_merchant_aliases WHERE user_id = $1) AS aliases,
        (SELECT count(*)::int FROM finance_categories WHERE user_id = $1) AS categories,
        (SELECT count(*)::int FROM audit_events
          WHERE user_id = $1 AND action <> 'finance.plaid_accounts_projected') AS audits
    `,
      [maintenanceUser.id],
    );

    await expect(
      service.syncDueAccountsForUser(
        maintenanceUser.id,
        { type: "all_outstanding" },
        maintenanceContext,
        async () => {},
      ),
    ).resolves.toMatchObject({ failed: 0, skipped: 1, succeeded: 0 });
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.userId, maintenanceUser.id)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({
          syncClaimId: financeAccounts.syncClaimId,
          syncCursor: financeAccounts.syncCursor,
          syncFailureCount: financeAccounts.syncFailureCount,
          syncState: financeAccounts.syncState,
        })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, account.id)),
    ).resolves.toEqual([
      {
        syncClaimId: expect.any(String),
        syncCursor: null,
        syncFailureCount: 0,
        syncState: "stale",
      },
    ]);
    await expect(
      database.pool.query(
        `
        SELECT
          (SELECT count(*)::int FROM finance_merchants WHERE user_id = $1) AS merchants,
          (SELECT count(*)::int FROM finance_merchant_aliases WHERE user_id = $1) AS aliases,
          (SELECT count(*)::int FROM finance_categories WHERE user_id = $1) AS categories,
          (SELECT count(*)::int FROM audit_events
            WHERE user_id = $1 AND action <> 'finance.plaid_accounts_projected') AS audits
      `,
        [maintenanceUser.id],
      ),
    ).resolves.toMatchObject({ rows: effectsBefore.rows });
  });

  it("keeps partial discovery resumable and rejects stale worker attempts after finalization", async () => {
    const { service, userId } = await manualFinanceFixture("interrupted-discovery");
    const runId = crypto.randomUUID();
    const run = { runId, userId };
    const page = {
      ...run,
      cursor: null,
      discoveryRevision: "sha256:" + "a".repeat(64),
      items: [],
      nextCursor: "outstanding",
    };
    await expect(service.appendMaintenanceCandidatePage(page)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(service.prepareMaintenanceCandidate({ ...run, items: [] })).rejects.toMatchObject({
      code: "not_found",
    });
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: crypto.randomUUID(),
      leaseExpiresAt: new Date(Date.now() + 60000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    const { candidateId } = await service.beginMaintenanceCandidatePreparation(run);
    await expect(service.getMaintenanceCandidate(userId, candidateId)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(service.getMaintenanceCandidate(userId, candidateId, true)).resolves.toMatchObject(
      { state: "preparing" },
    );
    await expect(
      service.listMaintenanceCandidateItems(userId, candidateId, undefined, 50, true),
    ).resolves.toMatchObject({ items: [] });
    await service.appendMaintenanceCandidatePage(page);
    await expect(service.finalizeMaintenanceCandidatePreparation(run)).rejects.toThrow(
      /another page/,
    );
    const resumed = await service.beginMaintenanceCandidatePreparation(run);
    expect(resumed).toMatchObject({ candidateId, cursor: page.nextCursor, complete: false });
    await service.appendMaintenanceCandidatePage({
      ...page,
      cursor: resumed.cursor,
      nextCursor: null,
    });
    await service.finalizeMaintenanceCandidatePreparation(run);
    await expect(service.beginMaintenanceCandidatePreparation(run)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(service.appendMaintenanceCandidatePage(page)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(service.finalizeMaintenanceCandidatePreparation(run)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(service.prepareMaintenanceCandidate({ ...run, items: [] })).resolves.toMatchObject(
      { candidateId, prepared: 0, questions: 0 },
    );
  });
  it("scopes recovery to the selected account or unresolved posting without reopening reviewed work", async () => {
    const { service, userId, account } = await manualFinanceFixture("targeted-health");
    const target = (
      entityType: "finance_account" | "finance_transaction" | "finance_review_case",
      id: string,
    ) => ({ type: "target" as const, entityType, id });
    const [row] = await database.db
      .insert(financeTransactions)
      .values({
        userId,
        accountId: account.id,
        transactionDate: "2026-07-01",
        merchant: "Transfer",
        amount: 500,
        direction: "expense",
        providerCategory: "TRANSFER_OUT",
        needsReview: false,
      })
      .returning();
    if (!row) throw new Error("Missing transaction");
    await expect(service.getSpendingTransactions(userId, [], database.db)).resolves.toEqual([]);
    await expect(
      service.getSpendingTransactions(crypto.randomUUID(), [row.id], database.db),
    ).resolves.toEqual([]);
    await expect(
      service.getSpendingTransactions(userId, [row.id], database.db),
    ).resolves.toMatchObject([{ id: row.id }]);
    const [review] = await database.db
      .insert(financeReviewCases)
      .values({ userId, transactionId: row.id, reason: "low_confidence", status: "resolved" })
      .returning();
    if (!review) throw new Error("Missing review");
    await expect(
      service.syncDueAccountsForUser(userId, target("finance_review_case", crypto.randomUUID())),
    ).rejects.toMatchObject({ code: "not_found" });
    for (const scope of [
      target("finance_transaction", row.id),
      target("finance_review_case", review.id),
    ]) {
      await expect(service.proposeOutstandingCategorizations(userId, scope)).resolves.toEqual({
        items: [],
        nextCursor: null,
      });
      await service.refreshMaintenanceQuestionsForUser(userId, scope);
      await service.reconcileExactTransfersForUser(userId, scope);
    }
    expect(
      await database.db
        .select()
        .from(financeReviewCases)
        .where(eq(financeReviewCases.transactionId, row.id)),
    ).toMatchObject([{ id: review.id, status: "resolved" }]);
    await database.db
      .update(financeAccounts)
      .set({ syncState: "stale" })
      .where(eq(financeAccounts.id, account.id));
    await expect(
      service.syncDueAccountsForUser(userId, target("finance_account", account.id)),
    ).rejects.toThrow(/attribution/);
    await expect(service.initializeSyncHealth(Number.NaN)).resolves.toMatchObject({
      initialized: expect.any(Number),
    });
  });
  it("keeps scoped maintenance synchronization and health mutations inside the requested evidence", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Scoped provider maintenance",
      email: `scoped-provider-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    let syncCall = 0;
    const observedSyncCursors: unknown[] = [];
    const plaid = directPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch: async (input, init) => {
        switch (new URL(String(input)).pathname) {
          case "/item/public_token/exchange":
            return Response.json({ access_token: "scope-access", item_id: "scope-item" });
          case "/accounts/get":
            return Response.json({
              accounts: [
                {
                  account_id: "scope-account-one",
                  balances: { current: 100, iso_currency_code: "USD" },
                  name: "Scope checking",
                  official_name: null,
                  subtype: "checking",
                  type: "depository",
                },
                {
                  account_id: "scope-account-two",
                  balances: { current: 200, iso_currency_code: "USD" },
                  name: "Unrelated savings",
                  official_name: null,
                  subtype: "savings",
                  type: "depository",
                },
              ],
            });
          case "/transactions/sync": {
            syncCall += 1;
            const body = JSON.parse(String(init?.body)) as { cursor?: unknown };
            observedSyncCursors.push(body.cursor ?? null);
            if (syncCall === 4) {
              return Response.json(
                { error_message: "Temporary provider failure" },
                { status: 500 },
              );
            }
            const targetPass = syncCall === 2;
            return Response.json({
              added:
                syncCall === 3
                  ? []
                  : targetPass
                    ? [
                        {
                          account_id: "scope-account-one",
                          amount: 10,
                          date: "2026-07-19",
                          iso_currency_code: "USD",
                          merchant_name: "Target account evidence",
                          name: "TARGET ACCOUNT EVIDENCE",
                          pending: false,
                          personal_finance_category: null,
                          transaction_id: "scope-target-one",
                        },
                        {
                          account_id: "scope-account-two",
                          amount: 20,
                          date: "2026-07-19",
                          iso_currency_code: "USD",
                          merchant_name: "Unrelated account evidence",
                          name: "UNRELATED ACCOUNT EVIDENCE",
                          pending: false,
                          personal_finance_category: null,
                          transaction_id: "scope-target-two",
                        },
                      ]
                    : [
                        {
                          account_id: "scope-account-one",
                          amount: 75,
                          date: "2026-07-01",
                          iso_currency_code: "USD",
                          merchant_name: "Outside window outgoing",
                          name: "OUTSIDE WINDOW OUTGOING",
                          pending: false,
                          personal_finance_category: {
                            confidence_level: "VERY_HIGH",
                            detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER",
                            primary: "TRANSFER_OUT",
                          },
                          transaction_id: "scope-window-out",
                        },
                        {
                          account_id: "scope-account-two",
                          amount: -75,
                          date: "2026-07-01",
                          iso_currency_code: "USD",
                          merchant_name: "Outside window incoming",
                          name: "OUTSIDE WINDOW INCOMING",
                          pending: false,
                          personal_finance_category: {
                            confidence_level: "VERY_HIGH",
                            detailed: "TRANSFER_IN_ACCOUNT_TRANSFER",
                            primary: "TRANSFER_IN",
                          },
                          transaction_id: "scope-window-in",
                        },
                      ],
              has_more: false,
              modified: [],
              next_cursor:
                syncCall === 3
                  ? "scope-all-cursor"
                  : targetPass
                    ? "scope-target-cursor"
                    : "scope-window-cursor",
              removed: [],
            });
          }
          default:
            return Response.json({}, { status: 404 });
        }
      },
      secret: "secret",
    });
    const service = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const accounts = await service.exchangePlaidToken(
      {
        intentId: await directIntent(financePrincipal(userId), "scope-token"),
        institution: "Scope Bank",
        publicToken: "scope-token",
      },
      { principal: financePrincipal(userId), requestId: "scope-connect" },
    );
    const targetAccount = accounts.find((account) => account.name === "Scope checking");
    const unrelatedAccount = accounts.find((account) => account.name === "Unrelated savings");
    if (!targetAccount || !unrelatedAccount)
      throw new Error("Scoped Plaid accounts were not saved.");
    const makeScopedItemDue = async () =>
      database.pool.query(
        `UPDATE finance_provider_items
         SET next_sync_at = $2, sync_state = 'stale', sync_error = NULL,
             sync_error_code = NULL, sync_error_category = NULL,
             sync_recovery = NULL, sync_failure_count = 0
         WHERE id = (SELECT provider_item_record_id FROM finance_accounts WHERE id = $1)`,
        [targetAccount.id, now],
      );
    const scopedManualAccount = await service.createAccount(
      { balance: 0, institution: "Cash", name: "Scoped manual wallet", provider: "manual" },
      { principal: financePrincipal(userId), requestId: "scope-manual" },
    );
    await database.db
      .update(financeAccounts)
      .set({ nextSyncAt: null, syncState: "stale" })
      .where(
        inArray(financeAccounts.id, [
          targetAccount.id,
          unrelatedAccount.id,
          scopedManualAccount.id,
        ]),
      );
    const windowScope = { type: "window", start: "2026-07-10", end: "2026-07-19" } as const;
    const windowRunId = crypto.randomUUID();
    const windowClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: windowRunId,
      leaseClaimId: windowClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: windowScope,
      status: "running",
      userId,
    });
    const windowContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:synchronize",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId: windowRunId,
      },
      maintenanceClaim: { claimId: windowClaimId, runId: windowRunId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${windowRunId}:synchronize`,
    };
    const unrelatedUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: unrelatedUserId,
      displayName: "Unrelated sync health",
      email: `unrelated-sync-health-${unrelatedUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const unrelatedUserAccount = await service.createAccount(
      { balance: 0, institution: "Other", name: "Other wallet", provider: "manual" },
      { principal: financePrincipal(unrelatedUserId), requestId: "unrelated-sync-health" },
    );
    await database.db
      .update(financeAccounts)
      .set({ nextSyncAt: null, syncState: "stale" })
      .where(eq(financeAccounts.id, unrelatedUserAccount.id));

    await expect(
      service.syncDueAccountsForUser(userId, windowScope, windowContext, async () => {}),
    ).resolves.toEqual({ attempted: 1, failed: 0, recovered: 0, skipped: 0, succeeded: 1 });
    expect(observedSyncCursors).toEqual([null]);
    await expect(
      database.db
        .select({
          action: auditEvents.action,
          after: auditEvents.after,
          entityId: auditEvents.entityId,
        })
        .from(auditEvents)
        .where(eq(auditEvents.action, "finance.sync_health_initialized"))
        .orderBy(auditEvents.entityId),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ syncState: financeAccounts.syncState })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, scopedManualAccount.id)),
    ).resolves.toEqual([{ syncState: "stale" }]);
    await expect(
      database.db
        .select({
          direction: financeTransactions.direction,
          reconciliationStatus: financeTransactions.reconciliationStatus,
          transferGroupId: financeTransactions.transferGroupId,
        })
        .from(financeTransactions)
        .where(
          inArray(financeTransactions.providerTransactionId, [
            "scope-window-out",
            "scope-window-in",
          ]),
        )
        .orderBy(financeTransactions.providerTransactionId),
    ).resolves.toEqual([
      { direction: "income", reconciliationStatus: "candidate", transferGroupId: null },
      { direction: "expense", reconciliationStatus: "candidate", transferGroupId: null },
    ]);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.requestId, windowContext.requestId),
            eq(auditEvents.action, "finance.transfer_reconciled"),
          ),
        ),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ nextSyncAt: financeAccounts.nextSyncAt, syncState: financeAccounts.syncState })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, unrelatedUserAccount.id)),
    ).resolves.toEqual([{ nextSyncAt: null, syncState: "stale" }]);

    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, windowRunId));
    await makeScopedItemDue();
    const targetScope = {
      type: "target",
      entityType: "finance_account",
      id: targetAccount.id,
    } as const;
    const targetRunId = crypto.randomUUID();
    const targetClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: targetRunId,
      leaseClaimId: targetClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: targetScope,
      status: "running",
      userId,
    });
    const targetContext = {
      ...windowContext,
      maintenance: { ...windowContext.maintenance, runId: targetRunId },
      maintenanceClaim: { claimId: targetClaimId, runId: targetRunId },
      requestId: `maintenance:${targetRunId}:synchronize`,
    };
    await expect(
      service.syncDueAccountsForUser(userId, targetScope, targetContext, async () => {}),
    ).resolves.toEqual({ attempted: 1, failed: 0, recovered: 0, skipped: 0, succeeded: 1 });
    await expect(
      database.db
        .select({
          accountId: financeTransactions.accountId,
          providerId: financeTransactions.providerTransactionId,
        })
        .from(financeTransactions)
        .where(
          inArray(financeTransactions.providerTransactionId, [
            "scope-target-one",
            "scope-target-two",
          ]),
        )
        .orderBy(financeTransactions.providerTransactionId),
    ).resolves.toEqual(
      [
        { accountId: targetAccount.id, providerId: "scope-target-one" },
        { accountId: unrelatedAccount.id, providerId: "scope-target-two" },
      ].toSorted((left, right) => left.providerId.localeCompare(right.providerId)),
    );
    expect(observedSyncCursors).toEqual([null, "scope-window-cursor"]);
    await expect(
      database.db
        .select({ entityId: auditEvents.entityId })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "finance.sync_health_initialized"),
            eq(auditEvents.requestId, targetContext.requestId),
          ),
        ),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ cursor: financeAccounts.syncCursor })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [targetAccount.id, unrelatedAccount.id]))
        .orderBy(financeAccounts.id),
    ).resolves.toEqual([{ cursor: "scope-target-cursor" }, { cursor: "scope-target-cursor" }]);
    await expect(
      database.db
        .select({ nextSyncAt: financeAccounts.nextSyncAt, syncState: financeAccounts.syncState })
        .from(financeAccounts)
        .where(eq(financeAccounts.id, unrelatedAccount.id)),
    ).resolves.toEqual([{ nextSyncAt: expect.any(Date), syncState: "current" }]);

    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, targetRunId));
    const allRunId = crypto.randomUUID();
    const allClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: allRunId,
      leaseClaimId: allClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    const allContext = {
      ...targetContext,
      maintenance: { ...targetContext.maintenance, runId: allRunId },
      maintenanceClaim: { claimId: allClaimId, runId: allRunId },
      requestId: `maintenance:${allRunId}:synchronize`,
    };
    await makeScopedItemDue();
    await expect(
      service.syncDueAccountsForUser(
        userId,
        { type: "all_outstanding" },
        allContext,
        async () => {},
      ),
    ).resolves.toEqual({ attempted: 1, failed: 0, recovered: 0, skipped: 0, succeeded: 1 });
    expect(observedSyncCursors).toEqual([null, "scope-window-cursor", "scope-target-cursor"]);
    await expect(
      database.db
        .select({ id: financeTransactions.id })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, "scope-target-two")),
    ).resolves.toHaveLength(1);
    await expect(
      database.db
        .select({ cursor: financeAccounts.syncCursor })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [targetAccount.id, unrelatedAccount.id]))
        .orderBy(financeAccounts.id),
    ).resolves.toEqual([{ cursor: "scope-all-cursor" }, { cursor: "scope-all-cursor" }]);
    await expect(
      database.db
        .select({ action: auditEvents.action, entityId: auditEvents.entityId })
        .from(auditEvents)
        .where(eq(auditEvents.action, "finance.sync_health_initialized")),
    ).resolves.toHaveLength(1);
    await expect(
      database.db
        .select({ after: auditEvents.after, entityId: auditEvents.entityId })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.action, "finance.sync_health_initialized"),
            eq(auditEvents.requestId, allContext.requestId),
          ),
        )
        .orderBy(auditEvents.entityId),
    ).resolves.toEqual(
      [scopedManualAccount.id].map((accountId) => ({
        after: expect.objectContaining({
          maintenance: allContext.maintenance,
          source: expect.objectContaining({
            accountId,
            provider: "local",
            remoteId: accountId,
            sourceType: "finance_account",
          }),
        }),
        entityId: accountId,
      })),
    );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, allRunId));
    const replayRunId = crypto.randomUUID();
    const replayClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: replayRunId,
      leaseClaimId: replayClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    const replayContext = {
      ...allContext,
      maintenance: { ...allContext.maintenance, runId: replayRunId },
      maintenanceClaim: { claimId: replayClaimId, runId: replayRunId },
      requestId: `maintenance:${replayRunId}:synchronize`,
    };
    await expect(
      service.syncDueAccountsForUser(
        userId,
        { type: "all_outstanding" },
        replayContext,
        async () => {},
      ),
    ).resolves.toEqual({ attempted: 0, failed: 0, recovered: 0, skipped: 0, succeeded: 0 });
    expect(observedSyncCursors).toHaveLength(3);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.action, "finance.sync_health_initialized")),
    ).resolves.toHaveLength(1);
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "completed" })
      .where(eq(workspaceMaintenanceRuns.id, replayRunId));
    await makeScopedItemDue();
    const failureRunId = crypto.randomUUID();
    const failureClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: failureRunId,
      leaseClaimId: failureClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: targetScope,
      status: "running",
      userId,
    });
    const failureContext = {
      ...targetContext,
      maintenance: { ...targetContext.maintenance, runId: failureRunId },
      maintenanceClaim: { claimId: failureClaimId, runId: failureRunId },
      requestId: `maintenance:${failureRunId}:synchronize`,
    };
    await expect(
      service.syncDueAccountsForUser(userId, targetScope, failureContext, async () => {}),
    ).resolves.toEqual({ attempted: 1, failed: 1, recovered: 0, skipped: 0, succeeded: 0 });
    await expect(
      database.db
        .select({ id: financeAccounts.id, syncState: financeAccounts.syncState })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [targetAccount.id, unrelatedAccount.id]))
        .orderBy(financeAccounts.id),
    ).resolves.toEqual(
      [
        { id: targetAccount.id, syncState: "retrying" },
        { id: unrelatedAccount.id, syncState: "retrying" },
      ].toSorted((left, right) => left.id.localeCompare(right.id)),
    );

    const [stream] = await database.db
      .insert(financeIncomeStreams)
      .values({
        accountId: unrelatedAccount.id,
        amountTolerance: 100,
        cadence: "monthly",
        confidence: 10_000,
        displayName: "Unrelated overdue income",
        expectedAmount: 10_000,
        nextExpectedDate: "2026-07-01",
        payer: "Unrelated payer",
        source: "user",
        status: "active",
        userId,
      })
      .returning();
    if (!stream) throw new Error("Scoped cashflow fixture was not saved.");
    await expect(
      service.refreshCashflowForUser(userId, targetScope, targetContext, async () => {}),
    ).resolves.toEqual({ refreshed: false });
    await expect(
      database.db
        .select({ id: financeAlerts.id })
        .from(financeAlerts)
        .where(eq(financeAlerts.incomeStreamId, stream.id)),
    ).resolves.toEqual([]);
  });

  it("uses the null Item cursor and one Item claim despite divergent account shadows", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Canonical Plaid item cursor",
      email: `canonical-item-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const observedCursors: unknown[] = [];
    let releaseProvider!: () => void;
    const providerRelease = new Promise<void>((resolvePromise) => {
      releaseProvider = resolvePromise;
    });
    let providerStarted!: () => void;
    const providerStart = new Promise<void>((resolvePromise) => {
      providerStarted = resolvePromise;
    });
    const plaid = directPlaidConnector({
      clientId: "client",
      environment: "sandbox",
      fetch: async (input, init) => {
        const path = new URL(String(input)).pathname;
        if (path === "/item/public_token/exchange") {
          return Response.json({ access_token: "canonical-access", item_id: "canonical-item" });
        }
        if (path === "/accounts/get") {
          return Response.json({
            accounts: [
              {
                account_id: "canonical-account-one",
                balances: { current: 100, iso_currency_code: "USD" },
                name: "Canonical one",
                official_name: null,
                subtype: "checking",
                type: "depository",
              },
              {
                account_id: "canonical-account-two",
                balances: { current: 200, iso_currency_code: "USD" },
                name: "Canonical two",
                official_name: null,
                subtype: "savings",
                type: "depository",
              },
            ],
          });
        }
        if (path === "/transactions/sync") {
          const body = JSON.parse(String(init?.body)) as { cursor?: unknown };
          observedCursors.push(body.cursor ?? null);
          providerStarted();
          await providerRelease;
          return Response.json({
            added: [
              {
                account_id: "canonical-account-two",
                amount: 31,
                date: "2026-07-19",
                iso_currency_code: "USD",
                merchant_name: "Sibling item transaction",
                name: "SIBLING ITEM TRANSACTION",
                pending: false,
                personal_finance_category: null,
                transaction_id: "canonical-sibling-transaction",
              },
            ],
            has_more: false,
            modified: [],
            next_cursor: "canonical-final",
            removed: [],
          });
        }
        return Response.json({}, { status: 404 });
      },
      secret: "secret",
    });
    const firstRuntime = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const secondRuntime = createFinanceService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
      plaid,
    });
    const connected = await firstRuntime.exchangePlaidToken(
      {
        intentId: await directIntent(financePrincipal(userId), "canonical-token"),
        institution: "Canonical Bank",
        publicToken: "canonical-token",
      },
      { principal: financePrincipal(userId), requestId: "canonical-connect" },
    );
    const ordered = [...connected].sort((left, right) => left.id.localeCompare(right.id));
    const target = ordered[0];
    const oldest = ordered[1];
    const providerSibling = connected.find((account) => account.name === "Canonical two");
    if (!target || !oldest || !providerSibling)
      throw new Error("Canonical Plaid siblings were not saved.");
    await database.db
      .update(financeAccounts)
      .set({
        lastSyncedAt: new Date("2026-07-19T11:00:00.000Z"),
        nextSyncAt: now,
        syncCursor: "newer-cursor",
        syncState: "stale",
      })
      .where(eq(financeAccounts.id, target.id));
    await database.db
      .update(financeAccounts)
      .set({
        lastSyncedAt: new Date("2026-07-18T11:00:00.000Z"),
        nextSyncAt: now,
        syncCursor: "oldest-cursor",
        syncState: "stale",
      })
      .where(eq(financeAccounts.id, oldest.id));
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    const scope = { type: "target", entityType: "finance_account", id: target.id } as const;
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope,
      status: "running",
      userId,
    });
    const context = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:synchronize",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${runId}:synchronize`,
    };

    const first = firstRuntime.syncPlaidAccount(target.id, context, async () => {}, scope);
    await providerStart;
    await expect(
      secondRuntime.syncPlaidAccount(oldest.id, context, async () => {}, scope),
    ).rejects.toThrow("already synchronizing");
    releaseProvider();
    await expect(first).resolves.toEqual({ changed: 1 });

    expect(observedCursors).toEqual([null]);
    await expect(
      database.db
        .select({ cursor: financeAccounts.syncCursor })
        .from(financeAccounts)
        .where(inArray(financeAccounts.id, [target.id, oldest.id]))
        .orderBy(financeAccounts.id),
    ).resolves.toEqual([{ cursor: "canonical-final" }, { cursor: "canonical-final" }]);
    await expect(
      database.db
        .select({ accountId: financeTransactions.accountId })
        .from(financeTransactions)
        .where(eq(financeTransactions.providerTransactionId, "canonical-sibling-transaction")),
    ).resolves.toEqual([{ accountId: providerSibling.id }]);
  });

  it("fences reconciliation mutations when another runtime takes the maintenance run", async () => {
    const [maintenanceUser] = await database.db
      .insert(users)
      .values({
        displayName: "Maintenance reconciliation fence",
        email: `finance-reconcile-fence-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!maintenanceUser) throw new Error("Maintenance reconciliation user was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const userContext = {
      principal: financePrincipal(maintenanceUser.id),
      requestId: "maintenance-reconciliation-fixture",
    };
    const cash = await service.createAccount(
      { balance: 0, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      userContext,
    );
    const card = await service.createAccount(
      { balance: 0, institution: "Card", kind: "debt", name: "Card", provider: "manual" },
      userContext,
    );
    const outgoing = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 200,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-18",
        direction: "expense",
        merchant: "Card payment",
        notes: null,
      },
      userContext,
    );
    const incoming = await service.createTransaction(
      {
        accountId: card.id,
        amount: 200,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "income",
        merchant: "Payment thank you",
        notes: null,
      },
      userContext,
    );
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider", currencyCode: "USD" })
      .where(inArray(financeTransactions.id, [outgoing.id, incoming.id]));
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: maintenanceUser.id,
    });
    const agentContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:reconcile",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(maintenanceUser.id),
      requestId: `maintenance:${runId}:reconcile`,
    };
    const auditsBefore = await database.db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, agentContext.requestId));

    await expect(
      service.reconcileTransfersForUser(
        maintenanceUser.id,
        { type: "all_outstanding" },
        agentContext,
        async () => {
          await database.db
            .update(workspaceMaintenanceRuns)
            .set({ leaseExpiresAt: new Date(0) })
            .where(eq(workspaceMaintenanceRuns.id, runId));
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ reconciliationStatus: financeTransactions.reconciliationStatus })
        .from(financeTransactions)
        .where(inArray(financeTransactions.id, [outgoing.id, incoming.id]))
        .orderBy(financeTransactions.id),
    ).resolves.toEqual([
      { reconciliationStatus: "not_applicable" },
      { reconciliationStatus: "not_applicable" },
    ]);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, agentContext.requestId)),
    ).resolves.toEqual(auditsBefore);
  });

  it("fences question mutations when a second runtime takes the maintenance run mid-step", async () => {
    const [maintenanceUser] = await database.db
      .insert(users)
      .values({
        displayName: "Maintenance question fence",
        email: `finance-question-fence-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!maintenanceUser) throw new Error("Maintenance question user was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const userContext = {
      principal: financePrincipal(maintenanceUser.id),
      requestId: "maintenance-question-fixture",
    };
    const account = await service.createAccount(
      { balance: 0, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      userContext,
    );
    for (let index = 0; index < 2; index += 1) {
      await service.createTransaction(
        {
          accountId: account.id,
          amount: 42,
          category: null,
          categoryConfidence: null,
          date: "2026-07-18",
          direction: "expense",
          merchant: "Same purchase",
          notes: null,
        },
        { ...userContext, requestId: `${userContext.requestId}:${index}` },
      );
    }
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: maintenanceUser.id,
    });
    const requestId = `maintenance:${runId}:questions`;
    const agentContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:questions",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(maintenanceUser.id),
      requestId,
    };
    let progressCalls = 0;

    await expect(
      service.refreshMaintenanceQuestionsForUser(
        maintenanceUser.id,
        { type: "all_outstanding" },
        agentContext,
        async () => {
          progressCalls += 1;
          if (progressCalls === 2) {
            await database.db
              .update(workspaceMaintenanceRuns)
              .set({ leaseExpiresAt: new Date(0) })
              .where(eq(workspaceMaintenanceRuns.id, runId));
          }
        },
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      database.db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.userId, maintenanceUser.id)),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, requestId)),
    ).resolves.toEqual([]);
  });

  it("publishes challenged connected-provider questions into one canonical Inbox case", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Candidate question owner",
        email: `candidate-question-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Candidate question owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const userContext = {
      principal: financePrincipal(owner.id),
      requestId: "candidate-question-fixture",
    };
    const account = await service.createAccount(
      { balance: 0, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      userContext,
    );
    await database.db
      .update(financeAccounts)
      .set({ provider: "plaid", providerAccountId: "connected-account" })
      .where(eq(financeAccounts.id, account.id));
    const [transaction] = await database.db
      .insert(financeTransactions)
      .values({
        accountId: account.id,
        amount: 6_301,
        direction: "income",
        merchant: "Venmo",
        needsReview: true,
        pending: false,
        providerTransactionId: "provider-venmo-credit",
        transactionDate: "2026-08-20",
        userId: owner.id,
      })
      .returning();
    if (!transaction) throw new Error("Candidate question transaction was not created.");
    const [legacyReview] = await database.db
      .insert(financeReviewCases)
      .values({
        evidence: { clarification: "Friends paid me back for dinner." },
        rationale: "This credit may reimburse a shared meal.",
        reason: "possible_reimbursement",
        resolution: {
          answer: "Friends paid me back for dinner.",
          clarification: "Friends paid me back for dinner.",
          type: "clarify",
        },
        status: "open",
        transactionId: transaction.id,
        userId: owner.id,
      })
      .returning();
    if (!legacyReview) throw new Error("Legacy review case was not created.");
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: owner.id,
    });
    const candidateRevision = `sha256:${"a".repeat(64)}`;
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        revision: candidateRevision,
        runId,
        state: "challenged",
        userId: owner.id,
      })
      .returning();
    if (!candidate) throw new Error("Candidate question packet was not created.");
    const exactPrompt = "Was this Venmo credit repayment for a shared meal?";
    await database.db.insert(financeMaintenanceCandidateItems).values({
      actionKind: "question",
      candidateId: candidate.id,
      disposition: "question",
      expectedRevision: transaction.updatedAt.toISOString(),
      fingerprint: `sha256:${"b".repeat(64)}`,
      ordinal: 0,
      privatePayload: {
        choices: [],
        prompt: exactPrompt,
        reviewCaseId: legacyReview.id,
        reviewReason: "possible_reimbursement",
        transactionId: transaction.id,
        underlyingAction: "reimbursement",
        why: "This credit may reimburse a shared meal.",
      },
      sourceRefs: [
        {
          accountId: account.id,
          provider: "plaid",
          remoteId: "provider-venmo-credit",
          revision: transaction.updatedAt.toISOString(),
          sourceType: "finance_transaction",
        },
      ],
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:challenge_resolve",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(owner.id),
      requestId: `maintenance:${runId}:challenge_resolve`,
    };
    const input = {
      candidateId: candidate.id,
      candidateRevision,
      context: maintenanceContext,
      runId,
      userId: owner.id,
    };

    // The person already explained this one, so projecting it asks nothing.
    await expect(service.projectMaintenanceCandidateQuestionsForUser(input)).resolves.toEqual({
      created: 0,
      reused: 1,
      total: 1,
    });
    await expect(service.projectMaintenanceCandidateQuestionsForUser(input)).resolves.toEqual({
      created: 0,
      reused: 1,
      total: 1,
    });
    const inbox = await service.getFinanceInbox(owner.id);
    expect(inbox.communication.nextQuestion).toBeUndefined();
    expect(inbox.data).toHaveLength(1);
    expect(inbox.data[0]).toMatchObject({
      economicEventId: expect.any(String),
      evidence: { clarification: "Friends paid me back for dinner." },
      id: legacyReview.id,
      prompt: exactPrompt,
      reason: "reimbursement",
      transactionId: transaction.id,
    });
    await expect(
      database.db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, owner.id),
            inArray(financeReviewCases.status, ["open", "deferred"]),
          ),
        ),
    ).resolves.toEqual([{ id: legacyReview.id }]);

    const [category] = await service.listCategories(owner.id);
    if (!category) throw new Error("Default Finance categories were not seeded.");
    const financeContext = await loadFinanceAuthorization({
      db: database.db,
      principal: financePrincipal(owner.id),
      requestId: "candidate-question-answer",
    });
    await database.db.insert(financePeriodReviews).values({
      cutoff: now,
      periodEnd: "2026-08-31",
      periodStart: "2026-08-01",
      report: {},
      runId,
      sourceIds: [],
      status: "completed_with_questions",
      userId: owner.id,
    });
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        leaseClaimId: null,
        leaseExpiresAt: null,
        settledResult: { questions: { created: 1, total: 1 } },
        status: "completed_with_questions",
      })
      .where(eq(workspaceMaintenanceRuns.id, runId));
    const [existingSuccessor] = await database.db
      .insert(workspaceMaintenanceRuns)
      .values({
        domain: "finances",
        leaseClaimId: crypto.randomUUID(),
        leaseExpiresAt: new Date(Date.now() + 60_000),
        rulebookVersion: "rules:v1",
        scope: {
          entityType: "finance_transaction",
          id: crypto.randomUUID(),
          type: "target",
        },
        status: "running",
        userId: owner.id,
      })
      .returning({ id: workspaceMaintenanceRuns.id });
    if (!existingSuccessor) throw new Error("Existing successor run was not created.");
    const [committedSuccessorCandidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({
        revision: `sha256:${"9".repeat(64)}`,
        runId: existingSuccessor.id,
        state: "committed",
        userId: owner.id,
      })
      .returning({ id: financeMaintenanceCandidates.id });
    if (!committedSuccessorCandidate)
      throw new Error("Committed successor candidate was not created.");
    const [pendingSuccessorApproval] = await database.db
      .insert(financeAgentActionReviews)
      .values({
        actionKind: "maintenance_turn",
        fingerprint: `sha256:${"8".repeat(64)}`,
        maintenanceRunId: existingSuccessor.id,
        privatePayload: {},
        requestingAgentId: "successor-agent",
        userId: owner.id,
      })
      .returning({ id: financeAgentActionReviews.id });
    if (!pendingSuccessorApproval) throw new Error("Pending successor approval was not created.");
    await expect(
      service.answerFinanceReview(
        legacyReview.id,
        {
          answer: "Treat this as dining reimbursement context.",
          idempotencyKey: "candidate-question-answer",
          resolution: {
            categoryId: category.id,
            meaning: "Dining reimbursement",
            type: "classify_transaction",
          },
        },
        financeContext,
      ),
    ).resolves.toMatchObject({ outcome: "completed" });
    await expect(service.getFinanceInbox(owner.id)).resolves.toMatchObject({
      data: [],
      outcome: "completed",
    });
    await expect(
      database.db
        .select({ needsReview: financeTransactions.needsReview })
        .from(financeTransactions)
        .where(eq(financeTransactions.id, transaction.id)),
    ).resolves.toEqual([{ needsReview: false }]);
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, candidate.id)),
    ).resolves.toEqual([{ state: "superseded" }]);
    await expect(
      database.db
        .select({ id: workspaceMaintenanceRuns.id, status: workspaceMaintenanceRuns.status })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.userId, owner.id)),
    ).resolves.toEqual(
      expect.arrayContaining([
        { id: runId, status: "completed_with_questions" },
        { id: existingSuccessor.id, status: "failed_terminal" },
        { id: expect.any(String), status: "queued" },
      ]),
    );
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, committedSuccessorCandidate.id)),
    ).resolves.toEqual([{ state: "committed" }]);
    await expect(
      database.db
        .select({ status: financeAgentActionReviews.status })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.id, pendingSuccessorApproval.id)),
    ).resolves.toEqual([{ status: "superseded" }]);
  });

  it("asks at most 25 upkeep questions at a time and fills only the places answers free", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Question limit owner",
        email: `question-limit-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Question limit owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 0, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      { principal: financePrincipal(owner.id), requestId: "question-limit" },
    );
    const transactions = await database.db
      .insert(financeTransactions)
      .values(
        Array.from({ length: 40 }, (_, index) => ({
          accountId: account.id,
          amount: 100 * (index + 1),
          direction: "expense" as const,
          // Names stay distinct after merchant normalization, which drops digits.
          merchant: `Shop ${String.fromCharCode(65 + (index % 26))}${String.fromCharCode(65 + Math.floor(index / 26))}x`,
          needsReview: true,
          pending: false,
          transactionDate: "2026-08-20",
          userId: owner.id,
        })),
      )
      .returning();
    async function startRun(userId: string, transfers = new Map<string, string>()) {
      const runId = crypto.randomUUID();
      const claimId = crypto.randomUUID();
      const candidateRevision = `sha256:${runId.replaceAll("-", "").repeat(2)}`;
      await database.db.insert(workspaceMaintenanceRuns).values({
        domain: "finances",
        id: runId,
        leaseClaimId: claimId,
        leaseExpiresAt: new Date(Date.now() + 60_000),
        rulebookVersion: "rules:v1",
        scope: { type: "all_outstanding" },
        status: "running",
        userId,
      });
      const open = await database.db
        .select()
        .from(financeTransactions)
        .where(
          and(eq(financeTransactions.userId, userId), eq(financeTransactions.needsReview, true)),
        );
      const [candidate] = await database.db
        .insert(financeMaintenanceCandidates)
        .values({
          revision: candidateRevision,
          runId,
          state: "challenged",
          userId,
        })
        .returning();
      if (!candidate) throw new Error("Question limit candidate was not created.");
      await database.db.insert(financeMaintenanceCandidateItems).values(
        open.map((transaction, ordinal) => ({
          actionKind: "question" as const,
          candidateId: candidate.id,
          disposition: "question" as const,
          expectedRevision: transaction.updatedAt.toISOString(),
          fingerprint: `sha256:${ordinal.toString(16).padStart(64, "0")}`,
          ordinal,
          privatePayload: {
            choices: [],
            prompt: "What was this for?",
            reviewCaseId: transfers.get(transaction.id) ?? null,
            reviewReason: transfers.has(transaction.id)
              ? "possible_transfer"
              : "category_ambiguity",
            transactionId: transaction.id,
            underlyingAction: "categorization",
            why: "The category is ambiguous.",
          },
          sourceRefs: [],
        })),
      );
      const project = () =>
        service.projectMaintenanceCandidateQuestionsForUser({
          candidateId: candidate.id,
          candidateRevision,
          context: {
            maintenance: {
              idempotencyKey: "finances:rules:v1:challenge_resolve",
              policy: "approved_rule" as const,
              rulebookVersion: "rules:v1",
              runId,
            },
            maintenanceClaim: { claimId, runId },
            principal: financeAgentPrincipal(userId),
            requestId: `maintenance:${runId}:challenge_resolve`,
          },
          runId,
          userId,
        });
      return { project, runId };
    }
    const asked = () =>
      database.db
        .select()
        .from(financeReviewCases)
        .where(and(eq(financeReviewCases.userId, owner.id), eq(financeReviewCases.status, "open")));

    const first = await startRun(owner.id);
    await expect(first.project()).resolves.toEqual({ created: 25, deferred: 15, total: 25 });
    // A replay of the same run asks nothing more.
    await expect(first.project()).resolves.toEqual({ created: 25, deferred: 15, total: 25 });
    const cases = await asked();
    expect(cases).toHaveLength(25);
    expect(cases.every((row) => row.humanAction.state === "open")).toBe(true);
    // The largest amounts are asked first; the rest keep their review flag for a later run.
    const largest = transactions
      .toSorted((left, right) => right.amount - left.amount)
      .slice(0, 25)
      .map((row) => row.id);
    expect(new Set(cases.map((row) => row.transactionId))).toEqual(new Set(largest));

    const answered = cases.slice(0, 2);
    await database.db
      .update(financeReviewCases)
      .set({ resolvedAt: now, status: "resolved" })
      .where(
        inArray(
          financeReviewCases.id,
          answered.map((row) => row.id),
        ),
      );
    await database.db
      .update(financeTransactions)
      .set({ needsReview: false })
      .where(
        inArray(
          financeTransactions.id,
          answered.map((row) => row.transactionId),
        ),
      );
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({
        leaseClaimId: null,
        leaseExpiresAt: null,
        status: "completed_with_questions",
        updatedAt: sql`now()`,
      })
      .where(eq(workspaceMaintenanceRuns.id, first.runId));
    const second = await startRun(owner.id);
    // Only the two freed places are new. The 23 still waiting are kept, not asked again.
    const filled = { created: 2, deferred: 13, reused: 23, total: 25 };
    await expect(second.project()).resolves.toEqual(filled);
    await expect(second.project()).resolves.toEqual(filled);
    const waiting = await asked();
    expect(waiting).toHaveLength(25);
    const before = new Map(cases.map((row) => [row.id, row]));
    const kept = waiting.filter((row) => before.has(row.id));
    expect(kept).toHaveLength(23);
    for (const row of kept) {
      expect(row.humanAction).toEqual(before.get(row.id)?.humanAction);
      expect(row.actionRevision).toBe(before.get(row.id)?.actionRevision);
    }

    // A transaction already asked about is later flagged as a possible transfer.
    const [flagged] = kept;
    if (!flagged) throw new Error("No question was kept.");
    const [transfer] = await database.db
      .insert(financeReviewCases)
      .values({
        reason: "possible_transfer",
        status: "open",
        transactionId: flagged.transactionId,
        userId: owner.id,
      })
      .returning();
    if (!transfer) throw new Error("Transfer review was not created.");
    const settle = (runId: string) =>
      database.db
        .update(workspaceMaintenanceRuns)
        .set({
          leaseClaimId: null,
          leaseExpiresAt: null,
          status: "completed_with_questions",
          updatedAt: sql`now()`,
        })
        .where(eq(workspaceMaintenanceRuns.id, runId));
    await settle(second.runId);
    const third = await startRun(owner.id, new Map([[flagged.transactionId, transfer.id]]));
    await expect(third.project()).resolves.toEqual({
      created: 0,
      deferred: 13,
      reused: 25,
      total: 25,
    });
    const sameTransaction = (await asked()).filter(
      (row) => row.transactionId === flagged.transactionId,
    );
    expect(sameTransaction).toHaveLength(2);
    expect(sameTransaction.find((row) => row.id === flagged.id)).toMatchObject({
      actionRevision: flagged.actionRevision,
      evidence: { maintenanceRunId: third.runId, prompt: "What was this for?" },
      humanAction: flagged.humanAction,
      reasonCode: "category_ambiguity",
    });
    expect(sameTransaction.find((row) => row.id === transfer.id)?.humanAction.state).toBe("absent");

    // Explaining the kept question before the run resumes does not ask about it a second time.
    await database.db
      .update(financeReviewCases)
      .set({ resolution: { type: "clarify", clarification: "Moved to savings." } })
      .where(eq(financeReviewCases.id, flagged.id));
    await expect(third.project()).resolves.toEqual({
      created: 0,
      deferred: 13,
      reused: 25,
      total: 25,
    });
    expect((await asked()).find((row) => row.id === transfer.id)?.humanAction.state).toBe("absent");

    // A rebuild before the run finishes closes the other questions and asks them under new cases.
    // The earlier run announced them, so they are not news, though the run holding them never ended.
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseClaimId: null, leaseExpiresAt: null, status: "failed_terminal" })
      .where(eq(workspaceMaintenanceRuns.id, third.runId));
    await database.db
      .update(financeReviewCases)
      .set({ resolution: { type: "dismiss" }, resolvedAt: now, status: "resolved" })
      .where(and(eq(financeReviewCases.userId, owner.id), eq(financeReviewCases.status, "open")));
    const rebuilt = await startRun(owner.id);
    await expect(rebuilt.project()).resolves.toEqual({
      created: 0,
      deferred: 13,
      reused: 25,
      total: 25,
    });

    // A run that notified nobody announced nothing, so its questions are still news.
    await database.db
      .update(workspaceMaintenanceRuns)
      .set({ settledResult: { questions: { created: 0, total: 25 } } })
      .where(inArray(workspaceMaintenanceRuns.id, [first.runId, second.runId]));
    await expect(rebuilt.project()).resolves.toEqual({ created: 25, deferred: 13, total: 25 });
  });

  it("rebuilds a challenged question packet when its transaction changes after projection", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Stale candidate question owner",
        email: `stale-candidate-question-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Stale candidate question owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const account = await service.createAccount(
      { balance: 0, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      { principal: financePrincipal(owner.id), requestId: "stale-candidate-question" },
    );
    const [transaction, laterTransaction] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 4_200,
          direction: "expense",
          merchant: "Restaurant",
          needsReview: true,
          pending: false,
          transactionDate: "2026-08-20",
          userId: owner.id,
        },
        {
          accountId: account.id,
          amount: 900,
          direction: "expense",
          merchant: "Coffee shop",
          needsReview: true,
          pending: false,
          transactionDate: "2026-08-21",
          userId: owner.id,
        },
      ])
      .returning();
    if (!transaction || !laterTransaction)
      throw new Error("Stale candidate transactions were not created.");
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: owner.id,
    });
    const candidateRevision = `sha256:${"c".repeat(64)}`;
    const [candidate] = await database.db
      .insert(financeMaintenanceCandidates)
      .values({ revision: candidateRevision, runId, state: "challenged", userId: owner.id })
      .returning();
    if (!candidate) throw new Error("Stale candidate packet was not created.");
    await database.db.insert(financeMaintenanceCandidateItems).values([
      {
        actionKind: "question",
        candidateId: candidate.id,
        disposition: "question",
        expectedRevision: transaction.updatedAt.toISOString(),
        fingerprint: `sha256:${"d".repeat(64)}`,
        ordinal: 0,
        privatePayload: {
          choices: [],
          prompt: "How should this restaurant charge be recorded?",
          reviewCaseId: null,
          reviewReason: "category_ambiguity",
          transactionId: transaction.id,
          underlyingAction: "categorization",
          why: "The category is ambiguous.",
        },
        sourceRefs: [],
      },
      {
        actionKind: "question",
        candidateId: candidate.id,
        disposition: "question",
        expectedRevision: laterTransaction.updatedAt.toISOString(),
        fingerprint: `sha256:${"f".repeat(64)}`,
        ordinal: 1,
        privatePayload: {
          choices: [],
          prompt: "How should this coffee charge be recorded?",
          reviewCaseId: null,
          reviewReason: "merchant_identity",
          transactionId: laterTransaction.id,
          underlyingAction: "categorization",
          why: "The merchant identity is ambiguous.",
        },
        sourceRefs: [],
      },
    ]);
    const input = {
      candidateId: candidate.id,
      candidateRevision,
      context: {
        maintenance: {
          idempotencyKey: "finances:rules:v1:challenge_resolve",
          policy: "approved_rule" as const,
          rulebookVersion: "rules:v1",
          runId,
        },
        maintenanceClaim: { claimId, runId },
        principal: financeAgentPrincipal(owner.id),
        requestId: `maintenance:${runId}:challenge_resolve`,
      },
      runId,
      userId: owner.id,
    };
    await expect(service.projectMaintenanceCandidateQuestionsForUser(input)).resolves.toEqual({
      created: 2,
      total: 2,
    });
    const projectedInbox = await service.getFinanceInbox(owner.id);
    expect(projectedInbox.data).toHaveLength(2);
    expect(projectedInbox.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: "category_ambiguity" }),
        expect.objectContaining({ reason: "merchant_identity" }),
      ]),
    );
    await database.db
      .update(financeTransactions)
      .set({ updatedAt: new Date(now.getTime() + 1_000) })
      .where(eq(financeTransactions.id, laterTransaction.id));
    await expect(service.projectMaintenanceCandidateQuestionsForUser(input)).resolves.toEqual({
      created: 0,
      rebuild: true,
      successorRunId: null,
      total: 0,
    });
    await expect(
      database.db
        .select({ state: financeMaintenanceCandidates.state })
        .from(financeMaintenanceCandidates)
        .where(eq(financeMaintenanceCandidates.id, candidate.id)),
    ).resolves.toEqual([{ state: "superseded" }]);
    await expect(
      database.db
        .select({ status: workspaceMaintenanceRuns.status })
        .from(workspaceMaintenanceRuns)
        .where(eq(workspaceMaintenanceRuns.id, runId)),
    ).resolves.toEqual([{ status: "queued" }]);
    await expect(service.getFinanceInbox(owner.id)).resolves.toMatchObject({ data: [] });
  });

  it("repairs legacy heuristic transfers in bounded resumable claim-fenced slices", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Legacy transfer repair",
      email: `legacy-transfer-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const userContext = { principal: financePrincipal(userId), requestId: "legacy-transfer-setup" };
    const account = await service.createAccount(
      {
        balance: null,
        currencyCode: "USD",
        institution: "SoFi",
        name: "Checking",
        provider: "manual",
      },
      userContext,
    );
    await database.db
      .update(financeAccounts)
      .set({ provider: "plaid", providerAccountId: "legacy-account" })
      .where(eq(financeAccounts.id, account.id));
    await database.db.insert(financeTransactions).values([
      ...Array.from({ length: 205 }, (_, index) => ({
        accountId: account.id,
        amount: 10_000 + index,
        category: "Transfers",
        categorySource: "provider" as const,
        direction: index === 2 ? ("expense" as const) : ("transfer" as const),
        merchant: index === 1 ? "From Checking Vault" : `SoFi Vault Transfer ${index}`,
        needsReview: false,
        pending: false,
        providerCategory:
          index === 0 || index === 1 ? null : index % 2 === 0 ? "TRANSFER_OUT" : "TRANSFER_IN",
        providerCategoryDetailed: index === 0 ? "TRANSFER_IN" : null,
        providerDirection: index % 2 === 0 ? ("expense" as const) : ("income" as const),
        providerTransactionId: `legacy-transfer-${index}`,
        reconciliationStatus: "confirmed" as const,
        transactionDate: "2026-07-01",
        userId,
      })),
      {
        accountId: account.id,
        amount: 20_000,
        category: "Transfers",
        categoryDecidedAt: now,
        categorySource: "user" as const,
        direction: "transfer" as const,
        merchant: "SoFi Vault Human Confirmed",
        needsReview: false,
        pending: false,
        providerCategory: "TRANSFER_OUT",
        providerDirection: "expense" as const,
        providerTransactionId: "legacy-human-confirmed",
        reconciliationStatus: "confirmed" as const,
        transactionDate: "2026-07-01",
        userId,
      },
      {
        accountId: account.id,
        amount: 30_000,
        category: "Transfers",
        categorySource: "rule" as const,
        direction: "transfer" as const,
        merchant: "SoFi Vault Invariant Matched",
        needsReview: false,
        pending: false,
        providerCategory: "TRANSFER_OUT",
        providerDirection: "expense" as const,
        providerTransactionId: "legacy-invariant-matched",
        reconciliationStatus: "matched" as const,
        transactionDate: "2026-07-01",
        transferGroupId: crypto.randomUUID(),
        userId,
      },
      {
        accountId: account.id,
        amount: 40_000,
        category: "Transfers",
        categorySource: "provider" as const,
        direction: "transfer" as const,
        merchant: "SoFi Vault Pending",
        needsReview: false,
        pending: true,
        providerCategory: "TRANSFER_OUT",
        providerDirection: "expense" as const,
        providerTransactionId: "legacy-pending",
        reconciliationStatus: "confirmed" as const,
        transactionDate: "2026-07-01",
        userId,
      },
    ]);
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId,
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:reconcile:legacy-transfer-repair",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${runId}:reconcile`,
    };

    const first = await service.repairHeuristicTransfersForUser(
      userId,
      { type: "all_outstanding" },
      undefined,
      maintenanceContext,
      async () => {},
    );
    expect(first).toMatchObject({ complete: false, inspected: 100 });
    expect(first.repaired).toBeGreaterThan(0);
    const replay = await service.repairHeuristicTransfersForUser(
      userId,
      { type: "all_outstanding" },
      undefined,
      maintenanceContext,
      async () => {},
    );
    expect(replay).toMatchObject({ complete: false, inspected: 100, repaired: 100 });
    expect(replay.nextCursor).not.toBe(first.nextCursor);
    let cursor = replay.nextCursor;
    let repaired = first.repaired + replay.repaired;
    let slices = 2;
    while (cursor) {
      const page = await service.repairHeuristicTransfersForUser(
        userId,
        { type: "all_outstanding" },
        cursor,
        maintenanceContext,
        async () => {},
      );
      repaired += page.repaired;
      slices += 1;
      cursor = page.nextCursor;
    }
    expect({ repaired, slices }).toEqual({ repaired: 206, slices: 3 });
    const rows = await database.db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.userId, userId));
    expect(rows.filter((row) => row.providerTransactionId?.startsWith("legacy-transfer-"))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          direction: expect.stringMatching(/expense|income/),
          needsReview: true,
          reconciliationStatus: "candidate",
          transferGroupId: null,
        }),
      ]),
    );
    expect(
      rows.find((row) => row.providerTransactionId === "legacy-human-confirmed"),
    ).toMatchObject({
      direction: "transfer",
      needsReview: false,
      reconciliationStatus: "confirmed",
    });
    expect(
      rows.find((row) => row.providerTransactionId === "legacy-invariant-matched"),
    ).toMatchObject({ direction: "transfer", needsReview: false, reconciliationStatus: "matched" });
    const pendingRepair = rows.find((row) => row.providerTransactionId === "legacy-pending");
    expect(pendingRepair).toMatchObject({
      direction: "expense",
      needsReview: true,
      pending: true,
      reconciliationStatus: "candidate",
    });
    if (!pendingRepair) throw new Error("The pending repair fixture was not found.");
    await expect(
      database.db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.transactionId, pendingRepair.id)),
    ).resolves.toEqual([]);
    await expect(service.listOverview(userId, "2026-07")).resolves.toMatchObject({
      spendingThisMonth: 10_405.06,
    });
    const repairAudits = await database.db
      .select({ action: auditEvents.action, after: auditEvents.after })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, maintenanceContext.requestId));
    expect(
      repairAudits.filter((row) => row.action === "finance.transfer_heuristic_repaired"),
    ).toHaveLength(206);
    expect(repairAudits.filter((row) => row.action === "finance.review_queued")).toHaveLength(205);
    expect(repairAudits[0]?.after).toMatchObject({
      maintenance: maintenanceContext.maintenance,
      source: { provider: "plaid", sourceType: "finance_transaction" },
    });
    await expect(
      service.summarizeMaintenanceEffectsForRun(userId, maintenanceContext.maintenance.runId),
    ).resolves.toMatchObject({ heuristicTransfersRepaired: 206, questions: 205 });
    await database.db
      .update(financeTransactions)
      .set({ pending: false, updatedAt: new Date(now.getTime() + 1_000) })
      .where(eq(financeTransactions.id, pendingRepair.id));
    await expect(
      service.reconcileTransfersForUser(
        userId,
        { type: "target", entityType: "finance_transaction", id: pendingRepair.id },
        maintenanceContext,
      ),
    ).resolves.toEqual({ paired: 0, transfers: 0 });
    await expect(
      database.db
        .select({ reason: financeReviewCases.reason })
        .from(financeReviewCases)
        .where(eq(financeReviewCases.transactionId, pendingRepair.id)),
    ).resolves.toEqual([{ reason: "possible_transfer" }]);
    await expect(
      service.repairHeuristicTransfersForUser(
        userId,
        { type: "all_outstanding" },
        undefined,
        maintenanceContext,
        async () => {},
      ),
    ).resolves.toEqual({ complete: true, inspected: 0, nextCursor: null, repaired: 0 });
    const repairedTransaction = rows.find(
      (row) => row.providerTransactionId === "legacy-transfer-0",
    );
    if (!repairedTransaction) throw new Error("The repaired transfer fixture was not found.");
    const [repairedReview] = await database.db
      .select({ id: financeReviewCases.id })
      .from(financeReviewCases)
      .where(eq(financeReviewCases.transactionId, repairedTransaction.id));
    if (!repairedReview) throw new Error("The repaired transfer review fixture was not found.");
    for (const scope of [
      { end: "2026-07-31", start: "2026-07-01", type: "window" as const },
      { entityType: "finance_account" as const, id: account.id, type: "target" as const },
      {
        entityType: "finance_transaction" as const,
        id: repairedTransaction.id,
        type: "target" as const,
      },
      {
        entityType: "finance_review_case" as const,
        id: repairedReview.id,
        type: "target" as const,
      },
    ]) {
      await expect(
        service.repairHeuristicTransfersForUser(
          userId,
          scope,
          undefined,
          maintenanceContext,
          async () => {},
        ),
      ).resolves.toEqual({ complete: true, inspected: 0, nextCursor: null, repaired: 0 });
    }
    const manualOnlyUserId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: manualOnlyUserId,
      displayName: "Manual repair noop",
      email: `manual-repair-${manualOnlyUserId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    await service.createAccount(
      { balance: null, institution: "Cash", name: "Wallet", provider: "manual" },
      { principal: financePrincipal(manualOnlyUserId), requestId: "manual-repair-setup" },
    );
    const manualRunId = crypto.randomUUID();
    const manualClaimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: manualRunId,
      leaseClaimId: manualClaimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "all_outstanding" },
      status: "running",
      userId: manualOnlyUserId,
    });
    await expect(
      service.repairHeuristicTransfersForUser(
        manualOnlyUserId,
        { type: "all_outstanding" },
        undefined,
        {
          ...maintenanceContext,
          maintenance: { ...maintenanceContext.maintenance, runId: manualRunId },
          maintenanceClaim: { claimId: manualClaimId, runId: manualRunId },
          principal: financeAgentPrincipal(manualOnlyUserId),
          requestId: `maintenance:${manualRunId}:reconcile`,
        },
        async () => {},
      ),
    ).resolves.toEqual({ complete: true, inspected: 0, nextCursor: null, repaired: 0 });
  });

  it("counts only newly created maintenance questions when an existing review is refreshed", async () => {
    const userId = crypto.randomUUID();
    await database.db.insert(users).values({
      id: userId,
      displayName: "Existing question refresh",
      email: `existing-question-${userId}@example.com`,
      passwordHash: "unused",
      planningTimezone: "UTC",
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    const userContext = {
      principal: financePrincipal(userId),
      requestId: "existing-question-fixture",
    };
    const account = await service.createAccount(
      { balance: 0, institution: "Cash", kind: "cash", name: "Wallet", provider: "manual" },
      userContext,
    );
    const item = await service.createTransaction(
      {
        accountId: account.id,
        amount: 17,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Unfamiliar purchase",
        notes: null,
      },
      userContext,
    );
    await database.db.insert(financeReviewCases).values({
      rationale: "An older review rationale.",
      reason: "one_time",
      status: "open",
      transactionId: item.id,
      userId,
    });
    const runId = crypto.randomUUID();
    const claimId = crypto.randomUUID();
    await database.db.insert(workspaceMaintenanceRuns).values({
      domain: "finances",
      id: runId,
      leaseClaimId: claimId,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      rulebookVersion: "rules:v1",
      scope: { type: "target", entityType: "finance_transaction", id: item.id },
      status: "running",
      userId,
    });
    const maintenanceContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:questions",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId,
      },
      maintenanceClaim: { claimId, runId },
      principal: financeAgentPrincipal(userId),
      requestId: `maintenance:${runId}:questions`,
    };

    await expect(
      service.refreshMaintenanceQuestionsForUser(
        userId,
        { type: "target", entityType: "finance_transaction", id: item.id },
        maintenanceContext,
      ),
    ).resolves.toEqual({ created: 0, total: 1 });
    await expect(
      database.db
        .select({ before: auditEvents.before })
        .from(auditEvents)
        .where(
          and(
            eq(auditEvents.requestId, maintenanceContext.requestId),
            eq(auditEvents.action, "finance.review_queued"),
          ),
        ),
    ).resolves.toEqual([{ before: expect.objectContaining({ id: expect.any(String) }) }]);
    await expect(service.summarizeMaintenanceEffectsForRun(userId, runId)).resolves.toMatchObject({
      questions: 0,
    });
  });

  it("bounds maintenance proposals and keeps ambiguous transfer matches as questions", async () => {
    const [maintenanceUser] = await database.db
      .insert(users)
      .values({
        displayName: "Maintenance operations",
        email: `finance-operations-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!maintenanceUser) throw new Error("Maintenance operations user was not created.");
    let maintenanceNow = now;
    const service = createFinanceService({ db: database.db, now: () => maintenanceNow });
    const context = {
      principal: financePrincipal(maintenanceUser.id),
      requestId: "maintenance-operations",
    };
    const agentContext = {
      maintenance: {
        idempotencyKey: "finances:rules:v1:maintenance-test",
        policy: "approved_rule" as const,
        rulebookVersion: "rules:v1",
        runId: "11111111-1111-4111-8111-111111111111",
      },
      principal: financeAgentPrincipal(maintenanceUser.id),
      requestId: "maintenance:11111111-1111-4111-8111-111111111111:maintenance-test",
    };
    const cash = await service.createAccount(
      { balance: 1_000, institution: "Bank", kind: "cash", name: "Checking", provider: "manual" },
      context,
    );
    const debtOne = await service.createAccount(
      { balance: -200, institution: "Card", kind: "debt", name: "Card one", provider: "manual" },
      context,
    );
    const debtTwo = await service.createAccount(
      { balance: -100, institution: "Card", kind: "debt", name: "Card two", provider: "manual" },
      context,
    );
    const foreignAccount = await service.createAccount(
      { balance: 10, institution: "Elsewhere", name: "Foreign", provider: "manual" },
      { principal: financePrincipal(userId), requestId: "maintenance-foreign-account" },
    );
    for (const id of [crypto.randomUUID(), foreignAccount.id]) {
      await expect(
        service.reconcileTransfersForUser(maintenanceUser.id, {
          type: "target",
          entityType: "finance_account",
          id,
        }),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        service.refreshMaintenanceQuestionsForUser(maintenanceUser.id, {
          type: "target",
          entityType: "finance_account",
          id,
        }),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    const pending = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 10,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Whole Foods",
        notes: null,
      },
      context,
    );
    const rentRuleCandidate = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 1_500,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Lee Tackman",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({
        category: null,
        categoryConfidence: null,
        categoryDecidedAt: null,
        categoryId: null,
        categorySource: null,
        needsReview: true,
      })
      .where(eq(financeTransactions.id, rentRuleCandidate.id));
    await database.db
      .update(financeTransactions)
      .set({
        category: null,
        categoryConfidence: null,
        categoryId: null,
        categorySource: null,
        needsReview: true,
        pending: true,
      })
      .where(eq(financeTransactions.id, pending.id));

    const page = await service.proposeOutstandingCategorizations(maintenanceUser.id, {
      type: "window",
      start: "2026-07-19",
      end: "2026-07-19",
    });
    expect(page.items.length).toBeLessThanOrEqual(50);
    expect(page.items.every((item) => item.transaction.date === "2026-07-19")).toBe(true);
    const pendingProposal = page.items.find((item) => item.transaction.id === pending.id);
    if (!pendingProposal?.suggestedCategory) {
      throw new Error("Pending categorization proposal was not prepared.");
    }
    const pendingDecision = {
      categoryId: pendingProposal.suggestedCategory.id,
      confidence: pendingProposal.confidence,
      expectedTransactionUpdatedAt: pendingProposal.transaction.updatedAt,
      learnMerchant: "never" as const,
      rationale: pendingProposal.rationale,
      transactionId: pending.id,
    };
    await expect(
      service.applyApprovedRules(
        { decisions: [] },
        { principal: financePrincipal(maintenanceUser.id), requestId: "maintenance-rule-human" },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.applyApprovedRules(
        { decisions: [{ ...pendingDecision, learnMerchant: "always" }] },
        agentContext,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.applyApprovedRules({ decisions: [pendingDecision] }, agentContext),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.applyApprovedOneOffs(
        {
          decisions: [
            {
              categoryId: pendingProposal.suggestedCategory.id,
              confidence: pendingProposal.confidence,
              expectedTransactionUpdatedAt: pendingProposal.transaction.updatedAt,
              learnMerchant: "never",
              rationale: pendingProposal.rationale,
              transactionId: pending.id,
            },
          ],
        },
        agentContext,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });

    const outgoing = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 125,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-18",
        direction: "expense",
        merchant: "CARD PAYMENT",
        notes: null,
      },
      context,
    );
    const incomingOne = await service.createTransaction(
      {
        accountId: debtOne.id,
        amount: 125,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "income",
        merchant: "CARD PAYMENT",
        notes: null,
      },
      context,
    );
    const incomingTwo = await service.createTransaction(
      {
        accountId: debtTwo.id,
        amount: 125,
        category: "LOAN_PAYMENTS",
        categoryConfidence: null,
        date: "2026-07-20",
        direction: "income",
        merchant: "CARD PAYMENT",
        notes: null,
      },
      context,
    );
    await database.db
      .update(financeTransactions)
      .set({ categoryDecidedAt: null, categorySource: "provider", currencyCode: "USD" })
      .where(inArray(financeTransactions.id, [outgoing.id, incomingOne.id, incomingTwo.id]));

    await expect(
      service.reconcileTransfersForUser(
        maintenanceUser.id,
        { type: "all_outstanding" },
        agentContext,
      ),
    ).resolves.toEqual({ paired: 0, transfers: 0 });
    const ambiguous = await database.db
      .select({
        id: financeReviewCases.id,
        reason: financeReviewCases.reason,
        transactionId: financeReviewCases.transactionId,
        updatedAt: financeReviewCases.updatedAt,
      })
      .from(financeReviewCases)
      .where(
        and(
          eq(financeReviewCases.userId, maintenanceUser.id),
          eq(financeReviewCases.status, "open"),
        ),
      );
    expect(ambiguous.some((review) => review.reason === "possible_transfer")).toBe(true);
    const ambiguousTransactions = await database.db
      .select({ id: financeTransactions.id, updatedAt: financeTransactions.updatedAt })
      .from(financeTransactions)
      .where(inArray(financeTransactions.id, [outgoing.id, incomingOne.id, incomingTwo.id]))
      .orderBy(financeTransactions.id);
    const transferReview = ambiguous.find(
      (review) => review.reason === "possible_transfer" && review.transactionId === outgoing.id,
    );
    if (!transferReview) throw new Error("The outgoing transfer question was not created.");
    const targetTransactionPage = await service.proposeOutstandingCategorizations(
      maintenanceUser.id,
      { type: "target", entityType: "finance_transaction", id: outgoing.id },
    );
    expect(targetTransactionPage.items).toHaveLength(1);
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_review_case",
        id: transferReview.id,
      }),
    ).resolves.toMatchObject({ items: [{ transaction: { id: outgoing.id } }] });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_account",
        id: cash.id,
      }),
    ).resolves.toMatchObject({ items: expect.any(Array) });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_account",
        id: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_budget",
        id: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.applyApprovedOneOffs(
        { decisions: [] },
        { principal: financePrincipal(maintenanceUser.id), requestId: "maintenance-human" },
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.applyApprovedOneOffs(
        {
          decisions: [
            {
              categoryId:
                targetTransactionPage.items[0]?.suggestedCategory?.id ?? crypto.randomUUID(),
              confidence: targetTransactionPage.items[0]?.confidence ?? 1,
              expectedTransactionUpdatedAt:
                targetTransactionPage.items[0]?.transaction.updatedAt ?? outgoing.updatedAt,
              learnMerchant: "always",
              rationale: "Maintenance must not create a durable rule.",
              transactionId: outgoing.id,
            },
          ],
        },
        agentContext,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const targetProposal = targetTransactionPage.items[0];
    if (!targetProposal?.suggestedCategory) {
      throw new Error("The protected transfer proposal was not prepared.");
    }
    const protectedTransferDecision = {
      categoryId: targetProposal.suggestedCategory.id,
      confidence: targetProposal.confidence,
      expectedTransactionUpdatedAt: targetProposal.transaction.updatedAt,
      learnMerchant: "never" as const,
      rationale: targetProposal.rationale,
      transactionId: outgoing.id,
    };
    await expect(
      service.applyApprovedRules({ decisions: [protectedTransferDecision] }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.applyApprovedOneOffs(
        {
          decisions: [
            {
              categoryId: targetProposal.suggestedCategory.id,
              confidence: targetProposal.confidence,
              expectedTransactionUpdatedAt: targetProposal.transaction.updatedAt,
              learnMerchant: "never",
              rationale: targetProposal.rationale,
              transactionId: outgoing.id,
            },
          ],
        },
        agentContext,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.refreshMaintenanceQuestionsForUser(maintenanceUser.id, {
        type: "target",
        entityType: "finance_review_case",
        id: transferReview.id,
      }),
    ).resolves.toMatchObject({ created: 0, total: 1 });
    maintenanceNow = new Date(now.getTime() + 60_000);
    const auditCountBeforeReplay = (
      await database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, agentContext.requestId))
    ).length;
    await service.reconcileTransfersForUser(
      maintenanceUser.id,
      { type: "all_outstanding" },
      agentContext,
    );
    await expect(
      database.db
        .select({
          id: financeReviewCases.id,
          reason: financeReviewCases.reason,
          transactionId: financeReviewCases.transactionId,
          updatedAt: financeReviewCases.updatedAt,
        })
        .from(financeReviewCases)
        .where(
          and(
            eq(financeReviewCases.userId, maintenanceUser.id),
            eq(financeReviewCases.status, "open"),
          ),
        )
        .orderBy(financeReviewCases.id),
    ).resolves.toEqual(ambiguous.toSorted((left, right) => left.id.localeCompare(right.id)));
    await expect(
      database.db
        .select({ id: financeTransactions.id, updatedAt: financeTransactions.updatedAt })
        .from(financeTransactions)
        .where(inArray(financeTransactions.id, [outgoing.id, incomingOne.id, incomingTwo.id]))
        .orderBy(financeTransactions.id),
    ).resolves.toEqual(ambiguousTransactions);
    await expect(
      database.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(eq(auditEvents.requestId, agentContext.requestId)),
    ).resolves.toHaveLength(auditCountBeforeReplay);

    await database.db.delete(financeTransactions).where(eq(financeTransactions.id, incomingTwo.id));
    await expect(
      service.reconcileTransfersForUser(
        maintenanceUser.id,
        { type: "all_outstanding" },
        agentContext,
      ),
    ).resolves.toEqual({ paired: 0, transfers: 0 });
    const matched = await database.db
      .select({ transferGroupId: financeTransactions.transferGroupId })
      .from(financeTransactions)
      .where(inArray(financeTransactions.id, [outgoing.id, incomingOne.id]));
    expect(matched[0]?.transferGroupId).toBeNull();
    expect(matched[1]?.transferGroupId).toBe(matched[0]?.transferGroupId);
    await expect(
      service.applyApprovedRules({ decisions: [protectedTransferDecision] }, agentContext),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_transaction",
        id: outgoing.id,
      }),
    ).resolves.toMatchObject({ items: [{ transaction: { id: outgoing.id } }] });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_review_case",
        id: transferReview.id,
      }),
    ).resolves.toMatchObject({ items: [{ transaction: { id: outgoing.id } }] });
    await expect(
      service.proposeOutstandingCategorizations(maintenanceUser.id, {
        type: "target",
        entityType: "finance_review_case",
        id: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.reconcileTransfersForUser(maintenanceUser.id, {
        type: "target",
        entityType: "finance_budget",
        id: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.refreshMaintenanceQuestionsForUser(maintenanceUser.id, {
        type: "target",
        entityType: "finance_budget",
        id: crypto.randomUUID(),
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      database.db
        .select({ entityId: auditEvents.entityId })
        .from(auditEvents)
        .where(eq(auditEvents.action, "finance.transfer_reconciled")),
    ).resolves.toEqual([]);
    await expect(
      database.db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(
          and(
            inArray(financeReviewCases.transactionId, [outgoing.id, incomingOne.id]),
            eq(financeReviewCases.status, "open"),
          ),
        ),
    ).resolves.toHaveLength(2);

    const duplicateOne = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 42,
        category: null,
        categoryConfidence: null,
        date: "2026-07-21",
        direction: "expense",
        merchant: "Unclear duplicate merchant",
        notes: null,
      },
      context,
    );
    const duplicateTwo = await service.createTransaction(
      {
        accountId: cash.id,
        amount: 42,
        category: null,
        categoryConfidence: null,
        date: "2026-07-21",
        direction: "expense",
        merchant: "Unclear duplicate merchant",
        notes: null,
      },
      context,
    );
    const firstQuestionRefresh = await service.refreshMaintenanceQuestionsForUser(
      maintenanceUser.id,
      { type: "window", start: "2026-07-21", end: "2026-07-21" },
      agentContext,
    );
    expect(firstQuestionRefresh.created).toBe(1);
    const duplicateReviews = await database.db
      .select({ id: financeReviewCases.id, reason: financeReviewCases.reason })
      .from(financeReviewCases)
      .where(
        and(
          inArray(financeReviewCases.transactionId, [duplicateOne.id, duplicateTwo.id]),
          eq(financeReviewCases.status, "open"),
        ),
      );
    expect(duplicateReviews).toEqual([expect.objectContaining({ reason: "possible_duplicate" })]);
    maintenanceNow = new Date(now.getTime() + 120_000);
    await expect(
      service.refreshMaintenanceQuestionsForUser(
        maintenanceUser.id,
        {
          type: "window",
          start: "2026-07-21",
          end: "2026-07-21",
        },
        agentContext,
      ),
    ).resolves.toMatchObject({ created: 0, total: 1 });
    await expect(
      database.db
        .select({ id: financeReviewCases.id, reason: financeReviewCases.reason })
        .from(financeReviewCases)
        .where(
          and(
            inArray(financeReviewCases.transactionId, [duplicateOne.id, duplicateTwo.id]),
            eq(financeReviewCases.status, "open"),
          ),
        ),
    ).resolves.toEqual(duplicateReviews);
    await expect(
      service.refreshMaintenanceQuestionsForUser(
        maintenanceUser.id,
        { type: "target", entityType: "finance_account", id: cash.id },
        agentContext,
      ),
    ).resolves.toMatchObject({ total: expect.any(Number) });
    await expect(
      service.refreshMaintenanceQuestionsForUser(
        maintenanceUser.id,
        { type: "target", entityType: "finance_transaction", id: duplicateOne.id },
        agentContext,
      ),
    ).resolves.toMatchObject({ total: expect.any(Number) });
    const attributedAudits = await database.db
      .select({
        action: auditEvents.action,
        after: auditEvents.after,
        entityId: auditEvents.entityId,
      })
      .from(auditEvents)
      .where(eq(auditEvents.requestId, agentContext.requestId));
    expect(attributedAudits.some((audit) => audit.action === "finance.rent_rule_applied")).toBe(
      false,
    );
    expect(attributedAudits.map((audit) => audit.action)).toEqual(
      expect.arrayContaining(["finance.review_queued", "finance.transfer_candidate_queued"]),
    );
    for (const audit of attributedAudits) {
      expect(audit.after).toMatchObject({
        maintenance: agentContext.maintenance,
        source: { revision: expect.any(String), sourceType: "finance_transaction" },
      });
    }
    const attributedQuestionCount = new Set(
      attributedAudits
        .filter((audit) => audit.action === "finance.review_queued")
        .map((audit) => audit.entityId),
    ).size;
    expect(attributedQuestionCount).toBeGreaterThanOrEqual(4);
    await expect(
      service.summarizeMaintenanceEffectsForRun(maintenanceUser.id, agentContext.maintenance.runId),
    ).resolves.toEqual({
      categorizations: 0,
      duplicateActions: 0,
      heuristicTransfersRepaired: 0,
      questionStepCreations: 0,
      questions: attributedQuestionCount,
      transfers: 0,
    });
    for (const action of ["finance.review_queued", "finance.transfer_candidate_queued"]) {
      const original = attributedAudits.find((audit) => audit.action === action);
      if (!original) throw new Error(`Missing ${action} audit fixture.`);
      const [fullAudit] = await database.db
        .select()
        .from(auditEvents)
        .where(
          and(eq(auditEvents.requestId, agentContext.requestId), eq(auditEvents.action, action)),
        )
        .limit(1);
      if (!fullAudit) throw new Error(`Missing ${action} audit row.`);
      await database.db.insert(auditEvents).values({
        action: fullAudit.action,
        actorId: fullAudit.actorId,
        actorType: fullAudit.actorType,
        after: fullAudit.after,
        before: fullAudit.before,
        entityId: fullAudit.entityId,
        entityType: fullAudit.entityType,
        requestId: fullAudit.requestId,
        userId: fullAudit.userId,
      });
    }
    await expect(
      service.summarizeMaintenanceEffectsForRun(maintenanceUser.id, agentContext.maintenance.runId),
    ).resolves.toEqual({
      categorizations: 0,
      duplicateActions: 2,
      heuristicTransfersRepaired: 0,
      questionStepCreations: 0,
      questions: attributedQuestionCount,
      transfers: 0,
    });
  });

  it("queues only evidence-backed reimbursement anomalies and ambiguous credit questions", async () => {
    const [anomalyUser] = await database.db
      .insert(users)
      .values({
        displayName: "Anomaly questions",
        email: "anomaly-questions@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!anomalyUser) throw new Error("Anomaly user was not created.");
    const [account] = await database.db
      .insert(financeAccounts)
      .values({
        institution: "Test",
        name: "Checking",
        provider: "manual",
        status: "manual",
        userId: anomalyUser.id,
        currencyCode: "USD",
      })
      .returning();
    if (!account) throw new Error("Anomaly account was not created.");
    const dinnerRows = [42, 44, 45, 45, 46].map((amount, index) => ({
      accountId: account.id,
      amount: amount * 100,
      category: "Dining",
      direction: "expense" as const,
      merchant: "Dinner House",
      needsReview: false,
      pending: false,
      transactionDate: `2026-0${index + 1}-10`,
      userId: anomalyUser.id,
    }));
    await database.db.insert(financeTransactions).values(dinnerRows);
    const [largeDinner, normalDinner, salary, venmo] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 31_000,
          category: "Dining",
          direction: "expense",
          merchant: "Dinner House",
          needsReview: false,
          pending: false,
          transactionDate: "2026-07-18",
          userId: anomalyUser.id,
        },
        {
          accountId: account.id,
          amount: 4_500,
          category: "Dining",
          direction: "expense",
          merchant: "Dinner House",
          needsReview: false,
          pending: false,
          transactionDate: "2026-07-19",
          userId: anomalyUser.id,
        },
        {
          accountId: account.id,
          amount: 250_000,
          category: "INCOME",
          direction: "income",
          merchant: "Payroll ACME",
          needsReview: false,
          pending: false,
          transactionDate: "2026-07-19",
          userId: anomalyUser.id,
        },
        {
          accountId: account.id,
          amount: 22_000,
          category: "OTHER",
          direction: "income",
          merchant: "Venmo repayment",
          needsReview: false,
          pending: false,
          transactionDate: "2026-07-19",
          userId: anomalyUser.id,
        },
      ])
      .returning();
    if (!largeDinner || !normalDinner || !salary || !venmo)
      throw new Error("Anomaly transactions failed.");
    const [category] = await database.db
      .insert(financeCategories)
      .values({
        group: "Spending",
        name: "Dining",
        slug: `dining-${anomalyUser.id}`,
        userId: anomalyUser.id,
      })
      .returning();
    if (!category) throw new Error("Anomaly category was not created.");
    const [allocation] = await database.db
      .insert(financeTransactionAllocations)
      .values({
        allocationOrder: 0,
        amount: 22_000,
        categoryId: category.id,
        transactionId: largeDinner.id,
        treatment: "reimbursable",
        userId: anomalyUser.id,
      })
      .returning();
    if (!allocation) throw new Error("Anomaly allocation was not created.");
    await database.db.insert(financeReimbursements).values({
      allocationId: allocation.id,
      evidence: {
        sourceRefs: [
          {
            accountId: account.id,
            provider: "local",
            remoteId: largeDinner.id,
            revision: largeDinner.updatedAt.toISOString(),
            sourceType: "finance_transaction",
          },
        ],
        summary: "Dinner receipt",
      },
      expectedAmount: 22_000,
      payer: "Alex",
      rationale: "Alex owes their share",
      createdAt: now,
      userId: anomalyUser.id,
    });
    const service = createFinanceService({ db: database.db, now: () => now });
    await expect(
      service.refreshMaintenanceQuestionsForUser(anomalyUser.id, { type: "all_outstanding" }),
    ).resolves.toMatchObject({ created: 0 });
    await expect(
      database.db
        .select({
          actionKind: financeAgentActionReviews.actionKind,
          privatePayload: financeAgentActionReviews.privatePayload,
        })
        .from(financeAgentActionReviews)
        .where(eq(financeAgentActionReviews.userId, anomalyUser.id)),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actionKind: "question",
          privatePayload: expect.objectContaining({ candidate: expect.any(Object) }),
        }),
      ]),
    );
    const maintenanceQuestions = await database.db
      .select({ privatePayload: financeAgentActionReviews.privatePayload })
      .from(financeAgentActionReviews)
      .where(eq(financeAgentActionReviews.userId, anomalyUser.id));
    expect(
      maintenanceQuestions.some((row) => {
        const payload = row.privatePayload as { candidate?: { transactionId?: unknown } };
        return payload.candidate?.transactionId === largeDinner.id;
      }),
    ).toBe(false);
    await expect(
      database.db
        .select({ id: financeReimbursements.id })
        .from(financeReimbursements)
        .where(eq(financeReimbursements.allocationId, allocation.id)),
    ).resolves.toHaveLength(1);
    await expect(
      database.db
        .select({ id: financeReviewCases.id })
        .from(financeReviewCases)
        .where(
          and(eq(financeReviewCases.userId, anomalyUser.id), eq(financeReviewCases.status, "open")),
        ),
    ).resolves.toEqual([]);
  });

  it("replays an earlier exact credit match after a later match advances the case revision", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Replay reimbursement",
        email: `replay-reimbursement-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Replay owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "reimbursement-replay" };
    const [category] = await service.listCategories(owner.id);
    if (!category) throw new Error("Replay category was not created.");
    const account = await service.createAccount(
      {
        balance: 500,
        institution: "Local",
        name: "Replay",
        provider: "manual",
        currencyCode: "USD",
      },
      context,
    );
    const expense = await service.createTransaction(
      {
        accountId: account.id,
        amount: 220,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Shared expense",
        notes: null,
      },
      context,
    );
    await service.setTransactionBreakdown(
      expense.id,
      {
        allocations: [
          { amount: 220, categoryId: category.id, rationale: "Shared", treatment: "reimbursable" },
        ],
        expectedTransactionUpdatedAt: expense.updatedAt,
        rationale: "Shared expense.",
      },
      context,
    );
    const [allocation] = await database.db
      .select()
      .from(financeTransactionAllocations)
      .where(
        and(
          eq(financeTransactionAllocations.transactionId, expense.id),
          eq(financeTransactionAllocations.state, "active"),
        ),
      );
    if (!allocation) throw new Error("Replay allocation was not created.");
    const reimbursement = await service.reconcileReimbursement(
      {
        allocationId: allocation.id,
        dueDate: null,
        evidence: { sourceRefs: [], summary: "Receipt" },
        expectedAmount: 220,
        operation: "create",
        payer: "Alex",
        rationale: "Shared expense.",
      },
      context,
    );
    const [firstCredit, secondCredit] = await database.db
      .insert(financeTransactions)
      .values([
        {
          accountId: account.id,
          amount: 10_000,
          direction: "income",
          merchant: "Alex first",
          transactionDate: "2026-07-20",
          userId: owner.id,
        },
        {
          accountId: account.id,
          amount: 12_000,
          direction: "income",
          merchant: "Alex second",
          transactionDate: "2026-07-21",
          userId: owner.id,
        },
      ])
      .returning();
    if (!firstCredit || !secondCredit) throw new Error("Replay credits were not created.");
    const first = {
      amount: 100,
      creditTransactionId: firstCredit.id,
      evidence: { sourceRefs: [], summary: "First transfer" },
      expectedRevision: reimbursement.revision,
      operation: "match_credit" as const,
      rationale: "First transfer.",
      reimbursementId: reimbursement.id,
    };
    await service.reconcileReimbursement(first, context);
    const [afterFirst] = await database.db
      .select()
      .from(financeReimbursements)
      .where(eq(financeReimbursements.id, reimbursement.id));
    if (!afterFirst) throw new Error("First match was not persisted.");
    await service.reconcileReimbursement(
      {
        ...first,
        amount: 120,
        creditTransactionId: secondCredit.id,
        evidence: { sourceRefs: [], summary: "Second transfer" },
        expectedRevision: afterFirst.revision,
        rationale: "Second transfer.",
      },
      context,
    );
    await expect(service.reconcileReimbursement(first, context)).resolves.toMatchObject({
      receivedAmount: 220,
      status: "received",
    });
  });

  it("returns bounded not-found outcomes for missing owned Finance resources", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Missing Finance resources",
        email: `missing-finance-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Missing-resource owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "missing-finance" };
    const missingId = crypto.randomUUID();
    const failures = [
      service.updateMerchant(missingId, { displayName: "Missing" }, context),
      service.mergeMerchants(
        {
          rationale: "Missing merchants.",
          sourceMerchantId: missingId,
          targetMerchantId: missingId,
        },
        context,
      ),
      service.updateIncomeStream(missingId, { expectedRevision: 1, status: "paused" }, context),
      service.updateRecurringObligation(
        missingId,
        { expectedRevision: 1, status: "paused" },
        context,
      ),
      service.resolveAlert(missingId, { action: "resolve", rationale: null }, context),
      service.resolveReview(
        missingId,
        {
          action: "defer",
          expectedTransactionUpdatedAt: now.toISOString(),
          learnMerchant: "never",
          rationale: null,
        },
        context,
      ),
      service.getMaintenanceCandidate(owner.id, missingId),
      service.listMaintenanceCandidateItems(owner.id, missingId),
      service.beginMaintenanceCandidatePreparation({ runId: missingId, userId: owner.id }),
      service.finalizeMaintenanceCandidatePreparation({ runId: missingId, userId: owner.id }),
      service.deleteAccount(missingId, context),
      service.syncPlaidAccount(missingId, context),
      service.setTransactionBreakdown(
        missingId,
        {
          allocations: [
            {
              amount: 1,
              categoryId: missingId,
              rationale: "Missing transaction.",
              treatment: "personal",
            },
          ],
          expectedTransactionUpdatedAt: now.toISOString(),
          rationale: "Missing transaction.",
        },
        context,
      ),
      service.updateTransaction(missingId, { notes: "Missing" }, context),
    ];

    const outcomes = await Promise.allSettled(failures);

    expect(outcomes).toHaveLength(failures.length);
    expect(outcomes.every((outcome) => outcome.status === "rejected")).toBe(true);
  });

  it("summarizes every account kind and preserves explicit no-op cashflow decisions", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Finance summary branches",
        email: `finance-summary-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Finance summary owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const executionPolicy = createExecutionPolicyService({ db: database.db, now: () => now });
    const context = { principal: financePrincipal(owner.id), requestId: "finance-summary" };
    const accounts = await Promise.all([
      service.createAccount(
        {
          balance: 1000,
          institution: "Bank",
          kind: "cash",
          name: "Cash",
          currencyCode: "USD",
          provider: "manual",
        },
        context,
      ),
      service.createAccount(
        {
          balance: -250,
          institution: "Bank",
          kind: "debt",
          name: "Card",
          currencyCode: "USD",
          provider: "manual",
        },
        context,
      ),
      service.createAccount(
        {
          balance: 500,
          institution: "Broker",
          kind: "investment",
          name: "Fund",
          currencyCode: "USD",
          provider: "manual",
        },
        context,
      ),
      service.createAccount(
        {
          balance: 75,
          institution: "Home",
          kind: "other",
          name: "Asset",
          currencyCode: "USD",
          provider: "manual",
        },
        context,
      ),
      service.createAccount(
        {
          balance: null,
          institution: "Wallet",
          kind: "cash",
          name: "Unknown",
          currencyCode: "USD",
          provider: "manual",
        },
        context,
      ),
    ]);
    const [cashAccount] = accounts;
    if (!cashAccount) throw new Error("Cash account fixture was not created.");
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      cash: null,
      debt: -250,
      incomeBasis: "none",
      investments: 500,
      netWorth: null,
      otherAssets: 75,
    });
    const investmentAccount = accounts[2];
    const otherAccount = accounts[3];
    if (!investmentAccount || !otherAccount) throw new Error("Planning account fixtures missing.");
    await database.db
      .update(financeAccounts)
      .set({ ownershipShareBps: 5_000, ownershipType: "joint" })
      .where(eq(financeAccounts.id, investmentAccount.id));
    await database.db
      .update(financeAccounts)
      .set({ includeInPlanning: false })
      .where(eq(financeAccounts.id, otherAccount.id));
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      accountSemantics: {
        excludedAccountIds: [otherAccount.id],
        // The included wallet has no observed balance.
        trustworthy: false,
        unresolvedOwnershipAccountIds: [],
      },
      investments: 250,
      netWorth: null,
      otherAssets: 0,
    });
    await expect(service.listMerchants(owner.id, 1)).resolves.toEqual([]);
    await service.createTransaction(
      {
        accountId: cashAccount.id,
        amount: 1000,
        category: "INCOME",
        categoryConfidence: 1,
        date: "2026-07-18",
        direction: "income",
        merchant: "One-time income",
        notes: null,
      },
      context,
    );
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      incomeBasis: "observed",
      observedAnnualIncome: 1000,
    });
    await service.updateProfile(
      {
        effectiveDate: "2026-07-01",
        employer: null,
        employmentType: null,
        expectedNetPay: null,
        grossAnnualIncome: 120000,
        monthlyHousingCost: null,
        nextPayday: null,
        payAccountId: null,
        payFrequency: null,
        role: null,
      },
      context,
    );
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      annualIncome: 120000,
      incomeBasis: "stated",
      statedAnnualIncome: 120000,
      monthlyIncome: null,
      monthlyPlanRemaining: null,
    });

    const [stream] = await database.db
      .insert(financeIncomeStreams)
      .values({
        amountTolerance: 0,
        cadence: "monthly",
        confidence: 9000,
        displayName: "Summary income",
        expectedAmount: 100_000,
        payer: "Employer",
        source: "inferred",
        status: "active",
        userId: owner.id,
      })
      .returning();
    if (!stream) throw new Error("Summary income fixture failed.");
    const [obligation] = await database.db
      .insert(financeRecurringObligations)
      .values({
        amountTolerance: 0,
        cadence: "monthly",
        confidence: 9000,
        displayName: "Summary bill",
        expectedAmount: 10_000,
        kind: "bill",
        merchant: "Utility",
        source: "inferred",
        status: "active",
        userId: owner.id,
      })
      .returning();
    if (!obligation) throw new Error("Summary obligation fixture failed.");
    const [alert] = await database.db
      .insert(financeAlerts)
      .values({
        body: "Review this summary alert.",
        evidence: {},
        severity: "info",
        title: "Summary alert",
        incomeStreamId: stream.id,
        type: "income_changed",
        userId: owner.id,
      })
      .returning();
    if (!alert) throw new Error("Summary alert fixture failed.");
    await expect(
      service.updateIncomeStream(
        stream.id,
        { expectedRevision: stream.revision, status: "active" },
        context,
      ),
    ).resolves.toMatchObject({ status: "active" });
    await expect(
      service.updateRecurringObligation(
        obligation.id,
        { expectedRevision: obligation.revision, status: "active" },
        context,
      ),
    ).resolves.toMatchObject({ status: "active" });
    await expect(
      service.resolveAlert(alert.id, { action: "dismiss", rationale: null }, context),
    ).resolves.toMatchObject({ status: "dismissed" });
    const category = (await service.listCategories(owner.id))[0];
    if (!category) throw new Error("Seeded Finance category was not found.");
    await expect(
      service.listTransactions(owner.id, { categoryId: category.id, limit: 25, review: "all" }),
    ).resolves.toMatchObject({ items: expect.any(Array) });
    await expect(service.listMerchants(owner.id, 1)).resolves.toHaveLength(1);
    await expect(service.getForecast(owner.id)).resolves.toMatchObject({
      projectedBalanceAtNextPayday: null,
      safeToSpend: null,
    });
    await expect(
      service.listOverview(owner.id, "2026-07", [cashAccount.id]),
    ).resolves.toMatchObject({
      accounts: expect.any(Array),
      spendingThisMonth: expect.any(Number),
    });
    await expect(
      executionPolicy.update({ expectedVersion: 1, reviewBypassEnabled: false }, context),
    ).resolves.toEqual({ reviewBypassEnabled: false, version: 1 });
    await expect(
      executionPolicy.update({ expectedVersion: 1, reviewBypassEnabled: true }, context),
    ).resolves.toEqual({ reviewBypassEnabled: true, version: 2 });
    await expect(
      executionPolicy.update({ expectedVersion: 2, reviewBypassEnabled: true }, context),
    ).resolves.toEqual({ reviewBypassEnabled: true, version: 2 });
  });

  it("treats a current account snapshot as untrustworthy when its Provider Item is blocked", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Blocked Provider Item summary",
        email: `blocked-item-summary-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Blocked Provider Item summary owner was not created.");
    const providerItems = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    await providerItems.upsertConnection({
      accessToken: "blocked-item-summary-token",
      accounts: [
        {
          accountId: "blocked-item-summary-account",
          balanceCurrent: 100,
          currencyCode: "USD",
          name: "Blocked Item checking",
          officialName: null,
        },
      ],
      context: {
        principal: financePrincipal(owner.id),
        requestId: "blocked-item-summary-connect",
      },
      institution: "Blocked Item Bank",
      itemId: "blocked-item-summary",
    });
    await database.db
      .update(financeAccounts)
      .set({
        lastSyncedAt: now,
        nextSyncAt: null,
        ownershipShareBps: 10_000,
        ownershipType: "individual",
        syncState: "current",
      })
      .where(eq(financeAccounts.userId, owner.id));
    await database.db
      .update(financeProviderItems)
      .set({ lastSyncedAt: now, nextSyncAt: null, syncState: "current" })
      .where(eq(financeProviderItems.userId, owner.id));
    const service = createFinanceService({ db: database.db, now: () => now });
    await expect(
      service.listFinanceAccounts(owner.id, { includeExcluded: true }),
    ).resolves.toMatchObject({
      accountSemantics: { trustworthy: true },
      accounts: [
        expect.objectContaining({
          status: "connected",
          synchronization: expect.objectContaining({ state: "current" }),
        }),
      ],
    });
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      accountSemantics: {
        trustworthy: true,
      },
      cash: 100,
    });
    await database.db
      .update(financeProviderItems)
      .set({
        nextSyncAt: null,
        syncError: "The source needs attention.",
        syncErrorCategory: "authorization",
        syncErrorCode: "blocked_item_summary",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncState: "blocked",
      })
      .where(eq(financeProviderItems.userId, owner.id));
    const [storedAccount] = await database.db
      .select()
      .from(financeAccounts)
      .where(eq(financeAccounts.userId, owner.id));
    if (!storedAccount) throw new Error("Blocked Provider Item account was not created.");
    await expect(
      service.updateFinanceAccount(
        storedAccount.id,
        { idempotencyKey: crypto.randomUUID(), name: "Renamed blocked account" },
        {
          actorId: owner.id,
          actorType: "user",
          bypassEnabled: false,
          canMutate: true,
          canSelfApprove: false,
          requestId: "blocked-item-summary-update",
          userId: owner.id,
        },
      ),
    ).resolves.toMatchObject({
      data: {
        status: "needs_reauth",
        synchronization: {
          failureCode: "blocked_item_summary",
          state: "blocked",
        },
      },
    });

    await expect(
      service.listFinanceAccounts(owner.id, { includeExcluded: true }),
    ).resolves.toMatchObject({
      accountSemantics: { trustworthy: false },
      accounts: [
        expect.objectContaining({
          status: "needs_reauth",
          synchronization: expect.objectContaining({
            failureCode: "blocked_item_summary",
            state: "blocked",
          }),
        }),
      ],
    });
    await expect(service.getWealthSummary(owner.id)).resolves.toMatchObject({
      accountSemantics: {
        trustworthy: false,
      },
      cash: null,
    });
  });

  it("runs and replays each canonical Finance compatibility mutation", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Canonical Finance mutations",
        email: `canonical-finance-${crypto.randomUUID()}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!owner) throw new Error("Canonical mutation owner was not created.");
    const service = createFinanceService({ db: database.db, now: () => now });
    const legacyContext = { principal: financePrincipal(owner.id), requestId: "canonical-seed" };
    const context = {
      actorId: owner.id,
      actorType: "user" as const,
      bypassEnabled: false,
      canMutate: true,
      canSelfApprove: false,
      requestId: "canonical-mutations",
      userId: owner.id,
    };
    const account = await service.createAccount(
      { balance: null, institution: "Cash", name: "Canonical wallet", provider: "manual" },
      legacyContext,
    );
    const importedAccount = await service.createAccount(
      { balance: null, institution: "PayPal", name: "Import wallet", provider: "paypal" },
      legacyContext,
    );
    const first = await service.createTransaction(
      {
        accountId: account.id,
        amount: 10,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Canonical source",
        notes: null,
      },
      legacyContext,
    );
    await service.createTransaction(
      {
        accountId: account.id,
        amount: 12,
        category: null,
        categoryConfidence: null,
        date: "2026-07-19",
        direction: "expense",
        merchant: "Canonical target",
        notes: null,
      },
      legacyContext,
    );
    const updateInput = { idempotencyKey: crypto.randomUUID(), notes: "Reviewed" };
    await expect(
      service.updateFinanceTransaction(first.id, updateInput, context),
    ).resolves.toMatchObject({
      outcome: "completed",
      data: expect.objectContaining({ notes: "Reviewed" }),
    });
    await expect(
      service.updateFinanceTransaction(first.id, updateInput, context),
    ).resolves.toMatchObject({
      outcome: "completed",
    });
    const merchants = await service.listMerchants(owner.id, 20);
    const source = merchants.find((item) => item.displayName === "Canonical source");
    const target = merchants.find((item) => item.displayName === "Canonical target");
    if (!source || !target) throw new Error("Canonical merchant fixtures were not created.");
    await expect(
      service.updateFinanceMerchant(
        source.id,
        { displayName: "Canonical source renamed", idempotencyKey: crypto.randomUUID() },
        context,
      ),
    ).resolves.toMatchObject({ outcome: "completed" });
    await expect(
      service.mergeFinanceMerchantRecords(
        {
          idempotencyKey: crypto.randomUUID(),
          rationale: "These records represent one merchant.",
          sourceMerchantId: source.id,
          targetMerchantId: target.id,
        },
        context,
      ),
    ).resolves.toMatchObject({ outcome: "completed" });
    await expect(
      service.createTransaction(
        {
          accountId: importedAccount.id,
          amount: 10,
          category: null,
          categoryConfidence: null,
          date: "2026-07-19",
          direction: "expense",
          merchant: "Synced",
          notes: null,
        },
        legacyContext,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    const importInput = {
      accountId: importedAccount.id,
      csv: "Date,Name,Amount,Transaction ID\n07/18/2026,Canonical import,4.25,canonical-1",
      idempotencyKey: crypto.randomUUID(),
      provider: "paypal" as const,
    };
    await expect(service.importFinanceTransactions(importInput, context)).resolves.toMatchObject({
      outcome: "completed",
      data: { imported: 1, skipped: 0 },
    });
    await expect(service.importFinanceTransactions(importInput, context)).resolves.toMatchObject({
      outcome: "completed",
      data: { imported: 1, skipped: 0 },
    });
  });
  it("qualifies Wealth and Accounts consistently for renamed matching provider identities", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({
        displayName: "Renamed duplicate fixture",
        email: `renamed-${crypto.randomUUID()}@example.test`,
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing fixture");
    const provider = createFinanceProviderItemService({
      db: database.db,
      encryptionKey: key,
      now: () => now,
    });
    await provider.upsertConnection({
      accessToken: "synthetic-only",
      itemId: `fixture-${owner.id}`,
      institution: "Fixture bank",
      context: { principal: financePrincipal(owner.id), requestId: "fixture" },
      accounts: [
        {
          accountId: `one-${owner.id}`,
          balanceCurrent: 100,
          currencyCode: "USD",
          name: "Original one",
          officialName: null,
        },
        {
          accountId: `two-${owner.id}`,
          balanceCurrent: 100,
          currencyCode: "USD",
          name: "Original two",
          officialName: null,
        },
      ],
    });
    await database.db
      .update(financeAccounts)
      .set({
        providerPersistentAccountId: "same-provider-identity",
        ownershipType: "individual",
        ownershipShareBps: 10_000,
        lastSyncedAt: now,
        syncState: "current",
      })
      .where(eq(financeAccounts.userId, owner.id));
    await database.db
      .update(financeProviderItems)
      .set({ syncState: "current", lastSyncedAt: now })
      .where(eq(financeProviderItems.userId, owner.id));
    const service = createFinanceService({ db: database.db, now: () => now });
    const accounts = await service.listFinanceAccounts(owner.id, { includeExcluded: true });
    expect(accounts.accountSemantics.trustworthy).toBe(false);
    expect(accounts.accountSemantics.possibleDuplicateGroups).toHaveLength(1);
    const wealth = await service.getWealthSummary(owner.id);
    expect(wealth.accountSemantics).toEqual(accounts.accountSemantics);
  });
  describe("historical provider evidence composition", () => {
    async function historyCompositionFixture() {
      const [owner] = await database.db
        .insert(users)
        .values({
          displayName: "History composition owner",
          email: `history-composition-${crypto.randomUUID()}@example.com`,
          passwordHash: "unused",
          planningTimezone: "UTC",
        })
        .returning();
      if (!owner) throw new Error("History composition owner missing.");
      const historyOwnerId = owner.id;
      const providerItems = createFinanceProviderItemService({
        db: database.db,
        encryptionKey: key,
        now: () => now,
      });
      const [savedAccount] = await providerItems.upsertConnection({
        accessToken: "composition-secret-canary",
        itemId: "composition-private-item",
        institution: "Synthetic history bank",
        accounts: [
          {
            accountId: "composition-private-account",
            balanceCurrent: 100,
            currencyCode: "EUR",
            name: "Synthetic history account",
            officialName: null,
          },
        ],
        context: { principal: financePrincipal(owner.id), requestId: "history-composition-setup" },
      });
      if (!savedAccount) throw new Error("History composition account missing.");
      const [account] = await database.db
        .select()
        .from(financeAccounts)
        .where(eq(financeAccounts.id, savedAccount.id));
      const [item] = await database.db
        .select()
        .from(financeProviderItems)
        .where(eq(financeProviderItems.userId, owner.id));
      if (!account || !item) throw new Error("History composition native source missing.");
      const [transaction] = await database.db
        .insert(financeTransactions)
        .values({
          userId: owner.id,
          accountId: account.id,
          amount: 901,
          direction: "expense",
          currencyCode: "EUR",
          merchant: "Synthetic merchant",
          notes: "Preserve native notes",
          transactionDate: "2026-07-19",
          providerTransactionId: "composition-private-transaction",
        })
        .returning();
      if (!transaction) throw new Error("History composition transaction missing.");
      const sessionTokenHash = hashToken(`synthetic-history-session-${owner.id}`);
      const [session] = await database.db
        .insert(sessions)
        .values({
          userId: owner.id,
          tokenHash: sessionTokenHash,
          expiresAt: new Date(now.getTime() + 60_000),
        })
        .returning();
      if (!session) throw new Error("History composition session missing.");
      const transport = vi.fn<typeof globalThis.fetch>(async () => {
        throw new Error("No provider transport is authorized in this fixture.");
      });
      const plaid = createPlaidConnector({
        clientId: "synthetic-client",
        secret: "synthetic-secret",
        environment: "sandbox",
        fetch: transport,
      });
      const readHistory = vi
        .fn<NonNullable<typeof plaid.readTransactionHistory>>()
        .mockResolvedValue({
          observedAt: now.toISOString(),
          providerUpdatedAt: "2026-07-19T11:00:00.000Z",
          snapshotConsistency: "not_atomic",
          entries: [
            {
              accountId: "composition-private-account",
              transactionId: "composition-private-transaction",
              status: "found",
              sourceAmount: -24.25,
              normalizedAmount: 24.25,
              economicDirection: "inflow",
              currencyCode: "USD",
              date: "2026-07-19",
            },
          ],
          coverage: {
            state: "partial",
            scope: "provider_available_window",
            reason: "page_limit",
            pages: 5,
            returnedTransactions: 500,
          },
        });
      plaid.readTransactionHistory = readHistory;
      const sync = vi.spyOn(plaid, "syncTransactions");
      const getAccounts = vi.spyOn(plaid, "getAccounts");
      const initialize = vi.spyOn(plaid, "createLinkToken");
      const port = vi.spyOn(providerItems, "readTransactionHistory");
      // Match real app composition: configured Item service has no connector; FinanceService must forward its exact Plaid instance.
      const service = createFinanceService({
        db: database.db,
        encryptionKey: key,
        now: () => now,
        plaid,
        providerItems,
      });
      const principal: Principal = {
        ...financePrincipal(owner.id),
        scopes: new Set(["finances:read"]),
      };
      async function ledgerSnapshot() {
        return {
          transactions: await database.db
            .select()
            .from(financeTransactions)
            .where(eq(financeTransactions.userId, historyOwnerId)),
          accounts: await database.db
            .select()
            .from(financeAccounts)
            .where(eq(financeAccounts.userId, historyOwnerId)),
          items: await database.db
            .select()
            .from(financeProviderItems)
            .where(eq(financeProviderItems.userId, historyOwnerId)),
          allocations: await database.db
            .select()
            .from(financeTransactionAllocations)
            .where(eq(financeTransactionAllocations.userId, historyOwnerId)),
          reviews: await database.db
            .select()
            .from(financeReviewCases)
            .where(eq(financeReviewCases.userId, historyOwnerId)),
          audits: await database.db
            .select()
            .from(auditEvents)
            .where(eq(auditEvents.userId, historyOwnerId)),
        };
      }
      return {
        owner,
        account,
        item,
        transaction,
        session,
        sessionTokenHash,
        principal,
        service,
        plaid,
        port,
        readHistory,
        sync,
        getAccounts,
        initialize,
        transport,
        ledgerSnapshot,
      };
    }

    async function admissionFixture() {
      const f = await historyCompositionFixture();
      const [native] = await database.db
        .update(financeTransactions)
        .set({ amount: 2425, currencyCode: null, providerDirection: null })
        .where(eq(financeTransactions.id, f.transaction.id))
        .returning();
      if (!native) throw new Error("Missing admission target.");
      const principal: Principal = {
        ...f.principal,
        scopes: new Set(["finances:read", "finances:write"]),
      };
      const prior = f.readHistory.getMockImplementation();
      if (!prior) throw new Error("Missing synthetic history response.");
      const response = await prior({
        accessToken: "synthetic-private",
        itemId: "synthetic-private-item",
        startDate: "2026-07-19",
        endDate: "2026-07-19",
        targets: [],
      });
      f.readHistory.mockResolvedValue({
        ...response,
        coverage: {
          ...response.coverage,
          state: "complete",
          reason: "exhausted",
          pages: 1,
          returnedTransactions: 1,
        },
      });
      const actions = createFinanceActionService({
        db: database.db,
        finances: f.service,
        now: () => now,
      });
      const input = {
        operation: "admit_source_facts",
        idempotencyKey: `admission-${crypto.randomUUID()}`,
        targets: [
          {
            transactionId: native.id,
            expectedTransactionRevision: native.contextualRevision.toString(),
            expectedAccountRevision: f.account.contextualRevision.toString(),
          },
        ],
      };
      const context = {
        principal,
        requestId: "source-admission",
        sourceFactsSessionHash: f.sessionTokenHash,
      };
      const run = () => actions.performDirect("transaction", input, context);
      const receipts = () =>
        database.db
          .select()
          .from(financeMutationRecords)
          .where(eq(financeMutationRecords.userId, f.owner.id));
      const revisions = () =>
        database.db
          .select()
          .from(financeTransactionRevisions)
          .where(eq(financeTransactionRevisions.userId, f.owner.id));
      return {
        ...f,
        principal,
        context,
        input,
        actions,
        run,
        receipts,
        revisions,
        native,
        response,
      };
    }

    it("admits only missing source facts through the public action pipeline and replays its actor-bound receipt without provider access", async () => {
      const f = await admissionFixture();
      const before = await f.ledgerSnapshot();
      const outcome = await f.run();
      expect(outcome).toMatchObject({
        status: "applied",
        result: {
          snapshotConsistency: "not_atomic",
          entries: [
            {
              transactionId: f.native.id,
              changed: true,
              before: { currencyCode: null, providerDirection: null },
              after: { currencyCode: "USD", providerDirection: "income" },
            },
          ],
        },
      });
      const after = await f.ledgerSnapshot();
      expect(after.transactions).toEqual([
        expect.objectContaining({
          ...f.native,
          currencyCode: "USD",
          providerDirection: "income",
          contextualRevision: f.native.contextualRevision + 1n,
          updatedAt: now,
        }),
      ]);
      expect(after.accounts).toEqual(before.accounts);
      expect(after.items).toEqual(before.items);
      expect(after.allocations).toEqual(before.allocations);
      expect(after.reviews).toEqual(before.reviews);
      expect(after.audits).toHaveLength(before.audits.length + 1);
      expect(await f.revisions()).toHaveLength(1);
      expect(await f.receipts()).toMatchObject([
        {
          status: "completed",
          actorId: f.principal.actorId,
          operation: "finance.transaction.admit_source_facts",
        },
      ]);
      expect(await f.run()).toEqual(outcome);
      expect(await f.ledgerSnapshot()).toEqual(after);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(outcome)).not.toMatch(/composition-private|composition-secret/);
      expect(f.sync).not.toHaveBeenCalled();
      expect(f.initialize).not.toHaveBeenCalled();
      expect(f.transport).not.toHaveBeenCalled();
    });

    it.each(["before", "after", "entityType"] as const)(
      "rejects a changed admission audit %s without another provider read",
      async (field) => {
        const f = await admissionFixture();
        await f.run();
        const receipts = await f.receipts();
        const audit = (await f.ledgerSnapshot()).audits.find(
          (event) =>
            event.action === "finance.source_facts_admitted" && event.entityId === receipts[0]?.id,
        );
        if (!audit) throw new Error("Missing admission audit.");
        expect(audit.entityType).toBe("finance_source_admission");
        expect(audit.before?.entries).toHaveLength(1);
        expect(audit.after?.entries).toHaveLength(1);
        await database.db
          .update(auditEvents)
          .set(
            field === "entityType"
              ? { entityType: "finance_transaction" }
              : { [field]: { ...audit[field], entries: [] } },
          )
          .where(eq(auditEvents.id, audit.id));
        const changed = await f.ledgerSnapshot();
        await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
        expect(f.readHistory).toHaveBeenCalledTimes(1);
        expect(await f.ledgerSnapshot()).toEqual(changed);
        expect(await f.receipts()).toEqual(receipts);
      },
    );

    it("leaves the transaction row available while admission waits for a split revision lock", async () => {
      const f = await admissionFixture();
      let admission: ReturnType<typeof f.run> | undefined;
      const rows = await database.db.transaction(async (tx) => {
        // Hold the first lock taken by splitTransaction. SKIP LOCKED detects the
        // inverted order without asking PostgreSQL to abort a deadlocked writer.
        await lockFinanceTransactionRevision(tx, f.native.id);
        admission = f.run();
        await waitForLockWaiters(database.pool, 1);
        return tx
          .select({ id: financeTransactions.id })
          .from(financeTransactions)
          .where(eq(financeTransactions.id, f.native.id))
          .for("update", { skipLocked: true });
      });
      await expect(admission).resolves.toMatchObject({ status: "applied" });
      expect(rows).toEqual([{ id: f.native.id }]);
      expect(await f.revisions()).toHaveLength(1);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
    });

    it("rejects missing, wrong and expired presenting sessions before acquisition and keeps every native row and receipt unchanged", async () => {
      const f = await admissionFixture();
      const before = await f.ledgerSnapshot();
      for (const hash of [undefined, "wrong-presented-hash"])
        await expect(
          f.actions.performDirect("transaction", f.input, {
            principal: f.principal,
            requestId: "denied",
            ...(hash ? { sourceFactsSessionHash: hash } : {}),
          }),
        ).rejects.toMatchObject({ code: "forbidden" });
      await database.db
        .update(sessions)
        .set({ expiresAt: new Date(now.getTime() - 1) })
        .where(eq(sessions.id, f.session.id));
      await expect(f.run()).rejects.toMatchObject({ code: "forbidden" });
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await f.receipts()).toEqual([]);
      expect(f.readHistory).not.toHaveBeenCalled();
    });

    it("rejects missing admission permissions before consulting the provider", async () => {
      const f = await admissionFixture();
      const apply = vi.fn();
      for (const scope of ["finances:read", "finances:write"] as const) {
        const scopes = new Set([scope]);
        await expect(
          f.service.runProviderSourceAdmission(
            { ...f.input, operation: "admit_source_facts" },
            { ...f.context, principal: { ...f.principal, scopes } },
            apply,
          ),
        ).rejects.toMatchObject({ code: "forbidden" });
      }
      expect(f.readHistory).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
      expect(await f.receipts()).toEqual([]);
    });

    it.each(["clone", "native-change", "invalid-result"])(
      "rolls back invalid source application after acquisition (%s)",
      async (mode) => {
        const f = await admissionFixture();
        const before = await f.ledgerSnapshot();
        const input = { ...f.input, operation: "admit_source_facts" as const };
        const run = f.service.runProviderSourceAdmission(
          input,
          f.context,
          async (tx, acquisition, hash) => {
            if (mode === "invalid-result") return null;
            if (mode === "native-change")
              await tx
                .update(financeTransactions)
                .set({ amount: f.native.amount + 1 })
                .where(eq(financeTransactions.id, f.native.id));
            return f.service.applyProviderSourceFacts(
              mode === "clone" ? structuredClone(acquisition) : acquisition,
              hash,
              input,
              f.context,
              tx,
            );
          },
        );
        await expect(run).rejects.toMatchObject({
          code:
            mode === "clone"
              ? "forbidden"
              : mode === "native-change"
                ? "conflict"
                : "internal_error",
        });
        expect(await f.ledgerSnapshot()).toEqual(before);
        expect(await f.receipts()).toEqual([]);
        expect(f.readHistory).toHaveBeenCalledOnce();
      },
    );

    it("does not reacquire a corrupt, unfinished or unaudited source receipt", async () => {
      const f = await admissionFixture();
      await f.run();
      const [receipt] = await f.receipts();
      if (!receipt) throw new Error("Missing source receipt");
      const before = await f.ledgerSnapshot();
      const replace = (response: typeof receipt.response) =>
        database.db
          .update(financeMutationRecords)
          .set({ response })
          .where(eq(financeMutationRecords.id, receipt.id));
      for (const invalid of [null, {}]) {
        await replace(invalid);
        await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
      }
      expect(await f.ledgerSnapshot()).toEqual(before);
      await replace(receipt.response);
      await database.db.delete(auditEvents).where(eq(auditEvents.entityId, receipt.id));
      await expect(f.run()).rejects.toThrow(/audit does not match/);
      expect(f.readHistory).toHaveBeenCalledOnce();
    });

    it("routes same-day historical omissions to statements only when the currency is supported", async () => {
      const f = await historyCompositionFixture();
      const when = new Date("2026-07-10T12:00:00.000Z");
      await database.db.insert(financeAccountGaps).values({
        userId: f.owner.id,
        accountId: f.account.id,
        itemRecordId: f.item.id,
        previousCursor: null,
        lastObservedAt: when,
        missingAt: when,
      });
      const read = async () =>
        (await providerHistoryGaps(database.db, [f.account.id], now)).get(f.account.id);
      await expect(read()).resolves.toMatchObject({
        syncError: expect.stringContaining("2026-07-10. Contact support"),
      });
      await database.db
        .update(financeAccounts)
        .set({ currencyCode: "USD" })
        .where(eq(financeAccounts.id, f.account.id));
      await expect(read()).resolves.toMatchObject({
        syncError: expect.stringContaining("statements for 2026-07-10 in Spending"),
      });
    });
    it("rejects changed replay payload, another actor and tampered receipt evidence before another provider acquisition", async () => {
      const f = await admissionFixture();
      await f.run();
      const after = await f.ledgerSnapshot();
      await expect(
        f.actions.performDirect(
          "transaction",
          { ...f.input, targets: [{ ...f.input.targets[0], expectedTransactionRevision: "999" }] },
          f.context,
        ),
      ).rejects.toMatchObject({ code: "invalid_request" });
      await expect(
        f.actions.performDirect("transaction", f.input, {
          ...f.context,
          principal: { ...f.principal, actorId: crypto.randomUUID() },
        }),
      ).rejects.toMatchObject({ code: "invalid_request" });
      const [receipt] = await f.receipts();
      if (!receipt) throw new Error("Receipt missing.");
      await database.db
        .update(financeMutationRecords)
        .set({ response: { ...receipt.response, sourceHash: `sha256:${"b".repeat(64)}` } })
        .where(eq(financeMutationRecords.id, receipt.id));
      await expect(f.run()).rejects.toMatchObject({ code: "invalid_request" });
      await database.db
        .update(financeMutationRecords)
        .set({ response: { ...receipt.response, observedAt: "2026-01-01T00:00:00.000Z" } })
        .where(eq(financeMutationRecords.id, receipt.id));
      await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
      expect(await f.ledgerSnapshot()).toEqual(after);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
    });

    it.each(["source_changed", "authority_expired", "target_changed"])(
      "rolls back all admission effects when %s occurs during the external read",
      async (change) => {
        const f = await admissionFixture();
        f.readHistory.mockImplementationOnce(async () => {
          if (change === "authority_expired")
            await database.db
              .update(sessions)
              .set({ expiresAt: new Date(now.getTime() - 1) })
              .where(eq(sessions.id, f.session.id));
          if (change === "target_changed")
            await database.db
              .update(financeTransactions)
              .set({ notes: "Concurrent native edit" })
              .where(eq(financeTransactions.id, f.native.id));
          if (change === "source_changed")
            await database.db
              .update(financeAccounts)
              .set({ providerAccountId: "different-private-account" })
              .where(eq(financeAccounts.id, f.account.id));
          return {
            ...f.response,
            coverage: { ...f.response.coverage, state: "complete", reason: "exhausted" },
          };
        });
        await expect(f.run()).rejects.toMatchObject({
          code: change === "authority_expired" ? "forbidden" : "conflict",
        });
        const after = await f.ledgerSnapshot();
        expect(after.transactions[0]).toMatchObject({
          currencyCode: null,
          providerDirection: null,
        });
        expect(await f.receipts()).toEqual([]);
        expect(await f.revisions()).toEqual([]);
        expect(after.audits.filter((a) => a.action === "finance.source_facts_admitted")).toEqual(
          [],
        );
      },
    );

    it("rolls back every native fill, revision and receipt after a later application failure, then atomically admits all targets", async () => {
      const f = await admissionFixture();
      const [second] = await database.db
        .insert(financeTransactions)
        .values({
          userId: f.owner.id,
          accountId: f.account.id,
          amount: 2425,
          direction: "income",
          currencyCode: null,
          providerDirection: null,
          merchant: "Second missing source",
          notes: "Preserve second notes",
          transactionDate: "2026-07-19",
          providerTransactionId: "second-private-transaction",
        })
        .returning();
      if (!second) throw new Error("Second target missing.");
      f.input.targets.push({
        transactionId: second.id,
        expectedTransactionRevision: second.contextualRevision.toString(),
        expectedAccountRevision: f.account.contextualRevision.toString(),
      });
      const first = f.response.entries[0];
      if (!first) throw new Error("Source fixture missing.");
      f.readHistory.mockResolvedValue({
        ...f.response,
        entries: [first, { ...first, transactionId: "second-private-transaction" }],
        coverage: { ...f.response.coverage, state: "complete", reason: "exhausted" },
      });
      const before = await f.ledgerSnapshot();
      await expect(
        f.service.runProviderSourceAdmission(
          { ...f.input, operation: "admit_source_facts" },
          f.context,
          async (tx, acquisition, sourceHash) => {
            const applied = await f.service.applyProviderSourceFacts(
              acquisition,
              sourceHash,
              { ...f.input, operation: "admit_source_facts" },
              f.context,
              tx,
            );
            expect(applied).toHaveLength(2);
            expect(applied.every((entry) => entry.changed)).toBe(true);
            throw new Error("Synthetic failure after both native writes.");
          },
        ),
      ).rejects.toThrow("Synthetic failure after both native writes.");
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await f.receipts()).toEqual([]);
      expect(await f.revisions()).toEqual([]);
      const outcome = await f.run();
      expect(outcome).toMatchObject({
        status: "applied",
        result: {
          entries: expect.arrayContaining([
            {
              transactionId: f.native.id,
              accountId: f.account.id,
              changed: true,
              before: expect.anything(),
              after: expect.objectContaining({ currencyCode: "USD", providerDirection: "income" }),
              source: expect.anything(),
            },
          ]),
        },
      });
      const after = await f.ledgerSnapshot();
      expect(after.transactions).toHaveLength(2);
      expect(
        after.transactions.every(
          (row) => row.currencyCode === "USD" && row.providerDirection === "income",
        ),
      ).toBe(true);
      expect(after.allocations).toEqual(before.allocations);
      expect(after.accounts).toEqual(before.accounts);
      expect(after.items).toEqual(before.items);
      expect(await f.receipts()).toHaveLength(1);
      expect(await f.revisions()).toHaveLength(2);
    });

    it("rejects an Item generation change within the same JavaScript millisecond before source admission", async () => {
      const f = await admissionFixture();
      await database.db
        .update(financeProviderItems)
        .set({
          updatedAt: sql`date_trunc('milliseconds', ${financeProviderItems.updatedAt}) + interval '100 microseconds'`,
        })
        .where(eq(financeProviderItems.id, f.item.id));
      const [before] = await database.db
        .select({
          at: financeProviderItems.updatedAt,
          exact: sql<string>`${financeProviderItems.updatedAt}::text`,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, f.item.id));
      if (!before) throw new Error("Missing native Item fence.");
      f.readHistory.mockImplementationOnce(async () => {
        await database.db
          .update(financeProviderItems)
          .set({ updatedAt: sql`${financeProviderItems.updatedAt} + interval '1 microsecond'` })
          .where(eq(financeProviderItems.id, f.item.id));
        return {
          ...f.response,
          coverage: { ...f.response.coverage, state: "complete", reason: "exhausted" },
        };
      });
      await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
      const [after] = await database.db
        .select({
          at: financeProviderItems.updatedAt,
          exact: sql<string>`${financeProviderItems.updatedAt}::text`,
        })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.id, f.item.id));
      if (!after) throw new Error("Missing native Item fence.");
      expect(after.at).toEqual(before.at);
      expect(after.exact).not.toBe(before.exact);
      expect((await f.ledgerSnapshot()).transactions[0]).toMatchObject({
        currencyCode: null,
        providerDirection: null,
      });
      expect(await f.receipts()).toEqual([]);
      expect(await f.revisions()).toEqual([]);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
    });

    it("rejects a foreign source admission target before provider acquisition and preserves both owners", async () => {
      const f = await admissionFixture();
      const foreign = await historyCompositionFixture();
      f.input.targets.push({
        transactionId: foreign.transaction.id,
        expectedTransactionRevision: foreign.transaction.contextualRevision.toString(),
        expectedAccountRevision: foreign.account.contextualRevision.toString(),
      });
      const before = await f.ledgerSnapshot();
      const foreignBefore = await foreign.ledgerSnapshot();
      await expect(f.run()).rejects.toMatchObject({ code: "not_found" });
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await foreign.ledgerSnapshot()).toEqual(foreignBefore);
      expect(await f.receipts()).toEqual([]);
      expect(f.port).not.toHaveBeenCalled();
      expect(f.readHistory).not.toHaveBeenCalled();
      expect(foreign.port).not.toHaveBeenCalled();
      expect(foreign.readHistory).not.toHaveBeenCalled();
    });

    it("admits and replays for a canonical admitted agent with all three current scopes and persisted owner bypass", async () => {
      const f = await admissionFixture();
      const [token] = await database.db
        .insert(accessTokens)
        .values({
          userId: f.owner.id,
          name: "Admitted source fixture",
          tokenHash: crypto.randomUUID(),
          scopes: ["finances:read", "finances:write", "finances:execute"],
        })
        .returning();
      if (!token) throw new Error("Missing source grant.");
      await database.db
        .insert(executionPolicySettings)
        .values({ userId: f.owner.id, reviewBypassEnabled: true });
      const principal: Principal = {
        actorId: token.id,
        actorType: "agent",
        userId: f.owner.id,
        authorizationConnectionId: token.authorizationConnectionId,
        scopes: new Set(token.scopes),
      };
      const context = { principal, requestId: "canonical-agent-source" };
      const result = await f.actions.performDirect("transaction", f.input, context);
      expect(result).toMatchObject({
        status: "applied",
        result: {
          entries: [{ changed: true, after: { currencyCode: "USD", providerDirection: "income" } }],
        },
      });
      expect(await f.actions.performDirect("transaction", f.input, context)).toEqual(result);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
      if (result.status !== "applied") throw new Error("Source admission did not apply.");
      const response = financeProviderSourceAdmissionResultSchema.parse(result.result);
      // sourceKind is part of the canonical persisted hash, not an independent receipt column.
      const requestHash = `sha256:${createHash("sha256")
        .update(
          stableFinanceActionInput({
            actorId: token.id,
            actorType: "agent",
            operation: "finance.transaction.admit_source_facts",
            payload: { actionKind: "transaction", input: f.input, sourceHash: response.sourceHash },
            sourceKind: "agent",
          }),
        )
        .digest("hex")}`;
      expect(await f.receipts()).toMatchObject([
        { actorId: token.id, actorType: "agent", requestHash, status: "completed" },
      ]);
    });

    it("rejects a conflicting second source target without changing the first target, allocations, receipt or history", async () => {
      const f = await admissionFixture();
      const [second] = await database.db
        .insert(financeTransactions)
        .values({
          userId: f.owner.id,
          accountId: f.account.id,
          amount: 2425,
          direction: "income",
          currencyCode: "EUR",
          providerDirection: null,
          merchant: "Second source target",
          transactionDate: "2026-07-19",
          providerTransactionId: "second-private-transaction",
        })
        .returning();
      if (!second) throw new Error("Second target missing.");
      f.input.targets.push({
        transactionId: second.id,
        expectedTransactionRevision: second.contextualRevision.toString(),
        expectedAccountRevision: f.account.contextualRevision.toString(),
      });
      const first = f.response.entries[0];
      if (!first) throw new Error("Source fixture missing.");
      f.readHistory.mockResolvedValueOnce({
        ...f.response,
        entries: [first, { ...first, transactionId: "second-private-transaction" }],
        coverage: { ...f.response.coverage, state: "complete", reason: "exhausted" },
      });
      const before = await f.ledgerSnapshot();
      await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await f.receipts()).toEqual([]);
      expect(await f.revisions()).toEqual([]);
    });

    it("checks persisted agent execution authority again after acquisition and denies a rotated/revoked actor without source writes", async () => {
      const f = await admissionFixture();
      const [token] = await database.db
        .insert(accessTokens)
        .values({
          userId: f.owner.id,
          name: "Source fixture",
          tokenHash: crypto.randomUUID(),
          scopes: ["finances:read", "finances:write", "finances:execute"],
        })
        .returning();
      if (!token) throw new Error("Missing source grant.");
      const principal: Principal = {
        actorId: token.id,
        actorType: "agent",
        userId: f.owner.id,
        authorizationConnectionId: token.authorizationConnectionId,
        scopes: new Set(token.scopes),
      };
      const context = { principal, requestId: "agent-admission" };
      await expect(f.actions.performDirect("transaction", f.input, context)).rejects.toMatchObject({
        code: "forbidden",
      });
      expect(f.readHistory).not.toHaveBeenCalled();
      await database.db
        .insert(executionPolicySettings)
        .values({ userId: f.owner.id, reviewBypassEnabled: true });
      const before = await f.ledgerSnapshot();
      f.readHistory.mockImplementationOnce(async () => {
        await database.db
          .update(accessTokens)
          .set({ revokedAt: now })
          .where(eq(accessTokens.id, token.id));
        return {
          ...f.response,
          coverage: { ...f.response.coverage, state: "complete", reason: "exhausted" },
        };
      });
      await expect(f.actions.performDirect("transaction", f.input, context)).rejects.toMatchObject({
        code: "forbidden",
      });
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await f.receipts()).toEqual([]);
      expect(await f.revisions()).toEqual([]);
    });

    it("does not retain a receipt or native write when acquisition fails, and does not overlap an in-flight same-key request", async () => {
      const f = await admissionFixture();
      const before = await f.ledgerSnapshot();
      let release: (() => void) | undefined;
      let entered: (() => void) | undefined;
      const arrived = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      f.readHistory.mockImplementationOnce(async () => {
        entered?.();
        await gate;
        throw new Error("Synthetic private provider failure.");
      });
      const running = f.run();
      const failed = expect(running).rejects.toMatchObject({
        code: "service_unavailable",
        message: "Historical provider evidence is unavailable.",
      });
      await arrived;
      try {
        await expect(f.run()).rejects.toMatchObject({ code: "conflict" });
      } finally {
        release?.();
      }
      await failed;
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(await f.receipts()).toEqual([]);
      expect(f.readHistory).toHaveBeenCalledTimes(1);
    });

    it("validates all targets before writes and preserves an already-identical source without revision churn", async () => {
      const f = await admissionFixture();
      await database.db
        .update(financeTransactions)
        .set({ currencyCode: "USD", providerDirection: "income" })
        .where(eq(financeTransactions.id, f.native.id));
      const [native] = await database.db
        .select()
        .from(financeTransactions)
        .where(eq(financeTransactions.id, f.native.id));
      if (!native) throw new Error("Target missing.");
      const target = f.input.targets[0];
      if (!target) throw new Error("Selection missing.");
      target.expectedTransactionRevision = native.contextualRevision.toString();
      const before = await f.ledgerSnapshot();
      expect(await f.run()).toMatchObject({
        status: "applied",
        result: { entries: [{ changed: false }] },
      });
      expect((await f.ledgerSnapshot()).transactions).toEqual(before.transactions);
      expect(await f.revisions()).toEqual([]);
    });

    it("delegates exact owned source through the public facade and preserves safe partial signed evidence without writes", async () => {
      const f = await historyCompositionFixture();
      const before = await f.ledgerSnapshot();
      const result = await f.service.readFinanceProviderTransactionEvidence(
        f.principal,
        { transactionIds: [f.transaction.id] },
        f.sessionTokenHash,
      );
      expect(f.port).toHaveBeenCalledExactlyOnceWith(
        {
          userId: f.owner.id,
          itemRecordId: f.item.id,
          expectedUpdatedAt: f.item.updatedAt.toISOString(),
          targets: [
            {
              accountId: "composition-private-account",
              transactionId: "composition-private-transaction",
            },
          ],
          startDate: "2026-07-19",
          endDate: "2026-07-19",
        },
        f.plaid,
      );
      expect(f.readHistory).toHaveBeenCalledExactlyOnceWith({
        accessToken: "composition-secret-canary",
        itemId: "composition-private-item",
        targets: [
          {
            accountId: "composition-private-account",
            transactionId: "composition-private-transaction",
          },
        ],
        startDate: "2026-07-19",
        endDate: "2026-07-19",
      });
      expect(result).toEqual({
        observedAt: now.toISOString(),
        providerUpdatedAt: "2026-07-19T11:00:00.000Z",
        snapshotConsistency: "not_atomic",
        coverage: "partial",
        reason: "page_limit",
        entries: [
          {
            transactionId: f.transaction.id,
            accountId: f.account.id,
            transactionRevision: f.transaction.contextualRevision.toString(),
            accountRevision: f.account.contextualRevision.toString(),
            status: "found",
            sourceAmount: -24.25,
            normalizedAmount: 24.25,
            economicDirection: "inflow",
            currencyCode: "USD",
            date: "2026-07-19",
          },
        ],
      });
      expect(JSON.stringify(result)).not.toContain("composition-private");
      expect(JSON.stringify(result)).not.toContain("composition-secret");
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(f.sync).not.toHaveBeenCalled();
      expect(f.getAccounts).not.toHaveBeenCalled();
      expect(f.initialize).not.toHaveBeenCalled();
      expect(f.transport).not.toHaveBeenCalled();
    });

    it("rejects denied sessions and foreign native sources through the public facade before provider access or writes", async () => {
      const f = await historyCompositionFixture();
      const before = await f.ledgerSnapshot();
      await expect(
        f.service.readFinanceProviderTransactionEvidence(
          { ...f.principal, scopes: new Set() },
          { transactionIds: [f.transaction.id] },
          f.sessionTokenHash,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
      await expect(
        f.service.readFinanceProviderTransactionEvidence(f.principal, {
          transactionIds: [f.transaction.id],
        }),
      ).rejects.toMatchObject({
        code: "forbidden",
        message: "Present the authenticated session to read historical evidence.",
      });
      await expect(
        f.service.readFinanceProviderTransactionEvidence(
          f.principal,
          { transactionIds: [f.transaction.id] },
          hashToken("wrong-session"),
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
      const foreign = await historyCompositionFixture();
      const foreignBefore = await foreign.ledgerSnapshot();
      expect(foreign.account).toMatchObject({
        provider: "plaid",
        status: "connected",
        providerItemRecordId: foreign.item.id,
      });
      await expect(
        f.service.readFinanceProviderTransactionEvidence(
          f.principal,
          { transactionIds: [foreign.transaction.id] },
          f.sessionTokenHash,
        ),
      ).rejects.toMatchObject({ code: "not_found" });
      expect(await foreign.ledgerSnapshot()).toEqual(foreignBefore);
      expect(foreign.port).not.toHaveBeenCalled();
      expect(foreign.readHistory).not.toHaveBeenCalled();
      expect(await f.ledgerSnapshot()).toEqual(before);
      await database.db
        .update(sessions)
        .set({ expiresAt: new Date(now.getTime() - 1) })
        .where(eq(sessions.id, f.session.id));
      await expect(
        f.service.readFinanceProviderTransactionEvidence(
          f.principal,
          { transactionIds: [f.transaction.id] },
          f.sessionTokenHash,
        ),
      ).rejects.toMatchObject({ code: "forbidden" });
      expect(await f.ledgerSnapshot()).toEqual(before);
      expect(f.port).not.toHaveBeenCalled();
      expect(f.readHistory).not.toHaveBeenCalled();
      expect(f.sync).not.toHaveBeenCalled();
      expect(f.getAccounts).not.toHaveBeenCalled();
      expect(f.initialize).not.toHaveBeenCalled();
      expect(f.transport).not.toHaveBeenCalled();
    });
  });
});
