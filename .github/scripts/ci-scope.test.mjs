import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  aggregateJobs,
  classifyChanges,
  classifyGitChanges,
  classifyPushChanges,
  deferredDraftJobs,
  deferredMergeJobs,
  expectedJobs,
  featurePlan,
  jobIds,
  laneJobs,
  requiredGate,
  sourceLane,
} from "./ci-scope.mjs";
import { needsFull } from "./production-scope.mjs";
import { selectedJobNames } from "./source-receipt.mjs";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));

const emptyScope = {
  prose_only: false,
  full: false,
  repo: false,
  node: false,
  database: false,
  browser: false,
  desktop: false,
  containers: false,
  dependencies: false,
  changed_packages: [],
};

function scope(overrides = {}) {
  return { ...emptyScope, ...overrides };
}

const cases = [
  ["docs only", ["docs/engineering/ci.md", "README.md"], scope({ repo: true })],
  [
    "domain and all transitive dependents",
    ["packages/domain/src/calendar.ts"],
    scope({
      node: true,
      browser: true,
      desktop: true,
      containers: true,
      changed_packages: [
        "@personal-os/api",
        "@personal-os/api-client",
        "@personal-os/client-features",
        "@personal-os/connectors",
        "@personal-os/database",
        "@personal-os/domain",
        "@personal-os/mcp",
        "@personal-os/mobile",
        "@personal-os/web",
      ],
    }),
  ],
  [
    "database migration",
    ["packages/database/migrations/0072_example.sql"],
    scope({
      node: true,
      database: true,
      browser: true,
      containers: true,
      changed_packages: ["@personal-os/api", "@personal-os/database"],
    }),
  ],
  [
    "connectors",
    ["packages/connectors/src/google.ts"],
    scope({
      node: true,
      browser: true,
      containers: true,
      changed_packages: ["@personal-os/api", "@personal-os/connectors"],
    }),
  ],
  [
    "API client",
    ["packages/api-client/src/client.ts"],
    scope({
      node: true,
      browser: true,
      desktop: true,
      containers: true,
      changed_packages: [
        "@personal-os/api-client",
        "@personal-os/client-features",
        "@personal-os/mcp",
        "@personal-os/mobile",
        "@personal-os/web",
      ],
    }),
  ],
  [
    "web app",
    ["apps/web/src/app.tsx"],
    scope({
      node: true,
      browser: true,
      desktop: true,
      containers: true,
      changed_packages: ["@personal-os/mobile", "@personal-os/web"],
    }),
  ],
  [
    "Expo app, which the Mac app packages",
    ["apps/mobile/src/features/shell/shell-frame.tsx"],
    scope({
      node: true,
      browser: true,
      desktop: true,
      changed_packages: ["@personal-os/mobile"],
    }),
  ],
  [
    "API app",
    ["apps/api/src/app.ts"],
    scope({
      node: true,
      browser: true,
      containers: true,
      changed_packages: ["@personal-os/api"],
    }),
  ],
  [
    "MCP app",
    ["apps/mcp/src/server.ts"],
    scope({
      node: true,
      containers: true,
      changed_packages: ["@personal-os/mcp"],
    }),
  ],
  [
    "desktop Rust",
    ["apps/desktop/src-tauri/src/main.rs"],
    scope({ desktop: true, changed_packages: ["@personal-os/desktop"] }),
  ],
  ["container definition", ["Dockerfile"], scope({ node: true, containers: true })],
  [
    "repository contract script",
    ["scripts/check-provider-network-contract.mjs"],
    scope({ repo: true, node: true }),
  ],
  ["lockfile", ["pnpm-lock.yaml"], scope({ full: true, dependencies: true })],
  ["workflow", [".github/workflows/ci.yml"], scope({ full: true })],
  ["classifier", [".github/scripts/ci-scope.mjs"], scope({ full: true })],
  ["unknown top-level path", ["unowned/new.txt"], scope({ full: true })],
  ["empty input", [], scope({ full: true })],
  ["diff error", ["apps/mcp/src/server.ts"], scope({ full: true })],
];

for (const [name, paths, expected] of cases) {
  test(name, () => {
    const options = name === "diff error" ? { diffError: true } : {};
    assert.deepEqual(classifyChanges(paths, options), expected);
  });
}

