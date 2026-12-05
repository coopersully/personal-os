import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getTableName } from "drizzle-orm";
import { getTableConfig, PgDialect, type PgTable } from "drizzle-orm/pg-core";
import * as databaseSchema from "./schema.js";
import {
  calendarAccounts,
  calendarFindings,
  calendarReviews,
  connectorSubscriptions,
  connectorSyncTriggers,
  domainProfileApprovals,
  executionPolicySettings,
  financeAccounts,
  financeAgentActionReviews,
  financeAutomationSettings,
  financeBudgetBucketCategories,
  financeBudgetBuckets,
  financeBudgets,
  financeBudgetTaxonomies,
  financeContextualAnswers,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  financeMerchants,
  financeProfiles,
  financeProviderItems,
  financeReimbursementMatches,
  financeReimbursements,
  financeReviewCases,
  financeTransactionAllocations,
  financeTransactions,
  mailCalendarCommitmentIntakes,
  mailObligations,
  mailReviews,
  mailRuleProposals,
  mailRuleWorkItems,
  mailStewardshipFeedback,
  mailStewardshipQuestions,
  mailThreadDispositions,
  oauthStates,
  textInboundClaims,
  textingConsentEvents,
  textingVerificationChallenges,
  textMessages,
  textReplyBindings,
  workspaceMaintenanceRuns,
  workspaceMaintenanceSteps,
} from "./schema.js";

function requiredTable(name: string): PgTable {
  const table = (databaseSchema as Record<string, unknown>)[name];
  if (!table) throw new Error(`${name} is missing from the canonical schema.`);
  return table as PgTable;
}

