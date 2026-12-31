import { createHmac } from "node:crypto";
import {
  estimateTwilioSegments,
  type TwilioConnector,
  type TwilioMessage,
} from "@personal-os/connectors";
import {
  auditEvents,
  type Database,
  textInboundClaims,
  textInboundDeliveries,
  textingAgentQueue,
  textingAgentSettings,
  textingConnections,
  textingConsentEvents,
  textingVerificationChallenges,
  textMessages,
  users,
} from "@personal-os/database";
import {
  normalizeTextingPhoneNumber,
  type SendTextMessageInput,
  type StartTextingVerificationInput,
  type TextConversationPage,
  type TextConversationQuery,
  type TextingConnection,
  textingConsentVersion,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { auditValues } from "../audit.js";
import { assertPhoneAvailable } from "../auth/invitation-phone.js";
import { requireDatabaseRecord } from "../database.js";
import { sha256 } from "../digest.js";
import { AppError, isUniqueViolation } from "../errors.js";
import type { NotificationTransaction } from "../notifications/work-resolver.js";
import { createFixedWindowRateLimiter } from "../rate-limit.js";
import { decryptJson, encryptJson } from "../security.js";
import type { Principal } from "../types.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";
import { lockTextingOwner } from "./agent-authority.js";
import { matchInboundReply, recordClarification } from "./reply-binding.js";
import {
  issueConversationReceipt,
  textingPhoneFingerprint,
  verifyConversationReceipt,
} from "./security.js";
import { formatTextLocalTime } from "./time.js";

type Options = {
  apiBaseUrl: string;
  db: Database;
  enabled: boolean;
  encryptionKey: string;
  now?: () => Date;
  senderPhoneNumber: string;
  twilio?: TwilioConnector;
};

type EncryptedPhone = { e164: string };

const optOutLine = "\nReply STOP to unsubscribe.";
/** How long the same words count as a retry instead of a new text. */
const repeatWindowMs = 10 * 60_000;

/** Own verified-number lifecycle, consent ordering, conversation reads, and durable SMS sends. */
/**
 * Hard per-person ceilings on outbound SMS, shared by agent texts and nohmi's own notices. Every
 * text costs money, so a loop anywhere upstream stops here instead of reaching the phone.
 */
export const SMS_LIMITS = {
  perMinute: 5,
  perHour: 6,
  perDay: 15,
  segmentsPerDay: 40,
} as const;

export function smsBudgetExceeded(
  recent: readonly {
    createdAt: Date;
    actualSegments: number | null;
    predictedSegments: number | null;
  }[],
  at: Date,
  segments: number,
) {
  const since = (ms: number) =>
    recent.filter((message) => message.createdAt >= new Date(at.getTime() - ms)).length;
  const daySegments = recent.reduce(
    (total, message) => total + (message.actualSegments ?? message.predictedSegments ?? 1),
    0,
  );
  return (
    since(60_000) >= SMS_LIMITS.perMinute ||
    since(3_600_000) >= SMS_LIMITS.perHour ||
    since(86_400_000) >= SMS_LIMITS.perDay ||
    daySegments + segments > SMS_LIMITS.segmentsPerDay
  );
}

export function createTextingService(options: Options) {
  const now = options.now ?? (() => new Date());
  // The provider limits codes per phone number, so one account could still text many numbers.
  const verificationSends = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  // Agent SMS replies always carry a segment estimate. In-app replies have no carrier segments.
  const smsOutbound = and(
    eq(textMessages.direction, "outbound"),
    or(isNull(textMessages.agentRunId), sql`${textMessages.predictedSegments} IS NOT NULL`),
  );
  const fingerprint = (phone: string) => textingPhoneFingerprint(phone, options.encryptionKey);
  const providerReady = Boolean(options.twilio && options.senderPhoneNumber);
  const requireProvider = () => {
    if (!options.enabled || !options.twilio || !options.senderPhoneNumber)
      throw new AppError("service_unavailable", "Texting setup is not currently available.");
    return options.twilio;
  };

  function queuedSmsClaim(tx: NotificationTransaction, userId: string) {
    return inArray(
      textingAgentQueue.claimId,
      tx
        .select({ id: textInboundClaims.id })
        .from(textInboundClaims)
        .innerJoin(textMessages, eq(textMessages.id, textInboundClaims.messageId))
        .where(
          and(eq(textInboundClaims.userId, userId), eq(textMessages.occurredAtSource, "provider")),
        ),
    );
  }

  async function cancelQueuedAgentMessages(tx: NotificationTransaction, userId: string) {
    // Keep the immutable routing assignment so legacy Finance cannot later consume this claim.
    await tx
      .update(textingAgentQueue)
      .set({ cancelledAt: now() })
      .where(
        and(
          eq(textingAgentQueue.userId, userId),
          queuedSmsClaim(tx, userId),
          isNull(textingAgentQueue.runId),
          isNull(textingAgentQueue.cancelledAt),
        ),
      );
  }

  async function connectionRow(userId: string) {
    return options.db.query.textingConnections.findFirst({
      where: eq(textingConnections.userId, userId),
    });
  }

  function publicConnection(
    connection: Awaited<ReturnType<typeof connectionRow>>,
  ): TextingConnection {
    const row = connection?.verifiedAt ? connection : undefined;
    return {
      consentEpoch: row?.consentEpoch ?? 0,
      country: row?.country ?? null,
      id: row?.id ?? null,
      maskedPhoneNumber: row ? `••• ••• ${row.phoneLastFour}` : null,
      providerReady,
      senderPhoneNumber: options.senderPhoneNumber || null,
      state: row?.state ?? null,
      verifiedAt: row?.verifiedAt?.toISOString() ?? null,
    };
  }

  async function startVerification(userId: string, input: StartTextingVerificationInput) {
    if (input.consentVersion !== textingConsentVersion) {
      throw new AppError(
        "invalid_request",
        "Refresh nohmi and review the current SMS consent before requesting a code.",
      );
    }
    const twilio = requireProvider();
    const phone = normalizeTextingPhoneNumber(input);
    if (!verificationSends.check(userId).allowed)
      throw new AppError("rate_limited", "Too many code requests. Try again in a few minutes.");
    const expiresAt = new Date(now().getTime() + 10 * 60_000);
    const [createdChallenge] = await options.db.transaction(async (tx) => {
      await tx
        .update(textingVerificationChallenges)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(textingVerificationChallenges.userId, userId),
            inArray(textingVerificationChallenges.status, ["starting", "pending", "uncertain"]),
          ),
        );
      return tx
        .insert(textingVerificationChallenges)
        .values({
          consentVersion: input.consentVersion,
          country: phone.country,
          encryptedPhoneNumber: encryptJson({ e164: phone.e164 }, options.encryptionKey),
          expiresAt,
          phoneFingerprint: fingerprint(phone.e164),
          phoneLastFour: phone.lastFour,
          providerVerificationSid: null,
          status: "starting",
          userId,
        })
        .returning();
    });
    const challenge = requireDatabaseRecord(
      createdChallenge,
      "Could not create a verification challenge.",
    );
    try {
      const verification = await twilio.startVerification(phone.e164);
      const [pending] = await options.db
        .update(textingVerificationChallenges)
        .set({ providerVerificationSid: verification.sid, status: "pending" })
        .where(
          and(
            eq(textingVerificationChallenges.id, challenge.id),
            eq(textingVerificationChallenges.status, "starting"),
          ),
        )
        .returning();
      const ready = requireDatabaseRecord(
        pending,
        "Could not finalize the verification challenge.",
      );
      return {
        expiresAt: expiresAt.toISOString(),
        id: ready.id,
        maskedPhoneNumber: `••• ••• ${phone.lastFour}`,
        status: "pending" as const,
      };
    } catch (error) {
      await options.db
        .update(textingVerificationChallenges)
        .set({ status: "uncertain" })
        .where(
          and(
            eq(textingVerificationChallenges.id, challenge.id),
            eq(textingVerificationChallenges.status, "starting"),
          ),
        )
        .catch(() => undefined);
      throw error;
    }
  }

  async function checkVerification(userId: string, challengeId: string, code: string) {
    const twilio = requireProvider();
    const challenge = await options.db.query.textingVerificationChallenges.findFirst({
      where: and(
        eq(textingVerificationChallenges.id, challengeId),
        eq(textingVerificationChallenges.userId, userId),
      ),
    });
    if (challenge?.status !== "pending" || !challenge.providerVerificationSid)
      throw new AppError("not_found", "Verification challenge not found.");
    if (challenge.expiresAt <= now())
      throw new AppError("invalid_request", "The verification code expired. Request a new one.");
    const status = await twilio.checkVerification(challenge.providerVerificationSid, code);
    if (status !== "approved") {
      if (status === "failed")
        await options.db
          .update(textingVerificationChallenges)
          .set({ status: "failed" })
          .where(eq(textingVerificationChallenges.id, challenge.id));
      throw new AppError("invalid_request", "That verification code was not accepted.");
    }
    try {
      await options.db.transaction(async (tx) => {
        await lockTextingOwner(tx, userId);
        const { e164 } = decryptJson<EncryptedPhone>(
          challenge.encryptedPhoneNumber,
          options.encryptionKey,
        );
        await assertPhoneAvailable(tx, e164, options.encryptionKey, userId);
        // Atomically claim the still-pending challenge before changing consent.
        // UPDATE locks the row and rechecks the predicate after concurrent cancellation.
        const [claimed] = await tx
          .update(textingVerificationChallenges)
          .set({ approvedAt: now(), status: "approved" })
          .where(
            and(
              eq(textingVerificationChallenges.id, challenge.id),
              eq(textingVerificationChallenges.userId, userId),
              eq(textingVerificationChallenges.status, "pending"),
              gt(textingVerificationChallenges.expiresAt, now()),
            ),
          )
          .returning({ id: textingVerificationChallenges.id });
        if (!claimed)
          throw new AppError(
            "invalid_request",
            "The verification challenge is no longer pending. Request a new code.",
          );
        const blocked = await tx.query.textingConsentEvents.findFirst({
          orderBy: [
            desc(textingConsentEvents.occurredAt),
            desc(
              sql<number>`CASE WHEN ${textingConsentEvents.kind} IN ('provider_stop', 'provider_block') THEN 1 ELSE 0 END`,
            ),
            desc(textingConsentEvents.createdAt),
            desc(textingConsentEvents.id),
          ],
          where: and(
            eq(textingConsentEvents.phoneFingerprint, challenge.phoneFingerprint),
            inArray(textingConsentEvents.kind, [
              "provider_stop",
              "provider_start",
              "provider_block",
            ]),
          ),
        });
        const existing = await tx.query.textingConnections.findFirst({
          where: eq(textingConnections.userId, userId),
        });
        const state =
          blocked?.kind === "provider_stop" || blocked?.kind === "provider_block"
            ? "opted_out"
            : "active";
        let connectionId: string;
        if (existing) {
          connectionId = existing.id;
          await tx
            .update(textingConnections)
            .set({
              consentEpoch: existing.consentEpoch + 1,
              consentVersion: challenge.consentVersion,
              country: challenge.country,
              disconnectedAt: null,
              encryptedPhoneNumber: challenge.encryptedPhoneNumber,
              optedOutAt: state === "opted_out" ? now() : null,
              phoneFingerprint: challenge.phoneFingerprint,
              phoneLastFour: challenge.phoneLastFour,
              state,
              updatedAt: now(),
              verifiedAt: now(),
            })
            .where(eq(textingConnections.id, existing.id));
          await cancelQueuedAgentMessages(tx, userId);
        } else {
          const [createdConnection] = await tx
            .insert(textingConnections)
            .values({
              consentVersion: challenge.consentVersion,
              country: challenge.country,
              encryptedPhoneNumber: challenge.encryptedPhoneNumber,
              phoneFingerprint: challenge.phoneFingerprint,
              phoneLastFour: challenge.phoneLastFour,
              state,
              userId,
              verifiedAt: now(),
            })
            .returning({ id: textingConnections.id });
          const created = requireDatabaseRecord(createdConnection, "Connection insert failed.");
          connectionId = created.id;
        }
        await tx.insert(textingConsentEvents).values({
          connectionId,
          kind: "verified_opt_in",
          occurredAt: now(),
          phoneFingerprint: challenge.phoneFingerprint,
          source: "nohmi",
          userId,
        });
      });
    } catch (error) {
      if (isUniqueViolation(error))
        throw new AppError(
          "conflict",
          "That phone number is already connected to another nohmi account.",
        );
      /* v8 ignore next -- unexpected database failures propagate through the shared API error boundary */
      throw error;
    }
    return publicConnection(await connectionRow(userId));
  }

  async function disconnect(
    userId: string,
    principal?: Principal,
    requestId: string = crypto.randomUUID(),
  ) {
    if (principal && principal.userId !== userId)
      throw new AppError("forbidden", "The Texting connection belongs to another owner.");
    if (principal) await requireWorkspaceExecution(options.db, principal, "texting", now());
    const row = await connectionRow(userId);
    const phoneFingerprint = row?.phoneFingerprint;
    if (!row || !phoneFingerprint) return;
    await options.db.transaction(async (tx) => {
      if (principal) await requireWorkspaceExecution(tx, principal, "texting", now());
      await tx
        .update(textingConnections)
        .set({ disconnectedAt: now(), state: "disconnected", updatedAt: now() })
        .where(eq(textingConnections.id, row.id));
      await cancelQueuedAgentMessages(tx, userId);
      if (principal)
        await tx.insert(auditEvents).values(
          auditValues({
            action: "texting.disconnected",
            before: { state: row.state },
            after: { state: "disconnected" },
            entityId: row.id,
            entityType: "texting_connection",
            principal,
            requestId,
          }),
        );
      await tx.insert(textingConsentEvents).values({
        connectionId: row.id,
        kind: "disconnected",
        occurredAt: now(),
        phoneFingerprint,
        source: "nohmi",
        userId,
      });
    });
  }

  async function conversation(
    principal: Principal,
    timeZone: string,
    query: TextConversationQuery,
  ): Promise<TextConversationPage> {
    const row = await connectionRow(principal.userId);
    const current = now();
    if (!row && (query.aroundCursor || query.beforeCursor || query.afterCursor))
      throw new AppError("invalid_request", "Conversation cursor not found.");
    if (!row)
      return {
        asOf: current.toISOString(),
        connection: publicConnection(undefined),
        conversationReceipt: null,
        currentLocalDateTime: formatTextLocalTime(current, timeZone),
        earlierCursor: null,
        hasEarlierMessages: false,
        messages: [],
        newerCursor: null,
        timeZone,
      };
    const cursorId = query.beforeCursor ?? query.afterCursor ?? query.aroundCursor;
    const cursor = cursorId
      ? await options.db.query.textMessages.findFirst({
          where: and(eq(textMessages.connectionId, row.id), eq(textMessages.id, cursorId)),
        })
      : undefined;
    if (cursorId && !cursor)
      throw new AppError("invalid_request", "Conversation cursor not found.");
    const beforeCondition = cursor
      ? or(
          lt(textMessages.occurredAt, cursor.occurredAt),
          and(eq(textMessages.occurredAt, cursor.occurredAt), lt(textMessages.id, cursor.id)),
        )
      : undefined;
    const afterCondition = cursor
      ? or(
          gt(textMessages.occurredAt, cursor.occurredAt),
          and(eq(textMessages.occurredAt, cursor.occurredAt), gt(textMessages.id, cursor.id)),
        )
      : undefined;
    const conditions = and(
      eq(textMessages.connectionId, row.id),
      query.workspace
        ? sql`${textMessages.workspaces} @> ${JSON.stringify([query.workspace])}::jsonb`
        : undefined,
      query.beforeCursor ? beforeCondition : query.afterCursor ? afterCondition : undefined,
    );
    const messages = query.aroundCursor
      ? []
      : query.afterCursor
        ? await options.db
            .select()
            .from(textMessages)
            .where(conditions)
            .orderBy(asc(textMessages.occurredAt), asc(textMessages.id))
            .limit(query.limit + 1)
        : await options.db
            .select()
            .from(textMessages)
            .where(conditions)
            .orderBy(desc(textMessages.occurredAt), desc(textMessages.id))
            .limit(query.limit + 1);
    const selected = messages.slice(0, query.limit);
    let visible = query.afterCursor ? selected : selected.reverse();
    let aroundHasEarlier = false;
    let aroundHasNewer = false;
    if (query.aroundCursor && cursor) {
      if (query.workspace && !cursor.workspaces.includes(query.workspace))
        throw new AppError("invalid_request", "Conversation cursor not found.");
      const olderLimit = Math.floor((query.limit - 1) / 2);
      const newerLimit = query.limit - olderLimit - 1;
      const [older, newer] = await Promise.all([
        options.db
          .select()
          .from(textMessages)
          .where(and(conditions, beforeCondition))
          .orderBy(desc(textMessages.occurredAt), desc(textMessages.id))
          .limit(olderLimit + 1),
        options.db
          .select()
          .from(textMessages)
          .where(and(conditions, afterCondition))
          .orderBy(asc(textMessages.occurredAt), asc(textMessages.id))
          .limit(newerLimit + 1),
      ]);
      aroundHasEarlier = older.length > olderLimit;
      aroundHasNewer = newer.length > newerLimit;
      visible = [...older.slice(0, olderLimit).reverse(), cursor, ...newer.slice(0, newerLimit)];
    }
    const firstVisible = visible[0];
    const lastVisible = visible.at(-1);
    const hasExtra = messages.length > query.limit;
    const hasEarlier = query.aroundCursor
      ? aroundHasEarlier
      : Boolean((query.afterCursor && firstVisible) || hasExtra);
    const hasNewer = query.aroundCursor
      ? aroundHasNewer
      : Boolean((query.beforeCursor && lastVisible) || (query.afterCursor && hasExtra));
    const receipt =
      cursorId || query.workspace || !row.verifiedAt
        ? null
        : issueConversationReceipt(
            {
              actorId: principal.actorId,
              connectionId: row.id,
              consentEpoch: row.consentEpoch,
              exp: current.getTime() + 5 * 60_000,
              revision: row.conversationRevision,
              timeZone,
              userId: principal.userId,
            },
            options.encryptionKey,
          );
    return {
      asOf: current.toISOString(),
      connection: publicConnection(row),
      conversationReceipt: receipt,
      currentLocalDateTime: formatTextLocalTime(current, timeZone),
      earlierCursor: hasEarlier ? (firstVisible?.id ?? null) : null,
      hasEarlierMessages: hasEarlier,
      messages: visible.map((message) => ({
        workspaces: message.workspaces,
        senderKind: message.senderKind ?? (message.direction === "inbound" ? "human" : "system"),
        replyToMessageIds: message.replyToMessageIds,
        classifiedAt: message.classifiedAt?.toISOString() ?? null,
        actualSegments: message.actualSegments,
        contentKind: message.contentKind,
        deliveredAt: message.deliveredAt?.toISOString() ?? null,
        direction: message.direction,
        id: message.id,
        localDateTime: formatTextLocalTime(message.occurredAt, timeZone),
        occurredAt: message.occurredAt.toISOString(),
        occurredAtSource: message.occurredAtSource,
        predictedSegments: message.predictedSegments,
        sentAt: message.sentAt?.toISOString() ?? null,
        seriesId: message.seriesId,
        seriesPart: message.seriesPart,
        seriesTotal: message.seriesTotal,
        status: message.status,
        text: message.body,
      })),
      newerCursor: hasNewer ? (lastVisible?.id ?? null) : null,
      timeZone,
    };
  }

  function reviewToken(body: string, level: "review" | "exceptional") {
    return createHmac("sha256", options.encryptionKey)
      .update(`${level}:${sha256(body)}`)
      .digest("base64url");
  }

  /**
   * A send without a receipt, checked under the connection lock. The sender hasn't shown that it
   * read the conversation, so it may not talk past a text the person sent or repeat itself.
   */
  async function requireUnpromptedSend(
    tx: NotificationTransaction,
    connectionId: string,
    body: string,
  ) {
    // Ordinary texts carry a claim; STOP, START and HELP don't. Both sides are ordered by when nohmi
    // stored them, so a webhook that arrives late still counts as unread.
    const [unread] = await tx
      .select({ id: textMessages.id })
      .from(textMessages)
      .innerJoin(textInboundClaims, eq(textInboundClaims.messageId, textMessages.id))
      .where(
        and(
          eq(textMessages.connectionId, connectionId),
          eq(textMessages.occurredAtSource, "provider"),
          sql`NOT EXISTS (
            SELECT 1 FROM text_messages answer
            WHERE answer.connection_id = ${textMessages.connectionId}
              AND answer.direction = 'outbound'
              AND answer.sender_kind IS DISTINCT FROM 'system'
              AND answer.status NOT IN ('failed', 'undelivered')
              AND answer.created_at > ${textMessages.createdAt}
          )`,
        ),
      )
      .limit(1);
    if (unread)
      throw new AppError(
        "conflict",
        "The person texted and nothing has gone back yet. Read the conversation, then send with its receipt.",
      );
    const [repeated] = await tx
      .select({ id: textMessages.id, status: textMessages.status })
      .from(textMessages)
      .where(
        and(
          eq(textMessages.connectionId, connectionId),
          smsOutbound,
          inArray(textMessages.body, [body, `${body}${optOutLine}`]),
          gte(textMessages.createdAt, new Date(now().getTime() - repeatWindowMs)),
          notInArray(textMessages.status, ["failed", "undelivered"]),
        ),
      )
      .limit(1);
    if (repeated)
      throw new AppError(
        "conflict",
        "This exact text already went out or is on its way. Don't send it again; read the conversation for its status.",
        {
          messageId: repeated.id,
          status: repeated.status,
        },
      );
  }

  async function send(principal: Principal, timeZone: string, input: SendTextMessageInput) {
    const twilio = requireProvider();
    const row = await connectionRow(principal.userId);
    if (row?.state !== "active")
      throw new AppError(
        "forbidden",
        "Texting is not active. The user may need to reply START or reconnect.",
      );
    const checkReceipt = (receipt: string, connection: typeof row) =>
      verifyConversationReceipt(
        receipt,
        {
          actorId: principal.actorId,
          connectionId: connection.id,
          consentEpoch: connection.consentEpoch,
          revision: connection.conversationRevision,
          timeZone,
          userId: principal.userId,
        },
        options.encryptionKey,
        now(),
      );
    if (input.conversationReceipt) checkReceipt(input.conversationReceipt, row);
    const isSeries = input.seriesId || input.seriesPart || input.seriesTotal;
    if (
      isSeries &&
      (!input.seriesId ||
        !input.seriesPart ||
        !input.seriesTotal ||
        !["structured_data", "requested_large_content"].includes(input.contentKind))
    ) {
      throw new AppError(
        "invalid_request",
        "A 2–3 message series is only for structured data or explicitly requested large content, with complete series fields.",
      );
    }
    const optOut =
      row.consentEpoch > 0 &&
      !(await options.db.query.textMessages.findFirst({
        where: and(eq(textMessages.connectionId, row.id), smsOutbound),
      }));
    const prefix = isSeries ? `nohmi (${input.seriesPart}/${input.seriesTotal}): ` : "nohmi: ";
    const body = `${prefix}${input.body}${optOut ? optOutLine : ""}`;
    const estimate = estimateTwilioSegments(body);
    if (estimate.segments > 10)
      throw new AppError(
        "invalid_request",
        "This text exceeds the 10-bubble maximum. Condense it or use another channel.",
        { predictedSegments: estimate.segments },
      );
    if (estimate.segments === 3 && !input.necessity)
      throw new AppError("conflict", "Three bubbles require a concise necessity explanation.", {
        predictedSegments: estimate.segments,
      });
    if (
      estimate.segments >= 4 &&
      estimate.segments <= 6 &&
      input.lengthReviewToken !== reviewToken(body, "review")
    )
      throw new AppError(
        "conflict",
        "This unusually long text requires an explicit review and retry.",
        { lengthReviewToken: reviewToken(body, "review"), predictedSegments: estimate.segments },
      );
    if (estimate.segments >= 7 && input.exceptionalLengthToken !== reviewToken(body, "exceptional"))
      throw new AppError(
        "conflict",
        "Seven to ten bubbles are exceptional. Confirm necessity and retry with the supplied token.",
        {
          exceptionalLengthToken: reviewToken(body, "exceptional"),
          predictedSegments: estimate.segments,
        },
      );
    const { createdMessage, phone, phoneFingerprint } = await options.db.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(textingConnections)
        .where(eq(textingConnections.userId, principal.userId))
        .for("update")
        .limit(1);
      if (locked?.state !== "active" || !locked.encryptedPhoneNumber || !locked.phoneFingerprint)
        throw new AppError(
          "forbidden",
          "Texting is not active. The user may need to reply START or reconnect.",
        );
      if (input.conversationReceipt) checkReceipt(input.conversationReceipt, locked);
      else await requireUnpromptedSend(tx, locked.id, `${prefix}${input.body}`);
      // Counted under the lock, so sends at the same moment can't each see room for one more.
      const recent = await tx
        .select()
        .from(textMessages)
        .where(
          and(
            eq(textMessages.userId, principal.userId),
            smsOutbound,
            gte(textMessages.createdAt, new Date(now().getTime() - 24 * 60 * 60_000)),
          ),
        );
      if (smsBudgetExceeded(recent, now(), estimate.segments))
        throw new AppError("rate_limited", "Texting quota reached. Try again later.");
      const replyToMessageIds = input.replyToMessageIds ?? [];
      if (new Set(replyToMessageIds).size !== replyToMessageIds.length)
        throw new AppError("invalid_request", "Reply references must be distinct.");
      if (replyToMessageIds.length) {
        const referenced = await tx
          .select({ id: textMessages.id })
          .from(textMessages)
          .where(
            and(
              eq(textMessages.userId, principal.userId),
              eq(textMessages.connectionId, locked.id),
              inArray(textMessages.id, replyToMessageIds),
              sql`${textMessages.occurredAt} <= ${now()}`,
            ),
          );
        if (referenced.length !== replyToMessageIds.length)
          throw new AppError(
            "invalid_request",
            "Reply references must be earlier messages in this conversation.",
          );
      }
      const [created] = await tx
        .insert(textMessages)
        .values({
          workspaces: [...new Set(input.workspaces ?? [])].sort(),
          replyToMessageIds,
          classifiedAt: input.workspaces ? now() : null,
          body,
          connectionId: locked.id,
          contentKind: input.contentKind,
          senderKind: principal.actorType === "agent" ? "agent" : "human",
          direction: "outbound",
          occurredAt: now(),
          occurredAtSource: "nohmi",
          predictedSegments: estimate.segments,
          seriesId: input.seriesId,
          seriesPart: input.seriesPart,
          seriesTotal: input.seriesTotal,
          status: "queued",
          userId: principal.userId,
        })
        .returning();
      await tx
        .update(textingConnections)
        .set({ conversationRevision: locked.conversationRevision + 1, updatedAt: now() })
        .where(eq(textingConnections.id, locked.id));
      return {
        createdMessage: created,
        phoneFingerprint: locked.phoneFingerprint,
        phone: decryptJson<EncryptedPhone>(locked.encryptedPhoneNumber, options.encryptionKey).e164,
      };
    });
    const pendingMessage = requireDatabaseRecord(
      createdMessage,
      "Could not store the outgoing text message.",
    );
    return submitMessage(pendingMessage, phone, phoneFingerprint, twilio);
  }

  async function submitMessage(
    pendingMessage: typeof textMessages.$inferSelect,
    phone: string,
    phoneFingerprint: string,
    twilio: TwilioConnector,
  ) {
    const body = pendingMessage.body;
    let providerMessage: TwilioMessage;
    try {
      providerMessage = await twilio.sendMessage({
        body,
        statusCallback: `${options.apiBaseUrl}/v1/webhooks/twilio/message-status`,
        to: phone,
      });
    } catch (error) {
      if (typeof error === "object" && error && "code" in error && error.code === 21610) {
        await options.db
          .update(textMessages)
          .set({ status: "failed", updatedAt: now() })
          .where(eq(textMessages.id, pendingMessage.id));
        await options.db.transaction(async (tx) => {
          const [currentConnection] = await tx
            .select()
            .from(textingConnections)
            .where(
              and(
                eq(textingConnections.phoneFingerprint, phoneFingerprint),
                ne(textingConnections.state, "disconnected"),
              ),
            )
            .for("update")
            .limit(1);
          if (currentConnection) {
            await tx
              .update(textingConnections)
              .set({
                consentEpoch: currentConnection.consentEpoch + 1,
                optedOutAt: now(),
                state: "opted_out",
                updatedAt: now(),
              })
              .where(eq(textingConnections.id, currentConnection.id));
            await cancelQueuedAgentMessages(tx, currentConnection.userId);
          }
          await tx.insert(textingConsentEvents).values({
            connectionId: currentConnection?.id,
            kind: "provider_block",
            occurredAt: now(),
            phoneFingerprint,
            source: "twilio",
            userId: currentConnection?.userId,
          });
        });
        throw new AppError(
          "forbidden",
          "Twilio reports this recipient has opted out. They must reply START before nohmi can text again.",
        );
      }
      const status =
        typeof error === "object" &&
        error &&
        "status" in error &&
        typeof error.status === "number" &&
        error.status >= 400 &&
        error.status < 500
          ? "failed"
          : "unknown";
      await options.db
        .update(textMessages)
        .set({ status, updatedAt: now() })
        .where(eq(textMessages.id, pendingMessage.id));
      throw error;
    }
    const [message] = await options.db
      .update(textMessages)
      .set({
        providerMessageSid: providerMessage.sid,
        providerSubmittedAt:
          providerMessage.dateCreated instanceof Date &&
          Number.isFinite(providerMessage.dateCreated.getTime())
            ? providerMessage.dateCreated
            : null,
        status: providerMessage.status === "queued" ? "queued" : "accepted",
        updatedAt: now(),
      })
      .where(eq(textMessages.id, pendingMessage.id))
      .returning();
    const stored = requireDatabaseRecord(message, "Could not finalize the outgoing text message.");
    return {
      ...stored,
      senderKind:
        stored.senderKind ??
        (stored.direction === "inbound" ? ("human" as const) : ("system" as const)),
    };
  }

  /** Internal notification handoff. The coordinator commits its fenced attempt and message link
   * in the same transaction as this queued message, before the single provider submission. */
  async function sendNotification(
    userId: string,
    prepare: (
      tx: NotificationTransaction,
      connection: typeof textingConnections.$inferSelect,
    ) => Promise<{ body: string; queued: (messageId: string) => Promise<void> } | null>,
  ) {
    const twilio = requireProvider();
    const queued = await options.db.transaction(async (tx) => {
      // T-local serialization precedes the connection. Non-key mode permits consent/message
      // foreign-key checks; this is not a shared Finance transaction protocol.
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for("no key update");
      if (!user) throw new AppError("not_found", "Account not found.");
      const [connection] = await tx
        .select()
        .from(textingConnections)
        .where(eq(textingConnections.userId, userId))
        .for("update")
        .limit(1);
      if (
        connection?.state !== "active" ||
        !connection.encryptedPhoneNumber ||
        !connection.phoneFingerprint
      )
        throw new AppError("forbidden", "Texting consent is not active.");
      const prepared = await prepare(tx, connection);
      if (!prepared) return null;
      const first = !(await tx.query.textMessages.findFirst({
        where: and(eq(textMessages.connectionId, connection.id), smsOutbound),
      }));
      const body = `${prepared.body}${first ? "\nReply STOP to unsubscribe." : ""}`;
      const estimate = estimateTwilioSegments(body);
      if (estimate.segments > 3)
        throw new AppError("invalid_request", "Notification exceeds the short-message limit.");
      const recent = await tx
        .select()
        .from(textMessages)
        .where(
          and(
            eq(textMessages.userId, userId),
            smsOutbound,
            gte(textMessages.createdAt, new Date(now().getTime() - 86400000)),
          ),
        );
      if (smsBudgetExceeded(recent, now(), estimate.segments))
        throw new AppError("rate_limited", "Texting quota reached. Try again later.");
      const [message] = await tx
        .insert(textMessages)
        .values({
          body,
          connectionId: connection.id,
          contentKind: "concise",
          senderKind: "system",
          direction: "outbound",
          occurredAt: now(),
          occurredAtSource: "nohmi",
          predictedSegments: estimate.segments,
          status: "queued",
          userId,
        })
        .returning();
      const stored = requireDatabaseRecord(message, "Could not store the notification message.");
      await prepared.queued(stored.id);
      await tx
        .update(textingConnections)
        .set({ conversationRevision: connection.conversationRevision + 1, updatedAt: now() })
        .where(eq(textingConnections.id, connection.id));
      return {
        message: stored,
        encryptedPhoneNumber: connection.encryptedPhoneNumber,
        phoneFingerprint: connection.phoneFingerprint,
      };
    });
    if (!queued) return null;
    return submitMessage(
      queued.message,
      decryptJson<EncryptedPhone>(queued.encryptedPhoneNumber, options.encryptionKey).e164,
      queued.phoneFingerprint,
      twilio,
    );
  }

  async function inbound(parameters: Record<string, string>) {
    const from = parameters.From;
    const sid = parameters.MessageSid;
    if (!from || !sid) throw new AppError("invalid_request", "Missing Twilio message fields.");
    if (!options.twilio)
      throw new AppError("service_unavailable", "Texting webhooks are not currently available.");
    const routed = await options.db.query.textingConnections.findFirst({
      where: and(
        eq(textingConnections.phoneFingerprint, fingerprint(from)),
        ne(textingConnections.state, "disconnected"),
      ),
    });
    // Reserve the first route for this provider message before the provider lookup and
    // keep it after rejection. A retry may only reach the owner, connection and consent
    // epoch that received the first signed delivery, never a later holder of the number.
    await options.db
      .insert(textInboundDeliveries)
      .values({
        providerMessageSid: sid,
        phoneFingerprint: fingerprint(from),
        connectionId: routed?.id ?? null,
        userId: routed?.userId ?? null,
        consentEpoch: routed?.consentEpoch ?? null,
      })
      .onConflictDoNothing();
    const reservation = await options.db.query.textInboundDeliveries.findFirst({
      where: eq(textInboundDeliveries.providerMessageSid, sid),
    });
    if (!routed || !reservation || reservation.phoneFingerprint !== fingerprint(from)) return;
    const reserved =
      reservation.connectionId === routed.id &&
      reservation.userId === routed.userId &&
      reservation.consentEpoch === routed.consentEpoch;
    const occurredAt = await options.twilio.getMessageOccurredAt(sid);
    if (parameters.To && parameters.To !== options.senderPhoneNumber) return;
    const body = parameters.Body ?? "";
    // Advanced Opt-Out supplies OptOutType even when the configured keyword is not literally
    // STOP/START. Treat Twilio's classification as authoritative and retain Body as the fallback.
    const keyword = (parameters.OptOutType ?? body).trim().toUpperCase();
    await options.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(textingConnections)
        .where(
          and(
            eq(textingConnections.phoneFingerprint, fingerprint(from)),
            ne(textingConnections.state, "disconnected"),
          ),
        )
        .for("update")
        .limit(1);
      if (!row?.phoneFingerprint) return;
      if (keyword === "STOP" || keyword === "START") {
        const [latest] = await tx
          .select()
          .from(textingConsentEvents)
          .where(
            and(
              eq(textingConsentEvents.phoneFingerprint, row.phoneFingerprint),
              inArray(textingConsentEvents.kind, [
                "provider_stop",
                "provider_start",
                "provider_block",
              ]),
            ),
          )
          .orderBy(
            desc(textingConsentEvents.occurredAt),
            desc(
              sql<number>`CASE WHEN ${textingConsentEvents.kind} IN ('provider_stop', 'provider_block') THEN 1 ELSE 0 END`,
            ),
            desc(textingConsentEvents.createdAt),
            desc(textingConsentEvents.id),
          )
          .limit(1);
        const [inserted] = await tx
          .insert(textingConsentEvents)
          .values({
            connectionId: row.id,
            kind: keyword === "STOP" ? "provider_stop" : "provider_start",
            occurredAt,
            phoneFingerprint: row.phoneFingerprint,
            providerEventId: sid,
            source: "twilio",
            userId: row.userId,
          })
          .onConflictDoNothing()
          .returning({ id: textingConsentEvents.id });
        if (!inserted) return;
        await tx
          .insert(textMessages)
          .values({
            userId: row.userId,
            connectionId: row.id,
            providerMessageSid: sid,
            direction: "inbound",
            body,
            status: "delivered",
            occurredAt,
            occurredAtSource: "provider",
          })
          .onConflictDoNothing();
        await tx
          .update(textingConnections)
          .set({ conversationRevision: row.conversationRevision + 1, updatedAt: now() })
          .where(eq(textingConnections.id, row.id));
        const isNewer = !latest || occurredAt.getTime() > latest.occurredAt.getTime();
        const stopWinsTie =
          keyword === "STOP" &&
          latest?.kind === "provider_start" &&
          occurredAt.getTime() === latest.occurredAt.getTime();
        if (isNewer || stopWinsTie) {
          await tx
            .update(textingConnections)
            .set({
              consentEpoch: row.consentEpoch + 1,
              optedOutAt: keyword === "STOP" ? occurredAt : null,
              state: keyword === "STOP" ? "opted_out" : "active",
              updatedAt: now(),
            })
            .where(eq(textingConnections.id, row.id));
          await cancelQueuedAgentMessages(tx, row.userId);
        }
        return;
      }
      // The provider lookup runs outside the lock. A reused phone number cannot
      // transfer a message across owners, verification or opt-out boundaries.
      // STOP/START above must continue to follow provider ordering independently.
      if (
        !reserved ||
        row.id !== routed.id ||
        row.userId !== routed.userId ||
        row.consentEpoch !== routed.consentEpoch ||
        row.state !== "active" ||
        !row.verifiedAt ||
        !(occurredAt > row.verifiedAt)
      )
        return;
      const [restart] = await tx
        .select({ occurredAt: textingConsentEvents.occurredAt })
        .from(textingConsentEvents)
        .where(
          and(
            eq(textingConsentEvents.phoneFingerprint, row.phoneFingerprint),
            eq(textingConsentEvents.kind, "provider_start"),
          ),
        )
        .orderBy(desc(textingConsentEvents.occurredAt))
        .limit(1);
      if (restart && occurredAt <= restart.occurredAt) return;
      const [inserted] = await tx
        .insert(textMessages)
        .values({
          actualSegments: Number(parameters.NumSegments || 1),
          body,
          connectionId: row.id,
          direction: "inbound",
          occurredAt,
          occurredAtSource: "provider",
          providerMessageSid: sid,
          status: "delivered",
          userId: row.userId,
        })
        .onConflictDoNothing()
        .returning();
      if (!inserted) return;
      // This method is registered only behind the signature-validating inbound route.
      // Consent keywords never reach this branch. Disabled Texting keeps transport history
      // while preventing new reply work from becoming agent-readable.
      if (options.enabled && keyword !== "HELP") {
        const [claim] = await tx
          .insert(textInboundClaims)
          .values({
            connectionId: row.id,
            consentEpoch: row.consentEpoch,
            messageId: inserted.id,
            userId: row.userId,
          })
          .returning();
        const [agent] = await tx
          .select()
          .from(textingAgentSettings)
          .where(eq(textingAgentSettings.userId, row.userId));
        if (!claim) throw new Error("Missing signed inbound claim");
        // A claim has one durable owner before the webhook commits. Agent annotations
        // are editable projections, never used to decide which consumer may run.
        const context = /^Finance(?: context)?:\s*/iu.test(body);
        const result = await matchInboundReply(
          tx,
          row,
          claim,
          inserted,
          () => options.enabled,
          now(),
          "webhook",
        );
        if (result.state === "request" && context && !agent) {
          // The explicit prefix and signed body select the existing context dispatcher.
          await tx
            .update(textMessages)
            .set({ workspaces: ["finances"], senderKind: "human", classifiedAt: now() })
            .where(and(eq(textMessages.userId, row.userId), eq(textMessages.id, inserted.id)));
        } else if (result.state === "request" && !agent) {
          // Preserve request ownership across enrollment changes. Never dispatch
          // historical requests or let a new Finance question adopt them.
          await tx.insert(textingAgentQueue).values({
            claimId: claim.id,
            userId: row.userId,
            availableAt: now(),
            cancelledAt: now(),
          });
        } else if (result.state === "request") {
          const availableAt = new Date(now().getTime() + 5000);
          // Debounce the owner's unclaimed burst without shortening provider backoff.
          await tx
            .update(textingAgentQueue)
            .set({ availableAt })
            .where(
              and(
                eq(textingAgentQueue.userId, row.userId),
                queuedSmsClaim(tx, row.userId),
                isNull(textingAgentQueue.runId),
                isNull(textingAgentQueue.cancelledAt),
                lt(textingAgentQueue.availableAt, availableAt),
              ),
            );
          await tx.insert(textingAgentQueue).values({
            claimId: claim.id,
            userId: row.userId,
            availableAt,
            createdAt: now(),
          });
        } else if (result.state !== "pending") {
          // One clarification intent, consumed by the existing consent-checked
          // acknowledgment dispatcher. A shrinking batch cannot turn it into an answer.
          await recordClarification(tx, claim);
        }
      }
      await tx
        .update(textingConnections)
        .set({ conversationRevision: row.conversationRevision + 1, updatedAt: now() })
        .where(eq(textingConnections.id, row.id));
    });
  }

  async function updateStatus(parameters: Record<string, string>) {
    if (!parameters.MessageSid) return;
    const status = parameters.MessageStatus;
    const allowed = [
      "accepted",
      "queued",
      "sending",
      "sent",
      "delivered",
      "undelivered",
      "failed",
    ] as const;
    const normalized = allowed.find((value) => value === status);
    if (!normalized) return;
    const message = await options.db.query.textMessages.findFirst({
      where: eq(textMessages.providerMessageSid, parameters.MessageSid),
    });
    if (!message) return;
    const transitions: Record<string, ReadonlySet<string>> = {
      accepted: new Set(["sending", "sent", "delivered", "undelivered", "failed"]),
      queued: new Set(["accepted", "sending", "sent", "delivered", "undelivered", "failed"]),
      sending: new Set(["sent", "delivered", "undelivered", "failed"]),
      sent: new Set(["delivered", "undelivered"]),
      unknown: new Set(allowed),
    };
    const canAdvance =
      message.status === normalized || Boolean(transitions[message.status]?.has(normalized));
    if (!canAdvance) return;
    await options.db
      .update(textMessages)
      .set({
        actualSegments: parameters.NumSegments ? Number(parameters.NumSegments) : undefined,
        deliveredAt: normalized === "delivered" ? now() : undefined,
        sentAt: ["sent", "delivered"].includes(normalized) ? now() : undefined,
        status: normalized,
        updatedAt: now(),
      })
      .where(eq(textMessages.providerMessageSid, parameters.MessageSid));
  }

  return {
    checkVerification,
    conversation,
    disconnect,
    getConnection: async (userId: string) => publicConnection(await connectionRow(userId)),
    inbound,
    send,
    sendNotification,
    startVerification,
    updateStatus,
  };
}
