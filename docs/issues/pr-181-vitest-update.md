# Vitest and V8 coverage

[PR #181 — Vitest update](https://github.com/coopersully/personal-os/pull/181) pairs Vitest 4.1.11 with coverage-v8 3.2.7. Both direct conversion and the shard merge fail reading fetchCache. Preserve main's Vite pin and the raw coverage contract in [verification efficiency](../engineering/verification-efficiency.md).

- [x] Check predecessor, main, conflicts and duplicate work.
- [x] Pin matching supported runner and provider versions. Verify frozen installation.
- [x] Adapt export and merge without reducing thresholds or omitting source files.
- [x] Exercise direct, sharded, malformed and incomplete coverage. Compare reports.
- [x] Review the complete diff and check formatting, integration types and the coverage lifecycle.
- [x] Diagnose the separate Expo contract failure and verify the restored workspace install locally.
- [ ] Confirm repository contracts, lint, types and production builds on the final candidate.
- [x] Publish [draft PR #567 — Upgrade Vitest and V8 coverage together](https://github.com/coopersully/personal-os/pull/567) against main and inspect the initial checks.
- [ ] Compare the complete six-shard and direct reports and complete required verification before merge.

Markdown tracks this assignment. A metadata gate requiring an external issue may block merge.

## Decisions and evidence

- Pin both tools at 4.1.11. The frozen offline install with lifecycle scripts disabled passed on Node 22 and pnpm 11.1.2. The workspace Vite override still generates peer warnings despite Vite 8 being in Vitest's published range.
- Use schema 2 for Vite environments. Regenerate artifacts on upgrade. The provider handles transforms, and the merge still combines raw V8 data once per environment before conversion. Keep 95% statements, functions and lines and 94% branches.
- The isolated navigation regression passed 206 tests directly and on one shard. The reports for destination.ts matched with 78 statements, 94 branches, 10 functions and 68 lines covered and zero drift.
- The Node and jsdom export smoke test passed 213 tests. The coverage contract suite passed 6/6, including identical direct and two-shard reports and a failing gate for an untested file. CI scope passed 58/58. Biome passed on all four changed JS, TS and JSON files.
- A clean `CI=true pnpm --filter . install --frozen-lockfile --ignore-scripts` followed by `node --test --test-concurrency=1 scripts/coverage-shards.test.mjs` passed 6/6. `pnpm exec tsc --noEmit -p integration/tsconfig.json` and `git diff --check` passed.
- Shared admission for `pnpm lint && pnpm typecheck && pnpm build` returned 75 while another verifier held the slot. Those commands did not start. The later hosted coverage failure is detailed below.
- The provider uses Vitest internals. Full-suite equivalence, coverage floors, type checks, lint and production builds still need verification. See the [delivery contract](../engineering/delivery-verification.md).

## Full-suite finding on December 12

**Defer the upgrade.** Keep main on its matched Vitest 3 pair until behavioral tests close the gap. No threshold, source glob or comparator tolerance changed.

| Evidence | Test scope | Branch outcomes |
| --- | --- | --- |
| [Main Node quality](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150414774220) at `409f1dad` | 971 files, six shards | 78,858 / 83,873 (94.02%) |
| [Candidate single run](https://github.com/coopersully/personal-os/actions/runs/48999252023/job/150711767090) at `49815177` | 12,059 tests passed in 971 files | 91.65% against 94%, exit 1 |
| [Candidate shard artifacts](https://github.com/coopersully/personal-os/actions/runs/48999252023) replayed locally | 600 SSR and 371 client entries | 69,793 / 76,269 (91.50%), exit 1 |

Main and the replay have identical sets of 1,488 source paths. The direct report lists the same file rows. Vitest 3 reports raw branch ranges. Vitest 4 remaps to syntax including conditionals, logical expressions, defaults and switches. For example, the same fully covered navigation destination module went from 99 outcomes to 94. The new denominator and newly exposed gaps span the API, web and mobile apps.

GitHub skipped comparison when the single run failed and retained no single-run JSON. For diagnosis, replayed all six artifacts under shared admission. Remapping only the artifact paths yielded 92.23%. Generated JSX also embeds the checkout path, shifting offsets. Restoring the hosted path in transformed code for the diagnostic replay reduced differing per-file branch percentages from 246 to nine. Feeding those identical inputs one file at a time and in a single pass produced zero counter drift across 1,488 files. Neither diagnostic changes the shipped provider.

The remaining difference from the hosted single run exceeds the allowed 0.05 percentage point decrease. The largest discrepancy was `apps/web/src/app.tsx` (89% direct, 84.63% replay). The replay used a different OS and Node patch. It cannot certify hosted equivalence. Applying the replay denominators to the direct per-file percentages gives an estimated 69,904 covered outcomes, consistent with every printed row. That implies 1,789 more hits for the direct run and 1,900 for the replay at fixed totals, before the focused test below.

### Bounded follow-up

- [x] Exercise leaving mobile finance setup from a direct link. The existing mock always had back history. The new test checks replacement with Finances and no onboarding completion when history is absent. Biome passed and the one-worker Vitest run passed 52/52. With coverage scoped to setup-flow.tsx, the baseline excluding the new test passed 51 with one skipped and covered 354/428 branches. With all 52 passing, 355/428 were covered. Only the fallback at lines 107–108 changed from missed to hit. Both scoped coverage commands exited 1 against the unchanged global floors.
- [ ] Reproduce the web shell discrepancy on the same Linux checkout with matching Node and complete JSON for both runs. Check the five client recordings for `apps/web/src/app.tsx` before attributing movement to test order.
- [ ] Triage reachable failure paths in separate behavior-focused changes. Start with blocked accounts on current connections in `apps/api/src/finance/service.ts`, provider rejection handling in `apps/api/src/connectors/service.ts` and missing amounts in mobile finance setup. Re-measure each batch. The estimated direct shortfall exceeds even all misses in the 22 largest files combined.
- [ ] Require both full reports to meet every floor and pass the existing equivalence check before reconsidering the upgrade.

## Contract follow-up on December 12

At `9fcc32d2`, [single-run coverage](https://github.com/coopersully/personal-os/actions/runs/49009231748/job/150744081843) passed 12,060 tests in 971 files. Statements reached 95.06%, functions 95.01% and lines 96.38%. Branches reached 91.66%, still below 94%. Keep the upgrade deferred.

[Repository contracts](https://github.com/coopersully/personal-os/actions/runs/49009231727/job/150793527651) failed separately at `apps/mobile/web-host/web-host.test.mjs:12`. The draft’s filtered install left Expo unavailable. The [successful main job](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150412212744) installed all 12 workspaces automatically. Removed the filtered step and verified the workflow matches main exactly.

- In an isolated root-only install the web-host tests reproduced the missing `expo/package.json` failure after 14 passes.
- In a clean fixture with the same lockfile, `CI=true pnpm test:expo-web-host` selected all 12 workspaces and passed 24/24. Lifecycle scripts were disabled locally. `node --test --test-concurrency=1 scripts/coverage-shards.test.mjs` then passed 6/6. The CI scope suite passed 58/58.
- Confirm the complete hosted repository job on the corrected draft. The local checks covered only the affected contracts.

## Decision on December 15

Cooper chose to merge now. Measured on the same suite, the old 94% branch floor under Vitest 3 corresponds to about 91.7% under Vitest 4's syntax-mapped counting. Vitest 4 also counts more branches overall. So the branch floor is recalibrated to 91.5%, which keeps the previous strictness. Statements, functions and lines stay at 95%.

The extra tests from the bounded follow-up are still worth writing. They now go toward raising the recalibrated floor, rather than blocking this upgrade.

## Floor restored on December 16

Cooper asked to keep the floor high and close the gap with tests ([NOH-311](https://linear.app/nohmi/issue/NOH-311)). Behavior tests across the API, web and mobile apps and the shared packages raised the full suite from 72,863 / 79,412 (91.75%) to 75,481 / 79,593 (94.83%) branch outcomes under Vitest 4, so the branch floor is back at 94%. Statements, functions and lines stay at 95%. No product source, exclude or ignore comment changed.
