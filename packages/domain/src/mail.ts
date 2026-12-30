import { z } from "zod";
import {
  attentionItemImportanceSchema,
  attentionItemKindSchema,
  configuredRuleBaseSchema,
  domainPreferenceValueSchema,
  domainSourceContextSchema,
  upsertDomainProfileInputSchema,
} from "./assistant.js";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { connectedAccountHealthSchema, connectorSyncStatusSchema } from "./connection.js";
import type { AgentMutationPolicy } from "./feature-contracts.js";

export {
  type ChangeMailView,
  changeMailViewSchema,
  formatMailSearch,
  isMailSearchReference,
  MAIL_VIEW_LIMIT,
  type MailSearch,
  mailSearchDateError,
  parseMailSearch,
  type SavedMailView,
  type SavedMailViews,
  savedMailViewSchema,
  savedMailViewsSchema,
} from "./mail-search.js";

import { mailFilingSchema } from "./mail-rules.js";

export const MAIL_RULE_EXECUTION_LIMIT_PER_RUN = 6;

export const mailProviderSchema = z.enum(["google", "icloud", "imap"]);
export type MailProvider = z.infer<typeof mailProviderSchema>;

export const mailboxRoleSchema = z.enum([
  "inbox",
  "sent",
  "drafts",
  "trash",
  "spam",
  "archive",
  "custom",
]);
export type MailboxRole = z.infer<typeof mailboxRoleSchema>;

export const mailboxSchema = z.object({
  accountId: idSchema,
  id: idSchema,
  name: z.string(),
  provider: mailProviderSchema,
  role: mailboxRoleSchema,
  totalCount: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
});
export type Mailbox = z.infer<typeof mailboxSchema>;

const providerAction = z.enum(["available", "reconnect", "unavailable"]);
export const mailAccountCapabilitiesSchema = z.object({
  read: providerAction,
  // Older cached setup responses predate the distinction between reading and changing a flag.
  markRead: providerAction.optional(),
  archive: providerAction,
  labels: providerAction,
  move: providerAction,
  star: providerAction,
  spamReversal: providerAction,
  snooze: z.literal("local"),
  unsubscribe: z.literal("unavailable"),
  attachments: providerAction,
  drafts: z.literal("local"),
  send: providerAction,
  providerFilters: z.literal("unavailable"),
});
export type MailAccountCapabilities = z.infer<typeof mailAccountCapabilitiesSchema>;
export type MailProviderAccess = {
  read: MailAccountCapabilities["read"];
  manage: MailAccountCapabilities["archive"];
  attachments: MailAccountCapabilities["attachments"];
  send: MailAccountCapabilities["send"];
};

/** Connector support and current grants only. Mutations recheck the caller's authority. */
export function mailAccountCapabilities(
  provider: MailProvider,
  folders: readonly Pick<Mailbox, "role">[],
  access: MailProviderAccess,
): MailAccountCapabilities {
  const gmail = provider === "google";
  const has = (role: MailboxRole) => folders.some((folder) => folder.role === role);
  return {
    read: access.read,
    markRead: access.manage,
    archive: gmail || has("archive") ? access.manage : "unavailable",
    labels: gmail ? access.manage : "unavailable",
    move: folders.length > 1 ? access.manage : "unavailable",
    star: access.manage,
    spamReversal: has("spam") && has("inbox") ? access.manage : "unavailable",
    snooze: "local",
    unsubscribe: "unavailable",
    attachments: access.attachments,
    drafts: "local",
    send: access.send,
    providerFilters: "unavailable",
  };
}

