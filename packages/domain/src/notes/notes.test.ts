import { describe, expect, it } from "vitest";
import {
  applyNoteEdits,
  blockEnd,
  blocksToHtml,
  blocksToMarkdown,
  escapeInline,
  exampleHasScript,
  htmlToBlocks,
  inlinePieces,
  isSafeNoteHref,
  markdownToBlocks,
  mergeBlocks,
  mergeTitle,
  type NoteBlock,
  type NoteBlockDraft,
  type NoteField,
  newBlockId,
  normalizeBlocks,
  noteBlocksSchema,
  noteExamples,
  noteIconSchema,
  noteRecords,
  noteText,
  noteValueProblem,
  parseInline,
  parseNoteRecordHref,
  plainInline,
  readImage,
  sameBlocks,
  takeTitle,
} from "./index.js";

const record = "11111111-1111-4111-8111-111111111111";
const bare = (blocks: readonly NoteBlock[]) => blocks.map(({ id: _, ...block }) => block);
const text = (id: string, words: string, indent = 0): NoteBlock => ({
  id,
  type: "text",
  text: words,
  indent,
});
const bullet = (id: string, words: string, indent = 0): NoteBlock => ({
  id,
  type: "bullet",
  text: words,
  indent,
});

describe("Markdown", () => {
  it("reads every kind of block", () => {
    const blocks = markdownToBlocks(`# Trip
Two lines
of one paragraph

Setext
---

- one
  - two
      - three
1. first
2) second
- [ ] open
- [x] done

    still inside done

> quoted
> twice

<details><summary>More</summary>

hidden

- item

</details>

after

| a | b |
| --- | :-: |
| 1 | x \\| y |
| 2 |

\`\`\`ts title
const a = 1;
\`\`\`

---
[Renew passport](nohmi:task/${record})
#### Small`);
    expect(bare(blocks)).toEqual([
      { type: "heading", level: 1, text: "Trip", indent: 0 },
      { type: "text", text: "Two lines\nof one paragraph", indent: 0 },
      { type: "heading", level: 2, text: "Setext", indent: 0 },
      { type: "bullet", text: "one", indent: 0 },
      { type: "bullet", text: "two", indent: 1 },
      { type: "bullet", text: "three", indent: 2 },
      { type: "number", text: "first", indent: 0 },
      { type: "number", text: "second", indent: 0 },
      { type: "todo", checked: false, text: "open", indent: 0 },
      { type: "todo", checked: true, text: "done", indent: 0 },
      { type: "text", text: "still inside done", indent: 1 },
      { type: "quote", text: "quoted\ntwice", indent: 0 },
      { type: "toggle", text: "More", indent: 0 },
      { type: "text", text: "hidden", indent: 1 },
      { type: "bullet", text: "item", indent: 1 },
      { type: "text", text: "after", indent: 0 },
      {
        type: "table",
        rows: [
          ["a", "b"],
          ["1", "x | y"],
          ["2", ""],
        ],
        indent: 0,
      },
      { type: "code", language: "ts", text: "const a = 1;", indent: 0 },
      { type: "divider", indent: 0 },
      { type: "record", record: { kind: "task", id: record }, indent: 0 },
      { type: "heading", level: 3, text: "Small", indent: 0 },
    ]);
  });

  it("reads properties, indented code, raw HTML and a summary on its own line", () => {
    expect(
      bare(
        markdownToBlocks(
          "---\ntags: a\n---\n\n    let a\n\n      let b\n\n<div><p>Hi <b>you</b></p></div>\n\n<details>\n<summary>T</summary>\nin\n</details>\n</details>",
        ),
      ),
    ).toEqual([
      { type: "code", language: "yaml", text: "tags: a", indent: 0 },
      { type: "code", language: "", text: "let a\n\n  let b", indent: 0 },
      { type: "text", text: "Hi **you**", indent: 0 },
      { type: "toggle", text: "T", indent: 0 },
      { type: "text", text: "in", indent: 1 },
    ]);
  });

  it("gives back the same page after a round trip, whatever the words look like", () => {
    const words = [
      "",
      "plain",
      "- not a list",
      "\\- already escaped",
      "# not a heading",
      "1. nor this",
      "---",
      "===",
      "> or this",
      "```",
      "[ ] box",
      "\\[x] box",
      "| a |",
      "<div>words</div>",
      "<details>",
      "</details>",
      "<br>",
      "two\nlines",
      "gap\n\nbelow",
      "*a* **b** `c` ~~d~~ [e](https://example.com)",
      `[Mine](nohmi:task/${record})`,
      "trailing \\",
    ];
    const blocks: NoteBlock[] = [];
    for (const [index, line] of words.entries()) {
      const id = `b${index}`;
      blocks.push(text(`${id}t`, line), bullet(`${id}b`, line), text(`${id}n`, line, 1));
      blocks.push({ id: `${id}k`, type: "todo", checked: index % 2 === 0, text: line, indent: 1 });
      blocks.push({ id: `${id}m`, type: "number", text: line, indent: 2 });
      blocks.push({ id: `${id}q`, type: "quote", text: line, indent: 0 });
      blocks.push({ id: `${id}c`, type: "code", language: "js", text: line, indent: 0 });
      blocks.push({ id: `${id}g`, type: "toggle", text: line, indent: 0 });
      blocks.push(bullet(`${id}i`, line, 1), { id: `${id}d`, type: "divider", indent: 0 });
      blocks.push({
        id: `${id}l`,
        type: "table",
        rows: [
          [line || "h", "\\"],
          ["a|b", line],
        ],
        indent: 0,
      });
    }
    // `<br>` on its own is an empty line.
    const expected = bare(normalizeBlocks(blocks)).map((block): NoteBlockDraft => {
      if (block.type === "table")
        return {
          ...block,
          rows: block.rows.map((row) => row.map((cell) => cell.replace("<br>", "\n").trim())),
        };
      if (block.type === "toggle" || block.type === "code") return block;
      return "text" in block && block.text === "<br>" ? { ...block, text: "" } : block;
    });
    const read = bare(markdownToBlocks(blocksToMarkdown(blocks)));
    for (const [index, block] of expected.entries()) {
      const got = read[index];
      if (block.type === "toggle" && block.text.includes("\n") && got?.type === "toggle")
        expect(got.text.replaceAll("<br>", "\n")).toBe(block.text);
      else if (block.type !== "toggle" || block.text !== "<br>") expect(got).toEqual(block);
    }
    expect(read).toHaveLength(expected.length);
  });

  it("numbers lists again under each parent and names records", () => {
    expect(
      blocksToMarkdown(
        [
          { id: "a", type: "number", text: "a", indent: 0 },
          { id: "b", type: "number", text: "b", indent: 1 },
          { id: "c", type: "number", text: "c", indent: 0 },
          { id: "d", type: "number", text: "d", indent: 1 },
          { id: "e", type: "record", record: { kind: "goal", id: record }, indent: 0 },
          { id: "f", type: "record", record: { kind: "mail", id: record }, indent: 0 },
          { id: "g", type: "code", language: "md", text: "```\nx\n```", indent: 0 },
        ],
        { title: ({ kind }) => (kind === "goal" ? "Run [5k]" : null) },
      ),
    ).toBe(
      `1. a\n    1. b\n2. c\n    1. d\n\n[Run \\[5k\\]](nohmi:goal/${record})\n\n[Email](nohmi:mail/${record})\n\n\`\`\`\`md\n\`\`\`\nx\n\`\`\`\n\`\`\`\`\n`,
    );
    expect(blocksToMarkdown([])).toBe("");
  });

  it.each([299, 300, 301, 345])(
    "preserves every character of a %i-character imported title",
    (length) => {
      const text = `${"a".repeat(length - 2)}🪴`;
      for (const input of [
        markdownToBlocks(`# **${text}**\n\nBring lunch`),
        htmlToBlocks(`<h1><strong>${text}</strong></h1><p>Bring lunch</p>`),
      ]) {
        const { title, blocks } = takeTitle(input);
        expect(title.length).toBeLessThanOrEqual(300);
        expect(title).toBe(length === 301 ? "a".repeat(299) : text.slice(0, 300));
        expect(blocks).toEqual(length > 300 ? input : input.slice(1));
        expect(blocksToMarkdown(blocks)).toContain("Bring lunch");
        if (length > 300) expect(blocksToMarkdown(blocks)).toContain(text);
      }
    },
  );

  it("takes a title from a leading heading only", () => {
    expect(takeTitle(markdownToBlocks("# My *plan*\n\nwords"))).toMatchObject({
      title: "My plan",
      blocks: [{ text: "words" }],
    });
    expect(takeTitle(markdownToBlocks("words"))).toMatchObject({ title: "", blocks: [{}] });
  });
});

