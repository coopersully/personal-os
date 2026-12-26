import { rm } from "node:fs/promises";
import {
  attentionItems,
  createDatabaseClient,
  type DatabaseClient,
  mailDrafts,
  mailSnoozes,
  mailThreads,
  migrateDatabase,
} from "@personal-os/database";
import {
  historicalMigrations,
  historicalUsers,
} from "@personal-os/database/historical-migrations.fixture";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { migrationsWithout } from "../test-migrations.js";

describe.sequential("iCloud UIDVALIDITY identity migration", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let migrationsBeforeUidValidity: string | undefined;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    const migrationsFolder = historicalMigrations();
    migrationsBeforeUidValidity = await migrationsWithout(
      migrationsFolder,
      "personal-os-icloud-uidvalidity-migration-",
      [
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
        "0062_finance_reimbursements",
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
      ],
    );
    await migrateDatabase(database.db, migrationsBeforeUidValidity);
  }, 120_000);

  afterAll(async () => {
    try {
      await database?.close();
    } finally {
      try {
        await container?.stop();
      } finally {
        if (migrationsBeforeUidValidity) {
          await rm(migrationsBeforeUidValidity, { force: true, recursive: true });
        }
      }
    }
  });

  it("retires legacy source identity without cascading user-owned thread references", async () => {
    const [user] = await database.db
      .insert(historicalUsers)
      .values({
        displayName: "iCloud migration",
        email: "icloud-migration@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Migration user was not created.");
    const legacyStates = await database.pool.query<{
      consumed_at: Date | null;
      token_hash: string;
    }>(
      `INSERT INTO oauth_states (user_id, provider, token_hash, expires_at, consumed_at, return_path)
       VALUES
         ($1, 'google', 'pending-state-hash', NOW() + INTERVAL '30 minutes', NULL, '/setup'),
         ($1, 'x', 'consumed-state-hash', NOW() + INTERVAL '30 minutes', NOW(), '/settings?section=connections')
       RETURNING token_hash, consumed_at`,
      [user.id],
    );
    expect(legacyStates.rows).toHaveLength(2);
    const accountResult = await database.pool.query<{ id: string }>(
      `INSERT INTO calendar_accounts (
         user_id, provider, label, provider_account_id, email
       )
       VALUES ($1, 'icloud', 'iCloud', 'icloud-migration', 'icloud-migration@example.com')
       RETURNING id`,
      [user.id],
    );
    const accountId = accountResult.rows[0]?.id;
    if (!accountId) throw new Error("Migration account was not created.");
    // Seed the schema as it existed before UIDVALIDITY migration.
    const {
      rows: [thread],
    } = await database.pool.query<{ id: string; remoteThreadId: string; updatedAt: Date }>(
      `INSERT INTO mail_threads (user_id, account_id, provider, remote_thread_id, subject, snippet,
          body_text, from_address, to_addresses, remote_mailbox_ids, received_at)
       VALUES ($1,$2,'icloud','INBOX:42','Historical source','Historical source','Historical source body',$3,$4,'["INBOX"]','2026-07-20T12:00:00Z')
       RETURNING id, remote_thread_id AS "remoteThreadId", updated_at AS "updatedAt"`,
      [
        user.id,
        accountId,
        JSON.stringify({ address: "sender@example.com", name: null }),
        JSON.stringify([{ address: user.email, name: null }]),
      ],
    );
    if (!thread) throw new Error("Migration thread was not created.");
    const [snooze] = await database.db
      .insert(mailSnoozes)
      .values({
        threadId: thread.id,
        until: new Date("2026-08-01T12:00:00.000Z"),
        userId: user.id,
      })
      .returning();
    // Raw SQL: this archived schema predates later mail_drafts columns.
    const draftResult = await database.pool.query<{ id: string }>(
      `INSERT INTO mail_drafts (user_id, account_id, thread_id, subject, body, to_addresses)
       VALUES ($1, $2, $3, 'Historical source draft', 'Keep this historical draft record', $4::jsonb)
       RETURNING id`,
      [
        user.id,
        accountId,
        thread.id,
        JSON.stringify([{ address: "sender@example.com", name: null }]),
      ],
    );
    const draft = draftResult.rows[0];
    const attentionResult = await database.pool.query<{ id: string }>(
      `INSERT INTO attention_items (
         user_id, domain, kind, importance, title, summary, source,
         related_entity_type, related_entity_id
       )
       VALUES ($1, 'mail', 'important', 'normal', $2, $3, $4::jsonb, 'mail_thread', $5)
       RETURNING id`,
      [
        user.id,
        "Review historical source",
        "Historical source needs review.",
        JSON.stringify({
          accountId,
          provider: "icloud",
          remoteId: thread.remoteThreadId,
          revision: thread.updatedAt.toISOString(),
          sourceType: "mail_thread",
        }),
        thread.id,
      ],
    );
    const attentionId = attentionResult.rows[0]?.id;
    if (!snooze || !draft || !attentionId) throw new Error("Dependent fixtures were not created.");

    await migrateDatabase(database.db, historicalMigrations());

    const migratedStates = await database.pool.query<{
      completed_at: Date | null;
      consumed_at: Date | null;
      outcome_code: string | null;
      return_path: string | null;
      status: string;
      token_hash: string;
    }>(
      `SELECT token_hash, consumed_at, completed_at, outcome_code, return_path, status
       FROM oauth_states
       WHERE user_id = $1
       ORDER BY token_hash`,
      [user.id],
    );
    expect(migratedStates.rows).toEqual([
      expect.objectContaining({
        completed_at: expect.any(Date),
        consumed_at: expect.any(Date),
        outcome_code: "legacy_consumed",
        return_path: "/settings?section=connections",
        status: "failed",
        token_hash: "consumed-state-hash",
      }),
      {
        completed_at: null,
        consumed_at: null,
        outcome_code: null,
        return_path: "/setup",
        status: "pending",
        token_hash: "pending-state-hash",
      },
    ]);

    const [newEpochThread] = await database.db
      .insert(mailThreads)
      .values({
        accountId,
        bodyText: "Current epoch body",
        from: { address: "different-sender@example.com", name: null },
        provider: "icloud",
        receivedAt: new Date("2026-07-29T12:00:00.000Z"),
        remoteMailboxIds: ["INBOX"],
        remoteThreadId: "INBOX:777:42",
        snippet: "Current epoch source",
        subject: "Current epoch source",
        to: [{ address: user.email, name: null }],
        userId: user.id,
      })
      .returning();
    if (!newEpochThread) throw new Error("Current-epoch thread was not created.");
    const [retiredThread] = await database.db
      .select()
      .from(mailThreads)
      .where(eq(mailThreads.id, thread.id));
    const [preservedSnooze] = await database.db
      .select()
      .from(mailSnoozes)
      .where(eq(mailSnoozes.id, snooze.id));
    const [preservedDraft] = await database.db
      .select({ threadId: mailDrafts.threadId })
      .from(mailDrafts)
      .where(eq(mailDrafts.id, draft.id));
    const [preservedAttention] = await database.db
      .select()
      .from(attentionItems)
      .where(eq(attentionItems.id, attentionId));

    expect(retiredThread).toMatchObject({
      id: thread.id,
      remoteThreadId: "INBOX:42",
    });
    expect(retiredThread?.deletedAt).toBeInstanceOf(Date);
    expect(newEpochThread.id).not.toBe(thread.id);
    expect(newEpochThread.deletedAt).toBeNull();
    expect(preservedSnooze?.threadId).toBe(thread.id);
    expect(preservedDraft?.threadId).toBe(thread.id);
    expect(preservedAttention).toMatchObject({
      relatedEntityId: thread.id,
      relatedEntityType: "mail_thread",
      source: {
        accountId,
        provider: "icloud",
        remoteId: "INBOX:42",
        revision: thread.updatedAt.toISOString(),
        sourceType: "mail_thread",
      },
    });
  }, 120_000);
});
