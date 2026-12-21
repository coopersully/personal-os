// Upgrade rehearsal for the Vite PWA → Expo export cutover, in Chromium, on fixture builds (no
// Vite build or Expo export needed). An installed tab runs a Workbox-style `/sw.js` that answers
// app navigations from its cached shell. The fixture host models the nginx missing-worker
// response and a legacy HTML fallback. Run: `node e2e/check-pwa-upgrade.mjs`.
import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { chromium, expect } from "@playwright/test";
import { addExportPwa } from "../apps/mobile/scripts/export-app.mjs";

const root = await mkdtemp(join(tmpdir(), "nohmi-pwa-upgrade-"));
const viteRoot = join(root, "vite");
const expoRoot = join(root, "expo");

async function put(base, path, body) {
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), body);
}

// Use the installed plugin client, including its autoUpdate reload on external
// activation. A bare serviceWorker.register() would miss that second reload path.
const web = createRequire(new URL("../apps/web/package.json", import.meta.url));
const plugin = await readFile(web.resolve("vite-plugin-pwa/dist/client/build/register.js"), "utf8");
const register = plugin
  .replaceAll("__SW__", "/sw.js")
  .replace("__SCOPE__", "/")
  .replace("__TYPE__", "classic")
  .replace("__SW_AUTO_UPDATE__", "true")
  .replace("__SW_SELF_DESTROYING__", "false")
  .replace('"workbox-window"', '"/assets/workbox-window.js"');
