# Vitest and V8 coverage

[PR #181 — Vitest update](https://github.com/coopersully/personal-os/pull/181) pairs Vitest 4.1.11 with coverage-v8 3.2.7. Both direct conversion and the shard merge fail reading fetchCache. Preserve main's Vite pin and the raw coverage contract in [verification efficiency](../engineering/verification-efficiency.md).

- [x] Check predecessor, main, conflicts and duplicate work.
- [x] Pin matching supported runner and provider versions. Verify frozen installation.
- [x] Adapt export and merge without reducing thresholds or omitting source files.
- [x] Exercise direct, sharded, malformed and incomplete coverage. Compare reports.
- [x] Review the complete diff and check formatting, integration types and the coverage lifecycle.
- [ ] Confirm repository-wide lint, types and production builds on the shared runner or hosted CI.
- [x] Publish [draft PR #567 — Upgrade Vitest and V8 coverage together](https://github.com/coopersully/personal-os/pull/567) against main and inspect the initial checks.
- [ ] Compare the complete six-shard and direct reports and complete required verification before merge.

Markdown tracks this assignment. A metadata gate requiring an external issue may block merge.

## Decisions and evidence

- Pin both tools at 4.1.11. The frozen offline install with lifecycle scripts disabled passed on Node 22 and pnpm 11.1.2. The workspace Vite override still generates peer warnings despite Vite 8 being in Vitest's published range.
- Use schema 2 for Vite environments. Regenerate artifacts on upgrade. The provider handles transforms, and the merge still combines raw V8 data once per environment before conversion. Keep 95% statements, functions and lines and 94% branches.
- The isolated navigation regression passed 206 tests directly and on one shard. The reports for destination.ts matched with 78 statements, 94 branches, 10 functions and 68 lines covered and zero drift.
- The Node and jsdom export smoke test passed 213 tests. The coverage contract suite passed 6/6, including identical direct and two-shard reports and a failing gate for an untested file. CI scope passed 58/58. Biome passed on all four changed JS, TS and JSON files.
- A clean `CI=true pnpm --filter . install --frozen-lockfile --ignore-scripts` followed by `node --test --test-concurrency=1 scripts/coverage-shards.test.mjs` passed 6/6. `pnpm exec tsc --noEmit -p integration/tsconfig.json` and `git diff --check` passed.
- Shared admission for `pnpm lint && pnpm typecheck && pnpm build` returned 75 while another verifier held the slot. Those commands did not start. The initial GitHub coverage jobs were pending. Check the latest draft head before acceptance.
- The provider uses Vitest internals. Full-suite equivalence, coverage floors, type checks, lint and production builds still need verification. See the [delivery contract](../engineering/delivery-verification.md).
