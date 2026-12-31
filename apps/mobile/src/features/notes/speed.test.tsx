// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as native from "../../../test/native";
import { leaveTo } from "../../navigation/leave-to";
import { MobileDataProvider } from "../tasks/data";
import { NotesKeys, openGoTo } from "./keys";
import { TemplatesPage } from "./list-pages";
import { dayId, line, notePage, notesServer, record, refused, uuid } from "./notes.test-support";
import { openNote } from "./open";
import { stopNoteSessions } from "./open-sessions";
import { NotePage } from "./page-screen";
import { panes } from "./panes";

const h = vi.hoisted(() => ({
  server: undefined as unknown as ReturnType<typeof import("./notes.test-support").notesServer>,
  params: {} as Record<string, string>,
  path: "/notes",
  header: {} as { menu?: { id: string; label: string; onPress: () => void }[] },
  push: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("react-native-webview", () => ({ WebView: () => null }));
vi.mock("../../components/dropdown", async () => ({
  ...(await import("../../../test/dropdown")),
  DropdownSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
  DropdownRowFace: ({ item }: { item: { label: string } }) => <span>{item.label}</span>,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/modal", () => ({
  Modal: ({ children }: PropsWithChildren) => <div role="dialog">{children}</div>,
}));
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
vi.mock("../appearance/look-editor", () => ({ LookSheet: () => null }));
vi.mock("../tasks/date-field", () => ({ DateField: () => null }));
vi.mock("../shell/leave-page", () => ({ leavePage: (go: () => void) => go() }));
vi.mock("../auth/context", () => {
  const session = { api: () => h.server.api, epoch: () => 1 };
  const user = { id: "cooper", planningTimezone: "UTC" };
  const state = { status: "signedIn", user };
  return { useOptionalAuth: () => null, useAuth: () => ({ state, session }) };
});
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("./choose-pictures", () => ({}));
vi.mock("expo-router", async () => {
  const { useEffect } = await import("react");
  return {
    router: { push: h.push, back: vi.fn(), replace: h.replace, setParams: h.setParams },
    useNavigation: () => ({ setParams: vi.fn() }),
    useLocalSearchParams: () => h.params,
    useUnstableGlobalHref: () => h.path,
    usePathname: () => h.path.split("?")[0],
    useFocusEffect: (effect: () => undefined) => useEffect(effect, [effect]),
  };
});
vi.mock("../../navigation/leave-to", () => ({ leaveTo: vi.fn() }));
vi.mock("sonner-native", () => ({
  toast: {
    ...h,
    success: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
    error: h.error,
  },
}));

const today = new Date().toISOString().slice(0, 10);
function show(params: Record<string, string> = {}, page = true) {
  h.params = params;
  h.path = page ? "/notes/page" : "/notes";
  return render(
    <MobileDataProvider>
      {page && <NotePage />}
      <NotesKeys />
    </MobileDataProvider>,
  );
}
const press = (key: string, more: KeyboardEventInit = {}) =>
  act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
        ...more,
      }),
    );
  });
const box = () => screen.findByLabelText("Go to a page or do something");
const opened = (go: typeof h.push) => go.mock.lastCall?.[0];

beforeEach(() => {
  h.server = notesServer();
  native.Platform.OS = "web";
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  stopNoteSessions();
  native.Platform.OS = "ios";
});

