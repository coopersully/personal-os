// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RitualSourceStep } from "./ritual-source-step.js";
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
    const undo = h.toast.success.mock.calls[0]?.[1].action.onClick;
    undo();
    undo();
  });
  await waitFor(() => expect(h.api.undoScheduleProposal).toHaveBeenCalledWith("tasks", "first"));
  expect(h.api.undoScheduleProposal).toHaveBeenCalledTimes(1);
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
  h.api.updateTask.mockResolvedValue({ revision: 4 });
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
  await waitFor(() => expect(first.closest("fieldset")?.disabled).toBe(false));
  await act(async () => {
    h.toast.success.mock.calls[0]?.[1].action.onClick();
  });
  expect(h.api.updateTask).toHaveBeenLastCalledWith("a", {
    scheduledAt: null,
    expectedRevision: 4,
  });
});

it("retries failed host discovery without exposing manual tasks or deferred cards", async () => {
  h.api.getTasksHostSetup.mockRejectedValueOnce(Error("offline"));
  h.api.listScheduleProposals.mockResolvedValue([{ id: "later" }]);
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading plan" }));
  expect(await screen.findByText("Nothing left to plan.")).toBeVisible();
  expect(h.api.listTaskWorkspace).not.toHaveBeenCalled();
  expect(h.api.answerScheduleProposal).not.toHaveBeenCalled();
});
it("leaves a completed manual plan empty", async () => {
  h.api.getTasksHostSetup.mockResolvedValue({ schedules: [] });
  h.api.listTaskWorkspace.mockResolvedValue({ items: [] });
  mount();
  expect(await screen.findByText("Nothing left to plan.")).toBeVisible();
  expect(h.api.listScheduleProposals).not.toHaveBeenCalled();
});

it("keeps a completed Decide step closed without reading a glance or any queue", () => {
  const load = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RitualSourceStep
        step={{
          id: "plan",
          label: "Plan this week",
          kind: "checkbox",
          type: "decide",
          source: "tasks.weekly_plan",
        }}
        timeZone="UTC"
        occurrenceId="weekly"
        load={load}
        done
        disabled={false}
        onDone={vi.fn()}
      />
    </QueryClientProvider>,
  );
  expect(screen.getByRole("button", { name: "Decided" })).toBeDisabled();
  expect(load).not.toHaveBeenCalled();
  expect(h.api.getTasksHostSetup).not.toHaveBeenCalled();
});

it("shows the proposed start without inventing a finish when the slot has no end", async () => {
  h.api.listScheduleProposals.mockResolvedValue([
    {
      id: "open",
      title: "Book visit",
      scheduledAt: "2027-01-04T10:00:00Z",
      endsAt: null,
      reason: "Free morning",
      sourceId: "visit",
    },
  ]);
  mount();
  const summary = await screen.findByText(/Free morning/);
  expect(summary).toHaveTextContent(/10:00/);
  expect(summary).not.toHaveTextContent(" – ");
  expect(screen.getByRole("link", { name: /Edit task/ })).toHaveAttribute(
    "href",
    "/tasks?task=visit",
  );
});
