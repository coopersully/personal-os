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
- [ ] Exercise failure paths and tray coexistence, review the integrated diff, run focused tests, formatting, lint, type checks and native builds.
- [ ] Publish the existing PR and inspect hosted checks and reviews.
- [ ] Verify signed widget gallery, existing widget upgrades, menu changes while open, record links, Join and sign-out on a Mac.

## Verification and residual risks

Initial audit reproduced unsafe event display, same-ID cache reuse across origins and delayed expiry. Previous branch checks predate reconciliation. Signed installation and physical presentation remain unverified.
