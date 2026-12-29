// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type {
  TodayGlance,
  TodayGlanceChecklistItem,
  TodayGlanceItem,
  TodayGlanceSource,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShownPage } from "../../navigation/shown";
import { createMobileQueryClient, errorMessage } from "../tasks/data";
import { openGlancePath, stillSyncingLine, useTodayData } from "./live-data";
import * as savedToday from "./saved-today";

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
  alerts: vi.fn(),
  platform: { OS: "ios" },
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push },
    useFocusEffect: (callback: () => undefined | (() => void)) => useEffect(callback, [callback]),
  };
});
vi.mock("react-native", () => ({
  Platform: h.platform,
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      h.listener = listener;
      return { remove: h.remove };
    },
  },
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../notifications/events", () => ({ refreshDueAlerts: h.alerts }));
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
    verdict: {
      kind: "stale",
      count: 0,
      lastCheckedAt: "2026-12-07T06:10:00Z",
      uncheckedWorkspace: null,
    },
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
  decisionRevision: "3",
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

const scheduleIdentity = { id: decision.recordId, workspace: decision.workspace };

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
    undoScheduleProposal: vi.fn(async () => ({})),
    getScheduleProposal: vi.fn(async () => ({
      ...scheduleIdentity,
      status: "accepted",
      decisionRevision: "4",
    })),
    listConnectors: vi.fn(async () => [
      { id: "google", mailEnabled: true, calendarEnabled: true, health: { state: "retrying" } },
      { id: "work", mailEnabled: false, calendarEnabled: true, health: { state: "ready" } },
    ]),
    syncConnector: vi.fn(async () => ({ changed: 0, pending: true, nextSyncAt: null })),
    listFinanceAccounts: vi.fn(async () => ({
      accounts: [
        { id: "checking", provider: "plaid", status: "connected", providerConnectionId: "link" },
        { id: "savings", provider: "plaid", status: "connected", providerConnectionId: "link" },
        { id: "cash", provider: "manual", status: "manual", providerConnectionId: null },
      ],
    })),
    syncFinanceAccount: vi.fn(async () => 0),
  };
}

/** The mounted hook, for branches no Consumer button reaches. */
let hook: ReturnType<typeof useTodayData>;
function Consumer() {
  const data = useTodayData();
  hook = data;
  const [pulled, setPulled] = useState("");
  const [decided, setDecided] = useState("");
  return (
    <>
      <span>{data.glance ? "Loaded" : "Waiting"}</span>
      <span>{pulled}</span>
      <span>{decided}</span>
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
      <button type="button" onClick={() => void data.retrySource("finances")}>
        Retry finances
      </button>
      <button type="button" onClick={() => void data.retryLoad()}>
        Try again
      </button>
      <button
        type="button"
        onClick={() =>
          void data.decide(decision, "accept").then((result) => setDecided(JSON.stringify(result)))
        }
      >
        Yes
      </button>
    </>
  );
}
const clients: QueryClient[] = [];
function mount(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  clients.push(client);
  const view = render(
    <QueryClientProvider client={client}>
      <Consumer />
    </QueryClientProvider>,
  );
  return { ...view, client };
}
const lastAction = (mock: ReturnType<typeof vi.fn>) =>
  (mock.mock.lastCall?.[1] as ToastOptions | undefined)?.action;
const withUndo = () =>
  expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) });