test("ignores a package folder left behind without a manifest", () => {
  const root = mkdtempSync(resolve(tmpdir(), "ci-scope-stale-"));
  try {
    mkdirSync(resolve(root, "apps/api"), { recursive: true });
    writeFileSync(
      resolve(root, "apps/api/package.json"),
      JSON.stringify({ name: "@personal-os/api" }),
    );
    // A removed package whose ignored node_modules survived in the checkout.
    mkdirSync(resolve(root, "packages/removed/node_modules"), { recursive: true });
    const scope = classifyChanges(["apps/api/src/app.ts"], { root });
    assert.equal(scope.full, false);
    assert.deepEqual(scope.changed_packages, ["@personal-os/api"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects absolute paths and traversal fail closed", () => {
  assert.equal(classifyChanges(["/tmp/file.ts"]).full, true);
  assert.equal(classifyChanges(["apps/web/../api/src/app.ts"]).full, true);
});

function resultsFor(selected) {
  return Object.fromEntries(
    aggregateJobs.map((job) => [job, selected.includes(job) ? "success" : "skipped"]),
  );
}

test("required gate rejects absent, skipped and failed selected jobs", () => {
  for (const candidate of [
    scope({ full: true }),
    scope({ prose_only: true, repo: true }),
    scope({ node: true, repo: true }),
  ]) {
    const selected = expectedJobs(candidate);
    const good = resultsFor(selected);
    assert.equal(requiredGate(good, candidate), true);
    for (const job of selected) {
      const missing = { ...good };
      delete missing[job];
      assert.equal(requiredGate(missing, candidate), false);
      for (const result of ["skipped", "failure", "cancelled", "", null])
        assert.equal(requiredGate({ ...good, [job]: result }, candidate), false);
    }
    assert.equal(requiredGate({ ...good, surprise: "success" }, candidate), false);
  }
  for (const invalid of [
    null,
    scope(),
    scope({ node: true }),
    scope({ full: true, dependencies: true }),
    {},
    [],
    scope({ full: "true" }),
    scope({ prose_only: true }),
    scope({ extra: false }),
    scope({ changed_packages: null }),
  ])
    assert.equal(requiredGate(resultsFor(jobIds), invalid), false);
});

const fixtureCases = [
  ["docs", { full: false, node: false }],
  ["mcp", { full: false, node: true, containers: true }],
  ["web", { full: false, node: true, browser: true, desktop: true }],
  ["database", { full: false, node: true, database: true }],
  ["lockfile", { full: true, dependencies: true }],
  ["unknown", { full: true }],
];

for (const [name, expected] of fixtureCases) {
  test(`CLI classifies the ${name} fixture`, () => {
    const fixture = resolve(scriptDirectory, "fixtures", "ci-scope", `${name}.txt`);
    assert.ok(readFileSync(fixture, "utf8").trim());
    const output = execFileSync(
      process.execPath,
      [resolve(scriptDirectory, "ci-scope.mjs"), "--files", fixture, "--json"],
      { encoding: "utf8" },
    );
    const actual = JSON.parse(output);
    assert.deepEqual(
      Object.fromEntries(Object.keys(expected).map((key) => [key, actual[key]])),
      expected,
    );
  });
}

test("explicit full verification overrides an otherwise omitted scope", () => {
  assert.deepEqual(
    classifyChanges(["docs/example.md"], { forceFull: true }),
    scope({ full: true }),
  );
  assert.deepEqual(
    classifyChanges(["docs/engineering/example.md"], { forceFull: false }),
    scope({ repo: true }),
  );
});

test("CLI honors only the exact full-verification flag", () => {
  const fixture = resolve(scriptDirectory, "fixtures", "ci-scope", "docs.txt");
  for (const value of ["true", "false", "", "TRUE", "ci:full"]) {
    const output = execFileSync(
      process.execPath,
      [resolve(scriptDirectory, "ci-scope.mjs"), "--files", fixture, "--json"],
      { encoding: "utf8", env: { ...process.env, CI_FULL: value } },
    );
    assert.equal(JSON.parse(output).full, value === "true");
  }
});

const fullScopeJobs = ["repository", "lint-and-format", "quality", "browser", "desktop"];

function workflowJobBlocks(workflow) {
  return workflow.split(/(?=^ {2}[a-z][a-z0-9-]*:\r?$)/m);
}

function assertFullScopeJobGates(workflow) {
  const blocks = workflowJobBlocks(workflow);
  for (const job of fullScopeJobs) {
    const block = blocks.find((candidate) => candidate.startsWith(`  ${job}:\n`));
    assert.ok(block, `The ${job} job must exist.`);
    assert.match(
      block,
      new RegExp(
        `^ {4}if: \\$\\{\\{ contains\\(fromJSON\\(needs.changes.outputs.required_jobs \\|\\| '\\[\\]'\\), '${job}'\\) \\}\\}$`,
        "m",
      ),
      `The ${job} job must keep its own full-scope gate.`,
    );
  }
}

test("full opt-in preserves PR events, provenance and all existing job gates", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  assert.match(workflow, /types: \[opened, ready_for_review, reopened, synchronize\]/);
  assert.doesNotMatch(
    workflow,
    /workflow_dispatch|pull_request_target|labeled|issues: write|contents: write/,
  );
  assert.match(
    workflow,
    /CI_FULL: \$\{\{ github.event_name == 'pull_request' && contains\(github.event.pull_request.labels.\*.name, 'ci:full'\) \}\}/,
  );
  assertFullScopeJobGates(workflow);
  assert.match(workflow, /project: \[desktop-chromium, mobile-chromium\]/);
  assert.match(workflow, /os: \[macos-15, windows-latest\]/);
  assert.doesNotMatch(workflow, / {8}with:\n {10}ref:/);
});

test("full opt-in rejects a missing gate even when later jobs retain theirs", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  for (const job of fullScopeJobs) {
    const withoutGate = workflowJobBlocks(workflow)
      .map((block) =>
        block.startsWith(`  ${job}:\n`) ? block.replace(/^ {4}if:.*\r?\n/m, "") : block,
      )
      .join("");
    assert.notEqual(withoutGate, workflow, `The ${job} fixture must remove its own gate.`);
    assert.throws(
      () => assertFullScopeJobGates(withoutGate),
      {
        name: "AssertionError",
      },
      `A later job must not satisfy the missing ${job} gate.`,
    );
  }
});

test("browser shards retain both complete matrices and coverage is merged before conversion", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const blocks = workflowJobBlocks(workflow);
  const quality = blocks.find((block) => block.startsWith("  quality:\n"));
  const tests = blocks.find((block) => block.startsWith("  tests:\n"));
  const build = blocks.find((block) => block.startsWith("  build:\n"));
  const browser = blocks.find((block) => block.startsWith("  browser:\n"));
  const required = blocks.find((block) => block.startsWith("  required:\n"));
  assert.match(quality, /run: pnpm test:coverage:merge\n/);
  assert.match(build, /pnpm audit --prod/);
  // Vitest's own report merge runs after conversion and can credit uncovered
  // branches. No job may use it, weaken thresholds or tolerate a failure.
  for (const job of [quality, tests, build])
    assert.doesNotMatch(job, /merge-reports|reporter=blob|thresholds|continue-on-error/);
  assert.match(tests, /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/);
  assert.match(tests, /run: pnpm test:coverage:shard --shard=\$\{\{ matrix.shard \}\}\/8\n/);
  assert.match(tests, /fail-fast: false/);
  const scripts = JSON.parse(
    readFileSync(resolve(scriptDirectory, "../../package.json"), "utf8"),
  ).scripts;
  assert.equal(scripts["test:coverage"], "vitest run --coverage");
  assert.equal(scripts["test:coverage:shard"], "NOHMI_COVERAGE_MODE=shard vitest run --coverage");
  assert.equal(scripts["test:coverage:merge"], "node scripts/merge-coverage-shards.mjs");
  assert.match(browser, /project: \[desktop-chromium, mobile-chromium\]/);
  assert.match(browser, /shard: \[1, 2\]/);
  assert.match(browser, /--project=\$\{\{ matrix.project \}\} --shard=\$\{\{ matrix.shard \}\}\/2/);

  assert.match(
    browser,
    /name: browser-diagnostics-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}-\$\{\{ matrix.project \}\}-\$\{\{ matrix.shard \}\}/,
  );
  assert.match(browser, /fail-fast: false/);
  assert.doesNotMatch(browser, /continue-on-error/);
  assert.match(required, /- quality\n/);
  assert.match(required, /- browser\n/);
  assert.equal(
    requiredGate({ ...resultsFor(jobIds), browser: "failure" }, scope({ full: true })),
    false,
  );
  assert.equal(
    requiredGate({ ...resultsFor(jobIds), browser: "cancelled" }, scope({ full: true })),
    false,
  );
});

// This inspects our block-style workflow steps, including a leading name/id/uses/run
// in any order. Nested env/with keys and script contents are not step properties.
function workflowSteps(job) {
  return [...job.matchAll(/^ {6}- ([^\n]+)(?:\n(?! {6}- | {2}\S)[^\n]*)*/gm)].map(([block]) => {
    const fields = {};
    for (const line of block.split("\n")) {
      const field = line.match(/^(?: {6}- | {8})([a-z][a-z-]*): (.*)$/);
      if (!field) continue;
      assert.ok(!Object.hasOwn(fields, field[1]), `Duplicate step key: ${field[1]}`);
      fields[field[1]] = field[2];
    }
    return { block, fields };
  });
}

