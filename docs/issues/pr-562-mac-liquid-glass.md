# Mac Liquid Glass follow-up

[PR #562 — Refine Mac workspaces with native Liquid Glass](https://github.com/coopersully/personal-os/pull/562)
tracks the Mac main window on `cooper/mac-liquid-glass` against `main`. This checklist
replaces Linear for this assignment by request. Keep the PR in draft.

## Acceptance checklist

- [x] Reconcile the published branch, base, discussion, review threads and checks.
  The original head `706b6323` contained `409f1dad`. The only comment reported
  skipped draft review and no threads required action.
- [x] Review the [Mac UX audit](../engineering/mac-liquid-glass.md), including
  the research, 11 baseline comparisons and 11 additional demo states.
- [x] Address the [first Node shard failure](https://github.com/coopersully/personal-os/actions/runs/48954439554/job/150569047479).
  Isolate the 15 s app test timeout without removing expectations or increasing timeouts.
- [x] Review the complete diff for behavior outside the Mac window, stale
  native responses, action labels, contrast, keyboard focus and layout changes.
- [x] Exercise the remaining narrow and overlapping states, including calendar
  collisions, Mail recovery, search dismissal, menus, editors and chat drafts.
  Preserve a usable keyboard path, visible focus and the original actions.
- [x] Add regressions, run focused tests and check formatting, lint, types,
  builds and the packaged app with local demo data.
- [x] Inspect the staged diff and retain the existing draft and base. The
  [published diff](https://github.com/coopersully/personal-os/pull/562/files)
  includes this checklist as the Work map task.

## Decisions and dependencies

Follow the [design system](../design/system.md) and
[workspace switching contract](../design/pages/workspace-switching.md).
Keep the surface treatment specific to the Mac window. Use the local demo
without live mail, financial actions or changes to system settings.
The original [CI run](https://github.com/coopersully/personal-os/actions/runs/48954439554)
passed lint, repository contracts, the Node build and five test shards.
The failed shard passed 2,038 of 2,039 tests and prevented combined coverage.

The timeout combined ten app mounts. Eight independent cases preserve the
assertions, including deferred mutations, desktop pinning and redirects.
The original test passed locally in 3.14 s. With the cases split, the local
shard replay passed 2,049 tests in 163 files in 314.42 s. The
[first shard](https://github.com/coopersully/personal-os/actions/runs/49004515962/job/150756272202)
also passed on GitHub.

- [Calendar](../design/pages/calendar.md) keeps five simultaneous events
  selectable. One pixel for the day rule and two insets per lane preserve
  24 px of width per event. Focus or hover reveals the full name and time.
- [Mail](../design/pages/mail.md) keeps focus on the row in a split view.
  Opening a conversation in a single pane focuses Back. Returning restores
  the row, even when the splitter reappears.
- Collapsing the sidebar with the rail hidden should leave the separator
  focused. ArrowRight should reopen the sidebar.
- AppKit accepts the packaged origin and a debug-only local development
  origin. Only the current successful reply may hide a web action, even
  when resizing reproduces earlier geometry. A failed menu leaves unrelated
  controls intact. Local web actions remain usable if a decoration fails.

## Verification at 89aa3f6d

- [x] The first targeted run exposed focus on the splitter after Back.
  The corrected single-worker run passed all 19 selected Vitest cases,
  including all eight extracted cases and the rejected native reply paths.
- [x] Repository contracts passed, including 27 desktop release tests.
- [x] `pnpm exec vitest run --maxWorkers=1` passed 427 tests in 20 suites in
  193.18 s. All 277 app cases passed. The eight extracted cases took 303–667 ms
  each. The run also covered draft preservation, Mail recovery, search, chat,
  Calendar, settings, Today and web fallback.
- [x] Web TypeScript and desktop `tauri info` passed via their package type
  checks. `pnpm lint` passed with 502 warnings. Biome checked the changed
  TypeScript files. Strict Swift formatting and `cargo fmt --check` passed.
- [x] `swift test --package-path apps/desktop/macos --jobs 1` passed all
  172 tests. The three glass checks also passed in isolation, covering
  origin handling, viewport scaling and invalid geometry or labels.
- [x] `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -j 1 -- --test-threads=1`
  passed all 93 tests. The production Vite build transformed 4,002 modules.
  Vite reported a deprecated plugin option and large chunks.
- [x] `pnpm exec tsc --noEmit -p e2e/tsconfig.json` passed. Playwright ran
  12 checks with one worker against a temporary fixture database. Both
  desktop and mobile Chromium passed the three Mac layout scenarios at
  1100 px with reduced motion and increased contrast, plus the three ordinary
  header layouts at 320, 390 and 1100 px. The Mac tests simulate a declined
  native draw. The run took 2.3 minutes. The fixture login emitted a
  duplicate React key warning for sibling Today cards also present on
  the base branch. It occurred in both layout modes.
- [x] `tauri build --debug --bundles app --ci` produced a 68.70 MiB app with
  an isolated identifier, scheme and local demo server on macOS 27.2.1.
  The updater dependency reported a deprecation and an unused field.
  No release bundle or production data was used.

### Packaged app walkthrough

- [x] Mail opened at 34%. With chat open, Return on the reservation focused
  Back. Return again focused the reservation. Closing chat restored 34%.
  Compose focused Manage accounts. Escape restored Compose.
- [x] Command-F scoped search to Tasks, Calendar and Settings. The task editor
  had one Cancel and one Save changes in the accessibility tree. Cancel
  restored the opening row. Escape dismissed the native account menu
  without changing the route.
- [x] Calendar showed a focus outline and full name and time for a narrow
  appointment. The first build lost focus after details dismissal. A new
  regression failed on document focus, then passed with the opener retained.
  In the rebuilt app, Escape returned to Design critique, Tab advanced to
  Roadmap check-in, Return opened it and Escape then Tab reached Partner
  launch sync. Cancelling creation returned to New event.
- [x] Two unsent lines survived Tasks → Calendar → Tasks. Clearing the demo
  draft disabled Send. No message was sent.

## Focused Mac follow-up

- [x] Confirm the draft still targets `main` at `409f1dad`. At `89aa3f6d`,
  [all six Node shards, Node quality, build, lint and contracts](https://github.com/coopersully/personal-os/actions/runs/49004515962)
  passed. The [source gate](https://github.com/coopersully/personal-os/actions/runs/49004515962/job/150800835756)
  reported draft-only verification. The [metadata gate](https://github.com/coopersully/personal-os/actions/runs/49005238728/job/150731159563)
  also rejected the Work map.
- [x] At 390 px, Command-F opens search through the visible button even when
  the combobox includes a hidden form input. Escape returns focus to Search
  Tasks and preserves the route. Leave dialogs and disabled controls alone.
- [x] Return focus to the native menu opener on dismissal if focus fell back
  to the document. Preserve a newly focused control and ignore a late choice
  if the opener became unavailable.
- [x] Keep browser menus and Mail layout when the bridge lacks a callable
  `postMessage`. With a working bridge, Mail still recovers its 34% split.
- [x] Keep marked user content and editable text out of native button labels,
  even when the text matches an allowed command such as Save. Restore the
  web label as soon as the button becomes ineligible for decoration.
- [x] Five targeted cases failed before the corrections. Afterward,
  `pnpm exec vitest run --maxWorkers=1` passed all 30 tests in the glass,
  workspace search and Mail layout suites in 9.00 s. `pnpm exec biome check`
  and no-emit TypeScript diagnostics passed for all four changed TypeScript
  files. `pnpm lint:imports` passed all three tests and the import scan.
  This pass used static inspection and simulated DOM and bridge behavior.
  The packaged walkthrough above predates these corrections.

## Mobile alignment and Mac performance

- [x] Merge `main` at `4777c040`. The merge was clean. The existing Work map
  passed the repository validator after [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
- [x] Follow the [mobile picker](../../apps/mobile/src/components/workspace-picker.ios.tsx)
  and [profile menu](../../apps/mobile/src/components/workspace-header.tsx).
  Move Messages and Settings into the account menu. Replace pinning with a
  single visible avatar in the rail or app bar. Remove the pin permission.
- [x] Animate a native rail highlight on destination changes, select on
  release and anchor the icon menu to the compact workspace button.
- [x] Restore trailing floating creation, including Calendar. Keep WebKit
  keyboard controls and native system glass on supported Macs.
- [x] Preserve chat width and draft through drag, keyboard and button collapse.
- [x] Check the revised desktop behavior, packaging and render cost.
  The first focused run passed 92 of 94 cases. Corrected the stale Calendar
  placement expectation and restored the compositor's original corner limit.
  The new rail test sends 100 pointer moves within one destination without
  adding a frame request. Entering a different link moves just one lens.
  AppKit reuses the button artwork and skips unchanged button updates.
- [x] Run `swift test --package-path apps/desktop/macos --jobs 1 --filter GlassTests`.
  All four passed, including the new workspace tint constraints. Strict Swift
  formatting passed. The Vite build transformed 3,999 modules. A first
  package run overlapped test edits, so the final `tauri build --debug --bundles app --ci`
  ran again with stable sources. The bundle measured 68.76 MiB. All 24 bundled
  icon and sound files matched their source bytes. Vite reported large chunks,
  a deprecated option and a redundant dynamic import. The updater retained two warnings.
- [x] Run the Mac keyboard group in `e2e/desktop-settings.spec.ts` with one
  Playwright worker and isolated fixtures. All ten cases passed across desktop
  and mobile Chromium at 1100 px with reduced motion and increased contrast.
  The first run logged two Mail resize delivery warnings. After batching
  reader layout in the next frame the same ten tests passed in 1.5 minutes
  with zero resize warnings. The prior Today fixture key warning remains.
- [x] Exercise the debug app on macOS 27.2.1. Dragging Calendar to Tasks
  changed the route. The bottom avatar exposed Messages and Settings.
  Minimizing the rail moved the account control into the header. The native
  picker restored the rail and focus returned to Tasks. The final build
  reopened signed in. Dragging the chat edge to the right closed the pane
  and focused Open agent chat. Return restored the pane. Calendar's round
  action remained at the trailing corner. No record edits or messages were
  needed. Sustained frame rate, total memory across WebKit processes and
  cold-launch performance remain unmeasured.
- [x] Run focused Vitest with one worker. The first expanded run passed
  100 of 101. The reader test expected an immediate write. It now checks
  that two deliveries share one frame, 64 px becomes 96 px after that frame
  and cleanup cancels a pending write. All 101 tests in eight suites passed
  in 41.68 s. Four selected app tests passed in 8.92 s. The Mail tests
  emitted a React test warning about toast updates outside `act`.
  Biome checked 14 changed files with 23 warnings and two suggestions.
  Git whitespace checks passed. The web and E2E no-emit TypeScript checks
  passed. `pnpm lint:imports` passed three tests and the import scan.
  `pnpm test:desktop-release` passed 27 tests.

## Conversation, Today and task refinements

The [Mac design rules](../design/system.md) and
[mobile conversation](../../apps/mobile/src/features/manager/conversation.tsx)
guide this pass. The two reply references distinguish adjacent and older
parents. Preserve the existing connection, identity, permissions and mutation
contracts.

- [x] Share bubble layout with mobile and the desktop conversations.
  Keep nearby replies linked and show an excerpt for older parents. Follow
  new messages until the reader scrolls away. Animate active work separately
  from queued requests. Keep verified phone details inside Chat information.
- [x] Move desktop workspace reviews into chat. Reuse the review session and
  its mutation guards. Keep explicit review deep links and avoid a duplicate
  Today decision stack. The active session remains separate from message sending.
- [x] Preserve a draft through dock, float, minimize and reopen. Floating
  chat stays inside the main window. Give the minimized action, date picker
  and creation controls one native glass container. The initial 52 px
  targets were resized in the shared layout follow-up below.
  Match the profile glyph and account destinations to mobile. Fade content
  scrollbars on idle and keep the contrast fallback.
- [x] Move weather above commitments. Replace the collapsed timeline with a
  wrapping time and title. Group task rows and animate actual removals,
  with different treatments for trash and restore. Respect reduced motion.
- [x] Inspect isolated screenshots at 1,100 and 1,440 px. The long title
  wrapped at the narrower width. The first floating view showed task text
  through the panel. The corrected panel has an opaque backing. Retested
  both reply styles, the expanded timeline and the aligned minimized actions.
  The first expanded fixture omitted calendar blocks. A complete fixture
  passed both new Playwright scenarios in 32.9 s.
- [x] Fix the duplicate React key on adjacent Today demo cards. Recheck
  focus against the current launcher after Home replaces the toolbar button.
  The initial focused run passed 180 of 181 tests. All 69 cases in the
  follow-up group passed, including scrolling, disclosure, inline review,
  task animation, mobile chat and keyboard focus.

- [x] Run the final focused checks with one worker. Vitest passed 210 tests
  across 16 suites in 40.37 s and eight app cases in 12.43 s. Playwright
  passed 14 Mac layout and keyboard cases in 2.0 minutes across the two
  Chromium projects. The duplicate key warning did not recur. The chat
  transition case used motion. The other cases requested reduced motion.
- [x] Pass the web, mobile, client-features and E2E no-emit TypeScript
  checks, import boundaries, 27 desktop release tests, four Swift glass
  tests and strict Swift formatting. Biome reported 25 warnings and eight
  suggestions on the changed TypeScript and glass stylesheet. React test
  warnings about updates outside `act` remain.
- [x] Package the 68.79 MiB Mac debug build and inspect the signed-in
  Today window. Float chat, minimize it, restore it with Return and dock it.
  Open Chat information, check the setup and documentation links, then
  dismiss with Escape. Focus returned to the button and the phone details
  disappeared. Expand and collapse the schedule. Leave Today open.
  The walkthrough did not send a message or change a production record.
  Vite and updater warnings remain. Browser fixtures check fallback layout,
  not glass compositing or sustained frame rate.

## Shared Mac chat layout and controls

The [mobile conversation](../../apps/mobile/src/features/manager/conversation.tsx)
and [design system](../design/system.md) guide this pass. The shared setting
supersedes the initial workspace-specific visibility defaults.

- [x] Share docked, floating and minimized preferences across workspaces.
  Default to the trailing bottom corner, 72 points above the window edge.
  Reserve the visible rail on the left. The opposite corner resizes the
  window. Both handles take arrow keys. Persist only geometry and mode.
- [x] Put the general, Mail and Finance composer and decision tabs in the
  same layout. Share bubble rendering and message parsing with mobile.
  Keep domain-owned actions, authorization and send destinations. Suppress
  empty rows, retain usable links and avoid inventing missing Mail metadata.
- [x] Reduce action buttons to 44 points. Tint primary glass, keep neutral
  controls in the same native group and preserve the web fallback.
- [x] Reproduce the top-left overlap. The first pointer test could move to
  that corner but selected sidebar text on the next drag. Raise the pane
  above the sidebar and below menus. Both focused Chromium scenarios then
  passed. Inspect the fixture captures at 1100 × 844 for the expanded tab,
  resized window, trailing buttons and cross-workspace alignment.
- [x] Resolve two web type errors from the first pass. Only draw Mail
  dates and delivery states when present. Use a neutral icon for Knowledge.
  Keep the decision dock reachable before messaging setup and keep private
  history out of the locked pane. Web TypeScript, import boundaries and all
  145 tests across 12 conversation, Mail and review suites passed.
- [x] Build the 68.81 MiB debug bundle and reopen signed in on Today.
  Float on Today and switch to Tasks. Verify the move and resize buttons
  and the collapsed decision tab preceding Send. Minimize to the focused
  launcher, press Return and confirm the floating handles reappear. In
  Tasks, Command-F opened search, Escape collapsed it and Tab focused
  Filters. Return to Today in floating mode. No production messages,
  decisions or task changes were submitted.
- [x] Pass 240 tests in 18 focused suites and eight selected app tests.
  Together with the 145-case run, these covered 319 distinct Vitest cases
  after deduplicating the six overlapping suites. All four Swift glass and
  27 desktop release tests passed. Strict Swift formatting and the mobile,
  client-features and E2E type checks passed. Biome checked 30 files with
  22 warnings and four suggestions. React act, Vite and updater warnings
  remain. No full verification or signing was attempted for this draft.
- [x] Repeat the focused checks after the source changed mid-run. All
  16 Mac keyboard and layout checks passed in 2.4 minutes across desktop
  and mobile Chromium with one worker. They include dragging, resizing,
  changing workspaces, reload and constraining the window to 950 × 456.

At this checkpoint chat still waited for the full review snapshot.
The December 13 follow-up below supersedes that implementation. The
[review session contract](../design/pages/reviews.md) continues to apply
to explicit workspace sessions. A native accessibility tree confirms
control order and roles.
The isolated browser checks supply the geometry and drag evidence.

## Remaining evidence

- [ ] Repeat narrow Command-F, Escape and native menu dismissal with the
  keyboard on the next packaged candidate. Check where the next Tab lands.
- [ ] Verify a complete run on a review candidate.
  The [draft checks](https://github.com/coopersully/personal-os/pull/562/checks)
  track the published head. The [draft workflow](../engineering/delivery-verification.md)
  defers desktop and browser jobs and cannot satisfy `CI required`.
- [ ] Obtain independent acceptance and complete candidate verification
  before merge. This draft has no merge authorization.
- [ ] Before release, check the signed build, the fallback on older macOS,
  system contrast changes and actual VoiceOver announcements. A keyboard
  walkthrough and an accessibility tree can verify focus and control names.
  They cannot establish the spoken experience.

Live mail delivery remains unverified. The local demo has no real sender.
Use the isolated compose and recovery tests as evidence for this change.

## On-demand decisions and shared Today layout

Sources include the [review contract](../design/pages/reviews.md),
[Today contract](../design/pages/today.md), [iPhone briefing](../../apps/mobile/src/features/briefing/today.tsx)
and [dashboard revision rules](../../packages/domain/src/today-dashboard.ts).
The existing draft targets main. This pass does not change any API or
perform a live decision, send or layout edit.

- [x] Replace the chat session's full snapshot walk with the first available
  decision and bounded cursor reads. Test large queues, partial reads,
  stale cursors and guarded writes. Keep explicit review links working.
- [x] Connect two-choice swipe cards to the composer. Use a consistent
  hand, compact details and matching corners. Check small windows, long
  evidence, keyboard and reduced motion.
- [x] Restore the shared dashboard controls on iPhone and Mac. Keep the
  mobile briefing and sky preview. Use the existing server date, revision
  and slot rules. Test moves, pinning, conflict recovery and hidden cards.
- [x] Check the desktop layout, focused suites, production-connected Mac
  package and the existing draft. Do not change live preferences or decisions.

Chat starts with one ten-item request. The previous loop would walk
150 pages for 1,500 reviews in one workspace. With isolated API responses the new
dock showed the first item without following a cursor and displayed item
11 after one more request. The server still computes its initial
snapshot. The request count does not establish production latency.
The phone's bounded yes/no schedule proposals load independently.
A left or right swipe matches the visible choice. The direct answers
follow-up below supersedes the initial handoff for clipped questions.

Both clients read the same dated preferences on focus and every 30 seconds
while active. A drag or menu move pins the destination. An automatic
weather card outside the server list must be shown before it can be
pinned. If the second write conflicts the first can persist. A fresh
read recovers the actual order. Hidden pins still reserve their positions.
A phone running the earlier build needs an update. Device-to-device
propagation and live changes remain unverified.

- [x] Reproduce the earlier [three Reminders failures](https://github.com/coopersully/personal-os/actions/runs/49164489114/job/151240815034)
  with one worker. All three failed with the old list, then passed after
  keying the task stack by query. No test timeout or assertion changed.
- [x] Remove the [three disallowed shadow declarations](https://github.com/coopersully/personal-os/actions/runs/49164489114/job/151240814955)
  and use shared radius tokens. Theme, token, icon and import checks passed.
- [x] Inspect the small floating pane and Today in Chromium. At 950 × 368,
  the original locked-message placeholder was clipped. The new one-line
  link and all dock controls fit. At 1,440 px the weather tile has one
  surface and the long event wraps. Drag, reload, unpin and docking by
  menu used the expected date and three successive revisions.
- [x] Run 193 focused Vitest cases across 17 suites, 27 desktop release
  tests and the web, mobile, client-features and E2E TypeScript checks.
  All passed. React act, Vite and updater warnings remain.
- [x] Reopen the 68.81 MiB Mac debug app with the production API.
  The signed-in Today view exposed Schedule, Weather and Tasks controls.
  At that checkpoint the live queue exposed Next decision, Later, Review and details.
  Escape returned focus from the visibility menu to Cards. No production
  decision, layout edit or message was submitted. This check establishes
  control availability, not animation quality or VoiceOver speech.
- [x] Repeat the one-worker Mac keyboard group after moving dock animation
  and transcript scroll writes out of resize delivery. All 20 cases passed in
  2.9 minutes in desktop and mobile Chromium. The earlier observer loop
  warning did not recur. The floating draft case now asserts no page errors.
- [x] Run `pnpm lint`. It passed with 499 warnings and 124 informational
  diagnostics across the repository. Changed-file Biome checks reported
  22 existing warnings in the browser test file. The Markdown Work map
  check passed. See [draft checks](https://github.com/coopersully/personal-os/pull/562/checks)
  for the hosted result. Full candidate verification is still outstanding.

## Direct chat answers and transfer evidence

- [x] Compare signed-in review sources with the mobile decision cards and
  shared decision API. Keep identifiable production evidence out of this record.
- [x] Replace the chat detail handoff with in-place answers. Show transaction,
  amount, account, date and signed movement. Declining a transfer must never
  dismiss a case or silently choose a replacement category.
- [x] Resolve missing signed direction from validated provider evidence on
  demand. Test missing, conflicting, stale and unsupported evidence and keep
  failed writes recoverable. No source admission or live review writes.
- [x] Unify floating and attached inputs. Verify mode icons, toolbar presence,
  keyboard restoration, compact geometry and the earlier Mac CI failures.
- [x] Recheck the package, reopen the app and update the existing draft.

### Direct answer evidence

- Compared the signed-in backlog, transaction and finance inbox reads against
  the mobile finance choice editor, the shared decision receipt, the finance
  service and the provider evidence contract. A review count and a transaction
  count describe different sets. Older transfers can have only an unsigned
  magnitude and no currency. Read-only samples confirmed both directions.
  A multi-record read hit the provider byte limit. The app requests only the
  displayed transaction and checks the result against a fresh ledger revision.
  No personal identifiers, amounts or account details are recorded here.
- A category covering the entire amount can already exist on an unresolved
  transfer. One matching personal allocation is eligible for a direct choice.
  A split or reimbursement can receive a note without replacing the breakdown.
  An inbox answer checks the exact saved history as on mobile. Other questions
  can remain open after an answer. Retry never admits source data to the ledger.
- Fixed the [hosted Mac failures](https://github.com/coopersully/personal-os/actions/runs/49168729214/job/151254357053)
  in the app fixture. A missing Today read triggered connection recovery and
  blocked keyboard interaction. The three cases failed before the fixture fix
  and passed afterward without relaxing the assertions or timeouts.
- The broader local run passed 228 tests in 19 suites and 27 desktop release
  checks. The follow-up ran 27 focused cases in four suites, including both
  signed directions, missing and contradictory evidence, failed writes, lost
  responses, protected allocations, saved category and keyboard behavior.
  The runs overlap. An earlier test confused budget and review category
  fields. The corrected assertion targets the review dialog. A second failure
  caught No being blocked during a source read. It now opens the picker
  immediately while Save waits for verified direction.

- All eight focused Playwright checks passed in 1.4 minutes on desktop and
  mobile Chromium with one worker. The first run exposed a missing fixture
  account type. One Vite startup failed before sign-in. Comparing the input
  mid-focus transition also produced a timing failure. Both modes now compare
  the same resting state. The 950 × 368 fixture showed merchant, account,
  amount, date, sign, both choices and an inline category selector. Inspected
  the preview and editor visually. The mock received one revision-bound write.
  The queue test paged a long reason without opening a dialog.
- Web and E2E TypeScript passed. Repository lint passed with 499 warnings
  and 124 informational findings. Changed-file Biome reported 23 existing
  warnings. The production-origin debug app built at 68.81 MiB with Vite
  and updater warnings. Startup waited for the macOS local key store, then
  reopened signed in. The old card showed Later and Review. Its replacement
  showed currency, direction and enabled Yes and No in both attached and
  floating modes. Only the floating header offered Dock in picture-in-picture.
  A separate read of the visible transaction confirmed the sign against its
  exact account, revision, amount and date. Restored sidebar mode.
- Integrated main through `3ee3bc77` without conflicts. The last upstream
  change affects verification policy and tooling only. The app inputs did
  not change. The draft targets main and uses the Markdown Work map.
- [ ] Before merge, obtain full verification and independent review. See
  [hosted checks](https://github.com/coopersully/personal-os/pull/562/checks).
  Production writes were deliberately excluded. Read-only samples do not
  establish coverage for every historical import. Provider or source gaps
  can still prevent recategorization. No background backfill, release signing,
  deployment or VoiceOver speech verification was performed.

### Packaged Mac visual follow-up

- [x] Keep a bottom-following transcript anchored through pane and decision
  resizes without moving a reader browsing older messages.
- [x] Remove repeated generic finance notices from the embedded transcript.
  Preserve original Messages history, direct links, replies and specific alerts.
- [x] Keep short event labels inside their timeline slots and align the Today
  schedule actions. Verify the narrow layout and reopen the updated app.
- [x] Keep the current-time rule behind events and avoid drawing the clock
  over an axis label. Distinguish pending from missing currency.

- Reproduced the scroll jump with a decision open in native WebKit. A
  resize can dispatch a scroll before layout observation. The scroll hook
  now distinguishes that sequence from browsing older messages. Chromium
  passed the original sequence both before and after the fix. The hook
  test explicitly delivers the out-of-order events.
- Matched the generic system notice generated by the finance notification
  policy only when the embedded composer has a decision dock. The full
  conversation still renders the notices. No stored data was changed.
- A long 19-minute event failed the bounds check before the CSS change.
  The Mac timeline now budgets title, time and location lines according
  to the actual space in the event. The expanded menu and collapse
  control centers must align within one pixel.
- Passed 62 focused tests in eight suites, web and E2E TypeScript and
  repository lint (498 warnings and 125 informational findings).
- Ten Playwright cases passed with one worker across desktop and mobile
  Chromium, including chat resizing, manual scrolling, inline transfers,
  card docking and event bounds. The rebuilt native window showed the
  latest message in both modes and no generic finance notices. Its
  short events fit. It also exposed two transient issues, a clock rule
  crossing an ongoing event and a missing currency label during a read.
- After the clock and currency fixes, 106 tests in 11 suites passed,
  including pending, failed and recovered currency reads. Web and E2E
  type checks passed. Lint passed with the same findings. Biome reported
  22 warnings in the changed files. All six affected browser cases passed
  again on desktop and mobile Chromium, including clock and tick bounds.
  These counts include reruns of earlier checks.
- Reopened the 68.81 MiB production-origin debug bundle on macOS.
  In the signed-in 1100 × 800 window the current time occupied its own
  space, short events stayed legible and the latest message remained
  visible. During the live lookup the card showed checking without a
  missing currency warning, then resolved currency and direction. Left
  the sidebar attached. No live review, message or payment was submitted.
  The draft still needs full verification and independent review.

### Desktop header and material follow-up

Source is the desktop walkthrough and subsequent direction on the rail,
profile, chat and native pointer. See [workspace switching](../design/pages/workspace-switching.md)
and the [design system](../design/system.md).

- [x] Use one compact glass switcher for all Mac workspaces. Keep the
  expanded rail, profile and sidebar buttons plain.
- [x] Bring search and actions beside page titles in Tasks, Mail, Finances
  and Calendar when the pane fits. Preserve narrow layout and keyboard access.
- [x] Float chat on glass with a plain minus control and reserve bottom
  space only for actions that share its corner.
- [x] Retire the app cursor on every platform. Preserve native affordances.
- [x] Check header geometry, action clearance, focus, materials and packaging.
- [x] Put the rail toggle and contextual sidebar toggle at the leading
  end of the actual window title bar and chat at the trailing end.
  Remove the floating launcher and avoid duplicate sidebar controls.
- [x] Mirror title bar commands in native menus, add workspace navigation,
  search and editor commands, and check shortcuts and disabled states.
- [x] Keep AppKit responsive during private storage reads. A startup
  sample caught the previous build waiting for Keychain during ritual
  restore on the UI thread. A serialized blocking worker now owns session
  and encrypted ritual operations. It preserves their order through
  cancellation. Keychain access and identity checks are unchanged.
- [x] Reproduce the [mobile Today check failure](https://github.com/coopersully/personal-os/actions/runs/49176529367/job/151280307757).
  Rerendering after a failed source retry delivered two Sonner errors.
  Track the explicit read by account and query error count. The regression
  checks one error and a separate later background failure.

#### Verification

- Ten desktop Chromium cases passed with one worker. At 950, 1100 and
  1440 px the same 34 px picker sat at (8, 15) inside a 64 px header on
  Today, Tasks, Calendar, Mail and Finances. The old two-row layout used
  110 px. Checks include title bar commands, an unsent draft through
  minimization, inline transfers, queue pagination, corner snapping and
  the gap above visible actions. Chat uses a 16 px inset in an empty corner.
- Passed 76 tests across eight focused Vitest suites and three additional
  keyboard cases. Web, mobile and E2E type checks and repository lint
  passed. Lint reported 498 warnings and 125 informational findings.
  Strict Swift formatting passed for the glass and window controls.
- An isolated AppKit window used the packaged icons and actual WebKit
  bridge. The leading rail and sidebar and trailing chat buttons dispatched
  commands and changed accessibility labels. Command-1 removed the sidebar
  on Today and Command-3 restored it in Tasks. New Mail Message was disabled
  in Tasks and enabled in Mail. The browser fixture verified dialog blocking.
- All 51 selected Swift tests passed. A linked Rust test exercised all eight
  storage operations with missing arguments and rejected UI and unknown
  commands off the main thread, without contacting Keychain.
- Checked the packaged UI signed in. In Tasks, Command-F opened search,
  Escape returned focus to Search Tasks and Tab focused Filters. The
  contextual title bar button and Control-Command-S restored and collapsed
  the sidebar. The View menu matched the visible panes after activation.
  A background window showed stale controls and paused row animations
  until brought forward. Recheck occluded windows during release testing.
- Floated chat from Tasks to Today. The glass panel sat 16 points from
  the bottom with no action underneath. Minimize and the trailing button
  restored the same mode. Checked the schedule, weather and divided tasks
  visually. No live messages, decisions or payments were submitted.
- The final 68.99 MiB debug package with the storage change reopened on
  signed-in Today with schedule, weather, native Go menu, rail and chat
  controls. The main thread was processing events in the follow-up sample.
  This run did not repeat a prolonged Keychain prompt. Build warnings
  from Vite and the updater remain.
- [ ] Repeat prolonged Keychain interaction and background-to-foreground
  rendering on the signed release candidate. Check VoiceOver and the older
  macOS fallback. Full candidate checks and independent review remain open.

### Foreground recovery and global search

Source is the follow-up on the packaged background rendering issue and Mac search design.
See [Mac walkthrough](../engineering/mac-liquid-glass.md) and
[design system](../design/system.md) for the return and search contracts.

- [x] Restore controls, decoration and layout after switching back. WebKit
  could pause frame callbacks with a workspace change pending. AppKit now
  signals window availability, and the page immediately sends fresh controls
  and geometry, remeasures rows and asks active queries to check stale data.
  Cancel an interrupted drag and keep the last saved layout. No forced reload.
- [x] Show Coordinator for general chat and Mail or Finances for dedicated
  channels. Keep dock and float in the pane. Hide or restore with the title
  bar, with an in-app fallback when the native controls are absent.
- [x] Open Search nohmi beside chat or with Command-F. Start on All with
  the current scope first after All. Keep the field stationary as results
  change. Reuse record, date, settings, review and navigation lookups.
  Cancel stale requests, preserve available results on partial failures
  and support keyboard selection, scoped paging and retry.
- [x] Keep only content search in the local Tasks and Mail headers on Mac.
  Calendar, Finances and Settings use the global dialog. The four record
  sources honor their own archive preferences. Today and Messages are
  destinations. Coordinator finds Messages. The existing APIs do not
  provide full-text chat or SMS history search.
- [ ] Recheck [Node quality on the prior head](https://github.com/coopersully/personal-os/actions/runs/49181916350/job/151299177388).
  Global branch coverage was 93.89% against 94%. Focused checks cannot
  establish aggregate coverage. Preserve the threshold.

#### Focused evidence

- [x] Six web suites passed 54 tests. Three targeted application keyboard
  tests and four Swift glass tests passed. Web and E2E TypeScript, Swift
  formatting, repository lint and the PR Work map check passed.
- [x] Four desktop Chromium checks passed with one worker in 51.8 seconds.
  They cover title bar commands, local fields, floating chat with an unsent
  draft and a crowded Calendar. The search field now stays in place as
  results shorten the dialog. The earlier centered version moved 84 points.
- [x] Built the 69.02 MiB Mac debug app and reopened it signed in. Keychain
  access delayed startup while AppKit kept processing events. An earlier
  build showed restored Tasks rows and sidebar after hiding and raising
  the window. In the final build the first native search action opened the
  dialog. Switched to a separate test app and back. Visually confirmed the
  query, selected task result, scope and field position persisted. Command-F
  from Mail reopened on All. Checked the Coordinator, Mail and Finances
  headers, Mail field and absence of a Finances header finder. No messages
  or decisions were submitted.
- [ ] Repeat on a signed build with VoiceOver and an older macOS fallback.
  A real cross-device data change during suspension was not exercised.
  Vite and updater warnings remain. Full verification and review are pending.

### Desktop navigation above the sidebar

- [x] Apply the desktop follow-up to the shared workspace layout. Keep
  the rail and docked chat full height. Show the title and breadcrumbs
  once above the contextual sidebar, resize handle and main pane. Leave
  collection controls over the records. Reserve the leading picker slot
  when the rail collapses. Preserve the phone dock.
- [x] Verify Tasks, Mail and Finances with the independent rail and sidebar
  states. At 1100 × 844 the 64 px rail kept its full height. The Mac header
  started at x=64 or x=0 and ended at the docked chat. The sidebar and
  divider started at y=64 and reached the viewport bottom in all 12 cases.
- [x] Seven Chromium checks passed with one worker, including the non-native
  fallback, keyboard and drag resizing, compact Mail, chat and independent
  scrolling at 1280 × 480. Inspected six screenshots with the rail shown and
  hidden. The Finances content was still loading in those captures, with
  the header and navigation already visible.
- [x] Four application tests plus 25 layout, glass and chat tests passed.
  Repository lint, web and E2E type checks and the Work map check passed.
  The 69.02 MiB debug build reopened signed in. In Mail, the accessibility
  tree placed top navigation and breadcrumbs before Mail Sidebar, whose
  first group was Mailboxes. Chat remained hidden. Vite and updater warnings
  remain. The [draft verification gate](https://github.com/coopersully/personal-os/actions/runs/49186885358/job/151312553918)
  on the preceding head requires full source verification before merge.

## Desktop titles, compact sidebars and local search

Source is the desktop refinement request on [PR #562 — Mac Liquid Glass](https://github.com/coopersully/personal-os/pull/562).
The [design system](../design/system.md) and [walkthrough](../engineering/mac-liquid-glass.md)
describe the current behavior. Earlier breadcrumb and search notes above are historical.

- [x] Hide the visible Mac window title, preserve the window name, omit
  native desktop breadcrumbs and distinguish built-in pages by workspace.
- [x] Compare all four contextual sidebars. Managed Mail links previously
  wrapped into clipped text. Use centered icons, tooltips and independent
  count and attention indicators. Hide empty groups and zero counts.
- [x] Use the Accounts pill for Tasks, Mail and Transactions. Reuse the
  existing transaction query, leaving exact spending drilldowns unchanged.
- [x] Run 135 focused tests across 13 suites. A repeat browser check
  reproduced an immediate clear restoring the previous transaction query.
  Preserve newer keystrokes during a pending URL change and show a separate
  empty result for searches. Three focused finance tests passed after this
  change, including two reruns and the new empty-result test.
- [x] Inspect the local full fixture at 1100 × 844 and again at 950 × 660
  with chat docked. The four search fields measured 36 px high with matching
  radii and fills. A simulated 99+ badge prompted a 2 px spacing adjustment.
  The unread test verified an exact accessible count above the safe integer limit.
- [x] Eight Chromium tests passed with one worker, including the browser
  fallback and compact sidebar selection and placement. The native bridge
  is simulated in Chromium. Four focused application tests passed.
- [x] The rapid-edit rerun also caught a lost keystroke when the Finance
  route remounted on each search. Keep the page mounted for text and
  linked-record changes. The table retains its own filter reset. Both final
  Chromium cases passed, covering sidebar geometry and three consecutive
  search and clear cycles with focus retained through an empty result.
- [ ] Before merge, rerun full verification. [Node quality on the previous
  head](https://github.com/coopersully/personal-os/actions/runs/49187776734/job/151318310464)
  reported 93.93% branch coverage against the 94% requirement. No thresholds
  changed. VoiceOver and older macOS hardware remain unverified.
- [x] Web and E2E type checks, formatting, repository lint and Work map
  validation passed. The 69.02 MiB Mac debug package reopened with the
  window name retained and no centered title. Existing Vite and updater
  warnings remain.
- [x] The native window initially waited for Keychain, then restored the
  signed-in session. Checked the macOS accessibility tree on Finances
  and Today. No breadcrumb or centered title text was exposed. The rail,
  sidebar, search and chat controls were present on Finances. The detailed
  visual sidebar comparison used the isolated fixture.

## Full-height sidebars, filter bubbles and task motion

The latest desktop request supersedes the header spanning the sidebar and
the previous placement of filter and sort controls. Keep standalone page
titles and no sidebar heading.

- [x] Compare real completion on Tasks, Today and retained lists. Verify a
  glint before collapse, replacement rows, failures and reduced motion.
  Baseline Chromium measurements showed Today growing from 337 to 390 px
  as a replacement arrived. Inbox and All Tasks shrank without a glint.
- [x] Use the shared wooden agent portraits in docked and floating headers.
- [x] Restore full-height contextual navigation in both rail states.
- [x] Use one horizontally scrolling row of anchored filters below desktop
  search, with filled active choices first and a fixed trailing sort control.
  Compare Accounts, Transactions, Tasks, Mail and other searchable lists.
- [x] Compare [mobile Mail](../../apps/mobile/src/features/mail/mail-navigation.ios.tsx)
  with the [Mac layout](../design/system.md). Mac windows over 900 px
  use the bubble row. Mail keeps its chronological ordering. Compact
  layouts keep their existing controls. A stable owner and channel seed
  chooses the portrait from the shared agent assets.
- [x] Sampled real fixture completions in Chromium and WebKit. Inbox held
  at 170 px through the 230 ms glint then shrank to 114 px in 200 ms.
  All Tasks went from 1294 to 1238 px. Today exchanged rows at 337 to
  338 px. A paused WebKit frame showed the glint on the wipe edge.
  A filter change and reduced motion now remove the row after Motion
  registers the exit. Conflicts, unknown results and abandoned requests
  do not issue a completion effect. A retained completion stays visible.
- [x] Ten desktop Chromium checks passed. Four focused WebKit checks
  passed after removing crossing transitions. Checked overlapping
  labels over 20 frames, combined Priority and Deadline, keyboard
  activation and clearing, fixed Sort and widths down to 950 px.
  Browser fixtures stub native commands and use isolated data.
- [x] Web and E2E TypeScript and repository lint passed. Of 232 focused
  tests, five initially failed. Fixed exit registration and aligned the
  fixture cache key with the configured API origin. All affected files
  passed on rerun, including the added retained-row case. Four shell
  tests passed after correcting the animation import. Addressed the
  previous CI Mail provider gap in the test setup and supplied the same
  TooltipProvider as the app. That test passed. The previous hosted
  shell theme failure did not recur in 20 local browser shell tests.
- [x] The 69.04 MiB Mac debug package reopened signed in on Today.
  In the native window, checked the Accounts search, four filter names
  and Sort using accessibility controls. Opened Planning and closed
  with Escape, restoring focus and leaving selection unchanged. Used
  isolated WebKit and Chromium screenshots for visual review.
- [x] Keep these changes on [PR #562 — Refine Mac workspaces with native Liquid Glass](https://github.com/coopersully/personal-os/pull/562),
  targeting main as a draft.
- [ ] Full hosted verification and independent review remain required
  before merge. No production records were used for completion tests.

### Compact filter follow-up

- [x] Show unrestricted choices as filled pills labeled All. Specific
  selections still lead. Empty dates and tags keep dotted outlines.
  Mail only labels all inboxes selected when inboxes are available.
- [x] Both Chromium checks passed. Reviewed Accounts, Transactions,
  Mail and Tasks at 1100 px. Accounts uses 26 px pills in a 36 px
  row, down from 32 and 46 px. Checked keyboard selection and reset
  at 950 px with Sort visible and no planning constraint left in the URL.
- [x] All 62 focused tests passed, including the [previous header
  failure](https://github.com/coopersully/personal-os/actions/runs/49195012936/job/151338901896).
  The test checks filter placement and secondary navigation separately.
- [x] Web and end-to-end type checks and the frontend theme contract
  passed. Rebuilt the Mac debug app and verified the signed-in Mail
  filter reports All after inboxes finish loading.

## Mac sidebar cards, collections and focus

- [x] Keep Mail Inbox, Tasks Today and Finances Overview above the scrolling
  destinations. Pair All with Upcoming and Spending with Activity. Preserve
  existing routes, counts, filters, keyboard order and compact tooltips.
- [x] Separate active Tasks projects and lists and managed Mail lists into
  independent disclosures. Show pins first, recent visits second and all
  remaining entries once. A project visit leaves the parent list alone.
  Show pins with a filled pin and recent visits with a clock. Keep the
  selected entry accessible in the compact sidebar.
- [x] Use existing Tasks pin preferences. Save Mail pins, up to three visits
  per category and disclosure state locally per server and user. Only IDs
  and disclosure state are saved. Clearing local data resets these choices.
  Keep Mail list reads on the existing query and offer a toast retry on
  failure. No changes to Mail delivery, rules or server preferences.
- [x] Remove Mac focus outlines and nested composer rings. Emphasize keyboard
  focus through text, icons and fills. Keep validation and forced colors.
- [x] Chromium checks passed for compact icons, search and the full-height
  sidebar. Reviewed the three workspaces at 1100 px and tested persistence
  and keyboard controls with isolated data. Inspection caught an edit
  glyph covering the recent clock after pointer exit.
- [x] 43 focused tests across six files and four app navigation tests
  passed, including Mail query recovery, task scopes and account separation.
  Web and end-to-end TypeScript, repository lint and Git whitespace checks
  passed. Lint reported warnings. No coverage thresholds changed.
- [x] Both sidebar tests passed on Chromium and WebKit. Reviewed the
  cards and collections visually, including the chat input and Overview
  without focus rings. A minimal WebKit experiment reproduced plain Tab
  skipping links and buttons. Option-Tab reached both. Verified focus on
  Edit and back to the project, with the clock restored on return.
- [x] The 69.04 MiB debug bundle built with Vite and updater warnings and
  reopened signed in. The Mac accessibility tree showed the three pinned
  Tasks links and separate expanded Projects and Lists controls. Used
  isolated fixtures for Mail pinning and recovery, without acting on
  production messages or decisions.
- [ ] Recheck [Node quality](https://github.com/coopersully/personal-os/actions/runs/49196126448/job/151368481226).
  The preceding head measured 93.91% branches against 94%. Added coverage
  for task filtering from All and Upcoming. Full verification, independent
  review and the release accessibility checks above remain outstanding.

### Title search, task deadlines and keyboard filters

- [x] Use Conversations, My Finances and To Do List for the main destinations.
  Give new Mac tasks a required editable due date. Keep existing dates intact
  and show the Today scope as an applied filter including overdue and reserved work.
- [x] Expand local search from a title icon, including Calendar. Preserve global
  Command-F. Use an unoutlined Mail refresh action and place Group before Sort.
- [x] Verify filter search, autofocus, keyboard selection, entity icons,
  multiple values, pagination, focus return and motion in both browser engines.
- [x] Recheck the debug application and prepare the update on
  [PR #562 — Mac Liquid Glass](https://github.com/coopersully/personal-os/pull/562).
  The [previous Node quality run](https://github.com/coopersully/personal-os/actions/runs/49207322897/job/151380835949)
  reported 93.93% branch coverage against 94%.
- [x] Use icons with accessible labels for lists, projects, accounts, institutions,
  categories, tags and mailboxes. Search choice lists on open. Enter selects,
  Shift-Enter keeps multi-select open and Escape returns to the trigger.
  Keep mutually exclusive scopes, ranges and sort orders single-valued.
- [x] Preserve repeated URL values for priority, lists, projects, transaction
  accounts and categories, account types, institutions and connection states.
  Activity also supports multiple actors and object types. Keep account visibility
  switches and the last-inbox safeguard. Selected values within a field form
  a union. Different fields narrow the result together.
- [x] Keep server order and avoid unbounded scans. When a server only accepts
  one value, apply the remaining constraints across cursor pages. Pause after
  four consecutive empty pages with continuation available. Omit misleading
  totals and keep exact spending drilldowns isolated. Sparse filters can
  require more paging. No API, schema or production data change.
- [x] Checked fixture screenshots at 1100 × 844. Removed the empty popup over
  filters, preserved rapid filter selections and traced a reduced-motion
  focus failure to the one-frame visibility delay. Calendar resolved
  “tomorrow” to the next day in Chromium and WebKit. A WebKit rapid-clear
  test also exposed a late navigation restoring the prior transaction query.
- [x] 171 of 172 tests initially passed across 15 files. The Activity case
  exceeded its five-second budget under load. All 86 tests in the six-file
  rerun passed with the same budget, including Activity and transaction search.
  Web and Playwright type checks passed on the first candidate. Biome checked
  34 changed files with 33 warnings and five suggestions. No formatting errors.
- [x] Both browser engines passed the five-page animated search walkthrough,
  searchable filters and three rapid transaction search and clear cycles.
  Chromium also passed the compact filter, title and shared header cases.
  Both six-page reduced-motion sidebar runs exceeded 45 seconds under load
  after the visibility fix. The Chromium trace reached Settings after all
  search focus assertions. The first separate retry lost its ephemeral
  database container at startup with Docker HTTP 409.
- [x] The 69.04 MiB Mac debug build reopened signed in. Verified To Do List,
  local search focus and Escape, Date set to Today, Group before Sort and
  immediate keyboard filtering of Priority to High. Closed the picker with
  no change. The Vite and updater warnings remain.
- [x] Integrated main through 9ba68bc8. Kept the system appearance change
  and the Mac navigation icons. Preserved identity checking for briefing
  links alongside serialized Keychain and ritual storage off the UI thread.
- [x] Web type checking and repository lint passed before integration with
  513 lint warnings. The merged header, Reviews and E2E files passed Biome
  with 30 warnings and three suggestions.
- [x] The six-page sidebar case passed in the protected merge follow-up.
  Earlier attempts were blocked before database startup.
  A fresh fixture also stopped before startup with HTTP 409. Neither retry ran
  browser assertions. No shared Docker resources were changed.
- [x] On the integrated tree, web and Playwright type checks passed, as
  did three focused shell tests for retired Appearance links, system
  appearance and keyboard access to the Mac sidebar. All 15 tests for
  Reviews and Settings search passed. The 70.01 MiB debug bundle built.
- [x] Verify the integrated app after macOS grants Keychain access.
  The December 14 signed-in check below resolves this startup blocker.
  It opened and displayed the loading screen. A native sample showed a
  pending Keychain session read. The earlier signed-in check covers the
  same search and filter changes before the main integration.
- [ ] Confirm fresh CI results, full verification and independent review
  before merge. VoiceOver and delivery checks remain as documented above.

### December 14 · Mac workspace navigation and cards

Source and acceptance criteria from the desktop walkthrough for
[PR #562 — Refine Mac workspaces with native Liquid Glass](https://github.com/coopersully/personal-os/pull/562).

- [x] Today has external card headings, title actions, edit mode and anchored move, pin and visibility menus.
- [x] Calendar has date and view filters. Rail selections reset Calendar to Follow Today, Tasks to Today, Mail to Conversations and Finances to My Finances.
- [x] Align search and reduce filter spacing. Give icon actions hover labels.
- [x] Replace Tasks Inbox and Reminders with mixed All and filtering. Offer all and pinned directories, icons and a Mail list filter.
- [x] Consolidate the profile menu, settings, chat and workspace automation destinations. Retain access to finance setup and historical links.
- [x] Verify focused behavior, native packaging and visual results for draft publication.

Decisions and evidence

- The Mac profile opens the active chat pane. Agent Settings groups connected
  agents, setup, reviews, workspace access and review policy. Today uses Rituals for its settings.
  Existing links to conversation pages open the corresponding workspace and
  reveal chat. Other clients retain their routes.
- Project and Mail list icons persist per account and server on this device.
  Task list icons use the existing synced field. The Mail list filter opens
  the selected list's messages. Clearing it restores the mailbox selection.
- Drag, move and pin actions share the phone's dashboard revision. Edit mode
  also provides keyboard buttons. Another card's pinned position is protected.
  A rejected change surfaces one error toast and reloads the saved layout.
- Checked the card layout in Chromium at 1100 and 1440 px. The first inspection
  caught small Schedule text, square task corners and a leftover Views heading.
  The revised screen has three matching external headers and rounded surfaces.
  Verified schedule expansion, keyboard moves, drag, menu placement, pinning,
  reload, collapsed sidebar links, Mail icon persistence and profile navigation.
- The stock database launcher returned HTTP 409 before browser startup.
  The isolated PostgreSQL 16 fallback supported layout tests but rejected
  transaction_timeout in Finances. A fresh PostgreSQL 17.5 container on
  loopback ran the repository migrations, API, web app and Playwright fixtures.
  Verified the legacy Budget link survives Settings normalization and the
  profile tab can be changed. Checked chat links and Mail list selection
  through an actual message result and back to All.
- Focused Vitest runs covered 165 tests across 13 files. Three initial failures
  passed after updating obsolete Inbox expectations, testing the pane action
  directly and querying the actual menu. All 39 financial setup tests passed
  again with the embedded section key. Four native Glass tests passed.
- The preceding PR head missed required branch coverage at 93.92% against
  94%. Keep full verification, current coverage and independent review open.
  No release delivery, VoiceOver or cross-device propagation claim.

- Nine distinct Chromium scenarios passed over the focused runs with one
  worker. Wait for the visible workspace and the actual automation control
  before issuing native commands. Both workspaces opened Workspace Automations.
  The Calendar check covered Day with Follow Today, switching to Week, opening
  and dismissing the date picker, and returning to Tasks via the title bar.
  Filter and compact sidebar checks covered real layout and keyboard interaction.
  WebKit and the complete repository suite were not rerun for this pass.

- The packaged Mac test app reopened signed in. Visually checked Today
  and opened Workspace Automations from the native title bar in both Mail
  and Finances. The packaged glyph matched the shared navigation artwork.
  The native Tasks landing assertion relies on Chromium. No production edits were submitted.
- The signed-in walkthrough also showed the due ritual, separate from the
  movable board. Applied the external heading to its collapsed state.
  All 20 ritual card tests and both board tests passed, including the
  transition into an active checklist, skip feedback and recovery.

- Final web and Playwright type checks passed. Repository lint passed
  with warnings, as did Swift formatting after a line wrap. The 70.01 MiB
  debug app reopened signed in. Confirmed native Calendar showed Day,
  the current date and Follow Today enabled. Left the active window with
  the user. The final ritual adjustment has component test coverage only.
- [ ] Verify the current GitHub checks and independent review before merge.

### Protected merge follow-up

- [x] Confirm the existing [PR #562 — Refine Mac workspaces with native Liquid Glass](https://github.com/coopersully/personal-os/pull/562)
  targets main and includes the committed Mac changes through `097e2659`.
- [ ] Inspect the draft checks and repair coverage or test failures with
  regression tests. Preserve the repository coverage thresholds.
- [ ] Reconcile independent product, architecture, correctness and operations
  reviews, including review threads and any affected consumer checks.
- [ ] Verify the final source against main with complete hosted checks and
  the required metadata gate. Record the protected merge result in the PR.

- [x] Reproduced the hosted sidebar failure. Check the All Lists link and
  user entries separately. All 10 sidebar and dashboard tests passed in
  the first focused run. The other five hosted Node shards and build passed.
- [x] Preserve repeated priorities on view changes and global list/project
  filters between Today, All and Upcoming. Preserve the requested finance
  message, question or batch when revealing chat from an older link.
- [x] Read one owner-scoped review by ID and check that it remains actionable.
  Keep the independent post-write read. Share transaction decision guards
  across quick review surfaces. Never replace splits or reimbursements.
  The review, navigation, sidebar and task run passed 90 tests in six files.
- [x] Recheck native title bar recovery, agent settings, stale dashboard
  recovery, finance feedback, keyboard hints and the expanded ritual.
- [ ] Release owners must verify the signed macOS 26 build with Swift 6.2+
  and the macOS 26 SDK, installed controls and VoiceOver, earlier system
  fallback and the mobile build with actual two-device layout propagation.
  CI packaging alone cannot establish these outcomes. No production writes,
  signing or deployment are part of this merge request.

- [x] Six native Glass tests and Swift formatting passed. All 14 client
  receipt tests passed. Settings, Glass and the shared destination suites
  passed 312 tests. All seven dashboard, 20 ritual and three Mail pane
  checks passed, plus 17 Mac app tests across the focused reruns. The
  complete hosted job remains the source of aggregate coverage evidence.
- [x] Type checks passed for API client, shared features, mobile, web and
  Playwright. Repository lint passed with 513 warnings. Five Chromium
  scenarios passed in 1.5 minutes with one worker and an isolated PostgreSQL
  17 fixture. These covered title bar commands, old finance and chat links,
  collapsed sidebars and search across six destinations, repeated filters
  and profile menu behavior. WebKit was not rerun for this change.

### December 14 · Review and CI corrections

- [x] Followed up the earlier Chromium pass with the same five WebKit
  scenarios. All five passed in 1.1 minutes on the intermediate revision.
- [x] Investigated [the full run on the second candidate](https://github.com/coopersully/personal-os/actions/runs/49327244288).
  Six Node shards passed. The combined report covered 80,999 of 86,225
  branches (93.93% against 94%). Keep every configured threshold and add
  regression tests for keyboard, navigation, chat, filters and recovery.
- [x] Share one task result-view predicate for navigation and both filter
  layouts. Round-trip repeated filters through History and Trash. Acknowledge
  a native command only when a current handler acts on it. Use the shared
  tooltip for icon actions, including floating chat controls.
- [x] Restrict category approval to categorization cases. Route unrelated
  decisions to context and leave any sibling review and the transaction's
  attention flag intact. After a lost response, read the exact owned review
  and changed transaction. Never retry a write or count absence as success.
  The focused API client suite passed 29 tests. Three PostgreSQL integration
  cases passed, including the duplicate alongside a category review. The
  local Testcontainers health check failed before setup, so these three used
  a fresh isolated PostgreSQL 17.5 instance with the same tests and migrations.
- [x] Passed 179 focused tests and 17 Mac app tests. Subsequent runs passed
  67 tests covering Calendar, Today, financial receipts, keyboard filters
  and desktop commands, and 49 tests for task filters and review surfaces.
  Counts overlap. They are separate runs.
- [x] Reproduced the large-text Memory overflow. With 200% text on the
  desktop fixture, a 140.4 px tab exceeded the 128.2 px tab strip. Bound
  the expanded sidebar, wrap actions and tabs, and keep the chat title
  clear of its controls. Recheck the actual bounds in both browser projects.
- [x] Check one readable schedule preview when collapsed, then verify that
  appointment in the expanded timeline. Wait for sidebar grid transitions
  before comparing the divider, page and header geometry.
- [ ] Require fresh aggregate coverage, both browser projects, native jobs,
  independent acceptance and the protected merge receipt on the final head.
  The current PR checks and review record supersede earlier pending CI entries.
- [x] Passed API, API client, shared features, web, mobile and Playwright
  type checks. Repository lint passed with 513 warnings. Both desktop
  and mobile Chromium passed the Memory and sidebar geometry checks.
  The first expanded schedule assertion expected an event. The fixture
  also puts scheduled tasks first, so match the displayed title inside
  the timeline for either kind of entry.
- [ ] Recheck the final Apple Silicon job. The intermediate unsigned Intel
  package passed, but GitHub could not allocate the macOS 15 arm64 runner.
- [x] Use the domain view set and its legacy link conversion for every
  global task result. A retired view with a selected list stays scoped to
  that list. The task page, filters and navigation passed 73 tests.
- [x] A second narrow check found the first task title had zero width at
  320 px with overlapping entries. Hide optional timing detail and the
  glyph as the column narrows. All eight Today cases passed in desktop and
  mobile Chromium at 320, 390 and 1100 px, including the Mac card controls.
  The screenshot also showed the time rule over the labels. Use the same
  gutter and layer order in both renderers and verify the labels stay above
  the rule.
- [x] The six Node test shards and aggregate coverage passed on
  `898d4080`. Branches reached 94.02% (81,201 of 86,357), functions
  95.14% and lines and statements 97.57%. The final revision still
  needs its own hosted verification.
- [x] Reproduced a 1/64 CSS pixel discrepancy in WebKit on Mail. The grid,
  sidebar and divider shared the same bottom edge. Verify alignment
  in device pixels and hit-test the bottom CSS pixel row across Tasks,
  Mail and Finances with either rail and sidebar state. The other 11
  WebKit scenarios passed. The revised geometry case passed in WebKit
  and both Chromium projects. Playwright types and Biome passed.
