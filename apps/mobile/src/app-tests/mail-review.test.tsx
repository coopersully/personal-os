// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Platform } from "../../test/native";
import MailReview from "../app/(workspaces)/mail/review";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
const h = vi.hoisted(() => ({
  upkeep: { data: undefined as undefined | { schedules: { state: string }[] }, isPending: true },
  push: vi.fn(),
}));
vi.mock("../features/mail/data", () => ({ useMailUpkeep: () => h.upkeep }));
vi.mock("expo-router", () => ({
  router: { push: h.push },
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue</a>,
}));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../components/settings-accent", () => ({
  SettingsAccentProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../components/row-actions", () => ({
  RowActions: ({
    label,
    actions,
  }: {
    label: string;
    actions: { id: string; label: string; onPress: () => void }[];
  }) => (
    <nav aria-label={label}>
      {actions.map((action) => (
        <button key={action.id} type="button" onClick={action.onPress}>
          {action.label}
        </button>
      ))}
    </nav>
  ),
}));
vi.mock("../features/decisions/finance-decisions", () => ({
  WorkspaceDecisions: ({ workspace }: { workspace: string }) => <p>{workspace} decisions</p>,
}));

beforeEach(() => {
  h.upkeep = { data: undefined, isPending: true };
  h.push.mockReset();
});
afterEach(() => {
  cleanup();
  Platform.OS = "web";
});

it("waits for the mail host before deciding the review page", () => {
  const { container } = render(<MailReview />);
  expect(container).toBeEmptyDOMElement();
});

it("sends an account without an active mail host back to Mail", () => {
  h.upkeep = { data: { schedules: [{ state: "paused" }] }, isPending: false };
  render(<MailReview />);
  expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/mail");
  expect(screen.queryByText("mail decisions")).toBeNull();
});

it.each(["ios", "web"])("lists mail decisions with shortcuts on %s", (os) => {
  Platform.OS = os;
  h.upkeep = { data: { schedules: [{ state: "active" }] }, isPending: false };
  render(<MailReview />);
  expect(screen.getByRole("heading", { name: "Decisions" })).toBeVisible();
  expect(screen.getByText("mail decisions")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Review lists" }));
  expect(h.push).toHaveBeenLastCalledWith("/mail/managed");
  fireEvent.click(screen.getByRole("button", { name: "Mail settings" }));
  expect(h.push).toHaveBeenLastCalledWith("/settings/mail");
});
