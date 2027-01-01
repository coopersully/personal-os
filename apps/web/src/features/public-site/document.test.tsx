// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { DocsHub, ResearchArticlePage } from "./docs-hub.js";
import { docsPages } from "./docs-pages.js";
import { PublicDocument } from "./document.js";
import { publicDocuments } from "./layout.js";
import type { ResearchArticle } from "./research.js";

it("publishes only the monitored nohmi addresses and links each to its displayed inbox", () => {
  const contacts = new Map<string, string[]>();
  for (const { slug } of publicDocuments) {
    const html = readFileSync(
      `${import.meta.dirname}/../../../content/public/${slug}.html`,
      "utf8",
    );
    const page = new DOMParser().parseFromString(html, "text/html");
    const addresses = [...page.querySelectorAll('a[href^="mailto:"]')].map((link) => {
      // Keep the address and mailto link usable without Cloudflare's decoding script.
      expect(link.previousSibling?.nodeValue).toBe("email_off");
      expect(link.nextSibling?.nodeValue).toBe("/email_off");
      const email = link.textContent.trim();
      expect(link.getAttribute("href")).toBe(`mailto:${email}`);
      return email;
    });
    if (addresses.length) contacts.set(slug, addresses);
  }
  const hello = "hello@nohmi.xyz";
  const support = "support@nohmi.xyz";
  expect(Object.fromEntries(contacts)).toEqual({
    about: [hello, support],
    support: [hello, support],
    privacy: [support, support, support],
    terms: [support, support, support],
    "data-use": [support],
    sms: [support, support],
  });
});

