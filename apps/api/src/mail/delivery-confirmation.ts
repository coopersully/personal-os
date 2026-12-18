import { createHash } from "node:crypto";

/** Internal adapter contract; this module does not grant sending authority or persist work. */
export type MailSendingEvidence =
  | {
      state: "verified";
      ownerId: string;
      accountId: string;
      aliasId: string;
      aliasRevision: string;
      address: string;
      authorityRevision: string;
      sendingSupported: boolean;
    }
  | { state: "revoked" | "unknown" };

export type MailDeliveryDraft = {
  ownerId: string;
  accountId: string;
  draftId: string;
  revision: string;
  aliasId: string;
  aliasRevision: string;
  /** Fixed at composition; receiving newer mail never replaces this parent. */
  parent: { messageId: string; threadId: string } | null;
  /** Already expanded; the adapter must keep Bcc out of visible message headers. */
  to: readonly string[];
  cc: readonly string[];
  bcc: readonly string[];
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  files: readonly {
    id: string;
    ownerId: string;
    filename: string;
    contentType: string;
    uploadComplete: boolean;
    objectRevision: string;
    size: number;
    contentHash: string;
  }[];
};

type VerifiedIdentity = Extract<MailSendingEvidence, { state: "verified" }>;
export type MailDeliveryHold = "stale" | "revoked" | "unknown" | "unsupported" | "expired";
type Snapshot = ReturnType<typeof snapshot>;
export type MailDeliveryConfirmation = Readonly<{
  id: string;
  snapshot: Snapshot;
  contentHash: string;
  confirmedAt: number;
  holdUntil: number;
  expiresAt: number;
}>;

export type MailConfirmationResult =
  | { state: "confirmed"; confirmation: MailDeliveryConfirmation }
  | { state: "held"; reason: MailDeliveryHold };

