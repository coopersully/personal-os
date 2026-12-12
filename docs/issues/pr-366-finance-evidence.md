# Finance evidence

[PR #366 — Finance evidence](https://github.com/coopersully/personal-os/pull/366) targets main.
This checklist owns the work under the requested Markdown tracking exception.

- [x] Verify overlap with [PR #385 — Finance inbox zero backend and MCP](https://github.com/coopersully/personal-os/pull/385). All 18 admission paths already match main at `409f1dad`.
- [x] Exclude the unrelated Reminders test instrumentation.
- [ ] Prove that changing either audit snapshot or entity type rejects replay before provider access. Preserve exact replay, receipt and ledger.
- [ ] Prove that admission waits for transaction revision locks before holding transaction rows, including under contention with the split writer.
- [ ] Test a valid typed receipt, an otherwise valid receipt containing private data, incomplete output and invalid input.
- [ ] Document the contract, review the full diff and verify focused tests, PostgreSQL integration, formatting, lint, types and build.
- [ ] Publish to the existing branch by fast-forward, verify the PR and record remaining checks.

## Sources and boundaries

The [source lifecycle](../engineering/finance-source-lifecycle.md#revision-bound-source-fact-admission)
and the two review threads define the remaining defects. Use synthetic provider responses and an
isolated migrated database. Keep historical evidence read-only, preserve admission authority and
missing-only writes, and leave economic decisions, provider transport, production and UI unchanged.

## Baseline

At `0cb1f13c` the one-worker historical provider evidence composition suite had 16 passes,
four failures and 75 unselected tests. All three altered audits replayed successfully.
The writer holding the revision lock saw no row with `FOR UPDATE SKIP LOCKED`. This reproduces
the lock inversion without deliberately aborting a writer. See the
[audit review](https://github.com/coopersully/personal-os/pull/366#discussion_r4609107809)
and [split review](https://github.com/coopersully/personal-os/pull/366#discussion_r4609107814).
