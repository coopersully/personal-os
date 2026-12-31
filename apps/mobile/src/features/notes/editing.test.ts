import type { NoteBlock } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { findChoices } from "./add-menu";
import {
  addLink,
  foldedBlocks,
  indentBlock,
  insertAfter,
  insertObject,
  joinBack,
  linkQuery,
  listNumbers,
  moveBlocks,
  paste,
  pastedLines,
  pasteMarkdown,
  removeBlocks,
  reshape,
  shapeOf,
  slashQuery,
  sourceOffset,
  split,
  toggleMark,
  typeText,
} from "./editing";

const block = (id: string, type: string, text = "", indent = 0, more = {}) =>
  ({ id, type, text, indent, ...more }) as NoteBlock;
const text = (id: string, words = "", indent = 0) => block(id, "text", words, indent);
const bullet = (id: string, words = "", indent = 0) => block(id, "bullet", words, indent);
const divider = (id: string) => ({ id, type: "divider", indent: 0 }) as NoteBlock;
const at = (start: number, end = start) => ({ start, end });
/** A page as short lines: its indent, its kind and its words. */
const lines = (blocks: readonly NoteBlock[]) =>
  blocks.map((one) => `${" ".repeat(one.indent)}${one.type}:${"text" in one ? one.text : ""}`);

describe("typing", () => {
  it.each([
    ["#", "# ", "heading"],
    ["###", "### ", "heading"],
    ["-", "- ", "bullet"],
    ["[]", "[] ", "todo"],
    ["12.", "12. ", "number"],
    [">", "> ", "quote"],
  ])("turns %s and a space into a block", (before, after, type) => {
    const { blocks, caret } = typeText([text("a", before)], "a", after);
    expect(blocks[0]).toMatchObject({ id: "a", type, text: "" });
    expect(caret).toEqual({ id: "a", at: 0 });
  });
  it("turns a bullet into a to-do, and leaves code and older words alone", () => {
    expect(typeText([bullet("a", "[]")], "a", "[] ").blocks[0]).toMatchObject({ type: "todo" });
    expect(typeText([block("a", "code", "#")], "a", "# ").blocks[0]).toMatchObject({
      type: "code",
      text: "# ",
    });
    // Two characters at once were pasted, not typed as a mark.
    expect(typeText([text("a", "")], "a", "- ").blocks[0]).toMatchObject({ type: "text" });
    expect(typeText([divider("a")], "a", "x").blocks).toEqual([divider("a")]);
  });
});

describe("Return", () => {
  it("splits words in two and goes on with the same kind of line", () => {
    const { blocks, caret } = split([bullet("a", "one two")], "a", at(3));
    expect(lines(blocks)).toEqual(["bullet:one", "bullet: two"]);
    expect(caret).toEqual({ id: blocks[1]?.id, at: 0 });
    const heading = split([block("a", "heading", "Trip", 0, { level: 1 })], "a", at(4));
    expect(lines(heading.blocks)).toEqual(["heading:Trip", "text:"]);
  });
  it("leaves a list from an empty item, one level at a time", () => {
    const page = [bullet("a", "one"), bullet("b", "", 1)];
    const once = split(page, "b", at(0));
    expect(lines(once.blocks)).toEqual(["bullet:one", "bullet:"]);
    expect(lines(split(once.blocks, "b", at(0)).blocks)).toEqual(["bullet:one", "text:"]);
  });
  it("makes room above when the caret is at the start", () => {
    const { blocks, caret } = split([text("a", "one")], "a", at(0));
    expect(lines(blocks)).toEqual(["text:", "text:one"]);
    expect(caret).toEqual({ id: "a", at: 0 });
  });
  it("writes inside an open section and after a folded one", () => {
    const page = [block("a", "toggle", "More"), text("b", "in", 1)];
    expect(lines(split(page, "a", at(4)).blocks)).toEqual(["toggle:More", " text:", " text:in"]);
    expect(lines(split(page, "a", at(4), true).blocks)).toEqual([
      "toggle:More",
      " text:in",
      "toggle:",
    ]);
  });
  it("adds the first thing inside an item that already holds some", () => {
    const page = [bullet("a", "one"), bullet("b", "in", 1)];
    expect(lines(split(page, "a", at(3)).blocks)).toEqual(["bullet:one", " bullet:", " bullet:in"]);
  });
  it("turns a fence into code and three dashes into a rule", () => {
    expect(split([text("a", "```ts")], "a", at(5)).blocks[0]).toMatchObject({
      type: "code",
      language: "ts",
      text: "",
    });
    expect(lines(split([text("a", "---")], "a", at(3)).blocks)).toEqual(["divider:", "text:"]);
  });
  it("adds a line under something without words", () => {
    expect(lines(split([divider("a")], "a", at(0)).blocks)).toEqual(["divider:", "text:"]);
  });
});