export const mailSetupAccountSchema = z.object({
  // Optional for clients holding pre-backfill snapshots. Absence proves no coverage.
  historyCoverage: z.enum(["unknown", "partial", "traversed", "stale"]).optional(),
  capabilities: mailAccountCapabilitiesSchema.optional(),
  accountId: idSchema,
  automation: z.object({
    failedCount: z.int().nonnegative(),
    inProgressCount: z.int().nonnegative(),
    lastCompletedAt: isoDateTimeSchema.nullable(),
    pendingCount: z.int().nonnegative(),
    reconciliationCount: z.int().nonnegative(),
  }),
  automaticRuleExecution: z.boolean(),
  email: z.email().nullable(),
  label: z.string().trim().min(1).max(200),
  health: connectedAccountHealthSchema,
  lastSyncAttemptAt: isoDateTimeSchema.nullable(),
  lastSyncedAt: isoDateTimeSchema.nullable(),
  mailboxes: z.array(mailboxSchema),
  provider: mailProviderSchema,
  sendCapability: z.enum(["available", "reconnect", "unavailable"]),
  nextSyncAt: isoDateTimeSchema.nullable(),
  syncError: z.string().nullable(),
  syncStatus: connectorSyncStatusSchema,
});
export type MailSetupAccount = z.infer<typeof mailSetupAccountSchema>;

export const mailSetupContextSchema = z.object({
  accounts: z.array(mailSetupAccountSchema),
  automation: z.object({
    executionLimitPerRun: z.literal(MAIL_RULE_EXECUTION_LIMIT_PER_RUN),
    failedCount: z.int().nonnegative(),
    inProgressCount: z.int().nonnegative(),
    lastCompletedAt: isoDateTimeSchema.nullable(),
    oldestDueAt: isoDateTimeSchema.nullable(),
    pendingCount: z.int().nonnegative(),
    reconciliationCount: z.int().nonnegative(),
  }),
  commitmentIntake: z.object({
    automaticCreationEnabled: z.literal(false),
    previewOnlyCount: z.int().nonnegative(),
    serverVerifiedCount: z.literal(0),
  }),
  safety: z.object({
    delayedRetentionAutomation: z.literal(true),
    permanentDeletion: z.literal(false),
    providerFilterCreation: z.literal(false),
    spamClassification: z.literal(false),
    unsubscribeAutomation: z.literal(false),
  }),
});
export type MailSetupContext = z.infer<typeof mailSetupContextSchema>;

export const mailAddressSchema = z.object({
  address: z.string(),
  name: z.string().nullable(),
});
export type MailAddress = z.infer<typeof mailAddressSchema>;

const mailHeaderTextSchema = (maximum: number, allowEmpty = false) =>
  z
    .string()
    .trim()
    .min(allowEmpty ? 0 : 1)
    .max(maximum)
    .refine(
      (value) =>
        [...value].every((character) => {
          const codePoint = character.codePointAt(0) ?? 0;
          return codePoint > 31 && (codePoint < 127 || codePoint > 159);
        }),
      { message: "Mail header text cannot contain control characters." },
    );

export const mailRecipientInputSchema = z.object({
  address: z.string().trim().max(320).pipe(z.email()),
  name: mailHeaderTextSchema(200).nullable(),
});
export type MailRecipientInput = z.infer<typeof mailRecipientInputSchema>;

export const mailThreadSchema = z.object({
  /** Metadata from the newest message satisfying the search. Never include MIME data or recipients. */
  match: z
    .object({
      from: mailAddressSchema,
      receivedAt: isoDateTimeSchema,
      filename: z.string().nullable(),
    })
    .optional(),
  agentDiscussedAt: isoDateTimeSchema.optional(),
  accountId: idSchema,
  bodyText: z.string(),
  from: mailAddressSchema,
  id: idSchema,
  mailboxIds: z.array(idSchema),
  messageCount: z.number().int().positive(),
  provider: mailProviderSchema,
  receivedAt: isoDateTimeSchema,
  remoteThreadId: z.string(),
  snippet: z.string(),
  /** When nohmi's snooze ends. Present only on conversations listed as snoozed. */
  snoozedUntil: isoDateTimeSchema.optional(),
  starred: z.boolean(),
  subject: z.string(),
  to: z.array(mailAddressSchema),
  unread: z.boolean(),
  updatedAt: isoDateTimeSchema,
});
export type MailThread = z.infer<typeof mailThreadSchema>;

/**
 * List projection for clients that may cache it. It never carries body text, recipient lists or
 * the provider's thread identifier; those stay on authenticated detail reads.
 */
export const mailThreadSummarySchema = mailThreadSchema.omit({
  bodyText: true,
  remoteThreadId: true,
  to: true,
});
export type MailThreadSummary = z.infer<typeof mailThreadSummarySchema>;

