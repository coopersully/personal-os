import { describe, expect, it } from "vitest";
import {
  cancelMailDelivery,
  confirmMailDelivery,
  confirmMailSendLater,
  confirmMailSendNow,
  type MailDeliveryDraft,
  type MailDeliveryPort,
  type MailDeliveryRecord,
  pickupMailDelivery,
  previewMailSchedule,
  settleMailDelivery,
} from "./delivery-confirmation.js";

const draft = (): MailDeliveryDraft => ({
  ownerId: "owner",
  accountId: "account",
  draftId: "draft",
  revision: "r1",
  aliasId: "alias",
  aliasRevision: "a1",
  parent: null,
  to: ["to@example.com"],
  cc: [],
  bcc: ["private@example.com"],
  subject: "Scheduled reply",
  bodyText: "Exact body",
  bodyHtml: null,
  files: [],
});
const identity = () => ({
  state: "verified" as const,
  ownerId: "owner",
  accountId: "account",
  aliasId: "alias",
  aliasRevision: "a1",
  address: "owner@example.com",
  authorityRevision: "g1",
  sendingSupported: true,
});
const before = Date.parse("2026-12-20T14:00:00Z"),
  due = Date.parse("2026-12-20T14:30:00Z");
const input = () => ({
  id: "scheduled",
  draft: draft(),
  identity: identity(),
  now: before,
  date: "2026-12-20",
  time: "09:30",
  timeZone: "America/New_York",
  lateToleranceMs: 300_000,
  undoWindowMs: 10_000,
});

function fixture(immediate = false) {
  const values = input();
  const result = immediate
    ? confirmMailSendNow({ ...values, expiresAt: before + 60_000 })
    : confirmMailSendLater(values);
  if (result.state !== "confirmed") throw new Error("Missing confirmation");
  let record: MailDeliveryRecord | null = { state: "confirmed", confirmation: result.confirmation };
  let serverTime = before;
  const editable = new Map<string, unknown>();
  const current = {
    draft: values.draft,
    identity: values.identity,
    parentAccessible: true,
    now: before,
  };
  const port: MailDeliveryPort = {
    transact: async (_owner, _id, operation) => {
      const next = operation(record, { ...current, now: serverTime });
      record = next.record;
      if (record?.state === "cancelled" && record.editableDraft)
        editable.set(
          `${record.editableDraft.ownerId}/${record.editableDraft.accountId}/${record.editableDraft.draftId}`,
          record.editableDraft,
        );
      return next.result;
    },
  };
  return {
    values,
    result,
    port,
    current,
    editable,
    get record() {
      return record;
    },
    clock: (at: number) => {
      serverTime = at;
    },
    pick: () =>
      pickupMailDelivery(port, {
        ownerId: "owner",
        confirmationId: "scheduled",
        claimId: "pickup",
      }),
  };
}

