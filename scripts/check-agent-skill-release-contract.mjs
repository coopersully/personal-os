import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const manifest = JSON.parse(
  readFileSync(resolve(root, "packages/domain/src/personal-os-setup-release.json"), "utf8"),
);
const exampleEnvironment = readFileSync(resolve(root, ".env.example"), "utf8");
const compose = readFileSync(resolve(root, "compose.yaml"), "utf8");

const expectedEnvironment = [
  "AGENT_SKILL_SOURCE_URL=",
  `AGENT_SKILL_VERSION=${manifest.version}`,
  `AGENT_SKILL_REVISION=${manifest.revision}`,
];
for (const line of expectedEnvironment) {
  if (!exampleEnvironment.split(/\r?\n/).includes(line)) {
    throw new Error(`.env.example diverges from the personal-os setup release manifest: ${line}`);
  }
}

const expectedCompose = [
  `AGENT_SKILL_SOURCE_URL: \${AGENT_SKILL_SOURCE_URL:-}`,
  `AGENT_SKILL_VERSION: \${AGENT_SKILL_VERSION:-${manifest.version}}`,
  `AGENT_SKILL_REVISION: \${AGENT_SKILL_REVISION:-${manifest.revision}}`,
];
for (const line of expectedCompose) {
  if (!compose.includes(line)) {
    throw new Error(`compose.yaml diverges from the personal-os setup release manifest: ${line}`);
  }
}

assert.ok(
  manifest.sourcePath.includes(manifest.revision),
  "The website skill path must contain the immutable release revision.",
);
assert.ok(
  manifest.sourcePath.endsWith("/SKILL.md"),
  "The website skill path must identify the installable SKILL.md entrypoint.",
);
console.log("personal-os setup release manifest contract passed.");
