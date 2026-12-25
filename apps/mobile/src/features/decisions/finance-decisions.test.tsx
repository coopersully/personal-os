// @vitest-environment jsdom
import { updateManagedMailDecisionSchema } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, type PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ManagerConversation } from "../manager/conversation";
import { resetManagerDraft } from "../manager/conversation-draft";
import {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
  FinanceDecisions,
  WorkspaceDecisions,
} from "./finance-decisions";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("./inbox-review", () => ({ InboxReview: () => <div>Inbox review</div> }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("../../components/editor-header", () => ({ editorActionsOptions: () => ({}) }));
vi.mock("../manager/week-reply", () => ({
  useWeekPlan: () => undefined,
  weekReplyId: () => null,
  WeekReply: () => null,
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    AppState: { currentState: "active", addEventListener: () => ({ remove: () => {} }) },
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
  withAlpha: (color: string) => color,
  workspaceColor: () => "green",
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../finances/ui", () => ({ ReadState: ({ children }: PropsWithChildren) => children }));
const h = vi.hoisted(() => ({
  listScheduleProposals: vi.fn().mockResolvedValue([]),
  epoch: 0,
  postManagerMessage: vi.fn(),
  getManagerConversation: vi.fn().mockResolvedValue({
    ready: true,
    messages: [],
    thinking: false,
    queued: false,
    before: null,
  }),
  updateManagedMailDecision: vi.fn(),
  sendManagedMailDecision: vi.fn(),
  listMailDrafts: vi.fn().mockResolvedValue([]),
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
  spring: vi.fn(),
  dismiss: vi.fn(),
  getFinanceCategories: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("../mail/send-storage", () => ({
  getItemAsync: async (key: string) => localStorage.getItem(key),
  setItemAsync: vi.fn(async (key: string, value: string) => localStorage.setItem(key, value)),
  deleteItemAsync: vi.fn(async (key: string) => localStorage.removeItem(key)),
}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: vi.fn() },
    useFocusEffect: (callback: () => () => void) => useEffect(callback, [callback]),
  };
});
vi.mock("expo-crypto", () => ({ randomUUID: () => "request-id" }));
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => true }));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => (
    <div data-testid="keyboard-avoiding">{children}</div>
  ),
}));
vi.mock("../../components/dashboard-ui", async (load) => ({
  ...(await load<typeof import("../../components/dashboard-ui")>()),
  Collapsible: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../auth/context", () => {
  const session = { epoch: () => h.epoch, api: () => h };
  return { useAuth: () => ({ session, state: { user: { id: "demo" } } }) };
});
vi.mock("../mail/reader", () => ({ MailReader: () => null }));
vi.mock("../mail/data", () => ({
  managedMailKey: (owner: string) => ["mail", owner, "managed"],
  useMail: () => ({ api: h, owner: "demo", timeZone: "UTC" }),
  useMailThreadRead: () => vi.fn(),
}));
vi.mock("../finances/data", () => ({
  useFinance: () => {
    const epoch = h.epoch;
    return { api: h, owner: "demo", currentSession: () => h.epoch === epoch };
  },
}));
vi.mock("sonner-native", () => ({
  toast: {
    loading: () => "toast",
    success: h.success,
    error: h.error,
    info: vi.fn(),
    dismiss: h.dismiss,
  },
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  h.listMailDrafts.mockReset().mockResolvedValue([]);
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
      <FinanceDecisions workspace="finances" />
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
it.each(["failed", "confirmed"])(
  "reports a %s Finance receipt after opening the focused conversation mid-reply",
  async (result) => {
    resetManagerDraft();
    const receipt = Promise.withResolvers<unknown>();
    h.getFinanceInbox.mockResolvedValue({ data: [financeRow] });
    h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
    h.answerFinanceReview.mockResolvedValue(undefined);
    h.getFinanceReviewHistoryItem.mockReturnValueOnce(receipt.promise);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (embedded: boolean) => (
      <QueryClientProvider client={client}>
        <ManagerConversation embedded={embedded} />
      </QueryClientProvider>
    );
    const input = () => screen.getByRole("textbox", { name: "Reply to your agent" });
    const view = render(tree(true));
    // Beside a page the decision waits as one line until it is opened.
    fireEvent.click(await screen.findByRole("button", { name: "1 item needs your decision" }));
    await screen.findByText("Use Groceries?");
    fireEvent.change(input(), { target: { value: "yes" } });
    fireEvent.click(btn("Send message"));
    await waitFor(() => expect(h.getFinanceReviewHistoryItem).toHaveBeenCalledWith("pending"));
    view.rerender(tree(false));
    await waitFor(() => expect(h.getFinanceInbox).toHaveBeenCalledTimes(2));
    expect(input()).toBeDisabled();
    expect(h.postManagerMessage).not.toHaveBeenCalled();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    await act(async () => {
      if (result === "failed") receipt.reject(Error("offline"));
      else {
        h.getFinanceInbox.mockResolvedValue({ data: [] });
        receipt.resolve({
          id: financeRow.id,
          status: "resolved",
          revision: "2",
          resolution: { ...financeRow.proposedResolution, answer: "Use Groceries" },
        });
      }
    });
    await waitFor(() => expect(input()).toBeEnabled());
    expect(h.answerFinanceReview).toHaveBeenCalledOnce();
    if (result === "failed") {
      expect(h.error).toHaveBeenCalledExactlyOnceWith(
        "Couldn’t confirm this decision. You can retry.",
        { id: "toast" },
      );
      expect(h.postManagerMessage).not.toHaveBeenCalled();
      expect(input()).toHaveValue("yes");
    } else {
      expect(h.success).toHaveBeenCalledWith("Category accepted", { id: "toast" });
      expect(h.postManagerMessage).toHaveBeenCalledExactlyOnceWith({
        id: "request-id",
        text: "Decision: Use Groceries? · Market [finances:pending:1]\n\nyes",
        recordOnly: true,
      });
      expect(input()).toHaveValue("");
      await waitFor(() => expect(screen.queryByText("Use Groceries?")).toBeNull());
    }
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["decisions", "demo"] });
    expect(screen.queryByText(/Couldn’t confirm|Category accepted|Message sent/)).toBeNull();
  },
);

it.each(["receipt", "refresh", "unchanged"])(
  "binds an applied Finance card to its session through %s",
  async (phase) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ref = createRef<FinanceDecisionReply>();
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    h.getFinanceInbox.mockResolvedValueOnce({ data: [financeRow] }).mockResolvedValue({ data: [] });
    // Let the inbox drop the answered card before the other invalidations finish.
    const invalidate = client.invalidateQueries.bind(client);
    vi.spyOn(client, "invalidateQueries").mockImplementation(async (filters, options) => {
      await invalidate(filters, options);
      if (filters?.queryKey?.[0] === "finances") await hold;
    });
    h.getFinanceCategories.mockResolvedValue([{ id: categoryId, name: "Groceries" }]);
    h.answerFinanceReview.mockResolvedValue(undefined);
    h.getFinanceReviewHistoryItem.mockImplementation(async () => {
      if (phase === "receipt") await hold;
      return {
        id: financeRow.id,
        status: "resolved",
        revision: "2",
        resolution: { ...financeRow.proposedResolution, answer: "Use Groceries" },
      };
    });
    render(
      <QueryClientProvider client={client}>
        <FinanceDecisions workspace="finances" replyRef={ref} />
      </QueryClientProvider>,
    );
    await screen.findByText("Use Groceries?");
    const captured = ref.current;
    let response!: ReturnType<typeof answerFinanceDecisionReply>;
    await act(async () => {
      response = answerFinanceDecisionReply("yes", captured, ref.current);
    });
    expect(h.getFinanceReviewHistoryItem).toHaveBeenCalledWith("pending");
    if (phase !== "receipt") await waitFor(() => expect(ref.current).toBeNull());
    if (phase !== "unchanged") h.epoch++;
    await act(async () => {
      release();
      expect(await response).toBe(phase === "unchanged" ? "applied" : "unconfirmed");
    });
    if (phase === "unchanged") {
      await waitFor(() => expect(ref.current).toBeNull());
      expect(h.success).toHaveBeenCalledWith("Category accepted", { id: "toast" });
    } else {
      expect(h.dismiss).toHaveBeenCalledWith("toast");
      expect(await captured?.run("accept")).toBe("unconfirmed");
      if (phase === "receipt") {
        expect(h.success).not.toHaveBeenCalled();
        expect(h.getFinanceInbox).toHaveBeenCalledTimes(1);
      }
    }
    expect(h.answerFinanceReview).toHaveBeenCalledTimes(1);
  },
);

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
  const task = {
    ...proposal,
    id: "task",
    previousAt: null,
    title: "Plan weekend",
    workspace: "tasks",
  };
  h.listScheduleProposals.mockResolvedValue([task]);
  mountWorkspace("tasks");
  await screen.findByText("Plan weekend");
  fireEvent.click(btn("Measure card"));
  fireEvent.click(btn("Short swipe"));
  expect(h.spring).toHaveBeenCalled();
  expect(h.answerScheduleProposal).not.toHaveBeenCalled();
  h.getScheduleProposal
    .mockResolvedValueOnce({ ...task, status: "pending" })
    .mockResolvedValueOnce({ ...task, status: "declined" });
  fireEvent.click(btn("Swipe right"));
  await waitFor(() =>
    expect(h.answerScheduleProposal).toHaveBeenCalledWith("tasks", "task", "accept", "1"),
  );
  await waitFor(() => expect(btn("Keep")).toBeEnabled());
  fireEvent.click(btn("Swipe left"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Proposal declined", { id: "toast" }));
  expect(h.answerScheduleProposal).toHaveBeenLastCalledWith("tasks", "task", "decline", "1");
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
  sourceThreadRevision: "2026-12-18T07:00:00.000Z",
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
const jo = {
  ...repairDecision,
  recipients: ["jo@example.test"],
  deadlineAt: "2026-12-18T09:00:00.000Z",
  candidates: [{ id: "lease", label: "Accept", segments: [{ kind: "text", value: "I agree." }] }],
};
function mockDraftWrites(decision: typeof repairDecision = jo) {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [decision] });
  h.updateManagedMailDecision.mockImplementation(async (_id, patch) => {
    updateManagedMailDecisionSchema.parse(patch);
    const saved = { ...decision, version: patch.expectedVersion + 1, candidates: patch.candidates };
    h.getManagedMailState.mockResolvedValue({ decisions: [saved] });
    return saved;
  });
}
it("swipes Jo's prefilled suggestion into a private, reversible reply without sending", async () => {
  mockDraftWrites();
  mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Swipe right"));
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Draft saved", {
      id: "toast",
      duration: 10_000,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(1);
  expect(h.updateManagedMailDecision).toHaveBeenCalledWith("thread", {
    action: "edit",
    expectedVersion: 1,
    candidates: [
      expect.objectContaining({
        id: "write_my_own",
        segments: [expect.objectContaining({ value: "I agree." })],
      }),
      ...jo.candidates,
    ],
  });
  expect(screen.queryByText("Draft saved")).toBeNull();
  expect(await screen.findByText("Review reply")).toBeVisible();
  expect(screen.getByText("To jo@example.test")).toBeVisible();
  expect(screen.getByText("I agree.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Swipe right" })).toBeNull();
  const undo = h.success.mock.calls[0]?.[1].action.onClick;
  await act(async () => {
    undo();
    undo();
  });
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Undo", expect.objectContaining({ id: "toast" })),
  );
  expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(2);
  expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith("thread", {
    action: "edit",
    expectedVersion: 2,
    candidates: jo.candidates,
  });
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  expect(await screen.findByRole("radio", { name: "Accept" })).toBeChecked();
});

