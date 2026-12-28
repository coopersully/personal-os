# Finance upkeep: missing owner-only facts

Production, Dec 18: the scheduled Finance upkeep (twice daily) ended `failed_terminal` three times
in a row. Each ~17-minute run blocked at the position step with
`finance_position_evidence_unavailable` because the producer never has the person's commitments or
protection policy, and the blocked-run sweep then closed it with the misleading recovery
`superseded_blockers_cleared`. Upkeep must degrade gracefully and never need Cooper to unstick it.

## Behavior

- [x] Classify unavailable position facts: owner-only (`missing_commitments`,
      `missing_protection_policy`, and facts that depend on them) vs genuinely unavailable evidence.
- [x] Preflight reads the missing owner-only facts cheaply (`readMissingPersonFacts`, same seam that
      feeds the position) before synchronization or preparation.
- [x] Keep one open Finance question (attention item, `finance_person_fact`) per missing fact;
      reuse across runs, resolve once the fact exists.
- [x] Skip only position-dependent work: projection read and budget evaluation, the verify
      comparison and the period review. Sync, reconcile, prepare, challenge and health still run.
- [x] Settle `completed_with_questions` with `code`/`recovery: "needs_person_facts"` and
      `missingFacts`.
- [x] Projection fallback: when preflight could not tell, owner-only gaps found at projection also
      degrade to questions.
- [x] Genuinely unavailable evidence still blocks with `finance_position_evidence_unavailable`;
      rulebook changes stay `failed_terminal`.
