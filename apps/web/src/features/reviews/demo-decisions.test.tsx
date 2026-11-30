// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { DemoConversation } from "../texting/demo-conversation";
import { decisionMutationKey } from "./decision-mutation";
import { DemoDecisions } from "./demo-decisions";

const {
  postManagerMessage,
  listAgentAccessWorkItems,
  listAttentionItems,
  updateAttentionItem,
  mailApi,
  getManagerConversation,
} = vi.hoisted(() => ({
  postManagerMessage: vi.fn().mockResolvedValue({}),
  listAgentAccessWorkItems: vi
    .fn()
    .mockResolvedValue({ items: [], nextCursor: null, unavailableDomains: [] }),
  mailApi: {
    listMailRules: vi.fn(),
    getAssistantSetupStatus: vi.fn(),
    previewSavedMailRule: vi.fn(),
    getMailSetupContext: vi.fn(),
    activateMailRule: vi.fn(),
  },
  getManagerConversation: vi
    .fn()
    .mockResolvedValue({ ready: true, messages: [], thinking: false, queued: 0 }),
  listAttentionItems: vi.fn(),
  updateAttentionItem: vi.fn(),
}));
vi.mock("@/api", () => ({
  api: {
    postManagerMessage,
    ...mailApi,
    getManagerConversation,
    listAgentAccessWorkItems,
    listAttentionItems,
    updateAttentionItem,
  },
}));
it("browses without writing, snoozes through local midnight and keeps answers across views", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-26T05:59:59Z"));
  const key = "personal-os:demo:decisions:demo-test";
  const client = new QueryClient();
  const view = (stack: boolean) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoDecisions userId="demo-test" timeZone="America/Chicago" stack={stack} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  const ui = render(view(true));
  try {
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remind me tomorrow" }));
    ui.rerender(view(false));
    expect(screen.queryByRole("button", { name: "Highlight" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    act(() => vi.advanceTimersByTime(1100));
    expect(screen.getByRole("button", { name: "Highlight" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Move" })).toBeNull();
  } finally {
    ui.unmount();
    localStorage.removeItem(key);
    client.clear();
    vi.useRealTimers();
  }
});

it("clears a chat answer from mounted Today and workspace views immediately", async () => {
  const userId = "demo-chat-sync";
  postManagerMessage.mockClear();
  const client = new QueryClient();
  const props = { userId, timeZone: "UTC" };
  const ui = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoConversation {...props} />
        <DemoDecisions {...props} stack />
        <DemoDecisions {...props} workspace="calendar" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    const regions = ["Manager decision request", "Decision stack", "Decision list"].map((name) =>
      within(screen.getByRole("region", { name })),
    );
    for (const region of regions)
      expect(region.getByRole("button", { name: "Move" })).toBeVisible();
    await screen.findByText("Local demo · Claude");
    const composer = screen.getByRole("textbox", { name: "Reply to your agent" });
    fireEvent.change(composer, { target: { value: "Could you move it to 4 instead?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(composer).toHaveValue(""));
    expect(regions[0]!.getByRole("button", { name: "Move" })).toBeVisible();
    expect(postManagerMessage).toHaveBeenLastCalledWith({
      id: expect.any(String),
      text: "Decision: Move your focus block to 3:30? [sample-focus]\n\nCould you move it to 4 instead?",
    });
    fireEvent.change(composer, { target: { value: "yes" } });
    fireEvent.click(
      screen.getByRole("button", { name: /items need your decision/, expanded: true }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(composer).toHaveValue(""));
    expect(postManagerMessage).toHaveBeenLastCalledWith({ id: expect.any(String), text: "yes" });
    expect(regions[0]!.queryByRole("button", { name: "Move" })).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: /items need your decision/, expanded: false }),
    );
    fireEvent.change(composer, { target: { value: "yeah, move it" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(postManagerMessage).toHaveBeenLastCalledWith({
      id: expect.any(String),
      text: "Decision: Move your focus block to 3:30? [sample-focus]\n\nyeah, move it",
      recordOnly: true,
    });
    await waitFor(() => {
      for (const region of regions)
        expect(region.queryByRole("button", { name: "Move" })).toBeNull();
    });
  } finally {
    ui.unmount();
    client.clear();
    localStorage.removeItem("personal-os:demo:decisions:" + userId);
  }
});

const decisionUser = "decision-actions";
const marksKey = "personal-os:demo:decisions:" + decisionUser;
function decisionView(workspace: "finances" | "calendar" | "mail", stack = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoDecisions userId={decisionUser} timeZone="UTC" workspace={workspace} stack={stack} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
afterEach(() => localStorage.removeItem(marksKey));
it.each([
  ["Accept", "Supplies"],
  ["Decline", "Decline"],
  ["Choose category", "Education"],
])("persists the sample finance answer chosen with %s", async (choice, answer) => {
  decisionView("finances");
  fireEvent.click(screen.getByRole("button", { name: choice }));
  if (choice === "Choose category") {
    const dialog = await screen.findByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: choice }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: answer }),
    );
  }
  expect(JSON.parse(localStorage.getItem(marksKey) ?? "{}")).toEqual({
    "sample-money": { answer },
  });
  await waitFor(() => expect(screen.queryByRole("button", { name: "Accept" })).toBeNull());
});
it("preserves the secondary choice for a calendar card", () => {
  localStorage.setItem(marksKey, "bad json");
  decisionView("calendar");
  fireEvent.click(screen.getByRole("button", { name: "Keep as is" }));
  expect(JSON.parse(localStorage.getItem(marksKey) ?? "{}")).toEqual({
    "sample-focus": { answer: "Keep as is" },
  });
});
it("searches paged workspace decisions and opens evidence separately from the review", async () => {
  const record = {
    id: "external:item",
    domain: "mail",
    title: "Check workshop invitation",
    summary: "Confirm the host",
    preview: [{ label: "Host", value: "Riley" }],
    action: { to: "/mail", label: "Open mail" },
  };
  listAgentAccessWorkItems
    .mockResolvedValueOnce({
      items: [{ ...record, domain: null }],
      nextCursor: "page-2",
      unavailableDomains: [],
    })
    .mockResolvedValueOnce({ items: [record], nextCursor: null, unavailableDomains: ["mail"] });
  decisionView("mail");
  await screen.findByRole("button", { name: "Context" });
  expect(listAgentAccessWorkItems).toHaveBeenCalledWith({ limit: 10, cursor: "page-2" });
  expect(screen.getByText("Some workspace decisions are unavailable.")).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "Search decisions" });
  fireEvent.change(search, { target: { value: "not found" } });
  expect(screen.getByText("No matching decisions.")).toBeVisible();
  fireEvent.change(search, { target: { value: "confirm the host" } });
  const contextButton = screen.getByRole("button", { name: "Context" });
  fireEvent.click(contextButton);
  const context = await screen.findByRole("dialog");
  expect(within(context).getByText("Riley")).toBeVisible();
  fireEvent.keyDown(context, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Review" }));
  expect(
    within(await screen.findByRole("dialog")).getByRole("link", { name: "Open mail" }),
  ).toHaveAttribute("href", "/mail");
});
it.each([
  "Resolve",
  "Dismiss",
])("removes a completed attention card after the server confirms %s", async (choice) => {
  localStorage.setItem(marksKey, JSON.stringify({ "sample-mail": { answer: "Highlight" } }));
  const record = {
    id: "attention:note",
    domain: "mail",
    title: "Reply to Taylor?",
    summary: "Due today",
  };
  listAgentAccessWorkItems.mockResolvedValueOnce({
    items: [record],
    nextCursor: null,
    unavailableDomains: [],
  });
  listAttentionItems.mockResolvedValue([{ id: "note", version: 2 }]);
  updateAttentionItem.mockResolvedValue({});
  decisionView("mail", true);
  const button = await screen.findByRole("button", { name: choice });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(screen.getByText("0 pending")).toBeVisible());
  expect(updateAttentionItem).toHaveBeenCalledWith("mail", "note", {
    expectedVersion: 2,
    status: choice === "Resolve" ? "resolved" : "dismissed",
  });
});

it.each([
  "Accept",
  "Decline",
])("records %s against the visible version of a mail rule", async (choice) => {
  const record = {
    id: "mail-rule:offer",
    domain: "mail",
    title: "Review newsletters",
    summary: "Sort newsletter mail",
    updatedAt: "revision-2",
  };
  listAgentAccessWorkItems.mockResolvedValueOnce({
    items: [record],
    nextCursor: null,
    unavailableDomains: [],
  });
  const rule = {
    id: "offer",
    name: "Newsletters",
    version: 2,
    sourceIds: ["inbox"],
    condition: { field: "sender", operator: "contains", value: "weekly" },
    actions: [{ type: "add_label", mailboxId: "news" }],
  };
  mailApi.listMailRules.mockResolvedValue([rule]);
  mailApi.getAssistantSetupStatus.mockResolvedValue({
    domains: [{ domain: "mail", profileStatus: "active" }],
  });
  mailApi.getMailSetupContext.mockResolvedValue({
    accounts: [
      { accountId: "inbox", label: "Personal", mailboxes: [{ id: "news", name: "News" }] },
    ],
  });
  mailApi.previewSavedMailRule.mockResolvedValue({
    ruleVersion: 2,
    matchedCount: 1,
    scannedCount: 4,
    window: { limit: 4, truncated: true },
    candidates: [
      {
        id: "match",
        accountId: "inbox",
        subject: "Weekly newsletter",
        from: { address: "weekly@example.com" },
        actions: [{ type: "add_label", mailboxId: "news", due: true }],
      },
    ],
    previewedAt: "2026-11-25T12:00:00Z",
    fingerprint: "checked",
  });
  localStorage.setItem(
    marksKey,
    JSON.stringify({
      "sample-mail": { answer: "Highlight" },
      "mail-rule:offer@revision-1": { answer: "Decline" },
    }),
  );
  decisionView("mail", true);
  expect(await screen.findByText("Turn on Newsletters?")).toBeVisible();
  fireEvent.click(screen.getByText("See matches (1)"));
  expect(screen.getByText("Weekly newsletter")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: choice }));
  await waitFor(() => expect(screen.getByText("0 pending")).toBeVisible());
  if (choice === "Accept")
    expect(mailApi.activateMailRule).toHaveBeenCalledWith("offer", {
      expectedCandidateIds: ["match"],
      expectedPreviewFingerprint: "checked",
      expectedPreviewedAt: "2026-11-25T12:00:00Z",
      expectedVersion: 2,
    });
  else
    expect(
      JSON.parse(localStorage.getItem(marksKey) ?? "{}")["mail-rule:offer@revision-2"],
    ).toEqual({ answer: "Decline" });
});

it("retains an interrupted demo send for retry and keeps a pending answer attached to its original card", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  getManagerConversation.mockResolvedValueOnce({
    ready: true,
    messages: [],
    queued: 1,
    thinking: false,
  });
  postManagerMessage
    .mockClear()
    .mockRejectedValueOnce(new Error("Disconnected"))
    .mockResolvedValue({});
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoConversation userId={decisionUser} timeZone="UTC" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText("Waiting for your agent…");
  const draft = screen.getByRole("textbox", { name: "Reply to your agent" });
  fireEvent.change(draft, { target: { value: "Is tomorrow clear?" } });
  fireEvent.keyDown(draft, { key: "Enter", shiftKey: true });
  expect(postManagerMessage).not.toHaveBeenCalled();
  fireEvent.keyDown(draft, { key: "Enter" });
  await waitFor(() => expect(draft).toBeEnabled());
  expect(draft).toHaveValue("Is tomorrow clear?");
  fireEvent.keyDown(draft, { key: "Enter" });
  await waitFor(() => expect(draft).toHaveValue(""));
  expect(postManagerMessage.mock.calls[1]?.[0]).toEqual(postManagerMessage.mock.calls[0]?.[0]);
  fireEvent.change(draft, { target: { value: "yeah, move it" } });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.keyDown(draft, { key: "Enter" });
  expect(postManagerMessage).toHaveBeenCalledTimes(2);
  expect(draft).toHaveValue("yeah, move it");
  expect(localStorage.getItem(marksKey)).toBeNull();
});

