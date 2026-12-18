import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";

const flags = new Set(process.argv.slice(2));
for (const flag of flags)
  assert(
    ["--quick", "--calendar", "--strict"].includes(flag),
    "Use --quick, --calendar and/or --strict",
  );

// This command never opens the developer database or starts worktree services.
delete process.env.DATABASE_URL;
const docker =
  process.env.DOCKER_HOST ||
  execFileSync("docker", ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"], {
    encoding: "utf8",
  }).trim();
assert(docker.startsWith("unix:///"), "Choose a local Docker socket first");
process.env.DOCKER_HOST = docker;
if (flags.has("--quick")) {
  const fixtures = readdirSync("apps/api/src")
    .filter((name) => /^qa-(fixture|finance).*\.test\.ts$/.test(name))
    .map((name) => `apps/api/src/${name}`);
  assert(fixtures.length, "Expected the QA fixture tests");
  execFileSync(
    "pnpm",
    [
      "exec",
      "vitest",
      "run",
      "--maxWorkers=1",
      ...fixtures,
      "packages/domain/src/finance/",
      "apps/mobile/src/features/finances/setup-flow.test.tsx",
      "apps/api/src/finance/glance-service.integration.test.ts",
      "apps/api/src/finance/setup-draft-service.integration.test.ts",
      "apps/api/src/finance/recurring-occurrences.integration.test.ts",
      "apps/api/src/finance/payday-read.test.ts",
    ],
    { stdio: "inherit", env: { ...process.env, CI: "true", VITE_API_BASE_URL: "" } },
  );
}
const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
const { createDatabaseClient, migrateDatabase } = await import("../packages/database/src/index.js");
const { loadQaFixtures } = await import("../apps/api/src/qa-fixtures.js");
const { checkFinanceFixtures } = await import("../apps/api/src/qa-finance-check.js");
const dates = flags.has("--calendar")
  ? [
      "2026-12-12T17:00:00Z",
      "2027-01-01T05:01:00Z",
      "2027-03-14T07:01:00Z",
      "2028-02-29T17:00:00Z",
    ].map((date) => new Date(date))
  : [new Date()];
const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
try {
  const uri = container.getConnectionUri();
  assert(
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(uri).hostname),
    "Expected a loopback test database",
  );
  const database = createDatabaseClient(uri);
  try {
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    for (const now of dates) {
      console.log(`Finance QA at ${now.toISOString()}`);
      await loadQaFixtures(database.db, { now });
      const { rows, missing } = await checkFinanceFixtures(database.db, now, flags.has("--strict"));
      console.table(rows);
      if (missing.length) console.warn(`Missing Finance roles: ${missing.join(", ")}`);
      console.log(`Checked ${rows.length} Finance users, ${missing.length} missing roles`);
    }
  } finally {
    await database.close();
  }
} finally {
  await container.stop();
}
