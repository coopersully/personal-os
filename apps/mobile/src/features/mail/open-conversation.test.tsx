// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import {
  type CreateMailDraftInput,
  type MailMessage,
  type MailSetupAccount,
  type MailThreadSummary,
  mailAccountCapabilities,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useSyncExternalStore } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserMailWorkspace } from "./browser-workspace.web";
import { InboxControls } from "./inbox-controls";
import { RecapSheet } from "./recap-sheet";
import { MailThreadList } from "./thread-list";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  href: "/mail",
  moved: new Set<() => void>(),
  params: {} as Record<string, string>,
  /** The mailbox as the API holds it: every write needs the revision it was read at. */
  threads: new Map<string, unknown>(),
  update: vi.fn(),
  recap: vi.fn(),
  html: undefined as string | undefined,
  /** Who each message was sent to, besides the person. */
  others: [] as { name: string; address: string }[],
  schedules: [] as { state: string }[],
  /** Conversations the person has answered, so they wait on someone else. */
  answered: new Set<string>(),
  drafts: [] as unknown[],
  navigate: vi.fn(),
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
const go = (href: string) => {
  h.href = href;
  for (const listener of h.moved) listener();
};
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return {
    ...native,
    // The words of a link inside an email can be pressed.
    Text: ({
      accessibilityRole,
      children,
      onPress,
    }: PropsWithChildren<{ accessibilityRole?: string; onPress?: () => void }>) =>
      accessibilityRole === "link" ? (
        <button type="button" onClick={onPress}>
          {children}
        </button>
      ) : (
        native.Text({ accessibilityRole, children })
      ),
  };
});
vi.mock("react-native-svg", async () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../navigation/workspace-motion", () => ({
  workspaceOrder: ["mail"],
  useWorkspaceMotion: () => null,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("./composer-frame", async () => import("./composer-frame.web"));
vi.mock("./sender-avatar", () => ({ SenderAvatar: () => null }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "20000000-0000-4000-8000-000000000001" }));
vi.mock("expo-haptics", () => ({ selectionAsync: vi.fn() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () =>
    new URL(
      useSyncExternalStore(
        (listener) => {
          h.moved.add(listener);
          return () => h.moved.delete(listener);
        },
        () => h.href,
      ),
      "https://example.test",
    ),
  useRendererNavigate: () => go,
}));
vi.mock("expo-router", () => ({
  usePreventRemove: () => () => {},
  usePathname: () => "/mail",
  router: { setParams: vi.fn(), push: vi.fn(), navigate: h.navigate },
  useLocalSearchParams: () => h.params,
  useFocusEffect: () => {},
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner", planningTimezone: "UTC" } },
    session: { epoch: () => 0, api: () => api },
  }),
}));

