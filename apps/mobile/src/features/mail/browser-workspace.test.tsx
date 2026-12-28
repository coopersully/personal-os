// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserMailWorkspace } from "./browser-workspace.web";
import { guardConversationComposer } from "./composer-guard";
import type { MailScope } from "./logic";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

const work = "f1000000-0000-4000-8000-0000000000a1";
const home = "f1000000-0000-4000-8000-0000000000a2";
const receipts = "f1000000-0000-4000-8000-0000000000b1";
const thread = "f1000000-0000-4000-8000-0000000000c1";
const next = "f1000000-0000-4000-8000-0000000000c2";

type BrowserProps = {
  query: string;
  search: (next: string, ids?: string[]) => void;
  accountIds: string[];
  thread: { id: string } | null;
  open: (id: string | null) => void;
  step?: (id: string) => void;
  split?: boolean;
  writing: boolean;
  compose?: (open: boolean) => void;
  composeAction?: unknown;
  reply?: (open: boolean) => void;
};
const h = vi.hoisted(() => ({
  search: "",
  workGone: false,
  pendingAccounts: false,
  threadEnabled: false,
  navigate: vi.fn(),
  toast: vi.fn(),
  back: vi.fn(),
  width: 390,
  layout: "split" as "split" | "single",
  measure: (_width: number) => {},
  selected: {} as Record<string, unknown>,
  list: undefined as undefined | { scope: MailScope; browser: BrowserProps },
  reader: undefined as
    | undefined
    | {
        thread: { id: string };
        close: () => void;
        replying?: { open: boolean; set: (open: boolean) => void };
      },
}));

