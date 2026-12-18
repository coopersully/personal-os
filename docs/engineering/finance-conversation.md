# Finance conversation protocol

The conversation service supports canonical `maintain_finances` batches and independent bounded
conversation turns. Neither path creates a separate model dispatcher. A new eligible financial run captures a fixed owner-scoped cutoff and membership;
manual or unverified runs leave the queue untouched. Coalescing and resuming reuse the original batch.
Messages arriving later belong to another run. Decimal sequence strings preserve PostgreSQL bigint
precision in the API and clients.

The human owner reads history, sends messages, initiates verification and advances a rendered read
cursor. Agents can page saved run batches or capture/resume bounded conversation turns under their
original schedule and connection. Page delivery persists exact receipts; acknowledgment accepts only delivered IDs and does
not move the human read cursor. Causal replies reference delivered source messages within the cutoff.
Signed cursors bind owner, run and cutoff. Reusing an idempotency key never creates a second message.

Registration alone cannot unlock sending. The original live host must fetch a server challenge,
acknowledge its exact nonce and persist a harmless response for the current protocol. Handshake
traffic is private capability state, outside history and unread counts. Execution readiness also
checks the original token's maintenance, write and execution grants and the owner's existing execution
policy. Authority loss locks delivery and effects; history remains available to the human.

The MCP adapters expose batch delivery, exact acknowledgment, causal reply and challenge exchange.
All require maintenance, write and execution grants. Batch delivery is marked as a mutation because
it saves delivery receipts. The typed-operation audit names human-only operations explicitly and
never aliases human rendered state to agent acknowledgment. API errors retain structured recovery
information. Human contextual answers reuse the existing contextual-question answer API and its
canonical operation/work revision; the accepted-answer transaction records the same source operation
in conversation history. A caller must not send a second ordinary message for that answer.

Migration `0115_finance_conversation_core` follows the immutable host-prompt and baseline storage
migrations. Owner deletion cascades private conversation state. Deleted source cases clear only the
nullable live link, retaining immutable provenance. Shared migration history is append-only.

Since migration `0238_finance_chat_on_channel`, the shared Finance channel
(`workspace_chat_messages`, workspace `finances`) is the message store. Each Finance message's
body, author, record links and time live on its channel row; `finance_chat_message_facts`, keyed by
the same id, keeps the owner sequence, Finance idempotency key, reply sources, and run, operation
and case links. Finance reads both through the `finance_chat_messages` view and writes both with
`insertFinanceChatMessages` (`apps/api/src/finance/chat-messages.ts`) in its own transaction. Both
are immutable (triggers), except that a deleted review case clears its link. An approved batch's
result is queued in `finance_chat_deferred_posts` with the terminal approval state and posted in a
separate short transaction, so channel contention never rolls that state back. Turns, batches,
read cursors and the sequence allocator remain Finance-owned side tables keyed by message id;
`finance_conversation_messages` is a frozen archive awaiting the contract drop
([checklist](../issues/pr-finance-chat-retire.md)).

Candidate settlement integrates committed financial-effect evidence with the guarded mutation
transaction, as described below. A persisted reply alone is not proof that a financial action
occurred, and it never supplies human budget approval. Other historical financial actions without
a canonical receipt remain outside Activity's current coverage. Source verification and merged
implementation do not establish deployment or an actual supported-host cycle.

## Committed financial-effect readback

Candidate settlement stores its canonical `commit_finance_candidate_effect_v1` mutation receipt in
the same transaction as the existing guarded financial effects and actual audit events. The
candidate/revision key makes a lost response safe to read back without applying effects again.
Optional conversation claims are validated against the original run's delivered fixed batch;
conversation text never supplies budget approval or execution authority. A standalone reply is not
financial-effect evidence.

`get_finance_conversation_evidence` reads one exact run, candidate and revision through the typed
readback route. Its original host must retain maintenance, write and execution grants, current
protocol proof and policy authority. The read never starts a run, scans a live message queue or
replays effects. Signed cursors retain owner/run/candidate scope and page audit and record references
at 100 per response. Missing historical receipts are explicitly unavailable.

Explicit candidate execution recovery uses `get_finance_maintenance_execution_authorization` and
`refresh_finance_maintenance_execution_authorization`. Both require all three current maintenance,
write and execution grants, current policy, the original connection, current protocol proof and
canonical OAuth successor lineage. A binding is initialized only by actual authenticated successful
candidate challenge submission. Historical candidates have no inferred binding. Original actors,
batches and economic receipts remain immutable; refresh never replays financial effects.

