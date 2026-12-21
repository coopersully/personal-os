import { type ChildProcess, execFile, spawn } from "node:child_process";
import type { Server } from "node:http";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createApiClient } from "@personal-os/api-client";
import { historicalMigrations } from "@personal-os/database/historical-migrations.fixture";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { loadQaFixtures, qaFixtureAccounts } from "../apps/api/src/qa-fixtures.js";
import { createDatabaseClient, migrateDatabase } from "../packages/database/src/index.js";
import { startExportHost } from "./export-host.js";
import { completeFinanceSetupViaApi } from "./finance-setup-fixtures.js";
import { prepareFinanceLegacyMigrationFixture } from "./finance-setup-legacy.js";

import { apiPort, renderer, webPort, webUrl } from "./renderer.js";

const root = resolve(import.meta.dirname, "..");
const apiUrl = `http://127.0.0.1:${apiPort}`;
// The installed iPhone journey needs only the seeded API: the simulator app is the client.
const apiOnly = process.env.PERSONAL_OS_E2E_API_ONLY === "1";
let api: ChildProcess | undefined;
let web: ChildProcess | undefined;
let exportHost: Server | undefined;
let postgres: StartedPostgreSqlContainer | undefined;
let stopping = false;

function start(command: string, args: string[], environment: NodeJS.ProcessEnv): ChildProcess {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...environment },
    stdio: "inherit",
  });
  child.once("exit", (code, signal) => {
    if (!stopping) {
      process.stderr.write(
        `${command} ${args.join(" ")} exited before the test server stopped (${code ?? signal}).\n`,
      );
      void cleanup(1);
    }
  });
  return child;
}

async function waitFor(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The process is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

async function cleanup(exitCode = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  web?.kill("SIGTERM");
  exportHost?.close();
  api?.kill("SIGTERM");
  await postgres?.stop();
  process.exit(exitCode);
}

process.once("SIGINT", () => void cleanup());
process.once("SIGTERM", () => void cleanup());

try {
  postgres = await new PostgreSqlContainer("postgres:17.5-alpine")
    .withDatabase("personal_os")
    .withPassword("personal_os")
    .withUsername("personal_os")
    .start();
  const historicalDatabase = createDatabaseClient(postgres.getConnectionUri());
  try {
    const archive = historicalMigrations();
    await prepareFinanceLegacyMigrationFixture(historicalDatabase, archive);
    await migrateDatabase(historicalDatabase.db, archive);
  } finally {
    await historicalDatabase.close();
  }
  // The API adopts the archived ledger through its normal startup path.
  api = start("pnpm", ["--filter", "@personal-os/api", "exec", "tsx", "src/main.ts"], {
    ALLOWED_ORIGINS: webUrl,
    API_BASE_URL: apiUrl,
    APP_BASE_URL: webUrl,
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
    // Browser cases use fresh sessions but share one loopback client address.
    // Rate-limit enforcement is covered independently by API tests.
    AUTH_RATE_LIMIT_MAX_REQUESTS: "1000",
    DATABASE_URL: postgres.getConnectionUri(),
    GOOGLE_REDIRECT_URI: `${apiUrl}/v1/connectors/google/callback`,
    X_REDIRECT_URI: `${apiUrl}/v1/x-bookmarks/callback`,
    MIGRATIONS_DIR: resolve(root, "packages/database/migrations"),
    NODE_ENV: "test",
    ...(renderer !== "vite" ? { QA_FIXTURE_CLOCK: "true" } : {}),
    PORT: apiPort,
    REGISTRATION_MODE: "open",
    OWNER_EMAILS: "qa+onboarding-ready@nohmi.test",
  });
  await waitFor(`${apiUrl}/health/ready`);
  const fixtureDatabase = createDatabaseClient(postgres.getConnectionUri());
  try {
    await loadQaFixtures(fixtureDatabase.db);
  } finally {
    await fixtureDatabase.close();
  }
  // Post-migration records are not legacy access. Prepare populated browser
  // personas through canonical ownership/review/completion HTTP writers instead.
  // Empty and recovery personas retain their actual incomplete/recovery state.
  for (const key of ["demo-full", "qa-loaded"]) {
    const account = qaFixtureAccounts.find((candidate) => candidate.key === key);
    if (!account) throw new Error(`Missing browser fixture ${key}`);
    const human = createApiClient({ baseUrl: apiUrl });
    await human.login({ email: account.email, password: account.password });
    await completeFinanceSetupViaApi(human);
  }
  if (apiOnly) {
    // Printed only after fixtures and Finance setup, unlike /health/ready.
    process.stdout.write(`PERSONAL_OS_E2E_API_READY ${apiUrl}\n`);
  } else if (renderer === "expo-export") {
    // PERSONAL_OS_E2E_EXPORT_DIR reuses an existing export; it must have been built for webUrl.
    const prebuilt = process.env.PERSONAL_OS_E2E_EXPORT_DIR;
    if (!prebuilt) {
      await promisify(execFile)(
        "pnpm",
        ["--filter", "@personal-os/mobile", "export:web", "--clear"],
        {
          cwd: root,
          env: {
            ...process.env,
            CI: "1",
            EXPO_NO_DOTENV: "1",
            EXPO_NO_TELEMETRY: "1",
            EXPO_OFFLINE: "1",
            // Same-origin browser API (window.location.origin), as in the Vite suite.
            EXPO_PUBLIC_API_BASE_URL: "",
            EXPO_PUBLIC_API_URL: webUrl,
            EXPO_PUBLIC_APP_URL: webUrl,
            NODE_ENV: "production",
          },
          maxBuffer: 64 * 1024 * 1024,
        },
      );
    }
    exportHost = await startExportHost({
      apiTarget: apiUrl,
      host: "127.0.0.1",
      port: Number(webPort),
      root: prebuilt ? resolve(prebuilt) : resolve(root, "apps/mobile/dist"),
    });
  } else if (renderer === "expo") {
    web = start(
      "pnpm",
      [
        "--filter",
        "@personal-os/mobile",
        "web",
        "--localhost",
        "--port",
        webPort,
        "--max-workers",
        "2",
      ],
      {
        CI: "1",
        EXPO_NO_DOTENV: "1",
        EXPO_OFFLINE: "1",
        EXPO_NO_TELEMETRY: "1",
        EXPO_PUBLIC_API_BASE_URL: webUrl,
        EXPO_PUBLIC_API_URL: webUrl,
        EXPO_PUBLIC_APP_URL: webUrl,
        PERSONAL_OS_WEB_API_PROXY_TARGET: apiUrl,
      },
    );
  } else {
    // Build once per server so layout regressions can use the shipped, optimized CSS.
    // The build also generates the public HTML needed by a clean browser checkout.
    await promisify(execFile)("pnpm", ["--filter", "@personal-os/web", "build"], {
      cwd: root,
    });
    web = start(
      "pnpm",
      [
        "--filter",
        "@personal-os/web",
        "exec",
        "vite",
        "--host",
        "127.0.0.1",
        "--port",
        webPort,
        "--strictPort",
      ],
      { VITE_API_BASE_URL: "/", VITE_PROXY_API_TARGET: apiUrl },
    );
  }
  if (!apiOnly) await waitFor(webUrl);
  await new Promise(() => undefined);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  await cleanup(1);
}