vi.mock("../../components/forms/form-rows", () => ({
  Action: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("react-native", () => ({
  View: ({
    children,
    style,
    accessibilityLabel,
    onLayout,
  }: PropsWithChildren<{
    style?: { flexDirection?: string };
    accessibilityLabel?: string;
    onLayout?: (event: { nativeEvent: { layout: { width: number } } }) => void;
  }>) => {
    if (onLayout) h.measure = (width) => onLayout({ nativeEvent: { layout: { width } } });
    return (
      <section aria-label={accessibilityLabel} data-direction={style?.flexDirection}>
        {children}
      </section>
    );
  },
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  useWindowDimensions: () => ({ width: h.width, height: 800 }),
  ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <span role="progressbar" aria-label={accessibilityLabel} />
  ),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../theme", () => ({ spacing: { page: 16, xs: 4 }, useTheme: () => ({}) }));
vi.mock("@personal-os/web/renderer", () => ({
  useRendererLocation: () => ({ pathname: "/mail", search: h.search }),
  useRendererNavigate: () => h.navigate,
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/settings-accent", () => ({ useSettingsAccent: () => "#c00" }));
vi.mock("./filter-menu", () => ({
  MailFilterMenu: ({
    title,
    choices,
  }: {
    title: string;
    choices: { id: string; name: string; checked: boolean; toggle(): void }[];
  }) => (
    <fieldset aria-label={title}>
      {choices.map((choice) => (
        <button
          key={choice.id}
          type="button"
          aria-pressed={choice.checked}
          onClick={() => choice.toggle()}
        >
          {choice.name}
        </button>
      ))}
    </fieldset>
  ),
}));
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return {
    ...createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query"),
    useQuery: ({ enabled }: { enabled: boolean }) => {
      h.threadEnabled = enabled;
      return h.selected;
    },
  };
});
vi.mock("./data", () => ({
  useMail: () => ({ api: {}, owner: "owner" }),
  useMailConversationLayout: () => h.layout,
  useMailAccounts: () => ({
    data: h.pendingAccounts
      ? undefined
      : [
          ...(h.workGone
            ? []
            : [
                {
                  accountId: work,
                  capabilities: { read: "available" },
                  label: "Work",
                  mailboxes: [{ id: receipts, name: "Receipts", role: "custom" }],
                },
              ]),
          { accountId: home, label: "Home", mailboxes: [] },
        ],
  }),
}));
vi.mock("./composer", () => ({ MailComposer: () => <p>composer</p> }));
vi.mock("./draft-logic", () => ({ newStart: (sender: string) => ({ sender }) }));
vi.mock("./mailboxes", () => ({
  MailboxesScreen: ({ accountIds }: { accountIds: string[] }) => (
    <p>drafts for {accountIds.join(",") || "every account"}</p>
  ),
}));
vi.mock("./reader", () => ({
  MailReader: (props: {
    thread: { id: string };
    close: () => void;
    replying?: { open: boolean; set: (open: boolean) => void };
  }) => {
    h.reader = props;
    return <p>reader {props.thread.id}</p>;
  },
}));
vi.mock("./thread-list", async () => {
  const { useContext } = await import("react");
  const { InboxControls } = await import("./inbox-controls");
  return {
    MailThreadList: (props: { scope: MailScope; browser: BrowserProps }) => {
      h.list = props;
      const controls = useContext(InboxControls);
      return (
        <div>
          {controls?.heading}
          <p>{props.browser.split ? "split list" : "phone list"}</p>
        </div>
      );
    },
  };
});

const show = (search: string) => {
  h.search = search;
  return render(<BrowserMailWorkspace />);
};
const list = () => {
  if (!h.list) throw new Error("The thread list did not render.");
  return h.list;
};

beforeEach(() => {
  h.width = 390;
  h.workGone = false;
  h.pendingAccounts = false;
  h.layout = "split";
  h.selected = { data: undefined, isPending: false, isError: false, error: null };
  h.list = undefined;
  h.reader = undefined;
  vi.stubGlobal("history", { back: h.back });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("addresses", () => {
  it("canonicalizes a server search link and legacy filters with a history replace", () => {
    show(`?view=all&thread=${thread}`);
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(`/mail?thread=${thread}`, {
      replace: true,
    });
    cleanup();
    h.navigate.mockClear();
    show("?view=starred&unread=1");
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/mail?view=starred", { replace: true });
    cleanup();
    h.navigate.mockClear();
    show(`?account=${work}&mailbox=${receipts}&unread=1`);
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("sends an unreadable address to the default list", () => {
    show("?thread=nope");
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/mail", { replace: true });
    expect(h.list).toBeUndefined();
  });

  it("combines accounts, a mailbox, a scope and a search into one list", () => {
    const view = show(`?account=${work}&mailbox=${receipts}&view=snoozed&q=invoice`);
    expect(list().scope).toEqual({
      kind: "mailbox",
      mailboxId: receipts,
      title: "Receipts",
      account: "Work",
      filter: "snoozed",
    });
    expect(list().browser).toMatchObject({ query: "invoice", accountIds: [work], split: false });
    list().browser.search("invoice from:ada");
    const url = new URL(String(h.navigate.mock.calls.at(-1)?.[0]), "https://example.test");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      account: work,
      mailbox: receipts,
      view: "snoozed",
      q: expect.stringMatching(/^~mail-search-/u),
    });
    // The address holds a random hex id, which can spell “ada” but never “from”.
    expect(url.href).not.toMatch(/invoice|from/);
    h.search = url.search;
    view.rerender(<BrowserMailWorkspace />);
    expect(list().browser.query).toBe("invoice from:ada");
    list().browser.open(thread);
    const opened = String(h.navigate.mock.calls.at(-1)?.[0]);
    expect(opened).not.toMatch(/invoice|from/);
    expect(new URL(opened, "https://example.test").searchParams.get("q")).toBe(
      url.searchParams.get("q"),
    );
    view.unmount();
    show(url.search);
    expect(screen.getByText("Search expired. Clear it to search again.")).toBeTruthy();
  });

  it("pins the saved Mail view to one inbox and refuses its stale route after removal", () => {
    const view = show("");
    list().browser.search("intent:receipt from:private", [work]);
    const url = new URL(String(h.navigate.mock.calls.at(-1)?.[0]), "https://example.test");
    expect(url.href).not.toMatch(/private|receipt/);
    h.search = url.search;
    view.rerender(<BrowserMailWorkspace />);
    expect(list().browser).toMatchObject({
      accountIds: [work],
      query: "intent:receipt from:private",
    });
    h.workGone = true;
    view.rerender(<BrowserMailWorkspace />);
    expect(screen.getByText(/A selected inbox is unavailable/)).toBeVisible();
  });

  it("keeps a private Mail search in its originating inbox and history entry", () => {
    const view = show(`?account=${work}`);
    list().browser.search("filename:contract.pdf");
    const route = new URL(String(h.navigate.mock.calls.at(-1)?.[0]), "https://example.test");
    h.search = route.search;
    view.rerender(<BrowserMailWorkspace />);
    expect(list().browser.query).toBe("filename:contract.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(h.navigate).toHaveBeenLastCalledWith("/mail", undefined);
    h.search = `${route.search.replace(work, home)}&thread=${thread}&compose=reply`;
    view.rerender(<BrowserMailWorkspace />);
    expect(screen.getByText("Search expired. Clear it to search again.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${home}`, { replace: true });
    h.search = route.search;
    view.rerender(<BrowserMailWorkspace />);
    expect(list().browser.query).toBe("filename:contract.pdf");
    expect(JSON.stringify(h.navigate.mock.calls)).not.toContain("contract");
  });

  it("waits for the selected inbox before opening a cached conversation or composing", () => {
    h.pendingAccounts = true;
    h.selected = {
      data: { id: thread, accountId: work },
      isPending: false,
      isError: false,
      error: null,
    };
    const view = show(`?account=${work}&thread=${thread}&view=drafts&compose=reply`);
    expect(screen.getByRole("progressbar", { name: "Checking inboxes" })).toBeVisible();
    expect(h.threadEnabled).toBe(false);
    expect(screen.queryByText(`reader ${thread}`)).toBeNull();
    expect(screen.queryByText("composer")).toBeNull();
    h.pendingAccounts = false;
    view.rerender(<BrowserMailWorkspace />);
    expect(h.threadEnabled).toBe(true);
    expect(screen.getByText(`reader ${thread}`)).toBeVisible();
  });

  it.each(["", "&view=drafts"])("rejects a linked reply outside the selected inbox %s", (view) => {
    h.selected = { data: { id: thread, accountId: home }, isPending: false, error: null };
    show(`?account=${work}&thread=${thread}${view}&compose=reply`);
    expect(screen.getByText("Conversation unavailable in the selected inboxes.")).toBeVisible();
    expect(h.list).toBeUndefined();
    expect(h.reader).toBeUndefined();
    expect(screen.queryByText("composer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Return to selected inboxes" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${work}${view}`, { replace: true });
  });

  it("blocks a mailbox and sender outside the selected inbox before loading a thread", () => {
    show(`?account=${home}&mailbox=${receipts}&thread=${thread}&compose=new`);
    expect(screen.getByText("Mailbox unavailable in the selected inboxes.")).toBeVisible();
    expect(h.threadEnabled).toBe(false);
    expect(h.list).toBeUndefined();
    expect(screen.queryByText("composer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Return to selected inboxes" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${home}`, { replace: true });
  });

  it("keeps a missing selected inbox separate from All inboxes through sync", () => {
    const view = show(`?account=${work}`);
    list().browser.search("invoice filename:older.pdf");
    h.search = new URL(String(h.navigate.mock.calls.at(-1)?.[0]), "https://example.test").search;
    h.workGone = true;
    view.rerender(<BrowserMailWorkspace />);
    expect(
      screen.getByText("A selected inbox is unavailable. Reconnect it or choose another inbox."),
    ).toBeVisible();
    expect(screen.queryByText("phone list")).toBeNull();
    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${home}`, undefined);
    h.workGone = false;
    view.rerender(<BrowserMailWorkspace />);
    expect(list().browser).toMatchObject({
      query: "invoice filename:older.pdf",
      accountIds: [work],
    });
  });

  it("shows the iPhone filter line instead of form fields and writes each choice to the address", () => {
    show(`?account=${work}&mailbox=${receipts}&unread=1`);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Split view" })).toBeNull();
    expect(screen.getByRole("group", { name: "Receipts" })).toBeInTheDocument();
    expect(screen.getByText("in")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Work" })).toBeInTheDocument();
    // A view leaves the mailbox, as the workspace header's view menu does.
    fireEvent.click(screen.getByRole("button", { name: "Starred" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${work}&view=starred`, undefined);
    // Another account's view cannot keep this account's mailbox; adding every inbox is all.
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?mailbox=${receipts}&unread=1`, undefined);
    // The last chosen inbox stays: the address cannot name none.
    h.navigate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Work" }));
    expect(h.navigate).not.toHaveBeenCalled();
    cleanup();
    show("?view=sent");
    expect(screen.getByRole("group", { name: "Sent" })).toBeInTheDocument();
    expect(screen.getByText("across")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "all inboxes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${work}&view=sent`, undefined);
    // A new message leaves the list's filters in the address.
    expect(list().browser.composeAction).toBeTruthy();
    list().browser.compose?.(true);
    expect(h.navigate).toHaveBeenLastCalledWith("/mail?view=sent&compose=new", undefined);
  });

  it("lists drafts for several accounts and composes from a floating action", () => {
    show(`?account=${work}&account=${home}&view=drafts`);
    expect(screen.getByText(`drafts for ${work},${home}`)).toBeInTheDocument();
    // An explicit pair stays pinned even when it covers every current inbox.
    expect(screen.getByRole("group", { name: "2 inboxes" })).toBeInTheDocument();
    for (const name of ["Home", "Work"])
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All inboxes" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    fireEvent.click(screen.getByRole("button", { name: "New message" }));
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&account=${home}&view=drafts&compose=new`,
      undefined,
    );
    fireEvent.click(screen.getByRole("button", { name: "All inboxes" }));
    expect(h.navigate).toHaveBeenLastCalledWith("/mail?view=drafts", undefined);
    cleanup();
    show("?view=drafts");
    expect(screen.getByRole("group", { name: "all inboxes" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "All inboxes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("drafts for every account")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New message" }));
    expect(h.navigate).toHaveBeenLastCalledWith("/mail?view=drafts&compose=new", undefined);
    cleanup();
    show(`?account=${work}&view=drafts&compose=new`);
    expect(screen.getByText("composer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New message" })).toBeNull();
  });
});

describe("the desktop split view", () => {
  it("opens on a wide window by default and from the address on any window", () => {
    show(`?mailbox=${receipts}`);
    expect(screen.getByText("phone list")).toBeInTheDocument();
    cleanup();
    show(`?mailbox=${receipts}&layout=desktop`);
    expect(screen.getByText("split list")).toBeInTheDocument();
    cleanup();
    h.width = 1280;
    show(`?mailbox=${receipts}`);
    expect(screen.getByText("split list")).toBeInTheDocument();
    // The address is not rewritten: reload keeps following the window and the preference.
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("shows one pane when the sidebar and agent chat leave too little room for two", () => {
    h.width = 1100;
    show(`?mailbox=${receipts}`);
    act(() => h.measure(464));
    expect(screen.getByText("phone list")).toBeInTheDocument();
    act(() => h.measure(804));
    expect(screen.getByText("split list")).toBeInTheDocument();
  });

  it("follows the account's single-pane layout until the address asks for the split", () => {
    h.width = 1280;
    h.layout = "single";
    show(`?mailbox=${receipts}`);
    expect(screen.getByText("phone list")).toBeInTheDocument();
    cleanup();
    show(`?mailbox=${receipts}&layout=desktop`);
    expect(screen.getByText("split list")).toBeInTheDocument();
  });

  it("moves between conversations with a history replace", () => {
    h.selected = { data: { id: thread }, isPending: false, isError: false, error: null };
    show(`?thread=${thread}&layout=desktop`);
    list().browser.step?.(next);
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${next}&layout=desktop`, {
      replace: true,
    });
  });
});

describe("returning to the originating mailbox on phone", () => {
  it("goes back to the list a conversation was opened from", () => {
    const view = show(`?account=${work}&mailbox=${receipts}&view=starred&q=receipt`);
    list().browser.open(thread);
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&mailbox=${receipts}&thread=${thread}&view=starred&q=receipt`,
      { replace: false },
    );
    h.search = `?account=${work}&mailbox=${receipts}&thread=${thread}&view=starred&q=receipt`;
    view.rerender(<BrowserMailWorkspace />);
    list().browser.open(null);
    expect(h.back).toHaveBeenCalledOnce();
  });

  it("replaces a directly entered conversation with its mailbox", () => {
    show(`?mailbox=${receipts}&thread=${thread}&unread=1`);
    list().browser.open(null);
    expect(h.back).not.toHaveBeenCalled();
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?mailbox=${receipts}&unread=1`, {
      replace: true,
    });
  });
});

describe("a conversation that cannot be read", () => {
  it("returns a stale conversation to its list with one notice", () => {
    h.selected = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new ApiClientError({ code: "not_found", message: "Gone", status: 404 }),
    };
    show(`?mailbox=${receipts}&thread=${thread}&view=sent`);
    expect(h.toast).toHaveBeenCalledExactlyOnceWith("This conversation is no longer available.");
    expect(h.navigate).toHaveBeenCalledExactlyOnceWith(`/mail?mailbox=${receipts}&view=sent`, {
      replace: true,
    });
    expect(screen.queryByText("Conversation unavailable.")).toBeNull();
  });

  it("keeps any other failure open to a retry", () => {
    const refetch = vi.fn();
    h.selected = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new Error("offline"),
      refetch,
    };
    show(`?thread=${thread}`);
    expect(h.toast).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Return to mailbox" }));
    expect(h.navigate).toHaveBeenLastCalledWith("/mail", { replace: true });
  });

  it("shows progress while a conversation opens", () => {
    h.selected = { data: undefined, isPending: true, isError: false, error: null };
    show(`?thread=${thread}`);
    expect(screen.getByRole("progressbar", { name: "Opening conversation" })).toBeInTheDocument();
  });
});

describe("leaving a conversation with a reply in it", () => {
  it("asks the reply before opening, stepping to or closing another conversation", () => {
    const asked: (() => void)[] = [];
    const release = guardConversationComposer((proceed) => asked.push(proceed));
    try {
      show(`?thread=${thread}&compose=reply`);
      list().browser.open(next);
      list().browser.step?.(next);
      list().browser.open(null);
      list().browser.open(thread);
      // Nothing moved: each move waits for the reply, and the open conversation is no move.
      expect(h.navigate).not.toHaveBeenCalled();
      expect(asked).toHaveLength(3);
      // The person agrees to discard it: the move happens and the reply ends with it.
      asked[0]?.();
      expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${next}`, { replace: true });
      // Changing the reply alone leaves the conversation where it is and asks nothing.
      list().browser.reply?.(false);
      expect(asked).toHaveLength(3);
      expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${thread}`, undefined);
    } finally {
      release();
    }
    // With no reply open, nothing is asked.
    h.navigate.mockClear();
    list().browser.open(next);
    expect(h.navigate).toHaveBeenCalledTimes(1);
  });
});

describe("a new message and the open conversation", () => {
  it("asks the reply before a new message takes the reader's place", () => {
    const asked: (() => void)[] = [];
    const release = guardConversationComposer((proceed) => asked.push(proceed));
    try {
      show(`?thread=${thread}&compose=reply`);
      list().browser.compose?.(true);
      expect(h.navigate).not.toHaveBeenCalled();
      asked[0]?.();
      expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${thread}&compose=new`, undefined);
    } finally {
      release();
    }
  });

  it("opens the chosen conversation in place of the new message", () => {
    show("?compose=new");
    list().browser.open(thread);
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${thread}`, { replace: true });
    cleanup();
    // The conversation it covers can be chosen again too.
    show(`?thread=${thread}&compose=new`);
    list().browser.open(thread);
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?thread=${thread}`, { replace: true });
  });
});

describe("draft conversations (NOH-163)", () => {
  it("keeps a conversation open beside the drafts list, with its reply in the address", () => {
    h.selected = {
      data: { id: thread, accountId: work },
      isPending: false,
      isError: false,
      error: null,
    };
    show(`?account=${work}&thread=${thread}&view=drafts&compose=reply`);
    expect(screen.getByText(`drafts for ${work}`)).toBeInTheDocument();
    expect(screen.getByText(`reader ${thread}`)).toBeInTheDocument();
    expect(h.list).toBeUndefined();
    expect(h.reader?.replying?.open).toBe(true);
    h.reader?.replying?.set(false);
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&thread=${thread}&view=drafts`,
      undefined,
    );
    h.reader?.close();
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${work}&view=drafts`, {
      replace: true,
    });
  });

  it("puts the drafts list beside the conversation in the split view only", () => {
    h.selected = { data: { id: thread }, isPending: false, isError: false, error: null };
    const view = show(`?thread=${thread}&view=drafts&layout=desktop`);
    expect(screen.getByLabelText("Drafts", { selector: "section" })).toHaveAttribute(
      "data-direction",
      "row",
    );
    expect(screen.getByText(`reader ${thread}`)).toBeInTheDocument();
    view.unmount();
    show(`?thread=${thread}&view=drafts`);
    expect(screen.getByLabelText("Drafts", { selector: "section" })).toHaveAttribute(
      "data-direction",
      "column",
    );
    cleanup();
    // With no conversation open, the split view keeps the list-only layout.
    h.selected = { data: undefined, isPending: false, isError: false, error: null };
    show("?view=drafts&layout=desktop");
    expect(screen.getByLabelText("Drafts", { selector: "section" })).toHaveAttribute(
      "data-direction",
      "column",
    );
    expect(screen.queryByText(/^reader/)).toBeNull();
  });

  it("lists drafts for every account when a mailbox is written beside them, as the web reader does", () => {
    show(`?mailbox=${receipts}&view=drafts`);
    expect(screen.getByText("drafts for every account")).toBeInTheDocument();
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe("a conversation that went away with a reply in it", () => {
  it("asks the reply before returning to the list, and offers the way back if kept", () => {
    const asked: (() => void)[] = [];
    const release = guardConversationComposer((proceed) => asked.push(proceed));
    try {
      h.selected = {
        data: { id: thread },
        isPending: false,
        isError: true,
        error: new ApiClientError({ code: "not_found", message: "Gone", status: 404 }),
      };
      show(`?thread=${thread}&view=drafts&compose=reply`);
      // Nothing unmounts until the reply agrees: the person keeps editing here.
      expect(asked).toHaveLength(1);
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.toast).not.toHaveBeenCalled();
      expect(screen.getByText(`reader ${thread}`)).toBeInTheDocument();
      expect(screen.getByText("This conversation is no longer available.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      // Agreeing returns to the list with the one notice.
      asked[0]?.();
      expect(h.toast).toHaveBeenCalledExactlyOnceWith("This conversation is no longer available.");
      expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/mail?view=drafts", { replace: true });
    } finally {
      release();
    }
  });
});