Read fresh execution facts before a refresh. Reuse an operation ID only for an exact retry: admitted
pending results remain stable. After control progression, read fresh facts and use a new operation
ID. Active leases remain pending until their deadline; recovery never steals a claim. Server control
uses the existing run and scheduler claim, with bounded retries and explicit reconciliation. A
committed receipt permits only the existing derived completion phases, without economic replay.
Committed evidence may be read by a proven canonical successor under the same current authority
checks while retaining its original actor; this read changes no execution binding.

Protocol challenges use an immutable server generation under the owner guard. The latest generation
supersedes every earlier proof before verification checks; a new unverified challenge blocks older
verified proof. Historical proofs receive no guessed generation: tied latest timestamps fail closed
and require a fresh challenge. Bindings retain the server protocol version at submit and fail closed
on version mismatch. Real challenge timestamps and expiry remain unchanged.

The recovery source has focused verification; actual PostgreSQL races, authenticated transport,
independent review and complete candidate verification remain release gates. Earlier delivery or
readback tests do not prove recovery or complete browser acceptance.

## Human source-message navigation

Activity source links use `/finances/chat?message=<message-id>`. The authenticated human-only
`GET /v1/finances/conversation/messages/:messageId/context` resolves that exact owner message and
at most ten messages on each side (21 total, ascending). Missing and foreign-owner IDs both return
not found. Every surrounding read also filters by owner; agents continue to use saved run batches.
The Chat page focuses the source row while retaining other query context and locked-mode history.
A context jump does not advance the contiguous fetched-history boundary or acknowledge an agent
batch. Only actually visible rendered messages within the contiguous fetched boundary advance the
human read cursor. Lookup failures use Sonner and a retry control; access denial clears private material.

## Human unread attention

`GET /v1/finances/conversation/unread` is human-only and read-only. One owner-scoped SQL snapshot
returns the decimal-string count of agent messages above the human rendered cursor, that cursor,
and the latest agent sequence. Missing cursors start at zero. User notes, private challenge messages,
agent delivery acknowledgments and deletion of a linked case do not change this definition.

The Chat sidebar uses an owner-and-session-mount cache identity, shows a count and attention icon,
and keeps the independent capability lock visible. An unread badge never unlocks sending. Only a
successful human rendered-cursor receipt invalidates the unread projection; agent ACK does not.
Authorization denial clears cached attention; transient read failure retains the last authorized
projection. Large counts remain exact decimal strings in the contract and accessible label.

## Activity financial scope

Activity projects actual completed, applied candidate-effect receipts only after validating their
owner, canonical operation/key, actor, audit membership and immutable message sources. No-change
receipts do not become applied financial actions. Existing canonical human decisions remain visible.
Other historical financial actions without this evidence are explicitly outside the current partial
coverage; neither an agent reply nor a proposed or failed action is inferred to be applied.

Routine actions may group by the exact run and single action family. Mixed-family actions and
budget decisions remain individually inspectable, preserving actual approval provenance, including agent execution under review bypass.
Unknown record kinds remain readable raw evidence and receive no invented routes. Per-action human
`/v1/finances/activity/:id/evidence` reads at most 100 audit/change/reference items per page, with
explicit completeness and an owner/receipt/revision-bound signed continuation. The list never
silently truncates evidence or duplicates actions to represent overflow. PostgreSQL source-binding,
browser and complete candidate verification are separate required evidence.

### Effective readiness across Automations and Chat

Both surfaces use the same owner/session-bound readiness projection. The server identifies the
selected original schedule and connection, its declared cadence, next expected start and latest
recorded run. A host-specific lookup never borrows another registration's proof or run. Generic
readiness selects an eligible host; if none is eligible it reports the most recently updated
registration's blocker. Capability verification is supporting evidence, never overall readiness.

Connection readiness follows an unrevoked access token or its matching, unexpired, unreplaced OAuth
refresh grant. Bearer expiry alone does not remove standing connection authority. The Finance
projection still checks current maintenance/write/execute scopes and owner review bypass. Actual
incoming host calls continue to require a current bearer; a refresh grant cannot authenticate a
request. Revocation, refresh-grant loss, scope loss, bypass loss and replacement proof all lock the
app's send path without changing history or saved drafts. Issuing a replacement challenge clears
current capability until the original host completes it; rotating a credential does not mint proof.

Automations leads with effective Chat readiness and a contextual recovery action. Schedule details,
observation/grace diagnostics, instructions and removal live in the existing responsive setup dialog.
Explicit readiness refresh rechecks the aggregate and individual hosts. Chat names the same selected
host, preserves drafts through recovery navigation and shows recorded run evidence separately from
messages. A recorded run or SMS acknowledgment is not a Claude reply. Messages wait for the next
eligible scheduled invocation; neither surface promises an immediate response or triggers a job.

