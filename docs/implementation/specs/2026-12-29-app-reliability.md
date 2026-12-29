# Preserving work and showing reliable results in nohmi

**Implementation specification · December 29, 2026** · [Recheck of all 61 findings](../../issues/app-reliability-2026-12-29.md) · [Delivery plan](../plans/2026-12-29-app-reliability.md)

A person should be able to put down a draft, recover from a lost connection and trust a date or amount
on any screen. The recheck found failures where different parts of the app interpret the same action
differently. This proposal defines which part owns each decision and how a person can tell it worked.
The numbers below refer to the original audit. Cases marked fixed in the recheck are regression controls.

## 1. A save, retry or discard applies to the version I saw

**Mail and Goals · 01, 32, 35, 55.** Two editors can hold different versions of one record. A lost
response can also leave one editor unsure whether a new record exists. These need different protections.

- **Existing records.** Carry the reviewed version through the typed client to the write. Make the comparison
  part of the owner-scoped database update or delete. Reuse Mail's `expectedUpdatedAt` contract for discard
  as well as edit, preserving draft status and decision ownership checks. An outdated request must leave the
  current version intact. Show the newer version alongside the local draft and let the person decide what
  to keep. Require the same proof from MCP discard and the revision recorded at draft creation for Undo.
  A later edit disables automatic removal. Never refresh a version merely to make a write succeed.
- **New goals.** Allocate the supported goal ID once per create intent and freeze the normalized payload
  while the outcome is uncertain. A matching retry returns the same result and emits one creation event.
  Compare with the original intent, including description, progress, date and measure. A reused ID with a
  different intent conflicts even if the title matches. Two intentional goals may share a title.
- **Goal edits.** Rebase only disjoint, still-valid edits. Treat progress, measurement and status as one
  dependent set. Derive controls, preview and the submitted patch from the same transition rule. A
  completed goal cannot be paused by a switch that has no effect. Lowering progress can reopen an
  unmeasured goal. The measure remains authoritative for measured goals.

## 2. A draft survives every way of leaving

**Mail · 02, 04, 48. Controls 03, 27, 33, 49.** Give a new message a stable editor identity before it
has a server ID. Scope that identity to the signed-in account and composer, independent of mailbox, search
and thread ID. Keep the draft, selection and attachment references above list-route changes.

Searching changes the list while the message stays intact and focus stays in Search. Only a deliberate
new compose action focuses To. Every action that actually replaces unsaved work goes through the same
leave decision, including Back, Forward, sidebar, workspace, plus and keyboard commands. Cancelling leaves
the same text, focus and history position. Confirming proceeds once. Reload and tab close retain the
browser warning. Clear session-scoped state on sign-out. Do not put draft text or private queries in URLs.

Derive the page heading and selected mailbox from the same parsed state. If Unread is a filter on Inbox,
announce both. Keep the working keyboard layout and the fix for rapid typing without a composer.

## 3. The amount I see is the amount I can explain

**Finances · 05, 06, 15, 16, 19, 47.** Use one transaction projection for list, detail, filter, export
and linked chat references. Preserve the source currency and the direction of this account's movement
separately from the transfer classification. Resolve cash flow before any debt-balance inversion.
Opposite $20 legs yield a signed sum of zero. Neither leg becomes income or spending simply because
its direction is visible. With unknown direction, show the uncertainty, leave the signed CSV field blank
and preserve magnitude in a separate field. Do not infer direction from merchant text.

Compare money in the selected currency using the existing minor-unit rules. Never compare unconverted
USD and EUR face values under a dollar filter. A split inherits a single label only when all active
allocations cover the entire amount and share that category. Use the full allocation set before filtering.
Distinguish mixed, incomplete and unassigned splits. A matching part can qualify a row without relabeling
the whole transaction. Keep CSV consistent. Linked actions identify account, direction and amount
without exposing account numbers.

Choose ledger columns from measured content width after navigation and chat, including the longest
formatted amount. Fall back to compact rows before digits disappear. Reserve room for bill values and
move actions onto another line when needed. Verify the actual text and action bounds.

## 4. Review and coverage tell me what needs action

