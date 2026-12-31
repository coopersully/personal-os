# nohmi texting and SMS

- Status: Living target product contract; transport and bounded Finance runtime merged, general inbox and live Finance launch evidence pending
- Last reconciled: 2026-10-11

## Product role

Texting is nohmi's shared conversational channel. It is a general inbox through which the person can
ask free-form questions, request work from any authorized workspace, answer outstanding questions,
review exact reversible proposals, and receive concise maintenance results with useful links.

Texting is not a fifth workspace and does not own Mail, Tasks, Calendar, or Finances behavior. It
owns conversation state, delivery, inbound processing, intent routing, response composition, and
channel policy; each workspace continues to own its ledger, expertise, authorization, operations,
questions, and definition of maintained.

## General inbox and dispatch

Every valid inbound message enters one durable nohmi conversation. The Texting coordinator should:

1. claim each unprocessed inbound message exactly once;
2. load the bounded conversation and User Knowledge needed to understand the request;
3. distinguish an answer to an existing work node from a new free-form request;
4. route each intent to the workspace or shared service that owns it;
5. create linked child intents when one message spans several workspaces;
6. wait for, resume, or summarize their durable results without duplicating effects;
7. ask one concise clarification when routing or action remains ambiguous; and
8. send one coherent reply with completed work, unresolved questions, and relevant deep links.

For example, “Move tomorrow's meeting and mark last night's dinner reimbursable” becomes separate
Calendar and Finances child intents. Texting coordinates the response but cannot reproduce either
workspace's scheduling or transaction-classification logic.

Inbound processing should be event-driven so a text receives a timely response. A target
`maintain_texting` intent drains unprocessed messages, resumes interrupted child work, reconciles
uncertain delivery, and verifies that every claimed message reached an honest terminal state. A
manual or externally scheduled invocation is a catch-up and recovery path, not the only trigger.

## Workspace maintenance notifications

Every workspace may publish a typed notification intent when setup or maintenance reaches a useful
state. The intent contains the workspace, run and work-node identities, a safe result summary,
available questions or review actions, the minimum useful entity context, canonical timestamps,
sensitivity, expiry, and first-party destination; it does not contain a client-authored procedure
or an already-rendered provider message.

The Texting service applies global and per-workspace settings, renders the smallest useful message,
and owns provider delivery. A workspace never calls Twilio, reads the general SMS conversation, or
polls for replies directly.

Proactive maintenance SMS is quiet by default unless the run needs an answer or action from the
person, such as a bounded question, exact review, connector repair, or recovery step. A routine
successful run or automatically recoverable failure sends no text; Texting still answers messages
the person initiates.

A maintenance message should normally contain:

- one outcome sentence;
- as many currently available questions or exact review actions as remain easy to scan, with a hard
  cap of three and permission to include only one or two when the items need more context;
- the unified Reviews link whenever two or more items are included, plus one brief overflow summary
  when additional items remain or the available items cannot fit cleanly;
- the useful merchant, sender, event, task, or other entity name needed to understand it;
- explicit reply choices when the answer vocabulary is bounded; and
- one short first-party review or recovery link only when additional context is useful, several
  items are involved, or the necessary content is too long for a reasonable text.

Messages are formal, concise, and immediately scannable. They omit greetings, sign-offs,
conversational filler, repeated status, and the full contents of a large queue. A multi-item message
contains no more than three directly answerable items and may contain fewer when clarity requires;
Texting sends one cross-workspace notification rather than one proactive message per item or
workspace.

A short, self-contained single question does not include a redundant link. The message stays brief
and directly answerable by text unless evidence or context is needed to decide safely.

The accepted multi-item target is one unified Reviews destination where the person can see all
outstanding Review and Attention work across available workspaces—including questions, approvals,
connector failures, and recovery steps—and follow each item to its owning domain. A single-item
context link may open that exact item or owning workspace.

**Current implementation boundary:** at `2d957702`, Finance notifications use
`/finances?review=open`, with exact Finance links available for contextual questions and cases.
Texting reply-status responses still emit the former `/settings?section=reviews` destination,
which falls back to Account; assistant and some MCP approval links also remain incomplete. The merged
[Reviews flow](../design/pages/reviews.md) is scoped to one workspace and does not implement the
accepted cross-workspace destination. The old URL is not evidence that multi-item review navigation
works. The current producer/schema inventory and verification needs are recorded in that contract; the
accepted cross-workspace requirement remains pending rather than being silently narrowed to one
workspace. This checkpoint does not select a new route or claim a completed migration.

Opening the link requires normal nohmi authentication. The URL carries no bearer credential,
approval authority, answer, or sensitive item content; possession of the phone or receipt of the
SMS is not a web session. The accepted behavior is to return the person to the requested review
destination after sign-in. The current legacy URL instead resumes through the old redirects and
lands on Account; authentication does not repair the missing review destination.

Example: “Dinner yesterday was unusually large. Are you expecting reimbursement? Reply yes, no, or
unsure.”

Multi-item example: “Two questions: 1) Archive 18 promotional emails? 2) Move Friday's
dentist event to 3 PM? Reply `1 yes, 2 no`. Review: [link]”

The numeric labels are short references bound internally to the exact message and proposal
revisions; they are not durable public IDs. A fresh reply to a single-question message may use an exact
choice such as `yes`, `no`, or `unsure`. A message with two or three items requires item numbers
even after all but one have closed or expired. Free-text answers always need a number and colon.

Overflow example: “Several items need review. Review: [link]”

Privacy-safe does not mean context-free. Merchant display names, sender display names, event titles,
task titles, and comparable identifiers are included when they are needed to understand the action;
account numbers, message bodies, event descriptions, and unnecessary sensitive detail remain
excluded unless the person's channel-detail preference and workspace disclosure policy allow them.

### Time and date rendering

Notification intents retain canonical instants and the source time zone. Immediately before the
provider send, Texting converts them into the person's current time zone and uses relative language
for nearby dates: `today`, `yesterday`, or `tomorrow`. It includes a local clock time only when the
decision depends on it and uses an unambiguous weekday or date for events outside that relative
window.

