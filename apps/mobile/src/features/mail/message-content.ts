import { decodeHTMLStrict } from "entities";
import { Parser } from "htmlparser2";
import { mailTextRuns } from "./message-links";

// The provider's bodyText can contain an HTML-only MIME part. Require an email markup
// element so plain-text comparisons and addresses such as <alex@example.org> survive.
const markup =
  /^\s*(?:<!--|<\?xml\s|<!doctype\s+html\b|<(?:html|head|body|meta|link|title|script|noscript|template|iframe|form|table|tbody|tr|td|div|p|span|a|b|i|em|strong|h[1-6]|ul|ol|li|blockquote|pre|img|style|br|section|article|center|font)\b(?=[\s/>]))|<br\s*\/?>/i;
export const isMailHtml = (source: string) => markup.test(source);
const boundary =
  /^(?:address|article|aside|blockquote|center|div|footer|h[1-6]|header|hr|li|ol|p|pre|section|table|tr|ul)$/;
const omitted =
  /^(?:head|style|script|noscript|template|iframe|object|embed|svg|math|form|audio|video)$/;
const invisible = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all)\b/i;

type Inline = { text: string; bold?: boolean; italic?: boolean; href?: string };
export type MailParagraph = {
  kind: "body" | "heading" | "quote" | "pre";
  runs: Inline[];
};

type Context = Omit<Inline, "text"> & {
  kind: MailParagraph["kind"];
  hidden?: boolean;
  list?: { next: number | null };
};

