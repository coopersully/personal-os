import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const roots = [
  "README.md",
  "CONTRIBUTING.md",
  "COMMERCIAL.md",
  "SECURITY.md",
  "TRADEMARKS.md",
  "skills/nohmi-setup",
  "docs/design",
  "docs/product",
  "docs/deployment.md",
  "docs/mcp.md",
  "docs/releasing.md",
  "apps/api/src",
  "apps/mcp/src",
  "packages/connectors/src/icloud.ts",
  "packages/connectors/src/icloud.test.ts",
  "packages/api-client/src/client.test.ts",
  "apps/desktop/src-tauri/tauri.conf.json",
  "apps/desktop/src-tauri/Cargo.toml",
  "apps/desktop/src-tauri/src/lib.rs",
];
const sourceExtensions = new Set([".json", ".md", ".rs", ".toml", ".ts", ".tsx", ".yaml"]);

async function filesAt(path) {
  const entries = await readdir(path, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = resolve(path, entry.name);
      if (entry.isDirectory()) return filesAt(entryPath);
      return sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf("."))) ? [entryPath] : [];
    }),
  );
  return nested.flat();
}

const files = (
  await Promise.all(
    roots.map(async (entry) => {
      const path = resolve(projectRoot, entry);
      const metadata = await readdir(resolve(path, ".."), { withFileTypes: true });
      const node = metadata.find((item) => item.name === path.split("/").at(-1));
      return node?.isDirectory() ? filesAt(path) : [path];
    }),
  )
).flat();

// Keep exceptions tied to the file that explains or consumes the exact existing value.
const retainedIdentifiers = new Map([
  ["apps/api/src/app.integration.test.ts", /"ilo\/connector-notification\/remote-identity\/v1"/g],
  [
    "apps/api/src/connector-notification-service.ts",
    /"ilo\/connector-notification\/remote-identity\/v1"/g,
  ],
  ["apps/api/src/notification-migration.integration.test.ts", /"ilo"/g],
]);
const violations = [];

for (const path of files) {
  const name = relative(projectRoot, path);
  let source = await readFile(path, "utf8");
  const retained = retainedIdentifiers.get(name);
  if (retained) source = source.replace(retained, "<retained>");
  for (const match of source.matchAll(/(?<![a-z0-9])ilo(?![a-z0-9])/gi)) {
    const line = source.slice(0, match.index).split("\n").length;
    violations.push(`${name}:${line} public brand must be nohmi`);
  }
}

if (violations.length > 0) {
  console.error(`Public brand contract violations:\n${violations.join("\n")}`);
  process.exit(1);
}
