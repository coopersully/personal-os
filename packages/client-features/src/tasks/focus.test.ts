import { describe, expect, it } from "vitest";
import {
  advanceTaskFocus,
  startTaskFocus,
  type TaskFocusContext,
  type TaskFocusResult,
} from "./focus.js";

const accountId = "00000000-0000-4000-8000-000000000001";
const taskId = "00000000-0000-4000-8000-000000000002";
const sessionId = "00000000-0000-4000-8000-000000000003";
const otherId = "00000000-0000-4000-8000-000000000004";
const scope = { accountId, origin: "https://example.test" };
const task = Object.freeze({
  id: taskId,
  lifecycle: "open" as const,
  deletedAt: null,
  completedAt: null,
  estimateMinutes: 25,
  title: "Private appointment",
  notes: "Sensitive notes",
  scheduledAt: "2026-12-20T08:00:00Z",
});
const minute = 60_000;
const start = Date.parse("2026-12-18T23:58:00Z");
const at = (minutes: number): TaskFocusContext => ({
  currentScope: scope,
  selection: { scope, task },
  taskId,
  sessionId,
  nowMs: start + minutes * minute,
});
const ok = (result: TaskFocusResult) => {
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const restore = (saved: unknown): unknown => JSON.parse(JSON.stringify(saved));

describe("manual Task focus", () => {
  it("uses the estimate by default, expires once across sleep and never completes the Task", () => {
    const { snapshot } = ok(startTaskFocus(at(0)));
    const expired = ok(advanceTaskFocus(restore(snapshot), at(200)));
    expect(expired.timer).toMatchObject({
      status: "expired",
      phase: "work",
      remainingMs: 0,
      workMs: 25 * minute,
      breakMs: 0,
    });
    expect(ok(advanceTaskFocus(expired.snapshot, at(240))).timer).toEqual(expired.timer);
    expect(advanceTaskFocus(expired.snapshot, at(240), "resume")).toEqual({
      ok: false,
      reason: "invalid-transition",
    });
    const stopped = ok(advanceTaskFocus(expired.snapshot, at(240), "end"));
    expect(stopped.timer).toMatchObject({ status: "ended", workMs: 25 * minute });
    expect(advanceTaskFocus(restore(stopped.snapshot), at(250), "end")).toEqual({
      ok: false,
      reason: "already-ended",
    });
    expect(ok(advanceTaskFocus(stopped.snapshot, at(300))).timer).toEqual(stopped.timer);
    expect(task).toMatchObject({ lifecycle: "open", estimateMinutes: 25 });
  });

  it("starts open with no estimate or by choice and keeps exact elapsed time across midnight", () => {
    const without = { ...at(0), selection: { scope, task: { ...task, estimateMinutes: null } } };
    const selected = ok(startTaskFocus(at(0), { workMinutes: null }));
    expect(startTaskFocus(without)).toEqual(selected);
    const ended = ok(
      advanceTaskFocus(restore(selected.snapshot), { ...at(75), nowMs: at(75).nowMs + 123 }, "end"),
    );
    expect(ended.timer).toMatchObject({
      status: "ended",
      workMs: 75 * minute + 123,
      remainingMs: null,
    });
  });

  it("restores pauses and interruptions without counting either as work or break", () => {
    const initial = ok(startTaskFocus(at(0), { workMinutes: 10, breakMinutes: 3 }));
    const paused = ok(advanceTaskFocus(initial.snapshot, at(4), "pause"));
    const resumed = ok(advanceTaskFocus(restore(paused.snapshot), at(64), "resume"));
    expect(resumed.timer).toMatchObject({
      workMs: 4 * minute,
      remainingMs: 6 * minute,
      pausedMs: 60 * minute,
    });
    const expired = ok(advanceTaskFocus(resumed.snapshot, at(75)));
    expect(expired.timer).toMatchObject({ status: "expired", workMs: 10 * minute, breakMs: 0 });
    const resting = ok(advanceTaskFocus(expired.snapshot, at(75), "start-break"));
    const interrupted = ok(advanceTaskFocus(resting.snapshot, at(76), "interrupt"));
    const back = ok(advanceTaskFocus(restore(interrupted.snapshot), at(84), "resume"));
    expect(back.timer).toMatchObject({
      phase: "break",
      remainingMs: 2 * minute,
      interruptedMs: 8 * minute,
    });
    const next = ok(advanceTaskFocus(back.snapshot, at(90), "start-work"));
    expect(next.timer).toMatchObject({
      phase: "work",
      remainingMs: 10 * minute,
      breakMs: 3 * minute,
    });
    const result = ok(advanceTaskFocus(next.snapshot, at(92), "end"));
    expect(result.timer).toMatchObject({
      workMs: 12 * minute,
      breakMs: 3 * minute,
      pausedMs: 60 * minute,
      interruptedMs: 8 * minute,
    });
  });

  it("stops at an authoritative completion even if the returning client acted offline", () => {
    const { snapshot } = ok(startTaskFocus(at(0)));
    const paused = ok(advanceTaskFocus(snapshot, at(6), "pause"));
    const resumed = ok(advanceTaskFocus(paused.snapshot, at(9), "resume"));
    const completed = {
      ...task,
      lifecycle: "completed" as const,
      completedAt: new Date(at(4).nowMs).toISOString(),
    };
    const context = { ...at(30), selection: { scope, task: completed } };
    expect(startTaskFocus(context)).toEqual({ ok: false, reason: "unavailable" });
    const stopped = ok(advanceTaskFocus(restore(resumed.snapshot), context, "end"));
    expect(stopped.timer).toMatchObject({
      status: "completed-elsewhere",
      workMs: 4 * minute,
      pausedMs: 0,
    });
    expect(advanceTaskFocus(stopped.snapshot, at(45), "resume")).toEqual({
      ok: false,
      reason: "already-ended",
    });
    expect(ok(advanceTaskFocus(stopped.snapshot, at(45))).timer).toEqual(stopped.timer);
  });

  it.each([
    { stop: 10, completion: 4, status: "completed-elsewhere" },
    { stop: 4, completion: 10, status: "ended" },
    { stop: 4, completion: 4, status: "ended" },
  ])(
    "keeps the earliest end across restores with stop at $stop and completion at $completion",
    ({ stop, completion, status }) => {
      const { snapshot } = ok(startTaskFocus(at(0)));
      const local = ok(advanceTaskFocus(snapshot, at(stop), "end"));
      const completed = {
        ...task,
        lifecycle: "completed" as const,
        completedAt: new Date(at(completion).nowMs).toISOString(),
      };
      const context = { ...at(15), selection: { scope, task: completed } };
      const restored = ok(advanceTaskFocus(restore(local.snapshot), context));
      expect(restored.timer).toMatchObject({ status, workMs: 4 * minute });
      expect(restored.snapshot.events).toEqual([
        { kind: status === "ended" ? "end" : status, atMs: at(4).nowMs },
      ]);
      const later = { ...context, nowMs: at(50).nowMs };
      expect(advanceTaskFocus(restore(restored.snapshot), later)).toEqual(restored);
      for (const saved of [local.snapshot, restored.snapshot]) {
        expect(advanceTaskFocus(saved, later, "end")).toEqual({
          ok: false,
          reason: "already-ended",
        });
      }
    },
  );

  it("requires the authorized selection and original account, server, task and session", () => {
    const { snapshot } = ok(startTaskFocus(at(0)));
    const denied = { ok: false, reason: "unavailable" };
    for (const change of [
      { currentScope: null },
      { selection: null },
      { taskId: otherId },
      { currentScope: { ...scope, accountId: otherId } },
      { currentScope: { ...scope, origin: "https://another.example" } },
      { selection: { scope, task: { ...task, lifecycle: "cancelled" as const } } },
      { selection: { scope, task: { ...task, deletedAt: new Date(start).toISOString() } } },
    ]) {
      const context = { ...at(2), ...change };
      expect(startTaskFocus(context)).toEqual(denied);
      expect(advanceTaskFocus(snapshot, context, "end")).toEqual(denied);
    }
    for (const change of [
      { sessionId: otherId },
      { accountId: otherId },
      { origin: "https://another.example" },
      { taskId: otherId },
    ])
      expect(advanceTaskFocus({ ...snapshot, ...change }, at(2))).toEqual(denied);
  });

  it("keeps private task details, credentials and unrecognized fields out of saved state", () => {
    const { snapshot } = ok(startTaskFocus(at(0)));
    expect(snapshot).toEqual({
      version: 1,
      ...scope,
      sessionId,
      taskId,
      startedAtMs: start,
      workMinutes: 25,
      breakMinutes: null,
      events: [],
    });
    const restored = ok(
      advanceTaskFocus(
        {
          ...snapshot,
          notes: task.notes,
          events: [{ kind: "pause", atMs: start, title: task.title }],
        },
        at(1),
      ),
    );
    expect(restored.snapshot).toEqual({ ...snapshot, events: [{ kind: "pause", atMs: start }] });
    for (const origin of [
      "not a URL",
      "https://user:pass@example.test",
      "https://example.test/?token=secret",
    ]) {
      const bad = { accountId, origin };
      expect(
        startTaskFocus({ ...at(0), currentScope: bad, selection: { scope: bad, task } }).ok,
      ).toBe(false);
    }
  });

  it("refuses invalid intervals, impossible actions and corrupt or out-of-order snapshots", () => {
    const { snapshot } = ok(startTaskFocus(at(0)));
    for (const minutes of [
      0,
      -1,
      0.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.MAX_SAFE_INTEGER,
    ]) {
      expect(startTaskFocus(at(0), { workMinutes: minutes }).ok).toBe(false);
      expect(startTaskFocus(at(0), { breakMinutes: minutes }).ok).toBe(false);
    }
    for (const command of ["start-break", "start-work", "resume"] as const) {
      expect(advanceTaskFocus(snapshot, at(1), command)).toEqual({
        ok: false,
        reason: "invalid-transition",
      });
    }
    for (const events of [
      null,
      [null],
      [{ kind: "invalid", atMs: start }],
      [{ kind: "resume", atMs: start }],
      [{ kind: "pause", atMs: start - 1 }],
      [{ kind: "pause", atMs: at(10).nowMs }],
      [
        { kind: "end", atMs: start },
        { kind: "end", atMs: start },
      ],
      [
        { kind: "pause", atMs: at(2).nowMs },
        { kind: "resume", atMs: start },
      ],
    ])
      expect(advanceTaskFocus({ ...snapshot, events }, at(5))).toEqual({
        ok: false,
        reason: "invalid",
      });
    for (const saved of [null, "invalid", { ...snapshot, version: 2 }]) {
      expect(advanceTaskFocus(saved, at(1)).ok).toBe(false);
    }
    expect(advanceTaskFocus(snapshot, at(-1))).toEqual({ ok: false, reason: "invalid" });
  });
});
