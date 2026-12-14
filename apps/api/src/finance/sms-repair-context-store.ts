/** PRIVATE PROPOSED interface only. Not a source module/export, store or runtime capability.
 * Imports below are the REAL API-relative canonical type names, to be resolved only if a future
 * exact source path is released. This private file is deliberately outside the compiler graph.
 * Storage calls confer no admission: capture is callable only through Texting's private same-tx
 * verified callback; successor/disclosure use actual Principal and unchanged live host guards.
 */
import type { Principal } from "../types.js";
import type { FinanceTransaction } from "./context.js";
import type {
  RepairCaptureReceipt, RepairCaptureInspection, RepairReplyCommand,
  RepairContextClock, RepairReservationPrecondition, RepairSuccessorInput,
} from "./sms-repair-context-contract.js";
import type { RepairContextHeldReason } from "@personal-os/domain";

// Strings remain data, not brands/admissions. Validate positive canonical native bigint decimal
// (1..9223372036854775807) before SQL/arithmetic; overflow aborts, never wraps. ISO instants finite.
type RouteRevision = string;
type Owner = Readonly<{ ownerId: string }>;
type RouteKey = Owner & Readonly<{ routeId: string }>;
export type ProposedCaptureIdentity = Owner & Readonly<{
  command: RepairReplyCommand;
  requestHash: string; // server-computed canonical owner+operation+work+binding+inbound+accepted text
}>;
export type ProposedCaptureRow = Readonly<{
  receipt: RepairCaptureReceipt; // all immutable bindings/native IDs/time/expiry from real contract
  routeId: string; // stable server-generated, not supplied by public command
}>;
export type ProposedReservation = Readonly<{
  receivingRunId: string;
  candidateCutoffSequence: string;
  reservedAt: string;
}>;
type RouteBase = RouteKey & Readonly<{
  childOperationId: string;
  canonicalMessageId: string;
  routeRevision: RouteRevision;
  createdAt: string;
  updatedAt: string;
}>;
export type ProposedRouteRow = RouteBase & (
  | Readonly<{ state: "awaiting_host"; reservation: null; reason: null }>
  | Readonly<{
      state: "reserved";
      reservation: ProposedReservation;
      reason: null;
    }>
  | Readonly<{
      state: "held" | "expired" | "uncertain";
      reservation: ProposedReservation | null; // original committed reservation NEVER cleared
      reason: RepairContextHeldReason;
    }>
);
// deliveredAt/acknowledgedAt stay canonical in existing batch membership. Route state is a
// CAS-fenced reservation/hold fence, not duplicate evidence that the host received/read/consumed.
// Live RepairRouteInspection body_released/acknowledged derives from canonical batch membership;
// do not introduce separately writable route delivery/ack truth.
export type ProposedIdentityConflict = Readonly<{
  state: "conflict";
  reason: "operation_binding_mismatch" | "request_content_mismatch" |
    "immutable_capture_mismatch" | "identity_alias_collision";
}>;
export type ProposedUnknown = Readonly<{
  state: "uncertain";
  reason: "inspection_failed" | "incomplete_native_proof";
}>;
export type ProposedCaptureInspection = RepairCaptureInspection | ProposedIdentityConflict;
export type ProposedRouteLoad =
  | Readonly<{
      state: "locked";
      row: ProposedRouteRow;
      capture: ProposedCaptureRow; // owner-joined immutable capture, never supplied by the caller
    }>
  | Readonly<{ state: "absent" }>
  | Readonly<{ state: "unavailable"; reason: "capture_unavailable" }>
  | Readonly<{ state: "conflict"; reason: "route_capture_identity_mismatch" }>
  | Readonly<{ state: "stale_revision"; actualRevision: RouteRevision }>
  | ProposedUnknown;
export type ProposedInsertCaptureResult =
  | Readonly<{ state: "inserted" | "replayed"; capture: ProposedCaptureRow; route: ProposedRouteRow }>
  | ProposedIdentityConflict
  | ProposedUnknown;
export type ProposedMutationConflict = Readonly<{
  state: "conflict";
  reason: "missing_route" | "stale_revision" | "already_reserved_other_run" |
    "terminal_route" | "native_binding_mismatch" | "source_precondition_changed" |
    "reservation_identity_mismatch";
  actualRevision: RouteRevision | null;
}>;
export type ProposedReserveResult =
  | Readonly<{ state: "reserved"; row: ProposedRouteRow & { state: "reserved" } }>
  | Readonly<{ state: "same_reserved_run"; row: ProposedRouteRow & {
      state: "reserved";
    } }>
  | Readonly<{ state: "expired"; expiresAt: string }> // NO state write; caller may explicit hold
  | ProposedMutationConflict
  | ProposedUnknown;
