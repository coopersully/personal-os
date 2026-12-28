# Plaid sync

[PR #455 — Plaid sync](https://github.com/coopersully/personal-os/pull/455) targets main.
This checklist owns tracking under Cooper’s Markdown exception. Sources include the draft Work map,
the December 12 audit, [external boundary](../engineering/external-boundary-reliability.md#plaid-transaction-webhooks-and-sync-on-open)
and [connector contract](../engineering/connector-reliability.md).

- [x] Reconcile main through dd204aa7. Preserve its migration ledger and append the draft SQL at 0232 (after main's 0229_finance_channel_outbox and 0230_calendar_agent_events, and the stack's 0231_knowledge_usage_events).
- [x] Verify exact signed bytes, malformed and oversized bodies, retryable failures and ignored notifications.
- [x] Prove webhook handoff across settlement, duplicate delivery, lease expiry, repair and provider failure.
- [x] Verify registration for new and existing Items, ordinary cursor sync and the six-hour fallback.
- [x] Verify stale owner-only opens, retry, foreground behavior and a single refresh through quick remounts.
- [x] Test fresh PostgreSQL and upgrade from main's ledger, preserving existing Items.
- [x] Review the integrated diff and run focused checks, formatting, lint, types and builds.
- [x] Refine the existing draft, verify its remote state and record any blockers.

## Dependencies and remaining evidence

Main through 0228, the waitlist migrations (0220–0224) and Dream (0229) precede this migration,
slot 0230, journal index 40 with snapshot 0040 (shifted after waitlist 0224 took index 38). Recheck concurrent
candidates against actual main before integration. Do not change applied history. The original draft CI reported a missing
`sync_requested_at` column. The integrated migration and service suites now pass locally. Real delivery, network routing and device behavior require separate
evidence. No live financial actions or deployment are authorized.

## Candidate evidence

- [x] AC-01, AC-02 and CS-01–06. Reviewed the integrated Finances, API, connector,
  deployment and client diff. App-open is an owner interaction. Agents retain
  `sync_finance_accounts`. No new grant or provider refresh.
- [x] CS-07–16. Lock matching Items in stable order, consume request markers at claim,
  recheck ordinary due work and retain late markers through settlement. Verify bounded bytes
  before JSON decoding and carry refresh deadlines across mounts.
- [x] Replayed the quick reopen and byte probes. One request and one refresh after a
  ten-second remount, and `efbbbf7b7d` retained exactly. The previous outcomes were zero
  refreshes and `7b7d`.
- [x] Single-worker Vitest for the open-sync controller and workspace operation inventory
  passed 21/21. Changed-file Biome passed for 38 files. Import boundaries, provider network,
  the production Plaid configuration test (1/1) and the local Work map validator passed.
- [x] Shared-runner candidate `472ed2d3`. Single-worker Vitest initially passed 337/338.
  The existing ledger health/export case at `finance-service.integration.test.ts:6073`
  exceeded five seconds. With the repository’s CI settings, 353/353 tests across 18 files
  passed in 74.64 seconds, including the timed-out case and workspace inventory. No test
  limits or assertions changed. PostgreSQL 17.5 fixtures exercised fresh install, repeat
  startup, upgrade from 0186 with cursor preservation, both settlement orderings, concurrent
  opens, lease recovery, registration retry, provider failure and backoff.
- [x] Seven affected package type checks passed serially (API, web, mobile, domain,
  database, connectors and API client). API and web builds passed. Offline Expo iOS and web
  export passed with one Metro worker. UI hook tests used simulated visibility and AppState.
- [x] Verified fast-forward publication on the existing draft against main. The original
  [required check on the refined draft](https://github.com/coopersully/personal-os/actions/runs/48999463706/job/150712455870)
  failed because draft checks do not supply full source verification. The Work map passed.

## December 12 outage replay

- [x] Reproduced ten simultaneous signed deliveries exhausting the lookup allowance for one
  key during a synthetic outage. All ten immediate retries still returned 503 after recovery.
- [x] Share only concurrent lookups for the same key and release the pending entry on failure.
  The in-memory route replay returned ten 503 responses with zero handoffs during the outage,
  then ten 200 responses with exactly one scheduling handoff per distinct Item. The two waves
  used two key lookups. The route made no bank data requests or ledger writes.
- [x] Single-worker Vitest passed all 77 tests in `plaid.test.ts` and `plaid-webhook.test.ts`,
  including forged signatures during recovery, concurrent rotation and distinct-key rate limits.
  Biome and the provider network contract passed.
- [ ] The replay stops at the scheduling boundary. Actual delivery timing and cursor effects
  still rely on the earlier isolated persistence checks and authorized rollout evidence.
  Separate sequential outages or distinct key IDs can still exhaust the lookup allowance.

## Before merge and rollout

- [ ] AC-03, AC-04 and AC-06. Obtain independent review, complete frozen-candidate
  verification and protected approvals. Full `pnpm verify` was not run. Recheck migration
  allocation first. If main advances, reconcile its ledger and rerun both migration paths.
- [ ] AC-05, AC-07 and AC-08. The release owner must verify actual delivery, registration,
  edge routing, iPhone foreground behavior and the following sync after authorized rollout.
  A busy scheduler or delayed institution can exceed the 90-second reread. Remove the
  configured URL to disable intake if needed. Preserve polling and record final acceptance here.

## Main browser acceptance regression after #628

Main `413e73ee` [failed Browser acceptance](https://github.com/coopersully/personal-os/actions/runs/50227181861)
on 8 of 12 shards. Opening Finances marked the QA fixture Items due even though the browser
server configures no Plaid provider. The scheduler then failed those syncs, moved the accounts
to `retrying`, and the "Check your connections" sheet covered every later page for the demo
account.

- [x] An app-open or webhook sync request reports every Item as `unavailable` and leaves its
  schedule untouched when no provider is configured. Integration test added.
- [x] The Activity spec no longer counts the scheduling-only `POST /v1/finances/sync-requests`
  as a financial mutation.
- [x] Local `desktop-chromium --shard=6/6` failed from its fifth test before the fix and passed
  24/24 after it. The named mobile failures (Finance, Manage Mail, product and Mac sidebar specs)
  pass locally.
- [ ] Hosted Browser acceptance on the PR (`ci:full`) and on main after merge.

## F2 disconnect during recovered sync — December 18

Owner: Finance recovery worker, isolated branch `cooper/plan-finance-recovery-054ed`, based on
`6455c5361`. Added a PostgreSQL regression in
`apps/api/src/finance/provider-item-fast-sync.integration.test.ts` using the ordinary scheduler,
a simulated delayed Plaid page, and the production owner account-disconnect service.

- [x] Run the regression: recover an expired claim, confirm a live recovery still rejects disconnect,
  then expire that recovery during the provider wait, queue a follow-up signal and disconnect as owner.
  Release the response containing a new posting and cursor. Assert the retained account and history
  are unchanged after disconnection, the credential-bearing Item is gone, no late posting or cursor
  commits, and replayed webhook/app-open signals leave no attempted scheduler work or provider restart.
- [x] Focused verification on `e8c43559`: `RAYON_NUM_THREADS=1 node node_modules/vitest/vitest.mjs run
  apps/api/src/finance/provider-item-fast-sync.integration.test.ts --maxWorkers=1` passed all 10 tests
  in 19.16 seconds using PostgreSQL 17.5 and the simulated provider. The late response was accounted
  as one attempted, one skipped, zero failed and zero succeeded. Changed-file TypeScript
  `createProgram` syntactic/semantic diagnostics: zero. Single-thread scoped Biome and whitespace
  checks pass. No production sync changes are included.
- [ ] Final independent acceptance and frozen-candidate delivery verification. Scoped AC-02/03 review
  accepted the test approach; no full-suite or deployment acceptance is claimed.
- [ ] Rollout observation remains open: real provider delay, scheduler availability and institution
  behavior are not proved by a simulated provider. Existing HTTPS/443 transport, grants, credentials,
  webhook configuration and migrations are unchanged. No live Plaid requests or deployment performed.
