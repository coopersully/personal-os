import { randomUUID } from "node:crypto";
import type { RequestLog } from "../types.js";

/**
 * One scheduled Finance maintenance tick.
 *
 * Maintenance recovery, the deadline on unfinished evidence checks, the re-check of blocked runs,
 * and dispatch run first and never wait on, or fail with, owner-approved batch execution. A blocked run whose blockers cleared is requeued
 * before dispatch, so it resumes in the same tick. A batch failure is logged here; its own durable
 * retry bound decides when that approval stops.
 */
export async function runFinanceMaintenanceTick({
  recoverAcceptedWork,
  expireUnreviewedChallenges,
  resumeClearedBlockedRuns,
  dispatchDue,
  processApprovedBatches,
  log,
}: {
  recoverAcceptedWork: () => Promise<{ failedRecoveries: number }>;
  expireUnreviewedChallenges: () => Promise<{ failed: number }>;
  resumeClearedBlockedRuns: () => Promise<{ failed: number }>;
  dispatchDue: () => Promise<unknown>;
  processApprovedBatches: () => Promise<unknown>;
  log?: ((entry: RequestLog) => void) | undefined;
}) {
  const recovery = await recoverAcceptedWork();
  const expiry = await expireUnreviewedChallenges();
  const blocked = await resumeClearedBlockedRuns();
  await dispatchDue();
  const startedAt = Date.now();
  try {
    await processApprovedBatches();
  } catch {
    // The failure text can carry query parameters; only a stable code is logged.
    log?.({
      code: "finance_approved_batch_failed",
      durationMs: Date.now() - startedAt,
      event: "finance_approved_batch_failed",
      method: "SCHEDULER",
      path: "/internal/finances/maintenance",
      requestId: randomUUID(),
      status: 500,
    });
  }
  if (recovery.failedRecoveries)
    throw new Error("Some Finance maintenance handoffs could not be recovered.");
  if (expiry.failed) throw new Error("Some overdue Finance evidence checks could not be closed.");
  if (blocked.failed)
    throw new Error("Some blocked Finance maintenance runs could not be re-checked.");
}
