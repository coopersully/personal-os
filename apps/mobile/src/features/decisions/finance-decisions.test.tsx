// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
  FinanceDecisions,
} from "./finance-decisions";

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
        start: (complete: (result: { finished: boolean }) => void) => complete({ finished: true }),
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
  reviseScheduleProposal: vi.fn(),
  listScheduleProposals: vi.fn().mockResolvedValue([]),
  listMailRules: vi.fn().mockResolvedValue([]),
  listDecisionDeferrals: vi.fn().mockResolvedValue({ date: "2026-11-25", deferred: [] }),
  getFinanceInbox: vi.fn(),
  previewSavedMailRule: vi.fn(),
  getDomainProfile: vi.fn(),
  upsertDomainProfile: vi.fn(),
  getMailSetupContext: vi.fn(),
  activateMailRule: vi.fn(),
  updateMailRule: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  answerScheduleProposal: vi.fn(),
  getScheduleProposal: vi.fn(),
  spring: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../finances/data", () => ({ useFinance: () => ({ api: h, owner: "demo" }) }));
vi.mock("../../components/action-toast", () => import("../../../test/action-toast"));
vi.mock("sonner-native", () => ({
  toast: { loading: () => "toast", success: h.success, error: h.error, info: vi.fn() },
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
  fireEvent.click(btn("Edit proposal"));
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
  fireEvent.click(btn("Edit proposal"));
  fireEvent.click(btn("Choose category"));
  fireEvent.click(btn("Close settings"));
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(btn("Edit proposal"));
  fireEvent.click(btn("Choose category"));
  fireEvent.click(await screen.findByRole("radio", { name: "Gifts" }));
  fireEvent.click(btn("Accept category"));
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
  fireEvent.click(btn("Keep options"));
  fireEvent.click(btn("Snooze until tomorrow"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("confirm the reminder"), {
      id: "toast",
    }),
  );
  fireEvent.click(btn("Keep options"));
  fireEvent.click(btn("Snooze until tomorrow"));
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
  await waitFor(() => expect(btn("Keep options")).toBeEnabled());
  fireEvent.click(btn("Swipe left"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Proposal declined", { id: "toast" }));
  expect(h.answerScheduleProposal).toHaveBeenLastCalledWith("tasks", "task", "decline");
});
it("activates the selected rule and its draft profile in one click, with scope limited to selected inboxes", async () => {
  const rule = {
    id: "rule",
    profileId: "profile",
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
        automaticRuleExecution: true,
        email: "demo@example.test",
        mailboxes: [{ id: "box", name: "Receipts" }],
      },
    ],
  });
  const draft = {
    id: "profile",
    domain: "mail",
    status: "draft",
    version: 2,
    objective: "Organize mail",
    summary: "Mail for work",
    categories: [],
    instructions: [],
    preferences: {},
    sourceContexts: [
      { sourceId: "inbox", sourceLabel: "Work inbox", purpose: "Work" },
      { sourceId: "unselected", sourceLabel: "Personal inbox", purpose: "Personal" },
    ],
  };
  h.getDomainProfile.mockResolvedValue(draft);
  h.upsertDomainProfile.mockImplementation(async () => {
    const active = { ...draft, status: "active", version: 3 };
    h.getDomainProfile.mockResolvedValue(active);
    return active;
  });
  mountWorkspace("mail");
  await screen.findByText("Also activates your Mail profile.");
  expect(screen.getByText(/Apply Receipts after 1 day/)).toHaveTextContent(/Archive after 2 days/);
  expect(h.activateMailRule).not.toHaveBeenCalled();
  fireEvent.click(btn("Edit proposal"));
  const account = screen.getByRole("checkbox", { name: "demo@example.test" });
  fireEvent.click(account);
  expect(btn("Save changes")).toBeDisabled();
  fireEvent.click(account);
  fireEvent.click(screen.getByRole("checkbox", { name: "Apply Receipts" }));
  fireEvent.click(btn("Save changes"));
  await waitFor(() =>
    expect(h.updateMailRule).toHaveBeenCalledWith(
      "rule",
      expect.objectContaining({
        expectedVersion: 3,
        sourceIds: ["inbox"],
        actions: rule.actions.slice(1),
      }),
    ),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(btn("One Click Activate")).toBeEnabled();
  fireEvent.click(screen.getByRole("link", { name: "See details" }));
  expect(screen.getByText("Selected account")).toBeVisible();
  expect(screen.getByText("demo@example.test")).toBeVisible();
  expect(screen.queryByText("Personal inbox")).toBeNull();
  fireEvent.click(btn("Close settings"));
  expect(h.upsertDomainProfile).not.toHaveBeenCalled();
  h.upsertDomainProfile.mockRejectedValueOnce(Error("version conflict"));
  fireEvent.click(btn("One Click Activate"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(expect.stringContaining("confirm activation"), {
      id: "toast",
    }),
  );
  expect(h.activateMailRule).not.toHaveBeenCalled();
  h.activateMailRule.mockImplementation(async () => {
    h.listMailRules.mockResolvedValue([
      { ...rule, enabled: true, version: 4, policy: "approved_rule" },
    ]);
  });
  await waitFor(() => expect(btn("One Click Activate")).toBeEnabled());
  fireEvent.click(btn("One Click Activate"));
  expect(await screen.findByText("No decisions waiting.")).toBeVisible();
  expect(h.activateMailRule).toHaveBeenCalledWith(
    "rule",
    expect.objectContaining({ expectedVersion: 3, expectedCandidateIds: ["t"] }),
  );
  expect(h.success).toHaveBeenCalledWith("Rule enabled", { id: "toast" });
});

it.each([
  "tasks",
  "calendar",
] as const)("edits a proposed time in %s without accepting it", async (workspace) => {
  const proposal = {
    workspace,
    id: "sched",
    timezone: "America/New_York",
    scheduledAt: "2026-11-25T13:00:00Z",
    title: "Planning",
    reason: "Open slot",
  };
  h.listScheduleProposals.mockResolvedValue([proposal]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  mountWorkspace(workspace);
  fireEvent.click(await screen.findByRole("button", { name: "Edit proposal" }));
  expect(screen.getByLabelText("Time")).toHaveValue("08:00");
  expect(btn("Save changes")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "09:30" } });
  fireEvent.click(btn("Save changes"));
  await waitFor(() =>
    expect(h.reviseScheduleProposal).toHaveBeenCalledWith(
      workspace,
      "sched",
      "2026-11-25T14:30:00.000Z",
    ),
  );
  expect(h.answerScheduleProposal).not.toHaveBeenCalled();
});
