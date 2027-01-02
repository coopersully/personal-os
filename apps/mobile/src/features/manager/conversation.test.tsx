// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceDecisionReply } from "@personal-os/api-client/decisions";
import {
  mailDecisionChatEvent,
  mailDecisionChatGlobal,
} from "@personal-os/client-features/navigation";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, RefObject } from "react";
import { Platform } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DecisionContext } from "../decisions/finance-decisions";
import { takeLink } from "../links/pending";
import { ManagerConversation } from "./conversation";
import { mailChatDraft, resetManagerDraft } from "./conversation-draft";
import { ManagerPaneVisibility } from "./pane-visibility";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner",
  epoch: 1,
  otherPost: vi.fn(),
  history: vi.fn(),
  post: vi.fn(),
  weekly: vi.fn(),
  accept: vi.fn(),
  run: vi.fn(),
  push: vi.fn(),
  pane: vi.fn(),
  loading: vi.fn(() => "progress"),
  success: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn(),
  info: vi.fn(),
  decision: null as DecisionContext | null,
  scrollToEnd: vi.fn(),
  activation: undefined as ((state: string) => void) | undefined,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => (
    <div data-testid="keyboard-avoiding">{children}</div>
  ),
}));
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ children }: PropsWithChildren) => children,
}));
vi.mock("./week-reply", () => ({
  useWeekPlan: () => undefined,
  weekReplyId: () => null,
  WeekReply: () => null,
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const { useImperativeHandle } = await import("react");
  function ScrollView({
    children,
    ref,
    onScroll,
    onContentSizeChange,
  }: PropsWithChildren<{
    ref?: RefObject<{ scrollToEnd: typeof h.scrollToEnd }>;
    onContentSizeChange?: () => void;
    onScroll?: (event: {
      nativeEvent: {
        contentSize: { height: number };
        layoutMeasurement: { height: number };
        contentOffset: { y: number };
      };
    }) => void;
  }>) {
    useImperativeHandle(ref, () => ({ scrollToEnd: h.scrollToEnd }), []);
    return (
      <div>
        {children}
        {onScroll && (
          <>
            {[0, 450].map((y) => (
              <button
                type="button"
                key={y}
                onClick={() =>
                  onScroll({
                    nativeEvent: {
                      contentSize: { height: 1000 },
                      layoutMeasurement: { height: 500 },
                      contentOffset: { y },
                    },
                  })
                }
              >
                Scroll to {y}
              </button>
            ))}
            <button type="button" onClick={onContentSizeChange}>
              Content resized
            </button>
          </>
        )}
      </div>
    );
  }
  return {
    ...native,
    ScrollView,
    Animated: { Value: class {}, View: native.View },
    AppState: {
      currentState: "active",
      addEventListener: (_: string, listener: (state: string) => void) => {
        h.activation = listener;
        return {
          remove: () => {
            h.activation = undefined;
          },
        };
      },
    },
  };
});
vi.mock("react-native-reanimated", () => ({ useReducedMotion: () => true }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "request-id" }));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push },
    useFocusEffect: (callback: () => () => void) => useEffect(callback, [callback]),
  };
});
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dashboard-ui", () => ({
  Collapsible: ({ expanded, children }: PropsWithChildren<{ expanded: boolean }>) => (
    <div hidden={!expanded}>{children}</div>
  ),
}));
vi.mock("../../components/chat/draft-input", async (loadOriginal) => {
  const native = await loadOriginal<typeof import("../../components/chat/draft-input")>();
  const web = await import("../../components/chat/draft-input.web");
  return {
    DraftInput: (props: import("../../components/chat/draft-input").DraftInputProps) =>
      Platform.OS === "web" ? <web.DraftInput {...props} /> : <native.DraftInput {...props} />,
  };
});
vi.mock("../auth/context", () => {
  const session = {
    epoch: () => h.epoch,
    api: () => ({
      getManagerConversation: h.history,
      postManagerMessage: h.owner === "owner" ? h.post : h.otherPost,
      getWeeklyReview: h.weekly,
      acceptWeeklyFollowUp: h.accept,
    }),
  };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      state: { user: { id: h.owner, planningTimezone: "America/New_York" } },
      session,
    }),
  };
});
vi.mock("../decisions/finance-decisions", async () => {
  const { useLayoutEffect } = await import("react");
  const { answerFinanceDecisionReply } = await import("@personal-os/api-client/decisions");
  return {
    answerFinanceDecisionReply,
    FinanceDecisions: ({
      onDecision,
      replyRef,
    }: {
      onDecision: (value: DecisionContext | null) => void;
      replyRef: RefObject<FinanceDecisionReply | null>;
    }) => {
      const decision = h.decision;
      useLayoutEffect(() => {
        onDecision(decision);
        replyRef.current = decision ? { id: decision.key, run: h.run, verb: "move" } : null;
      }, [decision, onDecision, replyRef]);
      return decision ? <span>{decision.label}</span> : null;
    },
  };
});
const page = { ready: true, messages: [], thinking: false, queued: false, before: null };
const proposal = { key: "calendar:event", label: "Move to 3:30?", color: "purple", count: 1 };
const week = { saved: true, periodStart: "2026-11-23", tasks: { due: 4, completedByEnd: 1 } };
const input = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message / });
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Send message" }));
function mount(embedded = true, workspace?: "mail") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const tree = (pane: boolean) => (
    <QueryClientProvider client={client}>
      <ManagerPaneVisibility.Provider value={{ open: pane, setOpen: h.pane }}>
        <ManagerConversation embedded={pane} {...(workspace ? { workspace } : {})} />
      </ManagerPaneVisibility.Provider>
    </QueryClientProvider>
  );
  const view = render(tree(embedded));
  return { client, show: (pane: boolean) => view.rerender(tree(pane)), unmount: view.unmount };
}
async function ready() {
  await waitFor(() => expect(input().disabled).toBe(false));
}
beforeEach(() => {
  vi.resetAllMocks();
  h.owner = "owner";
  h.epoch = 1;
  h.loading.mockReturnValue("progress");
  h.history.mockResolvedValue(page);
  h.weekly.mockResolvedValue(week);
  h.run.mockResolvedValue("applied");
  h.decision = null;
  resetManagerDraft();
});
afterEach(cleanup);

