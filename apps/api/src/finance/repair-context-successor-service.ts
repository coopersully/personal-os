import { isDeepStrictEqual } from "node:util";
import type { workspaceMaintenanceRuns } from "@personal-os/database";
import { idSchema, type FinanceConversationBatch, type FinanceHumanWorkRef } from "@personal-os/domain";
import { AppError } from "../errors.js";
import type { FinanceTransaction } from "./context.js";
import type {
  RepairCaptureReceipt,
  RepairContextClock,
  RepairReservationPrecondition,
  RepairSourceDisposition,
  RepairSuccessorInput,
  RepairSuccessorOutcome,
  RepairSuccessorPort,
} from "./sms-repair-context-contract.js";
import type { ProposedRepairContextStore } from "./sms-repair-context-store.js";
import {
  type LockedRepairRoute,
  type RepairLiveCheck,
  repairCaptureRequestHash,
  repairDecimal,
  repairInstant,
  requireLockedRepairRoute,
} from "./sms-repair-context-port.js";

type NativeRun = typeof workspaceMaintenanceRuns.$inferSelect;
type OwnedBatch = { ownerId: string; batch: FinanceConversationBatch };
export interface FinanceRepairSuccessorDependencies {
  store: Pick<ProposedRepairContextStore, "loadRouteForUpdate">;
  /** Establish actual complete owner/token/host plan FIRST, then native Texting connection,
   * messages, immutable-claim and child NOWAIT sublocks in the accepted order BEFORE the
   * route load below. May pre-read owner-bound metadata to build the plan, never as authority.
   * Later checks only revalidate that plan; no late owner/token/connection/child acquisition. */
  prepareGuardPlan(tx: FinanceTransaction, input: RepairSuccessorInput): Promise<void>;
  readRun(tx: FinanceTransaction, ownerId: string, runId: string): Promise<NativeRun | null>;
  readBatch(tx: FinanceTransaction, ownerId: string, runId: string): Promise<OwnedBatch | null>;
  /** Existing loadFinanceRunAttentionWork semantic derivation, not global resolver relaxation. */
  loadAttentionWork(tx: FinanceTransaction, run: NativeRun): Promise<FinanceHumanWorkRef>;
  readCanonicalContext(tx: FinanceTransaction, ownerId: string, receipt: RepairCaptureReceipt): Promise<{
    ownerId: string;
    contextId: string;
    currentRevision: string;
    operationId: string;
    text: string;
    message: { ownerId: string; id: string; runId: string | null; sourceOperationId: string | null;
      sequence: string; text: string };
  } | null>;
  checkLiveRoute(tx: FinanceTransaction, input: RepairSuccessorInput,
    locked: LockedRepairRoute, clock: RepairContextClock): Promise<RepairLiveCheck>;
  checkCandidate(tx: FinanceTransaction, input: RepairSuccessorInput, candidate: NativeRun,
    batch: FinanceConversationBatch, clock: RepairContextClock): Promise<RepairLiveCheck>;
  /** A server-private, tx/owner/route/candidate-bound designation boundary. Implementer must
   * reject ordinary inspection outside the NEW batch + membership + route CAS transaction.
   * No exported constructor/JSON flag can satisfy it. This factory itself never reserves. */
  assertAtomicDesignation(tx: FinanceTransaction, input: RepairSuccessorInput): Promise<void>;
  /** Only called after assertAtomicDesignation, excluding EXACT candidate, never arbitrary runs. */
  hasUnrelatedNewerRun(tx: FinanceTransaction, input: {
    ownerId: string;
    originalRun: NativeRun;
    excludedCandidateRunId: string;
  }): Promise<boolean>;
}

/** Predicate service only. Actual stores, native guards and atomic batch adapter remain injected
 * and unregistered. No SQL, nested transaction, reservation write, wake or financial effect. */
