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
} from "./blocks.js";
import { fitBlocks } from "./fit.js";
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
      const half = code >= 0xd800 && code <= 0xdfff;
      return code > 0 && code <= 0x10ffff && !half ? String.fromCodePoint(code) : "";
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

type Piece = { words: string } | { name: string; closing: boolean; rest: string };
/**
 * Reads markup one piece at a time. Broken markup is never searched to its end more than once for
 * the same thing, so a page made to be slow is read as fast as any other.
 */
function markup(source: string) {
  let at = 0;
  /** Off once a quote is found that never closes. From there quotes mean nothing. */
  let quotes = true;
  /** On once no tag can end any more. What is left is words. */
  let ended = false;
  const after = (mark: string, from: number) => {
    const end = source.indexOf(mark, from);
    return end < 0 ? source.length : end + mark.length;
  };
  const tagEnd = (from: number) => {
    if (quotes) {
      let quote = "";
      for (let index = from; index < source.length; index += 1) {
        const char = source[index] as string;
        if (quote) quote = char === quote ? "" : quote;
        else if (char === ">") return index;
        else if (char === '"' || char === "'") quote = char;
      }
      quotes = false;
    }
    return source.indexOf(">", from);
  };
  const opening = /<(?:(\/?)([a-zA-Z][\w:-]*)|[!?])/y;
  return {
    get at() {
      return at;
    },
    skipTo(index: number) {
      at = index;
    },
    next(): Piece | null {
      while (at < source.length) {
        const from = at;
        const open = ended ? -1 : source.indexOf("<", at);
        if (open !== at) {
          at = open < 0 ? source.length : open;
          return { words: source.slice(from, at) };
        }
        if (source.startsWith("<!--", at)) at = after("-->", at + 4);
        else if (source.startsWith("<![CDATA[", at)) at = after("]]>", at + 9);
        else {
          opening.lastIndex = at;
          const tag = opening.exec(source);
          if (!tag) {
            at += 1;
            return { words: "<" };
          }
          const start = opening.lastIndex;
          const end = tagEnd(start);
          if (end < 0) {
            ended = true;
            continue;
          }
          at = end + 1;
          if (tag[2])
            return {
              name: tag[2].toLowerCase(),
              closing: tag[1] === "/",
              rest: source.slice(start, end),
            };
        }
      }
      return null;
    },
  };
}

