# Sunday planning

[Sunday planning draft PR #473](https://github.com/coopersully/personal-os/pull/473) builds on [PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470). Markdown is the assignment tracker. Existing tracker-only metadata checks may block merge.

## Acceptance inventory

Sources include [Tasks charter §9b](../product/tasks-workspace-charter.md#9b-today-checklist-and-weekly-planning), [December 9 ritual decision](../design/redesigns/rituals/spec.md), and [shipped source coverage](../product/implementation-log.md). The ritual decision supersedes the standalone Sunday trigger.

- [ ] Preserve parent checklist, reconcile current base and migration history, check fresh install and upgrade.
- [ ] Reclaim expired or changed proposals. Serialize capacity, budget, availability, acceptance and Undo. No orphaned or duplicate local reservations.
- [ ] Expose schedule-only decisions in the editable Tasks Sunday ritual with shared skip, notification and activity behavior. Preserve agent-free planning, free-time guidance, actions and Undo.
- [ ] Test stale, competing, skipped, rescheduled, hidden, manual and mixed-queue cases and review the complete delta.
- [ ] Record focused tests, format, lint, types, builds, integration and UI evidence, exclusions and remaining risks.
- [ ] Recheck parent, publish the draft, verify head, base and checks. Reconcile migration numbering against the eventual integration base before merge.
