# Finance chat copy

[PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530) implements
[workspace agents slice 4b](../specs/workspace-agents-issues.md) on
[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529), ahead of
[PR #531 — Coordinator](https://github.com/coopersully/personal-os/pull/531).
This Markdown checklist tracks the assignment.

- [x] Reproduce silent conflicts, timestamp rounding and ambiguous order in the original copy.
- [x] Keep the parent schema and applied ledger intact. Check migration order before publication.
- [x] Mirror new writes atomically and reject conflicting payloads without crossing owners.
- [x] Move history to bounded, resumable, retry-safe batches with explicit progress and recovery.
- [x] Verify fresh installation, upgrade, conflict rollback, isolation, ties and retry behavior.
- [x] Check Finance and Mail compatibility, formatting, focused types and API build.
- [ ] Run full API and integration typechecks when shared admission is available.
- [x] Review final diff, publish the existing draft and inspect checks.
- [ ] Before merge, confirm stack ordering and complete release verification.

## Decision and recovery

[Channel design](../specs/workspace-agents.md#4-one-channel-per-workspace) and
[rollout policy](../engineering/database-migrations.md#safe-rollout-shape) govern the copy.
Install the shared authors change first, then the Finance trigger and checkpoint. The current
release uses 0226_workspace_chat_authors (snapshot 0031) then 0227_finance_channel_copy
(snapshot 0032), after main's 0198. Earlier drafts used 0184/0185 and then 0187/0188; those
numbers are historical only. Recheck the actual parent journal, snapshots and SQL
before merge. Never replay the old draft ledger over an applied database or rewrite receipts.
If an environment applied draft entries, stop and arrange a separate forward reconciliation.

After migration, a database operator runs one short transaction per batch in an authorized
session. There is no API endpoint or startup scan.

```sql
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SELECT public.copy_finance_channel_batch(100);
SELECT processed FROM public.finance_channel_copy_progress;
COMMIT;
```

Repeat until a committed batch returns zero. The result counts inspected rows, including
identical replays. The singleton checkpoint serializes callers. New inserts behind the cursor
are mirrored in the source transaction. After interruption or an uncertain commit, reconnect
and repeat. On error, roll back. For contention, back off and reduce the batch size (1–500).
For a conflict (23505), keep both records intact. Run one row per transaction to isolate the
first mismatch. Compare the next source ID after the checkpoint against the same owner,
Finance workspace and ID in the channel in an authorized session. Resolve the discrepancy
with the data owner before retrying. Never advance the cursor past it or log message content.

The projection preserves owner, ID, body, author and record links at the channel's millisecond
timestamp precision. Finance retains exact time, sequence, reply relationships, read marks and
turn processing. Equal timestamps can sort differently in the channel and a copied person
message can appear unanswered. Keep Finance reads and claims on the original path until
slice 4c reconciles ordering, replies and read state after the coordinator. Do not retire
source data or enable generic claims based only on a completed scan.


## Verification and handoff

- AC-01/02, CS-05/07/08/09/10. The original copy accepted a conflicting ID, rounded a
  timestamp and sorted an equal-time answer first. Checked the new projection against
  two owners, another workspace, a divergent key, equal timestamps and concurrent callers.
  The original sequence and microseconds stay in Finance.
- Compared all 19 main migration tags, timestamps and SQL files with main at `409f1dad`.
  Parent author SQL is byte-identical to `07182f21`. Both appended snapshot links and
  table deltas matched. The earlier unbounded draft SQL was replaced in the new 0188 slot.
- `pnpm exec biome check apps/api/src/finance/channel-copy.integration.test.ts integration/workspace-agent/workspace-chat.integration.test.ts packages/database/src/{schema.ts,baseline-migrations.integration.test.ts}` passed all four files.
  `pnpm --filter @personal-os/database typecheck` and `pnpm --filter @personal-os/api build` passed.
- Published implementation `d331ce7e` in the existing draft. Its hosted file list matched the
  local comparison. Merged parent `6ce3139a` retaining both test suites, then `65054d9d`
  after the parent integrated main. Preserved its full journal and snapshot 0019, then
  appended Finance 0188 and linked snapshot 0020 (historical; now 0227 with snapshot 0032). The final comparison has eight files.
  Drain old Mail writers before rollout as described in the [parent checklist](pr-529-agent-channels.md).
- Earlier runs hit two local five-second timeouts and a Docker socket refusal. Retried with
  the repository CI settings and one worker against isolated PostgreSQL 17.5 fixtures.

```bash
CI=1 pnpm exec vitest run --maxWorkers=1 --minWorkers=1 apps/api/src/finance/channel-copy.integration.test.ts integration/workspace-agent/{workspace-chat,conversation,mail}.integration.test.ts packages/database/src/baseline-migrations.integration.test.ts -t 'Finance channel copy|initializes the application schema|preserves Mail messages|Shared workspace channel|verified Finance conversation transport|Mail MCP execution|Manage Mail host binding'
```

- Final run on integrated parent `65054d9d` passed 15/15 selected cases in five files.
  Four unrelated baseline cases were filtered. TypeScript compiler API syntactic and
  semantic diagnostics under each owning tsconfig returned zero for both changed chat
  test files. The shared runner declined the full API and integration typechecks (exit 75).
- `PR_BODY=… bash .codex/scripts/check-pr-body.sh` failed the issue-link requirement.
  [CI required for the implementation](https://github.com/coopersully/personal-os/actions/runs/48999210436)
  also rejected the Markdown Work map and reported draft-only verification. GitGuardian passed.
  Recheck the latest hosted run after publication. Keep the draft blocked until the metadata
  requirement is resolved without weakening policy.
- AC-03–06 remain open. Shared verification admission returned 75 on 40 retries.
  Full verification, independent review, and production-scale lock timing are outstanding.
  AC-07 requires later deployment evidence. No live backfill or release was performed.

## December 12 recovery and read isolation check

- [x] Closed the connection pool after a conflicting batch and reopened it against the same
  PostgreSQL 17.5 fixture. Startup preserved the last committed checkpoint. Replaying all five
  messages produced no duplicates. The next scan returned zero and left the checkpoint intact.
  A live insert differing only in linked records rolled back without replacing the existing row.
- [x] Compared Finance service history before copying and after replay. Sequence order stayed
  unchanged. The other owner saw only their own Finance transcript. Channel reads resolved a
  shared ID by owner and workspace and rejected foreign pagination cursors.
- [x] On the branch containing channel parent `65054d9d`,
  `CI=1 GOMAXPROCS=1 pnpm exec vitest run --maxWorkers=1 --minWorkers=1 apps/api/src/finance/channel-copy.integration.test.ts integration/workspace-agent/workspace-chat.integration.test.ts`
  passed 7/7. `pnpm exec biome check apps/api/src/finance/channel-copy.integration.test.ts`
  passed. Targeted TypeScript syntactic and semantic diagnostics returned zero.
- [x] Integrated [PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529)
  at `3ef23d970879e5a0807b56e2f84d901e71418eac` into `3d87c38e`. The host service is
  byte-identical to the parent. The journal then appended only Finance 0188 after authors 0187 (historical; now 0227 after 0226).
- [x] The combined stack passed 31/31 focused cases with the standard PostgreSQL 17.5
  Testcontainers fixtures. The first command passed 3 Finance copy, 8 Mail, 13 registry
  and 6 channel tests. The second passed the authenticated Finance conversation case.
  The third passed both files.

```bash
CI=1 GOMAXPROCS=1 pnpm exec vitest run --maxWorkers=1 --minWorkers=1 apps/api/src/finance/channel-copy.integration.test.ts integration/workspace-agent/mail.integration.test.ts packages/domain/src/workspace-agents.test.ts integration/workspace-agent/workspace-chat.integration.test.ts
CI=1 GOMAXPROCS=1 pnpm exec vitest run --maxWorkers=1 --minWorkers=1 integration/workspace-agent/conversation.integration.test.ts
pnpm exec biome check apps/api/src/finance/channel-copy.integration.test.ts integration/workspace-agent/workspace-chat.integration.test.ts
```

The host rejected mismatched grants. Incompatible stored schedules stayed out of setup and
returned 404 for turns and instructions. Reconnect, replay, cross-owner cursor rejection and
Finance transcript isolation passed with these guards. No live backfill or reader cutover.
Tracking policy remains with [PR #575 — Markdown tracking](https://github.com/coopersully/personal-os/pull/575).

## Follow-up from review

- [x] Finance approval finalization now also writes the Finance channel through the copy
  trigger. If the channel table stays locked past Finance's transaction limits, the terminal
  approval state and its report roll back together, and a blocked approval is not reclaimed
  when the channel recovers. Track this with slice 4c (retire Finance's old chat tables):
  finalization must keep or recover its outcome independently of channel delivery.
  Fixed by migration 0229's durable outbox; see [slice 4c](pr-finance-chat-retire.md).
