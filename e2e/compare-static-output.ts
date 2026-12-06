// Compares two built web outputs by direct GET through the export host, which applies the static
// delivery contract to both. The old output is the Vite build (apps/web/dist); the new one is the
// Expo export completed by the public generator (apps/mobile/dist).
//
//   pnpm exec tsx e2e/compare-static-output.ts <old-dir> <new-dir> [--write-fixture]
//
// It reports status, Content-Type, Cache-Control, Location and meaningful content (HTML title,
// first heading and canonical link; a digest for other public files) per route, and exits 1 when
// a route differs outside the intended renderer differences or the new output misses a fixture
// expectation. --write-fixture records
// the new output's responses in e2e/fixtures/static-output-responses.json.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { readStaticFiles } from "../apps/web/scripts/static-output-files.js";
import { canonicalRoutes } from "../apps/web/src/features/public-site/static-output.js";
import { startExportHost } from "./export-host.js";

type Observed = {
  status: number;
  contentType: string | null;
  cacheControl: string | null;
  location: string | null;
  permissionsPolicy: string | null;
  meaning: string;
};

const fixturePath = new URL("./fixtures/static-output-responses.json", import.meta.url);

function text(html: string, pattern: RegExp): string {
  // Comparison text only: keep characters outside angle brackets. A single scan cannot
  // leave a partial tag behind, unlike repeated regex replacement.
  let inside = false;
  let result = "";
  for (const character of html.match(pattern)?.[1] ?? "") {
    if (character === "<") inside = true;
    else if (character === ">") inside = false;
    else if (!inside) result += character;
  }
  return result.trim();
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, entry]) => [key, sorted(entry)]),
    );
  return value;
}

async function observe(origin: string, path: string): Promise<Observed> {
  const response = await fetch(`${origin}${path}`, { redirect: "manual" });
  const body = Buffer.from(await response.arrayBuffer());
  const type = response.headers.get("content-type");
  let meaning: string;
  if (response.status !== 200) meaning = "";
  else if (type?.startsWith("text/html")) {
    const html = body.toString("utf8");
    meaning = [
      text(html, /<title>([\s\S]*?)<\/title>/),
      text(html, /<h1\b[^>]*>([\s\S]*?)<\/h1>/),
      text(html, /<link rel="canonical" href="([^"]+)"/),
      html.includes('http-equiv="refresh"') ? "refresh" : "",
    ].join(" | ");
  } else {
    // JSON compares by value, so formatting differences between generators are not reported.
    let bytes: string | Buffer = body;
    try {
      if (/json/.test(type ?? ""))
        bytes = JSON.stringify(sorted(JSON.parse(body.toString("utf8"))));
    } catch {}
    meaning = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  }
  return {
    status: response.status,
    contentType: type,
    cacheControl: response.headers.get("cache-control"),
    location: response.headers.get("location"),
    permissionsPolicy: response.headers.get("permissions-policy"),
    meaning,
  };
}

async function serve(root: string) {
  const server = await startExportHost({
    root,
    host: "127.0.0.1",
    port: 0,
    apiTarget: "http://127.0.0.1:9",
  });
  return { server, origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

// Intended renderer differences: Vite registers /sw.js, the Expo export /expo-sw.js. Any other
// difference in status, headers or meaningful content fails the comparison.
const intendedDifferences = new Set(["/sw.js", "/expo-sw.js"]);

// Hash-named bundle files legitimately differ between bundlers; compare their rules, not bytes.
function bundled(path: string): boolean {
  return /^\/(?:_expo|assets)\//.test(path) || /^\/(?:sw|expo-sw)\.js$/.test(path);
}

const [oldArg, newArg, ...flags] = process.argv.slice(2);
if (!oldArg || !newArg) throw new Error("Usage: compare-static-output.ts <old> <new>");
const [oldRoot, newRoot] = [resolve(oldArg), resolve(newArg)];
const paths = new Set([
  ...(await readStaticFiles(oldRoot)).map((file) => file.path),
  ...(await readStaticFiles(newRoot)).map((file) => file.path),
]);
const routes = canonicalRoutes([...paths]);
const [before, after] = [await serve(oldRoot), await serve(newRoot)];
const differences: string[] = [];
const observed: Record<string, Observed> = {};
try {
  for (const path of routes) {
    const [a, b] = [await observe(before.origin, path), await observe(after.origin, path)];
    observed[path] = b;
    const fields = (["status", "contentType", "cacheControl", "location", "meaning"] as const)
      .filter((key) => !(key === "meaning" && bundled(path)))
      .filter((key) => a[key] !== b[key]);
    if (fields.length > 0 && !intendedDifferences.has(path))
      differences.push(
        `${path}\n${fields.map((key) => `  ${key}: ${String(a[key])} -> ${String(b[key])}`).join("\n")}`,
      );
  }
} finally {
  before.server.close();
  after.server.close();
}

// The fixture is stable across builds: no hashed paths and no digests of bundled files.
const stable = Object.fromEntries(
  Object.entries(observed)
    .filter(([path]) => !bundled(path) || path.includes("missing"))
    .map(([path, value]) => [
      path,
      { ...value, meaning: value.contentType?.startsWith("text/html") ? value.meaning : undefined },
    ]),
);
const mismatched: string[] = [];
if (flags.includes("--write-fixture")) {
  await writeFile(fixturePath, `${JSON.stringify(stable, null, 2)}\n`);
} else {
  const fixture = JSON.parse(await readFile(fixturePath, "utf8")) as Record<string, Observed>;
  for (const [path, expected] of Object.entries(fixture)) {
    const actual = stable[path];
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      mismatched.push(
        `${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
      );
  }
}
console.log(`Compared ${routes.length} routes between ${oldRoot} and ${newRoot}.`);
console.log(
  differences.length
    ? `Unexpected differences:\n${differences.join("\n")}`
    : `No unexpected differences (allowed: ${[...intendedDifferences].join(", ")}).`,
);
if (mismatched.length) console.log(`Fixture mismatches:\n${mismatched.join("\n")}`);
process.exitCode = mismatched.length > 0 || differences.length > 0 ? 1 : 0;
