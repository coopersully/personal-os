# Finance review backlog

Finance agents own investigation, grouping, reconciliation and follow-through. People supply
facts and preferences that cannot be established from available evidence. A cleared badge is
the consequence of a resolved financial issue, never the goal of a maintenance operation.

## Counting and financial truth

`all_outstanding` includes historical work. Current-period spending and pacing remain scoped to
the selected period. Surfaces distinguish flagged transactions, open review records, pending
action approvals and unanswered questions; these counts overlap and must not be added into a
fictional count of independent decisions. Bounded pages carry pagination and completeness.

The current versioned financial profile is the planning authority. Legacy profile fields are a
fallback only where no canonical profile exists. An explicit unknown in the canonical profile
must not silently resurrect an older value. Budget approval binds the displayed proposal and
its profile revision; readiness is informational and commit-time validation remains mandatory.

## Approved plans and monthly category limits

Finance status and canonical budget reads share owner-timezone monthly plan context. An approved
versioned plan establishes approval; legacy monthly category-limit rows do not. Context names the
approved version for the current month, the most recent earlier approved version, and the nearest
current/future proposal, incomplete draft or future approved plan. A future approval is never this month's plan;
retirement when a successor is approved does not erase the earlier month's approval history.
Latest-version budget reads still return a draft when it is the latest version, alongside this
explicit context. Missing current-month approval does not mean no budget has ever been approved.
Archived plan containers are excluded from current/upcoming selection; earlier approved versions
remain explicit historical context. Invalid stored planning timezones return a controlled unavailable
error with timezone-repair guidance, never a guessed UTC month. Read failures remain unavailable
errors (`service_unavailable` with refresh recovery), never fabricated missing plans. Missing
current-month approval points to reviewing that month’s proposal when present, otherwise creating
a proposal. If a newer incomplete draft supersedes an older proposal, recovery points to revising
that latest draft, not approving the superseded proposal. It never asks to reapprove the previous month. Profile revisions can
require a new proposal without erasing a previous approval.

Approving a plan sets its month's category limits: each category gets the total of its spending lines, so
the Budget page, buckets and pace measure against what was approved. A limit for a category the plan never
mentions stays. A limit changed by hand afterwards wins until another plan is approved for that month. A
category a replaced plan had set loses its limit when the new plan leaves it out, unless it was changed by
hand. Plans approved before December 28, 2026 set no limits; their next approval does.

Status keeps complete allocated resources and spending allocations distinct. Health and forecast
comparisons use only the approved plan's spending allocations, never savings, debt, goals or buffer
as spending limits. Legacy category-limit totals remain separately labeled and are not combined
with the canonical plan. These reads neither approve nor retire a plan, qualify a monthly baseline,
or alter financial records. Historical work scopes do not replace the current planning month.

## Grouped investigation

