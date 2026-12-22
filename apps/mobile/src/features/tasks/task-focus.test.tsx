// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type { Task } from "@personal-os/domain";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { formatFocusClock } from "./clock";
import {
  FOCUS_INTERVAL_PLAN,
  focusStorageKey,
  taskFocusPlanOptions,
  useTaskFocus,
} from "./task-focus";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

type Action = { label: string; onClick: () => void };
type ToastOptions = { id?: string; description?: string; action?: Action };
const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  now: 1_000_000,
  uuid: 0,
  toast: {
    loading: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    info: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    dismiss: vi.fn(),
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-crypto", () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++h.uuid).padStart(12, "0")}`,
}));
vi.mock("./focus-storage", () => ({
  getItemAsync: vi.fn(async (key: string) => h.store.get(key) ?? null),
  setItemAsync: vi.fn(async (key: string, value: string) => void h.store.set(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => void h.store.delete(key)),
}));

const accountId = "00000000-0000-4000-8000-0000000000aa";
const scope = { accountId, origin: "https://api.example.test" };
const taskId = "00000000-0000-4000-8000-000000000146";
const otherId = "00000000-0000-4000-8000-000000000147";
const key = focusStorageKey(accountId);
const minute = 60_000;

function task(overrides: Partial<Task> = {}) {
  return {
    id: taskId,
    lifecycle: "open",
    deletedAt: null,
    completedAt: null,
    estimateMinutes: 30,
    revision: 4,
    ...overrides,
  } as Task;
}

function setup(initial: Task = task(), current: () => typeof scope | null = () => scope) {
  const updateEstimate = vi.fn(async (current: Task, minutes: number) => ({
    ...current,
    estimateMinutes: minutes,
    revision: current.revision + 1,
  }));
  const onTaskUpdated = vi.fn();
  const view = renderHook(
    ({ value }: { value: Task }) =>
      useTaskFocus({
        task: value,
        scope,
        currentScope: current,
        updateEstimate: updateEstimate as never,
        onTaskUpdated,
        now: () => h.now,
      }),
    { initialProps: { value: initial } },
  );
  return { ...view, updateEstimate, onTaskUpdated };
}

beforeEach(() => {
  h.store.clear();
  h.now = 1_000_000;
  h.uuid = 0;
  for (const fn of Object.values(h.toast)) fn.mockClear();
});
afterEach(cleanup);

it("offers the estimate first, then intervals and an open session", () => {
  expect(taskFocusPlanOptions(40).map((option) => option.label)).toEqual([
    "40 min, your estimate",
    "25 min with 5 min breaks",
    "No timer",
  ]);
  expect(taskFocusPlanOptions(null).map((option) => option.id)).toEqual(["intervals", "open"]);
  expect(formatFocusClock(65_000)).toBe("1:05");
  expect(formatFocusClock(3_725_000)).toBe("1:02:05");
});

it("saves only transitions and restores the session after a restart", async () => {
  const first = setup();
  await waitFor(() => expect(first.result.current.loading).toBe(false));
  act(() => first.result.current.start({ workMinutes: 30 }));
  expect(first.result.current.timer?.remainingMs).toBe(30 * minute);
  h.now += 10 * minute;
  act(() => first.result.current.command("pause"));
  await waitFor(() => expect(h.store.get(key)).toContain('"pause"'));
  const saved = JSON.parse(h.store.get(key) as string);
  expect(Object.keys(saved).sort()).toEqual(
    [
      "accountId",
      "breakMinutes",
      "events",
      "origin",
      "sessionId",
      "startedAtMs",
      "taskId",
      "version",
      "workMinutes",
    ].sort(),
  );
  first.unmount();

  // Asleep for an hour while paused: the work budget is unchanged.
  h.now += 60 * minute;
  const second = setup();
  await waitFor(() => expect(second.result.current.timer?.status).toBe("paused"));
  expect(second.result.current.timer?.remainingMs).toBe(20 * minute);
  expect(second.result.current.timer?.pausedMs).toBe(60 * minute);
});

it("lets an expired timer end without completing the task", async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  act(() => view.result.current.start({ workMinutes: 30 }));
  h.now += 45 * minute;
  view.rerender({ value: task() });
  expect(view.result.current.timer?.status).toBe("expired");
  expect(view.result.current.timer?.workMs).toBe(30 * minute);
  act(() => view.result.current.command("end"));
  expect(view.result.current.timer).toBeNull();
  await waitFor(() => expect(h.store.has(key)).toBe(false));
  // Worked exactly the estimate: nothing to ask, and the task stays open.
  expect(h.toast.success).toHaveBeenCalledWith("Focus ended", {
    description: "You worked 30 min. The task is still open.",
  });
  expect(view.updateEstimate).not.toHaveBeenCalled();
});

