import { describe, expect, it } from "vitest";
import {
  cancelMailDelivery,
  confirmMailDelivery,
  type MailDeliveryConfirmation,
  type MailDeliveryCurrent,
  type MailDeliveryDraft,
  type MailDeliveryPort,
  type MailDeliveryRecord,
  type MailSendingEvidence,
  pickupMailDelivery,
  prepareMailDeliveryFiles,
  settleMailDelivery,
} from "./delivery-confirmation.js";

const draft = (): MailDeliveryDraft => ({
  ownerId: "owner",
  accountId: "account",
  draftId: "draft",
  revision: "r1",
  aliasId: "alias",
  aliasRevision: "a1",
  parent: { messageId: "original-parent", threadId: "thread" },
  to: ["recipient@example.com"],
  cc: [],
  bcc: ["blind@example.com"],
  subject: "Reply",
  bodyText: "Confirmed text",
  bodyHtml: "<p>Confirmed text</p>",
  files: [
    {
      id: "file",
      ownerId: "owner",
      filename: "invoice.pdf",
      contentType: "application/pdf",
      uploadComplete: true,
      objectRevision: "object-v1",
      size: 3,
      contentHash: "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
    },
  ],
});
const identity = (): Extract<MailSendingEvidence, { state: "verified" }> => ({
  state: "verified",
  ownerId: "owner",
  accountId: "account",
  aliasId: "alias",
  aliasRevision: "a1",
  address: "me@example.com",
  authorityRevision: "grant1",
  sendingSupported: true,
});