describe("Mail Send later and Undo journeys", () => {
  it("previews local date/time/zone and holds DST gaps, overlaps and invalid dates", () => {
    expect(previewMailSchedule("2026-12-20", "09:30", "America/New_York")).toMatchObject({
      state: "ready",
      instant: "2026-12-20T14:30:00.000Z",
    });
    expect(previewMailSchedule("2026-12-20", "09:30", "Asia/Tokyo")).toMatchObject({
      state: "ready",
      instant: "2026-12-20T00:30:00.000Z",
    });
    expect(previewMailSchedule("2026-03-08", "02:30", "America/New_York")).toMatchObject({
      state: "held",
      reason: "nonexistent_time",
    });
    expect(previewMailSchedule("2026-11-01", "01:30", "America/New_York")).toMatchObject({
      state: "held",
      reason: "ambiguous_time",
    });
    expect(previewMailSchedule("2026-02-30", "09:30", "UTC").state).toBe("held");
  });

  it("does not move a fixed schedule when device clocks change and never releases missed delivery", async () => {
    const f = fixture();
    let deviceClock = before;
    expect(f.result.confirmation.schedule).toMatchObject({
      date: "2026-12-20",
      time: "09:30",
      timeZone: "America/New_York",
    });
    deviceClock += 86_400_000;
    expect(deviceClock).toBeGreaterThan(due);
    expect(await f.pick()).toEqual({ state: "waiting" });
    f.clock(due);
    expect((await f.pick()).state).toBe("submitted");
    expect(await f.pick()).toEqual({ state: "unavailable" });
    const missed = fixture();
    missed.clock(due + 300_000);
    expect(await missed.pick()).toEqual({ state: "held", reason: "expired" });
  });

  it("supports optional short immediate Undo and retains one original editable draft", async () => {
    const f = fixture(true);
    expect(await f.pick()).toEqual({ state: "waiting" });
    expect(await cancelMailDelivery(f.port, "owner", "scheduled")).toEqual({
      state: "cancelled",
      draftId: "draft",
    });
    expect(await cancelMailDelivery(f.port, "owner", "scheduled")).toEqual({
      state: "unavailable",
    });
    expect(f.editable.size).toBe(1);
    expect(f.editable.get("owner/account/draft")).toMatchObject({
      draftId: "draft",
      revision: "r1",
      bodyText: "Exact body",
    });
    expect(await f.pick()).toEqual({ state: "unavailable" });
    const released = fixture(true);
    released.clock(before + 10_000);
    expect((await released.pick()).state).toBe("submitted");
    expect(await cancelMailDelivery(released.port, "owner", "scheduled")).toEqual({
      state: "unavailable",
    });
    expect(
      confirmMailSendNow({ ...input(), undoWindowMs: 10_001, expiresAt: before + 60_000 }).state,
    ).toBe("held");
  });

  it("requires fresh confirmation for changed revision or rescheduling and holds revoked identity", async () => {
    const changed = fixture();
    changed.current.draft.revision = "r2";
    changed.clock(due);
    expect(await changed.pick()).toEqual({ state: "held", reason: "stale" });
    const revoked = fixture();
    Object.assign(revoked.current.identity, { state: "revoked" });
    revoked.clock(due);
    expect(await revoked.pick()).toEqual({ state: "held", reason: "revoked" });
    const cancelled = fixture();
    await cancelMailDelivery(cancelled.port, "owner", "scheduled");
    const revised = confirmMailSendLater({
      ...input(),
      id: "new-confirmation",
      draft: { ...draft(), revision: "r2" },
      time: "10:00",
    });
    expect(revised.state).toBe("confirmed");
    if (revised.state === "confirmed")
      expect(revised.confirmation.contentHash).not.toBe(cancelled.result.confirmation.contentHash);
    expect(await cancelled.pick()).toEqual({ state: "unavailable" });
  });

  it("base confirmation rejects contradictory or extended caller schedule terms", () => {
    const f = fixture();
    const original = f.result.confirmation;
    if (!original.schedule) throw new Error("Missing schedule fixture");
    for (const patch of [
      { timeZone: "Asia/Tokyo" },
      { date: "2026-12-21" },
      { instant: "2026-12-20T14:31:00Z" },
      { lateToleranceMs: 3_600_000 },
    ]) {
      expect(
        confirmMailDelivery({
          ...input(),
          holdUntil: due,
          expiresAt: due + 300_000,
          schedule: { ...original.schedule, ...patch },
        }).state,
      ).toBe("held");
    }
    expect(
      confirmMailDelivery({
        ...input(),
        holdUntil: due,
        expiresAt: due + 600_000,
        schedule: original.schedule,
      }).state,
    ).toBe("held");
    expect(confirmMailSendLater({ ...input(), now: due + 1 }).state).toBe("held");
  });

  it("keeps submitted/uncertain outcomes distinct and reconciles without a second pickup", async () => {
    const f = fixture();
    f.clock(due);
    await f.pick();
    const claim = { ownerId: "owner", confirmationId: "scheduled", claimId: "pickup" };
    expect(f.record?.state).toBe("submitted");
    await settleMailDelivery(f.port, { ...claim, receipt: { state: "unknown" } });
    expect(f.record?.state).toBe("uncertain");
    expect(await f.pick()).toEqual({ state: "unavailable" });
    await settleMailDelivery(f.port, {
      ...claim,
      receipt: { state: "accepted", providerReceipt: "provider-receipt" },
    });
    expect(f.record?.state).toBe("accepted");
    expect(await f.pick()).toEqual({ state: "unavailable" });
  });
});
