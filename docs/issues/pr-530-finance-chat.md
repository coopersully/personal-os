# Finance chat copy

[PR #530 — Finance chat](https://github.com/coopersully/personal-os/pull/530) implements
[workspace agents slice 4b](../specs/workspace-agents-issues.md) on
[PR #529 — Agent channels](https://github.com/coopersully/personal-os/pull/529), ahead of
[PR #531 — Coordinator](https://github.com/coopersully/personal-os/pull/531).
This Markdown checklist tracks the assignment.

- [x] Reproduce silent conflicts, timestamp rounding and ambiguous order in the original copy.
- [ ] Keep the parent schema and applied ledger intact. Check migration order before publication.
- [x] Mirror new writes atomically and reject conflicting payloads without crossing owners.
- [x] Move history to bounded, resumable, retry-safe batches with explicit progress and recovery.
- [ ] Verify fresh installation, upgrade, conflict rollback, isolation, ties and retry behavior.
- [ ] Check Finance and Mail compatibility, formatting, types and builds.
- [ ] Review final diff, publish the existing draft and inspect checks.
- [ ] Before merge, confirm stack ordering and complete release verification.

## Decision and recovery

[Channel design](../specs/workspace-agents.md#4-one-channel-per-workspace) and
[rollout policy](../engineering/database-migrations.md#safe-rollout-shape) govern the copy.
Install the shared authors change first, then the Finance trigger and checkpoint. The draft
uses 0187 and 0188 after main's 0186. Recheck the actual parent journal, snapshots and SQL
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
