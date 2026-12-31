// @vitest-environment jsdom
import type { NoteBlock, NoteRecord } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorBody, EditorLists } from "./editor.web";
import { FindBar } from "./find-bar";
import { line, uuid } from "./notes.test-support";
import type { RichPage } from "./rich/controller";
import { NoteSession } from "./session";
import { TableBlockView } from "./table-block";
import type { EditorNeeds } from "./use-editor";
import { useEditor } from "./use-editor.web";

const h = vi.hoisted(() => ({ records: [] as object[], problem: vi.fn(), copy: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-dom", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react-dom");
});
// The editor hangs on real elements here, so a View is one.
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  View: ({ style: _, pointerEvents: _p, onLayout: _l, ...props }: Record<string, unknown>) => {
    const dom = Object.entries(props).filter(([key]) => !key.startsWith("accessibility"));
    return <div {...Object.fromEntries(dom)} />;
  },
}));
vi.mock("../../components/dropdown", async () => ({
  ...(await import("../../../test/dropdown")),
  DropdownSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
  DropdownRowFace: ({ item }: { item: { label: string } }) => <span>{item.label}</span>,
  DropdownMenu: ({
    anchor,
    label,
    groups,
    onClose,
    onClosed,
  }: {
    anchor: object | null;
    label: string;
    groups: { items: { id: string; label: string; stays?: boolean; onPress: () => void }[] }[];
    onClose: () => void;
    onClosed: () => void;
  }) =>
    anchor && (
      <div role="menu" aria-label={label}>
        {groups.flatMap(({ items }) =>
          items.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => {
                if (!item.stays) {
                  onClose();
                  onClosed();
                }
                item.onPress();
              }}
            >
              {item.label}
            </button>
          )),
        )}
      </div>
    ),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (words: string) => ({ field: () => h.problem(words), error: h.problem }),
}));
vi.mock("../../components/feedback-places", () => ({ FieldProblem: () => null }));
vi.mock("./copy-text", () => ({ copyText: h.copy }));
vi.mock("./code-block", () => ({
  CodeFoot: ({ onLanguage, example }: { onLanguage: (to: string) => void; example?: object }) => (
    <button type="button" onClick={() => onLanguage("css")}>
      {example ? "Code that runs" : "Code"}
    </button>
  ),
}));
vi.mock("./block-row", () => ({
  BlockRow: ({ block }: { block: NoteBlock }) => <p>Object {block.type}</p>,
}));
vi.mock("./queries", () => ({
  useRecordSearch: () => ({ data: h.records, isPlaceholderData: false }),
}));
vi.mock("./data", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useSnapshot: (session: NoteSession) => useSyncExternalStore(session.subscribe, session.read),
  };
});

let page: RichPage;
const needs: EditorNeeds = {
  records: new Map<string, NoteRecord>(),
  onRecord: vi.fn(),
  onNewPage: vi.fn(),
  onPictures: vi.fn(),
  onLinkedPage: vi.fn(async () => ({ kind: "page" as const, id: uuid(9) })),
  onTask: vi.fn(async () => uuid(8)),
};
function Page({ session, readOnly }: { session: NoteSession; readOnly?: boolean }) {
  const editor = useEditor(session, needs);
  page = editor.page;
  return (
    <>
      <EditorBody session={session} editor={editor} records={undefined} readOnly={readOnly} />
      <EditorLists editor={editor} pageId={session.id} />
    </>
  );
}
function open(blocks: NoteBlock[], readOnly = false) {
  const session = new NoteSession({
    id: uuid(1),
    api: () => ({}) as never,
    drafts: { write: () => true, forget: () => {} },
    start: {},
    blocks,
  });
  const view = render(<Page session={session} readOnly={readOnly} />);
  // Every line is forty high, which jsdom would not say.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const at = [...(page.view?.dom.children ?? [])].indexOf(this);
    return at < 0 ? new DOMRect(0, 0, 600, 400) : new DOMRect(0, at * 40, 600, 40);
  });
  return view;
}
const words = () =>
  page.session.read().blocks.map((block) => ("text" in block ? block.text : block.type));
const grip = () => screen.getByRole("button", { name: "Move or change this line" });
const over = (y: number) =>
  act(() => {
    const root = page.view?.dom.parentElement?.parentElement as HTMLElement;
    fireEvent.mouseMove(root, { clientX: 5, clientY: y });
  });
const pointer = (type: string, on: Element | Window, clientY = 0, button = 0) =>
  act(() => {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientY, button }));
  });
const choose = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));

