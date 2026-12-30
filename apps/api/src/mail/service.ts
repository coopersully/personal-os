import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { gmailTraversal, imapTraversal } from "@personal-os/connectors";
import {
  attentionItems,
  auditEvents,
  calendarAccounts,
  type Database,
  domainProfiles,
  mailboxes,
  mailCalendarCommitmentIntakes,
  mailDrafts,
  mailHandledActions,
  mailMessages,
  mailRuleOverrides,
  mailRules,
  mailRuleWorkItems,
  mailSenderScreens,
  mailSnoozes,
  mailThreadClears,
  mailThreads,
  managedMailDecisions,
  users,
} from "@personal-os/database";
import type {
  ActivateMailRuleInput,
  AttentionItem,
  BulkUpdateMailInput,
  BulkUpdateMailResult,
  ClearMailThreadInput,
  CreateMailDraftInput,
  CreateMailRuleInput,
  KeepMailInInboxInput,
  ListMailWaitingSendersQuery,
  MailAddress,
  Mailbox,
  MailDraft,
  MailDraftListQuery,
  MailGlance,
  MailGlanceQuery,
  MailListQuery,
  MailMessage,
  MailProviderAccess,
  MailRecap,
  MailRecapItem,
  MailRule,
  MailRulePreview,
  MailRuleSummary,
  MailScreenedSender,
  MailSenderDecision,
  MailSenderScreenCandidate,
  MailSenderScreening,
  MailSetupContext,
  MailSummaryCursor,
  MailThread,
  MailWaitingSenders,
  PreviewMailRuleInput,
  ScreenMailSenderInput,
  ScreenMailSendersInput,
  SendMailDraftInput,
  UndoMailRecapItemInput,
  UpdateMailDraftInput,
  UpdateMailRuleInput,
  UpdateMailThreadInput,
  UpsertMailAttentionItemInput,
} from "@personal-os/domain";
import {
  ACCOUNT_NOTICE_SUBJECT_PATTERN,
  AUTOMATED_LOCAL_PART_PATTERN,
  addLocalDays,
  BUILD_NOTICE_SUBJECT_PATTERN,
  BULK_BODY_PATTERN,
  dateIn,
  FILED_PROVIDER_CATEGORIES,
  idSchema,
  localDateRange,
  MAIL_FILED_GROUP_DAYS,
  MAIL_GLANCE_ROW_LIMIT,
  MAIL_GLANCE_VERSION,
  MAIL_RECAP_ITEM_LIMIT,
  MAIL_RULE_EXECUTION_LIMIT_PER_RUN,
  MAIL_RULE_REPLY_WINDOW_DAYS,
  MAIL_RULE_WAITING_WINDOW_DAYS,
  MAIL_SCREENING_WINDOW_DAYS,
  MAIL_SENDER_ADDRESS_PATTERN,
  type MailFiling,
  mailAccountCapabilities,
  mailGlanceReason,
  mailGlanceSchema,
  mailProfilePreferencesSchema,
  mailRuleActionIsDue,
  mailRuleActionsMatchRetentionPreferences,
  matchesMailRule,
  parseLocalDate,
  parseMailSearch,
  RECEIPT_SUBJECT_PATTERN,
  resolveStoredMailRule,
  SIGN_IN_CODE_MINUTES,
  SIGN_IN_CODE_SUBJECT_PATTERN,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { auditValues } from "../audit.js";
import {
  type ConnectedMailGateway,
  MailProviderRejectedError,
  mailProviderPartialEffectError,
} from "../connectors/service.js";
import { connectionHealthForAccount } from "../connectors/sync-health.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import { decodeCursor, encodeCursor } from "../pagination.js";
import {
  auditAttentionItemMetadata,
  auditMailRuleMetadata,
  mailRuleChangedFields,
  serializeAttentionItem,
  serializeMailbox,
  serializeMailThread,
} from "../serialization.js";
import type { Principal } from "../types.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";
import { indexedWord, timedOut } from "../workspace-search/service.js";
import { createMailBriefService } from "./brief-service.js";
import { managedWaitDetailsSql, managedWaitingSql, waitingThreadIdsSql } from "./follow-up.js";
import { createMailLearningService } from "./learning-service.js";
import { createManagedMailService, verifyManagedMailSend } from "./managed-service.js";
import { enqueueDurableMailRuleWork } from "./rule-work.js";

const todayMailGlanceSchema = mailGlanceSchema.pick({ needsReply: true }).extend({
  counts: mailGlanceSchema.shape.counts.pick({ needReply: true, handledToday: true }),
});

type MutationContext = { principal: Principal; requestId: string };
/** Who made a change; an agent's change is listed in the daily recap. */
type RecapActor = Pick<Principal, "actorId" | "actorType">;
type MailSourceExecutor = Pick<Database, "select">;
type MailRuleUpdateRequest = Omit<UpdateMailRuleInput, "enabled" | "policy"> & {
  enabled?: boolean | undefined;
  policy?: MailRule["policy"] | undefined;
};
const MAIL_DRAFT_SEND_CLAIM_TIMEOUT_MS = 2 * 60 * 1_000;
/**
 * How long a send claim that a person reconciled as not sent may still reach
 * the provider. It exceeds the bounded provider request timeouts (Google fetch
 * and iCloud SMTP phases), so a resend inside it could race the original call.
 */
const MAIL_DRAFT_SEND_IN_FLIGHT_WINDOW_MS = 10 * 60 * 1_000;

/** How long Mail search reads conversations newest first, then looks the word up in the index. */
const MAIL_SEARCH_NEWEST_MS = 500;
/** An Inbox is small enough to read to its end, sooner than the index checks a common word in all mail. */
const MAIL_SEARCH_INBOX_MS = 2_500;
const MAIL_SEARCH_LOOKUP_MS = 4_000;

/**
 * Search the authenticated owner's projection. A filename on one reply and a
 * sender on another cannot satisfy the same search. Reuse that predicate for
 * the preview so the newest matching message wins without multiplying rows.
 */
function mailSearchSql(userId: string, query: string, accountIds?: string[]) {
  const { text, from, filename, after, before, account, attachment, intent, reply } =
    parseMailSearch(query);
  // UUIDs always identify one account. A typed label or email is usable only
  // when it resolves to one enabled account in the selected set.
  const selected = accountIds?.length
    ? sql`and ${inArray(calendarAccounts.id, accountIds)}`
    : sql``;
  const identity = !account
    ? sql``
    : idSchema.safeParse(account).success
      ? sql`and a.id=${account}::uuid`
      : sql`and a.id=(
      select (array_agg(id))[1] from calendar_accounts
      where user_id=${userId} and mail_enabled ${selected}
        and (lower(email)=lower(${account}) or lower(label)=lower(${account}))
      having count(*)=1
    )`;
  const accountScope = sql`exists (
    select 1 from calendar_accounts a where a.id=mail_threads.account_id
      and a.user_id=${userId} and a.mail_enabled
      ${identity}
  )`;
  const contains = (field: SQL, value: string) => sql`strpos(lower(${field}),lower(${value}))>0`;
  const sender = (address: SQL, term: string) =>
    sql`(${contains(sql`${address}->>'address'`, term)} or ${contains(sql`${address}->>'name'`, term)})`;
  const filters = (address: SQL, received: SQL) => {
    const result: SQL[] = [];
    if (from) result.push(sender(address, from));
    if (after || before) {
      const localDate = sql`(${received} at time zone (select u.planning_timezone from users u where u.id=${userId}))::date`;
      if (after) result.push(sql`${localDate} >= ${after}::date`);
      if (before) result.push(sql`${localDate} < ${before}::date`);
    }
    return result;
  };
  const subject = contains(sql`mail_threads.subject`, text);
  const metadata = filters(sql`mail_threads.from_address`, sql`mail_threads.received_at`);
  const messages = filters(sql`m.from_address`, sql`m.received_at`);
  if (text) {
    metadata.push(
      sql`(${subject} or ${contains(sql`mail_threads.snippet`, text)} or ${sender(sql`mail_threads.from_address`, text)})`,
    );
    messages.push(
      sql`(${subject} or ${contains(sql`m.body_text`, text)} or ${sender(sql`m.from_address`, text)})`,
    );
  }
  const file = sql`select part->>'filename' from jsonb_array_elements(m.attachments) as part
    where part->>'projectionIssue' is null and coalesce(part->>'filename','')<>''
    ${filename ? sql`and ${contains(sql`part->>'filename'`, filename)}` : sql``} limit 1`;
  // A recorded intent belongs to one source message, never the whole conversation.
  if (intent)
    messages.push(sql`exists (
    select 1 from managed_mail_decisions d where d.user_id=${userId}
      and d.thread_id=m.thread_id and d.card->>'sourceMessageId'=m.id::text
      and d.card->>'category'=${intent}
  )`);
  if (filename || attachment) messages.push(sql`exists (${file})`);
  const source = sql`from mail_messages m where m.thread_id=mail_threads.id and ${and(...messages) ?? sql`true`}`;
  const match = sql<NonNullable<MailThread["match"]> | null>`(
    select jsonb_build_object('from',m.from_address,
      'receivedAt',to_char(m.received_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'filename',${filename || attachment ? sql`(${file})` : sql`null::text`})
    ${source} order by m.received_at desc,m.id desc limit 1
  )`;
  // Keep plain subject/snippet searches working on old thread-only projections.
  // A message-specific filter requires one actual matching message when any exist.
  const matching = sql`exists (select 1 ${source})`;
  const fallback =
    attachment || filename || intent
      ? undefined
      : and(
          ...metadata,
          from || after || before
            ? sql`not exists(select 1 from mail_messages m where m.thread_id=mail_threads.id)`
            : undefined,
        );
  const word = indexedWord.test(text) ? text : undefined;
  const quoted = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;
  // Every conversation the search can find, looked up in mail_messages_search_idx, plus some it
  // can't: `matching` still decides.
  const candidates = word
    ? sql`${mailThreads.id} in (
        select t.id from mail_threads t where t.user_id=${userId} and (
          ${contains(sql`t.subject`, word)} or ${contains(sql`t.snippet`, word)}
          or ${sender(sql`t.from_address`, word)})
        union all
        select m.thread_id from mail_messages m where m.body_text ilike ${quoted(word)}
          or m.from_address::text ilike ${quoted(JSON.stringify(word).slice(1, -1))}
      )`
    : undefined;
  return {
    accountScope,
    candidates,
    match,
    matching: messages.length ? or(matching, fallback) : undefined,
    reply,
  };
}

export function createMailService({
  db,
  gateway,
  now,
  reviewSigningKey,
}: {
  db: Database;
  gateway: ConnectedMailGateway;
  now: () => Date;
  reviewSigningKey: string;
}) {
  async function managedDraft(userId: string, id: string, executor: Pick<Database, "select"> = db) {
    const [record] = await executor
      .select({ id: managedMailDecisions.threadId })
      .from(managedMailDecisions)
      .where(and(eq(managedMailDecisions.userId, userId), eq(managedMailDecisions.draftId, id)));
    return !!record;
  }
  /** The same reviewed revision protects an edit, discard and Undo, including concurrent writes. */
  function editableDraft(userId: string, id: string, expectedUpdatedAt: string) {
    return and(
      eq(mailDrafts.id, id),
      eq(mailDrafts.userId, userId),
      eq(mailDrafts.sendStatus, "draft"),
      isNull(mailDrafts.sentAt),
      sql`date_trunc('milliseconds', ${mailDrafts.updatedAt}) = ${new Date(expectedUpdatedAt)}`,
      notExists(
        db
          .select({ id: managedMailDecisions.draftId })
          .from(managedMailDecisions)
          .where(
            and(eq(managedMailDecisions.userId, userId), eq(managedMailDecisions.draftId, id)),
          ),
      ),
    );
  }
  async function discardRevision(
    tx: Pick<Database, "select" | "delete">,
    userId: string,
    id: string,
    expectedUpdatedAt: string,
    undo = false,
  ) {
    const [deleted] = await tx
      .delete(mailDrafts)
      .where(editableDraft(userId, id, expectedUpdatedAt))
      .returning({ id: mailDrafts.id });
    if (deleted) return;
    const [draft] = await tx
      .select({ sendStatus: mailDrafts.sendStatus })
      .from(mailDrafts)
      .where(and(eq(mailDrafts.id, id), eq(mailDrafts.userId, userId)));
    if (draft?.sendStatus === "sent")
      throw new AppError("conflict", "This draft was already sent and can’t be discarded.");
    if (draft && draft.sendStatus !== "draft")
      throw new AppError(
        "conflict",
        "Delivery is unconfirmed. Check Sent mail before discarding this draft.",
      );
    if (draft)
      throw new AppError(
        "conflict",
        "This draft changed or can no longer be discarded. Review the latest draft first.",
      );
    if (!undo) throw new AppError("not_found", "The editable Mail draft was not found.");
  }

  function previewFingerprint(
    preview: Omit<MailRulePreview, "fingerprint">,
    reviewedAt = preview.previewedAt,
  ): string {
    return createHmac("sha256", reviewSigningKey)
      .update(
        JSON.stringify({
          candidates: preview.candidates.map((candidate) => ({
            accountId: candidate.accountId,
            actions: candidate.actions,
            from: candidate.from,
            id: candidate.id,
            receivedAt: candidate.receivedAt,
            subject: candidate.subject,
            updatedAt: candidate.updatedAt,
          })),
          reviewedAt,
          ruleId: preview.ruleId,
          ruleVersion: preview.ruleVersion,
          window: preview.window,
        }),
      )
      .digest("hex");
  }

  function fingerprintsMatch(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left, "hex");
    const rightBuffer = Buffer.from(right, "hex");
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
  }
  async function mailboxMap(userId: string): Promise<Map<string, string>> {
    const records = await db
      .select()
      .from(mailboxes)
      .where(and(eq(mailboxes.userId, userId), isNull(mailboxes.deletedAt)));
    return new Map(
      records.map((mailbox) => [`${mailbox.accountId}:${mailbox.remoteMailboxId}`, mailbox.id]),
    );
  }

  async function validateRuleReferences(
    executor: MailSourceExecutor,
    userId: string,
    input: Pick<CreateMailRuleInput, "actions" | "profileId" | "sourceIds">,
    lockReferences = false,
  ): Promise<void> {
    await validateMailSourceIds(userId, input.sourceIds, executor, lockReferences);
    if (input.profileId) {
      const profileQuery = executor
        .select({ id: domainProfiles.id })
        .from(domainProfiles)
        .where(
          and(
            eq(domainProfiles.id, input.profileId),
            eq(domainProfiles.userId, userId),
            eq(domainProfiles.domain, "mail"),
          ),
        )
        .limit(1);
      const [profile] = lockReferences ? await profileQuery.for("share") : await profileQuery;
      if (!profile) throw new AppError("not_found", "The mail profile was not found.");
    }
    const mailboxIds = input.actions.flatMap((action) =>
      action.type === "add_label" && action.mailboxId ? [action.mailboxId] : [],
    );
    if (mailboxIds.length === 0) return;
    const destinationQuery = executor
      .select({ accountId: mailboxes.accountId, id: mailboxes.id, role: mailboxes.role })
      .from(mailboxes)
      .where(
        and(
          eq(mailboxes.userId, userId),
          isNull(mailboxes.deletedAt),
          inArray(mailboxes.id, mailboxIds),
        ),
      )
      .orderBy(asc(mailboxes.id));
    const destinations = lockReferences
      ? await destinationQuery.for("share")
      : await destinationQuery;
    if (
      destinations.length !== new Set(mailboxIds).size ||
      destinations.some((destination) => destination.role !== "custom")
    ) {
      throw new AppError(
        "invalid_request",
        "add_label requires an available ordinary user label, not a system mailbox.",
      );
    }
    const destinationAccountIds = new Set(destinations.map((destination) => destination.accountId));
    if (
      input.sourceIds.length !== 1 ||
      destinationAccountIds.size !== 1 ||
      !input.sourceIds.every((sourceId) => destinationAccountIds.has(sourceId))
    ) {
      throw new AppError(
        "invalid_request",
        "A label rule must select exactly the source account that owns the label.",
      );
    }
  }

  async function validateMailSourceIds(
    userId: string,
    sourceIds: string[],
    executor: MailSourceExecutor = db,
    lockSources = false,
  ): Promise<void> {
    if (sourceIds.length === 0) return;
    const uniqueSourceIds = [...new Set(sourceIds)];
    const sourceQuery = executor
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(
        and(
          eq(calendarAccounts.userId, userId),
          eq(calendarAccounts.mailEnabled, true),
          inArray(calendarAccounts.id, uniqueSourceIds),
        ),
      )
      .orderBy(asc(calendarAccounts.id));
    const sources = lockSources ? await sourceQuery.for("share") : await sourceQuery;
    if (sources.length !== uniqueSourceIds.length) {
      throw new AppError("invalid_request", "A selected Mail account is unavailable.");
    }
  }

  async function buildRulePreview(
    userId: string,
    input: PreviewMailRuleInput,
    rule: { id: string; version: number } | null = null,
    executor: MailSourceExecutor = db,
    lockThreads = false,
  ): Promise<MailRulePreview> {
    await validateRuleReferences(executor, userId, { ...input, profileId: null }, lockThreads);
    const conditions = [
      eq(mailThreads.userId, userId),
      isNull(mailThreads.deletedAt),
      ...(input.sourceIds.length > 0 ? [inArray(mailThreads.accountId, input.sourceIds)] : []),
    ];
    const scannedQuery = executor
      .select()
      .from(mailThreads)
      .where(and(...conditions))
      .orderBy(desc(mailThreads.receivedAt), desc(mailThreads.id))
      .limit(201);
    const scannedWindow = lockThreads ? await scannedQuery.for("update") : await scannedQuery;
    const scanned = scannedWindow.slice(0, 200);
    const candidates = scanned
      .filter((thread) =>
        matchesMailRule(input.condition, {
          from: thread.from,
          snippet: thread.snippet,
          subject: thread.subject,
        }),
      )
      .map((thread) => ({
        actions: input.actions.map((action) => ({
          ...action,
          due: mailRuleActionIsDue(action, thread.receivedAt, now()),
        })),
        accountId: thread.accountId,
        from: thread.from,
        id: thread.id,
        receivedAt: thread.receivedAt.toISOString(),
        subject: thread.subject,
        updatedAt: thread.updatedAt.toISOString(),
      }));
    const preview = {
      candidates,
      matchedCount: candidates.length,
      previewedAt: now().toISOString(),
      ruleId: rule?.id ?? null,
      ruleVersion: rule?.version ?? null,
      scannedCount: scanned.length,
      window: {
        limit: 200 as const,
        newestReceivedAt: scanned[0]?.receivedAt.toISOString() ?? null,
        oldestReceivedAt: scanned.at(-1)?.receivedAt.toISOString() ?? null,
        truncated: scannedWindow.length > 200,
      },
    };

    return {
      ...preview,
      fingerprint: previewFingerprint(preview),
    };
  }

  async function findRule(userId: string, id: string) {
    return (
      await db
        .select()
        .from(mailRules)
        .where(and(eq(mailRules.id, id), eq(mailRules.userId, userId)))
        .limit(1)
    )[0];
  }

  function storedRulePreviewInput(rule: typeof mailRules.$inferSelect): PreviewMailRuleInput {
    const resolved = resolveStoredMailRule({
      action: rule.legacyAction,
      actions: rule.actions,
      condition: rule.condition,
      enabled: rule.enabled,
      policy: rule.policy,
      query: rule.legacyQuery,
    });
    return {
      actions: resolved.actions,
      condition: resolved.condition,
      confidenceThreshold: null,
      description: rule.description,
      sourceIds: rule.sourceAccountIds,
    };
  }

  async function applyThreadUpdate(
    userId: string,
    id: string,
    input: UpdateMailThreadInput,
    principal: { actorId: string; actorType: "agent" | "user" },
    requestId: string,
    knownMailboxIds?: Map<string, string>,
  ): Promise<MailThread> {
    const [before] = await db
      .select()
      .from(mailThreads)
      .where(
        and(eq(mailThreads.id, id), eq(mailThreads.userId, userId), isNull(mailThreads.deletedAt)),
      )
      .limit(1);
    if (!before) throw new AppError("not_found", "The mail conversation was not found.");
    if (
      input.expectedUpdatedAt !== undefined &&
      input.expectedUpdatedAt !== before.updatedAt.toISOString()
    ) {
      throw new AppError(
        "conflict",
        "The mail conversation changed since it was read. Read it again before retrying.",
        { currentUpdatedAt: before.updatedAt.toISOString() },
      );
    }
    const currentMailboxIds = knownMailboxIds ?? (await mailboxMap(userId));
    if (input.mailboxIds && new Set(input.mailboxIds).size !== input.mailboxIds.length) {
      throw new AppError("invalid_request", "Mail conversation mailbox IDs must be unique.");
    }
    const accountMailboxes = await db
      .select({
        id: mailboxes.id,
        remoteMailboxId: mailboxes.remoteMailboxId,
        role: mailboxes.role,
      })
      .from(mailboxes)
      .where(
        and(
          eq(mailboxes.userId, userId),
          eq(mailboxes.accountId, before.accountId),
          isNull(mailboxes.deletedAt),
        ),
      );
    const remoteMailboxIds = new Map(
      accountMailboxes.map((mailbox) => [mailbox.id, mailbox.remoteMailboxId]),
    );
    const requestedMailboxIds = input.mailboxIds?.map((mailboxId) =>
      remoteMailboxIds.get(mailboxId),
    );
    if (requestedMailboxIds?.some((mailboxId) => mailboxId === undefined)) {
      throw new AppError(
        "invalid_request",
        "One or more mailboxes do not belong to this Mail conversation's account.",
      );
    }
    const knownRemoteMailboxIds = new Set(
      accountMailboxes.map((mailbox) => mailbox.remoteMailboxId),
    );
    const desiredMailboxIds = requestedMailboxIds
      ? [
          ...(requestedMailboxIds as string[]),
          ...before.remoteMailboxIds.filter((mailboxId) => !knownRemoteMailboxIds.has(mailboxId)),
        ]
      : undefined;
    const addMailboxIds = input.starred ? ["STARRED"] : [];
    const removeMailboxIds = input.starred === false ? ["STARRED"] : [];
    if (input.unread !== undefined)
      (input.unread ? addMailboxIds : removeMailboxIds).push("UNREAD");
    if (desiredMailboxIds) {
      const requested = desiredMailboxIds;
      addMailboxIds.push(
        ...requested.filter((mailboxId) => !before.remoteMailboxIds.includes(mailboxId)),
      );
      removeMailboxIds.push(
        ...before.remoteMailboxIds.filter((mailboxId) => !requested.includes(mailboxId)),
      );
    }
    await gateway.update(userId, before.accountId, before.remoteThreadId, {
      addMailboxIds,
      removeMailboxIds,
    });
    try {
      const updatedAt = new Date(Math.max(now().getTime(), before.updatedAt.getTime() + 1));
      const after = await db.transaction(async (transaction) => {
        const [updated] = await transaction
          .update(mailThreads)
          .set({
            ...(desiredMailboxIds === undefined ? {} : { remoteMailboxIds: desiredMailboxIds }),
            ...(input.starred === undefined ? {} : { starred: input.starred }),
            ...(input.unread === undefined ? {} : { unread: input.unread }),
            updatedAt,
          })
          .where(
            and(
              eq(mailThreads.id, id),
              sql`date_trunc('milliseconds', ${mailThreads.updatedAt}) = ${before.updatedAt}`,
            ),
          )
          .returning();
        if (!updated) {
          throw new AppError(
            "conflict",
            "The mail conversation changed while the provider update was in progress.",
          );
        }
        // A read receipt advances the thread revision without changing the evidence.
        // Carry only cards still bound to the exact revision that this write replaced.
        if (input.unread !== undefined && input.starred === undefined && !input.mailboxIds) {
          await transaction
            .update(managedMailDecisions)
            .set({
              card: sql`jsonb_set(${managedMailDecisions.card}, '{sourceThreadRevision}', to_jsonb(${updatedAt.toISOString()}::text))`,
            })
            .where(
              and(
                eq(managedMailDecisions.threadId, id),
                eq(managedMailDecisions.userId, userId),
                sql`${managedMailDecisions.card}->>'sourceThreadRevision' = ${before.updatedAt.toISOString()}`,
              ),
            );
        }
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "mail.thread.updated",
            after: {
              mailboxIds: updated.remoteMailboxIds,
              starred: updated.starred,
              unread: updated.unread,
            },
            before: {
              mailboxIds: before.remoteMailboxIds,
              starred: before.starred,
              unread: before.unread,
            },
            entityId: updated.id,
            entityType: "mail_thread",
            principal: { ...principal, userId },
            requestId,
          }),
        );
        // An agent taking a conversation out of the inbox appears in the daily recap with Undo.
        const inboxIds = new Set(
          accountMailboxes.filter((m) => m.role === "inbox").map((m) => m.remoteMailboxId),
        );
        const inInbox = (ids: readonly string[]) =>
          ids.some((mailboxId) => inboxIds.has(mailboxId));
        if (
          principal.actorType === "agent" &&
          inInbox(before.remoteMailboxIds) &&
          !inInbox(updated.remoteMailboxIds)
        )
          await transaction.insert(mailHandledActions).values({
            actorId: principal.actorId,
            before: {
              mailboxIds: accountMailboxes
                .filter((m) => before.remoteMailboxIds.includes(m.remoteMailboxId))
                .map((m) => m.id),
            },
            handledAt: now(),
            kind: "archived",
            threadId: updated.id,
            userId,
          });
        return updated;
      });
      return serializeMailThread(after, currentMailboxIds);
    } catch (error) {
      throw mailProviderPartialEffectError({
        accountId: before.accountId,
        cause: error,
        credentialsPersisted: true,
        operation: "thread_update",
        remoteThreadId: before.remoteThreadId,
        threadId: before.id,
      });
    }
  }

  /** Snoozes belong to a conversation the person still has; anything else is not found. */
  async function ownedThread(userId: string, threadId: string) {
    const [thread] = await db
      .select({ id: mailThreads.id })
      .from(mailThreads)
      .where(
        and(
          eq(mailThreads.id, threadId),
          eq(mailThreads.userId, userId),
          isNull(mailThreads.deletedAt),
        ),
      )
      .limit(1);
    if (!thread) throw new AppError("not_found", "The mail conversation was not found.");
  }

  /** Sent by a machine, by its address or by Gmail's own category. */
  const ruleMachineSql = sql`(
      lower(split_part(${mailThreads.from}->>'address', '@', 1)) ~* ${AUTOMATED_LOCAL_PART_PATTERN}
      or ${mailThreads.remoteMailboxIds} ?| ${sql.raw(`array[${FILED_PROVIDER_CATEGORIES.map((c) => `'${c}'`).join(",")}]`)}
    )`;
  /**
   * Mail the plain rules file, whether or not the person kept it: receipts, newsletters and
   * sign-in codes past their hour. Account and security notices stay in the inbox.
   */
  function ruleFileableSql(at: Date) {
    const expired = new Date(at.getTime() - SIGN_IN_CODE_MINUTES * 60_000);
    return sql`(${ruleMachineSql} and case
      when ${mailThreads.subject} ~* ${SIGN_IN_CODE_SUBJECT_PATTERN}
        then ${mailThreads.receivedAt} <= ${expired}
      else not (${mailThreads.subject} ~* ${ACCOUNT_NOTICE_SUBJECT_PATTERN})
    end)`;
  }
  function ruleKeptSql(userId: string) {
    return sql`exists (
      select 1 from ${mailRuleOverrides}
      where ${mailRuleOverrides.threadId} = ${mailThreads.id}
        and ${mailRuleOverrides.userId} = ${userId}
    )`;
  }
  /** A filed receipt or newsletter the person has not kept in the inbox. */
  function ruleFiledSql(userId: string) {
    return sql`${ruleFileableSql(now())} and not ${ruleKeptSql(userId)}`;
  }
  /** What a filed conversation was filed as, in the order `mailFilingByRule` decides it. */
  const filingSql = sql<MailFiling>`case
    when ${mailThreads.subject} ~* ${SIGN_IN_CODE_SUBJECT_PATTERN} then 'code'
    when ${mailThreads.subject} ~* ${RECEIPT_SUBJECT_PATTERN} then 'receipt'
    when ${mailThreads.subject} ~* ${BUILD_NOTICE_SUBJECT_PATTERN} then 'build'
    else 'newsletter'
  end`;
  /** The last week's filed mail by kind, with the newest senders of each. */
  async function filedGroups(userId: string, at: Date, accountIds?: string[]) {
    const conditions = await threadConditions(userId, {
      rules: "filed",
      ...(accountIds ? { accountIds } : {}),
    } as MailListQuery);
    const rows = await db
      .select({ filing: filingSql, from: mailThreads.from })
      .from(mailThreads)
      .where(
        and(
          ...conditions,
          gte(mailThreads.receivedAt, new Date(at.getTime() - MAIL_FILED_GROUP_DAYS * 86_400_000)),
        ),
      )
      .orderBy(desc(mailThreads.receivedAt), desc(mailThreads.id));
    const groups = new Map<MailFiling, { count: number; senders: string[] }>();
    for (const { filing, from } of rows) {
      const group = groups.get(filing) ?? { count: 0, senders: [] };
      const sender = from.name?.trim() || from.address;
      group.count += 1;
      if (group.senders.length < 3 && !group.senders.includes(sender)) group.senders.push(sender);
      groups.set(filing, group);
    }
    return [...groups]
      .map(([filing, group]) => ({ filing, ...group }))
      .sort((a, b) => b.count - a.count || a.filing.localeCompare(b.filing));
  }
  /** Midnight today in the person's planning time zone, not the server's. */
  async function localMidnight(userId: string, at: Date) {
    const { rows } = await db.execute<{ since: Date | string }>(sql`
      select date_trunc('day', ${at}::timestamptz at time zone u.planning_timezone)
        at time zone u.planning_timezone as since
      from users u where u.id = ${userId}`);
    const [row] = rows;
    return row ? new Date(row.since) : new Date(at.getTime() - 86_400_000);
  }
  /** The person wrote last, between `from` and `to` ago, in this thread's own account. */
  function ruleAwaitingSql(from: Date, to: Date) {
    // An unsent draft answers nobody and nobody owes it a reply.
    return sql`exists (
      select 1 from (
        select m.from_address->>'address' as address, m.received_at
        from mail_messages m where m.thread_id = ${mailThreads.id}
          and not exists (
            select 1 from jsonb_array_elements_text(m.provider_mailbox_ids) box(id)
            where box.id = 'DRAFT' or exists (
              select 1 from mailboxes folder where folder.account_id = ${mailThreads.accountId}
                and folder.remote_mailbox_id = box.id and folder.role = 'drafts'
            )
          )
        order by m.received_at desc, m.id desc limit 1
      ) latest
      join calendar_accounts account on account.id = ${mailThreads.accountId}
      where lower(latest.address) = lower(account.email)
        and latest.received_at > ${from} and latest.received_at <= ${to}
    )`;
  }
  /**
   * The thread is still live Mail: its account reads Mail and it is in neither Trash nor Spam.
   * Gmail marks those with labels; other providers with a trash or spam mailbox.
   */
  function ruleLiveSql() {
    return sql`(
      exists (
        select 1 from calendar_accounts live
        where live.id = ${mailThreads.accountId} and live.mail_enabled
      )
      and not (${mailThreads.remoteMailboxIds} ?| array['SPAM','TRASH'])
      and not exists (
        select 1 from mailboxes discarded
        where discarded.account_id = ${mailThreads.accountId}
          and discarded.role in ('trash','spam')
          and discarded.deleted_at is null
          and ${mailThreads.remoteMailboxIds} @> jsonb_build_array(discarded.remote_mailbox_id)
      )
    )`;
  }
  /** The person is done with this conversation and nothing has arrived since. */
  function clearedSql(userId: string) {
    return sql`exists (
      select 1 from ${mailThreadClears}
      where ${mailThreadClears.threadId} = ${mailThreads.id}
        and ${mailThreadClears.userId} = ${userId}
        and ${mailThreadClears.clearedThrough} >= ${mailThreads.receivedAt}
    )`;
  }
  /** One mass email: a single message that offers a way to unsubscribe. Nobody awaits a reply. */
  const bulkSql = sql`(${mailThreads.messageCount} = 1 and ${mailThreads.bodyText} ~* ${BULK_BODY_PATTERN})`;

  /**
   * Undoes an agent's archive by adding back only the inbox mailboxes it took the thread out of.
   * Labels or folders the person changed since stay as they are, and a conversation moved to
   * Trash or Spam since is not pulled back out.
   */
  async function restoreArchivedInbox(
    userId: string,
    threadId: string,
    archivedFrom: readonly string[],
    context: MutationContext,
  ) {
    const [thread] = await db
      .select({
        accountId: mailThreads.accountId,
        remoteMailboxIds: mailThreads.remoteMailboxIds,
        updatedAt: mailThreads.updatedAt,
      })
      .from(mailThreads)
      .where(
        and(
          eq(mailThreads.id, threadId),
          eq(mailThreads.userId, userId),
          isNull(mailThreads.deletedAt),
        ),
      )
      .limit(1);
    if (!thread) throw new AppError("not_found", "The mail conversation was not found.");
    const accountMailboxes = await db
      .select({
        id: mailboxes.id,
        remoteMailboxId: mailboxes.remoteMailboxId,
        role: mailboxes.role,
      })
      .from(mailboxes)
      .where(
        and(
          eq(mailboxes.userId, userId),
          eq(mailboxes.accountId, thread.accountId),
          isNull(mailboxes.deletedAt),
        ),
      );
    const current = accountMailboxes.filter((mailbox) =>
      thread.remoteMailboxIds.includes(mailbox.remoteMailboxId),
    );
    if (
      thread.remoteMailboxIds.some((id) => id === "TRASH" || id === "SPAM") ||
      current.some((mailbox) => mailbox.role === "trash" || mailbox.role === "spam")
    )
      throw new AppError(
        "conflict",
        "This conversation was moved to Trash or Spam since, so it stays there.",
      );
    const inboxes = accountMailboxes.filter(
      (mailbox) => mailbox.role === "inbox" && archivedFrom.includes(mailbox.id),
    );
    if (inboxes.every((inbox) => current.includes(inbox))) return;
    await applyThreadUpdate(
      userId,
      threadId,
      {
        expectedUpdatedAt: thread.updatedAt.toISOString(),
        mailboxIds: [...new Set([...current, ...inboxes].map((mailbox) => mailbox.id))],
      },
      context.principal,
      context.requestId,
    );
  }

  /** The thread's sender, as screening stores it: trimmed and lowercased. */
  const screenedSenderSql = sql`lower(trim(${mailThreads.from}->>'address'))`;
  /** The thread is not from a sender the person screened out. */
  function notBlockedSql(userId: string) {
    return sql`not exists (
      select 1 from ${mailSenderScreens}
      where ${mailSenderScreens.userId} = ${userId}
        and ${mailSenderScreens.address} = ${screenedSenderSql}
        and ${mailSenderScreens.decision} = 'blocked'
    )`;
  }

  function activeSnoozeSql(at: Date) {
    return sql`exists (
        select 1 from ${mailSnoozes}
        where ${mailSnoozes.threadId} = ${mailThreads.id}
          and ${mailSnoozes.until} > ${at}
      )`;
  }

  async function threadConditions(userId: string, input: MailListQuery) {
    // The filed view is always a view of the inbox.
    const query: MailListQuery =
      input.rules === "filed" ? { ...input, mailboxRole: "inbox" } : input;
    const conditions = [eq(mailThreads.userId, userId), isNull(mailThreads.deletedAt)];
    const activeSnooze = activeSnoozeSql(now());
    conditions.push(query.snoozed ? activeSnooze : sql`not ${activeSnooze}`);
    if (query.accountIds?.length) conditions.push(inArray(mailThreads.accountId, query.accountIds));
    if (query.starred !== undefined) conditions.push(eq(mailThreads.starred, query.starred));
    if (query.unread !== undefined) conditions.push(eq(mailThreads.unread, query.unread));
    if (query.mailboxId) {
      const [mailbox] = await db
        .select()
        .from(mailboxes)
        .where(
          and(
            eq(mailboxes.id, query.mailboxId),
            eq(mailboxes.userId, userId),
            isNull(mailboxes.deletedAt),
          ),
        )
        .limit(1);
      if (!mailbox) throw new AppError("not_found", "The mailbox was not found.");
      conditions.push(eq(mailThreads.accountId, mailbox.accountId));
      conditions.push(
        sql`${mailThreads.remoteMailboxIds} @> ${JSON.stringify([mailbox.remoteMailboxId])}::jsonb`,
      );
    }
    if (query.listId) {
      conditions.push(sql`exists (
        select 1 from managed_mail_lists l join managed_mail_links links on links.list_id=l.id
        join mail_messages m on m.id=links.message_id
        join calendar_accounts a on a.id=${mailThreads.accountId} and a.user_id=l.user_id and a.mail_enabled
        where l.id=${query.listId} and l.user_id=${userId} and l.enabled and m.thread_id=${mailThreads.id}
          and (l.expires_at is null or l.expires_at > ${now()})
      )`);
    }
    if (query.mailboxRole === "inbox" && !query.query && !query.listId) {
      // Keep in Inbox wins over local sorting without deleting manual list memberships.
      conditions.push(sql`(${ruleKeptSql(userId)} or (not ${managedWaitingSql(userId, now())} and not exists (
        select 1 from managed_mail_lists l join managed_mail_links links on links.list_id=l.id
        join mail_messages m on m.id=links.message_id
        join managed_mail_decisions d on d.thread_id=m.thread_id and d.user_id=l.user_id
        where l.user_id=${userId} and l.enabled and m.thread_id=${mailThreads.id}
          and d.card->>'category'=l.quiet_category and d.card->>'consequential'='false'
          and d.card->>'sourceMessageId'=m.id::text
          and (l.expires_at is null or l.expires_at > ${now()})
          and not exists (
            select 1 from mail_messages newer
            where newer.thread_id=m.thread_id and (newer.received_at,newer.id)>(m.received_at,m.id)
          )
      )))`);
    }
    // Plain rules: receipts and newsletters leave the sorted inbox. Nothing changes at the
    // provider, and a conversation the person kept in the inbox is never filed again.
    const filed = sql`(${ruleFiledSql(userId)})`;
    if (query.rules === "filed") conditions.push(filed);
    if (query.rules === "filed" && query.filing)
      // One kind opens from its count in the last week, so it holds that week too.
      conditions.push(
        sql`${filingSql} = ${query.filing}`,
        gte(mailThreads.receivedAt, new Date(now().getTime() - MAIL_FILED_GROUP_DAYS * 86_400_000)),
      );
    // A sender the person screened out stays out of both rule views; their mail is not deleted.
    if (query.rules && !query.query) conditions.push(notBlockedSql(userId));
    if (query.rules === "sorted" && !query.query && !query.listId)
      conditions.push(sql`not ${filed}`);
    const inFolder = (role: Mailbox["role"]) => sql`exists (
          select 1 from ${mailboxes}
          inner join ${calendarAccounts}
            on ${calendarAccounts.id} = ${mailboxes.accountId}
           and ${calendarAccounts.mailEnabled} = true
          where ${mailboxes.userId} = ${userId}
            and ${mailboxes.accountId} = ${mailThreads.accountId}
            and ${mailboxes.role} = ${role}
            and ${mailboxes.deletedAt} is null
            and ${mailThreads.remoteMailboxIds} @> jsonb_build_array(${mailboxes.remoteMailboxId})
        )`;
    if (
      !query.mailboxRole &&
      !query.mailboxId &&
      !query.listId &&
      (query.unread || query.starred || query.snoozed)
    )
      // Unread, Starred and Snoozed span every folder but Spam and Trash, as at the provider. A
      // conversation with one trashed message can still be in the inbox.
      conditions.push(sql`(${ruleLiveSql()} or ${inFolder("inbox")})`);
    if (query.mailboxRole) {
      const folderMatch = inFolder(query.mailboxRole);
      // Gmail archive removes INBOX, while IMAP has a physical archive mailbox.
      conditions.push(
        query.mailboxRole === "archive"
          ? sql`(
        (${mailThreads.provider} = 'google' and not (${mailThreads.remoteMailboxIds} ?| array['INBOX','SPAM','TRASH','DRAFT','SENT','SCHEDULED']))
        or (${mailThreads.provider} <> 'google' and ${folderMatch})
      )`
          : folderMatch,
      );
    }
    return conditions;
  }

  /**
   * Gmail lists its labels without counts, so a Gmail mailbox counts the stored conversations its
   * list shows. Other providers report counts with each folder.
   */
  async function countedMailboxes(userId: string, rows: (typeof mailboxes.$inferSelect)[]) {
    if (!rows.some((row) => row.provider === "google")) return rows.map(serializeMailbox);
    const counts = await db.execute<{
      accountId: string;
      remoteMailboxId: string;
      total: number;
      unread: number;
    }>(sql`
      select ${mailThreads.accountId} as "accountId", box.id as "remoteMailboxId",
        count(*)::int as total, count(*) filter (where ${mailThreads.unread})::int as unread
      from ${mailThreads}
      cross join lateral jsonb_array_elements_text(${mailThreads.remoteMailboxIds}) box(id)
      where ${mailThreads.userId} = ${userId} and ${mailThreads.provider} = 'google'
        and ${mailThreads.deletedAt} is null and not ${activeSnoozeSql(now())}
      group by 1, 2`);
    const byMailbox = new Map(
      counts.rows.map((row) => [`${row.accountId}:${row.remoteMailboxId}`, row]),
    );
    return rows.map((row) => {
      if (row.provider !== "google") return serializeMailbox(row);
      const count = byMailbox.get(`${row.accountId}:${row.remoteMailboxId}`);
      return serializeMailbox({
        ...row,
        totalCount: count?.total ?? 0,
        unreadCount: count?.unread ?? 0,
      });
    });
  }

  async function countThreads(conditions: SQL[]) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(mailThreads)
      .where(and(...conditions));
    return row?.count ?? 0;
  }

  const learning = createMailLearningService(db, now);
  /**
   * The plain-rule views behind the status line and the glance. `needReply` adds learned habits:
   * a sender who usually needs the person counts even when read, and one who usually doesn't (or a
   * domain the person accepted) never counts. Screened-out senders stay out of every view.
   */
  async function ruleViews(userId: string, at: Date, accountIds?: string[], includeHeld = false) {
    const inbox = [
      ...(await threadConditions(userId, { accountIds, mailboxRole: "inbox" } as MailListQuery)),
      notBlockedSql(userId),
    ];
    const filed = ruleFiledSql(userId);
    const ownLast = ruleAwaitingSql(new Date(0), new Date(at.getTime() + 1));
    const learned = await learning.applied(userId);
    // Coalesced so a thread with no sender address is compared, not dropped by `not in`.
    const sender = sql`lower(trim(coalesce(${mailThreads.from}->>'address', '')))`;
    const list = (values: string[]) =>
      sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      );
    const openInbox = [
      ...inbox,
      // Nobody reads a reply to a machine, kept in the inbox or not. Gmail's category alone can
      // be wrong about a person, so keeping that conversation counts it again.
      sql`not (split_part(${sender}, '@', 1) ~* ${AUTOMATED_LOCAL_PART_PATTERN})`,
      sql`not (${ruleMachineSql} and not ${ruleKeptSql(userId)})`,
      sql`not ${ownLast}`,
      sql`not ${clearedSql(userId)}`,
      learned.needsYou.length
        ? sql`(${mailThreads.unread} or ${mailThreads.starred} or ${mailThreads.messageCount} > 1 or ${sender} in (${list(learned.needsYou)}))`
        : sql`(${mailThreads.unread} or ${mailThreads.starred} or ${mailThreads.messageCount} > 1)`,
      ...(learned.notNeeded.length ? [sql`${sender} not in (${list(learned.notNeeded)})`] : []),
      ...(learned.domains.length
        ? [sql`split_part(${sender}, '@', 2) not in (${list(learned.domains)})`]
        : []),
    ];
    const needReply = [
      eq(mailThreads.userId, userId),
      or(
        eq(mailThreads.starred, true),
        gte(
          mailThreads.receivedAt,
          new Date(at.getTime() - MAIL_RULE_REPLY_WINDOW_DAYS * 86_400_000),
        ),
      ) as SQL,
      // PostgreSQL prices a pattern like a comparison and would read every whole body first. CASE
      // fixes the order, so only a conversation that passes everything else has its body read.
      sql`case when ${and(...openInbox)} then not ${bulkSql} else false end`,
    ];
    const waitingFrom = new Date(at.getTime() - MAIL_RULE_WAITING_WINDOW_DAYS * 86_400_000);
    const waitingTo = new Date(at.getTime() + 1);
    const waiting = [
      eq(mailThreads.userId, userId),
      isNull(mailThreads.deletedAt),
      ...(accountIds?.length ? [inArray(mailThreads.accountId, accountIds)] : []),
      // Starts from the few conversations that can be waiting instead of testing all of them.
      sql`${mailThreads.id} in (${waitingThreadIdsSql(userId, at, waitingFrom, waitingTo)})`,
      ruleLiveSql(),
      notBlockedSql(userId),
      sql`not ${clearedSql(userId)}`,
      ...(includeHeld ? [] : [sql`not ${activeSnoozeSql(at)}`]),
      managedWaitingSql(userId, at, ruleAwaitingSql(waitingFrom, waitingTo)),
    ];
    return { filed, inbox, needReply, waiting };
  }

  /** Filed by rule plus archived, snoozed or drafted by an agent since local midnight, not undone. */
  async function handledSince(
    userId: string,
    at: Date,
    rules: { filed: SQL; inbox: SQL[] },
    accountIds?: string[],
  ) {
    const since = await localMidnight(userId, at);
    const [filedToday, [agent]] = await Promise.all([
      countThreads([...rules.inbox, rules.filed, gte(mailThreads.receivedAt, since)]),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(mailHandledActions)
        .where(
          and(
            eq(mailHandledActions.userId, userId),
            gte(mailHandledActions.handledAt, since),
            isNull(mailHandledActions.undoneAt),
            ...(accountIds?.length
              ? [
                  sql`exists (
                    select 1 from ${mailThreads}
                    where ${mailThreads.id} = ${mailHandledActions.threadId}
                      and ${inArray(mailThreads.accountId, accountIds)}
                  )`,
                ]
              : []),
          ),
        ),
    ]);
    return { filedToday, handledToday: filedToday + (agent?.count ?? 0) };
  }

  /**
   * New senders waiting for the yes/no card: inbox mail from a person (not a machine address)
   * whose first message arrived within the screening window, whom the person has never
   * written to and has not answered yet. Newest first. `accountIds` narrows the inbox searched.
   */
  async function screeningCandidates(
    userId: string,
    accountIds?: string[],
  ): Promise<MailSenderScreenCandidate[]> {
    const since = new Date(now().getTime() - MAIL_SCREENING_WINDOW_DAYS * 86_400_000);
    const inbox = await threadConditions(userId, {
      accountIds,
      mailboxRole: "inbox",
    } as MailListQuery);
    const sender = screenedSenderSql;
    // One row per sender, their newest qualifying thread, with no cap: every sender the card
    // waits on is counted and listed, however many threads a busier sender has.
    const rows = await db
      .selectDistinctOn([sender], {
        from: mailThreads.from,
        id: mailThreads.id,
        receivedAt: mailThreads.receivedAt,
        snippet: mailThreads.snippet,
        subject: mailThreads.subject,
      })
      .from(mailThreads)
      .where(
        and(
          ...inbox,
          gte(mailThreads.receivedAt, since),
          // The same address test the answer is validated with, so every card can be answered.
          sql`char_length(${sender}) <= 320`,
          sql`${sender} ~ ${MAIL_SENDER_ADDRESS_PATTERN}`,
          sql`not (split_part(${sender}, '@', 1) ~* ${AUTOMATED_LOCAL_PART_PATTERN})`,
          sql`not exists (
            select 1 from ${calendarAccounts} own
            where own.user_id = ${userId} and lower(trim(own.email)) = ${sender}
          )`,
          sql`not exists (
            select 1 from ${mailSenderScreens}
            where ${mailSenderScreens.userId} = ${userId}
              and ${mailSenderScreens.address} = ${sender}
          )`,
          // These two lists are read once for all candidates, not once for each.
          sql`${sender} not in (
            select lower(trim(earlier.from_address->>'address'))
            from mail_threads earlier
            where earlier.user_id = ${userId}
              and earlier.received_at < ${since}
              and earlier.from_address->>'address' is not null
          )`,
          // Anyone the person has written to, from any connected account, is never screened.
          sql`${sender} not in (
            select lower(trim(recipient->>'address'))
            from mail_messages sent
            join mail_threads sent_thread on sent_thread.id = sent.thread_id
            join calendar_accounts own on own.id = sent_thread.account_id
            cross join lateral jsonb_array_elements(sent.to_addresses || sent.cc_addresses) recipient
            where sent_thread.user_id = ${userId}
              and lower(trim(sent.from_address->>'address')) = lower(trim(own.email))
              and recipient->>'address' is not null
          )`,
        ),
      )
      .orderBy(sender, desc(mailThreads.receivedAt), desc(mailThreads.id));
    rows.sort(
      (left, right) =>
        right.receivedAt.getTime() - left.receivedAt.getTime() || right.id.localeCompare(left.id),
    );
    return rows.map((row) => ({
      address: row.from.address.trim().toLowerCase(),
      name: row.from.name?.trim() || null,
      receivedAt: row.receivedAt.toISOString(),
      snippet: row.snippet,
      subject: row.subject,
      threadId: row.id,
    }));
  }

  /**
   * One Activity event for new-sender answers. Sender answers have no row ID of their own, so
   * the event belongs to the owner's screening list: entity type `mail_sender_screening`, ID
   * the owner's. `before` holds each address's earlier answer, or null when it had none.
   */
  function screeningAudit(
    context: MutationContext,
    items: Array<{ address: string; decision: MailSenderDecision | null }>,
    previous: (address: string) => MailSenderDecision | null,
  ) {
    return auditValues({
      action: items.length === 1 ? "mail.sender_screened" : "mail.senders_screened",
      after: { items: items.map((item) => ({ address: item.address, decision: item.decision })) },
      before: {
        items: items.map((item) => ({ address: item.address, decision: previous(item.address) })),
      },
      entityId: context.principal.userId,
      entityType: "mail_sender_screening",
      principal: context.principal,
      requestId: context.requestId,
    });
  }

  async function senderScreening(
    userId: string,
    accountIds?: string[],
  ): Promise<MailSenderScreening> {
    const candidates = await screeningCandidates(userId, accountIds);
    return { next: candidates[0] ?? null, pending: candidates.length };
  }

  /** The latest finished sync of any connected inbox in scope, or null before the first one. */
  async function lastCheckedAt(userId: string, accountIds?: string[]) {
    const [checked] = await db
      .select({ at: sql<Date | string | null>`max(${mailboxes.lastSyncedAt})` })
      .from(mailboxes)
      .innerJoin(
        calendarAccounts,
        and(eq(calendarAccounts.id, mailboxes.accountId), eq(calendarAccounts.mailEnabled, true)),
      )
      .where(
        and(
          eq(mailboxes.userId, userId),
          isNull(mailboxes.deletedAt),
          ...(accountIds?.length ? [inArray(mailboxes.accountId, accountIds)] : []),
        ),
      );
    return checked?.at ? new Date(checked.at).toISOString() : null;
  }

  /** Mail and Today use the same rules, counts and reply rows. Today orders by deadline before the cap. */
  async function replyGlance(
    userId: string,
    at: Date,
    rules: Awaited<ReturnType<typeof ruleViews>>,
    order: "waiting" | "deadline",
    accountIds?: string[],
  ) {
    const deadline = sql<Date | string | null>`(
      select (c.card->>'deadlineAt')::timestamptz from managed_mail_decisions c
      where c.thread_id = mail_threads.id
        and c.user_id = ${userId}
        and c.card->>'state' = 'open'
    )`;
    const [needReply, needRows, handled] = await Promise.all([
      countThreads(rules.needReply),
      db
        .select({
          accountId: mailThreads.accountId,
          deadlineAt: deadline,
          // Raw names: Drizzle renders bare column names inside a select list, and a bare
          // "id" here would resolve to the subquery's own table rather than the thread.
          draftReady: sql<boolean>`exists (
            select 1 from mail_drafts d
            where d.thread_id = mail_threads.id
              and d.user_id = ${userId}
              and d.sent_at is null
              and d.send_status = 'draft'
          )`,
          from: mailThreads.from,
          id: mailThreads.id,
          replyTo: sql<MailAddress | null>`(
            select m.reply_to_addresses->0 from mail_messages m
            where m.thread_id = mail_threads.id
            order by m.received_at desc, m.id desc limit 1
          )`,
          // The agent's reason for a decision, else its summary of the newest message.
          reason: sql<string | null>`coalesce((
            select c.card->>'title' from managed_mail_decisions c
            where c.thread_id = mail_threads.id
              and c.user_id = ${userId}
              and c.card->>'state' = 'open'
          ), (
            select s.summary from mail_thread_summaries s
            where s.thread_id = mail_threads.id
              and s.user_id = ${userId}
              and s.message_id = (
                select m.id from mail_messages m
                where m.thread_id = mail_threads.id
                order by m.received_at desc, m.id desc limit 1
              )
          ))`,
          receivedAt: mailThreads.receivedAt,
          subject: mailThreads.subject,
        })
        .from(mailThreads)
        .where(and(...rules.needReply))
        .orderBy(
          ...(order === "deadline"
            ? [sql`case when ${deadline} > ${at.toISOString()} then ${deadline} end asc nulls last`]
            : []),
          asc(mailThreads.receivedAt),
          asc(mailThreads.id),
        )
        .limit(MAIL_GLANCE_ROW_LIMIT),
      handledSince(userId, at, rules, accountIds),
    ]);
    return {
      counts: { needReply, handledToday: handled.handledToday },
      needsReply: needRows.map((row) => ({
        accountId: row.accountId,
        deadlineAt: row.deadlineAt ? new Date(row.deadlineAt).toISOString() : null,
        draftReady: Boolean(row.draftReady),
        from: { address: row.from.address, name: row.from.name?.trim() || null },
        reason: mailGlanceReason(row.reason),
        replyTo: row.replyTo?.address
          ? { address: row.replyTo.address, name: row.replyTo.name?.trim() || null }
          : null,
        subject: row.subject,
        threadId: row.id,
        waitingSince: row.receivedAt.toISOString(),
      })),
    };
  }

  /** The same per-account grant and sync status back setup and Today's coverage. */
  async function mailStatus(
    userId: string,
    account: Parameters<typeof connectionHealthForAccount>[0] &
      Pick<typeof calendarAccounts.$inferSelect, "id" | "lastSyncedAt">,
  ) {
    const unavailable: MailProviderAccess = {
      read: "unavailable",
      manage: "unavailable",
      attachments: "unavailable",
      send: "unavailable",
    };
    const health = connectionHealthForAccount(account, "mail");
    let access: MailProviderAccess;
    if (health.state === "reconnect") {
      access = {
        read: "reconnect",
        manage: "reconnect",
        attachments: "reconnect",
        send: "reconnect",
      };
    } else {
      try {
        access = gateway.providerAccess
          ? await gateway.providerAccess(userId, account.id)
          : {
              ...unavailable,
              send: (await gateway.sendCapability?.(userId, account.id)) ?? "unavailable",
            };
      } catch {
        access = unavailable;
      }
    }
    const lastSyncedAt = account.syncCapabilities?.mail
      ? account.syncCapabilities.mail.lastSyncedAt
      : (account.lastSyncedAt?.toISOString() ?? null);
    return { health, access, lastSyncedAt };
  }

  return {
    managed: createManagedMailService(db, now),
    brief: createMailBriefService({ db, gateway, now }),
    learning,
    /** The counts behind the inbox's status line; every count is a plain rule, not a model. */
    async ruleSummary(userId: string): Promise<MailRuleSummary> {
      const at = now();
      const rules = await ruleViews(userId, at);
      const [needReply, waiting, handled, checkedAt] = await Promise.all([
        countThreads(rules.needReply),
        countThreads(rules.waiting),
        handledSince(userId, at, rules),
        lastCheckedAt(userId),
      ]);
      return {
        checkedAt,
        filedToday: handled.filedToday,
        handledToday: handled.handledToday,
        needReply,
        waiting,
      };
    },
    /** Today needs the reply queue and handled count, without the widget's other queues. */
    async todayGlance(userId: string) {
      const at = now();
      const rules = await ruleViews(userId, at);
      return todayMailGlanceSchema.parse(await replyGlance(userId, at, rules, "deadline"));
    },
    /**
     * The Mail glance for widgets and voice: who needs a reply and who the person is waiting on,
     * by name and longest first, the next new sender and what was handled today. It reuses the
     * status line's plain rules and learned habits, so its counts match the inbox exactly.
     */
    async glance(
      userId: string,
      query: MailGlanceQuery = {},
      /** Today ranks by deadline, so a dated reply must survive the row limit. */
      order: "waiting" | "deadline" = "waiting",
    ): Promise<MailGlance> {
      const at = now();
      const covered = await db
        .select({
          email: calendarAccounts.email,
          id: calendarAccounts.id,
          label: calendarAccounts.label,
        })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.userId, userId),
            eq(calendarAccounts.mailEnabled, true),
            ...(query.accountIds ? [inArray(calendarAccounts.id, query.accountIds)] : []),
          ),
        )
        .orderBy(asc(calendarAccounts.id));
      if (query.accountIds && !covered.length)
        throw new AppError("not_found", "No connected Mail account matches that filter.");
      const rules = await ruleViews(userId, at, query.accountIds);
      // Only an untracked wait derives its participant from the latest outgoing message.
      const participant = sql`case when managed_wait.id is not null then managed_wait.person else (
        select case when jsonb_array_length(m.to_addresses)=1 then m.to_addresses->0 end from mail_messages m
        where m.thread_id = mail_threads.id
        order by m.received_at desc, m.id desc limit 1
      ) end`;
      const waitingSince = sql`coalesce(managed_wait.since,(
        select m.received_at from mail_messages m
        where m.thread_id = mail_threads.id
        order by m.received_at desc, m.id desc limit 1
      ))`;
      const [replies, waiting, waitRows, screening, checkedAt, filed] = await Promise.all([
        replyGlance(userId, at, rules, order, query.accountIds),
        countThreads(rules.waiting),
        db
          .select({
            accountId: mailThreads.accountId,
            id: mailThreads.id,
            person: sql<MailAddress | null>`${participant}`,
            receivedAt: mailThreads.receivedAt,
            since: sql<Date | string>`${waitingSince}`,
            subject: mailThreads.subject,
          })
          .from(mailThreads)
          .leftJoinLateral(managedWaitDetailsSql(userId, at), sql`true`)
          .where(and(...rules.waiting))
          .orderBy(sql`${waitingSince} asc`, asc(mailThreads.id))
          .limit(MAIL_GLANCE_ROW_LIMIT),
        // Screening is one queue across accounts; a filtered glance keeps only matching cards.
        senderScreening(userId, query.accountIds),
        lastCheckedAt(userId, query.accountIds),
        filedGroups(userId, at, query.accountIds),
      ]);
      return mailGlanceSchema.parse({
        accounts: covered,
        checkedAt,
        counts: {
          ...replies.counts,
          newSenders: screening.pending,
          waiting,
        },
        filed,
        generatedAt: at.toISOString(),
        needsReply: replies.needsReply,
        nextNewSender: screening.next
          ? {
              address: screening.next.address,
              name: screening.next.name,
              receivedAt: screening.next.receivedAt,
              subject: screening.next.subject,
              threadId: screening.next.threadId,
            }
          : null,
        version: MAIL_GLANCE_VERSION,
        waitingOn: waitRows.map((row) => ({
          accountId: row.accountId,
          person: {
            address: row.person?.address ?? "",
            name: row.person?.name?.trim() || null,
          },
          receivedAt: row.receivedAt.toISOString(),
          since: new Date(row.since).toISOString(),
          subject: row.subject,
          threadId: row.id,
        })),
      });
    },
    /**
     * Everything handled without the person since local midnight: receipts and newsletters the
     * rules filed, and what an agent archived, snoozed or drafted. Each item carries its Undo key.
     */
    async recap(userId: string): Promise<MailRecap> {
      const since = await localMidnight(userId, now());
      const inbox = await threadConditions(userId, { mailboxRole: "inbox" } as MailListQuery);
      const filed = await db
        .select({
          from: mailThreads.from,
          id: mailThreads.id,
          kept: ruleKeptSql(userId).mapWith(Boolean),
          receivedAt: mailThreads.receivedAt,
          subject: mailThreads.subject,
        })
        .from(mailThreads)
        .where(
          and(
            ...inbox,
            notBlockedSql(userId),
            ruleFileableSql(now()),
            gte(mailThreads.receivedAt, since),
          ),
        )
        .orderBy(desc(mailThreads.receivedAt), desc(mailThreads.id))
        .limit(MAIL_RECAP_ITEM_LIMIT);
      const actions = await db
        .select({
          action: mailHandledActions,
          draftSubject: mailDrafts.subject,
          from: mailThreads.from,
          subject: mailThreads.subject,
        })
        .from(mailHandledActions)
        .leftJoin(mailThreads, eq(mailThreads.id, mailHandledActions.threadId))
        .leftJoin(mailDrafts, eq(mailDrafts.id, mailHandledActions.draftId))
        .where(and(eq(mailHandledActions.userId, userId), gte(mailHandledActions.handledAt, since)))
        .orderBy(desc(mailHandledActions.handledAt), desc(mailHandledActions.id))
        .limit(MAIL_RECAP_ITEM_LIMIT);
      const items: MailRecapItem[] = [
        ...actions.map(({ action, draftSubject, from, subject }) => ({
          at: action.handledAt.toISOString(),
          from: from ?? null,
          id: action.id,
          kind: action.kind,
          subject: (action.kind === "drafted" ? draftSubject : subject) ?? subject ?? "",
          threadId: action.threadId,
          undone: !!action.undoneAt,
        })),
        ...filed.map((thread) => ({
          at: thread.receivedAt.toISOString(),
          from: thread.from,
          id: thread.id,
          kind: "filed" as const,
          subject: thread.subject,
          threadId: thread.id,
          undone: thread.kept,
        })),
      ].sort((a, b) => b.at.localeCompare(a.at));
      const count = (kind: MailRecapItem["kind"]) =>
        items.filter((item) => item.kind === kind && !item.undone).length;
      return {
        counts: {
          archived: count("archived"),
          drafted: count("drafted"),
          filed: count("filed"),
          snoozed: count("snoozed"),
        },
        items,
        since: since.toISOString(),
      };
    },
    /**
     * Reverses one recap item: a filed conversation goes back to the inbox, an archive is moved
     * back, a snooze ends and an unsent draft is deleted. Repeating an undo changes nothing.
     */
    async undoRecapItem(userId: string, input: UndoMailRecapItemInput, context: MutationContext) {
      if (input.kind === "filed") {
        await this.keepInInbox(userId, input.id, { kept: true });
        return { id: input.id, kind: input.kind, undone: true };
      }
      const [action] = await db
        .select()
        .from(mailHandledActions)
        .where(
          and(
            eq(mailHandledActions.id, input.id),
            eq(mailHandledActions.userId, userId),
            eq(mailHandledActions.kind, input.kind),
          ),
        )
        .limit(1);
      if (!action) throw new AppError("not_found", "That handled item was not found.");
      if (!action.undoneAt) {
        if (action.kind === "snoozed" && action.threadId) {
          const threadId = action.threadId;
          await ownedThread(userId, threadId);
          await db.transaction(async (tx) => {
            // Lock in snoozeThread order. A concurrent re-snooze must either win
            // before our comparison or be written after our deletion.
            const [snooze] = await tx
              .select()
              .from(mailSnoozes)
              .where(and(eq(mailSnoozes.threadId, threadId), eq(mailSnoozes.userId, userId)))
              .for("update");
            const [current] = await tx
              .select()
              .from(mailHandledActions)
              .where(
                and(eq(mailHandledActions.id, action.id), eq(mailHandledActions.userId, userId)),
              )
              .for("update");
            if (!current || current.undoneAt) return;
            const agents = action.before.snoozedUntil;
            if (
              current.before.snoozedUntil !== agents ||
              (snooze && snooze.until.toISOString() !== agents)
            )
              throw new AppError(
                "conflict",
                "This conversation was snoozed again since, so that snooze stays.",
              );
            if (snooze)
              await tx
                .delete(mailSnoozes)
                .where(
                  and(
                    eq(mailSnoozes.id, snooze.id),
                    eq(mailSnoozes.userId, userId),
                    eq(mailSnoozes.threadId, threadId),
                    eq(mailSnoozes.until, snooze.until),
                  ),
                );
            await tx
              .update(mailHandledActions)
              .set({ undoneAt: now() })
              .where(
                and(eq(mailHandledActions.id, action.id), eq(mailHandledActions.userId, userId)),
              );
          });
          return { id: action.id, kind: action.kind, undone: true };
        }
        if (action.kind === "drafted" && action.draftId) {
          const revision = action.before.draftUpdatedAt;
          const draftId = action.draftId;
          if (!revision)
            throw new AppError(
              "conflict",
              "Open Drafts to review this draft before discarding it.",
            );
          await db.transaction(async (tx) => {
            await discardRevision(tx, userId, draftId, revision, true);
            await tx
              .update(mailHandledActions)
              .set({ undoneAt: now() })
              .where(
                and(
                  eq(mailHandledActions.id, action.id),
                  eq(mailHandledActions.userId, userId),
                  isNull(mailHandledActions.undoneAt),
                ),
              );
          });
          return { id: action.id, kind: action.kind, undone: true };
        }
        if (action.kind === "archived" && action.threadId)
          await restoreArchivedInbox(
            userId,
            action.threadId,
            action.before.mailboxIds ?? [],
            context,
          );
        await db
          .update(mailHandledActions)
          .set({ undoneAt: now() })
          .where(eq(mailHandledActions.id, action.id));
      }
      return { id: action.id, kind: action.kind, undone: true };
    },
    /**
     * New senders waiting for the yes/no card: inbox mail from a person (not a machine address)
     * whose first message arrived within the screening window, whom the person has never
     * written to and has not answered yet. Newest first.
     */
    senderScreening(userId: string): Promise<MailSenderScreening> {
      return senderScreening(userId);
    },
    /**
     * Every sender the card is waiting on, newest first, so none is only a count. Paged by a
     * `(receivedAt, threadId)` cursor in the same order; `total` always counts every sender.
     */
    async waitingSenders(
      userId: string,
      query: ListMailWaitingSendersQuery = { limit: 100 },
    ): Promise<MailWaitingSenders> {
      const candidates = await screeningCandidates(userId);
      const boundary = query.cursor ? decodeCursor(query.cursor) : null;
      const remaining = boundary
        ? candidates.filter((candidate) => {
            const at = new Date(candidate.receivedAt).getTime();
            const before = boundary.createdAt.getTime();
            return at < before || (at === before && candidate.threadId < boundary.id);
          })
        : candidates;
      const senders = remaining.slice(0, query.limit);
      const last = senders.at(-1);
      return {
        nextCursor:
          last && remaining.length > senders.length
            ? encodeCursor({ createdAt: new Date(last.receivedAt), id: last.threadId })
            : null,
        senders,
        total: candidates.length,
      };
    },
    /**
     * Several card answers in one transaction: all are recorded, or none is. One audit event
     * records every answer with the decision it replaced, so a batch is visible in Activity.
     */
    async screenSenders(context: MutationContext, input: ScreenMailSendersInput) {
      const userId = context.principal.userId;
      const at = now();
      await db.transaction(async (tx) => {
        const addresses = input.items.map((item) => item.address);
        const previous = await tx
          .select({ address: mailSenderScreens.address, decision: mailSenderScreens.decision })
          .from(mailSenderScreens)
          .where(
            and(
              eq(mailSenderScreens.userId, userId),
              inArray(mailSenderScreens.address, addresses),
            ),
          );
        const cleared = input.items.filter((item) => item.decision === null);
        const decided = input.items.flatMap((item) =>
          item.decision === null
            ? []
            : [{ address: item.address, decidedAt: at, decision: item.decision, userId }],
        );
        if (cleared.length)
          await tx.delete(mailSenderScreens).where(
            and(
              eq(mailSenderScreens.userId, userId),
              inArray(
                mailSenderScreens.address,
                cleared.map((item) => item.address),
              ),
            ),
          );
        if (decided.length)
          await tx
            .insert(mailSenderScreens)
            .values(decided)
            .onConflictDoUpdate({
              set: { decidedAt: at, decision: sql`excluded.decision` },
              target: [mailSenderScreens.userId, mailSenderScreens.address],
            });
        const before = new Map(previous.map((row) => [row.address, row.decision]));
        await tx
          .insert(auditEvents)
          .values(screeningAudit(context, input.items, (address) => before.get(address) ?? null));
      });
      return {
        items: input.items.map((item) => ({ address: item.address, decision: item.decision })),
      };
    },
    /** Records the card's answer, or clears it so the sender is treated as new again. */
    async screenSender(context: MutationContext, input: ScreenMailSenderInput) {
      const userId = context.principal.userId;
      await db.transaction(async (tx) => {
        const [previous] = await tx
          .select({ decision: mailSenderScreens.decision })
          .from(mailSenderScreens)
          .where(
            and(eq(mailSenderScreens.userId, userId), eq(mailSenderScreens.address, input.address)),
          );
        if (input.decision === null)
          await tx
            .delete(mailSenderScreens)
            .where(
              and(
                eq(mailSenderScreens.userId, userId),
                eq(mailSenderScreens.address, input.address),
              ),
            );
        else
          await tx
            .insert(mailSenderScreens)
            .values({ address: input.address, decidedAt: now(), decision: input.decision, userId })
            .onConflictDoUpdate({
              set: { decidedAt: now(), decision: input.decision },
              target: [mailSenderScreens.userId, mailSenderScreens.address],
            });
        await tx
          .insert(auditEvents)
          .values(screeningAudit(context, [input], () => previous?.decision ?? null));
      });
      return { address: input.address, decision: input.decision };
    },
    /** Every answered sender, newest answer first, so settings can reverse one. */
    async screenedSenders(userId: string): Promise<MailScreenedSender[]> {
      const rows = await db
        .select()
        .from(mailSenderScreens)
        .where(eq(mailSenderScreens.userId, userId))
        .orderBy(desc(mailSenderScreens.decidedAt), asc(mailSenderScreens.address));
      return rows.map((row) => ({
        address: row.address,
        decidedAt: row.decidedAt.toISOString(),
        decision: row.decision,
      }));
    },
    /**
     * Takes a conversation out of "needs a reply" and "waiting on" until its next message, or
     * puts it back. Local to nohmi: nothing changes at the provider.
     */
    async clearThread(userId: string, threadId: string, input: ClearMailThreadInput) {
      await ownedThread(userId, threadId);
      if (input.cleared) {
        // Never past what the caller reviewed, nor ahead of what has arrived.
        const newest = sql`(select ${mailThreads.receivedAt} from ${mailThreads} where ${mailThreads.id} = ${threadId})`;
        const through = input.through
          ? sql`least(${newest}, ${input.through}::timestamptz)`
          : newest;
        await db
          .insert(mailThreadClears)
          .values({ clearedThrough: through, threadId, userId })
          .onConflictDoUpdate({
            target: mailThreadClears.threadId,
            set: { clearedThrough: through },
          });
      } else
        await db
          .delete(mailThreadClears)
          .where(and(eq(mailThreadClears.threadId, threadId), eq(mailThreadClears.userId, userId)));
      return { cleared: input.cleared };
    },
    /** Keeps a conversation out of the rules' reach, or lets the rules file it again. */
    async keepInInbox(userId: string, threadId: string, input: KeepMailInInboxInput) {
      const [thread] = await db
        .select({ id: mailThreads.id })
        .from(mailThreads)
        .where(
          and(
            eq(mailThreads.id, threadId),
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
          ),
        )
        .limit(1);
      if (!thread) throw new AppError("not_found", "The conversation was not found.");
      if (input.kept)
        await db
          .insert(mailRuleOverrides)
          .values({ keptAt: now(), threadId, userId })
          .onConflictDoNothing();
      else
        await db
          .delete(mailRuleOverrides)
          .where(
            and(eq(mailRuleOverrides.threadId, threadId), eq(mailRuleOverrides.userId, userId)),
          );
      return { kept: input.kept };
    },
    async searchReceiptCandidates(
      userId: string,
      input: {
        amountCents: number;
        currencyCode: string;
        mailAccountIds: string[];
        from: string;
        merchant: string;
        to: string;
      },
    ) {
      const pattern = `%${input.merchant.replace(/[\\%_]/g, "\\$&")}%`;
      // A bare number or ambiguous dollar sign cannot distinguish currencies.
      if (
        !/^[A-Z]{3}$/.test(input.currencyCode) ||
        !Number.isSafeInteger(input.amountCents) ||
        input.amountCents < 0
      )
        return [];
      const amount = (input.amountCents / 100).toFixed(2).replace(".", "[.]");
      // Sentence punctuation can touch a price. A comma or decimal point
      // between digits belongs to the number and must not split off a match.
      const exact = `(?<![[:alnum:]_])(?<![0-9][.,])(${input.currencyCode}[[:space:]]*${amount}|${amount}[[:space:]]*${input.currencyCode})(?![[:alnum:]_]|[.,][0-9])`;

      // Both dates are calendar days for the person, so an evening receipt keeps its own day.
      const [owner] = await db
        .select({ timeZone: users.planningTimezone })
        .from(users)
        .where(eq(users.id, userId));
      if (!owner) return [];
      const days = localDateRange(
        parseLocalDate(input.from),
        addLocalDays(parseLocalDate(input.to), 1),
        owner.timeZone,
      );
      const rows = await db
        .select({
          id: mailThreads.id,
          receivedAt: mailThreads.receivedAt,
        })
        .from(mailThreads)
        .innerJoin(
          calendarAccounts,
          and(
            eq(calendarAccounts.id, mailThreads.accountId),
            eq(calendarAccounts.userId, userId),
            eq(calendarAccounts.provider, mailThreads.provider),
            inArray(calendarAccounts.id, input.mailAccountIds),
            eq(calendarAccounts.mailEnabled, true),
          ),
        )
        .where(
          and(
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
            gte(mailThreads.receivedAt, new Date(days.from)),
            lt(mailThreads.receivedAt, new Date(days.to)),
            and(ilike(mailThreads.bodyText, pattern), sql`${mailThreads.bodyText} ~* ${exact}`),
          ),
        )
        .orderBy(desc(mailThreads.receivedAt), desc(mailThreads.id))
        .limit(20);
      return rows.map((row) => ({
        date: dateIn(owner.timeZone, row.receivedAt),
        fields: ["merchant", "amount"] as Array<"merchant" | "amount" | "date">,
        sourceId: row.id,
      }));
    },
    async validateProfileSources(
      transaction: MailSourceExecutor,
      userId: string,
      sourceIds: string[],
    ): Promise<void> {
      await validateMailSourceIds(userId, sourceIds, transaction, true);
    },

    async createDraft(
      userId: string,
      input: CreateMailDraftInput,
      actor?: RecapActor,
    ): Promise<MailDraft> {
      const created = await db.transaction(async (transaction) => {
        const [account] = await transaction
          .select({ id: calendarAccounts.id })
          .from(calendarAccounts)
          .where(
            and(
              eq(calendarAccounts.id, input.accountId),
              eq(calendarAccounts.userId, userId),
              eq(calendarAccounts.mailEnabled, true),
            ),
          )
          .limit(1);
        if (!account) {
          throw new AppError("invalid_request", "Select one of your connected Mail accounts.");
        }
        if (input.threadId) {
          const [thread] = await transaction
            .select({ id: mailThreads.id })
            .from(mailThreads)
            .where(
              and(
                eq(mailThreads.id, input.threadId),
                eq(mailThreads.userId, userId),
                eq(mailThreads.accountId, input.accountId),
                isNull(mailThreads.deletedAt),
              ),
            )
            .limit(1);
          if (!thread) {
            throw new AppError(
              "invalid_request",
              "The draft conversation must belong to the selected Mail account.",
            );
          }
        }
        const { clientRequestId, ...fields } = input;
        const values = { ...fields, threadId: fields.threadId ?? null, userId };
        // Only a new insert owns Undo. A replay may return a later edit by the person.
        async function recordCreated(draft: typeof mailDrafts.$inferSelect) {
          if (actor?.actorType === "agent") {
            await transaction.insert(mailHandledActions).values({
              actorId: actor.actorId,
              before: { draftUpdatedAt: draft.updatedAt.toISOString() },
              draftId: draft.id,
              handledAt: now(),
              kind: "drafted",
              threadId: draft.threadId,
              userId,
            });
          }
          return draft;
        }
        if (!clientRequestId) {
          return recordCreated(
            requireDatabaseRecord(
              (await transaction.insert(mailDrafts).values(values).returning())[0],
              "The Mail draft could not be created.",
            ),
          );
        }
        // A retried create carries the same identity. The partial unique index
        // makes a concurrent duplicate wait for, then defer to, the first insert.
        const fingerprint = draftCreateFingerprint(values);
        const [inserted] = await transaction
          .insert(mailDrafts)
          .values({
            ...values,
            createRequestFingerprint: fingerprint,
            createRequestId: clientRequestId,
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) return recordCreated(inserted);
        const [original] = await transaction
          .select()
          .from(mailDrafts)
          .where(
            and(
              eq(mailDrafts.userId, userId),
              eq(mailDrafts.accountId, input.accountId),
              eq(mailDrafts.createRequestId, clientRequestId),
            ),
          )
          .limit(1);
        // Only a concurrent delete of the original draft leaves no row here.
        const settled = requireDatabaseRecord(original, "The Mail draft create was not settled.");
        if (settled.createRequestFingerprint !== fingerprint) {
          throw new AppError(
            "conflict",
            "This draft create identity was already used for a different draft. Use a new identity for new content.",
            { clientRequestId, draftId: settled.id, reason: "create_identity_reused" },
          );
        }
        return settled;
      });
      return serializeMailDraft(created, now());
    },

    async updateDraft(userId: string, id: string, input: UpdateMailDraftInput): Promise<MailDraft> {
      const [before] = await db
        .select()
        .from(mailDrafts)
        .where(and(eq(mailDrafts.id, id), eq(mailDrafts.userId, userId)))
        .limit(1);
      if (!before) throw new AppError("not_found", "The Mail draft was not found.");
      if (await managedDraft(userId, id))
        throw new AppError("conflict", "Edit this reply from its Mail decision.");
      if (before.sendStatus !== "draft" || before.sentAt) {
        throw new AppError("conflict", "This Mail draft is no longer editable.");
      }
      if (before.updatedAt.toISOString() !== input.expectedUpdatedAt) {
        throw new AppError(
          "conflict",
          "This draft changed or is no longer editable. Reload it before continuing.",
        );
      }
      const [account] = await db
        .select({
          email: calendarAccounts.email,
          id: calendarAccounts.id,
          label: calendarAccounts.label,
        })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.id, input.accountId),
            eq(calendarAccounts.userId, userId),
            eq(calendarAccounts.mailEnabled, true),
          ),
        )
        .limit(1);
      if (!account) {
        throw new AppError("invalid_request", "Select one of your connected Mail accounts.");
      }
      if (input.threadId) {
        const [thread] = await db
          .select({ id: mailThreads.id })
          .from(mailThreads)
          .where(
            and(
              eq(mailThreads.id, input.threadId),
              eq(mailThreads.userId, userId),
              eq(mailThreads.accountId, input.accountId),
              isNull(mailThreads.deletedAt),
            ),
          )
          .limit(1);
        if (!thread) {
          throw new AppError(
            "invalid_request",
            "The draft conversation must belong to the selected Mail account.",
          );
        }
      }
      const [updated] = await db
        .update(mailDrafts)
        .set({
          accountId: input.accountId,
          body: input.body,
          cc: input.cc,
          subject: input.subject,
          threadId: input.threadId ?? null,
          to: input.to,
          updatedAt: nextDraftRevision(now()),
        })
        .where(editableDraft(userId, id, input.expectedUpdatedAt))
        .returning();
      if (!updated) {
        throw new AppError(
          "conflict",
          "This draft changed or is no longer editable. Reload it before continuing.",
        );
      }
      return serializeMailDraft(updated, now());
    },

    async listDrafts(userId: string, query: MailDraftListQuery = {}): Promise<MailDraft[]> {
      const listedAt = now();
      // A decision owns at most one draft (draft_id is unique), so the join adds no rows.
      const drafts = await db
        .select({ decision: managedMailDecisions.threadId, draft: mailDrafts })
        .from(mailDrafts)
        .leftJoin(
          managedMailDecisions,
          and(
            eq(managedMailDecisions.draftId, mailDrafts.id),
            eq(managedMailDecisions.userId, userId),
          ),
        )
        .where(
          and(
            eq(mailDrafts.userId, userId),
            query.threadId ? eq(mailDrafts.threadId, query.threadId) : undefined,
          ),
        )
        .orderBy(desc(mailDrafts.updatedAt));
      return drafts.map(({ decision, draft }) => ({
        ...serializeMailDraft(draft, listedAt),
        ...(decision ? { managedDecision: true as const } : {}),
      }));
    },

    async deleteDraft(userId: string, id: string, expectedUpdatedAt: string): Promise<void> {
      await discardRevision(db, userId, id, expectedUpdatedAt);
    },

    async sendDraft(
      userId: string,
      input: SendMailDraftInput,
      context: MutationContext,
    ): Promise<void> {
      const [draft] = await db
        .select()
        .from(mailDrafts)
        .where(and(eq(mailDrafts.id, input.draftId), eq(mailDrafts.userId, userId)))
        .limit(1);
      if (!draft) throw new AppError("not_found", "The Mail draft was not found.");
      if (draft.sentAt || draft.sendStatus === "sent") {
        throw new AppError(
          "conflict",
          "This Mail draft was already sent. Do not retry it as a new send.",
        );
      }
      const staleSending =
        draft.sendStatus === "sending" &&
        draft.sendClaimedAt !== null &&
        draft.sendClaimedAt.getTime() <= now().getTime() - MAIL_DRAFT_SEND_CLAIM_TIMEOUT_MS;
      if (draft.sendStatus === "reconcile" || staleSending) {
        throw draftNeedsSentMailReconciliation(
          draft.accountId,
          draft.id,
          staleSending ? "stale_claim" : "ambiguous_send",
        );
      }
      if (draft.sendStatus !== "draft") {
        throw new AppError(
          "conflict",
          "This Mail draft already has a send in progress. Wait for it to finish; if it remains in progress, inspect Sent Mail and reconcile the draft before retrying.",
          {
            draftId: draft.id,
            sendClaimedAt: draft.sendClaimedAt?.toISOString() ?? null,
            sendStatus: draft.sendStatus,
          },
        );
      }
      if (draft.updatedAt.toISOString() !== input.confirmedUpdatedAt) {
        throw new AppError("conflict", "This draft changed after confirmation. Review it again.");
      }
      if (
        draft.sendReleasedClaimedAt &&
        draft.sendReleasedClaimedAt.getTime() >
          now().getTime() - MAIL_DRAFT_SEND_IN_FLIGHT_WINDOW_MS
      ) {
        throw draftEarlierSendMayStillComplete(
          draft.accountId,
          draft.id,
          draft.sendReleasedClaimedAt,
        );
      }
      if (draft.to.length === 0 || (!draft.subject.trim() && !draft.body.trim())) {
        throw new AppError(
          "invalid_request",
          "Add a recipient and a subject or message before sending.",
        );
      }
      const replyContext = draft.threadId
        ? (
            await db
              .select({
                messageId: mailMessages.messageId,
                references: mailMessages.references,
                remoteThreadId: mailThreads.remoteThreadId,
              })
              .from(mailThreads)
              .leftJoin(mailMessages, eq(mailMessages.threadId, mailThreads.id))
              .where(
                and(
                  eq(mailThreads.id, draft.threadId),
                  eq(mailThreads.userId, userId),
                  eq(mailThreads.accountId, draft.accountId),
                  isNull(mailThreads.deletedAt),
                ),
              )
              .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
              .limit(1)
          )[0]
        : undefined;
      const remoteThreadId = replyContext?.remoteThreadId;
      if (draft.threadId && !remoteThreadId) {
        throw new AppError("not_found", "The Mail conversation was not found.");
      }
      const claimId = randomUUID();
      const claimedAt = now();
      await db.transaction(async (tx) => {
        await verifyManagedMailSend(tx, context.principal, input.draftId, input.confirmedUpdatedAt);
        await tx
          .select({ id: mailDrafts.id })
          .from(mailDrafts)
          .where(and(eq(mailDrafts.id, input.draftId), eq(mailDrafts.userId, userId)))
          .for("update");
        await requireWorkspaceExecution(tx, context.principal, "mail", now());
        const [claimed] = await tx
          .update(mailDrafts)
          .set({
            sendClaimedAt: claimedAt,
            sendClaimId: claimId,
            sendStatus: "sending",
            updatedAt: nextDraftRevision(claimedAt),
          })
          .where(
            and(
              eq(mailDrafts.id, input.draftId),
              eq(mailDrafts.userId, userId),
              eq(mailDrafts.sendStatus, "draft"),
              sql`date_trunc('milliseconds', ${mailDrafts.updatedAt}) = ${draft.updatedAt}`,
              isNull(mailDrafts.sentAt),
            ),
          )
          .returning({ id: mailDrafts.id });
        if (!claimed) {
          throw new AppError("conflict", "This draft is already being sent or changed.");
        }
      });
      try {
        await gateway.send(userId, draft.accountId, {
          body: draft.body,
          cc: draft.cc,
          subject: draft.subject,
          ...(remoteThreadId ? { threadId: remoteThreadId } : {}),
          ...(replyContext?.messageId
            ? {
                inReplyTo: replyContext.messageId,
                references: [
                  ...new Set([...(replyContext.references ?? []), replyContext.messageId]),
                ],
              }
            : {}),
          to: draft.to,
        });
      } catch (error) {
        const structuredProviderEffect =
          error instanceof AppError &&
          typeof error.details === "object" &&
          error.details !== null &&
          "partialEffect" in error.details &&
          error.details.partialEffect === true;
        const credentialPersistenceMayHaveFailed =
          structuredProviderEffect &&
          (error.details as Record<string, unknown>).credentialPersistenceMayHaveFailed === true;
        const knownPreAcceptanceFailure =
          error instanceof MailProviderRejectedError ||
          (error instanceof AppError && !structuredProviderEffect);
        if (knownPreAcceptanceFailure) {
          const release = await transitionOwnedDraftClaim(
            db,
            draft.id,
            userId,
            claimId,
            now(),
            "draft",
          );
          if (release === "failed") throw draftClaimReleaseFailed(draft.accountId, draft.id);
          if (release === "lost") {
            throw draftSendClaimOwnershipLost(draft.accountId, draft.id, false);
          }
        }
        if (error instanceof MailProviderRejectedError) {
          throw new AppError(
            "service_unavailable",
            "The Mail provider rejected the message before accepting it. The draft remains safe to retry.",
            {
              draftId: draft.id,
              partialEffect: false,
              providerAcceptance: "rejected",
              retrySafe: true,
            },
          );
        }
        if (error instanceof AppError && !structuredProviderEffect) throw error;
        const reconciliation = await transitionOwnedDraftClaim(
          db,
          draft.id,
          userId,
          claimId,
          now(),
          "reconcile",
        );
        if (reconciliation === "lost") {
          throw draftSendClaimOwnershipLost(draft.accountId, draft.id, true);
        }
        throw draftProviderPartialEffectError({
          accountId: draft.accountId,
          cause: error,
          credentialsPersisted: !credentialPersistenceMayHaveFailed,
          draftId: draft.id,
          draftReconciliationStatePersisted: reconciliation === "updated",
          ...(remoteThreadId ? { remoteThreadId } : {}),
          ...(draft.threadId ? { threadId: draft.threadId } : {}),
        });
      }
      try {
        await db.transaction(async (transaction) => {
          const sentAt = now();
          const sentValues = {
            sendClaimedAt: null,
            sendClaimId: null,
            sendReleasedClaimedAt: null,
            sendReleasedClaimId: null,
            sendStatus: "sent" as const,
            sentAt,
            updatedAt: nextDraftRevision(sentAt),
          };
          const [sent] = await transaction
            .update(mailDrafts)
            .set(sentValues)
            .where(
              and(
                eq(mailDrafts.id, draft.id),
                eq(mailDrafts.userId, userId),
                eq(mailDrafts.sendClaimId, claimId),
                eq(mailDrafts.sendStatus, "sending"),
                isNull(mailDrafts.sentAt),
              ),
            )
            .returning({ id: mailDrafts.id });
          // The provider accepted after a person reconciled this claim as not
          // sent. Record the delivery so no device can send it a second time.
          const lateAcceptance =
            !sent &&
            (
              await transaction
                .update(mailDrafts)
                .set(sentValues)
                .where(
                  and(
                    eq(mailDrafts.id, draft.id),
                    eq(mailDrafts.userId, userId),
                    eq(mailDrafts.sendReleasedClaimId, claimId),
                    eq(mailDrafts.sendStatus, "draft"),
                    isNull(mailDrafts.sentAt),
                  ),
                )
                .returning({ id: mailDrafts.id })
            ).length === 1;
          if (!sent && !lateAcceptance) {
            throw new AppError(
              "not_found",
              "The Mail draft was not found after the provider send.",
            );
          }
          await transaction.insert(auditEvents).values(
            auditValues({
              action: "mail.sent",
              after: {
                accountId: draft.accountId,
                ccCount: draft.cc.length,
                draftId: draft.id,
                hasThread: draft.threadId !== null,
                ...(lateAcceptance ? { lateAcceptance: true } : {}),
                recipientCount: draft.to.length,
                threadId: draft.threadId,
              },
              before: null,
              entityId: draft.id,
              entityType: "mail_send",
              principal: { ...context.principal, userId },
              requestId: context.requestId,
            }),
          );
        });
      } catch (error) {
        const reconciliation = await transitionOwnedDraftClaim(
          db,
          draft.id,
          userId,
          claimId,
          now(),
          "reconcile",
        );
        if (reconciliation === "lost") {
          throw draftSendClaimOwnershipLost(draft.accountId, draft.id, true);
        }
        throw draftProviderPartialEffectError({
          accountId: draft.accountId,
          cause: error,
          credentialsPersisted: true,
          draftId: draft.id,
          draftReconciliationStatePersisted: reconciliation === "updated",
          ...(remoteThreadId ? { remoteThreadId } : {}),
          ...(draft.threadId ? { threadId: draft.threadId } : {}),
        });
      }
    },

    async reconcileDraft(
      userId: string,
      id: string,
      outcome: "not_sent" | "sent",
      context: MutationContext,
    ): Promise<MailDraft> {
      return db.transaction(async (transaction) => {
        await requireWorkspaceExecution(transaction, context.principal, "mail", now());
        const [draft] = await transaction
          .select()
          .from(mailDrafts)
          .where(and(eq(mailDrafts.id, id), eq(mailDrafts.userId, userId)))
          .for("update")
          .limit(1);
        if (!draft) throw new AppError("not_found", "The Mail draft was not found.");
        const staleSending =
          draft.sendStatus === "sending" &&
          draft.sendClaimedAt !== null &&
          draft.sendClaimedAt.getTime() <= now().getTime() - MAIL_DRAFT_SEND_CLAIM_TIMEOUT_MS;
        if (draft.sendStatus !== "reconcile" && !staleSending) {
          throw new AppError("conflict", "This draft has no uncertain delivery to reconcile.");
        }
        if (context.principal.actorType !== "user" && (await managedDraft(userId, id, transaction)))
          throw new AppError(
            "forbidden",
            "Only the owner can reconcile delivery of a decision reply.",
          );
        const reconciledAt = now();
        const [reconciled] = await transaction
          .update(mailDrafts)
          .set({
            sendClaimedAt: null,
            sendClaimId: null,
            // A claim recorded as not sent stays remembered: its provider call
            // may still finish, and a late acceptance then records the send.
            sendReleasedClaimedAt: outcome === "sent" ? null : draft.sendClaimedAt,
            sendReleasedClaimId: outcome === "sent" ? null : draft.sendClaimId,
            sendStatus: outcome === "sent" ? "sent" : "draft",
            sentAt: outcome === "sent" ? reconciledAt : null,
            updatedAt: nextDraftRevision(reconciledAt),
          })
          .where(eq(mailDrafts.id, id))
          .returning();
        const saved = requireDatabaseRecord(reconciled, "The Mail draft could not be reconciled.");
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "mail.send_reconciled",
            after: { draftId: id, outcome },
            before: { sendStatus: draft.sendStatus },
            entityId: id,
            entityType: "mail_send",
            principal: { ...context.principal, userId },
            requestId: context.requestId,
          }),
        );
        return serializeMailDraft(saved, reconciledAt);
      });
    },

    async snoozeThread(userId: string, threadId: string, until: Date, actor?: RecapActor) {
      await ownedThread(userId, threadId);
      await db.transaction(async (transaction) => {
        await transaction
          .insert(mailSnoozes)
          .values({ threadId, until, userId })
          .onConflictDoUpdate({ target: mailSnoozes.threadId, set: { until, updatedAt: now() } });
        if (actor?.actorType !== "agent") {
          // A person can choose the same end time. Retire the old Undo even then.
          await transaction
            .update(mailHandledActions)
            .set({ undoneAt: now() })
            .where(
              and(
                eq(mailHandledActions.userId, userId),
                eq(mailHandledActions.threadId, threadId),
                eq(mailHandledActions.kind, "snoozed"),
                isNull(mailHandledActions.undoneAt),
                sql`${mailHandledActions.before}->>'snoozedUntil'=${until.toISOString()}`,
              ),
            );
          return;
        }
        // A re-snooze moves the agent's open recap item instead of adding a second one, and
        // remembers the end it set so Undo never clears a snooze the person set later.
        const before = { snoozedUntil: until.toISOString() };
        const [open] = await transaction
          .update(mailHandledActions)
          .set({ actorId: actor.actorId, before, handledAt: now() })
          .where(
            and(
              eq(mailHandledActions.userId, userId),
              eq(mailHandledActions.threadId, threadId),
              eq(mailHandledActions.kind, "snoozed"),
              isNull(mailHandledActions.undoneAt),
            ),
          )
          .returning({ id: mailHandledActions.id });
        if (!open)
          await transaction.insert(mailHandledActions).values({
            actorId: actor.actorId,
            before,
            handledAt: now(),
            kind: "snoozed",
            threadId,
            userId,
          });
      });
    },

    /** Ends a snooze. A conversation that is not snoozed is left as it is, so this can repeat. */
    async unsnoozeThread(userId: string, threadId: string) {
      await ownedThread(userId, threadId);
      await db
        .delete(mailSnoozes)
        .where(and(eq(mailSnoozes.threadId, threadId), eq(mailSnoozes.userId, userId)));
    },

    async listRules(userId: string): Promise<MailRule[]> {
      const rules = await db
        .select()
        .from(mailRules)
        .where(eq(mailRules.userId, userId))
        .orderBy(mailRules.createdAt);
      return rules.map(serializeMailRule);
    },

    async upsertAttentionItem(
      threadId: string,
      input: UpsertMailAttentionItemInput,
      context: MutationContext,
    ): Promise<AttentionItem> {
      const updatedAt = now();
      const saved = await db.transaction(async (transaction) => {
        const thread = (
          await transaction
            .select()
            .from(mailThreads)
            .where(
              and(
                eq(mailThreads.id, threadId),
                eq(mailThreads.userId, context.principal.userId),
                isNull(mailThreads.deletedAt),
              ),
            )
            .for("update")
            .limit(1)
        )[0];
        if (!thread) throw new AppError("not_found", "The mail conversation was not found.");
        const existing = (
          await transaction
            .select()
            .from(attentionItems)
            .where(
              and(
                eq(attentionItems.userId, context.principal.userId),
                eq(attentionItems.domain, "mail"),
                eq(attentionItems.relatedEntityId, thread.id),
                eq(attentionItems.relatedEntityType, "mail_thread"),
                eq(attentionItems.kind, input.kind),
                eq(attentionItems.status, "open"),
              ),
            )
            .for("update")
            .limit(1)
        )[0];
        const values = {
          domain: "mail" as const,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          importance: input.importance,
          kind: input.kind,
          occursAt: input.occursAt ? new Date(input.occursAt) : null,
          relatedEntityId: thread.id,
          relatedEntityType: "mail_thread",
          source: {
            accountId: thread.accountId,
            provider: thread.provider,
            remoteId: thread.remoteThreadId,
            revision: thread.updatedAt.toISOString(),
            sourceType: "mail_thread" as const,
          },
          status: "open" as const,
          summary: input.summary,
          title: input.title,
          userId: context.principal.userId,
        };
        const item = requireDatabaseRecord(
          (existing
            ? await transaction
                .update(attentionItems)
                .set({ ...values, updatedAt, version: existing.version + 1 })
                .where(
                  and(
                    eq(attentionItems.id, existing.id),
                    eq(attentionItems.version, existing.version),
                  ),
                )
                .returning()
            : await transaction.insert(attentionItems).values(values).returning())[0],
          "The Mail attention item could not be saved.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: existing ? "assistant.attention.updated" : "assistant.attention.created",
            after: auditAttentionItemMetadata(item),
            before: auditAttentionItemMetadata(existing ?? null),
            entityId: item.id,
            entityType: "attention_item",
            ...context,
          }),
        );
        return item;
      });
      return serializeAttentionItem(saved);
    },

    /** Coverage needs neither folder counts across every thread nor the setup work queues. */
    async listReadStatus(userId: string) {
      const accounts = await db
        .select({
          id: calendarAccounts.id,
          provider: calendarAccounts.provider,
          lastSyncedAt: calendarAccounts.lastSyncedAt,
          syncCapabilities: calendarAccounts.syncCapabilities,
          syncStatus: calendarAccounts.syncStatus,
          syncError: calendarAccounts.syncError,
          syncRecovery: calendarAccounts.syncRecovery,
          nextSyncAt: calendarAccounts.nextSyncAt,
        })
        .from(calendarAccounts)
        .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.mailEnabled, true)))
        .orderBy(asc(calendarAccounts.createdAt));
      return Promise.all(
        accounts.map(async (account) => {
          const { health, access, lastSyncedAt } = await mailStatus(userId, account);
          return { provider: account.provider, health, read: access.read, lastSyncedAt };
        }),
      );
    },

    async listSetupContext(userId: string): Promise<MailSetupContext> {
      const [accounts, mailboxRecords, workSummaries, [commitmentIntakeSummary]] =
        await Promise.all([
          db
            .select()
            .from(calendarAccounts)
            .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.mailEnabled, true)))
            .orderBy(asc(calendarAccounts.createdAt)),
          db
            .select()
            .from(mailboxes)
            .where(and(eq(mailboxes.userId, userId), isNull(mailboxes.deletedAt)))
            .orderBy(asc(mailboxes.accountId), asc(mailboxes.role), asc(mailboxes.name)),
          db
            .select({
              accountId: mailRuleWorkItems.accountId,
              count: sql<number>`count(*)::int`,
              lastCompletedAt: sql<Date | string | null>`max(${mailRuleWorkItems.completedAt})`,
              oldestDueAt: sql<Date | string | null>`min(
              case
                when ${mailRuleWorkItems.status} in ('pending', 'claimed', 'reconcile')
                then ${mailRuleWorkItems.dueAt}
                else null
              end
            )`,
              status: mailRuleWorkItems.status,
            })
            .from(mailRuleWorkItems)
            .innerJoin(
              calendarAccounts,
              and(
                eq(calendarAccounts.id, mailRuleWorkItems.accountId),
                eq(calendarAccounts.userId, userId),
                eq(calendarAccounts.mailEnabled, true),
              ),
            )
            .where(eq(mailRuleWorkItems.userId, userId))
            .groupBy(mailRuleWorkItems.accountId, mailRuleWorkItems.status),
          db
            .select({
              previewOnlyCount: sql<number>`count(*) filter (
                where ${mailCalendarCommitmentIntakes.status} = 'preview_only'
              )::int`,
            })
            .from(mailCalendarCommitmentIntakes)
            .innerJoin(
              calendarAccounts,
              and(
                eq(calendarAccounts.id, mailCalendarCommitmentIntakes.accountId),
                eq(calendarAccounts.userId, userId),
                eq(calendarAccounts.mailEnabled, true),
              ),
            )
            .where(eq(mailCalendarCommitmentIntakes.userId, userId)),
        ]);
      const mailboxesByAccount = new Map<string, Mailbox[]>();
      for (const mailbox of await countedMailboxes(userId, mailboxRecords)) {
        const group = mailboxesByAccount.get(mailbox.accountId) ?? [];
        group.push(mailbox);
        mailboxesByAccount.set(mailbox.accountId, group);
      }
      const automationByAccount = new Map<
        string,
        MailSetupContext["accounts"][number]["automation"]
      >();
      let oldestDueAt: Date | null = null;
      let lastCompletedAt: Date | null = null;
      let failedCount = 0;
      let inProgressCount = 0;
      let pendingCount = 0;
      let reconciliationCount = 0;
      const toDate = (value: Date | string | null): Date | null =>
        value instanceof Date ? value : value ? new Date(value) : null;
      for (const summary of workSummaries) {
        const summaryCompletedAt = toDate(summary.lastCompletedAt);
        const summaryOldestDueAt = toDate(summary.oldestDueAt);
        const current = automationByAccount.get(summary.accountId) ?? {
          failedCount: 0,
          inProgressCount: 0,
          lastCompletedAt: null,
          pendingCount: 0,
          reconciliationCount: 0,
        };
        if (summary.status === "failed") {
          current.failedCount += summary.count;
          failedCount += summary.count;
        }
        if (summary.status === "claimed") {
          current.inProgressCount += summary.count;
          inProgressCount += summary.count;
        }
        if (summary.status === "pending") {
          current.pendingCount += summary.count;
          pendingCount += summary.count;
        }
        if (summary.status === "reconcile") {
          current.reconciliationCount += summary.count;
          reconciliationCount += summary.count;
        }
        if (
          summaryCompletedAt &&
          (!current.lastCompletedAt ||
            summaryCompletedAt.getTime() > new Date(current.lastCompletedAt).getTime())
        ) {
          current.lastCompletedAt = summaryCompletedAt.toISOString();
        }
        if (
          summaryCompletedAt &&
          (!lastCompletedAt || summaryCompletedAt.getTime() > lastCompletedAt.getTime())
        ) {
          lastCompletedAt = summaryCompletedAt;
        }
        if (
          summaryOldestDueAt &&
          (!oldestDueAt || summaryOldestDueAt.getTime() < oldestDueAt.getTime())
        ) {
          oldestDueAt = summaryOldestDueAt;
        }
        automationByAccount.set(summary.accountId, current);
      }
      const resolved = await Promise.all(
        accounts.map(async (account) => ({ account, ...(await mailStatus(userId, account)) })),
      );
      return {
        accounts: resolved.map(({ account, health, access, lastSyncedAt }) => {
          const folders = mailboxesByAccount.get(account.id) ?? [];
          const provider = account.provider as "google" | "icloud" | "imap";
          const traversal =
            provider === "google"
              ? gmailTraversal(account.mailSyncToken)
              : imapTraversal(account.mailSyncToken);
          return {
            capabilities: mailAccountCapabilities(provider, folders, access),
            historyCoverage:
              health.state === "syncing"
                ? "partial"
                : health.state !== "ready" || access.read !== "available"
                  ? "stale"
                  : traversal === "traversed" && !account.syncCapabilities?.mail?.lastSyncedAt
                    ? "unknown"
                    : traversal,
            accountId: account.id,
            automation: automationByAccount.get(account.id) ?? {
              failedCount: 0,
              inProgressCount: 0,
              lastCompletedAt: null,
              pendingCount: 0,
              reconciliationCount: 0,
            },
            automaticRuleExecution: account.provider === "google",
            email: account.email,
            health,
            label: account.label,
            lastSyncAttemptAt:
              account.syncCapabilities?.mail?.lastAttemptAt ??
              account.lastSyncAttemptAt?.toISOString() ??
              null,
            lastSyncedAt,
            mailboxes: folders,
            provider,
            sendCapability: access.send,
            nextSyncAt: account.syncCapabilities?.mail
              ? account.syncCapabilities.mail.health.nextSyncAt
              : (account.nextSyncAt?.toISOString() ?? null),
            syncError: health.message,
            syncStatus:
              health.state === "syncing"
                ? "syncing"
                : account.syncCapabilities?.mail
                  ? account.syncCapabilities.mail.errorCode
                    ? "error"
                    : "idle"
                  : account.syncStatus,
          };
        }),
        automation: {
          executionLimitPerRun: MAIL_RULE_EXECUTION_LIMIT_PER_RUN,
          failedCount,
          inProgressCount,
          lastCompletedAt: lastCompletedAt?.toISOString() ?? null,
          oldestDueAt: oldestDueAt?.toISOString() ?? null,
          pendingCount,
          reconciliationCount,
        },
        commitmentIntake: {
          automaticCreationEnabled: false,
          previewOnlyCount: commitmentIntakeSummary?.previewOnlyCount ?? 0,
          serverVerifiedCount: 0,
        },
        safety: {
          delayedRetentionAutomation: true,
          permanentDeletion: false,
          providerFilterCreation: false,
          spamClassification: false,
          unsubscribeAutomation: false,
        },
      };
    },

    async createRule(input: CreateMailRuleInput, context: MutationContext): Promise<MailRule> {
      const created = await db.transaction(async (transaction) => {
        await validateRuleReferences(transaction, context.principal.userId, input, true);
        const rule = requireDatabaseRecord(
          (
            await transaction
              .insert(mailRules)
              .values({
                actions: input.actions,
                condition: input.condition,
                confidenceThreshold: null,
                description: input.description,
                enabled: input.enabled,
                name: input.name,
                policy: input.policy,
                profileId: input.profileId,
                sourceAccountIds: input.sourceIds,
                userId: context.principal.userId,
              })
              .returning()
          )[0],
          "The mail rule could not be created.",
        );
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "mail.rule.created",
            after: auditMailRuleMetadata(rule, mailRuleChangedFields(null, rule)),
            before: null,
            entityId: rule.id,
            entityType: "mail_rule",
            ...context,
          }),
        );
        return rule;
      });
      return serializeMailRule(created);
    },

    async declineRule(
      id: string,
      expectedVersion: number,
      context: MutationContext,
    ): Promise<MailRule> {
      return db.transaction(async (tx) => {
        const [rule] = await tx
          .select()
          .from(mailRules)
          .where(and(eq(mailRules.id, id), eq(mailRules.userId, context.principal.userId)))
          .for("update");
        if (!rule) throw new AppError("not_found", "Mail rule not found.");
        if (
          !rule.enabled &&
          rule.version === expectedVersion + 1 &&
          rule.declinedVersion === rule.version
        )
          return serializeMailRule(rule);
        if (
          rule.enabled ||
          rule.version !== expectedVersion ||
          rule.declinedVersion === rule.version
        )
          throw new AppError("conflict", "This rule proposal changed.");
        const [updated] = await tx
          .update(mailRules)
          .set({ declinedVersion: rule.version + 1, version: rule.version + 1, updatedAt: now() })
          .where(eq(mailRules.id, id))
          .returning();
        if (!updated) throw new AppError("conflict", "This rule proposal changed.");
        await tx.insert(auditEvents).values(
          auditValues({
            action: "mail.rule.declined",
            entityType: "mail_rule",
            entityId: id,
            before: { version: rule.version },
            after: { version: updated.version },
            ...context,
          }),
        );
        return serializeMailRule(updated);
      });
    },

    async previewRule(userId: string, input: PreviewMailRuleInput): Promise<MailRulePreview> {
      return buildRulePreview(userId, input);
    },

    async previewSavedRule(userId: string, id: string): Promise<MailRulePreview> {
      const rule = await findRule(userId, id);
      if (!rule) throw new AppError("not_found", "The mail rule was not found.");
      return buildRulePreview(userId, storedRulePreviewInput(rule), rule);
    },

    async activateRule(
      id: string,
      input: ActivateMailRuleInput,
      context: MutationContext,
    ): Promise<{ preview: MailRulePreview; rule: MailRule }> {
      await requireWorkspaceExecution(db, context.principal, "mail", now());
      const existing = await findRule(context.principal.userId, id);
      if (!existing) throw new AppError("not_found", "The mail rule was not found.");
      if (existing.version !== input.expectedVersion) {
        throw new AppError("conflict", "The mail rule changed since it was reviewed.", {
          currentVersion: existing.version,
        });
      }
      const previewAgeMs = now().getTime() - new Date(input.expectedPreviewedAt).getTime();
      if (previewAgeMs < -60_000 || previewAgeMs > 15 * 60_000) {
        throw new AppError(
          "conflict",
          "The Mail rule review expired. Review the current bounded sample before activation.",
          { currentVersion: existing.version },
        );
      }
      const resolved = resolveStoredMailRule({
        action: existing.legacyAction,
        actions: existing.actions,
        condition: existing.condition,
        enabled: existing.enabled,
        policy: existing.policy,
        query: existing.legacyQuery,
      });
      if (
        resolved.actions.some((action) => action.type === "trash") &&
        resolved.actions.length > 1
      ) {
        throw new AppError(
          "invalid_request",
          "A recoverable Trash rule must use Trash as its only action so the provider effect has one unambiguous recovery path.",
        );
      }
      if (existing.enabled && resolved.policy === "approved_rule") {
        throw new AppError("invalid_request", "The Mail rule is already active.");
      }
      if (!existing.profileId) {
        throw new AppError(
          "invalid_request",
          "Link an active Mail profile before activating this rule.",
        );
      }
      if (
        existing.sourceAccountIds.length === 0 ||
        new Set(existing.sourceAccountIds).size !== existing.sourceAccountIds.length
      ) {
        throw new AppError(
          "invalid_request",
          "Select one or more explicit Mail account sources before activation.",
        );
      }
      const profile = (
        await db
          .select()
          .from(domainProfiles)
          .where(
            and(
              eq(domainProfiles.id, existing.profileId),
              eq(domainProfiles.userId, context.principal.userId),
              eq(domainProfiles.domain, "mail"),
            ),
          )
          .limit(1)
      )[0];
      if (!profile) throw new AppError("not_found", "The mail profile was not found.");
      if (profile.status !== "active") {
        throw new AppError(
          "invalid_request",
          "Activate the linked Mail profile before activating this rule.",
        );
      }
      const profileSourceIds = new Set(profile.sourceContexts.map((source) => source.sourceId));
      if (existing.sourceAccountIds.some((sourceId) => !profileSourceIds.has(sourceId))) {
        throw new AppError(
          "invalid_request",
          "Every rule source must have an explicit meaning in the linked Mail profile.",
        );
      }
      const executableSources = await db
        .select({ id: calendarAccounts.id, provider: calendarAccounts.provider })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.userId, context.principal.userId),
            eq(calendarAccounts.mailEnabled, true),
            inArray(calendarAccounts.id, existing.sourceAccountIds),
          ),
        );
      if (
        executableSources.length !== existing.sourceAccountIds.length ||
        executableSources.some((source) => source.provider !== "google")
      ) {
        throw new AppError(
          "invalid_request",
          "Automatic Mail rules currently require explicit Google Mail sources.",
        );
      }
      const parsedPreferences = mailProfilePreferencesSchema.safeParse(profile.preferences);
      if (!parsedPreferences.success) {
        throw new AppError(
          "invalid_request",
          "Review and save valid Mail retention preferences before activating this rule.",
        );
      }
      if (!mailRuleActionsMatchRetentionPreferences(resolved.actions, parsedPreferences.data)) {
        throw new AppError(
          "invalid_request",
          "The active Mail profile does not authorize this retention action and timing.",
        );
      }
      const updated = await db.transaction(async (transaction) => {
        await requireWorkspaceExecution(transaction, context.principal, "mail", now());
        const lockedSources = await transaction
          .select({
            id: calendarAccounts.id,
            mailEnabled: calendarAccounts.mailEnabled,
            provider: calendarAccounts.provider,
          })
          .from(calendarAccounts)
          .where(
            and(
              eq(calendarAccounts.userId, context.principal.userId),
              inArray(calendarAccounts.id, existing.sourceAccountIds),
            ),
          )
          .orderBy(asc(calendarAccounts.id))
          .for("share");
        if (
          lockedSources.length !== existing.sourceAccountIds.length ||
          lockedSources.some((source) => !source.mailEnabled || source.provider !== "google")
        ) {
          throw new AppError(
            "conflict",
            "A Mail source changed while the rule was being activated. Review the current setup before retrying.",
          );
        }
        const [lockedProfile] = await transaction
          .select()
          .from(domainProfiles)
          .where(
            and(
              eq(domainProfiles.id, profile.id),
              eq(domainProfiles.userId, context.principal.userId),
              eq(domainProfiles.domain, "mail"),
            ),
          )
          .for("share")
          .limit(1);
        if (lockedProfile?.status !== "active" || lockedProfile.version !== profile.version) {
          throw new AppError(
            "conflict",
            "The Mail profile changed while the rule was being activated. Review the current setup before retrying.",
          );
        }
        if (
          existing.sourceAccountIds.some(
            (sourceId) =>
              !lockedProfile.sourceContexts.some(
                (sourceContext) => sourceContext.sourceId === sourceId,
              ),
          )
        ) {
          throw new AppError(
            "conflict",
            "A rule source no longer has an explicit meaning in the Mail profile.",
          );
        }
        const lockedPreferences = mailProfilePreferencesSchema.safeParse(lockedProfile.preferences);
        if (!lockedPreferences.success) {
          throw new AppError(
            "conflict",
            "The Mail profile retention preferences changed and require review.",
          );
        }
        const [lockedRule] = await transaction
          .select()
          .from(mailRules)
          .where(
            and(
              eq(mailRules.id, id),
              eq(mailRules.userId, context.principal.userId),
              eq(mailRules.version, existing.version),
            ),
          )
          .for("update")
          .limit(1);
        if (!lockedRule) {
          throw new AppError("conflict", "The mail rule changed while it was being activated.");
        }
        const lockedResolved = resolveStoredMailRule({
          action: lockedRule.legacyAction,
          actions: lockedRule.actions,
          condition: lockedRule.condition,
          enabled: lockedRule.enabled,
          policy: lockedRule.policy,
          query: lockedRule.legacyQuery,
        });
        if (
          !mailRuleActionsMatchRetentionPreferences(lockedResolved.actions, lockedPreferences.data)
        ) {
          throw new AppError(
            "conflict",
            "The Mail profile no longer authorizes this delayed retention action and number of days.",
          );
        }
        if (lockedRule.enabled) {
          throw new AppError("conflict", "The mail rule changed while it was being activated.");
        }
        const labelIds = lockedResolved.actions.flatMap((action) =>
          action.type === "add_label" && action.mailboxId ? [action.mailboxId] : [],
        );
        if (labelIds.length > 0) {
          const destinations = await transaction
            .select({ accountId: mailboxes.accountId, id: mailboxes.id, role: mailboxes.role })
            .from(mailboxes)
            .where(
              and(
                eq(mailboxes.userId, context.principal.userId),
                isNull(mailboxes.deletedAt),
                inArray(mailboxes.id, labelIds),
              ),
            )
            .orderBy(asc(mailboxes.id))
            .for("share");
          if (
            destinations.length !== new Set(labelIds).size ||
            destinations.some((destination) => destination.role !== "custom") ||
            existing.sourceAccountIds.length !== 1 ||
            destinations.some(
              (destination) => destination.accountId !== existing.sourceAccountIds[0],
            )
          ) {
            throw new AppError(
              "conflict",
              "A Mail label destination changed while the rule was being activated. Review the current rule before retrying.",
            );
          }
        }
        const preview = await buildRulePreview(
          context.principal.userId,
          storedRulePreviewInput(lockedRule),
          lockedRule,
          transaction,
          true,
        );
        const expectedIds = [...new Set(input.expectedCandidateIds)].sort();
        const currentIds = preview.candidates.map((candidate) => candidate.id).sort();
        if (
          !fingerprintsMatch(
            previewFingerprint(preview, input.expectedPreviewedAt),
            input.expectedPreviewFingerprint,
          ) ||
          expectedIds.length !== input.expectedCandidateIds.length ||
          expectedIds.length !== currentIds.length ||
          expectedIds.some((candidateId, index) => candidateId !== currentIds[index])
        ) {
          throw new AppError(
            "conflict",
            "The exact Mail rule preview changed. Review the current candidates before activation.",
            { currentPreviewFingerprint: preview.fingerprint, currentVersion: existing.version },
          );
        }
        const [rule] = await transaction
          .update(mailRules)
          .set({
            enabled: true,
            policy: "approved_rule",
            updatedAt: now(),
            version: existing.version + 1,
          })
          .where(and(eq(mailRules.id, id), eq(mailRules.version, existing.version)))
          .returning();
        if (!rule) {
          throw new AppError("conflict", "The mail rule changed while it was being activated.");
        }
        if (currentIds.length > 0) {
          const candidateThreads = await transaction
            .select()
            .from(mailThreads)
            .where(
              and(
                eq(mailThreads.userId, context.principal.userId),
                isNull(mailThreads.deletedAt),
                inArray(mailThreads.id, currentIds),
              ),
            )
            .orderBy(asc(mailThreads.id))
            .for("share");
          await enqueueDurableMailRuleWork(transaction, {
            actions: lockedResolved.actions,
            profileId: lockedProfile.id,
            profileVersion: lockedProfile.version,
            ruleId: rule.id,
            ruleVersion: rule.version,
            threads: candidateThreads,
            userId: context.principal.userId,
          });
        }
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "mail.rule.activated",
            after: auditMailRuleMetadata(rule, mailRuleChangedFields(lockedRule, rule)),
            before: auditMailRuleMetadata(lockedRule, mailRuleChangedFields(lockedRule, rule)),
            entityId: rule.id,
            entityType: "mail_rule",
            ...context,
          }),
        );
        return { preview, rule };
      });
      return { preview: updated.preview, rule: serializeMailRule(updated.rule) };
    },

    async updateRule(
      id: string,
      input: MailRuleUpdateRequest,
      context: MutationContext,
    ): Promise<MailRule> {
      const [existing] = await db
        .select()
        .from(mailRules)
        .where(and(eq(mailRules.id, id), eq(mailRules.userId, context.principal.userId)))
        .limit(1);
      if (!existing) throw new AppError("not_found", "The mail rule was not found.");
      if (existing.version !== input.expectedVersion) {
        throw new AppError("conflict", "The mail rule changed since it was loaded.", {
          currentVersion: existing.version,
        });
      }
      const resolvedExisting = resolveStoredMailRule({
        action: existing.legacyAction,
        actions: existing.actions,
        condition: existing.condition,
        enabled: existing.enabled,
        policy: existing.policy,
        query: existing.legacyQuery,
      });
      if (input.policy !== undefined && input.policy !== "preview") {
        throw new AppError(
          "invalid_request",
          "Mail rules remain in preview policy until a fresh signed-in review promotes them to approved_rule.",
        );
      }
      if (input.enabled === true) {
        throw new AppError(
          "invalid_request",
          "Only a fresh signed-in review can activate a Mail rule.",
        );
      }
      const changesMatchingBehavior =
        input.actions !== undefined ||
        input.condition !== undefined ||
        input.confidenceThreshold !== undefined ||
        input.profileId !== undefined ||
        input.sourceIds !== undefined;
      if (
        existing.enabled &&
        resolvedExisting.policy === "approved_rule" &&
        changesMatchingBehavior
      ) {
        throw new AppError(
          "invalid_request",
          "Pause the active mail rule before changing its matching behavior.",
        );
      }
      const demoteApproval =
        resolvedExisting.policy === "approved_rule" &&
        (input.enabled === false || changesMatchingBehavior);
      const nextReferences = {
        actions: input.actions ?? resolvedExisting.actions,
        profileId: input.profileId === undefined ? existing.profileId : input.profileId,
        sourceIds: input.sourceIds ?? existing.sourceAccountIds,
      };
      const {
        confidenceThreshold,
        expectedVersion: _expectedVersion,
        sourceIds,
        ...changes
      } = input;
      const updatedAt = now();
      const updated = await db.transaction(async (transaction) => {
        await validateRuleReferences(transaction, context.principal.userId, nextReferences, true);
        const [lockedExisting] = await transaction
          .select()
          .from(mailRules)
          .where(
            and(
              eq(mailRules.id, id),
              eq(mailRules.userId, context.principal.userId),
              eq(mailRules.version, existing.version),
            ),
          )
          .for("update")
          .limit(1);
        if (!lockedExisting) {
          throw new AppError("conflict", "The mail rule changed while it was being saved.");
        }
        const [rule] = await transaction
          .update(mailRules)
          .set({
            ...changes,
            ...(demoteApproval ? { policy: "preview" as const } : {}),
            ...(confidenceThreshold === undefined
              ? {}
              : {
                  confidenceThreshold: null,
                }),
            ...(sourceIds === undefined ? {} : { sourceAccountIds: sourceIds }),
            updatedAt,
            version: existing.version + 1,
          })
          .where(and(eq(mailRules.id, id), eq(mailRules.version, existing.version)))
          .returning();
        if (!rule) {
          throw new AppError("conflict", "The mail rule changed while it was being saved.");
        }
        await transaction.insert(auditEvents).values(
          auditValues({
            action: "mail.rule.updated",
            after: auditMailRuleMetadata(rule, mailRuleChangedFields(lockedExisting, rule)),
            before: auditMailRuleMetadata(
              lockedExisting,
              mailRuleChangedFields(lockedExisting, rule),
            ),
            entityId: rule.id,
            entityType: "mail_rule",
            ...context,
          }),
        );
        return rule;
      });
      return serializeMailRule(updated);
    },
    async getThread(userId: string, id: string): Promise<MailThread> {
      const [record] = await db
        .select()
        .from(mailThreads)
        .where(
          and(
            eq(mailThreads.id, id),
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
          ),
        )
        .limit(1);
      if (!record) throw new AppError("not_found", "The mail conversation was not found.");
      return serializeMailThread(record, await mailboxMap(userId));
    },

    async downloadAttachment(
      userId: string,
      messageId: string,
      attachmentId: string,
      signal?: AbortSignal,
    ) {
      signal?.throwIfAborted();
      const [record] = await db
        .select({ message: mailMessages, accountId: mailThreads.accountId })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
        .where(
          and(
            eq(mailMessages.id, messageId),
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
          ),
        )
        .limit(1);
      const attachment = record?.message.attachments.find((file) => file.id === attachmentId);
      if (!record || !attachment) throw new AppError("not_found", "The attachment was not found.");
      if (attachment.projectionIssue || (attachment.size ?? 0) > 10 * 1024 * 1024)
        throw new AppError(
          "invalid_request",
          "This attachment is too large to download here. Open it in your mail provider.",
        );
      if (!gateway.downloadAttachment)
        throw new AppError(
          "service_unavailable",
          "Attachment downloads are unavailable for this connection.",
        );
      signal?.throwIfAborted();
      const bytes = await gateway.downloadAttachment(
        userId,
        record.accountId,
        record.message.remoteMessageId,
        attachment,
        signal,
      );
      if (bytes.length > 10 * 1024 * 1024)
        throw new AppError("invalid_request", "This attachment exceeds the 10 MB download limit.");
      return {
        filename: (attachment.filename || "attachment").replace(/[/\\\p{Cc}]/gu, "_"),
        contentType: attachment.contentType,
        data: Buffer.from(bytes).toString("base64"),
        size: bytes.length,
      };
    },
    async listMessages(
      userId: string,
      threadId: string,
      rich = false,
      agentRead = false,
    ): Promise<MailMessage[]> {
      const records = await db
        .select({
          ...getTableColumns(mailMessages),
          accountId: mailThreads.accountId,
          remoteThreadId: mailThreads.remoteThreadId,
          bodyHtml: rich ? mailMessages.bodyHtml : sql<null>`null`,
        })
        .from(mailMessages)
        .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
        .where(
          and(
            eq(mailThreads.id, threadId),
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
          ),
        )
        .orderBy(mailMessages.receivedAt, mailMessages.id);
      if (records.length === 0) {
        const [thread] = await db
          .select({ id: mailThreads.id })
          .from(mailThreads)
          .where(and(eq(mailThreads.id, threadId), eq(mailThreads.userId, userId)))
          .limit(1);
        if (!thread) throw new AppError("not_found", "The mail conversation was not found.");
      }
      const first = records[0];
      const missing = rich ? records.filter((m) => m.bodyHtml === null) : [];
      if (first && missing.length && gateway.readOriginalBodies) {
        // Older imports stored only the text alternative. A provider outage still permits reading it.
        const bodies = await gateway
          .readOriginalBodies(userId, first.accountId, first.remoteThreadId)
          .catch(() => null);
        if (bodies) {
          await db.transaction(async (tx) => {
            for (const message of missing) {
              const original = bodies.get(message.remoteMessageId);
              if (original === undefined) continue;
              await tx
                .update(mailMessages)
                .set({ bodyHtml: original })
                .where(and(eq(mailMessages.id, message.id), isNull(mailMessages.bodyHtml)));
              message.bodyHtml = original;
            }
          });
        }
      }
      if (agentRead && first) {
        await db
          .update(mailThreads)
          .set({ agentSeenAt: sql`now()` })
          .where(
            and(
              eq(mailThreads.userId, userId),
              eq(mailThreads.id, threadId),
              isNull(mailThreads.deletedAt),
            ),
          );
      }
      const messages: MailMessage[] = records.map((message) => ({
        attachments: message.attachments,
        bodyText: message.bodyText,
        cc: message.cc,
        from: message.from,
        id: message.id,
        messageId: message.messageId,
        receivedAt: message.receivedAt.toISOString(),
        references: message.references,
        replyTo: message.replyTo,
        threadId: message.threadId,
        to: message.to,
      }));
      if (rich) {
        // Preserve the plain alternative for every message. Spend the remaining mobile
        // response budget on the newest rich bodies, including their JSON escaping.
        let remaining = 2_000_000 - JSON.stringify({ messages }).length;
        for (let i = messages.length - 1; i >= 0; i--) {
          const html = records[i]?.bodyHtml;
          const message = messages[i];
          if (!html || !message) continue;
          const cost = ',"bodyHtml":'.length + JSON.stringify(html).length;
          if (cost <= remaining) {
            message.bodyHtml = html;
            remaining -= cost;
          }
        }
      }
      return messages;
    },

    async listMailboxes(userId: string): Promise<Mailbox[]> {
      const records = await db
        .select({ mailbox: mailboxes })
        .from(mailboxes)
        .innerJoin(
          calendarAccounts,
          and(eq(calendarAccounts.id, mailboxes.accountId), eq(calendarAccounts.mailEnabled, true)),
        )
        .where(and(eq(mailboxes.userId, userId), isNull(mailboxes.deletedAt)))
        .orderBy(mailboxes.accountId, mailboxes.role, mailboxes.name);
      return countedMailboxes(
        userId,
        records.map(({ mailbox }) => mailbox),
      );
    },

    async navigationCounts(userId: string, accountIds?: string[]) {
      const scopes = {
        all: { mailboxRole: "inbox" },
        unread: { unread: true },
        starred: { starred: true },
        snoozed: { snoozed: true },
        sent: { mailboxRole: "sent" },
      } as const;
      const entries = await Promise.all(
        Object.entries(scopes).map(async ([scope, filter]) => {
          const conditions = await threadConditions(userId, {
            ...filter,
            ...(accountIds?.length ? { accountIds } : {}),
            limit: 1,
          });
          const [result] = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(mailThreads)
            .where(and(...conditions));
          return [scope, result?.count ?? 0] as const;
        }),
      );
      const [drafts] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(mailDrafts)
        .where(and(eq(mailDrafts.userId, userId), sql`${mailDrafts.sendStatus} <> 'sent'`));
      return {
        ...Object.fromEntries(entries),
        drafts: drafts?.count ?? 0,
      } as import("@personal-os/domain").MailNavigationCounts;
    },

    async listThreads(
      userId: string,
      query: MailListQuery,
      cursor?: MailSummaryCursor,
    ): Promise<MailThread[]> {
      const search = query.query ? mailSearchSql(userId, query.query, query.accountIds) : undefined;
      // The unified Inbox's Waiting search follows the same live conversations as
      // its status line, including Sent and archived mail. Explicit folders still
      // narrow the search. The normal Inbox continues to suppress managed waits.
      const allWaiting =
        search?.reply === "waiting" &&
        query.mailboxRole === "inbox" &&
        query.rules === "sorted" &&
        !query.mailboxId &&
        !query.listId;
      const conditions = await threadConditions(
        userId,
        allWaiting ? { ...query, mailboxRole: undefined } : query,
      );
      if (search) conditions.push(search.accountScope);
      if (search?.reply) {
        const views = await ruleViews(userId, now(), query.accountIds, query.snoozed);
        conditions.push(...(search.reply === "needed" ? views.needReply : views.waiting));
      }
      if (cursor?.beforeReceivedAt && cursor.beforeId) {
        // Row comparison mirrors the (receivedAt, id) ordering, so equal timestamps never skip.
        // The cursor is an ISO string with millisecond precision. That is exact because every
        // receivedAt is written from a JavaScript Date, which carries no finer precision; a
        // writer storing microseconds would need the cursor to carry them too.
        conditions.push(
          sql`(${mailThreads.receivedAt}, ${mailThreads.id}) < (${new Date(cursor.beforeReceivedAt)}, ${cursor.beforeId})`,
        );
      }
      const read = (executor: Pick<Database, "select">, where: SQL | undefined) =>
        executor
          .select({
            thread: mailThreads,
            match: search?.match ?? sql<null>`null`,
          })
          .from(mailThreads)
          .where(where)
          .orderBy(desc(mailThreads.receivedAt), desc(mailThreads.id))
          .limit(query.limit);
      // PostgreSQL doesn't count the work of unpacking a message, so it reads every body before the
      // folder. CASE fixes the order: only a conversation that passes everything else is read.
      const passing = search?.matching
        ? sql`case when ${and(...conditions)} then ${search.matching} else false end`
        : and(...conditions);
      const inOrder = and(eq(mailThreads.userId, userId), passing);
      const candidates = search?.candidates;
      const newestMs =
        query.mailboxRole === "inbox" && !allWaiting ? MAIL_SEARCH_INBOX_MS : MAIL_SEARCH_NEWEST_MS;
      const within = (timeoutMs: number, where: SQL | undefined, lookUp: boolean) =>
        db
          .transaction(async (tx) => {
            await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${timeoutMs}ms'`));
            if (lookUp) {
              // For the same reason it would rather read every message than ask the index.
              await tx.execute(sql`SET LOCAL enable_seqscan = off`);
              await tx.execute(sql`SET LOCAL work_mem = '32MB'`);
            }
            return read(tx, where);
          })
          .catch((error: unknown) => {
            if (!timedOut(error)) throw error;
            return null;
          });
      // The newest conversations soon hold a page of a common word, and the index soon finds a rare
      // one. What neither finds in time is a common word in a folder with little mail.
      const records =
        (candidates &&
          ((await within(newestMs, inOrder, false)) ??
            (await within(MAIL_SEARCH_LOOKUP_MS, and(candidates, inOrder), true)))) ??
        (await read(db, inOrder));
      const ids = await mailboxMap(userId);
      const threads = records.map(({ thread, match }) => ({
        ...serializeMailThread(thread, ids),
        ...(match ? { match } : {}),
      }));
      if (!query.snoozed || !threads.length) return threads;
      // The Snoozed list says when each conversation returns.
      const snoozes = await db
        .select({ threadId: mailSnoozes.threadId, until: mailSnoozes.until })
        .from(mailSnoozes)
        .where(
          and(
            eq(mailSnoozes.userId, userId),
            inArray(
              mailSnoozes.threadId,
              threads.map((thread) => thread.id),
            ),
          ),
        );
      const until = new Map(snoozes.map((snooze) => [snooze.threadId, snooze.until]));
      return threads.map((thread) => {
        const wake = until.get(thread.id);
        return wake ? { ...thread, snoozedUntil: wake.toISOString() } : thread;
      });
    },

    async bulkUpdateThreads(
      input: BulkUpdateMailInput,
      context: MutationContext,
    ): Promise<BulkUpdateMailResult> {
      const settled: PromiseSettledResult<MailThread>[] = new Array(input.items.length);
      const currentMailboxIds = await mailboxMap(context.principal.userId);
      let nextIndex = 0;
      const worker = async () => {
        while (nextIndex < input.items.length) {
          const index = nextIndex++;
          const item = input.items[index] as (typeof input.items)[number];
          try {
            settled[index] = {
              status: "fulfilled",
              value: await applyThreadUpdate(
                context.principal.userId,
                item.id,
                {
                  expectedUpdatedAt: item.expectedUpdatedAt,
                  starred: input.starred,
                  unread: input.unread,
                },
                context.principal,
                context.requestId,
                currentMailboxIds,
              ),
            };
          } catch (error) {
            settled[index] = { reason: error, status: "rejected" };
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(2, input.items.length) }, () => worker()));
      const updatedIds = input.items.flatMap((item, index) =>
        settled[index]?.status === "fulfilled" ? [item.id] : [],
      );
      const failures = input.items.flatMap((item, index) => {
        const outcome = settled[index];
        if (outcome?.status !== "rejected") return [];
        const error = outcome.reason;
        return [
          {
            error:
              error instanceof AppError
                ? {
                    code: error.code,
                    details: error.details ?? null,
                    message: error.message,
                    status: error.status,
                  }
                : {
                    code: "service_unavailable",
                    details: null,
                    message: "The provider Mail update failed.",
                    status: 503,
                  },
            id: item.id,
          },
        ];
      });
      return {
        failedCount: failures.length,
        failures,
        updatedCount: updatedIds.length,
        updatedIds,
      };
    },

    async updateThread(
      userId: string,
      id: string,
      input: UpdateMailThreadInput,
      principal: { actorId: string; actorType: "agent" | "user" },
      requestId: string,
    ): Promise<MailThread> {
      return applyThreadUpdate(userId, id, input, principal, requestId);
    },
  };
}

