import { type NoteBlock, type NoteRecord, namedInline } from "@personal-os/domain";
import { foldedBlocks } from "./editing";
import { recordName } from "./record-title";

/** With fewer, the page is its own outline. */
const fewest = 3;
export type Heading = { id: string; title: string; level: number };

/** Every heading that shows, so none inside a folded section. None at all when there are only a few. */
export function headingsOf(
  blocks: readonly NoteBlock[],
  folded: ReadonlySet<string>,
  records: ReadonlyMap<string, NoteRecord> | undefined,
): Heading[] {
  const hidden = foldedBlocks(blocks, folded);
  const all = blocks.flatMap((block) => {
    if (block.type !== "heading" || hidden.has(block.id)) return [];
    const title = namedInline(block.text, recordName(records)).trim();
    return title ? [{ id: block.id, title, level: block.level }] : [];
  });
  return all.length < fewest ? [] : all;
}
