import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { workspaceMaintenanceRuns } from "@personal-os/database";
import type { FinanceConversationBatch } from "@personal-os/domain";
import type { Principal } from "../types.js";
import type { FinanceTransaction } from "./context.js";
import type { ProposedCaptureRow } from "./sms-repair-context-store.js";
import { repairCaptureRequestHash } from "./sms-repair-context-port.js";
import { createFinanceRepairContextSuccessorService, type FinanceRepairSuccessorDependencies } from "./repair-context-successor-service.js";

function fixture() {
  const ownerId = randomUUID(), originalRunId = randomUUID(), candidateRunId = randomUUID();
  const tx = {} as FinanceTransaction;
  const principal: Principal = { userId: ownerId, actorType: "agent", actorId: randomUUID(), scopes: new Set(["finances:read"]) };
  const originalBatch = { runId: originalRunId, automationScheduleId: randomUUID(), authorizationConnectionId: randomUUID(), cutoffSequence: "0", capturedAt: "2026-11-03T10:00:00Z" };
  const batch: FinanceConversationBatch = { ...originalBatch, runId: candidateRunId, cutoffSequence: "1", capturedAt: "2026-11-03T11:30:00Z" };
  const work = { id: randomUUID(), domain: "finances", kind: "repair", revision: originalRunId, actionRevision: `sha256:${"a".repeat(64)}` } as const;
  const command = { operationId: randomUUID(), replyBindingId: randomUUID(), inboundMessageId: randomUUID(), work, text: "Exact context" };
  const capture: ProposedCaptureRow = { routeId: randomUUID(), receipt: { ownerId, childOperationId: command.operationId,
    replyBindingId: command.replyBindingId, inboundClaimId: randomUUID(), inboundMessageId: command.inboundMessageId,
    textingConnectionId: randomUUID(), consentEpoch: 1, requestHash: repairCaptureRequestHash(ownerId, command),
    source: { ownerId, sourceWork: work, originalRunId, scope: { type: "all_outstanding" }, originalBatch,
      notificationMembership: { userId: ownerId, attemptId: randomUUID(), intentId: randomUUID() }, outboundMessageId: randomUUID() },
    contextId: randomUUID(), contextRevision: "1", canonicalMessageId: randomUUID(), canonicalMessageSequence: "1",
    capturedAt: "2026-11-03T11:00:00Z", expiresAt: "2026-11-03T13:00:00Z" } };
  const row = { ownerId, routeId: capture.routeId, childOperationId: command.operationId,
    canonicalMessageId: capture.receipt.canonicalMessageId, routeRevision: "1", state: "awaiting_host" as const,
    reservation: null, reason: null, createdAt: capture.receipt.capturedAt, updatedAt: capture.receipt.capturedAt };
  // Minimal unit rows; real native loading/authority/SQL is a separate adapter acceptance.
  const original = { id: originalRunId, userId: ownerId, domain: "finances", status: "blocked", scope: capture.receipt.source.scope,
    automationScheduleId: originalBatch.automationScheduleId, authorizationConnectionId: originalBatch.authorizationConnectionId,
    createdAt: new Date("2026-11-03T10:00:00Z") } as typeof workspaceMaintenanceRuns.$inferSelect;
  const candidate: typeof workspaceMaintenanceRuns.$inferSelect = { ...original, id: candidateRunId, status: "running", createdAt: new Date("2026-11-03T11:00:00Z") };
  const deps: FinanceRepairSuccessorDependencies = { store: { loadRouteForUpdate: vi.fn(async () => ({ state: "locked" as const, row, capture })) },
    prepareGuardPlan: vi.fn(async () => {}), readRun: vi.fn(async (_tx, _owner, id) => id === originalRunId ? original : candidate),
    readBatch: vi.fn(async (_tx, _owner, id) => ({ ownerId, batch: id === originalRunId ? originalBatch : batch })),
    loadAttentionWork: vi.fn(async () => work),
    readCanonicalContext: vi.fn(async () => ({ ownerId, contextId: capture.receipt.contextId, currentRevision: "1", operationId: command.operationId,
      text: command.text, message: { ownerId, id: capture.receipt.canonicalMessageId, runId: originalRunId,
        sourceOperationId: command.operationId, sequence: "1", text: command.text } })),
    checkLiveRoute: vi.fn(async () => ({ state: "ready" as const })), checkCandidate: vi.fn(async () => ({ state: "ready" as const })),
    assertAtomicDesignation: vi.fn(async () => {}), hasUnrelatedNewerRun: vi.fn(async () => false) };
  const input = { ownerId, principal, routeId: capture.routeId, expectedRouteRevision: "1", candidateRunId };
  const clock = () => new Date("2026-11-03T12:00:00Z");
  return { tx, ownerId, capture, row, original, candidate, originalBatch, batch, deps, input, clock,
    service: createFinanceRepairContextSuccessorService(deps) };
}

