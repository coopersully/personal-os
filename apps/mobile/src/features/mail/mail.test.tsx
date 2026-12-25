// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type {
  MailDraft,
  MailMessage,
  MailSetupAccount,
  MailThread,
  MailThreadSummary,
  ManagedMailList,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import InboxRoute from "../../app/(workspaces)/mail/index";
import MailboxesRoute from "../../app/(workspaces)/mail/mailboxes";
import { WorkspaceHeader } from "../../components/workspace-header";
import { InboxReview } from "../decisions/inbox-review";
import { BrowserMailWorkspace } from "./browser-workspace.web";
import { forgetUnconfirmedSends } from "./drafts";
import { InboxControls } from "./inbox-controls";
import { InboxCounts } from "./inbox-counts";
import { InboxStatus } from "./inbox-status";
import { MailListFilters } from "./list-controls";
import { MAIL_PAGE_SIZE, MAIL_SELECTION_LIMIT, snoozeChoices, snoozeTime } from "./logic";
import { ManagedMailScreen } from "./managed-screen";
import { clearInboxSearch, readMailSearch, usePrivateMailSearch } from "./private-search";
import { MailReader } from "./reader";
import { MailThreadList } from "./thread-list";
import { UNCONFIRMED_RECHECK_MS } from "./triage";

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
  owner: "owner" as string | undefined,
  /** The device's record of unsettled sends cannot be read. */
  marksFail: false,
  zone: "UTC",
  epoch: 0,
  params: {} as {
    mailSearch?: string;
    view?: string;
    mailThread?: string;
    mailDraft?: string;
    notification?: string;
    reply?: string;
    summary?: string;
  },
  setParams: vi.fn(),
  focus: undefined as undefined | (() => (() => void) | undefined),
  endReached: undefined as undefined | (() => void),
  foreground: undefined as undefined | ((status: string) => void),
  summaries: vi.fn(),
  hosts: vi.fn(),
  calibration: vi.fn(),
  saveProfile: vi.fn(),
  views: vi.fn(),
  saveView: vi.fn(),
  createList: vi.fn(),
  updateList: vi.fn(),
  statuses: vi.fn(),
  reviewStatus: vi.fn(),
  managed: vi.fn(),
  markListRead: vi.fn(),
  adoptPreference: vi.fn(),
  forgetPreference: vi.fn(),
  learning: vi.fn(),
  answerLearning: vi.fn(),
  cancelHost: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  accounts: vi.fn(),
  messages: vi.fn(),
  fullThreads: vi.fn(),
  getThread: vi.fn(),
  agentSeenAt: null as string | null,
  update: vi.fn(),
  snooze: vi.fn(),
  unsnooze: vi.fn(),
  drafts: vi.fn(),
  ruleSummary: vi.fn(),
  screening: vi.fn(),
  screen: vi.fn(),
  recap: vi.fn(),
  undoRecap: vi.fn(),
  keep: vi.fn(),
  clear: vi.fn(),
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
  SetupAvatar: ({ step }: { step: number }) => <span data-testid="avatar-step">{step}</span>,
}));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("react-native-svg", async () => import("../../../test/svg"));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  type ListProps = Parameters<typeof native.FlatList>[0] & { onEndReached?: () => void };
  return {
    ...native,
    Image: ({ source, onError }: { source?: { uri?: string }; onError?: () => void }) => (
      <img alt="" src={source?.uri} onError={onError} />
    ),
    // The shared indicator double drops its label; keep it so tests can tell indicators apart.
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <span role="progressbar" aria-label={accessibilityLabel} />
    ),
    // The shared list double never scrolls; expose the end-of-list callback to the tests.
    FlatList: ({ onEndReached, ...props }: ListProps) => {
      h.endReached = onEndReached;
      return native.FlatList(props);
    },
    AppState: {
      addEventListener: (_event: string, listener: (status: string) => void) => {
        h.foreground = listener;
        return { remove: vi.fn() };
      },
    },
  };
});
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async () => {
    if (h.marksFail) throw new Error("Keychain unavailable");
    return null;
  },
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));
// Vitest resolves the native default. Exercise the Expo web binding here.
vi.mock("./header-search", () => import("./header-search.web"));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("expo-haptics", () => ({ selectionAsync: vi.fn() }));
vi.mock("../../navigation/workspace-motion", () => ({
  workspaceOrder: ["mail"],
  useWorkspaceMotion: () => null,
}));
vi.mock("../../components/workspace-picker", () => ({ WorkspacePicker: () => null }));
vi.mock("../search/data", () => ({ searchWorkspaces: ["mail"] }));
vi.mock("../search/results", () => ({ WorkspaceSearchResults: () => null }));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => new URL(h.href, "https://example.test"),
  useRendererNavigate: () => (href: string, options?: { replace?: boolean }) =>
    options?.replace ? h.replace(href) : h.push(href),
}));
vi.mock("expo-router", () => ({
  usePathname: () => "/mail",
  useUnstableGlobalHref: () => h.href,
  Stack: { Screen: () => null },
  router: { canGoBack: () => false, setParams: h.setParams, push: h.push, replace: h.replace },
  useLocalSearchParams: () => h.params,
  useFocusEffect: (effect: () => (() => void) | undefined) => {
    h.focus = effect;
  },
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: h.owner ? { id: h.owner, planningTimezone: h.zone } : null },
    session: {
      epoch: () => h.epoch,
      api: () => ({
        getWorkspaceSettings: async () => ({ workspace: "mail", preferences: {} }),
        getSavedMailViews: h.views,
        changeMailView: h.saveView,
        listMailThreadSummaries: h.summaries,
        getManagedMailHostSetup: h.hosts,
        getManagedMailCalibration: h.calibration,
        updateManagedMailProfile: h.saveProfile,
        getMailStatus: h.reviewStatus,
        listMailInboxStatuses: h.statuses,
        cancelManagedMailHost: h.cancelHost,
        createManagedMailList: h.createList,
        updateManagedMailList: h.updateList,
        getManagedMailState: h.managed,
        markManagedMailListRead: h.markListRead,
        adoptManagedMailSuggestion: h.adoptPreference,
        removeManagedMailPreference: h.forgetPreference,
        getMailLearning: h.learning,
        answerMailLearning: h.answerLearning,
        getMailSetupContext: h.accounts,
        listMailMessages: h.messages,
        listMailThreads: h.fullThreads,
        getMailThread: h.getThread,
        updateMailThread: h.update,
        snoozeMailThread: h.snooze,
        unsnoozeMailThread: h.unsnooze,
        listMailDrafts: h.drafts,
        getMailRuleSummary: h.ruleSummary,
        getMailSenderScreening: h.screening,
        screenMailSender: h.screen,
        getMailRecap: h.recap,
        undoMailRecapItem: h.undoRecap,
        keepMailInInbox: h.keep,
        clearMailThread: h.clear,
        listAttentionItems: async () => [],
        getMailThreadStewardship: async () => ({
          agentSeenAt: h.agentSeenAt,
          disposition: null,
          obligations: [],
          questions: [],
        }),
      }),
    },
  }),
}));

const summary = (id: string, patch: Partial<MailThreadSummary> = {}): MailThreadSummary => ({
  accountId: "personal",
  from: { name: "Maya Chen", address: "maya@example.test" },
  id,
  mailboxIds: ["personal-inbox"],
  messageCount: 1,
  provider: "google",
  receivedAt: "2026-11-09T12:00:00.000Z",
  snippet: "The updated agenda is attached",
  starred: false,
  subject: "Board packet",
  unread: false,
  updatedAt: "2026-11-09T12:00:00.000Z",
  ...patch,
});
const message = (id: string, patch: Partial<MailMessage> = {}): MailMessage => ({
  attachments: [],
  bodyText: "Please review before Thursday.",
  cc: [],
  from: { name: "Maya Chen", address: "maya@example.test" },
  id,
  messageId: null,
  receivedAt: "2026-11-09T12:00:00.000Z",
  references: [],
  replyTo: [],
  threadId: "one",
  to: [{ name: null, address: "me@example.test" }],
  ...patch,
});
const mailbox = (id: string, role: string, name: string, unreadCount = 0) => ({
  accountId: id.split("-")[0],
  id,
  name,
  provider: "google",
  role,
  totalCount: 10,
  unreadCount,
});
const accounts = [
  {
    accountId: "personal",
    label: "Personal",
    email: "me@example.test",
    mailboxes: [
      mailbox("personal-receipts", "custom", "Receipts"),
      mailbox("personal-sent", "sent", "[Gmail]/Sent Mail"),
      mailbox("personal-inbox", "inbox", "INBOX", 3),
    ],
  },
  {
    accountId: "work",
    label: "Work",
    email: "work@example.test",
    mailboxes: [mailbox("work-inbox", "inbox", "INBOX")],
  },
] as unknown as MailSetupAccount[];

let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  h.views.mockReset().mockResolvedValue({ revision: 0, views: [] });
  h.saveView.mockReset();
  h.update.mockReset();
  h.snooze.mockReset();
  h.unsnooze.mockReset();
  h.toast.loading.mockReset().mockReturnValue("toast-1");
  h.learning
    .mockReset()
    .mockResolvedValue({ refreshedAt: null, habits: [], suggestions: [], rules: [] });
  h.managed.mockImplementation(async () => ({
    profile: {
      setupComplete: !!h.saveProfile.mock.calls.length,
      interrupt: "when_it_cant_wait",
      calibration: [],
      goal: "",
      instructions: "",
    },
    lists: [],
    decisions: [],
    latestStatus: { writtenAt: "2026-11-09T12:00:00Z", message: "Your review is ready." },
  }));

  h.hosts.mockResolvedValue({ schedules: [] });
  h.calibration.mockResolvedValue([]);
  h.owner = "owner";
  h.agentSeenAt = null;
  h.zone = "UTC";
  h.epoch = 0;
  h.params = {};
  h.focus = undefined;
  h.foreground = undefined;
  h.endReached = undefined;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.summaries.mockResolvedValue([
    summary("one", { unread: true, messageCount: 2 }),
    summary("two", {
      from: { name: null, address: "billing@example.test" },
      subject: "",
      snippet: "",
    }),
  ]);
  h.accounts.mockResolvedValue({ accounts });
  h.drafts.mockResolvedValue([]);
  h.ruleSummary.mockResolvedValue({
    needReply: 0,
    waiting: 0,
    filedToday: 0,
    handledToday: 0,
    checkedAt: null,
  });
  h.keep.mockReset();
  h.screening.mockResolvedValue({ next: null, pending: 0 });
  h.screen.mockReset();
  h.messages.mockResolvedValue([message("m1")]);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  client.clear();
});
const wrap = (node: React.ReactNode) => (
  <QueryClientProvider client={client}>{node}</QueryClientProvider>
);
const cached = (kind: string) =>
  client.getQueryCache().findAll({ predicate: (query) => query.queryKey[2] === kind });

it("lists the unified inbox from body-free summaries", async () => {
  render(wrap(<InboxRoute />));

  expect(screen.getByRole("heading", { name: "Inbox" })).toBeTruthy();
  expect(screen.getByRole("progressbar")).toBeTruthy();
  const unread = await screen.findByRole("button", {
    name: "Unread. Maya Chen. Board packet. The updated agenda is attached. Nov 9. 2 messages",
  });
  expect(within(unread).getByText("Board packet · 2")).toBeTruthy();
  const plain = screen.getByRole("button", { name: "billing@example.test. No subject. Nov 9" });
  expect(within(plain).queryByText("No preview available")).toBeNull();
  expect(h.summaries).toHaveBeenCalledExactlyOnceWith({
    mailboxRole: "inbox",
    limit: MAIL_PAGE_SIZE,
  });
  // The list never reads the full-thread contract or any message body.
  expect(h.fullThreads).not.toHaveBeenCalled();
  expect(h.messages).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Back to mailboxes" })).toBeNull();
});

it("uses the first letter or number of a sender label for its avatar", async () => {
  h.summaries.mockResolvedValue([
    summary("quoted", { from: { name: "'Élodie' via Project", address: "project@example.test" } }),
    summary("number", { from: { name: "#24 Updates", address: "updates@example.test" } }),
    summary("emoji", { from: { name: "🎉", address: "team@example.test" } }),
  ]);
  render(wrap(<InboxRoute />));
  for (const [name, mark] of [
    ["'Élodie' via Project", "É"],
    ["#24 Updates", "2"],
    ["🎉", "T"],
  ] as const) {
    const row = await screen.findByRole("button", { name: new RegExp(name) });
    expect(within(row).getByText(mark)).toBeTruthy();
  }
});

it("pages with the last row's cursor and shows each conversation once", async () => {
  const first = Array.from({ length: MAIL_PAGE_SIZE }, (_, index) =>
    summary(`thread-${index}`, {
      receivedAt: `2026-11-09T12:00:${String(index).padStart(2, "0")}.000Z`,
    }),
  );
  h.summaries
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce([first[MAIL_PAGE_SIZE - 1], summary("older", { subject: "Older" })]);
  render(wrap(<InboxRoute />));
  await screen.findAllByRole("button", { name: /Maya Chen/ });
  // Paging is automatic, so a healthy list never offers a manual command.
  expect(screen.queryByRole("button", { name: "Load more messages" })).toBeNull();

  act(() => h.endReached?.());

  expect(await screen.findByText("Older")).toBeTruthy();
  expect(h.summaries).toHaveBeenLastCalledWith({
    mailboxRole: "inbox",
    limit: MAIL_PAGE_SIZE,
    beforeId: `thread-${MAIL_PAGE_SIZE - 1}`,
    beforeReceivedAt: first[MAIL_PAGE_SIZE - 1]?.receivedAt,
  });
  expect(screen.getAllByRole("button", { name: /Maya Chen/ })).toHaveLength(MAIL_PAGE_SIZE + 1);
  expect(screen.queryByRole("button", { name: "Load more messages" })).toBeNull();
  // The short last page ends the list: reaching the end again reads nothing more.
  act(() => h.endReached?.());
  expect(h.summaries).toHaveBeenCalledTimes(2);
});

const sources = [
  "f1000000-0000-4000-8000-0000000000c1",
  "f1000000-0000-4000-8000-0000000000c2",
].map((accountId) => ({
  ...accounts[0],
  accountId,
  label: "Work",
  provider: "google",
  email: "same@example.test",
  health: { state: "ready" },
  historyCoverage: "partial",
  capabilities: {
    read: "available",
    send: "reconnect",
    drafts: "local",
    unsubscribe: "unavailable",
  },
}));
const inboxIds = sources.map((row) => row.accountId);
const savedView = {
  id: "f1000000-0000-4000-8000-0000000000d1",
  accountIds: inboxIds,
  name: "Invoices",
  query: "from:billing intent:receipt",
};
const clickButton = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

function renderMailBrowser() {
  const shell = () =>
    wrap(
      <>
        <WorkspaceHeader />
        <BrowserMailWorkspace />
      </>,
    );
  const view = render(shell());
  return (href: string) => {
    h.href = href;
    view.rerender(shell());
  };
}

it("binds the browser Mail header to scoped private results across typing, Back, expiry and account changes", async () => {
  const account = sources[0]?.accountId ?? "";
  h.href = `/mail?account=${account}&view=starred`;
  h.accounts.mockResolvedValue({ accounts: sources });
  h.summaries.mockImplementation(async ({ query }) =>
    query ? [summary("one", { accountId: account, subject: "Scoped result", starred: true })] : [],
  );
  const visit = renderMailBrowser();
  const input = () => screen.getByLabelText("Search Mail");
  await screen.findByRole("button", { name: "Inbox options" });
  const type = (value: string) => {
    fireEvent.change(input(), { target: { value } });
    expect(h.setParams).not.toHaveBeenCalled();
    const href = h.replace.mock.calls.at(-1)?.[0];
    expect(href).toMatch(/^\/mail\?/);
    const url = new URL(href, "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      account,
      view: "starred",
      q: expect.stringMatching(/^~mail-search-/u),
    });
    visit(href);
    expect(input()).toHaveValue(value);
    return href;
  };
  const first = type("from:private");
  const next = type("from:private filename:invoice.pdf");
  expect(next).not.toBe(first);
  expect(await screen.findByText("Scoped result")).toBeVisible();
  await waitFor(() =>
    expect(h.summaries).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: "from:private filename:invoice.pdf",
        accountIds: [account],
        starred: true,
      }),
    ),
  );
  expect(JSON.stringify(h.replace.mock.calls)).not.toMatch(/private|invoice|filename/);
  visit(first);
  expect(input()).toHaveValue("from:private");
  await waitFor(() =>
    expect(h.summaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: "from:private", accountIds: [account] }),
    ),
  );
  const reads = h.summaries.mock.calls.length;
  visit(next.replace(String(account), String(inboxIds[1])));
  expect(input()).toHaveValue("");
  expect(screen.getByText(/Search expired/)).toBeVisible();
  expect(screen.queryByText("Scoped result")).toBeNull();
  expect(h.summaries).toHaveBeenCalledTimes(reads);
  visit(next);
  expect(input()).toHaveValue("from:private filename:invoice.pdf");
  const restored = h.summaries.mock.calls.length;
  h.epoch++;
  visit(next);
  expect(input()).toHaveValue("");
  expect(screen.getByText(/Search expired/)).toBeVisible();
  expect(input()).toBeDisabled();
  expect(h.summaries).toHaveBeenCalledTimes(restored);
  clickButton("Clear search");
  expect(h.replace).toHaveBeenLastCalledWith(`/mail?account=${account}&view=starred`);
});

it("keeps a saved browser Mail view pinned when editing in the header and returning from a thread", async () => {
  h.href = "/mail";
  h.accounts.mockResolvedValue({ accounts: sources });
  const account = sources[0]?.accountId ?? "";
  const thread = summary("f1000000-0000-4000-8000-0000000000e1", {
    accountId: account,
    mailboxIds: [],
  });
  h.views.mockResolvedValue({ revision: 1, views: [{ ...savedView, accountIds: [account] }] });
  h.summaries.mockImplementation(async ({ query }) => (query ? [thread] : []));
  h.getThread.mockResolvedValueOnce(thread);
  const visit = renderMailBrowser();
  // Without a query the filters wait in the list's options menu.
  fireEvent.click(await screen.findByRole("button", { name: "Inbox options" }));
  clickButton("Search filters");
  clickButton("Saved views");
  fireEvent.click(await screen.findByRole("button", { name: "Open Invoices" }));
  visit(h.push.mock.calls.at(-1)?.[0]);
  const field = () => screen.getByLabelText("Search Mail");
  expect(field()).toHaveValue(savedView.query);
  const query = "filename:private-invoice.pdf";
  fireEvent.change(field(), { target: { value: query } });
  const list = h.replace.mock.calls.at(-1)?.[0];
  visit(list);
  await waitFor(() =>
    expect(h.summaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ query, accountIds: [account] }),
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: /^Maya Chen\. Board packet/ }));
  const opened = h.push.mock.calls.at(-1)?.[0];
  expect(opened).toContain(`thread=${thread.id}`);
  expect(JSON.stringify([h.push.mock.calls, h.replace.mock.calls])).not.toMatch(
    /private-invoice|billing|receipt/,
  );
  visit(opened);
  await waitFor(() => expect(h.getThread).toHaveBeenCalledWith(thread.id));
  expect(field()).toHaveValue(query);
  visit(list);
  expect(field()).toHaveValue(query);
  expect(await screen.findByText("Board packet")).toBeVisible();
  expect(h.summaries).toHaveBeenLastCalledWith(
    expect.objectContaining({ query, accountIds: [account] }),
  );
});
it("shows per-account capabilities without claiming unknown or stale provider access", async () => {
  h.accounts.mockResolvedValue({
    accounts: [sources[0], { ...sources[1], health: { state: "reconnect" } }],
  });
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: "Search filters" });
  clickButton("Search filters");
  clickButton("Account capabilities");
  expect(await screen.findByRole("heading", { name: /same@example.test.*00c1/ })).toBeVisible();
  expect(screen.getByRole("heading", { name: /same@example.test.*00c2/ })).toBeVisible();
  expect(screen.getByLabelText("Read, Available")).toBeVisible();
  expect(screen.getByLabelText("Read, Reconnect")).toBeVisible();
  expect(screen.getAllByLabelText("Star, Unknown")).toHaveLength(2);
  expect(screen.getAllByLabelText("Drafts, In nohmi")).toHaveLength(2);
  expect(screen.getAllByLabelText("Unsubscribe, Unavailable")).toHaveLength(2);
});

it("saves and corrects a named Mail view with both stable accounts, intent and reply state", async () => {
  h.accounts.mockResolvedValue({ accounts: sources });
  h.params = { mailSearch: "from:billing" };
  h.saveView.mockImplementation(async ({ view, expectedRevision }) => ({
    revision: expectedRevision + 1,
    views: [view],
  }));
  render(wrap(<InboxRoute />));
  await screen.findByText(/Results for/);
  clickButton("Search filters");
  clickButton("Message intent, Any");
  fireEvent.click(screen.getByRole("radio", { name: "Receipt" }));
  clickButton("Reply state, Any");
  fireEvent.click(screen.getByRole("radio", { name: "Needs a reply" }));
  clickButton("Saved views");
  fireEvent.change(await screen.findByLabelText("View name"), { target: { value: "Invoices" } });
  clickButton("Save view");
  const saved = {
    ...savedView,
    id: expect.any(String),
    query: "from:billing intent:receipt reply:needed",
  };
  expect(h.saveView).toHaveBeenCalledExactlyOnceWith({ expectedRevision: 0, view: saved });
  await screen.findByRole("button", { name: "Edit Invoices" });
  clickButton("Edit Invoices");
  fireEvent.change(screen.getByLabelText("Filename"), { target: { value: "invoice.pdf" } });
  clickButton("Update view");
  expect(h.saveView).toHaveBeenLastCalledWith({
    expectedRevision: 1,
    view: {
      ...saved,
      id: h.saveView.mock.calls[0]?.[0].view.id,
      query: "from:billing filename:invoice.pdf intent:receipt reply:needed",
    },
  });
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(2));
  const undo = h.toast.success.mock.calls[1][1];
  expect(undo.duration).toBe(10000);
  await act(async () => {
    undo.action.onClick();
    undo.action.onClick();
  });
  expect(h.saveView).toHaveBeenCalledTimes(3);
  expect(h.saveView).toHaveBeenLastCalledWith({
    expectedRevision: 2,
    view: h.saveView.mock.calls[0][0].view,
  });
  h.epoch++;
  h.toast.success.mock.calls[0][1].action.onClick();
  expect(h.saveView).toHaveBeenCalledTimes(3);
});

