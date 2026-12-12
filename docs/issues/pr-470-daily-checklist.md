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
- [x] Verify fresh installation and upgrade from main with the inherited SQL. Preserve the parent's Mail
  interrupt mapping. No independent checklist migration, Sunday planning or widget implementation.
- [x] Review the integrated diff, exercise screen and API behavior and check changed files.
- [x] Integrate parent `fe908f23` and retain the existing draft and its base. See the publication risks below.

## Refreshed parent

Merged Tasks onboarding `fe908f23` into the published checklist history. The parent contains main
`409f1dad`. The original checklist audit reproduced a lost prior-day reservation and missing
feedback for reminders in Needs you. Both paths now use the Tasks projection and the same
completion feedback. The verdict counts each reservation once, including when it also has a deadline.

The child uses the parent's queue lock, retry and ID checks, ownership and revision checks,
quiet period and shared capacity limit. The shared decision composer handles suggestions and
deferrals once. The upkeep test follows the parent's alert labels. There are no migration,
schema or journal differences from the parent. Snapshot 0019 was semantically identical and the
parent's file order is retained. The combined migration test verifies that a stale
suggestion retains its owner and kind after replay.

- [x] Integrate onboarding `6a3cdb64`. Two owners can reuse the same card and message IDs.
  A duplicate message for one owner and a missing source still fail their respective constraints.
  The replay assertion selects the stale row by ID and checks the full ledger remains unchanged.
  On isolated PostgreSQL, `CI=true pnpm exec vitest run --maxWorkers=1 packages/database/src/baseline-migrations.integration.test.ts -t 'appends Tasks suggestions|initializes the application schema'`
  passed both upgrade and concurrent fresh startup. Four unrelated cases were filtered out.
  Biome passed for the test file and the staged diff passed whitespace checks.

## Verification

The one-worker test run on `9723d65e` used isolated PostgreSQL fixtures.

```sh
pnpm exec vitest run --maxWorkers=1 packages/database/src/baseline-migrations.integration.test.ts apps/api/src/{task-workspace-service,sharing-service,today-glance,tasks-upkeep}.integration.test.ts apps/api/src/{today-glance-service,today-glance-wiring}.test.ts apps/mobile/src/features/{briefing/today.test.tsx,briefing/live-data.test.tsx,briefing/completion-feedback.test.ts,tasks/upkeep.test.tsx,decisions/finance-decisions.test.tsx} packages/{domain/src/today-glance,api-client/src/features/today-glance}.test.ts
```

All 183 tests across 14 files passed under shared-host admission. The six migration cases covered fresh setup, ledger adoption, upgrade and repeat migration. The run also covered rollover, both daylight-saving boundaries, 51 completions, shared assignments, completion and Undo, suggestion limits, decisions and upkeep.

Biome checked all 28 changed TypeScript files against the parent without diagnostics.
`git diff --check fe908f23 HEAD` passed. The previous candidate's changed-file TypeScript
diagnostics found no errors. Package checks and builds did not start on that candidate because
the shared runner was occupied.

## Browser shell recovery check

- [x] Investigate [Node tests 6/6](https://github.com/coopersully/personal-os/actions/runs/49008763943/job/150777380049)
  at `25864b4d`. The shard finished with 1,992 passes and one assertion failure at
  `browser-shell.test.tsx:460`. The route had rendered but the notice spy had zero calls.
  The identical shell test file passed all 21 tests on onboarding at `fe908f23`. The failing
  case also passed alone locally before the change. This is consistent with a timing race.
- [x] Wait for the signed-in shell effect while retaining the exact message, single call and
  route checks. No runtime changes. Biome passed for the file and
  `CI=true pnpm exec vitest run --maxWorkers=1 apps/mobile/src/features/{shell/browser-shell,briefing/today,briefing/live-data}.test.tsx`
  passed all 79 tests.
- [ ] Confirm the hosted shard on the updated head. Work map validation depends on
  [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).

## Publication and remaining work

- [x] Preserve the stack and draft. Onboarding owns migration 0187. This checklist adds no
  migration. Sunday planning can integrate the refreshed child after publication.
- [ ] Recheck the migration sequence before protected merge if main or the parent changes.
- [ ] Complete package type checks, builds, full verification, browser acceptance and device checks.
  The iOS click requires a native rebuild. Android uses haptics and Web Audio is best effort.
- [ ] Confirm hosted checks and independent review. The prior required check reported draft-only
  CI and an unvalidated Work map. Markdown is the authorized tracker for this assignment.
