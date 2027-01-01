// @vitest-environment jsdom
import type { Note, NoteBlock, NoteField } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileDataProvider } from "../tasks/data";
import { NotesAbout } from "./about";
import { CollectionShelf } from "./collection-shelf";
import { CollectionsPage, PagesPage, RecentPage, TrashPage } from "./list-pages";
import { mapLimit, neighbors, placesAround } from "./map";
import { MarkdownSheet } from "./markdown-sheet";
import { line, notePage, notesServer, record, refused, uuid } from "./notes.test-support";
import { newNote } from "./open";
import { NotePage } from "./page-screen";
import { setNoteSearch } from "./search";

const h = vi.hoisted(() => ({
  server: undefined as unknown as ReturnType<typeof import("./notes.test-support").notesServer>,
  auth: {} as object,
  user: {},
  params: {} as Record<string, string>,
  href: "/notes",
  header: {} as { menu?: { id: string; onPress: () => void }[]; detail?: { onBack: () => void } },
  color: "#007f3d" as string | null,
  // How wide what is drawn is told to be, and the system's theme.
  width: 0,
  theme: "light",
  push: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  leave: vi.fn(),
  copy: vi.fn(),
  pictures: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "toast"),
  dismiss: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", async () => {
  const [native, { useEffect }] = await Promise.all([
    import("../../../test/native"),
    import("react"),
  ]);
  return {
    ...native,
    useColorScheme: () => h.theme,
    View: ({
      onLayout,
      ...props
    }: Parameters<typeof native.View>[0] & { onLayout?: (event: object) => void }) => {
      useEffect(() => {
        if (h.width) onLayout?.({ nativeEvent: { layout: { width: h.width, y: 0 } } });
      }, []);
      return <native.View {...props} />;
    },
  };
});
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-glass-effect", () => ({
  isLiquidGlassAvailable: () => false,
  GlassView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-webview", () => ({ WebView: () => <div data-testid="result" /> }));
vi.mock("expo-image", () => ({
  Image: ({
    source,
    accessibilityLabel,
  }: {
    source: { uri: string };
    accessibilityLabel: string;
  }) => <img src={source.uri} alt={accessibilityLabel} />,
}));
vi.mock("./choose-pictures", () => ({ choosePictures: h.pictures, picturesFrom: vi.fn() }));
vi.mock("../../components/dropdown", async () => ({
  ...(await import("../../../test/dropdown")),
  DropdownSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
  DropdownRowFace: ({ item }: { item: { label: string } }) => <span>{item.label}</span>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/app-toaster", () => ({ AppToaster: () => null }));
vi.mock("../../components/keyboard-scroll-view", () => ({
  KeyboardScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  KeyboardSheetBody: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: (header: typeof h.header) => {
    h.header = header;
  },
}));
vi.mock("../appearance/look-editor", () => ({
  LookSheet: ({
    record,
    onClose,
  }: {
    record: { change: (look: object) => Promise<boolean> };
    onClose: () => void;
  }) => (
    <button
      type="button"
      onClick={async () => {
        if (await record.change({ icon: "travel", color: h.color })) onClose();
      }}
    >
      Pick a look
    </button>
  ),
}));
vi.mock("../tasks/date-field", () => ({
  DateField: ({
    label,
    onChange,
    onClose,
  }: {
    label: string;
    onChange: (value: string) => void;
    onClose: () => void;
  }) => (
    <button
      type="button"
      onClick={() => {
        onChange("2026-12-25");
        onClose();
      }}
    >
      Pick {label}
    </button>
  ),
}));
vi.mock("../auth/context", () => {
  const session = { api: () => h.server.api, epoch: () => 1 };
  const auth = { state: { status: "signedIn", user: h.user }, session };
  return { useOptionalAuth: () => null, useAuth: () => ({ ...auth, state: h.auth }) };
});
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push, back: vi.fn(), replace: h.replace },
    useNavigation: () => ({ setParams: h.setParams }),
    useLocalSearchParams: () => h.params,
    useUnstableGlobalHref: () => h.href,
    useFocusEffect: (effect: () => undefined) => useEffect(effect, [effect]),
  };
});
vi.mock("../../navigation/leave-to", () => ({ leaveTo: h.leave }));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("./copy-text", () => ({ copyText: h.copy }));

