import {
  hasBlockText,
  type NoteBlock,
  type NoteRecordRef,
  noteRecordHref,
  parseNoteRecordHref,
} from "./blocks.js";
import { type InlineSpan, parseInline } from "./inline.js";
import { writeInline } from "./write-inline.js";

/** Where a page speaks of something: the words themselves, and the sentence around them. */
export type NotePlace = { block: string; before: string; words: string; after: string };

export const notePlacesShown = 3;
const around = 110;
/** A title this short is in the middle of too many sentences to mean the page. */
const shortestTitle = 3;
const letter = /[\p{L}\p{N}]/u;

/** The sentence around some words, cut to a line or two. */
function sentence(all: string, from: number, to: number) {
  const ends = [...all.slice(0, from).matchAll(/[.!?…]\s+|\n+/g)].at(-1);
  const start = ends ? ends.index + ends[0].length : 0;
  const stop = /[.!?…](?=\s|$)|\n/.exec(all.slice(to));
  const end = stop ? to + stop.index + (stop[0] === "\n" ? 0 : 1) : all.length;
  let before = all.slice(start, from);
  let after = all.slice(to, end);
  if (before.length > around) before = `…${before.slice(-around).replace(/^\S*\s/, "")}`;
  if (after.length > around) after = `${after.slice(0, around).replace(/\s\S*$/, "")}…`;
  return { before: before.trimStart(), after: after.trimEnd() };
}
/** Every run of words on a page, with the line it is in. */
function* runs(blocks: readonly NoteBlock[]) {
  for (const block of blocks)
    if (block.type === "table")
      for (const source of block.rows.flat()) yield { block: block.id, source };
    else if (hasBlockText(block) && block.type !== "code")
      yield { block: block.id, source: block.text };
}
type Titles = (ref: NoteRecordRef) => string;
/** What a link to a record without words of its own shows. */
const said = ({ text, href }: InlineSpan, titles: Titles) => {
  const ref = href === text ? parseNoteRecordHref(text) : null;
  return ref ? titles(ref) : text;
};
const joined = (spans: readonly string[]) => spans.join("");
/** A line in plain words. A link to a record without words of its own is called what `titles` says. */
export const namedInline = (source: string, titles: Titles) =>
  joined(parseInline(source).map((span) => said(span, titles)));

/** Where a page links to a record, in the order it is read. A record on its own line has no sentence. */
export function noteLinkPlaces(
  blocks: readonly NoteBlock[],
  target: NoteRecordRef,
  titles: Titles = () => "Untitled",
  most = notePlacesShown,
): NotePlace[] {
  const wanted = noteRecordHref(target);
  const found: NotePlace[] = [];
  const here = (span: InlineSpan | undefined) => span?.href?.toLowerCase() === wanted;
  for (const { block, source } of runs(blocks)) {
    if (found.length >= most) break;
    // Most lines of a long page say nothing about it, and reading each one adds up.
    if (!source.toLowerCase().includes(target.id)) continue;
    const spans = parseInline(source);
    if (!spans.some(here)) continue;
    const words = spans.map((span) => said(span, titles));
    for (let at = 0; at < spans.length && found.length < most; at += 1) {
      if (!here(spans[at])) continue;
      const from = at;
      // A link with a bold word in it is still one link.
      while (here(spans[at + 1])) at += 1;
      const start = joined(words.slice(0, from)).length;
      const link = joined(words.slice(from, at + 1));
      const all = joined(words);
      found.push({ block, words: link, ...sentence(all, start, start + link.length) });
    }
  }
  return found;
}

/** Where `title` stands as whole words in a run, outside links and code. */
function* named(spans: readonly InlineSpan[], title: string) {
  const all = joined(spans.map(({ text }) => text));
  const low = all.toLowerCase();
  const wanted = title.toLowerCase();
  // Some letters change length in lower case, and then places would not line up.
  if (low.length !== all.length) return;
  for (let from = low.indexOf(wanted); from >= 0; from = low.indexOf(wanted, from + 1)) {
    const to = from + wanted.length;
    if (letter.test(all[from - 1] ?? " ") || letter.test(all[to] ?? " ")) continue;
    let at = 0;
    const free = spans.every(({ text, href, code }) => {
      const start = at;
      at += text.length;
      return !(start < to && at > from && (href || code));
    });
    if (free) yield { from, to, all };
  }
}
/** Whether a title says enough to look for it on other pages. */
export const isNoteNameable = (title: string) => title.trim().length >= shortestTitle;