describe("database schema contracts", () => {
  it("fences Finance SMS provenance by owner and binding without a Texting retention dependency", () => {
    const answers = getTableConfig(financeContextualAnswers);
    const bindingIndex = answers.indexes.find(
      (index) => index.config.name === "finance_contextual_answers_sms_binding_unique",
    );
    expect(bindingIndex).toMatchObject({ config: { unique: true } });
    expect(
      bindingIndex?.config.columns.map((column) => (column as { name?: string }).name),
    ).toEqual(["user_id", "source_reply_binding_id"]);
    expect(
      answers.columns.find((column) => column.name === "source_reply_binding_id")?.getSQLType(),
    ).toBe("uuid");
    expect(answers.foreignKeys.map((key) => getTableName(key.reference().foreignTable))).toEqual([
      "finance_contextual_questions",
    ]);
    const provenance = answers.checks.find(
      (check) => check.name === "finance_contextual_answers_provenance_check",
    );
    if (!provenance) throw new Error("Missing provenance constraint");
    const sql = new PgDialect().sqlToQuery(provenance.value).sql;
    expect(sql).toContain('"source_reply_binding_id" IS NULL');
    expect(sql).toContain('"source_reply_binding_id" IS NOT NULL');
    expect(sql).toContain('"source_message_id" IS NOT NULL');
    expect(sql).toContain('"actor_id"="finance_contextual_answers"."user_id"::text');
  });
  it("keeps signed inbound claims and recoverable per-child bindings aligned with 0090", async () => {
    const claims = getTableConfig(textInboundClaims);
    const messages = getTableConfig(textMessages);
    const bindings = getTableConfig(textReplyBindings);
    expect(claims.indexes.map((index) => index.config.name)).toContain(
      "text_inbound_claims_message_idx",
    );
    expect(bindings.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "text_reply_bindings_operation_idx",
        "text_reply_bindings_outbound_item_idx",
        "text_reply_bindings_inbound_item_idx",
        "text_reply_bindings_recovery_idx",
      ]),
    );
    expect(bindings.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "answer_mode",
        "answer_vocabulary",
        "inbound_claim_id",
        "canonical_answer",
        "operation_id",
      ]),
    );
    expect(messages.columns.map((column) => column.name)).toContain("provider_submitted_at");
    const providerSubmittedCheck = messages.checks.find(
      (constraint) => constraint.name === "text_messages_provider_submitted_check",
    );
    expect(providerSubmittedCheck).toBeDefined();
    if (!providerSubmittedCheck) throw new Error("Provider submission schema check is missing.");
    const providerSubmittedSql = new PgDialect().sqlToQuery(providerSubmittedCheck.value).sql;
    expect(providerSubmittedSql).toContain('"provider_submitted_at" IS NULL');
    expect(providerSubmittedSql).toContain("\"direction\" = 'outbound'");
    expect(providerSubmittedSql).toContain('"provider_message_sid" IS NOT NULL');
    const migration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0090_texting_inbound_work_binding.sql"),
      "utf8",
    );
    for (const name of [
      "text_inbound_claims",
      "text_reply_bindings",
      "text_messages_owner_id_connection_idx",
    ])
      expect(migration).toContain(name);
    expect(migration).toContain("DEFERRABLE INITIALLY DEFERRED");
    expect(migration).toContain("FOREIGN KEY (user_id, inbound_claim_id, connection_id)");
    expect(migration).toContain("FOREIGN KEY (user_id, outbound_message_id, connection_id)");
    expect(migration).toContain("answer_mode = 'free_text' AND answer_vocabulary IS NULL");
    expect(migration).toContain("state IN ('open','expired','pending','waiting','uncertain'");
    expect(migration).toContain("NEW.state = 'expired' AND CURRENT_TIMESTAMP >= OLD.expires_at");
    expect(migration).not.toMatch(
      /REFERENCES (?:text_messages|text_inbound_claims)\([^;]+?ON DELETE CASCADE/iu,
    );
    const providerEvidenceMigration = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0091_texting_provider_submission_evidence.sql",
      ),
      "utf8",
    );
    expect(providerEvidenceMigration).toContain("ADD COLUMN provider_submitted_at timestamptz");
    expect(providerEvidenceMigration).toContain("text_messages_provider_submitted_check");
    expect(providerEvidenceMigration).toContain("text_messages_provider_submitted_immutable");
  });
  it("stores revisioned global policy and preserves only aligned explicit legacy grants", async () => {
    const policy = getTableConfig(executionPolicySettings);
    expect(policy.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["user_id", "review_bypass_enabled", "version"]),
    );
    expect(policy.checks.map((constraint) => constraint.name)).toContain(
      "execution_policy_settings_version_check",
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0083_global_execution_policy.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "execution_policy_settings"');
    expect(migrationSql).toContain('"review_bypass_enabled" boolean DEFAULT false NOT NULL');
    expect(migrationSql).toContain('count(*) = 2 AND bool_and("legacy"."review_bypass_enabled")');
    expect(migrationSql).toContain('FROM "finance_automation_settings"');
    expect(migrationSql).toContain('FROM "finance_agent_settings"');
    expect(migrationSql).toContain('GROUP BY "legacy"."user_id"');
  });

  it("keeps the Mail stewardship ledger owned, revisioned, and historically reviewable", async () => {
    const obligations = getTableConfig(mailObligations);
    const dispositions = getTableConfig(mailThreadDispositions);
    const questions = getTableConfig(mailStewardshipQuestions);
    const proposals = getTableConfig(mailRuleProposals);
    const feedback = getTableConfig(mailStewardshipFeedback);
    const reviews = getTableConfig(mailReviews);

    for (const table of [obligations, dispositions, questions, proposals, feedback, reviews]) {
      expect(table.columns.map((column) => column.name)).toContain("user_id");
    }
    expect(obligations.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "mail_obligations_user_state_idx",
        "mail_obligations_open_identity_idx",
      ]),
    );
    expect(dispositions.indexes.map((index) => index.config.name)).toContain(
      "mail_thread_dispositions_current_thread_idx",
    );
    expect(questions.indexes.map((index) => index.config.name)).toContain(
      "mail_stewardship_questions_open_fingerprint_idx",
    );
    expect(proposals.columns.map((column) => column.name)).toContain("version");
    expect(feedback.columns.map((column) => column.name)).not.toContain("updated_at");
    expect(reviews.columns.map((column) => column.name)).not.toContain("updated_at");
    expect(reviews.indexes.map((index) => index.config.name)).toContain(
      "mail_reviews_user_fingerprint_scope_idx",
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0073_mail_workspace_stewardship.sql"),
      "utf8",
    );
    for (const table of [
      "mail_obligations",
      "mail_thread_dispositions",
      "mail_stewardship_questions",
      "mail_rule_proposals",
      "mail_stewardship_feedback",
      "mail_reviews",
    ]) {
      expect(migrationSql).toContain(`CREATE TABLE "${table}"`);
    }
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "mail_thread_dispositions_current_thread_idx"',
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "mail_stewardship_questions_open_fingerprint_idx"',
    );
    expect(migrationSql).not.toContain('ALTER TABLE "mail_threads"');
  });

  it("keeps texting verification recoverable and provider consent events idempotent", async () => {
    const challenges = getTableConfig(textingVerificationChallenges);
    const consentEvents = getTableConfig(textingConsentEvents);
    expect(
      challenges.columns.find((column) => column.name === "provider_verification_sid")?.notNull,
    ).toBe(false);
    expect(consentEvents.indexes.map((index) => index.config.name)).toContain(
      "texting_consent_provider_event_idx",
    );
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0073_texting_review_hardening.sql"),
      "utf8",
    );
    expect(migrationSql).toContain("DROP NOT NULL");
    expect(migrationSql).toContain('WHERE "provider_event_id" IS NOT NULL');
  });

  it("keeps budget buckets additive and category membership exclusive", async () => {
    expect(
      getTableConfig(financeBudgetTaxonomies).indexes.map((index) => index.config.name),
    ).toEqual(expect.arrayContaining(["finance_budget_taxonomies_user_active_idx"]));
    expect(getTableConfig(financeBudgetBuckets).columns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["description", "version"]),
    );
    expect(
      getTableConfig(financeBudgetBucketCategories).indexes.map((index) => index.config.name),
    ).toEqual(expect.arrayContaining(["finance_budget_bucket_categories_taxonomy_category_idx"]));
    expect(getTableConfig(financeBudgets).columns.map((column) => column.name)).toContain(
      "bucket_id",
    );
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0074_finance_budget_buckets.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('ALTER TABLE "finance_budgets" ADD COLUMN "bucket_id"');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "finance_budget_bucket_categories_taxonomy_category_idx"',
    );
  });

  it("keeps Calendar findings stable and reviews immutable", async () => {
    const findings = getTableConfig(calendarFindings);
    const reviews = getTableConfig(calendarReviews);
    expect(findings.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "calendar_findings_identity_idx",
        "calendar_findings_user_status_idx",
      ]),
    );
    expect(findings.checks.map((constraint) => constraint.name)).toEqual(
      expect.arrayContaining([
        "calendar_findings_fingerprint_check",
        "calendar_findings_status_check",
        "calendar_findings_resolution_check",
      ]),
    );
    expect(reviews.indexes.map((index) => index.config.name)).toContain(
      "calendar_reviews_user_created_idx",
    );
    expect(reviews.columns.map((column) => column.name)).not.toContain("updated_at");
    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0070_calendar_stewardship_foundations.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "calendar_findings"');
    expect(migrationSql).toContain('CREATE TABLE "calendar_reviews"');
    expect(migrationSql).toContain("^[0-9a-f]{64}$");
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "calendar_findings_identity_idx"');
    expect(migrationSql).not.toContain('ALTER TABLE "calendar_events"');
  });

  it("keeps one active, owned Finance maintenance candidate with durable private items", async () => {
    const candidates = getTableConfig(financeMaintenanceCandidates);
    const items = getTableConfig(financeMaintenanceCandidateItems);
    expect(candidates.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "user_id",
        "run_id",
        "state",
        "revision",
        "projection",
        "preparation_cursor",
        "next_ordinal",
        "discovery_revision",
        "preparation_checkpoint",
      ]),
    );
    expect(items.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "candidate_id",
        "ordinal",
        "action_kind",
        "private_payload",
        "safe_changes",
        "source_refs",
        "expected_revision",
        "fingerprint",
        "disposition",
      ]),
    );
    expect(candidates.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "finance_maintenance_candidates_active_run_idx",
        "finance_maintenance_candidates_user_state_idx",
      ]),
    );
    expect(items.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "finance_maintenance_candidate_items_candidate_ordinal_idx",
        "finance_maintenance_candidate_items_candidate_fingerprint_idx",
      ]),
    );
    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0063_finance_maintenance_candidates.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_maintenance_candidates"');
    expect(migrationSql).toContain('"grossCashSpending":0');
    expect(migrationSql).toContain('"recurringCommittedOutflow":0');
    expect(migrationSql).toContain('CREATE TABLE "finance_maintenance_candidate_items"');
    expect(migrationSql).toContain("finance_maintenance_candidates_run_user_fk");
    expect(migrationSql).toContain("workspace_maintenance_runs_id_user_id_unique");
    expect(migrationSql).toContain('"preparation_cursor" text');
    expect(migrationSql).toContain('"next_ordinal" integer DEFAULT 0 NOT NULL');
    expect(migrationSql).toContain('"discovery_revision" text');
    expect(migrationSql).toContain('"preparation_checkpoint" jsonb');
    expect(migrationSql).toContain("ON DELETE cascade");
    expect(migrationSql).toContain(
      'ALTER TABLE "workspace_maintenance_runs" DROP CONSTRAINT "workspace_maintenance_runs_status_check"',
    );
    expect(migrationSql).toContain(
      "'awaiting_agent_challenge', 'awaiting_approval', 'blocked', 'failed_recoverable'",
    );
    expect(migrationSql).toContain('DROP INDEX "workspace_maintenance_runs_open_user_domain_idx"');
  });

  it("keeps transaction allocations owned, ordered, and aligned with migration 0061", async () => {
    const merchants = getTableConfig(financeMerchants);
    const allocations = getTableConfig(financeTransactionAllocations);
    expect(merchants.columns.map((column) => column.name)).toContain("behavior");
    expect(allocations.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "user_id",
        "transaction_id",
        "category_id",
        "amount_cents",
        "allocation_order",
        "treatment",
        "rationale",
        "revision",
        "state",
        "invalidated_at",
      ]),
    );
    expect(allocations.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "finance_transaction_allocations_user_category_idx",
        "finance_transaction_allocations_transaction_order_idx",
      ]),
    );

    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0061_finance_transaction_allocations.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_transaction_allocations"');
    expect(migrationSql).toContain("\"state\" text DEFAULT 'active' NOT NULL");
    expect(migrationSql).toContain('"invalidated_at" timestamptz');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "finance_transaction_allocations_transaction_order_idx" ON "finance_transaction_allocations" USING btree ("transaction_id", "allocation_order") WHERE "state" = \'active\';',
    );
    expect(migrationSql).not.toContain('INSERT INTO "finance_transaction_allocations"');
    expect(migrationSql).toContain("finance_merchants_behavior_check");
    expect(migrationSql).toContain("finance_transaction_allocations_transaction_user_fk");
    expect(migrationSql).toContain("finance_transaction_allocations_category_user_fk");
    expect(migrationSql).toContain("ADD COLUMN \"behavior\" text DEFAULT 'unknown' NOT NULL");
    expect(
      allocations.foreignKeys.map((foreignKey) => ({
        columns: foreignKey.reference().columns.map((column) => column.name),
        foreignColumns: foreignKey.reference().foreignColumns.map((column) => column.name),
        name: foreignKey.getName(),
        onDelete: foreignKey.onDelete,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          columns: ["transaction_id", "user_id"],
          foreignColumns: ["id", "user_id"],
          name: "finance_transaction_allocations_transaction_user_fk",
          onDelete: "cascade",
        },
        {
          columns: ["category_id", "user_id"],
          foreignColumns: ["id", "user_id"],
          name: "finance_transaction_allocations_category_user_fk",
          onDelete: "restrict",
        },
      ]),
    );
    const journal = JSON.parse(
      await readFile(
        resolve(process.cwd(), "packages/database/migrations/meta/_journal.json"),
        "utf8",
      ),
    ) as { entries: Array<{ tag: string; when: number }> };
    const journalTags = journal.entries.map((entry) => entry.tag);
    const budgetBucketIndex = journalTags.indexOf("0074_finance_budget_buckets");
    expect(budgetBucketIndex).toBeGreaterThan(0);
    expect(journal.entries[budgetBucketIndex]?.when).toBeGreaterThan(
      journal.entries[budgetBucketIndex - 1]?.when ?? 0,
    );
    const mailReconciliationIndex = journalTags.indexOf(
      "0078_mail_workspace_stewardship_reconciliation",
    );
    expect(mailReconciliationIndex).toBeGreaterThan(0);
    expect(journal.entries[mailReconciliationIndex]?.when).toBeGreaterThan(
      journal.entries[mailReconciliationIndex - 1]?.when ?? 0,
    );
    const financeAutomationIndex = journalTags.indexOf("0059_finance_automation_settings");
    expect(financeAutomationIndex).toBeGreaterThanOrEqual(0);
    expect(journalTags.slice(financeAutomationIndex)).toEqual([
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
      "0090_texting_inbound_work_binding",
      "0091_texting_provider_submission_evidence",
      "0092_finance_sms_answer_provenance",
      "0093_ritual_tracking",
      "0094_workspace_preferences",
      "0095_calendar_follow_preferences",
      "0096_task_container_pins",
      "0097_task_display_preferences",
      "0098_mail_layout_preferences",
      "0099_mail_conversation_layout",
      "0100_finance_transaction_preferences",
      "0101_calendar_creation_preferences",
      "0102_task_capture_preferences",
      "0103_finance_display_account_preferences",
      "0104_finance_review_history_index",
      "0105_finance_review_history_archive",
      "0109_finance_review_history_archive_upgrade",
      "0106_finance_review_action_authority",
      "0107_finance_host_continuation",
      "0108_finance_sms_completion",
      "0110_workspace_agent_approval_provenance",
      "0111_finance_hosted_link_state",
      "0112_connector_capability_health",
      "0113_finance_host_prompt_issues",
      "0114_finance_budget_baseline_qualifications",
      "0115_finance_conversation_core",
      "0116_finance_onboarding_receipts",
      "0117_finance_planning_evidence",
      "0118_finance_preferences_legacy_access",
      "0119_finance_recurring_occurrences",
      "0120_finance_legacy_access_erasure_guard",
      "0121_oauth_access_token_rotations",
      "0122_finance_reimbursement_relationship_generation",
      "0123_finance_maintenance_execution_binding",
      "0124_finance_transaction_coverage",
      "0125_finance_bypass_confirmation_provenance",
      "0126_finance_spending_list_default",
      "0127_finance_spending_week_default",
      "0128_shared_agent_accounts",
      "0129_finance_review_batches",
      "0130_finance_provider_account_identity",
      "0131_finance_institution_branding",
      "0132_texting_agent",
      "0133_texting_workspace_messages",
      "0134_texting_host_binding",
      "0135_texting_input_snapshot",
      "0136_finance_conversation_turns",
      "0137_native_push",
      "0138_finance_host_instruction_receipts",
      "0139_finance_budget_start",
      "0140_finance_evidence_refresh",
      "0141_finance_opening_statements",
      "0142_finance_batch_corrections",
      "0143_finance_budget_start_impact",
      "0144_finance_batch_approvals",
      "0145_finance_decision_declines",
      "0146_persistent_memory",
      "0147_memory_trash_version",
      "0148_today_dashboard",
      "0149_weekly_reviews",
      "0150_workspace_decisions",
      "0151_specialist_requests",
      "0152_schedule_proposals",
      "0153_today_morning_hour",
      "0154_today_weekly_preference",
      "0155_today_dashboard_notices",
      "0156_phone_free_conversations",
      "0155_today_dashboard_notices",
      "0156_phone_free_conversations",
      "0157_mail_rule_default_naming",
      "0158_gmail_subscription_identity_v2",
      "0157_today_dashboard_notices",
      "0158_phone_free_conversations",
      "0159_managed_mail",
      "0160_managed_mail_notices",
      "0161_mail_message_html",
      "0162_mail_agent_context",
      "0163_managed_mail_status",
      "0164_mail_list_agent_management",
      "0165_mail_preferences_and_push",
      "0166_workspace_chat",
    ]);
  });

  it("keeps issued Finance prompts immutable by identity and attached to the schedule owner", async () => {
    const prompts = getTableConfig(requiredTable("automationHostPromptIssues"));
    expect(prompts.columns.map((column) => column.name)).toEqual([
      "user_id",
      "schedule_id",
      "template_version",
      "schedule_version_at_issue",
      "text",
      "issued_at",
    ]);
    expect(prompts.columns.every((column) => column.notNull)).toBe(true);
    expect(prompts.primaryKeys).toHaveLength(1);
    expect(prompts.primaryKeys[0]?.columns.map((column) => column.name)).toEqual([
      "user_id",
      "schedule_id",
      "template_version",
    ]);
    expect(prompts.primaryKeys[0]?.getName()).toBe("automation_host_prompt_issues_pkey");
    expect(
      prompts.foreignKeys.map((key) => ({
        name: key.getName(),
        table: getTableName(key.reference().foreignTable),
        columns: key.reference().columns.map((column) => column.name),
        foreignColumns: key.reference().foreignColumns.map((column) => column.name),
        onDelete: key.onDelete,
      })),
    ).toEqual([
      {
        name: "automation_host_prompt_issues_owner_fk",
        table: "automation_host_schedules",
        columns: ["user_id", "schedule_id"],
        foreignColumns: ["user_id", "id"],
        onDelete: "cascade",
      },
    ]);
    const dialect = new PgDialect();
    const checks = new Map(
      prompts.checks.map((check) => [check.name, dialect.sqlToQuery(check.value).sql]),
    );
    expect(checks.get("automation_host_prompt_issues_template_version_check")).toContain(
      '"template_version" > 0',
    );
    expect(checks.get("automation_host_prompt_issues_schedule_version_check")).toContain(
      '"schedule_version_at_issue" > 0',
    );
    expect(checks.get("automation_host_prompt_issues_text_check")).toContain(
      'length("automation_host_prompt_issues"."text") > 0',
    );
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0113_finance_host_prompt_issues.sql"),
      "utf8",
    );
    expect(migrationSql).toContain("PRIMARY KEY(user_id, schedule_id, template_version)");
    expect(migrationSql).toContain(
      "CONSTRAINT automation_host_prompt_issues_owner_fk FOREIGN KEY(user_id,schedule_id)",
    );
    expect(migrationSql).toContain(
      "REFERENCES automation_host_schedules(user_id,id) ON DELETE CASCADE",
    );
    for (const name of checks.keys()) expect(migrationSql).toContain(name);
    expect(migrationSql).not.toMatch(/\b(?:INSERT|UPDATE|ALTER)\b/i);
    const journal = JSON.parse(
      await readFile(
        resolve(process.cwd(), "packages/database/migrations/meta/_journal.json"),
        "utf8",
      ),
    ) as { entries: Array<{ tag: string; when: number }> };
    const position = journal.entries.findIndex(
      (entry) => entry.tag === "0113_finance_host_prompt_issues",
    );
    expect(position).toBeGreaterThan(0);
    expect(
      journal.entries.filter((entry) => entry.tag === "0113_finance_host_prompt_issues"),
    ).toHaveLength(1);
    expect(journal.entries[position]?.when).toBeGreaterThan(
      journal.entries[position - 1]?.when ?? 0,
    );
  });

  it("keeps SMS completion evidence bound to its signed claim, context and acknowledgement", async () => {
    const completion = getTableConfig(requiredTable("financeSmsCompletions"));
    expect(completion.foreignKeys.map((key) => key.getName())).toEqual(
      expect.arrayContaining([
        "finance_sms_completions_claim_fk",
        "finance_sms_completions_context_fk",
        "finance_sms_completions_ack_fk",
      ]),
    );
    const claim = completion.foreignKeys.find(
      (key) => key.getName() === "finance_sms_completions_claim_fk",
    );
    expect(claim?.reference().columns.map((column) => column.name)).toEqual([
      "user_id",
      "claim_id",
      "connection_id",
    ]);
    expect(claim?.onDelete).toBe("cascade");
    expect(completion.checks.map((check) => check.name)).toEqual(
      expect.arrayContaining([
        "finance_sms_completions_disposition_check",
        "finance_sms_completions_context_check",
      ]),
    );
    const migration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0108_finance_sms_completion.sql"),
      "utf8",
    );
    expect(migration).toContain("Finance SMS completion evidence is immutable");
    expect(migration).toContain("Finance SMS completion evidence remains until owner deletion");
  });

  it("keeps Finance review history ordering aligned with migration 0104", async () => {
    const reviews = getTableConfig(financeReviewCases);
    const historyIndex = reviews.indexes.find(
      (index) => index.config.name === "finance_review_cases_user_first_seen_id_idx",
    );
    expect(
      historyIndex?.config.columns.map((column) => (column as { name?: string }).name),
    ).toEqual(["user_id", "first_seen_at", "id"]);
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0104_finance_review_history_index.sql"),
      "utf8",
    );
    expect(migrationSql).toContain(
      'CREATE INDEX "finance_review_cases_user_first_seen_id_idx" ON "finance_review_cases" USING btree ("user_id", "first_seen_at" DESC, "id" DESC);',
    );
  });

  it("keeps reimbursement ownership, many-to-many credit matching, and migration 0062 aligned", async () => {
    const reimbursements = getTableConfig(financeReimbursements);
    const matches = getTableConfig(financeReimbursementMatches);
    expect(reimbursements.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "user_id",
        "allocation_id",
        "expected_amount_cents",
        "received_amount_cents",
        "payer",
        "due_date",
        "evidence",
        "status",
        "revision",
      ]),
    );
    expect(matches.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "finance_reimbursement_matches_reimbursement_credit_idx",
        "finance_reimbursement_matches_user_credit_idx",
      ]),
    );
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0062_finance_reimbursements.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_reimbursements"');
    expect(migrationSql).toContain('CREATE TABLE "finance_reimbursement_matches"');
    expect(migrationSql).toContain("finance_reimbursements_allocation_user_fk");
    expect(migrationSql).toContain("finance_reimbursement_matches_credit_user_fk");
  });

  it("stores bounded Finance action reviews without exposing their private payload", async () => {
    const reviews = getTableConfig(financeAgentActionReviews);
    const profiles = getTableConfig(financeProfiles);

    expect(reviews.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "requesting_agent_id",
        "source_refs",
        "action_kind",
        "private_payload",
        "safe_changes",
        "semantic_target_keys",
        "maintenance_run_id",
        "expected_revision",
        "fingerprint",
        "status",
      ]),
    );
    expect(reviews.indexes.map((index) => index.config.name)).toEqual([
      "finance_agent_action_reviews_user_status_idx",
      "finance_agent_action_reviews_pending_fingerprint_idx",
      "finance_agent_action_reviews_target_keys_idx",
    ]);
    const userStatusIndex = reviews.indexes.find(
      (index) => index.config.name === "finance_agent_action_reviews_user_status_idx",
    );
    const pendingFingerprintIndex = reviews.indexes.find(
      (index) => index.config.name === "finance_agent_action_reviews_pending_fingerprint_idx",
    );
    expect(userStatusIndex).toMatchObject({ config: { unique: false } });
    expect(
      userStatusIndex?.config.columns.map((column) => (column as { name?: string }).name),
    ).toEqual(["user_id", "status", "created_at"]);
    expect(pendingFingerprintIndex).toMatchObject({ config: { unique: true } });
    expect(
      pendingFingerprintIndex?.config.columns.map((column) => (column as { name?: string }).name),
    ).toEqual(["user_id", "fingerprint"]);
    const pendingFingerprintPredicate = pendingFingerprintIndex?.config.where;
    if (!pendingFingerprintPredicate)
      throw new Error("Finance pending fingerprint index must be partial.");
    expect(new PgDialect().sqlToQuery(pendingFingerprintPredicate).sql).toBe(
      '"finance_agent_action_reviews"."status" = \'pending\'',
    );
    expect(
      reviews.foreignKeys.map((foreignKey) => ({
        columns: foreignKey.reference().columns.map((column) => column.name),
        foreignColumns: foreignKey.reference().foreignColumns.map((column) => column.name),
        name: foreignKey.getName(),
        onDelete: foreignKey.onDelete,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          columns: ["user_id"],
          foreignColumns: ["id"],
          name: "finance_agent_action_reviews_user_id_users_id_fk",
          onDelete: "cascade",
        },
        {
          columns: ["maintenance_run_id"],
          foreignColumns: ["id"],
          name: "finance_agent_action_reviews_maintenance_run_id_workspace_maintenance_runs_id_fk",
          onDelete: "set null",
        },
      ]),
    );
    expect(profiles.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "household_size",
        "dependents",
        "housing_status",
        "monthly_housing_cost_cents",
        "reserve_target_months",
        "investment_risk_willingness",
        "investment_risk_capacity",
      ]),
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0060_finance_agent_action_reviews.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_agent_action_reviews"');
    expect(migrationSql).toContain('"private_payload" jsonb NOT NULL');
    expect(migrationSql).toContain("\"safe_changes\" jsonb DEFAULT '[]'::jsonb NOT NULL");
    expect(migrationSql).toContain("\"semantic_target_keys\" jsonb DEFAULT '[]'::jsonb NOT NULL");
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "finance_agent_action_reviews_pending_fingerprint_idx" ON "finance_agent_action_reviews" USING btree ("user_id", "fingerprint") WHERE "status" = \'pending\'',
    );
    expect(migrationSql).toContain('CREATE INDEX "finance_agent_action_reviews_user_status_idx"');
    expect(migrationSql).toContain('CREATE INDEX "finance_agent_action_reviews_target_keys_idx"');
    expect(migrationSql).toContain('ADD COLUMN "household_size" integer');
    expect(migrationSql).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE)\b/mu);
    expect(migrationSql).not.toMatch(/https?:\/\//u);
  });

  it("persists one default-off Finance review bypass setting per user", async () => {
    const settings = getTableConfig(financeAutomationSettings);

    expect(settings.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining(["user_id", "review_bypass_enabled", "created_at", "updated_at"]),
    );
    expect(settings.columns.find((column) => column.name === "user_id")?.primary).toBe(true);

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0059_finance_automation_settings.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_automation_settings"');
    expect(migrationSql).toContain('"review_bypass_enabled" boolean DEFAULT false NOT NULL');
    expect(migrationSql).not.toMatch(/^\s*(?:UPDATE|DELETE\s+FROM)\b/mu);
  });

  it("enforces Task List and Project ownership, names, lifecycle, and idempotency", async () => {
    const lists = getTableConfig(requiredTable("taskLists"));
    const projects = getTableConfig(requiredTable("taskProjects"));

    expect(lists.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "kind",
        "name",
        "normalized_name",
        "description",
        "color",
        "icon",
        "availability",
        "revision",
        "create_idempotency_key",
        "create_idempotency_fingerprint",
        "archived_at",
        "deleted_at",
        "created_at",
        "updated_at",
      ]),
    );
    expect(lists.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "task_lists_inbox_per_user_idx",
        "task_lists_active_name_idx",
        "task_lists_ownership_idx",
      ]),
    );
    expect(lists.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "task_lists_kind_check",
        "task_lists_icon_check",
        "task_lists_availability_check",
        "task_lists_revision_check",
        "task_lists_create_idempotency_check",
      ]),
    );

    const taskListIconMigration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0076_task_list_icons.sql"),
      "utf8",
    );
    expect(taskListIconMigration).toContain("ADD COLUMN \"icon\" text DEFAULT 'list' NOT NULL");
    expect(taskListIconMigration).toContain('ADD CONSTRAINT "task_lists_icon_check"');
    expect(taskListIconMigration).not.toMatch(/^\s*(?:UPDATE|DELETE\s+FROM)\b/mu);

    expect(projects.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "list_id",
        "name",
        "normalized_name",
        "notes",
        "why",
        "target_date",
        "lifecycle",
        "availability",
        "revision",
        "create_idempotency_key",
        "create_idempotency_fingerprint",
        "completed_at",
        "cancelled_at",
        "archived_at",
        "deleted_at",
        "created_at",
        "updated_at",
      ]),
    );
    expect(projects.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining(["task_projects_active_name_idx", "task_projects_location_idx"]),
    );
    expect(projects.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "task_projects_lifecycle_check",
        "task_projects_availability_check",
        "task_projects_revision_check",
        "task_projects_create_idempotency_check",
      ]),
    );
    expect(
      projects.foreignKeys.map((candidate) => {
        const reference = candidate.reference();
        return {
          columns: reference.columns.map((column) => column.name),
          foreignColumns: reference.foreignColumns.map((column) => column.name),
          foreignTable: getTableName(reference.foreignTable),
        };
      }),
    ).toContainEqual({
      columns: ["list_id", "user_id"],
      foreignColumns: ["id", "user_id"],
      foreignTable: "task_lists",
    });

    const listNameIndex = lists.indexes.find(
      (candidate) => candidate.config.name === "task_lists_active_name_idx",
    );
    const projectNameIndex = projects.indexes.find(
      (candidate) => candidate.config.name === "task_projects_active_name_idx",
    );
    if (!listNameIndex?.config.where || !projectNameIndex?.config.where) {
      throw new Error("Task container name indexes must exclude only soft-deleted rows.");
    }
    const dialect = new PgDialect();
    expect(dialect.sqlToQuery(listNameIndex.config.where).sql).toContain(
      '"task_lists"."deleted_at" is null',
    );
    expect(dialect.sqlToQuery(projectNameIndex.config.where).sql).toContain(
      '"task_projects"."deleted_at" is null',
    );
  });

  it("keeps Task-only Reminder organization fields kind-sensitive and ownership-safe", () => {
    const mixedRows = getTableConfig(requiredTable("reminders"));

    expect(mixedRows.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "task_list_id",
        "task_project_id",
        "task_why",
        "task_lifecycle",
        "task_revision",
        "task_cancelled_at",
        "task_create_idempotency_key",
        "task_create_idempotency_fingerprint",
      ]),
    );
    expect(mixedRows.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "reminders_kind_check",
        "reminders_priority_check",
        "reminders_legacy_status_check",
        "reminders_task_revision_check",
        "reminders_task_create_idempotency_check",
        "reminders_task_fields_check",
      ]),
    );
    expect(mixedRows.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining(["reminders_task_list_idx", "reminders_task_project_idx"]),
    );
    expect(
      mixedRows.foreignKeys.map((candidate) => {
        const reference = candidate.reference();
        return {
          columns: reference.columns.map((column) => column.name),
          foreignColumns: reference.foreignColumns.map((column) => column.name),
          foreignTable: getTableName(reference.foreignTable),
        };
      }),
    ).toEqual(
      expect.arrayContaining([
        {
          columns: ["task_list_id", "user_id"],
          foreignColumns: ["id", "user_id"],
          foreignTable: "task_lists",
        },
        {
          columns: ["task_project_id", "user_id", "task_list_id"],
          foreignColumns: ["id", "user_id", "list_id"],
          foreignTable: "task_projects",
        },
      ]),
    );
  });

  it("keeps workspace maintenance runs durable, exclusive, and claimable", async () => {
    const runs = getTableConfig(workspaceMaintenanceRuns);
    const steps = getTableConfig(workspaceMaintenanceSteps);

    expect(runs.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "domain",
        "scope",
        "status",
        "rulebook_version",
        "source_snapshot",
        "checkpoint",
        "lease_claim_id",
        "lease_expires_at",
        "retry_at",
        "last_safe_error",
        "settled_result",
      ]),
    );
    expect(runs.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "workspace_maintenance_runs_open_user_domain_idx",
        "workspace_maintenance_runs_claimable_idx",
      ]),
    );
    expect(steps.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "workspace_maintenance_steps_run_step_idx",
        "workspace_maintenance_steps_run_idempotency_idx",
      ]),
    );
    expect(steps.columns.map((column) => column.name)).toContain("attempt_claim_id");
    expect(runs.checks.map((candidate) => candidate.name)).toContain(
      "workspace_maintenance_runs_retry_check",
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0056_workspace_maintenance_runs.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "workspace_maintenance_runs"');
    expect(migrationSql).toContain('CREATE TABLE "workspace_maintenance_steps"');
    expect(migrationSql).toContain(
      "WHERE \"status\" IN ('queued', 'running', 'awaiting_approval', 'blocked', 'failed_recoverable')",
    );
    expect(migrationSql).not.toMatch(/^\s*(?:UPDATE|DELETE\s+FROM)\b/mu);
    expect(migrationSql).not.toMatch(/https?:\/\//u);
  });

  it("keeps Finance synchronization health and expiring claims aligned", async () => {
    const table = getTableConfig(financeAccounts);
    expect(table.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "sync_state",
        "sync_claim_id",
        "sync_claim_expires_at",
        "last_sync_attempt_at",
        "next_sync_at",
        "sync_error",
        "sync_error_code",
        "sync_error_category",
        "sync_recovery",
        "sync_failure_count",
      ]),
    );
    expect(table.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "finance_accounts_sync_due_idx",
        "finance_accounts_sync_claim_idx",
        "finance_accounts_sync_initialization_idx",
      ]),
    );
    expect(table.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "finance_accounts_sync_claim_check",
        "finance_accounts_sync_failure_count_check",
        "finance_accounts_sync_failure_check",
      ]),
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0055_finance_sync_health.sql"),
      "utf8",
    );
    expect(migrationSql).toContain("ADD COLUMN \"sync_state\" text DEFAULT 'stale' NOT NULL");
    expect(migrationSql).toContain('ADD COLUMN "sync_claim_expires_at" timestamptz');
    expect(migrationSql).toContain('CREATE INDEX "finance_accounts_sync_due_idx"');
    expect(migrationSql).toContain('CREATE INDEX "finance_accounts_sync_claim_idx"');
    expect(migrationSql).toContain('CREATE INDEX "finance_accounts_sync_initialization_idx"');
    expect(migrationSql).not.toMatch(/\bUPDATE "finance_accounts"/u);
    expect(migrationSql).not.toMatch(/https?:\/\//u);
  });

  it("keeps Finance provider evidence separate from user planning semantics", async () => {
    const table = getTableConfig(financeAccounts);
    expect(table.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "kind_source",
        "provider_type",
        "provider_subtype",
        "include_in_planning",
        "ownership_type",
        "ownership_share_bps",
      ]),
    );
    expect(table.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "finance_accounts_kind_source_check",
        "finance_accounts_provider_type_check",
        "finance_accounts_ownership_check",
      ]),
    );
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0072_finance_account_semantics.sql"),
      "utf8",
    );
    expect(migrationSql).toContain("ADD COLUMN \"ownership_type\" text DEFAULT 'unknown' NOT NULL");
    expect(migrationSql).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE)\b/mu);
    const ownershipConstraintSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0075_finance_ownership_constraint.sql"),
      "utf8",
    );
    expect(ownershipConstraintSql).toContain('"ownership_share_bps" IS NOT NULL');
    expect(ownershipConstraintSql).toContain("NOT VALID");
  });

  it("keeps Provider Item synchronization authority isolated from Finance account projections", async () => {
    const items = getTableConfig(financeProviderItems);
    const accounts = getTableConfig(financeAccounts);

    expect(items.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "provider",
        "provider_item_id",
        "legacy_grouping_key",
        "encrypted_credentials",
        "sync_cursor",
        "sync_state",
        "sync_claim_id",
        "sync_claim_owner",
        "sync_claim_generation",
        "sync_claim_started_at",
        "sync_claim_expires_at",
        "last_sync_attempt_at",
        "next_sync_at",
        "sync_error",
        "sync_error_code",
        "sync_error_category",
        "sync_recovery",
        "sync_failure_count",
        "last_synced_at",
        "created_at",
        "updated_at",
      ]),
    );
    expect(items.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "finance_provider_items_remote_identity_idx",
        "finance_provider_items_legacy_identity_idx",
        "finance_provider_items_sync_due_idx",
        "finance_provider_items_sync_claim_recovery_idx",
      ]),
    );
    expect(items.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "finance_provider_items_provider_check",
        "finance_provider_items_identity_check",
        "finance_provider_items_sync_claim_check",
        "finance_provider_items_sync_claim_generation_check",
        "finance_provider_items_sync_failure_check",
      ]),
    );
    expect(
      accounts.columns.find((column) => column.name === "provider_item_record_id"),
    ).toMatchObject({
      name: "provider_item_record_id",
      notNull: false,
    });
    expect(accounts.indexes.map((candidate) => candidate.config.name)).toContain(
      "finance_accounts_provider_item_record_id_idx",
    );
    expect(accounts.foreignKeys.map((key) => key.getName())).toContain(
      "finance_accounts_provider_item_record_id_finance_provider_items_id_fk",
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0058_finance_provider_items.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('CREATE TABLE "finance_provider_items"');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "finance_provider_items_remote_identity_idx" ON "finance_provider_items" USING btree ("user_id", "provider", "provider_item_id") WHERE "provider_item_id" IS NOT NULL',
    );
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "finance_provider_items_legacy_identity_idx" ON "finance_provider_items" USING btree ("user_id", "provider", "legacy_grouping_key") WHERE "legacy_grouping_key" IS NOT NULL',
    );
    expect(migrationSql).toContain("finance_provider_items_identity_check");
    expect(migrationSql).toContain("finance_provider_items_sync_claim_check");
    expect(migrationSql).toContain("finance_provider_items_sync_failure_check");
    expect(migrationSql).toContain('ADD COLUMN "provider_item_record_id" uuid');
    expect(migrationSql).toContain(
      'FOREIGN KEY ("provider_item_record_id") REFERENCES "public"."finance_provider_items"("id") ON DELETE set null',
    );
    expect(migrationSql).toContain('CREATE INDEX "finance_accounts_provider_item_record_id_idx"');
    expect(migrationSql).not.toMatch(/^\s*(?:INSERT|UPDATE|DELETE)\b/mu);
    expect(migrationSql).not.toMatch(/https?:\/\//u);
    expect(migrationSql).not.toMatch(
      /(?:access[_ -]?token|client[_ -]?secret|credential[_ -]?value)/iu,
    );
  });

  it("keeps nullable authoritative Finance currency evidence without backfilling old rows", async () => {
    const accounts = getTableConfig(financeAccounts);
    const transactions = getTableConfig(financeTransactions);
    expect(accounts.columns.map((column) => column.name)).toContain("currency_code");
    expect(transactions.columns.map((column) => column.name)).toContain("currency_code");
    expect(accounts.checks.map((candidate) => candidate.name)).toContain(
      "finance_accounts_currency_code_check",
    );
    expect(transactions.checks.map((candidate) => candidate.name)).toContain(
      "finance_transactions_currency_code_check",
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0057_finance_currency_evidence.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('ADD COLUMN "currency_code" text');
    expect(migrationSql).toContain("finance_accounts_currency_code_check");
    expect(migrationSql).toContain("finance_transactions_currency_code_check");
    expect(migrationSql).not.toMatch(/^\s*(?:UPDATE|DELETE\s+FROM)\b/mu);
    expect(migrationSql).not.toMatch(/\bDEFAULT\b/u);
  });

  it("keeps connector notification storage bounded and coalesced", async () => {
    const subscriptions = getTableConfig(connectorSubscriptions);
    const triggers = getTableConfig(connectorSyncTriggers);
    expect(subscriptions.indexes.map((index) => index.config.name)).toEqual(
      expect.arrayContaining([
        "connector_subscriptions_identity_idx",
        "connector_subscriptions_channel_idx",
        "connector_subscriptions_due_idx",
      ]),
    );
    expect(triggers.indexes.map((index) => index.config.name)).toContain(
      "connector_sync_triggers_due_idx",
    );
    expect(triggers.checks.map((constraint) => constraint.name)).toEqual(
      expect.arrayContaining([
        "connector_sync_triggers_reason_check",
        "connector_sync_triggers_count_check",
        "connector_sync_triggers_time_check",
        "connector_sync_triggers_claim_check",
      ]),
    );
    expect(calendarAccounts.mailSyncToken.name).toBe("mail_sync_token");
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0052_connector_notifications.sql"),
      "utf8",
    );
    expect(migrationSql).toContain("NULLS NOT DISTINCT");
    expect(migrationSql).toContain("ON DELETE cascade");
    expect(migrationSql).toContain('"notification_count" BETWEEN 1 AND 1000000');
  });

  it("keeps approval snapshot integrity identical in the schema and migration", async () => {
    const check = getTableConfig(domainProfileApprovals).checks.find(
      (candidate) => candidate.name === "domain_profile_approvals_snapshot_check",
    );
    if (!check) throw new Error("Approval snapshot check is missing from the canonical schema.");
    const schemaSql = new PgDialect().sqlToQuery(check.value).sql;
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0041_domain_profile_approvals.sql"),
      "utf8",
    );

    expect(schemaSql).toContain(
      `AND "domain_profile_approvals"."profile"->>'status' = 'active') IS TRUE`,
    );
    expect(migrationSql).toContain(`AND "profile"->>'status' = 'active'\n\t\t\t) IS TRUE`);
  });

  it("keeps the Finance setup checkpoint in its own schema expansion", async () => {
    const approvalMigration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0041_domain_profile_approvals.sql"),
      "utf8",
    );
    const checkpointMigration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0043_finance_setup_backfill_state.sql"),
      "utf8",
    );

    expect(approvalMigration).not.toContain("finance_setup_backfill_state");
    expect(checkpointMigration).toContain('CREATE TABLE "finance_setup_backfill_state"');
    expect(checkpointMigration).toContain('"categories_complete" boolean DEFAULT false NOT NULL');
    expect(checkpointMigration).toContain('"profiles_complete" boolean DEFAULT false NOT NULL');
  });

  it("indexes memory sources by record and links by related record in the schema and 0147", async () => {
    const indexColumns = (table: PgTable, name: string) =>
      getTableConfig(table)
        .indexes.find((index) => index.config.name === name)
        ?.config.columns.map((column) => ("name" in column ? column.name : undefined));
    expect(
      indexColumns(requiredTable("knowledgeSources"), "knowledge_sources_owner_record_idx"),
    ).toEqual(["user_id", "record_id"]);
    expect(
      indexColumns(
        requiredTable("knowledgeRelationships"),
        "knowledge_relationships_owner_related_idx",
      ),
    ).toEqual(["user_id", "related_record_id"]);
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0147_memory_trash_version.sql"),
      "utf8",
    );
    expect(migrationSql).toContain(
      "CREATE INDEX knowledge_sources_owner_record_idx ON knowledge_sources (user_id, record_id);",
    );
    expect(migrationSql).toContain(
      "CREATE INDEX knowledge_relationships_owner_related_idx ON knowledge_relationships (user_id, related_record_id);",
    );
  });

  it("keeps durable Mail work claims and migration indexes aligned", async () => {
    const table = getTableConfig(mailRuleWorkItems);
    const claimCheck = table.checks.find(
      (candidate) => candidate.name === "mail_rule_work_claim_state_check",
    );
    if (!claimCheck) throw new Error("Durable Mail work claim check is missing.");
    const fingerprintCheck = table.checks.find(
      (candidate) => candidate.name === "mail_rule_work_action_fingerprint_check",
    );
    if (!fingerprintCheck) throw new Error("Durable Mail work fingerprint check is missing.");
    const providerEffectCheck = table.checks.find(
      (candidate) => candidate.name === "mail_rule_work_provider_effect_check",
    );
    if (!providerEffectCheck)
      throw new Error("Durable Mail work provider-effect check is missing.");
    const schemaSql = new PgDialect().sqlToQuery(claimCheck.value).sql;
    const fingerprintSql = new PgDialect().sqlToQuery(fingerprintCheck.value).sql;
    const providerEffectSql = new PgDialect().sqlToQuery(providerEffectCheck.value).sql;
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0044_durable_mail_rule_work.sql"),
      "utf8",
    );
    expect(schemaSql).toContain(`"mail_rule_work_items"."status" = 'claimed'`);
    expect(schemaSql).toContain(`"mail_rule_work_items"."claim_id" IS NOT NULL`);
    expect(fingerprintSql).toContain(`~ '^[0-9a-f]{64}$'`);
    expect(providerEffectSql).toContain(`'indeterminate'`);
    expect(providerEffectSql).toContain(`'applied'`);
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "mail_rule_work_identity_idx"');
    expect(migrationSql).toContain('"rule_version",\n\t\t"profile_version"');
    expect(migrationSql).toContain('CREATE INDEX "mail_rule_work_due_idx"');
    expect(migrationSql).toContain('CREATE INDEX "mail_rule_work_thread_status_idx"');
    expect(migrationSql).toContain('CREATE INDEX "mail_rule_work_user_status_idx"');
    expect(migrationSql).toContain('"attempt_count" >= 0 AND "attempt_count" <= 5');
    expect(migrationSql).toContain("\"status\" IN ('succeeded', 'failed')");
  });

  it("keeps Mail-to-Calendar source identity and preview-only intake aligned", async () => {
    const table = getTableConfig(mailCalendarCommitmentIntakes);
    const fingerprintCheck = table.checks.find(
      (candidate) => candidate.name === "mail_calendar_commitment_intake_source_fingerprint_check",
    );
    if (!fingerprintCheck) throw new Error("Commitment intake fingerprint check is missing.");
    const accountAddressCheck = table.checks.find(
      (candidate) =>
        candidate.name === "mail_calendar_commitment_intake_account_address_hint_hash_check",
    );
    if (!accountAddressCheck)
      throw new Error("Commitment intake account-address check is missing.");
    const authorityStatusCheck = table.checks.find(
      (candidate) => candidate.name === "mail_calendar_commitment_intake_authority_status_check",
    );
    if (!authorityStatusCheck)
      throw new Error("Commitment intake authority/status check is missing.");
    const schemaSql = new PgDialect().sqlToQuery(fingerprintCheck.value).sql;
    const accountAddressSql = new PgDialect().sqlToQuery(accountAddressCheck.value).sql;
    const authorityStatusSql = new PgDialect().sqlToQuery(authorityStatusCheck.value).sql;
    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0045_mail_calendar_commitment_intake.sql",
      ),
      "utf8",
    );
    const renameMigrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0046_mail_calendar_account_hint.sql"),
      "utf8",
    );
    const uidValidityMigrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0047_icloud_uidvalidity_identity.sql"),
      "utf8",
    );
    expect(schemaSql).toContain(`"idempotency_key" ~ '^[0-9a-f]{64}$'`);
    expect(accountAddressSql).toContain(`"provider_account_address_hint_hash" IS NULL`);
    expect(renameMigrationSql).toContain(
      'RENAME COLUMN "authenticated_account_address_hash" TO "provider_account_address_hint_hash"',
    );
    expect(renameMigrationSql).toContain(
      'DELETE FROM "mail_calendar_commitment_intakes" AS "intake"',
    );
    expect(renameMigrationSql).toContain('DELETE FROM "mail_messages" AS "message"');
    expect(renameMigrationSql).toContain(`"account"."provider" = 'icloud'`);
    expect(uidValidityMigrationSql).toContain(
      'DELETE FROM "mail_calendar_commitment_intakes" AS "intake"',
    );
    expect(uidValidityMigrationSql).toContain(
      'ALTER TABLE "mailboxes" ADD COLUMN "provider_revision" text',
    );
    expect(uidValidityMigrationSql).toContain('UPDATE "mail_threads" AS "thread"');
    expect(uidValidityMigrationSql).toContain('"deleted_at" = CURRENT_TIMESTAMP');
    expect(uidValidityMigrationSql).not.toContain('DELETE FROM "mail_threads" AS "thread"');
    expect(authorityStatusSql).toContain(`"authority" <> 'provider_projected_unverified'`);
    expect(renameMigrationSql).toContain("\"authority\" <> 'provider_projected_unverified'");
    expect(migrationSql).toContain('"provider_mailbox_ids" jsonb');
    expect(migrationSql).toContain('"provider_revision" text');
    expect(migrationSql).toContain('"source_message_mailbox_ids" jsonb');
    expect(migrationSql).toContain('"source_message_revision" text');
    expect(migrationSql).toContain(
      'CREATE UNIQUE INDEX "mail_calendar_commitment_intake_identity_idx"',
    );
    expect(migrationSql).toContain('"account_id",\n\t\t"remote_message_id",\n\t\t"remote_part_id"');
    expect(migrationSql).toContain(
      "\"authority\" IN ('provider_projected_unverified', 'server_verified')",
    );
    expect(migrationSql).toContain(
      "\"status\" IN ('preview_only', 'pending', 'claimed', 'reconcile', 'succeeded', 'failed')",
    );
  });

  it("keeps connector sync generation and claim state aligned", async () => {
    const table = getTableConfig(calendarAccounts);
    const generationCheck = table.checks.find(
      (candidate) => candidate.name === "calendar_accounts_sync_generation_check",
    );
    const claimCheck = table.checks.find(
      (candidate) => candidate.name === "calendar_accounts_sync_claim_check",
    );
    if (!generationCheck || !claimCheck) {
      throw new Error("Connector sync generation checks are missing.");
    }
    const generationSql = new PgDialect().sqlToQuery(generationCheck.value).sql;
    const claimSql = new PgDialect().sqlToQuery(claimCheck.value).sql;
    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0048_connector_sync_generation.sql"),
      "utf8",
    );

    expect(generationSql).toContain(`"calendar_accounts"."sync_generation" >= 0`);
    expect(claimSql).toContain(`"calendar_accounts"."sync_status" = 'syncing'`);
    expect(claimSql).toContain(`"calendar_accounts"."sync_claim_id" IS NOT NULL`);
    expect(migrationSql).toContain('ADD COLUMN "sync_generation" integer DEFAULT 0 NOT NULL');
    expect(migrationSql).toContain('ADD COLUMN "sync_claim_id" uuid');
    expect(migrationSql).toContain(`WHERE "sync_status" = 'syncing'`);
  });

  it("stores typed connector health and safely backfills legacy failures", async () => {
    const table = getTableConfig(calendarAccounts);
    expect(table.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "sync_error_code",
        "sync_error_category",
        "sync_recovery",
        "sync_failure_count",
        "last_sync_attempt_at",
        "next_sync_at",
      ]),
    );
    expect(table.indexes.map((candidate) => candidate.config.name)).toContain(
      "calendar_accounts_sync_due_idx",
    );
    expect(table.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining([
        "calendar_accounts_sync_failure_count_check",
        "calendar_accounts_sync_recovery_check",
      ]),
    );

    const migrationSql = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0050_connector_sync_health.sql"),
      "utf8",
    );
    expect(migrationSql).toContain('ADD COLUMN "sync_error_code" text');
    expect(migrationSql).toContain('ADD COLUMN "sync_error_category" text');
    expect(migrationSql).toContain('ADD COLUMN "sync_recovery" text');
    expect(migrationSql).toContain('ADD COLUMN "sync_failure_count" integer DEFAULT 0 NOT NULL');
    expect(migrationSql).toContain('ADD COLUMN "last_sync_attempt_at" timestamptz');
    expect(migrationSql).toContain('ADD COLUMN "next_sync_at" timestamptz');
    expect(migrationSql).toContain(
      "This connection was interrupted. ilo will retry automatically.",
    );
    expect(migrationSql).toContain("'legacy_sync_failure'");
    expect(migrationSql).toContain("'automatic'");
    expect(migrationSql).toContain('"sync_failure_count" = 1');
    expect(migrationSql).toContain('"next_sync_at" = NOW()');
    expect(migrationSql).not.toMatch(/"sync_error_code"\s*=\s*"sync_error"/u);
    expect(migrationSql).not.toMatch(/"sync_error_category"\s*=\s*"sync_error"/u);
    expect(migrationSql).not.toMatch(/"sync_recovery"\s*=\s*"sync_error"/u);
  });

  it("keeps connector authorization attempt lifecycle aligned with its migration", async () => {
    const table = getTableConfig(oauthStates);
    expect(table.columns.map((column) => column.name)).toEqual(
      expect.arrayContaining([
        "status",
        "outcome_code",
        "connected_account_id",
        "redirect_uri",
        "completed_at",
        "request_id",
      ]),
    );
    expect(table.indexes.map((candidate) => candidate.config.name)).toEqual(
      expect.arrayContaining([
        "oauth_states_expiry_idx",
        "oauth_states_status_expiry_idx",
        "oauth_states_user_created_idx",
      ]),
    );
    expect(table.checks.map((candidate) => candidate.name)).toEqual(
      expect.arrayContaining(["oauth_states_status_check", "oauth_states_lifecycle_check"]),
    );

    const migrationSql = await readFile(
      resolve(
        process.cwd(),
        "packages/database/migrations/0051_connector_authorization_attempts.sql",
      ),
      "utf8",
    );
    expect(migrationSql).toContain("ADD COLUMN \"status\" text DEFAULT 'pending' NOT NULL");
    expect(migrationSql).toContain("\"outcome_code\" = 'legacy_consumed'");
    expect(migrationSql).toContain('"completed_at" = "consumed_at"');
    expect(migrationSql).toContain('CREATE INDEX "oauth_states_status_expiry_idx"');
    expect(migrationSql).toContain('CREATE INDEX "oauth_states_user_created_idx"');
    const expiryIndexMigration = await readFile(
      resolve(process.cwd(), "packages/database/migrations/0053_oauth_states_expiry_index.sql"),
      "utf8",
    );
    expect(expiryIndexMigration).toContain('CREATE INDEX "oauth_states_expiry_idx"');
  });
});
