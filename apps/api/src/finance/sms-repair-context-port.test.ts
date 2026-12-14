import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { FinanceTransaction } from "./context.js";
import type { Principal } from "../types.js";
import type { ProposedCaptureRow } from "./sms-repair-context-store.js";
import { createFinanceRepairContextPort, type FinanceRepairContextDependencies, repairCaptureRequestHash } from "./sms-repair-context-port.js";

function fixture() {
  const ownerId = randomUUID();
  const originalRunId = randomUUID();
  const tx = {} as FinanceTransaction; // Unit fake only; no SQL rollback/authority claim.
  const clock = () => new Date("2026-11-03T12:00:00Z");
  const work = { id: randomUUID(), domain: "finances", kind: "repair", revision: originalRunId, actionRevision: `sha256:${"a".repeat(64)}` } as const;
  const command = { operationId: randomUUID(), replyBindingId: randomUUID(), inboundMessageId: randomUUID(), work, text: "Exact repair context" };
  const capture: ProposedCaptureRow = { routeId: randomUUID(), receipt: {
    ownerId, childOperationId: command.operationId, replyBindingId: command.replyBindingId,
    inboundClaimId: randomUUID(), inboundMessageId: command.inboundMessageId,
    textingConnectionId: randomUUID(), consentEpoch: 1, requestHash: repairCaptureRequestHash(ownerId, command),
    source: { ownerId, sourceWork: work, originalRunId, scope: { type: "all_outstanding" },
      originalBatch: { runId: originalRunId, automationScheduleId: randomUUID(), authorizationConnectionId: randomUUID(), cutoffSequence: "0", capturedAt: "2026-11-03T10:00:00Z" },
      notificationMembership: { userId: ownerId, attemptId: randomUUID(), intentId: randomUUID() }, outboundMessageId: randomUUID() },
    contextId: randomUUID(), contextRevision: "1", canonicalMessageId: randomUUID(), canonicalMessageSequence: "1",
    capturedAt: "2026-11-03T11:00:00Z", expiresAt: "2026-11-03T13:00:00Z",
  } };
  const row = { ownerId, routeId: capture.routeId, childOperationId: command.operationId,
    canonicalMessageId: capture.receipt.canonicalMessageId, routeRevision: "1", createdAt: capture.receipt.capturedAt,
    updatedAt: capture.receipt.capturedAt, state: "awaiting_host", reservation: null, reason: null } as const;
  const deps: FinanceRepairContextDependencies = {
    store: { inspectCapture: vi.fn(async () => ({ state: "absent" as const })),
      insertCaptured: vi.fn(async () => ({ state: "inserted" as const, capture, route: row })) },
    verifier: { withVerifiedRepairReply: vi.fn(async (_tx, _owner, _command, _clock, callback) => callback(capture.receipt.source)) },
    guardCaptureRead: vi.fn(async () => {}), guardRouteRead: vi.fn(async () => {}),
    readCurrentRoute: vi.fn(async () => ({ state: "locked" as const, row, capture })),
    checkLiveRoute: vi.fn(async () => ({ state: "ready" as const })),
    readDelivery: vi.fn(async () => ({ deliveredAt: null, acknowledgedAt: null })),
    appendAdmittedChild: vi.fn(async () => capture),
  };
  const principal: Principal = { actorType: "agent", actorId: randomUUID(), userId: ownerId, scopes: new Set(["finances:read"]) };
  return { ownerId, tx, command, capture, row, deps, principal, clock, port: createFinanceRepairContextPort(deps) };
}

