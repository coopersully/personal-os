# Finance accuracy

[PR #533 — Finance accuracy](https://github.com/coopersully/personal-os/pull/533) · [Rethink audit, section 6](../product/plans/finance-rethink-audit.md#6-sequenced-plan) · [Finance contract](../product/finance-workspace-plan.md)

December 12 assignment. Markdown is the task record. Preserve the original draft history and split independent changes against main. Checked items indicate the scoped draft work or ownership decision. Every draft still requires release review.

- [x] 1. Leave account identity, relinking and history with [PR #464 — Bank account copies](https://github.com/coopersully/personal-os/pull/464). [PR #455 — Plaid synchronization](https://github.com/coopersully/personal-os/pull/455) owns refresh scheduling and webhooks.
- [ ] 2–3. Coordinate account blockers, durable upkeep repair and stalled indicators with the current Today contract.
- [ ] 4–5. Separate client capability gates, retry behavior and deployed compatibility checks from financial calculations.
- [x] 6, 9, 14. Require sufficient balance evidence within one cent, preserve manual inputs, withhold uncertain amounts, score observed periods only and test clean and upgrade migrations. Track forecast replay separately.
- [x] 7–8. Exclude unresolved transfers, match only unambiguous evidence, keep preview and execution consistent and test conflicting legs.
- [x] 10. Enforce the three-merchant bound on visible questions and counts, preserve the backlog and test promotion. Track assumptions, expiry and answer handling separately.
- [ ] 11–12. Preserve mobile redesign history for separate review of unified decisions, setup and navigation.
- [ ] 13. Review recurring evidence, payer continuity and correction behavior separately.
- [ ] 15. Weekly calibration requires independent outcome data.
- [x] 16. Verify human budget approval under bypass. Stored closes and first proposals remain separate.
- [ ] 17–18. Separate scoped knowledge work, reconcile documentation and publish verification and dependencies.

## Review increments

- [PR #564 — Owner approval for active budgets](https://github.com/coopersully/personal-os/pull/564) queues agent proposals under bypass. Isolated action, profile, baseline and authority tests passed 64 with 46 filtered. Biome passed on six TypeScript files.
- [PR #568 — Transfer evidence](https://github.com/coopersully/personal-os/pull/568) rejects competing pairs, splits and rivals outside the write scope. The same matcher powers preview. Exact maintenance never applies splits. Recognition, domain and PostgreSQL tests passed 35 with 88 filtered at 60 seconds per test after two initial five-second timeouts. Biome passed on eight files.
- [PR #571 — Finance question limits](https://github.com/coopersully/personal-os/pull/571) reserves slots for pending actions, groups the remaining prompts by merchant and preserves backlog counts and direct access. PostgreSQL tests passed 23 with 116 filtered after making the bypass fixture independent. Biome passed on six files.
- [PR #533 — Balance evidence](https://github.com/coopersully/personal-os/pull/533) covers the ledger, glance and daily scorecard. The synced balance projection stores an observation within its existing transaction. No change to Plaid scheduling, provider calls, webhook ownership or account identity.

## Integration order and risks

All drafts target main. Review owner approval and question reads independently. Balance evidence and transfer preview share the Finance service and ledger schema.
Local merge-tree checks against each split are clean. Recheck after each merge.
Recheck the bank work against the current account projection. Main at `409f1dad` ends at 0186.
Append 0187 and 0188 only if still available. The December 9 SQL is preserved byte for byte for
these two changes. Journal timestamps and snapshot parents differ from the original draft.
Check for any environment that applied the earlier draft or a competing 0187 before merge.
A divergent ledger requires integration-owner reconciliation and a fresh upgrade rehearsal.
Never rewrite deployed receipts. No other branch's migration is changed.

- [ ] Verify old client handling of nullable forecasts before rollout. Manual accounts have no bank
  observation history. Scores require complete daily coverage, so missing days stay unmeasured.
- [ ] Keep ambiguous transfer hints pending until independently proven. Historical resolution,
  reversible batching and the target match rate are unverified.
- [ ] Keep case answers independent. No silent assumptions or job that repeatedly visits only the
  first owners. Clarification history and approvals are distinct from new merchant questions.
- [ ] Recheck CI and metadata, independent review, full verification and protection before merge.
  Markdown replaces tracker writes for this assignment. A tracker-only check may still block merge.

## Balance verification

Serial Vitest with a 60-second test timeout passed 58 tests in eight files (195 outside the
selection). Coverage includes fresh concurrent PostgreSQL initialization, upgrading from 0186
without changing balances or existing receipts, repeat migration, archived ledger adoption,
mismatch rejection, sync capture, owner-bound reads, stale and missing evidence, one-cent limits,
missing forecast days and the mounted web unknown-amount state. The first upgrade fixture used
the wrong SQL column name and the wallet test expected a number for missing cash. Both were
corrected before rerun. Biome checked 20 changed TypeScript files. Drizzle generation against
a copy of the final snapshots reported no schema changes. No production access or release.

## Publication checks

All four GitHub drafts target main and link this checklist. Published split heads are
`e2b59817` (approval), `0aa7f7df` (transfers) and `1acf0379` (questions). The balance source
was checked at `af717124`. Each split merged cleanly into the balance tree in a local
`git merge-tree` simulation. All 19 main journal entries matched exactly and both added SQL
files matched the original draft bytes. No review comments required a change at publication.

The TypeScript compiler checked the combined changed sources in memory with zero diagnostics
across 33 server, database and domain files and two web files. Import boundaries, the icon
contract and diff whitespace passed. Focused esbuild bundles passed for the glance service
(31 local modules) and web Finance page (120 local modules), with package imports external.
The shared verification runner returned 75 on repeated admission attempts. Full package
typechecks and builds are still pending along with hosted checks. These results do not
establish release readiness.

## Owner approval follow-up

- [x] Reproduce the [Node tests 5/6 failure](https://github.com/coopersully/personal-os/actions/runs/48998849750/job/150712884964) on `e2b59817`. The initial test selection missed effect lineage. The approval path returned `pending_review` before validating a stale item.
- [x] [PR #564 — Budget owner approval](https://github.com/coopersully/personal-os/pull/564) now validates every prepared item before queueing or applying the turn at `422092d4`. Stale candidates are superseded and their run requeued with no review, effect receipt, budget or profile version. Valid active budget changes still require the owner under bypass.
- [x] Serial Vitest with a 60-second test timeout passed all 84 action-service tests and 14 lineage tests. After expanding the regression to both bypass settings, all 15 lineage, 11 handoff and 4 conversation-causality tests passed (114 distinct tests). Biome passed on both changed files, diff whitespace passed and the local merge simulation with the balance branch was clean.
- [ ] Confirm hosted checks on the revised drafts before merge. No additional failures or review comments surfaced on the other splits during this follow-up.