it("opens reply:waiting through a saved two-inbox view in the sorted Inbox", async () => {
  h.accounts.mockResolvedValue({ accounts: sources });
  h.views.mockResolvedValue({
    revision: 1,
    views: [{ ...savedView, name: "Replies", query: "reply:waiting" }],
  });
  h.summaries.mockImplementation(async ({ query }) =>
    query === "reply:waiting"
      ? [summary("waiting", { accountId: inboxIds[0], subject: "Waiting on an answer" })]
      : [],
  );
  const renderInbox = () =>
    wrap(
      <InboxControls.Provider
        value={{ title: "All inboxes", heading: "All inboxes", accountIds: undefined }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    );
  const view = render(renderInbox());
  // Without a query the filters wait in the list's options menu.
  fireEvent.click(await screen.findByRole("button", { name: "Inbox options" }));
  clickButton("Search filters");
  clickButton("Saved views");
  fireEvent.click(await screen.findByRole("button", { name: "Open Replies" }));
  h.params = { mailSearch: expectPrivateSearch("reply:waiting") };
  view.rerender(renderInbox());
  expect(await screen.findByText("Waiting on an answer")).toBeVisible();
  expect(h.summaries).toHaveBeenLastCalledWith({
    mailboxRole: "inbox",
    rules: "sorted",
    query: "reply:waiting",
    accountIds: inboxIds,
    limit: MAIL_PAGE_SIZE,
  });
});

it("narrows a saved two-inbox view to this folder while checking both inboxes", async () => {
  const rows = sources.map((row, index) => ({ ...row, mailboxes: [{ id: `folder-${index}` }] }));
  h.accounts.mockResolvedValue({ accounts: rows });
  h.views.mockResolvedValue({ revision: 1, views: [savedView] });
  h.summaries.mockImplementation(async ({ query }) =>
    query
      ? [
          summary("one", { accountId: inboxIds[0], subject: "Invoice in A" }),
          summary("two", { accountId: inboxIds[1], subject: "Invoice in B" }),
        ]
      : [],
  );
  const folder = () =>
    wrap(
      <MailThreadList
        scope={{
          kind: "mailbox",
          mailboxId: "folder-0",
          title: "Invoices folder",
          account: "Work",
        }}
        onBack={() => {}}
      />,
    );
  const view = render(folder());
  fireEvent.click(await screen.findByRole("button", { name: "Search filters" }));
  clickButton("Saved views");
  const open = await screen.findByRole("button", { name: "Open Invoices" });
  expect(open).toBeEnabled();
  fireEvent.click(open);
  h.params = { mailSearch: expectPrivateSearch(savedView.query) };
  view.rerender(folder());
  expect(await screen.findByText("Invoice in A")).toBeVisible();
  expect(screen.queryByText("Invoice in B")).toBeNull();
  expect(h.summaries).toHaveBeenLastCalledWith(
    expect.objectContaining({
      query: savedView.query,
      mailboxId: "folder-0",
      accountIds: [inboxIds[0]],
    }),
  );
  h.summaries.mockClear();
  for (const unavailable of [
    [rows[1]],
    [rows[0], { ...rows[1], health: { state: "reconnect" } }],
  ]) {
    act(() => client.setQueryData(["mail", h.owner, "accounts"], unavailable));
    expect(await screen.findByText(/A selected inbox is unavailable/)).toBeVisible();
    expect(screen.queryByText("Invoice in A")).toBeNull();
    expect(screen.queryByText("Invoice in B")).toBeNull();
    expect(h.summaries).not.toHaveBeenCalled();
  }
  clickButton("Search filters");
  clickButton("Saved views");
  expect(await screen.findByRole("button", { name: "Open Invoices" })).toBeDisabled();
});

it("restores a private saved Mail view across pages, pins both inboxes and stops on revoked access", async () => {
  h.accounts.mockResolvedValue({ accounts: sources });
  h.views.mockResolvedValue({ revision: 3, views: [savedView] });
  h.summaries.mockImplementation(async ({ query, beforeId }) =>
    !query
      ? []
      : beforeId
        ? [summary("older", { accountId: inboxIds[1], subject: "Earlier invoice" })]
        : Array.from({ length: MAIL_PAGE_SIZE }, (_, i) =>
            summary(String(i), { accountId: inboxIds[0], subject: `Receipt ${i}` }),
          ),
  );
  const view = render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: "Search filters" });
  clickButton("Search filters");
  clickButton("Saved views");
  fireEvent.click(await screen.findByRole("button", { name: "Open Invoices" }));
  h.params = { mailSearch: expectPrivateSearch(savedView.query) };
  view.rerender(wrap(<InboxRoute />));
  await screen.findByText("Receipt 49");
  act(() => client.setQueryData(["mail", h.owner, "accounts"], [...sources, accounts[1]]));
  await act(async () => h.endReached?.());
  expect(await screen.findByText("Earlier invoice")).toBeVisible();
  expect(h.summaries).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: savedView.query, accountIds: inboxIds, beforeId: "49" }),
  );
  clickButton("Search filters");
  fireEvent.change(screen.getByLabelText("Keywords"), { target: { value: "April" } });
  clickButton("Apply");
  const query = `April ${savedView.query}`;
  h.params = { mailSearch: expectPrivateSearch(query) };
  view.rerender(wrap(<InboxRoute />));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenLastCalledWith(
      expect.objectContaining({ query, accountIds: inboxIds }),
    ),
  );
  act(() =>
    client.setQueryData(
      ["mail", h.owner, "accounts"],
      [sources[0], { ...sources[1], capabilities: { read: "reconnect" } }],
    ),
  );
  expect(await screen.findByText(/A selected inbox is unavailable/)).toBeVisible();
  expect(screen.queryByText("Earlier invoice")).toBeNull();
  clickButton("Search filters");
  clickButton("Saved views");
  expect(await screen.findByRole("button", { name: "Open Invoices" })).toBeDisabled();
});

it("keeps Mail search filters, the visible conversation and selection across paging and partial sync", async () => {
  const accountId = "f1000000-0000-4000-8000-0000000000c2";
  const selected = { ...accounts[1], accountId, historyCoverage: "partial" };
  h.accounts.mockResolvedValue({ accounts: [selected] });
  const first = Array.from({ length: MAIL_PAGE_SIZE }, (_, index) =>
    summary(`receipt-${index}`, { accountId, subject: `Receipt ${index}` }),
  );
  h.summaries
    .mockResolvedValueOnce(first)
    .mockResolvedValueOnce([
      summary("receipt-49", { accountId, subject: "Stale duplicate" }),
      summary("older", { accountId, subject: "Older invoice" }),
    ]);
  const query = `invoice filename:older.pdf account:${accountId}`;
  h.params = { mailSearch: query };
  const page = (title: string) =>
    wrap(
      <InboxControls.Provider value={{ accountIds: [accountId], title, heading: title }}>
        <InboxRoute />
      </InboxControls.Provider>,
    );
  const view = render(page("Work"));
  const original = await screen.findByText("Receipt 49");
  expect(screen.getByText("Results cover synced mail only.")).toBeVisible();
  hold(/^Maya Chen\. Receipt 49/);
  await act(async () => h.endReached?.());
  expect(await screen.findByText("Older invoice")).toBeVisible();
  expect(screen.getByText("Receipt 49")).toBe(original);
  expect(screen.getByText("1 selected")).toBeVisible();
  expect(h.summaries).toHaveBeenLastCalledWith(
    expect.objectContaining({
      accountIds: [accountId],
      beforeId: "receipt-49",
      query,
    }),
  );
  act(() => {
    client.setQueryData(
      ["mail", h.owner, "accounts"],
      [{ ...selected, label: "Office", historyCoverage: "traversed" }],
    );
  });
  view.rerender(page("Office"));
  await waitFor(() => expect(screen.queryByText("Results cover synced mail only.")).toBeNull());
  expect(screen.getByText("1 selected")).toBeVisible();
  expect(screen.getByText("Receipt 49")).toBe(original);
  expect(h.summaries).toHaveBeenCalledTimes(2);
});

it("drops the previous Mail search results immediately on an account filter switch", async () => {
  h.params = { mailSearch: "invoice account:work" };
  h.summaries
    .mockResolvedValueOnce([summary("office", { accountId: "work", subject: "Office invoice" })])
    .mockResolvedValueOnce([summary("home", { subject: "Home invoice" })]);
  const view = render(wrap(<InboxRoute />));
  expect(await screen.findByText("Office invoice")).toBeVisible();
  h.params = { mailSearch: "invoice account:personal" };
  view.rerender(wrap(<InboxRoute />));
  expect(screen.queryByText("Office invoice")).toBeNull();
  expect(await screen.findByText("Home invoice")).toBeVisible();
  expect(h.summaries).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: "invoice account:personal" }),
  );
});

it("hides a cached native reader and stale rows when the selected inbox changes", async () => {
  const page = (account: string) =>
    wrap(
      <InboxControls.Provider value={{ accountIds: [account], title: account, heading: account }}>
        <InboxRoute />
      </InboxControls.Provider>,
    );
  h.summaries.mockResolvedValue([summary("one")]);
  const view = render(page("personal"));
  fireEvent.click(await screen.findByRole("button", { name: /^Maya Chen\. Board packet/ }));
  expect(await screen.findByText("Please review before Thursday.")).toBeVisible();
  view.rerender(page("work"));
  expect(screen.queryByText("Please review before Thursday.")).toBeNull();
  expect(await screen.findByText("Nothing needs you")).toBeVisible();
  expect(screen.queryByText("Board packet")).toBeNull();
});

it("does not retarget a typed Mail account when its label is reused", async () => {
  const accountId = "f1000000-0000-4000-8000-0000000000c2";
  h.params = { mailSearch: "invoice account:Work" };
  h.accounts.mockResolvedValue({ accounts: [{ ...accounts[1], accountId }] });
  h.summaries.mockResolvedValue([summary("invoice", { accountId, subject: "Work invoice" })]);
  render(wrap(<InboxRoute />));
  expect(await screen.findByText("Work invoice")).toBeVisible();
  expect(h.summaries).toHaveBeenCalledWith(
    expect.objectContaining({ query: `invoice account:${accountId}` }),
  );
  act(() => {
    client.setQueryData(["mail", h.owner, "accounts"], [{ ...accounts[0], label: "Work" }]);
  });
  expect(
    await screen.findByText(
      "The search account is unavailable. Choose another account in Search filters.",
    ),
  ).toBeVisible();
  expect(screen.queryByText("Work invoice")).toBeNull();
  expect(screen.queryByText(new RegExp(accountId))).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Search filters" }));
  expect(screen.getByLabelText("Keywords")).toHaveValue("invoice");
  expect(screen.getByLabelText("Account")).toHaveValue("Unavailable account");
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
  expect(h.summaries).toHaveBeenCalledTimes(1);
});

it("offers Load more only after a page fails, and retries it with one toast", async () => {
  const first = Array.from({ length: MAIL_PAGE_SIZE }, (_, index) => summary(`thread-${index}`));
  h.summaries
    .mockResolvedValueOnce(first)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce([summary("older", { subject: "Older", starred: true })]);
  render(wrap(<InboxRoute />));
  await screen.findAllByRole("button", { name: /Maya Chen/ });

  act(() => h.endReached?.());

  const more = await screen.findByRole("button", { name: "Load more messages" });
  // The rows already read stay, and a failed page is not retried by scrolling alone.
  expect(screen.getAllByRole("button", { name: /Maya Chen/ })).toHaveLength(MAIL_PAGE_SIZE);
  expect(h.toast.error).not.toHaveBeenCalled();
  act(() => h.endReached?.());
  expect(h.summaries).toHaveBeenCalledTimes(2);

  fireEvent.click(more);

  expect(
    await screen.findByRole("button", { name: /^Starred\. Maya Chen\. Older\./ }),
  ).toBeTruthy();
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Loading mail…", {
    id: "mail-read-retry",
  });
  expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Mail loaded", {
    id: "mail-read-retry",
  });
  expect(screen.queryByRole("button", { name: "Load more messages" })).toBeNull();
});

it("tells an empty inbox, an unconnected account and a failed read apart", async () => {
  h.summaries.mockResolvedValue([]);
  const view = render(wrap(<InboxRoute />));
  expect(await screen.findByText("Nothing needs you")).toBeTruthy();

  view.unmount();
  client.clear();
  h.accounts.mockResolvedValue({ accounts: [] });
  render(wrap(<InboxRoute />));
  expect(await screen.findByText("Your inbox starts here")).toBeTruthy();
  expect(screen.getByText("Connect a mailbox in Settings to see your messages.")).toBeTruthy();

  cleanup();
  client.clear();
  h.summaries.mockRejectedValueOnce(new Error("offline"));
  h.summaries.mockResolvedValueOnce([summary("one")]);
  render(wrap(<InboxRoute />));
  expect(await screen.findByText("Mail isn’t available")).toBeTruthy();
  expect(screen.queryByText("Nothing needs you")).toBeNull();
  expect(h.toast.error).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: /Maya Chen/ })).toBeTruthy();
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Loading mail…", {
    id: "mail-read-retry",
  });
  expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Mail loaded", {
    id: "mail-read-retry",
  });
});

it("searches on the server after a pause and keeps results apart from the inbox", async () => {
  h.accounts.mockResolvedValue({
    accounts: accounts.map((row) => ({ ...row, historyCoverage: "traversed" })),
  });
  const view = render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: /Unread. Maya Chen/ });
  h.summaries.mockResolvedValue([summary("match", { subject: "Venue contract" })]);

  h.params = { mailSearch: "  venue " };
  view.rerender(wrap(<InboxRoute />));
  expect(screen.getByRole("progressbar")).toBeTruthy();
  // The indicator stays through the server read, not only the typing pause.
  let finish: (rows: MailThreadSummary[]) => void = () => {};
  h.summaries.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  expect(screen.getAllByRole("progressbar")).toHaveLength(1);
  expect(screen.getByRole("progressbar", { name: "Searching mail" })).toBeTruthy();
  expect(screen.queryByText("No matching messages")).toBeNull();
  finish([summary("match", { subject: "Venue contract" })]);

  expect(await screen.findByText("Venue contract")).toBeTruthy();
  expect(screen.getByText("Results for “venue”")).toBeTruthy();
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.queryByText("Board packet · 2")).toBeNull();
  expect(h.summaries).toHaveBeenLastCalledWith({
    mailboxRole: "inbox",
    limit: MAIL_PAGE_SIZE,
    query: "venue",
  });
  expect(h.summaries).toHaveBeenCalledTimes(2);

  h.summaries.mockResolvedValue([]);
  h.params = { mailSearch: "nothing" };
  view.rerender(wrap(<InboxRoute />));
  expect(await screen.findByText("No matching messages")).toBeTruthy();
  expect(screen.queryByText("Nothing needs you")).toBeNull();

  // Clearing the search returns to the inbox pages already read.
  h.params = {};
  view.rerender(wrap(<InboxRoute />));
  expect(await screen.findByText("Board packet · 2")).toBeTruthy();
  expect(screen.queryByText(/Results for/)).toBeNull();
});

function expectPrivateSearch(expected: string) {
  const token = h.setParams.mock.calls.at(-1)?.[0]?.mailSearch;
  expect(token).toMatch(/^~mail-search-/u);
  expect(token).not.toContain(expected);
  expect(readMailSearch(client, h.owner, h.epoch, token)).toBe(expected);
  expect(readMailSearch(client, "another-owner", h.epoch, token)).toBeUndefined();
  expect(readMailSearch(client, h.owner, h.epoch + 1, token)).toBeUndefined();
  return token as string;
}

it("keeps a private Mail search while reading and expires it after leaving", () => {
  vi.useFakeTimers();
  const view = renderHook(() => usePrivateMailSearch(h.owner, h.epoch), {
    wrapper: ({ children }) => wrap(children),
  });
  const first = view.result.current.save("from:ada");
  act(() => {
    vi.advanceTimersByTime(31 * 60_000);
  });
  expect(view.result.current.read(first)).toBe("from:ada");
  clearInboxSearch(client, h.owner, h.epoch);
  expect(view.result.current.read(first)).toBeUndefined();
  const second = view.result.current.save("filename:plan.pdf");
  view.unmount();
  expect(readMailSearch(client, h.owner, h.epoch, second)).toBe("filename:plan.pdf");
  act(() => {
    vi.advanceTimersByTime(31 * 60_000);
  });
  expect(readMailSearch(client, h.owner, h.epoch, second)).toBeUndefined();
});

it("never debounces a private Mail search into a different inbox", async () => {
  const page = (account: string) =>
    wrap(
      <InboxControls.Provider value={{ accountIds: [account], title: account, heading: account }}>
        <InboxRoute />
      </InboxControls.Provider>,
    );
  h.params = { mailSearch: "from:ada" };
  const view = render(page("work"));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith(
      expect.objectContaining({ query: "from:ada", accountIds: ["work"] }),
    ),
  );
  h.summaries.mockClear();
  h.params = {};
  view.rerender(page("personal"));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith(expect.objectContaining({ accountIds: ["personal"] })),
  );
  expect(h.summaries).not.toHaveBeenCalledWith(expect.objectContaining({ query: "from:ada" }));
});

it("edits typed Mail search filters and previews the matching message without reading bodies", async () => {
  h.params = {
    mailSearch:
      'invoice from:ada filename:"April bill.pdf" after:2026-04-01 before:2026-05-01 has:attachment',
  };
  h.summaries.mockResolvedValue([
    summary("one", {
      match: {
        from: { name: "Ada Smith", address: "ada@example.test" },
        receivedAt: "2026-04-05T10:00:00.000Z",
        filename: "April bill.pdf",
      },
    }),
  ]);
  render(wrap(<InboxRoute />));
  expect(await screen.findByText(/Ada Smith.*April bill.pdf/)).toBeTruthy();
  expect(h.messages).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Search filters" }));
  expect(screen.getByLabelText("From")).toHaveValue("ada");
  expect(screen.getByLabelText("Filename")).toHaveValue("April bill.pdf");
  expect(screen.getByLabelText("On or after")).toHaveValue("2026-04-01");
  expect(screen.getByLabelText("Before")).toHaveValue("2026-05-01");
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "Ada Smith" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expectPrivateSearch(
    'invoice from:"Ada Smith" filename:"April bill.pdf" after:2026-04-01 before:2026-05-01 has:attachment',
  );
});

it.each(["partial", "unknown", undefined])(
  "distinguishes partial Mail history from a completed search (%s)",
  async (coverage) => {
    h.params = { mailSearch: "invoice" };
    h.summaries.mockResolvedValue([]);
    h.accounts.mockResolvedValue({
      accounts: [{ ...accounts[0], ...(coverage ? { historyCoverage: coverage } : {}) }],
    });
    render(wrap(<InboxRoute />));
    expect(await screen.findByText("No matches in synced mail")).toBeTruthy();
    expect(screen.queryByText("No matching messages")).toBeNull();
  },
);

