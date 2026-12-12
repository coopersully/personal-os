# Release receipts

- [x] Confirm the PR, remote branches, ancestry, review feedback, checks and overlap.
- [x] Compare the integrated patch with the controller and release ordering on main.
- [x] Verify both expired targets fail closed and cannot authorize current main.
- [x] Exercise replay, malformed receipts, failed preparation, disk pressure and history retention.
- [x] Decide whether independent receipt work remains useful without restoring a permit.
- [x] Preserve the disposition locally. No applicable change remains for publication.
- [ ] Before historical sign-off, have the deployment owner check existing redacted handoff
      records for the installed controller revision and any archived receipt. Installation is unknown.

## Decision on December 12, 2026

[PR #362 — Release receipts](https://github.com/coopersully/personal-os/pull/362) is superseded.
Recommend closure after historical reconciliation. Leave the PR open and unchanged in this assignment.
Do not repin the target, relax exact-main checks, renew a receipt or publish the local merge.

[PR #358 — One attended deployment attempt](https://github.com/coopersully/personal-os/pull/358)
introduced a single target. The proposed successor requires a different exact revision to be main
at authorization and both switch checks. See the [current runbook](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/deploy/mac-mini/continuous.md#L67-L107)
and [controller](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/deploy/mac-mini/continuous.mjs#L179-L253).
Both targets are ancestors of remote main. Git counted 160 commits since the original target
`76de239a` and 157 since the proposed target `1d0c9462`. The PR's recorded base is historical.

Remote main `409f1dada2df9597acd64cba32b13f6e10e5c0e5` and PR head
`7a447bc5581529937479d46258375199888def30` are both parents of local merge
`17d4c0c17a0884b4fd10fe10659ad7686e57850f`. The four-file patch changes the target,
archives one prior receipt during authorization, adds history to status and updates tests and
instructions. The test conflict retained both receipt and disk recovery cases.

Main has no writer for `ciOverrideHistory`. Its ordinary polling preserved a synthetic archive.
The proposed status field could matter if the historical controller ran. No repository evidence
establishes that installation. If records confirm a visibility gap, assess read-only status
separately. No new authorization is needed to inspect existing evidence.

## Verification and residual risk

- `git merge-base --is-ancestor` passed for both targets against main and both parents
  against the merge. `git diff --check origin/main...HEAD` passed on the audited merge.
- `node --test --test-concurrency=1 deploy/mac-mini/continuous.test.mjs deploy/mac-mini/continuous-io.test.mjs`
  passed 47 of 47 with zero skips, including CI precedence, rollback and retention.
- Six isolated `node --input-type=module` fixture probes reproduced the expected observations.
  Both controllers rejected their own expired pin and a request for the observed main SHA,
  left state unchanged, ignored an unused historical permit and waited for CI without building.
  The integrated controller rejected a current receipt and a failed runtime check unchanged.
  Two one-byte disk readings consumed the attempt before build. A later tick retained history
  and waited for CI without retrying.
- One probe reproduced a defect in the proposed archival logic. With historical main simulated,
  a prior target and whitespace-only consumption timestamp qualified for archival. Replay was
  then rejected. This code is absent from main. Reject incomplete receipts if archival is ever
  reconsidered. The probe documents the defect and provides no evidence of valid consumption.
- `node_modules/.bin/biome check deploy/mac-mini/continuous{,-cli,.test}.mjs` passed on all
  three files. Individual `node --check` checks passed. No UI, typed application or build
  change is proposed. Full verification, Docker and production checks were not run.
- The open PR had no reviews or inline comments, only a bot rate-limit notice.
  [Node quality](https://github.com/coopersully/personal-os/actions/runs/42138441557/job/127632464579)
  failed function coverage at 94.99% against 95% and branch coverage at 93.99% against 94%.
  Source verification and CI required also failed. These results belong to the original head.
  No replacement CI run or release is claimed.
