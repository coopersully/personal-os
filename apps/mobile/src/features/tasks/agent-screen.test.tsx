// @vitest-environment jsdom
import type { TasksAgentItem } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { undoOutcome } from "../decisions/undo-outcome";
import { TasksAgentScreen } from "./agent-screen";
import { tasksAgentAsk, tasksAgentQuestion } from "./task-decisions";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

function item(overrides: Partial<TasksAgentItem>): TasksAgentItem {
  return {
    id: "item-1",
    kind: "suggestion",
    status: "pending",
    revision: 1,
    action: "add",
    title: "Renew passport",
    taskId: null,
    dueAt: null,
    timezone: "UTC",
    notes: null,
    reason: null,
    mailMessageId: "message-1",
    mailThreadId: "thread-1",
    evidence: {
      kind: "mail_message",
      id: "message-1",
      summary: "The State Dept asked you to renew.",
    },
    addedBy: "Tasks agent on Claude",
    createdAt: "2026-12-14T15:00:00Z",
    answeredAt: null,
    undoUntil: null,
    undoneAt: null,
    ...overrides,
  };
}

const h = vi.hoisted(() => ({
  push: vi.fn(),
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  items: [] as unknown[],
  schedules: [] as unknown[],
  answer: vi.fn(),
  list: vi.fn(),
  undo: vi.fn(),
  cancel: vi.fn(async () => ({})),
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-crypto", () => ({ randomUUID: () => "key" }));
vi.mock("../sharing/invites", () => ({ useInviteDecisions: () => [] }));
vi.mock("expo-router", () => ({ router: { push: h.push }, Stack: { Screen: () => null } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner" } },
    session: {
      api: () => ({
        getTasksAgentSetup: async () => ({ bootstrap: "Run Tasks hourly", schedules: h.schedules }),
        listTasksAgentItems: h.list,
        answerTasksAgentItem: h.answer,
        undoTasksAgentItem: h.undo,
        cancelTasksAgent: h.cancel,
      }),
    },
  }),
}));
beforeEach(() => {
  h.schedules = [
    { id: "schedule-1", label: "Tasks agent", state: "active", version: 1, lastObservedAt: null },
  ];
  h.items = [];
  h.list.mockImplementation(async () => ({ items: h.items }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TasksAgentScreen />
    </QueryClientProvider>,
  );
}

it("asks one yes/no question per card", () => {
  expect(tasksAgentQuestion(item({}))).toBe("Add “Renew passport” to your tasks?");
  expect(tasksAgentQuestion(item({ action: "drop" }))).toBe(
    "Remove “Renew passport” from your tasks?",
  );
  expect(tasksAgentQuestion(item({ action: "reschedule", dueAt: "2026-12-19T12:00:00Z" }))).toMatch(
    /^Move “Renew passport” to .*19/,
  );
  // The buttons alone say whether the task goes, stays or moves.
  expect(tasksAgentAsk(item({}))).toMatchObject({ yesLabel: "Add task", noLabel: "Don’t add" });
  expect(tasksAgentAsk(item({ action: "drop" }))).toMatchObject({
    yesLabel: "Remove task",
    noLabel: "Keep task",
    destructive: true,
  });
  expect(
    tasksAgentAsk(item({ action: "reschedule", dueAt: "2026-12-19T12:00:00Z" })),
  ).toMatchObject({
    yesLabel: expect.stringMatching(/^Move to .*19/),
    noLabel: "Keep its date",
    effect: "The task stays either way. Only its due date changes.",
  });
  expect(undoOutcome({ status: 409 })).toBe("changed");
  expect(undoOutcome({ status: 403 })).toBe("refused");
  expect(undoOutcome(new Error("offline"))).toBe("failed");
});

it("changes how often it runs and disconnects through Sonner", async () => {
  mount();
  expect(await screen.findByText(/Your Tasks agent is connected/)).toBeVisible();
  expect(await screen.findByText("Nothing waiting.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Change how often it runs" }));
  expect(h.push).toHaveBeenCalledWith("/settings/agents/turn-on?agents=tasks");
  fireEvent.click(screen.getByRole("button", { name: "Disconnect this agent" }));
  await waitFor(() => expect(h.cancel).toHaveBeenCalledWith("schedule-1", 1));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Tasks agent disconnected", { id: "toast" }),
  );
  h.cancel.mockRejectedValueOnce(Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Disconnect this agent" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t disconnect this agent", {
      id: "toast",
      description: "Refresh and try again.",
    }),
  );
});