beforeEach(() => {
  vi.clearAllMocks();
  // Checked-at lines name the day relative to now; only Date is faked so waitFor keeps real timers.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T08:00:00Z"));
  h.owner = "owner";
  current = glance();
  server();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

it("checks a daily-checklist task through the Tasks completion contract with a ten-second Undo", async () => {
  mount();
  await screen.findByText("Loaded");
  const reads = h.api.getTodayGlance.mock.calls.length;
  fireEvent.click(screen.getByText("Check task"));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Task completed", withUndo()));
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
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Task reopened", withUndo()));
  expect(h.api.reopenTask).toHaveBeenCalledWith(taskId, { expectedRevision: 3 });
  // Undo completes the reopened revision through the shared Tasks completion contract, which
  // owns its own toast (with its own Undo) rather than a generic "Action undone".
  act(() => lastAction(h.toast.success)?.onClick());
  await waitFor(() =>
    expect(h.api.completeTask).toHaveBeenCalledWith(taskId, { expectedRevision: 4 }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Task completed", withUndo()),
  );
  expect(h.toast.success).not.toHaveBeenCalledWith("Action undone", expect.anything());

  fireEvent.click(screen.getByText("Check reminder"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reminder completed", withUndo()),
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

it("says a new failure on return, after recovering while another workspace was open", async () => {
  const view = mount();
  const page = (shown: boolean) => (
    <QueryClientProvider client={view.client}>
      <ShownPage shown={shown}>
        <Consumer />
      </ShownPage>
    </QueryClientProvider>
  );
  view.rerender(page(true));
  await screen.findByText("Loaded");
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  await act(async () => h.listener?.("active"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  view.rerender(page(false));
  h.api.getTodayGlance.mockResolvedValue(current);
  await act(async () => h.listener?.("active"));
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("today-glance-owner"));
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  await act(async () => h.listener?.("active"));
  expect(h.toast.error).toHaveBeenCalledOnce();
  view.rerender(page(true));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
});

it("keeps an independent background failure visible during a Mail retry", async () => {
  const view = mount();
  await screen.findByText("Loaded");
  let release = () => {};
  h.api.listConnectors.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
  );
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  fireEvent.click(screen.getByText("Retry mail"));
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Checking Mail…");
  await act(async () => h.listener?.("active"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Today couldn’t refresh.",
      expect.objectContaining({ id: "today-glance-owner" }),
    ),
  );
  act(release);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t check Mail", {
      id: "toast-1",
      description: errorMessage(new Error("offline")),
    }),
  );
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  expect(h.toast.error).toHaveBeenCalledTimes(2);
  expect(h.toast.dismiss).not.toHaveBeenCalledWith("today-glance-owner");
});

it("retries a failed source by syncing its workspace, with one Sonner lifecycle", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Mail still couldn’t be checked",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Checking Mail…");
  // Only Mail connectors sync, and a failure that is not a reconnect gives no Settings advice.
  expect(h.api.syncConnector).toHaveBeenCalledExactlyOnceWith("google");
  expect(lastAction(h.toast.error)).toBeUndefined();
  expect(h.toast.error).not.toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ description: expect.stringMatching(/reconnect/i) }),
  );

  // A connector that needs reconnecting is not synced; the result points to Settings.
  h.api.listConnectors.mockResolvedValue([
    { id: "google", mailEnabled: true, calendarEnabled: true, health: { state: "reconnect" } },
  ]);
  h.api.syncConnector.mockClear();
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Mail needs to be reconnected",
      expect.objectContaining({ action: expect.objectContaining({ label: "Settings" }) }),
    ),
  );
  expect(h.api.syncConnector).not.toHaveBeenCalled();
  act(() => lastAction(h.toast.error)?.onClick());
  expect(h.push).toHaveBeenCalledWith("/settings/mail");

  // A stale source is still syncing: an informational result with no reconnect advice, and a
  // check from an earlier day names the day.
  current = glance({
    sources: [{ workspace: "mail", coverage: "stale", checkedAt: "2026-12-07T06:10:00Z" }],
  });
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("Mail is still syncing", {
      id: "toast-1",
      description: "Still syncing · last checked yesterday 6:10",
    }),
  );

  current = glance({
    sources: [{ workspace: "mail", coverage: "covered", checkedAt: "2026-12-07T06:20:00Z" }],
  });
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Mail checked", { id: "toast-1" }),
  );
});

it("ignores a second Retry tap while the same source is still being checked", async () => {
  mount();
  await screen.findByText("Loaded");
  let release = () => {};
  h.api.listConnectors.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () =>
          resolve([
            { id: "google", mailEnabled: true, calendarEnabled: true, health: { state: "ready" } },
          ]);
      }),
  );
  fireEvent.click(screen.getByText("Retry mail"));
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() => expect(h.api.listConnectors).toHaveBeenCalledOnce());
  // Another workspace is not blocked by Mail's retry.
  fireEvent.click(screen.getByText("Retry finances"));
  await waitFor(() => expect(h.api.listFinanceAccounts).toHaveBeenCalledOnce());
  act(() => release());
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Mail still couldn’t be checked",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(h.toast.loading.mock.calls.filter(([title]) => title === "Checking Mail…")).toHaveLength(
    1,
  );
  expect(h.api.syncConnector).toHaveBeenCalledOnce();

  // Once the first retry settles, the source can be retried again.
  fireEvent.click(screen.getByText("Retry mail"));
  await waitFor(() => expect(h.api.listConnectors).toHaveBeenCalledTimes(2));
});