/** Beside a page the decision waits as one line until it is opened. */
async function openDecision(label: string) {
  const toggle = await screen.findByRole("button", { name: "1 item needs your decision" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  await screen.findAllByText(label);
}

it("shares a draft between the embedded pane and focused screen and sends with Enter", async () => {
  const view = mount();
  await ready();
  expect(h.pane).toHaveBeenCalledWith(true);
  expect(screen.getByText("Ask about your day")).toBeTruthy();
  type("Plan the week");
  view.show(false);
  await ready();
  expect(h.pane).toHaveBeenLastCalledWith(false);
  expect(input().value).toBe("Plan the week");
  for (const event of [
    { key: "Enter", shiftKey: true },
    { key: "Enter", isComposing: true },
  ])
    fireEvent.keyDown(input(), event);
  expect(h.post).not.toHaveBeenCalled();
  fireEvent.keyDown(input(), { key: "Enter" });
  await waitFor(() => expect(h.success).toHaveBeenCalledWith("Message sent", { id: "progress" }));
  expect(h.post).toHaveBeenCalledWith({ id: "request-id", text: "Plan the week" });
  expect(input().value).toBe("");
});

it("keeps a hidden pane's draft without polling, reporting failures or claiming the pane", async () => {
  h.history.mockRejectedValue(new Error("offline"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <ManagerPaneVisibility.Provider value={{ open: false, setOpen: h.pane }}>
        <ManagerConversation embedded hidden />
      </ManagerPaneVisibility.Provider>
    </QueryClientProvider>,
  );
  await act(async () => {});
  expect(h.history).not.toHaveBeenCalled();
  expect(h.pane).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
});

it("paginates older messages before newer ones, separates reply references and opens workspace links", async () => {
  h.history.mockImplementation(async (_tz, cursor) =>
    cursor
      ? {
          ...page,
          messages: [{ id: "first", direction: "outbound", text: "Earlier brief" }],
        }
      : {
          ...page,
          before: "older",
          messages: [
            { id: "reply", direction: "inbound", text: "Decision: Move it? [event]\n\nyes" },
            { id: "plan", direction: "outbound", text: "Your list\n[[workspace:tasks]]" },
          ],
        },
  );
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Earlier messages" }));
  const first = await screen.findByText("Earlier brief");
  const reference = screen.getByText("Move it?");
  expect(first.compareDocumentPosition(reference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(reference.parentElement?.contains(screen.getByText("yes"))).toBe(false);
  expect(h.history).toHaveBeenCalledWith("America/New_York", "older");
  fireEvent.click(screen.getByRole("link", { name: "Open Tasks" }));
  expect(h.push).toHaveBeenCalledWith("/tasks");
});

it("locks unconfigured conversations, disables sending on history errors and resumes after recovery", async () => {
  h.history.mockResolvedValueOnce({ ...page, ready: false });
  const { client } = mount();
  await screen.findByText("Connect your agent");
  expect(input().disabled).toBe(true);
  h.history.mockRejectedValueOnce(Error("offline"));
  await act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
  expect(input().disabled).toBe(true);
  await act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
  await ready();
  expect(screen.queryByText("Connect your agent")).toBeNull();
});

it("shows the scheduled check while queued and thinking once the agent starts", async () => {
  h.history.mockResolvedValueOnce({ ...page, queued: true, nextCheckAt: "2099-05-15T17:00:00Z" });
  const { client } = mount();
  await screen.findByText("Message saved");
  expect(screen.getByText(/Next check/)).toBeTruthy();
  h.history.mockResolvedValue({ ...page, thinking: true });
  await act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
  expect(await screen.findByText("Working on it…")).toBeTruthy();
  expect(screen.queryByText(/Next check/)).toBeNull();
});

it("lets the user unlink and relink a decision and retries a failed post without reapplying it", async () => {
  h.decision = proposal;
  const view = mount();
  const toggle = await screen.findByRole("button", { name: "1 item needs your decision" });
  type("General question");
  submit();
  await waitFor(() => expect(input().value).toBe(""));
  expect(h.post).toHaveBeenCalledWith({ id: "request-id", text: "General question" });
  expect(h.run).not.toHaveBeenCalled();
  fireEvent.click(toggle);
  type("Yeah, move it");
  h.post.mockRejectedValueOnce(Error("offline"));
  submit();
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t confirm your message. Try sending it again.", {
      id: "progress",
    }),
  );
  const payload = {
    id: "request-id",
    text: "Decision: Move to 3:30? [calendar:event]\n\nYeah, move it",
    recordOnly: true,
  };
  expect(h.post).toHaveBeenLastCalledWith(payload);
  expect(input().value).toBe("Yeah, move it");
  expect(screen.queryByText("Couldn’t confirm your message. Try sending it again.")).toBeNull();
  h.decision = null;
  view.show(true);
  submit();
  await waitFor(() => expect(input().value).toBe(""));
  expect(h.post).toHaveBeenLastCalledWith(payload);
  expect(h.run.mock.calls).toEqual([["accept"]]);
});

const financeProposal = {
  key: "finances:review@1",
  label: "Use Subscriptions?",
  color: "green",
  count: 1,
};
it.each(["switch", "reauthenticate", "unchanged"])(
  "binds the Finance reply to the original session through decision refresh (%s)",
  async (mode) => {
    h.decision = financeProposal;
    let finishRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    h.run.mockImplementationOnce(async () => {
      await refresh;
      return "applied";
    });
    const view = mount();
    await openDecision("Use Subscriptions?");
    type("yes");
    submit();
    expect(h.run).toHaveBeenCalledWith("accept");
    h.decision = null;
    if (mode !== "unchanged") {
      h.epoch++;
      h.owner = "other";
      if (mode === "reauthenticate") {
        h.epoch++;
        h.owner = "owner";
      }
    }
    if (mode !== "reauthenticate") view.show(true);
    await act(async () => {
      finishRefresh();
    });
    expect(h.otherPost).not.toHaveBeenCalled();
    if (mode === "unchanged") {
      expect(h.post.mock.calls).toEqual([
        [
          {
            id: "request-id",
            text: "Decision: Use Subscriptions? [finances:review@1]\n\nyes",
            recordOnly: true,
          },
        ],
      ]);
      expect(h.success).toHaveBeenCalledWith("Message sent", { id: "progress" });
    } else {
      expect(h.post).not.toHaveBeenCalled();
      expect(h.loading).not.toHaveBeenCalled();
      expect(h.success).not.toHaveBeenCalled();
      expect(h.error).not.toHaveBeenCalled();
    }
    await ready();
    expect(input().value).toBe("");
  },
);

it.each(["confirmed", "failed"])(
  "discards a late %s Finance message receipt after sign-in",
  async (outcome) => {
    h.decision = financeProposal;
    let complete!: () => void;
    h.post.mockImplementationOnce(
      () =>
        new Promise<void>((resolve, reject) => {
          complete = () => (outcome === "confirmed" ? resolve() : reject(Error("offline")));
        }),
    );
    const view = mount();
    await openDecision("Use Subscriptions?");
    type("yes");
    submit();
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1));
    h.epoch++;
    h.owner = "other";
    h.decision = null;
    view.show(true);
    await ready();
    expect(h.dismiss).toHaveBeenCalledWith("progress");
    type("New draft");
    const reads = h.history.mock.calls.length;
    await act(async () => {
      complete();
    });
    expect(input().value).toBe("New draft");
    expect(h.history).toHaveBeenCalledTimes(reads);
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    submit();
    await waitFor(() =>
      expect(h.otherPost.mock.calls).toEqual([[{ id: "request-id", text: "New draft" }]]),
    );
    expect(h.run).toHaveBeenCalledTimes(1);
  },
);
it("drops a saved Finance retry if the same owner signs in again", async () => {
  h.decision = financeProposal;
  h.post.mockRejectedValueOnce(Error("offline"));
  const view = mount();
  await openDecision("Use Subscriptions?");
  type("yes");
  submit();
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(1));
  expect(input().value).toBe("yes");
  h.epoch++;
  h.decision = null;
  view.show(true);
  await ready();
  expect(input().value).toBe("");
  type("New question");
  submit();
  await waitFor(() =>
    expect(h.post).toHaveBeenLastCalledWith({ id: "request-id", text: "New question" }),
  );
  expect(h.run).toHaveBeenCalledTimes(1);
});

