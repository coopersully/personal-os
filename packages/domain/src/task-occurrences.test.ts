import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type PendingDueAlert, rehearseTaskOccurrences } from "./task-occurrences.js";

type Input = Parameters<typeof rehearseTaskOccurrences>[0];
const sha256 = (message: string) => createHash("sha256").update(message).digest("hex");
const serverUrl = "https://api.example.com";
const occurrenceId = "4240f503-d5b3-4f99-90c1-f4e8010da345";
// apps/mobile/src/features/notifications/plan.test.ts — changed dates and old-owner schedules.
const owner = "owner";
const firstDue = "2026-11-06T13:00:00Z";
const nextDue = "2026-11-06T15:00:00Z";
const task = { serverUrl, owner, kind: "task", id: "a", revision: 2 } as const;
const binding = { userId: owner, taskId: task.id, taskRevision: 1, occurrenceId };
const source = { ...task, binding };
const row = { ...task, dueAt: nextDue, state: "open", eligible: true } as const;
const old = {
  serverUrl,
  owner,
  kind: "task",
  id: "a",
  device: "ios",
  identifier: "personal-os.due.owner.task.a",
  dueAt: firstDue,
} as const;
const ios: Input = {
  serverUrl,
  owner,
  device: "ios",
  now: Date.parse("2026-11-06T12:00:00Z"),
  scopes: ["tasks:read", "reminders:read"],
  authorized: [source],
  snapshots: [row],
  pending: [old],
  sha256,
};
const updatedAt = "2026-11-06T11:59:00Z";
const reminder = { serverUrl, owner, kind: "reminder", id: "a", revision: updatedAt } as const;
const reminderRow = { ...reminder, state: "open", dueAt: nextDue, eligible: true } as const;
const reminderAlert = {
  ...old,
  kind: "reminder",
  identifier: "personal-os.due.owner.reminder.a",
  dueAt: nextDue,
} as const;

function plan(input: Input) {
  const result = rehearseTaskOccurrences(input);
  expect(result.unresolved).toEqual([]);
  const [only] = result.plans;
  if (!only || result.plans.length !== 1)
    throw new Error("Expected exactly one resolved occurrence.");
  return only;
}

