// The public site generator. It renders the landing page, the public documents and
// the docs from repository-owned content, independent of any bundler.
//
//   tsx scripts/generate-public-documents.tsx --export <dir>
//     Completes a built web output (the Expo export): documents linked to that output's own
//     stylesheets, the landing at /welcome/ with its own script, and the agent skill files.
//     The export's index.html stays the app shell: nohmi.xyz answers `/` with the landing and
//     app.nohmi.xyz answers it with the shell (deploy/nginx.conf).
//
//   tsx scripts/generate-public-documents.tsx --describe <dir>
//     After the service worker is added, checks the static metadata and icons, gives every file
//     an owner and writes /static-output.json for the release wiring.
import { cp, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "esbuild";
import type { ReactElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { DocsHub, ResearchArticlePage } from "../src/features/public-site/docs-hub.js";
import { DocsArticle } from "../src/features/public-site/docs-page.js";
import {
  chapterPages,
  type DocsSource,
  docsPages,
  docsSource,
  formerGuidePath,
  movedSections,
  type SearchEntry,
  searchSections,
  searchText,
} from "../src/features/public-site/docs-pages.js";
import { PublicDocument } from "../src/features/public-site/document.js";
import {
  homeScreenAsset,
  homeScreenPage,
  homeScreenPages,
  homeScreenPaths,
} from "../src/features/public-site/home-screen.js";
import { LandingPage } from "../src/features/public-site/landing-page.js";
import { publicDocuments } from "../src/features/public-site/layout.js";
import {
  type ResearchArticle,
  researchArticles,
  researchSourceDirectory,
} from "../src/features/public-site/research.js";
import {
  activeCardPreviewFiles,
  associationPath,
  docsSearchIndexPath,
  landingSlug,
} from "../src/features/public-site/static-output.js";
import { writeStaticOutputManifest } from "./static-output-files.js";

const root = new URL("../", import.meta.url);
const origin = "https://nohmi.xyz";

/** Hydratable markup: the browser bundle attaches to exactly this tree. */
export function renderLanding(): string {
  return renderToString(<LandingPage />);
}

type PageMetadata = {
  path: string;
  title: string;
  intro: string;
  type: "WebPage" | "TechArticle" | "CollectionPage" | "Article";
  ogType: "website" | "article";
  index?: boolean;
};

function htmlDocument(
  { path, title, intro, type, ogType }: PageMetadata,
  stylesheets: string[],
  darkTokens: string,
  body: ReactElement,
  script?: string,
): string {
  const url = `${origin}/${path}/`;
  const pageTitle = title.replace(/\.$/, "");
  const structuredData = JSON.stringify({
    "@context": "https://schema.org",
    "@type": type,
    headline: pageTitle,
    name: pageTitle,
    description: intro,
    url,
    isPartOf: { "@type": "WebSite", name: "nohmi", url: `${origin}/` },
    ...(type === "Article" ? { author: { "@type": "Person", name: "Cooper Sullivan" } } : {}),
  }).replace(/</g, "\\u003c");
  const html = renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content={intro} />
        <title>{`${pageTitle} · nohmi`}</title>
        <link rel="canonical" href={url} />
        <meta property="og:type" content={ogType} />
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
        {body}
        {script && (
          // biome-ignore lint/security/noDangerouslySetInnerHtml: build-time repository-owned script.
          <script dangerouslySetInnerHTML={{ __html: script }} />
        )}
      </body>
    </html>,
  );
  return `<!doctype html>\n${html}\n`;
}

/** The published design research essays, read from docs/design/research. */
export async function loadResearchArticles(): Promise<ResearchArticle[]> {
  const { published } = JSON.parse(
    await readFile(new URL("content/public/research.json", root), "utf8"),
  ) as { published: string[] };
  const directory = new URL(`../../${researchSourceDirectory}/`, root);
  const sources = new Map<string, string>();
  for (const slug of published) {
    const source = await readFile(new URL(`${slug}.md`, directory), "utf8").catch(() => null);
    if (source === null)
      throw new Error(
        `research.json lists ${slug}, but ${researchSourceDirectory}/${slug}.md is missing.`,
      );
    sources.set(slug, source);
  }
  const readme = await readFile(new URL("README.md", directory), "utf8").catch(() => null);
  return researchArticles(published, (slug) => sources.get(slug) as string, readme);
}

const read = (path: string) => readFile(new URL(path, root), "utf8");

/** Sends links into the former one-page guide to the page that replaced each chapter. */
export async function formerGuideScript(): Promise<string> {
  const source = await read("content/public/docs-former-guide.js");
  return source
    .replace("__CHAPTERS__", JSON.stringify(chapterPages))
    .replace("__SECTIONS__", JSON.stringify(movedSections));
}

export type DocsPageContent = { slug: string; markdown: string; source: DocsSource };

/** Every docs page in reading order, read from content/public/docs. */
export async function loadDocsPages(): Promise<DocsPageContent[]> {
  return Promise.all(
    docsPages.map(async ({ slug }) => {
      const markdown = await read(`content/public/docs/${slug}.md`);
      try {
        return { slug, markdown, source: docsSource(markdown) };
      } catch (error) {
        throw new Error(`${slug}.md: ${(error as Error).message}`);
      }
    }),
  );
}

type PublicText = { title: string; intro: string; content: string };

/** What docs search looks through: each section of each page and essay, then the policies. */
export function searchIndex(
  docs: readonly DocsPageContent[],
  articles: readonly ResearchArticle[],
  documents: ReadonlyMap<string, PublicText>,
): SearchEntry[] {
  const split = (base: Omit<SearchEntry, "t">, markdown: string, intro: string) =>
    searchSections(markdown).flatMap(({ id, heading, text }): SearchEntry[] => {
      const { k: keywords, ...page } = base;
      if (!id || !heading)
        return [
          {
            ...page,
            t: text.startsWith(intro) ? text : `${intro} ${text}`.trim(),
            ...(keywords ? { k: keywords } : {}),
          },
        ];
      return [{ ...page, u: `${base.u}#${id}`, h: heading, t: text }];
    });
  return [
    ...docs.flatMap(({ slug, markdown, source }) => {
      const page = docsPages.find((entry) => entry.slug === slug);
      if (!page) return [];
      const base = { u: `/docs/${slug}/`, p: page.label, g: page.group.title, k: page.keywords };
      return split(base, markdown, source.intro);
    }),
    ...articles.flatMap(({ slug, title, summary, sources, markdown }) =>
      split(
        {
          u: `/docs/research/${slug}/`,
          p: title,
          g: "Design research",
          k: sources ?? undefined,
          r: 1,
        },
        markdown,
        summary,
      ),
    ),
    ...[...documents].flatMap(([slug, { title, intro, content }]): SearchEntry[] =>
      slug === "docs"
        ? []
        : [
            {
              u: `/${slug}/`,
              p: title.replace(/\.$/, ""),
              g: "About and policies",
              t: `${intro} ${searchText(decodeEntities(content.replace(/<!--.*?-->|<[^>]+>/g, " ")))}`,
              r: 1,
            },
          ],
    ),
  ];
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };
const decodeEntities = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|nbsp);/g, (_, name: string) => entities[name] as string);

