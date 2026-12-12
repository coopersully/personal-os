import { readdirSync, readFileSync } from "node:fs";
import { legacyGuideChapters } from "./guide-pages.js";
import { publicDocuments } from "./layout.js";
import {
  activeCardPreviewFiles,
  additionalMimeTypes,
  canonicalRoutes,
  contentTypeFor,
  describeStaticOutput,
  immutableCacheControl,
  lookupIn,
  ownerOf,
  publicDirectoryPaths,
  publicDocumentSlugs,
  resolveStaticResponse,
  slashLocation,
} from "./static-output.js";

const files = [
  "/index.html",
  "/offline.html",
  "/privacy/index.html",
  "/docs/index.html",
  "/docs/mail/index.html",
  "/.well-known/apple-app-site-association",
  "/_expo/static/js/web/entry-abc.js",
  "/assets/index-abc.css",
  "/skills/nohmi-setup/v0.3.0/SKILL.md",
  "/manifest.webmanifest",
  "/expo-sw.js",
  "/robots.txt",
  "/icon.svg",
  "/brand/og.jpg",
  "/previews/tasks/index.html",
];
const lookup = lookupIn(files);

describe("static delivery contract", () => {
  it("lists exactly the documents and legacy guide pages the site renders", () => {
    expect(publicDocumentSlugs).toEqual(publicDocuments.map(({ slug }) => slug));
    expect(publicDirectoryPaths).toEqual([
      ...publicDocumentSlugs,
      ...legacyGuideChapters.map((chapter) => `docs/${chapter}`),
    ]);
  });

  it("serves hashed trees immutably and answers a missing hashed file with 404", () => {
    expect(resolveStaticResponse("/_expo/static/js/web/entry-abc.js", lookup)).toMatchObject({
      status: 200,
      cacheControl: immutableCacheControl,
      contentType: "application/javascript",
    });
    for (const missing of [
      "/_expo/static/js/web/missing.js",
      "/assets/missing.png",
      "/skills/missing.md",
      "/.well-known/missing",
    ]) {
      expect(resolveStaticResponse(missing, lookup)).toEqual({ status: 404 });
    }
    expect(resolveStaticResponse("/skills/nohmi-setup/v0.3.0/SKILL.md", lookup)).toMatchObject({
      contentType: "text/markdown; charset=utf-8",
      cacheControl: immutableCacheControl,
    });
  });

  it("serves the association file as revalidated JSON and 404s when absent", () => {
    expect(resolveStaticResponse("/.well-known/apple-app-site-association", lookup)).toMatchObject({
      status: 200,
      contentType: "application/json",
      cacheControl: "no-cache",
    });
    expect(resolveStaticResponse("/.well-known/apple-app-site-association", lookupIn([]))).toEqual({
      status: 404,
    });
  });

  it("redirects directory pages to their slash form and serves their index", () => {
    expect(resolveStaticResponse("/privacy", lookup)).toEqual({
      status: 301,
      location: "/privacy/",
    });
    expect(resolveStaticResponse("/docs/mail/", lookup)).toMatchObject({
      status: 200,
      file: "/docs/mail/index.html",
      contentType: "text/html",
      cacheControl: "no-cache",
      shell: false,
    });
  });

  it("keeps slash redirects on the request origin for encoded paths", () => {
    expect(resolveStaticResponse("//docs", lookupIn(["//docs/index.html"]))).toEqual({
      status: 301,
      location: "/docs/",
    });
    expect(slashLocation("/docs")).toBe("/docs/");
    expect(slashLocation("///evil.example/x")).toBe("/evil.example/x/");
    expect(slashLocation("/a b/c")).toBe("/a%20b/c/");
  });

  it("gives app routes the shell but missing assets a real 404", () => {
    expect(resolveStaticResponse("/today", lookup)).toMatchObject({
      status: 200,
      file: "/index.html",
      shell: true,
    });
    expect(resolveStaticResponse("/brand/missing.webp", lookup)).toEqual({ status: 404 });
    expect(resolveStaticResponse("/icon.svg", lookup)).toMatchObject({
      contentType: "image/svg+xml",
      cacheControl: "no-cache",
    });
  });

  it("serves the card iframe and its sound pack without claiming unrelated files", () => {
    const root = new URL("../../../public/", import.meta.url);
    expect(readFileSync(new URL("active-cards-playground.html", root), "utf8")).toContain(
      "nohmi:active-cards-ready",
    );
    const pack = readdirSync(new URL("sounds/active-cards/", root)).map(
      (name) => `/sounds/active-cards/${name}`,
    );
    expect([...activeCardPreviewFiles].sort()).toEqual(
      ["/active-cards-playground.html", ...pack].sort(),
    );
    for (const [path, contentType] of [
      ["/active-cards-playground.html", "text/html"],
      ["/sounds/active-cards/complete.wav", "audio/wav"],
      ["/sounds/active-cards/manifest.json", "application/json"],
      ["/sounds/active-cards/EARSHOT-LICENSE.txt", "text/plain"],
    ] as const) {
      expect(ownerOf(path)).toBe("public-preview");
      expect(resolveStaticResponse(path, lookupIn([path]))).toMatchObject({
        status: 200,
        file: path,
        shell: false,
        cacheControl: "no-cache",
        contentType,
      });
      expect(resolveStaticResponse(path, lookup)).toEqual({ status: 404 });
    }
    expect(ownerOf("/sounds/active-cards/unknown.wav")).toBeNull();
    expect(ownerOf("/sounds/active-cards/extra.html")).toBeNull();
  });

  it("types files the stock nginx table lacks", () => {
    expect(contentTypeFor("/manifest.webmanifest")).toBe(additionalMimeTypes[".webmanifest"]);
    expect(contentTypeFor("/fonts/geist.ttf")).toBe("font/ttf");
    expect(contentTypeFor("/LICENSE")).toBe("application/octet-stream");
    expect(contentTypeFor("/.hidden")).toBe("application/octet-stream");
  });

  it("assigns every known output file an owner and leaves unknown files unowned", () => {
    expect(
      Object.fromEntries(
        [
          ...files,
          "/fonts/geist/a.woff2",
          "/sitemap.xml",
          "/static-output.json",
          "/unexpected.bin",
          "/about/extra.html",
        ].map((path) => [path, ownerOf(path)]),
      ),
    ).toEqual({
      "/index.html": "app-shell",
      "/offline.html": "app-shell",
      "/privacy/index.html": "public-document",
      "/docs/index.html": "public-document",
      "/docs/mail/index.html": "public-document",
      "/.well-known/apple-app-site-association": "association",
      "/_expo/static/js/web/entry-abc.js": "bundle",
      "/assets/index-abc.css": "bundle",
      "/skills/nohmi-setup/v0.3.0/SKILL.md": "agent-skill",
      "/manifest.webmanifest": "pwa",
      "/expo-sw.js": "pwa",
      "/robots.txt": "search",
      "/icon.svg": "icon",
      "/brand/og.jpg": "public-media",
      "/previews/tasks/index.html": "public-preview",
      "/fonts/geist/a.woff2": "font",
      "/sitemap.xml": "search",
      "/static-output.json": "release-metadata",
      "/unexpected.bin": null,
      "/about/extra.html": null,
    });
  });

  it("describes an output with its files, expected routes and no production gaps", () => {
    const manifest = describeStaticOutput(
      "test",
      files.map((path) => ({ path, bytes: 1, sha256: "x" })),
    );
    expect(manifest.files.map((file) => file.path)).toEqual([...files].sort());
    expect(manifest.files.find((file) => file.path === "/assets/index-abc.css")).toMatchObject({
      owner: "bundle",
      contentType: "text/css",
      cacheControl: immutableCacheControl,
    });
    const routes = Object.fromEntries(manifest.routes.map(({ path, expect }) => [path, expect]));
    expect(routes["/privacy"]).toEqual({ status: 301, location: "/privacy/" });
    expect(routes["/skills/nohmi-setup/v0.3.0/SKILL.md"]).toMatchObject({ status: 200 });
    expect(routes["/manifest.webmanifest"]).toMatchObject({ status: 200 });
    expect(routes["/missing-asset.0000.png"]).toEqual({ status: 404 });
    expect(routes["/about/"]).toMatchObject({ status: 200, shell: true });
    expect(manifest.productionGaps).toEqual([]);
    expect(canonicalRoutes([])).toContain("/docs/agents/");
  });
});
