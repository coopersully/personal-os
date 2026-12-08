// The public site generator. It renders the landing fragment, the public documents and the
// legacy guide redirects from repository-owned content, independent of any bundler.
//
//   tsx scripts/generate-public-documents.tsx
//     Writes the documents into apps/web/public and the landing into .public-site for Vite,
//     which links its compiled stylesheet in place of the development one.
//
//   tsx scripts/generate-public-documents.tsx --export <dir>
//     Completes a built web output (the Expo export): documents linked to that output's own
//     stylesheets, the landing inside its shell and the agent skill files.
//
//   tsx scripts/generate-public-documents.tsx --describe <dir>
//     After the service worker is added, checks the static metadata and icons, gives every file
//     an owner and writes /static-output.json for the release wiring.
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { PublicDocument } from "../src/features/public-site/document.js";
import { legacyGuideChapters } from "../src/features/public-site/guide-pages.js";
import { ProductLanding } from "../src/features/public-site/landing.js";
import { publicDocuments } from "../src/features/public-site/layout.js";
import { associationPath } from "../src/features/public-site/static-output.js";
import { writeStaticOutputManifest } from "./static-output-files.js";

const root = new URL("../", import.meta.url);
const origin = "https://nohmi.coopersully.me";
/** Vite serves this in development and replaces it with the compiled stylesheet in a build. */
export const developmentStylesheet = "/src/styles.css?direct";

export function renderLanding(): string {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={["/"]}>
      <ProductLanding />
    </MemoryRouter>,
  );
}

/** Root-relative directory paths (`privacy`, `docs/mail`) mapped to complete HTML documents. */
export async function renderPublicDocuments(stylesheets: string[]): Promise<Map<string, string>> {
  const theme = await readFile(new URL("src/styles.css", root), "utf8");
  const darkTokens = theme.match(/^\.dark \{([\s\S]*?)^\}/m)?.[1];
  if (!darkTokens) throw new Error("Missing shared dark theme tokens.");
  const guideScript = await readFile(new URL("content/public/guide.js", root), "utf8");
  const manifestoScript = await readFile(new URL("content/public/manifesto.js", root), "utf8");
  const pages = new Map<string, string>();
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
          {stylesheets.map((href) => (
            <link key={href} rel="stylesheet" href={href} />
          ))}
          <style>{`@media (prefers-color-scheme: dark) { :root { ${darkTokens} } }`}</style>
        </head>
        <body>
          <PublicDocument {...{ slug, title, intro, eyebrow, content }} />
          {(slug === "docs" || slug === "manifesto") && (
            <script
              // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time repository-owned script.
              dangerouslySetInnerHTML={{ __html: slug === "docs" ? guideScript : manifestoScript }}
            />
          )}
        </body>
      </html>,
    );
    pages.set(slug, `<!doctype html>\n${html}\n`);
  }
  // Former per-workspace guide addresses keep working and point search engines at the one guide.
  for (const chapter of legacyGuideChapters) {
    const target = `/docs/#${chapter}`;
    pages.set(
      `docs/${chapter}`,
      `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>The nohmi guide · nohmi</title><meta name="robots" content="noindex"><link rel="canonical" href="${origin}/docs/"><meta http-equiv="refresh" content="0; url=${target}"></head><body><p><a href="${target}">This guide moved. Continue to the nohmi guide.</a></p></body></html>\n`,
    );
  }
  return pages;
}

async function writePages(directory: string, pages: Map<string, string>): Promise<void> {
  for (const [path, html] of pages) {
    await mkdir(join(directory, path), { recursive: true });
    await writeFile(join(directory, path, "index.html"), html);
  }
}

/** The stylesheets a built shell links, in order, so public pages share its compiled CSS. */
export function stylesheetLinks(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].flatMap(
    ([tag]) => tag.match(/\bhref="([^"]+)"/)?.slice(1) ?? [],
  );
}

/**
 * The landing's search and sharing metadata: apps/web/index.html from its description through
 * the structured data, and its title.
 */
export async function landingHead(): Promise<string> {
  const source = await readFile(new URL("index.html", root), "utf8");
  const metadata = source.match(/<meta name="description"[\s\S]*?<\/script>/)?.[0];
  const title = source.match(/<title>[^<]*<\/title>/)?.[0];
  if (!metadata || !title) throw new Error("apps/web/index.html lost the landing metadata.");
  return `${metadata}\n${title}`;
}

