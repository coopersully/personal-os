import {
  auditEvents,
  type Database,
  financeChatMessages,
  financeConversationBatchMessages,
  financeLedgerChallenges,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { financeChallengeExpiredCode } from "@personal-os/domain";
import { and, count, eq, inArray, notExists, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { guardFinanceExecutionTransaction } from "./execution-owner-guard.js";

/** Shorter than the gap between twice-daily host runs, so the next one starts on fresh evidence. */
export const financeChallengeExpiryHours = 6;

/**
 * Closes runs whose prepared evidence no agent checked before the deadline. Nothing else ends
 * that wait, and one waiting run stops every later run for its owner. The candidate is retired
 * without applying it or asking its questions; the next run rebuilds it from current evidence.
 */
export function createFinanceChallengeExpiry({ db, now }: { db: Database; now: () => Date }) {
  const overdue = (executor: Pick<Database, "select">) =>
    and(
      eq(workspaceMaintenanceRuns.domain, "finances"),
      eq(workspaceMaintenanceRuns.status, "awaiting_agent_challenge"),
      sql`${workspaceMaintenanceRuns.updatedAt} < NOW() - ${financeChallengeExpiryHours} * INTERVAL '1 hour'`,
      // An accepted check is recovered and settled by its own handoff.
      notExists(
        executor
          .select({ id: financeLedgerChallenges.id })
          .from(financeLedgerChallenges)
          .where(
            and(
              eq(financeLedgerChallenges.runId, workspaceMaintenanceRuns.id),
              eq(financeLedgerChallenges.userId, workspaceMaintenanceRuns.userId),
              sql`${financeLedgerChallenges.candidateId}::text = ${workspaceMaintenanceRuns.checkpoint}->>'candidateId'`,
              inArray(financeLedgerChallenges.state, ["submitted", "resolved"]),
            ),
          ),
      ),
    );

  async function expire(userId: string, runId: string) {
    return db.transaction(async (tx) => {
      await guardFinanceExecutionTransaction(tx, userId, { hostSchedules: true });
      const [run] = await tx
        .select()
        .from(workspaceMaintenanceRuns)
        .where(
          and(
            eq(workspaceMaintenanceRuns.id, runId),
            eq(workspaceMaintenanceRuns.userId, userId),
            overdue(tx),
          ),
        )
        .for("update");
      if (!run) return false;
      const candidates = await tx
        .update(financeMaintenanceCandidates)
        .set({ state: "superseded", updatedAt: now() })
        .where(
          and(
            eq(financeMaintenanceCandidates.runId, run.id),
            eq(financeMaintenanceCandidates.userId, userId),
            inArray(financeMaintenanceCandidates.state, ["preparing", "ready_for_challenge"]),
          ),
        )
        .returning({ id: financeMaintenanceCandidates.id });
      const [unasked] = candidates.length
        ? await tx
            .select({ total: count() })
            .from(financeMaintenanceCandidateItems)
            .where(
              and(
                inArray(
                  financeMaintenanceCandidateItems.candidateId,
                  candidates.map((candidate) => candidate.id),
                ),
                eq(financeMaintenanceCandidateItems.disposition, "question"),
              ),
            )
        : [];
      const settledResult = {
        code: financeChallengeExpiredCode,
        recovery: "restart_with_current_evidence",
        asOf: now().toISOString(),
        applied: { transfers: 0, categorizations: 0 },
        questions: { created: 0, total: unasked?.total ?? 0 },
      };
      await tx
        .update(workspaceMaintenanceRuns)
        .set({
          lastSafeError: null,
          leaseClaimId: null,
          leaseExpiresAt: null,
          retryAt: null,
          settledResult,
          status: "completed_with_questions",
          updatedAt: sql`NOW()`,
        })
        .where(eq(workspaceMaintenanceRuns.id, run.id));
      // A message belongs to one run's batch. The ones this run never replied to go back to waiting,
      // so the next run or conversation turn still answers the person. An acknowledgement only
      // says the agent received a message, so it does not count as an answer.
      await tx.delete(financeConversationBatchMessages).where(
        and(
          eq(financeConversationBatchMessages.userId, userId),
          eq(financeConversationBatchMessages.runId, run.id),
          sql`NOT EXISTS (SELECT 1 FROM ${financeChatMessages} reply
              WHERE reply.user_id = ${userId}::uuid AND reply.run_id = ${run.id}::uuid
              AND reply.author_kind = 'agent'
              AND reply.source_message_ids @> to_jsonb(${financeConversationBatchMessages.messageId}::text))`,
        ),
      );
      await tx.insert(auditEvents).values(
        auditValues({
          action: "finance.maintenance_challenge_expired",
          entityId: run.id,
          entityType: "workspace_maintenance_run",
          principal: { actorId: "finance-maintenance-scheduler", actorType: "system", userId },
          requestId: `finance-challenge-expiry:${run.id}`,
          before: { status: run.status, waitingSince: run.updatedAt.toISOString() },
          after: { ...settledResult, status: "completed_with_questions" },
        }),
      );
      return true;
    });
  }

  /** One failed run is counted and retried on a later tick without holding back the others. */
  return async function expireUnreviewedChallenges(limit: number) {
    const rows = await db
      .select({ id: workspaceMaintenanceRuns.id, userId: workspaceMaintenanceRuns.userId })
      .from(workspaceMaintenanceRuns)
      .where(overdue(db))
      .orderBy(workspaceMaintenanceRuns.updatedAt)
      .limit(limit);
    const result = { expired: 0, failed: 0 };
    for (const row of rows) {
      try {
        if (await expire(row.userId, row.id)) result.expired += 1;
      } catch {
        result.failed += 1;
      }
    }
    return result;
  };
}
