import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { idSchema } from "@personal-os/domain";
import type { Principal } from "../types.js";
import { AppError } from "../errors.js";
import type { FinanceTransaction } from "./context.js";
import type {
  RepairCaptureInspection,
  RepairCaptureOutcome,
  RepairCaptureReceipt,
  RepairContextClock,
  RepairOriginalSource,
  RepairReplyCapturePort,
  RepairReplyCommand,
  RepairRouteInspection,
} from "./sms-repair-context-contract.js";
import type {
  ProposedCaptureRow,
  ProposedRepairContextStore,
  ProposedRouteLoad,
} from "./sms-repair-context-store.js";

/** Internal, injected contracts. No repository, verifier, registration or public admission. */
export type LockedRepairRoute = Extract<ProposedRouteLoad, { state: "locked" }>;
export type RepairLiveCheck =
  | { state: "ready" }
  | Pick<Extract<RepairRouteInspection, { reason: string }>, "state" | "reason">;

export interface FinanceRepairContextDependencies {
  store: Pick<ProposedRepairContextStore, "inspectCapture" | "insertCaptured">;
  verifier: Pick<RepairReplyCapturePort, "withVerifiedRepairReply">;
  /** Establish the actual request's complete owner/token plan BEFORE any child/route locks.
   * Reentry inside the verifier callback may only assert the SAME already-held plan: never
   * acquire a new owner/token lock or expand the plan after the child lock. */
  guardCaptureRead(tx: FinanceTransaction, ownerId: string, command: RepairReplyCommand): Promise<void>;
  /** Native owner-joined route/capture reader; no caller-provided receipt or reconstructed proof. */
  readCurrentRoute(tx: FinanceTransaction, ownerId: string, routeId: string): Promise<ProposedRouteLoad>;
  /** Complete owner/token/host plan, then accepted Texting connection/message/child NOWAIT
   * sublocks BEFORE readCurrentRoute locks the route. No caller-provided proof substitutes. */
  guardRouteRead(tx: FinanceTransaction, ownerId: string, routeId: string, principal: Principal): Promise<void>;
  /** Reload actual authority, consent/epoch, deadline, context and source under the already
   * established complete lock plan; never acquire new owner/token/connection/child locks here. */
  checkLiveRoute(tx: FinanceTransaction, input: {
    ownerId: string;
    principal: Principal;
    locked: LockedRepairRoute;
  }, clock: RepairContextClock): Promise<RepairLiveCheck>;
  readDelivery(tx: FinanceTransaction, input: {
    ownerId: string;
    receivingRunId: string;
    messageId: string;
  }): Promise<{ deliveredAt: string | null; acknowledgedAt: string | null } | null>;
  /** Only invoked INSIDE the verifier's same-tx callback. Implementer reloads native admission
   * fields and appends canonical context/message in this tx; returned data grants no authority.
   * Inbound claim/connection/epoch/expiry must not be invented from RepairOriginalSource. */
  appendAdmittedChild(tx: FinanceTransaction, ownerId: string, command: RepairReplyCommand,
    source: RepairOriginalSource, clock: RepairContextClock): Promise<ProposedCaptureRow>;
}

export function repairDecimal(value: string, allowZero = false): bigint {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) throw new AppError("conflict", "Repair evidence has an invalid native revision.");
  const parsed = BigInt(value);
  if (parsed < (allowZero ? 0n : 1n) || parsed > 9_223_372_036_854_775_807n)
    throw new AppError("conflict", "Repair evidence exceeds the native revision range.");
  return parsed;
}

export function repairInstant(value: string | Date): number {
  const parsed = value instanceof Date ? value.getTime() : Date.parse(value);
  if (!Number.isFinite(parsed)) throw new AppError("conflict", "Repair evidence has an invalid instant.");
  return parsed;
}

/** Identity hash only, never a proof or transferable admission. Exact accepted text is retained. */
export function repairCaptureRequestHash(ownerId: string, command: RepairReplyCommand): string {
  return createHash("sha256").update(JSON.stringify([
    ownerId, command.operationId, command.replyBindingId, command.inboundMessageId,
    command.work.domain, command.work.kind, command.work.id, command.work.revision,
    command.work.actionRevision, command.text,
  ])).digest("hex");
}

function snapshotCommand(ownerId: string, command: RepairReplyCommand): RepairReplyCommand {
  for (const id of [ownerId, command.operationId, command.replyBindingId, command.inboundMessageId,
    command.work.id, command.work.revision]) idSchema.parse(id);
  if (command.work.domain !== "finances" || command.work.kind !== "repair" || !command.text.trim())
    throw new AppError("invalid_request", "An exact Finance repair child and accepted text are required.");
  return Object.freeze({ ...command, work: Object.freeze({ ...command.work }) });
}

