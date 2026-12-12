// Run after `pnpm --filter @personal-os/mobile export:web`; an optional argument selects the export.
import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(process.argv[2] ?? "apps/mobile/dist");
await stat(join(root, "expo-sw.js"));
const mime = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};
const server = createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/v1/private-example") {
    response.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "private, no-store",
    });
    response.end('{"private":true}');
    return;
  }
  let file = resolve(root, `.${decodeURIComponent(path)}`);
  if (file !== root && !file.startsWith(root + sep)) {
    response.writeHead(400).end();
    return;
  }
  if (!(await stat(file).catch(() => null))?.isFile()) {
    if (path.startsWith("/v1/") || extname(path)) {
      response.writeHead(404).end();
      return;
    }
    file = join(root, "index.html");
  }
  response.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" });
  createReadStream(file)
    .on("error", () => response.destroy())
    .pipe(response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${origin}/login`);
  const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
  assert.equal((await (await context.request.get(origin + manifest)).json()).name, "nohmi");
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, {
    timeout: 60_000,
  });
  assert.equal(
    await page.evaluate(async () => (await (await fetch("/v1/private-example")).json()).private),
    true,
  );
  const cached = await page.evaluate(async () => {
    const [name] = (await caches.keys()).filter((item) => item.startsWith("nohmi-expo-shell-"));
    return (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname);
  });
  assert(cached.some((path) => path.startsWith("/_expo/static/js/web/")));
  assert(cached.includes("/offline.html"));
  assert(cached.every((path) => !path.startsWith("/v1/")));
  await context.setOffline(true);
  await page.goto(`${origin}/today`);
  assert.equal(await page.getByRole("heading", { name: "You’re offline" }).count(), 1);
  assert.equal(
    await page.evaluate(() =>
      fetch("/v1/private-example").then(
        () => false,
        () => true,
      ),
    ),
    true,
  );
  await context.setOffline(false);
  await page.getByRole("link", { name: "Try again" }).click();
  await page.waitForFunction(() => Boolean(document.getElementById("root")));
  await context.close();
  const desktop = await browser.newContext();
  await desktop.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {};
  });
  const shell = await desktop.newPage();
  await shell.goto(`${origin}/offline.html`);
  await shell.addScriptTag({ url: `${origin}/register-pwa.js` });
  assert.equal(
    await shell.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    0,
  );
  console.log(
    `Expo export passed Chromium offline, reconnect, private API and desktop checks (${cached.length} cached assets).`,
  );
} finally {
  await browser?.close();
  await new Promise((done) => server.close(done));
}
