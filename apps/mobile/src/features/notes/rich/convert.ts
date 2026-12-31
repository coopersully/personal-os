import {
  hasBlockText,
  type InlineSpan,
  inlineTags,
  type NoteBlock,
  newBlockId,
  parseInline,
  parseNoteRecordHref,
  writeInline,
} from "@personal-os/domain";
import { Fragment, type Mark, type Node } from "prosemirror-model";
import { isCode, isLine, type LineAttrs, schema } from "./schema";

/**
 * What each node was made from. A node that was not touched is saved as the very block it came
 * from, and words that were not touched keep the Markdown they were written in, so editing one
 * line never rewrites another.
 */
const blockOf = new WeakMap<Node, NoteBlock>();
const sourceOf = new WeakMap<Fragment, string>();
const nodeFor = new WeakMap<NoteBlock, Node>();

const marksOf = ({ text: _text, ...style }: InlineSpan): Mark[] => {
  const { marks } = schema;
  return [
    ...(style.href ? [marks.link.create({ href: style.href })] : []),
    ...inlineTags.flatMap((tag) => (style[tag] ? [marks[tag].create()] : [])),
    ...(["bold", "italic", "strike", "code"] as const).flatMap((name) =>
      style[name] ? [marks[name].create()] : [],
    ),
  ];
};
/** Inline Markdown as the words of a line. */
export function inlineContent(source: string): Fragment {
  const content = Fragment.fromArray(
    parseInline(source).flatMap((span) => {
      if (!span.text) return [];
      const { href } = span;
      return href && href === span.text && parseNoteRecordHref(href)
        ? [schema.nodes.mention.create({ href }, null, marksOf({ ...span, href: undefined }))]
        : [schema.text(span.text, marksOf(span))];
    }),
  );
  if (content.size) sourceOf.set(content, source);
  return content;
}
const spanOf = (node: Node): InlineSpan => {
  const span: InlineSpan = { text: node.text ?? "" };
  for (const { type, attrs } of node.marks)
    if (type === schema.marks.link) span.href = attrs.href as string;
    else (span as unknown as Record<string, unknown>)[type.name] = true;
  if (node.isText) return span;
  // It shows what the record is called now, and a name is never code.
  const { code: _code, ...style } = span;
  return { ...style, text: node.attrs.href, href: node.attrs.href };
};
/** The words of a line as inline Markdown. */
export function inlineSource(content: Fragment): string {
  const known = sourceOf.get(content);
  if (known !== undefined) return known;
  const spans: InlineSpan[] = [];
  content.forEach((node) => void spans.push(spanOf(node)));
  const source = writeInline(spans);
  if (content.size) sourceOf.set(content, source);
  return source;
}

export function nodeOf(block: NoteBlock): Node {
  const drawn = nodeFor.get(block);
  if (drawn) return drawn;
  const { id, indent } = block;
  const { line, codeBlock, object } = schema.nodes;
  const node = !hasBlockText(block)
    ? object.create({ id, indent, block })
    : block.type === "code"
      ? codeBlock.create(
          { id, indent, language: block.language },
          block.text ? schema.text(block.text) : null,
        )
      : line.create(
          {
            id,
            indent,
            kind: block.type,
            level: block.type === "heading" ? block.level : 1,
            checked: block.type === "todo" && block.checked,
          },
          inlineContent(block.text),
        );
  blockOf.set(node, block);
  nodeFor.set(block, node);
  return node;
}
export function blockFrom(node: Node): NoteBlock {
  const known = blockOf.get(node);
  if (known) return known;
  const { id, indent } = node.attrs as LineAttrs;
  let block: NoteBlock;
  if (isCode(node))
    block = { id, indent, type: "code", language: node.attrs.language, text: node.textContent };
  else if (isLine(node)) {
    const { kind, level, checked } = node.attrs as LineAttrs;
    const text = inlineSource(node.content);
    block =
      kind === "heading"
        ? { id, indent, type: kind, level, text }
        : kind === "todo"
          ? { id, indent, type: kind, checked, text }
          : { id, indent, type: kind, text };
  } else block = { ...(node.attrs.block as NoteBlock), id, indent };
  blockOf.set(node, block);
  return block;
}

/** Says that `node` is this block, when what differs between them is not on the page. */
export const nodeIs = (node: Node, block: NoteBlock) => void blockOf.set(node, block);

/** An empty page still has a line to write on. */
export const emptyLine = () => nodeOf({ id: newBlockId(), indent: 0, type: "text", text: "" });
export const docOf = (blocks: readonly NoteBlock[]) =>
  schema.nodes.doc.create(null, blocks.length ? blocks.map(nodeOf) : [emptyLine()]);
export function blocksFrom(doc: Node): NoteBlock[] {
  const blocks: NoteBlock[] = [];
  doc.forEach((node) => void blocks.push(blockFrom(node)));
  return blocks;
}
