import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type MailDeliveryPort,
  type MailDeliveryRecord,
  pickupMailDelivery,
} from "./delivery-confirmation.js";
import {
  confirmReplyEnvelope,
  prepareReplyEnvelope,
  type ReplyApprovalPort,
  type ReplyApprovalRecord,
  type ReplyEnvelopeInput,
} from "./reply-envelope.js";

const fixture = (): ReplyEnvelopeInput => ({
  id: "confirmation",
  mode: "reply_all",
  expectedParentRevision: "p1",
  parent: {
    ownerId: "owner",
    accountId: "personal",
    messageId: "parent",
    threadId: "thread",
    revision: "p1",
    from: "sender@example.com",
    to: ["ME@example.com", "friend@example.com"],
    cc: ["Friend@example.com", "cc@example.com", "alias@example.com"],
    replyTo: { state: "verified", addresses: ["reply@example.com"] },
  },
  own: {
    ownerId: "owner",
    state: "verified",
    revision: "own1",
    addresses: ["me@example.com", "alias@example.com", "work@example.com"],
  },
  identity: {
    state: "verified",
    ownerId: "owner",
    accountId: "personal",
    aliasId: "alias",
    aliasRevision: "a1",
    address: "alias@example.com",
    authorityRevision: "g1",
    sendingSupported: true,
  },
  draft: {
    ownerId: "owner",
    accountId: "personal",
    draftId: "draft",
    revision: "d1",
    aliasId: "alias",
    aliasRevision: "a1",
    parent: { messageId: "parent", threadId: "thread" },
    to: [],
    cc: [],
    bcc: [],
    subject: "Reply",
    bodyText: "Body",
    bodyHtml: null,
    files: [],
  },
  now: 100,
  timing: { kind: "immediate" },
  expiresAt: 200,
});

