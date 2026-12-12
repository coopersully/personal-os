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
- [x] Record verification, dependencies and remaining risks before publishing the existing draft.
- [x] Verify the published draft and review findings on `37d26e33`. No inline comments or reviews.
- [x] Check optional tracking triggers and multi-PR grouping against the pending migration.
- [ ] Reconcile with the tracking changes after they reach main and verify the combined result.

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
- `pnpm check:repo` passed, including the 147 skill script tests. Skill lint and fixture replay
  were checked separately on the revised instructions. `git diff --check` passed.

## Publication and remaining gates

- The existing draft targets main. Keep its original branch and historical issue reference.
  The Markdown task is authoritative for this refinement. No tracker access or workflow edits.
- `PR_BODY=… bash .codex/scripts/check-pr-body.sh` exited 1 because it requires a Linear task
  URL. This is an outstanding metadata gate for the contributor tools owner.
- Shared verification admission returned 75 (busy) for `pnpm lint`, `pnpm typecheck` and
  `pnpm build`. On `37d26e33`, hosted lint, repository contracts, all six
  Node test shards, Node quality and Node build passed. Source verification was skipped and
  both required checks failed. Complete verification and
  independent review are required before merge. Real client routing remains unverified.

## Integration order

1. Land [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575)
   first. It owns the validator, optional sync policy, client metadata and workflow bodies.
   This branch still inherits main's tracking requirements. Its skill descriptions alone
   cannot change that policy.
2. Update the agent skills branch from main after that change lands. A local three-way
   comparison against `5464f88f` reduced the predicted conflicting files from seven to four
   by leaving overlapping reading lists to the migration. In `catchup` and `create-pr`, keep
   the migrated checklist reporting and omit the duplicate shipping section already in
   `AGENTS.md`. In `pr-shepherd` and `linear-work-sync`, keep the focused single-PR and
   explicit sync descriptions with the migration's workflow bodies.
3. Recheck the Work map and test a Markdown-only PR without tracker access. A generic task
   request or historical link must never trigger Linear. An explicit view is read-only.
   Related PRs, fixes and tests share one effort. Split only for independent ownership or
   acceptance and keep the effort open until all acceptance criteria are met.

Focused checks passed locally with `python3 .codex/scripts/check-skills.py` (30 skills),
YAML parsing, the fixture replay, shared client path checks and `git diff --check`. The
comparison used `git merge-file -p` without applying the other branch. Conflicts may change
if either branch advances. Client selection was reviewed from the prompts and scenarios only.
