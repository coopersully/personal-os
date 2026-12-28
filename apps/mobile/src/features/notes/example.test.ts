import { describe, expect, it } from "vitest";
import { buildExample, exampleDocument, examplePolicy, readExampleMessage } from "./example";
import { highlight, languageName } from "./highlight";

const plain = (code: string) => code;
const joined = (source: string, language: string) =>
  highlight(source, language)
    .map(({ text }) => text)
    .join("");
const tones = (source: string, language: string) =>
  highlight(source, language).flatMap(({ text, tone }) => (tone ? [`${tone}:${text}`] : []));

describe("an example's document", () => {
  it("puts its rules before anything the example wrote", () => {
    const html = exampleDocument(
      [
        {
          language: "html",
          text: "<!doctype html><html><head><title>x</title></head><body><p>Hi</p></body></html>",
        },
        { language: "css", text: "p { color: red } </style><script>bad()</script>" },
        { language: "js", text: "console.log('</script><!--')" },
      ],
      plain,
    );
    expect(html.indexOf(examplePolicy)).toBeLessThan(html.indexOf("<p>Hi</p>"));
    expect(html.match(/<head>/g)).toHaveLength(1);
    expect(html).not.toContain("</style><script>bad()");
    expect(html).toContain("console.log('\\x3C/script>\\x3C!--')");
    expect(html.indexOf("<p>Hi</p>")).toBeLessThan(html.indexOf("console.log('"));
  });
  it("lets nothing reach the network", () => {
    expect(examplePolicy).toContain("default-src 'none'");
    expect(examplePolicy).not.toMatch(/connect-src|https?:|\*/);
  });
  it("takes the types out of TypeScript and says what it could not read", async () => {
    const built = await buildExample([{ language: "ts", text: "const n: number = 1 as number;" }]);
    expect("html" in built && built.html).toContain("const n = 1 ;");
    expect(await buildExample([{ language: "ts", text: "const = ;" }])).toHaveProperty("problem");
    expect(await buildExample([{ language: "css", text: "p{}" }])).toHaveProperty("html");
  });
  it("reads only its own messages", () => {
    const from = "nohmi-example";
    expect(readExampleMessage({ from, type: "log", level: "warn", text: "x" })).toEqual({
      type: "log",
      level: "warn",
      text: "x",
    });
    expect(readExampleMessage(JSON.stringify({ from, type: "height", height: 9e9 }))).toEqual({
      type: "height",
      height: 4_000,
    });
    expect(readExampleMessage({ from, type: "log", level: "other", text: "x" })).toMatchObject({
      level: "log",
    });
    for (const other of [null, "no", { type: "log", text: "x" }, { from, type: "open" }])
      expect(readExampleMessage(other)).toBeNull();
  });
});

describe("coloring code", () => {
  it.each([
    ["const x = `a`; // done\nfoo(2)", "js"],
    ['<style>p { color: #fff; }</style><b class="x">1</b><script>let a = 1</script>', "html"],
    ["@media print { a::before { content: 'x'; margin: 2px !important } }", "css"],
    ["select * from t -- all\nwhere a = 'b'", "sql"],
    ['never closed: "abc', "python"],
    ["x".repeat(13_000), "js"],
  ])("keeps every character of %#", (source, language) => {
    expect(joined(source, language)).toBe(source);
  });
  it("knows words, strings, numbers and comments", () => {
    expect(tones("const format = go('a', 12) // x", "ts")).toEqual([
      "keyword:const",
      "name:go",
      "string:'a'",
      "number:12",
      "comment:// x",
    ]);
    expect(tones("p { color: red; }", "css")).toEqual(["name:color"]);
    expect(tones('<a href="x">', "html")).toEqual([
      "keyword:<a",
      "name:href",
      'string:"x"',
      "keyword:>",
    ]);
    expect(tones("SELECT 1", "sql")).toEqual(["keyword:SELECT", "number:1"]);
    expect(tones("const a", "")).toEqual([]);
  });
  it("names a language as people do", () => {
    expect(languageName("javascript")).toBe("JavaScript");
    expect(languageName("rust")).toBe("rust");
    expect(languageName("")).toBe("Plain text");
  });
});