// Node quality is the canonical result. Node tests, Node types and Node build are its
// inputs: it needs all three, so none can fail, be cancelled or go missing without Node
// quality being skipped, which the required gate rejects.
function assertNodeFailureContract(workflow) {
  const jobs = workflowJobBlocks(workflow);
  const job = (id) => jobs.find((block) => block.startsWith(`  ${id}:\n`));
  const [quality, tests, types, build] = ["quality", "tests", "types", "build"].map(job);
  assert.ok(quality && tests && types && build);
  const gate =
    /^ {4}if: \$\{\{ contains\(fromJSON\(needs.changes.outputs.required_jobs \|\| '\[\]'\), 'quality'\) \}\}$/m;
  const sourceSteps = (block, ids) =>
    workflowSteps(block).filter(({ fields }) => ids.includes(fields.id));
  for (const block of [quality, tests, types, build]) {
    // Neither a job nor any step may turn a failure into a successful job result.
    assert.doesNotMatch(block, /continue-on-error/);
    assert.match(block, gate, "Inputs are selected exactly when Node quality is.");
  }
  assert.match(quality, /^ {4}needs: \[changes, tests, types, build\]$/m);
  assert.match(tests, /^ {4}needs: changes$/m);
  assert.match(types, /^ {4}needs: changes$/m);
  assert.match(build, /^ {4}needs: changes$/m);

  const typesSource = sourceSteps(types, ["install", "typecheck"]);
  assert.deepEqual(
    typesSource.map(({ fields }) => [fields.id, fields.run, fields["timeout-minutes"]]),
    [
      ["install", "pnpm install --frozen-lockfile", undefined],
      ["typecheck", "pnpm typecheck", "5"],
    ],
  );
  assert.match(types, /^ {4}timeout-minutes: 10$/m);

  const builtNaming = "node scripts/check-public-brand-contract.mjs --build-output";
  const buildSource = sourceSteps(build, [
    "install",
    "audit",
    "typecheck",
    "build",
    "built-naming",
  ]);
  assert.deepEqual(
    buildSource.map(({ fields }) => [fields.id, fields.run, fields["timeout-minutes"]]),
    [
      ["install", "pnpm install --frozen-lockfile", undefined],
      ["audit", "pnpm audit --prod", undefined],
      ["build", "pnpm build", "10"],
      ["built-naming", builtNaming, undefined],
    ],
  );
  assert.match(build, /^ {4}timeout-minutes: 20$/m);

  const testSource = sourceSteps(tests, ["install", "node"]);
  assert.deepEqual(
    testSource.map(({ fields }) => [fields.id, fields.run, fields["timeout-minutes"]]),
    [
      ["install", "pnpm install --frozen-lockfile", undefined],
      ["node", "pnpm test:coverage:shard --shard=${{ matrix.shard }}/8", "15"],
    ],
  );
  assert.match(tests, /^ {4}timeout-minutes: 20$/m);
  assert.match(tests, /^ {8}shard: \[1, 2, 3, 4, 5, 6, 7, 8\]$/m);
  // A shard that exported nothing must fail rather than leave the merge short.
  const shardUpload = workflowSteps(tests).filter(({ fields }) =>
    fields.uses?.startsWith("actions/upload-artifact@"),
  );
  assert.equal(shardUpload.length, 1);
  assert.match(shardUpload[0].block, /if-no-files-found: error/);
  assert.match(
    shardUpload[0].block,
    /name: coverage-shard-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}-\$\{\{ matrix.shard \}\}/,
  );

  const steps = workflowSteps(quality);
  const source = sourceSteps(quality, ["install", "shards", "node"]);
  assert.deepEqual(
    source.map(({ fields }) => [fields.id, fields.run, fields["timeout-minutes"]]),
    [
      ["install", "pnpm install --frozen-lockfile", undefined],
      ["shards", undefined, undefined],
      ["node", "pnpm test:coverage:merge", "10"],
    ],
  );
  // Only this attempt's shards are merged; the merge itself checks all eight are present.
  assert.match(
    source[1].block,
    /pattern: coverage-shard-\$\{\{ github.run_id \}\}-\$\{\{ github.run_attempt \}\}-\*/,
  );
  assert.match(quality, /^ {4}timeout-minutes: 15$/m);
  const packageJson = JSON.parse(
    readFileSync(resolve(scriptDirectory, "../../package.json"), "utf8"),
  );
  assert.equal(
    packageJson.scripts["check:node"],
    `pnpm typecheck && pnpm test:coverage && pnpm build && ${builtNaming}`,
  );
  for (const { fields } of [...typesSource, ...buildSource, ...testSource, ...source]) {
    // Omitted conditions retain GitHub's default success() blocking semantics.
    assert.equal(fields.if, undefined, `${fields.id} must stop after an earlier failure.`);
  }
  for (const block of [tests, types, build])
    assert.deepEqual(
      workflowSteps(block).filter(({ fields }) => fields.if !== undefined),
      [],
      "Input jobs have no step that runs after a failure.",
    );
  const collector = steps.filter(({ fields }) => fields.id === "coverage");
  const uploads = steps.filter(({ fields }) => fields.uses?.startsWith("actions/upload-artifact@"));
  assert.equal(collector.length, 1);
  assert.equal(uploads.length, 1);
  assert.match(
    collector[0].fields.run,
    /^node \.github\/scripts\/collect-node-coverage\.mjs collect /,
  );
  // Types, audit and builds are reported from the input jobs this job waited for.
  for (const name of ["AUDIT", "BUILD"])
    assert.ok(collector[0].block.includes(`${name}_OUTCOME: \${{ needs.build.result }}`));
  assert.ok(collector[0].block.includes("TYPECHECK_OUTCOME: ${{ needs.types.result }}"));
  assert.ok(collector[0].block.includes("COVERAGE_OUTCOME: ${{ steps.node.outcome }}"));
  assert.ok(collector[0].block.includes("INSTALL_OUTCOME: ${{ steps.install.outcome }}"));
  assert.equal(collector[0].fields.if, "always()");
  assert.equal(
    uploads[0].fields.if,
    "${{ always() && steps.coverage.outputs.artifact_ready == 'true' }}",
  );
  assert.deepEqual(
    steps.filter(({ fields }) => fields.if !== undefined),
    [collector[0], uploads[0]],
    "Only diagnostic collection and upload may run after source failure.",
  );
  assert.ok(steps.indexOf(source.at(-1)) < steps.indexOf(collector[0]));
  assert.ok(steps.indexOf(collector[0]) < steps.indexOf(uploads[0]));
  const required = jobs.find((block) => block.startsWith("  required:\n"));
  assert.ok(required);
  assert.match(required, /^ {6}- quality$/m);
  assert.match(required, /NEEDS_JSON: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(required, /\[name, job\.result\]/);
  assert.match(required, /const lane = needs\.changes\?\.outputs\?\.lane \?\? "";/);
  assert.match(required, /if \(!requiredGate\(results, JSON\.parse\(scope\), lane\)\) \{/);
  assert.match(required, /process\.exit\(1\)/);
}

test("production audit remains blocking while diagnostics retain failed source evidence", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  assertNodeFailureContract(workflow);
  // A collector/upload success never replaces the quality job's actual result.
  for (const outcome of ["failure", "cancelled", "skipped"]) {
    assert.equal(
      requiredGate({ ...resultsFor(jobIds), quality: outcome }, scope({ full: true })),
      false,
      `Source quality ${outcome} must not pass readiness after diagnostic success.`,
    );
  }
});

