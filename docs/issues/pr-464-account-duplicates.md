# Account duplicates

[PR #464 — Account duplicates](https://github.com/coopersully/personal-os/pull/464) targets main. Markdown tracks this assignment.

## Acceptance checklist

- [x] Reconcile the draft with main, inspect CI and reproduce the order and identity failures.
- [x] Require reliable owner-scoped identity, protect ambiguous accounts and keep relinking safe.
- [x] Preserve history in either order, reject unsafe overlap and retain confirmed account structure.
- [x] Exercise replay, rollback, claims, concurrent links, owner isolation and fair scheduled progress.
- [x] Verify fresh and populated upgrades, including journal and snapshot continuity.
- [ ] Review projections, document behavior, run focused checks, type checking and build.
- [ ] Refine the draft and inspect the published head, diff and CI.
- [ ] Before merge, recheck migration order, full verification and independent review.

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
  verification gates remain in force. A Markdown-only Work map may fail the metadata gate.
