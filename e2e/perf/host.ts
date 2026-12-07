// Benchmark host for the Vite vs Expo web performance baseline (NOH-144).
//
// One PostgreSQL container, one migrated API and one set of QA fixtures serve two static
// artifacts side by side, each behind the same production-like host and the same compression:
//
//   Vite production build (apps/web/dist)      http://127.0.0.1:5274
//   Expo web export     (apps/mobile/dist)     http://127.0.0.1:5284
//   API                                        http://127.0.0.1:8897 (proxied same-origin at /v1)
//
// Both artifacts are served by e2e/export-host.ts, which mirrors deploy/nginx.conf behind the
// Mac Mini gateway. That host has no compression, so a thin front proxy applies gzip (level 6,
// `Vary: Accept-Encoding`) to text, JavaScript, JSON, XML, manifest and SVG static responses on
// both origins identically (roughly the edge's default compressible list; nginx serves .ttf and
// .webmanifest as application/octet-stream, which stays uncompressed). API responses pass through
// unchanged. Chromium does not advertise brotli over plain http,
// which is why gzip rather than the edge's brotli is used. See
// docs/engineering/web-performance-baseline.md.
//
// Build both artifacts first (or set PERF_BUILD=1 to let this script build them):
//   pnpm --filter @personal-os/web build
//   EXPO_PUBLIC_API_BASE_URL= EXPO_PUBLIC_API_URL=http://127.0.0.1:5284 \
//     EXPO_PUBLIC_APP_URL=http://127.0.0.1:5284 NODE_ENV=production \
//     pnpm --filter @personal-os/mobile export:web --clear
import { type ChildProcess, execFile, spawn } from "node:child_process";
import {
  createServer,
  type IncomingMessage,
  request as proxyRequest,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { createGzip, constants as zlib } from "node:zlib";
import { createApiClient } from "@personal-os/api-client";
import { historicalMigrations } from "@personal-os/database/historical-migrations.fixture";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { loadQaFixtures, qaFixtureAccounts } from "../../apps/api/src/qa-fixtures.js";
import { createDatabaseClient, migrateDatabase } from "../../packages/database/src/index.js";
import { startExportHost } from "../export-host.js";
import { completeFinanceSetupViaApi } from "../finance-setup-fixtures.js";
import { prepareFinanceLegacyMigrationFixture } from "../finance-setup-legacy.js";
import { perfApiPort, perfOrigins } from "./profiles.js";

const root = resolve(import.meta.dirname, "../..");
const apiUrl = `http://127.0.0.1:${perfApiPort}`;
const compressible = /^(text\/|application\/(javascript|json|xml|manifest\+json)|image\/svg\+xml)/;
let api: ChildProcess | undefined;
let postgres: StartedPostgreSqlContainer | undefined;
const servers: Server[] = [];
let stopping = false;

async function waitFor(url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // Still starting.
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

async function cleanup(exitCode = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  for (const server of servers) server.close();
  api?.kill("SIGTERM");
  await postgres?.stop();
  process.exit(exitCode);
}
process.once("SIGINT", () => void cleanup());
process.once("SIGTERM", () => void cleanup());

function isApi(pathname: string): boolean {
  return /^\/(v1|health)(\/|$)/.test(pathname) && pathname !== "/health/live";
}

/** Same-gzip front proxy. Only static responses without an existing encoding are compressed. */
function compressingProxy(upstreamPort: number): Server {
  return createServer((request: IncomingMessage, response: ServerResponse) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    const upstream = proxyRequest(
      {
        headers: request.headers,
        hostname: "127.0.0.1",
        method: request.method,
        path: request.url,
        port: upstreamPort,
      },
      (upstreamResponse) => {
        const headers = { ...upstreamResponse.headers };
        const type = String(headers["content-type"] ?? "");
        const accepts = String(request.headers["accept-encoding"] ?? "");
        const compress =
          !isApi(pathname) &&
          request.method === "GET" &&
          upstreamResponse.statusCode === 200 &&
          !headers["content-encoding"] &&
          compressible.test(type) &&
          /\bgzip\b/.test(accepts);
        if (!compress) {
          response.writeHead(upstreamResponse.statusCode ?? 502, headers);
          upstreamResponse.pipe(response);
          return;
        }
        delete headers["content-length"];
        headers["content-encoding"] = "gzip";
        headers.vary = "Accept-Encoding";
        response.writeHead(200, headers);
        upstreamResponse.pipe(createGzip({ level: 6, flush: zlib.Z_NO_FLUSH })).pipe(response);
      },
    );
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502);
      response.end();
    });
    request.pipe(upstream);
  });
}

