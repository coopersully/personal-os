import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { classifyChanges } from "./ci-scope.mjs";
import {
  ObservationChanged,
  observeMetadata,
  observeSource,
  SourceClient,
  SourceSettling,
  stableObservation,
} from "./source-observation.mjs";
import { createReceipt, selectedJobNames, sha256 } from "./source-receipt.mjs";

import { verifyMetadata } from "./wait-source-ci.mjs";

const head = "a".repeat(40),
  base = "b".repeat(40),
  merge = "c".repeat(40);
const scope = { ...classifyChanges([]), full: false, prose_only: true, repo: true };
const repository = "owner/repo";
const pr = {
  draft: false,
  state: "open",
  number: 42,
  head: { sha: head },
  base: { sha: base, ref: "main", repo: { id: 1, full_name: repository } },
  merge_commit_sha: merge,
  body: "current body",
  labels: [],
};
const workflow = { id: 12, path: ".github/workflows/ci.yml", state: "active" };
const run = {
  id: 7,
  workflow_id: 12,
  repository: { id: 1, full_name: repository },
  run_attempt: 1,
  head_sha: head,
  event: "pull_request",
  status: "completed",
  conclusion: "success",
  pull_requests: [{ number: 42, base: { sha: base, ref: "main" }, head: { sha: head } }],
};
const env = {
  GITHUB_EVENT_NAME: "pull_request",
  GITHUB_REPOSITORY: repository,
  GITHUB_RUN_ID: "7",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_SHA: merge,
  GITHUB_WORKFLOW_SHA: merge,
  GITHUB_WORKFLOW_REF: `${repository}/.github/workflows/ci.yml@refs/pull/42/merge`,
};
const receipt = createReceipt(
  { pull_request: pr, repository: { id: 1, full_name: repository } },
  env,
  scope,
  () => "contents",
);

function fixture() {
  return {
    repository,
    number: 42,
    downloads: 0,
    validations: [],
    live: structuredClone(pr),
    rows: [structuredClone(run)],
    data: structuredClone(receipt),
    jobs: selectedJobNames(scope).map((name, i) => ({
      id: i + 1,
      name,
      run_id: 7,
      run_attempt: 1,
      head_sha: head,
      status: "completed",
      conclusion: "success",
    })),
    pr() {
      return structuredClone(this.live);
    },
    readyHistory() {
      return this.data.readyAt ? [this.data.readyAt] : [];
    },
    runs() {
      return structuredClone(this.rows);
    },
    api(path) {
      return path === "actions/workflows/ci.yml"
        ? workflow
        : structuredClone(this.rows.find((r) => r.id === 7));
    },
    validateBody(body) {
      this.validations.push(body);
    },
    scope() {
      return scope;
    },
    digests() {
      return { workflowSha256: sha256("contents"), classifierSha256: sha256("contents") };
    },
    pages(path) {
      return path.endsWith("/artifacts")
        ? [
            {
              id: 11,
              name: `source-candidate-7-${this.rows[0].run_attempt}`,
              digest: `sha256:${"d".repeat(64)}`,
              workflow_run: { id: 7, head_sha: head },
            },
          ]
        : structuredClone(this.jobs);
    },
    receipt() {
      this.downloads++;
      return structuredClone(this.data);
    },
  };
}

test("completed source binds receipt, current body and selected attempt jobs", () => {
  const client = fixture();
  const result = observeSource(client, { headSha: head, baseSha: base });
  assert.equal(result.state, "success");
  assert.equal(result.bodySha256, sha256(pr.body));
  assert.equal(result.artifact.id, 11);
  assert.deepEqual(client.validations, [pr.body]);
  assert.equal(client.downloads, 1);
  assert.equal(result.jobs.length, 3);
});

for (const status of ["in_progress", "completed"]) {
  test(`null merge identity stays pending with ${status} source, then recovers`, () => {
    const client = fixture();
    client.live.merge_commit_sha = null;
    client.rows[0].status = status;
    client.rows[0].conclusion = status === "completed" ? "success" : null;
    const pages = client.pages;
    client.pages = () => assert.fail("Pending merge identity must not read artifacts or jobs");
    const pending = stableObservation(client);
    assert.equal(pending.state, "pending");
    assert.equal(pending.mergeSha, null);
    assert.equal(client.downloads, 0);
    assert.equal(pending.receipt, undefined);
    client.pages = pages;
    client.live.merge_commit_sha = merge;
    client.rows[0].status = "completed";
    client.rows[0].conclusion = "success";
    assert.equal(stableObservation(client).state, "success");
    assert.equal(client.downloads, 1);
  });
}

for (const conclusion of ["failure", "cancelled"]) {
  test(`null merge identity does not hide ${conclusion} source attempt`, () => {
    const client = fixture();
    client.live.merge_commit_sha = null;
    client.rows[0].conclusion = conclusion;
    assert.throws(() => stableObservation(client), /Latest source run failed\/canceled/);
    assert.equal(client.downloads, 0);
  });
}

