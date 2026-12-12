# Account duplicates

[PR #464 — Account duplicates](https://github.com/coopersully/personal-os/pull/464) targets main. Markdown tracks this assignment.

## Acceptance checklist

- [x] Reconcile the draft with main, inspect CI and reproduce the order and identity failures.
- [x] Require reliable owner-scoped identity, protect ambiguous accounts and keep relinking safe.
- [x] Preserve history in either order, reject unsafe overlap and retain confirmed account structure.
- [x] Exercise replay, rollback, claims, concurrent links, owner isolation and fair scheduled progress.
- [x] Verify fresh and populated upgrades, including journal and snapshot continuity.
- [x] Review projections, document behavior, check changed TypeScript files and build the API.
- [x] Refine the draft and inspect the published head, diff and CI.
- [ ] Before merge, resolve metadata validation, recheck migration order, complete package and full verification, and obtain independent review.

## Sources and dependencies

See [Finance F1 and F2](../product/finance-workspace-plan.md), [MCP](../mcp.md) and the
[provider sync design](../implementation/specs/2026-08-16-finance-provider-item-sync-design.md).
Main at 409f1dad ends at 0186. Append 0187 on this base only. If another migration lands
first, coordinate a fresh reconciliation against main before merge. Preserve applied history.

## Decisions and evidence

- AC-01 and AC-02, CS-01 and CS-05–11. Keep automatic resolution inside the owner-locked
  Finance service. Never accept a display name alone. Require one synced keeper and matching
  provider evidence. Skip conflicting details, pinned relationships and unsafe history as a
  group. Leave a copy with personal notes, a role or a purpose visible if the keeper lacks it.
- The original hosted test lost September history when July moved first. Freeze the eligibility
  decision before moving rows. Both fixed orders passed on synthetic PostgreSQL 17.
- AC-04 and CS-14. Initial single-worker Vitest run passed 25 tests in three account-copy
  suites including a populated 0186 upgrade, fresh schema, self-merge rejection, forced audit
  failure with rollback, replay, conflicting ownership and fair progress across two owners.
- AC-05. No provider API calls or new credentials. Startup and the minute scheduler retry
  from durable rows. An in-memory cursor rotates owners and resets on restart. A failed owner
  rolls back independently and the scheduled task reports failure. No production data tested.
- A composite identity can collide and late provider backfill may change ledger coverage.
  Weakly identified legacy copies may still require attended review. Existing approval and
  verification gates remain in force. The metadata gate requires a Linear issue.

## Publication evidence

- Candidate a06c2b45. Changed-file Biome check passed on 18 TypeScript files.
  `node scripts/check-import-boundaries.mjs` and `git diff --check` passed.
  Compared the journal with main and verified that snapshot 0019 links to 0018 and
  changes only the finance accounts table.
- Single-worker Vitest across 12 Finance suites passed 194 of 196 before the size guard.
  The busy-prefix backfill and attended large-ledger tests timed out at 10 s and 5 s.
  Rerunning both suites and the three account-copy suites with a 60 s default passed
  72 of 73, including all 28 account-copy tests and the attended limit. The backfill test
  has its own 10 s timeout. It passed alone in 9.736 s with its original limit.
  No repository timeout changed. These runs do not establish full-suite acceptance.
- Synthetic database fixtures only. Both UUID orders, oversized groups, conflicting
  provider evidence, ambiguous matches, overlap, exclusions, retry and audit rollback
  are covered. No browser changes or live bank actions.
- The Work map validator rejected the Markdown Task row because it requires a Linear
  issue URL. Preserve the requested Markdown record. Resolve the policy mismatch before
  merge. No tracker changes or bypass.
- After publication, focused TypeScript compiler diagnostics on the 18 changed files
  returned zero errors in two bounded groups (7 and 11). The single-entry API build
  with tsup passed. The shared runner declined full API and database package checks
  with exit 75 while occupied. Full package checks and `pnpm verify` remain outstanding.
- Verified the existing draft targets main and all 24 published paths match the local
  diff. Hosted checks were queued at handoff. No merge, deployment or live cleanup.

## December 12 retention check

- [x] Reproduced three unsafe consolidations on b7018077 using the synthetic PostgreSQL
  fixture. The resolver retired a missing sibling on the same Plaid Item, hid an account
  with statement coverage, and combined copies with different masks when the keeper
  lacked a mask. The new tests failed with one, one and two retirements respectively.
- [x] Defer the entire group when accounts share an Item, provider evidence conflicts
  across copies or a copy has transaction coverage. Each regression now asserts the
  original transaction owner, visible account and absence of a merge audit event.
- [x] `vitest run apps/api/src/finance/account-copy --maxWorkers=1 --no-file-parallelism`
  passed all 31 tests in three files, including fresh schema, populated upgrade, rollback,
  replay and both UUID orders. Biome and focused TypeScript diagnostics passed for both
  changed TypeScript files. `git diff --check` passed.
- [x] Verified all 20 journal entries against SQL filenames and the snapshot chain.
  Main at 409f1dad is an unchanged prefix through 0186. Migration 0187 appends snapshot
  0019 after 0018 and changes only the finance accounts table. No renumbering.
- [ ] Recheck migration ordering before integration. On b7018077 all six Node shards,
  Node quality, build, lint and repository contracts passed. Required CI still failed.
  [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575)
  owns the pending Work map change. Final checks and independent review remain open.