const account = "10000000-0000-4000-8000-0000000000a1";
const inbox = "10000000-0000-4000-8000-0000000000b1";
const id = (n: number) => `10000000-0000-4000-8000-00000000000${n}`;
const summary = (n: number, patch: Partial<MailThreadSummary> = {}): MailThreadSummary => ({
  accountId: account,
  from: { name: `Sender ${n}`, address: `sender${n}@example.test` },
  id: id(n),
  mailboxIds: [inbox],
  messageCount: 1,
  provider: "google",
  receivedAt: `2026-11-09T12:0${9 - n}:00.000Z`,
  snippet: "",
  starred: false,
  subject: `Subject ${n}`,
  unread: true,
  updatedAt: "2026-11-09T13:00:00.000Z",
  ...patch,
});
const stored = () => [...h.threads.values()] as MailThreadSummary[];
const api = {
  getWorkspaceSettings: async () => ({ workspace: "mail", preferences: {} }),
  getMailSetupContext: async () => ({
    accounts: [
      {
        accountId: account,
        label: "Personal",
        email: "me@example.test",
        mailboxes: [{ accountId: account, id: inbox, name: "INBOX", role: "inbox" }],
      },
    ] as unknown as MailSetupAccount[],
  }),
  listMailThreadSummaries: async (query: { unread?: boolean }) =>
    stored().filter(
      (thread) => thread.mailboxIds.includes(inbox) && (!query.unread || thread.unread),
    ),
  getMailThread: async (thread: string) => h.threads.get(thread),
  updateMailThread: h.update,
  listMailMessages: async (threadId: string) => [
    {
      attachments: [],
      ...(h.html && { bodyHtml: h.html }),
      bodyText: `Text of ${(h.threads.get(threadId) as MailThreadSummary).subject}`,
      cc: [],
      from: { name: "Sender", address: "sender@example.test" },
      id: `message-${threadId}`,
      messageId: null,
      receivedAt: "2026-11-09T12:00:00.000Z",
      references: [],
      replyTo: [],
      threadId,
      to: h.others,
    } satisfies MailMessage,
  ],
  getMailBrief: async () => {
    throw new Error("no brief");
  },
  getMailThreadStewardship: async () => ({
    agentSeenAt: null,
    disposition: null,
    obligations: [],
    questions: [],
  }),
  getManagedMailHostSetup: async () => ({ schedules: h.schedules }),
  getManagedMailState: async () => ({ lists: [], decisions: [], latestStatus: null }),
  getMailRuleSummary: async () => ({
    needReply: stored().filter(
      (thread) => thread.mailboxIds.includes(inbox) && !h.answered.has(thread.id),
    ).length,
    waiting: h.answered.size,
    filedToday: 0,
    handledToday: 0,
  }),
  getMailSenderScreening: async () => ({ next: null, pending: 0 }),
  getMailRecap: h.recap,
  getMailLearning: async () => ({ habits: [], rules: [], suggestions: [] }),
  listMailDrafts: async () => h.drafts,
  createMailDraft: async (input: CreateMailDraftInput) => ({
    ...input,
    id: id(7),
    createdAt: "2026-11-09T14:00:00.000Z",
    updatedAt: "2026-11-09T14:00:00.000Z",
  }),
  sendMailDraft: async () => {
    h.answered.add(id(1));
  },
};

let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  h.href = "/mail";
  h.params = {};
  h.others = [];
  h.html = undefined;
  h.schedules = [];
  h.answered.clear();
  h.drafts = [];
  h.toast.loading.mockReturnValue("toast-1");
  h.threads = new Map([1, 2, 3, 4].map((n) => [id(n), summary(n)]));
  h.update.mockImplementation(async (thread: string, input: Record<string, unknown>) => {
    const { expectedUpdatedAt, ...fields } = input;
    const before = h.threads.get(thread) as MailThreadSummary;
    if (expectedUpdatedAt !== before.updatedAt)
      throw new ApiClientError({ code: "conflict", message: "Changed", status: 409 });
    const after = {
      ...before,
      ...fields,
      updatedAt: new Date(Date.parse(before.updatedAt) + 1).toISOString(),
    };
    h.threads.set(thread, after);
    return after;
  });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
});
const wrap = (node: React.ReactNode) => (
  <QueryClientProvider client={client}>{node}</QueryClientProvider>
);
const choose = async (action: string) => {
  fireEvent.click(await screen.findByRole("button", { name: "Conversation actions" }));
  // The reader's own bar can offer the same action as the menu.
  const [offered] = screen.getAllByRole("button", { name: action });
  await act(async () => fireEvent.click(offered as HTMLElement));
};
const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const read = (n: number) =>
  waitFor(() => expect((h.threads.get(id(n)) as MailThreadSummary).unread).toBe(false));

