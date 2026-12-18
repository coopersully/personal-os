# Retire Finance chat tables (slice 4c)

[Workspace agents slice 4c](../specs/workspace-agents-issues.md) moves Finance chat onto the shared
Finance channel and retires Finance's own chat tables. It follows
[PR #530 — Finance chat copy](pr-530-finance-chat.md) (migration 0227) and closes its
"Follow-up from review" item. This Markdown checklist tracks the effort; branch
`claude/automations-finchat`.

## Status

This branch is a coherent first step, not the whole slice. It decouples every Finance chat write
from the shared channel and fixes the approval-finalization rollback. Readers, the turn and batch
protocol, and the table drop remain. The reasons and the plan are below.

- [x] Finance approval finalization keeps its terminal state when the channel is locked
  (follow-up from PR #530 review).
- [x] Replace the synchronous copy trigger with a Finance-owned durable outbox
  (`finance_channel_outbox`, migration `0229_finance_channel_outbox`, journal idx 34, snapshot 0034).
- [x] Drain the outbox into the channel in separate short transactions (startup and every 30 s),
  with bounded lock waits, backoff and held conflicts.
- [x] Integration tests: finalization under a held channel lock, contention backoff, delivery,
  exact replay, held conflict, cascade on source deletion; history-copy tests updated.
- [ ] Move readers and writers (API, routes, MCP, mobile) onto `workspaceChat(tx, userId, "finances")`.
- [ ] Stop writing `finance_conversation_*` tables.
- [ ] Contract migration: drop the old tables after the history copy is verified complete.

## How finalization was decoupled

Before: every insert into `finance_conversation_messages` ran `copy_finance_channel_message`
through a trigger, inside the Finance transaction. Approval finalization (`processApproved` in
`apps/api/src/finance/batch-approval-service.ts`) writes its result message in the same bounded
transaction as the terminal approval state, so a held `workspace_chat_messages` lock hit the
bounded lock timeout (55P03), rolled back the terminal state and report, and counted a failure
toward `blocked`. The regression was reproduced by running the new test without 0229.

After: migration 0229 swaps that trigger, in one migration transaction, for one that only inserts
`(user_id, message_id)` into `finance_channel_outbox`. The outbox is Finance-owned and written only
by the inserting transaction, so it never contends with the channel. `drainFinanceChannelOutbox`
(`apps/api/src/finance/channel-outbox.ts`) delivers each due row in its own transaction with
`lock_timeout = 2s` and `statement_timeout = 5s`, using the same `copy_finance_channel_message`
projection as the history copy, and deletes the row on success. Failure increments `attempts`,
stores only the SQLSTATE and backs off (15 s doubling, capped at one hour). A conflict (23505)
keeps both records, waits six hours plus backoff and is reported for an operator, matching the
history-copy recovery. Delivery is idempotent, so a lost commit acknowledgment replays safely.
The outbox row cascades with its source message.

## Why readers did not move in this release

The channel cannot yet represent what Finance chat's external contract and causal ledger rely on:

| Finance concept | Used by | Channel today | Planned mapping |
| --- | --- | --- | --- |
| Per-owner `sequence` | History paging, `markRendered`, unread counts, batch cutoffs, mobile cursor | Millisecond `created_at` + id; ties sort differently (PR #530) | Keep a Finance-owned side table keyed by channel id holding `sequence`, or add an ordered column to the channel |
| Reply to many sources (`sourceMessageIds`) | Turn replies, causal claims, activity effects | `reply_to` is one message, unique per target | Side table of reply sources; `reply_to` set to the first source |
| `runId`, `sourceOperationId`, `caseId`/`caseOwnerId` FKs | Batch replies, SMS provenance, review-case links | Only `record_refs` | Case and run stay as `record_refs`; FK integrity needs the side table |
| Turns and turn messages (claim, deliver, acknowledge) | `begin/reply/acknowledge_finance_conversation_turn` | Channel delivery lease (`delivery_id`, `delivery_until`) claims one message per host | Map onto `process_workspace_chat` claims once it supports multi-message turns with a fixed cutoff |
| Batches (cursor key, delivered/acknowledged per message, evidence FK) | `get/reply/acknowledge_finance_conversation_batch`, conversation evidence | None | Keep `finance_conversation_batches` as a minimal side table referencing channel ids |
| Read cursor | Mobile unread badge, `markRendered` | None | Generic per-workspace read mark on the channel |

`finance_conversation_messages` is also the causal ledger: effect receipts, conversation evidence,
activity joins and SMS acknowledgement validate financial effects against its ids, text and
sequence. Moving that ledger needs its own reviewed design, so this release keeps every reader and
the API/MCP shapes unchanged. MCP and the app still read the same rows, so MCP never shows less
than the UI.

## Rollout

1. Deploy with one migration-capable API instance. 0229 creates the outbox and swaps the trigger
   atomically; no rows are rewritten. Old instances that still run during rollout insert Finance
   messages normally; the new trigger queues them and the new instance drains them.
2. Confirm the drain: `SELECT count(*), max(attempts), min(next_attempt_at) FROM finance_channel_outbox;`
   should fall to zero within a minute of quiet traffic. Log lines report only counts.
3. Continue the PR #530 history copy (`copy_finance_channel_batch`) until a committed batch returns
   zero. Rows behind its cursor now arrive through the outbox instead of the trigger.

Channel readers (coordinator excerpts, `workspaceChat` history) may now lag Finance by up to one
drain interval (30 s) or longer under contention. Finance chat itself is unaffected: it still reads
its own tables.

## Rollback

- Code rollback to a build without the drain is safe: Finance reads and writes are unchanged and the
  outbox only accumulates. Drain it by redeploying, or by an operator in an authorized session,
  one short transaction per row:
  `BEGIN; SET LOCAL lock_timeout='2s'; SELECT copy_finance_channel_message(message_id) FROM finance_channel_outbox WHERE message_id = $1; DELETE FROM finance_channel_outbox WHERE message_id = $1; COMMIT;`
- Do not edit or delete migration 0229. To restore synchronous copying, add a new forward
  migration; that would reintroduce the finalization rollback and is not recommended.

## Contract step (follow-up, not in this release)

A later migration drops `finance_conversation_messages`, turns, turn messages, batches, batch
messages, read cursors, `finance_conversations`, the outbox and the copy functions and progress
table. Gate it on all of:

1. Every reader and writer above has moved to the channel (plus any minimal side tables) and that
   release has been live long enough for rollback to be out of window.
2. The history copy finished: a committed `copy_finance_channel_batch` returned zero, and
   `SELECT count(*) FROM finance_conversation_messages f LEFT JOIN workspace_chat_messages c ON c.user_id=f.user_id AND c.workspace='finances' AND c.id=f.id WHERE c.id IS NULL` is zero.
3. `finance_channel_outbox` is empty with no held conflicts.
4. Causal-ledger consumers (effect receipts, conversation evidence, activity, SMS acknowledgement)
   validate against the channel or a retained side table.
5. A backup is taken before the drop; restoring is an incident operation.

## Verification

- `CI=1 pnpm exec vitest run apps/api/src/finance/channel-outbox.integration.test.ts` — 2/2.
  Without 0229 the finalization case fails with 55P03 inside the Finance insert (reproduced).
- See the run log below for the focused suite.

Run log (December 18, PostgreSQL 17.5 Testcontainers):

```bash
CI=1 pnpm exec vitest run --maxWorkers=3 apps/api/src/finance/channel-outbox.integration.test.ts apps/api/src/finance-channel-copy.integration.test.ts packages/database/src/baseline-migrations.integration.test.ts integration/workspace-agent apps/api/src/finance/conversation-service.integration.test.ts apps/api/src/finance/conversation-unread-service.integration.test.ts apps/api/src/finance/conversation-agent.integration.test.ts apps/api/src/finance/conversation-causality.integration.test.ts apps/api/src/finance/transaction-limits.integration.test.ts apps/api/src/finance/review-batch-service.integration.test.ts apps/api/src/finance-effect-lineage.integration.test.ts apps/api/src/finance/sms-context-completion.integration.test.ts apps/api/src/native-push-service.integration.test.ts packages/database/src/schema.test.ts
```

- 49 files, 442 tests passed. `tsc -p apps/api --noEmit`, `tsc -p integration --noEmit` and
  `@personal-os/database typecheck` passed; Biome passed on changed files.
- Full `pnpm verify`, independent review and production lock timing are outstanding.
