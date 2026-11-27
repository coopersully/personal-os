import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { syncWebPublic } from "./sync-web-public.mjs";

const appRoot = resolve(import.meta.dirname, "..");
const webHost = join(appRoot, "web-host");
export async function addExportPwa(output) {
  const manifestMarkup =
    '<link rel="manifest" href="/manifest.webmanifest"><script src="/register-pwa.js" defer></script>';
  const html = (await readFile(join(output, "index.html"), "utf8")).replace(manifestMarkup, "");
  await cp(join(appRoot, "../web/pwa-manifest.json"), join(output, "manifest.webmanifest"));
  await cp(join(webHost, "offline.html"), join(output, "offline.html"));
  const register =
    'if (!("__TAURI_INTERNALS__" in window) && "serviceWorker" in navigator) navigator.serviceWorker.register("/expo-sw.js").catch(() => {});';
  await writeFile(join(output, "register-pwa.js"), register);
  const entries = await readdir(output, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => `/${relative(output, join(entry.parentPath, entry.name)).split(sep).join("/")}`)
    .filter(
      (path) =>
        /^\/_expo\/static\/(css|js\/web)\/[^/]+\.(css|js)$/.test(path) ||
        /^\/(?:fonts|assets|brand)\/.+\.(?:png|webp|svg|ttf|woff2?)$/.test(path) ||
        /^\/(?:offline\.html|manifest\.webmanifest|register-pwa\.js|icon(?:-[\w-]+)?\.(?:png|svg)|favicon(?:-32\.png|\.ico)|apple-touch-icon\.png)$/.test(
          path,
        ),
    )
    .sort();
  const worker = await readFile(join(webHost, "expo-service-worker.js"), "utf8");
  const hash = createHash("sha256").update(worker).update(html);
  for (const path of files) hash.update(path).update(await readFile(join(output, path)));
  const cacheName = `nohmi-expo-shell-${hash.digest("hex").slice(0, 20)}`;
  await writeFile(
    join(output, "expo-sw.js"),
    `self.__NOHMI_EXPORT__ = ${JSON.stringify({ cacheName, files })};\n${worker}`,
  );
  await writeFile(join(output, "index.html"), html.replace("</head>", `${manifestMarkup}</head>`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await syncWebPublic();
  const args = process.argv.slice(2);
  const cli = createRequire(import.meta.url).resolve("expo/bin/cli");
  const result = spawnSync(process.execPath, [cli, "export", ...args], {
    cwd: appRoot,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  if (args.includes("web") && process.env.PERSONAL_OS_EXPO_DESKTOP !== "1") {
    const index = args.indexOf("--output-dir");
    const output = index === -1 ? "dist" : args[index + 1];
    await addExportPwa(resolve(appRoot, output));
  }
}
