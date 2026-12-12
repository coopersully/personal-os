# 05: Web Today rebuilt as the briefing

- **Status:** in review on the Web briefing PR
- **Pull request:** [Web briefing](https://github.com/coopersully/personal-os/pull/520), base `main`
- **Decisions:** 3, 4, 5, 9, 10

## December 12 delivery checklist

Sources: [Today contract](../../product/master-design.md#today-briefing-contract-decided-december-7-2026),
[page decisions](../../design/pages/today.md), [ritual decisions](../../design/redesigns/rituals/spec.md),
the iPhone briefing and the acceptance cases below. This Markdown record owns tracking.

- [x] Reconcile main, shared glance, resting ritual, current account controls and browser landmarks.
- [x] Guard task reads, writes, retries, Undo, connector discovery, invalidation and feedback across sessions.
- [x] Match iPhone's single pending decision, pending lock, failure recovery and focus.
- [x] Exercise the three audit races, date changes, multiple actions and account replacement in Chromium and focused tests.
- [x] Review the integrated diff, check formatting, lint and affected types.
- [ ] Verify production build and hosted results.
- [x] Update the existing [Web briefing PR](https://github.com/coopersully/personal-os/pull/520) against main.
- [ ] Before merge, confirm browser and coverage gates. The previous head missed branch coverage
  (93.98% vs 94%) and Knowledge login waited for the removed heading.

Dependencies: the shared glance currently derives open checklist records and returns no travel
estimate. Keep the versioned uncheck and leave-by paths covered with fixtures. The dedicated Tasks
checklist and travel estimates belong to their source workspaces.

## Scope

Web Today reads only the glance and shows the same briefing as iPhone: verdict, needs you (up to 5,
completable in place), checklist (up to 3), next event with leave-by and the money line under
Coming up, handled count and per-source coverage. Reasons and yes/no decision rows appear only when an agent is connected. The schedule
timeline, all-day strip, weather popover and card dashboard are deleted.

## Acceptance

- Every verdict state renders, including stale and no_access.
- Completion goes through Tasks and Reminders with one Sonner toast and Undo, and no inline result
  text.
- An unconnected calendar never reads as an empty schedule.
- No timeline renders.
- A completion control stays focusable while pending (aria-disabled), and focus moves to the next
  row's control, the section heading or the verdict when the completed row leaves.
- Reminder writes carry `expectedUpdatedAt`; Undo guards on the version the write returned.
- Late task or reminder results for a replaced account are dropped, including Undo.
- Unchecking a checklist task reopens it with a ten-second Undo that completes the revision the
  reopen returned.
- Coverage matches iPhone: "Checked 6:10", "Still syncing · last checked yesterday 6:10" (an
  earlier day is named with the verdict line's day words), "Couldn't check" and "Not connected".
  A failed or stale source offers Retry: Mail and Calendar sync their connectors, Finances syncs
  each connected bank link once, and every retry rereads the glance in one Sonner toast from
  loading to outcome. A second tap on the same source while it runs is ignored, Retry stays
  disabled until the signed-in account is known, and a retry whose account was replaced gets no
  reread and no result. The reconnect toast names where Reconnect goes (Settings › Connections
  for Mail and Calendar, Finances accounts for a bank). "Reconnect X"
  appears only when that connection's health says reconnect (a Plaid link in `needs_reauth` for
  Finances), "Add X" only for a source that is not connected, and a stale source gets no
  reconnect advice.

## December 12 verification

- The original three probes passed. A switch during a task read or connector lookup no longer
  dispatches the next write. Replacing the account during reminder invalidation drops success and
  Undo. Permanent tests also cover a retained Undo, rejected and competing answers, delayed
  replacement reads, focus and unchanged data across midnight.
- `vitest run --maxWorkers=1 --testTimeout=30000` on the briefing, task completion, record toggle,
  reminder completion and domain glance files passed 87/87. A separate focused
  `CI=true vitest run --maxWorkers=1 --testTimeout=30000 apps/web/src/app.test.tsx` selected nine
  route and loading scenarios, all passed, 242 unselected. The combined test previously hit
  the default DOM wait and then its 15-second limit. Four independently mounted scenarios
  retain the assertions and the 15-second limit each.
- Isolated Playwright Chromium checks at 390 and 1280 px exercised the real Today component
  with fixture API responses. Both passed midnight rollover, competing input, sequential Yes
  then No, keyboard focus, and account replacement during a task read. Returning to the original
  account before resolving the read also suppressed the old write at 390 px.
- `tsc --noEmit -p apps/web` and `tsc --noEmit -p e2e` passed before the final test-only split.
  Changed-file `biome check` on 40 TS/TSX files passed with 48 warnings and two infos.
  `pnpm lint:imports`, `node scripts/check-icon-contract.mjs`,
  `node scripts/check-frontend-theme-contract.mjs`, `git diff --check` and the PR Work map check passed.
- The shared runner returned 75 (busy) for `pnpm --filter @personal-os/web build` through bounded retries. Full `pnpm verify`, live service behavior, installed clients, hosted coverage
  and full browser journeys remain unverified for this revision. Review current checks before merge.

## Earlier verification

- Review fixes (Dec 9): focused vitest for features/today, features/tasks and features/reminders
  pass 188 of 188 after merging #505 at 246c6d69; `tsc` for apps/web and e2e pass; biome is clean
  on changed files.
- `app.test.tsx`: 266 of 266 pass on main at 0d99970e. Before the fix, this branch failed 9 Finance
  and navigation tests because it predated main's #532 `getFinanceSpending` mock; with that mock
  carried over, the branch passed 247 of 247 (including "reaches Reminders through All" in the
  full file). After merging #505, two Tasks and Settings tests timed out on `findBy` with the page
  still loading under host load average ~370; rerun on a quiet host.
- Playwright (product, installed-task-journey, mobile-navigation-refresh): 17 passed, 1 skipped,
  2 desktop product tests failed on a heavily loaded host (a 45s test timeout after the Coming up
  assertions passed, and Mail reviews still loading). Both passed on mobile.
- After merging #505 at 4b538ebd (which brings in main with the Mail widgets stack): vitest for
  features/today, features/tasks, features/reminders and the full `app.test.tsx` pass 22 files,
  435 tests; `tsc` for apps/web and e2e pass; biome has no new findings on changed files after
  dropping the app bar's unused weather prop. Playwright (product, installed-task-journey,
  mobile-navigation-refresh): 19 passed, 1 skipped (desktop-only test on mobile), 0 failed.
- Coverage repair, reopen Undo and record-toggle tests (Dec 10, at b2b8eee5): vitest for
  features/today, features/tasks, features/reminders and the full `app.test.tsx`
  (`--testTimeout=120000`) pass 23 files, 448 tests; `tsc` for apps/web and e2e pass; biome is
  clean on changed files. Playwright (product, installed-task-journey): 13 passed, 1 skipped
  (desktop-only test on mobile), 0 failed.

## Local integration with the resting ritual card

The audit merge includes main's due ritual card above the briefing, including while the glance
loads or fails. Focus returns to the verdict or, if unavailable, the main content. The route test
checks card order. Browser confirmation remains outstanding.

## Follow-ups

- Web setup and the morning briefing setting.
- Handled for you is a count only.