// Email marketers pad preheaders with alternating spaces and zero-width characters. Only
// remove a repeated padding run; a single joiner inside a word or emoji carries meaning.
const preheaderPadding = /(?:[\u200b\u200c\u2060\ufeff\u00ad][\t \u00a0\u2007\u202f]*){3,}/gu;
// Match only familiar email element selectors (optionally qualified by a class/id).
// Validate the declarations separately so ordinary prose containing braces survives.
const newsletterStyle =
  /(^|[^\w.#-])(?:html|body|table|tbody|tr|td|th|p|a|span|img|div|h[1-6])(?:[.#][\w-]+)?(?:\s*,\s*(?:html|body|table|tbody|tr|td|th|p|a|span|img|div|h[1-6])(?:[.#][\w-]+)?){0,12}\s*\{([^{}]{1,1500})\}/gi;
const presentationDeclaration =
  /^(?:font(?:-[a-z-]+)?|line-height|color|background(?:-[a-z-]+)?|border(?:-[a-z-]+)?|text-[a-z-]+|mso-[a-z-]+|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|display|width|height|vertical-align)\s*:\s*[^{};]+$/i;
const divider = /^\s*[-=_]{8,}\s*$/;
const bodyParagraph = (text: string): MailParagraph => ({ kind: "body", runs: mailTextRuns(text) });

function plainParagraphs(source: string): MailParagraph[] {
  const decoded = decodeHTMLStrict(source);
  const cleaned = decoded.replace(preheaderPadding, " ");
  const text = cleaned.trim();
  if (!text) return [];
  const ruledLines = text.split(/\r?\n/).filter((line) => divider.test(line));
  if ((decoded === cleaned && ruledLines.length < 2) || text.includes("```"))
    return [bodyParagraph(text)];

  const withoutStyle = text.replace(
    newsletterStyle,
    (rule: string, prefix: string, body: string) => {
      const declarations = body
        .split(";")
        .map((value) => value.trim())
        .filter(Boolean);
      return declarations.length &&
        declarations.every((value) => presentationDeclaration.test(value))
        ? prefix
        : rule;
    },
  );
  if (withoutStyle === text && !ruledLines.length) return [bodyParagraph(text)];
  const lines = withoutStyle.split(/\r?\n/);

  // The plain MIME alternative of a formatted newsletter often wraps even short headings
  // mid-sentence and frames them with ASCII rules. Preserve blank-line paragraph boundaries.
  const result: MailParagraph[] = [];
  let group: string[] = [];
  let followsRule = false;
  function finish(beforeRule: boolean) {
    if (group.length) {
      const paragraph = bodyParagraph(group.join(" "));
      if (followsRule && beforeRule) paragraph.kind = "heading";
      result.push(paragraph);
      followsRule = false;
      group = [];
    }
  }
  for (const line of lines) {
    const trimmed = line.trim();
    if (divider.test(line)) {
      finish(true);
      followsRule = true;
    } else if (!trimmed) finish(false);
    else if (/^(?:[-*•] |\d+[.)] |>|https?:\/\/)/.test(trimmed)) {
      finish(false);
      result.push(bodyParagraph(trimmed));
    } else {
      // Receipt fields start new lines; wrapped continuations belong to the same field.
      if (/^[\p{L}][\p{L} -]{0,30}:\s+\S/u.test(trimmed)) finish(false);
      group.push(trimmed.replace(/[ \t]{2,}/g, " "));
    }
  }
  finish(false);
  return result;
}

/** What a link in an email may open: a website, or a message to an address. */
function safeLink(value: string | undefined) {
  if (!value || !/^(?:https?:\/\/|mailto:)/i.test(value)) return undefined;
  try {
    return new URL(value).href;
  } catch {
    return undefined;
  }
}

/** Project visible email into native paragraphs. No sender HTML, styling or resources are mounted. */
export function mailParagraphs(source: string, html = false): MailParagraph[] {
  if (!html && !isMailHtml(source)) {
    return plainParagraphs(source);
  }
  const paragraphs: MailParagraph[] = [];
  const root: Context = { kind: "body" };
  const stack: Context[] = [];
  const current = () => stack.at(-1) ?? root;
  let runs: Inline[] = [];
  let kind: MailParagraph["kind"] = "body";

  function flush() {
    for (const run of runs) run.text = run.text.replace(preheaderPadding, " ");
    if (runs.some((run) => run.text.trim())) {
      if (kind !== "pre") {
        const first = runs[0];
        const last = runs.at(-1);
        if (first) first.text = first.text.trimStart();
        if (last) last.text = last.text.trimEnd();
      }
      paragraphs.push({ kind, runs });
    }
    runs = [];
  }

  function append(text: string, state: Context) {
    if (!text || state.hidden) return;
    kind = state.kind;
    const last = runs.at(-1);
    if (
      last &&
      last.bold === state.bold &&
      last.italic === state.italic &&
      last.href === state.href
    )
      last.text += text;
    else runs.push({ text, bold: state.bold, italic: state.italic, href: state.href });
  }

  new Parser({
    onopentag(tag, attrs) {
      const state = { ...current() };
      stack.push(state);
      state.hidden ||= omitted.test(tag) || "hidden" in attrs || invisible.test(attrs.style ?? "");
      if (state.hidden) return;
      if (boundary.test(tag)) flush();
      if (/^h[1-6]$/.test(tag)) state.kind = "heading";
      if (tag === "blockquote") state.kind = "quote";
      if (tag === "pre") state.kind = "pre";
      if (tag === "ol" || tag === "ul")
        state.list = { next: tag === "ol" ? Number.parseInt(attrs.start ?? "1", 10) || 1 : null };
      if (tag === "li") append(state.list?.next != null ? `${state.list.next++}. ` : "• ", state);
      if (tag === "b" || tag === "strong" || tag === "th") state.bold = true;
      if (tag === "i" || tag === "em") state.italic = true;
      if (tag === "a") state.href = safeLink(attrs.href);
      if (tag === "br") append("\n", state);
      if (tag === "img" && attrs.alt?.trim()) append(attrs.alt.trim(), state);
    },
    ontext(value) {
      const state = current();
      append(state.kind === "pre" ? value : value.replace(/[\t\r\n ]+/g, " "), state);
    },
    onclosetag(tag) {
      const state = stack.pop();
      if (!state || state.hidden) return;
      if (tag === "td" || tag === "th") append("  ", state);
      if (boundary.test(tag)) flush();
    },
  }).end(source);
  flush();
  return paragraphs;
}

const tiny = (value: string | undefined) => !!value && /^\s*[01](?:px)?\s*$/i.test(value);

/** Whether HTML shows anything: words, or a picture that is not a one-pixel tracker. */
function showsSomething(html: string) {
  if (mailParagraphs(html, true).length) return true;
  // A stylesheet can draw the picture; without laying it out, the email is kept as it is.
  let pictured = /<style\b[\s\S]*?background[^;{}]*\burl\(/i.test(html);
  new Parser({
    onopentag(tag, attrs) {
      if (tag === "img" && attrs.src && !tiny(attrs.width) && !tiny(attrs.height)) pictured = true;
      if (attrs.background || /\burl\(/i.test(attrs.style ?? "")) pictured = true;
    },
  }).end(html);
  return pictured;
}

/**
 * Which version of an email to show: its HTML, its plain text when the HTML is empty, or neither
 * when there is nothing to read, such as a file sent with no message.
 */
export function readableMail(source: string, html?: string): "html" | "text" | "blank" {
  if (html && showsSomething(html)) return "html";
  if (isMailHtml(source) ? showsSomething(source) : mailParagraphs(source).length) return "text";
  return "blank";
}

export function decodeMailPreview(source: string) {
  return mailParagraphs(source)
    .map(({ runs }) => runs.map(({ text }) => text).join(""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
