// Upgrade rehearsal for the Vite PWA → Expo export cutover, in Chromium, on fixture builds (no
// Vite build or Expo export needed). An installed tab runs a Workbox-style `/sw.js` that answers
// every navigation from its cached shell, then the host starts serving the Expo export with the
// production nginx fallback (`try_files $uri $uri/ /index.html`). Run: `node e2e/check-pwa-upgrade.mjs`.
import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";
import { addExportPwa } from "../apps/mobile/scripts/export-app.mjs";

const root = await mkdtemp(join(tmpdir(), "nohmi-pwa-upgrade-"));
const viteRoot = join(root, "vite");
const expoRoot = join(root, "expo");

async function put(base, path, body) {
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), body);
}

// The old Vite PWA: precached shell, navigation fallback, skipWaiting and clientsClaim, as
// vite-plugin-pwa's `autoUpdate` Workbox worker. Its page never reloads itself, the worst case.
await put(
  viteRoot,
  "index.html",
  '<!doctype html><title>nohmi</title><script src="/assets/vite-shell.js"></script>',
);
await put(
  viteRoot,
  "assets/vite-shell.js",
  'document.documentElement.dataset.shell = "vite"; navigator.serviceWorker.register("/sw.js");',
);
await put(
  viteRoot,
  "sw.js",
  `const name = "workbox-precache-v2-" + self.location.origin + "/";
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(name).then((cache) => cache.addAll(["/index.html", "/assets/vite-shell.js"])));
});
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // As vite-plugin-pwa's navigateFallbackDenylist: public documents go to the network.
  if (url.pathname.startsWith("/v1/") || url.pathname.startsWith("/about")) return;
  if (event.request.mode === "navigate")
    event.respondWith(caches.open(name).then((cache) => cache.match("/index.html")));
  else
    event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(event.request)));
});`,
);

// The Expo export: one hashed entry chunk, a lazy route chunk, then the real PWA step.
await put(
  expoRoot,
  "index.html",
  '<!doctype html><html><head><title>nohmi</title></head><body><div id="root"></div><script src="/_expo/static/js/web/entry-0f1e2d.js" defer></script></body></html>',
);
await put(
  expoRoot,
  "_expo/static/js/web/entry-0f1e2d.js",
  'document.documentElement.dataset.shell = "expo";',
);
await put(expoRoot, "_expo/static/js/web/route-today-3c4b5a.js", "export {};");
await addExportPwa(expoRoot);