describe("Backspace and Delete", () => {
  it("goes back to plain words before it joins the line above", () => {
    const page = [text("a", "one "), bullet("b", "two", 0)];
    const plain = joinBack(page, "b");
    expect(lines(plain?.blocks ?? [])).toEqual(["text:one ", "text:two"]);
    const joined = joinBack(plain?.blocks ?? [], "b");
    expect(lines(joined?.blocks ?? [])).toEqual(["text:one two"]);
    expect(joined?.caret).toEqual({ id: "a", at: 4 });
  });
  it("takes away an empty line or a rule, and never a table", () => {
    const table = { id: "t", type: "table", indent: 0, rows: [["a"]] } as NoteBlock;
    expect(lines(joinBack([table, text("b")], "b")?.blocks ?? [])).toEqual(["table:"]);
    expect(joinBack([table, text("b", "x")], "b")).toBeNull();
    expect(lines(joinBack([divider("d"), text("b", "x")], "b")?.blocks ?? [])).toEqual(["text:x"]);
    expect(joinBack([text("a", "x")], "a")).toBeNull();
    expect(joinBack([divider("a")], "a")).toBeNull();
  });
});

describe("moving things", () => {
  const page = [bullet("a", "a"), bullet("b", "b", 1), bullet("c", "c"), text("d", "d")];
  it("indents under a list item and back, with what it holds", () => {
    expect(lines(indentBlock(page, "c", 1))[2]).toBe(" bullet:c");
    expect(lines(indentBlock(page, "a", 1))).toEqual(lines(page));
    const deep = [bullet("a", "a"), bullet("b", "b", 1), bullet("c", "c", 2)];
    expect(lines(indentBlock(deep, "b", -1))).toEqual(["bullet:a", "bullet:b", " bullet:c"]);
    // Nothing can sit inside plain words.
    expect(lines(indentBlock([text("x"), text("y")], "y", 1))).toEqual(["text:", "text:"]);
  });
  it("moves past whole neighbors", () => {
    expect(lines(moveBlocks(page, new Set(["c"]), -1))).toEqual([
      "bullet:c",
      "bullet:a",
      " bullet:b",
      "text:d",
    ]);
    expect(lines(moveBlocks(page, new Set(["a"]), 1))).toEqual([
      "bullet:c",
      "bullet:a",
      " bullet:b",
      "text:d",
    ]);
    expect(moveBlocks(page, new Set(["a"]), -1)).toEqual(page);
    expect(moveBlocks(page, new Set(["d"]), 1)).toEqual(page);
    expect(moveBlocks(page, new Set(), 1)).toEqual(page);
  });
  it("removes a block with what it holds, and says where to go on", () => {
    const { blocks, caret } = removeBlocks([text("t", "top"), ...page], new Set(["a"]));
    expect(lines(blocks)).toEqual(["text:top", "bullet:c", "text:d"]);
    expect(caret).toEqual({ id: "t", at: 3 });
  });
  it("puts an object in place of an empty line, with a line under it", () => {
    const made = insertObject([text("a")], "a", { type: "divider" });
    expect(lines(made.blocks)).toEqual(["divider:", "text:"]);
    expect(made.caret?.id).toBe(made.blocks[1]?.id);
    const under = insertObject([text("a", "x"), text("b")], "a", {
      type: "table",
      rows: [["", ""]],
    });
    expect(lines(under.blocks)).toEqual(["text:x", "table:", "text:"]);
    expect(under.caret).toEqual({ id: "b", at: 0 });
    expect(insertObject([], null, { type: "divider" }).blocks).toHaveLength(2);
  });
  it("adds blocks at the end or after one", () => {
    expect(insertAfter([text("a", "x")], null, []).caret).toBeNull();
    expect(lines(insertAfter([text("a", "x")], null, [text("b", "y")]).blocks)).toEqual([
      "text:x",
      "text:y",
    ]);
    expect(insertAfter([text("a")], "a", [text("b", "y")]).blocks[0]).toMatchObject({ id: "a" });
  });
});

