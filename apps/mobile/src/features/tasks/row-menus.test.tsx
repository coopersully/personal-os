// @vitest-environment jsdom
import type {
  Goal,
  TaskList,
  TaskProject,
  TaskWorkspaceItem,
  TrackedHabit,
} from "@personal-os/domain";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RowAction } from "../../components/row-action-button";

type Run = (
  label: string,
  action: () => Promise<unknown>,
  onSuccess?: (value: unknown) => void,
  onError?: unknown,
  feedback?: (value: unknown) => { message: string },
  undo?: (value: unknown) => Promise<unknown>,
) => Promise<void>;
const h = vi.hoisted(() => ({
  api: {
    updateTask: vi.fn(async () => ({ revision: 8 })),
    updateReminder: vi.fn(async () => ({ updatedAt: "saved" })),
    skipTask: vi.fn(),
    reopenTask: vi.fn(async () => ({})),
    updateHabit: vi.fn(async (id: string) => ({ id, revision: 5 })),
    updateGoal: vi.fn(async () => ({})),
    deleteGoal: vi.fn(async () => ({})),
    updateWorkspaceSettings: vi.fn(async () => ({})),
  },
  preferences: { pinnedListIds: ["other"], pinnedProjectIds: [] as string[] },
  undoTrash: vi.fn(async () => ({})),
  push: vi.fn(),
  confirm: vi.fn((_title: string, _message: string, accept: () => void) => accept()),
  said: [] as string[],
}));
/** Runs an action, records what the person is told, then presses Undo when it is offered. */
const run: Run = async (_label, action, onSuccess, _onError, feedback, undo) => {
  const value = await action();
  h.said.push(feedback?.(value).message ?? "");
  onSuccess?.(value);
  await undo?.(value);
};
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("./ui", () => ({ confirm: h.confirm }));
vi.mock("./today-data", () => ({
  useLocalDay: () => ({
    from: "2026-12-16T00:00:00.000Z",
    to: "2026-12-17T00:00:00.000Z",
    date: "2026-12-16",
    timeZone: "UTC",
  }),
}));
vi.mock("./data", () => ({
  useTaskApi: () => h.api,
  useTaskAction: () => ({ pending: false, run }),
  useTaskResources: () => ({ settings: { data: { revision: 3, preferences: h.preferences } } }),
  isOpen: (item: { record: { status?: string } }) => item.record.status === "open",
  actWithUndo: async () => ({ undo: h.undoTrash }),
}));

import { containerHold, useContainerActions } from "./container-actions";
import { useGoalMenu } from "./goal-actions";
import { useHabitMenu } from "./habit-actions";
import { useItemActions } from "./item-actions";

/** What a hook returns when a row draws it. */
function read<T>(hook: () => T): T {
  let value: T | undefined;
  function Row() {
    value = hook();
    return null;
  }
  render(<Row />);
  return value as T;
}
const labels = (actions: readonly RowAction[]) => actions.map(({ label }) => label);
const press = (actions: readonly RowAction[], label: string) =>
  act(async () => {
    const found = actions.find((action) => action.label === label);
    if (!found) throw new Error(`No ${label} in ${labels(actions)}`);
    found.onPress();
  });

const task = (record: object = {}, item: object = {}) =>
  ({
    kind: "task",
    readOnly: false,
    deletedAt: null,
    record: { id: "t", revision: 7, status: "open", workDay: null, dueAt: null, ...record },
    ...item,
  }) as unknown as TaskWorkspaceItem;
const reminder = (dueAt: string) =>
  ({
    kind: "reminder",
    readOnly: false,
    deletedAt: null,
    record: { id: "r", updatedAt: "before", status: "open", dueAt },
  }) as unknown as TaskWorkspaceItem;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-16T12:00:00.000Z") });
  h.said.length = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("moves a task to another day and puts it back", async () => {
  const complete = vi.fn();
  const menu = read(() => useItemActions(complete));
  const { hold, swipe } = menu(task());
  expect(labels(hold)).toEqual([
    "Do today",
    "Move to tomorrow",
    "Move to next week",
    "Move to Trash",
  ]);
  await press(hold, "Move to next week");
  expect(h.api.updateTask.mock.calls).toEqual([
    ["t", { workDay: "2026-12-23", expectedRevision: 7 }],
    ["t", { workDay: null, expectedRevision: 8 }],
  ]);
  swipe?.right?.onPress();
  expect(complete).toHaveBeenCalledOnce();
  await act(async () => swipe?.left?.onPress());
  expect(h.said).toEqual(["Moved to next week", "Moved to tomorrow"]);
});

it("moves a reminder by its time, an hour from now for today", async () => {
  const menu = read(() => useItemActions(vi.fn()));
  const { hold } = menu(reminder("2026-12-10T09:00:00.000Z"));
  await press(hold, "Do today");
  expect(h.api.updateReminder.mock.calls).toEqual([
    ["r", { dueAt: "2026-12-16T13:00:00.000Z", expectedUpdatedAt: "before" }],
    ["r", { dueAt: "2026-12-10T09:00:00.000Z", expectedUpdatedAt: "saved" }],
  ]);
  expect(labels(menu(reminder("2026-12-16T18:00:00.000Z")).hold)).not.toContain("Do today");
});

it("leaves out the day an item is already planned for", () => {
  const menu = read(() => useItemActions(vi.fn()));
  const { hold, swipe } = menu(task({ workDay: "2026-12-17" }));
  expect(labels(hold)).not.toContain("Move to tomorrow");
  expect(swipe?.left).toBeUndefined();
});

