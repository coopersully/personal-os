import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// GitHub allows 50 attempts. Each one waits about 15 minutes for a machine.
export const MAX_ATTEMPTS = 40;

// A job that GitHub never gave a machine is cancelled with no runner and no steps, so nothing was
// tested and running it again hides nothing. Any job that ran and failed keeps its result.
export function neverStarted(job) {
  return job.conclusion === "cancelled" && !job.runner_id && (job.steps ?? []).length === 0;
}

export function shouldRetry(run, jobs) {
  if (run?.status !== "completed" || run.conclusion !== "failure") return false;
  if (run.run_attempt >= MAX_ATTEMPTS) return false;
  const unsuccessful = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion));
  // Source verification only reports what the other jobs did, so it fails along with them.
  const causes = unsuccessful.filter((job) => job.name !== "Source verification");
  return causes.length > 0 && causes.every(neverStarted);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const api = (...args) =>
    execFileSync("gh", ["api", ...args], { encoding: "utf8", timeout: 30000 });
  const root = `repos/${process.env.GITHUB_REPOSITORY}/actions`;
  // Only the newest push can deploy. An older one is already replaced.
  const [run] = JSON.parse(
    api(`${root}/workflows/ci.yml/runs?branch=main&event=push&per_page=1`),
  ).workflow_runs;
  const jobs = run
    ? JSON.parse(api(`${root}/runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs
    : [];
  if (shouldRetry(run, jobs)) {
    api("-X", "POST", `${root}/runs/${run.id}/rerun-failed-jobs`);
    console.log(
      `Asked GitHub for a machine again: ${run.html_url} (attempt ${run.run_attempt + 1})`,
    );
  } else console.log("Nothing on main is waiting for a machine.");
}