export const mailAttachmentSchema = z.object({
  contentId: z.string().max(1024).optional(),
  contentType: z.string(),
  filename: z.string(),
  id: z.string(),
  projectionIssue: z.enum(["calendar_attachment_projection_overflow"]).optional(),
  providerAttachmentId: z.string().nullable().optional(),
  providerPartId: z.string().nullable().optional(),
  size: z.number().int().nonnegative(),
});
export type MailAttachment = z.infer<typeof mailAttachmentSchema>;

export const MAIL_CALENDAR_PROJECTION_OVERFLOW = "calendar_attachment_projection_overflow" as const;
// A provider message may expose multiple iTIP revisions, but normal invitations stay well
// below this server-enforced ceiling. Larger fanout is kept as one non-executable preview.
export const MAX_MAIL_CALENDAR_PARTS_PER_MESSAGE = 16;

export function calendarAttachmentProjectionOverflow(providerPartId: string): MailAttachment {
  return {
    contentType: "application/x-personal-os-calendar-projection-overflow",
    filename: "",
    id: providerPartId,
    projectionIssue: MAIL_CALENDAR_PROJECTION_OVERFLOW,
    providerAttachmentId: null,
    providerPartId,
    size: 0,
  };
}

export const mailMessageSchema = z.object({
  attachments: z.array(mailAttachmentSchema),
  bodyHtml: z.string().optional(),
  bodyText: z.string(),
  cc: z.array(mailAddressSchema),
  from: mailAddressSchema,
  id: idSchema,
  messageId: z.string().nullable(),
  receivedAt: isoDateTimeSchema,
  references: z.array(z.string()),
  replyTo: z.array(mailAddressSchema),
  threadId: idSchema,
  to: z.array(mailAddressSchema),
});
export type MailMessage = z.infer<typeof mailMessageSchema>;

export const mailCalendarCommitmentIntakeSchema = z
  .object({
    accountId: idSchema,
    attachment: mailAttachmentSchema,
    providerAccountAddressHintHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    authority: z.enum(["provider_projected_unverified", "server_verified"]),
    createdAt: isoDateTimeSchema,
    evidenceKind: z.string().trim().min(1).max(100),
    id: idSchema,
    idempotencyKey: z.string().regex(/^[a-f0-9]{64}$/),
    remoteMessageId: z.string().min(1),
    remotePartId: z.string().min(1),
    remoteThreadId: z.string().min(1),
    sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    sourceMessageId: idSchema.nullable(),
    sourceMessageMailboxIds: z.array(z.string()),
    sourceMessageRevision: z.string().nullable(),
    sourceThreadId: idSchema.nullable(),
    sourceThreadRevision: isoDateTimeSchema,
    status: z.enum(["preview_only", "pending", "claimed", "reconcile", "succeeded", "failed"]),
  })
  .refine(
    (intake) =>
      intake.authority !== "provider_projected_unverified" || intake.status === "preview_only",
    {
      message: "Unverified Mail commitment intake must remain preview-only.",
      path: ["status"],
    },
  );
export type MailCalendarCommitmentIntake = z.infer<typeof mailCalendarCommitmentIntakeSchema>;

export const mailListRulesSchema = z.enum(["all", "sorted", "filed"]);
export type MailListRules = z.infer<typeof mailListRulesSchema>;

