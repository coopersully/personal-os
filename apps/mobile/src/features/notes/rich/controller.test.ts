// @vitest-environment jsdom
import type { NoteBlock } from "@personal-os/domain";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteSession } from "../session";
import type { EditorNeeds } from "../use-editor";
import { RichPage } from "./controller";
import { lineAt } from "./sync";

const copied = vi.hoisted(() => vi.fn());
vi.mock("../copy-text", () => ({ copyText: copied }));
const followed = vi.hoisted(() => vi.fn());
vi.mock("../inline-text", () => ({ openLink: followed }));

const line = (id: string, text: string, more: object = {}): NoteBlock =>
  ({ id, indent: 0, type: "text", text, ...more }) as NoteBlock;
const pageId = "11111111-1111-4111-8111-111111111111";
let leave = () => {};
let page: RichPage;
let needs: EditorNeeds;

function open(blocks: NoteBlock[]) {
  const session = new NoteSession({
    id: pageId,
    api: () => ({}) as never,
    drafts: { write: () => true, forget: () => {} },
    start: {},
    blocks,
  });
  needs = {
    records: undefined,
    onRecord: vi.fn(),
    onNewPage: vi.fn(),
    onLinkedPage: vi.fn(async () => ({ kind: "page" as const, id: pageId })),
    onTask: vi.fn(async () => pageId),
  };
  page = new RichPage(session, needs);
  const place = document.createElement("div");
  document.body.append(place);
  leave = page.mount(place);
  page.view?.focus();
}
const now = () =>
  page.session
    .read()
    .blocks.map((block) => ("text" in block ? `${block.type}:${block.text}` : block.type));
/** Puts the caret in a line, or selects from there to another place. */
function at(id: string, offset: number, to = id, end = offset) {
  const place = (one: string, by: number) => (lineAt(page.state.doc, one)?.pos ?? 0) + 1 + by;
  page.view?.dispatch(
    page.state.tr.setSelection(
      TextSelection.create(page.state.doc, place(id, offset), place(to, end)),
    ),
  );
}
function type(text: string) {
  for (const letter of text) {
    const { from, to } = page.state.selection;
    page.view?.someProp("handleTextInput", (run) =>
      run(page.view as never, from, to, letter, () => page.state.tr),
    );
  }
}
function press(key: string, held: KeyboardEventInit = {}) {
  // ProseMirror looks at the number of a key too, and has a say in what these do.
  const keyCode = { Backspace: 8, Enter: 13, Escape: 27, Delete: 46 }[key] ?? 0;
  const event = new KeyboardEvent("keydown", {
    key,
    keyCode,
    cancelable: true,
    bubbles: true,
    ...held,
  });
  page.view?.dom.dispatchEvent(event);
  return event.defaultPrevented;
}
const command = { ctrlKey: true };
/** The clipboard, which jsdom does not have. */
class Clip {
  kept = new Map<string, string>();
  getData = (kind: string) => this.kept.get(kind) ?? "";
  setData = (kind: string, text: string) => void this.kept.set(kind, text);
}
function clip(kind: "copy" | "cut" | "paste", clipboardData: Clip | string) {
  const data = typeof clipboardData === "string" ? new Clip() : clipboardData;
  if (typeof clipboardData === "string") data.setData("text/plain", clipboardData);
  const event = Object.assign(new Event(kind, { bubbles: true, cancelable: true }), {
    clipboardData: data,
  });
  page.view?.dom.dispatchEvent(event);
  return data;
}
const record = `nohmi:page/${pageId}`;
const js = { type: "code", language: "js" };

// jsdom lays nothing out, and the editor asks where the caret is to scroll to it.
Object.assign(Range.prototype, {
  getClientRects: () => [new DOMRect()],
  getBoundingClientRect: () => new DOMRect(),
});
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  leave();
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
});

