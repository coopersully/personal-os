// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { useContext } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { InboxControls } from "./inbox-controls";
import { MailNavigation } from "./mail-navigation.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-router/native-tabs", () => ({
  NativeTabs: Object.assign(
    ({ children }: PropsWithChildren) => (
      <>
        <div role="tablist">{children}</div>
        {useContext(InboxControls)?.heading}
        {useContext(InboxControls)?.compose}
      </>
    ),
    {
      Trigger: Object.assign(
        ({
          name,
          hidden,
          accessibilityLabel,
          children,
        }: {
          name: string;
          hidden?: boolean;
          accessibilityLabel: string;
          children: React.ReactNode;
        }) => (
          <button
            hidden={hidden}
            type="button"
            role="tab"
            aria-label={accessibilityLabel}
            onClick={() => (nav.path = "/mail/" + name)}
          >
            {children}
          </button>
        ),
        {
          Icon: () => null,
          Label: ({ children }: PropsWithChildren) => children,
          Badge: ({ children }: PropsWithChildren) => children,
        },
      ),
    },
  ),
}));
const nav = vi.hoisted(() => ({ path: "/mail" }));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("expo-router", () => ({
  usePathname: () => nav.path,
  router: { navigate: vi.fn() },
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({ ink: "black", secondary: "gray" }),
  workspaceColor: () => "pink",
}));
vi.mock("../../components/icons", () => ({ Icon: () => null, icons: {}, selectedIcons: {} }));
vi.mock("../settings/data", () => ({ useSettingsResource: () => ({ data: [] }) }));
vi.mock("./filter-menu.ios", () => ({
  MailFilterMenu: ({
    title,
    choices,
  }: {
    title: string;
    choices: { id: string; name: string; checked: boolean; toggle(): void }[];
  }) => (
    <>
      <span>{title}</span>
      {choices.map((c) => (
        <label key={c.id}>
          <input type="checkbox" checked={c.checked} onChange={c.toggle} />
          {c.name}
        </label>
      ))}
    </>
  ),
}));
const unread = vi.hoisted(() => ({ count: 0 }));
const queue = vi.hoisted(() => ({ rows: [] as unknown[], deferrals: { data: {} } }));
vi.mock("../decisions/mail-queue", () => ({ useMailQueue: () => queue }));
const host = vi.hoisted(() => ({ active: true }));
vi.mock("./data", () => ({
  useMailUpkeep: () => ({ data: { schedules: host.active ? [{ state: "active" }] : [] } }),
  useMail: () => ({ owner: "me" }),
  useMailAccounts: () => ({
    data: [
      {
        accountId: "a",
        label: "Cooper",
        mailboxes: [
          { role: "inbox", unreadCount: unread.count },
          { role: "archive", unreadCount: 80 },
        ],
        email: "personal@example.test",
      },
      { accountId: "b", label: "Cooper", mailboxes: [], email: "work@example.test" },
    ],
  }),
}));
vi.mock("./composer", () => ({
  MailComposer: ({ start }: { start: { form: { accountId: string } } }) => (
    <span>Compose from {start.form.accountId}</span>
  ),
}));
afterEach(() => {
  cleanup();
  nav.path = "/mail";
});
it("starts with every inbox checked, updates the dock title and composes from the selected account", async () => {
  const view = render(<MailNavigation />);
  expect(screen.getByRole("checkbox", { name: "All inboxes" })).toBeChecked();
  const personal = screen.getByRole("checkbox", {
    name: "personal@example.test",
  }) as HTMLInputElement;
  const work = screen.getByRole("checkbox", { name: "work@example.test" }) as HTMLInputElement;
  expect(personal.checked && work.checked).toBe(true);
  fireEvent.click(personal);
  expect(screen.getAllByText("work@example.test")).toHaveLength(2);
  fireEvent.click(screen.getByRole("tab", { name: "New message" }));
  view.rerender(<MailNavigation />);
  expect(screen.getByText("Compose from b")).toBeTruthy();
  fireEvent.click(work);
  expect(screen.getByText("no inboxes")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "All inboxes" }));
  expect(personal.checked && work.checked).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Scheduled" }));
  expect(screen.getByRole("checkbox", { name: "Scheduled" })).toBeChecked();
  expect(screen.getByRole("tab", { name: "Decisions" })).toBeTruthy();
  expect(screen.getAllByRole("tab").map((t) => t.getAttribute("aria-label"))).toEqual([
    "Decisions",
    "Inbox",
    "Chat",
    "New message",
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

it("counts only unread mail in selected inboxes", () => {
  unread.count = 12;
  try {
    render(<MailNavigation />);
    expect(screen.getByRole("tab", { name: "Inbox, 12 unread" })).toHaveTextContent("12");
    fireEvent.click(screen.getByRole("checkbox", { name: "personal@example.test" }));
    expect(screen.getByRole("tab", { name: "Inbox" })).not.toHaveTextContent("12");
  } finally {
    unread.count = 0;
  }
});

it("shows Inbox and Chat without a Mail automation", () => {
  host.active = false;
  try {
    render(<MailNavigation />);
    expect(screen.queryByRole("tab", { name: "Decisions" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Chat" })).toBeTruthy();
  } finally {
    host.active = true;
  }
});
