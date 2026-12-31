import { describe, expect, it } from "vitest";
import type { NoteBlock } from "./blocks.js";
import { linkNoteMention, noteLinkPlaces, noteMentionPlaces } from "./places.js";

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
});