it("skips one date of a repeating task and says what comes next", async () => {
  const menu = read(() => useItemActions(vi.fn()));
  const { hold } = menu(task({ recurrence: { frequency: "daily" } }));
  h.api.skipTask.mockResolvedValueOnce({
    task: { id: "t", revision: 9 },
    next: { occurrenceDate: "2026-12-17" },
  });
  await press(hold, "Skip this one");
  expect(h.api.reopenTask).toHaveBeenCalledWith("t", { expectedRevision: 9 });
  h.api.skipTask.mockResolvedValueOnce({ task: { id: "t", revision: 9 }, next: null });
  await press(hold, "Skip this one");
  expect(h.said).toEqual(["Skipped. Next is Thu, Dec 17", "Skipped. No more dates"]);
});

it("offers only what a finished, deleted or shared item allows", async () => {
  const menu = read(() => useItemActions(vi.fn()));
  const select = vi.fn();
  const finished = menu(task({ status: "completed" }), select);
  expect(labels(finished.hold)).toEqual(["Select", "Move to Trash"]);
  expect(finished.swipe).toBeUndefined();
  await press(finished.hold, "Move to Trash");
  expect(h.undoTrash).toHaveBeenCalledOnce();
  expect(labels(menu(task({}, { readOnly: true }), select).hold)).toEqual(["Select"]);
  expect(menu(task({}, { deletedAt: "2026-12-15T00:00:00.000Z" })).hold).toEqual([]);
});

const habit = (overrides: object = {}, entries: object[] = []) =>
  ({
    id: "h",
    revision: 4,
    kind: "yes_no",
    paused: false,
    week: { days: [{ date: "2026-12-16", state: entries.length ? "logged" : "open", entries }] },
    ...overrides,
  }) as unknown as TrackedHabit;

it("logs a habit, undoes it, pauses it and archives it", async () => {
  const entries = { pending: false, log: vi.fn(), remove: vi.fn() };
  const menu = (value: TrackedHabit) => read(() => useHabitMenu(value, entries as never));
  const open = habit();
  await press(menu(open), "Log today");
  expect(entries.log).toHaveBeenCalledWith(open, open.week.days[0], true);
  // An amount is asked for on the habit's page.
  await press(menu(habit({ kind: "amount" })), "Log today");
  expect(h.push).toHaveBeenCalledWith({ pathname: "/task-habit", params: { id: "h" } });
  const entry = { id: "e" };
  const logged = habit({}, [entry]);
  await press(menu(logged), "Undo today");
  expect(entries.remove).toHaveBeenCalledWith(logged, entry);

  await press(menu(open), "Pause habit");
  await press(menu(open), "Archive habit");
  const paused = menu(habit({ paused: true }));
  expect(labels(paused)).toEqual(["Resume habit", "Archive habit"]);
  await press(paused, "Resume habit");
  expect(h.api.updateHabit.mock.calls.map(([, patch]: unknown[]) => patch)).toEqual([
    { expectedRevision: 4, paused: true },
    { expectedRevision: 5, paused: false },
    { expectedRevision: 4, archived: true },
    { expectedRevision: 5, archived: false },
    { expectedRevision: 4, paused: false },
    { expectedRevision: 5, paused: true },
  ]);
  expect(h.said).toEqual(["Habit paused", "Habit archived", "Habit resumed"]);
});

it("finishes, pauses, resumes and deletes a goal", async () => {
  const action = { pending: false, run } as never;
  const done = vi.fn();
  const menu = (goal?: object) => read(() => useGoalMenu(goal as Goal, { action, done }));
  expect(menu()).toEqual([]);
  const active = menu({ id: "g", updatedAt: "v1", status: "active" });
  await press(active, "Mark complete");
  await press(active, "Pause goal");
  await press(menu({ id: "g", status: "paused" }), "Make active");
  await press(active, "Delete goal");
  expect(h.confirm).toHaveBeenCalledOnce();
  expect(h.api.deleteGoal).toHaveBeenCalledWith("g", "v1");
  expect(done).toHaveBeenCalledTimes(4);
  expect(h.said).toEqual(["Goal completed", "Goal paused", "Goal active again", "Goal deleted"]);
});

it("pins or edits a list from its row, with the pin first", async () => {
  const menu = (kind: "list" | "project", record?: object) =>
    containerHold(
      read(() => useContainerActions(kind, record as TaskList | TaskProject | undefined)),
    );
  expect(menu("list")).toEqual([]);
  expect(labels(menu("list", { id: "inbox", kind: "inbox", name: "Inbox" }))).toEqual([
    "Keep at the top",
  ]);
  const list = menu("list", { id: "l", kind: "list", name: "Home" });
  expect(labels(list)).toEqual(["Keep at the top", "Edit list"]);
  await press(list, "Keep at the top");
  await press(list, "Edit list");
  await press(menu("list", { id: "other", kind: "list", name: "Work" }), "Unpin");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-container",
    params: { kind: "list", id: "l" },
  });
  expect(h.api.updateWorkspaceSettings.mock.calls).toEqual([
    ["tasks", { expectedRevision: 3, preferences: { pinnedListIds: ["other", "l"] } }],
    ["tasks", { expectedRevision: 3, preferences: { pinnedListIds: [] } }],
  ]);
  expect(h.said).toEqual(["Home pinned", "Work unpinned"]);
});