function fixture(reorderStoredKeys = false) {
  const original = draft();
  const confirmed = confirmMailDelivery({
    id: "confirmation",
    draft: original,
    identity: identity(),
    now: 1_000,
    holdUntil: 2_000,
    undoWindowMs: 1_000,
    expiresAt: 10_000,
  });
  if (confirmed.state !== "confirmed") throw new Error("Confirmation fixture failed");
  let record: MailDeliveryRecord | null = {
    state: "confirmed",
    confirmation: confirmed.confirmation,
  };
  if (reorderStoredKeys && record) {
    const reverse = (_key: string, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value;
    record = JSON.parse(JSON.stringify(record, reverse)) as MailDeliveryRecord;
  }
  let current: MailDeliveryCurrent | null = {
    now: 2_000,
    draft: draft(),
    identity: identity(),
    parentAccessible: true,
  };
  let tail = Promise.resolve();
  const port: MailDeliveryPort = {
    // Simulates an owner-scoped row lock with current evidence read inside its fence.
    transact<T>(
      ownerId: string,
      confirmationId: string,
      change: (
        record: MailDeliveryRecord | null,
        current: MailDeliveryCurrent | null,
      ) => {
        record: MailDeliveryRecord | null;
        result: T;
      },
    ): Promise<T> {
      const operation = tail.then(() => {
        const matches = ownerId === "owner" && confirmationId === "confirmation";
        const next = change(matches ? record : null, matches ? current : null);
        if (matches) record = next.record;
        return next.result;
      });
      tail = operation.then(
        () => undefined,
        () => undefined,
      );
      return operation;
    },
  };
  const pick = (ownerId = "owner", claimId = "claim") =>
    pickupMailDelivery(port, {
      ownerId,
      confirmationId: "confirmation",
      claimId,
    });
  return {
    original,
    confirmed: confirmed.confirmation,
    port,
    pick,
    get record() {
      return record;
    },
    get current() {
      if (!current) throw new Error("Missing current fixture");
      return current;
    },
    removeCurrent() {
      current = null;
    },
    corruptStoredSnapshot() {
      if (!record) throw new Error("Missing record");
      record = {
        ...record,
        confirmation: {
          ...record.confirmation,
          snapshot: { ...record.confirmation.snapshot, subject: "Corrupted after confirmation" },
        },
      };
    },
    corruptDraftIdentity() {
      if (!record) throw new Error("Missing record");
      record = {
        ...record,
        confirmation: {
          ...record.confirmation,
          snapshot: { ...record.confirmation.snapshot, draftId: "wrong-draft" },
        },
      };
    },
    corruptSchedule(patch: Partial<MailDeliveryConfirmation>) {
      if (!record) throw new Error("Missing record");
      record = { ...record, confirmation: { ...record.confirmation, ...patch } };
    },
    omitStoredUndo() {
      if (!record) throw new Error("Missing record");
      const { undoWindowMs: _undo, ...confirmation } = record.confirmation;
      record = { ...record, confirmation };
    },
    replaceRecordIdentity() {
      if (!record) throw new Error("Missing record");
      record = { ...record, confirmation: { ...record.confirmation, id: "another-confirmation" } };
    },
  };
}

describe("frozen Mail delivery confirmation", () => {
  it("dispatches the confirmed parent and blind envelope despite a newer inbound message", async () => {
    const f = fixture(true);
    const thread = { latestMessageId: "new-inbound-parent" };
    const picked = await f.pick();
    expect(picked.state).toBe("submitted");
    if (picked.state !== "submitted") throw new Error("Pickup failed");
    const simulatedEnvelope = picked.confirmation.snapshot;
    expect(simulatedEnvelope.parent?.messageId).toBe("original-parent");
    expect(simulatedEnvelope.parent?.messageId).not.toBe(thread.latestMessageId);
    expect(simulatedEnvelope.bcc).toEqual(["blind@example.com"]);
    expect(f.record?.state).toBe("submitted");
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: picked.claimId,
        receipt: { state: "accepted", providerReceipt: "provider-1" },
      }),
    ).toBe(true);
    expect(f.record).toMatchObject({ state: "accepted", providerReceipt: "provider-1" });
    expect(await f.pick()).toEqual({ state: "unavailable" });
  });

  it("freezes independent values and hashes file bytes, not mutable buffers", () => {
    const f = fixture();
    f.original.to = ["changed@example.com"];
    f.original.files = [];
    expect(f.confirmed.snapshot.to).toEqual(["recipient@example.com"]);
    expect(f.confirmed.snapshot.files[0]?.contentHash).toBe(
      "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81",
    );
    expect(Object.isFrozen(f.confirmed.snapshot.bcc)).toBe(true);
    expect(Object.isFrozen(f.confirmed.snapshot.identity)).toBe(true);
  });

  it.each([
    [
      "body",
      (f: ReturnType<typeof fixture>) => {
        f.current.draft.bodyText = "Changed";
      },
    ],
    [
      "Bcc",
      (f: ReturnType<typeof fixture>) => {
        f.current.draft.bcc = ["other@example.com"];
      },
    ],
    [
      "parent",
      (f: ReturnType<typeof fixture>) => {
        f.current.draft.parent = { messageId: "new-parent", threadId: "thread" };
      },
    ],
    [
      "file bytes",
      (f: ReturnType<typeof fixture>) => {
        const file = f.current.draft.files[0];
        if (!file) throw new Error("Missing file");
        f.current.draft.files = [{ ...file, contentHash: "a".repeat(64) }];
      },
    ],
    [
      "upload",
      (f: ReturnType<typeof fixture>) => {
        const file = f.current.draft.files[0];
        if (!file) throw new Error("Missing file");
        f.current.draft.files = [{ ...file, uploadComplete: false }];
      },
    ],
    [
      "file owner",
      (f: ReturnType<typeof fixture>) => {
        const file = f.current.draft.files[0];
        if (!file) throw new Error("Missing file");
        f.current.draft.files = [{ ...file, ownerId: "other" }];
      },
    ],
    [
      "account",
      (f: ReturnType<typeof fixture>) => {
        f.current.draft.accountId = "other";
      },
    ],
    [
      "grant revision",
      (f: ReturnType<typeof fixture>) => {
        f.current.identity = { ...identity(), state: "verified", authorityRevision: "grant2" };
      },
    ],
    [
      "alias revision",
      (f: ReturnType<typeof fixture>) => {
        f.current.draft.aliasRevision = "a2";
      },
    ],
    [
      "parent access",
      (f: ReturnType<typeof fixture>) => {
        f.current.parentAccessible = false;
      },
    ],
  ])("holds a changed %s for review", async (_name, change) => {
    const f = fixture();
    change(f);
    expect(await f.pick()).toEqual({ state: "held", reason: "stale" });
    expect(f.record?.state).toBe("held");
  });

  it.each(["revoked", "unknown"] as const)("holds %s sending evidence", async (state) => {
    const f = fixture();
    f.current.identity = { state };
    expect(await f.pick()).toEqual({ state: "held", reason: state });
  });

  it("holds missing evidence, unsupported sending and an expired confirmation", async () => {
    const missing = fixture();
    missing.removeCurrent();
    expect(await missing.pick()).toEqual({ state: "held", reason: "unknown" });
    const unsupported = fixture();
    unsupported.current.identity = { ...identity(), state: "verified", sendingSupported: false };
    expect(await unsupported.pick()).toEqual({ state: "held", reason: "unsupported" });
    const expired = fixture();
    expired.current.now = 10_000;
    expect(await expired.pick()).toEqual({ state: "held", reason: "expired" });
  });

  it("waits for the server hold and cannot be picked up by another owner", async () => {
    const f = fixture();
    f.current.now = 1_999;
    expect(await f.pick()).toEqual({ state: "waiting" });
    expect(await f.pick("other")).toEqual({ state: "unavailable" });
    expect(await cancelMailDelivery(f.port, "other", "confirmation")).toEqual({
      state: "unavailable",
    });
    expect(f.record?.state).toBe("confirmed");
  });

  it("serializes cancellation before pickup and restores one original draft", async () => {
    const f = fixture();
    const [cancelled, picked] = await Promise.all([
      cancelMailDelivery(f.port, "owner", "confirmation"),
      f.pick(),
    ]);
    expect(cancelled).toEqual({ state: "cancelled", draftId: "draft" });
    expect(picked).toEqual({ state: "unavailable" });
    expect(await cancelMailDelivery(f.port, "owner", "confirmation")).toEqual({
      state: "unavailable",
    });
  });

  it("serializes pickup before cancellation and preserves unknown outcomes without retry", async () => {
    const f = fixture();
    const [picked, cancelled] = await Promise.all([
      f.pick(),
      cancelMailDelivery(f.port, "owner", "confirmation"),
    ]);
    expect(picked.state).toBe("submitted");
    expect(cancelled).toEqual({ state: "unavailable" });
    // Timeout after provider acceptance and crash after pickup both require reconciliation.
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "claim",
        receipt: { state: "unknown" },
      }),
    ).toBe(true);
    expect(f.record?.state).toBe("uncertain");
    expect(await f.pick()).toEqual({ state: "unavailable" });
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "another-claim",
        receipt: { state: "accepted", providerReceipt: "wrong" },
      }),
    ).toBe(false);
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "claim",
        receipt: { state: "accepted", providerReceipt: "late" },
      }),
    ).toBe(true);
    expect(f.record?.state).toBe("accepted");
    expect(await f.pick()).toEqual({ state: "unavailable" });
  });

  it("rejects persisted snapshot corruption and mismatched confirmation identity", async () => {
    const corrupt = fixture();
    corrupt.corruptStoredSnapshot();
    expect(await corrupt.pick()).toEqual({ state: "held", reason: "stale" });
    const mismatched = fixture();
    mismatched.replaceRecordIdentity();
    expect(await mismatched.pick()).toEqual({ state: "unavailable" });
    expect(await cancelMailDelivery(mismatched.port, "owner", "confirmation")).toEqual({
      state: "unavailable",
    });
  });

  it("cannot restore a tampered stored draft identity on cancellation", async () => {
    const f = fixture();
    f.corruptDraftIdentity();
    expect(await cancelMailDelivery(f.port, "owner", "confirmation")).toEqual({
      state: "unavailable",
    });
    expect(f.record?.state).toBe("confirmed");
  });

  it.each([
    { undoWindowMs: 0 },
    { undoWindowMs: 10_001 },
    { undoWindowMs: -1 },
    { undoWindowMs: 500 },
    { confirmedAt: 500 },
    { holdUntil: 1_500 },
    { expiresAt: 20_000 },
    { confirmedAt: Number.NaN },
    { holdUntil: Number.POSITIVE_INFINITY },
    { holdUntil: 999 },
    { expiresAt: 1_999 },
  ])("holds altered or invalid stored schedule metadata %j", async (patch) => {
    const f = fixture();
    f.corruptSchedule(patch);
    expect(await f.pick()).toEqual({ state: "held", reason: "stale" });
  });

  it("rejects unreviewed numeric holds and incomplete immediate Undo at the base boundary", async () => {
    const base = { id: "c", draft: draft(), identity: identity(), now: 1_000, expiresAt: 20_000 };
    expect(confirmMailDelivery({ ...base, holdUntil: 2_000 })).toEqual({
      state: "held",
      reason: "stale",
    });
    for (const undoWindowMs of [-1, 500, 10_001, Number.NaN]) {
      expect(confirmMailDelivery({ ...base, holdUntil: 2_000, undoWindowMs }).state).toBe("held");
    }
    expect(confirmMailDelivery({ ...base, holdUntil: 2_000, undoWindowMs: 1_000 }).state).toBe(
      "confirmed",
    );
    const hydrated = fixture(true);
    hydrated.omitStoredUndo();
    expect(await hydrated.pick()).toEqual({ state: "held", reason: "stale" });
  });

  it("distinguishes unsupported verified sending at confirmation", () => {
    expect(
      confirmMailDelivery({
        id: "c",
        draft: draft(),
        identity: { ...identity(), sendingSupported: false },
        now: 1,
        holdUntil: 1,
        expiresAt: 2,
      }),
    ).toEqual({ state: "held", reason: "unsupported" });
  });

  it("detaches hydrated pickup and verifies exact objects outside its transaction", async () => {
    const f = fixture(true);
    const picked = await f.pick();
    if (picked.state !== "submitted") throw new Error("Missing pickup");
    Object.assign(f.record?.confirmation.snapshot ?? {}, { subject: "Mutated hydrated record" });
    Object.assign(f.record?.confirmation.snapshot.identity ?? {}, { address: "other@example.com" });
    expect(picked.confirmation.snapshot.subject).toBe("Reply");
    expect(picked.confirmation.snapshot.identity.address).toBe("me@example.com");
    expect(() => Object.assign(picked.confirmation.snapshot, { subject: "Changed" })).toThrow();
    const prepared = await prepareMailDeliveryFiles(picked, async () => ({
      objectRevision: "object-v1",
      bytes: new Uint8Array([1, 2, 3]),
    }));
    expect(prepared.state).toBe("ready");
    if (prepared.state === "ready") expect(prepared.envelope.files[0]?.bytesBase64).toBe("AQID");
    for (const object of [
      { objectRevision: "object-v2", bytes: new Uint8Array([1, 2, 3]) },
      { objectRevision: "object-v1", bytes: new Uint8Array([8, 8, 8]) },
    ])
      expect(await prepareMailDeliveryFiles(picked, async () => object)).toEqual({
        state: "blocked",
        reason: "changed_file",
      });
    expect(
      await prepareMailDeliveryFiles(picked, async () => {
        throw new Error("Retrieval failed");
      }),
    ).toEqual({ state: "blocked", reason: "unavailable" });
    expect(await f.pick()).toEqual({ state: "unavailable" });
  });

  it("reconciles proven absence on the same uncertain claim once and rejects stale negatives", async () => {
    const f = fixture();
    await f.pick();
    const base = { ownerId: "owner", confirmationId: "confirmation", claimId: "claim" };
    await settleMailDelivery(f.port, { ...base, receipt: { state: "unknown" } });
    expect(
      await settleMailDelivery(f.port, {
        ...base,
        claimId: "wrong",
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(false);
    expect(
      await settleMailDelivery(f.port, {
        ...base,
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(true);
    expect(
      await settleMailDelivery(f.port, {
        ...base,
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(false);
    // @ts-expect-error Runtime adapters may hand in malformed receipts.
    expect(await settleMailDelivery(f.port, { ...base, receipt: { state: "failed" } })).toBe(false);
    expect(await f.pick()).toEqual({ state: "unavailable" });
    const accepted = fixture();
    await accepted.pick();
    await settleMailDelivery(accepted.port, {
      ...base,
      receipt: { state: "accepted", providerReceipt: "receipt" },
    });
    expect(
      await settleMailDelivery(accepted.port, {
        ...base,
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(false);
  });

  it("fences provider receipts to the accepted pickup claim", async () => {
    const f = fixture();
    await f.pick();
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "other",
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(false);
    expect(f.record?.state).toBe("submitted");
    expect(
      await settleMailDelivery(f.port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "claim",
        receipt: { state: "failed", proof: "no_provider_effect" },
      }),
    ).toBe(true);
    expect(f.record?.state).toBe("failed");
  });

  it("refuses unverified identities and invalid hold windows before human confirmation", () => {
    for (const state of ["revoked", "unknown"] as const)
      expect(
        confirmMailDelivery({
          id: "c",
          draft: draft(),
          identity: { state },
          now: 1,
          holdUntil: 1,
          expiresAt: 2,
        }),
      ).toEqual({ state: "held", reason: state });
    expect(
      confirmMailDelivery({
        id: "c",
        draft: draft(),
        identity: identity(),
        now: 2,
        holdUntil: 1,
        expiresAt: 3,
      }),
    ).toEqual({ state: "held", reason: "expired" });
  });
});
