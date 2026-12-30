// @vitest-environment jsdom
import type { WeekPlan } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { plannedTime, WeekPlanScreen } from "./week-plan-screen";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

const card = {
  id: "00000000-0000-4000-8000-000000000001",
  decisionRevision: "1",
  status: "pending" as const,
  taskId: "00000000-0000-4000-8000-000000000011",
  title: "Renew passport",
  reason: "Due Thursday.",
  startsAt: "2026-03-03T14:00:00Z",
  endsAt: "2026-03-03T15:00:00Z",
};
const base: WeekPlan = {
  weekOf: "2026-03-02",
  timezone: "America/New_York",
  revision: 0,
  skipped: false,
  automatic: true,
  due: false,
  prepared: null,
  pickedBy: "due_and_priority",
  calendarReady: true,
  cards: [],
  suggestions: [],
  leftOut: [],
};
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  schedules: [] as unknown[],
  api: {
    getWeekPlan: vi.fn(),
    prepareWeekPlan: vi.fn(),
    skipWeekPlan: vi.fn(),
    setWeekPlanAutomatic: vi.fn(),
    updateTask: vi.fn(),
    answerScheduleProposal: vi.fn(),
    getScheduleProposal: vi.fn(),
    undoScheduleProposal: vi.fn(),
  },
}));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-glass-effect", () => ({}));
vi.mock("expo-router", () => ({ Stack: { Screen: () => null }, router: {} }));
vi.mock("../manager/conversation-draft", () => ({ managerDraft: {} }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../components/workspace-chrome", () => ({ WorkspaceChrome: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("./data", () => ({ errorMessage: () => "Refresh and try again." }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner" } },
    session: {
      api: () => ({
        ...h.api,
        getCoordinatorHostSetup: async () => ({ bootstrap: "", schedules: h.schedules }),
      }),
    },
  }),
}));

function open(...plans: WeekPlan[]) {
  for (const plan of plans.slice(0, -1)) h.api.getWeekPlan.mockResolvedValueOnce(plan);
  h.api.getWeekPlan.mockResolvedValue(plans.at(-1));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WeekPlanScreen />
    </QueryClientProvider>,
  );
}
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

beforeEach(() => {
  h.schedules = [];
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  h.toast.loading.mockReturnValue("toast");
});

it("asks for times only when the person plans, with no agent needed", async () => {
  const { id: _id, decisionRevision: _revision, status: _status, ...suggestion } = card;
  const ready = { ...base, suggestions: [suggestion] };
  const prepared = { ...base, revision: 1, cards: [card] };
  h.api.prepareWeekPlan.mockResolvedValue(prepared);
  open(ready, prepared);
  expect(await screen.findByText("Week of March 2")).toBeTruthy();
  expect(screen.getByText(/room for 1 task\./)).toBeTruthy();
  expect(screen.queryByText(/Do “Renew passport”/)).toBeNull();
  expect(screen.queryByText("Prepare on Sundays")).toBeNull();
  await press("Plan my week");
  expect(await screen.findByText(/Do “Renew passport” Tue 9:00\sAM – 10:00\sAM\?/)).toBeTruthy();
  expect(h.api.prepareWeekPlan).toHaveBeenCalledWith({
    weekOf: base.weekOf,
    expectedRevision: 0,
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("1 time to look at", expect.anything()),
  );
  // The result lives in the toast, never beside the controls.
  expect(screen.queryByText("1 time to look at")).toBeNull();
});

it("answers a card through the shared schedule decision", async () => {
  h.api.answerScheduleProposal.mockResolvedValue({});
  h.api.getScheduleProposal.mockResolvedValue({
    ...card,
    workspace: "tasks",
    sourceId: card.taskId,
    decisionRevision: "2",
    status: "accepted",
  });
  open({ ...base, cards: [card] }, { ...base, cards: [{ ...card, status: "accepted" }] });
  await press(/^Add to my week: Do “Renew passport”/);
  await waitFor(() =>
    expect(h.api.answerScheduleProposal).toHaveBeenCalledWith("tasks", card.id, "accept", "1"),
  );
  expect(
    await screen.findByText(
      `Renew passport · ${plannedTime({ ...card, status: "accepted" }, "America/New_York")}`,
    ),
  ).toBeTruthy();
  expect(screen.getByText("Your week is planned.")).toBeTruthy();
});

it("asks how long one unknown task takes at a time", async () => {
  const unknown = (taskId: string, title: string) => ({
    taskId,
    taskRevision: 3,
    title,
    why: "needs_estimate" as const,
    estimateMinutes: null,
    dueAt: null,
  });
  h.api.updateTask.mockResolvedValue({});
  open({
    ...base,
    leftOut: [
      unknown("task-1", "Clean garage"),
      unknown("task-2", "Paint fence"),
      { ...unknown("task-3", "Sort photos"), why: "week_full", estimateMinutes: 30 },
    ],
  });
  expect(await screen.findByText("Clean garage")).toBeTruthy();
  expect(screen.queryByText(/Paint fence/)).toBeNull();
  expect(screen.getByText("Sort photos · the week is full enough")).toBeTruthy();
  await press("30 min");
  await waitFor(() =>
    expect(h.api.updateTask).toHaveBeenCalledWith("task-1", {
      expectedRevision: 3,
      estimateMinutes: 30,
    }),
  );
});

it("skips the week with Undo and brings it back", async () => {
  const skipped = { ...base, revision: 1, skipped: true };
  h.api.skipWeekPlan.mockResolvedValueOnce(skipped).mockResolvedValue({ ...base, revision: 2 });
  open(base, skipped);
  await press("Skip this week");
  expect(await screen.findByText(/You skipped this week/)).toBeTruthy();
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Week skipped", expect.anything()),
  );
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Plan this week" }).getAttribute("aria-disabled"),
    ).not.toBe("true"),
  );
  await press("Plan this week");
  await waitFor(() =>
    expect(h.api.skipWeekPlan).toHaveBeenLastCalledWith({
      weekOf: base.weekOf,
      expectedRevision: 1,
      skipped: false,
    }),
  );
});

it("says when a calendar is out of date and reports a failure in one toast", async () => {
  h.schedules = [{ id: "s", label: "nohmi", state: "active", version: 1, lastObservedAt: null }];
  h.api.setWeekPlanAutomatic.mockRejectedValue(new Error("offline"));
  open({ ...base, calendarReady: false });
  expect(await screen.findByText(/A calendar hasn’t updated lately/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Plan my week" })).toBeNull();
  fireEvent.click(await screen.findByLabelText("Prepare on Sundays"));
  await waitFor(() => expect(h.api.setWeekPlanAutomatic).toHaveBeenCalledWith(false));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t update your plan", {
      id: "toast",
      description: "Refresh and try again.",
    }),
  );
});

it("offers a retry when the plan can't be read", async () => {
  h.api.getWeekPlan.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(base);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WeekPlanScreen />
    </QueryClientProvider>,
  );
  await press("Try again");
  expect(await screen.findByText("Nothing needs a time this week.")).toBeTruthy();
});
