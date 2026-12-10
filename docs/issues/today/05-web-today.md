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
- Coverage repair, reopen Undo and record-toggle tests (Dec 10, at b2b8eee5): vitest for
  features/today, features/tasks, features/reminders and the full `app.test.tsx`
  (`--testTimeout=120000`) pass 23 files, 448 tests; `tsc` for apps/web and e2e pass; biome is
  clean on changed files. Playwright (product, installed-task-journey): 13 passed, 1 skipped
  (desktop-only test on mobile), 0 failed.

## Catch-up with #509

#509 (`cooper/noh-59-ritual-resting-card`) merges to main on its own and brings the web
`DueRitualCard`. This PR does not integrate it yet. When #509 lands, the catch-up merge into this
branch does the following:

- Render `<DueRitualCard key={userId} userId={userId} onSettled={focusTodayContent} />` from
  `TodayPage` in `features/today/briefing.tsx`, above the loading, error and briefing states, so a
  due ritual still shows while the glance is loading or after it failed. `TodayPage` reads
  `userId` from the `me` query (`useQuery({ queryKey: ["me"], queryFn: api.getMe })`) and renders
  the card only once `me` has resolved. The card stays first, before the verdict `h2`.
- Move #509's `focusTodayContent` out of `app.tsx` into `features/today/briefing.tsx` beside
  `TodayPage`. When the card leaves it focuses the verdict `h2` (`.today-briefing__verdict`,
  which already has `tabIndex={-1}`), and falls back to `#main-content` with #509's temporary
  `tabindex` when no verdict is rendered (loading or error).
- Keep #509's removal of `BrowserRitual`. Keep the `DueRitualCard` import and drop the
  commitment-scope imports.
- Move #509's "card first in the real Today layout" `app.test` into `briefing.test.tsx` or a
  Today route test, asserting the card comes before the verdict.
- In `e2e/rituals.spec.ts`, keep #509's ritual flows but switch every "up next" / "Today's
  calendar" anchor to the region "Today briefing".
- Update `docs/design/pages/today.md` and remove "Not yet on web: the due ritual card".

## Follow-ups

- The ritual card is not on web Today; it arrives with #509 (see "Catch-up with #509").
- Web setup and the morning briefing setting.
- Handled for you is a count only.
