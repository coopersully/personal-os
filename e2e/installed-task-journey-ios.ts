// NOH-147: run the installed iPhone half of the task journey.
//
//   pnpm --filter @personal-os/mobile e2e:installed-task
//
// 1. Refuses a build whose JS bundle is not bound to the loopback test API origin.
// 2. Boots the disposable e2e API (Docker PostgreSQL + QA fixtures, no web host).
// 3. Erases a dedicated simulator, installs the build and runs the Maestro sign-in flow.
// 4. Verifies, before any mutation, that the app's session reached this test API.
// 5. Runs Today → task → complete → return and asserts the final record over HTTP.
// Artifacts (screenshots, Maestro output, harness log, API records) are written under the
// git-ignored apps/mobile/build/installed-task-journey/<timestamp>/.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import {
  assertJourneyStart,
  assertSingleCompletion,
  type JourneyRead,
  journeyAccountKey,
  journeyTaskTitle,
  readJourneyTask,
} from "./installed-task-journey.js";

const root = resolve(import.meta.dirname, "..");
const mobile = resolve(root, "apps/mobile");
const apiPort = process.env.PERSONAL_OS_E2E_API_PORT ?? "8827";
const apiUrl = `http://127.0.0.1:${apiPort}`;
const appPath = resolve(
  process.env.PERSONAL_OS_IOS_APP ??
    join(mobile, "build/DerivedData/Build/Products/Release-iphonesimulator/nohmi.app"),
);
const deviceName = process.env.PERSONAL_OS_IOS_QA_DEVICE ?? "nohmi QA installed journey";
const deviceType =
  process.env.PERSONAL_OS_IOS_QA_DEVICE_TYPE ??
  "com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro";
const maestro = process.env.MAESTRO_BIN ?? join(homedir(), ".maestro/bin/maestro");
const flows = join(mobile, "e2e/maestro/installed-task-journey");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const artifacts = join(mobile, "build/installed-task-journey", stamp);
mkdirSync(artifacts, { recursive: true });

const account = qaFixtureAccounts.find((candidate) => candidate.key === journeyAccountKey);
if (!account) throw new Error(`The ${journeyAccountKey} QA fixture is required.`);

