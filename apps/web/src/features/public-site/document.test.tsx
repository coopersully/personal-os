// @vitest-environment jsdom

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PublicDocument } from "./document.js";
import { guideChapters } from "./guide-pages.js";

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

it.each([
  "about",
  "manifesto",
  "support",
  "privacy",
  "terms",
  "data-use",
  "sms",
])("selects the intended reading layout for %s", (slug) => {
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
    ["about", "manifesto", "support"].includes(slug),
  );
  expect(document.querySelector("main")?.textContent).toContain("readable content");
  expect(document.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe(
    slug === "manifesto" ? undefined : `/${slug}/`,
  );
});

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

const guide = `<!-- chapter:start:Start here --><h2>Start here</h2><p>Lead sentence.</p><h3>Set up &amp; go</h3><p>setup steps</p>${[
  "mail",
  "tasks",
  "calendar",
  "finances",
]
  .map(
    (workspace) =>
      `<!-- chapter:${workspace}:${workspace} --><h2>${workspace}</h2><p>about ${workspace}</p><!-- guide:screenshot:${workspace} --><h3>What you can do</h3><p>manual</p><!-- guide:manual:${workspace} --><h3>What it asks you</h3><!-- guide:agent:${workspace} -->`,
  )
  .join("")}`;

it("splits guide content into linkable chapters and sections", () => {
  const chapters = guideChapters(guide);
  expect(chapters.map(({ id, label }) => [id, label])).toEqual([
    ["start", "Start here"],
    ["mail", "mail"],
    ["tasks", "tasks"],
    ["calendar", "calendar"],
    ["finances", "finances"],
  ]);
  expect(chapters[0]?.html).toBe(
    '<p class="guide-lead">Lead sentence.</p><h3 id="start-set-up-go">Set up &amp; go</h3><p>setup steps</p>',
  );
});

it("renders the guide as one page with contents, hidden search and examples in each chapter", () => {
  const html = renderToStaticMarkup(
    <PublicDocument
      slug="docs"
      title="The nohmi guide."
      intro="intro"
      eyebrow="nohmi / guide"
      content={guide}
    />,
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  expect(
    Array.from(doc.querySelectorAll('nav[aria-label="Guide contents"] a'), (link) =>
      link.getAttribute("href"),
    ),
  ).toEqual(["#start", "#mail", "#tasks", "#calendar", "#finances"]);
  expect(doc.querySelector("form.guide-search")?.hasAttribute("hidden")).toBe(true);
  expect(doc.querySelectorAll("section.guide-chapter")).toHaveLength(5);
  expect(doc.querySelector("#start h2")?.textContent).toBe("Start here");
  for (const workspace of ["mail", "tasks", "calendar", "finances"]) {
    const chapter = doc.querySelector(`#${workspace}`);
    expect(chapter?.querySelector(".public-guide-screenshot img")?.getAttribute("src")).toContain(
      `${workspace}-premiere.jpg`,
    );
    expect(chapter?.querySelectorAll(".public-guide-example")).toHaveLength(2);
    expect(chapter?.querySelectorAll('[data-slot="message-bubble"]')).toHaveLength(2);
    expect(chapter?.querySelector(`#${workspace}-what-you-can-do`)).not.toBeNull();
  }
  expect(doc.querySelector("main")?.textContent).not.toMatch(/Alder|Rowan|Olive|Ash\b/);
});
