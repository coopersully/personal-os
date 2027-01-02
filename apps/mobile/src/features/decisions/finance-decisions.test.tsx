// @vitest-environment jsdom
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

vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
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
    View: ({
      children,
      onLayout,
      accessibilityLabel,
    }: PropsWithChildren<{
      onLayout?: (event: unknown) => void;
      accessibilityLabel?: string;
    }>) => (
      <div {...(accessibilityLabel && { role: "img", "aria-label": accessibilityLabel })}>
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
      ...native.Animated,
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
  updateMailRule: vi.fn(),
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
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/dashboard-ui", async (load) => ({
  ...(await load<typeof import("../../components/dashboard-ui")>()),
  Collapsible: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../auth/context", () => {
  const session = { epoch: () => h.epoch, api: () => h };
  return { useAuth: () => ({ session, state: { user: { id: "demo" } } }) };
});
vi.mock("../calendar/event-editor", () => ({ FoundEventSheet: () => null }));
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
  h.getFinanceCategories.mockResolvedValue([
    { id: proposal.categoryId, name: "GENERAL_MERCHANDISE" },
  ]); // A provider code reads as words.
  h.answerFinanceReview.mockRejectedValueOnce(Error("offline")).mockImplementation(async () => {
    resolved = true;
  });
  h.getFinanceReviewHistoryItem.mockImplementation(async () => ({
    status: resolved ? "resolved" : "open",
    revision: "1",
    resolution: resolved ? { ...proposal, answer: "Use Shopping" } : null,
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
  await waitFor(() => expect(screen.getAllByText("File this under Shopping?")).toHaveLength(3));
  const captured = ref.current;
  await act(async () => {
    expect(await answerFinanceDecisionReply("accept", captured, ref.current)).toBe("unconfirmed");
  });
  expect(screen.getAllByText("File this under Shopping?")).toHaveLength(3);
  expect(h.error).toHaveBeenCalled();
  await act(async () => {
    expect(await answerFinanceDecisionReply("yeah, use it", captured, ref.current)).toBe("applied");
  });
  await waitFor(() => expect(screen.queryByText("File this under Shopping?")).toBeNull());
  expect(ref.current).toBeNull();
  expect(h.answerFinanceReview.mock.calls[0]).toEqual(h.answerFinanceReview.mock.calls[1]);
  expect(screen.queryByText("Filed under Groceries")).toBeNull();
  expect(h.success).toHaveBeenCalledWith("Filed under Shopping", { id: "toast" });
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
    const input = () => screen.getByRole("textbox", { name: "Message nohmi" });
    const view = render(tree(true));
    // Beside a page the decision waits as one line until it is opened.
    fireEvent.click(await screen.findByRole("button", { name: "1 item needs your decision" }));
    await screen.findByText("File this under Groceries?");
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
      expect(h.success).toHaveBeenCalledWith("Filed under Groceries", { id: "toast" });
      expect(h.postManagerMessage).toHaveBeenCalledExactlyOnceWith({
        id: "request-id",
        text: "Decision: File this under Groceries? · Market [finances:pending:1]\n\nyes",
        recordOnly: true,
      });
      expect(input()).toHaveValue("");
      await waitFor(() => expect(screen.queryByText("File this under Groceries?")).toBeNull());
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
    await screen.findByText("File this under Groceries?");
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
      expect(await response).toBe(phase === "receipt" ? "unconfirmed" : "applied");
    });
    if (phase === "unchanged") {
      await waitFor(() => expect(ref.current).toBeNull());
      expect(h.success).toHaveBeenCalledWith("Filed under Groceries", { id: "toast" });
    } else {
      expect(await captured?.run("accept")).toBe("unconfirmed");
      if (phase === "receipt") {
        expect(h.dismiss).toHaveBeenCalledWith("toast");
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
  // The note and other categories open from the picture.
  await screen.findByText("File this under Groceries?");
  expect(screen.queryByText("Your note · Shared purchase")).toBeNull();
  fireEvent.click(btn(/Choose another category$/));
  expect(screen.getByText("Your note · Shared purchase")).toBeVisible();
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
  await screen.findByText(/Move “Draft talk” to/);
  expect(screen.getByLabelText(/^Currently /)).toBeVisible();
  fireEvent.click(btn("More decision actions"));
  fireEvent.click(btn("Next one"));
  expect(await screen.findByText(/Move “Talk through plan” to/)).toBeVisible();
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
  await waitFor(() => expect(screen.queryByText(/Move “Talk through plan” to/)).toBeNull());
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
  await screen.findByText(/Do “Plan weekend” on/);
  for (const measure of screen.getAllByRole("button", { name: "Measure card" }))
    fireEvent.click(measure);
  fireEvent.click(btn("Short swipe"));
  expect(h.answerScheduleProposal).not.toHaveBeenCalled();
  h.getScheduleProposal
    .mockResolvedValueOnce({ ...task, status: "pending" })
    .mockResolvedValueOnce({ ...task, status: "declined" });
  fireEvent.click(btn("Swipe right"));
  await waitFor(() =>
    expect(h.answerScheduleProposal).toHaveBeenCalledWith("tasks", "task", "accept", "1"),
  );
  await waitFor(() => expect(btn(/^(Keep its time|Don’t schedule): /)).toBeEnabled());
  fireEvent.click(btn("Swipe left"));
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Left as it was", { id: "toast" }));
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
  fireEvent.click(btn(/See the rule$/));
  expect(screen.getByText(/^Apply Receipts after 1 day/)).toHaveTextContent(/Archive after 2 days/);
  expect(btn(/^Turn on: /)).toBeDisabled();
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
  await waitFor(() => expect(btn(/^Turn on: /)).toBeEnabled());
  fireEvent.click(btn(/^Turn on: /));
  expect(await screen.findByText("No decisions waiting.")).toBeVisible();
  expect(h.activateMailRule).toHaveBeenCalledWith(
    "rule",
    expect.objectContaining({ expectedVersion: 3, expectedCandidateIds: ["t"] }),
  );
  // Nothing left on the page shows the rule, so the toast says it and can take it back.
  expect(h.success).toHaveBeenCalledWith("Rule turned on", {
    id: "toast",
    action: { label: "Undo", onClick: expect.any(Function) },
  });
  h.updateMailRule.mockImplementation(async () => {
    h.listMailRules.mockResolvedValue([{ ...rule, version: 5 }]);
  });
  const undo = h.success.mock.lastCall?.[1].action.onClick;
  await act(async () => {
    undo();
    undo();
  });
  expect(h.updateMailRule).toHaveBeenCalledExactlyOnceWith("rule", {
    enabled: false,
    expectedVersion: 4,
  });
  expect(await screen.findByRole("heading", { name: "Turn on “Receipts”?" })).toBeVisible();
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
      <FinanceDecisions workspace="mail" />
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Inbox review")).toBeTruthy();
  expect(h.error).not.toHaveBeenCalled();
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
  expect(await screen.findByText(/Move “Draft talk” to/)).toBeVisible();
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

const repairDecision = {
  threadId: "thread",
  sourceMessageId: "message",
  version: 1,
  state: "open",
  title: "Schedule the repair",
  summary: "The technician needs your availability.",
  sourceSender: "office@example.test",
  recipients: ["office@example.test"],
  candidates: [],
};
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
  expect(await screen.findByText(/Schedule the repair/)).toBeTruthy();
  expect(screen.queryByText("Couldn’t load Mail decisions.")).toBeNull();
});

it("re-reads decisions when another window says this person answered one, not someone else", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getManagedMailState.mockResolvedValue({ decisions: [repairDecision] });
  mountMail();
  await screen.findByText(/Schedule the repair/);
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
      <FinanceDecisions workspace="calendar" replyRef={ref} />
    </QueryClientProvider>,
  );
  await screen.findByText(/“Dentist”/);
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
      <FinanceDecisions workspace="calendar" replyRef={ref} />
    </QueryClientProvider>,
  );
  await screen.findByText(/“Dentist”/);
  expect(ref.current?.verb).toBe("move");
  await act(async () => {
    expect(await ref.current?.run("accept")).toBe("applied");
  });
  expect(h.success).toHaveBeenCalledWith(expect.stringMatching(/^(Moved to|Scheduled for) /), {
    id: "toast",
  });
  h.getScheduleProposal.mockResolvedValueOnce({ ...moveProposal, status: "accepted" });
  await act(async () => {
    expect(await ref.current?.run("decline")).toBe("stale");
  });
  const { toast } = await import("sonner-native");
  expect(toast.info).toHaveBeenCalledWith("The decision changed. Check the latest proposal.", {
    id: "toast",
  });
});