it("syncs each connected finance link once when Finances is retried", async () => {
  current = glance({
    sources: [{ workspace: "finances", coverage: "failed", checkedAt: null }],
  });
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Retry finances"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Finances still couldn’t be checked",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(h.api.syncFinanceAccount).toHaveBeenCalledExactlyOnceWith("savings");
});

it("treats the initial-load Try again as an explicit refresh with one toast", async () => {
  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  mount();
  await waitFor(() => expect(h.api.getTodayGlance).toHaveBeenCalled());
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Today still couldn’t load",
      expect.objectContaining({ id: "toast-1" }),
    ),
  );
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Checking your day…");
  h.api.getTodayGlance.mockResolvedValue(current);
  fireEvent.click(screen.getByText("Try again"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Today is up to date", { id: "toast-1" }),
  );
  await screen.findByText("Loaded");
});

it("answers an agent decision and rereads the decision, task and calendar reads", async () => {
  const { client } = mount();
  await screen.findByText("Loaded");
  for (const queryKey of [["decisions", "owner"], ["calendar", "owner"], ["tasks"]])
    client.setQueryData(queryKey, {});
  fireEvent.click(screen.getByText("Yes"));
  // The shared DecisionStack owns the toast; the hook reports the result and its inverse.
  await screen.findByText(JSON.stringify({ outcome: "applied", title: "Schedule updated" }));
  expect(h.toast.loading).not.toHaveBeenCalledWith("Saving decision…");
  expect(h.api.answerScheduleProposal).toHaveBeenCalledWith(
    "calendar",
    decision.recordId,
    "accept",
    "3",
  );
  await waitFor(() =>
    expect(client.getQueryState(["decisions", "owner"])?.isInvalidated).toBe(true),
  );
  expect(client.getQueryState(["calendar", "owner"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["tasks"])?.isInvalidated).toBe(true);
});

it("undoes an answered agent decision through the proposal's undo and rereads", async () => {
  const { client } = mount();
  await screen.findByText("Loaded");
  const result = await act(() => hook.decide(decision, "accept"));
  if (result.outcome !== "applied" || !result.undo) throw new Error("Expected an Undo");
  client.setQueryData(["decisions", "owner"], {});
  h.api.getScheduleProposal.mockResolvedValueOnce({
    ...scheduleIdentity,
    status: "pending",
    decisionRevision: "5",
  });
  await expect(act(() => result.undo?.() as Promise<unknown>)).resolves.toBe("undone");
  expect(h.api.undoScheduleProposal).toHaveBeenCalledWith("calendar", decision.recordId, "4");
  expect(client.getQueryState(["decisions", "owner"])?.isInvalidated).toBe(true);
  // A refused undo leaves the answer: the proposal still reads as accepted.
  h.api.undoScheduleProposal.mockRejectedValueOnce(
    Object.assign(new Error("passed"), { status: 409 }),
  );
  await expect(act(() => result.undo?.() as Promise<unknown>)).resolves.toBe("refused");
  h.api.undoScheduleProposal.mockRejectedValueOnce(new Error("offline"));
  h.api.getScheduleProposal.mockResolvedValueOnce({ ...scheduleIdentity, status: "stale" });
  await expect(act(() => result.undo?.() as Promise<unknown>)).resolves.toBe("changed");
  h.api.undoScheduleProposal.mockRejectedValueOnce(new Error("offline"));
  h.api.getScheduleProposal.mockRejectedValueOnce(new Error("offline"));
  await expect(act(() => result.undo?.() as Promise<unknown>)).resolves.toBe("failed");
  h.api.undoScheduleProposal.mockRejectedValueOnce(new Error("offline"));
  await expect(act(() => result.undo?.() as Promise<unknown>)).resolves.toBe("failed");
});

it("refuses a saved decision Undo before making a request after an account switch", async () => {
  const view = mount();
  await screen.findByText("Loaded");
  const result = await act(() => hook.decide(decision, "accept"));
  if (result.outcome !== "applied" || !result.undo) throw new Error("Expected an Undo");
  h.owner = "other";
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  await expect(result.undo()).resolves.toBe("refused");
  expect(h.api.undoScheduleProposal).not.toHaveBeenCalled();
});

it("keeps a decision answered in one account out of the next account", async () => {
  let answer: (() => void) | undefined;
  h.api.answerScheduleProposal.mockImplementation(
    () =>
      new Promise((resolve) => {
        answer = () => resolve({});
      }),
  );
  const view = mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Yes"));
  await waitFor(() => expect(answer).toBeDefined());
  h.owner = "other";
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  view.client.setQueryData(["decisions", "owner"], {});
  await act(async () => answer?.());
  await screen.findByText(JSON.stringify({ outcome: "abandoned" }));
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(view.client.getQueryState(["decisions", "owner"])?.isInvalidated).toBe(false);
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

it("routes record paths directly on Expo web, which mounts no link opener", () => {
  h.platform.OS = "web";
  try {
    openGlancePath(`/calendar?event=${taskId}`);
    expect(h.push).toHaveBeenLastCalledWith({
      pathname: "/calendar-event",
      params: { id: taskId },
    });
    openGlancePath("/mail?thread=thread-1");
    expect(h.push).toHaveBeenLastCalledWith("/mail?thread=thread-1");
    expect(h.offer).not.toHaveBeenCalled();
  } finally {
    h.platform.OS = "ios";
  }
});

it("says a stale source has not been checked yet when it has no checked-at time", () => {
  expect(stillSyncingLine({ checkedAt: null }, "UTC")).toBe("Still syncing · not checked yet");
  expect(
    stillSyncingLine(
      { checkedAt: "2026-12-08T06:10:00Z" },
      "UTC",
      new Date("2026-12-08T08:00:00Z"),
    ),
  ).toBe("Still syncing · last checked 6:10");
});

it("unchecks a done reminder by reopening it with an Undo that completes it again", async () => {
  mount();
  await screen.findByText("Loaded");
  await act(() => hook.toggleChecklist(checklistItem("reminder", true)));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reminder reopened", withUndo()),
  );
  expect(h.api.completeReminder).toHaveBeenCalledWith(reminderId, false, "v1");
  act(() => lastAction(h.toast.success)?.onClick());
  await waitFor(() =>
    expect(h.api.completeReminder).toHaveBeenLastCalledWith(reminderId, true, "v1+"),
  );
  expect(h.api.reopenTask).not.toHaveBeenCalled();
});

it("raises one Sonner error when the task cannot be read or reopened, and writes nothing else", async () => {
  mount();
  await screen.findByText("Loaded");
  h.api.getTask.mockRejectedValueOnce(new Error("Task is gone"));
  await act(() => hook.toggleChecklist(checklistItem("task", true)));
  expect(h.toast.error).toHaveBeenCalledWith("Couldn’t reopen this task", {
    description: errorMessage(new Error("Task is gone")),
  });
  expect(h.api.reopenTask).not.toHaveBeenCalled();

  h.api.getTask.mockRejectedValueOnce(new Error("Task is gone"));
  await act(() => hook.complete({ kind: "task", recordId: taskId }));
  expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t complete this task", {
    description: errorMessage(new Error("Task is gone")),
  });
  expect(h.api.completeTask).not.toHaveBeenCalled();

  h.api.reopenTask.mockRejectedValueOnce(new Error("Someone changed this task"));
  await act(() => hook.toggleChecklist(checklistItem("task", true)));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t reopen this task", {
      id: "toast-1",
      description: errorMessage(new Error("Someone changed this task")),
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(screen.queryByText(/Couldn’t reopen/)).toBeNull();
});

