// @vitest-environment jsdom
import { NodeSelection, TextSelection } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  at,
  Clip,
  clip,
  command,
  js,
  leave,
  line,
  needs,
  now,
  open,
  page,
  pageId,
  press,
  record,
  type,
} from "./page.test-support";

const copied = vi.hoisted(() => vi.fn());
vi.mock("../copy-text", () => ({ copyText: copied }));
const followed = vi.hoisted(() => vi.fn());
vi.mock("../inline-text", () => ({ openLink: followed }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  leave();
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
});
const ids = () => page.session.read().blocks.map(({ id }) => id);
const block = (id: string) => page.session.read().blocks.find((one) => one.id === id);
const divider = { id: "d", indent: 0, type: "divider" } as never;
const table = { id: "t", indent: 0, type: "table", rows: [["a", "b"]] } as never;
const task = { id: "r", indent: 0, type: "record", record: { kind: "task", id: pageId } } as never;
const select = (id: string) => {
  let place = -1;
  page.state.doc.forEach((node, pos) => {
    if (node.attrs.id === id) place = pos;
  });
  page.dispatch(page.state.tr.setSelection(NodeSelection.create(page.state.doc, place)));
};

describe("keys", () => {
  it("answers the shortcuts for words, and leaves the ones that are not its own", () => {
    open([line("a", "plain words here"), line("b", "", { type: "todo", checked: false })]);
    const marked: [string, KeyboardEventInit, string][] = [
      ["i", {}, "*plain* words here"],
      ["e", {}, "`plain` words here"],
      ["u", {}, "<u>plain</u> words here"],
      ["s", { shiftKey: true }, "~~plain~~ words here"],
      ["h", { shiftKey: true }, "<mark>plain</mark> words here"],
    ];
    for (const [key, held, text] of marked) {
      at("a", 0, "a", 6);
      expect(press(key, { ...command, ...held })).toBe(true);
      expect(block("a")).toMatchObject({ text });
      press(key, { ...command, ...held });
      expect(block("a")).toMatchObject({ text: "plain words here" });
    }
    for (const held of [{ altKey: true }, { shiftKey: true }, {}])
      expect(press("j", { ...command, ...held })).toBe(false);
    // ⌘K without a selection goes to a page instead.
    at("a", 2);
    expect(press("k", command)).toBe(false);
    at("b", 0);
    press("Enter", command);
    expect(block("b")).toMatchObject({ checked: true });
    at("a", 2);
    press("Enter", command);
    expect(now()).toEqual(["text:plain words here", "text:", "todo:"]);
  });

  it("selects the line with ⌘A, then every line, and extends from there", () => {
    open([line("a", "One"), line("b", "Two"), line("c", "Three")]);
    at("b", 1);
    press("a", command);
    expect(page.state.selection).toMatchObject({ empty: false });
    expect(page.read().picked).toBeNull();
    press("a", command);
    expect(page.read().picked?.size).toBe(3);
    press("a", command);
    expect(page.read().picked?.size).toBe(3);
    press("Escape");
    expect(page.read().picked).toBeNull();
    page.pick("b");
    press("ArrowDown");
    expect([...(page.read().picked ?? [])]).toEqual(["c"]);
    press("ArrowDown");
    press("ArrowUp", { shiftKey: true });
    expect([...(page.read().picked ?? [])]).toEqual(["b", "c"]);
    press("ArrowUp");
    press("ArrowUp");
    expect([...(page.read().picked ?? [])]).toEqual(["a"]);
    // Letters do not write over whole lines, and other keys stay the browser's.
    expect(press("x")).toBe(true);
    type("x");
    expect(press("F5")).toBe(false);
    expect(press("Enter", command)).toBe(true);
    expect(now()).toEqual(["text:One", "text:Two", "text:Three"]);
    press("Enter");
    expect(page.read().picked).toBeNull();
    expect(page.state.selection.$head.parentOffset).toBe(3);
  });

  it("indents, moves and turns lines from the keyboard and from the bar", () => {
    open(["a", "b", "c"].map((id) => line(id, id, { type: "bullet" })));
    at("b", 0);
    press("Tab");
    expect(block("b")).toMatchObject({ indent: 1 });
    press("Tab", { shiftKey: true });
    page.shift(1);
    expect(block("b")).toMatchObject({ indent: 1 });
    page.shift(-1);
    press("ArrowDown", { altKey: true });
    expect(ids()).toEqual(["a", "c", "b"]);
    press("ArrowUp", { altKey: true });
    page.todo();
    expect(now()[1]).toBe("todo:b");
    page.todo();
    page.mark("**");
    page.mark("*");
    expect(now()[1]).toBe("text:b");
    page.pick("a", "b");
    press("Tab");
    press("Tab", { shiftKey: true });
    press("ArrowDown", { altKey: true });
    expect(ids()).toEqual(["c", "a", "b"]);
    page.picking.move(new Set(["a", "b"]), -1);
    page.picking.copy(new Set(["a"]));
    expect(copied).toHaveBeenLastCalledWith("- a");
    page.picking.remove(new Set(["a"]));
    page.picking.done();
    // What a line holds goes with it.
    expect(ids()).toEqual(["c"]);
    page.mark("**");
    expect(page.wholeMarkdown()).toContain("- c");
  });

  it("writes and moves inside code", () => {
    open([line("a", "if (x) {\ny\n}", js)]);
    at("a", 9);
    press("Tab");
    expect(block("a")).toMatchObject({ text: "if (x) {\n  y\n}" });
    press("Tab", { shiftKey: true });
    expect(block("a")).toMatchObject({ text: "if (x) {\ny\n}" });
    press("Tab", { shiftKey: true });
    expect(press("ArrowDown")).toBe(false);
    // Deleting at either end keeps code and words apart.
    at("a", 0);
    expect(press("Backspace")).toBe(true);
    at("a", 12);
    press("Delete");
    press("ArrowDown");
    expect(now()).toEqual(["code:if (x) {\ny\n}", "text:"]);
    page.setLanguage("a", "ts");
    expect(block("a")).toMatchObject({ language: "ts" });
    page.session.change({ blocks: [line("a", "", js)] });
    at("a", 0);
    press("Backspace");
    expect(now()).toEqual(["text:"]);
  });

  it("goes on in plain words after code at the end of a line", () => {
    open([line("a", "run `pnpm`")]);
    at("a", 8);
    expect(press("ArrowRight")).toBe(true);
    type(" now");
    expect(block("a")).toMatchObject({ text: "run `pnpm` now" });
    expect(press("ArrowRight")).toBe(false);
    at("a", 1);
    expect(press("ArrowRight")).toBe(false);
  });

  it("breaks a line inside itself with ⇧↩, and starts one after a record", () => {
    open([line("a", "One"), task]);
    at("a", 3);
    press("Enter", { shiftKey: true });
    type("more");
    expect(block("a")).toMatchObject({ text: "One\nmore" });
    select("r");
    type("no");
    press("Enter");
    type("After");
    expect(now()).toEqual(["text:One\nmore", "record", "text:After"]);
  });

  it("joins with Delete, takes a divider and selects a table", () => {
    open([line("a", "One"), line("b", "Two"), divider, line("c", ""), table]);
    at("a", 1);
    expect(press("Delete")).toBe(false);
    at("a", 3);
    press("Delete");
    expect(now()).toEqual(["text:OneTwo", "divider", "text:", "table"]);
    at("a", 6);
    press("Delete");
    expect(now()).toEqual(["text:OneTwo", "text:", "table"]);
    at("c", 0);
    press("Delete");
    expect(page.state.selection).toBeInstanceOf(NodeSelection);
    press("Backspace");
    expect(now()).toEqual(["text:OneTwo", "text:"]);
    at("c", 0);
    press("Delete");
    expect(now()).toHaveLength(2);
  });

  it("answers the Edit menu", () => {
    open([line("a", "Words")]);
    const menu = (inputType: string) => {
      const event = Object.assign(new Event("beforeinput", { bubbles: true, cancelable: true }), {
        inputType,
      });
      page.view?.dom.dispatchEvent(event);
      return event.defaultPrevented;
    };
    at("a", 0, "a", 5);
    for (const [by, text] of [
      ["formatBold", "**Words**"],
      ["historyUndo", "Words"],
      ["historyRedo", "**Words**"],
      ["formatBold", "Words"],
      ["formatItalic", "*Words*"],
      ["formatItalic", "Words"],
      ["formatUnderline", "<u>Words</u>"],
    ] as const) {
      expect(menu(by)).toBe(true);
      expect(block("a")).toMatchObject({ text });
    }
    press("z", command);
    press("y", command);
    press("z", command);
    press("z", { ...command, shiftKey: true });
    expect(block("a")).toMatchObject({ text: "<u>Words</u>" });
    expect(menu("insertText")).toBe(false);
  });
});