test("Node failure contract accepts named steps with reordered properties", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const named = workflow.replace(
    /^( {6})- id: (install|audit|typecheck|node|build)\n {8}run: (.+)$/gm,
    "$1- name: Source $2\n        run: $3\n        id: $2",
  );
  assert.notEqual(named, workflow);
  assertNodeFailureContract(named);
});

test("Node failure contract rejects source bypasses and diagnostic masking", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const mutations = [
    [
      "source command",
      (text) => text.replace("run: pnpm audit --prod", "run: pnpm audit --prod || true"),
    ],
    [
      "merge command",
      (text) =>
        text.replace("run: pnpm test:coverage:merge", "run: pnpm test:coverage:merge || true"),
    ],
    ["built naming bypass", (text) => text.replace("--build-output", "--build-output || true")],
    [
      "shard command",
      (text) =>
        text.replace(
          "run: pnpm test:coverage:shard --shard=${{ matrix.shard }}/8",
          "run: pnpm test:coverage:shard --shard=${{ matrix.shard }}/8 --passWithNoTests",
        ),
    ],
    [
      "source order",
      (text) =>
        text
          .replace("id: audit\n        run: pnpm audit", "id: build\n        run: pnpm audit")
          .replace("id: build\n        run: pnpm build", "id: audit\n        run: pnpm build"),
    ],
    [
      "typecheck moved into the build",
      (text) => text.replace("      - id: typecheck\n", "      - id: typecheck-elsewhere\n"),
    ],
    ...["install", "audit", "typecheck", "node", "build"].flatMap((id) => [
      [
        `${id} unconditional`,
        (text) => text.replace(`- id: ${id}\n`, `- id: ${id}\n        if: always()\n`),
      ],
      [
        `${id} ignored failure`,
        (text) => text.replace(`- id: ${id}\n`, `- id: ${id}\n        continue-on-error: true\n`),
      ],
    ]),
    [
      "extra unconditional step",
      (text) =>
        text.replace("- id: coverage-prepare\n", "- id: coverage-prepare\n        if: always()\n"),
    ],
    [
      "collector condition",
      (text) =>
        text.replace(
          "if: always()\n        timeout-minutes: 1",
          "if: success()\n        timeout-minutes: 1",
        ),
    ],
    [
      "upload readiness",
      (text) =>
        text.replace("always() && steps.coverage.outputs.artifact_ready == 'true'", "always()"),
    ],
    ...["quality", "tests", "types", "build"].map((id) => [
      `${id} job ignored failure`,
      (text) => text.replace(`  ${id}:\n`, `  ${id}:\n    continue-on-error: true\n`),
    ]),
    ...[
      ["typecheck", "pnpm typecheck", 5],
      ["build", "pnpm build", 10],
      ["node", "pnpm test:coverage:merge", 10],
    ].map(([id, run, minutes]) => [
      `${id} execution budget`,
      (text) =>
        text.replace(
          `run: ${run}\n        timeout-minutes: ${minutes}`,
          `run: ${run}\n        timeout-minutes: 99`,
        ),
    ]),
    // Node quality must wait for, and so depend on, both of its inputs.
    [
      "merge without the build",
      (text) =>
        text.replace("needs: [changes, tests, types, build]", "needs: [changes, tests, types]"),
    ],
    [
      "merge without the shards",
      (text) =>
        text.replace("needs: [changes, tests, types, build]", "needs: [changes, types, build]"),
    ],
    [
      "merge without the type check",
      (text) =>
        text.replace("needs: [changes, tests, types, build]", "needs: [changes, tests, build]"),
    ],
    [
      "type check diagnostic",
      (text) =>
        text.replace(
          `TYPECHECK_OUTCOME: \${{ needs.types.result }}`,
          `TYPECHECK_OUTCOME: \${{ needs.build.result }}`,
        ),
    ],
    [
      "input selected independently",
      (text) =>
        text.replace(
          "  build:\n    name: Node build\n    needs: changes\n    if: ${{ contains(fromJSON(needs.changes.outputs.required_jobs || '[]'), 'quality') }}",
          "  build:\n    name: Node build\n    needs: changes\n    if: ${{ false }}",
        ),
    ],
    [
      "fewer shards",
      (text) => text.replace("shard: [1, 2, 3, 4, 5, 6, 7, 8]", "shard: [1, 2, 3, 4, 5, 6, 7]"),
    ],
    [
      "tolerated empty shard export",
      (text) =>
        text.replace(
          "/coverage-shards/${{ matrix.shard }}/\n          if-no-files-found: error",
          "/coverage-shards/${{ matrix.shard }}/\n          if-no-files-found: warn",
        ),
    ],
    [
      "shards from another attempt",
      (text) =>
        text.replace(
          "pattern: coverage-shard-${{ github.run_id }}-${{ github.run_attempt }}-*",
          "pattern: coverage-shard-${{ github.run_id }}-*",
        ),
    ],
    [
      "build diagnostic",
      (text) =>
        text.replace(
          `BUILD_OUTCOME: \${{ needs.build.result }}`,
          `BUILD_OUTCOME: \${{ steps.node.outcome }}`,
        ),
    ],
    ["aggregate dependency", (text) => text.replace("      - quality\n", "")],
    ["aggregate result", (text) => text.replace("[name, job.result]", "[name, 'success']")],
    [
      "aggregate rejection",
      (text) => text.replace("if (!requiredGate(results, JSON.parse(scope), lane))", "if (false)"),
    ],
    [
      "aggregate ignores the lane",
      (text) =>
        text.replace(
          "requiredGate(results, JSON.parse(scope), lane)",
          'requiredGate(results, JSON.parse(scope), "merge")',
        ),
    ],
  ];
  for (const [name, mutate] of mutations) {
    const changed = mutate(workflow);
    assert.notEqual(changed, workflow, `${name} must change its fixture.`);
    assert.throws(() => assertNodeFailureContract(changed), { name: "AssertionError" }, name);
  }
});

function gitFixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), "nohmi-scope-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("init");
  git("config", "user.email", "fixture@example.invalid");
  git("config", "user.name", "Fixture");
  const write = (path, text) => {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), text);
  };
  write("docs/engineering/example.md", "Original\n");
  const commit = () => {
    git("add", "-A");
    git("commit", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  const base = commit();
  return { root, git, write, commit, base };
}

test("sparse CI checkouts still classify unseen paths and retain the receipt and Work map inputs", (t) => {
  const f = gitFixture(t);
  const paths = [
    ".github/scripts/ci-scope.mjs",
    ".github/scripts/production-scope.mjs",
    ".github/scripts/source-receipt.mjs",
    ".github/scripts/source-observation.mjs",
    ".github/scripts/read-source-receipt.py",
    ".github/scripts/wait-source-ci.mjs",
    ".github/workflows/ci.yml",
    ".codex/scripts/check-pr-body.sh",
    ".codex/scripts/work_map.py",
  ];
  for (const path of paths) f.write(path, readFileSync(resolve(scriptDirectory, "../..", path)));
  const base = f.commit();
  const feature = "apps/mobile/src/features/tasks/goal-data.ts";
  f.write(feature, "export const example = true;\n");
  const head = f.commit();
  f.write("packages/domain/src/time.ts", "export const shared = true;\n");
  const mixed = f.commit();
  for (const [file, job] of [
    ["ci.yml", "changes"],
    ["pr-metadata.yml", "required"],
  ]) {
    const workflow = readFileSync(resolve(scriptDirectory, "../workflows", file), "utf8");
    const block = workflowJobBlocks(workflow).find((part) => part.startsWith(`  ${job}:\n`));
    assert.match(block, /^ {10}fetch-depth: 0$/m);
    const patterns = block.match(/^ {10}sparse-checkout: \|\n((?: {12}[^\n]+\n)+)/m);
    assert.ok(patterns);
    f.git("sparse-checkout", "set", ...patterns[1].trim().split(/\s+/));
    assert.equal(existsSync(resolve(f.root, feature)), false);
    for (const path of paths) assert.ok(existsSync(resolve(f.root, path)), path);
    assert.deepEqual(
      classifyGitChanges(base, head, { root: f.root }),
      scope({ repo: true, node: true }),
    );
    assert.equal(classifyGitChanges(base, mixed, { root: f.root }).full, true);
    assert.equal(classifyGitChanges(mixed, head, { root: f.root }).full, true);
  }
});

test("Git proof permits only regular prose additions/modifications", (t) => {
  const f = gitFixture(t);
  f.write("docs/engineering/example.md", "Changed\n");
  f.write(".agents/skills/oversight/references/monitoring.md", "Guidance\n");
  const head = f.commit();
  assert.deepEqual(
    classifyGitChanges(f.base, head, { root: f.root }),
    scope({ prose_only: true, repo: true }),
  );
  assert.equal(classifyGitChanges(f.base, head, { root: f.root, forceFull: true }).full, true);
  assert.equal(classifyGitChanges(head, f.base, { root: f.root }).full, true);
  assert.equal(classifyGitChanges(head, head, { root: f.root }).full, true);
});

test("Git proof broadens executable/generated/mixed/unknown paths and special modes", async (t) => {
  const cases = [
    ["script", (f) => f.write(".agents/skills/oversight/scripts/task.py", "print(1)\n")],
    [
      "script Markdown fixture",
      (f) => f.write(".agents/skills/oversight/scripts/fixture.md", "input\n"),
    ],
    [
      "generated dictionary",
      (f) => f.write("docs/engineering/workspace-agent-tools.md", "generated\n"),
    ],
    ["runtime skill", (f) => f.write("apps/web/public/skills/setup/SKILL.md", "runtime\n")],
    ["nonprose docs", (f) => f.write("docs/engineering/data.json", "{}")],
    ["config", (f) => f.write("package.json", "{}")],
    ["unknown", (f) => f.write("other.md", "unknown\n")],
    ["rename", (f) => f.git("mv", "docs/engineering/example.md", "docs/engineering/renamed.md")],
    ["delete", (f) => f.git("rm", "docs/engineering/example.md")],
    ["executable", (f) => chmodSync(resolve(f.root, "docs/engineering/example.md"), 0o755)],
    [
      "symlink",
      (f) => {
        rmSync(resolve(f.root, "docs/engineering/example.md"));
        symlinkSync("../../package.json", resolve(f.root, "docs/engineering/example.md"));
      },
    ],
  ];
  for (const [name, change] of cases)
    await t.test(name, (t) => {
      const f = gitFixture(t);
      change(f);
      f.write("README.md", "prose too\n");
      assert.equal(classifyGitChanges(f.base, f.commit(), { root: f.root }).full, true);
    });
});

test("workflow derives selection and aggregate from one scope contract", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  assert.match(workflow, /--base "\$BASE_SHA" --head "\$HEAD_SHA"/);
  assert.match(workflow, /requiredGate\(results, JSON.parse\(scope\), lane\)/);
  assert.match(workflow, /required_jobs: \$\{\{ steps.scope.outputs.required_jobs \}\}/);
  assertFullScopeJobGates(workflow);
});

test("push or malformed Git identity emits broad scope and selected outputs", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "nohmi-output-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const outputFile = resolve(root, "outputs");
  const output = execFileSync(
    process.execPath,
    [
      resolve(scriptDirectory, "ci-scope.mjs"),
      "--base",
      "",
      "--head",
      "",
      "--json",
      "--github-output",
      outputFile,
    ],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(output), scope({ full: true }));
  assert.ok(readFileSync(outputFile, "utf8").includes(`required_jobs=${JSON.stringify(jobIds)}`));
});

function pushFixture(t) {
  const f = gitFixture(t);
  f.write(".github/scripts/ci-scope.mjs", readFileSync(resolve(scriptDirectory, "ci-scope.mjs")));
  const before = f.commit();
  f.write("README.md", "First prose commit\n");
  f.commit();
  f.write("docs/engineering/example.md", "Second prose commit\n");
  const after = f.commit();
  const eventPath = resolve(f.root, "push-event.json");
  const event = {
    before,
    after,
    ref: "refs/heads/main",
    repository: { id: 123, full_name: "owner/repo" },
    head_commit: { id: after },
    created: false,
    deleted: false,
    forced: false,
  };
  const context = {
    eventName: "push",
    repository: "owner/repo",
    repositoryId: "123",
    ref: event.ref,
    sha: after,
    workspace: f.root,
  };
  const env = {
    ...process.env,
    CI_FULL: "false",
    GITHUB_EVENT_NAME: "push",
    GITHUB_EVENT_PATH: eventPath,
    GITHUB_REPOSITORY: context.repository,
    GITHUB_REPOSITORY_ID: context.repositoryId,
    GITHUB_REF: context.ref,
    GITHUB_SHA: after,
    GITHUB_WORKSPACE: f.root,
  };
  writeFileSync(eventPath, JSON.stringify(event));
  return { ...f, before, after, event, context, env, eventPath };
}

function pushCli(f, args = [], env = f.env) {
  const result = spawnSync(
    process.execPath,
    [
      realpathSync(resolve(f.root, ".github/scripts/ci-scope.mjs")),
      "--github-push",
      "--json",
      ...args,
    ],
    { encoding: "utf8", env, timeout: 5000 },
  );
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result;
}