export function requireRepairCapture(ownerId: string, capture: ProposedCaptureRow): RepairCaptureReceipt {
  const r = capture.receipt;
  for (const id of [ownerId, capture.routeId, r.ownerId, r.childOperationId, r.replyBindingId,
    r.inboundClaimId, r.inboundMessageId, r.textingConnectionId, r.contextId,
    r.canonicalMessageId, r.source.originalRunId, r.source.originalBatch.runId,
    r.source.sourceWork.id, r.source.originalBatch.automationScheduleId, r.source.originalBatch.authorizationConnectionId,
    r.source.outboundMessageId, r.source.notificationMembership.attemptId,
    r.source.notificationMembership.intentId]) idSchema.parse(id);
  if (r.ownerId !== ownerId || r.source.ownerId !== ownerId ||
    r.source.notificationMembership.userId !== ownerId ||
    r.source.sourceWork.domain !== "finances" || r.source.sourceWork.kind !== "repair" ||
    r.source.sourceWork.revision !== r.source.originalRunId ||
    r.source.originalBatch.runId !== r.source.originalRunId ||
    !Number.isInteger(r.consentEpoch) || r.consentEpoch < 1 || !/^[a-f0-9]{64}$/.test(r.requestHash))
    throw new AppError("conflict", "Repair capture native identities do not agree.");
  repairInstant(r.source.originalBatch.capturedAt);
  repairDecimal(r.contextRevision);
  if (repairDecimal(r.canonicalMessageSequence) <= repairDecimal(r.source.originalBatch.cutoffSequence, true) ||
    repairInstant(r.expiresAt) <= repairInstant(r.capturedAt) ||
    repairInstant(r.capturedAt) < repairInstant(r.source.originalBatch.capturedAt))
    throw new AppError("conflict", "Repair capture timing or message sequence does not agree.");
  return r;
}

export function requireLockedRepairRoute(ownerId: string, routeId: string, loaded: ProposedRouteLoad): LockedRepairRoute {
  if (loaded.state !== "locked")
    throw new AppError("conflict", "The repair route is not available for a fresh inspection.", {
      reasonCode: loaded.state === "stale_revision" ? "stale_revision" : "proof_unavailable",
    });
  const r = requireRepairCapture(ownerId, loaded.capture);
  if (loaded.row.ownerId !== ownerId || loaded.row.routeId !== routeId ||
    loaded.capture.routeId !== routeId || loaded.row.childOperationId !== r.childOperationId ||
    loaded.row.canonicalMessageId !== r.canonicalMessageId)
    throw new AppError("conflict", "The repair route does not match its immutable capture.", {
      reasonCode: "route_capture_identity_mismatch",
    });
  repairDecimal(loaded.row.routeRevision);
  if ((loaded.row.state === "awaiting_host" && loaded.row.reservation !== null) ||
    (loaded.row.state === "reserved" && loaded.row.reservation === null))
    throw new AppError("conflict", "Repair route reservation state is inconsistent.");
  return loaded;
}