it("guards a changed decision until the author explicitly unlinks the draft", async () => {
  h.decision = proposal;
  const view = mount();
  await openDecision("Move to 3:30?");
  type("yes");
  h.decision = { ...proposal, key: "different", label: "Different item", count: 2 };
  view.show(true);
  await screen.findByText("2 items need your decision");
  submit();
  expect(h.post).not.toHaveBeenCalled();
  expect(h.info).toHaveBeenCalledWith(expect.stringContaining("decision changed"));
  h.decision = null;
  view.show(true);
  fireEvent.click(await screen.findByRole("button", { name: "Clear previous decision" }));
  submit();
  await waitFor(() => expect(h.post).toHaveBeenCalledWith({ id: "request-id", text: "yes" }));
});

it("checks saved Sunday proposals again before creating a follow-up and recording its reply", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Sunday follow-ups" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reply “Carry forward tasks”" }));
  expect(input().value).toBe("Carry forward tasks");
  submit();
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Follow-up task ready", { id: "progress" }),
  );
  expect(h.accept).toHaveBeenCalledWith("2026-11-23", "tasks");
  expect(h.post).toHaveBeenCalledWith({
    id: "request-id",
    text: "Carry forward tasks",
    recordOnly: true,
  });
});

it("pauses background queries and fetches again after activation", async () => {
  const { client } = mount();
  await ready();
  act(() => h.activation?.("background"));
  await act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
  expect(h.history).toHaveBeenCalledTimes(1);
  act(() => h.activation?.("active"));
  await waitFor(() => expect(h.history).toHaveBeenCalledTimes(2));
});

