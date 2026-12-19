import { createHash } from "node:crypto";
import { mailRecipientInputSchema } from "@personal-os/domain";
import { z } from "zod";
import {
  confirmMailSendLater,
  confirmMailSendNow,
  type MailDeliveryConfirmation,
  type MailDeliveryDraft,
  type MailSendingEvidence,
} from "./delivery-confirmation.js";

/** Trusted Mail reads must bind these fields to one owner/account/message revision.
 * Bcc is deliberately absent; sender-supplied hidden recipients never enter preparation.
 */
export type ReplyParent = {
  ownerId: string;
  accountId: string;
  messageId: string;
  threadId: string;
  revision: string;
  from: string;
  to: readonly string[];
  cc: readonly string[];
  replyTo:
    | { state: "verified" | "absent"; addresses: readonly string[] }
    | { state: "unknown" | "revoked" };
};

const replyTimingSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("immediate"),
    undoWindowMs: z.number().int().min(0).max(10_000).optional(),
  }),
  z.strictObject({
    kind: z.literal("scheduled"),
    date: z.string(),
    time: z.string(),
    timeZone: z.string(),
    lateToleranceMs: z.number().int().positive().max(300_000),
  }),
]);
export type ReplyTiming = z.infer<typeof replyTimingSchema>;

export type ReplyEnvelopeInput = {
  id: string;
  mode: "reply" | "reply_all";
  parent: ReplyParent;
  expectedParentRevision: string;
  identity: MailSendingEvidence;
  own: {
    ownerId: string;
    revision: string;
    addresses: readonly string[];
    state: "verified" | "unknown" | "revoked";
  };
  draft: MailDeliveryDraft;
  edited?: { to: readonly string[]; cc: readonly string[]; bcc: readonly string[] };
  now: number;
  timing: ReplyTiming;
  expiresAt: number;
};

function reviewedDelivery(
  input: ReplyEnvelopeInput,
  draft: MailDeliveryDraft,
  timing: ReplyTiming,
) {
  const common = { id: input.id, draft, identity: input.identity, now: input.now };
  if (timing.kind === "immediate")
    return confirmMailSendNow({
      ...common,
      expiresAt: input.expiresAt,
      ...(timing.undoWindowMs !== undefined ? { undoWindowMs: timing.undoWindowMs } : {}),
    });
  const candidate = confirmMailSendLater({
    ...common,
    date: timing.date,
    time: timing.time,
    timeZone: timing.timeZone,
    lateToleranceMs: timing.lateToleranceMs,
  });
  if (candidate.state === "confirmed" && candidate.confirmation.expiresAt !== input.expiresAt)
    return { state: "held", reason: "invalid_expiry" } as const;
  return candidate;
}

function address(value: string): string {
  return mailRecipientInputSchema.parse({ address: value, name: null }).address.toLowerCase();
}

/** Deterministic server preparation only. Re-run with fresh scoped reads and the person's exact
 * review to issue an owner/session-bound claim. A hash alone never confirms. No provider, draft
 * persistence, picker fallback or dispatch is invoked.
 * Recipient ordering mirrors the existing Expo reply helpers; authority checks live here.
 */
