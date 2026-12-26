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
- [x] Reject overlapping check-offs for one item in a session, allow retry after failure and
  preserve other rows and newer revisions when refresh and completion finish in either order.
- [x] Withhold the saved count on an account mismatch. Recheck session loss on timeout and
  invalidate buttons on sign-out, including sign-out during completion.
- [x] Default to counts while locked under the [privacy contract](../../product/master-design.md).
  Hide title, upcoming text and check controls. Prompt on sign-out.
- [x] Use [personal assignments](../../specs/friends-and-shared-projects.md), including scheduled
  work and previous unfinished items. Do not claim a clear day on incomplete data.
- [x] Preserve today-first ordering, task-only prior-day late labels, three visible rows,
  “N left”, “N more”, “clear for today” and the nearest deadline within three days on medium.
- [x] Check calendar rollover including both daylight-saving transitions.
- [x] Verify both completion request bodies, generated row links and app routing in tests.
- [ ] Place both sizes on an iPhone and exercise sign-out, locking an existing timeline, check-off,
  row and header links, History recovery and refresh alongside Mail, Calendar and Rituals.
- [x] Self-review and publish the existing draft against main. Confirm the head, diff and checks.
- [ ] Obtain independent review, required CI and full candidate verification before merge.
  The Markdown exception does not change the repository’s metadata gate.

## Decisions

- Use the personal Tasks workspace for a full count across both kinds. Read open
  due and reserved work in device time, including assigned tasks. Keep the briefing’s separate
  registration when its branch lands. The checklist uses no new group, target or backend.
- The current privacy default supersedes the early proposal to display cached titles when locked.
  A locked session or a network failure with a matching session can show the count. A
  mismatched or unverifiable session gets no count. A complete refresh is needed for actions.
- Both widget sizes share a per-process guard keyed by session, kind and item. Server revision
  checks remain necessary across processes, extension restarts and lost responses.
- The app owns recovery through History. Server revision checks reject edits or reassignments
  since the last refresh. WidgetKit may defer refresh and a lost response can follow a committed
  check-off. See the [native boundary notes](../../../apps/mobile/README.md#widgets-and-siri).

## Verification and dependencies

The original timeout probe switched from A to B and returned A’s actionable title. The original
23:45 New York rollover probe returned +75 and −45 minutes on the 2026 transition days.
The corrected tests reject the switch and yield +15 minutes on both dates.

### Session and duplicate check-off pass

- On `fe9b98fb`, overlapping taps sent two requests and a slow read could restore a completed
  row. A mismatched Keychain or sign-out during timeout could expose the previous count.
  The reverse-order regression also caught an acknowledged row surviving an unrelated edit.
- `swift test --package-path apps/desktop/macos --jobs 1 --filter TodayChecklist` passed all
  31 tests (23 request tests and 8 model tests). Two overlapping taps produced one request.
  A deliberate retry after a failure sent a second request.
- Strict Swift format lint and `git diff --check` passed. A single-worker
  `xcrun --sdk iphonesimulator swiftc -typecheck` passed for the checklist widget and shared
  session sources targeting arm64 iOS 17. No signing, simulator launch or device changes.
- The [previous metadata check](https://github.com/coopersully/personal-os/actions/runs/49000789163)
  reported draft source verification and Work map validation. The tracking change belongs to
  [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).

### Earlier evidence and remaining checks

- Swift format lint and Biome passed for the changed Swift, JavaScript and TypeScript files.
- Compiled and linked all extension sources for the arm64 iOS 17 simulator with
  `xcrun --sdk iphonesimulator swiftc -application-extension -emit-library`. This does not
  verify app embedding, signing, App Group access or placed-widget behavior.
- Inspected small, medium, signed-out, count and redacted states in offline macOS SwiftUI
  renders with injected family, substitute accent and plain labels in place of links.
- `bash .codex/scripts/check.sh` passed. A one-worker Vitest run passed 169 tests in six
  mobile suites for session handoff, extension groups, routing, editors and completion.
- The shared verification runner returned exit 75 before starting the local PostgreSQL test
  and API type check. The earlier [hosted run](https://github.com/coopersully/personal-os/actions/runs/49000777902)
  passed the six Node shards and Node quality. Local results remain unverified.
  - [ ] Run `pnpm exec vitest run --maxWorkers=1 apps/api/src/tasks/sharing-service.integration.test.ts`
    and `pnpm --filter @personal-os/api typecheck` under shared admission when available.
- The published implementation at `3cf5a746` matched the local 14-file diff against
  `409f1dad`. GitGuardian passed. The [CI run](https://github.com/coopersully/personal-os/actions/runs/48999508922)
  and [metadata run](https://github.com/coopersully/personal-os/actions/runs/48999554882) were
  queued at first inspection. Check the linked draft for the latest revision and required gates.
- No full `pnpm verify`, production access or live account tests. Outstanding device and
  verification checks above remain release blockers.

## Review follow-ups, December 17

Fixed in this change after review: the timeline always includes the next midnight, day boundaries
are normalized to the real start of day across clock changes, and the time-format test fixes its
locale.

Accepted for now and tracked here. None loses data, and check-off stays guarded by the server's
permission and revision checks; each can leave the list stale or incomplete until the next refresh.

- [ ] Add a collection version to the task-workspace response and cursor, and fail a paged read
      when it changes, so a task that moves across the cursor during a read cannot be missed.
- [ ] Read due and reserved work as one consistent query, so an edit that swaps a reservation for a
      deadline between the two reads cannot produce a false "clear for today".
- [ ] Record a session refusal against the session generation even when no snapshot is cached, so a
      slower refresh cannot publish after a 401.
- [ ] Order overlapping refreshes, so a later read is not replaced by an older one that wrote first.
- [ ] Bind the checklist cache and buttons to the app's handoff generation, as the Today widget
      does, instead of the repeatable origin-and-token marker.
- [ ] After a timed-out check-off on a task assigned from a shared project, point the person to that
      project, since personal History does not list it.

## Follow-ups not built

In the plan's build order, each as its own stacked draft:

- Lock Screen widgets that hide task titles.
- Siri and Shortcuts: "what's left today in nohmi" and "complete (task) in nohmi". Adding a task
  goes through the app-wide "add to nohmi" phrase, because Apple allows 10 App Shortcuts per app.
- A "new task" control.
- A Mac menu bar item, after the iPhone widgets.
- A week-plan widget, after [NOH-185 — Sunday planning](https://linear.app/nohmi/issue/NOH-185).

Decided against for the first version: a Live Activity and an Apple Watch app.
