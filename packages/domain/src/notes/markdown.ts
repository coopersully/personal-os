import {
  type NoteBlock,
  type NoteBlockDraft,
  type NoteRecordRef,
  newBlockId,
  normalizeBlocks,
  noteImageHref,
  noteLimits,
  noteRecordHref,
  noteRecordKindLabels,
  parseNoteImageHref,
  parseNoteRecordHref,
  storable,
} from "./blocks.js";
import { fitBlocks } from "./fit.js";
import { htmlToBlocks } from "./html.js";
import { plainInline } from "./inline.js";
import { mainTab } from "./views.js";

// Each of these can match a line in only one way, so a line made to be slow is read like any other.
const heading = /^(#{1,6})(?:[ \t]+([^ \t\n][^\n]*)?)?$/;
const divider = /^(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const item = /^(?:[-*+]|(\d{1,9})[.)])(?:[ \t]+([^ \t\n][^\n]*)?)?$/;
const checkbox = /^\[([ xX])\](?:[ \t]+([^ \t\n][^\n]*)?)?$/;
const fence = /^(`{3,}|~{3,}(?!~))([^`]*)$/;
const quote = /^>[ \t]?(.*)$/;
const detailsOpen = /^<details(?:\s+open)?>(?:\s*<summary>(.*?)<\/summary>)?\s*$/i;
const detailsClose = /^<\/details>$/i;
const htmlBlock =
  /^<\/?(?:address|article|aside|blockquote|body|center|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|html|iframe|img|li|link|main|meta|nav|ol|p|pre|script|section|style|summary|table|tbody|td|tfoot|th|thead|title|tr|ul|video)(?:[\s/>]|$)/i;
/** `[Title](nohmi:task/…)`, or `![Title](nohmi:page/…#view)` to show a collection's pages. */
const recordLine = /^(!?)\[(?:\\.|[^\]\\])*\]\((nohmi:[^)\s#]+)(?:#([A-Za-z0-9_-]{1,40}))?\)$/;
function recordOf(line: string): { record: NoteRecordRef; show?: string } | null {
  const [, shows, href = "", view] = recordLine.exec(line) ?? [];
  const record = parseNoteRecordHref(href);
  if (!record || (!shows && view)) return null;
  return { record, ...(shows && record.kind === "page" && { show: view ?? mainTab }) };
}
/** `![Caption](nohmi:file/…#1200x800)`, a picture on its own line. */
const imageLine = /^!\[((?:\\.|[^\]\\])*)\]\((nohmi:file\/[^)\s]+)\)$/;
function imageOf(line: string) {
  const [, caption = "", href = ""] = imageLine.exec(line) ?? [];
  const image = parseNoteImageHref(href);
  return (
    image && {
      ...image,
      caption: caption.replace(/\\([[\]\\])/g, "$1").slice(0, noteLimits.imageText),
    }
  );
}
const tableRow = /^\|.*\|$/;
const tableRule = /^\|(?:\s*:?-+:?\s*\|)+$/;

/** Whether a line on its own would start something other than a paragraph. */
const startsBlock = (line: string) =>
  heading.test(line) ||
  divider.test(line) ||
  item.test(line) ||
  fence.test(line) ||
  quote.test(line) ||
  detailsOpen.test(line) ||
  detailsClose.test(line) ||
  htmlBlock.test(line) ||
  tableRow.test(line) ||
  /^(?:=+|-{2,})$/.test(line) ||
  recordOf(line) !== null ||
  imageOf(line) !== null;

/** `\` before a line that only looks like a block. Both directions keep earlier ones. */
const shield = (line: string, looks: (line: string) => boolean) =>
  looks(line.replace(/^\\+/, "")) ? `\\${line}` : line;
const unshield = (line: string, looks: (line: string) => boolean) =>
  line.startsWith("\\") && looks(line.replace(/^\\+/, "")) ? line.slice(1) : line;
/** A list item whose words would read as a to-do or, after its dash, as a divider. */
const looksMarked = (line: string) => checkbox.test(line) || /^(?:-[ \t]*){2,}$/.test(line);