export function prepareReplyEnvelope(input: ReplyEnvelopeInput) {
  const held = (reason: string) => ({ state: "held" as const, reason });
  const { parent, draft, identity, own } = input;
  if (!input.timing) return held("missing_timing");
  const parsedTiming = replyTimingSchema.safeParse(input.timing);
  if (!parsedTiming.success) return held("invalid_timing");
  const timing = Object.freeze(parsedTiming.data);
  if (identity.state !== "verified") return held(identity.state);
  if (own.state !== "verified") return held(own.state);
  if (parent.replyTo.state === "unknown" || parent.replyTo.state === "revoked")
    return held(parent.replyTo.state);
  if (parent.revision !== input.expectedParentRevision) return held("stale_parent");
  if (
    parent.ownerId !== draft.ownerId ||
    own.ownerId !== draft.ownerId ||
    parent.accountId !== draft.accountId ||
    identity.ownerId !== draft.ownerId ||
    identity.accountId !== draft.accountId ||
    identity.aliasId !== draft.aliasId ||
    identity.aliasRevision !== draft.aliasRevision ||
    draft.parent?.messageId !== parent.messageId ||
    draft.parent?.threadId !== parent.threadId
  )
    return held("identity_mismatch");
  try {
    const mine = new Set(own.addresses.map(address));
    if (!mine.has(address(identity.address))) return held("identity_mismatch");
    const outgoing = mine.has(address(parent.from));
    const target = parent.replyTo.state === "verified" ? parent.replyTo.addresses : [parent.from];
    if (!outgoing && target.length === 0) return held("unknown_reply_to");
    const baseline = [parent.from, ...parent.to, ...parent.cc].map(address);
    let defaults: { to: readonly string[]; cc: readonly string[]; bcc: readonly string[] };
    if (input.mode === "reply") {
      const recipient = (outgoing ? [...parent.to, ...parent.cc] : target).find(
        (value) => !mine.has(address(value)),
      );
      defaults = { to: recipient ? [recipient] : [], cc: [], bcc: [] };
    } else
      defaults = { to: outgoing ? parent.to : [...target, ...parent.to], cc: parent.cc, bcc: [] };
    const seen = new Set(mine);
    const unique = (values: readonly string[]) =>
      values.map(address).filter((value) => {
        if (seen.has(value)) return false;
        seen.add(value);
        return true;
      });
    const selected = input.edited ?? defaults;
    const to = unique(selected.to),
      cc = unique(selected.cc),
      bcc = unique(selected.bcc);
    if (!to.length && cc.length) to.push(...cc.splice(0, 1));
    if (!to.length) return held("missing_recipient");
    const outsideRecipients = Object.freeze(
      [...to, ...cc, ...bcc].filter((value) => !baseline.includes(value)),
    );
    const candidate = reviewedDelivery(input, { ...draft, to, cc, bcc }, timing);
    if (candidate.state !== "confirmed") return candidate;
    const reviewHash = createHash("sha256")
      .update(
        JSON.stringify([
          candidate.confirmation.snapshot,
          input.id,
          timing,
          input.expiresAt,
          parent.revision,
          own.revision,
          input.mode,
          outsideRecipients,
        ]),
      )
      .digest("hex");
    return Object.freeze({
      state: "review" as const,
      reviewHash,
      outsideRecipients,
      preview: Object.freeze({
        snapshot: candidate.confirmation.snapshot,
        terms: Object.freeze({
          id: input.id,
          timing,
          expiresAt: input.expiresAt,
        }),
      }),
    });
  } catch {
    return held("invalid_recipient");
  }
}

export type ReplyApprovalRecord = {
  claimId: string;
  ownerId: string;
  sessionId: string;
  reviewHash: string;
  consumed: boolean;
  confirmation?: MailDeliveryConfirmation;
};

export type ReplyApprovalResult =
  | { state: "confirmed"; confirmation: MailDeliveryConfirmation }
  | { state: "unavailable" }
  | { state: "held"; reason: string };

/** Only an authenticated HTTP human-session adapter may supply this principal. It must issue
 * an opaque claim bound to the reviewed digest/owner/session and atomically load fresh evidence.
 * Neither a digest nor a client-supplied principal is authorization. No agent adapter is eligible.
 */
export type ReplyApprovalPort = {
  consume<T>(
    ownerId: string,
    claimId: string,
    operation: (
      record: ReplyApprovalRecord | null,
      current: ReplyEnvelopeInput | null,
    ) => { record: ReplyApprovalRecord | null; result: T },
  ): Promise<T>;
};

export function confirmReplyEnvelope(
  port: ReplyApprovalPort,
  input: {
    principal: { kind: "human_session" | "agent"; ownerId: string; sessionId: string };
    claimId: string;
  },
): Promise<ReplyApprovalResult> {
  if (input.principal.kind !== "human_session") return Promise.resolve({ state: "unavailable" });
  return port.consume<ReplyApprovalResult>(
    input.principal.ownerId,
    input.claimId,
    (record, current) => {
      if (
        !record ||
        record.consumed ||
        record.ownerId !== input.principal.ownerId ||
        record.sessionId !== input.principal.sessionId ||
        record.claimId !== input.claimId
      )
        return { record, result: { state: "unavailable" } };
      const consumed = { ...record, consumed: true };
      if (!current || current.draft.ownerId !== record.ownerId)
        return { record: consumed, result: { state: "held", reason: "stale_review" } };
      const review = prepareReplyEnvelope(current);
      if (review.state !== "review" || review.reviewHash !== record.reviewHash)
        return { record: consumed, result: { state: "held", reason: "stale_review" } };
      const snapshot = review.preview.snapshot;
      const result = reviewedDelivery(
        current,
        { ...current.draft, to: snapshot.to, cc: snapshot.cc, bcc: snapshot.bcc },
        review.preview.terms.timing,
      );
      return {
        record:
          result.state === "confirmed"
            ? { ...consumed, confirmation: result.confirmation }
            : consumed,
        result,
      };
    },
  );
}
