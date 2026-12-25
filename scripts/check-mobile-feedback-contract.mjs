import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

// Expo action feedback goes through actionToast (AGENTS.md, "Frontend Feedback: Sonner Required";
// docs/design/feedback.md). Only the helper and the mounted Toaster may reach sonner-native, so a
// screen cannot skip the short-title, description and Undo conventions the helper owns.
const repositoryRoot = resolve(import.meta.dirname, "..");
const sourceRoot = resolve(repositoryRoot, "apps", "mobile", "src");
const allowed = new Set(
  ["components/action-toast.ts", "components/app-toaster.tsx"].map((path) =>
    resolve(sourceRoot, path),
  ),
);
const testSuffixes = [".test.ts", ".test.tsx"];
const pattern = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["']sonner-native(?:\/[^"']*)?["']/g;

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
}

const violations = [];
for (const path of await sourceFiles(sourceRoot)) {
  if (allowed.has(path) || testSuffixes.some((suffix) => path.endsWith(suffix))) continue;
  const source = await readFile(path, "utf8");
  for (const match of source.matchAll(pattern)) {
    const line = source.slice(0, match.index).split("\n").length;
    violations.push(`${relative(repositoryRoot, path)}:${line} imports sonner-native directly`);
  }
  // React Native Web's Alert does nothing, so a direct call is a dead button on the Mac.
  if (
    relative(repositoryRoot, path).startsWith("apps/mobile/src/features/finances/") &&
    !path.endsWith("goal-confirm.ts")
  )
    for (const match of source.matchAll(
      /import\s*\{[^}]*\bAlert\b[^}]*\}\s*from\s*"react-native"/g,
    )) {
      const line = source.slice(0, match.index).split("\n").length;
      violations.push(
        `${relative(repositoryRoot, path)}:${line} imports Alert from react-native; use components/alert`,
      );
    }
}

if (violations.length > 0) {
  console.error(
    "Expo feedback contract failed. Emit action feedback through actionToast from components/action-toast:",
  );
  for (const violation of violations) console.error(`  ${violation}`);
  process.exit(1);
}
console.log("Expo feedback contract passed.");
