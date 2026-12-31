import { describe, expect, it } from "vitest";
import { filterNotePages, noteFilterField } from "./filter.js";
import { blocksToHtml, htmlToBlocks } from "./html.js";
import { blocksToMarkdown, markdownToBlocks } from "./markdown.js";
import type { NoteField, NoteSummary } from "./pages.js";
import {
  changeNoteView,
  type NoteFilter,
  noteFilterOps,
  noteFilterSchema,
  noteViewSchema,
} from "./views.js";

const fields: NoteField[] = [
  { id: "status", name: "Status", type: "select", options: [{ id: "r", name: "Reading" }] },
  { id: "tags", name: "Tags", type: "multi_select", options: [{ id: "x", name: "X" }] },
  { id: "pages", name: "Pages", type: "number" },
  { id: "done", name: "Finished", type: "date" },
  { id: "own", name: "Owned", type: "checkbox" },
  { id: "by", name: "Author", type: "text" },
];
const page = (title: string, properties: NoteSummary["properties"] = {}) =>
  ({
    title,
    properties,
    createdAt: "2026-12-30T12:00:00Z",
    updatedAt: "2026-12-31T12:00:00Z",
  }) as NoteSummary;
const books = [
  page("Dune", {
    status: "r",
    tags: ["x"],
    pages: 412,
    done: "2026-12-31",
    own: true,
    by: "Frank",
  }),
  page("Circe", { status: "gone", tags: [], pages: 393, done: "2026-12-26", own: false, by: "" }),
  page("Stoner", { done: "2027-01-03" }),
  page("Emma", { done: "2025-12-31" }),
];
const names = (...filters: NoteFilter[]) =>
  filterNotePages(books, filters, fields, {
    today: "2026-12-31",
    dayOf: (at) => at.slice(0, 10),
  }).map(({ title }) => title);

describe("a filter", () => {
  it("asks each kind of field what it can answer", () => {
    expect(names({ field: "status", op: "any", value: ["r"] })).toEqual(["Dune"]);
    expect(names({ field: "status", op: "none", value: ["r"] })).toEqual([
      "Circe",
      "Stoner",
      "Emma",
    ]);
    expect(names({ field: "tags", op: "any", value: ["x"] })).toEqual(["Dune"]);
    expect(names({ field: "tags", op: "empty" })).toEqual(["Circe", "Stoner", "Emma"]);
    expect(names({ field: "pages", op: "over", value: 400 })).toEqual(["Dune"]);
    expect(names({ field: "pages", op: "under", value: 400 })).toEqual(["Circe"]);
    expect(names({ field: "own", op: "yes" })).toEqual(["Dune"]);
    expect(names({ field: "own", op: "no" })).toEqual(["Circe", "Stoner", "Emma"]);
    expect(names({ field: "by", op: "contains", value: "FRA" })).toEqual(["Dune"]);
    expect(names({ field: "by", op: "filled" })).toEqual(["Dune"]);
    expect(names({ field: "title", op: "contains", value: "er" })).toEqual(["Stoner"]);
  });
  it("knows days by where the person is", () => {
    const at = (value: string) => names({ field: "done", op: "in", value });
    expect(at("today")).toEqual(["Dune"]);
    // The week begins on Sunday, December 27.
    expect(at("week")).toEqual(["Dune"]);
    expect(at("month")).toEqual(["Dune", "Circe"]);
    expect(at("year")).toEqual(["Dune", "Circe"]);
    expect(at("past")).toEqual(["Circe", "Emma"]);
    expect(at("ahead")).toEqual(["Dune", "Stoner"]);
    expect(names({ field: "done", op: "before", value: "2026-12-26" })).toEqual(["Emma"]);
    expect(names({ field: "done", op: "after", value: "2026-12-31" })).toEqual(["Stoner"]);
    expect(names({ field: "created", op: "in", value: "today" })).toEqual([]);
    expect(names({ field: "edited", op: "in", value: "today" })).toHaveLength(4);
  });
  it("lets everything through once its field or its choices are gone, and all have to pass", () => {
    expect(names({ field: "lost", op: "filled" })).toHaveLength(4);
    expect(names({ field: "status", op: "any", value: ["lost"] })).toHaveLength(4);
    expect(names({ field: "pages", op: "contains", value: "4" })).toHaveLength(4);
    expect(noteFilterField({ field: "pages", op: "contains", value: "4" }, fields)).toBeNull();
    expect(names({ field: "pages", op: "filled" }, { field: "own", op: "yes" })).toEqual(["Dune"]);
  });
  it("takes only the value its question needs", () => {
    const ok = (filter: object) => noteFilterSchema.safeParse({ field: "f", ...filter }).success;
    expect(ok({ op: "over", value: "4" })).toBe(false);
    expect(ok({ op: "in", value: "soon" })).toBe(false);
    expect(ok({ op: "before", value: "yesterday" })).toBe(false);
    expect(ok({ op: "any", value: [] })).toBe(false);
    expect(ok({ op: "empty", value: "x" })).toBe(false);
    expect(ok({ op: "contains" })).toBe(false);
    const values = { any: ["a"], none: ["a"], contains: "a", over: 1, under: 1 };
    const days = { before: "2026-12-31", after: "2026-12-31", in: "week" };
    for (const op of noteFilterOps)
      expect(ok({ op, value: { ...values, ...days }[op as "any"] })).toBe(true);
  });
});