describe("the lists that open while typing", () => {
  it("chooses in the / list with the arrows, and closes it with Escape", () => {
    open([line("a", "")]);
    at("a", 0);
    type("/");
    press("ArrowDown");
    press("ArrowUp");
    press("ArrowUp");
    expect(page.read().slash?.at).toBeGreaterThan(0);
    press("Escape");
    expect(page.read().slash).toBeNull();
    press("Backspace");
    open([line("a", "")]);
    at("a", 0);
    type("/divider");
    press("Tab");
    expect(now()).toContain("divider");
    type("/table");
    press("Enter");
    expect(now()).toContain("table");
  });

  it("adds a line, a record or a page where there are no words", () => {
    open([line("a", "One"), divider]);
    select("d");
    page.add({ id: "quote", label: "Quote", icon: "note", shape: "quote" } as never);
    expect(now()).toEqual(["text:One", "divider", "quote:"]);
    page.add({ id: "task", label: "Task", icon: "note", record: "task" } as never);
    expect(needs.onRecord).toHaveBeenCalledWith("task");
    page.add({ id: "page", label: "Page", icon: "note", object: "newPage" } as never);
    expect(needs.onNewPage).toHaveBeenCalledOnce();
    page.record({ kind: "task", id: pageId });
    expect(now()).toContain("record");
  });

  it("links from the [[ list with the keyboard, and keeps what was closed closed", async () => {
    open([line("a", "")]);
    at("a", 0);
    const found = { kind: "page" as const, id: pageId };
    const choices = [
      { id: "1", label: "Garden", record: found },
      { id: "2", label: "Garage", record: found },
    ] as never;
    page.offer({ choices, ready: true });
    type("[[Gar");
    expect(page.read().linking?.query).toBe("Gar");
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowUp");
    expect(page.read().linking?.at).toBe(1);
    expect(press("x")).toBe(false);
    press("Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(block("a")).toMatchObject({ text: `[Garage](${record}) ` });
    type("[[Gar");
    press("Escape");
    expect(page.read().linking).toBeNull();
    type("d");
    expect(page.read().linking).toBeNull();
    // Return waits while the pages are on their way, instead of breaking the line.
    open([line("a", "")]);
    at("a", 0);
    page.offer({ choices: [], ready: false });
    type("[[New");
    expect(press("Enter")).toBe(true);
    expect(now()).toHaveLength(1);
    page.offer({ choices: [], ready: true });
    press("Enter");
    expect(now()).toHaveLength(2);
  });
});

describe("addresses", () => {
  it("opens the whole link the caret is in, changes it, and refuses what nohmi won't open", () => {
    open([line("a", "see [the plan](https://a.example/) first")]);
    at("a", 6, "a", 8);
    press("k", command);
    expect(page.read().address).toMatchObject({ href: "https://a.example/" });
    expect(page.setAddress("javascript:alert(1)")).toBe(false);
    expect(page.setAddress("b.example/x(1)")).toBe(true);
    expect(block("a")).toMatchObject({ text: "see [the plan](https://b.example/x%281%29) first" });
    expect(page.setAddress("late.example")).toBe(true);
    at("a", 6);
    page.address();
    page.setAddress(null);
    expect(block("a")).toMatchObject({ text: "see [the plan](https://b.example/x%281%29) first" });
    page.address();
    page.setAddress("");
    expect(block("a")).toMatchObject({ text: "see the plan first" });
    at("a", 0);
    page.address();
    page.setAddress("localhost:3000");
    expect(block("a")).toMatchObject({ text: expect.stringContaining("https://localhost:3000") });
  });

  it("asks nothing across lines or in code", () => {
    open([line("a", "One"), line("b", "Two"), line("c", "x", js)]);
    at("a", 1, "b", 1);
    page.address();
    at("c", 0, "c", 1);
    page.address();
    expect(page.read().address).toBeNull();
  });
});

describe("the mouse", () => {
  const click = (on: Element | null | undefined, held: MouseEventInit = {}, kind = "click") => {
    const event = new MouseEvent(kind, { bubbles: true, cancelable: true, ...held });
    on?.dispatchEvent(event);
    return event.defaultPrevented;
  };
  it("follows a link with a click, beside with ⌘, and not while words are selected", () => {
    open([line("a", `see [the plan](${record})`)]);
    at("a", 0);
    const link = () => page.view?.dom.querySelector("a");
    click(link());
    expect(followed).toHaveBeenLastCalledWith(record, false);
    expect(click(link(), { ctrlKey: true }, "mousedown")).toBe(true);
    click(link(), { ctrlKey: true });
    expect(followed).toHaveBeenLastCalledWith(record, true);
    at("a", 0, "a", 6);
    click(link());
    expect(followed).toHaveBeenCalledTimes(2);
    expect(click(page.view?.dom)).toBe(false);
  });

  it("stretches picked lines with Shift, and lets them go with a press", () => {
    open([line("a", "One"), line("b", "Two"), line("c", "Three")]);
    page.pick("a");
    const row = page.view?.dom.querySelector('[data-block="c"]');
    expect(click(row, { shiftKey: true }, "mousedown")).toBe(true);
    expect(page.read().picked?.size).toBe(3);
    click(row, {}, "mousedown");
    expect(page.read().picked).toBeNull();
  });

  it("finds the line, the gap and the place under a height", () => {
    open([line("a", "One"), line("b", "Two", { indent: 1 }), divider]);
    const root = page.view?.dom.parentElement as HTMLElement;
    const rows = [...(page.view?.dom.children ?? [])] as HTMLElement[];
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => new DOMRect(10, index * 40, 300, 40);
    });
    expect(page.lineUnder(50, root)).toMatchObject({ id: "b", top: 40, height: 27 });
    expect(page.lineUnder(90, root)).toMatchObject({ id: "d", height: 40 });
    expect(page.lineUnder(500, root)).toBeNull();
    expect(page.gapAt(45, root, new Set(["a"]))).toMatchObject({ before: "b", top: 40 });
    expect(page.gapAt(300, root, new Set(["a"]))).toMatchObject({ before: null, top: 120 });
    expect(page.placeAt(1, root)).toEqual({ left: 0, top: 6 });
    expect(page.placeUnder(0, root)).toEqual({ left: 0, top: 6 });
    page.scrollBy(10);
    Object.defineProperty(root, "scrollHeight", { value: 900 });
    root.scrollBy = vi.fn();
    page.scrollBy(10);
    expect(root.scrollBy).toHaveBeenCalledWith(0, 10);
    leave();
    expect(page.placeAt(1, root)).toBeNull();
    expect(page.lineUnder(50, root)).toBeNull();
    expect(page.gapAt(50, root, new Set())).toBeNull();
  });
});

