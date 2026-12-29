// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MailComposer } from "./composer";
import { newStart } from "./draft-logic";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ platform: { OS: "web" }, pending: false }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: h.platform,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() }, usePreventRemove: vi.fn() }));
vi.mock("sonner-native", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../tasks/ui", () => ({ confirm: vi.fn() }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: "owner" } },
    session: { epoch: () => 0, api: () => ({}) },
  }),
}));
vi.mock("./data", () => ({
  useMail: () => ({ owner: "owner", epoch: 0 }),
  useMailAccounts: () => ({
    data: [{ accountId: "personal", label: "Personal", email: "me@example.test", mailboxes: [] }],
  }),
}));
vi.mock("./drafts", () => ({
  sendUnconfirmed: () => false,
  useDraftWrites: () => ({ pending: h.pending }),
}));
vi.mock("./private-snippets", () => ({
  PrivateSnippets: () => null,
  unfinishedSnippet: () => false,
  useComposerSnippets: () => ({ snippets: [] }),
}));
afterEach(() => {
  cleanup();
  h.platform.OS = "web";
  h.pending = false;
});

/** Whether the browser would ask before a refresh or a closed tab. */
const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
const write = (label: string, value: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } });

it("asks before a refresh drops a message being written, and only then", () => {
  const view = render(<MailComposer start={newStart("personal")} close={vi.fn()} />);
  expect(asks()).toBe(false);
  write("Subject", "Board packet");
  expect(asks()).toBe(true);
  write("Subject", "");
  expect(asks()).toBe(false);
  write("Message", "See you at ten.");
  expect(asks()).toBe(true);
  view.unmount();
  expect(asks()).toBe(false);
});

it("asks while the message is still being saved", () => {
  h.pending = true;
  render(<MailComposer start={newStart("personal")} close={vi.fn()} />);
  expect(asks()).toBe(true);
});
