# Today preferences and Calendar follow-up

Follow-up to [PR #243 — Today preferences](https://github.com/coopersully/personal-os/pull/243).
Cooper requested Markdown tracking for the December 12 reconciliation.

- [x] Compare the [October proposal](https://github.com/coopersully/personal-os/tree/56693b998cb88e90377438b626d11a8487af81a2) with the [December briefing](../design/pages/today.md) and [implementation log](../product/implementation-log.md).
- [x] Leave the briefing to [PR #520 — Web Today briefing](https://github.com/coopersully/personal-os/pull/520). Retire the timeline redesign, old weekly query, optional cards, glass, maps and related packaging. Keep current rituals, recovery and database baseline. Do not restore obsolete owner-only task selection or unconsumed counts.
- [x] Separate Calendar into [PR #569 — Keep all-day events on their calendar dates](https://github.com/coopersully/personal-os/pull/569). Follow its [Calendar checklist](https://github.com/coopersully/personal-os/blob/cooper/calendar-source-dates/docs/issues/pr-243-calendar-dates.md). Preserve Google and iCloud source dates, local 23:59 ends, DST and recurrence. Verify legacy repair, narrow reads and identity in PostgreSQL.
- [ ] Refine the existing PR for desktop preferences. Show the selected pet only when enabled and protect unsaved work before restart. Keep optional reads out of blocking recovery. Check keyboard navigation, feedback and narrow layouts.
- [ ] Run focused tests and contract checks, review the complete diffs, record limitations and publish with reciprocal links. Verify remote heads, bases and checks.
- [ ] Before merge obtain independent review and complete candidate verification. No production or native update installation is authorized.
