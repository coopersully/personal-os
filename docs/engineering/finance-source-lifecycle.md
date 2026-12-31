# Finance source lifecycle and repair

Finance preserves useful account and ledger data while exposing incomplete source evidence.
Account balances are observations; account-level trust does not establish that all obligations
are known or that the balance is available to spend.

## Connection and synchronization

Plaid Link uses the existing Transactions connection. The account snapshot returned after token
exchange supplies the selected accounts; the durable Item owns credentials, paging cursor and
sync claims. Newly connected accounts start stale and due for synchronization. Later syncs update
only accounts still attached to that Item. Provider replay, pending replacement and removal use
the existing transaction identities and tombstones.

A missing account in an otherwise healthy Item keeps its account-specific blocked state and last
successful timestamp. Other accounts remain usable. Item-wide failures take precedence over
account shadows, so reconnect and automatic retry guidance refers to the current connection.
Do not turn a successful sibling sync into evidence that the missing account was refreshed.

Manual accounts retain their recorded balances and do not need a provider. Planning summaries
remain qualified when included balances are missing, ownership is unresolved, a source is not
current, a connected Plaid source has never synchronized, or multiple included accounts are
possible duplicates. Empty coverage is not verified zero. Excluded accounts retain inspection
and duplicate warnings but do not contribute to planning totals or duplicate uncertainty among
included accounts. Consult ledger health for elapsed freshness and unresolved ledger work.

## Disconnect and reconnect

Account disconnect stops local synchronization for that account and preserves its transactions,
last recorded balance and stable remote account identity. It removes the canonical Item link and legacy
account credentials. A Plaid account becomes blocked with reconnect guidance and no scheduled
retry. Reconnecting the same remote account reuses its existing ledger identity.

Sibling accounts retain their Item and continue synchronizing. Disconnecting the final attached
account deletes the local Item credential. Disconnect checks tenant ownership and locks topology,
Item and accounts in that order. An active Item or legacy account sync claim rejects disconnect
with a retry-after-sync message; it does not report completion while provider work remains active.
Repeated requests with the same idempotency key return the recorded result without another audit.

The deployment migration detaches accounts left in the exact legacy disconnected shape and deletes
only Items with no remaining account pointer. Healthy siblings keep their Item. The former disconnect
path erased the remote account ID, so those existing accounts cannot automatically recover ledger
identity; reconnect remains explicit and may create a new account record when the provider identity
cannot be matched.

This is local disconnection, not proof of institution-side consent revocation. Manage provider
consent at the institution. The connector does not implement an Item-removal API, and synthetic
tests do not establish real consent, production coverage, reconnect frequency or remote revocation.
Deleting an account is a separate data-control operation with its existing ledger/guidance guards.

## Duplicate detection and reviewed resolution

Plaid account IDs can change across separate authorizations of the same institution login. Retain
optional provider institution ID, account mask, original provider name and persistent account ID
alongside each projection. Existing records remain unchanged until an authoritative account snapshot
supplies this evidence. Only the mask enters the ordinary account response; provider IDs remain
internal. Two populated persistent IDs take precedence, including when they contradict matching
institution/mask/name. Otherwise the complete institution/mask/provider-name tuple supplies a
possible identity match. Institution or editable display name alone cannot block a connection.

Connection hints from Link/Hosted Link can reject a known duplicate before token exchange. The
transactional owner topology lock repeats the check against provider-returned identity before
saving new account IDs; exact-ID relinks retain their ledger. Intentionally stopped records do not
block new consent. Missing hints and concurrent new authorizations can still reach provider exchange
before another local commit; this guard prevents duplicate local projections, not every provider
charge. Both direct Link and hosted completion retain an encrypted exchanged-Item receipt before
account reads and projection. A direct post-exchange failure returns its safe connection ID for
canonical completion; retry reuses that receipt rather than exchanging a consumed public token.
Only successful atomic projection attaches account IDs and clears the receipt. A total credential
storage outage can still prevent retention after the bounded retries; its redacted failure is
reported explicitly. No automatic Item removal or provider consent revocation is implemented.

The account-list duplicate groups combine display-name warnings with retained provider evidence,
so a user rename cannot hide matching provider identities. Groups remain owner-scoped and qualify
planning trust when multiple included records are possible duplicates. Warnings never authorize a
merge or deletion.

The signed-in Accounts page offers **Compare duplicates** and requires choosing a connected,
current account to keep.
The selector and comparison identify each local record with a stable reference, falling back to
the full identifier when shortened references collide; identical names, masks and timestamps must
not make keeper choices indistinguishable.
The server compares owner-scoped ledger entries by date, signed amount, currency, direction,
merchant and pending state, counting matches as a multiset. These are possible
matching charges, not proof that two financial events are identical. Show overlapping and unique
history counts, both account identities, freshness and the consequence before confirmation.

