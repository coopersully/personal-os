// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { composeWorkspaceDecisions } from "@personal-os/api-client/decisions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { DemoChatReviews, DemoConversation } from "../texting/demo-conversation";
import { decisionMutationKey } from "./decision-mutation";
import { DemoDecisions } from "./demo-decisions";

// The same four decisions the demo-full fixture gives the Expo and iPhone queue.
const finance = {
  id: "review-figma",
  status: "open",
  revision: "1",
  proposedResolution: {
    type: "confirm_classification",
    categoryId: "f1000000-0000-4000-8000-0000000001a8",
  },
  resolution: null,
  context: {
    revision: "1",
    accountName: "Travel card",
    merchant: "FIGMA",
    date: "2026-12-02",
    amount: 19.99,
    currencyCode: null,
  },
};
const rule = {
  id: "rule-news",
  name: "Fixture newsletters",
  description: "Sort newsletters",
  enabled: false,
  declinedVersion: null,
  version: 1,
  sourceIds: ["inbox"],
  condition: { field: "sender", operator: "contains", value: "weekly" },
  actions: [{ type: "add_label", mailboxId: "news" }],
};
const schedule = (workspace: "calendar" | "tasks", id: string, title: string) => ({
  id,
  workspace,
  title,
  reason: "Keeps the afternoon clear.",
  status: "pending",
  sourceId: "source",
  timezone: "UTC",
  previousAt: null,
  endsAt: null,
  scheduledAt: "2026-12-06T20:30:00.000Z",
  expectedSourceRevision: "1",
});
const calendar = schedule("calendar", "move-roadmap", "Roadmap check-in");
const task = schedule("tasks", "plan-update", "Draft weekly product update");

const h = vi.hoisted(() => ({
  postManagerMessage: vi.fn(),
  getManagerConversation: vi.fn(),
  listDecisionDeferrals: vi.fn(),
  deferWorkspaceDecision: vi.fn(),
  getManagedMailState: vi.fn(),
  getFinanceInbox: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceCategories: vi.fn(),
  listMailRules: vi.fn(),
  declineMailRule: vi.fn(),
  activateMailRule: vi.fn(),
  previewSavedMailRule: vi.fn(),
  getAssistantSetupStatus: vi.fn(),
  getMailSetupContext: vi.fn(),
  listScheduleProposals: vi.fn(),
  answerScheduleProposal: vi.fn(),
  getScheduleProposal: vi.fn(),
}));
vi.mock("@/api", () => ({ api: h }));

const user = "decision-user";
beforeEach(() => {
  for (const mock of Object.values(h)) mock.mockReset();
  h.postManagerMessage.mockResolvedValue({});
  h.getManagerConversation.mockResolvedValue({
    ready: true,
    messages: [],
    thinking: false,
    queued: 0,
  });
  h.listDecisionDeferrals.mockResolvedValue({ date: "2026-12-06", deferred: [] });
  h.deferWorkspaceDecision.mockResolvedValue({ date: "2026-12-06" });
  h.getManagedMailState.mockResolvedValue({ decisions: [] });
  h.getFinanceInbox.mockResolvedValue({ outcome: "user_input_required", data: [finance] });
  h.getFinanceCategories.mockResolvedValue([
    { id: "f1000000-0000-4000-8000-0000000001a8", name: "Subscriptions" },
  ]);
  h.listMailRules.mockResolvedValue([rule]);
  h.previewSavedMailRule.mockResolvedValue({
    ruleId: rule.id,
    ruleVersion: 1,
    matchedCount: 0,
    scannedCount: 0,
    window: { limit: 4, truncated: false },
    candidates: [],
    previewedAt: "2026-12-06T12:00:00Z",
    fingerprint: "checked",
  });
  h.getAssistantSetupStatus.mockResolvedValue({
    domains: [{ domain: "mail", profileStatus: "active" }],
  });
  h.getMailSetupContext.mockResolvedValue({ accounts: [] });
  h.listScheduleProposals.mockImplementation(async (workspace: string) =>
    workspace === "calendar" ? [calendar] : [task],
  );
});

