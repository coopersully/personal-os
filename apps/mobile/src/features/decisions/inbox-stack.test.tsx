// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InboxStack } from "./inbox-stack";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dashboard-ui", () => ({
  CardActionsDropdown: ({
    actions,
  }: {
    actions: { id: string; label: string; disabled?: boolean; onPress: () => void }[];
  }) =>
    actions.map((action) => (
      <button key={action.id} type="button" disabled={action.disabled} onClick={action.onPress}>
        {action.label}
      </button>
    )),
}));
vi.mock("../finances/ui", () => ({
  ReadState: ({ children }: { children: React.ReactNode }) => children,
}));
const h = vi.hoisted(() => ({
  owner: "demo",
  getFinanceInbox: vi.fn(),
  answerFinancePayday: vi.fn(),
  undoFinancePaydayAnswer: vi.fn(),
  getFinancePayday: vi.fn(async (): Promise<unknown> => ({ paycheck: null, decisions: [] })),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  undoFinanceReviewAnswer: vi.fn(),
  listDecisionDeferrals: vi.fn(),
  listScheduleProposals: vi.fn(),
  answerScheduleProposal: vi.fn(),
  getScheduleProposal: vi.fn(),
  undoScheduleProposal: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
vi.mock("../finances/data", () => ({
  useFinance: () => {
    const owner = h.owner;
    return { api: h, owner, currentSession: () => h.owner === owner };
  },
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
afterEach(() => {
  cleanup();
  h.owner = "demo";
  vi.clearAllMocks();
});

const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
const schedule = (id: string, workspace: "calendar" | "tasks", hours: number) => ({
  id,
  workspace,
  sourceId: `${id}-source`,
  title: `Choice ${id}`,
  reason: "Your flight overlaps it",
  scheduledAt: soon(hours),
  previousAt: workspace === "calendar" ? soon(hours - 1) : null,
  timezone: "UTC",
  status: "pending",
  decisionRevision: "1",
});
function mount(props: Partial<Parameters<typeof InboxStack>[0]> = {}) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <InboxStack workspaces={["calendar", "tasks", "finances"]} title="Decisions" {...props} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-17", deferred: [] });
  h.getFinanceInbox.mockResolvedValue({ data: [] });
  h.getFinanceCategories.mockResolvedValue([]);
  h.listScheduleProposals.mockResolvedValue([]);
});

it("stacks every workspace's choices, the soonest to close on top, and undoes an answer", async () => {
  let answered = false;
  const task = schedule("task", "tasks", 5);
  const event = schedule("event", "calendar", 3);
  h.listScheduleProposals.mockImplementation(async (workspace: string) =>
    workspace === "tasks" ? [task] : answered ? [] : [event],
  );
  h.answerScheduleProposal.mockImplementation(async () => {
    answered = true;
  });
  h.getScheduleProposal.mockImplementation(async () =>
    answered
      ? { ...event, status: "accepted", decisionRevision: "2" }
      : { ...event, decisionRevision: "3" },
  );
  h.undoScheduleProposal.mockImplementation(async () => {
    answered = false;
  });
  mount();
  expect(await screen.findByRole("heading", { name: "Decisions" })).toBeVisible();
  expect(screen.getByText("1 of 2")).toBeVisible();
  expect(screen.getByRole("heading", { name: /Choice event/ })).toBeVisible();
  expect(screen.getByLabelText(/^Currently /)).toBeVisible();
  expect(screen.queryByRole("heading", { name: /Choice task/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Move it: Move “Choice event” to / }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", expect.anything()),
  );
  expect(h.answerScheduleProposal).toHaveBeenCalledWith("calendar", "event", "accept", "1");
  expect(screen.queryByText("Schedule updated")).toBeNull();
  expect(
    await screen.findByRole("button", { name: /^Schedule it: Do “Choice task” / }),
  ).toBeVisible();
  const action = h.toast.success.mock.calls[0]?.[1]?.action as { onClick: () => void };
  act(() => action.onClick());
  await waitFor(() =>
    expect(h.undoScheduleProposal).toHaveBeenCalledWith("calendar", "event", "2"),
  );
});

const payday = (...goals: string[]) => ({
  paycheck: { name: "Harbor payroll", amountCents: 200_000, receivedDate: "2026-12-18" },
  decisions: goals.map((goalName, index) => ({
    id: `payday-${index}`,
    revision: 0,
    goalId: `goal-${index}`,
    goalName,
    amountCents: 20_000,
    reason: "Bills are covered.",
  })),
});

it("asks what a paycheck is for ahead of filing and later choices, with no way to put it off", async () => {
  h.getFinancePayday.mockResolvedValue(payday("Emergency fund"));
  h.answerFinancePayday.mockImplementation(async () => {
    h.getFinancePayday.mockResolvedValue(payday());
    return { decisions: [] };
  });
  mount({ workspaces: ["finances"], title: "Decisions" });
  const hold = await screen.findByRole("button", {
    name: "Set aside: Put $200 toward Emergency fund?",
  });
  expect(screen.queryByRole("button", { name: "Remind me tomorrow" })).toBeNull();
  fireEvent.click(hold);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Holding $200.00 for Emergency fund",
      expect.anything(),
    ),
  );
  expect(h.answerFinancePayday).toHaveBeenCalledWith({
    id: "payday-0",
    expectedRevision: 0,
    amountCents: 20_000,
    answer: "hold",
  });
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Decisions" })).toBeNull());
});

it("waits for a slower payday read, so its question still comes first", async () => {
  let arrive = (_value: unknown) => {};
  h.getFinancePayday.mockReturnValue(
    new Promise((resolve) => {
      arrive = resolve;
    }),
  );
  const categoryId = "f1000000-0000-4000-8000-0000000001a8";
  h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Dining" }]);
  h.getFinanceInbox.mockResolvedValue({
    data: [
      {
        id: "review-1",
        revision: "1",
        status: "open",
        context: {
          revision: "2",
          merchant: "Corner Cafe",
          amount: 12,
          currencyCode: "USD",
          accountName: "Checking",
          date: "2026-12-17",
          pending: false,
        },
        proposedResolution: { type: "confirm_classification", categoryId },
      },
    ],
  });
  mount({ workspaces: ["finances"] });
  await waitFor(() => expect(h.getFinanceCategories).toHaveBeenCalled());
  expect(screen.queryByText(/Corner Cafe/)).toBeNull();
  await act(async () => arrive(payday("Emergency fund")));
  expect(await screen.findByText("1 of 2")).toBeVisible();
  expect(screen.getByRole("button", { name: /^Set aside: Put/ })).toBeVisible();
});

it("reads payday only where Finances is asked, and reports its failure once", async () => {
  mount({ workspaces: ["tasks"] });
  await waitFor(() => expect(h.listScheduleProposals).toHaveBeenCalled());
  expect(h.getFinancePayday).not.toHaveBeenCalled();
  cleanup();
  h.getFinancePayday.mockRejectedValue(new Error("offline"));
  const onWaiting = vi.fn();
  mount({ workspaces: ["finances"], onWaiting });
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t load finances decisions.",
      expect.anything(),
    ),
  );
  expect(onWaiting).not.toHaveBeenCalled();
  h.getFinancePayday.mockResolvedValue({ paycheck: null, decisions: [] });
});

it("keeps a choice the server refused and defers one by its exact revision", async () => {
  h.listScheduleProposals.mockImplementation(async (workspace: string) =>
    workspace === "tasks" ? [schedule("task", "tasks", 5)] : [],
  );
  h.answerScheduleProposal.mockRejectedValue(Object.assign(new Error("no"), { status: 409 }));
  mount();
  fireEvent.click(
    await screen.findByRole("button", { name: /^Don’t schedule: Do “Choice task” / }),
  );
  await waitFor(() =>
    expect(h.toast.info).toHaveBeenCalledWith(
      "The decision changed. Check the latest proposal.",
      expect.anything(),
    ),
  );
  expect(screen.getByRole("heading", { name: /Choice task/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "More decision actions" }));
  fireEvent.click(screen.getByText("Remind me tomorrow"));
  await waitFor(() =>
    expect(h.deferWorkspaceDecision).toHaveBeenCalledWith({
      workspace: "tasks",
      id: "task",
      revision: "1",
      date: "2026-12-17",
    }),
  );
});

it("reads only its own workspaces and shows nothing when nothing waits", async () => {
  mount({ workspaces: ["calendar", "tasks"] });
  await waitFor(() => expect(h.listScheduleProposals).toHaveBeenCalledTimes(2));
  expect(h.getFinanceInbox).not.toHaveBeenCalled();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByText("No decisions waiting.")).toBeNull();
});

it("finishes an answer and keeps its Undo after the chart closes over it", async () => {
  const event = schedule("event", "calendar", 3);
  h.listScheduleProposals.mockImplementation(async (workspace: string) =>
    workspace === "calendar" ? [event] : [],
  );
  let save = () => {};
  h.answerScheduleProposal.mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        save = resolve;
      }),
  );
  h.getScheduleProposal.mockResolvedValue({
    ...event,
    status: "accepted",
    decisionRevision: "2",
  });
  const onWaiting = vi.fn();
  const view = mount({ onWaiting });
  fireEvent.click(await screen.findByRole("button", { name: /^Move it: Move “Choice event” to / }));
  expect(onWaiting).toHaveBeenLastCalledWith(1);
  await waitFor(() => expect(h.answerScheduleProposal).toHaveBeenCalled());
  view.unmount();
  await act(async () => save());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Schedule updated", expect.anything()),
  );
  h.undoScheduleProposal.mockResolvedValue(undefined);
  const action = h.toast.success.mock.calls[0]?.[1]?.action as { onClick: () => void };
  act(() => action.onClick());
  await waitFor(() =>
    expect(h.undoScheduleProposal).toHaveBeenCalledWith("calendar", "event", "2"),
  );
});