const splitRow = (line: string) => {
  const cells: string[] = [];
  let cell = "";
  const inner = line.slice(1, -1);
  for (let at = 0; at < inner.length; at += 1) {
    if (inner[at] === "\\" && inner[at + 1] === "|") {
      cell += "|";
      at += 1;
    } else if (inner[at] === "|") {
      cells.push(cell);
      cell = "";
    } else cell += inner[at];
  }
  cells.push(cell);
  return cells.map((value) => value.replace(/<br\s*\/?>/gi, "\n").trim());
};

const columnOf = (line: string) => {
  let column = 0;
  for (const char of line) {
    if (char === " ") column += 1;
    else if (char === "\t") column += 4 - (column % 4);
    else break;
  }
  return column;
};
/** Takes up to `columns` of leading space off a line of code. */
const dedent = (line: string, columns: number) => {
  const own = columnOf(line);
  const rest = line.trimStart();
  return own > columns ? " ".repeat(own - columns) + rest : rest;
};

/** Reads Markdown into blocks. What it does not know stays as words; it never fails. */
export function markdownToBlocks(source: string): NoteBlock[] {
  const lines = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const drafts: NoteBlockDraft[] = [];
  /** What the next line could be inside: lists by column, toggles until their closing tag. */
  const holders: Array<{ kind: "list"; column: number } | { kind: "toggle" }> = [];
  /** The block a following line without a gap would continue. */
  let open: (NoteBlockDraft & { text: string }) | null = null;
  const push = (draft: NoteBlockDraft) => drafts.push(draft);
  const indent = () => Math.min(holders.length, noteLimits.indent);

  let at = 0;
  // Notes from other apps can start with properties between two rules.
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    const head = lines.slice(1, end);
    if (end > 1 && head.every((line) => line.trim()) && /^[\w -]+:/.test(head[0] ?? "")) {
      push({ type: "code", language: "yaml", text: head.join("\n"), indent: 0 });
      at = end + 1;
    }
  }
  for (; at < lines.length; at += 1) {
    const raw = lines[at] as string;
    const line = raw.trim();
    if (!line) {
      open = null;
      continue;
    }
    const column = columnOf(raw);
    const starts = startsBlock(line);
    if (open && !starts) {
      open.text += `\n${unshield(line, startsBlock)}`;
      continue;
    }
    if (open?.type === "text" && /^(?:=+|-{2,})$/.test(line)) {
      const last = drafts.at(-1) as NoteBlockDraft;
      drafts[drafts.length - 1] = {
        type: "heading",
        level: line[0] === "=" ? 1 : 2,
        text: open.text.replaceAll("\n", " "),
        indent: last.indent,
      };
      open = null;
      continue;
    }
    for (
      let top = holders.at(-1);
      top?.kind === "list" && column < top.column + 2;
      top = holders.at(-1)
    )
      holders.pop();

    const fenced = fence.exec(line);
    if (fenced) {
      const [, ticks = "```", info = ""] = fenced;
      const closing = new RegExp(`^${ticks[0]}{${ticks.length},}$`);
      const code: string[] = [];
      at += 1;
      while (at < lines.length && !closing.test((lines[at] as string).trim())) {
        code.push(dedent(lines[at] as string, column));
        at += 1;
      }
      push({
        type: "code",
        language: (info.trim().split(/[\s{]/)[0] ?? "")
          .replace(/[^A-Za-z0-9+#._-]/g, "")
          .slice(0, 30),
        text: code.join("\n"),
        indent: indent(),
      });
      open = null;
      continue;
    }
    if (column >= 4 && !holders.length && !open) {
      const code: string[] = [];
      while (
        at < lines.length &&
        (columnOf(lines[at] as string) >= 4 || !(lines[at] as string).trim())
      ) {
        code.push(dedent(lines[at] as string, 4));
        at += 1;
      }
      at -= 1;
      while (!code.at(-1)) code.pop();
      push({ type: "code", language: "", text: code.join("\n"), indent: 0 });
      continue;
    }
    open = null;
    const title = heading.exec(line);
    if (title) {
      push({
        type: "heading",
        level: Math.min((title[1] as string).length, 3) as 1 | 2 | 3,
        text: title[2] ?? "",
        indent: indent(),
      });
      continue;
    }
    if (divider.test(line)) {
      push({ type: "divider", indent: indent() });
      continue;
    }
    const listed = item.exec(line);
    if (listed) {
      const words = listed[2] ?? "";
      const task = listed[1] === undefined ? checkbox.exec(words) : null;
      const draft: NoteBlockDraft & { text: string } = task
        ? { type: "todo", checked: task[1] !== " ", text: task[2] ?? "", indent: indent() }
        : {
            type: listed[1] === undefined ? "bullet" : "number",
            text: listed[1] === undefined ? unshield(words, looksMarked) : words,
            indent: indent(),
          };
      push(draft);
      open = draft;
      holders.push({ kind: "list", column });
      continue;
    }
    if (quote.test(line)) {
      const words: string[] = [];
      for (; at < lines.length; at += 1) {
        const next = quote.exec((lines[at] as string).trim());
        if (!next) break;
        words.push((next[1] as string).trim());
      }
      at -= 1;
      push({ type: "quote", text: words.join("\n"), indent: indent() });
      continue;
    }
    const details = detailsOpen.exec(line);
    if (details) {
      let summary = details[1];
      const next = /^<summary>(.*)<\/summary>$/i.exec(lines[at + 1]?.trim() ?? "");
      if (summary === undefined && next) {
        summary = next[1];
        at += 1;
      }
      push({ type: "toggle", text: summary ?? "", indent: indent() });
      holders.push({ kind: "toggle" });
      continue;
    }
    if (detailsClose.test(line)) {
      const toggle = holders.findLastIndex((holder) => holder.kind === "toggle");
      if (toggle >= 0) holders.length = toggle;
      continue;
    }
    if (tableRow.test(line) && tableRule.test(lines[at + 1]?.trim() ?? "")) {
      const rows = [splitRow(line)];
      at += 2;
      while (at < lines.length && tableRow.test((lines[at] as string).trim())) {
        rows.push(splitRow((lines[at] as string).trim()));
        at += 1;
      }
      at -= 1;
      push({ type: "table", rows: evenRows(rows), indent: indent() });
      continue;
    }
    const record = recordOf(line);
    if (record) {
      push({ type: "record", ...record, indent: indent() });
      continue;
    }
    const image = imageOf(line);
    if (image) {
      push({ type: "image", ...image, indent: indent() });
      continue;
    }
    if (htmlBlock.test(line)) {
      const markup: string[] = [];
      while (at < lines.length && (lines[at] as string).trim()) {
        markup.push(lines[at] as string);
        at += 1;
      }
      at -= 1;
      const depth = indent();
      for (const { id: _, ...block } of htmlToBlocks(markup.join("\n")))
        push({ ...block, indent: Math.min(block.indent + depth, noteLimits.indent) });
      continue;
    }
    const draft: NoteBlockDraft & { text: string } = {
      type: "text",
      text: unshield(line, startsBlock),
      indent: indent(),
    };
    push(draft);
    open = draft;
  }
  return finishBlocks(drafts);
}

/** A table whose rows are all as wide as its widest. */
function evenRows(rows: readonly string[][]): string[][] {
  const width = rows.reduce((most, row) => Math.max(most, row.length), 1);
  return rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ""));
}

