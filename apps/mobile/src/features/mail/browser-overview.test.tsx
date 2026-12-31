// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserMailOverview } from "./browser-overview.web";
import { updatesView } from "./inbox-controls";
import { takeInboxView } from "./inbox-visit";

type Outside = {
  open(thread: string): void;
  inbox(view: string, text: string): void;
  composeAction: ReactNode;
};
const h = vi.hoisted(() => ({
  navigate: vi.fn(),
  save: vi.fn((text: string) => (text ? "saved" : "")),
  accounts: [] as object[],
  mac: undefined as (() => void) | null | undefined,
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("@personal-os/web/renderer", () => ({ useRendererNavigate: () => h.navigate }));
vi.mock("../shell/mac-window", () => ({
  useMacCompose: (run: (() => void) | null) => {
    h.mac = run;
  },
}));
vi.mock("./account-identity", () => ({ defaultMailSender: (rows: object[]) => rows[0] }));
vi.mock("./browser-compose-action.web", () => ({
  BrowserComposeAction: ({ onPress }: { onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      New message
    </button>
  ),
}));
vi.mock("./data", () => ({
  useMail: () => ({ owner: "me", epoch: 0 }),
  useMailAccounts: () => ({ data: h.accounts }),
}));
vi.mock("./private-search", () => ({ usePrivateMailSearch: () => ({ save: h.save }) }));
vi.mock("./thread-list", () => ({
  MailThreadList: ({
    grouped,
    above,
    below,
    outside,
  }: {
    grouped: boolean;
    above: ReactNode;
    below: ReactNode;
    outside: Outside;
  }) => (
    <main>
      {above}
      {grouped && <p>Groups</p>}
      {below}
      <button type="button" onClick={() => outside.open("t1")}>
        Letter
      </button>
      <button type="button" onClick={() => outside.inbox("receipt", "")}>
        Receipts
      </button>
      <button type="button" onClick={() => outside.inbox("all", "rent")}>
        Search
      </button>
      {outside.composeAction}
    </main>
  ),
}));

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const open = () =>
  render(<BrowserMailOverview above={<p>Decisions</p>} below={<p>You decided</p>} />);

beforeEach(() => {
  vi.clearAllMocks();
  h.accounts = [{ id: "work" }];
  takeInboxView();
});
afterEach(cleanup);

it("puts decisions over the groups and what was decided under them", () => {
  open();
  expect([...screen.getByRole("main").querySelectorAll("p")].map((p) => p.textContent)).toEqual([
    "Decisions",
    "Groups",
    "You decided",
  ]);
});

it("opens a conversation, a kind of filed mail and a search in the inbox", () => {
  open();
  press("Letter");
  expect(h.navigate).toHaveBeenLastCalledWith("/mail?thread=t1");
  press("Receipts");
  expect(h.navigate).toHaveBeenLastCalledWith("/mail");
  expect(takeInboxView()).toBe(updatesView("receipt"));
  press("Search");
  expect(h.save).toHaveBeenLastCalledWith("rent");
  expect(h.navigate).toHaveBeenLastCalledWith("/mail?q=saved");
  expect(takeInboxView()).toBeUndefined();
});

it("writes a new message from the button and the Mac menu, once an account can send", () => {
  open();
  press("New message");
  expect(h.navigate).toHaveBeenLastCalledWith("/mail?compose=new");
  h.navigate.mockClear();
  h.mac?.();
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/mail?compose=new");
  cleanup();
  h.accounts = [];
  open();
  expect(h.mac).toBeNull();
});
