// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useContext } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceClearance } from "../../components/workspace-clearance";
import { InboxControls } from "./inbox-controls";
import { MailNavigation } from "./mail-navigation.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-haptics", () => ({ selectionAsync: vi.fn() }));
vi.mock("../../components/page-bar-backdrop", () => ({ PageBarBackdrop: () => null }));
vi.mock("../../navigation/workspace-motion", () => ({ useWorkspaceMotion: () => null }));
vi.mock("../../navigation/use-stable-pan", () => ({ useStablePan: () => ({}) }));
vi.mock("../finances/conversation-unread", () => ({ useAssistantBadge: () => undefined }));
vi.mock("react-native-safe-area-context", async () => ({
  SafeAreaInsetsContext: (await import("react")).createContext({ bottom: 0 }),
  useSafeAreaInsets: () => ({ bottom: 34 }),
}));
const nav = vi.hoisted(() => ({
  path: "/mail",
  empty: false,
  scheduled: false,
  navigate: vi.fn(),
  setParams: vi.fn(),
  replace: vi.fn(),
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  return { ...native, Platform: { OS: "ios" }, Animated: { View: native.View } };
});
vi.mock("expo-router", () => ({
  usePathname: () => nav.path,
  router: nav,
  Stack: () => {
    const controls = useContext(InboxControls);
    return (
      <>
        <output aria-label="Page clearance">{useContext(WorkspaceClearance)}</output>
        {controls?.views.map((view) => (
          <button
            key={view.id}
            type="button"
            aria-pressed={controls.chosen === view.id}
            onClick={() => controls.choose(view.id)}
          >
            {view.title}
          </button>
        ))}
        <button type="button" onClick={() => controls?.choose("my-list")}>
          My list
        </button>
        <output aria-label="Scope">{JSON.stringify(controls?.scope)}</output>
        {controls?.compose}
        <output aria-label="Sender photos">
          {JSON.stringify(Array.from(controls?.photos ?? []))}
        </output>
        <output aria-label="Swipe actions">{JSON.stringify(controls?.swipe)}</output>
      </>
    );
  },
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({ ink: "black", secondary: "gray" }),
  workspaceColor: () => "pink",
  motion: { fade: 180 },
}));
vi.mock("../../components/icons", () => ({ Icon: () => null, icons: {}, selectedIcons: {} }));
const resources = vi.hoisted(() => ({
  connectors: [] as { id: string; email: string | null; avatarUrl: string | null }[],
  workspace: undefined as unknown,
}));
vi.mock("../settings/data", () => ({
  useSettingsResource: (key: string) => ({
    data: key === "connectors" ? resources.connectors : resources.workspace,
  }),
}));
const unread = vi.hoisted(() => ({ count: 0 }));
const queue = vi.hoisted(() => ({ rows: [] as unknown[] }));
const host = vi.hoisted(() => ({ active: true }));
vi.mock("../decisions/mail-asking", () => ({
  useMailDecisionCount: () => ({
    agent: { active: host.active, pending: false },
    count: queue.rows.length,
  }),
}));
vi.mock("./data", () => ({
  useMailUpkeep: () => ({ data: { schedules: host.active ? [{ state: "active" }] : [] } }),
  useMail: () => ({ owner: "me" }),
  useMailAccounts: () => ({
    isSuccess: true,
    data: nav.empty
      ? []
      : [
          {
            accountId: "a",
            label: "Cooper",
            mailboxes: [
              { name: "INBOX", role: "inbox", unreadCount: unread.count },
              { name: "Archive", role: "archive", unreadCount: 80 },
            ],
            provider: "imap",
            email: "personal@example.test",
          },
          {
            accountId: "b",
            label: "Cooper",
            mailboxes: nav.scheduled ? [{ id: "later", name: "Scheduled" }] : [],
            provider: "google",
            email: "work@example.test",
          },
        ],
  }),
}));
vi.mock("./composer", () => ({
  MailComposer: ({
    start,
    close,
  }: {
    start: { form: { accountId: string } };
    close: () => void;
  }) => (
    <button type="button" onClick={close}>
      Compose from {start.form.accountId}
    </button>
  ),
}));
afterEach(() => {
  cleanup();
  nav.path = "/mail";
  nav.empty = false;
  nav.scheduled = false;
  resources.connectors = [];
  resources.workspace = undefined;
  nav.navigate.mockClear();
  nav.setParams.mockClear();
  nav.replace.mockClear();
});
it("offers every view first, always across every inbox, and opens the folder each one names", () => {
  const view = render(<MailNavigation />);
  const names = () => screen.getAllByRole("button").map((button) => button.textContent);
  expect(names().slice(0, 12)).toEqual([
    "All",
    "Unread",
    "Starred",
    "Main",
    "Updates",
    "Snoozed",
    "Sent",
    "Drafts",
    "Archive",
    "Spam",
    "Trash",
    "My list",
  ]);
  const scope = () => JSON.parse(screen.getByLabelText("Scope").textContent ?? "");
  expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  expect(scope()).toEqual({ kind: "inbox" });
  for (const [name, kind] of [
    ["Unread", "unread"],
    ["Main", "inbox"],
    ["Trash", "trash"],
    ["Updates", "inbox"],
    ["Starred", "starred"],
    ["My list", "inbox"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name }));
    expect(scope()).toEqual({ kind });
  }
  // Scheduled is offered once a mailbox holds scheduled mail.
  nav.scheduled = true;
  view.rerender(<MailNavigation />);
  fireEvent.click(screen.getByRole("button", { name: "Scheduled" }));
  expect(scope()).toEqual({ kind: "scheduled", mailboxIds: ["later"] });
});

