import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);

for (const name of [
  "README",
  "CONTRIBUTING",
  "CODE_OF_CONDUCT",
  "SECURITY",
  "COMMERCIAL",
  "TRADEMARKS",
]) {
  test(`${name} local links and images resolve`, () => {
    const source = new URL(`${name}.md`, root);
    const markdown = readFileSync(source, "utf8");
    for (const [, path] of markdown.matchAll(/(?:\]\(|<img\s+src=")([^)"\s]+)/g)) {
      const target = new URL(path, source);
      if (target.protocol === "https:") continue;
      assert.ok(target.href.startsWith(root.href), path);
      const content = readFileSync(target);
      assert.ok(content.length, path);
      if (target.hash) {
        const headings = [...content.toString().matchAll(/^#+ (.+)$/gm)];
        assert.ok(
          headings.some(
            ([, title]) => title.toLowerCase().replaceAll(" ", "-") === target.hash.slice(1),
          ),
          path,
        );
      }
    }
  });
}