**Finances · 14, 17, 22, 23.** Preserve the [Finance counting contract](../../product/finance-review-backlog.md#counting-and-financial-truth).
A transaction flag, review record and unanswered question can overlap. A filter called Needs review
must show every flagged transaction and every transaction with an open review, once each. Preserve
independent flags, including work deferred by the question limit. Explain which condition matched.
Use the same owner-scoped predicate and its exact inverse for Resolved before counting or paginating.
Each actionable question keeps its reason, stable
identity, supported choices and destination through pagination and refresh. A reimbursement question
cannot default to category selection.

Derive a period's coverage from the selected accounts, dates and bank evidence. A healthy connection can
still have a blocked history gap. With missing days, label observed totals as partial or unavailable,
name the affected dates and link to the statement check or repair. Reserve “No spending” for complete
coverage with zero qualifying transactions. Claim syncing only for work that is running or scheduled.

## 5. Editing filters preserves my place and my input

**Finances and Tasks · 18, 20, 38, 39, 40, 45, 61. Controls 21, 46.** Each feature owns a typed parser
and serializer. Keep navigation scope, editable filters and transient typing separate. Replacing the URL
must preserve the mounted input, caret and open sheet. Back and reload restore the committed query.
Only the newest relevant response may update the results. Display years wherever omitting them makes a
different date range look identical.

For Tasks, Today & overdue and After today are filters within the base view. Reset removes temporary
list and project filters but keeps an actual sidebar destination. Changing lists clears an incompatible
project. Qualify duplicate project names with the parent list in visible and accessible names. Make
Due date use deadlines consistently in sorting, grouping and pagination. Give undated items an explicit
group. Preserve mixed planning order for default views, saved views and old links that request it.
Label it accurately. A change in ordering starts a fresh page and invalidates incompatible cursors.

## 6. Time means the same thing after editing or recurrence

**Calendar and Tasks · 07, 09, 41, 44.** A shared time utility returns the possible instants for a
local date, wall minute and IANA zone. Callers handle zero, one or multiple matches explicitly.

- Keyboard and drag moves use the same policy as event editing. A skipped clock time needs a valid
  alternative. A repeated time needs a clear occurrence choice with its offset. Show the proposed result
  before any unexpected change of direction or step size. Cancelling writes nothing. Preserve the original
  elapsed duration, even below 15 minutes, and an exact Undo target. Disambiguate identical clock labels.
- Store the intended series minute and relative due day separately from the resolved instant and reminder.
  A shift on a missing spring minute affects that occurrence alone. Preserve explicit exceptions. When
  historical intent cannot be recovered, retain the existing schedule and ask at the next relevant edit.
- Resolve an explicit deadline before combining its date with a clock. “Today due tomorrow at 9am”
  retains today as the work day and tomorrow as the deadline. Quick-entry preview and save agree.
- Keep shared events visible on Today. Identify the next personal busy event in Calendar. Earlier shared
  events belong in a chronological list with a clear heading. Preserve ownership rules for free time.

## 7. A calendar stays readable while I navigate

**Calendar · 11, 12, 13, 43.** Week and Month share a scroll frame that pins whichever axes the view
needs. Use the actual remaining height. Condense controls before comparison mode can consume the timeline.
Keep day and period navigation available. Size event labels by measured width and complete line count.
Show a complete interval, a complete start time, or the title alone. Keep full details accessible.

Returning from an event restores date, visible time, offsets and keyboard focus, keyed by account,
view, range and zone. Restore the specific occurrence after layout, reopening an overflow list if needed.
If the event disappeared, focus its nearest logical time slot. Explicitly opening another date starts
a new position.

## 8. Notes preserve what I wrote and what I asked for

**Notes · 10, 28, 52, 53. Control 29.** Run Markdown and HTML through one title-and-body policy.
If an imported heading exceeds the title limit, derive a valid short title and keep the complete
heading in the body once. Preview and import use the same rule. Reject unrepresentable content before
writing. Existing truncated text cannot be inferred.

Apply pin ordering to the owned Recent query before limiting results, ordered by pin rank, update time
and ID. Keep `offset` and `nextOffset` for UI and MCP. Refresh the slice after pin changes.
The sidebar can use a bounded pins query. Keep search relevance
independent of pin order. Match every accepted term or disclose and reject a limit before presenting
results. Retain authorization and archive or trash scope. Normalize new choice labels for uniqueness
within one field. Preserve existing IDs, references and data while offering explicit renaming for
ambiguous legacy choices. Never silently merge board columns.

## 9. Forms and overlays leave controls usable

**Tasks, Rituals, Profile and Mail · 08, 26, 54, 56. Controls 37, 57.** Keep raw text while editing.
A nonthrowing parse result drives preview, Save availability and field feedback. A custom repeat of
367 stays editable with the supported range 1–366. A missing ritual time identifies Time and clears
when corrected. The optional reminder may be blank. Invalid input never makes a write or crashes rendering.

The shared form layout reserves measured space for its action and feedback. Apply the same clearance
principle to the Mail list, keeping the full star target outside Compose at intermediate scroll positions.
Use a separate action area if the two targets cannot coexist. Test taps, keyboard focus and enlarged text,
including while a validation message is present.

## 10. Navigation, exports and feedback reflect real capabilities

**Mail, Settings, Today, Memory, Messages and setup · 24, 25, 34, 36, 42, 50, 51, 59, 60.
Controls 30, 31, 58.**

- Separate a missing conversation from an unavailable mark-read operation. Keep readable content present,
  reconcile the unread state, surface stale history by account and offer reconnect in Mail. An unavailable
  sender cannot look ready to send. Healthy accounts continue to work.
- Resolve page identity, global search scope and host capabilities explicitly. Messages and Decisions
  keep their own names. Unsupported Notifications destinations explain where preferences live. An
  installer is never the result of selecting notification settings.
- Preserve the existing web location restriction by default. Offer saved-city editing when policy blocks
  location. On a permitted host, request coordinates only after a deliberate action. Any change to
  deployment permissions needs its own privacy decision and matching host tests.
- Reuse browser text downloads and native sharing behind a capability check. Memory owns its access,
  redaction, cursor and cancellation checks. A failed or cancelled export never advances to the next page.
  Report only that the browser download was requested.
- Derive setup progress and heading focus from the current step. Invalidate old verification responses
  and warnings when requirements change. Loading names come from the section being read. Decorative
  placeholders do not each announce an unrelated task list.

## Boundaries

These are proposed outcomes. No migration, provider action, production configuration change or new agent
authority is part of this audit. Web, iPhone, Mac and MCP callers use the same authenticated service
contracts when they support an action. Keep platform navigation, focus and file handling in the relevant
adapter. Do not attempt to reconstruct overwritten drafts, deleted records or missing source text.


## Implementation record

See [the checks for each numbered finding and rollout notes](../../issues/app-reliability-2026-12-29.md#implementation-checks).
The implementation preserves an open composer through in-place route updates, uses existing goal
audit snapshots for retry reconciliation and reserves space for actions through normal layout.
The release checklist remains open until the full repository and installed-client checks pass.