Object.assign(Range.prototype, {
  getClientRects: () => [new DOMRect()],
  getBoundingClientRect: () => new DOMRect(),
});
beforeEach(() => {
  vi.clearAllMocks();
  h.records = [];
  localStorage.clear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  window.matchMedia = (() => ({ matches: true })) as never;
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 4));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const three = () => ["One", "Two", "Three"].map((text) => line(text, text));

it("drags a line by its grip, and Escape leaves it where it was", async () => {
  open(three());
  over(20);
  pointer("pointerdown", grip(), 20);
  pointer("pointermove", window, 21);
  pointer("pointermove", window, 110);
  await act(() => new Promise((done) => setTimeout(done, 20)));
  pointer("pointerup", window, 110);
  expect(words()).toEqual(["Two", "Three", "One"]);
  over(20);
  pointer("pointerdown", grip(), 20);
  pointer("pointermove", window, 700);
  await act(() => new Promise((done) => setTimeout(done, 20)));
  act(() => void fireEvent.keyDown(window, { key: "a" }));
  act(() => void fireEvent.keyDown(window, { key: "Escape" }));
  pointer("pointerup", window, 110);
  expect(words()).toEqual(["Two", "Three", "One"]);
  // The other button is the browser's.
  pointer("pointerdown", grip(), 20, 2);
  pointer("pointerup", window, 20);
  expect(screen.queryByRole("menu")).toBeNull();
});

it("opens what a line can do from its grip, for one line and for several", async () => {
  open(three());
  over(20);
  over(21);
  const press = () => {
    pointer("pointerdown", grip(), 20);
    pointer("pointerup", window, 20);
  };
  press();
  await choose("Turn into");
  await choose("Quote");
  expect(page.session.read().blocks[0]?.type).toBe("quote");
  press();
  await choose("Duplicate");
  expect(words()).toEqual(["One", "One", "Two", "Three"]);
  act(() => page.stop());
  act(() => page.pick("Two", "Three"));
  over(100);
  // A screen reader presses it without a pointer.
  act(() => void fireEvent.click(grip(), { detail: 0 }));
  expect(screen.queryByRole("button", { name: /task/i })).toBeNull();
  await choose("Copy");
  expect(h.copy).toHaveBeenLastCalledWith(expect.stringContaining("Three"));
  over(100);
  press();
  await choose("Move up");
  over(60);
  press();
  await choose("Move down");
  over(100);
  press();
  await choose("Delete");
  expect(words()).toEqual(["One", "One"]);
});

it("hides the grip while the person writes or leaves, and has none on a touch screen", () => {
  const view = open(three());
  const root = page.view?.dom.parentElement?.parentElement as HTMLElement;
  over(20);
  expect(grip()).toBeVisible();
  act(() => void fireEvent.keyDown(root, { key: "a" }));
  expect(screen.queryByRole("button", { name: "Move or change this line" })).toBeNull();
  over(20);
  act(() => void fireEvent.mouseLeave(root));
  over(900);
  expect(screen.queryByRole("button", { name: "Move or change this line" })).toBeNull();
  view.unmount();
  window.matchMedia = (() => ({ matches: false })) as never;
  open(three());
  over(20);
  expect(screen.queryByRole("button", { name: "Move or change this line" })).toBeNull();
});

const type = (text: string) =>
  act(() => {
    page.view?.focus();
    for (const letter of text) {
      const { from, to } = page.state.selection;
      page.view?.someProp("handleTextInput", (run) =>
        run(page.view as never, from, to, letter, () => page.state.tr),
      );
    }
  });

it("lists what / and [[ offer under the words, and does what is pressed", async () => {
  open([line("a", "")]);
  type("/quo");
  await choose("Quote");
  expect(page.session.read().blocks[0]?.type).toBe("quote");
  h.records = [
    { kind: "page", id: uuid(1), state: "ok", title: "This page" },
    { kind: "page", id: uuid(2), state: "ok", title: "Garden" },
    { kind: "page", id: uuid(3), state: "ok", title: " " },
    { kind: "page", id: uuid(4), state: "missing" },
  ];
  type("[[Gar");
  await waitFor(() => expect(screen.getByRole("button", { name: "Link Garden" })).toBeVisible());
  expect(screen.queryByRole("button", { name: "Link This page" })).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Link New page “Gar”" })).toBeVisible(),
  );
  await choose("Link Garden");
  expect(words()).toEqual([`[Garden](nohmi:page/${uuid(2)}) `]);
  h.records = [
    { kind: "page", id: uuid(2), state: "ok", title: "Garden" },
    { kind: "task", id: uuid(5), state: "ok", title: "Garden the beds" },
  ];
  type("@gar");
  await waitFor(() => expect(screen.getByRole("button", { name: "Garden, Page" })).toBeVisible());
  await choose("Garden the beds, Task");
  expect(words()[0]).toContain(`[Garden the beds](nohmi:task/${uuid(5)})`);
});

