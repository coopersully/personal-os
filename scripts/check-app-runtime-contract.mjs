import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

// The iPhone app runs on Hermes, which has only part of `Intl`. Node, browsers and TypeScript have
// all of it, so tests and type checks pass and the app closes on the phone: a module that throws
// while it loads is a fatal error no error screen can catch.
const repositoryRoot = resolve(import.meta.dirname, "..");
const scannedRoots = [
  "apps/mobile/src",
  "packages/api-client/src",
  "packages/client-features/src",
  "packages/design-tokens/src",
  "packages/domain/src",
];
const missing =
  /\bIntl\s*\.\s*(DisplayNames|DurationFormat|ListFormat|Locale|PluralRules|RelativeTimeFormat|Segmenter|supportedValuesOf)\s*\(/g;
const comment = /\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm;

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) && !/\.(?:test|web)\.tsx?$/.test(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
}

const violations = [];
for (const root of scannedRoots) {
  for (const path of await sourceFiles(resolve(repositoryRoot, root))) {
    const source = (await readFile(path, "utf8")).replace(comment, (text) =>
      text.replace(/[^\n]/g, " "),
    );
    for (const match of source.matchAll(missing)) {
      const line = source.slice(0, match.index).split("\n").length;
      violations.push(`${relative(repositoryRoot, path)}:${line} uses Intl.${match[1]}`);
    }
  }
}

if (violations.length > 0) {
  console.error(
    "App runtime contract failed. The iPhone's JavaScript engine doesn't have these; use wordList or isKnownCurrency from @personal-os/domain:",
  );
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}
console.log("App runtime contract passed.");
