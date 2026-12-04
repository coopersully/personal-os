import {
  auditEvents,
  automationHostSchedules,
  type Database,
  textInboundClaims,
  textingAgentQueue,
  textingAgentRuns,
  textingAgentSettings,
  textingAgentWork,
  textingConnections,
  textMessages,
} from "@personal-os/database";
import {
  isTextingRoutineScopeSet,
  type TextingAgentClaim,
  type TextingAgentStatus,
  textingAgentCheckpointSchema,
  textingAgentClaimSchema,
  textingAgentRecoverySchema,
  textingAgentReplySchema,
  textingAgentScopes,
  textingAgentSettingsInputSchema,
  textingAgentWorkSchema,
} from "@personal-os/domain";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { auditValues } from "./audit.js";
import { AppError } from "./errors.js";
import { recordMailDiscussion } from "./mail-chat-context.js";
import { enqueueNativePushEvent } from "./native-push-service.js";
import {
  lockTextingOwner,
  publicTextingRun,
  type TextingAgentTransaction,
  textingAgentAuthority,
  textingAgentInstructions,
  textingHostBindingFingerprint,
} from "./texting-agent-authority.js";
import { runChannel } from "./texting-agent-channel.js";
import { textingRoutineRegistration } from "./texting-routine-registration.js";
import type { createTextingService } from "./texting-service.js";
import type { Principal } from "./types.js";
import { requireWorkspaceExecution } from "./workspace-execution.js";

