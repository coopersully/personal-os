// @vitest-environment jsdom
import type { NoteBlock } from "@personal-os/domain";
import { TextSelection } from "prosemirror-state";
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
  const event = new KeyboardEvent("keydown", { key, cancelable: true, bubbles: true, ...held });
  page.view?.dom.dispatchEvent(event);
  return event.defaultPrevented;
}
const command = { ctrlKey: true };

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
    press("Backspace") || page.view?.dispatch(page.state.tr.deleteSelection());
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
});
