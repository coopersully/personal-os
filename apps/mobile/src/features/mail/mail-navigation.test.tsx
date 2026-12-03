// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MailNavigation } from "./mail-navigation.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 20 }) }));
vi.mock("expo-router", () => ({
  Stack: () => null,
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
vi.mock("@expo/ui/swift-ui/modifiers", () => ({
  accessibilityLabel: vi.fn(),
  menuActionDismissBehavior: vi.fn(),
}));
vi.mock("@expo/ui/swift-ui", () => ({
  Host: ({ children }: PropsWithChildren) => children,
  RNHostView: ({ children }: PropsWithChildren) => children,
  Menu: ({ label, children }: PropsWithChildren<{ label: ReactNode }>) => (
    <>
      {label}
      {children}
    </>
  ),
  Toggle: ({
    label,
    isOn,
    onIsOnChange,
  }: {
    label: string;
    isOn: boolean;
    onIsOnChange: (v: boolean) => void;
  }) => (
    <label>
      <input type="checkbox" checked={isOn} onChange={(e) => onIsOnChange(e.target.checked)} />
      {label}
    </label>
  ),
}));
vi.mock("./data", () => ({
  useMail: () => ({ owner: "me" }),
  useMailAccounts: () => ({
    data: [
      { accountId: "a", label: "Cooper", email: "personal@example.test" },
      { accountId: "b", label: "Cooper", email: "work@example.test" },
    ],
  }),
}));
vi.mock("./composer", () => ({
  MailComposer: ({ start }: { start: { form: { accountId: string } } }) => (
    <span>Compose from {start.form.accountId}</span>
  ),
}));
afterEach(cleanup);
it("starts with every inbox checked, updates the dock title and composes from the selected account", () => {
  render(<MailNavigation />);
  expect(screen.getByText(/All Inboxes/)).toBeTruthy();
  const personal = screen.getByRole("checkbox", {
    name: "personal@example.test",
  }) as HTMLInputElement;
  const work = screen.getByRole("checkbox", { name: "work@example.test" }) as HTMLInputElement;
  expect(personal.checked && work.checked).toBe(true);
  fireEvent.click(personal);
  expect(screen.getByText(/work@example.test ⌄/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "New message" }));
  expect(screen.getByText("Compose from b")).toBeTruthy();
  fireEvent.click(work);
  expect(screen.getByText(/No Inboxes/)).toBeTruthy();
});