it("archives a conversation opened from Unread after reading it took it off that list", async () => {
  h.href = "/mail?unread=1";
  render(wrap(<BrowserMailWorkspace />));
  fireEvent.click(await screen.findByRole("button", { name: /Sender 2/ }));
  expect(await screen.findByText("Text of Subject 2")).toBeVisible();
  await read(2);
  await waitFor(() => expect(screen.queryByRole("button", { name: /Sender 2/ })).toBeNull());

  await choose("Archive");
  await waitFor(() => expect((h.threads.get(id(2)) as MailThreadSummary).mailboxIds).toEqual([]));
  await act(async () => {});
  expect(h.toast.error.mock.calls).toEqual([]);
  expect(h.toast.success).toHaveBeenCalledWith("Conversation archived", expect.anything());
});

it("follows each change to a conversation that is open but not in the loaded list", async () => {
  // A link opens a conversation older than the page the inbox has read.
  h.threads.set(id(9), summary(9, { receivedAt: "2026-10-01T12:00:00.000Z" }));
  const listed = api.listMailThreadSummaries;
  api.listMailThreadSummaries = async (query) =>
    (await listed(query)).filter((thread) => thread.id !== id(9));
  h.params = { notification: "widget", mailThread: id(9) };
  try {
    render(
      wrap(
        <InboxControls.Provider value={{ accountIds: undefined, title: "Inbox", heading: "All" }}>
          <MailThreadList scope={{ kind: "inbox" }} />
        </InboxControls.Provider>,
      ),
    );
    expect(await screen.findByText("Text of Subject 9")).toBeVisible();
    await read(9);
    await choose("Star conversation");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
    await choose("Remove star");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(2));
    await choose("Archive");
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenLastCalledWith("Conversation archived", expect.anything()),
    );
    expect(h.toast.error).not.toHaveBeenCalled();
  } finally {
    api.listMailThreadSummaries = listed;
  }
});

it.each(["new", "reply"])(
  "keeps a dirty %s message when an account search is unmatched",
  async (kind) => {
    const editor = kind === "new" ? "compose=new" : `thread=${id(1)}&compose=reply`;
    const route = `/mail?layout=desktop&${editor}`;
    h.href = route;
    const query = vi.spyOn(api, "listMailThreadSummaries");
    try {
      render(wrap(<BrowserMailWorkspace />));
      const message = await screen.findByRole("textbox", { name: "Message" });
      fireEvent.change(message, { target: { value: "My edits" } });
      expect(await screen.findByRole("button", { name: /Sender 2/ })).toBeVisible();
      query.mockClear();
      await act(async () => go(`${route}&q=account%3Aunmatchedzz`));
      expect(await screen.findByText(/The search account is unavailable/)).toBeVisible();
      expect(screen.queryByRole("button", { name: /Sender 2/ })).toBeNull();
      expect(query).not.toHaveBeenCalled();
      expect(field("Message")).toBe(message);
      expect(field("Message").value).toBe("My edits");
      await act(async () => go(`${route}&q=board`));
      expect(screen.queryByText(/The search account is unavailable/)).toBeNull();
      expect(field("Message")).toBe(message);
      expect(field("Message").value).toBe("My edits");
    } finally {
      query.mockRestore();
    }
  },
);

it("starts each kind of reply with its own recipients and asks before replacing what is typed", async () => {
  h.others = [{ name: "Ada", address: "ada@example.test" }];
  h.href = `/mail?thread=${id(1)}`;
  const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
  try {
    render(wrap(<BrowserMailWorkspace />));
    expect(await screen.findByText("Text of Subject 1")).toBeVisible();

    await choose("Reply");
    expect(await screen.findByRole("dialog", { name: "Reply" })).toBeVisible();
    expect(field("To").value).toBe("Sender <sender@example.test>");

    // Nothing is typed yet, so a reply to everyone takes its place at once.
    await choose("Reply all");
    expect(screen.getByRole("dialog", { name: "Reply all" })).toBeVisible();
    expect(field("To").value).toContain("ada@example.test");
    expect(confirm).not.toHaveBeenCalled();

    fireEvent.change(field("Message"), { target: { value: "Thanks, all" } });
    await choose("Forward");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog", { name: "Reply all" })).toBeVisible();
    expect(field("Message").value).toBe("Thanks, all");
    await choose("Reply");
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("dialog", { name: "Reply all" })).toBeVisible();
    expect(field("Message").value).toBe("Thanks, all");

    confirm.mockReturnValue(true);
    await choose("Reply");
    expect(await screen.findByRole("dialog", { name: "Reply" })).toBeVisible();
    expect(field("To").value).toBe("Sender <sender@example.test>");
    expect(field("Message").value).toBe("");
    await choose("Forward");
    expect(screen.getByRole("dialog", { name: "Forward" })).toBeVisible();
    expect(field("To").value).toBe("");
    expect(field("Message").value).toContain("Text of Subject 1");
  } finally {
    confirm.mockRestore();
  }
});

