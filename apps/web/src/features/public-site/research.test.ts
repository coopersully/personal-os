import { describe, expect, it } from "vitest";
import {
  headingId,
  parseResearchEssay,
  parseResearchSeries,
  plainText,
  researchArticles,
  researchHref,
} from "./research.js";

const essay = `# Less, but better: a **test** essay

- Status: Research essay, December 10, 2026. Proposes rules; adopting them is
  Cooper's call.
- Read with: [principles](../principles.md)

## The thesis

Rams wrote for objects. nohmi has none. So less is counted in asks, and this third sentence keeps running, on and on, past every reasonable stopping point, long enough that a summary of two hundred and twenty characters has to leave it out entirely.

## Ten tests, one screen

| Rule | Test |
| --- | --- |
| Useful | It answers a question |

\`\`\`
## not a heading
\`\`\`

See [calm](calm-technology.md#a-string), [the README](README.md), [principles](../principles.md#the-goal) and [redesigns](../redesigns/).
`;

const readme = `| # | Essay | Sources | Question | State |
| --- | --- | --- | --- | --- |
| 1 | [Inevitability and care](inevitability-and-care.md) | Jony Ive | Why? | Written |
| 3 | Less, but better | Dieter Rams | What? | In progress |
`;

describe("design research essays", () => {
  it("drops the title and repository status list, and keeps the essay", () => {
    const parsed = parseResearchEssay("less-but-better", essay);
    expect(parsed.title).toBe("Less, but better: a test essay");
    expect(parsed.markdown.startsWith("## The thesis")).toBe(true);
    expect(parsed.markdown).not.toContain("Cooper's call");
    expect(parsed.summary).toBe("Rams wrote for objects. nohmi has none.");
    expect(parsed.summaryInBody).toBe(true);
    expect(parsed.minutes).toBe(1);
  });

  it("prefers a Thesis line in the status list as the summary", () => {
    const parsed = parseResearchEssay(
      "concepts",
      "# Concepts\n\n- Thesis: **Four concepts deep,** not four wide.\n\n## The count\n\nTwenty-four tools.",
    );
    expect(parsed.summary).toBe("Four concepts deep, not four wide.");
    expect(parsed.summaryInBody).toBe(false);
  });

  it("keeps a quoted sentence whole in the summary", () => {
    const parsed = parseResearchEssay(
      "empty",
      `# Empty\n\nMost products treat it as nothing. A screen that says "Nothing needs you." ${"and on ".repeat(30)}to the end.`,
    );
    expect(parsed.summary).toBe(
      'Most products treat it as nothing. A screen that says "Nothing needs you."',
    );
  });

  it("rejects an essay with no title", () => {
    expect(() => parseResearchEssay("x", "no title")).toThrow(/no "# " title/);
  });

  it("matches published essays to the series table by file or title", () => {
    expect(parseResearchSeries(readme).map(({ number, file }) => [number, file])).toEqual([
      [1, "inevitability-and-care"],
      [3, null],
    ]);
    const articles = researchArticles(
      ["less-but-better", "other"],
      (slug) => (slug === "other" ? "# Other\n\nBody." : essay),
      readme,
    );
    expect(articles.map(({ number, sources }) => [number, sources])).toEqual([
      [3, "Dieter Rams"],
      [null, null],
    ]);
    expect(() => researchArticles(["a", "a"], () => "# A", null)).toThrow(/twice/);
    expect(() => researchArticles(["../secret"], () => "# A", null)).toThrow(/file names/);
  });

  it("keeps links to published essays on the site and sends the rest to GitHub", () => {
    const published = new Set(["calm-technology"]);
    expect(researchHref("calm-technology.md#a-string", published)).toBe(
      "/docs/research/calm-technology/#a-string",
    );
    expect(researchHref("less-but-better.md", published)).toBe(
      "https://github.com/coopersully/personal-os/blob/main/docs/design/research/less-but-better.md",
    );
    expect(researchHref("README.md", published)).toBe("/docs/#research");
    expect(researchHref("../principles.md#the-goal", published)).toBe(
      "https://github.com/coopersully/personal-os/blob/main/docs/design/principles.md#the-goal",
    );
    expect(researchHref("../redesigns/", published)).toBe(
      "https://github.com/coopersully/personal-os/tree/main/docs/design/redesigns",
    );
    expect(researchHref("figure.png", published, "image")).toBe(
      "https://github.com/coopersully/personal-os/raw/main/docs/design/research/figure.png",
    );
    for (const href of ["", "https://example.com", "#local", "/docs/", "mailto:a@b.c"])
      expect(researchHref(href, published)).toBe(href);
  });

  it("writes plain text and GitHub-style heading anchors", () => {
    expect(plainText("A [link](x.md), `code` and **bold**")).toBe("A link, code and bold");
    expect(headingId("1. A string on the ceiling")).toBe("1-a-string-on-the-ceiling");
    expect(headingId("Who Rams was, and why nohmi should care")).toBe(
      "who-rams-was-and-why-nohmi-should-care",
    );
  });
});

describe("research parsing edge cases", () => {
  it("summarises the first prose paragraph after the thesis heading, skipping block lines", () => {
    const parsed = parseResearchEssay(
      "edge",
      "# Edge\n\n## Thesis\n\n- a list item\n\nFirst line of prose.\nSecond line.\n\nLater paragraph.\n",
    );
    expect(parsed.summary).toBe("First line of prose. Second line.");
    expect(parsed.summaryInBody).toBe(true);
  });

  it("ends a lead paragraph at the next block line", () => {
    const parsed = parseResearchEssay("edge", "# Edge\n\nOpening words.\n> quoted\n");
    expect(parsed.summary).toBe("Opening words.");
  });

  it("reads a series row with missing essay and source cells", () => {
    expect(parseResearchSeries("| 4\n| 5 | Title only")).toEqual([
      { number: 4, title: "", file: null, sources: "" },
      { number: 5, title: "Title only", file: null, sources: "" },
    ]);
  });
});
