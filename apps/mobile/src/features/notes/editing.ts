import {
  blockEnd,
  hasBlockText,
  holdsBlocks,
  isSafeNoteHref,
  markdownToBlocks,
  type NoteBlock,
  type NoteRecordRef,
  newBlockId,
  normalizeBlocks,
  noteLimits,
  plainInline,
  shifted,
} from "@personal-os/domain";

/** Where the caret goes after a change: a block, and a place in its Markdown. */
export type Caret = { id: string; at: number; end?: number };
export type Change = { blocks: NoteBlock[]; caret: Caret | null };
export type Selection = { start: number; end: number };

const find = (blocks: readonly NoteBlock[], id: string) => blocks.findIndex((b) => b.id === id);
const done = (blocks: NoteBlock[], caret: Caret | null): Change => ({
  blocks: normalizeBlocks(blocks),
  caret,
});
export const textBlock = (text = "", indent = 0): NoteBlock => ({
  id: newBlockId(),
  type: "text",
  indent,
  text,
});

/** What a block can become. Its words come along. */
export type BlockShape =
  | "text"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bullet"
  | "number"
  | "todo"
  | "toggle"
  | "quote"
  | "code";

function shaped(block: NoteBlock, shape: BlockShape, text: string): NoteBlock {
  const { id, indent } = block;
  switch (shape) {
    case "heading1":
      return { id, indent, type: "heading", level: 1, text };
    case "heading2":
      return { id, indent, type: "heading", level: 2, text };
    case "heading3":
      return { id, indent, type: "heading", level: 3, text };
    case "todo":
      return { id, indent, type: "todo", text, checked: false };
    case "code":
      return { id, indent, type: "code", language: "", text };
    default:
      return { id, indent, type: shape, text };
  }
}
export const shapeOf = (block: NoteBlock): BlockShape | null =>
  block.type === "heading"
    ? (`heading${block.level}` as BlockShape)
    : hasBlockText(block)
      ? (block.type as BlockShape)
      : null;

export function reshape(blocks: readonly NoteBlock[], id: string, shape: BlockShape): NoteBlock[] {
  return normalizeBlocks(
    blocks.map((block) =>
      block.id === id && hasBlockText(block) ? shaped(block, shape, block.text) : block,
    ),
  );
}

