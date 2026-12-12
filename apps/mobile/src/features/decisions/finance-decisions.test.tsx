// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
  FinanceDecisions,
  WorkspaceDecisions,
} from "./finance-decisions";

vi.mock("./inbox-review", () => ({ InboxReview: () => <div>Inbox review</div> }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    View: ({ children, onLayout }: PropsWithChildren<{ onLayout?: (event: unknown) => void }>) => (
      <div>
        {children}
        {onLayout && (
          <button
            type="button"
            onClick={() => onLayout({ nativeEvent: { layout: { width: 320 } } })}
          >
            Measure card
          </button>
        )}
      </div>
    ),
    Animated: {
      View: ({
        children,
        release,
      }: PropsWithChildren<{ release?: (distance: number) => void }>) => (
        <div>
          {children}
          {release && (
            <>
              <button type="button" onClick={() => release(5)}>
                Short swipe
              </button>
              <button type="button" onClick={() => release(120)}>
                Swipe right
              </button>
              <button type="button" onClick={() => release(-120)}>
                Swipe left
              </button>
            </>
          )}
        </div>
      ),
      Value: class {
        interpolate() {
          return 0;
        }
        setValue() {}
      },
      timing: () => ({
        start: (complete?: (result: { finished: boolean }) => void) =>
          complete?.({ finished: true }),
      }),
      spring: () => ({ start: h.spring }),
    },
    PanResponder: {
      create: (
        handlers: Record<string, (e: unknown, g: { dx: number; dy: number }) => unknown>,
      ) => ({
        panHandlers: {
          release: (dx: number) => {
            const gesture = { dx, dy: 0 };
            if (handlers.onMoveShouldSetPanResponder?.({}, gesture))
              handlers.onPanResponderMove?.({}, gesture);
            handlers.onPanResponderRelease?.({}, gesture);
          },
        },
      }),
    },
  };
});
vi.mock("../../theme", () => ({
  touchTarget: 44,
  radius: { control: 8 },
  spacing: { md: 12, sm: 8 },
  useTheme: () => ({}),
  workspaceColor: () => "green",
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../finances/ui", () => ({ ReadState: ({ children }: PropsWithChildren) => children }));
const h = vi.hoisted(() => ({
  listScheduleProposals: vi.fn().mockResolvedValue([]),
  listTaskSuggestions: vi.fn().mockResolvedValue([]),
  answerTaskSuggestion: vi.fn(),
  getTaskSuggestion: vi.fn(),
  undoTaskSuggestion: vi.fn(),
  updateManagedMailDecision: vi.fn(),
  sendManagedMailDecision: vi.fn(),
  getManagedMailState: vi.fn().mockResolvedValue({ decisions: [] }),
  listMailRules: vi.fn().mockResolvedValue([]),
  listDecisionDeferrals: vi.fn().mockResolvedValue({ date: "2026-11-25", deferred: [] }),
  getFinanceInbox: vi.fn(),
  previewSavedMailRule: vi.fn(),
  getAssistantSetupStatus: vi.fn(),
  getMailSetupContext: vi.fn(),
  activateMailRule: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  answerScheduleProposal: vi.fn(),
  getScheduleProposal: vi.fn(),
  undoScheduleProposal: vi.fn(),
  spring: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("../mail/reader", () => ({ MailReader: () => null }));
vi.mock("../mail/data", () => ({
  managedMailKey: (owner: string) => ["mail", owner, "managed"],
  useMail: () => ({ api: h, owner: "demo", timeZone: "UTC" }),
  useMailThreadRead: () => vi.fn(),
}));
vi.mock("../finances/data", () => ({ useFinance: () => ({ api: h, owner: "demo" }) }));
vi.mock("sonner-native", () => ({
  toast: {
    loading: () => "toast",
    success: h.success,
    error: h.error,
    info: vi.fn(),
    dismiss: vi.fn(),
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
it("keeps a failed chat decision visible everywhere, retries the same command, then clears all three surfaces", async () => {
  const proposal = {
    type: "confirm_classification",
    categoryId: "f1000000-0000-4000-8000-0000000001a8",
  };
  let resolved = false;
  const row = {
    id: "review",
    revision: "1",
    status: "open",
    context: {
      revision: "1",
      merchant: "FIGMA",
      amount: 19.99,
      currencyCode: "USD",
      accountName: "Checking",
      date: "2026-11-25",
    },
    proposedResolution: proposal,
  };
  h.getFinanceInbox.mockImplementation(async () => ({ data: resolved ? [] : [row] }));
  h.getFinanceCategories.mockResolvedValue([{ id: proposal.categoryId, name: "Subscriptions" }]);
  h.answerFinanceReview.mockRejectedValueOnce(Error("offline")).mockImplementation(async () => {
    resolved = true;
  });
  h.getFinanceReviewHistoryItem.mockImplementation(async () => ({
    status: resolved ? "resolved" : "open",
    revision: "1",
    resolution: resolved ? { ...proposal, answer: "Use Subscriptions" } : null,
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<FinanceDecisionReply>();
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions list />
      <FinanceDecisions />
      <FinanceDecisions replyRef={ref} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(screen.getAllByText("Use Subscriptions?")).toHaveLength(3));
  const captured = ref.current;
  await act(async () => {
    expect(await answerFinanceDecisionReply("accept", captured, ref.current)).toBe("unconfirmed");
  });
  expect(screen.getAllByText("Use Subscriptions?")).toHaveLength(3);
  expect(h.error).toHaveBeenCalled();
  await act(async () => {
    expect(await answerFinanceDecisionReply("yeah, use it", captured, ref.current)).toBe("applied");
  });
  await waitFor(() => expect(screen.queryByText("Use Subscriptions?")).toBeNull());
  expect(ref.current).toBeNull();
  expect(h.answerFinanceReview.mock.calls[0]).toEqual(h.answerFinanceReview.mock.calls[1]);
  expect(screen.queryByText("Category accepted")).toBeNull();
  expect(h.success).toHaveBeenCalledWith("Category accepted", { id: "toast" });
});

function mountWorkspace(workspace: "finances" | "mail" | "tasks" | "calendar") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace={workspace} />
    </QueryClientProvider>,
  );
  return { client, ...rendered };
}
const categoryId = "f1000000-0000-4000-8000-0000000001a8";
const financeRow = {
  id: "pending",
  revision: "1",
  status: "open",
  context: {
    revision: "2",
    merchant: "Market",
    amount: 22,
    currencyCode: "USD",
    accountName: "Checking",
    date: "2026-11-23",
  },
  proposedResolution: { type: "confirm_classification", categoryId },
  resolution: { type: "clarify", clarification: "Shared purchase" },
};
const btn = (name: string | RegExp) => screen.getByRole("button", { name });
it("keeps the editor open on a stale note, then saves the verified note and an alternative category", async () => {
  h.getFinanceInbox.mockResolvedValue({ data: [financeRow] });
  h.getFinanceCategories.mockResolvedValue([
    { id: categoryId, name: "Groceries" },
    { id: "other", name: "Gifts" },
  ]);
  h.getFinanceReviewHistoryItem
    .mockResolvedValueOnce({ status: "open", revision: "3", resolution: null })
    .mockResolvedValueOnce({
      status: "open",
      resolution: { type: "clarify", clarification: "For Sam", answer: "For Sam" },
    })
    .mockResolvedValueOnce({
      status: "resolved",
      resolution: { type: "confirm_classification", categoryId: "other", answer: "Use Gifts" },
    });
  mountWorkspace("finances");
  await screen.findByText("Your note · Shared purchase");
  fireEvent.click(btn("Add info"));
  expect(btn("Save note")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Transaction note"), { target: { value: " For Sam " } });
  fireEvent.click(btn("Save note"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("The decision changed. Check the current card.", {
      id: "toast",
    }),
  );
  expect(screen.queryByText("The decision changed. Check the current card.")).toBeNull();
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.click(btn("Save note"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(h.success).toHaveBeenCalledWith("Note saved", { id: "toast" });
  fireEvent.click(btn("Choose category"));
  fireEvent.click(btn("Close"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(btn("Choose category"));
  fireEvent.click(await screen.findByRole("button", { name: "Gifts" }));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Category saved", { id: "toast" }));
  expect(h.answerFinanceReview).toHaveBeenLastCalledWith(
    "pending",
    expect.objectContaining({
      expectedTransactionRevision: "2",
      resolution: { type: "confirm_classification", categoryId: "other" },
    }),
  );
});
it("swipes a task proposal and advances a calendar card, deferring it only after the server confirms", async () => {
  const proposal = {
    timezone: "UTC",
    scheduledAt: "2026-11-25T13:00:00Z",
    previousAt: "2026-11-25T12:00:00Z",
    reason: "Open slot",
  };
  const rows = [
    { ...proposal, id: "one", title: "Draft talk", workspace: "calendar" },
    { ...proposal, id: "two", title: "Talk through plan", workspace: "calendar" },
  ];
  h.listScheduleProposals.mockResolvedValue(rows);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  const first = mountWorkspace("calendar");
  await screen.findByText("Draft talk");
  expect(screen.getByText(/^Currently /)).toBeVisible();
  fireEvent.click(btn("More decision actions"));
  fireEvent.click(btn(/Next/));
  expect(await screen.findByText("Talk through plan")).toBeVisible();
  h.deferWorkspaceDecision
    .mockRejectedValueOnce(Error("offline"))
    .mockImplementationOnce(async () => {
      h.listDecisionDeferrals.mockResolvedValue({
        date: "2026-11-25",
        deferred: [{ id: "two", workspace: "calendar", revision: "1" }],
      });
    });
  fireEvent.click(btn("More decision actions"));
  fireEvent.click(btn("Remind me tomorrow"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("confirm the reminder"), {
      id: "toast",
    }),
  );
  fireEvent.click(btn("More decision actions"));
  fireEvent.click(btn("Remind me tomorrow"));
  await waitFor(() => expect(screen.queryByText("Talk through plan")).toBeNull());
  expect(h.deferWorkspaceDecision).toHaveBeenLastCalledWith({
    id: "two",
    workspace: "calendar",
    revision: "1",
    date: "2026-11-25",
  });
  first.unmount();
  first.client.clear();
  h.listScheduleProposals.mockResolvedValue([
    { ...proposal, id: "task", previousAt: null, title: "Plan weekend", workspace: "tasks" },
  ]);
  mountWorkspace("tasks");
  await screen.findByText("Plan weekend");
  fireEvent.click(btn("Measure card"));
  fireEvent.click(btn("Short swipe"));
  expect(h.spring).toHaveBeenCalled();
  expect(h.answerScheduleProposal).not.toHaveBeenCalled();
  h.getScheduleProposal
    .mockResolvedValueOnce({ status: "pending" })
    .mockResolvedValueOnce({ status: "declined" });
  fireEvent.click(btn("Swipe right"));
  await waitFor(() =>
    expect(h.answerScheduleProposal).toHaveBeenCalledWith("tasks", "task", "accept"),
  );
  await waitFor(() => expect(btn("Skip")).toBeEnabled());
  fireEvent.click(btn("Swipe left"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Skipped", expect.objectContaining({ id: "toast" })),
  );
  expect(h.answerScheduleProposal).toHaveBeenLastCalledWith("tasks", "task", "decline");
});

it("offers a ten-second Undo on a Tasks answer and reports a refused undo in the same toast", async () => {
  h.listScheduleProposals.mockResolvedValue([
    {
      id: "task",
      workspace: "tasks",
      sourceId: "00000000-0000-4000-8000-000000000185",
      title: "Plan weekend",
      timezone: "UTC",
      scheduledAt: "2026-11-25T13:00:00Z",
      endsAt: "2026-11-25T13:30:00Z",
      previousAt: null,
      reason: "Saturday morning is free",
    },
  ]);
  mountWorkspace("tasks");
  await screen.findByText("Plan weekend");
  // The card is a task and a free slot.
  expect(screen.getByText(/^Free on your calendars until 1:30/)).toBeVisible();
  expect(screen.getByText("Saturday morning is free")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open task Plan weekend" })).toBeVisible();
  h.getScheduleProposal.mockResolvedValue({ status: "accepted" });
  fireEvent.click(btn("Schedule"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Task scheduled", {
      id: "toast",
      duration: 10_000,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick(): void } }];
  h.undoScheduleProposal.mockResolvedValueOnce({ status: "pending" });
  options.action.onClick();
  await waitFor(() => expect(h.success).toHaveBeenLastCalledWith("Undone", { id: "toast" }));
  expect(h.undoScheduleProposal).toHaveBeenCalledWith("tasks", "task");
  h.undoScheduleProposal.mockRejectedValueOnce(
    new ApiClientError({ status: 409, code: "conflict", message: "This task changed." }),
  );
  options.action.onClick();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "The task changed or the queue is full. Nothing was undone.",
      {
        id: "toast",
      },
    ),
  );
  expect(screen.queryByText("Undone")).toBeNull();
});
const taskSuggestions = () => [
  {
    kind: "create",
    id: "found",
    title: "Return the signed lease",
    notes: null,
    dueAt: null,
    reason: "The landlord asked for it by Friday.",
    source: { messageId: "m", threadId: "t", subject: "Lease renewal", sender: "Dana" },
    createdTaskId: null,
    status: "pending",
  },
  {
    kind: "stale",
    id: "stale",
    taskId: "00000000-0000-4000-8000-000000000184",
    title: "Learn the cello",
    expectedSourceRevision: "3",
    reason: "Untouched since September.",
    previousListId: null,
    previousProjectId: null,
    status: "pending",
  },
];

it("asks yes or no on a task found in Mail and on a stale task, each with a ten-second Undo", async () => {
  h.listTaskSuggestions.mockResolvedValue(taskSuggestions());
  h.listScheduleProposals.mockResolvedValue([]);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <FinanceDecisions workspace="tasks" list />
    </QueryClientProvider>,
  );
  await screen.findByText("Return the signed lease");
  expect(screen.getByText("Add this task from Mail?")).toBeVisible();
  expect(screen.getByText("From Dana · Lease renewal")).toBeVisible();
  expect(screen.getByText("Still want to do this?")).toBeVisible();
  expect(screen.getByRole("link", { name: "Open task Learn the cello" })).toBeVisible();
  // Nothing is added until the person says yes.
  expect(h.answerTaskSuggestion).not.toHaveBeenCalled();
  h.getTaskSuggestion.mockResolvedValue({ status: "accepted" });
  fireEvent.click(btn("Add task"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Task added", {
      id: "toast",
      duration: 10_000,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(h.answerTaskSuggestion).toHaveBeenLastCalledWith("found", "accept");
  const [, options] = h.success.mock.calls.at(-1) as [string, { action: { onClick(): void } }];
  h.undoTaskSuggestion.mockResolvedValueOnce({ status: "pending" });
  options.action.onClick();
  await waitFor(() => expect(h.success).toHaveBeenLastCalledWith("Undone", { id: "toast" }));
  expect(h.undoTaskSuggestion).toHaveBeenCalledWith("found");
  // A no to a stale task moves it to Someday, never Trash.
  h.getTaskSuggestion.mockResolvedValue({ status: "declined" });
  fireEvent.click(btn("Someday"));
  await waitFor(() =>
    expect(h.success).toHaveBeenLastCalledWith(
      "Moved to Someday",
      expect.objectContaining({ duration: 10_000 }),
    ),
  );
  expect(h.answerTaskSuggestion).toHaveBeenLastCalledWith("stale", "decline");
  expect(screen.queryByText(/Moved to Someday|Task added/)).toBeNull();
});
it.each([
  ["stale", "keep", "accept", "Kept"],
  ["create", "no", "decline", "Skipped"],
] as const)("targets the visible %s suggestion from chat and clears the selection after %s", async (kind, words, side, confirmation) => {
  h.listScheduleProposals.mockResolvedValue([]);
  h.listTaskSuggestions.mockResolvedValue([
    {
      kind,
      id: "card",
      taskId: "task",
      title: "Return lease",
      reason: "Due Friday",
      source: { sender: "Sam", subject: "Lease" },
    },
  ]);
  h.getTaskSuggestion.mockResolvedValue({ status: side === "accept" ? "accepted" : "declined" });
  const ref = createRef<FinanceDecisionReply>();
  const selection = vi.fn(),
    empty = vi.fn();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <WorkspaceDecisions
        workspace="tasks"
        replyRef={ref}
        onDecision={selection}
        onEmptyChange={empty}
      />
    </QueryClientProvider>,
  );
  await screen.findByText("Return lease");
  expect(selection).toHaveBeenLastCalledWith(
    expect.objectContaining({ label: expect.stringContaining("Return lease"), count: 1 }),
  );
  const captured = ref.current;
  h.listTaskSuggestions.mockResolvedValue([]);
  await act(async () => {
    expect(await answerFinanceDecisionReply(words, captured, ref.current)).toBe("applied");
  });
  expect(h.answerTaskSuggestion).toHaveBeenCalledWith("card", side);
  expect(h.success).toHaveBeenCalledWith(
    confirmation,
    expect.objectContaining({ duration: 10000 }),
  );
  await waitFor(() => expect(empty).toHaveBeenLastCalledWith(true));
  expect(selection).toHaveBeenLastCalledWith(null);
  expect(ref.current).toBeNull();
  expect(await answerFinanceDecisionReply(words, captured, ref.current)).toBe("stale");
  expect(h.answerTaskSuggestion).toHaveBeenCalledTimes(1);
});
it("requires the reviewed Mail preview and an active profile before enabling a rule", async () => {
  const rule = {
    id: "rule",
    version: 3,
    enabled: false,
    name: "Receipts",
    sourceIds: ["inbox"],
    condition: { field: "subject", operator: "contains", value: "Receipt" },
    actions: [
      { type: "add_label", mailboxId: "box", afterDays: 1 },
      { type: "archive", afterDays: 2 },
      { type: "mark_read" },
    ],
  };
  h.listMailRules.mockResolvedValue([rule]);
  h.previewSavedMailRule.mockResolvedValue({
    ruleId: "rule",
    ruleVersion: 3,
    fingerprint: "preview",
    candidates: [{ id: "t" }],
    previewedAt: "2026-11-25",
    matchedCount: 1,
    scannedCount: 8,
  });
  h.getMailSetupContext.mockResolvedValue({
    accounts: [
      {
        accountId: "inbox",
        email: "demo@example.test",
        mailboxes: [{ id: "box", name: "Receipts" }],
      },
    ],
  });
  h.getAssistantSetupStatus.mockResolvedValue({
    domains: [{ domain: "mail", profileStatus: "draft" }],
  });
  const { client } = mountWorkspace("mail");
  await screen.findByText("Check the Mail profile and rule preview before enabling.");
  expect(screen.getByText(/Apply Receipts after 1 day/)).toHaveTextContent(/Archive after 2 days/);
  expect(btn("Accept")).toBeDisabled();
  fireEvent.click(btn("Swipe right"));
  expect(h.activateMailRule).not.toHaveBeenCalled();
  h.getAssistantSetupStatus.mockResolvedValue({
    domains: [{ domain: "mail", profileStatus: "active" }],
  });
  await act(async () => {
    await client.invalidateQueries({ queryKey: ["decisions", "demo", "setup"] });
  });
  h.activateMailRule.mockImplementation(async () => {
    h.listMailRules.mockResolvedValue([
      { ...rule, enabled: true, version: 4, policy: "approved_rule" },
    ]);
  });
  await waitFor(() => expect(btn("Accept")).toBeEnabled());
  fireEvent.click(btn("Accept"));
  expect(await screen.findByText("No decisions waiting.")).toBeVisible();
  expect(h.activateMailRule).toHaveBeenCalledWith(
    "rule",
    expect.objectContaining({ expectedVersion: 3, expectedCandidateIds: ["t"] }),
  );
  expect(h.success).toHaveBeenCalledWith("Rule enabled", { id: "toast" });
});

const repairDecision = {
  threadId: "thread",
  sourceMessageId: "message",
  version: 1,
  state: "open",
  title: "Schedule the repair",
  summary: "The technician needs your availability.",
  evidence: "Requested by email today",
  recipients: ["office@example.test"],
  candidates: [
    {
      id: "time",
      label: "Offer a time",
      segments: [
        { kind: "text", value: "I can do " },
        { kind: "freeform", label: "Availability", value: "" },
      ],
    },
  ],
};
it("prepares a complete reply in the card and sends the exact saved revision", async () => {
  h.listMailRules.mockResolvedValue([]);
  const decision = repairDecision;
  h.getManagedMailState.mockResolvedValue({
    decisions: [decision, { ...decision, threadId: "second", title: "Confirm pickup" }],
  });
  h.updateManagedMailDecision.mockResolvedValue({ ...decision, version: 2 });
  h.sendManagedMailDecision.mockImplementation(async () => {
    h.getManagedMailState.mockResolvedValue({ decisions: [] });
    return { ...decision, state: "resolved" };
  });
  mountWorkspace("mail");
  await screen.findByText("Schedule the repair");
  expect(btn("Send")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Availability"), { target: { value: "Friday morning." } });
  const offered = screen.getByRole("radio", { name: "Offer a time" });
  const custom = screen.getByRole("radio", { name: "Write my own" });
  expect(offered).toBeChecked();
  fireEvent.click(custom);
  expect(custom).toBeChecked();
  expect(offered).not.toBeChecked();
  expect(btn("Send")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your reply"), {
    target: { value: "Can we do Saturday instead?" },
  });
  expect(btn("Send")).toBeEnabled();
  fireEvent.click(offered);
  expect(screen.getByLabelText("Availability")).toHaveValue("Friday morning.");
  fireEvent.click(custom);
  expect(screen.getByLabelText("Your reply")).toHaveValue("Can we do Saturday instead?");
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(offered);
  fireEvent.click(btn("Next decision"));
  expect(await screen.findByText("Confirm pickup")).toBeVisible();
  expect(screen.queryByText("Schedule the repair")).toBeNull();
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(btn("Previous decision"));
  expect(screen.getByLabelText("Availability")).toHaveValue("Friday morning.");
  fireEvent.click(btn("Swipe right"));
  await waitFor(() =>
    expect(h.sendManagedMailDecision).toHaveBeenCalledWith("thread", {
      candidateId: "time",
      expectedVersion: 2,
      body: "I can do Friday morning.",
    }),
  );
  expect(h.updateManagedMailDecision).toHaveBeenCalledWith(
    "thread",
    expect.objectContaining({ action: "edit", expectedVersion: 1 }),
  );
});

it("offers inbox review when the server has no managed endpoint and no pending rule", async () => {
  const { ApiClientError } = await import("@personal-os/api-client");
  h.getManagedMailState.mockRejectedValueOnce(
    new ApiClientError({
      code: "not_found",
      status: 404,
      message: "The requested endpoint does not exist.",
    }),
  );
  h.listMailRules.mockResolvedValue([]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-04", deferred: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="mail" bounded />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Inbox review")).toBeTruthy();
  expect(h.error).not.toHaveBeenCalled();
});

it.each([
  ["Tomorrow", "Tomorrow", "snooze"],
  ["Already handled", "Handled", "resolve"],
  ["Dismiss permanently", "Dismiss", "dismiss"],
])("applies %s only after the left action is confirmed", async (option, label, action) => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  h.updateManagedMailDecision.mockResolvedValue(repairDecision);
  mountWorkspace("mail");
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Short swipe"));
  expect(h.spring).toHaveBeenCalled();
  fireEvent.click(btn("Configure left swipe"));
  fireEvent.click(screen.getAllByRole("button", { name: option }).at(-1)!);
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(btn(label));
  await waitFor(() =>
    expect(h.updateManagedMailDecision).toHaveBeenCalledWith("thread", {
      expectedVersion: 1,
      action,
    }),
  );
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("answers “Not this kind” in one tap and says where to change it, with no inline result", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  h.updateManagedMailDecision.mockResolvedValue(repairDecision);
  mountWorkspace("mail");
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Configure left swipe"));
  fireEvent.click(screen.getAllByRole("button", { name: "Not this kind" }).at(-1)!);
  await waitFor(() =>
    expect(h.updateManagedMailDecision).toHaveBeenCalledWith("thread", {
      expectedVersion: 1,
      action: "not_this_kind",
    }),
  );
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Won’t ask about this kind again", {
      id: "toast",
      description: "Change this under Mail settings, Learned preferences.",
    }),
  );
  expect(screen.queryByText("Won’t ask about this kind again")).toBeNull();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("never offers “Not this kind” for an important decision", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({
    decisions: [{ ...repairDecision, consequential: true, urgency: "urgent" }],
  });
  mountWorkspace("mail");
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Configure left swipe"));
  expect(screen.getAllByRole("button", { name: "Dismiss permanently" }).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: "Not this kind" })).toBeNull();
});

it("validates custom snooze days, keeps the card on failure and retries its reviewed version", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  h.updateManagedMailDecision
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue(repairDecision);
  mountWorkspace("mail");
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Configure left swipe"));
  fireEvent.click(btn("Choose days…"));
  const days = screen.getByLabelText("Days (1–365)");
  fireEvent.change(days, { target: { value: "366" } });
  expect(btn("Snooze")).toBeDisabled();
  fireEvent.click(btn("Swipe left"));
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.change(days, { target: { value: "7" } });
  fireEvent.click(btn("Swipe left"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Couldn’t save"), { id: "toast" }),
  );
  fireEvent.click(btn("In 7 days"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Snoozed for 7 days", { id: "toast" }),
  );
  expect(h.updateManagedMailDecision.mock.calls).toEqual(
    Array(2).fill(["thread", { action: "snooze", expectedVersion: 1, days: 7 }]),
  );
});

it("saves edited reply text without sending and reports unconfirmed delivery separately", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  h.updateManagedMailDecision.mockImplementationOnce(async (_id, patch) => {
    const updated = { ...repairDecision, version: 2, candidates: patch.candidates };
    h.getManagedMailState.mockResolvedValue({ decisions: [updated] });
    return updated;
  });
  h.sendManagedMailDecision.mockRejectedValueOnce(new Error("offline"));
  mountWorkspace("mail");
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Reply options"));
  fireEvent.click(btn("Edit reply"));
  fireEvent.change(screen.getByLabelText("Reply text"), { target: { value: "I am free " } });
  fireEvent.change(screen.getByLabelText("Availability"), { target: { value: "Wednesday." } });
  fireEvent.click(btn("Reply options"));
  fireEvent.click(btn("Save draft"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Draft saved", { id: "toast" }));
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(btn("Send"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("Delivery is unconfirmed"), {
      id: "toast",
    }),
  );
  expect(h.sendManagedMailDecision).toHaveBeenCalledWith("thread", {
    expectedVersion: 2,
    candidateId: "time",
    body: "I am free Wednesday.",
  });
});

it("keeps an edited reply for explicit review when the agent publishes a newer decision", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  const { client } = mountWorkspace("mail");
  fireEvent.change(await screen.findByLabelText("Availability"), { target: { value: "Friday" } });
  const changed = { ...repairDecision, version: 2, recipients: [], candidates: [] };
  h.getManagedMailState.mockResolvedValue({ decisions: [changed] });
  await act(() => client.invalidateQueries({ queryKey: ["mail", "demo", "managed"] }));
  const recover = await screen.findByRole("button", {
    name: "Use my reply with updated conversation",
  });
  expect(btn("Send")).toBeDisabled();
  fireEvent.click(recover);
  expect(screen.getByRole("radio", { name: "Write my own" })).toBeChecked();
  expect(screen.getByText("No recipient")).toBeVisible();
  fireEvent.click(btn("Swipe right"));
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("keeps other workspaces' decisions when one source fails and another is denied, retrying only the failure", async () => {
  const { ApiClientError } = await import("@personal-os/api-client");
  const denied = new ApiClientError({ code: "forbidden", message: "Forbidden", status: 403 });
  h.listScheduleProposals.mockImplementation(async (workspace: string) => {
    if (workspace === "tasks") throw denied;
    return [
      {
        timezone: "UTC",
        scheduledAt: "2026-11-25T13:00:00Z",
        previousAt: "2026-11-25T12:00:00Z",
        reason: "Open slot",
        id: "one",
        title: "Draft talk",
        workspace: "calendar",
      },
    ];
  });
  h.getFinanceInbox.mockRejectedValue(Error("offline"));
  h.getManagedMailState.mockResolvedValue({ decisions: [] });
  h.listMailRules.mockResolvedValue([]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions list />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Draft talk")).toBeVisible();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t load finances decisions. This account doesn’t have access to tasks decisions.",
      expect.objectContaining({ id: "decisions-sources-demo", action: expect.any(Object) }),
    ),
  );
  // No inline load-failure copy: Sonner carries the outcome.
  expect(screen.queryByText(/Couldn’t load|Unable to load/)).toBeNull();
  const tasksReads = h.listScheduleProposals.mock.calls.filter(([w]) => w === "tasks").length;
  const financeReads = h.getFinanceInbox.mock.calls.length;
  const options = h.error.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  act(() => options.action.onClick());
  await waitFor(() => expect(h.getFinanceInbox.mock.calls.length).toBeGreaterThan(financeReads));
  expect(h.listScheduleProposals.mock.calls.filter(([w]) => w === "tasks")).toHaveLength(
    tasksReads,
  );
  h.listScheduleProposals.mockReset().mockResolvedValue([]);
});

it("keeps unrelated Mail and stale suggestions out of the weekly plan", async () => {
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-06", deferred: [] });
  h.listScheduleProposals.mockResolvedValue([]);
  h.listTaskSuggestions.mockClear();
  const empty = vi.fn();
  // Returning from the full Tasks queue leaves suggestions in the same query cache.
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["decisions", "demo", "task-suggestions"], taskSuggestions());
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="tasks" scheduleOnly onEmptyChange={empty} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(empty).toHaveBeenCalledWith(true));
  expect(h.listTaskSuggestions).not.toHaveBeenCalled();
  expect(screen.queryByText("Learn the cello")).toBeNull();
  expect(screen.queryByText("Return the signed lease")).toBeNull();
});