function mount(
  ui: ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

it("composes the shared queue: Mail replies, Finance, Mail rules, Calendar, Tasks, minus deferrals", () => {
  const rows = composeWorkspaceDecisions({
    finance: [{ id: "f", revision: "2" } as never],
    rules: [{ id: "r", version: 3 } as never],
    calendar: [calendar as never],
    tasks: [task as never],
    managed: [
      { threadId: "open", version: 1, state: "open" } as never,
      { threadId: "done", version: 1, state: "resolved" } as never,
    ],
    deferred: [{ workspace: "mail", id: "r", revision: "3" }],
  });
  expect(rows.map((row) => `${row.workspace}:${row.id}`)).toEqual([
    "mail:open",
    "finances:f",
    "calendar:move-roadmap",
    "tasks:plan-update",
  ]);
});

it("shows the same decisions and count as the Expo queue, without sample cards", async () => {
  mount(
    <>
      <DemoConversation userId={user} timeZone="UTC" />
      <DemoDecisions userId={user} timeZone="UTC" stack />
    </>,
  );
  expect(await screen.findByRole("button", { name: "4 items need your decision" })).toBeVisible();
  const stack = within(screen.getByRole("region", { name: "Decision stack" }));
  expect(stack.getByText("1 of 4")).toBeVisible();
  expect(stack.getByRole("heading", { name: "Use Subscriptions?" })).toBeVisible();
  expect(stack.getByText("FIGMA · $19.99")).toBeVisible();
  expect(screen.queryByText("Demo example")).toBeNull();
  expect(screen.queryByText(/Move your focus block/)).toBeNull();
  fireEvent.click(stack.getByRole("button", { name: "Next" }));
  expect(await stack.findByRole("heading", { name: "Turn on Fixture newsletters?" })).toBeVisible();
});

it("hides server-deferred decisions and defers through the shared server endpoint", async () => {
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-12-06",
    deferred: [{ workspace: "tasks", id: task.id, revision: "1" }],
  });
  const success = vi.spyOn(toast, "success");
  try {
    mount(<DemoDecisions userId={user} timeZone="UTC" stack />);
    expect(await screen.findByText("1 of 3")).toBeVisible();
    mount(<DemoDecisions userId={user} timeZone="UTC" workspace="calendar" stack />);
    const calendarStack = within(screen.getAllByRole("region", { name: "Decision stack" })[1]!);
    await calendarStack.findByText("1 of 1");
    h.listDecisionDeferrals.mockResolvedValue({
      date: "2026-12-06",
      deferred: [
        { workspace: "tasks", id: task.id, revision: "1" },
        { workspace: "calendar", id: calendar.id, revision: "1" },
      ],
    });
    fireEvent.click(calendarStack.getByRole("button", { name: "Remind me tomorrow" }));
    await calendarStack.findByText("0 pending");
    expect(h.deferWorkspaceDecision).toHaveBeenCalledWith({
      workspace: "calendar",
      id: calendar.id,
      revision: "1",
      date: "2026-12-06",
    });
    expect(success).toHaveBeenCalledWith("Hidden until tomorrow", expect.anything());
  } finally {
    success.mockRestore();
  }
});

it.each(["Accept", "Decline"] as const)(
  "applies %s to a schedule proposal and confirms the durable outcome",
  async (choice) => {
    const side = choice === "Accept" ? "accept" : "decline";
    h.answerScheduleProposal.mockResolvedValue({});
    h.getScheduleProposal.mockResolvedValue({
      ...calendar,
      status: side === "accept" ? "accepted" : "declined",
    });
    const success = vi.spyOn(toast, "success");
    try {
      mount(<DemoDecisions userId={user} timeZone="UTC" workspace="calendar" stack />);
      await screen.findByText("Roadmap check-in · Keeps the afternoon clear.");
      h.listScheduleProposals.mockResolvedValue([]);
      fireEvent.click(screen.getByRole("button", { name: choice }));
      await screen.findByText("0 pending");
      expect(h.answerScheduleProposal).toHaveBeenCalledWith("calendar", calendar.id, side, "1");
      expect(success).toHaveBeenCalledWith(
        side === "accept" ? "Schedule updated" : "Proposal declined",
        expect.anything(),
      );
    } finally {
      success.mockRestore();
    }
  },
);

it("declines a mail rule on the server rather than hiding it locally", async () => {
  h.declineMailRule.mockResolvedValue({});
  mount(<DemoDecisions userId={user} timeZone="UTC" workspace="mail" stack />);
  const decline = await screen.findByRole("button", { name: "Decline" });
  await waitFor(() => expect(decline).toBeEnabled());
  h.listMailRules.mockResolvedValue([{ ...rule, version: 2, declinedVersion: 2 }]);
  fireEvent.click(decline);
  await screen.findByText("0 pending");
  expect(h.declineMailRule).toHaveBeenCalledWith(rule.id, rule.version);
});

