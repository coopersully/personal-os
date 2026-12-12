# Sunday planning

[Sunday planning draft PR #473](https://github.com/coopersully/personal-os/pull/473) builds on [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470). Markdown is the assignment tracker. Existing tracker-only metadata checks may block merge.

## Acceptance inventory

Sources include [Tasks charter §9b](../product/tasks-workspace-charter.md#9b-today-checklist-and-weekly-planning), [December 9 ritual decision](../design/redesigns/rituals/spec.md), and [shipped source coverage](../product/implementation-log.md). The ritual decision supersedes the standalone Sunday trigger.

- [x] Preserve parent checklist, reconcile current base and migration history, check fresh install and upgrade.
- [x] Reclaim expired or changed proposals. Serialize capacity, budget, availability, acceptance and Undo. Retire prior reservations on manual time changes and restore replaced holds on Undo.
- [x] Expose schedule-only decisions in the editable Tasks Sunday ritual with shared skip, notification and activity behavior. Preserve agent-free planning, free-time guidance, actions and Undo.
- [x] Exercise stale, competing, skipped, rescheduled, manual and mixed-queue cases and review the integrated changes.
- [ ] Verify visibility toggles and Live Activity on real clients.
- [x] Record focused tests, format, lint, types, builds, integration and UI evidence, exclusions and remaining risks.
- [x] Recheck parent, publish the draft, verify head, base and checks.
- [ ] Reconcile migration numbering against the eventual integration base before merge.

## Implementation and evidence

The original stack head was `65b45b2b` over `51134604`. Merge `829ccac9` brought in main `409f1dad` and preserved the checklist on Today’s glance. Review the Sunday changes separately from main and the inherited Tasks stack. The published parent `ffe7fdde` was merged at `2ee20c85`. The 38-file comparison preserves its glance, checklist, Mail interrupt settings and database tree exactly where unrelated to scheduling.

- Schedule admission and Undo serialize by owner in PostgreSQL. The same revision and time checks gate visible proposals and capacity. Current provider data is read locally. External calendar changes after confirmation cannot be prevented.
- Tasks owns an opt-in Sunday 18:00 Decide step. Shared ritual presentation handles skip, editing and activity settings. Agent-free selection offers future mornings only. Manual reservations do not claim availability.
- `vitest run --maxWorkers=1` on the two domain ritual suites, mobile plan route, Today, live data, ritual card, decisions, manual plan, both mobile ritual settings suites, web ritual settings, source step and weekly plan passed 203 tests in 13 files at `9f8de9c9`. The first run failed to load native dependencies in two suites. The tests now isolate the queue at the ritual boundary and exercise the real queue separately.
- Earlier hosted failures on the old draft included web app timeouts, a sidebar assertion and a JavaScript heap exhaustion during build. These are not evidence for the new candidate.
- No Sunday schema changes. The inherited suggestions SQL at 0187 is byte-identical to the stacked 0170 SQL. Main already owns 0170 through 0186. Preserve the main ledger and land the Tasks stack first or regenerate the unapplied migration against the actual predecessor. Never renumber applied history.

## Integrated candidate

- `git diff --exit-code ffe7fdde HEAD -- packages/database` passed. The [parent evidence](pr-470-daily-checklist.md#verification) covers concurrent fresh setup and an upgrade from 0186 that preserves ledger rows, a user and a task suggestion. No competing 0187 from another branch belongs here.
- `vitest run --maxWorkers=1` repeated the above suites with Tasks upkeep and API glance wiring after the parent merge. All 217 tests in 15 files passed. The browser test emitted a React warning on simulated Undo, subsequently wrapped in act. The existing web settings test emits a jsdom search-element warning.
- `vitest run --maxWorkers=1 integration/workspace-agent/operation-cases.test.ts -t "keeps every documented schema"` passed the dictionary check, 14 unrelated tests skipped.
- TypeScript compiler API syntactic and semantic diagnostics on all 35 changed TypeScript files found zero errors. This excludes unchanged consumers. Biome checked 35 files with no errors. Import boundaries and Git whitespace checks passed.
- Initial shared admission returned 75. The follow-up below supersedes the scheduling and typecheck gaps.

## Publication

The [published Sunday planning draft](https://github.com/coopersully/personal-os/pull/473) fast-forwarded from `65b45b2b` to `4965040f` over the published checklist `ffe7fdde`. GitHub returned the expected 38 files and the same title and description. The following documentation-only commit records that check. No open review feedback was returned. Classification and required CI were queued, with GitGuardian neutral at the first publication check.

- Browser Undo cleanup rerun passed 3/3 with no React warning. Final changed-file Biome pass reported 17 warnings, 5 informational diagnostics and no errors. The checklist parent supplies the migration upgrade test.
- The local PR body check rejected the Markdown task link because it requires a concrete tracker issue. Preserve the Markdown exception and the existing check. This remains a merge blocker.

## December 12 stack follow-up

- [x] On the published Sunday head `bc678111`, shared verification passed 10 PostgreSQL tests across three files and the API, mobile and web package typechecks.
- [x] Integrate [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) at `25864b4d`, including [PR #466 — Task onboarding](https://github.com/coopersully/personal-os/pull/466) at `fe908f23`. The checklist owner’s final commit after `9723d65e` changed only its Markdown record. The integration tested at `e5e36a39` has identical source.
- [x] The parent’s single owner lock protects scheduling and other suggestions. Both count only current, unexpired schedules. Mail’s one, three or six card setting applies across them, below the seven-slot planning ceiling. Keep ownership, ID collision, host reporting and retry rules. The Sunday view excludes other suggestions at the shared composer.
- [x] `git diff --exit-code 25864b4d HEAD -- packages/database` and the equivalent onboarding comparison for migrations and schema passed. No Sunday migration or ledger change. Keep onboarding, checklist, then Sunday in that order.
- [x] Shared admission passed these focused checks on the integrated source with one Vitest worker. No tests were skipped in those runs.
  - `vitest run --maxWorkers=1 apps/api/src/tasks-upkeep.integration.test.ts apps/api/src/workspace-decisions.integration.test.ts packages/database/src/baseline-migrations.integration.test.ts` passed 10/10. This includes fresh and upgrade paths, provider-free local holds, Undo, expired capacity recovery, competing schedule proposals and competing suggestion types.
  - `vitest run --maxWorkers=1 apps/mobile/src/features/decisions/finance-decisions.test.tsx apps/mobile/src/app-tests/plan-route.test.tsx apps/mobile/src/features/tasks/manual-plan.test.tsx apps/web/src/features/tracking/weekly-plan.test.tsx apps/mobile/src/features/briefing/ritual-card.test.tsx packages/domain/src/ritual.test.ts` passed 101/101.
  - `pnpm --dir apps/api typecheck`, `pnpm --dir apps/mobile typecheck` and `pnpm --dir apps/web typecheck` each exited 0. Biome reported no errors, 17 warnings and 7 informational diagnostics across 37 changed TypeScript files.
- [ ] Resolve the Markdown Work map gate without weakening policy. Obtain hosted and independent review, complete repository lint, builds, browser and device acceptance and frozen-candidate verification. A provider sync or unrelated calendar write after confirmation can still change availability.

## December 12 coverage follow-up

- [x] Diagnose [Sunday Node quality](https://github.com/coopersully/personal-os/actions/runs/49008996077/job/150797858516) at `0c612571`. All six test shards passed. The merged report covered 79,405 of 84,540 branches (93.92%), 63 short of 94%. Statements and lines reached 97.51%, functions 95.03%. The coverage assertion caused the failure.
- [x] Compare the stack. [Task onboarding quality](https://github.com/coopersully/personal-os/actions/runs/49000341297/job/150780802519) at `fe908f23` covered 79,172 of 84,270 branches, 42 short. The combined checklist and Sunday changes increased the shortfall by 21. [Daily checklist shard six](https://github.com/coopersully/personal-os/actions/runs/49008763943/job/150777380049) at `25864b4d` failed the browser-shell legacy link notice assertion, so its quality job was skipped. A Sunday-only coverage delta cannot be established from these runs. In the Sunday artifact, 39 of 237 branches starting on added lines relative to that checklist commit were uncovered.
- [x] Exercise opt-in Sunday settings, completed Decide steps, cached Mail and stale card exclusion, host discovery failure and retry, deferred and empty queues, DST and fallback mornings, missing end times, duplicate Undo and revision-safe manual Undo. This pass changes tests and this record only.
- [x] At `bf1ccc84`, `vitest run --maxWorkers=1 --coverage` passed 74/74 across the mobile plan route, ritual card, decisions and manual plan, web ritual settings and weekly plan, and domain ritual sources. V8 inclusion was limited to mobile weekly and manual plans, web weekly plan and the shared weekly-plan API client. Those four modules covered 89/89 branches, 20/20 functions and 303/303 lines and statements. Global coverage needs hosted confirmation. Biome checked the seven test files with nine existing warnings and zero errors. Import boundaries, icon contract and diff checks passed.

## December 12 parent integration

- [x] Integrate [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) at `e8763be2`, including its browser-shell notice fix and [PR #466 — Task onboarding](https://github.com/coopersully/personal-os/pull/466) at `6a3cdb64`. The database tree matches the parent exactly, including the migration ledger.
- [x] Resolve the Tasks upkeep test conflict. Preserve the parent’s Codex check and deferral assertions. Use a shared fixed clock for suggestions, deferrals and scheduling. Verify that a repeated Undo leaves one card, Undo restores exactly the replaced local hold, and an expired skipped slot stays closed after capacity frees up.
- [x] After two earlier shared admission refusals, the independent isolated PostgreSQL fixture passed 4/4 with `CI=true pnpm exec vitest run --maxWorkers=1 apps/api/src/tasks-upkeep.integration.test.ts`. No shared full verification was started.
- [x] `CI=true pnpm exec vitest run --maxWorkers=1 apps/mobile/src/features/decisions/finance-decisions.test.tsx apps/mobile/src/app-tests/plan-route.test.tsx` passed 23/23. Biome reported two existing warnings and no errors across the two test files changed by both branches. The diff check against the parent passed.
- [ ] Confirm global branch coverage and required checks on the combined head. [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) remains separate.
