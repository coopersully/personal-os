// Focused tests for the Expo export's service worker: what it installs and what it may store.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { addExportPwa, criticalExportFiles } from "../scripts/export-app.mjs";

const html = `<!doctype html><html><head>
<link rel="preload" href="/_expo/static/css/styles-1.css" as="style">
<link rel="stylesheet" href="/_expo/static/css/styles-1.css"></head><body><div id="root"></div>
<script src="/_expo/static/js/web/__expo-metro-runtime-1.js" defer></script><script src="/_expo/static/js/web/__common-1.js" defer></script><script src="/_expo/static/js/web/entry-1.js" defer></script>
</body></html>`;

const exportFiles = [
  "/_expo/static/css/styles-1.css",
  "/_expo/static/css/lazy-1.css",
  "/_expo/static/js/web/__expo-metro-runtime-1.js",
  "/_expo/static/js/web/__common-1.js",
  "/_expo/static/js/web/entry-1.js",
  "/_expo/static/js/web/workspace-page-1.js",
  "/assets/node_modules/example/icon.1234.png",
  "/brand/scenery/dawn.webp",
  "/fonts/geist/geist-latin-wght-normal.woff2",
  "/fonts/geist/geist-cyrillic-wght-normal.woff2",
  "/favicon.ico",
  "/icon.svg",
];

async function exportFixture() {
  const output = await mkdtemp(join(tmpdir(), "expo-export-"));
  await writeFile(join(output, "index.html"), html);
  for (const path of [...exportFiles, "/metadata.json", "/_expo/static/js/web/entry-1.js.map"]) {
    await mkdir(dirname(join(output, path)), { recursive: true });
    await writeFile(join(output, path), path);
  }
  await addExportPwa(output);
  const worker = await readFile(join(output, "expo-sw.js"), "utf8");
  return JSON.parse(worker.match(/^self\.__NOHMI_EXPORT__ = (.*);$/m)[1]);
}

test("the worker installs only the shell the exported HTML needs", async () => {
  const { cacheName, files, precache } = await exportFixture();
  assert.match(cacheName, /^nohmi-expo-shell-[0-9a-f]{20}$/);
  assert.deepEqual(precache, [
    "/_expo/static/css/styles-1.css",
    "/_expo/static/js/web/__common-1.js",
    "/_expo/static/js/web/__expo-metro-runtime-1.js",
    "/_expo/static/js/web/entry-1.js",
    "/favicon.ico",
    "/fonts/geist/geist-latin-wght-normal.woff2",
    "/icon.svg",
    "/manifest.webmanifest",
    "/offline.html",
    "/register-pwa.js",
  ]);
  for (const path of [
    "/_expo/static/css/lazy-1.css",
    "/_expo/static/js/web/workspace-page-1.js",
    "/assets/node_modules/example/icon.1234.png",
    "/brand/scenery/dawn.webp",
    "/fonts/geist/geist-cyrillic-wght-normal.woff2",
  ]) {
    assert(files.includes(path), `${path} stays cacheable on demand`);
    assert(!precache.includes(path), `${path} is not installed up front`);
  }
  assert(!files.includes("/metadata.json"));
  assert(!files.some((path) => path.endsWith(".map")));
  assert(precache.every((path) => files.includes(path)));
});

test("critical files come from the HTML, not from every export chunk", () => {
  assert.deepEqual(
    criticalExportFiles(html, ["/_expo/static/js/web/entry-1.js", "/_expo/static/js/web/a-1.js"]),
    ["/_expo/static/js/web/entry-1.js"],
  );
});

function workerHarness({ files, precache, network }) {
  const stores = new Map();
  const cacheFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    const key = (request) =>
      new URL(typeof request === "string" ? request : request.url, origin).pathname;
    return {
      addAll: async (requests) => {
        for (const request of requests) {
          installed.push(request);
          store.set(key(request), await network(request));
        }
      },
      match: async (request) => store.get(key(request))?.clone(),
      put: async (request, response) => void store.set(key(request), response),
    };
  };
  const origin = "https://nohmi.test";
  const listeners = {};
  const requests = [];
  const installed = [];
  const self = {
    __NOHMI_EXPORT__: { cacheName: "nohmi-expo-shell-test", files, precache },
    location: new URL(origin),
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    clients: { claim: async () => {} },
  };
  const context = {
    self,
    caches: {
      open: async (name) => cacheFor(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    },
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      requests.push(request);
      return network(request);
    },
    // A worker resolves relative request URLs against its own origin.
    Request: class extends Request {
      constructor(input, init) {
        super(typeof input === "string" ? new URL(input, origin) : input, init);
      }
    },
    Response,
    URL,
  };
  runInNewContext(readFileSync(new URL("./expo-service-worker.js", import.meta.url)), context);
  const dispatch = async (path, mode = "no-cors", method = "GET") => {
    let responded = null;
    const request = new Request(new URL(path, origin), { method });
    Object.defineProperty(request, "mode", { value: mode });
    listeners.fetch({ request, respondWith: (value) => (responded = value) });
    return responded ? await responded : null;
  };
  const install = async () => {
    let done;
    listeners.install({ waitUntil: (promise) => (done = promise) });
    await done;
  };
  return { dispatch, install, installed, requests, stores };
}

