import {
  type NoteBlock,
  type NoteBlockDraft,
  type NoteRecordRef,
  newBlockId,
  normalizeBlocks,
  noteLimits,
  noteRecordHref,
  noteRecordKindLabels,
} from "./blocks.js";
import { escapeInline, type InlineTag, inlineTags, isSafeNoteHref, parseInline } from "./inline.js";

const named: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  pound: "£",
  deg: "°",
  times: "×",
  rarr: "→",
  larr: "←",
};
const decode = (value: string) =>
  value.replace(
    /&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]{2,8}));/g,
    (all, dec, hex, name) => {
      if (name) return named[name as string] ?? all;
      const code = Number.parseInt(dec ?? hex, dec ? 10 : 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    },
  );

/** Elements whose content is never the page's words. */
const skipped = new Set(
  "applet audio canvas embed form head iframe math noscript object script select style svg template textarea title video".split(
    " ",
  ),
);
const blocky = new Set(
  "address article aside body center dd div dl dt fieldset figcaption figure footer header html main nav p section".split(
    " ",
  ),
);
const marked: Record<string, string> = {
  b: "**",
  strong: "**",
  i: "*",
  em: "*",
  cite: "*",
  s: "~~",
  del: "~~",
  strike: "~~",
};

function attributes(source: string) {
  const found: Record<string, string> = {};
  for (const match of source.matchAll(
    /([a-zA-Z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g,
  ))
    found[(match[1] as string).toLowerCase()] = decode(match[2] ?? match[3] ?? match[4] ?? "");
  return found;
}

/**
 * Turns HTML into blocks. Only words, structure and safe links are read: scripts, styles, forms and
 * handlers never reach a page. Malformed markup is read as far as it makes sense.
 */
export function htmlToBlocks(source: string): NoteBlock[] {
  const drafts: NoteBlockDraft[] = [];
  /** Open lists and toggles. Each one is a level of depth once it has an item. */
  const levels: Array<{ tag: string; items: number }> = [];
  let draft: (NoteBlockDraft & { text: string }) | null = null;
  let marks: Array<{ tag: string; open: string; close: string; start: number }> = [];
  let table: string[][] | null = null;
  let kind: NoteBlockDraft["type"] = "text";
  let level: 1 | 2 | 3 = 1;
  const depth = () => Math.min(levels.filter(({ items }) => items).length, noteLimits.indent);

  const settle = (mark: (typeof marks)[number]) => {
    if (!draft) return;
    const inner = draft.text.slice(mark.start);
    const words = inner.trim();
    const lead = inner.slice(0, inner.length - inner.trimStart().length);
    const trail = words ? inner.slice(inner.trimEnd().length) : "";
    draft.text =
      draft.text.slice(0, mark.start) +
      lead +
      (words ? mark.open + words + mark.close : "") +
      trail;
  };
  /** Ends the block being written. Marks still open carry on in the next one. */
  const flush = () => {
    if (!draft) return;
    for (const mark of [...marks].reverse()) settle(mark);
    marks = marks.map((mark) => ({ ...mark, start: 0 }));
    draft.text = draft.text
      .split("\n")
      .map((line) => line.trim())
      .join("\n")
      .trim()
      .slice(0, noteLimits.blockText);
    if (draft.text || (draft.type !== "text" && draft.type !== "quote" && draft.type !== "heading"))
      drafts.push(draft);
    draft = null;
  };
  const start = (type = kind): NoteBlockDraft & { text: string } => {
    if (draft) return draft;
    const words = { text: "", indent: depth() };
    draft =
      type === "heading"
        ? { type, level, ...words }
        : type === "quote"
          ? { type, ...words }
          : { type: "text", ...words };
    return draft;
  };
  const write = (words: string) => {
    if (!words.trim() && !draft) return;
    const block = start();
    const joined = /\s$/.test(block.text) || !block.text ? words.trimStart() : words;
    // Keep a mark's own start where its first word begins.
    block.text += joined;
  };

  const token =
    /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>|[^<]+|</g;
  for (let match = token.exec(source); match; match = token.exec(source)) {
    const [all, closing, rawName, rest = ""] = match;
    if (!rawName) {
      if (all.startsWith("<") && all.length > 1) continue;
      write(escapeInline(decode(all.replace(/\s+/g, " "))));
      continue;
    }
    const name = rawName.toLowerCase();
    const ends = closing === "/";
    if (!ends && (skipped.has(name) || name === "pre" || name === "table")) {
      const end = matchingEnd(source, token.lastIndex, name);
      const inner = source.slice(token.lastIndex, end.start);
      if (!/\/\s*$/.test(rest) || name === "pre") token.lastIndex = end.end;
      if (name === "pre") {
        flush();
        const language = /class\s*=\s*["'][^"']*\blang(?:uage)?-([A-Za-z0-9+#._-]{1,30})/.exec(
          rest + inner.slice(0, 300),
        )?.[1];
        drafts.push({
          type: "code",
          language: language ?? "",
          text: decode(inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""))
            .replace(/^\n|\n$/g, "")
            .slice(0, noteLimits.blockText),
          indent: depth(),
        });
      } else if (name === "table") {
        flush();
        table = [];
        for (const row of inner.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/tr>|$)/gi)) {
          const cells = [
            ...(row[1] as string).matchAll(/<t[dh]\b[^>]*>([\s\S]*?)(?=<t[dh]\b|<\/t[dh]>|$)/gi),
          ].map((cell) =>
            htmlToBlocks((cell[1] as string).replace(/<\/?table\b[^>]*>/gi, ""))
              .map((block) => ("text" in block ? block.text : ""))
              .filter(Boolean)
              .join("\n")
              .slice(0, 2000),
          );
          if (cells.length) table.push(cells);
        }
        const width = Math.min(
          table.reduce((most, row) => Math.max(most, row.length), 0),
          noteLimits.tableColumns,
        );
        if (width)
          drafts.push({
            type: "table",
            rows: table
              .slice(0, noteLimits.tableRows)
              .map((row) => Array.from({ length: width }, (_, index) => row[index] ?? "")),
            indent: depth(),
          });
      }
      continue;
    }
    if (/^h[1-6]$/.test(name)) {
      flush();
      kind = ends ? "text" : "heading";
      level = Math.min(Number(name[1]), 3) as 1 | 2 | 3;
    } else if (name === "blockquote") {
      flush();
      kind = ends ? "text" : "quote";
    } else if (name === "ul" || name === "ol") {
      flush();
      if (!ends) levels.push({ tag: name, items: 0 });
      else if (levels.some(({ tag }) => tag === name)) while (levels.pop()?.tag !== name);
    } else if (name === "li") {
      flush();
      kind = "text";
      if (ends) continue;
      const list = levels.findLast(({ tag }) => tag !== "details");
      if (list) list.items = 0;
      draft = { type: list?.tag === "ol" ? "number" : "bullet", text: "", indent: depth() };
      if (list) list.items = 1;
    } else if (name === "input") {
      const { type, checked } = attributes(rest);
      if (type?.toLowerCase() === "checkbox" && draft?.type === "bullet" && !draft.text)
        draft = {
          type: "todo",
          checked: checked !== undefined,
          text: "",
          indent: draft.indent,
        };
    } else if (name === "details") {
      flush();
      if (!ends) levels.push({ tag: name, items: 0 });
      else if (levels.some(({ tag }) => tag === name)) while (levels.pop()?.tag !== name);
    } else if (name === "summary") {
      flush();
      const toggle = levels.at(-1);
      if (ends || toggle?.tag !== "details") continue;
      draft = { type: "toggle", text: "", indent: depth() };
      toggle.items = 1;
    } else if (name === "hr") {
      flush();
      drafts.push({ type: "divider", indent: depth() });
    } else if (name === "br") {
      if (draft) draft.text += "\n";
    } else if (name === "img") {
      const { src = "", alt = "" } = attributes(rest);
      if (/^https?:\/\/\S+$/i.test(src))
        write(`[${escapeInline(alt.replace(/\s+/g, " ") || "Image")}](${linkTarget(src)})`);
    } else if (blocky.has(name)) {
      // A paragraph just inside a list item is that item's words.
      if (draft && !(draft.text || draft.type === "text") && !ends) continue;
      if (kind === "quote" && draft) draft.text = `${draft.text.trimEnd()}\n`;
      else flush();
    } else if (ends) {
      const at = marks.findLastIndex((mark) => mark.tag === name);
      if (at < 0) continue;
      // Marks opened inside this one close with it.
      for (const mark of marks.slice(at).reverse()) settle(mark);
      marks = marks.slice(0, at);
    } else {
      const { href } = name === "a" ? attributes(rest) : {};
      const tag = inlineTags.find((known): known is InlineTag => known === name);
      const mark = marked[name];
      const target = href?.trim();
      const wrap = mark
        ? [mark, mark]
        : tag
          ? [`<${tag}>`, `</${tag}>`]
          : target && isSafeNoteHref(target)
            ? ["[", `](${linkTarget(target)})`]
            : name === "code" || name === "samp"
              ? null
              : undefined;
      if (wrap === null) {
        const end = matchingEnd(source, token.lastIndex, name);
        const code = decode(source.slice(token.lastIndex, end.start).replace(/<[^>]*>/g, ""));
        token.lastIndex = end.end;
        if (code.trim()) write(codeSpan(code.replace(/\s+/g, " ")));
      } else if (wrap && !marks.some(({ open }) => open === wrap[0])) {
        const block = start();
        marks.push({
          tag: name,
          open: wrap[0] as string,
          close: wrap[1] as string,
          start: block.text.length,
        });
      }
    }
  }
  flush();
  return normalizeBlocks(drafts.map((block) => ({ ...block, id: newBlockId() }) as NoteBlock));
}