function draftNeedsSentMailReconciliation(
  accountId: string,
  draftId: string,
  reason: "ambiguous_send" | "stale_claim",
): AppError {
  return new AppError(
    "conflict",
    "nohmi cannot prove whether this draft was accepted by the provider. Inspect the provider's Sent Mail before any retry, then reconcile the draft in nohmi.",
    {
      accountId,
      draftId,
      partialEffect: true,
      reason,
      repairAction: "verify_sent_mail_then_reconcile_draft",
      userAction:
        "Inspect the provider's Sent Mail before any retry. Then mark the draft as sent or not sent in nohmi Mail.",
      userActionDestination: "Provider Sent Mail; then nohmi Mail",
      userActionRequired: true,
    },
  );
}

function draftEarlierSendMayStillComplete(
  accountId: string,
  draftId: string,
  releasedClaimedAt: Date,
): AppError {
  const retryAfter = new Date(
    releasedClaimedAt.getTime() + MAIL_DRAFT_SEND_IN_FLIGHT_WINDOW_MS,
  ).toISOString();
  return new AppError(
    "conflict",
    "An earlier send of this draft was recorded as not sent, but it may still reach the provider. Nothing was sent. Check Sent Mail again after the earlier send can no longer complete.",
    {
      accountId,
      draftId,
      partialEffect: false,
      reason: "earlier_send_may_still_complete",
      retryAfter,
      retrySafe: false,
      userAction: "Check the provider's Sent Mail again before sending this draft.",
      userActionDestination: "Provider Sent Mail; then nohmi Mail",
      userActionRequired: true,
    },
  );
}

