# Dream memory

[PR #490 — Dream memory](https://github.com/coopersully/personal-os/pull/490) targets main.
This Markdown checklist tracks this assignment. Sources include the [Dream contract](../product/user-knowledge.md#dream-review),
[MCP reference](../mcp.md#user-knowledge), [migration policy](../engineering/database-migrations.md) and December 12 audit.

- [x] Reconcile main through 0197 with the Dream schema and retain the published SQL.
- [x] Verify replay across refresh, changed inputs, current grants, connection and owner isolation.
- [x] Verify revision evidence, disclosure, purge, corrections, ranking, pagination and Finance atomicity.
- [x] Bound historical query work and clarify optional Finance permissions.
- [x] Verify fresh and upgraded ledgers and document integration order and remaining risks.
- [x] Run targeted tests, lint, type checks and builds. Review the entire diff.
- [x] Refine the draft, confirm remote state and record remaining verification.

## Decisions and gates

- AC-01, AC-02, CS-01–07 and CS-10. One report per account, live authorization connection and outcome UUID. Resolve that connection from the locked token row. Keep the original actor on receipts. Recheck current grants and historical disclosure, including after refresh. A changed reference set or purpose conflicts. Card identity remains the saved Finance message ID.
- Dream uses the existing knowledge lifecycle. Reads and corrections count separately. The review never edits memory. Disclosure decisions include revision identity. Older supporting rows load in batches of 100. Source traversal and sorting still depend on history size.
- AC-05 and CS-09. The draft originally used 0178, now occupied by Finance. Main at `dd204aa7` ends at 0197. Its reserved slot 0228 was later taken by main's 0228_workspace_agent_step_overlays, and 0229 by main's 0229_finance_channel_outbox, and 0230 by main's 0230_calendar_agent_events, so the identical Dream SQL is renumbered to 0231 (same hash; journal timestamp moved just past the preceding entry). In the integration stack it follows main through 0230 and the waitlist entries 0220–0224: journal index 41, snapshot 0041. Main's existing journal and snapshot objects are preserved. The original draft commit remains available in Git.
- The integration owner must check for other landings ahead of 0231 and any installation of the draft's original 0178 before merge. If another change lands first, reconcile against that base and rerun metadata, fresh and upgrade tests. Stop on a divergent ledger and obtain an approved reconciliation. Never rewrite applied rows. Install the schema before API writers. On rollback keep the additive table and restore the previous API.
- AC-03, AC-04, AC-06–08 remain open for independent review, frozen verification, protected checks, release observation and reconciliation. No UI surface changed. No release or production measurements were attempted.

## Verification

- Compared SQL with the original draft using `cmp`. Checked the journal prefix and snapshot against main with Node deep equality. Only the new table and snapshot linkage changed. `planBaselineMigrations` accepted 19 main receipts and rejected the diverged original draft receipts as expected.
- The isolated token rotation probe originally observed two rows after A → A → B. With live connection lookup mocked, the same probe passed with one row. The PostgreSQL regression uses real token rows and current grants.
- `node_modules/.bin/biome check` over all 31 changed TypeScript files, `node scripts/check-import-boundaries.mjs`, `cd packages/database && ./node_modules/.bin/drizzle-kit check` and `git diff --check origin/main...HEAD` passed.
- `PR_BODY=… bash .codex/scripts/check-pr-body.sh` rejected the Markdown task row because it requires a Linear URL. The original tracker references remain in the PR. This assignment uses Markdown only. No policy was changed.
- Shared verification runner admitted the one-worker focused run at `e100e7fc`. All 86 tests in nine files passed, including PostgreSQL 17.5 concurrent fresh installs, both archived histories, the current main upgrade, cross-owner FK rejection, purge, replay, disclosure, cursor behavior, MCP and Finance atomicity.

```bash
node_modules/.bin/vitest run --maxWorkers=1 packages/database/src/baseline-migrations.integration.test.ts apps/api/src/knowledge/{core-service.test,core.integration.test,workflow-memory.integration.test,trash.integration.test}.ts apps/api/src/finance/conversation-agent.integration.test.ts apps/mcp/src/{http-contract,tool-catalog}.test.ts packages/api-client/src/features/knowledge.test.ts
```

- `pnpm --dir <package> typecheck` passed for `packages/database`, `packages/domain`, `packages/api-client`, `apps/api` and `apps/mcp`. `pnpm --dir apps/api build` and `pnpm --dir apps/mcp build` passed.
- Full `pnpm verify`, independent review, hosted acceptance and live latency measurements remain pending.

## Publication

The existing draft was fast-forwarded from `eee54166` to the tested source at `e100e7fc`. GitHub confirmed 37 changed files, base `main`, no merge conflict and the updated Work map. This checklist update changes documentation only. [Hosted checks](https://github.com/coopersully/personal-os/pull/490/checks) were pending at publication. Recheck the live head and migration order before merge.

## December 12 CI follow-up

[Dream CI at `05fde4ac`](https://github.com/coopersully/personal-os/actions/runs/49000382237)
had four assertion failures. [Main at `409f1dad`](https://github.com/coopersully/personal-os/actions/runs/48904031394)
passed all six Node shards. The failures were in this change's integration coverage and generated
reference. All three jobs reached the test runner.

- [x] [Shard 2](https://github.com/coopersully/personal-os/actions/runs/49000382237/job/150766674989) — regenerate the tool dictionary with `pnpm exec tsx scripts/workspace-agent-dictionary.ts` for Dream, usage reports and Finance references.
- [x] [Shard 3](https://github.com/coopersully/personal-os/actions/runs/49000382237/job/150766675014) — keep exact discovery and core revision assertions. Exercise a second agent reporting the same outcome twice and reviewing memory before and after Trash.
- [x] [Shard 5](https://github.com/coopersully/personal-os/actions/runs/49000382237/job/150766674975) — reproduced the unavailable core with the archived schema alone. Apply the current migrations before exercising the API while retaining the exact historical backfill SQL. Check the account, actor, revision, grant audit and absence of new exposures after revocation.

Focused verification on the fix used one worker. All 25 distinct tests passed across the two runs.

- `node_modules/.bin/vitest run --maxWorkers=1 integration/workspace-agent/{operation-cases.test,knowledge-lifecycle.integration.test}.ts apps/api/src/knowledge/scope-backfill.integration.test.ts` passed 24/25. The owner correction lifecycle exceeded the local five-second limit.
- `CI=true node_modules/.bin/vitest run --maxWorkers=1 integration/workspace-agent/knowledge-lifecycle.integration.test.ts` passed 5/5 with the repository's CI settings. The correction case took 8.277 seconds. No timeout settings changed.
- Targeted `tsc --noEmit` using the repository base configuration and Biome passed for both changed tests. `git diff --check` passed.
- [ ] Confirm the new hosted results before merge. The separate [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575) owns the tracking gate.
