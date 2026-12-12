// Markdown tables for docs/engineering/web-performance-baseline.md (NOH-144).
//   pnpm exec tsx e2e/perf/report.ts [results.json]
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Sample, SwInstall } from "./benchmark.js";
import { summarize } from "./stats.js";

const path = resolve(process.argv[2] ?? "e2e/perf/results/latest.json");
const results: { samples: Sample[]; swInstalls: SwInstall[]; failures: unknown[] } = JSON.parse(
  await readFile(path, "utf8"),
);
const kib = (bytes: number) => `${(bytes / 1024).toFixed(0)}`;
const ms = (value: number) => `${Math.round(value)}`;
const cv = (value: number) => `${(value * 100).toFixed(0)}%`;

const cells = [
  ...new Set(results.samples.map((sample) => `${sample.profile}|${sample.route}|${sample.state}`)),
];
const pick = (cell: string, artifact: string) =>
  results.samples.filter(
    (sample) =>
      `${sample.profile}|${sample.route}|${sample.state}` === cell && sample.artifact === artifact,
  );

const lines = [
  "| Profile | Route | State | Vite usable median / p90 (CV) ms | Expo usable median / p90 (CV) ms | Expo/Vite | Vite FCP | Expo FCP | Vite JS KiB gz / raw | Expo JS KiB gz / raw | Vite transfer KiB | Expo transfer KiB | n (V/E) |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
];
for (const cell of cells) {
  const [profile, route, state] = cell.split("|");
  const vite = pick(cell, "vite");
  const expo = pick(cell, "expo");
  const vu = summarize(vite.map((sample) => sample.usableMs));
  const eu = summarize(expo.map((sample) => sample.usableMs));
  const median = (items: Sample[], key: keyof Sample) =>
    summarize(items.map((sample) => Number(sample[key] ?? Number.NaN))).median;
  lines.push(
    `| ${profile} | ${route} | ${state} | ${ms(vu.median)} / ${ms(vu.p90)} (${cv(vu.cv)}) | ${ms(eu.median)} / ${ms(eu.p90)} (${cv(eu.cv)}) | ${(eu.median / vu.median).toFixed(2)}× | ${ms(median(vite, "fcpMs"))} | ${ms(median(expo, "fcpMs"))} | ${kib(median(vite, "jsTransferBytes"))} / ${kib(median(vite, "jsDecodedBytes"))} | ${kib(median(expo, "jsTransferBytes"))} / ${kib(median(expo, "jsDecodedBytes"))} | ${kib(median(vite, "transferBytes"))} | ${kib(median(expo, "transferBytes"))} | ${vite.length}/${expo.length} |`,
  );
}
lines.push("");
lines.push(
  "| Artifact | SW requests | SW transfer KiB median (CV) | SW decoded KiB | Install ms median / p90 (CV) | Active after navigation ms median |",
);
lines.push("| --- | --- | --- | --- | --- | --- |");
for (const artifact of ["vite", "expo"]) {
  const installs = results.swInstalls.filter((install) => install.artifact === artifact);
  if (!installs.length) continue;
  const s = (key: keyof SwInstall) => summarize(installs.map((install) => Number(install[key])));
  lines.push(
    `| ${artifact} | ${ms(s("requests").median)} | ${kib(s("transferBytes").median)} (${cv(s("transferBytes").cv)}) | ${kib(s("decodedBytes").median)} | ${ms(s("installMs").median)} / ${ms(s("installMs").p90)} (${cv(s("installMs").cv)}) | ${ms(s("activeAfterNavigationMs").median)} |`,
  );
}
lines.push("");
lines.push(`Failures: ${results.failures.length}`);
process.stdout.write(`${lines.join("\n")}\n`);
