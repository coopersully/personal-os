// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { isPlanningDay, WeeklyPlanningCard } from "./weekly-planning";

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
  installed: true,
  list: vi.fn(),
  push: vi.fn(),
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../tasks/upkeep", () => ({
  useTasksUpkeep: () => ({ isPending: false, installed: h.installed }),
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => undefined,
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { api: () => ({ listScheduleProposals: h.list }) },
  }),
}));
// 2026-12-06 is a Sunday; the next day is not.
const sunday = new Date("2026-12-06T15:00:00Z");
const monday = new Date("2026-12-07T15:00:00Z");
const proposal = (id: string) => ({ id, workspace: "tasks", title: id, status: "pending" });

function view(now: Date) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WeeklyPlanningCard now={now} timezone="America/Chicago" />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  h.installed = true;
  h.list.mockResolvedValue([proposal("a"), proposal("b")]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("treats Sunday in the person's timezone as the planning day", () => {
  expect(isPlanningDay(sunday, "America/Chicago")).toBe(true);
  expect(isPlanningDay(monday, "America/Chicago")).toBe(false);
  // Late Sunday in Chicago is already Monday in UTC.
  expect(isPlanningDay(new Date("2026-12-07T03:00:00Z"), "America/Chicago")).toBe(true);
  expect(isPlanningDay(new Date("2026-12-07T03:00:00Z"), "UTC")).toBe(false);
});

it("rests on Today on the planning day and opens the plan only when tapped", async () => {
  view(sunday);
  expect(screen.getByRole("heading", { name: "Plan this week" })).toBeVisible();
  expect(await screen.findByText("Your Tasks agent suggested times for 2 tasks.")).toBeVisible();
  expect(h.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Review this week’s plan" }));
  expect(h.push).toHaveBeenCalledWith("/tasks/plan");
});

it("opens planning by hand without a registered Tasks agent, and reads no proposals", async () => {
  h.installed = false;
  view(sunday);
  expect(screen.getByText("Pick a day for anything you want to do this week.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Review this week’s plan" }));
  expect(h.push).toHaveBeenCalledWith("/tasks/plan");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(h.list).not.toHaveBeenCalled();
});

it("is gone on other days, with no reminder about a skipped plan", () => {
  const { container } = view(monday);
  expect(container.textContent).toBe("");
});

it("stays plain when there is nothing to review", async () => {
  h.list.mockResolvedValue([]);
  view(sunday);
  expect(await screen.findByText("No suggestions right now.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Review this week’s plan" })).toBeNull();
  expect(screen.queryByText(/missed|behind|streak|don’t forget|overdue/i)).toBeNull();
});

it("says so when suggestions cannot be read", async () => {
  h.list.mockRejectedValue(Error("offline"));
  view(sunday);
  await waitFor(() =>
    expect(screen.getByText("Suggestions are unavailable right now.")).toBeVisible(),
  );
});
