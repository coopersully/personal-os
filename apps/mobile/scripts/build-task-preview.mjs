// Compile the same screens as Expo web, replacing only device services and the account boundary.

import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, "../web/public/previews/tasks");
const requireWeb = createRequire(resolve(root, "../web/package.json"));
await mkdir(output, { recursive: true });
await build({
  absWorkingDir: root,
  entryPoints: ["preview/tasks.tsx"],
  outfile: resolve(output, "screen.js"),
  bundle: true,
  minify: true,
  jsx: "automatic",
  format: "iife",
  define: {
    __DEV__: "false",
    "process.env.NODE_ENV": '"production"',
    // Shared account modules read the API origin; the offline preview keeps their defaults.
    "process.env.EXPO_PUBLIC_API_URL": "undefined",
    "process.env.EXPO_PUBLIC_APP_URL": "undefined",
  },
  loader: { ".png": "dataurl" },
  resolveExtensions: [".web.tsx", ".web.ts", ".web.js", ".tsx", ".ts", ".js", ".jsx", ".json"],
  alias: {
    react: resolve(root, "node_modules/react"),
    "react-dom": resolve(root, "node_modules/react-dom"),
    "react-native": "react-native-web",
    // The browser shows no drawings, so the preview leaves the native drawing library out.
    "react-native-svg": resolve(root, "preview/svg.ts"),
    "expo-router": resolve(root, "preview/navigation.tsx"),
    "expo-crypto": resolve(root, "preview/uuid.ts"),
    "sonner-native": requireWeb.resolve("sonner"),
    "react-native-safe-area-context": resolve(root, "preview/insets.ts"),
  },
  plugins: [
    {
      name: "preview-account",
      setup(builder) {
        // Every route to the account context, including the auth feature's own "./context".
        builder.onResolve({ filter: /\/context$/ }, (args) =>
          args.path.endsWith("/auth/context") ||
          (args.path === "./context" && /[\\/]features[\\/]auth[\\/]/.test(args.importer))
            ? { path: resolve(root, "preview/account.ts") }
            : undefined,
        );
        builder.onResolve({ filter: /\/notifications\/events$/ }, () => ({
          path: "notifications",
          namespace: "preview",
        }));
        builder.onLoad({ filter: /.*/, namespace: "preview" }, () => ({
          contents: "export function refreshDueAlerts() {}",
        }));
        builder.onResolve({ filter: /\/components\/app-toaster$/ }, () => ({
          path: resolve(root, "preview/toaster.tsx"),
        }));
      },
    },
  ],
});
await writeFile(
  resolve(output, "index.html"),
  `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="connect-src 'none'; form-action 'none'; object-src 'none'"><title>Premiere night · Tasks preview</title>
<style>html,body,#root{margin:0;height:100%;font-family:system-ui,sans-serif}#root{display:flex;flex-direction:column}body{background:#faf9f7}</style></head><body><div id="root"></div><script src="./screen.js"></script></body></html>`,
);
