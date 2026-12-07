# Mail ingest events

Other workspaces react to newly arrived mail through one provider-agnostic event instead of
reading Mail tables. This boundary specializes
[`external-boundary-reliability.md`](external-boundary-reliability.md) and
[`connector-reliability.md`](connector-reliability.md).

## Contract

- **Name:** `MailMessageIngestedEvent`, schema version 1, defined with its Zod schema,
  `MailMessageIngestedConsumer` and the authentication parser in
  [`packages/domain/src/mail-ingest.ts`](../../packages/domain/src/mail-ingest.ts).
- **Hook:** a consumer implements `onMailMessageIngested(event)` and is registered through the
  API's `mailIngestConsumers` dependency. No consumer ships yet; Finances will register one.
- **Payload:** owner, account, provider (`google`, `icloud`, `imap`, `microsoft`), nohmi message and
  conversation IDs, sender, To and Cc addresses (lowercased, de-duplicated), `deliveredTo`
  (Delivered-To, else the account address), DKIM/SPF/DMARC verdicts with the DMARC-aligned
  domain, received time, subject, plain-text body capped at 20,000 characters (derived from HTML
  when the message has no text part), and the provider revision.
- **Deduplication:** delivery is at least once. Consumers dedupe on `messageId`.

## When an event is produced

Mail sync writes one `mail_ingest_outbox` row in the same projection transaction that first
inserts the `mail_messages` row, so the event exists exactly when the message is durably visible.
A row is written only when:

- the message row was inserted by this projection, not updated (`xmax = 0`), so re-syncs,
  re-fetches and flag changes never announce again;
- the sender is not the connected account address; and
- the message is in at least one mailbox that is not Sent, Drafts, Spam or Trash (unknown or
  custom mailboxes count as inbound; no membership counts as inbound).

The outbox is unique per account on the RFC 5322 Message-ID, falling back to the provider message
ID. A message moved between IMAP mailboxes gets a new provider identity but keeps its Message-ID,
so it is not announced twice. The first sync of a newly connected account announces the recent
inbound mail it projects; consumers filter on `receivedAt` if they only want new arrivals.

## Sender authentication

Verdicts come from `Authentication-Results` headers (RFC 8601) the provider exposes: Gmail
message headers and IMAP message source today, Graph `internetMessageHeaders` for Outlook later.
Only results stamped by the receiving provider are trusted, because a sender can forge the header:
`mx.google.com` for Gmail, `*.icloud.com` for iCloud, and for generic IMAP the topmost header's
authserv-id (the receiving server prepends its result). Missing headers yield `unknown`;
`softfail`, `neutral`, `policy` and `permerror` map to `fail`; `temperror` maps to `unknown`.

## Delivery

The scheduled API pass (every minute) drains the outbox:

| Concern | Behavior |
| --- | --- |
| Commit point | The outbox row commits with the message projection. |
| Claim | Up to 50 due rows with `FOR UPDATE SKIP LOCKED` and a five-minute lease; an expired lease is reclaimable after process loss. |
| Delivery | Each consumer runs with a 30-second timeout. A row is `delivered` only when every consumer accepts it. |
| Retry | Any consumer failure retries the whole row after 1, 5, 15, then 60 minutes; ten attempts or an invalid payload end in `failed` with a safe `last_error_code`. |
| Shutdown | Unprocessed claimed rows are released immediately. |
| No consumer | Rows stay `pending` so a consumer shipped later still receives recent mail. |
| Retention | Rows older than 30 days are pruned in bounded batches whatever their state. |
| Observation | Retries and terminal failures log `mail_ingest_delivery_retry` / `mail_ingest_delivery_failed` with the outbox row ID and consumer name, never message content. |

## What tests do not prove

Tests cover parsing, projection, deduplication, retry, lease release and pruning against a real
PostgreSQL. They do not prove which `Authentication-Results` headers a given IMAP server writes,
whether it strips forged ones, or production consumer latency. Check the first production events
for each provider before relying on a verdict for a security decision.
