import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Avoid releasing a failed or unverified predecessor through a later small diff.
// Scheduled runs test the whole repository. A failed one requires a full recheck.
export function needsFull(previous, pushes, scheduled) {
  if (!/^[a-f0-9]{40}$/.test(previous) || !Array.isArray(pushes) || !Array.isArray(scheduled))
    return true;
  const prior = pushes.find((run) => run.head_sha === previous);
  if (prior?.conclusion !== "success" || prior.status !== "completed") return true;
  const regression = scheduled.find((run) => run.status === "completed");
  return Boolean(regression && regression.conclusion !== "success");
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const runs = (event) =>
    JSON.parse(
      execFileSync(
        "gh",
        [
          "api",
          `repos/${process.env.GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?branch=main&event=${event}&per_page=10`,
        ],
        { encoding: "utf8", timeout: 15000 },
      ),
    ).workflow_runs;
  let full = true;
  try {
    full = needsFull(process.env.PREVIOUS, runs("push"), runs("schedule"));
  } catch {
    console.warn("::warning::Could not verify prior CI. Running all checks.");
  }
  if (full && process.argv.includes("--final"))
    throw new Error(
      "Deployment evidence changed. Rerun the entire push workflow for full verification.",
    );
  if (full) appendFileSync(process.env.GITHUB_ENV, "REQUIRE_FULL=true\n");
}