export const mailListQuerySchema = z.object({
  listId: idSchema.optional(),
  accountIds: z
    .string()
    .transform((value) => value.split(",").filter(Boolean))
    .pipe(z.array(idSchema))
    .optional(),
  mailboxId: idSchema.optional(),
  mailboxRole: mailboxRoleSchema.optional(),
  query: z.string().trim().min(1).max(200).optional(),
  snoozed: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  starred: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  unread: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  /**
   * Applies the plain Mail rules to the inbox: `sorted` hides receipts and newsletters and brings
   * back unanswered threads; `filed` lists only what the rules filed; `all` lists every inbox
   * conversation, whatever rules, lists or agents did with it and whoever sent it, plus starred and
   * waiting ones that were archived.
   */
  rules: mailListRulesSchema.optional(),
  /** With `rules: "filed"`, only what was filed as this kind. */
  filing: mailFilingSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type MailListQuery = z.infer<typeof mailListQuerySchema>;

/** Summary pages continue after the last row's (receivedAt, id), matching the list order. */
export const mailSummaryQuerySchema = mailListQuerySchema
  .extend({
    beforeId: idSchema.optional(),
    beforeReceivedAt: isoDateTimeSchema.optional(),
  })
  .refine((value) => Boolean(value.beforeReceivedAt) === Boolean(value.beforeId), {
    message: "Both cursor fields are required.",
  });
export type MailSummaryQuery = z.infer<typeof mailSummaryQuerySchema>;
export type MailSummaryCursor = Pick<MailSummaryQuery, "beforeId" | "beforeReceivedAt">;

/** A provider-backed change to a conversation. Fields are intentionally optional
 * so a single keyboard/bulk action can update one or more attributes. */
export const updateMailThreadInputSchema = z
  .object({
    expectedUpdatedAt: isoDateTimeSchema.optional(),
    mailboxIds: z.array(idSchema).max(100).optional(),
    starred: z.boolean().optional(),
    unread: z.boolean().optional(),
  })
  .refine(
    (input) =>
      input.mailboxIds !== undefined || input.starred !== undefined || input.unread !== undefined,
    {
      message: "Provide at least one mail change.",
    },
  );
export type UpdateMailThreadInput = z.infer<typeof updateMailThreadInputSchema>;

export const bulkUpdateMailItemSchema = z.object({
  expectedUpdatedAt: isoDateTimeSchema,
  id: idSchema,
});
export type BulkUpdateMailItem = z.infer<typeof bulkUpdateMailItemSchema>;

export const bulkUpdateMailInputSchema = z
  .object({
    items: z
      .array(bulkUpdateMailItemSchema)
      .min(1)
      .max(6)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
        "Mail conversation IDs must be unique.",
      ),
    starred: z.boolean().optional(),
    unread: z.boolean().optional(),
  })
  .refine((input) => input.starred !== undefined || input.unread !== undefined, {
    message: "Provide at least one bulk Mail change.",
  });
export type BulkUpdateMailInput = z.infer<typeof bulkUpdateMailInputSchema>;

export const bulkUpdateMailResultSchema = z.object({
  failedCount: z.int().nonnegative(),
  failures: z.array(
    z.object({
      error: z.object({
        code: z.string(),
        details: z.unknown().nullable(),
        message: z.string(),
        status: z.int().nullable(),
      }),
      id: idSchema,
    }),
  ),
  updatedCount: z.int().nonnegative(),
  updatedIds: z.array(idSchema),
});
export type BulkUpdateMailResult = z.infer<typeof bulkUpdateMailResultSchema>;

const mailDraftFields = {
  accountId: idSchema,
  body: z.string().max(100_000),
  cc: z.array(mailRecipientInputSchema).max(100).default([]),
  subject: mailHeaderTextSchema(998, true),
  threadId: idSchema.nullable().optional(),
  to: z.array(mailRecipientInputSchema).max(100).default([]),
};

/**
 * `clientRequestId` is an optional create identity chosen by the client. A retry
 * with the same identity, account and content returns the draft the first
 * request created instead of a second draft; reuse for different content is a
 * conflict. Clients without it keep the previous create-per-request behavior.
 */
/** `GET /v1/mail/drafts` filters. `threadId` lists only the drafts on that conversation. */
export const mailDraftListQuerySchema = z.object({ threadId: idSchema.optional() });
export type MailDraftListQuery = z.infer<typeof mailDraftListQuerySchema>;

export const createMailDraftInputSchema = z.object(mailDraftFields).extend({
  clientRequestId: idSchema.optional(),
});
export type CreateMailDraftInput = z.infer<typeof createMailDraftInputSchema>;

export const updateMailDraftInputSchema = z.object(mailDraftFields).extend({
  expectedUpdatedAt: isoDateTimeSchema,
});
export type UpdateMailDraftInput = z.infer<typeof updateMailDraftInputSchema>;

export const deleteMailDraftQuerySchema = updateMailDraftInputSchema.pick({
  expectedUpdatedAt: true,
});

export const sendMailDraftInputSchema = z.object({
  confirmedUpdatedAt: isoDateTimeSchema,
  draftId: idSchema,
});
export type SendMailDraftInput = z.infer<typeof sendMailDraftInputSchema>;

export const reconcileMailDraftInputSchema = z.object({
  outcome: z.enum(["not_sent", "sent"]),
});
export type ReconcileMailDraftInput = z.infer<typeof reconcileMailDraftInputSchema>;

export const mailDraftSchema = z.object(mailDraftFields).extend({
  createdAt: isoDateTimeSchema,
  id: idSchema,
  reconciliationState: z.enum(["in_progress", "none", "sent_mail_review_required"]),
  sendClaimedAt: isoDateTimeSchema.nullable(),
  sendStatus: z.enum(["draft", "sending", "reconcile", "sent"]),
  sentAt: isoDateTimeSchema.nullable(),
  threadId: idSchema.nullable(),
  updatedAt: isoDateTimeSchema,
  /**
   * Present and true only in the drafts list, for a reply a managed Mail decision owns. It is
   * edited from that decision; an ordinary composer's save is refused.
   */
  managedDecision: z.literal(true).optional(),
});
export type MailDraft = z.infer<typeof mailDraftSchema>;

export const mailSnoozeInputSchema = z.object({ until: isoDateTimeSchema });
export type MailSnoozeInput = z.infer<typeof mailSnoozeInputSchema>;

export const mailRuleConditionSchema = z.object({
  field: z.enum(["any", "sender", "subject", "snippet"]).default("any"),
  operator: z.enum(["contains", "equals", "ends_with"]).default("contains"),
  value: z.string().trim().min(1).max(500),
});
export type MailRuleCondition = z.infer<typeof mailRuleConditionSchema>;

export const mailRuleActionSchema = z
  .object({
    afterDays: z.int().min(0).max(365).default(0),
    mailboxId: idSchema.nullable().default(null),
    type: z.enum(["add_label", "archive", "mark_read", "star", "trash"]),
  })
  .superRefine((action, context) => {
    if (action.type === "add_label" && action.mailboxId === null) {
      context.addIssue({
        code: "custom",
        message: "A label action requires a destination mailbox.",
        path: ["mailboxId"],
      });
    }
    if (action.type !== "add_label" && action.mailboxId !== null) {
      context.addIssue({
        code: "custom",
        message: "Only a label action accepts a destination mailbox.",
        path: ["mailboxId"],
      });
    }
  });
export type MailRuleAction = z.infer<typeof mailRuleActionSchema>;

export function mailRuleActionNeedsDurableExecution(_action: MailRuleAction): boolean {
  // Every approved rule effect crosses the durable provider-effect ledger before
  // provider access. Immediate actions differ only in dueAt, never in durability.
  return true;
}

export const mailRuleWorkStatusSchema = z.enum([
  "pending",
  "claimed",
  "reconcile",
  "succeeded",
  "failed",
]);
export type MailRuleWorkStatus = z.infer<typeof mailRuleWorkStatusSchema>;

export const mailRuleProviderEffectSchema = z.enum([
  "none",
  "rejected",
  "indeterminate",
  "applied",
]);
export type MailRuleProviderEffect = z.infer<typeof mailRuleProviderEffectSchema>;

export const legacyMailRuleActionSchema = z.enum(["archive", "mark_read", "star"]);
export type LegacyMailRuleAction = z.infer<typeof legacyMailRuleActionSchema>;

export function resolveStoredMailRule(input: {
  action: LegacyMailRuleAction;
  actions: MailRuleAction[] | null;
  condition: MailRuleCondition | null;
  enabled: boolean;
  policy: AgentMutationPolicy;
  query: string;
}): {
  actions: MailRuleAction[];
  condition: MailRuleCondition;
  policy: AgentMutationPolicy;
} {
  const isLegacy = input.actions === null || input.condition === null;
  return {
    actions: input.actions ?? [
      {
        afterDays: 0,
        mailboxId: null,
        type: input.action,
      },
    ],
    condition: input.condition ?? {
      field: "any",
      operator: "contains",
      value: input.query,
    },
    policy: isLegacy && input.enabled ? "approved_rule" : input.policy,
  };
}

export const mailRuleSchema = configuredRuleBaseSchema.extend({
  declinedVersion: z.int().positive().nullable().optional(),
  actions: z.array(mailRuleActionSchema).min(1).max(10),
  condition: mailRuleConditionSchema,
  domain: z.literal("mail"),
});
export type MailRule = z.infer<typeof mailRuleSchema>;

export const mailProfilePreferencesSchema = z
  .object({
    importantEmailHandling: z
      .enum(["inbox_only", "inbox_and_attention"])
      .default("inbox_and_attention"),
    inboxStyle: z
      .enum(["signal_only", "balanced", "conservative", "custom"])
      .default("conservative"),
    noiseDisposition: z
      .enum(["review_only", "archive_after_days", "trash_after_days"])
      .default("review_only"),
    noiseRetentionDays: z.int().min(1).max(365).nullable().default(null),
  })
  .catchall(domainPreferenceValueSchema)
  .superRefine((preferences, context) => {
    if (preferences.noiseDisposition === "review_only" && preferences.noiseRetentionDays !== null) {
      context.addIssue({
        code: "custom",
        message: "Review-only noise handling cannot set a retention period.",
        path: ["noiseRetentionDays"],
      });
    }
    if (preferences.noiseDisposition !== "review_only" && preferences.noiseRetentionDays === null) {
      context.addIssue({
        code: "custom",
        message: "Delayed noise handling requires a retention period.",
        path: ["noiseRetentionDays"],
      });
    }
  });
export type MailProfilePreferences = z.infer<typeof mailProfilePreferencesSchema>;

export function mailRuleActionsMatchRetentionPreferences(
  actions: MailRuleAction[],
  preferences: MailProfilePreferences,
): boolean {
  return actions.every((action) => {
    if (action.type !== "archive" && action.type !== "trash") return true;
    if (action.type === "archive" && action.afterDays === 0) return true;
    if (action.afterDays === 0) return false;
    const expectedDisposition =
      action.type === "archive" ? "archive_after_days" : "trash_after_days";
    return (
      preferences.noiseDisposition === expectedDisposition &&
      preferences.noiseRetentionDays === action.afterDays
    );
  });
}

export const upsertMailProfileInputSchema = upsertDomainProfileInputSchema
  .extend({
    domain: z.literal("mail"),
    preferences: mailProfilePreferencesSchema,
    sourceContexts: z.array(domainSourceContextSchema.extend({ sourceId: idSchema })).max(50),
  })
  .superRefine((profile, context) => {
    const sourceIds = profile.sourceContexts.map((source) => source.sourceId);
    if (profile.status === "active" && sourceIds.length === 0) {
      context.addIssue({
        code: "custom",
        message: "An active Mail profile requires at least one connected Mail account.",
        path: ["sourceContexts"],
      });
    }
    if (new Set(sourceIds).size !== sourceIds.length) {
      context.addIssue({
        code: "custom",
        message: "Each Mail account can have only one source context.",
        path: ["sourceContexts"],
      });
    }
  });
export type UpsertMailProfileInput = z.infer<typeof upsertMailProfileInputSchema>;

const mailRuleInputSchema = mailRuleSchema.pick({
  actions: true,
  condition: true,
  confidenceThreshold: true,
  description: true,
  enabled: true,
  name: true,
  policy: true,
  profileId: true,
  sourceIds: true,
});

const uniqueMailRuleSourceIdsSchema = z
  .array(idSchema)
  .max(50)
  .refine(
    (sourceIds) => new Set(sourceIds).size === sourceIds.length,
    "Mail rule source accounts must be unique.",
  );

export const createMailRuleInputSchema = mailRuleInputSchema.extend({
  confidenceThreshold: z.null().default(null),
  description: z.string().max(2_000).default(""),
  enabled: z.literal(false).default(false),
  policy: z.literal("preview").default("preview"),
  profileId: idSchema.nullable().default(null),
  sourceIds: uniqueMailRuleSourceIdsSchema.default([]),
});
export type CreateMailRuleInput = z.infer<typeof createMailRuleInputSchema>;

export const updateMailRuleInputSchema = mailRuleInputSchema
  .partial()
  .extend({
    confidenceThreshold: z.null().optional(),
    enabled: z.literal(false).optional(),
    expectedVersion: z.int().positive(),
    policy: z.literal("preview").optional(),
    sourceIds: uniqueMailRuleSourceIdsSchema.optional(),
  })
  .refine(
    (input) => Object.keys(input).some((key) => key !== "expectedVersion"),
    "Provide at least one mail rule change.",
  );
export type UpdateMailRuleInput = z.infer<typeof updateMailRuleInputSchema>;

export const previewMailRuleInputSchema = createMailRuleInputSchema.omit({
  enabled: true,
  name: true,
  policy: true,
  profileId: true,
});
export type PreviewMailRuleInput = z.infer<typeof previewMailRuleInputSchema>;

export const mailRulePreviewSchema = z.object({
  candidates: z.array(
    z.object({
      accountId: idSchema,
      actions: z.array(mailRuleActionSchema.and(z.object({ due: z.boolean() }))),
      from: mailAddressSchema,
      id: idSchema,
      receivedAt: isoDateTimeSchema,
      subject: z.string(),
      updatedAt: isoDateTimeSchema,
    }),
  ),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  matchedCount: z.int().nonnegative(),
  previewedAt: isoDateTimeSchema,
  ruleId: idSchema.nullable(),
  ruleVersion: z.int().positive().nullable(),
  scannedCount: z.int().nonnegative(),
  window: z.object({
    limit: z.literal(200),
    newestReceivedAt: isoDateTimeSchema.nullable(),
    oldestReceivedAt: isoDateTimeSchema.nullable(),
    truncated: z.boolean(),
  }),
});
export type MailRulePreview = z.infer<typeof mailRulePreviewSchema>;

export const activateMailRuleInputSchema = z.object({
  expectedCandidateIds: z.array(idSchema).max(200),
  expectedPreviewFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  expectedPreviewedAt: isoDateTimeSchema,
  expectedVersion: z.int().positive(),
});
export type ActivateMailRuleInput = z.infer<typeof activateMailRuleInputSchema>;

export const upsertMailAttentionItemInputSchema = z.object({
  expiresAt: isoDateTimeSchema.nullable().default(null),
  importance: attentionItemImportanceSchema.default("high"),
  kind: attentionItemKindSchema
    .extract(["important", "upcoming", "follow_up"])
    .default("important"),
  occursAt: isoDateTimeSchema.nullable().default(null),
  summary: z.string().trim().min(1).max(4_000),
  title: z.string().trim().min(1).max(240),
});
export type UpsertMailAttentionItemInput = z.infer<typeof upsertMailAttentionItemInputSchema>;

type MailRuleMatchMaterial = Pick<MailThread, "from" | "snippet" | "subject">;

export function matchesMailRule(
  condition: MailRuleCondition,
  material: MailRuleMatchMaterial,
): boolean {
  const candidates =
    condition.field === "any"
      ? [material.subject, material.snippet, material.from.address, material.from.name ?? ""]
      : condition.field === "sender"
        ? [material.from.address, material.from.name ?? ""]
        : [material[condition.field]];
  const expected = condition.value.toLocaleLowerCase();
  return candidates.some((candidate) => {
    const value = candidate.toLocaleLowerCase();
    if (condition.operator === "equals") return value === expected;
    if (condition.operator === "ends_with") return value.endsWith(expected);
    return value.includes(expected);
  });
}

export function mailRuleActionIsDue(
  action: MailRuleAction,
  receivedAt: string | Date,
  current: Date,
): boolean {
  const received = typeof receivedAt === "string" ? new Date(receivedAt) : receivedAt;
  return current.getTime() - received.getTime() >= action.afterDays * 86_400_000;
}

export const connectICloudInputSchema = z
  .object({
    appSpecificPassword: z.string().trim().min(1, "Enter the app-specific password.").max(128),
    calendar: z.boolean().default(true),
    email: z.email().transform((value) => value.toLowerCase()),
    mail: z.boolean().default(true),
  })
  .refine((value) => value.calendar || value.mail, {
    message: "Select at least one iCloud service",
  });
export type ConnectICloudInput = z.infer<typeof connectICloudInputSchema>;

/**
 * Mail server transport. `tls` opens an encrypted socket (IMAP 993, SMTP 465); `starttls`
 * upgrades before authentication and refuses a server that cannot (IMAP 143, SMTP 587).
 * Plaintext authentication is never offered.
 */
export const mailServerSecuritySchema = z.enum(["tls", "starttls"]);
export type MailServerSecurity = z.infer<typeof mailServerSecuritySchema>;

/** Standard IMAP and SMTP submission ports; others are refused so a host cannot be probed. */
export const IMAP_PORTS = [993, 143] as const;
export const SMTP_PORTS = [465, 587] as const;

const mailServerHostSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter the mail server address.")
  .max(253)
  .refine(
    (value) =>
      /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/.test(value) &&
      !/^[0-9.]+$/.test(value) &&
      !/\.(local|localhost|internal|home|lan|test|invalid|example)$/.test(value) &&
      value !== "localhost",
    { message: "Enter the mail server's public host name." },
  );

export const mailServerEndpointSchema = z.object({
  host: mailServerHostSchema,
  port: z.number().int(),
  security: mailServerSecuritySchema,
});
export type MailServerEndpoint = z.infer<typeof mailServerEndpointSchema>;

export const mailServerPresetIdSchema = z.enum(["fastmail", "yahoo", "custom"]);
export type MailServerPresetId = z.infer<typeof mailServerPresetIdSchema>;

export type MailServerPreset = {
  id: Exclude<MailServerPresetId, "custom">;
  label: string;
  imap: MailServerEndpoint;
  smtp: MailServerEndpoint;
  /** Where the person creates the app password the server requires. */
  appPasswordHelpUrl: string;
};

export const MAIL_SERVER_PRESETS: readonly MailServerPreset[] = [
  {
    appPasswordHelpUrl: "https://www.fastmail.help/hc/en-us/articles/360058752854",
    id: "fastmail",
    imap: { host: "imap.fastmail.com", port: 993, security: "tls" },
    label: "Fastmail",
    smtp: { host: "smtp.fastmail.com", port: 465, security: "tls" },
  },
  {
    appPasswordHelpUrl: "https://help.yahoo.com/kb/SLN15241.html",
    id: "yahoo",
    imap: { host: "imap.mail.yahoo.com", port: 993, security: "tls" },
    label: "Yahoo Mail",
    smtp: { host: "smtp.mail.yahoo.com", port: 465, security: "tls" },
  },
];

export function mailServerPreset(id: MailServerPresetId): MailServerPreset | null {
  return MAIL_SERVER_PRESETS.find((preset) => preset.id === id) ?? null;
}

export const connectImapInputSchema = z
  .object({
    appPassword: z.string().min(1, "Enter the app password.").max(256),
    email: z.email().transform((value) => value.toLowerCase()),
    imap: mailServerEndpointSchema,
    label: z.string().trim().min(1).max(80).optional(),
    preset: mailServerPresetIdSchema.default("custom"),
    smtp: mailServerEndpointSchema,
    /** Login name when it differs from the address. */
    username: z.string().trim().min(1).max(320).optional(),
  })
  .superRefine((value, context) => {
    if (!(IMAP_PORTS as readonly number[]).includes(value.imap.port))
      context.addIssue({
        code: "custom",
        message: "Use IMAP port 993 (TLS) or 143 (STARTTLS).",
        path: ["imap", "port"],
      });
    if (!(SMTP_PORTS as readonly number[]).includes(value.smtp.port))
      context.addIssue({
        code: "custom",
        message: "Use SMTP port 465 (TLS) or 587 (STARTTLS).",
        path: ["smtp", "port"],
      });
  });
export type ConnectImapInput = z.infer<typeof connectImapInputSchema>;

/** Full destination totals, independent of the bounded conversation page. */
export type MailNavigationCounts = Record<
  "all" | "unread" | "starred" | "snoozed" | "sent" | "drafts",
  number
>;