/** Lines that start like this become that block, once the space after the mark is typed. */
const shortcuts: readonly [RegExp, BlockShape][] = [
  [/^# /, "heading1"],
  [/^## /, "heading2"],
  [/^### /, "heading3"],
  [/^[-*+] \[ ?\] /, "todo"],
  [/^\[ ?\] /, "todo"],
  [/^[-*+] /, "bullet"],
  [/^\d{1,3}[.)] /, "number"],
  [/^> /, "quote"],
];

/** The kind of line the words before the caret ask for, once the space after its mark is typed. */
export function shapeTyped(before: string, kind: NoteBlock["type"]) {
  const shortcut = shortcuts.find(([mark]) => mark.exec(before)?.[0] === before);
  const own = kind === "bullet" && /^\[ ?\] $/.test(before);
  return shortcut && (kind === "text" || own)
    ? { block: shaped(textBlock(), shortcut[1], "") }
    : null;
}

/** New words for a block. Typing a Markdown mark at its start turns it into that kind of block. */
export function typeText(blocks: readonly NoteBlock[], id: string, text: string): Change {
  const index = find(blocks, id);
  const block = blocks[index];
  if (!block || !hasBlockText(block)) return { blocks: [...blocks], caret: null };
  const next = [...blocks];
  if (block.type !== "code") {
    // Only while the mark is being typed, so words that already start with one stay as they are.
    const typed = text.length === block.text.length + 1;
    const shortcut = typed && shortcuts.find(([mark]) => mark.test(text) && !mark.test(block.text));
    const own = block.type === "bullet" && /^\[ ?\] /.test(text);
    if (shortcut && (block.type === "text" || own)) {
      const rest = text.replace(shortcut[0], "");
      next[index] = shaped(block, shortcut[1], rest);
      return done(next, { id, at: 0 });
    }
  }
  next[index] = { ...block, text: text.slice(0, noteLimits.blockText) };
  return { blocks: next, caret: null };
}

/** Return: the words after the caret start the next block. */
export function split(
  blocks: readonly NoteBlock[],
  id: string,
  { start, end }: Selection,
  folded = false,
): Change {
  const index = find(blocks, id);
  const block = blocks[index];
  if (!block || !hasBlockText(block)) return insertAfter(blocks, id, [textBlock()]);
  const before = block.text.slice(0, start);
  const after = block.text.slice(end);
  // A line that is only a mark for a fence or a rule becomes one. An iPhone writes `---` as `—-`.
  const fence = /^```([\w+#.-]{0,30})$/.exec(before);
  if (block.type === "text" && fence && !after) {
    const next = [...blocks];
    next[index] = {
      id,
      indent: block.indent,
      type: "code",
      language: fence[1] ?? "",
      text: "",
    };
    return done(next, { id, at: 0 });
  }
  if (block.type === "text" && /^(?:---|—-|\*\*\*|___)$/.test(before) && !after) {
    const next = [...blocks];
    const line = textBlock("", block.indent);
    next.splice(index, 1, { id, indent: block.indent, type: "divider" }, line);
    return done(next, { id: line.id, at: 0 });
  }
  // Return on an empty list item leaves the list, one level at a time.
  if (!block.text && block.type !== "text") return unwrap(blocks, id);
  // Return at the start of a line makes room above it and keeps the block, with its links and check.
  if (start === 0 && end === 0) {
    const next = [...blocks];
    const above = block.type === "heading" || block.type === "quote" ? "text" : shapeOf(block);
    next.splice(index, 0, shaped({ ...block, id: newBlockId() }, above ?? "text", ""));
    return done(next, { id, at: 0 });
  }
  const next = [...blocks];
  next[index] = { ...block, text: before };
  const fresh = { ...block, id: newBlockId() };
  const continued: BlockShape =
    block.type === "heading" || block.type === "quote" ? "text" : (shapeOf(block) ?? "text");
  let made = shaped(fresh, continued, after);
  let at = index + 1;
  if (block.type === "toggle" && !folded) {
    // An open section takes the next line inside it.
    made = shaped(
      { ...fresh, indent: Math.min(block.indent + 1, noteLimits.indent) },
      "text",
      after,
    );
  } else if (block.type === "toggle" || (holdsBlocks(block) && !after)) {
    // The new item goes after what this one holds, except that words split off stay with it.
    if (block.type === "toggle") at = blockEnd(blocks, index);
    else if (blockEnd(blocks, index) > index + 1)
      made = shaped(
        { ...fresh, indent: Math.min(block.indent + 1, noteLimits.indent) },
        continued,
        "",
      );
  }
  next.splice(at, 0, made);
  return done(next, { id: made.id, at: 0 });
}

/** Takes a block one step back toward plain words: out of its list, then out of its kind. */
function unwrap(blocks: readonly NoteBlock[], id: string): Change {
  const index = find(blocks, id);
  const block = blocks[index] as NoteBlock;
  if (block.indent > 0) return done(indentBlock(blocks, id, -1), { id, at: 0 });
  return done(reshape(blocks, id, "text"), { id, at: 0 });
}

/** Backspace at the start of a block. */
export function joinBack(blocks: readonly NoteBlock[], id: string): Change | null {
  const index = find(blocks, id);
  const block = blocks[index];
  if (!block || !hasBlockText(block)) return null;
  if (block.type !== "text") return unwrap(blocks, id);
  const above = blocks[index - 1];
  if (!above) return null;
  if (block.indent > above.indent && !holdsBlocks(above)) return unwrap(blocks, id);
  if (!hasBlockText(above) || above.type === "code") {
    const next = [...blocks];
    // An empty line goes away. Otherwise a rule above it does; a record or a table never does.
    if (!block.text) {
      next.splice(index, 1);
      const caret = hasBlockText(above) ? { id: above.id, at: above.text.length } : null;
      return done(next, caret);
    }
    if (above.type !== "divider") return null;
    next.splice(index - 1, 1);
    return done(next, { id, at: 0 });
  }
  const next = [...blocks];
  next[index - 1] = { ...above, text: above.text + block.text };
  next.splice(index, 1);
  return done(next, { id: above.id, at: above.text.length });
}

/** Moves a block, and what it holds, one level in or out. */
export function indentBlock(blocks: readonly NoteBlock[], id: string, by: 1 | -1): NoteBlock[] {
  const index = find(blocks, id);
  const block = blocks[index];
  if (!block) return [...blocks];
  const next = [...blocks];
  if (by > 0) {
    const above = blocks.slice(0, index).findLast((other) => other.indent <= block.indent);
    if (!above || above.indent < block.indent || !holdsBlocks(above)) return next;
  } else if (block.indent === 0) return next;
  for (let at = index; at < blockEnd(blocks, index); at += 1) {
    const one = blocks[at] as NoteBlock;
    next[at] = { ...one, indent: Math.max(0, Math.min(noteLimits.indent, one.indent + by)) };
  }
  return normalizeBlocks(next);
}

export function insertAfter(
  blocks: readonly NoteBlock[],
  id: string | null,
  added: readonly NoteBlock[],
): Change {
  const next = [...blocks];
  const index = id === null ? -1 : find(blocks, id);
  const block = blocks[index];
  if (!added.length) return done(next, null);
  // An empty line is replaced rather than left behind.
  const empty = block?.type === "text" && !block.text;
  const placed = shifted(added, block?.indent ?? 0);
  if (empty && placed[0]) placed[0] = { ...placed[0], id: block.id };
  if (empty) next.splice(index, 1, ...placed);
  else next.splice(block ? blockEnd(blocks, index) : next.length, 0, ...placed);
  const last = placed.at(-1) as NoteBlock;
  return done(next, hasBlockText(last) ? { id: last.id, at: last.text.length } : null);
}

/** A block with no words of its own, with a line under it to go on writing. */
export function insertObject(
  blocks: readonly NoteBlock[],
  id: string | null,
  object:
    | { type: "divider" }
    | { type: "table"; rows: string[][] }
    | { type: "record"; record: NoteRecordRef },
): Change {
  const index = id === null ? -1 : find(blocks, id);
  const block = blocks[index];
  const empty = block?.type === "text" && !block.text;
  const indent = block?.indent ?? 0;
  const made = { ...object, id: empty ? block.id : newBlockId(), indent } as NoteBlock;
  const at = empty ? index : block ? blockEnd(blocks, index) : blocks.length;
  const next = [...blocks];
  next.splice(at, empty ? 1 : 0, made);
  const below = next[at + 1];
  if (below?.type === "text" && below.indent === indent) return done(next, { id: below.id, at: 0 });
  const line = textBlock("", indent);
  next.splice(at + 1, 0, line);
  return done(next, { id: line.id, at: 0 });
}

/** Pictures after a line, with a line under them to go on writing. */
export function insertPictures(
  blocks: readonly NoteBlock[],
  id: string | null,
  pictures: readonly { file: string; width: number; height: number }[],
): Change {
  let change: Change = { blocks: [...blocks], caret: null };
  let after = id;
  for (const picture of pictures) {
    const made = { ...picture, type: "image", caption: "", indent: 0, id: newBlockId() } as const;
    const now = change.blocks.find((one) => one.id === after);
    const empty = now?.type === "text" && !now.text;
    change = insertAfter(change.blocks, after, [made]);
    after = empty ? now.id : made.id;
  }
  const at = change.blocks.findIndex((one) => one.id === after);
  const last = change.blocks[at];
  if (!pictures.length || !last) return change;
  const below = change.blocks[at + 1];
  if (below?.type === "text" && below.indent === last.indent)
    return done(change.blocks, { id: below.id, at: 0 });
  const line = textBlock("", last.indent);
  return done([...change.blocks.slice(0, at + 1), line, ...change.blocks.slice(at + 1)], {
    id: line.id,
    at: 0,
  });
}

/** Pasted text. One line joins the words around it; more become blocks. */
export function paste(
  blocks: readonly NoteBlock[],
  id: string,
  { start, end }: Selection,
  added: readonly NoteBlock[],
): Change {
  const index = find(blocks, id);
  const block = blocks[index];
  if (!block || !hasBlockText(block) || !added.length) return { blocks: [...blocks], caret: null };
  const before = block.text.slice(0, start);
  const after = block.text.slice(end);
  const first = added[0] as NoteBlock;
  const next = [...blocks];
  if (added.length === 1 && first.type === "text") {
    next[index] = { ...block, text: before + first.text + after };
    return done(next, { id, at: before.length + first.text.length });
  }
  const placed = shifted(added, block.indent);
  // The words before the caret keep their block, and a pasted first line continues them.
  const joins = before && first.type === "text" && hasBlockText(first);
  const head: NoteBlock[] = before
    ? [{ ...block, text: joins ? before + first.text : before } as NoteBlock]
    : [];
  const rest = joins ? placed.slice(1) : placed;
  const last = rest.at(-1);
  let caret: Caret | null = null;
  if (after && last && hasBlockText(last) && last.type !== "code") {
    caret = { id: last.id, at: last.text.length };
    rest[rest.length - 1] = { ...last, text: last.text + after };
  } else if (after) {
    const line = textBlock(after, block.indent);
    rest.push(line);
    caret = { id: line.id, at: 0 };
  } else if (last && hasBlockText(last)) caret = { id: last.id, at: last.text.length };
  const all = [...head, ...rest];
  if (!before && all[0]) {
    const old = all[0].id;
    all[0] = { ...all[0], id };
    if (caret?.id === old) caret = { ...caret, id };
  }
  next.splice(index, 1, ...all);
  return done(next, caret);
}

/** The part of a text that changed between two versions of it. */
function changed(before: string, after: string) {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start += 1;
  let tail = 0;
  while (
    tail < Math.min(before.length, after.length) - start &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  )
    tail += 1;
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) };
}
const straight: Record<string, string> = { "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'" };
/** Code as it was typed. An iPhone turns straight quotes and two dashes into typographic ones. */
export function typedPlain(before: string, after: string): string {
  const { start, end, text } = changed(before, after);
  const plain = text === "—" && before.slice(start, end) === "-" ? "--" : (straight[text] ?? text);
  return after.slice(0, start) + plain + after.slice(start + text.length);
}

/** Reads a change of words that brought new lines with it: something was pasted or dictated. */
export function pastedLines(before: string, after: string) {
  if (!after.includes("\n") || after.split("\n").length <= before.split("\n").length) return null;
  const { start, end, text } = changed(before, after);
  return { selection: { start, end }, text };
}
export const pasteMarkdown = (
  blocks: readonly NoteBlock[],
  id: string,
  selection: Selection,
  text: string,
) => paste(blocks, id, selection, markdownToBlocks(text));

/** Removes blocks and what each one holds. */
export function removeBlocks(blocks: readonly NoteBlock[], ids: ReadonlySet<string>): Change {
  const gone = withHeld(blocks, ids);
  const first = blocks.findIndex(({ id }) => gone.has(id));
  const next = blocks.filter(({ id }) => !gone.has(id));
  const above = next[Math.max(0, first - 1)];
  return done(next, above && hasBlockText(above) ? { id: above.id, at: above.text.length } : null);
}
export function withHeld(blocks: readonly NoteBlock[], ids: ReadonlySet<string>) {
  const all = new Set<string>();
  blocks.forEach((block, index) => {
    if (ids.has(block.id))
      for (const held of blocks.slice(index, blockEnd(blocks, index))) all.add(held.id);
  });
  return all;
}

/** The blocks of a set that no other one in it holds. */
export function topmost(blocks: readonly NoteBlock[], ids: ReadonlySet<string>): string[] {
  const found: string[] = [];
  for (let index = 0; index < blocks.length; ) {
    const { id } = blocks[index] as NoteBlock;
    if (ids.has(id)) {
      found.push(id);
      index = blockEnd(blocks, index);
    } else index += 1;
  }
  return found;
}

/** A copy of these blocks, and of what each holds, right under them. */
export function duplicateBlocks(
  blocks: readonly NoteBlock[],
  ids: ReadonlySet<string>,
): { blocks: NoteBlock[]; made: string[] } {
  const all = withHeld(blocks, ids);
  const copies = blocks
    .filter(({ id }) => all.has(id))
    .map((block) => ({ ...block, id: newBlockId() }));
  const next = [...blocks];
  next.splice(blocks.findLastIndex(({ id }) => all.has(id)) + 1, 0, ...copies);
  return { blocks: normalizeBlocks(next), made: copies.map(({ id }) => id) };
}

/** Puts blocks, and what they hold, in front of another one, or at the end of the page. */
export function placeBlocks(
  blocks: readonly NoteBlock[],
  ids: ReadonlySet<string>,
  before: string | null,
): NoteBlock[] {
  const moving = withHeld(blocks, ids);
  if (before && moving.has(before)) return [...blocks];
  const moved = blocks.filter(({ id }) => moving.has(id));
  const next = blocks.filter(({ id }) => !moving.has(id));
  const at = before ? find(next, before) : next.length;
  const level = next[at]?.indent ?? 0;
  const top = Math.min(...moved.map(({ indent }) => indent));
  next.splice(at, 0, ...moved.map((one) => ({ ...one, indent: one.indent - top + level })));
  return normalizeBlocks(next);
}

/** Moves a run of blocks past its neighbor, up or down, with everything each of them holds. */
export function moveBlocks(
  blocks: readonly NoteBlock[],
  ids: ReadonlySet<string>,
  by: 1 | -1,
): NoteBlock[] {
  const moving = withHeld(blocks, ids);
  const moved = blocks.filter(({ id }) => moving.has(id));
  if (!moved.length) return [...blocks];
  const start = blocks.findIndex(({ id }) => moving.has(id));
  const rest = blocks.filter(({ id }) => !moving.has(id));
  const top = Math.min(...moved.map(({ indent }) => indent));
  let at = start;
  if (by < 0) {
    if (at === 0) return [...blocks];
    at -= 1;
    // Past the whole neighbor, not into the middle of what it holds.
    while (at > 0 && (rest[at] as NoteBlock).indent > top) at -= 1;
  } else {
    if (at >= rest.length) return [...blocks];
    at = blockEnd(rest, at);
  }
  const next = [...rest];
  next.splice(at, 0, ...moved);
  return normalizeBlocks(next);
}

/** Puts a mark around the selected words, or takes it off. */
export function toggleMark(
  text: string,
  { start, end }: Selection,
  mark: "**" | "*" | "~~" | "`",
): { text: string; selection: Selection } {
  const size = mark.length;
  const inside = text.slice(start, end);
  const around = text.slice(start - size, start) === mark && text.slice(end, end + size) === mark;
  // One star next to another is half of a bold mark.
  const half =
    mark === "*" && (text[start - 2] === "*" || text[end + 1] === "*") && text[start - 3] !== "*";
  if (around && !half)
    return {
      text: text.slice(0, start - size) + inside + text.slice(end + size),
      selection: { start: start - size, end: end - size },
    };
  // Marks touch words, never the space beside them.
  const lead = inside.length - inside.trimStart().length;
  const from = inside.trim() ? start + lead : start;
  const to = inside.trim() ? from + inside.trim().length : end;
  return {
    text: text.slice(0, from) + mark + text.slice(from, to) + mark + text.slice(to),
    selection: { start: from + size, end: to + size },
  };
}

/** Makes the selected words a link, and leaves the caret where the address goes. */
export function addLink(text: string, { start, end }: Selection, address = "") {
  const words = text.slice(start, end);
  if (!address && isSafeNoteHref(words.trim())) {
    const made = `[](${words.trim()})`;
    const at = start + 1;
    return {
      text: text.slice(0, start) + made + text.slice(end),
      selection: { start: at, end: at },
    };
  }
  const made = `[${words}](${address})`;
  const at = words && !address ? start + words.length + 3 : words ? start + made.length : start + 1;
  return { text: text.slice(0, start) + made + text.slice(end), selection: { start: at, end: at } };
}

/** Where in a block's Markdown the character at `shown` in its drawn words is. */
export function sourceOffset(source: string, shown: number): number {
  const words = plainInline(source);
  if (shown >= words.length) return source.length;
  let at = 0;
  for (let index = 0; index < words.length && at < source.length; at += 1) {
    if (source[at] !== words[index]) continue;
    if (index === shown) return at;
    index += 1;
  }
  return Math.min(at, source.length);
}

/** The numbers beside a page's numbered items, which are never stored. */
export function listNumbers(blocks: readonly NoteBlock[]): Map<string, number> {
  const numbers = new Map<string, number>();
  const counts: number[] = [];
  for (const block of blocks) {
    counts.length = Math.min(counts.length, block.indent + 1);
    if (block.type !== "number") {
      counts[block.indent] = 0;
      continue;
    }
    const count = (counts[block.indent] ?? 0) + 1;
    counts[block.indent] = count;
    numbers.set(block.id, count);
  }
  return numbers;
}

/** The blocks inside a folded section, which are not drawn. */
export function foldedBlocks(
  blocks: readonly NoteBlock[],
  folded: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>();
  blocks.forEach((block, index) => {
    if (block.type === "toggle" && folded.has(block.id))
      for (const held of blocks.slice(index + 1, blockEnd(blocks, index))) hidden.add(held.id);
  });
  return hidden;
}

/** What is typed after a `/` at the start of a line or after a space, or null. "and / or" is words. */
export function slashQuery(block: NoteBlock | undefined, { start, end }: Selection) {
  if (!block || !hasBlockText(block) || block.type === "code" || start !== end) return null;
  const match = /(?:^|\s)\/((?:[\p{L}\p{N}][\p{L}\p{N} -]{0,19})?)$/u.exec(
    block.text.slice(0, start),
  );
  if (!match) return null;
  const query = match[1] ?? "";
  return { query, from: start - query.length - 1, to: start };
}

/** An open `[[` or `@`, where it is in the line, and which of its choices is lit. */
export type LinkQuery = { by: "[[" | "@"; query: string; from: number; to: number; at: number };
/** What is typed after `[[`, or after an `@` that starts a word, up to the caret. */
export function linkQuery(
  block: NoteBlock | undefined,
  { start, end }: Selection,
): Omit<LinkQuery, "at"> | null {
  if (!block || !hasBlockText(block) || block.type === "code" || start !== end) return null;
  const before = block.text.slice(0, start);
  const pages = /\[\[([^[\]\n]{0,80})$/u.exec(before);
  if (pages) return { by: "[[", query: pages[1] ?? "", from: pages.index, to: start };
  const any = /(?:^|[\s(])@((?:[^\s@][^@\n]{0,40})?)$/u.exec(before);
  if (!any) return null;
  const query = any[1] ?? "";
  return { by: "@", query, from: start - query.length - 1, to: start };
}

const shape = ({ id: _id, ...block }: NoteBlock) => JSON.stringify(block);
/**
 * The page after it was edited as one text. A block that came through unchanged keeps its id, so
 * history, links to it and an edit from another device still find it.
 */
export function keepIds(before: readonly NoteBlock[], after: readonly NoteBlock[]): NoteBlock[] {
  const known = new Map<string, string[]>();
  for (const block of before) {
    const key = shape(block);
    known.set(key, [...(known.get(key) ?? []), block.id]);
  }
  return normalizeBlocks(
    after.map((block) => {
      const id = known.get(shape(block))?.shift();
      return id ? { ...block, id } : block;
    }),
  );
}

/** Shows a collection on a page in one of its views, or as one row. */
export const showIn = (
  blocks: readonly NoteBlock[],
  id: string,
  view: string | null,
): NoteBlock[] =>
  blocks.map((block) => {
    if (block.id !== id || block.type !== "record") return block;
    const { show: _, ...row } = block;
    return view ? { ...row, show: view } : row;
  });