describe("Finance repair capture DI port", () => {
  it("replays immutable capture without a new verifier callback or append", async () => {
    const f = fixture();
    vi.mocked(f.deps.store.inspectCapture).mockResolvedValue({ state: "captured", ...f.capture });
    expect(await f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).toEqual({ state: "captured", ...f.capture });
    expect(f.deps.verifier.withVerifiedRepairReply).not.toHaveBeenCalled();
    expect(f.deps.appendAdmittedChild).not.toHaveBeenCalled();
  });
  it("keeps incomplete inspection uncertain rather than admitting a new capture", async () => {
    const f = fixture();
    vi.mocked(f.deps.store.inspectCapture).mockResolvedValue({ state: "uncertain", reason: "incomplete_receipt" });
    expect(await f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).toEqual({ state: "uncertain", reason: "incomplete_receipt" });
    expect(f.deps.verifier.withVerifiedRepairReply).not.toHaveBeenCalled();
  });
  it("rejects changed text against an immutable receipt", async () => {
    const f = fixture();
    vi.mocked(f.deps.store.inspectCapture).mockResolvedValue({ state: "captured", ...f.capture });
    await expect(f.port.captureRepairReply(f.tx, f.ownerId, { ...f.command, text: "Changed" }, f.clock)).rejects.toThrow();
    expect(f.deps.appendAdmittedChild).not.toHaveBeenCalled();
  });
  it("passes the same tx through verifier, append and store", async () => {
    const f = fixture();
    await expect(f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).resolves.toEqual({ state: "captured", ...f.capture });
    expect(f.deps.appendAdmittedChild).toHaveBeenCalledWith(f.tx, f.ownerId, f.command, f.capture.receipt.source, f.clock);
    expect(vi.mocked(f.deps.store.insertCaptured).mock.calls[0]?.[0]).toBe(f.tx);
  });
  it("does not swallow an aborted-store error into uncertain or retry", async () => {
    const f = fixture(); const failure = new Error("SQL transaction aborted");
    vi.mocked(f.deps.store.insertCaptured).mockRejectedValue(failure);
    await expect(f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).rejects.toBe(failure);
    expect(f.deps.store.insertCaptured).toHaveBeenCalledTimes(1);
  });
  it("throws for rollback when a verifier downgrades a completed callback", async () => {
    const f = fixture();
    vi.mocked(f.deps.verifier.withVerifiedRepairReply).mockImplementation(async (_tx, _owner, _command, _clock, callback) => {
      await callback(f.capture.receipt.source); return { state: "waiting", reason: "later failure" };
    });
    await expect(f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).rejects.toThrow("rollback");
  });
  it("rejects a second callback invocation", async () => {
    const f = fixture();
    vi.mocked(f.deps.verifier.withVerifiedRepairReply).mockImplementation(async (_tx, _owner, _command, _clock, callback) => {
      await callback(f.capture.receipt.source); return callback(f.capture.receipt.source);
    });
    await expect(f.port.captureRepairReply(f.tx, f.ownerId, f.command, f.clock)).rejects.toThrow("single use");
    expect(f.deps.appendAdmittedChild).toHaveBeenCalledTimes(1);
  });
  it("rejects another owner's route before loading it", async () => {
    const f = fixture();
    await expect(f.port.inspectRoute(f.tx, f.ownerId, f.capture.routeId, { ...f.principal, userId: randomUUID() }, f.clock)).rejects.toThrow();
    expect(f.deps.readCurrentRoute).not.toHaveBeenCalled();
  });
  it("withholds a delivered body if consent changes during the membership read", async () => {
    const f = fixture(); const receivingRunId = randomUUID();
    vi.mocked(f.deps.readCurrentRoute).mockResolvedValue({ state: "locked", capture: f.capture,
      row: { ...f.row, state: "reserved", reservation: { receivingRunId, candidateCutoffSequence: "1", reservedAt: f.capture.receipt.capturedAt } } });
    vi.mocked(f.deps.readDelivery).mockResolvedValue({ deliveredAt: "2026-11-03T11:30:00Z", acknowledgedAt: null });
    vi.mocked(f.deps.checkLiveRoute).mockResolvedValueOnce({ state: "ready" }).mockResolvedValueOnce({ state: "held", reason: "consent_changed" });
    expect(await f.port.inspectRoute(f.tx, f.ownerId, f.capture.routeId, f.principal, f.clock)).toMatchObject({ state: "held", reason: "consent_changed" });
  });
});