test("authenticated push CLI narrows the entire committed prose range", (t) => {
  const f = pushFixture(t);
  assert.deepEqual(JSON.parse(pushCli(f).stdout), scope({ prose_only: true, repo: true }));
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const run = workflow
    .match(/ {6}- id: scope[\s\S]*? {8}run: \|\n([\s\S]*?)(?=\n {6}- name: Record source event)/)[1]
    .split("\n")
    .map((line) => line.replace(/^ {10}/, ""))
    .join("\n");
  for (const eventName of ["push", "pull_request"]) {
    const outputFile = resolve(f.root, `${eventName}-output`);
    const result = execFileSync("bash", ["-e", "-c", run], {
      cwd: f.root,
      encoding: "utf8",
      env: {
        ...f.env,
        EVENT_NAME: eventName,
        GITHUB_EVENT_NAME: eventName,
        // A push must use the actual event file, not these empty PR fields.
        BASE_SHA: eventName === "push" ? "" : f.before,
        HEAD_SHA: eventName === "push" ? "" : f.after,
        RUNNER_TEMP: f.root,
        GITHUB_OUTPUT: outputFile,
        GITHUB_STEP_SUMMARY: resolve(f.root, "summary"),
      },
    });
    assert.deepEqual(JSON.parse(result), scope({ prose_only: true, repo: true }));
    assert.ok(readFileSync(outputFile, "utf8").includes('required_jobs=["changes","repository"]'));
  }
});

test("push identity rejects unverified event, repository, ref and checkout bindings", (t) => {
  const f = pushFixture(t);
  const classify = (event = f.event, context = f.context, options = {}) =>
    classifyPushChanges(event, context, { root: f.root, ...options });
  assert.equal(classify().prose_only, true);
  const events = [
    null,
    [],
    {},
    { ...f.event, repository: undefined },
    { ...f.event, repository: { ...f.event.repository, full_name: "other/repo" } },
    { ...f.event, repository: { ...f.event.repository, id: 124 } },
    { ...f.event, repository: { ...f.event.repository, id: "123" } },
    { ...f.event, repository: { ...f.event.repository, id: 0 } },
    { ...f.event, ref: "refs/heads/other" },
    { ...f.event, head_commit: null },
    { ...f.event, head_commit: { id: f.before } },
    ...["created", "deleted", "forced"].flatMap((key) =>
      [true, undefined, null, "false"].map((value) => ({ ...f.event, [key]: value })),
    ),
    ...["before", "after"].flatMap((key) =>
      [undefined, null, 123, "", "0".repeat(40), "f".repeat(39), "--all"].map((value) => ({
        ...f.event,
        [key]: value,
      })),
    ),
  ];
  for (const event of events) assert.equal(classify(event).full, true, JSON.stringify(event));
  for (const context of [
    null,
    {},
    { ...f.context, eventName: "pull_request" },
    { ...f.context, eventName: "workflow_dispatch" },
    { ...f.context, repository: "other/repo" },
    { ...f.context, repositoryId: "00123" },
    { ...f.context, repositoryId: 123 },
    { ...f.context, ref: "refs/heads/other" },
    { ...f.context, sha: f.before },
    { ...f.context, workspace: undefined },
    { ...f.context, workspace: tmpdir() },
  ])
    assert.equal(classify(f.event, context).full, true, JSON.stringify(context));
  assert.equal(
    classify({ ...f.event, ref: "refs/tags/v1" }, { ...f.context, ref: "refs/tags/v1" }).full,
    true,
  );
  assert.equal(classify(f.event, f.context, { forceFull: true }).full, true);
  assert.equal(
    classify(
      { ...f.event, after: f.before, head_commit: { id: f.before } },
      { ...f.context, sha: f.before },
    ).full,
    true,
    "Event and context agree but actual HEAD differs",
  );
});

test("push classification includes earlier runtime changes and fails full on uncertain history", (t) => {
  const f = pushFixture(t);
  f.write("apps/web/src/example.ts", "export const changed = true;\n");
  f.commit();
  f.write("README.md", "Only the final commit is prose\n");
  const after = f.commit();
  const event = { ...f.event, after, head_commit: { id: after } };
  const context = { ...f.context, sha: after };
  assert.equal(classifyPushChanges(event, context, { root: f.root }).full, true);
  assert.equal(
    classifyGitChanges(f.git("rev-parse", "HEAD~1"), after, { root: f.root }).prose_only,
    true,
    "A HEAD~1 shortcut would omit the earlier runtime change",
  );
  assert.equal(
    classifyPushChanges({ ...event, before: "f".repeat(40) }, context, { root: f.root }).full,
    true,
    "Missing history must not fall back to a guessed parent",
  );
  f.git("checkout", "-b", "diverged", f.before);
  f.write("README.md", "Diverged prose\n");
  const diverged = f.commit();
  f.git("checkout", f.after);
  assert.equal(
    classifyPushChanges({ ...f.event, before: diverged }, f.context, { root: f.root }).full,
    true,
    "A nonancestor push stays full even if a caller clears the forced flag",
  );
});

test("push CLI fails full for unreadable, malformed, oversized and conflicting inputs", (t) => {
  const f = pushFixture(t);
  assert.equal(JSON.parse(pushCli(f, [], { ...f.env, GITHUB_EVENT_PATH: "" }).stdout).full, true);
  assert.equal(JSON.parse(pushCli(f, [], { ...f.env, CI_FULL: "true" }).stdout).full, true);
  assert.equal(JSON.parse(pushCli(f, ["--base", f.before, "--head", f.after]).stdout).full, true);
  writeFileSync(f.eventPath, '{"private-marker":');
  const malformed = pushCli(f);
  assert.equal(JSON.parse(malformed.stdout).full, true);
  assert.doesNotMatch(malformed.stderr, /private-marker/);
  writeFileSync(f.eventPath, `${JSON.stringify(f.event)}${" ".repeat(1024 * 1024)}`);
  assert.equal(JSON.parse(pushCli(f).stdout).full, true);
  assert.equal(
    JSON.parse(pushCli(f, [], { ...f.env, GITHUB_EVENT_PATH: f.root }).stdout).full,
    true,
  );
  if (process.platform !== "win32") {
    rmSync(f.eventPath);
    execFileSync("mkfifo", [f.eventPath]);
    assert.equal(JSON.parse(pushCli(f).stdout).full, true, "Special file must not block opening");
  }
});