/** Gives drafts ids. A line that is only `<br>` is how an empty line is written. */
function finishBlocks(drafts: readonly NoteBlockDraft[]): NoteBlock[] {
  return normalizeBlocks(
    fitBlocks(drafts).map((draft) => {
      const block = { ...draft, id: newBlockId() } as NoteBlock;
      if (!("text" in block) || block.type === "code") return block;
      return { ...block, text: block.text.replace(/^<br>$/gm, "") };
    }),
  );
}

export type NoteRecordTitle = (record: NoteRecordRef) => string | null | undefined;

/** Writes blocks as Markdown that reads back as the same blocks. */
export function blocksToMarkdown(
  blocks: readonly NoteBlock[],
  options: { title?: NoteRecordTitle } = {},
): string {
  const normal = normalizeBlocks(blocks);
  const counts: number[] = [];
  /** Open lists and toggles, with the column the blocks inside them start at. */
  const holders: Array<{ indent: number; toggle: boolean; column: number }> = [];
  let output = "";
  let tight = false;
  const write = (written: string, column: number, list = false) => {
    const pad = " ".repeat(column);
    const body = written
      .split("\n")
      .map((line) => (line ? pad + line : line))
      .join("\n");
    output += `${output ? (list && tight ? "\n" : "\n\n") : ""}${body}`;
    tight = list;
  };
  const close = (indent: number) => {
    for (let top = holders.at(-1); top && top.indent >= indent; top = holders.at(-1)) {
      holders.pop();
      if (top.toggle) write("</details>", top.column);
    }
  };
  /** Lines of words, each one safe to stand at the start of a line. */
  const words = (text: string, first: (line: string) => boolean = startsBlock) =>
    text
      .split("\n")
      .map((line) => line.trim())
      .map((line, index) => shield(line, index ? startsBlock : first) || "<br>");
  const plain = () => false;

  normal.forEach((block, index) => {
    close(block.indent);
    const column = holders.at(-1)?.column ?? 0;
    if (block.type === "number") {
      counts.length = block.indent + 1;
      const before = previousSibling(normal, index);
      counts[block.indent] = before?.type === "number" ? (counts[block.indent] ?? 0) + 1 : 1;
    }
    switch (block.type) {
      case "text":
        write(words(block.text).join("\n"), column);
        break;
      case "heading":
        write(
          `${"#".repeat(block.level)} ${block.text.replaceAll("\n", " ").trim()}`.trimEnd(),
          column,
        );
        break;
      case "bullet":
      case "number":
      case "todo": {
        const mark =
          block.type === "number"
            ? `${counts[block.indent]}.`
            : block.type === "todo"
              ? `- [${block.checked ? "x" : " "}]`
              : "-";
        const [first = "", ...rest] = words(
          block.text,
          block.type === "bullet" ? looksMarked : plain,
        );
        const start = block.text ? `${mark} ${first}` : mark;
        write([start, ...rest.map((line) => `  ${line}`)].join("\n"), column, true);
        holders.push({ indent: block.indent, toggle: false, column: column + 4 });
        break;
      }
      case "toggle":
        write(`<details>\n<summary>${block.text.replaceAll("\n", "<br>")}</summary>`, column);
        holders.push({ indent: block.indent, toggle: true, column });
        break;
      case "quote":
        write(
          block.text
            .split("\n")
            .map((line) => `> ${line.trim()}`.trimEnd())
            .join("\n"),
          column,
        );
        break;
      case "divider":
        write("---", column);
        break;
      case "code": {
        const runs = block.text.match(/`{3,}/g) ?? [];
        const ticks = "`".repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
        write(`${ticks}${block.language}\n${block.text}\n${ticks}`, column);
        break;
      }
      case "table": {
        const [head = [], ...body] = block.rows.map((row) =>
          row.map((cell) => cell.replaceAll("|", "\\|").replaceAll("\n", "<br>").trim()),
        );
        const line = (cells: readonly string[]) => `| ${cells.join(" | ")} |`;
        write([line(head), line(head.map(() => "---")), ...body.map(line)].join("\n"), column);
        break;
      }
      case "image":
        write(
          `![${block.caption.replace(/[[\]\\]/g, "\\$&").trim()}](${noteImageHref(block)})`,
          column,
        );
        break;
      case "record": {
        const title = options.title?.(block.record) || noteRecordKindLabels[block.record.kind];
        const label = title.replace(/\s+/g, " ").replace(/[[\]\\]/g, "\\$&");
        const href = noteRecordHref(block.record);
        write(block.show ? `![${label}](${href}#${block.show})` : `[${label}](${href})`, column);
        break;
      }
    }
  });
  close(0);
  return output ? `${output}\n` : "";
}

/** The block just before this one at the same depth, under the same holder. */
export function previousSibling(blocks: readonly NoteBlock[], index: number): NoteBlock | null {
  const { indent } = blocks[index] as NoteBlock;
  for (let at = index - 1; at >= 0; at -= 1) {
    const block = blocks[at] as NoteBlock;
    if (block.indent < indent) return null;
    if (block.indent === indent) return block;
  }
  return null;
}

/** Splits off a leading title, for a page made from a whole document. */
export function takeTitle(blocks: readonly NoteBlock[]): { title: string; blocks: NoteBlock[] } {
  const [first, ...rest] = blocks;
  if (first?.type !== "heading" || first.level !== 1) return { title: "", blocks: [...blocks] };
  const heading = plainInline(first.text);
  // A shortened title is only a label. Keep the entire original heading in the document.
  if (heading.length > noteLimits.title) {
    return { title: storable(heading.slice(0, noteLimits.title)).trimEnd(), blocks: [...blocks] };
  }
  return { title: heading, blocks: rest };
}