for (const firstMerge of [null, merge]) {
  test(`merge identity changing from ${firstMerge === null ? "null" : "valid"} recollects`, () => {
    const client = fixture();
    let reads = 0;
    client.pr = () => ({
      ...structuredClone(pr),
      merge_commit_sha: reads++ === 0 ? firstMerge : firstMerge === null ? merge : null,
    });
    const result = stableObservation(client);
    assert.equal(reads, 4);
    assert.equal(result.state, firstMerge === null ? "success" : "pending");
    assert.equal(result.mergeSha, firstMerge === null ? merge : null);
    assert.equal(client.downloads, 1);
    if (firstMerge !== null) assert.equal(result.receipt, undefined);
  });
}

test("missing and malformed merge identities remain fatal", () => {
  for (const value of [undefined, "", "bad-sha", 1, [merge], { sha: merge }]) {
    const client = fixture();
    client.live.merge_commit_sha = value;
    assert.throws(() => stableObservation(client), /Live PR identity unavailable/);
    assert.equal(client.downloads, 0);
  }
});

function regeneratedFixture() {
  const client = fixture();
  const liveMerge = "e".repeat(40);
  const tree = "f".repeat(40);
  client.live.merge_commit_sha = liveMerge;
  client.commitReads = [];
  client.commits = Object.fromEntries(
    [merge, liveMerge].map((sha) => [
      sha,
      {
        sha,
        url: `https://api.github.com/repos/${repository}/git/commits/${sha}`,
        tree: { sha: tree },
        parents: [{ sha: base }, { sha: head }],
      },
    ]),
  );
  const api = client.api.bind(client);
  client.api = (path) => {
    if (!path.startsWith("git/commits/")) return api(path);
    client.commitReads.push(path);
    const result = client.commits[path.slice("git/commits/".length)];
    if (!result) throw new Error("commit unavailable");
    return structuredClone(result);
  };
  return client;
}

test("regenerated synthetic commits preserve original receipt with complete content identity evidence", () => {
  const client = regeneratedFixture();
  const result = observeSource(client);
  assert.equal(result.state, "success");
  assert.equal(result.mergeSha, client.live.merge_commit_sha);
  assert.equal(result.receipt.mergeSha, merge);
  assert.equal(result.receipt.workflowSha, merge);
  assert.deepEqual(result.mergeCommitEvidence, {
    provider: "github-rest",
    repository,
    sourceCommit: {
      sha: merge,
      treeSha: "f".repeat(40),
      parentShas: [base, head],
      url: `https://api.github.com/repos/${repository}/git/commits/${merge}`,
    },
    liveCommit: {
      sha: client.live.merge_commit_sha,
      treeSha: "f".repeat(40),
      parentShas: [base, head],
      url: `https://api.github.com/repos/${repository}/git/commits/${client.live.merge_commit_sha}`,
    },
  });
  assert.equal(client.commitReads.length, 2);
});

test("structured observer equivalence is accepted by its readiness consumer", () => {
  const observation = observeSource(regeneratedFixture());
  const pr = Object.fromEntries(
    [
      "headSha",
      "baseSha",
      "number",
      "bodySha256",
      "mergeSha",
      "repository",
      "repositoryId",
      "baseRef",
    ].map((key) => [key, observation[key]]),
  );
  const verification = {
    mode: "prose",
    scope: observation.receipt.scope,
    sourceRun: Object.fromEntries(
      ["headSha", "baseSha", "workflowId", "runId", "runAttempt", "event"].map((key) => [
        key,
        observation[key],
      ]),
    ),
  };
  const accepted = () =>
    JSON.parse(
      execFileSync(
        "python3",
        [
          "-c",
          "import sys,json;sys.path.insert(0,'.agents/skills/ship-it/scripts');from evaluate_readiness import source_observation_matches;d=json.load(sys.stdin);print(json.dumps(source_observation_matches(d['observation'],d['pr'],d['verification'])))",
        ],
        { input: JSON.stringify({ observation, pr, verification }), encoding: "utf8" },
      ),
    );
  assert.equal(accepted(), true);
  observation.mergeCommitEvidence.liveCommit.parentShas.reverse();
  assert.equal(accepted(), false);
});

