import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  auditEvents,
  calendarAccounts,
  type Database,
  mailboxes,
  mailDrafts,
  mailMessages,
  mailReviews,
  mailSnoozes,
  mailThreads,
  managedMailDecisions,
  managedMailDismissals,
  managedMailLinks,
  managedMailLists,
  managedMailProfiles,
  managedMailSendReceipts,
  managedMailStatuses,
  tasksAgentItems,
  users,
} from "@personal-os/database";
import type {
  createManagedMailListSchema,
  ManagedMailDecision,
  ManagedMailList,
  ManagedMailProfile,
  ManagedMailState,
  PublishMailStatus,
  sendManagedMailDecisionSchema,
  updateManagedMailDecisionSchema,
  updateManagedMailListSchema,
  updateManagedMailProfileSchema,
  upsertManagedMailDecisionSchema,
} from "@personal-os/domain";
import {
  type ChangeMailView,
  featureAccessPolicies,
  MAIL_VIEW_LIMIT,
  type ManagedMailCalibrationCandidate,
  managedMailAsk,
  managedMailMuteKey,
  managedMailProfileSchema,
  managedReplyText,
  normalizeManagedMailProfile,
  type SavedMailView,
  type SavedMailViews,
  savedMailViewsSchema,
  wouldFlagByRule,
} from "@personal-os/domain";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { auditValues } from "../audit.js";
import { sha256 } from "../digest.js";
import { AppError } from "../errors.js";
import { enqueueNativePushEvent } from "../notifications/native-push-service.js";
import type { Principal } from "../types.js";
import {
  type ConfirmedHumanReply,
  managedResponseRevisionSql,
  managedResponseSql,
} from "./follow-up.js";
import { syncManagedMailNotice } from "./managed-notices.js";
import { acceptOffer, checkOffer, withdrawOffer } from "./offer.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type List = typeof managedMailLists.$inferSelect;
type Stored = typeof managedMailDecisions.$inferSelect;
const defaults: ManagedMailProfile = {
  interrupt: "when_it_cant_wait",
  goal: "",
  instructions: "",
  setupComplete: false,
  calibration: [],
};
const starters = [
  {
    kind: "needs_action",
    title: "Needs action",
    description: "Conversations that need a decision or reply.",
  },
  {
    kind: "waiting",
    title: "Waiting for follow-up",
    description: "Conversations where someone owes you a response.",
  },
  {
    kind: "unsubscribe",
    title: "Unsubscribe from",
    description: "Subscriptions you may want to stop receiving.",
  },
] as const;
// A first read can show the same starter IDs a later authorized setup will
// insert. Existing accounts retain their original persisted list identities.
function starterLists(userId: string, updatedAt: Date): List[] {
  return starters.map((starter) => {
    const hash = sha256(`mail-starter:${userId}:${starter.kind}`);
    return {
      ...starter,
      userId,
      id: `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`,
      retention: "permanent",
      enabled: true,
      read: true,
      agentManaged: true,
      quietCategory: null,
      expiresAt: null,
      updatedAt,
    };
  });
}
function missing(): never {
  throw new AppError("not_found", "This managed Mail record could not be found.");
}
function stale(): never {
  throw new AppError("conflict", "Mail changed. Refresh the conversation and review it again.");
}
function quiet(category: ManagedMailDecision["category"]) {
  return ["delivery", "receipt", "promotion"].includes(category);
}
function replySubject(subject: string) {
  return /^re:/i.test(subject) ? subject : `Re: ${subject}`;
}
function muted(keys: string[], card: ManagedMailDecision) {
  return (
    !card.consequential && card.urgency !== "urgent" && keys.includes(managedMailMuteKey(card))
  );
}
function preference(key: string) {
  const [category, sender] = JSON.parse(key) as [ManagedMailDecision["category"], string];
  return {
    id: sha256(key),
    category,
    summary: `Keep routine ${category.replace("_", " ")} decisions from ${sender} out of my deck.`,
  };
}
const expiry = 30 * 24 * 60 * 60 * 1000;
async function getList(tx: Tx, userId: string, id: string) {
  const [list] = await tx
    .select()
    .from(managedMailLists)
    .where(and(eq(managedMailLists.userId, userId), eq(managedMailLists.id, id)));
  return list ?? missing();
}
function enabledAccount(userId: string) {
  return and(
    eq(calendarAccounts.id, mailThreads.accountId),
    eq(calendarAccounts.userId, userId),
    eq(calendarAccounts.mailEnabled, true),
  );
}
async function materialize(tx: Tx, userId: string, lists: List[]): Promise<ManagedMailList[]> {
  if (!lists.length) return [];
  const links = await tx
    .select({
      listId: managedMailLinks.listId,
      messageId: mailMessages.id,
      threadId: mailThreads.id,
      subject: mailThreads.subject,
      sender: sql<string>`${mailMessages.from}->>'address'`,
      receivedAt: mailMessages.receivedAt,
    })
    .from(managedMailLinks)
    .innerJoin(mailMessages, eq(mailMessages.id, managedMailLinks.messageId))
    .innerJoin(mailThreads, eq(mailThreads.id, mailMessages.threadId))
    .innerJoin(calendarAccounts, enabledAccount(userId))
    .where(
      and(
        inArray(
          managedMailLinks.listId,
          lists.map((l) => l.id),
        ),
        eq(mailThreads.userId, userId),
        isNull(mailThreads.deletedAt),
      ),
    )
    .orderBy(desc(mailMessages.receivedAt));
  return lists.map(({ userId: _owner, quietCategory: _classification, updatedAt, ...list }) => ({
    ...list,
    updatedAt: updatedAt.toISOString(),
    expiresAt: list.expiresAt?.toISOString() ?? null,
    messages: links
      .filter((l) => l.listId === list.id)
      .map(({ listId: _list, receivedAt, ...link }) => ({
        ...link,
        receivedAt: receivedAt.toISOString(),
      })),
  }));
}
async function source(tx: Tx, userId: string, threadId: string) {
  const [row] = await tx
    .select({ message: mailMessages, thread: mailThreads, email: calendarAccounts.email })
    .from(mailThreads)
    .innerJoin(
      calendarAccounts,
      and(
        eq(calendarAccounts.id, mailThreads.accountId),
        eq(calendarAccounts.userId, userId),
        eq(calendarAccounts.mailEnabled, true),
      ),
    )
    .innerJoin(mailMessages, eq(mailMessages.threadId, mailThreads.id))
    .where(
      and(
        eq(mailThreads.id, threadId),
        eq(mailThreads.userId, userId),
        isNull(mailThreads.deletedAt),
      ),
    )
    .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
    .limit(1)
    .for("share");
  if (!row) missing();
  const self = row.email?.toLowerCase();
  const to =
    row.message.from.address.toLowerCase() === self
      ? row.message.to
      : row.message.replyTo.length
        ? row.message.replyTo
        : [row.message.from];
  return { ...row, to: to.filter((address) => address.address.toLowerCase() !== self) };
}
async function decision(tx: Tx, userId: string, threadId: string) {
  const [row] = await tx
    .select({ row: managedMailDecisions })
    .from(managedMailDecisions)
    .innerJoin(
      mailThreads,
      and(
        eq(mailThreads.id, threadId),
        eq(mailThreads.userId, userId),
        isNull(mailThreads.deletedAt),
      ),
    )
    .innerJoin(calendarAccounts, enabledAccount(userId))
    .where(
      and(eq(managedMailDecisions.userId, userId), eq(managedMailDecisions.threadId, threadId)),
    )
    .for("update", { of: managedMailDecisions });
  return row?.row;
}
async function releaseDraft(tx: Tx, row: Stored) {
  if (!row.draftId) return;
  const [draft] = await tx
    .select()
    .from(mailDrafts)
    .where(eq(mailDrafts.id, row.draftId))
    .for("update");
  if (draft?.sendStatus === "sent" && row.card.state === "resolved") return;
  if (draft?.sendStatus !== "draft")
    throw new AppError(
      "conflict",
      "Review the existing send outcome before changing this decision.",
    );
  await tx
    .update(managedMailDecisions)
    .set({ draftId: null, draftRevision: null, sendVersion: null })
    .where(eq(managedMailDecisions.threadId, row.threadId));
  await tx.delete(mailDrafts).where(eq(mailDrafts.id, row.draftId));
}
type MutationContext = { principal: Principal; requestId: string };

