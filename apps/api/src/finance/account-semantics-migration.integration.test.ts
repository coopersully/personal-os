import { rm } from "node:fs/promises";
import { createDatabaseClient, migrateDatabase } from "@personal-os/database";
import { historicalMigrations } from "@personal-os/database/historical-migrations.fixture";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { describe, expect, it } from "vitest";
import { migrationsWithout } from "../test-migrations.js";

describe.sequential("Finance account-semantics migration recovery", () => {
  it("applies the published Finance transition after a texting-only migration cursor", async () => {
    const container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    const database = createDatabaseClient(container.getConnectionUri());
    const migrationsFolder = historicalMigrations();
    const textingOnlyMigrations = await migrationsWithout(
      migrationsFolder,
      "nohmi-finance-account-semantics-recovery-",
      [
        "0072_finance_account_semantics",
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
      ["0072_texting", "0073_texting_review_hardening"],
    );

    try {
      await migrateDatabase(database.db, textingOnlyMigrations);
      await expect(
        database.pool.query<{ column_name: string }>(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = 'public'
             AND table_name = 'finance_accounts'
             AND column_name = 'kind_source'`,
        ),
      ).resolves.toMatchObject({ rows: [] });

      const user = await database.pool.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, display_name)
         VALUES ('finance-migration-recovery@example.com', 'unused', 'Finance migration recovery')
         RETURNING id`,
      );
      const userId = user.rows[0]?.id;
      if (!userId) throw new Error("Finance migration recovery user was not created.");
      await database.pool.query(
        `INSERT INTO finance_accounts (user_id, provider, institution, name)
         VALUES ($1, 'manual', 'Recovery Bank', 'Existing account')`,
        [userId],
      );

      await migrateDatabase(database.db, migrationsFolder);

      await expect(
        database.pool.query<{
          include_in_planning: boolean;
          kind_source: string;
          ownership_share_bps: number | null;
          ownership_type: string;
          provider_subtype: string | null;
          provider_type: string | null;
        }>(
          `SELECT kind_source, provider_type, provider_subtype, include_in_planning,
                  ownership_type, ownership_share_bps
           FROM finance_accounts
           WHERE user_id = $1`,
          [userId],
        ),
      ).resolves.toMatchObject({
        rows: [
          {
            include_in_planning: true,
            kind_source: "default",
            ownership_share_bps: null,
            ownership_type: "unknown",
            provider_subtype: null,
            provider_type: null,
          },
        ],
      });
      await expect(
        database.pool.query<{ conname: string }>(
          `SELECT conname
           FROM pg_constraint
           WHERE conname IN (
             'finance_accounts_kind_source_check',
             'finance_accounts_provider_type_check',
             'finance_accounts_ownership_check'
           )
           ORDER BY conname`,
        ),
      ).resolves.toMatchObject({
        rows: [
          { conname: "finance_accounts_kind_source_check" },
          { conname: "finance_accounts_ownership_check" },
          { conname: "finance_accounts_provider_type_check" },
        ],
      });
      for (const ownershipType of ["individual", "joint"]) {
        await expect(
          database.pool.query(
            `UPDATE finance_accounts
             SET ownership_type = $1, ownership_share_bps = NULL
             WHERE user_id = $2`,
            [ownershipType, userId],
          ),
        ).rejects.toMatchObject({ code: "23514" });
      }
    } finally {
      await database.close();
      await container.stop();
      await rm(textingOnlyMigrations, { force: true, recursive: true });
    }
  }, 120_000);
});
