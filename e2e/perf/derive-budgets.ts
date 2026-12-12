// Derives the PROPOSED budgets in e2e/perf/budgets.json from a baseline results file (NOH-144).
//   pnpm exec tsx e2e/perf/derive-budgets.ts e2e/perf/results/baseline.json e2e/perf/budgets.json
//
// Rules (see docs/engineering/web-performance-baseline.md):
// - promotion parity: Expo median usable time <= Vite median * (1 + max(10%, 2 * CV)), where CV is
//   the larger of the two artifacts' coefficients of variation in the same run.
// - promotion bytes: Expo median cold JS transfer <= Vite * 1.10; Expo service-worker install
//   <= 2x Vite's install transfer and request count.
// - regression: Expo/Vite usable ratio <= baseline ratio * (1 + max(10%, 2 * CV)); Expo cold
//   transfer and JS transfer <= baseline * 1.05; service-worker install <= baseline * 1.05.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Sample, SwInstall } from "./benchmark.js";
import { summarize } from "./stats.js";

const [resultsArg, outArg] = process.argv.slice(2);
const resultsPath = resolve(resultsArg ?? "e2e/perf/results/baseline.json");
const results: { candidateSha: string; samples: Sample[]; swInstalls: SwInstall[] } = JSON.parse(
  await readFile(resultsPath, "utf8"),
);
const cellOf = (sample: Sample) => `${sample.profile}/${sample.route}/${sample.state}`;
const values = (cell: string, artifact: string, metric: keyof Sample) =>
  results.samples
    .filter((sample) => cellOf(sample) === cell && sample.artifact === artifact)
    .map((sample) => Number(sample[metric]));

const ratioCaps: Record<string, number> = {};
const byteCaps: Record<string, { jsTransferBytes: number; transferBytes: number }> = {};
for (const cell of [...new Set(results.samples.map(cellOf))]) {
  const vite = summarize(values(cell, "vite", "usableMs"));
  const expo = summarize(values(cell, "expo", "usableMs"));
  const tolerance = Math.max(0.1, 2 * Math.max(vite.cv, expo.cv));
  ratioCaps[cell] = Math.round((expo.median / vite.median) * (1 + tolerance) * 100) / 100;
  if (cell.endsWith("/cold")) {
    byteCaps[cell] = {
      jsTransferBytes: Math.ceil(summarize(values(cell, "expo", "jsTransferBytes")).median * 1.05),
      transferBytes: Math.ceil(summarize(values(cell, "expo", "transferBytes")).median * 1.05),
    };
  }
}
const install = (artifact: string, metric: "transferBytes" | "requests") =>
  summarize(
    results.swInstalls.filter((item) => item.artifact === artifact).map((item) => item[metric]),
  ).median;

const budgets = {
  status:
    "PROPOSED — needs Cooper's agreement before it gates promotion (NOH-144). Derived by e2e/perf/derive-budgets.ts.",
  baselineSha: results.candidateSha,
  minimumSamples: 5,
  parity: {
    gate: "promotion",
    enforce: true,
    metrics: ["usableMs"],
    minTolerance: 0.1,
    cvMultiplier: 2,
  },
  byteParity: { gate: "promotion", enforce: true, metrics: ["jsTransferBytes"], tolerance: 0.1 },
  expoUsableRatioCaps: { gate: "regression", enforce: true, caps: ratioCaps },
  expoByteCaps: { gate: "regression", enforce: true, caps: byteCaps },
  swInstallCaps: [
    {
      gate: "regression",
      enforce: true,
      transferBytes: Math.ceil(install("expo", "transferBytes") * 1.05),
      requests: Math.ceil(install("expo", "requests") * 1.05),
    },
    {
      gate: "promotion",
      enforce: true,
      transferBytes: Math.ceil(install("vite", "transferBytes") * 2),
      requests: Math.ceil(install("vite", "requests") * 2),
    },
  ],
};
const out = resolve(outArg ?? "e2e/perf/budgets.json");
await writeFile(out, `${JSON.stringify(budgets, null, 2)}\n`);
process.stdout.write(`wrote ${out}\n`);