it("requires a stable choice for a shared label in Mail search filters", async () => {
  h.params = { mailSearch: "account:Shared" };
  h.accounts.mockResolvedValue({ accounts: accounts.map((row) => ({ ...row, label: "Shared" })) });
  h.summaries.mockResolvedValue([]);
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Search filters" }));
  expect(await screen.findByText("Choose an account from the list.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "work@example.test" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expectPrivateSearch("account:work");
});

it("distinguishes identical addresses in Mail search filters and expires the saved search across sessions", async () => {
  h.accounts.mockResolvedValue({
    accounts: accounts.map((row, i) => ({
      ...row,
      accountId: `00000000-0000-4000-8000-00000000000${i}`,
      provider: "imap",
      label: "Shared",
      email: "same@example.test",
    })),
  });
  const view = render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Search filters" }));
  expect(
    await screen.findByRole("button", { name: "same@example.test · IMAP · …0000" }),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "same@example.test · IMAP · …0001" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  const expected = "account:00000000-0000-4000-8000-000000000001";
  const token = expectPrivateSearch(expected);
  h.params = { mailSearch: token };
  view.rerender(wrap(<InboxRoute />));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith(expect.objectContaining({ query: expected })),
  );
  h.summaries.mockClear();
  h.epoch++;
  view.rerender(wrap(<InboxRoute />));
  expect(await screen.findByText("Search expired. Enter your search again.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
  expect(h.setParams).toHaveBeenLastCalledWith({ mailSearch: "" });
  expect(h.summaries).not.toHaveBeenCalled();
});

it("clears duplicate Mail search filters without activating leftover keywords", async () => {
  h.params = { mailSearch: "account:work account:personal from:ada from:bob" };
  h.summaries.mockResolvedValue([]);
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Search filters" }));
  expect(screen.getByRole("button", { name: "Keywords, account:personal from:bob" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(screen.getByLabelText("Account")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expectPrivateSearch('keywords:"account:personal from:bob"');
});

it("displays a readable account in Mail search filters while applying a stable ID and literal keywords", async () => {
  const id = "f1000000-0000-4000-8000-0000000000c2";
  h.params = { mailSearch: `invoice account:${id}` };
  h.accounts.mockResolvedValue({
    accounts: accounts.map((row) => (row.accountId === "work" ? { ...row, accountId: id } : row)),
  });
  h.summaries.mockResolvedValue([]);
  render(wrap(<InboxRoute />));
  expect(await screen.findByText("Results for “invoice account:work@example.test”")).toBeTruthy();
  expect(h.summaries).toHaveBeenCalledWith(
    expect.objectContaining({ query: `invoice account:${id}` }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Search filters" }));
  expect(screen.getByLabelText("Account")).toHaveValue("work@example.test");
  fireEvent.change(screen.getByLabelText("Keywords"), {
    target: { value: "account:personal has:attachment" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expectPrivateSearch(`keywords:"account:personal has:attachment" account:${id}`);
});

it("limits Mail search filters and coverage to the selected inbox", async () => {
  h.params = { mailSearch: "invoice" };
  h.accounts.mockResolvedValue({
    accounts: accounts.map((account) => ({
      ...account,
      historyCoverage: account.accountId === "work" ? "traversed" : "partial",
    })),
  });
  h.summaries.mockResolvedValue([]);
  render(
    wrap(
      <InboxControls.Provider value={{ accountIds: ["work"], title: "Work", heading: "Work" }}>
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  expect(await screen.findByText("No matching messages")).toBeTruthy();
  expect(h.summaries).toHaveBeenCalledWith(
    expect.objectContaining({ query: "invoice", accountIds: ["work"] }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Search filters" }));
  expect(screen.queryByRole("button", { name: "me@example.test" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "work@example.test" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  expectPrivateSearch("invoice account:work");
});

it("opens a conversation, reads its messages on demand and discards them on close", async () => {
  h.update.mockImplementationOnce(async () => {
    h.summaries.mockResolvedValue([summary("one")]);
    return confirmedThread("one");
  });
  h.messages.mockResolvedValue([
    message("m1", {
      cc: [{ name: "Sam", address: "sam@example.test" }],
      attachments: [
        { id: "file", filename: "agenda.pdf", contentType: "application/pdf", size: 9 },
      ],
    }),
    message("m2", { bodyText: "", from: { name: null, address: "me@example.test" }, to: [] }),
  ]);
  render(wrap(<InboxRoute />));
  expect(screen.queryByRole("dialog")).toBeNull();

  fireEvent.click(await screen.findByRole("button", { name: /Unread. Maya Chen/ }));

  const reader = within(screen.getByRole("dialog"));
  expect(reader.getByRole("heading", { name: "Conversation" })).toBeTruthy();
  expect(reader.getByRole("heading", { name: "Board packet" })).toBeTruthy();
  expect(reader.getByRole("progressbar")).toBeTruthy();
  expect(await reader.findByText("Please review before Thursday.")).toBeTruthy();
  expect(h.messages).toHaveBeenCalledExactlyOnceWith("one", "rich");
  // Only the newest message is open; the one before it shows how it starts.
  expect(reader.getByText("This email has no text.")).toBeTruthy();
  expect(reader.queryByText(/To me@example\.test/)).toBeNull();
  fireEvent.click(reader.getByRole("button", { name: /Please review before Thursday/ }));
  expect(reader.getByText(/To me@example\.test/)).toBeTruthy();
  expect(reader.getByText(/Cc Sam/)).toBeTruthy();
  expect(reader.getByText("agenda.pdf")).toBeTruthy();
  expect(reader.getByText("This email has no text.")).toBeTruthy();
  expect(cached("messages")).toHaveLength(1);

  fireEvent.click(reader.getByRole("button", { name: "Close" }));

  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(cached("messages")).toHaveLength(0));
  // Only summaries stay cached, and none of them carries message text or recipients.
  expect(cached("summaries")).toHaveLength(1);
  expect(
    JSON.stringify(
      client
        .getQueryCache()
        .findAll()
        .map((query) => query.state.data),
    ),
  ).not.toMatch(/Please review|bodyText|sam@example/);

  fireEvent.click(await screen.findByRole("button", { name: /^Maya Chen/ }));
  await within(screen.getByRole("dialog")).findByText("Please review before Thursday.");
  expect(h.messages).toHaveBeenCalledTimes(2);
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
    unread: false,
  });
});

it("explains that message text needs a connection when a conversation cannot be read", async () => {
  h.messages.mockRejectedValueOnce(new Error("offline"));
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: /Unread. Maya Chen/ }));

  const reader = within(screen.getByRole("dialog"));
  expect(await reader.findByText("This conversation isn’t available")).toBeTruthy();
  expect(
    reader.getByText(
      "Message text is never stored on this iPhone, so reading it needs a connection.",
    ),
  ).toBeTruthy();
  expect(h.update).not.toHaveBeenCalled();
  // The summary stays readable while the body is unavailable.
  expect(reader.getByRole("heading", { name: "Board packet" })).toBeTruthy();

  h.messages.mockRejectedValueOnce(new Error("still offline"));
  fireEvent.click(reader.getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Couldn’t load mail.", {
      id: "mail-read-retry",
      action: { label: "Retry", onClick: expect.any(Function) },
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();

  fireEvent.click(reader.getByRole("button", { name: "Try again" }));
  expect(await reader.findByText("Please review before Thursday.")).toBeTruthy();
  expect(reader.queryByText("This conversation isn’t available")).toBeNull();
  expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Mail loaded", {
    id: "mail-read-retry",
  });
});

it("searches every inbox when typing over the mailbox list", async () => {
  const view = render(wrap(<MailboxesRoute />));
  await screen.findByRole("button", { name: "Inbox, 3 unread" });
  expect(h.summaries).not.toHaveBeenCalled();

  h.summaries.mockResolvedValue([summary("match", { subject: "Venue contract" })]);
  h.params = { mailSearch: "venue" };
  view.rerender(wrap(<MailboxesRoute />));

  expect(await screen.findByText("Venue contract")).toBeTruthy();
  expect(screen.getByText("Results for “venue”")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Mailboxes" })).toBeNull();
  expect(h.summaries).toHaveBeenCalledExactlyOnceWith({
    mailboxRole: "inbox",
    limit: MAIL_PAGE_SIZE,
    query: "venue",
  });

  // Going back clears the search, and clearing the search returns to the mailbox list.
  fireEvent.click(screen.getByRole("button", { name: "Back to mailboxes" }));
  expect(h.setParams).toHaveBeenLastCalledWith({ mailSearch: "" });
  h.params = {};
  view.rerender(wrap(<MailboxesRoute />));
  expect(screen.getByRole("heading", { name: "Mailboxes" })).toBeTruthy();
  expect(screen.queryByText("Venue contract")).toBeNull();
});

it("lists each account's mailboxes and switches between them", async () => {
  render(wrap(<MailboxesRoute />));

  expect(await screen.findByRole("heading", { name: "Personal · me@example.test" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Work · work@example.test" })).toBeTruthy();
  const rows = screen.getAllByRole("button").map((row) => row.textContent);
  expect(rows).toEqual([
    "Review lists",
    "All inboxes",
    "Snoozed",
    "Inbox3",
    "Sent",
    "Receipts",
    "Inbox",
  ]);
  // The unread count is part of the row's name; a mailbox with none is named plainly.
  expect(screen.getByRole("button", { name: "Inbox, 3 unread" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Inbox" })).toBeTruthy();
  expect(h.summaries).not.toHaveBeenCalled();

  h.summaries.mockResolvedValue([summary("sent", { subject: "Sent note" })]);
  fireEvent.click(screen.getByRole("button", { name: "Sent" }));

  expect(h.setParams).toHaveBeenLastCalledWith({ mailSearch: "" });
  expect(screen.getByRole("heading", { name: "Sent" })).toBeTruthy();
  expect(screen.getByText("Personal")).toBeTruthy();
  expect(await screen.findByText("Sent note")).toBeTruthy();
  expect(h.summaries).toHaveBeenLastCalledWith({
    mailboxId: "personal-sent",
    limit: MAIL_PAGE_SIZE,
  });

  // The way back is the shared link: the registry chevron and the parent's name, no typed glyph.
  const back = screen.getByRole("button", { name: "Back to mailboxes" });
  expect(back.textContent).toBe("Mailboxes");
  expect(within(back).getByTestId("icon-chevron")).toBeTruthy();
  fireEvent.click(back);
  expect(h.setParams).toHaveBeenCalledTimes(2);
  // Mailbox rows sit in the shared group, which owns their surface, seams and side padding.
  const row = screen.getByRole("button", { name: "Sent" });
  expect(row.closest('[data-testid="section-item"]')).not.toBeNull();
  expect(row.closest('[data-testid="form-group"]')).not.toBeNull();
  expect(screen.getByRole("heading", { name: "Mailboxes" })).toBeTruthy();

  h.summaries.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Receipts" }));
  expect(await screen.findByText("No messages in Receipts")).toBeTruthy();
  expect(h.summaries).toHaveBeenLastCalledWith({
    mailboxId: "personal-receipts",
    limit: MAIL_PAGE_SIZE,
  });

  fireEvent.click(screen.getByRole("button", { name: "Back to mailboxes" }));
  h.summaries.mockResolvedValue([summary("one")]);
  fireEvent.click(screen.getByRole("button", { name: "All inboxes" }));
  expect(await screen.findByRole("button", { name: /Maya Chen/ })).toBeTruthy();
  expect(h.summaries).toHaveBeenLastCalledWith({ mailboxRole: "inbox", limit: MAIL_PAGE_SIZE });
});

it("tells missing accounts, unsynced accounts and a failed mailbox read apart", async () => {
  h.accounts.mockResolvedValue({ accounts: [] });
  render(wrap(<MailboxesRoute />));
  expect(
    await screen.findByText("Connect a mailbox in Settings to see your messages."),
  ).toBeTruthy();

  cleanup();
  client.clear();
  h.accounts.mockResolvedValue({
    accounts: [
      { accountId: "new", label: "new@example.test", email: "new@example.test", mailboxes: [] },
    ],
  });
  render(wrap(<MailboxesRoute />));
  expect(await screen.findByText("No mailboxes have synced for this account yet.")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "new@example.test" })).toBeTruthy();

  cleanup();
  client.clear();
  h.accounts.mockRejectedValueOnce(new Error("offline"));
  h.accounts.mockResolvedValueOnce({ accounts });
  render(wrap(<MailboxesRoute />));
  expect(await screen.findByText("Mailboxes aren’t available")).toBeTruthy();
  expect(screen.queryByText("Connect a mailbox in Settings to see your messages.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("button", { name: "Receipts" })).toBeTruthy();
});

it("keeps one signed-in owner's mail out of another's and waits for an owner", async () => {
  const view = render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: /Unread. Maya Chen/ });

  h.owner = "other";
  h.summaries.mockResolvedValue([summary("theirs", { subject: "Their mail" })]);
  view.rerender(wrap(<InboxRoute />));
  expect(screen.queryByText("Board packet · 2")).toBeNull();
  expect(await screen.findByText("Their mail")).toBeTruthy();

  h.owner = undefined;
  h.summaries.mockClear();
  view.rerender(wrap(<InboxRoute />));
  expect(screen.queryByText("Their mail")).toBeNull();
  expect(h.summaries).not.toHaveBeenCalled();
});

it("revalidates stale mail when the tab regains focus or the app returns to the foreground", async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: /Unread. Maya Chen/ });
  const refetch = vi.spyOn(client, "refetchQueries");

  const blur = h.focus?.();
  h.foreground?.("background");
  expect(refetch).toHaveBeenCalledTimes(1);
  h.foreground?.("active");
  expect(refetch).toHaveBeenCalledTimes(2);
  expect(refetch).toHaveBeenLastCalledWith({
    queryKey: ["mail", "owner"],
    type: "active",
    stale: true,
  });
  blur?.();
});

it("refreshes on pull and reports a failed refresh once with Sonner, never inline", async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", { name: /Unread. Maya Chen/ });
  h.summaries.mockResolvedValue([summary("fresh", { subject: "Fresh mail" })]);

  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  expect(await screen.findByText("Fresh mail")).toBeTruthy();
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();

  h.summaries.mockRejectedValue(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Refresh list" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn’t refresh. Pull down to try again.",
    ),
  );
  expect(h.toast.loading).not.toHaveBeenCalled();
  // The last good list stays; no failure copy is rendered beside it.
  expect(screen.getByText("Fresh mail")).toBeTruthy();
  expect(screen.queryByText(/isn’t available|Couldn’t/)).toBeNull();
});

// What the API returns for a confirmed change: the full thread, body and recipients included.
const confirmedThread = (id: string, patch: Partial<MailThread> = {}): MailThread => ({
  ...summary(id),
  bodyText: "Please review before Thursday.",
  remoteThreadId: "provider-thread",
  to: [{ name: null, address: "me@example.test" }],
  updatedAt: "2026-11-09T12:05:00.000Z",
  ...patch,
});
const rejection = (status: number, details?: unknown) =>
  new ApiClientError({ code: "rejected", message: "Rejected", status, details });
const unreadRow = { name: /^Unread\. Maya Chen/ };
const readRow = { name: /^Maya Chen/ };
const choose = (menu: string, action: string) => {
  fireEvent.click(screen.getByRole("button", { name: menu }));
  fireEvent.click(screen.getByRole("button", { name: action }));
};
const noInlineResult = () =>
  expect(
    screen.queryByText(/Marked as|Marking as|archived|Archiving|Couldn’t|no longer available/),
  ).toBeNull();

it("stars a conversation directly without opening it and restores a refused unstar", async () => {
  h.summaries.mockResolvedValue([summary("one", { snippet: "You &amp; me" })]);
  h.update.mockResolvedValueOnce(confirmedThread("one", { starred: true }));
  render(wrap(<InboxRoute />));
  expect(await screen.findByText("You & me")).toBeTruthy();
  h.summaries.mockRejectedValue(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Star Board packet" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Conversation starred", expect.anything()),
  );
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
    starred: true,
  });
  h.update.mockRejectedValueOnce(rejection(409));
  fireEvent.click(screen.getByRole("button", { name: "Remove star from Board packet" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("button", { name: "Remove star from Board packet" })).toBeTruthy();
  expect(h.messages).not.toHaveBeenCalled();
});

it("offers a retry when a star is rate limited and retries the same change", async () => {
  h.summaries.mockResolvedValue([summary("one")]);
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", readRow);
  h.update.mockRejectedValueOnce(rejection(429));
  fireEvent.click(screen.getByRole("button", { name: "Star Board packet" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  const [, options] = h.toast.error.mock.calls[0];
  expect(options.action.label).toBe("Retry");
  expect(screen.getByRole("button", { name: "Star Board packet" })).toBeTruthy();
  h.update.mockResolvedValueOnce(confirmedThread("one", { starred: true }));
  await act(async () => options.action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Conversation starred", expect.anything()),
  );
  expect(h.update).toHaveBeenCalledTimes(2);
  expect(h.update).toHaveBeenLastCalledWith("one", {
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
    starred: true,
  });
});

it("reports a read receipt that did not reach the server when a conversation is opened", async () => {
  h.update.mockRejectedValueOnce(new Error("offline"));
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", unreadRow));
  await screen.findByText("Please review before Thursday.");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(h.update).toHaveBeenCalledWith("one", expect.objectContaining({ unread: false }));
});

it("closes the reader and removes an unstarred conversation from the Starred list", async () => {
  h.summaries.mockResolvedValueOnce([summary("one", { starred: true })]);
  h.update.mockResolvedValueOnce(confirmedThread("one"));
  render(wrap(<MailThreadList scope={{ kind: "starred" }} />));
  fireEvent.click(await screen.findByRole("button", { name: /^Starred\. Maya Chen/ }));
  await screen.findByText("Please review before Thursday.");
  h.summaries.mockRejectedValue(new Error("offline"));
  choose("Conversation actions", "Remove star");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Star removed", expect.anything()),
  );
  expect(screen.queryByText("Please review before Thursday.")).toBeNull();
  expect(screen.queryByText("Board packet")).toBeNull();
  expect(h.update).toHaveBeenCalledWith("one", {
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
    starred: false,
  });
});

it("marks a conversation read from the list once the API confirms it", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  let confirm: (thread: MailThread) => void = () => {};
  h.update.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Mark as read");
  // The row reads as read at once, and takes no second change while this one is in flight.
  expect(await screen.findByRole("button", readRow)).toBeTruthy();
  expect(screen.queryByRole("button", unreadRow)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Actions for Board packet" }));
  expect(screen.getByRole("button", { name: "Mark as unread" })).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Archive" })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Marking as read…");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    unread: false,
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });

  h.summaries.mockResolvedValue([summary("one", { updatedAt: "2026-11-09T12:05:00.000Z" })]);
  await act(async () => confirm(confirmedThread("one")));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Marked as read", { id: "toast-1" }),
  );
  expect(h.toast.error).not.toHaveBeenCalled();
  // Unread counts and the list are read again, and the cached list stays body-free.
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(h.accounts).toHaveBeenCalledTimes(2));
  expect(JSON.stringify(cached("summaries").map((query) => query.state.data))).not.toMatch(
    /bodyText|remoteThreadId|me@example\.test/,
  );
  expect(screen.getByRole("button", readRow)).toBeTruthy();
  noInlineResult();

  // The next change is guarded by the revision the API returned.
  h.update.mockResolvedValueOnce(confirmedThread("one", { unread: true }));
  choose("Actions for Board packet", "Mark as unread");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Marked as unread", { id: "toast-1" }),
  );
  expect(h.update).toHaveBeenLastCalledWith("one", {
    unread: true,
    expectedUpdatedAt: "2026-11-09T12:05:00.000Z",
  });
});

it("keeps the confirmed state when the read after it fails", async () => {
  h.update.mockResolvedValueOnce(confirmedThread("one"));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  h.summaries.mockRejectedValue(new Error("offline"));

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  expect(screen.getByRole("button", readRow)).toBeTruthy();
  expect(h.toast.success).toHaveBeenCalledTimes(1);
  // A failed refresh after a confirmed write never says the write failed.
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("archives from the list and offers one Undo that moves the conversation back", async () => {
  h.toast.loading.mockReturnValueOnce("archive-toast").mockReturnValueOnce("undo-toast");
  let confirm: (thread: MailThread) => void = () => {};
  h.update.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Archive");
  // The conversation leaves the inbox while the provider is asked; nothing is claimed yet.
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());
  expect(screen.getByRole("button", { name: /billing@example\.test/ })).toBeTruthy();
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Archiving conversation…");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    mailboxIds: [],
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });

  h.summaries.mockResolvedValue([summary("two")]);
  await act(async () => confirm(confirmedThread("one", { mailboxIds: [], unread: true })));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  const [title, options] = h.toast.success.mock.calls[0];
  expect(title).toBe("Conversation archived");
  expect(options).toMatchObject({ id: "archive-toast", duration: 10_000 });
  expect(options.action.label).toBe("Undo");
  expect(screen.queryByRole("button", unreadRow)).toBeNull();
  noInlineResult();

  // Undo restores the mailboxes it had, against the revision the archive returned.
  h.update.mockResolvedValueOnce(confirmedThread("one", { updatedAt: "2026-11-09T12:06:00.000Z" }));
  h.summaries.mockResolvedValue([summary("one", { unread: true }), summary("two")]);
  await act(async () => {
    options.action.onClick();
    options.action.onClick();
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Conversation moved back to Inbox", {
      id: "undo-toast",
    }),
  );
  expect(h.toast.loading).toHaveBeenLastCalledWith("Moving back to Inbox…");
  expect(h.update).toHaveBeenCalledTimes(2);
  expect(h.update).toHaveBeenLastCalledWith("one", {
    mailboxIds: ["personal-inbox"],
    expectedUpdatedAt: "2026-11-09T12:05:00.000Z",
  });
  expect(await screen.findByRole("button", unreadRow)).toBeTruthy();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it.each([
  [404, "This conversation is no longer available."],
  [409, "Couldn’t archive the conversation because it changed. Review it and try again."],
  [422, "Couldn’t archive the conversation. It was not changed."],
])("puts an archived conversation back when the API rejects it with %i", async (status, text) => {
  h.toast.loading.mockReturnValue("toast-1");
  let reject: (error: unknown) => void = () => {};
  h.update.mockReturnValueOnce(new Promise((_, fail) => (reject = fail)));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Archive");
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());
  await act(async () => reject(rejection(status)));

  // Back in the list, unchanged, with one toast and no result copy on the page.
  expect(await screen.findByRole("button", unreadRow)).toBeTruthy();
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(text, { id: "toast-1" });
  expect(h.toast.success).not.toHaveBeenCalled();
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  noInlineResult();
});

it.each([
  ["a lost connection", () => new TypeError("Network request failed")],
  ["a server fault", () => rejection(503)],
  ["a timeout", () => rejection(408)],
  ["a provider change nohmi could not record", () => rejection(503, { partialEffect: true })],
  ["a conflict after the provider changed", () => rejection(409, { partialEffect: true })],
])("never assumes the outcome of an archive after %s", async (_name, fault) => {
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockRejectedValueOnce(fault());
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  // The fresh read is the authority: here the provider did archive it.
  h.summaries.mockResolvedValue([summary("two")]);

  choose("Actions for Board packet", "Archive");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn’t confirm the conversation was archived. It may have changed in your mailbox; check it once Mail refreshes before trying again.",
      { id: "toast-1" },
    ),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.update).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(h.accounts).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());
  noInlineResult();
});

it("restores the unread state when marking read is rejected or unconfirmed", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockRejectedValueOnce(rejection(409)).mockRejectedValueOnce(new Error("offline"));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn’t mark the conversation as read because it changed. Review it and try again.",
      { id: "toast-1" },
    ),
  );
  expect(screen.getByRole("button", unreadRow)).toBeTruthy();

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith(
      "Couldn’t confirm the conversation was marked as read. It may have changed in your mailbox; check it once Mail refreshes before trying again.",
      { id: "toast-1" },
    ),
  );
  expect(screen.getByRole("button", unreadRow)).toBeTruthy();
  expect(h.toast.success).not.toHaveBeenCalled();
  noInlineResult();
});

