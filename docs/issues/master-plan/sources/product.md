# Product knowledge from the integration set

[Source register](README.md) · [Remaining work](../README.md)

These are branch contracts and excerpts at the planning snapshot. Present-tense statements inside them describe that branch. Check the owning document and deployed revision before relying on availability. The source register preserves the original files and related test records.

## Goals and habits

[PR #501 — Goals in Tasks](https://github.com/coopersully/personal-os/pull/501) · [Source document](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/product/master-design.md)

**Target decided December 7 and refined December 13 and 14, 2026. Not shipped.** Tasks is the
actions workspace. It holds what the person intends to do: Tasks in Lists and Projects, plus the
goals and habits they serve. It has four views:

- **Today.** The day's list stays the first screen. A relevant goal appears as one line of context
  on a task.
- **Lists and Projects.** The existing structure for finite work.
- **Habits.** Each habit has a target and shows weekly progress. A habit is logged from the morning
  or evening chart, from the Habits view, or from agent evidence. A slipping habit raises at most
  one decision a week with a suggested fix. This works without an agent and never shames or warns
  about streaks.
- **Goals.** Each goal shows the work behind it. There is one Goal record; a money goal is the same
  record and also appears in Finances.

A reminder becomes a time on a task. There is no separate Tracking area; this supersedes the
separate Tracking workspace in the
[August ledger design](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/implementation/specs/2026-08-12-tasks-and-tracking-ledger-design.md).
The tab keeps the name Tasks. The word "routine" leaves product copy: a repeating personal thing is
a habit, a scheduled moment is a ritual, and a scheduled agent run is an automation.

The [ontology](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/implementation/specs/2026-08-12-tasks-tracking-ontology-classification-design.md)
still distinguishes finite commitments from repeated observations. A habit is a Tracker
configured with a target and an optional cue. The model assumes no default streak. A missing entry
leaves the outcome unknown. For example, if someone doesn't log a walk, nohmi cannot conclude that
they skipped it. Goals are evaluative targets that can link to Tasks or habits without containing
them. An optional `why` records immediate motivation.

[User Knowledge](https://github.com/coopersully/personal-os/blob/8ae4d14cc5adffdb7697dde09118bd184dbcaaf3/docs/product/user-knowledge.md) keeps remembered facts, priorities, relationships, circumstances,
preferences, constraints and inferred patterns, including context about goals and motives
used across workspaces. Remembering that someone prefers morning walks does not create a daily
walking habit in Tasks.

Rituals are the morning and evening charts. They show in Today and are edited in Tasks. A ritual
can ask about a habit, but a ritual is not a habit. The Sunday plan and payday are not rituals:
the Sunday plan belongs to the coordinator automation and payday to the Finances automation, and
their results show as decisions on Today.

The habit, entry, check-in and shared goal model, the Habits and Goals views, recurrence, Prompt
delivery, Reminder migration and migration of existing goals and motives remain future work.

## Tasks and weekly planning

[PR #473 — Sunday planning](https://github.com/coopersully/personal-os/pull/473) · [Source document](https://github.com/coopersully/personal-os/blob/1e203ddf8e44e85f62e99234659b88c8a551fede/docs/product/tasks-workspace-charter.md)

`view=today` also rolls in open items reserved on an earlier day, ranked with today's reserved
work, so unfinished items carry forward quietly. There is no red overdue pile: rows, the date
control and the Today chip say "Late" in plain text, and only a missed deadline is late.

### 9a. Tasks upkeep agent

Tasks follows the Mail pattern: it is complete with no agent, and its agent surfaces stay hidden
until the person registers one. The Tasks browse page offers a guided upkeep setup in the Mail
tour layout. It ends when the person's agent calls `register_tasks_host` on its own connection,
which records an automation host with exactly `tasks:read` and `today:publish`. nohmi never
registers a host for the agent, and only the owner can disconnect one.

On each run the host checks its registration with `get_tasks_host_setup`, reads open tasks with
`list_tasks` and `get_task`, and calls `report_tasks_check` only after a successful check. No
Reminders grant is needed. Registration starts with no observed check. Only the original live
connection can report against an active registration at the saved version. Reports must be current,
monotonic and no more than five minutes old. An identical retry returns the recorded result.
Codex supplies the actual next invocation. The displayed time is the host’s report, not evidence
that a future invocation will run. Disconnecting does not delete a schedule in an external app.


While an active host exists, Tasks shows a Decisions page and a one-line upkeep status under
to-do. Without one, the Decisions page, its legacy `/tasks/decisions` bookmark and the
`/tasks/messages` chat bookmark redirect to Tasks. The agent's only way to suggest a time is
`propose_schedule_decision`; its bootstrap forbids reprioritizing or rescheduling directly. Each
suggestion is a yes/no card with its reason and a link to the task. Accept and skip each offer a
ten-second Undo: a skip returns the card, and an accept restores the previous reserved time while
the task still holds the accepted one. Accepting and skipping stay human-only, so an agent cannot
answer its own proposal.

The agent may also offer two kinds of yes/no card with `propose_task_suggestion`:

- **A task found in Mail.** The card names the sender and subject. A yes creates the task in Inbox;
  each Mail message can be proposed once. The agent never adds a task itself.
- **A stale task.** "Still want to do this?" Keep leaves it alone and is not asked again for 30
  days. Someday moves it to a Someday list, found or created by name, never to Trash.

Both answers are human-only and offer a ten-second Undo: an untouched task a yes created goes to
Trash, and a task a no moved returns to its list and Project. Tasks has no interrupt setting of its
own. Mail’s “Once a day”, “Only when it can't wait” and “As it happens” settings cap waiting
Tasks cards at 1, 3 and 6 respectively. Scheduling and suggestion cards share the same budget.
A deferred card still waits for an answer. Lowering the limit never deletes an existing proposal.
A full queue refuses new proposals and an Undo that would reopen a card beyond the limit.
Shared project members cannot create private cards for another owner’s task. A stale suggestion
also requires that the owner can move that task. Without an agent nothing asks about stale tasks, and the person
moves tasks to Someday by hand. No push notification is sent for these cards yet.

#### Apple Reminders

On first opening to-do on iPhone, offer a one-time copy into the signed-in person’s Inbox.
Ask for EventKit access only after consent. Copy the title, notes and due date of each open
reminder as a task. Date-only deadlines run through the local day. Alerts and repeat rules stay
in Apple Reminders. Nothing is deleted or synchronized. The person manages the new tasks in nohmi.

The decision is local to this account and device. The read-only bridge returns a deterministic
key per local item, and the existing authenticated create endpoint checks replay per account.
Validate the collection before writing, then create one task at a time. Interrupted copies may
leave a partial import. Retry from Tasks with the same source items. A changed source with the
same key can conflict and must never overwrite a task. Only record completion after every create
is confirmed. See the [verification record](https://github.com/coopersully/personal-os/blob/1e203ddf8e44e85f62e99234659b88c8a551fede/docs/issues/pr-466-task-onboarding.md) for device limits.

### 9b. Today checklist and weekly planning

Today's "Tasks & reminders" card is a checklist that clears. Checking an item gives a haptic, a
small sound and a short animation, and the item leaves the list through the normal completion
contract with its Sonner Undo. When nothing is left the card says so plainly; what was checked off
since local midnight stays in a collapsed "done today" list whose rows open the records. There are
no streaks or guilt copy, and none of it needs an agent.

> **Earlier branch behavior.** The schedule and hold rules below are useful migration inputs. The [four-view direction](#goals-and-habits) supersedes the Sunday ritual placement. Use the coordinator automation and Today decisions in P4.

The Sunday plan is an optional Tasks ritual. Its default schedule is Sunday at 18:00 in the
person's planning timezone. The person can edit the time, days, steps, notifications and Live
Activity. The ordinary ritual card waits to be opened. Skipping it uses the usual ritual Undo.
The Decide step reads only Tasks scheduling proposals. Mail-found and stale-task suggestions
stay in the general decision queue. A person can finish deciding with suggestions left over.

A schedule suggestion names one task and one future slot. The person's calendars, including
hidden calendars, must be free for the estimate (30 minutes by default) at proposal and
acceptance. All-day, free and cancelled events do not block. The plan's seven-card ceiling also respects the tighter shared Tasks
limit of one, three or six waiting cards across all kinds of suggestion. Proposals and accepted holds share half the next seven days' free waking time
(08:00 to 20:00 local). A skipped or expired week must not block the next one.

Accepting sets the task's reserved time and creates a private busy event on the hideable local
"nohmi tasks" calendar. The write fails together if a local calendar is unavailable. Providers
receive no event. Skipping a suggestion leaves the task alone. Undo reopens the proposal when
its revision, time and capacity still permit it. Undoing acceptance restores the previous time
and removes the new hold. Changing the reserved time manually retires its previous managed hold.

Without a Tasks agent, the step offers open, editable, unreserved tasks due by the end of the
planning horizon. A tap reserves one of the next seven future 09:00 times with ten-second Undo.
These are manual task edits. They do not claim calendar availability or create calendar events.

## Memory

[PR #622 — Dream review and usage](https://github.com/coopersully/personal-os/pull/622) · [Source document](https://github.com/coopersully/personal-os/blob/24a2d08b1ee51f4bf64b2a82274274ca742b8ba2/docs/product/user-knowledge.md)

### Dream review

An agent starts a deliberate consolidation pass with `dream_memories`. The API returns bounded
pages with excerpts, record IDs, revisions, and the reason for review. Review conflicts first,
then ended validity, due reviews, tentative material, session-core entries and ordinary memories.
This order expresses review urgency. Age alone is insufficient evidence to retire a memory.
Sensitive memories and material derived from them stay out of the sweep.

Finish paging before editing. Read the full record and sources before choosing a change. Keep a
useful, well-phrased memory as it is. Rephrase or change its core flag with `update_knowledge`,
supersede an outdated claim, or archive redundant material. Preserve qualifiers, origin and
the person's wording in the evidence. For example, two observations about afternoon meetings may
support a scheduling preference; save that synthesis as inferred and cite both source revisions.
Search for an existing synthesis first. Leave a conflict over an owner-held value for the person.
Verify the mutation receipt or proposal and begin a fresh review after edits invalidate a cursor.

Dream uses reported applications in the last 30 days to order memories within each review group.
Ties favor recently reported uses of stale revisions, then corrections, then stable ID. Each
candidate includes recent surfaced, applied and corrected counts, recent stale applications,
lifetime applications, last application time and recent purposes. Low usage alone never changes
a memory's content or core status.

Returning a record to an agent in search, a direct read, session core, intent context or a Mail
or Finance maintenance section records a surfaced event for that revision. Dream pages and
internal MCP credential checks do not record exposures. Counts describe API responses and
agent reports; an omitted application report means unknown. Reporting usage leaves revisions,
confirmation dates and the knowledge epoch alone. An owner content edit or conflict decision
records a correction against the revision being changed.

Finance chat cards accept optional `usedMemories` references and commit them with the card.
For other outcomes, call `record_memory_use` with the consulted revisions, purpose, and one
stable outcome UUID. The same authorization connection can retry an outcome across token
refresh without increasing counts. Separate connections have independent outcome IDs. Every
attempt must still have access to all referenced revisions. Attaching references to Finance cards
also requires `knowledge:read` and `knowledge:write`. Reusing the outcome UUID with different references
or purpose is a conflict. A stale application means a newer revision already existed when the
report arrived. Reports are account-scoped and Dream checks historical disclosure before showing
usage across revisions. Purging the underlying revisions also purges their receipts.

Three research examples informed this workflow:

- Park et al. show an agent synthesizing observations into higher-level reflections. This informs
  the explicit synthesis step. [Generative Agents](https://arxiv.org/abs/2304.03442)
- Zhong et al. model retention using time and significance. nohmi uses explicit validity and
  review dates to flag material for reconsideration. [MemoryBank](https://arxiv.org/abs/2305.10250)
- Hindsight separates retaining, recalling and reflecting, and tracks the basis of a reflection.
  nohmi preserves source revisions when an agent derives a new memory. [Hindsight is 20/20](https://arxiv.org/abs/2512.12818)

## Calendar

[PR #633 — Calendar agent](https://github.com/coopersully/personal-os/pull/633) · [Source document](https://github.com/coopersully/personal-os/blob/f67c9280d485e7c188b4e1d9d9594e3de49f4bd1/docs/specs/workspace-agents.md)

### 7. The Calendar agent (slice 9)

The Calendar agent registers with `register_workspace_agent { workspace: "calendar" }` on a
connection holding exactly `calendarHostScopes`: Calendar read and write, Mail read, Tasks read
and Reminders read. A broader grant is refused, so it can never write Mail or Tasks. It loads its
hourly pack with `load_workspace_instructions` and answers the Calendar channel through
`process_workspace_chat { workspace: "calendar" }`. Its label is "Calendar agent" and it speaks as
`calendar`.

- **Events from Mail.** `add_calendar_event_from_mail` adds one event for one Mail message that
  shows an agreed or given time (ticket, booking, registration or explicit acceptance; `other` is
  refused). The server checks the message is the person's, the agent's registration is live, and
  the person's Calendar setup hasn't turned automatic events off or left out that evidence kind.
  The event never carries attendees, conferencing or recurrence. `calendar_agent_events`
  (migration 0230) records the source message, evidence and registration, keeps one event per
  message, and holds Undo (`undo_calendar_agent_event`, `POST /v1/calendar/agent/events/:id/undo`).
  An exact match already on the calendar is reported, not duplicated. Each added event is posted
  in the Calendar channel.
- **Clashes.** `surface_calendar_conflict` asks about one clash between events, tasks, reminders
  and Mail messages once (keyed by the set of items) as a Calendar channel post linking them. With
  `move`, for an event the person owns on a nohmi calendar with no attendees, it is also a Calendar
  schedule proposal in the decision stack; a yes moves it and reaches no one else. Without a move
  the person answers in the channel.
- **Reaching other people.** Invites and responses are asked in the Calendar channel first; the
  pack forbids sending, accepting or declining anything.
- **Sunday plan.** No Tasks hand-off exists yet, so the pack tells the agent not to schedule tasks
  until the Tasks agent hands over its picks.
- The person sees the agent, the setup message and "Added for you" with Undo on iPhone at
  `/calendar/agent`, offered from "You're set up".

## Workspace conversations

[PR #632 — Finance channel outbox](https://github.com/coopersully/personal-os/pull/632) · [Source document](https://github.com/coopersully/personal-os/blob/7918ce57ee3728e148c77446a254ae653a0821d3/docs/issues/pr-finance-chat-retire.md)

Mail can identify the responding host. Preserve that distinction for Finance after switching its readers. The durable outbox lets approvals finish during channel contention. Channel delivery can lag by a drain interval or longer. The existing ledger remains authoritative until the following contracts survive migration.

The channel cannot yet represent what Finance chat's external contract and causal ledger rely on:

| Finance concept | Used by | Channel today | Planned mapping |
| --- | --- | --- | --- |
| Per-owner `sequence` | History paging, `markRendered`, unread counts, batch cutoffs, mobile cursor | Millisecond `created_at` + id; ties sort differently (PR #530 — Finance history copy) | Keep a Finance-owned side table keyed by channel id holding `sequence`, or add an ordered column to the channel |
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

## Finances

[PR #628 — Reconciliation and forecast scoring](https://github.com/coopersully/personal-os/pull/628) · [Source document](https://github.com/coopersully/personal-os/blob/b94d8d019ce50ead961b4b9590199c97e7d106c8/docs/issues/finance-balance-reconciliation.md)

The replacement governs the assumed behavior. The earlier rethink audit proposes stricter withholding and additional autonomy. Never infer authority from those proposals. A broken balance withholds the amount. Too little settled evidence is a separate state.

- `finance_balance_snapshots` (migration 0233): every Plaid account projection records the
      bank's reported balance in the same transaction that writes it onto the account.
- Reconciliation (`reconcileFinanceAccountBalance`): over the last 35 days, the change between
      the first and last settled daily closing balances (days at least two days old) must equal
      the posted movements between them, within a cent. States: `reconciled`, `broken` (with the
      unexplained `gapCents`) and `unverifiable` (with an open-ended reason).
- Safe to spend withholds its amount when any synced spending account is `broken`: the verdict
      is unknown with the existing `balance_review` reason, so older clients keep parsing it. The
      glance names the account; the forecast lists `unreconciledAccounts`.
      `unverifiable` (for example, fewer than two settled snapshot days after deploy) does not withhold.
- Ledger health returns `balanceReconciliation` per included bank account and a
      `balance_mismatch` repair suggestion for a broken one. MCP `get_finance_ledger_health`
      returns the same.
- `finance_forecast_predictions` (migration 0234): each completed Finance maintenance pass
      records today's forecast once per planning day and scores forecasts whose payday passed
      at least two days ago against the daily closing balances (`hit`, `miss`, `unmeasured`).
      Ledger health returns `forecastAccuracy`. Scoring failure never fails upkeep; unscored rows
      are retried on the next pass. Snapshots older than 400 days are pruned in the same step.
- Tests: domain units for reconciliation, scoring and glance wording; Postgres integration for
      snapshot writes during sync, withholding and recovery, forecast record and score, and the
      maintenance hook; api-client tolerance of new fields and reasons.

The Plaid change requests earlier synchronization from authenticated webhook signals and on a stale workspace open. It keeps the existing worker, lease, settlement and six-hour fallback. Confirmation of the request never proves the bank supplied newer data.

## Devices

[PR #625 — Integrated active cards](https://github.com/coopersully/personal-os/pull/625) · [Source document](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/product/master-design.md)

The macOS companion implements active cards for timed Tasks and Reminders. Each item's
`activeReminder` flag controls its own compact, persistent, draggable and resizable card. The
first-class **Active cards** Settings destination owns independent account defaults for new Tasks
and Reminders, both initially off; existing items retain their flags. Legacy shared defaults retain
their values during migration. Account defaults are editable on browser/mobile; device controls
save only through the authenticated desktop bridge on that Mac. Tasks and Notifications link here
instead of duplicating editable preferences.

For [shared Projects](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/specs/friends-and-shared-projects.md), due alerts and cards follow
the current assignee. Unassigned shared Tasks alert nobody. Changing assignment changes
who receives alerts without changing the item flag or members’ editing rights.

All due active items appear independently without pagination or a visible-card cap. Cards start
at minimum size; completing one reclaims its area while siblings retain placement. Dock-aware
perimeter/neighbor slots exclude occupied anchors and preview full card footprints. Touching cards
flatten contacting corners with one divider. Pair locks, Shift group actions, locked group dragging,
shake gathering, and group-preserving size reset are implemented natively. Exact local due times
remain visible alongside configurable minute/second countdowns and title wrapping/text size.

Device preferences control availability, return behavior, starting display/anchor, spacing,
position memory, snapping/guides/magnet strength, grouping/shake sensitivity, cached Earshot master
and semantic volumes, and reduced motion. A sample-only interactive preview shows those choices
without creating, completing, snoozing, or moving real records. Browser device controls are clearly
preview-only; on the Mac they persist. A simulated Dock changes only the preview, never macOS.

While away, ordinary notifications continue and unfinished cards return only after fresh source
confirmation. Completion waits for authoritative acknowledgement. Cards preserve notification
source selection, permissions, quiet hours and preview privacy. By default cards can appear during
Focus. Optional waiting requires legitimately configured public macOS Focus sharing and explicit
authorization; its signal describes notification silencing for this app, not every system Focus mode.
The current build leaves it unavailable because the required capability is unconfigured and
task/reminder-only eligibility is unverified. Manual pause remains available; a stored wait preference
can be cleared. On/unknown status keeps overlays hidden without settling items, and return requires
fresh material. The interface must distinguish configuration, authorization and shared status. No general screen-sharing
detector is claimed: pause cards manually before sharing private material. Card menus cannot turn
individual items inactive. Quit, sleep and native-process lifecycle limits in the source document still apply.

This describes source implementation, not a production release or signed-app certification. See
[Desktop background](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/design/pages/desktop-background.md) and
[native evidence](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/implementation/specs/2026-10-22-active-reminders-native-evidence.md) for delivery
safeguards and the remaining release-equivalence/hardware checks.

## Device preferences

[PR #625 — Integrated active cards](https://github.com/coopersully/personal-os/pull/625) · [Source document](https://github.com/coopersully/personal-os/blob/d3e450fd27a2bd2e721b70fc35bffc406caba3c4/docs/design/pages/settings.md)

### Active cards — browser refinement

Active cards has a dedicated Settings destination. Its target groups are Defaults,
On this Mac, Placement, Grouping, Sound & motion, and Appearance. Defaults distinguish
new Tasks from new Reminders and preserve existing item overrides. Device preferences
use a positive “Show active cards on this Mac” switch. All cards start at minimum size,
remain until completed, and retain exact due times alongside configurable countdown detail.
There is no automatic dismissal, visible-card cap, or per-card active-off shortcut.

The interactive preview stays beside the controls on wide surfaces and precedes them
on phones. Reuse the approved card interaction engine for dragging, resizing, snapping,
pair locks, Shift group actions and shake gathering. Show full-size card slots, preserve
joined groups when refitting, and use the shared Earshot family with overall and per-action
levels. Placement includes display/anchor, edge spacing, snap strength, position memory,
and a simulated Dock. Appearance offers text scale, title wrapping after resizing, and
countdown precision. Focus behavior is explicit; the design harness can also simulate screen sharing without claiming native detection.

The canonical `?page=active-cards` destination now uses the same controls with a domain adapter.
Independent Task/Reminder creation defaults persist account-wide with owner/revision fencing;
historical item flags are unchanged. On macOS, device controls merge patches into the latest
native preferences under server/account identity checks. Autosaves are silent on success, retain
failed drafts, and report errors through Sonner with explicit retry controls. Numeric sliders
preview during movement and persist on commit. Old Tasks/Notifications editors are replaced by
links to this one surface. All preferences have stable Settings search destinations.

The preview contains synthetic cards only. In browser/mobile, account defaults persist while
layout/sound/appearance controls remain clearly labelled device previews. Native display choices
come from actual display inventory; the simulated Dock remains a sample control. The standalone
`preview:active-cards` remains an API-free design harness, not a second settings store. The sample
HTML ships as a production asset and is excluded from the service-worker SPA fallback.

Focus waiting is capability-gated. This build does not configure Communication Notifications,
which Apple's public Focus-sharing API requires; task/reminder-only eligibility and signed behavior
remain unverified. The live page marks waiting unavailable and offers manual pause. It allows
clearing a previously saved wait preference, but cannot enable it or request OS permission here.
The API describes whether Focus silences this app, not every system Focus mode. A future legitimately
configured build must obtain explicit authorization, retain one loading Sonner toast until the real
result or bounded failure, and distinguish permission from on/off/unknown status. Unknown remains
conservative for an existing wait preference; choosing Keep cards visible restores presentation.
See [Apple's Focus sample](https://developer.apple.com/documentation/usernotifications/handling-communication-notifications-and-focus-status-updates)
and [macOS capabilities](https://developer.apple.com/help/account/reference/supported-capabilities-macos).
macOS does not expose a verified general screen-sharing signal here; the live surface omits that
automatic control and explains manual device pause. Do not add a dummy setting for that capability.

## Mac checklist bridge

[PR #499 — Mac checklist](https://github.com/coopersully/personal-os/pull/499) · [Source document](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/docs/implementation/plans/2026-09-08-macos-native-bridge.md)

The Mac bridge uses this snapshot shape.

`{schemaVersion:1,serverUrl:string,accountId:string,generatedAt:string,timeZone:string,tasks:[{id,title,dueAt:string|null,scheduledAt:string|null,revision,lifecycle,status,completedAt:string|null}],reminders:[{id,title,dueAt:string|null,updatedAt,completedAt:string|null}],events:[{id,title,startsAt,endsAt,allDay:boolean,conferenceUrl:string|null,calendarId,status}],financeSummary:string|null,stale:boolean}`. Supplied material includes today's and overdue items and upcoming event candidates; Swift filters by planning date and notification time. Swift must purge previous account/server caches on identity change. Only serialize configured widget fields, never tokens.

The Mac checklist follows Apple’s Reminders widget conventions. Combine active tasks and reminders. Show work
   reserved or due today in time order in the planning time zone, preferring today's
   reservation for a task with both. Carry earlier unfinished work forward once. Mark
   a task "late" only after its deadline, including earlier today. The header counts
   remaining snapshot rows. Show overflow as "N more" and an empty list as "clear for today".
   Schedule timeline entries for visible deadlines, staleness and planning midnight.
   App Intents must verify the account and displayed version before completion and
   remove only the confirmed version. See the [Mac checklist](https://github.com/coopersully/personal-os/blob/98269e937b3547192c606f194de8f54c301ba46c/docs/issues/pr-499-mac-checklist.md).


The separate iPhone Home Screen checklist keeps Today’s briefing distinct. Lock Screen task privacy, Siri completion, quick capture and the Mac menu item still need acceptance. The icon-only dock on narrow layouts must keep page controls and keyboards clear. On Mac, floating chat preserves the draft when docked again. Opening the update confirmation does not install an update.

## Signup and public guidance

Verify email before admitting a waitlist entry. Bind invitations emailed through that waitlist to the verified address and a unique verified phone. Manual invitations retain their original email verification path. Throttling and failed delivery must allow a safe retry. Preserve the existing signup boundary when publishing the workspace examples, manifesto and offline design kits. Public examples use disposable data. Keep actual invitation access distinct from an early-access request.

## Waitlist and invitation boundaries

[PR #620 — Waitlist and invitation boundaries](https://github.com/coopersully/personal-os/pull/620) · [Source document](https://github.com/coopersully/personal-os/blob/b420903a7e4d97e0ee6c9eea000c707f18abcd19/docs/engineering/public-documentation.md)

The public form collects a name, email and intended use. Resend delivers a 30-minute confirmation link. Opening the link shows a confirmation button. Submitting it consumes the single-use token and admits the normalized email if it is eligible. The API deletes undelivered challenges on failure and purges expired ones at startup and every minute. Earlier unverified entries must confirm before an owner can use the waitlist invitation flow.

Public requests stay closed (503) until the release that ships the browser confirmation page sets the API's `waitlistRequests` configuration, so no one receives a link the web app cannot open.

An owner issues an invitation for the verified address from account settings. The invitation records its delivery when it is issued: only an invitation created after the address confirmed its waitlist request is emailed and marked `waitlist_email`. A manual invitation stays manual even if the address joins the waitlist later; it redeems without a phone check and keeps ordinary email verification. Configured owners can still create the first account without a code after confirming a waitlist request. The emailed signup link opens registration with the saved name and email. The invitee requests a Twilio Verify code and submits it with their password. Both web shells remove the invitation fragment before startup. If the early script is unavailable, the signup form reads and replaces the fragment while preserving the return destination. A signed-in redirect or account recovery discards the pending invitation. Reopening the clean signup URL requires manual entry. Account creation encrypts the normalized phone, claims its keyed fingerprint and consumes the invitation together. Phone verification needs `TWILIO_VERIFY_SERVICE_SID`; without it the phone endpoint returns 503 even if Twilio account credentials are set. A code Verify no longer holds asks the invitee to send another code. The fingerprint uses `APP_ENCRYPTION_KEY`, so see the rotation warning in `docs/deployment.md`. Before serving requests, the API seals and clears any account phones saved by migration 0222. Agent Texting has its own consent and enrollment flow.

The request endpoint returns 429 after three attempts per recipient in 15 minutes, including failed sends. This limit is local to each API instance. Delivery failure returns 503. A successful request means the mail provider accepted the message. Only confirming its link can admit an address.

## Public site and design guidance

[PR #621 — Public site and design guidance](https://github.com/coopersully/personal-os/pull/621) · [Source document](https://github.com/coopersully/personal-os/blob/46cc14e62496cdb5ef6b01a21b8cf001f3521b4f/docs/design/system.md)

### Choosing a disclosure surface

Start with the decision a person came here to make. Keep the record, current state, next action and anything that could change that action visible together. Move supporting material to the smallest surface that lets the person finish their next task.

| What the person needs | Surface | Example |
| --- | --- | --- |
| Compare information while deciding | Keep the relevant values together in the current view | Show the palette swatches beside the preview. |
| Choose one of a few values | Select, radio group or anchored picker | Switch the workspace used in the preview. |
| Inspect optional detail or finish one bounded edit, then return | A named trigger opens a responsive dialog or mobile drawer | “Color values” opens the selected palette’s tokens. |
| Complete a sequence with dependencies | Steps within one surface, with Back and preserved input | Select an account before choosing what to import. |
| Browse, revisit, share or work independently | A destination with a URL and normal Back navigation | “Component library” opens the full reference. |

Reserve inline accordions for a list of peer sections when browsing their headings is the task and pushing the next heading down is expected. Keep ordinary cards and forms stable. Name the trigger after its contents or action. A chevron supports the label. Put steps inside one flow and close or replace a surface before opening another.

Review with the longest content and a narrow viewport. Can someone decide from the summary? Can they predict what the trigger opens? Does the overlay keep sibling controls in place, scroll internally, support keyboard dismissal, and return focus to its opener? Does Back restore the list context after navigation? See the [GOV.UK accordion guidance](https://design-system.service.gov.uk/components/accordion/) and the [WAI-ARIA modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) for content grouping and keyboard behavior.

## Plaid delivery and fallback

[PR #623 — Plaid delivery and fallback](https://github.com/coopersully/personal-os/pull/623) · [Source document](https://github.com/coopersully/personal-os/blob/ad91ff859fa675370a1b04d91734f8dd130eba81/docs/engineering/external-boundary-reliability.md)

Two signals make a Plaid Item due sooner than the six-hour poll. Neither calls a Plaid data API nor
writes a transaction: each only moves the Item's `next_sync_at` and records `sync_requested_at`,
and the existing once-a-minute scheduler runs the ordinary claimed `/transactions/sync`. The paid
`/transactions/refresh` is never used. The poll stays as the safety net.

**Webhook.** `POST /v1/webhooks/plaid` is public and exists only when `PLAID_WEBHOOK_URL` is set to
exactly that route on `API_BASE_URL` (startup fails otherwise). Plaid reaches it over HTTPS/443
through Cloudflare Tunnel and the gateway, which already routes every API path. The API reads at
most 64 KiB, then verifies the `Plaid-Verification` JWT: the algorithm is pinned to ES256 before
any key lookup, the issue time must be within five minutes, the SHA-256 of the exact body must
match, and the signature must verify with the key Plaid serves from
`/webhook_verification_key/get` (shared 15-second transport, 16 KiB response). A rotated key
verifies only what it signed before `expired_at`. Keys are cached in memory for a day. Concurrent
deliveries for the same key share one lookup, including during an outage. A failed lookup leaves
no cached failure. Each delivery still requires its own signature and body checks. The limit of ten
uncached lookups per minute applies across key IDs. Unverifiable deliveries
get 401 and change nothing. A key lookup that fails, or a database write that fails, gets 503 so
Plaid redelivers. A verified delivery whose `environment` differs from `PLAID_ENV`, whose type is
not a transaction sync code, or whose Item is unknown gets 200 and changes nothing.

For a verified `TRANSACTIONS` webhook (`SYNC_UPDATES_AVAILABLE`, and the legacy update and removal
codes), one transaction locks matching Items in ID order and commits the scheduling changes. A healthy idle Item becomes
due now. An Item in backoff or needing repair keeps its schedule; its request is only recorded. Each claim
consumes earlier request markers. A webhook that wins the Item lock before settlement sets a
new marker and keeps a healthy Item due, including after lease expiry. A webhook that waits for
settlement sees the resulting schedule and advances the next poll if healthy. Duplicate and reordered deliveries are idempotent because the sync is
cursor-based. Process loss after the commit leaves a due Item; before it, Plaid redelivers.

**Registration.** New Link tokens (web, iPhone and hosted Link) carry the webhook. Plaid does not
change an existing Item's webhook through update-mode Link, so the ordinary claimed sync converges
each Item with `/item/webhook/update` when its stored `webhook_url` differs, then stores the URL
Plaid confirmed. A failure is logged as `plaid_webhook_registration_failed` with a fixed code, never
fails the sync, and is retried on the next sync. Existing Items therefore register within one poll
interval of deployment, or sooner on an app open, without reconnecting.

**Sync on open.** Opening Finances on web or iPhone, or returning to it, calls
`POST /v1/finances/sync-requests` (human session, at most once a minute per owner). Healthy idle
Items whose last success is older than 15 minutes become due; fresh, already due, in-flight and
recovering Items are reported and left alone. The client refreshes Finance reads once, 90 seconds
later, if a sync is pending. The owner retains this deadline across quick remounts. Success and failure are silent, like an autosave.

Tests prove signature, freshness, body binding, algorithm pinning, key expiry and lookup bounds
with generated P-256 keys, and on PostgreSQL the durable request, in-flight race, backoff and
repair protection, owner scoping, deduplication and registration convergence. They cannot prove
that Plaid's production keys verify, that Plaid can reach the public route through Cloudflare (a bot
rule or challenge would silently block it), that Plaid sends webhooks for every institution, or how
quickly Plaid has new data. Production evidence after deploy: set `PLAID_WEBHOOK_URL`, observe
`plaid_webhook_registration_failed` absent and `webhook_url` filled on each Item after its next sync,
fire a sandbox webhook (`/sandbox/item/fire_webhook`) against a sandbox deployment or watch for
`plaid_webhook_received` with `source: "sync_requested"` in production, and confirm a sync follows
within about a minute. Rollback is unsetting the variable: the route disappears, Plaid's deliveries
fail and stop mattering, and polling and app opens continue.

## Desktop settings shortcuts

[PR #243 — Desktop settings shortcuts](https://github.com/coopersully/personal-os/pull/243) · [Source document](https://github.com/coopersully/personal-os/blob/4f07141434216ef77608b2cda9cbfb929de7a6a3/docs/design/pages/settings.md)

> **Superseded design.** [PR #634 — Withdraw stale restart confirmations](https://github.com/coopersully/personal-os/pull/634) preserves the safety fix. When the ready version changes or status cannot be read, withdraw the dialog and hide the unavailable action. The old Vite shortcuts below are excluded from the Expo target.

### Desktop rail shortcuts

In the installed app, show a shortcut to Desktop Pet above Settings only when the pet is
enabled. Use the selected pet color. Changes confirmed in Settings update the shortcut.
An unavailable portrait leaves the shell usable with a Sonner retry. Scope the portrait to the authenticated server and account. A late
read cannot override a newer settings save.

While an update downloads or installs, show its disabled control above the pet. A ready
update opens the same restart confirmation as Desktop App settings. Canceling or pressing
Escape before confirmation leaves work open. Both entry points dismiss the confirmation
if the version changes or the app can no longer verify update status.

## iPhone checklist

[PR #508 — iPhone checklist](https://github.com/coopersully/personal-os/pull/508) · [Source document](https://github.com/coopersully/personal-os/blob/86c2f466d70788091e4ede05769a5a2ffe4c3ebe/docs/product/implementation-log.md)

[PR #508 — iPhone checklist](https://github.com/coopersully/personal-os/pull/508) adds a small and
medium Home Screen checklist alongside the other widgets. The personal Tasks workspace supplies
assigned tasks and reminders. Items due or reserved today appear first, then earlier unfinished
items. Only tasks due before today say “late”. Medium also shows the nearest upcoming deadline.
Rows open the item and the header opens Today. The circle checks off the displayed revision.

The widget shows only a count when reading a locked session. A refused session invalidates its
cache and an incomplete read cannot report a clear day. See the
[Markdown checklist](README.md#iphone-checklist) for evidence and
remaining device checks. This draft has not shipped.
