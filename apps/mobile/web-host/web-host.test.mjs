// Focused tests for the Expo web host's build tooling: `node --test apps/mobile/web-host/`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { syncPublicAssets, webPublicEntries } from "../scripts/sync-web-public.mjs";
import { rewriteGeistFontUrls } from "./font-urls.mjs";

const require = createRequire(import.meta.url);
// Babel ships with Expo; resolve it the way Metro does instead of declaring a second copy.
const { transformSync } = require(
  require.resolve("@babel/core", { paths: [require.resolve("expo/package.json")] }),
);
const importMetaEnv = require("./import-meta-env.cjs");
const {
  createResolveRequest,
  isSingleton,
  rewriteSpecifier,
  webBuildFor,
} = require("./resolve.cjs");
const { createDevProxyMiddleware, proxyTargets, upstreamFor } = require("./dev-proxy.cjs");

const workspace = resolve(import.meta.dirname, "../../..");
const web = (path) => join(workspace, "apps/web", path);

function compile(code) {
  return transformSync(code, {
    babelrc: false,
    configFile: false,
    filename: web("src/example.ts"),
    plugins: [importMetaEnv],
  }).code;
}

test("import.meta.env maps onto Expo environment values", () => {
  assert.match(compile("a(import.meta.env.DEV)"), /process\.env\.NODE_ENV !== "production"/);
  assert.match(compile("a(import.meta.env.PROD)"), /process\.env\.NODE_ENV === "production"/);
  assert.match(compile("a(import.meta.env.MODE)"), /a\(process\.env\.NODE_ENV\)/);
  assert.match(compile("a(import.meta.env.SSR)"), /a\(false\)/);
  assert.match(compile("a(import.meta.env.BASE_URL)"), /a\("\/"\)/);
  assert.match(
    compile("a(import.meta.env.VITE_API_BASE_URL)"),
    /a\(process\.env\.EXPO_PUBLIC_API_BASE_URL\)/,
  );
  assert.equal(compile("a(import.meta.url)"), "a(import.meta.url);");
});

test("import.meta.env without an Expo mapping fails the build", () => {
  assert.throws(() => compile("a(import.meta.env.SECRET)"), /has no Expo mapping/);
  assert.throws(() => compile("a(import.meta.env)"), /Only import\.meta\.env\.<KEY>/);
  assert.throws(() => compile('a(import.meta.env["DEV"])'), /Only import\.meta\.env\.<KEY>/);
});

test("the web alias and .js specifiers resolve to TypeScript sources", () => {
  const origin = web("src/features/settings/settings-layout.tsx");
  assert.equal(rewriteSpecifier(origin, "@/components/icons"), web("src/components/icons"));
  assert.equal(rewriteSpecifier(origin, "@/web-root.js"), web("src/web-root.tsx"));
  assert.equal(rewriteSpecifier(web("src/main.tsx"), "./api.js"), web("src/api.ts"));
  assert.equal(rewriteSpecifier(web("src/main.tsx"), "./missing.js"), null);
  assert.equal(rewriteSpecifier(web("src/main.tsx"), "react"), null);
  const shared = join(workspace, "packages/domain/src/index.ts");
  assert.equal(
    rewriteSpecifier(shared, "./agent-account.js"),
    join(workspace, "packages/domain/src/agent-account.ts"),
  );
  assert.equal(rewriteSpecifier(shared, "@/x"), null);
  const mobile = join(workspace, "apps/mobile/src/theme.ts");
  assert.equal(rewriteSpecifier(mobile, "@/components/icons"), null);
  assert.equal(rewriteSpecifier(mobile, "./theme.js"), null);
});

test("Windows paths resolve like every other path", () => {
  const windows = (path) => path.replaceAll("/", "\\");
  const origin = windows(web("src/features/settings/settings-layout.tsx"));
  assert.equal(rewriteSpecifier(origin, "@/web-root.js"), web("src/web-root.tsx"));
  assert.equal(
    webBuildFor("../locales/index.js", "C:\\r\\node_modules\\zod\\v4\\locales\\index.js"),
    join(import.meta.dirname, "zod-locales.js"),
  );
  assert.ok(webBuildFor("d3-format", "C:\\r\\node_modules\\d3-format\\src\\index.js"));
  const origins = [];
  const context = {
    originModulePath: windows(join(workspace, "apps/mobile/src/theme.ts")),
    resolveRequest: (next) => {
      origins.push(next.originModulePath);
      return { type: "sourceFile", filePath: "react" };
    },
  };
  createResolveRequest()(context, "react", "ios");
  assert.deepEqual(origins, [context.originModulePath]);
});