test("synthetic equivalence rejects changed trees, nonexact ordered parents and invalid provider identity", () => {
  const mutations = [
    (c) => {
      c.tree.sha = "9".repeat(40);
    },
    (c) => {
      c.tree.sha = "invalid";
    },
    (c) => {
      c.parents.reverse();
    },
    (c) => {
      c.parents.pop();
    },
    (c) => {
      c.parents.push({ sha: head });
    },
    (c) => {
      c.parents[0].sha = "9".repeat(40);
    },
    (c) => {
      c.sha = "9".repeat(40);
    },
    (c) => {
      c.url = `https://api.github.com/repos/foreign/repo/git/commits/${c.sha}`;
    },
  ];
  for (const side of [merge, "e".repeat(40)]) {
    for (const mutate of mutations) {
      const client = regeneratedFixture();
      mutate(client.commits[side]);
      assert.throws(() => observeSource(client));
    }
    const client = regeneratedFixture();
    delete client.commits[side];
    assert.throws(() => observeSource(client), /unavailable/);
  }
});

test("receipt identity errors fail before synthetic commit lookup", () => {
  for (const field of [
    "number",
    "repository",
    "repositoryId",
    "headSha",
    "baseSha",
    "baseRef",
    "event",
    "runId",
    "runAttempt",
    "workflowSha",
    "workflowRef",
    "workflowSha256",
    "classifierSha256",
    "forceFull",
  ]) {
    const client = regeneratedFixture();
    client.data[field] = typeof client.data[field] === "number" ? 99 : "wrong";
    assert.throws(() => observeSource(client));
    assert.deepEqual(client.commitReads, []);
  }
});

test("synthetic equivalence never bypasses final live integration stability", () => {
  const client = regeneratedFixture();
  let reads = 0;
  const read = client.pr.bind(client);
  client.pr = () => {
    const value = read();
    if (++reads > 1) value.merge_commit_sha = "9".repeat(40);
    return value;
  };
  assert.throws(() => observeSource(client), ObservationChanged);
});

test("metadata-first pending/missing source remains pending and never downloads", () => {
  for (const rows of [[], [{ ...run, status: "in_progress", conclusion: null }]]) {
    const client = fixture();
    client.rows = rows;
    assert.equal(observeSource(client).state, "pending");
    assert.equal(client.downloads, 0);
  }
});

test("newest failed/canceled/pending attempt supersedes an earlier success", () => {
  for (const conclusion of ["failure", "cancelled", null]) {
    const client = fixture();
    client.rows.push({
      ...run,
      run_attempt: 2,
      status: conclusion ? "completed" : "queued",
      conclusion,
    });
    if (conclusion) assert.throws(() => observeSource(client), /failed\/canceled/);
    else {
      client.api = (path) => (path === "actions/workflows/ci.yml" ? workflow : client.rows[1]);
      assert.equal(observeSource(client).state, "pending");
    }
    assert.equal(client.downloads, 0);
  }
});

test("foreign PR on shared head neither satisfies nor supersedes this PR", () => {
  const foreign = { ...run, id: 99, conclusion: "failure", pull_requests: [{ number: 98 }] };
  const client = fixture();
  client.rows.push(foreign);
  assert.equal(observeSource(client).runId, 7);
  client.rows = [foreign];
  assert.equal(observeSource(client).state, "pending");
});

test("same-head retarget cannot reuse original event receipt or metadata event tuple", () => {
  const client = fixture();
  client.live.base.sha = "d".repeat(40);
  assert.throws(() => observeSource(client, { baseSha: base }), /integration context changed/);
  assert.throws(() => observeSource(client), /integration context is stale/);
  client.rows[0].pull_requests[0].base.sha = client.live.base.sha;
  assert.throws(() => observeSource(client), /receipt does not bind/);
});

test("retry beginning during job observation invalidates stable PR tuple", () => {
  const client = fixture();
  const pages = client.pages;
  client.pages = function (path) {
    const result = pages.call(this, path);
    if (path.endsWith("/jobs")) this.rows[0].run_attempt++;
    return result;
  };
  assert.throws(() => observeSource(client), ObservationChanged);
});

test("old metadata event validates live body, and concurrent edit invalidates observation", () => {
  const client = fixture();
  client.live.body = "new Work map";
  assert.equal(observeSource(client).bodySha256, sha256("new Work map"));
  assert.deepEqual(client.validations, ["new Work map"]);
  const read = client.pr;
  let reads = 0;
  client.pr = function () {
    if (++reads === 2) this.live.body = "edited again";
    return read.call(this);
  };
  assert.throws(() => observeSource(client), ObservationChanged);
});

test("selected skipped/neutral/missing/wrong-attempt/foreign jobs fail even with green workflow", () => {
  for (const change of [
    (c) => {
      c.jobs[1].conclusion = "skipped";
    },
    (c) => {
      c.jobs[1].conclusion = "neutral";
    },
    (c) => {
      c.jobs.pop();
    },
    (c) => {
      c.jobs[1].run_attempt = 2;
    },
    (c) => {
      c.jobs[1].head_sha = base;
    },
    (c) => {
      c.jobs.push(c.jobs[1]);
    },
  ]) {
    const client = fixture();
    change(client);
    assert.throws(() => observeSource(client), /Selected source job/);
  }
});

