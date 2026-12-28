import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(import.meta.dirname, "..");
// Compose the search token so strict mode can scan this file too.
export const formerName = ["i", "l", "o"].join("");
const formerPascalName = formerName[0].toUpperCase() + formerName.slice(1);
const formerNameAnyCase = [...formerName]
  .map((letter) => `[${letter}${letter.toUpperCase()}]`)
  .join("");
const formerBrand = new RegExp(
  `(?<![a-zA-Z0-9])${formerNameAnyCase}(?![a-zA-Z0-9])|(?<![a-zA-Z0-9])${formerName}(?=[A-Z])|${formerPascalName}(?=[A-Z])`,
);
const builtRoots = ["apps/mobile/dist", "apps/api/dist", "apps/mcp/dist"];

export function brandViolations(name, source) {
  const violations = [];
  if (formerBrand.test(name)) violations.push(`${name} uses the former name in its path`);
  for (const [line, content] of source.split("\n").entries()) {
    if (
      name === "apps/api/src/auth/transactional-email.ts" &&
      (/\bpersonal[ -]os\b|\bcoopersully\.me\b/i.test(content) ||
        content.match(/\bnohmi\b/gi)?.some((word) => word !== "nohmi"))
    ) {
      violations.push(`${name}:${line + 1} must use lowercase nohmi and current public domains`);
    }
    if (formerBrand.test(content)) {
      violations.push(`${name}:${line + 1} uses the former product name`);
    }
  }
  return violations;
}

function* buildFiles(root) {
  for (const entry of readdirSync(join(projectRoot, root), { withFileTypes: true })) {
    const path = `${root}/${entry.name}`;
    if (entry.isDirectory()) yield* buildFiles(path);
    else if (entry.isFile()) yield path;
  }
}

function scan(names) {
  const violations = [];
  for (const name of names) {
    const path = join(projectRoot, name);
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (!file?.isFile()) {
      violations.push(...brandViolations(name, ""));
      continue;
    }
    const contents = readFileSync(path);
    violations.push(
      ...brandViolations(name, contents.includes(0) ? "" : contents.toString("utf8")),
    );
  }
  return violations;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const build = process.argv.includes("--build-output");
  const names = build
    ? builtRoots.flatMap((path) => [...buildFiles(path)])
    : execFileSync("git", ["ls-files", "-z"], { cwd: projectRoot, encoding: "utf8" })
        .split("\0")
        .filter(Boolean);
  const violations = scan(names);
  if (violations.length > 0) {
    console.error(`Product naming violations:\n${violations.join("\n")}`);
    process.exitCode = 1;
  }
}
