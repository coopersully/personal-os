import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { PublicDocument } from "../src/features/public-site/document.js";
import { legacyGuideChapters } from "../src/features/public-site/guide-pages.js";
import { ProductLanding } from "../src/features/public-site/landing.js";
import { publicDocuments } from "../src/features/public-site/layout.js";

const root = new URL("../", import.meta.url);
const landingDirectory = new URL(".public-site/", root);
await mkdir(landingDirectory, { recursive: true });
await writeFile(
  new URL("landing.fragment", landingDirectory),
  renderToStaticMarkup(
    <MemoryRouter initialEntries={["/"]}>
      <ProductLanding />
    </MemoryRouter>,
  ),
);
const theme = await readFile(new URL("src/styles.css", root), "utf8");
const darkTokens = theme.match(/^\.dark \{([\s\S]*?)^\}/m)?.[1];
if (!darkTokens) throw new Error("Missing shared dark theme tokens.");
const origin = "https://nohmi.coopersully.me";
const guideScript = await readFile(new URL("content/public/guide.js", root), "utf8");
for (const { slug } of publicDocuments) {
  let content = await readFile(new URL(`content/public/${slug}.html`, root), "utf8");
  function take(pattern: RegExp) {
    const match = content.match(pattern);
    if (!match?.[1]) throw new Error(`Missing document metadata: ${slug}`);
    content = content.replace(match[0], "");
    return match[1];
  }
  const eyebrow = take(/<p class="eyebrow">([^<]+)<\/p>/);
  const title = take(/<h1>([^<]+)<\/h1>/);
  const intro = take(/<p class="intro">([^<]+)<\/p>/);
  const url = `${origin}/${slug}/`;
  const pageTitle = title.replace(/\.$/, "");
  const structuredData = JSON.stringify({
    "@context": "https://schema.org",
    "@type": slug === "docs" ? "TechArticle" : "WebPage",
    headline: pageTitle,
    name: pageTitle,
    description: intro,
    url,
    isPartOf: { "@type": "WebSite", name: "nohmi", url: `${origin}/` },
  }).replace(/</g, "\\u003c");
  const html = renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content={intro} />
        <title>{`${pageTitle} · nohmi`}</title>
        <link rel="canonical" href={url} />
        <meta property="og:type" content="article" />
        <meta property="og:site_name" content="nohmi" />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={intro} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={`${origin}/brand/og.jpg`} />
        <meta name="twitter:card" content="summary_large_image" />
        <script
          type="application/ld+json"
          // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time structured data from repository-owned copy.
          dangerouslySetInnerHTML={{ __html: structuredData }}
        />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href="/src/styles.css?direct" />
        <style>{`@media (prefers-color-scheme: dark) { :root { ${darkTokens} } }`}</style>
      </head>
      <body>
        <PublicDocument {...{ slug, title, intro, eyebrow, content }} />
        {slug === "docs" && (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time repository-owned script.
          <script dangerouslySetInnerHTML={{ __html: guideScript }} />
        )}
      </body>
    </html>,
  );
  const directory = new URL(`public/${slug}/`, root);
  await mkdir(directory, { recursive: true });
  await writeFile(new URL("index.html", directory), `<!doctype html>\n${html}\n`);
}
// Former per-workspace guide addresses keep working and point search engines at the one guide.
for (const chapter of legacyGuideChapters) {
  const target = `/docs/#${chapter}`;
  const directory = new URL(`public/docs/${chapter}/`, root);
  await mkdir(directory, { recursive: true });
  await writeFile(
    new URL("index.html", directory),
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>The nohmi guide · nohmi</title><meta name="robots" content="noindex"><link rel="canonical" href="${origin}/docs/"><meta http-equiv="refresh" content="0; url=${target}"></head><body><p><a href="${target}">This guide moved. Continue to the nohmi guide.</a></p></body></html>\n`,
  );
}
console.log(
  `Rendered ${publicDocuments.length} public documents into ${fileURLToPath(new URL("public/", root))}`,
);