test("missing partial-rerun receipt requires full source retry, never older receipt reuse", () => {
  const client = fixture();
  const pages = client.pages;
  client.pages = function (path) {
    return path.endsWith("/artifacts") ? [] : pages.call(this, path);
  };
  assert.throws(() => observeSource(client), /retry the full source run/);
});

test("identity, scope and digest mismatches cannot become source evidence", () => {
  for (const change of [
    (c) => {
      c.data.runAttempt++;
    },
    (c) => {
      c.data.number++;
    },
    (c) => {
      c.data.repositoryId++;
    },
    (c) => {
      c.data.classifierSha256 = "e".repeat(64);
    },
    (c) => {
      c.data.scope = classifyChanges(["apps/api/src/app.ts"]);
    },
  ]) {
    const client = fixture();
    change(client);
    assert.throws(() => observeSource(client), /receipt does not bind/);
  }
});

test("one bounded recollection handles change, repeated changes fail", () => {
  const client = fixture();
  const read = client.pr;
  let count = 0;
  client.pr = function () {
    if (++count === 2) this.live.body = "new";
    return read.call(this);
  };
  assert.equal(stableObservation(client).state, "success");
  assert.equal(count, 4);
  client.pr = function () {
    this.live.body += "!";
    return read.call(this);
  };
  assert.throws(() => stableObservation(client), ObservationChanged);
});

test("provider inventories, deadlines and archive transport stay bounded", () => {
  const client = new SourceClient(repository, 42, 0);
  assert.throws(() => client.command("gh", ["api", "user"]), /deadline/);
  let pages = 0;
  client.api = () => {
    pages++;
    return { total_count: 1000, jobs: Array(100).fill({}) };
  };
  assert.throws(() => client.pages("anything", "jobs"), /pagination limit/);
  assert.equal(pages, 3);
  client.api = () => ({ total_count: 2, jobs: [{}] });
  assert.throws(() => client.pages("anything", "jobs"), /changed during pagination/);
});

