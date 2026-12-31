import type { NoteBlock } from "@personal-os/domain";
import type { Node } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { foldedBlocks, listNumbers } from "../editing";
import { highlight } from "../highlight";
import { blocksFrom } from "./convert";
import { isCode, isLine } from "./schema";

/** What is drawn around the words but not stored with them: numbers, folds and the colors of code. */
export const lookKey = new PluginKey<{ folded: ReadonlySet<string>; set: DecorationSet }>("look");

const colored = new WeakMap<Node, { from: number; to: number; tone: string }[]>();
function colors(node: Node) {
  let spans = colored.get(node);
  if (!spans) {
    let at = 0;
    spans = highlight(node.textContent, node.attrs.language).flatMap(({ text, tone }) => {
      const from = at;
      at += text.length;
      return tone ? [{ from, to: at, tone }] : [];
    });
    colored.set(node, spans);
  }
  return spans;
}
function draw(doc: Node, folded: ReadonlySet<string>) {
  const blocks: NoteBlock[] = blocksFrom(doc);
  const numbers = listNumbers(blocks);
  const hidden = foldedBlocks(blocks, folded);
  const found: Decoration[] = [];
  doc.forEach((node, pos, index) => {
    const { id } = blocks[index] as NoteBlock;
    const end = pos + node.nodeSize;
    const number = numbers.get(id);
    if (number !== undefined)
      found.push(Decoration.node(pos, end, { style: `--number:"${number}."` }));
    if (folded.has(id))
      found.push(Decoration.node(pos, end, { "data-folded": "" }, { folded: true }));
    if (hidden.has(id)) found.push(Decoration.node(pos, end, { "data-hidden": "" }));
    if (isCode(node))
      for (const { from, to, tone } of colors(node))
        found.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { "data-tone": tone }));
  });
  return DecorationSet.create(doc, found);
}
/** Only words inside lines changed, so nothing around them did. */
function onlyWords(before: Node, after: Node) {
  if (before.childCount !== after.childCount) return false;
  for (let index = 0; index < after.childCount; index += 1) {
    const old = before.child(index);
    const now = after.child(index);
    if (old !== now && !(isLine(now) && old.sameMarkup(now))) return false;
  }
  return true;
}
export const looks = (folded: ReadonlySet<string>) =>
  new Plugin({
    key: lookKey,
    state: {
      init: (_config, { doc }) => ({ folded, set: draw(doc, folded) }),
      apply: (tr, now, before, after) => {
        const next: ReadonlySet<string> = tr.getMeta(lookKey) ?? now.folded;
        if (next === now.folded && !tr.docChanged) return now;
        return {
          folded: next,
          set:
            next === now.folded && onlyWords(before.doc, after.doc)
              ? now.set.map(tr.mapping, after.doc)
              : draw(after.doc, next),
        };
      },
    },
    props: { decorations: (state) => lookKey.getState(state)?.set },
  });