/** Where a page writes another page's title without linking it. */
export function noteMentionPlaces(
  blocks: readonly NoteBlock[],
  title: string,
  titles: Titles = () => "Untitled",
  most = notePlacesShown,
): NotePlace[] {
  const found: NotePlace[] = [];
  if (!isNoteNameable(title)) return found;
  for (const { block, source } of runs(blocks)) {
    const spans = parseInline(source);
    if (named(spans, title.trim()).next().done) continue;
    const shown = spans.map((span) => ({ ...span, text: said(span, titles) }));
    for (const { from, to, all } of named(shown, title.trim())) {
      found.push({ block, words: all.slice(from, to), ...sentence(all, from, to) });
      if (found.length >= most) return found;
    }
  }
  return found;
}

/**
 * Links the first mention of `title` on a page, keeping its words and their marks. Null when the
 * page does not mention it any more.
 */
export function linkNoteMention(
  blocks: readonly NoteBlock[],
  title: string,
  target: NoteRecordRef,
): NoteBlock[] | null {
  const href = noteRecordHref(target);
  const link = (source: string): string | null => {
    const spans = parseInline(source);
    const [place] = named(spans, title.trim());
    if (!place) return null;
    let at = 0;
    return writeInline(
      spans.flatMap((span) => {
        const start = at;
        at += span.text.length;
        const cut = [start, Math.max(start, place.from), Math.min(at, place.to), at] as const;
        if (cut[1] >= cut[2]) return [span];
        const part = (from: number, to: number) => span.text.slice(from - start, to - start);
        return [
          { ...span, text: part(cut[0], cut[1]) },
          { ...span, text: part(cut[1], cut[2]), href },
          { ...span, text: part(cut[2], cut[3]) },
        ].filter(({ text }) => text);
      }),
    );
  };
  const linked = (block: NoteBlock): NoteBlock | null => {
    if (block.type === "table") {
      let done = false;
      const rows = block.rows.map((row) =>
        row.map((cell) => {
          const text = done ? null : link(cell);
          done ||= text !== null;
          return text ?? cell;
        }),
      );
      return done ? { ...block, rows } : null;
    }
    if (!hasBlockText(block) || block.type === "code") return null;
    const text = link(block.text);
    return text === null ? null : { ...block, text };
  };
  if (!isNoteNameable(title)) return null;
  for (const [index, block] of blocks.entries()) {
    const next = linked(block);
    if (next) return blocks.map((old, at) => (at === index ? next : old));
  }
  return null;
}

/**
 * Takes one link away again and leaves its words, wherever `before` did not have it yet. Null when
 * there is no such link any more.
 */
export function unlinkNoteMention(
  blocks: readonly NoteBlock[],
  before: readonly NoteBlock[],
  target: NoteRecordRef,
): NoteBlock[] | null {
  const href = noteRecordHref(target);
  const old = new Map(before.map((block) => [block.id, block]));
  const leads = (source: string) => parseInline(source).filter((span) => span.href === href).length;
  const plain = (source: string) => {
    let done = false;
    return writeInline(
      parseInline(source).map((span) => {
        if (done || span.href !== href) return span;
        done = true;
        const { href: _, ...words } = span;
        return words;
      }),
    );
  };
  for (const [index, block] of blocks.entries()) {
    const was = old.get(block.id);
    let next: NoteBlock | null = null;
    if (block.type === "table") {
      const cells = was?.type === "table" ? was.rows.flat().map(leads) : [];
      const total = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0);
      if (total(block.rows.flat().map(leads)) > total(cells)) {
        let done = false;
        const rows = block.rows.map((row) =>
          row.map((cell) => {
            if (done || !leads(cell)) return cell;
            done = true;
            return plain(cell);
          }),
        );
        next = { ...block, rows };
      }
    } else if (hasBlockText(block) && block.type !== "code") {
      const had = was && hasBlockText(was) ? leads(was.text) : 0;
      if (leads(block.text) > had) next = { ...block, text: plain(block.text) };
    }
    if (next) return blocks.map((one, at) => (at === index ? (next as NoteBlock) : one));
  }
  return null;
}
