import "./render-catalog.mjs";
import { realpath, writeFile } from "node:fs/promises";
// Run from the checkout with node docs/design/library/build.mjs.
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const web = await realpath(resolve(here, "../../../apps/web"));
const require = createRequire(resolve(web, "package.json"));
const { build } = await import(require.resolve("vite"));
const { default: react } = await import(require.resolve("@vitejs/plugin-react"));
const { default: tailwind } = await import(require.resolve("@tailwindcss/vite"));
const result = await build({
  root: web,
  configFile: false,
  publicDir: false,
  plugins: [
    {
      name: "offline-story-api",
      enforce: "pre",
      resolveId(id, importer) {
        if (
          importer &&
          (id === "@/api" ||
            (id.startsWith(".") &&
              resolve(dirname(importer), id.replace(/\.js$/, "") + ".js") ===
                resolve(web, "src/api.js")))
        )
          return resolve(here, "stories/offline-api.js");
      },
    },
    react(),
    tailwind(),
  ],
  define: { "process.env.NODE_ENV": '"production"' },
  resolve: {
    alias: {
      "@/api": resolve(here, "stories/offline-api.js"),
      "@": resolve(web, "src"),
      react: dirname(require.resolve("react/package.json")),
      "react-dom": dirname(require.resolve("react-dom/package.json")),
      "react-router-dom": resolve(web, "node_modules/react-router-dom"),
      "@tanstack/react-query": resolve(web, "node_modules/@tanstack/react-query"),
      "@personal-os/domain": resolve(web, "node_modules/@personal-os/domain"),
      sonner: resolve(web, "node_modules/sonner"),
    },
  },
  build: {
    write: false,
    lib: { entry: resolve(here, "specimens.jsx"), formats: ["iife"], name: "NohmiLibrary" },
  },
});
const output = (Array.isArray(result) ? result[0] : result).output;
await writeFile(resolve(here, "specimens.js"), output.find((item) => item.type === "chunk").code);
await writeFile(
  resolve(here, "components.css"),
  // The viewer is opened from disk and has no web server at its root.
  output
    .find((item) => item.fileName.endsWith(".css"))
    .source.toString()
    .replaceAll("url(/wordmark.svg)", "url(../../../apps/web/public/wordmark.svg)"),
);
