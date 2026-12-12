# Local runtime disposition

## Task inventory and acceptance

- [x] Confirm the open [PR #139 — Local runtime](https://github.com/coopersully/personal-os/pull/139), source branch, current main, discussion, checks and local ancestry.
- [x] Reconcile every original obligation against the current production and development contracts. Preserve the sole production writer and isolated development database.
- [x] Check every changed file for independently useful work. Reproduce the historical failure cases offline and verify the retired paths are absent.
- [x] Run focused runtime, configuration and database tests. Check the final Markdown and staged diff.
- [x] Publish only if a current change survives. Otherwise retain this record locally and recommend a disposition without changing GitHub.

## Decision on December 12, 2026

Recommend closure as superseded. Leave the open PR unchanged for its owner.
There is no current feature to implement, split or publish. This checklist is local only.

[Issue #134 — Production runtime](https://github.com/coopersully/personal-os/issues/134)
requested a worktree with full production write access over a private AWS tunnel.
The August 23 [hosting plan](../implementation/plans/2026-08-23-mac-mini-self-hosting.md)
treated that path as a migration aid. The [cutover plan](../implementation/plans/2026-09-08-attended-mac-cutover.md)
forbade a second writer. The [September 9 implementation log](../product/implementation-log.md)
records the move to the Mac Mini. [PR #437 — Retire AWS tooling](https://github.com/coopersully/personal-os/pull/437)
removed the deployment path. Both the [deployment contract](../deployment.md)
and [operator guide](../../deploy/mac-mini/README.md) designate the Mac as sole host.

## Original acceptance and remaining risk

- [x] Retire acknowledged production start, stop and status, fixed ports, parameter handling
  and launcher checks. Development keeps worktree isolation and loopback web exposure
  in `.codex/runtime/compose.yaml` lines 88 and 135–136.
- [x] Keep Terraform, scoped role, private RDS access and idle host management retired.
  The old PR reports an administrator apply and smoke test. Neither was repeated.
- [x] Keep the current deployment guide and database pool lifecycle. Omit the obsolete
  design, transport override, API wiring and associated tests. The formatter already
  excludes the root runtime directory in `biome.json` line 30.
- [x] Distinguish reported service health from authenticated evidence. Historical
  production read, reversible write and audit proof remain missing. An earlier
  connector credential error does not establish a current incident. No live action is due.
- [ ] Owner disposition only. Close the superseded PR if desired. A future production
  access proposal would require a separate writer, authority and recovery decision.
  No active implementation blocker or dependency remains.

## Verification

- Fetched main and `cooper/134-production-runtime-operational-fix`. GitHub still showed
  the open, non-draft, conflicting PR targeting main at `0c93199c36a0b3158da56f8a17603ac78d895599`.
  Its 13-file diff had 266 additions and 36 deletions. Eleven checks succeeded and
  CodeRabbit was neutral with a rate-limit comment. No submitted reviews or inline comments.
- Both that head and main `409f1dada2df9597acd64cba32b13f6e10e5c0e5` passed
  `git merge-base --is-ancestor` against local merge `524616f252e4403c7ff2eb7db9389abf4849eea9`.
  `git diff --exit-code origin/main 524616f2` returned 0. Both trees were
  `d9b96ea971b0cec181ec75333fab97e029b3fe9b` before adding this record.
- `git grep -nE 'DATABASE_CONNECT_HOST|env:prod:|production-runtime\.mjs|local-production-runtime\.tf' HEAD -- package.json apps packages .codex scripts .github deploy`
  returned 1 with no matches on the reconciled tree.
- Offline Node probes against the original launcher lines 440–471 used mock session
  responses and a stop counter. Missing, malformed and empty session lists each
  triggered one stop. Active sessions and thrown errors triggered zero. A new session
  between inspection and shutdown remains a theoretical race. A fake socket executing
  the original database client lines 33–39 redirected the logical host to the supplied
  override. No TLS handshake was tested. Both helpers are absent from main.
- `node --test --test-concurrency=1 .codex/scripts/worktree-runtime.test.mjs .codex/scripts/compose-runtime-manager.test.mjs`
  passed 17 of 17 with no skips.
- `pnpm exec vitest run --maxWorkers=1 --no-file-parallelism apps/api/src/config.test.ts packages/database/src/client.test.ts`
  passed 39 of 39.
- `pnpm exec biome check apps/api/src/config.ts apps/api/src/main.ts apps/api/src/config.test.ts packages/database/src/client.ts packages/database/src/client.test.ts biome.json`
  passed all six files without edits.
- Staged whitespace, local link, checklist and scope checks passed. The only local
  addition is this document. No source, UI or deployment change remains. Full lint,
  type checks, builds, browser tests, integration services and production checks were
  not run. This record is outside the narrow prose allowlist and has no merge clearance.
  No branch push, PR edit, new PR, closure or deployment occurred.
