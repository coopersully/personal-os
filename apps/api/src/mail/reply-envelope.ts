import { createHash } from "node:crypto";
import { mailRecipientInputSchema } from "@personal-os/domain";
import {
  confirmMailDelivery,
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
  timing: { kind: "immediate" } | { kind: "scheduled"; holdUntil: number };
  expiresAt: number;
  consentHash?: string;
};

function address(value: string): string {
  return mailRecipientInputSchema.parse({ address: value, name: null }).address.toLowerCase();
}

/** Deterministic server preparation only. Re-run with fresh scoped reads and the person's exact
 * review hash to confirm. No provider, draft persistence, picker fallback or dispatch is invoked.
 * Recipient ordering mirrors the existing Expo reply helpers; authority checks live here.
 */
export function prepareReplyEnvelope(input: ReplyEnvelopeInput) {
  const held = (reason: string) => ({ state: "held" as const, reason });
  const { parent, draft, identity, own } = input;
  if (!input.timing || (input.timing.kind !== "immediate" && input.timing.kind !== "scheduled"))
    return held("missing_timing");
  const timing =
    input.timing.kind === "immediate"
      ? Object.freeze({ kind: "immediate" as const })
      : Object.freeze({ kind: "scheduled" as const, holdUntil: input.timing.holdUntil });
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
    const candidate = confirmMailDelivery({
      id: input.id,
      draft: { ...draft, to, cc, bcc },
      identity,
      now: input.now,
      holdUntil: timing.kind === "immediate" ? input.now : timing.holdUntil,
      expiresAt: input.expiresAt,
    });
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
    if (input.consentHash === reviewHash)
      return {
        state: "confirmed" as const,
        confirmation: candidate.confirmation,
        reviewHash,
        outsideRecipients,
      };
    return {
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
    };
  } catch {
    return held("invalid_recipient");
  }
}
