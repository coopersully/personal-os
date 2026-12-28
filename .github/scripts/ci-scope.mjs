import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  constants,
  existsSync,
  fstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const scopeKeys = [
  "prose_only",
  "full",
  "repo",
  "node",
  "database",
  "browser",
  "desktop",
  "containers",
  "dependencies",
];

function emptyScope() {
  return Object.fromEntries([...scopeKeys.map((key) => [key, false]), ["changed_packages", []]]);
}

function fullScope(overrides = {}) {
  return { ...emptyScope(), full: true, ...overrides };
}

function workspacePackages(repository = repositoryRoot) {
  const packages = [];
  for (const root of ["apps", "packages"]) {
    const rootPath = resolve(repository, root);
    for (const entry of readdirSync(rootPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const relativeDirectory = `${root}/${entry.name}`;
      const manifestPath = resolve(repository, relativeDirectory, "package.json");
      // A removed package can leave an ignored folder (node_modules) behind in a checkout; it is
      // not a workspace package and must not turn every change into a full run.
      if (!existsSync(manifestPath)) continue;
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      packages.push({
        dependencies: new Set(
          Object.keys({
            ...manifest.dependencies,
            ...manifest.devDependencies,
            ...manifest.optionalDependencies,
            ...manifest.peerDependencies,
          }).filter((name) => name.startsWith("@personal-os/")),
        ),
        directory: relativeDirectory,
        name: manifest.name,
      });
    }
  }
  return packages;
}

function expandDependents(changedNames, packages) {
  const expanded = new Set(changedNames);
  let changed = true;
  while (changed) {
    changed = false;
    for (const workspacePackage of packages) {
      if (expanded.has(workspacePackage.name)) continue;
      if ([...workspacePackage.dependencies].some((dependency) => expanded.has(dependency))) {
        expanded.add(workspacePackage.name);
        changed = true;
      }
    }
  }
  return expanded;
}

function safePath(path) {
  if (typeof path !== "string" || path.length === 0 || isAbsolute(path)) return false;
  const parts = path.split("/");
  return (
    !parts.includes("..") &&
    !parts.includes("") &&
    !path.includes("\\") &&
    [...path].every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127) &&
    !parts.includes(".")
  );
}

// Narrow allowlist: repository prose only. Published skills (apps/web/public),
// generated tool dictionaries, fixtures, scripts and other extensions are inputs.
export function isDocumentation(path) {
  return (
    ["README.md", "AGENTS.md", "CONTRIBUTING.md"].includes(path) ||
    (/^docs\/(?:engineering|architecture|design|product|issues)\/.*\.md$/u.test(path) &&
      path !== "docs/engineering/workspace-agent-tools.md") ||
    /^\.agents\/skills\/[^/]+\/(?:SKILL\.md|references\/[^/]+\.md)$/u.test(path)
  );
}

// Only reviewed feature roots have a focused test contract. New roots, shared
// infrastructure and sensitive operations retain all checks by default.
const apiTests = new Map([
  [
    "tasks/workspace-service",
    ["tasks/workspace-service.integration", "tasks/sharing-service.integration"],
  ],
  ["goals/service", ["goals/service.integration"]],
  ["today/ritual-service", ["today/ritual-service.integration"]],
  ["today/glance-service", ["today/glance-service", "today/glance.integration"]],
  ["today/glance-wiring", ["today/glance-wiring", "today/glance.integration"]],
  ["calendar/today", ["calendar/today"]],
  ["calendar/today-service", ["calendar/today-service"]],
  ["today/daily-brief-service", ["today/daily-brief-service"]],
]);