it("asks before writing a new estimate and binds it to the task revision", async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  act(() => view.result.current.start({ workMinutes: null }));
  h.now += 42 * minute;
  act(() => view.result.current.command("end"));
  expect(view.updateEstimate).not.toHaveBeenCalled();
  const options = h.toast.success.mock.calls.at(-1)?.[1];
  expect(options?.description).toBe("You worked 42 min. The task is still open.");
  expect(options?.action?.label).toBe("Set estimate to 42 min");

  await act(async () => options?.action?.onClick());
  expect(view.updateEstimate).toHaveBeenCalledWith(expect.objectContaining({ revision: 4 }), 42);
  expect(view.onTaskUpdated).toHaveBeenCalledWith(
    expect.objectContaining({ estimateMinutes: 42, revision: 5 }),
  );
  expect(h.toast.success).toHaveBeenLastCalledWith("Update estimate", {
    id: "toast-1",
    description: "Estimate is now 42 min.",
  });
});

it("reports a changed task instead of overwriting its estimate", async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  view.updateEstimate.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "Changed" }),
  );
  act(() => view.result.current.start({ workMinutes: null }));
  h.now += 12 * minute;
  act(() => view.result.current.command("end"));
  await act(async () => h.toast.success.mock.calls.at(-1)?.[1]?.action?.onClick());
  expect(view.onTaskUpdated).not.toHaveBeenCalled();
  expect(h.toast.error).toHaveBeenLastCalledWith("Update estimate", {
    id: "toast-1",
    description: "This task changed. Your estimate was not updated.",
  });
});

it("ignores a second close and keeps pause, interruption and breaks apart", async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  act(() => view.result.current.start(FOCUS_INTERVAL_PLAN));
  h.now += 5 * minute;
  act(() => view.result.current.command("interrupt"));
  h.now += 3 * minute;
  act(() => view.result.current.command("resume"));
  h.now += 20 * minute;
  view.rerender({ value: task() });
  expect(view.result.current.timer).toMatchObject({
    status: "expired",
    workMs: 25 * minute,
    interruptedMs: 3 * minute,
  });
  act(() => view.result.current.command("start-break"));
  expect(view.result.current.timer).toMatchObject({ phase: "break", remainingMs: 5 * minute });
  act(() => view.result.current.command("end"));
  act(() => view.result.current.command("end"));
  expect(h.toast.success).toHaveBeenCalledTimes(1);
});

it("ends quietly when the task is completed on another device", async () => {
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  act(() => view.result.current.start({ workMinutes: 30 }));
  h.now += 8 * minute;
  view.rerender({
    value: task({ lifecycle: "completed", completedAt: new Date(h.now).toISOString() }),
  });
  expect(view.result.current.timer).toBeNull();
  await waitFor(() => expect(h.store.has(key)).toBe(false));
  expect(h.toast.info).toHaveBeenCalledWith("Focus ended", {
    description: "This task was completed.",
  });
  expect(view.updateEstimate).not.toHaveBeenCalled();
});

it("keeps another task's session and another account's session out of this task", async () => {
  h.store.set(
    key,
    JSON.stringify({
      version: 1,
      sessionId: "00000000-0000-4000-8000-000000000999",
      accountId,
      origin: scope.origin,
      taskId: otherId,
      startedAtMs: h.now - minute,
      workMinutes: null,
      breakMinutes: null,
      events: [],
    }),
  );
  const view = setup();
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  expect(view.result.current.otherTaskInFocus).toBe(true);
  expect(view.result.current.timer).toBeNull();
  view.unmount();

  // A different signed-in account never starts against the stale scope.
  const signedOut = setup(task(), () => null);
  await waitFor(() => expect(signedOut.result.current.loading).toBe(false));
  act(() => signedOut.result.current.start({ workMinutes: 30 }));
  expect(signedOut.result.current.timer).toBeNull();
  expect(h.toast.error).toHaveBeenCalledWith("Focus not started", {
    description: "This task can't be focused on right now.",
  });
});