const linkTarget = (href: string) =>
  href.replaceAll("(", "%28").replaceAll(")", "%29").replaceAll(" ", "%20");

function codeSpan(code: string) {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = "`".repeat(longest + 1);
  return longest ? `${ticks} ${code} ${ticks}` : ticks + code + ticks;
}

/** Where an element that was just opened ends, counting ones of its own kind inside it. */
function matchingEnd(source: string, from: number, name: string) {
  const tag = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
  tag.lastIndex = from;
  let depth = 1;
  for (let match = tag.exec(source); match; match = tag.exec(source)) {
    depth += match[1] ? -1 : 1;
    if (!depth) return { start: match.index, end: tag.lastIndex };
  }
  return { start: source.length, end: source.length };
}

const escapeHtml = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** Inline Markdown as HTML. Every character of the person's words is escaped. */
export function inlineToHtml(source: string): string {
  return parseInline(source)
    .map((span) => {
      let html = escapeHtml(span.text).replaceAll("\n", "<br>");
      if (span.code) html = `<code>${html}</code>`;
      for (const tag of inlineTags) if (span[tag]) html = `<${tag}>${html}</${tag}>`;
      if (span.strike) html = `<s>${html}</s>`;
      if (span.italic) html = `<em>${html}</em>`;
      if (span.bold) html = `<strong>${html}</strong>`;
      return span.href ? `<a href="${escapeHtml(span.href)}">${html}</a>` : html;
    })
    .join("");
}

