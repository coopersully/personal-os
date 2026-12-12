# Task onboarding

[PR #466 — Task onboarding](https://github.com/coopersully/personal-os/pull/466) targets main. This Markdown checklist tracks the assignment.

Sources are the [Tasks charter](../product/tasks-workspace-charter.md#9a-tasks-upkeep-agent), [shared projects](../product/implementation-log.md#2026-12-10--friends-and-shared-projects-in-tasks), [feedback rules](../design/feedback.md), the draft and the December 12 reconciliation. Preserve manual Tasks, human-only decisions and the existing shared projection for [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470).

## Acceptance

- [x] Manual use, active-only tabs, bookmarks and status, guided setup and owner disconnect.
- [x] Minimum-grant discovery, authenticated registration, truthful observations, retry and revocation.
- [x] Evidence, swipe, defer, guarded Undo and human-only scheduling, Mail creation and Keep or Someday.
- [x] One Mail-derived budget across waiting cards, concurrent duplicate prevention and shared-task eligibility.
- [x] Quiet planning-day rollover, neutral Late wording and client consistency.
- [x] First-open Apple Reminders offer and safe one-time import with explicit consent.
- [x] Shared schema, fresh database, main upgrade, draft history and stack order.
- [x] API contracts, agent reference, regression tests, type checks, formatting, build and acceptance evidence.
- [x] Keep the existing GitHub draft and Work map linked to this checklist.
- [ ] Review hosted results on the final head before changing draft status.

## Boundaries

No voice capture or new push delivery. Starter lists, goal presets and broader read permissions are undecided. Do not widen a grant to make discovery work. Integration must recheck migration order before merge. Native permission and real recurring execution need separate device and host evidence.

## Integration order and evidence

1. This draft owns the Tasks suggestions table. Main through 0186 remains byte-identical. The draft’s
   SQL is unchanged from its original 0170 and appended as 0187 with snapshot 0019. The original
   branch history remains available. The active ledger rejects mismatched prefixes. Do not deploy over a
   database with the divergent draft 0170. Check for such databases and obtain integration review before rollout.
2. Check main again immediately before integration. If another 0187 lands first, reconcile the pending
   suffix and regenerate its snapshot against that actual base. Repeat fresh and upgrade tests.
3. Update [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) after
   this branch. Keep the existing Today projection and consume this table once.

## Verification on the integrated branch

Focused Vitest runs used one worker. The rows below count each test once across reruns.

| Evidence | Result |
| --- | --- |
| PostgreSQL 17.5 baseline migrations and task workspace projection | 6 and 20 passed. Fresh concurrent starts, main upgrade, unchanged receipts, rerun and planning-day rollover covered. |
| Upkeep, workspace decisions, sharing HTTP integration | 3, 1 and 1 passed. Real bearer registration through the typed API client, open-task read, first report, revoked grants, retries, answers and Undo, concurrent stale requests and one schedule competing with a suggestion for the last slot. Member-created shared tasks rejected. |
| MCP server, catalog and task workspace | 23, 5 and 4 passed. Minimum-grant MCP transport used a mock API. The separate authenticated API test used PostgreSQL. |
| API client receipts, web reply parsing, mobile decisions, setup, reminder import and task routes | 4, 10, 17, 5, 4 and 7 passed. Includes partial import retry, consent refusal, permission denial and session replacement. |
| Agent dictionary, OpenAPI, presentation, browser shell, web decisions, mobile controls, routes and task workspace | 215 passed across 11 files. The first run read the theme before its effect. The rerun waits for that effect and also checks sidebar gating with and without registration. |
| Previously timed-out web app examples | Both passed with normal timeouts. The filter excluded 265 unrelated examples. |

All 327 selected tests passed across these runs. The original Node build exited 134 on GitHub.
Local `pnpm --filter @personal-os/api build` and `pnpm --filter @personal-os/mcp build` passed.
`tsc --noEmit` passed in domain, database, API client, API, MCP, mobile and web after correcting
a UUID fixture type. Drizzle journal checks passed. Changed-file Biome, import boundaries, icon,
theme and branding checks passed. Biome still reports non-blocking style diagnostics. Expo
autolinking found ReminderImport. The podspec parsed, Swift formatting and parsing passed, and
the EventKit reader type-checked against the iOS simulator SDK.

## December 12 follow-up on Node quality

- [x] Trace the [Node quality failure](https://github.com/coopersully/personal-os/actions/runs/49000341297/job/150780802519)
  to the tested head `fe908f23e` and base `409f1dad`. All six Node test shards and the Node build
  passed. The aggregate missed the branch floor by 42 at that denominator (79,172/84,270 or 93.95%).
  [Main passed](https://github.com/coopersully/personal-os/actions/runs/48904031394/job/150414774220)
  at 78,858/83,873 or 94.02%. Changed files added 81 uncovered branches, while the rest added two.
  The failure was in coverage aggregation. No assertion failure or runner outage explains it.
- [x] Check the canonical Tasks chat destination and native alias while waiting, registered and
  revoked. Preserve unscoped Messages. Use the confirmed cancellation receipt immediately and
  hide stale setup controls if the next read fails. Preserve other registrations.
- [x] Exercise Codex check receipts, pending and contradictory answers, queue races, shared decision
  IDs, deferral, archived Someday, Undo, consent and account changes. Typed replies use the
  supported yes/no vocabulary. The Skip button is tested separately.
- [x] Verify the unchanged migration on PostgreSQL with existing owners, same-owner duplicates,
  cross-owner reuse and invalid sources. Keep the checklist projection and migration order above.
- [ ] Require a fresh hosted aggregate for the updated head. Keep the separate metadata dependency
  with [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).

Focused verification used one worker. `vitest run --maxWorkers=1 --testTimeout=30000` passed
179 tests across Tasks upkeep, workspace decisions, dispatch, receipts, mobile and web decisions,
Reminders, mobile setup, decision routes and message aliases. The 35 setup and route tests included
in that count passed with V8 coverage of the eight mobile setup and route files (102/105 branches,
336/336 lines, 26/26 functions). Earlier diagnostic coverage runs on broader partial file sets
exited 1 despite 67 and 88 passing tests. Their branch results were 87.36% and 92.09%.
A comparison by source location found 49 previously missed hosted branches exercised in unchanged
source files in the second run. Branch maps vary between runs. These figures cannot establish
repository coverage. No full suite, heavy build or verification policy change in this pass.

`tsc --noEmit` passed for mobile, web, API, API client and database. Changed-file Biome passed
with five existing non-null assertion warnings. `pnpm lint:imports`, icon, frontend theme, theme
token and public brand checks passed. `drizzle-kit check` passed in the database package.
The baseline migration filter `appends Tasks suggestions|initializes the application schema`
passed both selected cases. Four unrelated cases were filtered out.

## Remaining acceptance and risks

- [ ] Verify a real host invocation. Only a successful check on the original live grant should
  advance the status. Check revocation and an unavailable host. The remote scheduler owns its
  cadence and must stop when its registration is missing. The report is self-attested.
- [ ] Test the installed iPhone build and permission prompt. The import choice is per device and
  account. Stable keys protect retries on that device. A changed item identifier after resync or a
  second phone can produce a new copy. An interruption can leave a partial import. Existing data
  remains in Apple Reminders. No real reminders or external providers were used in verification.
- [ ] Recheck the shared migration suffix, dependent draft and any divergent database before integration.
- [ ] Resolve any hosted CI or metadata failures, obtain independent review and run the complete
  verification gate including web and mobile builds, coverage and browser acceptance. No deployment
  or merge is authorized here.