it("keeps a denied decision reply private and editable instead of forwarding it to chat", async () => {
  h.decision = proposal;
  mount();
  await openDecision("Move to 3:30?");
  h.run.mockResolvedValueOnce("denied");
  type("yes");
  submit();
  await waitFor(() => expect(h.run).toHaveBeenCalledWith("accept"));
  await waitFor(() => expect(input().disabled).toBe(false));
  expect(h.post).not.toHaveBeenCalled();
  expect(input().value).toBe("yes");
});

it("keeps a reply editable if the decision could not be applied or its reference exceeds the SMS limit", async () => {
  h.decision = proposal;
  mount();
  await openDecision("Move to 3:30?");
  type("a".repeat(1600));
  submit();
  expect(h.info).toHaveBeenCalledWith("Shorten your reply or unlink the decision.");
  expect(h.run).not.toHaveBeenCalled();
  h.run.mockResolvedValueOnce("unconfirmed");
  type("no");
  submit();
  await waitFor(() => expect(input().disabled).toBe(false));
  expect(h.run).toHaveBeenCalledWith("decline");
  expect(h.post).not.toHaveBeenCalled();
  expect(input().value).toBe("no");
});

it("uses the saved week on send and refuses an ambiguous or obsolete follow-up", async () => {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Sunday follow-ups" }));
  await screen.findByText(/3 unfinished tasks/);
  type("yes");
  submit();
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Choose tasks or reminders in Sunday follow-ups."),
  );
  type("Carry forward reminders");
  submit();
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith("Clear your reply and choose a current Sunday follow-up."),
  );
  type("Carry forward tasks");
  h.weekly.mockResolvedValue({ ...week, saved: false });
  submit();
  await waitFor(() =>
    expect(h.info).toHaveBeenCalledWith(
      "The check-in changed. Clear your reply and choose again.",
      { id: "progress" },
    ),
  );
  await screen.findByText("No unfinished commitments in a saved check-in.");
  expect(h.accept).not.toHaveBeenCalled();
  expect(h.post).not.toHaveBeenCalled();
});

