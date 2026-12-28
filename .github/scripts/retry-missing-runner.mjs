import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

// GitHub allows 50 attempts. Each one waits about 15 minutes for a machine.
export const MAX_ATTEMPTS = 40;

// Source verification fails along with the jobs it reports on, and the package isn't required.
const REPORTS = ["Source verification", "macOS package (Intel, unsigned)"];

// A job that GitHub never gave a machine is cancelled with no runner and no steps, so nothing was
// tested and running it again hides nothing. Any job that ran and failed keeps its result.
export function neverStarted(job) {
  return job.conclusion === "cancelled" && !job.runner_id && (job.steps ?? []).length === 0;
}

export function shouldRetry(run, jobs) {
  if (run?.status !== "completed" || run.conclusion !== "failure") return false;
  if (run.run_attempt >= MAX_ATTEMPTS) return false;
  const unsuccessful = jobs.filter((job) => !["success", "skipped"].includes(job.conclusion));
  const causes = unsuccessful.filter((job) => !REPORTS.includes(job.name));
  return causes.length > 0 && causes.every(neverStarted);
}

/**
 * Asks again until the newest push on main has every machine it needs, or fails for another reason.
 * A run that this didn't start again reports for itself when it ends.
 */
export async function keepAsking({ newestRun, jobsOf, retry, wait, log }) {
  let retried;
  for (;;) {
    const run = await newestRun();
    if (run && run.status !== "completed" && run.id === retried) {
      await wait();
      continue;
    }
    if (!shouldRetry(run, run?.status === "completed" ? await jobsOf(run) : [])) {
      log(
        run ? `Nothing to ask for: ${run.html_url} is ${run.conclusion ?? run.status}.` : "No run.",
      );
      return;
    }
    await retry(run);
    log(`Asked GitHub for a machine again: ${run.html_url} (attempt ${run.run_attempt + 1})`);
    retried = run.id;
    await wait();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const api = (...args) =>
    execFileSync("gh", ["api", ...args], { encoding: "utf8", timeout: 30000 });
  const root = `repos/${process.env.GITHUB_REPOSITORY}/actions`;
  await keepAsking({
    // Only the newest push matters. An older one is already replaced.
    newestRun: () =>
      JSON.parse(api(`${root}/workflows/ci.yml/runs?branch=main&event=push&per_page=1`))
        .workflow_runs[0],
    jobsOf: (run) => JSON.parse(api(`${root}/runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs,
    retry: (run) => api("-X", "POST", `${root}/runs/${run.id}/rerun-failed-jobs`),
    wait: () => sleep(120_000),
    log: console.log,
  });
}