test("bounded archive parser rejects traversal, multiple entries, bombs and duplicate JSON keys", () => {
  const python = `import io,zipfile,sys\nb=io.BytesIO()\nwith zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:\n for name,body in __import__('json').loads(sys.argv[1]):z.writestr(name,body)\nsys.stdout.buffer.write(b.getvalue())`;
  const cases = [
    [["source-candidate.json", '{"ok":true}']],
    [["../source-candidate.json", "{}"]],
    [
      ["source-candidate.json", "{}"],
      ["other", "{}"],
    ],
    [["source-candidate.json", "x".repeat(17000)]],
    [["source-candidate.json", '{"a":1,"a":2}']],
  ];
  for (let i = 0; i < cases.length; i++) {
    const archive = execFileSync("python3", ["-c", python, JSON.stringify(cases[i])]);
    const read = () =>
      execFileSync("python3", [".github/scripts/read-source-receipt.py"], {
        input: archive,
        stdio: ["pipe", "pipe", "pipe"],
      });
    if (i === 0) assert.deepEqual(JSON.parse(read()), { ok: true });
    else assert.throws(read);
  }
  assert.throws(() =>
    execFileSync("python3", [".github/scripts/read-source-receipt.py"], {
      input: Buffer.alloc(65537),
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
});

test("metadata makes one bounded observation with read-only permissions", () => {
  const metadata = readFileSync(".github/workflows/pr-metadata.yml", "utf8");
  assert.match(metadata, /actions: read/);
  assert.doesNotMatch(metadata, /write|workflow_run|--collect/);
  assert.match(metadata, /wait-source-ci.mjs/);
  assert.match(metadata, /timeout-minutes: 5$/m);
  assert.match(metadata, /PR_EVENT_UPDATED_AT: \$\{\{ github.event.pull_request.updated_at \}\}/);
  assert.doesNotMatch(metadata, /continue-on-error|^\s+if:/m);
});

test("provider retry is bounded and malformed private payload stays out of errors", () => {
  const client = new SourceClient(repository, 42);
  let calls = 0;
  client.command = () => {
    if (++calls === 1) throw new Error("private-token");
    return Buffer.from('{"ok":true}');
  };
  assert.deepEqual(client.api("example"), { ok: true });
  assert.equal(calls, 2);
  calls = 0;
  client.command = () => {
    calls++;
    return Buffer.from("private-token malformed");
  };
  assert.throws(
    () => client.api("example"),
    (error) => {
      assert.equal(calls, 2);
      return !error.message.includes("private-token");
    },
  );
});

test("receipt transport rejects excess input and mismatched digest before decoding", () => {
  const client = new SourceClient(repository, 42);
  let calls = 0;
  client.command = () => {
    calls++;
    return Buffer.from("wrong archive");
  };
  const artifact = { id: 1, expired: false, size_in_bytes: 20, digest: `sha256:${"d".repeat(64)}` };
  assert.throws(() => client.receipt({ ...artifact, size_in_bytes: 65537 }), /identity\/size/);
  assert.equal(calls, 0);
  assert.throws(() => client.receipt(artifact), /digest mismatch/);
  assert.equal(calls, 1);
});

test("PR body remains an environment value, never shell command text or receipt data", () => {
  const client = new SourceClient(repository, 42);
  const body = "literal $(printf private) `literal`";
  client.command = (command, args, options) => {
    assert.equal(command, "bash");
    assert.deepEqual(args, [".codex/scripts/check-pr-body.sh"]);
    assert.equal(options.env.PR_BODY, body);
    return Buffer.from("");
  };
  client.validateBody(body);
  assert.equal(JSON.stringify(receipt).includes(pr.body), false);
});

test("newer unknown workflow/PR identity cannot fall back to an older success", () => {
  for (const change of [
    (r) => {
      delete r.pull_requests;
    },
    (r) => {
      r.pull_requests = [];
    },
    (r) => {
      r.pull_requests = [{}];
    },
    (r) => {
      delete r.workflow_id;
    },
    (r) => {
      delete r.repository;
    },
    (r) => {
      r.event = "push";
    },
  ]) {
    const client = fixture();
    const newer = structuredClone(run);
    newer.id = 8;
    change(newer);
    client.rows.push(newer);
    assert.throws(() => observeSource(client), /inventory identity incomplete/);
    assert.equal(client.downloads, 0);
  }
});

test("ci:full label edits affect future events, not the authenticated receipt scope", () => {
  const client = fixture();
  client.live.labels = [{ name: "ci:full" }];
  assert.equal(observeSource(client).state, "success");
  const full = classifyChanges([]);
  client.live.labels = [];
  client.data.forceFull = true;
  client.data.scope = full;
  client.scope = (_base, _head, forceFull) => {
    assert.equal(forceFull, true);
    return full;
  };
  client.jobs = selectedJobNames(full).map((name, i) => ({
    id: i + 1,
    name,
    run_id: 7,
    run_attempt: 1,
    head_sha: head,
    status: "completed",
    conclusion: "success",
  }));
  const result = observeSource(client);
  assert.equal(result.state, "success");
  assert.equal(result.forceFull, true);
  const desktopJob = client.jobs.find((job) => job.name === "Desktop (macos-15)");
  assert.ok(desktopJob);
  desktopJob.name = "Desktop (macos-14)";
  assert.throws(() => observeSource(client), /Selected source job/);
});

test("pending old-base source is stale, and retarget event cannot wait on an old run", () => {
  const client = fixture();
  client.rows[0].status = "in_progress";
  client.rows[0].conclusion = null;
  client.live.base.sha = "d".repeat(40);
  assert.throws(() => observeSource(client), /integration context is stale/);
  assert.equal(client.downloads, 0);
  assert.throws(() => observeSource(fixture(), { retargeted: true }), /Retargeted metadata event/);
});

test("Git scope recomputation uses the remaining command timeout and historical force flag", () => {
  const client = new SourceClient(repository, 42);
  const classifier = readFileSync(".github/scripts/ci-scope.mjs");
  client.command = (program, args, options) => {
    if (program === "git") return classifier;
    assert.equal(program, "node");
    assert.deepEqual(args, [
      ".github/scripts/ci-scope.mjs",
      "--base",
      base,
      "--head",
      head,
      "--json",
    ]);
    assert.equal(options.env.CI_FULL, "true");
    return Buffer.from(JSON.stringify(classifyChanges([])));
  };
  assert.equal(client.scope(base, head, true).full, true);
});

test("a fast-lane draft run is green and receipted but can never be source evidence", () => {
  const client = fixture();
  // The shape a draft produces: the aggregate and both matrices are skipped.
  for (const job of client.jobs)
    if (/^(Source verification|Browser acceptance|Desktop) ?/u.test(job.name))
      job.conclusion = "skipped";
  assert.ok(client.jobs.some((job) => job.conclusion === "skipped"));
  assert.throws(() => observeSource(client), /Selected source job missing or not successful/);
});

test("a selected job still reporting is settling, not failed and never success", () => {
  const client = fixture();
  client.jobs[1].status = "in_progress";
  client.jobs[1].conclusion = null;
  assert.throws(() => observeSource(client), SourceSettling);
  // A job from another attempt is still a hard failure, not a reason to wait.
  const foreign = fixture();
  foreign.jobs[1].status = "in_progress";
  foreign.jobs[1].run_attempt = 2;
  assert.throws(
    () => observeSource(foreign),
    (error) => !(error instanceof SourceSettling) && /Selected source job/.test(error.message),
  );
});

test("a run failed only by its own gate job is still a failed run", () => {
  const client = fixture();
  // Every selected source job succeeded, but the in-run gate rejected the Work map.
  client.rows[0].conclusion = "failure";
  client.jobs.push({ ...client.jobs[0], id: 99, name: "CI required", conclusion: "failure" });
  assert.throws(() => observeSource(client), /Latest source run failed\/canceled/);
  assert.equal(client.downloads, 0);
});

test("the in-run gate validates the live body and rejects a moved or retargeted candidate", () => {
  const expected = { headSha: head, baseSha: base, baseRef: "main" };
  const client = fixture();
  assert.equal(observeMetadata(client, expected).headSha, head);
  assert.deepEqual(client.validations, [client.live.body]);
  for (const stale of [
    { ...expected, headSha: base },
    { ...expected, baseSha: head },
    { ...expected, baseRef: "release" },
    { ...expected, retargeted: true },
  ])
    assert.throws(() => observeMetadata(fixture(), stale), /catch up and push a genuine candidate/);
  // Unlike the observer, the gate has no later evidence to bind a missing expectation.
  for (const field of ["headSha", "baseSha", "baseRef"])
    assert.throws(
      () => observeMetadata(fixture(), { ...expected, [field]: undefined }),
      /Missing candidate identity/,
    );
  const invalid = fixture();
  invalid.validateBody = () => {
    throw new Error("Current live Work map could not be validated");
  };
  assert.throws(() => observeMetadata(invalid, expected), /Work map/);
  const edited = fixture();
  const read = edited.pr;
  let reads = 0;
  edited.pr = function () {
    if (++reads === 2) this.live.body = "edited during the gate";
    return read.call(this);
  };
  assert.throws(() => observeMetadata(edited, expected), ObservationChanged);
});

const edit = {
  GH_REPO: repository,
  PR_NUMBER: "42",
  PR_BASE_REF: "main",
  PR_HEAD_SHA: head,
  PR_BASE_SHA: base,
  PR_EVENT_ACTION: "edited",
  PR_DRAFT: "false",
};
const ready = {
  ...edit,
  PR_EVENT_ACTION: "ready_for_review",
  PR_EVENT_UPDATED_AT: "2026-12-18T17:28:57Z",
};

function eventReceipt(action, updatedAt, overrides = {}) {
  return createReceipt(
    {
      action,
      pull_request: { ...pr, updated_at: updatedAt, ...overrides },
      repository: { id: 1, full_name: repository },
    },
    env,
    scope,
    () => "contents",
  );
}

function readyFixture() {
  const client = fixture();
  client.data = eventReceipt("ready_for_review", ready.PR_EVENT_UPDATED_AT);
  return client;
}

for (const event of [edit, ready]) {
  test(`${event.PR_EVENT_ACTION} releases pending source, then rechecks exact success on retry`, () => {
    const client = readyFixture();
    let reads = 0;
    client.runs = () => {
      reads++;
      return structuredClone(client.rows);
    };
    client.rows[0].status = "queued";
    client.rows[0].conclusion = null;
    assert.throws(() => verifyMetadata(event, client), /rerun only.*metadata/);
    assert.equal(reads, 2, "one observation with initial and final run reads");
    assert.equal(client.downloads, 0);
    Object.assign(client.rows[0], { status: "completed", conclusion: "success" });
    client.live.updated_at = "2026-12-19T17:43:09Z";
    client.live.body = "edited after ready";
    verifyMetadata(event, client);
    assert.deepEqual(client.validations, [pr.body, client.live.body]);
    assert.equal(client.downloads, 1);
    client.jobs[0].status = "in_progress";
    assert.throws(() => verifyMetadata(event, client), /rerun only.*metadata/);
  });

  test(`${event.PR_EVENT_ACTION} rejects stale events and superseded successes`, () => {
    for (const patch of [
      { PR_HEAD_SHA: merge },
      { PR_BASE_SHA: merge },
      { PR_BASE_REF: "old" },
      { PR_RETARGETED: "true" },
    ])
      assert.throws(() => verifyMetadata({ ...event, ...patch }, readyFixture()), /stale|changed/);
    for (const conclusion of ["cancelled", "failure"]) {
      const client = readyFixture();
      client.rows.push({ ...client.rows[0], id: 8, conclusion });
      assert.throws(() => verifyMetadata(event, client), /failed\/canceled/);
    }
    const client = readyFixture();
    client.rows = [];
    assert.throws(() => verifyMetadata(event, client), /rerun only.*metadata/);
  });
}

test("ready rejects legacy same-head successes and an earlier ready receipt", () => {
  const client = readyFixture();
  client.rows[0].created_at = ready.PR_EVENT_UPDATED_AT;
  client.jobs.at(-1).completed_at = "2026-12-18T17:43:09Z";
  for (const action of ["opened", "reopened", "synchronize"]) {
    client.data = eventReceipt(action, ready.PR_EVENT_UPDATED_AT);
    assert.deepEqual(client.data, receipt);
    assert.throws(() => verifyMetadata(ready, client), /rerun only.*metadata/);
    // Ordinary edits reuse exact source and collectors continue to accept v1 receipts.
    verifyMetadata(edit, client);
    assert.equal(stableObservation(client).state, "success");
  }
  client.data = eventReceipt("ready_for_review", "2026-12-18T17:28:56Z");
  assert.throws(() => verifyMetadata(ready, client), /rerun only.*metadata/);
  client.data = readyFixture().data;
  verifyMetadata(ready, client);
  assert.equal(stableObservation(client).receipt.readyAt, ready.PR_EVENT_UPDATED_AT);
  client.data.baseSha = merge;
  assert.throws(() => verifyMetadata(ready, client), /receipt/);
});

test("ready requires valid immutable event and receipt timestamps", () => {
  for (const value of [undefined, null, "", "not-a-date", "2026-02-30T17:28:57Z"]) {
    assert.throws(() => eventReceipt("ready_for_review", value), /timestamp/);
    assert.throws(
      () => verifyMetadata({ ...ready, PR_EVENT_UPDATED_AT: value }, readyFixture()),
      /timestamp/,
    );
    const client = readyFixture();
    client.data.readyAt = value;
    assert.throws(() => verifyMetadata(ready, client), /timestamp|receipt/);
  }
});

test("synchronize belongs to source CI, and an older metadata check cannot cross a push", () => {
  const client = readyFixture();
  assert.throws(
    () => verifyMetadata({ ...edit, PR_EVENT_ACTION: "synchronize" }, client),
    /event identity/,
  );
  const pages = client.pages;
  client.pages = (path) => {
    if (path.endsWith("/jobs")) client.live.head.sha = merge;
    return pages.call(client, path);
  };
  assert.throws(() => verifyMetadata(edit, client), /integration context changed/);
});

test("an immediate edit after ready cannot reuse a full draft even if it finished later", () => {
  const client = fixture();
  client.rows[0].created_at = ready.PR_EVENT_UPDATED_AT;
  const full = classifyChanges([], { forceFull: true });
  client.data = createReceipt(
    {
      action: "opened",
      pull_request: { ...pr, draft: true, labels: [{ name: "ci:full" }] },
      repository: { id: 1, full_name: repository },
    },
    env,
    full,
    () => "contents",
  );
  client.scope = () => full;
  client.jobs = selectedJobNames(full).map((name, i) => ({
    ...client.jobs[0],
    id: i + 1,
    name,
    completed_at: "2026-12-18T17:43:09Z",
  }));
  const draftEdit = { ...edit, PR_DRAFT: "true", PR_FULL: "true" };
  client.live.draft = true;
  verifyMetadata(draftEdit, client);
  assert.equal(stableObservation(client).receipt.draft, true);
  client.live.draft = false;
  assert.throws(() => verifyMetadata(draftEdit, client), /draft state changed/);
  assert.throws(() => verifyMetadata(ready, client), /rerun only.*metadata/);
  assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
  for (const action of ["ready_for_review", "synchronize"]) {
    const replacement = fixture();
    replacement.data = eventReceipt(action, ready.PR_EVENT_UPDATED_AT);
    verifyMetadata(edit, replacement);
  }
});

test("missing and contradictory draft states never grant metadata success", () => {
  for (const value of [undefined, "", "TRUE", "0"])
    assert.throws(() => verifyMetadata({ ...edit, PR_DRAFT: value }, fixture()), /draft state/);
  assert.throws(
    () => verifyMetadata({ ...ready, PR_DRAFT: "true" }, readyFixture()),
    /draft state/,
  );
  for (const draft of [true, undefined, "false"])
    assert.throws(
      () => eventReceipt("ready_for_review", ready.PR_EVENT_UPDATED_AT, { draft }),
      /identity/,
    );
  const client = readyFixture();
  client.data.draft = true;
  assert.throws(() => verifyMetadata(ready, client), /receipt/);

  const changed = fixture();
  const pages = changed.pages;
  changed.pages = (path) => {
    if (path.endsWith("/jobs")) changed.live.draft = true;
    return pages.call(changed, path);
  };
  assert.throws(() => verifyMetadata(edit, changed), /draft state changed/);
});

const latestReady = "2026-12-18T17:31:00Z";

test("an edit replacing a second ready check rejects earlier successes and their retries", () => {
  const client = readyFixture();
  client.readyHistory = () => [latestReady, "2026-12-18T17:30:00Z", ready.PR_EVENT_UPDATED_AT];
  client.rows[0].created_at = ready.PR_EVENT_UPDATED_AT;
  client.rows[0].run_attempt = client.data.runAttempt = 2;
  for (const job of client.jobs) job.run_attempt = 2;
  client.rows[0].run_started_at = "2026-12-18T17:35:00Z";
  client.rows[0].updated_at = "2026-12-18T17:40:00Z";
  assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
  // Even if a prior ready run first appeared late, its event identifies it.
  client.rows[0].created_at = "2026-12-18T17:33:00Z";
  assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
  client.data.readyAt = latestReady;
  verifyMetadata(edit, client);
  client.readyHistory = () => [latestReady, latestReady, latestReady];
  assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
});

test("a later push or reopen can clear an edit after ready, an earlier retry cannot", () => {
  for (const action of ["synchronize", "reopened"]) {
    const client = fixture();
    client.data = eventReceipt(action, latestReady);
    client.readyHistory = () => [latestReady];
    client.rows[0].run_started_at = "2026-12-18T17:35:00Z";
    for (const created of [ready.PR_EVENT_UPDATED_AT, latestReady]) {
      client.rows[0].created_at = created;
      assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
    }
    client.rows[0].created_at = "2026-12-18T17:31:01Z";
    verifyMetadata(edit, client);
    client.readyHistory = () => [];
    verifyMetadata(edit, client);
  }
  const missing = readyFixture();
  missing.readyHistory = () => [];
  assert.throws(() => verifyMetadata(edit, missing), /rerun only.*metadata/);
});

test("edit history reads are bounded to the live candidate and fail closed on incomplete responses", () => {
  const provider = new SourceClient(repository, 42);
  const client = readyFixture();
  client.readyHistory = provider.readyHistory.bind(provider);
  const first = ready.PR_EVENT_UPDATED_AT;
  const transition = { __typename: "ReadyForReviewEvent", createdAt: first };
  const converted = { __typename: "ConvertToDraftEvent", createdAt: "2026-12-18T17:30:00Z" };
  const last = { ...transition, createdAt: latestReady };
  const prNode = {
    number: 42,
    isDraft: false,
    headRefOid: head,
    baseRefOid: base,
    baseRefName: "main",
    timelineItems: {
      pageInfo: { hasNextPage: false, hasPreviousPage: false },
      nodes: [transition],
    },
  };
  const repo = { databaseId: 1, nameWithOwner: repository, pullRequest: prNode };
  let response = { data: { repository: repo } };
  const calls = [];
  provider.command = (command, args) => {
    calls.push([command, ...args]);
    return Buffer.from(JSON.stringify(response));
  };
  verifyMetadata(edit, client);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].slice(0, 3), ["gh", "api", "graphql"]);
  assert.match(calls[0][4], /timelineItems\(last:3/);
  for (const mismatch of [
    { isDraft: true },
    { number: 43 },
    { headRefOid: base },
    { baseRefOid: head },
    { baseRefName: "other" },
    { timelineItems: null },
    { timelineItems: { nodes: [] } },
  ]) {
    repo.pullRequest = { ...prNode, ...mismatch };
    assert.throws(() => verifyMetadata(edit, client), /Ready history/);
  }
  repo.pullRequest = prNode;
  for (const nodes of [
    [null],
    [converted],
    [transition, last],
    [last, converted, transition],
    [{ ...transition, createdAt: "bad" }],
  ]) {
    prNode.timelineItems.nodes = nodes;
    assert.throws(() => verifyMetadata(edit, client), /Ready history|timestamp/);
  }
  prNode.timelineItems.nodes = [transition, converted, last];
  assert.throws(() => verifyMetadata(edit, client), /rerun only.*metadata/);
  client.data.readyAt = latestReady;
  verifyMetadata(edit, client);
  response = { ...response, errors: [{ message: "private provider data" }] };
  assert.throws(() => verifyMetadata(edit, client), /Ready history does not bind/);
  provider.command = () => {
    throw new Error("private provider data");
  };
  assert.throws(() => verifyMetadata(edit, client), /Ready history unavailable/);
  verifyMetadata({ ...ready, PR_EVENT_UPDATED_AT: latestReady }, client);
  stableObservation(client);
});

test("metadata rechecks source and live Work map after reading ready history", () => {
  const changed = readyFixture();
  changed.readyHistory = () => {
    changed.live.body = "replacement body";
    return [ready.PR_EVENT_UPDATED_AT];
  };
  verifyMetadata(edit, changed);
  assert.deepEqual(changed.validations, [pr.body, "replacement body"]);

  const retry = readyFixture();
  retry.readyHistory = () => {
    retry.rows[0].run_attempt++;
    retry.rows[0].status = "in_progress";
    retry.rows[0].conclusion = null;
    return [ready.PR_EVENT_UPDATED_AT];
  };
  assert.throws(() => verifyMetadata(edit, retry), /rerun only.*metadata/);
});
