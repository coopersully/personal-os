# Agent skills

[PR #543 — Agent skills](https://github.com/coopersully/personal-os/pull/543) refines the
[shared skill tree](../../.agents/skills) used by both clients. This checklist tracks the assignment
under Cooper's Markdown exception. Sources include the original PR, the December 12 local audit,
the [workspace conventions](../../.agents/skills/linear-context/references/workspace-conventions.md)
and [root policy](../../AGENTS.md).

- [x] Reconcile the audited head with main and preserve shared tracking, feedback and delivery rules.
- [x] Check read-only triggers, command migration and both client entrypoints.
- [x] Preserve complete project-only results, status filters, pagination and PR links.
- [x] Restore missing-type bug evidence and full cycle totals, estimates and progress.
- [x] Exercise positive and negative local fixtures and check the integrated diff.
- [ ] Record verification, dependencies and remaining risks before publishing the existing draft.
- [ ] Verify hosted state and resolve applicable review findings before acceptance.

## Acceptance evidence

- The [local scenarios](../../.agents/skills/linear-views/references/scenarios.md) replace live
  provider tests. A local Python replay over those rows reproduced 0/1 and 0/0 under the old
  default and confirmed 1/2 and 1/1 with full-cycle counts. The two-page case gives 2/5, six
  points and one missing estimate. Duplicate and foreign rows do not contribute. Area-only and
  description-only defects qualify, an explicit Feature does not. The checks model the written
  rules. They cannot prove how a client will interpret a prompt.
- Reviewed invalid status, incomplete pages, ambiguous scope, no cycle, empty cycle and bare
  invocation against the expected stops. Both clients resolve the same files for the three
  trigger pairs and the new view. Retired commands require migration to `linear-views`.
- `python3 .codex/scripts/check-skills.py` passed for 30 skills. Ruby YAML parsing passed for
  all headers and client metadata. Biome matched zero Markdown/YAML files. No application UI,
  API or native code changed.