export type ProposedHoldResult =
  | Readonly<{ state: "held" | "expired" | "uncertain" | "replayed"; row: ProposedRouteRow & {
      state: "held" | "expired" | "uncertain";
    } }>
  | ProposedMutationConflict
  | ProposedUnknown;

export interface ProposedRepairContextStore {
  /** Query all owner operation/binding aliases, validate exact hash AND native identity.
   * absent means a successful authoritative read proved no receipt under either alias;
   * mismatched alias/content => conflict. Captured returns historical receipt+routeId ONLY,
   * even if current route is expired/held. Failed/incomplete inspection NEVER means absent.
   */
  inspectCapture(tx: FinanceTransaction, input: ProposedCaptureIdentity): Promise<ProposedCaptureInspection>;
  /** Lock owner route in established owner-first order. Check exact expected revision AFTER
   * lock acquisition, then load its immutable capture through the SAME owner + child-operation
   * native relation in this exact tx. locked requires input.ownerId === row.ownerId ===
   * capture.receipt.ownerId, input.routeId === row.routeId === capture.routeId, and exact
   * row.childOperationId/canonicalMessageId === receipt.childOperationId/canonicalMessageId.
   * Return no capture/body on failure. Successfully missing owner route => absent (foreign-owner
   * route indistinguishable). Existing route with successfully proven missing capture =>
   * unavailable/capture_unavailable, NEVER capture absence permitting new writes. Known mismatched
   * joined identities => conflict/route_capture_identity_mismatch. Failed read or incomplete native
   * proof => uncertain; SQL-aborted tx errors escape for rollback. No guessed/reconstructed capture.
   * Only locked supplies both usable snapshots; all other results forbid reservation/new effects.
   * This joined immutable evidence is NOT current authority; existing fresh service guards remain.
   */
  loadRouteForUpdate(tx: FinanceTransaction, input: RouteKey & Readonly<{
    expectedRouteRevision: RouteRevision;
  }>): Promise<ProposedRouteLoad>;
  /** In Texting's verified same-tx callback ONLY: all native context/revision/message writes,
   * child consume CAS, immutable receipt + awaiting_host route commit together. Initial revision1.
   * Replayed only for full immutable field equality including stable route/context/message IDs.
   * Same payload but freshly allocated DIFFERENT IDs => conflict and rollback, never orphan rows.
   */
  insertCaptured(tx: FinanceTransaction, input: ProposedCaptureIdentity & Readonly<{
    capture: ProposedCaptureRow;
  }>, clock: RepairContextClock): Promise<ProposedInsertCaptureResult>;
  /** Caller supplies real current principal + predicate's same-tx precondition, NOT authority.
   * Recheck actual owner/principal/native tuple/message+cutoffs/source proof and fresh expiry.
   * awaiting_host + exact revision -> reserved, version+1. New batch+membership+CAS one transaction.
   * A matching recorded run with exact unchanged reservation/current expected revision returns
   * same_reserved_run read-only ONLY after fresh service guard/source/consent checks; no rewrite.
   * Old expected revision => stale even when candidate matches; reload and revalidate, no blindretry.
   */
  reserve(tx: FinanceTransaction, input: RepairSuccessorInput & Readonly<{
    principal: Principal;
    precondition: RepairReservationPrecondition;
  }>, clock: RepairContextClock): Promise<ProposedReserveResult>;
  /** Persist only a proven reason/disposition on an ALREADY reserved route. Preserve reservation
   * and native membership/delivery/ack/history. Exact revision CAS; increment once on transition.
   * Same held reason+same reservation+CURRENT expected revision => replay no timestamp/version churn.
   * Reason mapping: expired -> expired; proof_unavailable -> uncertain; all other supported
   * reasons -> held. Never call this method to claim an unproved reason.
   * Cannot hold a different run, clear reservation, transfer, infer uncertainty as known failure,
   * or change expired/held reason without a separately accepted transition contract.
   */
  holdReserved(tx: FinanceTransaction, input: RouteKey & Readonly<{
    expectedRouteRevision: RouteRevision;
    receivingRunId: string;
    reason: RepairContextHeldReason;
  }>, clock: RepairContextClock): Promise<ProposedHoldResult>;
}