test("React resolves once from the Expo project", () => {
  assert.ok(isSingleton("react") && isSingleton("react/jsx-runtime"));
  assert.ok(isSingleton("react-dom") && isSingleton("react-dom/client"));
  assert.ok(!isSingleton("react-router-dom") && !isSingleton("react-native"));

  const calls = [];
  const resolveRequest = createResolveRequest();
  const context = (originModulePath) => ({
    originModulePath,
    resolveRequest: (next, name) => {
      calls.push([next.originModulePath, name]);
      return { type: "sourceFile", filePath: name };
    },
  });
  resolveRequest(context(web("src/app.tsx")), "react", "web");
  resolveRequest(context(join(workspace, "apps/mobile/src/theme.ts")), "react", "web");
  resolveRequest(context(web("src/main.tsx")), "./api.js", "web");
  const route = join(workspace, "apps/mobile/src/app/_layout.web.tsx");
  assert.deepEqual(resolveRequest(context(route), "@personal-os/web/expo-host", "ios"), {
    type: "empty",
  });
  assert.deepEqual(resolveRequest(context(route), "@personal-os/web/renderer", "ios"), {
    type: "empty",
  });
  resolveRequest(context(route), "@personal-os/web/expo-host", "web");
  assert.deepEqual(calls, [
    [join(workspace, "apps/mobile/package.json"), "react"],
    [join(workspace, "apps/mobile/src/theme.ts"), "react"],
    [web("src/main.tsx"), web("src/api.ts")],
    [route, "@personal-os/web/expo-host"],
  ]);
});

test("web exports take builds that survive tree shaking", () => {
  const store = "/repo/node_modules/.pnpm/d3-time-format@4.1.0/node_modules/d3-time-format";
  assert.equal(
    webBuildFor("d3-time-format", `${store}/src/index.js`),
    `${store}/dist/d3-time-format.js`,
  );
  assert.equal(
    webBuildFor("d3-format", "/r/node_modules/d3-format/src/index.js"),
    "/r/node_modules/d3-format/dist/d3-format.js",
  );
  assert.equal(webBuildFor("d3-scale", "/r/node_modules/d3-scale/src/index.js"), null);
  assert.equal(webBuildFor("d3-format", "/r/node_modules/d3-format/src/defaultLocale.js"), null);
  const zod = "/r/node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4";
  const locales = webBuildFor("../locales/index.js", `${zod}/locales/index.js`);
  assert.equal(locales, join(import.meta.dirname, "zod-locales.js"));
  assert.equal(webBuildFor("../locales/en.js", `${zod}/locales/en.js`), null);

  // Only web resolutions are replaced, and the English-only locale module resolves zod itself.
  const resolveRequest = createResolveRequest();
  const calls = [];
  const context = (originModulePath, filePath) => ({
    originModulePath,
    resolveRequest: (next, name) => {
      calls.push([next.originModulePath, name]);
      return { type: "sourceFile", filePath };
    },
  });
  const origin = `${zod}/classic/external.js`;
  assert.deepEqual(
    resolveRequest(context(origin, `${zod}/locales/index.js`), "../locales/index.js", "web"),
    { type: "sourceFile", filePath: locales },
  );
  assert.deepEqual(
    resolveRequest(context(origin, `${zod}/locales/index.js`), "../locales/index.js", "ios"),
    { type: "sourceFile", filePath: `${zod}/locales/index.js` },
  );
  resolveRequest(context(locales, `${zod}/locales/en.js`), "zod/v4/locales/en.js", "web");
  assert.deepEqual(calls.at(-1), [
    join(workspace, "packages/domain/package.json"),
    "zod/v4/locales/en.js",
  ]);
});

test("Geist font URLs point at the synced public fonts", () => {
  assert.equal(
    rewriteGeistFontUrls(
      'url("../../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2") format("woff2")',
    ),
    'url("/fonts/geist/geist-latin-wght-normal.woff2") format("woff2")',
  );
  assert.equal(rewriteGeistFontUrls('url("/brand/x.svg")'), 'url("/brand/x.svg")');
  assert.equal(
    rewriteGeistFontUrls(
      'url("../../node_modules/.pnpm/@fontsource+baskervville@5.3.0/node_modules/@fontsource/baskervville/files/baskervville-latin-400-italic.woff2")',
    ),
    'url("/fonts/baskervville/baskervville-latin-400-italic.woff2")',
  );
});

