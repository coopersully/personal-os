// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WeeklyPlan } from "./weekly-plan.js";

const h = vi.hoisted(() => ({
  api: {
    getTasksHostSetup: vi.fn(),
    listScheduleProposals: vi.fn(),
    listDecisionDeferrals: vi.fn(),
    answerScheduleProposal: vi.fn(),
    getScheduleProposal: vi.fn(),
    undoScheduleProposal: vi.fn(),
    listTaskWorkspace: vi.fn(),
    updateTask: vi.fn(),
  },
  toast: { loading: vi.fn(() => 1), error: vi.fn(), success: vi.fn() },
}));
vi.mock("@/api", () => ({ api: h.api }));
vi.mock("sonner", () => ({ toast: h.toast }));
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <WeeklyPlan disabled={false} occurrenceId="weekly" timeZone="UTC" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  h.api.getScheduleProposal.mockResolvedValue({ status: "declined" });
  h.api.getTasksHostSetup.mockResolvedValue({ schedules: [{ state: "active" }] });
  h.api.listDecisionDeferrals.mockResolvedValue({
    deferred: [{ id: "later", workspace: "tasks", revision: "1" }],
  });
  h.api.listScheduleProposals.mockResolvedValue(
    ["later", "first", "second"].map((id) => ({
      id,
      title: id,
      scheduledAt: "2027-01-04T10:00:00Z",
      endsAt: "2027-01-04T10:30:00Z",
      reason: "Free slot",
      sourceId: "task",
    })),
  );
});
afterEach(cleanup);
it("shows one non-deferred schedule at a time and offers Undo on Skip", async () => {
  mount();
  await screen.findByText("first");
  expect(screen.queryByText("later")).toBeNull();
  expect(screen.queryByText("second")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Skip/ }));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
  expect(h.api.answerScheduleProposal).toHaveBeenCalledWith("tasks", "first", "decline");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /Skip/ }).hasAttribute("disabled")).toBe(false),
  );
  await act(async () => {
    h.toast.success.mock.calls[0]?.[1].action.onClick();
  });
  await waitFor(() => expect(h.api.undoScheduleProposal).toHaveBeenCalledWith("tasks", "first"));
});
it("keeps a rejected schedule visible and reports a single error", async () => {
  h.api.getScheduleProposal.mockResolvedValue({ status: "pending" });
  h.api.answerScheduleProposal.mockRejectedValueOnce(new Error("busy"));
  mount();
  await screen.findByText("first");
  fireEvent.click(screen.getByRole("button", { name: /Schedule/ }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(screen.getByText("first")).toBeTruthy();
  expect(h.toast.success).not.toHaveBeenCalled();
});
it("only reads editable candidates without a host and offers seven future mornings", async () => {
  h.api.getTasksHostSetup.mockResolvedValue({ schedules: [] });
  h.api.listTaskWorkspace.mockResolvedValue({
    items: [
      { kind: "task", record: { title: "Dental visit", revision: 3, id: "a", scheduledAt: null } },
      { kind: "task", readOnly: true, record: { title: "Private" } },
    ],
  });
  mount();
  await screen.findByText("Dental visit");
  expect(h.api.listScheduleProposals).not.toHaveBeenCalled();
  expect(screen.queryByText("Private")).toBeNull();
  const buttons = screen.getAllByRole("button");
  expect(buttons).toHaveLength(7);
  const first = buttons[0];
  if (!first) throw Error("Missing day");
  fireEvent.click(first);
  await waitFor(() => expect(h.api.updateTask).toHaveBeenCalled());
  expect(Date.parse(h.api.updateTask.mock.calls[0]?.[1].scheduledAt)).toBeGreaterThan(Date.now());
});
