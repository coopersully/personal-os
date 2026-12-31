import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  accessTokens,
  automationHostSchedules,
  type Database,
  financeAccounts,
  financeActiveTransactions,
  financeChatMessages,
  financeContextRevisions,
  financeConversationBatches,
  financeConversationBatchMessages,
  financeConversationCapabilities,
  financeConversationReadCursors,
  financeConversations,
  financeConversationTurnMessages,
  financeConversationTurns,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import {
  FINANCE_CONVERSATION_PROTOCOL_VERSION,
  type FinanceConversationMessage,
  type FinanceConversationReadiness,
  type FinanceConversationSendInput,
  financeConversationSendInputSchema,
  financeConversationSequenceSchema,
  financeMovementDirection,
  financeStoredAmountPrecision,
  idSchema,
  isExpiredFinanceChallenge,
  observeAutomationHostScheduleHealth,
  projectFinanceConversationReadiness,
} from "@personal-os/domain";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, sql } from "drizzle-orm";
import { activeHostConnectionGrant, financeHostSchedule } from "../agents/automation-host-grant.js";
import { AppError } from "../errors.js";
import { enqueueNativePushEvent } from "../notifications/native-push-service.js";
import type { Principal } from "../types.js";
import { requireWorkspaceExecution } from "../workspace-execution.js";
import {
  financeChatMessageFields,
  insertFinanceChatMessages,
  worthShowing,
} from "./chat-messages.js";
import { createFinanceAgentConversationService } from "./conversation-agent-service.js";
import { validateFinanceContext as validateContext } from "./conversation-context.js";
import {
  advanceConversationProof,
  type ConversationProof,
  conversationNonceDigest,
  decodeConversationBatchCursor,
  encodeConversationBatchCursor,
  postgresConversationBatchStore,
  releaseFailedRunMessages,
  requireConversationCausality,
  requireDeliveredConversationAcknowledgment,
} from "./conversation-service.js";
import {
  financeExecutionTokenSnapshot,
  guardFinanceExecutionTransaction,
} from "./execution-owner-guard.js";
import {
  getCurrentFinanceExecutionProof,
  nextFinanceProofGeneration,
  requireCurrentFinanceExecutionProof,
} from "./execution-proof.js";
import { requireHostRunAuthority } from "./host-run-authority.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
function replyReferences(parsed: FinanceConversationSendInput) {
  const refs = [...parsed.recordRefs];
  if (
    refs.length > 12 ||
    refs.some((ref) => ref.kind === "review_case" && ref.id !== parsed.caseId)
  )
    throw new AppError(
      "invalid_request",
      "Use at most twelve references and attach a review case through its causal case ID.",
    );
  if (parsed.caseId && !refs.some((ref) => ref.kind === "review_case"))
    refs.unshift({ kind: "review_case", id: parsed.caseId });
  return [
    ...new Map(
      refs.map((ref) => [
        ref.kind === "budget_plan"
          ? `${ref.kind}:${ref.id}:${ref.budgetVersionId}`
          : `${ref.kind}:${ref.id}`,
        ref,
      ]),
    ).values(),
  ];
}

function messageValue(row: typeof financeChatMessages.$inferSelect): FinanceConversationMessage {
  return {
    id: row.id,
    sequence: row.sequence.toString(),
    authorKind: row.authorKind,
    text: row.text,
    caseId: row.caseId ?? row.recordRefs.find((ref) => ref.kind === "review_case")?.id ?? null,
    recordRefs: row.recordRefs,
    runId: row.runId,
    sourceMessageIds: row.sourceMessageIds,
    createdAt: row.createdAt.toISOString(),
  };
}
/** Reuse immutable context provenance rather than copying inbound evidence to a new ledger. */
async function messageValues(
  db: Pick<Database, "select">,
  rows: Array<typeof financeChatMessages.$inferSelect>,
): Promise<FinanceConversationMessage[]> {
  const owner = rows[0]?.userId;
  const accountIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.recordRefs.filter((ref) => ref.kind === "account").map((ref) => ref.id),
      ),
    ),
  ];
  // Hydrate display-only fields at read time. Never accept a label from an agent or use it
  // as durable reference identity. One owner-scoped read covers the entire message page.
  const transactionIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.recordRefs.filter((ref) => ref.kind === "transaction").map((ref) => ref.id),
      ),
    ),
  ];
  const tx = financeActiveTransactions;
  const transfers =
    owner && transactionIds.length
      ? await db
          .select({
            id: tx.id,
            account: financeAccounts.name,
            amount: tx.amount,
            currencyCode: tx.currencyCode,
            direction: tx.direction,
            providerDirection: tx.providerDirection,
          })
          .from(tx)
          .innerJoin(
            financeAccounts,
            and(eq(tx.accountId, financeAccounts.id), eq(tx.userId, financeAccounts.userId)),
          )
          .where(and(eq(tx.userId, owner), inArray(tx.id, transactionIds)))
      : [];
  const transactions = new Map(
    transfers.map((item) => {
      const direction = financeMovementDirection(item);
      const movement =
        direction === "income" ? "In" : direction === "expense" ? "Out" : "Direction unknown";
      const value = Math.abs(item.amount) / 100;
      const amount =
        item.currencyCode && /^[A-Z]{3}$/.test(item.currencyCode)
          ? new Intl.NumberFormat("en-US", {
              ...financeStoredAmountPrecision,
              style: "currency",
              currency: item.currencyCode,
              currencyDisplay: item.currencyCode === "USD" ? "symbol" : "code",
            }).format(value)
          : value.toFixed(2);
      const account = item.account.replace(/(?:\d[ -]*){4,}/g, "••").trim();
      return [item.id, `${movement} · ${amount} · ${account}`.slice(0, 240)] as const;
    }),
  );
  const accounts =
    owner && accountIds.length
      ? await db
          .select({
            id: financeAccounts.id,
            name: financeAccounts.name,
            mask: financeAccounts.providerAccountMask,
          })
          .from(financeAccounts)
          .where(and(eq(financeAccounts.userId, owner), inArray(financeAccounts.id, accountIds)))
      : [];
  const labels = new Map(
    accounts.map((account) => [
      account.id,
      `${account.name}${account.mask ? ` · ••${account.mask}` : ""}`.slice(0, 240),
    ]),
  );
  function displayed(row: typeof financeChatMessages.$inferSelect): FinanceConversationMessage {
    const value = messageValue(row);
    return {
      ...value,
      recordRefs: value.recordRefs.map((ref) => {
        const displayLabel =
          row.userId !== owner
            ? undefined
            : ref.kind === "account"
              ? labels.get(ref.id)
              : ref.kind === "transaction"
                ? transactions.get(ref.id)
                : undefined;
        return displayLabel ? { ...ref, displayLabel } : ref;
      }),
    };
  }
  const smsRows = rows.filter(
    (row) =>
      row.authorKind === "user" &&
      row.sourceOperationId &&
      row.idempotencyKey === `sms-context:${row.sourceOperationId}`,
  );
  const ownerId = smsRows[0]?.userId;
  if (!ownerId) return rows.map(displayed);
  const sources = await db
    .select()
    .from(financeContextRevisions)
    .where(
      and(
        eq(financeContextRevisions.userId, ownerId),
        eq(financeContextRevisions.sourceKind, "sms"),
        inArray(
          financeContextRevisions.operationId,
          smsRows.flatMap((row) => (row.sourceOperationId ? [row.sourceOperationId] : [])),
        ),
      ),
    );
  return rows.map((row) => {
    const value = displayed(row);
    const source = sources.find(
      (source) =>
        source.userId === row.userId &&
        source.operationId === row.sourceOperationId &&
        source.text === row.text,
    );
    return source?.operationId
      ? {
          ...value,
          smsProvenance: {
            claimId: source.operationId,
            inboundMessageId: source.requestId,
            contextId: source.contextId,
            contextRevision: source.revision.toString(),
          },
        }
      : value;
  });
}