test("the dev proxy selects the API and MCP upstreams like Vite", () => {
  const targets = proxyTargets({});
  assert.deepEqual(targets, { api: "http://127.0.0.1:8788", mcp: "http://127.0.0.1:8789" });
  assert.deepEqual(
    proxyTargets({
      VITE_PROXY_API_TARGET: "http://api",
      PERSONAL_OS_WEB_MCP_PROXY_TARGET: "http://mcp",
    }),
    {
      api: "http://api",
      mcp: "http://mcp",
    },
  );
  assert.equal(upstreamFor("/v1/tasks", targets)?.target, targets.api);
  assert.equal(upstreamFor("/health/ready", targets)?.changeOrigin, true);
  assert.deepEqual(upstreamFor("/mcp", targets), { target: targets.mcp, changeOrigin: false });
  assert.equal(upstreamFor("/v10", targets), null);
  assert.equal(upstreamFor("/today", targets), null);
});

async function listen(handler) {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

test("the dev proxy forwards API requests and passes others to Metro", async () => {
  const api = await listen((request, response) => {
    response.writeHead(201, { "content-type": "application/json", "x-host": request.headers.host });
    response.end(JSON.stringify({ method: request.method, path: request.url }));
  });
  const proxy = createDevProxyMiddleware({ api: api.url, mcp: api.url });
  const metro = await listen((request, response) =>
    proxy(request, response, () => {
      response.writeHead(200);
      response.end("metro");
    }),
  );
  try {
    const proxied = await fetch(`${metro.url}/v1/tasks?view=today`, { method: "POST", body: "{}" });
    assert.equal(proxied.status, 201);
    assert.equal(proxied.headers.get("x-host"), new URL(api.url).host);
    assert.deepEqual(await proxied.json(), { method: "POST", path: "/v1/tasks?view=today" });
    const page = await fetch(`${metro.url}/today`);
    assert.equal(await page.text(), "metro");
  } finally {
    metro.server.close();
    api.server.close();
  }
});

test("the dev proxy reports an unreachable API", async () => {
  const proxy = createDevProxyMiddleware({ api: "http://127.0.0.1:1", mcp: "http://127.0.0.1:1" });
  const metro = await listen((request, response) => proxy(request, response, () => response.end()));
  try {
    const response = await fetch(`${metro.url}/v1/session`);
    assert.equal(response.status, 502);
    assert.match(await response.text(), /not reachable/);
  } finally {
    metro.server.close();
  }
});

test("the public sync copies UI assets and skips web-only build output", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "web-public-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const file of ["icon.svg", "sw.js", "workbox-1234.js", "favicon-32.png"])
    await writeFile(join(directory, file), "");
  for (const folder of ["brand", "about", "privacy"]) await mkdir(join(directory, folder));
  assert.deepEqual(await webPublicEntries(directory), ["brand", "favicon-32.png", "icon.svg"]);
});

async function assetFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "expo-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const mobile = join(root, "mobile");
  const source = join(root, "web/public");
  const destination = join(mobile, "public");
  await mkdir(source, { recursive: true });
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, "index.html"), "Expo");
  return { root, mobile, source, destination };
}

test("resync removes obsolete output and preserves the Expo document", async (t) => {
  const { root, mobile, source, destination } = await assetFixture(t);
  await writeFile(join(source, "old.svg"), "icon");
  await mkdir(join(source, "obsolete"));
  await writeFile(join(source, "obsolete", "page.html"), "old");
  await syncPublicAssets(mobile);
  assert.equal(await readFile(join(destination, "old.svg"), "utf8"), "icon");

  await rename(join(source, "old.svg"), join(source, "new.svg"));
  await rm(join(source, "obsolete"), { recursive: true });
  await writeFile(join(source, "index.html"), "Web");
  await writeFile(join(source, "sw.js"), "excluded");
  await syncPublicAssets(mobile);
  assert.deepEqual((await readdir(destination)).sort(), ["fonts", "index.html", "new.svg"]);
  assert.equal(await readFile(join(destination, "index.html"), "utf8"), "Expo");

  await rename(join(source, "new.svg"), join(source, "New.svg"));
  await syncPublicAssets(mobile);
  assert.ok((await readdir(destination)).includes("New.svg"));

  const redirected = join(root, "redirected");
  await mkdir(redirected);
  await symlink(destination, join(redirected, "public"), "junction");
  await assert.rejects(syncPublicAssets(redirected), /Expected an Expo public directory/);
  await rename(source, join(root, "missing"));
  await assert.rejects(syncPublicAssets(mobile), { code: "ENOENT" });
  assert.equal(await readFile(join(destination, "New.svg"), "utf8"), "icon");
});