it("keeps a typed reply when Ask agent is chosen and the person stays", async () => {
  h.schedules = [{ state: "active" }];
  h.href = `/mail?thread=${id(1)}`;
  const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
  try {
    render(wrap(<BrowserMailWorkspace />));
    expect(await screen.findByText("Text of Subject 1")).toBeVisible();
    await choose("Reply");
    fireEvent.change(field("Message"), { target: { value: "On my way" } });
    await choose("Ask agent");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(h.navigate).not.toHaveBeenCalled();
    expect(field("Message").value).toBe("On my way");

    confirm.mockReturnValue(true);
    await choose("Ask agent");
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(h.navigate).toHaveBeenCalledWith("/mail/chat");
  } finally {
    confirm.mockRestore();
  }
});

it("keeps the counts line in step with an archive and a sent reply", async () => {
  render(wrap(<BrowserMailWorkspace />));
  expect(await screen.findByText("4 need a reply")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: /Sender 2/ }));
  expect(await screen.findByText("Text of Subject 2")).toBeVisible();
  await choose("Archive");
  expect(await screen.findByText("3 need a reply")).toBeVisible();

  await act(async () => go(`/mail?thread=${id(1)}`));
  expect(await screen.findByText("Text of Subject 1")).toBeVisible();
  await choose("Reply");
  fireEvent.change(field("Message"), { target: { value: "On my way" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Review and send" })));
  await act(async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Send message" })),
  );
  expect(await screen.findByText("1 waiting on others")).toBeVisible();
  expect(screen.getByText("2 need a reply")).toBeVisible();
});

it("asks before another draft or view replaces what was typed in the Drafts list", async () => {
  h.drafts = [5, 6].map((n) => ({
    accountId: account,
    body: `Body ${n}`,
    cc: [],
    createdAt: "2026-11-09T14:00:00.000Z",
    id: id(n),
    subject: `Draft ${n}`,
    threadId: null,
    to: [{ address: "ada@example.test", name: null }],
    updatedAt: "2026-11-09T14:00:00.000Z",
  }));
  h.href = "/mail?view=drafts&layout=desktop";
  const confirm = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
  const type = (value: string) => fireEvent.change(field("Message"), { target: { value } });
  const leave = async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Drafts, / }));
    await act(async () => fireEvent.click(screen.getByText("Unread")));
  };
  try {
    render(wrap(<BrowserMailWorkspace />));
    fireEvent.click(await screen.findByRole("button", { name: /Draft 5/ }));
    type("Half a thought");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Draft 6/ })));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(field("Message").value).toBe("Half a thought");
    await leave();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(h.href).toBe("/mail?view=drafts&layout=desktop");
    expect(field("Message").value).toBe("Half a thought");

    confirm.mockReturnValue(true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Draft 6/ })));
    expect(field("Message").value).toBe("Body 6");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // A new message beside the list is asked the same way.
    confirm.mockClear().mockReturnValue(false);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "New message" })));
    type("Hello");
    const writing = h.href;
    await leave();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(h.href).toBe(writing);
    expect(field("Message").value).toBe("Hello");
  } finally {
    confirm.mockRestore();
  }
});