function mountDemoChat(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoConversation userId={decisionUser} timeZone="UTC" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const draftInput = () => screen.getByRole("textbox", { name: "Reply to your agent" });
const typeReply = (value: string) => fireEvent.change(draftInput(), { target: { value } });
const pressEnter = () => fireEvent.keyDown(draftInput(), { key: "Enter" });

it("handles the last pending decision and retries a lost chat receipt without applying the answer twice", async () => {
  const marks = {
    "sample-mail": { answer: "Highlight" },
    "sample-task": { answer: "Prioritize" },
    "sample-money": { answer: "Supplies" },
  };
  localStorage.setItem(marksKey, JSON.stringify(marks));
  postManagerMessage.mockClear().mockRejectedValueOnce(Error("lost response"));
  const errors = vi.spyOn(toast, "error");
  try {
    mountDemoChat();
    await screen.findByText("Local demo · Claude");
    expect(await screen.findByRole("button", { name: "1 item needs your decision" })).toBeVisible();
    typeReply("yeah, move it");
    pressEnter();
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith("Couldn’t add your choice to the chat history."),
    );
    expect(screen.queryByRole("region", { name: "Manager decision request" })).toBeNull();
    expect(JSON.parse(localStorage.getItem(marksKey) ?? "{}")).toEqual({
      ...marks,
      "sample-focus": { answer: "Move" },
    });
    expect(draftInput()).toHaveValue("yeah, move it");
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(postManagerMessage).toHaveBeenCalledTimes(2);
    expect(postManagerMessage.mock.calls[1]).toEqual(postManagerMessage.mock.calls[0]);
    expect(postManagerMessage.mock.calls[1]?.[0]).toMatchObject({ recordOnly: true });
  } finally {
    errors.mockRestore();
  }
});

