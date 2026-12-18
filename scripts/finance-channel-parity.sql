-- Run after 0238, before archive retirement, with an authorized read-only role
-- covering all owners: psql -X -v ON_ERROR_STOP=1 -f scripts/finance-channel-parity.sql
-- One statement, one snapshot. Only counts leave the database. Require zero
-- missing, changed, outbox and over-retry rows. Recheck pending deferred posts.
-- This cannot establish freeze, deployed versions, rollback window or backup.
-- See docs/issues/pr-finance-chat-retire.md for those independent gates.
WITH compared AS (
  SELECT m.user_id,
         v.id IS NULL AS missing,
         v.id IS NOT NULL AND (
           -- Finance sequence, not channel timestamp order, defines each owner's
           -- history. JSONB array equality preserves every reply source in order.
           (v.sequence, v.author_kind, v.text, v.record_refs, v.created_at,
            v.source_message_ids, v.run_id, v.source_operation_id, v.idempotency_key,
            v.case_id, v.case_owner_id)
           IS DISTINCT FROM
           (m.sequence, m.author_kind, m.text, m.record_refs, m.created_at::timestamptz(3),
            m.source_message_ids, m.run_id, m.source_operation_id, m.idempotency_key,
            m.case_id, m.case_owner_id)
           -- The view exposes the Finance author. Check the shared speaker too.
           OR c.author_kind IS DISTINCT FROM
              CASE m.author_kind WHEN 'user' THEN 'person' ELSE 'agent' END
           OR c.reply_to IS NOT NULL OR c.idempotency_key IS NOT NULL
         ) AS changed
  FROM public.finance_conversation_messages m
  -- New messages only exist on the channel. Compare the archived subset alone.
  LEFT JOIN public.finance_chat_messages v ON (v.user_id, v.id) = (m.user_id, m.id)
  LEFT JOIN public.workspace_chat_messages c
    ON (c.user_id, c.id) = (m.user_id, m.id) AND c.workspace = 'finances'
)
SELECT count(DISTINCT user_id) AS archived_owners,
       count(DISTINCT user_id) FILTER (WHERE missing OR changed) AS affected_owners,
       count(*) AS archived_messages,
       count(*) FILTER (WHERE missing) AS missing_messages,
       count(*) FILTER (WHERE changed) AS changed_messages,
       (SELECT count(*) FROM public.finance_channel_outbox) AS outbox_pending,
       (SELECT count(*) FROM public.finance_channel_outbox WHERE last_error_code = '23505') AS held_conflicts,
       (SELECT count(*) FROM public.finance_chat_deferred_posts) AS deferred_pending,
       (SELECT count(*) FROM public.finance_chat_deferred_posts WHERE attempts > 3) AS deferred_over_retry
FROM compared;
