import {
  type Database,
  financeChatMessages,
  financeContextRevisions,
  financeSmsCompletions,
  notificationPreferences,
  textInboundClaims,
  textingConnections,
  textMessages,
  textReplyBindings,
  users,
} from "@personal-os/database";
import {
  defaultNotificationPreferences,
  notificationEligibility,
  notificationPreferencesSchema,
} from "@personal-os/domain";
import { and, asc, eq, exists, gt, inArray, isNull, or } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { createTextingRecoveryService } from "../texting/recovery-service.js";
import type { createTextingService } from "../texting/service.js";

/** A confirmation this late says nothing useful, and a backlog of them would arrive as a flood. */
const ACKNOWLEDGEMENT_MAX_AGE_MS = 24 * 60 * 60_000;
/** While the person is likely still at their phone, an answer to their text can break quiet hours. */
const DIRECT_REPLY_MS = 15 * 60_000;

/** Receipt-confirmed acknowledgment, atomically paired with its durable Texting message.
 * A queued or uncertain provider delivery never causes another acknowledgment. */
export function createFinanceSmsAcknowledgementDispatcher(options: {
  db: Database;
  recovery: Pick<ReturnType<typeof createTextingRecoveryService>, "inspectClaim">;
  texting: Pick<ReturnType<typeof createTextingService>, "sendNotification">;
  enabled: () => boolean;
  now: () => Date;
}) {
  let cursor: { userId: string; id: string } | null = null;
  return async (shouldContinue: () => boolean = () => true) => {
    if (!options.enabled() || !shouldContinue()) return;
    const accepted = options.db
      .select({ id: textReplyBindings.id })
      .from(textReplyBindings)
      .where(
        and(
          eq(textReplyBindings.userId, textInboundClaims.userId),
          eq(textReplyBindings.inboundClaimId, textInboundClaims.id),
          inArray(textReplyBindings.state, ["accepted", "blocked"]),
        ),
      );
    const rows = await options.db
      .select({ claim: textInboundClaims, completion: financeSmsCompletions })
      .from(textInboundClaims)
      // A stale receipt must not interrupt delivery to unrelated current owners.
      // The locked send path still revalidates consent before creating a message.
      .innerJoin(
        textingConnections,
        and(
          eq(textingConnections.userId, textInboundClaims.userId),
          eq(textingConnections.id, textInboundClaims.connectionId),
          eq(textingConnections.consentEpoch, textInboundClaims.consentEpoch),
          eq(textingConnections.state, "active"),
        ),
      )
      .leftJoin(
        financeSmsCompletions,
        and(
          eq(financeSmsCompletions.userId, textInboundClaims.userId),
          eq(financeSmsCompletions.claimId, textInboundClaims.id),
        ),
      )
      .where(
        and(
          isNull(financeSmsCompletions.acknowledgementMessageId),
          gt(
            textInboundClaims.createdAt,
            new Date(options.now().getTime() - ACKNOWLEDGEMENT_MAX_AGE_MS),
          ),
          or(
            exists(accepted),
            inArray(financeSmsCompletions.disposition, [
              "context_captured",
              "clarification_required",
            ]),
          ),
          cursor
            ? or(
                gt(textInboundClaims.userId, cursor.userId),
                and(
                  eq(textInboundClaims.userId, cursor.userId),
                  gt(textInboundClaims.id, cursor.id),
                ),
              )
            : undefined,
        ),
      )
      .orderBy(asc(textInboundClaims.userId), asc(textInboundClaims.id))
      .limit(25);
    if (!rows.length) cursor = null;
    const failures: unknown[] = [];
    for (const { claim: inboundClaim, completion } of rows) {
      const row = {
        ...inboundClaim,
        financeDisposition: completion?.disposition ?? null,
        financeContextId: completion?.contextId ?? null,
      };
      if (!options.enabled() || !shouldContinue()) break;
      try {
        const receipt = ["context_captured", "clarification_required"].includes(
          row.financeDisposition ?? "",
        )
          ? null
          : await options.recovery.inspectClaim(row.userId, row.messageId);
        if (row.financeDisposition === "context_captured") {
          if (!row.financeContextId) continue;
          const [source] = await options.db
            .select({ id: financeContextRevisions.id })
            .from(financeContextRevisions)
            .where(
              and(
                eq(financeContextRevisions.userId, row.userId),
                eq(financeContextRevisions.contextId, row.financeContextId),
                eq(financeContextRevisions.operationId, row.id),
                eq(financeContextRevisions.requestId, row.messageId),
                eq(financeContextRevisions.sourceKind, "sms"),
              ),
            )
            .limit(1);
          if (!source) continue;
        } else if (
          row.financeDisposition !== "clarification_required" &&
          (!receipt?.children.length ||
            receipt.children.some((child) => !child.terminal) ||
            !receipt.children.some(
              (child) => child.state === "accepted" || child.state === "blocked",
            ))
        )
          continue;
        await options.texting.sendNotification(row.userId, async (tx, connection) => {
          if (
            !options.enabled() ||
            !shouldContinue() ||
            connection.id !== row.connectionId ||
            connection.consentEpoch !== row.consentEpoch
          )
            return null;
          const [stored] = await tx
            .select()
            .from(financeSmsCompletions)
            .where(
              and(
                eq(financeSmsCompletions.claimId, row.id),
                eq(financeSmsCompletions.userId, row.userId),
              ),
            )
            .for("update");
          if (stored?.acknowledgementMessageId) return null;
          const [owner] = await tx.select().from(users).where(eq(users.id, row.userId));
          const preferences = await tx
            .select()
            .from(notificationPreferences)
            .where(eq(notificationPreferences.userId, row.userId));
          const global =
            preferences.find((item) => item.scope === "global")?.preferences ??
            defaultNotificationPreferences;
          const effective = notificationPreferencesSchema.parse(
            preferences.find((item) => item.scope === "finances")?.preferences ?? global,
          );
          if (!owner || !global.enabled) return null;
          const eligibility = notificationEligibility({
            work: {
              work: {
                domain: "finances",
                kind: "question",
                id: row.id,
                revision: "1",
                actionRevision: "1",
              },
              active: true,
              expiresAt: null,
              disclosure: "minimal",
              context: null,
              occurredAt: null,
              destination: "/finances?review=open",
            },
            preferences: effective,
            timeZone: owner.planningTimezone,
            now: options.now(),
            attempts: [],
          });
          const [inbound] = await tx
            .select({ occurredAt: textMessages.occurredAt })
            .from(textMessages)
            .where(and(eq(textMessages.id, row.messageId), eq(textMessages.userId, row.userId)));
          // A direct request for clarification answers the inbound SMS at once. One held back
          // since then waits for the morning like any other text.
          // Consent, disabled preferences and every other eligibility gate still apply.
          if (
            eligibility !== "eligible" &&
            !(
              eligibility === "quiet_hours" &&
              row.financeDisposition === "clarification_required" &&
              inbound &&
              options.now().getTime() - inbound.occurredAt.getTime() < DIRECT_REPLY_MS
            )
          )
            return null;
          const [chatMessage] =
            row.financeDisposition === "context_captured"
              ? await tx
                  .select({ id: financeChatMessages.id })
                  .from(financeChatMessages)
                  .where(
                    and(
                      eq(financeChatMessages.userId, row.userId),
                      eq(financeChatMessages.sourceOperationId, row.id),
                      eq(financeChatMessages.idempotencyKey, `sms-context:${row.id}`),
                      eq(financeChatMessages.authorKind, "user"),
                    ),
                  )
                  .limit(1)
              : [];
          const acceptedCount = (receipt?.children ?? []).filter(
            (child) => child.state === "accepted",
          ).length;
          const reviewCount = (receipt?.children ?? []).filter(
            (child) => child.state === "blocked" || child.state === "unavailable",
          ).length;
          return {
            body:
              row.financeDisposition === "clarification_required"
                ? "nohmi: I could not safely attach that reply. For new context, send Finance: followed by your note. For a question, include its item number. Approvals require the exact approve/reject choices or the nohmi app."
                : row.financeDisposition === "context_captured"
                  ? `nohmi: Saved your Finance context.${chatMessage ? " Queued in Finance Chat for the next eligible host run." : ""} No transaction, amount or bookkeeping change was assumed. Review or revise it in nohmi.`
                  : acceptedCount === 0
                    ? "nohmi: Your Finance reply could not apply to the current work. No decision was applied. Review the current proposal or question in nohmi."
                    : `nohmi: Saved ${acceptedCount === 1 ? "your reply" : `${acceptedCount} replies`}.${reviewCount ? ` ${reviewCount} other ${reviewCount === 1 ? "reply needs" : "replies need"} review in nohmi.` : ""} Finance maintenance may still be waiting for its host or another decision. Review progress in nohmi.`,
            queued: async (messageId) => {
              await tx
                .update(textMessages)
                .set({
                  workspaces: ["finances"],
                  senderKind: "system",
                  replyToMessageIds: [row.messageId],
                  classifiedAt: options.now(),
                })
                .where(and(eq(textMessages.id, messageId), eq(textMessages.userId, row.userId)));
              await tx
                .update(textMessages)
                .set({ workspaces: ["finances"], senderKind: "human", classifiedAt: options.now() })
                .where(
                  and(eq(textMessages.id, row.messageId), eq(textMessages.userId, row.userId)),
                );

              if (stored)
                await tx
                  .update(financeSmsCompletions)
                  .set({ acknowledgementMessageId: messageId })
                  .where(eq(financeSmsCompletions.claimId, row.id));
              else
                await tx.insert(financeSmsCompletions).values({
                  userId: row.userId,
                  claimId: row.id,
                  connectionId: row.connectionId,
                  disposition: "answer_received",
                  acknowledgementMessageId: messageId,
                });
            },
          };
        });
      } catch (error) {
        // A text ceiling, withdrawn consent or an unavailable provider holds back only this
        // reply; a later pass checks it again. Everyone after it still gets a confirmation.
        if (
          !(
            error instanceof AppError &&
            ["forbidden", "rate_limited", "service_unavailable"].includes(error.code)
          )
        )
          failures.push(error);
      } finally {
        cursor = { userId: row.userId, id: row.id };
      }
    }
    if (failures.length) throw failures[0];
  };
}