function approval(current: ReplyEnvelopeInput) {
  const preview = prepareReplyEnvelope(current);
  if (preview.state !== "review") throw new Error("Missing review fixture");
  const claimId = randomUUID();
  let record: ReplyApprovalRecord | null = {
    claimId,
    ownerId: "owner",
    sessionId: "session",
    reviewHash: preview.reviewHash,
    consumed: false,
  };
  let tail = Promise.resolve();
  const port: ReplyApprovalPort = {
    consume<T>(
      _owner: string,
      _claim: string,
      operation: (
        record: ReplyApprovalRecord | null,
        current: ReplyEnvelopeInput | null,
      ) => { record: ReplyApprovalRecord | null; result: T },
    ): Promise<T> {
      const serverTime = current.now;
      const run = tail.then(() => {
        const next = operation(record, { ...current, now: serverTime });
        record = next.record;
        return next.result;
      });
      tail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
  return {
    claimId,
    port,
    preview,
    current,
    confirm: (
      kind: "human_session" | "agent" = "human_session",
      ownerId = "owner",
      sessionId = "session",
    ) => confirmReplyEnvelope(port, { claimId, principal: { kind, ownerId, sessionId } }),
    get record() {
      return record;
    },
  };
}

describe("reply envelope preparation", () => {
  it("preserves Reply-To and visible Cc, deduplicates all personal aliases, and ignores parent Bcc", () => {
    const input = fixture();
    Object.assign(input.parent, { bcc: ["secret@example.com"] });
    const result = prepareReplyEnvelope(input);
    expect(result.state).toBe("review");
    if (!("preview" in result)) throw new Error("No preview");
    expect(result.preview.snapshot.to).toEqual(["reply@example.com", "friend@example.com"]);
    expect(result.preview.snapshot.cc).toEqual(["cc@example.com"]);
    expect(result.preview.snapshot.bcc).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("secret@example.com");
    expect(result.outsideRecipients).toEqual(["reply@example.com"]);
    expect(result).not.toHaveProperty("confirmation");
  });

  it("Reply selects one target and outgoing replies select another party rather than self", () => {
    const input = fixture();
    input.mode = "reply";
    expect(prepareReplyEnvelope(input)).toMatchObject({
      preview: { snapshot: { to: ["reply@example.com"], cc: [] } },
    });
    input.parent.from = "alias@example.com";
    expect(prepareReplyEnvelope(input)).toMatchObject({
      preview: { snapshot: { to: ["friend@example.com"] } },
    });
    input.mode = "reply_all";
    expect(prepareReplyEnvelope(input)).toMatchObject({
      preview: { snapshot: { to: ["friend@example.com"], cc: ["cc@example.com"] } },
    });
  });

  it("requires an authenticated human claim over exact edited content and outside recipients", async () => {
    const input = fixture();
    input.edited = { to: ["outside@example.net"], cc: [], bcc: ["private@example.net"] };
    const a = approval(input);
    expect(a.preview.outsideRecipients).toEqual(["outside@example.net", "private@example.net"]);
    expect(await a.confirm("agent")).toEqual({ state: "unavailable" });
    expect(await a.confirm("human_session", "other")).toEqual({ state: "unavailable" });
    expect(await a.confirm("human_session", "owner", "other-session")).toEqual({
      state: "unavailable",
    });
    expect(await a.confirm()).toMatchObject({ state: "confirmed" });
    expect(await a.confirm()).toEqual({ state: "unavailable" });
    const stale = approval(fixture());
    stale.current.draft.bodyText = "Changed";
    expect(await stale.confirm()).toMatchObject({ state: "held", reason: "stale_review" });
    stale.current.draft.bodyText = "Body";
    expect(await stale.confirm()).toEqual({ state: "unavailable" });
  });

  it("preserves scheduled terms after review and consumes the opaque claim once", async () => {
    const input = fixture();
    input.expiresAt = 65_000;
    input.timing = {
      kind: "scheduled",
      date: "1970-01-01",
      time: "00:01",
      timeZone: "UTC",
      lateToleranceMs: 5_000,
    };
    const a = approval(input);
    input.now = 120;
    expect(await a.confirm()).toMatchObject({
      state: "confirmed",
      confirmation: { confirmedAt: 120, holdUntil: 60_000, expiresAt: 65_000 },
    });
    const elapsed = fixture();
    elapsed.expiresAt = 65_000;
    elapsed.timing = {
      kind: "scheduled",
      date: "1970-01-01",
      time: "00:01",
      timeZone: "UTC",
      lateToleranceMs: 5_000,
    };
    const late = approval(elapsed);
    elapsed.now = 60_001;
    expect(await late.confirm()).toMatchObject({ state: "held" });
    const changed = approval(fixture());
    changed.current.timing = {
      kind: "scheduled",
      date: "1970-01-01",
      time: "00:02",
      timeZone: "UTC",
      lateToleranceMs: 5_000,
    };
    expect(await changed.confirm()).toMatchObject({ state: "held" });
  });

  it("allows later immediate confirmation once and never treats a digest or omitted timing as consent", async () => {
    const input = fixture();
    const a = approval(input);
    input.now = 120;
    const first = a.confirm();
    input.now = 130;
    const second = a.confirm();
    const results = await Promise.all([first, second]);
    expect(results.filter((result) => result.state === "confirmed")).toHaveLength(1);
    expect(results.filter((result) => result.state === "unavailable")).toHaveLength(1);
    expect(a.record?.confirmation).toMatchObject({
      id: "confirmation",
      holdUntil: 120,
      confirmedAt: 120,
    });
    expect(
      prepareReplyEnvelope({ ...fixture(), ...{ consentHash: a.preview.reviewHash } }).state,
    ).toBe("review");
    const { timing: _timing, ...missing } = fixture();
    // @ts-expect-error Explicit timing is required even at runtime.
    expect(prepareReplyEnvelope(missing)).toMatchObject({
      state: "held",
      reason: "missing_timing",
    });
    const expired = approval(fixture());
    expired.current.now = 201;
    expect(await expired.confirm()).toMatchObject({ state: "held" });
  });

  it.each([
    { kind: "scheduled", holdUntil: 150 },
    { kind: "scheduled", date: "2026-12-20", time: "09:30", lateToleranceMs: 300_000 },
    { kind: "scheduled", date: "2026-12-20", time: "09:30", timeZone: "America/New_York" },
    { kind: "immediate", holdUntil: 150 },
  ])("rejects incomplete or untyped delayed approval terms %j", (timing) => {
    const input = fixture();
    expect(
      prepareReplyEnvelope({ ...input, timing: timing as unknown as ReplyEnvelopeInput["timing"] })
        .state,
    ).toBe("held");
  });

  it.each([
    { timeZone: "Africa/Abidjan" },
    { lateToleranceMs: 10_000 },
    { timeZone: "Asia/Tokyo" },
  ])("invalidates changed reviewed schedule terms %j", async (patch) => {
    const input = fixture();
    input.expiresAt = 65_000;
    input.timing = {
      kind: "scheduled",
      date: "1970-01-01",
      time: "00:01",
      timeZone: "UTC",
      lateToleranceMs: 5_000,
    };
    const a = approval(input);
    expect(Object.isFrozen(a.preview)).toBe(true);
    expect(Object.isFrozen(a.preview.preview.terms.timing)).toBe(true);
    input.timing = { ...input.timing, ...patch };
    expect(await a.confirm()).toEqual({ state: "held", reason: "stale_review" });
    expect(await a.confirm()).toEqual({ state: "unavailable" });
  });

  it("binds bounded immediate Undo duration separately from an absolute schedule", async () => {
    const input = fixture();
    input.expiresAt = 30_000;
    input.timing = { kind: "immediate", undoWindowMs: 10_000 };
    const a = approval(input);
    input.now = 120;
    expect(a.preview.preview.terms.timing).toEqual({ kind: "immediate", undoWindowMs: 10_000 });
    expect(await a.confirm()).toMatchObject({
      state: "confirmed",
      confirmation: { confirmedAt: 120, holdUntil: 10_120, expiresAt: 30_000 },
    });
    const changed = fixture();
    changed.expiresAt = 30_000;
    changed.timing = { kind: "immediate", undoWindowMs: 1_000 };
    const before = approval(changed);
    changed.timing = { kind: "immediate", undoWindowMs: 2_000 };
    expect(await before.confirm()).toMatchObject({ state: "held", reason: "stale_review" });
    expect(
      prepareReplyEnvelope({ ...fixture(), timing: { kind: "immediate", undoWindowMs: 10_001 } })
        .state,
    ).toBe("held");
  });

  it("holds stale parent, unverified Reply-To, revoked aliases and another account without fallback", () => {
    const stale = fixture();
    stale.parent.revision = "p2";
    expect(prepareReplyEnvelope(stale)).toMatchObject({ state: "held", reason: "stale_parent" });
    const unknown = fixture();
    unknown.parent.replyTo = { state: "unknown" };
    expect(prepareReplyEnvelope(unknown)).toMatchObject({ state: "held", reason: "unknown" });
    const revoked = fixture();
    revoked.identity = { state: "revoked" };
    expect(prepareReplyEnvelope(revoked)).toMatchObject({ state: "held", reason: "revoked" });
    const other = fixture();
    other.parent.accountId = "work";
    expect(prepareReplyEnvelope(other)).toMatchObject({
      state: "held",
      reason: "identity_mismatch",
    });
    const owner = fixture();
    owner.own.ownerId = "other";
    expect(prepareReplyEnvelope(owner)).toMatchObject({ state: "held" });
  });

  it("supports a second account only with its own matching verified identity", () => {
    const input = fixture();
    input.parent.accountId = input.draft.accountId = "work";
    if (input.identity.state !== "verified") throw new Error("Missing fixture");
    input.identity.accountId = "work";
    input.identity.address = "work@example.com";
    input.parent.replyTo = { state: "absent", addresses: [] };
    expect(prepareReplyEnvelope(input)).toMatchObject({
      state: "review",
      preview: {
        snapshot: { accountId: "work", to: ["sender@example.com", "friend@example.com"] },
      },
    });
    input.edited = { to: ["bad\r\nBcc: injected"], cc: [], bcc: [] };
    expect(prepareReplyEnvelope(input)).toMatchObject({
      state: "held",
      reason: "invalid_recipient",
    });
  });
  it("integrates human Reply all approval with pickup and rechecks alias/grant evidence", async () => {
    for (const change of ["none", "alias", "grant"] as const) {
      const input = fixture();
      const a = approval(input);
      const accepted = await a.confirm();
      if (accepted.state !== "confirmed") throw new Error("Missing approved reply");
      let record: MailDeliveryRecord | null = {
        confirmation: accepted.confirmation,
        state: "confirmed",
      };
      if (input.identity.state !== "verified") throw new Error("Missing identity");
      if (change === "alias") input.identity.aliasRevision = "changed";
      if (change === "grant") input.identity.authorityRevision = "changed";
      const snapshot = accepted.confirmation.snapshot;
      const port: MailDeliveryPort = {
        transact: async (_owner, _id, operation) => {
          const next = operation(record, {
            now: 100,
            identity: input.identity,
            parentAccessible: true,
            draft: { ...input.draft, to: snapshot.to, cc: snapshot.cc, bcc: snapshot.bcc },
          });
          record = next.record;
          return next.result;
        },
      };
      const picked = await pickupMailDelivery(port, {
        ownerId: "owner",
        confirmationId: "confirmation",
        claimId: "pickup",
      });
      if (change === "none") {
        expect(picked).toMatchObject({
          state: "submitted",
          confirmation: {
            snapshot: {
              to: ["reply@example.com", "friend@example.com"],
              cc: ["cc@example.com"],
              bcc: [],
            },
          },
        });
        expect(
          await pickupMailDelivery(port, {
            ownerId: "owner",
            confirmationId: "confirmation",
            claimId: "again",
          }),
        ).toEqual({ state: "unavailable" });
      } else expect(picked).toEqual({ state: "held", reason: "stale" });
    }
  });
});