const files = [
  "/_expo/static/js/web/entry-1.js",
  "/_expo/static/js/web/workspace-page-1.js",
  "/brand/scenery/dawn.webp",
  "/offline.html",
];

test("install fetches only the critical files, without credentials", async () => {
  const harness = workerHarness({
    files,
    precache: ["/_expo/static/js/web/entry-1.js", "/offline.html"],
    network: async () => new Response("body"),
  });
  await harness.install();
  assert.deepEqual(
    harness.installed.map((request) => [new URL(request.url).pathname, request.credentials]),
    [
      ["/_expo/static/js/web/entry-1.js", "omit"],
      ["/offline.html", "omit"],
    ],
  );
  assert.equal(harness.requests.length, 0);
  assert.deepEqual(
    [...harness.stores.get("nohmi-expo-shell-test").keys()],
    ["/_expo/static/js/web/entry-1.js", "/offline.html"],
  );
});

test("export files load on demand once, then from the cache", async () => {
  let status = 503;
  const harness = workerHarness({
    files,
    precache: [],
    // Responses built in Node report type "default"; a browser reports same-origin as "basic".
    network: async (request) =>
      Object.defineProperty(new Response(new URL(request.url).pathname, { status }), "type", {
        value: "basic",
      }),
  });
  // A failed response is passed through and not stored.
  assert.equal((await harness.dispatch("/_expo/static/js/web/workspace-page-1.js")).status, 503);
  assert.equal(harness.stores.get("nohmi-expo-shell-test").size, 0);
  status = 200;
  await harness.dispatch("/_expo/static/js/web/workspace-page-1.js");
  await harness.dispatch("/_expo/static/js/web/workspace-page-1.js");
  assert.equal(harness.requests.length, 2, "the second load is served from the cache");
  assert.equal(harness.requests[1].credentials, "omit");
  // Anything outside the export file list is never answered or stored by the worker.
  for (const path of [
    "/v1/me",
    "/v1/oauth/callback?code=1",
    "/_expo/static/js/web/workspace-page-1.js?v=2",
    "/brand/unknown.png",
    "/today",
  ])
    assert.equal(await harness.dispatch(path), null, path);
  assert.equal(await harness.dispatch("/brand/scenery/dawn.webp", "no-cors", "POST"), null);
  assert.deepEqual(
    [...harness.stores.get("nohmi-expo-shell-test").keys()],
    ["/_expo/static/js/web/workspace-page-1.js"],
  );
});

test("an offline navigation shows the offline page and never caches documents", async () => {
  const harness = workerHarness({
    files,
    precache: ["/offline.html"],
    network: async (request) => {
      if (new URL(request.url).pathname === "/offline.html") return new Response("offline");
      throw new TypeError("Failed to fetch");
    },
  });
  await harness.install();
  assert.equal(await (await harness.dispatch("/today", "navigate")).text(), "offline");
  assert.deepEqual([...harness.stores.get("nohmi-expo-shell-test").keys()], ["/offline.html"]);
});

test("only web-only exports tree-shake the production graph", async () => {
  const { exportTreeShaking } = await import("../scripts/export-app.mjs");
  const shaken = { EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: "1", EXPO_UNSTABLE_TREE_SHAKING: "1" };
  assert.deepEqual(exportTreeShaking(["--platform", "web"]), shaken);
  assert.deepEqual(
    exportTreeShaking(["--platform", "web", "--clear", "--max-workers", "2"]),
    shaken,
  );
  assert.deepEqual(exportTreeShaking(["--platform", "ios", "--platform", "web"]), {});
  assert.deepEqual(exportTreeShaking([]), {});
});