describe("pasting", () => {
  it("joins one line into the words around it", () => {
    const { blocks, caret } = pasteMarkdown([text("a", "one  two")], "a", at(4), "and");
    expect(lines(blocks)).toEqual(["text:one and two"]);
    expect(caret).toEqual({ id: "a", at: 7 });
  });
  it("makes blocks of several and keeps the words on both sides", () => {
    const { blocks } = pasteMarkdown([text("a", "beforeafter")], "a", at(6), " x\n\n- y");
    expect(lines(blocks)).toEqual(["text:beforex", "bullet:yafter"]);
    const list = pasteMarkdown([text("a", "")], "a", at(0), "- x\n- y");
    expect(lines(list.blocks)).toEqual(["bullet:x", "bullet:y"]);
    expect(list.blocks[0]?.id).toBe("a");
    const code = pasteMarkdown([text("a", "ab")], "a", at(1), "```\nx\n```");
    expect(lines(code.blocks)).toEqual(["text:a", "code:x", "text:b"]);
    expect(paste([divider("a")], "a", at(0), [text("b")]).blocks).toHaveLength(1);
  });
  it("finds what was pasted into a field", () => {
    expect(pastedLines("ab", "aX\nYb")).toEqual({ selection: at(1), text: "X\nY" });
    expect(pastedLines("a", "ab")).toBeNull();
    expect(pastedLines("a\nb", "a\nbc")).toBeNull();
  });
});

describe("marks and places", () => {
  it("puts marks on and takes them off", () => {
    const bold = toggleMark("a word", at(2, 6), "**");
    expect(bold).toEqual({ text: "a **word**", selection: at(4, 8) });
    expect(toggleMark(bold.text, bold.selection, "**")).toEqual({
      text: "a word",
      selection: at(2, 6),
    });
    expect(toggleMark(bold.text, bold.selection, "*").text).toBe("a ***word***");
    expect(toggleMark("a word ", at(1, 7), "*").text).toBe("a *word* ");
    expect(toggleMark("", at(0), "`")).toEqual({ text: "``", selection: at(1) });
  });
  it("makes links from words or from an address", () => {
    expect(addLink("see it", at(4, 6))).toEqual({ text: "see [it]()", selection: at(9) });
    expect(addLink("https://a.co", at(0, 12)).text).toBe("[](https://a.co)");
    expect(addLink("it", at(0, 2), "https://a.co").text).toBe("[it](https://a.co)");
  });
  it("finds the Markdown under a tapped letter", () => {
    expect(sourceOffset("a **bold** b", 3)).toBe(5);
    expect(sourceOffset("[link](https://a.co) end", 5)).toBe(21);
    expect(sourceOffset("abc", 9)).toBe(3);
  });
  it("numbers each list on its own", () => {
    const number = (id: string, indent = 0) => block(id, "number", id, indent);
    const numbers = listNumbers([number("a"), number("b", 1), number("c"), text("t"), number("d")]);
    expect([...numbers.values()]).toEqual([1, 1, 2, 1]);
  });
  it("hides what a folded section holds and steps over it", () => {
    const page = [block("a", "toggle", "More"), text("b", "in", 1), divider("x"), text("c", "out")];
    const hidden = foldedBlocks(page, new Set(["a"]));
    expect([...hidden]).toEqual(["b"]);
  });
  it("opens the menu after a slash that starts a word", () => {
    expect(slashQuery(text("a", "/ta"), at(3))).toEqual({ query: "ta", from: 0, to: 3 });
    expect(slashQuery(text("a", "/to-do"), at(6))).toEqual({ query: "to-do", from: 0, to: 6 });
    expect(findChoices("to-do")[0]?.label).toBe("To-do");
    expect(slashQuery(text("a", "and/or"), at(6))).toBeNull();
    expect(slashQuery(text("a", "this and / or"), at(13))).toBeNull();
    expect(slashQuery(text("a", "x /"), at(3))).toMatchObject({ query: "" });
    expect(slashQuery(block("a", "code", "/x"), at(2))).toBeNull();
  });
  it("changes what a block is and keeps its words", () => {
    expect(reshape([bullet("a", "x")], "a", "heading2")[0]).toMatchObject({ level: 2, text: "x" });
    expect(shapeOf(divider("a"))).toBeNull();
    for (const shape of ["heading1", "heading3", "todo", "code", "quote"] as const)
      expect(shapeOf(reshape([text("a", "x")], "a", shape)[0] as NoteBlock)).toBe(shape);
  });
});