it("fills in a view kept before there were filters, and refuses two views with one id", () => {
  expect(noteViewSchema.parse({ layout: "board", groupBy: "status" })).toEqual({
    layout: "board",
    groupBy: "status",
    dateBy: null,
    sortBy: "edited",
    descending: true,
    filters: [],
  });
  const tab = { id: "a", name: "Shelf", layout: "shelf" };
  expect(noteViewSchema.safeParse({ tabs: [tab] }).success).toBe(true);
  expect(noteViewSchema.safeParse({ tabs: [tab, tab] }).success).toBe(false);
  expect(noteViewSchema.safeParse({ tabs: [{ ...tab, id: "main" }] }).success).toBe(false);
});

it("keeps a view inside a page through Markdown", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const read = (line: string) => markdownToBlocks(line).map(({ id: _, ...block }) => block);
  const record = { kind: "page", id };
  const shown = { type: "record", record, show: "abc", indent: 0 };
  expect(read(`![Books](nohmi:page/${id}#abc)`)).toEqual([shown]);
  expect(read(`![Books](nohmi:page/${id})`)).toEqual([{ ...shown, show: "main" }]);
  expect(read(`[Books](nohmi:page/${id})`)).toEqual([{ type: "record", record, indent: 0 }]);
  // Only a collection has pages to show.
  expect(read(`![Call](nohmi:task/${id})`)[0]).not.toHaveProperty("show");
  expect(read(`[Books](nohmi:page/${id}#abc)`)[0]?.type).toBe("text");
  expect(blocksToMarkdown([{ ...shown, id: "b" } as never], { title: () => "Books" }).trim()).toBe(
    `![Books](nohmi:page/${id}#abc)`,
  );
});

it("changes only what is said of a view, and clears its name with null", () => {
  const kept = changeNoteView(null, { layout: "board", name: "Reading", groupBy: "status" });
  expect(changeNoteView(kept, { sortBy: "title" })).toEqual({ ...kept, sortBy: "title" });
  expect(changeNoteView(kept, { name: null })).not.toHaveProperty("name");
  const tab = { ...changeNoteView(null), id: "a", name: "Shelf" };
  const two = changeNoteView(kept, { tabs: [tab] });
  expect(changeNoteView(two, { descending: false }).tabs).toEqual([tab]);
  // What a newer release kept is read as a list, and not as an error.
  expect(changeNoteView({ layout: "timeline" } as never)).toMatchObject({ layout: "list" });
});

it("takes a removed choice and a value that no longer fits for nothing", () => {
  const status = {
    id: "status",
    name: "Status",
    type: "select" as const,
    options: [{ id: "new", name: "New" }],
  };
  const many = { ...status, id: "tags", type: "multi_select" as const };
  const pages = [
    { id: "1", properties: { status: "new", tags: ["new", "gone"] } },
    { id: "2", properties: { status: "gone", tags: ["gone"] } },
    { id: "3", properties: { status: 5 as never } },
  ].map((page) => ({
    title: "",
    createdAt: "",
    updatedAt: "",
    ...page,
  })) as unknown as NoteSummary[];
  const pass = (filter: object) =>
    filterNotePages(pages, [filter as never], [status, many], {
      today: "2026-12-31",
      dayOf: (at) => at,
    }).map(({ id }) => id);
  expect(pass({ field: "status", op: "empty" })).toEqual(["2", "3"]);
  expect(pass({ field: "status", op: "any", value: ["gone", "new"] })).toEqual(["1"]);
  expect(pass({ field: "tags", op: "filled" })).toEqual(["1"]);
  expect(pass({ field: "tags", op: "none", value: ["new"] })).toEqual(["2", "3"]);
});

it("keeps a record and the view it shows through HTML", () => {
  const record = { kind: "page" as const, id: "11111111-1111-4111-8111-111111111111" };
  const task = { kind: "task" as const, id: record.id };
  const blocks = [
    { type: "record" as const, id: "a", indent: 0, record, show: "abc" },
    { type: "record" as const, id: "b", indent: 0, record: task },
    { type: "text" as const, id: "c", indent: 0, text: "After" },
  ];
  const back = htmlToBlocks(blocksToHtml(blocks, { title: () => "Books" }));
  expect(back).toEqual(blocks.map((block) => ({ ...block, id: expect.any(String) })));
  expect(htmlToBlocks('<p data-record="x">Words</p>')).toMatchObject([{ text: "Words" }]);
});
