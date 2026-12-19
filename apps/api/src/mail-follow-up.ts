import { mailObligations, mailThreads, managedMailDecisions } from "@personal-os/database";
import { type SQL, sql } from "drizzle-orm";

// One conversation, one account, one expected participant. Never guess which of
// several recipients owes a response. Mail projection lacks Auto-Submitted, so
// treat obvious machine replies as inconclusive and retain the wait.
function participantReplySql(after: SQL, recipients: SQL) {
  return sql`exists (
    select 1 from mail_messages reply
    where reply.thread_id=origin.thread_id
      and reply.received_at > ${after}
      and reply.id<>origin.id
      and jsonb_array_length(${recipients})=1
      and lower(trim(reply.from_address->>'address'))=lower(trim(${recipients}->0->>'address'))
      and trim(reply.from_address->>'address') like '%@%'
      and split_part(reply.from_address->>'address','@',1) !~* '^(mailer-daemon|postmaster|no-?reply|do-?not-?reply|bounces?)([+.-]|$)'
      and trim(reply.body_text) <> ''
      and left(reply.body_text,512) !~* '(out of (the )?office|auto(matic|mated)?[- ]?(reply|response)|delivery (status notification|failure|has failed)|undeliverable|message (was )?not delivered|address not found)'
      and not exists (select 1 from calendar_accounts own
        where own.user_id=conversation.user_id
          and lower(trim(own.email))=lower(trim(reply.from_address->>'address')))
      and not exists (select 1 from jsonb_array_elements_text(reply.provider_mailbox_ids) box(id)
        where upper(trim(box.id)) in ('SENT','DRAFT','SPAM','TRASH') or exists (
          select 1 from mailboxes folder where folder.account_id=conversation.account_id
          and folder.remote_mailbox_id=box.id and folder.role in ('sent','drafts','spam','trash')))
      and not exists (select 1 from mail_messages earlier
        where earlier.thread_id=origin.thread_id and earlier.received_at<=${after}
        and earlier.message_id=reply.message_id)
  )`;
}

// Only a projected sent message is authoritative for an independent obligation.
// Do not expose addresses or message bodies to the assessment ledger.
export function obligationAnsweredSql() {
  return sql<boolean>`exists (
    select 1 from mail_messages origin join mail_threads conversation on conversation.id=origin.thread_id
    join calendar_accounts account on account.id=conversation.account_id and account.user_id=conversation.user_id and account.mail_enabled
    where origin.id=${mailObligations.sourceMessageId} and origin.thread_id=${mailObligations.threadId}
      and conversation.user_id=${mailObligations.userId} and conversation.deleted_at is null
      and ${mailObligations.kind}='follow_up'
      and exists (select 1 from jsonb_array_elements_text(origin.provider_mailbox_ids) box(id)
        where upper(trim(box.id))='SENT' or exists (
          select 1 from mailboxes folder where folder.account_id=conversation.account_id
          and folder.remote_mailbox_id=box.id and folder.role='sent'))
      and ${participantReplySql(sql`origin.received_at`, sql`origin.to_addresses`)}
  )`;
}

// A resurfaced decision clears draftId. Its obligation key still identifies
// the original confirmed receipt, even if sync delivered unrelated messages.
const waitRecipients = sql`(case when sent.id is not null then sent.to_addresses
    when lower(origin.from_address->>'address')=lower(account.email) then origin.to_addresses
    when jsonb_array_length(origin.reply_to_addresses)>0 then origin.reply_to_addresses
    else jsonb_build_array(origin.from_address) end)`;