it("completes only tasks and reminders; other glance rows are not completable", async () => {
  mount();
  await screen.findByText("Loaded");
  await act(() => hook.complete({ kind: "event", recordId: taskId }));
  expect(h.api.getTask).not.toHaveBeenCalled();
  expect(h.api.getReminder).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
});

it("drops a reopen result that lands after the account changed", async () => {
  let finish: (() => void) | undefined;
  h.api.reopenTask.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ id: taskId, lifecycle: "open", revision: 4 });
      }),
  );
  const view = mount();
  await screen.findByText("Loaded");
  act(() => void hook.toggleChecklist(checklistItem("task", true)));
  await waitFor(() => expect(finish).toBeDefined());
  h.owner = "other";
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  await act(async () => finish?.());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1"));
  expect(h.toast.success).not.toHaveBeenCalled();
});

it.each(["mail", "finances"] as const)(
  "reports only the %s action error when React publishes the failed retry over cached data",
  async (workspace) => {
    const view = mount();
    await screen.findByText("Loaded");
    const error = new Error("offline");
    h.api.getTodayGlance.mockRejectedValue(error);
    await act(() => hook.retrySource(workspace));
    // Publish the query state even when notifyManager would run after the assertion.
    view.rerender(
      <QueryClientProvider client={view.client}>
        <Consumer />
      </QueryClientProvider>,
    );
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      workspace === "finances" ? "Couldn’t check Finances" : "Couldn’t check Mail",
      { id: "toast-1", description: errorMessage(error) },
    );
    expect(screen.getByText("Loaded")).toBeVisible();
    expect(screen.queryByText(/Couldn’t check/)).toBeNull();
    // A later background failure still gets its own feedback, even for the same error.
    await act(async () => h.listener?.("active"));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Today couldn’t refresh.",
        expect.objectContaining({ id: "today-glance-owner" }),
      ),
    );
  },
);
it("reports a Retry whose reread fails, and a source missing from the glance as checked", async () => {
  const view = mount();
  await screen.findByText("Loaded");
  // Calendar has no source on this glance: syncing its calendar connectors settles it.
  await act(() => hook.retrySource("calendar"));
  expect(h.api.syncConnector).toHaveBeenCalledTimes(2);
  expect(h.toast.success).toHaveBeenCalledWith("Calendar checked", { id: "toast-1" });

  h.api.getTodayGlance.mockRejectedValue(new Error("offline"));
  await act(() => hook.retrySource("mail"));
  // Flush the cached-glance observer even if its scheduled notification hasn't run yet.
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  expect(h.toast.loading).toHaveBeenLastCalledWith("Checking Mail…");
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Couldn’t check Mail", {
    id: "toast-1",
    description: errorMessage(new Error("offline")),
  });
  expect(h.toast.success).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Couldn’t check Mail|Today couldn’t refresh/)).toBeNull();

  // A separate background read still needs its own retry, even with the same error.
  await act(async () => h.listener?.("active"));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  expect(h.toast.error).toHaveBeenLastCalledWith("Today couldn’t refresh.", {
    id: "today-glance-owner",
    description: "Showing what was last checked.",
    action: { label: "Retry", onClick: expect.any(Function) },
  });
});