describe("Finance repair successor DI predicate", () => {
  it("inspects the unchanged frozen source directly", async () => {
    const f = fixture();
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toEqual({ state: "same_frozen_action" });
    expect(f.deps.assertAtomicDesignation).not.toHaveBeenCalled();
  });
  it("inspects a resolved original run directly", async () => {
    const f = fixture();
    vi.mocked(f.deps.readRun).mockResolvedValue({ ...f.original, status: "completed" });
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toMatchObject({ state: "resolved" });
  });
  it("inspects changed source scope directly", async () => {
    const f = fixture();
    vi.mocked(f.deps.readRun).mockResolvedValue({ ...f.original, scope: { type: "window", start: "2026-11-01", end: "2026-11-03" } });
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toMatchObject({ state: "changed" });
  });
  it("inspects a changed native action directly", async () => {
    const f = fixture();
    vi.mocked(f.deps.loadAttentionWork).mockResolvedValue({ ...f.capture.receipt.source.sourceWork, actionRevision: `sha256:${"b".repeat(64)}` });
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toMatchObject({ state: "changed" });
  });
  it("keeps missing native source unavailable on direct inspection", async () => {
    const f = fixture();
    vi.mocked(f.deps.readRun).mockResolvedValue(null);
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toMatchObject({ state: "unavailable" });
  });
  it("keeps missing frozen host proof unavailable on direct inspection", async () => {
    const f = fixture();
    vi.mocked(f.deps.readBatch).mockResolvedValue(null);
    expect(await f.service.inspectCapturedSource(f.tx, f.input, f.clock)).toMatchObject({ state: "unavailable" });
  });
  it("returns a precondition only after private designation guard and fresh native checks", async () => {
    const f = fixture();
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "eligible", precondition: {
      originalRunId: f.original.id, receivingRunId: f.candidate.id, routeRevision: "1", candidateCutoffSequence: "1" } });
    expect(f.deps.prepareGuardPlan).toHaveBeenCalledWith(f.tx, f.input);
    expect(f.deps.assertAtomicDesignation).toHaveBeenCalledWith(f.tx, f.input);
    expect(f.deps.checkLiveRoute).toHaveBeenCalledTimes(2);
    expect(f.deps.readCanonicalContext).toHaveBeenCalledTimes(2);
  });
  it("rejects a foreign principal before store access", async () => {
    const f = fixture();
    await expect(f.service.inspectSuccessor(f.tx, { ...f.input, principal: { ...f.input.principal, userId: randomUUID() } }, f.clock)).rejects.toThrow();
    expect(f.deps.store.loadRouteForUpdate).not.toHaveBeenCalled();
  });
  it.each([
    { state: "unavailable", reason: "capture_unavailable" },
    { state: "conflict", reason: "route_capture_identity_mismatch" },
    { state: "stale_revision", actualRevision: "2" },
    { state: "uncertain", reason: "incomplete_native_proof" },
  ] as const)("does not grant designation on $state route evidence", async (result) => {
    const f = fixture(); vi.mocked(f.deps.store.loadRouteForUpdate).mockResolvedValue(result);
    if (result.state === "conflict" || result.state === "stale_revision")
      await expect(f.service.inspectSuccessor(f.tx, f.input, f.clock)).rejects.toThrow();
    else expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "uncertain", reason: "proof_unavailable" });
    expect(f.deps.assertAtomicDesignation).not.toHaveBeenCalled();
  });
  it("holds an unrelated newer run instead of globally relaxing currentness", async () => {
    const f = fixture(); vi.mocked(f.deps.hasUnrelatedNewerRun).mockResolvedValue(true);
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "held", reason: "source_changed" });
  });
  it("withholds the exact candidate exception outside its designation transaction", async () => {
    const f = fixture(); vi.mocked(f.deps.assertAtomicDesignation).mockRejectedValue(new Error("wrong transaction"));
    await expect(f.service.inspectSuccessor(f.tx, f.input, f.clock)).rejects.toThrow("wrong transaction");
    expect(f.deps.hasUnrelatedNewerRun).not.toHaveBeenCalled();
  });
  it("does not reconstruct missing original batch host proof", async () => {
    const f = fixture(); vi.mocked(f.deps.readBatch).mockResolvedValue({ ownerId: f.ownerId, batch: { ...f.originalBatch, automationScheduleId: null, authorizationConnectionId: null } });
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "uncertain", reason: "proof_unavailable" });
  });
  it("waits for a matching fixed cutoff without extending the original batch", async () => {
    const f = fixture(); vi.mocked(f.deps.readBatch).mockImplementation(async (_tx, _owner, id) => ({ ownerId: f.ownerId,
      batch: id === f.original.id ? f.originalBatch : { ...f.batch, cutoffSequence: "0" } }));
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "waiting" });
    expect(f.originalBatch.cutoffSequence).toBe("0");
  });
  it("does not transfer a committed reservation to another candidate", async () => {
    const f = fixture(); vi.mocked(f.deps.store.loadRouteForUpdate).mockResolvedValue({ state: "locked", capture: f.capture,
      row: { ...f.row, state: "reserved", reservation: { receivingRunId: randomUUID(), candidateCutoffSequence: "1", reservedAt: f.capture.receipt.capturedAt } } });
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "waiting" });
    expect(f.deps.assertAtomicDesignation).not.toHaveBeenCalled();
  });
  it("revalidates live consent on the same recorded reservation", async () => {
    const f = fixture(); vi.mocked(f.deps.store.loadRouteForUpdate).mockResolvedValue({ state: "locked", capture: f.capture,
      row: { ...f.row, state: "reserved", reservation: { receivingRunId: f.candidate.id, candidateCutoffSequence: "1", reservedAt: f.capture.receipt.capturedAt } } });
    vi.mocked(f.deps.checkLiveRoute).mockResolvedValue({ state: "held", reason: "consent_changed" });
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "held", reason: "consent_changed" });
  });
  it("returns same_reserved_run with the current recorded revision and fresh guards", async () => {
    const f = fixture(); const input = { ...f.input, expectedRouteRevision: "2" };
    vi.mocked(f.deps.store.loadRouteForUpdate).mockResolvedValue({ state: "locked", capture: f.capture,
      row: { ...f.row, routeRevision: "2", state: "reserved", reservation: { receivingRunId: f.candidate.id, candidateCutoffSequence: "1", reservedAt: f.capture.receipt.capturedAt } } });
    expect(await f.service.inspectSuccessor(f.tx, input, f.clock)).toMatchObject({ state: "same_reserved_run", precondition: { routeRevision: "2", receivingRunId: f.candidate.id } });
    expect(f.deps.checkLiveRoute).toHaveBeenCalledTimes(2);
  });
  it.each(["failed_recoverable", "failed_terminal", "blocked"] as const)("retains a %s receiving run without transferring", async (status) => {
    const f = fixture(); const input = { ...f.input, expectedRouteRevision: "2" };
    vi.mocked(f.deps.store.loadRouteForUpdate).mockResolvedValue({ state: "locked", capture: f.capture,
      row: { ...f.row, routeRevision: "2", state: "reserved", reservation: { receivingRunId: f.candidate.id, candidateCutoffSequence: "1", reservedAt: f.capture.receipt.capturedAt } } });
    vi.mocked(f.deps.readRun).mockImplementation(async (_tx, _owner, id) => id === f.original.id ? f.original : { ...f.candidate, status });
    expect(await f.service.inspectSuccessor(f.tx, input, f.clock)).toMatchObject({ state: "held", reason: "reserved_run_failed" });
    expect(f.deps.assertAtomicDesignation).not.toHaveBeenCalled();
  });
  it("rejects changed canonical context on the final read", async () => {
    const f = fixture(); const initial = await f.deps.readCanonicalContext(f.tx, f.ownerId, f.capture.receipt);
    vi.mocked(f.deps.readCanonicalContext).mockResolvedValueOnce(initial).mockResolvedValueOnce({ ...initial!, currentRevision: "2" });
    expect(await f.service.inspectSuccessor(f.tx, f.input, f.clock)).toMatchObject({ state: "held", reason: "context_revision_changed" });
  });
  it("expires at the final checked instant rather than emitting a stale eligible precondition", async () => {
    const f = fixture(); const clock = vi.fn().mockReturnValueOnce(new Date("2026-11-03T12:00:00Z")).mockReturnValue(new Date("2026-11-03T13:00:00Z"));
    expect(await f.service.inspectSuccessor(f.tx, f.input, clock)).toMatchObject({ state: "expired", reason: "expired" });
  });
});