let owner = 0;
const show = (node: ReactNode) => render(<MobileDataProvider>{node}</MobileDataProvider>);
const open = (id: string, more: Record<string, string> = {}) => {
  h.params = { id, ...more };
  return show(<NotePage />);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (name: string | RegExp) => {
  await act(async () => void fireEvent.click(button(name)));
};
const choose = async (menu: string | RegExp, item: string, role = "button") => {
  await press(menu);
  await act(async () => void fireEvent.click(screen.getByRole(role, { name: item })));
};
const type = (label: string | RegExp, value: string) =>
  act(async () => void fireEvent.change(screen.getByLabelText(label), { target: { value } }));
const title = () => screen.findByLabelText("Title");
const page = (n: number) => h.server.pages.get(uuid(n)) as Note;
/** Leaving a page sends what is unsaved. */
const leave = async (view: ReturnType<typeof render>) => {
  view.unmount();
  await act(async () => {});
  await act(async () => {});
};
beforeEach(() => {
  vi.clearAllMocks();
  // Dates in this file are written for 2026, where they read without a year.
  vi.setSystemTime(new Date("2026-12-31T15:00:00Z"));
  localStorage.clear();
  owner += 1;
  h.auth = { status: "signedIn", user: { id: `user-${owner}`, planningTimezone: "UTC" } };
  h.server = notesServer();
  h.params = {};
  h.href = "/notes";
  h.color = "#007f3d";
  h.width = 0;
  h.theme = "light";
  setNoteSearch("");
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a page", () => {
  it("opens, takes new words and saves them when it is left", async () => {
    h.server.add(notePage(1, { title: "Trip", blocks: [line("a", "Pack **light**")] }));
    const view = open(uuid(1));
    expect(await title()).toHaveValue("Trip");
    await type("Title", "Trip to Lisbon");
    await press("Pack light");
    const field = screen.getByDisplayValue("Pack **light**");
    await act(async () => void fireEvent.change(field, { target: { value: "Pack less" } }));
    await leave(view);
    expect(page(1)).toMatchObject({ title: "Trip to Lisbon", revision: 2 });
    expect(page(1).blocks[0]).toMatchObject({ text: "Pack less" });
  });

  it("makes a new page only once something is written, and keeps what it is about", async () => {
    const params = {
      new: "1",
      parent: uuid(9),
      value: "f:todo",
      about: `event:${uuid(5)}`,
    };
    h.server.records.push(record("event", uuid(5), "Dentist"));
    const empty = open(uuid(1), params);
    expect(await screen.findByText("Dentist")).toBeVisible();
    await leave(empty);
    expect(h.server.pages.size).toBe(0);

    const view = open(uuid(2), params);
    await title();
    await type("Title", "Ask about");
    await waitFor(() => expect(h.server.pages.size).toBe(1), { timeout: 3000 });
    expect(h.server.api.createNote).toHaveBeenCalledWith(
      expect.objectContaining({
        id: uuid(2),
        parentId: uuid(9),
        properties: { f: "todo" },
        title: "Ask about",
      }),
    );
    expect(h.setParams).toHaveBeenCalledWith(expect.objectContaining({ new: undefined }));
    await leave(view);
  });

  it("shows what was saved when a new page's address is loaded again", async () => {
    h.server.add(notePage(1, { title: "Written a moment ago" }));
    open(uuid(1), { new: "1" });
    expect(await title()).toHaveValue("Written a moment ago");
    expect(h.setParams).toHaveBeenCalledWith(expect.objectContaining({ new: undefined }));
  });

  it.each(["", "Trip to Lisbon"])(
    "keeps the first line focused after leaving a new title %j",
    async (text) => {
      vi.useFakeTimers();
      try {
        const view = open(uuid(1), { new: "1" });
        await act(() => vi.advanceTimersByTimeAsync(0));
        const field = screen.getByLabelText("Title");
        field.focus();
        if (text) await type("Title", text);
        fireEvent.keyDown(field, { key: "Enter" });
        const line = screen.getByLabelText(/Start writing/);
        expect(line).toHaveFocus();
        await act(() => vi.advanceTimersByTimeAsync(100));
        expect(line).toHaveFocus();
        await leave(view);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("recovers initial title focus only once, even if the title is cleared", async () => {
    vi.useFakeTimers();
    try {
      const view = open(uuid(1), { new: "1" });
      await act(() => vi.advanceTimersByTimeAsync(0));
      const field = screen.getByLabelText("Title");
      field.blur();
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(field).toHaveFocus();
      await type("Title", "Trip");
      await type("Title", "");
      field.blur();
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(field).not.toHaveFocus();
      await leave(view);
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts writing from the title and the empty space", async () => {
    h.server.add(notePage(1, { blocks: [] }));
    const view = open(uuid(1));
    fireEvent.keyDown(await title(), { key: "Enter" });
    expect(await screen.findByLabelText("Start writing, or type / to add something")).toBeVisible();
    await press("Write at the end of the page");
    await leave(view);
  });

  it("says when a link leads nowhere, and loads again after a failure", async () => {
    h.params = {};
    const none = show(<NotePage />);
    expect(screen.getByText("This link has no page in it.")).toBeVisible();
    none.unmount();
    const gone = open(uuid(1));
    expect(await screen.findByText("This page was deleted.")).toBeVisible();
    act(() => h.header.detail?.onBack());
    expect(h.leave).toHaveBeenCalledWith("/notes");
    gone.unmount();
    h.server.add(notePage(2, { title: "Found" }));
    h.server.api.getNote.mockRejectedValueOnce(refused(429));
    open(uuid(2));
    await act(async () => {});
    fireEvent.click(await screen.findByRole("button", { name: /again|retry/i }));
    expect(await title()).toHaveValue("Found");
  });

  it("pins, hides, colors and moves the page from its menu", async () => {
    h.server.add(notePage(1, { title: "Trip" }), notePage(2, { title: "Travel" }));
    open(uuid(1));
    await title();
    await choose("Page actions", "Pin");
    expect(page(1).pinnedAt).not.toBeNull();
    await choose("Page actions", "Unpin");
    expect(page(1).pinnedAt).toBeNull();
    await choose("Page actions", "Hide from agents");
    expect(screen.getByText("Hidden from agents")).toBeVisible();
    await choose("Page actions", "Show to agents");
    expect(page(1).private).toBe(false);
    await choose("Page actions", "Icon and color");
    await press("Pick a look");
    expect(page(1)).toMatchObject({ icon: "travel", color: "green" });
    h.color = null;
    await press("Change icon and color");
    await press("Pick a look");
    expect(page(1).color).toBeNull();
    await choose("Page actions", "Move");
    const travel = await screen.findByLabelText(/^Travel/);
    await act(async () => void fireEvent.click(travel));
    expect(page(1).parentId).toBe(uuid(2));
    await press("Page actions");
    h.server.api.updateNote.mockRejectedValueOnce(refused(500));
    await press("Pin");
    expect(h.error).toHaveBeenCalledWith("Couldn’t change this page", expect.anything());
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Open Travel" })));
    expect(h.push).toHaveBeenCalledWith({ pathname: "/notes/page", params: { id: uuid(2) } });
  });

  it("copies the page as Markdown and as HTML", async () => {
    h.server.add(notePage(1, { title: "A < B", blocks: [line("a", "**Bold**")] }));
    open(uuid(1));
    await title();
    await choose("Page actions", "Copy Markdown");
    expect(h.copy).toHaveBeenLastCalledWith("# A < B\n\n**Bold**\n");
    await choose("Page actions", "Copy HTML");
    expect(h.copy.mock.lastCall?.[0]).toContain("<h1>A &lt; B</h1>");
    expect(h.copy.mock.lastCall?.[0]).toContain("<strong>Bold</strong>");
  });

  it("lists a longer page's headings in its menu", async () => {
    const heading = (id: string, text: string) => line(id, text, { type: "heading", level: 2 });
    const two = [heading("a", "Stay"), heading("b", "Eat")];
    h.server.add(notePage(1, { blocks: two }));
    const view = open(uuid(1));
    await title();
    await press("Page actions");
    expect(screen.queryByText("Contents")).toBeNull();
    view.unmount();
    h.server.add(notePage(2, { blocks: [...two, heading("c", "Before **we** go")] }));
    open(uuid(2));
    await title();
    await choose("Page actions", "Contents");
    fireEvent.click(await screen.findByRole("radio", { name: "Before we go" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("takes the whole page as Markdown, and asks before dropping it", async () => {
    h.server.add(notePage(1, { blocks: [line("a", "one")] }));
    const view = open(uuid(1));
    await title();
    await choose("Page actions", "Edit as Markdown");
    await press(/^(Cancel|Close)/);
    expect(globalThis.confirm).not.toHaveBeenCalled();
    await choose("Page actions", "Edit as Markdown");
    await type("Page as Markdown", "one - [x] two");
    await press(/^(Cancel|Close)/);
    expect(globalThis.confirm).toHaveBeenCalled();
    await choose("Page actions", "Edit as Markdown");
    await type("Page as Markdown", "# one");
    await press("Done");
    await leave(view);
    expect(page(1).blocks).toMatchObject([{ type: "heading", text: "one" }]);
  });

  it("keeps what another device wrote while the page was open as Markdown", async () => {
    const blocks = [line("a", "one"), line("b", "two")];
    const onDone = vi.fn();
    show(
      <MarkdownSheet
        source={"one\n\ntwo"}
        blocks={blocks}
        now={() => [...blocks, line("c", "theirs")]}
        onDone={onDone}
        onClose={vi.fn()}
      />,
    );
    // The stand-in for a field drops new lines, so the second paragraph goes.
    await type("Page as Markdown", "one mine");
    await press("Done");
    const words = onDone.mock.lastCall?.[0].map((block: { text: string }) => block.text);
    expect(words).toContain("one mine");
    expect(words).toContain("theirs");
  });

  it("moves to Trash with Undo, and offers to put it back or delete it there", async () => {
    h.server.add(notePage(1, { title: "Old" }));
    const view = open(uuid(1));
    await title();
    await choose("Page actions", "Move to Trash");
    expect(page(1).trashedAt).not.toBeNull();
    expect(h.leave).toHaveBeenCalledWith("/notes");
    const [, undo] = h.success.mock.lastCall as [string, { action: { onClick: () => void } }];
    await act(async () => undo.action.onClick());
    expect(page(1).trashedAt).toBeNull();
    await choose("Page actions", "Move to Trash");
    expect(screen.getByText("This page is in Trash.")).toBeVisible();
    expect(screen.getByLabelText("Title")).toBeDisabled();
    await press("Put back");
    expect(page(1).trashedAt).toBeNull();
    h.server.api.trashNote.mockRejectedValueOnce(refused(500));
    await choose("Page actions", "Move to Trash");
    expect(h.error).toHaveBeenCalledWith("Couldn’t move this page to Trash", expect.anything());
    await choose("Page actions", "Move to Trash");
    h.server.api.restoreNote.mockRejectedValueOnce(refused(500));
    await press("Put back");
    expect(h.error).toHaveBeenCalledWith("Couldn’t put this page back", expect.anything());
    h.server.api.deleteNoteForever.mockRejectedValueOnce(refused(500));
    await choose("Page actions", "Delete forever");
    expect(h.error).toHaveBeenCalledWith("Couldn’t delete this page", expect.anything());
    await choose("Page actions", "Delete forever");
    expect(h.server.pages.size).toBe(0);
    expect(h.leave).toHaveBeenLastCalledWith("/notes/trash");
    await leave(view);
  });

  it("leaves an empty new page without a trace", async () => {
    open(uuid(1), { new: "1" });
    await title();
    await choose("Page actions", "Move to Trash");
    expect(h.leave).toHaveBeenCalledWith("/notes");
    expect(h.server.api.trashNote).not.toHaveBeenCalled();
  });

  /** A page begun here, written on and emptied again. */
  const begin = async (more: Partial<Note> = {}) => {
    newNote();
    const id: string = h.push.mock.lastCall?.[0]?.params.id;
    h.server.add({ ...notePage(1, { title: "", blocks: [line("a", "")], ...more }), id });
    return id;
  };
  const visit = async (id: string) => {
    const view = open(id);
    await title();
    await leave(view);
    await act(async () => {});
    return h.server.pages.get(id)?.trashedAt;
  };
  it("moves a page begun here and left empty to Trash, and says nothing", async () => {
    const id = await begin();
    expect(await visit(id)).not.toBeNull();
    expect(h.success).not.toHaveBeenCalled();
    // Put back, it is a page like any other.
    await act(async () => void (await h.server.api.restoreNote(id)));
    expect(await visit(id)).toBeNull();
  });

  it("keeps an empty page that was there before, was chosen something for or can't be reached", async () => {
    h.server.add(notePage(2, { title: "", blocks: [line("a", "")] }));
    expect(await visit(uuid(2))).toBeNull();
    expect(await visit(await begin({ color: "green" }))).toBeNull();
    expect(await visit(await begin({ parentId: uuid(2) }))).toBeNull();
    expect(await visit(await begin({ title: "Kept" }))).toBeNull();
    h.server.api.trashNote.mockRejectedValueOnce(refused(429));
    expect(await visit(await begin())).toBeNull();
    expect(h.error).not.toHaveBeenCalled();
  });

  it("puts an empty page back when it is opened again while it leaves", async () => {
    const id = await begin();
    let trash = () => {};
    const { trashNote } = h.server.api;
    const really = trashNote.getMockImplementation();
    trashNote.mockImplementationOnce(async (page: string) => {
      await new Promise<void>((done) => {
        trash = done;
      });
      return (await really?.(page)) as Note;
    });
    const view = open(id);
    await title();
    await leave(view);
    await waitFor(() => expect(trashNote).toHaveBeenCalled());
    open(id);
    await title();
    await act(async () => trash());
    await waitFor(() => expect(h.server.api.restoreNote).toHaveBeenCalledWith(id));
    expect(h.server.pages.get(id)?.trashedAt).toBeNull();
  });

  it("keeps words on the device while nohmi can't be reached, and sends them later", async () => {
    h.server.add(notePage(1, { title: "Trip" }));
    const down = new Error("offline");
    h.server.api.saveNote.mockRejectedValue(down);
    const view = open(uuid(1));
    await title();
    await type("Title", "Trip, changed");
    await waitFor(
      () =>
        expect(
          screen.getByText("Saved on this device. It is sent once nohmi can be reached."),
        ).toBeVisible(),
      { timeout: 3000 },
    );
    await choose("Page actions", "Pin");
    expect(h.error).toHaveBeenCalledWith("Couldn’t change this page", expect.anything());
    await leave(view);
    expect(localStorage.length).toBe(1);
    // Another person signs in, and the first comes back with a working connection.
    const first = h.auth;
    h.auth = { status: "signedIn", user: { id: "someone-else" } };
    show(<RecentPage />).unmount();
    h.auth = first;
    const { api, pages } = h.server;
    api.saveNote.mockImplementation(async (id, { baseRevision, ...words }) => {
      const saved = { ...page(1), ...words, revision: baseRevision + 1 } as Note;
      pages.set(id, saved);
      return saved;
    });
    show(<RecentPage />);
    await waitFor(() => expect(page(1).title).toBe("Trip, changed"));
    await waitFor(() => expect(localStorage.length).toBe(0));
  });

  it("says when the page went away somewhere else", async () => {
    h.server.add(notePage(1, { title: "Trip" }));
    open(uuid(1));
    await title();
    h.server.api.saveNote.mockRejectedValueOnce(refused(404));
    await type("Title", "Trip, changed");
    expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toHaveTextContent(
      "This page is in Trash or was deleted on another device.",
    );
  });

  it("shows the pages inside, the pages that lead here and who edited it", async () => {
    h.server.add(
      notePage(1, {
        title: "Home",
        editedBy: "agent",
        blocks: [
          {
            id: "r",
            type: "record",
            indent: 0,
            record: { kind: "page", id: uuid(2) },
          } as NoteBlock,
        ],
      }),
      notePage(2, { title: "Named", parentId: uuid(1) }),
      notePage(3, { title: "Loose", parentId: uuid(1) }),
      notePage(4, {
        title: "Elsewhere",
        blocks: [line("a", `Back at [the house](nohmi:page/${uuid(1)}) by six.`)],
      }),
    );
    open(uuid(1));
    expect(await screen.findByText("Pages inside")).toBeVisible();
    expect(button("Open Loose")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open Named" })).toBeNull();
    expect(await screen.findByText("Linked here")).toBeVisible();
    expect(screen.getByText("the house")).toBeVisible();
    expect(screen.queryByText("Mentioned, not linked")).toBeNull();
    // Two pages around it are said by the lists. A third makes a map worth drawing.
    expect(screen.queryByText("Map")).toBeNull();
    expect(screen.getByText(/Edited by your agent/)).toBeVisible();
  });
});

describe("a page that is named without a link", () => {
  const at = `nohmi:page/${uuid(1)}`;
  const shelf = () => page(2).blocks.map((block) => "text" in block && block.text);
  beforeEach(() => {
    h.server.add(
      notePage(1, { title: "Lisbon trip" }),
      notePage(2, {
        title: "Packing",
        blocks: [line("a", "Two bags for the Lisbon trip."), line("b", "One coat.")],
      }),
    );
    open(uuid(1));
  });
  const link = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Link this page in Packing" }));
    await waitFor(() => expect(h.success).toHaveBeenCalled());
  };

  it("becomes a link in one press, and Undo puts the words back", async () => {
    expect(await screen.findByText("Mentioned, not linked")).toBeVisible();
    await link();
    expect(shelf()).toEqual([`Two bags for the [Lisbon trip](${at}).`, "One coat."]);
    expect(await screen.findByText("Linked here")).toBeVisible();
    expect(screen.queryByText("Mentioned, not linked")).toBeNull();
    const [said, { action }] = h.success.mock.lastCall as [string, { action: { onClick(): void } }];
    expect(said).toBe("Linked in Packing");
    await act(async () => action.onClick());
    await waitFor(() => expect(shelf()).toEqual(["Two bags for the Lisbon trip.", "One coat."]));
  });

  it("keeps what someone else wrote in between", async () => {
    await screen.findByText("Mentioned, not linked");
    h.server.api.saveNote.mockImplementationOnce(async () => {
      const { blocks, revision } = page(2);
      h.server.pages.set(uuid(2), {
        ...page(2),
        blocks: [...blocks, line("c", "Hat")],
        revision: revision + 1,
      });
      throw refused(409);
    });
    await link();
    expect(shelf()).toEqual([`Two bags for the [Lisbon trip](${at}).`, "One coat.", "Hat"]);
  });

  it("says so when the page could not be linked", async () => {
    await screen.findByText("Mentioned, not linked");
    h.server.api.saveNote.mockRejectedValueOnce(refused(500));
    fireEvent.click(button("Link this page in Packing"));
    await waitFor(() => expect(h.error.mock.lastCall?.[0]).toBe("Couldn’t link this page"));
    expect(shelf()[0]).toBe("Two bags for the Lisbon trip.");
  });

  it("changes nothing when the words are gone", async () => {
    await screen.findByText("Mentioned, not linked");
    h.server.pages.set(uuid(2), { ...page(2), blocks: [line("a", "Two bags.")] });
    fireEvent.click(button("Link this page in Packing"));
    await waitFor(() => expect(screen.queryByText("Mentioned, not linked")).toBeNull());
    expect(h.success).not.toHaveBeenCalled();
    expect(h.server.api.saveNote).not.toHaveBeenCalled();
  });
});

describe("the map", () => {
  it("has each page once, those that link here first, and never this one", () => {
    const page = (n: number) => notePage(n);
    expect(
      neighbors(uuid(1), [page(2), page(3)], [page(3), page(1), page(4)]).map(({ id }) => id),
    ).toEqual([uuid(2), uuid(3), uuid(4)]);
    const many = Array.from({ length: 20 }, (_, n) => page(n + 2));
    expect(neighbors(uuid(1), many, [], 720)).toHaveLength(mapLimit);
    // Names lie side by side on a phone too.
    const few = placesAround(neighbors(uuid(1), many, [], 340).length, 340);
    for (const [at, { x, y }] of few.entries())
      for (const other of few.slice(at + 1))
        expect(Math.abs(x - other.x) >= 112 || Math.abs(y - other.y) >= 40).toBe(true);
  });
  it("keeps every name inside it, on a phone too", () => {
    for (const width of [340, 720])
      for (const { x } of placesAround(mapLimit, width)) {
        expect(x).toBeGreaterThanOrEqual(56);
        expect(x).toBeLessThanOrEqual(width - 56);
      }
  });
});

describe("blocks", () => {
  const blocks = [
    line("h", "Plan", { type: "heading", level: 2 }),
    line("t", "Buy milk", { type: "todo", checked: false }),
    line("b", "Bullet", { type: "bullet" }),
    line("n", "First", { type: "number" }),
    line("s", "Section", { type: "toggle" }),
    line("i", "Inside", { indent: 1 }),
    line("q", "Said", { type: "quote" }),
    { id: "d", type: "divider", indent: 0 },
    {
      id: "x",
      type: "table",
      indent: 0,
      rows: [
        ["Name", "Cost"],
        ["Bag", ""],
      ],
    },
    { id: "r", type: "record", indent: 0, record: { kind: "task", id: uuid(5) } },
    { id: "m", type: "record", indent: 0, record: { kind: "event", id: uuid(6) } },
  ] as NoteBlock[];
  beforeEach(() => {
    h.server.add(notePage(1, { title: "All", blocks }));
    h.server.records.push(record("task", uuid(5), "Call Ana", { done: true }));
  });
  const find = (id: string) => page(1).blocks.find((block) => block.id === id);

  it("checks, folds, writes in a table and opens records", async () => {
    const view = open(uuid(1));
    await title();
    await act(async () => void fireEvent.click(screen.getByRole("checkbox", { name: "Buy milk" })));
    expect(screen.getByText("Inside")).toBeVisible();
    await press("Fold Section");
    expect(screen.queryByText("Inside")).toBeNull();
    view.unmount();
    const view2 = open(uuid(1));
    await title();
    // This device remembers what was folded.
    expect(screen.queryByText("Inside")).toBeNull();
    await press("Open Section");
    expect(screen.getByText("Event not found")).toBeVisible();
    await press("Open Call Ana");
    expect(h.push).toHaveBeenLastCalledWith({
      pathname: "/task-editor",
      params: { id: uuid(5), kind: "task" },
    });
    await press("Row 2, column 2, empty");
    await type("Row 2, column 2", "20");
    fireEvent.keyDown(screen.getByLabelText("Row 2, column 2"), { key: "Enter" });
    await press("Row 1, column 1, Name");
    fireEvent.keyDown(screen.getByLabelText("Row 1, column 1"), { key: "Enter" });
    fireEvent.blur(screen.getByLabelText("Row 2, column 1"));
    await choose("Table actions", "Add row");
    await choose("Table actions", "Add column");
    await choose("Table actions", "Delete last row");
    await choose("Table actions", "Delete last column");
    await leave(view2);
    expect(find("t")).toMatchObject({ checked: true });
    expect(find("x")).toMatchObject({
      rows: [
        ["Name", "Cost"],
        ["Bag", "20"],
      ],
    });
  });

  it("offers the line's actions when it is held, and selects several", async () => {
    const view = open(uuid(1));
    await title();
    await act(async () => void fireEvent.contextMenu(button("Buy milk")));
    await press("Make a task");
    await act(async () => {});
    expect(h.server.api.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Buy milk" }),
    );
    h.server.api.createTask.mockRejectedValueOnce(refused(500));
    await act(async () => void fireEvent.contextMenu(button("Bullet")));
    await press("Make a task");
    expect(h.error).toHaveBeenCalledWith("Couldn’t make a task", expect.anything());
    await act(async () => void fireEvent.contextMenu(button("Bullet")));
    await press("Select");
    await act(
      async () => void fireEvent.click(screen.getByRole("checkbox", { name: "Select Said" })),
    );
    await press("Copy selected");
    expect(h.copy).toHaveBeenLastCalledWith("- Bullet\n\n> Said");
    await press("Move selected up");
    await press("Move selected down");
    await press("Delete selected");
    await leave(view);
    expect(find("b")).toBeUndefined();
    expect(find("q")).toBeUndefined();
  });

  it("adds from the bar: a kind of line, a record and a page inside", async () => {
    const view = open(uuid(1));
    await title();
    await press("Said");
    await choose("Add", "Heading");
    for (const name of ["To-do", "Bold", "Italic", "Link", "Move right", "Move left"])
      await press(name);
    await press("Undo");
    await press("Redo");
    h.server.records.push(record("goal", uuid(7), "Run a 10K", { detail: "Active" }));
    await choose("Add", "Goal");
    expect(await screen.findByText("Goal · Active")).toBeVisible();
    await type("Search for a goal", "zzz");
    expect(await screen.findByText("Nothing matches.")).toBeVisible();
    await type("Search for a goal", "");
    // Found before `act`, which holds back the search result it would wait for.
    const goal = await screen.findByLabelText("Run a 10K");
    await act(async () => void fireEvent.click(goal));
    expect(await screen.findByRole("button", { name: "Open Run a 10K" })).toBeVisible();
    h.server.api.createNote.mockRejectedValueOnce(refused(500));
    await press("Add");
    await press("New page");
    await act(async () => {});
    expect(h.error).toHaveBeenCalledWith("Couldn’t make a page here", expect.anything());
    await press("Add");
    await press("New page");
    await act(async () => {});
    expect([...h.server.pages.values()].some(({ parentId }) => parentId === uuid(1))).toBe(true);
    await leave(view);
  });

  it("shows what / offers under the line, and adds the one pressed", async () => {
    open(uuid(1));
    await title();
    await press("Said");
    const field = screen.getByDisplayValue("Said");
    await act(async () => void fireEvent.change(field, { target: { value: "Said /div" } }));
    await act(async () => void fireEvent.click(screen.getByText("Divider")));
    expect(screen.getAllByLabelText("Divider").length).toBeGreaterThan(1);
  });
});

describe("code", () => {
  const code = (id: string, language: string, text: string) =>
    line(id, text, { type: "code", language });

  it("runs only when asked, saves first and closes the result", async () => {
    h.server.add(notePage(1, { blocks: [code("a", "html", "<h1>Hi</h1>")] }));
    open(uuid(1));
    await title();
    expect(screen.queryByTestId("result")).toBeNull();
    await press("Run");
    expect(await screen.findByTestId("result")).toBeVisible();
    await press("Run again");
    await press("Close result");
    expect(screen.queryByTestId("result")).toBeNull();
    await press("Copy");
    expect(h.copy).toHaveBeenLastCalledWith("<h1>Hi</h1>");
    await choose(/^Language/, "CSS", "radio");
    expect(screen.getByRole("button", { name: "Language, CSS" })).toBeVisible();
  });

  it("says what is wrong with TypeScript that can't be read", async () => {
    h.server.add(notePage(1, { blocks: [code("a", "ts", "const = ;")] }));
    open(uuid(1));
    await title();
    await press("Run");
    expect(await screen.findByLabelText("Console")).toBeVisible();
    expect(screen.queryByTestId("result")).toBeNull();
  });
});

describe("pictures", () => {
  const image = (n: number, more: object = {}): NoteBlock =>
    ({
      id: `i${n}`,
      indent: 0,
      type: "image",
      file: uuid(n),
      width: 1200,
      height: 800,
      caption: "",
      ...more,
    }) as NoteBlock;

  const add = async () => {
    await press("Add");
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Picture" }).at(-1) as Element);
    });
  };

  it("adds the ones that are chosen, with a line under them to go on writing", async () => {
    h.server.add(notePage(1, { title: "Trip", blocks: [line("a", "One")] }));
    const view = open(uuid(1));
    await title();
    await press("One");
    h.pictures.mockResolvedValueOnce([{ data: "AAAA" }, { data: "BBBB" }]);
    await add();
    const [first, second] = await screen.findAllByRole("img", { name: "Picture" });
    expect(first).toHaveAttribute("src", "data:image/png;base64,AAAA");
    expect(second).toHaveAttribute("src", "data:image/png;base64,BBBB");
    // They came from this device, so they are not read again.
    expect(h.server.api.getNoteFile).not.toHaveBeenCalled();
    expect(h.loading.mock.lastCall).toContain("Adding pictures…");
    await leave(view);
    expect(page(1).blocks.map(({ type }) => type)).toEqual(["text", "image", "image", "text"]);
  });

  it("says when one can't be kept, keeps the others, and does nothing when none is chosen", async () => {
    h.server.add(notePage(1, { title: "Trip", blocks: [line("a", "One")] }));
    const view = open(uuid(1));
    await title();
    await press("One");
    h.pictures.mockResolvedValueOnce([]);
    await add();
    expect(h.loading).not.toHaveBeenCalled();
    h.pictures.mockResolvedValueOnce([{ data: "AAAA" }, { data: "BBBB" }]);
    const keep = h.server.api.addNoteFile.getMockImplementation() as never;
    h.server.api.addNoteFile.mockImplementationOnce(keep).mockRejectedValueOnce(refused(400));
    await add();
    await waitFor(() =>
      expect(h.error).toHaveBeenCalledWith("Couldn’t add every picture", expect.anything()),
    );
    h.pictures.mockRejectedValueOnce(new Error("That GIF is larger than 2.5 MB."));
    await add();
    await waitFor(() =>
      expect(h.error).toHaveBeenLastCalledWith("Couldn’t add the picture", expect.anything()),
    );
    await leave(view);
    expect(page(1).blocks.filter(({ type }) => type === "image")).toHaveLength(1);
  });

  it("has a caption once one is asked for, and says when it can't be shown", async () => {
    h.server.add(
      notePage(1, { title: "Trip", blocks: [image(7), image(8, { caption: "Alfama" })] }),
    );
    const view = open(uuid(1));
    await waitFor(() =>
      expect(screen.getAllByText("This picture can’t be shown.")).toHaveLength(2),
    );
    expect(screen.getAllByLabelText("Caption")).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Actions" })[0] as Element);
    });
    await press("Add caption");
    const [caption] = screen.getAllByLabelText("Caption") as [HTMLElement];
    fireEvent.focus(caption);
    fireEvent.change(caption, { target: { value: "The river" } });
    fireEvent.change(caption, { target: { value: "" } });
    fireEvent.blur(caption);
    await waitFor(() => expect(screen.getAllByLabelText("Caption")).toHaveLength(1));
    await type("Caption", "The old town");
    await leave(view);
    expect(page(1).blocks).toMatchObject([{ caption: "" }, { caption: "The old town" }]);
  });

  it("puts one across the top of a page, and on its card on a shelf", async () => {
    h.server.add(
      notePage(1, {
        title: "Trips",
        kind: "collection",
        view: { ...notePage(0).view, layout: "shelf" },
      }),
      notePage(2, { title: "Lisbon", parentId: uuid(1) }),
    );
    const view = open(uuid(2));
    await title();
    h.pictures.mockResolvedValue([{ data: "AAAA" }]);
    await act(async () => void h.header.menu?.find(({ id }) => id === "cover")?.onPress());
    expect(h.pictures).toHaveBeenLastCalledWith(1);
    expect(await screen.findByRole("button", { name: "Cover" })).toBeVisible();
    const { cover } = page(2);
    await choose("Cover", "Change cover");
    await waitFor(() => expect(page(2).cover).not.toBe(cover));
    await leave(view);
    const shelf = show(<CollectionShelf pages={[page(2)]} fields={[]} width={400} />);
    expect((await screen.findByText("Lisbon")).closest("button")).toBeVisible();
    await waitFor(() => expect(document.querySelector("img")).toBeTruthy());
    shelf.unmount();
    open(uuid(2));
    await screen.findByRole("button", { name: "Cover" });
    await choose("Cover", "Remove cover");
    expect(page(2).cover).toBeNull();
    expect(screen.queryByRole("button", { name: "Cover" })).toBeNull();
  });
});

describe("a collection", () => {
  const fields: NoteField[] = [
    {
      id: "s",
      name: "Status",
      type: "select",
      options: [
        { id: "todo", name: "To read" },
        { id: "done", name: "Finished" },
      ],
    },
    { id: "o", name: "Owned", type: "checkbox" },
    { id: "p", name: "Pages", type: "number" },
  ];
  beforeEach(() => {
    h.server.add(
      notePage(1, { title: "Books", kind: "collection", fields }),
      notePage(2, { title: "Dune", parentId: uuid(1), properties: { s: "todo", o: true, p: 412 } }),
      notePage(3, { title: "Emma", parentId: uuid(1) }),
    );
  });

  it("shows its pages as a list, a table and a board", async () => {
    open(uuid(1));
    expect(await screen.findByText("To read · Owned · 412")).toBeVisible();
    await choose("Change the view List", "Table", "radio");
    expect(page(1).view.layout).toBe("table");
    await press("Open Dune");
    expect(h.push).toHaveBeenLastCalledWith({ pathname: "/notes/page", params: { id: uuid(2) } });
    await choose("Change the view Table", "Board", "radio");
    expect(within(screen.getByRole("group", { name: "To read" })).getByText("Dune")).toBeVisible();
    await press("New page in To read");
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({ parent: uuid(1), value: "s:todo" }),
      }),
    );
    await press("Open Emma");
    await choose("Move Dune", "Finished", "radio");
    expect(page(2).properties.s).toBe("done");
    await waitFor(() =>
      expect(
        within(screen.getByRole("group", { name: "Finished" })).getByText("Dune"),
      ).toBeVisible(),
    );
    await choose("Move Dune", "No status", "radio");
    expect(page(2).properties.s).toBeUndefined();
  });

  it("sorts, reverses and adds a page", async () => {
    open(uuid(1));
    await screen.findByText("Dune");
    await choose("Sort by, Last edited", "Name", "radio");
    expect(page(1).view).toMatchObject({ sortBy: "title", descending: false });
    await choose("Sort by, Name", "Reversed", "checkbox");
    expect(page(1).view.descending).toBe(true);
    await press("New page in this collection");
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ parent: uuid(1) }) }),
    );
  });

  it("changes its fields, and says what a board needs", async () => {
    h.server.add(notePage(4, { title: "Trips", kind: "collection" }));
    open(uuid(4));
    expect(await screen.findByText("No pages here yet.")).toBeVisible();
    await choose("Change the view List", "Board", "radio");
    expect(screen.getByText(/one column for each choice/)).toBeVisible();
    await press("Add a field");
    await press("Add field");
    await choose("Type, Words", "One choice", "radio");
    await press("Add choice");
    await type("Choice", "Booked");
    await press("Add choice");
    const nextChoice = screen.getAllByLabelText("Choice")[1] as HTMLInputElement;
    fireEvent.change(nextChoice, { target: { value: " booked " } });
    expect(screen.getByText("Give each choice a different name.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    await choose("Type, One choice", "Words", "radio");
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    await choose("Type, Words", "One choice", "radio");
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    fireEvent.change(screen.getAllByLabelText("Choice")[1] as HTMLInputElement, {
      target: { value: "" },
    });
    expect(screen.queryByText("Give each choice a different name.")).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Remove choice" })[0] as HTMLElement);
    });
    await press("Add field");
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /^Remove field/ })[1] as HTMLElement);
    });
    h.server.api.updateNote.mockRejectedValueOnce(refused(500));
    await press("Done");
    expect(screen.getByLabelText("Choice")).toHaveValue("Booked");
    await press("Done");
    expect(page(4).fields).toMatchObject([
      { name: "One choice", type: "select", options: [{ name: "Booked" }] },
    ]);
    expect(await screen.findByRole("group", { name: "Booked" })).toBeVisible();
  });

  it("offers every kind of field to sort by, and which choice makes the columns", async () => {
    const rating: NoteField = { ...(fields[0] as NoteField), id: "r", name: "Rating" };
    h.server.pages.set(uuid(1), {
      ...page(1),
      fields: [...fields, rating],
      view: {
        layout: "board",
        groupBy: "s",
        dateBy: null,
        sortBy: "p",
        descending: false,
        filters: [],
      },
    });
    open(uuid(1));
    await screen.findByText("Dune");
    expect(button("Sort by, Pages")).toBeVisible();
    await choose("Change the view Board", "Rating", "radio");
    expect(page(1).view.groupBy).toBe("r");
    expect(await screen.findByRole("group", { name: "No rating" })).toBeVisible();
  });

  it("loads its pages again after a failure, and says when there are more", async () => {
    h.server.api.listNotes.mockRejectedValueOnce(refused(429));
    open(uuid(1));
    const retry = await screen.findByRole("button", { name: "Retry loading" });
    h.server.api.listNotes.mockImplementation(async ({ offset }) => ({
      pages: [notePage(2, { title: "Dune" })],
      nextOffset: Number(offset) + 500,
    }));
    fireEvent.click(retry);
    expect(await screen.findByText(/Showing the first 2,000 pages/)).toBeVisible();
  });

  it("keeps several views, each with its own name, and opens the last one used", async () => {
    const view = open(uuid(1));
    await screen.findByText("Dune");
    await choose("New view", "Table");
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-pressed", "true");
    await choose("Change the view Table", "Rename");
    await screen.findByLabelText("Name of this view");
    await type("Name of this view", "Everything");
    await act(async () => void fireEvent.blur(screen.getByLabelText("Name of this view")));
    expect(page(1).view).toMatchObject({
      layout: "list",
      tabs: [{ name: "Everything", layout: "table" }],
    });
    view.unmount();
    open(uuid(1));
    await screen.findByText("Dune");
    expect(screen.getByRole("tab", { name: "Everything" })).toHaveAttribute("aria-pressed", "true");
    await choose("Change the view Everything", "Remove view");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(page(1).view.tabs).toEqual([]);
  });

  it("changes values in the table, and sorts by a column", async () => {
    h.server.pages.set(uuid(1), { ...page(1), view: { ...page(1).view, layout: "table" } });
    open(uuid(1));
    const pages = await screen.findByLabelText("Pages of Emma");
    fireEvent.change(pages, { target: { value: "474" } });
    await act(async () => void fireEvent.blur(pages));
    expect(page(3).properties.p).toBe(474);
    await choose("Status of Emma, empty", "Finished", "radio");
    expect(page(3).properties.s).toBe("done");
    await press("Sort by Pages");
    expect(page(1).view).toMatchObject({ sortBy: "p", descending: false });
    await press("Sort by Pages");
    expect(page(1).view.descending).toBe(true);
  });

  it("leaves pages out by filters that can be changed and removed", async () => {
    open(uuid(1));
    await screen.findByText("Emma");
    await choose("Add a filter", "Status");
    expect(screen.queryByText("Emma")).toBeNull();
    await choose("Filter, Status is To read", "Finished", "checkbox");
    expect(page(1).view.filters).toEqual([{ field: "s", op: "any", value: ["todo", "done"] }]);
    await choose("Filter, Status is To read or Finished", "is not", "radio");
    expect(screen.queryByText("Dune")).toBeNull();
    expect(await screen.findByText("Emma")).toBeVisible();
    await choose("Filter, Status is not To read or Finished", "is empty", "radio");
    await press("Remove filter, Status is empty");
    expect(await screen.findByText("Dune")).toBeVisible();
    // Something typed is kept once it says something.
    await choose("Add a filter", "Pages");
    fireEvent.change(await screen.findByLabelText("Pages is over"), { target: { value: "x" } });
    await act(async () => void fireEvent.blur(screen.getByLabelText("Pages is over")));
    expect(page(1).view.filters).toEqual([]);
    expect(screen.getByText("Needs a number.")).toBeVisible();
    await type("Pages is over", "");
    expect(screen.queryByText("Needs a number.")).toBeNull();
    await act(async () => void fireEvent.blur(screen.getByLabelText("Pages is over")));
    expect(screen.queryByLabelText("Pages is over")).toBeNull();
    await choose("Add a filter", "Pages");
    fireEvent.change(await screen.findByLabelText("Pages is over"), { target: { value: "1,000" } });
    await act(async () => void fireEvent.blur(screen.getByLabelText("Pages is over")));
    expect(page(1).view.filters).toEqual([{ field: "p", op: "over", value: 1000 }]);
    expect(await screen.findByText("No page passes these filters.")).toBeVisible();
    await choose("Filter, Pages is over 1,000", "is under", "radio");
    fireEvent.change(await screen.findByLabelText("Pages is under"), { target: { value: "500" } });
    await act(async () => void fireEvent.blur(screen.getByLabelText("Pages is under")));
    expect(await screen.findByText("Dune")).toBeVisible();
  });

  it("filters by day", async () => {
    open(uuid(1));
    await screen.findByText("Emma");
    await choose("Add a filter", "Created");
    await choose("Filter, Created is this month", "This year", "radio");
    expect(page(1).view.filters).toEqual([{ field: "created", op: "in", value: "year" }]);
    await choose("Filter, Created is this year", "is before…", "radio");
    fireEvent.click(await screen.findByRole("button", { name: "Pick Created is before" }));
    await waitFor(() =>
      expect(page(1).view.filters).toEqual([
        { field: "created", op: "before", value: "2026-12-25" },
      ]),
    );
  });

  it("drops a filter on a field that is gone with the next change", async () => {
    const gone = { field: "gone", op: "empty" } as const;
    h.server.pages.set(uuid(1), { ...page(1), view: { ...page(1).view, filters: [gone] } });
    open(uuid(1));
    expect(await screen.findByText("Emma")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Remove filter/ })).toBeNull();
    await choose("Add a filter", "Owned");
    await waitFor(() => expect(page(1).view.filters).toEqual([{ field: "o", op: "yes" }]));
    expect(screen.queryByText("Emma")).toBeNull();
  });

  it("finds pages by their values and by the words inside them", async () => {
    open(uuid(1));
    await screen.findByText("Emma");
    await type("Find in this collection", "to read");
    expect(screen.queryByText("Emma")).toBeNull();
    expect(screen.getByText("Dune")).toBeVisible();
    h.server.api.listNotes.mockResolvedValueOnce({ pages: [page(3)], nextOffset: null });
    await type("Find in this collection", "matchmaker");
    expect(await screen.findByText("Emma")).toBeVisible();
    await type("Find in this collection", "nothing like it");
    expect(await screen.findByText("No page here has those words.")).toBeVisible();
  });

  it("shows its pages on a shelf and in a month", async () => {
    const read: NoteField = { id: "d", name: "Read on", type: "date" };
    h.server.pages.set(uuid(1), { ...page(1), fields: [...fields, read] });
    h.server.pages.set(uuid(2), { ...page(2), properties: { d: "2026-12-25" } });
    open(uuid(1));
    await screen.findByText("Dune");
    await choose("Change the view List", "Calendar", "radio");
    expect(screen.getByText("1 page has nothing under Read on.")).toBeVisible();
    await press("December 25, 1 page");
    await press("New page on this day");
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ value: "d:2026-12-25" }) }),
    );
    await press("Month after");
    expect(screen.getByText("January 2027")).toBeVisible();
    await press("Today");
    await choose("Change the view Calendar", "Created", "radio");
    expect(page(1).view.dateBy).toBe("created");
    await choose("Change the view Calendar", "Shelf", "radio");
    expect(page(1).view.layout).toBe("shelf");
  });

  it("fits every view on a phone in the dark, and shows what is pressed", async () => {
    h.width = 360;
    h.theme = "dark";
    const read: NoteField = { id: "d", name: "Read on", type: "date" };
    h.server.pages.set(uuid(1), { ...page(1), fields: [...fields, read] });
    h.server.pages.set(uuid(2), { ...page(2), properties: { s: "todo", d: "2026-12-25" } });
    const hold = () => {
      // Each control answers a finger before it is let go.
      for (const one of screen.getAllByRole("button")) {
        fireEvent.mouseDown(one);
        fireEvent.mouseUp(one);
      }
    };
    open(uuid(1));
    await screen.findByText("Dune");
    // There is room for the picture of what sorts, not for its name.
    expect(button("Sort by, Last edited")).toBeVisible();
    expect(screen.queryByText("Last edited")).toBeNull();
    expect(screen.queryByText("Fields")).toBeNull();
    await choose("Add a filter", "Status");
    hold();
    await press(/^Remove filter/);
    await choose("Add a filter", "Name");
    fireEvent.change(await screen.findByLabelText("Name has"), { target: { value: "un" } });
    await act(async () => void fireEvent.blur(screen.getByLabelText("Name has")));
    expect(page(1).view.filters).toEqual([{ field: "title", op: "contains", value: "un" }]);
    // What was typed is there to go on from.
    await choose("Filter, Name has un", "has", "radio");
    expect(await screen.findByLabelText("Name has")).toHaveValue("un");
    await act(async () => void fireEvent.blur(screen.getByLabelText("Name has")));
    await press(/^Remove filter/);

    await choose("Change the view List", "Calendar", "radio");
    hold();
    // The day's pages are under the month, and a day stays open when it is pressed again.
    await press("December 25, 1 page");
    await press("December 25, 1 page");
    expect(screen.getByText("Dune")).toBeVisible();
    hold();
    await press("December 24, 0 pages");
    expect(screen.getByText("Nothing on this day.")).toBeVisible();
    await press("Month before");
    hold();
    await press("Today");
    for (const [from, to] of [
      ["Calendar", "Shelf"],
      ["Shelf", "Table"],
      ["Table", "Board"],
    ] as const) {
      await choose(`Change the view ${from}`, to, "radio");
      expect(screen.getByText("Emma")).toBeVisible();
      hold();
    }
  });

  it("shows a month's pages in its days where there is room, and says how many more there are", async () => {
    h.width = 900;
    const read: NoteField = { id: "d", name: "Read on", type: "date" };
    h.server.pages.set(uuid(1), {
      ...page(1),
      fields: [read],
      view: { ...page(1).view, layout: "calendar", dateBy: "d" },
    });
    h.server.add(
      ...Array.from({ length: 6 }, (_, n) =>
        notePage(20 + n, {
          title: `Part ${n}`,
          parentId: uuid(1),
          properties: { d: "2026-12-10" },
        }),
      ),
    );
    open(uuid(1));
    expect(await screen.findByText(/^\d more$/)).toBeVisible();
    expect(screen.getByText("2 pages have nothing under Read on.")).toBeVisible();
    // Pressing the day again closes its list.
    await press("December 10, 6 pages");
    expect(button("New page on this day")).toBeVisible();
    await press("December 10, 6 pages");
    expect(screen.queryByRole("button", { name: "New page on this day" })).toBeNull();
  });

  it("draws a hundred at a time", async () => {
    h.server.add(
      ...Array.from({ length: 120 }, (_, n) =>
        notePage(100 + n, { title: `Book ${n}`, parentId: uuid(1), properties: { s: "todo" } }),
      ),
    );
    open(uuid(1));
    await press(await screen.findByRole("button", { name: "Show 22 more" }).then(() => /^Show 22/));
    expect(screen.queryByRole("button", { name: /^Show \d+ more/ })).toBeNull();
    await choose("Change the view List", "Board", "radio");
    await press("Show 71 more");
    expect(screen.queryByRole("button", { name: /^Show \d+ more/ })).toBeNull();
  });

  it("is shown on another page in one of its views", async () => {
    h.server.pages.set(uuid(1), {
      ...page(1),
      view: {
        ...page(1).view,
        tabs: [{ ...page(1).view, id: "t", name: "Mine", layout: "table" }],
      },
    });
    h.server.add(
      notePage(5, {
        blocks: [{ id: "r", indent: 0, type: "record", record: { kind: "page", id: uuid(1) } }],
      } as Partial<Note>),
    );
    h.server.records.push(record("page", uuid(1), "Books", { detail: "Collection" }));
    const view = open(uuid(5));
    await screen.findByText("Books");
    await choose("Actions", "Show its pages");
    const books = await screen.findByRole("group", { name: "Books" });
    expect(await within(books).findByText("Dune")).toBeVisible();
    await choose("View, List", "Mine", "radio");
    expect(await screen.findByLabelText("Pages of Dune")).toBeVisible();
    await press("Open Books");
    await leave(view);
    expect(page(5).blocks).toMatchObject([{ show: "t" }]);
  });

  it("keeps two quick changes to its views, and one from another device", async () => {
    open(uuid(1));
    await screen.findByText("Dune");
    // An agent named the view meanwhile.
    h.server.pages.set(uuid(1), { ...page(1), view: { ...page(1).view, name: "Reading" } });
    await act(async () => {
      fireEvent.click(button("Sort by, Last edited"));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "Name" }));
      fireEvent.click(button("Change the view List"));
    });
    await act(async () => void fireEvent.click(screen.getByRole("radio", { name: "Table" })));
    await waitFor(() =>
      expect(page(1).view).toMatchObject({ name: "Reading", sortBy: "title", layout: "table" }),
    );
    h.server.api.updateNote.mockRejectedValueOnce(refused(400));
    await choose("Change the view Reading", "Shelf", "radio");
    expect(await screen.findByRole("button", { name: "Sort by Name" })).toBeVisible();
    expect(page(1).view.layout).toBe("table");
  });

  it("puts a removed view back where it was", async () => {
    open(uuid(1));
    await screen.findByText("Dune");
    await choose("New view", "Table");
    const undo = async (name: string) => {
      await choose(`Change the view ${name}`, "Remove view");
      expect(screen.getAllByRole("tab")).toHaveLength(1);
      await waitFor(() => expect(h.success).toHaveBeenCalled());
      const [, { action }] = h.success.mock.lastCall as never as [
        string,
        { action: { onClick: (event: object) => void } },
      ];
      await act(async () => action.onClick({ preventDefault() {} }));
      await waitFor(() => expect(screen.getAllByRole("tab")).toHaveLength(2));
      expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"))).toEqual([
        "List",
        "Table",
      ]);
      h.success.mockClear();
    };
    await undo("Table");
    await act(async () => void fireEvent.click(screen.getByRole("tab", { name: "List" })));
    await undo("List");
    expect(page(1).view).toMatchObject({ layout: "list", tabs: [{ layout: "table" }] });
  });

  it("shows a moved card at once, and puts it back when that could not be saved", async () => {
    h.server.pages.set(uuid(1), { ...page(1), view: { ...page(1).view, layout: "board" } });
    open(uuid(1));
    const column = (name: string) => within(screen.getByRole("group", { name }));
    await screen.findByText("Dune");
    let answer: (error: Error) => void = () => {};
    h.server.api.updateNote.mockImplementationOnce(() => new Promise((_, fail) => (answer = fail)));
    await choose("Move Dune", "Finished", "radio");
    expect(await column("Finished").findByText("Dune")).toBeVisible();
    await act(async () => answer(refused(400)));
    expect(await column("To read").findByText("Dune")).toBeVisible();
  });

  it("looks through pages that are not loaded, and says nothing before it knows", async () => {
    open(uuid(1));
    await screen.findByText("Emma");
    let answer: (list: { pages: Note[]; nextOffset: null }) => void = () => {};
    h.server.api.listNotes.mockImplementationOnce(() => new Promise((done) => (answer = done)));
    await type("Find in this collection", "zebra");
    await waitFor(() =>
      expect(h.server.api.listNotes).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "zebra" }),
      ),
    );
    expect(screen.queryByText("No page here has those words.")).toBeNull();
    await act(async () => answer({ pages: [notePage(9, { title: "Stripes" })], nextOffset: null }));
    expect(await screen.findByText("Stripes")).toBeVisible();
    h.server.api.listNotes.mockRejectedValueOnce(refused(400));
    await type("Find in this collection", "giraffe");
    fireEvent.click(await screen.findByRole("button", { name: "Search again" }));
    expect(await screen.findByText("No page here has those words.")).toBeVisible();
  });

  it("says so on another page when it can't be read, and tries again", async () => {
    const shown = { id: "r", indent: 0, type: "record", record: { kind: "page", id: uuid(1) } };
    h.server.add(notePage(5, { blocks: [{ ...shown, show: "main" }] } as Partial<Note>));
    h.server.records.push(record("page", uuid(1), "Books", { detail: "Collection" }));
    const read = h.server.api.getNote.getMockImplementation() as (id: string) => Promise<Note>;
    h.server.api.getNote.mockImplementation(async (id) => {
      if (id === uuid(1)) throw refused(400);
      return read(id);
    });
    open(uuid(5));
    const books = await screen.findByRole("group", { name: "Books" });
    const retry = await within(books).findByRole("button", { name: "Retry loading" });
    expect(within(books).queryByText("No pages here yet.")).toBeNull();
    h.server.api.getNote.mockImplementation(read);
    fireEvent.click(retry);
    expect(await within(books).findByText("Dune")).toBeVisible();
  });

  it("is made before a page can be put in it", async () => {
    open(uuid(8), { new: "1", kind: "collection" });
    await title();
    await press("New page in this collection");
    await waitFor(() =>
      expect(h.push).toHaveBeenLastCalledWith(
        expect.objectContaining({ params: expect.objectContaining({ parent: uuid(8) }) }),
      ),
    );
    expect(h.server.pages.get(uuid(8))).toMatchObject({ kind: "collection" });
  });

  it("asks each page in it for its fields", async () => {
    const all: NoteField[] = [
      ...fields,
      { id: "d", name: "Read on", type: "date" },
      { id: "u", name: "Review", type: "url" },
      {
        id: "g",
        name: "Genres",
        type: "multi_select",
        options: [
          { id: "sf", name: "Sci-fi" },
          { id: "cl", name: "Classic" },
        ],
      },
    ];
    h.server.pages.set(uuid(1), { ...page(1), fields: all });
    open(uuid(2));
    await title();
    await choose(
      await screen.findByRole("button", { name: "Status, To read" }).then(() => /^Status/),
      "Finished",
      "radio",
    );
    await waitFor(() => expect(page(2).properties.s).toBe("done"));
    await act(async () => void fireEvent.click(screen.getByRole("switch", { name: "Owned" })));
    expect(page(2).properties.o).toBe(false);
    await press("Read on, empty");
    await press("Pick Read on");
    expect(page(2).properties.d).toBe("2026-12-25");
    await choose("Genres, empty", "Sci-fi", "checkbox");
    expect(page(2).properties.g).toEqual(["sf"]);
    await act(async () => void fireEvent.click(screen.getByRole("checkbox", { name: "Sci-fi" })));
    expect(page(2).properties.g).toBeUndefined();
    // Two choices tapped before the first is saved are both kept.
    const both = ["Sci-fi", "Classic"].map((name) => screen.getByRole("checkbox", { name }));
    await act(async () => {
      for (const one of both) fireEvent.click(one);
    });
    expect(page(2).properties.g).toEqual(["sf", "cl"]);
    const set = async (label: string, value: string) => {
      await type(label, value);
      await act(async () => void fireEvent.blur(screen.getByLabelText(label)));
    };
    await set("Pages", "many");
    expect(screen.getByText("Pages needs a number.")).toBeVisible();
    await set("Pages", "1,200");
    expect(page(2).properties.p).toBe(1200);
    await set("Pages", "");
    expect(page(2).properties.p).toBeUndefined();
    await set("Review", "example.com/dune");
    expect(page(2).properties.u).toBe("https://example.com/dune");
    expect(await screen.findByRole("link", { name: "Open Review" })).toBeVisible();
    // What was typed stays when it can't be saved.
    h.server.api.updateNote.mockRejectedValueOnce(refused(503));
    await set("Pages", "300");
    expect(screen.getByLabelText("Pages")).toHaveValue("300");
    await act(async () => void fireEvent.blur(screen.getByLabelText("Pages")));
    expect(page(2).properties.p).toBe(300);
    await set("Review", " https://example.com/dune ");
    expect(screen.getByLabelText("Review")).toHaveValue("https://example.com/dune");
  });

  it("turns into a page and back", async () => {
    open(uuid(1));
    await title();
    await choose("Page actions", "Turn into page");
    expect(page(1).kind).toBe("page");
    await choose("Page actions", "Turn into collection");
    expect(page(1).kind).toBe("collection");
  });
});