it("offers setup when no agent is connected", async () => {
  h.schedules = [];
  mount();
  expect(await screen.findByText(/Turn it on and it works/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Turn on the Tasks agent" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Disconnect this agent" })).toBeNull();
});

it("answers a Mail card from the stack and offers Undo in the same toast", async () => {
  h.items = [item({ dueAt: "2026-12-19T12:00:00Z" })];
  h.answer.mockResolvedValue({ outcome: "applied", item: item({ status: "accepted" }) });
  h.undo.mockResolvedValue({ item: item({}) });
  mount();
  expect(await screen.findByText("Add “Renew passport” to your tasks?")).toBeVisible();
  expect(screen.getByText("The State Dept asked you to renew.")).toBeVisible();
  fireEvent.click(
    screen.getByRole("button", { name: "Add task: Add “Renew passport” to your tasks?" }),
  );
  await waitFor(() =>
    expect(h.answer).toHaveBeenCalledWith("item-1", { answer: "yes", expectedRevision: 1 }),
  );
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  const [title, options] = h.toast.success.mock.calls[0] as unknown as [
    string,
    { action: { label: string; onClick: () => void } },
  ];
  expect(title).toBe("Task added");
  expect(options.action.label).toBe("Undo");
  options.action.onClick();
  await waitFor(() => expect(h.undo).toHaveBeenCalledWith("item-1"));
  expect(screen.queryByText("Task added")).toBeNull();
});

it("reports a changed card as stale and a refused Undo as changed", async () => {
  h.items = [item({ kind: "stale", action: "drop", reason: "No change since October." })];
  h.answer.mockResolvedValueOnce({ outcome: "stale", item: item({ status: "expired" }) });
  mount();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Keep task: Remove “Renew passport” from your tasks?",
    }),
  );
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith("The decision changed. Check the latest proposal.", {
      id: "toast",
    }),
  );
  h.answer.mockResolvedValueOnce({ outcome: "applied", item: item({ status: "declined" }) });
  h.undo.mockRejectedValueOnce({ status: 409 });
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Keep task: Remove “Renew passport” from your tasks?",
    }),
  );
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  const [title, options] = h.toast.success.mock.calls[0] as unknown as [
    string,
    { action: { onClick: () => void } },
  ];
  expect(title).toBe("Task kept");
  options.action.onClick();
  await waitFor(() => expect(h.undo).toHaveBeenCalledWith("item-1"));
});

it("lists tasks closed on evidence and reopens one through one Sonner toast", async () => {
  h.items = [
    item({
      kind: "close_out",
      status: "closed",
      action: "complete",
      taskId: "task-1",
      evidence: { kind: "mail_message", id: "m", summary: "Your renewal was received." },
    }),
    item({ id: "item-2", kind: "close_out", status: "undone", action: "complete", title: "Pay" }),
  ];
  h.undo.mockResolvedValueOnce({ item: item({ status: "undone" }) });
  mount();
  expect(await screen.findByText(/Your renewal was received/)).toBeVisible();
  expect(screen.getByText(/Reopened/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Undo Pay" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo Renew passport" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Reopened Renew passport", { id: "toast" }),
  );
  h.undo.mockRejectedValueOnce(Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Undo Renew passport" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t reopen", {
      id: "toast",
      description: "It may have changed. Refresh and try again.",
    }),
  );
  expect(screen.queryByText(/Couldn’t reopen/)).toBeNull();
});

it("offers a retry when the cards don't load, and shows them once they do", async () => {
  h.items = [item({})];
  h.list.mockRejectedValueOnce(Error("offline"));
  mount();
  const retry = await screen.findByRole("button", { name: "Retry decisions" });
  expect(screen.queryByText("Nothing waiting.")).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByText("Add “Renew passport” to your tasks?")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Retry decisions" })).toBeNull();
});
