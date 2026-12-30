import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  candidateIdentity,
  deferredDraft,
  draftRemedy,
  gateDecision,
  readRuns,
  sourceDecision,
} from "./wait-source-ci.mjs";

const proseScope = {
  prose_only: true,
  full: false,
  repo: true,
  node: false,
  database: false,
  browser: false,
  desktop: false,
  containers: false,
  dependencies: false,
  changed_packages: [],
};
const run = {
  pull_requests: [{ number: 42, base: { sha: "base" } }],
  id: 1,
  run_attempt: 1,
  head_sha: "candidate",
  event: "pull_request",
  status: "completed",
  conclusion: "success",
};
test("metadata cannot substitute for missing, pending, failed, or foreign source verification", () => {
  assert.equal(sourceDecision([], "candidate", "base", 42), "wait");
  assert.equal(sourceDecision([run], "candidate", "base", 42), "success");
  assert.equal(sourceDecision([run], "other", "base", 42), "wait");
  assert.equal(sourceDecision([{ ...run, event: "push" }], "candidate", "base", 42), "wait");
  assert.equal(
    sourceDecision([run, { ...run, id: 2, status: "in_progress" }], "candidate", "base", 42),
    "wait",
  );
  assert.equal(
    sourceDecision(
      [run, { ...run, run_attempt: 2, conclusion: "failure" }],
      "candidate",
      "base",
      42,
    ),
    "failure",
  );
  assert.equal(
    sourceDecision([{ ...run, conclusion: "cancelled" }], "candidate", "base", 42),
    "failure",
  );
});
test("different integration base cannot reuse source evidence", () => {
  assert.equal(sourceDecision([run], "candidate", "new-base", 42), "failure");
});
test("hosted checks leave pull requests alone and preserve the main release trigger", () => {
  const workflows = new URL("../workflows/", import.meta.url);
  for (const file of readdirSync(workflows).filter((name) => /\.ya?ml$/.test(name))) {
    const workflow = readFileSync(new URL(file, workflows), "utf8");
    const triggers = workflow.split(/^on:\s*\n/m)[1]?.split(/^\S/m)[0] ?? "";
    assert.doesNotMatch(triggers, /\bpull_request(?:_target)?\b/, file);
  }
  const source = readFileSync(new URL("ci.yml", workflows), "utf8");
  assert.match(source, /^ {2}push:\n {4}branches: \[main\]$/m);
  assert.match(source, /name: Source verification/);
  assert.doesNotMatch(source, /name: CI required|workflow_dispatch|workflow_run/);
});

test("another PR sharing the head cannot replace this PR's source evidence", () => {
  for (const conclusion of ["success", "failure", "cancelled"]) {
    const foreign = {
      ...run,
      id: 2,
      conclusion,
      pull_requests: [{ number: 99, base: { sha: "base" } }],
    };
    assert.equal(sourceDecision([foreign], "candidate", "base", 42), "wait");
    assert.equal(sourceDecision([run, foreign], "candidate", "base", 42), "success");
  }
  const changedBase = { ...run, id: 2, pull_requests: [{ number: 42, base: { sha: "new-base" } }] };
  assert.equal(sourceDecision([run, changedBase], "candidate", "base", 42), "failure");
});

test("provider reads recover once without restarting source verification", async () => {
  let reads = 0;
  const pauses = [];
  assert.deepEqual(
    await readRuns(
      () => {
        if (++reads === 1) throw new Error("temporary transport failure");
        return JSON.stringify({ workflow_runs: [run] });
      },
      async (ms) => {
        pauses.push(ms);
      },
    ),
    [run],
  );
  assert.equal(reads, 2);
  assert.deepEqual(pauses, [30000]);
  reads = 0;
  await assert.rejects(
    readRuns(
      () => {
        reads++;
        return "not JSON";
      },
      async () => {},
    ),
    /failed twice/,
  );
  assert.equal(reads, 2);
  await assert.rejects(
    readRuns(
      () => "{}",
      async () => {},
    ),
    /failed twice/,
  );
});

const head = "a".repeat(40);
const base = "b".repeat(40);
const identity = { GH_REPO: "owner/repo", PR_NUMBER: "42", PR_HEAD_SHA: head, PR_BASE_SHA: base };

test("the in-run gate accepts only a full- or merge-lane run whose aggregate succeeded", () => {
  assert.equal(gateDecision({ SOURCE_RESULT: "success", SOURCE_LANE: "full" }), undefined);
  assert.equal(gateDecision({ SOURCE_RESULT: "success", SOURCE_LANE: "merge" }), undefined);
  assert.match(gateDecision({ SOURCE_RESULT: "failure", SOURCE_LANE: "merge" }), /did not succeed/);
  assert.equal(gateDecision({ SOURCE_RESULT: "success", SOURCE_LANE: "fast" }), draftRemedy);
  assert.equal(gateDecision({ SOURCE_RESULT: "skipped", SOURCE_LANE: "fast" }), draftRemedy);
  for (const result of ["failure", "cancelled", "skipped", "", undefined, "SUCCESS"])
    assert.match(gateDecision({ SOURCE_RESULT: result, SOURCE_LANE: "full" }), /did not succeed/);
  // A classification that failed before choosing a lane can never be accepted.
  for (const lane of ["", undefined, "FULL", "other"])
    assert.ok(gateDecision({ SOURCE_RESULT: "success", SOURCE_LANE: lane }));
});

test("every gate event must name both commits and a valid PR", () => {
  const event = { ...identity, GITHUB_EVENT_NAME: "pull_request", PR_BASE_REF: "main" };
  assert.deepEqual(candidateIdentity(event), {
    repository: "owner/repo",
    number: 42,
    expected: { headSha: head, baseSha: base, baseRef: "main", retargeted: false },
  });
  assert.equal(candidateIdentity({ ...event, PR_RETARGETED: "true" }).expected.retargeted, true);
  for (const invalid of [
    { PR_BASE_SHA: "" },
    { PR_BASE_SHA: "main" },
    { PR_HEAD_SHA: "" },
    { PR_NUMBER: "0" },
    { PR_NUMBER: "1.5" },
    { GH_REPO: "" },
  ])
    assert.throws(() => candidateIdentity({ ...event, ...invalid }), /Missing candidate identity/);
});

test("only a fast-lane draft stops waiting, with the remedy", () => {
  const full = () => ({ ...proseScope, prose_only: false, repo: false, full: true });
  const prose = () => proseScope;
  const draft = { ...identity, PR_DRAFT: "true", PR_FULL: "false" };
  assert.equal(deferredDraft(draft, full), true);
  // Prose-only drafts defer nothing, so their source run reports normally.
  assert.equal(deferredDraft(draft, prose), false);
  assert.equal(deferredDraft({ ...draft, PR_FULL: "true" }, full), false);
  for (const value of ["false", "", undefined, "TRUE"])
    assert.equal(deferredDraft({ ...draft, PR_DRAFT: value }, full), false);
  assert.match(draftRemedy, /ready for review/);
  assert.match(draftRemedy, /ci:full/);
});
