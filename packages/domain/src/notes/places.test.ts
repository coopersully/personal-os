import { describe, expect, it } from "vitest";
import type { NoteBlock } from "./blocks.js";
import {
  linkNoteMention,
  namedInline,
  noteLinkPlaces,
  noteMentionPlaces,
  unlinkNoteMention,
} from "./places.js";

const id = "11111111-1111-4111-8111-111111111111";
const page = { kind: "page" as const, id };
const href = `nohmi:page/${id}`;
const line = (text: string, more: object = {}) =>
  ({ id: "a", indent: 0, type: "text", text, ...more }) as NoteBlock;

describe("where a page links", () => {
  it("gives the sentence around each link", () => {
    expect(
      noteLinkPlaces(
        [line(`Hot days. Alfama is prettier. [The **short** list](${href}) has *prices*. More.`)],
        page,
      ),
    ).toEqual([{ block: "a", before: "", words: "The short list", after: " has prices." }]);
    expect(noteLinkPlaces([line(`Ask Sam about [](${href}) today`)], page, () => "Lisbon")).toEqual(
      [{ block: "a", before: "Ask Sam about ", words: "Lisbon", after: " today" }],
    );
  });
  it("asks for no name it will not show, and takes an id in capitals", () => {
    const names: string[] = [];
    const other = "nohmi:task/22222222-2222-4222-8222-222222222222";
    const places = noteLinkPlaces(
      [
        line(`Do [](${other})`),
        line(`See [it](${href.toUpperCase().replace("NOHMI:PAGE", "nohmi:page")}).`),
      ],
      page,
      ({ id: one }) => {
        names.push(one);
        return "x";
      },
    );
    expect(places).toEqual([{ block: "a", before: "See ", words: "it", after: "." }]);
    expect(names).toEqual([]);
  });
  it("cuts a long sentence between words, and looks into tables", () => {
    const long = "word ".repeat(60);
    const [place] = noteLinkPlaces([line(`${long}[it](${href}) ${long}`)], page);
    expect(place?.before).toMatch(/^…word .*word $/);
    expect(place?.after).toMatch(/word…$/);
    expect(
      noteLinkPlaces([{ id: "t", indent: 0, type: "table", rows: [["x", `[y](${href})`]] }], page),
    ).toEqual([{ block: "t", before: "", words: "y", after: "" }]);
  });
});

describe("where a page names another without a link", () => {
  it("finds whole words in any case, outside links and code", () => {
    const blocks = [
      line("Pick once the shortlist is settled."),
      line("The shortlists, `the shortlist` and [the shortlist](https://a.b)"),
      line("the shortlist", { type: "code", language: "" }),
    ];
    expect(noteMentionPlaces(blocks, "The shortlist")).toEqual([
      { block: "a", before: "Pick once ", words: "the shortlist", after: " is settled." },
    ]);
    expect(noteMentionPlaces([line("a to b")], "to")).toEqual([]);
  });
  it("calls a record in the sentence by its name", () => {
    const task = "nohmi:task/22222222-2222-4222-8222-222222222222";
    const text = `Ask [](${task}) about the short list`;
    expect(noteMentionPlaces([line(text)], "The short list", () => "Sam")).toEqual([
      { block: "a", before: "Ask Sam about ", words: "the short list", after: "" },
    ]);
    expect(namedInline(`**Ask** [](${task})`, () => "Sam")).toBe("Ask Sam");
  });
  it("links the first one and changes nothing else", () => {
    expect(
      linkNoteMention(
        [line("x"), line("the *short* list, the short list")],
        "The short list",
        page,
      ),
    ).toEqual([line("x"), line(`[the *short* list](${href}), the short list`)]);
    const table = {
      id: "t",
      indent: 0,
      type: "table",
      rows: [["Lisbon"], ["Lisbon"]],
    } as NoteBlock;
    expect(linkNoteMention([table], "lisbon", page)).toEqual([
      { ...table, rows: [[`[Lisbon](${href})`], ["Lisbon"]] },
    ]);
    expect(linkNoteMention([line("nothing")], "Lisbon", page)).toBeNull();
  });
  it("takes away one link it made, and leaves the ones that were there", () => {
    const own = line(`[Lisbon](${href}), Lisbon`);
    const linked = line(`[Lisbon](${href}), **[Lisbon](${href})**`);
    expect(unlinkNoteMention([own], [own], page)).toBeNull();
    expect(unlinkNoteMention([line("x"), linked], [line("Lisbon, **Lisbon**")], page)).toEqual([
      line("x"),
      line(`Lisbon, [**Lisbon**](${href})`),
    ]);
    const table = (...rows: string[][]) =>
      ({ id: "t", indent: 0, type: "table", rows }) as NoteBlock;
    const cell = `[Lisbon](${href})`;
    expect(unlinkNoteMention([table([cell, cell])], [table(["Lisbon", cell])], page)).toEqual([
      table(["Lisbon", cell]),
    ]);
    expect(unlinkNoteMention([table([cell])], [table([cell])], page)).toBeNull();
  });
});

it("finds and links a title in a table, and leaves code, links and very short titles alone", () => {
  const target = { kind: "page" as const, id: "11111111-1111-4111-8111-111111111111" };
  const table = {
    id: "t",
    indent: 0,
    type: "table" as const,
    rows: [
      ["Day", "Lisbon"],
      ["Lisbon again", ""],
    ],
  };
  const code = { id: "c", indent: 0, type: "code" as const, language: "", text: "Lisbon" };
  const rule = { id: "d", indent: 0, type: "divider" as const };
  expect(noteMentionPlaces([code, rule, table], "Lisbon")).toHaveLength(2);
  expect(noteMentionPlaces([table], "Lisbon", undefined, 1)).toHaveLength(1);
  const linked = linkNoteMention([code, rule, table], "Lisbon", target);
  expect(linked?.[2]).toEqual({
    ...table,
    rows: [
      ["Day", `[Lisbon](nohmi:page/${target.id})`],
      ["Lisbon again", ""],
    ],
  });
  expect(linkNoteMention([code, rule], "Lisbon", target)).toBeNull();
  expect(linkNoteMention([table], "Li", target)).toBeNull();
  // The capital İ is two letters in lower case, so places would not line up.
  expect(
    noteMentionPlaces([{ ...code, type: "text", text: "İ Lisbon" } as never], "Lisbon"),
  ).toEqual([]);
  const long = "word ".repeat(60);
  const [place] = noteLinkPlaces(
    [{ id: "a", indent: 0, type: "text", text: `${long}[x](nohmi:page/${target.id}) ${long}` }],
    target,
  );
  expect(place?.before).toMatch(/^…/);
  expect(place?.after).toMatch(/…$/);
  expect(
    noteLinkPlaces(
      [{ id: "a", indent: 0, type: "text", text: `[](nohmi:page/${target.id})` }],
      target,
      undefined,
      1,
    ),
  ).toMatchObject([{ words: "Untitled" }]);
});
