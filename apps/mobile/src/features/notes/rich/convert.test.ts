import type { NoteBlock } from "@personal-os/domain";
import { EditorState, TextSelection } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { blocksFrom, docOf } from "./convert";
import { schema } from "./schema";

/** Marks written in every way Markdown allows, none of which may be tidied up by an edit elsewhere. */
const sources = [
  "Plain words with a trailing space ",
  "__bold__ and _slanted_ and ***both*** and *a **b** c*",
  "2 * 3 * 4, snake_case, a \\* star, [not a link] and `code`",
  "[The shortlist](nohmi:page/11111111-1111-4111-8111-111111111111) and [](nohmi:page/11111111-1111-4111-8111-111111111112)",
  "https://example.com/a_b, <https://example.com/x> and <u>under</u>",
  "line one<br>line two\nline three",
  "unclosed **bold and `code",
  "",
];
export const longPage = (lines: number): NoteBlock[] =>
  Array.from({ length: lines }, (_, index): NoteBlock => {
    const id = `b${index}`;
    const indent = index % 3;
    const text = sources[index % sources.length] as string;
    switch (index % 11) {
      case 0:
        return { id, indent, type: "heading", level: 2, text };
      case 1:
        return { id, indent, type: "todo", checked: index % 2 === 0, text };
      case 2:
        return {
          id,
          indent,
          type: "code",
          language: "js",
          text: `const a = ${index};\n\n// ${text}`,
        };
      case 3:
        return {
          id,
          indent,
          type: "table",
          rows: [
            ["**a**", "b"],
            [text.slice(0, 50), "2"],
          ],
        };
      case 4:
        return { id, indent, type: "divider" };
      case 5:
        return { id, indent, type: "quote", text };
      case 6:
        return { id, indent, type: "bullet", text };
      case 7:
        return { id, indent, type: "number", text };
      case 8:
        return { id, indent, type: "toggle", text };
      default:
        return { id, indent, type: "text", text };
    }
  });

describe("a page of 2,000 lines", () => {
  const blocks = longPage(2000);
  it("comes back exactly as it was stored", () => {
    const back = blocksFrom(docOf(blocks));
    expect(back).toEqual(blocks);
    // The same objects, so nothing is even compared, sent or merged.
    expect(back.every((block, index) => block === blocks[index])).toBe(true);
  });
  it("changes only the line that is edited", () => {
    let state = EditorState.create({ doc: docOf(blocks), schema });
    let at = 0;
    state.doc.forEach((_node, offset, index) => {
      if (index === 1001 + 8) at = offset;
    });
    const line = state.doc.nodeAt(at);
    state = state.apply(state.tr.insertText("New ", at + 1));
    const back = blocksFrom(state.doc);
    const changed = back.filter((block, index) => block !== blocks[index]);
    expect(changed).toHaveLength(1);
    expect(changed[0]?.id).toBe(line?.attrs.id);
  });
  it("keeps the words' own Markdown when only the kind or place of a line changes", () => {
    let state = EditorState.create({ doc: docOf(blocks), schema });
    const tr = state.tr;
    state.doc.forEach((node, offset) => {
      if (node.type === schema.nodes.line)
        tr.setNodeMarkup(offset, null, { ...node.attrs, kind: "bullet", indent: 1 });
    });
    state = state.apply(tr);
    const texts = (some: NoteBlock[]) => some.map((block) => ("text" in block ? block.text : null));
    expect(texts(blocksFrom(state.doc))).toEqual(texts(blocks));
  });
  it("opens, takes a letter and is ready to save quickly", () => {
    const opened = performance.now();
    let state = EditorState.create({ doc: docOf(blocks), schema });
    const open = performance.now() - opened;
    blocksFrom(state.doc);
    const typed = performance.now();
    for (let index = 0; index < 20; index += 1) {
      state = state.apply(
        state.tr.setSelection(TextSelection.create(state.doc, 1)).insertText("x"),
      );
      blocksFrom(state.doc);
    }
    const each = (performance.now() - typed) / 20;
    expect(open).toBeLessThan(1500);
    expect(each).toBeLessThan(30);
    console.info(`open ${open.toFixed(0)} ms, a letter ${each.toFixed(2)} ms`);
  });
});
