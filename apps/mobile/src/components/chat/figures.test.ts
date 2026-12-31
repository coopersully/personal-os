import type { Table } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { expect, it } from "vitest";
import { figureShares, leadingBlocks } from "./figures";

const parse = (text: string) =>
  fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children;
const shares = (...rows: string[]) =>
  figureShares(parse(["| Name | Value |", "| --- | --- |", ...rows].join("\n"))[0] as Table);

it("compares amounts in one unit with the largest of them", () => {
  expect(shares("| Food | **$1,000** |", "| Bus | $250.00 |")).toEqual([1, 0.25]);
  expect(shares("| A | 40% |", "| B | 10 % |")).toEqual([1, 0.25]);
});

it.each([
  ["words", ["| A | yes |", "| B | no |"]],
  ["mixed units", ["| A | $5 |", "| B | 5 |"]],
  ["a negative amount", ["| A | -$5 |", "| B | $5 |"]],
  ["a total among its parts", ["| A | $5 |", "| Total | $5 |"]],
  ["only zeros", ["| A | 0 |", "| B | 0 |"]],
  ["one row", ["| A | 1 |"]],
])("draws no bars for %s", (_, rows) => {
  expect(shares(...rows)).toBeNull();
});

it("shows the start of a long reply in whole blocks, and a short one whole", () => {
  const block = "word ".repeat(60).trim();
  expect(leadingBlocks(parse(block))).toBe(1);
  expect(leadingBlocks(parse([block, block, "The end."].join("\n\n")))).toBe(3);
  expect(leadingBlocks(parse([block, block, block].join("\n\n")))).toBe(2);
  expect(leadingBlocks([])).toBe(0);
});