export function createFinanceRepairContextPort(deps: FinanceRepairContextDependencies):
  Pick<RepairReplyCapturePort, "inspectCapture" | "inspectRoute"> & {
    captureRepairReply(tx: FinanceTransaction, ownerId: string, command: RepairReplyCommand,
      clock: RepairContextClock): Promise<RepairCaptureOutcome>;
  } {
  async function inspectCapture(tx: FinanceTransaction, ownerId: string,
    raw: RepairReplyCommand): Promise<RepairCaptureInspection> {
    const command = snapshotCommand(ownerId, raw);
    await deps.guardCaptureRead(tx, ownerId, command);
    const result = await deps.store.inspectCapture(tx, {
      ownerId, command, requestHash: repairCaptureRequestHash(ownerId, command),
    });
    if (result.state === "conflict") throw new AppError("conflict", "Repair capture identity changed.", { reasonCode: result.reason });
    if (result.state === "captured") {
      const r = requireRepairCapture(ownerId, result);
      if (r.childOperationId !== command.operationId || r.replyBindingId !== command.replyBindingId ||
        r.inboundMessageId !== command.inboundMessageId || r.requestHash !== repairCaptureRequestHash(ownerId, command))
        throw new AppError("conflict", "Repair capture content does not match the admitted child.");
    }
    // No catch: SQL-aborted transactions must escape to their owner for rollback.
    return result;
  }
  return {
    inspectCapture,
    async inspectRoute(tx, ownerId, routeId, principal, clock) {
      if (principal.userId !== ownerId) throw new AppError("forbidden", "Repair route belongs to another owner.");
      await deps.guardRouteRead(tx, ownerId, routeId, principal);
      const locked = requireLockedRepairRoute(ownerId, routeId, await deps.readCurrentRoute(tx, ownerId, routeId));
      const live = await deps.checkLiveRoute(tx, { ownerId, principal, locked }, clock);
      const identity = { routeId, routeRevision: locked.row.routeRevision };
      if (live.state !== "ready") return { ...identity, ...live };
      if (repairInstant(locked.capture.receipt.expiresAt) <= repairInstant(clock()))
        return { ...identity, state: "expired", reason: "expired" };
      const row = locked.row;
      if (row.state === "held" || row.state === "expired" || row.state === "uncertain")
        return { ...identity, state: row.state, reason: row.reason };
      if (row.state === "awaiting_host") return { ...identity, state: "awaiting_host" };
      const delivery = await deps.readDelivery(tx, {
        ownerId, receivingRunId: row.reservation.receivingRunId, messageId: row.canonicalMessageId,
      });
      if (!delivery || (delivery.acknowledgedAt !== null && delivery.deliveredAt === null))
        return { ...identity, state: "uncertain", reason: "proof_unavailable" };
      if (delivery.deliveredAt !== null) repairInstant(delivery.deliveredAt);
      if (delivery.acknowledgedAt !== null &&
        repairInstant(delivery.acknowledgedAt) < repairInstant(delivery.deliveredAt!))
        return { ...identity, state: "uncertain", reason: "proof_unavailable" };
      // Fresh live guards still apply after the membership read; a timestamp is not authority.
      const final = await deps.checkLiveRoute(tx, { ownerId, principal, locked }, clock);
      if (final.state !== "ready") return { ...identity, ...final };
      if (repairInstant(locked.capture.receipt.expiresAt) <= repairInstant(clock()))
        return { ...identity, state: "expired", reason: "expired" };
      return { ...identity, receivingRunId: row.reservation.receivingRunId,
        state: delivery.acknowledgedAt !== null ? "acknowledged" : delivery.deliveredAt !== null ? "body_released" : "reserved" };
    },
    async captureRepairReply(tx, ownerId, raw, clock) {
      const command = snapshotCommand(ownerId, raw);
      const prior = await inspectCapture(tx, ownerId, command);
      if (prior.state !== "absent") return prior;
      let active = true;
      let invoked = false;
      let captured: Extract<RepairCaptureOutcome, { state: "captured" }> | null = null;
      try {
        const result = await deps.verifier.withVerifiedRepairReply(tx, ownerId, command, clock, async (source) => {
          if (!active || invoked) throw new AppError("conflict", "Repair admission callback is single use.");
          invoked = true;
          const current = await inspectCapture(tx, ownerId, command);
          if (current.state === "captured") return (captured = current);
          if (current.state !== "absent") throw new AppError("conflict", "Repair capture inspection is uncertain.");
          if (source.ownerId !== ownerId || source.sourceWork.revision !== command.work.revision ||
            source.sourceWork.id !== command.work.id || source.sourceWork.actionRevision !== command.work.actionRevision)
            throw new AppError("conflict", "Verified repair source changed.");
          const capture = await deps.appendAdmittedChild(tx, ownerId, command, source, clock);
          const receipt = requireRepairCapture(ownerId, capture);
          if (receipt.requestHash !== repairCaptureRequestHash(ownerId, command) ||
            receipt.childOperationId !== command.operationId || receipt.replyBindingId !== command.replyBindingId ||
            receipt.inboundMessageId !== command.inboundMessageId ||
            !isDeepStrictEqual(receipt.source, source))
            throw new AppError("conflict", "Canonical repair capture differs from verified admission.");
          const stored = await deps.store.insertCaptured(tx, {
            ownerId, command, requestHash: receipt.requestHash, capture,
          }, clock);
          if (stored.state !== "inserted" && stored.state !== "replayed")
            throw new AppError("conflict", "Repair capture was not durably accepted in its owning transaction.");
          if (!isDeepStrictEqual(stored.capture, capture) || stored.route.state !== "awaiting_host" ||
            stored.route.routeRevision !== "1" || stored.route.ownerId !== ownerId || stored.route.childOperationId !== command.operationId ||
            stored.route.routeId !== capture.routeId || stored.route.canonicalMessageId !== receipt.canonicalMessageId)
            throw new AppError("conflict", "Stored repair capture or initial route changed.");
          captured = { state: "captured", receipt, routeId: capture.routeId };
          return captured;
        });
        if (invoked && (result.state !== "captured" || captured === null ||
          !isDeepStrictEqual(result, captured)))
          throw new AppError("conflict", "Repair callback outcome requires rollback.");
        if (!invoked && result.state === "captured")
          throw new AppError("conflict", "Repair capture was returned outside the verified callback.");
        return result;
      } finally {
        active = false;
      }
    },
  };
}