/** Cross-method transaction rule: no method starts/commits/nests a transaction or does network.
 * A SQL/driver error in an aborted tx MUST escape to the transaction owner (rollback), not be
 * swallowed into uncertain followed by writes. uncertain is only a data/read outcome where tx is
 * usable; outer boundary may report it AFTER rollback. After ANY provisional capture/batch/child
 * write, conflict/stale/unknown/expired must cause whole callback/outer tx rollback. No partial
 * success commit. A pure pre-write failure may be returned without side effects. Result types
 * describe obligation, they do not implement/enforce it. No automatic retries on unknown result.
 * Store is NOT live authority/policy/source resolver: services revalidate actual live host/epoch/
 * consent/deadline/source after waits and BEFORE reserve/page/ack/new causal references. Source
 * resolved/changed/unavailable remains distinct; one designated successor is not repair resolved.
 * No consumed variant/statement exists, no answer_ready/answer_received/continuation/wake event.
 */

/** MINIMAL ADDITIONAL PROPOSED DEPENDENCY, not an existing export/automatic source grant.
 * The requested five operations alone cannot durably hold an awaiting_host route on STOP,
 * expiry or supersession. Do not misuse holdReserved or fabricate a receiving run.
 */
export interface ProposedUnreservedRouteDispositionStore {
  holdUnreserved(tx: FinanceTransaction, input: RouteKey & Readonly<{
    expectedRouteRevision: RouteRevision;
    reason: RepairContextHeldReason;
  }>, clock: RepairContextClock): Promise<ProposedHoldResult>;
}
// Same mapping/CAS/replay as holdReserved, but reservation MUST be null. A now-reserved route
// conflicts and is not overwritten. Terminal held/expired/uncertain rows are inspect-only except
// exact same-disposition replay with current revision. No reopen/rebind/transfer operation exists.

/** Additional PROPOSED cleanup-read dependency, not an existing export/producer/cleanup grant.
 * References persist through expiry/revoke/failed reservation. Never filter to active routes.
 * Existing native unfinished-child and owner-live-claim guards remain unchanged.
 */
export type ProposedNativeRetentionSubject =
  | Readonly<{ kind: "reply_binding"; replyBindingId: string }>
  | Readonly<{ kind: "inbound_claim"; inboundClaimId: string }>
  | Readonly<{ kind: "text_message"; messageId: string }>
  | Readonly<{ kind: "texting_connection"; connectionId: string }>
  | Readonly<{ kind: "notification_membership"; attemptId: string; intentId: string }>
  | Readonly<{ kind: "notification_attempt"; attemptId: string }>
  | Readonly<{ kind: "notification_intent"; intentId: string }>
  | Readonly<{ kind: "context_revision"; contextId: string; revision: string }>
  | Readonly<{ kind: "canonical_message"; messageId: string }>
  | Readonly<{ kind: "original_batch"; runId: string }>;
export type ProposedCaptureRetention =
  | Readonly<{ state: "referenced" }>
  | Readonly<{ state: "unreferenced" }>
  | Readonly<{ state: "uncertain"; reason: "retention_inspection_failed" }>;
export interface ProposedRepairCaptureRetentionPort {
  /** Owner-bound native alias lookup in the cleanup caller tx under existing lifecycle locks.
   * referenced -> exclude from terminal/native cleanup; unreferenced -> existing rules apply,
   * NOT automatic deletion permission. Unknown/failed query -> no purge, not unreferenced.
   * A matching binding/claim/member must be owner-joined, not an unscoped UUID lookup.
   * FK/native DELETE guard is final race fence, not this query alone.
   */
  inspectCaptureRetention(tx: FinanceTransaction, input: Owner & Readonly<{
    subject: ProposedNativeRetentionSubject;
  }>): Promise<ProposedCaptureRetention>;
}
// Proposed root-owner cascade is the ONLY erasure exception: DELETE users inside the existing
// authenticated account lifecycle tx, cascading all owner rows. Native owner-live guards then
// see OWNER ABSENT. Do not delete claims/nativechildren first while owner exists, add an auth
// bypass flag, or mistake deferred FKs alone for an erasure plan. Exact DB owner ACK/testing held.
