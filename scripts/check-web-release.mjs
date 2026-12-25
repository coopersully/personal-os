// Checks a web release output (the Expo web export) before it is served or packaged:
//
//   node scripts/check-web-release.mjs <output-dir> [--ci-candidate] [--env-file <path>]...
//
// - /release.json names the revision, target and public configuration, and that
//   configuration holds only EXPO_PUBLIC_* keys.
// - No private configuration: no value of a non-public key from any --env-file, and no
//   recognizable credential, appears in any output file.
// - No wrong-platform modules: nothing in the browser bundle loads a native-only module, and
//   Tauri code appears only as the desktop bridge the shared web UI loads behind `isTauri()`.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** The revision a local, non-release build records when it has no commit to name. */
export const localRevision = "local";

/** Credential shapes that must never be bundled, whatever file they came from. */
export const credentialPatterns = [
  ["private key", /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ["Anthropic key", /\bsk-ant-[\w-]{20,}/],
  ["Stripe live key", /\b[sr]k_live_[\dA-Za-z]{16,}/],
  ["GitHub token", /\b(?:gh[pousr]_[\dA-Za-z]{30,}|github_pat_\w{40,})/],
  ["Slack token", /\bxox[abprs]-[\dA-Za-z-]{10,}/],
  ["AWS access key", /\bAKIA[\dA-Z]{16}\b/],
  ["Google API key", /\bAIza[\w-]{35}\b/],
];

/**
 * Native-only module loads. On web, `requireNativeModule` and `TurboModuleRegistry.getEnforcing`
 * throw for a module the browser does not have, so a literal call with a module name means a
 * native-only module entered the bundle. (The runtimes' own definitions take a variable.)
 */
export const nativeOnlySignatures = [
  ["an Expo native module", /\brequireNativeModule\(\s*["'`]([\w.]+)["'`]\s*\)/],
  ["an Expo native view", /\brequireNativeView(?:Manager)?\(\s*["'`]([\w.]+)["'`]/],
  ["a React Native TurboModule", /\bgetEnforcing\(\s*["'`]([\w.]+)["'`]\s*\)/],
  ["react-native-plaid-link-sdk", /\b(RNLinksdk|PlaidAndroid)\b/],
];

/**
 * Tauri code the shared web UI may carry: the IPC bridge (`@tauri-apps/api` core, event,
 * window, image and resources) and the opener plugin, both inert without
 * `window.__TAURI_INTERNALS__`. The desktop shell packages this same output, so these are part
 * of its target. Any other plugin is a wrong-platform module.
 */
export const allowedTauriPlugins = new Set([
  "app",
  "event",
  "image",
  "opener",
  "resources",
  "webview",
  "window",
]);

const textFile = /\.(?:css|html|js|json|map|md|svg|txt|webmanifest|xml|yaml)$/;

export function parseEnvFile(text) {
  const entries = {};
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    // A quoted value keeps any `#` inside the quotes and drops a trailing comment after them.
    const quoted = match[2].match(/^(["'])(.*?)\1(?:\s+#.*)?$/);
    entries[match[1]] = quoted ? quoted[2] : match[2].replace(/(?:^|\s+)#.*$/, "");
  }
  return entries;
}

/**
 * Keys whose values are public by design: the bundle's own configuration and the deployment's
 * public origins and OAuth redirect addresses, which every browser sees.
 */
export const publicKeys = new Set([
  "AGENT_SKILL_SOURCE_URL",
  "ALLOWED_ORIGINS",
  "API_BASE_URL",
  "APP_BASE_URL",
  "GOOGLE_REDIRECT_URI",
  "MCP_ALLOWED_ORIGINS",
  "MCP_PUBLIC_URL",
  "MCP_RESOURCE_URL",
  "OAUTH_AUTHORIZATION_SERVER_URL",
  "X_REDIRECT_URI",
]);

export function isPublicKey(key) {
  return (
    key.startsWith("EXPO_PUBLIC_") ||
    key.startsWith("VITE_") ||
    /_ORIGINS?$/.test(key) ||
    publicKeys.has(key)
  );
}

/**
 * Private values worth searching for: every value of a non-public key that could identify a
 * secret, URLs included (a webhook URL is a credential). Values shared with a public key,
 * short values and plain filesystem paths legitimately appear in a bundle.
 */
export function privateValues(environment) {
  const publicValues = new Set(
    Object.entries(environment)
      .filter(([key]) => isPublicKey(key))
      .map(([, value]) => value),
  );
  return Object.entries(environment)
    .filter(([key]) => !isPublicKey(key))
    .filter(([, value]) => value.length >= 12 && !publicValues.has(value))
    .filter(([, value]) => !/^(?:\/[\w.-]+)+\/?$/.test(value))
    .map(([key, value]) => ({ key, value }));
}

/** The problems in one output file's text. */
export function inspectText(path, text, secrets) {
  const problems = [];
  for (const { key, value } of secrets) {
    if (text.includes(value)) problems.push(`${path}: contains the value of ${key}`);
  }
  for (const [name, pattern] of credentialPatterns) {
    if (pattern.test(text)) problems.push(`${path}: contains a ${name}`);
  }
  if (!path.endsWith(".js")) return problems;
  for (const [name, pattern] of nativeOnlySignatures) {
    const match = text.match(pattern);
    if (match) problems.push(`${path}: loads ${name} (${match[1]})`);
  }
  const plugins = new Set([...text.matchAll(/["'`]plugin:([a-z][\w-]*)\|/g)].map((m) => m[1]));
  for (const plugin of plugins) {
    if (!allowedTauriPlugins.has(plugin))
      problems.push(`${path}: carries the Tauri plugin ${plugin}`);
  }
  return problems;
}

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

export function configDigest(config) {
  return createHash("sha256")
    .update(JSON.stringify(Object.entries(config).sort()))
    .digest("hex");
}

export function webShell(config) {
  return config.EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL === "0" ? "web-compat" : "expo-native";
}

// The two generated receipts describe each other. Hash the payload only, including binary
// assets and their paths, in an order independent of filesystem enumeration and platform.
export function webArtifactDigest(directory) {
  const root = resolve(directory);
  return payloadDigest(root, outputFiles(root));
}

function payloadDigest(root, entries) {
  const files = entries
    .map((file) => relative(root, file).split(sep).join("/"))
    .filter((path) => path !== "release.json" && path !== "static-output.json")
    .sort();
  const hash = createHash("sha256");
  for (const path of files) {
    const digest = createHash("sha256")
      .update(readFileSync(join(root, path)))
      .digest("hex");
    hash.update(JSON.stringify([path, digest]));
  }
  return hash.digest("hex");
}

/** The problems in a release stamp. */
export function inspectStamp(stamp) {
  const problems = [];
  if (!stamp || typeof stamp !== "object") return ["/release.json is missing or not JSON"];
  if (stamp.version !== 2) problems.push("/release.json: unsupported stamp version");
  // Only a non-production build may carry the explicit local identity instead of a commit.
  const localBuild = stamp.revision === localRevision && stamp.target !== "production";
  if (!localBuild && !/^[0-9a-f]{40}$/.test(stamp.revision ?? ""))
    problems.push("/release.json: revision is not a full commit SHA");
  if (typeof stamp.target !== "string" || !/^[a-z][\w-]*$/.test(stamp.target))
    problems.push("/release.json: target is missing");
  if (stamp.renderer !== "expo-export") problems.push("/release.json: renderer is not expo-export");
  if (stamp.channel !== "web") problems.push("/release.json: expected web channel");
  const config = stamp.publicConfig ?? {};
  if (stamp.shell !== webShell(config))
    problems.push("/release.json: shell disagrees with publicConfig");
  if (stamp.target === "production" && webShell(config) !== "expo-native")
    problems.push("/release.json: production must use the Expo-native shell");
  for (const key of publicConfigKeys) {
    if (
      typeof config[key] !== "string" ||
      (key !== "EXPO_PUBLIC_API_BASE_URL" && !config[key].trim())
    )
      problems.push(`/release.json: missing or invalid ${key}`);
  }
  for (const key of Object.keys(config)) {
    if (publicConfigKeys.includes(key)) continue;
    if (key === "EXPO_PUBLIC_PERSONAL_OS_EXPO_SHELL" && config[key] === "0") continue;
    const reason = key.startsWith("EXPO_PUBLIC_") ? "unexpected" : "non-public";
    problems.push(`/release.json: publicConfig carries the ${reason} key ${key}`);
  }
  if (stamp.configDigest !== configDigest(config))
    problems.push("/release.json: configDigest does not match publicConfig");
  if (!/^[0-9a-f]{64}$/.test(stamp.artifactDigest ?? ""))
    problems.push("/release.json: artifactDigest is missing");
  return problems;
}

// The export host serves what stat() resolves, including symlink targets. Never let
// an entry it could serve escape either the payload digest or the configuration scan.
function outputFiles(root) {
  if (!lstatSync(root).isDirectory()) throw new Error("unsupported release root");
  const files = [];
  function visit(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) files.push(path);
      else throw new Error(`unsupported release entry: ${relative(root, path)}`);
    }
  }
  visit(root);
  return files;
}

export function checkWebRelease(directory, envFiles = [], ciRevision) {
  const root = resolve(directory);
  const secrets = envFiles.flatMap((file) =>
    privateValues(parseEnvFile(readFileSync(file, "utf8"))),
  );
  let files;
  try {
    files = outputFiles(root);
  } catch (error) {
    return [error.message];
  }
  let stamp = null;
  try {
    stamp = JSON.parse(readFileSync(join(root, "release.json"), "utf8"));
  } catch {
    // Reported by inspectStamp.
  }
  const problems = inspectStamp(stamp);
  // A different run can have perfectly valid digests. Bind the downloaded candidate
  // to the browser job's checkout, including the merge commit for a pull request.
  if (ciRevision !== undefined) {
    if (!/^[0-9a-f]{40}$/.test(ciRevision) || stamp?.revision !== ciRevision)
      problems.push("/release.json: revision does not match the CI checkout (GITHUB_SHA)");
    if (stamp?.target !== "e2e")
      problems.push("/release.json: the CI browser candidate requires target e2e");
    for (const [key, expected] of Object.entries(targetDefaults.e2e)) {
      if (stamp?.publicConfig?.[key] !== expected)
        problems.push(`/release.json: ${key} does not match the CI browser host`);
    }
  }
  if (stamp && stamp.artifactDigest !== payloadDigest(root, files))
    problems.push("/release.json: artifactDigest does not match the web payload");
  for (const file of files) {
    const path = `/${relative(root, file).split(sep).join("/")}`;
    if (!textFile.test(path)) continue;
    problems.push(...inspectText(path, readFileSync(file, "utf8"), secrets));
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const envFiles = [];
  let directory;
  let ciRevision;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--env-file") envFiles.push(args[++index]);
    else if (args[index] === "--ci-candidate") ciRevision = process.env.GITHUB_SHA ?? "";
    else directory = args[index];
  }
  if (!directory) {
    console.error(
      "Usage: node scripts/check-web-release.mjs <output-dir> [--ci-candidate] [--env-file <path>]...",
    );
    process.exit(2);
  }
  const problems = checkWebRelease(directory, envFiles, ciRevision);
  if (problems.length) {
    console.error(`${problems.length} web release problem(s):\n${problems.join("\n")}`);
    process.exit(1);
  }
  console.log(`${directory} carries no private configuration or wrong-platform module.`);
}
