import { createHash } from "node:crypto";
import { localDateTimeToUtc, parseLocalDate } from "@personal-os/domain";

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

export type MailReplyTransport = Readonly<{
  providerRevision: string;
  rfcMessageId: string;
  references: readonly string[];
  remoteThreadId: string;
}>;
export type MailDeliveryDraft = {
  ownerId: string;
  accountId: string;
  draftId: string;
  revision: string;
  aliasId: string;
  aliasRevision: string;
  /** Fixed at composition; receiving newer mail never replaces this parent. */
  parent: { messageId: string; threadId: string; transport?: MailReplyTransport } | null;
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
export type MailScheduleTerms = Readonly<{
  date: string;
  time: string;
  timeZone: string;
  instant: string;
  lateToleranceMs: number;
}>;
export type MailDeliveryConfirmation = Readonly<{
  id: string;
  snapshot: Snapshot;
  contentHash: string;
  confirmedAt: number;
  holdUntil: number;
  expiresAt: number;
  schedule?: MailScheduleTerms;
  /** Explicit immediate-send Undo duration; never a substitute for scheduled wall terms. */
  undoWindowMs?: number;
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
      ? Object.freeze({
          messageId: draft.parent.messageId,
          threadId: draft.parent.threadId,
          ...(draft.parent.transport
            ? {
                transport: Object.freeze({
                  providerRevision: draft.parent.transport.providerRevision,
                  rfcMessageId: draft.parent.transport.rfcMessageId,
                  references: Object.freeze([...draft.parent.transport.references]),
                  remoteThreadId: draft.parent.transport.remoteThreadId,
                }),
              }
            : {}),
        })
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
      value.parent
        ? [
            value.parent.messageId,
            value.parent.threadId,
            value.parent.transport
              ? [
                  value.parent.transport.providerRevision,
                  value.parent.transport.rfcMessageId,
                  value.parent.transport.references,
                  value.parent.transport.remoteThreadId,
                ]
              : null,
          ]
        : null,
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
      value.undoWindowMs ?? null,
      value.schedule
        ? [
            value.schedule.date,
            value.schedule.time,
            value.schedule.timeZone,
            value.schedule.instant,
            value.schedule.lateToleranceMs,
          ]
        : null,
    ]),
  );
}

function confirmationIntact(value: MailDeliveryConfirmation): boolean {
  return (
    [value.confirmedAt, value.holdUntil, value.expiresAt].every(Number.isFinite) &&
    value.confirmedAt <= value.holdUntil &&
    value.holdUntil < value.expiresAt &&
    (value.schedule
      ? value.undoWindowMs === undefined &&
        coherentSchedule(value.schedule, value.holdUntil, value.expiresAt)
      : value.undoWindowMs === undefined
        ? value.holdUntil === value.confirmedAt
        : Number.isSafeInteger(value.undoWindowMs) &&
          value.undoWindowMs >= 0 &&
          value.undoWindowMs <= 10_000 &&
          value.holdUntil === value.confirmedAt + value.undoWindowMs) &&
    (!value.snapshot.parent?.transport || validReplyTransport(value.snapshot.parent.transport)) &&
    confirmationDigest(value) === value.contentHash
  );
}

function coherentSchedule(schedule: MailScheduleTerms, hold: number, expiry: number): boolean {
  if (
    !Number.isSafeInteger(schedule.lateToleranceMs) ||
    schedule.lateToleranceMs <= 0 ||
    schedule.lateToleranceMs > 300_000 ||
    Date.parse(schedule.instant) !== hold ||
    expiry !== hold + schedule.lateToleranceMs
  )
    return false;
  const resolved = previewMailSchedule(schedule.date, schedule.time, schedule.timeZone);
  return (
    resolved.state === "ready" &&
    resolved.instant === schedule.instant &&
    resolved.timeZone === schedule.timeZone
  );
}

function validReplyTransport(value: MailReplyTransport): boolean {
  const field = (text: unknown) =>
    typeof text === "string" && text.length > 0 && text.length <= 998 && !/[\r\n\0]/.test(text);
  return (
    !!value &&
    field(value.providerRevision) &&
    field(value.remoteThreadId) &&
    field(value.rfcMessageId) &&
    /^<[^<>\s]+>$/.test(value.rfcMessageId) &&
    Array.isArray(value.references) &&
    value.references.length <= 100 &&
    value.references.every((reference) => field(reference) && /^<[^<>\s]+>$/.test(reference))
  );
}

