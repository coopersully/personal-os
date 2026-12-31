import {
  escapeInline,
  type InlineSpan,
  type InlineStyle,
  inlineTags,
  parseInline,
} from "./inline.js";

type Mark = Exclude<keyof InlineStyle, "code">;
type Hands = { bold: string; italic: string };
/** Written outside in when two marks cover the same words. */
const order: readonly Mark[] = ["href", ...inlineTags, "bold", "strike", "italic"];
const same = (a: InlineStyle, b: InlineStyle) =>
  !!a.code === !!b.code && order.every((mark) => (a[mark] ?? false) === (b[mark] ?? false));

/** Neighbors that look the same are one span, and a written-out address is a link. */
function tidy(spans: readonly InlineSpan[]): InlineSpan[] {
  const found = spans.flatMap((span) => {
    const { text, ...style } = span;
    return style.href || style.code ? [span] : parseInline(escapeInline(text), style);
  });
  const joined: InlineSpan[] = [];
  for (const span of found) {
    const last = joined.at(-1);
    if (last && same(last, span))
      joined[joined.length - 1] = { ...last, text: last.text + span.text };
    else if (span.text) joined.push(span);
  }
  return joined;
}
/** Bold can't start or end with a space in Markdown, and nobody sees a bold space. */
function tight(spans: readonly InlineSpan[]): InlineSpan[] {
  return tidy(
    spans.flatMap(({ text, ...style }, index) => {
      const { bold: _b, italic: _i, strike: _s, ...plain } = style;
      if (style.code || !(style.bold || style.italic || style.strike)) return [{ ...style, text }];
      const goesOn = (other: InlineSpan | undefined) =>
        !!other && (["bold", "italic", "strike"] as const).every((m) => !style[m] || other[m]);
      const [, before = "", words = "", after = ""] = /^(\s*)(.*?)(\s*)$/su.exec(text) ?? [];
      return [
        { ...(goesOn(spans[index - 1]) ? style : plain), text: before },
        { ...style, text: words },
        { ...(goesOn(spans[index + 1]) ? style : plain), text: after },
      ].filter((span) => span.text);
    }),
  );
}
function code(words: string) {
  const longest = Math.max(0, ...[...words.matchAll(/`+/g)].map(([run]) => run.length));
  const ticks = "`".repeat(longest + 1);
  return /^`|`$|^ .*[^ ].* $/s.test(words) ? `${ticks} ${words} ${ticks}` : ticks + words + ticks;
}
function wrap(mark: Mark, inner: string, span: InlineSpan, hands: Hands, words: string) {
  if (mark === "bold" || mark === "italic") return hands[mark] + inner + hands[mark];
  if (mark === "strike") return `~~${inner}~~`;
  if (mark !== "href") return `<${mark}>${inner}</${mark}>`;
  const href = span.href as string;
  if (words !== href) return `[${inner}](${href})`;
  // An address is its own words. A record without words shows what it is called.
  return href.startsWith("nohmi:") ? `[](${href})` : /^https?:/i.test(href) ? href : `<${href}>`;
}
function write(
  spans: readonly InlineSpan[],
  hands: Hands,
  words: (text: string) => string,
  open: ReadonlySet<Mark> = new Set(),
): string {
  let out = "";
  for (let at = 0; at < spans.length; ) {
    const span = spans[at] as InlineSpan;
    const run = (mark: Mark) => {
      let end = at;
      while (spans[end] && spans[end]?.[mark] === span[mark]) end += 1;
      return end;
    };
    const [outer] = order
      .filter((mark) => span[mark] && !open.has(mark))
      .map((mark) => ({ mark, end: run(mark) }))
      .sort((a, b) => b.end - a.end);
    if (!outer) {
      out += span.code ? code(span.text) : words(span.text);
      at += 1;
      continue;
    }
    const inside = spans.slice(at, outer.end);
    out += wrap(
      outer.mark,
      write(inside, hands, words, new Set([...open, outer.mark])),
      span,
      hands,
      inside.map(({ text }) => text).join(""),
    );
    at = outer.end;
  }
  return out;
}
const hands: readonly Hands[] = [
  { bold: "**", italic: "*" },
  { bold: "**", italic: "_" },
  { bold: "__", italic: "*" },
];
const equal = (a: readonly InlineSpan[], b: readonly InlineSpan[]) =>
  a.length === b.length &&
  a.every((span, index) => {
    const other = b[index] as InlineSpan;
    return span.text === other.text && same(span, other);
  });

/**
 * Styled pieces as inline Markdown: what {@link parseInline} reads back as the same pieces. It is
 * read back before it is returned, so words are never changed by the marks around them. Where
 * Markdown can't say it, the words are kept and the marks that got in the way are left out.
 */
export function writeInline(pieces: readonly InlineSpan[]): string {
  const spans = tight(tidy(pieces));
  const plain = (text: string) => text;
  for (const words of [plain, escapeInline])
    for (const pair of hands) {
      const written = write(spans, pair, words);
      if (equal(tidy(parseInline(written)), spans)) return written;
    }
  if (spans.some(({ italic }) => italic))
    return writeInline(spans.map(({ italic: _i, ...span }) => span));
  if (spans.some(({ bold, strike }) => bold || strike))
    return writeInline(spans.map(({ bold: _b, strike: _s, ...span }) => span));
  return write(spans, hands[0] as Hands, escapeInline);
}
