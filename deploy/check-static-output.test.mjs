import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import {
  checkStaticOutput,
  compareResponse,
  expectedProbe,
  webImage,
} from "./check-static-output.mjs";

const headers = {
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};
const secure = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
const immutable = "public, max-age=31536000, immutable";

test("the production image comes from the Dockerfile web stage", () => {
  assert.equal(webImage("FROM a AS build\nFROM nginx:1 AS web\n"), "nginx:1");
  assert.throws(() => webImage("FROM a AS build\n"), /AS web/);
});

test("probes outside the manifest follow the contract", () => {
  const present = new Set(["/sw.js", "/_expo/static/js/web/a.js"]);
  assert.deepEqual(expectedProbe("/sw.js", present), {
    status: 200,
    file: "/sw.js",
    contentType: "application/javascript",
    cacheControl: "no-cache",
  });
  assert.equal(expectedProbe("/_expo/static/js/web/a.js", present).cacheControl, immutable);
  assert.deepEqual(expectedProbe("/sw.js", new Set()), { status: 404 });
  assert.deepEqual(expectedProbe("/.well-known/x", new Set()), { status: 404 });
  assert.deepEqual(expectedProbe("/settings/security", new Set()), {
    status: 200,
    file: "/index.html",
    cacheControl: "no-cache",
    shell: true,
  });
});

test("a response differing in any contract field is reported", () => {
  const body = Buffer.from("shell");
  const read = () => body;
  const expected = {
    status: 200,
    file: "/a.js",
    contentType: "application/javascript",
    cacheControl: immutable,
  };
  const ok = {
    status: 200,
    headers: { ...secure, "content-type": "application/javascript", "cache-control": immutable },
    body,
  };
  assert.deepEqual(compareResponse("/a.js", expected, ok, headers, read), []);
  const lost = { ...ok, headers: { ...ok.headers, "permissions-policy": undefined } };
  assert.match(compareResponse("/a.js", expected, lost, headers, read)[0], /Permissions-Policy/);
  const wrongType = { ...ok, headers: { ...ok.headers, "content-type": "text/html" } };
  assert.match(compareResponse("/a.js", expected, wrongType, headers, read)[0], /Content-Type/);
  const wiped = { ...ok, headers: { ...ok.headers, "clear-site-data": '"storage"' } };
  assert.match(compareResponse("/a.js", expected, wiped, headers, read)[0], /Clear-Site-Data/);
  const shell = { ...ok, body: Buffer.from("<html>") };
  assert.match(compareResponse("/a.js", expected, shell, headers, read)[0], /body differs/);
  const fallback = { status: 200, headers: secure, body };
  assert.match(
    compareResponse("/missing.js", { status: 404 }, fallback, headers, read)[0],
    /status 200, expected 404/,
  );
  const cached404 = { status: 404, headers: { ...secure, "cache-control": immutable }, body };
  assert.match(
    compareResponse("/_expo/x.js", { status: 404 }, cached404, headers, read)[0],
    /must not be cached/,
  );
  const redirect = { status: 301, headers: { ...secure, location: "/privacy/" }, body };
  assert.deepEqual(
    compareResponse("/privacy", { status: 301, location: "/privacy/" }, redirect, headers, read),
    [],
  );
});

function writeOutput(root, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

const shell = {
  status: 200,
  file: "/index.html",
  contentType: "text/html",
  cacheControl: "no-cache",
  shell: true,
};

function manifest(productionGaps = []) {
  const file = (path, contentType, cacheControl = "no-cache") => ({
    path,
    contentType,
    cacheControl,
  });
  return {
    version: 1,
    files: [
      file("/index.html", "text/html"),
      file("/_expo/static/js/web/entry-0000.js", "application/javascript", immutable),
      file("/manifest.webmanifest", "application/manifest+json"),
      file("/skills/nohmi-setup/1/SKILL.md", "text/markdown; charset=utf-8", immutable),
      file("/privacy/index.html", "text/html"),
      file("/.well-known/apple-app-site-association", "application/json"),
      file("/sw.js", "application/javascript"),
    ],
    routes: [
      { path: "/today", expect: shell },
      { path: "/privacy", expect: { status: 301, location: "/privacy/" } },
      { path: "/missing-asset.0000.png", expect: { status: 404 } },
      { path: "/_expo/static/js/web/missing-0000.js", expect: { status: 404 } },
    ],
    headers,
    productionGaps,
  };
}

test("production nginx serves an output exactly as its static-output.json says", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "nohmi-static-output-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeOutput(root, {
    "index.html": "<html>shell</html>",
    "_expo/static/js/web/entry-0000.js": "console.log(1)",
    "manifest.webmanifest": "{}",
    "skills/nohmi-setup/1/SKILL.md": "# skill",
    "privacy/index.html": "<h1>privacy</h1>",
    ".well-known/apple-app-site-association": "{}",
    "sw.js": "self.registration.unregister()",
    "static-output.json": JSON.stringify(manifest()),
  });
  assert.deepEqual(await checkStaticOutput(root), []);

  // A location-level add_header drops the server-level security headers; the check sees it.
  const broken = readFileSync(new URL("./nginx.conf", import.meta.url), "utf8").replace(
    "location ^~ /_expo/ {",
    'location ^~ /_expo/ {\n    add_header X-Debug "1";',
  );
  const config = join(root, "..", `${basename(root)}-nginx.conf`);
  writeFileSync(config, broken);
  t.after(() => rmSync(config, { force: true }));
  const problems = await checkStaticOutput(root, { config });
  assert.ok(
    problems.some((problem) => /entry-0000\.js: Permissions-Policy is missing/.test(problem)),
  );

  writeFileSync(join(root, "static-output.json"), JSON.stringify(manifest(["open gap"])));
  rmSync(join(root, "sw.js"));
  const gaps = await checkStaticOutput(root);
  assert.ok(gaps.includes("production gap still listed: open gap"));
  // A retired worker file is a 404, never the shell.
  assert.ok(gaps.some((problem) => problem.startsWith("/sw.js: status 404")));
  assert.ok(!gaps.some((problem) => problem.startsWith("/sw.js:") && /shell/.test(problem)));
});
