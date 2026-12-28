import { type NoteBlockDraft, noteLimits } from "./blocks.js";

/** Cuts text into pieces no longer than `most`, between words where it can. */
function pieces(text: string, most: number, code = false): string[] {
  const found: string[] = [];
  let rest = text;
  while (rest.length > most) {
    const near = code ? rest.lastIndexOf("\n", most) : rest.slice(0, most + 1).search(/\s\S*$/);
    // A half of an emoji is not a character.
    const whole = /[\uD800-\uDBFF]/.test(rest[most - 1] as string) ? most - 1 : most;
    const at = near > most / 2 ? near : whole;
    found.push(rest.slice(0, at));
    rest = rest.slice(at === near ? at + 1 : at);
  }
  return [...found, rest];
}

/**
 * Blocks within the limits of one block. Words too long for one go on in the next, and a table too
 * large for one goes on in another, so reading a document never drops words.
 */
export function fitBlocks(drafts: readonly NoteBlockDraft[]): NoteBlockDraft[] {
  return drafts.flatMap((draft): NoteBlockDraft[] => {
    if ("text" in draft)
      return draft.text.length <= noteLimits.blockText
        ? [draft]
        : pieces(draft.text, noteLimits.blockText, draft.type === "code").map((text) => ({
            ...draft,
            text,
          }));
    if (draft.type !== "table") return [draft];
    const over: NoteBlockDraft[] = [];
    const rows = draft.rows.map((row) =>
      row.map((cell) => {
        const [first = "", ...rest] = pieces(cell, noteLimits.cellText);
        for (const text of rest) over.push({ type: "text", text, indent: draft.indent });
        return first;
      }),
    );
    const tables: NoteBlockDraft[] = [];
    const [head = [], ...body] = rows;
    for (let column = 0; column < head.length; column += noteLimits.tableColumns)
      for (let row = 0; row === 0 || row < body.length; row += noteLimits.tableRows - 1)
        tables.push({
          type: "table",
          // Each part starts with the header, so its columns still say what they are.
          rows: [head, ...body.slice(row, row + noteLimits.tableRows - 1)].map((cells) =>
            cells.slice(column, column + noteLimits.tableColumns),
          ),
          indent: draft.indent,
        });
    return [...tables, ...over];
  });
}