it("qualifies an unavailable source and keeps healthy sources visible", async () => {
  h.listScheduleProposals.mockImplementation(async (workspace: string) => {
    if (workspace === "calendar") throw Error("down");
    return [task];
  });
  mount(<DemoDecisions userId={user} timeZone="UTC" />);
  expect(await screen.findByText("Some workspace decisions are unavailable.")).toBeVisible();
  expect(screen.getByRole("heading", { name: "Use Subscriptions?" })).toBeVisible();
  expect(screen.queryByText(/Roadmap check-in/)).toBeNull();
  expect(screen.getByText(/Draft weekly product update/)).toBeVisible();
});

const draftInput = () => screen.getByRole("textbox", { name: "Reply to your agent" });
const typeReply = (value: string) => fireEvent.change(draftInput(), { target: { value } });
const pressEnter = () => fireEvent.keyDown(draftInput(), { key: "Enter" });

it("links a chat reply to the visible real decision and can unlink it", async () => {
  mount(<DemoConversation userId={user} timeZone="UTC" />);
  await screen.findByText("Local demo · Claude");
  await screen.findByRole("button", { name: "4 items need your decision" });
  typeReply("Which category did last month use?");
  pressEnter();
  await waitFor(() => expect(draftInput()).toHaveValue(""));
  expect(h.postManagerMessage).toHaveBeenLastCalledWith({
    id: expect.any(String),
    text: expect.stringMatching(/^Decision: Use Subscriptions\? \[finances:review-figma:1\]\n\n/),
  });
  fireEvent.click(screen.getByRole("button", { name: /items need your decision/, expanded: true }));
  typeReply("Thanks");
  pressEnter();
  await waitFor(() => expect(draftInput()).toHaveValue(""));
  expect(h.postManagerMessage).toHaveBeenLastCalledWith({
    id: expect.any(String),
    text: "Thanks",
  });
});

it("keeps an oversized decision reference editable, allows unlinking it and ignores IME submission", async () => {
  const info = vi.spyOn(toast, "info");
  try {
    mount(<DemoConversation userId={user} timeZone="UTC" />);
    await screen.findByRole("button", { name: "4 items need your decision" });
    typeReply("a".repeat(1600));
    pressEnter();
    expect(info).toHaveBeenCalledWith("Shorten your reply or unlink the decision.");
    expect(h.postManagerMessage).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: /items need your decision/, expanded: true }),
    );
    fireEvent.keyDown(draftInput(), { key: "Enter", isComposing: true });
    expect(h.postManagerMessage).not.toHaveBeenCalled();
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(h.postManagerMessage).toHaveBeenCalledWith({
      id: expect.any(String),
      text: "a".repeat(1600),
    });
  } finally {
    info.mockRestore();
  }
});

