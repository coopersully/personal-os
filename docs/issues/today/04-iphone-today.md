# 04: iPhone Today briefing and ritual card

- **Status:** in review (#515)
- **Pull request:** #515, base #505
- **Decisions:** 3, 4, 5, 6, 9, 10

## Scope

iPhone Today reads only the glance. It shows, in order:

- the verdict line;
- needs you (up to 5 rows, tasks and reminders checkable in place with Undo);
- the daily checklist (up to 3 items, checkable in place);
- the next event with "Leave by …" or "Starts …";
- the money line and the handled count;
- a coverage footer: "Checked 6:10", "Not connected · Add Mail", "Couldn't check · Retry".

A resting ritual card never opens by itself, and skip takes one confirmation. Agent-only parts
(reasons, the yes/no decision stack) appear only when an agent is connected. The card dashboard and
the schedule timeline are removed.

## Acceptance

- Every verdict state renders, and a stale glance shows "Last checked".
- Checking an item writes to Tasks with Sonner and a 10-second Undo, with no inline result text.
- Pull to refresh shows the native spinner and one Sonner error on failure.

## Verification

- Focused vitest: 278 of 279 passed. The one failure was an unrelated Finances test that passed when
  rerun alone.
- `tsc` for apps/mobile, biome and the icon contract pass.
- Not run: the edited Playwright specs (`expo-workstation`, `installed-task-journey`), the simulator,
  a device and TestFlight.

## Follow-ups

- Ritual pre-fill with an agent has no API.
- Handled for you is a count only.
- The checklist follows the glance seam until the Tasks daily checklist lands.
- The ritual card should call `syncRitualLiveActivity` from #518 once both have landed.
