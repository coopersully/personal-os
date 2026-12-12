# Agent channels

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) implements [workspace agents](../specs/workspace-agents.md) [slice 4a](../specs/workspace-agents-issues.md). Track this assignment here by request.

- [x] Preserve author, record links, queue and history contracts. Reject changed payloads on retry.
- [x] Enforce user, workspace and delivery boundaries and test unauthorized access, concurrent retries and mixed claims.
- [ ] Run the fresh PostgreSQL 17 installation and populated upgrade including the old-writer rejection.
- [ ] Complete the project type checks and focused integration suites after shared verification admission.
- [x] Rechecked the parent and published the isolated draft update. Verified all 14 paths and the Markdown Work map on GitHub.

Integration order is [PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528), this change, then [PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530). Recheck migration numbering against the actual integration base before merge.

## Contract and evidence

AC-01/02, CS-01/03/04. The existing host authenticates its bound schedule. The internal channel scopes reads, retries, claims and replies to one owner and workspace. Only people queue. A key identifies normalized text and ordered links including version details. A matching receipt survives record deletion. New Finance links pass the same ownership checks as Finance chat. Other channels reject links until they have a validator. No public post endpoint, new permissions, UI or Finance mirroring is introduced.

- The original same-text retry with a different transaction returned the first receipt. A focused Node probe now accepted one identical payload and rejected four changes (transaction, kind, removal and budget version).
- An isolated PostgreSQL 16.15 channel table accepted the SQL on empty and populated fixtures. All 1,000 people and 1,000 replies had the expected author and defaults. A real service probe on that minimal schema passed concurrent same-key writes, conflicting links, foreign ownership, mixed claims, host isolation, successful reply and replay after deletion.
- Changed TypeScript Biome check passed with one existing Mail test warning. Import boundaries and Git whitespace checks passed.
- TypeScript compiler API syntactic and semantic diagnostics passed for all ten changed files. API build (`GOMAXPROCS=1 tsup` in the API package) passed. Shared verification returned 75 (busy). Run `tsc --noEmit` for domain, database, API and integration. Run Vitest with `--maxWorkers=1` for workspace chat, Mail, native push, Finance conversation persistence and the fresh and Mail upgrade cases in the baseline migration suite.

## Integration and release gates

- The current parent at `198a09c1` ends at migration 0183. This draft preserves published 0184 and snapshot 0016. The local main rehearsal at `409f1dad` used 0187 after 0186. Do not reserve 0187. Reconcile with Integration after the parent advances, check applied ledgers and competing migrations, then repeat both migration tests before merging. No published migration was rewritten.
- [ ] AC-05. The deploy-time update touches every reply. Count rows, measure locks on a representative copy and stop rollout if the update cannot fit the deployment window. Arrange a separate bounded backfill with Integration if needed. Drain old writers before applying the check. An older reply writer omits the author and violates the new constraint. Use an author-aware rollback build or restore the pre-upgrade database before restarting an older writer.
- [ ] AC-03/04/06. Obtain independent review, full frozen-candidate verification, required CI and approvals. Markdown replaces issue tracking for this assignment, but the unchanged Work map validator may block merge.
- [ ] AC-07/08. Production acceptance and reconciliation remain with the release owner. No production checks or rollout in this draft.

The journal prefix, increasing timestamp and snapshot parent matched on both bases. Only the channel table changed in each snapshot. The incoming draft had failed required checks and skipped tests. A prior comment reported Actions billing issues. On the first refinement (f357e142), GitGuardian passed and classification and required CI were queued at inspection. Recheck the latest head before acceptance.