describe("the page around the words", () => {
  it("goes on at the end and at the start, before it is drawn as well", () => {
    open([line("a", "One"), task]);
    page.append();
    type("last");
    page.append();
    type("next");
    page.start();
    type("first");
    page.start();
    expect(now()).toEqual(["text:", "text:first", "text:One", "record", "text:last", "text:next"]);
    page.start();
    expect(now()).toHaveLength(6);
    leave();
    page.append();
    const place = document.body.appendChild(document.createElement("div"));
    const gone = page.mount(place);
    type("kept");
    expect(now().at(-1)).toBe("text:kept");
    gone();
  });

  it("keeps its open line while a menu has the keyboard, and closes it when it is left", () => {
    open([line("a", "One"), line("b", "Two")]);
    at("a", 1);
    vi.runOnlyPendingTimers();
    expect(page.read().active).toBe("a");
    page.hold();
    page.view?.dom.blur();
    vi.runOnlyPendingTimers();
    expect(page.read().active).toBe("a");
    page.release();
    expect(page.view?.hasFocus()).toBe(true);
    page.view?.dom.blur();
    vi.runOnlyPendingTimers();
    expect(page.read().active).toBeNull();
    page.release();
    expect(page.view?.hasFocus()).toBe(false);
    page.stop();
  });

  it("does what a line's menu asks", async () => {
    open([
      line("a", "Call Ana", { type: "bullet" }),
      line("b", "Held", { type: "bullet", indent: 1 }),
      line("c", "Else"),
    ]);
    const run = async (id: string, what: string) => {
      await page
        .menu(block(id) as never)
        .find((one) => one.id === what)
        ?.onPress();
      await vi.advanceTimersByTimeAsync(0);
    };
    await run("a", "copy");
    expect(copied).toHaveBeenLastCalledWith(expect.stringContaining("Held"));
    await run("a", "down");
    expect(ids()).toEqual(["c", "a", "b"]);
    await run("a", "select");
    expect([...(page.read().picked ?? [])]).toEqual(["a", "b"]);
    page.duplicate(new Set(["a"]));
    expect(now()).toHaveLength(5);
    expect(page.read().picked?.size).toBe(2);
    page.stop();
    await run("c", "delete");
    expect(ids()).not.toContain("c");
    await page.task("a");
    expect(needs.onTask).toHaveBeenCalled();
    expect(block("a")?.type).toBe("record");
  });

  it("changes a table's cells as one step, and leaves everything alone when it is read only", () => {
    open([table, line("a", "x", { type: "todo", checked: false }), line("b", "Two")]);
    page.setRows("t", [["a", "c"]]);
    page.setRows("t", [["a", "cd"]]);
    expect(block("t")).toMatchObject({ rows: [["a", "cd"]] });
    page.undo("undo");
    expect(block("t")).toMatchObject({ rows: [["a", "b"]] });
    page.setReadOnly(true);
    page.setReadOnly(true);
    page.check("a");
    at("b", 1);
    expect(press("Backspace")).toBe(false);
    clip("paste", "more");
    expect(now()).toEqual(["table", "todo:x", "text:Two"]);
    expect(page.view?.dom.querySelector("[role=checkbox]")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    // It can still be copied.
    at("b", 0, "b", 3);
    expect(clip("cut", new Clip()).getData("text/plain")).toBe("Two");
    expect(now()).toContain("text:Two");
  });

  it("names records as they are called now", () => {
    open([line("a", `Ask [](${record}) first`), line("b", `[](${record})`)]);
    const called = (title: string) =>
      page.setRecords(new Map([[record, { state: "ok", title }]]) as never);
    called("The plan");
    expect(page.view?.dom.textContent).toContain("Ask The plan first");
    called(" ");
    expect(page.view?.dom.textContent).toContain("Untitled");
    called("The plan");
    at("a", 0, "a", 5);
    expect(clip("copy", new Clip()).getData("text/plain")).toBe("Ask The plan");
    page.turn(["b"], "code");
    expect(now()[1]).toBe("code:The plan");
    at("a", 4);
    press("Enter", { altKey: true });
    expect(followed).toHaveBeenLastCalledWith(record);
  });
});

describe("pasting several lines", () => {
  const lines = "First\n\n- one\n- two";
  it("continues the words before the caret, and carries on the ones after it", () => {
    open([line("a", "Before after")]);
    at("a", 7);
    clip("paste", lines);
    expect(now()).toEqual(["text:Before First", "bullet:one", "bullet:twoafter"]);
  });
  it("replaces what is selected, and keeps an object apart from the words after it", () => {
    open([line("a", "Before after")]);
    at("a", 0, "a", 7);
    clip("paste", "- one\n\n---");
    expect(now()).toEqual(["bullet:one", "divider", "text:after"]);
    open([line("a", "")]);
    at("a", 0);
    clip("paste", "one\n\n---");
    expect(page.state.selection).toBeInstanceOf(NodeSelection);
    clip("paste", "two");
    expect(now()).toEqual(["text:one", "divider", "text:two"]);
    clip("paste", "");
    clip("paste", "  ");
    expect(now()).toHaveLength(3);
  });
  it("puts what is dropped where it is dropped", () => {
    open([line("a", "One"), line("b", "Two")]);
    const data = new Clip();
    data.setData("text/plain", "!");
    const drop = () => {
      const event = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), {
        dataTransfer: data,
        clientX: 0,
        clientY: 0,
      });
      page.view?.dom.dispatchEvent(event);
    };
    const view = page.view as NonNullable<typeof page.view>;
    view.posAtCoords = () => ({ pos: page.state.doc.content.size - 1, inside: 0, affinity: 1 });
    drop();
    expect(now()).toEqual(["text:One", "text:Two!"]);
    expect(page.state.selection).toBeInstanceOf(TextSelection);
  });
});
