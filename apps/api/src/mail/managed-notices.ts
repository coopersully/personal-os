import {
  calendarAccounts,
  type Database,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  managedMailDecisions,
  managedMailNotices,
  managedMailProfiles,
  notificationPreferences,
  textingConnections,
  todayDashboardSettings,
  users,
} from "@personal-os/database";
import {
  addLocalDays,
  defaultNotificationPreferences,
  isNotificationQuietAt,
  localDateAt,
  localDateTimeToUtc,
  type ManagedMailDecision,
  type ManagedMailProfile,
  managedMailMuteKey,
  normalizeManagedMailProfile,
  notificationPreferencesSchema,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { createTextingService } from "../texting/service.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Notice = typeof managedMailNotices.$inferSelect;
const pending = eq(managedMailNotices.state, "pending");

export function mailDigestTime(now: Date, zone: string, hour: number) {
  const day = localDateAt(now, zone);
  const today = localDateTimeToUtc(day, hour * 60, zone);
  return today > now ? today : localDateTimeToUtc(addLocalDays(day, 1), hour * 60, zone);
}
export function mailNoticeTier(
  card: ManagedMailDecision,
  profile: ManagedMailProfile,
  now: Date,
  digest: Date,
) {
  if (!profile.setupComplete || card.state !== "open" || card.urgency === "silent") return "silent";
  if (["delivery", "receipt", "promotion"].includes(card.category) && !card.consequential)
    return "silent";
  if (
    card.category === "follow_up" &&
    card.expectedReplyAt &&
    Date.parse(card.expectedReplyAt) > now.getTime()
  )
    return "silent";
  if (card.urgency !== "urgent") return "digest";
  const deadline = card.deadlineAt && Date.parse(card.deadlineAt);
  if (deadline && deadline > now.getTime() && deadline <= digest.getTime()) return "urgent";
  // A deadline before the next digest always interrupts: waiting would miss it.
  // Otherwise the person's interrupt setting decides.
  return profile.interrupt === "as_it_happens" ||
    (profile.interrupt === "when_it_cant_wait" && card.consequential)
    ? "urgent"
    : "digest";
}

async function settings(tx: Tx, userId: string, now: Date) {
  const consent = await tx.query.mailWorkspaceSettings.findFirst({
    columns: { decisionTexts: true },
    where: eq(mailWorkspaceSettings.userId, userId),
  });
  if (!consent?.decisionTexts) return null;
  const owner = await tx.query.users.findFirst({
    columns: { planningTimezone: true },
    where: eq(users.id, userId),
  });
  if (!owner?.planningTimezone) return null;
  const global = await tx.query.notificationPreferences.findFirst({
    where: and(
      eq(notificationPreferences.userId, userId),
      eq(notificationPreferences.scope, "global"),
    ),
  });
  const prefs = global
    ? notificationPreferencesSchema.safeParse(global.preferences).data
    : defaultNotificationPreferences;
  if (!prefs?.enabled) return null;
  const today = await tx.query.todayDashboardSettings.findFirst({
    columns: { morningHour: true },
    where: eq(todayDashboardSettings.userId, userId),
  });
  return {
    prefs,
    zone: owner.planningTimezone,
    digest: mailDigestTime(now, owner.planningTimezone, today?.morningHour ?? 8),
  };
}
function actionKey(card: ManagedMailDecision, tier: string) {
  return JSON.stringify([
    card.obligationKey,
    card.category,
    tier,
    card.deadlineAt,
    card.expectedReplyAt,
    card.consequential ? card.sourceMessageId : null,
  ]);
}
/** Shares the ledger transaction. Every channel submission is tied to the consent epoch at enqueue. */
export async function syncManagedMailNotice(
  tx: Tx,
  userId: string,
  card: ManagedMailDecision,
  profile: ManagedMailProfile,
  now: Date,
) {
  const target = and(
    eq(managedMailNotices.userId, userId),
    eq(managedMailNotices.threadId, card.threadId),
    pending,
  );
  const policy = await settings(tx, userId, now);
  const tier = policy && mailNoticeTier(card, profile, now, policy.digest);
  if (!policy || !tier || tier === "silent") {
    await tx.update(managedMailNotices).set({ state: "suppressed" }).where(target);
    return;
  }
  const key = actionKey(card, tier);
  await tx
    .update(managedMailNotices)
    .set({ state: "suppressed" })
    .where(and(target, ne(managedMailNotices.actionKey, key)));
  const conn = await tx.query.textingConnections.findFirst({
    columns: { id: true, consentEpoch: true, state: true, encryptedPhoneNumber: true },
    where: eq(textingConnections.userId, userId),
  });
  if (conn?.state !== "active" || !conn.encryptedPhoneNumber) return;
  await tx
    .insert(managedMailNotices)
    .values({
      userId,
      threadId: card.threadId,
      actionKey: key,
      dueAt: tier === "urgent" ? now : policy.digest,
      connectionId: conn.id,
      consentEpoch: conn.consentEpoch,
    })
    .onConflictDoUpdate({
      target: [
        managedMailNotices.userId,
        managedMailNotices.threadId,
        managedMailNotices.actionKey,
      ],
      set: { state: "pending", failures: 0, dueAt: tier === "urgent" ? now : policy.digest },
      setWhere: sql`${managedMailNotices.state} = 'suppressed' AND ${managedMailNotices.connectionId} = ${conn.id}::uuid AND ${managedMailNotices.consentEpoch} = ${conn.consentEpoch}`,
    });
}
export function createManagedMailNoticeDispatcher(options: {
  db: Database;
  now: () => Date;
  enabled: () => boolean;
  origin: string;
  texting: Pick<ReturnType<typeof createTextingService>, "sendNotification">;
}) {
  const { db, now } = options;
  const link = new URL("/mail/decisions", options.origin).href;
  return async (continuing: () => boolean) => {
    if (!options.enabled() || !continuing()) return;
    const due = and(pending, lte(managedMailNotices.dueAt, now()));
    const batch = await db
      .select()
      .from(managedMailNotices)
      .where(due)
      .orderBy(asc(managedMailNotices.dueAt), asc(managedMailNotices.id))
      .limit(100);
    for (const userId of new Set(batch.map((n) => n.userId))) {
      if (!options.enabled() || !continuing()) break;
      const ids = batch.filter((n) => n.userId === userId).map((n) => n.id);
      const current = and(
        eq(managedMailNotices.userId, userId),
        inArray(managedMailNotices.id, ids),
        due,
      );
      try {
        await options.texting.sendNotification(userId, async (tx, connection) => {
          if (!options.enabled() || !continuing()) return null;
          const rows = await tx.select().from(managedMailNotices).where(current).for("update");
          if (!rows.length) return null;
          const policy = await settings(tx, userId, now());
          const profile = await tx.query.managedMailProfiles.findFirst({
            where: eq(managedMailProfiles.userId, userId),
          });
          const ready: Notice[] = [];
          for (const row of rows) {
            const [record] = await tx
              .select({ card: managedMailDecisions.card })
              .from(managedMailDecisions)
              .innerJoin(
                mailThreads,
                and(
                  eq(mailThreads.id, managedMailDecisions.threadId),
                  isNull(mailThreads.deletedAt),
                ),
              )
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
                  eq(managedMailDecisions.threadId, row.threadId),
                  eq(managedMailDecisions.userId, userId),
                ),
              );
            const [latest] = record
              ? await tx
                  .select({ id: mailMessages.id })
                  .from(mailMessages)
                  .where(eq(mailMessages.threadId, row.threadId))
                  .orderBy(desc(mailMessages.receivedAt), desc(mailMessages.id))
                  .limit(1)
              : [];
            const tier =
              record &&
              policy &&
              profile &&
              mailNoticeTier(
                record.card,
                normalizeManagedMailProfile(profile.profile),
                now(),
                policy.digest,
              );
            if (
              !record ||
              latest?.id !== record.card.sourceMessageId ||
              !profile ||
              !policy ||
              !tier ||
              tier === "silent" ||
              (!record.card.consequential &&
                record.card.urgency !== "urgent" &&
                profile.mutedCategories.includes(managedMailMuteKey(record.card))) ||
              row.connectionId !== connection.id ||
              row.consentEpoch !== connection.consentEpoch
            ) {
              await tx
                .update(managedMailNotices)
                .set({ state: "suppressed" })
                .where(eq(managedMailNotices.id, row.id));
            } else if (actionKey(record.card, tier) !== row.actionKey) {
              await syncManagedMailNotice(
                tx,
                userId,
                record.card,
                normalizeManagedMailProfile(profile.profile),
                now(),
              );
            } else if (isNotificationQuietAt(policy.prefs, now(), policy.zone)) {
              await tx
                .update(managedMailNotices)
                .set({ dueAt: new Date(now().getTime() + 60_000) })
                .where(eq(managedMailNotices.id, row.id));
            } else ready.push(row);
          }
          if (!ready.length) return null;
          return {
            body: `Mail has ${ready.length === 1 ? "a decision" : ready.length + " decisions"} for you to review. ${link}`,
            queued: async (messageId) => {
              await tx
                .update(managedMailNotices)
                .set({ state: "submitted", messageId })
                .where(
                  inArray(
                    managedMailNotices.id,
                    ready.map((r) => r.id),
                  ),
                );
            },
          };
        });
      } catch (error) {
        for (const notice of batch.filter((n) => n.userId === userId)) {
          const failures = notice.failures + 1;
          await db
            .update(managedMailNotices)
            .set({
              failures,
              state:
                error instanceof AppError && error.code === "forbidden"
                  ? "suppressed"
                  : failures >= 3
                    ? "failed"
                    : "pending",
              dueAt: new Date(now().getTime() + failures * 60_000),
            })
            .where(and(current, eq(managedMailNotices.id, notice.id)));
        }
      }
    }
  };
}