it("composes from the first inbox and keeps the tabs in order", () => {
  const view = render(<MailNavigation />);
  fireEvent.click(screen.getByRole("button", { name: "New message" }));
  expect(nav.navigate).toHaveBeenCalledWith("/mail/compose");
  nav.path = "/mail/compose";
  view.rerender(<MailNavigation />);
  expect(screen.getByText("Compose from a")).toBeTruthy();
  expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label"))).toEqual([
    "Decisions",
    "Inbox",
    "Sorted",
    "Chat",
  ]);
});

it("announces the pending count and removes the badge when the queue clears", () => {
  queue.rows = [{}, {}];
  const view = render(<MailNavigation />);
  expect(screen.getByRole("tab", { name: "Decisions, 2 pending" })).toHaveTextContent("2");
  queue.rows = [];
  view.rerender(<MailNavigation />);
  expect(screen.getByRole("tab", { name: "Decisions" })).not.toHaveTextContent("2");
});

it("never badges the inbox with an unread count, which is not an ask", () => {
  unread.count = 12;
  try {
    render(<MailNavigation />);
    expect(screen.getByRole("tab", { name: "Inbox" })).not.toHaveTextContent("12");
  } finally {
    unread.count = 0;
  }
});

it("has only Inbox and Sorted until a Mail agent brings Decisions and Chat", () => {
  host.active = false;
  try {
    render(<MailNavigation />);
    expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label"))).toEqual([
      "Inbox",
      "Sorted",
    ]);
    expect(screen.getByRole("button", { name: "New message" })).toBeTruthy();
    expect(screen.getByLabelText("Page clearance")).not.toHaveTextContent(/^0$/);
  } finally {
    host.active = true;
  }
});

it("brings Decisions without an agent only while a new sender waits", () => {
  host.active = false;
  queue.rows = [{}];
  nav.path = "/mail/review";
  try {
    const view = render(<MailNavigation />);
    expect(screen.getByRole("tab", { name: "Decisions, 1 pending" })).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Chat" })).toBeNull();
    nav.path = "/mail";
    queue.rows = [];
    view.rerender(<MailNavigation />);
    expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"))).toEqual([
      "Inbox",
      "Sorted",
    ]);
  } finally {
    host.active = true;
    queue.rows = [];
  }
});

it("returns to the originating conversation tab when compose closes or loses its sending account", () => {
  nav.path = "/mail/review";
  const view = render(<MailNavigation />);
  fireEvent.click(screen.getByRole("button", { name: "New message" }));
  nav.path = "/mail/compose";
  view.rerender(<MailNavigation />);
  fireEvent.click(screen.getByRole("button", { name: "Compose from a" }));
  expect(nav.navigate).toHaveBeenCalledWith("/mail/review");
  nav.empty = true;
  view.rerender(<MailNavigation />);
  expect(nav.replace).toHaveBeenCalledWith("/mail/review");
  expect(screen.queryByText("Compose from a")).toBeNull();
});
it("caps the decision badge at 99+ while announcing the exact count", () => {
  unread.count = 123;
  queue.rows = Array.from({ length: 101 }, () => ({}));
  try {
    render(<MailNavigation />);
    expect(screen.getByRole("tab", { name: "Inbox" })).not.toHaveTextContent("99+");
    expect(screen.getByRole("tab", { name: "Decisions, 101 pending" })).toHaveTextContent("99+");
  } finally {
    unread.count = 0;
    queue.rows = [];
  }
});

it("binds swipe preferences and usable account photos to the inbox", () => {
  resources.workspace = {
    workspace: "mail",
    preferences: { swipeLeft: "star", swipeRight: "archive" },
  };
  resources.connectors = [
    { id: "a", email: " Personal@Example.Test ", avatarUrl: "https://account.example.org/maya" },
    { id: "b", email: "work@example.test", avatarUrl: "http://account.example.org/work" },
    { id: "unknown", email: null, avatarUrl: null },
  ];
  render(<MailNavigation />);
  expect(JSON.parse(screen.getByLabelText("Sender photos").textContent ?? "")).toEqual([
    ["personal@example.test", "https://account.example.org/maya"],
  ]);
  expect(JSON.parse(screen.getByLabelText("Swipe actions").textContent ?? "")).toEqual({
    left: "star",
    right: "archive",
  });
});

it("keeps one tab list and disables Compose without a sender", () => {
  nav.empty = true;
  render(<MailNavigation />);
  expect(screen.getAllByRole("tablist")).toHaveLength(1);
  const compose = screen.getByRole("button", { name: "New message" });
  expect(compose).toBeDisabled();
  fireEvent.click(compose);
  expect(nav.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Chat" }));
  expect(nav.navigate).toHaveBeenCalledWith("/mail/chat");
});

it("clears one home indicator, dock row and fade in Inbox and keeps Chat free of the fade", () => {
  const view = render(<MailNavigation />);
  expect(screen.getByLabelText("Page clearance")).toHaveTextContent("150");
  fireEvent.click(screen.getByRole("tab", { name: "Chat" }));
  expect(nav.navigate).toHaveBeenCalledWith("/mail/chat");
  nav.path = "/mail/chat";
  view.rerender(<MailNavigation />);
  expect(screen.getByLabelText("Page clearance")).toHaveTextContent("78");
  expect(screen.getByRole("tab", { name: "Chat" })).toHaveAttribute("aria-pressed", "true");
});