it("follows live replies near the bottom and preserves position when reading earlier messages", async () => {
  mount();
  await ready();
  const resize = () => fireEvent.click(screen.getByRole("button", { name: "Content resized" }));
  resize();
  expect(h.scrollToEnd).toHaveBeenCalledWith({ animated: false });
  fireEvent.click(screen.getByRole("button", { name: "Scroll to 0" }));
  resize();
  expect(h.scrollToEnd).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Scroll to 450" }));
  resize();
  expect(h.scrollToEnd).toHaveBeenCalledTimes(2);
});

it("keeps the native iOS composer above the keyboard and unlocks it after setup", async () => {
  const platform = Platform.OS;
  Platform.OS = "ios";
  try {
    h.history.mockResolvedValueOnce({ ...page, ready: false });
    const { client } = mount(false);
    await screen.findByText("Connect your agent");
    expect(screen.getByTestId("keyboard-avoiding").contains(input())).toBe(true);
    expect(input().disabled).toBe(true);
    await act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
    await ready();
    type("Check my calendar");
    submit();
    await waitFor(() =>
      expect(h.post).toHaveBeenCalledWith({ id: "request-id", text: "Check my calendar" }),
    );
  } finally {
    Platform.OS = platform;
  }
});

it("recovers from initial loading failures through a retry and one Sonner feedback lifecycle", async () => {
  h.history.mockRejectedValueOnce(Error("offline")).mockRejectedValueOnce(Error("offline"));
  mount();
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(input().disabled).toBe(true);
  expect(h.error).toHaveBeenCalledWith("Couldn’t load the conversation.", {
    id: "manager-history-owner",
  });
  fireEvent.click(retry);
  await waitFor(() => expect(h.error).toHaveBeenCalledTimes(2));
  expect(h.loading).toHaveBeenLastCalledWith("Loading conversation…", {
    id: "manager-history-owner",
  });
  fireEvent.click(retry);
  await ready();
  expect(h.success).toHaveBeenCalledWith("Conversation refreshed", { id: "manager-history-owner" });
  expect(screen.queryByText("Couldn’t load the conversation.")).toBeNull();
  expect(screen.queryByText("Conversation refreshed")).toBeNull();
});

