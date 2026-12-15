import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseDurations } from "./update-vitest-shard-weights.mjs";
import { balanceShards, fileOverheadSeconds, readShardWeights } from "./vitest-shard-sequencer.mjs";

const paths = Array.from({ length: 40 }, (_, index) => `apps/api/src/f${index}.test.ts`);

test("every file lands in exactly one shard, for any count", () => {
  const weights = Object.fromEntries(paths.map((path, index) => [path, (index * 7) % 23]));
  for (const count of [1, 2, 3, 8, 40, 50]) {
    const shards = balanceShards(paths, weights, count);
    assert.equal(shards.length, count);
    const assigned = shards.flatMap((shard) => shard.paths);
    assert.equal(assigned.length, paths.length);
    assert.deepEqual([...assigned].sort(), [...paths].sort());
  }
});

test("the partition does not depend on discovery order", () => {
  const weights = { [paths[0]]: 30, [paths[1]]: 30, [paths[2]]: 5 };
  const forward = balanceShards(paths, weights, 8);
  const reversed = balanceShards([...paths].reverse(), weights, 8);
  assert.deepEqual(
    forward.map((shard) => shard.paths),
    reversed.map((shard) => shard.paths),
  );
});

test("slow files spread out instead of following hash order", () => {
  const weights = Object.fromEntries(paths.map((path) => [path, 1]));
  for (const path of paths.slice(0, 8)) weights[path] = 100;
  const shards = balanceShards(paths, weights, 8);
  for (const shard of shards)
    assert.equal(shard.paths.filter((path) => weights[path] === 100).length, 1);
  const loads = shards.map((shard) => shard.load);
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 1 + fileOverheadSeconds);
});

test("unknown and invalid weights fall back to the median", () => {
  const weights = { [paths[0]]: 2, [paths[1]]: 4, [paths[2]]: 6, [paths[3]]: -1, [paths[4]]: "9" };
  const [shard] = balanceShards(paths.slice(0, 6), weights, 1);
  // 2 + 4 + 6 measured, three files at the median of 4, plus per-file overhead.
  assert.equal(shard.load, 2 + 4 + 6 + 3 * 4 + 6 * fileOverheadSeconds);
  assert.throws(() => balanceShards(paths, weights, 0));
});

test("weights parse from the default reporter and the checked-in file is valid", () => {
  const log = [
    "2026-12-14T21:00:00Z  ✓ apps/api/src/a.test.ts (12 tests) 4.21s",
    "\u001b[32m✓\u001b[39m apps/web/src/b.test.tsx (3 tests | 1 skipped) 812ms",
    " ❯ packages/domain/src/c.test.ts (2 tests | 1 failed) 1.05s",
    " ✓ apps/api/src/a.test.ts (12 tests) 2s",
    " ✓ node_modules/x/y.test.ts (1 test) 9s",
  ].join("\n");
  assert.deepEqual(parseDurations(log), {
    "apps/api/src/a.test.ts": 4.2,
    "apps/web/src/b.test.tsx": 0.8,
    "packages/domain/src/c.test.ts": 1.1,
  });
  const weights = readShardWeights();
  assert.ok(Object.keys(weights).length > 100);
  for (const [path, value] of Object.entries(weights)) {
    assert.match(path, /^(?:\.codex|apps|integration|packages)\/\S+\.test\.tsx?$/u);
    assert.ok(Number.isFinite(value) && value >= 0, path);
  }
  assert.deepEqual(readShardWeights(new URL("./missing.json", import.meta.url)), {});
  const config = readFileSync(new URL("../vitest.config.ts", import.meta.url), "utf8");
  assert.match(config, /sequencer: DurationShardSequencer/);
});