async function listen(server: Server, port: number): Promise<number> {
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", done);
  });
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

try {
  const run = promisify(execFile);
  if (process.env.PERF_BUILD === "1") {
    await run("pnpm", ["--filter", "@personal-os/web", "build"], {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
    });
    await run("pnpm", ["--filter", "@personal-os/mobile", "export:web", "--clear"], {
      cwd: root,
      env: {
        ...process.env,
        CI: "1",
        EXPO_NO_DOTENV: "1",
        EXPO_NO_TELEMETRY: "1",
        EXPO_OFFLINE: "1",
        EXPO_PUBLIC_API_BASE_URL: "",
        EXPO_PUBLIC_API_URL: perfOrigins.expo,
        EXPO_PUBLIC_APP_URL: perfOrigins.expo,
        NODE_ENV: "production",
      },
      maxBuffer: 64 * 1024 * 1024,
    });
  }
  postgres = await new PostgreSqlContainer("postgres:17.5-alpine")
    .withDatabase("personal_os")
    .withPassword("personal_os")
    .withUsername("personal_os")
    .start();
  const historical = createDatabaseClient(postgres.getConnectionUri());
  try {
    const archive = historicalMigrations();
    await prepareFinanceLegacyMigrationFixture(historical, archive);
    await migrateDatabase(historical.db, archive);
  } finally {
    await historical.close();
  }
  api = spawn("pnpm", ["--filter", "@personal-os/api", "exec", "tsx", "src/main.ts"], {
    cwd: root,
    env: {
      ...process.env,
      ALLOWED_ORIGINS: `${perfOrigins.vite},${perfOrigins.expo}`,
      API_BASE_URL: apiUrl,
      APP_BASE_URL: perfOrigins.expo,
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64"),
      AUTH_RATE_LIMIT_MAX_REQUESTS: "1000",
      DATABASE_URL: postgres.getConnectionUri(),
      GOOGLE_REDIRECT_URI: `${apiUrl}/v1/connectors/google/callback`,
      X_REDIRECT_URI: `${apiUrl}/v1/x-bookmarks/callback`,
      MIGRATIONS_DIR: resolve(root, "packages/database/migrations"),
      NODE_ENV: "test",
      // Adds daily demo transactions so the Finance table is as large as the fixture allows.
      QA_FIXTURE_CLOCK: "true",
      PORT: String(perfApiPort),
      REGISTRATION_MODE: "open",
    },
    stdio: "inherit",
  });
  api.once("exit", (code) => {
    if (!stopping) {
      process.stderr.write(`API exited (${code}).\n`);
      void cleanup(1);
    }
  });
  await waitFor(`${apiUrl}/health/ready`);
  const fixtures = createDatabaseClient(postgres.getConnectionUri());
  try {
    await loadQaFixtures(fixtures.db);
  } finally {
    await fixtures.close();
  }
  const account = qaFixtureAccounts.find((candidate) => candidate.key === "demo-full");
  if (!account) throw new Error("Missing demo-full fixture.");
  const human = createApiClient({ baseUrl: apiUrl });
  await human.login({ email: account.email, password: account.password });
  await completeFinanceSetupViaApi(human);

  const artifacts = {
    expo: resolve(process.env.PERF_EXPO_DIST ?? resolve(root, "apps/mobile/dist")),
    vite: resolve(process.env.PERF_VITE_DIST ?? resolve(root, "apps/web/dist")),
  } as const;
  for (const name of ["vite", "expo"] as const) {
    const host = await startExportHost({
      apiTarget: apiUrl,
      host: "127.0.0.1",
      port: 0,
      root: artifacts[name],
    });
    servers.push(host);
    const publicPort = Number(new URL(perfOrigins[name]).port);
    await listen(compressingProxy((host.address() as AddressInfo).port), publicPort);
    await waitFor(perfOrigins[name]);
  }
  process.stdout.write(
    `perf host ready: vite ${perfOrigins.vite} (${artifacts.vite}), expo ${perfOrigins.expo} (${artifacts.expo})\n`,
  );
  await new Promise(() => undefined);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  await cleanup(1);
}
