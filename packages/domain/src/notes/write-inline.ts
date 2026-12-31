import {
  escapeInline,
  type InlineSpan,
  type InlineStyle,
  inlineAddress,
  inlineTags,
  parseInline,
} from "./inline.js";

type Mark = Exclude<keyof InlineStyle, "code">;
/** `bare` writes an address as itself. In angle brackets it ends where it should, whatever follows. */
type Hands = { bold: string; italic: string; bare: boolean };
/** Written outside in when two marks cover the same words. */
const order: readonly Mark[] = ["href", ...inlineTags, "bold", "strike", "italic"];
const same = (a: InlineStyle, b: InlineStyle) =>
  !!a.code === !!b.code && order.every((mark) => (a[mark] ?? false) === (b[mark] ?? false));

/** Words with the addresses written out in them as links, the way they are read back. */
function withAddresses(text: string, style: InlineStyle): InlineSpan[] {
  const spans: InlineSpan[] = [];
  let from = 0;
  for (const { index } of text.matchAll(/(?<![\p{L}\p{N}])https?:\/\//giu)) {
    if (index < from) continue;
    const href = inlineAddress.exec(text.slice(index, index + 2100))?.[0];
    if (!href) continue;
    spans.push({ ...style, text: text.slice(from, index) }, { ...style, text: href, href });
    from = index + href.length;
  }
  return [...spans, { ...style, text: text.slice(from) }].filter((span) => span.text);
}
/** Neighbors that look the same are one span, and a written-out address is a link. */
function tidy(spans: readonly InlineSpan[]): InlineSpan[] {
  const found = spans.flatMap((span) => {
    const { text, ...style } = span;
    return style.href || style.code ? [span] : withAddresses(text, style);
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
  if (href.startsWith("nohmi:")) return `[](${href})`;
  if (hands.bare && /^https?:/i.test(href)) return href;
  return /^(?:https?|mailto):/i.test(href) ? `<${href}>` : `[${inner}](${href})`;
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
    const wrapped = wrap(
      outer.mark,
      write(inside, hands, words, new Set([...open, outer.mark])),
      span,
      hands,
      inside.map(({ text }) => text).join(""),
    );
    // Before a bracket it would ask for a picture.
    if (wrapped.startsWith("[") && out.endsWith("!")) out = `${out.slice(0, -1)}\\!`;
    out += wrapped;
    at = outer.end;
  }
  return out;
}
const hands: readonly Hands[] = [true, false].flatMap((bare) => [
  { bold: "**", italic: "*", bare },
  { bold: "**", italic: "_", bare },
  { bold: "__", italic: "*", bare },
]);
/** What is given up, first to last, when Markdown can't say all of it around these words. */
const givenUp: readonly (readonly (keyof InlineStyle)[])[] = [
  ["italic"],
  ["bold", "strike"],
  inlineTags,
  ["code"],
  ["href"],
];
/** Every sign written as itself, which always reads back as the same words. */
const literal = (text: string) => text.replace(/[!-/:-@[-`{-~]/g, "\\$&");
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
  const marks = givenUp.find((names) => spans.some((span) => names.some((name) => span[name])));
  if (!marks) return literal(spans.map(({ text }) => text).join(""));
  return writeInline(
    spans.map((span) => {
      const rest = { ...span };
      for (const name of marks) delete rest[name];
      return rest;
    }),
  );
}