export function featurePlan(paths) {
  const packages = new Set();
  const filters = new Set();
  for (const path of paths) {
    if (!safePath(path)) return null;
    if (isDocumentation(path)) continue;
    if (
      /(?:auth|access|permission|security|token|secret|encrypt|payment|finance|migration|sharing|credential|provider-effect)/i.test(
        path,
      )
    )
      return null;
    const ui = path.match(
      /^apps\/(mobile|web)\/src\/features\/(briefing|calendar|decisions|goals|knowledge|links|mail|manager|notifications|rituals|search|shell|tasks|today|tracking|reviews|workspace-search)\/[a-zA-Z0-9_./-]+\.(?:tsx?|css)$/u,
    );
    if (ui) {
      const mobileOnly = [
        "briefing",
        "decisions",
        "goals",
        "links",
        "manager",
        "rituals",
        "search",
        "shell",
      ];
      const webOnly = ["today", "tracking", "reviews", "workspace-search"];
      if ((ui[1] === "web" ? mobileOnly : webOnly).includes(ui[2])) return null;
      packages.add(ui[1]);
      filters.add(`apps/${ui[1]}/src/features/${ui[2]}/`);
      continue;
    }
    const api = path.match(
      /^apps\/api\/src\/([a-z-]+\/[a-z-]+)(?:\.integration)?(?:\.test)?\.ts$/u,
    );
    const tests = api && apiTests.get(api[1]);
    if (!tests) return null;
    packages.add("api");
    for (const test of tests) filters.add(`apps/api/src/${test}.test.ts`);
    if (path.endsWith(".test.ts")) filters.add(path);
  }
  if (!packages.size || filters.size > 12) return null;
  // Expo web consumes web components and both clients share the API contract.
  if (packages.has("web")) packages.add("mobile");
  return { packages: [...packages].sort(), filters: [...filters].sort() };
}

// A path list is iteration advice, never proof of prose-only final acceptance.
// Use both Git modes and the entire diff; --no-renames exposes every old path.
export function classifyGitChanges(base, head, options = {}) {
  if (![base, head].every((sha) => typeof sha === "string" && /^[a-f0-9]{40}$/u.test(sha)))
    return fullScope();
  try {
    const git = (...args) =>
      execFileSync("git", args, {
        cwd: options.root ?? repositoryRoot,
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
      });
    git("merge-base", "--is-ancestor", base, head);
    const raw = git("diff", "--raw", "--no-abbrev", "--no-renames", "-z", base, head, "--");
    const parts = raw.split("\0");
    if (parts.pop() !== "" || !parts.length || parts.length % 2) return fullScope();
    const paths = [];
    for (let i = 0; i < parts.length; i += 2) {
      const match = parts[i].match(/^:(\d{6}) (\d{6}) [a-f0-9]{40} [a-f0-9]{40} ([AM])$/u);
      if (
        match?.[2] !== "100644" ||
        match[1] !== (match[3] === "A" ? "000000" : "100644") ||
        !safePath(parts[i + 1])
      )
        return fullScope();
      paths.push(parts[i + 1]);
    }
    if (options.forceFull) return fullScope();
    if (paths.every(isDocumentation)) return { ...emptyScope(), prose_only: true, repo: true };
    if (featurePlan(paths)) return { ...emptyScope(), repo: true, node: true };
    return fullScope();
  } catch {
    return fullScope();
  }
}

export function classifyPushChanges(event, context, options = {}) {
  const sha = (value) =>
    typeof value === "string" && /^[a-f0-9]{40}$/u.test(value) && !/^0+$/u.test(value);
  if (
    options.forceFull ||
    !event ||
    typeof event !== "object" ||
    Array.isArray(event) ||
    context?.eventName !== "push" ||
    !/^[\w.-]+\/[\w.-]+$/u.test(context.repository ?? "") ||
    event.repository?.full_name !== context.repository ||
    !Number.isSafeInteger(event.repository?.id) ||
    event.repository.id <= 0 ||
    String(event.repository.id) !== context.repositoryId ||
    typeof context.ref !== "string" ||
    !/^refs\/heads\/.+$/u.test(context.ref) ||
    event.ref !== context.ref ||
    event.created !== false ||
    event.deleted !== false ||
    event.forced !== false ||
    !sha(event.before) ||
    !sha(event.after) ||
    event.after !== context.sha ||
    event.head_commit?.id !== event.after
  )
    return fullScope();
  try {
    const root = options.root ?? repositoryRoot;
    if (realpathSync(root) !== realpathSync(context.workspace)) return fullScope();
    const checkedOut = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      timeout: 15000,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    if (checkedOut !== event.after) return fullScope();
    return classifyGitChanges(event.before, event.after, options);
  } catch {
    return fullScope();
  }
}

