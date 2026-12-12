# Coordinator

[PR #531 — Coordinator](https://github.com/coopersully/personal-os/pull/531) follows [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530). Markdown is the task record for this assignment.

Sources are [workspace agents §5](../specs/workspace-agents.md), [the stack](../specs/workspace-agents-issues.md), [Today ordering](../product/master-design.md) and [PR #505 — Today glance](https://github.com/coopersully/personal-os/pull/505).

- [x] Require exact live grants through registration, reload and revocation. Preserve Mail and Finance.
- [x] Support hourly Codex and Claude hosts, lifecycle and cancellation.
- [x] Permit retry-safe delegation for four workspaces without claim, answer or direct writes.
- [x] Rank live Today rows with reasons and one decision stack. Preserve fallback, preferences and access boundaries.
- [x] Exercise isolated fixtures, failure cases, formatting, types, builds and review.
- [x] Recheck parent migrations, fresh and upgrade evidence and integrated diff before publication.
- [x] Verify draft URL, base, head, checks and remaining gates.

Onboarding, main chat takeover, channel migrations and upstream service ownership remain with their respective slices.

## Decisions and verification

The previously advertised eight scopes hid Tasks because its glance combines Tasks and Reminders. Require exactly the nine scopes in `coordinatorHostScopes`, including Reminders read. A scheduled Claude routine supplies all 24 local hours at one minute offset. Codex supplies a 60-minute recurrence and a future observation. The external app owns actual execution. Missing invocations cannot be repaired by retrying a local request.

Only a live, bound registration can enqueue without workspace write access. Claim and answer still require write. A retry reuses the original request ID. Recent channel excerpts are bounded and separate from instructions. Treat them as untrusted, partial evidence. Never treat copied Finance history as the complete source.

Use the existing daily JSON composition for ranking. Glance resolves live workspace items and replaces the fixed order only for a complete match of visible IDs. It cannot resurrect stale records or synthesize workspace decisions. The optional stack contains all yes/no rows supplied by current sources, including those outside the five visible rows. Additional workspace decision adapters, dedicated client surfaces and completion of Finance history copy remain with their owners.

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) precedes [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530), then this draft. The Finance parent at `d331ce7e` owns migrations 0187 and 0188. Its resumable copy and matching snapshot replace the temporary local audit resolution. No database delta. Before integration, compare actual main and parent journals and snapshots again, including other drafts proposing 0187. Never deploy an audit merge or change applied history.

- [x] Initial focused run passed 66 tests across five files, including the PostgreSQL grant and ranking fixtures.
- [x] Recheck the final candidate after the parent merge and channel-excerpt changes.
- [ ] AC-03 through AC-07 remain open for independent review, full verification, integration ordering, protected merge and production acceptance. Verify real hourly invocations, missing-host recovery and reason display on supported clients after authorized release.

## Focused evidence

- `pnpm exec tsx scripts/workspace-agent-dictionary.ts` regenerated the tool reference. MCP discovery and OpenAPI tests passed.
- `pnpm exec vitest run --maxWorkers=1 integration/workspace-agent/{coordinator.integration,operation-cases,mail.integration}.test.ts apps/api/src/{finance-channel-copy.integration,today-glance-service,today-glance-wiring,today-glance.integration,routes/today-dashboard.integration,openapi}.test.ts packages/domain/src/{automation-host-continuation,workspace-agents,today-glance,ritual-sources}.test.ts` passed 135 of 137 tests. Both failures were five-second Mail timeouts. This run passed the three Coordinator tests against a fresh PostgreSQL 17 database, the Finance migration upgrade and rollback tests, Today grants, ordering, stale revisions and isolation.
- `pnpm exec vitest run --maxWorkers=1 integration/workspace-agent/mail.integration.test.ts` passed all six without changing timeouts. The two affected cases took 2307 ms and 2083 ms. The original timeout cause remains unproven.
- `pnpm exec vitest run --maxWorkers=1 packages/domain/src/ritual-sources.test.ts apps/web/src/features/tracking/ritual-source-step.test.tsx` passed all ten. The rendered Decide step shows the owner, question and reason once and links to the source. Deployed browser behavior remains unverified.
- `pnpm --filter @personal-os/<package> typecheck` passed individually for domain, api-client, api and mcp during iteration. `GOMAXPROCS=2 pnpm --filter @personal-os/<package> build` passed for api and mcp. The last ritual presentation edit followed these builds.
- `pnpm lint:imports` passed. `git diff --check d331ce7e` passed. The parent database tree is unchanged.
- `PR_BODY=… bash .codex/scripts/check-pr-body.sh` rejects the Markdown task URL because it requires a direct NOH issue. Keep the draft blocked from merge. Tracking remains Markdown only by assignment.
- `pnpm exec biome check` over all 30 changed TypeScript and TSX files passed with ten informational suggestions. `pnpm exec tsc --noEmit -p integration/tsconfig.json` passed after the final code edits.

## Draft publication

[PR #531 — Coordinator](https://github.com/coopersully/personal-os/pull/531) remains open as a draft. Verified implementation commit `d72a576d` against Finance chat `d331ce7e`. The 33 paths from `gh pr diff 531 --name-only` matched the local comparison. No review findings were posted. GitGuardian passed on that commit. Classification and required CI were queued at readback. Check [current results](https://github.com/coopersully/personal-os/pull/531/checks) before review. No merge or deployment is authorized here.

## Finance parent refresh

- [x] Merge the 23 new parent commits through `b73a72c1` and verify the ledger remains identical.
- [x] Preserve Mail and Coordinator discovery, grant checks, typed schedules and the generated dictionary.
- [x] Exercise cross-host denial, reordered stored grants, fresh and upgrade paths.

Both branches added the same two MCP names. A single registration now selects the schema and adapter from authenticated scopes. Only the exact Coordinator grant receives the hourly variant. Mail retains its own cadence, authorization and existing adapter responses. Reordered stored grants match, but additional permissions disqualify a Coordinator schedule. Channel reads run sequentially on the transaction client.

- `pnpm exec tsx scripts/workspace-agent-dictionary.ts` regenerated both discovery variants.
- `pnpm exec vitest run --maxWorkers=1 integration/workspace-agent/{coordinator.integration,mail.integration,operation-cases,workspace-chat.integration}.test.ts apps/api/src/finance-channel-copy.integration.test.ts packages/domain/src/{workspace-agents,agent-operation-definitions,automation-host-continuation}.test.ts apps/mcp/src/tool-catalog.test.ts packages/database/src/baseline-migrations.integration.test.ts` passed 110/110 across ten files, including six PostgreSQL baseline tests.
- `pnpm exec tsc --noEmit -p integration/tsconfig.json`, `pnpm lint:imports`, `GOMAXPROCS=2 pnpm --filter @personal-os/mcp build` and the equivalent API build passed. `pnpm exec biome check` passed on all 35 changed TypeScript and TSX files with ten informational suggestions.
- The refreshed comparison against [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530) at `b73a72c1` covers 38 files. `git diff --cached --exit-code b73a72c1 -- packages/database` and `git diff --cached --check b73a72c1` passed. The [Coordinator draft](https://github.com/coopersully/personal-os/pull/531) retains the Markdown task link. The Work map check still rejects it. Full verification, hosted checks and independent review remain merge gates.

## December 12 Node build follow-up

- [x] [Coordinator Node build](https://github.com/coopersully/personal-os/actions/runs/49008909174/job/150781427866) failed at `dcd76d5c` during domain type checking. The [Finance parent Node build](https://github.com/coopersully/personal-os/actions/runs/49000398482/job/150766973614) passed on `b73a72c1`, the integrated second parent. The database diff remains empty.
- [x] `pnpm --filter @personal-os/domain typecheck` reproduced TS2339 and TS2345 at the three reported permission resolver lines, then passed after the fix. The earlier integration-only compiler check missed the package failure. Use the domain compiler check for future registry edits.
- [x] Type the lookup with the existing `AgentOperationDefinition` contract. Select its optional Coordinator variant for global operations and retain the registered definition otherwise. No grant, capability or workspace selection changed.
- [x] `pnpm exec vitest run --maxWorkers=1 packages/domain/src/{agent-operation-definitions,agent-permissions,workspace-agents}.test.ts` passed 144/144. `pnpm exec biome check packages/domain/src/agent-permissions.ts` passed. Hosted verification of the new head remains open alongside [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).

## December 12 stored schedule guard

- [x] Integrate [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530) at `764887776cbfe015767c8099e7bbc6bad33b25b8` into the Coordinator draft. The parent owns the database ledger and all upstream fixtures.
- [x] Use the same registry ownership, surface and trigger checks for host setup, delegation and Today ranking. Keep exact unordered scope matching. A stored Claude schedule relabelled as Codex must disappear from setup and lose delegation until restored.
- [x] `pnpm exec vitest run --maxWorkers=1 integration/workspace-agent/{coordinator,mail}.integration.test.ts packages/domain/src/{workspace-agents,agent-operation-definitions}.test.ts` passed 55/55 across four files, including rejected mismatched hosts, restored scheduled delegation, owner cancellation and ranking fallback.
- [x] `pnpm exec tsc --noEmit -p integration/tsconfig.json` and `pnpm --filter @personal-os/domain typecheck` passed. Biome passed on the four edited TypeScript files with four informational suggestions. `git diff --cached --check 76488777` passed and the database diff against that parent is empty.
- [ ] Keep Finance chat first in the stack. Hosted verification and independent review remain open.