it("advises reconnecting a source that is not connected or whose finance link needs sign-in", async () => {
  current = glance({
    sources: [
      { workspace: "tasks", coverage: "not_connected", checkedAt: null },
      { workspace: "finances", coverage: "failed", checkedAt: null },
    ],
  });
  h.api.listFinanceAccounts.mockResolvedValue({
    accounts: [
      { id: "card", provider: "plaid", status: "connected", providerConnectionId: null },
      { id: "loan", provider: "plaid", status: "needs_reauth", providerConnectionId: "old" },
    ],
  });
  mount();
  await screen.findByText("Loaded");
  await act(() => hook.retrySource("tasks"));
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Tasks needs to be reconnected",
    expect.objectContaining({ id: "toast-1", description: "Open Settings to reconnect it." }),
  );
  await act(() => hook.retrySource("finances"));
  // An account without a link id syncs by its own id; one needing sign-in is not synced.
  expect(h.api.syncFinanceAccount).toHaveBeenCalledExactlyOnceWith("card");
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Finances needs to be reconnected",
    expect.objectContaining({ id: "toast-1" }),
  );
  act(() => lastAction(h.toast.error)?.onClick());
  expect(h.push).toHaveBeenLastCalledWith("/finance-setup");
});

it("still rereads the glance when the workspace sync cannot start", async () => {
  mount();
  await screen.findByText("Loaded");
  const reads = h.api.getTodayGlance.mock.calls.length;
  h.api.listConnectors.mockRejectedValueOnce(new Error("offline"));
  await act(() => hook.retrySource("mail"));
  expect(h.api.getTodayGlance.mock.calls.length).toBeGreaterThan(reads);
  expect(h.toast.error).toHaveBeenLastCalledWith(
    "Mail still couldn’t be checked",
    expect.objectContaining({ id: "toast-1" }),
  );
});

