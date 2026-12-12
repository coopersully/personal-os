# Mac briefing

[PR #513 — Mac briefing](https://github.com/coopersully/personal-os/pull/513) targets main.
This Markdown checklist tracks implementation and outstanding acceptance.

## Sources and dependencies

- [Today decisions 15 and 17](../../design/pages/today.md) and the [briefing contract](../../product/master-design.md#today-briefing-contract-decided-december-7-2026) define the verdict-first widget and menu.
- [Calendar privacy](../../product/workspaces.md) requires private events to appear as Busy. [Desktop identity](../../../apps/desktop/README.md) requires clearing ambient data across servers.
- Main includes [PR #505 — Shared glance](https://github.com/coopersully/personal-os/pull/505), [PR #498 — Mail widget](https://github.com/coopersully/personal-os/pull/498), [PR #511 — Calendar countdown](https://github.com/coopersully/personal-os/pull/511) and [PR #559 — Due ritual](https://github.com/coopersully/personal-os/pull/559).

## Acceptance checklist

- [x] Decode v1 safely. Keep access, setup, unknown verdicts, dated checks and stale fallbacks distinct.
- [x] Show the verdict, bounded rows, overflow, next commitment and coverage. Preserve Tasks & Reminders Today, the checklist, other widgets and per-workspace filtering.
- [x] Keep Finance opt-in tied to Widgets. Keep the count, five record links, money, handled count, source checks and Open Today in the dropdown.
- [x] Reconcile one tray with the ritual dot and action, count, Calendar countdown, event rows, Join and existing app actions. Suppress duplicate events.
- [x] Restrict ambient events to the eligible redacted Calendar answer. Test private, missing, disabled and ineligible events.
- [x] Reject cached data after server, account or session transitions and unsuccessful publication.
- [x] Expire the widget and tray at the payload deadline during refresh stalls. Preserve wake and activation refresh.
- [x] Exercise failure paths and tray coexistence, review the integrated diff and run focused tests, formatting and lint.
- [ ] Verify full native integration, type checks and builds through hosted CI.
- [x] Prepare the existing open PR for a fast-forward update to main’s current contracts.
- [ ] Confirm hosted source checks and resolve any remaining review findings.
- [ ] Verify signed widget gallery, existing widget upgrades, menu changes while open, record links, Join and sign-out on a Mac.

## Verification and residual risks

- The audit reproduced a private title and location in widget data, cross-server reuse for equal account IDs and an all-clear lasting until minute 29. The same inputs now omit the raw event, reject the wrong origin and schedule minute 15.
- Swift model run with Xcode XCTest against Models.swift and TodayGlance.swift passed 14 TodayGlanceTests and 8 CalendarNowTests, zero failures. This used the two test classes directly, without loading AppKit or Tauri.
- Offline Cargo model run with one worker and one test thread passed 24 tests, zero failures. It included the real Calendar and Today composers, route validation, snapshot and cache helpers. It excluded Tauri and transport.
- The focused desktop settings test for login and widget choices passed once with 68 tests filtered out. Its web inputs are unchanged from that run.
- Cargo formatting and strict swift-format lint on the new files passed. Other Swift files have existing style warnings. Biome checked both changed web files with 12 existing warnings and no errors. Import boundaries, icon checks and Git whitespace checks passed.
- The Markdown task row fails the repository Work map check because it requires a Linear issue URL. The checklist remains the task record. No gate was changed.
- Full local verification has not run. Require hosted type checks, application builds and complete native tests before acceptance. Signed installation, WidgetKit scheduling and tray presentation during a structural refresh still require an installed Mac. Removing unused configuration fields may reset placed widgets.
- The shared local verifier remained occupied for all 32 admission attempts (exit 75). The Swift package and WidgetKit build did not start in this pass. The earlier filtered package run was stopped during SDK compilation.
