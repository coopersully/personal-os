import { execFileSync } from "node:child_process";
import { classifyGitChanges, featurePlan } from "./ci-scope.mjs";

const { BASE_SHA: base, HEAD_SHA: head } = process.env;
if (!classifyGitChanges(base, head).node) throw new Error("Expected a Git-verified feature change");
const files = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", base, head, "--"], {
  cwd: new URL("../../", import.meta.url),
  encoding: "utf8",
})
  .split("\0")
  .slice(0, -1);
const { packages, filters } = featurePlan(files);
const pnpm = (...args) => execFileSync("pnpm", args, { stdio: "inherit" });
console.log("Verifying", packages, filters);
pnpm(...packages.flatMap((name) => ["--filter", "@personal-os/" + name]), "typecheck");
// Vitest accepts a union if just one filter matched. Require each owner to have tests.
for (const filter of filters) pnpm("exec", "vitest", "run", filter);
