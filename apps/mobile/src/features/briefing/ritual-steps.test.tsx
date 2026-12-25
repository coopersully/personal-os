// @vitest-environment jsdom

import type { RitualStep, TodayGlanceTomorrowItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tomorrowPlan, useRitualActs } from "./ritual-acts";
import { RitualStepSheet } from "./ritual-steps";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Toast = { action?: { label: string; onClick: () => void } };
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn((_title: string, _options?: Toast) => undefined),
    error: vi.fn((_title: string, _options?: Toast) => undefined),
    dismiss: vi.fn(),
  },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
let made = 0;
vi.mock("expo-crypto", () => ({
  randomUUID: () => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`,
}));
vi.mock("expo-haptics", () => ({}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../decisions/inbox-stack", () => ({ InboxStack: () => null }));
vi.mock("./live-data", () => ({
  glanceKey: (owner: string) => ["today", owner, "glance"],
  openGlancePath: vi.fn(),
}));
vi.mock("../auth/origin", () => ({
  mobileApiOrigin: "https://api.example.test",
  mobileAppOrigin: "https://app.example.test",
}));
vi.mock("../auth/context", () => {
  const auth = {
    state: { user: { id: "owner", planningTimezone: "UTC" } },
    session: { api: () => h.api },
  };
  return { useAuth: () => auth, useOptionalAuth: () => auth };
});

const task = (id: string, title: string, record: object = {}, extra: object = {}) => ({
  kind: "task",
  record: {
    id,
    title,
    lifecycle: "open",
    revision: 1,
    workDay: "2026-12-07",
    scheduledAt: null,
    dueAt: null,
    priority: "medium",
    recurrence: null,
    ...record,
  },
  ...extra,
});
const reminder = (id: string, title: string, dueAt: string) => ({
  kind: "reminder",
  record: { id, title, dueAt, status: "open", updatedAt: "u1", priority: "medium" },
});
const page = (items: unknown[]) => ({ items, nextCursor: null });
const answer = vi.fn();
const back = vi.fn();
type Extra = { value?: string; over?: boolean };
function Opened({ step, value, over = false }: { step: RitualStep } & Extra) {
  const acts = useRitualActs();
  return (
    <RitualStepSheet
      step={step}
      template="morning"
      value={value}
      acts={acts}
      over={over}
      onAnswer={answer}
      onBack={back}
      onLeave={() => {}}
    />
  );
}
function open(step: Partial<RitualStep>, extra: Extra = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Opened step={{ id: "s", label: "Step", kind: "short_text", ...step }} {...extra} />
    </QueryClientProvider>,
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });
/** Presses Undo on the last toast that offered it. */
const undo = async () => {
  const offered = h.toast.success.mock.calls.findLast(([, options]) => options?.action);
  await act(async () => offered?.[1]?.action?.onClick());
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T19:00:00Z"));
  const patched = vi.fn(async (id: string, { expectedRevision, ...patch }) => ({
    ...task(id, id).record,
    ...patch,
    revision: expectedRevision + 1,
  }));
  h.api = {
    listTaskWorkspace: vi.fn(async () => page([])),
    updateTask: patched,
    updateReminder: vi.fn(async (id: string) => ({ id, updatedAt: "u2" })),
    createTask: vi.fn(async (input) => ({ ...input, id: "new", revision: 1 })),
    trashTask: vi.fn(async () => ({})),
    completeTask: vi.fn(async (id: string) => ({
      ...task(id, id, { lifecycle: "completed", revision: 2 }).record,
    })),
    cancelTask: vi.fn(async (id: string) => ({
      ...task(id, id, { lifecycle: "cancelled", revision: 2 }).record,
    })),
    reopenTask: vi.fn(async () => ({})),
    skipTask: vi.fn(async (id: string) => ({ task: { id, revision: 5 } })),
    trashReminder: vi.fn(async (id: string) => ({ id, updatedAt: "u2" })),
    restoreReminder: vi.fn(async () => ({})),
    createReminder: vi.fn(async (input) => ({ ...input, id: "r", updatedAt: "u1" })),
    getTask: vi.fn(
      async (id: string) => task(id, id, { scheduledAt: "2026-12-08T11:00:00Z" }).record,
    ),
    saveKnowledge: vi.fn(async () => ({
      outcome: "readable",
      recordId: "m",
      record: { revision: 1 },
    })),
    updateKnowledge: vi.fn(async () => ({})),
    getTodayGlance: vi.fn(async () => ({ timeZone: "UTC", tomorrow: [] })),
  };
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const pick = { label: "Pick one", suggest: "today.tasks" } as const;

it("picks up to three things, puts them first in To-do, and keeps their names", async () => {
  h.api.listTaskWorkspace
    ?.mockResolvedValueOnce(
      page([
        task("a", "Send deck"),
        reminder("b", "Call mom", "2026-12-07T21:00:00Z"),
        task("x", "Someone else’s", {}, { readOnly: true }),
      ]),
    )
    .mockResolvedValue(page([task("a", "Send deck"), task("c", "Book train", { workDay: null })]));
  open(pick);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Send deck, Planned today" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Call mom, Due today" }));
  expect(screen.queryByText("Someone else’s")).toBeNull();
  type("Something new", "Buy  milk");
  // Three is the most, so the rest wait.
  expect(screen.getByRole("checkbox", { name: "Book train" })).toBeDisabled();
  press("Put 3 first");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("Send deck\nCall mom\nBuy milk"));
  expect(h.api.updateTask).toHaveBeenCalledWith("a", {
    priority: "high",
    workDay: "2026-12-07",
    expectedRevision: 1,
  });
  expect(h.api.updateReminder).toHaveBeenCalledWith("b", {
    priority: "high",
    expectedUpdatedAt: "u1",
  });
  expect(h.api.createTask).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Buy milk", priority: "high", workDay: "2026-12-07" }),
  );
  expect(h.toast.success).toHaveBeenCalledWith("3 first in To-do", expect.anything());
  await undo();
  expect(h.api.trashTask).toHaveBeenCalledWith("new", { expectedRevision: 1 });
  expect(h.api.updateReminder).toHaveBeenLastCalledWith("b", {
    priority: "medium",
    expectedUpdatedAt: "u2",
  });
  expect(h.api.updateTask).toHaveBeenLastCalledWith("a", {
    priority: "medium",
    workDay: "2026-12-07",
    expectedRevision: 2,
  });
});

it("starts from the saved pick, and leaves nothing half done when it fails", async () => {
  h.api.listTaskWorkspace?.mockResolvedValue(page([task("a", "Send deck"), task("b", "Run")]));
  h.api.createTask?.mockRejectedValueOnce(new Error("offline"));
  open(pick, { value: "Send deck\nGone" });
  const deck = await screen.findByRole("checkbox", { name: /^Send deck/ });
  expect(deck).toHaveAttribute("aria-checked", "true");
  type("Something new", "Milk");
  press("Put 2 first");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  // The task that had moved up goes back, and the step stays open on what To-do says now.
  expect(h.api.updateTask).toHaveBeenCalledTimes(2);
  expect(answer).not.toHaveBeenCalled();
  await waitFor(() => expect(h.api.listTaskWorkspace?.mock.calls.length).toBeGreaterThan(2));
  fireEvent.click(deck);
  expect(deck).toHaveAttribute("aria-checked", "false");
  type("Something new", "");
  expect(screen.getByRole("button", { name: "Put first" })).toBeDisabled();
  fireEvent.click(deck);
  await waitFor(() => expect(screen.getByRole("button", { name: "Put 1 first" })).toBeEnabled());
  press("Put 1 first");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("Send deck"));
  expect(h.toast.success).toHaveBeenCalledWith("First in To-do", expect.anything());
});

it("still takes something new when To-do can't be read", async () => {
  h.api.listTaskWorkspace?.mockRejectedValue(new Error("offline"));
  open(pick);
  expect(await screen.findByText(/Couldn’t load To-do/)).toBeVisible();
  expect(screen.getByRole("textbox", { name: "Something new" })).toBeEnabled();
});

const sort = { label: "Sort", suggest: "today.sort" } as const;

it("sorts what is left of the day: done, tomorrow or dropped, with one Undo for all", async () => {
  h.api.listTaskWorkspace?.mockResolvedValue(
    page([
      task("done", "Deck"),
      task("move", "Gym", { scheduledAt: "2026-12-07T18:00:00.000Z" }),
      task("drop", "Old idea"),
      task("skip", "Daily walk", { recurrence: { frequency: "daily" } }),
      reminder("call", "Call mom", "2026-12-07T20:00:00.000Z"),
      reminder("late", "Old bill", "2026-12-05T20:00:00.000Z"),
      reminder("gone", "Old alarm", "2026-12-07T20:00:00.000Z"),
    ]),
  );
  open(sort);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Deck" }));
  for (const name of ["Old idea", "Daily walk", "Old alarm"])
    press(`${name} moves to tomorrow. Drop it instead`);
  press("Gym moves to tomorrow. Drop it instead");
  press("Gym is dropped. Move it to tomorrow instead");
  expect(screen.getByText("1 done. 3 move to tomorrow, 3 dropped.")).toBeVisible();
  press("Done");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("1 done, 3 moved, 3 dropped"));
  expect(h.api.completeTask).toHaveBeenCalledOnce();
  expect(h.api.cancelTask).toHaveBeenCalledOnce();
  expect(h.api.skipTask).toHaveBeenCalledWith("skip", { expectedRevision: 1 });
  // A time already set aside keeps its hour; an old reminder just lands tomorrow.
  expect(h.api.updateTask).toHaveBeenCalledWith("move", {
    workDay: "2026-12-08",
    scheduledAt: "2026-12-08T18:00:00.000Z",
    expectedRevision: 1,
  });
  expect(h.api.updateReminder).toHaveBeenCalledWith("call", {
    dueAt: "2026-12-08T20:00:00.000Z",
    expectedUpdatedAt: "u1",
  });
  expect(h.api.updateReminder?.mock.calls[1]?.[1].dueAt).toMatch(/^2026-12-08T/);
  await undo();
  expect(h.api.reopenTask).toHaveBeenCalledTimes(3);
  expect(h.api.restoreReminder).toHaveBeenCalledOnce();
});

it("keeps the step open when something couldn't be sorted", async () => {
  h.api.listTaskWorkspace?.mockResolvedValue(page([task("a", "Deck"), task("b", "Gym")]));
  h.api.updateTask?.mockRejectedValueOnce(new Error("offline"));
  open(sort);
  await screen.findByText("Gym");
  press("Done");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "1 of 2 couldn’t be changed. Try it again.",
      expect.anything(),
    ),
  );
  expect(answer).not.toHaveBeenCalled();
});

it("says when there is nothing to sort, or it can't be read", async () => {
  open(sort);
  expect(await screen.findByText("Nothing is left for today.")).toBeVisible();
  press("Done");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("Nothing left"));
  cleanup();
  h.api.listTaskWorkspace?.mockRejectedValue(new Error("offline"));
  open(sort);
  expect(await screen.findByText(/Couldn’t load To-do/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
});

const ahead = { label: "Tomorrow", kind: "checkbox", suggest: "tomorrow" } as const;
const tomorrow = (kind: string, title: string, at: string, extra: object = {}) =>
  ({ kind, recordId: title, title, at, location: null, ...extra }) as TodayGlanceTomorrowItem;

it("looks at tomorrow, adds a reminder and moves a plan later", async () => {
  h.api.getTodayGlance?.mockResolvedValue({
    timeZone: "UTC",
    tomorrow: [
      tomorrow("due", "Rent", "2026-12-08T00:00:00Z"),
      tomorrow("event", "Dentist", "2026-12-08T09:00:00Z", { location: "Main St" }),
      tomorrow("planned", "Write", "2026-12-08T11:00:00Z"),
    ],
  });
  open(ahead);
  expect(await screen.findByText(/^Your first thing is at 9:00\sAM\.$/)).toBeVisible();
  expect(screen.getByText(/^9:00\sAM, Main St$/)).toBeVisible();
  expect(screen.getByText("Due tomorrow")).toBeVisible();
  press("Remind me: Dentist");
  expect(await screen.findByRole("button", { name: "Reminder on: Dentist" })).toBeDisabled();
  expect(h.api.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Dentist", dueAt: "2026-12-08T08:30:00.000Z" }),
  );
  await undo();
  expect(await screen.findByRole("button", { name: "Remind me: Dentist" })).toBeEnabled();
  expect(h.api.trashReminder).toHaveBeenCalledWith("r", "u1");
  press("Move later: Write");
  expect(await screen.findByText(/^Now 12:00\sPM$/)).toBeVisible();
  expect(h.api.updateTask).toHaveBeenCalledWith("Write", {
    scheduledAt: "2026-12-08T12:00:00.000Z",
    expectedRevision: 1,
  });
  await undo();
  expect(h.api.updateTask).toHaveBeenLastCalledWith("Write", {
    scheduledAt: "2026-12-08T11:00:00Z",
    expectedRevision: 2,
  });
  press("Done");
  expect(answer).toHaveBeenCalledWith(true);
});

it("says why tomorrow is empty", async () => {
  open(ahead);
  expect(await screen.findByText("Nothing is planned for tomorrow yet.")).toBeVisible();
  cleanup();
  vi.setSystemTime(new Date("2026-12-07T10:00:00Z"));
  open(ahead, { over: true });
  expect(await screen.findByText("Tomorrow shows up here from 6 PM.")).toBeVisible();
  // The ritual is over, so Done only closes it.
  press("Done");
  expect(back).toHaveBeenCalledOnce();
  expect(answer).not.toHaveBeenCalled();
  cleanup();
  h.api.getTodayGlance?.mockRejectedValue(new Error("offline"));
  open(ahead);
  expect(await screen.findByText("Couldn’t load tomorrow right now.")).toBeVisible();
});

it("rates with one of five moons", () => {
  const rate = { label: "Sleep", kind: "number", suggest: "rating" } as const;
  open(rate);
  expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
  fireEvent.click(screen.getByRole("radio", { name: "Good" }));
  press("Done");
  expect(answer).toHaveBeenCalledWith("4");
  cleanup();
  open({ ...rate, trackerId: "t" }, { value: "2" });
  expect(screen.getByRole("radio", { name: "Poor" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("Goes on your habit.")).toBeVisible();
});

it("keeps a written line, adds it to To-do, or remembers it", async () => {
  open({ label: "On your mind" });
  type("On your mind", "Fix the bike");
  press("Keep it");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("Fix the bike"));
  expect(h.toast.loading).not.toHaveBeenCalled();

  answer.mockClear();
  fireEvent.click(screen.getByRole("radio", { name: "Add to To‑do" }));
  press("Add to To‑do");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("Fix the bike"));
  expect(h.toast.success).toHaveBeenCalledWith("Added to To-do", expect.anything());
  await undo();
  expect(h.api.trashTask).toHaveBeenCalledWith("new", { expectedRevision: 1 });

  answer.mockClear();
  const long = "Long thought ".repeat(30).trim();
  type("On your mind", long);
  await waitFor(() => expect(screen.getByRole("button", { name: "Add to To‑do" })).toBeEnabled());
  press("Add to To‑do");
  await waitFor(() => expect(answer).toHaveBeenCalledOnce());
  expect(h.api.createTask?.mock.lastCall?.[0]).toMatchObject({ notes: long });

  answer.mockClear();
  h.api.saveKnowledge?.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("radio", { name: "Remember it" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Remember it" })).toBeEnabled());
  press("Remember it");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  // Nothing was remembered, so the step isn't done.
  expect(answer).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole("button", { name: "Remember it" })).toBeEnabled());
  press("Remember it");
  await waitFor(() => expect(answer).toHaveBeenCalledWith(long));
  expect(h.toast.success).toHaveBeenCalledWith("Remembered", expect.anything());
  // The second try carries the first one's key, so a lost reply can't leave two memories.
  const [first, second] = h.api.saveKnowledge?.mock.calls.map(([input]) => input.mutationKey) ?? [];
  expect(second).toBe(first);
  await undo();
  expect(h.api.updateKnowledge).toHaveBeenCalledWith(
    expect.objectContaining({ action: "trash", recordId: "m", expectedRevision: 1 }),
  );
});

it("adds a line once however often it is tried, and again when it is written again", async () => {
  h.api.createTask?.mockRejectedValueOnce(new Error("offline"));
  open({ label: "On your mind" });
  type("On your mind", "Fix the bike");
  fireEvent.click(screen.getByRole("radio", { name: "Add to To‑do" }));
  for (const tries of [1, 2, 3]) {
    await waitFor(() => expect(screen.getByRole("button", { name: "Add to To‑do" })).toBeEnabled());
    press("Add to To‑do");
    await waitFor(() => expect(h.api.createTask).toHaveBeenCalledTimes(tries));
  }
  const keys = h.api.createTask?.mock.calls.map(([input]) => input.idempotencyKey) ?? [];
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

it("puts back everything it can when one item changed since", async () => {
  h.api.listTaskWorkspace?.mockResolvedValue(page([task("a", "Deck"), task("b", "Gym")]));
  open(sort);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Deck" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Gym" }));
  press("Done");
  await waitFor(() => expect(answer).toHaveBeenCalledWith("2 done"));
  h.api.reopenTask?.mockRejectedValueOnce(new Error("Changed elsewhere"));
  await undo();
  expect(h.api.reopenTask?.mock.calls.map(([id]) => id)).toEqual(["b", "a"]);
  // It still says that not all of it went back.
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
});

it("moves a plan an hour after where it is now, not where the step last saw it", async () => {
  h.api.getTodayGlance?.mockResolvedValue({
    timeZone: "UTC",
    tomorrow: [tomorrow("planned", "Write", "2026-12-08T09:00:00Z")],
  });
  open(ahead);
  press((await screen.findByRole("button", { name: /^Move later/ })).getAttribute("aria-label")!);
  expect(await screen.findByText(/^Now 12:00\sPM$/)).toBeVisible();
});

it("keeps the time on the clock when the clocks change overnight", () => {
  const day = {
    date: "2026-03-07",
    from: "2026-03-07T05:00:00.000Z",
    to: "2026-03-08T05:00:00.000Z",
    timeZone: "America/New_York",
  };
  // 1:30 AM before the change, and 1:30 AM the next day, which is still before it.
  const early = task("a", "Early", { scheduledAt: "2026-03-07T06:30:00.000Z" });
  expect(tomorrowPlan(early as never, day as never).task.scheduledAt).toBe(
    "2026-03-08T06:30:00.000Z",
  );
  const evening = reminder("b", "Call", "2026-03-07T23:00:00.000Z");
  expect(tomorrowPlan(evening as never, day as never).reminder.dueAt).toBe(
    "2026-03-08T22:00:00.000Z",
  );
});

it("changes nothing from a step that is only looked at once the ritual is over", async () => {
  h.api.listTaskWorkspace?.mockResolvedValue(page([task("a", "Deck")]));
  for (const step of [pick, sort]) {
    open(step, { over: true });
    expect(await screen.findByRole("checkbox", { name: /^Deck/ })).toBeDisabled();
    press("Done");
    cleanup();
  }
  open({ label: "On your mind" }, { value: "Fix the bike", over: true });
  expect(screen.queryByRole("radio")).toBeNull();
  press("Done");
  expect(back).toHaveBeenCalledTimes(3);
  expect(answer).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
});
