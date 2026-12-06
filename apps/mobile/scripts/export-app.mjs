import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { syncWebPublic } from "./sync-web-public.mjs";

const appRoot = resolve(import.meta.dirname, "..");
const webHost = join(appRoot, "web-host");
const shellFile =
  /^\/(?:offline\.html|manifest\.webmanifest|register-pwa\.js|icon(?:-[\w-]+)?\.(?:png|svg)|favicon(?:-32\.png|\.ico)|apple-touch-icon\.png)$/;

// Installed up front: the offline page and what it shows (the 192 px icon), the manifest, the
// registration script and the tab icons the exported HTML links.
const criticalShellFile =
  /^\/(?:offline\.html|manifest\.webmanifest|register-pwa\.js|icon-192\.png|icon\.svg|favicon(?:-32\.png|\.ico))$/;

/**
 * The files installed with the service worker: the critical shell above and the hashed scripts
 * and styles the exported HTML loads before any route. The worker reads those chunks through the
 * HTTP cache, so they cost no second download. Install-only icons, fonts, route chunks and images
 * are cached by the worker on first use instead: the offline page needs none of them, and no
 * document is served from the cache.
 */
export function criticalExportFiles(html, files) {
  const loaded = new Set(
    [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="(\/_expo\/static\/[^"]+)"/g)].map(
      (match) => match[1],
    ),
  );
  return files.filter((path) => loaded.has(path) || criticalShellFile.test(path));
}

/**
 * Registers the worker after `load`, so its install reads the shell the page has just loaded
 * from the HTTP cache instead of downloading it again. Registering `/expo-sw.js` at scope `/`
 * also replaces a Vite `/sw.js` registration in place.
 */
export const registerPwa =
  'if (!("__TAURI_INTERNALS__" in window) && "serviceWorker" in navigator) { const register = () => navigator.serviceWorker.register("/expo-sw.js").catch(() => {}); if (document.readyState === "complete") register(); else window.addEventListener("load", register, { once: true }); }';

export async function addExportPwa(output) {
  const manifestMarkup =
    '<link rel="manifest" href="/manifest.webmanifest"><script src="/register-pwa.js" defer></script>';
  const html = (await readFile(join(output, "index.html"), "utf8")).replace(manifestMarkup, "");
  await cp(join(appRoot, "../web/pwa-manifest.json"), join(output, "manifest.webmanifest"));
  await cp(join(webHost, "offline.html"), join(output, "offline.html"));
  await writeFile(join(output, "register-pwa.js"), registerPwa);
  // The Vite PWA's script URL: a browser still running that worker updates to the retiring one.
  await cp(join(webHost, "retire-vite-worker.js"), join(output, "sw.js"));
  const entries = await readdir(output, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(output, join(entry.parentPath, entry.name)).split(sep).join("/")}`)
    .filter(
      (path) =>
        /^\/_expo\/static\/(css|js\/web)\/[^/]+\.(css|js)$/.test(path) ||
        /^\/(?:fonts|assets|brand)\/.+\.(?:png|webp|svg|ttf|woff2?)$/.test(path) ||
        shellFile.test(path),
    )
    .sort();
  const worker = await readFile(join(webHost, "expo-service-worker.js"), "utf8");
  const hash = createHash("sha256").update(worker).update(html);
  for (const path of files) hash.update(path).update(await readFile(join(output, path)));
  const cacheName = `nohmi-expo-shell-${hash.digest("hex").slice(0, 20)}`;
  const precache = criticalExportFiles(html, files);
  await writeFile(
    join(output, "expo-sw.js"),
    `self.__NOHMI_EXPORT__ = ${JSON.stringify({ cacheName, files, precache })};\n${worker}`,
  );
  await writeFile(join(output, "index.html"), html.replace("</head>", `${manifestMarkup}</head>`));
}

/**
 * Runs the public site generator (apps/web/scripts/generate-public-documents.tsx) on a web
 * export: `--export` adds the documents, landing and agent skill files before the service worker
 * is built; `--describe` checks the finished output and writes /static-output.json.
 */
export function runPublicSite(mode, output) {
  const web = resolve(appRoot, "../web");
  const tsx = createRequire(resolve(appRoot, "../../package.json")).resolve("tsx/cli");
  const result = spawnSync(
    process.execPath,
    [
      tsx,
      "--tsconfig",
      "tsconfig.json",
      "scripts/generate-public-documents.tsx",
      mode,
      resolve(output),
    ],
    { cwd: web, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`The public site generator failed (${mode}).`);
}

/**
 * A web-only export tree-shakes the production graph. Metro otherwise keeps every export of a
 * package barrel, which shipped all of `simple-icons` (5.6 MiB) and `date-fns` to every web route.
 * Exports that include iOS keep the default graph; either variable set explicitly wins.
 */
export function exportTreeShaking(args) {
  const platforms = args.flatMap((arg, index) => (args[index - 1] === "--platform" ? [arg] : []));
  return platforms.length > 0 && platforms.every((platform) => platform === "web")
    ? { EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH: "1", EXPO_UNSTABLE_TREE_SHAKING: "1" }
    : {};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await syncWebPublic();
  const args = process.argv.slice(2);
  const cli = createRequire(import.meta.url).resolve("expo/bin/cli");
  const result = spawnSync(process.execPath, [cli, "export", ...args], {
    cwd: appRoot,
    stdio: "inherit",
    env: { ...exportTreeShaking(args), ...process.env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (args.includes("web") && process.env.PERSONAL_OS_EXPO_DESKTOP !== "1") {
    const index = args.indexOf("--output-dir");
    const output = index === -1 ? "dist" : args[index + 1];
    runPublicSite("--export", resolve(appRoot, output));
    await addExportPwa(resolve(appRoot, output));
    runPublicSite("--describe", resolve(appRoot, output));
  }
}