describe("history", () => {
  const version = {
    id: uuid(50),
    revision: 1,
    title: "Before",
    preview: "old words",
    editedBy: "agent" as const,
    createdAt: "2026-12-20T12:00:00.000Z",
    blocks: [line("a", "old words")],
  };
  it("shows an earlier version and goes back to it", async () => {
    h.server.add(notePage(1, { title: "Now", blocks: [line("a", "new words")] }));
    h.server.versions.set(uuid(1), [version]);
    open(uuid(1));
    await title();
    await choose("Page actions", "History");
    const row = await screen.findByText("old words");
    expect(screen.getByText("Agent")).toBeVisible();
    fireEvent.click(row);
    expect(await screen.findByRole("heading", { name: "Before" })).toBeVisible();
    await press("All versions");
    fireEvent.click(await screen.findByText("old words"));
    await screen.findByRole("heading", { name: "Before" });
    h.server.api.restoreNoteVersion.mockRejectedValueOnce(refused(500));
    await press("Use this version");
    expect(h.error).toHaveBeenCalledWith("Couldn’t go back to this version", expect.anything());
    await press("Use this version");
    expect(await title()).toHaveValue("Before");
  });

  it("says when there is none, and loads again after a failure", async () => {
    h.server.add(notePage(1));
    h.server.api.listNoteVersions.mockRejectedValueOnce(refused(429));
    open(uuid(1));
    await title();
    await choose("Page actions", "History");
    fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
    expect(
      await screen.findByText("Earlier versions show here once this page changes."),
    ).toBeVisible();
  });
});