test("readiness full-source inventory matches workflow names and both complete matrices", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const names = [];
  for (const block of workflowJobBlocks(workflow)) {
    const match = block.match(/^ {4}name: (.+)$/m);
    if (!match) continue;
    // Node tests and Node build are inputs that Node quality needs; the readiness
    // inventory names the canonical job that cannot succeed without them.
    // The gate reports the protected context, which the evaluator tracks separately.
    if (/^ {2}gate:\n/.test(block)) {
      assert.equal(match[1], "CI required");
      continue;
    }
    if (/^ {2}(tests|types|build):\n/.test(block)) {
      assert.match(workflow, /^ {4}needs: \[changes, tests, types, build\]$/m);
      continue;
    }
    // The web release candidate is an input of Browser acceptance, which needs it, and the
    // unsigned macOS package is reported but not yet a required context.
    if (/^ {2}web-release:\n/.test(block)) {
      assert.match(workflow, /^ {2}browser:\n(?: {4}.*\n)*? {4}needs: \[changes, web-release\]$/m);
      continue;
    }
    if (block.startsWith("  focused:\n")) {
      assert.equal(match[1], "Feature tests and types");
      assert.match(block, /run: node .github\/scripts\/verify-feature.mjs/);
      continue;
    }
    if (/^ {2}desktop-package:\n/.test(block)) {
      assert.doesNotMatch(workflow, /^ {6}- desktop-package$/m);
      // Until it is required it must not fail the run, because production needs a successful one.
      assert.match(block, /^ {4}continue-on-error: true$/m);
      continue;
    }
    if (block.startsWith("  browser:\n")) {
      for (const project of ["desktop-chromium", "mobile-chromium"])
        for (const shard of [1, 2])
          names.push(
            match[1]
              .replace(/\$\{\{ matrix\.project \}\}/u, project)
              .replace(/\$\{\{ matrix\.shard \}\}/u, shard),
          );
    } else if (block.startsWith("  desktop:\n")) {
      for (const os of ["macos-15", "windows-latest"])
        names.push(match[1].replace(/\$\{\{ matrix\.os \}\}/u, os));
    } else names.push(match[1]);
  }
  const root = resolve(scriptDirectory, "../..");
  const inventory = JSON.parse(
    execFileSync(
      "python3",
      [
        "-c",
        "import sys,json;sys.path.insert(0,'.agents/skills/ship-it/scripts');from evaluate_readiness import FULL_SOURCE_JOBS;print(json.dumps(FULL_SOURCE_JOBS))",
      ],
      { cwd: root, encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
    ),
  );
  assert.deepEqual(inventory.sort(), names.sort());
});

test("only a draft without the full opt-in defers the acceptance matrices", () => {
  const full = scope({ full: true });
  const prose = scope({ prose_only: true, repo: true });
  assert.deepEqual(deferredDraftJobs, ["browser", "desktop"]);
  assert.equal(sourceLane(full, { draft: true }), "fast");
  assert.equal(sourceLane(full, { draft: true, forceFull: true }), "full");
  assert.equal(sourceLane(full, { draft: false }), "full");
  assert.equal(sourceLane(full), "full");
  // Only the exact boolean selects the fast lane.
  for (const draft of ["true", 1, null, undefined])
    assert.equal(sourceLane(full, { draft }), "full");
  // Prose-only scope selects neither matrix, so a draft has nothing to defer.
  assert.equal(sourceLane(prose, { draft: true }), "full");
  assert.equal(sourceLane({ ...full, repo: true }, { draft: true }), "full");
  assert.deepEqual(
    laneJobs(full, "fast"),
    jobIds.filter((job) => !["browser", "desktop"].includes(job)),
  );
  assert.deepEqual(laneJobs(full, "full"), jobIds);
  assert.deepEqual(laneJobs(prose, "fast"), ["changes", "repository"]);
  assert.equal(laneJobs({ ...full, repo: true }, "fast"), null);
});

test("a fast-lane selection can never satisfy the required gate", () => {
  const full = scope({ full: true });
  const fast = laneJobs(full, "fast");
  // The canonical scope is unchanged, so the deferred matrices remain required.
  assert.deepEqual(expectedJobs(full), jobIds);
  assert.equal(requiredGate(resultsFor(fast), full), false);
});

test("a ready pull request defers the acceptance matrices to the push to main", () => {
  const full = scope({ full: true });
  const prose = scope({ prose_only: true, repo: true });
  assert.deepEqual(deferredMergeJobs, ["browser", "desktop"]);
  assert.equal(sourceLane(full, { pullRequest: true }), "merge");
  assert.equal(sourceLane(full, { pullRequest: true, forceFull: true }), "full");
  // A draft keeps the fast lane, which never reports Source verification.
  assert.equal(sourceLane(full, { pullRequest: true, draft: true }), "fast");
  // Pushes, schedules and anything but the exact boolean take the full lane.
  for (const pullRequest of [false, "true", 1, null, undefined])
    assert.equal(sourceLane(full, { pullRequest }), "full");
  // Prose-only scope selects neither matrix, so nothing is deferred.
  assert.equal(sourceLane(prose, { pullRequest: true }), "full");
  assert.deepEqual(laneJobs(full, "merge"), laneJobs(full, "fast"));
});

test("the merge lane satisfies the gate only with its own selection", () => {
  const full = scope({ full: true });
  const merge = laneJobs(full, "merge");
  assert.equal(requiredGate(resultsFor(merge), full, "merge"), true);
  // The full lane, used on main, still requires both matrices.
  assert.equal(requiredGate(resultsFor(merge), full, "full"), false);
  assert.equal(requiredGate(resultsFor(merge), full), false);
  // A merge-lane run must still pass everything it selected.
  for (const job of merge)
    if (job !== "changes")
      assert.equal(requiredGate({ ...resultsFor(merge), [job]: "failure" }, full, "merge"), false);
  // A deferred matrix that ran anyway must not have failed.
  assert.equal(requiredGate({ ...resultsFor(merge), browser: "failure" }, full, "merge"), false);
  for (const lane of ["fast", "", "other", null])
    assert.equal(requiredGate(resultsFor(jobIds), full, lane), false);
});

test("a merge-lane observation names exactly the jobs that lane ran", () => {
  const full = scope({ full: true });
  assert.deepEqual(selectedJobNames(full, "merge"), [
    "Classify changes",
    "Repository contracts",
    "Lint and format",
    "Node quality",
    "Source verification",
  ]);
  assert.equal(selectedJobNames(full).length, 11);
  assert.throws(() => selectedJobNames(scope({ repo: true }), "merge"));
});

test("CLI selects the merge lane only for a ready pull request", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "nohmi-merge-lane-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const emit = (env, name) => {
    const outputFile = resolve(root, name);
    execFileSync(
      process.execPath,
      [
        resolve(scriptDirectory, "ci-scope.mjs"),
        "--base",
        "",
        "--head",
        "",
        "--github-output",
        outputFile,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, CI_FULL: "", CI_DRAFT: "", CI_PULL_REQUEST: "", ...env },
      },
    );
    return readFileSync(outputFile, "utf8");
  };
  const merge = emit({ CI_PULL_REQUEST: "true" }, "merge");
  assert.ok(merge.includes("lane=merge\n"));
  assert.ok(
    merge.includes(`required_jobs=${JSON.stringify(laneJobs(scope({ full: true }), "merge"))}\n`),
  );
  assert.ok(emit({ CI_PULL_REQUEST: "true", CI_DRAFT: "true" }, "draft").includes("lane=fast\n"));
  assert.ok(emit({ CI_PULL_REQUEST: "true", CI_FULL: "true" }, "label").includes("lane=full\n"));
  assert.ok(emit({ CI_PULL_REQUEST: "false" }, "push").includes("lane=full\n"));
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  assert.match(workflow, /CI_PULL_REQUEST: \$\{\{ github.event_name == 'pull_request' \}\}/);
});