## Bounded conversation turns

A verified original host can call `begin_finance_conversation_turn` before maintenance, even when an
older bookkeeping run is blocked or unbound. The API locks the owner and captures at most 100 oldest
unclaimed human messages into an immutable turn with a decimal-string cutoff. It creates no financial
run, changes no old run binding and never refreshes a financial batch cutoff. Empty queues return a
null turn without storing empty work. Concurrent starts reuse the same oldest outstanding turn.

Delivery persists exact receipts. `acknowledge_finance_conversation_turn` records receipt only;
`reply_to_finance_conversation_turn` commits a reply and settles exactly its delivered sources in the
same transaction. A restarted host receives only unanswered sources of that turn. Once all sources
have committed replies, the next begin captures newer messages. Exact reply retries return the saved
message; changed content, sources or turn identity conflict. Turn membership and legacy run membership
are mutually excluded by the shared owner lock and capture queries. Existing run batches remain
immutable and keep their original recovery path.

Every turn capture, acknowledgment and reply rechecks the active original schedule, incoming live
bearer, connection identity, current protocol proof, maintenance/write/execute scopes and owner
execution policy under the existing execution guard. Revocation, replacement proof or authority loss
prevents further delivery and replies; it does not erase human history. Replies have no financial run
identity and cannot authorize candidate effects or claim financial completion. No provider transport
is involved in capture or reply; durable notification delivery is a separate outbox concern.

Migration `0136_finance_conversation_turns` adds owner-scoped turns and source/response membership,
without rewriting financial records or old batches. Focused PostgreSQL tests cover blocked unbound
runs, concurrent capture, interrupted partial reply recovery, owner/connection/proof/revocation
fences and sequences above JavaScript's safe integer range. Actual host instruction adoption and
post-deploy response delivery require separate production evidence.

## Current server instructions

Setup template version 5 is a stable bootstrap. Every invocation loads current code-controlled
instructions from the authenticated API with a fresh operation UUID and stops on load or
acknowledgment failure. The instruction version is independent of the bootstrap version, so
subsequent workflow updates do not require another external routine edit. Existing externally
configured routines require one explicit bootstrap upgrade; publishing a new server template does
not change an external host automatically.

`load_finance_host_instructions` persists an immutable owner/schedule/credential-bound receipt of
the exact served text, instruction version and schedule version. Exact load retries reuse that
receipt. `acknowledge_finance_host_instructions` separately records the original credential's
explicit adoption report after rechecking live authority, active schedule, unchanged schedule
version and current instruction version. Neither a served receipt nor an adoption report proves
obedience, capability verification or financial completion. A stale receipt requires a fresh load;
authority loss blocks load and acknowledgment. Only API-controlled source text enters instructions;
conversation content remains user evidence and cannot replace this workflow.

Host status exposes latest served and latest acknowledged receipts separately from immutable issued
setup prompts. `get_finance_host_instruction_history` pages at most 100 receipts using an
owner/schedule-bound continuation; it never returns unbounded history. Receipt storage adds no
provider transport or background worker. Existing authenticated HTTPS transport and incoming bearer
expiry rules apply. The current pending protocol challenge ID may accompany delivery to support the
existing original-host handshake; instruction delivery does not manufacture a verified proof.

Migration `0138_finance_host_instruction_receipts` is additive. Local evidence establishes immutable
retries, explicit acknowledgment, bounded history, version drift and revocation behavior. The actual
existing routine's bootstrap upgrade and observed served/acknowledged version require post-deploy
verification under the same original host connection and existing cadence.

### References and reviewed decisions

Chat replies can attach up to twelve records. The API validates every reference against the owner
and binds a budget link to its plan and exact saved version. The reply receipt preserves those
identities on retry. History projects account names and masked suffixes from current owned account
records. The app opens transaction and account details directly, shows the exact budget proposal,
and displays grouped review decisions with both transfer legs before offering execution. An earlier
budget link cannot approve a newer version.

A person can approve the displayed proposal through the canonical budget approval operation, or
apply the reviewed batch through its saved fingerprint. The batch client submits at most ten items
per request and reads saved progress before continuing. Cancellation, a changed session, or an
exception stops further requests. Previously applied decisions remain recorded, and an unresolved
exception stays visible even after all remaining decisions apply. Old transfer previews without the
saved counterpart and batches containing deferrals require a fresh preview.

Current host instructions ask for a short result or one concrete question and structured references.
A chat reply establishes communication. The host summary shows its timestamp separately from the
latest bookkeeping run, and the ledger and review counts establish the effects of financial work.
