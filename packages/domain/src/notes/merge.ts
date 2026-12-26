import { hasBlockText, type NoteBlock, newBlockId, normalizeBlocks } from "./blocks.js";

const same = (a: NoteBlock, b: NoteBlock) => JSON.stringify(shape(a)) === JSON.stringify(shape(b));
/** A block without its place, which is merged on its own. Keys in one order whatever wrote them. */
const shape = ({ indent: _indent, ...block }: NoteBlock) =>
  Object.entries(block)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
const wordsOf = (block: NoteBlock) => (hasBlockText(block) ? block.text.trim() : null);

/**
 * Joins two edits of one page that both started from `base`. It never drops words: a block both
 * sides changed is kept twice, mine first, and an edit wins over the other side's deletion.
 */
export function mergeBlocks(
  base: readonly NoteBlock[],
  mine: readonly NoteBlock[],
  theirs: readonly NoteBlock[],
): NoteBlock[] {
  const byId = (blocks: readonly NoteBlock[]) => new Map(blocks.map((block) => [block.id, block]));
  const before = byId(base);
  const ours = byId(mine);
  const other = byId(theirs);

  const merged: NoteBlock[] = [];
  for (const block of mine) {
    const old = before.get(block.id);
    const their = other.get(block.id);
    if (!their) {
      // They deleted it. It stays only if it is new here, or was changed here.
      if (!old || !same(block, old)) merged.push(block);
      continue;
    }
    const indent = old && block.indent === old.indent ? their.indent : block.indent;
    if (same(block, their) || (old && same(their, old))) merged.push({ ...block, indent });
    else if (old && same(block, old)) merged.push({ ...their, indent });
    else {
      merged.push({ ...block, indent });
      const theirWords = wordsOf(their);
      // Text that only grew on one side needs no second copy.
      if (theirWords === null || !wordsOf(block)?.includes(theirWords))
        merged.push({ ...their, id: newBlockId(), indent });
    }
  }
  // What only the other side has goes after the block it followed there.
  theirs.forEach((block, index) => {
    if (ours.has(block.id)) return;
    const old = before.get(block.id);
    if (old && same(block, old)) return;
    let at = 0;
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const found = merged.findIndex(({ id }) => id === (theirs[previous] as NoteBlock).id);
      if (found >= 0) {
        at = found + 1;
        break;
      }
    }
    merged.splice(at, 0, block);
  });
  return normalizeBlocks(merged);
}

/** A title both sides changed keeps this side's, unless this side left it alone. */
export const mergeTitle = (base: string, mine: string, theirs: string) =>
  mine === base ? theirs : mine;