test("CLI emits the lane and its selection from the exact draft flag", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "nohmi-lane-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const emit = (env) => {
    const outputFile = resolve(root, `out-${Object.values(env).join("-")}`);
    execFileSync(
      process.execPath,
      [
        resolve(scriptDirectory, "ci-scope.mjs"),
        "--base",
        "",
        "--head",
        "",
        "--github-output",
        outputFile,
      ],
      { encoding: "utf8", env: { ...process.env, CI_FULL: "", CI_DRAFT: "", ...env } },
    );
    return readFileSync(outputFile, "utf8");
  };
  const fastJobs = JSON.stringify(jobIds.filter((job) => !deferredDraftJobs.includes(job)));
  const fast = emit({ CI_DRAFT: "true" });
  assert.ok(fast.includes("lane=fast\n"));
  assert.ok(fast.includes(`required_jobs=${fastJobs}\n`));
  // The receipt-bound scope stays canonical in either lane.
  assert.ok(fast.includes(`scope_json=${JSON.stringify(scope({ full: true }))}\n`));
  for (const env of [
    { CI_DRAFT: "false" },
    { CI_DRAFT: "TRUE" },
    { CI_DRAFT: "" },
    { CI_DRAFT: "true", CI_FULL: "true" },
  ]) {
    const output = emit(env);
    assert.ok(output.includes("lane=full\n"));
    assert.ok(output.includes(`required_jobs=${JSON.stringify(jobIds)}\n`));
  }
});

test("workflow defers draft matrices in the classifier and keeps read-only permissions", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  const blocks = workflowJobBlocks(workflow);
  const block = (job) => blocks.find((candidate) => candidate.startsWith(`  ${job}:\n`));
  assert.match(
    block("changes"),
    /CI_DRAFT: \$\{\{ github.event_name == 'pull_request' && github.event.pull_request.draft == true \}\}/,
  );
  assert.match(block("changes"), /lane: \$\{\{ steps.scope.outputs.lane \}\}/);
  // Selection stays in the tested classifier; no job grows its own draft condition.
  for (const job of fullScopeJobs) assert.doesNotMatch(block(job), /draft/);
  const required = block("required");
  // A failed classification has no lane and must still report a failing aggregate.
  assert.match(
    required,
    /^ {4}if: \$\{\{ !cancelled\(\) && needs.changes.outputs.lane != 'fast' \}\}$/m,
  );
  // No job can start workflows or write anything; the workflow default is read-only.
  assert.doesNotMatch(workflow, /actions: write|statuses: write|checks: write/);
  assert.match(workflow, /^permissions:\n {2}contents: read\n\nconcurrency:/m);
});

test("Git selects a complete feature gate including its task checklist", (t) => {
  const f = gitFixture(t);
  f.write("docs/issues/delivery.md", "- [x] Verify");
  const docs = f.commit();
  assert.equal(classifyGitChanges(f.base, docs, { root: f.root }).prose_only, true);
  f.write("apps/mobile/src/features/tasks/task-row.tsx", "export const row=1;");
  const head = f.commit();
  const selected = classifyGitChanges(f.base, head, { root: f.root });
  assert.deepEqual(selected, scope({ repo: true, node: true }));
  assert.deepEqual(expectedJobs(selected), ["changes", "repository", "lint-and-format", "focused"]);
  assert.deepEqual(selectedJobNames(selected), [
    "Classify changes",
    "Repository contracts",
    "Lint and format",
    "Feature tests and types",
    "Source verification",
  ]);
  assert.equal(classifyGitChanges(f.base, head, { root: f.root, forceFull: true }).full, true);
  f.write("packages/database/src/schema.ts", "export {}");
  assert.equal(classifyGitChanges(f.base, f.commit(), { root: f.root }).full, true);
});

test("focused tests follow directories, API integration owners and dependent clients", () => {
  assert.deepEqual(
    featurePlan([
      "apps/web/src/features/calendar/event.tsx",
      "apps/api/src/tasks/workspace-service.ts",
      "docs/issues/today/01.md",
    ]),
    {
      packages: ["api", "mobile", "web"],
      filters: [
        "apps/api/src/tasks/sharing-service.integration.test.ts",
        "apps/api/src/tasks/workspace-service.integration.test.ts",
        "apps/web/src/features/calendar/",
      ],
    },
  );
  for (const path of [
    "apps/mobile/src/features/auth/login.tsx",
    "apps/web/src/features/tasks/access.ts",
    "apps/api/src/tasks/sharing-access.ts",
    "apps/api/src/task-new.ts",
    "apps/api/src/tasks/service.ts",
    "apps/api/src/tasks/project-service.ts",
    "apps/api/src/finance/service.ts",
    "apps/api/src/config.ts",
    "apps/api/src/task-migration.ts",
    "apps/mobile/src/features/tasks/../auth/login.ts",
    "apps/mobile/src/features/today/new.ts",
    "apps/web/src/features/calendar/secret.ts",
    ".github/workflows/ci.yml",
    "packages/database/src/schema.ts",
    "deploy/mac-mini/continuous.mjs",
    "apps/mobile/src/features/unknown/data.ts",
  ])
    assert.equal(featurePlan([path]), null, path);
});

test("a deployment cannot inherit an unverified push or ignore a failed regression run", () => {
  const previous = "a".repeat(40);
  const pass = { head_sha: previous, status: "completed", conclusion: "success" };
  const fail = { ...pass, conclusion: "failure" };
  assert.equal(needsFull(previous, [pass], []), false);
  assert.equal(needsFull(previous, [pass], [pass, fail]), false);
  assert.equal(needsFull(previous, [pass], [{ status: "in_progress" }, fail]), true);
  assert.equal(needsFull(previous, [pass], [fail]), true);
  assert.equal(needsFull(previous, [fail], []), true);
  assert.equal(needsFull(previous, [{ ...pass, status: "in_progress" }], []), true);
  assert.equal(needsFull(previous, [], []), true);
  assert.equal(needsFull(previous, [pass], null), true);
});

test("the scheduled suite is full and isolated from exact-main deployment", () => {
  const workflow = readFileSync(resolve(scriptDirectory, "../workflows/ci.yml"), "utf8");
  assert.match(workflow, /schedule:\n {4}- cron:/);
  assert.match(workflow, /if \[\[ "\$EVENT_NAME" == schedule .*\n\s+export CI_FULL=true/);
  assert.match(workflow, /group: ci-\$\{\{ github.event_name \}\}/);
  assert.match(workflow, /run: node .github\/scripts\/production-scope.mjs/);
  const focus = workflowJobBlocks(workflow).find((block) => block.startsWith("  focused:\n"));
  assert.match(focus, /run: node .github\/scripts\/verify-feature.mjs/);
  assert.match(
    focus,
    /if: github.event_name == 'push'\n\s+run: \|\n\s+pnpm --filter @personal-os\/api build/,
  );
  assert.match(focus, /node deploy\/check-static-output.mjs/);
  assert.doesNotMatch(focus, /continue-on-error|passWithNoTests/);
  assert.match(workflow, /^ {6}- focused$/m);
});
