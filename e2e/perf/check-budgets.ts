// Budget check for the Vite vs Expo web performance baseline (NOH-144).
//
//   pnpm exec tsx e2e/perf/check-budgets.ts [results.json] [--budgets e2e/perf/budgets.json]
//     [--gate promotion|regression|all]
//
// promotion: Expo against Vite measured in the same run (the bar for replacing Vite).
// regression: Expo against its own frozen baseline caps (no worse than today).
// Prints per-cell summaries and exits 1 when any enforced budget is violated, 2 on bad input.
// Budgets are PROPOSED and need Cooper's agreement before they gate a promotion.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Sample, SwInstall } from "./benchmark.js";
import { type Summary, summarize } from "./stats.js";

type TimingMetric = "usableMs" | "fcpMs" | "scriptMs";
type ByteMetric = "transferBytes" | "jsTransferBytes" | "jsDecodedBytes";

type Gate = "promotion" | "regression";
type Budgets = {
  status: string;
  /** Same-run parity: Expo median <= Vite median * (1 + max(minTolerance, cvMultiplier * CV)). */
  parity: {
    gate: Gate;
    metrics: TimingMetric[];
    minTolerance: number;
    cvMultiplier: number;
    enforce: boolean;
  };
  /** Same-run byte parity per route and state: Expo median <= Vite median * (1 + tolerance). */
  byteParity: { gate: Gate; metrics: ByteMetric[]; tolerance: number; enforce: boolean };
  /** Absolute caps on Expo bytes (cold, per route), frozen from the baseline plus headroom. */
  expoByteCaps: {
    gate: Gate;
    enforce: boolean;
    caps: Record<string, Partial<Record<ByteMetric, number>>>;
  };
  /** Same-run Expo/Vite median usable-time ratio caps per cell, frozen from the baseline. */
  expoUsableRatioCaps: { gate: Gate; enforce: boolean; caps: Record<string, number> };
  /** Absolute caps on the Expo service-worker install (median of samples). */
  swInstallCaps: {
    gate: Gate;
    enforce: boolean;
    transferBytes: number;
    requests: number;
    installMs?: number;
  }[];
  minimumSamples: number;
};

type Results = { candidateSha: string; samples: Sample[]; swInstalls: SwInstall[] };

const positional = process.argv.slice(2).filter((arg, index, all) => {
  return !arg.startsWith("--") && !["--budgets", "--gate"].includes(all[index - 1] ?? "");
});
const gateIndex = process.argv.indexOf("--gate");
const gate = gateIndex === -1 ? "all" : process.argv[gateIndex + 1];
if (!["promotion", "regression", "all"].includes(gate ?? "")) {
  process.stderr.write("--gate must be promotion, regression or all.\n");
  process.exit(2);
}
const enforced = (section: { gate: Gate; enforce: boolean }) =>
  section.enforce && (gate === "all" || gate === section.gate);
const budgetsIndex = process.argv.indexOf("--budgets");
const resultsPath = resolve(positional[0] ?? "e2e/perf/results/latest.json");
const budgetsPath = resolve(
  budgetsIndex === -1 ? "e2e/perf/budgets.json" : (process.argv[budgetsIndex + 1] ?? ""),
);

let results: Results;
let budgets: Budgets;
try {
  results = JSON.parse(await readFile(resultsPath, "utf8"));
  budgets = JSON.parse(await readFile(budgetsPath, "utf8"));
} catch (error) {
  process.stderr.write(`Cannot read results or budgets: ${String(error)}\n`);
  process.exit(2);
}

const violations: string[] = [];
const notes: string[] = [];
const fmt = (value: number) => (Number.isFinite(value) ? Math.round(value).toString() : "n/a");
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;

function cells(): Map<string, Sample[]> {
  const grouped = new Map<string, Sample[]>();
  for (const sample of results.samples) {
    const key = `${sample.profile}/${sample.route}/${sample.state}/${sample.artifact}`;
    grouped.set(key, [...(grouped.get(key) ?? []), sample]);
  }
  return grouped;
}
const grouped = cells();
const keys = [
  ...new Set(results.samples.map((sample) => `${sample.profile}/${sample.route}/${sample.state}`)),
];
const metricSummary = (cell: string, artifact: string, metric: keyof Sample): Summary | null => {
  const samples = grouped.get(`${cell}/${artifact}`) ?? [];
  const values = samples
    .map((sample) => sample[metric])
    .filter((value): value is number => typeof value === "number");
  return values.length ? summarize(values) : null;
};

