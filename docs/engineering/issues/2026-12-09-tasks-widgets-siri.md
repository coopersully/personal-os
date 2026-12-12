# iPhone Tasks checklist

[PR #508 — iPhone checklist](https://github.com/coopersully/personal-os/pull/508) is a draft against
main. This Markdown checklist tracks the assignment. The related
[NOH-186 — Daily checklist card that clears](https://linear.app/nohmi/issue/NOH-186) remains background.
The [December 7 plan](https://claude.ai/artifact/AvLfEv8Jzboqd5cLGRu2ii) also covers
[PR #499 — Mac checklist](https://github.com/coopersully/personal-os/pull/499).

## Acceptance and delivery

- [x] Reconcile the shared widget target, retaining Mail, Calendar and the Ritual Live Activity.
- [x] Keep the small and medium Tasks checklist distinct from
  [PR #517 — Today briefing widgets](https://github.com/coopersully/personal-os/pull/517).
- [x] Test and fix account switches on success, timeout, lock and completion. Bind every intent
  to its snapshot, reject stale actions and clear refused sessions on read and write.
- [x] Default to counts while locked under the [privacy contract](../../product/master-design.md).
  Hide title, upcoming text and check controls. Prompt on sign-out.
- [x] Use [personal assignments](../../specs/friends-and-shared-projects.md), including scheduled
  work and previous unfinished items. Do not claim a clear day on incomplete data.
- [x] Preserve today-first ordering, task-only prior-day late labels, three visible rows,
  “N left”, “N more”, “clear for today” and the nearest deadline within three days on medium.
- [x] Check calendar rollover including both daylight-saving transitions.
- [ ] Verify guarded one-tap completion for both kinds, row and Today links and in-app recovery.
- [ ] Test, review, document limitations and publish the existing draft. Verify GitHub checks.

## Decisions

- Use the personal Tasks workspace for a full count across both kinds. Read open
  due and reserved work in device time, including assigned tasks. Keep the briefing’s separate
  registration when its branch lands. The checklist uses no new group, target or backend.
- The current privacy default supersedes the early proposal to display cached titles when locked.
  Only the count can cross a locked or offline fallback. A complete refresh is needed for actions.
- The app owns recovery through History. Server revision checks reject edits or reassignments
  since the last refresh. WidgetKit may defer refresh and a lost response can follow a committed
  check-off. See the [native boundary notes](../../../apps/mobile/README.md#widgets-and-siri).

## Verification and dependencies

The original timeout probe switched from A to B and returned A’s actionable title. The original
23:45 New York rollover probe returned +75 and −45 minutes on the 2026 transition days.
The corrected tests reject the switch and yield +15 minutes on both dates.

- `swift test --package-path apps/desktop/macos --jobs 1 --filter TodayChecklist` passed all
  22 tests, including stale button replay, both completion bodies, refusal and timeout.
- Swift format lint and Biome passed for the changed Swift, JavaScript and TypeScript files.

Widget placement, device privacy, API integration and final delivery gates remain open.

## Follow-ups not built

In the plan's build order, each as its own stacked draft:

- Lock Screen widgets that hide task titles.
- Siri and Shortcuts: "what's left today in nohmi" and "complete (task) in nohmi". Adding a task
  goes through the app-wide "add to nohmi" phrase, because Apple allows 10 App Shortcuts per app.
- A "new task" control.
- A Mac menu bar item, after the iPhone widgets.
- A week-plan widget, after [NOH-185 — Sunday planning](https://linear.app/nohmi/issue/NOH-185).

Decided against for the first version: a Live Activity and an Apple Watch app.