export function createTextingAgentService(options: {
  db: Database;
  encryptionKey: string;
  enabled: () => boolean;
  now: () => Date;
  texting: Pick<ReturnType<typeof createTextingService>, "sendNotification">;
}) {
  const { db, now } = options;
  async function conversationProof(
    tx: TextingAgentTransaction,
    principal: Principal,
    authority: Awaited<ReturnType<typeof textingAgentAuthority>>,
  ) {
    const [proof] =
      authority.readiness === "ready" &&
      authority.settings &&
      authority.connection &&
      authority.schedule
        ? await tx
            .select({ deliveredAt: textMessages.deliveredAt })
            .from(textMessages)
            .innerJoin(
              textingAgentRuns,
              and(
                eq(textingAgentRuns.id, textMessages.agentRunId),
                eq(textingAgentRuns.userId, principal.userId),
              ),
            )
            .where(
              and(
                eq(textMessages.userId, principal.userId),
                eq(textMessages.connectionId, authority.connection.id),
                eq(textMessages.senderKind, "agent"),
                eq(textMessages.direction, "outbound"),
                eq(textMessages.status, "delivered"),
                isNotNull(textMessages.deliveredAt),
                isNotNull(textMessages.classifiedAt),
                isNotNull(textingAgentRuns.invocationId),
                eq(textingAgentRuns.connectionId, authority.connection.id),
                eq(textingAgentRuns.scheduleId, authority.settings.scheduleId),
                eq(
                  textingAgentRuns.authorizationConnectionId,
                  authority.schedule.authorizationConnectionId,
                ),
                eq(
                  textingAgentRuns.hostBindingFingerprint,
                  textingHostBindingFingerprint(authority.schedule) ?? "",
                ),
                gte(textingAgentRuns.createdAt, authority.settings.updatedAt),
                sql`EXISTS (
                  SELECT 1 FROM texting_agent_queue q
                  JOIN text_inbound_claims c ON c.id = q.claim_id AND c.user_id = q.user_id
                  JOIN text_messages m ON m.id = c.message_id AND m.user_id = c.user_id
                  WHERE q.run_id = ${textingAgentRuns.id} AND q.user_id = ${principal.userId}
                    AND c.connection_id = ${authority.connection.id} AND m.direction = 'inbound'
                    AND ((m.occurred_at_source = 'nohmi' AND m.provider_message_sid IS NULL
                          AND ${textMessages.providerSubmittedAt} IS NULL AND ${textMessages.providerMessageSid} IS NULL)
                      OR (m.occurred_at_source = 'provider' AND ${textMessages.providerSubmittedAt} IS NOT NULL
                          AND c.consent_epoch = ${authority.connection.consentEpoch}
                          AND ${textingAgentRuns.consentEpoch} = c.consent_epoch))
                )`,
              ),
            )
            .orderBy(desc(textMessages.deliveredAt))
            .limit(1)
        : [];
    return proof;
  }

  async function postMessage(
    principal: Principal,
    input: { id: string; text: string; workspace?: "mail" | undefined },
    recordOnly = false,
  ) {
    return db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      await tx
        .select({ id: textingConnections.id })
        .from(textingConnections)
        .where(eq(textingConnections.userId, principal.userId))
        .for("update");
      const authority = await textingAgentAuthority(tx, principal.userId, now());
      const connection = authority.connection;
      if (!connection || authority.readiness !== "ready")
        throw new AppError("conflict", "Connect your agent before sending a message.");
      const previous = await tx.query.textMessages.findFirst({
        where: and(eq(textMessages.id, input.id), eq(textMessages.userId, principal.userId)),
      });
      if (previous) {
        if (
          previous.connectionId !== connection.id ||
          previous.direction !== "inbound" ||
          previous.occurredAtSource !== "nohmi" ||
          previous.body !== input.text
        )
          throw new AppError("conflict", "This message identifier is already in use.");
        return { id: previous.id };
      }
      if (input.workspace === "mail") await recordMailDiscussion(tx, principal.userId, input.text);
      await tx.insert(textMessages).values({
        id: input.id,
        userId: principal.userId,
        connectionId: connection.id,
        direction: "inbound",
        senderKind: "human",
        body: input.text,
        workspaces: input.workspace ? [input.workspace] : [],
        occurredAt: now(),
        occurredAtSource: "nohmi",
        status: "delivered",
      });
      if (!recordOnly) {
        const [claim] = await tx
          .insert(textInboundClaims)
          .values({
            userId: principal.userId,
            connectionId: connection.id,
            consentEpoch: connection.consentEpoch,
            messageId: input.id,
          })
          .returning();
        if (!claim) throw new AppError("internal_error", "Could not queue the message.");
        await tx.insert(textingAgentQueue).values({
          userId: principal.userId,
          claimId: claim.id,
          availableAt: now(),
          createdAt: now(),
        });
      }
      await tx
        .update(textingConnections)
        .set({ conversationRevision: connection.conversationRevision + 1, updatedAt: now() })
        .where(eq(textingConnections.id, connection.id));
      return { id: input.id };
    });
  }
  async function status(principal: Principal, beforeRun?: string): Promise<TextingAgentStatus> {
    return db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      const authority = await textingAgentAuthority(tx, principal.userId, now());
      const schedules = await tx
        .select()
        .from(automationHostSchedules)
        .where(eq(automationHostSchedules.userId, principal.userId));
      const [cursor] = beforeRun
        ? await tx
            .select()
            .from(textingAgentRuns)
            .where(
              and(
                eq(textingAgentRuns.userId, principal.userId),
                eq(textingAgentRuns.id, beforeRun),
              ),
            )
            .limit(1)
        : [];
      if (beforeRun && !cursor) throw new AppError("invalid_request", "Run cursor not found.");
      const runs = await tx
        .select()
        .from(textingAgentRuns)
        .where(
          and(
            eq(textingAgentRuns.userId, principal.userId),
            cursor
              ? or(
                  lt(textingAgentRuns.createdAt, cursor.createdAt),
                  and(
                    eq(textingAgentRuns.createdAt, cursor.createdAt),
                    lt(textingAgentRuns.id, cursor.id),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(desc(textingAgentRuns.createdAt), desc(textingAgentRuns.id))
        .limit(21);
      const [pending] = await tx
        .select({ value: count() })
        .from(textingAgentQueue)
        .where(
          and(
            eq(textingAgentQueue.userId, principal.userId),
            isNull(textingAgentQueue.runId),
            isNull(textingAgentQueue.cancelledAt),
          ),
        );
      const proof = await conversationProof(tx, principal, authority);
      return {
        chatReady: authority.readiness === "ready" && !!authority.connection,
        verifiedAt: proof?.deliveredAt?.toISOString() ?? null,
        enabled: Boolean(authority.settings),
        scheduleId: authority.settings?.scheduleId ?? null,
        readiness: authority.readiness,
        nextCheckAt:
          authority.readiness === "ready" &&
          authority.schedule?.schedule.nextExpectedAt &&
          Date.parse(authority.schedule.schedule.nextExpectedAt) > now().getTime()
            ? authority.schedule.schedule.nextExpectedAt
            : null,
        pendingCount: pending?.value ?? 0,
        routines: schedules
          .filter(
            (s) =>
              s.schedule.hostSurface === "claude_code_routine" &&
              s.schedule.state === "active" &&
              !!s.encryptedFireCredentials &&
              (s.id === authority.settings?.scheduleId ||
                isTextingRoutineScopeSet(s.schedule.effectiveScopes)),
          )
          .map((s) => ({ id: s.id, label: s.schedule.label })),
        runs: runs.slice(0, 20).map(publicTextingRun),
        nextRunCursor: runs.length > 20 ? (runs[19]?.id ?? null) : null,
        instructions: textingAgentInstructions,
      };
    });
  }
  async function configure(principal: Principal, raw: unknown) {
    if (principal.actorType !== "user")
      throw new AppError("forbidden", "Only the account owner can configure automatic replies.");
    const input = textingAgentSettingsInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      const [before] = await tx
        .select()
        .from(textingAgentSettings)
        .where(eq(textingAgentSettings.userId, principal.userId));
      if (input.scheduleId) {
        const [schedule] = await tx
          .select()
          .from(automationHostSchedules)
          .where(
            and(
              eq(automationHostSchedules.userId, principal.userId),
              eq(automationHostSchedules.id, input.scheduleId),
            ),
          )
          .for("share");
        if (
          !schedule ||
          (schedule.id !== before?.scheduleId &&
            !isTextingRoutineScopeSet(schedule.schedule.effectiveScopes)) ||
          schedule.schedule.hostSurface !== "claude_code_routine" ||
          schedule.schedule.state !== "active" ||
          !schedule.encryptedFireCredentials
        )
          throw new AppError(
            "invalid_request",
            "Choose an active Claude routine with an API trigger.",
          );
        await tx
          .insert(textingAgentSettings)
          .values({
            userId: principal.userId,
            scheduleId: input.scheduleId,
            createdAt: now(),
            updatedAt: now(),
          })
          .onConflictDoUpdate({
            target: textingAgentSettings.userId,
            set: {
              scheduleId: input.scheduleId,
              updatedAt: before?.scheduleId === input.scheduleId ? before.updatedAt : now(),
            },
          });
        await tx
          .insert(textingConnections)
          .values({ userId: principal.userId, state: "disconnected" })
          .onConflictDoNothing({ target: textingConnections.userId });
        const authority = await textingAgentAuthority(tx, principal.userId, now());
        if (authority.readiness !== "ready")
          throw new AppError(
            "forbidden",
            "Connect the routine and grant it conversation read, write and execution access with review bypass before enabling replies.",
          );
      } else {
        await tx
          .delete(textingAgentSettings)
          .where(eq(textingAgentSettings.userId, principal.userId));
      }
      // Changing the binding never silently replays queued messages under another host.
      if (before?.scheduleId !== input.scheduleId) {
        await tx
          .update(textingAgentQueue)
          .set({ cancelledAt: now() })
          .where(
            and(
              eq(textingAgentQueue.userId, principal.userId),
              isNull(textingAgentQueue.runId),
              isNull(textingAgentQueue.cancelledAt),
            ),
          );
      }
      await tx.insert(auditEvents).values(
        auditValues({
          action: "texting.agent.configure",
          before: { scheduleId: before?.scheduleId ?? null },
          after: { scheduleId: input.scheduleId },
          entityId: principal.userId,
          entityType: "texting_agent_settings",
          principal,
          requestId: crypto.randomUUID(),
        }),
      );
    });
    return status(principal);
  }
  async function authorizedRun(
    tx: TextingAgentTransaction,
    principal: Principal,
    runId: string,
    invocationId?: string,
  ) {
    if (
      principal.actorType !== "agent" ||
      !textingAgentScopes.every((scope) => principal.scopes.has(scope))
    )
      throw new AppError("forbidden", "This operation requires an authorized Texting agent.");
    const authority = await textingAgentAuthority(tx, principal.userId, now());
    await requireWorkspaceExecution(tx, principal, "texting", now());
    const [run] = await tx
      .select()
      .from(textingAgentRuns)
      .where(and(eq(textingAgentRuns.userId, principal.userId), eq(textingAgentRuns.id, runId)))
      .for("update");
    if (!run) throw new AppError("not_found", "Texting run not found.");
    const channel = await runChannel(tx, run);
    if (
      !channel ||
      authority.readiness !== "ready" ||
      authority.settings?.scheduleId !== run.scheduleId ||
      authority.connection?.id !== run.connectionId ||
      (channel === "sms" &&
        (!options.enabled() ||
          authority.connection.state !== "active" ||
          authority.connection.consentEpoch !== run.consentEpoch)) ||
      authority.schedule?.authorizationConnectionId !== run.authorizationConnectionId ||
      textingHostBindingFingerprint(authority.schedule) !== run.hostBindingFingerprint ||
      principal.authorizationConnectionId !== run.authorizationConnectionId
    )
      throw new AppError(
        "forbidden",
        "This run no longer has its original consent and connection authority.",
      );
    if (invocationId && run.invocationId !== invocationId)
      throw new AppError("conflict", "Another agent invocation owns this run.");
    return { ...run, channel };
  }
  async function claim(
    principal: Principal,
    runId: string,
    raw: unknown,
  ): Promise<TextingAgentClaim> {
    const { invocationId, pendingWorkAfter } = textingAgentClaimSchema.parse(raw);
    return db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      let run = await authorizedRun(tx, principal, runId);
      if (run.invocationId && run.invocationId !== invocationId)
        throw new AppError("conflict", "Another agent invocation owns this run.");
      if (run.state === "blocked" || run.state === "completed")
        throw new AppError("conflict", "This run is closed.");
      if (!run.invocationId) {
        const [updated] = await tx
          .update(textingAgentRuns)
          .set({ invocationId, state: "running", reason: null, updatedAt: now() })
          .where(eq(textingAgentRuns.id, run.id))
          .returning();
        if (!updated) throw new AppError("conflict", "Run changed.");
        run = { ...updated, channel: run.channel };
        await tx.insert(auditEvents).values(
          auditValues({
            action: "texting.agent.claim",
            before: { state: "unclaimed" },
            after: { state: "running", invocationId },
            entityId: run.id,
            entityType: "texting_agent_run",
            principal,
            requestId: invocationId,
          }),
        );
      }
      const messages = await tx
        .select({
          id: textMessages.id,
          text: textMessages.body,
          workspaces: textMessages.workspaces,
          occurredAt: textMessages.occurredAt,
        })
        .from(textingAgentQueue)
        .innerJoin(
          textInboundClaims,
          and(
            eq(textInboundClaims.id, textingAgentQueue.claimId),
            eq(textInboundClaims.userId, principal.userId),
          ),
        )
        .innerJoin(
          textMessages,
          and(
            eq(textMessages.id, textInboundClaims.messageId),
            eq(textMessages.userId, principal.userId),
          ),
        )
        .where(
          and(eq(textingAgentQueue.userId, principal.userId), eq(textingAgentQueue.runId, run.id)),
        )
        .orderBy(asc(textMessages.occurredAt), asc(textMessages.id))
        .limit(25);
      const pending = await tx
        .select({ runId: textingAgentWork.runId, item: textingAgentWork.item })
        .from(textingAgentWork)
        .where(
          and(
            eq(textingAgentWork.userId, principal.userId),
            sql`${textingAgentWork.item}->>'state' <> 'completed'`,
            pendingWorkAfter
              ? or(
                  gt(textingAgentWork.domain, pendingWorkAfter.domain),
                  and(
                    eq(textingAgentWork.domain, pendingWorkAfter.domain),
                    gt(textingAgentWork.key, pendingWorkAfter.key),
                  ),
                )
              : undefined,
          ),
        )
        .orderBy(asc(textingAgentWork.domain), asc(textingAgentWork.key))
        .limit(101);
      return {
        pendingWork: pending.slice(0, 100),
        nextPendingWorkCursor:
          pending.length > 100 && pending[99]
            ? { domain: pending[99].item.domain, key: pending[99].item.key }
            : null,
        run: publicTextingRun(run),
        messages: messages.map((m) => ({ ...m, occurredAt: m.occurredAt.toISOString() })),
        instructions: textingAgentInstructions,
      };
    });
  }
  async function batchMessages(tx: TextingAgentTransaction, userId: string, runId: string) {
    return tx
      .select({ message: textMessages })
      .from(textingAgentQueue)
      .innerJoin(
        textInboundClaims,
        and(
          eq(textInboundClaims.id, textingAgentQueue.claimId),
          eq(textInboundClaims.userId, userId),
        ),
      )
      .innerJoin(
        textMessages,
        and(eq(textMessages.id, textInboundClaims.messageId), eq(textMessages.userId, userId)),
      )
      .where(and(eq(textingAgentQueue.userId, userId), eq(textingAgentQueue.runId, runId)));
  }
  async function validateReferences(
    tx: TextingAgentTransaction,
    userId: string,
    connectionId: string,
    ids: string[],
    before: Date,
    selfId?: string,
  ) {
    if (!ids.length) return [];
    if (new Set(ids).size !== ids.length || (selfId && ids.includes(selfId)))
      throw new AppError("invalid_request", "Reply references must be distinct earlier messages.");
    const records = await tx
      .select({
        id: textMessages.id,
        workspaces: textMessages.workspaces,
        direction: textMessages.direction,
      })
      .from(textMessages)
      .where(
        and(
          eq(textMessages.userId, userId),
          eq(textMessages.connectionId, connectionId),
          inArray(textMessages.id, ids),
          sql`${textMessages.occurredAt} <= ${before}`,
        ),
      );
    if (records.length !== ids.length)
      throw new AppError(
        "invalid_request",
        "Reply references must belong to this conversation and precede the reply.",
      );
    return records;
  }
  async function checkpoint(principal: Principal, runId: string, raw: unknown) {
    const input = textingAgentCheckpointSchema.parse(raw);
    return db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      const run = await authorizedRun(tx, principal, runId, input.invocationId);
      if (run.state !== "running") throw new AppError("conflict", "This run is not running.");
      const batch = await batchMessages(tx, principal.userId, run.id);
      const batchById = new Map(batch.map(({ message }) => [message.id, message]));
      if (
        new Set((input.annotations ?? []).map((a) => a.messageId)).size !==
        (input.annotations ?? []).length
      )
        throw new AppError("invalid_request", "Classify each message only once per checkpoint.");
      for (const annotation of input.annotations ?? []) {
        const message = batchById.get(annotation.messageId);
        if (!message)
          throw new AppError("forbidden", "Only this run's inbound messages can be classified.");
        const replyToMessageIds = annotation.replyToMessageIds ?? [];
        await validateReferences(
          tx,
          principal.userId,
          run.connectionId,
          replyToMessageIds,
          message.occurredAt,
          message.id,
        );
        // Once a reply uses a workspace, retain that context on its original input.
        const replies = await tx
          .select({ workspaces: textMessages.workspaces })
          .from(textMessages)
          .where(
            and(
              eq(textMessages.userId, principal.userId),
              eq(textMessages.connectionId, run.connectionId),
              eq(textMessages.senderKind, "agent"),
              sql`${textMessages.replyToMessageIds} @> ${JSON.stringify([message.id])}::jsonb`,
            ),
          );
        const usedWorkspaces = new Set(replies.flatMap((reply) => reply.workspaces));
        const retainedWorkspaces = message.workspaces.filter(
          (workspace) =>
            usedWorkspaces.has(workspace) ||
            (message.occurredAtSource === "nohmi" &&
              !message.providerMessageSid &&
              workspace === "mail"),
        );
        await tx
          .update(textMessages)
          .set({
            workspaces: [...new Set([...annotation.workspaces, ...retainedWorkspaces])].sort(),
            replyToMessageIds,
            senderKind: "human",
            classifiedAt: now(),
            updatedAt: now(),
          })
          .where(and(eq(textMessages.userId, principal.userId), eq(textMessages.id, message.id)));
      }
      const work = new Map(run.work.map((item) => [`${item.domain}:${item.key}`, item]));
      for (const item of input.work) {
        const key = `${item.domain}:${item.key}`;
        if (
          work.get(key)?.state === "completed" &&
          JSON.stringify(textingAgentWorkSchema.parse(work.get(key))) !== JSON.stringify(item)
        )
          throw new AppError(
            "conflict",
            "Completed work is immutable; inspect its domain records rather than replaying it.",
          );
        const [saved] = await tx
          .select()
          .from(textingAgentWork)
          .where(
            and(
              eq(textingAgentWork.userId, principal.userId),
              eq(textingAgentWork.domain, item.domain),
              eq(textingAgentWork.key, item.key),
            ),
          );
        if (
          saved?.item.state === "completed" &&
          JSON.stringify(textingAgentWorkSchema.parse(saved.item)) !== JSON.stringify(item)
        )
          throw new AppError("conflict", "Completed work cannot be replayed or replaced.");
        await tx
          .insert(textingAgentWork)
          .values({
            userId: principal.userId,
            domain: item.domain,
            key: item.key,
            runId: run.id,
            item,
            updatedAt: now(),
          })
          .onConflictDoUpdate({
            target: [textingAgentWork.userId, textingAgentWork.domain, textingAgentWork.key],
            set: { runId: run.id, item, updatedAt: now() },
          });
        work.set(key, item);
      }
      if (work.size > 100)
        throw new AppError("invalid_request", "A run supports at most 100 work items.");
      const [updated] = await tx
        .update(textingAgentRuns)
        .set({ work: [...work.values()], updatedAt: now() })
        .where(eq(textingAgentRuns.id, run.id))
        .returning();
      if (!updated) throw new AppError("conflict", "Run changed.");
      await tx.insert(auditEvents).values(
        auditValues({
          action: "texting.agent.checkpoint",
          before: { workCount: run.work.length },
          after: {
            workCount: updated.work.length,
            annotationCount: input.annotations?.length ?? 0,
          },
          entityId: run.id,
          entityType: "texting_agent_run",
          principal,
          requestId: input.invocationId,
        }),
      );
      return publicTextingRun(updated);
    });
  }
  async function reply(principal: Principal, runId: string, raw: unknown) {
    const input = textingAgentReplySchema.parse(raw);
    const replyKey = input.replyKey ?? "final";
    const final = input.final ?? true;
    const references = [...new Set(input.replyToMessageIds)].sort();
    if (references.length !== input.replyToMessageIds.length)
      throw new AppError("invalid_request", "Reply references must be distinct.");
    async function prepare(
      tx: TextingAgentTransaction,
      run: Awaited<ReturnType<typeof authorizedRun>>,
    ) {
      // An answer to an in-app Mail question belongs in the same workspace even if
      // the host supplies only the reply reference.
      const [mailSource] =
        run.channel !== "app"
          ? []
          : await tx
              .select({ id: textMessages.id })
              .from(textMessages)
              .where(
                and(
                  eq(textMessages.connectionId, run.connectionId),
                  eq(textMessages.userId, principal.userId),
                  inArray(textMessages.id, references),
                  eq(textMessages.direction, "inbound"),
                  eq(textMessages.occurredAtSource, "nohmi"),
                  isNull(textMessages.providerMessageSid),
                  sql`${textMessages.workspaces} @> '["mail"]'::jsonb`,
                ),
              )
              .limit(1);
      const workspaces = [
        ...new Set([...input.workspaces, ...(mailSource ? ["mail" as const] : [])]),
      ].sort();
      const [existing] = await tx
        .select()
        .from(textMessages)
        .where(
          and(
            eq(textMessages.userId, principal.userId),
            eq(textMessages.agentRunId, run.id),
            eq(textMessages.replyKey, replyKey),
          ),
        );
      if (existing) {
        if (
          (existing.body !== input.body &&
            (run.channel !== "sms" ||
              existing.body !== `${input.body}\nReply STOP to unsubscribe.`)) ||
          existing.replyFinal !== final ||
          (JSON.stringify(existing.workspaces) !== JSON.stringify(workspaces) &&
            JSON.stringify(existing.workspaces) !==
              JSON.stringify([...new Set(input.workspaces)].sort())) ||
          JSON.stringify(existing.replyToMessageIds) !== JSON.stringify(references)
        )
          throw new AppError("conflict", "This reply key already has different content.");
        return null;
      }
      if (run.state !== "running") throw new AppError("conflict", "This run is not running.");
      const batch = await batchMessages(tx, principal.userId, run.id);
      if (!references.some((id) => batch.some(({ message }) => message.id === id)))
        throw new AppError("invalid_request", "A reply must answer a message in this run.");
      if (batch.some(({ message }) => !message.classifiedAt))
        throw new AppError("conflict", "Classify all saved inbound messages before replying.");
      const referenced = await validateReferences(
        tx,
        principal.userId,
        run.connectionId,
        references,
        now(),
      );
      if (
        workspaces.some(
          (workspace) =>
            !referenced.some(
              (message) =>
                message.direction === "inbound" && message.workspaces.includes(workspace),
            ),
        )
      )
        throw new AppError(
          "invalid_request",
          "Classify a referenced input in each reply workspace first.",
        );
      const [countRow] = await tx
        .select({ value: count() })
        .from(textMessages)
        .where(
          and(
            eq(textMessages.userId, principal.userId),
            eq(textMessages.agentRunId, run.id),
            eq(textMessages.senderKind, "agent"),
          ),
        );
      if ((countRow?.value ?? 0) >= 4)
        throw new AppError("invalid_request", "A run supports at most four topic replies.");
      if ((countRow?.value ?? 0) === 3 && !final)
        throw new AppError("invalid_request", "The fourth topic reply must finish the run.");
      return {
        body: input.body,
        queued: async (messageId: string) => {
          await tx
            .update(textMessages)
            .set({
              workspaces,
              senderKind: "agent",
              replyToMessageIds: references,
              classifiedAt: now(),
              agentRunId: run.id,
              replyKey,
              replyFinal: final,
            })
            .where(and(eq(textMessages.userId, principal.userId), eq(textMessages.id, messageId)));
          if (run.channel === "app" && workspaces.includes("mail"))
            await enqueueNativePushEvent(tx, {
              userId: principal.userId,
              sourceId: messageId,
              sourceType: "mail_chat",
              kind: "reply",
              sourceRevision: messageId,
              createdAt: now(),
            });
          await tx.insert(auditEvents).values(
            auditValues({
              action: "texting.agent.reply",
              before: { state: run.state },
              after: { messageId, replyKey, final },
              entityId: run.id,
              entityType: "texting_agent_run",
              principal,
              requestId: input.invocationId,
            }),
          );
          await tx
            .update(textingAgentRuns)
            .set({
              ...(final ? { state: "completed" as const, replyMessageId: messageId } : {}),
              updatedAt: now(),
            })
            .where(eq(textingAgentRuns.id, run.id));
        },
      };
    }
    const channel = await db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      const run = await authorizedRun(tx, principal, runId, input.invocationId);
      if (run.channel === "app") {
        const prepared = await prepare(tx, run);
        if (prepared) {
          const id = crypto.randomUUID();
          await tx.insert(textMessages).values({
            id,
            userId: principal.userId,
            connectionId: run.connectionId,
            direction: "outbound",
            status: "delivered",
            occurredAt: now(),
            occurredAtSource: "nohmi",
            deliveredAt: now(),
            body: prepared.body,
          });
          await prepared.queued(id);
          await tx
            .update(textingConnections)
            .set({
              conversationRevision: sql`${textingConnections.conversationRevision} + 1`,
              updatedAt: now(),
            })
            .where(eq(textingConnections.id, run.connectionId));
        }
      }
      return run.channel;
    });
    if (channel === "sms") {
      await options.texting.sendNotification(principal.userId, async (tx) => {
        const run = await authorizedRun(tx, principal, runId, input.invocationId);
        if (run.channel !== "sms") throw new AppError("conflict", "The message channel changed.");
        return prepare(tx, run);
      });
    }
    const [run] = await db
      .select()
      .from(textingAgentRuns)
      .where(and(eq(textingAgentRuns.userId, principal.userId), eq(textingAgentRuns.id, runId)));
    if (!run) throw new AppError("not_found", "Texting run not found.");
    return publicTextingRun(run);
  }
  async function recover(principal: Principal, runId: string, raw: unknown) {
    if (principal.actorType !== "user")
      throw new AppError("forbidden", "Only the account owner can recover an interrupted run.");
    const input = textingAgentRecoverySchema.parse(raw);
    await db.transaction(async (tx) => {
      await lockTextingOwner(tx, principal.userId);
      const authority = await textingAgentAuthority(tx, principal.userId, now());
      const [run] = await tx
        .select()
        .from(textingAgentRuns)
        .where(and(eq(textingAgentRuns.userId, principal.userId), eq(textingAgentRuns.id, runId)))
        .for("update");
      if (!run) throw new AppError("not_found", "Texting run not found.");
      if (run.reason === "retry_requested") {
        if (input.action === "retry") return;
        throw new AppError(
          "conflict",
          "This request has already been queued again. Inspect the current run instead.",
        );
      }
      if (input.action === "retry") {
        if (run.state !== "blocked" || run.invocationId || run.reason !== "host_rejected")
          throw new AppError(
            "conflict",
            "Only a definitely rejected, unclaimed request can be retried.",
          );
        const channel = await runChannel(tx, run);
        if (
          !channel ||
          authority.readiness !== "ready" ||
          authority.schedule?.id !== run.scheduleId ||
          authority.connection?.id !== run.connectionId ||
          (channel === "sms" &&
            (!options.enabled() ||
              authority.connection.state !== "active" ||
              authority.connection.consentEpoch !== run.consentEpoch)) ||
          authority.schedule.authorizationConnectionId !== run.authorizationConnectionId ||
          textingHostBindingFingerprint(authority.schedule) !== run.hostBindingFingerprint
        )
          throw new AppError(
            "forbidden",
            "Restore the original connection and consent before retrying.",
          );
        await tx
          .update(textingAgentRuns)
          .set({ reason: "retry_requested", updatedAt: now() })
          .where(eq(textingAgentRuns.id, run.id));
        await tx
          .update(textingAgentQueue)
          .set({ runId: null, availableAt: new Date(now().getTime() + 5000) })
          .where(
            and(eq(textingAgentQueue.userId, principal.userId), eq(textingAgentQueue.runId, runId)),
          );
      } else {
        if (run.state === "completed")
          throw new AppError("conflict", "A completed reply cannot be reopened.");
        const work = run.work.map((item) =>
          item.state === "pending" ? { ...item, state: "uncertain" as const } : item,
        );
        await tx
          .update(textingAgentRuns)
          .set({ state: "blocked", reason: "human_closed", work, updatedAt: now() })
          .where(eq(textingAgentRuns.id, run.id));
        for (const item of work)
          await tx
            .update(textingAgentWork)
            .set({ item, updatedAt: now() })
            .where(
              and(
                eq(textingAgentWork.userId, principal.userId),
                eq(textingAgentWork.runId, run.id),
                eq(textingAgentWork.domain, item.domain),
                eq(textingAgentWork.key, item.key),
              ),
            );
      }
      await tx.insert(auditEvents).values(
        auditValues({
          action: `texting.agent.${input.action}`,
          before: { state: run.state },
          after: { action: input.action },
          entityId: run.id,
          entityType: "texting_agent_run",
          principal,
          requestId: crypto.randomUUID(),
        }),
      );
    });
    return status(principal);
  }
  return {
    ...textingRoutineRegistration(options),
    postMessage,
    status,
    configure,
    claim,
    checkpoint,
    reply,
    recover,
  };
}