/**
 * Root-relative directory paths (`privacy`, `docs/mail`) mapped to complete HTML documents, and the
 * words docs search looks through.
 */
export async function renderPublicDocuments(
  stylesheets: string[],
): Promise<{ pages: Map<string, string>; search: SearchEntry[] }> {
  const theme = await readFile(new URL("src/styles.css", root), "utf8");
  const darkTokens = theme.match(/^\.dark \{([\s\S]*?)^\}/m)?.[1];
  if (!darkTokens) throw new Error("Missing shared dark theme tokens.");
  const docsScript = await read("content/public/docs.js");
  const formerGuide = await formerGuideScript();
  const manifestoScript = await read("content/public/manifesto.js");
  const documents = new Map<
    string,
    { eyebrow: string; title: string; intro: string; content: string }
  >();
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
    documents.set(slug, { eyebrow, title, intro, content });
  }
  const document = (slug: string) => {
    const found = documents.get(slug);
    if (!found) throw new Error(`Missing public document: ${slug}`);
    return found;
  };
  const docs = await loadDocsPages();
  const articles = await loadResearchArticles();
  const pages = new Map<string, string>();
  for (const [slug, { eyebrow, title, intro, content }] of documents) {
    const hub = slug === "docs";
    const metadata: PageMetadata = {
      path: slug,
      title,
      intro,
      type: hub ? "CollectionPage" : "WebPage",
      ogType: "article",
    };
    const body = hub ? (
      <DocsHub {...{ eyebrow, title, intro, articles }} manifesto={document("manifesto")} />
    ) : (
      <PublicDocument {...{ slug, title, intro, eyebrow, content }} />
    );
    const script = hub
      ? `${formerGuide}\n${docsScript}`
      : slug === "manifesto"
        ? manifestoScript
        : undefined;
    pages.set(slug, htmlDocument(metadata, stylesheets, darkTokens, body, script));
  }
  for (const article of articles) {
    const path = `docs/research/${article.slug}`;
    pages.set(
      path,
      htmlDocument(
        { path, title: article.title, intro: article.summary, type: "Article", ogType: "article" },
        stylesheets,
        darkTokens,
        <ResearchArticlePage article={article} articles={articles} />,
        docsScript,
      ),
    );
  }
  for (const { slug, markdown, source } of docs) {
    const path = `docs/${slug}`;
    pages.set(
      path,
      htmlDocument(
        {
          path,
          title: source.title,
          intro: source.intro,
          type: "TechArticle",
          ogType: "article",
        },
        stylesheets,
        darkTokens,
        <DocsArticle {...{ slug, markdown, source }} />,
        docsScript,
      ),
    );
  }
  // The one long guide became a page for each subject. Its address forwards to them.
  pages.set(
    formerGuidePath,
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>The nohmi docs · nohmi</title><meta name="robots" content="noindex"><link rel="canonical" href="${origin}/docs/"><script>${formerGuide}</script><noscript><meta http-equiv="refresh" content="0; url=/docs/"></noscript></head><body><p><a href="/docs/">The guide is now the nohmi docs. Continue.</a></p></body></html>\n`,
  );
  for (const entry of homeScreenPages) pages.set(`open/${entry.page}`, homeScreenPage(entry));
  return { pages, search: searchIndex(docs, articles, documents) };
}

/** Every indexable public page, for /sitemap.xml. The former guide and icon pages stay out. */
export function sitemap(pages: Iterable<string>): string {
  const unlisted = new Set<string>([formerGuidePath, ...homeScreenPaths]);
  const paths = ["", ...[...pages].filter((path) => !unlisted.has(path)).map((path) => `${path}/`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((path) => `  <url><loc>${origin}/${path}</loc></url>`)
    .join("\n")}\n</urlset>\n`;
}

