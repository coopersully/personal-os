import type { z } from "zod";
import { blockEnd, type NoteBlock, normalizeBlocks, noteLimits } from "./blocks.js";
import { markdownToBlocks } from "./markdown.js";
import type { noteEditSchema } from "./pages.js";

type Edit = z.output<typeof noteEditSchema>;
export class NoteEditError extends Error {}

/** Applies edits by block id, in order. A list item, to-do or toggle takes what it holds with it. */
export function applyNoteEdits(blocks: readonly NoteBlock[], edits: readonly Edit[]): NoteBlock[] {
  let page = [...blocks];
  const find = (id: string) => {
    const index = page.findIndex((block) => block.id === id);
    if (index < 0)
      throw new NoteEditError(
        `Block ${id} is not on this page. Read the page again for its blocks.`,
      );
    return index;
  };
  const insert = (added: readonly NoteBlock[], at: "start" | "end" | { after: string }) => {
    if (typeof at === "string") {
      page.splice(at === "start" ? 0 : page.length, 0, ...added);
      return;
    }
    const index = find(at.after);
    page.splice(blockEnd(page, index), 0, ...shifted(added, (page[index] as NoteBlock).indent));
  };
  const written = (markdown: string) => {
    const added = markdownToBlocks(markdown);
    if (added.length > noteLimits.blocks)
      throw new NoteEditError(`A page holds up to ${noteLimits.blocks} blocks.`);
    return added;
  };
  for (const edit of edits) {
    if (edit.action === "add") insert(written(edit.markdown), edit.at);
    else {
      const index = find(edit.blockId);
      const block = page[index] as NoteBlock;
      if (edit.action === "check") {
        if (block.type !== "todo") throw new NoteEditError(`Block ${block.id} is not a to-do.`);
        page[index] = { ...block, checked: edit.checked };
      } else if (edit.action === "replace") {
        const added = shifted(written(edit.markdown), block.indent);
        // The first new block keeps the id, so links and other edits still find it.
        if (added[0]) added[0] = { ...added[0], id: block.id };
        page.splice(index, 1, ...added);
      } else {
        const moved = page.splice(index, blockEnd(page, index) - index);
        if (edit.action === "move") {
          if (
            typeof edit.at === "object" &&
            moved.some(({ id }) => id === (edit.at as { after: string }).after)
          )
            throw new NoteEditError("A block can’t be moved inside itself.");
          insert(shifted(moved, 0), edit.at);
        }
      }
    }
    page = normalizeBlocks(page);
  }
  return page;
}

/** Blocks with the shallowest one at `indent` and the rest as deep below it as they were. */
export function shifted(blocks: readonly NoteBlock[], indent: number): NoteBlock[] {
  const top = blocks.reduce<number>(
    (least, block) => Math.min(least, block.indent),
    noteLimits.indent,
  );
  return blocks.map((block) => ({
    ...block,
    indent: Math.min(block.indent - top + indent, noteLimits.indent),
  }));
}