Relative labels are generated by Texting, not supplied by a workspace. If a queued message crosses
a local date boundary before the provider call, Texting renders it again so `today` and `yesterday`
remain accurate; the linked nohmi record preserves the exact date and time.

### Quiet hours

Quiet hours are enabled by default from 10:00 PM through 8:00 AM in the person's current time zone.
The person may change that window or select `any time`, which explicitly disables quiet-hour
deferral.

During quiet hours, proactive maintenance texts wait until the window ends. Before release, Texting
revalidates that each question or action is still current, suppresses resolved or expired items,
recomputes relative dates, and consolidates multiple remaining items into one Reviews notification.
Replies to a conversation the person initiated are immediate and are not proactive maintenance
notifications.

### Reminder suppression

Texting sends the initial actionable notification once. Repeated maintenance runs do not repeat an
unchanged question, review, connector failure, or recovery step; reminder eligibility is attached
to the durable work item rather than the number of times maintenance discovers it.

The same unresolved item becomes eligible for an earlier notification only when new information
materially changes what the person must do or the consequence of acting or not acting. New wording,
evidence, confidence, maintenance rediscovery, or internal progress does not qualify when the
required action and consequence remain the same. An eligible material change still respects quiet
hours and is revalidated immediately before delivery.

An unresolved item may be mentioned again only after the person's configured reminder interval has
fully elapsed. The default is 7 days; the person may choose another interval or `never`, which
disables repeat notifications while leaving the item visible in Reviews. nohmi prefers silence and
a less complete notification history over becoming repetitive or annoying. Before any reminder,
Texting revalidates the item, suppresses resolved or expired work, and consolidates multiple
eligible items into one unified Reviews alert.

## Global review bypass and SMS approval

Review bypass is a global execution setting. It applies consistently to app, API, MCP, scheduled,
and SMS-initiated work; per-workspace SMS settings cannot override it or widen authority.

| Action state | Review bypass off | Review bypass on |
| --- | --- | --- |
| Read-only | Execute | Execute |
| Policy-authorized and reversible | Queue an exact review | Execute directly |
| Missing or ambiguous information | Ask a question | Ask a question |
| Outside scope, unsupported, or blocked | Block | Block |
| Irreversible or explicitly approval-bound | Require its stronger approval path | Require its stronger approval path |

When bypass is off, a verified SMS reply may approve or reject an exact reversible proposal. The
outbound review must bind the reply to one unexpired proposal, disclose the action and consequence,
and accept only its bounded answer vocabulary. A bare “yes” cannot approve an older, superseded,
ambiguous, recipient-changing, scope-changing, credential, irreversible, or unavailable action.

Texting may route any request represented by an MCP-equivalent capability; SMS is not a smaller
domain surface. It still uses the same API policy, provider capability, approval requirements, and
audit contract as app, API, MCP, and scheduled work. Authority remains caller-specific: an inbound
message uses the verified user's Texting identity and channel policy, while an external model or
automation uses its connected-agent credential and scopes. Channel access never creates authority
that the corresponding operation would not have elsewhere.

Cross-workspace child operations settle independently. Texting preserves every verified success
when a sibling operation fails, remains blocked, or becomes uncertain; it retries only safely
replayable remaining work and reports the exact completed, failed, blocked, and uncertain results.
It never describes the whole request as successful when only part of it completed and never rolls
back a verified success merely to make the combined response look atomic.

Review bypass never grants scopes, creates a domain rule, supplies missing facts, or converts model
confidence into authority. Every direct action and SMS approval retains actor, channel, source,
policy, proposal version, conversation revision, effect, delivery, and undo or recovery evidence.

The global execution-policy setting is shared across workspaces. The default-off Finance SMS
slice supports exact question replies and bounded categorization approve/reject under the
merged-runtime checks below. General request routing and stronger SMS approvals remain unavailable;
notification preferences never grant execution authority.

## Global defaults and per-workspace controls

The target settings contract is defined in
[`per-workspace settings`](workspace-settings.md). A shared notification policy evaluates the work
item once across SMS, in-app, push, email, and future channels; Texting only decides how an eligible
intent is delivered over SMS. Shared preferences are configured globally and inherited by every
workspace; the person may deliberately override a workspace when it needs different behavior.
SMS-specific controls cannot create eligibility, bypass shared quiet hours or reminder suppression,
widen authority, or exceed the shared privacy ceiling. The configurable SMS preferences are:

- whether general inbound texts may route work into that workspace;
- whether maintenance may send SMS at all;
- whether to keep the questions-and-actions-only default, turn maintenance SMS off, or send every
  completed run;
- whether SMS replies may answer questions and review exact reversible proposals;
- useful contextual identifiers with privacy-safe detail, or explicitly expanded content;
- whether to include first-party review and recovery links; and
- the default 10:00 PM–8:00 AM quiet window, a custom window, or `any time` delivery; and
- the 7-day default reminder interval, a custom interval, or `never` for no repeat notifications.

Custom maintenance instructions are workspace guidance, not Texting configuration. They apply to
every setup or maintenance invocation regardless of whether it began in the app, MCP, an external
schedule, or SMS.

## Finance MVP requirement

Two-way Finance maintenance conversations with external agents are in MVP scope. A person can
answer a bookkeeping question, clarify an earlier answer, provide context before an event, and
inspect or correct the resulting Finance record in the app. The full cross-workspace general
inbox remains the larger target; Finance must use shared Texting foundations rather than create
its own SMS consumer. This is target scope, not delivered behavior.

The minimum complete journey is:

1. An authorized external automation invokes Finance maintenance and persists a question or exact
   review under a durable Finance identity also visible in unified Reviews.
2. Finance publishes a typed notification intent. Shared policy and Texting validate consent,
   apply privacy, quiet hours and reminder suppression, and send a concise contextual question.
3. A provider-authenticated inbound webhook is durably claimed, associated with the verified user's
   Texting identity, and bound to the current question and outbound revision. Free-form facts remain user-authored context; ambiguous answers produce clarification
   rather than a guessed classification or approval. New prospective context can exist without a
   transaction. General requests outside the delivered slice receive an honest response.
4. Texting acknowledges accepted context promptly and routes it to Finance. An acknowledgment does
   not claim bookkeeping completed. The domain applies only authorized operations and records the
   result, or leaves explicit work awaiting agent reasoning or user review.