async function writePages(directory: string, pages: Map<string, string>): Promise<void> {
  for (const [path, html] of pages) {
    await mkdir(join(directory, path), { recursive: true });
    await writeFile(join(directory, path, "index.html"), html);
  }
  await writeFile(join(directory, "sitemap.xml"), sitemap(pages.keys()));
}

/** The stylesheets a built shell links, in order, so public pages share its compiled CSS. */
export function stylesheetLinks(html: string): string[] {
  return [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].flatMap(
    ([tag]) => tag.match(/\bhref="([^"]+)"/)?.slice(1) ?? [],
  );
}

/** Drops domain schemas the landing never uses: the package only declares, so importing it is free. */
const pureDomain: Plugin = {
  name: "pure-domain",
  setup(builder) {
    const domain = fileURLToPath(new URL("../../packages/domain/", root));
    builder.onResolve({ filter: /^(?:\.|@personal-os\/domain)/ }, async (args) => {
      if (args.pluginData === pureDomain) return undefined;
      const { path, errors } = await builder.resolve(args.path, {
        importer: args.importer,
        kind: args.kind,
        resolveDir: args.resolveDir,
        pluginData: pureDomain,
      });
      return errors.length === 0 && path.startsWith(domain)
        ? { path, sideEffects: false }
        : undefined;
    });
  },
};

/** Bundles the landing's browser code into hashed files and returns the entry's address. */
export async function bundleLanding(output: string): Promise<string> {
  const result = await build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: { landing: "src/features/public-site/landing-entry.tsx" },
    outdir: join(output, "assets/site"),
    entryNames: "[name]-[hash]",
    chunkNames: "[name]-[hash]",
    bundle: true,
    splitting: true,
    format: "esm",
    minify: true,
    metafile: true,
    plugins: [pureDomain],
    target: ["es2022", "safari16.4"],
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env.DEV": "false",
      "import.meta.env.VITE_API_BASE_URL": JSON.stringify(
        process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
      ),
    },
  });
  const entry = Object.entries(result.metafile.outputs).find(([, file]) => file.entryPoint)?.[0];
  if (!entry) throw new Error("The landing bundle has no entry.");
  return `/assets/site/${basename(entry)}`;
}

/** The landing as a complete page: its own metadata, the shared CSS and its own script. */
export async function landingDocument(stylesheets: string[], script: string): Promise<string> {
  const head = await readFile(new URL("content/public/landing-head.html", root), "utf8");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<link rel="icon" href="/icon.svg" type="image/svg+xml" />
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
${head.trim()}
${stylesheets.map((href) => `<link rel="stylesheet" href="${href}" />`).join("\n")}
<script type="module" src="${script}"></script>
</head>
<body><div id="root">${renderLanding()}</div></body>
</html>
`;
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
    docsSearchIndexPath,
    "/manifest.webmanifest",
    "/apple-touch-icon.png",
    "/favicon-32.png",
    "/brand/og.jpg",
    `/${landingSlug}/index.html`,
    ...activeCardPreviewFiles,
    ...homeScreenPages.flatMap(({ page }) => [
      homeScreenAsset(`${page}.png`),
      homeScreenAsset(`${page}.webmanifest`),
    ]),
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
  const { pages, search } = await renderPublicDocuments(stylesheets);
  await writePages(output, pages);
  await writeFile(join(output, docsSearchIndexPath), JSON.stringify(search));
  await mkdir(join(output, landingSlug), { recursive: true });
  await writeFile(
    join(output, landingSlug, "index.html"),
    await landingDocument(stylesheets, await bundleLanding(output)),
  );
  const skills = await agentSkillDirectory();
  await cp(skills.source, join(output, skills.target), { recursive: true });
  console.log(`Added ${pages.size} public pages and the landing to ${output}.`);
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode, output] = process.argv.slice(2);
  if (output && mode === "--export") await completeExport(resolve(output));
  else if (output && mode === "--describe") await describeExport(resolve(output));
  else throw new Error("Usage: generate-public-documents.tsx --export|--describe <output>");
}
