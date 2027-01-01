// The static delivery contract for the public site and the signed-in app shell: which paths the
// public generator owns, and how a static host must answer each request. The
// Expo export, the export test host (e2e/export-host.ts) and the release wiring (NOH-164) all
// read it from here, so production nginx can be checked against one list.
import { docsPagePaths, formerGuidePath } from "./docs-pages.js";
import { homeScreenPaths } from "./home-screen.js";

/**
 * The landing's directory. nohmi.xyz answers `/` with this page and app.nohmi.xyz answers `/` with
 * the app shell; a host without either name (local runs, browser tests) serves both addresses.
 */
export const landingSlug = "welcome";

/** Directory pages rendered by the public generator, each served as `/<slug>/index.html`. */
export const publicDocumentSlugs = [
  "about",
  "manifesto",
  "docs",
  "privacy",
  "terms",
  "data-use",
  "sms",
  "support",
  "home-screen",
] as const;

/**
 * Every fixed directory page the generator writes: documents, docs pages, the former
 * guide's forwarding page and the pages behind the workspace icons.
 * Design research essays (`docs/research/<slug>`) are added from content/public/research.json.
 */
export const publicDirectoryPaths = [
  ...publicDocumentSlugs,
  ...docsPagePaths,
  formerGuidePath,
  ...homeScreenPaths,
];

/** The words docs search looks through, fetched when a person opens it. */
export const docsSearchIndexPath = "/docs/search-index.json";

export const immutableCacheControl = "public, max-age=31536000, immutable";
export const revalidateCacheControl = "no-cache";

/** Hashed or versioned trees. A missing file under one of them is a 404, never the shell. */
export const immutablePrefixes = ["/_expo/", "/assets/", "/skills/"] as const;

/** Written into each output root by the public generator for the release wiring (NOH-164). */
export const staticOutputManifestPath = "/static-output.json";

/** Release identity stamped into a candidate output by scripts/build-web-release.mjs. */
export const releaseStampPath = "/release.json";

export const associationPath = "/.well-known/apple-app-site-association";

/**
 * Headers every response carries. Production nginx sets them at server level, but each
 * location's own `add_header` replaces that list; the gateway restores only `Referrer-Policy` and
 * `X-Content-Type-Options`.
 */
export const securityHeaders = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
} as const;

/** Subset of /etc/nginx/mime.types in nginxinc/nginx-unprivileged:1.29-alpine. */
export const nginxMimeTypes: Readonly<Record<string, string>> = {
  ".css": "text/css",
  ".gif": "image/gif",
  ".htm": "text/html",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xml": "text/xml",
};

/**
 * Types the static output needs that the stock nginx table lacks. Production falls back to
 * `application/octet-stream` for these until its `types` block adds them.
 */
export const additionalMimeTypes: Readonly<Record<string, string>> = {
  ".md": "text/markdown; charset=utf-8",
  ".ttf": "font/ttf",
  ".wav": "audio/wav",
  ".webmanifest": "application/manifest+json",
  ".yaml": "application/yaml; charset=utf-8",
};

