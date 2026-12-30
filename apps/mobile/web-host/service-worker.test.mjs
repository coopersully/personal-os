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
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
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
    "/icon-192.png",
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
    // Neither the offline page nor any cached document uses these; first use caches them.
    "/fonts/geist/geist-latin-wght-normal.woff2",
    "/icon-512.png",
    "/apple-touch-icon.png",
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

function workerHarness({ files, precache, network, existingCaches = [], beforePut }) {
  const stores = new Map(existingCaches.map((name) => [name, new Map()]));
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
      put: async (request, response) => {
        await beforePut?.(response);
        store.set(key(request), response);
      },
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
  const work = [];
  const dispatch = async (path, mode = "no-cors", method = "GET") => {
    let responded = null;
    const request = new Request(new URL(path, origin), { method });
    Object.defineProperty(request, "mode", { value: mode });
    listeners.fetch({
      request,
      respondWith: (value) => (responded = value),
      waitUntil: (promise) => work.push(promise),
    });
    return responded ? await responded : null;
  };
  const lifecycle = async (type) => {
    let done;
    listeners[type]({ waitUntil: (promise) => (done = promise) });
    await done;
  };
  const install = () => lifecycle("install");
  const activate = () => lifecycle("activate");
  return { activate, dispatch, install, installed, requests, stores, caches: context.caches, work };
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

const workspace = "/_expo/static/js/web/workspace-page-1.js";
const chunk = () => Object.defineProperty(new Response("workspace"), "type", { value: "basic" });

test("overlapping workspace loads share one download and can read it before storage finishes", async () => {
  const storage = Promise.withResolvers();
  const harness = workerHarness({
    files,
    precache: [],
    network: chunk,
    beforePut: () => storage.promise,
  });
  const bodies = [];
  const readers = Array.from({ length: 4 }, async () => {
    const response = await harness.dispatch(workspace);
    bodies.push(await response.text());
  });
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(harness.requests.length, 1);
    assert.deepEqual(bodies, Array(4).fill("workspace"));
    assert.equal(harness.work.length, 1, "the worker stays alive for the cache write");
    readers.push(
      harness.dispatch(workspace).then(async (response) => {
        assert.equal(await response.text(), "workspace");
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(harness.requests.length, 1, "a reader arriving during the write reuses it");
  } finally {
    storage.resolve();
    await Promise.all([...readers, ...harness.work]);
  }
  assert.equal(await (await harness.dispatch(workspace)).text(), "workspace");
  assert.equal(harness.requests.length, 1);
});

test("storage outages leave the public workspace chunk available over the network", async () => {
  const unavailable = async () => {
    throw new Error("Storage unavailable");
  };
  for (const failure of ["open", "match", "put"]) {
    const harness = workerHarness({
      files,
      precache: [],
      network: chunk,
      beforePut: failure === "put" ? unavailable : undefined,
    });
    if (failure === "open") harness.caches.open = unavailable;
    if (failure === "match") harness.caches.open = async () => ({ match: unavailable });
    assert.equal(await (await harness.dispatch(workspace)).text(), "workspace", failure);
    await Promise.all(harness.work);
    assert.equal(harness.requests[0].credentials, "omit");
    assert.equal(harness.requests[0].redirect, "error");
  }
});

test("an interrupted workspace download can be requested again on reconnect", async () => {
  let online = false;
  const harness = workerHarness({
    files,
    precache: [],
    network: async () => {
      if (!online) throw new TypeError("Offline");
      return chunk();
    },
  });
  await Promise.all([
    assert.rejects(harness.dispatch(workspace), /Offline/),
    assert.rejects(harness.dispatch(workspace), /Offline/),
  ]);
  assert.equal(harness.requests.length, 1);
  online = true;
  assert.equal(await (await harness.dispatch(workspace)).text(), "workspace");
  await Promise.all(harness.work);
  online = false;
  assert.equal(await (await harness.dispatch(workspace)).text(), "workspace");
  assert.equal(harness.requests.length, 2);
});

test("a transfer cut short after headers leaves no partial file or stuck download", async () => {
  let stream;
  const partial = new ReadableStream({
    start(controller) {
      stream = controller;
      controller.enqueue(new TextEncoder().encode("partial"));
    },
  });
  let online = false;
  const harness = workerHarness({
    files,
    precache: [],
    network: () =>
      online ? chunk() : Object.defineProperty(new Response(partial), "type", { value: "basic" }),
    // Cache Storage consumes the whole stream before committing the entry.
    beforePut: (response) => response.clone().arrayBuffer(),
  });
  const first = await harness.dispatch(workspace);
  const interrupted = assert.rejects(first.text(), /Interrupted/);
  stream.error(new TypeError("Interrupted"));
  await Promise.all([interrupted, ...harness.work]);
  assert.equal(harness.stores.get("nohmi-expo-shell-test").size, 0);
  online = true;
  assert.equal(await (await harness.dispatch(workspace)).text(), "workspace");
  await Promise.all(harness.work);
  online = false;
  assert.equal(await (await harness.dispatch(workspace)).text(), "workspace");
  assert.equal(harness.requests.length, 2);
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

test("install reads hashed chunks through the HTTP cache and reloads unhashed shell files", async () => {
  const harness = workerHarness({
    files,
    precache: ["/_expo/static/js/web/entry-1.js", "/offline.html"],
    network: async () => new Response("body"),
  });
  await harness.install();
  assert.deepEqual(
    harness.installed.map((request) => [new URL(request.url).pathname, request.cache]),
    [
      ["/_expo/static/js/web/entry-1.js", "default"],
      ["/offline.html", "reload"],
    ],
  );
});

test("private API, auth and recovery requests are never answered or stored", async () => {
  const harness = workerHarness({
    files,
    precache: ["/offline.html"],
    network: async () => Object.defineProperty(new Response("private"), "type", { value: "basic" }),
  });
  await harness.install();
  const privatePaths = [
    "/v1/me",
    "/v1/auth/session",
    "/v1/auth/sign-out",
    "/v1/mail/threads?cursor=1",
    "/v1/oauth/google/callback?code=1&state=2",
    "/mcp",
    "/mcp/oauth/authorize",
    "/health/live",
    "/.well-known/oauth-authorization-server",
    "/login?verifyEmail=token",
    "/login?resetPassword=token",
    "/reset-password?resetPassword=token",
  ];
  for (const path of privatePaths) {
    for (const mode of ["cors", "no-cors", "navigate"])
      assert.equal(await harness.dispatch(path, mode), null, `${mode} ${path}`);
  }
  // Signed-in documents go to the network; only a failed navigation is answered, with the
  // public offline page, and the document itself is never stored.
  assert.equal(await harness.dispatch("/today", "cors"), null);
  assert.equal(await (await harness.dispatch("/today", "navigate")).text(), "private");
  assert.deepEqual([...harness.stores.get("nohmi-expo-shell-test").keys()], ["/offline.html"]);
});

test("activation removes earlier shells and Workbox caches and keeps every other cache", async () => {
  const harness = workerHarness({
    files,
    precache: [],
    network: async () => new Response("body"),
    existingCaches: [
      "nohmi-expo-shell-old",
      "nohmi-expo-shell-test",
      "workbox-precache-v2-https://nohmi.test/",
      "workbox-runtime-https://nohmi.test/",
      "nohmi-mail-outbox",
    ],
  });
  await harness.activate();
  assert.deepEqual([...harness.stores.keys()], ["nohmi-expo-shell-test", "nohmi-mail-outbox"]);
});

test("the export ships a retiring /sw.js and registers its own worker after load", async () => {
  const output = await mkdtemp(join(tmpdir(), "expo-export-"));
  await writeFile(join(output, "index.html"), html);
  await addExportPwa(output);
  assert.equal(
    await readFile(join(output, "sw.js"), "utf8"),
    readFileSync(new URL("./retire-vite-worker.js", import.meta.url), "utf8"),
  );
  const { files: listed } = JSON.parse(
    (await readFile(join(output, "expo-sw.js"), "utf8")).match(
      /^self\.__NOHMI_EXPORT__ = (.*);$/m,
    )[1],
  );
  assert(!listed.some((path) => /^\/(?:sw|expo-sw)\.js$/.test(path)), "workers are never cached");
  assert.equal(
    await readFile(join(output, "register-pwa.js"), "utf8"),
    readFileSync(new URL("./register-pwa.js", import.meta.url), "utf8"),
  );
});

const registerScript = readFileSync(new URL("./register-pwa.js", import.meta.url), "utf8");

/** Runs /register-pwa.js against a fake container whose origin registration runs `active`. */
function registration({
  active,
  readyState = "complete",
  tauri = false,
  fail,
  pending,
  installing,
}) {
  const events = [];
  const warnings = [];
  const waiting = [];
  const worker = (path, state) => path && { scriptURL: `https://nohmi.test${path}`, state };
  const current = {
    active: worker(active, "activated"),
    installing: worker(installing, "installing"),
    waiting: worker(pending, "installed"),
  };
  const serviceWorker = {
    getRegistration: async (scope) => {
      events.push(`getRegistration ${scope}`);
      if (fail === "lookup") throw new TypeError("private scope");
      return active || pending || installing ? current : undefined;
    },
    register: async (url) => {
      events.push(`register ${url}`);
      if (fail === url) throw new TypeError("private worker URL");
      if (url !== "/sw.js") return current;
      return { installing: worker(url, "redundant") };
    },
  };
  const window = { addEventListener: (type, listener) => waiting.push([type, listener]) };
  if (tauri) window.__TAURI_INTERNALS__ = {};
  runInNewContext(registerScript, {
    console: { warn: (...args) => warnings.push(args) },
    document: { readyState },
    navigator: { serviceWorker },
    window,
    URL,
  });
  const settle = () => new Promise((done) => setImmediate(done));
  return { events, settle, waiting, warnings };
}

test("the page registers the Expo worker only after load", async () => {
  const page = registration({ active: null, readyState: "interactive" });
  await page.settle();
  assert.deepEqual(page.events, []);
  assert.equal(page.waiting[0][0], "load");
  page.waiting[0][1]();
  await page.settle();
  assert.deepEqual(page.events, ["getRegistration /", "register /expo-sw.js"]);
  for (const active of [null, "/expo-sw.js"]) {
    const loaded = registration({ active });
    await loaded.settle();
    assert.deepEqual(loaded.events, ["getRegistration /", "register /expo-sw.js"], active);
  }
  const desktop = registration({ active: "/sw.js", tauri: true });
  await desktop.settle();
  assert.deepEqual(desktop.events, [], "never inside the desktop webview");
});

test("lookup and registration failures report a fixed warning without changing workers", async () => {
  for (const [fail, operation] of [
    ["lookup", "registration lookup"],
    ["/sw.js", "Vite retirement"],
    ["/expo-sw.js", "Expo registration"],
  ]) {
    const page = registration({ active: fail === "/expo-sw.js" ? null : "/sw.js", fail });
    await page.settle();
    assert.deepEqual(
      page.events,
      fail === "lookup" ? ["getRegistration /"] : ["getRegistration /", `register ${fail}`],
    );
    assert.deepEqual(page.warnings, [
      [`nohmi service worker ${operation} failed. Retrying on the next load.`],
    ]);
  }
});

test("a redundant retirement never switches the registration to Expo", async () => {
  const page = registration({ active: "/sw.js", pending: "/expo-sw.js" });
  await page.settle();
  assert.deepEqual(page.events, ["getRegistration /", "register /sw.js"]);
});

test("a pending retirement stays in place until the last controlled tab closes", async () => {
  for (const state of [{ pending: "/sw.js" }, { installing: "/sw.js" }]) {
    const page = registration({ active: "/sw.js", ...state });
    await page.settle();
    assert.deepEqual(page.events, ["getRegistration /"]);
    assert.deepEqual(page.warnings, []);
  }
});

function retiringHarness({ cacheNames, fail }) {
  const warnings = [];
  const stores = new Set(cacheNames);
  const events = [];
  const listeners = {};
  const self = {
    addEventListener: (type, listener) => {
      listeners[type] = listener;
    },
    skipWaiting: async () => events.push("skipWaiting"),
    registration: {
      unregister: async () => {
        events.push("unregister");
        if (fail === "unregister") throw new Error("private registration URL");
      },
    },
    clients: {
      claim: async () => events.push("claim"),
      matchAll: async (options) => {
        events.push(`matchAll ${options.type}`);
        return [];
      },
    },
  };
  const context = {
    console: { warn: (...args) => warnings.push(args) },
    self,
    caches: {
      keys: async () => {
        if (fail === "keys") throw new Error("private storage URL");
        return [...stores];
      },
      delete: async (name) => {
        if (fail === "delete") throw new Error(name);
        events.push(`delete ${name}`);
        return stores.delete(name);
      },
    },
  };
  runInNewContext(readFileSync(new URL("./retire-vite-worker.js", import.meta.url)), context);
  const lifecycle = async (type) => {
    let done;
    listeners[type]({ waitUntil: (promise) => (done = promise) });
    await done;
  };
  return { events, lifecycle, listeners, stores, warnings };
}

test("retirement waits for all clients and cleans only app shell caches on activation", async () => {
  const harness = retiringHarness({
    cacheNames: [
      "workbox-precache-v2-https://nohmi.test/",
      "workbox-runtime-https://nohmi.test/",
      "nohmi-expo-shell-current",
      "nohmi-mail-outbox",
    ],
  });
  assert.deepEqual(Object.keys(harness.listeners), ["activate"]);
  assert.deepEqual(harness.events, []);
  await harness.lifecycle("activate");
  assert.deepEqual(harness.events, [
    "delete workbox-precache-v2-https://nohmi.test/",
    "delete workbox-runtime-https://nohmi.test/",
    "delete nohmi-expo-shell-current",
    "unregister",
  ]);
  assert.deepEqual([...harness.stores], ["nohmi-mail-outbox"]);
});

test("a storage failure reports no cache details and still retires the Vite registration", async () => {
  for (const fail of ["keys", "delete"]) {
    const harness = retiringHarness({ cacheNames: ["workbox-private-name"], fail });
    await harness.lifecycle("activate");
    assert.deepEqual(harness.events, ["unregister"]);
    assert.deepEqual(harness.warnings, [["nohmi cache cleanup failed. Continuing retirement."]]);
  }
});

test("a failed unregister rejects activation without exposing the registration URL", async () => {
  const harness = retiringHarness({ cacheNames: [], fail: "unregister" });
  await assert.rejects(harness.lifecycle("activate"), {
    message: "nohmi service worker unregistration failed.",
  });
});

const recoveryScript = readFileSync(new URL("./load-recovery.js", import.meta.url), "utf8");

/** Runs /load-recovery.js in a page that is still loading; `stored` is its sessionStorage. */
function recoveryPage(stored = new Map(), { storage = true } = {}) {
  const listeners = {};
  const page = { reloads: 0, shown: [], stored };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {}, append() {} });
  const document = {
    readyState: "interactive",
    createElement: element,
    body: { append: (node) => page.shown.push(node) },
  };
  runInNewContext(recoveryScript, {
    document,
    location: { reload: () => (page.reloads += 1) },
    get sessionStorage() {
      if (!storage) throw new Error("blocked");
      return {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => stored.set(key, value),
        removeItem: (key) => stored.delete(key),
      };
    },
    window: { addEventListener: (type, listener) => (listeners[type] = listener) },
  });
  page.fail = (src, tagName = "SCRIPT") =>
    listeners.error({ target: { tagName, getAttribute: () => src } });
  page.load = () => {
    document.readyState = "complete";
    listeners.load();
  };
  return page;
}

test("a failed app script reloads the page once, then says so", () => {
  const stored = new Map();
  const first = recoveryPage(stored);
  first.fail("/_expo/static/js/web/__common-1.js");
  first.fail("/_expo/static/js/web/entry-1.js");
  first.load();
  assert.deepEqual([first.reloads, first.shown.length], [1, 0]);

  const second = recoveryPage(stored);
  second.fail("/_expo/static/js/web/entry-1.js");
  assert.deepEqual([second.reloads, second.shown.length], [0, 1]);

  recoveryPage(stored).load();
  assert.equal(stored.size, 0, "a good load allows one reload next time");
});

test("other failures never reload the page", () => {
  const page = recoveryPage();
  page.fail("/brand/dawn.webp", "IMG");
  page.fail("https://example.com/other.js");
  page.load();
  page.fail("/_expo/static/js/web/workspace-page-1.js");
  assert.deepEqual([page.reloads, page.shown.length], [0, 0]);

  const blocked = recoveryPage(new Map(), { storage: false });
  blocked.fail("/_expo/static/js/web/entry-1.js");
  assert.deepEqual([blocked.reloads, blocked.shown.length], [0, 1]);
});