function classifyGitHubPush(options) {
  let descriptor;
  try {
    // The GitHub-generated payload is data, never shell input. Bound even a
    // special or oversized local file before parsing; uncertain input stays full.
    descriptor = openSync(process.env.GITHUB_EVENT_PATH, constants.O_RDONLY | constants.O_NONBLOCK);
    const file = fstatSync(descriptor);
    const limit = 1024 * 1024;
    if (!file.isFile() || file.size > limit) return fullScope();
    const bytes = Buffer.alloc(limit + 1);
    const length = readSync(descriptor, bytes, 0, bytes.length, 0);
    if (length > limit || length !== file.size) return fullScope();
    return classifyPushChanges(
      JSON.parse(bytes.subarray(0, length).toString("utf8")),
      {
        eventName: process.env.GITHUB_EVENT_NAME,
        repository: process.env.GITHUB_REPOSITORY,
        repositoryId: process.env.GITHUB_REPOSITORY_ID,
        ref: process.env.GITHUB_REF,
        sha: process.env.GITHUB_SHA,
        workspace: process.env.GITHUB_WORKSPACE,
      },
      options,
    );
  } catch {
    // JSON errors can contain commit-message/payload excerpts. Do not log them.
    return fullScope();
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

export function classifyChanges(paths, options = {}) {
  if (options.forceFull === true) return fullScope();
  if (options.diffError || !Array.isArray(paths) || paths.length === 0) return fullScope();
  if (paths.some((path) => !safePath(path))) return fullScope();

  const result = emptyScope();
  let packages;
  try {
    packages = workspacePackages(options.root ?? repositoryRoot);
  } catch {
    return fullScope();
  }
  const directlyChangedPackages = new Set();

  for (const path of paths) {
    if (isDocumentation(path)) {
      result.repo = true;
      continue;
    }

    if (path === "pnpm-lock.yaml" || path === "pnpm-workspace.yaml" || path === "package.json") {
      result.full = true;
      result.dependencies = true;
      continue;
    }

    if (path.endsWith("/package.json")) {
      result.full = true;
      result.dependencies = true;
      continue;
    }

    if (path.startsWith(".github/")) {
      result.full = true;
      continue;
    }

    if (path === "Dockerfile" || path === "compose.yaml" || path === "compose.yml") {
      result.node = true;
      result.containers = true;
      continue;
    }

    if (path.startsWith("e2e/")) {
      result.node = true;
      result.browser = true;
      continue;
    }

    if (path.startsWith(".codex/")) {
      result.repo = true;
      continue;
    }

    if (path.startsWith("scripts/")) {
      result.repo = true;
      result.node = true;
      continue;
    }

    const workspacePackage = packages.find(
      ({ directory }) => path === directory || path.startsWith(`${directory}/`),
    );
    if (workspacePackage) {
      directlyChangedPackages.add(workspacePackage.name);
      continue;
    }

    if (
      path === "biome.json" ||
      path === "playwright.config.ts" ||
      path === "vitest.config.ts" ||
      path.startsWith("tsconfig")
    ) {
      result.full = true;
      continue;
    }

    result.full = true;
  }

  if (directlyChangedPackages.size > 0) {
    const expanded = expandDependents(directlyChangedPackages, packages);
    result.changed_packages = [...expanded].sort();
    result.node = [...expanded].some((name) => name !== "@personal-os/desktop");
    result.database = directlyChangedPackages.has("@personal-os/database");
    // Browser acceptance runs on the Expo web export (apps/mobile) against the real API.
    result.browser = ["@personal-os/api", "@personal-os/web", "@personal-os/mobile"].some((name) =>
      expanded.has(name),
    );
    // The Mac app packages the Expo web export (apps/mobile), which also bundles the web host.
    result.desktop =
      directlyChangedPackages.has("@personal-os/desktop") ||
      expanded.has("@personal-os/web") ||
      expanded.has("@personal-os/mobile");
    result.containers = ["@personal-os/api", "@personal-os/mcp", "@personal-os/web"].some((name) =>
      expanded.has(name),
    );
  }

  return result;
}

export const jobIds = ["changes", "repository", "lint-and-format", "quality", "browser", "desktop"];

export function expectedJobs(scope) {
  if (
    !scope ||
    typeof scope !== "object" ||
    Array.isArray(scope) ||
    Object.keys(scope).sort().join() !== [...scopeKeys, "changed_packages"].sort().join() ||
    scopeKeys.some((key) => typeof scope[key] !== "boolean") ||
    !Array.isArray(scope.changed_packages) ||
    scope.changed_packages.some(
      (name) => typeof name !== "string" || !name.startsWith("@personal-os/"),
    )
  )
    return null;
  if (
    scope.prose_only &&
    (scope.full ||
      !scope.repo ||
      scope.changed_packages.length ||
      scopeKeys.some((key) => !["prose_only", "repo"].includes(key) && scope[key]))
  )
    return null;
  // Only the Git classifier can authorize a canonical final scope. The
  // package/path planner's partial scopes are not final acceptance evidence.
  if (scope.changed_packages.length) return null;
  if (scope.full && scopeKeys.every((key) => key === "full" || scope[key] === false))
    return [...jobIds];
  if (scope.prose_only) return ["changes", "repository"];
  if (
    scope.repo &&
    scope.node &&
    scopeKeys.every((key) => ["node", "repo"].includes(key) || !scope[key])
  )
    return ["changes", "repository", "lint-and-format", "focused"];
  return null;
}

export const aggregateJobs = [...jobIds, "focused"];

export function requiredGate(results, scope, lane = "full") {
  const selected =
    lane === "merge" ? laneJobs(scope, "merge") : lane === "full" ? expectedJobs(scope) : null;
  if (
    !selected ||
    !results ||
    typeof results !== "object" ||
    Array.isArray(results) ||
    Object.keys(results).sort().join() !== [...aggregateJobs].sort().join()
  )
    return false;
  return aggregateJobs.every((job) =>
    selected.includes(job)
      ? results[job] === "success"
      : ["success", "skipped"].includes(results[job]),
  );
}

// A draft is still being iterated. Its fast lane defers the expensive acceptance
// matrices until the PR is ready for review; `ci:full` opts a draft back in.
// A fast-lane run never reports Source verification, so it can never satisfy
// the protected gate: the canonical scope and its expected jobs are unchanged.
//
// A ready pull request takes the merge lane: the same matrices run after merge, on the
// push to main, whose full-lane Source verification gates production deployment. Pull
// request CI therefore stays within its five-minute budget. `ci:full` restores them.
export const deferredDraftJobs = ["browser", "desktop"];
export const deferredMergeJobs = deferredDraftJobs;
export const sourceLanes = ["fast", "merge", "full"];

export function sourceLane(scope, options = {}) {
  const selected = expectedJobs(scope);
  if (options.forceFull === true || !selected?.some((job) => deferredDraftJobs.includes(job)))
    return "full";
  if (options.draft === true) return "fast";
  return options.pullRequest === true ? "merge" : "full";
}

export function laneJobs(scope, lane) {
  const selected = expectedJobs(scope);
  if (!selected || !["fast", "merge"].includes(lane)) return selected;
  return selected.filter((job) => !deferredDraftJobs.includes(job));
}

function githubOutputs(scope, lane) {
  return [
    ...scopeKeys.map((key) => `${key}=${scope[key]}`),
    `lane=${lane}`,
    `required_jobs=${JSON.stringify(laneJobs(scope, lane))}`,
    `changed_packages=${JSON.stringify(scope.changed_packages)}`,
    `scope_json=${JSON.stringify(scope)}`,
  ].join("\n");
}

function parseArguments(args) {
  const options = { json: false };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--json") {
      options.json = true;
      continue;
    }
    if (argument === "--github-push") {
      options.githubPush = true;
      continue;
    }
    if (["--files", "--github-output", "--base", "--head"].includes(argument)) {
      const value = args[index + 1];
      if (value === undefined) throw new Error(`${argument} requires a value.`);
      options[argument === "--github-output" ? "githubOutput" : argument.slice(2)] = value;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${argument}`);
  }
  if (
    options.githubPush &&
    [options.base, options.head, options.files].some((value) => value !== undefined)
  )
    throw new Error("--github-push cannot be combined with caller-supplied revisions or files.");
  if (
    !options.githubPush &&
    !(options.base !== undefined && options.head !== undefined) &&
    !options.files
  )
    throw new Error("--base and --head, or --files, are required.");
  return options;
}

function runCli() {
  let options;
  let scope;
  const forceFull = process.env.CI_FULL === "true";
  try {
    options = parseArguments(process.argv.slice(2));
    scope = options.githubPush
      ? classifyGitHubPush({ forceFull })
      : options.base !== undefined && options.head !== undefined
        ? classifyGitChanges(options.base, options.head, {
            forceFull,
          })
        : classifyChanges(readFileSync(options.files, "utf8").split(/\r?\n/u).filter(Boolean), {
            forceFull,
          });
  } catch (error) {
    scope = fullScope();
    process.stderr.write(`CI scope classifier failed closed: ${error.message}\n`);
  }

  if (options?.githubOutput) {
    const lane = sourceLane(scope, {
      draft: process.env.CI_DRAFT === "true",
      forceFull,
      pullRequest: process.env.CI_PULL_REQUEST === "true",
    });
    appendFileSync(options.githubOutput, `${githubOutputs(scope, lane)}\n`);
  }
  if (options?.json || !options?.githubOutput) {
    process.stdout.write(`${JSON.stringify(scope)}\n`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
