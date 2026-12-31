import { type InlineTag, inlineTags } from "@personal-os/domain";
import { type MarkSpec, type Node, Schema } from "prosemirror-model";

/** The kinds of line that hold words with marks. They differ only in how they are drawn. */
export type LineKind = "text" | "heading" | "bullet" | "number" | "todo" | "toggle" | "quote";
export type LineAttrs = {
  id: string;
  indent: number;
  kind: LineKind;
  level: 1 | 2 | 3;
  checked: boolean;
};
const place = { id: { default: "" }, indent: { default: 0 } };
const tags: Record<InlineTag, string> = {
  u: "u",
  mark: "mark",
  kbd: "kbd",
  sub: "sub",
  sup: "sup",
};
const mark = (tag: string, also: string[] = []): MarkSpec => ({
  toDOM: () => [tag, 0],
  parseDOM: [tag, ...also].map((one) => ({ tag: one })),
});

/**
 * A page as the browser's editor holds it: one flat list of lines, each a block of the stored page.
 * Nothing nests, so a line moves, indents and saves on its own, and a selection crosses any of them.
 */
export const schema = new Schema({
  nodes: {
    doc: { content: "(line | codeBlock | object)+" },
    line: {
      content: "inline*",
      // A line break inside a line is one of its characters.
      whitespace: "pre",
      attrs: {
        ...place,
        kind: { default: "text" },
        level: { default: 1 },
        checked: { default: false },
      },
      defining: true,
      toDOM: ({ attrs }) => {
        const { kind, level, id } = attrs as LineAttrs;
        return [
          "div",
          { "data-block": id, "data-kind": kind === "heading" ? `heading${level}` : kind },
          0,
        ];
      },
    },
    codeBlock: {
      content: "text*",
      marks: "",
      code: true,
      defining: true,
      attrs: { ...place, language: { default: "" } },
      toDOM: ({ attrs }) => ["pre", { "data-block": attrs.id }, ["code", 0]],
    },
    /** A record, a table or a divider: drawn whole, and stored as it came. */
    object: {
      atom: true,
      attrs: { ...place, block: {} },
      selectable: true,
      draggable: true,
      toDOM: ({ attrs }) => ["div", { "data-block": attrs.id, "data-kind": "object" }],
    },
    /** A link to a record without words of its own. It shows what the record is called now. */
    mention: {
      inline: true,
      group: "inline",
      atom: true,
      attrs: { href: {} },
      leafText: () => "\ufffc",
      toDOM: ({ attrs }) => ["a", { "data-mention": attrs.href }],
      parseDOM: [
        {
          tag: "a[data-mention]",
          priority: 60,
          getAttrs: (dom) => ({ href: dom.getAttribute("data-mention") }),
        },
      ],
    },
    text: { group: "inline" },
  },
  marks: {
    link: {
      attrs: { href: {} },
      inclusive: false,
      toDOM: ({ attrs }) => ["a", { href: attrs.href, rel: "noreferrer external" }, 0],
      parseDOM: [{ tag: "a[href]", getAttrs: (dom) => ({ href: dom.getAttribute("href") }) }],
    },
    ...(Object.fromEntries(inlineTags.map((tag) => [tag, mark(tags[tag])])) as Record<
      InlineTag,
      MarkSpec
    >),
    bold: mark("strong", ["b"]),
    italic: mark("em", ["i"]),
    strike: mark("s", ["del"]),
    code: { ...mark("code"), code: true },
  },
});
export const isLine = (node: Node) => node.type === schema.nodes.line;
export const isCode = (node: Node) => node.type === schema.nodes.codeBlock;
export const isObject = (node: Node) => node.type === schema.nodes.object;
