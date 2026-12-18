// Builds the web release candidate: the Expo web export, stamped with its release identity
// and checked for private configuration and wrong-platform modules. The Docker `web` image,
// browser acceptance on the export host and CI all use an output from this script.
//
//   node scripts/build-web-release.mjs --target <e2e|production|local|name> [--output <dir>]
//     [--revision <sha>] [--max-workers <n>] [--env-file <path>]...
//
// Only the public EXPO_PUBLIC_* variables below reach the bundler, from the environment; the
// `e2e` target defaults them to the export test host, and every other target must set all
// three. `.env` files are never loaded by the bundler; each --env-file is only searched for
// leaked private values. A production build needs a full commit SHA; any other target may
// record the explicit local identity `--revision local` (a Docker context has no Git data).
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runPublicSite } from "../apps/mobile/scripts/export-app.mjs";
import {
  checkWebRelease,
  configDigest,
  localRevision,
  publicConfigKeys,
  webArtifactDigest,
  webShell,
} from "./check-web-release.mjs";

const repository = resolve(fileURLToPath(new URL("..", import.meta.url)));

export { publicConfigKeys };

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
  // Opt-in parity candidates may exercise the native shell. Keep the release default off.
  const shell = environment.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL;
  if (shell === "1" && target === "production")
    throw new Error("The production shell cutover is not enabled.");
  if (shell === "1") config.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL = shell;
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

/** The revision to stamp, or an error message. Production stamping stays strict. */
export function resolveRevision(target, revision) {
  if (/^[0-9a-f]{40}$/.test(revision ?? "")) return { revision };
  if (revision === localRevision && target !== "production") return { revision };
  return {
    error:
      target === "production"
        ? "A production build requires a full commit SHA (--revision or PERSONAL_OS_RELEASE_SHA)."
        : `A full commit SHA or \`${localRevision}\` is required (--revision or PERSONAL_OS_RELEASE_SHA).`,
  };
}

export function releaseStamp({ revision, target, config, artifactDigest }) {
  return {
    version: 2,
    revision,
    target,
    channel: "web",
    renderer: "expo-export",
    shell: webShell(config),
    publicConfig: config,
    configDigest: configDigest(config),
    artifactDigest,
  };
}

function parseArguments(args) {
  const options = { output: join(repository, "apps/mobile/dist"), envFiles: [] };
  for (let index = 0; index < args.length; index++) {
    const name = args[index];
    const value = args[index + 1];
    if (
      !["--target", "--output", "--revision", "--max-workers", "--env-file"].includes(name) ||
      !value
    )
      throw new Error(`Unknown or incomplete argument: ${name}`);
    if (name === "--env-file") options.envFiles.push(value);
    else options[name.slice(2).replace(/-(\w)/g, (_, letter) => letter.toUpperCase())] = value;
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
  const { revision, error } = resolveRevision(
    options.target,
    options.revision || process.env.PERSONAL_OS_RELEASE_SHA || currentRevision(),
  );
  if (error) throw new Error(error);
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
  const stamp = releaseStamp({
    revision,
    target: options.target,
    config,
    artifactDigest: webArtifactDigest(output),
  });
  writeFileSync(join(output, "release.json"), `${JSON.stringify(stamp, null, 2)}\n`);
  // Describe again so /static-output.json lists the stamp with its owner, type and cache rule.
  runPublicSite("--describe", output);
  const problems = checkWebRelease(output, options.envFiles);
  if (problems.length) {
    console.error(`${problems.length} web release problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`Web release ${revision.slice(0, 12)} (${options.target}) is ready in ${output}.`);
}