it("marks unread and archives from the open conversation", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockResolvedValueOnce(confirmedThread("two", { unread: true }));
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: /billing@example\.test/ }));
  const reader = await screen.findByRole("dialog");
  await within(reader).findByText("Please review before Thursday.");
  h.summaries.mockResolvedValue([
    summary("two", {
      from: { name: null, address: "billing@example.test" },
      unread: true,
      updatedAt: "2026-11-09T12:05:00.000Z",
    }),
  ]);

  fireEvent.click(within(reader).getByRole("button", { name: "Conversation actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Mark as unread" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Marked as unread", { id: "toast-1" }),
  );
  expect(h.update).toHaveBeenCalledExactlyOnceWith("two", {
    unread: true,
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });
  // The conversation stays open and now offers the opposite change.
  expect(within(reader).getByText("Please review before Thursday.")).toBeTruthy();
  fireEvent.click(within(reader).getByRole("button", { name: "Conversation actions" }));
  expect(screen.getByRole("button", { name: "Mark as read" })).toBeTruthy();

  // Archiving closes the conversation at once; a rejection puts it back in the list.
  h.update.mockRejectedValueOnce(rejection(422));
  fireEvent.click(screen.getByRole("button", { name: "Archive" }));
  await waitFor(() => expect(screen.queryByText("Please review before Thursday.")).toBeNull());
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn’t archive the conversation. It was not changed.",
      { id: "toast-1" },
    ),
  );
  expect(h.update).toHaveBeenLastCalledWith("two", {
    mailboxIds: [],
    expectedUpdatedAt: "2026-11-09T12:05:00.000Z",
  });
  expect(await screen.findByRole("button", { name: /billing@example\.test/ })).toBeTruthy();
  noInlineResult();
});

it("keeps Forward in reach when there is no address to reply from", async () => {
  h.accounts.mockResolvedValue({
    accounts: accounts.map((account) => ({ ...account, email: null })),
  });
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: /Maya Chen.*Board packet/ }));
  const sheet = await screen.findByRole("dialog");
  expect(await within(sheet).findByRole("button", { name: "Forward" })).toBeTruthy();
  expect(within(sheet).getByRole("button", { name: "Got it" })).toBeTruthy();
  expect(within(sheet).queryByRole("button", { name: "Reply" })).toBeNull();
});

it("offers Archive only for a conversation that is in an inbox", async () => {
  h.summaries.mockResolvedValue([
    summary("filed", { mailboxIds: ["personal-receipts"], subject: "Receipt" }),
  ]);
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", readRow);

  fireEvent.click(screen.getByRole("button", { name: "Actions for Receipt" }));
  expect(screen.getByRole("button", { name: "Mark as unread" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Snooze" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Archive" })).toBeNull();
});

it("opens the next conversation on Got it and closes after the last one", async () => {
  h.messages.mockImplementation(async (id: string) => [message(id, { bodyText: `Text ${id}` })]);
  h.update.mockImplementation(async (id: string) => confirmedThread(id, { mailboxIds: [] }));
  h.summaries.mockResolvedValue([summary("one"), summary("two", { subject: "Budget" })]);
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: /Maya Chen.*Board packet/ }));
  const sheet = await screen.findByRole("dialog");
  await within(sheet).findByText("Text one");
  fireEvent.click(await within(sheet).findByRole("button", { name: "Got it" }));

  // The same sheet stays up and shows the next conversation.
  expect(await screen.findByText("Text two")).toBeTruthy();
  expect(screen.getByRole("dialog")).toBe(sheet);
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    mailboxIds: [],
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.success.mock.calls[0]?.[1].action.label).toBe("Undo");
  noInlineResult();

  fireEvent.click(await within(sheet).findByRole("button", { name: "Got it" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(h.update).toHaveBeenCalledTimes(2);
});

describe("Not expecting a reply", () => {
  const mine = (id: string) =>
    message(id, { bodyText: "Any news?", from: { name: null, address: "Me@example.test" } });
  beforeEach(() => {
    h.clear.mockReset().mockResolvedValue({ cleared: true });
    h.messages.mockResolvedValue([mine("m1")]);
  });
  const sent = summary("sent", { mailboxIds: ["personal-sent"] });

  it("takes sent mail off Waiting on, with one Undo that puts it back", async () => {
    const close = vi.fn();
    render(wrap(<MailReader thread={sent} compose close={close} />));
    fireEvent.click(await screen.findByRole("button", { name: "Not expecting a reply" }));
    expect(close).toHaveBeenCalledOnce();
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
    expect(h.clear).toHaveBeenCalledExactlyOnceWith("sent", true, "2026-11-09T12:00:00.000Z");
    expect(h.update).not.toHaveBeenCalled();
    const [title, options] = h.toast.success.mock.calls[0];
    expect(title).toBe("Not waiting on a reply");
    expect(screen.queryByText(title)).toBeNull();
    await act(async () => {
      options.action.onClick();
      options.action.onClick();
    });
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenLastCalledWith("Back on Waiting on", { id: "toast-1" }),
    );
    expect(h.clear.mock.calls).toEqual([
      ["sent", true, "2026-11-09T12:00:00.000Z"],
      ["sent", false],
    ]);
  });

  it.each([
    ["nothing changed when it is refused", () => rejection(422), "Nothing changed. Try again."],
    [
      "it is unsure when the answer is lost",
      () => new Error("offline"),
      "nohmi couldn’t confirm it. Check Waiting on once Mail refreshes.",
    ],
  ])("says %s", async (_name, fault, description) => {
    h.clear.mockRejectedValue(fault());
    render(wrap(<MailReader thread={sent} compose close={vi.fn()} />));
    fireEvent.click(await screen.findByRole("button", { name: "Not expecting a reply" }));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledExactlyOnceWith("Couldn’t take it off Waiting on", {
        description,
      }),
    );
    expect(h.toast.success).not.toHaveBeenCalled();
    expect(screen.queryByText(/Couldn’t/)).toBeNull();
  });

  it("is only offered when the person wrote last", async () => {
    h.messages.mockResolvedValue([mine("m1"), message("m2")]);
    render(wrap(<MailReader thread={sent} compose close={vi.fn()} />));
    await screen.findByText("Please review before Thursday.");
    expect(screen.queryByRole("button", { name: "Not expecting a reply" })).toBeNull();
  });
});

it("shows the file, and nothing in place of the text, when an email holds only a file", async () => {
  const blank = '<div dir="ltr"><br></div>';
  const attachments = [
    { id: "file", filename: "form.pdf", contentType: "application/pdf", size: 2048 },
  ];
  h.messages.mockResolvedValue([message("m1", { bodyText: "", bodyHtml: blank, attachments })]);
  const view = render(wrap(<MailReader thread={summary("one")} close={vi.fn()} />));
  expect(await screen.findByText("form.pdf")).toBeTruthy();
  expect(screen.queryByText(/no text/)).toBeNull();
  view.unmount();
  client.clear();
  h.messages.mockResolvedValue([message("m1", { bodyText: "", bodyHtml: blank })]);
  render(wrap(<MailReader thread={summary("one")} close={vi.fn()} />));
  expect(await screen.findByText("This email has no text.")).toBeTruthy();
});

it.each([
  ["confirmed", () => Promise.resolve(confirmedThread("one"))],
  ["rejected", () => Promise.reject(rejection(422))],
])("drops a %s change that settles after the session changed", async (_name, settle) => {
  h.toast.loading.mockReturnValue("toast-1");
  let release: () => void = () => {};
  h.update.mockReturnValueOnce(
    new Promise<void>((resolve) => (release = resolve)).then(() => settle()),
  );
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Mark as read");

  // Read from the session when the write settles, whether or not the list has re-rendered.
  h.epoch += 1;
  await act(async () => release());
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1"));
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports the outcome of a change that settles after its list has closed", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  let confirm: (thread: MailThread) => void = () => {};
  h.update.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  const view = render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Archive");

  view.unmount();
  await act(async () => confirm(confirmedThread("one", { mailboxIds: [] })));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.success.mock.calls[0][0]).toBe("Conversation archived");
  expect(h.toast.dismiss).not.toHaveBeenCalled();
});

it("does not undo an archive once the session has changed", async () => {
  h.update.mockResolvedValueOnce(confirmedThread("one", { mailboxIds: [] }));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Archive");
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));

  h.epoch += 1;
  await act(async () => h.toast.success.mock.calls[0][1].action.onClick());
  expect(h.update).toHaveBeenCalledTimes(1);
  expect(h.toast.loading).toHaveBeenCalledTimes(1);
});

it("offers no Undo after archiving an iCloud conversation", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.summaries.mockResolvedValue([summary("one", { provider: "icloud", unread: true })]);
  h.update.mockResolvedValueOnce(confirmedThread("one", { provider: "icloud", mailboxIds: [] }));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  h.summaries.mockResolvedValue([]);

  choose("Actions for Board packet", "Archive");
  // The API cannot move an archived iCloud message back, so no inverse is advertised.
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Conversation archived", {
      id: "toast-1",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());
});

it.each([
  [
    "rejected",
    () => rejection(409),
    "Couldn’t move the conversation back to Inbox because it changed. Review it and try again.",
  ],
  [
    "unconfirmed",
    () => new TypeError("Network request failed"),
    "Couldn’t confirm the conversation was moved back to Inbox. It may have changed in your mailbox; check it once Mail refreshes before trying again.",
  ],
])(
  "keeps an archived conversation out of the inbox when Undo is %s",
  async (_name, fault, text) => {
    h.toast.loading.mockReturnValueOnce("archive-toast").mockReturnValueOnce("undo-toast");
    h.update.mockResolvedValueOnce(confirmedThread("one", { mailboxIds: [], unread: true }));
    render(wrap(<InboxRoute />));
    await screen.findByRole("button", unreadRow);
    h.summaries.mockResolvedValue([summary("two")]);
    choose("Actions for Board packet", "Archive");
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(h.accounts).toHaveBeenCalledTimes(2));
    const undo = h.toast.success.mock.calls[0][1].action.onClick;

    h.update.mockRejectedValueOnce(fault());
    await act(async () => undo());
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(text, { id: "undo-toast" }),
    );
    // Nothing claims it is back: the row stays out, and only a fresh read can return it.
    expect(h.toast.success).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", unreadRow)).toBeNull();
    await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(h.accounts).toHaveBeenCalledTimes(3));
    expect(screen.queryByRole("button", unreadRow)).toBeNull();
    // The failed Undo offers no further Undo, and the first one is spent.
    await act(async () => undo());
    expect(h.update).toHaveBeenCalledTimes(2);
    noInlineResult();
  },
);

it("archives from the open conversation and closes it once confirmed", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.summaries.mockResolvedValue([summary("one")]);
  h.update.mockResolvedValueOnce(confirmedThread("one", { mailboxIds: [] }));
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", readRow));
  const reader = await screen.findByRole("dialog");
  await within(reader).findByText("Please review before Thursday.");
  h.summaries.mockResolvedValue([summary("two")]);

  fireEvent.click(within(reader).getByRole("button", { name: "Conversation actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Archive" }));
  await waitFor(() => expect(screen.queryByText("Please review before Thursday.")).toBeNull());
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.success.mock.calls[0][0]).toBe("Conversation archived");
  expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
    mailboxIds: [],
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });
  expect(h.toast.error).not.toHaveBeenCalled();
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("button", unreadRow)).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("reads Mail a second time a few seconds after an unconfirmed change, never after a rejection", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
  h.update.mockRejectedValueOnce(rejection(503)).mockRejectedValueOnce(rejection(422));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  await act(async () => vi.advanceTimersByTimeAsync(UNCONFIRMED_RECHECK_MS));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(h.accounts).toHaveBeenCalledTimes(3));

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(4));
  await act(async () => vi.advanceTimersByTimeAsync(UNCONFIRMED_RECHECK_MS));
  expect(h.summaries).toHaveBeenCalledTimes(4);

  // A session that changed during the wait is not read for.
  h.update.mockRejectedValueOnce(rejection(503));
  choose("Actions for Board packet", "Mark as read");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(5));
  h.epoch += 1;
  await act(async () => vi.advanceTimersByTimeAsync(UNCONFIRMED_RECHECK_MS));
  expect(h.summaries).toHaveBeenCalledTimes(5);
});

it("reads a conversation without an actions control when its opener offers none", async () => {
  h.messages.mockResolvedValue([message("m1", { bodyText: "Please review before Thursday." })]);
  const close = vi.fn();
  render(wrap(<MailReader thread={summary("two")} close={close} />));

  const reader = await screen.findByRole("dialog");
  await within(reader).findByText("Please review before Thursday.");
  expect(within(reader).queryByRole("button", { name: "Conversation actions" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Mark as|Archive)/ })).toBeNull();
  fireEvent.click(within(reader).getByRole("button", { name: "Close" }));
  expect(close).toHaveBeenCalledOnce();
});

it("puts a conversation back in the inbox when the read after a confirmed Undo fails", async () => {
  h.update.mockResolvedValueOnce(confirmedThread("one", { mailboxIds: [], unread: true }));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  h.summaries.mockResolvedValue([summary("two", { from: { name: null, address: "b@x.test" } })]);
  choose("Actions for Board packet", "Archive");
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());

  h.summaries.mockRejectedValue(new Error("offline"));
  h.update.mockResolvedValueOnce(
    confirmedThread("one", { unread: true, updatedAt: "2026-11-09T12:06:00.000Z" }),
  );
  await act(async () => h.toast.success.mock.calls[0][1].action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith(
      "Conversation moved back to Inbox",
      expect.anything(),
    ),
  );
  // The confirmed restore is in the list without the read, and still carries no body.
  expect(await screen.findByRole("button", unreadRow)).toBeTruthy();
  expect(JSON.stringify(cached("summaries").map((query) => query.state.data))).not.toMatch(
    /bodyText|remoteThreadId/,
  );
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports nothing when the session changes while reads are being cancelled", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockResolvedValueOnce(confirmedThread("one"));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  const reads = h.summaries.mock.calls.length;
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(async () => {
    h.epoch += 1;
  });

  choose("Actions for Board packet", "Mark as read");
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1"));
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
  // The earlier person's confirmed state is not written into the caches, and nothing is re-read.
  expect(screen.getByRole("button", unreadRow)).toBeTruthy();
  expect(h.summaries).toHaveBeenCalledTimes(reads);
});

/** Snooze and selection results reach the person only as a toast, never as copy on the screen. */
const noSnoozeResult = () =>
  expect(
    screen.queryByText(
      /Snoozed until|Snoozing|Snooze ended|Ending|conversations? (snoozed|archived|marked|unsnoozed)|not confirmed|Couldn’t/,
    ),
  ).toBeNull();
/** Selecting starts from the menu that holding a row opens. */
const hold = (name: RegExp) => {
  fireEvent.contextMenu(screen.getByRole("button", { name }));
  fireEvent.click(screen.getByRole("button", { name: "Select" }));
};
const row = (name: RegExp, pressed?: boolean) =>
  screen.queryByRole("button", pressed === undefined ? { name } : { name, pressed });
const maya = /Maya Chen/;
const billing = /billing@example\.test/;
const undoOf = (calls: unknown[][]) =>
  (calls.at(-1)?.[1] as { action?: { label: string; onClick: () => void } } | undefined)?.action;

const tokyo = "Asia/Tokyo";

it("snoozes a conversation until a chosen time and ends the snooze on Undo", async () => {
  // The planning time zone decides what tomorrow morning is, not the zone this device is in.
  h.zone = tokyo;
  h.toast.loading.mockReturnValueOnce("snooze-toast").mockReturnValueOnce("undo-toast");
  let confirm: () => void = () => {};
  h.snooze.mockReturnValueOnce(new Promise<void>((resolve) => (confirm = resolve)));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);

  choose("Actions for Board packet", "Snooze");
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByRole("heading", { name: "Snooze" })).toBeTruthy();
  expect(h.snooze).not.toHaveBeenCalled();
  const before = Date.now();
  fireEvent.click(within(sheet).getByRole("button", { name: /Tomorrow morning/ }));

  // Choosing the time is the whole decision: the sheet closes and the conversation leaves.
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(screen.queryByRole("button", unreadRow)).toBeNull());
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Snoozing conversation…");
  expect(h.toast.success).not.toHaveBeenCalled();
  const [id, until] = h.snooze.mock.calls[0];
  expect(id).toBe("one");
  const expected = snoozeChoices(new Date(before), tokyo)[1].until;
  expect(until).toBe(expected.toISOString());
  expect(new Date(until).toLocaleTimeString("en-GB", { timeZone: tokyo })).toBe("08:00:00");
  expect(h.update).not.toHaveBeenCalled();

  h.summaries.mockResolvedValue([summary("two")]);
  await act(async () => confirm());
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  const [title, options] = h.toast.success.mock.calls[0];
  expect(title).toBe(`Snoozed until ${snoozeTime(expected, new Date(), tokyo)}`);
  expect(options).toMatchObject({ id: "snooze-toast", duration: 10_000 });
  expect(options.action.label).toBe("Undo");
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  noSnoozeResult();

  // Undo removes the snooze, once, and offers no further Undo.
  h.unsnooze.mockResolvedValueOnce(undefined);
  h.summaries.mockResolvedValue([summary("one", { unread: true }), summary("two")]);
  await act(async () => {
    options.action.onClick();
    options.action.onClick();
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Snooze ended", { id: "undo-toast" }),
  );
  expect(h.toast.loading).toHaveBeenLastCalledWith("Ending snooze…");
  expect(h.snooze).toHaveBeenCalledTimes(1);
  expect(h.unsnooze).toHaveBeenCalledExactlyOnceWith("one");
  expect(await screen.findByRole("button", unreadRow)).toBeTruthy();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("snoozes until a picked day and time, and refuses one that is not ahead", async () => {
  h.zone = tokyo;
  h.snooze.mockResolvedValue(undefined);
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Snooze");
  const sheet = await screen.findByRole("dialog");
  const set = (label: string, value: string) =>
    fireEvent.change(within(sheet).getByRole("textbox", { name: label }), { target: { value } });

  set("Day", "2020-01-01");
  fireEvent.click(within(sheet).getByRole("button", { name: "Snooze until this time" }));
  expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
    "Choose a day and time that are still ahead.",
  );
  expect(h.snooze).not.toHaveBeenCalled();
  expect(screen.getByRole("dialog")).toBeTruthy();

  const year = new Date().getFullYear() + 1;
  set("Day", `${year}-03-04`);
  set("Time", "09:30");
  fireEvent.click(within(sheet).getByRole("button", { name: "Snooze until this time" }));
  await waitFor(() => expect(h.snooze).toHaveBeenCalledTimes(1));
  // Half past nine in Tokyo, nine hours ahead of UTC.
  expect(h.snooze).toHaveBeenCalledWith("one", `${year}-03-04T00:30:00.000Z`);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("works out an offered time when it is pressed, not when the sheet opened", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.snooze.mockResolvedValue(undefined);
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Snooze");
  const sheet = await screen.findByRole("dialog");
  const opened = Date.now();

  // The sheet is left open for five hours: the time it opened with is long past.
  vi.setSystemTime(opened + 5 * 3_600_000);
  fireEvent.click(within(sheet).getByRole("button", { name: /In 3 hours/ }));
  await waitFor(() => expect(h.snooze).toHaveBeenCalledTimes(1));
  const until = new Date(h.snooze.mock.calls[0][1]).getTime();
  expect(until - opened).toBeGreaterThanOrEqual(8 * 3_600_000);
  expect(until).toBeGreaterThan(Date.now());
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("closes the snooze sheet without snoozing", async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Snooze");
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(h.snooze).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
  expect(screen.getByRole("button", unreadRow)).toBeTruthy();
});

it.each([
  ["no longer exists", () => rejection(404), "This conversation is no longer available.", false],
  [
    "is refused",
    () => rejection(400),
    "Couldn’t snooze the conversation. It was not changed.",
    false,
  ],
  [
    "is unconfirmed",
    () => new TypeError("Network request failed"),
    "Couldn’t confirm the conversation was snoozed. Check it once Mail refreshes before trying again.",
    true,
  ],
])("puts the conversation back when the snooze %s", async (_name, fault, text, again) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.toast.loading.mockReturnValue("toast-1");
  h.snooze.mockRejectedValueOnce(fault());
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Snooze");
  fireEvent.click(await screen.findByRole("button", { name: /In 3 hours/ }));

  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(text, { id: "toast-1" }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(await screen.findByRole("button", unreadRow)).toBeTruthy();
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  // Only an unknown outcome is worth a second look.
  await act(async () => vi.advanceTimersByTime(UNCONFIRMED_RECHECK_MS));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(again ? 3 : 2));
  noSnoozeResult();
});

it("lists snoozed conversations and ends a snooze from the list", async () => {
  h.zone = tokyo;
  h.toast.loading.mockReturnValueOnce("toast-1").mockReturnValueOnce("undo-toast");
  h.unsnooze.mockResolvedValueOnce(undefined);
  const wake = new Date(Date.now() + 3 * 86_400_000).toISOString();
  h.summaries.mockResolvedValue([summary("later", { subject: "Renewal", snoozedUntil: wake })]);
  render(wrap(<MailboxesRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Snoozed" }));

  expect(screen.getByRole("heading", { name: "Snoozed" })).toBeTruthy();
  expect(await screen.findByText("Renewal")).toBeTruthy();
  expect(h.summaries).toHaveBeenLastCalledWith({ snoozed: true, limit: MAIL_PAGE_SIZE });
  // Each conversation says when it returns, read in the planning time zone.
  const returns = `Returns ${snoozeTime(new Date(wake), new Date(), tokyo)}`;
  expect(returns).toContain(
    new Date(wake).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tokyo }),
  );
  expect(screen.getByText(returns)).toBeTruthy();
  expect(screen.getByRole("button", { name: new RegExp(`\\. ${returns}$`) })).toBeTruthy();

  // A snoozed conversation offers to end its snooze, never a second snooze.
  fireEvent.click(screen.getByRole("button", { name: "Actions for Renewal" }));
  expect(screen.queryByRole("button", { name: "Snooze" })).toBeNull();
  h.summaries.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "End snooze" }));
  await waitFor(() => expect(screen.queryByText("Renewal")).toBeNull());
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  const [title, options] = h.toast.success.mock.calls[0];
  expect(title).toBe("Snooze ended");
  expect(options).toMatchObject({ id: "toast-1", duration: 10_000 });
  expect(options.action.label).toBe("Undo");
  // The snooze is removed outright; no time is written to end it.
  expect(h.unsnooze).toHaveBeenCalledExactlyOnceWith("later");
  expect(h.snooze).not.toHaveBeenCalled();
  expect(await screen.findByText("Nothing is snoozed")).toBeTruthy();
  expect(screen.getByText("Conversations you snooze wait here until they return.")).toBeTruthy();
  noSnoozeResult();

  // Undo snoozes it again until the time it was waiting for, and offers no further Undo.
  h.snooze.mockResolvedValueOnce(undefined);
  let reread: (rows: MailThreadSummary[]) => void = () => {};
  h.summaries.mockReturnValue(new Promise((resolve) => (reread = resolve)));
  await act(async () => {
    options.action.onClick();
    options.action.onClick();
  });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith(
      `Snoozed until ${snoozeTime(new Date(wake), new Date(), tokyo)}`,
      { id: "undo-toast" },
    ),
  );
  expect(h.snooze).toHaveBeenCalledExactlyOnceWith("later", wake);
  expect(h.unsnooze).toHaveBeenCalledTimes(1);
  // It is back in the list with its time before Mail is read again.
  expect(await screen.findByText(returns)).toBeTruthy();
  await act(async () => reread([summary("later", { subject: "Renewal", snoozedUntil: wake })]));
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("offers no Undo for an ended snooze whose time has already passed", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.unsnooze.mockResolvedValueOnce(undefined);
  h.summaries.mockResolvedValue([
    summary("later", { subject: "Renewal", snoozedUntil: new Date(Date.now() - 1).toISOString() }),
  ]);
  render(wrap(<MailboxesRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Snoozed" }));
  await screen.findByText("Renewal");
  choose("Actions for Renewal", "End snooze");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Snooze ended", { id: "toast-1" }),
  );
});