it("renders readable policy content and working public navigation without client scripts", () => {
  const html = renderToStaticMarkup(
    <PublicDocument
      slug="privacy"
      title="Privacy policy"
      intro="How your data is used."
      eyebrow="nohmi / Privacy policy"
      content='<h2>Contact</h2><p>Request help at <a href="mailto:support@example.com">support@example.com</a>.</p>'
    />,
  );
  const document = new DOMParser().parseFromString(html, "text/html");
  expect(document.querySelector("h1")?.textContent).toBe("Privacy policy");
  expect(document.querySelector("main h2")?.textContent).toBe("Contact");
  expect(document.querySelector("main a")?.getAttribute("href")).toBe("mailto:support@example.com");
  expect(document.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/privacy/");
  expect(document.querySelector('header a[href="/login"]')).not.toBeNull();
  expect(document.querySelector('footer a[href="/terms/"]')).not.toBeNull();
  expect(document.querySelectorAll("script")).toHaveLength(0);
});

it.each(["about", "manifesto", "support", "home-screen", "privacy", "terms", "data-use", "sms"])(
  "selects the intended reading layout for %s",
  (slug) => {
    const html = renderToStaticMarkup(
      <PublicDocument
        slug={slug}
        title="page"
        intro="intro"
        eyebrow="nohmi"
        content="<h2>details</h2><p>readable content</p>"
      />,
    );
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(Boolean(document.querySelector(".public-editorial"))).toBe(
      ["about", "manifesto", "support", "home-screen"].includes(slug),
    );
    expect(document.querySelector("main")?.textContent).toContain("readable content");
    expect(document.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
      slug === "manifesto" ? undefined : `/${slug}/`,
    );
  },
);

it("renders the manifesto as one centered column with linked notes", () => {
  const html = renderToStaticMarkup(
    <PublicDocument
      slug="manifesto"
      title="manifesto"
      intro="intro"
      eyebrow="nohmi / manifesto"
      content='<p>A claim.<sup><a href="#note-1" aria-label="note 1">1</a></sup></p><ol class="public-notes"><li id="note-1">A source.</li></ol>'
    />,
  );
  const document = new DOMParser().parseFromString(html, "text/html");
  expect(document.querySelector("main.public-manifesto h1")?.textContent).toBe("manifesto");
  expect(document.querySelector('nav[aria-label="document navigation"]')).toBeNull();
  expect(document.querySelector('header a[href="/manifesto/"]')).not.toBeNull();
  expect(document.querySelector("#note-1")?.textContent).toBe("A source.");
});

const article = (
  slug: string,
  number: number | null,
  markdown = "## One\n\nBody.\n\n## Two\n\nMore.",
): ResearchArticle => ({
  slug,
  number,
  title: `Essay ${slug}`,
  summary: `About ${slug}.`,
  summaryInBody: true,
  sources: number ? "Dieter Rams" : null,
  minutes: 9,
  markdown,
});

function hub(articles: ResearchArticle[]) {
  const html = renderToStaticMarkup(
    <DocsHub
      eyebrow="nohmi / docs"
      title="The nohmi docs."
      intro="intro"
      manifesto={{ title: "manifesto", intro: "Your life does not fit in your head." }}
      articles={articles}
    />,
  );
  return new DOMParser().parseFromString(html, "text/html");
}

it("gathers every docs page, the manifesto, research and policies on the docs hub", () => {
  const doc = hub([article("calm", 4), article("loose", null)]);
  expect(doc.querySelector("h1")?.textContent).toBe("The nohmi docs.");
  for (const { slug } of docsPages)
    expect(doc.querySelectorAll(`main a[href="/docs/${slug}/"]`), slug).toHaveLength(1);
  expect(doc.querySelector("main [data-docs-search]")?.hasAttribute("hidden")).toBe(true);
  expect(doc.querySelector('main a[href="/manifesto/"]')).not.toBeNull();
  const essays = doc.querySelectorAll(".public-docs-essay");
  expect(Array.from(essays, (a) => a.getAttribute("href"))).toEqual([
    "/docs/research/calm/",
    "/docs/research/loose/",
  ]);
  expect(essays[0]?.textContent).toContain("04");
  expect(essays[0]?.textContent).toContain("Dieter Rams · 9 min read");
  expect(essays[1]?.textContent).not.toMatch(/^\d/);
  expect(doc.querySelector(".public-docs-empty")).toBeNull();
  expect(doc.querySelector('main a[href="/privacy/"]')).not.toBeNull();
  expect(doc.querySelector('header a[href="/docs/"]')?.textContent).toBe("docs");
});

it("says research is on the way while no essay is published", () => {
  const doc = hub([]);
  expect(doc.querySelectorAll(".public-docs-essay")).toHaveLength(0);
  expect(doc.querySelector(".public-docs-empty")?.textContent).toMatch(/will appear here/);
});

it("renders an essay from Markdown with contents, safe links and its neighbours", () => {
  const essays = [
    article("first", 1),
    article(
      "middle",
      2,
      "## One\n\nSee [first](first.md) and [principles](../principles.md).\n\n<script>alert(1)</script>\n\n## Two\n\n~~~\n## Not a heading\n~~~\n\n| a | b |\n| - | - |\n| 1 | 2 |",
    ),
    article("last", 3),
  ];
  const html = renderToStaticMarkup(
    <ResearchArticlePage article={essays[1] as ResearchArticle} articles={essays} />,
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(doc.querySelector("h1")?.textContent).toBe("Essay middle");
  expect(doc.querySelector(".public-editorial-dek")).toBeNull();
  expect(doc.querySelector("p.public-eyebrow")?.textContent).toBe(
    "nohmi / docs / design research / 02",
  );
  expect(doc.querySelector("main h2#one")?.textContent).toBe("One");
  expect(doc.querySelector('a[href="/docs/research/first/"]')?.textContent).toBe("first");
  expect(
    doc
      .querySelector(
        'a[href^="https://github.com/coopersully/personal-os/blob/main/docs/design/principles.md"]',
      )
      ?.getAttribute("rel"),
  ).toBe("noopener noreferrer");
  expect(doc.querySelector("main script")).toBeNull();
  expect(doc.querySelector(".public-research-table table")).not.toBeNull();
  expect(
    Array.from(doc.querySelectorAll('[aria-label="In this essay"] a'), (a) =>
      a.getAttribute("href"),
    ),
  ).toEqual(["#one", "#two"]);
  expect(doc.querySelector('a[rel="prev"]')?.getAttribute("href")).toBe("/docs/research/first/");
  expect(doc.querySelector('a[rel="next"]')?.getAttribute("href")).toBe("/docs/research/last/");
});

it("keeps contents links distinct across repeated headings, subsections and reserved IDs", () => {
  const essay = article(
    "repeat",
    1,
    "## One\n\n### One\n\n## One\n\n## One-2\n\n## Content\n\n## ?!",
  );
  const html = renderToStaticMarkup(<ResearchArticlePage article={essay} articles={[essay]} />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const ids = Array.from(doc.querySelectorAll(".public-research-prose :is(h2,h3)"), (h) => h.id);
  expect(ids).toEqual(["one", "one-1", "one-2", "one-2-1", "content-1", "section"]);
  expect(
    Array.from(doc.querySelectorAll(".public-research-contents a"), (a) => a.getAttribute("href")),
  ).toEqual(["#one", "#one-2", "#one-2-1", "#content-1", "#section"]);
});