function hash(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function snapshot(draft: MailDeliveryDraft, identity: VerifiedIdentity) {
  return Object.freeze({
    ownerId: draft.ownerId,
    accountId: draft.accountId,
    draftId: draft.draftId,
    revision: draft.revision,
    identity: Object.freeze({
      state: identity.state,
      ownerId: identity.ownerId,
      accountId: identity.accountId,
      aliasId: identity.aliasId,
      aliasRevision: identity.aliasRevision,
      address: identity.address,
      authorityRevision: identity.authorityRevision,
      sendingSupported: identity.sendingSupported,
    }),
    parent: draft.parent
      ? Object.freeze({ messageId: draft.parent.messageId, threadId: draft.parent.threadId })
      : null,
    to: Object.freeze([...draft.to]),
    cc: Object.freeze([...draft.cc]),
    bcc: Object.freeze([...draft.bcc]),
    subject: draft.subject,
    bodyText: draft.bodyText,
    bodyHtml: draft.bodyHtml,
    files: Object.freeze(
      draft.files.map((file) =>
        Object.freeze({
          id: file.id,
          ownerId: file.ownerId,
          filename: file.filename,
          contentType: file.contentType,
          objectRevision: file.objectRevision,
          size: file.size,
          contentHash: file.contentHash,
        }),
      ),
    ),
  });
}

/** Ordered tuples survive JSONB key reordering and exclude unrelated provider credentials. */
function snapshotDigest(value: Snapshot): string {
  const identity = value.identity;
  return hash(
    JSON.stringify([
      value.ownerId,
      value.accountId,
      value.draftId,
      value.revision,
      [
        identity.state,
        identity.ownerId,
        identity.accountId,
        identity.aliasId,
        identity.aliasRevision,
        identity.address,
        identity.authorityRevision,
        identity.sendingSupported,
      ],
      value.parent ? [value.parent.messageId, value.parent.threadId] : null,
      value.to,
      value.cc,
      value.bcc,
      value.subject,
      value.bodyText,
      value.bodyHtml,
      value.files.map((file) => [
        file.id,
        file.ownerId,
        file.filename,
        file.contentType,
        file.objectRevision,
        file.size,
        file.contentHash,
      ]),
    ]),
  );
}

function confirmationDigest(value: Omit<MailDeliveryConfirmation, "contentHash">): string {
  return hash(
    JSON.stringify([
      value.id,
      value.confirmedAt,
      value.holdUntil,
      value.expiresAt,
      snapshotDigest(value.snapshot),
    ]),
  );
}

function confirmationIntact(value: MailDeliveryConfirmation): boolean {
  return (
    [value.confirmedAt, value.holdUntil, value.expiresAt].every(Number.isFinite) &&
    value.confirmedAt <= value.holdUntil &&
    value.holdUntil < value.expiresAt &&
    confirmationDigest(value) === value.contentHash
  );
}

function evidenceProblem(
  draft: MailDeliveryDraft,
  identity: MailSendingEvidence,
): MailDeliveryHold | null {
  if (identity.state !== "verified") return identity.state;
  if (!identity.sendingSupported) return "unsupported";
  if (
    identity.ownerId !== draft.ownerId ||
    identity.accountId !== draft.accountId ||
    identity.aliasId !== draft.aliasId ||
    identity.aliasRevision !== draft.aliasRevision ||
    draft.files.some(
      (file) =>
        file.ownerId !== draft.ownerId ||
        !file.uploadComplete ||
        !file.objectRevision ||
        !Number.isSafeInteger(file.size) ||
        file.size < 0 ||
        !/^[a-f0-9]{64}$/.test(file.contentHash),
    )
  )
    return "stale";
  return null;
}

/** Server time only. A human confirmation freezes content; it is not a provider receipt. */
export function confirmMailDelivery(input: {
  id: string;
  draft: MailDeliveryDraft;
  identity: MailSendingEvidence;
  now: number;
  holdUntil: number;
  expiresAt: number;
}): MailConfirmationResult {
  const reason = evidenceProblem(input.draft, input.identity);
  if (reason) return { state: "held", reason };
  if (
    ![input.now, input.holdUntil, input.expiresAt].every(Number.isFinite) ||
    input.holdUntil < input.now ||
    input.expiresAt <= input.holdUntil
  )
    return { state: "held", reason: "expired" };
  if (input.identity.state !== "verified") return { state: "held", reason: "unknown" };
  const frozen = snapshot(input.draft, input.identity);
  const confirmation = {
    id: input.id,
    snapshot: frozen,
    confirmedAt: input.now,
    holdUntil: input.holdUntil,
    expiresAt: input.expiresAt,
  };
  return {
    state: "confirmed",
    confirmation: Object.freeze({ ...confirmation, contentHash: confirmationDigest(confirmation) }),
  };
}

export type MailDeliveryRecord = {
  confirmation: MailDeliveryConfirmation;
  state: "confirmed" | "held" | "cancelled" | "submitted" | "accepted" | "uncertain" | "failed";
  reason?: MailDeliveryHold;
  claimId?: string;
  providerReceipt?: string;
};

/** The owner-scoped row lock/CAS and its write must commit atomically. Never hold it over I/O.
 * Implementations must load current evidence under the same authority fence as pickup.
 */
export type MailDeliveryCurrent = {
  now: number;
  draft: MailDeliveryDraft;
  identity: MailSendingEvidence;
  parentAccessible: boolean;
};

export type MailDeliveryPort = {
  transact<T>(
    ownerId: string,
    confirmationId: string,
    change: (
      record: MailDeliveryRecord | null,
      current: MailDeliveryCurrent | null,
    ) => { record: MailDeliveryRecord | null; result: T },
  ): Promise<T>;
};

export type MailDeliveryPickup =
  | { state: "submitted"; claimId: string; confirmation: MailDeliveryConfirmation }
  | { state: "held"; reason: MailDeliveryHold }
  | { state: "waiting" | "unavailable" };

/** Call only with freshly loaded evidence inside the transactional port's authority fence.
 * Submitted is the irrevocable pickup point, before provider I/O. A lost process or timeout
 * must settle uncertain; replay cannot pick it up again until independently reconciled.
 */
export function pickupMailDelivery(
  port: MailDeliveryPort,
  input: {
    ownerId: string;
    confirmationId: string;
    claimId: string;
  },
): Promise<MailDeliveryPickup> {
  return port.transact<MailDeliveryPickup>(
    input.ownerId,
    input.confirmationId,
    (record, current) => {
      if (
        !record ||
        record.confirmation.snapshot.ownerId !== input.ownerId ||
        record.confirmation.id !== input.confirmationId ||
        record.state !== "confirmed"
      )
        return { record, result: { state: "unavailable" } };
      const confirmed = record.confirmation;
      if (!confirmationIntact(confirmed))
        return {
          record: { ...record, state: "held", reason: "stale" },
          result: { state: "held", reason: "stale" },
        };
      if (!current)
        return {
          record: { ...record, state: "held", reason: "unknown" },
          result: { state: "held", reason: "unknown" },
        };
      let reason = evidenceProblem(current.draft, current.identity);
      if (!Number.isFinite(current.now) || current.now >= confirmed.expiresAt) reason = "expired";
      if (!reason && !current.parentAccessible) reason = "stale";
      if (!reason && current.identity.state === "verified") {
        if (
          confirmationDigest({
            ...confirmed,
            snapshot: snapshot(current.draft, current.identity),
          }) !== confirmed.contentHash
        )
          reason = "stale";
      }
      if (reason)
        return { record: { ...record, state: "held", reason }, result: { state: "held", reason } };
      if (current.now < confirmed.holdUntil) return { record, result: { state: "waiting" } };
      const detached = Object.freeze({
        id: confirmed.id,
        confirmedAt: confirmed.confirmedAt,
        holdUntil: confirmed.holdUntil,
        expiresAt: confirmed.expiresAt,
        contentHash: confirmed.contentHash,
        snapshot: snapshot(
          {
            ...confirmed.snapshot,
            aliasId: confirmed.snapshot.identity.aliasId,
            aliasRevision: confirmed.snapshot.identity.aliasRevision,
            files: confirmed.snapshot.files.map((file) => ({ ...file, uploadComplete: true })),
          },
          confirmed.snapshot.identity,
        ),
      });
      return {
        record: { ...record, state: "submitted", claimId: input.claimId },
        result: { state: "submitted", claimId: input.claimId, confirmation: detached },
      };
    },
  );
}

/** Returns the original draft identity once; clients restore that draft rather than copy it. */
export function cancelMailDelivery(
  port: MailDeliveryPort,
  ownerId: string,
  confirmationId: string,
) {
  return port.transact<{ state: "cancelled"; draftId: string } | { state: "unavailable" }>(
    ownerId,
    confirmationId,
    (record) => {
      if (
        !record ||
        record.confirmation.snapshot.ownerId !== ownerId ||
        record.confirmation.id !== confirmationId ||
        (record.state !== "confirmed" && record.state !== "held") ||
        !confirmationIntact(record.confirmation)
      )
        return { record, result: { state: "unavailable" } };
      return {
        record: { ...record, state: "cancelled" },
        result: {
          state: "cancelled",
          draftId: record.confirmation.snapshot.draftId,
        },
      };
    },
  );
}

/** An adapter may report failed only when it can prove no provider effect occurred. */
export type MailProviderReceipt =
  | { state: "accepted"; providerReceipt: string }
  | { state: "failed"; proof: "no_provider_effect" }
  | { state: "unknown" };

export function settleMailDelivery(
  port: MailDeliveryPort,
  input: { ownerId: string; confirmationId: string; claimId: string; receipt: MailProviderReceipt },
) {
  if (input.receipt.state === "failed" && input.receipt.proof !== "no_provider_effect")
    return Promise.resolve(false);
  return port.transact<boolean>(input.ownerId, input.confirmationId, (record) => {
    if (
      !record ||
      record.confirmation.snapshot.ownerId !== input.ownerId ||
      record.confirmation.id !== input.confirmationId ||
      (record.state !== "submitted" &&
        !(
          record.state === "uncertain" &&
          (input.receipt.state === "accepted" || input.receipt.state === "failed")
        )) ||
      record.claimId !== input.claimId
    )
      return { record, result: false };
    return {
      record: {
        ...record,
        state: input.receipt.state === "unknown" ? "uncertain" : input.receipt.state,
        ...(input.receipt.state === "accepted"
          ? { providerReceipt: input.receipt.providerReceipt }
          : {}),
      },
      result: true,
    };
  });
}

/** Read exact immutable objects after pickup releases its lock. No provider submission occurs here.
 * A blocked result never releases the claim or authorizes automatic replay.
 */
export async function prepareMailDeliveryFiles(
  picked: Extract<MailDeliveryPickup, { state: "submitted" }>,
  load: (file: Snapshot["files"][number]) => Promise<{ objectRevision: string; bytes: Uint8Array }>,
) {
  try {
    const files = [];
    for (const file of picked.confirmation.snapshot.files) {
      const object = await load(file);
      const bytes = new Uint8Array(object.bytes);
      if (
        object.objectRevision !== file.objectRevision ||
        bytes.byteLength !== file.size ||
        hash(bytes) !== file.contentHash
      )
        return { state: "blocked", reason: "changed_file" } as const;
      files.push(Object.freeze({ ...file, bytesBase64: Buffer.from(bytes).toString("base64") }));
    }
    return {
      state: "ready",
      envelope: Object.freeze({ ...picked.confirmation.snapshot, files: Object.freeze(files) }),
    } as const;
  } catch {
    return { state: "blocked", reason: "unavailable" } as const;
  }
}
