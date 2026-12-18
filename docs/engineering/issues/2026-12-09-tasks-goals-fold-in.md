# Task goals

[PR #501 — Task goals](https://github.com/coopersully/personal-os/pull/501) tracks this documentation
change. Cooper requested Markdown tracking on December 12 and cleared Tasks work to merge on
December 17.

## Acceptance checklist

- [x] Record the Tasks direction in the [master design](../../product/master-design.md#66-tracking-goals-motives-and-habits),
      [Tasks charter](../../product/tasks-workspace-charter.md) and [workspace overview](../../product/workspaces.md#tasks).
      Cooper decided on December 7 that goals, motives and habits belong in Tasks, and refined it on
      December 13 and 14: Tasks is the actions workspace with four views (Today, Lists and Projects,
      Habits, Goals), one Goal record shared with Finances, a reminder as a time on a task, and no
      separate Tracking area.
- [x] Drop "routine" from the direction text. A repeating personal thing is a habit, a scheduled
      moment is a ritual and a scheduled agent run is an automation.
- [x] Preserve the daily list as the first screen, one line of goal context and the Tasks name.
- [x] Distinguish remembered context in User Knowledge from intentions managed in Tasks.
- [x] State where rituals sit: the morning and evening charts show in Today and are edited in Tasks.
      The Sunday plan belongs to the coordinator automation and payday to the Finances automation.
- [x] Keep every statement marked as target direction. Nothing here claims shipped behavior; the
      [implementation log](../../product/implementation-log.md) is unchanged.
- [x] Keep the habit rule from the
      [ontology](../../implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md#habit):
      a missing entry leaves the outcome unknown and no streak is assumed.

## Checks and results

- Prose-only change in three product documents and this file. No runtime changes, so application
  builds, type checks and UI tests do not apply.
- `git diff --check origin/main` passes and relative links in the changed sections resolve.
- Hosted results are on the [pull request checks](https://github.com/coopersully/personal-os/pull/501/checks).

## Outstanding work, not part of this change

- [ ] Settle how one Goal record is shared between Tasks, Finances and typed
      [User Knowledge](../../product/user-knowledge.md) without duplicate records. Goals exist three
      ways today: Settings goals, Finance goals and User Knowledge.
- [ ] Design the Habits and Goals views, the habit and entry records, the weekly slipping decision,
      migration of existing goals and motives, and the matching MCP tools.
- [ ] Reconcile the August Tasks and Tracking specifications, which still describe two workspaces.
- [ ] Add the glossary to `docs/product/` and update master design 6.9 to match it.
