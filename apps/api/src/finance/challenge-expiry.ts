import {
  auditEvents,
  type Database,
  financeLedgerChallenges,
  financeMaintenanceCandidateItems,
  financeMaintenanceCandidates,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { and, count, eq, inArray, notExists, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { guardFinanceExecutionTransaction } from "./execution-owner-guard.js";

/** Stable code on the settled result of a run whose agent never finished its evidence check. */
export const financeChallengeExpiredCode = "finance_challenge_expired";
/** Shorter than the gap between twice-daily host runs, so the next one starts on fresh evidence. */
export const financeChallengeExpiryHours = 6;

/** True when a run closed only because its evidence check was never finished. */
export function isExpiredFinanceChallenge(run: { settledResult?: unknown } | null | undefined) {
  return (
    (run?.settledResult as { code?: unknown } | null | undefined)?.code ===
    financeChallengeExpiredCode
  );
}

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