Assessment groups outstanding material by useful investigation patterns, including roundups,
internal account movements, card payments, ambiguous payments and ordinary categorization.
Labels and merchant names are navigation aids, not proof. Agents inspect exact transactions,
their revisions, account ownership, currency, amounts, dates, relationships and source evidence.
Matching amounts or a high confidence score alone do not establish an internal transfer.
Generic provider transfer labels, opposite signs, date proximity and uniqueness establish a
candidate, not proof that the movements share a destination. For such pairs, show both frozen
merchant/amount/date summaries and require the owner's explicit confirmation that they are the
same movement between owned accounts. An agent may give that confirmation for its own exact
preview only under the owner's standing consent: a current `finances:execute` grant and the
persisted review bypass. The run records the agent as the approver and stays exactly undoable.
Vault wording ("To Tithes Vault", "From Rent & Utilities Vault") counts as a transfer signal
in place of a generic transfer label only when both legs come from the same provider
connection and the wording agrees with the signed direction, because the provider category
of a vault movement names the vault's purpose (rent, giving), not the movement. Vault wording
takes precedence over the provider detail category, including details that are never accepted as
an internal-transfer hint. The other leg
still needs its own transfer label or vault wording. A leg that an earlier heuristic marked
confirmed without a transfer group or a current confirmation receipt stays available for the
owner to pair. A receipt binds the leg it names, as confirmed leg or counterpart, until that
leg's revision moves on, for example through an exact undo.
Repeated identical movements, such as several same-amount round-ups into one vault or two
same-day $100 moves between checking and savings, leave more than one counterpart. Those
counterparts are interchangeable, so an explicitly requested pair is accepted when both legs
share one provider connection, every candidate on each side shares the requested leg's account,
signed direction, amount, currency and posting day, and the group is closed: each leg on one
side sees exactly the other side's legs as counterparts. Any 1:1 choice then gives the same
ledger; a surplus leg (three outs against two ins) stays unpaired and is rejected once its
counterparts are used. Candidates that differ by account still reject.
Within one provider connection both legs of an internal move post on the same day, so an exact
same-day match is the strongest candidate. It is still a candidate, not a bank pairing id: the
agent confirms it under the owner's standing consent, and exact undo reverses it. When repeated equal moves on nearby days (a daily $100
checking-to-savings move, daily equal round-ups) make the three-day window ambiguous, a requested
pair whose legs share one connection and one posting day is decided over same-day,
same-connection counterparts only, with the same unique-or-closed-group rule. Legs on other days
stay pairable with their own same-day partners; a cross-day pair still needs the three-day
decision. A transfer category whose detail is `TRANSFER_OUT_SAVINGS` / `TRANSFER_IN_SAVINGS` or
`TRANSFER_OUT_OTHER_TRANSFER_OUT` / `TRANSFER_IN_OTHER_TRANSFER_IN` (a round-up names the
purchase merchant on the checking leg) is an internal-transfer hint: it is accepted only when the
other leg comes from the same provider connection, never as provider transfer evidence on its
own. App (Venmo), deposit, wire, withdrawal and investment details are never hints. The agent
`confirm_transfer` review action names no counterpart, so it still needs a unique one.
Upkeep links two kinds of pair without asking. One is a payment the bank labels as a card payment
and the only receipt of that exact amount on a connected card, up to six days apart. The other is a
credit the bank calls a return and the only payment of that amount sent from the same account in the
ten days before; it is linked as a reversal. When more than one entry could fit, all stay in review. Upkeep counts an older payment through an app such as Venmo or Zelle as money
out or in when no other account shows the opposite entry within six days and the app is not a
connected account. What it was for stays a question, asked for one payment per app at a time.
Upkeep also applies a confirmed merchant rule to
transactions that were already waiting. When the bank called one of them a transfer, the rule
applies only if no opposite entry of the same amount exists on another account within six days.
The confirmed pair shares a persistent transfer group; an exact undo restores the previous links,
classifications, allocations and review states. The correction preview shows both affected legs
and the saved values being restored, rather than asking the owner to approve opaque identifiers.

An answered purpose and an unverified expense link are different facts. Preserve the answer and
continue investigating the link; do not ask the person to repeat an already recorded answer.
Do not create a permanent rule from an isolated purchase or treat every payment through a mixed
merchant as the same economic activity. Notes alone cannot verify a historical financial effect.

## Card purpose questions

A credit card can have one purpose category. The purpose never changes how a charge is sorted:
a charge keeps the category of what was bought. When a posted purchase from the last 90 days on
a card with a purpose is sorted into a different category, nohmi opens one review case with
reason `card_purpose_mismatch`, for example "Charged to Travel card, which is for Travel, but
sorted as Dining." Pending charges, transfers, card payments, refunds, uncategorized charges and
charges in a Financial category are not asked about, and neither is a charge that already has
another open review. The case suggests no category.

The question opens after provider sync writes the card's transactions and after a person sets,
changes or clears the card's purpose or role. The person answers it through the ordinary review
paths: keep the category, choose another, or dismiss it. An answered or dismissed question for
a charge is never asked again. nohmi withdraws an open question itself, recording
`resolution.withdrawn` and a cause, when the purpose is cleared or changed, the account is no
longer a card, or the charge is no longer a purchase or now fits the purpose. A withdrawn
question may be asked again if the charge stops fitting later. Categorizing the charge through
the normal categorization path closes its open questions; a category written by another path is
reconciled at the card's next sync or purpose change.

## Bounded execution and recovery

Bulk work previews an explicit manifest of decisions, evidence and observed revisions. It does
not accept a blanket instruction to dismiss every open item. Execution uses the existing
domain writers and current authorization, including per-connection revocation and review policy.
Grouping does not grant authority and does not turn an agent into a human approver.

