# Retire Finance chat tables (slice 4c)

[Workspace agents slice 4c](../specs/workspace-agents-issues.md) moves Finance chat onto the shared
Finance channel and retires Finance's own chat tables. It follows
[PR #530 — Finance chat copy](pr-530-finance-chat.md) (migration 0227) and closes its
"Follow-up from review" item. This Markdown checklist tracks the effort. Step 1 was branch
`claude/automations-finchat` (PR #632, merged); step 2 is branch `claude/automations-finledger`.

## Status

Step 1 (PR #632) decoupled Finance writes from the channel with an outbox. Step 2 (this branch,
migration `0238_finance_chat_on_channel`, journal idx 48, snapshot 0048) makes the shared Finance
channel the message store: every reader and writer moved, and nothing writes
`finance_conversation_messages` any more. Only the gated contract drop remains.

### Step 1 (PR #632)

- [x] Finance approval finalization keeps its terminal state when the channel is locked
  (follow-up from PR #530 review).
- [x] Replace the synchronous copy trigger with a Finance-owned durable outbox
  (`finance_channel_outbox`, migration `0229_finance_channel_outbox`, journal idx 34, snapshot 0034).
- [x] Drain the outbox into the channel in separate short transactions (startup and every 30 s),
  with bounded lock waits, backoff and held conflicts.
- [x] Integration tests: finalization under a held channel lock, contention backoff, delivery,
  exact replay, held conflict, cascade on source deletion; history-copy tests updated.

### Step 2 (branch `claude/automations-finledger`)

- [x] `finance_chat_message_facts`: Finance-owned facts keyed by the channel message id (owner
  sequence, Finance idempotency key, every reply source, run, source operation and case links,
  with the same unique indexes, foreign keys and checks the archive had). Its foreign key to the
  channel row cascades.
- [x] `finance_chat_messages` view: channel content joined to its facts, exposing the archive's
  columns, so every reader keeps its query and the API/MCP shapes are unchanged.
- [x] Migration 0238 copies every archived message into the channel under its own id (keeping rows
  the history copy or outbox already delivered), fails closed with 23505 if an existing channel row
  differs, backfills the facts, delivers the outbox, and repoints the turn-message and
  batch-message foreign keys to the facts.
- [x] Immutability moves with the ledger: triggers reject changes to a Finance message's channel
  content and to its facts; a deleted review case may still clear the link; the channel's delivery
  columns stay writable.
- [x] Every writer (owner send, turn reply, batch reply, card publish, question and answer
  mirrors, SMS context, QA fixtures) writes channel row and facts in its own transaction through
  `insertFinanceChatMessages` (`apps/api/src/finance/chat-messages.ts`).
- [x] Approved-batch results never touch the channel in the finalization transaction: they are
  queued in `finance_chat_deferred_posts` (id reserved and recorded in the audit), posted right
  after commit, and retried by the 30 s Finance channel drain with bounded lock waits and backoff.
- [x] Every reader (history, unread, turns, batches, causality, evidence, activity, attention, SMS
  acknowledgement, native push, review and question mirrors) reads the view.
- [x] Overlap with a previous-release instance: `copy_finance_channel_message` now also writes the
  facts, so an archive insert during the switch reaches Finance chat through the outbox drain.
- [x] Tests: upgrade with a held conflict (fails closed, then succeeds after the operator removes
  the stray row), preserved ids/order/content, overlap delivery, immutability, finalization under
  a held channel lock, deferred post replay, and channel-store uniqueness.
- [ ] Contract migration (gated below).

#### Review fixes (independent review, December 18)

- [x] Overlap drain no longer orphans a channel row: `copy_finance_channel_message` skips only an
  exact replay (`ON CONFLICT (user_id, id)`). An archive row whose Finance key, sequence or
  operation a current-release message already holds raises 23505, rolls back its channel row and is
  held for an operator (runbook below). Test: colliding idempotency key → held conflict, no orphan.
- [x] Text limit matches the archive exactly: `financeChatTextLength` trims only ASCII spaces and
  counts code points, and a `BEFORE INSERT` trigger on the facts
  (`finance_chat_message_facts_text_check`, 23514) enforces `length(btrim(body)) BETWEEN 1 AND 10000`
  on the channel body for any writer. The channel itself gets no new constraint. Tests: emoji at
  10000/10001, space-only, empty and newline-only text, and a raw insert that bypasses the store.
- [x] `deferFinanceChatPost` checks the facts for the agent key first and reserves nothing when the
  result is already in the chat, so the approval audit records `messageId: null` as it did before
  this PR, never an id that is never stored.
- [x] Turn and batch members now cascade from their facts. The test for owner deletion with batch
  members showed it failed with 23503 (also on the pre-0238 archive keys: the message's NO ACTION
  check ran before the run → batch → member cascade). Facts are only removed with their channel row,
  so cascading loses no ledger record. Tests: owner deletion with turn and batch members, review-case
  deletion clearing the facts' case link, and an old-instance turn or batch member for an undrained
  message failing its foreign key (23503) until the drain delivers it.

### What stays Finance-owned, and why

| Finance concept | Where it lives after step 2 | Why |
| --- | --- | --- |
| Message body, author, record links, time | Channel row | The channel is the store |
| Per-owner `sequence` | `finance_chat_message_facts.sequence`, allocated by `finance_conversations` | The channel orders by millisecond time; Finance needs a gapless owner order for cursors and cutoffs |
| Reply sources (`sourceMessageIds`) | Facts | The channel's `reply_to` is one message, unique per target |
| `runId`, `sourceOperationId`, case links | Facts, with foreign keys | Effect receipts, evidence and SMS acknowledgement validate against them |
| Finance idempotency | Facts unique index | Keys are Finance-scoped; channel `idempotency_key` stays null on Finance rows |
| Turns and turn messages | Kept, now keyed to facts | `process_workspace_chat` does not yet claim multi-message turns with a fixed cutoff |
| Batches and batch messages | Kept, now keyed to facts | The planned mapping keeps them as a Finance side table |
| Read cursor | Kept (`finance_conversation_read_cursors`) | A generic per-workspace read mark does not exist yet |

The channel's `reply_to` stays null on Finance rows, matching the history copy. Generic channel
readers see Finance messages as before.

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

## Rollout (step 1, PR #632)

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

## Rollout (step 2)

1. Confirm no held conflict first: `SELECT count(*) FROM finance_channel_outbox WHERE last_error_code = '23505';`
   should be zero. A conflict makes 0238 fail closed (nothing applied, API does not start); resolve
   it by inspecting both records and removing the stray channel row, then redeploy.
2. Deploy with one migration-capable API instance after the encrypted pre-switch backup. 0238
   copies and backfills one owner's chat history in the migration transaction; it is bounded by that
   history (thousands of rows at most) and replaces the remaining resumable history copy.
3. Verify: `SELECT (SELECT count(*) FROM finance_conversation_messages) AS archive, (SELECT count(*) FROM finance_chat_message_facts) AS facts, (SELECT count(*) FROM finance_channel_outbox) AS outbox, (SELECT count(*) FROM finance_chat_deferred_posts) AS deferred;`
   archive equals facts, outbox is zero, and deferred falls to zero within a minute.
4. Open Finance chat in the app and over MCP: history, unread badge and a new owner message behave
   as before; an approved batch result appears and notifies.

During the switch an old instance may still insert into the archive; its outbox row delivers the
message and its facts on the next drain. If an old instance writes a turn or batch member for a
message not yet drained, that write fails its new foreign key (23503) and the host retries. If the
old instance's message collides with one this release stored (same Finance key), the drain holds it
as a conflict; see the runbook below.

### Held overlap conflict (operator runbook)

An outbox row held with `last_error_code = '23505'` after 0238 means the previous release wrote an
archive message that collides with a message this release already stored: same channel id with
different content (step 1 case), or the same Finance idempotency key, sequence or source operation.
Nothing is half-delivered: the channel row rolled back with the facts. In an authorized session:

1. Find the collision without reading message text:
   ```sql
   SELECT o.message_id, m.author_kind, m.sequence, m.idempotency_key, m.source_operation_id,
          f.id AS existing_id, f.sequence AS existing_sequence
   FROM finance_channel_outbox o
   JOIN finance_conversation_messages m ON m.id = o.message_id
   LEFT JOIN finance_chat_message_facts f ON f.user_id = m.user_id AND (
     f.id = m.id OR f.sequence = m.sequence OR f.source_operation_id = m.source_operation_id
     OR (f.author_kind = m.author_kind AND f.idempotency_key = m.idempotency_key))
   WHERE o.last_error_code = '23505';
   ```
2. Same key or operation as `existing_id`: both instances handled one retried request, and the
   stored message is authoritative. Delete the archive row
   (`DELETE FROM finance_conversation_messages WHERE id = $1;`); its outbox row cascades.
3. Same channel id, different content: remove the stray channel row as in step 1 of the rollout.
4. A sequence collision with a different key should not occur (both releases allocate from
   `finance_conversations`). Do not edit facts; keep both records and escalate.
5. Confirm `SELECT count(*) FROM finance_channel_outbox;` reaches zero before the contract step.

## Rollback (step 2)

- Code rollback to the step 1 build is unsafe after 0238: the old build reads and writes only the
  archive, so messages written since 0238 disappear from its Finance chat and its turn writes fail
  the repointed foreign keys. Roll forward instead. If a rollback is unavoidable, restore the
  pre-switch backup (an incident operation) and accept the loss of chat written since.
- Do not edit or delete migration 0238; corrections are new forward migrations.

## Rollback (step 1)

- Code rollback to a build without the drain is safe: Finance reads and writes are unchanged and the
  outbox only accumulates. Drain it by redeploying, or by an operator in an authorized session,
  one short transaction per row:
  `BEGIN; SET LOCAL lock_timeout='2s'; SELECT copy_finance_channel_message(message_id) FROM finance_channel_outbox WHERE message_id = $1; DELETE FROM finance_channel_outbox WHERE message_id = $1; COMMIT;`
- Do not edit or delete migration 0229. To restore synchronous copying, add a new forward
  migration; that would reintroduce the finalization rollback and is not recommended.

## Contract step (follow-up, gated; not in this release)

A later migration drops the archive and the copy machinery. Turns, batches, read cursors and
`finance_conversations` stay: they are the Finance side tables above, already keyed to the facts.

After 0238, run the [parity check](../../scripts/finance-channel-parity.sql) from the repository
root with an authorized read-only connection covering all owners.

```sh
psql -X -v ON_ERROR_STOP=1 -f scripts/finance-channel-parity.sql
```

Record the check time and aggregate counts. The query compares each archived message with its
owner’s channel copy in one snapshot, including sequence, content and ordered reply sources.
New channel-only messages are expected. An error or partial owner coverage leaves parity unverified.
Recheck pending deferred posts after the drain. Verify deployment, archive freeze, rollback window
and backup separately. Gate the migration on all of the following.

1. The step 2 release has been live in production past its rollback window, with no previous-release
   instance left.
2. Every archived message has matching facts and a channel row. Require zero `missing_messages`
   and `changed_messages`.
3. Confirm no archive writes since the release using database write history. Check that
   `SELECT max(created_at) FROM finance_conversation_messages;` predates the deploy for a nonempty
   archive. Message timestamps alone cannot detect backdated writes.
4. Require zero `outbox_pending`, `held_conflicts` and `deferred_over_retry` (more than three attempts).
5. An encrypted backup is taken immediately before; restoring is an incident operation.

Migration SQL (one transaction; also remove `legacyFinanceConversationMessages`,
`financeChannelOutbox` and `financeChannelCopyProgress` from `schema.ts` and regenerate):

```sql
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM finance_conversation_messages m
             LEFT JOIN finance_chat_messages v ON v.user_id = m.user_id AND v.id = m.id
             WHERE v.id IS NULL)
     OR EXISTS (SELECT 1 FROM finance_channel_outbox) THEN
    RAISE EXCEPTION 'Finance chat archive is not fully on the channel' USING ERRCODE = '55000';
  END IF;
END $$;
DROP TRIGGER finance_conversation_message_to_outbox ON finance_conversation_messages;
DROP FUNCTION finance_conversation_message_to_outbox();
DROP FUNCTION copy_finance_channel_batch(integer);
DROP FUNCTION copy_finance_channel_message(uuid);
DROP TABLE finance_channel_outbox;
DROP TABLE finance_channel_copy_progress;
DROP TABLE finance_conversation_messages;
```

`finance_conversation_reject_update()` stays: batches and evidence still use it. After the drop,
remove the Finance branch of the step 2 overlap note and the outbox drain from `app.ts`/`main.ts`.

## Verification

### Step 2

Review-fix run log (December 18, PostgreSQL 17.5 Testcontainers):

- The focused suite below plus the step 1 command, `conversation-service.test.ts`,
  `review-action-service.test.ts`, the batch approval suites, `conversation-evidence-service`,
  the unit activity tests and `app.edges`: 70 files, 869 tests passed. `channel-outbox` now has
  8 tests (4 new); the overlap test fails with the previous `ON CONFLICT DO NOTHING` (reproduced).
- The pre-0238 schema also fails owner deletion with a batch member (23503, reproduced in a
  scratch test against migrations without 0238); 0238 now cascades members from their facts.
- `drizzle-kit generate` reports no schema changes against snapshot 0048. `tsc --noEmit` passed
  for apps/api, integration and packages/database; Biome passed on changed files.

Run log (December 18, PostgreSQL 17.5 Testcontainers):

- Focused suite (the step 1 command below plus `conversation-persistence`, `conversation-causality`,
  `conversation-review-mirror`, `conversation-question-mirror`, `conversation-evidence`,
  `activity-effects`, `attention-service`, `activity-notification-store`, both QA fixture suites,
  `maintenance-service`, `workspace-chat`, `maintenance-tick` and `app` tests): 63 files, 714 tests
  passed.
- `CI=1 pnpm exec vitest run apps/api/src/finance apps/api/src/finance-*.test.ts`: 167 files; the
  two unit fixtures that fake the message table (`conversation-service.test.ts`,
  `review-action-service.test.ts`) were then routed through the store (44/44), and
  `finance-service.guards.integration.test.ts` passed on rerun (timing flake, unrelated).
- App, routes, texting, search and MCP Finance chat suites: 47 files, 445 tests passed.
- `chat-messages.ts` coverage from its integration tests: 95.7% statements, 95.3% branches,
  98.3% lines.
`tsc --noEmit` passed for apps/api, apps/mcp, apps/mobile, integration, packages/database and
packages/domain; Biome passed on changed files. Full `pnpm verify` and independent review are
outstanding.

### Step 1

- `CI=1 pnpm exec vitest run apps/api/src/finance/channel-outbox.integration.test.ts` — 2/2.
  Without 0229 the finalization case fails with 55P03 inside the Finance insert (reproduced).
- See the run log below for the focused suite.

Run log (December 18, PostgreSQL 17.5 Testcontainers):

```bash
CI=1 pnpm exec vitest run --maxWorkers=3 apps/api/src/finance/channel-outbox.integration.test.ts apps/api/src/finance/channel-copy.integration.test.ts packages/database/src/baseline-migrations.integration.test.ts integration/workspace-agent apps/api/src/finance/conversation-service.integration.test.ts apps/api/src/finance/conversation-unread-service.integration.test.ts apps/api/src/finance/conversation-agent.integration.test.ts apps/api/src/finance/conversation-causality.integration.test.ts apps/api/src/finance/transaction-limits.integration.test.ts apps/api/src/finance/review-batch-service.integration.test.ts apps/api/src/finance/effect-lineage.integration.test.ts apps/api/src/finance/sms-context-completion.integration.test.ts apps/api/src/notifications/native-push-service.integration.test.ts packages/database/src/schema.test.ts
```

- 49 files, 442 tests passed. `tsc -p apps/api --noEmit`, `tsc -p integration --noEmit` and
  `@personal-os/database typecheck` passed; Biome passed on changed files.
- Full `pnpm verify`, independent review and production lock timing are outstanding.