- [x] Blocked-run sweep recovery names the next step: `restart_with_current_evidence`,
      `restart_under_current_rulebook`, `reauthorize_host_schedule`, or `needs_person_facts` with
      `missingFacts` for runs parked before this fix. Finance no longer emits
      `superseded_blockers_cleared` (Mail's queued-successor supersession keeps it).
- [x] `maintain_finances` headline and typed next action (`explain_finance_upkeep_blocker`) name
      every missing fact; the explanation lists one `needs_person_facts:<fact>` blocker per fact.

## Docs

- [x] `docs/product/workspace-stewardship.md`
- [x] `docs/engineering/finance-position-evidence.md`
- [x] `docs/mcp.md`

## Evidence

- [x] Integration: missing facts → `completed_with_questions`, `needs_person_facts`, fact ids; no
      position read, budget evaluation or period review; questions not duplicated across two runs;
      resolved after the facts appear (`finance-maintenance-service.integration.test.ts`).
- [x] Integration: genuinely broken evidence (with or without person gaps) stays blocked.
- [x] Integration: sweep recovery codes, including legacy person-only parked runs
      (`finance/maintenance-service.integration.test.ts`).
- [x] Integration: upkeep explanation lists every missing fact (`account-repair.integration.test.ts`).
- [x] Unit: `classifyFinancePositionGaps` (`workflow-contracts.test.ts`).

## Person facts input (follow-up PR)

Agents must be able to finish upkeep without Cooper, so the facts are now stored, inferred and
settable.

- [x] Storage: `finance_person_facts` (migration 0239), one row per owner and fact with `source`
      (`person`, `agent`, `inferred`), basis, evidence, recorder, `statedAt`, revision and
      `updatedAt`. No existing table fit: `finance_profiles.reserve_target_months` is a target, not
      a floor; `finance_cash_balance_bases.protected_floor_cents` is a per-account, time-bounded
      forecasting basis; recurring obligations list items, not completeness.
- [x] Inference (`inferFinancePersonFacts`): commitments = active recurring items due before the
      next steady payday (else month end, max 45 days); protection floor = lower of one month of
      fixed bills/subscriptions and the 10th-percentile spending balance over 90 days.
- [x] Preflight infers before deciding: upkeep completes on inferred facts (qualified
      `inferred_person_fact`), records `inferredPersonFacts`, and keeps one open
      "confirm or correct" question per inferred fact, refreshed in place.
- [x] Spendable is computed (qualified) when every input has a value, so a qualification such as
      pending transactions no longer reads as missing evidence that blocks upkeep. Budget room and
      budget policy still require verified.
- [x] Write paths: `GET`/`PUT /v1/finances/person-facts`, MCP `get_finance_person_facts` and
      `set_finance_person_facts` (per-item expectedRevision, authenticated owner confirms; agent estimates require basis).
      Only owner confirmation resolves its question; statedByPerson is rejected. Recovery first reads current facts via `get_finance_person_facts`; supported qualified estimates require basis and expectedRevision, and historical gaps never request a replay of a suppressed question.
- [x] Evidence: domain unit tests (`person-facts.test.ts`), service integration
      (`person-facts-service.integration.test.ts`), upkeep completes on inferred facts without
      duplicating questions (`finance-maintenance-service.integration.test.ts`), MCP tool test
      (`finance-attention.test.ts`), API client and OpenAPI tests, workspace-agent query
      integration now reaches the challenge on inferred facts.

## Remaining

- [ ] In-app UI to confirm or correct the estimates (the attention item is listed, but has no
      inline amount form yet; the authenticated owner API can confirm it; agents can propose estimates).
- [ ] Production confirmation: next scheduled upkeep after deploy settles `completed` (or
      `completed_with_questions` only for review questions) with `inferredPersonFacts`, and the two
      confirm questions appear.

## PR #651 — provenance and revision hardening

- [x] Per-item expectedRevision compared atomically under the owner lock before any batch write.
- [x] Agent judgments remain qualified; forged person attribution and owner overwrite rejected.
- [x] Unsupported inference withholds amounts and retains monotonic row revisions; manual zero preserved.
- [x] Focused tests so far: domain/MCP/client 24 passed; API facts/question/checkpoint 15 passed;
      combined domain/API/upkeep-race checkpoint batch 37 passed (36 unrelated upkeep tests skipped).
      The isolated replay rerun passed 3 after test clocks were isolated and explicit integration
      timeouts accommodated shared-host load.
- [x] Final boundary/MCP adoption batch: 38 passed, 2 unrelated query cases skipped. Covers
      anchored recurrence, inclusive 90-day floor, known payday calendar, USD fallback, foreign
      and reserve pay exclusions, revision/provenance isolation, cleared checkpoint and both
      manual zero via the API and genuinely unseeded MCP adoption. A redundant same-owner MCP
      explicit-zero replay was removed after this batch; it is not evidence of a separate run.
      Command: `RAYON_NUM_THREADS=1 node node_modules/vitest/vitest.mjs run packages/domain/src/finance/person-facts.test.ts apps/api/src/finance/person-facts-service.integration.test.ts apps/api/src/finance/maintenance-person-facts.test.ts integration/workspace-agent/queries.integration.test.ts -t 'inferFinance|person fact|person-fact|Finance person facts|starts durable Finance maintenance|resumed Finance' --maxWorkers=1 --testTimeout=30000 --hookTimeout=60000`.
- [x] Pinned Biome 2.6.11 checks and generated workspace-agent dictionary refreshed; migration
      0239 remains byte-for-byte unchanged.
- [ ] Policy-complete verification remains pending shared-runner admission; focused evidence
      is not a full verification or production claim.
- [ ] Independent review and production evidence pending.

## Dec 28 — upkeep failed when only what is left to spend was withheld

Production runs `05597fab` (Dec 27) and `21e400a6` (Dec 28) ended `failed_terminal` with
`finance_position_evidence_unavailable`. No code change caused it. A payment became the first
pending one on a checking account at 09:16 UTC on Dec 27, and nohmi can't tell whether the balance
already includes it. The glance moved to "Check which payments your balance includes" the same
morning. `spendable` was withheld and upkeep read that as broken evidence. Earlier pending payments
were on a credit card, which never affects `spendable`.

- [x] When cash, pending exposure, commitments and protection have values and only `spendable` is
      withheld, the run finishes its budget check, verification and period review. It settles
      `completed_with_questions` with `recovery: "needs_confirmation"` and `confirmations`.
- [x] No new question or push: a pending payment usually settles within days.
- [x] The sweep names `restore_missing_evidence` with `unavailableFacts` for evidence that is missing.
      `restart_with_current_evidence` is left for evidence that changed.
- [x] `maintain_finances` and `explain_finance_upkeep_blocker` name the confirmation.
- [x] Regression: upkeep on inferred facts only, with the real position reader and a pending checking
      payment, finishes with a question, and completes once nothing is pending
      (`maintenance-service.integration.test.ts`).
- [ ] Production: a scheduled run after deploy settles `completed_with_questions`, not
      `failed_terminal`, while a checking payment is pending.
