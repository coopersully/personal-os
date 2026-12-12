# Daily checklist

[PR #470 — Daily checklist](https://github.com/coopersully/personal-os/pull/470) follows
[PR #466 — Tasks onboarding](https://github.com/coopersully/personal-os/pull/466) and precedes
[PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473).
Markdown tracks this assignment. Sources include the December 3 and 6 checklist decisions recorded
in the draft, [Today](../design/pages/today.md), [glance payload](today/02-glance-payload.md),
[iPhone Today](today/04-iphone-today.md) and [Tasks](../product/tasks-workspace-charter.md).

## Acceptance and work

- [x] Reconcile the current Today screen with the original card. Keep Needs you priority, at most
  three open checklist rows, manual use without an agent, neutral copy and original record links.
- [ ] Carry unfinished reservations across local midnight, keep missed deadlines visible and exclude
  stale, future, deleted or inaccessible work. Preserve shared tasks and scope.
- [ ] Keep completed tasks and reminders reachable in a collapsed list beyond 50. Refresh and Undo
  must agree. Show clear only for a verified empty day with completions.
- [ ] Apply completion feedback on both paths. Verify animation, reduced motion, recovery and Undo.
- [ ] Validate inherited migration order, Mail compatibility, fresh installs and upgrades against
  the latest parent. No independent checklist migration, Sunday planning or widget implementation.
- [ ] Review and run focused UI, API, integration, formatting, lint, type and build checks.
- [ ] Recheck the parent, publish the draft and record remaining checks and risks.

## Evidence and blockers

The app opts into done rows on the same glance read. Shared scope and local-day membership come from Tasks.
The verdict counts reservations without double-counting deadlines.

Initial audit reproduced a lost prior-day reservation and a reminder outside the feedback path.
The parent currently predates the main migration chain. Recheck before publication and merge.