it("asks for an address, says when nohmi can't open it, and takes a link off", async () => {
  open([line("a", "plan")]);
  const ask = async () => {
    act(() => {
      page.view?.focus();
      page.pick("a");
      page.stop();
      page.view?.focus();
      page.view?.dom.dispatchEvent(
        new KeyboardEvent("keydown", { key: "a", ctrlKey: true, bubbles: true }),
      );
      page.address();
    });
    return screen.findByLabelText("Address");
  };
  let field = await ask();
  fireEvent.change(field, { target: { value: "javascript:x" } });
  await choose("Save link");
  expect(h.problem).toHaveBeenCalledWith("nohmi can’t open that address.");
  fireEvent.change(field, { target: { value: "a.example" } });
  act(() => void fireEvent.keyDown(field, { key: "x" }));
  act(() => void fireEvent.keyDown(field, { key: "Enter" }));
  expect(words()).toEqual(["[plan](https://a.example)"]);
  field = await ask();
  act(() => void fireEvent.keyDown(field, { key: "Escape" }));
  expect(screen.queryByLabelText("Address")).toBeNull();
  await ask();
  await choose("Remove link");
  expect(words()).toEqual(["plan"]);
});

it("draws objects and the foot of code in their places, and nothing to change when read only", async () => {
  const blocks = [
    line("c", "<p>Hi</p>", { type: "code", language: "html" }),
    { id: "d", indent: 0, type: "divider" } as NoteBlock,
  ];
  const view = open(blocks);
  expect(screen.getByText("Object divider")).toBeVisible();
  await choose("Code that runs");
  expect(page.session.read().blocks[0]).toMatchObject({ language: "css" });
  await choose("Write at the end of the page");
  expect(words()).toEqual(["<p>Hi</p>", "divider", ""]);
  view.unmount();
  open(blocks, true);
  expect(screen.queryByRole("button", { name: "Write at the end of the page" })).toBeNull();
  expect(screen.getByRole("document", { name: "Page" })).toBeVisible();
});

it("writes in a table with the keys of a spreadsheet, and adds and drops its edges", async () => {
  let rows = [
    ["Day", "Plan", "Cost", "Note"],
    ["Mon", "", "12", ""],
  ];
  const change = vi.fn((next: string[][]) => {
    rows = next;
    draw();
  });
  const table = (disabled = false) => (
    <TableBlockView
      block={{ id: "t", indent: 0, type: "table", rows }}
      disabled={disabled}
      actions={[]}
      onChange={change}
    />
  );
  const view = render(table());
  const draw = () => view.rerender(table());
  const cell = (row: number, column: number) =>
    screen.getByLabelText(new RegExp(`^Row ${row}, column ${column}(,|$)`));
  const input = () => screen.getByRole("textbox");
  const key = (name: string, more = {}) =>
    act(() => void fireEvent.keyDown(input(), { key: name, ...more }));
  act(() => void fireEvent.click(cell(1, 1)));
  key("Tab", { shiftKey: true });
  expect(input()).toHaveValue("Day");
  key("a");
  key("Tab");
  expect(input()).toHaveValue("Plan");
  fireEvent.change(input(), { target: { value: "Idea" } });
  expect(rows[0]).toEqual(["Day", "Idea", "Cost", "Note"]);
  key("Tab", { shiftKey: true });
  expect(input()).toHaveValue("Day");
  act(() => void fireEvent.blur(input()));
  expect(screen.queryByRole("textbox")).toBeNull();
  view.rerender(table(true));
  expect(screen.queryByRole("button", { name: "Table actions" })).toBeNull();
});

it("paints the words it finds, and goes around them both ways", () => {
  const painted = new Map<string, unknown>();
  vi.stubGlobal("CSS", { highlights: painted });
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
  const close = vi.fn();
  const view = render(
    <>
      <div id="note-page">Pack light, pack less</div>
      <FindBar onClose={close} />
    </>,
  );
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: "pack" } });
  expect(painted.size).toBe(2);
  for (const shiftKey of [false, true, true]) fireEvent.keyDown(field, { key: "Enter", shiftKey });
  fireEvent.change(field, { target: { value: "zebra" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(painted.size).toBe(1);
  fireEvent.keyDown(field, { key: "x" });
  fireEvent.keyDown(field, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(painted.size).toBe(0);
});
