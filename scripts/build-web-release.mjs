// Builds the web release candidate: the Expo web export, stamped with its release identity
// and checked for private configuration and wrong-platform modules. The Docker `web` image,
// browser acceptance on the export host and CI all use an output from this script.
//
//   node scripts/build-web-release.mjs --target <e2e|production|name> [--output <dir>]
//     [--revision <sha>] [--max-workers <n>]
//
// Only the public EXPO_PUBLIC_* variables below reach the bundler, from the environment; the
// `e2e` target defaults them to the export test host. `.env` files are never loaded.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runPublicSite } from "../apps/mobile/scripts/export-app.mjs";
import { checkWebRelease } from "./check-web-release.mjs";

const repository = resolve(fileURLToPath(new URL("..", import.meta.url)));

/** The public configuration a web bundle may carry; everything else stays out of the build. */
export const publicConfigKeys = [
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_APP_URL",
];

/** Defaults per target. e2e matches the export test host (e2e/renderer.ts, e2e/serve.ts). */
export const targetDefaults = {
  e2e: {
    // Same-origin browser API, as in the Vite suite.
    EXPO_PUBLIC_API_BASE_URL: "",
    EXPO_PUBLIC_API_URL: "http://127.0.0.1:5184",
    EXPO_PUBLIC_APP_URL: "http://127.0.0.1:5184",
  },
};

/** Host variables the bundler needs to run; nothing else from the caller is passed on. */
const hostKeys = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "NODE_OPTIONS", "CI", "PNPM_HOME"];

export function publicConfig(target, environment) {
  const config = {};
  for (const key of publicConfigKeys) {
    const value = environment[key] ?? targetDefaults[target]?.[key];
    if (value === undefined) throw new Error(`${key} is required for the ${target} target.`);
    config[key] = value;
  }
  return config;
}

export function buildEnvironment(config, environment) {
  const host = Object.fromEntries(
    hostKeys.filter((key) => environment[key] !== undefined).map((key) => [key, environment[key]]),
  );
  return {
    ...host,
    ...config,
    EXPO_NO_DOTENV: "1",
    EXPO_NO_TELEMETRY: "1",
    EXPO_OFFLINE: "1",
    NODE_ENV: "production",
  };
}

export function releaseStamp({ revision, target, config }) {
  const configDigest = createHash("sha256")
    .update(JSON.stringify(Object.entries(config).sort()))
    .digest("hex");
  return {
    version: 1,
    revision,
    target,
    renderer: "expo-export",
    publicConfig: config,
    configDigest,
  };
}

function parseArguments(args) {
  const options = { output: join(repository, "apps/mobile/dist") };
  for (let index = 0; index < args.length; index++) {
    const name = args[index];
    const value = args[index + 1];
    if (!["--target", "--output", "--revision", "--max-workers"].includes(name) || !value)
      throw new Error(`Unknown or incomplete argument: ${name}`);
    options[name.slice(2).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
    index++;
  }
  if (!options.target || !/^[a-z][\w-]*$/.test(options.target))
    throw new Error("--target <name> is required.");
  return options;
}

function currentRevision() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repository, encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArguments(process.argv.slice(2));
  const revision = options.revision ?? process.env.PERSONAL_OS_RELEASE_SHA ?? currentRevision();
  if (!/^[0-9a-f]{40}$/.test(revision ?? ""))
    throw new Error("A full commit SHA is required (--revision or PERSONAL_OS_RELEASE_SHA).");
  const output = resolve(options.output);
  const config = publicConfig(options.target, process.env);
  const exportArgs = ["--platform", "web", "--output-dir", output, "--clear"];
  if (options.maxWorkers) exportArgs.push("--max-workers", options.maxWorkers);
  const result = spawnSync(
    process.execPath,
    [join(repository, "apps/mobile/scripts/export-app.mjs"), ...exportArgs],
    {
      cwd: join(repository, "apps/mobile"),
      env: buildEnvironment(config, process.env),
      stdio: "inherit",
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  const stamp = releaseStamp({ revision, target: options.target, config });
  writeFileSync(join(output, "release.json"), `${JSON.stringify(stamp, null, 2)}\n`);
  // Describe again so /static-output.json lists the stamp with its owner, type and cache rule.
  runPublicSite("--describe", output);
  const problems = checkWebRelease(output);
  if (problems.length) {
    console.error(`${problems.length} web release problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`Web release ${revision.slice(0, 12)} (${options.target}) is ready in ${output}.`);
}
