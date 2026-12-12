# 04: iPhone Today briefing and ritual card

- **Status:** in review (#515)
- **Pull request:** #515, base #505
- **Decisions:** 3, 4, 5, 6, 9, 10

## Scope

iPhone Today reads only the glance. It shows, in order:

- the verdict line;
- needs you (up to 5 rows, tasks and reminders checkable in place with Undo);
- the daily checklist (up to 3 items, checkable in place). A record already in needs you is left
  out of the checklist on the client too, so it never shows twice. The expanded glance includes
  the planning day's completions under a collapsed Done today control. The list stays hidden on
  an empty day. Only fresh, covered Tasks data with completions and no remaining work earns
  “Nothing left for today.” Both sections use the same check feedback and respect reduced motion;
- the next event with "Leave by …" or "Starts …";
- the money line and the handled count;
- a coverage footer: "Checked 6:10", "Not connected · Add Mail", "Couldn't check · Retry", and
  "Still syncing · last checked 6:10 · Retry" for a stale source. A check from an earlier day
  names it with the verdict line's day words ("last checked yesterday 6:10"). Each repair button's VoiceOver
  label is the whole line ("Mail, Not connected"); the action is the hint ("Add Mail", "Retry").
  Retry asks the workspace to sync (Mail and Calendar connectors, connected bank links) and then
  rereads the glance. Only a source that needs reconnecting gets Settings advice. A second tap on
  the same source while its retry runs is ignored.

A due ritual rests in the hero directly above the verdict line (below the date), so it comes
before the verdict, the decision stack and Needs you, and it shows even when the glance fails to
load. With no ritual due the card renders nothing and the hero is unchanged. It never opens by itself. Skip is one tap with no confirmation (Dec 8 rituals
decision 6). Answers, Done and Skip are saved one at a time at the latest revision; a revision
conflict rereads `/rituals/current` and reapplies once. The streak is a number only, with no
warnings and no week strip (decision 7). A failed ritual read raises one Sonner error.

Agent-only parts (reasons, the yes/no decision stack) appear only when an agent is connected; the
reason is also the row's VoiceOver hint. Answering a decision rereads the glance, decisions, Tasks
and Calendar, and a late answer never toasts or rereads in another account. The card dashboard and
the schedule timeline are removed.

### The weekly check-in left Today on purpose

The weekly check-in entry is no longer on Today. Today is the daily briefing only. The weekly
review still lives in the manager conversation (`apps/mobile/src/features/manager/conversation.tsx`,
the weekly review proposals and replies). Cooper's Dec 8 rituals spec
(`docs/design/redesigns/rituals/spec.md`) makes the Sunday plan a Tasks-owned ritual; when that
lands, its card returns through the shared ritual card, not a Today-only entry.

### Skip has no Undo

The ritual API has no un-skip: `POST /v1/rituals/occurrences/:id/actions` accepts snooze,
confirm_snooze, cancel_snooze, skip and complete, and a skip settles the occurrence and resets the
streak. There is no faithful inverse, so Skip shows one Sonner result without Undo.

## Acceptance

- Every verdict state renders, including `no_access` ("nohmi can't see your workspaces from here"),
  "Couldn't check Mail" from `uncheckedWorkspace`, and "Last checked yesterday 6:10" (the line is
  built with the current time).
- Checking an item writes to Tasks with Sonner and a 10-second Undo, with no inline result text.
  Reopening a checklist task has Undo too; that Undo completes through the shared Tasks completion
  contract (`useTaskCompletion`).
- The initial-load "Try again" is an explicit refresh: one Sonner toast from loading to outcome.
- Pull to refresh shows the native spinner and one Sonner error on failure.

## Verification

- apps/mobile vitest: 176 files, 2816 tests pass after merging #505 at 4b538ebd (which brings in
  main with the Mail widgets stack), including the briefing, Tasks and app-route tests.
- `tsc` for apps/mobile, biome and the icon contract pass.
- Expo Playwright (`PERSONAL_OS_E2E_RENDERER=expo`, Docker): `installed-task-journey` passes on
  desktop and mobile Chromium. In `expo-workstation`, the Today login step passes on both, and the
  desktop Mail reply and Calendar tests pass. The remaining failures fail identically on
  origin/main at 7bc4c6ac: Mail decisions ("More decision actions" not found) on desktop and
  mobile, and the mobile Mail reply (the draft save request never arrives). 515 does not change
  those screens.
- Not run: the simulator, a device and TestFlight.

## Follow-ups

- Ritual pre-fill with an agent has no API.
- Handled for you is a count only.
- The ritual card should call `syncRitualLiveActivity` from #518 once both have landed.
- Skip Undo needs an un-skip ritual action in the API (restore the occurrence to pending and its
  streak).
- The Sunday plan returns as a Tasks-owned ritual per the Dec 8 rituals spec.
