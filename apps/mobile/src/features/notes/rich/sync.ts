import { hasBlockText, type NoteBlock, sameBlocks } from "@personal-os/domain";
import type { Node, ResolvedPos } from "prosemirror-model";
import {
  type EditorState,
  NodeSelection,
  type Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import type { Caret } from "../editing";
import { blockFrom, docOf, inlineContent, nodeIs, nodeOf } from "./convert";
import { isCode, isLine, isObject } from "./schema";

/** Marks a change that came from the page, so it isn't sent back to it. */
export const fromPage = "from-page";
/** A place in the words as they are drawn. `to` is the line a longer selection ends in. */
export type Place = Caret & { to?: string };

export function lineAt(doc: Node, id: string | null | undefined) {
  let found: { node: Node; pos: number; index: number } | null = null;
  if (id)
    doc.forEach((node, pos, index) => {
      if (!found && node.attrs.id === id) found = { node, pos, index };
    });
  return found as { node: Node; pos: number; index: number } | null;
}
/** The line around a place in the page. */
export const lineOf = ($pos: ResolvedPos) => ($pos.depth ? $pos.node(1) : $pos.nodeAfter);

export function placeOf({ $from, $to }: Selection): Place | null {
  const first = lineOf($from);
  if (!first) return null;
  if (!$from.depth) return { id: first.attrs.id, at: 0 };
  const last = $to.depth ? $to.node(1) : first;
  return {
    id: first.attrs.id,
    at: $from.parentOffset,
    ...($to.pos !== $from.pos && { end: $to.parentOffset }),
    ...(last !== first && { to: last.attrs.id }),
  };
}
export function selectionAt(doc: Node, place: Place): Selection | null {
  const from = lineAt(doc, place.id);
  if (!from) return null;
  if (isObject(from.node)) return NodeSelection.create(doc, from.pos);
  const to = (place.to && lineAt(doc, place.to)) || from;
  const inside = (line: typeof from, at: number) =>
    line.pos + 1 + Math.max(0, Math.min(at, line.node.content.size));
  return TextSelection.create(
    doc,
    inside(from, place.at),
    isObject(to.node) ? inside(from, place.at) : inside(to, place.end ?? place.at),
  );
}

/** Where a place in a block's Markdown is among its drawn words. */
export function drawnOffset(block: NoteBlock | undefined, at: number) {
  if (!block || !hasBlockText(block)) return 0;
  if (block.type === "code") return at;
  return inlineContent(at >= block.text.length ? block.text : block.text.slice(0, at)).size;
}

const same = (node: Node, block: NoteBlock) => {
  const drawn = blockFrom(node);
  if (drawn === block) return true;
  if (drawn.id !== block.id || !sameBlocks([drawn], [block])) return false;
  // The server's copy of the same line. Nothing on screen has to change.
  nodeIs(node, block);
  return true;
};

/**
 * Brings the drawn page to `blocks`, touching only the lines that differ, so the caret, a word being
 * composed and everything else on screen stay as they are. Null when nothing differs.
 */
export function bringTo(state: EditorState, blocks: readonly NoteBlock[]): Transaction | null {
  const { doc } = state;
  if (!blocks.length) {
    const [only] = [blockFrom(doc.firstChild as Node)];
    if (doc.childCount === 1 && only?.type === "text" && !only.text) return null;
    return state.tr.replaceWith(0, doc.content.size, docOf([]).content).setMeta(fromPage, true);
  }
  let start = 0;
  while (
    start < doc.childCount &&
    start < blocks.length &&
    same(doc.child(start), blocks[start] as NoteBlock)
  )
    start += 1;
  let end = 0;
  while (
    end < doc.childCount - start &&
    end < blocks.length - start &&
    same(doc.child(doc.childCount - 1 - end), blocks[blocks.length - 1 - end] as NoteBlock)
  )
    end += 1;
  const old = doc.childCount - end;
  const next = blocks.slice(start, blocks.length - end);
  if (old === start && !next.length) return null;
  let from = 0;
  for (let index = 0; index < start; index += 1) from += doc.child(index).nodeSize;
  const tr = state.tr.setMeta(fromPage, true);
  if (old - start === next.length) {
    let pos = from;
    next.forEach((block, index) => {
      const node = doc.child(start + index);
      if (!same(node, block)) {
        const to = nodeOf(block);
        const words =
          (isLine(node) && isLine(to)) || (isCode(node) && isCode(to))
            ? (blockFrom(node) as { text: string }).text === (block as { text: string }).text
            : false;
        const at = tr.mapping.map(pos);
        // Only its kind or its place changed, so the caret can stay in its words.
        if (words) {
          tr.setNodeMarkup(at, null, to.attrs);
          nodeIs(tr.doc.nodeAt(at) as Node, block);
        } else tr.replaceWith(at, at + node.nodeSize, to);
      }
      pos += node.nodeSize;
    });
    return tr;
  }
  let to = from;
  for (let index = start; index < old; index += 1) to += doc.child(index).nodeSize;
  return next.length ? tr.replaceWith(from, to, next.map(nodeOf)) : tr.delete(from, to);
}
