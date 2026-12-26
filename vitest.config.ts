import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";
import DurationShardSequencer from "./scripts/vitest-shard-sequencer.mjs";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)),
    },
  },
  test: {
    coverage: {
      exclude: [
        "**/*.config.{ts,js,mjs}",
        "**/*.d.ts",
        "**/types.ts",
        "**/dist/**",
        "**/main.{ts,tsx}",
        "apps/mcp/src/http.ts",
        "apps/mcp/src/stdio.ts",
        "**/migrations/**",
        "**/node_modules/**",
        "**/src-tauri/**",
        // Generated shadcn primitives are vendor source; coverage is enforced for product code that composes them.
        "apps/web/src/components/ui/**",
        "packages/database/src/schema.ts",
        "packages/database/src/schema/**",
        "**/vite-env.d.ts",
        // Shared setup for split test suites; it is test code, not product code.
        "**/*.test-support.{ts,tsx}",
      ],
      include: [
        "apps/*/src/**/*.{ts,tsx}",
        "packages/*/src/**/*.{ts,tsx}",
        "packages/database/src/baseline-ledger.mjs",
      ],
      // A sharded hosted run exports raw results per machine and merges them before
      // conversion; see scripts/coverage-shard-provider.mjs. A single run uses v8 directly.
      ...(process.env.NOHMI_COVERAGE_MODE
        ? {
            provider: "custom" as const,
            customProviderModule: "./scripts/coverage-shard-provider.mjs",
          }
        : { provider: "v8" as const }),
      reporter: ["text", "html", "json-summary", "json"],
      thresholds: {
        // A high global floor catches meaningful regressions without encouraging brittle
        // implementation-detail tests. New behavior still requires focused coverage.
        // Vitest 4 counts V8 branches by syntax (conditionals, logical operators, defaults), which
        // is stricter than Vitest 3. Behavior tests closed that gap, so the floor stays at 94%;
        // see docs/issues/pr-181-vitest-update.md.
        branches: 94,
        functions: 95,
        lines: 95,
        statements: 95,
      },
    },
    environment: "node",
    globals: true,
    include: [
      ".codex/scripts/**/*.test.ts",
      "integration/**/*.test.ts",
      "apps/*/src/**/*.test.{ts,tsx}",
      "packages/*/src/**/*.test.{ts,tsx}",
    ],
    // Keep the large DOM suite from contending with API integration-test containers.
    // Four local workers made otherwise-fast setup flows exceed their timeout under
    // full `pnpm verify` load. Hosted runners for this public repository have four
    // cores (the earlier two-worker limit was measured on two-core runners), so each
    // CI shard uses all four.
    maxWorkers: process.env.CI ? 4 : 2,
    // A few end-to-end interaction tests intentionally cover several user actions. Their
    // deterministic work completes locally, but shared two-core runners need headroom;
    // keep the normal five-second fast-failure limit outside CI.
    testTimeout: process.env.CI ? 20_000 : 5_000,
    passWithNoTests: false,
    setupFiles: ["./vitest.setup.ts", "./apps/mobile/test/setup.ts"],
    // CI shards split the suite by measured file duration; see the sequencer.
    sequence: { sequencer: DurationShardSequencer },
  },
});
