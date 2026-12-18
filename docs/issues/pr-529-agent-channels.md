# Agent channels

[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529) implements [workspace agents](../specs/workspace-agents.md) [slice 4a](../specs/workspace-agents-issues.md). Track this assignment here by request.

- [x] Preserve author, record links, queue and history contracts. Reject changed payloads on retry.
- [x] Enforce user, workspace and delivery boundaries and test unauthorized access, concurrent retries and mixed claims.
- [x] Exercise delivery recovery, replay and history pagination across owner and workspace boundaries.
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

### December 12 resume checks

- Integrated the documentation-only host update at `b5f3b46b`. No host or channel service change was needed.
- All five tests in `integration/workspace-agent/workspace-chat.integration.test.ts` passed with one Vitest worker on an isolated PostgreSQL 16.15 database. A local fixture applied the full repository migrations and seeded two users directly in place of the standard PostgreSQL 17.5 MCP fixture. The changed test file passed Biome and targeted TypeScript compiler diagnostics.
- Reusing one message ID across owners and workspaces left each neighbor independently claimable. The lease stayed exclusive until expiry, a fresh claim invalidated the old delivery, and only an identical committed reply replayed successfully. A cursor split 62 equal-time messages into 60 and 2 without duplication despite a new arrival. Foreign cursors were rejected.
- [x] Integrated [PR #528 — Shared host](https://github.com/coopersully/personal-os/pull/528) at `6028e6bf`. The host service matches that parent exactly. Host binding checks the stored surface, trigger and grants before a channel claim or reply.
- Single-worker Vitest passed 26/26 on the combined code at `9eecc857` (8 Mail integration, 5 shared channel, 13 workspace registry). Only database provisioning changed for this run. Private socket-only PostgreSQL 16.15 replaced Testcontainers 17.5 while the standard migrations, user registration, API, MCP transport and assertions ran unchanged. Mismatched workspace grants were rejected and incompatible stored schedules returned 404 on chat and instruction requests. Owner isolation, expiry, replay and pagination passed together.
- Standard PostgreSQL 17.5 verification remains outstanding. The earlier shared runner attempt returned 75.

## Integration and release gates

- Merged parent `db1d18eb` includes main through 0186. The draft's original 0184 collided with Calendar. Appended the identical channel SQL as 0187 with snapshot 0019 after 0018; after catching up with main it is 0226 with snapshot 0031 (journal idx 31). All parent journal entries are unchanged. Merged as 0226; any database must not carry the historical 0184 or 0187 draft entries. Confirm that no database adopted the previous draft ledger. Do not apply both versions. If a shared database used the old draft, stop for ledger reconciliation.
- [ ] AC-05. The deploy-time update touches every reply. Count rows, measure locks on a representative copy and stop rollout if the update cannot fit the deployment window. Arrange a separate bounded backfill with Integration if needed. Drain old writers before applying the check. An older reply writer omits the author and violates the new constraint. Use an author-aware rollback build or restore the pre-upgrade database before restarting an older writer.
- [ ] AC-03/04/06. Obtain independent review, full frozen-candidate verification, required CI and approvals. Markdown replaces issue tracking for this assignment, but the unchanged Work map validator may block merge.
- [ ] AC-07/08. Production acceptance and reconciliation remain with the release owner. No production checks or rollout in this draft.

The journal prefix, increasing timestamp and snapshot parent matched on both bases. Only the channel table changed in each snapshot. The incoming draft had failed required checks and skipped tests. A prior comment reported Actions billing issues. On the first refinement (f357e142), GitGuardian passed and classification and required CI were queued at inspection. Recheck the latest head before acceptance.