it("keeps an archived snoozed conversation out of the inbox when the archive is undone", async () => {
  h.toast.loading.mockReturnValueOnce("archive-toast").mockReturnValueOnce("undo-toast");
  const wake = new Date(Date.now() + 86_400_000).toISOString();
  const later = summary("later", { subject: "Renewal", snoozedUntil: wake });
  h.summaries.mockImplementation(async (query: { snoozed?: boolean }) =>
    query.snoozed ? [later] : [summary("two")],
  );
  // The inbox was read earlier and is still cached behind the Snoozed list.
  const inbox = ["mail", "owner", "summaries", "inbox", ""];
  client.setQueryData(inbox, { pages: [[summary("two")]], pageParams: [undefined] });
  const listed = () =>
    client
      .getQueryData<{ pages: MailThreadSummary[][] }>(inbox)
      ?.pages.flat()
      .map((thread) => thread.id);
  render(wrap(<MailboxesRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Snoozed" }));
  await screen.findByText("Renewal");

  h.update.mockResolvedValueOnce(confirmedThread("later", { mailboxIds: [] }));
  choose("Actions for Renewal", "Archive");
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  // Archived or not, it is still snoozed and still listed here.
  expect(screen.getByText("Renewal")).toBeTruthy();
  expect(listed()).toEqual(["two"]);

  h.update.mockResolvedValueOnce(confirmedThread("later"));
  await act(async () => undoOf(h.toast.success.mock.calls)?.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("Conversation moved back to Inbox", {
      id: "undo-toast",
    }),
  );
  // A snoozed conversation is listed only under Snoozed, so the inbox never shows it.
  expect(listed()).toEqual(["two"]);
  expect(screen.getByText("Renewal")).toBeTruthy();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("snoozes from the open conversation and closes it", async () => {
  h.summaries.mockResolvedValue([summary("one", { unread: false })]);
  h.snooze.mockResolvedValueOnce(undefined);
  render(wrap(<InboxRoute />));
  fireEvent.click(await screen.findByRole("button", { name: maya }));
  const reader = await screen.findByRole("dialog");
  fireEvent.click(within(reader).getByRole("button", { name: "Conversation actions" }));
  fireEvent.click(screen.getByRole("button", { name: "Snooze" }));
  // The time is asked over the conversation, which is still open underneath.
  expect(screen.getByText("Conversation")).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: /Next week/ }));

  await waitFor(() => expect(h.snooze).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
});

it("starts a selection on a long press and selects by tapping, without opening anything", async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  expect(screen.queryByText(/selected$/)).toBeNull();

  hold(maya);
  expect(screen.getByText("1 selected")).toBeTruthy();
  expect(row(maya, true)).toBeTruthy();
  expect(row(billing, false)).toBeTruthy();
  // While selecting, a row's own actions step aside and a tap selects.
  expect(screen.queryByRole("button", { name: "Actions for Board packet" })).toBeNull();
  fireEvent.click(row(billing) as HTMLElement);
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(h.messages).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Select all" })).toBeNull();

  fireEvent.click(row(maya) as HTMLElement);
  expect(screen.getByText("1 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.getByText("2 selected")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByText(/selected$/)).toBeNull();
  expect(screen.getByRole("button", { name: "Actions for Board packet" })).toBeTruthy();
  expect(h.update).not.toHaveBeenCalled();
});

it("selects at most a hundred conversations and drops the selection when the search changes", async () => {
  expect(MAIL_SELECTION_LIMIT).toBe(100);
  const page = (from: number) =>
    Array.from({ length: MAIL_PAGE_SIZE }, (_, index) =>
      summary(`t${from + index}`, { subject: `Note ${from + index}` }),
    );
  h.summaries.mockResolvedValueOnce(page(0));
  const view = render(wrap(<InboxRoute />));
  await screen.findByText("Note 0");
  // Two more pages bring the list past the limit.
  h.summaries.mockResolvedValueOnce(page(MAIL_PAGE_SIZE));
  await act(async () => h.endReached?.());
  await screen.findByText(`Note ${MAIL_PAGE_SIZE}`);
  h.summaries.mockResolvedValueOnce([summary("extra", { subject: "Extra" })]);
  await act(async () => h.endReached?.());
  await screen.findByText("Extra");

  hold(/^Maya Chen\. Extra/);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.getByText("100 selected")).toBeTruthy();
  // The limit is reached, so one more is not taken.
  fireEvent.click(row(/^Maya Chen\. Extra/) as HTMLElement);
  expect(screen.getByText("100 selected")).toBeTruthy();

  h.params = { mailSearch: "note" };
  h.summaries.mockResolvedValue([summary("t1", { subject: "Note 1" })]);
  view.rerender(wrap(<InboxRoute />));
  await waitFor(() => expect(screen.queryByText(/selected$/)).toBeNull());
});

const three = () => [
  summary("one", { unread: true }),
  summary("two", {
    unread: true,
    subject: "Invoice",
    from: { name: "Sam", address: "sam@example.test" },
  }),
  summary("three", { subject: "Minutes", from: { name: "Lee", address: "lee@example.test" } }),
];
const selectAll = async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
};

it("marks the selection read, keeps a failed conversation selected and offers no Undo", async () => {
  h.summaries.mockResolvedValue([
    ...three(),
    summary("four", {
      unread: true,
      subject: "Agenda",
      from: { name: "Ana", address: "ana@example.test" },
    }),
  ]);
  h.toast.loading.mockReturnValueOnce("bulk-toast");
  let last: (thread: MailThread) => void = () => {};
  h.update
    .mockResolvedValueOnce(confirmedThread("one"))
    .mockRejectedValueOnce(new TypeError("Network request failed"))
    .mockReturnValueOnce(new Promise((resolve) => (last = resolve)));
  await selectAll();
  expect(screen.getByText("4 selected")).toBeTruthy();

  const act1 = screen.getByRole("button", { name: "Mark 3 conversations as read" });
  fireEvent.click(act1);
  fireEvent.click(act1);
  // Only the three unread conversations are asked to change, one write at a time.
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Marking 3 conversations as read…");
  await waitFor(() => expect(h.update).toHaveBeenCalledTimes(3));
  expect(h.update.mock.calls.map(([id]) => id)).toEqual(["one", "two", "four"]);
  expect(h.update).toHaveBeenLastCalledWith("four", {
    unread: false,
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });
  // The selection takes no second action while this one is in flight.
  expect(screen.getByRole("button", { name: "Archive 4 conversations" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(h.toast.error).not.toHaveBeenCalled();

  h.summaries.mockResolvedValue([
    summary("one", { updatedAt: "2026-11-09T12:05:00.000Z" }),
    three()[1],
    three()[2],
    summary("four", {
      subject: "Agenda",
      from: { name: "Ana", address: "ana@example.test" },
      updatedAt: "2026-11-09T12:05:00.000Z",
    }),
  ]);
  await act(async () => last(confirmedThread("four")));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  const [text, options] = h.toast.error.mock.calls[0];
  expect(text).toBe(
    "2 conversations marked as read; 1 not confirmed. Check Mail before trying again.",
  );
  // Read and unread are reversed from the selection itself, so the toast offers no Undo.
  expect(options).toEqual({ id: "bulk-toast" });
  expect(h.toast.success).not.toHaveBeenCalled();
  // The conversation that was not confirmed stays selected, and only it.
  expect(await screen.findByText("1 selected")).toBeTruthy();
  await waitFor(() => expect(row(/Sam/, true)).toBeTruthy());
  expect(row(maya, false)).toBeTruthy();
  noSnoozeResult();
  expect(h.update).toHaveBeenCalledTimes(3);
});

it("holds the selection still while its action runs and keeps what was not confirmed", async () => {
  h.summaries.mockResolvedValue(three());
  h.toast.loading.mockReturnValue("bulk-toast");
  let first: (thread: MailThread) => void = () => {};
  h.update
    .mockReturnValueOnce(new Promise((resolve) => (first = resolve)))
    .mockRejectedValueOnce(new TypeError("Network request failed"));
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Mark 2 conversations as read" }));
  await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));

  // Nothing about the selection can be changed until the action reports.
  fireEvent.click(row(/Sam/) as HTMLElement);
  fireEvent.click(row(/Lee/) as HTMLElement);
  // A row being selected has no menu: a hold is only a slow tap.
  fireEvent.contextMenu(row(maya) as HTMLElement);
  expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
  expect(screen.getByText("3 selected")).toBeTruthy();
  await waitFor(() => expect(row(/Sam/, true)).toBeTruthy());
  expect(row(/Lee/, true)).toBeTruthy();
  for (const name of ["Cancel", "Archive 3 conversations", "Snooze 3 conversations"])
    expect(screen.getByRole("button", { name })).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByText("3 selected")).toBeTruthy();

  await act(async () => first(confirmedThread("one")));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "1 conversation marked as read; 1 not confirmed. Check Mail before trying again.",
      { id: "bulk-toast" },
    ),
  );
  // Exactly the unconfirmed conversation is left selected, and the selection is free again.
  expect(await screen.findByText("1 selected")).toBeTruthy();
  await waitFor(() => expect(row(/Sam/, true)).toBeTruthy());
  fireEvent.click(row(/Lee/) as HTMLElement);
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", false);
});

it("marks the selection unread", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.summaries.mockResolvedValue(three());
  h.update.mockResolvedValueOnce(confirmedThread("three", { unread: true }));
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Mark 1 conversation as unread" }));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("1 conversation marked as unread", {
    id: "toast-1",
  });
  expect(h.update).toHaveBeenCalledExactlyOnceWith("three", {
    unread: true,
    expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
  });
  // Nothing failed, so nothing stays selected.
  await waitFor(() => expect(screen.queryByText(/selected$/)).toBeNull());
});

it("archives the selection and moves back only what Gmail can restore", async () => {
  h.toast.loading.mockReturnValueOnce("bulk-toast").mockReturnValueOnce("undo-toast");
  h.summaries.mockResolvedValue([
    summary("one", { unread: true }),
    summary("cloud", {
      provider: "icloud",
      subject: "Statement",
      from: { name: "Bank", address: "bank@example.test" },
    } as Partial<MailThreadSummary>),
  ]);
  h.update
    .mockResolvedValueOnce(confirmedThread("one", { mailboxIds: [], unread: true }))
    .mockResolvedValueOnce(confirmedThread("cloud", { mailboxIds: ["personal-receipts"] }));
  await selectAll();
  h.summaries.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "Archive 2 conversations" }));

  // Both leave the inbox as they are asked to.
  await waitFor(() => expect(screen.queryByRole("button", { name: maya })).toBeNull());
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Archiving 2 conversations…");
  const [text, options] = h.toast.success.mock.calls[0];
  expect(text).toBe("2 conversations archived");
  expect(options.id).toBe("bulk-toast");
  expect(h.update.mock.calls).toEqual([
    ["one", { mailboxIds: [], expectedUpdatedAt: "2026-11-09T12:00:00.000Z" }],
    ["cloud", { mailboxIds: [], expectedUpdatedAt: "2026-11-09T12:00:00.000Z" }],
  ]);
  expect(screen.queryByText(/selected$/)).toBeNull();
  noSnoozeResult();

  h.update.mockResolvedValueOnce(confirmedThread("one", { updatedAt: "2026-11-09T12:06:00.000Z" }));
  await act(async () => options.action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenLastCalledWith("1 conversation moved back to Inbox", {
      id: "undo-toast",
    }),
  );
  expect(h.update).toHaveBeenCalledTimes(3);
  expect(h.update).toHaveBeenLastCalledWith("one", {
    mailboxIds: ["personal-inbox"],
    expectedUpdatedAt: "2026-11-09T12:05:00.000Z",
  });
});

it("offers no Undo when nothing archived can be moved back, and no Archive outside an inbox", async () => {
  h.summaries.mockResolvedValue([
    summary("cloud", { provider: "icloud" } as Partial<MailThreadSummary>),
    summary("filed", {
      mailboxIds: ["personal-receipts"],
      subject: "Receipt",
      from: { name: "Shop", address: "shop@example.test" },
    }),
  ]);
  h.update.mockResolvedValueOnce(confirmedThread("cloud", { mailboxIds: [] }));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", readRow);
  hold(/Shop/);
  fireEvent.click(row(maya) as HTMLElement);
  // One selected conversation is in no inbox, so the selection cannot be archived.
  expect(screen.queryByRole("button", { name: /^Archive/ })).toBeNull();
  fireEvent.click(row(/Shop/) as HTMLElement);
  fireEvent.click(screen.getByRole("button", { name: "Archive 1 conversation" }));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  expect(h.toast.success.mock.calls[0][0]).toBe("1 conversation archived");
  expect(undoOf(h.toast.success.mock.calls)).toBeUndefined();
});

it("snoozes the selection until one chosen time and ends those snoozes on Undo", async () => {
  h.toast.loading.mockReturnValueOnce("bulk-toast").mockReturnValueOnce("undo-toast");
  h.summaries.mockResolvedValue(three());
  h.snooze.mockResolvedValueOnce(undefined).mockRejectedValueOnce(rejection(404));
  h.snooze.mockResolvedValueOnce(undefined);
  h.unsnooze.mockResolvedValue(undefined);
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Snooze 3 conversations" }));
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByRole("heading", { name: "Snooze 3 conversations" })).toBeTruthy();
  const before = Date.now();
  fireEvent.click(within(sheet).getByRole("button", { name: /Tomorrow morning/ }));
  const expected = snoozeChoices(new Date(before), "UTC")[1].until;

  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Snoozing 3 conversations…");
  expect(h.snooze.mock.calls).toEqual(
    ["one", "two", "three"].map((id) => [id, expected.toISOString()]),
  );
  const [text, options] = h.toast.error.mock.calls[0];
  expect(text).toBe(
    `2 conversations snoozed until ${snoozeTime(expected, new Date(), "UTC")}; 1 not confirmed. Check Mail before trying again.`,
  );
  // A definite refusal is not looked at again; the refused conversation stays selected.
  expect(await screen.findByText("1 selected")).toBeTruthy();
  await waitFor(() => expect(row(/Sam/, true)).toBeTruthy());
  noSnoozeResult();

  await act(async () => options.action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("2 conversations unsnoozed", {
      id: "undo-toast",
    }),
  );
  expect(h.toast.loading).toHaveBeenLastCalledWith("Ending the snooze on 2 conversations…");
  // Only the two confirmed snoozes are removed, and nothing is snoozed a second time.
  expect(h.unsnooze.mock.calls).toEqual([["one"], ["three"]]);
  expect(h.snooze).toHaveBeenCalledTimes(3);
  expect(undoOf(h.toast.success.mock.calls)).toBeUndefined();
});

it("ends the snooze on a selection and puts back only the confirmed ones on Undo", async () => {
  h.toast.loading.mockReturnValueOnce("toast-1").mockReturnValueOnce("undo-toast");
  const wakes = [2, 3, 4].map((days) => new Date(Date.now() + days * 86_400_000).toISOString());
  h.summaries.mockResolvedValue(
    three().map((thread, index) => ({ ...thread, snoozedUntil: wakes[index] })),
  );
  h.unsnooze
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(
      new ApiClientError({ code: "timeout", message: "Request timed out", status: 408 }),
    )
    .mockResolvedValueOnce(undefined);
  h.snooze.mockResolvedValue(undefined);
  render(wrap(<MailboxesRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Snoozed" }));
  await screen.findByRole("button", unreadRow);
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  // Snoozed conversations are not snoozed again from here.
  expect(screen.queryByRole("button", { name: /^Snooze 3/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "End the snooze on 3 conversations" }));

  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  const [text, options] = h.toast.error.mock.calls[0];
  expect(text).toBe("2 conversations unsnoozed; 1 not confirmed. Check Mail before trying again.");
  expect(options).toMatchObject({ id: "toast-1", duration: 10_000 });
  expect(h.unsnooze.mock.calls).toEqual([["one"], ["two"], ["three"]]);
  expect(h.snooze).not.toHaveBeenCalled();
  // The timed-out conversation stays selected and is never asked a second time.
  expect(await screen.findByText("1 selected")).toBeTruthy();
  await waitFor(() => expect(row(/Sam/, true)).toBeTruthy());
  noSnoozeResult();

  // Undo snoozes each confirmed conversation until its own earlier time.
  await act(async () => options.action.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("2 conversations snoozed", {
      id: "undo-toast",
    }),
  );
  expect(h.snooze.mock.calls).toEqual([
    ["one", wakes[0]],
    ["three", wakes[2]],
  ]);
  expect(h.unsnooze).toHaveBeenCalledTimes(3);
});

it("ends snoozes with no Undo when the list carried no time to go back to", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.summaries.mockResolvedValue(three());
  h.unsnooze.mockResolvedValue(undefined);
  render(wrap(<MailboxesRoute />));
  fireEvent.click(await screen.findByRole("button", { name: "Snoozed" }));
  await screen.findByRole("button", unreadRow);
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  h.summaries.mockResolvedValue([]);
  fireEvent.click(screen.getByRole("button", { name: "End the snooze on 3 conversations" }));

  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("3 conversations unsnoozed", {
      id: "toast-1",
    }),
  );
  expect(h.unsnooze).toHaveBeenCalledTimes(3);
  expect(h.snooze).not.toHaveBeenCalled();
  expect(await screen.findByText("Nothing is snoozed")).toBeTruthy();
});

it.each([
  [
    "refused",
    () => rejection(409),
    "Couldn’t change these conversations. They were not archived.",
    false,
  ],
  [
    "unconfirmed",
    () => new TypeError("Network request failed"),
    "Couldn’t confirm these conversations were archived. Check Mail before trying again.",
    true,
  ],
])("keeps the whole selection when every change is %s", async (_name, fault, text, again) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockImplementation(async () => {
    throw fault();
  });
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Archive 2 conversations" }));

  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(text, { id: "toast-1" }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.update).toHaveBeenCalledTimes(2);
  // Both come back to the list and stay selected.
  expect(await screen.findByText("2 selected")).toBeTruthy();
  expect(row(maya, true)).toBeTruthy();
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(2));
  await act(async () => vi.advanceTimersByTime(UNCONFIRMED_RECHECK_MS));
  await waitFor(() => expect(h.summaries).toHaveBeenCalledTimes(again ? 3 : 2));
  noSnoozeResult();
});

it("says one conversation was not changed when a selection of one is refused", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.update.mockRejectedValueOnce(rejection(409));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: "Mark 1 conversation as read" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledExactlyOnceWith(
      "Couldn’t change this conversation. It was not marked as read.",
      { id: "toast-1" },
    ),
  );
});