describe("⌘K", () => {
  it("opens the page whose name is typed", async () => {
    h.server.add(notePage(1, { title: "Lisbon trip" }), notePage(2, { title: "Books" }));
    show({}, false);
    await press("k");
    const field = await box();
    await screen.findByRole("button", { name: "Lisbon trip" });
    fireEvent.change(field, { target: { value: "boo" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Lisbon trip" })).toBeNull());
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() =>
      expect(opened(h.push)).toEqual({ pathname: "/notes/page", params: { id: uuid(2) } }),
    );
    expect(screen.queryByLabelText("Go to a page or do something")).toBeNull();
  });
  it("waits for the page that was named when Return comes at once", async () => {
    h.server.add(notePage(1, { title: "Lisbon trip" }), notePage(2, { title: "Books" }));
    show({}, false);
    await press("k");
    const field = await box();
    await screen.findByRole("button", { name: "Lisbon trip" });
    fireEvent.change(field, { target: { value: "books" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(h.push).not.toHaveBeenCalled();
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    expect(opened(h.push)).toEqual({ pathname: "/notes/page", params: { id: uuid(2) } });
  });
  it("begins a page with a name that is not there yet", async () => {
    show({}, false);
    act(openGoTo);
    const field = await box();
    fireEvent.change(field, { target: { value: "Garden plan" } });
    fireEvent.click(await screen.findByRole("button", { name: "New page “Garden plan”" }));
    expect(opened(h.push)).toMatchObject({ params: { new: "1", title: "Garden plan" } });
  });
  it("runs what the open page's menu offers", async () => {
    h.server.add(notePage(1, { title: "Lisbon trip" }));
    show({ id: uuid(1) });
    await screen.findByDisplayValue("Lisbon trip");
    await press("k");
    const field = await box();
    fireEvent.change(field, { target: { value: "pin" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(h.server.pages.get(uuid(1))?.pinnedAt).toBeTruthy());
  });
  it("wraps around the list and closes from outside", async () => {
    show({}, false);
    await press("k");
    const field = await box();
    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(screen.getByRole("button", { name: "Shortcuts" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByLabelText("Go to a page or do something")).toBeNull();
  });
  it("makes a link instead over selected words", async () => {
    show({}, false);
    const words = document.createElement("div");
    words.className = "note-page";
    words.textContent = "some words";
    document.body.append(words);
    document.getSelection()?.selectAllChildren(words);
    const event = new KeyboardEvent("keydown", {
      key: "k",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => void words.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
    words.remove();
  });
});

describe("the other keys", () => {
  it("open a new page, today and the list of shortcuts", async () => {
    show({}, false);
    await press("n");
    expect(opened(h.push)).toMatchObject({ params: { new: "1" } });
    await press("d");
    expect(opened(h.push)).toEqual({ pathname: "/notes/page", params: { day: today } });
    await press("/");
    expect(within(await screen.findByRole("dialog")).getByText("Shortcuts")).toBeTruthy();
    // A sheet has the keyboard now.
    h.push.mockClear();
    await press("n");
    expect(h.push).not.toHaveBeenCalled();
  });
  it("belong to the browser away from a page, and everywhere outside Notes", async () => {
    show({}, false);
    await press("f");
    expect(screen.queryByLabelText("Find on this page")).toBeNull();
    cleanup();
    h.path = "/tasks";
    render(
      <MobileDataProvider>
        <NotesKeys />
      </MobileDataProvider>,
    );
    await press("k");
    expect(screen.queryByLabelText("Go to a page or do something")).toBeNull();
  });
  it("move the open page", async () => {
    h.server.add(notePage(1, { title: "Lisbon trip" }));
    show({ id: uuid(1) });
    await screen.findByDisplayValue("Lisbon trip");
    await press("P", { shiftKey: true });
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
  it("find words on the page and go around them", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const set = vi.fn();
    vi.stubGlobal("CSS", { highlights: { set, delete: vi.fn() } });
    vi.stubGlobal(
      "Highlight",
      class {
        ranges: Range[];
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      },
    );
    vi.stubGlobal(
      "CSSStyleSheet",
      class {
        replaceSync() {}
      },
    );
    Object.defineProperty(document, "adoptedStyleSheets", { value: [], writable: true });
    h.server.add(
      notePage(1, {
        title: "Lisbon trip",
        blocks: [line("a", "Two **din**ners and a dinner"), line("b", "Dinner")],
      }),
    );
    show({ id: uuid(1) });
    await screen.findByDisplayValue("Lisbon trip");
    const page = screen.getByDisplayValue("Lisbon trip").closest("main, body") as HTMLElement;
    page.id = "note-page";
    await press("f");
    const field = await screen.findByLabelText("Find on this page");
    fireEvent.change(field, { target: { value: "dinner" } });
    expect(screen.getByText("1 of 3")).toBeTruthy();
    const current = () => set.mock.calls.findLast(([name]) => name === "nohmi-find-now")?.[1];
    // Bold ends inside the word, and it is still one word.
    expect(current().ranges[0].toString()).toBe("dinner");
    fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
    expect(screen.getByText("3 of 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("1 of 3")).toBeTruthy();
    fireEvent.change(field, { target: { value: "zebra" } });
    expect(screen.getByText("None")).toBeTruthy();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByLabelText("Find on this page")).toBeNull();
    page.removeAttribute("id");
    vi.unstubAllGlobals();
  });
});

describe("a day's page", () => {
  it("starts with the day and is made by the first word written on it", async () => {
    h.server.dayBlocks.push({
      id: "e",
      indent: 0,
      type: "record",
      record: { kind: "event", id: uuid(3) },
    });
    h.server.records.push(record("event", uuid(3), "Dentist"));
    native.Platform.OS = "ios";
    show({ day: "2026-12-31" });
    expect(await screen.findByDisplayValue("Day 2026-12-31")).toBeTruthy();
    expect(await screen.findByText("Dentist")).toBeTruthy();
    cleanup();
    expect(h.server.api.createNote).not.toHaveBeenCalled();
    show({ day: "2026-12-31" });
    fireEvent.click(await screen.findByLabelText("Write at the end of the page"));
    fireEvent.change(await screen.findByLabelText("Text"), { target: { value: "Quiet day" } });
    await waitFor(() => expect(h.server.pages.has(dayId("2026-12-31"))).toBe(true), {
      timeout: 3000,
    });
    expect(h.server.api.createNote.mock.lastCall?.[0]).toMatchObject({
      day: "2026-12-31",
      private: true,
      title: "Day 2026-12-31",
    });
  });
  it("goes to the days beside it and back to today", async () => {
    show({ day: "2026-01-01" });
    fireEvent.click(await screen.findByRole("button", { name: "Day before" }));
    expect(opened(h.replace)).toMatchObject({ params: { day: "2025-12-31" } });
    fireEvent.click(screen.getByRole("button", { name: "Day after" }));
    expect(opened(h.replace)).toMatchObject({ params: { day: "2026-01-02" } });
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(opened(h.replace)).toMatchObject({ params: { day: today } });
  });
  it("opens the page that is there, and tries again when it can't be read", async () => {
    const id = dayId("2026-01-05");
    h.server.add(notePage(1, { id, title: "Monday", day: "2026-01-05" }));
    h.server.api.getNoteDay.mockRejectedValueOnce(refused(403));
    show({ day: "2026-01-05" });
    fireEvent.click(await screen.findByText("Retry loading", {}, { timeout: 4000 }));
    expect(await screen.findByDisplayValue("Monday")).toBeTruthy();
    expect(h.header.menu?.some(({ id }) => id === "template")).toBe(false);
  });
  it("says that agents can't see it before it is made", async () => {
    show({ day: "2026-01-06" });
    expect(await screen.findByText("Hidden from agents")).toBeTruthy();
    expect(h.header.menu?.find(({ id }) => id === "private")?.label).toBe("Show to agents");
  });
});

describe("templates", () => {
  const template = notePage(1, {
    title: "Meeting notes",
    template: true,
    blocks: [line("a", "Who was there")],
  });
  it("start an empty page as a copy", async () => {
    h.server.add(template);
    show({ id: uuid(50), new: "1" });
    fireEvent.click(await screen.findByRole("button", { name: "Start from Meeting notes" }));
    await waitFor(() => expect(h.replace).toHaveBeenCalled());
    expect(h.server.api.createNote.mock.lastCall?.[0]).toMatchObject({
      copyOf: uuid(1),
      parentId: null,
    });
  });
  it("say so on the page, and start one from there", async () => {
    h.server.add(template);
    show({ id: uuid(1) });
    fireEvent.click(await screen.findByRole("button", { name: "Start a page" }));
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    h.server.api.createNote.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(screen.getByRole("button", { name: "Start a page" }));
    await waitFor(() => expect(h.error).toHaveBeenCalled());
  });
  it("are made from any page, which can be duplicated too", async () => {
    h.server.add(notePage(2, { title: "Plan" }));
    show({ id: uuid(2) });
    await screen.findByDisplayValue("Plan");
    const choose = (id: string) =>
      act(async () => h.header.menu?.find((action) => action.id === id)?.onPress());
    await choose("duplicate");
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    expect(h.server.api.createNote.mock.lastCall?.[0]).toMatchObject({ title: "Plan copy" });
    await choose("template");
    await waitFor(() => expect(h.server.pages.get(uuid(2))?.template).toBe(true));
  });
  it("have a page of their own", async () => {
    render(
      <MobileDataProvider>
        <TemplatesPage />
      </MobileDataProvider>,
    );
    expect(await screen.findByText("No templates yet")).toBeTruthy();
    cleanup();
    h.server.add(template);
    render(
      <MobileDataProvider>
        <TemplatesPage />
      </MobileDataProvider>,
    );
    expect(await screen.findByLabelText("Open Meeting notes")).toBeTruthy();
  });
});

describe("links in a line", () => {
  const write = async (text: string) => {
    h.server.add(notePage(1, { title: "Plan", private: true, blocks: [line("a", "Go to ")] }));
    show({ id: uuid(1) });
    fireEvent.click(await screen.findByText("Go to"));
    const field = await screen.findByDisplayValue("Go to");
    fireEvent.change(field, { target: { value: text } });
  };
  it("lead to a page that is there", async () => {
    h.server.records.push(record("page", uuid(2), "Lisbon"), record("page", uuid(1), "Plan"));
    await write("Go to [[");
    fireEvent.click(await screen.findByRole("button", { name: "Link Lisbon" }));
    expect(screen.queryByRole("button", { name: "Link Plan" })).toBeNull();
    expect(await screen.findByDisplayValue(`Go to [Lisbon](nohmi:page/${uuid(2)})`)).toBeTruthy();
  });
  it("make the page, hidden like the one it is named on", async () => {
    await write("Go to [[Porto");
    fireEvent.click(await screen.findByRole("button", { name: "Link New page “Porto”" }));
    await screen.findByDisplayValue(/Go to \[Porto\]/);
    expect(h.server.api.createNote.mock.lastCall?.[0]).toEqual({ title: "Porto", private: true });
  });
  it("make it hidden when the page it is named on is not saved yet and sits inside a hidden one", async () => {
    h.server.api.createNote.mockImplementationOnce(async (input) => {
      const made = notePage(60, { id: input.id as string, private: true });
      h.server.add(made);
      return made;
    });
    show({ id: uuid(60), new: "1", parent: uuid(1) });
    fireEvent.click(await screen.findByLabelText("Write at the end of the page"));
    const field = screen.getAllByRole("textbox").at(-1) as HTMLElement;
    fireEvent.change(field, { target: { value: "[[Porto" } });
    fireEvent.click(await screen.findByRole("button", { name: "Link New page “Porto”" }));
    await waitFor(() =>
      expect(h.server.api.createNote).toHaveBeenLastCalledWith({ title: "Porto", private: true }),
    );
  });
  it("reach other workspaces with @", async () => {
    h.server.records.push(
      record("page", uuid(2), "Notes on milk"),
      record("task", uuid(7), "Milk run"),
    );
    await write("Go to @milk");
    fireEvent.click(await screen.findByRole("button", { name: "Milk run, Task" }));
    expect(await screen.findByDisplayValue(/nohmi:task/)).toBeTruthy();
  });
});

describe("two pages side by side", () => {
  const wide = window.innerWidth;
  const both = { id: uuid(1), beside: uuid(2) };
  beforeEach(() => {
    window.innerWidth = 1400;
    vi.spyOn(native, "useWindowDimensions").mockReturnValue({
      width: 1400,
      height: 900,
      fontScale: 1,
      scale: 1,
    });
    h.server.add(
      notePage(1, { title: "Lisbon trip" }),
      notePage(2, { title: "Books" }),
      notePage(3, { title: "Garden" }),
    );
  });
  afterEach(() => {
    window.innerWidth = wide;
    vi.restoreAllMocks();
  });

  it("opens the second from ⌘K with ⌥↩, and closes it again", async () => {
    show({ id: uuid(1) });
    await press("k");
    fireEvent.change(await box(), { target: { value: "books" } });
    fireEvent.keyDown(await box(), { key: "Enter", altKey: true });
    await waitFor(() => expect(h.setParams).toHaveBeenLastCalledWith({ beside: uuid(2) }));
    cleanup();
    show(both);
    fireEvent.click(await screen.findByRole("button", { name: "Close this page" }));
    expect(h.setParams).toHaveBeenLastCalledWith({ beside: undefined });
  });

  it("opens a page in the half the person is in", async () => {
    show(both);
    await screen.findByRole("region", { name: "Beside" });
    expect(panes.read()).toEqual({ main: uuid(1), beside: uuid(2), active: "beside" });
    openNote(uuid(3));
    expect(h.setParams).toHaveBeenLastCalledWith({ beside: uuid(3) });
    act(() => panes.enter("main"));
    openNote(uuid(3));
    expect(opened(h.push)).toEqual({
      pathname: "/notes/page",
      params: { id: uuid(3), beside: uuid(2) },
    });
    // One of the two that is asked for from the other is only gone to.
    act(() => panes.enter("beside"));
    h.push.mockClear();
    openNote(uuid(1));
    expect(panes.read()?.active).toBe("main");
    expect(h.push).not.toHaveBeenCalled();
    // The second page becoming the first leaves nothing to stand beside it.
    openNote(uuid(2));
    expect(opened(h.push).params).toEqual({ id: uuid(2) });
  });

  it("closes only the second when it is gone or goes to Trash", async () => {
    show({ ...both, beside: uuid(9) });
    expect(await screen.findByText("This page was deleted.")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close this page" }));
    expect(h.setParams).toHaveBeenLastCalledWith({ beside: undefined });
    cleanup();
    h.setParams.mockClear();
    show(both);
    const beside = within(await screen.findByRole("region", { name: "Beside" }));
    await beside.findByRole("button", { name: "Close this page" });
    fireEvent.click(beside.getByLabelText("Page actions"));
    fireEvent.click(await screen.findByText("Move to Trash"));
    await waitFor(() => expect(h.setParams).toHaveBeenLastCalledWith({ beside: undefined }));
    expect(h.server.pages.get(uuid(2))?.trashedAt).toBeTruthy();
    expect(leaveTo).not.toHaveBeenCalled();
  });

  it("keeps the keyboard's commands with the page being written on", async () => {
    const view = show({ id: uuid(1) });
    (await screen.findByLabelText("Title")).focus();
    h.params = both;
    view.rerender(
      <MobileDataProvider>
        <NotePage />
      </MobileDataProvider>,
    );
    await screen.findByRole("region", { name: "Beside" });
    expect(panes.read()?.active).toBe("main");
  });

  it("shows one page where two would be too thin, and opens the other in its place", async () => {
    vi.mocked(native.useWindowDimensions).mockReturnValue({
      width: 900,
      height: 900,
      fontScale: 1,
      scale: 1,
    });
    window.innerWidth = 900;
    show(both);
    await waitFor(() => expect(panes.read()?.beside).toBeNull());
    expect(screen.queryByRole("region", { name: "Beside" })).toBeNull();
    openNote(uuid(3), true);
    expect(opened(h.push).params).toEqual({ id: uuid(3) });
  });
});
