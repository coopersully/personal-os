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

- Every verdict state renders, including stale.
- Completion goes through Tasks and Reminders with one Sonner toast and Undo, and no inline result
  text.
- An unconnected calendar never reads as an empty schedule.
- No timeline renders.
- A completion control stays focusable while pending (aria-disabled), and focus moves to the next
  row's control, the section heading or the verdict when the completed row leaves.
- Reminder writes carry `expectedUpdatedAt`; Undo guards on the version the write returned.
- Late task or reminder results for a replaced account are dropped, including Undo.

## Verification

- Focused vitest: 33 of 33 passed (briefing, task completion, edge components, shell helpers).
- `tsc` for apps/web, the icon contract and the theme contract pass.
- The full `app.test.tsx` was not green on the loaded host. 8 Finance and navigation tests failed the
  same way on the base branch, and one Tasks test timed out. These are to be confirmed against
  current main before merge.
- Not run: e2e specs and a visual check against a live API.

## Follow-ups

- The ritual card is not on web Today; it arrives with #509.
- Web setup and the morning briefing setting.
- Handled for you is a count only.