it("says one conversation could not be confirmed when a selection of one is interrupted", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  h.snooze.mockRejectedValueOnce(new TypeError("Network request failed"));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: "Snooze 1 conversation" }));
  const before = Date.now();
  fireEvent.click(await screen.findByRole("button", { name: /In 3 hours/ }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  const until = new Date(h.snooze.mock.calls[0][1]);
  expect(until.getTime() - before).toBeGreaterThanOrEqual(3 * 3_600_000 - 5_000);
  expect(h.toast.error).toHaveBeenCalledWith(
    `Couldn’t confirm this conversation was snoozed until ${snoozeTime(until, new Date(), "UTC")}. Check Mail before trying again.`,
    { id: "toast-1" },
  );
});

it("reports nothing and stops when the session changes during a selection's action", async () => {
  h.toast.loading.mockReturnValue("toast-1");
  let confirm: (thread: MailThread) => void = () => {};
  h.update.mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)));
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Archive 2 conversations" }));
  await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));

  h.epoch = 1;
  await act(async () => confirm(confirmedThread("one", { mailboxIds: [] })));
  await waitFor(() => expect(h.toast.dismiss).toHaveBeenCalledExactlyOnceWith("toast-1"));
  // The second conversation is never asked to change for the person who left.
  expect(h.update).toHaveBeenCalledTimes(1);
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("does not undo a selection's change once the session has changed", async () => {
  h.update.mockResolvedValue(confirmedThread("one", { mailboxIds: [], unread: true }));
  await selectAll();
  fireEvent.click(screen.getByRole("button", { name: "Archive 2 conversations" }));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(1));
  h.epoch = 1;
  await act(async () => undoOf(h.toast.success.mock.calls)?.onClick());
  expect(h.update).toHaveBeenCalledTimes(2);
  expect(h.toast.loading).toHaveBeenCalledTimes(1);
});

it("counts a conversation that already has a change in flight as not confirmed", async () => {
  h.toast.loading.mockReturnValueOnce("single").mockReturnValueOnce("bulk");
  h.summaries.mockResolvedValue(three());
  let confirm: (thread: MailThread) => void = () => {};
  h.update
    .mockReturnValueOnce(new Promise((resolve) => (confirm = resolve)))
    .mockResolvedValueOnce(confirmedThread("two", { mailboxIds: [] }))
    .mockResolvedValueOnce(confirmedThread("three", { mailboxIds: [] }));
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Mark as read");
  hold(/Sam/);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  fireEvent.click(screen.getByRole("button", { name: "Archive 3 conversations" }));

  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "2 conversations archived; 1 not confirmed. Check Mail before trying again.",
      expect.objectContaining({ id: "bulk" }),
    ),
  );
  // The busy conversation was never sent a second change.
  expect(h.update.mock.calls.map(([id]) => id)).toEqual(["one", "two", "three"]);
  await act(async () => confirm(confirmedThread("one")));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Marked as read", { id: "single" }),
  );
});

it.each(["revoked", "active"])(
  "routes the status control using the %s host state",
  async (state) => {
    h.hosts.mockResolvedValue({ schedules: [{ state }] });
    render(
      wrap(
        <InboxControls.Provider
          value={{
            accountIds: undefined,
            title: "Inbox",
            heading: "All conversations across all inboxes",
          }}
        >
          <InboxRoute />
        </InboxControls.Provider>,
      ),
    );
    if (state === "active") {
      expect(await screen.findByText("Your review is ready.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Dismiss inbox summary" }));
      expect(screen.queryByText("Your review is ready.")).toBeNull();
      choose("Inbox options", "Show summary");
      expect(await screen.findByText("Your review is ready.")).toBeTruthy();
    } else {
      fireEvent.click(await screen.findByRole("button", { name: "Inbox options" }));
      const show = screen.getByRole("button", { name: "Add an agent" });
      await waitFor(() => expect(show).not.toBeDisabled());
      fireEvent.click(show);
      expect(h.push).toHaveBeenCalledWith("/mail/managed?view=automation");
      expect(screen.queryByText("Your review is ready.")).toBeNull();
    }
  },
);

it("filters the iPhone inbox by checked account and keeps an empty selection empty", async () => {
  const inbox = (accountIds: string[] | undefined) =>
    wrap(
      <InboxControls.Provider
        value={{ accountIds, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    );
  const view = render(inbox(undefined));
  await screen.findByText("Board packet · 2");
  expect(screen.queryByRole("button", { name: "New message" })).toBeNull();
  view.rerender(inbox(["work"]));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith({
      mailboxRole: "inbox",
      limit: MAIL_PAGE_SIZE,
      rules: "sorted",
      accountIds: ["work"],
    }),
  );
  view.rerender(inbox([]));
  expect(screen.getByText("Select an inbox to see its conversations.")).toBeTruthy();
  expect(screen.queryByText("Board packet · 2")).toBeNull();
  expect(h.summaries).toHaveBeenCalledTimes(2);
});

it("sorts the iPhone inbox by plain rules and moves a filed conversation back with Undo", async () => {
  h.ruleSummary.mockResolvedValue({
    needReply: 3,
    waiting: 1,
    filedToday: 41,
    handledToday: 41,
    checkedAt: null,
  });
  h.keep.mockResolvedValue({ kept: true });
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  expect(await screen.findByRole("button", { name: "3 need a reply" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "1 waiting on others" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "41 handled today" })).toBeTruthy();
  expect(h.summaries).toHaveBeenCalledWith(
    expect.objectContaining({ mailboxRole: "inbox", rules: "sorted" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Filed" }));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith(
      expect.objectContaining({ mailboxRole: "inbox", rules: "filed" }),
    ),
  );
  // The status line belongs to the sorted inbox, not the Filed view.
  expect(screen.queryByText("3 need a reply")).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Actions for Board packet" }));
  fireEvent.click(screen.getByRole("button", { name: "Move to inbox" }));
  await waitFor(() => expect(h.keep).toHaveBeenCalledWith("one", true));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Moved to inbox",
      expect.objectContaining({
        duration: 10_000,
        action: expect.objectContaining({ label: "Undo" }),
      }),
    ),
  );
  const [, options] = h.toast.success.mock.calls.at(-1) as [
    string,
    { action: { onClick: () => void } },
  ];
  h.keep.mockResolvedValue({ kept: false });
  options.action.onClick();
  await waitFor(() => expect(h.keep).toHaveBeenCalledWith("one", false));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Filed again", expect.anything()),
  );
  expect(screen.queryByText("Moved to inbox")).toBeNull();
});

it("asks once about a new sender, records the answer and undoes it from the toast", async () => {
  h.screening.mockResolvedValue({
    next: {
      address: "pat@new.example",
      name: "Pat Rivera",
      threadId: "one",
      subject: "Hello from Pat",
      snippet: "Quick intro",
      receivedAt: "2026-11-09T12:00:00.000Z",
    },
    pending: 2,
  });
  h.screen.mockImplementation(async (address: string, decision: string | null) => ({
    address,
    decision,
  }));
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  expect(await screen.findByText("Hello from Pat · 1 more waiting")).toBeTruthy();
  expect(screen.getByLabelText("New sender: Pat Rivera")).toHaveTextContent(
    "Pat Rivera is new. Let them in?",
  );
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  await waitFor(() => expect(h.screen).toHaveBeenCalledWith("pat@new.example", "blocked"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Sender screened out",
      expect.objectContaining({
        description: "Mail from pat@new.example stays out of your inbox.",
        duration: 10_000,
        action: expect.objectContaining({ label: "Undo" }),
      }),
    ),
  );
  const [, options] = h.toast.success.mock.calls.at(-1) as [
    string,
    { action: { onClick: () => void } },
  ];
  options.action.onClick();
  options.action.onClick();
  await waitFor(() => expect(h.screen).toHaveBeenLastCalledWith("pat@new.example", null));
  expect(h.screen).toHaveBeenCalledTimes(2);
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Answer undone", expect.anything()),
  );
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  await waitFor(() => expect(h.screen).toHaveBeenLastCalledWith("pat@new.example", "allowed"));
  expect(screen.queryByText("Sender let in")).toBeNull();
});

it("opens today's recap from the status line and undoes one item with Sonner", async () => {
  h.ruleSummary.mockResolvedValue({
    needReply: 1,
    waiting: 0,
    filedToday: 1,
    handledToday: 2,
    checkedAt: "2026-11-09T14:40:00.000Z",
  });
  h.recap.mockResolvedValue({
    since: "2026-11-09T05:00:00.000Z",
    counts: { filed: 1, archived: 1, snoozed: 0, drafted: 0 },
    items: [
      {
        id: "action-1",
        kind: "archived",
        threadId: "one",
        subject: "Board packet",
        from: { name: "Maya Chen", address: "maya@example.test" },
        at: "2026-11-09T13:00:00.000Z",
        undone: false,
      },
      {
        id: "two",
        kind: "filed",
        threadId: "two",
        subject: "Your receipt",
        from: { name: null, address: "receipts@shop.example" },
        at: "2026-11-09T12:00:00.000Z",
        undone: false,
      },
    ],
  });
  h.undoRecap.mockResolvedValue({ id: "action-1", kind: "archived", undone: true });
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  h.learning.mockResolvedValue({
    habits: [{ key: "not_needed:jobs@example.test", summary: "Mail from jobs rarely needs you." }],
    rules: [],
    suggestions: [],
  });
  fireEvent.click(await screen.findByRole("button", { name: "2 handled today" }));
  expect(await screen.findByRole("heading", { name: "2 handled today" })).toBeTruthy();
  expect(
    await screen.findByRole("button", { name: "Undo: Mail from jobs rarely needs you." }),
  ).toBeTruthy();
  h.answerLearning.mockReturnValueOnce(new Promise(() => {}));
  const undoLearned = screen.getByRole("button", {
    name: "Undo: Mail from jobs rarely needs you.",
  });
  fireEvent.click(undoLearned);
  fireEvent.click(undoLearned);
  expect(h.answerLearning).toHaveBeenCalledOnce();
  expect(await screen.findByText("1 filed, 1 archived")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open Your receipt" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Undo archived Board packet" }));
  await waitFor(() => expect(h.undoRecap).toHaveBeenCalledWith("archived", "action-1"));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Moved back to inbox", { id: "toast-1" }),
  );
  expect(screen.queryByText("Moved back to inbox")).toBeNull();
});

it("takes one recap Undo at a time and reports a conflict with Sonner", async () => {
  h.ruleSummary.mockResolvedValue({
    needReply: 0,
    waiting: 0,
    filedToday: 0,
    handledToday: 1,
    checkedAt: null,
  });
  h.recap.mockResolvedValue({
    since: "2026-11-09T05:00:00.000Z",
    counts: { filed: 0, archived: 0, snoozed: 0, drafted: 1 },
    items: [
      {
        id: "action-2",
        kind: "drafted",
        threadId: "one",
        subject: "Board packet",
        from: null,
        at: "2026-11-09T13:00:00.000Z",
        undone: false,
      },
    ],
  });
  let fail: (error: Error) => void = () => {};
  h.undoRecap.mockImplementation(
    () =>
      new Promise((_, reject) => {
        fail = reject;
      }),
  );
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: /1 handled today/ }));
  const undo = await screen.findByRole("button", { name: "Undo drafted Board packet" });
  fireEvent.click(undo);
  fireEvent.click(undo);
  await waitFor(() => expect(undo).toHaveProperty("disabled", true));
  expect(h.undoRecap).toHaveBeenCalledTimes(1);
  fail(new Error("That draft was already sent, so it can’t be undone."));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t delete the draft", {
      description: "That draft was already sent, so it can’t be undone.",
    }),
  );
  await waitFor(() => expect(undo).toHaveProperty("disabled", false));
  expect(screen.queryByText("That draft was already sent, so it can’t be undone.")).toBeNull();
});

it("lists unnamed and undone recap items plainly and explains an Undo that failed silently", async () => {
  h.ruleSummary.mockResolvedValue({
    needReply: 0,
    waiting: 0,
    filedToday: 0,
    handledToday: 1,
    checkedAt: null,
  });
  h.recap.mockResolvedValue({
    since: "2026-11-09T05:00:00.000Z",
    counts: { filed: 0, archived: 0, snoozed: 0, drafted: 0 },
    items: [
      {
        id: "gone",
        kind: "snoozed",
        threadId: null,
        subject: "",
        from: null,
        at: "2026-11-09T13:00:00.000Z",
        undone: false,
      },
      {
        id: "done",
        kind: "snoozed",
        threadId: "one",
        subject: "Board packet",
        from: { name: "Maya Chen", address: "maya@example.test" },
        at: "2026-11-09T12:00:00.000Z",
        undone: true,
      },
    ],
  });
  h.undoRecap.mockRejectedValue(new Error(""));
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: /1 handled today/ }));
  expect(await screen.findByText("Nothing handled today")).toBeTruthy();
  expect(screen.getByText("(no subject)")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Open conversation" })).toHaveProperty(
    "disabled",
    true,
  );
  expect(screen.getByText("Undone")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Undo snoozed/ }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(expect.any(String), {
      description: "Nothing changed. Try again.",
    }),
  );
  expect(h.undoRecap).toHaveBeenCalledWith("snoozed", "gone");
});