describe("inline Markdown", () => {
  it("reads marks, links and the few tags", () => {
    expect(
      parseInline(
        'a **b *c*** `d*` ``e`f`` ~~g~~ [h **i**](https://x.co "t") <u>j</u><br>k https://y.co/a. <mailto:me@x.co> _l_ m_n_o __p__',
      ),
    ).toEqual([
      { text: "a " },
      { text: "b ", bold: true },
      { text: "c", bold: true, italic: true },
      { text: " " },
      { text: "d*", code: true },
      { text: " " },
      { text: "e`f", code: true },
      { text: " " },
      { text: "g", strike: true },
      { text: " " },
      { text: "h ", href: "https://x.co" },
      { text: "i", bold: true, href: "https://x.co" },
      { text: " " },
      { text: "j", u: true },
      { text: "\nk " },
      { text: "https://y.co/a", href: "https://y.co/a" },
      { text: ". " },
      { text: "mailto:me@x.co", href: "mailto:me@x.co" },
      { text: " " },
      { text: "l", italic: true },
      { text: " m_n_o " },
      { text: "p", bold: true },
    ]);
  });

  it("leaves marks that never close, and unsafe links, as words", () => {
    for (const words of [
      "2 * 3 * 4",
      "**open",
      "`tick",
      "[x](javascript:alert(1))",
      "<u>open",
      "[a]",
      "a < b",
    ])
      expect(parseInline(words)).toEqual([{ text: words }]);
    expect(isSafeNoteHref("javascript:alert(1)")).toBe(false);
    expect(plainInline("\\*a\\* **b**")).toBe("*a* b");
    expect(parseInline("![pic](https://x.co/a.png)")).toEqual([
      { text: "pic", href: "https://x.co/a.png" },
    ]);
    expect(parseInline("[](https://x.co)")).toEqual([
      { text: "https://x.co", href: "https://x.co" },
    ]);
  });

  it("escapes words so they mean themselves", () => {
    const words = "*a* _b_ `c` [d](e) <u> ~~f~~ \\ g";
    expect(plainInline(escapeInline(words))).toBe(words);
  });

  it("stays quick on a long line of marks that never close", () => {
    const started = performance.now();
    parseInline("*a ".repeat(6000) + "[".repeat(2000) + "`".repeat(3) + "<u>".repeat(500));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("HTML", () => {
  it("reads a page into blocks and drops what runs", () => {
    const blocks =
      htmlToBlocks(`<!doctype html><html><head><title>No</title><style>a{}</style></head><body onload="x()">
<!-- no --><h1>Plan &amp; more</h1><script>alert(1)</script>
<p>Some <strong>bold </strong>and <em>soft</em> <a href="https://x.co/a(b)">link</a><a href="javascript:x()">bad</a><br>next *star*</p>
<ul><li><p>one</p><ul><li>two</li></ul></li><li><input type="checkbox" checked> done</li></ul>
<ol><li>first</li></ol>
<blockquote><p>said</p><p>twice</p></blockquote>
<pre><code class="language-js">if (a &lt; b) {
  c();
}</code></pre>
<table><tr><th>h</th><th>i</th></tr><tr><td>1</td></tr></table>
<details><summary>More</summary><p>in</p></details>
<hr><img src="https://x.co/a.png" alt="A pic"><img src="data:x">
<p><code>a\`b</code> <kbd>K</kbd> <s>old</s> &#8364;&#x20AC;&bogus;</p><p> </p></body></html>`);
    expect(bare(blocks)).toEqual([
      { type: "heading", level: 1, text: "Plan & more", indent: 0 },
      {
        type: "text",
        text: "Some **bold** and *soft* [link](https://x.co/a%28b%29)bad\nnext \\*star\\*",
        indent: 0,
      },
      { type: "bullet", text: "one", indent: 0 },
      { type: "bullet", text: "two", indent: 1 },
      { type: "todo", checked: true, text: "done", indent: 0 },
      { type: "number", text: "first", indent: 0 },
      { type: "quote", text: "said\ntwice", indent: 0 },
      { type: "code", language: "js", text: "if (a < b) {\n  c();\n}", indent: 0 },
      {
        type: "table",
        rows: [
          ["h", "i"],
          ["1", ""],
        ],
        indent: 0,
      },
      { type: "toggle", text: "More", indent: 0 },
      { type: "text", text: "in", indent: 1 },
      { type: "divider", indent: 0 },
      { type: "text", text: "[A pic](https://x.co/a.png)", indent: 0 },
      { type: "text", text: "`` a`b `` <kbd>K</kbd> ~~old~~ €€&bogus;", indent: 0 },
    ]);
  });

  it("carries a mark across blocks and survives broken markup", () => {
    expect(bare(htmlToBlocks("<b>one<p>two</p></b></i><li>loose<table></table><pre>x"))).toEqual([
      { type: "text", text: "**one**", indent: 0 },
      { type: "text", text: "**two**", indent: 0 },
      { type: "bullet", text: "loose", indent: 0 },
      { type: "code", language: "", text: "x", indent: 0 },
    ]);
    expect(htmlToBlocks("a < b <")).toMatchObject([{ text: "a \\< b \\<" }]);
  });

  it("reads pictures, cells and stray endings without losing words", () => {
    const read = (html: string) => bare(htmlToBlocks(html));
    expect(read(`<br><img src="https://x.co/a.png"><img src="x.png" alt="no">`)).toMatchObject([
      { type: "text", text: expect.stringContaining("Image](https://x.co/a.png)") },
    ]);
    // An ending without its beginning closes nothing.
    expect(read("<ul><li>a</ol></details><li>b</ul>")).toMatchObject([
      { type: "bullet", text: "a", indent: 0 },
      { type: "bullet", text: "b", indent: 0 },
    ]);
    // Only a checkbox at the start of an item makes it a to-do.
    expect(read(`<ul><li>a <input type="checkbox"></li></ul><input type="text">`)).toMatchObject([
      { type: "bullet" },
    ]);
    expect(
      read("<table><tr></tr><tr><td>one<hr>two</td><td><code>a`b</code></td></tr></table>"),
    ).toMatchObject([{ type: "table", rows: [["one\ntwo", expect.stringContaining("a`b")]] }]);
  });

  it("writes every mark, an open to-do and code without a language", () => {
    const html = blocksToHtml(
      markdownToBlocks("- [ ] **a** _b_ ~~c~~ `d`\n\n```\ne\n```\n\nTitle\n===\n\nPart\n---"),
    );
    expect(html).toContain('<input type="checkbox" disabled> ');
    for (const mark of ["<strong>a</strong>", "<em>b</em>", "<s>c</s>", "<code>d</code>"])
      expect(html).toContain(mark);
    expect(html).toContain("<pre><code>e</code></pre>");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<h2>Part</h2>");
  });

  it("writes clean HTML that reads back, with every word escaped", () => {
    const blocks = markdownToBlocks(
      `## <script>\n\n- a\n  - b\n- [x] c\n1. d\n\n> e\n\n| f |\n| --- |\n| **g** |\n\n\`\`\`html\n<b>\n\`\`\`\n\n<details><summary>h</summary>\n\ni\n\n</details>\n\n---\n\n[x](nohmi:task/${record})\n\n[j](https://x.co)`,
    );
    const html = blocksToHtml(blocks, { title: () => 'Pay "rent"' });
    expect(html).toContain("<h2>&lt;script&gt;</h2>");
    expect(html).toContain(`<a href="nohmi:task/${record}">Pay &quot;rent&quot;</a>`);
    expect(html).toContain('<pre><code class="language-html">&lt;b&gt;</code></pre>');
    expect(html).not.toContain("<script>");
    expect(blocksToHtml([blocks.at(-2) as NoteBlock])).toContain(">Task</a>");
    const kinds = (list: readonly NoteBlock[]) =>
      list.map(({ type, indent }) => `${type}${indent}`);
    expect(kinds(htmlToBlocks(html)).filter((kind) => kind !== "text0")).toEqual(
      kinds(blocks).filter((kind) => kind !== "text0"),
    );
  });
});

describe("blocks", () => {
  it("fixes ids used twice and depth nothing holds", () => {
    const blocks = noteBlocksSchema.parse([
      text("a", "x", 3),
      bullet("a", "y", 5),
      bullet("c", "z", 7),
      text("d", "in", 1),
      text("e", "out"),
    ]);
    expect(blocks.map(({ indent }) => indent)).toEqual([0, 0, 1, 1, 0]);
    expect(new Set(blocks.map(({ id }) => id)).size).toBe(5);
    expect(blockEnd(blocks, 1)).toBe(4);
    expect(blockEnd(blocks, 0)).toBe(1);
    expect(newBlockId()).toMatch(/^[a-z0-9]{12}$/);
  });

  it("refuses a page over the limits in words a person can act on", () => {
    const long = Array.from({ length: 21 }, (_, index) => text(`b${index}`, "x".repeat(20_000)));
    expect(noteBlocksSchema.safeParse(long).error?.issues[0]?.message).toMatch(/too long/);
  });

  it("finds words and records, but not records in code", () => {
    const blocks: NoteBlock[] = [
      text("a", `See [it](nohmi:page/${record})`),
      { id: "b", type: "record", record: { kind: "page", id: record }, indent: 0 },
      { id: "c", type: "code", language: "", text: `[it](nohmi:goal/${record})`, indent: 0 },
      { id: "d", type: "table", rows: [["one", "two"]], indent: 0 },
      { id: "e", type: "divider", indent: 0 },
    ];
    expect(noteRecords(blocks)).toEqual([{ kind: "page", id: record }]);
    expect(noteText(blocks)).toContain("one two");
    expect(parseNoteRecordHref("nohmi:thing/1")).toBeNull();
  });

  it("groups code that belongs together", () => {
    const code = (id: string, language: string, words = "x"): NoteBlock => ({
      id,
      type: "code",
      language,
      text: words,
      indent: 0,
    });
    const examples = noteExamples([
      code("a", "html"),
      code("b", "CSS"),
      code("c", "typescript"),
      code("d", "html", "<p onclick='x()'>"),
      code("e", "python"),
      code("f", "css"),
      text("g", ""),
      code("h", "js", " "),
    ]);
    expect([...examples.keys()]).toEqual(["c", "d", "f"]);
    expect(examples.get("c")?.map(({ language }) => language)).toEqual(["html", "css", "ts"]);
    expect([...examples.values()].map(exampleHasScript)).toEqual([true, true, false]);
  });

  it("checks a value against its field", () => {
    const field = (type: NoteField["type"]): NoteField => ({
      id: "f",
      name: "Status",
      type,
      options: [{ id: "o", name: "Open" }],
    });
    const good = {
      text: "a",
      number: 1,
      date: "2026-12-25",
      checkbox: true,
      url: "https://x.co",
      select: "o",
      multi_select: ["o"],
    };
    const bad = {
      text: 1,
      number: "1",
      date: "soon",
      checkbox: "yes",
      url: "x",
      select: "z",
      multi_select: ["z"],
    };
    for (const type of Object.keys(good) as NoteField["type"][]) {
      expect(noteValueProblem(field(type), good[type])).toBeNull();
      expect(noteValueProblem(field(type), bad[type])).toContain("Status");
    }
  });
});

describe("merging", () => {
  const base = [text("a", "one"), text("b", "two"), text("c", "three")];
  const words = (blocks: readonly NoteBlock[]) =>
    blocks.map((block) => ("text" in block ? block.text : ""));

  it("joins edits to different blocks, additions and deletions", () => {
    const mine = [text("a", "ONE"), text("m", "mine"), text("b", "two"), text("c", "three")];
    const theirs = [text("a", "one"), text("c", "THREE"), text("t", "theirs")];
    expect(words(mergeBlocks(base, mine, theirs))).toEqual(["ONE", "mine", "THREE", "theirs"]);
  });

  it("keeps both texts when both sides changed a block, and an edit over a deletion", () => {
    expect(
      words(
        mergeBlocks(
          base,
          [text("a", "mine"), text("b", "two")],
          [text("a", "theirs"), text("b", "two"), text("c", "more")],
        ),
      ),
    ).toEqual(["mine", "theirs", "two", "more"]);
    expect(words(mergeBlocks(base, [text("a", "kept")], []))).toEqual(["kept"]);
    expect(words(mergeBlocks([], [text("a", "one two")], [text("a", "one")]))).toEqual(["one two"]);
    expect(words(mergeBlocks([], [], [text("z", "new")]))).toEqual(["new"]);
    const divider: NoteBlock = { id: "a", type: "divider", indent: 0 };
    expect(mergeBlocks(base, [text("a", "x")], [divider])).toHaveLength(2);
  });

  it("takes the title that changed", () => {
    expect(mergeTitle("a", "a", "b")).toBe("b");
    expect(mergeTitle("a", "c", "b")).toBe("c");
  });
});

describe("edits by block id", () => {
  const page = [
    bullet("a", "a"),
    bullet("b", "b", 1),
    { ...text("c", "c") },
    { id: "d", type: "todo", checked: false, text: "d", indent: 0 } as NoteBlock,
  ];
  const run = (...edits: Parameters<typeof applyNoteEdits>[1]) =>
    applyNoteEdits(page, edits).map(
      (block) => `${block.indent}${"text" in block ? block.text : block.type}`,
    );

  it("adds, replaces, moves, removes and checks", () => {
    expect(run({ action: "add", markdown: "x", at: "start" })[0]).toBe("0x");
    expect(run({ action: "add", markdown: "x", at: "end" }).at(-1)).toBe("0x");
    expect(run({ action: "add", markdown: "- x", at: { after: "b" } })).toEqual([
      "0a",
      "1b",
      "1x",
      "0c",
      "0d",
    ]);
    expect(
      applyNoteEdits(page, [{ action: "replace", blockId: "c", markdown: "## x\n\ny" }]).map(
        ({ id }) => id,
      )[2],
    ).toBe("c");
    expect(run({ action: "replace", blockId: "c", markdown: "" })).toEqual(["0a", "1b", "0d"]);
    expect(run({ action: "move", blockId: "a", at: "end" })).toEqual(["0c", "0d", "0a", "1b"]);
    expect(run({ action: "remove", blockId: "a" })).toEqual(["0c", "0d"]);
    expect(
      applyNoteEdits(page, [{ action: "check", blockId: "d", checked: true }])[3],
    ).toMatchObject({ checked: true });
  });

  it("explains an edit it can't make", () => {
    expect(() => run({ action: "remove", blockId: "z" })).toThrow(/Read the page again/);
    expect(() => run({ action: "check", blockId: "a", checked: true })).toThrow(/not a to-do/);
    expect(() => run({ action: "move", blockId: "a", at: { after: "b" } })).toThrow(
      /inside itself/,
    );
  });
});

describe("words over the limits of one block", () => {
  const long = "word ".repeat(9_000).trim();
  const joined = (blocks: readonly NoteBlock[]) => noteText(blocks).replace(/\s+/g, " ");

  it("go on in the next block, from HTML and from Markdown", () => {
    for (const blocks of [
      htmlToBlocks(`<p>${long}</p>`),
      htmlToBlocks(`<p>${"<b>word</b> ".repeat(5_000)}</p>`),
      htmlToBlocks(`<pre>${long.replaceAll("word word", "word\nword")}</pre>`),
      markdownToBlocks(long),
    ]) {
      expect(blocks.length).toBeGreaterThan(1);
      expect(noteBlocksSchema.safeParse(blocks).success).toBe(true);
    }
    expect(joined(markdownToBlocks(long))).toBe(long);
    expect(joined(htmlToBlocks(`<p>${long}</p>`))).toBe(long);
    const faces = "😀".repeat(15_000);
    expect(noteText(markdownToBlocks(faces)).replaceAll("\n", "")).toBe(faces);
  });

  it("split a table by its rows and its columns, and keep a long cell's words", () => {
    const wide = Array.from({ length: 30 }, (_, index) => `c${index}`);
    const blocks = markdownToBlocks(
      [wide, wide.map(() => "---"), ...Array.from({ length: 450 }, () => wide)]
        .map((cells) => `| ${cells.join(" | ")} |`)
        .join("\n"),
    );
    expect(noteBlocksSchema.safeParse(blocks).success).toBe(true);
    expect(blocks).toHaveLength(9);
    expect(blocks.flatMap((block) => (block.type === "table" ? block.rows : [])).length).toBe(
      3 * (450 + 3),
    );
    const cell = htmlToBlocks(`<table><tr><td>${"a".repeat(4_500)}</td></tr></table>`);
    expect(noteText(cell).replaceAll("\n", "")).toHaveLength(4_500);
  });
});

describe("input made to break a page", () => {
  it("reads a Markdown line of nothing but space in a moment", () => {
    const space = "\t".repeat(100_000);
    for (const line of [
      `#${space}a\u2028b`,
      `-${space}a\u2028b`,
      `- [ ]${space}a\u2028b`,
      `\`\`\`${space}\`a`,
      `${"~".repeat(100_000)}\`a`,
      `<details>${space}a`,
    ]) {
      const started = performance.now();
      const blocks = markdownToBlocks(line);
      expect(performance.now() - started, line.slice(0, 9)).toBeLessThan(1_000);
      expect(blocks.length).toBeGreaterThan(0);
    }
  });

  it("leaves no tag behind when one is written inside another", () => {
    const [block] = htmlToBlocks("<pre>a <b title='>'>b</b> &lt;i&gt; 1 < 2</pre>");
    expect(block).toMatchObject({ type: "code", text: "a b <i> 1 < 2" });
  });

  it("is read in a moment, whatever is left open or repeated", () => {
    const many = 100_000;
    for (const piece of [
      "<svg/>",
      "<table/>",
      "<a ",
      '<a "',
      "<a '\">",
      "<",
      "<!",
      "<!-- ",
      "<svg ",
      "<svg>",
      "<table><tr><td>",
      "<pre><",
      "<code>",
      "<ul>",
      "<ul><li>",
      '<a href="https://a.co">',
      "<b>x</b>",
    ]) {
      const started = performance.now();
      const blocks = htmlToBlocks(piece.repeat(many));
      expect(performance.now() - started, piece).toBeLessThan(4_000);
      expect(Array.isArray(blocks)).toBe(true);
    }
  });

  it("keeps the words around broken tags", () => {
    expect(bare(htmlToBlocks('<p title="it\'s > fine">one</p><svg/><p>two</p>'))).toMatchObject([
      { text: "one" },
      { text: "two" },
    ]);
    expect(noteText(htmlToBlocks('<p>one</p><p title="open>two</p><p>three</p>'))).toBe(
      "one\ntwo\nthree",
    );
    expect(noteText(htmlToBlocks("one <a two"))).toBe("one \\<a two");
    expect(noteText(htmlToBlocks("a < b <![CDATA[x]]><!doctype html> c"))).toBe("a \\< b c");
    expect(noteText(htmlToBlocks("<svg><svg/><path></svg>after"))).toBe("after");
    expect(noteText(htmlToBlocks("<svg><path"))).toBe("");
    expect(bare(htmlToBlocks("<svg><svg"))).toEqual([]);
  });

  it("drops what the database can't store", () => {
    const [block] = noteBlocksSchema.parse([text("a", "a\0b\uD83D c😀")]);
    expect(block).toMatchObject({ text: "ab c😀" });
    expect(noteText(htmlToBlocks("a&#xD83D;b&#0;c"))).toBe("abc");
  });

  it("refuses more blocks than a page holds before placing them", () => {
    expect(() =>
      applyNoteEdits([], [{ action: "add", markdown: "-\n".repeat(150_000), at: "end" }]),
    ).toThrow(/up to 2000 blocks/);
  });
});

it("compares blocks by what they hold, not by the order of their keys", () => {
  const one: NoteBlock = { id: "a", type: "todo", text: "x", checked: true, indent: 0 };
  const other = { indent: 0, checked: true, text: "x", type: "todo", id: "a" } as NoteBlock;
  expect(sameBlocks([one], [other])).toBe(true);
  expect(sameBlocks([one], [{ ...one, checked: false }])).toBe(false);
  expect(sameBlocks([one], [])).toBe(false);
});

describe("pasted pages and files that are not tidy", () => {
  it("reads checkboxes, toggles, uneven tables and unsafe links from a web page", () => {
    expect(
      bare(
        htmlToBlocks(
          [
            '<ul><li><input type="checkbox" checked> Pack</li><li><input type=checkbox> Book</li></ul>',
            "<details><summary>More</summary><p>Inside</p></details>",
            "<table><tr><th>A</th><th>B</th></tr><tr><td>1</td></tr></table>",
            '<p><a href="javascript:x()">bad</a> <a href="https://example.com">good</a></p>',
            '<img src="https://example.com/a.png"><img src="data:x" alt="no">',
            "<blockquote><p>One</p><p>Two</p></blockquote><hr>",
          ].join(""),
        ),
      ),
    ).toEqual([
      { type: "todo", checked: true, text: "Pack", indent: 0 },
      { type: "todo", checked: false, text: "Book", indent: 0 },
      { type: "toggle", text: "More", indent: 0 },
      { type: "text", text: "Inside", indent: 1 },
      {
        type: "table",
        rows: [
          ["A", "B"],
          ["1", ""],
        ],
        indent: 0,
      },
      { type: "text", text: "bad [good](https://example.com)", indent: 0 },
      { type: "text", text: "[Image](https://example.com/a.png)", indent: 0 },
      { type: "quote", text: "One\nTwo", indent: 0 },
      { type: "divider", indent: 0 },
    ]);
  });
  it("closes what a page left open and ignores ends without a start", () => {
    expect(
      bare(htmlToBlocks("</ul></details></summary><ol><li>One<li>Two</ol></h2>Tail<h5>Small</h5>")),
    ).toEqual([
      { type: "number", text: "One", indent: 0 },
      { type: "number", text: "Two", indent: 0 },
      { type: "text", text: "Tail", indent: 0 },
      { type: "heading", level: 3, text: "Small", indent: 0 },
    ]);
  });
  it("reads properties, underlined titles, tabbed code and toggles from Markdown", () => {
    expect(
      bare(
        markdownToBlocks(
          [
            "---",
            "title: Trip",
            "---",
            "Plan",
            "===",
            "Next",
            "---",
            "",
            "\tcode",
            "",
            "    more",
            "",
            "<details>",
            "<summary>Why</summary>",
            "",
            "Because",
            "</details>",
            "</details>",
          ].join("\n"),
        ),
      ),
    ).toEqual([
      { type: "code", language: "yaml", text: "title: Trip", indent: 0 },
      { type: "heading", level: 1, text: "Plan", indent: 0 },
      { type: "heading", level: 2, text: "Next", indent: 0 },
      { type: "code", language: "", text: "code\n\nmore", indent: 0 },
      { type: "toggle", text: "Why", indent: 0 },
      { type: "text", text: "Because", indent: 1 },
    ]);
  });
  it("leaves words alone that only look like formatting", () => {
    for (const words of ["2 * 3 * 4", "snake_case_name", "**open", "a ~~ b", "[no link]", "![x"])
      expect(plainInline(words)).toBe(words);
  });
});

describe("a page's icon", () => {
  it("is one emoji or one of nohmi's icons", () => {
    for (const icon of ["🌱", "✈️", "❤️", "👍🏽", "👨‍👩‍👧", "🇵🇹", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "1️⃣", "©️", "travel"])
      expect(noteIconSchema.parse(icon)).toBe(icon);
  });
  it("turns a word that means one of them into it, and refuses the rest", () => {
    expect(noteIconSchema.parse(" book ")).toBe("education");
    expect(noteIconSchema.parse("Trip")).toBe("travel");
    for (const icon of ["zebra", "🌱🌱", "🇵", "🌱 x", "12", "️", "日"])
      expect(noteIconSchema.safeParse(icon).error?.issues[0]?.message).toContain("Use one emoji");
  });
});

it("carries rare marks, code with ticks in it and checks through HTML", () => {
  const line = (id: string, text: string, more: object = {}) =>
    ({ id, indent: 0, type: "text", text, ...more }) as NoteBlock;
  const html = blocksToHtml([
    line("a", "<u>under</u> H<sub>2</sub>O"),
    line("b", "Do", { type: "todo", checked: true }),
    line("c", "One", { type: "number" }),
    line("d", "Two", { type: "number" }),
  ]);
  expect(html).toContain("<u>under</u>");
  expect(html).toContain("H<sub>2</sub>O");
  const texts = htmlToBlocks("<p><code>a ` b</code> and <code>plain</code></p>").map((block) =>
    "text" in block ? block.text : block.type,
  );
  expect(texts).toEqual(["`` a ` b `` and `plain`"]);
  expect(markdownToBlocks("---\nnot: closed\n")).not.toHaveLength(0);
  expect(markdownToBlocks("---\n\ntext\n---")).toHaveLength(2);
  expect(markdownToBlocks("| a |")).toHaveLength(1);
  expect(markdownToBlocks("<details>")).not.toHaveLength(0);
});

describe("pictures", () => {
  const file = "11111111-1111-4111-8111-111111111111";
  const picture = (caption: string): NoteBlock => ({
    id: "p",
    indent: 0,
    type: "image",
    file,
    width: 1200,
    height: 800,
    caption,
  });

  it("reads and writes one in Markdown and HTML", () => {
    for (const caption of ["", "A view of the [old] town \\ river", 'Two "quotes" & <b>']) {
      const page = [picture(caption)];
      expect(bare(markdownToBlocks(blocksToMarkdown(page)))).toEqual(bare(page));
      expect(bare(htmlToBlocks(blocksToHtml(page)))).toEqual(bare(page));
    }
    expect(blocksToMarkdown([picture("Alfama")])).toBe(`![Alfama](nohmi:file/${file}#1200x800)\n`);
    // Words that only look like one stay words.
    const words = {
      id: "a",
      indent: 0,
      type: "text",
      text: `![x](nohmi:file/${file}#1x1)`,
    } as const;
    expect(bare(markdownToBlocks(blocksToMarkdown([words])))).toEqual(bare([words]));
    for (const href of [`nohmi:file/${file}`, `nohmi:file/${file}#0x5`, "nohmi:file/x#1x1"])
      expect(markdownToBlocks(`![x](${href})`)[0]).toMatchObject({ type: "text" });
    expect(noteText([picture("Alfama")])).toBe("Alfama");
    expect(noteRecords([picture(`[a](nohmi:page/${file})`)])).toEqual([]);
  });

  it("shows the source in pieces that look like what they mean", () => {
    const look = (source: string) =>
      inlinePieces(source).map(({ text: words, sign, ...style }) =>
        sign ? `·${words}·` : `${words}${Object.keys(style).join("")}`,
      );
    expect(look("a **b *c*** d")).toEqual([
      "a ",
      "·**·",
      "b bold",
      "·*·",
      "cbolditalic",
      "·***·",
      " d",
    ]);
    expect(look("[to **x**](https://a.example) \\* `` a`b `` 2*3")).toEqual([
      "·[·",
      "to href",
      "·**·",
      "xhrefbold",
      "·**](https://a.example)·",
      " ",
      "·\\·",
      "* ",
      "·``·",
      " a`b code",
      "·``·",
      " 2*3",
    ]);
    expect(look("[](nohmi:page/1)<br><u>k</u>")).toEqual([
      "·[](nohmi:page/1)<br><u>·",
      "ku",
      "·</u>·",
    ]);
    expect(look("<https://b.example> https://c.example.")).toEqual([
      "·<·",
      "https://b.examplehref",
      "·>·",
      " ",
      "https://c.examplehref",
      ".",
    ]);
    // Whatever is written, the pieces are the source and their words are what is read.
    const parts = ["**", "*", "_", "~~", "`", "``", "[", "](", ")", "https://a.b", "<u>", "</u>"];
    const bits = [...parts, "<br>", "\\", " ", "a", "b", "é", "\n", "<https://c.d>"];
    let seed = 7;
    const next = (most: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % most;
    };
    for (let n = 0; n < 3000; n += 1) {
      const source = Array.from({ length: 1 + next(14) }, () => bits[next(bits.length)]).join("");
      expect(
        inlinePieces(source)
          .map((piece) => piece.text)
          .join(""),
      ).toBe(source);
    }
  });

  it("knows what a picture is from its bytes", () => {
    const bytes = (...parts: (string | number[])[]) => {
      const all = parts.flatMap((part) =>
        typeof part === "string" ? [...part].map((char) => char.charCodeAt(0)) : part,
      );
      return Uint8Array.from([...all, ...Array(Math.max(0, 40 - all.length)).fill(0)]);
    };
    const png = (width: number[]) =>
      bytes([0x89], "PNG", [13, 10, 26, 10, 0, 0, 0, 13], "IHDR", width, [0, 0, 3, 32]);
    expect(readImage(png([0, 0, 4, 176]))).toEqual({ type: "image/png", width: 1200, height: 800 });
    expect(readImage(png([0, 0, 0, 0]))).toBeNull();
    expect(readImage(png([9, 0, 0, 0]))).toBeNull();
    // Small to send, but too large to unfold.
    expect(readImage(png([0, 0, 0x27, 0x10]))).toBeNull();
    expect(readImage(bytes("GIF89a", [176, 4, 32, 3]))).toEqual({
      type: "image/gif",
      width: 1200,
      height: 800,
    });
    const webp = (kind: string, rest: number[]) =>
      readImage(bytes("RIFF", [0, 0, 0, 0], "WEBP", kind, rest));
    const size = { type: "image/webp", width: 1200, height: 800 };
    expect(webp("VP8 ", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 176, 4, 32, 3])).toEqual(size);
    expect(webp("VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 175, 4, 0, 31, 3, 0])).toEqual(size);
    // 1199 and 799, fourteen bits each.
    const packed = 1199 | (799 << 14);
    const four = [0, 8, 16, 24].map((by) => (packed >>> by) & 0xff);
    expect(webp("VP8L", [0, 0, 0, 0, 0x2f, ...four])).toEqual(size);
    expect(webp("ICCP", [])).toBeNull();
    // A JPEG with a comment, a stray fill byte and a mark on its own before its size.
    const jpeg = (...rest: number[]) => readImage(bytes([0xff, 0xd8, ...rest]));
    const frame = [0xff, 0xc2, 0, 17, 8, 3, 32, 4, 176];
    expect(jpeg(0xff, 0xfe, 0, 4, 1, 2, 0xff, 0xff, 0x01, ...frame)).toEqual({
      type: "image/jpeg",
      width: 1200,
      height: 800,
    });
    expect(jpeg(0xff, 0xc4, 0, 3, 0, 7)).toBeNull();
    expect(jpeg(0xff, 0xfe, 0, 200)).toBeNull();
    expect(readImage(bytes("<svg>"))).toBeNull();
    expect(readImage(new Uint8Array(4))).toBeNull();
  });
});
