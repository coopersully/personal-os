/** The inline Markdown inside a block, and the few HTML tags Markdown has no mark for. */
export const inlineTags = ["u", "mark", "kbd", "sub", "sup"] as const;
export type InlineTag = (typeof inlineTags)[number];
export type InlineStyle = {
  bold?: true;
  italic?: true;
  strike?: true;
  code?: true;
  href?: string;
} & { [tag in InlineTag]?: true };
export type InlineSpan = InlineStyle & { text: string };

/** Links a page may open. Anything else, `javascript:` above all, stays words. */
export const isSafeNoteHref = (href: string) =>
  /^(?:https?:\/\/|mailto:|tel:|nohmi:)\S+$/i.test(href);

const marks = [
  ["**", "bold"],
  ["__", "bold"],
  ["~~", "strike"],
  ["*", "italic"],
  ["_", "italic"],
] as const;
/** A written-out address, from its first letter. Points and marks at its end belong to the sentence. */
export const inlineAddress = /^https?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"*_~]/i;
const escapable = /[!-/:-@[-`{-~]/;
const word = /[\p{L}\p{N}]/u;
const deepest = 12;

/** The end of a code span opened at `at`, or -1. */
function codeEnd(source: string, at: number) {
  const ticks = /^`+/.exec(source.slice(at, at + 20))?.[0] ?? "`";
  let end = source.indexOf(ticks, at + ticks.length);
  // A longer run of backticks inside is content.
  while (end >= 0 && source[end + ticks.length] === "`") {
    let next = end;
    while (source[next] === "`") next += 1;
    end = source.indexOf(ticks, next);
  }
  return { ticks, end };
}

/** Finds `closer` after `from`, stepping over escapes and code spans. */
function findCloser(source: string, from: number, closer: string, tight: boolean) {
  for (let at = from; at < source.length; at += 1) {
    if (source[at] === "\\") {
      at += 1;
      continue;
    }
    if (source[at] === "`") {
      const { ticks, end } = codeEnd(source, at);
      at = end < 0 ? at + ticks.length - 1 : end + ticks.length - 1;
      continue;
    }
    if (!source.startsWith(closer, at)) continue;
    if (!tight) return at;
    const single = closer.length === 1;
    // One star inside a double star belongs to the inner bold.
    if (single && source[at + 1] === closer) {
      at += 1;
      continue;
    }
    // Of three stars that close together, the first closes the italic inside.
    if (!single && source[at + 2] === closer[0]) at += 1;
    const before = source[at - 1] ?? " ";
    const after = source[at + closer.length] ?? " ";
    if (at > from && !/\s/.test(before) && !(closer[0] === "_" && word.test(after))) return at;
  }
  return -1;
}

/** Splits inline Markdown into styled pieces. Marks that never close are ordinary characters. */
export function parseInline(source: string, style: InlineStyle = {}, depth = 0): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const unclosed = new Set<string>();
  let words = "";
  const flush = () => {
    if (words) spans.push({ ...style, text: words });
    words = "";
  };
  const nest = (inner: string, more: InlineStyle) => {
    flush();
    spans.push(...parseInline(inner, { ...style, ...more }, depth + 1));
  };
  for (let at = 0; at < source.length; ) {
    const char = source[at] as string;
    if (char === "\\" && escapable.test(source[at + 1] ?? "")) {
      words += source[at + 1];
      at += 2;
      continue;
    }
    if (char === "`") {
      const { ticks, end } = codeEnd(source, at);
      if (end >= 0) {
        flush();
        const inner = source.slice(at + ticks.length, end);
        // One space each side lets code start or end with a backtick.
        const code = /^ .*[^ ].* $/s.test(inner) ? inner.slice(1, -1) : inner;
        spans.push({ ...style, code: true, text: code });
        at = end + ticks.length;
      } else {
        words += ticks;
        at += ticks.length;
      }
      continue;
    }
    if (depth < deepest) {
      const mark = marks.find(([open]) => source.startsWith(open, at));
      if (mark) {
        const [open, kind] = mark;
        const start = at + open.length;
        const opens =
          !unclosed.has(open) &&
          !/\s/.test(source[start] ?? " ") &&
          !(open[0] === "_" && word.test(source[at - 1] ?? " "));
        const end = opens ? findCloser(source, start, open, true) : -1;
        if (end >= 0) {
          nest(source.slice(start, end), { [kind]: true });
          at = end + open.length;
          continue;
        }
        if (opens) unclosed.add(open);
        words += open;
        at = start;
        continue;
      }
      const image = char === "!" && source[at + 1] === "[";
      if ((char === "[" || image) && !style.href && !unclosed.has("[")) {
        const start = at + (image ? 2 : 1);
        const end = findCloser(source, start, "](", false);
        if (end < 0) unclosed.add("[");
        const close = end < 0 ? -1 : source.indexOf(")", end + 2);
        const href = close < 0 ? "" : source.slice(end + 2, close).replace(/\s+"[^"]*"$/, "");
        if (isSafeNoteHref(href)) {
          nest(source.slice(start, end) || href, { href });
          at = close + 1;
          continue;
        }
      }
      if (char === "<") {
        const lineBreak = /^<br\s*\/?>/i.exec(source.slice(at, at + 8));
        if (lineBreak) {
          words += "\n";
          at += lineBreak[0].length;
          continue;
        }
        const tag = inlineTags.find((name) => source.startsWith(`<${name}>`, at));
        if (tag && !unclosed.has(tag)) {
          const start = at + tag.length + 2;
          const end = findCloser(source, start, `</${tag}>`, false);
          if (end >= 0) {
            nest(source.slice(start, end), { [tag]: true });
            at = end + tag.length + 3;
            continue;
          }
          unclosed.add(tag);
        }
        const auto = /^<((?:https?:\/\/|mailto:)[^\s>]+)>/i.exec(source.slice(at, at + 2100));
        if (auto && !style.href) {
          flush();
          spans.push({ ...style, href: auto[1] as string, text: auto[1] as string });
          at += auto[0].length;
          continue;
        }
      }
      if ((char === "h" || char === "H") && !style.href && !word.test(source[at - 1] ?? " ")) {
        const url = inlineAddress.exec(source.slice(at, at + 2100))?.[0];
        if (url) {
          flush();
          spans.push({ ...style, href: url, text: url });
          at += url.length;
          continue;
        }
      }
    }
    words += char;
    at += 1;
  }
  flush();
  return spans;
}

/** The words without their marks, for titles, previews and screen readers. */
export const plainInline = (source: string) =>
  parseInline(source)
    .map((span) => span.text)
    .join("");

/** Makes plain words mean themselves in Markdown. */
export const escapeInline = (words: string) =>
  words.replace(/[\\`*_[\]<]|~~/g, (found) => (found === "~~" ? "\\~\\~" : `\\${found}`));