it("opens the conversations behind each count and says why they are there", async () => {
  h.ruleSummary.mockResolvedValue({
    needReply: 1,
    waiting: 2,
    filedToday: 0,
    handledToday: 0,
    checkedAt: null,
  });
  const inbox = () =>
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    );
  render(inbox());
  expect(await screen.findByRole("button", { name: "2 waiting on others" })).toBeTruthy();
  expect(screen.queryByText(/handled today/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Search filters" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "1 needs a reply" }));
  expectPrivateSearch("reply:needed");
  expect(h.recap).not.toHaveBeenCalled();
});

it("says plainly when nothing needs the person", () => {
  render(
    <InboxCounts
      summary={{ needReply: 0, waiting: 0, filedToday: 0, handledToday: 0, checkedAt: null }}
      search={vi.fn()}
      recap={vi.fn()}
    />,
  );
  expect(screen.getByText("Nothing needs you right now")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("folds a long conversation to its newest message and opens the rest on request", async () => {
  h.messages.mockResolvedValue(
    ["one", "two", "three", "four", "five", "six"].map((id) =>
      message(id, { bodyText: `Text ${id}` }),
    ),
  );
  render(wrap(<MailReader thread={summary("one")} sourceMessageId="five" close={vi.fn()} />));
  const reader = within(screen.getByRole("dialog"));
  // The message a decision points at stays open with the newest.
  expect(await reader.findByText("Text six")).toBeVisible();
  expect(reader.getByText("Text five")).toBeVisible();
  expect(reader.queryByText("Text four")).toBeNull();
  fireEvent.click(reader.getByRole("button", { name: "4 earlier messages" }));
  expect(reader.getAllByRole("button", { name: /Text (one|two|three|four)$/ })).toHaveLength(4);
  fireEvent.click(reader.getByRole("button", { name: /Text two/ }));
  expect(reader.queryByRole("button", { name: /Text two/ })).toBeNull();
  expect(reader.getByText("Text two")).toBeVisible();
});

it("sends one answer for a double tap and hides the new-sender card until it settles", async () => {
  h.screening.mockResolvedValue({
    next: {
      address: "pat@new.example",
      name: null,
      threadId: "one",
      subject: "Hello from Pat",
      snippet: "Quick intro",
      receivedAt: "2026-11-09T12:00:00.000Z",
    },
    pending: 1,
  });
  let settle: (value: { address: string; decision: string }) => void = () => {};
  h.screen.mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  const no = await screen.findByRole("button", { name: "No" });
  const yes = screen.getByRole("button", { name: "Yes" });
  fireEvent.click(no);
  fireEvent.click(no);
  fireEvent.click(yes);
  await waitFor(() => expect(screen.queryByText("Let them into your inbox?")).toBeNull());
  expect(h.screen).toHaveBeenCalledExactlyOnceWith("pat@new.example", "blocked");
  settle({ address: "pat@new.example", decision: "blocked" });
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Sender screened out", expect.anything()),
  );
  expect(h.screen).toHaveBeenCalledTimes(1);
});

it("shows no new-sender card when nobody is waiting", async () => {
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  await screen.findByText("Board packet · 2");
  await waitFor(() => expect(h.screening).toHaveBeenCalled());
  expect(screen.queryByText("Let them into your inbox?")).toBeNull();
});

it("reports a failed move to the inbox with one Sonner error and nothing inline", async () => {
  h.keep.mockRejectedValue(new Error("offline"));
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inboxes", heading: <span>Choose inboxes</span> }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Filed" }));
  fireEvent.click(await screen.findByRole("button", { name: "Actions for Board packet" }));
  fireEvent.click(screen.getByRole("button", { name: "Move to inbox" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t move to inbox", {
      description: "Nothing changed. Try again.",
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalledWith("Moved to inbox", expect.anything());
  expect(screen.queryByText("Couldn’t move to inbox")).toBeNull();
});

it("merges scheduled folders by received date without duplicating conversations", async () => {
  h.summaries.mockImplementation(async ({ mailboxId }) =>
    mailboxId === "scheduled-a"
      ? [summary("older", { subject: "Later send A", receivedAt: "2026-11-08T12:00:00Z" })]
      : [
          summary("newer", { subject: "Later send B", receivedAt: "2026-11-10T12:00:00Z" }),
          summary("older", { subject: "Later send A", receivedAt: "2026-11-08T12:00:00Z" }),
        ],
  );
  render(
    wrap(
      <InboxControls.Provider
        value={{
          accountIds: undefined,
          title: "All Inboxes",
          heading: "Scheduled Across All Inboxes",
          scope: { kind: "scheduled", mailboxIds: ["scheduled-a", "scheduled-b"] },
        }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  await screen.findByText("Later send B");
  expect(
    screen
      .getAllByRole("button", { name: /Maya Chen.*Later send/ })
      .map((b) => b.getAttribute("aria-label")),
  ).toEqual([expect.stringContaining("Later send B"), expect.stringContaining("Later send A")]);
  expect(h.summaries).toHaveBeenCalledTimes(2);
});

it.each(["spam", "trash", "archive", "sent", "drafts"] as const)(
  "reads %s using the selected inboxes",
  async (kind) => {
    render(
      wrap(
        <InboxControls.Provider
          value={{ accountIds: ["work"], title: "Work", heading: "Work", scope: { kind } }}
        >
          <InboxRoute />
        </InboxControls.Provider>,
      ),
    );
    await waitFor(() =>
      expect(h.summaries).toHaveBeenCalledWith({
        mailboxRole: kind,
        accountIds: ["work"],
        limit: MAIL_PAGE_SIZE,
      }),
    );
  },
);

it("shows Reply and Got it on iPhone, with Forward behind Reply's menu, in the rich message reader", async () => {
  const { Platform } = await import("../../../test/native");
  const previous = Platform.OS;
  const archive = vi.fn();
  Platform.OS = "ios";
  try {
    h.messages.mockResolvedValue([message("rich-message", { bodyHtml: "<h2>Your receipt</h2>" })]);
    render(
      wrap(
        <MailReader
          thread={summary("one")}
          compose
          close={vi.fn()}
          actions={[{ id: "archive", label: "Archive", icon: "archive", onPress: archive }]}
        />,
      ),
    );
    const reader = within(screen.getByRole("dialog"));
    expect(await reader.findByRole("heading", { name: "Your receipt" })).toBeVisible();
    expect(await reader.findByRole("button", { name: "Reply" })).toBeVisible();
    expect(reader.queryByRole("button", { name: "Forward" })).toBeNull();
    fireEvent.click(reader.getByRole("button", { name: "Reply and conversation options" }));
    expect(screen.getByRole("button", { name: "Forward" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
    const replyButton = reader.getByRole("button", { name: "Reply" });
    const gotIt = reader.getByRole("button", { name: "Got it" });
    expect(replyButton.compareDocumentPosition(gotIt)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(gotIt);
    expect(archive).toHaveBeenCalledOnce();
  } finally {
    Platform.OS = previous;
  }
});

it("looks up organization icons by public domain without sending a person's mailbox or subdomain", async () => {
  const { senderIconUrl } = await import("./sender-avatar");
  expect(senderIconUrl("billing@alerts.example.co.uk")).toBe(
    "https://icons.duckduckgo.com/ip3/example.co.uk.ico",
  );
  expect(senderIconUrl("name@gmail.com")).toBeUndefined();
  expect(senderIconUrl("person@localhost")).toBeUndefined();
});

const activeHost = {
  schedules: [
    {
      id: "host",
      version: 4,
      label: "Subscription",
      state: "active",
      lastObservedAt: "2026-11-23T12:00:00Z",
    },
  ],
  bootstrap: "Install the Mail agent",
};
const recent = (threadId: string, wouldFlag: boolean, sender: string) => ({
  threadId,
  subject: `About ${threadId}`,
  sender,
  senderName: null,
  snippet: "Can you confirm?",
  receivedAt: "2026-11-20T12:00:00Z",
  wouldFlag,
});

it("detects the agent itself, checks its calls on real mail and asks one question", async () => {
  h.params = { view: "automation" };
  h.hosts.mockResolvedValue({ schedules: [], bootstrap: "Install the Mail agent" });
  h.calibration.mockResolvedValue([
    recent("a", true, "sam@example.test"),
    recent("b", false, "news@example.test"),
  ]);
  h.saveProfile.mockResolvedValue({});
  render(wrap(<ManagedMailScreen />));
  expect(await screen.findByText("What your agent does")).toBeVisible();
  expect(screen.getByTestId("avatar-step")).toHaveTextContent("0");
  // Nothing to press while the agent registers: the step waits and moves on by itself.
  expect(screen.queryByRole("button", { name: "Check connection" })).toBeNull();
  expect(screen.getByRole("button", { name: "Waiting for your agent" })).toBeDisabled();
  fireEvent.click(await screen.findByRole("button", { name: "Turn on the Mail agent" }));
  expect(h.push).toHaveBeenLastCalledWith("/settings/agents/turn-on?agents=mail");
  h.hosts.mockResolvedValue(activeHost);
  await client.invalidateQueries({ queryKey: ["mail", "owner", "managed-hosts"] });
  expect(await screen.findByText("I would have flagged this. Right?")).toBeVisible();
  expect(h.toast.success).toHaveBeenCalledWith("Agent added", expect.anything());
  expect(screen.getByTestId("avatar-step")).toHaveTextContent("1");
  expect(screen.getByText("About a")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Yes" }));
  expect(await screen.findByText("I would have let this wait. Right?")).toBeVisible();
  // Back undoes the last answer instead of leaving the step.
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByText("About a")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "No" }));
  fireEvent.click(await screen.findByRole("button", { name: "No" }));
  expect(
    await screen.findByText("Thanks. Your agent will start from these answers."),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("How often should I interrupt you?")).toBeVisible();
  expect(screen.getByRole("radio", { name: "Only when it can't wait" })).toBeChecked();
  expect(screen.queryByText("Starter lists")).toBeNull();
  expect(screen.queryByText("Review profile")).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Once a day" }));
  fireEvent.click(screen.getByRole("button", { name: "Finish" }));
  await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/mail/decisions"));
  expect(h.saveProfile).toHaveBeenCalledWith({
    interrupt: "daily",
    setupComplete: true,
    calibration: [
      expect.objectContaining({ threadId: "a", wouldFlag: true, agreed: false }),
      expect.objectContaining({ threadId: "b", wouldFlag: false, agreed: false }),
    ],
  });
  expect(h.saveProfile.mock.lastCall?.[0]).not.toHaveProperty("enabledListIds");
});

it("lets setup continue when there is no recent mail to check", async () => {
  h.params = { view: "automation" };
  h.hosts.mockResolvedValue(activeHost);
  h.saveProfile.mockResolvedValue({});
  render(wrap(<ManagedMailScreen />));
  expect(
    await screen.findByText(
      "No mail from the last two weeks to check. Your agent learns from what you do instead.",
    ),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  fireEvent.click(await screen.findByRole("button", { name: "Finish" }));
  await waitFor(() =>
    expect(h.saveProfile).toHaveBeenCalledWith({
      interrupt: "when_it_cant_wait",
      setupComplete: true,
      calibration: [],
    }),
  );
});

it("explains when the signed-in Mail server has not released Mail agents yet", async () => {
  h.params = { view: "automation" };
  h.hosts.mockResolvedValue(activeHost);
  h.managed.mockRejectedValue(
    new ApiClientError({
      status: 404,
      code: "not_found",
      message: "The requested endpoint does not exist.",
    }),
  );
  render(wrap(<ManagedMailScreen />));
  expect(await screen.findByText("Mail agents aren’t available on this server yet.")).toBeVisible();
  expect(h.saveProfile).not.toHaveBeenCalled();
});

it("keeps the setup header available when settings fail, then retries", async () => {
  h.params = { view: "automation" };
  h.hosts.mockResolvedValue(activeHost);
  const baseline = await h.managed();
  h.managed.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(baseline);
  render(wrap(<ManagedMailScreen />));
  expect(await screen.findByText("Your Mail settings couldn’t be loaded.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Back" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Check its calls")).toBeVisible();
});

it("restores a saved custom goal in Mail settings", async () => {
  const baseline = await h.managed();
  const profile = { ...baseline.profile, goal: "Triage after lunch", setupComplete: false };
  h.managed.mockResolvedValue({ ...baseline, profile });
  render(wrap(<ManagedMailScreen />));
  expect(await screen.findByLabelText("Custom goal")).toHaveValue("Triage after lunch");
  fireEvent.click(screen.getByRole("button", { name: "Inbox goal, Write my own" }));
  fireEvent.click(screen.getByRole("radio", { name: "Prioritize replies" }));
  fireEvent.click(screen.getByRole("button", { name: "Inbox goal, Prioritize replies" }));
  fireEvent.click(screen.getByRole("radio", { name: "Write my own" }));
  expect(screen.getByLabelText("Custom goal")).toHaveValue("Triage after lunch");
});

const travelList: ManagedMailList = {
  id: "travel",
  title: "Travel",
  kind: "custom",
  description: "Upcoming trips",
  agentManaged: true,
  enabled: true,
  read: true,
  retention: "30_days",
  updatedAt: "2026-10-01T00:00:00Z",
  expiresAt: null,
  messages: [],
};
it.each([
  ["ios", false],
  ["web", true],
])("keeps New list beside the chips on %s, where many lists can't hide it", async (os, inside) => {
  const { Platform } = await import("../../../test/native");
  const previous = Platform.OS;
  Platform.OS = os;
  try {
    render(wrap(<MailListFilters lists={[travelList]} choose={vi.fn()} />));
    const strip = screen.getByRole("button", { name: "All" }).parentElement;
    expect(strip).toContainElement(screen.getByRole("button", { name: "Travel" }));
    const add = screen.getByRole("button", { name: "New list" });
    expect(strip?.contains(add)).toBe(inside);
  } finally {
    Platform.OS = previous;
  }
});
it("keeps a failed list draft open, then selects the confirmed new list after retry", async () => {
  const choose = vi.fn();
  h.createList.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(travelList);
  render(wrap(<MailListFilters lists={[]} choose={choose} />));
  fireEvent.click(screen.getByRole("button", { name: "New list" }));
  const save = screen.getByRole("button", { name: "Add list" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: " Travel " } });
  const fields = screen.getByTestId("mail-list-fields");
  expect(fields).toContainElement(screen.getByLabelText("Description"));
  expect(fields).not.toContainElement(save);
  fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Upcoming trips" } });
  fireEvent.click(screen.getByRole("switch", { name: "Keep permanently" }));
  fireEvent.click(screen.getByRole("switch", { name: "Allow agent management" }));
  fireEvent.click(save);
  await waitFor(() => expect(h.toast.error).toHaveBeenCalled());
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(save);
  await waitFor(() => expect(choose).toHaveBeenCalledWith(travelList.id));
  expect(h.createList).toHaveBeenLastCalledWith({
    title: "Travel",
    description: "Upcoming trips",
    retention: "permanent",
    agentManaged: false,
  });
  expect(screen.queryByRole("dialog")).toBeNull();
});
it("renames, edits and pauses agent management from the list filter without selecting it", async () => {
  const choose = vi.fn();
  h.updateList.mockResolvedValue(travelList);
  render(wrap(<MailListFilters lists={[travelList]} choose={choose} />));
  const chip = screen.getByRole("button", { name: "Travel" });
  fireEvent.contextMenu(chip);
  fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
  for (const [option, field, value, expected] of [
    ["Rename", "Name", "Travel plans", { title: "Travel plans" }],
    ["Edit details", "Description", "Flights and hotels", { description: "Flights and hotels" }],
  ] as const) {
    fireEvent.contextMenu(chip);
    fireEvent.click(screen.getByRole("button", { name: option }));
    fireEvent.change(screen.getByLabelText(field), { target: { value } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.updateList).toHaveBeenLastCalledWith("travel", expected);
  }
  fireEvent.contextMenu(chip);
  fireEvent.click(screen.getByRole("button", { name: "Pause agent edits" }));
  await waitFor(() =>
    expect(h.updateList).toHaveBeenLastCalledWith("travel", { agentManaged: false }),
  );
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(chip);
  expect(choose).toHaveBeenCalledWith("travel");
});

it("retains the latest inbox summary during failure and retries the exact history page", async () => {
  const latest = { writtenAt: new Date().toISOString(), message: "Two replies need review" };
  const older = { writtenAt: "2026-09-23T12:00:00Z", message: "Inbox cleared" };
  const dismiss = vi.fn();
  h.statuses
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ statuses: [latest], nextBefore: latest.writtenAt })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ statuses: [older], nextBefore: null });
  render(wrap(<InboxStatus latest={latest} inset={40} dismiss={dismiss} />));
  fireEvent.click(screen.getByRole("button", { name: "View summary history" }));
  const dialog = await screen.findByRole("dialog");
  const retry = async (count: number) => {
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(count));
    act(() => h.toast.error.mock.lastCall?.[1].action.onClick());
  };
  await retry(1);
  fireEvent.click(await within(dialog).findByRole("button", { name: "Earlier updates" }));
  await retry(2);
  expect(await within(dialog).findByText(older.message)).toBeVisible();
  expect(h.statuses.mock.calls.map(([cursor]) => cursor)).toEqual([
    undefined,
    undefined,
    latest.writtenAt,
    latest.writtenAt,
  ]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss inbox summary" }));
  expect(dismiss).toHaveBeenCalledOnce();
});
it("disconnects a connected agent from Mail settings", async () => {
  const baseline = await h.managed();
  h.managed.mockResolvedValue({
    ...baseline,
    profile: { ...baseline.profile, setupComplete: true },
    suggestions: [],
  });
  h.hosts.mockResolvedValue(activeHost);
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByText("Mail settings"));
  h.cancelHost.mockResolvedValueOnce({});
  fireEvent.click(await screen.findByRole("button", { name: "Disconnect this agent" }));
  await waitFor(() => expect(h.cancelHost).toHaveBeenCalledWith("host", 4));
});

it("opens a saved list, changes retention and read state, and returns to all lists", async () => {
  const profile = {
    interrupt: "when_it_cant_wait" as const,
    calibration: [],
    setupComplete: true,
    goal: "",
    instructions: "",
  };
  const list = { ...travelList, read: false };
  const data = { profile, lists: [list], decisions: [], suggestions: [], appliedPreferences: [] };
  h.managed.mockResolvedValue(data);
  h.markListRead.mockResolvedValue(list);
  h.updateList.mockResolvedValue(list);
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByText(/Travel · 0 · Unread/));
  await waitFor(() => expect(h.markListRead).toHaveBeenCalledWith(list.id, true, list.updatedAt));
  expect(screen.getByText("No messages yet.")).toBeVisible();
  fireEvent.click(screen.getByText("Edit details"));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
  fireEvent.click(screen.getByRole("switch", { name: "Keep permanently" }));
  await waitFor(() =>
    expect(h.updateList).toHaveBeenCalledWith(list.id, { retention: "permanent" }),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Mark read" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Mark read" }));
  await waitFor(() => expect(h.markListRead).toHaveBeenCalledWith(list.id, true));
  fireEvent.click(screen.getByRole("button", { name: "All review lists" }));
  expect(await screen.findByText(/Travel · 0 · Unread/)).toBeVisible();
});
it("recovers list preferences and opens the source of a linked message", async () => {
  const baseline = await h.managed();
  const id = "10000000-0000-4000-8000-000000000001";
  const list = {
    ...travelList,
    expiresAt: "2026-12-31T00:00:00Z",
    messages: [
      {
        messageId: "10000000-0000-4000-8000-000000000003",
        threadId: id,
        subject: "",
        sender: "Airline",
        receivedAt: travelList.updatedAt,
      },
    ],
  };
  h.managed.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
    ...baseline,
    profile: { ...baseline.profile, setupComplete: true },
    lists: [list],
    suggestions: [],
  });
  h.getThread.mockResolvedValueOnce(
    summary(id, {
      accountId: "10000000-0000-4000-8000-000000000002",
      mailboxIds: [],
      subject: "Flight details",
    }),
  );
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByRole("button", { name: "Retry loading Mail settings" }));
  fireEvent.click(await screen.findByText("Travel · 1"));
  expect(screen.getByText(/^Expires /)).toBeVisible();
  h.markListRead.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button", { name: "Mark unread" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t confirm the Mail change. Refresh and try again.",
      expect.anything(),
    ),
  );
  fireEvent.click(screen.getByText("No subject"));
  expect(await screen.findByRole("heading", { name: "Flight details" })).toBeVisible();
  expect(h.getThread).toHaveBeenCalledWith(id);
});
it("removes a learned habit with Undo and turns on a domain rule only after a yes", async () => {
  const profile = {
    interrupt: "when_it_cant_wait" as const,
    calibration: [],
    setupComplete: true,
    goal: "",
    instructions: "",
  };
  h.managed.mockResolvedValue({ profile, lists: [], decisions: [], suggestions: [] });
  const habit = {
    key: "needs_you:alex@friend.example",
    kind: "needs_you",
    sender: "alex@friend.example",
    summary: "Mail from alex@friend.example usually needs you.",
    signals: {},
  };
  const suggestion = {
    key: "not_needed_domain:deals.example",
    domain: "deals.example",
    summary: "Mail from anyone at deals.example usually doesn’t need you.",
    senders: ["ana@deals.example", "ben@deals.example", "cal@deals.example"],
  };
  const learned = { refreshedAt: null, habits: [habit], suggestions: [suggestion], rules: [] };
  h.learning.mockResolvedValue(learned);
  h.answerLearning.mockResolvedValue(learned);
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByText("Mail settings"));
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Remove: Mail from alex@friend.example usually needs you.",
    }),
  );
  await waitFor(() =>
    expect(h.answerLearning).toHaveBeenCalledWith({ key: habit.key, answer: "remove" }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith(
      "Preference removed",
      expect.objectContaining({ id: "toast-1", duration: 10_000 }),
    ),
  );
  const undo = h.toast.success.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  undo.action.onClick();
  undo.action.onClick();
  await waitFor(() =>
    expect(h.answerLearning).toHaveBeenCalledWith({ key: habit.key, answer: "restore" }),
  );
  expect(h.answerLearning.mock.calls.filter(([input]) => input.answer === "restore")).toHaveLength(
    1,
  );
  expect(h.answerLearning).not.toHaveBeenCalledWith({ key: suggestion.key, answer: "accept" });
  fireEvent.click(screen.getByRole("button", { name: "Yes, use this rule" }));
  await waitFor(() =>
    expect(h.answerLearning).toHaveBeenCalledWith({ key: suggestion.key, answer: "accept" }),
  );
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Rule on", expect.anything()));
  expect(screen.queryByText("Preference removed")).toBeNull();
  expect(screen.queryByText("Rule on")).toBeNull();
});

it("undoes removing a domain rule by turning the rule back on", async () => {
  const profile = {
    interrupt: "when_it_cant_wait" as const,
    calibration: [],
    setupComplete: true,
    goal: "",
    instructions: "",
  };
  h.managed.mockResolvedValue({ profile, lists: [], decisions: [], suggestions: [] });
  const rule = {
    key: "not_needed_domain:deals.example",
    domain: "deals.example",
    summary: "Mail from anyone at deals.example usually doesn’t need you.",
    senders: ["ana@deals.example", "ben@deals.example", "cal@deals.example"],
  };
  const learned = { refreshedAt: null, habits: [], suggestions: [], rules: [rule] };
  h.learning.mockResolvedValue(learned);
  h.answerLearning.mockResolvedValue(learned);
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByText("Mail settings"));
  fireEvent.click(await screen.findByRole("button", { name: `Remove: ${rule.summary}` }));
  await waitFor(() =>
    expect(h.answerLearning).toHaveBeenCalledWith({ key: rule.key, answer: "remove" }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Preference removed", expect.anything()),
  );
  const undo = h.toast.success.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  undo.action.onClick();
  await waitFor(() =>
    expect(h.answerLearning).toHaveBeenLastCalledWith({ key: rule.key, answer: "accept" }),
  );
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Answer undone", expect.anything()),
  );
  expect(h.answerLearning).not.toHaveBeenCalledWith({ key: rule.key, answer: "restore" });
});

