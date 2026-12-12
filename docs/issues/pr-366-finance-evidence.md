# Finance evidence

[PR #366 — Finance evidence](https://github.com/coopersully/personal-os/pull/366) targets main.
This checklist owns the work under the requested Markdown tracking exception.

- [x] Verify overlap with [PR #385 — Finance inbox zero backend and MCP](https://github.com/coopersully/personal-os/pull/385). All 18 admission paths already match main at `409f1dad`.
- [x] Exclude the unrelated Reminders test instrumentation.
- [x] Prove that changing either audit snapshot or entity type rejects replay before provider access. Preserve exact replay, receipt and ledger.
- [x] Prove that admission waits for transaction revision locks before holding transaction rows, including under contention with the split writer.
- [x] Test a valid typed receipt, an otherwise valid receipt containing private data, incomplete output and invalid input.
- [x] Document the contract, review the full diff and verify focused tests, PostgreSQL integration, formatting, lint, types and build.
- [x] Refine the existing PR by fast-forward from `d99f0f42` with the Finance-only diff below.

## Sources and boundaries

The [source lifecycle](../engineering/finance-source-lifecycle.md#revision-bound-source-fact-admission)
and the two review threads define the remaining defects. Use synthetic provider responses and an
isolated migrated database. Keep historical evidence read-only, preserve admission authority and
missing-only writes, and leave economic decisions, provider transport, production and UI unchanged.

## Decision and verification

Use the same redacted projections for writing and validating both audit snapshots.
Acquire all sorted revision locks after provider acquisition and before account and transaction
rows. This keeps the split writer free to lock its original row while it owns the revision.
See the [audit review](https://github.com/coopersully/personal-os/pull/366#discussion_r4609107809)
and [split review](https://github.com/coopersully/personal-os/pull/366#discussion_r4609107814).

The initial tamper test selected a setup audit. The corrected test selects the admission action
by receipt ID and checks its original snapshots. With both service modules loaded from main
`409f1dad` and the corrected tests from `e2505081`, 16 passed and four failed as expected.
All three altered admissions replayed. The revision owner saw no row with `FOR UPDATE SKIP LOCKED`.
This reproduces the lock inversion without intentionally deadlocking a writer.

The shared verifier ran the following Vitest selections with `pnpm exec vitest run --maxWorkers=1 --no-file-parallelism`.

| Selection | Fixed result |
| --- | --- |
| `apps/api/src/finance-service.integration.test.ts -t 'historical provider evidence composition'` | 20 passed, 75 unselected. Includes the two-session lock probe, audit conflicts, unchanged replay and rollback. |
| `apps/api/src/finance/account-ledger-service.integration.test.ts` | 5 passed. Running the split test alone missed the provider fixture created earlier in the file. |
| `finance-provider-transaction-evidence.test.ts provider-transaction-evidence-service.test.ts apps/api/src/routes/finances.test.ts` | 108 passed in five files. |

`pnpm check:repo`, `pnpm lint`, `pnpm --filter @personal-os/api build` and both API and API client
package typechecks passed. After correcting the test selector, the API typecheck and changed-file
`pnpm exec biome check` passed again. `git diff --check` passed. No UI changed.

## Outstanding gates and risks

- [ ] Resolve the Work map policy conflict before merge. `.codex/scripts/check-pr-body.sh` rejects the Markdown task row because it requires a tracker issue. No gate was changed.
- [ ] Obtain independent review and complete candidate verification. Full local `pnpm verify` was not run. See [current PR checks](https://github.com/coopersully/personal-os/pull/366/checks) for hosted status.
- [ ] Before release, confirm the deployed revision and review conflict handling under the normal release process. Existing inconsistent audits will now fail closed. No repair, live provider read or financial action is authorized by these tests.