export function createManagedMailService(
  db: Database,
  now: () => Date,
  confirmedReply?: (userId: string, threadId: string) => ConfirmedHumanReply | undefined,
) {
  const listUpdatedAt = () =>
    sql`greatest(date_trunc('milliseconds',${managedMailLists.updatedAt}) + interval '1 millisecond',${now().toISOString()}::timestamptz)`;
  async function classify(tx: Tx, userId: string, card: ManagedMailDecision, hide: boolean) {
    const passive = quiet(card.category) && !card.consequential;
    const waiting =
      card.category === "follow_up" &&
      card.expectedReplyAt &&
      Date.parse(card.expectedReplyAt) > now().getTime();
    let lists = await tx.select().from(managedMailLists).where(eq(managedMailLists.userId, userId));
    if (passive && !lists.some((list) => list.quietCategory === card.category)) {
      const titles: Record<string, string> = {
        delivery: "Deliveries",
        receipt: "Receipts",
        promotion: "Promotions",
      };
      const created = await tx
        .insert(managedMailLists)
        .values({
          userId,
          kind: "custom",
          title: titles[card.category] ?? card.category,
          description: "Routine conversations collected here by Mail.",
          quietCategory: card.category,
          enabled: true,
          retention: "30_days",
          expiresAt: new Date(now().getTime() + expiry),
          updatedAt: now(),
        })
        .returning();
      lists = [...lists, ...created];
    }
    const memberIds = tx
      .select({ id: mailMessages.id })
      .from(mailMessages)
      .where(eq(mailMessages.threadId, card.threadId));
    for (const list of lists) {
      if (!list.agentManaged) continue;
      if (list.kind !== "needs_action" && list.kind !== "waiting" && !list.quietCategory) continue;
      const keep =
        list.enabled &&
        (list.quietCategory
          ? passive && list.quietCategory === card.category
          : card.state !== "dismissed" &&
            card.state !== "resolved" &&
            !passive &&
            !hide &&
            (list.kind === "waiting" ? !!waiting : !waiting));
      const removed = await tx
        .delete(managedMailLinks)
        .where(
          and(
            eq(managedMailLinks.listId, list.id),
            inArray(managedMailLinks.messageId, memberIds),
            keep ? sql`${managedMailLinks.messageId}<>${card.sourceMessageId}` : undefined,
          ),
        )
        .returning();
      const added = keep
        ? await tx
            .insert(managedMailLinks)
            .values({ listId: list.id, messageId: card.sourceMessageId })
            .onConflictDoNothing()
            .returning()
        : [];
      if (added.length || removed.length)
        await tx
          .update(managedMailLists)
          .set({ updatedAt: listUpdatedAt(), read: false })
          .where(eq(managedMailLists.id, list.id));
    }
  }
  async function notify(tx: Tx, userId: string, card: ManagedMailDecision) {
    const [profile] = await tx
      .select()
      .from(managedMailProfiles)
      .where(eq(managedMailProfiles.userId, userId));
    await classify(tx, userId, card, profile ? muted(profile.mutedCategories, card) : false);
    if (profile && !muted(profile.mutedCategories, card))
      await syncManagedMailNotice(
        tx,
        userId,
        card,
        normalizeManagedMailProfile(profile.profile),
        now(),
      );
  }
  async function save(
    tx: Tx,
    row: Stored,
    patch: Partial<ManagedMailDecision>,
    clearDraft = false,
  ) {
    const card = { ...row.card, ...patch, version: row.card.version + 1 };
    await tx
      .update(managedMailDecisions)
      .set({
        card,
        ...(clearDraft ? { draftId: null, draftRevision: null, sendVersion: null } : {}),
      })
      .where(eq(managedMailDecisions.threadId, row.threadId));
    await notify(tx, row.userId, card);
    return card;
  }
  /** Who changed what, without any message content. Lets the person see what an agent did. */
  async function record(
    tx: Tx,
    by: MutationContext | undefined,
    action: string,
    entity: [type: string, id: string],
    after: Record<string, unknown> | null,
  ) {
    if (!by) return;
    const [entityType, entityId] = entity;
    await tx
      .insert(auditEvents)
      .values(auditValues({ ...by, action, after, before: null, entityId, entityType }));
  }

  async function owned<T>(
    userId: string,
    run: (tx: Tx, profile: typeof managedMailProfiles.$inferSelect) => Promise<T>,
    principal?: Principal,
  ) {
    return db.transaction(async (tx) => {
      if (
        principal?.actorType === "agent" &&
        (!principal.scopes.has("mail:write") || !principal.scopes.has("mail:read"))
      )
        throw new AppError("forbidden", "Managing Mail requires mail:read and mail:write access.");
      const created = await tx
        .insert(managedMailProfiles)
        .values({ userId, profile: defaults })
        .onConflictDoNothing()
        .returning({ id: managedMailProfiles.userId });
      const [stored] = await tx
        .select()
        .from(managedMailProfiles)
        .where(eq(managedMailProfiles.userId, userId))
        .for("update");
      if (!stored) missing();
      // Rows saved before the interrupt setting existed are read in the current shape.
      const profile = { ...stored, profile: normalizeManagedMailProfile(stored.profile) };
      if (created.length) await tx.insert(managedMailLists).values(starterLists(userId, now()));
      await tx
        .delete(managedMailLists)
        .where(
          and(
            eq(managedMailLists.userId, userId),
            eq(managedMailLists.kind, "custom"),
            lte(managedMailLists.expiresAt, now()),
          ),
        );
      return run(tx, profile);
    });
  }
  function sentCard(card: ManagedMailDecision, sentAt: Date | null): ManagedMailDecision {
    // Recovery may happen after the deadline. Only a follow-up already due
    // when this draft was sent consumes the original wait.
    const alreadyDue =
      card.category === "follow_up" &&
      card.expectedReplyAt &&
      sentAt &&
      Date.parse(card.expectedReplyAt) <= sentAt.getTime();
    return {
      ...card,
      state: "resolved",
      snoozedUntil: null,
      expectedReplyAt: alreadyDue ? null : card.expectedReplyAt,
      version: card.version + 1,
    };
  }
  async function settleSend(tx: Tx, row: Stored) {
    if (!row.draftId) stale();
    const [sent] = await tx
      .select({ at: mailDrafts.sentAt })
      .from(mailDrafts)
      .where(
        and(
          eq(mailDrafts.id, row.draftId),
          eq(mailDrafts.userId, row.userId),
          eq(mailDrafts.threadId, row.threadId),
          eq(mailDrafts.sendStatus, "sent"),
        ),
      );
    if (!sent || (row.card.expectedReplyAt && !sent.at)) stale();
    const card = await save(tx, row, sentCard(row.card, sent.at));
    if (sent.at)
      await enqueueNativePushEvent(tx, {
        userId: row.userId,
        sourceId: row.threadId,
        sourceType: "mail_reply",
        kind: "activity",
        sourceRevision: row.draftId,
        createdAt: sent.at,
      });
    if (card.expectedReplyAt) {
      const [waiting] = await tx
        .select()
        .from(managedMailLists)
        .where(
          and(
            eq(managedMailLists.userId, row.userId),
            eq(managedMailLists.kind, "waiting"),
            eq(managedMailLists.enabled, true),
            eq(managedMailLists.agentManaged, true),
          ),
        );
      if (waiting) {
        const linked = await tx
          .insert(managedMailLinks)
          .values({ listId: waiting.id, messageId: card.sourceMessageId })
          .onConflictDoNothing()
          .returning();
        if (linked.length)
          await tx
            .update(managedMailLists)
            .set({ updatedAt: listUpdatedAt(), read: false })
            .where(eq(managedMailLists.id, waiting.id));
      }
    }
    return card;
  }
  async function patterns(tx: Tx, userId: string) {
    const rows = await tx
      .select({ category: managedMailDismissals.category, sender: managedMailDismissals.sender })
      .from(managedMailDismissals)
      .innerJoin(
        mailThreads,
        and(
          eq(mailThreads.id, managedMailDismissals.threadId),
          eq(mailThreads.userId, userId),
          isNull(mailThreads.deletedAt),
        ),
      )
      .innerJoin(calendarAccounts, enabledAccount(userId))
      .where(
        and(
          eq(managedMailDismissals.userId, userId),
          sql`lower(${managedMailDismissals.sender}) is distinct from lower(${calendarAccounts.email})`,
        ),
      )
      .groupBy(managedMailDismissals.category, managedMailDismissals.sender)
      .having(sql`count(distinct ${managedMailDismissals.threadId})>=3`);
    return rows.map(({ category, sender }) => {
      const key = managedMailMuteKey({ category, sourceSender: sender });
      return { key, ...preference(key) };
    });
  }
  async function statusPage(tx: Database | Tx, userId: string, limit: number, before?: string) {
    const rows = await tx
      .select({ message: managedMailStatuses.message, writtenAt: managedMailStatuses.writtenAt })
      .from(managedMailStatuses)
      .where(
        and(
          eq(managedMailStatuses.userId, userId),
          before ? lt(managedMailStatuses.writtenAt, new Date(before)) : undefined,
        ),
      )
      .orderBy(desc(managedMailStatuses.writtenAt))
      .limit(limit);
    return rows.map((row) => ({ ...row, writtenAt: row.writtenAt.toISOString() }));
  }
  function readDecisions(tx: Tx, userId: string, id?: string) {
    return tx
      .select({
        record: managedMailDecisions,
        response: sql<
          string | null
        >`case when ${managedMailDecisions.card}->>'expectedReplyAt' is not null then ${managedResponseRevisionSql()} end`,
        laterUntil: mailSnoozes.until,
        sendStatus: mailDrafts.sendStatus,
        sentAt: mailDrafts.sentAt,
      })
      .from(managedMailDecisions)
      .innerJoin(
        mailThreads,
        and(eq(mailThreads.id, managedMailDecisions.threadId), isNull(mailThreads.deletedAt)),
      )
      .innerJoin(calendarAccounts, enabledAccount(userId))
      .leftJoin(
        mailDrafts,
        and(
          eq(managedMailDecisions.draftId, mailDrafts.id),
          eq(mailDrafts.accountId, mailThreads.accountId),
          eq(mailDrafts.threadId, mailThreads.id),
          eq(mailDrafts.userId, userId),
        ),
      )
      .leftJoin(
        mailSnoozes,
        and(eq(mailSnoozes.threadId, mailThreads.id), eq(mailSnoozes.userId, userId)),
      )
      .where(
        and(
          eq(managedMailDecisions.userId, userId),
          id ? eq(managedMailDecisions.threadId, id) : undefined,
        ),
      )
      .orderBy(desc(mailThreads.receivedAt));
  }
  type DecisionRead = Awaited<ReturnType<typeof readDecisions>>[number];

  // A read projects visibility without consuming a version or changing a list.
  // The owner action below rechecks this projection after locking the decision.
  function projected({
    record,
    sendStatus,
    sentAt,
    response,
    laterUntil,
  }: DecisionRead): ManagedMailDecision {
    let card = record.card;
    if (sendStatus === "sent" && card.state !== "resolved") card = sentCard(card, sentAt);
    if (laterUntil && laterUntil > now()) return card;
    if (
      card.state === "snoozed" &&
      card.snoozedUntil &&
      Date.parse(card.snoozedUntil) <= now().getTime()
    )
      card = { ...card, state: "open", snoozedUntil: null };
    if (!card.expectedReplyAt || Date.parse(card.expectedReplyAt) > now().getTime()) return card;
    if (card.state === "resolved" && sentAt && record.draftId) {
      card = {
        ...card,
        state: "open",
        category: "follow_up",
        obligationKey: `follow_up:${record.draftId}`,
        title: "Follow up",
        summary: "The expected reply is late.",
        evidence: `A reply was expected by ${card.expectedReplyAt}.`,
        consequential: false,
        urgency: "digest",
        deadlineAt: null,
        candidates: [
          {
            id: "follow-up",
            label: "Follow up",
            segments: [
              {
                kind: "text",
                value:
                  "Hi, I wanted to follow up on my last message. Could you let me know when you have an update?",
              },
            ],
          },
        ],
      };
    }
    if (response && card.category === "follow_up" && card.state === "open") {
      // The response can change without a decision write. Use the existing
      // integer API with a read-only token outside the SQL receipt range.
      const revision = createHash("sha256")
        .update(JSON.stringify([card.threadId, card.version, card.sourceMessageId, response]))
        .digest()
        .readUIntBE(0, 6);
      return {
        ...card,
        version: 2 ** 48 + revision,
        title: "Check the response",
        summary: "A message arrived. Check whether it answers your request.",
        evidence: "Mail cannot verify whether the response was automatic.",
        candidates: [],
      };
    }
    return card;
  }

  async function currentProjection(tx: Tx, row: Stored) {
    // A new message takes a foreign-key lock on the conversation. Hold that
    // insertion boundary and its existing revisions until this action commits.
    if (row.card.expectedReplyAt) {
      await tx
        .select({ id: mailThreads.id })
        .from(mailThreads)
        .where(and(eq(mailThreads.id, row.threadId), eq(mailThreads.userId, row.userId)))
        .for("update");
      await tx
        .select({ id: mailMessages.id })
        .from(mailMessages)
        .where(eq(mailMessages.threadId, row.threadId))
        .for("share");
    }
    const [latest] = await readDecisions(tx, row.userId, row.threadId);
    if (!latest) missing();
    return { latest, projection: projected(latest) };
  }

  async function decisionForAction(
    tx: Tx,
    userId: string,
    id: string,
    expectedVersion: number,
    sending = false,
  ) {
    let row = (await decision(tx, userId, id)) ?? missing();
    // Confirmed send retries are bound to the original receipt and body, even
    // after the decision has moved on. A review token is never a send version.
    if (sending && expectedVersion > 2147483647) stale();
    if (sending && (row.sendVersion === expectedVersion || expectedVersion < row.card.version))
      return row;
    const { latest, projection } = await currentProjection(tx, row);
    if (projection.version !== expectedVersion) stale();
    if (latest.sendStatus === "sent" && row.card.state !== "resolved")
      row = { ...row, card: await settleSend(tx, row) };
    if (projection.state !== "open" || row.card.state === "open") return row;
    // Persist only the durable counter, never the transient review token.
    const changes = {
      card: { ...projection, version: row.card.version },
      ...(row.card.state === "resolved"
        ? { draftId: null, draftRevision: null, sendVersion: null }
        : {}),
    };
    await tx.update(managedMailDecisions).set(changes).where(eq(managedMailDecisions.threadId, id));
    return { ...row, ...changes };
  }

  async function snapshot(tx: Tx, userId: string): Promise<ManagedMailState> {
    const [stored] = await tx
      .select()
      .from(managedMailProfiles)
      .where(eq(managedMailProfiles.userId, userId));
    const profile = stored
      ? { ...stored, profile: normalizeManagedMailProfile(stored.profile) }
      : { profile: defaults, mutedCategories: [] as string[] };
    // A to-do the person already took from this message through Tasks isn't asked about twice.
    const taken = new Set(
      (
        await tx
          .select({ id: tasksAgentItems.mailMessageId })
          .from(tasksAgentItems)
          .where(
            and(
              eq(tasksAgentItems.userId, userId),
              eq(tasksAgentItems.kind, "suggestion"),
              eq(tasksAgentItems.status, "accepted"),
            ),
          )
      ).map(({ id }) => id),
    );
    const decisions: ManagedMailDecision[] = [];
    for (const row of await readDecisions(tx, userId)) {
      if (row.laterUntil && row.laterUntil > now()) continue;
      const card = projected(row);
      if (
        taken.has(card.sourceMessageId) &&
        managedMailAsk(card) === "do" &&
        !card.consequential &&
        card.urgency !== "urgent"
      )
        continue;
      if (
        card.state !== "open" ||
        muted(profile.mutedCategories, card) ||
        (quiet(card.category) && !card.consequential)
      )
        continue;
      if (
        card.category === "follow_up" &&
        card.expectedReplyAt &&
        Date.parse(card.expectedReplyAt) > now().getTime()
      )
        continue;
      decisions.push(card);
    }
    const suggestions = (await patterns(tx, userId))
      .filter((p) => !profile.mutedCategories.includes(p.key))
      .map(({ key: _key, ...s }) => s);
    const lists = await materialize(
      tx,
      userId,
      stored
        ? await tx
            .select()
            .from(managedMailLists)
            .where(
              and(
                eq(managedMailLists.userId, userId),
                sql`(${managedMailLists.expiresAt} is null or ${managedMailLists.expiresAt} > ${now().toISOString()}::timestamptz)`,
              ),
            )
            .orderBy(asc(managedMailLists.updatedAt), asc(managedMailLists.id))
        : starterLists(userId, now()),
    );
    const rank = { urgent: 0, digest: 1, silent: 2 };
    decisions.sort(
      (a, b) =>
        rank[a.urgency] - rank[b.urgency] ||
        (a.deadlineAt ? Date.parse(a.deadlineAt) : Number.MAX_SAFE_INTEGER) -
          (b.deadlineAt ? Date.parse(b.deadlineAt) : Number.MAX_SAFE_INTEGER),
    );
    const latestStatus = (await statusPage(tx, userId, 1))[0] ?? null;
    const [review] = await tx
      .select({ at: mailReviews.createdAt })
      .from(mailReviews)
      .where(eq(mailReviews.userId, userId))
      .orderBy(desc(mailReviews.createdAt))
      .limit(1);
    const lastCheckInAt =
      [latestStatus?.writtenAt, review?.at.toISOString()]
        .flatMap((value) => (value ? [value] : []))
        .sort()
        .at(-1) ?? null;
    return {
      latestStatus,
      lastCheckInAt,
      profile: profile.profile,
      lists,
      decisions,
      suggestions,
      appliedPreferences: profile.mutedCategories.map(preference),
    };
  }
  async function one(tx: Tx, userId: string, id: string) {
    return (await materialize(tx, userId, [await getList(tx, userId, id)]))[0] ?? missing();
  }
  // Keep saved filters out of the general managed profile and its upkeep paths.
  async function storedViews(tx: Tx, userId: string): Promise<SavedMailViews> {
    const [row] = await tx
      .select({ saved: sql<unknown>`${managedMailProfiles.profile}->'savedViews'` })
      .from(managedMailProfiles)
      .where(eq(managedMailProfiles.userId, userId));
    return row?.saved == null ? { revision: 0, views: [] } : savedMailViewsSchema.parse(row.saved);
  }

  // Check both the old and proposed inbox sets. A partial view could silently
  // widen a search or disclose private terms from an unavailable inbox.
  async function viewAccess(tx: Tx, principal: Principal, candidates: SavedMailView[]) {
    const ids = [...new Set(candidates.flatMap((view) => view.accountIds))];
    const accounts = ids.length
      ? await tx
          .select({
            id: calendarAccounts.id,
            capabilities: calendarAccounts.syncCapabilities,
            recovery: calendarAccounts.syncRecovery,
          })
          .from(calendarAccounts)
          .where(
            and(
              eq(calendarAccounts.userId, principal.userId),
              eq(calendarAccounts.mailEnabled, true),
              inArray(calendarAccounts.id, ids),
            ),
          )
          .orderBy(asc(calendarAccounts.id))
          .for("share")
      : [];
    const enabled = new Set(
      accounts
        .filter(
          ({ capabilities, recovery }) =>
            principal.actorType === "user" ||
            (capabilities?.mail
              ? capabilities.mail.health.state !== "reconnect"
              : recovery !== "reconnect"),
        )
        .map(({ id }) => id),
    );
    const available = (view: SavedMailView) => view.accountIds.every((id) => enabled.has(id));
    // The owner can still remove a disconnected view from the app.
    const visible = (view: SavedMailView) => principal.actorType === "user" || available(view);
    return { available, visible };
  }
  return {
    views(principal: Principal) {
      return db.transaction(async (tx) => {
        const snapshot = await storedViews(tx, principal.userId);
        if (principal.actorType === "user") return snapshot;
        const { visible } = await viewAccess(tx, principal, snapshot.views);
        return { revision: snapshot.revision, views: snapshot.views.filter(visible) };
      });
    },
    updateViews(context: { principal: Principal; requestId: string }, input: ChangeMailView) {
      const { principal } = context;
      const { userId } = principal;
      return owned(
        userId,
        async (tx) => {
          // owned() locks this profile, including simultaneous first saves.
          const snapshot = await storedViews(tx, userId);
          if (snapshot.revision !== input.expectedRevision)
            throw new AppError("conflict", "Your saved views changed. Reload and try again.");
          const view = "view" in input ? input.view : undefined;
          const id = "view" in input ? input.view.id : input.removeId;
          const { available, visible } = await viewAccess(
            tx,
            principal,
            view ? [...snapshot.views, view] : snapshot.views,
          );
          const prior = snapshot.views.find((item) => item.id === id && visible(item));
          // Names are unique across the entire profile. Accepting a guessed
          // name only when it is unused would disclose hidden view names.
          if (view && prior?.name !== view.name && !snapshot.views.every(visible))
            throw new AppError(
              "invalid_request",
              "Resolve unavailable inboxes in Mail before creating or renaming views.",
            );
          // JSON preserves UUID spelling. Never introduce another spelling of
          // an existing ID or merge existing case variants by accident.
          if (
            view &&
            snapshot.views.some(
              (item) => item.id !== id && item.id.toLowerCase() === id.toLowerCase(),
            )
          )
            missing();
          const remaining = snapshot.views.filter((item) => item !== prior);
          if (view) {
            if (!available(view))
              throw new AppError("invalid_request", "Choose your connected Mail accounts.");
            if (
              remaining.length >= MAIL_VIEW_LIMIT ||
              remaining.some((row) => row.name.toLowerCase() === view.name.toLowerCase())
            )
              throw new AppError("invalid_request", "Use a different name or remove a saved view.");
            remaining.push(view);
          } else if (!prior) missing();
          const saved = savedMailViewsSchema.parse({
            revision: snapshot.revision + 1,
            views: remaining,
          });
          await tx
            .update(managedMailProfiles)
            .set({
              profile: sql`jsonb_set(${managedMailProfiles.profile},'{savedViews}',${JSON.stringify(saved)}::jsonb)`,
            })
            .where(eq(managedMailProfiles.userId, userId));
          await tx.insert(auditEvents).values(
            auditValues({
              ...context,
              action: view
                ? prior
                  ? "mail.view_updated"
                  : "mail.view_created"
                : "mail.view_removed",
              entityType: "mail_view",
              entityId: id,
              before: { revision: snapshot.revision, present: !!prior },
              after: {
                revision: saved.revision,
                present: !!view,
                policy: featureAccessPolicies.mail.mutationPolicy,
              },
            }),
          );
          return { revision: saved.revision, views: saved.views.filter(visible) };
        },
        principal,
      );
    },
    async statusHistory(userId: string, before?: string) {
      const rows = await statusPage(db, userId, 21, before);
      const statuses = rows.slice(0, 20);
      return {
        statuses,
        nextBefore: rows.length > 20 ? (statuses.at(-1)?.writtenAt ?? null) : null,
      };
    },
    publishStatus(principal: Principal, input: PublishMailStatus) {
      return owned(
        principal.userId,
        async (tx, profile) => {
          if (principal.actorType !== "agent")
            throw new AppError("forbidden", "Only an agent can publish an inbox status.");
          const latest = (await statusPage(tx, principal.userId, 1))[0];
          const at = now();
          if (
            (latest?.writtenAt ?? null) !== input.previousWrittenAt ||
            (latest && at.getTime() - Date.parse(latest.writtenAt) < 3600000)
          ) {
            if (latest?.message === input.message) return latest;
            throw new AppError(
              "conflict",
              "Read the latest status and publish after its one-hour interval.",
            );
          }
          await tx
            .insert(managedMailStatuses)
            .values({ userId: principal.userId, writtenAt: at, message: input.message });
          // Until the person chooses their Mail preferences, an update waits in the app.
          if (profile.profile.setupComplete)
            await enqueueNativePushEvent(tx, {
              userId: principal.userId,
              sourceId: principal.userId,
              sourceType: "mail_summary",
              kind: "activity",
              sourceRevision: at.toISOString(),
              createdAt: at,
            });
          return { writtenAt: at.toISOString(), message: input.message };
        },
        principal,
      );
    },
    state(userId: string) {
      return db.transaction((tx) => snapshot(tx, userId), {
        accessMode: "read only",
        isolationLevel: "repeatable read",
      });
    },
    // No route or agent payload supplies a classification. An internal caller
    // must hold both grants and recheck the receipt and exact projected revision.
    async reconcileReply(principal: Principal, id: string, expectedVersion: number) {
      if (!principal.scopes.has("mail:read") || !principal.scopes.has("mail:write"))
        throw new AppError("forbidden", "Reconciling a reply requires Mail read and write access.");
      const { userId } = principal;
      const proof = confirmedReply?.(userId, id);
      if (
        !proof ||
        proof.threadId !== id ||
        proof.userId !== userId ||
        !proof.providerRevision.trim()
      )
        return false;
      return owned(
        userId,
        async (tx) => {
          let row = await decision(tx, userId, id);
          if (!row?.card.expectedReplyAt) return false;
          const { latest, projection } = await currentProjection(tx, row);
          if (
            projection.version !== expectedVersion ||
            !projection.expectedReplyAt ||
            !(
              (projection.state === "resolved" && row.draftId) ||
              (projection.category === "follow_up" &&
                ["open", "snoozed"].includes(projection.state))
            )
          )
            return false;
          const [match] = await tx
            .select({ confirmed: managedResponseSql(proof) })
            .from(managedMailDecisions)
            .where(
              and(eq(managedMailDecisions.threadId, id), eq(managedMailDecisions.userId, userId)),
            );
          if (!match?.confirmed) return false;
          if (latest.sendStatus === "sent" && row.card.state !== "resolved")
            row = { ...row, card: await settleSend(tx, row) };
          await save(tx, row, { state: "resolved", expectedReplyAt: null, snoozedUntil: null });
          return true;
        },
        principal,
      );
    },
    /**
     * Up to ten inbox conversations from the last two weeks for the setup check. Each carries the
     * flag the plain rules would give it, so the person can say whether the guess is right.
     * Mostly flagged ones, with a few the rules would let wait, newest first.
     */
    async calibration(userId: string): Promise<ManagedMailCalibrationCandidate[]> {
      const since = new Date(now().getTime() - 14 * 86_400_000);
      // Every address the person reads Mail at counts as theirs, not just the thread's account.
      const ownAddresses = [
        ...new Set(
          (
            await db
              .select({ email: calendarAccounts.email })
              .from(calendarAccounts)
              .where(
                and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.mailEnabled, true)),
              )
          )
            .map((account) => (account.email ?? "").trim().toLowerCase())
            .filter(Boolean),
        ),
      ];
      const rows = await db
        .select({
          id: mailThreads.id,
          subject: mailThreads.subject,
          snippet: mailThreads.snippet,
          bodyText: mailThreads.bodyText,
          from: mailThreads.from,
          receivedAt: mailThreads.receivedAt,
          unread: mailThreads.unread,
          starred: mailThreads.starred,
          messageCount: mailThreads.messageCount,
        })
        .from(mailThreads)
        .innerJoin(
          calendarAccounts,
          and(
            eq(calendarAccounts.id, mailThreads.accountId),
            eq(calendarAccounts.userId, userId),
            eq(calendarAccounts.mailEnabled, true),
          ),
        )
        .where(
          and(
            eq(mailThreads.userId, userId),
            isNull(mailThreads.deletedAt),
            gte(mailThreads.receivedAt, since),
            sql`exists (
              select 1 from ${mailboxes}
              where ${mailboxes.accountId} = ${mailThreads.accountId}
                and ${mailboxes.role} = 'inbox'
                and ${mailboxes.deletedAt} is null
                and ${mailThreads.remoteMailboxIds} @> jsonb_build_array(${mailboxes.remoteMailboxId})
            )`,
          ),
        )
        .orderBy(desc(mailThreads.receivedAt))
        .limit(200);
      const seen = new Set<string>();
      const flagged: ManagedMailCalibrationCandidate[] = [];
      const waiting: ManagedMailCalibrationCandidate[] = [];
      for (const row of rows) {
        const sender = row.from.address.trim().toLowerCase();
        // One card per sender keeps the check broad instead of ten from one busy thread.
        if (!sender || seen.has(sender) || ownAddresses.includes(sender)) continue;
        seen.add(sender);
        const wouldFlag = wouldFlagByRule(
          {
            from: sender,
            ownAddresses,
            unread: row.unread,
            starred: row.starred,
            messageCount: row.messageCount,
            receivedAt: row.receivedAt,
            bodyText: row.bodyText,
          },
          now(),
        );
        (wouldFlag ? flagged : waiting).push({
          threadId: row.id,
          subject: row.subject,
          sender,
          senderName: row.from.name ?? null,
          snippet: row.snippet,
          receivedAt: row.receivedAt.toISOString(),
          wouldFlag,
        });
      }
      const picked = [...flagged.slice(0, 7), ...waiting.slice(0, 3)];
      const rest = [...flagged.slice(7), ...waiting.slice(3)];
      return [...picked, ...rest.slice(0, Math.max(0, 10 - picked.length))].sort((a, b) =>
        b.receivedAt.localeCompare(a.receivedAt),
      );
    },
    getDecision(userId: string, id: string) {
      return db.transaction(
        async (tx) => {
          const [row] = await readDecisions(tx, userId, id);
          return row ? projected(row) : null;
        },
        { accessMode: "read only" },
      );
    },
    updateProfile(
      userId: string,
      input: z.infer<typeof updateManagedMailProfileSchema>,
      by?: MutationContext,
    ) {
      return owned(userId, async (tx, row) => {
        const { enabledListIds, ...changes } = input;
        if (enabledListIds) {
          const builtins = await tx
            .select()
            .from(managedMailLists)
            .where(
              and(eq(managedMailLists.userId, userId), sql`${managedMailLists.kind} <> 'custom'`),
            );
          if (enabledListIds.some((id) => !builtins.some((l) => l.id === id)))
            throw new AppError("invalid_request", "Choose one of your suggested Mail lists.");
          for (const list of builtins)
            if (list.enabled !== enabledListIds.includes(list.id))
              await tx
                .update(managedMailLists)
                .set({ enabled: !list.enabled, updatedAt: listUpdatedAt() })
                .where(eq(managedMailLists.id, list.id));
        }
        const profile = managedMailProfileSchema.parse({ ...row.profile, ...changes });
        await tx
          .update(managedMailProfiles)
          // Merge only normalized public settings. Keep the separately versioned private views.
          .set({
            profile: sql`${managedMailProfiles.profile} || ${JSON.stringify(profile)}::jsonb`,
          })
          .where(eq(managedMailProfiles.userId, userId));
        await record(tx, by, "mail.preferences_updated", ["mail_profile", userId], {
          changed: Object.keys(input),
        });
        return profile;
      });
    },
    createList(principal: Principal, input: z.infer<typeof createManagedMailListSchema>) {
      if (principal.actorType === "agent" && input.agentManaged !== undefined)
        throw new AppError("forbidden", "Only the owner can set agent management.");
      const userId = principal.userId;
      return owned(
        userId,
        async (tx) => {
          const [row] = await tx
            .insert(managedMailLists)
            .values({
              ...input,
              userId,
              kind: "custom",
              expiresAt: input.retention === "30_days" ? new Date(now().getTime() + expiry) : null,
              updatedAt: now(),
            })
            .returning();
          return one(tx, userId, (row ?? missing()).id);
        },
        principal,
      );
    },
    updateList(
      principal: Principal,
      id: string,
      input: z.infer<typeof updateManagedMailListSchema>,
    ) {
      const userId = principal.userId;
      return owned(
        userId,
        async (tx) => {
          const list = await getList(tx, userId, id);
          if (list.kind !== "custom" && input.retention === "30_days")
            throw new AppError(
              "invalid_request",
              "Suggested Mail lists stay permanent. Turn the list off to remove it from your workspace.",
            );

          if (
            principal.actorType === "agent" &&
            (!list.agentManaged ||
              input.agentManaged !== undefined ||
              input.enabled !== undefined ||
              input.retention !== undefined ||
              list.kind !== "custom")
          )
            throw new AppError("forbidden", "Only the owner can change these list settings.");
          if (Object.entries(input).some(([key, value]) => list[key as keyof List] !== value))
            await tx
              .update(managedMailLists)
              .set({
                ...input,
                ...(input.retention && input.retention !== list.retention
                  ? {
                      expiresAt:
                        input.retention === "permanent" ? null : new Date(now().getTime() + expiry),
                    }
                  : {}),
                read: false,
                updatedAt: listUpdatedAt(),
              })
              .where(eq(managedMailLists.id, id));
          return one(tx, userId, id);
        },
        principal,
      );
    },
    deleteList(userId: string, id: string, by?: MutationContext) {
      return owned(userId, async (tx) => {
        const list = await getList(tx, userId, id);
        if (by?.principal.actorType === "agent" && !(list.kind === "custom" && list.agentManaged))
          throw new AppError("forbidden", "The owner manages this list manually.");
        await record(tx, by, "mail.list_removed", ["mail_list", id], null);
        if (list.kind === "custom")
          await tx.delete(managedMailLists).where(eq(managedMailLists.id, id));
        else
          await tx
            .update(managedMailLists)
            .set({ enabled: false, updatedAt: listUpdatedAt() })
            .where(eq(managedMailLists.id, id));
      });
    },
    readList(userId: string, id: string, read = true, expectedUpdatedAt?: string) {
      return owned(userId, async (tx) => {
        const current = await getList(tx, userId, id);
        if (
          expectedUpdatedAt !== undefined &&
          Date.parse(expectedUpdatedAt) !== current.updatedAt.getTime()
        )
          return one(tx, userId, id);
        await tx.update(managedMailLists).set({ read }).where(eq(managedMailLists.id, id));
        return one(tx, userId, id);
      });
    },
    link(principal: Principal, id: string, messageId: string, remove = false) {
      const userId = principal.userId;
      return owned(
        userId,
        async (tx) => {
          const list = await getList(tx, userId, id);
          if (principal.actorType === "agent" && !list.agentManaged)
            throw new AppError("forbidden", "The owner manages this list manually.");
          if (!list.enabled && !remove)
            throw new AppError("conflict", "This managed list is turned off.");
          const [item] = await tx
            .select({
              id: mailMessages.id,
              from: mailMessages.from,
              at: mailMessages.receivedAt,
              threadId: mailThreads.id,
            })
            .from(mailMessages)
            .innerJoin(mailThreads, eq(mailMessages.threadId, mailThreads.id))
            .innerJoin(calendarAccounts, enabledAccount(userId))
            .where(
              and(
                eq(mailMessages.id, messageId),
                eq(mailThreads.userId, userId),
                isNull(mailThreads.deletedAt),
              ),
            );
          if (!item) missing();
          if (!remove && (list.kind === "unsubscribe" || list.kind === "waiting")) {
            const group =
              list.kind === "unsubscribe"
                ? sql`lower(${mailMessages.from}->>'address')=lower(${item.from.address})`
                : eq(mailMessages.threadId, item.threadId);
            const matching = await tx
              .select({ id: mailMessages.id, at: mailMessages.receivedAt })
              .from(managedMailLinks)
              .innerJoin(mailMessages, eq(mailMessages.id, managedMailLinks.messageId))
              .innerJoin(
                mailThreads,
                and(
                  eq(mailThreads.id, mailMessages.threadId),
                  eq(mailThreads.userId, userId),
                  isNull(mailThreads.deletedAt),
                ),
              )
              .innerJoin(calendarAccounts, enabledAccount(userId))
              .where(and(eq(managedMailLinks.listId, id), group));
            if (matching.some((m) => m.at > item.at || m.id === item.id))
              return one(tx, userId, id);
            if (matching.length)
              await tx.delete(managedMailLinks).where(
                and(
                  eq(managedMailLinks.listId, id),
                  inArray(
                    managedMailLinks.messageId,
                    matching.map((m) => m.id),
                  ),
                ),
              );
          }
          const changes = remove
            ? await tx
                .delete(managedMailLinks)
                .where(
                  and(eq(managedMailLinks.listId, id), eq(managedMailLinks.messageId, messageId)),
                )
                .returning()
            : await tx
                .insert(managedMailLinks)
                .values({ listId: id, messageId })
                .onConflictDoNothing()
                .returning();
          if (changes.length)
            await tx
              .update(managedMailLists)
              .set({ updatedAt: listUpdatedAt(), read: false })
              .where(eq(managedMailLists.id, id));
          return one(tx, userId, id);
        },
        principal,
      );
    },
    upsert(
      principal: Principal,
      threadId: string,
      input: z.infer<typeof upsertManagedMailDecisionSchema>,
    ) {
      const userId = principal.userId;
      return owned(
        userId,
        async (tx) => {
          let row = await decision(tx, userId, threadId);
          const { expectedVersion, reviseCandidates, offer, ...data } = input;
          if (offer && data.candidates.length)
            throw new AppError(
              "invalid_request",
              "A decision asks one thing. Give either an offer or reply candidates, not both.",
            );
          const obligationKey = data.obligationKey ?? data.category;
          const newEvidence =
            !row ||
            row.card.sourceMessageId !== data.sourceMessageId ||
            (row.card.sourceThreadRevision !== data.sourceThreadRevision &&
              (row.card.evidence !== data.evidence || row.card.deadlineAt !== data.deadlineAt));
          if (row) {
            const [past] = await tx
              .select()
              .from(managedMailDismissals)
              .where(
                and(
                  eq(managedMailDismissals.threadId, threadId),
                  eq(managedMailDismissals.obligationKey, obligationKey),
                ),
              );
            if (past || (row.card.state === "dismissed" && !newEvidence)) return row.card;
          }
          if (row?.card.expectedReplyAt || row?.draftId) {
            const current = await currentProjection(tx, row);
            if (current.projection.version !== expectedVersion) stale();
            if (current.latest.sendStatus === "sent" && row.card.state !== "resolved")
              row = { ...row, card: await settleSend(tx, row) };
          } else if ((row?.card.version ?? 0) !== expectedVersion) stale();
          const latest = await source(tx, userId, threadId);
          if (
            latest.thread.updatedAt.toISOString() !== data.sourceThreadRevision ||
            latest.message.id !== data.sourceMessageId
          )
            stale();
          if (row?.card.state === "resolved" && !newEvidence) return row.card;
          const earlierDeadline =
            row?.card.snoozedUntil &&
            data.deadlineAt &&
            data.deadlineAt !== row.card.deadlineAt &&
            Date.parse(data.deadlineAt) > now().getTime() &&
            Date.parse(data.deadlineAt) < Date.parse(row.card.snoozedUntil);
          const wake =
            row?.card.state === "snoozed" &&
            data.consequential &&
            (earlierDeadline ||
              (data.urgency === "urgent" && (newEvidence || row.card.urgency !== data.urgency)));

          const retained =
            row?.card.candidates.filter(
              (candidate) =>
                row.editedCandidates.includes(candidate.id) &&
                (!reviseCandidates || candidate.id === "write_my_own"),
            ) ?? [];
          const candidates = [
            ...retained,
            ...data.candidates.filter(
              (candidate) =>
                candidate.id !== "write_my_own" &&
                !retained.some((existing) => existing.id === candidate.id),
            ),
          ].slice(0, retained.some((candidate) => candidate.id === "write_my_own") ? 9 : 8);
          if (offer && !isDeepStrictEqual(offer, row?.card.offer))
            await checkOffer(tx, userId, offer, data.sourceMessageId, now());
          const card: ManagedMailDecision = {
            ...data,
            ...(offer ? { offer } : {}),
            obligationKey,
            sourceSender: latest.message.from.address.toLowerCase(),
            candidates,
            threadId,
            recipients: latest.to.map((a) => a.address),
            version: (row?.card.version ?? 0) + 1,
            state:
              !row || wake || row.card.state === "dismissed" || row.card.state === "resolved"
                ? "open"
                : row.card.state,
            snoozedUntil: wake ? null : (row?.card.snoozedUntil ?? null),
          };
          if (row && isDeepStrictEqual({ ...card, version: row.card.version }, row.card))
            return row.card;
          if (row?.draftId) await releaseDraft(tx, row);
          await tx
            .insert(managedMailDecisions)
            .values({ userId, threadId, card })
            .onConflictDoUpdate({
              target: managedMailDecisions.threadId,
              set: {
                card,
                draftId: null,
                draftRevision: null,
                sendVersion: null,
                ...(reviseCandidates ? { editedCandidates: retained.map((c) => c.id) } : {}),
              },
            });
          await notify(tx, userId, card);
          return card;
        },
        principal,
      );
    },
    change(
      userId: string,
      id: string,
      input: z.infer<typeof updateManagedMailDecisionSchema>,
      by?: MutationContext,
    ) {
      return owned(userId, async (tx) => {
        const row = await decisionForAction(tx, userId, id, input.expectedVersion);
        if (
          input.action === "resolve" &&
          row.card.state === "resolved" &&
          row.card.expectedReplyAt &&
          row.draftId
        )
          return save(tx, row, { expectedReplyAt: null, snoozedUntil: null });
        if (input.action === "reopen") {
          const { accepted, ...card } = row.card;
          if (!["resolved", "dismissed"].includes(card.state) || row.draftId || !by) stale();
          if (accepted) await withdrawOffer(tx, now, accepted, by);
          await tx
            .delete(managedMailDismissals)
            .where(
              and(
                eq(managedMailDismissals.threadId, id),
                eq(managedMailDismissals.userId, userId),
                eq(managedMailDismissals.obligationKey, card.obligationKey),
              ),
            );
          await record(tx, by, "mail.decision_reopened", ["mail_decision", id], null);
          return save(tx, { ...row, card }, { state: "open", snoozedUntil: null });
        }
        if (!["open", "snoozed"].includes(row.card.state)) stale();
        await releaseDraft(tx, row);
        const accepted =
          input.action === "accept" && by ? await acceptOffer(tx, now, row.card, by) : undefined;
        await record(tx, by, "mail.decision_answered", ["mail_decision", id], {
          action: input.action,
        });
        if (input.action === "edit") {
          const editedCandidates = input.candidates
            .filter(
              (c) =>
                row.editedCandidates.includes(c.id) ||
                !isDeepStrictEqual(
                  c,
                  row.card.candidates.find((old) => old.id === c.id),
                ),
            )
            .map((c) => c.id);
          await tx
            .update(managedMailDecisions)
            .set({ editedCandidates })
            .where(eq(managedMailDecisions.threadId, id));
          return save(tx, row, { candidates: input.candidates }, true);
        }
        if (input.action === "not_this_kind") {
          // Only routine decisions can be muted; an important one keeps asking, so the option
          // fails before anything changes instead of promising a mute that would never apply.
          if (row.card.consequential || row.card.urgency === "urgent")
            throw new AppError(
              "invalid_request",
              "nohmi keeps asking about important mail like this. Dismiss it instead.",
            );
        }
        if (input.action === "dismiss" || input.action === "not_this_kind")
          await tx
            .insert(managedMailDismissals)
            .values({
              threadId: id,
              userId,
              obligationKey: row.card.obligationKey,
              category: row.card.category,
              sender: row.card.sourceSender,
            })
            .onConflictDoNothing();
        if (input.action === "snooze") {
          const result = await tx
            .select({
              until: sql<string>`((date_trunc('day', ${now().toISOString()}::timestamptz at time zone ${users.planningTimezone}) + ${input.days ?? 1}::int * interval '1 day') at time zone ${users.planningTimezone})`,
            })
            .from(users)
            .where(eq(users.id, userId));
          return save(
            tx,
            row,
            {
              state: "snoozed",
              snoozedUntil: new Date((result[0] ?? missing()).until).toISOString(),
            },
            true,
          );
        }
        if (input.action === "not_this_kind") {
          // Remembered as a learned preference: this kind of decision from this sender stays out
          // until the person removes the preference.
          const key = managedMailMuteKey(row.card);
          const [profile] = await tx
            .select({ muted: managedMailProfiles.mutedCategories })
            .from(managedMailProfiles)
            .where(eq(managedMailProfiles.userId, userId));
          if (profile && !profile.muted.includes(key))
            await tx
              .update(managedMailProfiles)
              .set({ mutedCategories: [...profile.muted, key] })
              .where(eq(managedMailProfiles.userId, userId));
        }
        return save(
          tx,
          row,
          {
            state: ["resolve", "accept"].includes(input.action) ? "resolved" : "dismissed",
            ...(accepted ? { accepted } : {}),
            expectedReplyAt: null,
            snoozedUntil: null,
          },
          true,
        );
      });
    },
    adopt(userId: string, id: string, by?: MutationContext) {
      return owned(userId, async (tx, row) => {
        const pattern = (await patterns(tx, userId)).find((p) => p.id === id) ?? missing();
        if (row.mutedCategories.includes(pattern.key)) return row.profile;
        await tx
          .update(managedMailProfiles)
          .set({ mutedCategories: [...row.mutedCategories, pattern.key] })
          .where(eq(managedMailProfiles.userId, userId));
        await record(tx, by, "mail.preference_added", ["mail_preference", id], null);
        return row.profile;
      });
    },
    removePreference(userId: string, id: string, by?: MutationContext) {
      return owned(userId, async (tx, row) => {
        const next = row.mutedCategories.filter((key) => sha256(key) !== id);
        if (next.length !== row.mutedCategories.length) {
          await tx
            .update(managedMailProfiles)
            .set({ mutedCategories: next })
            .where(eq(managedMailProfiles.userId, userId));
          await record(tx, by, "mail.preference_removed", ["mail_preference", id], null);
        }
        return row.profile;
      });
    },
    async send(
      userId: string,
      id: string,
      input: z.infer<typeof sendManagedMailDecisionSchema>,
      sendDraft: (input: { draftId: string; confirmedUpdatedAt: string }) => Promise<void>,
    ) {
      const prepared = await owned(userId, async (tx) => {
        const row = await decisionForAction(tx, userId, id, input.expectedVersion, true);
        const [receipt] = await tx
          .select({ draft: mailDrafts })
          .from(managedMailSendReceipts)
          .innerJoin(mailDrafts, eq(mailDrafts.id, managedMailSendReceipts.draftId))
          .where(
            and(
              eq(managedMailSendReceipts.threadId, id),
              eq(managedMailSendReceipts.version, input.expectedVersion),
              eq(mailDrafts.userId, userId),
            ),
          );
        if (receipt?.draft.sendStatus === "sent" && row.sendVersion !== input.expectedVersion) {
          if (receipt.draft.body !== input.body) stale();
          return { card: row.card };
        }
        if (row.draftId && row.sendVersion === input.expectedVersion) {
          const [draft] = await tx.select().from(mailDrafts).where(eq(mailDrafts.id, row.draftId));
          if (!draft || draft.body !== input.body) stale();
          if (draft.sendStatus === "sent")
            return {
              card: row.card.state === "resolved" ? row.card : await settleSend(tx, row),
            };
          if (row.card.version !== input.expectedVersion || !row.draftRevision) stale();
          if (
            draft.sendStatus === "draft" &&
            draft.updatedAt.getTime() !== row.draftRevision.getTime()
          ) {
            const latest = await source(tx, userId, id);
            if (
              draft.threadId !== id ||
              draft.accountId !== latest.thread.accountId ||
              draft.cc.length ||
              draft.subject !== replySubject(latest.thread.subject) ||
              JSON.stringify(draft.to) !== JSON.stringify(latest.to)
            )
              stale();
            await tx
              .update(managedMailDecisions)
              .set({ draftRevision: draft.updatedAt })
              .where(eq(managedMailDecisions.threadId, id));
            return { draftId: draft.id, confirmedUpdatedAt: draft.updatedAt.toISOString() };
          }
          return { draftId: draft.id, confirmedUpdatedAt: row.draftRevision.toISOString() };
        }
        if (row.card.version !== input.expectedVersion || row.card.state !== "open" || row.draftId)
          stale();
        if (input.candidateId) {
          const candidate = row.card.candidates.find((c) => c.id === input.candidateId) ?? stale();
          if (
            candidate.segments.some((s) => s.kind !== "text" && !s.value.trim()) ||
            managedReplyText(candidate).trim() !== input.body
          )
            throw new AppError(
              "invalid_request",
              "Complete and save the reply fields before sending.",
            );
        }
        const latest = await source(tx, userId, id);
        if (
          latest.thread.updatedAt.toISOString() !== row.card.sourceThreadRevision ||
          latest.message.id !== row.card.sourceMessageId ||
          !isDeepStrictEqual(
            latest.to.map((a) => a.address),
            row.card.recipients,
          ) ||
          !latest.to.length
        )
          stale();
        const [draft] = await tx
          .insert(mailDrafts)
          .values({
            userId,
            threadId: id,
            accountId: latest.thread.accountId,
            subject: replySubject(latest.thread.subject),
            to: latest.to,
            body: input.body,
            updatedAt: now(),
          })
          .returning();
        if (!draft) missing();
        await tx
          .insert(managedMailSendReceipts)
          .values({ threadId: id, version: input.expectedVersion, draftId: draft.id });
        await tx
          .update(managedMailDecisions)
          .set({
            draftId: draft.id,
            draftRevision: draft.updatedAt,
            sendVersion: input.expectedVersion,
          })
          .where(eq(managedMailDecisions.threadId, id));
        return { draftId: draft.id, confirmedUpdatedAt: draft.updatedAt.toISOString() };
      });
      if (prepared.card) return prepared.card;
      await sendDraft({
        draftId: prepared.draftId,
        confirmedUpdatedAt: prepared.confirmedUpdatedAt,
      });
      return owned(userId, async (tx) => {
        const row = (await decision(tx, userId, id)) ?? missing();
        if (row.draftId !== prepared.draftId) stale();
        return row.card.state === "resolved" ? row.card : settleSend(tx, row);
      });
    },
  };
}

/** Bind the provider send claim to the decision revision in the same transaction. */
export async function verifyManagedMailSend(
  tx: Tx,
  principal: Principal,
  draftId: string,
  confirmedUpdatedAt: string,
) {
  const [row] = await tx
    .select()
    .from(managedMailDecisions)
    .where(
      and(
        eq(managedMailDecisions.draftId, draftId),
        eq(managedMailDecisions.userId, principal.userId),
      ),
    )
    .for("update");
  if (!row) return;
  if (principal.actorType !== "user")
    throw new AppError("forbidden", "Only the owner can send a decision reply.");
  const latest = await source(tx, principal.userId, row.threadId);
  if (
    row.card.version !== row.sendVersion ||
    row.card.state !== "open" ||
    row.draftRevision?.toISOString() !== confirmedUpdatedAt ||
    latest.message.id !== row.card.sourceMessageId ||
    !isDeepStrictEqual(
      latest.to.map((a) => a.address),
      row.card.recipients,
    ) ||
    latest.thread.updatedAt.toISOString() !== row.card.sourceThreadRevision
  )
    stale();
}
