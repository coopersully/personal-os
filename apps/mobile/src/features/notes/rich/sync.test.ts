import type { NoteBlock } from "@personal-os/domain";
import { AllSelection, EditorState, NodeSelection } from "prosemirror-state";
import { expect, it } from "vitest";
import { docOf } from "./convert";
import { bringTo, drawnOffset, lineAt, placeOf, selectionAt } from "./sync";

const line = (id: string, text: string) => ({ id, indent: 0, type: "text", text }) as NoteBlock;
const rule = { id: "d", indent: 0, type: "divider" } as NoteBlock;
const code = { id: "c", indent: 0, type: "code", language: "", text: "a\nb" } as NoteBlock;
const state = (...blocks: NoteBlock[]) => EditorState.create({ doc: docOf(blocks) });

it("knows a place by its line, and says when that line is gone", () => {
  const { doc } = state(line("a", "One"), rule, line("b", "Two"));
  expect(lineAt(doc, null)).toBeNull();
  expect(lineAt(doc, "gone")).toBeNull();
  expect(selectionAt(doc, { id: "gone", at: 0 })).toBeNull();
  expect(selectionAt(doc, { id: "d", at: 0 })).toBeInstanceOf(NodeSelection);
  const across = selectionAt(doc, { id: "a", at: 1, to: "b", end: 2 });
  expect(across && placeOf(across)).toEqual({ id: "a", at: 1, end: 2, to: "b" });
  const ruled = selectionAt(doc, { id: "a", at: 1, to: "d" });
  expect(ruled?.empty).toBe(true);
  const over = selectionAt(doc, { id: "a", at: 99, to: "gone" });
  expect(over && placeOf(over)).toEqual({ id: "a", at: 3 });
  expect(placeOf(NodeSelection.create(doc, lineAt(doc, "d")?.pos ?? 0))).toEqual({
    id: "d",
    at: 0,
  });
  expect(placeOf(new AllSelection(doc))).toMatchObject({ id: "a", at: 0 });
});

it("finds a place among the drawn words", () => {
  expect(drawnOffset(undefined, 3)).toBe(0);
  expect(drawnOffset(rule, 3)).toBe(0);
  expect(drawnOffset(code, 2)).toBe(2);
  expect(drawnOffset(line("a", "**One** two"), 99)).toBe(7);
  expect(drawnOffset(line("a", "**One** two"), 7)).toBe(3);
});

it("changes only the lines that differ, and leaves an empty page alone", () => {
  expect(bringTo(state(), [])).toBeNull();
  expect(bringTo(state(line("a", "One")), [line("a", "One")])).toBeNull();
  expect(bringTo(state(line("a", "One")), [])?.doc.textContent).toBe("");
  const before = state(line("a", "One"), code, rule, line("b", "Two"));
  const next = [
    line("a", "One"),
    { ...code, text: "a\nc" } as NoteBlock,
    line("d", "Now"),
    line("b", "Two"),
  ];
  expect(bringTo(before, next)?.doc.childCount).toBe(4);
  expect(bringTo(before, next.slice(1))?.doc.childCount).toBe(3);
});