An accepted batch persists before execution. Each item and its outcome commit atomically;
successful items are not repeated on resume. Calls process bounded chunks, expose unresolved
items and stale evidence, and require an explicit continuation while work remains. No in-memory
promise claims background completion. Corrected evidence requires a new preview rather than
editing an accepted manifest. Unrelated review reasons remain open.

## Acceptance

Synthetic fixtures cover multi-year backlogs, mismatched flags/review records, canonical unknowns,
stale revisions, partial failure, concurrent resume, lost responses, owner isolation and revoked
agents. App and MCP results describe the same work. Approval failures identify recovery and a
request ID through the standard feedback surface; production success requires production
evidence and is never inferred from local tests.


## Qualify independent maintenance work before preview

The read-only `POST /v1/finances/review-batches/qualification` operation accepts up to 25 explicit decisions, with the same current revision and timestamp bindings as preview. It creates no run, durable preview, question, approval, audit or ledger effect. The typed client exposes `qualifyFinanceMaintenanceWork`. Existing preview remains all-or-nothing and execute retains its original current-authorization and source revalidation; qualification is never an execution capability.

Results retain every supplied item in order. Source checks use the owned transaction/account and, for connected Plaid sources, both account and authoritative Provider Item freshness. Unknown currency, pending data, unavailable topology or stale sources stay blocked. Transfer confirmation additionally uses the existing unique reciprocal counterpart validator and checks the counterpart account/source. A scan reaching 201 same-amount rows is incomplete and cannot establish uniqueness. Requests have a 25-item bound, a 1-second SQL statement bound and a 5-second work window checked between items; an unexpected storage failure aborts the read rather than inventing partial success.

The first evidence adapter qualifies exact reciprocal transfer confirmations only. Other decisions remain `awaiting_evidence` until their owning evidence adapter establishes sufficiency; caller explanations, confidence, routing groups and `current_record` do not establish it. Missing execute permission is reported as `authorization_denied`, separately from source failure. Valid permission without standing approval remains `awaiting_approval`. A human inspection request itself does not grant approval. Independent qualified items remain visible alongside all held items, so a caller can prepare a separate exact preview for justified work without creating another maintenance run.

The response includes canonical source references and an observation time, plus explicit `advisoryOnly`, `previewRequired` and `executionRevalidationRequired` markers. Re-read or requalify after source changes; the strict existing preview and execution paths remain authoritative. The MCP tool `qualify_finance_maintenance_work` uses the same service and typed client with only `finances:read`, including read-only discovery; it requires no maintenance or execution scope to inspect. Its catalog entry is read-only, prepare-stage and closed-world. Natural-host consumption and useful independent progress remain outcome acceptance, not a consequence of passing source tests.

## November-first budgeting and the active inbox

Accepted product direction on November 12, 2026; implementation remains a target until separately
verified. Cooper's first maintained budget month is November 2026 in the user's default timezone.
Preserve all prior transactions, reviews and provenance. Historical work belongs in a separately
inspectable cleanup queue unless it affects current balances, spending, obligations or allocations.
Moving work out of the active scope never resolves it or establishes historical completeness.
Unknown dates and uncertain dependencies require triage rather than automatic historical placement.

The active inbox counts distinct human decisions, with transaction flags, review cases, processing
work and technical blockers reported separately. Processing work counts each transaction once,
even when it carries both a flag and a review case; the raw flag and case counts stay separately
labelled and are never summed. Zero human decisions does not imply budget-ready:
material evidence dependencies must be resolved and the exact current plan approved. The opening
position requires qualified balance anchors and interval coverage; missing information is not zero.

Finance Chat owns concise, linked questions and batch approvals. Answers durably resume authorized
work and receive a verified result; they do not silently create permanent rules. Reuse the original
routine, current-instruction bootstrap and notification controls. Each later month uses the same
policy with a fresh proposal and explicit carryover, rather than resetting history or automatically
approving a plan. See the [detailed design](../implementation/specs/2026-11-12-finance-inbox-zero-design.md)
and [implementation plan](../implementation/plans/2026-11-12-finance-inbox-zero.md).


### Exact owner approval and resumable batches