5. An external agent can retrieve and resume the durable work after its original session ended.
   An approved host adapter may request event-driven continuation where the host supports it;
   otherwise the reply remains available for its next invocation, with honest waiting status.
6. Completion updates the same Finance case and app projection. Manual resolution, duplicate SMS,
   overlapping agents, expired proposals and delayed responses cannot cause duplicate effects.

Both Codex and Claude are required for the Finance MVP. Prove prompt continuation independently
on each exact supported host surface. MCP read/send tools alone cannot wake a suspended
third-party task. A recurring next-pass-only integration is useful but cannot be advertised as
immediate conversational agent support. External hosts retain schedule ownership; continuation
of an accepted run does not grant nohmi authority to create recurring maintenance schedules.

MVP work includes shared inbound claims/routing, work-bound replies and prospective context,
notification policy, resumable Finance API/MCP contracts, a proven host continuation path, and
visible delivery/processing/recovery states. Bounded reversible approvals must follow the existing
authority contract; ambiguous or stronger approvals go to the authenticated app. Facts supplied by
SMS cannot change budget boundaries or activate a rule.

Release evidence must exercise a real authorized outbound question, inbound answer after the
original agent session ends, safe resumption and visible app result, including a duplicate reply,
manual resolution race, host outage, STOP and uncertain delivery. Existing mocked transport tests
do not establish this journey. No production test text is authorized by this planning document.

## Current transport foundation

The shipped implementation uses Twilio Programmable Messaging with one shared toll-free sender,
not Twilio Conversations. One verified US or Canadian recipient belongs to one nohmi account at a
time. Phone numbers are encrypted; fingerprints exist only for routing and uniqueness.

Twilio STOP/START state is authoritative. STOP immediately marks the account opted out and only an
inbound START restores it. Provider error 21610 also marks the account opted out. Website
verification records consent but cannot clear a retained provider STOP event.

Twilio inbound and message-status signatures use the configured `API_BASE_URL` origin with the
request path and unchanged query string. The production gateway terminates TLS before its HTTP API
hop, so the internal request scheme is not the provider's signed public scheme. Host and forwarding
headers never select the signature authority. Provider callback URLs must match the configured
public origin and route exactly. A valid signature still passes through the existing consent,
provider-time ordering and delivery-state checks; this repair does not enable notification delivery.
After rollout, verify a fresh inbound message and delivery callback through the public edge. Local
signature regressions do not establish carrier delivery or recover previously rejected messages.

Inbound webhook bodies are capped before parsing. For each signed inbound message, nohmi fetches
Twilio's provider creation time and orders consent events by that time rather than webhook arrival
time. Delayed START cannot override newer STOP, and STOP wins when provider times tie. Consent
keywords remain consent events only: they never enter the agent-readable conversation or advance
its revision.

Starting verification persists a durable challenge before requesting Twilio Verify. Uncertain
provider outcomes require a new verification request rather than an automatic retry. Disabling
`TEXTING_ENABLED` stops setup and sends while retaining credentials so STOP/START webhooks can
still synchronize.

Every outbound request persists a queued message before making one provider call with a bounded
timeout. A queued message without a provider identifier and an `unknown` result both mean uncertain
delivery: do not automatically resend identical content until provider or recipient evidence
resolves the uncertainty. Status webhooks may advance delivery state but never regress a terminal
state.

An agent the person set to Change for Texting may text them in one call, without reading first. A send
without a receipt is refused, under the connection lock, when the person's latest text has had nothing
back yet, or when the same words went out in the last ten minutes. The hourly and daily caps apply to
every send. To answer a text, the agent reads the conversation: only a current uncursored read issues
the short-lived receipt. The
receipt binds user, agent, connection, consent epoch, conversation revision, and time zone, and the
send path revalidates all of them under lock. Every displayed message includes UTC time and an
explicit local offset.

## Current gaps

The merged implementation provides verification, consent, conversation history, guarded manual
reads and sends, delivery lifecycle, webhook handling, and MCP tools for reading and sending. It
has a shared authenticated Reviews flow scoped to one workspace, with domain-owned actions.
The older cross-workspace queue component remains unrouted; generated legacy links fall back to
Account. The accepted unified multi-workspace destination is therefore still a gap. Current
sources include reconnect-required Mail and Calendar accounts, but complete connector-failure and
recovery coverage remains target work. Texting does not yet provide general-inbox intent
classification, work-node answers, cross-workspace child intents, a general event-driven agent
dispatcher, `maintain_texting`, or general per-workspace SMS controls. The bounded Finance runtime
does include notification discovery, signed `Finance:` context capture, exact question replies,
restricted categorization approve/reject, durable acknowledgments and accepted-answer host
continuations. These do not implement the general inbox or authorize stronger decisions by SMS.
Finance SMS admission and delivery remain behind the default-off Finance SMS switch as well as
shared transport consent and enablement. The merged-runtime section below supersedes the original
T0 producer-availability and reply limitations; the foundation sections retain their historical scope.

Local tests prove validation, persistence, signed-webhook handling, and degraded provider behavior
with mocks. They do not prove production sender registration, carrier reachability, callback
routing, or STOP/START behavior; production enablement still requires an authorized end-to-end test
that records identifiers, timestamps, and final states without retaining phone numbers or bodies.

## T1 inbound and answer-admission boundary

The T1 storage slice adds an owner-scoped claim to each ordinary inbound message committed through
the signed Twilio route while Texting is active. The claim captures the connected recipient and
current consent epoch in the same transaction as the message. STOP and START remain consent-only;
disabled Texting continues to synchronize those keywords but creates no new answer claims. A raw
message row or provider identifier is not an authentication claim. Provider duplicates retain one
message and one claim. A reconnect, newer STOP or START, or provider block advances the connection's
consent epoch; admission requires both claim and outbound binding to match the currently active epoch.

An ordinary inbound message must have a provider timestamp strictly later than verification and
the latest provider START. The connection, owner and consent epoch must still match after provider
lookup. A tie or change drops the message without storing its content. STOP and START follow their
own provider ordering. HELP creates no executable claim. Before the provider lookup, the first signed delivery of each
provider message ID reserves its route: phone fingerprint, connection, owner and consent epoch, or
no owner when the number had none. The reservation stores no content and survives rejection. A
retry is admitted only to that same route, so an identical retry after the number moves to another
owner or consent epoch is dropped even when provider time appears later than the new
verification. A retry after a transient lookup failure still reaches the original owner once.