it("says what an answer did even when it lands after the queue closed", async () => {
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
  await screen.findByText(/“Dentist”/);
  expect(ref.current?.verb).toBe("schedule");
  const running = ref.current?.run("accept");
  view.unmount();
  await act(async () => {
    answer(undefined);
    expect(await running).toBe("applied");
  });
  expect(h.success).toHaveBeenCalledWith(expect.stringMatching(/^(Moved to|Scheduled for) /), {
    id: "toast",
  });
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
  expect(await screen.findByText("Turn on “Receipts”?")).toBeVisible();
  expect(screen.queryByText("Turn on “Newsletters”?")).toBeNull();
  view.unmount();
  render(
    <QueryClientProvider client={client}>
      <WorkspaceDecisions workspace="mail" requestedMailRule="deferred" />
    </QueryClientProvider>,
  );
  // The rule the link named is the one being asked; the other waits under it.
  expect(await screen.findByRole("heading", { name: "Turn on “Newsletters”?" })).toBeVisible();
  expect(screen.queryByRole("heading", { name: "Turn on “Receipts”?" })).toBeNull();
});

it.each([
  ["calendar", /^Move “Draft talk” to \d+:\d\d\?$/],
  ["tasks", /^Do “Draft talk” at \d+:\d\d\?$/],
] as const)("asks about a %s time in a sentence that reads naturally", async (workspace, title) => {
  const at = new Date().toISOString();
  h.listScheduleProposals.mockResolvedValue([
    { id: "one", title: "Draft talk", workspace, timezone: "UTC", scheduledAt: at, previousAt: at },
  ]);
  mountWorkspace(workspace);
  expect(await screen.findByRole("heading", { name: title })).toBeVisible();
  expect(screen.getByLabelText(/^Currently \d+:\d\d$/)).toBeVisible();
});