function evidenceProblem(
  draft: MailDeliveryDraft,
  identity: MailSendingEvidence,
): MailDeliveryHold | null {
  if (identity.state !== "verified") return identity.state;
  if (!identity.sendingSupported) return "unsupported";
  if (
    (draft.parent?.transport !== undefined && !validReplyTransport(draft.parent.transport)) ||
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
  schedule?: MailScheduleTerms;
  /** Explicit immediate-send Undo duration; never a substitute for scheduled wall terms. */
  undoWindowMs?: number;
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
    ...(input.undoWindowMs !== undefined ? { undoWindowMs: input.undoWindowMs } : {}),
    ...(input.schedule
      ? {
          schedule: Object.freeze({
            date: input.schedule.date,
            time: input.schedule.time,
            timeZone: input.schedule.timeZone,
            instant: input.schedule.instant,
            lateToleranceMs: input.schedule.lateToleranceMs,
          }),
        }
      : {}),
  };
  const result = Object.freeze({ ...confirmation, contentHash: confirmationDigest(confirmation) });
  return confirmationIntact(result)
    ? { state: "confirmed", confirmation: result }
    : { state: "held", reason: "stale" };
}

export type MailDeliveryRecord = {
  confirmation: MailDeliveryConfirmation;
  state: "confirmed" | "held" | "cancelled" | "submitted" | "accepted" | "uncertain" | "failed";
  reason?: MailDeliveryHold;
  claimId?: string;
  providerReceipt?: string;
  /** Retained original draft, editable after cancellation; store by draftId, never clone. */
  editableDraft?: Snapshot;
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
        ...(confirmed.undoWindowMs !== undefined ? { undoWindowMs: confirmed.undoWindowMs } : {}),
        ...(confirmed.schedule ? { schedule: Object.freeze({ ...confirmed.schedule }) } : {}),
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
        record: { ...record, state: "cancelled", editableDraft: record.confirmation.snapshot },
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

/** Exact wall-time preview. Gaps/overlaps require a new explicit choice instead of silent shifts. */
export function previewMailSchedule(date: string, time: string, timeZone: string) {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
      throw new Error("Invalid local time");
    const local = parseLocalDate(date),
      minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const near = localDateTimeToUtc(local, minute, timeZone).getTime();
    const matches: number[] = [];
    for (let at = near - 4 * 3_600_000; at <= near + 4 * 3_600_000; at += 60_000) {
      const parts = Object.fromEntries(
        formatter.formatToParts(at).map((part) => [part.type, part.value]),
      );
      if (
        `${parts.year}-${parts.month}-${parts.day}` === date &&
        `${parts.hour}:${parts.minute}` === time
      )
        matches.push(at);
    }
    if (matches.length !== 1)
      return {
        state: "held",
        reason: matches.length ? "ambiguous_time" : "nonexistent_time",
      } as const;
    return {
      state: "ready",
      instant: new Date(matches[0] ?? Number.NaN).toISOString(),
      date,
      time,
      timeZone: formatter.resolvedOptions().timeZone,
    } as const;
  } catch {
    return { state: "held", reason: "invalid_time" } as const;
  }
}

/** Reuses the frozen delivery contract. No scheduler, database or provider is activated. */
export function confirmMailSendLater(
  input: Omit<Parameters<typeof confirmMailDelivery>[0], "holdUntil" | "schedule" | "expiresAt"> & {
    date: string;
    time: string;
    timeZone: string;
    lateToleranceMs: number;
    undoWindowMs?: number;
  },
) {
  const preview = previewMailSchedule(input.date, input.time, input.timeZone);
  if (preview.state !== "ready") return preview;
  const holdUntil = Date.parse(preview.instant),
    undo = input.undoWindowMs ?? 0;
  if (
    !Number.isSafeInteger(input.lateToleranceMs) ||
    input.lateToleranceMs <= 0 ||
    input.lateToleranceMs > 300_000 ||
    !Number.isSafeInteger(undo) ||
    undo < 0 ||
    undo > 10_000 ||
    input.now + undo > holdUntil
  )
    return { state: "held", reason: "invalid_window" } as const;
  return confirmMailDelivery({
    id: input.id,
    draft: input.draft,
    identity: input.identity,
    now: input.now,
    holdUntil,
    expiresAt: holdUntil + input.lateToleranceMs,
    schedule: {
      date: preview.date,
      time: preview.time,
      timeZone: preview.timeZone,
      instant: preview.instant,
      lateToleranceMs: input.lateToleranceMs,
    },
  });
}

export function confirmMailSendNow(
  input: Omit<Parameters<typeof confirmMailDelivery>[0], "holdUntil" | "schedule"> & {
    undoWindowMs?: number;
  },
) {
  const undo = input.undoWindowMs ?? 0;
  if (!Number.isSafeInteger(undo) || undo < 0 || undo > 10_000)
    return { state: "held", reason: "invalid_window" } as const;
  return confirmMailDelivery({
    id: input.id,
    draft: input.draft,
    identity: input.identity,
    now: input.now,
    holdUntil: input.now + undo,
    undoWindowMs: undo,
    expiresAt: input.expiresAt,
  });
}