describe("the lists", () => {
  it("shows pinned pages first, and what is searched for", async () => {
    h.server.add(
      notePage(1, { title: "Groceries", pinnedAt: "2026-12-01T00:00:00.000Z", private: true }),
      notePage(2, { title: "Lisbon", icon: "🧳", color: "green", editedBy: "agent" }),
    );
    show(<RecentPage />);
    expect(await screen.findByText("Pinned")).toBeVisible();
    expect(screen.getByText("🧳")).toBeVisible();
    expect(screen.getByText(/^Hidden from agents/)).toBeVisible();
    act(() => setNoteSearch("lis"));
    await waitFor(() => expect(screen.queryByText("Groceries")).toBeNull());
    expect(screen.getByText("Search")).toBeVisible();
    act(() => setNoteSearch("nothing"));
    expect(await screen.findByText("No notes match")).toBeVisible();
    h.header.menu?.find(({ id }) => id === "collection")?.onPress();
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ kind: "collection" }) }),
    );
    h.header.menu?.find(({ id }) => id === "trash")?.onPress();
    expect(h.push).toHaveBeenLastCalledWith("/notes/trash");
  });

  it("offers a page's own actions when its row is held", async () => {
    h.server.add(notePage(1, { title: "Groceries" }), notePage(2, { title: "Home" }));
    show(<RecentPage />);
    await screen.findByText("Groceries");
    const hold = () => act(async () => void fireEvent.contextMenu(button("Open Groceries")));
    await hold();
    await press("Pin");
    expect(await screen.findByText("Pinned")).toBeVisible();
    await hold();
    await press("Move");
    const home = await screen.findByLabelText(/^Home/);
    await act(async () => void fireEvent.click(home));
    await waitFor(() => expect(page(1).parentId).toBe(uuid(2)));
    await act(async () => {});
    await hold();
    await press("Move to Trash");
    expect(page(1).trashedAt).not.toBeNull();
  });

  it("folds the pages inside a page under it, and keeps them open", async () => {
    h.server.add(
      notePage(1, { title: "Home" }),
      notePage(2, { title: "Kitchen", parentId: uuid(1) }),
      notePage(3, { title: "Empty" }),
      notePage(4, { title: "Books", kind: "collection" }),
    );
    h.href = `/notes/page?id=${uuid(3)}`;
    const view = show(<PagesPage />);
    expect(await screen.findByRole("link", { name: "Empty" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
    // A page with nothing inside has no arrow, and neither does a collection.
    expect(screen.getAllByRole("button", { name: /^Show pages in/ })).toHaveLength(1);
    expect(screen.queryByText("Kitchen")).toBeNull();
    await press("Show pages in Home");
    expect(await screen.findByRole("link", { name: "Kitchen" })).toBeVisible();
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Kitchen" })));
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ id: uuid(2) }) }),
    );
    view.unmount();
    const again = show(<PagesPage />);
    expect(await screen.findByRole("link", { name: "Kitchen" })).toBeVisible();
    await press("Fold pages in Home");
    expect(screen.queryByText("Kitchen")).toBeNull();
    again.unmount();
    show(<CollectionsPage />);
    expect(await screen.findByText("Books")).toBeVisible();
    expect(screen.getByText("Empty collection")).toBeVisible();
    expect(screen.queryByText("Home")).toBeNull();
  });

  it("says what to do when there is nothing, and shows more when there is", async () => {
    const none = show(<CollectionsPage />);
    expect(await screen.findByText("No collections yet")).toBeVisible();
    await press("New collection");
    expect(h.push).toHaveBeenCalled();
    none.unmount();
    h.server.add(...Array.from({ length: 101 }, (_, n) => notePage(n + 1)));
    show(<RecentPage />);
    await screen.findByText("Page 1");
    expect(screen.queryByText("Page 101")).toBeNull();
    await press("Show more");
    expect(await screen.findByText("Page 101")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("opens on the page written last, where it was left, with what it leads to", async () => {
    h.server.add(
      notePage(1, {
        title: "Trip",
        updatedAt: "2026-12-30T10:00:00.000Z",
        blocks: [
          line("a", "Pack **light**"),
          line("b", "Book the ferry"),
          { id: "r", type: "record", indent: 0, record: { kind: "page", id: uuid(2) } },
        ] as NoteBlock[],
      }),
      notePage(2, { title: "Places", updatedAt: "2026-12-20T10:00:00.000Z" }),
    );
    h.server.records.push(record("page", uuid(2), "Places"));
    const written = open(uuid(1));
    await title();
    await press("Book the ferry");
    await leave(written);
    show(<RecentPage />);
    expect(await screen.findByText("Pick up Trip where you left off")).toBeVisible();
    expect(screen.getByText("You stopped at “Book the ferry”")).toBeVisible();
    // Once on its sheet of paper, and once in the list of days.
    await waitFor(() => expect(screen.getAllByText("Places").length).toBe(2));
    await press("Open");
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ id: uuid(1) }) }),
    );
  });

  it("says when an agent changed the last page, and opens a collection's newest page", async () => {
    h.server.add(
      notePage(1, {
        title: "Books",
        kind: "collection",
        newest: { id: uuid(2), title: "Dune", updatedAt: "2026-12-30T10:00:00.000Z" },
      } as Partial<Note>),
      notePage(2, {
        title: "Dune",
        parentId: uuid(1),
        editedBy: "agent",
        blocks: [line("a", "Sand")],
      }),
    );
    show(<RecentPage />);
    expect(await screen.findByText("Your agent changed Dune")).toBeVisible();
    expect(screen.getAllByText("Sand")[0]).toBeVisible();
    expect(screen.getByText("Latest: Dune")).toBeVisible();
  });

  it("loads again after a failure", async () => {
    h.server.api.listNotes.mockRejectedValueOnce(refused(429));
    show(<RecentPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Retry loading" }));
    expect(await screen.findByText("No notes yet")).toBeVisible();
  });

  it("puts pages back from Trash or deletes them for good", async () => {
    const trashedAt = "2026-12-23T00:00:00.000Z";
    h.server.add(notePage(1, { trashedAt }), notePage(2, { trashedAt }));
    show(<TrashPage />);
    await screen.findByText("Page 1");
    await act(async () => void fireEvent.contextMenu(button(/Page 1/)));
    await press("Put back");
    expect(page(1).trashedAt).toBeNull();
    await waitFor(() => expect(screen.queryByText("Page 1")).toBeNull());
    await act(async () => void fireEvent.contextMenu(button(/Page 2/)));
    await press("Delete forever");
    expect(h.server.pages.has(uuid(2))).toBe(false);
    expect(await screen.findByText("Trash is empty")).toBeVisible();
  });
});

describe("notes about a record", () => {
  it("lists them on the record and starts a new one", async () => {
    h.server.add(notePage(1, { title: "Questions" }));
    h.server.about.set(`event:${uuid(5)}`, [uuid(1)]);
    show(<NotesAbout record={{ kind: "event", id: uuid(5) }} />);
    expect(await screen.findByText("Your notes")).toBeVisible();
    expect(button("Open Questions")).toBeVisible();
    await press("Add note");
    expect(h.push).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: expect.objectContaining({ about: `event:${uuid(5)}` }) }),
    );
  });

  it("stays out of an account that shares only a part", () => {
    h.auth = {
      status: "signedIn",
      user: { id: "guest", workspaces: ["finances"] },
    };
    show(<NotesAbout record={{ kind: "event", id: uuid(5) }} />);
    expect(screen.queryByText("Add note")).toBeNull();
  });
});