function draftSendClaimOwnershipLost(
  accountId: string,
  draftId: string,
  providerEffectPossible: boolean,
): AppError {
  return new AppError(
    "conflict",
    providerEffectPossible
      ? "This send no longer owns the draft claim, and the provider may have accepted the message. Inspect Sent Mail and the draft's current nohmi state before any retry."
      : "This send no longer owns the draft claim. Do not retry while another draft send or reconciliation is current.",
    {
      accountId,
      claimOwnershipLost: true,
      draftReconciliationStatePersisted: false,
      draftId,
      partialEffect: providerEffectPossible,
      repairAction: providerEffectPossible
        ? "verify_sent_mail_then_reconcile_draft"
        : "review_current_draft_state",
      userAction: providerEffectPossible
        ? "Inspect the provider's Sent Mail and the draft's current nohmi state before any retry."
        : "Review the draft's current state in nohmi Mail before taking another action.",
      userActionDestination: providerEffectPossible
        ? "Provider Sent Mail; then nohmi Mail"
        : "nohmi Mail",
      userActionRequired: true,
    },
  );
}

function draftClaimReleaseFailed(accountId: string, draftId: string): AppError {
  return new AppError(
    "service_unavailable",
    "The provider rejected the message before accepting it, but nohmi could not safely release the draft claim. The message was not sent; review the current draft state before retrying.",
    {
      accountId,
      draftClaimReleasePersisted: false,
      draftId,
      partialEffect: false,
      providerAcceptance: "rejected",
      repairAction: "review_current_draft_state",
      retrySafe: false,
      userAction: "Review the draft's current state in nohmi Mail before retrying.",
      userActionDestination: "nohmi Mail",
      userActionRequired: true,
    },
  );
}

