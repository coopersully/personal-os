import type { NoteSummary } from "@personal-os/domain";
import { expect, it } from "vitest";
import { byDay, changedLabel, columns, cut, sheetLines, stoppedAt } from "./home-logic";
import { line, notePage } from "./notes.test-support";

const now = new Date(2026, 11, 31, 9).getTime();
const ago = (days: number, hour = 8) => new Date(2026, 11, 31 - days, hour).toISOString();
const page = (n: number, days: number, more: Partial<NoteSummary> = {}) =>
  notePage(n, { updatedAt: ago(days), ...more });

it("puts pages under the day they changed, and a collection under its newest page's", () => {
  const books = page(3, 40, {
    kind: "collection",
    newest: { id: "x", title: "Dune", updatedAt: ago(1) },
  });
  const groups = byDay(
    [page(1, 0), page(2, 1), books, page(4, 3), page(5, 12), page(6, 60), page(7, 400)],
    now,
  );
  expect(groups.map(({ title, pages }) => [title, pages.length])).toEqual([
    ["Today", 1],
    ["Yesterday", 2],
    ["This past week", 1],
    ["This past month", 1],
    ["November", 1],
    ["November 2025", 1],
  ]);
  expect(changedLabel(books, now)).toBe("8:00 AM");
  expect(changedLabel(page(1, 12), now)).toBe("Dec 19");
});

it("fills two columns evenly", () => {
  const group = (name: string, size: number) => ({ name, pages: Array(size).fill(0) });
  const [left, right] = columns([group("a", 6), group("b", 2), group("c", 2), group("d", 1)]);
  expect(left.map(({ name }) => name)).toEqual(["a"]);
  expect(right.map(({ name }) => name)).toEqual(["b", "c", "d"]);
});

it("says where the person stopped only when that line still says something", () => {
  const blocks = [line("a", "Tell the **bank**"), line("b", " ")];
  expect(stoppedAt(blocks, "a")).toBe("Tell the bank");
  expect(stoppedAt(blocks, "b")).toBe("");
  expect(stoppedAt(blocks, "gone")).toBe("");
  expect(stoppedAt(blocks, null)).toBe("");
  expect(cut("one two three four", 12)).toBe("one two…");
  expect(cut("abcdefghijkl", 6)).toBe("abcde…");
});

it("draws the page's own lines", () => {
  const lines = sheetLines([
    line("a", "Plan", { type: "heading", level: 2 }),
    line("b", ""),
    line("c", "x".repeat(200)),
    line("d", "let a = 1", { type: "code", language: "javascript" }),
  ]);
  expect(lines.map(({ heading }) => heading)).toEqual([true, false]);
  expect(lines[1]?.width).toBe(1);
});