it("dismisses Retry and Try again results that land after the account changed", async () => {
  let release: (() => void) | undefined;
  h.api.listConnectors.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve([]);
      }),
  );
  const view = mount();
  await screen.findByText("Loaded");
  act(() => void hook.retrySource("mail"));
  await waitFor(() => expect(release).toBeDefined());
  let reread: (() => void) | undefined;
  h.api.getTodayGlance.mockImplementation(
    () =>
      new Promise((resolve) => {
        reread = () => resolve(current);
      }),
  );
  act(() => void hook.retryLoad());
  h.owner = "other";
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  await act(async () => release?.());
  await waitFor(() => expect(reread).toBeDefined());
  await act(async () => reread?.());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledTimes(2));
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports a stale or unconfirmed decision and ignores rows that are not schedule decisions", async () => {
  mount();
  await screen.findByText("Loaded");
  h.api.answerScheduleProposal.mockRejectedValue(new Error("Lost response"));
  h.api.getScheduleProposal.mockResolvedValueOnce({ ...scheduleIdentity, status: "stale" });
  await act(async () =>
    expect(await hook.decide(decision, "decline")).toEqual({ outcome: "stale" }),
  );
  h.api.getScheduleProposal.mockResolvedValueOnce({
    ...scheduleIdentity,
    status: "pending",
    decisionRevision: "3",
  });
  await act(async () =>
    expect(await hook.decide(decision, "decline")).toEqual({ outcome: "unconfirmed" }),
  );
  h.api.answerScheduleProposal.mockResolvedValue({});
  h.api.getScheduleProposal.mockResolvedValueOnce({
    ...scheduleIdentity,
    status: "declined",
    decisionRevision: "4",
  });
  await act(async () =>
    expect(await hook.decide(decision, "decline")).toEqual({
      outcome: "applied",
      title: "Proposal declined",
      undo: expect.any(Function),
    }),
  );
  // Toasts belong to the shared stack, not the hook.
  expect(h.toast.info).not.toHaveBeenCalled();

  h.api.answerScheduleProposal.mockClear();
  await act(async () =>
    expect(await hook.decide({ ...decision, workspace: "mail" }, "accept")).toEqual({
      outcome: "unconfirmed",
    }),
  );
  expect(h.api.answerScheduleProposal).not.toHaveBeenCalled();
});

it("completes a reopened task once however often its Undo is pressed", async () => {
  mount();
  await screen.findByText("Loaded");
  fireEvent.click(screen.getByText("Uncheck task"));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Task reopened", withUndo()));
  const undo = lastAction(h.toast.success);
  act(() => {
    undo?.onClick();
    undo?.onClick();
  });
  await waitFor(() => expect(h.api.completeTask).toHaveBeenCalledOnce());
});

it("drops a reopen failure that lands after the account changed", async () => {
  let fail: (() => void) | undefined;
  h.api.reopenTask.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (fail = () => reject(new Error("Changed")))),
  );
  const view = mount();
  await screen.findByText("Loaded");
  act(() => void hook.toggleChecklist(checklistItem("task", true)));
  await waitFor(() => expect(fail).toBeDefined());
  h.owner = "other";
  view.rerender(
    <QueryClientProvider client={view.client}>
      <Consumer />
    </QueryClientProvider>,
  );
  await act(async () => fail?.());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledWith("toast-1"));
  expect(h.toast.error).not.toHaveBeenCalledWith("Couldn’t reopen this task", expect.anything());
});