it("keeps cached messages through an outage, then forgets them after authority is revoked", async () => {
  h.history.mockResolvedValueOnce({
    ...page,
    messages: [{ id: "old", text: "Private history", direction: "outbound" }],
  });
  const { client } = mount();
  await screen.findByText("Private history");
  h.history.mockRejectedValue(Error("offline"));
  const refresh = () => act(() => client.invalidateQueries({ queryKey: ["manager-conversation"] }));
  await refresh();
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.getByText("Private history")).toBeTruthy();
  expect(input().disabled).toBe(true);
  h.history.mockRejectedValueOnce(
    new ApiClientError({ status: 403, code: "forbidden", message: "revoked" }),
  );
  await refresh();
  await waitFor(() => expect(screen.queryByText("Private history")).toBeNull());
  expect(input().disabled).toBe(true);
  await refresh();
  expect(screen.queryByText("Private history")).toBeNull();
  h.history.mockResolvedValue(page);
  await refresh();
  await ready();
  expect(screen.queryByText("Private history")).toBeNull();
});

it("retries the failed history page without discarding the latest messages", async () => {
  h.history
    .mockResolvedValueOnce({
      ...page,
      before: "older",
      messages: [{ id: "recent", text: "Latest brief", direction: "outbound" }],
    })
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({
      ...page,
      messages: [{ id: "old", text: "Older brief", direction: "outbound" }],
    });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Earlier messages" }));
  const retry = await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByText("Latest brief")).toBeTruthy();
  fireEvent.click(retry);
  await screen.findByText("Older brief");
  expect(h.history).toHaveBeenLastCalledWith("America/New_York", "older");
});

it("hides the entire transcript if an older page discovers the account is disconnected", async () => {
  h.history
    .mockResolvedValueOnce({
      ...page,
      before: "older",
      messages: [{ id: "recent", text: "Sensitive brief", direction: "outbound" }],
    })
    .mockResolvedValueOnce({ ...page, ready: false });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Earlier messages" }));
  await screen.findByText("Connect your agent");
  expect(screen.queryByText("Sensitive brief")).toBeNull();
  expect(input().disabled).toBe(true);
});

it("opens the Mail transcript and sends with Mail context independently of Today follow-ups", async () => {
  mount(true, "mail");
  await ready();
  expect(h.history).toHaveBeenCalledWith("America/New_York", undefined, "mail");
  expect(screen.queryByText("Sunday follow-ups")).toBeNull();
  type("Which messages need my reply?");
  submit();
  await waitFor(() =>
    expect(h.post).toHaveBeenCalledWith(
      expect.objectContaining({ workspace: "mail", text: "Which messages need my reply?" }),
    ),
  );
});

it.each(["", "What should I do?"])(
  "sends an attached conversation with optional note %s",
  async (note) => {
    const id = "10000000-0000-4000-8000-000000000001";
    mailChatDraft.forOwner("owner").attach({ id, subject: "Friday board packet" });
    mount(true, "mail");
    await ready();
    expect(screen.getByRole("button", { name: "Remove attached conversation" })).toBeEnabled();
    type("temporary");
    type(note);
    submit();
    await waitFor(() =>
      expect(h.post).toHaveBeenCalledWith({
        id: "request-id",
        workspace: "mail",
        text: `Mail conversation: Friday board packet [mail-thread:${id}]${note ? "\n\n" + note : ""}`,
      }),
    );
    expect(h.run).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Remove attached conversation" })).toBeNull(),
    );
  },
);

it("keeps a decision selected in Mail until its own chat consumes it", async () => {
  const host = window as Window & {
    [mailDecisionChatGlobal]?: { threadId: string; version: number; title: string };
  };
  const tag = { threadId: "thread", version: 2, title: "Review meeting time" };
  const today = mount();
  await ready();
  host[mailDecisionChatGlobal] = tag;
  try {
    fireEvent(window, new Event(mailDecisionChatEvent));
    expect(host[mailDecisionChatGlobal]).toEqual(tag);
    today.unmount();
    mount(true, "mail");
    await ready();
    expect(host[mailDecisionChatGlobal]).toBeUndefined();
    expect(mailChatDraft.forOwner("owner").read().decision).toMatchObject({
      key: "mail-decision:thread@2",
      label: tag.title,
    });
  } finally {
    delete host[mailDecisionChatGlobal];
    mailChatDraft.forOwner("owner").link(null);
  }
});