Resolution uses a fingerprint of both accounts, authoritative Item state and complete transaction
row evidence. It rechecks the preview under the owner topology/account/ledger locks and rejects
stale evidence. The attended lock set is capped at 50,000 transaction rows; larger histories require
separate reconciliation. Existing active sync claims reject the operation. The idempotent canonical
account disconnect then excludes only the selected redundant record from planning and stops its
local synchronization. All histories, annotations and relationships remain on their original
accounts. Unique history remains inspectable but no longer contributes to planning; historical
spending totals may change. Keep the healthy account and other attached accounts connected.

This is an explicit source-selection action, not an automatic ledger merge, institution-side
revocation or billing cancellation. Ordinary account disconnect retains its existing separate
planning preference. Read-only tokens cannot resolve duplicates; agent execution retains the
existing Finance execution authority requirements.

## Reconnect and safe test environments

Reconnect for an attached Item uses Plaid Link update mode with the existing access token, omits
new-product configuration and performs no public-token exchange. Completion verifies the owned Item
identity and selected account through bounded provider reads, preserves cursors and user-authored
account details, clears expired claims and schedules synchronization. Authorization verification is
not proof that Transactions synchronization completed. Ambiguous HTTP/server responses retain the
same idempotency key. Intentionally stopped/detached records use fresh consent instead of attempting
update mode against a missing Item.

The connection button labels Sandbox/development test environments. Actual Mac production
environment generation rejects configured Plaid credentials unless both credentials are present and
`PLAID_ENV=production` is explicit; isolated local production-build runtimes may still use Sandbox.
Regression tests use synthetic provider responses and disposable PostgreSQL without Plaid calls.
Optional live Sandbox work uses separate keys, runtime and database under the
[QA fixture contract](qa-fixtures.md); never seed it into production or infer real entitlement from
its success.

The durable commit point is the existing fenced account/Item or account-disconnect transaction.
Identity migration is additive and does not reconcile existing production duplicates. Tests prove
application persistence, owner isolation, retry and UI behavior. After authorized deployment, the
delivery owner separately verifies migration provenance, actual update-mode consent and subsequent
scheduled synchronization, then observes an explicitly approved duplicate resolution preserving
keeper/siblings/history. Billing, provider availability and institution consent require their own
provider evidence. A successful mock or healthy server establishes none of those facts.

## Regression evidence

- `finance/account-disconnect.integration.test.ts`: local access removal, final credential deletion,
  sibling sync, reconnect identity, idempotency, active claims and tenant topology.
- `finance/account-ledger-service.integration.test.ts` and `finance/account-semantics.test.ts`:
  manual ledger preservation, account meaning, exclusion and qualified balances.
- `finance-provider-item-service.integration.test.ts`: durable connection, replay, relink and legacy
  backfill invariants.
- `finance-provider-item-sync-service.integration.test.ts`: initial/later paging, replay/removal,
  pending replacement, missing accounts, retries, reconnect and fenced concurrent projection.

Venmo wallet feasibility remains separate. Institution availability alone does not establish
personal-wallet activity access; no Venmo connector or production consent test is enabled here.

## Blocked preflight recovery

A Finance `start` for the same scope returns the existing blocked run and a scoped
`get_finance_status` next action instead of obscuring its blockers with a rulebook conflict.
`start` and `resume` may update an obsolete rulebook only when the run has exactly one completed
preflight step, its checkpoint agrees, and it has no source snapshot, candidate, execution binding,
non-question action review, recorded transaction revision/relationship effect, or conversation batch.
Recovery is serialized under the owner/run locks and records `finance.maintenance_preflight_recovered`
with the previous rulebook and actual resulting status. It retains the preflight step and every
question. When current blockers remain, the run stays blocked and retains its saved result; only
an unblocked run is queued for synchronization and current candidate preparation.

A validated routine may bind that eligible, previously unbound preflight run to its own active
schedule when it becomes runnable. Existing host bindings retain their original connection and
schedule authority. Recovery neither adopts another host's work nor reinterprets prepared/effected
work under new policy. Later-stage recovery continues through its existing owning workflow.

## Who finishes a prepared run

A prepared run waits in `awaiting_agent_challenge` for an agent, and closes unchanged after six
hours. Four rules keep a scheduled host able to finish it:

- Upkeep prepares only transactions with `needsReview`. A settled transaction can keep a case open,
  such as a possible transfer that matching will close. Saving its question reads as changed
  evidence, so including it restarts the run every time. A call follows one such restart.
- `maintain_finances` prepares evidence pages until the check opens, a page makes no progress or 25
  seconds pass, so the host gets its check in the same session. Saved pages resume on the next call
  or the scheduled tick.
- When the rulebook changes mid-run (approving a budget is enough), the replacement run keeps the
  original schedule and connection, and the same call continues with it.
- A scheduled `start` takes over a run with no schedule and no connection once it has waited 15
  minutes with no submitted check, and records `finance.maintenance_host_adopted`. A run that belongs
  to another host, or whose check was submitted, is still refused.

Message-proof requests for a saved run missing either its schedule or connection binding return
`run_host_binding_missing` with `owner_inspection_required` and the run ID. Inspect the saved run
and use only its eligible owning recovery workflow; this diagnostic does not bind or adopt it.
Fully bound runs still require their original active host and current verified message protocol.
This distinction alone does not diagnose a particular host rejection or prove Chat or SMS delivery.

Planning exclusion is not maintenance exclusion: `includeInPlanning=false` changes planning totals,
not provider authorization or ledger evidence requirements. A replacement connected account does
not repair an older account's authorization. Legacy unverified financial effects still require
explicit financial decisions; review bypass does not establish evidence or resolve these blockers.
A recovered rulebook, queued run, or candidate awaiting challenge is not completed maintenance.

## Repair account

`POST /v1/finances/accounts/:id/repair` re-reads one connected Plaid account's history with
`/transactions/get` over small date windows (14 days, halved when a window returns partial or
conflicting pages). The request returns 202 and a durable `finance_account_repairs` row; the API's
background tick claims it with a five-minute lease and saves progress after each window.

Plaid limits each Item to 15 `/item/get` and 30 `/transactions/get` calls a minute, so a pass is
paced per Item, not per repair. A pass calls `/item/get` once, then at most 24 listing pages
within 40 seconds. A claim is refused while another repair on the same Item holds a live claim or
any repair on that Item called the bank in the last 60 seconds (`last_read_at`); claims serialize on
one advisory lock. A window cut short by the pass's own page budget is read again whole next pass,
and the last clean window size (`window_days`) carries over, so a dense account is not re-split
every pass. A Plaid rate limit is a backoff, never a reason to split a window.

Each failed pass counts an attempt and backs off; a window read successfully resets the count, so
only five failures in a row stop a long repair (`bank_history_unavailable`). An unexpected error
counts the same way and ends as `repair_error` instead of leaving the repair running. An Item
error that needs the person, such as `ITEM_LOGIN_REQUIRED`, fails at once as
`bank_reconnect_required`; `bank_history_not_ready` and `account_not_repairable` also stop at once.
Only one repair per account can be queued or running. A repair records the Plaid Item record and
provider account it reads from. If fresh consent relinks the account to another Item, the next pass
stops as `account_relinked` and apply refuses the preview, so evidence from two Items is never
combined or applied. Requesting a repair after such a relink retires the queued one the same way
and starts a new read; pacing always uses the Item the repair recorded. A first listing page too
large to accept (`byte_limit`) halves the window; a single day that still does not fit is counted as
an incomplete window and reports nothing as missing. A preview the findings schema would refuse is
never saved; the repair stops as `repair_error`.

The finished preview is revision-hashed and can be applied for one day (`previewExpiresAt`); after
that, apply refuses it and the person repairs again. Absence is reported only for complete windows,
pending rows are skipped, and facts that disagree never become fill-ins. Apply
(`POST /v1/finances/repairs/:id/apply`) runs under the execution guard, the owner reimbursement lock
and the provider lookup lock. It inserts missing posted rows like an ordinary sync would, except a
row whose provider id a bank-removal tombstone on the same account still names: removal clears the
provider key, so the unique index alone cannot stop that row from coming back. It also skips a
posted row whose pending predecessor reached the ledger after the preview, because ordinary sync
moves that pending row to the posted id; inserting it too would count the purchase twice. Inserted
rows keep their pending id, and ordinary sync does not insert a pending event once a posted row
names it. A row sync already saved is skipped before its category or merchant is resolved. It
admits missing
direction and currency through the revision-bound source-fact admission above. It sends conflicts
(`amount_changed`) and rows the bank no longer returns (`possible_duplicate`) to Review with
`source_freshness`, unless the person already resolved the same question for that transaction. A
question is the exact difference: a different bank value for the same transaction is asked again.
Rows changed or removed since the preview are skipped and counted. Nothing is deleted or
overwritten.