/** Gives a built shell the landing's metadata and puts the pre-rendered landing in its root. */
export function withLanding(html: string, head: string, landing: string): string {
  const emptyRoot = '<div id="root"></div>';
  if (!html.includes(emptyRoot) || !html.includes("</head>"))
    throw new Error("The web shell has no head or empty #root for the landing.");
  return html
    .replace(/\s*<meta name="description"[^>]*>/, "")
    .replace(/\s*<title>[^<]*<\/title>/, "")
    .replace("</head>", `${head}\n</head>`)
    .replace(emptyRoot, `<div id="root">${landing}</div>`);
}

/** Static metadata and icons a release must carry; the export copies them from apps/web/public. */
async function requiredStaticFiles(): Promise<string[]> {
  const manifest = JSON.parse(await readFile(new URL("pwa-manifest.json", root), "utf8")) as {
    icons: { src: string }[];
  };
  return [
    associationPath,
    "/robots.txt",
    "/sitemap.xml",
    "/manifest.webmanifest",
    "/apple-touch-icon.png",
    "/favicon-32.png",
    "/brand/og.jpg",
    "/previews/tasks/index.html",
    "/previews/tasks/screen.js",
    ...manifest.icons.map((icon) => icon.src),
  ];
}

export async function agentSkillDirectory(): Promise<{ source: string; target: string }> {
  const release = JSON.parse(
    await readFile(
      new URL("../../packages/domain/src/personal-os-setup-release.json", root),
      "utf8",
    ),
  ) as { sourcePath: string };
  return {
    source: fileURLToPath(new URL("../../skills/nohmi-setup", root)),
    // `/skills/nohmi-setup/v0.3.0/SKILL.md`: the versioned directory holds the whole skill tree.
    target: dirname(release.sourcePath).replace(/^\/+/, ""),
  };
}

/** Adds the public site to a built web output, before its service worker is generated. */
export async function completeExport(output: string): Promise<void> {
  const shell = await readFile(join(output, "index.html"), "utf8");
  const stylesheets = stylesheetLinks(shell);
  if (stylesheets.length === 0) throw new Error(`No compiled stylesheet in ${output}/index.html.`);
  await writePages(output, await renderPublicDocuments(stylesheets));
  await writeFile(
    join(output, "index.html"),
    withLanding(shell, await landingHead(), renderLanding()),
  );
  const skills = await agentSkillDirectory();
  await cp(skills.source, join(output, skills.target), { recursive: true });
  console.log(`Added ${publicDocuments.length} public documents and the landing to ${output}.`);
}

/** Checks the finished output and writes /static-output.json for the release wiring. */
export async function describeExport(output: string): Promise<void> {
  const missing: string[] = [];
  for (const path of await requiredStaticFiles()) {
    if (!(await stat(join(output, path)).catch(() => null))?.isFile()) missing.push(path);
  }
  if (missing.length > 0) throw new Error(`The web output lacks ${missing.join(", ")}.`);
  const manifest = await writeStaticOutputManifest(output, "apps/web public-site");
  const unowned = manifest.files.filter((file) => file.owner === null).map((file) => file.path);
  if (unowned.length > 0) throw new Error(`No owner for web output files: ${unowned.join(", ")}.`);
  console.log(
    `Described ${manifest.files.length} files and ${manifest.routes.length} routes in ${output}.`,
  );
}

async function generateForVite(): Promise<void> {
  const landingDirectory = new URL(".public-site/", root);
  await mkdir(landingDirectory, { recursive: true });
  await writeFile(new URL("landing.fragment", landingDirectory), renderLanding());
  const pages = await renderPublicDocuments([developmentStylesheet]);
  await writePages(fileURLToPath(new URL("public/", root)), pages);
  console.log(
    `Rendered ${publicDocuments.length} public documents into ${fileURLToPath(new URL("public/", root))}`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, output] = process.argv.slice(2);
  if (mode === undefined) await generateForVite();
  else if (output && mode === "--export") await completeExport(resolve(output));
  else if (output && mode === "--describe") await describeExport(resolve(output));
  else throw new Error("Usage: generate-public-documents.tsx [--export|--describe <output>]");
}