test("resync keeps manifest icons and unrelated files, including inside retired asset folders", async (t) => {
  const { mobile, source, destination } = await assetFixture(t);
  await mkdir(join(source, "brand"));
  await writeFile(join(destination, "notes.txt"), "mine");
  const { icons } = JSON.parse(await readFile(web("pwa-manifest.json"), "utf8"));
  for (const { src } of icons) await copyFile(web(join("public", src)), join(source, src));
  await writeFile(join(source, "brand/retired.svg"), "old");
  await writeFile(join(source, "edited.txt"), "original");
  await syncPublicAssets(mobile);
  assert.equal(await readFile(join(destination, "notes.txt"), "utf8"), "mine");
  await writeFile(join(destination, "fonts/geist/local.woff2"), "local font");
  await writeFile(join(destination, "brand/local.svg"), "local");
  await writeFile(join(destination, "edited.txt"), "edited");
  await rm(join(source, "brand"), { recursive: true });
  await rm(join(source, "edited.txt"));
  await syncPublicAssets(mobile);
  for (const { src } of icons) {
    assert.deepEqual(
      await readFile(join(destination, src)),
      await readFile(web(join("public", src))),
    );
  }
  await assert.rejects(readFile(join(destination, "brand/retired.svg")), { code: "ENOENT" });
  assert.equal(await readFile(join(destination, "fonts/geist/local.woff2"), "utf8"), "local font");
  assert.equal(await readFile(join(destination, "brand/local.svg"), "utf8"), "local");
  assert.equal(await readFile(join(destination, "edited.txt"), "utf8"), "edited");
});

test("resync updates its own files and stops before overwriting a local edit", async (t) => {
  const { mobile, source, destination } = await assetFixture(t);
  const input = join(source, "app.svg");
  const output = join(destination, "app.svg");
  await writeFile(input, "original");
  await syncPublicAssets(mobile);
  await writeFile(input, "new");
  await syncPublicAssets(mobile);
  assert.equal(await readFile(output, "utf8"), "new");
  await writeFile(output, "mine");
  await assert.rejects(syncPublicAssets(mobile), /Local asset conflicts with app.svg/);
  assert.equal(await readFile(output, "utf8"), "mine");
});

test("resync never follows a replaced folder or infers ownership after cache loss", async (t) => {
  const { root, mobile, source, destination } = await assetFixture(t);
  await mkdir(join(source, "brand"));
  await writeFile(join(source, "brand/item.svg"), "brand");
  await writeFile(join(source, "old.svg"), "old");
  await syncPublicAssets(mobile);
  const moved = join(root, "personal");
  await rename(join(destination, "brand"), moved);
  await symlink(moved, join(destination, "brand"), "junction");
  await assert.rejects(syncPublicAssets(mobile), /Expected an asset directory/);
  await rm(join(source, "brand"), { recursive: true });
  await syncPublicAssets(mobile);
  assert.equal(await readFile(join(moved, "item.svg"), "utf8"), "brand");
  await rm(join(mobile, ".expo/web-public.json"));
  await rm(join(source, "old.svg"));
  await syncPublicAssets(mobile);
  assert.equal(await readFile(join(destination, "old.svg"), "utf8"), "old");
});

test("both web shells remove signup secrets before starting the application", () => {
  const script = readFileSync(web("public/signup-link.js"), "utf8");
  for (const filename of [web("index.html"), join(workspace, "apps/mobile/public/index.html")]) {
    const html = readFileSync(filename, "utf8");
    assert.match(
      html,
      /<head>\s*<meta charset="UTF-8" \/>\s*<script src="\/signup-link.js"><\/script>/,
    );
  }
  const location = new URL("https://example.com/signup?next=%2Ftasks#inviteCode=abcd2345");
  const window = {};
  const history = {
    state: { key: "entry" },
    replaceState(state, _title, url) {
      assert.equal(state, this.state);
      location.href = new URL(url, location).href;
    },
  };
  runInNewContext(script, { location, window, history, URLSearchParams });
  assert.equal(location.href, "https://example.com/signup?next=%2Ftasks");
  assert.equal(window.nohmiSignupCode, "ABCD2345");
});

test("signup links cannot carry a boot invitation past account recovery", () => {
  const script = readFileSync(web("public/signup-link.js"), "utf8");
  for (const action of ["verifyEmail", "resetPassword"]) {
    const location = new URL(`https://example.com/signup/?${action}=test#inviteCode=abcd2345`);
    const window = {};
    const history = {
      replaceState(_state, _title, url) {
        location.href = new URL(url, location).href;
      },
    };
    runInNewContext(script, { location, window, history, URLSearchParams });
    assert.equal(location.hash, "");
    assert.equal(location.search, `?${action}=test`);
    assert.equal("nohmiSignupCode" in window, false);
  }
});