function extension(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

export function contentTypeFor(path: string): string {
  if (path === associationPath) return "application/json";
  const suffix = extension(path);
  return nginxMimeTypes[suffix] ?? additionalMimeTypes[suffix] ?? "application/octet-stream";
}

/**
 * The slash redirect for a decoded directory path, re-encoded with exactly one leading slash so
 * a request such as `/%2Fdocs` (decoded `//docs`) can never yield a protocol-relative Location.
 */
export function slashLocation(pathname: string): string {
  const segments = pathname.replace(/^\/+/, "").split("/").map(encodeURIComponent);
  return `/${segments.join("/")}/`;
}

export type StaticEntry = "file" | "directory" | null;

export type StaticResponse =
  | { status: 200; file: string; contentType: string; cacheControl: string; shell: boolean }
  | { status: 301; location: string }
  | { status: 404 };

/**
 * Answers a GET for `pathname` against an output tree. `lookup` reports whether a decoded
 * root-relative path is a file, a directory with an index.html, or absent.
 *
 * Extensionless unknown paths are signed-in app routes and get the shell. A missing path with
 * a file extension is a missing asset: it answers 404 so a stale bundle or broken image fails
 * visibly instead of parsing HTML.
 */
export function resolveStaticResponse(
  pathname: string,
  lookup: (path: string) => StaticEntry,
): StaticResponse {
  const entry = lookup(pathname);
  const file = (path: string, cacheControl: string, shell = false): StaticResponse => ({
    status: 200,
    file: path,
    contentType: contentTypeFor(path),
    cacheControl,
    shell,
  });
  if (pathname === associationPath || immutablePrefixes.some((p) => pathname.startsWith(p))) {
    return entry === "file"
      ? file(
          pathname,
          pathname === associationPath ? revalidateCacheControl : immutableCacheControl,
        )
      : { status: 404 };
  }
  if (entry === "file") return file(pathname, revalidateCacheControl);
  if (pathname.startsWith("/.well-known/")) return { status: 404 };
  if (entry === "directory") {
    // nginx `try_files $uri/` with `absolute_redirect off` sends a relative slash redirect.
    if (!pathname.endsWith("/")) return { status: 301, location: slashLocation(pathname) };
    return file(`${pathname}index.html`, revalidateCacheControl);
  }
  if (extension(pathname)) return { status: 404 };
  return file("/index.html", revalidateCacheControl, true);
}

export type StaticOwner =
  | "app-shell"
  | "association"
  | "agent-skill"
  | "bundle"
  | "font"
  | "icon"
  | "public-document"
  | "public-preview"
  | "public-media"
  | "pwa"
  | "release-metadata"
  | "search";

/** Keep unknown uploads unowned. */
export const activeCardPreviewFiles = [
  "/active-cards-playground.html",
  "/sounds/active-cards/EARSHOT-LICENSE.txt",
  "/sounds/active-cards/manifest.json",
  ...[
    "arrive",
    "complete",
    "error",
    "gather",
    "grab",
    "lock",
    "resize",
    "slot",
    "snap",
    "unlock",
  ].map((name) => `/sounds/active-cards/${name}.wav`),
];

const iconFile =
  /^\/(?:icon(?:-[\w-]+)?\.(?:png|svg)|favicon(?:-32)?\.(?:png|ico)|apple-touch-icon\.png|wordmark\.svg)$/;

/** Which generator or build step owns an output file. Unknown files are reported, not guessed. */
export function ownerOf(path: string): StaticOwner | null {
  // signup-link.js runs before the shell to carry an invite link into sign-up. load-recovery.js
  // reloads the page when one of the shell's scripts fails to download.
  if (["/index.html", "/offline.html", "/signup-link.js", "/load-recovery.js"].includes(path))
    return "app-shell";
  if (path === associationPath) return "association";
  if (path.startsWith("/skills/")) return "agent-skill";
  if (path.startsWith("/_expo/") || path.startsWith("/assets/")) return "bundle";
  if (path.startsWith("/fonts/")) return "font";
  if (iconFile.test(path)) return "icon";
  if (activeCardPreviewFiles.includes(path)) return "public-preview";
  if (path.startsWith("/brand/")) return "public-media";
  if (["/robots.txt", "/sitemap.xml", docsSearchIndexPath].includes(path)) return "search";
  if (path === staticOutputManifestPath || path === "/metadata.json" || path === releaseStampPath)
    return "release-metadata";
  if (
    /^\/(?:manifest\.webmanifest|register-pwa\.js|expo-sw\.js|sw\.js|registerSW\.js|workbox-[\w-]+\.js)$/.test(
      path,
    )
  )
    return "pwa";
  const directory = path.replace(/^\/|\/index\.html$/g, "");
  if (
    path.endsWith("/index.html") &&
    (directory === landingSlug ||
      publicDirectoryPaths.includes(directory) ||
      researchDirectory.test(directory))
  )
    return "public-document";
  return null;
}

const researchDirectory = /^docs\/research\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type StaticFile = { path: string; bytes: number; sha256: string };

export type StaticOutputManifest = {
  version: 1;
  generator: string;
  files: (StaticFile & {
    owner: StaticOwner | null;
    contentType: string;
    cacheControl: string;
  })[];
  routes: { path: string; expect: StaticResponse }[];
  headers: typeof securityHeaders;
  productionGaps: string[];
};

/**
 * Known differences between this contract and deploy/nginx.conf behind the Mac gateway. The
 * release wiring (NOH-164) closed the last four; `node deploy/check-static-output.mjs <output>`
 * fails while this list is not empty and checks the served output against the contract.
 */
export const productionGaps: string[] = [];

/** Requests every release must answer as the contract says, given the files present. */
export function canonicalRoutes(files: readonly string[]): string[] {
  const routes = new Set<string>([
    "/",
    "/today",
    "/settings",
    "/robots.txt",
    "/sitemap.xml",
    docsSearchIndexPath,
    associationPath,
    "/icon.svg",
    "/favicon-32.png",
    "/apple-touch-icon.png",
    `/${landingSlug}`,
    `/${landingSlug}/`,
    "/missing-asset.0000.png",
    "/assets/missing.0000.js",
    "/_expo/static/js/web/missing-0000.js",
    "/skills/missing.md",
  ]);
  for (const slug of publicDirectoryPaths) {
    routes.add(`/${slug}/`);
    routes.add(`/${slug}`);
  }
  for (const path of files) {
    if (path.startsWith("/skills/")) routes.add(path);
    const directory = path.replace(/^\/|\/index\.html$/g, "");
    if (path.endsWith("/index.html") && researchDirectory.test(directory)) {
      routes.add(`/${directory}/`);
      routes.add(`/${directory}`);
    }
    if (/^\/(?:manifest\.webmanifest|expo-sw\.js|sw\.js)$/.test(path)) routes.add(path);
  }
  return [...routes].sort();
}

export function lookupIn(files: readonly string[]): (path: string) => StaticEntry {
  const present = new Set(files);
  return (path) => {
    if (present.has(path)) return "file";
    const directory = path.endsWith("/") ? path : `${path}/`;
    return present.has(`${directory}index.html`) ? "directory" : null;
  };
}

export function describeStaticOutput(
  generator: string,
  files: readonly StaticFile[],
): StaticOutputManifest {
  const paths = files.map((file) => file.path);
  const lookup = lookupIn(paths);
  return {
    version: 1,
    generator,
    files: [...files]
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
      .map((file) => {
        const response = resolveStaticResponse(file.path, lookup);
        return {
          ...file,
          owner: ownerOf(file.path),
          contentType: contentTypeFor(file.path),
          cacheControl: response.status === 200 ? response.cacheControl : revalidateCacheControl,
        };
      }),
    routes: canonicalRoutes(paths).map((path) => ({
      path,
      expect: resolveStaticResponse(path, lookup),
    })),
    headers: securityHeaders,
    productionGaps,
  };
}