it("gates offline sends and shows the scheduled check and a later thinking update while polling", async () => {
  const message = {
    id: "reply",
    text: "Here is the plan",
    senderKind: "agent",
    direction: "outbound",
    occurredAt: "2026-11-30T10:30:00Z",
  };
  h.getManagerConversation
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce({
      ready: true,
      messages: [message],
      queued: 1,
      thinking: false,
      nextCheckAt: "2099-11-30T10:30:00Z",
    })
    .mockResolvedValueOnce({ ready: true, messages: [message], queued: 0, thinking: true });
  vi.useFakeTimers();
  try {
    const mounted = mount(<DemoConversation userId={user} timeZone="UTC" />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Local demo · Claude disconnected")).toBeVisible();
    typeReply("Is my week on track?");
    pressEnter();
    expect(h.postManagerMessage).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByText("Here is the plan")).toBeVisible();
    expect(screen.getByText("Waiting for your agent…")).toBeVisible();
    expect(screen.getByText(/Next check/)).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(1500));
    expect(screen.getByText("Agent is thinking…")).toBeVisible();
    expect(screen.queryByText(/Next check/)).toBeNull();
    mounted.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("locks the matching card across views while its write is pending", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const release = Promise.withResolvers<void>();
  const write = client.getMutationCache().build(client, {
    mutationKey: decisionMutationKey(user, "calendar", calendar.id),
    mutationFn: () => release.promise,
  });
  mount(
    <>
      <DemoDecisions userId={user} timeZone="UTC" workspace="calendar" />
      <DemoDecisions userId={user} timeZone="UTC" workspace="tasks" />
    </>,
    client,
  );
  const [calendarList, taskList] = screen
    .getAllByRole("region", { name: "Decision list" })
    .map((region) => within(region));
  const accept = await calendarList!.findByRole("button", { name: "Accept" });
  let pending: Promise<unknown> | undefined;
  act(() => {
    pending = write.execute(undefined);
  });
  await waitFor(() => expect(accept).toBeDisabled());
  expect(await taskList!.findByRole("button", { name: "Accept" })).toBeEnabled();
  await act(async () => {
    release.resolve();
    await pending;
  });
  await waitFor(() => expect(accept).toBeEnabled());
});

it("reveals the single pending proposal on demand and verifies its answer against the schedule", async () => {
  h.listMailRules.mockResolvedValue([]);
  h.getFinanceInbox.mockResolvedValue({ outcome: "completed", data: [] });
  h.listScheduleProposals.mockImplementation(async (workspace: string) =>
    workspace === "calendar" ? [calendar] : [],
  );
  h.getScheduleProposal.mockResolvedValue({ ...calendar, status: "accepted" });
  mount(<DemoChatReviews userId={user} timeZone="UTC" />);
  const tab = await screen.findByRole("button", {
    name: "1 item needs your decision",
    expanded: false,
  });
  expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  fireEvent.click(tab);
  expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
  h.listScheduleProposals.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  await waitFor(() =>
    expect(h.answerScheduleProposal).toHaveBeenCalledExactlyOnceWith(
      "calendar",
      calendar.id,
      "accept",
      "1",
    ),
  );
  await waitFor(() => expect(tab).not.toBeInTheDocument());
  expect(h.getScheduleProposal).toHaveBeenCalledWith("calendar", calendar.id);
  expect(screen.queryByRole("region", { name: "Manager decision request" })).toBeNull();
});
it("retries only chat history after a confirmed decision and failed history write", async () => {
  h.postManagerMessage.mockRejectedValueOnce(Error("offline"));
  h.getFinanceReviewHistoryItem.mockResolvedValue({
    ...finance,
    status: "resolved",
    resolution: { ...finance.proposedResolution, answer: "Use Subscriptions" },
  });
  const error = vi.spyOn(toast, "error");
  try {
    mount(<DemoConversation userId={user} timeZone="UTC" />);
    await screen.findByRole("button", { name: "4 items need your decision" });
    await screen.findByText("Local demo · Claude");
    typeReply("yes");
    pressEnter();
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith("Couldn’t add your choice to the chat history."),
    );
    expect(h.postManagerMessage).toHaveBeenCalledWith(
      expect.objectContaining({ recordOnly: true }),
    );
    await waitFor(() => expect(h.answerFinanceReview).toHaveBeenCalledOnce());
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(h.postManagerMessage.mock.calls[1]).toEqual(h.postManagerMessage.mock.calls[0]);
    expect(h.answerFinanceReview).toHaveBeenCalledOnce();
  } finally {
    error.mockRestore();
  }
});
it("keeps an unconfirmed reminder in the decision list and reports one error", async () => {
  h.deferWorkspaceDecision.mockRejectedValueOnce(Error("offline"));
  const error = vi.spyOn(toast, "error");
  try {
    mount(<DemoDecisions userId={user} timeZone="UTC" workspace="tasks" />);
    fireEvent.click(await screen.findByRole("button", { name: "Remind me tomorrow" }));
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining("confirm the reminder"),
        expect.anything(),
      ),
    );
    expect(h.deferWorkspaceDecision).toHaveBeenCalledOnce();
    expect(screen.getByText(/Draft weekly product update/)).toBeVisible();
    expect(screen.queryByText(/confirm the reminder/)).toBeNull();
  } finally {
    error.mockRestore();
  }
});
it.each(["roadmap", "unknown"])("filters the decision list by %s", async (term) => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/decisions?q=" + term]}>
        <DemoDecisions userId={user} timeZone="UTC" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(
    await screen.findByText(term === "roadmap" ? /Roadmap check-in/ : "No matching decisions."),
  ).toBeVisible();
  expect(screen.queryByText(/Draft weekly product update/)).toBeNull();
});
it("drops blank managed replies from chat, preserving the meaningful one", async () => {
  h.getManagedMailState.mockResolvedValue({
    decisions: [
      { state: "open", threadId: "one", version: 1, title: "  ", sourceSender: " " },
      { state: "open", threadId: "two", version: 2, title: "", sourceSender: "Newsletter" },
      { state: "closed", threadId: "old", version: 2, title: "Old", sourceSender: "Old" },
    ],
  });
  const updated = vi.fn();
  mount(
    <DemoDecisions userId={user} workspace="mail" chat stack timeZone="UTC" onDecision={updated} />,
  );
  expect(await screen.findByRole("button", { name: "Reply in Mail" })).toBeVisible();
  expect(updated).toHaveBeenLastCalledWith("mail", 2);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(
    await screen.findByRole("heading", { name: "Turn on Fixture newsletters?" }),
  ).toBeVisible();
});