it("leaves a page as it was when the line is gone or has no words", () => {
  const rule = { id: "r", type: "divider", indent: 0 } as NoteBlock;
  const page = [rule];
  for (const id of ["r", "gone"]) {
    expect(typeText(page, id, "x").blocks).toEqual(page);
    expect(joinBack(page, id)).toBeNull();
  }
  expect(indentBlock(page, "gone", 1)).toEqual(page);
  expect(slashQuery(undefined, { start: 0, end: 0 })).toBeNull();
  expect(linkQuery(rule, { start: 0, end: 0 })).toBeNull();
});

it("keeps a line's place when Return or Backspace meets something without words", () => {
  const code = block("c", "code", "x", 0, { language: "" });
  const back = (blocks: NoteBlock[]) => joinBack(blocks, "a")?.blocks.map(({ id }) => id);
  expect(back([divider("r"), text("a", "One")])).toEqual(["a"]);
  expect(back([divider("r"), text("a")])).toEqual(["r"]);
  expect(back([code, text("a")])).toEqual(["c"]);
  expect(back([code, text("a", "One")])).toBeUndefined();
  expect(back([text("a", "One")])).toBeUndefined();
  expect(back([text("b", "Two"), text("a", "One", 1)])).toEqual(["b", "a"]);
  const rule = split([text("a", "---")], "a", { start: 3, end: 3 });
  expect(rule.blocks.map(({ type }) => type)).toEqual(["divider", "text"]);
  const fence = split([text("a", "```ts")], "a", { start: 5, end: 5 });
  expect(fence.blocks[0]).toMatchObject({ type: "code", language: "ts" });
  const quote = split([block("a", "quote", "Said")], "a", { start: 0, end: 0 });
  expect(quote.blocks.map(({ type }) => type)).toEqual(["text", "quote"]);
  const heading = split([block("a", "heading", "Head", 0, { level: 1 })], "a", {
    start: 4,
    end: 4,
  });
  expect(heading.blocks.map(({ type }) => type)).toEqual(["heading", "text"]);
});

it("knows a / and a link only where one can start", () => {
  const at = (words: string) => ({ start: words.length, end: words.length });
  const slash = (words: string) => slashQuery(text("a", words), at(words))?.query;
  const link = (words: string) => linkQuery(text("a", words), at(words));
  expect(slash("/")).toBe("");
  expect(slash("a/b")).toBeUndefined();
  expect(link("[[")).toMatchObject({ by: "[[", query: "" });
  expect(link("see @")).toMatchObject({ by: "@", query: "" });
  expect(link("me@home")).toBeNull();
  expect(linkQuery(text("a", "[[x"), { start: 0, end: 3 })).toBeNull();
});
