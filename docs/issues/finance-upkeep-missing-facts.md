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

## Remaining

- [ ] No product surface yet stores commitments or a protection floor as position inputs; the
      questions resolve automatically once `personFactInputs` is wired to a confirmed source.
- [ ] Production confirmation: next scheduled upkeep after deploy settles
      `completed_with_questions` with `needs_person_facts`.