function draftProviderPartialEffectError({
  accountId,
  cause,
  credentialsPersisted,
  draftId,
  draftReconciliationStatePersisted,
  remoteThreadId,
  threadId,
}: {
  accountId: string;
  cause: unknown;
  credentialsPersisted: boolean;
  draftId: string;
  draftReconciliationStatePersisted: boolean;
  remoteThreadId?: string;
  threadId?: string;
}): AppError {
  const base = mailProviderPartialEffectError({
    accountId,
    cause,
    credentialsPersisted,
    draftId,
    operation: "send",
    ...(remoteThreadId ? { remoteThreadId } : {}),
    ...(threadId ? { threadId } : {}),
  });
  return new AppError(base.code, base.message, {
    ...(base.details as Record<string, unknown>),
    draftId,
    draftReconciliationStatePersisted,
    repairAction: "verify_sent_mail_then_reconcile_draft",
    userAction:
      "Inspect the provider's Sent Mail before any retry. Then use the recovery panel in nohmi Mail to mark the draft as sent or not sent.",
    userActionDestination: "Provider Sent Mail; then nohmi Mail",
    userActionRequired: true,
  });
}

/** Digest of the create request's content, without the identity itself. */
function draftCreateFingerprint(values: {
  accountId: string;
  body: string;
  cc: MailDraft["cc"];
  subject: string;
  threadId: string | null;
  to: MailDraft["to"];
}): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        values.accountId,
        values.threadId,
        values.subject,
        values.body,
        values.to.map((address) => [address.address, address.name ?? null]),
        values.cc.map((address) => [address.address, address.name ?? null]),
      ]),
    )
    .digest("base64url");
}

