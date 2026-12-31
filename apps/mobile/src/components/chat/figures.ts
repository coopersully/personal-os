import type { Nodes, Table } from "mdast";

/** The words of a node, without its formatting. */
export function plainText(node: Nodes): string {
  if ("value" in node) return node.type === "html" ? "" : node.value;
  return "children" in node ? node.children.map(plainText).join("") : "";
}

const figure = /^([$€£]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(\s?%)?$/;

/**
 * The share of the largest that each row of a two-column table stands for, or null when they can't be
 * compared: words, a mix of units, a negative amount or a total among its own parts.
 */
export function figureShares(table: Table): number[] | null {
  const rows = table.children.slice(1);
  if (rows.length < 2 || table.children[0]?.children.length !== 2) return null;
  const units = new Set<string>();
  const values: number[] = [];
  for (const row of rows) {
    const [name, cell] = row.children;
    if (!name || !cell || /\b(?:total|all|sum|net|average)\b/i.test(plainText(name))) return null;
    const found = figure.exec(plainText(cell).trim());
    if (!found) return null;
    const [, currency = "", whole = "", part = "", percent = ""] = found;
    units.add(currency + percent.trim());
    values.push(Number(whole.replaceAll(",", "") + part));
  }
  const most = Math.max(...values);
  if (units.size !== 1 || most <= 0) return null;
  return values.map((value) => value / most);
}

const glance = 420;

/**
 * How many of a long reply's blocks show before "Show more". It never cuts a block in half, and never
 * hides an end that is about as short as the button.
 */
export function leadingBlocks(blocks: readonly Nodes[]) {
  const end = blocks.at(-1)?.position?.end.offset ?? 0;
  const at = blocks.findIndex((block) => (block.position?.end.offset ?? 0) >= glance);
  const shown = at + 1;
  if (!shown || end - (blocks[at]?.position?.end.offset ?? end) < 160) return blocks.length;
  return shown;
}
