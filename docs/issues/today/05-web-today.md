# 05: Web Today rebuilt as the briefing

- **Status:** in review (#520)
- **Pull request:** #520, base #505
- **Decisions:** 3, 4, 5, 9, 10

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

## Verification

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

## Follow-ups

- The ritual card is not on web Today; it arrives with #509.
- Web setup and the morning briefing setting.
- Handled for you is a count only.
