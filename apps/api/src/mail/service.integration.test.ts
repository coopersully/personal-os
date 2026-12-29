import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import {
  attentionItems,
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  domainProfiles,
  mailboxes,
  mailCalendarCommitmentIntakes,
  mailDrafts,
  mailHandledActions,
  mailMessages,
  mailRules,
  mailRuleWorkItems,
  mailThreads,
  managedMailDecisions,
  migrateDatabase,
} from "@personal-os/database";
import {
  historicalMigrations,
  historicalUsers,
} from "@personal-os/database/historical-migrations.fixture";
import type { ConnectedAccountHealth } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { type ConnectedMailGateway, MailProviderRejectedError } from "../connectors/service.js";
import { errorResponse } from "../errors.js";
import { projectReconnect } from "../review-projections/helpers.js";
import { registerMailRoutes } from "../routes/mail.js";
import { migrationsWithout } from "../test-migrations.js";
import type { AppEnv } from "../types.js";
import { invoiceDeliveryJourney } from "./invoice-journey.test-support.js";
import { durableMailRuleActionFingerprint } from "./rule-work.js";
import { createMailService } from "./service.js";

describe.sequential("mail service", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let service: ReturnType<typeof createMailService>;
  let userId: string;
  let enabledAccountId: string;
  let disabledAccountId: string;
  let inboxId: string;
  let customLabelId: string;
  let profileId: string;
  let threadId: string;
  let secondThreadId: string;
  let legacyRuleId: string;
  let legacyDisabledApprovedRuleId: string;
  let temporaryMigrationsFolder: string | null = null;
  let setupMigrationsFolder: string | null = null;
  const gateway = {
    readOriginalBodies: vi.fn<NonNullable<ConnectedMailGateway["readOriginalBodies"]>>(
      async () => new Map(),
    ),
    downloadAttachment: vi.fn<NonNullable<ConnectedMailGateway["downloadAttachment"]>>(async () =>
      Buffer.from("test"),
    ),
    sendCapability: vi.fn<NonNullable<ConnectedMailGateway["sendCapability"]>>(
      async () => "available",
    ),
    send: vi.fn(async () => undefined),
    update: vi.fn<ConnectedMailGateway["update"]>(async () => undefined),
  };
  const mutationContext = (requestId: string) => ({
    principal: {
      actorId: userId,
      actorType: "user" as const,
      scopes: new Set(["mail:read" as const, "mail:write" as const]),
      userId,
    },
    requestId,
  });

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withDatabase("personal_os")
      .withUsername("personal_os")
      .withPassword("personal_os")
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    const migrationsFolder = historicalMigrations();
    temporaryMigrationsFolder = await migrationsWithout(migrationsFolder, "personal-os-mail-", [
      "0038_agent_setup_foundation",
      "0039_mail_exact_match_policy_normalization",
      "0040_mail_draft_send_claim",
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
    ]);
    await migrateDatabase(database.db, temporaryMigrationsFolder);
    const [user] = await database.db
      .insert(historicalUsers)
      .values({
        displayName: "Mail Test",
        email: "mail@example.com",
        passwordHash: "unused",
        planningTimezone: "UTC",
      })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    const legacyRule = await database.pool.query<{ id: string }>(
      `INSERT INTO mail_rules (user_id, name, query, action, enabled)
       VALUES ($1, 'Legacy archive', 'legacy newsletter', 'archive', true)
       RETURNING id`,
      [userId],
    );
    const migratedRuleId = legacyRule.rows[0]?.id;
    if (!migratedRuleId) throw new Error("Legacy rule fixture was not created.");
    legacyRuleId = migratedRuleId;
    setupMigrationsFolder = await migrationsWithout(migrationsFolder, "personal-os-mail-setup-", [
      "0039_mail_exact_match_policy_normalization",
      "0040_mail_draft_send_claim",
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
    ]);
    await migrateDatabase(database.db, setupMigrationsFolder);
    const legacyDisabledApproved = await database.pool.query<{ id: string }>(
      `INSERT INTO mail_rules (
         user_id, name, query, action, enabled, policy, version
       )
       VALUES (
         $1, 'Legacy disabled approval', 'legacy disabled', 'mark_read', false, 'approved_rule', 1
       )
       RETURNING id`,
      [userId],
    );
    const disabledApprovedId = legacyDisabledApproved.rows[0]?.id;
    if (!disabledApprovedId) throw new Error("Legacy disabled-approved fixture was not created.");
    legacyDisabledApprovedRuleId = disabledApprovedId;
    await database.pool.query(
      `UPDATE mail_rules
       SET confidence_threshold_basis_points = 9000
       WHERE id = $1`,
      [legacyRuleId],
    );
    await migrateDatabase(database.db, migrationsFolder);
    // Adopt the schema baseline and apply the active migrations after it.
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [enabled, disabled] = await database.db
      .insert(calendarAccounts)
      .values([
        {
          calendarEnabled: true,
          email: "enabled@example.com",
          label: "Enabled",
          mailEnabled: true,
          provider: "google",
          providerAccountId: "enabled",
          userId,
        },
        {
          calendarEnabled: true,
          email: "disabled@example.com",
          label: "Disabled",
          mailEnabled: false,
          provider: "google",
          providerAccountId: "disabled",
          userId,
        },
      ])
      .returning();
    if (!enabled || !disabled) throw new Error("Fixture accounts were not created.");
    enabledAccountId = enabled.id;
    disabledAccountId = disabled.id;
    const [inbox, sent, customLabel] = await database.db
      .insert(mailboxes)
      .values([
        {
          accountId: enabled.id,
          name: "Inbox",
          provider: "google",
          remoteMailboxId: "INBOX",
          role: "inbox",
          totalCount: 2,
          unreadCount: 1,
          userId,
        },
        {
          accountId: enabled.id,
          name: "Sent",
          provider: "google",
          remoteMailboxId: "SENT",
          role: "sent",
          totalCount: 1,
          unreadCount: 0,
          userId,
        },
        {
          accountId: enabled.id,
          name: "Orders",
          provider: "google",
          remoteMailboxId: "Label_Orders",
          role: "custom",
          totalCount: 0,
          unreadCount: 0,
          userId,
        },
      ])
      .returning();
    if (!inbox || !sent || !customLabel) throw new Error("Fixture mailboxes were not created.");
    inboxId = inbox.id;
    customLabelId = customLabel.id;
    const [profile] = await database.db
      .insert(domainProfiles)
      .values({
        categories: [],
        domain: "mail",
        instructions: [],
        objective: "Keep mail useful.",
        preferences: {},
        sourceContexts: [],
        status: "draft",
        summary: "Mail setup.",
        userId,
      })
      .returning();
    if (!profile) throw new Error("Fixture profile was not created.");
    profileId = profile.id;
    await database.db.insert(mailboxes).values({
      accountId: disabled.id,
      name: "Hidden inbox",
      provider: "google",
      remoteMailboxId: "INBOX",
      role: "inbox",
      userId,
    });
    const [thread] = await database.db
      .insert(mailThreads)
      .values({
        accountId: enabled.id,
        bodyText: "Full body",
        from: { address: "ada@example.com", name: "Ada" },
        messageCount: 2,
        provider: "google",
        receivedAt: new Date("2026-07-15T13:00:00.000Z"),
        remoteMailboxIds: ["INBOX", "MISSING"],
        remoteThreadId: "thread-1",
        snippet: "Project preview",
        starred: true,
        subject: "Project update",
        to: [{ address: "mail@example.com", name: null }],
        unread: true,
        userId,
      })
      .returning();
    if (!thread) throw new Error("Fixture thread was not created.");
    threadId = thread.id;
    const [secondThread] = await database.db
      .insert(mailThreads)
      .values({
        accountId: enabled.id,
        bodyText: "Second body",
        from: { address: "other@example.com", name: "Other" },
        provider: "google",
        receivedAt: new Date("2026-07-15T12:00:00.000Z"),
        remoteMailboxIds: ["SENT"],
        remoteThreadId: "thread-2",
        snippet: "Different preview",
        starred: false,
        subject: "Another note",
        to: [],
        unread: false,
        userId,
      })
      .returning();
    if (!secondThread) throw new Error("Second thread fixture was not created.");
    secondThreadId = secondThread.id;
    service = createMailService({
      db: database.db,
      gateway,
      now: () => new Date("2026-07-16T12:00:00.000Z"),
      reviewSigningKey: "mail-review-signing-key-for-tests",
    });
  }, 120_000);

  afterAll(async () => {
    await database.close();
    await container.stop();
    if (temporaryMigrationsFolder)
      await rm(temporaryMigrationsFolder, { force: true, recursive: true });
    if (setupMigrationsFolder) await rm(setupMigrationsFolder, { force: true, recursive: true });
  });

  afterEach(async () => {
    await database.db.delete(mailRuleWorkItems);
  });

  it("preserves and normalizes legacy rules through the setup migration", async () => {
    const [stored] = await database.db
      .select()
      .from(mailRules)
      .where(eq(mailRules.id, legacyRuleId));
    expect(stored).toMatchObject({
      actions: [{ afterDays: 0, mailboxId: null, type: "archive" }],
      condition: { field: "any", operator: "contains", value: "legacy newsletter" },
      enabled: true,
      legacyAction: "archive",
      legacyQuery: "legacy newsletter",
      policy: "approved_rule",
      confidenceThreshold: null,
    });
    await expect(service.listRules(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          condition: { field: "any", operator: "contains", value: "legacy newsletter" },
          id: legacyRuleId,
          policy: "approved_rule",
        }),
      ]),
    );
    const oldWriterRule = await database.pool.query<{ id: string }>(
      `INSERT INTO mail_rules (user_id, name, query, action, enabled)
       VALUES ($1, 'Overlap rule', 'legacy overlap', 'mark_read', true)
       RETURNING id`,
      [userId],
    );
    const oldWriterRuleId = oldWriterRule.rows[0]?.id;
    if (!oldWriterRuleId) throw new Error("Rolling-deploy rule fixture was not created.");
    await expect(service.listRules(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          actions: [{ afterDays: 0, mailboxId: null, type: "mark_read" }],
          condition: { field: "any", operator: "contains", value: "legacy overlap" },
          id: oldWriterRuleId,
          policy: "approved_rule",
        }),
      ]),
    );
    const [normalizedLegacyApproval] = await database.db
      .select()
      .from(mailRules)
      .where(eq(mailRules.id, legacyDisabledApprovedRuleId));
    expect(normalizedLegacyApproval).toMatchObject({
      enabled: false,
      policy: "preview",
      version: 2,
    });
  });

  it("downloads only attachments owned by the caller and rejects oversized files", async () => {
    const [message] = await database.db
      .insert(mailMessages)
      .values({
        threadId,
        remoteMessageId: "download-message",
        receivedAt: new Date(),
        from: { address: "sender@example.com", name: null },
        to: [],
        cc: [],
        bodyText: "",
        attachments: [
          {
            id: "download-attachment",
            filename: "../notes\n.txt",
            contentType: "text/plain",
            size: 4,
          },
        ],
      })
      .returning();
    if (!message) throw new Error("Missing test message");
    const controller = new AbortController();
    gateway.downloadAttachment.mockClear();
    await expect(
      service.downloadAttachment(userId, message.id, "download-attachment", controller.signal),
    ).resolves.toMatchObject({ data: "dGVzdA==", filename: ".._notes_.txt", size: 4 });
    expect(gateway.downloadAttachment).toHaveBeenCalledWith(
      userId,
      enabledAccountId,
      "download-message",
      expect.objectContaining({ id: "download-attachment" }),
      controller.signal,
    );
    gateway.downloadAttachment.mockClear();
    await expect(
      service.downloadAttachment(crypto.randomUUID(), message.id, "download-attachment"),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(service.downloadAttachment(userId, message.id, "missing")).rejects.toMatchObject({
      code: "not_found",
    });
    expect(gateway.downloadAttachment).not.toHaveBeenCalled();
    await database.db
      .update(mailMessages)
      .set({
        attachments: [
          {
            id: "big",
            filename: "large.zip",
            contentType: "application/zip",
            size: 11 * 1024 * 1024,
          },
        ],
      })
      .where(eq(mailMessages.id, message.id));
    await expect(service.downloadAttachment(userId, message.id, "big")).rejects.toMatchObject({
      code: "invalid_request",
    });
    expect(gateway.downloadAttachment).not.toHaveBeenCalled();
    await database.db.delete(mailMessages).where(eq(mailMessages.id, message.id));
  });

  it("lists enabled mailboxes and serializes mailbox membership", async () => {
    await database.db.insert(mailMessages).values({
      attachments: [
        { contentType: "text/plain", filename: "notes.txt", id: "attachment", size: 4 },
      ],
      bodyText: "Message body",
      bodyHtml: "<p>Message <strong>body</strong></p>",
      cc: [],
      from: { address: "ada@example.com", name: "Ada" },
      messageId: "<message-1@example.com>",
      receivedAt: new Date("2026-07-15T13:00:00.000Z"),
      references: ["<root@example.com>"],
      replyTo: [{ address: "replies@example.com", name: "Ada replies" }],
      remoteMessageId: "message-1",
      threadId,
      to: [],
    });
    await expect(service.listMailboxes(userId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accountId: enabledAccountId, id: inboxId, unreadCount: 1 }),
      ]),
    );
    await expect(service.getThread(userId, threadId)).resolves.toMatchObject({
      id: threadId,
      mailboxIds: [inboxId],
      messageCount: 2,
      provider: "google",
    });
    await expect(service.getThread(userId, disabledAccountId)).rejects.toMatchObject({
      code: "not_found",
    });
    const plain = await service.listMessages(userId, threadId);
    expect(plain[0]?.bodyText).toBe("Message body");
    expect(plain[0]).not.toHaveProperty("bodyHtml");
    await expect(service.listMessages(userId, threadId, true)).resolves.toEqual([
      expect.objectContaining({
        bodyText: "Message body",
        bodyHtml: "<p>Message <strong>body</strong></p>",
        threadId,
      }),
    ]);
    await database.db
      .update(mailMessages)
      .set({ bodyHtml: null })
      .where(eq(mailMessages.threadId, threadId));
    gateway.readOriginalBodies.mockClear();
    await service.listMessages(userId, threadId);
    await expect(service.listMessages(crypto.randomUUID(), threadId, true)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(gateway.readOriginalBodies).not.toHaveBeenCalled();
    gateway.readOriginalBodies.mockRejectedValueOnce(new Error("Provider is offline"));
    expect((await service.listMessages(userId, threadId, true))[0]?.bodyText).toBe("Message body");
    gateway.readOriginalBodies.mockResolvedValueOnce(
      new Map([["message-1", "<table>original</table>"]]),
    );
    expect((await service.listMessages(userId, threadId, true))[0]?.bodyHtml).toBe(
      "<table>original</table>",
    );
    expect((await service.listMessages(userId, threadId, true))[0]?.bodyHtml).toBe(
      "<table>original</table>",
    );
    expect(gateway.readOriginalBodies).toHaveBeenCalledTimes(2);
    const bodyHtml = "<p>" + '"'.repeat(256_000) + "</p>";
    const added = await database.db
      .insert(mailMessages)
      .values(
        Array.from({ length: 4 }, (_, i) => ({
          threadId,
          remoteMessageId: `long-html-${i}`,
          bodyText: "Plain alternative",
          bodyHtml,
          from: { name: "Sender", address: "sender@example.test" },
          receivedAt: new Date(Date.UTC(2026, 7, i + 1)),
        })),
      )
      .returning({ id: mailMessages.id });
    try {
      const messages = await service.listMessages(userId, threadId, true);
      expect(JSON.stringify({ messages }).length).toBeLessThanOrEqual(2_000_000);
      expect(messages.at(-1)?.bodyHtml).toBe(bodyHtml);
      expect(
        messages.filter((m) => m.bodyText === "Plain alternative" && !m.bodyHtml),
      ).toHaveLength(1);
    } finally {
      await database.db.delete(mailMessages).where(
        inArray(
          mailMessages.id,
          added.map((m) => m.id),
        ),
      );
    }

    await expect(service.listMessages(userId, disabledAccountId)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("lists only one conversation's drafts when asked by thread", async () => {
    const onThread = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "",
      cc: [],
      subject: "Re: Project update",
      threadId,
      to: [],
    });
    const elsewhere = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "",
      cc: [],
      subject: "",
      to: [],
    });
    // A managed decision owns a second reply on the same conversation.
    const owned = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "Agent reply",
      cc: [],
      subject: "Re: Project update",
      threadId,
      to: [],
    });
    await database.db.insert(managedMailDecisions).values({
      card: { state: "open", title: "Asks for the project update" } as never,
      draftId: owned.id,
      threadId,
      userId,
    });
    const listed = await service.listDrafts(userId, { threadId });
    expect(listed.map((draft) => draft.id)).toEqual(
      expect.arrayContaining([onThread.id, owned.id]),
    );
    expect(listed.every((draft) => draft.threadId === threadId)).toBe(true);
    // Only the decision's draft says it is owned; an ordinary draft carries no flag.
    expect(listed.find((draft) => draft.id === owned.id)?.managedDecision).toBe(true);
    expect(listed.find((draft) => draft.id === onThread.id)).not.toHaveProperty("managedDecision");
    expect(
      (await service.listDrafts(userId)).filter((draft) => draft.managedDecision).map((d) => d.id),
    ).toEqual([owned.id]);
    await database.db
      .delete(managedMailDecisions)
      .where(eq(managedMailDecisions.threadId, threadId));
    await service.deleteDraft(userId, owned.id, owned.updatedAt);
    expect((await service.listDrafts(userId)).map((draft) => draft.id)).toEqual(
      expect.arrayContaining([onThread.id, elsewhere.id]),
    );
    await service.deleteDraft(userId, onThread.id, onThread.updatedAt);
    await service.deleteDraft(userId, elsewhere.id, elsewhere.updatedAt);
  });

  it("sends one exact saved draft revision and rejects stale or duplicate confirmation", async () => {
    // This case must not rely on the mailbox-list test having seeded its parent.
    await database.db
      .insert(mailMessages)
      .values({
        threadId,
        remoteMessageId: "message-1",
        messageId: "<message-1@example.com>",
        references: ["<root@example.com>"],
        replyTo: [{ address: "replies@example.com", name: "Ada replies" }],
        from: { address: "ada@example.com", name: "Ada" },
        to: [],
        cc: [],
        bodyText: "Message body",
        receivedAt: new Date("2026-07-15T13:00:00.000Z"),
      })
      .onConflictDoNothing();
    gateway.send.mockClear();
    const created = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "",
      cc: [],
      subject: "",
      to: [],
    });
    expect(created).toMatchObject({ sendStatus: "draft", to: [] });
    const [persistedBeforeUpdate] = await database.db
      .select({ sendStatus: mailDrafts.sendStatus, updatedAt: mailDrafts.updatedAt })
      .from(mailDrafts)
      .where(eq(mailDrafts.id, created.id));
    expect(persistedBeforeUpdate).toEqual({
      sendStatus: "draft",
      updatedAt: new Date(created.updatedAt),
    });

    await expect(
      service.updateDraft(userId, created.id, {
        accountId: disabledAccountId,
        body: "Prepared response",
        cc: [],
        expectedUpdatedAt: created.updatedAt,
        subject: "Follow up",
        to: [{ address: "person@example.com", name: null }],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    await expect(
      service.updateDraft(userId, created.id, {
        accountId: enabledAccountId,
        body: "Prepared response",
        cc: [],
        expectedUpdatedAt: created.updatedAt,
        subject: "Follow up",
        threadId: disabledAccountId,
        to: [{ address: "person@example.com", name: null }],
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    const updated = await service.updateDraft(userId, created.id, {
      accountId: enabledAccountId,
      body: "Prepared response",
      cc: [],
      expectedUpdatedAt: created.updatedAt,
      subject: "Follow up",
      threadId,
      to: [{ address: "person@example.com", name: null }],
    });
    await expect(
      service.updateDraft(userId, created.id, {
        accountId: enabledAccountId,
        body: "Stale overwrite",
        cc: [],
        expectedUpdatedAt: created.updatedAt,
        subject: "Follow up",
        to: [{ address: "person@example.com", name: null }],
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: updated.updatedAt, draftId: updated.id },
        mutationContext("send-draft-request"),
      ),
    ).resolves.toBeUndefined();
    expect(gateway.send).toHaveBeenCalledOnce();
    expect(gateway.send).toHaveBeenCalledWith(userId, enabledAccountId, {
      body: "Prepared response",
      cc: [],
      inReplyTo: "<message-1@example.com>",
      references: ["<root@example.com>", "<message-1@example.com>"],
      subject: "Follow up",
      threadId: "thread-1",
      to: [{ address: "person@example.com", name: null }],
    });
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: updated.updatedAt, draftId: updated.id },
        mutationContext("duplicate-send-request"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(gateway.send).toHaveBeenCalledOnce();

    const [audit] = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "send-draft-request"));
    expect(audit).toMatchObject({ action: "mail.sent", entityId: updated.id });
    expect(JSON.stringify(audit)).not.toContain("person@example.com");
    expect(JSON.stringify(audit)).not.toContain("Prepared response");

    await database.db.delete(mailDrafts).where(eq(mailDrafts.id, created.id));
  });

  it("fails closed for incomplete drafts and reconciles only explicit uncertain delivery", async () => {
    const missingId = "99999999-9999-4999-8999-999999999999";
    const expectedUpdatedAt = "2026-07-16T12:00:00.000Z";
    await expect(
      service.updateDraft(userId, missingId, {
        accountId: enabledAccountId,
        body: "Missing",
        cc: [],
        expectedUpdatedAt,
        subject: "Missing",
        to: [],
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: expectedUpdatedAt, draftId: missingId },
        mutationContext("send-missing-draft"),
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.reconcileDraft(
        userId,
        missingId,
        "not_sent",
        mutationContext("reconcile-missing-draft"),
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    const noRecipient = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "Prepared body",
      cc: [],
      subject: "Prepared subject",
      to: [],
    });
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: noRecipient.updatedAt, draftId: noRecipient.id },
        mutationContext("send-without-recipient"),
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });

    const noContent = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "",
      cc: [],
      subject: "",
      to: [{ address: "person@example.com", name: null }],
    });
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: noContent.updatedAt, draftId: noContent.id },
        mutationContext("send-without-content"),
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.sendDraft(
        userId,
        {
          confirmedUpdatedAt: new Date(Date.parse(noContent.updatedAt) + 1).toISOString(),
          draftId: noContent.id,
        },
        mutationContext("send-stale-draft"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.reconcileDraft(
        userId,
        noContent.id,
        "not_sent",
        mutationContext("reconcile-certain-draft"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });

    const uncertain = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "Potentially delivered",
      cc: [],
      subject: "Uncertain",
      to: [{ address: "person@example.com", name: null }],
    });
    await database.db
      .update(mailDrafts)
      .set({
        sendClaimedAt: new Date("2026-07-16T11:55:00.000Z"),
        sendClaimId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        sendStatus: "reconcile",
      })
      .where(eq(mailDrafts.id, uncertain.id));
    await expect(
      service.reconcileDraft(userId, uncertain.id, "sent", mutationContext("reconcile-sent-draft")),
    ).resolves.toMatchObject({ sendStatus: "sent", sentAt: expectedUpdatedAt });

    const staleSending = await service.createDraft(userId, {
      accountId: enabledAccountId,
      body: "Claimed before interruption",
      cc: [],
      subject: "Stale claim",
      to: [{ address: "person@example.com", name: null }],
    });
    await database.db
      .update(mailDrafts)
      .set({
        sendClaimedAt: new Date("2026-07-16T10:00:00.000Z"),
        sendClaimId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        sendStatus: "sending",
      })
      .where(eq(mailDrafts.id, staleSending.id));
    await expect(
      service.reconcileDraft(
        userId,
        staleSending.id,
        "not_sent",
        mutationContext("reconcile-stale-send-claim"),
      ),
    ).resolves.toMatchObject({ sendStatus: "draft", sentAt: null });

    await database.db
      .delete(mailDrafts)
      .where(inArray(mailDrafts.id, [noRecipient.id, noContent.id, uncertain.id, staleSending.id]));
  });

  it("never revives an agent's original discard permission after a rejected send", async () => {
    const input = {
      accountId: enabledAccountId,
      body: "Agent proposal",
      cc: [],
      subject: "Plan",
      to: [{ address: "person@example.com", name: null }],
    };
    const original = await service.createDraft(userId, input, {
      actorId: userId,
      actorType: "agent",
    });
    const [recap] = await database.db
      .select()
      .from(mailHandledActions)
      .where(eq(mailHandledActions.draftId, original.id));
    if (!recap) throw new Error("Expected an agent creation receipt");
    // Keep the service clock at creation, even as edits and send claims take new revisions.
    const fixed = createMailService({
      db: database.db,
      gateway,
      now: () => new Date(original.updatedAt),
      reviewSigningKey: "mail-review-signing-key-for-tests",
    });
    const revision = (n: number) => new Date(Date.parse(original.updatedAt) + n).toISOString();
    const edited = await fixed.updateDraft(userId, original.id, {
      ...input,
      body: "My edits",
      expectedUpdatedAt: original.updatedAt,
    });
    expect(edited.updatedAt).toBe(revision(1));
    const read = async () => (await fixed.listDrafts(userId)).find((row) => row.id === original.id);
    let claim: Awaited<ReturnType<typeof read>>;
    gateway.send.mockImplementationOnce(async () => {
      claim = await read();
      throw new MailProviderRejectedError("Rejected", new Error("safe canary"));
    });
    await expect(
      fixed.sendDraft(
        userId,
        {
          draftId: edited.id,
          confirmedUpdatedAt: edited.updatedAt,
        },
        mutationContext("reject-edited"),
      ),
    ).rejects.toMatchObject({ details: { retrySafe: true } });
    expect(claim).toMatchObject({
      sendStatus: "sending",
      sendClaimedAt: original.updatedAt,
      updatedAt: revision(2),
    });
    await expect(fixed.deleteDraft(userId, original.id, original.updatedAt)).rejects.toMatchObject({
      code: "conflict",
    });
    await expect(
      fixed.undoRecapItem(
        userId,
        {
          id: recap.id,
          kind: "drafted",
        },
        mutationContext("undo-after-rejection"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(await read()).toMatchObject({
      body: "My edits",
      sendStatus: "draft",
      updatedAt: revision(3),
    });
    await fixed.deleteDraft(userId, original.id, revision(3));
  });

  it("releases proven rejection but blocks retries after ambiguous provider acceptance", async () => {
    const prepare = async (subject: string) => {
      const created = await service.createDraft(userId, {
        accountId: enabledAccountId,
        body: "Prepared response",
        cc: [],
        subject,
        to: [{ address: "person@example.com", name: null }],
      });
      return service.updateDraft(userId, created.id, {
        accountId: enabledAccountId,
        body: "Prepared response",
        cc: [],
        expectedUpdatedAt: created.updatedAt,
        subject,
        to: [{ address: "person@example.com", name: null }],
      });
    };

    const rejected = await prepare("Rejected");
    gateway.send.mockRejectedValueOnce(
      new MailProviderRejectedError("Rejected before acceptance", new Error("safe canary")),
    );
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: rejected.updatedAt, draftId: rejected.id },
        mutationContext("rejected-send-request"),
      ),
    ).rejects.toMatchObject({
      code: "service_unavailable",
      details: { partialEffect: false, retrySafe: true },
    });
    await expect(service.listDrafts(userId)).resolves.toEqual(
      expect.arrayContaining([expect.objectContaining({ id: rejected.id, sendStatus: "draft" })]),
    );

    const uncertain = await prepare("Uncertain");
    gateway.send.mockRejectedValueOnce(new Error("ambiguous private provider canary"));
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: uncertain.updatedAt, draftId: uncertain.id },
        mutationContext("uncertain-send-request"),
      ),
    ).rejects.toMatchObject({
      code: "service_unavailable",
      details: { draftReconciliationStatePersisted: true, partialEffect: true },
    });
    const [uncertainState] = (await service.listDrafts(userId)).filter(
      (draft) => draft.id === uncertain.id,
    );
    expect(uncertainState).toMatchObject({
      reconciliationState: "sent_mail_review_required",
      sendStatus: "reconcile",
    });
    if (!uncertainState) throw new Error("Missing draft after uncertain delivery");
    expect(Date.parse(uncertainState.updatedAt)).toBeGreaterThan(Date.parse(uncertain.updatedAt));
    const sendCallsAfterAmbiguity = gateway.send.mock.calls.length;
    await expect(
      service.sendDraft(
        userId,
        {
          confirmedUpdatedAt: uncertainState.updatedAt,
          draftId: uncertain.id,
        },
        mutationContext("unsafe-retry-request"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(gateway.send).toHaveBeenCalledTimes(sendCallsAfterAmbiguity);

    const reconciled = await service.reconcileDraft(
      userId,
      uncertain.id,
      "not_sent",
      mutationContext("reconcile-not-sent-request"),
    );
    expect(reconciled.sendStatus).toBe("draft");
    expect(Date.parse(reconciled.updatedAt)).toBeGreaterThan(Date.parse(uncertainState.updatedAt));
    const [reconcileAudit] = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "reconcile-not-sent-request"));
    expect(reconcileAudit).toMatchObject({ action: "mail.send_reconciled" });
    expect(JSON.stringify(reconcileAudit)).not.toContain("person@example.com");
    expect(JSON.stringify(reconcileAudit)).not.toContain("Prepared response");

    await database.db.delete(mailDrafts).where(eq(mailDrafts.id, rejected.id));
    await database.db.delete(mailDrafts).where(eq(mailDrafts.id, uncertain.id));
  });

  it("pages summaries past equal timestamps without skipping rows or crossing owners", async () => {
    const original = await service.getThread(userId, secondThreadId);
    const sharedDate = (await service.getThread(userId, threadId)).receivedAt;
    await database.db
      .update(mailThreads)
      .set({ receivedAt: new Date(sharedDate) })
      .where(eq(mailThreads.id, secondThreadId));
    try {
      const all = await service.listThreads(userId, { limit: 50 });
      const first = await service.listThreads(userId, { limit: 1 });
      const anchor = first[0];
      if (!anchor) throw new Error("Missing first page");
      const cursor = { beforeId: anchor.id, beforeReceivedAt: anchor.receivedAt };
      const second = await service.listThreads(userId, { limit: 1 }, cursor);

      expect(all).toHaveLength(2);
      expect([...first, ...second].map((item) => item.id)).toEqual(all.map((item) => item.id));
      const last = second[0];
      if (!last) throw new Error("Missing second page");
      await expect(
        service.listThreads(
          userId,
          { limit: 1 },
          { beforeId: last.id, beforeReceivedAt: last.receivedAt },
        ),
      ).resolves.toEqual([]);
      await expect(
        service.listThreads(userId, { limit: 50, mailboxRole: "sent" }, cursor),
      ).resolves.toEqual(second.filter((item) => item.id === secondThreadId));
      await expect(
        service.listThreads("00000000-0000-4000-8000-000000000000", { limit: 50 }, cursor),
      ).resolves.toEqual([]);
    } finally {
      await database.db
        .update(mailThreads)
        .set({ receivedAt: new Date(original.receivedAt) })
        .where(eq(mailThreads.id, secondThreadId));
    }
  });

  it("combines two scoped invoices with corrected-file approval, cancellation, rescheduling and exact MIME", async () => {
    const [accountB] = await database.db
      .insert(calendarAccounts)
      .values({
        userId,
        email: "invoice-b@example.com",
        label: "Invoice B",
        mailEnabled: true,
        provider: "google",
        providerAccountId: crypto.randomUUID(),
      })
      .returning();
    if (!accountB?.email) throw new Error("Missing account B email");
    const [original] = await database.db
      .select()
      .from(mailThreads)
      .where(eq(mailThreads.id, threadId));
    if (!original) throw new Error("Missing original thread");
    const { id: _id, ...thread } = original;
    const invoiceThreads = await database.db
      .insert(mailThreads)
      .values([
        { ...thread, remoteThreadId: crypto.randomUUID(), subject: "Journey invoice A" },
        {
          ...thread,
          accountId: accountB.id,
          remoteThreadId: crypto.randomUUID(),
          subject: "Journey invoice B",
        },
      ])
      .returning();
    const bytesA = Buffer.from("%PDF invoice A"),
      bytesB = Buffer.from("%PDF invoice B");
    const messages = await database.db
      .insert(mailMessages)
      .values(
        invoiceThreads.map((item, index) => ({
          threadId: item.id,
          remoteMessageId: `journey-invoice-${index}`,
          messageId: `<invoice-${index}@billing.example.test>`,
          references: [`<original-${index}@billing.example.test>`],
          replyTo: [{ address: `accounts-${index}@billing.example.test`, name: "Accounts" }],
          to: [
            {
              address: index === 0 ? "enabled@example.com" : (accountB.email ?? "missing"),
              name: null,
            },
          ],
          cc: [{ address: `copy-${index}@billing.example.test`, name: null }],
          providerRevision: `provider-${index}-revision-1`,
          from: { address: "billing@example.test", name: "Billing" },
          bodyText: "Journey invoice",
          receivedAt: new Date("2026-04-01T00:00:00Z"),
          attachments: [
            {
              id: "invoice-file",
              filename: "invoice.pdf",
              size: index === 0 ? bytesA.length : bytesB.length,
              contentType: "application/pdf",
            },
          ],
        })),
      )
      .returning();
    try {
      gateway.send.mockClear();
      gateway.downloadAttachment.mockClear();
      let matchedThreadB: string | undefined;
      for (const [index, accountId] of [enabledAccountId, accountB.id].entries()) {
        const found = await service.listThreads(userId, {
          accountIds: [accountId],
          query: "Journey filename:invoice.pdf",
          limit: 10,
        });
        expect(found).toHaveLength(1);
        expect(found[0]?.id).toBe(invoiceThreads[index]?.id);
        if (index === 1) matchedThreadB = found[0]?.id;
      }
      if (!matchedThreadB) throw new Error("Missing matched account B thread");
      const selected = (await service.listMessages(userId, matchedThreadB)).find((message) =>
        message.attachments.some((file) => file.id === "invoice-file"),
      );
      if (!selected) throw new Error("Missing selected invoice B");
      const selectedThread = invoiceThreads.find((thread) => thread.id === selected.threadId);
      if (!selectedThread) throw new Error("Missing selected thread metadata");
      expect(selected.id).toBe(messages.find((message) => message.threadId === matchedThreadB)?.id);
      expect(
        (await service.listMessages(userId, selected.threadId)).some(
          (message) => message.id === selected.id,
        ),
      ).toBe(true);
      await expect(
        service.downloadAttachment(crypto.randomUUID(), selected.id, "invoice-file"),
      ).rejects.toMatchObject({ code: "not_found" });
      expect(gateway.downloadAttachment).not.toHaveBeenCalled();
      gateway.downloadAttachment.mockResolvedValueOnce(bytesB);
      const downloaded = await service.downloadAttachment(userId, selected.id, "invoice-file");
      expect(gateway.downloadAttachment.mock.calls[0]?.slice(0, 3)).toEqual([
        userId,
        accountB.id,
        "journey-invoice-1",
      ]);
      expect(Buffer.from(downloaded.data, "base64")).not.toEqual(bytesA);
      await invoiceDeliveryJourney(database.pool, {
        ownerId: userId,
        accountId: accountB.id,
        address: accountB.email,
        threadId: selected.threadId,
        messageId: selected.id,
        bytes: Buffer.from(downloaded.data, "base64"),
        readParent: async () => {
          const [message] = await database.db
            .select()
            .from(mailMessages)
            .where(eq(mailMessages.id, selected.id));
          const [parent] = await database.db
            .select()
            .from(mailThreads)
            .where(eq(mailThreads.id, selected.threadId));
          if (!message?.messageId || !message.providerRevision || !parent)
            throw new Error("Missing stored parent evidence");
          const [account] = await database.db
            .select()
            .from(calendarAccounts)
            .where(eq(calendarAccounts.id, parent.accountId));
          if (!account?.email) throw new Error("Missing scoped account");
          return {
            accountId: account.id,
            address: account.email,
            remoteThreadId: parent.remoteThreadId,
            rfcMessageId: message.messageId,
            references: message.references,
            providerRevision: message.providerRevision,
            from: message.from.address,
            to: message.to.map((item) => item.address),
            cc: message.cc.map((item) => item.address),
            replyTo: message.replyTo.map((item) => item.address),
            sendingSupported:
              account.mailEnabled &&
              (await gateway.sendCapability(userId, account.id)) === "available",
          };
        },
        changeParent: async (kind) => {
          await database.db
            .update(mailThreads)
            .set({
              accountId: kind === "account" ? enabledAccountId : accountB.id,
              remoteThreadId:
                kind === "thread" ? "changed-remote-thread" : selectedThread.remoteThreadId,
            })
            .where(eq(mailThreads.id, selected.threadId));
          await database.db
            .update(mailMessages)
            .set({
              messageId:
                kind === "rfc"
                  ? "<changed@billing.example.test>"
                  : "<invoice-1@billing.example.test>",
            })
            .where(eq(mailMessages.id, selected.id));
        },
      });
      expect(gateway.send).not.toHaveBeenCalled();
    } finally {
      await database.db.delete(mailMessages).where(
        inArray(
          mailMessages.id,
          messages.map((item) => item.id),
        ),
      );
      await database.db.delete(mailThreads).where(
        inArray(
          mailThreads.id,
          invoiceThreads.map((item) => item.id),
        ),
      );
      await database.db.delete(calendarAccounts).where(eq(calendarAccounts.id, accountB.id));
    }
  });

  it("matches Mail search filters on one earlier message and intersects the selected account", async () => {
    const inserted = await database.db
      .insert(mailMessages)
      .values([
        {
          threadId,
          remoteMessageId: "older-invoice",
          bodyText: "Receipt for the Berlin trip",
          from: { name: "Billing office", address: "billing@example.test" },
          receivedAt: new Date("2026-04-01T00:00:00Z"),
          attachments: [
            {
              filename: "April 100%.pdf",
              id: "older-file",
              size: 6,
              contentType: "application/pdf",
            },
          ],
        },
        {
          threadId,
          remoteMessageId: "boundary",
          bodyText: "Receipt for the Berlin trip",
          from: { name: "Another sender", address: "other@example.test" },
          receivedAt: new Date("2026-05-01T00:00:00Z"),
          attachments: [
            {
              filename: "unrelated.pdf",
              id: "other-file",
              size: 123,
              contentType: "application/pdf",
            },
          ],
        },
      ])
      .returning({ id: mailMessages.id });
    try {
      const search = (query: string, accountIds = [enabledAccountId]) =>
        service.listThreads(userId, { accountIds, query, limit: 10 });
      const query =
        'Berlin from:"Billing office" filename:"April 100%.pdf" after:2026-04-01 before:2026-05-01 account:enabled@example.com has:attachment';
      const found = await search(query);
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({
        id: threadId,
        match: {
          from: { address: "billing@example.test" },
          filename: "April 100%.pdf",
          receivedAt: "2026-04-01T00:00:00.000Z",
        },
      });
      expect(found[0]?.match).not.toHaveProperty("bodyText");
      const conversation = found[0];
      if (!conversation) throw new Error("Missing invoice conversation");
      const messages = await service.listMessages(userId, conversation.id);
      const invoice = messages.find((row) =>
        row.attachments.some((file) => file.filename === conversation.match?.filename),
      );
      const file = invoice?.attachments.find((item) => item.id === "older-file");
      if (!invoice || !file) throw new Error("Missing matched invoice attachment");
      expect(invoice.bodyText).toBe("Receipt for the Berlin trip");
      gateway.downloadAttachment.mockClear();
      await expect(
        service.downloadAttachment(crypto.randomUUID(), invoice.id, file.id),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        service.downloadAttachment(userId, invoice.id, "other-file"),
      ).rejects.toMatchObject({ code: "not_found" });
      expect(gateway.downloadAttachment).not.toHaveBeenCalled();
      const bytes = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255]);
      gateway.downloadAttachment.mockResolvedValueOnce(bytes);
      const downloaded = await service.downloadAttachment(userId, invoice.id, file.id);
      expect(Buffer.from(downloaded.data, "base64")).toEqual(bytes);
      expect(gateway.downloadAttachment).toHaveBeenCalledExactlyOnceWith(
        userId,
        enabledAccountId,
        "older-invoice",
        file,
        undefined,
      );
      expect(await search(query, [disabledAccountId])).toHaveLength(0);
      expect(await search("account:disabled@example.com")).toHaveLength(0);
      expect(await search("from:billing filename:unrelated")).toHaveLength(0);
      expect(await search("from:other before:2026-05-01")).toHaveLength(0);
      expect(await search("filename:100_.pdf")).toHaveLength(0);
      expect(await service.listThreads(crypto.randomUUID(), { query, limit: 10 })).toHaveLength(0);
    } finally {
      await database.db.delete(mailMessages).where(
        inArray(
          mailMessages.id,
          inserted.map((row) => row.id),
        ),
      );
    }
  });

  it("looks a word up in the index when reading the newest conversations takes too long", async () => {
    const [message] = await database.db
      .insert(mailMessages)
      .values({
        threadId,
        remoteMessageId: "looked-up",
        bodyText: "Receipt for the Lisbon trip",
        from: { name: 'Bo "Books" \\ Co', address: "books@example.test" },
        receivedAt: new Date("2026-05-02T00:00:00Z"),
      })
      .returning({ id: mailMessages.id });
    if (!message) throw new Error("Missing message");
    // Holds every read of a message until the first try has run out of time.
    const searchHeldUp = async (query: string) => {
      const holder = await database.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("LOCK TABLE mail_messages IN ACCESS EXCLUSIVE MODE");
        const found = service.listThreads(userId, { query, limit: 10 });
        const waiting = async () =>
          (
            await database.pool.query<{ since: Date }>(
              "SELECT xact_start AS since FROM pg_stat_activity WHERE wait_event_type = 'Lock'",
            )
          ).rows[0]?.since.getTime();
        const first = await vi.waitUntil(waiting);
        await vi.waitUntil(async () => ((await waiting()) ?? first) !== first, { timeout: 5_000 });
        await holder.query("COMMIT");
        return (await found).map((thread) => [thread.id, thread.match?.from.address]);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    };
    try {
      const match = [[threadId, "books@example.test"]];
      expect(await searchHeldUp("lisbon TRIP")).toEqual(match);
      expect(await searchHeldUp('Bo "Books" \\ Co')).toEqual(match);
      expect(await searchHeldUp("Lisbon_trip")).toEqual([]);
    } finally {
      await database.db.delete(mailMessages).where(eq(mailMessages.id, message.id));
    }
  }, 20_000);

  it("resolves Mail search filters to a unique enabled account inside the selected set", async () => {
    const [duplicate] = await database.db
      .insert(calendarAccounts)
      .values({
        calendarEnabled: false,
        email: "elsewhere@example.com",
        label: "Enabled",
        mailEnabled: true,
        provider: "google",
        providerAccountId: "search-duplicate",
        userId,
      })
      .returning({ id: calendarAccounts.id });
    if (!duplicate) throw new Error("Missing second enabled account");
    try {
      const search = (account: string, accountIds?: string[]) =>
        service.listThreads(userId, {
          accountIds,
          query: `Project account:${account}`,
          limit: 10,
        });
      expect(await search("enabled")).toHaveLength(0);
      expect(await search("Enabled", [enabledAccountId])).toHaveLength(1);
      expect(await search(enabledAccountId)).toHaveLength(1);
      expect(await search(enabledAccountId, [duplicate.id])).toHaveLength(0);
      // A label that looks like a UUID never overrides the actual account ID.
      await database.db
        .update(calendarAccounts)
        .set({ label: duplicate.id })
        .where(eq(calendarAccounts.id, enabledAccountId));
      expect(await search(duplicate.id)).toHaveLength(0);
    } finally {
      await database.db
        .update(calendarAccounts)
        .set({ label: "Enabled" })
        .where(eq(calendarAccounts.id, enabledAccountId));
      await database.db.delete(calendarAccounts).where(eq(calendarAccounts.id, duplicate.id));
    }
  });

  it("filters conversations by account, unread state, mailbox, and search fields", async () => {
    await expect(service.listThreads(userId, { limit: 100 })).resolves.toHaveLength(2);
    await expect(
      service.listThreads(userId, { accountIds: [], limit: 100, unread: false }),
    ).resolves.toEqual([expect.objectContaining({ subject: "Another note" })]);
    await expect(
      service.listThreads(userId, { accountIds: [enabledAccountId], limit: 100, unread: true }),
    ).resolves.toEqual([expect.objectContaining({ subject: "Project update" })]);
    for (const query of ["Project", "Project preview", "ada@example.com", "Ada"]) {
      await expect(service.listThreads(userId, { limit: 100, query })).resolves.toEqual([
        expect.objectContaining({ id: threadId }),
      ]);
    }
    await expect(service.listThreads(userId, { limit: 100, mailboxId: inboxId })).resolves.toEqual([
      expect.objectContaining({ id: threadId }),
    ]);
    await expect(service.listThreads(userId, { limit: 100, starred: true })).resolves.toEqual([
      expect.objectContaining({ id: threadId }),
    ]);
    await expect(service.listThreads(userId, { limit: 100, mailboxRole: "sent" })).resolves.toEqual(
      [expect.objectContaining({ id: secondThreadId })],
    );
    await expect(
      service.listThreads(userId, { limit: 100, mailboxRole: "archive" }),
    ).resolves.toEqual([]);
    const [original] = await database.db
      .select({ labels: mailThreads.remoteMailboxIds })
      .from(mailThreads)
      .where(eq(mailThreads.id, threadId));
    if (!original) throw new Error("Missing seeded conversation");
    try {
      await database.db
        .update(mailThreads)
        .set({ remoteMailboxIds: ["Label_42"] })
        .where(eq(mailThreads.id, threadId));
      await expect(
        service.listThreads(userId, { limit: 100, mailboxRole: "archive" }),
      ).resolves.toEqual([expect.objectContaining({ id: threadId })]);
    } finally {
      await database.db
        .update(mailThreads)
        .set({ remoteMailboxIds: original.labels })
        .where(eq(mailThreads.id, threadId));
    }
    await service.snoozeThread(userId, threadId, new Date("2026-07-18T12:00:00.000Z"));
    await expect(service.listThreads(userId, { limit: 100, snoozed: true })).resolves.toEqual([
      expect.objectContaining({ id: threadId, snoozedUntil: "2026-07-18T12:00:00.000Z" }),
    ]);
    expect(
      (await service.listThreads(userId, { limit: 100 })).map((thread) => thread.snoozedUntil),
    ).toEqual([undefined]);
    // Ending a snooze puts the conversation back in the default list, and can be repeated.
    await service.unsnoozeThread(userId, threadId);
    await service.unsnoozeThread(userId, threadId);
    await expect(service.listThreads(userId, { limit: 100, snoozed: true })).resolves.toEqual([]);
    await expect(service.listThreads(userId, { limit: 100 })).resolves.toHaveLength(2);
    await expect(
      service.unsnoozeThread("00000000-0000-4000-8000-000000000000", threadId),
    ).rejects.toMatchObject({ code: "not_found" });
    await service.snoozeThread(userId, threadId, new Date("2026-07-18T12:00:00.000Z"));
    await expect(
      service.listThreads(userId, { limit: 100, mailboxId: disabledAccountId }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("counts complete navigation scopes beyond the thread page limit and keeps owner isolation", async () => {
    for (const [key, scope] of Object.entries({
      all: { mailboxRole: "inbox" as const },
      unread: { unread: true },
      starred: { starred: true },
      snoozed: { snoozed: true },
      sent: { mailboxRole: "sent" as const },
    })) {
      const counts = await service.navigationCounts(userId);
      expect(counts[key as keyof typeof counts]).toBe(
        (await service.listThreads(userId, { ...scope, limit: 200 })).length,
      );
    }
    const baseline = await service.navigationCounts(userId, [enabledAccountId]);
    const inserted = await database.db
      .insert(mailThreads)
      .values(
        Array.from({ length: 201 }, (_, i) => ({
          accountId: enabledAccountId,
          userId,
          provider: "google" as const,
          remoteThreadId: `count-${i}`,
          remoteMailboxIds: ["INBOX"],
          subject: "Count fixture",
          snippet: "",
          bodyText: "",
          from: { address: "count@example.com", name: null },
          to: [],
          unread: false,
          receivedAt: new Date("2026-07-13T12:00:00Z"),
        })),
      )
      .returning({ id: mailThreads.id });
    try {
      expect((await service.navigationCounts(userId, [enabledAccountId])).all).toBe(
        baseline.all + 201,
      );
      expect(await service.navigationCounts("00000000-0000-4000-8000-000000000099")).toEqual({
        all: 0,
        unread: 0,
        starred: 0,
        snoozed: 0,
        sent: 0,
        drafts: 0,
      });
    } finally {
      await database.db.delete(mailThreads).where(
        inArray(
          mailThreads.id,
          inserted.map((record) => record.id),
        ),
      );
    }
  });

  it("validates and persists only explicit thread organization changes", async () => {
    const observed = await service.getThread(userId, threadId);
    gateway.update.mockClear();

    await expect(
      service.updateThread(
        userId,
        threadId,
        { expectedUpdatedAt: "2026-01-01T00:00:00.000Z", starred: false },
        { actorId: userId, actorType: "user" },
        "stale-thread-update",
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.updateThread(
        userId,
        threadId,
        { mailboxIds: [inboxId, inboxId] },
        { actorId: userId, actorType: "user" },
        "duplicate-thread-mailboxes",
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.updateThread(
        userId,
        threadId,
        { mailboxIds: [disabledAccountId] },
        { actorId: userId, actorType: "user" },
        "foreign-thread-mailbox",
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.updateThread(
        userId,
        disabledAccountId,
        { starred: true },
        { actorId: userId, actorType: "user" },
        "missing-thread-update",
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.snoozeThread(userId, disabledAccountId, new Date("2026-07-18T12:00:00.000Z")),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(service.unsnoozeThread(userId, disabledAccountId)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(gateway.update).not.toHaveBeenCalled();

    const organized = await service.updateThread(
      userId,
      threadId,
      {
        expectedUpdatedAt: observed.updatedAt,
        mailboxIds: [customLabelId],
        starred: false,
        unread: false,
      },
      { actorId: userId, actorType: "user" },
      "organize-thread",
    );
    expect(organized).toMatchObject({
      mailboxIds: [customLabelId],
      starred: false,
      unread: false,
    });
    expect(gateway.update).toHaveBeenLastCalledWith(userId, enabledAccountId, "thread-1", {
      addMailboxIds: ["Label_Orders"],
      removeMailboxIds: ["STARRED", "UNREAD", "INBOX"],
    });

    const restored = await service.updateThread(
      userId,
      threadId,
      {
        expectedUpdatedAt: organized.updatedAt,
        mailboxIds: [inboxId],
        starred: true,
        unread: true,
      },
      { actorId: userId, actorType: "user" },
      "restore-thread",
    );
    expect(restored).toMatchObject({ mailboxIds: [inboxId], starred: true, unread: true });
    expect(gateway.update).toHaveBeenLastCalledWith(userId, enabledAccountId, "thread-1", {
      addMailboxIds: ["STARRED", "UNREAD", "INBOX"],
      removeMailboxIds: ["Label_Orders"],
    });

    await expect(
      service.bulkUpdateThreads(
        {
          items: [{ expectedUpdatedAt: observed.updatedAt, id: disabledAccountId }],
          unread: true,
        },
        mutationContext("bulk-missing-thread"),
      ),
    ).resolves.toMatchObject({
      failedCount: 1,
      failures: [{ error: { code: "not_found", details: null }, id: disabledAccountId }],
      updatedCount: 0,
      updatedIds: [],
    });
  });

  it("maps multi-inbox setup and serializes source-derived Mail attention", async () => {
    await expect(service.listSetupContext(userId)).resolves.toMatchObject({
      accounts: [expect.objectContaining({ sendCapability: "available" })],
      automation: { lastCompletedAt: null, oldestDueAt: null },
      commitmentIntake: { previewOnlyCount: 0 },
    });
    gateway.sendCapability.mockRejectedValueOnce(new Error("provider capability unavailable"));
    await expect(service.listSetupContext(userId)).resolves.toMatchObject({
      accounts: [expect.objectContaining({ sendCapability: "unavailable" })],
    });
    const serviceWithoutCapability = createMailService({
      db: database.db,
      gateway: { send: gateway.send, update: gateway.update },
      now: () => new Date("2026-07-16T12:00:00.000Z"),
      reviewSigningKey: "mail-review-signing-key-for-tests",
    });
    await expect(serviceWithoutCapability.listSetupContext(userId)).resolves.toMatchObject({
      accounts: [expect.objectContaining({ sendCapability: "unavailable" })],
    });
    await database.db
      .update(calendarAccounts)
      .set({
        syncError: "Reconnect required.",
        syncErrorCategory: "authorization",
        syncErrorCode: "authorization_revoked",
        syncFailureCount: 1,
        syncRecovery: "reconnect",
        syncStatus: "error",
      })
      .where(eq(calendarAccounts.id, enabledAccountId));
    gateway.sendCapability.mockClear();
    await expect(service.listSetupContext(userId)).resolves.toMatchObject({
      accounts: [expect.objectContaining({ sendCapability: "reconnect" })],
    });
    expect(gateway.sendCapability).not.toHaveBeenCalled();
    await database.db
      .update(calendarAccounts)
      .set({
        syncError: null,
        syncErrorCategory: null,
        syncErrorCode: null,
        syncFailureCount: 0,
        syncRecovery: null,
        syncStatus: "idle",
      })
      .where(eq(calendarAccounts.id, enabledAccountId));
    const [sparseICloudAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        calendarEnabled: false,
        email: null,
        label: "iCloud Mail",
        lastSyncAttemptAt: new Date("2026-07-16T09:55:00.000Z"),
        lastSyncedAt: new Date("2026-07-16T10:00:00.000Z"),
        mailEnabled: true,
        nextSyncAt: new Date("2026-07-16T10:05:00.000Z"),
        provider: "icloud",
        providerAccountId: "icloud-mail-setup",
        userId,
      })
      .returning();
    if (!sparseICloudAccount) throw new Error("Sparse Mail account fixture was not created.");
    const statusSourceUpdatedAt = new Date("2026-07-16T10:30:00.000Z");
    const statusActions = {
      claimed: { afterDays: 1, mailboxId: null, type: "trash" as const },
      failed: { afterDays: 1, mailboxId: customLabelId, type: "add_label" as const },
      pending: { afterDays: 1, mailboxId: null, type: "archive" as const },
      reconcile: { afterDays: 1, mailboxId: null, type: "mark_read" as const },
      succeeded: { afterDays: 1, mailboxId: null, type: "star" as const },
    };
    await database.db.insert(mailRuleWorkItems).values([
      {
        accountId: enabledAccountId,
        action: statusActions.pending,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.pending),
        dueAt: new Date("2026-07-16T11:00:00.000Z"),
        nextAttemptAt: new Date("2026-07-16T11:00:00.000Z"),
        profileId,
        profileVersion: 1,
        remoteThreadId: "thread-1",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        threadId,
        userId,
      },
      {
        accountId: enabledAccountId,
        action: statusActions.claimed,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.claimed),
        attemptCount: 1,
        claimId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        claimedAt: new Date("2026-07-16T11:30:00.000Z"),
        claimMode: "execute",
        dueAt: new Date("2026-07-16T11:15:00.000Z"),
        nextAttemptAt: new Date("2026-07-16T11:15:00.000Z"),
        profileId,
        profileVersion: 1,
        remoteThreadId: "thread-1",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        status: "claimed",
        threadId,
        userId,
      },
      {
        accountId: enabledAccountId,
        action: statusActions.reconcile,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.reconcile),
        dueAt: new Date("2026-07-16T11:20:00.000Z"),
        nextAttemptAt: new Date("2026-07-16T11:20:00.000Z"),
        profileId,
        profileVersion: 1,
        providerEffect: "indeterminate",
        remoteThreadId: "thread-1",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        status: "reconcile",
        threadId,
        userId,
      },
      {
        accountId: enabledAccountId,
        action: statusActions.succeeded,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.succeeded),
        completedAt: new Date("2026-07-16T12:00:00.000Z"),
        dueAt: new Date("2026-07-16T11:25:00.000Z"),
        nextAttemptAt: new Date("2026-07-16T12:00:00.000Z"),
        profileId,
        profileVersion: 1,
        providerEffect: "applied",
        remoteThreadId: "thread-1",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        status: "succeeded",
        threadId,
        userId,
      },
      {
        accountId: enabledAccountId,
        action: statusActions.failed,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.failed),
        completedAt: new Date("2026-07-16T12:05:00.000Z"),
        dueAt: new Date("2026-07-16T11:30:00.000Z"),
        lastErrorCode: "provider_rejected",
        lastErrorMessage: "The provider rejected this operation.",
        nextAttemptAt: new Date("2026-07-16T12:05:00.000Z"),
        profileId,
        profileVersion: 1,
        providerEffect: "rejected",
        remoteThreadId: "thread-1",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        status: "failed",
        threadId,
        userId,
      },
      {
        accountId: disabledAccountId,
        action: statusActions.pending,
        actionFingerprint: durableMailRuleActionFingerprint(statusActions.pending),
        completedAt: new Date("2026-07-16T12:10:00.000Z"),
        dueAt: new Date("2026-07-16T11:35:00.000Z"),
        lastErrorCode: "source_unavailable",
        lastErrorMessage: "The connected Mail source is no longer available.",
        nextAttemptAt: new Date("2026-07-16T12:10:00.000Z"),
        profileId,
        profileVersion: 1,
        providerEffect: "none",
        remoteThreadId: "disabled-thread",
        ruleId: legacyRuleId,
        ruleVersion: 1,
        sourceUpdatedAt: statusSourceUpdatedAt,
        status: "failed",
        threadId: null,
        userId,
      },
    ]);
    await database.db.insert(mailCalendarCommitmentIntakes).values([
      {
        accountId: enabledAccountId,
        attachment: {
          contentType: "text/calendar",
          filename: "preview.ics",
          id: "setup-preview-part",
          size: 64,
        },
        attachmentFingerprint: "a".repeat(64),
        evidenceKind: "calendar_attachment_metadata",
        idempotencyKey: "b".repeat(64),
        remoteMessageId: "setup-preview-message",
        remotePartId: "setup-preview-part",
        remoteThreadId: "thread-1",
        sourceFingerprint: "c".repeat(64),
        sourceThreadId: threadId,
        sourceThreadRevision: statusSourceUpdatedAt,
        userId,
      },
      {
        accountId: enabledAccountId,
        attachment: {
          contentType: "text/calendar",
          filename: "verified.ics",
          id: "setup-verified-part",
          size: 64,
        },
        attachmentFingerprint: "d".repeat(64),
        authority: "server_verified",
        evidenceKind: "verified_calendar_attachment",
        idempotencyKey: "e".repeat(64),
        remoteMessageId: "setup-verified-message",
        remotePartId: "setup-verified-part",
        remoteThreadId: "thread-1",
        sourceFingerprint: "f".repeat(64),
        sourceThreadId: threadId,
        sourceThreadRevision: statusSourceUpdatedAt,
        status: "pending",
        userId,
      },
    ]);
    await expect(service.listSetupContext(userId)).resolves.toMatchObject({
      accounts: [
        {
          accountId: enabledAccountId,
          automation: {
            failedCount: 1,
            inProgressCount: 1,
            lastCompletedAt: "2026-07-16T12:05:00.000Z",
            pendingCount: 1,
            reconciliationCount: 1,
          },
          automaticRuleExecution: true,
          email: "enabled@example.com",
          label: "Enabled",
          mailboxes: expect.arrayContaining([
            expect.objectContaining({ id: inboxId, role: "inbox" }),
          ]),
          provider: "google",
          health: expect.objectContaining({ state: "ready" }),
          syncStatus: "idle",
        },
        {
          accountId: sparseICloudAccount.id,
          automation: {
            failedCount: 0,
            inProgressCount: 0,
            pendingCount: 0,
            reconciliationCount: 0,
          },
          automaticRuleExecution: false,
          lastSyncAttemptAt: "2026-07-16T09:55:00.000Z",
          lastSyncedAt: "2026-07-16T10:00:00.000Z",
          mailboxes: [],
          nextSyncAt: "2026-07-16T10:05:00.000Z",
          provider: "icloud",
        },
      ],
      commitmentIntake: {
        automaticCreationEnabled: false,
        previewOnlyCount: 1,
        serverVerifiedCount: 0,
      },
      automation: {
        executionLimitPerRun: 6,
        failedCount: 1,
        inProgressCount: 1,
        lastCompletedAt: "2026-07-16T12:05:00.000Z",
        oldestDueAt: "2026-07-16T11:00:00.000Z",
        pendingCount: 1,
        reconciliationCount: 1,
      },
      safety: {
        delayedRetentionAutomation: true,
        permanentDeletion: false,
        providerFilterCreation: false,
        spamClassification: false,
        unsubscribeAutomation: false,
      },
    });
    await expect(
      service.validateProfileSources(database.db, userId, [enabledAccountId]),
    ).resolves.toBeUndefined();
    await expect(
      service.validateProfileSources(database.db, userId, [disabledAccountId]),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await database.db
      .delete(calendarAccounts)
      .where(eq(calendarAccounts.id, sparseICloudAccount.id));

    const context = {
      principal: {
        actorId: userId,
        actorType: "agent" as const,
        scopes: new Set(["mail:read" as const, "mail:write" as const]),
        userId,
      },
      requestId: "mail-attention",
    };
    const input = {
      expiresAt: null,
      importance: "high" as const,
      kind: "important" as const,
      occursAt: null,
      summary: "Ada needs a reply.",
      title: "Reply to Ada",
    };
    const observedThread = await service.getThread(userId, threadId);
    const [first, second] = await Promise.all([
      service.upsertAttentionItem(threadId, input, context),
      service.upsertAttentionItem(threadId, input, { ...context, requestId: "mail-attention-2" }),
    ]);
    expect(second.id).toBe(first.id);
    expect(first).toMatchObject({
      domain: "mail",
      relatedEntityId: threadId,
      relatedEntityType: "mail_thread",
      source: {
        accountId: enabledAccountId,
        provider: "google",
        remoteId: "thread-1",
        revision: observedThread.updatedAt,
        sourceType: "mail_thread",
      },
      status: "open",
    });
    const refreshedRevision = new Date(new Date(observedThread.updatedAt).getTime() + 1_000);
    await database.db
      .update(mailThreads)
      .set({ updatedAt: refreshedRevision })
      .where(eq(mailThreads.id, threadId));
    const refreshed = await service.upsertAttentionItem(
      threadId,
      {
        ...input,
        expiresAt: "2026-07-30T12:00:00.000Z",
        occursAt: "2026-07-29T12:00:00.000Z",
      },
      {
        ...context,
        requestId: "mail-attention-refresh",
      },
    );
    expect(refreshed).toMatchObject({
      expiresAt: "2026-07-30T12:00:00.000Z",
      id: first.id,
      occursAt: "2026-07-29T12:00:00.000Z",
      source: { revision: refreshedRevision.toISOString() },
    });
    await expect(
      service.upsertAttentionItem(disabledAccountId, input, {
        ...context,
        requestId: "mail-attention-missing",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(database.db.select().from(attentionItems)).resolves.toEqual([
      expect.objectContaining({ id: first.id }),
    ]);
    const attentionAudits = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.entityId, first.id));
    expect(attentionAudits).toHaveLength(3);
    expect(attentionAudits.map((event) => event.after)).toEqual([
      {
        domain: "mail",
        importance: "high",
        kind: "important",
        relatedEntityType: "mail_thread",
        status: "open",
        version: 1,
      },
      {
        domain: "mail",
        importance: "high",
        kind: "important",
        relatedEntityType: "mail_thread",
        status: "open",
        version: 2,
      },
      {
        domain: "mail",
        importance: "high",
        kind: "important",
        relatedEntityType: "mail_thread",
        status: "open",
        version: 3,
      },
    ]);
    const attentionAuditJson = JSON.stringify(attentionAudits);
    expect(attentionAuditJson).not.toContain("Reply to Ada");
    expect(attentionAuditJson).not.toContain("Ada needs a reply.");
    expect(attentionAuditJson).not.toContain("thread-1");
    expect(attentionAuditJson).not.toContain(enabledAccountId);
  });

  it("owns bounded batch partial effects and correlation in the Mail API", async () => {
    gateway.update.mockImplementation(async (_userId, _accountId, remoteThreadId) => {
      if (remoteThreadId === "thread-2") throw new Error("Provider unavailable");
    });
    const context = {
      principal: {
        actorId: userId,
        actorType: "agent" as const,
        scopes: new Set(["mail:read" as const, "mail:write" as const]),
        userId,
      },
      requestId: "bulk-partial",
    };
    try {
      await expect(
        service.bulkUpdateThreads(
          {
            items: [
              {
                expectedUpdatedAt: (await service.getThread(userId, threadId)).updatedAt,
                id: threadId,
              },
              {
                expectedUpdatedAt: (await service.getThread(userId, secondThreadId)).updatedAt,
                id: secondThreadId,
              },
            ],
            unread: true,
          },
          context,
        ),
      ).resolves.toEqual({
        failedCount: 1,
        failures: [
          {
            error: {
              code: "service_unavailable",
              details: null,
              message: "The provider Mail update failed.",
              status: 503,
            },
            id: secondThreadId,
          },
        ],
        updatedCount: 1,
        updatedIds: [threadId],
      });
      const correlated = await database.db
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.requestId, "bulk-partial"));
      expect(correlated).toEqual([
        expect.objectContaining({
          action: "mail.thread.updated",
          entityId: threadId,
          entityType: "mail_thread",
        }),
      ]);
    } finally {
      gateway.update.mockReset();
      gateway.update.mockResolvedValue(undefined);
    }
  });

  it("reports a repair action when provider success precedes local rollback", async () => {
    await database.pool.query(`
      CREATE OR REPLACE FUNCTION fail_mail_audit_for_test() RETURNS trigger AS $$
      BEGIN
        IF NEW.request_id = 'bulk-local-failure' THEN
          RAISE EXCEPTION 'forced audit failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_mail_audit_for_test
      BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION fail_mail_audit_for_test();
    `);
    const [before] = await database.db
      .select()
      .from(mailThreads)
      .where(eq(mailThreads.id, threadId));
    if (!before) throw new Error("Thread fixture disappeared.");
    try {
      const app = new Hono<AppEnv>();
      app.use("*", async (context, next) => {
        context.set("principal", {
          actorId: userId,
          actorType: "agent",
          scopes: new Set(["mail:read", "mail:write"]),
          userId,
        });
        context.set("requestId", "bulk-local-failure");
        await next();
      });
      app.onError(errorResponse);
      registerMailRoutes({
        app,
        mail: service,
        mutationContext: (context) => ({
          principal: context.get("principal"),
          requestId: context.get("requestId"),
        }),
      });
      const response = await app.request("/v1/mail/threads/bulk", {
        body: JSON.stringify({
          items: [{ expectedUpdatedAt: before.updatedAt.toISOString(), id: threadId }],
          starred: !before.starred,
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      expect(response.status).toBe(200);
      const { result } = (await response.json()) as {
        result: Awaited<ReturnType<typeof service.bulkUpdateThreads>>;
      };
      expect(result).toMatchObject({
        failedCount: 1,
        failures: [
          {
            error: {
              code: "service_unavailable",
              details: {
                accountId: enabledAccountId,
                partialEffect: true,
                repairAction: "sync_mail_account",
                threadId,
              },
              status: 503,
            },
            id: threadId,
          },
        ],
        updatedCount: 0,
      });
      const [after] = await database.db
        .select()
        .from(mailThreads)
        .where(eq(mailThreads.id, threadId));
      expect(after?.starred).toBe(before.starred);
      expect(gateway.update).toHaveBeenCalledWith(
        userId,
        enabledAccountId,
        "thread-1",
        expect.any(Object),
      );
      await expect(
        database.db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.requestId, "bulk-local-failure")),
      ).resolves.toEqual([]);
    } finally {
      await database.pool.query(`
        DROP TRIGGER IF EXISTS fail_mail_audit_for_test ON audit_events;
        DROP FUNCTION IF EXISTS fail_mail_audit_for_test();
      `);
    }
  });

  it("uses thread revisions to detect opposing provider-backed updates", async () => {
    const observed = await service.getThread(userId, threadId);
    let arrivals = 0;
    const releaseUpdates: Array<() => void> = [];
    const bothProviderCallsArrived = new Promise<void>((resolve) => {
      gateway.update.mockImplementation(async () => {
        arrivals += 1;
        if (arrivals === 2) resolve();
        await new Promise<void>((release) => {
          releaseUpdates.push(release);
        });
      });
    });
    const first = service.updateThread(
      userId,
      threadId,
      { expectedUpdatedAt: observed.updatedAt, starred: true },
      { actorId: userId, actorType: "agent" },
      "revision-first",
    );
    const second = service.updateThread(
      userId,
      threadId,
      { expectedUpdatedAt: observed.updatedAt, starred: false },
      { actorId: userId, actorType: "agent" },
      "revision-second",
    );
    await bothProviderCallsArrived;
    for (const release of releaseUpdates) release();
    const outcomes = await Promise.allSettled([first, second]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === "rejected")).toEqual([
      expect.objectContaining({
        reason: expect.objectContaining({
          code: "service_unavailable",
          details: expect.objectContaining({
            partialEffect: true,
            repairAction: "sync_mail_account",
          }),
        }),
      }),
    ]);
    gateway.update.mockReset();
    gateway.update.mockResolvedValue(undefined);
  });

  it("validates rule references and preserves explicit partial updates", async () => {
    const context = {
      principal: {
        actorId: userId,
        actorType: "user" as const,
        scopes: new Set(["mail:read" as const, "mail:write" as const]),
        userId,
      },
      requestId: "rule-validation",
    };
    const baseRule = {
      actions: [{ afterDays: 0, mailboxId: null, type: "mark_read" as const }],
      condition: {
        field: "sender" as const,
        operator: "ends_with" as const,
        value: "@example.com",
      },
      confidenceThreshold: null,
      description: "Read known senders.",
      enabled: false as const,
      name: "Known senders",
      policy: "preview" as const,
      profileId,
      sourceIds: [enabledAccountId],
    };
    await expect(
      service.createRule({ ...baseRule, profileId: disabledAccountId }, context),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.createRule({ ...baseRule, sourceIds: [disabledAccountId] }, context),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.createRule(
        {
          ...baseRule,
          actions: [{ afterDays: 0, mailboxId: disabledAccountId, type: "add_label" }],
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.createRule(
        {
          ...baseRule,
          actions: [{ afterDays: 0, mailboxId: inboxId, type: "add_label" }],
          sourceIds: [],
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.createRule(
        {
          ...baseRule,
          actions: [{ afterDays: 0, mailboxId: inboxId, type: "add_label" }],
        },
        context,
      ),
    ).rejects.toThrow("ordinary user label");
    const [foreignAccount] = await database.db
      .insert(calendarAccounts)
      .values({ label: "Foreign", provider: "google", userId })
      .returning();
    if (!foreignAccount) throw new Error("Foreign account fixture is missing.");
    const [foreignLabel] = await database.db
      .insert(mailboxes)
      .values({
        accountId: foreignAccount.id,
        name: "Other label",
        provider: "google",
        remoteMailboxId: "Label_Other",
        role: "custom",
        userId,
      })
      .returning();
    if (!foreignLabel) throw new Error("Foreign label fixture is missing.");
    await expect(
      service.createRule(
        {
          ...baseRule,
          actions: [{ afterDays: 0, mailboxId: foreignLabel.id, type: "add_label" }],
        },
        context,
      ),
    ).rejects.toThrow("owns the label");

    const rule = await service.createRule(
      {
        ...baseRule,
        actions: [{ afterDays: 0, mailboxId: customLabelId, type: "add_label" }],
      },
      context,
    );
    expect(rule).toMatchObject({
      confidenceThreshold: null,
      profileId,
      sourceIds: [enabledAccountId],
    });
    await expect(
      service.previewRule(userId, {
        actions: baseRule.actions,
        condition: baseRule.condition,
        confidenceThreshold: null,
        description: baseRule.description,
        sourceIds: [],
      }),
    ).resolves.toMatchObject({ matchedCount: 2, scannedCount: 2 });
    await expect(
      service.updateRule(disabledAccountId, { enabled: false, expectedVersion: 1 }, context),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      service.updateRule(rule.id, { expectedVersion: 99, name: "Stale rule name" }, context),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      service.updateRule(
        rule.id,
        { expectedVersion: rule.version, policy: "approved_rule" },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.updateRule(rule.id, { enabled: true, expectedVersion: rule.version }, context),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await database.db
      .update(domainProfiles)
      .set({ status: "draft" })
      .where(eq(domainProfiles.id, profileId));
    const draftProfilePreview = await service.previewSavedRule(userId, rule.id);
    await expect(
      service.activateRule(
        rule.id,
        {
          expectedCandidateIds: draftProfilePreview.candidates.map((candidate) => candidate.id),
          expectedPreviewFingerprint: draftProfilePreview.fingerprint,
          expectedPreviewedAt: draftProfilePreview.previewedAt,
          expectedVersion: rule.version,
        },
        context,
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    await expect(
      service.updateRule(
        rule.id,
        {
          actions: baseRule.actions,
          confidenceThreshold: null,
          expectedVersion: rule.version,
          profileId: null,
          sourceIds: [],
        },
        context,
      ),
    ).resolves.toMatchObject({
      confidenceThreshold: null,
      profileId: null,
      sourceIds: [],
      version: 2,
    });
    await expect(
      service.activateRule(
        rule.id,
        {
          expectedCandidateIds: [],
          expectedPreviewFingerprint: "a".repeat(64),
          expectedPreviewedAt: "2026-07-16T12:00:00.000Z",
          expectedVersion: 1,
        },
        context,
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: expect.objectContaining({ currentVersion: 2 }),
    });

    let partial = await service.updateRule(
      rule.id,
      { description: "Updated without changing matching behavior.", expectedVersion: 2 },
      context,
    );
    partial = await service.updateRule(
      rule.id,
      {
        condition: { field: "subject", operator: "contains", value: "Project" },
        expectedVersion: partial.version,
      },
      context,
    );
    partial = await service.updateRule(
      rule.id,
      { confidenceThreshold: null, expectedVersion: partial.version },
      context,
    );
    partial = await service.updateRule(
      rule.id,
      { expectedVersion: partial.version, profileId },
      context,
    );
    partial = await service.updateRule(
      rule.id,
      { expectedVersion: partial.version, sourceIds: [enabledAccountId] },
      context,
    );
    expect(partial).toMatchObject({
      profileId,
      sourceIds: [enabledAccountId],
      version: 7,
    });
  });

  it("fails closed across Mail rule activation safety boundaries", async () => {
    const context = mutationContext("rule-safety-matrix");
    const activationInputFor = async (rule: Awaited<ReturnType<typeof service.createRule>>) => {
      const preview = await service.previewSavedRule(userId, rule.id);
      return {
        expectedCandidateIds: preview.candidates.map((candidate) => candidate.id),
        expectedPreviewFingerprint: preview.fingerprint,
        expectedPreviewedAt: preview.previewedAt,
        expectedVersion: rule.version,
      };
    };
    const baseRule = {
      actions: [{ afterDays: 0, mailboxId: null, type: "mark_read" as const }],
      condition: {
        field: "sender" as const,
        operator: "ends_with" as const,
        value: "@example.com",
      },
      confidenceThreshold: null,
      description: "Safety boundary fixture.",
      enabled: false as const,
      policy: "preview" as const,
    };
    const missingActivation = {
      expectedCandidateIds: [],
      expectedPreviewFingerprint: "a".repeat(64),
      expectedPreviewedAt: "2026-07-16T12:00:00.000Z",
      expectedVersion: 1,
    };
    await expect(service.previewSavedRule(userId, disabledAccountId)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      service.activateRule(disabledAccountId, missingActivation, context),
    ).rejects.toMatchObject({ code: "not_found" });

    const activeRule = (await service.listRules(userId)).find(
      (rule) => rule.enabled && rule.policy === "approved_rule",
    );
    if (!activeRule) throw new Error("Active Mail rule fixture is missing.");
    await expect(
      service.activateRule(
        activeRule.id,
        { ...missingActivation, expectedVersion: activeRule.version },
        context,
      ),
    ).rejects.toThrow("already active");

    const noProfile = await service.createRule(
      {
        ...baseRule,
        name: "Missing profile",
        profileId: null,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(
        noProfile.id,
        {
          ...(await activationInputFor(noProfile)),
          expectedPreviewedAt: "2026-07-16T13:01:01.000Z",
        },
        context,
      ),
    ).rejects.toThrow("review expired");
    await expect(
      service.activateRule(noProfile.id, await activationInputFor(noProfile), context),
    ).rejects.toThrow("Link an active Mail profile");

    const ambiguousTrash = await service.createRule(
      {
        ...baseRule,
        actions: [
          { afterDays: 1, mailboxId: null, type: "trash" },
          { afterDays: 0, mailboxId: null, type: "mark_read" },
        ],
        name: "Ambiguous Trash recovery",
        profileId,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(ambiguousTrash.id, await activationInputFor(ambiguousTrash), context),
    ).rejects.toThrow("Trash as its only action");

    const duplicateSources = await service.createRule(
      {
        ...baseRule,
        name: "Duplicate sources",
        profileId,
        sourceIds: [enabledAccountId, enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(
        duplicateSources.id,
        await activationInputFor(duplicateSources),
        context,
      ),
    ).rejects.toThrow("explicit Mail account sources");

    await database.db
      .update(domainProfiles)
      .set({
        preferences: {
          importantEmailHandling: "inbox_only",
          inboxStyle: "conservative",
          noiseDisposition: "archive_after_days",
        },
        sourceContexts: [
          {
            notes: null,
            purpose: "Primary inbox",
            sourceId: enabledAccountId,
            sourceLabel: "Enabled",
          },
        ],
        status: "active",
      })
      .where(eq(domainProfiles.id, profileId));
    const invalidPreferencesRule = await service.createRule(
      {
        ...baseRule,
        name: "Invalid preferences",
        profileId,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(
        invalidPreferencesRule.id,
        await activationInputFor(invalidPreferencesRule),
        context,
      ),
    ).rejects.toThrow("valid Mail retention preferences");

    const [icloudAccount] = await database.db
      .insert(calendarAccounts)
      .values({
        calendarEnabled: false,
        email: "icloud@example.com",
        label: "iCloud",
        mailEnabled: true,
        provider: "icloud",
        providerAccountId: "icloud-rule-safety",
        userId,
      })
      .returning();
    if (!icloudAccount) throw new Error("iCloud rule source fixture was not created.");
    await database.db
      .update(domainProfiles)
      .set({
        preferences: {
          importantEmailHandling: "inbox_only",
          inboxStyle: "conservative",
          noiseDisposition: "review_only",
        },
        sourceContexts: [
          {
            notes: null,
            purpose: "Primary inbox",
            sourceId: enabledAccountId,
            sourceLabel: "Enabled",
          },
          {
            notes: null,
            purpose: "iCloud inbox",
            sourceId: icloudAccount.id,
            sourceLabel: "iCloud",
          },
        ],
        status: "active",
      })
      .where(eq(domainProfiles.id, profileId));
    const icloudRule = await service.createRule(
      {
        ...baseRule,
        name: "Unsupported automatic source",
        profileId,
        sourceIds: [icloudAccount.id],
      },
      context,
    );
    await expect(
      service.activateRule(icloudRule.id, await activationInputFor(icloudRule), context),
    ).rejects.toThrow("require explicit Google Mail sources");

    const retentionRule = await service.createRule(
      {
        ...baseRule,
        actions: [{ afterDays: 0, mailboxId: null, type: "archive" }],
        name: "Immediate archive uses durable work",
        profileId,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(retentionRule.id, await activationInputFor(retentionRule), context),
    ).resolves.toMatchObject({
      rule: { enabled: true, policy: "approved_rule", version: 2 },
    });
    await expect(
      database.db
        .select()
        .from(mailRuleWorkItems)
        .where(eq(mailRuleWorkItems.ruleId, retentionRule.id)),
    ).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: { afterDays: 0, mailboxId: null, type: "archive" },
          profileId,
          profileVersion: expect.any(Number),
          ruleVersion: 2,
          status: "pending",
          threadId,
        }),
      ]),
    );

    const labelRule = await service.createRule(
      {
        ...baseRule,
        actions: [{ afterDays: 0, mailboxId: customLabelId, type: "add_label" }],
        name: "Apply project label",
        profileId,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    await expect(
      service.activateRule(labelRule.id, await activationInputFor(labelRule), context),
    ).resolves.toMatchObject({
      rule: { enabled: true, policy: "approved_rule", version: 2 },
    });
  });

  it("rejects activation when a locked candidate changes after review", async () => {
    await database.db
      .update(domainProfiles)
      .set({
        preferences: {
          importantEmailHandling: "inbox_only",
          inboxStyle: "conservative",
          noiseDisposition: "review_only",
        },
        sourceContexts: [
          {
            notes: null,
            purpose: "Primary inbox",
            sourceId: enabledAccountId,
            sourceLabel: "Enabled",
          },
        ],
        status: "active",
      })
      .where(eq(domainProfiles.id, profileId));
    const context = mutationContext("candidate-drift-create");
    const rule = await service.createRule(
      {
        actions: [{ afterDays: 0, mailboxId: null, type: "mark_read" }],
        condition: { field: "sender", operator: "ends_with", value: "@example.com" },
        confidenceThreshold: null,
        description: "Mark example senders read.",
        enabled: false,
        name: "Candidate drift rule",
        policy: "preview",
        profileId,
        sourceIds: [enabledAccountId],
      },
      context,
    );
    const reviewed = await service.previewSavedRule(userId, rule.id);
    const updater = await database.pool.connect();
    let committed = false;
    try {
      await updater.query("BEGIN");
      await updater.query(
        `UPDATE mail_threads
         SET subject = 'Changed but still matching', updated_at = updated_at + interval '1 second'
         WHERE id = $1`,
        [threadId],
      );
      const activation = service.activateRule(
        rule.id,
        {
          expectedCandidateIds: reviewed.candidates.map((candidate) => candidate.id),
          expectedPreviewFingerprint: reviewed.fingerprint,
          expectedPreviewedAt: reviewed.previewedAt,
          expectedVersion: rule.version,
        },
        mutationContext("candidate-drift-activate"),
      );
      await new Promise<void>((resolveTurn) => {
        setImmediate(resolveTurn);
      });
      await updater.query("COMMIT");
      committed = true;
      await expect(activation).rejects.toThrow("exact Mail rule preview changed");
    } finally {
      if (!committed) await updater.query("ROLLBACK");
      updater.release();
    }
    const [stored] = await database.db.select().from(mailRules).where(eq(mailRules.id, rule.id));
    expect(stored).toMatchObject({ enabled: false, policy: "preview", version: rule.version });
  });

  it("reports preview truncation only when more than 200 conversations exist", async () => {
    await database.db.insert(mailThreads).values(
      Array.from({ length: 198 }, (_, index) => ({
        accountId: enabledAccountId,
        bodyText: "Preview body",
        from: { address: `preview-${index}@example.com`, name: null },
        provider: "google" as const,
        receivedAt: new Date(`2026-07-14T${String(index % 24).padStart(2, "0")}:00:00.000Z`),
        remoteMailboxIds: ["INBOX"],
        remoteThreadId: `preview-${index}`,
        snippet: "Preview",
        subject: "Preview",
        to: [],
        unread: false,
        userId,
      })),
    );
    const input = {
      actions: [{ afterDays: 0, mailboxId: null, type: "mark_read" as const }],
      condition: {
        field: "sender" as const,
        operator: "ends_with" as const,
        value: "@example.com",
      },
      confidenceThreshold: null,
      description: "Preview bounded window.",
      sourceIds: [enabledAccountId],
    };
    await expect(service.previewRule(userId, input)).resolves.toMatchObject({
      scannedCount: 200,
      window: { limit: 200, truncated: false },
    });
    await database.db.insert(mailThreads).values({
      accountId: enabledAccountId,
      bodyText: "One more",
      from: { address: "one-more@example.com", name: null },
      provider: "google",
      receivedAt: new Date("2026-07-16T11:00:00.000Z"),
      remoteMailboxIds: ["INBOX"],
      remoteThreadId: "preview-overflow",
      snippet: "One more",
      subject: "One more",
      to: [],
      unread: false,
      userId,
    });
    await expect(service.previewRule(userId, input)).resolves.toMatchObject({
      scannedCount: 200,
      window: { limit: 200, truncated: true },
    });
  });
  it.each(["ready", "retrying", "reconnect", "syncing"] as const)(
    "keeps scoped Mail %s health independent of Calendar authorization",
    async (state) => {
      const at = "2026-07-16T12:00:00.000Z";
      const recovery =
        state === "reconnect" ? "reconnect" : state === "retrying" ? "automatic" : null;
      const health: ConnectedAccountHealth = {
        state: state === "syncing" ? ("ready" as const) : state,
        recovery,
        message: recovery ? "Mail needs recovery" : null,
        nextSyncAt: recovery === "reconnect" ? null : at,
      };
      const [account] = await database.db
        .insert(calendarAccounts)
        .values({
          userId,
          provider: "google",
          providerAccountId: `scoped-${state}`,
          label: `Scoped ${state}`,
          calendarEnabled: true,
          mailEnabled: true,
          syncStatus: state === "syncing" ? "syncing" : "error",
          syncRecovery: "reconnect",
          syncFailureCount: 1,
          syncErrorCode: "google_permission_missing",
          syncErrorCategory: "authorization",
          syncClaimId: state === "syncing" ? "11111111-1111-4111-8111-111111111111" : null,
          syncError: "Calendar authorization required",
          lastSyncedAt: new Date(at),
          syncCapabilities: {
            calendar: {
              lastAttemptAt: at,
              lastSyncedAt: null,
              failureCount: 1,
              errorCode: "google_permission_missing",
              errorCategory: "authorization",
              status: 403,
              health: {
                state: "reconnect",
                recovery: "reconnect",
                message: "Calendar authorization required",
                nextSyncAt: null,
              },
            },
            mail: {
              lastAttemptAt: at,
              lastSyncedAt: null,
              failureCount: recovery ? 1 : 0,
              errorCode: recovery ? "google_permission_missing" : null,
              errorCategory: recovery ? "authorization" : null,
              status: recovery ? 403 : null,
              health,
            },
          },
        })
        .returning();
      if (!account) throw new Error("Missing scoped account");
      const setup = await service.listSetupContext(userId);
      const mail = setup.accounts.find((source) => source.accountId === account.id);
      expect(mail).toMatchObject({
        health: { state },
        lastSyncedAt: null,
        lastSyncAttemptAt: at,
        nextSyncAt: health.nextSyncAt,
        syncStatus: state === "syncing" ? "syncing" : recovery ? "error" : "idle",
        sendCapability: state === "reconnect" ? "reconnect" : "available",
      });
      expect(projectReconnect("mail", "Mail", account)).toHaveLength(state === "reconnect" ? 1 : 0);
      expect(projectReconnect("calendar", "Calendar", account)).toHaveLength(1);
      await database.db.delete(calendarAccounts).where(eq(calendarAccounts.id, account.id));
    },
  );
});