it.each([
  ["applied", "success"],
  ["stale", "info"],
  ["unconfirmed", "error"],
] as const)("reports a %s finance decision through one Sonner toast", async (outcome, tone) => {
  h.answerFinanceReview.mockResolvedValue({});
  if (outcome === "applied")
    h.getFinanceReviewHistoryItem.mockResolvedValue({
      ...finance,
      status: "resolved",
      resolution: { ...finance.proposedResolution, answer: "Use Subscriptions" },
    });
  else if (outcome === "stale")
    h.getFinanceReviewHistoryItem.mockResolvedValue({ ...finance, revision: "2" });
  else h.getFinanceReviewHistoryItem.mockRejectedValue(Error("offline"));
  const spy = vi.spyOn(toast, tone);
  try {
    mount(<DemoDecisions userId={user} timeZone="UTC" workspace="finances" stack />);
    const accept = await screen.findByRole("button", { name: "Accept" });
    await waitFor(() => expect(accept).toBeEnabled());
    fireEvent.click(accept);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const [message] = spy.mock.calls.at(-1) ?? [];
    if (outcome === "stale")
      expect(message).toBe("The decision changed. Check the latest proposal.");
    else if (outcome === "unconfirmed")
      expect(message).toBe("Couldn’t confirm this decision. You can retry.");
    else expect(typeof message).toBe("string");
    expect(screen.queryByText(String(message))).toBeNull();
  } finally {
    spy.mockRestore();
  }
});

it("treats a missing managed Mail route as no replies but reports other Mail failures", async () => {
  h.getManagedMailState.mockRejectedValueOnce({ status: 404 });
  const first = mount(<DemoDecisions userId={user} timeZone="UTC" workspace="mail" />);
  await screen.findByText(/Fixture newsletters/);
  expect(screen.queryByText("Some workspace decisions are unavailable.")).toBeNull();
  first.unmount();
  h.getManagedMailState.mockRejectedValueOnce(Error("down"));
  mount(<DemoDecisions userId={user} timeZone="UTC" workspace="mail" />);
  expect(await screen.findByText("Some workspace decisions are unavailable.")).toBeVisible();
});

it("hides another workspace's outage and shows a rule without a description", async () => {
  h.listMailRules.mockResolvedValue([{ ...rule, description: null }]);
  h.listScheduleProposals.mockImplementation(async (workspace: string) => {
    if (workspace === "calendar") throw Error("down");
    return [task];
  });
  mount(<DemoDecisions userId={user} timeZone="UTC" workspace="mail" />);
  expect(await screen.findByText(/Turn on Fixture newsletters\?/)).toBeVisible();
  expect(screen.queryByText("Some workspace decisions are unavailable.")).toBeNull();
});

it("moves the stack to the next card after deferring one", async () => {
  mount(<DemoDecisions userId={user} timeZone="UTC" stack />);
  expect(await screen.findByText("1 of 4")).toBeVisible();
  h.listDecisionDeferrals.mockResolvedValue({
    date: "2026-12-06",
    deferred: [{ workspace: "finances", id: finance.id, revision: "1" }],
  });
  fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
  expect(
    await screen.findByRole("heading", { name: "Turn on Fixture newsletters?" }),
  ).toBeVisible();
  expect(await screen.findByText("1 of 3")).toBeVisible();
});
