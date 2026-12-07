// @vitest-environment jsdom

import type {
  TodayGlance,
  TodayGlanceChecklistItem,
  TodayGlanceItem,
  TodayGlanceSource,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openGlancePath, useTodayData } from "./live-data";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

type Action = { label: string; onClick: () => void };
type ToastOptions = { id?: string; description?: string; duration?: number; action?: Action };
const h = vi.hoisted(() => ({
  owner: "owner",
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  toast: {
    loading: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    success: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    error: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    info: vi.fn((_title: string, _options?: ToastOptions) => "toast-1"),
    dismiss: vi.fn(),
  },
  push: vi.fn(),
  offer: vi.fn(),
  remove: vi.fn(),
  listener: undefined as undefined | ((state: string) => void),
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push },
    useFocusEffect: (callback: () => undefined | (() => void)) => useEffect(callback, [callback]),
  };
});
vi.mock("react-native", () => ({
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      h.listener = listener;
      return { remove: h.remove };
    },
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: vi.fn() }));
vi.mock("../links/pending", () => ({ offerLink: h.offer }));
vi.mock("../auth/origin", () => ({
  mobileApiOrigin: "https://api.example.test",
  mobileAppOrigin: "https://app.example.test",
}));
vi.mock("../auth/context", () => ({
  mobileAppOrigin: "https://app.example.test",
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: h.owner, planningTimezone: "UTC" } },
    session: { api: () => h.api },
  }),
}));

const taskId = "00000000-0000-4000-8000-000000000001";
const reminderId = "00000000-0000-4000-8000-000000000002";
const sources: TodayGlanceSource[] = [
  { workspace: "tasks", coverage: "covered", checkedAt: "2026-12-07T06:10:00Z" },
  { workspace: "mail", coverage: "failed", checkedAt: null },
];
function glance(overrides: Partial<TodayGlance> = {}): TodayGlance {
  return {
    version: 1,
    verdict: { kind: "stale", count: 0, lastCheckedAt: "2026-12-07T06:10:00Z" },
    needsYou: [],
    checklist: [],
    nextEvent: null,
    money: null,
    handledCount: 0,
    sources,
    agentConnected: false,
    timeZone: "UTC",
    generatedAt: "2026-12-07T06:10:00Z",
    ...overrides,
  };
}
function checklistItem(kind: "task" | "reminder", done = false): TodayGlanceChecklistItem {
  const recordId = kind === "task" ? taskId : reminderId;
  return {
    id: `${kind}:${recordId}`,
    recordId,
    kind,
    title: kind === "task" ? "Water plants" : "Take vitamins",
    done,
    path: `/tasks?${kind}=${recordId}`,
  };
}
const decision: TodayGlanceItem = {
  id: "decision:calendar:proposal",
  workspace: "calendar",
  kind: "decision",
  recordId: "00000000-0000-4000-8000-000000000003",
  title: "Dentist",
  context: "Move to Tue 3:00 PM?",
  urgency: "decision",
  at: null,
  path: "/reviews",
  action: "yes_no",
  reason: "Clears your morning",
};

let current = glance();
/** In-memory Tasks and reminder records with the server's compare-and-set writes. */
function server() {
  let task = { id: taskId, title: "Water plants", lifecycle: "open", revision: 3 };
  let reminder = { id: reminderId, completedAt: null as string | null, updatedAt: "v1" };
  h.api = {
    getTodayGlance: vi.fn(async () => current),
    getTask: vi.fn(async () => ({ ...task })),
    completeTask: vi.fn(async (_id: string, input: { expectedRevision: number }) => {
      if (input.expectedRevision !== task.revision) throw new Error("conflict");
      task = { ...task, lifecycle: "completed", revision: task.revision + 1 };
      return { ...task };
    }),
    reopenTask: vi.fn(async (_id: string, input: { expectedRevision: number }) => {
      if (input.expectedRevision !== task.revision) throw new Error("conflict");
      task = { ...task, lifecycle: "open", revision: task.revision + 1 };
      return { ...task };
    }),
    getReminder: vi.fn(async () => ({ ...reminder })),
    completeReminder: vi.fn(async (_id: string, completed: boolean, updatedAt: string) => {
      if (updatedAt !== reminder.updatedAt) throw new Error("conflict");
      reminder = {
        ...reminder,
        completedAt: completed ? "now" : null,
        updatedAt: `${reminder.updatedAt}+`,
      };
      return { ...reminder };
    }),
    answerScheduleProposal: vi.fn(async () => ({})),
    getScheduleProposal: vi.fn(async () => ({ status: "accepted" })),
  };
}

function Consumer() {
  const data = useTodayData();
  const [pulled, setPulled] = useState("");
  return (
    <>
      <span>{data.glance ? "Loaded" : "Waiting"}</span>
      <span>{pulled}</span>
      <button type="button" onClick={() => void data.toggleChecklist(checklistItem("task"))}>
        Check task
      </button>
      <button type="button" onClick={() => void data.toggleChecklist(checklistItem("task", true))}>
        Uncheck task
      </button>
      <button type="button" onClick={() => void data.toggleChecklist(checklistItem("reminder"))}>
        Check reminder
      </button>
      <button
        type="button"
        onClick={() =>
          void data.pull().then(
            () => setPulled("pulled"),
            () => setPulled("pull failed"),
          )
        }
      >
        Pull
      </button>
      <button type="button" onClick={() => void data.retrySource("mail")}>
        Retry mail
      </button>
      <button type="button" onClick={() => void data.decide(decision, "accept")}>
        Yes
      </button>
    </>
  );
}
const clients: QueryClient[] = [];
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <Consumer />
    </QueryClientProvider>,
  );
}
const lastAction = (mock: ReturnType<typeof vi.fn>) =>
  (mock.mock.lastCall?.[1] as ToastOptions | undefined)?.action;