/** Revisions never repeat, even if the clock stands still or a released claim arrives late.
 * Use the row at write time. Delivery and timeout timestamps keep the real event time. */
function nextDraftRevision(at: Date) {
  return sql<Date>`greatest(date_trunc('milliseconds', ${mailDrafts.updatedAt}) + interval '1 millisecond', ${at.toISOString()}::timestamptz)`;
}

async function transitionOwnedDraftClaim(
  db: Database,
  draftId: string,
  userId: string,
  claimId: string,
  at: Date,
  status: "draft" | "reconcile",
): Promise<"failed" | "lost" | "updated"> {
  try {
    const [transitioned] = await db
      .update(mailDrafts)
      .set({
        ...(status === "draft" ? { sendClaimedAt: null, sendClaimId: null } : {}),
        sendStatus: status,
        updatedAt: nextDraftRevision(at),
      })
      .where(
        and(
          eq(mailDrafts.id, draftId),
          eq(mailDrafts.userId, userId),
          eq(mailDrafts.sendClaimId, claimId),
          eq(mailDrafts.sendStatus, "sending"),
          isNull(mailDrafts.sentAt),
        ),
      )
      .returning({ id: mailDrafts.id });
    return transitioned ? "updated" : "lost";
  } catch {
    return "failed";
  }
}

