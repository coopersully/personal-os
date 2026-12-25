import { cp, readFile } from "node:fs/promises";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { type ManifestOptions, VitePWA } from "vite-plugin-pwa";
import { publicDirectoryPaths } from "./src/features/public-site/static-output.js";

const manifest: Partial<ManifestOptions> = JSON.parse(
  await readFile(new URL("./pwa-manifest.json", import.meta.url), "utf8"),
);

const agentSkillRelease = JSON.parse(
  await readFile(
    fileURLToPath(
      new URL("../../packages/domain/src/personal-os-setup-release.json", import.meta.url),
    ),
    "utf8",
  ),
) as { sourcePath: string };
const agentSkillSourceDirectory = fileURLToPath(
  new URL("../../skills/nohmi-setup", import.meta.url),
);
const agentSkillPublicDirectory = dirname(agentSkillRelease.sourcePath).replace(/^\/+/, "");

/**
 * Directory pages the public generator wrote, from `.public-site/directories.json`. Research
 * essays come and go with content/public/research.json, so the fixed list is only a fallback.
 */
async function generatedDirectories(): Promise<string[]> {
  const written = await readFile(resolve(".public-site", "directories.json"), "utf8").catch(
    () => null,
  );
  return written ? (JSON.parse(written) as string[]) : [...publicDirectoryPaths];
}

function agentSkillSitePlugin(): Plugin {
  return {
    name: "publish-personal-os-agent-skill",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const pathname = new URL(request.url ?? "/", "http://personal-os.local").pathname;
        const prefix = `/${agentSkillPublicDirectory}/`;
        if (!pathname.startsWith(prefix)) {
          next();
          return;
        }
        const requestedPath = decodeURIComponent(pathname.slice(prefix.length));
        const sourcePath = resolve(agentSkillSourceDirectory, requestedPath);
        if (
          requestedPath.length === 0 ||
          relative(agentSkillSourceDirectory, sourcePath).startsWith("..")
        ) {
          response.statusCode = 404;
          response.end();
          return;
        }
        try {
          const body = await readFile(sourcePath);
          const contentType =
            extname(sourcePath) === ".md"
              ? "text/markdown; charset=utf-8"
              : extname(sourcePath) === ".yaml"
                ? "application/yaml; charset=utf-8"
                : "application/octet-stream";
          response.setHeader("Cache-Control", "no-store");
          response.setHeader("Content-Type", contentType);
          response.end(body);
        } catch {
          response.statusCode = 404;
          response.end();
        }
      });
    },
    async closeBundle() {
      await cp(
        agentSkillSourceDirectory,
        resolve(process.cwd(), "dist", agentSkillPublicDirectory),
        { recursive: true },
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), "");
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "clear-stale-development-service-worker",
        apply: "serve",
        configureServer(server) {
          server.middlewares.use("/sw.js", (_request, response) => {
            response.setHeader("Cache-Control", "no-store");
            response.setHeader("Content-Type", "application/javascript; charset=utf-8");
            response.end(`
              self.addEventListener("install", () => self.skipWaiting());
              self.addEventListener("activate", (event) => {
                event.waitUntil(self.registration.unregister().then(() =>
                  self.clients.matchAll().then((clients) =>
                    Promise.all(clients.map((client) => client.navigate(client.url))),
                  ),
                ));
              });
            `);
          });
        },
      },
      VitePWA({
        // Avoid a development service worker: it can retain stale source modules between local
        // refreshes. The production build registers the worker from main.tsx once the
        // application (not the visitor landing page) is chosen.
        devOptions: { enabled: false },
        includeAssets: ["apple-touch-icon.png", "favicon-32.png", "icon.svg"],
        manifest,
        registerType: "autoUpdate",
        workbox: {
          navigateFallback: "/index.html",
          // Public policies must remain real HTML pages, including for installed PWAs.
          navigateFallbackDenylist: [
            /^\/previews\//,
            /^\/(about|manifesto|docs|privacy|terms|data-use|sms|support|home-screen|open)(?:\/|$)/,
            /^\/active-cards-playground\.html(?:\?|$)/,
          ],
          runtimeCaching: [
            {
              handler: "NetworkOnly",
              urlPattern: ({ url }) => url.pathname.startsWith("/v1/"),
            },
          ],
        },
      }),
      agentSkillSitePlugin(),
      {
        name: "public-documentation-directory-indexes",
        enforce: "post",
        transformIndexHtml: {
          order: "pre",
          async handler(html, context) {
            const request = new URL(context.originalUrl ?? context.path, "http://localhost");
            if (
              context.server &&
              (!["/", "/index.html"].includes(request.pathname) ||
                request.searchParams.get("verifyEmail") ||
                request.searchParams.get("resetPassword"))
            ) {
              return html;
            }
            const landing = await readFile(resolve(".public-site", "landing.fragment"), "utf8");
            return html.replace('<div id="root"></div>', `<div id="root">${landing}</div>`);
          },
        },
        async generateBundle(_options, bundle) {
          const index = bundle["index.html"];
          if (index?.type !== "asset") throw new Error("Missing web HTML for public styles.");
          const stylesheet = String(index.source).match(/<link[^>]+href="([^"]+\.css)"/);
          if (!stylesheet?.[1]) throw new Error("Missing compiled public stylesheet.");
          for (const slug of await generatedDirectories()) {
            const document = await readFile(resolve("public", slug, "index.html"), "utf8");
            this.emitFile({
              type: "asset",
              fileName: `${slug}/index.html`,
              source: document.replace("/src/styles.css?direct", stylesheet[1]),
            });
          }
        },
        configureServer(server) {
          // nginx resolves directory indexes in production; Vite's public middleware does not.
          server.middlewares.use(async (request, response, next) => {
            const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
            if (!(await generatedDirectories()).includes(pathname.replace(/^\/|\/$/g, ""))) {
              next();
              return;
            }
            try {
              const body = await readFile(
                resolve(server.config.publicDir, pathname.slice(1), "index.html"),
              );
              response.setHeader("Content-Type", "text/html; charset=utf-8");
              response.setHeader("Cache-Control", "no-cache");
              response.end(body);
            } catch (error) {
              next(error);
            }
          });
        },
      },
    ],
    build: {
      rolldownOptions: {
        experimental: {
          // Rolldown 1.4 folds every chunk that the application entry shares with its lazy pages
          // into the entry, because the entry always loads them first. That leaves one 2.2 MB file
          // that the 2 MiB Workbox precache refuses, and one file that any change invalidates.
          // Keep the shared chunks as separate, separately cached files, as Vite 8.2 emitted them;
          // the bytes a visitor or the app downloads stay the same.
          chunkOptimization: { avoidRedundantChunkLoads: false },
        },
      },
    },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/health": {
          changeOrigin: true,
          target: environment.VITE_PROXY_API_TARGET || "http://127.0.0.1:8788",
        },
        "/v1": {
          changeOrigin: true,
          target: environment.VITE_PROXY_API_TARGET || "http://127.0.0.1:8788",
        },
        "/mcp": {
          changeOrigin: false,
          target: environment.VITE_PROXY_MCP_TARGET || "http://127.0.0.1:8789",
        },
      },
    },
  };
});