Approving a displayed review batch records a one-batch, exact-fingerprint instruction with
24-hour expiry. Pending work survives the client closing and resumes through the existing
bounded batch executor on the server maintenance tick. This does not create a standing agent
grant. Every effect still checks current source revisions and the live approval, cancellation,
expiry and worker claim. Cancellation stops future effects; it does not undo applied effects.
Unexpected failures have bounded retries and an explicit recovery state. A completed batch
reports its actual applied/exception counts in Finance Chat with a link to the saved outcomes.
A failure while recording an attempt's result counts toward the same bound of three, after which
the approval is `blocked`; that path records the state without posting a chat message.
Approved-batch execution runs after maintenance recovery and dispatch on the server tick, and its
failure is logged without preventing them. An approval that is cancelled, expired or blocked
never restarts: approving it again is a conflict that asks for a new preview.

### Declining a published card

The owner can decline a published review batch that has no approval yet, a starting-month
preview, or a correction preview:

- `POST /v1/finances/review-batches/{id}/decline`
- `POST /v1/finances/budget-start/previews/{id}/decline`
- `POST /v1/finances/review-batch-corrections/{id}/decline`

Only the authenticated owner session can decline; an agent is refused whatever its scopes, and
there is no MCP tool. The decline is stored with its actor and time, is audited once, and
repeating it returns the first result. A declined card leaves active attention immediately. It
can never be approved, applied or executed afterward: those requests return a conflict with
`recovery: new_preview`. Batch, starting-month preview and correction reads carry `declinedAt`,
which is `null` until the owner declines, so a client can tell declined from not yet approved. Effects already applied before the decline remain and are corrected
through a new correction preview. A batch that already has an approval is cancelled through the
existing approval cancellation instead, and an approved starting month is changed with a new
preview.

### Who may apply a correction

Undo keeps the approval boundary of the change it reverses. Each applied effect records whose
authority applied it. An agent can prepare a correction preview for any batch it prepared, but
can apply it only when its own authority applied every targeted effect. When the owner executed
or approved any of them, including every confirmed transfer pair, only the owner can apply the
correction; the agent publishes the preview for that decision. Effects recorded before this
rule carry no authority record and are treated as the owner's.

Shared Finance Chat also permits a connected Finance reader to inspect bounded conversation
pages, and an agent with read/write/maintain grants to publish short attributed record cards.
These annotations neither consume the original routine's source messages nor impersonate an
owner answer. The original host's causal reply protocol, identity, cadence and grants remain
unchanged. Pending published approvals contribute to active human attention; approved work
contributes to processing, and stopped work retains technical recovery. Historical raw review
counts remain separately available.

### Monthly continuity and retained runs

The approved first month is a floor, not a fixed reporting month. `maintain_finances`
returns `monthlyWork` for an approved start policy: current owner-local month, canonical
attention, current/previous/upcoming budget versions and domain-owned next-work guidance.
A future start remains disabled; reversing the policy restores the all-outstanding workflow.
An old run's scope, host identity, saved candidate and approvals remain unchanged. Its
blocked or completed state does not establish readiness for the current month.

The current-month date window is a discovery aid, not permission to omit unresolved work
since activation or exact historical dependencies. Approved independent batches continue via
the existing durable worker even while aggregate bookkeeping is blocked. Historical records
are retained; late postings and cross-period refunds can return them to active attention.

Monthly budget preparation reuses an existing target proposal when present. Previous approved
allocations are a template only: changed income and bills need fresh evidence, and material
unknowns need an owner answer. Carryover follows the owner's rollover settings (see the
[Finance workspace plan](finance-workspace-plan.md#monthly-rollover)); carried money is room on
its line, never additional cash, and unreceived income is not cash either. Exact new versions require owner approval in
Finance Chat. Actual unattended execution and phone delivery remain release acceptance,
not claims established by this contract or synthetic tests.

### Activation evidence and subsequent months

Historical disposition uses the qualified starting-month boundary for each affected account,
separately from the current month's opening and budget readiness. A missing December statement
must not reactivate independent October work. An unqualified or relinked account holds its own
history for triage; matching cross-boundary transfer candidates and persisted relationships keep
potential dependencies active until resolved. Published batch and correction cards derive scope
from their actual member transactions, with one human approval for a mixed-period batch.