async function lockOwner(tx: Transaction, userId: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`finance-maintenance:${userId}`}, 0))`,
  );
}
export async function nextFinanceConversationSequence(tx: Transaction, userId: string) {
  const [row] = await tx
    .insert(financeConversations)
    .values({ userId, nextSequence: 1n })
    .onConflictDoUpdate({
      target: financeConversations.userId,
      set: { nextSequence: sql`${financeConversations.nextSequence} + 1` },
    })
    .returning();
  if (!row) throw new AppError("internal_error", "The Finance sequence was not allocated.");
  return row.nextSequence;
}

/** API-owned durable conversation protocol; no independent model dispatcher. */
export function createFinanceConversationService({
  db,
  now = () => new Date(),
}: {
  db: Database;
  now?: () => Date;
}) {
  async function liveSchedule(tx: Transaction, userId: string, scheduleId: string) {
    const [schedule] = await tx
      .select()
      .from(automationHostSchedules)
      .where(
        and(
          financeHostSchedule,
          eq(automationHostSchedules.userId, userId),
          eq(automationHostSchedules.id, scheduleId),
        ),
      )
      .for("share");
    if (!schedule) throw new AppError("not_found", "The Finance host registration was not found.");
    const tokens = await tx
      .select()
      .from(accessTokens)
      .where(
        and(
          eq(accessTokens.userId, userId),
          inArray(accessTokens.id, financeExecutionTokenSnapshot(tx, userId)),
          eq(accessTokens.authorizationConnectionId, schedule.authorizationConnectionId),
          activeHostConnectionGrant(now()),
        ),
      )
      .for("share");
    return {
      schedule,
      tokens,
      liveGrant: tokens.some((token) => token.scopes.includes("finances:maintain")),
    };
  }
  async function readiness(
    tx: Transaction,
    userId: string,
    scheduleId?: string,
  ): Promise<FinanceConversationReadiness> {
    const schedules = await tx
      .select()
      .from(automationHostSchedules)
      .where(
        and(
          financeHostSchedule,
          eq(automationHostSchedules.userId, userId),
          scheduleId ? eq(automationHostSchedules.id, scheduleId) : undefined,
        ),
      )
      .orderBy(desc(automationHostSchedules.updatedAt), desc(automationHostSchedules.id));
    if (scheduleId && !schedules.length)
      throw new AppError("not_found", "The Finance host registration was not found.");
    async function withHost(
      result: FinanceConversationReadiness,
      selected: (typeof schedules)[number],
    ) {
      const [latestRun] = await tx
        .select({
          id: workspaceMaintenanceRuns.id,
          status: workspaceMaintenanceRuns.status,
          updatedAt: workspaceMaintenanceRuns.updatedAt,
          lastSafeError: workspaceMaintenanceRuns.lastSafeError,
          settledResult: workspaceMaintenanceRuns.settledResult,
        })
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.userId, userId),
            eq(workspaceMaintenanceRuns.domain, "finances"),
            eq(workspaceMaintenanceRuns.automationScheduleId, selected.id),
            eq(
              workspaceMaintenanceRuns.authorizationConnectionId,
              selected.authorizationConnectionId,
            ),
          ),
        )
        .orderBy(desc(workspaceMaintenanceRuns.createdAt), desc(workspaceMaintenanceRuns.id))
        .limit(1);
      const [latestReply] = await tx
        .select({ createdAt: financeChatMessages.createdAt })
        .from(financeConversationTurns)
        .innerJoin(
          financeConversationTurnMessages,
          and(
            eq(financeConversationTurnMessages.userId, userId),
            eq(financeConversationTurnMessages.turnId, financeConversationTurns.id),
          ),
        )
        .innerJoin(
          financeChatMessages,
          and(
            eq(financeChatMessages.userId, userId),
            eq(financeChatMessages.id, financeConversationTurnMessages.replyMessageId),
          ),
        )
        .where(
          and(
            eq(financeConversationTurns.userId, userId),
            eq(financeConversationTurns.automationScheduleId, selected.id),
            eq(
              financeConversationTurns.authorizationConnectionId,
              selected.authorizationConnectionId,
            ),
          ),
        )
        .orderBy(desc(financeChatMessages.createdAt))
        .limit(1);
      return {
        ...result,
        host: {
          scheduleId: selected.id,
          connectionId: selected.authorizationConnectionId,
          label: selected.schedule.label,
          trigger: selected.schedule.trigger,
          nextExpectedAt: observeAutomationHostScheduleHealth(selected.schedule, now())
            .nextExpectedAt,
          ...(latestReply ? { latestChatReplyAt: latestReply.createdAt.toISOString() } : {}),
          latestRun: latestRun
            ? {
                id: latestRun.id,
                status: latestRun.status,
                updatedAt: latestRun.updatedAt.toISOString(),
                failureMessage: isExpiredFinanceChallenge(latestRun)
                  ? "No agent finished checking the evidence in time, so this run changed nothing."
                  : (latestRun.lastSafeError?.message ?? null),
              }
            : null,
        },
      };
    }
    let fallback: {
      result: FinanceConversationReadiness;
      schedule: (typeof schedules)[number];
    } | null = null;
    for (const candidate of schedules) {
      const { schedule, liveGrant, tokens } = await liveSchedule(tx, userId, candidate.id);
      let executionAuthorized = false;
      for (const token of tokens) {
        if (!token.scopes.includes("finances:maintain")) continue;
        try {
          // liveSchedule already requires an unrevoked bearer or its matching live
          // refresh grant. Project standing connection authority, then check current
          // scopes and bypass; incoming requests still enforce bearer expiry.
          await requireWorkspaceExecution(
            tx,
            {
              userId,
              actorId: token.id,
              actorType: "agent",
              authorizationConnectionId: schedule.authorizationConnectionId,
              scopes: new Set(token.scopes),
            },
            "finances",
          );
          executionAuthorized = true;
          break;
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== "forbidden") throw error;
        }
      }
      const proof = await getCurrentFinanceExecutionProof(
        tx,
        userId,
        schedule.id,
        schedule.authorizationConnectionId,
      );
      const [olderProtocol] = !proof
        ? await tx
            .select({ id: financeConversationCapabilities.id })
            .from(financeConversationCapabilities)
            .where(
              and(
                eq(financeConversationCapabilities.userId, userId),
                eq(financeConversationCapabilities.automationScheduleId, schedule.id),
                eq(
                  financeConversationCapabilities.authorizationConnectionId,
                  schedule.authorizationConnectionId,
                ),
                ne(
                  financeConversationCapabilities.protocolVersion,
                  FINANCE_CONVERSATION_PROTOCOL_VERSION,
                ),
              ),
            )
            .limit(1)
        : [];
      const registrationState =
        schedule.schedule.state === "active"
          ? "active"
          : schedule.schedule.state === "paused"
            ? "paused"
            : schedule.schedule.state === "setup_pending"
              ? "missing"
              : "revoked";
      const result = projectFinanceConversationReadiness({
        registrationState,
        executionAuthorized,
        connectionState: liveGrant ? "live" : "disconnected",
        messageCapability: !proof
          ? olderProtocol
            ? "protocol_upgrade_required"
            : "unverified"
          : proof.protocolVersion !== FINANCE_CONVERSATION_PROTOCOL_VERSION
            ? "protocol_upgrade_required"
            : proof.verifiedAt
              ? "verified"
              : proof.expiresAt <= now()
                ? "expired"
                : "unverified",
      });
      if (result.canSend) return withHost(result, candidate);
      fallback ??= { result, schedule: candidate };
    }
    return (
      (fallback ? await withHost(fallback.result, fallback.schedule) : null) ??
      projectFinanceConversationReadiness({
        registrationState: "missing",
        executionAuthorized: false,
        connectionState: "missing",
        messageCapability: "unverified",
      })
    );
  }
  async function ownedRun(tx: Transaction, principal: Principal, runId: string) {
    const [run] = await tx
      .select()
      .from(workspaceMaintenanceRuns)
      .where(
        and(
          eq(workspaceMaintenanceRuns.userId, principal.userId),
          eq(workspaceMaintenanceRuns.id, runId),
          eq(workspaceMaintenanceRuns.domain, "finances"),
        ),
      )
      .for("update");
    if (!run) throw new AppError("not_found", "The Finance run was not found.");
    if (
      principal.actorType !== "agent" ||
      !run.automationScheduleId ||
      !run.authorizationConnectionId
    )
      throw new AppError("forbidden", "Use the original registered Finance host.");
    await requireHostRunAuthority(tx, run, principal, now());
    await requireWorkspaceExecution(tx, principal, "finances", now());
    return run;
  }
  async function batch(tx: Transaction, principal: Principal, runId: string) {
    const run = await ownedRun(tx, principal, runId);
    const saved = await postgresConversationBatchStore.findBatch(tx, principal.userId, runId);
    if (!saved)
      throw new AppError("conflict", "Start Finance maintenance to capture its message batch.");
    const proof = await requireCurrentFinanceExecutionProof(
      tx,
      principal.userId,
      run.automationScheduleId as string,
      run.authorizationConnectionId as string,
    );
    // Recovery can rebind the run. The immutable batch identifies its original
    // collector, while the current proof identifies the host answering now.
    return { saved, replyScheduleId: proof.automationScheduleId };
  }
  async function turnAuthority(
    tx: Transaction,
    principal: Principal,
    scheduleId: string,
    connectionId: string,
  ) {
    await requireHostRunAuthority(
      tx,
      {
        userId: principal.userId,
        automationScheduleId: scheduleId,
        authorizationConnectionId: connectionId,
      },
      principal,
      now(),
    );
    await requireWorkspaceExecution(tx, principal, "finances", now());
    await requireCurrentFinanceExecutionProof(tx, principal.userId, scheduleId, connectionId);
  }
  async function ownedTurn(tx: Transaction, principal: Principal, turnId: string) {
    const [turn] = await tx
      .select()
      .from(financeConversationTurns)
      .where(
        and(
          eq(financeConversationTurns.userId, principal.userId),
          eq(financeConversationTurns.id, turnId),
        ),
      )
      .for("update");
    if (!turn) throw new AppError("not_found", "The Finance conversation turn was not found.");
    await turnAuthority(tx, principal, turn.automationScheduleId, turn.authorizationConnectionId);
    return turn;
  }
  async function guardTurn(tx: Transaction, principal: Principal) {
    await guardFinanceExecutionTransaction(tx, principal.userId, {
      actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
      connectionIds: principal.authorizationConnectionId
        ? [principal.authorizationConnectionId]
        : [],
      hostSchedules: true,
    });
    await lockOwner(tx, principal.userId);
  }
  return {
    ...createFinanceAgentConversationService({
      db,
      now,
      lockOwner,
      nextSequence: nextFinanceConversationSequence,
      validateContext,
      present: messageValue,
      presentMany: messageValues,
    }),
    /** Atomic bounded capture/resume; no financial run is created, rebound or advanced. */
    async beginTurn(principal: Principal, scheduleId: string) {
      return db.transaction(async (tx) => {
        await guardTurn(tx, principal);
        const { schedule } = await liveSchedule(tx, principal.userId, scheduleId);
        await turnAuthority(tx, principal, scheduleId, schedule.authorizationConnectionId);
        let [turn] = await tx
          .select()
          .from(financeConversationTurns)
          .where(
            and(
              eq(financeConversationTurns.userId, principal.userId),
              eq(financeConversationTurns.automationScheduleId, scheduleId),
              eq(
                financeConversationTurns.authorizationConnectionId,
                schedule.authorizationConnectionId,
              ),
              sql`EXISTS (SELECT 1 FROM ${financeConversationTurnMessages} tm WHERE tm.user_id = ${principal.userId}::uuid AND tm.turn_id = ${financeConversationTurns.id} AND tm.reply_message_id IS NULL)`,
            ),
          )
          .orderBy(asc(financeConversationTurns.createdAt), asc(financeConversationTurns.id))
          .limit(1)
          .for("update");
        if (!turn) {
          await releaseFailedRunMessages(tx, principal.userId);
          const pending = await tx
            .select()
            .from(financeChatMessages)
            .where(
              and(
                eq(financeChatMessages.userId, principal.userId),
                eq(financeChatMessages.authorKind, "user"),
                sql`NOT EXISTS (SELECT 1 FROM ${financeConversationTurnMessages} tm WHERE tm.user_id = ${principal.userId}::uuid AND tm.message_id = ${financeChatMessages.id})`,
                sql`NOT EXISTS (SELECT 1 FROM ${financeConversationBatchMessages} bm WHERE bm.user_id = ${principal.userId}::uuid AND bm.message_id = ${financeChatMessages.id})`,
              ),
            )
            .orderBy(asc(financeChatMessages.sequence))
            .limit(100);
          const lastPending = pending.at(-1);
          if (!lastPending) return { turn: null, messages: [] };
          [turn] = await tx
            .insert(financeConversationTurns)
            .values({
              userId: principal.userId,
              automationScheduleId: scheduleId,
              authorizationConnectionId: schedule.authorizationConnectionId,
              cutoffSequence: lastPending.sequence,
              createdAt: now(),
            })
            .returning();
          if (!turn) throw new AppError("internal_error", "The conversation turn was not saved.");
          const turnId = turn.id;
          await tx.insert(financeConversationTurnMessages).values(
            pending.map((message) => ({
              userId: principal.userId,
              turnId,
              messageId: message.id,
            })),
          );
        }
        const sources = await tx
          .select({ message: financeChatMessageFields })
          .from(financeConversationTurnMessages)
          .innerJoin(
            financeChatMessages,
            and(
              eq(financeChatMessages.userId, financeConversationTurnMessages.userId),
              eq(financeChatMessages.id, financeConversationTurnMessages.messageId),
            ),
          )
          .where(
            and(
              eq(financeConversationTurnMessages.userId, principal.userId),
              eq(financeConversationTurnMessages.turnId, turn.id),
              isNull(financeConversationTurnMessages.replyMessageId),
            ),
          )
          .orderBy(asc(financeChatMessages.sequence));
        await tx
          .update(financeConversationTurnMessages)
          .set({
            deliveredAt: sql`coalesce(${financeConversationTurnMessages.deliveredAt}, ${now()})`,
          })
          .where(
            and(
              eq(financeConversationTurnMessages.userId, principal.userId),
              eq(financeConversationTurnMessages.turnId, turn.id),
              isNull(financeConversationTurnMessages.replyMessageId),
            ),
          );
        return {
          turn: {
            id: turn.id,
            automationScheduleId: turn.automationScheduleId,
            authorizationConnectionId: turn.authorizationConnectionId,
            cutoffSequence: turn.cutoffSequence.toString(),
            createdAt: turn.createdAt.toISOString(),
          },
          messages: await messageValues(
            tx,
            sources.map((row) => row.message),
          ),
        };
      });
    },
    async acknowledgeTurn(principal: Principal, turnId: string, messageIds: string[]) {
      if (messageIds.length > 100)
        throw new AppError("invalid_request", "Acknowledge at most 100 delivered messages.");
      return db.transaction(async (tx) => {
        await guardTurn(tx, principal);
        await ownedTurn(tx, principal, turnId);
        const rows = await tx
          .select()
          .from(financeConversationTurnMessages)
          .where(
            and(
              eq(financeConversationTurnMessages.userId, principal.userId),
              eq(financeConversationTurnMessages.turnId, turnId),
              isNotNull(financeConversationTurnMessages.deliveredAt),
              inArray(financeConversationTurnMessages.messageId, messageIds),
            ),
          );
        requireDeliveredConversationAcknowledgment(
          rows.map((row) => row.messageId),
          messageIds,
        );
        if (messageIds.length)
          await tx
            .update(financeConversationTurnMessages)
            .set({
              acknowledgedAt: sql`coalesce(${financeConversationTurnMessages.acknowledgedAt}, ${now()})`,
            })
            .where(
              and(
                eq(financeConversationTurnMessages.userId, principal.userId),
                eq(financeConversationTurnMessages.turnId, turnId),
                inArray(financeConversationTurnMessages.messageId, messageIds),
              ),
            );
        return { acknowledgedMessageIds: messageIds };
      });
    },
    async replyToTurn(
      principal: Principal,
      turnId: string,
      input: {
        text: string;
        idempotencyKey: string;
        sourceMessageIds: string[];
        caseId?: string | null;
        recordRefs?: FinanceConversationSendInput["recordRefs"] | undefined;
      },
    ) {
      const parsed = financeConversationSendInputSchema.parse({
        text: input.text,
        idempotencyKey: input.idempotencyKey,
        caseId: input.caseId ?? null,
        recordRefs: input.recordRefs ?? [],
      });
      const recordRefs = replyReferences(parsed);
      if (
        !input.sourceMessageIds.length ||
        input.sourceMessageIds.length > 100 ||
        new Set(input.sourceMessageIds).size !== input.sourceMessageIds.length
      )
        throw new AppError("invalid_request", "Choose one to 100 exact source messages.");
      return db.transaction(async (tx) => {
        await guardTurn(tx, principal);
        const turn = await ownedTurn(tx, principal, turnId);
        const sources = await tx
          .select({ member: financeConversationTurnMessages, message: financeChatMessageFields })
          .from(financeConversationTurnMessages)
          .innerJoin(
            financeChatMessages,
            and(
              eq(financeChatMessages.userId, financeConversationTurnMessages.userId),
              eq(financeChatMessages.id, financeConversationTurnMessages.messageId),
            ),
          )
          .where(
            and(
              eq(financeConversationTurnMessages.userId, principal.userId),
              eq(financeConversationTurnMessages.turnId, turnId),
              isNotNull(financeConversationTurnMessages.deliveredAt),
              inArray(financeConversationTurnMessages.messageId, input.sourceMessageIds),
            ),
          );
        if (
          sources.length !== input.sourceMessageIds.length ||
          sources.some((row) => row.message.sequence > turn.cutoffSequence)
        )
          throw new AppError(
            "conflict",
            "Cite only delivered messages from this fixed conversation turn.",
          );
        if (
          parsed.caseId &&
          !sources.some((row) => messageValue(row.message).caseId === parsed.caseId)
        )
          throw new AppError("conflict", "The reply case must match its sources.");
        const [existing] = await tx
          .select()
          .from(financeChatMessages)
          .where(
            and(
              eq(financeChatMessages.userId, principal.userId),
              eq(financeChatMessages.authorKind, "agent"),
              eq(financeChatMessages.idempotencyKey, parsed.idempotencyKey),
            ),
          );
        if (existing) {
          if (
            existing.runId ||
            existing.text !== parsed.text ||
            messageValue(existing).caseId !== parsed.caseId ||
            !isDeepStrictEqual(existing.recordRefs, recordRefs) ||
            !isDeepStrictEqual(existing.sourceMessageIds, input.sourceMessageIds) ||
            sources.some((row) => row.member.replyMessageId !== existing.id)
          )
            throw new AppError(
              "conflict",
              "This reply identity already has different content or sources.",
            );
          return messageValue(existing);
        }
        if (sources.some((row) => row.member.replyMessageId))
          throw new AppError("conflict", "A source message already has a committed reply.");
        await validateContext(tx, principal.userId, {
          ...parsed,
          caseId: null,
          recordRefs: recordRefs.filter((ref) => ref.kind !== "review_case"),
        });
        const [message] = await insertFinanceChatMessages(tx, [
          {
            ...parsed,
            userId: principal.userId,
            authorKind: "agent",
            caseOwnerId: parsed.caseId ? principal.userId : null,
            recordRefs,
            runId: null,
            replyScheduleId: turn.automationScheduleId,
            sourceMessageIds: input.sourceMessageIds,
            sequence: await nextFinanceConversationSequence(tx, principal.userId),
            createdAt: now(),
          },
        ]);
        if (!message) throw new AppError("internal_error", "The Finance reply was not saved.");
        await tx
          .update(financeConversationTurnMessages)
          .set({ replyMessageId: message.id })
          .where(
            and(
              eq(financeConversationTurnMessages.userId, principal.userId),
              eq(financeConversationTurnMessages.turnId, turnId),
              inArray(financeConversationTurnMessages.messageId, input.sourceMessageIds),
            ),
          );
        await enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId: message.id,
          kind: "reply",
          sourceRevision: "1",
          createdAt: message.createdAt,
        });
        return messageValue(message);
      });
    },
    async getReadiness(userId: string) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, userId, { hostSchedules: true });
        return readiness(tx, userId);
      });
    },
    async getHostReadiness(userId: string, scheduleId: string, transaction?: Transaction) {
      if (transaction) return readiness(transaction, userId, scheduleId);
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, userId, { hostSchedules: true });
        return readiness(tx, userId, scheduleId);
      });
    },
    // Scope retries to the owner's human messages, including those outside the latest page.
    async messageReceipt(userId: string, key: string) {
      const [row] = await db
        .select()
        .from(financeChatMessages)
        .where(
          and(
            eq(financeChatMessages.userId, userId),
            eq(financeChatMessages.authorKind, "user"),
            eq(financeChatMessages.idempotencyKey, key),
          ),
        )
        .limit(1);
      return row ? messageValue(row) : null;
    },
    async send(principal: Principal, raw: FinanceConversationSendInput) {
      if (principal.actorType !== "user" || principal.actorId !== principal.userId)
        throw new AppError("forbidden", "Only the owner can send a Finance message.");
      const input = financeConversationSendInputSchema.parse(raw);
      if (
        input.caseId &&
        !input.recordRefs.some((ref) => ref.kind === "review_case" && ref.id === input.caseId)
      )
        input.recordRefs.push({ kind: "review_case", id: input.caseId });
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const [existing] = await tx
          .select()
          .from(financeChatMessages)
          .where(
            and(
              eq(financeChatMessages.userId, principal.userId),
              eq(financeChatMessages.authorKind, "user"),
              eq(financeChatMessages.idempotencyKey, input.idempotencyKey),
            ),
          );
        if (existing) {
          if (
            existing.text !== input.text ||
            messageValue(existing).caseId !== input.caseId ||
            !isDeepStrictEqual(existing.recordRefs, input.recordRefs)
          )
            throw new AppError("conflict", "This message identity already has different content.");
          return messageValue(existing);
        }
        if (!(await readiness(tx, principal.userId)).canSend)
          throw new AppError(
            "conflict",
            "Verify an active Finance host message protocol before sending.",
          );
        await validateContext(tx, principal.userId, input);
        const sequence = await nextFinanceConversationSequence(tx, principal.userId);
        const [row] = await insertFinanceChatMessages(tx, [
          {
            ...input,
            userId: principal.userId,
            sequence,
            authorKind: "user",
            caseOwnerId: input.caseId ? principal.userId : null,
            sourceMessageIds: [],
            createdAt: now(),
          },
        ]);
        if (!row) throw new AppError("internal_error", "The Finance message was not accepted.");
        return messageValue(row);
      });
    },
    async history(
      userId: string,
      after = "0",
      limit = 50,
      backward?: { before?: string | undefined },
    ) {
      const sequence = BigInt(financeConversationSequenceSchema.parse(after));
      const before =
        backward?.before === undefined
          ? undefined
          : BigInt(financeConversationSequenceSchema.parse(backward.before));
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new AppError("invalid_request", "Choose a page size between 1 and 100.");
      const rows = await db
        .select()
        .from(financeChatMessages)
        .where(
          and(
            eq(financeChatMessages.userId, userId),
            backward
              ? before === undefined
                ? undefined
                : lt(financeChatMessages.sequence, before)
              : gt(financeChatMessages.sequence, sequence),
            // Paging back is a person reading the conversation; reading on must miss nothing.
            backward ? worthShowing(userId) : undefined,
          ),
        )
        .orderBy(backward ? desc(financeChatMessages.sequence) : asc(financeChatMessages.sequence))
        .limit(limit + 1);
      const messages = await messageValues(
        db,
        backward ? rows.slice(0, limit).reverse() : rows.slice(0, limit),
      );
      return {
        messages,
        nextCursor:
          rows.length > limit
            ? ((backward ? messages[0] : messages.at(-1))?.sequence ?? null)
            : null,
      };
    },
    async messageContext(userId: string, messageId: string) {
      const id = idSchema.parse(messageId);
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, userId, {});
        const [target] = await tx
          .select()
          .from(financeChatMessages)
          .where(and(eq(financeChatMessages.userId, userId), eq(financeChatMessages.id, id)))
          .limit(1);
        if (!target) throw new AppError("not_found", "The Finance source message was not found.");
        const before = await tx
          .select()
          .from(financeChatMessages)
          .where(
            and(
              eq(financeChatMessages.userId, userId),
              lt(financeChatMessages.sequence, target.sequence),
            ),
          )
          .orderBy(desc(financeChatMessages.sequence))
          .limit(10);
        const after = await tx
          .select()
          .from(financeChatMessages)
          .where(
            and(
              eq(financeChatMessages.userId, userId),
              gt(financeChatMessages.sequence, target.sequence),
            ),
          )
          .orderBy(asc(financeChatMessages.sequence))
          .limit(10);
        return {
          targetMessageId: target.id,
          messages: await messageValues(tx, [...before.reverse(), target, ...after]),
        };
      });
    },
    async markRendered(principal: Principal, throughSequence: string) {
      if (principal.actorType !== "user" || principal.actorId !== principal.userId)
        throw new AppError("forbidden", "Only the owner can mark rendered Finance messages read.");
      const through = BigInt(financeConversationSequenceSchema.parse(throughSequence));
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const [conversation] = await tx
          .select()
          .from(financeConversations)
          .where(eq(financeConversations.userId, principal.userId));
        if (through > (conversation?.nextSequence ?? 0n))
          throw new AppError("conflict", "The rendered cursor exceeds the saved conversation.");
        const [cursor] = await tx
          .insert(financeConversationReadCursors)
          .values({ userId: principal.userId, readThroughSequence: through, updatedAt: now() })
          .onConflictDoUpdate({
            target: financeConversationReadCursors.userId,
            set: {
              readThroughSequence: sql`greatest(${financeConversationReadCursors.readThroughSequence}, ${through}::bigint)`,
              updatedAt: now(),
            },
          })
          .returning();
        return { readThroughSequence: cursor?.readThroughSequence.toString() ?? "0" };
      });
    },
    async pageBatch(principal: Principal, runId: string, after = "0", limit = 50) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 100)
        throw new AppError("invalid_request", "Choose a page size between 1 and 100.");
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const { saved } = await batch(tx, principal, runId);
        const [privateBatch] = await tx
          .select({ cursorKey: financeConversationBatches.cursorKey })
          .from(financeConversationBatches)
          .where(
            and(
              eq(financeConversationBatches.userId, principal.userId),
              eq(financeConversationBatches.runId, runId),
            ),
          );
        if (!privateBatch)
          throw new AppError("conflict", "The saved message batch is unavailable.");
        const sequence = decodeConversationBatchCursor(
          after,
          principal.userId,
          saved,
          privateBatch.cursorKey,
        );
        if (sequence > BigInt(saved.cutoffSequence))
          throw new AppError("conflict", "The page cursor exceeds this fixed batch.");
        const rows = await tx
          .select({ message: financeChatMessageFields })
          .from(financeConversationBatchMessages)
          .innerJoin(
            financeChatMessages,
            and(
              eq(financeChatMessages.userId, financeConversationBatchMessages.userId),
              eq(financeChatMessages.id, financeConversationBatchMessages.messageId),
            ),
          )
          .where(
            and(
              eq(financeConversationBatchMessages.userId, principal.userId),
              eq(financeConversationBatchMessages.runId, runId),
              gt(financeChatMessages.sequence, sequence),
            ),
          )
          .orderBy(asc(financeChatMessages.sequence))
          .limit(limit + 1);
        const messages = await messageValues(
          tx,
          rows.slice(0, limit).map(({ message }) => message),
        );
        if (messages.length)
          await tx
            .update(financeConversationBatchMessages)
            .set({
              deliveredAt: sql`coalesce(${financeConversationBatchMessages.deliveredAt}, ${now()})`,
            })
            .where(
              and(
                eq(financeConversationBatchMessages.userId, principal.userId),
                eq(financeConversationBatchMessages.runId, runId),
                inArray(
                  financeConversationBatchMessages.messageId,
                  messages.map((message) => message.id),
                ),
              ),
            );
        return {
          batch: saved,
          messages,
          nextCursor:
            rows.length > limit
              ? encodeConversationBatchCursor(
                  principal.userId,
                  saved,
                  messages.at(-1)?.sequence ?? "0",
                  privateBatch.cursorKey,
                )
              : null,
        };
      });
    },
    async acknowledgeBatch(principal: Principal, runId: string, messageIds: string[]) {
      if (messageIds.length > 100)
        throw new AppError("invalid_request", "Acknowledge at most 100 delivered messages.");
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        await batch(tx, principal, runId);
        const delivered = await tx
          .select({ id: financeConversationBatchMessages.messageId })
          .from(financeConversationBatchMessages)
          .where(
            and(
              eq(financeConversationBatchMessages.userId, principal.userId),
              eq(financeConversationBatchMessages.runId, runId),
              isNotNull(financeConversationBatchMessages.deliveredAt),
              inArray(financeConversationBatchMessages.messageId, messageIds),
            ),
          );
        requireDeliveredConversationAcknowledgment(
          delivered.map((row) => row.id),
          messageIds,
        );
        if (messageIds.length)
          await tx
            .update(financeConversationBatchMessages)
            .set({
              acknowledgedAt: sql`coalesce(${financeConversationBatchMessages.acknowledgedAt}, ${now()})`,
            })
            .where(
              and(
                eq(financeConversationBatchMessages.userId, principal.userId),
                eq(financeConversationBatchMessages.runId, runId),
                inArray(financeConversationBatchMessages.messageId, messageIds),
              ),
            );
        return { acknowledgedMessageIds: messageIds };
      });
    },
    async reply(
      principal: Principal,
      input: {
        runId: string;
        text: string;
        idempotencyKey: string;
        sourceMessageIds: string[];
        caseId?: string | null;
        recordRefs?: FinanceConversationSendInput["recordRefs"] | undefined;
      },
    ) {
      const parsed = financeConversationSendInputSchema.parse({
        text: input.text,
        idempotencyKey: input.idempotencyKey,
        caseId: input.caseId ?? null,
        recordRefs: input.recordRefs ?? [],
      });
      const recordRefs = replyReferences(parsed);
      if (!input.sourceMessageIds.length || input.sourceMessageIds.length > 100)
        throw new AppError("invalid_request", "A reply requires bounded batch source messages.");
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const { saved, replyScheduleId } = await batch(tx, principal, input.runId);
        const sourceRows = await tx
          .select({ message: financeChatMessageFields })
          .from(financeConversationBatchMessages)
          .innerJoin(
            financeChatMessages,
            and(
              eq(financeChatMessages.userId, financeConversationBatchMessages.userId),
              eq(financeChatMessages.id, financeConversationBatchMessages.messageId),
            ),
          )
          .where(
            and(
              eq(financeConversationBatchMessages.userId, principal.userId),
              eq(financeConversationBatchMessages.runId, input.runId),
              isNotNull(financeConversationBatchMessages.deliveredAt),
              inArray(financeConversationBatchMessages.messageId, input.sourceMessageIds),
            ),
          );
        const sources = sourceRows.map(({ message }) => messageValue(message));
        requireConversationCausality(saved, sources, input.sourceMessageIds);
        if (parsed.caseId && !sources.some((source) => source.caseId === parsed.caseId))
          throw new AppError("conflict", "The reply case must match its batch sources.");
        const [existing] = await tx
          .select()
          .from(financeChatMessages)
          .where(
            and(
              eq(financeChatMessages.userId, principal.userId),
              eq(financeChatMessages.authorKind, "agent"),
              eq(financeChatMessages.idempotencyKey, parsed.idempotencyKey),
            ),
          );
        if (existing) {
          if (
            existing.runId !== input.runId ||
            existing.text !== parsed.text ||
            messageValue(existing).caseId !== parsed.caseId ||
            !isDeepStrictEqual(existing.recordRefs, recordRefs) ||
            !isDeepStrictEqual(existing.sourceMessageIds, input.sourceMessageIds)
          )
            throw new AppError("conflict", "This reply identity already has different content.");
          return messageValue(existing);
        }
        await validateContext(tx, principal.userId, {
          ...parsed,
          caseId: null,
          recordRefs: recordRefs.filter((ref) => ref.kind !== "review_case"),
        });
        const [row] = await insertFinanceChatMessages(tx, [
          {
            ...parsed,
            userId: principal.userId,
            authorKind: "agent",
            caseOwnerId: parsed.caseId ? principal.userId : null,
            recordRefs,
            runId: input.runId,
            replyScheduleId,
            sourceMessageIds: input.sourceMessageIds,
            sequence: await nextFinanceConversationSequence(tx, principal.userId),
            createdAt: now(),
          },
        ]);
        if (!row) throw new AppError("internal_error", "The Finance reply was not persisted.");
        await enqueueNativePushEvent(tx, {
          userId: principal.userId,
          sourceId: row.id,
          kind: "reply",
          sourceRevision: "1",
          createdAt: row.createdAt,
        });
        return messageValue(row);
      });
    },
    async issueChallenge(principal: Principal, scheduleId: string) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const { schedule, liveGrant } = await liveSchedule(tx, principal.userId, scheduleId);
        if (
          !liveGrant ||
          schedule.schedule.state !== "active" ||
          principal.actorType !== "user" ||
          principal.actorId !== principal.userId
        )
          throw new AppError(
            "forbidden",
            "Enroll an active host with the owner's live Finance grant.",
          );
        const [counter] = await tx
          .select({
            value: sql<string | null>`max(${financeConversationCapabilities.generation})::text`,
          })
          .from(financeConversationCapabilities)
          .where(
            and(
              eq(financeConversationCapabilities.userId, principal.userId),
              eq(financeConversationCapabilities.automationScheduleId, scheduleId),
              eq(
                financeConversationCapabilities.authorizationConnectionId,
                schedule.authorizationConnectionId,
              ),
              eq(
                financeConversationCapabilities.protocolVersion,
                FINANCE_CONVERSATION_PROTOCOL_VERSION,
              ),
            ),
          );
        const generation = nextFinanceProofGeneration(
          counter?.value === null || counter?.value === undefined ? null : BigInt(counter.value),
        );
        const issuedAt = now();
        const nonce = randomBytes(32).toString("hex");
        const [row] = await tx
          .insert(financeConversationCapabilities)
          .values({
            userId: principal.userId,
            automationScheduleId: scheduleId,
            authorizationConnectionId: schedule.authorizationConnectionId,
            protocolVersion: FINANCE_CONVERSATION_PROTOCOL_VERSION,
            generation,
            nonceDigest: conversationNonceDigest(nonce),
            challengeText: nonce,
            expiresAt: new Date(issuedAt.getTime() + 600000),
            createdAt: issuedAt,
          })
          .returning();
        if (!row) throw new AppError("internal_error", "The message challenge was not issued.");
        return {
          challengeId: row.id,
          nonce,
          protocolVersion: row.protocolVersion,
          expiresAt: row.expiresAt.toISOString(),
        };
      });
    },
    async advanceChallenge(
      principal: Principal,
      challengeId: string,
      operation: Parameters<typeof advanceConversationProof>[0]["operation"],
    ) {
      return db.transaction(async (tx) => {
        await guardFinanceExecutionTransaction(tx, principal.userId, {
          actorIds: principal.actorType === "agent" ? [principal.actorId] : [],
          connectionIds: principal.authorizationConnectionId
            ? [principal.authorizationConnectionId]
            : [],
          hostSchedules: true,
        });
        await lockOwner(tx, principal.userId);
        const [row] = await tx
          .select()
          .from(financeConversationCapabilities)
          .where(
            and(
              eq(financeConversationCapabilities.userId, principal.userId),
              eq(financeConversationCapabilities.id, challengeId),
            ),
          )
          .for("update");
        if (!row) throw new AppError("not_found", "The message challenge was not found.");
        const { schedule, liveGrant } = await liveSchedule(
          tx,
          principal.userId,
          row.automationScheduleId,
        );
        const [token] = await tx
          .select()
          .from(accessTokens)
          .where(
            and(
              eq(accessTokens.userId, principal.userId),
              eq(accessTokens.id, principal.actorId),
              eq(accessTokens.authorizationConnectionId, row.authorizationConnectionId),
              activeHostConnectionGrant(now()),
            ),
          )
          .for("share");
        if (principal.actorType !== "agent" || !token?.scopes.includes("finances:maintain"))
          throw new AppError("forbidden", "Use the original authenticated Finance host.");
        await requireWorkspaceExecution(tx, principal, "finances", now());
        const latest = await getCurrentFinanceExecutionProof(
          tx,
          principal.userId,
          row.automationScheduleId,
          row.authorizationConnectionId,
          row.protocolVersion,
        );
        if (latest?.id !== row.id)
          throw new AppError("conflict", "Use the current Finance protocol challenge.");
        const proof: ConversationProof = { ...row, challengeId: row.id };
        const next = advanceConversationProof({
          proof,
          binding: {
            userId: principal.userId,
            automationScheduleId: schedule.id,
            authorizationConnectionId: principal.authorizationConnectionId ?? "",
            protocolVersion: FINANCE_CONVERSATION_PROTOCOL_VERSION,
          },
          liveGrant: liveGrant && schedule.schedule.state === "active",
          now: now(),
          operation,
        });
        const [changed] = await tx
          .update(financeConversationCapabilities)
          .set({
            fetchedAt: next.fetchedAt,
            acknowledgedAt: next.acknowledgedAt,
            respondedAt: next.respondedAt,
            verifiedAt: next.verifiedAt,
            response: next.response,
          })
          .where(
            and(
              eq(financeConversationCapabilities.id, row.id),
              eq(financeConversationCapabilities.userId, principal.userId),
              eq(financeConversationCapabilities.automationScheduleId, row.automationScheduleId),
              eq(
                financeConversationCapabilities.authorizationConnectionId,
                row.authorizationConnectionId,
              ),
              eq(financeConversationCapabilities.protocolVersion, row.protocolVersion),
              row.generation === null
                ? isNull(financeConversationCapabilities.generation)
                : eq(financeConversationCapabilities.generation, row.generation),
            ),
          )
          .returning({ id: financeConversationCapabilities.id });
        if (!changed)
          throw new AppError(
            "conflict",
            "The current Finance protocol challenge changed before persistence.",
          );
        return {
          challengeId: row.id,
          protocolVersion: row.protocolVersion,
          verified: next.verifiedAt !== null,
          ...(operation.kind === "fetch" ? { nonce: row.challengeText } : {}),
        };
      });
    },
  };
}