it("gives an open draft the whole page where there is no room beside the list", async () => {
  h.drafts = [
    {
      accountId: account,
      body: "Body 5",
      cc: [],
      createdAt: "2026-11-09T14:00:00.000Z",
      id: id(5),
      subject: "Draft 5",
      threadId: null,
      to: [{ address: "ada@example.test", name: null }],
      updatedAt: "2026-11-09T14:00:00.000Z",
    },
  ];
  h.href = "/mail?view=drafts";
  render(wrap(<BrowserMailWorkspace />));
  fireEvent.click(await screen.findByRole("button", { name: /Draft 5/ }));
  expect(field("Message").value).toBe("Body 5");
  expect(screen.queryByRole("button", { name: /Draft 5/ })).toBeNull();
  // The floating button would lie over the draft.
  expect(screen.queryByRole("button", { name: "New message" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByRole("button", { name: /Draft 5/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "New message" })).toBeInTheDocument();
});

it("moves on from a conversation that reading took off Unread to the ones beside it", async () => {
  h.href = "/mail?unread=1";
  render(wrap(<BrowserMailWorkspace />));
  const name = (n: number) => ({ name: new RegExp(`Sender ${n}`) });
  const gone = (n: number) =>
    waitFor(() => expect(screen.queryByRole("button", name(n))).toBeNull());
  const press = (key: string) => act(async () => void fireEvent.keyDown(document.body, { key }));

  fireEvent.click(await screen.findByRole("button", name(2)));
  expect(await screen.findByText("Text of Subject 2")).toBeVisible();
  await read(2);
  await gone(2);
  await press("j");
  expect(await screen.findByText("Text of Subject 3")).toBeVisible();
  await read(3);
  await gone(3);
  await press("k");
  expect(await screen.findByText("Text of Subject 1")).toBeVisible();
  await read(1);
  await gone(1);
  await choose("Archive");
  expect(await screen.findByText("Text of Subject 4")).toBeVisible();
});

it("says when what was handled today could not be read, and reads it again", async () => {
  h.recap.mockRejectedValueOnce(new Error("offline"));
  render(wrap(<RecapSheet close={vi.fn()} open={vi.fn()} />));
  expect(await screen.findByText("Today’s list isn’t available")).toBeVisible();
  h.recap.mockResolvedValue({
    counts: { filed: 1, archived: 0, snoozed: 0, drafted: 0 },
    items: [],
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
  expect(await screen.findByText("1 handled today")).toBeVisible();
  expect(screen.queryByText("Today’s list isn’t available")).toBeNull();
});

it("keeps an existing reader open when marking it read returns 404", async () => {
  h.href = `/mail?thread=${id(1)}`;
  h.update.mockRejectedValueOnce(
    new ApiClientError({ code: "not_found", status: 404, message: "Read unavailable" }),
  );
  render(wrap(<BrowserMailWorkspace />));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t mark this conversation as read."),
  );
  expect(screen.getByText("Text of Subject 1")).toBeVisible();
  expect(h.threads.get(id(1))).toMatchObject({ unread: true });
});

it.each([
  [404, "This conversation is no longer available."],
  [503, "Couldn’t mark this conversation as read."],
] as const)(
  "checks the conversation itself before reporting a missing thread (read %s)",
  async (status, message) => {
    h.href = `/mail?thread=${id(1)}`;
    const lookup = vi.spyOn(api, "getMailThread");
    try {
      h.update.mockImplementationOnce(async () => {
        lookup.mockRejectedValueOnce(
          new ApiClientError({
            code: status === 404 ? "not_found" : "unavailable",
            status,
            message: "Thread lookup failed",
          }),
        );
        throw new ApiClientError({ code: "not_found", status: 404, message: "Read unavailable" });
      });
      render(wrap(<BrowserMailWorkspace />));
      await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith(message));
      expect(lookup).toHaveBeenCalledWith(id(1));
      expect(h.update).toHaveBeenCalledTimes(1);
      expect(h.threads.get(id(1))).toMatchObject({ unread: true });
    } finally {
      lookup.mockRestore();
    }
  },
);

it("does not mark a readable conversation when its account cannot change read flags", async () => {
  const original = await api.getMailSetupContext();
  const setup = vi.spyOn(api, "getMailSetupContext").mockResolvedValue({
    accounts: original.accounts.map((row) => ({
      ...row,
      capabilities: mailAccountCapabilities("google", [], {
        read: "available",
        manage: "unavailable",
        send: "available",
        attachments: "available",
      }),
    })),
  });
  try {
    h.href = `/mail?thread=${id(1)}`;
    render(wrap(<BrowserMailWorkspace />));
    expect(await screen.findByText("Text of Subject 1")).toBeVisible();
    expect(h.update).not.toHaveBeenCalled();
    expect(h.threads.get(id(1))).toMatchObject({ unread: true });
    expect(h.toast.error).not.toHaveBeenCalled();
  } finally {
    setup.mockRestore();
  }
});

it("discloses stale Mail and offers reconnect without trying a blocked read", async () => {
  const original = await api.getMailSetupContext();
  const setup = vi.spyOn(api, "getMailSetupContext").mockResolvedValue({
    accounts: original.accounts.map((row) => ({
      ...row,
      historyCoverage: "stale",
      sendCapability: "reconnect",
      health: { state: "reconnect", message: null, nextSyncAt: null, recovery: "reconnect" },
    })),
  });
  try {
    render(wrap(<BrowserMailWorkspace />));
    expect(await screen.findByText(/Mail may be out of date/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Reconnect" })).toBeVisible();
    fireEvent.click(await screen.findByRole("button", { name: /Sender 1/ }));
    expect(await screen.findByText("Text of Subject 1")).toBeVisible();
    expect(h.update).not.toHaveBeenCalled();
  } finally {
    setup.mockRestore();
  }
});

it("marks a conversation read when it changed after the list was loaded", async () => {
  render(wrap(<BrowserMailWorkspace />));
  const row = await screen.findByRole("button", { name: /Sender 1/ });
  // A sync moves the conversation on before the person opens it.
  h.threads.set(id(1), summary(1, { starred: true, updatedAt: "2026-11-09T13:30:00.000Z" }));
  fireEvent.click(row);
  expect(await screen.findByText("Text of Subject 1")).toBeVisible();
  await read(1);
  await act(async () => {});
  expect(h.toast.error).not.toHaveBeenCalled();
  await choose("Remove star");
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("has the browser ask before a refresh or closed tab drops what was typed", async () => {
  h.href = `/mail?thread=${id(1)}`;
  render(wrap(<BrowserMailWorkspace />));
  expect(await screen.findByText("Text of Subject 1")).toBeVisible();
  const asks = () => !fireEvent(window, new Event("beforeunload", { cancelable: true }));
  await choose("Reply");
  expect(asks()).toBe(false);
  fireEvent.change(field("Message"), { target: { value: "On my way" } });
  expect(asks()).toBe(true);
  fireEvent.change(field("Message"), { target: { value: "" } });
  expect(asks()).toBe(false);
});

it("starts a message from each email link in a conversation on the website", async () => {
  h.html =
    '<p>Ask <a href="mailto:hr@example.test?subject=Leave">our team</a> or <a href="mailto:it@example.test">support</a></p>';
  h.href = `/mail?thread=${id(1)}`;
  render(wrap(<BrowserMailWorkspace />));
  fireEvent.click(await screen.findByRole("button", { name: "our team" }));
  expect(await screen.findByRole("dialog", { name: "New message" })).toBeVisible();
  expect(field("To").value).toBe("hr@example.test");
  expect(field("Subject").value).toBe("Leave");
  fireEvent.click(screen.getByRole("button", { name: "support" }));
  expect(field("To").value).toBe("it@example.test");
  expect(field("Subject").value).toBe("");
});