const waitSince = sql`coalesce(sent.sent_at,origin.received_at)`;
const waitSource = sql`from mail_messages origin
    join mail_threads conversation on conversation.id=origin.thread_id
    join calendar_accounts account on account.id=conversation.account_id and account.user_id=conversation.user_id and account.mail_enabled
    left join managed_mail_decisions decision on decision.thread_id=conversation.id
      and decision.user_id=conversation.user_id and decision.card->>'sourceMessageId'=origin.id::text
    left join mail_drafts sent on sent.thread_id=conversation.id and sent.account_id=conversation.account_id
      and sent.user_id=conversation.user_id and sent.send_status='sent' and sent.sent_at is not null
      and (sent.id=decision.draft_id or (decision.draft_id is null and decision.card->>'obligationKey'='follow_up:'||sent.id::text))
      and exists(select 1 from managed_mail_send_receipts receipt where receipt.thread_id=conversation.id and receipt.draft_id=sent.id)
    where origin.id=anchor.id and conversation.deleted_at is null
      and (sent.id is not null or (decision.draft_id is null and coalesce(decision.card->>'obligationKey','') !~ '^follow_up:[0-9a-f-]{36}$'))`;
function waitAnsweredSql() {
  return sql`exists (select 1 ${waitSource} and ${participantReplySql(waitSince, waitRecipients)})`;
}

export function managedAnsweredSql() {
  return sql<boolean>`exists(select 1 from mail_messages anchor where anchor.thread_id=${managedMailDecisions.threadId}
    and anchor.id::text=${managedMailDecisions.card}->>'sourceMessageId' and ${waitAnsweredSql()})`;
}

function activeWaitAnchors(userId: string, at: Date) {
  return sql`select anchor.id,anchor.received_at from managed_mail_lists l join managed_mail_links link on link.list_id=l.id
    join mail_messages anchor on anchor.id=link.message_id
    where l.user_id=${userId} and l.enabled and l.kind='waiting' and anchor.thread_id=${mailThreads.id}
      and (l.expires_at is null or l.expires_at>${at})
      and (not l.agent_managed or not ${waitAnsweredSql()})`;
}

// A later bystander message cannot change the participant or start time. If
// several anchors or recipients remain, the glance retains the wait unnamed.
export function managedWaitDetailsSql(userId: string, at: Date) {
  return sql`(
    select anchor.id, coalesce(evidence.since,anchor.received_at) as since,
      case when count(*) over ()=1 and jsonb_array_length(evidence.recipients)=1
        and not exists(select 1 from calendar_accounts own where own.user_id=${userId}
          and lower(trim(own.email))=lower(trim(evidence.recipients->0->>'address')))
        then evidence.recipients->0 end as person
    from (${activeWaitAnchors(userId, at)}) anchor
    left join lateral (select ${waitRecipients} as recipients,${waitSince} as since ${waitSource}) evidence on true
    order by since, anchor.id limit 1
  ) managed_wait`;
}

export function managedWaitingSql(userId: string, at: Date, plainRuleFallback?: SQL) {
  const waiting = sql`exists (${activeWaitAnchors(userId, at)})`;
  if (!plainRuleFallback) return waiting;
  return sql`(${waiting} or (${plainRuleFallback}
    and not exists(select 1 from managed_mail_decisions d where d.user_id=${userId} and d.thread_id=${mailThreads.id}
      and (d.card->>'category'='follow_up' or d.card->>'expectedReplyAt' is not null or d.draft_id is not null))
    and not exists(select 1 from managed_mail_links link join managed_mail_lists l on l.id=link.list_id
      join mail_messages m on m.id=link.message_id where m.thread_id=${mailThreads.id} and l.user_id=${userId} and l.kind='waiting')
  ))`;
}

export function clearAnsweredWaitsSql(userId: string) {
  return sql`delete from managed_mail_links link using managed_mail_lists list, mail_messages anchor, mail_threads thread
      where link.list_id=list.id and list.user_id=${userId} and list.kind='waiting' and list.agent_managed and list.enabled
      and anchor.id=link.message_id and thread.id=anchor.thread_id and thread.user_id=list.user_id
      and ${waitAnsweredSql()}
      returning link.list_id`;
}