describe("mixed-client occurrence rehearsal", () => {
  it("replaces the iPhone request in place and keeps its C1 occurrence across move, completion and reopen", () => {
    const moved = plan(ios);
    expect(moved).toMatchObject({
      occurrenceId,
      cancel: [old.identifier],
      schedule: { ...old, dueAt: nextDue, occurrenceId, revision: 2 },
    });
    if (!moved.schedule) throw new Error("Missing replacement");
    const refreshed = { ...ios, pending: [moved.schedule] };
    expect(plan(refreshed)).toMatchObject({ cancel: [], schedule: null });
    const completed = { ...row, state: "completed" as const, revision: 3 };
    const closed = plan({
      ...refreshed,
      authorized: [{ ...source, revision: 3 }],
      snapshots: [completed, row],
    });
    expect(closed).toMatchObject({ occurrenceId, cancel: [old.identifier], schedule: null });
    const reopened = { ...row, revision: 4 };
    const current = {
      ...ios,
      pending: [],
      authorized: [{ ...source, revision: 4 }],
      snapshots: [reopened, completed],
    };
    expect(plan(current)).toMatchObject({
      occurrenceId,
      cancel: [],
      schedule: { identifier: old.identifier, revision: 4 },
    });
    expect(plan({ ...current, snapshots: [completed, reopened] })).toEqual(plan(current));
  });

  it("reconciles the native Mac fixture with its exact time-based request IDs", () => {
    // NativeTests.swift testIdentityAndOccurrenceChangeRequestID, Models.swift nativeDigest.
    const mac = { serverUrl, owner: "a", kind: "task", id: "t", revision: 1 } as const;
    const pending: PendingDueAlert = {
      ...mac,
      device: "mac",
      dueAt: "2026-09-08T17:00:00Z",
      identifier: "personal-os.1996f03c1222fa81263a0f5d7741dfb9aa5e4a24ff3c26d4324be1098c584d76",
    };
    const next = { ...row, ...mac, dueAt: "2026-09-08T18:00:00Z", revision: 2 };
    const input: Input = {
      ...ios,
      device: "mac",
      owner: "a",
      now: Date.parse("2026-09-08T16:00:00Z"),
      authorized: [{ ...mac, revision: 2, binding: "local" }],
      snapshots: [next],
      pending: [
        pending,
        { ...pending, identifier: `${pending.identifier}.snooze` },
        { ...pending, identifier: "nohmi.notification-test" },
      ],
    };
    const moved = plan(input);
    expect(moved).toMatchObject({
      occurrenceId: "task:t",
      cancel: [pending.identifier],
      schedule: {
        identifier: "personal-os.f2b13cbe0c82c6e97cae45f2f9f7ef4d7fbae119ba895bb388e3b4d977b653f7",
        dueAt: next.dueAt,
      },
    });
    if (!moved.schedule) throw new Error("Missing replacement");
    expect(plan({ ...input, pending: [pending, moved.schedule, pending] })).toMatchObject({
      cancel: [pending.identifier],
      schedule: null,
    });
    expect(plan({ ...input, pending: [moved.schedule] })).toMatchObject({
      cancel: [],
      schedule: null,
    });
    const legacy = {
      ...moved.schedule,
      identifier: moved.schedule.identifier.replace("personal-os.", "previous."),
    };
    expect(plan({ ...input, pending: [legacy] })).toMatchObject({ cancel: [], schedule: null });
    expect(plan({ ...input, pending: [legacy, moved.schedule] })).toMatchObject({
      cancel: [legacy.identifier],
      schedule: null,
    });
    expect(
      rehearseTaskOccurrences({ ...input, pending: [{ ...pending, activeReminder: true }] }).plans,
    ).toEqual([]);
  });

  it("leaves standalone Reminder alerts intact, even with the same ID and due time", () => {
    const result = rehearseTaskOccurrences({
      ...ios,
      authorized: [source, reminder],
      snapshots: [row, reminderRow],
      pending: [reminderAlert],
    });
    expect(result.unresolved).toEqual([{ kind: "reminder", id: "a", reason: "unmapped" }]);
    expect(result.plans).toMatchObject([{ cancel: [], reminders: [], schedule: { kind: "task" } }]);
    expect(
      rehearseTaskOccurrences({
        ...ios,
        authorized: [reminder],
        snapshots: [reminderRow],
        pending: [reminderAlert],
      }).plans,
    ).toEqual([]);
  });

  it("deduplicates an explicitly mapped reminder only with both current source scopes", () => {
    const mapped = {
      ...reminder,
      verifiedTarget: { owner, taskId: "a", taskRevision: 2, updatedAt },
    };
    const input = {
      ...ios,
      authorized: [mapped, source],
      snapshots: [row, reminderRow],
      pending: [reminderAlert, { ...old, dueAt: nextDue }],
    };
    expect(plan(input)).toMatchObject({
      cancel: [reminderAlert.identifier],
      schedule: null,
      reminders: [{ id: "a", updatedAt }],
    });
    expect(plan({ ...input, scopes: ["tasks:read"] })).toMatchObject({
      cancel: [],
      schedule: null,
      reminders: [],
    });
    const partial = rehearseTaskOccurrences({ ...input, scopes: ["reminders:read"] });
    expect(partial.plans).toEqual([]);
    expect(partial.unresolved[0]?.reason).toBe("unmapped");
    const stale = { ...mapped, verifiedTarget: { ...mapped.verifiedTarget, taskRevision: 1 } };
    expect(rehearseTaskOccurrences({ ...input, authorized: [stale, source] }).plans).toEqual([]);
  });

  it.each(["ios", "mac"] as const)(
    "withholds only a replacement for an inaccessible pending alias on %s",
    (device) => {
      const mapped = {
        ...reminder,
        id: "private-id",
        verifiedTarget: { owner, taskId: "a", taskRevision: 2, updatedAt },
      };
      const identifier =
        device === "ios"
          ? "personal-os.due.owner.reminder.private-id"
          : `personal-os.${sha256([`${serverUrl}|${owner}`, "reminder", mapped.id, nextDue].join("\0"))}`;
      const other = { ...source, id: "b", binding: "local" as const };
      const input: Input = {
        ...ios,
        device,
        scopes: ["tasks:read"],
        authorized: [mapped, source, other],
        snapshots: [row, { ...row, id: "b" }],
        pending: [{ ...reminderAlert, device, id: mapped.id, identifier }],
      };
      const result = rehearseTaskOccurrences(input);
      expect(result.unresolved).toEqual([{ kind: "task", id: "a", reason: "ambiguous" }]);
      expect(result.plans).toMatchObject([
        { taskId: "b", schedule: { id: "b" }, cancel: [], reminders: [] },
      ]);
      expect(JSON.stringify(result)).not.toContain(mapped.id);
      expect(JSON.stringify(result)).not.toContain(identifier);
      const outside = { ...mapped, owner: "other" };
      expect(
        rehearseTaskOccurrences({ ...input, authorized: [outside, source] }).plans[0]?.schedule?.id,
      ).toBe("a");
    },
  );

  it("defers Mac grace periods and quiet-hour delivery without replaying late iPhone alerts", () => {
    const dueAt = "2026-09-09T03:00:00Z";
    const due = Date.parse(dueAt);
    // NativeTests.swift testQuietHoursCrossMidnightAndDST and Notifications.swift userInfo.
    const delayed = {
      ...old,
      device: "mac" as const,
      dueAt,
      identifier: `personal-os.${sha256([`${serverUrl}|${owner}`, "task", row.id, dueAt].join("\0"))}`,
      fireAt: Date.parse("2026-09-09T11:00:00Z") / 1000,
    };
    const mac: Input = {
      ...ios,
      device: "mac",
      snapshots: [{ ...row, dueAt }],
      pending: [delayed],
    };
    for (const now of [due, due + 60_000, due + 3_600_000]) {
      expect(rehearseTaskOccurrences({ ...mac, now })).toEqual({
        plans: [],
        unresolved: [{ kind: "task", id: "a", reason: "native_timing" }],
      });
      expect(
        plan({ ...ios, now, snapshots: mac.snapshots, pending: [{ ...old, dueAt }] }),
      ).toMatchObject({ cancel: [old.identifier], schedule: null });
    }
    expect(
      rehearseTaskOccurrences({ ...mac, now: due + 60_000, pending: [] }).unresolved[0]?.reason,
    ).toBe("native_timing");
    expect(plan({ ...mac, now: due + 60_001, pending: [] })).toMatchObject({
      schedule: null,
      cancel: [],
    });
    expect(
      plan({ ...mac, now: due + 3_600_000, snapshots: [{ ...row, dueAt, state: "completed" }] }),
    ).toMatchObject({ schedule: null, cancel: [delayed.identifier] });
  });

  it("withholds the entire mapped occurrence if a legacy reminder is stale or ambiguous", () => {
    const mapped = {
      ...reminder,
      verifiedTarget: { owner, taskId: "a", taskRevision: 2, updatedAt },
    };
    const input: Input = {
      ...ios,
      authorized: [mapped, source],
      snapshots: [row, reminderRow],
      pending: [reminderAlert],
    };
    const second = { ...source, id: "b", binding: { ...binding, taskId: "b" } };
    const conflicting = { ...mapped, verifiedTarget: { ...mapped.verifiedTarget, taskId: "b" } };
    for (const extra of [
      { snapshots: [row, { ...reminderRow, dueAt: firstDue }] },
      {
        authorized: [
          { ...mapped, verifiedTarget: { ...mapped.verifiedTarget, taskRevision: 1 } },
          source,
        ],
      },
      { authorized: [mapped, source, source] },
      { authorized: [mapped, source, second], snapshots: [row, reminderRow, { ...row, id: "b" }] },
      {
        authorized: [source, mapped, { ...second, binding: "local" as const }, conflicting],
        snapshots: [row, reminderRow, { ...row, id: "b" }],
      },
      { pending: [{ ...reminderAlert, revision: "2026-11-06T12:00:00Z" }] },
    ]) {
      const batch = { ...input, ...extra };
      const result = rehearseTaskOccurrences(batch);
      expect(result.plans).toEqual([]);
      const sources = batch.authorized.map((r) => `${r.kind}:${r.id}`);
      expect(result.unresolved.map((r) => `${r.kind}:${r.id}`).sort()).toEqual(
        [...new Set(sources)].sort(),
      );
      expect(
        rehearseTaskOccurrences({ ...batch, authorized: [...batch.authorized].reverse() }),
      ).toEqual(result);
    }
  });

  it("ignores foreign owners, origins, devices, scopes and unrelated identifiers", () => {
    const outside = [
      { ...old, owner: "other" },
      { ...old, serverUrl: "https://elsewhere.example" },
      { ...old, device: "mac" as const },
      { ...old, identifier: "other-feature" },
    ];
    expect(
      plan({ ...ios, pending: outside, snapshots: [{ ...row, state: "deleted" }] }),
    ).toMatchObject({ cancel: [], schedule: null });
    for (const authorized of [
      [{ ...source, owner: "other" }],
      [{ ...source, serverUrl: "https://elsewhere.example" }],
    ]) {
      expect(rehearseTaskOccurrences({ ...ios, authorized })).toEqual({
        plans: [],
        unresolved: [],
      });
    }
    expect(rehearseTaskOccurrences({ ...ios, scopes: [] })).toEqual({ plans: [], unresolved: [] });
    expect(rehearseTaskOccurrences({ ...ios, pending: outside }).plans).toEqual([]);
  });

  it("never invents an alert from private reservations, denied or past times", () => {
    const reserved = { ...row, dueAt: null, scheduledAt: nextDue };
    for (const snapshot of [
      reserved,
      { ...row, eligible: false },
      { ...row, dueAt: "2026-11-06T11:00:00Z" },
      { ...row, state: "cancelled" as const },
    ]) {
      expect(plan({ ...ios, snapshots: [snapshot] })).toMatchObject({
        cancel: [old.identifier],
        schedule: null,
      });
    }
  });

  it("refuses mismatched source bindings, incomplete snapshots and newer pending revisions", () => {
    const bad: Partial<Input>[] = [
      { snapshots: [] },
      { snapshots: [{ ...row, revision: 1 }] },
      { snapshots: [{ ...row, revision: 3 }] },
      { snapshots: [row, { ...row, dueAt: firstDue }] },
      { snapshots: [{ ...row, dueAt: "invalid" }] },
      { pending: [{ ...old, revision: 3 }] },
      { pending: [{ ...old, occurrenceId: "different" }] },
      { pending: [old, { ...old, dueAt: nextDue }] },
      { pending: [{ ...old, dueAt: "unknown" }] },
      { pending: [{ ...old, revision: 2 }] },
      ...[
        null,
        { ...binding, userId: "other" },
        { ...binding, taskId: "other" },
        { ...binding, taskRevision: 3 },
        { ...binding, occurrenceId: "invalid" },
      ].map((binding) => ({ authorized: [{ ...source, binding }] })),
    ];
    for (const change of bad) {
      const result = rehearseTaskOccurrences({ ...ios, ...change });
      expect(result.plans).toEqual([]);
      expect(result.unresolved).toHaveLength(1);
    }
  });

  it("rejects partial over-budget inventories before proposing any changes", () => {
    expect(() => rehearseTaskOccurrences({ ...ios, pending: Array(257).fill(old) })).toThrow(
      RangeError,
    );
    expect(() => rehearseTaskOccurrences({ ...ios, now: NaN })).toThrow(RangeError);
  });
});
