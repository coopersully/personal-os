import { isSafeNoteHref, type NoteBlock } from "@personal-os/domain";
import type { MarkType } from "prosemirror-model";
import type { EditorState, Transaction } from "prosemirror-state";
import { shapeTyped } from "../editing";
import { nodeOf } from "./convert";
import { isLine, type LineAttrs, schema } from "./schema";

const { marks } = schema;
/** Marks closed by the letter just typed. The first group is what stands before the opening mark. */
const closes: readonly [RegExp, MarkType][] = [
  [/(^|[^*\\])\*\*([^\s*](?:[^*]*[^\s*])?)\*\*$/, marks.bold],
  [/(^|[^\p{L}\p{N}_\\])__([^\s_](?:[^_]*[^\s_])?)__$/u, marks.bold],
  [/(^|[^~\\])~~([^\s~](?:[^~]*[^\s~])?)~~$/, marks.strike],
  [/(^|[^*\\])\*([^\s*](?:[^*]*[^\s*])?)\*$/, marks.italic],
  [/(^|[^\p{L}\p{N}_\\])_([^\s_](?:[^_]*[^\s_])?)_$/u, marks.italic],
  [/(^|[^`\\])`([^`]+)`$/, marks.code],
];

/**
 * What the letter just typed finished: a kind of line, a mark around words, or an address. It is a
 * step of its own, so Undo brings back exactly what was typed.
 */
export function formatTyped(state: EditorState): Transaction | null {
  const { $head, empty } = state.selection;
  const line = $head.parent;
  if (!empty || !isLine(line)) return null;
  const before = line.textBetween(0, $head.parentOffset, undefined, "\ufffc");
  const start = $head.start();
  const attrs = line.attrs as LineAttrs;

  const made = shapeTyped(before, attrs.kind);
  if (made) {
    const shape = nodeOf({ ...made.block, id: attrs.id, indent: attrs.indent } as NoteBlock);
    return state.tr
      .delete(start, start + before.length)
      .setNodeMarkup($head.before(), null, shape.attrs);
  }
  // Inside code every character is itself.
  const plain = (from: number, to: number) => !line.rangeHasMark(from, to, marks.code);

  for (const [pattern, type] of closes) {
    const match = pattern.exec(before);
    if (!match) continue;
    const words = match[2] as string;
    const from = match.index + (match[1] as string).length;
    const size = (before.length - from - words.length) / 2;
    if (!plain(from, before.length)) return null;
    const tr = state.tr
      .delete(start + before.length - size, start + before.length)
      .delete(start + from, start + from + size);
    if (type === marks.code) tr.removeMark(start + from, start + from + words.length);
    return tr
      .addMark(start + from, start + from + words.length, type.create())
      .removeStoredMark(type);
  }
  const link = /\[([^[\]]+)\]\(([^\s()]+)\)$/.exec(before);
  if (link && isSafeNoteHref(link[2] as string) && plain(link.index, before.length)) {
    const from = start + link.index;
    const words = (link[1] as string).length;
    return state.tr
      .delete(from + 1 + words, start + before.length)
      .delete(from, from + 1)
      .addMark(from, from + words, marks.link.create({ href: link[2] }));
  }
  const address =
    /(?:^|[\s(])(https?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"*_~])([.,;:!?)]*\s)$/i.exec(before);
  if (address) {
    const href = address[1] as string;
    const from = before.length - (address[2] as string).length - href.length;
    if (!plain(from, from + href.length) || line.rangeHasMark(from, from + href.length, marks.link))
      return null;
    return state.tr.addMark(start + from, start + from + href.length, marks.link.create({ href }));
  }
  return null;
}