function log(message: string) {
  process.stdout.write(`[installed-task-journey] ${message}\n`);
}
function record(name: string, value: unknown) {
  writeFileSync(join(artifacts, name), `${JSON.stringify(value, null, 2)}\n`);
}
function simctl(...args: string[]): string {
  return execFileSync("xcrun", ["simctl", ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** The build must talk to this loopback test API; anything else could be a real account. */
function assertBuildOrigin() {
  const bundle = join(appPath, "main.jsbundle");
  if (!existsSync(bundle))
    throw new Error(`No JS bundle at ${bundle}. Build with build:simulator first.`);
  if (!readFileSync(bundle).includes(Buffer.from(apiUrl)))
    throw new Error(
      `${appPath} is not bound to ${apiUrl}. Rebuild with EXPO_PUBLIC_API_URL=${apiUrl} ` +
        "EXPO_NO_DOTENV=1 pnpm --filter @personal-os/mobile build:simulator.",
    );
  log(`build bundle is bound to ${apiUrl}`);
}

let harness: ChildProcess | undefined;
async function startHarness(): Promise<void> {
  const output = createWriteStream(join(artifacts, "harness.log"));
  harness = spawn("pnpm", ["exec", "tsx", "e2e/serve.ts"], {
    cwd: root,
    env: {
      ...process.env,
      PERSONAL_OS_E2E_API_ONLY: "1",
      PERSONAL_OS_E2E_API_PORT: apiPort,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  harness.stderr?.pipe(output);
  await new Promise<void>((ready, fail) => {
    const timer = setTimeout(
      () => fail(new Error("The test API was not ready in 5 minutes.")),
      300_000,
    );
    harness?.once("exit", (code) => fail(new Error(`The test API harness exited (${code}).`)));
    harness?.stdout?.on("data", (chunk: Buffer) => {
      output.write(chunk);
      if (chunk.toString().includes(`PERSONAL_OS_E2E_API_READY ${apiUrl}`)) {
        clearTimeout(timer);
        ready();
      }
    });
  });
  log(`seeded test API ready at ${apiUrl}`);
}

async function signIn(): Promise<JourneyRead> {
  const response = await fetch(`${apiUrl}/v1/auth/login`, {
    body: JSON.stringify({ email: account?.email, password: account?.password }),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  if (!response.ok) throw new Error(`Test API sign-in failed (${response.status}).`);
  const { sessionToken } = (await response.json()) as { sessionToken: string };
  return async (path) => {
    const reply = await fetch(`${apiUrl}${path}`, {
      headers: { authorization: `Session ${sessionToken}` },
    });
    if (!reply.ok) throw new Error(`${path} returned ${reply.status}.`);
    return reply.json();
  };
}

function prepareSimulator(): string {
  const { devices } = JSON.parse(simctl("list", "devices", "-j")) as {
    devices: Record<string, { name: string; udid: string; isAvailable: boolean }[]>;
  };
  let udid = Object.values(devices)
    .flat()
    .find((device) => device.name === deviceName && device.isAvailable)?.udid;
  if (!udid) {
    const { runtimes } = JSON.parse(simctl("list", "runtimes", "-j")) as {
      runtimes: {
        identifier: string;
        platform: string;
        isAvailable: boolean;
        version: string;
        supportedDeviceTypes?: { identifier: string }[];
      }[];
    };
    const runtime =
      process.env.PERSONAL_OS_IOS_QA_RUNTIME ??
      runtimes
        .filter(
          (candidate) =>
            candidate.platform === "iOS" &&
            candidate.isAvailable &&
            candidate.supportedDeviceTypes?.some((type) => type.identifier === deviceType),
        )
        .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }))
        .at(-1)?.identifier;
    if (!runtime) throw new Error("No available iOS simulator runtime.");
    udid = simctl("create", deviceName, deviceType, runtime).trim();
    log(`created simulator ${deviceName} (${udid}) on ${runtime}`);
  }
  // A dedicated device is erased every run: no other app data or Keychain item survives.
  try {
    simctl("shutdown", udid);
  } catch {
    // Already shut down.
  }
  simctl("erase", udid);
  simctl("boot", udid);
  simctl("bootstatus", udid, "-b");
  simctl("install", udid, appPath);
  log(`installed ${appPath} on erased simulator ${udid}`);
  return udid;
}

async function runFlow(udid: string, flow: string, env: Record<string, string>): Promise<void> {
  const output = join(artifacts, "maestro", flow.replace(/\.yaml$/, ""));
  mkdirSync(output, { recursive: true });
  const args = [
    "--device",
    udid,
    "test",
    join(flows, flow),
    "--test-output-dir",
    output,
    "--debug-output",
    output,
    "--format",
    "JUNIT",
    "--output",
    join(output, "report.xml"),
    ...Object.entries(env).flatMap(([key, value]) => ["-e", `${key}=${value}`]),
  ];
  log(`maestro ${flow}`);
  // Screenshots land under the --test-output-dir. Run asynchronously so this
  // process keeps draining the harness pipes and its API connection while Maestro drives the app.
  const child = spawn(maestro, args, {
    cwd: artifacts,
    env: {
      ...process.env,
      MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true",
      MAESTRO_CLI_NO_ANALYTICS: "1",
    },
    stdio: "inherit",
  });
  const code = await new Promise<number | null>((done, fail) => {
    child.once("error", fail);
    child.once("exit", done);
  });
  if (code !== 0) throw new Error(`Maestro ${flow} failed (${code}).`);
}

let exitCode = 0;
let udid: string | undefined;
try {
  assertBuildOrigin();
  await startHarness();
  const read = await signIn();
  const before = await readJourneyTask(read, account);
  assertJourneyStart(before);
  record("task-before.json", before);
  const sessionsBefore = ((await read("/v1/sessions")) as { sessions: unknown[] }).sessions.length;
  udid = prepareSimulator();
  await runFlow(udid, "sign-in.yaml", {
    EMAIL: account.email,
    PASSWORD: account.password,
    TASK_TITLE: journeyTaskTitle(account.key),
  });
  // The app's own sign-in must have created a session on this API before anything mutates.
  const sessionsAfter = ((await read("/v1/sessions")) as { sessions: unknown[] }).sessions.length;
  record("origin-check.json", { apiUrl, sessionsBefore, sessionsAfter });
  if (sessionsAfter !== sessionsBefore + 1)
    throw new Error(
      `Expected the app to add one session on ${apiUrl}; sessions went ${sessionsBefore} → ${sessionsAfter}.`,
    );
  log(`app session confirmed on ${apiUrl}`);
  await runFlow(udid, "complete-task.yaml", { TASK_TITLE: journeyTaskTitle(account.key) });
  const final = await assertSingleCompletion(read, before);
  record("final-api-record.json", final);
  log(
    `PASS ${final.task.id}: lifecycle=${final.task.lifecycle} revision ${before.revision}→${final.task.revision}, ` +
      `${final.completedEvents} task.completed event`,
  );
} catch (error) {
  exitCode = 1;
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  if (udid) {
    try {
      simctl("io", udid, "screenshot", join(artifacts, "failure.png"));
    } catch {
      // The simulator may already be gone.
    }
  }
} finally {
  if (udid && process.env.PERSONAL_OS_IOS_QA_KEEP_BOOTED !== "1") {
    try {
      simctl("shutdown", udid);
    } catch {
      // Already shut down.
    }
  }
  harness?.kill("SIGTERM");
  await new Promise((done) => (harness?.exitCode === null ? harness.once("exit", done) : done(0)));
  log(`artifacts: ${artifacts}`);
  process.exit(exitCode);
}
