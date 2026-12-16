// Assigns test files to CI shards by measured duration instead of Vitest's default
// split, which takes equal file counts in hash order. With equal counts one shard
// drew most of the slow DOM suites and ran twice as long as another.
//
// Weights come from scripts/vitest-shard-weights.json; refresh them with
// scripts/update-vitest-shard-weights.mjs. A missing or stale weight only worsens the
// balance: every file is still assigned to exactly one shard, which the coverage merge
// checks against the whole suite.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { BaseSequencer } from "vitest/node";

const weightsUrl = new URL("./vitest-shard-weights.json", import.meta.url);
// Collection and environment setup cost each file about this much beyond its tests.
export const fileOverheadSeconds = 1;

export function readShardWeights(url = weightsUrl) {
  try {
    const weights = JSON.parse(readFileSync(url, "utf8"));
    return weights && typeof weights === "object" && !Array.isArray(weights) ? weights : {};
  } catch {
    return {};
  }
}

function median(values) {
  if (!values.length) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// Longest file first onto the least-loaded shard. Ties break by path and shard number,
// so every shard of a run computes the same partition from the same file list.
export function balanceShards(paths, weights, count) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Shard count must be positive.");
  const known = Object.values(weights).filter(
    (value) => typeof value === "number" && Number.isFinite(value) && value >= 0,
  );
  const fallback = median(known);
  const weightOf = (path) => {
    const value = weights[path];
    return (
      (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback) +
      fileOverheadSeconds
    );
  };
  const ordered = [...new Set(paths)].sort(
    (a, b) => weightOf(b) - weightOf(a) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const shards = Array.from({ length: count }, () => ({ load: 0, paths: [] }));
  for (const path of ordered) {
    let target = shards[0];
    for (const shard of shards) if (shard.load < target.load) target = shard;
    target.load += weightOf(path);
    target.paths.push(path);
  }
  return shards;
}

export default class DurationShardSequencer extends BaseSequencer {
  async shard(files) {
    const { root, shard } = this.ctx.config;
    const key = (spec) => relative(root, spec.moduleId).split("\\").join("/");
    const shards = balanceShards(files.map(key), readShardWeights(), shard.count);
    const selected = new Set(shards[shard.index - 1].paths);
    return files.filter((spec) => selected.has(key(spec)));
  }
}