Ledger health suggests a repair for missing source facts, a history gap of more than 30 days on an
active account, or a connection whose cursor replay failed. It also lists every account whose
latest repair is reading or has an unexpired preview, so iPhone Ledger checks can show and apply it.
The web Accounts page shows the same reading or ready repairs under Account repairs, with a stopped
repair's reason, and offers Repair on every connected Plaid account linked to a current Item, not
only those flagged for connection attention. Both clients name incomplete windows and truncated
findings beside a ready preview.

## Legacy action questions and contextual questions

Legacy action questions are stored in `finance_agent_action_reviews` and answered through
`answer_finance_question`. Contextual questions have their own producer, persisted identity, and
answer contract. Passing a legacy action-question ID to the contextual endpoint can return
`producer_not_registered`; that response does not diagnose an unavailable legacy question producer.

New low-confidence categorization questions retain their validated transaction source references.
For older categorization questions with no references, question-list and Finance-status reads may
reconstruct navigation references from the saved, schema-valid input only when every transaction
and account belongs to that question's owner. Missing/foreign targets remain unprojected. This read
repair does not rewrite the question, accept its proposed category, grant another agent answer
authority, or mark it answered. Reconstructed references describe current records, not proof that
old categorization evidence remains valid. Ambiguous transfers and insufficient evidence still
require the existing explicit financial decision and action-policy paths.

Synthetic coverage exercises scheduled start followed by its returned resume action through the
real dispatcher to candidate challenge, with no semantic categorization effects. Production
acceptance separately requires current blocker inspection, authorized source/effect repair, and
observation beyond preflight; these tests do not establish real provider recovery or final settlement.

## Activity notification delivery history

Notification history is an explicitly aware response shape: `includeNotificationDeliveries=true`
or `type=notification_delivery` opts in. Only the new Activity loader requests the marker; the
shared client merely forwards a supplied value. Boolean query strings accept only `true` or
`false`; false is not coerced to true. Unaware callers retain the old entry variants, coverage
reasons, ordering and exact filter-hash/signed-cursor serialization. Aware all-type continuations
bind that mode and cannot be reused across response modes. This selects a read projection, not
a grant or approval capability. Activity details restore focus only to the actual connected opener
owned by that page; no global dialog primitive or focus policy changes.

The owner Activity read projection distinguishes `notification_delivery` from accepted human
answers and audited financial effects. It reads existing Finance attempt membership, safe message
receipt fields and owned run metadata; it does not send, retry, approve or complete work. The
existing human-only `finances:read` route remains unchanged. Message bodies, phone numbers,
provider identifiers, credentials and claim/lease details are not exposed. Historical attempts do
not establish the initiating actor: the projection records attribution as unavailable and does not
invent an audit event or weaken the attribution required for financial entries.

Attempt items preserve the frozen work and action revisions, rather than replacing history with
current intent state. A repair's semantic work ID is not its run ID: a run link requires its UUID
revision and an actual same-owner Finance run. Missing message/run history is explicitly partial;
attempts without owned Finance membership and malformed or oversized membership are outside the
stated coverage. Membership is never silently truncated into a complete record.

Provider acceptance is not delivery. A delivery observation requires both the owned outbound
message's delivered status and recorded delivery time; it does not prove reading, reply consumption
or financial completion. Uncertain submissions remain uncertain and offer no resend action.
History ordering uses immutable attempt creation time, preserving PostgreSQL microseconds and the
`(time, ID, kind)` continuation order. Updated transport observations have a separate timestamp;
status changes do not move an old attempt across page boundaries. Signed cursors remain bound to
the authenticated owner and exact filters, and UI row identity includes the entry kind.

This source slice adds a read projection and fixtures, not end-to-end SMS acceptance. Focused unit,
UI, type and PostgreSQL execution evidence must be recorded separately; authored fixtures and
transport metadata alone do not establish production delivery or original-host consumption.

## Historical transaction evidence reader

The Plaid connector implements an optional `readTransactionHistory` adapter for exact provider
Item, account and transaction identities within a requested date window. This source capability
is consumed by an owner-scoped historical-evidence service, typed client and MCP read tool in the current source slice. Verification and deployment remain separate; source wiring does not grant production access or repair stored transactions. Synthetic connector tests establish the bounded adapter behavior; they do not
establish production entitlement, institution retention or availability of any historical ID.

Before `/transactions/get`, the adapter reads `/item/get` and requires the exact Item ID,
Transactions in `billed_products`, a recorded successful Transactions update and no Item error.
Missing initialization evidence stops the read rather than initializing Transactions. The adapter
never refreshes, syncs, resets a cursor, reconnects, initializes a product or writes ledger fields.
The Item's successful update time remains separate from the adapter's observation time.

