import assert from "node:assert/strict";
import test from "node:test";
import { keepAsking, MAX_ATTEMPTS, shouldRetry } from "./retry-missing-runner.mjs";

const run = { status: "completed", conclusion: "failure", run_attempt: 1 };
const passed = { name: "Node quality", conclusion: "success", runner_id: 1, steps: [{}] };
const verification = {
  name: "Source verification",
  conclusion: "failure",
  runner_id: 2,
  steps: [{}],
};
const noMachine = { name: "Desktop (macos-15)", conclusion: "cancelled", runner_id: 0, steps: [] };

test("a run whose only problem is a missing machine is tried again", () => {
  assert.equal(shouldRetry(run, [passed, noMachine, verification]), true);
});

test("a job that ran and failed, or was stopped part way, keeps its result", () => {
  const failed = { ...noMachine, conclusion: "failure", runner_id: 3, steps: [{}] };
  const stopped = { ...noMachine, runner_id: 3, steps: [{}] };
  assert.equal(shouldRetry(run, [failed, verification]), false);
  assert.equal(shouldRetry(run, [stopped, verification]), false);
  assert.equal(shouldRetry(run, [noMachine, { ...failed, name: "Node quality" }]), false);
});

test("a failed package, which isn't required, doesn't stop the retry", () => {
  const failed = { ...passed, name: "macOS package (Intel, unsigned)", conclusion: "failure" };
  assert.equal(shouldRetry(run, [noMachine, failed, verification]), true);
  assert.equal(shouldRetry(run, [failed]), false);
});

test("a run that verification alone rejected is not tried again", () => {
  assert.equal(shouldRetry(run, [passed, verification]), false);
});

test("running, successful, cancelled and exhausted runs are left alone", () => {
  const jobs = [noMachine, verification];
  assert.equal(shouldRetry({ ...run, status: "in_progress", conclusion: null }, jobs), false);
  assert.equal(shouldRetry({ ...run, conclusion: "success" }, jobs), false);
  assert.equal(shouldRetry({ ...run, conclusion: "cancelled" }, jobs), false);
  assert.equal(shouldRetry({ ...run, run_attempt: MAX_ATTEMPTS }, jobs), false);
  assert.equal(shouldRetry(undefined, []), false);
});

test("it asks again until a machine comes, and leaves a newer push to report for itself", async () => {
  const ask = async (answers) => {
    let retries = 0;
    await keepAsking({
      newestRun: () => answers.shift(),
      jobsOf: () => [noMachine, verification],
      retry: () => {
        retries++;
      },
      wait: () => {},
      log: () => {},
    });
    assert.equal(answers.length, 0);
    return retries;
  };
  const failed = { ...run, id: 1 };
  const running = { id: 1, status: "in_progress", conclusion: null };
  assert.equal(
    await ask([failed, running, failed, running, { ...failed, conclusion: "success" }]),
    2,
  );
  assert.equal(await ask([failed, running, { ...running, id: 2 }]), 1);
  assert.equal(await ask([running]), 0);
  assert.equal(await ask([undefined]), 0);
});
