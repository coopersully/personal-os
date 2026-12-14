// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { WeeklyCheckIn } from "./weekly-check-in";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
const h = vi.hoisted(() => ({
  getWeeklyReview: vi.fn(),
  acceptWeeklyFollowUp: vi.fn(),
  loading: vi.fn(() => "followup"),
  success: vi.fn(),
  error: vi.fn(),
  push: vi.fn(),
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/action-toast", () => import("../../../test/action-toast"));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({ state: { user: { id: "demo" } }, session: { api: () => h } }),
}));
const latest = {
  saved: true,
  periodStart: "2026-11-15",
  periodEnd: "2026-11-22",
  timezone: "UTC",
  observedAt: "2026-11-22T12:00:00Z",
  tasks: { due: 4, completedByEnd: 1, completedDuringWeek: 2 },
  reminders: null,
  goals: [{ id: "outline", title: "Finish outline", progress: 40 }],
  financeGoals: [
    { id: "trip", name: "Trip", targetAmount: 500, currentAmount: 125 },
    { id: "buffer", name: "Buffer", targetAmount: 0, currentAmount: 0 },
  ],
};
const clients: QueryClient[] = [];
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <WeeklyCheckIn />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Weekly check-in" }));
}
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  vi.resetAllMocks();
});
it("carries forward the saved week's unfinished tasks, recovers from failure and opens the confirmed task", async () => {
  h.getWeeklyReview.mockResolvedValue(latest);
  h.acceptWeeklyFollowUp
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({ task: { id: "new-task" } });
  open();
  const follow = await screen.findByRole("button", {
    name: "Create follow-up for unfinished tasks",
  });
  for (const text of [
    "Unavailable",
    "Finish outline",
    "40%",
    "Trip",
    "25% of target",
    "Buffer",
    "No target set",
  ])
    expect(screen.getByText(text)).toBeVisible();
  fireEvent.click(follow);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Try again"), { id: "followup" }),
  );
  expect(screen.queryByText(/Couldn’t create the follow-up/)).toBeNull();
  fireEvent.click(follow);
  await waitFor(() => expect(h.success).toHaveBeenCalledOnce());
  expect(h.acceptWeeklyFollowUp).toHaveBeenLastCalledWith("2026-11-15", "tasks");
  h.success.mock.calls[0]?.[1].action.onClick();
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/task-editor",
    params: { kind: "task", id: "new-task" },
  });
  expect(screen.queryByText("Follow-up ready")).toBeNull();
});
it.each([
  404, 503,
])("navigates to a missing or unavailable previous week (%i) and back", async (status) => {
  h.getWeeklyReview.mockImplementation(async (week?: string) => {
    if (week) throw new ApiClientError({ status, code: "unavailable", message: "unavailable" });
    return {
      ...latest,
      goals: [],
      financeGoals: null,
      tasks: null,
      reminders: { due: 1, completedByEnd: 1, completedDuringWeek: 1 },
    };
  });
  open();
  expect(await screen.findByText("No active personal goals.")).toBeVisible();
  expect(screen.getByText("Financial goals unavailable.")).toBeVisible();
  expect(screen.queryByText(/Create follow-up/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
  expect(
    await screen.findByText(
      status === 404 ? "No saved check-in for this week." : "Weekly check-in unavailable.",
    ),
  ).toBeVisible();
  expect(h.getWeeklyReview).toHaveBeenLastCalledWith("2026-11-08");
  fireEvent.click(screen.getByRole("button", { name: "Latest week" }));
  expect(await screen.findByText("Nov 15 – Nov 22")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close weekly check-in" }));
  expect(screen.queryByText("Nov 15 – Nov 22")).toBeNull();
});