describe("writing", () => {
  it("shows formatting as it is typed, and Undo brings back the marks", () => {
    open([line("a", "")]);
    at("a", 0);
    type("some **bold** and `code` and _so_ on ~~no~~");
    expect(now()).toEqual(["text:some **bold** and `code` and *so* on ~~no~~"]);
    expect(page.view?.dom.querySelector("strong")?.textContent).toBe("bold");
    expect(page.view?.dom.querySelector("code")?.textContent).toBe("code");
    page.undo("undo");
    expect(page.view?.dom.querySelector("s")).toBeNull();
    expect(page.state.doc.textContent).toContain("~~no~~");
    page.undo("redo");
    expect(page.view?.dom.querySelector("s")?.textContent).toBe("no");
  });
  it("turns a line into the kind its mark asks for, and goes on in the list", () => {
    open([line("a", "")]);
    at("a", 0);
    type("## Packing");
    press("Enter");
    type("[] Passport");
    press("Enter");
    type("Charger");
    press("Enter");
    press("Enter");
    type("```js");
    press("Enter");
    type("a*b*c");
    press("Enter");
    type("d");
    expect(now()).toEqual(["heading:Packing", "todo:Passport", "todo:Charger", "code:a*b*c\nd"]);
  });
  it("cuts a mark in two at Return, and joins the halves again", () => {
    open([line("a", "see **bold words** here"), line("b", "next")]);
    at("a", 8);
    press("Enter");
    expect(now()).toEqual(["text:see **bold**", "text: **words** here", "text:next"]);
    press("Backspace");
    expect(page.state.doc.child(0).textContent).toBe("see bold words here");
    expect(now()[0]).toBe("text:see **bold** **words** here");
  });
  it("types over a selection that crosses lines", () => {
    open([line("a", "First line"), line("b", "middle"), line("c", "last line")]);
    at("a", 6, "c", 5);
    expect(press("Backspace")).toBe(true);
    expect(now()).toEqual(["text:First line"]);
    page.undo("undo");
    expect(now()).toEqual(["text:First line", "text:middle", "text:last line"]);
  });
  it("marks selected words and takes the mark off", () => {
    open([line("a", "make this bold")]);
    at("a", 5, "a", 10);
    press("b", command);
    expect(now()).toEqual(["text:make **this** bold"]);
    press("b", command);
    expect(now()).toEqual(["text:make this bold"]);
  });
  it("links selected words, and takes a link off", () => {
    open([line("a", "our plan")]);
    at("a", 4, "a", 8);
    press("k", command);
    expect(page.read().address).toEqual({ from: 5, to: 9, href: "" });
    page.setAddress("example.com/a(b)");
    expect(now()).toEqual(["text:our [plan](https://example.com/a%28b%29)"]);
    at("a", 5, "a", 6);
    press("k", command);
    expect(page.read().address?.href).toBe("https://example.com/a%28b%29");
    page.setAddress("");
    expect(now()).toEqual(["text:our plan"]);
  });
  it("opens the lists for / and [[ only while they are typed", async () => {
    open([line("a", "")]);
    at("a", 0);
    type("/tab");
    expect(page.read().slash?.query).toBe("tab");
    press("Enter");
    expect(now()).toEqual(["table", "text:"]);
    type("go to [[Lis");
    expect(page.read().linking?.query).toBe("Lis");
    await page.linkTo({ id: "new", label: "New", icon: "add" });
    expect(needs.onLinkedPage).toHaveBeenCalledWith("Lis");
    expect(now()[1]).toBe(`text:go to [Lis](nohmi:page/${pageId}) `);
  });
});

describe("whole lines", () => {
  const list = [
    line("a", "one"),
    line("b", "two", { type: "bullet" }),
    line("c", "inside", { type: "bullet", indent: 1 }),
    line("d", "three"),
  ];
  it("selects lines with Escape and the arrows, then moves, copies and removes them", () => {
    open(list);
    at("d", 1);
    press("Escape");
    expect([...(page.read().picked ?? [])]).toEqual(["d"]);
    press("ArrowUp", { shiftKey: true });
    expect([...(page.read().picked ?? [])]).toEqual(["c", "d"]);
    press("ArrowUp");
    // A line comes with what it holds.
    expect([...(page.read().picked ?? [])]).toEqual(["b", "c"]);
    press("ArrowUp", { altKey: true });
    expect(now()).toEqual(["bullet:two", "bullet:inside", "text:one", "text:three"]);
    press("d", { ...command, shiftKey: true });
    expect(now().slice(0, 4)).toEqual([
      "bullet:two",
      "bullet:inside",
      "bullet:two",
      "bullet:inside",
    ]);
    press("Backspace");
    expect(now()).toEqual(["bullet:two", "bullet:inside", "text:one", "text:three"]);
    expect(page.read().picked).toBeNull();
  });
  it("turns lines into another kind with ⌘⌥ and a number, without changing a word", () => {
    open([line("a", "**Bold** 2\\*3"), line("b", "x*y*z", { type: "code", language: "" })]);
    at("a", 0, "b", 2);
    press("4", { ...command, altKey: true, code: "Digit4" });
    expect(now()).toEqual(["todo:**Bold** 2\\*3", "todo:x\\*y\\*z"]);
    press("8", { ...command, altKey: true, code: "Digit8" });
    expect(now()).toEqual(["code:Bold 2*3", "code:x*y*z"]);
  });
  it("drops lines in front of another, with what they hold", () => {
    open(list);
    page.place(new Set(["b"]), "a");
    expect(now()).toEqual(["bullet:two", "bullet:inside", "text:one", "text:three"]);
    page.place(new Set(["b"]), null);
    expect(now()).toEqual(["text:one", "text:three", "bullet:two", "bullet:inside"]);
  });
  it("checks, folds and keeps the caret out of what is folded", () => {
    open([
      line("t", "Part", { type: "toggle" }),
      line("u", "inside", { indent: 1 }),
      line("v", "box", { type: "todo", checked: false }),
    ]);
    at("u", 2);
    page.fold("t");
    expect(page.state.selection.$head.parent.attrs.id).toBe("t");
    expect(page.view?.dom.children[1]?.hasAttribute("data-hidden")).toBe(true);
    page.view?.dom.querySelector<HTMLElement>("[role=checkbox]")?.click();
    expect(page.view?.dom.querySelector("[role=checkbox]")?.getAttribute("aria-checked")).toBe(
      "true",
    );
  });
});

