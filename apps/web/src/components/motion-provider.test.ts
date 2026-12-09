import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const sourceRoot = join(import.meta.dirname, "..");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("MotionProvider strict mode", () => {
  it("renders only lazy `m` components, never the full `motion` component", () => {
    // LazyMotion runs in strict mode, which throws as soon as a `motion.*` element renders.
    const offenders = sourceFiles(sourceRoot)
      .filter((path) =>
        /import\s*\{[^}]*\bmotion\b[^}]*\}\s*from\s*"motion\/react"/.test(
          readFileSync(path, "utf8"),
        ),
      )
      .map((path) => relative(sourceRoot, path));
    expect(offenders).toEqual([]);
  });
});
