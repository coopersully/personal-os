import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * People add "an agent" to Mail. Internal names (upkeep, host, Manage Mail) stay in code
 * identifiers, query keys and agent-facing instructions, never in text a person reads.
 */
const root = resolve(__dirname, "../../../../..");
const personFacing = [
  "apps/mobile/src/features/mail",
  "apps/mobile/src/components/workspace-chat-queue.tsx",
  "apps/web/src/features/mail",
];
// "manage Mail" as a plain verb is fine; the retired name is the capitalized feature name.
const retiredName = (text: string) =>
  /\b(?:upkeep|subscription host|hosts?)\b/i.test(text) ||
  /\b(?:Manage Mail|Mail assistant)\b/.test(text);
// Machine identifiers that are never shown: query keys and route values.
const allowed = new Set(["managed-hosts", "managed-mail-hosts"]);

function files(path: string): string[] {
  const full = join(root, path);
  if (!statSync(full).isDirectory()) return [full];
  return readdirSync(full).flatMap((name) => files(join(path, name)));
}

/** String literals and JSX text, without comments. */
function copy(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const literals = [...code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*?)\1/g)].map((m) => m[2] ?? "");
  const jsxText = [...code.matchAll(/>\s*([^<>{}\n][^<>{}]*?)\s*</g)].map((m) => m[1] ?? "");
  return [...literals, ...jsxText];
}

describe("Mail copy says “add an agent”", () => {
  it("keeps retired internal names out of person-facing Mail text", () => {
    const offenders = personFacing
      .flatMap(files)
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .flatMap((file) =>
        copy(readFileSync(file, "utf8"))
          .filter((text) => !allowed.has(text) && !/^[@.]/.test(text) && retiredName(text))
          .map((text) => `${relative(root, file)}: ${text}`),
      );
    expect(offenders).toEqual([]);
  });

  it("names the setup entry point “Add an agent”", () => {
    const entry = readFileSync(join(root, "apps/mobile/src/features/mail/thread-list.tsx"), "utf8");
    expect(entry).toContain('"Add an agent"');
  });
});