describe("an edit from another device", () => {
  it("is drawn without moving the caret", () => {
    open([line("a", "mine"), line("b", "theirs")]);
    at("a", 2);
    page.session.change({
      blocks: [line("new", "above"), line("a", "mine"), line("b", "theirs, longer")],
    });
    expect(page.state.doc.textContent).toBe("aboveminetheirs, longer");
    expect(page.state.selection.$head.parent.attrs.id).toBe("a");
    expect(page.state.selection.$head.parentOffset).toBe(2);
  });
  it("is kept when it comes while a word is being composed", () => {
    open([line("a", ""), line("b", "theirs")]);
    at("a", 0);
    const view = page.view as unknown as { input: { composing: boolean } };
    const compose = (text: string) => page.view?.dispatch(page.state.tr.insertText(text));
    view.input.composing = true;
    compose("か");
    page.session.change({
      blocks: [line("a", "か"), line("b", "theirs, edited"), line("c", "their new line")],
    });
    compose("な");
    expect(now()).toEqual(["text:かな", "text:theirs, edited", "text:their new line"]);
    view.input.composing = false;
    page.view?.dom.dispatchEvent(new Event("compositionend", { bubbles: true }));
    vi.runAllTimers();
    expect(page.state.doc.textContent).toBe("かなtheirs, editedtheir new line");
  });
  it("moves an open address with its words, and closes it when they are gone", () => {
    open([line("a", "our plan")]);
    at("a", 4, "a", 8);
    press("k", command);
    page.session.change({ blocks: [line("new", "a remote line"), line("a", "our plan")] });
    expect(page.setAddress("localhost:3000")).toBe(true);
    expect(now()).toEqual(["text:a remote line", "text:our [plan](https://localhost:3000)"]);
    at("a", 0, "a", 3);
    press("k", command);
    expect(page.setAddress("javascript:alert(1)")).toBe(false);
    expect(page.read().address).not.toBeNull();
    page.session.change({ blocks: [line("new", "a remote line")] });
    expect(page.read().address).toBeNull();
  });
});

describe("taking words out", () => {
  it("deletes what is selected with either key, held or not", () => {
    for (const [key, held] of [
      ["Backspace", {}],
      ["Delete", {}],
      ["Backspace", command],
    ] as const) {
      open([line("a", "keep this"), line("b", "const a", js), line("c", "and that")]);
      at("a", 4, "c", 3);
      expect(press(key, held)).toBe(true);
      expect(now()).toEqual(["text:keep that"]);
      leave();
    }
  });
  it("takes a divider out at once, and selects a table first and takes it out with the next press", () => {
    open([
      line("a", "one"),
      { id: "d", indent: 0, type: "divider" },
      { id: "t", indent: 0, type: "table", rows: [["x"]] },
      line("b", "two"),
    ]);
    at("b", 0);
    press("Backspace");
    expect(now()).toEqual(["text:one", "divider", "table", "text:two"]);
    press("Backspace");
    expect(now()).toEqual(["text:one", "divider", "text:two"]);
    at("b", 0);
    press("Backspace");
    expect(now()).toEqual(["text:one", "text:two"]);
  });
  it("removes picked lines with a command held, and nothing out of sight", () => {
    open([line("a", "one"), line("b", "two here")]);
    at("b", 8);
    press("Escape");
    press("Backspace", command);
    expect(now()).toEqual(["text:one"]);
  });
});

