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

## Remaining evidence

- [ ] Repeat narrow Command-F, Escape and native menu dismissal with the
  keyboard on the next packaged candidate. Check where the next Tab lands.
- [ ] Verify a complete run on a review candidate.
  The [draft checks](https://github.com/coopersully/personal-os/pull/562/checks)
  track the published head. The [draft workflow](../engineering/delivery-verification.md)
  defers desktop and browser jobs and cannot satisfy `CI required`.
- [ ] Recheck the Work map after [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).
  The current shared check requires a Linear issue and rejects the Markdown
  task. This branch leaves that check unchanged.
- [ ] Obtain independent acceptance and complete candidate verification
  before merge. This draft has no merge authorization.
- [ ] Before release, check the signed build, the fallback on older macOS,
  system contrast changes and actual VoiceOver announcements. A keyboard
  walkthrough and an accessibility tree can verify focus and control names.
  They cannot establish the spoken experience.

Live mail delivery remains unverified. The local demo has no real sender.
Use the isolated compose and recovery tests as evidence for this change.
