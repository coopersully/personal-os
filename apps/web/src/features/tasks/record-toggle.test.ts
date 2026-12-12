// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useTaskOrReminderToggle } from "./record-toggle";

const h = vi.hoisted(() => ({
  getTask: vi.fn(),
  isCurrent: vi.fn(() => true),
  complete: vi.fn(),
  reopen: vi.fn(),
  setCompleted: vi.fn(),
  completionOptions: [] as unknown[],
  toast: { error: vi.fn() },
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("../../api", () => ({ api: { getTask: h.getTask } }));
vi.mock("./task-completion", () => ({
  useTaskCompletion: (options: unknown) => {
    h.completionOptions.push(options);
    return { isCurrent: h.isCurrent, complete: h.complete, reopen: h.reopen, pending: false };
  },
}));
vi.mock("../reminders/reminder-completion", () => ({
  useReminderCompletion: () => ({ setCompleted: h.setCompleted, pending: false }),
}));

const recordId = "00000000-0000-4000-8000-000000000146";
const task = { id: recordId, revision: 5, lifecycle: "completed" };

beforeEach(() => {
  vi.clearAllMocks();
  h.completionOptions.length = 0;
  h.getTask.mockResolvedValue(task);
  h.complete.mockResolvedValue({ kind: "completed", task: { ...task, revision: 6 } });
  h.reopen.mockResolvedValue(true);
  h.setCompleted.mockResolvedValue(true);
});

it("completes a task through the completion contract with Undo on the fresh revision", async () => {
  const { result } = renderHook(() => useTaskOrReminderToggle());
  expect(h.completionOptions[0]).toEqual({ offerUndo: true });
  await act(async () => {
    expect(await result.current.toggle({ kind: "task", recordId, done: true })).toBe(true);
  });
  expect(h.getTask).toHaveBeenCalledWith(recordId);
  expect(h.complete).toHaveBeenCalledWith(task);
  expect(h.reopen).not.toHaveBeenCalled();
  expect(h.setCompleted).not.toHaveBeenCalled();
});

it("reports a completion that did not apply as not applied", async () => {
  h.complete.mockResolvedValue({ kind: "not_applied", task });
  const { result } = renderHook(() => useTaskOrReminderToggle());
  await act(async () => {
    expect(await result.current.toggle({ kind: "task", recordId, done: true })).toBe(false);
  });
});

it("reopens an unchecked task at its fresh revision with a ten-second Undo", async () => {
  const { result } = renderHook(() => useTaskOrReminderToggle());
  await act(async () => {
    expect(await result.current.toggle({ kind: "task", recordId, done: false })).toBe(true);
  });
  expect(h.reopen).toHaveBeenCalledExactlyOnceWith(task, { offerUndo: true });
  expect(h.complete).not.toHaveBeenCalled();
});

it("routes reminders to the Reminders completion hook without reading a task", async () => {
  const { result } = renderHook(() => useTaskOrReminderToggle());
  await act(async () => {
    expect(await result.current.toggle({ kind: "reminder", recordId, done: true })).toBe(true);
  });
  await act(async () => {
    await result.current.toggle({ kind: "reminder", recordId, done: false });
  });
  expect(h.setCompleted).toHaveBeenNthCalledWith(1, recordId, true);
  expect(h.setCompleted).toHaveBeenNthCalledWith(2, recordId, false);
  expect(h.getTask).not.toHaveBeenCalled();
  expect(h.complete).not.toHaveBeenCalled();
  expect(h.reopen).not.toHaveBeenCalled();
});

it("raises one Sonner error and writes nothing when the task cannot be read", async () => {
  h.getTask.mockRejectedValue(new TypeError("Failed to fetch"));
  const { result } = renderHook(() => useTaskOrReminderToggle());
  await act(async () => {
    expect(await result.current.toggle({ kind: "task", recordId, done: false })).toBe(false);
  });
  expect(h.toast.error).toHaveBeenCalledOnce();
  expect(h.reopen).not.toHaveBeenCalled();
  expect(h.complete).not.toHaveBeenCalled();
});

it("ignores a second toggle while the first is in flight, then accepts the next one", async () => {
  let release: (value: typeof task) => void = () => {};
  h.getTask.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  const { result } = renderHook(() => useTaskOrReminderToggle());
  let first: Promise<boolean> = Promise.resolve(false);
  act(() => {
    first = result.current.toggle({ kind: "task", recordId, done: true });
  });
  expect(result.current.pending).toBe(true);
  await act(async () => {
    expect(await result.current.toggle({ kind: "reminder", recordId, done: true })).toBe(false);
  });
  expect(h.setCompleted).not.toHaveBeenCalled();
  await act(async () => {
    release(task);
    expect(await first).toBe(true);
  });
  expect(result.current.pending).toBe(false);
  expect(h.complete).toHaveBeenCalledOnce();
  await act(async () => {
    expect(await result.current.toggle({ kind: "reminder", recordId, done: true })).toBe(true);
  });
  expect(h.setCompleted).toHaveBeenCalledOnce();
});

it("ignores a retained toggle after sign-out before reading the task", async () => {
  const { result } = renderHook(() => useTaskOrReminderToggle());
  h.isCurrent.mockReturnValueOnce(false);
  await act(async () => {
    expect(await result.current.toggle({ kind: "task", recordId, done: true })).toBe(false);
  });
  expect(h.getTask).not.toHaveBeenCalled();
  expect(h.complete).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  expect(result.current.pending).toBe(false);
});
