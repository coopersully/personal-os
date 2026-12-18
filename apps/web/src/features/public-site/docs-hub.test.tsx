// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { essayHeadings, ResearchArticlePage, ResearchMarkdown } from "./docs-hub.js";
import type { ResearchArticle } from "./research.js";

const markdown = [
  "## Plain",
  "",
  "## Plain",
  "",
  "## *Emphasised* and `code` 2",
  "",
  "## 42",
  "",
  "## ![](diagram.png)",
  "",
  "### Detail",
  "",
  "[Next essay](second.md) and [Site](https://example.com) and [Empty]()",
  "",
  "![Chart](chart.png) ![](bare.png)",
  "",
  "| a | b |",
  "| - | - |",
  "| 1 | 2 |",
].join("\n");

function article(overrides: Partial<ResearchArticle>): ResearchArticle {
  return {
    slug: "first",
    number: 3,
    title: "First essay",
    summary: "A short summary.",
    summaryInBody: false,
    sources: "Dieter Rams",
    minutes: 6,
    markdown,
    ...overrides,
  };
}

describe("essayHeadings", () => {
  it("gives repeated, numeric, formatted, and empty headings unique anchors", () => {
    expect(essayHeadings(markdown, new Set(["first", "second"]))).toEqual([
      { id: "plain", text: "Plain" },
      { id: "plain-1", text: "Plain" },
      { id: "emphasised-and-code-2", text: "Emphasised and code 2" },
      { id: "42", text: "42" },
      { id: "section", text: "" },
    ]);
  });
});

describe("ResearchMarkdown", () => {
  it("routes published essays internally, opens external links safely, and wraps tables", () => {
    const { container } = render(
      <ResearchMarkdown markdown={markdown} published={new Set(["first", "second"])} />,
    );
    expect(screen.getByRole("link", { name: "Next essay" })).toHaveAttribute(
      "href",
      "/docs/research/second/",
    );
    const site = screen.getByRole("link", { name: "Site" });
    expect(site).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByRole("link", { name: "Next essay" })).not.toHaveAttribute("rel");
    expect(screen.getByText("Empty").closest("a")).not.toHaveAttribute("rel");
    expect(screen.getByRole("img", { name: "Chart" })).toHaveAttribute("loading", "lazy");
    expect(container.querySelector('img[src$="bare.png"]')).toHaveAttribute("alt", "");
    expect(container.querySelector(".public-research-table table")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Detail" })).toHaveAttribute(
      "id",
      "detail",
    );
  });
});

describe("ResearchArticlePage", () => {
  it("shows the series number, contents, and both neighbouring essays", () => {
    const articles = [
      article({ slug: "zero", title: "Zero essay" }),
      article({}),
      article({ slug: "second", title: "Second essay" }),
    ];
    const [, current] = articles;
    if (!current) throw new Error("missing fixture");
    render(<ResearchArticlePage article={current} articles={articles} />);
    expect(screen.getByText("nohmi / docs / design research / 03")).toBeInTheDocument();
    expect(screen.getByText("A short summary.")).toBeInTheDocument();
    expect(screen.getByText("Dieter Rams · 6 min read")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "In this essay" })).toBeInTheDocument();
    const pager = screen.getByRole("navigation", { name: "More research" });
    expect(within(pager).getByRole("link", { name: /previous essay Zero essay/ })).toHaveAttribute(
      "href",
      "/docs/research/zero/",
    );
    expect(
      within(pager).getByRole("link", { name: /next essay Second essay/ }),
    ).toBeInTheDocument();
  });

  it("omits the number, repeated summary, contents, and pager for a lone unnumbered essay", () => {
    const only = article({
      number: null,
      sources: null,
      summaryInBody: true,
      markdown: "## Only heading\n\nBody.",
    });
    render(<ResearchArticlePage article={only} articles={[only]} />);
    expect(screen.getByText("nohmi / docs / design research")).toBeInTheDocument();
    expect(screen.queryByText("A short summary.")).not.toBeInTheDocument();
    expect(screen.getByText("6 min read")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "In this essay" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "More research" })).not.toBeInTheDocument();
  });
});