it("keeps an oversized decision reference editable, allows unlinking it and ignores IME submission", async () => {
  const info = vi.spyOn(toast, "info");
  postManagerMessage.mockClear();
  try {
    mountDemoChat();
    await screen.findByText("Local demo · Claude");
    pressEnter();
    typeReply("a".repeat(1600));
    pressEnter();
    expect(info).toHaveBeenCalledWith("Shorten your reply or unlink the decision.");
    expect(postManagerMessage).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: /items need your decision/, expanded: true }),
    );
    fireEvent.keyDown(draftInput(), { key: "Enter", isComposing: true });
    expect(postManagerMessage).not.toHaveBeenCalled();
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(postManagerMessage).toHaveBeenCalledWith({
      id: expect.any(String),
      text: "a".repeat(1600),
    });
  } finally {
    info.mockRestore();
  }
});

it("gates offline sends and shows the scheduled check and a later thinking update while polling", async () => {
  postManagerMessage.mockClear();
  const message = {
    id: "reply",
    text: "Here is the plan",
    senderKind: "agent",
    direction: "outbound",
    occurredAt: "2026-11-30T10:30:00Z",
  };
  getManagerConversation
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
    const mounted = mountDemoChat();
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Local demo · Claude disconnected")).toBeVisible();
    typeReply("Is my week on track?");
    pressEnter();
    expect(postManagerMessage).not.toHaveBeenCalled();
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

it("keeps a card available if local storage fails and recovers once writing is possible", async () => {
  localStorage.setItem(marksKey, "null");
  const errors = vi.spyOn(toast, "error");
  const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw Error("quota");
  });
  try {
    decisionView("calendar", true);
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    expect(errors).toHaveBeenCalledWith("Couldn’t save this decision.");
    expect(screen.getByRole("heading", { name: /Move your focus/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Move" }));
    await screen.findByText("0 pending");
    expect(JSON.parse(localStorage.getItem(marksKey) ?? "{}")).toEqual({
      "sample-focus": { answer: "Move" },
    });
  } finally {
    errors.mockRestore();
    storage.mockRestore();
  }
});

it("keeps the linked reply pending while a write is pending for that same decision", async () => {
  const client = new QueryClient();
  const errors = vi.spyOn(toast, "error");
  postManagerMessage.mockClear();
  const release = Promise.withResolvers<void>();
  const mutation = client.getMutationCache().build(client, {
    mutationKey: decisionMutationKey(decisionUser, "calendar", "sample-focus"),
    mutationFn: () => release.promise,
  });
  let writing: Promise<void> | undefined;
  try {
    mountDemoChat(client);
    await screen.findByText("Local demo · Claude");
    typeReply("yeah");
    typeReply("yeah, move it");
    act(() => {
      writing = mutation.execute(undefined);
      pressEnter();
    });
    expect(errors).toHaveBeenCalledWith("This decision is busy. Try again in a moment.");
    expect(postManagerMessage).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Move" })).toBeDisabled());
    await act(async () => {
      release.resolve();
      await writing;
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Move" })).toBeEnabled());
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(postManagerMessage).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    errors.mockRestore();
  }
});

it("applies the chat decision while unrelated settings and other owners’ decisions are saving", async () => {
  const client = new QueryClient();
  const release = Promise.withResolvers<void>();
  const writes = [
    ["save-settings"],
    decisionMutationKey("different-owner", "calendar", "sample-focus"),
    decisionMutationKey(decisionUser, "calendar", "different-event"),
  ].map((mutationKey) =>
    client
      .getMutationCache()
      .build(client, { mutationKey, mutationFn: () => release.promise })
      .execute(undefined),
  );
  try {
    mountDemoChat(client);
    await screen.findByText("Local demo · Claude");
    typeReply("yeah, move it");
    pressEnter();
    await waitFor(() => expect(draftInput()).toHaveValue(""));
    expect(postManagerMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ recordOnly: true }),
    );
    expect(client.isMutating()).toBe(3);
  } finally {
    release.resolve();
    await act(() => Promise.all(writes).then(() => undefined));
  }
});

it("locks matching cards across views while writing and leaves other cards actionable", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const userId = "attention-card-lock";
  const record = {
    id: "attention:note",
    domain: "mail",
    title: "Archive Monday’s reminder?",
    summary: "Already handled",
  };
  listAgentAccessWorkItems.mockResolvedValueOnce({
    items: [record],
    nextCursor: null,
    unavailableDomains: [],
  });
  listAttentionItems.mockResolvedValue([{ id: "note", version: 1 }]);
  const answer = Promise.withResolvers<void>();
  updateAttentionItem.mockReset().mockReturnValue(answer.promise);
  const ui = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <DemoDecisions userId={userId} timeZone="UTC" workspace="mail" />
        <DemoDecisions userId={userId} timeZone="UTC" workspace="mail" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  try {
    const lists = screen
      .getAllByRole("region", { name: "Decision list" })
      .map((region) => within(region));
    const resolve = await lists[0]!.findByRole("button", { name: "Resolve" });
    const dismiss = await lists[1]!.findByRole("button", { name: "Dismiss" });
    await waitFor(() => expect(resolve).toBeEnabled());
    act(() => {
      fireEvent.click(resolve);
      fireEvent.click(dismiss);
    });
    await waitFor(() => expect(dismiss).toBeDisabled());
    expect(updateAttentionItem).toHaveBeenCalledTimes(1);
    expect(
      client.isMutating({
        mutationKey: decisionMutationKey(userId, "mail", record.id),
        exact: true,
      }),
    ).toBe(1);
    expect(lists[1]!.getByRole("button", { name: "Highlight" })).toBeEnabled();
  } finally {
    answer.resolve();
    await waitFor(() => expect(client.isMutating()).toBe(0));
    ui.unmount();
    client.clear();
  }
});