export function createFinanceRepairContextSuccessorService(
  deps: FinanceRepairSuccessorDependencies,
): RepairSuccessorPort {
  async function load(tx: FinanceTransaction, input: RepairSuccessorInput) {
    if (input.principal.userId !== input.ownerId)
      throw new AppError("forbidden", "Repair successor belongs to another owner.");
    for (const id of [input.ownerId, input.routeId, input.candidateRunId]) idSchema.parse(id);
    repairDecimal(input.expectedRouteRevision);
    await deps.prepareGuardPlan(tx, input);
    const loaded = await deps.store.loadRouteForUpdate(tx, {
      ownerId: input.ownerId, routeId: input.routeId,
      expectedRouteRevision: input.expectedRouteRevision,
    });
    if (loaded.state === "uncertain" || loaded.state === "unavailable" || loaded.state === "absent") return null;
    const locked = requireLockedRepairRoute(input.ownerId, input.routeId, loaded);
    if (locked.row.routeRevision !== input.expectedRouteRevision)
      throw new AppError("conflict", "Repair route changed; inspect its current revision.");
    return locked;
  }

  async function source(tx: FinanceTransaction, input: RepairSuccessorInput,
    locked: LockedRepairRoute): Promise<{ disposition: RepairSourceDisposition; run: NativeRun | null }> {
    const receipt = locked.capture.receipt;
    const run = await deps.readRun(tx, input.ownerId, receipt.source.originalRunId);
    if (!run || run.userId !== input.ownerId || run.id !== receipt.source.originalRunId || run.domain !== "finances")
      return { disposition: { state: "unavailable", reason: "Original native Finance run is unavailable." }, run: null };
    const original = await deps.readBatch(tx, input.ownerId, run.id);
    if (!original || original.ownerId !== input.ownerId ||
      !isDeepStrictEqual(original.batch, receipt.source.originalBatch) ||
      !run.automationScheduleId || !run.authorizationConnectionId ||
      run.automationScheduleId !== original.batch.automationScheduleId ||
      run.authorizationConnectionId !== original.batch.authorizationConnectionId)
      return { disposition: { state: "unavailable", reason: "Frozen original host and native batch proof are unavailable." }, run };
    if (!isDeepStrictEqual(run.scope, receipt.source.scope))
      return { disposition: { state: "changed", reason: "Original Finance scope changed." }, run };
    if (run.status !== "blocked" && run.status !== "failed_terminal")
      return { disposition: { state: "resolved", reason: "Original run no longer has actionable repair work." }, run };
    const current = await deps.loadAttentionWork(tx, run);
    const frozen = receipt.source.sourceWork;
    if (current.domain !== "finances" || current.kind !== "repair" || current.revision !== run.id ||
      current.id !== frozen.id || current.actionRevision !== frozen.actionRevision)
      return { disposition: { state: "changed", reason: "Current native repair action differs from the frozen action." }, run };
    return { disposition: { state: "same_frozen_action" }, run };
  }

  async function contextIsCurrent(tx: FinanceTransaction, input: RepairSuccessorInput,
    locked: LockedRepairRoute): Promise<boolean> {
    const receipt = locked.capture.receipt;
    const native = await deps.readCanonicalContext(tx, input.ownerId, receipt);
    if (!native || native.ownerId !== input.ownerId || native.contextId !== receipt.contextId ||
      native.currentRevision !== receipt.contextRevision || native.operationId !== receipt.childOperationId ||
      native.message.ownerId !== input.ownerId || native.message.id !== receipt.canonicalMessageId ||
      native.message.runId !== receipt.source.originalRunId ||
      native.message.sourceOperationId !== receipt.childOperationId ||
      native.message.sequence !== receipt.canonicalMessageSequence || native.message.text !== native.text) return false;
    return repairCaptureRequestHash(input.ownerId, {
      operationId: receipt.childOperationId, replyBindingId: receipt.replyBindingId,
      inboundMessageId: receipt.inboundMessageId, work: receipt.source.sourceWork, text: native.text,
    }) === receipt.requestHash;
  }

  function liveOutcome(live: RepairLiveCheck): RepairSuccessorOutcome | null {
    return live.state === "ready" ? null : { state: live.state, reason: live.reason };
  }

  return {
    async inspectCapturedSource(tx, input, clock) {
      const locked = await load(tx, input);
      if (!locked) return { state: "unavailable", reason: "Capture or native route proof is unavailable." };
      const live = await deps.checkLiveRoute(tx, input, locked, clock);
      if (live.state !== "ready") return {
        state: live.reason === "source_resolved" ? "resolved" : live.reason === "source_changed" ? "changed" : "unavailable",
        reason: live.reason,
      };
      return (await source(tx, input, locked)).disposition;
    },
    async inspectSuccessor(tx, input, clock) {
      const locked = await load(tx, input);
      if (!locked) return { state: "uncertain", reason: "proof_unavailable" };
      const receipt = locked.capture.receipt;
      let failure = liveOutcome(await deps.checkLiveRoute(tx, input, locked, clock));
      if (failure) return failure;
      if (repairInstant(receipt.expiresAt) <= repairInstant(clock())) return { state: "expired", reason: "expired" };
      if (locked.row.state === "held" || locked.row.state === "expired" || locked.row.state === "uncertain")
        return { state: locked.row.state, reason: locked.row.reason };
      if (locked.row.reservation !== null && locked.row.reservation.receivingRunId !== input.candidateRunId)
        return { state: "waiting", reason: "Repair context remains reserved to another receiving run." };
      const capturedSource = await source(tx, input, locked);
      if (capturedSource.disposition.state !== "same_frozen_action") {
        const state = capturedSource.disposition.state;
        return { state: state === "unavailable" ? "uncertain" : "held",
          reason: state === "resolved" ? "source_resolved" : state === "changed" ? "source_changed" : "proof_unavailable" };
      }
      if (!await contextIsCurrent(tx, input, locked)) return { state: "held", reason: "context_revision_changed" };
      const candidate = await deps.readRun(tx, input.ownerId, input.candidateRunId);
      if (!candidate || candidate.userId !== input.ownerId || candidate.domain !== "finances" ||
        candidate.id !== input.candidateRunId || candidate.id === receipt.source.originalRunId)
        return { state: "held", reason: "original_binding_unavailable" };
      const frozen = receipt.source.originalBatch;
      if (!candidate.automationScheduleId || !candidate.authorizationConnectionId ||
        candidate.automationScheduleId !== frozen.automationScheduleId ||
        candidate.authorizationConnectionId !== frozen.authorizationConnectionId)
        return { state: "held", reason: "host_binding_changed" };
      if (candidate.status === "failed_terminal" || candidate.status === "failed_recoverable" || candidate.status === "blocked")
        return { state: "held", reason: "reserved_run_failed" };
      const originalRun = capturedSource.run!;
      const newer = candidate.createdAt > originalRun.createdAt ||
        (candidate.createdAt.getTime() === originalRun.createdAt.getTime() && candidate.id > originalRun.id);
      if (!newer) return { state: "waiting", reason: "No later eligible natural Finance run is available." };
      const ownedBatch = await deps.readBatch(tx, input.ownerId, candidate.id);
      if (!ownedBatch || ownedBatch.ownerId !== input.ownerId || ownedBatch.batch.runId !== candidate.id ||
        ownedBatch.batch.automationScheduleId !== frozen.automationScheduleId ||
        ownedBatch.batch.authorizationConnectionId !== frozen.authorizationConnectionId)
        return { state: "uncertain", reason: "proof_unavailable" };
      const batch = ownedBatch.batch;
      const sequence = repairDecimal(receipt.canonicalMessageSequence);
      if (sequence <= repairDecimal(frozen.cutoffSequence, true) || sequence > repairDecimal(batch.cutoffSequence, true))
        return { state: "waiting", reason: "Repair context is outside the candidate's fixed cutoff." };
      if (locked.row.reservation !== null && locked.row.reservation.candidateCutoffSequence !== batch.cutoffSequence)
        throw new AppError("conflict", "Reserved repair cutoff changed.");
      failure = liveOutcome(await deps.checkCandidate(tx, input, candidate, batch, clock));
      if (failure) return failure;
      // The candidate exception is scoped to this actual designation tx, not global currentness.
      await deps.assertAtomicDesignation(tx, input);
      if (await deps.hasUnrelatedNewerRun(tx, {
        ownerId: input.ownerId, originalRun, excludedCandidateRunId: candidate.id,
      })) return { state: "held", reason: "source_changed" };
      failure = liveOutcome(await deps.checkLiveRoute(tx, input, locked, clock));
      if (failure) return failure;
      failure = liveOutcome(await deps.checkCandidate(tx, input, candidate, batch, clock));
      if (failure) return failure;
      // Read the semantic source and context again after any dependency's lock wait.
      const finalSource = await source(tx, input, locked);
      if (finalSource.disposition.state !== "same_frozen_action")
        return { state: finalSource.disposition.state === "unavailable" ? "uncertain" : "held",
          reason: finalSource.disposition.state === "resolved" ? "source_resolved" :
            finalSource.disposition.state === "changed" ? "source_changed" : "proof_unavailable" };
      if (!await contextIsCurrent(tx, input, locked)) return { state: "held", reason: "context_revision_changed" };
      const checkedAt = clock();
      if (repairInstant(receipt.expiresAt) <= repairInstant(checkedAt)) return { state: "expired", reason: "expired" };
      const precondition: RepairReservationPrecondition = {
        ownerId: input.ownerId, routeId: input.routeId, routeRevision: locked.row.routeRevision,
        childOperationId: receipt.childOperationId, canonicalMessageId: receipt.canonicalMessageId,
        contextId: receipt.contextId, contextRevision: receipt.contextRevision,
        originalRunId: receipt.source.originalRunId, originalBatchRunId: frozen.runId,
        targetScheduleId: frozen.automationScheduleId,
        targetAuthorizationConnectionId: frozen.authorizationConnectionId,
        receivingRunId: candidate.id, candidateCutoffSequence: batch.cutoffSequence,
        sourceWork: receipt.source.sourceWork, checkedAt: checkedAt.toISOString(), expiresAt: receipt.expiresAt,
      };
      return { state: locked.row.reservation === null ? "eligible" : "same_reserved_run", precondition };
    },
  };
}