it("reopens a prepared reply without writing twice and lets the person edit it before sending", async () => {
  mockDraftWrites();
  const { unmount } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  await screen.findByText("Review reply");
  unmount();
  mountMail({ bounded: true });
  expect(await screen.findByLabelText("Your reply")).toHaveValue("I agree.");
  expect(screen.queryByRole("button", { name: "Swipe right" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Swipe left" })).toBeNull();
  fireEvent.click(btn("Review reply"));
  fireEvent.click(await screen.findByRole("button", { name: "Edit reply" }));
  fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "I have questions." } });
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(btn("Save draft"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm draft",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(screen.queryByText("Couldn’t confirm draft")).toBeNull();
  expect(screen.getByLabelText("Your reply")).toHaveValue("I have questions.");
  expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(2);
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it.each([
  ["draft", "fails"],
  ["undo", "fails"],
  ["send", "fails"],
  ["draft", "hangs"],
  ["undo", "hangs"],
  ["send", "hangs"],
] as const)("preserves the confirmed %s result when refresh %s", async (action, refresh) => {
  mockDraftWrites();
  const { client } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  const fail = () => {
    const invalidate = vi.spyOn(client, "invalidateQueries");
    if (refresh === "hangs") invalidate.mockReturnValue(new Promise(() => {}));
    else invalidate.mockRejectedValue(Error("offline"));
  };
  if (action === "draft") fail();
  fireEvent.click(btn("Save draft"));
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith(
      "Draft saved",
      expect.objectContaining({ action: expect.anything() }),
    ),
  );
  if (action !== "draft") {
    await screen.findByText("Review reply");
    fail();
    if (action === "undo") {
      await act(async () => h.success.mock.calls[0]?.[1].action.onClick());
      await waitFor(() =>
        expect(h.success).toHaveBeenCalledWith(
          "Undo",
          expect.objectContaining({ description: "Change undone." }),
        ),
      );
    } else {
      h.sendManagedMailDecision.mockResolvedValueOnce({
        ...markedReply,
        version: 3,
        state: "resolved",
      });
      fireEvent.click(btn("Send"));
      await waitFor(() => expect(h.success).toHaveBeenCalledWith("Reply sent", { id: "toast" }));
      expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
    }
  }
  expect(h.error).not.toHaveBeenCalled();
  if (action === "draft") {
    expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
    fireEvent.click(btn("Edit reply"));
    expect(btn("Review reply")).toBeEnabled();
  } else if (action === "undo") {
    const save = await screen.findByRole("button", { name: "Save draft" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
    expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith(
      "thread",
      expect.objectContaining({ expectedVersion: 3 }),
    );
  } else {
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Review reply" })).toBeNull();
  }
});

it("keeps text written after saving when Undo restores an older set of options", async () => {
  mockDraftWrites();
  const { client } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  vi.spyOn(client, "invalidateQueries").mockRejectedValue(Error("offline"));
  fireEvent.click(btn("Save draft"));
  fireEvent.click(await screen.findByRole("button", { name: "Edit reply" }));
  fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Keep this change." } });
  await act(async () => h.success.mock.calls[0]?.[1].action.onClick());
  await screen.findByRole("button", { name: "Use my reply with updated conversation" });
  expect(screen.getByLabelText("Your reply")).toHaveValue("Keep this change.");
  expect(btn("Save draft")).toBeDisabled();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("refuses an unrelated private save receipt before offering confirmation", async () => {
  mockDraftWrites();
  h.updateManagedMailDecision.mockResolvedValueOnce({
    ...markedReply,
    version: 2,
    recipients: ["other@example.test"],
  });
  mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm draft",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(screen.queryByText("Couldn’t confirm draft")).toBeNull();
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("stops before dispatch when another device supersedes the reviewed revision during pickup", async () => {
  mockDraftWrites();
  const { client } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  const send = await screen.findByRole("button", { name: "Send" });
  h.listMailDrafts.mockImplementationOnce(async () => {
    const newer = { decisions: [{ ...markedReply, version: 3 }] };
    h.getManagedMailState.mockResolvedValue(newer);
    client.setQueryData(["mail", "demo", "managed"], newer);
    return [];
  });
  fireEvent.click(send);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Mail changed", expect.objectContaining({ id: "toast" })),
  );
  expect(screen.queryByText("Mail changed")).toBeNull();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});

it.each([
  { state: "open" },
  { version: 5 },
  { threadId: "other" },
  { sourceMessageId: "other" },
  { recipients: ["other@example.test"] },
  { candidates: jo.candidates },
])("never claims a mismatched send receipt or replays a picked-up reply (%j)", async (changed) => {
  mockDraftWrites();
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([
      {
        managedDecision: true,
        threadId: "thread",
        sendStatus: "sending",
        reconciliationState: "in_progress",
      },
    ]);
    return { ...markedReply, version: 3, state: "resolved", ...changed };
  });
  mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  fireEvent.click(await screen.findByRole("button", { name: "Send" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Delivery is unconfirmed",
      expect.objectContaining({ id: "toast" }),
    ),
  );
  expect(screen.queryByText("Delivery is unconfirmed")).toBeNull();
  expect(h.success).not.toHaveBeenCalledWith("Reply sent", expect.anything());
  fireEvent.click(btn("Check again"));
  await waitFor(() => expect(btn("Check again")).toBeEnabled());
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel send and review" })).toBeNull();
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("hands a timed-out send to Mail recovery and only permits a new review after reconciliation", async () => {
  const { router } = await import("expo-router");
  mockDraftWrites();
  const draft = {
    id: "draft-id",
    threadId: "thread",
    managedDecision: true,
    sendStatus: "reconcile",
    reconciliationState: "none",
    to: [{ address: "jo@example.test" }],
    cc: [],
    body: "I agree.",
  };
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([draft]);
    throw Error("lost response");
  });
  const { unmount } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  fireEvent.click(await screen.findByRole("button", { name: "Send" }));
  const open = await screen.findByRole("button", { name: "Check Sent Mail and Drafts" });
  await waitFor(() => expect(open).toBeEnabled());
  fireEvent.click(open);
  expect(router.push).toHaveBeenCalledWith("/mail/mailboxes");
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  expect(JSON.stringify(localStorage)).not.toContain("I agree.");
  unmount();
  mountWorkspace("mail");
  fireEvent.click(await screen.findByRole("button", { name: "Review reply" }));
  await screen.findByRole("button", { name: "Check again" });
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  h.listMailDrafts.mockResolvedValue([{ ...draft, sendStatus: "draft" }]);
  fireEvent.click(btn("Check again"));
  fireEvent.click(await screen.findByRole("button", { name: "Review reply" }));
  await screen.findByRole("button", { name: "Send" });
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("keeps missing evidence locked after remount and never replays Send on a failed read", async () => {
  mockDraftWrites();
  h.sendManagedMailDecision.mockRejectedValueOnce(Error("timeout"));
  const { unmount } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  fireEvent.click(await screen.findByRole("button", { name: "Send" }));
  await waitFor(() => expect(h.error).toHaveBeenCalled());
  unmount();
  mountWorkspace("mail");
  fireEvent.click(await screen.findByRole("button", { name: "Review reply" }));
  await screen.findByRole("button", { name: "Check again" });
  h.listMailDrafts.mockRejectedValueOnce(Error("offline"));
  fireEvent.click(btn("Check again"));
  await waitFor(() => expect(btn("Check again")).toBeEnabled());
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

const markedReply = {
  ...jo,
  candidates: [
    {
      id: "write_my_own",
      label: "Write my own",
      segments: [{ kind: "freeform", value: "I agree.", label: "Your reply" }],
    },
    ...jo.candidates,
  ],
};
it("converts a focused Mail proposal to direct review without a second swipe and preserves its deadline", async () => {
  mockDraftWrites();
  const onDecision = vi.fn();
  mountMail({ requestedMailReply: { thread: "thread", revision: "1" }, onDecision });
  await screen.findByText(jo.title);
  expect(screen.getByText(/Reply by Dec 18.*9:00 AM/)).toBeVisible();
  fireEvent.click(btn("Swipe right"));
  expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
  expect(screen.getByText(/Reply by Dec 18.*9:00 AM/)).toBeVisible();
  expect(onDecision).toHaveBeenLastCalledWith(null);
  fireEvent.click(btn("Edit reply"));
  expect(screen.queryByRole("button", { name: "Swipe right" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Next decision" })).toBeNull();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("offers saved replies in Mail outside the choice count even when their options reorder", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({
    decisions: [
      { ...markedReply, candidates: [...markedReply.candidates].reverse(), title: "Lease for Jo" },
      { ...jo, threadId: "second", title: "Confirm pickup" },
    ],
  });
  const onDecision = vi.fn();
  mountMail({ onDecision, bounded: true });
  fireEvent.click(await screen.findByRole("button", { name: "Review reply · Lease for Jo" }));
  expect(screen.getByLabelText("Your reply")).toHaveValue("I agree.");
  expect(screen.queryByRole("button", { name: "Swipe right" })).toBeNull();
  expect(onDecision).toHaveBeenLastCalledWith(null);
  fireEvent.click(btn("Back to decisions"));
  expect(screen.getByText("Confirm pickup")).toBeVisible();
  expect(onDecision).toHaveBeenLastCalledWith(expect.objectContaining({ count: 1 }));
});

it.each(["superseded", "closed", "revoked", "missing"] as const)(
  "never substitutes another decision when a Mail target becomes %s",
  async (state) => {
    const { ApiClientError } = await import("@personal-os/api-client");
    const other = { ...jo, threadId: "other", title: "Unrelated question" };
    h.listMailRules.mockResolvedValue([]);
    h.getManagedMailState.mockResolvedValue({ decisions: [other, markedReply] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <WorkspaceDecisions
          workspace="mail"
          requestedMailReply={{ thread: "thread", revision: "1" }}
        />
      </QueryClientProvider>,
    );
    await screen.findByRole("button", { name: "Review reply" });
    if (state === "revoked")
      h.getManagedMailState.mockRejectedValueOnce(
        new ApiClientError({ code: "forbidden", status: 403, message: "denied" }),
      );
    else
      h.getManagedMailState.mockResolvedValue({
        decisions: [
          other,
          ...(state === "missing"
            ? []
            : [
                {
                  ...markedReply,
                  version: state === "superseded" ? 2 : 1,
                  state: state === "closed" ? "resolved" : "open",
                },
              ]),
        ],
      });
    await act(() => client.invalidateQueries({ queryKey: ["mail", "demo", "managed"] }));
    expect(await screen.findByText("This reply is no longer available.")).toBeVisible();
    expect(screen.queryByText("Unrelated question")).toBeNull();
    expect(screen.queryByText(jo.title)).toBeNull();
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  },
);

async function openInterruptedSend(refresh?: "fails" | "hangs") {
  const { replyDelivery } = await import("./managed-reply-delivery");
  mockDraftWrites(markedReply);
  await replyDelivery("demo", jo.threadId, jo.version).mark();
  const { client } = mountWorkspace("mail");
  if (refresh === "fails")
    vi.spyOn(client, "invalidateQueries").mockRejectedValue(Error("offline"));
  if (refresh === "hangs")
    vi.spyOn(client, "invalidateQueries").mockReturnValue(new Promise(() => {}));
  fireEvent.click(await screen.findByRole("button", { name: "Review reply" }));
  return screen.findByRole("button", { name: "Cancel send and review" });
}

it("retires a pre-dispatch crash by advancing the exact saved revision before allowing review", async () => {
  const cancel = await openInterruptedSend();
  fireEvent.click(btn("Check again"));
  await waitFor(() => expect(cancel).toBeEnabled());
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(1);
  fireEvent.click(cancel);
  fireEvent.click(cancel);
  await screen.findByRole("button", { name: "Send" });
  expect(h.updateManagedMailDecision.mock.calls).toEqual([
    [
      "thread",
      {
        action: "edit",
        expectedVersion: 1,
        candidates: markedReply.candidates,
      },
    ],
  ]);
  expect(localStorage.length).toBe(0);
  expect(h.success).toHaveBeenCalledWith(
    "Send cancelled",
    expect.objectContaining({ id: "toast" }),
  );
  expect(screen.queryByText("Send cancelled")).toBeNull();
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it.each(["fails", "hangs"] as const)(
  "can review the new revision after cancellation when refresh %s",
  async (refresh) => {
    const cancel = await openInterruptedSend(refresh);
    fireEvent.click(cancel);
    await waitFor(() => expect(h.success).toHaveBeenCalled());
    expect(await screen.findByRole("button", { name: "Send" })).toBeEnabled();
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
    fireEvent.click(btn("Edit reply"));
    expect(screen.getByLabelText("Your reply")).toHaveValue("I agree.");
    expect(btn("Review reply")).toBeEnabled();
  },
);

it.each(["removed", "superseded"] as const)(
  "never restores a %s Mail decision from a late save",
  async (state) => {
    mockDraftWrites();
    const { client } = mountWorkspace("mail");
    await screen.findByText(jo.title);
    vi.spyOn(client, "invalidateQueries").mockRejectedValue(Error("offline"));
    let finish = () => {};
    h.updateManagedMailDecision.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          finish = () => resolve({ ...markedReply, version: 2 });
        }),
    );
    fireEvent.click(btn("Save draft"));
    const key = ["mail", "demo", "managed"];
    const next = {
      decisions:
        state === "removed" ? [] : [{ ...jo, version: 3, recipients: ["new@example.test"] }],
    };
    client.setQueryData(key, next);
    await waitFor(() => expect(screen.queryByText("To jo@example.test")).toBeNull());
    await act(async () => finish());
    expect(client.getQueryData(key)).toEqual(next);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  },
);

it.each(["stale", "unchanged", "admitted", "edited"] as const)(
  "keeps the send guard when Mail reports %s during cancellation",
  async (condition) => {
    const cancel = await openInterruptedSend();
    if (condition === "admitted" || condition === "edited") {
      h.listMailDrafts.mockResolvedValue([
        {
          threadId: "thread",
          managedDecision: true,
          sendStatus: condition === "admitted" ? "sending" : "draft",
          reconciliationState: "none",
          body: "Changed",
        },
      ]);
    } else if (condition === "stale") {
      const { ApiClientError } = await import("@personal-os/api-client");
      h.updateManagedMailDecision.mockRejectedValueOnce(
        new ApiClientError({ code: "conflict", status: 409, message: "Mail changed" }),
      );
    } else h.updateManagedMailDecision.mockResolvedValueOnce(markedReply);
    fireEvent.click(cancel);
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith(
        "Couldn’t confirm cancellation",
        expect.objectContaining({ id: "toast" }),
      ),
    );
    expect(screen.queryByText("Couldn’t confirm cancellation")).toBeNull();
    expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(
      condition === "admitted" || condition === "edited" ? 0 : 1,
    );
    expect(localStorage.length).toBe(1);
    expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
    expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  },
);

it("recovers a confirmed refusal when deleting its device marker fails", async () => {
  const { ApiClientError } = await import("@personal-os/api-client");
  const storage = await import("../mail/send-storage");
  mockDraftWrites();
  mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  h.sendManagedMailDecision.mockImplementationOnce(async () => {
    h.listMailDrafts.mockResolvedValue([
      {
        threadId: "thread",
        managedDecision: true,
        sendStatus: "draft",
        reconciliationState: "none",
        to: [{ address: "jo@example.test" }],
        cc: [],
        body: "I agree.",
      },
    ]);
    throw new ApiClientError({
      status: 503,
      code: "service_unavailable",
      details: { retrySafe: true },
      message: "Refused",
    });
  });
  vi.mocked(storage.deleteItemAsync).mockRejectedValueOnce(Error("offline"));
  fireEvent.click(await screen.findByRole("button", { name: "Send" }));
  const cancel = await screen.findByRole("button", { name: "Cancel send and review" });
  await waitFor(() => expect(cancel).toBeEnabled());
  fireEvent.click(cancel);
  await screen.findByRole("button", { name: "Send" });
  expect(localStorage.length).toBe(0);
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("clears an unused send marker on session loss before dispatch", async () => {
  const storage = await import("../mail/send-storage");
  mockDraftWrites();
  mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  vi.mocked(storage.setItemAsync).mockImplementationOnce(async (key, value) => {
    localStorage.setItem(key, value);
    h.epoch++;
  });
  fireEvent.click(await screen.findByRole("button", { name: "Send" }));
  await waitFor(() => expect(storage.deleteItemAsync).toHaveBeenCalled());
  expect(localStorage.length).toBe(0);
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("refuses stale Undo and withdraws send confirmation when another device changes the draft", async () => {
  const { ApiClientError } = await import("@personal-os/api-client");
  mockDraftWrites();
  const { client } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  await screen.findByText("Review reply");
  h.getManagedMailState.mockResolvedValue({
    decisions: [{ ...jo, version: 3, recipients: ["new@example.test"] }],
  });
  await act(() => client.invalidateQueries({ queryKey: ["mail", "demo", "managed"] }));
  await screen.findByText("To new@example.test");
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull();
  h.updateManagedMailDecision.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", status: 409, message: "Changed" }),
  );
  await act(async () => h.success.mock.calls[0]?.[1].action.onClick());
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Undo",
      expect.objectContaining({
        id: "toast",
        description: expect.stringContaining("changed again"),
      }),
    ),
  );
  expect(h.updateManagedMailDecision).toHaveBeenLastCalledWith("thread", {
    action: "edit",
    expectedVersion: 2,
    candidates: jo.candidates,
  });
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
});

it("keeps a draft Undo bound to the same authenticated session after leaving the review", async () => {
  mockDraftWrites();
  const { unmount } = mountWorkspace("mail");
  await screen.findByText(jo.title);
  fireEvent.click(btn("Save draft"));
  await screen.findByText("Review reply");
  unmount();
  h.epoch++;
  h.success.mock.calls[0]?.[1].action.onClick();
  expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("prepares a complete reply in the card and sends the exact saved revision", async () => {
  h.listMailRules.mockResolvedValue([]);
  const decision = repairDecision;
  h.getManagedMailState.mockResolvedValue({
    decisions: [decision, { ...decision, threadId: "second", title: "Confirm pickup" }],
  });
  h.updateManagedMailDecision.mockImplementation(async (_id, patch) => {
    const saved = { ...decision, version: 2, candidates: patch.candidates };
    h.getManagedMailState.mockResolvedValue({ decisions: [saved] });
    return saved;
  });
  h.sendManagedMailDecision.mockImplementation(async () => {
    h.getManagedMailState.mockResolvedValue({ decisions: [] });
    return {
      ...decision,
      state: "resolved",
      version: 3,
      candidates: h.updateManagedMailDecision.mock.calls[0]?.[1].candidates,
    };
  });
  mountWorkspace("mail");
  await screen.findByText("Schedule the repair");
  expect(btn("Save draft")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Availability"), { target: { value: "Friday morning." } });
  const offered = screen.getByRole("radio", { name: "Offer a time" });
  const custom = screen.getByRole("radio", { name: "Write my own" });
  expect(offered).toBeChecked();
  fireEvent.click(custom);
  expect(custom).toBeChecked();
  expect(offered).not.toBeChecked();
  expect(btn("Save draft")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Your reply"), {
    target: { value: "Can we do Saturday instead?" },
  });
  expect(btn("Save draft")).toBeEnabled();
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
  expect(h.error).toHaveBeenCalledWith("Another draft is open", expect.anything());
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "Write my own" }));
  expect(screen.getByLabelText("Your reply")).toHaveValue("Can we do Saturday instead?");
  fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("radio", { name: "Offer a time" }));
  fireEvent.click(btn("Swipe right"));
  await screen.findByText("Review reply");
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(btn("Send"));
  await waitFor(() =>
    expect(h.sendManagedMailDecision).toHaveBeenCalledWith("thread", {
      candidateId: "write_my_own",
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
  fireEvent.click(btn("Configure left action"));
  fireEvent.click(screen.getAllByRole("button", { name: option }).at(-1)!);
  expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  if (action !== "snooze") {
    fireEvent.click(btn("Swipe left"));
    expect(h.updateManagedMailDecision).not.toHaveBeenCalled();
  }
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
  fireEvent.click(btn("Configure left action"));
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
  fireEvent.click(btn("Configure left action"));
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
  fireEvent.click(btn("Configure left action"));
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
  h.updateManagedMailDecision.mockImplementation(async (_id, patch) => {
    const updated = {
      ...repairDecision,
      version: patch.expectedVersion + 1,
      candidates: patch.candidates,
    };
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
  fireEvent.click(btn("Save edits"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Edits saved", { id: "toast" }));
  fireEvent.click(btn("Save draft"));
  await screen.findByText("Review reply");
  expect(h.sendManagedMailDecision).not.toHaveBeenCalled();
  fireEvent.click(btn("Send"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Delivery is unconfirmed", {
      id: "toast",
      description: "Check Sent Mail before retrying.",
    }),
  );
  expect(screen.queryByText("Delivery is unconfirmed")).toBeNull();
  expect(h.sendManagedMailDecision).toHaveBeenCalledWith("thread", {
    expectedVersion: 3,
    candidateId: "write_my_own",
    body: "I am free Wednesday.",
  });
});

it.each([
  ["conflict", 409, undefined, "Mail changed", "Check Sent Mail before retrying."],
  ["invalid_request", 400, undefined, "Reply not sent", "Check the recipients and reply fields."],
  ["forbidden", 403, undefined, "Reply not sent", "Check your Mail access."],
  [
    "service_unavailable",
    503,
    { retrySafe: true, partialEffect: false },
    "Reply not sent",
    "Your mail provider declined the reply.",
  ],
  [
    "service_unavailable",
    503,
    { partialEffect: true },
    "Delivery is unconfirmed",
    "Check Sent Mail before retrying.",
  ],
] as const)(
  "refreshes and closes confirmation after %s (%j, %j)",
  async (code, status, details, title, description) => {
    const { ApiClientError } = await import("@personal-os/api-client");
    mockDraftWrites();
    h.sendManagedMailDecision.mockRejectedValueOnce(
      new ApiClientError({ code, status, details, message: "Private server details" }),
    );
    mountWorkspace("mail");
    await screen.findByText(jo.title);
    fireEvent.click(btn("Save draft"));
    await screen.findByText("Review reply");
    const reads = h.getManagedMailState.mock.calls.length;
    fireEvent.click(btn("Send"));
    await waitFor(() => expect(h.error).toHaveBeenCalledWith(title, { id: "toast", description }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Send" })).toBeNull());
    expect(h.getManagedMailState.mock.calls.length).toBeGreaterThan(reads);
    expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(title)).toBeNull();
    expect(screen.queryByText(description)).toBeNull();
  },
);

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
  expect(btn("Save draft")).toBeDisabled();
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
      <WorkspaceDecisions />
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

function mountMail(props: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="mail" {...props} />
    </QueryClientProvider>,
  );
}

it("says when the managed inbox last checked in, or that it hasn't yet", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-04", deferred: [] });
  h.getManagedMailState.mockResolvedValueOnce({
    decisions: [],
    lastCheckInAt: null,
    latestStatus: { writtenAt: "2026-12-04T15:30:00Z" },
  });
  const first = mountMail({ bounded: true });
  expect(await first.findByText("No action required")).toBeTruthy();
  expect(first.getByText(/^Last check-in /)).toBeTruthy();
  first.unmount();
  h.getManagedMailState.mockResolvedValueOnce({ decisions: [] });
  mountMail({ bounded: true });
  expect(await screen.findByText("No check-in yet")).toBeTruthy();
});

it("offers a retry when Mail decisions can't be read", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockRejectedValueOnce(new Error("offline"));
  mountMail();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t load Mail decisions.",
      expect.objectContaining({ id: "managed-mail-load-demo", action: expect.any(Object) }),
    ),
  );
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  const options = h.error.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  act(() => options.action.onClick());
  expect(await screen.findByText(repairDecision.title)).toBeTruthy();
  expect(screen.queryByText("Couldn’t load Mail decisions.")).toBeNull();
});

it("opens on the preferred thread, pages back and forth and reports the shown decision", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({
    decisions: [repairDecision, { ...repairDecision, threadId: "second", title: "Confirm pickup" }],
  });
  const onDecision = vi.fn();
  const view = mountMail({ bounded: true, preferredMailThread: "second", onDecision });
  expect(await screen.findByText("Confirm pickup")).toBeTruthy();
  expect(screen.getByText("2 of 2")).toBeTruthy();
  await waitFor(() =>
    expect(onDecision).toHaveBeenLastCalledWith(
      expect.objectContaining({ label: "Confirm pickup", color: "green", count: 2 }),
    ),
  );
  fireEvent.click(btn("Previous decision"));
  expect(await screen.findByText(repairDecision.title)).toBeTruthy();
  expect(screen.getByText("1 of 2")).toBeTruthy();
  view.unmount();
  expect(onDecision).toHaveBeenLastCalledWith(null);
});

it("re-reads decisions when another window says this person answered one, not someone else", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  mountMail();
  await screen.findByText(repairDecision.title);
  const reads = h.getManagedMailState.mock.calls.length;
  const other = new BroadcastChannel("personal-os.decisions");
  other.postMessage("someone-else");
  await new Promise((done) => setTimeout(done, 50));
  expect(h.getManagedMailState.mock.calls.length).toBe(reads);
  other.postMessage("demo");
  await waitFor(() => expect(h.getManagedMailState.mock.calls.length).toBeGreaterThan(reads));
  other.close();
});

const moveProposal = {
  timezone: "UTC",
  scheduledAt: "2026-11-25T13:00:00Z",
  previousAt: "2026-11-25T12:00:00Z",
  reason: "Open slot",
  id: "move",
  title: "Dentist",
  workspace: "calendar",
};

it("reports denied schedule access once without retrying a typed answer", async () => {
  h.listScheduleProposals.mockResolvedValue([moveProposal]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  h.answerScheduleProposal.mockRejectedValueOnce({ status: 403 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<FinanceDecisionReply>();
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="calendar" replyRef={ref} joined />
    </QueryClientProvider>,
  );
  await screen.findByText("Dentist");
  await act(async () => {
    expect(await ref.current?.run("accept")).toBe("denied");
  });
  expect(h.error).toHaveBeenCalledExactlyOnceWith("Decision access required", {
    id: "toast",
    description: "Check your signed-in account and workspace permissions.",
  });
  expect(h.answerScheduleProposal).toHaveBeenCalledOnce();
  expect(h.getScheduleProposal).not.toHaveBeenCalled();
  expect(screen.queryByText(/Decision access required|workspace permissions/)).toBeNull();
});

it("moves a calendar event by typed reply and says when the proposal changed first", async () => {
  h.listScheduleProposals.mockResolvedValue([moveProposal]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  h.answerScheduleProposal.mockResolvedValue(undefined);
  h.getScheduleProposal.mockResolvedValueOnce({ ...moveProposal, status: "accepted" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<FinanceDecisionReply>();
  render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="calendar" replyRef={ref} joined />
    </QueryClientProvider>,
  );
  await screen.findByText("Dentist");
  expect(ref.current?.verb).toBe("move");
  await act(async () => {
    expect(await ref.current?.run("accept")).toBe("applied");
  });
  expect(h.success).toHaveBeenCalledWith("Schedule updated", { id: "toast" });
  h.getScheduleProposal.mockResolvedValueOnce({ ...moveProposal, status: "accepted" });
  await act(async () => {
    expect(await ref.current?.run("decline")).toBe("stale");
  });
  const { toast } = await import("sonner-native");
  expect(toast.info).toHaveBeenCalledWith("The decision changed. Check the latest proposal.", {
    id: "toast",
  });
});

it("only dismisses a decision's toast when its answer lands after the queue closed", async () => {
  h.listScheduleProposals.mockResolvedValue([{ ...moveProposal, workspace: "tasks" }]);
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-11-25", deferred: [] });
  let answer: (value: unknown) => void = () => {};
  h.answerScheduleProposal.mockReturnValueOnce(new Promise((done) => (answer = done)));
  h.getScheduleProposal.mockResolvedValue({
    ...moveProposal,
    workspace: "tasks",
    status: "accepted",
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ref = createRef<FinanceDecisionReply>();
  const view = render(
    <QueryClientProvider client={client}>
      <FinanceDecisions workspace="tasks" replyRef={ref} />
    </QueryClientProvider>,
  );
  await screen.findByText("Dentist");
  expect(ref.current?.verb).toBe("schedule");
  const running = ref.current?.run("accept");
  view.unmount();
  await act(async () => {
    answer(undefined);
    expect(await running).toBe("applied");
  });
  const { toast } = await import("sonner-native");
  expect(toast.dismiss).toHaveBeenCalledWith("toast");
  expect(h.success).not.toHaveBeenCalled();
});

it("labels unnamed reply fields by kind and lets a date be written instead", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({
    decisions: [
      {
        ...repairDecision,
        candidates: [
          {
            id: "when",
            label: "Offer a slot",
            segments: [
              { kind: "text", value: "How about " },
              { kind: "date", value: "" },
              { kind: "text", value: " at " },
              { kind: "time", value: "" },
              { kind: "freeform", value: "" },
            ],
          },
        ],
      },
    ],
  });
  mountMail();
  await screen.findByText(repairDecision.title);
  expect(screen.getByText("How about [date] at [time][freeform]")).toBeTruthy();
  expect(screen.getAllByText("Date").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Time").length).toBeGreaterThan(0);
  expect(screen.getByLabelText("Your reply")).toBeTruthy();
  fireEvent.click(screen.getAllByRole("button", { name: "Write instead" })[0] as HTMLElement);
  // The date is now typed like any other free answer.
  expect(screen.getAllByLabelText("Your reply")).toHaveLength(2);
  expect(screen.getAllByText("Time").length).toBeGreaterThan(0);
  expect(btn("Save draft")).toBeDisabled();
});

it("starts a decision without suggested replies on the person's own reply", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [{ ...repairDecision, candidates: [] }] });
  const ref = createRef<FinanceDecisionReply>();
  mountMail({ replyRef: ref });
  await screen.findByText(repairDecision.title);
  expect(screen.getByRole("radio", { name: "Write my own" })).toBeChecked();
  fireEvent.click(btn("Reply options"));
  expect(screen.queryByRole("button", { name: "Ask agent" })).toBeNull();
  expect(ref.current?.id).toBe("managed-mail:demo:thread:1");
  expect(await ref.current?.run("accept")).toBe("unconfirmed");
});

it("shows the server's words when “Not this kind” is refused", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  h.updateManagedMailDecision.mockRejectedValueOnce(new Error("This sender is always asked."));
  mountMail();
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Configure left action"));
  fireEvent.click(screen.getAllByRole("button", { name: "Not this kind" }).at(-1) as HTMLElement);
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("This sender is always asked.", { id: "toast" }),
  );
  expect(screen.getByText(repairDecision.title)).toBeTruthy();
});

it("sends a reply once however often Send is pressed", async () => {
  h.listMailRules.mockResolvedValue([]);
  const ready = {
    ...repairDecision,
    candidates: [{ id: "yes", label: "Yes", segments: [{ kind: "text", value: "Yes, works." }] }],
  };
  mockDraftWrites(ready);
  let deliver: (value: unknown) => void = () => {};
  h.sendManagedMailDecision.mockReturnValueOnce(new Promise((done) => (deliver = done)));
  mountMail();
  await screen.findByText(repairDecision.title);
  fireEvent.click(btn("Save draft"));
  fireEvent.click(btn("Swipe right"));
  await screen.findByText("Review reply");
  expect(h.updateManagedMailDecision).toHaveBeenCalledTimes(1);
  fireEvent.click(btn("Send"));
  fireEvent.click(btn("Send"));
  await waitFor(() => expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1));
  await act(async () =>
    deliver({
      ...ready,
      state: "resolved",
      version: 3,
      candidates: h.updateManagedMailDecision.mock.calls[0]?.[1].candidates,
    }),
  );
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Reply sent", { id: "toast" }));
  expect(h.sendManagedMailDecision).toHaveBeenCalledTimes(1);
});

it("keeps a Mail rule a review link named in the deck after it was deferred", async () => {
  const rule = (id: string, name: string) => ({
    id,
    version: 1,
    enabled: false,
    name,
    sourceIds: [],
    condition: { field: "subject", operator: "contains", value: name },
    actions: [{ type: "archive" }],
  });
  h.getManagedMailState.mockResolvedValue({ decisions: [] });
  h.listMailRules.mockResolvedValue([rule("first", "Receipts"), rule("deferred", "Newsletters")]);
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-11-25",
    deferred: [{ workspace: "mail", id: "deferred", revision: "1" }],
  });
  h.previewSavedMailRule.mockResolvedValue(undefined);
  h.getMailSetupContext.mockResolvedValue({ accounts: [] });
  h.getAssistantSetupStatus.mockResolvedValue({ domains: [] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions workspace="mail" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Turn on Receipts?")).toBeVisible();
  expect(screen.queryByText("Turn on Newsletters?")).toBeNull();
  view.unmount();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions workspace="mail" requestedMailRule="deferred" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Turn on Newsletters?")).toBeVisible();
  expect(screen.queryByText("Turn on Receipts?")).toBeNull();
});

it.each([
  ["calendar", /^Move to today at \d+:\d\d [AP]M\?$/],
  ["tasks", /^Schedule for today at \d+:\d\d [AP]M\?$/],
] as const)("asks about a %s time in a sentence that reads naturally", async (workspace, title) => {
  const at = new Date().toISOString();
  h.listScheduleProposals.mockResolvedValue([
    { id: "one", title: "Draft talk", workspace, timezone: "UTC", scheduledAt: at, previousAt: at },
  ]);
  mountWorkspace(workspace);
  expect(await screen.findByText(title)).toBeVisible();
  expect(screen.getByText(/^Currently today at /)).toBeVisible();
});
