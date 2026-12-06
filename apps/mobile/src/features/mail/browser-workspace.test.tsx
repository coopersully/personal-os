// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  accountIds: string[];
  thread: { id: string } | null;
  open: (id: string | null) => void;
  step?: (id: string) => void;
  split?: boolean;
  writing: boolean;
  reply?: (open: boolean) => void;
};
const h = vi.hoisted(() => ({
  search: "",
  navigate: vi.fn(),
  toast: vi.fn(),
  back: vi.fn(),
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

vi.mock("react-native", () => ({
  View: ({
    children,
    style,
    accessibilityLabel,
  }: PropsWithChildren<{ style?: { flexDirection?: string }; accessibilityLabel?: string }>) => (
    <section aria-label={accessibilityLabel} data-direction={style?.flexDirection}>
      {children}
    </section>
  ),
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel: string }) => (
    <span role="progressbar" aria-label={accessibilityLabel} />
  ),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../../theme", () => ({ spacing: { page: 16, xs: 4 }, useTheme: () => ({}) }));
vi.mock("@personal-os/web/expo-host", () => ({
  useRendererLocation: () => ({ pathname: "/mail", search: h.search }),
  useRendererNavigate: () => h.navigate,
  RendererLink: ({ to, children }: PropsWithChildren<{ to: string }>) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => h.selected }));
vi.mock("./data", () => ({
  useMail: () => ({ api: {}, owner: "owner" }),
  useMailAccounts: () => ({
    data: [
      {
        accountId: work,
        label: "Work",
        mailboxes: [{ id: receipts, name: "Receipts", role: "custom" }],
      },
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
vi.mock("./thread-list", () => ({
  MailThreadList: (props: { scope: MailScope; browser: BrowserProps }) => {
    h.list = props;
    return <p>{props.browser.split ? "split list" : "phone list"}</p>;
  },
}));

const show = (search: string) => {
  h.search = search;
  return render(<BrowserMailWorkspace />);
};
const list = () => {
  if (!h.list) throw new Error("The thread list did not render.");
  return h.list;
};

beforeEach(() => {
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
    show(`?account=${work}&mailbox=${receipts}&view=snoozed&q=invoice`);
    expect(list().scope).toEqual({
      kind: "mailbox",
      mailboxId: receipts,
      title: "Receipts",
      account: "Work",
      filter: "snoozed",
    });
    expect(list().browser).toMatchObject({ query: "invoice", accountIds: [work], split: false });
    expect(screen.getByLabelText("Mail account")).toHaveValue(work);
    expect(screen.getByLabelText("Mailbox folder")).toHaveValue(receipts);
    expect(screen.getByLabelText("Show")).toHaveValue("snoozed");
    expect(screen.getByRole("option", { name: "Drafts" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Review lists" })).toHaveAttribute(
      "href",
      "/mail/managed",
    );
  });

  it("writes each control back into the address", () => {
    show(`?account=${work}&mailbox=${receipts}&unread=1`);
    fireEvent.change(screen.getByLabelText("Search mail"), { target: { value: "receipt" } });
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&mailbox=${receipts}&unread=1&q=receipt`,
      { replace: true },
    );
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "starred" } });
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&mailbox=${receipts}&view=starred`,
      undefined,
    );
    // Another account's view cannot keep this account's mailbox.
    fireEvent.change(screen.getByLabelText("Mail account"), { target: { value: home } });
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${home}&unread=1`, undefined);
    fireEvent.change(screen.getByLabelText("Mail account"), { target: { value: "all" } });
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?mailbox=${receipts}&unread=1`, undefined);
    fireEvent.change(screen.getByLabelText("Mailbox folder"), { target: { value: "inbox" } });
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?account=${work}&unread=1`, undefined);
  });

  it("names several accounts and lists drafts for them", () => {
    show(`?account=${work}&account=${home}&view=drafts`);
    expect(screen.getByLabelText("Mail account")).toHaveValue("several");
    expect(screen.getByRole("option", { name: "2 accounts" })).toBeDisabled();
    expect(screen.getByText(`drafts for ${work},${home}`)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mailbox folder"), { target: { value: receipts } });
    expect(h.navigate).toHaveBeenLastCalledWith(
      `/mail?account=${work}&account=${home}&mailbox=${receipts}`,
      undefined,
    );
  });
});

describe("the desktop split view", () => {
  it("opens from the address and toggles without leaving the list", () => {
    show(`?mailbox=${receipts}&layout=desktop`);
    expect(screen.getByText("split list")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Split view" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Split view" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?mailbox=${receipts}`, { replace: true });
    cleanup();
    show(`?mailbox=${receipts}`);
    fireEvent.click(screen.getByRole("button", { name: "Split view" }));
    expect(h.navigate).toHaveBeenLastCalledWith(`/mail?mailbox=${receipts}&layout=desktop`, {
      replace: true,
    });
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

describe("draft conversations (NOH-163)", () => {
  it("keeps a conversation open beside the drafts list, with its reply in the address", () => {
    h.selected = { data: { id: thread }, isPending: false, isError: false, error: null };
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
    expect(screen.getByLabelText("Drafts")).toHaveAttribute("data-direction", "row");
    expect(screen.getByText(`reader ${thread}`)).toBeInTheDocument();
    view.unmount();
    show(`?thread=${thread}&view=drafts`);
    expect(screen.getByLabelText("Drafts")).toHaveAttribute("data-direction", "column");
    cleanup();
    // With no conversation open, the split view keeps the list-only layout.
    h.selected = { data: undefined, isPending: false, isError: false, error: null };
    show("?view=drafts&layout=desktop");
    expect(screen.getByLabelText("Drafts")).toHaveAttribute("data-direction", "column");
    expect(screen.queryByText(/^reader/)).toBeNull();
  });

  it("lists drafts for every account when a mailbox is written beside them, as the web reader does", () => {
    show(`?mailbox=${receipts}&view=drafts`);
    expect(screen.getByText("drafts for every account")).toBeInTheDocument();
    expect(screen.getByLabelText("Mailbox folder")).toHaveValue("inbox");
    expect(screen.getByRole("option", { name: "Drafts" })).not.toBeDisabled();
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