describe("copy and paste", () => {
  it("keeps whole lines as they are, and part of a line as words", () => {
    open([line("a", "**One** thing"), line("b", "done", { type: "todo", checked: true })]);
    at("a", 0, "b", 4);
    const lines = clip("cut", new Clip());
    expect(lines.getData("text/plain")).toBe("**One** thing\n\n- [x] done");
    expect(now()).toEqual(["text:"]);
    clip("paste", lines);
    expect(now()).toEqual(["text:**One** thing", "todo:done"]);
    at("a", 0, "a", 3);
    clip("paste", clip("copy", new Clip()));
    expect(now()[0]).toBe("text:**One** thing");
  });
  it("puts a word of code into a sentence, and lines of text into code", () => {
    open([line("a", "use  here"), line("b", "const foo = 1", js)]);
    at("b", 6, "b", 9);
    const word = clip("copy", new Clip());
    at("a", 4);
    clip("paste", word);
    expect(now()[0]).toBe("text:use foo here");
    at("b", 0);
    clip("paste", "// *a*\n");
    expect(now()[1]).toBe("code:// *a*\nconst foo = 1");
  });
  it("puts lines after picked ones, also when the line picked is code", () => {
    open([line("b", "const foo = 1", js)]);
    at("b", 3);
    press("Escape");
    clip("paste", "after");
    expect(now()).toEqual(["code:const foo = 1", "text:after"]);
  });
  it("links words with a pasted address, and writes it out where there are none", () => {
    open([line("a", "our plan"), { id: "d", indent: 0, type: "divider" }]);
    at("a", 4, "a", 8);
    clip("paste", "https://a.b/c");
    expect(now()[0]).toBe("text:our [plan](https://a.b/c)");
    page.view?.dispatch(
      page.state.tr.setSelection(
        NodeSelection.create(page.state.doc, lineAt(page.state.doc, "d")?.pos as number),
      ),
    );
    clip("paste", "https://a.b/d");
    expect(now()).toEqual(["text:our [plan](https://a.b/c)", "divider", "text:https://a.b/d"]);
  });
  it("reads the page of another app, without what could run", () => {
    open([line("a", "")]);
    at("a", 0);
    const html = new Clip();
    html.setData("text/plain", "x");
    html.setData(
      "text/html",
      '<h2>Plan</h2><ul><li><b>Pack</b> <a href="javascript:x()">now</a></li></ul>',
    );
    clip("paste", html);
    expect(now()).toEqual(["heading:Plan", "bullet:**Pack** now"]);
  });
});

describe("code, records and an empty page", () => {
  it("moves selected lines of code in and out", () => {
    open([line("a", "one\ntwo\nthree", js)]);
    at("a", 1, "a", 6);
    press("Tab");
    expect(now()).toEqual(["code:  one\n  two\nthree"]);
    press("Tab", { shiftKey: true });
    expect(now()).toEqual(["code:one\ntwo\nthree"]);
    at("a", 3);
    press("Tab");
    expect(now()).toEqual(["code:one  \ntwo\nthree"]);
  });
  it("writes a record's name when a line becomes code, and keeps it bold otherwise", () => {
    open([line("a", `see **[](${record}) due**`)]);
    page.setRecords(
      new Map([[record, { state: "ok", title: "Lisbon" }]]) as unknown as Parameters<
        typeof page.setRecords
      >[0],
    );
    at("a", 0);
    type("x");
    expect(now()).toEqual([`text:xsee **[](${record}) due**`]);
    page.turn(["a"], "code");
    expect(now()).toEqual(["code:xsee Lisbon due"]);
  });
  it("turns the line that was picked, not what it holds", () => {
    open([
      line("a", "Part", { type: "toggle" }),
      line("b", "box", { type: "todo", checked: true, indent: 1 }),
    ]);
    page.pick("a");
    expect(page.chosen()).toEqual(["a"]);
    press("2", { ...command, altKey: true, code: "Digit2" });
    expect(now()).toEqual(["heading:Part", "todo:box"]);
  });
  it("turns the first line of an empty page", () => {
    open([]);
    page.view?.focus();
    press("1", { ...command, altKey: true, code: "Digit1" });
    type("Hello");
    expect(now()).toEqual(["heading:Hello"]);
  });
  it("leaves Undo alone when nothing can change, and AltGr to the keyboard", () => {
    open([line("a", "one")]);
    at("a", 3);
    type("!");
    page.undo("undo");
    press("Tab");
    page.undo("redo");
    expect(now()).toEqual(["text:one!"]);
    press("8", { ...command, altKey: true, code: "Digit8", modifierAltGraph: true });
    expect(now()).toEqual(["text:one!"]);
  });
  it("opens the link the caret is in with ⌥↩", () => {
    open([line("a", "go [there](https://a.b/c) now")]);
    at("a", 5);
    press("Enter", { altKey: true });
    expect(followed).toHaveBeenCalledWith("https://a.b/c");
  });
  it("can be read without being changed", () => {
    open([line("a", "box", { type: "todo", checked: false })]);
    page.setReadOnly(true);
    const box = page.view?.dom.querySelector<HTMLElement>("[role=checkbox]");
    box?.click();
    expect(box?.getAttribute("aria-disabled")).toBe("true");
    clip("paste", "more");
    expect(now()).toEqual(["todo:box"]);
  });
});