function serializeMailDraft(row: typeof mailDrafts.$inferSelect, listedAt: Date): MailDraft {
  const staleSending =
    row.sendStatus === "sending" &&
    row.sendClaimedAt !== null &&
    row.sendClaimedAt.getTime() <= listedAt.getTime() - MAIL_DRAFT_SEND_CLAIM_TIMEOUT_MS;
  return {
    accountId: row.accountId,
    body: row.body,
    cc: row.cc,
    createdAt: row.createdAt.toISOString(),
    id: row.id,
    reconciliationState:
      row.sendStatus === "reconcile" || staleSending
        ? "sent_mail_review_required"
        : row.sendStatus === "sending"
          ? "in_progress"
          : "none",
    sendClaimedAt: row.sendClaimedAt?.toISOString() ?? null,
    sendStatus: row.sendStatus,
    sentAt: row.sentAt?.toISOString() ?? null,
    subject: row.subject,
    threadId: row.threadId,
    to: row.to,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function serializeMailRule(row: typeof mailRules.$inferSelect): MailRule {
  const resolved = resolveStoredMailRule({
    action: row.legacyAction,
    actions: row.actions,
    condition: row.condition,
    enabled: row.enabled,
    policy: row.policy,
    query: row.legacyQuery,
  });
  return {
    actions: resolved.actions,
    condition: resolved.condition,
    ...(row.declinedVersion ? { declinedVersion: row.declinedVersion } : {}),
    confidenceThreshold: null,
    createdAt: row.createdAt.toISOString(),
    description: row.description,
    domain: "mail",
    enabled: row.enabled,
    id: row.id,
    name: row.name,
    policy: resolved.policy,
    profileId: row.profileId,
    sourceIds: row.sourceAccountIds,
    updatedAt: row.updatedAt.toISOString(),
    version: row.version,
  };
}