const withUndo = (duration: number) =>
  expect.objectContaining({ duration, action: expect.objectContaining({ label: "Undo" }) });

beforeEach(() => {
  vi.clearAllMocks();
  h.owner = "owner";
  current = glance();
  server();
});
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

it("checks a daily-checklist task through the Tasks completion contract with a ten-second Undo", async () => {
  mount();
  await screen.findByText("Loaded");
  const reads = h.api.getTodayGlance.mock.calls.length;
  fireEvent.click(screen.getByText("Check task"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Task completed", withUndo(10_000)),
  );
  expect(h.api.getTask).toHaveBeenCalledWith(taskId);
  expect(h.api.completeTask).toHaveBeenCalledWith(taskId, { expectedRevision: 3 });
  await waitFor(() => expect(h.api.getTodayGlance.mock.calls.length).toBeGreaterThan(reads));
  act(() => lastAction(h.toast.success)?.onClick());
  await waitFor(() =>
    expect(h.api.reopenTask).toHaveBeenCalledWith(taskId, { expectedRevision: 4 }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Task reopened", { id: "toast-1" }),
  );
  // Action feedback lives in Sonner only.
  expect(screen.queryByText(/Task completed|Task reopened/)).toBeNull();
});

it("reopens a checked task and completes a reminder in place, each with Undo", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Uncheck task"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Task reopened", withUndo(10_000)),
  );
  expect(h.api.reopenTask).toHaveBeenCalledWith(taskId, { expectedRevision: 3 });
  act(() => lastAction(h.toast.success)?.onClick());
  await waitFor(() =>
    expect(h.api.completeTask).toHaveBeenCalledWith(taskId, { expectedRevision: 4 }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Action undone", { id: "toast-1" }),
  );

  fireEvent.click(screen.getByText("Check reminder"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reminder completed", withUndo(10_000)),
  );
  expect(h.api.completeReminder).toHaveBeenCalledWith(reminderId, true, "v1");
  act(() => lastAction(h.toast.success)?.onClick());
  await waitFor(() =>
    expect(h.api.completeReminder).toHaveBeenLastCalledWith(reminderId, false, "v1+"),
  );
  expect(screen.queryByText(/Reminder completed|Task reopened/)).toBeNull();
});

it("pulls without loading or success toasts and rejects so the refresh control raises one error", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Pull"));
  await screen.findByText("pulled");
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  fireEvent.click(screen.getByText("Pull"));
  await screen.findByText("pull failed");
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
  // The refresh control reports the pull's failure; no second background notice is raised.
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("keeps cached data on a background failure with one retryable notice, cleared on recovery", async () => {
  mount();
  await screen.findByText("Loaded");
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  await act(async () => h.listener?.("active"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Today couldn’t refresh.",
      expect.objectContaining({ id: "today-glance-owner", action: expect.any(Object) }),
    ),
  );
  expect(screen.getByText("Loaded")).toBeVisible();
  await act(async () => h.listener?.("active"));
  expect(h.toast.error).toHaveBeenCalledOnce();
  h.api.getTodayGlance.mockResolvedValue(current);
  act(() => lastAction(h.toast.error)?.onClick());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("today-glance-owner"));
  expect(h.toast.success).not.toHaveBeenCalled();
});

it("retries a failed source through one Sonner lifecycle and points to Settings when still failing", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Mail still couldn’t be checked",
      expect.objectContaining({
        id: "toast-1",
        action: expect.objectContaining({ label: "Settings" }),
      }),
    ),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Checking Mail…");
  act(() => lastAction(h.toast.error)?.onClick());
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
  current = glance({
    sources: [{ workspace: "mail", coverage: "covered", checkedAt: "2026-12-07T06:20:00Z" }],
  });
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Mail checked", { id: "toast-1" }),
  );
});

it("answers an agent decision through the schedule-proposal API", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Yes"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", { id: "toast-1" }),
  );
  expect(h.api.answerScheduleProposal).toHaveBeenCalledWith(
    "calendar",
    decision.recordId,
    "accept",
  );
});

it("opens record paths through the native link contract and workspace paths by route", () => {
  openGlancePath(`/tasks?task=${taskId}`);
  expect(h.offer).toHaveBeenLastCalledWith({
    kind: "screen",
    href: expect.objectContaining({ pathname: "/task-editor" }),
  });
  openGlancePath(`/calendar?event=${taskId}`);
  expect(h.offer).toHaveBeenLastCalledWith({
    kind: "screen",
    href: { pathname: "/calendar-event", params: { id: taskId } },
  });
  openGlancePath("/mail?thread=thread-1");
  expect(h.offer).toHaveBeenLastCalledWith({ kind: "conversation", id: "thread-1" });
  openGlancePath("/finances");
  expect(h.push).toHaveBeenLastCalledWith("/finances");
});
