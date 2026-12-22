import { randomUUID } from "node:crypto";
import {
  auditEvents,
  type Database,
  notificationAttemptItems,
  notificationDeliveryAttempts,
  notificationIntents,
  notificationPreferences,
  textingConnections,
  textMessages,
  textReplyBindings,
  users,
} from "@personal-os/database";
import {
  composeNotification,
  defaultNotificationPreferences,
  type FinanceHumanWorkRef,
  financeHumanWorkRefSchema,
  idSchema,
  type NotificationAttemptDetail,
  type NotificationAttemptHistory,
  type NotificationPreferences,
  type NotificationResolution,
  type NotificationStatus,
  type NotificationWork,
  notificationAttemptDetailSchema,
  notificationDiagnosticReasonSchema,
  notificationEligibility,
  notificationPreferencesSchema,
  notificationResolutionSchema,
  publishNotificationInputSchema,
  resetFinanceNotificationPreferencesSchema,
  textingConnectionStateSchema,
  textMessageStatusSchema,
  validateNotificationResolution,
} from "@personal-os/domain";
import { and, asc, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import { heldUpkeepTexts } from "./finance/question-limit.js";
import type {
  NotificationTransaction,
  NotificationWorkResolver,
} from "./notification-work-resolver.js";
import { assertSettingsRevision } from "./settings-save.js";
import { createTextReplyBindings } from "./texting-reply-binding.js";
import type { createTextingService } from "./texting-service.js";
import type { Principal } from "./types.js";
import { requireWorkspaceExecution } from "./workspace-execution.js";

const unavailable = { state: "unavailable", reason: "producer_not_registered" } as const;
const leaseMs = 60_000;

type Options = {
  db: Database;
  origin: string;
  transport: Pick<ReturnType<typeof createTextingService>, "sendNotification">;
  resolveWork?: NotificationWorkResolver;
  /** Runtime activation is separate from resolver registration; production must opt in. */
  deliveryEnabled?: () => boolean;
  now?: () => Date;
};

/** Notification persistence owns delivery truth only. Domain status and disclosure are resolved
 * under domain locks; no domain business operation is performed here. */
export function createNotificationService(options: Options) {
  const url = new URL(options.origin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw new AppError(
      "invalid_request",
      "Notification origin must be an HTTP(S) origin without credentials, query, or fragment.",
    );
  const origin = url.origin;
  const now = options.now ?? (() => new Date());
  function authorize(principal: Principal, write = true) {
    if (
      !principal.scopes.has("texting:read") ||
      (write && !principal.scopes.has("texting:write")) ||
      !principal.scopes.has("finances:read")
    )
      throw new AppError("forbidden", "Notification access requires Texting and Finance access.");
  }
  async function lockUser(tx: NotificationTransaction, userId: string) {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("no key update");
    if (!user) throw new AppError("not_found", "Account not found.");
    return user;
  }
  async function preferences(tx: NotificationTransaction, userId: string) {
    const rows = await tx
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, userId));
    const global =
      rows.find((r) => r.scope === "global")?.preferences ?? defaultNotificationPreferences;
    const override = rows.find((r) => r.scope === "finances")?.preferences;
    const effective = notificationPreferencesSchema.parse(override ?? global);
    // The global disclosure ceiling cannot be widened by a workspace override.
    if (global.detail === "minimal") effective.detail = "minimal";
    if (!global.enabled) effective.enabled = false;
    return { rows, effective };
  }
  async function savePreferences(
    principal: Principal,
    scope: "global" | "finances",
    input: {
      expectedRevision: number | null;
      preferences: NotificationPreferences;
    },
    requestId: string = crypto.randomUUID(),
  ) {
    authorize(principal);
    const value = notificationPreferencesSchema.parse(input.preferences);
    return options.db.transaction(async (tx) => {
      await lockUser(tx, principal.userId);
      await requireWorkspaceExecution(tx, principal, "texting", now());
      const [previous] = await tx
        .select()
        .from(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.userId, principal.userId),
            eq(notificationPreferences.scope, scope),
          ),
        );
      if (
        principal.actorType === "agent" &&
        scope === "global" &&
        value.detail === "context" &&
        (previous?.preferences.detail ?? defaultNotificationPreferences.detail) === "minimal"
      )
        throw new AppError(
          "forbidden",
          "Only the owner can widen the global notification disclosure ceiling.",
        );
      assertSettingsRevision(
        previous?.revision ?? null,
        input.expectedRevision,
        "Notification preferences changed. Reload before saving.",
      );
      // A deleted override must not reuse an old revision when it is recreated.
      const [history] = previous
        ? []
        : await tx
            .select({
              revision: sql<number>`coalesce(max((${auditEvents.before}->>'revision')::integer), 0)`,
            })
            .from(auditEvents)
            .where(
              and(
                eq(auditEvents.userId, principal.userId),
                eq(auditEvents.action, "notifications.preferences.reset"),
                sql`${auditEvents.before}->>'scope' = ${scope}`,
              ),
            );
      const revision = (previous?.revision ?? Number(history?.revision ?? 0)) + 1;
      await tx
        .insert(notificationPreferences)
        .values({ userId: principal.userId, scope, revision, preferences: value })
        .onConflictDoUpdate({
          target: [notificationPreferences.userId, notificationPreferences.scope],
          set: { revision, preferences: value, updatedAt: now() },
        });
      await tx.insert(auditEvents).values(
        auditValues({
          principal,
          requestId,
          action: "notifications.preferences.updated",
          entityType: "notification_preferences",
          entityId: principal.userId,
          before: previous
            ? { scope, revision: previous.revision, preferences: previous.preferences }
            : null,
          after: { scope, revision, preferences: value },
        }),
      );
      return { scope, revision, preferences: value };
    });
  }
  async function resetFinancePreferences(
    principal: Principal,
    input: { expectedRevision: number },
    requestId: string = crypto.randomUUID(),
  ) {
    authorize(principal);
    const { expectedRevision } = resetFinanceNotificationPreferencesSchema.parse(input);
    return options.db.transaction(async (tx) => {
      await lockUser(tx, principal.userId);
      await requireWorkspaceExecution(tx, principal, "texting", now());
      const [previous] = await tx
        .select()
        .from(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.userId, principal.userId),
            eq(notificationPreferences.scope, "finances"),
          ),
        );
      if (!previous)
        throw new AppError(
          "conflict",
          "Notification preferences changed. Reload before resetting.",
        );
      assertSettingsRevision(
        previous.revision,
        expectedRevision,
        "Notification preferences changed. Reload before resetting.",
      );
      await tx
        .delete(notificationPreferences)
        .where(
          and(
            eq(notificationPreferences.userId, principal.userId),
            eq(notificationPreferences.scope, "finances"),
          ),
        );
      await tx.insert(auditEvents).values(
        auditValues({
          principal,
          requestId,
          action: "notifications.preferences.reset",
          entityType: "notification_preferences",
          entityId: principal.userId,
          before: {
            scope: "finances",
            revision: previous.revision,
            preferences: previous.preferences,
          },
          after: { scope: "finances", inherited: true },
        }),
      );
      return { scope: "finances", inherited: true } as const;
    });
  }
  async function resolveBatch(
    tx: NotificationTransaction,
    userId: string,
    refs: FinanceHumanWorkRef[],
  ) {
    if (refs.length < 1 || refs.length > 100)
      throw new AppError("internal_error", "Notification batch size is invalid.");
    if (new Set(refs.map((ref) => ref.id.toLowerCase())).size !== refs.length)
      throw new AppError("invalid_request", "Each work item may appear once.");
    if (!options.resolveWork)
      throw new AppError("internal_error", "Notification producer is absent.");
    const results: unknown = await options.resolveWork(userId, refs, tx);
    if (!Array.isArray(results) || results.length !== refs.length)
      throw new AppError("internal_error", "Notification resolver returned an invalid batch.");
    const resolved: NotificationResolution[] = [];
    for (let index = 0; index < refs.length; index++) {
      if (!Object.hasOwn(results, index))
        throw new AppError("internal_error", "Notification resolver returned an incomplete batch.");
      const result = results[index];
      const parsed = notificationResolutionSchema.safeParse(result);
      if (!parsed.success)
        throw new AppError("internal_error", "Notification resolver returned invalid work.");
      const reference = refs[index];
      if (!reference)
        throw new AppError("internal_error", "Notification batch position is invalid.");
      const current = parsed.data.state === "current" ? parsed.data.value : null;
      if (
        current &&
        (["id", "domain", "kind", "revision", "actionRevision"] as const).some(
          (key) => current.work[key] !== reference[key],
        )
      )
        throw new AppError("internal_error", "Notification resolver returned wrong work.");
      resolved.push(validateNotificationResolution(reference, parsed.data));
    }
    return resolved;
  }
  async function publish(principal: Principal, input: { work: FinanceHumanWorkRef[] }) {
    authorize(principal);
    const refs = publishNotificationInputSchema.parse(input).work;
    if (!options.resolveWork) return unavailable;
    if (options.deliveryEnabled?.() === false)
      return { state: "unavailable", reason: "delivery_not_enabled" } as const;
    if (new Set(refs.map((r) => r.id.toLowerCase())).size !== refs.length)
      throw new AppError("invalid_request", "Each work item may appear once.");
    return options.db.transaction(async (tx) => {
      await lockUser(tx, principal.userId);
      const results = await resolveBatch(tx, principal.userId, refs);
      if (results.some((result) => result.state !== "current"))
        throw new AppError("conflict", "Current notification evidence is unavailable.");
      const ids: string[] = [];
      for (const ref of refs) {
        const [intent] = await tx
          .insert(notificationIntents)
          .values({
            userId: principal.userId,
            domain: ref.domain,
            workId: ref.id,
            work: ref,
            state: "pending",
          })
          .onConflictDoUpdate({
            target: [
              notificationIntents.userId,
              notificationIntents.domain,
              notificationIntents.workId,
            ],
            set: { work: ref, state: "pending", reason: null, updatedAt: now() },
          })
          .returning();
        if (intent) ids.push(intent.id);
      }
      return { state: "accepted", intentIds: ids } as const;
    });
  }
  async function reconcile(tx: NotificationTransaction, userId: string) {
    const targetState = sql<"failed" | "accepted" | "uncertain" | "submitting">`CASE
      WHEN ${textMessages.status} IN ('failed','undelivered') THEN 'failed'
      WHEN ${textMessages.status} = 'unknown' THEN 'uncertain'
      WHEN ${textMessages.providerMessageSid} IS NOT NULL THEN 'accepted'
      WHEN ${notificationDeliveryAttempts.leaseUntil} <= ${now()} THEN 'uncertain'
      ELSE 'submitting' END`;
    const changed = await tx
      .select({ attempt: notificationDeliveryAttempts, targetState })
      .from(notificationDeliveryAttempts)
      .innerJoin(
        textMessages,
        and(
          eq(textMessages.userId, notificationDeliveryAttempts.userId),
          eq(textMessages.id, notificationDeliveryAttempts.messageId),
        ),
      )
      .where(
        and(
          eq(notificationDeliveryAttempts.userId, userId),
          inArray(notificationDeliveryAttempts.state, ["submitting", "uncertain", "accepted"]),
          sql`${targetState} <> ${notificationDeliveryAttempts.state}`,
        ),
      )
      .orderBy(asc(notificationDeliveryAttempts.createdAt))
      .limit(100);
    for (const { attempt, targetState: state } of changed) {
      await tx
        .update(notificationDeliveryAttempts)
        .set({
          state,
          reason:
            state === "failed"
              ? "provider_rejected"
              : state === "accepted"
                ? null
                : "delivery_uncertain",
          updatedAt: now(),
        })
        .where(
          and(
            eq(notificationDeliveryAttempts.userId, userId),
            eq(notificationDeliveryAttempts.id, attempt.id),
          ),
        );
    }
  }
  async function history(
    tx: NotificationTransaction,
    userId: string,
    intentId: string,
    actionRevision: string,
  ): Promise<NotificationAttemptHistory[]> {
    const read = () =>
      tx
        .select({ attempt: notificationDeliveryAttempts, item: notificationAttemptItems })
        .from(notificationAttemptItems)
        .innerJoin(
          notificationDeliveryAttempts,
          and(
            eq(notificationAttemptItems.userId, notificationDeliveryAttempts.userId),
            eq(notificationAttemptItems.attemptId, notificationDeliveryAttempts.id),
          ),
        );
    const owned = and(
      eq(notificationAttemptItems.userId, userId),
      eq(notificationAttemptItems.intentId, intentId),
    );
    const uncertain = await read()
      .where(and(owned, inArray(notificationDeliveryAttempts.state, ["submitting", "uncertain"])))
      .limit(1);
    const rows = uncertain.length
      ? uncertain
      : await read()
          .where(
            and(
              owned,
              inArray(notificationDeliveryAttempts.state, ["accepted", "failed"]),
              sql`${notificationAttemptItems.work}->>'actionRevision' = ${actionRevision}`,
            ),
          )
          .orderBy(desc(notificationDeliveryAttempts.submittedAt))
          .limit(3);
    return rows.flatMap(({ attempt, item }) =>
      attempt.submittedAt && attempt.state !== "claimed" && attempt.state !== "suppressed"
        ? [
            {
              actionRevision: item.work.actionRevision,
              state: attempt.state,
              submittedAt: attempt.submittedAt,
            },
          ]
        : [],
    );
  }
  async function claim(principal: Principal) {
    authorize(principal);
    if (!options.resolveWork) return unavailable;
    if (options.deliveryEnabled?.() === false)
      return { state: "unavailable", reason: "delivery_not_enabled" } as const;
    await options.db.transaction(async (tx) => {
      await lockUser(tx, principal.userId);
      await reconcile(tx, principal.userId);
    });
    return options.db.transaction(async (tx) => {
      const user = await lockUser(tx, principal.userId);
      const [existing] = await tx
        .select()
        .from(notificationDeliveryAttempts)
        .where(
          and(
            eq(notificationDeliveryAttempts.userId, user.id),
            eq(notificationDeliveryAttempts.state, "claimed"),
          ),
        )
        .orderBy(asc(notificationDeliveryAttempts.createdAt))
        .limit(1);
      if (existing) {
        if (existing.leaseUntil > now())
          return { state: "pending", reason: "claim_active" } as const;
        const claimId = crypto.randomUUID();
        await tx
          .update(notificationDeliveryAttempts)
          .set({
            claimId,
            generation: existing.generation + 1,
            leaseUntil: new Date(now().getTime() + leaseMs),
            updatedAt: now(),
          })
          .where(eq(notificationDeliveryAttempts.id, existing.id));
        return { state: "claimed", id: existing.id, claimId } as const;
      }
      const [connection] = await tx
        .select()
        .from(textingConnections)
        .where(eq(textingConnections.userId, user.id));
      if (connection?.state !== "active")
        return { state: "pending", reason: "consent_unavailable" } as const;
      const { effective } = await preferences(tx, user.id);
      const intents = await tx
        .select()
        .from(notificationIntents)
        .where(
          and(
            eq(notificationIntents.userId, user.id),
            inArray(notificationIntents.state, ["pending", "deferred", "blocked"]),
          ),
        )
        .orderBy(asc(notificationIntents.updatedAt), asc(notificationIntents.workId))
        .limit(100);
      const eligible: typeof intents = [];
      const decisions: { intent: (typeof intents)[number]; reason: string }[] = [];
      const orderedIntents = intents.sort((a, b) => a.workId.localeCompare(b.workId));
      const results = orderedIntents.length
        ? await resolveBatch(
            tx,
            user.id,
            orderedIntents.map((intent) => intent.work),
          )
        : [];
      for (const [index, intent] of orderedIntents.entries()) {
        const result = results[index];
        if (!result)
          throw new AppError("internal_error", "Notification batch position is invalid.");
        const reason =
          result.state !== "current"
            ? result.state
            : notificationEligibility({
                work: result.value,
                preferences: effective,
                timeZone: user.planningTimezone,
                now: now(),
                attempts: await history(tx, user.id, intent.id, intent.work.actionRevision),
              });
        decisions.push({ intent, reason });
        if (reason === "eligible") eligible.push(intent);
      }
      for (const { intent, reason } of decisions) {
        await tx
          .update(notificationIntents)
          .set({
            state:
              reason === "eligible"
                ? "pending"
                : ["resolved", "expired"].includes(reason)
                  ? "resolved"
                  : "deferred",
            reason: reason === "eligible" ? null : reason,
            updatedAt: now(),
          })
          .where(
            and(eq(notificationIntents.userId, user.id), eq(notificationIntents.id, intent.id)),
          );
      }
      const held = await heldUpkeepTexts(
        tx,
        user.id,
        eligible.filter((row) => row.work.kind === "question").map((row) => row.workId),
      );
      const ready = eligible.filter((intent) => !held.has(intent.workId));
      if (!ready.length) return { state: "pending", reason: "no_eligible_work" } as const;
      // Preserve the delivery shapes that can create exact reply bindings. In particular,
      // repairs must not turn a question or one-choice approval into a generic mixed alert.
      const replyableQuestions = ready.filter((intent) => {
        const index = orderedIntents.findIndex((row) => row.id === intent.id);
        const result = results[index];
        return (
          intent.work.kind === "question" &&
          result?.state === "current" &&
          result.value.questionPrompt
        );
      });
      const approval = ready.find((intent) => intent.work.kind === "approval");
      const selected = replyableQuestions.length
        ? replyableQuestions.slice(0, 3)
        : approval
          ? [approval]
          : ready.filter((intent) => intent.work.kind === ready[0]?.work.kind);
      const claimId = crypto.randomUUID();
      const [attempt] = await tx
        .insert(notificationDeliveryAttempts)
        .values({
          userId: user.id,
          state: "claimed",
          connectionId: connection.id,
          consentEpoch: connection.consentEpoch,
          claimId,
          leaseUntil: new Date(now().getTime() + leaseMs),
        })
        .returning();
      if (!attempt) throw new AppError("internal_error", "Could not claim notifications.");
      await tx.insert(notificationAttemptItems).values(
        selected.map((intent) => ({
          userId: user.id,
          attemptId: attempt.id,
          intentId: intent.id,
          work: intent.work,
        })),
      );
      return { state: "claimed", id: attempt.id, claimId } as const;
    });
  }
  async function deliver(principal: Principal, claim: { id: string; claimId: string }) {
    authorize(principal);
    if (!options.resolveWork) return unavailable;
    if (options.deliveryEnabled?.() === false)
      return { state: "unavailable", reason: "delivery_not_enabled" } as const;
    // No transaction or domain lock crosses the provider call. A committed submitting attempt
    // is never retried; status reconciliation preserves uncertainty after process loss.
    try {
      await options.transport.sendNotification(principal.userId, async (tx, connection) => {
        const user = await lockUser(tx, principal.userId);
        const [attempt] = await tx
          .select()
          .from(notificationDeliveryAttempts)
          .where(
            and(
              eq(notificationDeliveryAttempts.userId, user.id),
              eq(notificationDeliveryAttempts.id, claim.id),
            ),
          );
        if (
          attempt?.state !== "claimed" ||
          attempt.claimId !== claim.claimId ||
          attempt.leaseUntil <= now()
        )
          throw new AppError("conflict", "Notification claim is stale.");
        if (
          attempt.connectionId !== connection.id ||
          attempt.consentEpoch !== connection.consentEpoch
        ) {
          await tx
            .update(notificationDeliveryAttempts)
            .set({ state: "suppressed", reason: "consent_changed", updatedAt: now() })
            .where(eq(notificationDeliveryAttempts.id, attempt.id));
          return null;
        }
        const { effective } = await preferences(tx, user.id);
        const items = await tx
          .select()
          .from(notificationAttemptItems)
          .where(
            and(
              eq(notificationAttemptItems.userId, user.id),
              eq(notificationAttemptItems.attemptId, claim.id),
            ),
          );
        const orderedItems = items.sort((a, b) => a.work.id.localeCompare(b.work.id));
        const results = await resolveBatch(
          tx,
          user.id,
          orderedItems.map((item) => item.work),
        );
        const works: NotificationWork[] = [];
        for (const [index, item] of orderedItems.entries()) {
          const result = results[index];
          if (!result)
            throw new AppError("internal_error", "Notification batch position is invalid.");
          const reason =
            result.state !== "current"
              ? result.state
              : notificationEligibility({
                  work: result.value,
                  preferences: effective,
                  timeZone: user.planningTimezone,
                  now: now(),
                  attempts: await history(tx, user.id, item.intentId, item.work.actionRevision),
                });
          // Membership is immutable. If any item no longer qualifies, suppress this unsent batch;
          // a subsequent claim recomputes the eligible set without falsely marking omitted items sent.
          if (reason !== "eligible" || result.state !== "current") {
            await tx
              .update(notificationDeliveryAttempts)
              .set({ state: "suppressed", reason, updatedAt: now() })
              .where(eq(notificationDeliveryAttempts.id, attempt.id));
            return null;
          }
          works.push(result.value);
        }
        const [currentAttempt] = await tx
          .select()
          .from(notificationDeliveryAttempts)
          .where(
            and(
              eq(notificationDeliveryAttempts.userId, user.id),
              eq(notificationDeliveryAttempts.id, claim.id),
            ),
          )
          .for("update");
        if (
          currentAttempt?.state !== "claimed" ||
          currentAttempt.claimId !== claim.claimId ||
          currentAttempt.leaseUntil <= now()
        )
          throw new AppError("conflict", "Notification claim is stale.");
        if (works.some((work) => work.expiresAt && new Date(work.expiresAt) <= now())) {
          await tx
            .update(notificationDeliveryAttempts)
            .set({ state: "suppressed", reason: "expired", updatedAt: now() })
            .where(eq(notificationDeliveryAttempts.id, attempt.id));
          return null;
        }
        // Claims committed by an older process retain immutable membership. Do not deliver
        // an unsupported mixed shape after restart; suppress it and let the next claim partition.
        const replyableCount = works.filter(
          (work) => work.work.kind === "question" && work.questionPrompt,
        ).length;
        if (
          new Set(works.map((work) => work.work.kind)).size > 1 ||
          (works.some((work) => work.work.kind === "approval") && works.length > 1) ||
          (replyableCount > 0 && (replyableCount !== works.length || works.length > 3))
        ) {
          await tx
            .update(notificationDeliveryAttempts)
            .set({ state: "suppressed", reason: "unsupported_delivery_shape", updatedAt: now() })
            .where(eq(notificationDeliveryAttempts.id, attempt.id));
          return null;
        }
        let questions =
          works.length <= 3 &&
          works.every((work) => work.work.kind === "question" && work.questionPrompt)
            ? works
            : works.length === 1 &&
                works[0]?.work.kind === "approval" &&
                effective.detail === "context" &&
                works[0].disclosure === "context" &&
                works[0].context &&
                !/(?:\d[ .()-]*){5}|@|https?:|[\r\n]/iu.test(works[0].context)
              ? works
              : [];
        // Keep the existing reply namespace intact: a delayed reply must never target a
        // newer message that restarts numbering at one. Additional work stays answerable in-app.
        if (questions.length) {
          const [openBinding] = await tx
            .select({ id: textReplyBindings.id })
            .from(textReplyBindings)
            .where(
              and(
                eq(textReplyBindings.userId, user.id),
                eq(textReplyBindings.connectionId, connection.id),
                eq(textReplyBindings.consentEpoch, connection.consentEpoch),
                eq(textReplyBindings.state, "open"),
                gt(textReplyBindings.expiresAt, now()),
              ),
            )
            .limit(1);
          if (openBinding) questions = [];
        }
        let body = composeNotification({
          works,
          now: now(),
          timeZone: user.planningTimezone,
          detail: effective.detail,
          origin,
          replyable: questions.length > 0,
        });
        // Provider segment limits preserve facts by reducing disclosure, never truncating them.
        if (body.length > 250 || /[^\x20-\x7E]/u.test(body)) {
          questions = [];
          body = `nohmi: ${works.length} Finance item${works.length === 1 ? "" : "s"} need review. ${origin}/finances?review=open`;
        }
        return {
          body,
          queued: async (messageId: string) => {
            await tx
              .update(textMessages)
              .set({ workspaces: ["finances"], senderKind: "system", classifiedAt: now() })
              .where(and(eq(textMessages.id, messageId), eq(textMessages.userId, user.id)));
            if (questions.length)
              await createTextReplyBindings(
                tx,
                user.id,
                connection,
                messageId,
                questions.map((question, index) => ({
                  outboundMessageId: messageId,
                  itemNumber: index + 1,
                  work: question.work,
                  answerMode:
                    question.work.kind === "approval"
                      ? ("choices" as const)
                      : ("free_text" as const),
                  answerVocabulary:
                    question.work.kind === "approval" ? ["approve", "reject"] : null,
                  expiresAt: new Date(
                    Math.min(
                      now().getTime() + 24 * 60 * 60_000,
                      question.expiresAt
                        ? new Date(question.expiresAt).getTime()
                        : Number.POSITIVE_INFINITY,
                    ),
                  ).toISOString(),
                  operationId: randomUUID(),
                })),
                now(),
              );
            await tx
              .update(notificationDeliveryAttempts)
              .set({
                state: "submitting",
                messageId,
                connectionId: connection.id,
                consentEpoch: connection.consentEpoch,
                timeZone: user.planningTimezone,
                timezoneRevision: user.updatedAt,
                submittedAt: now(),
                leaseUntil: new Date(now().getTime() + leaseMs),
                updatedAt: now(),
              })
              .where(
                and(
                  eq(notificationDeliveryAttempts.userId, user.id),
                  eq(notificationDeliveryAttempts.id, attempt.id),
                  eq(notificationDeliveryAttempts.claimId, claim.claimId),
                ),
              );
          },
        };
      });
    } catch (error) {
      // Do not expose provider text. A stale claim remains a caller error; transport failures retain
      // their durable message evidence, while pre-submission failure leaves the lease recoverable.
      if (error instanceof AppError && error.code === "conflict") throw error;
      await options.db.transaction(async (tx) => {
        await lockUser(tx, principal.userId);
        await tx
          .update(notificationDeliveryAttempts)
          .set({ reason: "delivery_blocked", updatedAt: now() })
          .where(
            and(
              eq(notificationDeliveryAttempts.userId, principal.userId),
              eq(notificationDeliveryAttempts.id, claim.id),
              eq(notificationDeliveryAttempts.claimId, claim.claimId),
            ),
          );
      });
    }
    return status(principal);
  }
  /** Snapshot-only diagnostic. Never reconcile or resolve work while inspecting delivery evidence. */
  async function getAttempt(
    principal: Principal,
    attemptId: string,
  ): Promise<NotificationAttemptDetail> {
    authorize(principal, false);
    const id = idSchema.parse(attemptId);
    return options.db.transaction(
      async (tx) => {
        const [source] = await tx
          .select({
            attempt: notificationDeliveryAttempts,
            user: { timeZone: users.planningTimezone, updatedAt: users.updatedAt },
          })
          .from(notificationDeliveryAttempts)
          .innerJoin(
            users,
            and(eq(users.id, notificationDeliveryAttempts.userId), eq(users.id, principal.userId)),
          )
          .where(
            and(
              eq(notificationDeliveryAttempts.userId, principal.userId),
              eq(notificationDeliveryAttempts.id, id),
            ),
          )
          .limit(1);
        if (!source) throw new AppError("not_found", "Notification attempt not found.");
        const { attempt, user } = source;
        const items = await tx
          .select({ item: notificationAttemptItems, intent: notificationIntents })
          .from(notificationAttemptItems)
          .leftJoin(
            notificationIntents,
            and(
              eq(notificationIntents.userId, principal.userId),
              eq(notificationIntents.id, notificationAttemptItems.intentId),
              eq(notificationIntents.userId, notificationAttemptItems.userId),
            ),
          )
          .where(
            and(
              eq(notificationAttemptItems.userId, principal.userId),
              eq(notificationAttemptItems.attemptId, attempt.id),
            ),
          )
          .orderBy(asc(notificationAttemptItems.intentId))
          .limit(101);
        const safeReason = (value: string | null) => {
          if (value === null) return null;
          const parsed = notificationDiagnosticReasonSchema.safeParse(value);
          return parsed.success ? parsed.data : "unknown_reason";
        };
        let inconsistent = false;
        let intentUnavailable = false;
        const membership = items.slice(0, 100).flatMap(({ item, intent }) => {
          const frozen = financeHumanWorkRefSchema.safeParse(item.work);
          if (
            !frozen.success ||
            (intent && (intent.domain !== frozen.data.domain || intent.workId !== frozen.data.id))
          ) {
            inconsistent = true;
            return [];
          }
          const current = intent ? financeHumanWorkRefSchema.safeParse(intent.work) : null;
          let currentIntent: NotificationAttemptDetail["membership"][number]["currentIntent"] =
            null;
          if (
            intent &&
            current?.success &&
            (intent.state === "pending" ||
              intent.state === "deferred" ||
              intent.state === "blocked" ||
              intent.state === "resolved")
          ) {
            currentIntent = {
              basis: "current",
              work: current.data,
              state: intent.state,
              reason: safeReason(intent.reason),
            };
          }
          if (!currentIntent) intentUnavailable = true;
          return [{ intentId: item.intentId, work: frozen.data, currentIntent }];
        });
        const [message] =
          attempt.messageId && attempt.connectionId
            ? await tx
                .select({
                  id: textMessages.id,
                  status: textMessages.status,
                  providerSubmittedAt: textMessages.providerSubmittedAt,
                  sentAt: textMessages.sentAt,
                  deliveredAt: textMessages.deliveredAt,
                  updatedAt: textMessages.updatedAt,
                })
                .from(textMessages)
                .where(
                  and(
                    eq(textMessages.userId, principal.userId),
                    eq(textMessages.id, attempt.messageId),
                    eq(textMessages.connectionId, attempt.connectionId),
                    eq(textMessages.direction, "outbound"),
                  ),
                )
                .limit(1)
            : [];
        const [connection] = attempt.connectionId
          ? await tx
              .select({
                id: textingConnections.id,
                state: textingConnections.state,
                consentEpoch: textingConnections.consentEpoch,
                updatedAt: textingConnections.updatedAt,
              })
              .from(textingConnections)
              .where(
                and(
                  eq(textingConnections.userId, principal.userId),
                  eq(textingConnections.id, attempt.connectionId),
                ),
              )
              .limit(1)
          : [];
        const { rows, effective } = await preferences(tx, principal.userId);
        const reasons: NotificationAttemptDetail["coverage"]["reasons"] = [
          "historical_policy_unavailable",
          "callback_provenance_unavailable",
        ];
        const hasMore = items.length > 100;
        if (hasMore) reasons.push("membership_limit");
        if (inconsistent) reasons.push("membership_inconsistent");
        if (!membership.length) reasons.push("membership_unavailable");
        if (intentUnavailable) reasons.push("intent_unavailable");
        if (attempt.messageId && !message) reasons.push("message_unavailable");
        const connectionState = connection
          ? textingConnectionStateSchema.safeParse(connection.state)
          : null;
        const messageStatus = message ? textMessageStatusSchema.safeParse(message.status) : null;
        const projectedConnectionState = connectionState?.success
          ? connectionState.data
          : "unknown";
        const projectedMessageStatus = messageStatus?.success ? messageStatus.data : "unknown";
        if (connectionState && !connectionState.success)
          reasons.push("connection_state_unrecognized");
        if (messageStatus && !messageStatus.success) reasons.push("message_status_unrecognized");
        const inspectDelivery =
          (connectionState !== null && !connectionState.success) ||
          ["submitting", "uncertain", "accepted"].includes(attempt.state) ||
          (message &&
            ["accepted", "queued", "sending", "sent", "delivered", "unknown"].includes(
              projectedMessageStatus,
            ));
        return notificationAttemptDetailSchema.parse({
          id: attempt.id,
          state: attempt.state,
          reason: safeReason(attempt.reason),
          createdAt: attempt.createdAt.toISOString(),
          updatedAt: attempt.updatedAt.toISOString(),
          dispatchRecordedAt: attempt.submittedAt?.toISOString() ?? null,
          initiatingActor: { basis: "unavailable" },
          membership,
          policy: {
            historicalPreferences: { basis: "unavailable", reason: "not_persisted" },
            recordedAttempt: {
              basis: "attempt_record",
              connectionId: attempt.connectionId,
              consentEpoch: attempt.consentEpoch,
              timeZone: attempt.timeZone,
              timezoneRevision: attempt.timezoneRevision?.toISOString() ?? null,
            },
            current: {
              basis: "current",
              timeZone: user.timeZone,
              timezoneRevision: user.updatedAt.toISOString(),
              preferences: rows.map((row) => ({
                scope: row.scope,
                revision: row.revision,
                preferences: row.preferences,
              })),
              effective,
              connection: connection
                ? {
                    ...connection,
                    state: projectedConnectionState,
                    updatedAt: connection.updatedAt.toISOString(),
                    matchesRecordedEpoch:
                      attempt.consentEpoch === null
                        ? null
                        : connection.consentEpoch === attempt.consentEpoch,
                  }
                : null,
            },
          },
          transport: {
            message: message
              ? {
                  ...message,
                  status: projectedMessageStatus,
                  providerSubmittedAt: message.providerSubmittedAt?.toISOString() ?? null,
                  sentAt: message.sentAt?.toISOString() ?? null,
                  deliveredAt: message.deliveredAt?.toISOString() ?? null,
                  updatedAt: message.updatedAt.toISOString(),
                }
              : null,
            callbackProvenance: { basis: "unavailable", reason: "not_persisted" },
          },
          coverage: {
            state: "partial",
            membership:
              hasMore || inconsistent ? "partial" : membership.length ? "complete" : "unavailable",
            limit: 100,
            returnedItems: membership.length,
            hasMore,
            reasons,
          },
          recovery: inspectDelivery ? "inspect_delivery_do_not_resend" : "review_in_app",
        });
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  }

  async function status(principal: Principal): Promise<NotificationStatus> {
    authorize(principal, false);
    return options.db.transaction(async (tx) => {
      const user = await lockUser(tx, principal.userId);
      await reconcile(tx, user.id);
      const { rows, effective } = await preferences(tx, user.id);
      const attempts = await tx
        .select()
        .from(notificationDeliveryAttempts)
        .where(eq(notificationDeliveryAttempts.userId, user.id))
        .orderBy(desc(notificationDeliveryAttempts.createdAt))
        .limit(20);
      const intents = await tx
        .select()
        .from(notificationIntents)
        .where(eq(notificationIntents.userId, user.id))
        .orderBy(desc(notificationIntents.updatedAt))
        .limit(100);
      return {
        capability:
          options.resolveWork && options.deliveryEnabled?.() !== false
            ? ("available" as const)
            : ("unavailable" as const),
        reason: !options.resolveWork
          ? "producer_not_registered"
          : options.deliveryEnabled?.() === false
            ? "delivery_not_enabled"
            : null,
        timeZone: user.planningTimezone,
        preferences: rows.map((r) => ({
          scope: r.scope,
          revision: r.revision,
          preferences: r.preferences,
        })),
        effective,
        intents: intents.map((r) => ({ id: r.id, work: r.work, state: r.state, reason: r.reason })),
        attempts: attempts.map((r) => ({
          id: r.id,
          state: r.state,
          reason: r.reason,
          messageId: r.messageId,
          submittedAt: r.submittedAt?.toISOString() ?? null,
          updatedAt: r.updatedAt.toISOString(),
          recovery:
            r.state === "uncertain"
              ? "reconcile_delivery"
              : r.state === "claimed"
                ? "retry_after_lease"
                : "review_in_app",
        })),
      };
    });
  }
  async function drain(principal: Principal) {
    const claimed = await claim(principal);
    return claimed.state === "claimed" ? deliver(principal, claimed) : claimed;
  }
  return {
    savePreferences,
    resetFinancePreferences,
    publish,
    claim,
    deliver,
    drain,
    status,
    getAttempt,
  };
}