One call permits at most five accounts, 100 unique transaction targets and 366 inclusive calendar
days. It requests at most five pages of 100 transactions, with a 15-second aggregate deadline
covering metadata, fetch and response-body reads. Each response is capped at 128 KiB and the whole
operation at 512 KiB, including metadata. Caller cancellation uses the same bounded read boundary;
there are no inline retries. Inputs and provider identities are validated, and evidence entries
project only the requested IDs and declared evidence fields, without credentials or extra input
metadata.

Evidence preserves the provider's signed source amount: positive is outflow, negative is inflow
and zero has unknown direction. Only supported explicit transaction currency permits a normalized
amount; missing or invalid currency stays unresolved without an account-currency fallback.
Duplicate IDs or changing totals produce conflicting coverage. An Item/account/window mismatch
rejects the evidence, including values observed on earlier pages.

Coverage describes a non-atomic provider-available window. Exhausting that window permits a
requested absent ID to be labeled missing; hitting a cap or a later read failure leaves absent
IDs unobserved and any retained observations explicitly partial. Complete window enumeration
never proves complete institution history or that an absent transaction never existed. Conflicts
and partial observations are not authority to repair financial records.

The composed reader accepts only 1–20 unique native transaction IDs, across at most five accounts
on one Item and a window shorter than 366 days. Server-owned joins resolve exact provider identities;
no caller may supply provider IDs, credentials or an initialization flag. It reads an owner-scoped,
repeatable-read native snapshot, releases the transaction before the provider call, then revalidates
ownership, topology, source revisions and current read authority. Any changed selection fails closed.
The credential-private Item service invokes only the optional read adapter; absent capability never
falls back to sync, refresh, reconnect or product initialization. Responses use explicit native IDs,
provider-signed amounts and currencies, bounded coverage and separate observation/provider-update
timestamps. No account-currency default or native economic-direction inference is permitted.

`POST /v1/finances/provider-transaction-evidence` is a read/preview requiring `finances:read` and
returns `Cache-Control: no-store`. The typed client and `read_finance_provider_transaction_evidence`
MCP tool expose the same strict request and response. Bearer authority is revalidated after the
external call. Human requests require an explicit authenticated `Session` header so the exact
session can be rechecked; cookie-only transport is not supported by this endpoint. No financial
record, decision, note, split, history, cursor, claim or audit is written by this reader. Ordinary
request authentication retains its own existing activity bookkeeping; that is not reconciliation.
Reads may still fail for provider entitlement, retention, transport or partial coverage. They do
not authorize repair. Runtime provider invocation and production-equivalent authority remain
separate acceptance; authored tests alone establish neither.

### Revision-bound source-fact admission

The source slice adds `POST /v1/finances/provider-transaction-evidence/admit`, the typed
`admitFinanceProviderSourceFacts` method and `admit_finance_provider_source_facts` MCP tool.
Verification and deployment are separate. The request contains only a bounded unique native
transaction selection, expected transaction/account revisions and an idempotency key. The public
historical read remains read-only and its DTO is advisory, never admission authority.

The existing transaction action pipeline admits only missing raw currency/provider direction, or
already-identical values. Fresh private evidence is acquired outside database locks; complete,
unique source identity, signed amount, explicit currency and native amount/date agreement are
required. Owner, presenting session or token, scopes, connection, source topology and native
content/revisions are revalidated under the canonical execution guard before all-target atomic
CAS, transaction revision history, durable actor-bound receipt and same-transaction redacted audit.
Economic direction, amounts, allocations, categories and notes remain unchanged. This is
application append-only audit, not a claim of database-enforced immutability.

After provider acquisition, admission takes revision locks in sorted transaction ID order before
locking accounts and transactions. This matches the revision-first order used by transaction splits.

Exact completed replay validates owner/actor/action/payload/source-hash and its audit before any
provider read. The audit must identify the admission and match both redacted snapshots reconstructed
from the receipt, including the source and response hashes. A different actor, changed payload,
missing or altered audit, or stale source fails closed.
Humans must present their existing authenticated Session header; cookie-only calls fail
closed. Agents need current `finances:read`, `finances:write`, `finances:execute` and persisted
owner bypass. Pending-review execution cannot reuse advisory evidence or perform provider reads
under locks; this initial source admission route requires current direct execution authority.
No provider initialization, synchronization, reconciliation, economic repair or production call is
authorized by source implementation or synthetic test evidence.
