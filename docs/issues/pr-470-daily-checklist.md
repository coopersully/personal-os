# Daily checklist

[PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) follows
[PR #466 — Tasks onboarding](https://github.com/coopersully/personal-os/pull/466) and precedes
[PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473).
Markdown tracks this assignment. Sources include the December 3 and 6 checklist decisions recorded
in the draft, [Today](../design/pages/today.md), [glance payload](today/02-glance-payload.md),
[iPhone Today](today/04-iphone-today.md) and [Tasks](../product/tasks-workspace-charter.md).

## Acceptance and work

- [x] Reconcile the current Today screen with the original card. Keep Needs you priority, at most
  three open checklist rows, manual use without an agent, neutral copy and original record links.
- [x] Carry unfinished reservations across local midnight, keep missed deadlines visible and exclude
  stale, future, deleted or inaccessible work. Preserve shared tasks and scope.
- [x] Keep completed tasks and reminders reachable in a collapsed list beyond 50. Refresh and Undo
  must agree. Show clear only for a verified empty day with completions.
- [x] Apply completion feedback on both paths. Verify animation, reduced motion, recovery and Undo.
- [x] Verify fresh installation and upgrade from main with the inherited SQL. Apply main's Mail
  interrupt mapping. No independent checklist migration, Sunday planning or widget implementation.
- [x] Review the integrated diff, exercise screen and API behavior and check changed files.
- [x] Recheck parent `d30f2451` and retain the existing draft and its base. See the publication risks below.

## Evidence and blockers

The app opts into done rows on the same glance read. Shared scope and local-day membership come from Tasks.
The verdict counts reservations without double-counting deadlines.

Initial audit reproduced a lost prior-day reservation and a reminder outside the feedback path.
The parent currently predates the main migration chain. Recheck before publication and merge.

The checklist adds no tables. The audit merge preserved main through 0186 and carried the parent
task suggestions SQL into 0187 with the next snapshot. The parent draft still uses the pre-main
sequence. Never apply the two histories together. Before merge, compare the integrated parent
journal, hashes and snapshots, reconcile any collision with its owner and rerun fresh and upgrade
tests. An environment that applied the old parent-only sequence needs separate ledger review.

- The 7-file focused run passed 112 tests with one Vitest worker across the glance domain, API
  service, wiring, API client, Today screen, data hook and feedback adapters.
- The PostgreSQL planning-day selection passed 3 tests (19 unrelated skipped), including both
  New York daylight-saving changes, 51 completions, archived and deleted records.
- The PostgreSQL sharing suite passed all 12 tests. An assigned task stayed with the assignee
  through completion and reopening, then left their day on reassignment.

## Candidate verification

The commands below used a single Vitest worker with isolated PostgreSQL fixtures for integration.
The filtered baseline run selected concurrent fresh setup and upgrade from the established ledger.
Four unrelated cases were skipped. The upgrade retained the original ledger, user and a task
suggestion through another migration run. A static check matched the 19 main SQL files and
journal entries, the inherited SQL bytes and the 216-table snapshot chain.

```sh
pnpm exec vitest run --maxWorkers=1 apps/mobile/src/features/briefing/{today.test.tsx,live-data.test.tsx,completion-feedback.test.ts} apps/api/src/{today-glance-service,today-glance-wiring}.test.ts packages/{domain/src/today-glance,api-client/src/features/today-glance}.test.ts
pnpm exec vitest run --maxWorkers=1 apps/api/src/task-workspace-service.integration.test.ts
pnpm exec vitest run --maxWorkers=1 apps/api/src/sharing-service.integration.test.ts
pnpm exec vitest run --maxWorkers=1 apps/api/src/today-glance.integration.test.ts
pnpm exec vitest run --maxWorkers=1 packages/database/src/baseline-migrations.integration.test.ts -t "initializes the application|adds task suggestions"
```

The respective passing totals were 112, 23, 12, 5 and 2. The 23-test run includes the
earlier planning-day selection. The 12-test sharing run preceded the final task-only cursor
adjustment. The route cases confirmed scoped reads and isolation. Above 2,000 matching rows,
Tasks reports failed coverage instead of returning a truncated day.

Biome checked 75 changed TypeScript files against main with two warnings, nine informational
diagnostics and no errors. The icon and import boundary checks passed. Git whitespace checks
passed against main and the audit merge. Against the old parent, four trailing blank lines in
macOS Mail files are identical to main and outside this change.

## Publication and remaining work

- [ ] Integrate the refreshed onboarding parent before merging, recheck migration ordering
  and rerun the sharing and migration suites on the final combined candidate.
- [ ] Run full verification, browser acceptance and physical iOS sound, haptic and motion checks.
  The iOS module needs a native rebuild. Android uses haptics and Web Audio is best effort.
- [ ] Confirm hosted checks and independent review. Earlier CI timed out on one shard and exited
  134 on build. Draft status and a Linear-only Work map check may block required CI.
- [ ] Run package types and builds. The shared runner returned 75 through 30 bounded retries
  before starting the API and mobile type checks and builds. TypeScript compiler API syntactic
  and semantic diagnostics on all 75 changed TypeScript files reported zero errors. This omits
  unchanged consumers and does not replace full verification.

The draft includes the main catch-up until its parent integrates main. Review the
[post-audit changes](https://github.com/coopersully/personal-os/compare/8cec276898b8dbab1224b22060019c6a26db9838...claude/project-thread-mvwt5n-tasks-daily-checklist)
separately from the original feedback module and the parent changes. Check the refreshed parent
again before accepting the stack. No new issue tracker writes are part of this workflow.