it("adopts and removes a learned preference and saves the interrupt setting", async () => {
  const profile = {
    interrupt: "when_it_cant_wait" as const,
    calibration: [],
    setupComplete: true,
    goal: "",
    instructions: "",
  };
  const preference = { id: "mute", category: "promotion", summary: "Hide promotional offers" };
  h.managed.mockResolvedValue({
    profile,
    lists: [],
    decisions: [],
    suggestions: [preference],
    appliedPreferences: [preference],
  });
  h.adoptPreference.mockResolvedValue(profile);
  h.forgetPreference.mockResolvedValue(profile);
  render(wrap(<ManagedMailScreen />));
  fireEvent.click(await screen.findByRole("button", { name: "Use this preference" }));
  await waitFor(() => expect(h.adoptPreference).toHaveBeenCalledWith("mute"));
  fireEvent.click(screen.getByText("Mail settings"));
  fireEvent.click(await screen.findByRole("button", { name: "Remove preference" }));
  await waitFor(() => expect(h.forgetPreference).toHaveBeenCalledWith("mute"));
  expect(screen.getByRole("radio", { name: "Only when it can't wait" })).toBeChecked();
  fireEvent.click(screen.getByRole("radio", { name: "As it happens" }));
  fireEvent.click(screen.getByRole("button", { name: "Inbox goal, No goal" }));
  fireEvent.click(screen.getByRole("radio", { name: "Write my own" }));
  fireEvent.change(screen.getByLabelText("Custom goal"), {
    target: { value: "Protect focus time" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Inbox goal, Write my own" }));
  fireEvent.click(screen.getByRole("radio", { name: "Inbox zero" }));
  fireEvent.click(screen.getByRole("button", { name: "What should the agent do?, Not set" }));
  fireEvent.change(screen.getByLabelText("What should the agent do?"), {
    target: { value: "Group receipts" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await waitFor(() =>
    expect(h.saveProfile).toHaveBeenCalledWith({
      interrupt: "as_it_happens",
      setupComplete: true,
      goal: "Inbox zero",
      instructions: "Group receipts",
      enabledListIds: [],
    }),
  );
});
it("filters conversations by a managed list, clears its scope and opens selection from Inbox options", async () => {
  const baseline = await h.managed();
  h.managed.mockResolvedValue({ ...baseline, lists: [travelList] });
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inbox", heading: "All conversations" }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Travel" }));
  await waitFor(() =>
    expect(h.summaries).toHaveBeenCalledWith(expect.objectContaining({ listId: "travel" })),
  );
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  choose("Inbox options", "Mail settings");
  expect(h.push).toHaveBeenCalledWith("/settings/mail");
  choose("Inbox options", "Select messages");
  expect(await screen.findByText("0 selected")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(await screen.findByText("2 selected")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel selection" }));
  expect(await screen.findByRole("button", { name: "Inbox options" })).toBeVisible();
});

it("reviews the available inbox when no managed decision exists and keeps or archives each conversation", async () => {
  h.reviewStatus
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({ details: { openQuestions: [], latestReview: null } });
  render(wrap(<InboxReview />));
  fireEvent.click(await screen.findByRole("button", { name: "Retry Mail review" }));
  expect(await screen.findByText("No action required")).toBeVisible();
  expect(screen.getByText("No check-in yet")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Review inbox" }));
  await screen.findByText("Keep this conversation in your inbox?");
  fireEvent.click(screen.getByRole("button", { name: "Keep" }));
  h.update.mockResolvedValueOnce(confirmedThread("two", { mailboxIds: [] }));
  fireEvent.click(await screen.findByRole("button", { name: "Archive" }));
  expect(await screen.findByText("Inbox review complete.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(await screen.findByText("No action required")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Review inbox" }));
  expect(await screen.findByRole("button", { name: "Keep" })).toBeEnabled();
});

it("keeps browser selection and compose in the route and displays the selected conversation inline", async () => {
  const browser = {
    accountIds: ["personal"],
    query: "",
    thread: null,
    open: vi.fn(),
    writing: false,
    compose: vi.fn(),
    sender: "personal",
    composeAction: (
      <button type="button" onClick={() => browser.compose(true)}>
        New message
      </button>
    ),
  };
  const scoped = (thread: MailThreadSummary | null) =>
    wrap(<MailThreadList scope={{ kind: "inbox" }} browser={{ ...browser, thread }} />);
  const view = render(scoped(null));
  fireEvent.click(await screen.findByRole("button", { name: "New message" }));
  // The workspace header names the mailbox; the list does not repeat it.
  expect(screen.queryByText("Inbox")).toBeNull();
  expect(browser.compose).toHaveBeenCalledWith(true);
  fireEvent.click(await screen.findByRole("button", unreadRow));
  expect(browser.open).toHaveBeenCalledWith("one");
  h.update.mockResolvedValueOnce(confirmedThread("one", { unread: false }));
  view.rerender(scoped(summary("one", { unread: true })));
  await waitFor(() =>
    expect(h.update).toHaveBeenCalledWith("one", expect.objectContaining({ unread: false })),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(browser.open).toHaveBeenLastCalledWith(null);
});

it("explains an empty search, an empty snooze list and an unchosen split reader", async () => {
  h.accounts.mockResolvedValue({
    accounts: accounts.map((account) => ({ ...account, historyCoverage: "traversed" })),
  });
  h.summaries.mockResolvedValue([]);
  const browser = {
    accountIds: ["personal"],
    query: "nothing like this",
    thread: null,
    open: vi.fn(),
    writing: false,
    compose: vi.fn(),
    split: true,
  };
  const view = render(wrap(<MailThreadList scope={{ kind: "starred" }} browser={browser} />));
  expect(await screen.findByText("No matching messages")).toBeVisible();
  expect(screen.getByText("Try another search.")).toBeVisible();
  expect(screen.getByText("Select a conversation")).toBeVisible();
  expect(
    screen.getByText("Use j and k to move between conversations. Press l to reply later."),
  ).toBeVisible();
  view.unmount();
  client.clear();
  render(wrap(<MailThreadList scope={{ kind: "snoozed" }} />));
  expect(await screen.findByText("Nothing is snoozed")).toBeVisible();
  expect(screen.getByText("Conversations you snooze wait here until they return.")).toBeVisible();
});

it("opens Reply later from the row and leaves the ordinary snooze available", async () => {
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Reply later");
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByRole("heading", { name: "Reply later" })).toBeVisible();
  expect(within(sheet).getByRole("button", { name: "Remind me at this time" })).toBeVisible();
  fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
  expect(h.snooze).not.toHaveBeenCalled();
  choose("Actions for Board packet", "Snooze");
  expect(screen.getByRole("heading", { name: "Snooze" })).toBeVisible();
});

it("keeps Reply later feedback on Retry and clears it on an owner switch", async () => {
  h.snooze.mockRejectedValueOnce(rejection(429)).mockResolvedValueOnce(undefined);
  render(wrap(<InboxRoute />));
  await screen.findByRole("button", unreadRow);
  choose("Actions for Board packet", "Reply later");
  const sheet = await screen.findByRole("dialog");
  fireEvent.click(within(sheet).getByRole("button", { name: /Tomorrow morning/ }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith(
      "Couldn’t set reply reminder",
      expect.objectContaining({
        id: "toast-1",
        action: expect.objectContaining({ label: "Retry" }),
      }),
    ),
  );
  expect(screen.queryByText(/reply reminder/i)).toBeNull();
  await act(async () => undoOf(h.toast.error.mock.calls)?.onClick());
  expect(h.snooze).toHaveBeenCalledTimes(2);
  expect(h.toast.loading).toHaveBeenLastCalledWith("Setting reply reminder…");
  expect(h.toast.success).toHaveBeenCalledWith(
    "Reply reminder set",
    expect.objectContaining({ duration: 10000 }),
  );
  h.epoch++;
  undoOf(h.toast.success.mock.calls)?.onClick();
  expect(h.unsnooze).not.toHaveBeenCalled();
  expect(screen.queryByText(/reply reminder/i)).toBeNull();
});

it("uses Reply later only for the open browser thread and submits one hold after choosing a time", async () => {
  const open = vi.fn();
  const browser = {
    accountIds: ["personal"],
    query: "",
    open,
    writing: false,
    compose: vi.fn(),
    sender: "personal",
  };
  const show = (thread: MailThreadSummary | null, replying = false) =>
    wrap(<MailThreadList scope={{ kind: "inbox" }} browser={{ ...browser, thread, replying }} />);
  const view = render(show(null));
  const later = () => fireEvent.keyDown(document.body, { key: "l" });
  await screen.findByRole("button", unreadRow);
  later();
  expect(screen.queryByRole("heading", { name: "Reply later" })).toBeNull();
  view.rerender(show(summary("two"), true));
  later();
  expect(screen.queryByRole("heading", { name: "Reply later" })).toBeNull();
  view.rerender(show(summary("two")));
  let done = () => {};
  h.snooze.mockReturnValue(
    new Promise<void>((resolve) => {
      done = resolve;
    }),
  );
  later();
  const sheet = await screen.findByRole("dialog");
  expect(within(sheet).getByRole("heading", { name: "Reply later" })).toBeVisible();
  expect(h.snooze).not.toHaveBeenCalled();
  fireEvent.click(within(sheet).getByRole("button", { name: /Tomorrow morning/ }));
  expect(h.snooze).toHaveBeenCalledExactlyOnceWith("two", expect.any(String));
  later();
  expect(screen.queryByRole("heading", { name: "Reply later" })).toBeNull();
  expect(open).toHaveBeenCalledExactlyOnceWith(null);
  await act(async () => done());
  expect(h.snooze).toHaveBeenCalledTimes(1);
  expect(h.toast.success).toHaveBeenCalledWith(
    "Reply reminder set",
    expect.objectContaining({
      duration: 10000,
      id: "toast-1",
      description: snoozeTime(new Date(h.snooze.mock.calls[0][1]), new Date(), h.zone),
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledExactlyOnceWith("Setting reply reminder…");
  expect(screen.queryByText(/reply reminder/i)).toBeNull();
  const undo = undoOf(h.toast.success.mock.calls);
  await act(async () => {
    undo?.onClick();
    undo?.onClick();
  });
  expect(h.unsnooze).toHaveBeenCalledExactlyOnceWith("two");
  expect(h.toast.loading).toHaveBeenLastCalledWith("Removing reply reminder…");
  expect(h.toast.success).toHaveBeenLastCalledWith("Reply reminder removed", { id: "toast-1" });
  expect(screen.queryByText(/reply reminder/i)).toBeNull();
});

it("moves the browser reader with j, k and Escape only while nothing else owns the keys", async () => {
  const press = (key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const browser = {
    accountIds: ["personal"],
    query: "",
    open: vi.fn(),
    writing: false,
    compose: vi.fn(),
    sender: "personal",
  };
  type Props = Partial<typeof browser> & {
    thread?: MailThreadSummary | null;
    step?: (id: string) => void;
  };
  const scoped = (props: Props = {}) =>
    wrap(
      <MailThreadList scope={{ kind: "inbox" }} browser={{ ...browser, thread: null, ...props }} />,
    );
  const view = render(scoped());
  await screen.findByRole("button", unreadRow);
  // Nothing is open: Escape is left alone, and j opens the first conversation.
  expect(press("Escape")).toBe(false);
  expect(press("j")).toBe(true);
  expect(browser.open).toHaveBeenLastCalledWith("one");

  const step = vi.fn();
  view.rerender(scoped({ thread: summary("one"), step }));
  expect(press("j")).toBe(true);
  expect(step).toHaveBeenLastCalledWith("two");
  // The first conversation has nothing before it.
  expect(press("k")).toBe(false);
  expect(press("Escape")).toBe(true);
  expect(browser.open).toHaveBeenLastCalledWith(null);

  // Without a step handler the reader opens the next conversation directly.
  browser.open.mockClear();
  view.rerender(scoped({ thread: summary("two") }));
  expect(press("k")).toBe(true);
  expect(browser.open).toHaveBeenLastCalledWith("one");

  // A composer being written keeps the reader where it is.
  browser.open.mockClear();
  view.rerender(scoped({ thread: summary("two"), writing: true }));
  expect(press("k")).toBe(false);
  expect(browser.open).not.toHaveBeenCalled();
});

it.each(["available", "gone", "changed session"])(
  "handles a conversation notification when the source is %s",
  async (outcome) => {
    const id = "10000000-0000-4000-8000-000000000001";
    const target = summary(id, {
      accountId: "10000000-0000-4000-8000-000000000002",
      mailboxIds: [],
      subject: "From push",
    });
    h.params = { notification: "new-mail", mailThread: id };
    h.getThread.mockImplementationOnce(async () => {
      if (outcome === "changed session") h.epoch++;
      if (outcome !== "available") throw rejection(404);
      return target;
    });
    render(
      wrap(
        <InboxControls.Provider
          value={{ accountIds: undefined, title: "Inbox", heading: "All conversations" }}
        >
          <InboxRoute />
        </InboxControls.Provider>,
      ),
    );
    await waitFor(() =>
      expect(h.setParams).toHaveBeenCalledWith({
        notification: "",
        mailThread: "",
        mailDraft: "",
        reply: "",
      }),
    );
    expect(h.getThread).toHaveBeenCalledExactlyOnceWith(id);
    if (outcome === "available") {
      expect(await screen.findByRole("heading", { name: "From push" })).toBeVisible();
    } else {
      expect(screen.queryByRole("dialog")).toBeNull();
      if (outcome === "gone")
        expect(h.toast.error).toHaveBeenCalledWith("This conversation is no longer available.", {
          id: "mail-open-owner",
        });
      else expect(h.toast.error).not.toHaveBeenCalled();
    }
  },
);

it.each([
  { link: "a nudge", params: { reply: "1" }, body: "", subject: "Re: From widget" },
  {
    link: "Siri's saved draft",
    params: { mailDraft: "draft-9" },
    body: "Happy to sign Friday.",
    subject: "Re: Lease",
  },
  { link: "a draft that was already sent", params: { mailDraft: "gone" }, body: null, subject: "" },
])(
  "opens $link from a widget or Siri link on its conversation",
  async ({ params, body, subject }) => {
    const id = "10000000-0000-4000-8000-000000000001";
    h.params = { notification: "widget", mailThread: id, ...params };
    // A reply needs the person's own address on the conversation's account.
    h.accounts.mockResolvedValue({
      accounts: [
        ...accounts,
        {
          accountId: "10000000-0000-4000-8000-000000000002",
          label: "Home",
          email: "me@example.test",
          mailboxes: [],
        } as unknown as MailSetupAccount,
      ],
    });
    h.getThread.mockResolvedValueOnce(
      summary(id, {
        accountId: "10000000-0000-4000-8000-000000000002",
        subject: "From widget",
        mailboxIds: [],
      }),
    );
    h.drafts.mockResolvedValue([
      {
        accountId: "personal",
        body: "Happy to sign Friday.",
        cc: [],
        createdAt: "2026-12-07T10:00:00.000Z",
        id: "draft-9",
        reconciliationState: "none",
        sendClaimedAt: null,
        sendStatus: "draft",
        sentAt: null,
        subject: "Re: Lease",
        threadId: id,
        to: [{ address: "sender@example.test", name: null }],
        updatedAt: "2026-12-07T10:00:00.000Z",
      },
    ]);
    render(
      wrap(
        <InboxControls.Provider
          value={{ accountIds: undefined, title: "Inbox", heading: "All conversations" }}
        >
          <InboxRoute />
        </InboxControls.Provider>,
      ),
    );
    expect(await screen.findByRole("heading", { name: "From widget" })).toBeVisible();
    const message = () =>
      screen.queryByRole("textbox", { name: "Message" }) as HTMLTextAreaElement | null;
    if (body === null) {
      // Only the conversation opens; nothing is composed on the person's behalf.
      await waitFor(() => expect(h.setParams).toHaveBeenCalled());
      expect(message()).toBeNull();
      return;
    }
    await waitFor(() => expect(message()).toBeTruthy());
    expect(message()?.value).toBe(body);
    expect((screen.getByRole("textbox", { name: "Subject" }) as HTMLInputElement).value).toBe(
      subject,
    );
  },
);

const linkedThread = "10000000-0000-4000-8000-000000000001";
const savedDraft = (overrides: Partial<MailDraft> = {}): MailDraft => ({
  accountId: "personal",
  body: "Happy to sign Friday.",
  cc: [],
  createdAt: "2026-12-07T10:00:00.000Z",
  id: "draft-9",
  reconciliationState: "none",
  sendClaimedAt: null,
  sendStatus: "draft",
  sentAt: null,
  subject: "Re: Lease",
  threadId: linkedThread,
  to: [{ address: "sender@example.test", name: null }],
  updatedAt: "2026-12-07T10:00:00.000Z",
  ...overrides,
});
/** Opens a widget or Siri link to a saved draft. No account here has the person's own address. */
const openDraftLink = async () => {
  h.params = { notification: "widget", mailThread: linkedThread, mailDraft: "draft-9" };
  h.getThread.mockResolvedValueOnce(
    summary(linkedThread, {
      accountId: "10000000-0000-4000-8000-000000000002",
      subject: "From widget",
      mailboxIds: [],
    }),
  );
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inbox", heading: "All conversations" }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  expect(await screen.findByRole("heading", { name: "From widget" })).toBeVisible();
};
const draftMessage = () =>
  screen.queryByRole("textbox", { name: "Message" }) as HTMLTextAreaElement | null;
const errorsWith = (title: string) =>
  h.toast.error.mock.calls.filter(([message]) => message === title);
const retryOf = (title: string) => {
  const options = errorsWith(title).at(-1)?.[1] as { action?: { onClick: () => void } } | undefined;
  if (!options?.action) throw new Error(`No retry on “${title}”`);
  return options.action.onClick;
};

it("opens a saved draft from a link only once unsettled sends are restored, with a retry", async () => {
  forgetUnconfirmedSends();
  h.marksFail = true;
  h.drafts.mockResolvedValue([savedDraft()]);
  try {
    await openDraftLink();
    await waitFor(() => expect(errorsWith("Couldn’t load mail.")).toHaveLength(1));
    expect(errorsWith("Couldn’t load mail.")[0]?.[1]).toMatchObject({ id: "mail-read-retry" });
    // Nothing is composed, and the failure is reported only through Sonner.
    expect(draftMessage()).toBeNull();
    expect(screen.queryByText(/Couldn’t/)).toBeNull();

    h.marksFail = false;
    await act(async () => retryOf("Couldn’t load mail.")());
    // The saved draft opens as itself, without the person's own address on this account.
    await waitFor(() => expect(draftMessage()?.value).toBe("Happy to sign Friday."));
    expect(h.toast.success).toHaveBeenCalledWith("Mail loaded", { id: "mail-read-retry" });
  } finally {
    h.marksFail = false;
  }
});

it("opens only the conversation when the linked draft was already sent", async () => {
  // The person's own address is known, so only the sent check keeps the draft from opening.
  h.accounts.mockResolvedValue({
    accounts: [
      ...accounts,
      {
        accountId: "10000000-0000-4000-8000-000000000002",
        label: "Home",
        email: "me@example.test",
        mailboxes: [],
      } as unknown as MailSetupAccount,
    ],
  });
  h.drafts.mockResolvedValue([
    savedDraft({ sendStatus: "sent", sentAt: "2026-12-07T11:00:00.000Z" }),
  ]);
  await openDraftLink();
  await waitFor(() => expect(h.setParams).toHaveBeenCalled());
  // Give a wrongly accepted draft time to open once unsettled sends are restored.
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(draftMessage()).toBeNull();
  // Not even as a read-only record: the composer never opens on a sent draft.
  expect(screen.queryByText("Happy to sign Friday.")).toBeNull();
  expect(screen.queryByDisplayValue("Re: Lease")).toBeNull();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports a failed draft lookup with one Sonner error and opens the draft on retry", async () => {
  let fail = true;
  h.drafts.mockImplementation(async () => {
    if (fail) throw new Error("offline");
    return [savedDraft()];
  });
  await openDraftLink();
  await waitFor(() => expect(errorsWith("Couldn’t open the draft.")).toHaveLength(1));
  expect(errorsWith("Couldn’t open the draft.")[0]?.[1]).toMatchObject({ id: "mail-draft-link" });
  // A failed lookup is not "no draft": nothing is composed in its place, and no inline copy shows.
  expect(draftMessage()).toBeNull();
  expect(screen.queryByText(/Couldn’t/)).toBeNull();

  fail = false;
  await act(async () => retryOf("Couldn’t open the draft.")());
  await waitFor(() => expect(draftMessage()?.value).toBe("Happy to sign Friday."));
  expect(h.toast.loading).toHaveBeenCalledWith("Opening the draft…", { id: "mail-draft-link" });
  expect(h.toast.success).toHaveBeenCalledWith("Draft opened", { id: "mail-draft-link" });
});

/** The linked conversation's account, with the person's own address so Reply is offered. */
const withOwnAddress = () =>
  h.accounts.mockResolvedValue({
    accounts: [
      ...accounts,
      {
        accountId: "10000000-0000-4000-8000-000000000002",
        label: "Home",
        email: "me@example.test",
        mailboxes: [],
      } as unknown as MailSetupAccount,
    ],
  });
/** A draft link whose first lookup failed, with the lookup's next answers under the test's control. */
const failedDraftLink = async () => {
  let fail = true;
  h.drafts.mockImplementation(async () => {
    if (fail) throw new Error("offline");
    return [savedDraft()];
  });
  await openDraftLink();
  await waitFor(() => expect(errorsWith("Couldn’t open the draft.")).toHaveLength(1));
  return () => {
    fail = false;
  };
};

it("asks the reply being written before a draft Retry replaces it, and keeps it when declined", async () => {
  withOwnAddress();
  const recover = await failedDraftLink();
  fireEvent.click(await screen.findByRole("button", { name: "Conversation actions" }));
  fireEvent.click(await screen.findByRole("button", { name: "Reply" }));
  const typed = await waitFor(() => {
    const field = draftMessage();
    if (!field) throw new Error("No composer yet");
    return field;
  });
  fireEvent.change(typed, { target: { value: "My own words" } });
  recover();
  const ask = vi.spyOn(globalThis, "confirm").mockReturnValue(false);
  try {
    await act(async () => retryOf("Couldn’t open the draft.")());
    await waitFor(() =>
      expect(h.toast.info).toHaveBeenCalledWith("Kept the reply you’re writing.", {
        id: "mail-draft-link",
      }),
    );
    expect(ask).toHaveBeenCalledTimes(1);
    expect(draftMessage()?.value).toBe("My own words");
    expect(h.toast.success).not.toHaveBeenCalledWith("Draft opened", expect.anything());

    ask.mockReturnValue(true);
    await act(async () => retryOf("Couldn’t open the draft.")());
    // Confirmed: the saved draft mounts as its own composer, not inside the reply's state.
    await waitFor(() => expect(draftMessage()?.value).toBe("Happy to sign Friday."));
    expect(h.toast.success).toHaveBeenCalledWith("Draft opened", { id: "mail-draft-link" });
  } finally {
    ask.mockRestore();
  }
});

it("drops a draft Retry once its conversation has closed", async () => {
  const recover = await failedDraftLink();
  fireEvent.click(await screen.findByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("heading", { name: "From widget" })).toBeNull());
  recover();
  await act(async () => retryOf("Couldn’t open the draft.")());
  expect(h.toast.dismiss).toHaveBeenCalledWith("mail-draft-link");
  expect(h.toast.success).not.toHaveBeenCalledWith("Draft opened", expect.anything());
  expect(draftMessage()).toBeNull();
});

it("reports a draft Retry as opened only once its composer starts", async () => {
  // Unsettled sends cannot be restored on this device.
  forgetUnconfirmedSends();
  h.marksFail = true;
  try {
    const recover = await failedDraftLink();
    recover();
    await act(async () => retryOf("Couldn’t open the draft.")());
    // Unsettled sends could not be restored, so the same toast returns to the error with Retry.
    await waitFor(() => expect(errorsWith("Couldn’t open the draft.")).toHaveLength(2));
    expect(h.toast.success).not.toHaveBeenCalledWith("Draft opened", expect.anything());
    expect(errorsWith("Couldn’t load mail.")).toHaveLength(0);
    expect(draftMessage()).toBeNull();
    expect(screen.queryByText(/Couldn’t/)).toBeNull();

    h.marksFail = false;
    await act(async () => retryOf("Couldn’t open the draft.")());
    await waitFor(() => expect(draftMessage()?.value).toBe("Happy to sign Friday."));
    expect(h.toast.success).toHaveBeenCalledWith("Draft opened", { id: "mail-draft-link" });
  } finally {
    h.marksFail = false;
  }
});

it.each([
  { label: "Mark 1 conversation as read", unread: true, change: { unread: false } },
  { label: "Mark 1 conversation as unread", unread: false, change: { unread: true } },
  { label: "Archive 1 conversation", unread: false, change: { mailboxIds: [] } },
])("applies $label from the native Inbox selection toolbar", async ({ label, unread, change }) => {
  h.summaries.mockResolvedValue([summary("one", { unread })]);
  h.update.mockResolvedValueOnce(confirmedThread("one", change));
  render(
    wrap(
      <InboxControls.Provider
        value={{ accountIds: undefined, title: "Inbox", heading: "All conversations" }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  await screen.findByRole("button", { name: maya });
  hold(maya);
  fireEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() =>
    expect(h.update).toHaveBeenCalledExactlyOnceWith("one", {
      expectedUpdatedAt: "2026-11-09T12:00:00.000Z",
      ...change,
    }),
  );
  expect(await screen.findByRole("button", { name: "Inbox options" })).toBeVisible();
});

it("falls back from the account photo to its organization icon and then to the sender initial", async () => {
  const from = { name: "Maya Chen", address: "maya@example.org" };
  h.summaries.mockResolvedValue([summary("one", { from })]);
  render(
    wrap(
      <InboxControls.Provider
        value={{
          accountIds: undefined,
          title: "Inbox",
          heading: "All conversations",
          photos: new Map([[from.address, "https://photos.example.org/maya"]]),
        }}
      >
        <InboxRoute />
      </InboxControls.Provider>,
    ),
  );
  const row = await screen.findByRole("button", { name: maya });
  const image = () => within(row).getByRole("presentation");
  expect(image()).toHaveAttribute("src", "https://photos.example.org/maya");
  fireEvent.error(image());
  expect(image()).toHaveAttribute("src", "https://icons.duckduckgo.com/ip3/example.org.ico");
  fireEvent.error(image());
  expect(within(row).queryByRole("presentation")).toBeNull();
  expect(within(row).getByText("M")).toBeVisible();
});

it("shows the agent's read receipt only inside the conversation and supplies an unnamed attachment label", async () => {
  h.agentSeenAt = "2026-11-09T12:00:00Z";
  h.messages.mockResolvedValue([
    message("m1", {
      attachments: [{ id: "file", size: 20, filename: "", contentType: "text/plain" }],
    }),
  ]);
  h.summaries.mockResolvedValue([summary("one")]);
  render(wrap(<InboxRoute />));
  const source = await screen.findByRole("button", { name: maya });
  expect(screen.queryByRole("button", { name: "Seen by agent" })).toBeNull();
  fireEvent.click(source);
  fireEvent.click(await screen.findByRole("button", { name: "Seen by agent" }));
  expect(h.toast.info).toHaveBeenCalledWith(expect.stringContaining("Seen by agent ·"));
  expect(await screen.findByText("Untitled attachment")).toBeVisible();
});

it("explains when the first inbox summary will appear and allows dismissing it", () => {
  const dismiss = vi.fn();
  render(wrap(<InboxStatus latest={null} inset={0} dismiss={dismiss} />));
  expect(
    screen.getByText("Your agent will post an update after its first inbox review."),
  ).toBeVisible();
  expect(screen.queryByRole("button", { name: "View summary history" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss inbox summary" }));
  expect(dismiss).toHaveBeenCalledOnce();
});