/** Blocks as clean HTML, without a document around them. */
export function blocksToHtml(
  blocks: readonly NoteBlock[],
  options: { title?: (record: NoteRecordRef) => string | null | undefined } = {},
): string {
  const normal = normalizeBlocks(blocks);
  const out: string[] = [];
  const open: Array<{ indent: number; tag: "ul" | "ol" | "details" }> = [];
  const closeTo = (indent: number, tag?: string) => {
    for (let top = open.at(-1); top; top = open.at(-1)) {
      if (top.indent < indent) return;
      if (top.indent === indent && top.tag === tag && tag !== "details") return;
      out.push(top.tag === "details" ? "</details>" : `</li></${top.tag}>`);
      open.pop();
    }
  };
  for (const block of normal) {
    const list =
      block.type === "number"
        ? "ol"
        : block.type === "bullet" || block.type === "todo"
          ? "ul"
          : null;
    closeTo(block.indent, list ?? undefined);
    if (list) {
      const top = open.at(-1);
      if (top?.indent === block.indent) out.push("</li>");
      else {
        out.push(`<${list}>`);
        open.push({ indent: block.indent, tag: list });
      }
      const box =
        block.type === "todo"
          ? `<input type="checkbox" disabled${block.checked ? " checked" : ""}> `
          : "";
      out.push(`<li>${box}${"text" in block ? inlineToHtml(block.text) : ""}`);
      continue;
    }
    switch (block.type) {
      case "text":
        out.push(`<p>${inlineToHtml(block.text)}</p>`);
        break;
      case "heading":
        out.push(`<h${block.level}>${inlineToHtml(block.text)}</h${block.level}>`);
        break;
      case "quote":
        out.push(`<blockquote>${inlineToHtml(block.text)}</blockquote>`);
        break;
      case "toggle":
        out.push(`<details open><summary>${inlineToHtml(block.text)}</summary>`);
        open.push({ indent: block.indent, tag: "details" });
        break;
      case "divider":
        out.push("<hr>");
        break;
      case "code":
        out.push(
          `<pre><code${block.language ? ` class="language-${escapeHtml(block.language)}"` : ""}>${escapeHtml(block.text)}</code></pre>`,
        );
        break;
      case "table": {
        const [head = [], ...body] = block.rows;
        const row = (cells: readonly string[], tag: string) =>
          `<tr>${cells.map((cell) => `<${tag}>${inlineToHtml(cell)}</${tag}>`).join("")}</tr>`;
        out.push(
          `<table><thead>${row(head, "th")}</thead><tbody>${body.map((cells) => row(cells, "td")).join("")}</tbody></table>`,
        );
        break;
      }
      case "record": {
        const title = options.title?.(block.record) || noteRecordKindLabels[block.record.kind];
        out.push(`<p><a href="${noteRecordHref(block.record)}">${escapeHtml(title)}</a></p>`);
        break;
      }
    }
  }
  closeTo(0);
  return out.join("\n");
}