const withoutTags = (source: string) => {
  const reader = markup(source);
  let words = "";
  for (let piece = reader.next(); piece; piece = reader.next())
    if ("words" in piece) words += piece.words;
  return words;
};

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

  // Deeper than this nothing is told apart, and a thousand lists in each other stay quick.
  const enter = (tag: string) => {
    if (levels.length < 50) levels.push({ tag, items: 0 });
  };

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
      .trim();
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
    if (draft && draft.text.length > noteLimits.blockText) flush();
    const block = start();
    const joined = /\s/.test(block.text.at(-1) ?? "") || !block.text ? words.trimStart() : words;
    // Keep a mark's own start where its first word begins.
    block.text += joined;
  };

  const reader = markup(source);
  for (let piece = reader.next(); piece; piece = reader.next()) {
    if ("words" in piece) {
      write(escapeInline(decode(piece.words.replace(/\s+/g, " "))));
      continue;
    }
    const { name, closing: ends, rest } = piece;
    if (!ends && (skipped.has(name) || name === "pre" || name === "table")) {
      // An element that closes itself holds nothing.
      if (rest.endsWith("/") && name !== "pre") continue;
      const end = matchingEnd(source, reader.at, name);
      const inner = source.slice(reader.at, end.start);
      reader.skipTo(end.end);
      if (name === "pre") {
        flush();
        const language = /class\s*=\s*["'][^"']*\blang(?:uage)?-([A-Za-z0-9+#._-]{1,30})/.exec(
          rest + inner.slice(0, 300),
        )?.[1];
        drafts.push({
          type: "code",
          language: language ?? "",
          text: decode(withoutTags(inner.replace(/<br\s*\/?>/gi, "\n"))).replace(/^\n|\n$/g, ""),
          indent: depth(),
        });
      } else if (name === "table") {
        flush();
        table = [];
        for (const row of inner.matchAll(/<tr\b[^<>]*>([\s\S]*?)(?=<tr\b|<\/tr>|$)/gi)) {
          const cells = [
            ...(row[1] as string).matchAll(/<t[dh]\b[^<>]*>([\s\S]*?)(?=<t[dh]\b|<\/t[dh]>|$)/gi),
          ].map((cell) =>
            htmlToBlocks((cell[1] as string).replace(/<\/?table\b[^<>]*>/gi, ""))
              .map((block) => ("text" in block ? block.text : ""))
              .filter(Boolean)
              .join("\n"),
          );
          if (cells.length) table.push(cells);
        }
        const width = table.reduce((most, row) => Math.max(most, row.length), 0);
        if (width)
          drafts.push({
            type: "table",
            rows: table.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? "")),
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
      if (!ends) enter(name);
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
      if (!ends) enter(name);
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
      const { src = "", alt = "", "data-file": file = "" } = attributes(rest);
      const image = parseNoteImageHref(file);
      if (image) {
        flush();
        const caption = alt.replace(/\s+/g, " ").trim().slice(0, noteLimits.imageText);
        drafts.push({ type: "image", ...image, caption, indent: depth() });
      } else if (/^https?:\/\/\S+$/i.test(src))
        write(`[${escapeInline(alt.replace(/\s+/g, " ") || "Image")}](${linkTarget(src)})`);
    } else if (name === "p" && !ends && attributes(rest)["data-record"] !== undefined) {
      // A record on its own line, as nohmi writes it. Everything up to the end of the line is its name.
      const { "data-record": address = "", "data-view": view } = attributes(rest);
      const record = parseNoteRecordHref(address);
      if (!record) continue;
      flush();
      const end = matchingEnd(source, reader.at, name);
      reader.skipTo(end.end);
      const show = record.kind === "page" && view && /^[A-Za-z0-9_-]{1,40}$/.test(view) && view;
      drafts.push({ type: "record", record, indent: depth(), ...(show && { show }) });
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
        const end = matchingEnd(source, reader.at, name);
        const code = decode(withoutTags(source.slice(reader.at, end.start)));
        reader.skipTo(end.end);
        if (code.trim()) write(codeSpan(code.replace(/\s+/g, " ")));
      } else if (wrap && marks.length < 20 && !marks.some(({ open }) => open === wrap[0])) {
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
  return normalizeBlocks(
    fitBlocks(drafts).map((block) => ({ ...block, id: newBlockId() }) as NoteBlock),
  );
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
  const tag = new RegExp(`<(/?)${name}\\b`, "gi");
  tag.lastIndex = from;
  let depth = 1;
  for (let match = tag.exec(source); match; match = tag.exec(source)) {
    const end = source.indexOf(">", tag.lastIndex);
    if (end < 0) break;
    tag.lastIndex = end + 1;
    if (match[1]) depth -= 1;
    else if (source[end - 1] !== "/") depth += 1;
    if (!depth) return { start: match.index, end: end + 1 };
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
      case "image":
        // The picture itself is not in the document, so its words stand in for it.
        out.push(
          `<p><img data-file="${noteImageHref(block)}" alt="${escapeHtml(block.caption)}" width="${block.width}" height="${block.height}"></p>`,
        );
        break;
      case "record": {
        const title = options.title?.(block.record) || noteRecordKindLabels[block.record.kind];
        const href = noteRecordHref(block.record);
        const view = block.show ? ` data-view="${escapeHtml(block.show)}"` : "";
        out.push(`<p data-record="${href}"${view}><a href="${href}">${escapeHtml(title)}</a></p>`);
        break;
      }
    }
  }
  closeTo(0);
  return out.join("\n");
}
