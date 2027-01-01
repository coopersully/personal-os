// @vitest-environment jsdom

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocsDiagram } from "./docs-diagrams.js";
import { DocsArticle, headingText } from "./docs-page.js";
import {
  chapterPages,
  docsPages,
  docsSource,
  headingAnchors,
  movedSections,
  searchSections,
  searchText,
} from "./docs-pages.js";

const root = `${import.meta.dirname}/../../..`;
const markdown = (slug: string) => readFileSync(`${root}/content/public/docs/${slug}.md`, "utf8");
const render = (slug: string, text = markdown(slug)) =>
  new DOMParser().parseFromString(
    renderToStaticMarkup(<DocsArticle slug={slug} markdown={text} source={docsSource(text)} />),
    "text/html",
  );
const pages = new Map(docsPages.map(({ slug }) => [slug, render(slug)]));

describe("the docs pages", () => {
  it("lists every page that is written, and writes every page that is listed", () => {
    expect(docsPages.map(({ slug }) => `${slug}.md`).sort()).toEqual(
      readdirSync(`${root}/content/public/docs`).sort(),
    );
    for (const slug of Object.values(chapterPages)) expect(pages.has(slug), slug).toBe(true);
  });

  it("sends every section that moved out of the former guide to a heading that exists", () => {
    for (const target of Object.values(movedSections)) {
      const [slug = "", id] = target.split("/#");
      const page = pages.get(slug.replace("/", ""));
      expect(page, target).toBeDefined();
      if (id) expect(page?.getElementById(id), target).not.toBeNull();
    }
  });

  it.each([...pages.keys()])("%s has pictures that exist and links that land", (slug) => {
    const page = pages.get(slug) as Document;
    expect(page.querySelector('.docs-nav a[aria-current="page"]')?.getAttribute("href")).toBe(
      `/docs/${slug}/`,
    );
    for (const image of page.querySelectorAll(".docs-prose img"))
      expect(existsSync(`${root}/public${image.getAttribute("src")}`), image.outerHTML).toBe(true);
    for (const link of page.querySelectorAll("main a[href]")) {
      const url = new URL(link.getAttribute("href") as string, `https://nohmi.xyz/docs/${slug}/`);
      const target = url.pathname.match(/^\/docs\/([a-z-]+)\/$/)?.[1];
      if (url.origin !== "https://nohmi.xyz" || !target) continue;
      expect(pages.has(target), url.href).toBe(true);
      if (url.hash)
        expect(pages.get(target)?.getElementById(url.hash.slice(1)), url.href).not.toBeNull();
    }
    // Search and "on this page" name the same anchors the page has, in the same order.
    expect(searchSections(markdown(slug)).flatMap(({ id }) => id ?? [])).toEqual(
      Array.from(page.querySelectorAll(".docs-prose :is(h2, h3)"), ({ id }) => id),
    );
  });

  it("leads from the first page to the last", () => {
    const first = pages.get("why");
    expect(first?.querySelector('a[rel="prev"]')).toBeNull();
    expect(first?.querySelector('a[rel="next"]')?.getAttribute("href")).toBe("/docs/install/");
    expect(pages.get("self-hosting")?.querySelector('a[rel="next"]')).toBeNull();
  });

  it("leaves out what a short page doesn't need, and marks links that leave", () => {
    const page = render(
      "glossary",
      "# Words\n\nAn intro.\n\n## One\n\n[Out](https://example.com) and [in](/docs/mail/).\n\n<b>no</b>",
    );
    expect(page.querySelector(".docs-rail")).toBeNull();
    expect(page.querySelector(".docs-edit")?.textContent).not.toContain("pictures");
    expect(page.querySelector('a[href="https://example.com"]')?.getAttribute("rel")).toBe(
      "noopener noreferrer",
    );
    expect(page.querySelector('.docs-prose a[href="/docs/mail/"]')?.hasAttribute("rel")).toBe(
      false,
    );
    expect(page.querySelector(".docs-prose b")).toBeNull();
    expect(() => render("unlisted", markdown("why"))).toThrow("Unlisted docs page");
  });
});

describe("reading a docs page", () => {
  it("separates pictures from words", () => {
    expect(
      docsSource(
        "# Title\n\nIntro.\n\nOne.\n\n::phones a: First. | b-c: Second.\n\n::screen d: Third.\n\n::diagram fit\n",
      ),
    ).toEqual({
      title: "Title",
      intro: "Intro.",
      parts: [
        { kind: "text", markdown: "One.\n\n" },
        {
          kind: "phones",
          figures: [
            { screen: "a", caption: "First." },
            { screen: "b-c", caption: "Second." },
          ],
        },
        { kind: "screen", figure: { screen: "d", caption: "Third." } },
        { kind: "diagram", name: "fit" },
      ],
    });
  });

  it("refuses a page it can't read", () => {
    expect(() => docsSource("No title")).toThrow("starts with a title");
    expect(() => docsSource("# T\n\nI.\n\n::phones nothing")).toThrow("name: caption");
    expect(() => docsSource("# T\n\nI.\n\n::movie a: b")).toThrow("Unknown docs picture");
    expect(() => renderToStaticMarkup(<DocsDiagram name="none" />)).toThrow("Unknown docs drawing");
  });

  it("gives every heading its own anchor and skips headings in code", () => {
    const anchor = headingAnchors();
    expect(["One", "One", "Content", "?!"].map(anchor)).toEqual([
      "one",
      "one-1",
      "content-1",
      "section",
    ]);
    expect(
      searchSections("Lead.\n\n## One `a`\n\n```\n## Not one\n```\n\n::diagram fit\n\n### Two"),
    ).toEqual([
      { level: 1, text: "Lead." },
      { level: 2, id: "one-a", heading: "One a", text: "Not one" },
      { level: 3, id: "two", heading: "Two", text: "" },
    ]);
  });

  it("turns Markdown into words", () => {
    expect(
      searchText("| A | B |\n| --- | --- |\n| **x** | [y](/z/) |\n\n1. `code`\n- item\n> note"),
    ).toBe("A: B. x: y. code item note");
    expect(headingText(["a", 1, <b key="b">c</b>, null])).toBe("a1c");
  });
});
