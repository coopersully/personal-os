import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(import.meta.dirname, "..");
// Compose the search token so strict mode can scan this file too.
export const formerName = ["i", "l", "o"].join("");
const formerPascalName = formerName[0].toUpperCase() + formerName.slice(1);
const formerNameAnyCase = [...formerName]
  .map((letter) => `[${letter}${letter.toUpperCase()}]`)
  .join("");
const formerBrand = new RegExp(
  `(?<![a-zA-Z0-9])${formerNameAnyCase}(?![a-zA-Z0-9])|(?<![a-zA-Z0-9])${formerName}(?=[A-Z])|${formerPascalName}(?=[A-Z])`,
);
const quoted = (value) => JSON.stringify(value);
const previousIdentityKey = `${formerName}/connector-notification/remote-identity/v1`;
const previousHostedServer = `https://api.${formerName}.coopersully.me`;
const previousNotificationLedger = `${formerName}.notificationLedger.v1`;
const previousPetPosition = `${formerName}.pet.position`;
const previousReleaseNamespace = `${formerName}-local`;
const previousSyncError = `This connection was interrupted. ${formerName} will retry automatically.`;
const previousSetupBaseUrl = "https://github.com/coopersully/personal-os/tree";
const previousSetupValues = [
  ...["main", "d8c27c725d18827829a3f99534d5d6dfbe715360"].map(
    (revision) => `${previousSetupBaseUrl}/${revision}/skills/${formerName}-setup`,
  ),
  ...["0.1.0", "0.2.0", "0.2.1"].map(
    (version) => `/skills/${formerName}-setup/v${version}/SKILL.md`,
  ),
];

// Each entry exempts one standalone occurrence in its owning file. Remove entries
// when the owning migration or rollback contract retires.
const retained = new Map([
  ["apps/api/src/app.integration.test.ts", [quoted(previousIdentityKey)]],
  ["apps/api/src/connector-notification-service.ts", [quoted(previousIdentityKey)]],
  [
    "apps/api/src/notification-migration.integration.test.ts",
    [
      `["${formerName}", "provider"]`,
      `["${formerName}", "twilio"]`,
      `=== "${formerName}" ? "nohmi"`,
      `=== "${formerName}" ? "nohmi"`,
      `textOccurredAtSourceSchema.safeParse("${formerName}").success`,
    ],
  ],
  ["apps/desktop/macos/Sources/PersonalOsNative/Models.swift", [quoted(`${formerName}.`)]],
  ["apps/desktop/macos/Sources/PersonalOsNative/PetPlacement.swift", [quoted(previousPetPosition)]],
  [
    "apps/desktop/macos/Sources/PersonalOsNative/Storage.swift",
    [quoted(`${formerName}-widget-v1.json`), quoted(`${formerName}-widget.lock`)],
  ],
  [
    "apps/desktop/macos/Tests/PersonalOsNativeTests/NativeTests.swift",
    [
      quoted(`${formerName}.native.identityFingerprint`),
      quoted(`${formerName}.native.identityFingerprint`),
      quoted(`${formerName}.native.serverFingerprint`),
      quoted(`${formerName}.native.serverFingerprint`),
      quoted(previousNotificationLedger),
      quoted(previousNotificationLedger),
      quoted(previousNotificationLedger),
      quoted(`${formerName}-widget-v1.json`),
    ],
  ],
  [
    "apps/desktop/macos/Tests/PersonalOsNativeTests/PetGeometryTests.swift",
    [previousPetPosition, previousPetPosition, previousPetPosition, previousPetPosition].map(
      quoted,
    ),
  ],
  [
    "apps/desktop/src-tauri/src/desktop.rs",
    [quoted(previousHostedServer), quoted(previousHostedServer)],
  ],
  ["deploy/mac-mini/continuous-io.mjs", [quoted(previousReleaseNamespace)]],
  ["deploy/mac-mini/continuous-io.test.mjs", [quoted(previousReleaseNamespace)]],
  ["packages/database/migrations/0038_agent_setup_foundation.sql", [`'__${formerName}_rule_v2__'`]],
  ["packages/database/migrations/0050_connector_sync_health.sql", [`'${previousSyncError}'`]],
  [
    "packages/database/migrations/0086_notification_foundation.sql",
    [`WHERE occurred_at_source = '${formerName}';`, `WHERE source = '${formerName}';`],
  ],
  ["packages/database/src/schema.test.ts", [quoted(previousSyncError)]],
  ["packages/domain/src/personal-os-setup-release.json", previousSetupValues.map(quoted)],
]);

const builtRoots = ["apps/web/dist", "apps/mobile/dist", "apps/api/dist", "apps/mcp/dist"];
const builtApiExceptions = [previousIdentityKey, ...previousSetupValues].map(quoted);
const builtRetained = new Map([
  ["apps/api/dist/main.js", builtApiExceptions],
  ["apps/api/dist/main.js.map", builtApiExceptions.map((value) => quoted(value).slice(1, -1))],
]);

export function brandViolations(name, source, { build = false, strict = false } = {}) {
  const violations = [];
  if (formerBrand.test(name)) violations.push(`${name} uses the former name in its path`);
  const exceptions = strict ? [] : ((build ? builtRetained : retained).get(name) ?? []);
  const masked = exceptions.reduce(
    (result, value) => result.replace(value, " ".repeat(value.length)),
    source,
  );
  for (const [line, content] of masked.split("\n").entries()) {
    if (formerBrand.test(content)) {
      violations.push(`${name}:${line + 1} uses the former product name`);
    }
  }
  return violations;
}

function* buildFiles(root) {
  for (const entry of readdirSync(join(projectRoot, root), { withFileTypes: true })) {
    const path = `${root}/${entry.name}`;
    if (entry.isDirectory()) yield* buildFiles(path);
    else if (entry.isFile()) yield path;
  }
}

function scan(names, options) {
  const violations = [];
  for (const name of names) {
    const path = join(projectRoot, name);
    const file = lstatSync(path, { throwIfNoEntry: false });
    if (!file?.isFile()) {
      violations.push(...brandViolations(name, "", options));
      continue;
    }
    const contents = readFileSync(path);
    violations.push(
      ...brandViolations(name, contents.includes(0) ? "" : contents.toString("utf8"), options),
    );
  }
  return violations;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const build = process.argv.includes("--build-output");
  const strict = process.argv.includes("--strict");
  const names = build
    ? builtRoots.flatMap((path) => [...buildFiles(path)])
    : execFileSync("git", ["ls-files", "-z"], { cwd: projectRoot, encoding: "utf8" })
        .split("\0")
        .filter(Boolean);
  const violations = scan(names, { build, strict });
  if (violations.length > 0) {
    console.error(`Product naming violations:\n${violations.join("\n")}`);
    process.exitCode = 1;
  }
}
