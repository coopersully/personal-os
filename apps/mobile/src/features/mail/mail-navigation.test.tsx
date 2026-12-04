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
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 20 }) }));
vi.mock("expo-router", () => ({
  Stack: () => useContext(InboxControls)?.heading,
  usePathname: () => "/mail",
  router: { navigate: vi.fn() },
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({ ink: "black", secondary: "gray" }),
  workspaceColor: () => "pink",
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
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
const queue = vi.hoisted(() => ({ rows: [] as unknown[], deferrals: { data: {} } }));
vi.mock("../decisions/mail-queue", () => ({ useMailQueue: () => queue }));
vi.mock("./data", () => ({
  useMail: () => ({ owner: "me" }),
  useMailAccounts: () => ({
    data: [
      { accountId: "a", label: "Cooper", mailboxes: [], email: "personal@example.test" },
      { accountId: "b", label: "Cooper", mailboxes: [], email: "work@example.test" },
    ],
  }),
}));
vi.mock("./composer", () => ({
  MailComposer: ({ start }: { start: { form: { accountId: string } } }) => (
    <span>Compose from {start.form.accountId}</span>
  ),
}));
afterEach(cleanup);
it("starts with every inbox checked, updates the dock title and composes from the selected account", async () => {
  render(<MailNavigation />);
  expect(screen.getByRole("checkbox", { name: "All Inboxes" })).toBeChecked();
  const personal = screen.getByRole("checkbox", {
    name: "personal@example.test",
  }) as HTMLInputElement;
  const work = screen.getByRole("checkbox", { name: "work@example.test" }) as HTMLInputElement;
  expect(personal.checked && work.checked).toBe(true);
  fireEvent.click(personal);
  expect(screen.getAllByText("work@example.test")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "New message" }));
  expect(screen.getByText("Compose from b")).toBeTruthy();
  fireEvent.click(work);
  expect(screen.getByText("No Inboxes")).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "All Inboxes" }));
  expect(personal.checked && work.checked).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Scheduled" }));
  expect(screen.getByRole("checkbox", { name: "Scheduled" })).toBeChecked();
  expect(screen.getByRole("tab", { name: "Decisions" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Agent Chat" }));
  expect((await import("expo-router")).router.navigate).toHaveBeenCalledWith("/mail/chat");
});

it("announces the pending count and removes the badge when the queue clears", () => {
  queue.rows = [{}, {}];
  const view = render(<MailNavigation />);
  expect(screen.getByRole("tab", { name: "Decisions, 2 pending" })).toHaveTextContent("2");
  queue.rows = [];
  view.rerender(<MailNavigation />);
  expect(screen.getByRole("tab", { name: "Decisions" })).not.toHaveTextContent("2");
});
