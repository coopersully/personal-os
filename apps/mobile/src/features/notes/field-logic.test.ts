import type { NoteField, NoteView } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { findChoices } from "./add-menu";
import { boardColumns, sortPages, valueWords } from "./field-logic";
import { notePage } from "./notes.test-support";

const options = [
  { id: "todo", name: "To read" },
  { id: "done", name: "Finished" },
];
const field = (type: NoteField["type"]): NoteField => ({
  id: "f",
  name: "Status",
  type,
  ...(type.endsWith("select") && { options }),
});
const view = (sortBy: string, descending = false): NoteView => ({
  layout: "list",
  groupBy: null,
  dateBy: null,
  filters: [],
  sortBy,
  descending,
});
const titles = (pages: { title: string }[]) => pages.map(({ title }) => title);

it("labels legacy choices consistently without changing their assignments", () => {
  const owner = {
    ...field("select"),
    options: [
      { id: "a", name: "Maria" },
      { id: "b", name: "Maria" },
      { id: "c", name: "Maria (1)" },
    ],
  };
  const page = notePage(1, { properties: { f: "b" } });
  const columns = boardColumns([page], owner);
  expect(columns.map((c) => c.name)).toEqual(["Maria (2)", "Maria (3)", "Maria (1)"]);
  expect(columns[1]?.pages).toEqual([page]);
  expect(valueWords(owner, "b")).toBe("Maria (3)");
  expect(owner.options[1]?.name).toBe("Maria");
});

describe("a field's value", () => {
  it.each([
    ["text", "Hello", "Hello"],
    ["text", undefined, ""],
    ["checkbox", true, "Yes"],
    ["checkbox", false, "No"],
    ["number", 1234.5, "1,234.5"],
    ["number", "x", ""],
    ["date", "2026-12-25", "Dec 25, 2026"],
    ["date", "soon", ""],
    ["url", "https://www.example.com/a", "example.com/a"],
    ["url", 4, ""],
    ["select", "done", "Finished"],
    ["select", "gone", ""],
    ["select", 4, ""],
    ["multi_select", ["done", "gone", "todo"], "Finished, To read"],
    ["multi_select", "done", ""],
  ] as const)("reads %s %s as “%s”", (type, value, words) => {
    expect(valueWords(field(type), value as never)).toBe(words);
  });
});

describe("the order of a collection", () => {
  it("sorts by name, by time made and by last edit", () => {
    const pages = [
      notePage(1, { title: "b", createdAt: "2026-01-02", updatedAt: "2026-03-01" }),
      notePage(2, { title: "", createdAt: "2026-01-03", updatedAt: "2026-03-03" }),
      notePage(3, { title: "A", createdAt: "2026-01-01", updatedAt: "2026-03-02" }),
    ];
    expect(titles(sortPages(pages, view("title"), []))).toEqual(["A", "b", ""]);
    // A page without a name stays last both ways.
    expect(titles(sortPages(pages, view("title", true), []))).toEqual(["b", "A", ""]);
    expect(titles(sortPages(pages, view("created"), []))).toEqual(["A", "b", ""]);
    expect(titles(sortPages(pages, view("edited", true), []))).toEqual(["", "A", "b"]);
  });

  it("sorts by a field, with pages that have no value last", () => {
    const of = (type: NoteField["type"], ...values: unknown[]) =>
      titles(
        sortPages(
          values.map((value, n) =>
            notePage(n, {
              title: String(value),
              properties: value === undefined ? {} : { f: value as never },
            }),
          ),
          view("f"),
          [field(type)],
        ),
      );
    expect(of("number", 10, undefined, 9)).toEqual(["9", "10", "undefined"]);
    expect(of("checkbox", true, false)).toEqual(["false", "true"]);
    expect(of("select", "done", "gone", "todo")).toEqual(["todo", "done", "gone"]);
    expect(of("date", "2026-02-01", "2026-01-01")).toEqual(["2026-01-01", "2026-02-01"]);
  });
});

describe("the columns of a board", () => {
  it("has one for each choice, and one for the rest only when needed", () => {
    const one = notePage(1, { properties: { f: "todo" } });
    const lost = notePage(2, { properties: { f: "gone" } });
    expect(boardColumns([one], field("select")).map(({ name }) => name)).toEqual([
      "To read",
      "Finished",
    ]);
    const columns = boardColumns([one, lost, notePage(3)], field("select"));
    expect(columns.at(-1)).toMatchObject({ id: null, name: "No status" });
    expect(columns.map(({ pages }) => pages.length)).toEqual([1, 0, 2]);
    expect(boardColumns([], { ...field("select"), options: [] })).toHaveLength(1);
  });
});

it("finds what to add by its name first, then by other words for it", () => {
  const found = (query: string) => findChoices(query).map(({ label }) => label);
  expect(found("ta").slice(0, 2)).toEqual(["Table", "Task"]);
  expect(found("h1")).toEqual(["Large heading"]);
  expect(found("zzz")).toEqual([]);
  expect(found("").length).toBeGreaterThan(15);
});