// Simulate an accepted write whose acknowledgment never reaches the old tab.
// Keep the server independent of the browser queue so a duplicate is observable.
const sent = [];
let serving = viteRoot;
let hideRetiringWorker = false;
const failOnce = new Set();
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".webmanifest": "application/manifest+json",
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/v1/fixture/sends/draft-1") {
    response.setHeader("Cache-Control", "private, no-store");
    if (request.method === "POST") {
      sent.push(request.headers["idempotency-key"]);
      response.writeHead(504).end();
    } else {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ confirmed: sent.includes("draft-1") }));
    }
    return;
  }
  if (path.startsWith("/v1/")) {
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    });
    response.end('{"private":true}');
    return;
  }
  if (failOnce.delete(path)) {
    response.writeHead(503).end();
    return;
  }
  let file = resolve(serving, `.${decodeURIComponent(path)}`);
  if (file !== serving && !file.startsWith(serving + sep)) {
    response.writeHead(400).end();
    return;
  }
  const missing = !(await stat(file).catch(() => null))?.isFile();
  // nginx today: every miss, extension or not, falls back to the shell with status 200.
  if (missing || (hideRetiringWorker && path === "/sw.js")) file = join(serving, "index.html");
  response.writeHead(200, {
    "Content-Type": mime[extname(file)] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  createReadStream(file)
    .on("error", () => response.destroy())
    .pipe(response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

/** Polls across the navigations a worker handoff causes. */
async function eventually(page, check, label) {
  const deadline = Date.now() + 30_000;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await page.evaluate(check);
      if (last) return last;
    } catch {}
    await page.waitForTimeout(200);
  }
  throw new Error(`Timed out waiting for ${label} (last: ${JSON.stringify(last)}).`);
}
const shell = () => document.documentElement.dataset.shell ?? null;
const controller = () => navigator.serviceWorker.controller?.scriptURL ?? null;
const storageState = () =>
  new Promise((done, fail) => {
    const open = indexedDB.open("nohmi-recovery", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("queue");
    open.onerror = () => fail(open.error);
    open.onsuccess = () => {
      const read = open.result.transaction("queue").objectStore("queue").get("task-1");
      read.onsuccess = async () => {
        const names = await caches.keys();
        const cached = {};
        for (const name of names)
          cached[name] = (await (await caches.open(name)).keys()).map(
            (item) => new URL(item.url).pathname,
          );
        done({
          local: localStorage.getItem("nohmi.mail-send.pending"),
          indexed: read.result ?? null,
          cached,
          registrations: (await navigator.serviceWorker.getRegistrations()).map(
            (registration) =>
              (registration.active ?? registration.installing ?? registration.waiting)?.scriptURL,
          ),
        });
      };
    };
  });

let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();

  // 1. An installed Vite tab with queued domain writes in Web Storage, IndexedDB and a cache.
  await page.goto(`${origin}/today`);
  await eventually(page, controller, "the Vite worker");
  await page.evaluate(async () => {
    localStorage.setItem("nohmi.mail-send.pending", "draft-1");
    await new Promise((done, fail) => {
      const open = indexedDB.open("nohmi-recovery", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("queue");
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const write = open.result.transaction("queue", "readwrite");
        write.objectStore("queue").put({ complete: true }, "task-1");
        write.oncomplete = done;
      };
    });
    await (await caches.open("nohmi-mail-outbox")).put("/outbox/1", new Response("queued"));
  });

  // 2. Control: an Expo deploy without the retiring worker leaves the tab on the Vite shell,
  // because the shell fallback answers /sw.js with HTML and the worker update fails.
  serving = expoRoot;
  hideRetiringWorker = true;
  await page.reload();
  await page.waitForTimeout(1500);
  assert.equal(
    await page.evaluate(shell),
    "vite",
    "control: the old shell is stuck without /sw.js",
  );
  assert.match(await page.evaluate(controller), /\/sw\.js$/);
  hideRetiringWorker = false;

  // 3. Interrupted handoff: the retiring worker's download fails once. The tab keeps the
  // complete Vite shell instead of a broken one.
  failOnce.add("/sw.js");
  await page.reload();
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(shell), "vite", "an interrupted handoff keeps the old shell");
  assert.equal(failOnce.size, 0, "the update check reached the host");

  // 4. Offline: the Vite worker still serves its shell. Reconnecting lands the upgrade.
  await context.setOffline(true);
  await page.reload();
  assert.equal(await page.evaluate(shell), "vite", "offline keeps the cached Vite shell");
  await context.setOffline(false);
  await page.reload();
  await eventually(page, () => document.documentElement.dataset.shell === "expo", "the Expo shell");
  await eventually(
    page,
    () => navigator.serviceWorker.controller?.scriptURL.endsWith("/expo-sw.js"),
    "the Expo worker",
  );
  let state = await page.evaluate(storageState);
  assert.equal(state.local, "draft-1", "queued Web Storage survives");
  assert.deepEqual(state.indexed, { complete: true }, "queued IndexedDB survives");
  assert.deepEqual(state.cached["nohmi-mail-outbox"], ["/outbox/1"], "app caches survive");
  assert(
    !Object.keys(state.cached).some((name) => name.startsWith("workbox-")),
    "Workbox caches are gone",
  );
  assert.deepEqual(state.registrations, [`${origin}/expo-sw.js`]);

  // 5. Private responses never enter a cache, before or after the handoff.
  assert.equal(
    await page.evaluate(async () => (await (await fetch("/v1/me")).json()).private),
    true,
  );
  state = await page.evaluate(storageState);
  for (const paths of Object.values(state.cached))
    assert(
      paths.every(
        (path) => !path.startsWith("/v1/") && (path === "/offline.html" || !path.endsWith(".html")),
      ),
      "no private response or document is cached",
    );

  // 6. Offline after the upgrade shows the offline page; reconnecting reopens the Expo shell.
  await context.setOffline(true);
  await page.goto(`${origin}/mail`);
  assert.equal(await page.getByRole("heading", { name: "You’re offline" }).count(), 1);
  await context.setOffline(false);
  await page.goto(`${origin}/mail`);
  assert.equal(await page.evaluate(shell), "expo");
  // Roll the host back while the original Expo document is still running. Reconcile
  // the uncertain write by identity from the new Vite tab before clearing shared state.
  const status = await page.evaluate(async () => {
    const id = localStorage.getItem("nohmi.mail-send.pending");
    const response = await fetch(`/v1/fixture/sends/${id}`, {
      method: "POST",
      headers: { "Idempotency-Key": id },
    });
    return response.status;
  });
  assert.equal(status, 504);
  serving = viteRoot;
  const rollback = await context.newPage();
  await rollback.goto(`${origin}/today`);
  await eventually(
    rollback,
    () => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js"),
    "the restored Vite worker",
  );
  assert.equal(await rollback.evaluate(shell), "vite");
  assert.equal(await page.evaluate(shell), "expo", "rollback kept the old tab alive");
  assert.equal((await rollback.evaluate(storageState)).local, "draft-1");
  await rollback.evaluate(async () => {
    const id = localStorage.getItem("nohmi.mail-send.pending");
    const receipt = await fetch(`/v1/fixture/sends/${id}`);
    if (receipt.ok && (await receipt.json()).confirmed)
      localStorage.removeItem("nohmi.mail-send.pending");
  });
  const recovered = await page.evaluate(storageState);
  assert.equal(recovered.local, null, "the old tab sees the confirmed write settle");
  assert.deepEqual(recovered.indexed, { complete: true }, "an unrelated edit survives rollback");
  assert.deepEqual(sent, ["draft-1"], "no second submission after the unknown outcome");
  assert(
    !Object.values(recovered.cached)
      .flat()
      .some((path) => path.startsWith("/v1/")),
  );
  await page.reload();
  assert.equal(await page.evaluate(shell), "vite", "old tab can reload into the rollback");
  await context.close();
  serving = expoRoot;

  // 7. Interrupted Expo install: a failed precache file leaves a working, uncontrolled page;
  // the next load installs.
  const fresh = await browser.newContext();
  const next = await fresh.newPage();
  failOnce.add("/offline.html");
  await next.goto(`${origin}/today`);
  assert.equal(await next.evaluate(shell), "expo");
  await next.waitForTimeout(1500);
  assert.equal(await next.evaluate(controller), null, "the failed install controls nothing");
  await next.reload();
  await eventually(next, controller, "the retried Expo install");
  await fresh.close();

  // 8. A Vite tab stays open while an Expo page in another tab registers. An Expo page that
  // registered /expo-sw.js directly (the pre-fix script, simulated here while /sw.js is
  // unreachable) leaves the Expo worker waiting behind the Vite worker, and update checks then
  // fetch /expo-sw.js. The current /register-pwa.js must still reach the open Vite tab.
  serving = viteRoot;
  const shared = await browser.newContext();
  const viteTab = await shared.newPage();
  await viteTab.goto(`${origin}/today`);
  await eventually(viteTab, controller, "the Vite worker in the shared context");
  serving = expoRoot;
  hideRetiringWorker = true;
  const expoTab = await shared.newPage();
  await expoTab.goto(`${origin}/about`);
  assert.equal(await expoTab.evaluate(shell), "expo");
  await expoTab.evaluate(() => navigator.serviceWorker.register("/expo-sw.js"));
  await eventually(
    expoTab,
    async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      return registration?.waiting?.scriptURL.endsWith("/expo-sw.js") ?? false;
    },
    "the Expo worker waiting behind the Vite worker",
  );
  assert.equal(await viteTab.evaluate(shell), "vite");
  hideRetiringWorker = false;
  await expoTab.reload();
  // The test never reloads the Vite tab: the retiring worker must.
  await eventually(
    viteTab,
    () => document.documentElement.dataset.shell === "expo",
    "the Vite tab's handoff",
  );
  await eventually(
    expoTab,
    () => navigator.serviceWorker.controller?.scriptURL.endsWith("/expo-sw.js"),
    "the Expo worker after the handoff",
  );
  assert.deepEqual((await expoTab.evaluate(storageState)).registrations, [`${origin}/expo-sw.js`]);
  await shared.close();
  console.log(
    "PWA upgrade rehearsal passed: stuck-shell control, interrupted handoff, offline, reconnect, storage kept, old-tab rollback with simulated queued write, interrupted install, open Vite tab beside an Expo tab.",
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
  await rm(root, { recursive: true, force: true });
}
