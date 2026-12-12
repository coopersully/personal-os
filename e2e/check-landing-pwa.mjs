// Checks that a signed-out visitor to the site root gets the landing page without the service
// worker, whose precache would download every application chunk, and that the application still
// registers it. Run after `pnpm --filter @personal-os/web build`; an optional argument selects the
// build output. Run: `node e2e/check-landing-pwa.mjs`.
import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(process.argv[2] ?? "apps/web/dist");
await stat(join(root, "sw.js"));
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
  if (path === "/v1/me") {
    // No session: the landing entry is chosen at the site root.
    response.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end('{"error":"unauthorized"}');
    return;
  }
  let file = resolve(root, `.${decodeURIComponent(path)}`);
  if (file !== root && !file.startsWith(root + sep)) {
    response.writeHead(400).end();
    return;
  }
  if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, "index.html");
  if (!(await stat(file).catch(() => null))?.isFile()) {
    if (path.startsWith("/v1/") || extname(path)) {
      response.writeHead(404).end();
      return;
    }
    file = join(root, "index.html");
  }
  response.writeHead(200, {
    "Content-Type": mime[extname(file)] ?? "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  createReadStream(file).pipe(response);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  const visitor = await browser.newContext();
  const page = await visitor.newPage();
  const requested = [];
  visitor.on("request", (request) => requested.push(new URL(request.url()).pathname));
  const landing = page.waitForResponse((response) =>
    /\/assets\/landing-entry-[\w-]+\.js$/.test(new URL(response.url()).pathname),
  );
  await page.goto(`${origin}/`);
  await landing;
  // Give a late registration the chance to show itself before asserting its absence.
  await page.waitForTimeout(2000);
  assert.equal(
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
    0,
    "the landing page must not register the service worker",
  );
  assert.ok(!requested.includes("/sw.js"), "the landing page must not fetch the service worker");
  assert.ok(
    !requested.some((path) => /\/assets\/app-entry-[\w-]+\.js$/.test(path)),
    "the landing page must not download the application entry",
  );
  await visitor.close();

  const member = await browser.newContext();
  const app = await member.newPage();
  await app.goto(`${origin}/sign-in`);
  const registered = await app.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return new URL(registration.active?.scriptURL ?? "", location.href).pathname;
  });
  assert.equal(registered, "/sw.js", "the application must register the service worker");
  await member.close();
} finally {
  await browser.close();
  server.close();
}
console.log("Landing PWA check passed: visitors skip the service worker; the app registers it.");
