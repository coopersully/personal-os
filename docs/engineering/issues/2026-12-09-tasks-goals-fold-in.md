# Task goals

[PR #501 — Task goals](https://github.com/coopersully/personal-os/pull/501) tracks this documentation
change. Cooper requested Markdown tracking on December 12. Keep the PR in draft for Grant’s review.

## Acceptance checklist

- [x] Record Cooper’s December 7 decision in the [master design](../../product/master-design.md#66-tracking-goals-motives-and-habits),
      [Tasks charter](../../product/tasks-workspace-charter.md) and [workspace overview](../../product/workspaces.md#tasks).
      Goals, motives, routines and habits belong in Tasks in the proposed model. Retire separate
      Tracking placement while preserving the August definitions and current implementation boundaries.
- [x] Preserve the daily list, one line of goal context and the Tasks name until goals ship.
- [x] Distinguish remembered context in User Knowledge from intentions managed in Tasks.
- [x] Apply the [December 8 ritual decisions](../../design/redesigns/rituals/spec.md) and distinguish
      card visibility from ownership. Check Sunday planning and payday explicitly.
- [x] Check shipped claims against the [implementation log](../../product/implementation-log.md)
      and [MCP catalog](../../../apps/mcp/src/tool-catalog.ts).
- [x] Verify links, scope, formatting and the Work map. Keep this checklist on the existing draft.
- [x] Check the [habit definition](../../implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md#habit)
      against the proposed behavior. A missing walk entry leaves the outcome unknown. No streak is assumed.
- [ ] Obtain Grant’s review. On December 12 at `4006a5df`, GitHub showed no review requests,
      submitted reviews or review threads.
- [ ] Resolve the Work map dependency tracked by
      [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) before merge.

## Regression checks and results

- At `4006a5df`, classification, repository contracts and source verification passed. Both
  [source](https://github.com/coopersully/personal-os/actions/runs/48998889628/job/150717940643)
  and [metadata](https://github.com/coopersully/personal-os/actions/runs/48998899353/job/150710612011)
  CI required jobs failed Work map validation.
- The original draft grouped Sunday planning with Today. The revised master design and charter
  both pass the ownership check. Replacing “Tasks owns” with “Today owns” fails it. Today owns
  morning and evening, Tasks owns the Sunday plan and Finances owns payday. A due card appears
  in Today and its owning workspace. The implementation log still defers Sunday and payday integration.
- Remembering a preference for morning walks creates no habit. The MCP catalog exposes
  `list_goals` and `list_motives`. It has no `list_routines` entry.
- Local checks passed for all new relative links and fragments, daily list and tab wording,
  Markdown formatting and the four-file scope. `git diff --check origin/main` and
  `pnpm check:repo` exited 0. `BIOME_THREADS=1 pnpm lint` exited 0 with 503 Biome warnings
  and 129 informational diagnostics across the repository.
- With the draft body in `PR_BODY`, `bash .codex/scripts/check-pr-body.sh` exited 1. It requires
  a concrete NOH issue in the Task row and rejects the Markdown checklist. The gate remains in force.
  See the [draft checks](https://github.com/coopersully/personal-os/pull/501/checks) for live results.
- No runtime changes. Application builds, type checks, UI tests and full verification were outside
  the prose-only checks. These results establish no shipped behavior.

## Dependencies and outstanding work

- [ ] Before implementation, settle how a goal spanning Tasks and Finances links to typed
      [User Knowledge](../../product/user-knowledge.md) without duplicate records. Reconcile the
      historical August placement in the detailed design at that point. Reading it alone still
      suggests two workspaces.
- [ ] After the model is agreed, design migration of existing goals and motives, screens and MCP
      tools. These are separate from the documentation acceptance criteria.
