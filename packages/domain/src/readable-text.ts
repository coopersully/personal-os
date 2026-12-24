const htmlEntities: Record<string, string> = {
  amp: "&",
  apos: "'",
  bull: "•",
  copy: "©",
  gt: ">",
  hellip: "…",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  middot: "·",
  nbsp: " ",
  ndash: "–",
  quot: '"',
  rdquo: "”",
  reg: "®",
  rsquo: "’",
  shy: "",
  trade: "™",
  zwj: "",
  zwnj: "",
};

function safeCodePoint(value: number, fallback: string): string {
  return Number.isInteger(value) && value > 0 && value <= 0x10ffff
    ? String.fromCodePoint(value)
    : fallback;
}

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith("#x")) return safeCodePoint(Number.parseInt(lower.slice(2), 16), entity);
    if (lower.startsWith("#")) return safeCodePoint(Number.parseInt(lower.slice(1), 10), entity);
    return htmlEntities[lower] ?? entity;
  });
}

/** Readable text from an HTML document or fragment: tags gone, breaks kept, entities decoded. */
export function htmlToPlainText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const markup =
  /<\/?(?:a|b|br|div|em|font|h[1-6]|hr|html|i|img|li|ol|p|span|strong|table|u|ul)\b[^>]*>/i;

/**
 * Text a provider stored, made readable. A calendar's notes and a mail preview may be plain text,
 * HTML or plain text with leftover entities; text without markup keeps its own spacing.
 */
export function readableText(value: string): string {
  if (markup.test(value)) return htmlToPlainText(value);
  // Preview padding: soft hyphens and zero-width characters that only push other text out of view.
  return decodeEntities(value)
    .replace(/\u034f|[\u00ad\u200b\u2060\ufeff]/g, "")
    .trim();
}
