// Refresh scripts/vitest-shard-weights.json from the logs of a CI run's Node tests shards:
//
//   gh run view <run-id> --log > ci.log
//   node scripts/update-vitest-shard-weights.mjs ci.log
//
// Vitest's default reporter prints one line per file, such as
// "✓ apps/api/src/x.test.ts (12 tests) 4.2s". Files absent from the logs keep no weight
// and are balanced at the median.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const line =
  /[✓❯×] ((?:\.codex|apps|integration|packages)\/\S+\.test\.tsx?) \(\d+ tests?[^)]*\) ([\d.]+)(ms|s)\b/gu;

// Terminal color codes, built from the escape character so the pattern stays printable.
const ansi = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "gu");

export function parseDurations(text) {
  const weights = {};
  for (const [, path, value, unit] of text.replaceAll(ansi, "").matchAll(line)) {
    const seconds = Number(value) / (unit === "ms" ? 1000 : 1);
    weights[path] = Math.max(weights[path] ?? 0, Math.round(seconds * 10) / 10);
  }
  return Object.fromEntries(Object.entries(weights).sort(([a], [b]) => (a < b ? -1 : 1)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const logs = process.argv.slice(2);
  if (!logs.length) throw new Error("Pass one or more CI log files.");
  const weights = parseDurations(logs.map((path) => readFileSync(path, "utf8")).join("\n"));
  if (Object.keys(weights).length === 0) throw new Error("No Vitest file durations found.");
  writeFileSync(
    new URL("./vitest-shard-weights.json", import.meta.url),
    `${JSON.stringify(weights, null, 2)}\n`,
  );
  console.log(`Wrote ${Object.keys(weights).length} file weights.`);
}