await put(
  viteRoot,
  "assets/workbox-window.js",
  await readFile(web.resolve("workbox-window/build/workbox-window.prod.mjs")),
);
await put(
  viteRoot,
  "index.html",
  '<!doctype html><title>nohmi</title><textarea aria-label="Draft"></textarea><script type="module" src="/assets/vite-shell.js"></script>',
);
await put(
  viteRoot,
  "assets/vite-shell.js",
  `${register}
document.documentElement.dataset.shell = "vite";
registerSW({ immediate: true, onRegisteredSW() { document.documentElement.dataset.registered = "yes"; } });`,
);
await put(
  viteRoot,
  "sw.js",
  `const name = "workbox-precache-v2-" + self.location.origin + "/";
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(name).then((cache) => cache.addAll(["/index.html", "/assets/vite-shell.js", "/assets/workbox-window.js"])));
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
let legacyWorkerHtml = false;
const saves = [];
const held = Promise.withResolvers();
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
    if (path === "/v1/fixture/draft" && request.method === "PATCH") {
      let body = "";
      for await (const chunk of request) body += chunk;
      saves.push(body);
      await held.promise;
    }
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
  if (missing || (hideRetiringWorker && path === "/sw.js")) {
    // deploy/nginx.conf returns 404 for a missing asset, including /sw.js.
    if (extname(path) && !(legacyWorkerHtml && path === "/sw.js")) {
      response.writeHead(404, { "Cache-Control": "no-cache" }).end();
      return;
    }
    file = join(serving, "index.html");
  }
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

async function eventually(page, check, label) {
  // A navigation can destroy the execution context mid-poll; treat that as "not yet".
  await expect
    .poll(() => page.evaluate(check).catch(() => false), { timeout: 30_000, message: label })
    .toBeTruthy();
}

const retirementWaiting = async () => {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration?.waiting?.scriptURL.endsWith("/sw.js");
};

async function reopenAfterRetirement(context) {
  const reopened = await context.newPage();
  await reopened.goto(`${origin}/today`);
  assert.equal(await reopened.evaluate(shell), "expo");
  await eventually(
    reopened,
    () => navigator.serviceWorker.controller?.scriptURL.endsWith("/expo-sw.js"),
    "the Expo worker after all Vite clients closed",
  );
  return reopened;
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
  let page = await context.newPage();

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

  // 2. Both the current 404 and a legacy HTML response prevent the browser
  // from installing a missing retiring worker. The old shell remains available.
  serving = expoRoot;
  hideRetiringWorker = true;
  const updateRejected = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      return registration.update().then(
        () => false,
        () => true,
      );
    });
  for (const status of [404, 200]) {
    legacyWorkerHtml = status === 200;
    const response = await context.request.get(`${origin}/sw.js`);
    assert.equal(response.status(), status);
    if (legacyWorkerHtml) assert.equal(response.headers()["content-type"], "text/html");
    await page.reload();
    assert.equal(await updateRejected(), true);
    assert.equal(await page.evaluate(shell), "vite");
    assert.match(await page.evaluate(controller), /\/sw\.js$/);
  }
  legacyWorkerHtml = false;
  hideRetiringWorker = false;

  // 3. Interrupted handoff: the retiring worker's download fails once. The tab keeps the
  // complete Vite shell instead of a broken one.
  failOnce.add("/sw.js");
  assert.equal(await updateRejected(), true);
  assert.equal(await page.evaluate(shell), "vite", "an interrupted handoff keeps the old shell");
  assert.equal(failOnce.size, 0, "the update check reached the host");

  // 4. Vite still works offline. Reconnecting stages retirement until the tab closes.
  await context.setOffline(true);
  await page.reload();
  assert.equal(await page.evaluate(shell), "vite", "offline keeps the cached Vite shell");
  await context.setOffline(false);
  await page.evaluate(async () => {
    const active = await navigator.serviceWorker.getRegistration("/");
    await active.update();
  });
  await eventually(page, retirementWaiting, "retirement waiting behind the Vite tab");
  assert.equal(await page.evaluate(shell), "vite");
  await page.close();
  page = await reopenAfterRetirement(context);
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
  // The tab started under /expo-sw.js, so the autoUpdate client treats /sw.js as an update and
  // reloads once it activates. Wait for that reload before evaluating in the tab.
  await eventually(
    rollback,
    () =>
      performance.getEntriesByType("navigation")[0]?.type === "reload" &&
      document.documentElement.dataset.registered === "yes" &&
      navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js"),
    "the restored Vite tab after its update reload",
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
  await expect.poll(() => failOnce.size).toBe(0);
  await eventually(
    next,
    async () => !(await navigator.serviceWorker.getRegistration("/")),
    "the failed Expo install was discarded",
  );
  assert.equal(await next.evaluate(controller), null, "the failed install controls nothing");
  await next.reload();
  await eventually(next, controller, "the retried Expo install");
  await fresh.close();

  // 8. A Vite tab stays open while an Expo page in another tab registers. An Expo page that
  // registered /expo-sw.js directly (the pre-fix script, simulated here while /sw.js is
  // unreachable) leaves the Expo worker waiting behind the Vite worker, and update checks then
  // fetch /expo-sw.js. Restore the retirement without interrupting an in-flight save.
  serving = viteRoot;
  const shared = await browser.newContext();
  const viteTab = await shared.newPage();
  const editUrl = `${origin}/mail?view=drafts`;
  await viteTab.goto(editUrl);
  await eventually(viteTab, controller, "the Vite worker in the shared context");
  await eventually(
    viteTab,
    () => document.documentElement.dataset.registered,
    "Vite autoUpdate listener",
  );
  const editor = viteTab.getByRole("textbox", { name: "Draft" });
  await editor.fill("Saving");
  await viteTab.evaluate(() => {
    window.save = fetch("/v1/fixture/draft", {
      method: "PATCH",
      body: document.querySelector("textarea").value,
    }).then((response) => response.json());
  });
  await expect.poll(() => saves).toEqual(["Saving"]);
  await editor.fill("Newer unsaved text");
  serving = expoRoot;
  hideRetiringWorker = true;
  const publicTab = await shared.newPage();
  await publicTab.clock.install();
  await publicTab.addInitScript(() => {
    const container = navigator.serviceWorker;
    const register = container.register.bind(container);
    window.registeredWorkers = [];
    container.register = (url, options) => {
      window.registeredWorkers.push(url);
      return register(url, options);
    };
  });
  // Synthetic Expo document on a path the Vite worker passes through.
  // The real /about is generated static HTML and does not run this fixture.
  await publicTab.goto(`${origin}/about`);
  assert.equal(await publicTab.evaluate(shell), "expo");
  await publicTab.evaluate(() => navigator.serviceWorker.register("/expo-sw.js"));
  await eventually(
    publicTab,
    async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      return registration?.waiting?.scriptURL.endsWith("/expo-sw.js") ?? false;
    },
    "the Expo worker waiting behind the Vite worker",
  );
  assert.equal(await viteTab.evaluate(shell), "vite");
  hideRetiringWorker = false;
  await publicTab.reload();
  await eventually(publicTab, retirementWaiting, "retirement replacing the waiting Expo worker");
  // Advance the browser clock past the old fallback deadline without a wall-clock sleep.
  await publicTab.clock.fastForward(11_000);
  assert.equal(
    await publicTab.evaluate(() => window.registeredWorkers.includes("/expo-sw.js")),
    false,
  );
  assert.equal(await publicTab.evaluate(retirementWaiting), true);
  assert.equal(await viteTab.evaluate(shell), "vite");
  assert.equal(viteTab.url(), editUrl);
  assert.equal(await editor.inputValue(), "Newer unsaved text");
  assert(
    Object.keys((await viteTab.evaluate(storageState)).cached).some((name) =>
      name.startsWith("workbox-"),
    ),
  );
  await publicTab.close();
  assert.equal(await viteTab.evaluate(retirementWaiting), true, "one Vite client still editing");
  held.resolve();
  assert.deepEqual(await viteTab.evaluate(() => window.save), { private: true });
  assert.equal(await editor.inputValue(), "Newer unsaved text");
  assert.deepEqual(saves, ["Saving"], "the update never repeated the save");
  await viteTab.close();
  const expoTab = await reopenAfterRetirement(shared);
  assert.deepEqual((await expoTab.evaluate(storageState)).registrations, [`${origin}/expo-sw.js`]);
  await shared.close();
  console.log(
    "PWA upgrade rehearsal passed: stuck-shell control, interrupted handoff, offline, reconnect, storage kept, old-tab rollback with simulated queued write, interrupted install, open Vite tab beside an Expo tab.",
  );
} finally {
  await browser?.close();
  held.resolve();
  await new Promise((done) => server.close(done));
  await rm(root, { recursive: true, force: true });
}