process.stdout.write(`results ${resultsPath} (candidate ${results.candidateSha})\n`);
process.stdout.write(`budgets ${budgetsPath} — ${budgets.status}\ngate ${gate}\n\n`);

for (const cell of keys) {
  for (const metric of budgets.parity.metrics) {
    const vite = metricSummary(cell, "vite", metric);
    const expo = metricSummary(cell, "expo", metric);
    if (!vite || !expo) {
      notes.push(`${cell} ${metric}: missing ${vite ? "expo" : "vite"} samples`);
      continue;
    }
    if (Math.min(vite.n, expo.n) < budgets.minimumSamples) {
      if (enforced(budgets.parity))
        violations.push(`${cell} ${metric}: fewer than ${budgets.minimumSamples} samples`);
      continue;
    }
    const tolerance = Math.max(
      budgets.parity.minTolerance,
      budgets.parity.cvMultiplier * Math.max(vite.cv, expo.cv),
    );
    const limit = vite.median * (1 + tolerance);
    const ok = expo.median <= limit;
    const line = `${ok ? "ok  " : "FAIL"} parity ${cell} ${metric}: expo ${fmt(expo.median)} vs limit ${fmt(limit)} (vite ${fmt(vite.median)}, tol ${pct(tolerance)})`;
    process.stdout.write(`${line}\n`);
    if (!ok && enforced(budgets.parity)) violations.push(line);
  }
  for (const metric of budgets.byteParity.metrics) {
    const vite = metricSummary(cell, "vite", metric);
    const expo = metricSummary(cell, "expo", metric);
    if (!vite || !expo) continue;
    const limit = vite.median * (1 + budgets.byteParity.tolerance);
    const ok = expo.median <= limit;
    const line = `${ok ? "ok  " : "FAIL"} bytes  ${cell} ${metric}: expo ${fmt(expo.median)} vs limit ${fmt(limit)} (vite ${fmt(vite.median)})`;
    process.stdout.write(`${line}\n`);
    if (!ok && enforced(budgets.byteParity)) violations.push(line);
  }
}

for (const [cell, caps] of Object.entries(budgets.expoByteCaps.caps)) {
  for (const [metric, cap] of Object.entries(caps)) {
    const expo = metricSummary(cell, "expo", metric as ByteMetric);
    if (!expo || cap === undefined) {
      notes.push(`${cell} ${metric}: no expo samples for cap`);
      continue;
    }
    const ok = expo.median <= cap;
    const line = `${ok ? "ok  " : "FAIL"} cap    ${cell} ${metric}: expo ${fmt(expo.median)} vs cap ${fmt(cap)}`;
    process.stdout.write(`${line}\n`);
    if (!ok && enforced(budgets.expoByteCaps)) violations.push(line);
  }
}

for (const [cell, cap] of Object.entries(budgets.expoUsableRatioCaps.caps)) {
  const vite = metricSummary(cell, "vite", "usableMs");
  const expo = metricSummary(cell, "expo", "usableMs");
  if (!vite || !expo) {
    notes.push(`${cell} usable ratio: missing samples`);
    continue;
  }
  const ratio = expo.median / vite.median;
  const ok = ratio <= cap;
  const line = `${ok ? "ok  " : "FAIL"} ratio  ${cell} usableMs expo/vite: ${ratio.toFixed(2)} vs cap ${cap.toFixed(2)}`;
  process.stdout.write(`${line}\n`);
  if (!ok && enforced(budgets.expoUsableRatioCaps)) violations.push(line);
}

const installs = results.swInstalls.filter((install) => install.artifact === "expo");
if (installs.length) {
  for (const section of budgets.swInstallCaps) {
    for (const metric of ["transferBytes", "requests", "installMs"] as const) {
      const cap = section[metric];
      if (cap === undefined) continue;
      const summary = summarize(installs.map((install) => install[metric]));
      const ok = summary.median <= cap;
      const line = `${ok ? "ok  " : "FAIL"} sw     ${section.gate} expo ${metric}: ${fmt(summary.median)} vs cap ${fmt(cap)}`;
      process.stdout.write(`${line}\n`);
      if (!ok && enforced(section)) violations.push(line);
    }
  }
} else {
  notes.push("no expo service-worker install samples");
}

for (const note of notes) process.stdout.write(`note: ${note}\n`);
if (violations.length) {
  process.stdout.write(`\n${violations.length} budget violation(s).\n`);
  process.exit(1);
}
process.stdout.write("\nAll enforced budgets pass.\n");
