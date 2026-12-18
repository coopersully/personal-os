// Loads a desktop renderer export in headless Chromium with a stand-in Tauri host and fails on any
// page error, console error, or a root that never renders. A static check cannot see a bundle
// that throws while it initializes (a blank window), so `expo-renderer.mjs smoke` runs this.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";

const types = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".wav": "audio/wav",
  ".woff2": "font/woff2",
};

/** Serves `dist` like the Tauri asset protocol: files, and index.html for any other path. */
export function serveExport(dist) {
  const root = resolve(dist);
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    let file = normalize(join(root, path));
    if (!file.startsWith(root + sep) && file !== root) file = join(root, "index.html");
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, "index.html");
    response.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream",
    });
    createReadStream(file).pipe(response);
  });
  return new Promise((done) =>
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      done({ origin: `http://127.0.0.1:${port}`, close: () => server.close() });
    }),
  );
}

/**
 * A minimal native host: a signed-out account on a selected server, no blocking update and no
 * queued action. Event listeners register and never fire.
 */
function installTauriHost() {
  let callback = 0;
  // `isTauri()` in @tauri-apps/api reads this flag; the host detection reads the internals.
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
    transformCallback: () => ++callback,
    unregisterCallback: () => {},
    convertFileSrc: (path) => path,
    invoke: async (command, args) => {
      switch (command) {
        case "desktop_settings":
          return { settings: { serverUrl: "https://api.smoke.invalid" } };
        case "desktop_request":
          return args.request.path.startsWith("/v1/")
            ? { status: 401, body: '{"error":"unauthorized"}' }
            : { status: 404, body: "{}" };
        case "desktop_update_status":
          return {
            installedVersion: "0.0.0",
            availableVersion: null,
            phase: "unavailable",
            downloadedBytes: 0,
            totalBytes: null,
            checkedAt: null,
            error: null,
            startupBlocking: false,
          };
        case "desktop_take_action":
          return null;
        case "plugin:event|listen":
          return ++callback;
        case "plugin:event|unlisten":
          return null;
        default:
          throw new Error(`smoke host: unexpected command ${command}`);
      }
    },
  };
}

/**
 * The signed-out Mac window: the Expo sign-in with the native host's Server settings. Matching
 * whole texts keeps the public landing page (which links "sign in") from passing.
 */
export const signedOutDesktop = ["Sign in to your account", "Server settings"];

/**
 * Opens `path` of the export and waits for each `expected` text. Returns the problems found:
 * page errors, console errors, and a missing render.
 */
export async function smokeExport(
  dist,
  { path = "/", expected = signedOutDesktop, timeout = 30_000 } = {},
) {
  const { chromium } = await import("@playwright/test");
  const server = await serveExport(dist);
  const problems = [];
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      page.on("pageerror", (error) => problems.push(`page error: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console error: ${message.text()}`);
      });
      await page.addInitScript(installTauriHost);
      await page.goto(`${server.origin}${path}`);
      for (const text of expected) {
        try {
          await page.getByText(text, { exact: true }).first().waitFor({ timeout });
        } catch {
          const body = (await page.locator("body").innerText()).trim().slice(0, 200);
          problems.push(`"${text}" never rendered at ${path}; body: ${JSON.stringify(body)}`);
          break;
        }
      }
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
  }
  return problems;
}