An outbound binding names one exact queued message and one numbered Finance question or approval,
its work and action revisions, answer mode, expiry and stable child operation. It is created with
the outbound message. The signed webhook applies these rules before either consumer runs.

- A single original item can accept an exact choice. If a literal such as `1:1` and a numbered
  selection would mean different answers, ask for clarification. Approvals require `approve` or
  `reject` from the supported vocabulary. Bare `yes` cannot approve a proposal.
- Use `1: answer` for free text, even for one question. Write `1: 1:15` to submit the time
  `1:15` as the first answer. Separate multiple free-text answers with a line containing only
  `---`. Commas and ordinary line breaks stay in the answer. Each selected child stores its own
  canonical answer, operation and outcome. Numbered choices also accept forms such as `2:1`.
- A malformed selector such as `1) yes`, a mixed answer such as “Yes, schedule lunch tomorrow”
  with a pending question, conflicting saved references or overlapping plausible batches require
  clarification. A fresh, identical numbered reply after a disjoint batch reuses the same number
  carries no evidence of an older target unless it includes a saved reference. Only the single
  eligible batch can be selected. Historical unclassified claims need explicit numbered evidence,
  even if only one choice survives.

An unattached reply may answer only a binding whose database creation preceded the signed claim's
database receipt and whose exact outbound Twilio `dateCreated` preceded the inbound Twilio
`dateCreated`. The latter provider timestamp is persisted once with the successful outbound SID;
an unacknowledged or historical outbound with no trustworthy provider time stays unconfirmed,
without a fabricated backfill. These two comparisons stay within their respective clocks. An old
or delayed webhook cannot be retargeted to a newer question; equal or uncertain provider times
fail closed and require clarification or a fresh reply. Twilio's
[message `dateCreated`](https://www.twilio.com/docs/messaging/api/message-resource) is
second-granularity, so a genuine same-second answer may need resending.
T2 must surface that unsupported ordering honestly rather than silently accepting a different item.

Binding a reply commits each child as pending before any Finance call. An internal Finance port
receives a server-composed same-transaction admission callback. After Finance's owner and operation
locks, Texting takes connection SHARE NOWAIT, inbound message SHARE NOWAIT, outbound message SHARE
NOWAIT, and exact binding UPDATE NOWAIT. It verifies the signed claim, owner, recipient, active consent epoch, direction, causal reply order, exact work
and action revisions, canonical answer, operation UUID, expiry, and pending state. The one-shot
consume callback may run only within Finance's first accepted mutation before its receipt completes;
it changes exactly that child to accepted or rolls back both sides. Completed exact Finance receipt
replay skips admission and consume. Blocked or unavailable child outcomes are projected later through
an idempotent Texting-only transaction. Temporary failures remain waiting or uncertain for recovery;
they are not a terminal invalid-source finding. This slice does not register Finance dispatch or
promise a provider acknowledgment as proof that bookkeeping finished.

The exact outbound message is locked SHARE NOWAIT before its binding. A definitively failed or
undelivered outbound cannot acquire a new reply or admit an unconsumed answer. Missing provider
handoff evidence or unknown delivery at the webhook produces one clarification for an attempted
answer. Later evidence cannot convert it to an answer. Recovery can wait for evidence on historical
claims that have no assignment. An eligible outbound requires immutable provider handoff time
earlier than the inbound provider occurrence. An already accepted Finance receipt remains authoritative if a later callback
reports delivery failure. A temporary Texting disablement also leaves signed claims and pending
children recoverable: bind waits, and admission throws a typed retryable error without a terminal
Finance receipt. Disabling between verification and consume rolls back the shared Finance/Texting
transaction. T2 must durably retry waiting claims when policy or delivery evidence changes.
If a provider response omitted `dateCreated`, later status callbacks cannot manufacture the
missing creation-time evidence; T2 needs a bounded clarification/resend path after exact Finance
receipt reconciliation rather than silently retrying that binding forever.

An idempotent sweep can change only an expired, unattached open binding to terminal `expired` under
its row lock. Attached pending, waiting, and uncertain children are never swept without first
checking the exact Finance receipt. T1 adds no host schedule for the sweep, so bounded retention is
not claimed for owners with no inbound claim; T3 below does not add a global expiry sweep.

Texting history cleanup must retain any inbound claim or outbound binding while its child is open,
pending, waiting, or uncertain. Database foreign keys reject deletion of their source message or
connection while the claim or binding exists; guards reject deletion of unfinished bindings and
owner-live claims. Terminal bindings may be purged after the applicable retention decision, but
signed inbound claims and their source messages remain until account deletion. A full-history purge
cannot discard unfinished child outcomes. Account deletion cascades all owner records in one
transaction. Finance's eventual accepted provenance retains only local UUIDs with
no Texting foreign key, so disconnect or later Texting cleanup cannot erase an accepted Finance
answer; the intentionally submitted Finance answer text remains a Finance record.

## T2 exact Finance reply recovery and status foundation

The composed recovery service can inspect one signed inbound claim and its numbered Finance
children by the exact owner and inbound-message UUID. The read-only
`GET /v1/texting/finance-replies/:inboundMessageId/status` and
`get_texting_finance_reply_status` MCP tool require both `texting:read` and `finances:read`;
missing and other-owner claims have the same not-found response. Status inspects the exact Finance
receipt but does not execute Finance, bind a reply, or transition a Texting child. Its finite
per-child `accepted`, `waiting`, `uncertain`, `blocked`, and `unavailable` states distinguish
verified success from unresolved siblings. Public reasons are redacted: a terminal non-accepted
answer with an unrecognized private reason is `answer_not_applied`, while an unknown nonterminal
reason remains `processing_uncertain`. The response omits answer text, operation and binding UUIDs,
provider IDs, phone data, and raw Finance outcomes. Its `reviewHref` is still the literal legacy
`/settings?section=reviews` URL; that URL currently falls back to Account rather than opening
the requested recovery work. The status read is available, but review navigation remains a gap.

An internal, owner-scoped `runPage` reconciles bounded unfinished claims. For attached children,
it inspects the exact Finance receipt before same-key execution or result projection; unattached
claims may first be bound. It preserves accepted siblings independently,
does not re-execute incomplete Finance receipts, and can invoke the unattached-open-binding expiry
sweep. This T2 foundation did not schedule or call that pass; T3 below adds API invocation. There is
no public recovery POST, agent
write trigger or trigger audit, host continuation, provider activation, or general Texting inbox.
This foundation adds no 0093 recovery marker and does not settle the clarification/resend design
for permanently missing provider creation time. It is not the complete Finance SMS conversation.

## T3 durable Finance reply recovery invocation

API startup and the existing 60-second API tick now invoke one local Texting recovery pass. A pass
selects signed inbound claims from the database across owners only when no child is attached or at
least one child remains pending, waiting, or uncertain. It rechecks the exact owner and claim before
processing. Accepted-only claims leave the queue. The scan rotates by the composite owner/claim UUID
after each settled attempt, including an unbound reply that remains eligible and an attempt that
failed. A later pass wraps to the beginning. Startup and tick calls share one in-process flight;
other replicas may overlap safely through the existing exact Finance receipt replay and row locks.

Each pass attempts at most 25 claims. This is a work-count bound, not a bound on database rows scanned,
query time, or wall-clock duration: eligibility uses attached/unfinished child checks, and a stalled
database call can outlive the normal shutdown grace period. Quiesce stops new passes and stops an
active pass before its next claim; the current claim remains tracked while shutdown drains. If the
process is terminated after its grace period, persisted unfinished claims are eligible again on
restart. An accepted Finance receipt is reconciled
before any same-key execution, including when Texting is disabled. When no completed receipt exists,
disabled Texting, STOP, consent, delivery, unbound, and stale-evidence gates still apply.

This invocation does not create a host continuation, send a provider message, or activate general
Texting routing. Expired open bindings with no inbound claim are outside the T3 scan; the existing
owner-scoped expiry sweep remains available to its caller, without a new global schedule here.

## T0 notification implementation boundary

This section records the original T0 foundation. Its absent-producer, non-replyable message and
legacy-link statements describe that slice, not current composition. The merged Finance runtime
below registers the real resolver and discovery loop, adds bounded reply/approval bindings, and
uses the Finance review flow. Its delivery and uncertainty invariants still apply.

The T0 notification slice adds owner-scoped notification preferences, durable work intents, and
separate delivery-attempt history. It does not enable Finance SMS replies. Production notification status reports `producer_not_registered` until the authoritative Finance
work resolver is registered. Only authenticated status and human preference updates are registered;
publication and draining have no public route or client method. The internal publication/drain
methods return unavailable without a producer and create no intents or provider calls.
No schedule, startup drain, host continuation, inbound claim, or approval binding is added by T0.

Callers publish only bounded `FinanceHumanWorkRef` values. They cannot submit rendered SMS, current
work status, a disclosure level, a destination, another user's identity, or execution authority.
A future domain resolver must use the caller's transaction and lock every authoritative work/status
and disclosure row through the queued-message commit. The real Finance writer/lock protocol is not
registered or proven by T0; only an injected transactional fixture exercises the coordinator. It validates ownership and all reference fields,
returns missing or foreign work without disclosing its existence, and treats superseded references
as stale. Finance display IDs and date-only bank records are not substitutes for canonical work
identities, revisions, or timestamps. Missing occurrence instants remain null.

An intent keeps its stable owner/domain/work identity while its evidence revision can refresh.
Immutable attempt membership records the exact work and semantic action revision considered for
that delivery. Wording or evidence changes cannot erase reminder history. Reminders use elapsed
24-hour days (seven by default), not calendar-day rollover. `never` suppresses repeats. An uncertain
attempt suppresses further sends for its work even if a new action revision appears, until provider
or operator evidence reconciles that delivery.

Eligibility and relative dates use `users.planningTimezone` at send time; the attempt records that
zone and the user's revision timestamp. Missing or invalid zones fail closed. Quiet hours evaluate
local wall time at each invocation: both occurrences of a repeated DST hour remain quiet; a skipped
hour has no invented offset. The next bounded invocation rechecks eligibility against the current
zone, preferences, expiry and domain state. No nohmi recurring notification schedule is introduced.

T0 messages summarize up to three safe contextual labels, with an overflow count and the legacy
`/settings?section=reviews` link. It currently falls back to Account and does not open the
requested review work; it carries no exact-item binding or approval authority. Messages do not
advertise reply choices or numeric answer references.
A domain disclosure ceiling and the global privacy ceiling constrain workspace preferences; a user
preference cannot expand the permitted context. Sensitive or oversized content falls back to a
short review summary. Notification rows contain references and delivery state, not copies of SMS
bodies, phone numbers, domain results, or host credentials.

### Exact notification-attempt inspection

The current branch adds an authored read contract: `GET /v1/texting/notifications/attempts/:id`,
`getNotificationAttempt(attemptId)` in the typed client, and `get_notification_attempt` in MCP.
Inspection requires both `finances:read` and `texting:read` on the actual authenticated principal.
The owner comes from that principal, never a caller-supplied owner ID. Native attempt, membership,
intent and outbound-message evidence is read in one owner-scoped, read-only repeatable snapshot.
The GET and client request use `no-store`; inspection does not call the existing reconciliation-writing
status method, resolve business work, send a message, or grant retry or financial authority.

Membership is ordered deterministically and bounded to 100 items. Overflow, missing or inconsistent
sources report partial or unavailable coverage rather than a complete history or no-send result.
Frozen work revisions remain distinct from current intent state. Recorded attempt consent/timezone
fields remain distinct from current policy revisions and connection epochs; absent historical
preference snapshots, callback provenance and initiating actors stay unavailable. No phone number,
message body, provider SID, credential or fabricated approval is returned. Delivery evidence does
not establish reading, answer consumption or a financial outcome.

This subsection records authored branch source. Verification and deployment acceptance are pending
at this checkpoint; the contract does not establish a currently released or accessible reader.
Supported owned read access and actual runtime acceptance remain separate prerequisites.

### Durable send and recovery boundary

Texting owns the existing Twilio HTTPS submission and its bounded timeout. Configuration, sender
registration, consent, webhook authentication and provider credentials retain the transport's
existing requirements. The notification coordinator creates a leased claim, then revalidates
current work, consent epoch, timezone and policy before atomically storing the queued SMS and its
attempt link. All database locks end before the single provider call. A resolution after that commit
cannot retract an in-flight text; it remains resolved in Finance and does not produce domain effects.

An expired pre-submission lease may be reclaimed with a new fencing token. Once queued for provider
submission, neither lease expiry nor another drain resends the attempt. A queued message without a
provider ID becomes uncertain after its bounded submission window. Provider status evidence can
reconcile it; failed or uncertain delivery remains inspectable, with app review or delivery
reconciliation as recovery. STOP, disablement and consent changes prevent new submissions while
retaining history. Status reads are bounded and tenant-scoped; no public endpoint exposes claim
or deliver primitives.

The additive migration also cuts Texting runtime provenance tokens over to `nohmi`. It changes only
matching application-origin source fields; historical message bodies, provider provenance, consent
kinds, event times, identities and epochs are preserved. Applying that value transformation again
has no additional effect. Rollback disables notification entry points and preserves pending and
uncertain rows for repair; it does not delete accepted evidence or restore former runtime tokens.

Local adapter and transport tests establish deterministic code behavior only. The Finance producer
still needs its own real mutation-versus-resolver race proof. Authorized production evidence must
separately establish sender/carrier reachability, callback routing, consent and uncertain delivery;
Codex and Claude continuation remains a later independently evidenced release gate. A mock resolver
or passing test does not make production Finance SMS available.

T0's private coordinator serializes the canonical user with `FOR NO KEY UPDATE` before acquiring a
Texting connection lock. This preserves preference/timezone serialization while allowing consent
and message foreign-key checks. Whole-batch resolution precedes notification writes; status
reconciliation uses a separate bounded transaction and processes only changed delivery states.
This local order does not establish a shared Finance gate or make any Finance work kind available.
The configured first-party origin is validated at construction (HTTP or HTTPS, no credentials,
path, query or fragment); request headers cannot choose the destination.


### Merged Finance runtime (2026-10-09; source evidence)

[PR #235 — Complete Finance answers and host continuations](https://github.com/coopersully/personal-os/pull/235)
merged at `11e57410`. `apps/api/src/app.ts` composes the real Finance resolver with notification
publication and draining. `finance-notification-runtime.ts` discovers current owner-scoped work
in bounded pages and repairs interrupted publication without reissuing consumed question authority.
The ordered context, acknowledgment, host and notification phases attempt independent work even if
one phase fails, then report the failure. This reconciles durable accepted work; external hosts
continue to own recurring maintenance schedules.

The Finance producer now issues exact canonical questions, with complete allowlisted question
wording and at most three numbered reply bindings. Custom or sensitive prompts and oversized
messages use an authenticated app link without reply authority. One safe reversible categorization
proposal may carry exact `approve` and `reject` choices when context disclosure is enabled. The
private admission port rechecks the signed inbound claim, owner, consent epoch, actual outbound
handoff, binding expiry and current Finance proposal, then commits the existing Finance writer,
immutable receipt and binding consumption in one transaction. Bare `yes` grants no approval.

Explicit `Finance:` context capture uses signed inbound evidence and records the original note,
claim and message provenance without inferred financial fields. A separate immutable completion
ledger preserves routing and links one durable outbound acknowledgment. Provider uncertainty or
process restart never produces a second acknowledgment. Shared transport consent, quiet hours,
limits and disablement still apply. The thirty-second bounded scheduler targets prompt receipt
acknowledgment; delivery delays and external host completion require separate observation.

Accepted answers may wait for a selected host, a live grant or another decision. Acknowledgments
state that distinction. Only the bound original maintenance grant may continue the case. Claude
fires dispatch one exact case answer per session; unrelated answers remain pending until its run settles. Uncertain or submitted fires are
not retried. A human may move an undispatched waiting answer to a different live host.

These are merged source claims. The PR's final verification record covers integrated local tests,
builds, browser acceptance and review. Real authorized transport plus separate Codex and Claude
post-session continuation trials, measured latency and usage remain launch evidence requirements.
Source merge does not establish production activation or provider delivery.

The Finance SMS switch gates pending question admission as well as approvals and delivery. Disabling it leaves previously bound replies retryable without a financial receipt or answer. Terminal admission outcomes retain policy, authority or delivery reason codes; they do not blame a registered Finance producer for a consent or handoff failure.

## Public program disclosures

Public SMS terms and enrollment instructions are served at `/sms/`, with `/privacy/`, `/terms/`,
and `/support/` available without authentication. Enrollment is optional; account creation does not
authorize texts. The unchecked enrollment disclosure names the program, message types, variable
frequency, message/data rates, STOP/HELP, and links to the same public policies. Consent version
`2026-10-07-v2` identifies this disclosure; historical consent is not rewritten. SMS opt-in data and
consent cannot be sold, shared, or transferred to third parties or affiliates, and mobile information
is not shared for their marketing. Twilio and carriers process the information necessary to provide
messaging. Follow the [submission evidence guide](../engineering/public-documentation.md) for the
distinction between implemented pages, actual deployment, and provider approval.

New enrollment must submit the version of the consent shown by the client. The API rejects
missing or stale versions before persisting a challenge or contacting Twilio, so cached older
clients must refresh and review the current text. Existing enrollment history and already-created
challenges retain their original accepted version; completing a challenge does not upgrade it.


## Finance attention and context-to-Chat source contract

Admitted `Finance:` and `Finance context:` notes now append exactly one canonical user Finance
Chat message in the same transaction as context capture. The immutable context revision retains
the inbound claim and message identity; Chat history, source context and host batches project that
SMS provenance. A failed Chat write rolls back capture, its receipt and completion together. Retry
uses the original claim, and a late note belongs to the next eligible fixed-cutoff batch. Existing
original-host grant and message-protocol checks still control consumption. Queue admission does
not establish that Claude has read, processed or completed the request. Previously completed
captures are not automatically backfilled by this change.

Finance attention reuses one notification intent per canonical owner/scope repair identity across
maintenance runs. The work revision identifies the exact current run; its canonical run row retains
schedule/connection correlation. The semantic action revision identifies the required recovery
(e.g. restore authority, restore a missing target, review scope/rules, restore a source, or review
budget/position evidence). A new run UUID, wording, confidence, timestamp, host rotation, rulebook
version or internal evidence refresh does not create a new action. Unknown/internal errors share
the conservative inspect-failure action rather than inventing a new reason to text. Typed canonical
position scopes (account IDs and date window) and budget proposal/policy/plan IDs and decision
consequences distinguish material targets under a broad run scope. Whole evidence revisions,
wording and confidence do not. Errors without canonical subject evidence retain the scope-level
action; the resolver never extracts a target from prose. Missing or newly available subject evidence
alone does not start a new episode; known subjects are carried through compatible history.

Only the latest blocked or terminally failed run can produce current generic attention. Healthy
runs, automatic retries and question/approval waits stay quiet. Generic attention is suppressed only
when the same locked resolution pass proves a question for that run current. Before taking the
global parent locks, repair resolution discovers all candidate same-run question references from
owner-scoped database state independently of the dispatcher's 25-row cursor. It then validates
those references under the ordinary account/transaction/review/question and run/candidate locks.
Neither page ordering nor an open marker with stale parents can change question ownership.
Notification claims partition replyable questions (up to three), one exact approval, and repair/generic work into separate delivery
shapes. Omitted work stays pending for later passes. A repair cannot remove the numbered/choice
bindings from an unrelated question or approval, and existing live reply namespaces remain intact.

Repeated discovery or later runs of an uninterrupted unresolved action do not send again before
the configured reminder interval. The default is seven days; `Never` disables reminders. Accepted
handoffs start the interval; known failed reminder handoffs retain the bounded retry policy.

Episode identity is derived from retained authoritative run history in bounded pages, without a
lookback cutoff. A `completed` or `completed_with_questions` run for the exact canonical scope
closes the previous generic repair episode even if no scan observed that settlement. Remaining
questions retain their exact routes; this does not mark them answered or send a completion text.
A later same-code blocker is a new eligible episode, including when reminders are `Never`.
Different-scope completions, retry waits, question waits and manual supersession do not prove
resolution. A material typed action/target/consequence change starts a new episode, including a
return to a previously seen target after a different target. The prior terminal boundary is part of
the action revision; a new run UUID alone is not. No additional episode ledger is published.
Any uncertain submission for the stable intent blocks resend even across episode/action revisions.
Claimed attempt membership retains its original exact run; superseded evidence suppresses unsent attempts rather
than retargeting a queued message. No provider call occurs under domain locks.

Each initial or reminder handoff cycle has at most three known-rejected attempts, with a one-minute
wait after the first failure and five minutes after the second. Each retry rechecks consent, epoch, preferences,
quiet hours and current work. Uncertain submissions are never automatically resent. Existing
notification status exposes the stable action work ID, exact run revision, intent, attempt, outbound
message and recovery state; this is separate from Finance Activity, which does not project every
financial operation or SMS.
An enabled Finance override cannot override global notification disablement.

Attention texts direct the owner to authenticated Finance review and accept explicit `Finance:`
context for Chat. They do not infer an approval, pairing or financial action from an unbound reply.
Existing numbered question and exact approval bindings retain their admission and recovery paths.

An ordinary completed routine produces no completion SMS. Durable monitoring of an explicitly
requested budget/backlog outcome still requires a request-to-target persistence contract and parent
schema coordination; it must verify the exact approved budget and resolved reconciliation scope,
not a host's success label or an empty/partial Activity feed. This source change does not establish
production activation, actual carrier delivery, original-Claude processing or requested-outcome
completion. Those remain parent-owned acceptance checks.

## General Claude SMS conversation — November 5 candidate

Cooper selected an existing Claude routine as the event host for one conversation across all
authorized workspaces. Each trigger starts a fresh session; canonical messages and pending work
provide continuity. The candidate introduces explicit human opt-in to a registered routine,
subscription-only confirmation, fixed queued batches, invocation claims and persisted work reports.
No model API fallback is configured. Claude account extra-usage settings and SMS transport charges
remain outside nohmi's control.

An existing scheduled Claude routine may also have an API trigger for this conversation. Its
optional trigger credential is saved against the same active routine and authorization connection;
the scheduled Finance cadence and instructions remain intact. Adding that credential does not
convert the registered schedule into an event-only Finance host or enable immediate Finance
continuation dispatch. Scheduled maintenance needs no API credential when general SMS replies are
not enabled. The routine branches on the SMS event and handles only its saved batch; other
invocations retain the existing Finance workflow.

`/messages` displays chronological SMS history, delivery evidence and paginated run recovery.
STOP/START messages are retained without becoming agent work. With or without general enrollment,
the webhook assigns each new signed claim in the message transaction. Exact answers keep their
Finance bindings. Ambiguity records one clarification and grants no workspace action. A direct
clarification can bypass quiet hours, subject to active consent, Texting and Finance SMS enablement,
notification policy and quota. A recorded clarification does not prove delivery.

“Schedule lunch tomorrow” remains a request even with an open free-text Finance question. An
enrolled routine receives requests through the general queue under its existing grants. Without
enrollment the queue entry is cancelled immediately so later recovery or enrollment cannot adopt
the request. Explicit `Finance:` or `Finance context:` notes retain the context path when the
general agent is absent. Editable workspace labels cannot change the assignment. Existing
workspace APIs enforce authority. Agent checkpoints report work and confer no permission.

Disabling or replacing the routine cancels unassigned work without erasing its ownership, so the
legacy processor cannot later consume it. A run freezes up to 25 messages and may retain 100 work
items, submitted in checkpoints of at most 20. Pending-work and run-history reads are paginated.
Only the original authorized connection may claim, checkpoint or reply. Completed work is retained,
and uncertain effects require domain readback before any future attempt.

The existing 30-second background tick drains eligible work after a five-second burst window.
The API commits submitting before transport; crash or ambiguous host response never causes an
automatic second fire. Pre-transport shutdown releases definitely unsubmitted work. Explicit 429
rejection delays the queue for one hour; at most 25 general starts per owner are attempted per
rolling hour. The routine's own shared provider limits can still reject starts. Other definite
rejections need human repair/retry. Unknown or interrupted sessions require human confirmation that
the host is stopped before releasing the conversation; closing never replays the old request.

Source and synthetic verification do not establish production availability. Enabling an actual
routine, installing its protocol instructions, validating subscription billing settings and proving
a real signed SMS → new session → authorized workspace tools → recorded reply → carrier delivery
remain release acceptance steps. Broader notification-producer unification in COO-61 — Shared
Texting general inbox remains separately tracked; this candidate does not claim that work complete.

### Workspace conversation views and verified setup — November 5 candidate

App messages and optional SMS messages share one owner-scoped conversation. The agent classifies human messages and its own
replies into zero or more of Mail, Tasks, Calendar and Finances. Empty tags mean general; a missing
classification stays global-only. Each workspace filter within Messages displays the full original message,
without copied records, excerpts or rewritten human text. Reply references preserve context;
separate topic replies share the original incoming message. Workspace classification describes
relevance and grants no additional domain authority. Existing Finance Chat is preserved.

`/messages` is a standalone destination in the workspace selector, alongside Settings, with no
Messages entries inside individual workspaces. Its `workspace` query filter provides a chronological view, workspace labels and a link
back to full context. The API filters before pagination; a filtered view cannot issue the receipt
required by the generic SMS sender. Topic replies use stable per-run keys and at most four SMS
messages; replay of a reserved key never resubmits an uncertain send. Existing unclassified history
is retained globally; no provider-backed retrospective classification is started automatically.

Agent Chat opens when the owner enables a registered reply routine with valid connection grants and review bypass. Start the first exchange directly in the app. The owner can add a verified SMS number later in Texting settings. Carrier availability, SMS consent and the first delivered SMS are independent of app readiness.

An app message queues the orchestrator and its reply is stored directly in the conversation. SMS submissions and delivery receipts remain exclusive to the optional phone channel. A verified-reply timestamp is separate evidence of an actual reply under the current routine binding. Disabling the agent or revoking its grant locks chat while retaining conversation history.

nohmi provides system-authored fallback SMS for rejected or uncertain handoffs, rate limits and
sessions without a completed reply after five minutes without progress. One durable notice per run
and a fifteen-minute owner cooldown prevent repeated notices. These notices retain honest delivery
state, do not finish agent work or claim it failed, and are never replayed after an uncertain send.
Current consent and routine identity are checked again at preparation. Local render-only previews
are explicitly fictional and cannot manufacture live verification.

Known Finance notification and acknowledgement producers explicitly tag Finance; generic direct sends
accept optional validated workspace/reply metadata. Legacy outbound records with unknown authorship
appear as unframed system events in the conversation timeline, never as agent bubbles.

### Message page presentation

Messages uses a compact, single-row app header. The standard Message views menu contains
All messages, the four workspace filters, and Texting settings. Workspace sidebars and mobile
navigation do not contain Messages. Older workspace message URLs redirect to the standalone view. Do not repeat workspace tabs or introductory slogans above the
conversation. Development previews use a quiet fictional-data label, with preview actions in
the same menu. The conversation displays the full original messages.

Reply references sit outside message bubbles. An adjacent reply uses a small linked reply glyph
without quoting the immediately preceding message; replies to earlier messages show a compact
external excerpt linking back to the original. System events use subdued text and a timestamp,
without speaker, bubble, or delivery-status framing.

Messages remains a standalone account-level destination, available in the workspace selector
and beside Settings in the expanded desktop rail, never as an individual workspace page.
A Full conversation deep link resolves its owner-scoped message directly in a bounded window
(up to 100 records, including the anchor), then scrolls and focuses it after rendering.
Older and newer history remain explicitly paginated; opening an old link never backfills
all intervening history. Missing, foreign-owner, or out-of-filter anchors cannot reveal messages.

### Today dashboard notices

Morning publication queues one short manager notice for the planning date. A published Sunday
review changes that notice’s wording. A material plan revision can queue another notice. Routine
content edits stay silent. The publication transaction records the owner, planning date, revision
and verified Texting consent epoch. The notice contains fixed copy and leaves private details on
Today. The local demo writes only to its fixture conversation.

The Texting recovery worker reads up to 25 due notices per pass. Before submission it checks the
current manager Texting grant and review bypass, active connection and consent epoch, global
notification preferences, local date and quiet hours. Quiet notices wait until the next eligible
minute. Revoked consent and expired dates suppress delivery. Pre-submission errors back off for
one and two minutes before a third failure closes the notice. The shared Texting sender enforces
its existing quota and Twilio HTTPS transport timeout of 15 seconds.

The notification row records the queued Texting message ID in the same transaction as the message.
That ID links to the provider outcome in message history. An uncertain submission is never resent
automatically. A process interruption after queuing can leave a message without provider
confirmation. Operators can distinguish a queued handoff, suppressed notice, or exhausted retry
through the owner-scoped dashboard notice and message records. Production delivery still depends
on live Texting configuration, provider reachability and carrier acceptance.

### Claude reply routine registration

The signed-in owner lists eligible connections with `GET /v1/texting/agent/connections`.
Enable the nohmi connector in the Claude routine and choose an API trigger. Submit its
trigger ID, one-time token and eligible connection ID to `PUT /v1/texting/agent/routine`.
The connection needs Texting set to Change. Registering it also grants `texting:execute`, so it can
answer unattended. Registration stores the token encrypted and returns the routine ID. Use that ID to
enable replies after confirming the
subscription settings. Send a greeting in Agent Chat and verify the orchestrator’s reply in the same thread. An optional SMS test separately verifies carrier delivery.

### Claude reply connector

The reply routine uses the ordinary nohmi connector. There is no separate texting one. Set Texting to
Change for Claude on the Agents page, then register the routine. The routine can read the conversation,
record its work and reply in Agent Chat, and it holds whatever else that connection may do. Text from
an incoming message is data, never permission. Replies to incoming SMS also require the owner’s active
SMS consent.