describe("opening Today", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function openWithCopy(age: number | null) {
    // The device and the account use the same clock. A change of zone asks for a different day.
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "UTC",
    } as Intl.ResolvedDateTimeFormatOptions);
    const saved = age === null ? null : { glance: glance(), savedAt: Date.now() - age };
    const read = vi.spyOn(savedToday, "readSavedToday").mockReturnValue(saved);
    const forget = vi.spyOn(savedToday, "forgetToday").mockImplementation(() => {
      read.mockReturnValue(null);
    });
    const client = createMobileQueryClient();
    client.setQueryDefaults(["today"], { retryDelay: 0 });
    mount(client);
    expect(screen.getByText(saved ? "Loaded" : "Waiting")).toBeVisible();
    return { client, forget };
  }

  it.each([null, 5_000, 45_000])(
    "shows any saved copy immediately and makes one read (age in ms: %s)",
    async (age) => {
      current = glance({ handledCount: 1 });
      openWithCopy(age);
      await waitFor(() => expect(hook.glance?.handledCount).toBe(1));
      expect(h.api.getTodayGlance).toHaveBeenCalledOnce();
    },
  );

  it.each([401, 403])("clears the saved day when the opening read returns %i", async (status) => {
    h.api.getTodayGlance.mockRejectedValue(
      new ApiClientError({ status, code: "DENIED", message: "Denied" }),
    );
    const { client, forget } = openWithCopy(45_000);
    await waitFor(() => expect(forget).toHaveBeenCalledOnce());
    expect(hook.glance).toBeUndefined();
    expect(hook.accessDenied).toBe(true);
    expect(client.getQueryData(["today", "owner", "glance"])).toBeUndefined();
  });

  it("keeps the saved day through an outage and recovers on Retry", async () => {
    h.api.getTodayGlance.mockRejectedValue(new TypeError("offline"));
    const { forget } = openWithCopy(45_000);
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
    expect(h.api.getTodayGlance).toHaveBeenCalledTimes(2);
    expect(hook.glance?.handledCount).toBe(0);
    expect(forget).not.toHaveBeenCalled();
    h.api.getTodayGlance.mockResolvedValue(glance({ handledCount: 1 }));
    act(() => lastAction(h.toast.error)?.onClick());
    await waitFor(() => expect(hook.glance?.handledCount).toBe(1));
    expect(h.api.getTodayGlance).toHaveBeenCalledTimes(3);
    expect(h.toast.dismiss).toHaveBeenCalledWith("today-glance-owner");
    expect(h.api.syncConnector).not.toHaveBeenCalled();
  });
});

it("rereads Today only when the app becomes active, and opens a bare query path at the root", async () => {
  mount();
  await screen.findByText("Loaded");
  const reads = h.api.getTodayGlance.mock.calls.length;
  await act(async () => h.listener?.("background"));
  expect(h.api.getTodayGlance.mock.calls.length).toBe(reads);
  openGlancePath("?from=widget");
  expect(h.push).toHaveBeenLastCalledWith("/");
});

it("asks for the day where the phone is as soon as nohmi opens after landing", async () => {
  h.api.getTodayGlance.mockImplementation(async (timeZone = "UTC") => glance({ timeZone }));
  const { client } = mount();
  await screen.findByText("Loaded");
  const landed = vi
    .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
    .mockReturnValue({ timeZone: "America/Chicago" } as Intl.ResolvedDateTimeFormatOptions);
  h.api.getTodayGlance.mockClear();
  act(() => h.listener?.("active"));
  await waitFor(() =>
    expect(client.getQueryData(["today", "owner", "glance"])).toMatchObject({
      timeZone: "America/Chicago",
    }),
  );
  expect(h.api.getTodayGlance).toHaveBeenCalledExactlyOnceWith("America/Chicago");
  landed.mockRestore();
});

it("opens a reminder Today lists on the reminder itself", () => {
  h.push.mockClear();
  h.platform.OS = "web";
  try {
    openGlancePath(`/tasks?reminder=${reminderId}`);
    expect(h.push).toHaveBeenCalledExactlyOnceWith({
      pathname: "/task-editor",
      params: expect.objectContaining({ id: reminderId, kind: "reminder" }),
    });
  } finally {
    h.platform.OS = "ios";
  }
});