it.each([true, false])(
  "explains queued Mail delivery with upkeep connected %s",
  async (upkeepConnected) => {
    h.history.mockResolvedValue({ ...page, queued: true, upkeepConnected });
    mount(true, "mail");
    await ready();
    if (upkeepConnected) {
      expect(
        screen.getByText("Your agent answers at its next check, or sooner if it’s available."),
      ).toBeTruthy();
    } else {
      expect(screen.getByRole("button", { name: "Connect your agent" })).toBeTruthy();
      expect(screen.queryByText(/upkeep/i)).toBeNull();
    }
  },
);

it("renders a sent conversation attachment as a link and preserves the optional note", async () => {
  const id = "10000000-0000-4000-8000-000000000001";
  h.history.mockResolvedValue({
    ...page,
    messages: [
      {
        id: "sent",
        direction: "inbound",
        text: `Mail conversation: Board packet [mail-thread:${id}]\n\nPlease review.`,
      },
    ],
  });
  mount(true, "mail");
  const link = await screen.findByRole("link", { name: "Open Board packet" });
  expect(screen.getByText("Please review.")).toBeTruthy();
  fireEvent.click(link);
  expect(takeLink()).toEqual({ kind: "conversation", id });
});

it("names the Mail agent and the run that answered, leaving the person's messages plain", async () => {
  h.history.mockResolvedValue({
    ...page,
    messages: [
      { id: "ask", direction: "inbound", authorKind: "person", text: "Anything urgent?" },
      {
        id: "answer",
        direction: "outbound",
        authorKind: "agent",
        author: "mail",
        answeredBy: "Mail agent on Codex",
        text: "Two replies are due today.",
      },
      {
        id: "post",
        direction: "outbound",
        authorKind: "agent",
        author: "mail",
        answeredBy: null,
        text: "Inbox sorted.",
      },
    ],
  });
  mount(true, "mail");
  await screen.findByText("Two replies are due today.");
  const answered = screen.getByRole("group", { name: "Mail, answered by Mail agent on Codex" });
  expect(answered.textContent).toBe("Mail");
  expect(screen.getAllByText("Answered by Mail agent on Codex")).toHaveLength(1);
  const posted = screen.getByRole("group", { name: "Mail" });
  expect(posted.textContent).toBe("Mail");
  expect(screen.getAllByText("Mail")).toHaveLength(2);
  expect(screen.queryByText(/Answered by\s*$/)).toBeNull();
  // The byline precedes its reply and the run label follows it.
  const reply = screen.getByText("Two replies are due today.");
  expect(answered.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(
    reply.compareDocumentPosition(screen.getByText("Answered by Mail agent on Codex")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // The person's message carries no attribution.
  const ask = screen.getByText("Anything urgent?");
  expect(ask.closest("[role='group']")).toBeNull();
});

it("speaks as nohmi in the main chat, without naming a run", async () => {
  h.history.mockResolvedValue({
    ...page,
    messages: [{ id: "brief", direction: "outbound", text: "Morning brief" }],
  });
  mount();
  await screen.findByText("Morning brief");
  expect(screen.queryByText(/Answered by/)).toBeNull();
  expect(screen.getByRole("group", { name: "nohmi" })).toBeTruthy();
});

it("offers questions to start with only when an agent can answer, and a tap never sends one", async () => {
  mount(true, "mail");
  fireEvent.click(await screen.findByRole("button", { name: "What needs a reply?" }));
  expect(input().value).toBe("What needs a reply?");
  expect(h.post).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "What came in today?" })).toBeNull();
  cleanup();
  resetManagerDraft();
  h.history.mockResolvedValue({ ...page, upkeepConnected: false });
  mount(true, "mail");
  await screen.findByRole("button", { name: "Connect your agent" });
  expect(screen.queryByRole("button", { name: "What needs a reply?" })).toBeNull();
});
